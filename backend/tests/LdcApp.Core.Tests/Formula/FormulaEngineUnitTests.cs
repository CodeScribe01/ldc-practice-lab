using System.Text.Json;
using LdcApp.Core.Formula;

namespace LdcApp.Core.Tests.Formula;

public class FormulaEngineUnitTests
{
    private static CellAddress A(int col, int row, bool colAbs = false, bool rowAbs = false) => new(col, row, colAbs, rowAbs);

    [Fact]
    public void Parser_UnaryMinusBindsTighterThanPower_AndPowerIsLeftAssociative()
    {
        var expected = new BinaryExpr(
            "^",
            new BinaryExpr("^", new UnaryExpr('-', new NumberExpr(2)), new NumberExpr(3)),
            new NumberExpr(2));
        Assert.Equal(expected, FormulaEngine.ParseFormula("=-2^3^2"));
    }

    [Fact]
    public void Parser_BuildsFunctionsNormalisedRangesAndPercent()
    {
        var expected = new BinaryExpr(
            "*",
            new FuncExpr("SUM", [new RangeExpr(A(0, 0), A(1, 2, colAbs: true))]),
            new PercentExpr(new NumberExpr(10)));
        Assert.Equal(expected, FormulaEngine.ParseFormula("sum($B3:a1)*10%"));
    }

    [Fact]
    public void Parser_KeepsParenthesesAndStringLiterals()
    {
        var ast = FormulaEngine.ParseFormula("=(\"a\"\"b\"&B1)");
        Assert.IsType<ParenExpr>(ast);
        Assert.Equal("=(\"a\"\"b\"&B1)", FormulaPrinter.PrintFormula(ast));
    }

    [Fact]
    public void Parser_ReportsStructuredErrors()
    {
        Assert.False(FormulaEngine.TryParseFormula("=1+*2", out var ast, out var error));
        Assert.Null(ast);
        Assert.Equal("Unexpected token '*'", error.Message);
        Assert.Equal(3, error.Position);

        var ex = Assert.Throws<FormulaParseException>(() => FormulaEngine.ParseFormula("=ROUND(1)"));
        Assert.Contains("Wrong number of arguments", ex.Message);

        Assert.True(FormulaEngine.TryParse("SUM(A1:A3)", out var none));
        Assert.Null(none);
    }

    [Fact]
    public void EvaluateSheet_500CellChainInReverseKeyOrder()
    {
        var cells = new Dictionary<string, CellInput>();
        for (var i = 500; i >= 2; i--)
        {
            cells[$"A{i}"] = CellInput.Formula($"=A{i - 1}+1");
        }

        cells["A1"] = CellInput.Value(1);
        var result = FormulaEngine.EvaluateSheet(cells);
        Assert.Equal(CellValue.FromNumber(500), result["A500"]);
        Assert.Equal(CellValue.FromNumber(250), result["A250"]);
    }

    [Fact]
    public void EvaluateSheet_2000CellChainDoesNotRecurseDeeply()
    {
        var cells = new Dictionary<string, CellInput> { ["A1"] = CellInput.Value(0) };
        for (var i = 2; i <= 2000; i++)
        {
            cells[$"A{i}"] = CellInput.Formula($"=A{i - 1}+2");
        }

        cells["B1"] = CellInput.Formula("=SUM(A1:A2000)");
        var result = FormulaEngine.EvaluateSheet(cells);
        Assert.Equal(3998, result["A2000"].Number);
        Assert.Equal(1999.0 * 2000, result["B1"].Number);
    }

    [Fact]
    public void EvaluateSheet_HugeRangesUseOnlyExistingCells()
    {
        var result = FormulaEngine.EvaluateSheet(new Dictionary<string, CellInput>
        {
            ["A1"] = CellInput.Value(1),
            ["A1048576"] = CellInput.Value(2),
            ["B1"] = CellInput.Formula("=SUM(A1:A1048576)"),
        });
        Assert.Equal(3, result["B1"].Number);
    }

    [Fact]
    public void EvaluateSheet_NormalisesAddresses()
    {
        var result = FormulaEngine.EvaluateSheet(new Dictionary<string, CellInput>
        {
            ["a1"] = CellInput.Value(1),
            ["$B$1"] = CellInput.Formula("=a1+1"),
        });
        Assert.Equal(new[] { "A1", "B1" }, result.Keys.Order().ToArray());
        Assert.Equal(2, result["B1"].Number);
    }

    [Fact]
    public void EvaluateSheet_CyclesDoNotAffectIndependentCells()
    {
        var result = FormulaEngine.EvaluateSheet(new Dictionary<string, CellInput>
        {
            ["A1"] = CellInput.Formula("=B1"),
            ["B1"] = CellInput.Formula("=A1"),
            ["C1"] = CellInput.Value(5),
            ["D1"] = CellInput.Formula("=C1*2"),
            ["E1"] = CellInput.Formula("=COUNT(A1:B1)"),
        });
        Assert.Equal(CellValue.FromError(ErrorCodes.Circ), result["A1"]);
        Assert.Equal(CellValue.FromError(ErrorCodes.Circ), result["B1"]);
        Assert.Equal(10, result["D1"].Number);
        Assert.Equal(0, result["E1"].Number); // COUNT ignores error values
    }

    [Fact]
    public void FilledCopiesShareOneR1C1Pattern()
    {
        const string formula = "=SUM($B2:E2)/$A$1";
        var pattern = FormulaEngine.ToR1C1Pattern(formula, "F2");
        for (var d = 1; d <= 5; d++)
        {
            Assert.Equal(pattern, FormulaEngine.ToR1C1Pattern(FormulaEngine.ShiftFormula(formula, d, 0), $"F{2 + d}"));
        }
    }

    [Fact]
    public void CellValue_JsonRoundTrip()
    {
        var values = new[] { CellValue.Empty, 1.5, "text", true, CellValue.FromError(ErrorCodes.Div0) };
        var json = JsonSerializer.Serialize(values);
        Assert.Equal("[null,1.5,\"text\",true,{\"error\":\"#DIV/0!\"}]", json);
        Assert.Equal(values, JsonSerializer.Deserialize<CellValue[]>(json));

        Assert.Equal("{\"f\":\"=A1\"}", JsonSerializer.Serialize(CellInput.Formula("=A1")));
        Assert.Equal("{\"v\":2}", JsonSerializer.Serialize(CellInput.Value(2)));
    }

    [Fact]
    public void FormatValue_NullFormatMeansGeneral()
    {
        Assert.Equal("0.3333333333", FormulaEngine.FormatValue(1.0 / 3, null));
    }
}
