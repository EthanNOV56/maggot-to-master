export type QuestionType = 'single_choice' | 'multi_choice' | 'short_answer' | 'coding';

export type SelfRating = 'again' | 'hard' | 'good';

export type PracticeMode = 'drill' | 'wrong_review' | 'weak_review' | 'exam';

export type TabKey = 'dashboard' | 'drill' | 'exams' | 'wrong' | 'guides';

export interface TrackInfo {
  id: string;
  name: string;
  description: string;
  color: 'emerald' | 'sky' | 'amber' | 'violet' | 'rose' | string;
}

export interface SyllabusChapter {
  id: string;
  title: string;
  summary: string;
}

export interface ChapterStats extends SyllabusChapter {
  total_questions: number;
  practiced_count: number;
  mastered_count: number;
  wrong_count: number;
}

export interface WeakChapterItem {
  module_id: string;
  module_name: string;
  chapter_id: string;
  chapter_title: string;
  practiced_count: number;
  total_questions: number;
  wrong_count: number;
  accuracy_pct: number;
  weakness_score: number;
}

export interface OverviewStats {
  total_questions: number;
  practiced_count: number;
  mastered_count: number;
  wrong_book_count: number;
  bookmarked_count: number;
  total_guides: number;
  guides_recalled: number;
  exams_completed: number;
}

export interface ModuleStats {
  id: string;
  name: string;
  short_name: string;
  icon: string;
  tracks: string[];
  description: string;
  textbooks: string[];
  syllabus: SyllabusChapter[];
  order: number;
  total_questions: number;
  practiced_count: number;
  mastered_count: number;
  wrong_count: number;
  guide_count: number;
  mastery_pct: number;
  chapter_stats: ChapterStats[];
}

export interface ExamSessionSummary {
  id: string;
  title: string;
  source_type: 'blueprint' | 'shuffle' | string;
  blueprint_id?: string | null;
  status: 'in_progress' | 'submitted' | string;
  answered_count?: number;
  total_questions?: number;
  duration_minutes: number;
  elapsed_sec: number;
  created_at: string;
  submitted_at?: string | null;
  total_score?: number | null;
  max_score?: number | null;
  score_summary?: ExamScoreSummary | null;
}

export interface OverviewResponse {
  tracks: TrackInfo[];
  stats: OverviewStats;
  modules: ModuleStats[];
  active_sessions: ExamSessionSummary[];
}

export interface QuestionOption {
  key: string;
  text: string;
}

export interface RubricPoint {
  id: string;
  text: string;
  weight: number;
}

export interface CodeClozeBlank {
  id: string;
  hint: string;
  answer: string;
}

export interface CodeCloze {
  language: string;
  template: string;
  blanks: CodeClozeBlank[];
}

export interface CodingFlashcard {
  approach: string;
  complexity: string;
  edge_cases: string[];
  code_cloze?: CodeCloze | null;
}

export interface TestCase {
  input: string;
  expected: string;
  hidden?: boolean;
  note?: string;
}

export interface CodingSpec {
  io_mode: string;
  languages: ('python' | 'cpp' | 'rust')[];
  starter: Record<string, string>;
  solution: Record<string, string>;
  test_cases: TestCase[];
}

export interface QuestionState {
  mastery: number; // 0..3
  attempts_count: number;
  correct_count: number;
  wrong_count: number;
  streak: number;
  in_wrong_book: boolean;
  bookmarked: boolean;
  last_wrong_answer: unknown;
  last_result: 'correct' | 'wrong' | 'partial' | null;
  personal_note: string;
  last_practiced_at: string | null;
}

export interface ResolvedGuideRef {
  id: string;
  title: string;
  anchor: string | null;
}

export interface QuestionWithState {
  judge_enabled: boolean;
  id: string;
  type: QuestionType;
  module: string;
  chapter?: string | null;
  tracks: string[];
  tags: string[];
  difficulty: 1 | 2 | 3 | number;
  title: string;
  prompt: string;
  options?: QuestionOption[];
  answer?: string[];
  rubric_points?: RubricPoint[];
  model_answer?: string;
  flashcard?: CodingFlashcard | null;
  coding?: CodingSpec | null;
  explanation?: string;
  guide_refs?: string[];
  state: QuestionState;
  resolved_guides: ResolvedGuideRef[];
}

export type Question = QuestionWithState;

export interface QuestionsListResponse {
  total: number;
  items: QuestionWithState[];
}

export interface AttemptRequest {
  mode: PracticeMode;
  user_answer: unknown;
  self_rating?: SelfRating | null;
  time_spent_sec?: number;
  exam_session_id?: string | null;
}

export interface AttemptResponse {
  is_correct: boolean | null;
  correct_answer?: string[] | null;
  state: QuestionState;
}

export interface StatePatchRequest {
  in_wrong_book?: boolean;
  bookmarked?: boolean;
  personal_note?: string;
  mastery?: number;
}

export interface WrongBookResponse {
  total: number;
  by_module: Record<string, number>;
  by_type: Record<string, number>;
  items: QuestionWithState[];
}

export interface GuideProgress {
  read_done: boolean;
  recall_done: boolean;
  note: string;
  updated_at: string | null;
}

