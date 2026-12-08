using System.Globalization;
using System.Text.Json;
using System.Text.Json.Nodes;
using LdcApp.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace LdcApp.Api.Services;

/// <summary>All analytics are computed from the candidate's saved attempts. Nothing is estimated or invented.</summary>
public sealed class AnalyticsService(AppDbContext db, ExamConfigService examConfig)
{
    private sealed record TypingRow(Guid Id, string Language, string Mode, DateTime At, double Marks, double Max, double Qualifying, bool Qualified,
        double NetWpm, double GrossWpm, double Accuracy, int Correct, int Typed, int PassageWords, double ActiveSeconds, string OperationsJson, string ErrorCountsJson, string PassageTitle, bool FullLength);

    private sealed record EffRow(Guid Id, string Application, string Mode, DateTime At, double Marks, double Max, double Qualifying, bool Qualified, double ActiveSeconds, string PaperTitle, List<TaskResult> Tasks);

    private async Task<List<TypingRow>> TypingRowsAsync(Guid userId, string? language, CancellationToken ct)
    {
        var q = db.TypingAttempts.AsNoTracking().Include(a => a.Result).Include(a => a.TypingPassage)
            .Where(a => a.UserId == userId && a.Result != null);
        if (language is not null)
        {
            q = q.Where(a => a.Language == language);
        }
        var list = await q.ToListAsync(ct);
        return list.OrderBy(a => a.SubmittedAt ?? a.StartedAt).Select(a => new TypingRow(
            a.Id, a.Language, a.Mode, a.SubmittedAt ?? a.StartedAt, a.Result!.Marks, a.Result.MaxMarks, a.Result.QualifyingMarks, a.Result.Qualified,
            a.Result.NetWpm, a.Result.GrossWpm, a.Result.AccuracyPercent, a.Result.CorrectWords, a.Result.TypedWords, a.Result.PassageWords,
            a.ActiveSeconds, a.Result.OperationsJson, a.Result.ErrorCountsJson, a.TypingPassage?.Title ?? "",
            a.Result.PassageWords >= (a.Language == "hi" ? 360 : 450))).ToList();
    }

    private async Task<List<EffRow>> EffRowsAsync(Guid userId, string? application, CancellationToken ct)
    {
        var q = db.EfficiencyAttempts.AsNoTracking().Include(a => a.TaskResults).Include(a => a.ExamPaper)
            .Where(a => a.UserId == userId && a.Marks != null && a.Mode != "lesson");
        if (application is not null)
        {
            q = q.Where(a => a.Application == application);
        }
        var list = await q.ToListAsync(ct);
        return list.OrderBy(a => a.SubmittedAt ?? a.StartedAt).Select(a => new EffRow(
            a.Id, a.Application, a.Mode, a.SubmittedAt ?? a.StartedAt, a.Marks ?? 0, a.MaxMarks ?? 25, a.QualifyingMarks ?? 9, a.Qualified ?? false,
            a.ActiveSeconds, a.ExamPaper?.Title ?? "", a.TaskResults)).ToList();
    }

