import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DAY_MS,
  computeNextSrsState,
  getActiveErrorItems,
  getDueReviewItems,
  formatSrsIntervalLabel,
} from './srsScheduler';
import type { ErrorNotebookItem } from '../types';

const makeItem = (overrides: Partial<ErrorNotebookItem> = {}): ErrorNotebookItem => ({
  id: 'err-1',
  userId: 'u1',
  examId: 'ex1',
  examTitle: 'Đề Toán 2027',
  subject: 'Toán Học',
  question: {
    id: 'q1',
    type: 'multiple_choice',
    prompt: '1 + 1 = ?',
    options: ['1', '2', '3', '4'],
    correctOptionIndex: 1,
    points: 0.25,
    explanation: '1 + 1 = 2',
  },
  userAnswer: 0,
  correctAnswerText: 'B. 2',
  addedAt: 1000,
  ...overrides,
});

test('computeNextSrsState resets interval on forgot', () => {
  const now = 1_700_000_000_000;
  const res = computeNextSrsState({ interval: 6, easeFactor: 2.5, repetitions: 3 }, 'forgot', now, false);
  assert.equal(res.interval, 1);
  assert.equal(res.repetitions, 0);
  assert.equal(res.easeFactor, 2.3);
  assert.equal(res.mastered, false);
  assert.equal(res.nextReviewDate, now + DAY_MS);
});

test('computeNextSrsState progresses intervals on good/hard', () => {
  const now = 1_700_000_000_000;
  const r1 = computeNextSrsState({}, 'good', now, false);
  assert.equal(r1.interval, 1);
  assert.equal(r1.repetitions, 1);
  assert.equal(r1.mastered, false);

  const r2 = computeNextSrsState(r1, 'good', now, false);
  assert.equal(r2.interval, 3);
  assert.equal(r2.repetitions, 2);

  const r3 = computeNextSrsState(r2, 'hard', now, false);
  assert.equal(r3.interval, 4);
  assert.equal(r3.easeFactor, 2.35);
});

test('computeNextSrsState marks mastered permanently when answered correctly or rated easy', () => {
  const now = 1_700_000_000_000;
  const resCorrect = computeNextSrsState({}, 'good', now, true);
  assert.equal(resCorrect.mastered, true);
  assert.equal(resCorrect.resolved, true);
  assert.equal(resCorrect.masteredAt, now);

  const resEasy = computeNextSrsState({}, 'easy', now, false);
  assert.equal(resEasy.mastered, true);
  assert.equal(resEasy.interval, 4);
});

test('getActiveErrorItems and getDueReviewItems permanently skip mastered/resolved items', () => {
  const now = 1_700_000_000_000;
  const items = [
    makeItem({ id: 'a', mastered: true, nextReviewDate: now - 5000 }),
    makeItem({ id: 'b', resolved: true, nextReviewDate: now - 5000 }),
    makeItem({ id: 'c', nextReviewDate: now - 1000 }),
    makeItem({ id: 'd', nextReviewDate: now + 2 * DAY_MS }),
    makeItem({ id: 'e' }), // unscheduled -> due now
  ];
  assert.deepEqual(
    getActiveErrorItems(items).map((i) => i.id),
    ['c', 'd', 'e']
  );
  assert.deepEqual(
    getDueReviewItems(items, now).map((i) => i.id),
    ['e', 'c']
  );
});

test('formatSrsIntervalLabel outputs clear Vietnamese labels', () => {
  const now = 1_700_000_000_000;
  assert.equal(formatSrsIntervalLabel(makeItem({ mastered: true }), now), 'Đã thành thạo');
  assert.equal(formatSrsIntervalLabel(makeItem({ nextReviewDate: now - 100 }), now), 'Cần ôn hôm nay');
  assert.equal(formatSrsIntervalLabel(makeItem({ nextReviewDate: now + 3 * DAY_MS }), now), 'Ôn lại sau 3 ngày');
});
