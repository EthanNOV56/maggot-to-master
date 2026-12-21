from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator


# ---------------------------------------------------------------------------
# Tracks & Modules
# ---------------------------------------------------------------------------


class Track(BaseModel):
    id: str
    name: str
    description: str = ""
    color: str = "sky"


class SyllabusChapter(BaseModel):
    id: str
    title: str
    summary: str = ""


class ChapterStats(SyllabusChapter):
    total_questions: int = 0
    practiced_count: int = 0
    mastered_count: int = 0
    wrong_count: int = 0


class ModuleDef(BaseModel):
    id: str
    name: str
    short_name: str
    icon: str = "book"
    tracks: list[str] = Field(default_factory=list)
    description: str = ""
    textbooks: list[str] = Field(default_factory=list)
    syllabus: list[SyllabusChapter] = Field(default_factory=list)
    order: int = 0


class ModuleStats(ModuleDef):
    total_questions: int = 0
    practiced_count: int = 0
    mastered_count: int = 0
    wrong_count: int = 0
    guide_count: int = 0
    mastery_pct: int = 0
    chapter_stats: list[ChapterStats] = Field(default_factory=list)


class TracksFile(BaseModel):
    tracks: list[Track]
    modules: list[ModuleDef]


# ---------------------------------------------------------------------------
# Questions & Question Bank YAML Schema
# ---------------------------------------------------------------------------


QuestionType = Literal["single_choice", "multi_choice", "short_answer", "coding"]
SelfRating = Literal["again", "hard", "good"]
PracticeMode = Literal["drill", "wrong_review", "weak_review", "exam"]


class QuestionOption(BaseModel):
    key: str
    text: str


class RubricPoint(BaseModel):
    id: str
    text: str
    weight: int | float = 0


class ClozeBlank(BaseModel):
    id: str
    hint: str = ""
    answer: str


class CodeCloze(BaseModel):
    language: str = "python"
    template: str
    blanks: list[ClozeBlank] = Field(default_factory=list)


class CodingFlashcard(BaseModel):
    approach: str = ""
    complexity: str = ""
    edge_cases: list[str] = Field(default_factory=list)
    code_cloze: CodeCloze | None = None


class CodingTestCase(BaseModel):
    input: str
    expected: str
    hidden: bool = False
    note: str = ""


class CodingSpec(BaseModel):
    io_mode: str = "stdin_stdout"
    languages: list[str] = Field(default_factory=lambda: ["python", "cpp", "rust"])
    starter: dict[str, str] = Field(default_factory=dict)
    solution: dict[str, str] = Field(default_factory=dict)
    test_cases: list[CodingTestCase] = Field(default_factory=list)


class Question(BaseModel):
    id: str = Field(..., min_length=1)
    type: QuestionType
    module: str = Field(..., min_length=1)
    chapter: str | None = None
    tracks: list[str] = Field(default_factory=list)
    tags: list[str] = Field(default_factory=list)
    difficulty: int = Field(default=2, ge=1, le=3)
    title: str = Field(..., min_length=1)
    prompt: str = Field(..., min_length=1)

    # Choice fields
    options: list[QuestionOption] | None = None
    answer: list[str] | None = None

    # Short answer fields
    rubric_points: list[RubricPoint] | None = None
    model_answer: str | None = None

    # Coding fields
    flashcard: CodingFlashcard | None = None
    coding: CodingSpec | None = None

    # Common
    explanation: str = ""
    guide_refs: list[str] = Field(default_factory=list)

    @model_validator(mode="after")
    def validate_by_type(self) -> Question:
        if self.type in ("single_choice", "multi_choice"):
            if not self.options or len(self.options) < 2:
                raise ValueError(f"Question '{self.id}' requires at least 2 options")
            keys = [opt.key for opt in self.options]
            if len(set(keys)) != len(keys):
                raise ValueError(f"Question '{self.id}' has duplicate option keys")
            if not self.answer or len(self.answer) < 1:
                raise ValueError(f"Question '{self.id}' requires non-empty answer list")
            if self.type == "single_choice" and len(self.answer) != 1:
                raise ValueError(
                    f"Single-choice question '{self.id}' must have exactly 1 answer"
                )
            key_set = set(keys)
            for ans in self.answer:
                if ans not in key_set:
                    raise ValueError(
                        f"Question '{self.id}' answer '{ans}' is not in options {keys}"
                    )
        elif self.type == "short_answer":
            if not self.rubric_points or len(self.rubric_points) < 1:
                raise ValueError(
                    f"Short-answer question '{self.id}' requires non-empty rubric_points"
                )
            if not self.model_answer or not self.model_answer.strip():
                raise ValueError(
                    f"Short-answer question '{self.id}' requires non-empty model_answer"
                )
        elif self.type == "coding":
            if self.coding is None:
                raise ValueError(f"Coding question '{self.id}' requires coding spec")
            if not self.coding.test_cases:
                raise ValueError(
                    f"Coding question '{self.id}' requires at least 1 test case"
                )
            if self.flashcard is None:
                raise ValueError(f"Coding question '{self.id}' requires flashcard")
        return self


