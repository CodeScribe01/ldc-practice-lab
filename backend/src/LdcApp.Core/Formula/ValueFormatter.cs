namespace LdcApp.Core.Formula;

/// <summary>Display text of cell values under the supported Excel number formats.</summary>
public static class ValueFormatter
{
    /// <summary>Number formats understood by <see cref="Format"/>. Unknown formats fall back to General.</summary>
    public static readonly IReadOnlyList<string> SupportedNumberFormats =
        ["General", "0", "0.00", "#,##0", "#,##0.00", "0%", "0.00%", "$#,##0.00", "₹#,##0.00", "@"];

    private sealed record FixedSpec(int Places, bool Group, bool Percent, string Prefix);

    private static readonly Dictionary<string, FixedSpec> FixedFormats = new(StringComparer.Ordinal)
    {
        ["0"] = new(0, false, false, ""),
        ["0.00"] = new(2, false, false, ""),
        ["#,##0"] = new(0, true, false, ""),
        ["#,##0.00"] = new(2, true, false, ""),
        ["0%"] = new(0, false, true, ""),
        ["0.00%"] = new(2, false, true, ""),
        ["$#,##0.00"] = new(2, true, false, "$"),
        ["₹#,##0.00"] = new(2, true, false, "₹"),
    };

    /// <summary>Display text of a value (Excel semantics for the supported formats).</summary>
    public static string Format(CellValue value, string numFmt = "General")
    {
        switch (value.Kind)
        {
            case CellValueKind.Empty:
                return string.Empty;
            case CellValueKind.Text:
                return value.Text;
            case CellValueKind.Boolean:
                return value.Boolean ? "TRUE" : "FALSE";
            case CellValueKind.Error:
                return value.ErrorCode;
        }

        var x = value.Number;
        if (!double.IsFinite(x))
        {
            return ErrorCodes.Num;
        }

        return FixedFormats.TryGetValue(numFmt ?? "General", out var spec) ? FormatFixed(x, spec) : FormatGeneral(x);
    }

    private static string FormatFixed(double x, FixedSpec spec)
    {
        var d = DecimalText.Decompose(x, 15);
        var scaled = spec.Percent && !d.IsZero ? d with { PointPos = d.PointPos + 2 } : d;
        var body = DecimalText.RenderFixed(DecimalText.RoundToPlaces(scaled, spec.Places), spec.Places, spec.Group);
        return $"{(x < 0 ? "-" : "")}{spec.Prefix}{body}{(spec.Percent ? "%" : "")}";
    }

    /// <summary>
    /// General format for a standard-width column: up to 10 significant digits (11 for numbers
    /// &gt;= 1e10, so integers below 1e11 show in full), scientific with 6 significant digits
    /// outside 1e-9 &lt;= |x| &lt; 1e11.
    /// </summary>
    public static string FormatGeneral(double x)
    {
        if (x == 0)
        {
            return "0";
        }

        var d = DecimalText.Decompose(x, 15);
        var exp = d.PointPos - 1;
        var body = exp >= 11 || exp < -9
            ? DecimalText.RenderScientific(DecimalText.RoundAt(d, 6))
            : DecimalText.RenderPlain(DecimalText.RoundAt(d, exp >= 10 ? 11 : 10));
        return x < 0 ? "-" + body : body;
    }
}
