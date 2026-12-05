using System.Net;
using LdcApp.Api.Data;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace LdcApp.Api.Tests;

public sealed class AuthTests(ApiFactory api) : IClassFixture<ApiFactory>
{
    [Fact]
    public async Task Register_signs_in_and_stores_only_a_password_hash()
    {
        var c = await api.NewCandidateAsync("secret-pass-1");
        var me = await c.GetAsync("/api/auth/me");
        Assert.True(me["authenticated"].GetValue<bool>());
        Assert.Contains("Candidate", me["roles"].AsArray().Select(r => r!.GetValue<string>()));
        Assert.DoesNotContain("Administrator", me["roles"].AsArray().Select(r => r!.GetValue<string>()));

        using var scope = api.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var user = await db.Users.SingleAsync(u => u.Email == c.Email);
        Assert.NotNull(user.PasswordHash);
        Assert.DoesNotContain("secret-pass-1", user.PasswordHash);
        var hasher = scope.ServiceProvider.GetRequiredService<IPasswordHasher<AppUser>>();
        Assert.NotEqual(PasswordVerificationResult.Failed, hasher.VerifyHashedPassword(user, user.PasswordHash!, "secret-pass-1"));
    }

    [Fact]
    public async Task Register_rejects_weak_password_and_duplicate_email_with_field_errors()
    {
        var c = await api.NewClientAsync();
        var weak = await c.PostAsync("/api/auth/register", new { email = $"w-{Guid.NewGuid():N}@tests.local", password = "short", displayName = "X" });
        Assert.Equal(HttpStatusCode.BadRequest, weak.Status);
        Assert.NotNull(weak["errors"]["password"]);

        var first = await api.NewCandidateAsync();
        var other = await api.NewClientAsync();
        var dup = await other.PostAsync("/api/auth/register", new { email = first.Email, password = "practice123", displayName = "Y" });
        Assert.Equal(HttpStatusCode.BadRequest, dup.Status);
        Assert.NotNull(dup["errors"]["email"]);
    }

    [Fact]
    public async Task Login_logout_and_wrong_password()
    {
        var reg = await api.NewCandidateAsync();
        var c = await api.NewClientAsync();
        var bad = await c.PostAsync("/api/auth/login", new { email = reg.Email, password = "wrong-password1", rememberMe = false });
        Assert.Equal(HttpStatusCode.Unauthorized, bad.Status);
        Assert.Equal("invalid", bad["error"].GetValue<string>());

        var unknown = await c.PostAsync("/api/auth/login", new { email = "nobody@tests.local", password = "whatever1", rememberMe = false });
        Assert.Equal(HttpStatusCode.Unauthorized, unknown.Status);
        Assert.Equal(bad["message"].GetValue<string>(), unknown["message"].GetValue<string>()); // no account enumeration

        var ok = await c.PostAsync("/api/auth/login", new { email = reg.Email, password = reg.Password, rememberMe = false });
        Assert.Equal(HttpStatusCode.OK, ok.Status);
        await c.RefreshCsrfAsync(); // the anti-forgery token is bound to the user
        Assert.Equal(HttpStatusCode.OK, (await c.GetAsync("/api/dashboard")).Status);

        Assert.Equal(HttpStatusCode.OK, (await c.PostAsync("/api/auth/logout")).Status);
        var me = await c.GetAsync("/api/auth/me");
        Assert.False(me["authenticated"].GetValue<bool>());
        Assert.Equal(HttpStatusCode.Unauthorized, (await c.GetAsync("/api/dashboard")).Status);
    }

    [Fact]
    public async Task Account_locks_after_repeated_failures()
    {
        var reg = await api.NewCandidateAsync();
        var c = await api.NewClientAsync();
        ApiResponse last = null!;
        for (int i = 0; i < 6; i++)
        {
            last = await c.PostAsync("/api/auth/login", new { email = reg.Email, password = "wrong-password1", rememberMe = false });
        }
        Assert.Equal((HttpStatusCode)423, last.Status);
        var correct = await c.PostAsync("/api/auth/login", new { email = reg.Email, password = reg.Password, rememberMe = false });
        Assert.Equal((HttpStatusCode)423, correct.Status);
    }

    [Fact]
    public async Task Unsafe_requests_without_the_csrf_header_are_rejected()
    {
        var c = await api.NewCandidateAsync();
        var r = await c.PostAsync("/api/typing-attempts", new { clientKey = "k1", passageSlug = "en-beg-01", mode = "practice" }, csrf: false);
        Assert.Equal(HttpStatusCode.BadRequest, r.Status);
        Assert.Equal("csrf", r["error"].GetValue<string>());

        var anon = await api.NewClientAsync();
        var login = await anon.PostAsync("/api/auth/login", new { email = c.Email, password = c.Password, rememberMe = false }, csrf: false);
        Assert.Equal(HttpStatusCode.BadRequest, login.Status);
    }

