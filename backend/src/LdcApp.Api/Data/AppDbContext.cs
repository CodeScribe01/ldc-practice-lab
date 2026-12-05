using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Identity.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Design;
using Microsoft.EntityFrameworkCore.Storage.ValueConversion;

namespace LdcApp.Api.Data;

public interface ICurrentUserAccessor
{
    Guid? UserId { get; }
}

/// <summary>
/// Provider-agnostic context. Migrations live in provider-specific subclasses
/// (<see cref="SqliteAppDbContext"/>, <see cref="SqlServerAppDbContext"/>), selected by Database:Provider.
/// </summary>
public abstract class AppDbContext : IdentityDbContext<AppUser, IdentityRole<Guid>, Guid>
{
    private readonly ICurrentUserAccessor? _currentUser;

    protected AppDbContext(DbContextOptions options, ICurrentUserAccessor? currentUser = null)
        : base(options)
    {
        _currentUser = currentUser;
    }

    public DbSet<UserProfile> UserProfiles => Set<UserProfile>();
    public DbSet<ExamCycle> ExamCycles => Set<ExamCycle>();
    public DbSet<SourceReference> SourceReferences => Set<SourceReference>();
    public DbSet<SkillCategory> SkillCategories => Set<SkillCategory>();
    public DbSet<TypingPassage> TypingPassages => Set<TypingPassage>();
    public DbSet<DocumentTemplate> DocumentTemplates => Set<DocumentTemplate>();
    public DbSet<SpreadsheetTemplate> SpreadsheetTemplates => Set<SpreadsheetTemplate>();
    public DbSet<ExamPaper> ExamPapers => Set<ExamPaper>();
    public DbSet<EfficiencyTask> EfficiencyTasks => Set<EfficiencyTask>();
    public DbSet<PracticeLesson> PracticeLessons => Set<PracticeLesson>();
    public DbSet<LessonProgress> LessonProgress => Set<LessonProgress>();
    public DbSet<ExamAttempt> ExamAttempts => Set<ExamAttempt>();
    public DbSet<TypingAttempt> TypingAttempts => Set<TypingAttempt>();
    public DbSet<TypingResult> TypingResults => Set<TypingResult>();
    public DbSet<EfficiencyAttempt> EfficiencyAttempts => Set<EfficiencyAttempt>();
    public DbSet<TaskResult> TaskResults => Set<TaskResult>();
    public DbSet<StoredFile> StoredFiles => Set<StoredFile>();