class QuestionBankFile(BaseModel):
    module: str = Field(..., min_length=1)
    version: int = 1
    questions: list[Question]


# ---------------------------------------------------------------------------
# Question State, Attempts & Wrong Book
# ---------------------------------------------------------------------------


class QuestionState(BaseModel):
    mastery: int = Field(default=0, ge=0, le=3)
    attempts_count: int = 0
    correct_count: int = 0
    wrong_count: int = 0
    streak: int = 0
    in_wrong_book: bool = False
    bookmarked: bool = False
    last_wrong_answer: Any = None
    last_result: Literal["correct", "wrong", "partial"] | None = None
    personal_note: str = ""
    last_practiced_at: str | None = None


class ResolvedGuideRef(BaseModel):
    id: str
    title: str
    anchor: str | None = None


class QuestionWithState(Question):
    judge_enabled: bool = False
    state: QuestionState
    resolved_guides: list[ResolvedGuideRef] = Field(default_factory=list)


class QuestionListResponse(BaseModel):
    total: int
    items: list[QuestionWithState]


class AttemptRequest(BaseModel):
    mode: PracticeMode = "drill"
    user_answer: Any = None
    self_rating: SelfRating | None = None
    time_spent_sec: int = Field(default=0, ge=0)
    exam_session_id: str | None = None


class AttemptResponse(BaseModel):
    is_correct: bool | None
    correct_answer: list[str] | None = None
    state: QuestionState


class QuestionStatePatch(BaseModel):
    in_wrong_book: bool | None = None
    bookmarked: bool | None = None
    personal_note: str | None = None
    mastery: int | None = Field(default=None, ge=0, le=3)


class WrongBookResponse(BaseModel):
    total: int
    by_module: dict[str, int]
    by_type: dict[str, int]
    items: list[QuestionWithState]


# ---------------------------------------------------------------------------
# Guides (Study Handouts)
# ---------------------------------------------------------------------------


class RecallPrompt(BaseModel):
    label: str
    prompt: str


class GuideFrontmatter(BaseModel):
    id: str = Field(..., min_length=1)
    order: int = 0
    title: str = Field(..., min_length=1)
    priority: str = "P1"
    module: str = Field(..., min_length=1)
    tracks: list[str] = Field(default_factory=list)
    tags: list[str] = Field(default_factory=list)
    summary: str = ""
    read_minutes: int = 5
    recall_prompts: list[RecallPrompt] = Field(default_factory=list)


class TocEntry(BaseModel):
    level: int
    text: str
    slug: str


class GuideProgress(BaseModel):
    read_done: bool = False
    recall_done: bool = False
    note: str = ""
    updated_at: str | None = None


class GuideProgressPatch(BaseModel):
    read_done: bool | None = None
    recall_done: bool | None = None
    note: str | None = None


class GuideSummary(BaseModel):
    id: str
    order: int
    title: str
    priority: str
    module: str
    tracks: list[str]
    tags: list[str]
    summary: str
    read_minutes: int
    related_question_count: int
    related_mastered_count: int
    progress: GuideProgress


