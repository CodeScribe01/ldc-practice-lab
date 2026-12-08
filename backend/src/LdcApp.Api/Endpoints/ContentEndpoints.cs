using System.Text.Json.Nodes;
using LdcApp.Api.Data;
using LdcApp.Api.Infrastructure;
using LdcApp.Api.Services;
using Microsoft.EntityFrameworkCore;

namespace LdcApp.Api.Endpoints;

public sealed record GenerateModelPaperRequest(string Kind, string? Difficulty, int? Seed);
public sealed record LessonProgressRequest(string Status, double? Score);

public static class ContentEndpoints
{
    public static void MapContentEndpoints(this IEndpointRouteBuilder app)
    {
        var api = app.MapGroup("/api").RequireAuthorization();

        api.MapGet("/exam-cycle", async (ExamConfigService svc) =>
        {
            var (cycle, config) = await svc.GetActiveAsync();
            return Results.Ok(new { cycle.Code, cycle.Name, cycle.NoticeReference, cycle.NoticeUrl, cycle.NoticeDate, config });
        });

        api.MapGet("/papers", async (HttpContext ctx, AppDbContext db, int? year, int? paperNumber, string? language, string? kind,
            string? application, string? difficulty, string? authenticity, string? paperType, bool? mine) =>
        {
            Guid userId = ctx.User.UserId();
            var q = db.ExamPapers.AsNoTracking().Include(p => p.SourceReference).Include(p => p.TypingPassage)
                .Where(p => p.IsActive && (p.IsPublished || p.GeneratedForUserId == userId));
            if (year is not null) q = q.Where(p => p.Year == year);
            if (paperNumber is not null) q = q.Where(p => p.PaperNumber == paperNumber);
            if (!string.IsNullOrEmpty(language)) q = q.Where(p => p.Language == language);
            if (!string.IsNullOrEmpty(kind)) q = q.Where(p => p.Kind == kind);
            if (!string.IsNullOrEmpty(application)) q = q.Where(p => p.Application == application);
            if (!string.IsNullOrEmpty(difficulty)) q = q.Where(p => p.Difficulty == difficulty);
            if (!string.IsNullOrEmpty(authenticity)) q = q.Where(p => p.Authenticity == authenticity);
            if (!string.IsNullOrEmpty(paperType)) q = q.Where(p => p.PaperType == paperType);
            if (mine == true) q = q.Where(p => p.GeneratedForUserId == userId);
            var papers = await q.OrderBy(p => p.PaperNumber).ThenByDescending(p => p.Year).ThenBy(p => p.Title).ToListAsync();
            var attemptsByPaper = await AttemptCountsAsync(db, userId);
            return Results.Ok(papers.Select(p => PaperListItem(p, attemptsByPaper)));
        });

        api.MapGet("/papers/{slug}", async (string slug, HttpContext ctx, AppDbContext db) =>
        {
            Guid userId = ctx.User.UserId();
            var p = await db.ExamPapers.AsNoTracking()
                .Include(x => x.SourceReference).Include(x => x.Tasks).Include(x => x.TypingPassage).Include(x => x.ExamCycle)
                .FirstOrDefaultAsync(x => x.Slug == slug && x.IsActive && (x.IsPublished || x.GeneratedForUserId == userId));
            if (p is null)
            {
                return Results.NotFound(new { error = "not-found", message = "Paper not found." });
            }
            var counts = await AttemptCountsAsync(db, userId);
            return Results.Ok(new
            {
                Paper = PaperListItem(p, counts),
                Source = p.SourceReference is null ? null : new { p.SourceReference.Title, p.SourceReference.Url, p.SourceReference.Publisher, p.SourceReference.Kind, p.SourceReference.Notes },
                Cycle = p.ExamCycle is null ? null : new { p.ExamCycle.Code, p.ExamCycle.Name },
                Tasks = p.Tasks.OrderBy(t => t.Order).Select(t => new TaskDto(t.Id, t.Code, t.Order, t.Instruction, t.InstructionEn, t.Marks, t.SkillCode)),
                Passage = p.TypingPassage is null ? null : new { p.TypingPassage.Slug, p.TypingPassage.Title, p.TypingPassage.WordCount, p.TypingPassage.Difficulty },
            });
        });

        api.MapGet("/passages", async (HttpContext ctx, AppDbContext db, string? language, string? difficulty) =>
        {
            Guid userId = ctx.User.UserId();
            var q = db.TypingPassages.AsNoTracking().Where(p => p.IsActive && !p.Slug.StartsWith("gen-"));
            if (!string.IsNullOrEmpty(language)) q = q.Where(p => p.Language == language);
            if (!string.IsNullOrEmpty(difficulty)) q = q.Where(p => p.Difficulty == difficulty);
            var list = await q.OrderBy(p => p.Language).ThenBy(p => p.WordCount).ToListAsync();
            // The caller's own finished attempts on each passage, for the test series list.
            var mine = (await db.TypingAttempts.AsNoTracking()
                    .Where(a => a.UserId == userId && a.Result != null)
                    .Select(a => new { a.TypingPassageId, a.Result!.GrossWpm, a.Result.AccuracyPercent, a.SubmittedAt })
                    .ToListAsync())
                .GroupBy(a => a.TypingPassageId)
                .ToDictionary(g => g.Key, g => new
                {
                    Attempts = g.Count(),
                    BestGrossWpm = g.Max(a => a.GrossWpm),
                    BestAccuracy = g.Max(a => a.AccuracyPercent),
                    LastAt = g.Max(a => a.SubmittedAt),
                });
            return Results.Ok(list.Select(p =>
            {
                var s = mine.GetValueOrDefault(p.Id);
                return new
                {
                    p.Slug, p.Language, p.Title, p.Difficulty, p.Topic, p.WordCount, p.Authenticity,
                    Attempts = s?.Attempts ?? 0, BestGrossWpm = s?.BestGrossWpm, BestAccuracy = s?.BestAccuracy, LastAt = s?.LastAt,
                };
            }));
        });

        api.MapGet("/passages/{slug}", async (string slug, AppDbContext db) =>
        {
            var p = await db.TypingPassages.AsNoTracking().FirstOrDefaultAsync(x => x.Slug == slug && x.IsActive);
            return p is null
                ? Results.NotFound()
                : Results.Ok(new PassageDto(p.Slug, p.Language, p.Title, p.Difficulty, p.Topic, p.Text, p.UnicodeText, p.WordCount, p.Authenticity));
        });

        api.MapPost("/model-papers", async (GenerateModelPaperRequest req, HttpContext ctx, ModelPaperGenerator generator) =>
        {
            var paper = await generator.GenerateAsync(ctx.User.UserId(), req.Kind, req.Difficulty, req.Seed);
            return Results.Ok(new { paper.Slug, paper.Title, paper.Kind, paper.Application, paper.Language });
        });

        api.MapGet("/skills", async (AppDbContext db) =>
            Results.Ok(await db.SkillCategories.AsNoTracking().OrderBy(s => s.Code).ToListAsync()));

        api.MapGet("/lessons", async (HttpContext ctx, AppDbContext db, string? track) =>
        {
            Guid userId = ctx.User.UserId();
            var q = db.PracticeLessons.AsNoTracking().Where(l => l.IsPublished);
            if (!string.IsNullOrEmpty(track)) q = q.Where(l => l.Track == track);
            var lessons = await q.OrderBy(l => l.Track).ThenBy(l => l.Order).ToListAsync();
            var progress = await db.LessonProgress.AsNoTracking().Where(p => p.UserId == userId).ToDictionaryAsync(p => p.LessonId);
            return Results.Ok(lessons.Select(l => new
            {
                l.Slug,
                l.Track,
                l.Order,
                l.Title,
                l.TitleHi,
                l.SkillCode,
                Status = progress.TryGetValue(l.Id, out var p) ? p.Status : "not-started",
                BestScore = progress.TryGetValue(l.Id, out var p2) ? p2.BestScore : null,
            }));
        });

        api.MapGet("/lessons/{slug}", async (string slug, HttpContext ctx, AppDbContext db) =>
        {
            Guid userId = ctx.User.UserId();
            var l = await db.PracticeLessons.AsNoTracking().FirstOrDefaultAsync(x => (x.Slug == slug || x.SkillCode == slug) && x.IsPublished);
            if (l is null)
            {
                return Results.NotFound();
            }
            var progress = await db.LessonProgress.AsNoTracking().FirstOrDefaultAsync(p => p.UserId == userId && p.LessonId == l.Id);
            var siblings = await db.PracticeLessons.AsNoTracking().Where(x => x.Track == l.Track && x.IsPublished)
                .OrderBy(x => x.Order).Select(x => new { x.Slug, x.Title, x.Order }).ToListAsync();
            return Results.Ok(new
            {
                l.Slug,
                l.Track,
                l.Order,
                l.Title,
                l.TitleHi,
                l.SkillCode,
                Content = JsonNode.Parse(l.ContentJson),
                Progress = progress is null ? null : new { progress.Status, progress.BestScore, progress.Attempts, progress.CompletedAt },
                Previous = siblings.LastOrDefault(s => s.Order < l.Order),
                Next = siblings.FirstOrDefault(s => s.Order > l.Order),
            });
        });

        api.MapPost("/lessons/{slug}/exercise", async (string slug, HttpContext ctx, AppDbContext db, ModelPaperGenerator generator) =>
        {
            var l = await db.PracticeLessons.AsNoTracking().FirstOrDefaultAsync(x => x.Slug == slug && x.IsPublished);
            if (l?.SkillCode is null || l.Track is not ("word" or "excel"))
            {
                return Results.BadRequest(new { error = "no-exercise", message = "This lesson has no Word/Excel exercise." });
            }
            var paper = await generator.GenerateLessonExerciseAsync(ctx.User.UserId(), l.Track, l.SkillCode);
            return Results.Ok(new { paper.Slug });
        });

        api.MapPost("/lessons/{slug}/progress", async (string slug, LessonProgressRequest req, HttpContext ctx, AppDbContext db) =>
        {
            Guid userId = ctx.User.UserId();
            var l = await db.PracticeLessons.FirstOrDefaultAsync(x => x.Slug == slug);
            if (l is null)
            {
                return Results.NotFound();
            }
            if (req.Status is not ("started" or "completed"))
            {
                return Results.BadRequest(new { error = "status", message = "status must be 'started' or 'completed'." });
            }
            var p = await db.LessonProgress.FirstOrDefaultAsync(x => x.UserId == userId && x.LessonId == l.Id);
            if (p is null)
            {
                p = new LessonProgress { UserId = userId, LessonId = l.Id };
                db.LessonProgress.Add(p);
            }
            p.Attempts++;
            if (p.Status != "completed")
            {
                p.Status = req.Status;
            }
            if (req.Status == "completed")
            {
                p.CompletedAt ??= DateTime.UtcNow;
            }
            if (req.Score is { } s)
            {
                p.BestScore = Math.Max(p.BestScore ?? 0, Math.Clamp(s, 0, 100));
            }
            p.UpdatedAt = DateTime.UtcNow;
            await db.SaveChangesAsync();
            return Results.Ok(new { p.Status, p.BestScore, p.Attempts });
        });
    }