    protected override void OnModelCreating(ModelBuilder builder)
    {
        base.OnModelCreating(builder);

        builder.Entity<AppUser>().HasOne(u => u.Profile).WithOne(p => p.User).HasForeignKey<UserProfile>(p => p.UserId).OnDelete(DeleteBehavior.Cascade);

        builder.Entity<ExamCycle>().HasIndex(x => x.Code).IsUnique();
        builder.Entity<SourceReference>().HasIndex(x => x.Key).IsUnique();
        builder.Entity<SkillCategory>().HasIndex(x => x.Code).IsUnique();

        builder.Entity<TypingPassage>(e =>
        {
            e.HasIndex(x => x.Slug).IsUnique();
            e.HasIndex(x => new { x.Language, x.Difficulty, x.IsActive });
            e.HasOne(x => x.SourceReference).WithMany().HasForeignKey(x => x.SourceReferenceId).OnDelete(DeleteBehavior.SetNull);
        });
        builder.Entity<DocumentTemplate>().HasIndex(x => x.Slug).IsUnique();
        builder.Entity<SpreadsheetTemplate>().HasIndex(x => x.Slug).IsUnique();

        builder.Entity<ExamPaper>(e =>
        {
            e.HasIndex(x => x.Slug).IsUnique();
            e.HasIndex(x => new { x.Kind, x.Language, x.IsPublished, x.IsActive });
            e.HasIndex(x => x.GeneratedForUserId);
            e.HasOne(x => x.ExamCycle).WithMany().HasForeignKey(x => x.ExamCycleId).OnDelete(DeleteBehavior.SetNull);
            e.HasOne(x => x.TypingPassage).WithMany().HasForeignKey(x => x.TypingPassageId).OnDelete(DeleteBehavior.Restrict);
            e.HasOne(x => x.DocumentTemplate).WithMany().HasForeignKey(x => x.DocumentTemplateId).OnDelete(DeleteBehavior.Restrict);
            e.HasOne(x => x.SpreadsheetTemplate).WithMany().HasForeignKey(x => x.SpreadsheetTemplateId).OnDelete(DeleteBehavior.Restrict);
            e.HasOne(x => x.SourceReference).WithMany().HasForeignKey(x => x.SourceReferenceId).OnDelete(DeleteBehavior.SetNull);
            e.HasMany(x => x.Tasks).WithOne(t => t.ExamPaper).HasForeignKey(t => t.ExamPaperId).OnDelete(DeleteBehavior.Cascade);
        });
        builder.Entity<EfficiencyTask>().HasIndex(x => new { x.ExamPaperId, x.Order });

        builder.Entity<PracticeLesson>(e =>
        {
            e.HasIndex(x => x.Slug).IsUnique();
            e.HasIndex(x => new { x.Track, x.Order });
        });
        builder.Entity<LessonProgress>(e =>
        {
            e.HasIndex(x => new { x.UserId, x.LessonId }).IsUnique();
            e.HasOne(x => x.Lesson).WithMany().HasForeignKey(x => x.LessonId).OnDelete(DeleteBehavior.Cascade);
            e.HasOne<AppUser>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
        });

        builder.Entity<ExamAttempt>(e =>
        {
            e.HasIndex(x => new { x.UserId, x.ClientKey }).IsUnique();
            e.HasIndex(x => new { x.UserId, x.Status, x.StartedAt });
            e.HasOne<AppUser>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
            e.HasOne<ExamCycle>().WithMany().HasForeignKey(x => x.ExamCycleId).OnDelete(DeleteBehavior.SetNull);
        });

        builder.Entity<TypingAttempt>(e =>
        {
            e.HasIndex(x => new { x.UserId, x.ClientKey }).IsUnique();
            e.HasIndex(x => new { x.UserId, x.Status, x.StartedAt });
            e.HasIndex(x => x.ExamAttemptId);
            e.HasOne<AppUser>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
            e.HasOne<ExamAttempt>().WithMany().HasForeignKey(x => x.ExamAttemptId).OnDelete(DeleteBehavior.NoAction);
            e.HasOne(x => x.TypingPassage).WithMany().HasForeignKey(x => x.TypingPassageId).OnDelete(DeleteBehavior.Restrict);
            e.HasOne(x => x.ExamPaper).WithMany().HasForeignKey(x => x.ExamPaperId).OnDelete(DeleteBehavior.Restrict);
            e.HasOne(x => x.Result).WithOne().HasForeignKey<TypingResult>(r => r.TypingAttemptId).OnDelete(DeleteBehavior.Cascade);
        });
        builder.Entity<TypingResult>().HasIndex(x => x.TypingAttemptId).IsUnique();

        builder.Entity<EfficiencyAttempt>(e =>
        {
            e.HasIndex(x => new { x.UserId, x.ClientKey }).IsUnique();
            e.HasIndex(x => new { x.UserId, x.Status, x.StartedAt });
            e.HasIndex(x => x.ExamAttemptId);
            e.HasOne<AppUser>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
            e.HasOne<ExamAttempt>().WithMany().HasForeignKey(x => x.ExamAttemptId).OnDelete(DeleteBehavior.NoAction);
            e.HasOne(x => x.ExamPaper).WithMany().HasForeignKey(x => x.ExamPaperId).OnDelete(DeleteBehavior.Restrict);
            e.HasMany(x => x.TaskResults).WithOne().HasForeignKey(t => t.EfficiencyAttemptId).OnDelete(DeleteBehavior.Cascade);
        });
        builder.Entity<TaskResult>().HasIndex(x => new { x.EfficiencyAttemptId, x.Order });

        // All DateTime values are stored as UTC and read back with Kind = Utc.
        var utc = new ValueConverter<DateTime, DateTime>(v => v.Kind == DateTimeKind.Utc ? v : v.ToUniversalTime(), v => DateTime.SpecifyKind(v, DateTimeKind.Utc));
        var utcNullable = new ValueConverter<DateTime?, DateTime?>(
            v => v.HasValue ? (v.Value.Kind == DateTimeKind.Utc ? v : v.Value.ToUniversalTime()) : v,
            v => v.HasValue ? DateTime.SpecifyKind(v.Value, DateTimeKind.Utc) : v);
        foreach (var entity in builder.Model.GetEntityTypes())
        {
            foreach (var property in entity.GetProperties())
            {
                if (property.ClrType == typeof(DateTime))
                {
                    property.SetValueConverter(utc);
                }
                else if (property.ClrType == typeof(DateTime?))
                {
                    property.SetValueConverter(utcNullable);
                }
            }
        }
    }

    public override int SaveChanges(bool acceptAllChangesOnSuccess)
    {
        ApplyAudit();
        return base.SaveChanges(acceptAllChangesOnSuccess);
    }

    public override Task<int> SaveChangesAsync(bool acceptAllChangesOnSuccess, CancellationToken cancellationToken = default)
    {
        ApplyAudit();
        return base.SaveChangesAsync(acceptAllChangesOnSuccess, cancellationToken);
    }

    private void ApplyAudit()
    {
        var now = DateTime.UtcNow;
        Guid? user = _currentUser?.UserId;
        foreach (var entry in ChangeTracker.Entries<IAuditable>())
        {
            if (entry.State == EntityState.Added)
            {
                entry.Entity.CreatedAt = now;
                entry.Entity.UpdatedAt = now;
                entry.Entity.CreatedBy ??= user;
                entry.Entity.UpdatedBy = user;
            }
            else if (entry.State == EntityState.Modified)
            {
                entry.Entity.UpdatedAt = now;
                entry.Entity.UpdatedBy = user;
            }
        }
    }
}

public sealed class SqliteAppDbContext(DbContextOptions<SqliteAppDbContext> options, ICurrentUserAccessor? currentUser = null)
    : AppDbContext(options, currentUser);

public sealed class SqlServerAppDbContext(DbContextOptions<SqlServerAppDbContext> options, ICurrentUserAccessor? currentUser = null)
    : AppDbContext(options, currentUser);

/// <summary>Design-time factories so `dotnet ef` can build each provider's migrations independently.</summary>
public sealed class SqliteDesignTimeFactory : IDesignTimeDbContextFactory<SqliteAppDbContext>
{
    public SqliteAppDbContext CreateDbContext(string[] args) =>
        new(new DbContextOptionsBuilder<SqliteAppDbContext>().UseSqlite("Data Source=design.db").Options);
}

public sealed class SqlServerDesignTimeFactory : IDesignTimeDbContextFactory<SqlServerAppDbContext>
{
    public SqlServerAppDbContext CreateDbContext(string[] args) =>
        new(new DbContextOptionsBuilder<SqlServerAppDbContext>()
            .UseSqlServer("Server=(localdb)\\MSSQLLocalDB;Database=LdcAppDesign;Trusted_Connection=True;TrustServerCertificate=True").Options);
}
