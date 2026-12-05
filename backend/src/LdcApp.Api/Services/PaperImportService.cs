using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using LdcApp.Api.Data;
using LdcApp.Core.Efficiency;
using Microsoft.EntityFrameworkCore;

namespace LdcApp.Api.Services;

public sealed record ValidationReport(List<string> Errors, List<string> Warnings)
{
    public bool IsValid => Errors.Count == 0;
}

/// <summary>
/// Imports papers from the structured JSON format documented in docs/content-format.md. Used by the content seeder,
/// the admin import screen and the model-paper generator, so every paper passes the same validation.
/// </summary>
public sealed partial class PaperImportService(AppDbContext db)
{
    private static readonly HashSet<string> WordKinds = ["run", "para", "cell", "table", "page", "header", "footer", "pageNumber", "replace"];
    private static readonly HashSet<string> ExcelKinds = ["cellStyle", "formula", "value", "sheet", "colWidth", "rowHeight", "cellText"];

    public ValidationReport Validate(JsonObject paper)
    {
        var errors = new List<string>();
        var warnings = new List<string>();
        string? slug = Str(paper, "slug");
        if (string.IsNullOrWhiteSpace(slug) || !SlugRegex().IsMatch(slug))
        {
            errors.Add("slug is required (lowercase letters, digits and hyphens).");
        }
        if (string.IsNullOrWhiteSpace(Str(paper, "title")))
        {
            errors.Add("title is required.");
        }
        string kind = Str(paper, "kind") ?? "";
        if (kind is not ("typing" or "efficiency"))
        {
            errors.Add("kind must be 'typing' or 'efficiency'.");
        }
        string authenticity = Str(paper, "authenticity") ?? "";
        if (!Authenticity.All.Contains(authenticity))
        {
            errors.Add($"authenticity must be one of {string.Join(", ", Authenticity.All)}.");
        }
        string paperType = Str(paper, "paperType") ?? "";
        if (!PaperTypes.All.Contains(paperType))
        {
            errors.Add($"paperType must be one of {string.Join(", ", PaperTypes.All)}.");
        }
        if (paperType == PaperTypes.PreviousYear && authenticity is not (Authenticity.OfficialOriginal or Authenticity.VerifiedTranscription))
        {
            errors.Add("A previous-year paper must be an official original or a verified transcription.");
        }
        if (paperType == PaperTypes.Model && authenticity != Authenticity.ModelPaper)
        {
            errors.Add("A model paper must have authenticity 'ModelPaper'.");
        }
        if (authenticity is Authenticity.OfficialOriginal or Authenticity.VerifiedTranscription && string.IsNullOrEmpty(Str(paper, "source")))
        {
            errors.Add("Official and transcribed papers must cite a source (source key).");
        }
        int paperNumber = Int(paper, "paperNumber") ?? 0;
        if (paperNumber is < 1 or > 4)
        {
            errors.Add("paperNumber must be 1–4.");
        }
        double maxMarks = Dbl(paper, "maxMarks") ?? 25;
        int duration = Int(paper, "durationSeconds") ?? 600;
        if (duration is < 10 or > 3600)
        {
            errors.Add("durationSeconds must be between 10 and 3600.");
        }
        else if (duration != 600)
        {
            warnings.Add($"durationSeconds is {duration}; every official Phase-II paper is 10 minutes (600 s).");
        }

        if (kind == "typing")
        {
            if (paper["passage"] is not JsonObject passage || string.IsNullOrWhiteSpace(Str(passage, "text")))
            {
                errors.Add("A typing paper needs passage.text.");
            }
            else if (Str(paper, "language") == "hi" && Str(passage, "text")!.Any(c => c > 126 || (c < 32 && !char.IsWhiteSpace(c))))
            {
                errors.Add("Hindi passage.text must be DevLys 010 keystrokes (printable ASCII only). Use the admin converter to produce it from Unicode.");
            }
        }
        else if (kind == "efficiency")
        {
            string app = Str(paper, "application") ?? "";
            if (app is not ("word" or "excel"))
            {
                errors.Add("application must be 'word' or 'excel' for efficiency papers.");
            }
            var template = app == "word" ? paper["document"] as JsonObject : paper["spreadsheet"] as JsonObject;
            if (template is null)
            {
                errors.Add(app == "word" ? "document is required." : "spreadsheet is required.");
            }
            var tasks = paper["tasks"] as JsonArray ?? [];
            if (tasks.Count == 0)
            {
                errors.Add("At least one task is required.");
            }
            double sum = 0;
            var blockIds = template is null || app != "word" ? new HashSet<string>() : CollectBlockIds(template);
            int i = 0;
            foreach (var t in tasks)
            {
                i++;
                if (t is not JsonObject task)
                {
                    errors.Add($"Task {i} is not an object.");
                    continue;
                }
                sum += Dbl(task, "marks") ?? 0;
                if (string.IsNullOrWhiteSpace(Str(task, "instruction")))
                {
                    errors.Add($"Task {i}: instruction is required.");
                }
                if (string.IsNullOrWhiteSpace(Str(task, "skill")))
                {
                    warnings.Add($"Task {i}: skill is empty (analytics will group it as 'other').");
                }
                var checks = task["checks"] as JsonArray ?? [];
                if (checks.Count == 0)
                {
                    errors.Add($"Task {i}: at least one check is required so the task can be evaluated.");
                }
                foreach (var c in checks)
                {
                    string ck = c?["kind"]?.GetValue<string>() ?? "";
                    var allowed = app == "word" ? WordKinds : ExcelKinds;
                    if (!allowed.Contains(ck))
                    {
                        errors.Add($"Task {i}: unknown check kind '{ck}' for {app}.");
                    }
                    if (app == "word" && c?["target"]?["block"]?.GetValue<string>() is { } b && !blockIds.Contains(b))
                    {
                        errors.Add($"Task {i}: target block '{b}' does not exist in the document.");
                    }
                    if (app == "excel" && c?["range"]?.GetValue<string>() is { } range && !RangeRegex().IsMatch(range))
                    {
                        errors.Add($"Task {i}: range '{range}' is not a valid A1 range.");
                    }
                }
                try
                {
                    JsonSerializer.Deserialize<List<RubricCheck>>(checks.ToJsonString(), RubricJson.Options);
                }
                catch (JsonException ex)
                {
                    errors.Add($"Task {i}: checks are malformed ({ex.Message}).");
                }
            }
            if (Math.Abs(sum - maxMarks) > 0.001)
            {
                warnings.Add($"Task marks add up to {sum}, not {maxMarks}.");
            }
            int? expected = Int(paper, "questions");
            if (expected is { } q && q != tasks.Count)
            {
                warnings.Add($"{tasks.Count} tasks found; the paper says {q}.");
            }
        }
        return new ValidationReport(errors, warnings);
    }

