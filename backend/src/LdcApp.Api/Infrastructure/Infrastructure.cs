using System.Net;
using System.Net.Mail;
using System.Security.Claims;
using LdcApp.Api.Data;
using Microsoft.AspNetCore.Antiforgery;

namespace LdcApp.Api.Infrastructure;

public sealed class HttpCurrentUserAccessor(IHttpContextAccessor accessor) : ICurrentUserAccessor
{
    public Guid? UserId
    {
        get
        {
            string? id = accessor.HttpContext?.User.FindFirstValue(ClaimTypes.NameIdentifier);
            return Guid.TryParse(id, out var g) ? g : null;
        }
    }
}

public static class ClaimsExtensions
{
    public static Guid UserId(this ClaimsPrincipal user) =>
        Guid.TryParse(user.FindFirstValue(ClaimTypes.NameIdentifier), out var id)
            ? id
            : throw new UnauthorizedAccessException("Not signed in.");
}

/// <summary>
/// Double-submit CSRF protection for the cookie-authenticated JSON API: every unsafe /api request must carry the
/// X-XSRF-TOKEN header obtained from GET /api/auth/csrf (also mirrored into the readable XSRF-TOKEN cookie).
/// </summary>
public sealed class CsrfValidationMiddleware(RequestDelegate next)
{
    public async Task InvokeAsync(HttpContext context, IAntiforgery antiforgery)
    {
        var path = context.Request.Path;
        bool unsafeMethod = !(HttpMethods.IsGet(context.Request.Method) || HttpMethods.IsHead(context.Request.Method) || HttpMethods.IsOptions(context.Request.Method));
        if (unsafeMethod && path.StartsWithSegments("/api"))
        {
            try
            {
                await antiforgery.ValidateRequestAsync(context);
            }
            catch (AntiforgeryValidationException)
            {
                context.Response.StatusCode = StatusCodes.Status400BadRequest;
                await context.Response.WriteAsJsonAsync(new { error = "csrf", message = "Security token missing or expired. Refresh and try again." });
                return;
            }
        }
        await next(context);
    }
}

public interface IEmailSender
{
    Task SendAsync(string to, string subject, string body, CancellationToken ct = default);
}

/// <summary>
/// Sends mail through SMTP when Email:Smtp:Host is configured. Otherwise (development, or no mail server) the message
/// is written to the log and to App_Data/outbox (or Email:OutboxPath) so password-reset links still work locally.
/// </summary>
public sealed class EmailSender(IConfiguration config, ILogger<EmailSender> logger, IWebHostEnvironment env) : IEmailSender
{
    public async Task SendAsync(string to, string subject, string body, CancellationToken ct = default)
    {
        string? host = config["Email:Smtp:Host"];
        if (!string.IsNullOrWhiteSpace(host))
        {
            using var client = new SmtpClient(host, config.GetValue("Email:Smtp:Port", 587))
            {
                EnableSsl = config.GetValue("Email:Smtp:EnableSsl", true),
                Credentials = string.IsNullOrEmpty(config["Email:Smtp:User"])
                    ? null
                    : new NetworkCredential(config["Email:Smtp:User"], config["Email:Smtp:Password"]),
            };
            using var message = new MailMessage(config["Email:From"] ?? "no-reply@localhost", to, subject, body);
            await client.SendMailAsync(message, ct);
            return;
        }

        string outbox = config["Email:OutboxPath"] is { Length: > 0 } configured
            ? Path.Combine(env.ContentRootPath, configured) // an absolute path (e.g. /data/outbox in the container) wins
            : Path.Combine(env.ContentRootPath, "App_Data", "outbox");
        Directory.CreateDirectory(outbox);
        string file = Path.Combine(outbox, $"{DateTime.UtcNow:yyyyMMdd-HHmmss}-{Guid.NewGuid():N}.txt");
        await File.WriteAllTextAsync(file, $"To: {to}\nSubject: {subject}\n\n{body}\n", ct);
        logger.LogWarning("No SMTP server configured; email to {To} written to {File}", to, file);
    }
}

public static class PublicLinks
{
    /// <summary>
    /// Base URL of the web app for links sent by email (password reset). App:PublicUrl when set — required when the
    /// frontend is hosted elsewhere, e.g. "https://user.github.io/ldc-practice-lab" — otherwise the current request's
    /// origin, which is right when the API serves the SPA itself.
    /// </summary>
    public static string AppBaseUrl(IConfiguration config, HttpContext ctx) =>
        (config["App:PublicUrl"] is { Length: > 0 } url ? url : $"{ctx.Request.Scheme}://{ctx.Request.Host}").TrimEnd('/');
}

public static class ContentPaths
{
    /// <summary>Resolves the content folder (papers, passages, lessons) from Content:Path or common locations.</summary>
    public static string Resolve(IConfiguration config, IWebHostEnvironment env)
    {
        var candidates = new List<string>();
        if (config["Content:Path"] is { Length: > 0 } configured)
        {
            candidates.Add(Path.IsPathRooted(configured) ? configured : Path.Combine(env.ContentRootPath, configured));
        }
        candidates.Add(Path.Combine(AppContext.BaseDirectory, "content"));
        candidates.Add(Path.Combine(env.ContentRootPath, "content"));
        candidates.Add(Path.GetFullPath(Path.Combine(env.ContentRootPath, "..", "..", "..", "content")));
        foreach (string c in candidates)
        {
            if (Directory.Exists(c))
            {
                return Path.GetFullPath(c);
            }
        }
        return candidates[^1];
    }
}
