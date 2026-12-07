using System.ComponentModel.DataAnnotations;
using Microsoft.AspNetCore.Identity;

namespace LdcApp.Api.Data;

public interface IAuditable
{
    DateTime CreatedAt { get; set; }
    DateTime UpdatedAt { get; set; }
    Guid? CreatedBy { get; set; }
    Guid? UpdatedBy { get; set; }
}

public abstract class AuditableEntity : IAuditable
{
    public DateTime CreatedAt { get; set; }
    public DateTime UpdatedAt { get; set; }
    public Guid? CreatedBy { get; set; }
    public Guid? UpdatedBy { get; set; }
}

public static class Roles
{
    public const string Candidate = "Candidate";
    public const string Administrator = "Administrator";
}

public static class Authenticity
{
    public const string OfficialOriginal = "OfficialOriginal";
    public const string VerifiedTranscription = "VerifiedTranscription";
    public const string ModelPaper = "ModelPaper";
    public const string PracticeExercise = "PracticeExercise";

    public static readonly string[] All = [OfficialOriginal, VerifiedTranscription, ModelPaper, PracticeExercise];
}

public static class PaperTypes
{
    public const string PreviousYear = "PreviousYear";
    public const string OfficialSample = "OfficialSample";
    public const string Model = "Model";
    public const string Practice = "Practice";

    public static readonly string[] All = [PreviousYear, OfficialSample, Model, Practice];
}

public static class AttemptStatus
{
    public const string InProgress = "in-progress";
    public const string Submitted = "submitted";
    public const string AutoSubmitted = "auto-submitted";
    public const string Abandoned = "abandoned";
    public const string Completed = "completed";

    public static bool IsFinal(string status) => status is Submitted or AutoSubmitted or Completed or Abandoned;
}

public sealed class AppUser : IdentityUser<Guid>
{
    [MaxLength(100)]
    public string DisplayName { get; set; } = "";
    public DateTime CreatedAt { get; set; }
    public DateTime? LastLoginAt { get; set; }
    public UserProfile? Profile { get; set; }
}

public sealed class UserProfile
{
    [Key]
    public Guid UserId { get; set; }
    public AppUser? User { get; set; }

    /// <summary>Optional, self-declared. Used only when the candidate opts in to configured relaxation.</summary>
    [MaxLength(20)]
    public string? Category { get; set; }
    public bool ApplyRelaxation { get; set; }
    [MaxLength(5)]
    public string PreferredLanguage { get; set; } = "en";
    [MaxLength(10)]
    public string Theme { get; set; } = "system";
    public int DailyGoalMinutes { get; set; } = 60;
    public bool HindiFontConfirmed { get; set; }
    public DateTime UpdatedAt { get; set; }
}

public sealed class ExamCycle : AuditableEntity
{
    public int Id { get; set; }
    [MaxLength(60)]
    public string Code { get; set; } = "";
    [MaxLength(200)]
    public string Name { get; set; } = "";
    [MaxLength(300)]
    public string? NoticeReference { get; set; }
    [MaxLength(500)]
    public string? NoticeUrl { get; set; }
    public DateTime? NoticeDate { get; set; }
    public string ConfigJson { get; set; } = "{}";
    public bool IsActive { get; set; }
}

public sealed class SourceReference : AuditableEntity
{
    public int Id { get; set; }
    [MaxLength(60)]
    public string Key { get; set; } = "";
    [MaxLength(300)]
    public string Title { get; set; } = "";
    [MaxLength(500)]
    public string? Url { get; set; }
    [MaxLength(200)]
    public string? Publisher { get; set; }
    /// <summary>OfficialNotice, OfficialPaper, OfficialSample, IndependentTranscription, Original, Other.</summary>
    [MaxLength(40)]
    public string Kind { get; set; } = "Other";
    public string? Notes { get; set; }
    public DateTime? AccessedAt { get; set; }
}

public sealed class SkillCategory
{
    public int Id { get; set; }
    [MaxLength(60)]
    public string Code { get; set; } = "";
    [MaxLength(20)]
    public string Application { get; set; } = "";
    [MaxLength(120)]
    public string Name { get; set; } = "";
    [MaxLength(200)]
    public string? NameHi { get; set; }
}