class GuideListResponse(BaseModel):
    total: int
    items: list[GuideSummary]


class RelatedQuestionBrief(BaseModel):
    id: str
    title: str
    type: str
    difficulty: int
    mastery: int
    in_wrong_book: bool


class GuideDetail(GuideSummary):
    content: str
    toc: list[TocEntry]
    recall_prompts: list[RecallPrompt]
    related_question_ids: list[str]
    related_questions: list[RelatedQuestionBrief]


# ---------------------------------------------------------------------------
# Exams & Shuffle Engine
# ---------------------------------------------------------------------------


class ExamBlueprintSection(BaseModel):
    id: str = Field(..., min_length=1)
    title: str = Field(..., min_length=1)
    points_per_question: float = Field(default=2.0, gt=0)
    question_ids: list[str] = Field(default_factory=list)


class ExamBlueprint(BaseModel):
    course_unit: str = ""
    guide_ref: str = ""
    id: str = Field(..., min_length=1)
    title: str = Field(..., min_length=1)
    description: str = ""
    track: str = ""
    duration_minutes: int = Field(default=15, ge=1)
    shuffle_options_default: bool = False
    sections: list[ExamBlueprintSection] = Field(..., min_length=1)


class ExamBlueprintSectionSummary(BaseModel):
    id: str
    title: str
    count: int
    points_per_question: float


class ExamBlueprintSummary(BaseModel):
    course_unit: str = ""
    guide_ref: str = ""
    id: str
    title: str
    description: str
    track: str
    duration_minutes: int
    total_questions: int
    sections: list[ExamBlueprintSectionSummary]


class ShuffleCounts(BaseModel):
    single_choice: int = Field(default=0, ge=0)
    multi_choice: int = Field(default=0, ge=0)
    short_answer: int = Field(default=0, ge=0)
    coding: int = Field(default=0, ge=0)


class ShuffleConfig(BaseModel):
    preset_id: str | None = None
    title: str | None = None
    tracks: list[str] = Field(default_factory=list)
    modules: list[str] = Field(default_factory=list)
    counts: ShuffleCounts = Field(
        default_factory=lambda: ShuffleCounts(
            single_choice=3, multi_choice=2, short_answer=1, coding=0
        )
    )
    duration_minutes: int = Field(default=15, ge=1)
    shuffle_options: bool = True
    prefer_wrong_or_unseen: bool = True
    wrong_only: bool = False
    seed: int | None = None


class ShufflePreset(BaseModel):
    id: str
    title: str
    description: str
    duration_minutes: int
    config: ShuffleConfig


class ExamBlueprintsResponse(BaseModel):
    blueprints: list[ExamBlueprintSummary]
    shuffle_presets: list[ShufflePreset]


class ExamStartRequest(BaseModel):
    source_type: Literal["blueprint", "shuffle"]
    blueprint_id: str | None = None
    shuffle_options: bool | None = None
    shuffle_config: ShuffleConfig | None = None


class ExamAnswerEntry(BaseModel):
    model_config = ConfigDict(extra="allow")

    value: Any = None
    self_rating: SelfRating | None = None
    flagged: bool = False
    passed_all: bool | None = None


class ExamSessionItem(BaseModel):
    question_id: str
    question: QuestionWithState
    option_map: dict[str, str] = Field(default_factory=dict)


class ExamSessionSection(BaseModel):
    id: str
    title: str
    points_per_question: float
    items: list[ExamSessionItem]


class ExamPerQuestionScore(BaseModel):
    is_correct: bool
    earned: float
    max: float
    correct_display_answer: list[str] | None = None
    user_display_answer: Any = None


class ExamSectionBreakdown(BaseModel):
    id: str
    title: str
    earned: float
    max: float
    correct: int
    total: int


class ExamScoreSummary(BaseModel):
    total_score: float
    max_score: float
    objective_correct: int
    objective_total: int
    added_to_wrong_book: list[str]
    section_breakdown: list[ExamSectionBreakdown]
    per_question: dict[str, ExamPerQuestionScore]


