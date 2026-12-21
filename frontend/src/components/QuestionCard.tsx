import { languageLabel } from '../utils/format';
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Bookmark,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Code2,
  Eye,
  EyeOff,
  Flag,
  HelpCircle,
  Layers,
  Lightbulb,
  Loader2,
  MessageSquare,
  RotateCcw,
  Save,
  Smartphone,
  Sparkles,
  StickyNote,
  XCircle,
} from 'lucide-react';
import { api } from '../api';
import type {
  ExamAnswerEntry,
  JudgeRunResponse,
  ModuleStats,
  PerQuestionScore,
  PracticeMode,
  QuestionState,
  QuestionWithState,
  SelfRating,
} from '../types';
import {
  getDifficultyMeta,
  getMasteryMeta,
  MODULE_SHORT_LABELS,
  QUESTION_TYPE_META,
} from '../utils/format';
import { MathMarkdown } from './MathMarkdown';

const MonacoCodeIDE = lazy(() =>
  import('./MonacoCodeIDE').then((m) => ({ default: m.MonacoCodeIDE }))
);

export type QuestionCardMode =
  | 'drill'
  | 'wrong_review'
  | 'weak_review'
  | 'exam_active'
  | 'exam_review';

interface QuestionCardProps {
  question: QuestionWithState;
  modules?: ModuleStats[];
  mode: QuestionCardMode;
  theme: 'dark' | 'light';
  questionNumber?: number;
  totalCount?: number;
  points?: number;
  examAnswer?: ExamAnswerEntry;
  examScore?: PerQuestionScore;
  onExamAnswerChange?: (entry: ExamAnswerEntry) => void;
  onStateChange?: (questionId: string, nextState: QuestionState) => void;
  onOpenGuide: (guideId: string, anchor?: string | null) => void;
  onToast?: (msg: string, tone?: 'success' | 'info' | 'error') => void;
}