public sealed class TypingPassage : AuditableEntity
{
    public int Id { get; set; }
    [MaxLength(80)]
    public string Slug { get; set; } = "";
    [MaxLength(5)]
    public string Language { get; set; } = "en";
    [MaxLength(200)]
    public string Title { get; set; } = "";
    [MaxLength(20)]
    public string Difficulty { get; set; } = "intermediate";
    [MaxLength(100)]
    public string? Topic { get; set; }

    /// <summary>Text exactly as it must be typed: DevLys 010 keystrokes for Hindi, plain text for English.</summary>
    public string Text { get; set; } = "";

    /// <summary>Unicode Devanagari form of a Hindi passage (for search/preview); null for English.</summary>
    public string? UnicodeText { get; set; }
    public int WordCount { get; set; }
    [MaxLength(30)]
    public string Authenticity { get; set; } = Data.Authenticity.PracticeExercise;
    public int? SourceReferenceId { get; set; }
    public SourceReference? SourceReference { get; set; }
    public bool IsActive { get; set; } = true;
}

public sealed class DocumentTemplate : AuditableEntity
{
    public int Id { get; set; }
    [MaxLength(80)]
    public string Slug { get; set; } = "";
    [MaxLength(200)]
    public string Title { get; set; } = "";
    public string ContentJson { get; set; } = "{}";
}

public sealed class SpreadsheetTemplate : AuditableEntity
{
    public int Id { get; set; }
    [MaxLength(80)]
    public string Slug { get; set; } = "";
    [MaxLength(200)]
    public string Title { get; set; } = "";
    public string ContentJson { get; set; } = "{}";
}

public sealed class ExamPaper : AuditableEntity
{
    public int Id { get; set; }
    [MaxLength(100)]
    public string Slug { get; set; } = "";
    [MaxLength(250)]
    public string Title { get; set; } = "";
    public int? ExamCycleId { get; set; }
    public ExamCycle? ExamCycle { get; set; }
    public int? Year { get; set; }
    [MaxLength(30)]
    public string? SetCode { get; set; }
    [MaxLength(60)]
    public string? Shift { get; set; }
    public DateTime? ExamDate { get; set; }
    public int PaperNumber { get; set; }
    [MaxLength(5)]
    public string Language { get; set; } = "en";
    /// <summary>typing | efficiency</summary>
    [MaxLength(20)]
    public string Kind { get; set; } = "typing";
    /// <summary>none | word | excel</summary>
    [MaxLength(10)]
    public string Application { get; set; } = "none";
    [MaxLength(20)]
    public string Difficulty { get; set; } = "standard";
    [MaxLength(30)]
    public string PaperType { get; set; } = PaperTypes.Practice;
    [MaxLength(30)]
    public string Authenticity { get; set; } = Data.Authenticity.PracticeExercise;
    public string? AuthenticityNotes { get; set; }
    public int DurationSeconds { get; set; } = 600;
    public double MaxMarks { get; set; } = 25;
    public double QualifyingMarks { get; set; } = 9;
    public int? TypingPassageId { get; set; }
    public TypingPassage? TypingPassage { get; set; }
    public int? DocumentTemplateId { get; set; }
    public DocumentTemplate? DocumentTemplate { get; set; }
    public int? SpreadsheetTemplateId { get; set; }
    public SpreadsheetTemplate? SpreadsheetTemplate { get; set; }
    public int? SourceReferenceId { get; set; }
    public SourceReference? SourceReference { get; set; }
    public bool IsActive { get; set; } = true;
    public bool IsPublished { get; set; }
    public bool IsGenerated { get; set; }
    public Guid? GeneratedForUserId { get; set; }
    [MaxLength(60)]
    public string? GeneratorSeed { get; set; }
    public List<EfficiencyTask> Tasks { get; set; } = [];
}

