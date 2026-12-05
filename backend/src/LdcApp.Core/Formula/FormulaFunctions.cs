using System.Text;
using System.Text.RegularExpressions;

namespace LdcApp.Core.Formula;

/// <summary>Evaluates a sub-expression (lazily, so IF only evaluates the chosen branch).</summary>
public delegate EvalResult Evaluate(Expr expr);

/// <summary>Built-in worksheet functions (Excel 2013 semantics).</summary>
public static class FormulaFunctions
{
    private delegate EvalResult FunctionImpl(IReadOnlyList<Expr> args, Evaluate evaluate);

    private sealed record FunctionDef(int Min, int Max, FunctionImpl Impl);

    private const int MaxArgs = 255;

    private static readonly CellValue Div0 = CellValue.FromError(ErrorCodes.Div0);
    private static readonly CellValue NumError = CellValue.FromError(ErrorCodes.Num);
    private static readonly CellValue NameError = CellValue.FromError(ErrorCodes.Name);

    private static readonly Dictionary<string, FunctionDef> Functions = new(StringComparer.Ordinal)
    {
        ["SUM"] = new(1, MaxArgs, Aggregate(nums => ValueOps.NumberResult(Sum(nums)))),
        ["AVERAGE"] = new(1, MaxArgs, Aggregate(nums => nums.Count == 0 ? Div0 : ValueOps.NumberResult(Sum(nums) / nums.Count))),
        ["MAX"] = new(1, MaxArgs, Aggregate(nums => nums.Count == 0 ? 0 : nums.Aggregate((a, b) => b > a ? b : a))),
        ["MIN"] = new(1, MaxArgs, Aggregate(nums => nums.Count == 0 ? 0 : nums.Aggregate((a, b) => b < a ? b : a))),
        ["PRODUCT"] = new(1, MaxArgs, Aggregate(nums => nums.Count == 0 ? 0 : ValueOps.NumberResult(nums.Aggregate(1.0, (a, b) => a * b)))),
        ["COUNT"] = new(1, MaxArgs, Count),
        ["COUNTA"] = new(1, MaxArgs, CountA),
        ["ROUND"] = new(2, 2, Round),
        ["ABS"] = new(1, 1, UnaryNumeric(x => Math.Abs(x))),
        ["INT"] = new(1, 1, UnaryNumeric(x => Math.Floor(x))),
        ["MOD"] = new(2, 2, Mod),
        ["SQRT"] = new(1, 1, UnaryNumeric(x => x < 0 ? NumError : Math.Sqrt(x))),
        ["IF"] = new(2, 3, If),
        ["AND"] = new(1, MaxArgs, Logical(values => values.All(v => v))),
        ["OR"] = new(1, MaxArgs, Logical(values => values.Any(v => v))),
        ["NOT"] = new(1, 1, Not),
        ["LOWER"] = new(1, 1, UnaryText(s => s.ToLowerInvariant())),
        ["UPPER"] = new(1, 1, UnaryText(s => s.ToUpperInvariant())),
        ["PROPER"] = new(1, 1, UnaryText(s => ProperCase(s))),
        ["LEN"] = new(1, 1, UnaryText(s => s.Length)),
        ["TRIM"] = new(1, 1, UnaryText(s => ExcelTrim(s))),
        ["CONCATENATE"] = new(1, MaxArgs, Concatenate),
    };

    /// <summary>Names of all supported functions (uppercase).</summary>
    public static IReadOnlyCollection<string> SupportedFunctions => Functions.Keys;

    /// <summary>Allowed argument counts for a known function; false for unknown functions.</summary>
    public static bool TryGetArity(string name, out int min, out int max)
    {
        if (Functions.TryGetValue(name, out var def))
        {
            (min, max) = (def.Min, def.Max);
            return true;
        }

        (min, max) = (0, 0);
        return false;
    }