    /// <summary>Finished attempts and best marks per paper for one user (abandoned and unfinished attempts are left out of the best mark).</summary>
    private static async Task<Dictionary<int, PaperStats>> AttemptCountsAsync(AppDbContext db, Guid userId)
    {
        var typing = await db.TypingAttempts.AsNoTracking().Where(a => a.UserId == userId && a.ExamPaperId != null && a.Status != AttemptStatus.InProgress)
            .Select(a => new { Id = a.ExamPaperId!.Value, a.Status, Marks = a.Result != null ? (double?)a.Result.Marks : null }).ToListAsync();
        var eff = await db.EfficiencyAttempts.AsNoTracking().Where(a => a.UserId == userId && a.Status != AttemptStatus.InProgress)
            .Select(a => new { Id = a.ExamPaperId, a.Status, a.Marks }).ToListAsync();
        return typing.Concat(eff).GroupBy(x => x.Id).ToDictionary(
            g => g.Key,
            g => new PaperStats(g.Count(), g.Where(x => x.Status != AttemptStatus.Abandoned).Max(x => x.Marks)));
    }

    internal sealed record PaperStats(int Attempts, double? BestMarks);

    internal static object PaperListItem(ExamPaper p, Dictionary<int, PaperStats> stats) => new
    {
        p.Slug,
        p.Title,
        p.Year,
        p.SetCode,
        p.Shift,
        p.ExamDate,
        p.PaperNumber,
        p.Language,
        p.Kind,
        p.Application,
        p.Difficulty,
        p.PaperType,
        p.Authenticity,
        p.AuthenticityNotes,
        p.DurationSeconds,
        p.MaxMarks,
        p.QualifyingMarks,
        p.IsGenerated,
        WordCount = p.TypingPassage?.WordCount,
        Source = p.SourceReference is null ? null : new { p.SourceReference.Title, p.SourceReference.Url, p.SourceReference.Kind },
        Attempts = stats.GetValueOrDefault(p.Id)?.Attempts ?? 0,
        BestMarks = stats.GetValueOrDefault(p.Id)?.BestMarks,
    };
}
