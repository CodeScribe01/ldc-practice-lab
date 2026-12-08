using System.Text.Json;
using LdcApp.Api.Data;
using LdcApp.Core.Typing;
using Microsoft.EntityFrameworkCore;

namespace LdcApp.Api.Services;

/// <summary>
/// Backspace: word | free | off (practice and timed tests only; exam mode follows the configured rule).
/// Layout (Hindi only): devlys | krutidev | gail | inscript; exam mode always uses devlys, the layout of the RSSB test.
/// </summary>
public sealed record StartTypingRequest(string ClientKey, string? PassageSlug, string? PaperSlug, string Mode, int? DurationSeconds, string? Backspace = null, string? Layout = null);

public sealed record SaveTypingDraftRequest(string Text, int Keystrokes, int Backspaces, double ActiveSeconds, int Seq);

public sealed record SubmitTypingRequest(string SubmissionKey, string Text, int Keystrokes, int Backspaces, double ActiveSeconds);

public sealed record PassageDto(string Slug, string Language, string Title, string Difficulty, string? Topic, string Text, string? UnicodeText, int WordCount, string Authenticity);

public sealed record TypingAttemptDto(
    Guid Id,
    string Mode,
    string Status,
    string Language,
    DateTime StartedAt,
    DateTime? DeadlineAt,
    int? DurationSeconds,
    string Backspace,
    string? Layout,
    double ActiveSeconds,
    DateTime ServerNow,
    string DraftText,
    int Keystrokes,
    int Backspaces,
    int Seq,
    Guid? ExamAttemptId,
    string? PaperSlug,
    PassageDto Passage,
    TypingRulesDto Rules);

public sealed record TypingRulesDto(double MarksPerWord, double MaxMarks, double QualifyingMarks, double OfficialQualifyingMarks, bool RelaxationApplied, bool BackspaceUntilSpaceOrEnter, bool BlockAltAndCtrl, bool EarlySubmitAllowed);

public sealed record SaveResultDto(bool Accepted, string Status, int Seq, DateTime ServerNow, string? Reason);

public sealed class TypingAttemptService(AppDbContext db, ExamConfigService examConfig, ILogger<TypingAttemptService> logger)
{
    public static readonly string[] Modes = ["learning", "practice", "timed", "exam"];
    public static readonly string[] BackspaceModes = ["word", "free", "off"];
    public static readonly string[] HindiLayouts = ["devlys", "krutidev", "gail", "inscript"];

    public async Task<TypingAttemptDto> StartAsync(Guid userId, StartTypingRequest req, Guid? examAttemptId = null, CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(req.ClientKey) || req.ClientKey.Length > 64)
        {
            throw new ApiException(400, "clientKey is required (max 64 characters).");
        }
        if (!Modes.Contains(req.Mode))
        {
            throw new ApiException(400, $"mode must be one of {string.Join(", ", Modes)}.");
        }
        if (req.Backspace is not null && !BackspaceModes.Contains(req.Backspace))
        {
            throw new ApiException(400, $"backspace must be one of {string.Join(", ", BackspaceModes)}.");
        }
        if (req.Layout is not null && !HindiLayouts.Contains(req.Layout))
        {
            throw new ApiException(400, $"layout must be one of {string.Join(", ", HindiLayouts)}.");
        }

        var existing = await db.TypingAttempts.FirstOrDefaultAsync(a => a.UserId == userId && a.ClientKey == req.ClientKey, ct);
        if (existing is not null)
        {
            return await ToDtoAsync(existing, ct);
        }

        ExamPaper? paper = null;
        TypingPassage? passage;
        if (!string.IsNullOrEmpty(req.PaperSlug))
        {
            paper = await db.ExamPapers.Include(p => p.TypingPassage)
                .FirstOrDefaultAsync(p => p.Slug == req.PaperSlug && p.Kind == "typing" && p.IsActive && (p.IsPublished || p.GeneratedForUserId == userId), ct)
                ?? throw new ApiException(404, "Typing paper not found.");
            passage = paper.TypingPassage ?? throw new ApiException(409, "This paper has no passage.");
        }
        else
        {
            passage = await db.TypingPassages.FirstOrDefaultAsync(p => p.Slug == req.PassageSlug && p.IsActive, ct)
                ?? throw new ApiException(404, "Passage not found.");
        }

        int? duration = req.Mode switch
        {
            "exam" => paper?.DurationSeconds ?? 600,
            "timed" => Math.Clamp(req.DurationSeconds ?? paper?.DurationSeconds ?? 600, 60, 3600),
            _ => null,
        };