    public async Task<object> DashboardAsync(Guid userId, CancellationToken ct = default)
    {
        var user = await db.Users.AsNoTracking().FirstAsync(u => u.Id == userId, ct);
        var typingRows = await TypingRowsAsync(userId, null, ct);
        var effRows = await EffRowsAsync(userId, null, ct);
        var exams = await db.ExamAttempts.AsNoTracking().Where(e => e.UserId == userId).ToListAsync(ct);
        var completedExams = exams.Where(e => e.Status == AttemptStatus.Completed).OrderBy(e => e.CompletedAt).ToList();
        var (_, config) = await examConfig.GetActiveAsync(ct);

        var latestExam = completedExams.LastOrDefault();
        object? latestMock = latestExam is null ? null : new
        {
            latestExam.Id,
            latestExam.CompletedAt,
            latestExam.TotalMarks,
            MaxTotal = config.Papers.Sum(p => p.MaxMarks),
            latestExam.QualifiedAll,
            Papers = JsonSerializer.Deserialize<List<ExamStep>>(latestExam.StepsJson, ExamConfigService.Json)!
                .Select(s => new { s.PaperNumber, s.Marks, s.MaxMarks, s.Qualified }),
        };

        var paperStatus = PaperStatus(config, typingRows, effRows);
        var activity = DailyActivity(typingRows, effRows, 35);

        var resumableTyping = await db.TypingAttempts.AsNoTracking().Include(a => a.TypingPassage)
            .Where(a => a.UserId == userId && a.Status == AttemptStatus.InProgress && a.ExamAttemptId == null)
            .OrderByDescending(a => a.LastSavedAt).Take(5)
            .Select(a => new { a.Id, Kind = "typing", a.Mode, a.Language, Title = a.TypingPassage!.Title, a.LastSavedAt, a.DeadlineAt }).ToListAsync(ct);
        var resumableEff = await db.EfficiencyAttempts.AsNoTracking().Include(a => a.ExamPaper)
            .Where(a => a.UserId == userId && a.Status == AttemptStatus.InProgress && a.ExamAttemptId == null && a.Mode != "lesson")
            .OrderByDescending(a => a.LastSavedAt).Take(5)
            .Select(a => new { a.Id, Kind = a.Application, a.Mode, Language = a.ExamPaper!.Language, Title = a.ExamPaper.Title, a.LastSavedAt, a.DeadlineAt }).ToListAsync(ct);
        var resumableExam = exams.Where(e => e.Status == AttemptStatus.InProgress).OrderByDescending(e => e.StartedAt).Take(1)
            .Select(e => new { e.Id, Kind = "exam", Mode = "exam", Language = "", Title = "Full exam simulation", LastSavedAt = e.StartedAt, DeadlineAt = (DateTime?)null });

        return new
        {
            user.DisplayName,
            TotalPracticeSessions = typingRows.Count + effRows.Count,
            CompletedMocks = completedExams.Count,
            LatestMock = latestMock,
            Papers = paperStatus,
            Typing = new
            {
                Hindi = TypingSummary(typingRows.Where(r => r.Language == "hi").ToList()),
                English = TypingSummary(typingRows.Where(r => r.Language == "en").ToList()),
            },
            Weakest = Weakest(paperStatus),
            Recommendations = Recommendations(config, paperStatus, typingRows, effRows, await SkillNamesAsync(ct)),
            Recent = RecentHistory(typingRows, effRows, completedExams, 8),
            Activity = activity,
            Resume = resumableExam.Cast<object>().Concat(resumableTyping).Concat(resumableEff).ToList(),
            QualifyingStreak = QualifyingStreak(completedExams),
        };
    }

    private async Task<Dictionary<string, string>> SkillNamesAsync(CancellationToken ct) =>
        await db.SkillCategories.AsNoTracking().ToDictionaryAsync(s => s.Code, s => s.Name, ct);

    private sealed record PaperState(int Number, string Title, string? TitleHi, int Attempts, double? LatestMarks, double MaxMarks, double QualifyingMarks, bool? LatestQualified, double? AveragePercent, double? Improvement);

    private static List<PaperState> PaperStatus(ExamCycleConfig config, List<TypingRow> typing, List<EffRow> eff)
    {
        var result = new List<PaperState>();
        foreach (var spec in config.Papers.OrderBy(p => p.Number))
        {
            List<(DateTime At, double Marks, double Max, double Q, bool Qualified)> rows = spec.Kind == "typing"
                ? typing.Where(r => r.Language == spec.Language && r.FullLength && r.Mode is "exam" or "timed")
                    .Select(r => (r.At, r.Marks, r.Max, r.Qualifying, r.Qualified)).ToList()
                : eff.Where(r => r.Application == spec.Application && r.Mode == "exam" && Math.Abs(r.Max - spec.MaxMarks) < 0.001)
                    .Select(r => (r.At, r.Marks, r.Max, r.Qualifying, r.Qualified)).ToList();
            var last = rows.LastOrDefault();
            double? improvement = null;
            if (rows.Count >= 2)
            {
                var recent = rows.TakeLast(Math.Min(5, rows.Count / 2 + 1)).ToList();
                var earlier = rows.Take(rows.Count - recent.Count).TakeLast(5).ToList();
                if (earlier.Count > 0)
                {
                    improvement = Math.Round(recent.Average(r => r.Marks) - earlier.Average(r => r.Marks), 2);
                }
            }
            result.Add(new PaperState(spec.Number, spec.Title, spec.TitleHi, rows.Count,
                rows.Count == 0 ? null : last.Marks, spec.MaxMarks, rows.Count == 0 ? spec.QualifyingMarks : last.Q,
                rows.Count == 0 ? null : last.Qualified,
                rows.Count == 0 ? null : Math.Round(rows.TakeLast(5).Average(r => r.Marks / r.Max * 100), 1),
                improvement));
        }
        return result;
    }

