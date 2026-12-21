import { useState } from 'react';
import { ArrowRight, BookOpen, CirclePlay, Shuffle } from 'lucide-react';
import type { DrillFilterParams, OverviewResponse } from '../types';

interface Props {
  overview: OverviewResponse | null;
  loading: boolean;
  onStartDrill: (filters: DrillFilterParams) => void;
  onOpenGuidesModule: (id: string) => void;
  onOpenWrongBook: () => void;
  onOpenShuffleModal: (presetId: string) => void;
  onResumeExam: (id: string) => void;
}

export function DashboardView({
  overview, loading, onStartDrill, onOpenGuidesModule, onOpenWrongBook,
  onOpenShuffleModal, onResumeExam,
}: Props) {
  const [trackId, setTrackId] = useState('');
  if (!overview) {
    return <p role="status" className="p-6">{loading ? '正在加载练习…' : '无法连接练习服务，请检查后端并刷新页面。'}</p>;
  }
  const { stats, active_sessions, modules } = overview;
  const selectedTrack = overview.tracks.find(track => track.id === trackId);
  const visibleModules = selectedTrack
    ? modules.filter(mod => mod.tracks.includes(selectedTrack.id))
    : modules;
  const pending = stats.total_questions - stats.practiced_count;
  return (
    <div className="space-y-7 max-w-5xl mx-auto">
      <header className="rounded-3xl bg-slate-900 text-white ring-1 ring-slate-800 p-6 md:p-9">
        <div className="text-xs tracking-widest text-emerald-300 font-semibold">学习总览</div>
        <h1 className="mt-3 mb-2 text-3xl font-bold tabular-nums">
          已练习 {stats.practiced_count} / {stats.total_questions} 题
        </h1>
        <p className="text-slate-300 text-sm">
          {pending ? '还有 ' + pending + ' 道题未练习' : '已完成全部练习'} · 已掌握 {stats.mastered_count} 题 · 已交卷 {stats.exams_completed} 次
        </p>
        <div className="mt-6 flex gap-3 flex-wrap text-sm font-semibold">
          <button onClick={() => onStartDrill({ weak_sort: true })}
            disabled={!stats.total_questions}
            className="flex items-center gap-2 bg-emerald-400 hover:bg-emerald-300 text-slate-950 rounded-xl px-4 py-3 disabled:opacity-50">
            <CirclePlay size={17} />{stats.practiced_count ? '薄弱优先练习' : '开始练习'}
          </button>
          <button onClick={() => onOpenShuffleModal('mixed')}
            className="flex items-center gap-2 rounded-xl bg-slate-700 hover:bg-slate-600 px-4 py-3">
            <Shuffle size={16} />随机组卷
          </button>
          <button onClick={onOpenWrongBook} className="rounded-xl px-3 hover:bg-slate-800">
            错题回顾 ({stats.wrong_book_count})
          </button>
        </div>
      </header>

      {active_sessions.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-lg font-bold">继续作答</h2>
          {active_sessions.map(session => (
            <button key={session.id} onClick={() => onResumeExam(session.id)}
              className="flex justify-between items-center w-full gap-3 text-left rounded-xl border border-amber-500/30 bg-amber-500/10 p-4">
              <span className="font-medium">{session.title}</span>
              <span className="flex gap-2 items-center text-sm tabular-nums">
                {session.answered_count} / {session.total_questions} <ArrowRight size={16} />
              </span>
            </button>
          ))}
        </section>
      )}

      <section>
        <h2 className="mb-3 text-lg font-bold">按模块练习</h2>
        <div className="flex flex-wrap gap-2 mb-4" role="group" aria-label="筛选练习方向">
          {[{ id: '', name: '全部' }, ...overview.tracks].map(track => {
            const active = (selectedTrack?.id ?? '') === track.id;
            return (
              <button key={track.id} type="button" aria-pressed={active}
                onClick={() => setTrackId(track.id)}
                className={'text-sm rounded-lg px-3 py-2 ' + (active
                  ? 'bg-emerald-700 text-white'
                  : 'bg-slate-200 dark:bg-slate-800 hover:underline')}>
                {track.name}
              </button>
            );
          })}
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          {visibleModules.map(mod => (
            <article key={mod.id} className="flex flex-col rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-5">
              <div className="flex justify-between gap-4 items-baseline">
                <h3 className="font-bold text-lg">{mod.name}</h3>
                <span className="text-sm tabular-nums shrink-0">已掌握 {mod.mastered_count} / {mod.total_questions}</span>
              </div>
              <p className="mt-2 flex-1 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">{mod.description}</p>
              <div className="my-5 h-1.5 rounded-full overflow-hidden bg-slate-100 dark:bg-slate-700">
                <div className="h-full bg-emerald-500" style={{ width: (100 * mod.mastered_count / (mod.total_questions || 1)) + '%' }} />
              </div>
              <div className="flex justify-between gap-3 text-sm font-semibold">
                {mod.guide_count > 0 ? (
                  <button onClick={() => onOpenGuidesModule(mod.id)}
                    className="flex gap-2 items-center py-2 text-slate-600 dark:text-slate-300">
                    <BookOpen size={16} />讲义 ({mod.guide_count})
                  </button>
                ) : (
                  <span className="py-2 font-normal text-slate-500 dark:text-slate-400">
                    已练习 {mod.practiced_count} 题
                  </span>
                )}
                <button onClick={() => onStartDrill({ module: mod.id })} disabled={!mod.total_questions}
                  className="flex gap-2 items-center py-2 text-emerald-700 dark:text-emerald-300 disabled:opacity-50">
                  练习 {mod.short_name} <ArrowRight size={16} />
                </button>
              </div>
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}
