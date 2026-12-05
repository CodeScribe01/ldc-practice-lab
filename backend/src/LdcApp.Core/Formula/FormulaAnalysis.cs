namespace LdcApp.Core.Formula;

/// <summary>Static inspection of formulas (for grading: which functions / ranges a formula uses).</summary>
public static class FormulaAnalysis
{
    /// <summary>Uppercase names of all functions used (nested included), unique, in order of appearance.</summary>
    public static IReadOnlyList<string> FunctionsUsed(string formula)
    {
        var names = new List<string>();
        FormulaParser.Parse(formula).Walk(node =>
        {
            if (node is FuncExpr f && !names.Contains(f.Name))
            {
                names.Add(f.Name);
            }
        });
        return names;
    }

    /// <summary>
    /// Referenced cells and ranges as normalised A1 text without $ markers ("D2", "B2:E2"),
    /// unique, in order of appearance.
    /// </summary>
    public static IReadOnlyList<string> ReferencedRanges(string formula)
    {
        var refs = new List<string>();
        void Add(string text)
        {
            if (!refs.Contains(text))
            {
                refs.Add(text);
            }
        }

        FormulaParser.Parse(formula).Walk(node =>
        {
            switch (node)
            {
                case RefExpr r:
                    Add(r.Address.ToRelativeString());
                    break;
                case RangeExpr range:
                    Add($"{range.Start.ToRelativeString()}:{range.End.ToRelativeString()}");
                    break;
            }
        });
        return refs;
    }
}