    private static object? Weakest(List<PaperState> papers)
    {
        var notAttempted = papers.FirstOrDefault(p => p.Attempts == 0);
        if (notAttempted is not null)
        {
            return new { notAttempted.Number, notAttempted.Title, Reason = "Not attempted yet under exam conditions." };
        }
        var weakest = papers.OrderBy(p => p.AveragePercent ?? 0).FirstOrDefault();
        return weakest is null ? null : new { weakest.Number, weakest.Title, Reason = $"Lowest recent average ({weakest.AveragePercent}% of maximum marks)." };
    }

    private static object TypingSummary(List<TypingRow> rows)
    {
        if (rows.Count == 0)
        {
            return new { Attempts = 0 };
        }
        var last5 = rows.TakeLast(5).ToList();
        var last = rows[^1];
        return new
        {
            Attempts = rows.Count,
            LatestNetWpm = last.NetWpm,
            LatestAccuracy = last.Accuracy,
            LatestMarks = last.FullLength ? last.Marks : (double?)null,
            AverageNetWpm = Math.Round(last5.Average(r => r.NetWpm), 1),
            AverageAccuracy = Math.Round(last5.Average(r => r.Accuracy), 1),
            BestNetWpm = rows.Max(r => r.NetWpm),
        };
    }

    private static string ErrorName(string errorType) => errorType switch
    {
        "matra" => "matra (vowel sign) errors",
        "spelling" => "spelling errors",
        "case" => "capital/small letter errors",
        "punctuation" => "punctuation errors",
        "spacing" => "spacing errors (words joined or split)",
        "omission" => "skipped words",
        "repeatedKeystroke" => "repeated keystrokes",
        "repeatedWord" => "repeated words",
        _ => errorType,
    };

    private static List<object> Recommendations(ExamCycleConfig config, List<PaperState> papers, List<TypingRow> typing, List<EffRow> eff, IReadOnlyDictionary<string, string> skillNames)
    {
        var recs = new List<object>();
        foreach (var p in papers)
        {
            var spec = config.Paper(p.Number);
            string target = spec.Kind == "typing" ? $"/practice/{spec.Language}" : $"/practice/{spec.Application}";
            if (p.Attempts == 0)
            {
                recs.Add(new { Priority = 1, Title = $"Attempt {spec.Title} under exam conditions", Detail = "No full-length attempt under exam conditions yet, so your qualifying status for this paper is unknown.", Link = target });
            }
            else if (p.LatestQualified == false)
            {
                recs.Add(new
                {
                    Priority = 0,
                    Title = $"{spec.Title}: below the qualifying mark",
                    Detail = $"Latest score {p.LatestMarks:0.##}/{p.MaxMarks} (needs {p.QualifyingMarks}). Every paper must be passed separately.",
                    Link = target,
                });
            }
        }

        foreach (var lang in new[] { "hi", "en" })
        {
            var errors = new Dictionary<string, int>();
            foreach (var row in typing.Where(r => r.Language == lang).TakeLast(5))
            {
                foreach (var (k, v) in JsonSerializer.Deserialize<Dictionary<string, int>>(row.ErrorCountsJson) ?? [])
                {
                    errors[k] = errors.GetValueOrDefault(k) + v;
                }
            }
            var top = errors.Where(e => e.Key is not "extraWord").OrderByDescending(e => e.Value).FirstOrDefault();
            if (top.Value >= 5)
            {
                string drill = (lang, top.Key) switch
                {
                    ("hi", "matra") => "Matra drills in the Hindi learning centre",
                    ("hi", "spelling") => "Half-letter and conjunct drills",
                    (_, "punctuation") => "Punctuation drills",
                    ("en", "case") => "Capital letters (Shift) drills",
                    (_, "spacing") => "Word-spacing accuracy drills",
                    (_, "omission") => "Slow, line-by-line accuracy practice (you skipped words)",
                    _ => "Accuracy-first paragraph practice",
                };
                recs.Add(new
                {
                    Priority = 2,
                    Title = $"{(lang == "hi" ? "Hindi" : "English")} typing: most frequent error is {ErrorName(top.Key)} ({top.Value} in your last 5 attempts)",
                    Detail = drill,
                    Link = $"/learn/typing-{lang}",
                });
            }
        }

        var skillStats = eff.TakeLast(10).SelectMany(r => r.Tasks)
            .GroupBy(t => t.SkillCode)
            .Select(g => new { Skill = g.Key, Attempts = g.Count(), Accuracy = g.Sum(t => t.MarksAwarded) / Math.Max(0.01, g.Sum(t => t.MarksPossible)) })
            .Where(s => s.Attempts >= 2 && s.Accuracy < 0.6)
            .OrderBy(s => s.Accuracy).Take(3);
        foreach (var s in skillStats)
        {
            recs.Add(new
            {
                Priority = 2,
                Title = $"Practise {skillNames.GetValueOrDefault(s.Skill, s.Skill)} ({Math.Round(s.Accuracy * 100)}% of marks earned recently)",
                Detail = "Open the lesson for this operation and complete its exercise.",
                Link = $"/learn/lesson/{s.Skill}",
            });
        }
        if (recs.Count == 0)
        {
            recs.Add(new { Priority = 3, Title = "Take a full exam simulation", Detail = "All four papers in the official order with independent 10-minute timers.", Link = "/exam" });
        }
        return recs;
    }