function useViewportWidth() {
  const [width, setWidth] = useState<number>(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1280
  );
  useEffect(() => {
    const onResize = () => setWidth(window.innerWidth);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  return width;
}

function normalizeAnswerList(val: unknown): string[] {
  if (Array.isArray(val)) return val.map(String);
  if (typeof val === 'string' && val) return [val];
  return [];
}

function arraysEqualAsSet(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const setA = new Set(a);
  return b.every((x) => setA.has(x));
}

export function QuestionCard({
  question,
  modules,
  mode,
  theme,
  questionNumber,
  totalCount,
  points,
  examAnswer,
  examScore,
  onExamAnswerChange,
  onStateChange,
  onOpenGuide,
  onToast,
}: QuestionCardProps) {
  const viewportWidth = useViewportWidth();
  const isDesktopSplit = question.judge_enabled && viewportWidth >= 1024 && question.type === 'coding';
  const isExamActive = mode === 'exam_active';
  const isExamReview = mode === 'exam_review';
  const isPractice = !isExamActive && !isExamReview;
  const attemptMode: PracticeMode =
    mode === 'wrong_review' ? 'wrong_review' : mode === 'weak_review' ? 'weak_review' : 'drill';

  const startTimeRef = useRef<number>(Date.now());

  // Choice state
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [checkedChoice, setCheckedChoice] = useState(false);
  const [checkedCorrectAnswer, setCheckedCorrectAnswer] = useState<string[] | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Short answer state
  const [checkedRubrics, setCheckedRubrics] = useState<string[]>([]);
  const [draftText, setDraftText] = useState('');
  const courseAnswer = isExamActive && question.type === 'short_answer' && question.tags.includes('academy');
  const [checkDraft, setCheckDraft] = useState(false);
  const [showScratchpad, setShowScratchpad] = useState(false);
  const [showModelAnswer, setShowModelAnswer] = useState(false);
  const [ratedSelf, setRatedSelf] = useState<SelfRating | null>(null);

  // Coding state
  const [codingTab, setCodingTab] = useState<'flashcard' | 'ide'>(() =>
    viewportWidth < 768 ? 'flashcard' : 'ide'
  );
  const [checkedEdgeCases, setCheckedEdgeCases] = useState<number[]>([]);
  const [clozeInputs, setClozeInputs] = useState<Record<string, string>>({});
  const [clozeHintsOpen, setClozeHintsOpen] = useState<Record<string, boolean>>({});
  const [clozeChecked, setClozeChecked] = useState(false);
  const [showRefSolution, setShowRefSolution] = useState(false);
  const [refSolutionLang, setRefSolutionLang] = useState<'python' | 'cpp' | 'rust'>('python');
  const [showDesktopFlashcard, setShowDesktopFlashcard] = useState(false);
  const [showExplanation, setShowExplanation] = useState(false);

  // Personal note state
  const [note, setNote] = useState(question.state.personal_note || '');
  const [noteOpen, setNoteOpen] = useState(Boolean(question.state.personal_note));
  const [noteSaving, setNoteSaving] = useState(false);
  const [noteSavedTick, setNoteSavedTick] = useState(false);
  const noteDirtyRef = useRef(false);

  // Sync when question changes
  useEffect(() => {
    startTimeRef.current = Date.now();
    setCheckedChoice(false);
    setCheckedCorrectAnswer(null);
    setSubmitting(false);
    setRatedSelf(null);
    setShowModelAnswer(isExamReview);
    setCheckDraft(false);
    setShowExplanation(isExamReview);
    setCheckedEdgeCases([]);
    setClozeInputs({});
    setClozeHintsOpen({});
    setClozeChecked(false);
    setShowRefSolution(false);
    setShowDesktopFlashcard(false);
    setNote(question.state.personal_note || '');
    setNoteOpen(Boolean(question.state.personal_note));
    noteDirtyRef.current = false;

    if (question.coding?.languages?.length) {
      setRefSolutionLang(question.coding.languages[0]);
    }

    if (isExamActive || isExamReview) {
      if (question.type === 'single_choice' || question.type === 'multi_choice') {
        setSelectedKeys(normalizeAnswerList(examAnswer?.value));
      } else if (question.type === 'short_answer') {
        const val = (examAnswer?.value || {}) as { checked_rubric?: string[]; draft?: string };
        setCheckedRubrics(Array.isArray(val.checked_rubric) ? val.checked_rubric : []);
        setDraftText(typeof val.draft === 'string' ? val.draft : '');
        setShowScratchpad(true);
        setRatedSelf(examAnswer?.self_rating ?? null);
      } else if (question.type === 'coding') {
        setRatedSelf(examAnswer?.self_rating ?? null);
      }
    } else {
      setSelectedKeys([]);
      setCheckedRubrics([]);
      setDraftText('');
      setShowScratchpad(false);
      setCodingTab(window.innerWidth < 768 ? 'flashcard' : 'ide');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [question.id, mode]);

  // Keep exam selection synced if examAnswer updates externally
  useEffect(() => {
    if (!isExamActive && !isExamReview) return;
    if (question.type === 'single_choice' || question.type === 'multi_choice') {
      setSelectedKeys(normalizeAnswerList(examAnswer?.value));
    }
  }, [examAnswer?.value, isExamActive, isExamReview, question.type]);

  // Debounced note auto-save
  useEffect(() => {
    if (!noteDirtyRef.current || isExamActive) return;
    const timer = setTimeout(() => {
      void savePersonalNote(note);
    }, 900);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [note]);

  const savePersonalNote = async (nextNote: string) => {
    setNoteSaving(true);
    try {
      const updated = await api.patchQuestionState(question.id, { personal_note: nextNote });
      noteDirtyRef.current = false;
      onStateChange?.(question.id, updated);
      setNoteSavedTick(true);
      setTimeout(() => setNoteSavedTick(false), 1600);
    } catch {
      onToast?.('保存笔记失败', 'error');
    } finally {
      setNoteSaving(false);
    }
  };

  const toggleBookmark = async () => {
    try {
      const updated = await api.patchQuestionState(question.id, {
        bookmarked: !question.state.bookmarked,
      });
      onStateChange?.(question.id, updated);
      onToast?.(updated.bookmarked ? '已加入收藏' : '已取消收藏', 'info');
    } catch {
      onToast?.('更新收藏状态失败', 'error');
    }
  };

  const toggleWrongBook = async () => {
    try {
      const updated = await api.patchQuestionState(question.id, {
        in_wrong_book: !question.state.in_wrong_book,
      });
      onStateChange?.(question.id, updated);
      onToast?.(updated.in_wrong_book ? '已加入错题本' : '已移出错题本', 'info');
    } catch {
      onToast?.('更新错题本失败', 'error');
    }
  };

  // Choice logic
  const submitChoiceAttempt = async (keys: string[]) => {
    if (keys.length === 0 || submitting) return;
    setSubmitting(true);
    const elapsed = Math.max(1, Math.round((Date.now() - startTimeRef.current) / 1000));
    try {
      const res = await api.submitAttempt(question.id, {
        mode: attemptMode,
        user_answer: keys,
        time_spent_sec: elapsed,
      });
      setCheckedChoice(true);
      setCheckedCorrectAnswer(res.correct_answer ?? question.answer ?? []);
      setShowExplanation(true);
      onStateChange?.(question.id, res.state);
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : '提交答案失败', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleOptionClick = (key: string) => {
    if (isExamReview) return;
    if (isPractice && checkedChoice) return;

    if (question.type === 'single_choice') {
      const next = [key];
      setSelectedKeys(next);
      if (isExamActive) {
        onExamAnswerChange?.({ ...examAnswer, value: next });
      } else {
        // Instant check in Drill / WrongReview for effortless mobile rhythm
        void submitChoiceAttempt(next);
      }
    } else {
      const exists = selectedKeys.includes(key);
      const next = exists
        ? selectedKeys.filter((k) => k !== key)
        : [...selectedKeys, key].sort();
      setSelectedKeys(next);
      if (isExamActive) {
        onExamAnswerChange?.({ ...examAnswer, value: next });
      }
    }
  };

  const resetChoicePractice = () => {
    setSelectedKeys([]);
    setCheckedChoice(false);
    setCheckedCorrectAnswer(null);
    setShowExplanation(false);
    startTimeRef.current = Date.now();
  };

  // Short answer / Coding self-rating
  const handleSelfRating = async (rating: SelfRating) => {
    setRatedSelf(rating);
    if (isExamActive) {
      onExamAnswerChange?.({
        ...examAnswer,
        value:
          question.type === 'short_answer'
            ? { checked_rubric: checkedRubrics, draft: draftText }
            : examAnswer?.value,
        self_rating: rating,
      });
      return;
    }

    setSubmitting(true);
    const elapsed = Math.max(1, Math.round((Date.now() - startTimeRef.current) / 1000));
    const userPayload =
      question.type === 'short_answer'
        ? { checked_rubric: checkedRubrics, draft: draftText }
        : { cloze: clozeInputs };
    try {
      const res = await api.submitAttempt(question.id, {
        mode: attemptMode,
        user_answer: userPayload,
        self_rating: rating,
        time_spent_sec: elapsed,
      });
      onStateChange?.(question.id, res.state);
      const labels: Record<SelfRating, string> = {
        again: '已记为「不会 / 重练」并加入错题本',
        hard: '已记为「模糊」并加入错题本',
        good: '已记为「稳过 / 已掌握」',
      };
      onToast?.(labels[rating], rating === 'good' ? 'success' : 'info');
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : '提交自评失败', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleJudgeResult = async (
    res: JudgeRunResponse,
    lang: 'python' | 'cpp' | 'rust',
    code: string,
    isSubmit: boolean
  ) => {
    if (!isSubmit) return;
    const passedAll = res.status === 'AC' && res.passed_count === res.total_count && res.total_count > 0;
    if (isExamActive) {
      onExamAnswerChange?.({
        ...examAnswer,
        value: { code, language: lang, passed_all: passedAll },
        self_rating: passedAll ? 'good' : 'again',
      });
      return;
    }

    if (isSubmit && passedAll && isPractice) {
      const elapsed = Math.max(1, Math.round((Date.now() - startTimeRef.current) / 1000));
      try {
        const attemptRes = await api.submitAttempt(question.id, {
          mode: attemptMode,
          user_answer: { code, language: lang, passed_all: true },
          self_rating: 'good',
          time_spent_sec: elapsed,
        });
        setRatedSelf('good');
        onStateChange?.(question.id, attemptRes.state);
        onToast?.('全部测试用例 AC！已自动记录掌握进度', 'success');
      } catch {
        // silent fallback
      }
    }
  };

  // Rubric weight calculation
  const rubricStats = useMemo(() => {
    const pts = question.rubric_points ?? [];
    const total = pts.reduce((acc, p) => acc + (p.weight || 0), 0);
    const covered = pts
      .filter((p) => checkedRubrics.includes(p.id))
      .reduce((acc, p) => acc + (p.weight || 0), 0);
    const pct = total > 0 ? Math.round((covered / total) * 100) : 0;
    return { total, covered, pct };
  }, [question.rubric_points, checkedRubrics]);

  // Effective answer keys for choice rendering
  const effectiveCorrectAnswer = isExamReview
    ? examScore?.correct_display_answer ?? question.answer ?? []
    : checkedCorrectAnswer ?? question.answer ?? [];

  const showChoiceFeedback = (isPractice && checkedChoice) || isExamReview;
  const choiceIsCorrect =
    showChoiceFeedback && arraysEqualAsSet(selectedKeys, effectiveCorrectAnswer);

  const typeMeta = QUESTION_TYPE_META[question.type];
  const diffMeta = getDifficultyMeta(question.difficulty);
  const masteryMeta = getMasteryMeta(question.state.mastery);
  const moduleObj = useMemo(
    () => modules?.find((m) => m.id === question.module),
    [modules, question.module]
  );
  const moduleLabel =
    moduleObj?.short_name || MODULE_SHORT_LABELS[question.module] || question.module;
  const chapterLabel = useMemo(() => {
    if (!question.chapter) return null;
    const ch =
      moduleObj?.chapter_stats?.find((c) => c.id === question.chapter) ||
      moduleObj?.syllabus?.find((c) => c.id === question.chapter);
    return ch ? ch.title : question.chapter;
  }, [moduleObj, question.chapter]);

  // Code Cloze renderer
  const renderCodeCloze = () => {
    const cloze = question.flashcard?.code_cloze;
    if (!cloze) return null;
    const blankMap = new Map(cloze.blanks.map((b) => [b.id, b]));
    const parts = cloze.template.split(/(___[A-Za-z0-9_]+___)/g);

    const checkBlankCorrect = (id: string) => {
      const expected = (blankMap.get(id)?.answer ?? '').replace(/\s+/g, '');
      const actual = (clozeInputs[id] ?? '').replace(/\s+/g, '');
      return expected.length > 0 && actual === expected;
    };

    const revealAll = () => {
      const filled: Record<string, string> = {};
      for (const b of cloze.blanks) {
        filled[b.id] = b.answer;
      }
      setClozeInputs(filled);
      setClozeChecked(true);
    };

    return (
      <div className="rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-900 text-slate-100 overflow-hidden">
        <div className="px-3.5 py-2 bg-slate-800/90 border-b border-slate-700/70 flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold text-emerald-300 flex items-center gap-1.5">
            <Code2 className="w-3.5 h-3.5" />
            关键代码填空 ({cloze.language})
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setClozeChecked(true)}
              className="px-2.5 py-1 rounded-md text-xs font-semibold bg-emerald-500 text-slate-950 hover:bg-emerald-400 cursor-pointer"
            >
              检查填空
            </button>
            <button
              type="button"
              onClick={revealAll}
              className="px-2.5 py-1 rounded-md text-xs font-medium bg-slate-700 text-slate-200 hover:bg-slate-600 cursor-pointer"
            >
              显示答案
            </button>
            <button
              type="button"
              onClick={() => {
                setClozeInputs({});
                setClozeChecked(false);
              }}
              className="p-1 rounded-md text-slate-400 hover:text-white cursor-pointer"
              title="清空"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="p-3.5 overflow-x-auto">
          <pre className="text-[13px] leading-7 font-mono whitespace-pre m-0">
            {parts.map((part, idx) => {
              const m = /^___([A-Za-z0-9_]+)___$/.exec(part);
              if (!m) {
                return <span key={idx}>{part}</span>;
              }
              const blankId = m[1];
              const blankDef = blankMap.get(blankId);
              const val = clozeInputs[blankId] ?? '';
              const ok = clozeChecked ? checkBlankCorrect(blankId) : null;
              const widthCh = Math.max(12, Math.min(36, (blankDef?.answer.length ?? 10) + 4));

              return (
                <span key={idx} className="inline-flex items-center align-middle mx-0.5">
                  <input
                    type="text"
                    value={val}
                    onChange={(e) => {
                      setClozeInputs((prev) => ({ ...prev, [blankId]: e.target.value }));
                      if (clozeChecked) setClozeChecked(false);
                    }}
                    placeholder={blankId}
                    style={{ width: `${widthCh}ch` }}
                    className={`px-2 py-0.5 rounded-md font-mono text-xs border focus:outline-none focus:ring-2 transition-colors ${
                      ok === true
                        ? 'bg-emerald-950/90 border-emerald-400 text-emerald-200 focus:ring-emerald-400/40'
                        : ok === false
                          ? 'bg-rose-950/90 border-rose-400 text-rose-200 focus:ring-rose-400/40'
                          : 'bg-slate-800 border-sky-400/60 text-sky-100 focus:ring-sky-400/40'
                    }`}
                  />
                </span>
              );
            })}
          </pre>
        </div>

        {/* Hints Strip */}
        {cloze.blanks.length > 0 && (
          <div className="px-3.5 py-2.5 bg-slate-950/60 border-t border-slate-800 space-y-1.5">
            {cloze.blanks.map((b) => {
              const open = Boolean(clozeHintsOpen[b.id]);
              const ok = clozeChecked ? checkBlankCorrect(b.id) : null;
              return (
                <div key={b.id} className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-slate-800 text-sky-300">
                    {b.id}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setClozeHintsOpen((prev) => ({ ...prev, [b.id]: !prev[b.id] }))
                    }
                    className="inline-flex items-center gap-1 text-slate-400 hover:text-amber-300 cursor-pointer"
                  >
                    <HelpCircle className="w-3 h-3" />
                    {open ? '隐藏提示' : '查看提示'}
                  </button>
                  {open && <span className="text-amber-200/90">{b.hint}</span>}
                  {ok === false && (
                    <span className="ml-auto font-mono text-rose-300">
                      参考: <code className="text-emerald-300">{b.answer}</code>
                    </span>
                  )}
                  {ok === true && (
                    <span className="ml-auto text-emerald-400 inline-flex items-center gap-1">
                      <Check className="w-3 h-3" /> 正确
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  // Flashcard Panel (shared between Mobile Tab 1 and Desktop collapsible drawer)
  const renderFlashcardPanel = () => {
    const fc = question.flashcard;
    const coding = question.coding;
    return (
      <div className="space-y-4">
        {fc && (
          <>
            {/* Approach & Complexity */}
            <div className="p-4 rounded-2xl border border-emerald-500/25 bg-emerald-500/[0.05] dark:bg-emerald-500/[0.07] space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-emerald-700 dark:text-emerald-300">
                  <Lightbulb className="w-4 h-4" />
                  核心思路速记
                </span>
                {fc.complexity && (
                  <div className="px-2.5 py-1 rounded-lg bg-white/80 dark:bg-slate-900/80 border border-emerald-500/25 text-xs">
                    <MathMarkdown content={fc.complexity} compact />
                  </div>
                )}
              </div>
              <MathMarkdown content={fc.approach} compact />
            </div>

            {/* Edge Cases Checklist */}
            {fc.edge_cases && fc.edge_cases.length > 0 && (
              <div className="p-4 rounded-2xl border border-amber-500/25 bg-amber-500/[0.04] dark:bg-amber-500/[0.06] space-y-2">
                <div className="text-xs font-bold text-amber-700 dark:text-amber-300 flex items-center gap-1.5">
                  <AlertCircle className="w-4 h-4" />
                  边界条件自检清单（点击勾选）
                </div>
                <div className="space-y-1.5">
                  {fc.edge_cases.map((ec, idx) => {
                    const checked = checkedEdgeCases.includes(idx);
                    return (
                      <button
                        key={idx}
                        type="button"
                        onClick={() =>
                          setCheckedEdgeCases((prev) =>
                            prev.includes(idx) ? prev.filter((x) => x !== idx) : [...prev, idx]
                          )
                        }
                        className={`w-full text-left flex items-start gap-2.5 p-2 rounded-xl border transition-colors cursor-pointer ${
                          checked
                            ? 'bg-emerald-500/10 border-emerald-500/30 text-slate-600 dark:text-slate-300'
                            : 'bg-white/70 dark:bg-slate-900/60 border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200'
                        }`}
                      >
                        <div
                          className={`mt-0.5 w-4 h-4 rounded flex items-center justify-center shrink-0 border ${
                            checked
                              ? 'bg-emerald-500 border-emerald-500 text-slate-950'
                              : 'border-slate-400 dark:border-slate-600'
                          }`}
                        >
                          {checked && <Check className="w-3 h-3 stroke-[3]" />}
                        </div>
                        <div className="text-xs leading-relaxed flex-1">
                          <MathMarkdown content={ec} compact />
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Code Cloze */}
            {renderCodeCloze()}
          </>
        )}

        {/* Collapsible Reference Solution */}
        {coding?.solution && !isExamActive && (
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
            <button
              type="button"
              onClick={() => setShowRefSolution((v) => !v)}
              className="w-full px-4 py-3 bg-slate-50 dark:bg-slate-900/80 flex items-center justify-between text-sm font-semibold text-slate-800 dark:text-slate-200 cursor-pointer"
            >
              <span className="inline-flex items-center gap-2">
                {showRefSolution ? <EyeOff className="w-4 h-4 text-violet-500" /> : <Eye className="w-4 h-4 text-violet-500" />}
                参考题解代码
              </span>
              {showRefSolution ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </button>
            {showRefSolution && (
              <div className="p-3 bg-white dark:bg-[#0b1120] border-t border-slate-200 dark:border-slate-800 space-y-2">
                <div className="flex gap-1.5">
                  {(['python', 'cpp', 'rust'] as const)
                    .filter((l) => Boolean(coding.solution?.[l]))
                    .map((l) => (
                      <button
                        key={l}
                        type="button"
                        onClick={() => setRefSolutionLang(l)}
                        className={`px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                          refSolutionLang === l
                            ? 'bg-violet-500/20 text-violet-700 dark:text-violet-300 border border-violet-500/35'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-500'
                        }`}
                      >
                        {languageLabel[l]}
                      </button>
                    ))}
                </div>
                <MathMarkdown
                  content={`\`\`\`${refSolutionLang}\n${coding.solution[refSolutionLang] || ''}\n\`\`\``}
                />
              </div>
            )}
          </div>
        )}

        {/* 3-Button Self Rating */}
        {!isExamReview && renderSelfRatingBar()}
      </div>
    );
  };

  // Shared 3-Button Self Rating Bar
  const renderSelfRatingBar = () => (
    <div className="p-3.5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/60 space-y-2.5">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
          {isExamActive ? '自评掌握度（用于模拟估分）' : '完成自检后给本题打分'}
        </span>
        {ratedSelf && (
          <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
            已评分 ✓
          </span>
        )}
      </div>
      <div className="grid grid-cols-3 gap-2">
        <button
          type="button"
          disabled={submitting}
          onClick={() => handleSelfRating('again')}
          className={`py-2.5 px-2 rounded-xl text-xs font-semibold border transition-all cursor-pointer active:scale-[0.98] ${
            ratedSelf === 'again'
              ? 'bg-rose-500 text-white border-rose-400 shadow-sm shadow-rose-500/25'
              : 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/25 hover:bg-rose-500/20'
          }`}
        >
          不会 / 重练
        </button>
        <button
          type="button"
          disabled={submitting}
          onClick={() => handleSelfRating('hard')}
          className={`py-2.5 px-2 rounded-xl text-xs font-semibold border transition-all cursor-pointer active:scale-[0.98] ${
            ratedSelf === 'hard'
              ? 'bg-amber-500 text-slate-950 border-amber-400 shadow-sm shadow-amber-500/25'
              : 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/25 hover:bg-amber-500/20'
          }`}
        >
          模糊 / 入错题
        </button>
        <button
          type="button"
          disabled={submitting}
          onClick={() => handleSelfRating('good')}
          className={`py-2.5 px-2 rounded-xl text-xs font-semibold border transition-all cursor-pointer active:scale-[0.98] ${
            ratedSelf === 'good'
              ? 'bg-emerald-500 text-slate-950 border-emerald-400 shadow-sm shadow-emerald-500/25'
              : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/25 hover:bg-emerald-500/20'
          }`}
        >
          稳过 / 已掌握
        </button>
      </div>
    </div>
  );

  // Header metadata + Guide Pills
  const renderCardHeader = () => (
    <div className="space-y-3 pb-4 border-b border-slate-200/80 dark:border-slate-800/80">
      <div className="flex flex-wrap items-center gap-1.5">
        {questionNumber !== undefined && (
          <span className="px-2 py-0.5 rounded-md bg-slate-900 dark:bg-slate-800 text-white text-xs font-bold tabular-nums">
            #{questionNumber}
            {totalCount ? `/${totalCount}` : ''}
          </span>
        )}
        <span className={`px-2 py-0.5 rounded-md text-xs font-semibold border ${typeMeta.badgeClass}`}>
          {typeMeta.label}
        </span>
        <span className={`px-2 py-0.5 rounded-md text-xs font-medium border ${diffMeta.badgeClass}`}>
          {diffMeta.stars} {diffMeta.label}
        </span>
        <span className="px-2 py-0.5 rounded-md text-xs font-medium bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
          {moduleLabel}
        </span>
        {chapterLabel && (
          <span
            title={`主线章节：${chapterLabel}`}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-medium bg-sky-500/12 text-sky-700 dark:text-sky-300 border border-sky-500/25 max-w-[220px]"
          >
            <Layers className="w-3 h-3 shrink-0 opacity-80" />
            <span className="truncate">{chapterLabel}</span>
          </span>
        )}
        {points !== undefined && (
          <span className="px-2 py-0.5 rounded-md text-xs font-semibold bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/25 tabular-nums">
            {points} 分
          </span>
        )}
        {!isExamActive && (
          <span className={`px-2 py-0.5 rounded-md text-xs font-medium border ${masteryMeta.badgeClass}`}>
            {masteryMeta.label}
          </span>
        )}
        {isExamReview && examScore && (
          <span
            className={`px-2.5 py-0.5 rounded-md text-xs font-bold border tabular-nums ${
              examScore.earned >= examScore.max
                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                : examScore.earned > 0
                  ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30'
                  : 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30'
            }`}
          >
            得分 {examScore.earned} / {examScore.max}
          </span>
        )}

        {/* Right Quick Action Icons */}
        <div className="ml-auto flex items-center gap-1">
          {isExamActive && (
            <button
              type="button"
              onClick={() =>
                onExamAnswerChange?.({
                  ...examAnswer,
                  flagged: !examAnswer?.flagged,
                })
              }
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                examAnswer?.flagged
                  ? 'bg-amber-500/20 text-amber-600 dark:text-amber-300 border-amber-500/40'
                  : 'bg-slate-100 dark:bg-slate-800/80 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-700'
              }`}
            >
              <Flag className="w-3.5 h-3.5" />
              {examAnswer?.flagged ? '已标记' : '标记'}
            </button>
          )}

          {!isExamActive && (
            <>
              <button
                type="button"
                onClick={toggleBookmark}
                className={`p-2 rounded-xl border transition-colors cursor-pointer ${
                  question.state.bookmarked
                    ? 'bg-amber-500/15 text-amber-500 border-amber-500/35'
                    : 'bg-slate-100/80 dark:bg-slate-800/70 text-slate-400 hover:text-amber-400 border-slate-200 dark:border-slate-700/80'
                }`}
                title={question.state.bookmarked ? '取消收藏' : '加入收藏'}
              >
                <Bookmark
                  className="w-4 h-4"
                  fill={question.state.bookmarked ? 'currentColor' : 'none'}
                />
              </button>

              <button
                type="button"
                onClick={toggleWrongBook}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                  question.state.in_wrong_book
                    ? 'bg-rose-500/15 text-rose-600 dark:text-rose-300 border-rose-500/35'
                    : 'bg-slate-100/80 dark:bg-slate-800/70 text-slate-500 dark:text-slate-400 hover:text-rose-400 border-slate-200 dark:border-slate-700/80'
                }`}
                title={question.state.in_wrong_book ? '移出错题本' : '加入错题本'}
              >
                <AlertCircle className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">
                  {question.state.in_wrong_book ? '在错题本' : '加错题'}
                </span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Title */}
      <h2 className="text-base md:text-lg font-bold text-slate-900 dark:text-white leading-snug">
        {question.title}
      </h2>

      {/* Tags + Linked Guide Pills */}
      <div className="flex flex-wrap items-center gap-1.5">
        {question.tags?.map((tag) => (
          <span
            key={tag}
            className="px-2 py-0.5 rounded-md text-[11px] bg-slate-100 dark:bg-slate-800/80 text-slate-500 dark:text-slate-400"
          >
            #{tag}
          </span>
        ))}

        {/* Linked Study Guide Pills (hidden during active closed-book exam!) */}
        {!isExamActive &&
          question.resolved_guides?.map((g, i) => (
            <button
              key={`${g.id}-${g.anchor || i}`}
              type="button"
              onClick={() => onOpenGuide(g.id, g.anchor)}
              className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-sky-500/12 text-sky-700 dark:text-sky-300 border border-sky-500/25 hover:bg-sky-500/22 transition-colors cursor-pointer"
            >
              <BookOpen className="w-3 h-3 shrink-0" />
              <span className="truncate max-w-[200px]">{g.title}</span>
              {g.anchor && <span className="opacity-70">#{g.anchor}</span>}
            </button>
          ))}
      </div>
    </div>
  );

  // Personal Note Box (shown outside active exam)
  const renderPersonalNote = () => {
    if (isExamActive) return null;
    return (
      <div className="pt-3 border-t border-slate-200/80 dark:border-slate-800/80">
        <button
          type="button"
          onClick={() => setNoteOpen((v) => !v)}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
        >
          <StickyNote className="w-3.5 h-3.5 text-amber-500" />
          个人笔记 / 易错反思
          {note.trim() && !noteOpen && (
            <span className="px-1.5 py-0.2 rounded bg-amber-500/15 text-amber-600 dark:text-amber-300 text-[10px]">
              已有笔记
            </span>
          )}
          {noteOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
        </button>

        {noteOpen && (
          <div className="mt-2 space-y-2">
            <textarea
              value={note}
              onChange={(e) => {
                setNote(e.target.value);
                noteDirtyRef.current = true;
              }}
              rows={3}
              placeholder="记录本题的秒杀口诀、边界陷阱或自己的易错点（支持手机语音输入，自动保存）..."
              className="w-full rounded-xl bg-slate-50 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-700/80 p-3 text-sm text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
            />
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-400">
                {noteSaving ? '保存中...' : noteSavedTick ? '已同步到本机题库 ✓' : '停止输入自动保存'}
              </span>
              <button
                type="button"
                disabled={noteSaving}
                onClick={() => savePersonalNote(note)}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg font-semibold bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-emerald-500/20 hover:text-emerald-600 dark:hover:text-emerald-300 transition-colors cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                保存笔记
              </button>
            </div>
          </div>
        )}
      </div>
    );
  };

  // Explanation box
  const renderExplanation = () => {
    if (isExamActive || !question.explanation) return null;
    if (!showExplanation && question.type !== 'short_answer') return null;

    return (
      <div className="p-4 rounded-2xl border border-sky-500/25 bg-sky-500/[0.05] dark:bg-sky-500/[0.07] space-y-2">
        <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-sky-700 dark:text-sky-300">
          <Sparkles className="w-4 h-4" />
          详细解析
        </div>
        <MathMarkdown content={question.explanation} />
      </div>
    );
  };

  // ---- DESKTOP LEETCODE SPLIT-PANE FOR CODING QUESTIONS (>= 1024px) ----
  if (isDesktopSplit) {
    const existingExamCode =
      (examAnswer?.value as { code?: string; language?: 'python' | 'cpp' | 'rust' } | undefined) || undefined;

    return (
      <div className="grid grid-cols-12 gap-4 items-start">
        {/* Left Pane: Problem Description + Sample Cases + Flashcard Hints + Notes */}
        <div className="col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 shadow-sm max-h-[calc(100vh-11rem)] overflow-y-auto space-y-4">
          {renderCardHeader()}

          {/* Problem Statement */}
          <MathMarkdown content={question.prompt} />

          {/* Sample I/O summary */}
          {question.coding?.test_cases && question.coding.test_cases.filter((t) => !t.hidden).length > 0 && (
            <div className="space-y-2.5 pt-2">
              <div className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                公开样例（{question.coding.io_mode || 'stdin/stdout'}）
              </div>
              {question.coding.test_cases
                .filter((t) => !t.hidden)
                .slice(0, 3)
                .map((tc, i) => (
                  <div
                    key={i}
                    className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70 p-3 space-y-2 text-xs"
                  >
                    <div className="font-semibold text-slate-600 dark:text-slate-300">
                      样例 {i + 1} {tc.note ? `· ${tc.note}` : ''}
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <span className="text-[10px] text-slate-400 block mb-0.5">输入</span>
                        <pre className="p-2 rounded-lg bg-white dark:bg-slate-950 font-mono text-slate-800 dark:text-slate-200 overflow-x-auto m-0">
                          {tc.input}
                        </pre>
                      </div>
                      <div>
                        <span className="text-[10px] text-slate-400 block mb-0.5">输出</span>
                        <pre className="p-2 rounded-lg bg-white dark:bg-slate-950 font-mono text-emerald-700 dark:text-emerald-300 overflow-x-auto m-0">
                          {tc.expected}
                        </pre>
                      </div>
                    </div>
                  </div>
                ))}
            </div>
          )}

          {/* Collapsible Flashcard / Approach / Code Cloze on Desktop */}
          {!isExamActive && (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
              <button
                type="button"
                onClick={() => setShowDesktopFlashcard((v) => !v)}
                className="w-full px-4 py-2.5 bg-slate-50 dark:bg-slate-900/70 flex items-center justify-between text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800/80"
              >
                <span className="inline-flex items-center gap-1.5">
                  <Lightbulb className="w-4 h-4 text-amber-500" />
                  思路闪卡 / 边界检查 / 关键代码填空
                </span>
                {showDesktopFlashcard ? (
                  <ChevronUp className="w-4 h-4" />
                ) : (
                  <ChevronDown className="w-4 h-4" />
                )}
              </button>
              {showDesktopFlashcard && (
                <div className="p-4 border-t border-slate-200 dark:border-slate-800">
                  {renderFlashcardPanel()}
                </div>
              )}
            </div>
          )}

          {/* Explanation toggle on desktop coding */}
          {!isExamActive && question.explanation && (
            <div>
              <button
                type="button"
                onClick={() => setShowExplanation((v) => !v)}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-600 dark:text-sky-400 hover:underline cursor-pointer mb-2"
              >
                <Sparkles className="w-3.5 h-3.5" />
                {showExplanation ? '收起题解分析' : '展开详细解析'}
              </button>
              {showExplanation && renderExplanation()}
            </div>
          )}

          {renderPersonalNote()}
        </div>

        {/* Right Pane: LeetCode Monaco IDE */}
        <div className="col-span-7 sticky top-4">
          <Suspense
            fallback={
              <div className="h-[calc(100vh-11rem)] min-h-[580px] rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d1424] flex flex-col items-center justify-center gap-2.5 text-slate-400 text-sm">
                <Loader2 className="w-6 h-6 animate-spin text-emerald-500" />
                <span>正在加载 LeetCode 代码编辑器 (Monaco)...</span>
              </div>
            }
          >
            <MonacoCodeIDE
              question={question}
              theme={theme}
              isExamActive={isExamActive}
              initialCode={existingExamCode?.code}
              initialLanguage={existingExamCode?.language}
              heightClass="h-[calc(100vh-11rem)] min-h-[580px]"
              onCodeChange={(lang, code) => {
                if (isExamActive) {
                  onExamAnswerChange?.({
                    ...examAnswer,
                    value: { code, language: lang, passed_all: false }, self_rating: null,
                  });
                }
              }}
              onJudgeResult={handleJudgeResult}
            />
          </Suspense>
        </div>
      </div>
    );
  }

  // ---- STANDARD SINGLE-COLUMN RESPONSIVE CARD (All Choice/ShortAnswer + Mobile/Tablet Coding) ----
  const existingExamCode =
    (examAnswer?.value as { code?: string; language?: 'python' | 'cpp' | 'rust' } | undefined) || undefined;

  return (
    <div className="rounded-2xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#111827] p-4 sm:p-6 shadow-sm space-y-5">
      {renderCardHeader()}

      {/* Prompt */}
      <MathMarkdown content={question.prompt} />

      {/* SINGLE CHOICE / MULTI CHOICE */}
      {(question.type === 'single_choice' || question.type === 'multi_choice') && (
        <div className="space-y-3">
          {question.type === 'multi_choice' && !showChoiceFeedback && (
            <div className="text-xs font-medium text-violet-600 dark:text-violet-300">
              多选题：请选择所有正确选项，选完后点击下方确认按钮。
            </div>
          )}

          <div className="space-y-2.5">
            {question.options?.map((opt) => {
              const isSelected = selectedKeys.includes(opt.key);
              const isCorrectKey = effectiveCorrectAnswer.includes(opt.key);

              let containerClass =
                'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 hover:border-sky-500/50 dark:hover:border-sky-400/50';
              let badgeClass =
                'bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-300';
              let statusLabel: string | null = null;

              if (showChoiceFeedback) {
                if (isSelected && isCorrectKey) {
                  containerClass =
                    'border-emerald-500/60 bg-emerald-500/12 dark:bg-emerald-500/15 ring-1 ring-emerald-500/30';
                  badgeClass = 'bg-emerald-500 text-slate-950';
                  statusLabel = '选对';
                } else if (isSelected && !isCorrectKey) {
                  containerClass =
                    'border-rose-500/60 bg-rose-500/12 dark:bg-rose-500/15 ring-1 ring-rose-500/30';
                  badgeClass = 'bg-rose-500 text-white';
                  statusLabel = '误选';
                } else if (!isSelected && isCorrectKey) {
                  containerClass =
                    'border-amber-500/60 bg-amber-500/12 dark:bg-amber-500/15 ring-1 ring-amber-500/25';
                  badgeClass = 'bg-amber-500 text-slate-950';
                  statusLabel = question.type === 'multi_choice' ? '漏选' : '正确答案';
                } else {
                  containerClass =
                    'border-slate-200/70 dark:border-slate-800/70 bg-slate-50/40 dark:bg-slate-900/30 opacity-65';
                }
              } else if (isSelected) {
                containerClass =
                  'border-sky-500 bg-sky-500/12 dark:bg-sky-500/15 ring-1 ring-sky-500/35';
                badgeClass = 'bg-sky-500 text-slate-950';
              }

              return (
                <button
                  key={opt.key}
                  type="button"
                  disabled={submitting || isExamReview}
                  onClick={() => handleOptionClick(opt.key)}
                  className={`w-full min-h-[54px] text-left px-3.5 py-3 rounded-xl border transition-all flex items-start gap-3 active:scale-[0.995] ${
                    isExamReview ? 'cursor-default' : 'cursor-pointer'
                  } ${containerClass}`}
                >
                  <span
                    className={`w-7 h-7 rounded-lg text-xs font-bold flex items-center justify-center shrink-0 mt-0.5 transition-colors ${badgeClass}`}
                  >
                    {opt.key}
                  </span>
                  <div className="flex-1 min-w-0 pt-0.5">
                    <MathMarkdown content={opt.text} compact />
                  </div>
                  {statusLabel && (
                    <span
                      className={`text-[11px] font-bold px-2 py-0.5 rounded-md shrink-0 self-center ${
                        statusLabel === '选对'
                          ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                          : statusLabel === '误选'
                            ? 'bg-rose-500/20 text-rose-700 dark:text-rose-300'
                            : 'bg-amber-500/20 text-amber-700 dark:text-amber-300'
                      }`}
                    >
                      {statusLabel}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Multi-choice submit button in Practice mode */}
          {isPractice && question.type === 'multi_choice' && !checkedChoice && (
            <button
              type="button"
              disabled={selectedKeys.length === 0 || submitting}
              onClick={() => submitChoiceAttempt(selectedKeys)}
              className="w-full py-3 rounded-xl font-semibold text-sm bg-emerald-500 text-slate-950 hover:bg-emerald-400 disabled:opacity-40 shadow-sm shadow-emerald-500/20 transition-all cursor-pointer flex items-center justify-center gap-2"
            >
              {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
              提交判定（已选 {selectedKeys.join(', ') || '0 项'}）
            </button>
          )}

          {/* Feedback Result Banner */}
          {showChoiceFeedback && (
            <div
              className={`p-3.5 rounded-xl border flex flex-wrap items-center justify-between gap-2 ${
                choiceIsCorrect
                  ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                  : 'border-rose-500/35 bg-rose-500/10 text-rose-700 dark:text-rose-300'
              }`}
            >
              <div className="flex items-center gap-2 text-sm font-semibold">
                {choiceIsCorrect ? (
                  <>
                    <CheckCircle2 className="w-5 h-5 shrink-0" />
                    <span>回答正确！答案：{effectiveCorrectAnswer.join(', ')}</span>
                  </>
                ) : (
                  <>
                    <XCircle className="w-5 h-5 shrink-0" />
                    <span>
                      回答有误 · 你的选择：{selectedKeys.join(', ') || '未作答'} · 正确答案：
                      {effectiveCorrectAnswer.join(', ')}
                    </span>
                  </>
                )}
              </div>
              {isPractice && (
                <button
                  type="button"
                  onClick={resetChoicePractice}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold bg-white/80 dark:bg-slate-900/80 text-slate-700 dark:text-slate-200 hover:bg-white cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  重做本题
                </button>
              )}
            </div>
          )}

          {renderExplanation()}
        </div>
      )}

      {/* SHORT ANSWER */}
      {question.type === 'short_answer' && (
        <div className="space-y-4">
          {/* Collapsible Scratchpad */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
            <button
              type="button"
              onClick={() => setShowScratchpad((v) => !v)}
              className="w-full px-4 py-2.5 bg-slate-50 dark:bg-slate-900/70 flex items-center justify-between text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
            >
              <span className="inline-flex items-center gap-1.5">
                <MessageSquare className="w-4 h-4 text-sky-500" />
                作答草稿框（支持手机语音听写 / 分点速记）
              </span>
              {showScratchpad ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </button>
            {showScratchpad && (
              <div className="p-3 bg-white dark:bg-[#0d1424]">
                <textarea
                  value={draftText}
                  readOnly={isExamReview}
                  onChange={(e) => {
                    const next = e.target.value;
                    setDraftText(next);
                    if (courseAnswer) {
                      setCheckedRubrics([]);
                      setCheckDraft(false);
                    }
                    if (isExamActive) {
                      onExamAnswerChange?.({
                        ...examAnswer,
                        value: { checked_rubric: courseAnswer ? [] : checkedRubrics, draft: next },
                      });
                    }
                  }}
                  rows={5}
                  placeholder="先分点写出你的排查思路 / 优先级排序 / 预防方案..."
                  className="w-full rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 p-3 text-sm text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500/40"
                />
              </div>
            )}
          </div>

          {courseAnswer && !checkDraft && checkedRubrics.length === 0 && (
            <button disabled={!draftText.trim()} type="button" onClick={() => setCheckDraft(true)}
              className="w-full rounded-xl p-3 text-sm bg-teal-700 text-white disabled:opacity-50">
              {draftText.trim() ? '写完了，展开评分要点并逐项自评' : '请先在草稿框写出推导，再自评'}
            </button>
          )}
          {(!isExamActive || (courseAnswer && (checkDraft || checkedRubrics.length > 0))) && question.rubric_points && question.rubric_points.length > 0 && (
            <div className="p-4 rounded-2xl border border-amber-500/25 bg-amber-500/[0.04] dark:bg-amber-500/[0.06] space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-amber-700 dark:text-amber-300 flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4" />
                  得分要点自检清单
                </span>
                <span className="text-xs font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                  已覆盖 {rubricStats.pct}% ({rubricStats.covered}/{rubricStats.total})
                </span>
              </div>

              <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-amber-400 to-emerald-400 transition-all duration-300"
                  style={{ width: `${rubricStats.pct}%` }}
                />
              </div>

              <div className="space-y-2">
                {question.rubric_points.map((rp) => {
                  const checked = checkedRubrics.includes(rp.id);
                  return (
                    <button
                      key={rp.id}
                      type="button"
                      onClick={() => {
                        const next = checked
                          ? checkedRubrics.filter((id) => id !== rp.id)
                          : [...checkedRubrics, rp.id];
                        setCheckedRubrics(next);
                        if (courseAnswer) {
                          setCheckDraft(true);
                          onExamAnswerChange?.({
                            ...examAnswer, self_rating: null,
                            value: { checked_rubric: next, draft: draftText },
                          });
                        }
                      }}
                      className={`w-full text-left flex items-start gap-2.5 p-2.5 rounded-xl border transition-colors cursor-pointer ${
                        checked
                          ? 'bg-emerald-500/12 border-emerald-500/35'
                          : 'bg-white/80 dark:bg-slate-900/70 border-slate-200 dark:border-slate-800'
                      }`}
                    >
                      <div
                        className={`mt-0.5 w-4 h-4 rounded flex items-center justify-center shrink-0 border ${
                          checked
                            ? 'bg-emerald-500 border-emerald-500 text-slate-950'
                            : 'border-slate-400 dark:border-slate-600'
                        }`}
                      >
                        {checked && <Check className="w-3 h-3 stroke-[3]" />}
                      </div>
                      <div className="text-sm text-slate-800 dark:text-slate-200 flex-1 min-w-0 leading-snug">
                        <MathMarkdown content={rp.text} compact />
                      </div>
                      <span className="text-[11px] font-bold tabular-nums px-1.5 py-0.5 rounded bg-slate-200/80 dark:bg-slate-800 text-slate-600 dark:text-slate-300 shrink-0">
                        {rp.weight}%
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Reference Answer & Explanation Toggle */}
          {!isExamActive && (
            <>
              <button
                type="button"
                onClick={() => setShowModelAnswer((v) => !v)}
                className="w-full py-2.5 px-4 rounded-xl border border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300 hover:bg-sky-500/15 font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                {showModelAnswer ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                {showModelAnswer ? '收起参考答案与解析' : '展开参考答案与解析'}
              </button>

              {showModelAnswer && (
                <div className="space-y-3">
                  {question.model_answer && (
                    <div className="p-4 rounded-2xl border border-emerald-500/25 bg-emerald-500/[0.05] dark:bg-emerald-500/[0.07] space-y-2">
                      <div className="text-xs font-bold uppercase tracking-wide text-emerald-700 dark:text-emerald-300">
                        参考答案
                      </div>
                      <MathMarkdown content={question.model_answer} />
                    </div>
                  )}
                  {question.explanation && (
                    <div className="p-4 rounded-2xl border border-sky-500/25 bg-sky-500/[0.05] dark:bg-sky-500/[0.07] space-y-2">
                      <div className="text-xs font-bold uppercase tracking-wide text-sky-700 dark:text-sky-300">
                        详细解析
                      </div>
                      <MathMarkdown content={question.explanation} />
                    </div>
                  )}
                </div>
              )}
            </>
          )}

          {!isExamReview && !courseAnswer && renderSelfRatingBar()}
        </div>
      )}

      {/* CODING (Mobile / Tablet Dual-Mode Tabs) */}
      {question.type === 'coding' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setCodingTab('flashcard')}
              className={`py-2 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                (!question.judge_enabled || codingTab === 'flashcard')
                  ? 'bg-white dark:bg-slate-800 text-emerald-600 dark:text-emerald-300 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <Smartphone className="w-3.5 h-3.5" />
              手机闪卡 & 填空
            </button>
            <button
              type="button"
              disabled={!question.judge_enabled}
              onClick={() => setCodingTab('ide')}
              className={`py-2 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                codingTab === 'ide'
                  ? 'bg-white dark:bg-slate-800 text-sky-600 dark:text-sky-300 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <Code2 className="w-3.5 h-3.5" />
              {question.judge_enabled ? '代码编辑 & 判题' : '本地判题已关闭'}
            </button>
          </div>

          {(!question.judge_enabled || codingTab === 'flashcard') ? (
            renderFlashcardPanel()
          ) : (
            <Suspense
              fallback={
                <div className="h-[540px] rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d1424] flex flex-col items-center justify-center gap-2.5 text-slate-400 text-sm">
                  <Loader2 className="w-6 h-6 animate-spin text-emerald-500" />
                  <span>正在加载代码编辑器...</span>
                </div>
              }
            >
              <MonacoCodeIDE
                question={question}
                theme={theme}
                isExamActive={isExamActive}
                initialCode={existingExamCode?.code}
                initialLanguage={existingExamCode?.language}
                heightClass="h-[540px]"
                onCodeChange={(lang, code) => {
                  if (isExamActive) {
                    onExamAnswerChange?.({
                      ...examAnswer,
                      value: { code, language: lang, passed_all: false }, self_rating: null,
                    });
                  }
                }}
                onJudgeResult={handleJudgeResult}
              />
            </Suspense>
          )}

          {!isExamActive && question.explanation && (
            <div>
              <button
                type="button"
                onClick={() => setShowExplanation((v) => !v)}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-600 dark:text-sky-400 cursor-pointer mb-2"
              >
                <Sparkles className="w-3.5 h-3.5" />
                {showExplanation ? '收起详细解析' : '展开详细解析'}
              </button>
              {showExplanation && renderExplanation()}
            </div>
          )}
        </div>
      )}

      {renderPersonalNote()}
    </div>
  );
}