    private static HashSet<string> CollectBlockIds(JsonObject document)
    {
        var ids = new HashSet<string>();
        foreach (var node in document["doc"]?["content"] as JsonArray ?? [])
        {
            if (node?["attrs"]?["blockId"]?.GetValue<string>() is { } id)
            {
                ids.Add(id);
            }
        }
        return ids;
    }

    /// <summary>Validates and inserts (or replaces, if <paramref name="overwrite"/>) a paper. Returns the paper and the report.</summary>
    public async Task<(ExamPaper? Paper, ValidationReport Report)> ImportAsync(JsonObject json, bool overwrite, Guid? generatedFor = null, CancellationToken ct = default)
    {
        var report = Validate(json);
        if (!report.IsValid)
        {
            return (null, report);
        }
        string slug = Str(json, "slug")!;
        var existing = await db.ExamPapers.Include(p => p.Tasks).FirstOrDefaultAsync(p => p.Slug == slug, ct);
        if (existing is not null && !overwrite)
        {
            report.Errors.Add($"A paper with slug '{slug}' already exists.");
            return (null, report);
        }

        int? sourceId = null;
        if (Str(json, "source") is { } sourceKey)
        {
            sourceId = await db.SourceReferences.Where(s => s.Key == sourceKey).Select(s => (int?)s.Id).FirstOrDefaultAsync(ct);
            if (sourceId is null)
            {
                report.Warnings.Add($"Source '{sourceKey}' not found; add it under Sources.");
            }
        }
        int? cycleId = Str(json, "examCycle") is { } cycleCode
            ? await db.ExamCycles.Where(c => c.Code == cycleCode).Select(c => (int?)c.Id).FirstOrDefaultAsync(ct)
            : await db.ExamCycles.Where(c => c.IsActive).Select(c => (int?)c.Id).FirstOrDefaultAsync(ct);

        var paper = existing ?? new ExamPaper { Slug = slug };
        paper.Title = Str(json, "title")!;
        paper.ExamCycleId = cycleId;
        paper.Year = Int(json, "year");
        paper.SetCode = Str(json, "setCode");
        paper.Shift = Str(json, "shift");
        paper.ExamDate = Str(json, "examDate") is { } d && DateTime.TryParse(d, out var date) ? DateTime.SpecifyKind(date, DateTimeKind.Utc) : null;
        paper.PaperNumber = Int(json, "paperNumber") ?? 1;
        paper.Language = Str(json, "language") ?? "en";
        paper.Kind = Str(json, "kind")!;
        paper.Application = paper.Kind == "typing" ? "none" : Str(json, "application")!;
        paper.Difficulty = Str(json, "difficulty") ?? "standard";
        paper.PaperType = Str(json, "paperType")!;
        paper.Authenticity = Str(json, "authenticity")!;
        paper.AuthenticityNotes = Str(json, "authenticityNotes");
        paper.DurationSeconds = Int(json, "durationSeconds") ?? 600;
        paper.MaxMarks = Dbl(json, "maxMarks") ?? 25;
        paper.QualifyingMarks = Dbl(json, "qualifyingMarks") ?? 9;
        paper.SourceReferenceId = sourceId;
        paper.IsPublished = json["published"]?.GetValue<bool>() ?? generatedFor is null;
        paper.IsActive = json["active"]?.GetValue<bool>() ?? true;
        paper.IsGenerated = generatedFor is not null;
        paper.GeneratedForUserId = generatedFor;
        paper.GeneratorSeed = Str(json, "generatorSeed");

        if (paper.Kind == "typing")
        {
            var p = (JsonObject)json["passage"]!;
            string passageSlug = Str(p, "slug") ?? slug + "-passage";
            var passage = await db.TypingPassages.FirstOrDefaultAsync(x => x.Slug == passageSlug, ct) ?? new TypingPassage { Slug = passageSlug };
            passage.Language = paper.Language;
            passage.Title = Str(p, "title") ?? paper.Title;
            passage.Difficulty = Str(p, "difficulty") ?? paper.Difficulty;
            passage.Topic = Str(p, "topic");
            passage.Text = Str(p, "text")!;
            passage.UnicodeText = Str(p, "unicodeText");
            passage.WordCount = passage.Text.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries).Length;
            passage.Authenticity = paper.Authenticity;
            passage.SourceReferenceId = sourceId;
            if (passage.Id == 0)
            {
                db.TypingPassages.Add(passage);
            }
            paper.TypingPassage = passage;
        }
        else if (paper.Application == "word")
        {
            var template = paper.DocumentTemplate ?? (paper.DocumentTemplateId is { } id ? await db.DocumentTemplates.FindAsync([id], ct) : null);
            if (template is null)
            {
                template = new DocumentTemplate { Slug = slug + "-doc" };
                db.DocumentTemplates.Add(template);
            }
            template.Title = paper.Title;
            template.ContentJson = json["document"]!.ToJsonString();
            paper.DocumentTemplate = template;
        }
        else
        {
            var template = paper.SpreadsheetTemplate ?? (paper.SpreadsheetTemplateId is { } id ? await db.SpreadsheetTemplates.FindAsync([id], ct) : null);
            if (template is null)
            {
                template = new SpreadsheetTemplate { Slug = slug + "-sheet" };
                db.SpreadsheetTemplates.Add(template);
            }
            template.Title = paper.Title;
            template.ContentJson = json["spreadsheet"]!.ToJsonString();
            paper.SpreadsheetTemplate = template;
        }

