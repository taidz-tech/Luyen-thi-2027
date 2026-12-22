import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildUnifiedAttendanceRows,
  computeAttendanceStreak,
  toVietnamDateString,
} from './attendanceUtils.ts';
import type { ExamAttempt, User } from '../types/index.ts';

test('toVietnamDateString uses UTC+7 Vietnam date boundary accurately', () => {
  // 2026-12-21T18:30:00Z is 2026-12-22 01:30:00 in Vietnam (UTC+7)
  const ts = Date.parse('2026-12-21T18:30:00.000Z');
  assert.equal(toVietnamDateString(ts), '2026-12-22');
});

test('buildUnifiedAttendanceRows marks students who submitted cloud attempts as completed even without local attendance record', () => {
  const users: User[] = [
    { id: 'stu1', name: 'Nguyễn Minh An', email: 'an@gmail.com', school: 'THPT A', role: 'user', createdAt: 1 },
    { id: 'stu2', name: 'Trần Bảo Chi', email: 'chi@gmail.com', school: 'THPT B', role: 'user', createdAt: 1 },
    { id: 'stu3', name: 'Lê Hoàng Dũng', email: 'dung@gmail.com', school: 'THPT C', role: 'user', createdAt: 1 },
    { id: 'adm1', name: 'Admin', email: 'admin@gmail.com', school: 'Ban Khảo Thí', role: 'admin', createdAt: 1 },
  ];

  const todayTs = Date.parse('2026-12-22T02:15:00.000Z'); // 09:15 VN
  const attempts: ExamAttempt[] = [
    {
      id: 'att1',
      examId: 'ex1',
      examTitle: 'Đề Toán THPTQG 2027',
      examType: 'practice',
      category: 'thptqg',
      subject: 'Toán Học',
      userId: 'stu1',
      userName: 'Nguyễn Minh An',
      userEmail: 'an@gmail.com',
      userSchool: 'THPT A',
      score: 8.5,
      maxScore: 10,
      rawScore: 8.5,
      maxPossibleScore: 10,
      timeSpentSeconds: 900,
      submittedAt: todayTs,
      answers: {},
      breakdown: [],
    },
    // Student not yet in users list (came from cloud attempt on another device)
    {
      id: 'att2',
      examId: 'ex2',
      examTitle: 'Đề Ngữ Văn 2027',
      examType: 'practice',
      category: 'thptqg',
      subject: 'Ngữ Văn',
      userId: 'stu_cloud_99',
      userName: 'Phạm Gia Huy',
      userEmail: 'huy@gmail.com',
      userSchool: 'THPT D',
      score: 7.75,
      maxScore: 10,
      rawScore: 7.75,
      maxPossibleScore: 10,
      timeSpentSeconds: 1200,
      submittedAt: todayTs + 5000,
      answers: {},
      breakdown: [],
    },
  ];

  const rows = buildUnifiedAttendanceRows({
    users,
    attempts,
    attendanceRecords: [
      {
        id: 'stu2_2026-12-22',
        date: '2026-12-22',
        userId: 'stu2',
        userName: 'Trần Bảo Chi',
        userEmail: 'chi@gmail.com',
        attended: true,
        examsCompletedCount: 0,
        lastActiveAt: todayTs,
      },
    ],
    dateStr: '2026-12-22',
  });

  // Excludes admin; includes stu1, stu_cloud_99 (completed), stu2 (active), stu3 (absent)
  assert.equal(rows.length, 4);
  const byId = new Map(rows.map((r) => [r.user.id, r]));

  assert.equal(byId.get('stu1')?.status, 'completed');
  assert.equal(byId.get('stu1')?.attended, true);
  assert.equal(byId.get('stu1')?.examsCompletedCount, 1);
  assert.deepEqual(byId.get('stu1')?.examTitles, ['Đề Toán THPTQG 2027']);

  assert.equal(byId.get('stu_cloud_99')?.status, 'completed');
  assert.equal(byId.get('stu_cloud_99')?.attended, true);

  assert.equal(byId.get('stu2')?.status, 'active');
  assert.equal(byId.get('stu2')?.attended, true);

  assert.equal(byId.get('stu3')?.status, 'absent');
  assert.equal(byId.get('stu3')?.attended, false);
});

test('computeAttendanceStreak counts consecutive days accurately including yesterday grace', () => {
  assert.equal(
    computeAttendanceStreak(['2026-12-20', '2026-12-21', '2026-12-22'], '2026-12-22'),
    3
  );
  assert.equal(
    computeAttendanceStreak(['2026-12-20', '2026-12-21'], '2026-12-22'),
    2
  );
  assert.equal(
    computeAttendanceStreak(['2026-12-18', '2026-12-19'], '2026-12-22'),
    0
  );
});
