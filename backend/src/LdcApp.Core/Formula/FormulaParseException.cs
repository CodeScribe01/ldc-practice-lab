namespace LdcApp.Core.Formula;

/// <summary>Thrown when formula text cannot be parsed. <see cref="Position"/> is a 0-based offset into the source text.</summary>
public sealed class FormulaParseException : Exception
{
    public FormulaParseException(string message, int position)
        : base(message)
    {
        Position = position;
    }

    public int Position { get; }
}
