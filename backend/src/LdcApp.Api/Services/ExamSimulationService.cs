using System.Text.Json;
using LdcApp.Api.Data;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;

namespace LdcApp.Api.Services;

public sealed record StartExamRequest(string ClientKey, string? HindiTypingPaper, string? EnglishTypingPaper, string? WordPaper, string? ExcelPaper);

public sealed record ConfirmStepRequest(string? Password);

public sealed class ExamStep
{
    public int Index { get; set; }
    public int PaperNumber { get; set; }
    public string PaperSlug { get; set; } = "";
    public string Kind { get; set; } = "";
    public string Application { get; set; } = "none";
    public string Language { get; set; } = "";
    public Guid? AttemptId { get; set; }
    /// <summary>pending → in-progress → awaiting-confirmation → confirmed</summary>
    public string Status { get; set; } = "pending";
    public DateTime? StartedAt { get; set; }
    public DateTime? SubmittedAt { get; set; }
    public DateTime? ConfirmationDeadline { get; set; }
    public DateTime? ConfirmedAt { get; set; }
    public bool AutoConfirmed { get; set; }
    public double? Marks { get; set; }
    public double? MaxMarks { get; set; }
    public double? QualifyingMarks { get; set; }
    public bool? Qualified { get; set; }
}

public sealed class ExamSimulationService(
    AppDbContext db,
    ExamConfigService examConfig,
    TypingAttemptService typing,
    EfficiencyAttemptService efficiency,
    UserManager<AppUser> users)
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    public async Task<object> StartAsync(Guid userId, StartExamRequest req, CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(req.ClientKey) || req.ClientKey.Length > 64)
        {
            throw new ApiException(400, "clientKey is required.");
        }
        var existing = await db.ExamAttempts.FirstOrDefaultAsync(a => a.UserId == userId && a.ClientKey == req.ClientKey, ct);
        if (existing is not null)
        {
            return await GetAsync(userId, existing.Id, ct);
        }

        var (cycle, config) = await examConfig.GetActiveAsync(ct);
        var requested = new Dictionary<int, string?>
        {
            [1] = req.HindiTypingPaper,
            [2] = req.EnglishTypingPaper,
            [3] = req.WordPaper,
            [4] = req.ExcelPaper,
        };

        var steps = new List<ExamStep>();
        foreach (var spec in config.Papers.OrderBy(p => p.Number))
        {
            var paper = await PickPaperAsync(userId, spec, requested.GetValueOrDefault(spec.Number), ct);
            steps.Add(new ExamStep
            {
                Index = steps.Count,
                PaperNumber = spec.Number,
                PaperSlug = paper.Slug,
                Kind = paper.Kind,
                Application = paper.Application,
                Language = paper.Language,
            });
        }

        var profile = await db.UserProfiles.AsNoTracking().FirstOrDefaultAsync(p => p.UserId == userId, ct);
        var exam = new ExamAttempt
        {
            Id = Guid.NewGuid(),
            UserId = userId,
            ExamCycleId = cycle.Id,
            ClientKey = req.ClientKey,
            StartedAt = DateTime.UtcNow,
            StepsJson = JsonSerializer.Serialize(steps, Json),
            RelaxationApplied = profile?.ApplyRelaxation == true,
        };
        db.ExamAttempts.Add(exam);
        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (DbUpdateException)
        {
            db.ChangeTracker.Clear();
            exam = await db.ExamAttempts.FirstAsync(a => a.UserId == userId && a.ClientKey == req.ClientKey, ct);
        }
        return await GetAsync(userId, exam.Id, ct);
    }

    private async Task<ExamPaper> PickPaperAsync(Guid userId, PaperSpec spec, string? slug, CancellationToken ct)
    {
        // Full-length papers only: the paper's own maximum equals the configured one (so the four papers add up to the
        // official total) and a typing passage has (nearly) the official length. Short papers, such as the 5-mark
        // official samples, are practised on their own.
        double minWords = (spec.PassageWords ?? 0) * 0.9;
        var query = db.ExamPapers.AsNoTracking()
            .Where(p => p.IsActive && (p.IsPublished || p.GeneratedForUserId == userId) && p.PaperNumber == spec.Number && p.Kind == spec.Kind)
            .Where(p => p.MaxMarks > spec.MaxMarks - 0.001 && p.MaxMarks < spec.MaxMarks + 0.001)
            .Where(p => p.Kind != "typing" || p.TypingPassage!.WordCount >= minWords);
        if (!string.IsNullOrEmpty(slug))
        {
            return await query.FirstOrDefaultAsync(p => p.Slug == slug, ct)
                ?? throw new ApiException(404, $"Paper '{slug}' is not a full-length paper available for paper {spec.Number}.");
        }
        // Prefer the papers the candidate has attempted least.
        var candidates = await query.Select(p => new { p.Id, p.Slug }).ToListAsync(ct);
        if (candidates.Count == 0)
        {
            throw new ApiException(409, $"No full-length paper is available for paper {spec.Number} ({spec.Title}). Generate a model paper or ask an administrator to publish one.");
        }
        var ids = candidates.Select(c => c.Id).ToList();
        var typingCounts = await db.TypingAttempts.Where(a => a.UserId == userId && a.ExamPaperId != null && ids.Contains(a.ExamPaperId.Value))
            .GroupBy(a => a.ExamPaperId!.Value).Select(g => new { Id = g.Key, Count = g.Count() }).ToListAsync(ct);
        var effCounts = await db.EfficiencyAttempts.Where(a => a.UserId == userId && ids.Contains(a.ExamPaperId))
            .GroupBy(a => a.ExamPaperId).Select(g => new { Id = g.Key, Count = g.Count() }).ToListAsync(ct);
        var counts = typingCounts.Concat(effCounts).GroupBy(x => x.Id).ToDictionary(g => g.Key, g => g.Sum(x => x.Count));
        int min = candidates.Min(c => counts.GetValueOrDefault(c.Id));
        var least = candidates.Where(c => counts.GetValueOrDefault(c.Id) == min).ToList();
        var chosen = least[Random.Shared.Next(least.Count)];
        return await db.ExamPapers.AsNoTracking().FirstAsync(p => p.Id == chosen.Id, ct);
    }

    public async Task<object> GetAsync(Guid userId, Guid id, CancellationToken ct = default)
    {
        var exam = await LoadAsync(userId, id, ct);
        var steps = Steps(exam);
        await RefreshAsync(exam, steps, ct);
        var (_, config) = await examConfig.GetActiveAsync(ct);
        return new
        {
            exam.Id,
            exam.Status,
            exam.StartedAt,
            exam.CompletedAt,
            exam.CurrentStep,
            exam.TotalMarks,
            exam.QualifiedAll,
            ServerNow = DateTime.UtcNow,
            Steps = steps,
            Workflow = config.Rules.Workflow,
            Papers = config.Papers,
        };
    }

    public async Task<List<object>> ListAsync(Guid userId, CancellationToken ct = default)
    {
        var exams = await db.ExamAttempts.AsNoTracking().Where(e => e.UserId == userId)
            .OrderByDescending(e => e.StartedAt).Take(50).ToListAsync(ct);
        return exams.Select(e => (object)new
        {
            e.Id,
            e.Status,
            e.StartedAt,
            e.CompletedAt,
            e.CurrentStep,
            e.TotalMarks,
            e.QualifiedAll,
            Steps = Steps(e).Select(s => new { s.PaperNumber, s.Status, s.Marks, s.Qualified }),
        }).ToList();
    }

    public async Task<object> StartStepAsync(Guid userId, Guid id, int index, CancellationToken ct = default)
    {
        var exam = await LoadAsync(userId, id, ct);
        var steps = Steps(exam);
        await RefreshAsync(exam, steps, ct);
        if (exam.Status != AttemptStatus.InProgress)
        {
            throw new ApiException(409, "This examination is already finished.");
        }
        if (index != exam.CurrentStep || index < 0 || index >= steps.Count)
        {
            throw new ApiException(409, $"Paper {index + 1} cannot be started now; continue with paper {exam.CurrentStep + 1}.");
        }
        var step = steps[index];
        if (step.AttemptId is null)
        {
            string clientKey = $"exam-{exam.Id:N}-{index}";
            if (step.Kind == "typing")
            {
                var dto = await typing.StartAsync(userId, new StartTypingRequest(clientKey, null, step.PaperSlug, "exam", null), exam.Id, ct);
                step.AttemptId = dto.Id;
            }
            else
            {
                await efficiency.StartAsync(userId, new StartEfficiencyRequest(clientKey, step.PaperSlug, "exam"), exam.Id, ct);
                step.AttemptId = await db.EfficiencyAttempts.Where(a => a.UserId == userId && a.ClientKey == clientKey).Select(a => a.Id).FirstAsync(ct);
            }
            step.Status = "in-progress";
            step.StartedAt = DateTime.UtcNow;
            await SaveStepsAsync(exam, steps, ct);
        }
        return new { step.Index, step.Kind, step.AttemptId, step.Status };
    }

    public async Task<object> ConfirmStepAsync(Guid userId, Guid id, int index, ConfirmStepRequest req, CancellationToken ct = default)
    {
        var exam = await LoadAsync(userId, id, ct);
        var steps = Steps(exam);
        await RefreshAsync(exam, steps, ct);
        if (index < 0 || index >= steps.Count)
        {
            throw new ApiException(404, "Step not found.");
        }
        var step = steps[index];
        if (step.Status == "confirmed")
        {
            return await GetAsync(userId, id, ct);
        }
        if (step.Status != "awaiting-confirmation")
        {
            throw new ApiException(409, "This paper is not waiting for confirmation.");
        }
        var (_, config) = await examConfig.GetActiveAsync(ct);
        if (config.Rules.Workflow.RequirePassword)
        {
            var user = await users.FindByIdAsync(userId.ToString()) ?? throw new ApiException(401, "Not signed in.");
            if (string.IsNullOrEmpty(req.Password) || !await users.CheckPasswordAsync(user, req.Password))
            {
                throw new ApiException(400, "The password is incorrect.");
            }
        }
        step.Status = "confirmed";
        step.ConfirmedAt = DateTime.UtcNow;
        await AdvanceAsync(exam, steps, ct);
        return await GetAsync(userId, id, ct);
    }

    public async Task<object> ResultAsync(Guid userId, Guid id, CancellationToken ct = default)
    {
        var exam = await LoadAsync(userId, id, ct);
        var steps = Steps(exam);
        await RefreshAsync(exam, steps, ct);
        var (cycle, config) = await examConfig.GetActiveAsync(ct);
        var rows = steps.Select(s =>
        {
            var spec = config.Paper(s.PaperNumber);
            return new
            {
                s.PaperNumber,
                Subject = spec.Title,
                SubjectHi = spec.TitleHi,
                s.Marks,
                MaxMarks = s.MaxMarks ?? spec.MaxMarks,
                QualifyingMarks = s.QualifyingMarks ?? spec.QualifyingMarks,
                OfficialQualifyingMarks = spec.QualifyingMarks,
                s.Qualified,
                s.Status,
                s.AttemptId,
                s.Kind,
                s.PaperSlug,
            };
        }).ToList();
        return new
        {
            exam.Id,
            exam.Status,
            exam.StartedAt,
            exam.CompletedAt,
            exam.TotalMarks,
            MaxTotal = config.Papers.Sum(p => p.MaxMarks),
            exam.QualifiedAll,
            exam.RelaxationApplied,
            Rule = "All four papers must be qualified individually; marks in one paper do not compensate for another.",
            Cycle = new { cycle.Code, cycle.Name, cycle.NoticeUrl },
            Rows = rows,
        };
    }

    /// <summary>Synchronises step statuses with child attempts, auto-finalises expired papers and auto-confirms.</summary>
    private async Task RefreshAsync(ExamAttempt exam, List<ExamStep> steps, CancellationToken ct)
    {
        if (exam.Status != AttemptStatus.InProgress)
        {
            return;
        }
        var (_, config) = await examConfig.GetActiveAsync(ct);
        bool changed = false;
        foreach (var step in steps.Where(s => s.AttemptId is not null && s.Status is "in-progress" or "awaiting-confirmation"))
        {
            if (step.Status == "in-progress")
            {
                (bool done, double? marks, double? max, double? q, bool? qualified, DateTime? submitted) = await ChildStateAsync(step, ct);
                if (done)
                {
                    step.Status = "awaiting-confirmation";
                    step.Marks = marks;
                    step.MaxMarks = max;
                    step.QualifyingMarks = q;
                    step.Qualified = qualified;
                    step.SubmittedAt = submitted ?? DateTime.UtcNow;
                    step.ConfirmationDeadline = DateTime.UtcNow.AddSeconds(config.Rules.Workflow.ConfirmationSeconds);
                    changed = true;
                }
            }
            if (step.Status == "awaiting-confirmation" && config.Rules.Workflow.AutoConfirmOnTimeout &&
                step.ConfirmationDeadline is { } cd && DateTime.UtcNow > cd)
            {
                step.Status = "confirmed";
                step.ConfirmedAt = cd;
                step.AutoConfirmed = true;
                changed = true;
            }
        }
        if (changed)
        {
            await AdvanceAsync(exam, steps, ct);
        }
    }

    private async Task<(bool Done, double? Marks, double? Max, double? Qualifying, bool? Qualified, DateTime? SubmittedAt)> ChildStateAsync(ExamStep step, CancellationToken ct)
    {
        if (step.Kind == "typing")
        {
            var a = await db.TypingAttempts.Include(x => x.Result).Include(x => x.TypingPassage).FirstAsync(x => x.Id == step.AttemptId, ct);
            await typing.FinalizeIfExpiredAsync(a, ct);
            if (!AttemptStatus.IsFinal(a.Status))
            {
                return (false, null, null, null, null, null);
            }
            var r = a.Result ?? await db.TypingResults.FirstOrDefaultAsync(x => x.TypingAttemptId == a.Id, ct);
            return (true, r?.Marks, r?.MaxMarks, r?.QualifyingMarks, r?.Qualified, a.SubmittedAt);
        }
        var e = await db.EfficiencyAttempts.Include(x => x.TaskResults).FirstAsync(x => x.Id == step.AttemptId, ct);
        await efficiency.FinalizeIfExpiredAsync(e, ct);
        if (!AttemptStatus.IsFinal(e.Status))
        {
            return (false, null, null, null, null, null);
        }
        return (true, e.Marks, e.MaxMarks, e.QualifyingMarks, e.Qualified, e.SubmittedAt);
    }

    private async Task AdvanceAsync(ExamAttempt exam, List<ExamStep> steps, CancellationToken ct)
    {
        while (exam.CurrentStep < steps.Count && steps[exam.CurrentStep].Status == "confirmed")
        {
            exam.CurrentStep++;
        }
        if (exam.CurrentStep >= steps.Count)
        {
            exam.Status = AttemptStatus.Completed;
            exam.CompletedAt = DateTime.UtcNow;
            exam.TotalMarks = Math.Round(steps.Sum(s => s.Marks ?? 0), 4);
            exam.QualifiedAll = steps.All(s => s.Qualified == true);
        }
        await SaveStepsAsync(exam, steps, ct);
    }

    private async Task SaveStepsAsync(ExamAttempt exam, List<ExamStep> steps, CancellationToken ct)
    {
        exam.StepsJson = JsonSerializer.Serialize(steps, Json);
        exam.Version = Guid.NewGuid();
        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (DbUpdateConcurrencyException)
        {
            // Another request advanced the exam concurrently; its state wins and is re-read by the caller.
            db.ChangeTracker.Clear();
        }
    }

    private static List<ExamStep> Steps(ExamAttempt exam) =>
        JsonSerializer.Deserialize<List<ExamStep>>(exam.StepsJson, Json) ?? [];

    private async Task<ExamAttempt> LoadAsync(Guid userId, Guid id, CancellationToken ct) =>
        await db.ExamAttempts.FirstOrDefaultAsync(e => e.Id == id && e.UserId == userId, ct)
        ?? throw new ApiException(404, "Examination attempt not found.");
}