    private static List<object> RecentHistory(List<TypingRow> typing, List<EffRow> eff, List<ExamAttempt> exams, int take)
    {
        var items = new List<(DateTime At, object Item)>();
        items.AddRange(typing.Select(r => (r.At, (object)new { Type = "typing", r.Id, r.Language, r.Mode, Title = r.PassageTitle, r.At, r.Marks, r.Max, r.Qualified, r.NetWpm, r.Accuracy, FullLength = r.FullLength })));
        items.AddRange(eff.Select(r => (r.At, (object)new { Type = r.Application, r.Id, Language = r.Application == "word" ? "hi" : "en", r.Mode, Title = r.PaperTitle, r.At, r.Marks, r.Max, r.Qualified })));
        items.AddRange(exams.Select(e => (e.CompletedAt ?? e.StartedAt, (object)new { Type = "exam", e.Id, Mode = "exam", Title = "Full exam simulation", At = e.CompletedAt ?? e.StartedAt, e.Status, Marks = e.TotalMarks, Max = 100.0, Qualified = e.QualifiedAll })));
        return items.OrderByDescending(i => i.At).Take(take).Select(i => i.Item).ToList();
    }

    /// <summary>Days and weeks are counted in Indian Standard Time (the examination's time zone), not UTC.</summary>
    private static readonly TimeZoneInfo ExamTimeZone = FindExamTimeZone();

    private static TimeZoneInfo FindExamTimeZone()
    {
        try
        {
            return TimeZoneInfo.FindSystemTimeZoneById("Asia/Kolkata");
        }
        catch (Exception ex) when (ex is TimeZoneNotFoundException or InvalidTimeZoneException)
        {
            return TimeZoneInfo.CreateCustomTimeZone("IST", TimeSpan.FromMinutes(330), "India Standard Time", "IST");
        }
    }

    private static DateTime ExamLocal(DateTime utc) => TimeZoneInfo.ConvertTimeFromUtc(DateTime.SpecifyKind(utc, DateTimeKind.Utc), ExamTimeZone);