public sealed class EfficiencyTask
{
    public int Id { get; set; }
    public int ExamPaperId { get; set; }
    public ExamPaper? ExamPaper { get; set; }
    public int Order { get; set; }
    [MaxLength(20)]
    public string Code { get; set; } = "";
    public string Instruction { get; set; } = "";
    public string? InstructionEn { get; set; }
    public double Marks { get; set; }
    [MaxLength(60)]
    public string SkillCode { get; set; } = "";
    [MaxLength(20)]
    public string Scoring { get; set; } = "all";
    public string ChecksJson { get; set; } = "[]";
}

public sealed class PracticeLesson : AuditableEntity
{
    public int Id { get; set; }
    [MaxLength(100)]
    public string Slug { get; set; } = "";
    /// <summary>typing-hi | typing-en | word | excel</summary>
    [MaxLength(20)]
    public string Track { get; set; } = "";
    public int Order { get; set; }
    [MaxLength(200)]
    public string Title { get; set; } = "";
    [MaxLength(300)]
    public string? TitleHi { get; set; }
    [MaxLength(60)]
    public string? SkillCode { get; set; }
    public string ContentJson { get; set; } = "{}";
    public bool IsPublished { get; set; } = true;
}

public sealed class LessonProgress
{
    public int Id { get; set; }
    public Guid UserId { get; set; }
    public int LessonId { get; set; }
    public PracticeLesson? Lesson { get; set; }
    [MaxLength(20)]
    public string Status { get; set; } = "started";
    public double? BestScore { get; set; }
    public int Attempts { get; set; }
    public DateTime UpdatedAt { get; set; }
    public DateTime? CompletedAt { get; set; }
}

public sealed class ExamAttempt
{
    public Guid Id { get; set; }
    public Guid UserId { get; set; }
    public int? ExamCycleId { get; set; }
    [MaxLength(64)]
    public string ClientKey { get; set; } = "";
    [MaxLength(20)]
    public string Status { get; set; } = AttemptStatus.InProgress;
    public DateTime StartedAt { get; set; }
    public DateTime? CompletedAt { get; set; }
    public int CurrentStep { get; set; }
    /// <summary>JSON array of steps: { paperSlug, kind, attemptId, status, confirmedAt }.</summary>
    public string StepsJson { get; set; } = "[]";
    public double? TotalMarks { get; set; }
    public bool? QualifiedAll { get; set; }
    public bool RelaxationApplied { get; set; }
    [ConcurrencyCheck]
    public Guid Version { get; set; } = Guid.NewGuid();
}

public sealed class TypingAttempt
{
    public Guid Id { get; set; }
    public Guid UserId { get; set; }
    public Guid? ExamAttemptId { get; set; }
    public int? ExamPaperId { get; set; }
    public ExamPaper? ExamPaper { get; set; }
    public int TypingPassageId { get; set; }
    public TypingPassage? TypingPassage { get; set; }
    [MaxLength(5)]
    public string Language { get; set; } = "en";
    /// <summary>learning | practice | timed | exam</summary>
    [MaxLength(20)]
    public string Mode { get; set; } = "practice";
    [MaxLength(20)]
    public string Status { get; set; } = AttemptStatus.InProgress;
    [MaxLength(64)]
    public string ClientKey { get; set; } = "";
    [MaxLength(64)]
    public string? SubmissionKey { get; set; }
    public DateTime StartedAt { get; set; }
    public int? DurationLimitSeconds { get; set; }
    public DateTime? DeadlineAt { get; set; }
    /// <summary>
    /// What Backspace may do in this attempt: word (only inside the word being typed, the RSSB rule), free (anything), off (nothing).
    /// Exam mode always follows the configured rule; practice and timed tests use the candidate's choice.
    /// </summary>
    [MaxLength(8)]
    public string Backspace { get; set; } = "word";
    /// <summary>
    /// Hindi keyboard used for practice: devlys (the RSSB test), krutidev, gail (Mangal, Remington GAIL) or inscript
    /// (Mangal, InScript). Null for English. The typed text is always stored as DevLys 010 keystrokes and marked the same way.
    /// </summary>
    [MaxLength(10)]
    public string? Layout { get; set; }
    public double ActiveSeconds { get; set; }
    public string DraftText { get; set; } = "";
    public int KeystrokeCount { get; set; }
    public int BackspaceCount { get; set; }
    public int SaveSequence { get; set; }
    public DateTime LastSavedAt { get; set; }
    public DateTime? SubmittedAt { get; set; }
    [ConcurrencyCheck]
    public Guid Version { get; set; } = Guid.NewGuid();
    public TypingResult? Result { get; set; }
}