    [Fact]
    public async Task Protected_endpoints_require_sign_in()
    {
        var c = await api.NewClientAsync();
        foreach (string path in new[] { "/api/dashboard", "/api/papers", "/api/history", "/api/profile", "/api/exam-attempts", "/api/admin/stats" })
        {
            Assert.Equal(HttpStatusCode.Unauthorized, (await c.GetAsync(path)).Status);
        }
    }

    [Fact]
    public async Task Administrator_is_created_from_configuration_and_admin_endpoints_are_role_protected()
    {
        var admin = await api.AdminAsync();
        var me = await admin.GetAsync("/api/auth/me");
        Assert.Contains("Administrator", me["roles"].AsArray().Select(r => r!.GetValue<string>()));
        Assert.Equal(HttpStatusCode.OK, (await admin.GetAsync("/api/admin/stats")).Status);

        var cand = await api.NewCandidateAsync();
        Assert.Equal(HttpStatusCode.Forbidden, (await cand.GetAsync("/api/admin/stats")).Status);
        Assert.Equal(HttpStatusCode.Forbidden, (await cand.PostAsync("/api/admin/papers/validate", new { })).Status);
    }

    [Fact]
    public async Task Forgot_password_answers_the_same_for_unknown_accounts()
    {
        var c = await api.NewClientAsync();
        var r = await c.PostAsync("/api/auth/forgot-password", new { email = "nobody-here@tests.local" });
        Assert.Equal(HttpStatusCode.OK, r.Status);
        Assert.Contains("If an account exists", r["message"].GetValue<string>());
    }

    [Fact]
    public async Task Reset_password_with_a_valid_token_changes_the_password()
    {
        var reg = await api.NewCandidateAsync();
        string token;
        using (var scope = api.Services.CreateScope())
        {
            var users = scope.ServiceProvider.GetRequiredService<UserManager<AppUser>>();
            var u = await users.FindByEmailAsync(reg.Email);
            token = Microsoft.AspNetCore.WebUtilities.WebEncoders.Base64UrlEncode(System.Text.Encoding.UTF8.GetBytes(await users.GeneratePasswordResetTokenAsync(u!)));
        }
        var c = await api.NewClientAsync();
        var bad = await c.PostAsync("/api/auth/reset-password", new { email = reg.Email, token = "not-a-token", newPassword = "newpass123" });
        Assert.Equal(HttpStatusCode.BadRequest, bad.Status);
        var ok = await c.PostAsync("/api/auth/reset-password", new { email = reg.Email, token, newPassword = "newpass123" });
        Assert.Equal(HttpStatusCode.OK, ok.Status);
        Assert.Equal(HttpStatusCode.OK, (await c.PostAsync("/api/auth/login", new { email = reg.Email, password = "newpass123", rememberMe = false })).Status);
    }

    [Fact]
    public async Task Profile_update_validates_and_persists()
    {
        var c = await api.NewCandidateAsync();
        var r = await c.PutAsync("/api/profile", new { displayName = "Renamed", category = "sc", applyRelaxation = true, theme = "dark", dailyGoalMinutes = 5000 });
        Assert.Equal(HttpStatusCode.OK, r.Status);
        var me = await c.GetAsync("/api/auth/me");
        Assert.Equal("Renamed", me["displayName"].GetValue<string>());
        Assert.Equal("SC", me["profile"]["category"]!.GetValue<string>());
        Assert.Equal("dark", me["profile"]["theme"]!.GetValue<string>());
        Assert.Equal(600, me["profile"]["dailyGoalMinutes"]!.GetValue<int>());
        var empty = await c.PutAsync("/api/profile", new { displayName = " " });
        Assert.Equal(HttpStatusCode.BadRequest, empty.Status);
    }
}

/// <summary>Separate host with a tiny limit, so the auth rate limiter can be observed.</summary>
public sealed class RateLimitedApiFactory : ApiFactory
{
    protected override int AuthPerMinute => 3;
}

public sealed class RateLimitTests(RateLimitedApiFactory api) : IClassFixture<RateLimitedApiFactory>
{
    [Fact]
    public async Task Auth_endpoints_are_rate_limited()
    {
        var c = await api.NewClientAsync();
        var statuses = new List<HttpStatusCode>();
        for (int i = 0; i < 5; i++)
        {
            statuses.Add((await c.PostAsync("/api/auth/login", new { email = "x@tests.local", password = "wrong-pass1", rememberMe = false })).Status);
        }
        Assert.Contains(HttpStatusCode.TooManyRequests, statuses);
        Assert.Equal(HttpStatusCode.Unauthorized, statuses[0]);
    }
}