    private static List<object> DailyActivity(List<TypingRow> typing, List<EffRow> eff, int days)
    {
        var today = ExamLocal(DateTime.UtcNow).Date;
        var byDay = new Dictionary<DateTime, (int Sessions, double Seconds)>();
        foreach (var r in typing)
        {
            var d = ExamLocal(r.At).Date;
            var cur = byDay.GetValueOrDefault(d);
            byDay[d] = (cur.Sessions + 1, cur.Seconds + r.ActiveSeconds);
        }
        foreach (var r in eff)
        {
            var d = ExamLocal(r.At).Date;
            var cur = byDay.GetValueOrDefault(d);
            byDay[d] = (cur.Sessions + 1, cur.Seconds + r.ActiveSeconds);
        }
        var list = new List<object>();
        for (int i = days - 1; i >= 0; i--)
        {
            var d = today.AddDays(-i);
            var v = byDay.GetValueOrDefault(d);
            list.Add(new { Date = d.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture), v.Sessions, Minutes = Math.Round(v.Seconds / 60, 1) });
        }
        return list;
    }

    private static int QualifyingStreak(List<ExamAttempt> completed)
    {
        int streak = 0;
        for (int i = completed.Count - 1; i >= 0 && completed[i].QualifiedAll == true; i--)
        {
            streak++;
        }
        return streak;
    }

    public async Task<object> TypingAsync(Guid userId, string language, CancellationToken ct = default)
    {
        var rows = await TypingRowsAsync(userId, language, ct);
        var mistakes = new Dictionary<string, (string Expected, string Typed, int Count)>();
        var missed = new Dictionary<string, int>();
        var errorTotals = new Dictionary<string, int>();
        var difficultKeys = new Dictionary<string, int>();
        foreach (var row in rows)
        {
            foreach (var (k, v) in JsonSerializer.Deserialize<Dictionary<string, int>>(row.ErrorCountsJson) ?? [])
            {
                errorTotals[k] = errorTotals.GetValueOrDefault(k) + v;
            }
            if (JsonNode.Parse(row.OperationsJson) is not JsonArray ops)
            {
                continue;
            }
            foreach (var op in ops)
            {
                string kind = op?["k"]?.GetValue<string>() ?? "";
                string expected = op?["x"]?.GetValue<string>() ?? "";
                string typed = op?["t"]?.GetValue<string>() ?? "";
                if (kind == "incorrect")
                {
                    string key = expected + "\u0001" + typed;
                    var cur = mistakes.GetValueOrDefault(key, (expected, typed, 0));
                    mistakes[key] = (expected, typed, cur.Item3 + 1);
                    foreach (char c in MissingChars(expected, typed))
                    {
                        string ks = c.ToString();
                        difficultKeys[ks] = difficultKeys.GetValueOrDefault(ks) + 1;
                    }
                }
                else if (kind == "missed")
                {
                    missed[expected] = missed.GetValueOrDefault(expected) + 1;
                }
            }
        }

        double firstAvg = rows.Count >= 4 ? rows.Take(Math.Min(5, rows.Count / 2)).Average(r => r.NetWpm) : 0;
        double lastAvg = rows.Count >= 4 ? rows.TakeLast(Math.Min(5, rows.Count / 2)).Average(r => r.NetWpm) : 0;

        return new
        {
            Language = language,
            Attempts = rows.Count,
            Series = rows.Select(r => new
            {
                r.Id,
                Date = r.At,
                r.Mode,
                r.NetWpm,
                r.GrossWpm,
                r.Accuracy,
                r.Correct,
                Marks = r.FullLength ? r.Marks : (double?)null,
                r.FullLength,
                r.PassageTitle,
            }),
            ErrorTotals = errorTotals,
            FrequentMistakes = mistakes.Values.OrderByDescending(m => m.Count).Take(20).Select(m => new { m.Expected, m.Typed, m.Count }),
            FrequentlyMissed = missed.OrderByDescending(m => m.Value).Take(20).Select(m => new { Word = m.Key, Count = m.Value }),
            DifficultKeys = difficultKeys.OrderByDescending(k => k.Value).Take(15).Select(k => new { Key = k.Key, Count = k.Value }),
            Improvement = rows.Count >= 4 ? new { EarlierNetWpm = Math.Round(firstAvg, 1), RecentNetWpm = Math.Round(lastAvg, 1), Change = Math.Round(lastAvg - firstAvg, 1) } : null,
        };
    }

    /// <summary>Characters of the expected word that are absent from (or out of place in) the typed word, via LCS.</summary>
    internal static IEnumerable<char> MissingChars(string expected, string typed)
    {
        int n = expected.Length, m = typed.Length;
        var lcs = new int[n + 1, m + 1];
        for (int i = n - 1; i >= 0; i--)
        {
            for (int j = m - 1; j >= 0; j--)
            {
                lcs[i, j] = expected[i] == typed[j] ? lcs[i + 1, j + 1] + 1 : Math.Max(lcs[i + 1, j], lcs[i, j + 1]);
            }
        }
        int a = 0, b = 0;
        while (a < n)
        {
            if (b < m && expected[a] == typed[b])
            {
                a++;
                b++;
            }
            else if (b < m && lcs[a, b + 1] >= lcs[a + 1, b])
            {
                b++;
            }
            else
            {
                yield return expected[a];
                a++;
            }
        }
    }

    public async Task<object> EfficiencyAsync(Guid userId, string application, CancellationToken ct = default)
    {
        var rows = await EffRowsAsync(userId, application, ct);
        var skills = await db.SkillCategories.AsNoTracking().Where(s => s.Application == application).ToDictionaryAsync(s => s.Code, ct);
        var tasks = rows.SelectMany(r => r.Tasks).ToList();
        var bySkill = tasks.GroupBy(t => t.SkillCode).Select(g => new
        {
            Skill = g.Key,
            Name = skills.TryGetValue(g.Key, out var s) ? s.Name : g.Key,
            NameHi = skills.TryGetValue(g.Key, out var s2) ? s2.NameHi : null,
            Attempts = g.Count(),
            Correct = g.Count(t => t.Outcome == "correct"),
            Voided = g.Count(t => t.Outcome == "voided"),
            MarksPossible = Math.Round(g.Sum(t => t.MarksPossible), 2),
            MarksAwarded = Math.Round(g.Sum(t => t.MarksAwarded), 2),
            Accuracy = Math.Round(100 * g.Sum(t => t.MarksAwarded) / Math.Max(0.01, g.Sum(t => t.MarksPossible)), 1),
            AvgFirstActionSeconds = g.Where(t => t.FirstActionSeconds != null).Select(t => t.FirstActionSeconds!.Value).DefaultIfEmpty().Average() is var avg && g.Any(t => t.FirstActionSeconds != null) ? Math.Round(avg, 1) : (double?)null,
        }).OrderBy(s => s.Accuracy).ToList();

        var problems = new Dictionary<string, int>();
        foreach (var t in tasks.Where(t => t.Outcome != "correct"))
        {
            if (t.Outcome == "voided")
            {
                string key = t.VoidReason?.StartsWith("Content changed", StringComparison.Ordinal) == true ? "content-modified" : "unrequested-formatting";
                problems[key] = problems.GetValueOrDefault(key) + 1;
                continue;
            }
            if (JsonNode.Parse(t.ChecksJson) is JsonArray checks)
            {
                foreach (var c in checks.Where(c => c?["passed"]?.GetValue<bool>() == false))
                {
                    string code = ProblemCode(c?["problem"]?.GetValue<string>());
                    problems[code] = problems.GetValueOrDefault(code) + 1;
                }
            }
        }

        return new
        {
            Application = application,
            Attempts = rows.Count,
            Series = rows.Select(r => new { r.Id, Date = r.At, r.Mode, r.Marks, r.Max, r.Qualified, r.PaperTitle, Minutes = Math.Round(r.ActiveSeconds / 60, 1) }),
            BySkill = bySkill,
            MarksLost = bySkill.OrderByDescending(s => s.MarksPossible - s.MarksAwarded).Take(10)
                .Select(s => new { s.Skill, s.Name, Lost = Math.Round(s.MarksPossible - s.MarksAwarded, 2) }),
            Problems = problems.OrderByDescending(p => p.Value).Select(p => new { Problem = p.Key, Count = p.Value }),
            AverageMinutesPerPaper = rows.Count == 0 ? (double?)null : Math.Round(rows.Average(r => r.ActiveSeconds) / 60, 1),
        };
    }

    /// <summary>Normalises evaluator problem text into categories used by analytics.</summary>
    internal static string ProblemCode(string? problem)
    {
        if (string.IsNullOrEmpty(problem))
        {
            return "other";
        }
        string p = problem.ToLowerInvariant();
        if (p.Contains("no formula") || p.Contains("typed as a value"))
        {
            return "formula-missing";
        }
        if (p.Contains("function"))
        {
            return "wrong-function";
        }
        if (p.Contains("reference"))
        {
            return "wrong-reference";
        }
        if (p.Contains("fill"))
        {
            return "fill-handle";
        }
        if (p.Contains("result") || p.Contains("value"))
        {
            return "wrong-result";
        }
        if (p.Contains("part of the target") || p.Contains("only") || p.Contains("selection"))
        {
            return "range-selection";
        }
        if (p.Contains("not applied"))
        {
            return "not-applied";
        }
        return "other";
    }

    public async Task<object> OverallAsync(Guid userId, CancellationToken ct = default)
    {
        var (_, config) = await examConfig.GetActiveAsync(ct);
        var typing = await TypingRowsAsync(userId, null, ct);
        var eff = await EffRowsAsync(userId, null, ct);
        var exams = await db.ExamAttempts.AsNoTracking().Where(e => e.UserId == userId && e.Status == AttemptStatus.Completed).OrderBy(e => e.CompletedAt).ToListAsync(ct);
        var papers = PaperStatus(config, typing, eff);

        var history = new List<object>();
        foreach (var r in typing.Where(r => r.FullLength && r.Mode is "exam" or "timed"))
        {
            history.Add(new { Paper = r.Language == "hi" ? 1 : 2, Date = r.At, r.Marks, r.Max, r.Qualified });
        }
        foreach (var r in eff)
        {
            history.Add(new { Paper = r.Application == "word" ? 3 : 4, Date = r.At, r.Marks, r.Max, r.Qualified });
        }

        var weekly = typing.Select(r => (r.At, Paper: r.Language == "hi" ? 1 : 2, r.Marks, Full: r.FullLength && r.Mode is "exam" or "timed", r.ActiveSeconds))
            .Concat(eff.Select(r => (r.At, Paper: r.Application == "word" ? 3 : 4, r.Marks, Full: r.Mode == "exam" && Math.Abs(r.Max - config.Paper(r.Application == "word" ? 3 : 4).MaxMarks) < 0.001, r.ActiveSeconds)))
            .GroupBy(x => ISOWeek.GetYear(ExamLocal(x.At)) * 100 + ISOWeek.GetWeekOfYear(ExamLocal(x.At)))
            .OrderBy(g => g.Key)
            .Select(g => new
            {
                Week = $"{g.Key / 100}-W{g.Key % 100:00}",
                Sessions = g.Count(),
                Minutes = Math.Round(g.Sum(x => x.ActiveSeconds) / 60, 0),
                AverageMarks = Enumerable.Range(1, 4).ToDictionary(
                    p => p.ToString(CultureInfo.InvariantCulture),
                    p => g.Where(x => x.Paper == p && x.Full).Select(x => x.Marks).DefaultIfEmpty(double.NaN).Average() is var a && !double.IsNaN(a) ? Math.Round(a, 2) : (double?)null),
            }).TakeLast(12);

        var weakSkills = eff.TakeLast(10).SelectMany(r => r.Tasks).GroupBy(t => t.SkillCode)
            .Select(g => new { Skill = g.Key, Accuracy = Math.Round(100 * g.Sum(t => t.MarksAwarded) / Math.Max(0.01, g.Sum(t => t.MarksPossible)), 1), Attempts = g.Count() })
            .Where(s => s.Attempts >= 1).OrderBy(s => s.Accuracy).Take(6);

        return new
        {
            Papers = papers,
            History = history,
            Mocks = exams.Select(e => new
            {
                e.Id,
                e.CompletedAt,
                e.TotalMarks,
                e.QualifiedAll,
                Papers = JsonSerializer.Deserialize<List<ExamStep>>(e.StepsJson, ExamConfigService.Json)!.Select(s => new { s.PaperNumber, s.Marks, s.Qualified }),
            }),
            QualifyingStreak = QualifyingStreak(exams),
            WeakestSkills = weakSkills,
            Weekly = weekly,
            Recommendations = Recommendations(config, papers, typing, eff, await SkillNamesAsync(ct)),
        };
    }

    public async Task<object> HistoryAsync(Guid userId, string? type, int page, CancellationToken ct = default)
    {
        if (string.IsNullOrEmpty(type) || type == "all")
        {
            type = null;
        }
        var typing = type is null or "typing" ? await TypingRowsAsync(userId, null, ct) : [];
        var eff = type is null or "word" or "excel" ? await EffRowsAsync(userId, type is "word" or "excel" ? type : null, ct) : [];
        var exams = type is null or "exam"
            ? await db.ExamAttempts.AsNoTracking().Where(e => e.UserId == userId).ToListAsync(ct)
            : [];
        var all = RecentHistory(typing, eff, exams, int.MaxValue);
        const int pageSize = 25;
        return new { Total = all.Count, Page = page, PageSize = pageSize, Items = all.Skip((page - 1) * pageSize).Take(pageSize) };
    }
}
