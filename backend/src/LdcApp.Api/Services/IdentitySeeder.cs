using LdcApp.Api.Data;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;

namespace LdcApp.Api.Services;

/// <summary>
/// Creates the Candidate/Administrator roles and, if Admin:Email and Admin:Password are supplied through configuration
/// (environment variables Admin__Email / Admin__Password, user-secrets, or appsettings in a private deployment), the
/// first administrator account. No credentials are shipped with the application.
/// </summary>
public static class IdentitySeeder
{
    public static async Task SeedAsync(IServiceProvider services, ILogger logger)
    {
        var roles = services.GetRequiredService<RoleManager<IdentityRole<Guid>>>();
        foreach (string role in new[] { Roles.Candidate, Roles.Administrator })
        {
            if (!await roles.RoleExistsAsync(role))
            {
                await roles.CreateAsync(new IdentityRole<Guid>(role) { Id = Guid.NewGuid() });
            }
        }

        var config = services.GetRequiredService<IConfiguration>();
        string? email = config["Admin:Email"];
        string? password = config["Admin:Password"];
        if (string.IsNullOrWhiteSpace(email))
        {
            var db = services.GetRequiredService<AppDbContext>();
            bool anyAdmin = await db.UserRoles.Join(db.Roles, ur => ur.RoleId, r => r.Id, (ur, r) => r.Name).AnyAsync(n => n == Roles.Administrator);
            if (!anyAdmin)
            {
                logger.LogInformation("No administrator exists. Set Admin__Email and Admin__Password and restart to create one (see README).");
            }
            return;
        }

        var users = services.GetRequiredService<UserManager<AppUser>>();
        var user = await users.FindByEmailAsync(email);
        if (user is null)
        {
            if (string.IsNullOrWhiteSpace(password))
            {
                logger.LogWarning("Admin:Email is set but Admin:Password is empty; administrator not created.");
                return;
            }
            user = new AppUser
            {
                Id = Guid.NewGuid(),
                UserName = email,
                Email = email,
                EmailConfirmed = true,
                DisplayName = config["Admin:DisplayName"] ?? "Administrator",
                CreatedAt = DateTime.UtcNow,
            };
            var result = await users.CreateAsync(user, password);
            if (!result.Succeeded)
            {
                logger.LogError("Could not create administrator {Email}: {Errors}", email, string.Join("; ", result.Errors.Select(e => e.Description)));
                return;
            }
            var db = services.GetRequiredService<AppDbContext>();
            db.UserProfiles.Add(new UserProfile { UserId = user.Id, UpdatedAt = DateTime.UtcNow });
            await db.SaveChangesAsync();
            logger.LogInformation("Administrator {Email} created from configuration.", email);
        }
        if (!await users.IsInRoleAsync(user, Roles.Administrator))
        {
            await users.AddToRoleAsync(user, Roles.Administrator);
        }
        if (!await users.IsInRoleAsync(user, Roles.Candidate))
        {
            await users.AddToRoleAsync(user, Roles.Candidate);
        }
    }
}