        var (_, config) = await examConfig.GetActiveAsync(ct);
        string official = config.Rules.Typing.BackspaceUntilSpaceOrEnter ? "word" : "free";
        string backspace = req.Mode switch
        {
            "exam" => official,
            "learning" => "free",
            _ => req.Backspace ?? official,
        };
        string? layout = passage.Language != "hi" ? null : req.Mode == "exam" ? "devlys" : req.Layout ?? "devlys";

        var now = DateTime.UtcNow;
        var attempt = new TypingAttempt
        {
            Id = Guid.NewGuid(),
            UserId = userId,
            ExamAttemptId = examAttemptId,
            ExamPaperId = paper?.Id,
            TypingPassageId = passage.Id,
            Language = passage.Language,
            Mode = req.Mode,
            ClientKey = req.ClientKey,
            StartedAt = now,
            DurationLimitSeconds = duration,
            Backspace = backspace,
            Layout = layout,
            DeadlineAt = req.Mode is "exam" or "timed" && duration is not null ? now.AddSeconds(duration.Value) : null,
            LastSavedAt = now,
        };
        db.TypingAttempts.Add(attempt);
        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (DbUpdateException)
        {
            // Two concurrent starts with the same clientKey: return the one that won.
            db.ChangeTracker.Clear();
            attempt = await db.TypingAttempts.FirstAsync(a => a.UserId == userId && a.ClientKey == req.ClientKey, ct);
        }
        return await ToDtoAsync(attempt, ct);
    }

    public async Task<TypingAttemptDto> GetAsync(Guid userId, Guid id, CancellationToken ct = default)
    {
        var attempt = await LoadAsync(userId, id, ct);
        await FinalizeIfExpiredAsync(attempt, ct);
        return await ToDtoAsync(attempt, ct);
    }

    public async Task<List<object>> ListResumableAsync(Guid userId, CancellationToken ct = default)
    {
        var list = await db.TypingAttempts.Include(a => a.TypingPassage)
            .Where(a => a.UserId == userId && a.Status == AttemptStatus.InProgress && a.ExamAttemptId == null)
            .OrderByDescending(a => a.LastSavedAt)
            .Take(20)
            .ToListAsync(ct);
        var result = new List<object>();
        foreach (var a in list)
        {
            if (await FinalizeIfExpiredAsync(a, ct))
            {
                continue;
            }
            result.Add(new
            {
                a.Id,
                a.Mode,
                a.Language,
                a.StartedAt,
                a.LastSavedAt,
                a.DeadlineAt,
                PassageTitle = a.TypingPassage!.Title,
                TypedWords = TypingEvaluator.Tokenize(a.DraftText).Count,
            });
        }
        return result;
    }

    public async Task<SaveResultDto> SaveDraftAsync(Guid userId, Guid id, SaveTypingDraftRequest req, CancellationToken ct = default)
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
            return new SaveResultDto(false, attempt.Status, attempt.SaveSequence, now, "Time is over; the last saved text was submitted.");
        }
        if (req.Seq <= attempt.SaveSequence)
        {
            return new SaveResultDto(true, attempt.Status, attempt.SaveSequence, now, "Stale save ignored.");
        }
        if (!EditAllowed(attempt, req.Text))
        {
            logger.LogWarning("Rejected typing draft for attempt {Id}: typed text changed against the backspace setting.", id);
            return new SaveResultDto(false, attempt.Status, attempt.SaveSequence, now,
                attempt.Backspace == "off" ? "Backspace is off in this test: typed text cannot be changed." : "Committed words cannot be changed.");
        }

        attempt.DraftText = Limit(req.Text);
        attempt.KeystrokeCount = Math.Max(attempt.KeystrokeCount, req.Keystrokes);
        attempt.BackspaceCount = Math.Max(attempt.BackspaceCount, req.Backspaces);
        attempt.ActiveSeconds = ClampActive(attempt, req.ActiveSeconds, now);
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

    public async Task<object> SubmitAsync(Guid userId, Guid id, SubmitTypingRequest req, CancellationToken ct = default)
    {
        var attempt = await LoadAsync(userId, id, ct);
        if (AttemptStatus.IsFinal(attempt.Status))
        {
            return await ResultAsync(userId, id, ct);
        }

        var (_, config) = await examConfig.GetActiveAsync(ct);
        var now = DateTime.UtcNow;
        if (attempt.Mode == "exam" && config.Rules.Typing.NoEarlySubmitInExam &&
            attempt.DeadlineAt is { } due && now < due.AddSeconds(-3))
        {
            throw new ApiException(409, "In the examination the test stops only when the full time is over (RSSB directions, para 5).");
        }
        bool expired = attempt.DeadlineAt is { } d && now > d.AddSeconds(config.Rules.Typing.SubmitGraceSeconds);
        string text = attempt.DraftText;
        if (!expired)
        {
            if (!EditAllowed(attempt, req.Text))
            {
                logger.LogWarning("Submitted text for attempt {Id} changes text against the backspace setting; using last saved draft.", id);
            }
            else
            {
                text = Limit(req.Text);
                attempt.KeystrokeCount = Math.Max(attempt.KeystrokeCount, req.Keystrokes);
                attempt.BackspaceCount = Math.Max(attempt.BackspaceCount, req.Backspaces);
                attempt.ActiveSeconds = ClampActive(attempt, req.ActiveSeconds, now);
            }
        }

        attempt.DraftText = text;
        attempt.SubmissionKey = req.SubmissionKey;
        attempt.Status = expired ? AttemptStatus.AutoSubmitted : AttemptStatus.Submitted;
        attempt.SubmittedAt = now;
        attempt.Version = Guid.NewGuid();
        attempt.Result = await EvaluateAsync(attempt, config, ct);
        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (DbUpdateException ex)
        {
            // A concurrent submit (e.g. network retry) may already have finalised the attempt — return its result.
            db.ChangeTracker.Clear();
            var stored = await db.TypingAttempts.AsNoTracking().FirstAsync(a => a.Id == id, ct);
            if (!AttemptStatus.IsFinal(stored.Status))
            {
                logger.LogError(ex, "Saving the submission of typing attempt {Id} failed.", id);
                throw;
            }
        }
        return await ResultAsync(userId, id, ct);
    }

    /// <summary>Auto-submits attempts whose deadline passed (browser closed, network lost). Returns true if finalised now.</summary>
    public async Task<bool> FinalizeIfExpiredAsync(TypingAttempt attempt, CancellationToken ct = default)
    {
        if (attempt.Status != AttemptStatus.InProgress || attempt.DeadlineAt is not { } deadline)
        {
            return false;
        }
        var (_, config) = await examConfig.GetActiveAsync(ct);
        if (DateTime.UtcNow <= deadline.AddSeconds(config.Rules.Typing.SubmitGraceSeconds))
        {
            return false;
        }
        attempt.Status = AttemptStatus.AutoSubmitted;
        attempt.SubmittedAt = deadline;
        attempt.Version = Guid.NewGuid();
        attempt.Result ??= await EvaluateAsync(attempt, config, ct);
        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (DbUpdateException)
        {
            db.ChangeTracker.Clear();
        }
        return true;
    }

    public async Task<object> ResultAsync(Guid userId, Guid id, CancellationToken ct = default)
    {
        var attempt = await db.TypingAttempts.AsNoTracking()
            .Include(a => a.Result)
            .Include(a => a.TypingPassage)
            .Include(a => a.ExamPaper)
            .FirstOrDefaultAsync(a => a.Id == id && a.UserId == userId, ct)
            ?? throw new ApiException(404, "Attempt not found.");
        if (attempt.Result is null)
        {
            throw new ApiException(409, "This attempt has not been submitted yet.");
        }
        var r = attempt.Result;
        var (_, config) = await examConfig.GetActiveAsync(ct);
        var spec = config.Paper(attempt.Language == "hi" ? 1 : 2);
        return new
        {
            AttemptId = attempt.Id,
            attempt.Mode,
            attempt.Status,
            attempt.Language,
            attempt.StartedAt,
            attempt.SubmittedAt,
            attempt.ExamAttemptId,
            DurationSeconds = attempt.DurationLimitSeconds,
            attempt.Backspace,
            attempt.Layout,
            Passage = new { attempt.TypingPassage!.Slug, attempt.TypingPassage.Title, attempt.TypingPassage.Text, attempt.TypingPassage.UnicodeText },
            PaperSlug = attempt.ExamPaper?.Slug,
            TypedText = attempt.DraftText,
            attempt.KeystrokeCount,
            attempt.BackspaceCount,
            Official = new
            {
                r.Marks,
                r.MaxMarks,
                r.QualifyingMarks,
                OfficialQualifyingMarks = spec.QualifyingMarks,
                r.Qualified,
                r.CorrectWords,
                MarksPerWord = spec.MarksPerWord,
            },
            Metrics = new
            {
                r.PassageWords,
                r.TypedWords,
                r.CorrectWords,
                r.IncorrectWords,
                r.MissedWords,
                r.ExtraWords,
                r.RepeatedWords,
                r.SpacingErrors,
                r.NotAttemptedWords,
                r.ExtraSpaces,
                r.AccuracyPercent,
                r.GrossWpm,
                r.NetWpm,
                r.ElapsedSeconds,
            },
            Definitions = new
            {
                Accuracy = "Correct words ÷ (correct + incorrect + missed + extra words) × 100, counted only over the part of the passage you reached.",
                GrossWpm = "Typed words ÷ minutes of active typing.",
                NetWpm = "Correct words per minute: correct words ÷ minutes of active typing.",
                Marks = $"Official marks = correct words × {spec.MarksPerWord} (maximum {spec.MaxMarks}). Speed and accuracy are practice metrics only.",
            },
            ErrorCounts = JsonDocument.Parse(r.ErrorCountsJson).RootElement,
            Operations = JsonDocument.Parse(r.OperationsJson).RootElement,
            r.EngineVersion,
        };
    }

    private async Task<TypingResult> EvaluateAsync(TypingAttempt attempt, ExamCycleConfig config, CancellationToken ct)
    {
        var passage = attempt.TypingPassage ?? await db.TypingPassages.FirstAsync(p => p.Id == attempt.TypingPassageId, ct);
        var spec = config.Paper(attempt.Language == "hi" ? 1 : 2);
        var threshold = await examConfig.ThresholdAsync(attempt.UserId, spec.MaxMarks, spec.QualifyingMarks, ct);
        var rules = new TypingScoringRules(spec.MarksPerWord ?? (attempt.Language == "hi" ? 0.0625 : 0.05), spec.MaxMarks, threshold.Applied);

        double elapsed = attempt.ActiveSeconds > 0
            ? attempt.ActiveSeconds
            : Math.Max(1, ((attempt.SubmittedAt ?? DateTime.UtcNow) - attempt.StartedAt).TotalSeconds);
        if (attempt.DurationLimitSeconds is { } limit)
        {
            elapsed = Math.Min(elapsed, limit);
        }

        var evaluation = TypingEvaluator.Evaluate(new TypingEvaluationInput(
            passage.Text, attempt.DraftText,
            attempt.Language == "hi" ? TypingLanguage.Hindi : TypingLanguage.English,
            rules, elapsed));

        double marks = evaluation.Marks;
        bool qualified = evaluation.Qualified;
        var errorCounts = evaluation.ErrorCounts.ToDictionary(kv => JsonNamingPolicy.CamelCase.ConvertName(kv.Key.ToString()), kv => kv.Value);

        // Text that appeared without the keystrokes needed to type it (paste, autofill) earns no marks in timed/exam modes.
        int nonSpace = attempt.DraftText.Count(c => !char.IsWhiteSpace(c));
        if (attempt.Mode is "exam" or "timed" && nonSpace > 20 &&
            attempt.KeystrokeCount < nonSpace * config.Rules.Typing.MinKeystrokeRatio)
        {
            marks = 0;
            qualified = false;
            errorCounts["integrityInsufficientKeystrokes"] = 1;
        }

        // Id is left empty so EF Core inserts the row (a preset Guid key makes it issue an UPDATE instead).
        return new TypingResult
        {
            TypingAttemptId = attempt.Id,
            PassageWords = evaluation.PassageWords,
            TypedWords = evaluation.TypedWords,
            CorrectWords = evaluation.CorrectWords,
            IncorrectWords = evaluation.IncorrectWords,
            MissedWords = evaluation.MissedWords,
            ExtraWords = evaluation.ExtraWords,
            RepeatedWords = evaluation.RepeatedWords,
            SpacingErrors = evaluation.SpacingErrors,
            NotAttemptedWords = evaluation.NotAttemptedWords,
            ExtraSpaces = evaluation.ExtraSpaces,
            Marks = marks,
            MaxMarks = evaluation.MaxMarks,
            QualifyingMarks = threshold.Applied,
            Qualified = qualified,
            AccuracyPercent = evaluation.AccuracyPercent,
            GrossWpm = evaluation.GrossWpm,
            NetWpm = evaluation.NetWpm,
            ElapsedSeconds = evaluation.ElapsedSeconds,
            ErrorCountsJson = JsonSerializer.Serialize(errorCounts),
            OperationsJson = JsonSerializer.Serialize(evaluation.Operations.Select(o => new
            {
                k = JsonNamingPolicy.CamelCase.ConvertName(o.Kind.ToString()),
                e = JsonNamingPolicy.CamelCase.ConvertName(o.Error.ToString()),
                ri = o.RefIndex,
                rc = o.RefCount,
                ti = o.TypedIndex,
                tc = o.TypedCount,
                x = o.Expected,
                t = o.Typed,
            })),
            EngineVersion = evaluation.EngineVersion,
            CreatedAt = DateTime.UtcNow,
        };
    }

    /// <summary>
    /// Whether a new draft keeps to the attempt's backspace setting. Checked for timed and exam attempts, whose results are
    /// scored under test conditions; in untimed practice the browser alone applies the setting.
    /// </summary>
    public static bool EditAllowed(TypingAttempt attempt, string next) =>
        attempt.Mode is not ("exam" or "timed") || EditAllowed(attempt.Backspace, attempt.DraftText, next);

    public static bool EditAllowed(string backspace, string previous, string next) => backspace switch
    {
        "free" => true,
        "off" => next.StartsWith(previous, StringComparison.Ordinal),
        _ => PreservesCommittedWords(previous, next),
    };

    /// <summary>
    /// Server-side guard for the official rule that words committed with Space/Enter cannot be edited:
    /// everything up to the last whitespace of the previous draft must still be a prefix of the new text.
    /// </summary>
    public static bool PreservesCommittedWords(string previous, string next)
    {
        int lastSeparator = -1;
        for (int i = previous.Length - 1; i >= 0; i--)
        {
            if (char.IsWhiteSpace(previous[i]))
            {
                lastSeparator = i;
                break;
            }
        }
        if (lastSeparator < 0)
        {
            return true;
        }
        string committed = previous[..(lastSeparator + 1)];
        return next.StartsWith(committed, StringComparison.Ordinal);
    }

    private static string Limit(string text) => text.Length > 20000 ? text[..20000] : text;

    private static double ClampActive(TypingAttempt attempt, double reported, DateTime now)
    {
        double wall = (now - attempt.StartedAt).TotalSeconds + 5;
        double value = Math.Clamp(reported, 0, wall);
        if (attempt.DurationLimitSeconds is { } limit)
        {
            value = Math.Min(value, limit);
        }
        return Math.Max(attempt.ActiveSeconds, value);
    }

    private async Task<TypingAttempt> LoadAsync(Guid userId, Guid id, CancellationToken ct) =>
        await db.TypingAttempts.Include(a => a.TypingPassage).Include(a => a.ExamPaper).Include(a => a.Result)
            .FirstOrDefaultAsync(a => a.Id == id && a.UserId == userId, ct)
        ?? throw new ApiException(404, "Attempt not found.");

    private async Task<TypingAttemptDto> ToDtoAsync(TypingAttempt a, CancellationToken ct)
    {
        var passage = a.TypingPassage ?? await db.TypingPassages.FirstAsync(p => p.Id == a.TypingPassageId, ct);
        var paper = a.ExamPaper ?? (a.ExamPaperId is { } pid ? await db.ExamPapers.FirstOrDefaultAsync(p => p.Id == pid, ct) : null);
        var (_, config) = await examConfig.GetActiveAsync(ct);
        var spec = config.Paper(a.Language == "hi" ? 1 : 2);
        var threshold = await examConfig.ThresholdAsync(a.UserId, spec.MaxMarks, spec.QualifyingMarks, ct);
        return new TypingAttemptDto(
            a.Id, a.Mode, a.Status, a.Language, a.StartedAt, a.DeadlineAt, a.DurationLimitSeconds, a.Backspace, a.Layout, a.ActiveSeconds, DateTime.UtcNow,
            a.DraftText, a.KeystrokeCount, a.BackspaceCount, a.SaveSequence, a.ExamAttemptId, paper?.Slug,
            new PassageDto(passage.Slug, passage.Language, passage.Title, passage.Difficulty, passage.Topic, passage.Text, passage.UnicodeText, passage.WordCount, passage.Authenticity),
            new TypingRulesDto(spec.MarksPerWord ?? 0.05, spec.MaxMarks, threshold.Applied, spec.QualifyingMarks, threshold.RelaxationApplied,
                config.Rules.Typing.BackspaceUntilSpaceOrEnter, config.Rules.Typing.BlockAltAndCtrl,
                !(a.Mode == "exam" && config.Rules.Typing.NoEarlySubmitInExam)));
    }
}

public sealed class ApiException(int status, string message) : Exception(message)
{
    public int Status { get; } = status;
}
