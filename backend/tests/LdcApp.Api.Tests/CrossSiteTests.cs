using System.Net;

namespace LdcApp.Api.Tests;

/// <summary>The API with the frontend on another site (GitHub Pages): CORS for the listed origin only, cross-site cookies.</summary>
public sealed class CrossSiteApiFactory : ApiFactory
{
    public const string PagesOrigin = "https://example.github.io";

    public CrossSiteApiFactory() => ClientOptions.BaseAddress = new Uri("https://localhost"); // Secure cookies need https

    protected override string? CorsOrigins => PagesOrigin + "/";
}

public sealed class CrossSiteTests(CrossSiteApiFactory api) : IClassFixture<CrossSiteApiFactory>
{
    private static HttpRequestMessage Preflight(string origin) => new(HttpMethod.Options, "/api/auth/login")
    {
        Headers =
        {
            { "Origin", origin },
            { "Access-Control-Request-Method", "POST" },
            { "Access-Control-Request-Headers", "content-type,x-xsrf-token" },
        },
    };

    [Fact]
    public async Task Preflight_is_allowed_only_for_the_configured_origin()
    {
        var c = await api.NewClientAsync();
        using var ok = await c.Http.SendAsync(Preflight(CrossSiteApiFactory.PagesOrigin));
        Assert.True(ok.IsSuccessStatusCode);
        Assert.Equal(CrossSiteApiFactory.PagesOrigin, ok.Headers.GetValues("Access-Control-Allow-Origin").Single());
        Assert.Equal("true", ok.Headers.GetValues("Access-Control-Allow-Credentials").Single());
        Assert.Contains("x-xsrf-token", string.Join(',', ok.Headers.GetValues("Access-Control-Allow-Headers")), StringComparison.OrdinalIgnoreCase);

        using var other = await c.Http.SendAsync(Preflight("https://evil.example"));
        Assert.False(other.Headers.Contains("Access-Control-Allow-Origin"));
    }

    [Fact]
    public async Task Cookies_are_cross_site_and_sign_in_works_from_the_allowed_origin()
    {
        // A fresh client without a cookie container, so the first Set-Cookie headers can be inspected.
        var raw = api.CreateClient(new() { HandleCookies = false, BaseAddress = new Uri("https://localhost") });
        raw.DefaultRequestHeaders.Add("Origin", CrossSiteApiFactory.PagesOrigin);
        using var csrf = await raw.GetAsync("/api/auth/csrf");
        Assert.Equal(CrossSiteApiFactory.PagesOrigin, csrf.Headers.GetValues("Access-Control-Allow-Origin").Single());
        Assert.Contains("Date", string.Join(',', csrf.Headers.GetValues("Access-Control-Expose-Headers")));
        var antiforgery = csrf.Headers.GetValues("Set-Cookie").Single(h => h.StartsWith("ldc.af=", StringComparison.Ordinal)).ToLowerInvariant();
        Assert.Contains("samesite=none", antiforgery);
        Assert.Contains("secure", antiforgery);
        Assert.Contains("partitioned", antiforgery);
        Assert.Contains("httponly", antiforgery);

        var c = await api.NewClientAsync();
        c.Http.DefaultRequestHeaders.Add("Origin", CrossSiteApiFactory.PagesOrigin);
        var email = $"x-{Guid.NewGuid():N}@tests.local";
        var reg = await c.PostAsync("/api/auth/register", new { email, password = "practice123", displayName = "Cross-site" });
        Assert.Equal(HttpStatusCode.OK, reg.Status);
        await c.RefreshCsrfAsync();
        Assert.Equal(HttpStatusCode.OK, (await c.GetAsync("/api/dashboard")).Status);

        // The CSRF check still applies to cross-site requests.
        var noToken = await c.PostAsync("/api/typing-attempts", new { clientKey = "k", passageSlug = "en-beg-01", mode = "practice" }, csrf: false);
        Assert.Equal(HttpStatusCode.BadRequest, noToken.Status);
    }

    [Fact]
    public async Task Https_forwarded_by_the_hosting_proxy_is_trusted()
    {
        // The platform proxy terminates TLS and forwards plain HTTP; without X-Forwarded-Proto the Secure-only antiforgery
        // cookie could not be issued.
        var raw = api.CreateClient(new() { HandleCookies = false, BaseAddress = new Uri("http://localhost") });
        using var req = new HttpRequestMessage(HttpMethod.Get, "/api/auth/csrf");
        req.Headers.Add("Origin", CrossSiteApiFactory.PagesOrigin);
        req.Headers.Add("X-Forwarded-Proto", "https");
        req.Headers.Add("X-Forwarded-For", "203.0.113.7");
        using var res = await raw.SendAsync(req);
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        var antiforgery = res.Headers.GetValues("Set-Cookie").Single(h => h.StartsWith("ldc.af=", StringComparison.Ordinal)).ToLowerInvariant();
        Assert.Contains("secure", antiforgery);
    }

    [Fact]
    public async Task Auth_cookie_is_cross_site()
    {
        // Without a cookie container, so the raw Set-Cookie header of the sign-in response can be inspected.
        var login = new TestClient(api.CreateClient(new() { HandleCookies = false, BaseAddress = new Uri("https://localhost") }));
        using var csrf = await login.Http.GetAsync("/api/auth/csrf");
        var cookieHeader = string.Join("; ", csrf.Headers.GetValues("Set-Cookie").Select(h => h.Split(';')[0]));
        string token = System.Text.Json.Nodes.JsonNode.Parse(await csrf.Content.ReadAsStringAsync())!["token"]!.GetValue<string>();
        using var signIn = new HttpRequestMessage(HttpMethod.Post, "/api/auth/login")
        {
            Content = System.Net.Http.Json.JsonContent.Create(new { email = ApiFactory.AdminEmail, password = ApiFactory.AdminPassword, rememberMe = false }),
        };
        signIn.Headers.Add("Cookie", cookieHeader);
        signIn.Headers.Add("X-XSRF-TOKEN", token);
        using var res = await login.Http.SendAsync(signIn);
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        var auth = res.Headers.GetValues("Set-Cookie").Single(h => h.StartsWith("ldc.auth=", StringComparison.Ordinal)).ToLowerInvariant();
        Assert.Contains("samesite=none", auth);
        Assert.Contains("secure", auth);
        Assert.Contains("partitioned", auth);
        Assert.Contains("httponly", auth);
    }
}
