using System.Globalization;
using System.Text.Json.Nodes;
using LdcApp.Core.Formula;

namespace LdcApp.Core.Efficiency.Excel;

/// <summary>
/// Workbook state of the Excel simulator, stored as
/// <c>{ "sheets": [ { "name", "cells": { "A1": { "v", "f", "s": {style} } }, "colWidths", "rowHeights", "showGridlines", "zoom", "page" } ] }</c>.
/// Page margins are in inches (as in Excel's Page Setup); column widths in characters; row heights in points.
/// </summary>
public sealed class WorkbookModel
{
    public List<SheetModel> Sheets { get; init; } = [];

    public static WorkbookModel Parse(string json) => Parse(JsonNode.Parse(json) ?? throw new FormatException("Empty workbook JSON."));

    public static WorkbookModel Parse(JsonNode root)
    {
        var wb = new WorkbookModel();
        foreach (var s in root["sheets"] as JsonArray ?? [])
        {
            if (s is not JsonObject sheet)
            {
                continue;
            }
            var page = sheet["page"] as JsonObject ?? [];
            var margins = page["margins"] as JsonObject ?? [];
            var header = page["header"] as JsonObject ?? [];
            var footer = page["footer"] as JsonObject ?? [];
            var model = new SheetModel
            {
                Name = Str(sheet, "name") ?? $"Sheet{wb.Sheets.Count + 1}",
                ShowGridlines = sheet["showGridlines"] is JsonValue g && g.TryGetValue<bool>(out bool gb) ? gb : true,
                Zoom = Num(sheet, "zoom") ?? 100,
                Orientation = Str(page, "orientation") ?? "portrait",
                PaperSize = Str(page, "size") ?? "A4",
                MarginTop = Num(margins, "top") ?? 0.75,
                MarginBottom = Num(margins, "bottom") ?? 0.75,
                MarginLeft = Num(margins, "left") ?? 0.7,
                MarginRight = Num(margins, "right") ?? 0.7,
                MarginHeader = Num(margins, "header") ?? 0.3,
                MarginFooter = Num(margins, "footer") ?? 0.3,
                Header = [Str(header, "left") ?? "", Str(header, "center") ?? "", Str(header, "right") ?? ""],
                Footer = [Str(footer, "left") ?? "", Str(footer, "center") ?? "", Str(footer, "right") ?? ""],
            };
            foreach (var (key, value) in sheet["colWidths"] as JsonObject ?? [])
            {
                if (value is JsonValue v && v.TryGetValue<double>(out double w))
                {
                    model.ColWidths[key.ToUpperInvariant()] = w;
                }
            }
            foreach (var (key, value) in sheet["rowHeights"] as JsonObject ?? [])
            {
                if (value is JsonValue v && v.TryGetValue<double>(out double h) && int.TryParse(key, out int row))
                {
                    model.RowHeights[row] = h;
                }
            }
            foreach (var (key, value) in sheet["cells"] as JsonObject ?? [])
            {
                if (value is not JsonObject cell || !CellAddress.TryParse(key, out var addr))
                {
                    continue;
                }
                string a = addr.ToRelativeString();
                var c = new CellModel { Address = a, Style = ParseStyle(cell["s"] as JsonObject) };
                if (Str(cell, "f") is { Length: > 1 } f)
                {
                    c.Formula = f.StartsWith('=') ? f : "=" + f;
                }
                else if (cell["v"] is JsonValue jv)
                {
                    if (jv.TryGetValue<double>(out double d))
                    {
                        c.Value = CellValue.FromNumber(d);
                    }
                    else if (jv.TryGetValue<bool>(out bool b))
                    {
                        c.Value = CellValue.FromBoolean(b);
                    }
                    else if (jv.TryGetValue<string>(out string? text) && text.Length > 0)
                    {
                        c.Value = CellValue.FromText(text);
                    }
                }
                model.Cells[a] = c;
            }
            wb.Sheets.Add(model);
        }
        if (wb.Sheets.Count == 0)
        {
            wb.Sheets.Add(new SheetModel());
        }
        return wb;
    }

