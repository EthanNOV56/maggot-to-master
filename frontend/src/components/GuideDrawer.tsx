import { useEffect, useRef, useState } from 'react';
import {
  BookCheck,
  BookOpen,
  Brain,
  ChevronDown,
  ChevronUp,
  Clock,
  ExternalLink,
  List,
  Loader2,
  Sparkles,
  X,
} from 'lucide-react';
import { api } from '../api';
import type { GuideDetail } from '../types';
import { getPriorityBadgeClass } from '../utils/format';
import { MathMarkdown, scrollToMarkdownAnchor } from './MathMarkdown';

interface GuideDrawerProps {
  guideId: string | null;
  anchor?: string | null;
  onClose: () => void;
  onOpenFullGuide?: (guideId: string) => void;
  onPracticeGuide?: (guideId: string, title: string) => void;
  onProgressChanged?: () => void;
}

export function GuideDrawer({
  guideId,
  anchor,
  onClose,
  onOpenFullGuide,
  onPracticeGuide,
  onProgressChanged,
}: GuideDrawerProps) {
  const [guide, setGuide] = useState<GuideDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showToc, setShowToc] = useState(false);
  const [showRecall, setShowRecall] = useState(false);
  const [saving, setSaving] = useState(false);
  const contentRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!guideId) {
      setGuide(null);
      setError(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    setShowToc(false);
    setShowRecall(false);

    api
      .getGuide(guideId)
      .then((data) => {
        if (!cancelled) {
          setGuide(data);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : '加载讲义失败');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [guideId]);

  // Scroll to target anchor once rendered
  useEffect(() => {
    if (!guide || !anchor) return;
    const timer = setTimeout(() => {
      scrollToMarkdownAnchor(contentRef.current, anchor);
    }, 120);
    return () => clearTimeout(timer);
  }, [guide, anchor]);

  // Close on Escape
  useEffect(() => {
    if (!guideId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [guideId, onClose]);

  if (!guideId) return null;

  const toggleProgress = async (field: 'read_done' | 'recall_done') => {
    if (!guide || saving) return;
    const nextVal = !guide.progress[field];
    setSaving(true);
    try {
      const updated = await api.patchGuideProgress(guide.id, { [field]: nextVal });
      setGuide({ ...guide, progress: updated });
      onProgressChanged?.();
    } catch {
      // ignore quietly
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end md:items-stretch md:justify-end">
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-slate-950/70 backdrop-blur-xs transition-opacity"
        onClick={onClose}
      />

      {/* Drawer container: Bottom Sheet on mobile, Right Slide-Over on desktop */}
      <div className="relative z-10 w-full md:max-w-2xl h-[90dvh] md:h-full bg-white dark:bg-[#0d1424] border-t md:border-t-0 md:border-l border-slate-200 dark:border-slate-800 rounded-t-2xl md:rounded-none shadow-2xl flex flex-col overflow-hidden">
        {/* Mobile grab handle */}
        <div className="md:hidden flex justify-center pt-2 pb-1">
          <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-700" />
        </div>

        {/* Header */}
        <div className="px-4 md:px-6 py-3 border-b border-slate-200 dark:border-slate-800 flex items-start gap-3 shrink-0 bg-slate-50/80 dark:bg-slate-900/70">
          <div className="flex-1 min-w-0">
            {guide ? (
              <>
                <div className="flex items-center flex-wrap gap-1.5 mb-1">
                  <span
                    className={`px-2 py-0.5 text-[11px] font-semibold rounded-md border ${getPriorityBadgeClass(
                      guide.priority
                    )}`}
                  >
                    {guide.priority}
                  </span>
                  <span className="inline-flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400">
                    <Clock className="w-3 h-3" />
                    约 {guide.read_minutes} 分钟
                  </span>
                  {anchor && (
                    <span className="px-2 py-0.5 text-[11px] rounded-md bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                      #{anchor}
                    </span>
                  )}
                </div>
                <h2 className="text-base md:text-lg font-bold text-slate-900 dark:text-white leading-snug">
                  {guide.title}
                </h2>
              </>
            ) : (
              <div className="flex items-center gap-2 text-slate-500 dark:text-slate-400 text-sm">
                <BookOpen className="w-4 h-4" />
                <span>配套知识点讲义</span>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
            aria-label="关闭讲义抽屉"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Action Strip */}
        {guide && (
          <div className="px-4 md:px-6 py-2.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-2 bg-white dark:bg-[#0d1424] shrink-0">
            <button
              type="button"
              disabled={saving}
              onClick={() => toggleProgress('read_done')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-all cursor-pointer ${
                guide.progress.read_done
                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/35'
                  : 'bg-slate-100 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-emerald-500/40'
              }`}
            >
              <BookCheck className="w-3.5 h-3.5" />
              {guide.progress.read_done ? '已读 ✓' : '标记已读'}
            </button>

            <button
              type="button"
              disabled={saving}
              onClick={() => toggleProgress('recall_done')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-all cursor-pointer ${
                guide.progress.recall_done
                  ? 'bg-violet-500/15 text-violet-700 dark:text-violet-300 border-violet-500/35'
                  : 'bg-slate-100 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-violet-500/40'
              }`}
            >
              <Brain className="w-3.5 h-3.5" />
              {guide.progress.recall_done ? '复述打卡 ✓' : '复述自检'}
            </button>

            {guide.toc && guide.toc.length > 0 && (
              <button
                type="button"
                onClick={() => setShowToc((v) => !v)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-slate-100 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                <List className="w-3.5 h-3.5" />
                目录
                {showToc ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
              </button>
            )}

            <div className="ml-auto flex items-center gap-1.5">
              {onPracticeGuide && guide.related_question_count > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    onPracticeGuide(guide.id, guide.title);
                    onClose();
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-sky-500/15 text-sky-700 dark:text-sky-300 hover:bg-sky-500/25 transition-colors cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  刷关联题 ({guide.related_question_count})
                </button>
              )}
              {onOpenFullGuide && (
                <button
                  type="button"
                  onClick={() => {
                    onOpenFullGuide(guide.id);
                    onClose();
                  }}
                  className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  title="在讲义中心全屏阅读"
                >
                  <ExternalLink className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
        )}

        {/* Collapsible TOC */}
        {guide && showToc && guide.toc.length > 0 && (
          <div className="px-4 md:px-6 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 max-h-52 overflow-y-auto shrink-0">
            <div className="space-y-1">
              {guide.toc.map((item, idx) => (
                <button
                  key={`${item.slug}-${idx}`}
                  type="button"
                  onClick={() => {
                    scrollToMarkdownAnchor(contentRef.current, item.slug || item.text);
                    setShowToc(false);
                  }}
                  className={`block w-full text-left text-xs py-1 px-2 rounded-md hover:bg-emerald-500/10 hover:text-emerald-600 dark:hover:text-emerald-300 transition-colors cursor-pointer ${
                    item.level >= 3
                      ? 'pl-5 text-slate-500 dark:text-slate-400'
                      : 'font-medium text-slate-700 dark:text-slate-200'
                  }`}
                >
                  {item.text}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Main Scrollable Body */}
        <div
          ref={contentRef}
          className="flex-1 overflow-y-auto px-4 md:px-6 py-5 pb-[calc(1.5rem+env(safe-area-inset-bottom))]"
        >
          {loading && (
            <div className="py-16 flex flex-col items-center justify-center gap-3 text-slate-400">
              <Loader2 className="w-6 h-6 animate-spin text-emerald-500" />
              <span className="text-sm">正在加载讲义内容...</span>
            </div>
          )}

          {error && (
            <div className="p-4 rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-300 text-sm">
              {error}
            </div>
          )}

          {!loading && !error && guide && (
            <div className="space-y-6">
              {guide.summary && (
                <div className="p-3.5 rounded-xl bg-slate-100/80 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700/60 text-sm text-slate-600 dark:text-slate-300">
                  {guide.summary}
                </div>
              )}

              <MathMarkdown content={guide.content} />

              {/* Inline Recall Prompts */}
              {guide.recall_prompts && guide.recall_prompts.length > 0 && (
                <div className="mt-6 rounded-2xl border border-violet-500/25 bg-violet-500/[0.06] dark:bg-violet-500/[0.08] overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setShowRecall((v) => !v)}
                    className="w-full px-4 py-3 flex items-center justify-between text-left cursor-pointer"
                  >
                    <div className="flex items-center gap-2">
                      <Brain className="w-4 h-4 text-violet-500 dark:text-violet-400" />
                      <span className="text-sm font-semibold text-slate-900 dark:text-white">
                        合上复述自检（{guide.recall_prompts.length} 问）
                      </span>
                    </div>
                    {showRecall ? (
                      <ChevronUp className="w-4 h-4 text-slate-400" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-slate-400" />
                    )}
                  </button>
                  {showRecall && (
                    <div className="px-4 pb-4 space-y-2.5 border-t border-violet-500/15 pt-3">
                      {guide.recall_prompts.map((rp, i) => (
                        <div
                          key={i}
                          className="p-3 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-700/60"
                        >
                          <span className="inline-block text-[11px] font-bold uppercase tracking-wide px-2 py-0.5 rounded bg-violet-500/15 text-violet-700 dark:text-violet-300 mb-1.5">
                            {rp.label}
                          </span>
                          <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
                            {rp.prompt}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
