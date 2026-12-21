import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Bookmark,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Filter,
  Grid3X3,
  Layers,
  Loader2,
  RotateCcw,
  Search,
  Shuffle,
  Tag,
  TrendingUp,
  X,
} from 'lucide-react';
import { api } from '../api';
import type {
  DrillFilterParams,
  ModuleStats,
  QuestionState,
  QuestionWithState,
  TrackInfo,
} from '../types';
import { getMasteryMeta } from '../utils/format';
import { QuestionCard } from '../components/QuestionCard';
import { useSwipeNav } from '../hooks/useSwipeNav';

interface DrillViewProps {
  initialFilters: DrillFilterParams;
  filterVersion: number;
  tracks: TrackInfo[];
  modules: ModuleStats[];
  theme: 'dark' | 'light';
  onOpenGuide: (guideId: string, anchor?: string | null) => void;
  onToast: (msg: string, tone?: 'success' | 'info' | 'error') => void;
  onStatsMutated: () => void;
}

export function DrillView({
  initialFilters,
  filterVersion,
  tracks,
  modules,
  theme,
  onOpenGuide,
  onToast,
  onStatsMutated,
}: DrillViewProps) {
  const [filters, setFilters] = useState<DrillFilterParams>(initialFilters);
  const [searchInput, setSearchInput] = useState(initialFilters.search || '');
  const [filtersExpanded, setFiltersExpanded] = useState(false);
  const [navGridOpen, setNavGridOpen] = useState(false);

  const [questions, setQuestions] = useState<QuestionWithState[]>([]);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [shuffleSeedTick, setShuffleSeedTick] = useState(0);

  // Sync external initialFilters whenever user jumps here from Dashboard / Guides / WrongBook
  useEffect(() => {
    setFilters(initialFilters);
    setSearchInput(initialFilters.search || '');
    setCurrentIdx(0);
  }, [initialFilters, filterVersion]);

  // Debounce search text into filters.search
  useEffect(() => {
    const timer = setTimeout(() => {
      setFilters((prev) =>
        (prev.search || '') === searchInput ? prev : { ...prev, search: searchInput || undefined }
      );
    }, 320);
    return () => clearTimeout(timer);
  }, [searchInput]);

  // Fetch matching questions
  const loadQuestions = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getQuestions(filters);
      setQuestions(res.items);
      setCurrentIdx((prev) => (res.items.length === 0 ? 0 : Math.min(prev, res.items.length - 1)));
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载题目列表失败');
    } finally {
      setLoading(false);
    }
  }, [filters, shuffleSeedTick]);

  useEffect(() => {
    void loadQuestions();
  }, [loadQuestions]);

  // Keep fresh refs for keyboard navigation
  const idxRef = useRef(currentIdx);
  const lenRef = useRef(questions.length);
  idxRef.current = currentIdx;
  lenRef.current = questions.length;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable ||
          target.closest('.monaco-editor'))
      ) {
        return;
      }
      if (e.key === 'ArrowLeft' && idxRef.current > 0) {
        e.preventDefault();
        setCurrentIdx((i) => Math.max(0, i - 1));
      } else if (e.key === 'ArrowRight' && idxRef.current < lenRef.current - 1) {
        e.preventDefault();
        setCurrentIdx((i) => Math.min(lenRef.current - 1, i + 1));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const currentQuestion = questions[currentIdx];

  const goPrevQuestion = useCallback(() => {
    setCurrentIdx((i) => Math.max(0, i - 1));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const goNextQuestion = useCallback(() => {
    setCurrentIdx((i) => Math.min(lenRef.current - 1, i + 1));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const { swipeHandlers, swipeState } = useSwipeNav({
    onPrev: goPrevQuestion,
    onNext: goNextQuestion,
    canPrev: currentIdx > 0,
    canNext: currentIdx < questions.length - 1,
    enabled: !loading && Boolean(currentQuestion),
  });

  const handleStateChange = (questionId: string, nextState: QuestionState) => {
    setQuestions((prev) =>
      prev.map((q) => (q.id === questionId ? { ...q, state: nextState } : q))
    );
    onStatsMutated();
  };

  const resetAllFilters = () => {
    setFilters({});
    setSearchInput('');
    setCurrentIdx(0);
  };

  const activeFilterCount = [
    filters.track,
    filters.module,
    filters.chapter,
    filters.type,
    filters.tag,
    filters.difficulty,
    filters.bookmarked_only,
    filters.wrong_only,
    filters.weak_sort,
    filters.guide_id,
    filters.ids && filters.ids.length > 0,
    filters.shuffle,
    filters.search,
  ].filter(Boolean).length;

  const selectedModuleObj = useMemo(
    () => (filters.module ? modules.find((m) => m.id === filters.module) : undefined),
    [filters.module, modules]
  );

  const activeModuleChapters = useMemo(() => {
    if (!selectedModuleObj) return [];
    if (selectedModuleObj.chapter_stats && selectedModuleObj.chapter_stats.length > 0) {
      return selectedModuleObj.chapter_stats;
    }
    return (selectedModuleObj.syllabus || []).map((ch) => ({
      ...ch,
      total_questions: 0,
      practiced_count: 0,
      mastered_count: 0,
      wrong_count: 0,
    }));
  }, [selectedModuleObj]);

  const progressPct =
    questions.length > 0 ? Math.round(((currentIdx + 1) / questions.length) * 100) : 0;

  return (
    <div className="space-y-4">
      {/* Compact Multi-Dimensional Filter Bar */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-3.5 space-y-3 shadow-xs">
        <div className="flex flex-wrap items-center gap-2">
          {/* Search Input */}
          <div className="relative flex-1 min-w-[180px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="搜索题干、标签、知识点..."
              className="w-full pl-9 pr-8 py-2 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 text-xs sm:text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
            />
            {searchInput && (
              <button
                type="button"
                onClick={() => setSearchInput('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <select
            value={filters.module || ''}
            onChange={(e) => {
              setFilters((p) => ({
                ...p,
                module: e.target.value || undefined,
                chapter: undefined,
              }));
              setCurrentIdx(0);
            }}
            className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 text-xs font-medium text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500/40 cursor-pointer"
          >
            <option value="">全部科目 ({modules.length})</option>
                {modules.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.short_name} ({m.total_questions})
                  </option>
                ))}
          </select>

          {/* Toggle Extra Filters */}
          <button
            type="button"
            onClick={() => setFiltersExpanded((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
              filtersExpanded || activeFilterCount > 0
                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/35'
                : 'bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700/80'
            }`}
          >
            <Filter className="w-3.5 h-3.5" />
            筛选
            {activeFilterCount > 0 && (
              <span className="px-1.5 py-0 rounded-full bg-emerald-500 text-slate-950 text-[10px] font-bold">
                {activeFilterCount}
              </span>
            )}
          </button>

          {/* Quick Weak Sort + Shuffle Pills */}
          <button
            type="button"
            onClick={() => {
              setFilters((p) => ({ ...p, weak_sort: !p.weak_sort }));
              setCurrentIdx(0);
            }}
            className={`inline-flex items-center gap-1 px-2.5 py-2 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
              filters.weak_sort
                ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/35'
                : 'bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700/80'
            }`}
            title="按低掌握度与错误次数优先排序"
          >
            <TrendingUp className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">薄弱优先</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setFilters((p) => ({ ...p, shuffle: !p.shuffle }));
              setShuffleSeedTick((t) => t + 1);
              setCurrentIdx(0);
            }}
            className={`inline-flex items-center gap-1 px-2.5 py-2 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
              filters.shuffle
                ? 'bg-violet-500/15 text-violet-700 dark:text-violet-300 border-violet-500/35'
                : 'bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700/80'
            }`}
            title="随机打乱题目顺序"
          >
            <Shuffle className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">乱序</span>
          </button>
        </div>

        {/* Per-Module Syllabus Chapter Filter Strip */}
        {selectedModuleObj && activeModuleChapters.length > 0 && (
          <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800/80 space-y-2">
            <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
              <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700 dark:text-slate-200">
                <Layers className="w-3.5 h-3.5 text-sky-500" />
                {selectedModuleObj.name} · 主线章节筛选
              </span>
              {filters.chapter && (
                <button
                  type="button"
                  onClick={() => {
                    setFilters((p) => ({ ...p, chapter: undefined }));
                    setCurrentIdx(0);
                  }}
                  className="text-sky-600 dark:text-sky-400 hover:underline font-medium cursor-pointer"
                >
                  查看全部章节
                </button>
              )}
            </div>
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
              <button
                type="button"
                onClick={() => {
                  setFilters((p) => ({ ...p, chapter: undefined }));
                  setCurrentIdx(0);
                }}
                className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-semibold border whitespace-nowrap transition-all cursor-pointer shrink-0 ${
                  !filters.chapter
                    ? 'bg-sky-500 text-slate-950 border-sky-400 shadow-xs'
                    : 'bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-sky-500/40'
                }`}
              >
                <span>全部章节</span>
                <span className="text-[10px] opacity-80 tabular-nums">
                  ({selectedModuleObj.total_questions})
                </span>
              </button>

              {activeModuleChapters.map((ch) => {
                const active = filters.chapter === ch.id;
                return (
                  <button
                    key={ch.id}
                    type="button"
                    title={ch.summary || ch.title}
                    onClick={() => {
                      setFilters((p) => ({ ...p, chapter: ch.id }));
                      setCurrentIdx(0);
                    }}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border whitespace-nowrap transition-all cursor-pointer shrink-0 ${
                      active
                        ? 'bg-emerald-500 text-slate-950 border-emerald-400 shadow-xs'
                        : 'bg-slate-100 dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-emerald-500/40'
                    }`}
                  >
                    {ch.wrong_count > 0 && !active && (
                      <span
                        className="w-1.5 h-1.5 rounded-full bg-rose-500 shrink-0"
                        title={`本章错题 ${ch.wrong_count} 道`}
                      />
                    )}
                    <span>{ch.title}</span>
                    <span className="text-[10px] opacity-80 tabular-nums">
                      ({ch.total_questions})
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Active Context Chips (Playlist / Guide / Tag) */}
        {((filters.ids && filters.ids.length > 0) || filters.guide_id || filters.tag) && (
          <div className="flex flex-wrap items-center gap-2">
            {filters.ids && filters.ids.length > 0 && (
              <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-500/15 border border-amber-500/35 text-xs text-amber-800 dark:text-amber-200">
                <Layers className="w-3.5 h-3.5 shrink-0" />
                <span className="font-bold">
                  定向队列：{filters.playlist_label || `已锁定 ${filters.ids.length} 题`}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setFilters((p) => ({ ...p, ids: undefined, playlist_label: undefined }));
                    setCurrentIdx(0);
                  }}
                  className="ml-1 p-0.5 rounded hover:bg-amber-500/20 cursor-pointer"
                  aria-label="退出定向队列"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            )}

            {filters.tag && (
              <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-500/12 border border-rose-500/30 text-xs text-rose-700 dark:text-rose-300">
                <Tag className="w-3.5 h-3.5 shrink-0" />
                <span className="font-semibold">标签：#{filters.tag}</span>
                <button
                  type="button"
                  onClick={() => {
                    setFilters((p) => ({ ...p, tag: undefined }));
                    setCurrentIdx(0);
                  }}
                  className="ml-1 p-0.5 rounded hover:bg-rose-500/20 cursor-pointer"
                  aria-label="清除标签筛选"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            )}

            {filters.guide_id && (
              <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-sky-500/12 border border-sky-500/30 text-xs text-sky-700 dark:text-sky-300">
                <BookOpen className="w-3.5 h-3.5 shrink-0" />
                <span className="font-semibold truncate max-w-[260px]">
                  讲义关联专题：{filters.guide_title || filters.guide_id}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setFilters((p) => ({ ...p, guide_id: undefined, guide_title: undefined }))
                  }
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-sky-500/20 hover:bg-sky-500/30 font-semibold cursor-pointer shrink-0"
                >
                  清除 <X className="w-3 h-3" />
                </button>
              </div>
            )}
          </div>
        )}

        {/* Expanded Filter Rows */}
        {filtersExpanded && (
          <div className="pt-2.5 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
            {/* Tracks + Question Type */}
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={filters.track || ''}
                onChange={(e) => {
                  setFilters((p) => ({ ...p, track: e.target.value || undefined }));
                  setCurrentIdx(0);
                }}
                className="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs text-slate-800 dark:text-slate-200"
              >
                <option value="">全部轨道</option>
                {tracks.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>

              <div className="flex flex-wrap gap-1">
                {[
                  { id: '', label: '全题型' },
                  { id: 'single_choice', label: '单选' },
                  { id: 'multi_choice', label: '多选' },
                  { id: 'short_answer', label: '问答' },
                  { id: 'coding', label: '算法' },
                ].map((tp) => {
                  const active = (filters.type || '') === tp.id;
                  return (
                    <button
                      key={tp.id}
                      type="button"
                      onClick={() => {
                        setFilters((p) => ({ ...p, type: tp.id || undefined }));
                        setCurrentIdx(0);
                      }}
                      className={`px-2.5 py-1 rounded-lg text-xs font-medium border cursor-pointer ${
                        active
                          ? 'bg-emerald-500 text-slate-950 border-emerald-400 font-semibold'
                          : 'bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      {tp.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Difficulty + Bookmark/Wrong + Reset */}
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1">
                {[
                  { val: null, label: '全难度' },
                  { val: 1, label: '★ 基础' },
                  { val: 2, label: '★★ 中等' },
                  { val: 3, label: '★★★ 进阶' },
                ].map((d) => {
                  const active = (filters.difficulty ?? null) === d.val;
                  return (
                    <button
                      key={String(d.val)}
                      type="button"
                      onClick={() => {
                        setFilters((p) => ({ ...p, difficulty: d.val }));
                        setCurrentIdx(0);
                      }}
                      className={`px-2.5 py-1 rounded-lg text-xs font-medium border cursor-pointer ${
                        active
                          ? 'bg-amber-500 text-slate-950 border-amber-400 font-semibold'
                          : 'bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      {d.label}
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() => {
                  setFilters((p) => ({ ...p, bookmarked_only: !p.bookmarked_only }));
                  setCurrentIdx(0);
                }}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold border cursor-pointer ${
                  filters.bookmarked_only
                    ? 'bg-amber-500/15 text-amber-600 dark:text-amber-300 border-amber-500/40'
                    : 'bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                }`}
              >
                <Bookmark className="w-3 h-3" />
                仅收藏
              </button>

              <button
                type="button"
                onClick={() => {
                  setFilters((p) => ({ ...p, wrong_only: !p.wrong_only }));
                  setCurrentIdx(0);
                }}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold border cursor-pointer ${
                  filters.wrong_only
                    ? 'bg-rose-500/15 text-rose-600 dark:text-rose-300 border-rose-500/40'
                    : 'bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                }`}
              >
                <AlertCircle className="w-3 h-3" />
                仅错题本
              </button>

              {activeFilterCount > 0 && (
                <button
                  type="button"
                  onClick={resetAllFilters}
                  className="ml-auto inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  重置筛选
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Horizontal Progress Bar + Collapsible Number Grid */}
      {!loading && questions.length > 0 && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] px-4 py-3 space-y-2.5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 flex-1 min-w-0">
              <span className="text-xs font-bold tabular-nums text-slate-700 dark:text-slate-200 shrink-0">
                第 {currentIdx + 1} / {questions.length} 题
              </span>
              <div className="flex-1 h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-sky-400 transition-all duration-300"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
              <span className="text-[11px] font-semibold text-slate-400 tabular-nums shrink-0">
                {progressPct}%
              </span>
            </div>

            <button
              type="button"
              onClick={() => setNavGridOpen((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer shrink-0 ${
                navGridOpen
                  ? 'bg-sky-500/15 text-sky-600 dark:text-sky-300 border-sky-500/35'
                  : 'bg-slate-100 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
              }`}
            >
              <Grid3X3 className="w-3.5 h-3.5" />
              题号跳转
            </button>
          </div>

          {navGridOpen && (
            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
              <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400">
                <span className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-emerald-400" /> 已掌握
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-rose-400" /> 错题本
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-amber-400" /> 收藏
                </span>
              </div>
              <div className="grid grid-cols-7 sm:grid-cols-10 md:grid-cols-12 lg:grid-cols-16 gap-1.5 max-h-48 overflow-y-auto pr-1">
                {questions.map((q, idx) => {
                  const active = idx === currentIdx;
                  const m = getMasteryMeta(q.state.mastery);
                  return (
                    <button
                      key={q.id}
                      type="button"
                      onClick={() => {
                        setCurrentIdx(idx);
                        setNavGridOpen(false);
                      }}
                      title={`${idx + 1}. ${q.title}`}
                      className={`relative h-9 rounded-lg text-xs font-bold tabular-nums border transition-all cursor-pointer ${
                        active
                          ? 'bg-emerald-500 text-slate-950 border-emerald-400 ring-2 ring-emerald-500/30'
                          : q.state.in_wrong_book
                            ? 'bg-rose-500/10 text-rose-600 dark:text-rose-300 border-rose-500/30 hover:bg-rose-500/20'
                            : q.state.mastery >= 3
                              ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/25 hover:bg-emerald-500/20'
                              : 'bg-slate-100 dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-sky-500/40'
                      }`}
                    >
                      {idx + 1}
                      {!active && (
                        <span
                          className={`absolute top-1 right-1 w-1.5 h-1.5 rounded-full ${
                            q.state.bookmarked ? 'bg-amber-400' : m.dotClass
                          }`}
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Body */}
      {loading ? (
        <div className="py-20 flex flex-col items-center justify-center gap-3 text-slate-400">
          <Loader2 className="w-6 h-6 animate-spin text-emerald-500" />
          <span className="text-sm">正在筛选题目...</span>
        </div>
      ) : error ? (
        <div className="p-4 rounded-2xl border border-rose-500/30 bg-rose-500/10 text-rose-500 text-sm">
          {error}
        </div>
      ) : !currentQuestion ? (
        <div className="p-10 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] text-center space-y-3">
          <p className="text-slate-500 dark:text-slate-400 text-sm">
            当前筛选条件下没有找到匹配的题目。
          </p>
          <button
            type="button"
            onClick={resetAllFilters}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-emerald-500 text-slate-950 hover:bg-emerald-400 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            清除全部筛选条件
          </button>
        </div>
      ) : (
        <>
          <div
            {...swipeHandlers}
            className="relative touch-pan-y select-auto"
          >
            {/* Subtle mobile swipe edge indicator pill */}
            {swipeState && (
              <div
                className={`pointer-events-none fixed top-1/2 -translate-y-1/2 z-40 px-3 py-1.5 rounded-full text-xs font-bold shadow-lg border backdrop-blur-md transition-opacity ${
                  swipeState.direction === 'next' ? 'right-3' : 'left-3'
                } ${
                  swipeState.atEdge
                    ? 'bg-slate-900/85 text-slate-300 border-slate-700'
                    : swipeState.ready
                      ? 'bg-emerald-500 text-slate-950 border-emerald-400'
                      : 'bg-slate-900/85 text-white border-slate-700'
                }`}
              >
                {swipeState.direction === 'next'
                  ? swipeState.atEdge
                    ? '已是最后一题'
                    : swipeState.ready
                      ? '松手下一题 →'
                      : '继续左滑 →'
                  : swipeState.atEdge
                    ? '已是第一题'
                    : swipeState.ready
                      ? '← 松手上一题'
                      : '← 继续右滑'}
              </div>
            )}

            <div
              style={
                swipeState
                  ? { transform: `translateX(${swipeState.offsetX}px)` }
                  : undefined
              }
              className={swipeState ? 'will-change-transform' : 'transition-transform duration-150'}
            >
              <QuestionCard
                question={currentQuestion}
                modules={modules}
                mode={filters.wrong_only ? 'wrong_review' : filters.weak_sort ? 'weak_review' : 'drill'}
                theme={theme}
                questionNumber={currentIdx + 1}
                totalCount={questions.length}
                onStateChange={handleStateChange}
                onOpenGuide={onOpenGuide}
                onToast={onToast}
              />
            </div>
          </div>

          {/* Thumb-Friendly Bottom Prev/Next Navigation Bar */}
          <div className="space-y-2 pt-1">
            <div className="flex items-center justify-between gap-3">
              <button
                type="button"
                disabled={currentIdx === 0}
                onClick={goPrevQuestion}
                className="flex-1 sm:flex-none sm:min-w-[140px] py-3 px-4 rounded-xl font-semibold text-sm border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] text-slate-800 dark:text-slate-100 hover:border-sky-500/40 disabled:opacity-35 active:scale-[0.98] transition-all cursor-pointer flex items-center justify-center gap-1.5"
              >
                <ChevronLeft className="w-4 h-4" />
                上一题
              </button>

              <span className="hidden md:inline text-xs text-slate-400">
                键盘快捷键：<kbd className="px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-800 font-mono">←</kbd>{' '}
                <kbd className="px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-800 font-mono">→</kbd> 切换题目
              </span>

              <button
                type="button"
                disabled={currentIdx >= questions.length - 1}
                onClick={goNextQuestion}
                className="flex-1 sm:flex-none sm:min-w-[140px] py-3 px-4 rounded-xl font-bold text-sm bg-emerald-500 text-slate-950 hover:bg-emerald-400 disabled:opacity-35 active:scale-[0.98] shadow-sm shadow-emerald-500/20 transition-all cursor-pointer flex items-center justify-center gap-1.5"
              >
                下一题
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            {questions.length > 1 && (
              <div className="md:hidden text-center">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] text-slate-400 dark:text-slate-500 bg-slate-100/80 dark:bg-slate-900/70">
                  ← 左滑下一题 · 右滑上一题 →
                </span>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
