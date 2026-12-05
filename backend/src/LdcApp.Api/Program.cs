using System.Text.Json.Serialization;
using System.Threading.RateLimiting;
using LdcApp.Api.Data;
using LdcApp.Api.Endpoints;
using LdcApp.Api.Infrastructure;
using LdcApp.Api.Services;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.FileProviders;

var builder = WebApplication.CreateBuilder(args);
var config = builder.Configuration;

// ---------------------------------------------------------------- Frontend on another site (e.g. GitHub Pages)
// By default the API serves the SPA itself (same origin, SameSite=Strict cookies). When the SPA is hosted elsewhere,
// list its origin(s) in Cors:AllowedOrigins ("https://user.github.io"): CORS with credentials is enabled for exactly
// those origins, and the cookies become SameSite=None; Secure; Partitioned so the browser sends them cross-site.
string[] corsOrigins = (config["Cors:AllowedOrigins"] ?? "")
    .Split([',', ';', ' '], StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
    .Select(o => o.TrimEnd('/'))
    .ToArray();
bool crossSiteFrontend = corsOrigins.Length > 0;

void ConfigureSessionCookie(CookieBuilder cookie)
{
    cookie.HttpOnly = true;
    if (crossSiteFrontend)
    {
        cookie.SameSite = SameSiteMode.None;
        cookie.SecurePolicy = CookieSecurePolicy.Always;
        cookie.Extensions.Add("Partitioned"); // CHIPS: kept per top-level site where browsers partition third-party cookies
    }
    else
    {
        cookie.SameSite = SameSiteMode.Strict;
        cookie.SecurePolicy = CookieSecurePolicy.SameAsRequest;
    }
}

if (crossSiteFrontend)
{
    builder.Services.AddCors(o => o.AddDefaultPolicy(p => p
        .WithOrigins(corsOrigins)
        .AllowCredentials()
        .WithMethods("GET", "POST", "PUT", "DELETE")
        .WithHeaders("Content-Type", "Accept", "X-XSRF-TOKEN")
        .WithExposedHeaders("Date")
        .SetPreflightMaxAge(TimeSpan.FromHours(1))));
}

// Behind a hosting proxy that terminates TLS (Render, Fly.io, Azure App Service on Linux, a container platform) the app
// receives plain HTTP. Secure cookies and the antiforgery token need to know the original request was HTTPS, and the
// rate limiter needs the client's address: both come from the proxy's X-Forwarded-Proto / X-Forwarded-For headers.
// On by default with a cross-site frontend (which only works over HTTPS); Proxy:TrustForwardedHeaders=false turns it off
// when the API is exposed directly. Only the nearest proxy's entry is used (ForwardLimit = 1).
bool trustForwardedHeaders = config.GetValue("Proxy:TrustForwardedHeaders", crossSiteFrontend);
if (trustForwardedHeaders)
{
    builder.Services.Configure<Microsoft.AspNetCore.Builder.ForwardedHeadersOptions>(o =>
    {
        o.ForwardedHeaders = Microsoft.AspNetCore.HttpOverrides.ForwardedHeaders.XForwardedFor
            | Microsoft.AspNetCore.HttpOverrides.ForwardedHeaders.XForwardedProto;
        o.KnownIPNetworks.Clear(); // the platform's proxy addresses are not known in advance
        o.KnownProxies.Clear();
    });
}

// ---------------------------------------------------------------- Database
string provider = config["Database:Provider"] ?? "Sqlite";
builder.Services.AddHttpContextAccessor();
builder.Services.AddScoped<ICurrentUserAccessor, HttpCurrentUserAccessor>();
if (provider.Equals("SqlServer", StringComparison.OrdinalIgnoreCase))
{
    string cs = config.GetConnectionString("SqlServer")
        ?? throw new InvalidOperationException("ConnectionStrings:SqlServer is required when Database:Provider = SqlServer.");
    builder.Services.AddDbContext<AppDbContext, SqlServerAppDbContext>(o => o.UseSqlServer(cs));
}
else
{
    string cs = config.GetConnectionString("Sqlite") ?? "Data Source=App_Data/ldcapp.db";
    var csb = new Microsoft.Data.Sqlite.SqliteConnectionStringBuilder(cs);
    if (!Path.IsPathRooted(csb.DataSource) && csb.DataSource != ":memory:")
    {
        csb.DataSource = Path.Combine(builder.Environment.ContentRootPath, csb.DataSource);
        Directory.CreateDirectory(Path.GetDirectoryName(csb.DataSource)!);
    }
    builder.Services.AddDbContext<AppDbContext, SqliteAppDbContext>(o => o.UseSqlite(csb.ToString()));
}

// ---------------------------------------------------------------- Identity & auth
builder.Services
    .AddIdentityCore<AppUser>(o =>
    {
        o.User.RequireUniqueEmail = true;
        o.Password.RequiredLength = 8;
        o.Password.RequireDigit = true;
        o.Password.RequireNonAlphanumeric = false;
        o.Password.RequireUppercase = false;
        o.Password.RequireLowercase = true;
        o.Lockout.MaxFailedAccessAttempts = 5;
        o.Lockout.DefaultLockoutTimeSpan = TimeSpan.FromMinutes(10);
        o.SignIn.RequireConfirmedAccount = false;
    })
    .AddRoles<IdentityRole<Guid>>()
    .AddEntityFrameworkStores<AppDbContext>()
    .AddSignInManager()
    .AddDefaultTokenProviders();

// Sign-in cookies and antiforgery tokens are protected with data-protection keys. In a container the default key folder
// is lost on every restart (signing everyone out), so a deployment points DataProtection:KeysPath at persistent storage.
// (Azure App Service persists keys on its own.)
if (config["DataProtection:KeysPath"] is { Length: > 0 } keysPath)
{
    builder.Services.AddDataProtection()
        .SetApplicationName("LdcPracticeLab")
        .PersistKeysToFileSystem(Directory.CreateDirectory(keysPath));
}

builder.Services.AddAuthentication(IdentityConstants.ApplicationScheme)
    .AddIdentityCookies(cookies => cookies.ApplicationCookie?.Configure(o =>
    {
        o.Cookie.Name = "ldc.auth";
        ConfigureSessionCookie(o.Cookie);
        o.ExpireTimeSpan = TimeSpan.FromDays(30);
        o.SlidingExpiration = true;
        o.Events.OnRedirectToLogin = ctx =>
        {
            ctx.Response.StatusCode = StatusCodes.Status401Unauthorized;
            return Task.CompletedTask;
        };
        o.Events.OnRedirectToAccessDenied = ctx =>
        {
            ctx.Response.StatusCode = StatusCodes.Status403Forbidden;
            return Task.CompletedTask;
        };
    }));
builder.Services.AddAuthorizationBuilder()
    .AddPolicy("Admin", p => p.RequireRole(Roles.Administrator));

builder.Services.AddAntiforgery(o =>
{
    o.HeaderName = "X-XSRF-TOKEN";
    o.Cookie.Name = "ldc.af";
    ConfigureSessionCookie(o.Cookie);
});

builder.Services.AddRateLimiter(o =>
{
    o.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    o.AddPolicy("auth", ctx => RateLimitPartition.GetFixedWindowLimiter(
        ctx.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = config.GetValue("RateLimits:AuthPerMinute", 20), Window = TimeSpan.FromMinutes(1) }));
    o.AddPolicy("autosave", ctx => RateLimitPartition.GetFixedWindowLimiter(
        ctx.User.Identity?.Name ?? ctx.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 240, Window = TimeSpan.FromMinutes(1) }));
});

