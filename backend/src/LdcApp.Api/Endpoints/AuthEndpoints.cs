using System.ComponentModel.DataAnnotations;
using System.Text;
using LdcApp.Api.Data;
using LdcApp.Api.Infrastructure;
using LdcApp.Api.Services;
using Microsoft.AspNetCore.Antiforgery;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.WebUtilities;
using Microsoft.EntityFrameworkCore;

namespace LdcApp.Api.Endpoints;

public sealed record RegisterRequest(string Email, string Password, string DisplayName);
public sealed record LoginRequest(string Email, string Password, bool RememberMe);
public sealed record ForgotPasswordRequest(string Email);
public sealed record ResetPasswordRequest(string Email, string Token, string NewPassword);
public sealed record ChangePasswordRequest(string CurrentPassword, string NewPassword);
public sealed record VerifyPasswordRequest(string Password);
public sealed record ProfileUpdate(string? DisplayName, string? Category, bool? ApplyRelaxation, string? PreferredLanguage, string? Theme, int? DailyGoalMinutes, bool? HindiFontConfirmed);

public static class AuthEndpoints
{
    public static void MapAuthEndpoints(this IEndpointRouteBuilder app)
    {
        var auth = app.MapGroup("/api/auth");

        auth.MapGet("/csrf", (HttpContext ctx, IAntiforgery antiforgery) =>
        {
            var tokens = antiforgery.GetAndStoreTokens(ctx);
            ctx.Response.Cookies.Append("XSRF-TOKEN", tokens.RequestToken!, new CookieOptions
            {
                HttpOnly = false,
                SameSite = SameSiteMode.Strict,
                Secure = ctx.Request.IsHttps,
                Path = "/",
            });
            return Results.Ok(new { token = tokens.RequestToken });
        });

        auth.MapPost("/register", async (RegisterRequest req, UserManager<AppUser> users, SignInManager<AppUser> signIn, AppDbContext db) =>
        {
            var errors = new Dictionary<string, string[]>();
            if (string.IsNullOrWhiteSpace(req.DisplayName) || req.DisplayName.Trim().Length > 100)
            {
                errors["displayName"] = ["Please enter your name (up to 100 characters)."];
            }
            if (!new EmailAddressAttribute().IsValid(req.Email))
            {
                errors["email"] = ["Please enter a valid email address."];
            }
            if (errors.Count > 0)
            {
                return Results.ValidationProblem(errors);
            }
            var user = new AppUser
            {
                Id = Guid.NewGuid(),
                UserName = req.Email.Trim(),
                Email = req.Email.Trim(),
                DisplayName = req.DisplayName.Trim(),
                CreatedAt = DateTime.UtcNow,
                LastLoginAt = DateTime.UtcNow,
            };
            var result = await users.CreateAsync(user, req.Password);
            if (!result.Succeeded)
            {
                return Results.ValidationProblem(result.Errors.GroupBy(e => e.Code.Contains("Password") ? "password" : e.Code.Contains("Email") || e.Code.Contains("UserName") ? "email" : "form")
                    .ToDictionary(g => g.Key, g => g.Select(e => e.Description).ToArray()));
            }
            await users.AddToRoleAsync(user, Roles.Candidate);
            db.UserProfiles.Add(new UserProfile { UserId = user.Id, UpdatedAt = DateTime.UtcNow });
            await db.SaveChangesAsync();
            await signIn.SignInAsync(user, isPersistent: true);
            return Results.Ok(await MeAsync(user, users, db));
        }).RequireRateLimiting("auth");

        auth.MapPost("/login", async (LoginRequest req, UserManager<AppUser> users, SignInManager<AppUser> signIn, AppDbContext db) =>
        {
            var user = await users.FindByEmailAsync(req.Email.Trim());
            if (user is null)
            {
                return Results.Json(new { error = "invalid", message = "Email or password is incorrect." }, statusCode: 401);
            }
            var result = await signIn.PasswordSignInAsync(user, req.Password, req.RememberMe, lockoutOnFailure: true);
            if (result.IsLockedOut)
            {
                return Results.Json(new { error = "locked", message = "Too many failed attempts. Try again in 10 minutes." }, statusCode: 423);
            }
            if (!result.Succeeded)
            {
                return Results.Json(new { error = "invalid", message = "Email or password is incorrect." }, statusCode: 401);
            }
            user.LastLoginAt = DateTime.UtcNow;
            await users.UpdateAsync(user);
            return Results.Ok(await MeAsync(user, users, db));
        }).RequireRateLimiting("auth");

        auth.MapPost("/logout", async (SignInManager<AppUser> signIn) =>
        {
            await signIn.SignOutAsync();
            return Results.Ok(new { ok = true });
        });

        auth.MapGet("/me", async (HttpContext ctx, UserManager<AppUser> users, AppDbContext db) =>
        {
            if (ctx.User.Identity?.IsAuthenticated != true)
            {
                return Results.Json(new { authenticated = false });
            }
            var user = await users.GetUserAsync(ctx.User);
            return user is null ? Results.Json(new { authenticated = false }) : Results.Ok(await MeAsync(user, users, db));
        });

        auth.MapPost("/forgot-password", async (ForgotPasswordRequest req, UserManager<AppUser> users, IEmailSender email, IConfiguration config, HttpContext ctx) =>
        {
            var user = await users.FindByEmailAsync(req.Email.Trim());
            if (user is not null)
            {
                string token = WebEncoders.Base64UrlEncode(Encoding.UTF8.GetBytes(await users.GeneratePasswordResetTokenAsync(user)));
                string baseUrl = PublicLinks.AppBaseUrl(config, ctx);
                string link = $"{baseUrl}/reset-password?email={Uri.EscapeDataString(user.Email!)}&token={token}";
                await email.SendAsync(user.Email!, "Reset your LDC Practice Lab password",
                    $"Hello {user.DisplayName},\n\nUse this link to set a new password (valid for a limited time):\n{link}\n\nIf you did not ask for this, ignore this email.");
            }
            // Same response whether or not the account exists (no account enumeration).
            return Results.Ok(new { ok = true, message = "If an account exists for that email, a reset link has been sent." });
        }).RequireRateLimiting("auth");

        auth.MapPost("/reset-password", async (ResetPasswordRequest req, UserManager<AppUser> users) =>
        {
            var user = await users.FindByEmailAsync(req.Email.Trim());
            if (user is null)
            {
                return Results.Json(new { error = "invalid", message = "The reset link is invalid or has expired." }, statusCode: 400);
            }
            string token;
            try
            {
                token = Encoding.UTF8.GetString(WebEncoders.Base64UrlDecode(req.Token));
            }
            catch (FormatException)
            {
                return Results.Json(new { error = "invalid", message = "The reset link is invalid or has expired." }, statusCode: 400);
            }
            var result = await users.ResetPasswordAsync(user, token, req.NewPassword);
            if (!result.Succeeded)
            {
                return Results.ValidationProblem(new Dictionary<string, string[]> { ["password"] = result.Errors.Select(e => e.Description).ToArray() });
            }
            await users.ResetAccessFailedCountAsync(user);
            await users.SetLockoutEndDateAsync(user, null);
            return Results.Ok(new { ok = true });
        }).RequireRateLimiting("auth");

        auth.MapPost("/change-password", async (ChangePasswordRequest req, HttpContext ctx, UserManager<AppUser> users, SignInManager<AppUser> signIn) =>
        {
            var user = await users.GetUserAsync(ctx.User);
            if (user is null)
            {
                return Results.Unauthorized();
            }
            var result = await users.ChangePasswordAsync(user, req.CurrentPassword, req.NewPassword);
            if (!result.Succeeded)
            {
                return Results.ValidationProblem(new Dictionary<string, string[]> { ["password"] = result.Errors.Select(e => e.Description).ToArray() });
            }
            await signIn.RefreshSignInAsync(user);
            return Results.Ok(new { ok = true });
        }).RequireAuthorization().RequireRateLimiting("auth");

        auth.MapPost("/verify-password", async (VerifyPasswordRequest req, HttpContext ctx, UserManager<AppUser> users) =>
        {
            var user = await users.GetUserAsync(ctx.User);
            if (user is null)
            {
                return Results.Unauthorized();
            }
            return Results.Ok(new { ok = await users.CheckPasswordAsync(user, req.Password) });
        }).RequireAuthorization().RequireRateLimiting("auth");

        var profile = app.MapGroup("/api/profile").RequireAuthorization();
        profile.MapGet("/", async (HttpContext ctx, UserManager<AppUser> users, AppDbContext db) =>
        {
            var user = await users.GetUserAsync(ctx.User);
            return user is null ? Results.Unauthorized() : Results.Ok(await MeAsync(user, users, db));
        });
        profile.MapPut("/", async (ProfileUpdate req, HttpContext ctx, UserManager<AppUser> users, AppDbContext db) =>
        {
            var user = await users.GetUserAsync(ctx.User);
            if (user is null)
            {
                return Results.Unauthorized();
            }
            var p = await db.UserProfiles.FirstOrDefaultAsync(x => x.UserId == user.Id);
            if (p is null)
            {
                p = new UserProfile { UserId = user.Id };
                db.UserProfiles.Add(p);
            }
            if (req.DisplayName is { } name)
            {
                if (string.IsNullOrWhiteSpace(name) || name.Length > 100)
                {
                    return Results.ValidationProblem(new Dictionary<string, string[]> { ["displayName"] = ["Name is required (up to 100 characters)."] });
                }
                user.DisplayName = name.Trim();
            }
            if (req.Category is not null)
            {
                p.Category = req.Category.Length == 0 ? null : req.Category.Trim().ToUpperInvariant()[..Math.Min(20, req.Category.Trim().Length)];
            }
            if (req.ApplyRelaxation is { } relax)
            {
                p.ApplyRelaxation = relax;
            }
            if (req.PreferredLanguage is "en" or "hi")
            {
                p.PreferredLanguage = req.PreferredLanguage;
            }
            if (req.Theme is "system" or "light" or "dark")
            {
                p.Theme = req.Theme;
            }
            if (req.DailyGoalMinutes is { } goal)
            {
                p.DailyGoalMinutes = Math.Clamp(goal, 10, 600);
            }
            if (req.HindiFontConfirmed is { } font)
            {
                p.HindiFontConfirmed = font;
            }
            p.UpdatedAt = DateTime.UtcNow;
            await users.UpdateAsync(user);
            await db.SaveChangesAsync();
            return Results.Ok(await MeAsync(user, users, db));
        });
    }

