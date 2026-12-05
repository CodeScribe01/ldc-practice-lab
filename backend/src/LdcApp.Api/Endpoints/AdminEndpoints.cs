using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using LdcApp.Api.Data;
using LdcApp.Api.Infrastructure;
using LdcApp.Api.Services;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.WebUtilities;
using Microsoft.EntityFrameworkCore;
using UglyToad.PdfPig;

namespace LdcApp.Api.Endpoints;

public sealed record PublishRequest(bool Value);
public sealed record PreviewEvaluateRequest(JsonNode State);
public sealed record PassageUpsertRequest(string Slug, string Language, string Title, string? Difficulty, string? Topic, string Text, string? UnicodeText, string? Authenticity, string? SourceKey, bool? IsActive);
public sealed record LessonUpsertRequest(string Slug, string Track, int Order, string Title, string? TitleHi, string? SkillCode, JsonNode Content, bool IsPublished);
public sealed record SourceUpsertRequest(string Key, string Title, string? Url, string? Publisher, string Kind, string? Notes);
public sealed record ExamCycleUpdateRequest(JsonNode Config, bool? Activate);
public sealed record RoleRequest(bool Administrator);

/// <summary>Administrator API (role "Administrator" only): content management, authenticity labels, preview and activation.</summary>
public static class AdminEndpoints
{
    private static readonly HashSet<string> SourceKinds = ["OfficialNotice", "OfficialPaper", "OfficialSample", "IndependentTranscription", "Original", "Other"];

    public static void MapAdminEndpoints(this IEndpointRouteBuilder app)
    {
        var g = app.MapGroup("/api/admin").RequireAuthorization("Admin");

        g.MapGet("/stats", async (AppDbContext db) => Results.Ok(new
        {
            Users = await db.Users.CountAsync(),
            Papers = await db.ExamPapers.CountAsync(p => !p.IsGenerated),
            GeneratedPapers = await db.ExamPapers.CountAsync(p => p.IsGenerated),
            Passages = await db.TypingPassages.CountAsync(),
            Lessons = await db.PracticeLessons.CountAsync(),
            TypingAttempts = await db.TypingAttempts.CountAsync(),
            EfficiencyAttempts = await db.EfficiencyAttempts.CountAsync(),
            ExamAttempts = await db.ExamAttempts.CountAsync(),
            ByAuthenticity = await db.ExamPapers.Where(p => !p.IsGenerated).GroupBy(p => p.Authenticity).Select(x => new { Authenticity = x.Key, Count = x.Count() }).ToListAsync(),
        }));

        MapPapers(g);
        MapPassages(g);
        MapLessons(g);
        MapSources(g);
        MapExamCycles(g);
        MapUsers(g);
    }

    // ------------------------------------------------------------------------------------------------ papers