builder.Services.ConfigureHttpJsonOptions(o =>
{
    o.SerializerOptions.Converters.Add(new JsonStringEnumConverter(System.Text.Json.JsonNamingPolicy.CamelCase));
    // Nulls are written (not omitted) so clients see every field of the documented response shapes.
});
builder.Services.AddProblemDetails();
builder.Services.AddExceptionHandler<ApiExceptionHandler>();

// ---------------------------------------------------------------- App services
builder.Services.AddSingleton<IEmailSender, EmailSender>();
builder.Services.AddScoped<ExamConfigService>();
builder.Services.AddScoped<TypingAttemptService>();
builder.Services.AddScoped<EfficiencyAttemptService>();
builder.Services.AddScoped<ExamSimulationService>();
builder.Services.AddScoped<AnalyticsService>();
builder.Services.AddScoped<ModelPaperGenerator>();
builder.Services.AddScoped<ContentSeeder>();
builder.Services.AddScoped<PaperImportService>();

var app = builder.Build();

// ---------------------------------------------------------------- Startup: migrate & seed
using (var scope = app.Services.CreateScope())
{
    var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
    if (config.GetValue("Database:MigrateOnStartup", true))
    {
        await db.Database.MigrateAsync();
    }
    await scope.ServiceProvider.GetRequiredService<ContentSeeder>().SeedAsync();
    await IdentitySeeder.SeedAsync(scope.ServiceProvider, app.Logger);
}
if (crossSiteFrontend)
{
    app.Logger.LogInformation("Frontend on another site: CORS with credentials for {Origins}", string.Join(", ", corsOrigins));
    if (string.IsNullOrEmpty(config["App:PublicUrl"]))
    {
        app.Logger.LogWarning("App:PublicUrl is not set: password-reset links will point at the API host instead of the web app. " +
            "Set it to the frontend's address, e.g. https://<user>.github.io/<repository>");
    }
}

