namespace LdcApp.Core.Formula;

/// <summary>Formula AST node. Nodes are immutable records with structural equality.</summary>
public abstract record Expr
{
    /// <summary>Direct children of this node.</summary>
    public virtual IReadOnlyList<Expr> Children => [];

    /// <summary>Pre-order traversal.</summary>
    public void Walk(Action<Expr> visit)
    {
        visit(this);
        foreach (var child in Children)
        {
            child.Walk(visit);
        }
    }
}

public sealed record NumberExpr(double Value) : Expr;

public sealed record TextExpr(string Value) : Expr;

public sealed record BoolExpr(bool Value) : Expr;

/// <summary>Error literal such as #REF! (also produced when a shifted reference goes out of bounds).</summary>
public sealed record ErrorExpr(string Code) : Expr;

public sealed record RefExpr(CellAddress Address) : Expr;

/// <summary>A rectangular range; corners are normalised to top-left / bottom-right.</summary>
public sealed record RangeExpr(CellAddress Start, CellAddress End) : Expr
{
    public RangeAddress Range => new(Start, End);
}

/// <summary>Unary '+' or '-'.</summary>
public sealed record UnaryExpr(char Op, Expr Operand) : Expr
{
    public override IReadOnlyList<Expr> Children => [Operand];
}

/// <summary>Postfix percent (x / 100).</summary>
public sealed record PercentExpr(Expr Operand) : Expr
{
    public override IReadOnlyList<Expr> Children => [Operand];
}

/// <summary>Binary operator: + - * / ^ &amp; = &lt;&gt; &lt; &gt; &lt;= &gt;=.</summary>
public sealed record BinaryExpr(string Op, Expr Left, Expr Right) : Expr
{
    public override IReadOnlyList<Expr> Children => [Left, Right];
}

/// <summary>Explicit parentheses (kept so formulas print back faithfully).</summary>
public sealed record ParenExpr(Expr Inner) : Expr
{
    public override IReadOnlyList<Expr> Children => [Inner];
}

/// <summary>Function call; <see cref="Name"/> is uppercase.</summary>
public sealed record FuncExpr(string Name, IReadOnlyList<Expr> Args) : Expr
{
    public override IReadOnlyList<Expr> Children => Args;

    public bool Equals(FuncExpr? other) =>
        other is not null && Name == other.Name && Args.SequenceEqual(other.Args);

    public override int GetHashCode() => HashCode.Combine(Name, Args.Count);
}

/// <summary>A bare identifier (defined names are not supported, so it evaluates to #NAME?).</summary>
public sealed record NameExpr(string Name) : Expr;
