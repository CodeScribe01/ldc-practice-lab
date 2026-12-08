using System.Globalization;
using System.Text.Json.Nodes;

namespace LdcApp.Api.Services.Generation;

/// <summary>A generated question: Hindi/English instruction, marks, skill and evaluation checks.</summary>
public sealed record GenTask(string Instruction, string? InstructionEn, double Marks, string Skill, JsonArray Checks, string Scoring = "all")
{
    public JsonObject ToJson(string code, int order) => new()
    {
        ["code"] = code,
        ["order"] = order,
        ["instruction"] = Instruction,
        ["instructionEn"] = InstructionEn,
        ["marks"] = Marks,
        ["skill"] = Skill,
        ["scoring"] = Scoring,
        ["checks"] = Checks.DeepClone(),
    };
}

/// <summary>
/// Levels of generated Word/Excel papers. "standard" is the original model-paper mix; medium, hard and extreme are the
/// ranked practice sets (this app's own levels, not an RSSB classification).
/// </summary>
public static class PaperLevels
{
    public const string Standard = "standard";
    public static readonly string[] Ranked = ["medium", "hard", "extreme"];

    public static bool IsValid(string? level) => level is Standard or "medium" or "hard" or "extreme";
}

/// <summary>Small helpers to build rubric checks as JSON.</summary>
internal static class Check
{
    public static JsonObject Make(string kind, string? label = null, Action<JsonObject>? configure = null)
    {
        var o = new JsonObject { ["kind"] = kind };
        if (label is not null)
        {
            o["label"] = label;
        }
        configure?.Invoke(o);
        return o;
    }

    public static JsonObject Target(string block, string? text = null, int[]? rows = null, int[]? cols = null)
    {
        var t = new JsonObject { ["block"] = block };
        if (text is not null)
        {
            t["text"] = text;
        }
        if (rows is not null)
        {
            t["rows"] = new JsonArray(rows.Select(r => (JsonNode)r).ToArray());
        }
        if (cols is not null)
        {
            t["cols"] = new JsonArray(cols.Select(c => (JsonNode)c).ToArray());
        }
        return t;
    }

    public static JsonObject Family(string family) => new() { ["family"] = family };

    public static JsonObject AnyOf(params string[] values) => new() { ["anyOf"] = new JsonArray(values.Select(v => (JsonNode)v).ToArray()) };

    public static JsonObject Contains(string text) => new() { ["contains"] = text };

    public static JsonArray Array(params JsonNode[] checks) => new(checks);

    public static double CmToPt(double cm) => Math.Round(cm * 72 / 2.54, 2);

    public static string Num(double d) => d.ToString("0.##", CultureInfo.InvariantCulture);
}

/// <summary>Colours used in generated questions: Hindi name, English name, a hex value and the family the evaluator accepts.</summary>
internal sealed record ColourChoice(string Hi, string En, string Hex, string Family)
{
    public static readonly ColourChoice[] Font =
    [
        new("लाल", "Red", "#FF0000", "red"),
        new("नीला", "Blue", "#0070C0", "blue"),
        new("हरा", "Green", "#00B050", "green"),
    ];

    public static readonly ColourChoice[] Highlight =
    [
        new("पीला", "Yellow", "#FFFF00", "yellow"),
        new("हरा", "Bright Green", "#00FF00", "green"),
    ];

    public static readonly ColourChoice[] Fill =
    [
        new("पीला", "Yellow", "#FFFF00", "yellow"),
        new("हरा", "Green", "#92D050", "green"),
        new("नीला", "Blue", "#00B0F0", "blue"),
        new("नारंगी", "Orange", "#FFC000", "orange"),
    ];
}

/// <summary>Tracks which (target, property) pairs are already used so that two tasks never ask for conflicting formatting.</summary>
internal sealed class ConflictTracker
{
    private readonly HashSet<string> used = [];

    public bool TryReserve(params string[] keys)
    {
        if (keys.Any(used.Contains))
        {
            return false;
        }
        foreach (string k in keys)
        {
            used.Add(k);
        }
        return true;
    }
}

internal static class RandomExtensions
{
    public static T Pick<T>(this Random rng, IReadOnlyList<T> items) => items[rng.Next(items.Count)];

    public static List<T> Shuffled<T>(this Random rng, IEnumerable<T> items)
    {
        var list = items.ToList();
        for (int i = list.Count - 1; i > 0; i--)
        {
            int j = rng.Next(i + 1);
            (list[i], list[j]) = (list[j], list[i]);
        }
        return list;
    }
}
