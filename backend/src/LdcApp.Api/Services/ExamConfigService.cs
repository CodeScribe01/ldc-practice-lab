using System.Text.Json;
using LdcApp.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace LdcApp.Api.Services;

public sealed class ExamCycleConfig
{
    public string Code { get; set; } = "";
    public string Name { get; set; } = "";
    public string? NoticeReference { get; set; }
    public string? NoticeUrl { get; set; }
    public string? NoticeDate { get; set; }
    public string? ExamDates { get; set; }
    public List<PaperSpec> Papers { get; set; } = [];
    public RelaxationSpec Relaxation { get; set; } = new();
    public RulesSpec Rules { get; set; } = new();
    public List<SourceSpec> Sources { get; set; } = [];

    public PaperSpec Paper(int number) =>
        Papers.FirstOrDefault(p => p.Number == number) ?? throw new InvalidOperationException($"Paper {number} is not configured.");
}

public sealed class PaperSpec
{
    public int Number { get; set; }
    public string Key { get; set; } = "";
    public string Title { get; set; } = "";
    public string? TitleHi { get; set; }
    public string Kind { get; set; } = "typing";
    public string Language { get; set; } = "en";
    public string Application { get; set; } = "none";
    public int DurationSeconds { get; set; } = 600;
    public double MaxMarks { get; set; } = 25;
    public double QualifyingMarks { get; set; } = 9;
    public double? MarksPerWord { get; set; }
    public int? PassageWords { get; set; }
    public int? Questions { get; set; }
    public string? Font { get; set; }
    public string? Keyboard { get; set; }
}

public sealed class RelaxationSpec
{
    public List<string> Categories { get; set; } = [];
    public double UpToPercent { get; set; }
    /// <summary>"percentage-points-of-max" (threshold − max × p%) or "percent-of-minimum" (threshold × (1 − p%)).</summary>
    public string Interpretation { get; set; } = "percentage-points-of-max";
    public bool Verified { get; set; }
    public string? Note { get; set; }
}

public sealed class RulesSpec
{
    public TypingRules Typing { get; set; } = new();
    public EfficiencyRules Efficiency { get; set; } = new();
    public WorkflowRules Workflow { get; set; } = new();
}

public sealed class TypingRules
{
    public bool BackspaceUntilSpaceOrEnter { get; set; } = true;
    public bool BlockAltAndCtrl { get; set; } = true;
    public bool NoEarlySubmitInExam { get; set; } = true;
    public string DoubleSpacePolicy { get; set; } = "ignore";
    public bool DoubleSpacePolicyVerified { get; set; }
    /// <summary>Minimum keystrokes per typed character for exam/timed attempts to be accepted (anti-paste).</summary>
    public double MinKeystrokeRatio { get; set; } = 0.95;
    public int SubmitGraceSeconds { get; set; } = 20;
}

public sealed class EfficiencyRules
{
    public List<string> Blocked { get; set; } = [];
    public bool AllowUndo { get; set; } = true;
    public string UnrequestedFormatting { get; set; } = "void-block-tasks";
    public bool UnrequestedFormattingVerified { get; set; }
    public int SubmitGraceSeconds { get; set; } = 20;
}

public sealed class WorkflowRules
{
    public int ConfirmationSeconds { get; set; } = 60;
    public bool ConfirmationSecondsVerified { get; set; }
    public bool RequirePassword { get; set; } = true;
    public bool AutoConfirmOnTimeout { get; set; } = true;
    public bool AutoConfirmVerified { get; set; }
    public int PracticeTestSeconds { get; set; } = 120;
}

public sealed class SourceSpec
{
    public string Key { get; set; } = "";
    public string Title { get; set; } = "";
    public string? Url { get; set; }
}

public sealed record QualifyingThreshold(double Official, double Applied, bool RelaxationApplied, string? Note);

public sealed class ExamConfigService(AppDbContext db)
{
    public static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    private (ExamCycle Cycle, ExamCycleConfig Config)? _cache;

    public async Task<(ExamCycle Cycle, ExamCycleConfig Config)> GetActiveAsync(CancellationToken ct = default)
    {
        if (_cache is { } cached)
        {
            return cached;
        }
        var cycle = await db.ExamCycles.AsNoTracking().Where(c => c.IsActive).OrderByDescending(c => c.Id).FirstOrDefaultAsync(ct)
            ?? throw new InvalidOperationException("No active exam cycle is configured. Seed content/exam-cycles or add one in the admin panel.");
        var config = Parse(cycle.ConfigJson);
        _cache = (cycle, config);
        return _cache.Value;
    }

    public static ExamCycleConfig Parse(string json) =>
        JsonSerializer.Deserialize<ExamCycleConfig>(json, Json) ?? new ExamCycleConfig();

    /// <summary>
    /// Qualifying threshold for a paper and candidate. Relaxation is applied only if the candidate opted in and
    /// declared an eligible category; the interpretation of "up to 5%" is configuration and flagged as unverified.
    /// </summary>
    public async Task<QualifyingThreshold> ThresholdAsync(Guid userId, double maxMarks, double qualifyingMarks, CancellationToken ct = default)
    {
        var (_, config) = await GetActiveAsync(ct);
        var profile = await db.UserProfiles.AsNoTracking().FirstOrDefaultAsync(p => p.UserId == userId, ct);
        var r = config.Relaxation;
        if (profile is { ApplyRelaxation: true, Category: { } cat } && r.UpToPercent > 0 &&
            r.Categories.Contains(cat, StringComparer.OrdinalIgnoreCase))
        {
            double applied = r.Interpretation == "percent-of-minimum"
                ? qualifyingMarks * (1 - r.UpToPercent / 100)
                : qualifyingMarks - maxMarks * r.UpToPercent / 100;
            applied = Math.Round(Math.Max(0, applied), 4);
            string note = $"Relaxed threshold for {cat} ({r.UpToPercent}% — interpretation: {r.Interpretation}{(r.Verified ? "" : ", unverified")}).";
            return new QualifyingThreshold(qualifyingMarks, applied, true, note);
        }
        return new QualifyingThreshold(qualifyingMarks, qualifyingMarks, false, null);
    }
}
