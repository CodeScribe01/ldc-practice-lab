using System.Text.Json;
using LdcApp.Core.Formula;

namespace LdcApp.Core.Tests.Formula;

/// <summary>Loads shared/test-vectors/formula-cases.json (copied next to the test assembly).</summary>
internal static class FormulaVectors
{
    private static readonly Lazy<JsonElement> RootLazy = new(() =>
    {
        var path = Path.Combine(AppContext.BaseDirectory, "TestVectors", "formula-cases.json");
        using var doc = JsonDocument.Parse(File.ReadAllText(path));
        return doc.RootElement.Clone();
    });

    public static JsonElement Root => RootLazy.Value;

    public static JsonElement Section(string name) => Root.GetProperty(name);

    public static JsonElement Item(string section, int index) => Section(section)[index];

    /// <summary>Theory rows of (index, label) for a top-level array section.</summary>
    public static TheoryData<int, string> Rows(string section, Func<JsonElement, string> label)
    {
        var data = new TheoryData<int, string>();
        var i = 0;
        foreach (var item in Section(section).EnumerateArray())
        {
            data.Add(i++, label(item));
        }

        return data;
    }

    public static CellValue ToCellValue(JsonElement e) => e.Deserialize<CellValue>();

    public static Dictionary<string, CellInput> ToCells(JsonElement e) =>
        e.Deserialize<Dictionary<string, CellInput>>() ?? throw new InvalidOperationException("cells missing");

    public static void AssertValue(CellValue expected, CellValue actual, string label)
    {
        if (expected.IsNumber)
        {
            Assert.True(actual.IsNumber, $"{label}: expected number {expected}, got {actual.Kind} {actual}");
            var tolerance = 1e-9 * Math.Max(1, Math.Abs(expected.Number));
            Assert.True(Math.Abs(actual.Number - expected.Number) <= tolerance, $"{label}: expected {expected}, got {actual}");
        }
        else
        {
            Assert.True(expected == actual, $"{label}: expected {expected.Kind} '{expected}', got {actual.Kind} '{actual}'");
        }
    }
}
