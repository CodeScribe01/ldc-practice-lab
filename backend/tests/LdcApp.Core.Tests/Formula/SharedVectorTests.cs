using System.Text.Json;
using LdcApp.Core.Formula;

namespace LdcApp.Core.Tests.Formula;

/// <summary>Runs every case of shared/test-vectors/formula-cases.json (the TypeScript engine runs the same file).</summary>
public class SharedVectorTests
{
    public static TheoryData<int, string> EvaluateCases => FormulaVectors.Rows("evaluate", e => e.GetProperty("name").GetString()!);

    public static TheoryData<int, string> ShiftCases => FormulaVectors.Rows("shift", e => e.GetProperty("formula").GetString()!);

    public static TheoryData<int, string> R1C1Cases => FormulaVectors.Rows("r1c1", e => e.GetProperty("formula").GetString()!);

    public static TheoryData<int, string> CoerceCases => FormulaVectors.Rows("coerce", e => e.GetProperty("raw").GetString()!);

    public static TheoryData<int, string> FormatCases => FormulaVectors.Rows("format", e => e.GetProperty("numFmt").GetString()!);

    public static TheoryData<int, string> ParseErrorCases => FormulaVectors.Rows("parseErrors", e => e.GetString()!);

    public static TheoryData<int, string> FunctionsUsedCases => FormulaVectors.Rows("functionsUsed", e => e.GetProperty("formula").GetString()!);

    public static TheoryData<int, string> ReferencedRangesCases => FormulaVectors.Rows("referencedRanges", e => e.GetProperty("formula").GetString()!);

    [Fact]
    public void HasRequiredCaseCounts()
    {
        Assert.True(FormulaVectors.Section("evaluate").GetArrayLength() >= 80);
        Assert.True(FormulaVectors.Section("shift").GetArrayLength() >= 15);
        Assert.True(FormulaVectors.Section("r1c1").GetArrayLength() >= 15);
        Assert.True(FormulaVectors.Section("coerce").GetArrayLength() >= 15);
        Assert.True(FormulaVectors.Section("format").GetArrayLength() >= 15);
        Assert.True(FormulaVectors.Section("parseErrors").GetArrayLength() >= 10);
    }

    [Theory]
    [MemberData(nameof(EvaluateCases))]
    public void Evaluate(int index, string name)
    {
        var c = FormulaVectors.Item("evaluate", index);
        var result = FormulaEngine.EvaluateSheet(FormulaVectors.ToCells(c.GetProperty("cells")));
        foreach (var expected in c.GetProperty("expect").EnumerateObject())
        {
            Assert.True(result.TryGetValue(expected.Name, out var actual), $"{name}: no result for {expected.Name}");
            FormulaVectors.AssertValue(FormulaVectors.ToCellValue(expected.Value), actual, $"{name} / {expected.Name}");
        }
    }

    [Theory]
    [MemberData(nameof(ShiftCases))]
    public void Shift(int index, string formula)
    {
        var c = FormulaVectors.Item("shift", index);
        var actual = FormulaEngine.ShiftFormula(formula, c.GetProperty("dRow").GetInt32(), c.GetProperty("dCol").GetInt32());
        Assert.Equal(c.GetProperty("expect").GetString(), actual);
    }

    [Theory]
    [MemberData(nameof(R1C1Cases))]
    public void R1C1(int index, string formula)
    {
        var c = FormulaVectors.Item("r1c1", index);
        Assert.Equal(c.GetProperty("expect").GetString(), FormulaEngine.ToR1C1Pattern(formula, c.GetProperty("host").GetString()!));
    }

    [Theory]
    [MemberData(nameof(CoerceCases))]
    public void Coerce(int index, string raw)
    {
        var expected = FormulaVectors.Item("coerce", index).GetProperty("expect").Deserialize<CellInput>()!;
        Assert.Equal(expected, FormulaEngine.CoerceInput(raw));
    }

    [Theory]
    [MemberData(nameof(FormatCases))]
    public void Format(int index, string numFmt)
    {
        var c = FormulaVectors.Item("format", index);
        var value = FormulaVectors.ToCellValue(c.GetProperty("value"));
        Assert.Equal(c.GetProperty("expect").GetString(), FormulaEngine.FormatValue(value, numFmt));
    }

    [Theory]
    [MemberData(nameof(ParseErrorCases))]
    public void ParseError(int index, string formula)
    {
        _ = index;
        Assert.False(FormulaEngine.TryParse(formula, out var error));
        Assert.False(string.IsNullOrEmpty(error));
        Assert.Throws<FormulaParseException>(() => FormulaEngine.ParseFormula(formula));
    }

    [Theory]
    [MemberData(nameof(FunctionsUsedCases))]
    public void FunctionsUsed(int index, string formula)
    {
        var expected = FormulaVectors.Item("functionsUsed", index).GetProperty("expect").Deserialize<string[]>()!;
        Assert.Equal(expected, FormulaEngine.FunctionsUsed(formula));
    }

    [Theory]
    [MemberData(nameof(ReferencedRangesCases))]
    public void ReferencedRanges(int index, string formula)
    {
        var expected = FormulaVectors.Item("referencedRanges", index).GetProperty("expect").Deserialize<string[]>()!;
        Assert.Equal(expected, FormulaEngine.ReferencedRanges(formula));
    }

    [Fact]
    public void Addresses()
    {
        var a = FormulaVectors.Section("addresses");
        foreach (var c in a.GetProperty("parse").EnumerateArray())
        {
            var e = c.GetProperty("expect");
            var expected = new CellAddress(
                e.GetProperty("col").GetInt32(),
                e.GetProperty("row").GetInt32(),
                e.GetProperty("colAbs").GetBoolean(),
                e.GetProperty("rowAbs").GetBoolean());
            Assert.Equal(expected, FormulaEngine.ParseAddress(c.GetProperty("input").GetString()!));
        }

        foreach (var c in a.GetProperty("invalid").EnumerateArray())
        {
            var text = c.GetString()!;
            Assert.False(CellAddress.TryParse(text, out _), text);
            Assert.Throws<FormatException>(() => FormulaEngine.ParseAddress(text));
        }

        foreach (var c in a.GetProperty("columns").EnumerateArray())
        {
            var index = c.GetProperty("index").GetInt32();
            var name = c.GetProperty("name").GetString()!;
            Assert.Equal(name, FormulaEngine.ColumnName(index));
            Assert.Equal(index, FormulaEngine.ColumnIndex(name));
            Assert.Equal(index, FormulaEngine.ColumnIndex(name.ToLowerInvariant()));
        }

        foreach (var c in a.GetProperty("expand").EnumerateArray())
        {
            Assert.Equal(c.GetProperty("expect").Deserialize<string[]>(), FormulaEngine.ExpandRange(c.GetProperty("range").GetString()!));
        }

        foreach (var c in a.GetProperty("toAddress").EnumerateArray())
        {
            Assert.Equal(c.GetProperty("expect").GetString(), FormulaEngine.ToAddress(c.GetProperty("col").GetInt32(), c.GetProperty("row").GetInt32()));
        }
    }
}
