import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Loader2,
  Play,
  Rocket,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  StickyNote,
  X,
} from 'lucide-react';
import { api } from '../api';
import type {
  DrillFilterParams,
  ExamSessionDetail,
  ModuleStats,
  QuestionState,
  QuestionWithState,
  TrackInfo,
  WrongBookResponse,
} from '../types';
import {
  formatAnswerPreview,
  getDifficultyMeta,
  MODULE_SHORT_LABELS,
  QUESTION_TYPE_META,
} from '../utils/format';
import { MathMarkdown } from '../components/MathMarkdown';
import { QuestionCard } from '../components/QuestionCard';

interface WrongBookViewProps {
  tracks: TrackInfo[];
  modules: ModuleStats[];
  theme: 'dark' | 'light';
  onStartWrongDrill: (filters: DrillFilterParams) => void;
  onExamStarted: (session: ExamSessionDetail) => void;
  onOpenGuide: (guideId: string, anchor?: string | null) => void;
  onToast: (
    msg: string,
    tone?: 'success' | 'info' | 'error',
    action?: { label: string; onClick: () => void }
  ) => void;
  onStatsMutated: () => void;
}

export function WrongBookView({
  tracks,
  modules,
  theme,
  onStartWrongDrill,
  onExamStarted,
  onOpenGuide,
  onToast,
  onStatsMutated,
}: WrongBookViewProps) {
  const [moduleFilter, setModuleFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [trackFilter, setTrackFilter] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');

  const [data, setData] = useState<WrongBookResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [launchingShuffle, setLaunchingShuffle] = useState(false);

  // Per-card inline redo & inline note editing
  const [redoId, setRedoId] = useState<string | null>(null);
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [savingNoteId, setSavingNoteId] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(searchInput), 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const fetchWrongBook = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getWrongBook({
        module: moduleFilter || undefined,
        type: typeFilter || undefined,
        track: trackFilter || undefined,
        search: debouncedSearch || undefined,
      });
      setData(res);
      const drafts: Record<string, string> = {};
      for (const item of res.items) {
        drafts[item.id] = item.state.personal_note || '';
      }
      setNoteDrafts(drafts);
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载错题本失败');
    } finally {
      setLoading(false);
    }
  }, [moduleFilter, typeFilter, trackFilter, debouncedSearch]);

  useEffect(() => {
    void fetchWrongBook();
  }, [fetchWrongBook]);

  const handleSaveInlineNote = async (q: QuestionWithState) => {
    setSavingNoteId(q.id);
    try {
      const text = noteDrafts[q.id] ?? '';
      const updated = await api.patchQuestionState(q.id, { personal_note: text });
      setData((prev) =>
        prev
          ? {
              ...prev,
              items: prev.items.map((item) =>
                item.id === q.id ? { ...item, state: updated } : item
              ),
            }
          : prev
      );
      onToast('已保存错题反思笔记', 'success');
    } catch {
      onToast('保存笔记失败', 'error');
    } finally {
      setSavingNoteId(null);
    }
  };

  const handleMarkMasteredAndRemove = async (q: QuestionWithState) => {
    const prevMastery = q.state.mastery;
    try {
      await api.patchQuestionState(q.id, { in_wrong_book: false, mastery: 3 });
      setData((prev) => {
        if (!prev) return prev;
        const nextItems = prev.items.filter((item) => item.id !== q.id);
        const nextByModule = { ...prev.by_module };
        if (nextByModule[q.module]) {
          nextByModule[q.module] = Math.max(0, nextByModule[q.module] - 1);
          if (nextByModule[q.module] === 0) delete nextByModule[q.module];
        }
        return {
          ...prev,
          total: nextItems.length,
          by_module: nextByModule,
          items: nextItems,
        };
      });
      if (redoId === q.id) setRedoId(null);
      onStatsMutated();

      onToast(`已将「${q.title}」标为掌握并移出错题本`, 'success', {
        label: '撤销',
        onClick: async () => {
          try {
            await api.patchQuestionState(q.id, {
              in_wrong_book: true,
              mastery: prevMastery,
            });
            await fetchWrongBook();
            onStatsMutated();
          } catch {
            // ignore
          }
        },
      });
    } catch {
      onToast('移出错题本失败', 'error');
    }
  };

  const handleLaunchWrongShuffle = async () => {
    if (launchingShuffle || !data || data.total === 0) return;
    setLaunchingShuffle(true);
    try {
      const sc = data.by_type.single_choice || 0;
      const mc = data.by_type.multi_choice || 0;
      const sa = data.by_type.short_answer || 0;
      const cd = data.by_type.coding || 0;
      const session = await api.startExam({
        source_type: 'shuffle',
        shuffle_options: true,
        shuffle_config: {
          preset_id: 'wrong_focus',
          title: '错题本定向突击卷',
          tracks: trackFilter ? [trackFilter] : [],
          modules: moduleFilter ? [moduleFilter] : [],
          counts: {
            single_choice: Math.min(20, sc || 10),
            multi_choice: Math.min(12, mc || 5),
            short_answer: Math.min(4, sa),
            coding: Math.min(3, cd),
          },
          duration_minutes: Math.max(15, Math.min(60, data.total * 2)),
          shuffle_options: true,
          prefer_wrong_or_unseen: true,
          wrong_only: true,
          seed: null,
        },
      });
      onExamStarted(session);
    } catch (err) {
      onToast(err instanceof Error ? err.message : '生成错题突击卷失败', 'error');
    } finally {
      setLaunchingShuffle(false);
    }
  };

  const handleInlineStateChange = (questionId: string, nextState: QuestionState) => {
    setData((prev) =>
      prev
        ? {
            ...prev,
            items: prev.items.map((item) =>
              item.id === questionId ? { ...item, state: nextState } : item
            ),
          }
        : prev
    );
    onStatsMutated();
  };

  const items = data?.items ?? [];

  return (
    <div className="space-y-5">
      {/* Top Studio Header & Action Bar */}
      <section className="rounded-2xl border border-rose-500/25 bg-gradient-to-br from-rose-500/[0.08] via-white to-amber-500/[0.05] dark:from-rose-500/[0.11] dark:via-[#111827] dark:to-amber-500/[0.07] p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-5 h-5 text-rose-500" />
              <h1 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white">
                错题回顾工作室
              </h1>
              <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-rose-500/15 text-rose-600 dark:text-rose-300 border border-rose-500/30 tabular-nums">
                共 {data?.total ?? 0} 题
              </span>
            </div>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">
              对比上次误选、补充复盘笔记、一键直达对应讲义，把每一个失分点彻底清零。
            </p>
          </div>

          <div className="flex flex-wrap gap-2 w-full sm:w-auto">
            <button
              type="button"
              disabled={items.length === 0}
              onClick={() =>
                onStartWrongDrill({
                  wrong_only: true,
                  module: moduleFilter || undefined,
                  type: typeFilter || undefined,
                  track: trackFilter || undefined,
                })
              }
              className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold bg-white dark:bg-slate-800 text-slate-900 dark:text-white border border-slate-200 dark:border-slate-700 hover:border-emerald-500/40 disabled:opacity-40 cursor-pointer"
            >
              <Play className="w-4 h-4 text-emerald-500" />
              逐题重刷错题
            </button>

            <button
              type="button"
              disabled={items.length === 0 || launchingShuffle}
              onClick={handleLaunchWrongShuffle}
              className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold bg-rose-500 text-white hover:bg-rose-400 disabled:opacity-40 shadow-md shadow-rose-500/20 cursor-pointer"
            >
              {launchingShuffle ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Rocket className="w-4 h-4" />
              )}
              🚀 一键 Shuffle 错题突击卷
            </button>
          </div>
        </div>

        {/* Module Breakdown Pills */}
        {data && Object.keys(data.by_module).length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-rose-500/15">
            <button
              type="button"
              onClick={() => setModuleFilter('')}
              className={`px-2.5 py-1 rounded-lg text-xs font-semibold border cursor-pointer ${
                moduleFilter === ''
                  ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-950 border-slate-900 dark:border-white'
                  : 'bg-white/70 dark:bg-slate-900/70 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800'
              }`}
            >
              全部模块 ({data.total})
            </button>
            {Object.entries(data.by_module).map(([modId, cnt]) => (
              <button
                key={modId}
                type="button"
                onClick={() => setModuleFilter(moduleFilter === modId ? '' : modId)}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors cursor-pointer tabular-nums ${
                  moduleFilter === modId
                    ? 'bg-rose-500 text-white border-rose-400'
                    : 'bg-white/70 dark:bg-slate-900/70 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-rose-500/40'
                }`}
              >
                {MODULE_SHORT_LABELS[modId] || modId} · {cnt}
              </button>
            ))}
          </div>
        )}
      </section>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="搜索错题标题、题干或个人笔记..."
            className="w-full pl-9 pr-8 py-2 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 text-xs sm:text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-rose-500/35"
          />
          {searchInput && (
            <button
              type="button"
              onClick={() => setSearchInput('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <select
          value={moduleFilter}
          onChange={(e) => setModuleFilter(e.target.value)}
          className="px-3 py-2 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200"
        >
          <option value="">全部模块</option>
          {modules.map((m) => (
            <option key={m.id} value={m.id}>
              {m.short_name}
            </option>
          ))}
        </select>

        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          className="px-3 py-2 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200"
        >
          <option value="">全部题型</option>
          <option value="single_choice">单选题</option>
          <option value="multi_choice">多选题</option>
          <option value="short_answer">工程问答</option>
          <option value="coding">算法编码</option>
        </select>

        <select
          value={trackFilter}
          onChange={(e) => setTrackFilter(e.target.value)}
          className="px-3 py-2 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200"
        >
          <option value="">全部轨道</option>
          {tracks.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
      </div>

      {/* Wrong Question Cards */}
      {loading ? (
        <div className="py-16 flex flex-col items-center gap-3 text-slate-400">
          <Loader2 className="w-6 h-6 animate-spin text-rose-500" />
          <span className="text-sm">正在加载错题本...</span>
        </div>
      ) : error ? (
        <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-rose-500 text-sm">
          {error}
        </div>
      ) : items.length === 0 ? (
        <div className="p-12 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] text-center space-y-3">
          <Sparkles className="w-10 h-10 text-emerald-500 mx-auto" />
          <h3 className="text-base font-bold text-slate-900 dark:text-white">
            太棒了！当前条件下没有待消灭的错题
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            刷题或模拟考中做错、自评「不会/模糊」的题目会自动沉淀到这里。
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {items.map((q) => {
            const typeMeta = QUESTION_TYPE_META[q.type];
            const diffMeta = getDifficultyMeta(q.difficulty);
            const isRedoing = redoId === q.id;
            const noteChanged = (noteDrafts[q.id] ?? '') !== (q.state.personal_note || '');

            return (
              <div
                key={q.id}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4 sm:p-5 space-y-4 shadow-xs"
              >
                {/* Header Row */}
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="px-2 py-0.5 rounded-md text-xs font-bold bg-rose-500/15 text-rose-600 dark:text-rose-300 border border-rose-500/30 tabular-nums">
                      错 {Math.max(1, q.state.wrong_count)} 次
                    </span>
                    <span className={`px-2 py-0.5 rounded-md text-xs font-semibold border ${typeMeta.badgeClass}`}>
                      {typeMeta.short}
                    </span>
                    <span className={`px-2 py-0.5 rounded-md text-xs border ${diffMeta.badgeClass}`}>
                      {diffMeta.stars}
                    </span>
                    <span className="px-2 py-0.5 rounded-md text-xs bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                      {MODULE_SHORT_LABELS[q.module] || q.module}
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setRedoId(isRedoing ? null : q.id)}
                      className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                        isRedoing
                          ? 'bg-sky-500 text-slate-950 border-sky-400'
                          : 'bg-sky-500/12 text-sky-700 dark:text-sky-300 border-sky-500/30 hover:bg-sky-500/20'
                      }`}
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      {isRedoing ? '收起重做' : '单题重做'}
                      {isRedoing ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                    </button>

                    <button
                      type="button"
                      onClick={() => handleMarkMasteredAndRemove(q)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-semibold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 hover:bg-emerald-500 hover:text-slate-950 transition-colors cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      标记已掌握移出
                    </button>
                  </div>
                </div>

                {/* Title + Compact Prompt */}
                <div className="space-y-1.5">
                  <h3 className="text-base font-bold text-slate-900 dark:text-white leading-snug">
                    {q.title}
                  </h3>
                  {!isRedoing && (
                    <div className="text-slate-600 dark:text-slate-300 line-clamp-3">
                      <MathMarkdown content={q.prompt} compact />
                    </div>
                  )}
                </div>

                {/* Last Wrong Answer vs Correct Answer Comparison */}
                {!isRedoing && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                    <div className="p-3 rounded-xl bg-rose-500/[0.07] border border-rose-500/25">
                      <span className="font-bold text-rose-600 dark:text-rose-300 block mb-1">
                        上次错误作答
                      </span>
                      <span className="font-mono text-sm font-semibold text-rose-700 dark:text-rose-200">
                        {formatAnswerPreview(q.state.last_wrong_answer)}
                      </span>
                    </div>

                    <div className="p-3 rounded-xl bg-emerald-500/[0.07] border border-emerald-500/25">
                      <span className="font-bold text-emerald-700 dark:text-emerald-300 block mb-1">
                        标准参考答案
                      </span>
                      <span className="font-mono text-sm font-semibold text-emerald-700 dark:text-emerald-200">
                        {q.answer && q.answer.length > 0
                          ? q.answer.join(', ')
                          : q.type === 'short_answer'
                            ? '展开「单题重做」对照要点清单与参考答案'
                            : '展开「单题重做」对照思路闪卡与标准代码'}
                      </span>
                    </div>
                  </div>
                )}

                {/* Linked Guides Pills */}
                {q.resolved_guides && q.resolved_guides.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {q.resolved_guides.map((g, i) => (
                      <button
                        key={`${g.id}-${i}`}
                        type="button"
                        onClick={() => onOpenGuide(g.id, g.anchor)}
                        className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-sky-500/12 text-sky-700 dark:text-sky-300 border border-sky-500/25 hover:bg-sky-500/25 transition-colors cursor-pointer"
                      >
                        <BookOpen className="w-3.5 h-3.5" />
                        打开对应讲义：{g.title}
                        {g.anchor && <span className="opacity-70">#{g.anchor}</span>}
                      </button>
                    ))}
                  </div>
                )}

                {/* Inline Expandable QuestionCard for Single-Question Redo */}
                {isRedoing && (
                  <div className="pt-2 border-t border-slate-200 dark:border-slate-800">
                    <QuestionCard
                      question={q}
                      modules={modules}
                      mode="wrong_review"
                      theme={theme}
                      onStateChange={handleInlineStateChange}
                      onOpenGuide={onOpenGuide}
                      onToast={(msg, tone) => onToast(msg, tone)}
                    />
                  </div>
                )}

                {/* Inline Reflection Note Editor */}
                {!isRedoing && (
                  <div className="pt-2 border-t border-slate-100 dark:border-slate-800/80 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-600 dark:text-amber-400">
                        <StickyNote className="w-3.5 h-3.5" />
                        错因反思笔记
                      </span>
                      {noteChanged && (
                        <button
                          type="button"
                          disabled={savingNoteId === q.id}
                          onClick={() => handleSaveInlineNote(q)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold bg-amber-500 text-slate-950 hover:bg-amber-400 cursor-pointer"
                        >
                          {savingNoteId === q.id ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <Save className="w-3 h-3" />
                          )}
                          保存反思
                        </button>
                      )}
                    </div>
                    <textarea
                      value={noteDrafts[q.id] ?? ''}
                      onChange={(e) =>
                        setNoteDrafts((prev) => ({ ...prev, [q.id]: e.target.value }))
                      }
                      rows={2}
                      placeholder="写下为什么做错、下次一眼避坑的关键词..."
                      className="w-full rounded-xl bg-slate-50 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 p-2.5 text-xs sm:text-sm text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-amber-500/40"
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
