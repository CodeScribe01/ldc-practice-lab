using System.Text;

namespace LdcApp.Core.Formula;

/// <summary>
/// Prints an AST back to normalised formula text: uppercase references, names and function names,
/// canonical numbers, no whitespace, original parentheses and string literals preserved.
/// </summary>
public static class FormulaPrinter
{
    /// <summary>Prints a formula with its leading "=". <paramref name="formatRef"/> defaults to A1 with $ markers.</summary>
    public static string PrintFormula(Expr e, Func<CellAddress, string>? formatRef = null) => "=" + Print(e, formatRef);

    /// <summary>Prints an expression without the leading "=".</summary>
    public static string Print(Expr e, Func<CellAddress, string>? formatRef = null)
    {
        var sb = new StringBuilder();
        Append(sb, e, formatRef ?? (a => a.ToString()));
        return sb.ToString();
    }

    private static void Append(StringBuilder sb, Expr e, Func<CellAddress, string> formatRef)
    {
        switch (e)
        {
            case NumberExpr n:
                sb.Append(DecimalText.NumberToText(n.Value));
                break;
            case TextExpr t:
                sb.Append('"').Append(t.Value.Replace("\"", "\"\"", StringComparison.Ordinal)).Append('"');
                break;
            case BoolExpr b:
                sb.Append(b.Value ? "TRUE" : "FALSE");
                break;
            case ErrorExpr err:
                sb.Append(err.Code);
                break;
            case NameExpr name:
                sb.Append(name.Name);
                break;
            case RefExpr r:
                sb.Append(formatRef(r.Address));
                break;
            case RangeExpr range:
                sb.Append(formatRef(range.Start)).Append(':').Append(formatRef(range.End));
                break;
            case UnaryExpr u:
                sb.Append(u.Op);
                Append(sb, u.Operand, formatRef);
                break;
            case PercentExpr p:
                Append(sb, p.Operand, formatRef);
                sb.Append('%');
                break;
            case BinaryExpr bin:
                Append(sb, bin.Left, formatRef);
                sb.Append(bin.Op);
                Append(sb, bin.Right, formatRef);
                break;
            case ParenExpr paren:
                sb.Append('(');
                Append(sb, paren.Inner, formatRef);
                sb.Append(')');
                break;
            case FuncExpr f:
                sb.Append(f.Name).Append('(');
                for (var i = 0; i < f.Args.Count; i++)
                {
                    if (i > 0)
                    {
                        sb.Append(',');
                    }

                    Append(sb, f.Args[i], formatRef);
                }

                sb.Append(')');
                break;
            default:
                throw new InvalidOperationException($"Unknown expression node {e.GetType().Name}");
        }
    }
}
