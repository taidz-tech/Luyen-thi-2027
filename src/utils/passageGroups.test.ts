import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPassageGroups,
  getActivePassageForIndex,
  normalizeAndPropagatePassages,
} from './passageGroups';
import { Question } from '../types';

function makeMcq(id: string, extra: Partial<Question> = {}): Question {
  return {
    id,
    type: 'multiple_choice',
    prompt: `Prompt ${id}`,
    options: ['A. 1', 'B. 2', 'C. 3', 'D. 4'],
    correctOptionIndex: 0,
    points: 0.25,
    explanation: 'Expl',
    ...extra,
  } as Question;
}

test('buildPassageGroups keeps Q1-Q3 in group 1, Q4 standalone, Q5-Q6 in group 2', () => {
  const questions: Question[] = [
    makeMcq('q1', { passageId: 'p1', passageContent: 'Passage One Text', passageInstruction: 'Read 1-3' }),
    makeMcq('q2', { passageId: 'p1', passageContent: 'Passage One Text', passageInstruction: 'Read 1-3' }),
    makeMcq('q3', { passageId: 'p1', passageContent: 'Passage One Text', passageInstruction: 'Read 1-3' }),
    makeMcq('q4'),
    makeMcq('q5', { passageId: 'p2', passageContent: 'Passage Two Text', passageInstruction: 'Read 5-6' }),
    makeMcq('q6', { passageId: 'p2', passageContent: 'Passage Two Text', passageInstruction: 'Read 5-6' }),
  ];

  const groups = buildPassageGroups(questions);
  assert.equal(groups.length, 2);
  assert.deepEqual(groups[0].questionIndices, [0, 1, 2]);
  assert.equal(groups[0].rangeLabel, 'Câu 1 – Câu 3');
  assert.deepEqual(groups[1].questionIndices, [4, 5]);
  assert.equal(groups[1].rangeLabel, 'Câu 5 – Câu 6');

  const activeQ2 = getActivePassageForIndex(questions, 1);
  assert.ok(activeQ2);
  assert.equal(activeQ2.group.groupId, 'p1');
  assert.equal(activeQ2.positionInGroup, 2);
  assert.equal(activeQ2.totalInGroup, 3);
  assert.equal(activeQ2.isLastInGroup, false);

  const activeQ3 = getActivePassageForIndex(questions, 2);
  assert.ok(activeQ3);
  assert.equal(activeQ3.isLastInGroup, true);
  assert.equal(activeQ3.nextIndexAfterGroup, 3);

  assert.equal(getActivePassageForIndex(questions, 3), null);
});

test('normalizeAndPropagatePassages propagates range from instruction to following questions', () => {
  const raw = [
    {
      id: 'q1',
      prompt: 'Question 1',
      passageInstruction: 'Read the following passage and answer questions from 1 to 3.',
      passageContent: 'Shared English passage body.',
    },
    { id: 'q2', prompt: 'Question 2' },
    { id: 'q3', prompt: 'Question 3' },
    { id: 'q4', prompt: 'Standalone Question 4' },
  ];

  const normalized = normalizeAndPropagatePassages(raw);
  assert.equal(normalized[0].passageContent, 'Shared English passage body.');
  assert.equal(normalized[1].passageContent, 'Shared English passage body.');
  assert.equal(normalized[2].passageContent, 'Shared English passage body.');
  assert.equal(normalized[1].passageId, normalized[0].passageId);
  assert.equal(normalized[2].passageId, normalized[0].passageId);
  assert.equal(normalized[3].passageContent, undefined);
});