    /// <summary>Calls a function by (uppercase) name; unknown functions yield #NAME?.</summary>
    public static EvalResult Call(string name, IReadOnlyList<Expr> args, Evaluate evaluate) =>
        Functions.TryGetValue(name, out var def) ? def.Impl(args, evaluate) : NameError;

    /// <summary>ROUND with half-away-from-zero on Excel's 15-significant-digit representation.</summary>
    public static double RoundHalfAway(double x, double places)
    {
        var p = (int)Math.Clamp(Math.Truncate(places), -1000, 1000);
        var r = DecimalText.ToDouble(DecimalText.RoundToPlaces(DecimalText.Decompose(x, 15), p));
        return r == 0 ? 0 : x < 0 ? -r : r;
    }

    /// <summary>Capitalises the first letter of each run of letters and lowercases the rest.</summary>
    public static string ProperCase(string s)
    {
        var sb = new StringBuilder(s.Length);
        var prevLetter = false;
        foreach (var ch in s)
        {
            var lower = char.ToLowerInvariant(ch);
            var upper = char.ToUpperInvariant(ch);
            var isLetter = lower != upper;
            sb.Append(isLetter ? (prevLetter ? lower : upper) : ch);
            prevLetter = isLetter;
        }

        return sb.ToString();
    }

    /// <summary>Removes leading/trailing spaces and collapses internal runs of spaces to one.</summary>
    public static string ExcelTrim(string s) => Regex.Replace(s, " +", " ").Trim(' ');

    // ---------- argument helpers ----------

    private static CellValue ScalarArg(Expr e, Evaluate evaluate) => evaluate(e).ToScalar();

    private static CellValue NumberArg(Expr e, Evaluate evaluate) => ValueOps.ToNumber(ScalarArg(e, evaluate));

    private static CellValue TextArg(Expr e, Evaluate evaluate) => ValueOps.ToText(ScalarArg(e, evaluate));

    /// <summary>
    /// Numbers for SUM/AVERAGE/MAX/MIN/PRODUCT: inside references only real numbers count (text,
    /// booleans and empty cells are ignored); direct scalar arguments are coerced. First error wins.
    /// </summary>
    private static CellValue CollectNumbers(IReadOnlyList<Expr> args, Evaluate evaluate, List<double> output)
    {
        foreach (var a in args)
        {
            var r = evaluate(a);
            if (r.Range is { } range)
            {
                foreach (var v in range.Values)
                {
                    if (v.IsError)
                    {
                        return v;
                    }

                    if (v.IsNumber)
                    {
                        output.Add(v.Number);
                    }
                }
            }
            else
            {
                var n = ValueOps.ToNumber(r.Scalar);
                if (n.IsError)
                {
                    return n;
                }

                output.Add(n.Number);
            }
        }

        return CellValue.Empty;
    }

    /// <summary>Logical values for AND/OR: references contribute booleans and numbers only; scalars are coerced.</summary>
    private static CellValue CollectBooleans(IReadOnlyList<Expr> args, Evaluate evaluate, List<bool> output)
    {
        foreach (var a in args)
        {
            var r = evaluate(a);
            if (r.Range is { } range)
            {
                foreach (var v in range.Values)
                {
                    if (v.IsError)
                    {
                        return v;
                    }

                    if (v.IsBoolean)
                    {
                        output.Add(v.Boolean);
                    }
                    else if (v.IsNumber)
                    {
                        output.Add(v.Number != 0);
                    }
                }
            }
            else
            {
                var b = ValueOps.ToBoolean(r.Scalar);
                if (b.IsError)
                {
                    return b;
                }

                output.Add(b.Boolean);
            }
        }

        return CellValue.Empty;
    }

    private static double Sum(List<double> nums)
    {
        var total = 0.0;
        foreach (var n in nums)
        {
            total += n;
        }

        return total;
    }

    private static FunctionImpl Aggregate(Func<List<double>, CellValue> reduce) => (args, evaluate) =>
    {
        var nums = new List<double>();
        var error = CollectNumbers(args, evaluate, nums);
        return error.IsError ? error : reduce(nums);
    };