public sealed class TypingResult
{
    public Guid Id { get; set; }
    public Guid TypingAttemptId { get; set; }
    public int PassageWords { get; set; }
    public int TypedWords { get; set; }
    public int CorrectWords { get; set; }
    public int IncorrectWords { get; set; }
    public int MissedWords { get; set; }
    public int ExtraWords { get; set; }
    public int RepeatedWords { get; set; }
    public int SpacingErrors { get; set; }
    public int NotAttemptedWords { get; set; }
    public int ExtraSpaces { get; set; }
    public double Marks { get; set; }
    public double MaxMarks { get; set; }
    public double QualifyingMarks { get; set; }
    public bool Qualified { get; set; }
    public double AccuracyPercent { get; set; }
    public double GrossWpm { get; set; }
    public double NetWpm { get; set; }
    public double ElapsedSeconds { get; set; }
    public string ErrorCountsJson { get; set; } = "{}";
    public string OperationsJson { get; set; } = "[]";
    [MaxLength(40)]
    public string EngineVersion { get; set; } = "";
    public DateTime CreatedAt { get; set; }
}

public sealed class EfficiencyAttempt
{
    public Guid Id { get; set; }
    public Guid UserId { get; set; }
    public Guid? ExamAttemptId { get; set; }
    public int ExamPaperId { get; set; }
    public ExamPaper? ExamPaper { get; set; }
    [MaxLength(10)]
    public string Application { get; set; } = "word";
    /// <summary>guided | exam | lesson</summary>
    [MaxLength(20)]
    public string Mode { get; set; } = "guided";
    [MaxLength(20)]
    public string Status { get; set; } = AttemptStatus.InProgress;
    [MaxLength(64)]
    public string ClientKey { get; set; } = "";
    [MaxLength(64)]
    public string? SubmissionKey { get; set; }
    public DateTime StartedAt { get; set; }
    public int? DurationLimitSeconds { get; set; }
    public DateTime? DeadlineAt { get; set; }
    public double ActiveSeconds { get; set; }
    public string? StateJson { get; set; }
    public string EventsJson { get; set; } = "[]";
    public int SaveSequence { get; set; }
    public DateTime LastSavedAt { get; set; }
    public DateTime? SubmittedAt { get; set; }
    public double? Marks { get; set; }
    public double? MaxMarks { get; set; }
    public double? QualifyingMarks { get; set; }
    public bool? Qualified { get; set; }
    public string? IssuesJson { get; set; }
    [MaxLength(40)]
    public string? EngineVersion { get; set; }
    [ConcurrencyCheck]
    public Guid Version { get; set; } = Guid.NewGuid();
    public List<TaskResult> TaskResults { get; set; } = [];
}

public sealed class TaskResult
{
    public int Id { get; set; }
    public Guid EfficiencyAttemptId { get; set; }
    public int? EfficiencyTaskId { get; set; }
    [MaxLength(20)]
    public string TaskCode { get; set; } = "";
    public int Order { get; set; }
    [MaxLength(60)]
    public string SkillCode { get; set; } = "";
    public double MarksPossible { get; set; }
    public double MarksAwarded { get; set; }
    [MaxLength(20)]
    public string Outcome { get; set; } = "";
    public string? VoidReason { get; set; }
    public string ChecksJson { get; set; } = "[]";
    public double? FirstActionSeconds { get; set; }
}

/// <summary>A PDF or other file attached by an administrator as the source of a paper.</summary>
public sealed class StoredFile : AuditableEntity
{
    public int Id { get; set; }
    [MaxLength(200)]
    public string FileName { get; set; } = "";
    [MaxLength(100)]
    public string ContentType { get; set; } = "application/octet-stream";
    public long Length { get; set; }
    [MaxLength(64)]
    public string Sha256 { get; set; } = "";
    public byte[] Content { get; set; } = [];
    public int? SourceReferenceId { get; set; }
}
