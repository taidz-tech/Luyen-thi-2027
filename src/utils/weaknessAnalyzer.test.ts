import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeStudentWeaknesses, mapDifficultyToCognitiveLevel } from './weaknessAnalyzer';
import type { Exam, ExamAttempt } from '../types';

test('mapDifficultyToCognitiveLevel maps all 4 levels', () => {
  assert.equal(mapDifficultyToCognitiveLevel('easy'), 'nhan_biet');
  assert.equal(mapDifficultyToCognitiveLevel('medium'), 'thong_hieu');
  assert.equal(mapDifficultyToCognitiveLevel('hard'), 'van_dung');
  assert.equal(mapDifficultyToCognitiveLevel('very_hard'), 'van_dung_cao');
  assert.equal(mapDifficultyToCognitiveLevel(undefined), 'thong_hieu');
});

test('analyzeStudentWeaknesses returns empty honest state when no attempts exist', () => {
  const res = analyzeStudentWeaknesses([], [], 'u1');
  assert.equal(res.hasRealData, false);
  assert.equal(res.totalQuestionsAttempted, 0);
  assert.equal(res.topics.length, 0);
  assert.equal(res.topUrgentTopics.length, 0);
});

test('analyzeStudentWeaknesses aggregates real topic, 4-level cognitive stats, and avg seconds', () => {
  const exam: Exam = {
    id: 'ex-math',
    title: 'Đề Toán',
    category: 'thptqg',
    subject: 'Toán Học',
    examType: 'practice',
    timeMinutes: 90,
    totalPoints: 10,
    description: '',
    createdBy: 'admin',
    createdAt: 1,
    questions: [
      {
        id: 'q1',
        type: 'multiple_choice',
        section: 'Hàm số',
        difficulty: 'easy',
        prompt: 'A',
        options: ['1', '2'],
        correctOptionIndex: 0,
        points: 1,
        explanation: '',
      },
      {
        id: 'q2',
        type: 'multiple_choice',
        section: 'Hình học Oxyz',
        difficulty: 'very_hard',
        prompt: 'B',
        options: ['1', '2'],
        correctOptionIndex: 1,
        points: 1,
        explanation: '',
      },
      {
        id: 'q3',
        type: 'multiple_choice',
        section: 'Hình học Oxyz',
        difficulty: 'hard',
        prompt: 'C',
        options: ['1', '2'],
        correctOptionIndex: 1,
        points: 1,
        explanation: '',
      },
    ],
  };

  const attempt: ExamAttempt = {
    id: 'att-1',
    examId: 'ex-math',
    examTitle: 'Đề Toán',
    examType: 'practice',
    category: 'thptqg',
    subject: 'Toán Học',
    userId: 'u1',
    userName: 'An',
    userEmail: 'an@example.com',
    userSchool: 'THPT A',
    score: 3.33,
    maxScore: 10,
    rawScore: 1,
    maxPossibleScore: 3,
    timeSpentSeconds: 180,
    submittedAt: 1000,
    answers: {},
    questionTimings: { q1: 20, q2: 100, q3: 60 },
    breakdown: [
      { questionId: 'q1', type: 'multiple_choice', scoreAwarded: 1, maxScore: 1, isFullyCorrect: true, explanation: '', userAnswer: 0 },
      { questionId: 'q2', type: 'multiple_choice', scoreAwarded: 0, maxScore: 1, isFullyCorrect: false, explanation: '', userAnswer: 0 },
      { questionId: 'q3', type: 'multiple_choice', scoreAwarded: 0, maxScore: 1, isFullyCorrect: false, explanation: '', userAnswer: 0 },
    ],
  };

  const res = analyzeStudentWeaknesses([attempt], [exam], 'u1');
  assert.equal(res.hasRealData, true);
  assert.equal(res.totalQuestionsAttempted, 3);
  assert.equal(res.totalCorrect, 1);
  assert.equal(res.overallAccuracy, 33);
  assert.equal(res.overallAvgTimeSeconds, 60);

  const nb = res.cognitiveStats.find((c) => c.level === 'nhan_biet')!;
  const vdc = res.cognitiveStats.find((c) => c.level === 'van_dung_cao')!;
  assert.equal(nb.accuracyPercent, 100);
  assert.equal(nb.avgTimeSeconds, 20);
  assert.equal(vdc.accuracyPercent, 0);
  assert.equal(vdc.avgTimeSeconds, 100);

  assert.equal(res.topUrgentTopics.length, 1);
  assert.equal(res.topUrgentTopics[0].name, 'Hình học Oxyz');
  assert.equal(res.topUrgentTopics[0].masteryPercent, 0);
});
