using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.Json.Serialization;

namespace LdcApp.Core.Efficiency;

public static class RubricJson
{
    public static readonly JsonSerializerOptions Options = new(JsonSerializerDefaults.Web)
    {
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
        Converters = { new JsonStringEnumConverter(JsonNamingPolicy.CamelCase) },
    };
}

/// <summary>A single marked task of an efficiency paper (e.g. "1(अ) पहले पैराग्राफ को बोल्ड करें", 1 mark).</summary>
public sealed class EfficiencyTaskSpec
{
    public string Code { get; set; } = "";
    public int Order { get; set; }
    public string Instruction { get; set; } = "";
    public string? InstructionEn { get; set; }
    public double Marks { get; set; }
    public string Skill { get; set; } = "";

    /// <summary>"all" (default: all checks must pass), "proportional" or "perCheck". Partial credit only if the rubric says so.</summary>
    public string Scoring { get; set; } = "all";

    public List<RubricCheck> Checks { get; set; } = [];
}

/// <summary>
/// A declarative check. Word kinds: run, para, cell, table, page, header, footer, pageNumber, replace.
/// Excel kinds: cellStyle, formula, value, sheet, colWidth, rowHeight, cellText.
/// </summary>
public sealed class RubricCheck
{
    public string Kind { get; set; } = "";
    public string? Label { get; set; }
    public CheckTarget? Target { get; set; }
    public string? Prop { get; set; }
    public JsonNode? Value { get; set; }
    public double? Tolerance { get; set; }
    public double? Marks { get; set; }

    // Word replace
    public string? Find { get; set; }
    public string? Replace { get; set; }

    // Excel
    public string? Range { get; set; }
    public string? Sheet { get; set; }
    public string? Pattern { get; set; }
    public List<string>? Patterns { get; set; }
    public List<string>? Functions { get; set; }
    public List<JsonNode?>? Values { get; set; }

    /// <summary>
    /// The model answer of a formula check: the formula for the first cell of the range. Not used for marking (patterns
    /// and functions are); shown in the result after submission.
    /// </summary>
    public string? Answer { get; set; }
}

public sealed class CheckTarget
{
    /// <summary>Block id ("p1", "t1"); null with Scope = "document" means every paragraph.</summary>
    public string? Block { get; set; }
    public string? Scope { get; set; }

    /// <summary>Restrict to occurrences of this word/phrase inside the block(s).</summary>
    public string? Text { get; set; }

    /// <summary>"all" (default) or a 1-based occurrence number.</summary>
    public string? Occurrence { get; set; }

    /// <summary>Table cell rows/cols (0-based, row 0 = header). Null = all.</summary>
    public List<int>? Rows { get; set; }
    public List<int>? Cols { get; set; }
}

public enum TaskOutcome
{
    Correct,
    Partial,
    Incorrect,
    Voided,
}

public sealed record CheckResult(
    string Label,
    bool Passed,
    string Expected,
    string Actual,
    string? Problem);

public sealed record TaskEvaluation(
    string Code,
    int Order,
    string Skill,
    double MarksPossible,
    double MarksAwarded,
    TaskOutcome Outcome,
    string? VoidReason,
    IReadOnlyList<CheckResult> Checks);

public sealed record IntegrityIssue(
    string BlockOrArea,
    string Kind,
    string Detail);

public sealed record EfficiencyEvaluation(
    double Marks,
    double MaxMarks,
    IReadOnlyList<TaskEvaluation> Tasks,
    IReadOnlyList<IntegrityIssue> Issues,
    string EngineVersion);

public sealed class EvaluationPolicy
{
    /// <summary>
    /// What to do when formatting that no task asked for is found on a paragraph/table:
    /// "void-block-tasks" (default; official instruction: extra formatting/editing earns no marks) or "flag-only".
    /// </summary>
    public string UnrequestedFormatting { get; set; } = "void-block-tasks";

    public static EvaluationPolicy Default { get; } = new();
}
