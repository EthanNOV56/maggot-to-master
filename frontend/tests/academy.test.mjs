import assert from 'node:assert/strict';
import { test } from 'node:test';
import { coursePlan, lessonProgress } from '../src/utils/academy.ts';

const day = 86400000;
const bp = { id: 'academy_01_01', course_unit: '01' };
const pass = (n, score = 100) => ({
  blueprint_id: bp.id, submitted_at: new Date(n*day).toISOString(),
  status: 'submitted', max_score: 100, total_score: score,
});

test('only full marks spaced two then seven days apart count', () => {
  const history = [pass(2), pass(0), pass(1), pass(8)];
  const early = lessonProgress(bp, history, 8*day);
  assert.equal(early.passes, 2);
  assert.equal(early.review, false);
  assert.equal(lessonProgress(bp, history, 9*day).review, true);
  assert.equal(lessonProgress(bp, [...history, pass(9)], 19*day).passes, 3);
  assert.equal(lessonProgress(bp, [...history, pass(9), pass(10, 90)], 19*day).passes, 0);
});

test('resume unfinished work before due reviews and new lessons', () => {
  const other = { ...bp, id: 'academy_01_02' };
  const bps = [other, { id: 'numpy_basics' }, bp];
  const plan = history => coursePlan(bps, history, 3*day);
  assert.equal(plan([]).lessons.length, 2);
  assert.equal(plan([pass(2)]).next.bp.id, other.id);
  assert.equal(plan([pass(1)]).next.bp.id, bp.id);
  assert.equal(plan([pass(1), { status: 'in_progress', blueprint_id: other.id }]).next.bp.id, other.id);
});
