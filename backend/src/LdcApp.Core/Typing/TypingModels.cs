namespace LdcApp.Core.Typing;

public enum TypingLanguage
{
    English,
    Hindi,
}

/// <summary>How one aligned unit of the passage/typed text was judged.</summary>
public enum AlignmentKind
{
    Correct,
    Incorrect,
    Missed,
    Extra,
    SpacingMerged,
    SpacingSplit,
    NotAttempted,
}

/// <summary>Finer classification of an error, used for feedback and analytics. Never affects marks.</summary>
public enum TypingErrorType
{
    None,
    Spelling,
    Case,
    Punctuation,
    Matra,
    RepeatedKeystroke,
    Spacing,
    Omission,
    ExtraWord,
    RepeatedWord,
}

/// <summary>
/// One alignment operation. RefIndex/RefCount index passage words; TypedIndex/TypedCount index typed words.
/// </summary>
public sealed record AlignmentOp(
    AlignmentKind Kind,
    TypingErrorType Error,
    int RefIndex,
    int RefCount,
    int TypedIndex,
    int TypedCount,
    string Expected,
    string Typed);

public sealed record TypingScoringRules(
    double MarksPerWord,
    double MaxMarks,
    double QualifyingMarks)
{
    public static TypingScoringRules HindiOfficial2026 { get; } = new(0.0625, 25, 9);
    public static TypingScoringRules EnglishOfficial2026 { get; } = new(0.05, 25, 9);
}

public sealed record TypingEvaluationInput(
    string Passage,
    string Typed,
    TypingLanguage Language,
    TypingScoringRules Rules,
    double ElapsedSeconds);

public sealed record TypingEvaluation(
    int PassageWords,
    int TypedWords,
    int CorrectWords,
    int IncorrectWords,
    int MissedWords,
    int ExtraWords,
    int RepeatedWords,
    int SpacingErrors,
    int NotAttemptedWords,
    int ExtraSpaces,
    double Marks,
    double MaxMarks,
    double QualifyingMarks,
    bool Qualified,
    double AccuracyPercent,
    double GrossWpm,
    double NetWpm,
    double ElapsedSeconds,
    IReadOnlyDictionary<TypingErrorType, int> ErrorCounts,
    IReadOnlyList<AlignmentOp> Operations,
    string EngineVersion);