    private static void MapPapers(RouteGroupBuilder g)
    {
        g.MapGet("/papers", async (AppDbContext db, bool? generated, string? q) =>
        {
            var query = db.ExamPapers.AsNoTracking().Where(p => p.IsGenerated == (generated ?? false));
            if (!string.IsNullOrWhiteSpace(q))
            {
                query = query.Where(p => p.Title.Contains(q) || p.Slug.Contains(q));
            }
            var list = await query.OrderBy(p => p.PaperNumber).ThenBy(p => p.Slug).Take(500).Select(p => new
            {
                p.Slug,
                p.Title,
                p.Year,
                p.PaperNumber,
                p.Language,
                p.Kind,
                p.Application,
                p.Difficulty,
                p.PaperType,
                p.Authenticity,
                p.IsPublished,
                p.IsActive,
                p.IsGenerated,
                Source = p.SourceReference == null ? null : p.SourceReference.Key,
                Tasks = p.Tasks.Count,
                Attempts = db.TypingAttempts.Count(a => a.ExamPaperId == p.Id) + db.EfficiencyAttempts.Count(a => a.ExamPaperId == p.Id),
                p.UpdatedAt,
            }).ToListAsync();
            return Results.Ok(list);
        });

        g.MapGet("/papers/{slug}", async (string slug, PaperImportService importer) =>
            await importer.ExportAsync(slug) is { } json ? Results.Ok(json) : Results.NotFound());

        g.MapPost("/papers/validate", (JsonObject paper, PaperImportService importer) => Results.Ok(importer.Validate(paper)));

        g.MapPost("/papers/import", async (JsonNode body, bool? overwrite, PaperImportService importer) =>
        {
            var papers = body is JsonArray arr ? arr.OfType<JsonObject>().ToList() : body is JsonObject o ? [o] : [];
            if (papers.Count == 0)
            {
                return Results.BadRequest(new { error = "invalid", message = "Send one paper object or an array of papers." });
            }
            var results = new List<object>();
            foreach (var p in papers)
            {
                var (paper, report) = await importer.ImportAsync(p, overwrite ?? false);
                results.Add(new { Slug = p["slug"]?.ToString(), Imported = paper is not null, report.Errors, report.Warnings });
            }
            return Results.Ok(results);
        });

        g.MapPut("/papers/{slug}", async (string slug, JsonObject paper, PaperImportService importer) =>
        {
            if (paper["slug"]?.ToString() != slug)
            {
                return Results.BadRequest(new { error = "invalid", message = "The slug in the body must match the URL." });
            }
            var (saved, report) = await importer.ImportAsync(paper, overwrite: true);
            return saved is null ? Results.BadRequest(new { error = "validation", report.Errors, report.Warnings }) : Results.Ok(new { saved.Slug, report.Warnings });
        });

        g.MapPost("/papers/{slug}/publish", (string slug, PublishRequest req, AppDbContext db) => SetFlag(db, slug, p => p.IsPublished = req.Value));
        g.MapPost("/papers/{slug}/activate", (string slug, PublishRequest req, AppDbContext db) => SetFlag(db, slug, p => p.IsActive = req.Value));

        g.MapDelete("/papers/{slug}", async (string slug, AppDbContext db) =>
        {
            var p = await db.ExamPapers.Include(x => x.Tasks).FirstOrDefaultAsync(x => x.Slug == slug);
            if (p is null)
            {
                return Results.NotFound();
            }
            bool used = await db.TypingAttempts.AnyAsync(a => a.ExamPaperId == p.Id) || await db.EfficiencyAttempts.AnyAsync(a => a.ExamPaperId == p.Id);
            if (used)
            {
                // Results of candidates must stay readable: deactivate instead of deleting.
                p.IsActive = false;
                p.IsPublished = false;
                await db.SaveChangesAsync();
                return Results.Ok(new { deleted = false, deactivated = true, message = "The paper has attempts, so it was deactivated and unpublished instead of deleted." });
            }
            // Remove the paper's own document/spreadsheet template too (unless another paper shares it), so the slug can be imported again.
            int? docId = p.DocumentTemplateId, sheetId = p.SpreadsheetTemplateId;
            db.ExamPapers.Remove(p);
            await db.SaveChangesAsync();
            if (docId is { } d && !await db.ExamPapers.AnyAsync(x => x.DocumentTemplateId == d))
            {
                await db.DocumentTemplates.Where(t => t.Id == d).ExecuteDeleteAsync();
            }
            if (sheetId is { } sh && !await db.ExamPapers.AnyAsync(x => x.SpreadsheetTemplateId == sh))
            {
                await db.SpreadsheetTemplates.Where(t => t.Id == sh).ExecuteDeleteAsync();
            }
            return Results.Ok(new { deleted = true });
        });

        // Runs the evaluator on a state the admin produced in the preview editor: checks a rubric before publishing.
        g.MapPost("/papers/{slug}/preview-evaluate", async (string slug, PreviewEvaluateRequest req, AppDbContext db, EfficiencyAttemptService efficiency) =>
        {
            var paper = await db.ExamPapers.AsNoTracking().Include(p => p.Tasks).Include(p => p.DocumentTemplate).Include(p => p.SpreadsheetTemplate)
                .FirstOrDefaultAsync(p => p.Slug == slug);
            if (paper is null || paper.Kind != "efficiency")
            {
                return Results.NotFound();
            }
            var evaluation = await efficiency.EvaluateAsync(paper, req.State.ToJsonString(), default);
            return Results.Ok(EfficiencyAttemptService.ShapeEvaluation(evaluation, paper));
        });

        // Upload an official PDF (kept as evidence for an official/transcribed paper) and extract its text for transcription.
        g.MapPost("/pdf-extract", async (IFormFile file, string? sourceKey, AppDbContext db) =>
        {
            if (file.Length == 0 || file.Length > 25 * 1024 * 1024)
            {
                return Results.BadRequest(new { error = "invalid", message = "Upload a PDF of at most 25 MB." });
            }
            using var ms = new MemoryStream();
            await file.CopyToAsync(ms);
            byte[] bytes = ms.ToArray();
            if (bytes.Length < 5 || Encoding.ASCII.GetString(bytes, 0, 5) != "%PDF-")
            {
                return Results.BadRequest(new { error = "invalid", message = "The file is not a PDF." });
            }
            var pages = new List<object>();
            try
            {
                using var pdf = PdfDocument.Open(bytes);
                foreach (var page in pdf.GetPages())
                {
                    pages.Add(new { page.Number, Text = page.Text, Words = page.GetWords().Count() });
                }
            }
            catch (Exception ex)
            {
                return Results.BadRequest(new { error = "invalid", message = "The PDF could not be read: " + ex.Message });
            }
            int? sourceId = sourceKey is null ? null : await db.SourceReferences.Where(s => s.Key == sourceKey).Select(s => (int?)s.Id).FirstOrDefaultAsync();
            var stored = new StoredFile
            {
                FileName = Path.GetFileName(file.FileName),
                ContentType = "application/pdf",
                Length = bytes.Length,
                Sha256 = Convert.ToHexString(SHA256.HashData(bytes)),
                Content = bytes,
                SourceReferenceId = sourceId,
            };
            db.StoredFiles.Add(stored);
            await db.SaveChangesAsync();
            return Results.Ok(new
            {
                FileId = stored.Id,
                stored.Sha256,
                Pages = pages,
                Note = "Text extracted automatically. Hindi in legacy fonts (Kruti Dev / DevLys) comes out as ASCII; use the converter to decode it and check every line against the PDF before marking a transcription as verified. Image-only pages have no text.",
            });
        }).DisableAntiforgery();

        g.MapGet("/files/{id:int}", async (int id, AppDbContext db) =>
            await db.StoredFiles.AsNoTracking().FirstOrDefaultAsync(f => f.Id == id) is { } f
                ? Results.File(f.Content, f.ContentType, f.FileName)
                : Results.NotFound());
    }

