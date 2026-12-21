import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookCheck,
  BookOpen,
  Brain,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  GraduationCap,
  List,
  Loader2,
  Save,
  Search,
  Sparkles,
  StickyNote,
  X,
} from 'lucide-react';
import { api } from '../api';
import type {
  DrillFilterParams,
  GuideDetail,
  GuideSummary,
  ModuleStats,
  TrackInfo,
} from '../types';
import {
  getMasteryMeta,
  getPriorityBadgeClass,
  MODULE_SHORT_LABELS,
  QUESTION_TYPE_META,
} from '../utils/format';
import { MathMarkdown, scrollToMarkdownAnchor } from '../components/MathMarkdown';

interface GuidesViewProps {
  initialModule?: string;
  initialGuideId?: string | null;
  filterVersion: number;
  tracks: TrackInfo[];
  modules: ModuleStats[];
  onPracticeGuide: (filters: DrillFilterParams) => void;
  onToast: (msg: string, tone?: 'success' | 'info' | 'error') => void;
  onStatsMutated: () => void;
}

const PRIORITY_FILTERS = ['ALL', 'P0', 'P0/P1', 'P1'] as const;

export function GuidesView({
  initialModule = '',
  initialGuideId = null,
  filterVersion,
  tracks,
  modules,
  onPracticeGuide,
  onToast,
  onStatsMutated,
}: GuidesViewProps) {
  // Catalog filters
  const [priorityFilter, setPriorityFilter] = useState<string>('ALL');
  const [moduleFilter, setModuleFilter] = useState<string>(initialModule);
  const [trackFilter, setTrackFilter] = useState<string>('');
  const [searchInput, setSearchInput] = useState<string>('');
  const [debouncedSearch, setDebouncedSearch] = useState<string>('');

  const moduleById = useMemo(() => {
    const map = new Map<string, ModuleStats>();
    for (const m of modules) {
      map.set(m.id, m);
    }
    return map;
  }, [modules]);

  const [guides, setGuides] = useState<GuideSummary[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [listError, setListError] = useState<string | null>(null);

  // Full reader state
  const [selectedGuideId, setSelectedGuideId] = useState<string | null>(initialGuideId);
  const [guideDetail, setGuideDetail] = useState<GuideDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [mobileTocOpen, setMobileTocOpen] = useState(false);
  const [expandedRecalls, setExpandedRecalls] = useState<Record<number, boolean>>({ 0: true });
  const [checkedRecalls, setCheckedRecalls] = useState<Record<number, boolean>>({});
  const [relatedOpen, setRelatedOpen] = useState(false);
  const [guideNote, setGuideNote] = useState('');
  const [savingProgress, setSavingProgress] = useState(false);
  const readerContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setModuleFilter(initialModule || '');
    setSelectedGuideId(initialGuideId || null);
  }, [initialModule, initialGuideId, filterVersion]);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(searchInput), 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const loadGuides = useCallback(async () => {
    setLoadingList(true);
    setListError(null);
    try {
      const res = await api.getGuides({
        priority: priorityFilter === 'ALL' ? undefined : priorityFilter,
        module: moduleFilter || undefined,
        track: trackFilter || undefined,
        search: debouncedSearch || undefined,
      });
      setGuides(res.items.slice().sort((a, b) => a.order - b.order));
    } catch (err) {
      setListError(err instanceof Error ? err.message : '加载讲义列表失败');
    } finally {
      setLoadingList(false);
    }
  }, [priorityFilter, moduleFilter, trackFilter, debouncedSearch]);

  useEffect(() => {
    void loadGuides();
  }, [loadGuides]);

  // Fetch full guide detail when selected
  useEffect(() => {
    if (!selectedGuideId) {
      setGuideDetail(null);
      return;
    }
    let cancelled = false;
    setLoadingDetail(true);
    setMobileTocOpen(false);
    setRelatedOpen(false);
    setExpandedRecalls({ 0: true });
    setCheckedRecalls({});

    api
      .getGuide(selectedGuideId)
      .then((detail) => {
        if (!cancelled) {
          setGuideDetail(detail);
          setGuideNote(detail.progress.note || '');
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }
      })
      .catch((err) => {
        if (!cancelled) {
          onToast(err instanceof Error ? err.message : '加载讲义内容失败', 'error');
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingDetail(false);
      });

    return () => {
      cancelled = true;
    };
  }, [selectedGuideId, onToast]);

  const updateGuideProgress = async (
    patch: { read_done?: boolean; recall_done?: boolean; note?: string },
    successMsg?: string
  ) => {
    if (!guideDetail || savingProgress) return;
    setSavingProgress(true);
    try {
      const updated = await api.patchGuideProgress(guideDetail.id, patch);
      setGuideDetail({ ...guideDetail, progress: updated });
      setGuides((prev) =>
        prev.map((g) => (g.id === guideDetail.id ? { ...g, progress: updated } : g))
      );
      onStatsMutated();
      if (successMsg) onToast(successMsg, 'success');
    } catch {
      onToast('更新讲义进度失败', 'error');
    } finally {
      setSavingProgress(false);
    }
  };

  // =========================================================================
  // FULL GUIDE READER VIEW
  // =========================================================================
  if (selectedGuideId) {
    const guideModule = guideDetail ? moduleById.get(guideDetail.module) : undefined;
    return (
      <div className="space-y-5">
        {/* Top Action Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setSelectedGuideId(null)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:border-emerald-500/40 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            返回讲义目录
          </button>

          {guideDetail && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={savingProgress}
                onClick={() =>
                  updateGuideProgress(
                    { read_done: !guideDetail.progress.read_done },
                    !guideDetail.progress.read_done ? '已标记本讲义为「已读」' : undefined
                  )
                }
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${
                  guideDetail.progress.read_done
                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/35'
                    : 'bg-white dark:bg-[#111827] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-emerald-500/40'
                }`}
              >
                <BookCheck className="w-3.5 h-3.5" />
                {guideDetail.progress.read_done ? '已读 ✓' : '标记已读'}
              </button>

              <button
                type="button"
                disabled={savingProgress}
                onClick={() =>
                  updateGuideProgress(
                    { recall_done: !guideDetail.progress.recall_done },
                    !guideDetail.progress.recall_done ? '已完成「合上复述自检」打卡！' : undefined
                  )
                }
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${
                  guideDetail.progress.recall_done
                    ? 'bg-violet-500/15 text-violet-700 dark:text-violet-300 border-violet-500/35'
                    : 'bg-white dark:bg-[#111827] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-violet-500/40'
                }`}
              >
                <Brain className="w-3.5 h-3.5" />
                {guideDetail.progress.recall_done ? '已复述打卡 ✓' : '标记已复述'}
              </button>
            </div>
          )}
        </div>

        {loadingDetail || !guideDetail ? (
          <div className="py-20 flex flex-col items-center gap-3 text-slate-400">
            <Loader2 className="w-6 h-6 animate-spin text-emerald-500" />
            <span className="text-sm">正在渲染讲义与公式...</span>
          </div>
        ) : (
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
            {/* Main Content Column */}
            <article
              ref={readerContainerRef}
              className="xl:col-span-9 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 sm:p-7 shadow-xs space-y-6"
            >
              {/* Title & Meta */}
              <header className="space-y-3 pb-4 border-b border-slate-200 dark:border-slate-800">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`px-2.5 py-0.5 rounded-md text-xs font-bold border ${getPriorityBadgeClass(
                      guideDetail.priority
                    )}`}
                  >
                    {guideDetail.priority}
                  </span>
                  <span className="px-2.5 py-0.5 rounded-md text-xs bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-medium">
                    {guideModule?.name || MODULE_SHORT_LABELS[guideDetail.module] || guideDetail.module}
                  </span>
                  <span className="inline-flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    <Clock className="w-3.5 h-3.5" />
                    预计精读 {guideDetail.read_minutes} 分钟
                  </span>
                </div>

                <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white tracking-tight">
                  {guideDetail.title}
                </h1>

                {guideDetail.summary && (
                  <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                    {guideDetail.summary}
                  </p>
                )}

                {guideModule?.textbooks && guideModule.textbooks.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400 mr-0.5">
                      <GraduationCap className="w-3.5 h-3.5 text-sky-500" />
                      对标教材 / 课程：
                    </span>
                    {guideModule.textbooks.map((book) => (
                      <span
                        key={book}
                        className="px-2 py-0.5 rounded-md text-[11px] font-medium bg-sky-500/10 text-sky-700 dark:text-sky-300 border border-sky-500/25"
                      >
                        {book}
                      </span>
                    ))}
                  </div>
                )}

                {guideDetail.tags && guideDetail.tags.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {guideDetail.tags.map((t) => (
                      <span
                        key={t}
                        className="px-2 py-0.5 rounded-md text-[11px] bg-slate-100 dark:bg-slate-800/80 text-slate-500 dark:text-slate-400"
                      >
                        #{t}
                      </span>
                    ))}
                  </div>
                )}

                {/* Mobile Collapsible TOC */}
                {guideDetail.toc && guideDetail.toc.length > 0 && (
                  <div className="xl:hidden pt-1">
                    <button
                      type="button"
                      onClick={() => setMobileTocOpen((v) => !v)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-slate-100 dark:bg-slate-800/90 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 cursor-pointer"
                    >
                      <List className="w-3.5 h-3.5 text-emerald-500" />
                      本篇目录 ({guideDetail.toc.length})
                      {mobileTocOpen ? (
                        <ChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                    </button>
                    {mobileTocOpen && (
                      <div className="mt-2 p-3 rounded-xl bg-slate-50 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 space-y-1 max-h-60 overflow-y-auto">
                        {guideDetail.toc.map((item, i) => (
                          <button
                            key={`${item.slug}-${i}`}
                            type="button"
                            onClick={() => {
                              scrollToMarkdownAnchor(
                                readerContainerRef.current,
                                item.slug || item.text
                              );
                              setMobileTocOpen(false);
                            }}
                            className={`block w-full text-left text-xs py-1 px-2 rounded-lg hover:bg-emerald-500/10 hover:text-emerald-500 cursor-pointer ${
                              item.level >= 3
                                ? 'pl-5 text-slate-500 dark:text-slate-400'
                                : 'font-semibold text-slate-700 dark:text-slate-200'
                            }`}
                          >
                            {item.text}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </header>

              {/* Markdown + KaTeX Body */}
              <MathMarkdown content={guideDetail.content} />

              {/* Interactive Recall Self-Check Prompts */}
              {guideDetail.recall_prompts && guideDetail.recall_prompts.length > 0 && (
                <section className="rounded-2xl border border-violet-500/30 bg-violet-500/[0.06] dark:bg-violet-500/[0.08] p-4 sm:p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Brain className="w-5 h-5 text-violet-500 dark:text-violet-400" />
                      <div>
                        <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                          合上复述自检（模型 / 例子 / 反例）
                        </h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          合上讲义，试着口头讲清下面每一问，全部过关后点击「标记已复述」
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={savingProgress}
                      onClick={() =>
                        updateGuideProgress(
                          { recall_done: !guideDetail.progress.recall_done },
                          !guideDetail.progress.recall_done ? '复述自检已打卡！' : undefined
                        )
                      }
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold border cursor-pointer transition-all ${
                        guideDetail.progress.recall_done
                          ? 'bg-violet-500 text-white border-violet-400'
                          : 'bg-white dark:bg-slate-900 text-violet-600 dark:text-violet-300 border-violet-500/35 hover:bg-violet-500/15'
                      }`}
                    >
                      {guideDetail.progress.recall_done ? '已复述打卡 ✓' : '完成复述打卡'}
                    </button>
                  </div>

                  <div className="space-y-2">
                    {guideDetail.recall_prompts.map((rp, idx) => {
                      const open = Boolean(expandedRecalls[idx]);
                      const done = Boolean(checkedRecalls[idx]);
                      return (
                        <div
                          key={idx}
                          className={`rounded-xl border transition-colors overflow-hidden ${
                            done
                              ? 'bg-emerald-500/10 border-emerald-500/35'
                              : 'bg-white/90 dark:bg-slate-900/80 border-slate-200 dark:border-slate-700/80'
                          }`}
                        >
                          <div className="px-3.5 py-2.5 flex items-center gap-2.5">
                            <button
                              type="button"
                              onClick={() =>
                                setCheckedRecalls((p) => ({ ...p, [idx]: !p[idx] }))
                              }
                              className={`w-5 h-5 rounded-md flex items-center justify-center border shrink-0 cursor-pointer ${
                                done
                                  ? 'bg-emerald-500 border-emerald-500 text-slate-950'
                                  : 'border-slate-400 dark:border-slate-600'
                              }`}
                              title="标记本问已复述通过"
                            >
                              {done && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                            </button>

                            <button
                              type="button"
                              onClick={() =>
                                setExpandedRecalls((p) => ({ ...p, [idx]: !p[idx] }))
                              }
                              className="flex-1 flex items-center justify-between text-left cursor-pointer"
                            >
                              <span className="text-xs font-bold px-2 py-0.5 rounded bg-violet-500/15 text-violet-700 dark:text-violet-300">
                                {rp.label}
                              </span>
                              {open ? (
                                <ChevronUp className="w-4 h-4 text-slate-400" />
                              ) : (
                                <ChevronDown className="w-4 h-4 text-slate-400" />
                              )}
                            </button>
                          </div>

                          {open && (
                            <div className="px-4 pb-3 pt-0.5 text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
                              <MathMarkdown content={rp.prompt} compact />
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}

              {/* Personal Guide Notes */}
              <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-200">
                    <StickyNote className="w-4 h-4 text-amber-500" />
                    本篇讲义笔记 / 个人补充口诀
                  </span>
                  <button
                    type="button"
                    disabled={savingProgress}
                    onClick={() =>
                      updateGuideProgress({ note: guideNote }, '讲义笔记已保存')
                    }
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/25 cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" />
                    保存笔记
                  </button>
                </div>
                <textarea
                  value={guideNote}
                  onChange={(e) => setGuideNote(e.target.value)}
                  rows={3}
                  placeholder="记下你的压缩总结、对比表格或口诀..."
                  className="w-full rounded-xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-3 text-sm text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
                />
              </section>

              {/* Prominent Practice Related Questions CTA */}
              <section className="rounded-2xl border border-emerald-500/30 bg-gradient-to-r from-emerald-500/12 via-sky-500/10 to-violet-500/10 p-4 sm:p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                      <Sparkles className="w-4 h-4 text-emerald-500" />
                      本讲义的配套练习
                    </h3>
                    <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5 tabular-nums">
                      共 <strong>{guideDetail.related_question_count}</strong> 道关联题 · 已掌握{' '}
                      <strong className="text-emerald-600 dark:text-emerald-400">
                        {guideDetail.related_mastered_count}
                      </strong>{' '}
                      题
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={guideDetail.related_question_count === 0}
                    onClick={() =>
                      onPracticeGuide({
                        guide_id: guideDetail.id,
                        guide_title: guideDetail.title,
                      })
                    }
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl font-bold text-sm bg-emerald-500 text-slate-950 hover:bg-emerald-400 disabled:opacity-40 shadow-md shadow-emerald-500/20 cursor-pointer"
                  >
                    <span>
                      刷本讲义关联题（共 {guideDetail.related_question_count} 题 · 已掌握{' '}
                      {guideDetail.related_mastered_count} 题）
                    </span>
                    <ArrowRight className="w-4 h-4 shrink-0" />
                  </button>
                </div>

                {guideDetail.related_questions && guideDetail.related_questions.length > 0 && (
                  <div>
                    <button
                      type="button"
                      onClick={() => setRelatedOpen((v) => !v)}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-sky-600 dark:text-sky-400 cursor-pointer"
                    >
                      {relatedOpen ? '收起关联题目列表' : '查看关联题目清单'}
                      {relatedOpen ? (
                        <ChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                    </button>

                    {relatedOpen && (
                      <div className="mt-2.5 space-y-1.5">
                        {guideDetail.related_questions.map((rq) => {
                          const tm = QUESTION_TYPE_META[rq.type];
                          const mm = getMasteryMeta(rq.mastery);
                          return (
                            <div
                              key={rq.id}
                              className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white/80 dark:bg-slate-900/75 border border-slate-200/80 dark:border-slate-800 text-xs"
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <span
                                  className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border shrink-0 ${tm.badgeClass}`}
                                >
                                  {tm.short}
                                </span>
                                <span className="truncate font-medium text-slate-800 dark:text-slate-200">
                                  {rq.title}
                                </span>
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0">
                                {rq.in_wrong_book && (
                                  <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-rose-500/15 text-rose-500">
                                    错题
                                  </span>
                                )}
                                <span
                                  className={`px-1.5 py-0.5 rounded text-[10px] border ${mm.badgeClass}`}
                                >
                                  {mm.label}
                                </span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </section>
            </article>

            {/* Wide Desktop Sticky TOC Sidebar */}
            <aside className="hidden xl:block xl:col-span-3 sticky top-6 space-y-4">
              {guideDetail.toc && guideDetail.toc.length > 0 && (
                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4 space-y-2.5">
                  <div className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                    <List className="w-3.5 h-3.5 text-emerald-500" />
                    讲义目录
                  </div>
                  <nav className="space-y-1 max-h-[65vh] overflow-y-auto pr-1">
                    {guideDetail.toc.map((item, idx) => (
                      <button
                        key={`${item.slug}-${idx}`}
                        type="button"
                        onClick={() =>
                          scrollToMarkdownAnchor(
                            readerContainerRef.current,
                            item.slug || item.text
                          )
                        }
                        className={`block w-full text-left text-xs py-1.5 px-2 rounded-lg hover:bg-emerald-500/10 hover:text-emerald-600 dark:hover:text-emerald-300 transition-colors cursor-pointer ${
                          item.level >= 3
                            ? 'pl-4 text-slate-500 dark:text-slate-400'
                            : 'font-semibold text-slate-700 dark:text-slate-200'
                        }`}
                      >
                        {item.text}
                      </button>
                    ))}
                  </nav>
                </div>
              )}

              {guideDetail.related_question_count > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    onPracticeGuide({
                      guide_id: guideDetail.id,
                      guide_title: guideDetail.title,
                    })
                  }
                  className="w-full py-3 px-4 rounded-2xl font-bold text-xs bg-emerald-500 text-slate-950 hover:bg-emerald-400 shadow-md shadow-emerald-500/20 transition-all cursor-pointer flex items-center justify-center gap-1.5"
                >
                  <Sparkles className="w-4 h-4" />
                  刷关联题 ({guideDetail.related_mastered_count}/
                  {guideDetail.related_question_count})
                </button>
              )}
            </aside>
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // GUIDES CATALOG VIEW
  // =========================================================================
  const readDoneCount = guides.filter((g) => g.progress.read_done).length;
  const recallDoneCount = guides.filter((g) => g.progress.recall_done).length;

  return (
    <div className="space-y-5">
      {/* Header */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <BookOpen className="w-5 h-5 text-emerald-500" />
              配套知识点讲义中心
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              阅读讲义后，尝试回答复述问题，再练习关联题目。
            </p>
          </div>

          <div className="flex items-center gap-2 text-xs tabular-nums">
            <span className="px-2.5 py-1 rounded-lg bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25 font-semibold">
              已读 {readDoneCount}/{guides.length}
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-violet-500/12 text-violet-700 dark:text-violet-300 border border-violet-500/25 font-semibold">
              已复述 {recallDoneCount}/{guides.length}
            </span>
          </div>
        </div>

        {/* Secondary Filters */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Priority Pills */}
          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
            {PRIORITY_FILTERS.map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setPriorityFilter(p)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold border whitespace-nowrap cursor-pointer transition-colors ${
                  priorityFilter === p
                    ? 'bg-emerald-500 text-slate-950 border-emerald-400'
                    : 'bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800'
                }`}
              >
                {p === 'ALL' ? '全部优先级' : p}
              </button>
            ))}
          </div>

          <select
            value={moduleFilter}
            onChange={(e) => setModuleFilter(e.target.value)}
            className="px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
          >
            <option value="">全部科目 ({modules.length})</option>
            <option value="general">总览路线</option>
            {modules.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.short_name}
                  </option>
                ))}
          </select>

          <select
            value={trackFilter}
            onChange={(e) => setTrackFilter(e.target.value)}
            className="px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
          >
            <option value="">全部轨道</option>
            {tracks.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>

          <div className="relative flex-1 min-w-[180px]">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="搜索讲义标题、关键词..."
              className="w-full pl-8 pr-7 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
            />
            {searchInput && (
              <button
                type="button"
                onClick={() => setSearchInput('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Guides Grid */}
      {loadingList ? (
        <div className="py-16 flex flex-col items-center gap-3 text-slate-400">
          <Loader2 className="w-6 h-6 animate-spin text-emerald-500" />
          <span className="text-sm">正在加载讲义目录...</span>
        </div>
      ) : listError ? (
        <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-rose-500 text-sm">
          {listError}
        </div>
      ) : guides.length === 0 ? (
        <div className="p-10 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] text-center text-sm text-slate-500">
          没有找到匹配的讲义。
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
          {guides.map((g) => {
            const qPct =
              g.related_question_count > 0
                ? Math.round((g.related_mastered_count / g.related_question_count) * 100)
                : 0;
            const modObj = moduleById.get(g.module);
            return (
              <div
                key={g.id}
                onClick={() => setSelectedGuideId(g.id)}
                className="group rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4 flex flex-col justify-between gap-3.5 hover:border-emerald-500/45 transition-all cursor-pointer shadow-xs"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span
                        className={`px-2 py-0.5 rounded-md text-[11px] font-bold border ${getPriorityBadgeClass(
                          g.priority
                        )}`}
                      >
                        {g.priority}
                      </span>
                      <span className="px-2 py-0.5 rounded-md text-[11px] bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                        {modObj?.short_name || MODULE_SHORT_LABELS[g.module] || g.module}
                      </span>
                    </div>

                    <div className="flex items-center gap-1">
                      {g.progress.read_done && (
                        <span
                          className="p-1 rounded-md bg-emerald-500/15 text-emerald-500"
                          title="已读"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        </span>
                      )}
                      {g.progress.recall_done && (
                        <span
                          className="p-1 rounded-md bg-violet-500/15 text-violet-500"
                          title="已复述"
                        >
                          <Brain className="w-3.5 h-3.5" />
                        </span>
                      )}
                    </div>
                  </div>

                  <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white group-hover:text-emerald-600 dark:group-hover:text-emerald-400 transition-colors leading-snug">
                    {g.title}
                  </h3>

                  <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2 leading-relaxed">
                    {g.summary}
                  </p>

                  {modObj?.textbooks && modObj.textbooks.length > 0 && (
                    <div className="flex flex-wrap gap-1 pt-0.5">
                      {modObj.textbooks.slice(0, 2).map((book) => (
                        <span
                          key={book}
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] bg-slate-100/90 dark:bg-slate-800/80 text-slate-500 dark:text-slate-400 max-w-[165px]"
                          title={book}
                        >
                          <GraduationCap className="w-2.5 h-2.5 shrink-0 opacity-75" />
                          <span className="truncate">{book}</span>
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800/80 space-y-2">
                  <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                    <span className="inline-flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      {g.read_minutes} 分钟
                    </span>
                    <span>
                      关联题 {g.related_mastered_count}/{g.related_question_count} 已掌握
                    </span>
                  </div>
                  {g.related_question_count > 0 && (
                    <div className="h-1 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-sky-400"
                        style={{ width: `${qPct}%` }}
                      />
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
