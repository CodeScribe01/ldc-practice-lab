namespace LdcApp.Core.Formula;

/// <summary>Read access to the sheet while evaluating one formula.</summary>
public interface IEvalContext
{
    /// <summary>Value of a single cell (empty when blank).</summary>
    CellValue Cell(int col, int row);

    /// <summary>Non-empty values inside the rectangle (inclusive), in row-major order.</summary>
    IReadOnlyList<CellValue> Range(int c1, int r1, int c2, int r2);
}

/// <summary>Evaluates formula ASTs against an <see cref="IEvalContext"/>.</summary>
public static class Evaluator
{
    private static readonly CellValue NameError = CellValue.FromError(ErrorCodes.Name);

    /// <summary>Evaluates a formula AST to the value its cell displays (references dereferenced, empty -> 0).</summary>
    public static CellValue EvaluateFormula(Expr e, IEvalContext ctx)
    {
        var v = EvaluateExpr(e, ctx).ToScalar();
        return v.IsEmpty ? CellValue.FromNumber(0) : v;
    }

    /// <summary>Evaluates an expression; references and ranges are returned as <see cref="RangeValue"/>.</summary>
    public static EvalResult EvaluateExpr(Expr e, IEvalContext ctx)
    {
        EvalResult Eval(Expr x) => EvaluateExpr(x, ctx);

        switch (e)
        {
            case NumberExpr n:
                return CellValue.FromNumber(n.Value);
            case TextExpr t:
                return CellValue.FromText(t.Value);
            case BoolExpr b:
                return CellValue.FromBoolean(b.Value);
            case ErrorExpr err:
                return CellValue.FromError(err.Code);
            case NameExpr:
                return NameError;
            case RefExpr r:
            {
                var v = ctx.Cell(r.Address.Col, r.Address.Row);
                return new RangeValue(1, 1, v.IsEmpty ? [] : [v], v);
            }

            case RangeExpr range:
            {
                var (s, end) = (range.Start, range.End);
                var values = ctx.Range(s.Col, s.Row, end.Col, end.Row);
                return new RangeValue(end.Row - s.Row + 1, end.Col - s.Col + 1, values, ctx.Cell(s.Col, s.Row));
            }

            case ParenExpr p:
                return Eval(p.Inner);
            case UnaryExpr u:
            {
                var operand = Eval(u.Operand);
                if (u.Op == '+')
                {
                    return operand; // unary plus is a no-op in Excel
                }

                var n = ValueOps.ToNumber(operand.ToScalar());
                return n.IsError ? n : ValueOps.NumberResult(-n.Number);
            }

            case PercentExpr pct:
            {
                var n = ValueOps.ToNumber(Eval(pct.Operand).ToScalar());
                return n.IsError ? n : ValueOps.NumberResult(n.Number / 100);
            }

            case BinaryExpr bin:
                return EvaluateBinary(bin, Eval);
            case FuncExpr f:
                return FormulaFunctions.Call(f.Name, f.Args, x => Eval(x));
            default:
                throw new InvalidOperationException($"Unknown expression node {e.GetType().Name}");
        }
    }

    private static CellValue EvaluateBinary(BinaryExpr e, Func<Expr, EvalResult> eval)
    {
        var left = eval(e.Left).ToScalar();
        var right = eval(e.Right).ToScalar();
        switch (e.Op)
        {
            case "&":
            {
                var a = ValueOps.ToText(left);
                if (a.IsError)
                {
                    return a;
                }

                var b = ValueOps.ToText(right);
                return b.IsError ? b : CellValue.FromText(a.Text + b.Text);
            }

            case "=" or "<>" or "<" or ">" or "<=" or ">=":
            {
                if (left.IsError)
                {
                    return left;
                }

                if (right.IsError)
                {
                    return right;
                }

                var c = ValueOps.Compare(left, right);
                return CellValue.FromBoolean(e.Op switch
                {
                    "=" => c == 0,
                    "<>" => c != 0,
                    "<" => c < 0,
                    ">" => c > 0,
                    "<=" => c <= 0,
                    _ => c >= 0,
                });
            }

            default:
            {
                var a = ValueOps.ToNumber(left);
                if (a.IsError)
                {
                    return a;
                }

                var b = ValueOps.ToNumber(right);
                return b.IsError ? b : Arithmetic(e.Op, a.Number, b.Number);
            }
        }
    }

    private static CellValue Arithmetic(string op, double a, double b)
    {
        switch (op)
        {
            case "+":
                return ValueOps.NumberResult(a + b);
            case "-":
                return ValueOps.NumberResult(a - b);
            case "*":
                return ValueOps.NumberResult(a * b);
            case "/":
                return b == 0 ? CellValue.FromError(ErrorCodes.Div0) : ValueOps.NumberResult(a / b);
            case "^":
                if (a == 0 && b == 0)
                {
                    return CellValue.FromError(ErrorCodes.Num);
                }

                return a == 0 && b < 0 ? CellValue.FromError(ErrorCodes.Div0) : ValueOps.NumberResult(Math.Pow(a, b));
            default:
                throw new InvalidOperationException($"Unknown operator {op}");
        }
    }
}