// ---------------------------------------------------------------- Pipeline
if (trustForwardedHeaders)
{
    app.UseForwardedHeaders();
}
app.UseExceptionHandler();
if (!app.Environment.IsDevelopment())
{
    app.UseHsts();
}
app.Use(async (ctx, next) =>
{
    ctx.Response.Headers["X-Content-Type-Options"] = "nosniff";
    ctx.Response.Headers["Referrer-Policy"] = "same-origin";
    ctx.Response.Headers["X-Frame-Options"] = "DENY";
    // Scripts only from this origin (no inline script in index.html). Inline style attributes are used by React and the
    // simulators; fonts and images may come from blob:/data: (a candidate's own DevLys file is loaded from IndexedDB).
    ctx.Response.Headers["Content-Security-Policy"] =
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data: blob:; " +
        "connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'";
    await next();
});

string spaRoot = config["Spa:RootPath"] is { Length: > 0 } spaPath
    ? Path.GetFullPath(Path.IsPathRooted(spaPath) ? spaPath : Path.Combine(app.Environment.ContentRootPath, spaPath))
    : Path.Combine(app.Environment.ContentRootPath, "wwwroot");
bool hasSpa = File.Exists(Path.Combine(spaRoot, "index.html"));
if (hasSpa)
{
    var files = new PhysicalFileProvider(spaRoot);
    app.UseDefaultFiles(new DefaultFilesOptions { FileProvider = files });
    app.UseStaticFiles(new StaticFileOptions { FileProvider = files });
}

if (crossSiteFrontend)
{
    app.UseCors();
}
app.UseAuthentication();
app.UseAuthorization();
app.UseRateLimiter();
app.UseMiddleware<CsrfValidationMiddleware>();

app.MapGet("/api/health", () => Results.Ok(new { status = "ok", time = DateTime.UtcNow }));
app.MapAuthEndpoints();
app.MapContentEndpoints();
app.MapTypingEndpoints();
app.MapEfficiencyEndpoints();
app.MapExamEndpoints();
app.MapAnalyticsEndpoints();
app.MapAdminEndpoints();

if (hasSpa)
{
    app.MapFallback(async ctx =>
    {
        if (ctx.Request.Path.StartsWithSegments("/api"))
        {
            ctx.Response.StatusCode = StatusCodes.Status404NotFound;
            return;
        }
        ctx.Response.ContentType = "text/html; charset=utf-8";
        await ctx.Response.SendFileAsync(Path.Combine(spaRoot, "index.html"));
    });
}

app.Run();

public partial class Program;