        paper.Tasks.Clear();
        int order = 0;
        foreach (var t in json["tasks"] as JsonArray ?? [])
        {
            if (t is not JsonObject task)
            {
                continue;
            }
            order++;
            paper.Tasks.Add(new EfficiencyTask
            {
                Order = Int(task, "order") ?? order,
                Code = Str(task, "code") ?? order.ToString(System.Globalization.CultureInfo.InvariantCulture),
                Instruction = Str(task, "instruction")!,
                InstructionEn = Str(task, "instructionEn"),
                Marks = Dbl(task, "marks") ?? 1,
                SkillCode = Str(task, "skill") ?? "other",
                Scoring = Str(task, "scoring") ?? "all",
                ChecksJson = (task["checks"] as JsonArray ?? []).ToJsonString(),
            });
        }
        if (existing is null)
        {
            db.ExamPapers.Add(paper);
        }
        await db.SaveChangesAsync(ct);
        return (paper, report);
    }

    /// <summary>Exports a paper in the same JSON format (admin download / backup).</summary>
    public async Task<JsonObject?> ExportAsync(string slug, CancellationToken ct = default)
    {
        var p = await db.ExamPapers.AsNoTracking().Include(x => x.Tasks).Include(x => x.TypingPassage).Include(x => x.DocumentTemplate)
            .Include(x => x.SpreadsheetTemplate).Include(x => x.SourceReference).Include(x => x.ExamCycle)
            .FirstOrDefaultAsync(x => x.Slug == slug, ct);
        if (p is null)
        {
            return null;
        }
        var json = new JsonObject
        {
            ["slug"] = p.Slug,
            ["title"] = p.Title,
            ["examCycle"] = p.ExamCycle?.Code,
            ["year"] = p.Year,
            ["setCode"] = p.SetCode,
            ["shift"] = p.Shift,
            ["examDate"] = p.ExamDate?.ToString("yyyy-MM-dd"),
            ["paperNumber"] = p.PaperNumber,
            ["language"] = p.Language,
            ["kind"] = p.Kind,
            ["application"] = p.Application,
            ["difficulty"] = p.Difficulty,
            ["paperType"] = p.PaperType,
            ["authenticity"] = p.Authenticity,
            ["authenticityNotes"] = p.AuthenticityNotes,
            ["durationSeconds"] = p.DurationSeconds,
            ["maxMarks"] = p.MaxMarks,
            ["qualifyingMarks"] = p.QualifyingMarks,
            ["source"] = p.SourceReference?.Key,
            ["published"] = p.IsPublished,
            ["active"] = p.IsActive,
        };
        if (p.TypingPassage is { } tp)
        {
            json["passage"] = new JsonObject
            {
                ["slug"] = tp.Slug,
                ["title"] = tp.Title,
                ["difficulty"] = tp.Difficulty,
                ["topic"] = tp.Topic,
                ["text"] = tp.Text,
                ["unicodeText"] = tp.UnicodeText,
            };
        }
        if (p.DocumentTemplate is { } dt)
        {
            json["document"] = JsonNode.Parse(dt.ContentJson);
        }
        if (p.SpreadsheetTemplate is { } st)
        {
            json["spreadsheet"] = JsonNode.Parse(st.ContentJson);
        }
        json["tasks"] = new JsonArray(p.Tasks.OrderBy(t => t.Order).Select(t => (JsonNode)new JsonObject
        {
            ["code"] = t.Code,
            ["order"] = t.Order,
            ["instruction"] = t.Instruction,
            ["instructionEn"] = t.InstructionEn,
            ["marks"] = t.Marks,
            ["skill"] = t.SkillCode,
            ["scoring"] = t.Scoring,
            ["checks"] = JsonNode.Parse(t.ChecksJson),
        }).ToArray());
        return json;
    }

    internal static string? Str(JsonObject o, string key) =>
        o.TryGetPropertyValue(key, out var v) && v is JsonValue jv && jv.TryGetValue<string>(out var s) ? s : null;

    internal static int? Int(JsonObject o, string key) =>
        o.TryGetPropertyValue(key, out var v) && v is JsonValue jv && jv.TryGetValue<int>(out int i) ? i : null;

    internal static double? Dbl(JsonObject o, string key) =>
        o.TryGetPropertyValue(key, out var v) && v is JsonValue jv && jv.TryGetValue<double>(out double d) ? d : null;

    [GeneratedRegex("^[a-z0-9][a-z0-9-]{1,99}$")]
    private static partial Regex SlugRegex();

    [GeneratedRegex(@"^\$?[A-Za-z]{1,3}\$?\d{1,7}(:\$?[A-Za-z]{1,3}\$?\d{1,7})?$|^[A-Za-z]{1,3}(:[A-Za-z]{1,3})?$|^\d{1,7}(:\d{1,7})?$")]
    private static partial Regex RangeRegex();
}