    private static FunctionImpl UnaryNumeric(Func<double, CellValue> fn) => (args, evaluate) =>
    {
        var x = NumberArg(args[0], evaluate);
        if (x.IsError)
        {
            return x;
        }

        var r = fn(x.Number);
        return r.IsError ? r : ValueOps.NumberResult(r.Number);
    };

    private static FunctionImpl UnaryText(Func<string, CellValue> fn) => (args, evaluate) =>
    {
        var s = TextArg(args[0], evaluate);
        return s.IsError ? s : fn(s.Text);
    };

    private static FunctionImpl Logical(Func<List<bool>, bool> combine) => (args, evaluate) =>
    {
        var values = new List<bool>();
        var error = CollectBooleans(args, evaluate, values);
        if (error.IsError)
        {
            return error;
        }

        return values.Count == 0 ? ValueOps.ValueError : combine(values);
    };

    // ---------- individual functions ----------

    private static EvalResult If(IReadOnlyList<Expr> args, Evaluate evaluate)
    {
        var cond = ScalarArg(args[0], evaluate);
        if (cond.IsError)
        {
            return cond;
        }

        var b = ValueOps.ToBoolean(cond);
        if (b.IsError)
        {
            return b;
        }

        if (b.Boolean)
        {
            return evaluate(args[1]);
        }

        return args.Count > 2 ? evaluate(args[2]) : CellValue.FromBoolean(false);
    }

    private static EvalResult Count(IReadOnlyList<Expr> args, Evaluate evaluate)
    {
        var n = 0;
        foreach (var a in args)
        {
            var r = evaluate(a);
            if (r.Range is { } range)
            {
                n += range.Values.Count(v => v.IsNumber);
            }
            else if (r.Scalar.IsNumber || r.Scalar.IsBoolean || (r.Scalar.IsText && NumericText.Parse(r.Scalar.Text) is not null))
            {
                n++;
            }
        }

        return CellValue.FromNumber(n);
    }

    private static EvalResult CountA(IReadOnlyList<Expr> args, Evaluate evaluate)
    {
        var n = 0;
        foreach (var a in args)
        {
            var r = evaluate(a);
            if (r.Range is { } range)
            {
                n += range.Values.Count;
            }
            else if (!r.Scalar.IsEmpty)
            {
                n++;
            }
        }

        return CellValue.FromNumber(n);
    }

    private static EvalResult Round(IReadOnlyList<Expr> args, Evaluate evaluate)
    {
        var x = NumberArg(args[0], evaluate);
        if (x.IsError)
        {
            return x;
        }

        var places = NumberArg(args[1], evaluate);
        return places.IsError ? places : ValueOps.NumberResult(RoundHalfAway(x.Number, places.Number));
    }

    private static EvalResult Mod(IReadOnlyList<Expr> args, Evaluate evaluate)
    {
        var a = NumberArg(args[0], evaluate);
        if (a.IsError)
        {
            return a;
        }

        var b = NumberArg(args[1], evaluate);
        if (b.IsError)
        {
            return b;
        }

        return b.Number == 0 ? Div0 : ValueOps.NumberResult(a.Number - (b.Number * Math.Floor(a.Number / b.Number)));
    }

    private static EvalResult Not(IReadOnlyList<Expr> args, Evaluate evaluate)
    {
        var v = ScalarArg(args[0], evaluate);
        if (v.IsError)
        {
            return v;
        }

        var b = ValueOps.ToBoolean(v);
        return b.IsError ? b : CellValue.FromBoolean(!b.Boolean);
    }

    private static EvalResult Concatenate(IReadOnlyList<Expr> args, Evaluate evaluate)
    {
        var sb = new StringBuilder();
        foreach (var a in args)
        {
            var s = TextArg(a, evaluate);
            if (s.IsError)
            {
                return s;
            }

            sb.Append(s.Text);
        }

        return CellValue.FromText(sb.ToString());
    }
}