    private static async Task<IResult> SetFlag(AppDbContext db, string slug, Action<ExamPaper> set)
    {
        var p = await db.ExamPapers.FirstOrDefaultAsync(x => x.Slug == slug);
        if (p is null)
        {
            return Results.NotFound();
        }
        set(p);
        await db.SaveChangesAsync();
        return Results.Ok(new { p.Slug, p.IsPublished, p.IsActive });
    }

    // ------------------------------------------------------------------------------------------------ passages

    private static void MapPassages(RouteGroupBuilder g)
    {
        g.MapGet("/passages", async (AppDbContext db, string? language) =>
            Results.Ok(await db.TypingPassages.AsNoTracking().Where(p => language == null || p.Language == language)
                .OrderBy(p => p.Language).ThenBy(p => p.Slug)
                .Select(p => new { p.Slug, p.Language, p.Title, p.Difficulty, p.Topic, p.WordCount, p.Authenticity, p.IsActive, p.Text, p.UnicodeText, SourceKey = p.SourceReference != null ? p.SourceReference.Key : null }).ToListAsync()));

        g.MapPut("/passages/{slug}", async (string slug, PassageUpsertRequest req, AppDbContext db) =>
        {
            if (req.Slug != slug || !System.Text.RegularExpressions.Regex.IsMatch(slug, "^[a-z0-9-]{3,80}$"))
            {
                return Results.BadRequest(new { error = "invalid", message = "Slug must be 3–80 lowercase letters, digits or hyphens and match the URL." });
            }
            if (req.Language is not ("hi" or "en") || string.IsNullOrWhiteSpace(req.Text))
            {
                return Results.BadRequest(new { error = "invalid", message = "Language must be hi or en and text is required." });
            }
            if (req.Language == "hi" && req.Text.Any(c => c > 126 || (c < 32 && !char.IsWhiteSpace(c))))
            {
                return Results.BadRequest(new { error = "invalid", message = "Hindi text must be DevLys 010 keystrokes (printable ASCII). Convert it from Unicode with the converter first." });
            }
            string authenticity = req.Authenticity ?? Authenticity.PracticeExercise;
            if (!Authenticity.All.Contains(authenticity))
            {
                return Results.BadRequest(new { error = "invalid", message = "Unknown authenticity." });
            }
            int? sourceId = req.SourceKey is null ? null : await db.SourceReferences.Where(s => s.Key == req.SourceKey).Select(s => (int?)s.Id).FirstOrDefaultAsync();
            if (authenticity is Authenticity.OfficialOriginal or Authenticity.VerifiedTranscription && sourceId is null)
            {
                return Results.BadRequest(new { error = "invalid", message = "Official or transcribed passages need a valid source." });
            }
            var p = await db.TypingPassages.FirstOrDefaultAsync(x => x.Slug == slug) ?? db.TypingPassages.Add(new TypingPassage { Slug = slug }).Entity;
            p.Language = req.Language;
            p.Title = req.Title;
            p.Difficulty = req.Difficulty ?? "intermediate";
            p.Topic = req.Topic;
            p.Text = req.Text.Replace("\r\n", "\n", StringComparison.Ordinal).Trim();
            p.UnicodeText = req.Language == "hi" ? req.UnicodeText : null;
            p.WordCount = p.Text.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries).Length;
            p.Authenticity = authenticity;
            p.SourceReferenceId = sourceId;
            p.IsActive = req.IsActive ?? true;
            await db.SaveChangesAsync();
            return Results.Ok(new { p.Slug, p.WordCount });
        });
    }

    // ------------------------------------------------------------------------------------------------ lessons

    private static void MapLessons(RouteGroupBuilder g)
    {
        g.MapGet("/lessons", async (AppDbContext db) =>
            Results.Ok(await db.PracticeLessons.AsNoTracking().OrderBy(l => l.Track).ThenBy(l => l.Order)
                .Select(l => new { l.Slug, l.Track, l.Order, l.Title, l.TitleHi, l.SkillCode, l.IsPublished, Content = l.ContentJson }).ToListAsync()));

        g.MapPut("/lessons/{slug}", async (string slug, LessonUpsertRequest req, AppDbContext db) =>
        {
            if (req.Slug != slug || req.Track is not ("typing-hi" or "typing-en" or "word" or "excel") || string.IsNullOrWhiteSpace(req.Title))
            {
                return Results.BadRequest(new { error = "invalid", message = "Slug must match, track must be typing-hi, typing-en, word or excel, and title is required." });
            }
            var l = await db.PracticeLessons.FirstOrDefaultAsync(x => x.Slug == slug) ?? db.PracticeLessons.Add(new PracticeLesson { Slug = slug }).Entity;
            l.Track = req.Track;
            l.Order = req.Order;
            l.Title = req.Title;
            l.TitleHi = req.TitleHi;
            l.SkillCode = req.SkillCode;
            l.ContentJson = req.Content.ToJsonString();
            l.IsPublished = req.IsPublished;
            await db.SaveChangesAsync();
            return Results.Ok(new { l.Slug });
        });
    }

    // ------------------------------------------------------------------------------------------------ sources

    private static void MapSources(RouteGroupBuilder g)
    {
        g.MapGet("/sources", async (AppDbContext db) =>
            Results.Ok(await db.SourceReferences.AsNoTracking().OrderBy(s => s.Key)
                .Select(s => new { s.Key, s.Title, s.Url, s.Publisher, s.Kind, s.Notes, Papers = db.ExamPapers.Count(p => p.SourceReferenceId == s.Id), Passages = db.TypingPassages.Count(p => p.SourceReferenceId == s.Id) }).ToListAsync()));

        g.MapPut("/sources/{key}", async (string key, SourceUpsertRequest req, AppDbContext db) =>
        {
            if (req.Key != key || !System.Text.RegularExpressions.Regex.IsMatch(key, "^[a-z0-9-]{3,60}$") || !SourceKinds.Contains(req.Kind))
            {
                return Results.BadRequest(new { error = "invalid", message = $"Key must be 3–60 lowercase letters/digits/hyphens; kind one of {string.Join(", ", SourceKinds)}." });
            }
            if (req.Url is { Length: > 0 } url && !(Uri.TryCreate(url, UriKind.Absolute, out var u) && u.Scheme is "http" or "https"))
            {
                return Results.BadRequest(new { error = "invalid", message = "URL must be an http(s) address." });
            }
            var s = await db.SourceReferences.FirstOrDefaultAsync(x => x.Key == key) ?? db.SourceReferences.Add(new SourceReference { Key = key }).Entity;
            s.Title = req.Title;
            s.Url = req.Url;
            s.Publisher = req.Publisher;
            s.Kind = req.Kind;
            s.Notes = req.Notes;
            s.AccessedAt ??= DateTime.UtcNow;
            await db.SaveChangesAsync();
            return Results.Ok(new { s.Key });
        });

        g.MapDelete("/sources/{key}", async (string key, AppDbContext db) =>
        {
            var s = await db.SourceReferences.FirstOrDefaultAsync(x => x.Key == key);
            if (s is null)
            {
                return Results.NotFound();
            }
            if (await db.ExamPapers.AnyAsync(p => p.SourceReferenceId == s.Id) || await db.TypingPassages.AnyAsync(p => p.SourceReferenceId == s.Id))
            {
                return Results.Conflict(new { error = "in-use", message = "Papers or passages cite this source." });
            }
            db.SourceReferences.Remove(s);
            await db.SaveChangesAsync();
            return Results.Ok(new { deleted = true });
        });
    }

    // ------------------------------------------------------------------------------------------------ exam cycles

    private static void MapExamCycles(RouteGroupBuilder g)
    {
        g.MapGet("/exam-cycles", async (AppDbContext db) =>
            Results.Ok(await db.ExamCycles.AsNoTracking().OrderByDescending(c => c.IsActive).ThenBy(c => c.Code)
                .Select(c => new { c.Code, c.Name, c.IsActive, c.NoticeReference, c.NoticeUrl, Config = c.ConfigJson }).ToListAsync()));

        g.MapPut("/exam-cycles/{code}", async (string code, ExamCycleUpdateRequest req, AppDbContext db) =>
        {
            var cycle = await db.ExamCycles.FirstOrDefaultAsync(c => c.Code == code);
            if (cycle is null)
            {
                return Results.NotFound();
            }
            ExamCycleConfig parsed;
            try
            {
                parsed = ExamConfigService.Parse(req.Config.ToJsonString());
            }
            catch (JsonException ex)
            {
                return Results.BadRequest(new { error = "invalid", message = "Configuration is not valid: " + ex.Message });
            }
            if (parsed.Code != code || parsed.Papers.Count != 4 || parsed.Papers.Any(p => p.MaxMarks <= 0 || p.QualifyingMarks < 0 || p.QualifyingMarks > p.MaxMarks || p.DurationSeconds < 60))
            {
                return Results.BadRequest(new { error = "invalid", message = "The configuration must keep the same code and define 4 papers with valid marks and durations." });
            }
            cycle.ConfigJson = req.Config.ToJsonString();
            cycle.Name = parsed.Name;
            if (req.Activate == true && !cycle.IsActive)
            {
                await db.ExamCycles.Where(c => c.IsActive).ExecuteUpdateAsync(s => s.SetProperty(c => c.IsActive, false));
                cycle.IsActive = true;
            }
            await db.SaveChangesAsync();
            return Results.Ok(new { cycle.Code, cycle.IsActive });
        });
    }

    // ------------------------------------------------------------------------------------------------ users

    private static void MapUsers(RouteGroupBuilder g)
    {
        g.MapGet("/users", async (AppDbContext db, string? q, int? page) =>
        {
            int p = Math.Max(1, page ?? 1);
            var query = db.Users.AsNoTracking();
            if (!string.IsNullOrWhiteSpace(q))
            {
                query = query.Where(u => u.Email!.Contains(q) || u.DisplayName.Contains(q));
            }
            int total = await query.CountAsync();
            var adminRole = await db.Roles.Where(r => r.Name == Roles.Administrator).Select(r => r.Id).FirstOrDefaultAsync();
            var users = await query.OrderByDescending(u => u.CreatedAt).Skip((p - 1) * 50).Take(50).Select(u => new
            {
                u.Id,
                u.Email,
                u.DisplayName,
                u.CreatedAt,
                u.LastLoginAt,
                IsAdmin = db.UserRoles.Any(r => r.UserId == u.Id && r.RoleId == adminRole),
                LockedOut = u.LockoutEnd != null && u.LockoutEnd > DateTimeOffset.UtcNow,
                Attempts = db.TypingAttempts.Count(a => a.UserId == u.Id) + db.EfficiencyAttempts.Count(a => a.UserId == u.Id),
            }).ToListAsync();
            return Results.Ok(new { total, page = p, users });
        });

        g.MapPost("/users/{id:guid}/roles", async (Guid id, RoleRequest req, UserManager<AppUser> users, HttpContext ctx) =>
        {
            var user = await users.FindByIdAsync(id.ToString());
            if (user is null)
            {
                return Results.NotFound();
            }
            if (!req.Administrator && ctx.User.UserId() == id)
            {
                return Results.BadRequest(new { error = "invalid", message = "You cannot remove your own administrator role." });
            }
            bool isAdmin = await users.IsInRoleAsync(user, Roles.Administrator);
            if (req.Administrator && !isAdmin)
            {
                await users.AddToRoleAsync(user, Roles.Administrator);
            }
            else if (!req.Administrator && isAdmin)
            {
                await users.RemoveFromRoleAsync(user, Roles.Administrator);
            }
            return Results.Ok(new { id, administrator = req.Administrator });
        });

        // Sends the user a password-reset email (the administrator never sees or sets the password).
        g.MapPost("/users/{id:guid}/reset-link", async (Guid id, UserManager<AppUser> users, IEmailSender email, IConfiguration config, HttpContext ctx) =>
        {
            var user = await users.FindByIdAsync(id.ToString());
            if (user?.Email is null)
            {
                return Results.NotFound();
            }
            string token = WebEncoders.Base64UrlEncode(Encoding.UTF8.GetBytes(await users.GeneratePasswordResetTokenAsync(user)));
            string baseUrl = PublicLinks.AppBaseUrl(config, ctx);
            string link = $"{baseUrl}/reset-password?email={Uri.EscapeDataString(user.Email)}&token={token}";
            await email.SendAsync(user.Email, "Reset your LDC Practice Lab password",
                $"Hello {user.DisplayName},\n\nAn administrator sent you a link to set a new password:\n{link}\n\nIf you did not expect this, contact the administrator.");
            return Results.Ok(new { sent = true });
        });
    }
}
