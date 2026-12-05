using System.Text.Json;
using System.Text.Json.Nodes;
using LdcApp.Api.Data;
using LdcApp.Core.Efficiency;
using LdcApp.Core.Efficiency.Excel;
using LdcApp.Core.Efficiency.Word;
using Microsoft.EntityFrameworkCore;

namespace LdcApp.Api.Services;

public sealed record StartEfficiencyRequest(string ClientKey, string PaperSlug, string Mode);

public sealed record SaveEfficiencyDraftRequest(JsonElement State, JsonElement? Events, double ActiveSeconds, int Seq);

public sealed record SubmitEfficiencyRequest(string SubmissionKey, JsonElement State, JsonElement? Events, double ActiveSeconds);

public sealed record CheckEfficiencyRequest(JsonElement State);

public sealed record TaskDto(int Id, string Code, int Order, string Instruction, string? InstructionEn, double Marks, string Skill);

public sealed class EfficiencyAttemptService(AppDbContext db, ExamConfigService examConfig, ILogger<EfficiencyAttemptService> logger)
{
    public static readonly string[] Modes = ["guided", "exam", "lesson"];

    public async Task<object> StartAsync(Guid userId, StartEfficiencyRequest req, Guid? examAttemptId = null, CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(req.ClientKey) || req.ClientKey.Length > 64)
        {
            throw new ApiException(400, "clientKey is required (max 64 characters).");
        }
        if (!Modes.Contains(req.Mode))
        {
            throw new ApiException(400, $"mode must be one of {string.Join(", ", Modes)}.");
        }
        var existing = await db.EfficiencyAttempts.FirstOrDefaultAsync(a => a.UserId == userId && a.ClientKey == req.ClientKey, ct);
        if (existing is not null)
        {
            return await ToDtoAsync(existing, ct);
        }

