import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Award,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  FileText,
  Flag,
  Grid3X3,
  History,
  Loader2,
  Pause,
  Play,
  Send,
  Shuffle,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../api';
import type {
  BlueprintsResponse,
  ExamAnswerEntry,
  ExamSection,
  ExamSectionItem,
  ExamSessionDetail,
  ExamSessionSummary,
  ModuleStats,
  QuestionState,
  TrackInfo,
} from '../types';
import { formatDurationClock, formatShortDate } from '../utils/format';
import { AcademyPanel } from '../components/AcademyPanel';
import { QuestionCard } from '../components/QuestionCard';
import { ShuffleBuilderPanel } from '../components/ShuffleModal';
import { useSwipeNav } from '../hooks/useSwipeNav';

interface MockExamViewProps {
  activeSession: ExamSessionDetail | null;
  onSessionChange: (session: ExamSessionDetail | null) => void;
  tracks: TrackInfo[];
  modules: ModuleStats[];
  theme: 'dark' | 'light';
  onOpenGuide: (guideId: string, anchor?: string | null) => void;
  onOpenWrongBook: () => void;
  onDrillWrongIds?: (ids: string[], title: string) => void;
  onToast: (msg: string, tone?: 'success' | 'info' | 'error') => void;
  onStatsMutated: () => void;
}

interface FlattenedExamItem {
  globalIndex: number;
  sectionIndex: number;
  section: ExamSection;
  item: ExamSectionItem;
}

function isAnswerFilled(entry?: ExamAnswerEntry): boolean {
  if (!entry) return false;
  const val = entry.value;
  if (Array.isArray(val)) return val.length > 0;
  if (typeof val === 'string') return val.trim().length > 0;
  if (val && typeof val === 'object') {
    const obj = val as Record<string, unknown>;
    if (typeof obj.draft === 'string' && obj.draft.trim().length > 0) return true;
    if (Array.isArray(obj.checked_rubric) && obj.checked_rubric.length > 0) return true;
    if (typeof obj.code === 'string' && obj.code.trim().length > 0) return true;
    if (obj.passed_all === true) return true;
  }
  return Boolean(entry.self_rating);
}

