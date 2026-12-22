import type { DailyAttendanceRecord, ExamAttempt, User } from '../types';

export type AttendanceStatus = 'completed' | 'active' | 'absent';

export interface UnifiedAttendanceRow {
  user: User;
  record: DailyAttendanceRecord | null;
  status: AttendanceStatus;
  attended: boolean; // true if completed >= 1 exam OR actively logged in / studied today
  examsCompletedCount: number;
  examTitles: string[];
  lastActiveAt: number | null;
}

/**
 * Converts a Unix timestamp (ms) into Vietnam Time (UTC+7) YYYY-MM-DD date string.
 * Ensures attendance records and exam attempts always match on the exact same calendar day.
 */
export function toVietnamDateString(timestampMs: number = Date.now()): string {
  const safeMs = Number.isFinite(timestampMs) && timestampMs > 0 ? timestampMs : Date.now();
  const vnDate = new Date(safeMs + 7 * 3600000);
  const y = vnDate.getUTCFullYear();
  const m = String(vnDate.getUTCMonth() + 1).padStart(2, '0');
  const d = String(vnDate.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function normalizeEmail(email?: string): string {
  return String(email || '').trim().toLowerCase();
}

function normalizeName(name?: string): string {
  return String(name || '').trim().toLowerCase();
}

/**
 * Merges real registered users, daily presence/attendance records, AND ALL exam attempts
 * (both local & cloud-synced) to produce accurate attendance with zero false "absent" flags.
 */
export function buildUnifiedAttendanceRows(params: {
  users: User[];
  attempts: ExamAttempt[];
  attendanceRecords: DailyAttendanceRecord[];
  dateStr: string;
}): UnifiedAttendanceRow[] {
  const { users, attempts, attendanceRecords, dateStr } = params;

  // Build deduplicated student map keyed by canonical user.id (also indexing email for cross-device reconciliation)
  const studentMap = new Map<string, User>();
  const emailToUserId = new Map<string, string>();
  const nameToUserId = new Map<string, string>();
  const adminIds = new Set<string>();
  const adminEmails = new Set<string>();

  for (const u of users) {
    if (!u || !u.id) continue;
    if (u.role === 'admin') {
      adminIds.add(u.id);
      const em = normalizeEmail(u.email);
      if (em) adminEmails.add(em);
      continue;
    }
    studentMap.set(u.id, u);
    const em = normalizeEmail(u.email);
    if (em) emailToUserId.set(em, u.id);
    const nm = normalizeName(u.name);
    if (nm && !nameToUserId.has(nm)) nameToUserId.set(nm, u.id);
  }

  const resolveCanonicalUserId = (
    rawId: string,
    rawEmail?: string,
    rawName?: string,
    rawSchool?: string
  ): string | null => {
    const cleanEmail = normalizeEmail(rawEmail);
    if (adminIds.has(rawId) || (cleanEmail && adminEmails.has(cleanEmail))) {
      return null; // exclude admin accounts from student attendance roster
    }
    if (studentMap.has(rawId)) return rawId;
    if (cleanEmail && emailToUserId.has(cleanEmail)) return emailToUserId.get(cleanEmail)!;
    const cleanName = normalizeName(rawName);
    if (!cleanEmail && cleanName && nameToUserId.has(cleanName)) {
      return nameToUserId.get(cleanName)!;
    }
    // Synthesize student entry if they submitted/checked in from another device and haven't synced into users cache yet
    const syntheticId = rawId || (cleanEmail ? `email_${cleanEmail.replace(/[^a-z0-9]/g, '_')}` : `name_${Date.now()}`);
    if (!studentMap.has(syntheticId)) {
      studentMap.set(syntheticId, {
        id: syntheticId,
        name: rawName?.trim() || 'Thí Sinh',
        email: cleanEmail,
        school: rawSchool?.trim() || 'Thí Sinh Ôn Thi 2027',
        role: 'user',
        createdAt: Date.now(),
      });
      if (cleanEmail) emailToUserId.set(cleanEmail, syntheticId);
      if (cleanName && !nameToUserId.has(cleanName)) nameToUserId.set(cleanName, syntheticId);
    }
    return syntheticId;
  };

  // Accumulate activity per canonical userId for target dateStr
  interface AggBucket {
    examsCompletedCount: number;
    examTitles: Set<string>;
    attemptIdsSeen: Set<string>;
    totalScoreAccumulated: number;
    totalTimeSpentSeconds: number;
    lastActiveAt: number;
    hasPresence: boolean;
    storedRecord?: DailyAttendanceRecord;
  }

  const buckets = new Map<string, AggBucket>();
  const ensureBucket = (uid: string): AggBucket => {
    let b = buckets.get(uid);
    if (!b) {
      b = {
        examsCompletedCount: 0,
        examTitles: new Set<string>(),
        attemptIdsSeen: new Set<string>(),
        totalScoreAccumulated: 0,
        totalTimeSpentSeconds: 0,
        lastActiveAt: 0,
        hasPresence: false,
      };
      buckets.set(uid, b);
    }
    return b;
  };

  // 1. Merge explicit attendance/presence records for target dateStr
  for (const rec of attendanceRecords) {
    if (!rec) continue;
    const recDate = rec.date || rec.dateStr || '';
    if (recDate !== dateStr) continue;
    const uid = resolveCanonicalUserId(rec.userId, rec.userEmail, rec.userName, rec.userSchool);
    if (!uid) continue;
    const b = ensureBucket(uid);
    b.storedRecord = rec;
    b.hasPresence = b.hasPresence || Boolean(rec.attended) || (rec.lastActiveAt || rec.lastActiveTimestamp || 0) > 0;
    const ts = Number(rec.lastActiveAt || rec.lastActiveTimestamp || 0);
    if (ts > b.lastActiveAt) b.lastActiveAt = ts;
    for (const title of rec.examTitles || []) {
      if (title && title.trim()) b.examTitles.add(title.trim());
    }
    if (typeof rec.examsCompletedCount === 'number' && rec.examsCompletedCount > b.examsCompletedCount) {
      b.examsCompletedCount = rec.examsCompletedCount;
    }
    b.totalScoreAccumulated = Math.max(b.totalScoreAccumulated, Number(rec.totalScoreAccumulated || 0));
    b.totalTimeSpentSeconds = Math.max(b.totalTimeSpentSeconds, Number(rec.totalTimeSpentSeconds || 0));
  }

  // 2. Merge ALL real exam attempts (local + Firestore cloud) matching dateStr in Vietnam Time!
  const attemptCountsByUser = new Map<string, number>();
  const attemptScoreByUser = new Map<string, number>();
  const attemptTimeByUser = new Map<string, number>();

  for (const att of attempts) {
    if (!att || !att.submittedAt) continue;
    const attDate = toVietnamDateString(att.submittedAt);
    if (attDate !== dateStr) continue;
    const uid = resolveCanonicalUserId(att.userId, att.userEmail, att.userName, att.userSchool);
    if (!uid) continue;
    const b = ensureBucket(uid);
    if (att.id && b.attemptIdsSeen.has(att.id)) continue;
    if (att.id) b.attemptIdsSeen.add(att.id);

    attemptCountsByUser.set(uid, (attemptCountsByUser.get(uid) || 0) + 1);
    attemptScoreByUser.set(uid, (attemptScoreByUser.get(uid) || 0) + (Number(att.score) || 0));
    attemptTimeByUser.set(uid, (attemptTimeByUser.get(uid) || 0) + (Number(att.timeSpentSeconds) || 0));
    if (att.examTitle?.trim()) b.examTitles.add(att.examTitle.trim());
    if (att.submittedAt > b.lastActiveAt) b.lastActiveAt = att.submittedAt;
    b.hasPresence = true;
  }

  for (const [uid, attCount] of attemptCountsByUser.entries()) {
    const b = ensureBucket(uid);
    // Use true deduplicated attempt count if larger than stored attendance counter (fixes stale/missed local counts!)
    b.examsCompletedCount = Math.max(b.examsCompletedCount, attCount);
    b.totalScoreAccumulated = Math.max(b.totalScoreAccumulated, attemptScoreByUser.get(uid) || 0);
    b.totalTimeSpentSeconds = Math.max(b.totalTimeSpentSeconds, attemptTimeByUser.get(uid) || 0);
  }

  // 3. Build sorted attendance rows (Completed first, Active second, Absent last)
  const rows: UnifiedAttendanceRow[] = [];
  for (const [uid, user] of studentMap.entries()) {
    const b = buckets.get(uid);
    const examsCompletedCount = b?.examsCompletedCount || 0;
    const hasPresence = Boolean(b?.hasPresence);
    const status: AttendanceStatus =
      examsCompletedCount > 0 ? 'completed' : hasPresence ? 'active' : 'absent';
    const examTitles = b ? Array.from(b.examTitles) : [];
    const lastActiveAt = b && b.lastActiveAt > 0 ? b.lastActiveAt : null;

    const record: DailyAttendanceRecord | null = b
      ? {
          id: `${uid}_${dateStr}`,
          date: dateStr,
          userId: uid,
          userName: user.name,
          userEmail: user.email,
          userSchool: user.school,
          attended: status !== 'absent',
          examsCompletedCount,
          examTitles,
          totalScoreAccumulated: b.totalScoreAccumulated,
          totalTimeSpentSeconds: b.totalTimeSpentSeconds,
          lastActiveAt: lastActiveAt || undefined,
        }
      : null;

    rows.push({
      user,
      record,
      status,
      attended: status !== 'absent',
      examsCompletedCount,
      examTitles,
      lastActiveAt,
    });
  }

  const priority: Record<AttendanceStatus, number> = { completed: 0, active: 1, absent: 2 };
  rows.sort((a, b) => {
    const pDiff = priority[a.status] - priority[b.status];
    if (pDiff !== 0) return pDiff;
    if (b.examsCompletedCount !== a.examsCompletedCount) {
      return b.examsCompletedCount - a.examsCompletedCount;
    }
    return (b.lastActiveAt || 0) - (a.lastActiveAt || 0);
  });

  return rows;
}

/**
 * Computes consecutive active/attended days streak in Vietnam Time (UTC+7).
 */
export function computeAttendanceStreak(uniqueDates: string[], todayStr: string): number {
  const valid = Array.from(new Set(uniqueDates.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))))
    .sort()
    .reverse();
  if (valid.length === 0) return 0;

  const parseDateUTC = (s: string) => {
    const [y, m, d] = s.split('-').map(Number);
    return Date.UTC(y, m - 1, d);
  };

  let expectedMs = parseDateUTC(todayStr);
  if (!valid.includes(todayStr)) {
    expectedMs -= 86400000;
  }

  let streak = 0;
  for (const dStr of valid) {
    const curMs = parseDateUTC(dStr);
    if (curMs === expectedMs) {
      streak++;
      expectedMs -= 86400000;
    } else if (curMs < expectedMs) {
      break;
    }
  }
  return streak;
}
