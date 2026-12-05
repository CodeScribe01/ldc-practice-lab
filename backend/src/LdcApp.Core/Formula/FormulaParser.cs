using System.Diagnostics.CodeAnalysis;
using System.Globalization;

namespace LdcApp.Core.Formula;

/// <summary>
/// Precedence-climbing parser with Excel operator precedence. Unary +/-, postfix % and the range
/// operator ":" bind tighter than all binary operators (so =-2^2 is 4); binary operators are
/// left-associative, including ^ (=2^3^2 is 64).
/// </summary>
public sealed class FormulaParser
{
    private static readonly Dictionary<string, int> BinaryPrecedence = new(StringComparer.Ordinal)
    {
        ["="] = 1,
        ["<>"] = 1,
        ["<"] = 1,
        [">"] = 1,
        ["<="] = 1,
        [">="] = 1,
        ["&"] = 2,
        ["+"] = 3,
        ["-"] = 3,
        ["*"] = 4,
        ["/"] = 4,
        ["^"] = 5,
    };

    private readonly List<Token> _tokens;
    private int _index;

    private FormulaParser(List<Token> tokens) => _tokens = tokens;

    /// <summary>Parses a formula (with or without the leading "="). Throws <see cref="FormulaParseException"/>.</summary>
    public static Expr Parse(string src)
    {
        ArgumentNullException.ThrowIfNull(src);
        var start = src.StartsWith('=') ? 1 : 0;
        return new FormulaParser(Lexer.Tokenize(src, start)).ParseFormula();
    }

    /// <summary>Non-throwing variant of <see cref="Parse"/>.</summary>
    public static bool TryParse(string src, [NotNullWhen(true)] out Expr? ast, [NotNullWhen(false)] out FormulaParseException? error)
    {
        try
        {
            ast = Parse(src);
            error = null;
            return true;
        }
        catch (FormulaParseException e)
        {
            ast = null;
            error = e;
            return false;
        }
    }

    private Expr ParseFormula()
    {
        if (Peek().Type == TokenType.Eof)
        {
            throw new FormulaParseException("Empty formula", Peek().Pos);
        }

        var e = ParseBinary(1);
        var t = Peek();
        return t.Type == TokenType.Eof ? e : throw Unexpected(t);
    }

    private Token Peek() => _tokens[_index];

    private Token Next() => _tokens[_index++];

    private static FormulaParseException Unexpected(Token t) =>
        t.Type == TokenType.Eof
            ? new FormulaParseException("Unexpected end of formula", t.Pos)
            : new FormulaParseException($"Unexpected token '{Describe(t)}'", t.Pos);

    /// <summary>Precedence climbing over the binary operators.</summary>
    private Expr ParseBinary(int minPrec)
    {
        var left = ParsePostfix();
        while (true)
        {
            var t = Peek();
            if (t.Type != TokenType.Op || !BinaryPrecedence.TryGetValue(t.Text, out var prec) || prec < minPrec)
            {
                return left;
            }

            Next();
            var right = ParseBinary(prec + 1);
            left = new BinaryExpr(t.Text, left, right);
        }
    }

    /// <summary>unary ('%')*</summary>
    private Expr ParsePostfix()
    {
        var e = ParseUnary();
        while (Peek() is { Type: TokenType.Op, Text: "%" })
        {
            Next();
            e = new PercentExpr(e);
        }

        return e;
    }

    /// <summary>('+' | '-')* range</summary>
    private Expr ParseUnary()
    {
        var t = Peek();
        if (t is { Type: TokenType.Op, Text: "-" or "+" })
        {
            Next();
            return new UnaryExpr(t.Text[0], ParseUnary());
        }

        return ParseRange();
    }

    /// <summary>primary (':' ref)? — the range operator only joins two cell references.</summary>
    private Expr ParseRange()
    {
        var first = ParsePrimary();
        if (Peek().Type != TokenType.Colon)
        {
            return first;
        }

        var colon = Next();
        if (first is not RefExpr startRef)
        {
            throw new FormulaParseException("Range operator ':' requires cell references", colon.Pos);
        }

        var t = Next();
        if (t.Type != TokenType.Ref)
        {
            throw Unexpected(t);
        }

        var range = RangeAddress.Normalize(startRef.Address, t.Address);
        return new RangeExpr(range.Start, range.End);
    }

    private Expr ParsePrimary()
    {
        var t = Next();
        switch (t.Type)
        {
            case TokenType.Number:
                return new NumberExpr(t.Number);
            case TokenType.String:
                return new TextExpr(t.Text);
            case TokenType.Bool:
                return new BoolExpr(t.Bool);
            case TokenType.Error:
                return new ErrorExpr(t.Text);
            case TokenType.Ref:
                return new RefExpr(t.Address);
            case TokenType.Name:
                return new NameExpr(t.Text);
            case TokenType.Func:
                return ParseCall(t.Text, t.Pos);
            case TokenType.LParen:
                var inner = ParseBinary(1);
                var close = Next();
                if (close.Type != TokenType.RParen)
                {
                    throw close.Type == TokenType.Eof ? new FormulaParseException("Missing ')'", close.Pos) : Unexpected(close);
                }

                return new ParenExpr(inner);
            default:
                throw Unexpected(t);
        }
    }

    private FuncExpr ParseCall(string name, int pos)
    {
        Next(); // "(" — guaranteed by the lexer for Func tokens
        var args = new List<Expr>();
        if (Peek().Type == TokenType.RParen)
        {
            Next();
        }
        else
        {
            while (true)
            {
                args.Add(ParseBinary(1));
                var t = Next();
                if (t.Type == TokenType.RParen)
                {
                    break;
                }

                if (t.Type != TokenType.Comma)
                {
                    throw t.Type == TokenType.Eof ? new FormulaParseException("Missing ')'", t.Pos) : Unexpected(t);
                }
            }
        }

        if (FormulaFunctions.TryGetArity(name, out var min, out var max) && (args.Count < min || args.Count > max))
        {
            throw new FormulaParseException($"Wrong number of arguments for {name}", pos);
        }

        return new FuncExpr(name, args);
    }

    private static string Describe(Token t) => t.Type switch
    {
        TokenType.Number => t.Number.ToString(CultureInfo.InvariantCulture),
        TokenType.String => $"\"{t.Text}\"",
        TokenType.Bool => t.Bool ? "TRUE" : "FALSE",
        TokenType.Ref => "reference",
        TokenType.LParen => "(",
        TokenType.RParen => ")",
        TokenType.Comma => ",",
        TokenType.Colon => ":",
        TokenType.Eof => "end of formula",
        _ => t.Text,
    };
}