        var paper = await LoadPaperAsync(userId, req.PaperSlug, ct);
        var now = DateTime.UtcNow;
        var attempt = new EfficiencyAttempt
        {
            Id = Guid.NewGuid(),
            UserId = userId,
            ExamAttemptId = examAttemptId,
            ExamPaperId = paper.Id,
            Application = paper.Application,
            Mode = req.Mode,
            ClientKey = req.ClientKey,
            StartedAt = now,
            DurationLimitSeconds = req.Mode == "exam" ? paper.DurationSeconds : null,
            DeadlineAt = req.Mode == "exam" ? now.AddSeconds(paper.DurationSeconds) : null,
            LastSavedAt = now,
        };
        db.EfficiencyAttempts.Add(attempt);
        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (DbUpdateException)
        {
            db.ChangeTracker.Clear();
            attempt = await db.EfficiencyAttempts.FirstAsync(a => a.UserId == userId && a.ClientKey == req.ClientKey, ct);
        }
        return await ToDtoAsync(attempt, ct);
    }

    public async Task<object> GetAsync(Guid userId, Guid id, CancellationToken ct = default)
    {
        var attempt = await LoadAsync(userId, id, ct);
        await FinalizeIfExpiredAsync(attempt, ct);
        return await ToDtoAsync(attempt, ct);
    }

    public async Task<List<object>> ListResumableAsync(Guid userId, CancellationToken ct = default)
    {
        var list = await db.EfficiencyAttempts.Include(a => a.ExamPaper)
            .Where(a => a.UserId == userId && a.Status == AttemptStatus.InProgress && a.ExamAttemptId == null && a.Mode != "lesson")
            .OrderByDescending(a => a.LastSavedAt).Take(20).ToListAsync(ct);
        var result = new List<object>();
        foreach (var a in list)
        {
            if (await FinalizeIfExpiredAsync(a, ct))
            {
                continue;
            }
            result.Add(new { a.Id, a.Mode, a.Application, a.StartedAt, a.LastSavedAt, a.DeadlineAt, PaperTitle = a.ExamPaper!.Title, PaperSlug = a.ExamPaper.Slug });
        }
        return result;
    }

    public async Task<SaveResultDto> SaveDraftAsync(Guid userId, Guid id, SaveEfficiencyDraftRequest req, CancellationToken ct = default)
    {
        var attempt = await LoadAsync(userId, id, ct);
        var now = DateTime.UtcNow;
        if (AttemptStatus.IsFinal(attempt.Status))
        {
            return new SaveResultDto(false, attempt.Status, attempt.SaveSequence, now, "Attempt already submitted.");
        }
        if (attempt.DeadlineAt is { } deadline && now > deadline.AddSeconds(5))
        {
            await FinalizeIfExpiredAsync(attempt, ct);
            return new SaveResultDto(false, attempt.Status, attempt.SaveSequence, now, "Time is over; the last saved work was submitted.");
        }
        if (req.Seq <= attempt.SaveSequence)
        {
            return new SaveResultDto(true, attempt.Status, attempt.SaveSequence, now, "Stale save ignored.");
        }
        string state = req.State.GetRawText();
        if (state.Length > 2_000_000)
        {
            throw new ApiException(413, "Document state is too large.");
        }
        attempt.StateJson = state;
        if (req.Events is { ValueKind: JsonValueKind.Array } events)
        {
            attempt.EventsJson = events.GetRawText();
        }
        attempt.ActiveSeconds = Math.Max(attempt.ActiveSeconds, Math.Min(req.ActiveSeconds, (now - attempt.StartedAt).TotalSeconds + 5));
        attempt.SaveSequence = req.Seq;
        attempt.LastSavedAt = now;
        attempt.Version = Guid.NewGuid();
        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (DbUpdateConcurrencyException)
        {
            return new SaveResultDto(false, AttemptStatus.InProgress, req.Seq - 1, now, "Concurrent update; retry.");
        }
        return new SaveResultDto(true, attempt.Status, attempt.SaveSequence, now, null);
    }

    /// <summary>Guided/lesson feedback without saving a result. Not available in exam mode (answers stay hidden).</summary>
    public async Task<object> CheckAsync(Guid userId, Guid id, CheckEfficiencyRequest req, CancellationToken ct = default)
    {
        var attempt = await LoadAsync(userId, id, ct);
        if (attempt.Mode == "exam")
        {
            throw new ApiException(403, "Feedback is hidden until the examination is submitted.");
        }
        var paper = await LoadPaperByIdAsync(attempt.ExamPaperId, ct);
        var evaluation = await EvaluateAsync(paper, req.State.GetRawText(), ct);
        return ShapeEvaluation(evaluation, paper);
    }

    public async Task<object> SubmitAsync(Guid userId, Guid id, SubmitEfficiencyRequest req, CancellationToken ct = default)
    {
        var attempt = await LoadAsync(userId, id, ct);
        if (AttemptStatus.IsFinal(attempt.Status))
        {
            return await ResultAsync(userId, id, ct);
        }
        var (_, config) = await examConfig.GetActiveAsync(ct);
        var now = DateTime.UtcNow;
        if (attempt.Mode == "exam" && attempt.DeadlineAt is { } due && now < due.AddSeconds(-3))
        {
            throw new ApiException(409, "In the examination the test stops only when the full time is over (RSSB directions, para 5).");
        }
        bool expired = attempt.DeadlineAt is { } d && now > d.AddSeconds(config.Rules.Efficiency.SubmitGraceSeconds);
        if (!expired)
        {
            attempt.StateJson = req.State.GetRawText();
            if (req.Events is { ValueKind: JsonValueKind.Array } events)
            {
                attempt.EventsJson = events.GetRawText();
            }
            attempt.ActiveSeconds = Math.Max(attempt.ActiveSeconds, Math.Min(req.ActiveSeconds, (now - attempt.StartedAt).TotalSeconds + 5));
        }
        attempt.SubmissionKey = req.SubmissionKey;
        await FinaliseAsync(attempt, expired ? AttemptStatus.AutoSubmitted : AttemptStatus.Submitted, now, ct);
        return await ResultAsync(userId, id, ct);
    }

    public async Task<bool> FinalizeIfExpiredAsync(EfficiencyAttempt attempt, CancellationToken ct = default)
    {
        if (attempt.Status != AttemptStatus.InProgress || attempt.DeadlineAt is not { } deadline)
        {
            return false;
        }
        var (_, config) = await examConfig.GetActiveAsync(ct);
        if (DateTime.UtcNow <= deadline.AddSeconds(config.Rules.Efficiency.SubmitGraceSeconds))
        {
            return false;
        }
        await FinaliseAsync(attempt, AttemptStatus.AutoSubmitted, deadline, ct);
        return true;
    }

    private async Task FinaliseAsync(EfficiencyAttempt attempt, string status, DateTime submittedAt, CancellationToken ct)
    {
        var paper = await LoadPaperByIdAsync(attempt.ExamPaperId, ct);
        string state = attempt.StateJson ?? TemplateJson(paper);
        var evaluation = await EvaluateAsync(paper, state, ct);
        var threshold = await examConfig.ThresholdAsync(attempt.UserId, paper.MaxMarks, paper.QualifyingMarks, ct);
        var firstAction = FirstActionBySkill(attempt.EventsJson);

        attempt.Status = status;
        attempt.SubmittedAt = submittedAt;
        attempt.Marks = evaluation.Marks;
        attempt.MaxMarks = evaluation.MaxMarks;
        attempt.QualifyingMarks = threshold.Applied;
        attempt.Qualified = evaluation.Marks >= threshold.Applied - 1e-9;
        attempt.IssuesJson = JsonSerializer.Serialize(evaluation.Issues, RubricJson.Options);
        attempt.EngineVersion = evaluation.EngineVersion;
        attempt.Version = Guid.NewGuid();
        attempt.TaskResults.Clear();
        foreach (var t in evaluation.Tasks)
        {
            var task = paper.Tasks.FirstOrDefault(x => x.Code == t.Code && x.Order == t.Order);
            attempt.TaskResults.Add(new TaskResult
            {
                EfficiencyTaskId = task?.Id,
                TaskCode = t.Code,
                Order = t.Order,
                SkillCode = t.Skill,
                MarksPossible = t.MarksPossible,
                MarksAwarded = t.MarksAwarded,
                Outcome = JsonNamingPolicy.CamelCase.ConvertName(t.Outcome.ToString()),
                VoidReason = t.VoidReason,
                ChecksJson = JsonSerializer.Serialize(t.Checks, RubricJson.Options),
                FirstActionSeconds = firstAction.TryGetValue(t.Skill, out double s) ? s : null,
            });
        }
        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (DbUpdateException ex)
        {
            logger.LogInformation(ex, "Concurrent finalisation of efficiency attempt {Id}; keeping the first result.", attempt.Id);
            db.ChangeTracker.Clear();
        }
    }

    public async Task<object> ResultAsync(Guid userId, Guid id, CancellationToken ct = default)
    {
        var a = await db.EfficiencyAttempts.AsNoTracking().Include(x => x.TaskResults).Include(x => x.ExamPaper)
            .FirstOrDefaultAsync(x => x.Id == id && x.UserId == userId, ct)
            ?? throw new ApiException(404, "Attempt not found.");
        if (!AttemptStatus.IsFinal(a.Status))
        {
            throw new ApiException(409, "This attempt has not been submitted yet.");
        }
        var paper = await LoadPaperByIdAsync(a.ExamPaperId, ct);
        return new
        {
            AttemptId = a.Id,
            a.Mode,
            a.Status,
            a.Application,
            a.StartedAt,
            a.SubmittedAt,
            a.ExamAttemptId,
            Paper = PaperSummary(paper),
            a.Marks,
            a.MaxMarks,
            a.QualifyingMarks,
            OfficialQualifyingMarks = paper.QualifyingMarks,
            a.Qualified,
            Issues = JsonNode.Parse(a.IssuesJson ?? "[]"),
            Tasks = a.TaskResults.OrderBy(t => t.Order).Select(t =>
            {
                var task = paper.Tasks.FirstOrDefault(x => x.Id == t.EfficiencyTaskId);
                return new
                {
                    Code = t.TaskCode,
                    t.Order,
                    Skill = t.SkillCode,
                    Instruction = task?.Instruction,
                    task?.InstructionEn,
                    t.MarksPossible,
                    t.MarksAwarded,
                    t.Outcome,
                    t.VoidReason,
                    t.FirstActionSeconds,
                    Checks = JsonNode.Parse(t.ChecksJson),
                };
            }),
            a.EngineVersion,
            State = a.StateJson is null ? null : JsonNode.Parse(a.StateJson),
            Template = JsonNode.Parse(TemplateJson(paper)),
        };
    }

    public async Task<EfficiencyEvaluation> EvaluateAsync(ExamPaper paper, string stateJson, CancellationToken ct)
    {
        var (_, config) = await examConfig.GetActiveAsync(ct);
        var policy = new EvaluationPolicy { UnrequestedFormatting = config.Rules.Efficiency.UnrequestedFormatting };
        var tasks = ToSpecs(paper);
        try
        {
            return paper.Application switch
            {
                "word" => WordEvaluator.Evaluate(WordDocument.Parse(TemplateJson(paper)), WordDocument.Parse(stateJson), tasks, policy),
                "excel" => ExcelEvaluator.Evaluate(WorkbookModel.Parse(TemplateJson(paper)), WorkbookModel.Parse(stateJson), tasks, policy),
                _ => throw new ApiException(400, "Not an efficiency paper."),
            };
        }
        catch (Exception ex) when (ex is JsonException or FormatException)
        {
            throw new ApiException(400, "The submitted document could not be read: " + ex.Message);
        }
    }

    public static List<EfficiencyTaskSpec> ToSpecs(ExamPaper paper) =>
        paper.Tasks.OrderBy(t => t.Order).Select(t => new EfficiencyTaskSpec
        {
            Code = t.Code,
            Order = t.Order,
            Instruction = t.Instruction,
            InstructionEn = t.InstructionEn,
            Marks = t.Marks,
            Skill = t.SkillCode,
            Scoring = t.Scoring,
            Checks = JsonSerializer.Deserialize<List<RubricCheck>>(t.ChecksJson, RubricJson.Options) ?? [],
        }).ToList();

    public static object ShapeEvaluation(EfficiencyEvaluation e, ExamPaper paper) => new
    {
        e.Marks,
        e.MaxMarks,
        e.Issues,
        Tasks = e.Tasks.Select(t => new
        {
            t.Code,
            t.Order,
            t.Skill,
            Instruction = paper.Tasks.FirstOrDefault(x => x.Code == t.Code && x.Order == t.Order)?.Instruction,
            t.MarksPossible,
            t.MarksAwarded,
            Outcome = JsonNamingPolicy.CamelCase.ConvertName(t.Outcome.ToString()),
            t.VoidReason,
            t.Checks,
        }),
    };

    public static string TemplateJson(ExamPaper paper) =>
        paper.Application == "word" ? paper.DocumentTemplate?.ContentJson ?? "{}" : paper.SpreadsheetTemplate?.ContentJson ?? "{}";

    public static object PaperSummary(ExamPaper p) => new
    {
        p.Slug,
        p.Title,
        p.Year,
        p.SetCode,
        p.PaperNumber,
        p.Language,
        p.Kind,
        p.Application,
        p.PaperType,
        p.Authenticity,
        p.AuthenticityNotes,
        p.DurationSeconds,
        p.MaxMarks,
        p.QualifyingMarks,
    };

    private static Dictionary<string, double> FirstActionBySkill(string eventsJson)
    {
        var map = new Dictionary<string, double>();
        try
        {
            if (JsonNode.Parse(eventsJson) is JsonArray events)
            {
                foreach (var e in events)
                {
                    string? skill = e?["skill"]?.GetValue<string>();
                    double? t = e?["t"]?.GetValue<double>();
                    if (skill is not null && t is not null && !map.ContainsKey(skill))
                    {
                        map[skill] = Math.Round(t.Value, 1);
                    }
                }
            }
        }
        catch (Exception)
        {
            // Events are optional analytics; ignore malformed logs.
        }
        return map;
    }

    private async Task<object> ToDtoAsync(EfficiencyAttempt a, CancellationToken ct)
    {
        var paper = await LoadPaperByIdAsync(a.ExamPaperId, ct);
        var threshold = await examConfig.ThresholdAsync(a.UserId, paper.MaxMarks, paper.QualifyingMarks, ct);
        var (_, config) = await examConfig.GetActiveAsync(ct);
        return new
        {
            a.Id,
            a.Mode,
            a.Status,
            a.Application,
            a.StartedAt,
            a.DeadlineAt,
            DurationSeconds = a.DurationLimitSeconds,
            a.ActiveSeconds,
            ServerNow = DateTime.UtcNow,
            Seq = a.SaveSequence,
            a.ExamAttemptId,
            Paper = PaperSummary(paper),
            QualifyingMarks = threshold.Applied,
            threshold.RelaxationApplied,
            Tasks = paper.Tasks.OrderBy(t => t.Order).Select(t => new TaskDto(t.Id, t.Code, t.Order, t.Instruction, t.InstructionEn, t.Marks, t.SkillCode)),
            Template = JsonNode.Parse(TemplateJson(paper)),
            State = a.StateJson is null ? null : JsonNode.Parse(a.StateJson),
            Events = JsonNode.Parse(a.EventsJson),
            Rules = config.Rules.Efficiency,
        };
    }

    private async Task<EfficiencyAttempt> LoadAsync(Guid userId, Guid id, CancellationToken ct) =>
        await db.EfficiencyAttempts.Include(a => a.TaskResults).FirstOrDefaultAsync(a => a.Id == id && a.UserId == userId, ct)
        ?? throw new ApiException(404, "Attempt not found.");

    private async Task<ExamPaper> LoadPaperAsync(Guid userId, string slug, CancellationToken ct) =>
        await db.ExamPapers.Include(p => p.Tasks).Include(p => p.DocumentTemplate).Include(p => p.SpreadsheetTemplate)
            .FirstOrDefaultAsync(p => p.Slug == slug && p.Kind == "efficiency" && p.IsActive && (p.IsPublished || p.GeneratedForUserId == userId), ct)
        ?? throw new ApiException(404, "Efficiency paper not found.");

    private async Task<ExamPaper> LoadPaperByIdAsync(int id, CancellationToken ct) =>
        await db.ExamPapers.AsNoTracking().Include(p => p.Tasks).Include(p => p.DocumentTemplate).Include(p => p.SpreadsheetTemplate)
            .FirstAsync(p => p.Id == id, ct);
}
