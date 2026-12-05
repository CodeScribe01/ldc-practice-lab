namespace LdcApp.Core.Formula;

/// <summary>Interprets text typed into a cell the way Excel does.</summary>
public static class InputCoercion
{
    /// <summary>
    /// "" -> empty, "=..." -> formula, "'text" -> literal text, TRUE/FALSE -> boolean,
    /// numeric text ("1,234.5", "-7", "50%", "1e3") -> number, anything else -> text as typed.
    /// </summary>
    public static CellInput Coerce(string raw)
    {
        ArgumentNullException.ThrowIfNull(raw);
        if (raw.Length == 0)
        {
            return CellInput.Value(CellValue.Empty);
        }

        if (raw[0] == '=' && raw.Length > 1)
        {
            return CellInput.Formula(raw);
        }

        if (raw[0] == '\'')
        {
            return CellInput.Value(CellValue.FromText(raw[1..]));
        }

        switch (NumericText.TrimWhitespace(raw).ToUpperInvariant())
        {
            case "TRUE":
                return CellInput.Value(CellValue.FromBoolean(true));
            case "FALSE":
                return CellInput.Value(CellValue.FromBoolean(false));
        }

        return NumericText.Parse(raw) is { } n
            ? CellInput.Value(CellValue.FromNumber(n))
            : CellInput.Value(CellValue.FromText(raw));
    }
}
