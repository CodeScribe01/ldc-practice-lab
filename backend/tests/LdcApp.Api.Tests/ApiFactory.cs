using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;

namespace LdcApp.Api.Tests;

/// <summary>
/// Runs the real API (all middleware: authentication, CSRF, rate limiting) on a private SQLite database that is created,
/// migrated and seeded from the repository's content folder, then deleted.
/// </summary>
public class ApiFactory : WebApplicationFactory<Program>
{
    public const string AdminEmail = "admin@tests.local";
    public const string AdminPassword = "admin-pass-123";
    private readonly string _dir = Path.Combine(Path.GetTempPath(), "ldc-api-tests", Guid.NewGuid().ToString("N"));

    protected virtual int AuthPerMinute => 10_000;

    /// <summary>Cors:AllowedOrigins (a frontend on another site, e.g. GitHub Pages); null = same-origin mode.</summary>
    protected virtual string? CorsOrigins => null;

    /// <summary>Content:SeedModelPapers. Off by default to keep start-up fast; on for the tests of the seeded sets.</summary>
    protected virtual bool SeedModelPapers => false;

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        Directory.CreateDirectory(_dir);
        builder.UseEnvironment("Testing");
        builder.UseSetting("Database:Provider", "Sqlite");
        builder.UseSetting("ConnectionStrings:Sqlite", $"Data Source={Path.Combine(_dir, "test.db")}");
        builder.UseSetting("Database:MigrateOnStartup", "true");
        builder.UseSetting("Content:SeedModelPapers", SeedModelPapers ? "true" : "false");
        builder.UseSetting("Admin:Email", AdminEmail);
        builder.UseSetting("Admin:Password", AdminPassword);
        builder.UseSetting("Admin:DisplayName", "Test Admin");
        builder.UseSetting("RateLimits:AuthPerMinute", AuthPerMinute.ToString());
        builder.UseSetting("Spa:RootPath", Path.Combine(_dir, "no-spa"));
        if (CorsOrigins is not null)
        {
            builder.UseSetting("Cors:AllowedOrigins", CorsOrigins);
        }
    }

    public async Task<TestClient> NewClientAsync()
    {
        var c = new TestClient(CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true, AllowAutoRedirect = false, BaseAddress = ClientOptions.BaseAddress }));
        await c.RefreshCsrfAsync();
        return c;
    }

    /// <summary>A newly registered, signed-in candidate.</summary>
    public async Task<TestClient> NewCandidateAsync(string? password = null)
    {
        var c = await NewClientAsync();
        c.Email = $"cand-{Guid.NewGuid():N}@tests.local";
        c.Password = password ?? "practice123";
        var r = await c.PostAsync("/api/auth/register", new { email = c.Email, password = c.Password, displayName = "Test Candidate" });
        Assert.Equal(HttpStatusCode.OK, r.Status);
        await c.RefreshCsrfAsync();
        return c;
    }

    public async Task<TestClient> AdminAsync()
    {
        var c = await NewClientAsync();
        var r = await c.PostAsync("/api/auth/login", new { email = AdminEmail, password = AdminPassword, rememberMe = false });
        Assert.Equal(HttpStatusCode.OK, r.Status);
        await c.RefreshCsrfAsync();
        return c;
    }

    protected override void Dispose(bool disposing)
    {
        base.Dispose(disposing);
        Microsoft.Data.Sqlite.SqliteConnection.ClearAllPools();
        try
        {
            Directory.Delete(_dir, recursive: true);
        }
        catch (IOException)
        {
            // A locked file on Windows is left for the OS temp cleanup.
        }
    }
}

public sealed record ApiResponse(HttpStatusCode Status, JsonNode? Json)
{
    public JsonNode this[string key] => Json?[key] ?? throw new KeyNotFoundException($"'{key}' missing in {Json?.ToJsonString()}");
}

/// <summary>HttpClient wrapper that behaves like the SPA: cookies plus the X-XSRF-TOKEN header on unsafe requests.</summary>
public sealed class TestClient(HttpClient http)
{
    private string? _csrf;
    public string Email { get; set; } = "";
    public string Password { get; set; } = "";
    public HttpClient Http => http;

    public async Task RefreshCsrfAsync()
    {
        var r = await http.GetFromJsonAsync<JsonObject>("/api/auth/csrf");
        _csrf = r!["token"]!.GetValue<string>();
    }

    public Task<ApiResponse> GetAsync(string path) => SendAsync(HttpMethod.Get, path, null);
    public Task<ApiResponse> PostAsync(string path, object? body = null, bool csrf = true) => SendAsync(HttpMethod.Post, path, body ?? new { }, csrf);
    public Task<ApiResponse> PutAsync(string path, object? body = null) => SendAsync(HttpMethod.Put, path, body ?? new { });
    public Task<ApiResponse> DeleteAsync(string path) => SendAsync(HttpMethod.Delete, path, null);

    public async Task<ApiResponse> SendAsync(HttpMethod method, string path, object? body, bool csrf = true)
    {
        using var req = new HttpRequestMessage(method, path);
        if (body is not null)
        {
            req.Content = body is JsonNode node
                ? new StringContent(node.ToJsonString(), System.Text.Encoding.UTF8, "application/json")
                : JsonContent.Create(body, options: new JsonSerializerOptions(JsonSerializerDefaults.Web));
        }
        if (csrf && method != HttpMethod.Get && _csrf is not null)
        {
            req.Headers.Add("X-XSRF-TOKEN", _csrf);
        }
        using var res = await http.SendAsync(req);
        string text = await res.Content.ReadAsStringAsync();
        JsonNode? json = null;
        if (text.Length > 0)
        {
            try
            {
                json = JsonNode.Parse(text);
            }
            catch (JsonException)
            {
                json = JsonValue.Create(text);
            }
        }
        return new ApiResponse(res.StatusCode, json);
    }
}
