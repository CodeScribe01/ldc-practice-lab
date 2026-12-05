using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;

namespace LdcApp.Core.Formula;

internal enum TokenType
{
    Number,
    String,
    Bool,
    Error,
    Ref,
    Func, // identifier immediately followed by "("
    Name,
    Op,
    LParen,
    RParen,
    Comma,
    Colon,
    Eof,
}

/// <summary>A lexical token. <see cref="Text"/> holds the string value, operator, name or error code.</summary>
internal readonly record struct Token(TokenType Type, int Pos, double Number = 0, string Text = "", bool Bool = false, CellAddress Address = default);

/// <summary>Splits formula text into tokens.</summary>
internal static class Lexer
{
    private static readonly Regex NumberPattern = new(@"\G(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?", RegexOptions.CultureInvariant);
    private static readonly Regex WordPattern = new(@"\G[A-Za-z_\\$][A-Za-z0-9_.$]*", RegexOptions.CultureInvariant);
    private static readonly Regex NamePattern = new(@"^[A-Za-z_\\][A-Za-z0-9_.]*\z", RegexOptions.CultureInvariant);
    private static readonly string[] TwoCharOps = ["<=", ">=", "<>"];
    private const string OneCharOps = "+-*/^&%=<>";

    private static bool IsWhitespace(char ch) => ch is ' ' or '\t' or '\r' or '\n';

    /// <summary>Tokenizes <paramref name="src"/> from offset <paramref name="start"/>; positions are offsets into src.</summary>
    public static List<Token> Tokenize(string src, int start = 0)
    {
        var tokens = new List<Token>();
        var i = start;
        while (i < src.Length)
        {
            var ch = src[i];
            if (IsWhitespace(ch))
            {
                i++;
                continue;
            }

            var pos = i;
            if (ch == '"')
            {
                tokens.Add(new Token(TokenType.String, pos, Text: ReadString(src, ref i)));
                continue;
            }

            var num = NumberPattern.Match(src, i);
            if (num.Success)
            {
                var value = double.Parse(num.Value, NumberStyles.Float, CultureInfo.InvariantCulture);
                if (!double.IsFinite(value))
                {
                    throw new FormulaParseException("Number is too large", pos);
                }

                tokens.Add(new Token(TokenType.Number, pos, Number: value));
                i += num.Length;
                continue;
            }

            if (ch == '#')
            {
                var code = ErrorCodes.Literals.FirstOrDefault(c => string.Compare(src, i, c, 0, c.Length, StringComparison.OrdinalIgnoreCase) == 0 && i + c.Length <= src.Length)
                    ?? throw new FormulaParseException("Unknown error literal", pos);
                tokens.Add(new Token(TokenType.Error, pos, Text: code));
                i += code.Length;
                continue;
            }

            var word = WordPattern.Match(src, i);
            if (word.Success)
            {
                i += word.Length;
                tokens.Add(ClassifyWord(word.Value, i < src.Length && src[i] == '(', pos));
                continue;
            }

            if (i + 1 < src.Length && TwoCharOps.Contains(src.Substring(i, 2)))
            {
                tokens.Add(new Token(TokenType.Op, pos, Text: src.Substring(i, 2)));
                i += 2;
                continue;
            }

            if (OneCharOps.Contains(ch, StringComparison.Ordinal))
            {
                tokens.Add(new Token(TokenType.Op, pos, Text: ch.ToString()));
                i++;
                continue;
            }

            var type = ch switch
            {
                '(' => TokenType.LParen,
                ')' => TokenType.RParen,
                ',' => TokenType.Comma,
                ':' => TokenType.Colon,
                _ => throw new FormulaParseException($"Unexpected character '{ch}'", pos),
            };
            tokens.Add(new Token(type, pos));
            i++;
        }

        tokens.Add(new Token(TokenType.Eof, src.Length));
        return tokens;
    }

    private static string ReadString(string src, ref int i)
    {
        var start = i;
        var sb = new StringBuilder();
        i++;
        while (true)
        {
            if (i >= src.Length)
            {
                throw new FormulaParseException("Unterminated string literal", start);
            }

            if (src[i] == '"')
            {
                if (i + 1 < src.Length && src[i + 1] == '"')
                {
                    sb.Append('"');
                    i += 2;
                    continue;
                }

                i++;
                return sb.ToString();
            }

            sb.Append(src[i++]);
        }
    }

    private static Token ClassifyWord(string text, bool followedByParen, int pos)
    {
        if (followedByParen)
        {
            return NamePattern.IsMatch(text)
                ? new Token(TokenType.Func, pos, Text: text.ToUpperInvariant())
                : throw new FormulaParseException($"Invalid function name '{text}'", pos);
        }

        if (CellAddress.TryParse(text, out var address))
        {
            return new Token(TokenType.Ref, pos, Address: address);
        }

        var upper = text.ToUpperInvariant();
        if (upper is "TRUE" or "FALSE")
        {
            return new Token(TokenType.Bool, pos, Bool: upper == "TRUE");
        }

        return NamePattern.IsMatch(text)
            ? new Token(TokenType.Name, pos, Text: upper)
            : throw new FormulaParseException($"Invalid reference '{text}'", pos);
    }
}
