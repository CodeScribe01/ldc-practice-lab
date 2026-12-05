namespace LdcApp.Core.Formula;

/// <summary>Evaluates a whole sheet in dependency order, detecting circular references.</summary>
public static class SheetEvaluator
{
    private static readonly CellValue CircError = CellValue.FromError(ErrorCodes.Circ);
    private static readonly CellValue NameError = CellValue.FromError(ErrorCodes.Name);

    /// <summary>
    /// Evaluates every cell. Keys are A1 addresses (any case, $ allowed; invalid keys throw
    /// <see cref="FormatException"/>); the result is keyed by normalised addresses ("A1") and contains
    /// every input cell. Every cell on a reference cycle gets #CIRC!; a formula that fails to parse yields #NAME?.
    /// </summary>
    public static IReadOnlyDictionary<string, CellValue> Evaluate(IEnumerable<KeyValuePair<string, CellInput>> cells)
    {
        ArgumentNullException.ThrowIfNull(cells);
        var values = new Dictionary<long, CellValue>();
        var formulas = new Dictionary<long, Expr?>(); // null AST = formula failed to parse
        var addresses = new Dictionary<long, string>();

        foreach (var (address, input) in cells)
        {
            var a = CellAddress.Parse(address);
            var key = Address.CellKey(a.Col, a.Row);
            addresses[key] = a.ToRelativeString();
            values.Remove(key);
            formulas.Remove(key);
            if (!string.IsNullOrEmpty(input?.F))
            {
                formulas[key] = FormulaParser.TryParse(input.F, out var ast, out _) ? ast : null;
            }
            else if (input is not null && !input.V.IsEmpty)
            {
                values[key] = input.V;
            }
        }

        var sortedKeys = values.Keys.Concat(formulas.Keys).Distinct().Order().ToArray();
        var context = new SheetContext(values, sortedKeys);

        foreach (var component in EvaluationOrder(formulas, sortedKeys))
        {
            if (component.Cyclic)
            {
                foreach (var key in component.Keys)
                {
                    values[key] = CircError;
                }

                continue;
            }

            var cellKey = component.Keys[0];
            var ast = formulas[cellKey];
            values[cellKey] = ast is null ? NameError : Evaluator.EvaluateFormula(ast, context);
        }

        var result = new Dictionary<string, CellValue>(addresses.Count);
        foreach (var (key, address) in addresses)
        {
            result[address] = values.TryGetValue(key, out var v) ? v : CellValue.Empty;
        }

        return result;
    }

    private static bool InRect(long key, int c1, int r1, int c2, int r2)
    {
        var (col, row) = Address.FromKey(key);
        return row >= r1 && row <= r2 && col >= c1 && col <= c2;
    }

    private static long Area(int c1, int r1, int c2, int r2) => (long)(c2 - c1 + 1) * (r2 - r1 + 1);

    private sealed class SheetContext(Dictionary<long, CellValue> values, long[] sortedKeys) : IEvalContext
    {
        public CellValue Cell(int col, int row) =>
            values.TryGetValue(Address.CellKey(col, row), out var v) ? v : CellValue.Empty;

        public IReadOnlyList<CellValue> Range(int c1, int r1, int c2, int r2)
        {
            var output = new List<CellValue>();
            void Push(long key)
            {
                if (values.TryGetValue(key, out var v) && !v.IsEmpty)
                {
                    output.Add(v);
                }
            }

            if (Area(c1, r1, c2, r2) <= sortedKeys.Length)
            {
                for (var r = r1; r <= r2; r++)
                {
                    for (var c = c1; c <= c2; c++)
                    {
                        Push(Address.CellKey(c, r));
                    }
                }
            }
            else
            {
                foreach (var key in sortedKeys)
                {
                    if (InRect(key, c1, r1, c2, r2))
                    {
                        Push(key);
                    }
                }
            }

            return output;
        }
    }

    /// <summary>Formula cells referenced by <paramref name="ast"/> (only formula cells matter for ordering).</summary>
    private static List<long> FormulaDependencies(Expr? ast, Dictionary<long, Expr?> formulas, long[] formulaKeys)
    {
        var deps = new HashSet<long>();
        ast?.Walk(node =>
        {
            switch (node)
            {
                case RefExpr r:
                {
                    var key = Address.CellKey(r.Address.Col, r.Address.Row);
                    if (formulas.ContainsKey(key))
                    {
                        deps.Add(key);
                    }

                    break;
                }

                case RangeExpr range:
                {
                    var (s, e) = (range.Start, range.End);
                    if (Area(s.Col, s.Row, e.Col, e.Row) <= formulaKeys.Length)
                    {
                        for (var row = s.Row; row <= e.Row; row++)
                        {
                            for (var col = s.Col; col <= e.Col; col++)
                            {
                                var key = Address.CellKey(col, row);
                                if (formulas.ContainsKey(key))
                                {
                                    deps.Add(key);
                                }
                            }
                        }
                    }
                    else
                    {
                        deps.UnionWith(formulaKeys.Where(k => InRect(k, s.Col, s.Row, e.Col, e.Row)));
                    }

                    break;
                }
            }
        });
        return [.. deps];
    }

    private sealed record Component(List<long> Keys, bool Cyclic);

    /// <summary>
    /// Strongly connected components of the formula dependency graph (iterative Tarjan), emitted
    /// dependencies-first. A component is cyclic if it has several cells or a self-reference.
    /// </summary>
    private static List<Component> EvaluationOrder(Dictionary<long, Expr?> formulas, long[] sortedKeys)
    {
        var formulaKeys = sortedKeys.Where(formulas.ContainsKey).ToArray();
        var indexOf = new Dictionary<long, int>(formulaKeys.Length);
        for (var i = 0; i < formulaKeys.Length; i++)
        {
            indexOf[formulaKeys[i]] = i;
        }

        var edges = formulaKeys
            .Select(k => FormulaDependencies(formulas[k], formulas, formulaKeys).Select(d => indexOf[d]).ToArray())
            .ToArray();

        var n = formulaKeys.Length;
        var index = Enumerable.Repeat(-1, n).ToArray();
        var low = new int[n];
        var onStack = new bool[n];
        var stack = new Stack<int>();
        var components = new List<Component>();
        var counter = 0;

        for (var root = 0; root < n; root++)
        {
            if (index[root] != -1)
            {
                continue;
            }

            var callStack = new Stack<(int Node, int Edge)>();
            callStack.Push((root, 0));
            index[root] = low[root] = counter++;
            stack.Push(root);
            onStack[root] = true;

            while (callStack.Count > 0)
            {
                var (v, edge) = callStack.Pop();
                if (edge < edges[v].Length)
                {
                    callStack.Push((v, edge + 1));
                    var w = edges[v][edge];
                    if (index[w] == -1)
                    {
                        index[w] = low[w] = counter++;
                        stack.Push(w);
                        onStack[w] = true;
                        callStack.Push((w, 0));
                    }
                    else if (onStack[w])
                    {
                        low[v] = Math.Min(low[v], index[w]);
                    }

                    continue;
                }

                if (callStack.Count > 0)
                {
                    var parent = callStack.Peek().Node;
                    low[parent] = Math.Min(low[parent], low[v]);
                }

                if (low[v] == index[v])
                {
                    var members = new List<long>();
                    int w;
                    do
                    {
                        w = stack.Pop();
                        onStack[w] = false;
                        members.Add(formulaKeys[w]);
                    }
                    while (w != v);

                    var cyclic = members.Count > 1 || edges[v].Contains(v);
                    components.Add(new Component(members, cyclic));
                }
            }
        }

        return components;
    }
}