export interface GuideSummary {
  id: string;
  order: number;
  title: string;
  priority: string; // P0 | P0/P1 | P1
  module: string;
  tracks: string[];
  tags: string[];
  summary: string;
  read_minutes: number;
  related_question_count: number;
  related_mastered_count: number;
  progress: GuideProgress;
}

export interface GuideTocItem {
  level: number;
  text: string;
  slug: string;
}

export interface RecallPrompt {
  label: string;
  prompt: string;
}

export interface RelatedQuestionBrief {
  id: string;
  title: string;
  type: QuestionType;
  difficulty: number;
  mastery: number;
  in_wrong_book: boolean;
}

export interface GuideDetail extends GuideSummary {
  content: string;
  toc: GuideTocItem[];
  recall_prompts: RecallPrompt[];
  related_question_ids: string[];
  related_questions: RelatedQuestionBrief[];
}

export interface GuidesListResponse {
  total: number;
  items: GuideSummary[];
}

export interface BlueprintSectionSummary {
  id: string;
  title: string;
  count: number;
  points_per_question: number;
}

export interface ExamBlueprintSummary {
  course_unit?: string;
  guide_ref?: string;
  id: string;
  title: string;
  description: string;
  track: string;
  duration_minutes: number;
  total_questions: number;
  sections: BlueprintSectionSummary[];
}

export interface ShuffleCounts {
  single_choice: number;
  multi_choice: number;
  short_answer: number;
  coding: number;
}

export interface ShuffleConfig {
  preset_id?: string | null;
  title?: string | null;
  tracks?: string[];
  modules?: string[];
  counts: ShuffleCounts;
  duration_minutes: number;
  shuffle_options: boolean;
  prefer_wrong_or_unseen: boolean;
  wrong_only: boolean;
  seed?: number | null;
}

export interface ShufflePreset {
  id: string;
  title: string;
  description: string;
  duration_minutes: number;
  config: ShuffleConfig;
}

export interface BlueprintsResponse {
  blueprints: ExamBlueprintSummary[];
  shuffle_presets: ShufflePreset[];
}

export interface StartExamRequest {
  source_type: 'blueprint' | 'shuffle';
  blueprint_id?: string | null;
  shuffle_options?: boolean;
  shuffle_config?: ShuffleConfig | null;
}

export interface ExamSectionItem {
  question_id: string;
  question: QuestionWithState;
  option_map?: Record<string, string> | null;
}

export interface ExamSection {
  id: string;
  title: string;
  points_per_question: number;
  items: ExamSectionItem[];
}

export interface ExamAnswerEntry {
  value?: unknown;
  self_rating?: SelfRating | null;
  flagged?: boolean;
}

export interface SectionScoreBreakdown {
  id: string;
  title: string;
  earned: number;
  max: number;
  correct: number;
  total: number;
}

export interface PerQuestionScore {
  is_correct: boolean | null;
  earned: number;
  max: number;
  correct_display_answer?: string[] | null;
  user_display_answer?: unknown;
}

export interface ExamScoreSummary {
  total_score: number;
  max_score: number;
  objective_correct: number;
  objective_total: number;
  added_to_wrong_book: string[];
  section_breakdown: SectionScoreBreakdown[];
  per_question: Record<string, PerQuestionScore>;
}

export interface ExamSessionDetail {
  id: string;
  title: string;
  source_type: 'blueprint' | 'shuffle' | string;
  blueprint_id: string | null;
  seed?: number | null;
  status: 'in_progress' | 'submitted' | string;
  duration_minutes: number;
  elapsed_sec: number;
  created_at: string;
  submitted_at: string | null;
  sections: ExamSection[];
  answers: Record<string, ExamAnswerEntry>;
  score_summary: ExamScoreSummary | null;
}

export interface JudgeTestResult {
  index: number;
  hidden: boolean;
  note?: string;
  passed: boolean;
  status: 'AC' | 'WA' | 'RE' | 'TLE' | 'CE' | string;
  runtime_ms: number;
  input: string;
  expected: string;
  actual: string;
  stderr: string;
}

export interface JudgeRunResponse {
  language: 'python' | 'cpp' | 'rust' | string;
  status: 'AC' | 'WA' | 'RE' | 'TLE' | 'CE' | string;
  compile_error: string | null;
  passed_count: number;
  total_count: number;
  total_runtime_ms: number;
  results: JudgeTestResult[];
}

export interface LspDiagnostic {
  line: number;
  column: number;
  end_line: number;
  end_column: number;
  severity: 'error' | 'warning';
  message: string;
  source: string;
}

export interface LspDiagnosticsResponse {
  diagnostics: LspDiagnostic[];
}

export interface AdminReloadResponse {
  ok: boolean;
  questions: number;
  guides: number;
  blueprints: number;
  warnings: string[];
}

export interface AdminImportRequest {
  kind: 'bank' | 'guide' | 'exam';
  filename: string;
  content: string;
}

export interface AdminImportResponse {
  ok: boolean;
  path: string;
  summary: string;
}

export interface DrillFilterParams {
  module?: string;
  chapter?: string;
  track?: string;
  type?: string;
  tag?: string;
  difficulty?: number | null;
  wrong_only?: boolean;
  bookmarked_only?: boolean;
  weak_sort?: boolean;
  guide_id?: string;
  guide_title?: string;
  ids?: string[];
  playlist_label?: string;
  search?: string;
  shuffle?: boolean;
  limit?: number;
}