    private static CellStyle ParseStyle(JsonObject? s)
    {
        if (s is null)
        {
            return new CellStyle();
        }
        var borders = s["borders"] as JsonObject ?? [];
        return new CellStyle
        {
            Bold = Bool(s, "bold"),
            Italic = Bool(s, "italic"),
            Underline = Str(s, "underline") ?? "none",
            Strike = Bool(s, "strike"),
            FontSize = Num(s, "fontSize") ?? 11,
            FontColor = Str(s, "fontColor"),
            FontFamily = Str(s, "fontFamily") ?? "Calibri",
            Fill = Str(s, "fill"),
            Subscript = Bool(s, "sub"),
            Superscript = Bool(s, "sup"),
            HAlign = Str(s, "hAlign") ?? "general",
            VAlign = Str(s, "vAlign") ?? "bottom",
            Indent = Num(s, "indent") ?? 0,
            NumFmt = Str(s, "numFmt") ?? "General",
            Wrap = Bool(s, "wrap"),
            BorderTop = Str(borders, "top"),
            BorderBottom = Str(borders, "bottom"),
            BorderLeft = Str(borders, "left"),
            BorderRight = Str(borders, "right"),
        };
    }

    private static string? Str(JsonObject o, string k) => o.TryGetPropertyValue(k, out var v) && v is JsonValue jv && jv.TryGetValue<string>(out var s) ? s : null;

    private static double? Num(JsonObject o, string k) => o.TryGetPropertyValue(k, out var v) && v is JsonValue jv && jv.TryGetValue<double>(out double d) ? d : null;

    private static bool Bool(JsonObject o, string k) => o.TryGetPropertyValue(k, out var v) && v is JsonValue jv && jv.TryGetValue<bool>(out bool b) && b;
}

public sealed class SheetModel
{
    public string Name { get; set; } = "Sheet1";
    public Dictionary<string, CellModel> Cells { get; } = new(StringComparer.OrdinalIgnoreCase);
    public Dictionary<string, double> ColWidths { get; } = new(StringComparer.OrdinalIgnoreCase);
    public Dictionary<int, double> RowHeights { get; } = [];
    public bool ShowGridlines { get; set; } = true;
    public double Zoom { get; set; } = 100;
    public string Orientation { get; set; } = "portrait";
    public string PaperSize { get; set; } = "A4";
    public double MarginTop { get; set; } = 0.75;
    public double MarginBottom { get; set; } = 0.75;
    public double MarginLeft { get; set; } = 0.7;
    public double MarginRight { get; set; } = 0.7;
    public double MarginHeader { get; set; } = 0.3;
    public double MarginFooter { get; set; } = 0.3;
    public string[] Header { get; set; } = ["", "", ""];
    public string[] Footer { get; set; } = ["", "", ""];

    public const double DefaultColWidth = 8.43;
    public const double DefaultRowHeight = 15;

    public CellModel Cell(string address) =>
        Cells.TryGetValue(address, out var c) ? c : new CellModel { Address = address };

    public double ColWidth(string col) => ColWidths.TryGetValue(col, out double w) ? w : DefaultColWidth;

    public double RowHeight(int row) => RowHeights.TryGetValue(row, out double h) ? h : DefaultRowHeight;

    /// <summary>Bounding box (0-based inclusive) of cells that have content, or null for an empty sheet.</summary>
    public (int MinCol, int MinRow, int MaxCol, int MaxRow)? UsedRange()
    {
        var used = Cells.Values.Where(c => c.HasContent).Select(c => CellAddress.Parse(c.Address)).ToList();
        if (used.Count == 0)
        {
            return null;
        }
        return (used.Min(a => a.Col), used.Min(a => a.Row), used.Max(a => a.Col), used.Max(a => a.Row));
    }

