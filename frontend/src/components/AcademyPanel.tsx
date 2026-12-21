import { useState } from 'react';
import { BookOpen, CheckCircle2 } from 'lucide-react';
import type { ExamBlueprintSummary, ExamSessionSummary } from '../types';
import { coursePlan } from '../utils/academy';

interface Props {
  blueprints: ExamBlueprintSummary[];
  sessions: ExamSessionSummary[];
  busy: boolean;
  onStart: (id: string, shuffle: boolean) => void;
  onOpen: (id: string) => void;
  onRead: (id: string, anchor?: string | null) => void;
}

export function AcademyPanel({ blueprints, sessions, busy, onStart, onOpen, onRead }: Props) {
  const [unit, setUnit] = useState('');
  const { lessons, next } = coursePlan(blueprints, sessions, Date.now());
  if (!lessons.length) return null;
  const groups = [...new Map(lessons.map(l => [l.bp.course_unit!, l.bp.course_unit])).entries()];
  const selected = unit || next?.bp.course_unit || groups[0][0];
  const done = lessons.filter(l => l.passes).length;
  const open = (l: typeof lessons[number]) => l.active ? onOpen(l.active.id) : onStart(l.bp.id, true);
  return (
    <section className="rounded-2xl border border-teal-500/30 bg-white dark:bg-[#111827] p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap gap-3 items-center justify-between">
        <h2 className="font-bold text-lg">课程与复习</h2>
        <span className="text-xs tabular-nums">通过 {done} / {lessons.length} · 已复测两次 {lessons.filter(l => l.passes >= 3).length}</span>
      </div>
      <div className="flex gap-1" aria-hidden="true">
        {lessons.map(l => <span key={l.bp.id} className={'h-1.5 rounded flex-1 ' + (l.review ? 'bg-amber-400' : l.passes ? 'bg-teal-500' : 'bg-slate-200 dark:bg-slate-700')} />)}
      </div>
      {next && <button type="button" disabled={busy} onClick={() => open(next)}
        className="rounded-xl text-left text-sm font-semibold bg-teal-700 text-white w-full p-3 disabled:opacity-50">
        {next.label} · {next.bp.course_unit} / {next.bp.title} →
      </button>}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2">
        {groups.map(([id, name]) => (
          <button key={id} type="button" aria-pressed={selected === id} onClick={() => setUnit(id)}
            className={'rounded-lg text-sm py-2 px-1 font-medium ' + (selected === id
              ? 'bg-teal-100 dark:bg-teal-950 text-teal-900 dark:text-teal-200 ring-1 ring-teal-500'
              : 'bg-slate-100 dark:bg-slate-800')}>
            {name}
          </button>
        ))}
      </div>
      <div className="divide-y divide-slate-200 dark:divide-slate-800">
        {lessons.filter(l => l.bp.course_unit === selected).map(l => {
          const { bp, active, last, passes } = l;
          const [guide, anchor] = (bp.guide_ref || '').split('#');
          return <div key={bp.id} className="py-3 flex flex-wrap gap-3 justify-between items-center">
            <div className="flex-1 min-w-[200px]">
              <h3 className="text-sm font-semibold">{passes > 0 && <CheckCircle2 className="inline w-4 h-4 mr-1 text-teal-500" />}{bp.title}</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">{bp.duration_minutes} 分钟 · {bp.description}</p>
            </div>
            <div className="flex items-center gap-3 text-xs flex-wrap">
              {last && <button disabled={busy} onClick={() => onOpen(last.id)} className="underline underline-offset-4">复盘 {last.total_score} 分</button>}
              {guide && <button onClick={() => onRead(guide, anchor)} className="text-teal-700 dark:text-teal-300 py-2"><BookOpen className="inline w-4 h-4 mr-1" />讲义</button>}
              <button type="button" disabled={busy} onClick={() => open(l)}
                className="px-3 py-2 rounded-lg font-semibold bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900">
                {active ? '继续作答' : l.label}
              </button>
            </div>
          </div>;
        })}
      </div>
      <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
        每单元四节课和一次编程验收。单选、多选自动判分，简答先写再按要点自评，编程须提交全部用例。满分通过，隔 2 天、再隔 7 天闭卷复测。未满分重新练习，当天重复满分不累加。
      </p>
    </section>
  );
}