export function MockExamView({
  activeSession,
  onSessionChange,
  tracks,
  modules,
  theme,
  onOpenGuide,
  onOpenWrongBook,
  onDrillWrongIds,
  onToast,
  onStatsMutated,
}: MockExamViewProps) {
  // Lobby state
  const [bpData, setBpData] = useState<BlueprintsResponse | null>(null);
  const [sessions, setSessions] = useState<ExamSessionSummary[]>([]);
  const [lobbyLoading, setLobbyLoading] = useState(true);
  const [startingBpId, setStartingBpId] = useState<string | null>(null);
  const [loadingSessionId, setLoadingSessionId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Active exam runner state
  const [answers, setAnswers] = useState<Record<string, ExamAnswerEntry>>({});
  const [elapsedSec, setElapsedSec] = useState<number>(0);
  const [currentIdx, setCurrentIdx] = useState<number>(0);
  const [sheetOpen, setSheetOpen] = useState<boolean>(false);
  const [submitConfirmOpen, setSubmitConfirmOpen] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [syncing, setSyncing] = useState<boolean>(false);

  // Review state
  const [reviewWrongOnly, setReviewWrongOnly] = useState<boolean>(false);
  const [reviewIdx, setReviewIdx] = useState<number>(0);

  const answersRef = useRef(answers);
  const elapsedRef = useRef(elapsedSec);
  const dirtyRef = useRef(false);
  answersRef.current = answers;
  elapsedRef.current = elapsedSec;

  const fetchLobby = useCallback(async () => {
    setLobbyLoading(true);
    try {
      const [bp, sess] = await Promise.all([
        api.getExamBlueprints(),
        api.getExamSessions(),
      ]);
      setBpData(bp);
      setSessions(sess.items);
    } catch (err) {
      onToast(err instanceof Error ? err.message : '加载模拟考列表失败', 'error');
    } finally {
      setLobbyLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    if (!activeSession) {
      void fetchLobby();
    }
  }, [activeSession, fetchLobby]);

  // Initialize local runner state whenever activeSession ID/status changes
  useEffect(() => {
    if (!activeSession) return;
    setAnswers(activeSession.answers || {});
    setElapsedSec(activeSession.elapsed_sec || 0);
    setCurrentIdx(0);
    setReviewIdx(0);
    setReviewWrongOnly(false);
    setSheetOpen(false);
    setSubmitConfirmOpen(false);
    dirtyRef.current = false;
  }, [activeSession?.id, activeSession?.status]);

  // Flatten sections into linear array
  const flatItems = useMemo<FlattenedExamItem[]>(() => {
    if (!activeSession) return [];
    const out: FlattenedExamItem[] = [];
    let g = 0;
    activeSession.sections.forEach((sec, sIdx) => {
      sec.items.forEach((item) => {
        out.push({ globalIndex: g++, sectionIndex: sIdx, section: sec, item });
      });
    });
    return out;
  }, [activeSession]);

  // Live 1-second timer when in_progress
  const isInProgress = activeSession?.status === 'in_progress';
  const isSubmitted = activeSession?.status === 'submitted';

  const visibleReviewItems = useMemo(() => {
    if (!isSubmitted || !activeSession) return [];
    const summary = activeSession.score_summary;
    return reviewWrongOnly
      ? flatItems.filter((fi) => {
          const pq = summary?.per_question?.[fi.item.question_id];
          return !pq || pq.earned < pq.max;
        })
      : flatItems;
  }, [activeSession, flatItems, isSubmitted, reviewWrongOnly]);

  const goActivePrev = useCallback(() => {
    setCurrentIdx((i) => Math.max(0, i - 1));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const goActiveNext = useCallback(() => {
    setCurrentIdx((i) => Math.min(flatItems.length - 1, i + 1));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [flatItems.length]);

  const { swipeHandlers: activeSwipeHandlers, swipeState: activeSwipeState } = useSwipeNav({
    onPrev: goActivePrev,
    onNext: goActiveNext,
    canPrev: currentIdx > 0,
    canNext: currentIdx < flatItems.length - 1,
    enabled: Boolean(isInProgress && !sheetOpen && !submitConfirmOpen && flatItems.length > 1),
  });

  const goReviewPrev = useCallback(() => {
    setReviewIdx((i) => Math.max(0, i - 1));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const goReviewNext = useCallback(() => {
    setReviewIdx((i) => Math.min(visibleReviewItems.length - 1, i + 1));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [visibleReviewItems.length]);

  const { swipeHandlers: reviewSwipeHandlers, swipeState: reviewSwipeState } = useSwipeNav({
    onPrev: goReviewPrev,
    onNext: goReviewNext,
    canPrev: reviewIdx > 0,
    canNext: reviewIdx < visibleReviewItems.length - 1,
    enabled: Boolean(isSubmitted && visibleReviewItems.length > 1),
  });

  useEffect(() => {
    if (!isInProgress) return;
    const timer = setInterval(() => {
      setElapsedSec((prev) => prev + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [isInProgress]);

  // Periodic auto-sync every 15s during active exam
  const syncProgressNow = useCallback(
    async (silent = true) => {
      if (!activeSession || activeSession.status !== 'in_progress') return;
      setSyncing(true);
      try {
        await api.saveExamSession(activeSession.id, {
          answers: answersRef.current,
          elapsed_sec: elapsedRef.current,
        });
        dirtyRef.current = false;
      } catch {
        if (!silent) onToast('暂存同步失败，请稍后重试', 'error');
      } finally {
        setSyncing(false);
      }
    },
    [activeSession, onToast]
  );

  useEffect(() => {
    if (!isInProgress) return;
    const timer = setInterval(() => {
      void syncProgressNow(true);
    }, 15000);
    return () => clearInterval(timer);
  }, [isInProgress, syncProgressNow]);

  // Debounced sync after every answer change
  useEffect(() => {
    if (!isInProgress || !dirtyRef.current) return;
    const timer = setTimeout(() => {
      void syncProgressNow(true);
    }, 1200);
    return () => clearTimeout(timer);
  }, [answers, isInProgress, syncProgressNow]);

  const handleStartBlueprint = async (blueprintId: string, shuffleOptions: boolean) => {
    if (startingBpId) return;
    setStartingBpId(`${blueprintId}-${shuffleOptions}`);
    try {
      const sess = await api.startExam({
        source_type: 'blueprint',
        blueprint_id: blueprintId,
        shuffle_options: shuffleOptions,
      });
      onSessionChange(sess);
      onStatsMutated();
    } catch (err) {
      onToast(err instanceof Error ? err.message : '启动模拟卷失败', 'error');
    } finally {
      setStartingBpId(null);
    }
  };

  const handleOpenSession = async (sessionId: string) => {
    if (loadingSessionId) return;
    setLoadingSessionId(sessionId);
    try {
      const detail = await api.getExamSession(sessionId);
      onSessionChange(detail);
    } catch (err) {
      onToast(err instanceof Error ? err.message : '打开试卷失败', 'error');
    } finally {
      setLoadingSessionId(null);
    }
  };

  const handleDeleteSession = async (sessionId: string) => {
    if (deletingId) return;
    setDeletingId(sessionId);
    try {
      await api.deleteExamSession(sessionId);
      setSessions((prev) => prev.filter((s) => s.id !== sessionId));
      onStatsMutated();
      onToast('已删除该场考试记录', 'info');
    } catch (err) {
      onToast(err instanceof Error ? err.message : '删除失败', 'error');
    } finally {
      setDeletingId(null);
    }
  };

  const handlePauseAndExit = async () => {
    await syncProgressNow(false);
    onSessionChange(null);
    onStatsMutated();
    onToast('已暂存作答进度，随时可跨端续考', 'success');
  };

  const handleSubmitExam = async () => {
    if (!activeSession || submitting) return;
    setSubmitting(true);
    try {
      const submitted = await api.submitExamSession(activeSession.id, {
        answers: answersRef.current,
        elapsed_sec: elapsedRef.current,
      });
      setSubmitConfirmOpen(false);
      onSessionChange(submitted);
      onStatsMutated();
      onToast('交卷完成！已自动判分并同步错题本', 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : '交卷判分失败', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleReviewQuestionStateChange = (questionId: string, nextState: QuestionState) => {
    if (!activeSession) return;
    const nextSections = activeSession.sections.map((sec) => ({
      ...sec,
      items: sec.items.map((it) =>
        it.question_id === questionId
          ? { ...it, question: { ...it.question, state: nextState } }
          : it
      ),
    }));
    onSessionChange({ ...activeSession, sections: nextSections });
    onStatsMutated();
  };

  // =========================================================================
  // 1. ACTIVE EXAM RUNNER VIEW
  // =========================================================================
  if (activeSession && isInProgress) {
    const totalCount = flatItems.length;
    const answeredCount = flatItems.filter((fi) =>
      isAnswerFilled(answers[fi.item.question_id])
    ).length;
    const flaggedCount = flatItems.filter((fi) => answers[fi.item.question_id]?.flagged).length;

    const remainingSec = activeSession.duration_minutes * 60 - elapsedSec;
    const timerClass =
      remainingSec <= 180
        ? 'text-rose-400 bg-rose-500/15 border-rose-500/40 animate-pulse'
        : remainingSec <= 600
          ? 'text-amber-400 bg-amber-500/15 border-amber-500/40'
          : 'text-emerald-400 bg-emerald-500/10 border-emerald-500/30';

    const currentFlat = flatItems[currentIdx];

    return (
      <div className="space-y-4">
        {/* Sticky Exam Top Bar */}
        <div className="sticky top-0 z-30 -mx-3 sm:mx-0 px-3 sm:px-4 py-2.5 sm:rounded-2xl bg-white/95 dark:bg-[#0d1424]/95 backdrop-blur-md border-b sm:border border-slate-200 dark:border-slate-800 shadow-md flex flex-wrap items-center gap-2">
          <div className="min-w-0 flex-1">
            <div className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white truncate">
              {activeSession.title}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-2 tabular-nums">
              <span>
                已答 <strong className="text-sky-500">{answeredCount}</strong>/{totalCount}
              </span>
              {currentFlat && (
                <span className="hidden sm:inline truncate">· {currentFlat.section.title}</span>
              )}
              {syncing && <span className="text-emerald-500">同步中...</span>}
            </div>
          </div>

          {/* Live Countdown Timer */}
          <div
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs sm:text-sm font-mono font-bold tabular-nums ${timerClass}`}
          >
            <Clock className="w-3.5 h-3.5 shrink-0" />
            {formatDurationClock(remainingSec)}
          </div>

          <button
            type="button"
            onClick={() => setSheetOpen(true)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:border-sky-500/40 cursor-pointer"
          >
            <Grid3X3 className="w-3.5 h-3.5" />
            <span>答题卡</span>
          </button>

          <button
            type="button"
            onClick={handlePauseAndExit}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:text-amber-400 cursor-pointer"
          >
            <Pause className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">暂存退出</span>
          </button>

          <button
            type="button"
            onClick={() => setSubmitConfirmOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold bg-emerald-500 text-slate-950 hover:bg-emerald-400 shadow-sm shadow-emerald-500/20 cursor-pointer"
          >
            <Send className="w-3.5 h-3.5" />
            交卷判分
          </button>
        </div>

        {/* Active Question */}
        {currentFlat && (
          <div className="space-y-3">
            <div className="flex items-center justify-between px-1 text-xs text-slate-500 dark:text-slate-400">
              <span className="font-semibold text-slate-700 dark:text-slate-200">
                {currentFlat.section.title}
              </span>
              <span className="tabular-nums">每题 {currentFlat.section.points_per_question} 分</span>
            </div>

            <div {...activeSwipeHandlers} className="relative touch-pan-y">
              {activeSwipeState && (
                <div
                  className={`pointer-events-none fixed top-1/2 -translate-y-1/2 z-40 px-3 py-1.5 rounded-full text-xs font-bold shadow-lg border backdrop-blur-md ${
                    activeSwipeState.direction === 'next' ? 'right-3' : 'left-3'
                  } ${
                    activeSwipeState.atEdge
                      ? 'bg-slate-900/85 text-slate-300 border-slate-700'
                      : activeSwipeState.ready
                        ? 'bg-sky-500 text-slate-950 border-sky-400'
                        : 'bg-slate-900/85 text-white border-slate-700'
                  }`}
                >
                  {activeSwipeState.direction === 'next'
                    ? activeSwipeState.atEdge
                      ? '已是最后一题'
                      : activeSwipeState.ready
                        ? '松手下一题 →'
                        : '继续左滑 →'
                    : activeSwipeState.atEdge
                      ? '已是第一题'
                      : activeSwipeState.ready
                        ? '← 松手上一题'
                        : '← 继续右滑'}
                </div>
              )}

              <div
                style={
                  activeSwipeState
                    ? { transform: `translateX(${activeSwipeState.offsetX}px)` }
                    : undefined
                }
                className={
                  activeSwipeState
                    ? 'will-change-transform'
                    : 'transition-transform duration-150'
                }
              >
                <QuestionCard
                  question={currentFlat.item.question}
                  modules={modules}
                  mode="exam_active"
                  theme={theme}
                  questionNumber={currentIdx + 1}
                  totalCount={totalCount}
                  points={currentFlat.section.points_per_question}
                  examAnswer={answers[currentFlat.item.question_id]}
                  onExamAnswerChange={(entry) => {
                    dirtyRef.current = true;
                    setAnswers((prev) => ({
                      ...prev,
                      [currentFlat.item.question_id]: entry,
                    }));
                  }}
                  onOpenGuide={onOpenGuide}
                  onToast={onToast}
                />
              </div>
            </div>

            {/* Bottom Prev / Next Bar */}
            <div className="space-y-2 pt-1">
              <div className="flex items-center justify-between gap-3">
                <button
                  type="button"
                  disabled={currentIdx === 0}
                  onClick={goActivePrev}
                  className="flex-1 sm:flex-none sm:min-w-[140px] py-3 px-4 rounded-xl font-semibold text-sm border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] text-slate-800 dark:text-slate-100 disabled:opacity-35 cursor-pointer flex items-center justify-center gap-1.5"
                >
                  <ChevronLeft className="w-4 h-4" />
                  上一题
                </button>

                {currentIdx < totalCount - 1 ? (
                  <button
                    type="button"
                    onClick={goActiveNext}
                    className="flex-1 sm:flex-none sm:min-w-[140px] py-3 px-4 rounded-xl font-bold text-sm bg-sky-500 text-slate-950 hover:bg-sky-400 cursor-pointer flex items-center justify-center gap-1.5"
                  >
                    下一题
                    <ChevronRight className="w-4 h-4" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setSubmitConfirmOpen(true)}
                    className="flex-1 sm:flex-none sm:min-w-[140px] py-3 px-4 rounded-xl font-bold text-sm bg-emerald-500 text-slate-950 hover:bg-emerald-400 cursor-pointer flex items-center justify-center gap-1.5"
                  >
                    <Send className="w-4 h-4" />
                    完成交卷
                  </button>
                )}
              </div>

              {totalCount > 1 && (
                <div className="md:hidden text-center">
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] text-slate-400 dark:text-slate-500 bg-slate-100/80 dark:bg-slate-900/70">
                    ← 左滑下一题 · 右滑上一题 →
                  </span>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Answer Sheet Drawer */}
        {sheetOpen && (
          <div className="fixed inset-0 z-50 flex items-end sm:items-stretch sm:justify-end">
            <div
              className="fixed inset-0 bg-slate-950/75 backdrop-blur-xs"
              onClick={() => setSheetOpen(false)}
            />
            <div className="relative z-10 w-full sm:max-w-md max-h-[82dvh] sm:max-h-none sm:h-full bg-white dark:bg-[#0d1424] border-t sm:border-t-0 sm:border-l border-slate-200 dark:border-slate-800 rounded-t-2xl sm:rounded-none flex flex-col overflow-hidden shadow-2xl">
              <div className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <div>
                  <h3 className="font-bold text-sm text-slate-900 dark:text-white">
                    答题卡 ({answeredCount}/{totalCount})
                  </h3>
                  <div className="flex items-center gap-3 text-[11px] text-slate-400 mt-0.5">
                    <span className="inline-flex items-center gap-1">
                      <span className="w-2.5 h-2.5 rounded bg-sky-500/30 border border-sky-500" />
                      已答
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="w-2.5 h-2.5 rounded bg-slate-200 dark:bg-slate-800" />
                      未答
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Flag className="w-2.5 h-2.5 text-amber-400" />
                      标记 ({flaggedCount})
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSheetOpen(false)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-white cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-4 space-y-5">
                {activeSession.sections.map((sec) => {
                  const secItems = flatItems.filter((f) => f.section.id === sec.id);
                  return (
                    <div key={sec.id} className="space-y-2">
                      <div className="text-xs font-bold text-slate-700 dark:text-slate-200 flex justify-between">
                        <span>{sec.title}</span>
                        <span className="text-slate-400 tabular-nums">
                          {sec.points_per_question}分/题
                        </span>
                      </div>
                      <div className="grid grid-cols-6 gap-2">
                        {secItems.map((fi) => {
                          const entry = answers[fi.item.question_id];
                          const filled = isAnswerFilled(entry);
                          const isCurrent = fi.globalIndex === currentIdx;
                          return (
                            <button
                              key={fi.item.question_id}
                              type="button"
                              onClick={() => {
                                setCurrentIdx(fi.globalIndex);
                                setSheetOpen(false);
                                window.scrollTo({ top: 0, behavior: 'smooth' });
                              }}
                              className={`relative h-10 rounded-xl text-xs font-bold tabular-nums border transition-all cursor-pointer ${
                                isCurrent
                                  ? 'bg-emerald-500 text-slate-950 border-emerald-400 ring-2 ring-emerald-500/35'
                                  : filled
                                    ? 'bg-sky-500/18 text-sky-700 dark:text-sky-300 border-sky-500/40'
                                    : 'bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-800'
                              }`}
                            >
                              {fi.globalIndex + 1}
                              {entry?.flagged && (
                                <span className="absolute -top-1 -right-1 w-3 h-3 rounded-full bg-amber-400 border-2 border-white dark:border-[#0d1424]" />
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="p-4 border-t border-slate-200 dark:border-slate-800 pb-[calc(1rem+env(safe-area-inset-bottom))]">
                <button
                  type="button"
                  onClick={() => {
                    setSheetOpen(false);
                    setSubmitConfirmOpen(true);
                  }}
                  className="w-full py-3 rounded-xl font-bold text-sm bg-emerald-500 text-slate-950 hover:bg-emerald-400 cursor-pointer"
                >
                  交卷并查看解析
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Submit Confirmation Dialog */}
        {submitConfirmOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <div
              className="fixed inset-0 bg-slate-950/75 backdrop-blur-xs"
              onClick={() => setSubmitConfirmOpen(false)}
            />
            <div className="relative z-10 w-full max-w-md rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-5 shadow-2xl space-y-4">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                确认现在交卷判分？
              </h3>
              <div className="grid grid-cols-3 gap-2 text-center text-xs">
                <div className="p-2.5 rounded-xl bg-sky-500/10 border border-sky-500/25">
                  <div className="text-lg font-extrabold text-sky-500 tabular-nums">
                    {answeredCount}
                  </div>
                  <div className="text-slate-500">已作答</div>
                </div>
                <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/25">
                  <div className="text-lg font-extrabold text-amber-500 tabular-nums">
                    {totalCount - answeredCount}
                  </div>
                  <div className="text-slate-500">未作答</div>
                </div>
                <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/25">
                  <div className="text-lg font-extrabold text-rose-500 tabular-nums">
                    {flaggedCount}
                  </div>
                  <div className="text-slate-500">已标记</div>
                </div>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                交卷后系统将立即自动核对所有客观题、统计分区得分，并将答错题目自动加入错题本。
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setSubmitConfirmOpen(false)}
                  className="flex-1 py-2.5 rounded-xl text-sm font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  继续检查
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleSubmitExam}
                  className="flex-1 py-2.5 rounded-xl text-sm font-bold bg-emerald-500 text-slate-950 hover:bg-emerald-400 disabled:opacity-50 cursor-pointer flex items-center justify-center gap-1.5"
                >
                  {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                  确认交卷
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // 2. POST-SUBMIT REVIEW SCREEN
  // =========================================================================
  if (activeSession && isSubmitted) {
    const summary = activeSession.score_summary;
    const scorePct =
      summary && summary.max_score > 0
        ? Math.round((summary.total_score / summary.max_score) * 100)
        : 0;
    const objPct =
      summary && summary.objective_total > 0
        ? Math.round((summary.objective_correct / summary.objective_total) * 100)
        : 0;

    const currentReviewItem =
      visibleReviewItems[Math.min(reviewIdx, Math.max(0, visibleReviewItems.length - 1))];

    return (
      <div className="space-y-5">
        {/* Back header */}
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => onSessionChange(null)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:border-emerald-500/40 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            返回模考大厅
          </button>
          <span className="text-xs text-slate-400 tabular-nums">
            交卷时间：{formatShortDate(activeSession.submitted_at)}
          </span>
        </div>

        {/* Hero Score Summary Card */}
        {summary && (
          <section className="rounded-3xl border border-emerald-500/25 bg-gradient-to-br from-slate-900 via-[#101c30] to-[#0a1322] text-white p-5 sm:p-6 space-y-5 shadow-xl">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1.5">
                <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-400/30">
                  <Award className="w-3.5 h-3.5" />
                  模考成绩单
                </div>
                <h2 className="text-lg sm:text-xl font-bold">{activeSession.title}</h2>
                <div className="flex flex-wrap items-center gap-3 text-xs text-slate-300 tabular-nums">
                  <span>用时 {formatDurationClock(activeSession.elapsed_sec)}</span>
                  <span>
                    客观题正确率{' '}
                    <strong className="text-sky-300">
                      {summary.objective_correct}/{summary.objective_total} ({objPct}%)
                    </strong>
                  </span>
                </div>
              </div>

              <div className="flex items-baseline gap-1.5 bg-white/[0.06] border border-white/10 px-5 py-3 rounded-2xl">
                <span className="text-4xl font-black text-emerald-300 tabular-nums">
                  {Number(summary.total_score).toFixed(1).replace(/\.0$/, '')}
                </span>
                <span className="text-sm text-slate-400 tabular-nums">
                  / {summary.max_score} 分 ({scorePct}%)
                </span>
              </div>
            </div>

            {/* Section Breakdown */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              {summary.section_breakdown.map((sb) => {
                const p = sb.max > 0 ? Math.round((sb.earned / sb.max) * 100) : 0;
                return (
                  <div
                    key={sb.id}
                    className="p-3 rounded-xl bg-white/[0.05] border border-white/10 space-y-1.5"
                  >
                    <div className="text-xs font-semibold text-slate-200 truncate">{sb.title}</div>
                    <div className="flex items-baseline justify-between tabular-nums">
                      <span className="text-base font-bold text-white">
                        {sb.earned} / {sb.max} 分
                      </span>
                      <span className="text-[11px] text-slate-400">
                        对 {sb.correct}/{sb.total}
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-emerald-400 to-sky-400"
                        style={{ width: `${p}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Auto-Added Wrong Book Banner */}
            {summary.added_to_wrong_book && summary.added_to_wrong_book.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-rose-500/15 border border-rose-400/30 text-xs">
                <span className="inline-flex items-center gap-1.5 text-rose-200 font-semibold">
                  <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                  本次共有 {summary.added_to_wrong_book.length} 道失分题已自动归入「错题本」
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  {onDrillWrongIds && (
                    <button
                      type="button"
                      onClick={() =>
                        onDrillWrongIds(
                          summary.added_to_wrong_book,
                          `专练《${activeSession.title}》错题（${summary.added_to_wrong_book.length} 题）`
                        )
                      }
                      className="px-3 py-1 rounded-lg bg-amber-400 text-slate-950 font-bold hover:bg-amber-300 cursor-pointer"
                    >
                      一键专练本卷错题
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onOpenWrongBook}
                    className="px-3 py-1 rounded-lg bg-rose-500 text-white font-bold hover:bg-rose-400 cursor-pointer"
                  >
                    去错题本复盘
                  </button>
                </div>
              </div>
            )}
          </section>
        )}

        {/* Question-by-Question Review Navigator */}
        <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-bold text-slate-900 dark:text-white">
              逐题解析复盘（{visibleReviewItems.length} 题）
            </span>
            <div className="inline-flex rounded-xl bg-slate-100 dark:bg-slate-900 p-0.5 border border-slate-200 dark:border-slate-800 text-xs">
              <button
                type="button"
                onClick={() => {
                  setReviewWrongOnly(false);
                  setReviewIdx(0);
                }}
                className={`px-3 py-1 rounded-lg font-semibold cursor-pointer ${
                  !reviewWrongOnly
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-500'
                }`}
              >
                全部题目 ({flatItems.length})
              </button>
              <button
                type="button"
                onClick={() => {
                  setReviewWrongOnly(true);
                  setReviewIdx(0);
                }}
                className={`px-3 py-1 rounded-lg font-semibold cursor-pointer ${
                  reviewWrongOnly
                    ? 'bg-rose-500 text-white shadow-xs'
                    : 'text-slate-500'
                }`}
              >
                仅看错题/未满分
              </button>
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {visibleReviewItems.map((fi, idx) => {
              const pq = summary?.per_question?.[fi.item.question_id];
              const full = pq && pq.earned >= pq.max;
              const active = idx === Math.min(reviewIdx, visibleReviewItems.length - 1);
              return (
                <button
                  key={fi.item.question_id}
                  type="button"
                  onClick={() => setReviewIdx(idx)}
                  className={`w-9 h-9 rounded-lg text-xs font-bold tabular-nums border transition-all cursor-pointer ${
                    active
                      ? 'ring-2 ring-sky-500 bg-sky-500 text-slate-950 border-sky-400'
                      : full
                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/35'
                        : 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/35'
                  }`}
                >
                  {fi.globalIndex + 1}
                </button>
              );
            })}
          </div>
        </section>

        {/* Active Review Question Card */}
        {currentReviewItem ? (
          <div className="space-y-3">
            <div {...reviewSwipeHandlers} className="relative touch-pan-y">
              {reviewSwipeState && (
                <div
                  className={`pointer-events-none fixed top-1/2 -translate-y-1/2 z-40 px-3 py-1.5 rounded-full text-xs font-bold shadow-lg border backdrop-blur-md ${
                    reviewSwipeState.direction === 'next' ? 'right-3' : 'left-3'
                  } ${
                    reviewSwipeState.atEdge
                      ? 'bg-slate-900/85 text-slate-300 border-slate-700'
                      : reviewSwipeState.ready
                        ? 'bg-emerald-500 text-slate-950 border-emerald-400'
                        : 'bg-slate-900/85 text-white border-slate-700'
                  }`}
                >
                  {reviewSwipeState.direction === 'next'
                    ? reviewSwipeState.atEdge
                      ? '已是最后一题'
                      : reviewSwipeState.ready
                        ? '松手下一题 →'
                        : '继续左滑 →'
                    : reviewSwipeState.atEdge
                      ? '已是第一题'
                      : reviewSwipeState.ready
                        ? '← 松手上一题'
                        : '← 继续右滑'}
                </div>
              )}

              <div
                style={
                  reviewSwipeState
                    ? { transform: `translateX(${reviewSwipeState.offsetX}px)` }
                    : undefined
                }
                className={
                  reviewSwipeState
                    ? 'will-change-transform'
                    : 'transition-transform duration-150'
                }
              >
                <QuestionCard
                  question={currentReviewItem.item.question}
                  modules={modules}
                  mode="exam_review"
                  theme={theme}
                  questionNumber={currentReviewItem.globalIndex + 1}
                  totalCount={flatItems.length}
                  points={currentReviewItem.section.points_per_question}
                  examAnswer={activeSession.answers?.[currentReviewItem.item.question_id]}
                  examScore={summary?.per_question?.[currentReviewItem.item.question_id]}
                  onStateChange={handleReviewQuestionStateChange}
                  onOpenGuide={onOpenGuide}
                  onToast={onToast}
                />
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-3">
                <button
                  type="button"
                  disabled={reviewIdx <= 0}
                  onClick={goReviewPrev}
                  className="flex-1 sm:flex-none sm:min-w-[130px] py-2.5 px-4 rounded-xl text-sm font-semibold bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 disabled:opacity-35 cursor-pointer flex items-center justify-center gap-1"
                >
                  <ChevronLeft className="w-4 h-4" />
                  上一题
                </button>
                <button
                  type="button"
                  disabled={reviewIdx >= visibleReviewItems.length - 1}
                  onClick={goReviewNext}
                  className="flex-1 sm:flex-none sm:min-w-[130px] py-2.5 px-4 rounded-xl text-sm font-bold bg-emerald-500 text-slate-950 disabled:opacity-35 cursor-pointer flex items-center justify-center gap-1"
                >
                  下一题
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>

              {visibleReviewItems.length > 1 && (
                <div className="md:hidden text-center">
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] text-slate-400 dark:text-slate-500 bg-slate-100/80 dark:bg-slate-900/70">
                    ← 左滑下一题 · 右滑上一题 →
                  </span>
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="p-10 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] text-center text-sm text-emerald-500 font-semibold">
            <CheckCircle2 className="w-8 h-8 mx-auto mb-2" />
            全部题目均已满分！太强了！
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // 3. MOCK EXAM LOBBY
  // =========================================================================
  return (
    <div className="space-y-6">
      {bpData && <AcademyPanel
        blueprints={bpData.blueprints}
        sessions={sessions}
        busy={lobbyLoading || !!startingBpId || !!loadingSessionId}
        onStart={handleStartBlueprint}
        onOpen={handleOpenSession}
        onRead={onOpenGuide}
      />}
      {/* One-Click Shuffle Hero Panel */}
      <ShuffleBuilderPanel
        presets={bpData?.shuffle_presets}
        tracks={tracks}
        modules={modules}
        onExamStarted={(sess) => {
          onSessionChange(sess);
          onStatsMutated();
        }}
        onError={(msg) => onToast(msg, 'error')}
      />

      {/* Fixed Exam Blueprints */}
      <section className="space-y-3">
        <div className="flex items-center gap-2">
          <FileText className="w-5 h-5 text-sky-500" />
          <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white">
            固定模拟卷
          </h2>
        </div>

        {lobbyLoading && !bpData ? (
          <div className="py-10 flex items-center justify-center gap-2 text-slate-400 text-sm">
            <Loader2 className="w-5 h-5 animate-spin text-emerald-500" />
            加载试卷蓝图...
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
            {(bpData?.blueprints ?? [])
              .filter(bp => !bp.course_unit)
              .map((bp) => (
              <div
                key={bp.id}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4 sm:p-5 flex flex-col justify-between gap-4 shadow-xs"
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-base font-bold text-slate-900 dark:text-white leading-snug">
                      {bp.title}
                        {sessions.some(s => s.blueprint_id === bp.id && s.status === 'submitted') &&
                        <span className="ml-2 text-xs text-emerald-600 dark:text-emerald-400">已交卷</span>}
                    </h3>
                    <span className="px-2.5 py-0.5 rounded-lg text-xs font-semibold bg-sky-500/15 text-sky-700 dark:text-sky-300 border border-sky-500/25 shrink-0 tabular-nums">
                      {bp.duration_minutes} 分钟 · {bp.total_questions} 题
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                    {bp.description}
                  </p>
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {bp.sections.map((sec) => (
                      <span
                        key={sec.id}
                        className="px-2 py-0.5 rounded-md text-[11px] bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 tabular-nums"
                      >
                        {sec.title} ({sec.count}×{sec.points_per_question}分)
                      </span>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <button
                    type="button"
                    disabled={startingBpId !== null}
                    onClick={() => handleStartBlueprint(bp.id, false)}
                    className="inline-flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl text-xs font-bold bg-slate-900 dark:bg-slate-800 text-white hover:bg-slate-800 dark:hover:bg-slate-700 disabled:opacity-50 cursor-pointer"
                  >
                    {startingBpId === `${bp.id}-false` ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Play className="w-3.5 h-3.5 text-emerald-400" />
                    )}
                    开考（原序）
                  </button>
                  <button
                    type="button"
                    disabled={startingBpId !== null}
                    onClick={() => handleStartBlueprint(bp.id, true)}
                    className="inline-flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl text-xs font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 hover:bg-emerald-500 hover:text-slate-950 disabled:opacity-50 transition-colors cursor-pointer"
                  >
                    {startingBpId === `${bp.id}-true` ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Shuffle className="w-3.5 h-3.5" />
                    )}
                    开考（洗牌选项）
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Exam History & Active Sessions */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <History className="w-5 h-5 text-violet-500" />
            <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white">
              模考记录 & 跨端续考列表
            </h2>
          </div>
          <span className="text-xs text-slate-400 tabular-nums">共 {sessions.length} 场</span>
        </div>

        {sessions.length === 0 ? (
          <div className="p-8 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] text-center text-xs text-slate-500">
            还没有模考记录，点击上方「一键 Shuffle 生成开考」或选择固定试卷开始第一场闭卷模考！
          </div>
        ) : (
          <div className="space-y-2.5">
            {sessions.map((sess) => {
              const inProg = sess.status === 'in_progress';
              const totalScore = sess.total_score ?? sess.score_summary?.total_score;
              const maxScore = sess.max_score ?? sess.score_summary?.max_score;

              return (
                <div
                  key={sess.id}
                  className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`px-2 py-0.5 rounded-md text-[11px] font-bold border ${
                          inProg
                            ? 'bg-amber-500/15 text-amber-600 dark:text-amber-300 border-amber-500/35'
                            : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/35'
                        }`}
                      >
                        {inProg ? '进行中' : '已交卷'}
                      </span>
                      <span className="text-sm font-bold text-slate-900 dark:text-white truncate">
                        {sess.title}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      <span>{formatShortDate(sess.created_at)}</span>
                      <span>
                        已答 {sess.answered_count ?? 0}/{sess.total_questions ?? '?'} 题
                      </span>
                      <span>用时 {formatDurationClock(sess.elapsed_sec || 0)}</span>
                      {!inProg && totalScore !== undefined && totalScore !== null && (
                        <span className="font-bold text-emerald-600 dark:text-emerald-400">
                          得分 {totalScore} / {maxScore ?? 100}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={loadingSessionId === sess.id}
                      onClick={() => handleOpenSession(sess.id)}
                      className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer ${
                        inProg
                          ? 'bg-amber-500 text-slate-950 hover:bg-amber-400'
                          : 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border border-sky-500/30 hover:bg-sky-500/25'
                      }`}
                    >
                      {loadingSessionId === sess.id ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : inProg ? (
                        <Play className="w-3.5 h-3.5 fill-current" />
                      ) : (
                        <FileText className="w-3.5 h-3.5" />
                      )}
                      {inProg ? '继续答题' : '查看复盘'}
                    </button>

                    <button
                      type="button"
                      disabled={deletingId === sess.id}
                      onClick={() => handleDeleteSession(sess.id)}
                      className="p-2 rounded-xl text-slate-400 hover:text-rose-500 hover:bg-rose-500/10 transition-colors cursor-pointer"
                      title="删除记录"
                    >
                      {deletingId === sess.id ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Trash2 className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