    public Dictionary<string, CellValue> Evaluate()
    {
        var inputs = new Dictionary<string, CellInput>(StringComparer.OrdinalIgnoreCase);
        foreach (var c in Cells.Values.Where(c => c.HasContent))
        {
            inputs[c.Address] = c.Formula is not null ? CellInput.Formula(c.Formula) : CellInput.Value(c.Value);
        }
        return new Dictionary<string, CellValue>(FormulaEngine.EvaluateSheet(inputs), StringComparer.OrdinalIgnoreCase);
    }

    public string? PageNumberLocation()
    {
        string[] names = ["left", "center", "right"];
        for (int i = 0; i < 3; i++)
        {
            if (Header[i].Contains("&[Page]", StringComparison.OrdinalIgnoreCase))
            {
                return "header-" + names[i];
            }
        }
        for (int i = 0; i < 3; i++)
        {
            if (Footer[i].Contains("&[Page]", StringComparison.OrdinalIgnoreCase))
            {
                return "footer-" + names[i];
            }
        }
        return null;
    }
}

public sealed class CellModel
{
    public string Address { get; init; } = "";
    public CellValue Value { get; set; }
    public string? Formula { get; set; }
    public CellStyle Style { get; set; } = new();

    public bool HasContent => Formula is not null || !Value.IsEmpty;

    /// <summary>Canonical content for integrity comparison.</summary>
    public string ContentKey => Formula is not null
        ? "F:" + Formula.Replace(" ", "", StringComparison.Ordinal).ToUpperInvariant()
        : Value.Kind switch
        {
            CellValueKind.Empty => "",
            CellValueKind.Number => "N:" + Value.Number.ToString("R", CultureInfo.InvariantCulture),
            CellValueKind.Text => "T:" + Value.Text,
            CellValueKind.Boolean => "B:" + Value.Boolean,
            _ => "E:" + Value.ErrorCode,
        };
}

public sealed record CellStyle
{
    public bool Bold { get; init; }
    public bool Italic { get; init; }
    public string Underline { get; init; } = "none";
    public bool Strike { get; init; }
    public double FontSize { get; init; } = 11;
    public string? FontColor { get; init; }
    public string FontFamily { get; init; } = "Calibri";
    public string? Fill { get; init; }
    public bool Subscript { get; init; }
    public bool Superscript { get; init; }
    public string HAlign { get; init; } = "general";
    public string VAlign { get; init; } = "bottom";
    public double Indent { get; init; }
    public string NumFmt { get; init; } = "General";
    public bool Wrap { get; init; }
    public string? BorderTop { get; init; }
    public string? BorderBottom { get; init; }
    public string? BorderLeft { get; init; }
    public string? BorderRight { get; init; }

    public static readonly string[] PropNames =
    [
        "bold", "italic", "underline", "strike", "fontSize", "fontColor", "fontFamily", "fill", "sub", "sup",
        "hAlign", "vAlign", "indent", "numFmt", "wrap", "borderTop", "borderBottom", "borderLeft", "borderRight",
    ];

    public object? Get(string prop) => prop switch
    {
        "bold" => Bold,
        "italic" => Italic,
        "underline" => Underline,
        "strike" => Strike,
        "fontSize" => FontSize,
        "fontColor" or "color" => FontColor,
        "fontFamily" => FontFamily,
        "fill" => Fill,
        "sub" or "subscript" => Subscript,
        "sup" or "superscript" => Superscript,
        "hAlign" => HAlign,
        "vAlign" => VAlign,
        "indent" => Indent,
        "numFmt" => NumFmt,
        "wrap" => Wrap,
        "borderTop" => BorderTop,
        "borderBottom" => BorderBottom,
        "borderLeft" => BorderLeft,
        "borderRight" => BorderRight,
        "borders" => BorderTop is not null && BorderBottom is not null && BorderLeft is not null && BorderRight is not null ? BorderTop : null,
        _ => null,
    };
}
