import type { ExamBlueprintSummary, ExamSessionSummary } from '../types';

const DAY = 86_400_000;

// Spaced recall uses existing submissions, so deleting a session also removes
// its evidence. Extra passes on the same day never accelerate the schedule.
export function lessonProgress(bp: ExamBlueprintSummary, history: ExamSessionSummary[], now: number) {
  const runs = history.filter(s => s.blueprint_id === bp.id);
  const active = runs.find(s => s.status === 'in_progress');
  const completed = runs.filter(s => s.status === 'submitted' && s.submitted_at)
    .sort((a, b) => Date.parse(a.submitted_at!) - Date.parse(b.submitted_at!));
  let passes = 0;
  let due = 0;
  for (const run of completed) {
    const time = Date.parse(run.submitted_at!);
    if (!run.max_score || run.total_score !== run.max_score) {
      passes = due = 0;
    } else if (time >= due) {
      passes++;
      due = passes >= 3 ? Infinity : time + (passes === 1 ? 2 : 7) * DAY;
    }
  }
  const last = completed.at(-1);
  const review = passes > 0 && due <= now;
  const label = active ? '继续' : review ? '到期复测' : passes >= 3 ? '已复测两次'
    : passes > 0 ? new Date(due).toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' }) + ' 复测'
    : last ? '重练' : '开始';
  return { bp, active, last, passes, due, review, label };
}

export function coursePlan(blueprints: ExamBlueprintSummary[], history: ExamSessionSummary[], now: number) {
  const lessons = blueprints.filter(bp => bp.course_unit)
    .sort((a, b) => a.id.localeCompare(b.id))
    .map(bp => lessonProgress(bp, history, now));
  const next = lessons.find(l => l.active)
    ?? lessons.filter(l => l.review).sort((a, b) => a.due - b.due)[0]
    ?? lessons.find(l => !l.passes);
  return { lessons, next };
}
