using System.Globalization;
using System.Text.Json.Nodes;
using LdcApp.Api.Data;
using LdcApp.Api.Infrastructure;
using LdcApp.Api.Services.Generation;
using Microsoft.EntityFrameworkCore;

namespace LdcApp.Api.Services;

/// <summary>
/// Loads the content folder into the database on startup. Only missing items are inserted, so changes an administrator
/// makes in the admin panel are never overwritten. Content is never invented here: every item comes from a file in
/// content/ with its authenticity label, or from the model-paper generator (always labelled MODEL PAPER).
/// </summary>
public sealed class ContentSeeder(
    AppDbContext db,
    PaperImportService importer,
    ModelPaperGenerator generator,
    IConfiguration config,
    IWebHostEnvironment env,
    ILogger<ContentSeeder> logger)
{
    private int added;

    public async Task SeedAsync(CancellationToken ct = default)
    {
        string root = ContentPaths.Resolve(config, env);
        if (!Directory.Exists(root))
        {
            logger.LogWarning("Content folder not found ({Root}); skipping content seeding.", root);
            return;
        }
        added = 0;
        await SeedExamCyclesAsync(root, ct);
        await SeedSourcesAsync(root, ct);
        await SeedSkillsAsync(root, ct);
        await SeedPassagesAsync(root, ct);
        await SeedPapersAsync(root, ct);
        await SeedLessonsAsync(root, ct);
        if (config.GetValue("Content:SeedModelPapers", true))
        {
            await SeedModelPapersAsync(ct);
            await SeedRankedEfficiencySetsAsync(ct);
        }
        logger.LogInformation("Content seeding finished: {Added} item(s) added from {Root}.", added, root);
    }

    private static JsonObject Read(string path) =>
        JsonNode.Parse(File.ReadAllText(path)) as JsonObject ?? throw new InvalidOperationException($"{path} is not a JSON object.");

    private static string? Str(JsonObject o, string key) => o[key] is JsonValue v && v.TryGetValue<string>(out var s) ? s : null;

    private async Task SeedExamCyclesAsync(string root, CancellationToken ct)
    {
        string dir = Path.Combine(root, "exam-cycles");
        if (!Directory.Exists(dir))
        {
            return;
        }
        foreach (string file in Directory.GetFiles(dir, "*.json"))
        {
            var json = Read(file);
            string code = Str(json, "code") ?? Path.GetFileNameWithoutExtension(file);
            if (await db.ExamCycles.AnyAsync(c => c.Code == code, ct))
            {
                continue;
            }
            ExamConfigService.Parse(json.ToJsonString()); // validates the file
            bool active = json["isActive"]?.GetValue<bool>() ?? false;
            if (active)
            {
                await db.ExamCycles.Where(c => c.IsActive).ExecuteUpdateAsync(s => s.SetProperty(c => c.IsActive, false), ct);
            }
            db.ExamCycles.Add(new ExamCycle
            {
                Code = code,
                Name = Str(json, "name") ?? code,
                NoticeReference = Str(json, "noticeReference"),
                NoticeUrl = Str(json, "noticeUrl"),
                NoticeDate = DateTime.TryParse(Str(json, "noticeDate"), CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal | DateTimeStyles.AdjustToUniversal, out var d) ? d : null,
                ConfigJson = json.ToJsonString(),
                IsActive = active,
            });
            await db.SaveChangesAsync(ct);
            added++;
        }
    }

    private async Task SeedSourcesAsync(string root, CancellationToken ct)
    {
        string file = Path.Combine(root, "sources.json");
        if (!File.Exists(file))
        {
            return;
        }
        var existing = (await db.SourceReferences.Select(s => s.Key).ToListAsync(ct)).ToHashSet();
        foreach (var node in Read(file)["sources"] as JsonArray ?? [])
        {
            if (node is not JsonObject s || Str(s, "key") is not { } key || existing.Contains(key))
            {
                continue;
            }
            db.SourceReferences.Add(new SourceReference
            {
                Key = key,
                Title = Str(s, "title") ?? key,
                Url = Str(s, "url"),
                Publisher = Str(s, "publisher"),
                Kind = Str(s, "kind") ?? "Other",
                Notes = Str(s, "notes"),
                AccessedAt = DateTime.TryParse(Str(s, "accessed"), CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal | DateTimeStyles.AdjustToUniversal, out var d) ? d : null,
            });
            added++;
        }
        await db.SaveChangesAsync(ct);
    }

    private async Task SeedSkillsAsync(string root, CancellationToken ct)
    {
        string file = Path.Combine(root, "skills.json");
        if (!File.Exists(file))
        {
            return;
        }
        var existing = (await db.SkillCategories.Select(s => s.Code).ToListAsync(ct)).ToHashSet();
        foreach (var node in Read(file)["skills"] as JsonArray ?? [])
        {
            if (node is not JsonObject s || Str(s, "code") is not { } code || existing.Contains(code))
            {
                continue;
            }
            db.SkillCategories.Add(new SkillCategory
            {
                Code = code,
                Application = Str(s, "application") ?? code.Split('.')[0],
                Name = Str(s, "name") ?? code,
                NameHi = Str(s, "nameHi"),
            });
            added++;
        }
        await db.SaveChangesAsync(ct);
    }

    /// <summary>
    /// Typing passages. Exam-length passages (400 Hindi / 500 English words) also become practice papers so that they can
    /// be used in the full exam simulation.
    /// </summary>
    private async Task SeedPassagesAsync(string root, CancellationToken ct)
    {
        int? original = await db.SourceReferences.Where(s => s.Key == "original-content").Select(s => (int?)s.Id).FirstOrDefaultAsync(ct);
        var (_, cfg) = await GetConfigAsync(ct);
        foreach (string lang in new[] { "hi", "en" })
        {
            string dir = Path.Combine(root, "passages", lang);
            if (!Directory.Exists(dir))
            {
                continue;
            }
            foreach (string file in Directory.GetFiles(dir, "*.json").Order(StringComparer.Ordinal))
            {
                var p = Read(file);
                string slug = Str(p, "slug") ?? Path.GetFileNameWithoutExtension(file);
                string unicode = Str(p, "text") ?? "";
                string? typed = lang == "hi" ? Str(p, "devlys") : unicode;
                if (string.IsNullOrWhiteSpace(typed))
                {
                    logger.LogWarning("Passage {Slug} has no DevLys text; run 'npm run content:build' in frontend/. Skipped.", slug);
                    continue;
                }
                int words = typed.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries).Length;
                if (!await db.TypingPassages.AnyAsync(x => x.Slug == slug, ct))
                {
                    db.TypingPassages.Add(new TypingPassage
                    {
                        Slug = slug,
                        Language = lang,
                        Title = Str(p, "title") ?? slug,
                        Difficulty = Str(p, "difficulty") ?? "intermediate",
                        Topic = Str(p, "topic"),
                        Text = typed,
                        UnicodeText = lang == "hi" ? unicode : null,
                        WordCount = words,
                        Authenticity = Str(p, "authenticity") ?? Authenticity.PracticeExercise,
                        SourceReferenceId = original,
                    });
                    await db.SaveChangesAsync(ct);
                    added++;
                }

                int number = lang == "hi" ? 1 : 2;
                var spec = cfg?.Papers.FirstOrDefault(x => x.Number == number);
                int examWords = spec?.PassageWords ?? (lang == "hi" ? 400 : 500);
                string name = lang == "hi" ? "Hindi typing (DevLys 010)" : "English typing";
                // hi-hard-03 → the ranked practice set model-hi-hard-03 (MODEL PAPER); other exam-length passages → practice-<slug>.
                var level = LevelSet.Match(slug);
                string paperSlug = level.Success ? $"model-{lang}-{level.Groups[2].Value}-{level.Groups[3].Value}" : "practice-" + slug;
                string levelName = level.Success ? char.ToUpperInvariant(level.Groups[2].Value[0]) + level.Groups[2].Value[1..] : "";
                if (words >= examWords * 0.9 && !await db.ExamPapers.AnyAsync(x => x.Slug == paperSlug, ct))
                {
                    var json = new JsonObject
                    {
                        ["slug"] = paperSlug,
                        ["title"] = level.Success
                            ? $"MODEL PAPER · {name} · {levelName} set {int.Parse(level.Groups[3].Value)} · {Str(p, "title")}"
                            : $"Practice passage · {name} · {Str(p, "title")}",
                        ["examCycle"] = cfg?.Code,
                        ["paperNumber"] = number,
                        ["language"] = lang,
                        ["kind"] = "typing",
                        ["difficulty"] = level.Success ? level.Groups[2].Value : Str(p, "difficulty") ?? "advanced",
                        ["paperType"] = level.Success ? PaperTypes.Model : PaperTypes.Practice,
                        ["authenticity"] = level.Success ? Authenticity.ModelPaper : Authenticity.PracticeExercise,
                        ["authenticityNotes"] = level.Success
                            ? $"Model paper: an original passage written for this app at the official length, ranked {levelName} by how hard it is to type. Not an RSSB or previous-year paper."
                            : "Original passage written for this app at the official length. Not an RSSB passage.",
                        ["source"] = "original-content",
                        ["durationSeconds"] = spec?.DurationSeconds ?? 600,
                        ["maxMarks"] = spec?.MaxMarks ?? 25,
                        ["qualifyingMarks"] = spec?.QualifyingMarks ?? 9,
                        ["passage"] = new JsonObject
                        {
                            ["slug"] = slug,
                            ["title"] = Str(p, "title"),
                            ["difficulty"] = Str(p, "difficulty"),
                            ["topic"] = Str(p, "topic"),
                            ["text"] = typed,
                            ["unicodeText"] = lang == "hi" ? unicode : null,
                        },
                    };
                    await ImportAsync(json, ct);
                }
            }
        }
    }

    private async Task SeedPapersAsync(string root, CancellationToken ct)
    {
        string dir = Path.Combine(root, "papers");
        if (!Directory.Exists(dir))
        {
            return;
        }
        foreach (string file in Directory.GetFiles(dir, "*.json").Order(StringComparer.Ordinal))
        {
            var json = Read(file);
            string? slug = Str(json, "slug");
            if (slug is null || await db.ExamPapers.AnyAsync(p => p.Slug == slug, ct))
            {
                continue;
            }
            await ImportAsync(json, ct);
        }
    }

    private async Task SeedLessonsAsync(string root, CancellationToken ct)
    {
        string file = Path.Combine(root, "lessons", "lesson-text.json");
        if (!File.Exists(file))
        {
            return;
        }
        var existing = (await db.PracticeLessons.Select(l => l.Slug).ToListAsync(ct)).ToHashSet();
        var order = new Dictionary<string, int>();
        foreach (var node in Read(file)["lessons"] as JsonArray ?? [])
        {
            if (node is not JsonObject l || Str(l, "code") is not { } code)
            {
                continue;
            }
            string track = Str(l, "track") ?? code.Split('.')[0];
            order[track] = order.GetValueOrDefault(track) + 1;
            string slug = code.Replace('.', '-').ToLowerInvariant();
            if (existing.Contains(slug))
            {
                continue;
            }
            db.PracticeLessons.Add(new PracticeLesson
            {
                Slug = slug,
                Track = track,
                Order = order[track],
                Title = Str(l, "titleEn") ?? code,
                TitleHi = Str(l, "titleHi"),
                SkillCode = code,
                ContentJson = l.ToJsonString(),
                IsPublished = true,
            });
            added++;
        }
        await db.SaveChangesAsync(ct);
    }

    /// <summary>A fixed set of public model papers (same seeds on every installation).</summary>
    /// <summary>Passages written as ranked practice sets: hi-medium-01 … en-extreme-10.</summary>
    private static readonly System.Text.RegularExpressions.Regex LevelSet = new(@"^(hi|en)-(medium|hard|extreme)-(\d\d)$");

    private async Task SeedModelPapersAsync(CancellationToken ct)
    {
        var plan = new (string Kind, int Count, int SeedBase)[] { ("typing-hi", 3, 1100), ("typing-en", 3, 2100), ("word", 4, 3100), ("excel", 4, 4100) };
        foreach (var (kind, count, seedBase) in plan)
        {
            for (int i = 1; i <= count; i++)
            {
                string slug = $"model-{kind}-set-{i:D2}";
                if (await db.ExamPapers.AnyAsync(p => p.Slug == slug, ct))
                {
                    continue;
                }
                try
                {
                    var json = await generator.BuildAsync(kind, i == count ? "hard" : "standard", seedBase + i, slug, ct);
                    json["title"] = json["title"]!.GetValue<string>().Replace($"Set {seedBase + i}", $"Set {i}", StringComparison.Ordinal);
                    await ImportAsync(json, ct);
                }
                catch (Exception ex) when (ex is ApiException or InvalidOperationException)
                {
                    logger.LogWarning(ex, "Could not generate model paper {Slug}.", slug);
                }
            }
        }
    }

    /// <summary>Ranked Word/Excel practice sets: 10 per level (model-word-medium-01 … model-excel-extreme-10).</summary>
    private async Task SeedRankedEfficiencySetsAsync(CancellationToken ct)
    {
        var existing = (await db.ExamPapers.Where(p => p.Slug.StartsWith("model-word-") || p.Slug.StartsWith("model-excel-")).Select(p => p.Slug).ToListAsync(ct)).ToHashSet();
        foreach (string kind in new[] { "word", "excel" })
        {
            foreach (string level in PaperLevels.Ranked)
            {
                for (int i = 1; i <= 10; i++)
                {
                    if (existing.Contains($"model-{kind}-{level}-{i:D2}"))
                    {
                        continue;
                    }
                    // A seed can rarely leave no conflict-free task for a question: try a few others.
                    for (int attempt = 0; attempt < 5; attempt++)
                    {
                        try
                        {
                            await ImportAsync(await generator.BuildRankedAsync(kind, level, i, attempt, ct), ct);
                            break;
                        }
                        catch (Exception ex) when (ex is ApiException or InvalidOperationException)
                        {
                            logger.LogWarning(ex, "Could not build ranked set {Kind} {Level} {Number} (attempt {Attempt}).", kind, level, i, attempt + 1);
                        }
                    }
                }
            }
        }
    }

    private async Task ImportAsync(JsonObject json, CancellationToken ct)
    {
        var (paper, report) = await importer.ImportAsync(json, overwrite: false, generatedFor: null, ct);
        if (paper is null)
        {
            logger.LogWarning("Paper {Slug} was not imported: {Errors}", Str(json, "slug"), string.Join("; ", report.Errors));
            return;
        }
        foreach (string w in report.Warnings)
        {
            logger.LogInformation("Paper {Slug}: {Warning}", paper.Slug, w);
        }
        added++;
    }

    private async Task<(ExamCycle? Cycle, ExamCycleConfig? Config)> GetConfigAsync(CancellationToken ct)
    {
        var cycle = await db.ExamCycles.AsNoTracking().FirstOrDefaultAsync(c => c.IsActive, ct);
        return cycle is null ? (null, null) : (cycle, ExamConfigService.Parse(cycle.ConfigJson));
    }
}