class ExamSessionSummary(BaseModel):
    id: str
    title: str
    source_type: Literal["blueprint", "shuffle"]
    blueprint_id: str | None = None
    status: Literal["in_progress", "submitted"]
    answered_count: int
    total_questions: int
    duration_minutes: int
    elapsed_sec: int
    created_at: str
    submitted_at: str | None = None
    total_score: float | None = None
    max_score: float | None = None


class ExamSessionDetail(BaseModel):
    id: str
    title: str
    source_type: Literal["blueprint", "shuffle"]
    blueprint_id: str | None = None
    seed: int
    status: Literal["in_progress", "submitted"]
    duration_minutes: int
    elapsed_sec: int
    created_at: str
    submitted_at: str | None = None
    sections: list[ExamSessionSection]
    answers: dict[str, Any] = Field(default_factory=dict)
    score_summary: ExamScoreSummary | None = None


class ExamSessionListResponse(BaseModel):
    items: list[ExamSessionSummary]


class ExamSessionPatch(BaseModel):
    answers: dict[str, Any] | None = None
    elapsed_sec: int | None = Field(default=None, ge=0)


class ExamSubmitRequest(BaseModel):
    answers: dict[str, Any] | None = None
    elapsed_sec: int | None = Field(default=None, ge=0)


# ---------------------------------------------------------------------------
# Overview
# ---------------------------------------------------------------------------


class OverviewStats(BaseModel):
    total_questions: int
    practiced_count: int
    mastered_count: int
    wrong_book_count: int
    bookmarked_count: int
    total_guides: int
    guides_recalled: int
    exams_completed: int


class OverviewResponse(BaseModel):
    tracks: list[Track]
    stats: OverviewStats
    modules: list[ModuleStats]
    active_sessions: list[ExamSessionSummary]


class TracksListResponse(BaseModel):
    total: int
    items: list[Track]


class ModulesListResponse(BaseModel):
    total: int
    items: list[ModuleStats]


# ---------------------------------------------------------------------------
# Code Judge
# ---------------------------------------------------------------------------


JudgeStatus = Literal["AC", "WA", "RE", "TLE", "CE"]


class JudgeRunRequest(BaseModel):
    question_id: str | None = None
    language: Literal["python", "cpp", "rust"]
    code: str
    include_hidden: bool = True
    custom_input: str | None = None


class JudgeTestResult(BaseModel):
    index: int
    hidden: bool
    note: str
    passed: bool
    status: JudgeStatus
    runtime_ms: int
    input: str
    expected: str
    actual: str
    stderr: str


class JudgeRunResponse(BaseModel):
    language: Literal["python", "cpp", "rust"]
    status: JudgeStatus
    compile_error: str | None = None
    passed_count: int
    total_count: int
    total_runtime_ms: int
    results: list[JudgeTestResult]


# ---------------------------------------------------------------------------
# Lightweight Local LSP Diagnostics
# ---------------------------------------------------------------------------


class LspDiagnosticsRequest(BaseModel):
    language: Literal["python", "cpp", "rust"]
    code: str


class LspDiagnostic(BaseModel):
    line: int = Field(..., ge=1)
    column: int = Field(..., ge=1)
    end_line: int = Field(..., ge=1)
    end_column: int = Field(..., ge=1)
    severity: Literal["error", "warning"]
    message: str
    source: str


class LspDiagnosticsResponse(BaseModel):
    diagnostics: list[LspDiagnostic]


# ---------------------------------------------------------------------------
# Admin Reload & Import
# ---------------------------------------------------------------------------


class AdminReloadResponse(BaseModel):
    ok: bool = True
    questions: int
    guides: int
    blueprints: int
    warnings: list[str]


class AdminImportRequest(BaseModel):
    kind: Literal["bank", "guide", "exam"]
    filename: str
    content: str


class AdminImportResponse(BaseModel):
    ok: bool = True
    path: str
    summary: str