    internal static async Task<object> MeAsync(AppUser user, UserManager<AppUser> users, AppDbContext db)
    {
        var roles = await users.GetRolesAsync(user);
        var p = await db.UserProfiles.AsNoTracking().FirstOrDefaultAsync(x => x.UserId == user.Id);
        return new
        {
            authenticated = true,
            id = user.Id,
            email = user.Email,
            displayName = user.DisplayName,
            roles,
            createdAt = user.CreatedAt,
            profile = new
            {
                category = p?.Category,
                applyRelaxation = p?.ApplyRelaxation ?? false,
                preferredLanguage = p?.PreferredLanguage ?? "en",
                theme = p?.Theme ?? "system",
                dailyGoalMinutes = p?.DailyGoalMinutes ?? 60,
                hindiFontConfirmed = p?.HindiFontConfirmed ?? false,
            },
        };
    }
}

/// <summary>Maps <see cref="ApiException"/> to JSON error responses.</summary>
public sealed class ApiExceptionHandler : Microsoft.AspNetCore.Diagnostics.IExceptionHandler
{
    public async ValueTask<bool> TryHandleAsync(HttpContext ctx, Exception exception, CancellationToken ct)
    {
        if (exception is ApiException api)
        {
            ctx.Response.StatusCode = api.Status;
            await ctx.Response.WriteAsJsonAsync(new { error = "api", message = api.Message }, ct);
            return true;
        }
        if (exception is UnauthorizedAccessException)
        {
            ctx.Response.StatusCode = 401;
            await ctx.Response.WriteAsJsonAsync(new { error = "unauthorized", message = "Please sign in." }, ct);
            return true;
        }
        return false;
    }
}
