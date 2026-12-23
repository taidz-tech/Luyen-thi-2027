import { Exam, ExamAttempt, Question, User, QuestionResultBreakdown, ExamNotification, ExamCategory, ErrorNotebookItem, KnowledgeTopic, StudyDocument, DocumentPage, DailyAttendanceRecord, ExamScheduleItem, EnvConfig, SrsRating, StudySessionRecord } from '../types';
import { IndexedDbStorage } from './indexedDbStorage';
import { CloudSyncService } from './cloudSync';
import { sanitizeFirestoreId, buildGuestUser, sanitizeGuestProfile } from '../utils/pdfChunkUtils';
import {
  buildUnifiedAttendanceRows,
  computeAttendanceStreak,
  toVietnamDateString,
  UnifiedAttendanceRow,
} from '../utils/attendanceUtils';
import { computeNextSrsState, getActiveErrorItems, getDueReviewItems } from '../utils/srsScheduler';
import { analyzeStudentWeaknesses, type WeaknessAnalyticsSummary } from '../utils/weaknessAnalyzer';

import {
  DEFAULT_ADMIN_META,
  STORAGE_KEYS,
  DEFAULT_EXAM_SCHEDULES,
  DEFAULT_ENV_CONFIG,
  VIRTUAL_DEMO_EMAILS,
  VIRTUAL_DEMO_USER_IDS,
  VIRTUAL_DEMO_ATTEMPT_IDS,
  SAMPLE_ATTEMPTS,
  INITIAL_NOTIFICATIONS,
} from './storage/constants';
import { INITIAL_EXAMS } from './storage/seedExams';
import { INITIAL_DOCUMENTS } from './storage/seedDocuments';
import { getMotivationalFeedback as _getMotivationalFeedback, gradeExam as _gradeExam } from './storage/gradingEngine';

export { DEFAULT_ADMIN_META, DEFAULT_EXAM_SCHEDULES, DEFAULT_ENV_CONFIG, INITIAL_DOCUMENTS };

// In-memory merged caches hydrated from Firebase Firestore & IndexedDB (never constrained by 5MB localStorage limit)
let cloudExamsCache: Exam[] = [];
let indexedDbExamsCache: Exam[] = [];
let cloudDocumentsCache: StudyDocument[] = [];
let indexedDbDocumentsCache: StudyDocument[] = [];
let cloudAttemptsCache: ExamAttempt[] = [];
let indexedDbAttemptsCache: ExamAttempt[] = [];
let cloudAttendanceCache: DailyAttendanceRecord[] = [];
let cloudUsersCache: User[] = [];

export const StorageService = {
  getDeletedExamIds(): string[] {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.DELETED_EXAMS);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  },

  init() {
    const deletedIds = this.getDeletedExamIds();
    const existingExamsStr = localStorage.getItem(STORAGE_KEYS.EXAMS);
    if (!existingExamsStr) {
      const filteredInit = INITIAL_EXAMS.filter(e => !deletedIds.includes(e.id));
      localStorage.setItem(STORAGE_KEYS.EXAMS, JSON.stringify(filteredInit));
    } else {
      try {
        let list: Exam[] = JSON.parse(existingExamsStr);
        // Purge any deleted exams that might have slipped into localStorage
        const initialCount = list.length;
        list = list.filter((e) => !deletedIds.includes(e.id));
        let updated = initialCount !== list.length;

        INITIAL_EXAMS.forEach((initExam) => {
          // Never re-add if explicitly deleted by admin
          if (deletedIds.includes(initExam.id)) return;

          const idx = list.findIndex((e) => e.id === initExam.id);
          if (idx < 0) {
            list.unshift(initExam);
            updated = true;
          } else if (!list[idx].questions[0]?.passageContent && initExam.questions[0]?.passageContent) {
            list[idx] = initExam;
            updated = true;
          }
        });
        if (updated) {
          localStorage.setItem(STORAGE_KEYS.EXAMS, JSON.stringify(list));
        }
      } catch (e) {
        console.error(e);
      }
    }
    if (!localStorage.getItem(STORAGE_KEYS.ATTEMPTS)) {
      localStorage.setItem(STORAGE_KEYS.ATTEMPTS, JSON.stringify(SAMPLE_ATTEMPTS));
    } else {
      try {
        const storedAttempts: ExamAttempt[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.ATTEMPTS) || '[]');
        const cleanedAttempts = storedAttempts.filter(
          (a) =>
            !VIRTUAL_DEMO_ATTEMPT_IDS.has(a.id) &&
            !VIRTUAL_DEMO_USER_IDS.has(a.userId) &&
            !VIRTUAL_DEMO_EMAILS.has((a.userEmail || '').toLowerCase())
        );
        if (cleanedAttempts.length !== storedAttempts.length) {
          localStorage.setItem(STORAGE_KEYS.ATTEMPTS, JSON.stringify(cleanedAttempts));
        }
      } catch {}
    }

    if (!localStorage.getItem(STORAGE_KEYS.NOTIFICATIONS)) {
      localStorage.setItem(STORAGE_KEYS.NOTIFICATIONS, JSON.stringify(INITIAL_NOTIFICATIONS));
    } else {
      try {
        const storedNotifs: ExamNotification[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.NOTIFICATIONS) || '[]');
        const cleanedNotifs = storedNotifs
          .filter((n) => n.id !== 'notif-1')
          .map((n) => ({
            ...n,
            recipientEmails: (n.recipientEmails || []).filter(
              (email) => !VIRTUAL_DEMO_EMAILS.has((email || '').toLowerCase())
            ),
          }));
        if (JSON.stringify(cleanedNotifs) !== JSON.stringify(storedNotifs)) {
          localStorage.setItem(STORAGE_KEYS.NOTIFICATIONS, JSON.stringify(cleanedNotifs));
        }
      } catch {}
    }

    if (!localStorage.getItem(STORAGE_KEYS.STUDY_DOCUMENTS)) {
      localStorage.setItem(STORAGE_KEYS.STUDY_DOCUMENTS, JSON.stringify(INITIAL_DOCUMENTS));
    }
    if (!localStorage.getItem(STORAGE_KEYS.EXAM_SCHEDULES)) {
      localStorage.setItem(STORAGE_KEYS.EXAM_SCHEDULES, JSON.stringify(DEFAULT_EXAM_SCHEDULES));
    }
    if (!localStorage.getItem(STORAGE_KEYS.ENV_CONFIG)) {
      localStorage.setItem(STORAGE_KEYS.ENV_CONFIG, JSON.stringify(DEFAULT_ENV_CONFIG));
    }

    if (!localStorage.getItem(STORAGE_KEYS.USERS)) {
      localStorage.setItem(STORAGE_KEYS.USERS, JSON.stringify([]));
    } else {
      try {
        const storedUsers: User[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.USERS) || '[]');
        const cleanedUsers = storedUsers.filter(
          (u) =>
            !VIRTUAL_DEMO_USER_IDS.has(u.id) &&
            !VIRTUAL_DEMO_EMAILS.has((u.email || '').toLowerCase())
        );
        if (cleanedUsers.length !== storedUsers.length) {
          localStorage.setItem(STORAGE_KEYS.USERS, JSON.stringify(cleanedUsers));
        }
      } catch {}
    }

    // Also surgically clean virtual demo records from attendance if any existed
    try {
      const attRaw = localStorage.getItem(STORAGE_KEYS.ATTENDANCE);
      if (attRaw) {
        const storedAttendance: any[] = JSON.parse(attRaw);
        const cleanedAttendance = storedAttendance.filter(
          (r) =>
            !VIRTUAL_DEMO_USER_IDS.has(r.userId) &&
            !VIRTUAL_DEMO_EMAILS.has((r.userEmail || '').toLowerCase())
        );
        if (cleanedAttendance.length !== storedAttendance.length) {
          localStorage.setItem(STORAGE_KEYS.ATTENDANCE, JSON.stringify(cleanedAttendance));
        }
      }
    } catch {}

    // Hydrate study documents from IndexedDB asynchronously into in-memory cache so large books NEVER vanish
    IndexedDbStorage.getAllDocuments().then((idbDocs) => {
      if (idbDocs && idbDocs.length > 0) {
        indexedDbDocumentsCache = idbDocs;
        window.dispatchEvent(new CustomEvent('vact_documents_updated'));
      }
    }).catch(() => {});

    // Hydrate exams from IndexedDB asynchronously into in-memory cache
    IndexedDbStorage.getAllExams().then((idbExams) => {
      if (idbExams && idbExams.length > 0) {
        indexedDbExamsCache = idbExams;
        window.dispatchEvent(new CustomEvent('vact_exams_updated'));
      }
    }).catch(() => {});

    // Hydrate full MC + Essay attempts permanently from IndexedDB
    IndexedDbStorage.getAllAttempts().then((idbAttempts) => {
      if (idbAttempts && idbAttempts.length > 0) {
        indexedDbAttemptsCache = idbAttempts;
        window.dispatchEvent(new CustomEvent('vact_exams_updated', { detail: { source: 'idb_attempts' } }));
        window.dispatchEvent(new CustomEvent('vact_attendance_updated'));
      }
    }).catch(() => {});
  },

  setCloudUserSession(user: User) {
    this.setCurrentUser(user);
    if (user.role === 'user') {
      try {
        const users = this.getUsers();
        const idx = users.findIndex((u) => u.email.toLowerCase() === user.email.toLowerCase());
        if (idx >= 0) {
          users[idx] = { ...users[idx], name: user.name, school: user.school || users[idx].school };
        } else {
          users.push(user);
        }
        localStorage.setItem(STORAGE_KEYS.USERS, JSON.stringify(users));
      } catch {}
    }
  },

  mergeCloudExams(cloudExams: Exam[]) {
    cloudExamsCache = cloudExams || [];
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('vact_exams_updated', { detail: { source: 'cloud' } }));
    }
  },

  mergeCloudDocuments(cloudDocs: StudyDocument[]) {
    cloudDocumentsCache = cloudDocs || [];
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('vact_documents_updated', { detail: { source: 'cloud' } }));
    }
  },

  mergeCloudAttempts(cloudAttempts: ExamAttempt[]) {
    const map = new Map<string, ExamAttempt>();
    for (const existing of cloudAttemptsCache) {
      if (existing && existing.id) map.set(existing.id, existing);
    }
    for (const incoming of cloudAttempts || []) {
      if (!incoming || !incoming.id) continue;
      const prev = map.get(incoming.id);
      if (prev && prev.hasFullDetails && !incoming.hasFullDetails) {
        map.set(incoming.id, { ...incoming, answers: prev.answers, breakdown: prev.breakdown, hasFullDetails: true });
      } else {
        map.set(incoming.id, incoming);
      }
    }
    cloudAttemptsCache = Array.from(map.values()).sort((a, b) => b.submittedAt - a.submittedAt);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('vact_exams_updated', { detail: { source: 'cloud_attempts' } }));
      window.dispatchEvent(new CustomEvent('vact_attendance_updated'));
    }
  },

  mergeCloudAttendance(records: DailyAttendanceRecord[]) {
    cloudAttendanceCache = records || [];
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('vact_attendance_updated'));
    }
  },

  mergeCloudSchedules(schedules: ExamScheduleItem[]) {
    if (!schedules || schedules.length === 0) return;
    try {
      localStorage.setItem(STORAGE_KEYS.EXAM_SCHEDULES, JSON.stringify(schedules));
    } catch {}
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('vact_exam_schedules_updated'));
    }
  },

  mergeCloudUsers(cloudUsers: User[]) {
    cloudUsersCache = cloudUsers || [];
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('vact_exams_updated', { detail: { source: 'cloud_users' } }));
    }
  },

  /**
   * Returns live counts comparing local custom Admin items vs items already live on Firebase Cloud.
   */
  getSyncInventoryCounts(): {
    localCustomExams: number;
    localCustomDocs: number;
    cloudExams: number;
    cloudDocs: number;
    pendingExams: number;
    pendingDocs: number;
  } {
    const seedExamIds = new Set(INITIAL_EXAMS.map((e) => e.id));
    const seedDocIds = new Set(INITIAL_DOCUMENTS.map((d) => d.id));
    const cloudExamIds = new Set(cloudExamsCache.map((e) => sanitizeFirestoreId(e.id, 'exam')));
    const cloudDocIds = new Set(cloudDocumentsCache.map((d) => sanitizeFirestoreId(d.id, 'doc')));

    const customExams = this.getExams().filter((e) => !seedExamIds.has(e.id));
    const customDocs = this.getDocuments().filter((d) => !seedDocIds.has(d.id));

    return {
      localCustomExams: customExams.length,
      localCustomDocs: customDocs.length,
      cloudExams: cloudExamsCache.length,
      cloudDocs: cloudDocumentsCache.length,
      pendingExams: customExams.filter((e) => !cloudExamIds.has(sanitizeFirestoreId(e.id, 'exam'))).length,
      pendingDocs: customDocs.filter((d) => !cloudDocIds.has(sanitizeFirestoreId(d.id, 'doc'))).length,
    };
  },

  /**
   * Force-pulls latest public exams & 3D E-Books from Firebase Cloud right now (works on Render & any device).
   */
  async refreshFromCloudNow(): Promise<{ cloudExams: number; cloudDocs: number }> {
    const { exams, documents } = await CloudSyncService.fetchCloudCatalogNow();
    this.mergeCloudExams(exams);
    this.mergeCloudDocuments(documents);
    return { cloudExams: exams.length, cloudDocs: documents.length };
  },

  /**
   * Migrates ALL existing locally-saved admin exams and 3D E-Books (including IndexedDB PDF blobs)
   * up into Firebase Firestore so every student account on Render / any device sees them immediately.
   * Waits for IndexedDB hydration first and isolates errors per item so one oversized file never blocks the rest.
   */
  async syncAllLocalAdminDataToCloud(
    onProgress?: (msg: string) => void,
    options?: { forceResyncAll?: boolean }
  ): Promise<{
    examsSynced: number;
    docsSynced: number;
    skippedSeed: number;
    failedItems: Array<{ title: string; reason: string }>;
    totalCloudExams: number;
    totalCloudDocs: number;
  }> {
    const status = CloudSyncService.getCloudAuthStatus();
    if (!status.isCloudAdmin) {
      throw new Error('Vui lòng đăng nhập bằng tài khoản Google Quản Trị Viên trước khi đồng bộ.');
    }

    onProgress?.('Đang đọc toàn bộ dữ liệu đề thi & sách 3D trên máy...');

    // 1. Always await IndexedDB hydration first so startup race conditions NEVER skip local books/exams!
    try {
      const [idbExams, idbDocs] = await Promise.all([
        IndexedDbStorage.getAllExams(),
        IndexedDbStorage.getAllDocuments(),
      ]);
      if (idbExams && idbExams.length > 0) indexedDbExamsCache = idbExams;
      if (idbDocs && idbDocs.length > 0) indexedDbDocumentsCache = idbDocs;
    } catch (e) {
      console.warn('IndexedDB pre-sync hydration notice:', e);
    }

    // 2. Pull fresh cloud catalog IDs before diffing
    try {
      await this.refreshFromCloudNow();
    } catch (e) {
      console.warn('Pre-sync cloud catalog refresh notice:', e);
    }

    const seedExamIds = new Set(INITIAL_EXAMS.map((e) => e.id));
    const seedDocIds = new Set(INITIAL_DOCUMENTS.map((d) => d.id));
    const cloudExamIds = new Set(cloudExamsCache.map((e) => e.id));
    const cloudDocIds = new Set(cloudDocumentsCache.map((d) => d.id));
    const forceAll = Boolean(options?.forceResyncAll);

    const allExams = this.getExams();
    const allDocs = this.getDocuments();

    let examsSynced = 0;
    let docsSynced = 0;
    let skippedSeed = 0;
    const failedItems: Array<{ title: string; reason: string }> = [];

    // 3. Sync custom exams with per-item resilience
    const examsToSync = allExams.filter((e) => {
      if (seedExamIds.has(e.id)) {
        skippedSeed++;
        return false;
      }
      return forceAll || !cloudExamIds.has(e.id);
    });

    for (let i = 0; i < examsToSync.length; i++) {
      const exam = examsToSync[i];
      onProgress?.(`Đang đồng bộ đề thi (${i + 1}/${examsToSync.length}): ${exam.title}`);
      try {
        const res = await CloudSyncService.publishExamToCloud(exam);
        if (res.synced) examsSynced++;
      } catch (err: any) {
        console.warn(`Sync exam failed (${exam.title}):`, err);
        failedItems.push({
          title: `Đề thi: ${exam.title}`,
          reason: err?.message || 'Lỗi ghi Firestore',
        });
      }
    }

    // 4. Sync custom 3D E-Books (including native PDF Blob from IndexedDB!) with per-item resilience
    const docsToSync = allDocs.filter((d) => {
      if (seedDocIds.has(d.id)) return false;
      return forceAll || !cloudDocIds.has(d.id);
    });

    for (let i = 0; i < docsToSync.length; i++) {
      const docItem = docsToSync[i];
      onProgress?.(`Đang đồng bộ sách 3D (${i + 1}/${docsToSync.length}): ${docItem.title}`);
      try {
        let pdfBlob: Blob | null = null;
        if (docItem.fileType === 'pdf') {
          pdfBlob = await IndexedDbStorage.getPdfBlob(docItem.id);
        }
        const res = await CloudSyncService.publishDocumentToCloud(docItem, pdfBlob, (_pct, label) => {
          onProgress?.(`${docItem.title}: ${label}`);
        });
        if (res.synced) docsSynced++;
      } catch (err: any) {
        console.warn(`Sync 3D E-Book failed (${docItem.title}):`, err);
        failedItems.push({
          title: `Sách 3D: ${docItem.title}`,
          reason: err?.message || 'Lỗi ghi Firestore',
        });
      }
    }

    // 5. Refresh live cloud counts so Admin UI updates immediately
    let totalCloudExams = cloudExamsCache.length;
    let totalCloudDocs = cloudDocumentsCache.length;
    try {
      const refreshed = await this.refreshFromCloudNow();
      totalCloudExams = refreshed.cloudExams;
      totalCloudDocs = refreshed.cloudDocs;
    } catch {}

    onProgress?.(
      `Hoàn tất đồng bộ đám mây (${examsSynced} đề thi, ${docsSynced} sách 3D). Tổng trên đám mây: ${totalCloudExams} đề thi, ${totalCloudDocs} sách 3D.`
    );
    return { examsSynced, docsSynced, skippedSeed, failedItems, totalCloudExams, totalCloudDocs };
  },

  /**
   * Exports all custom Admin exams & 3D E-Books (including PDF binaries from IndexedDB) into a portable JSON backup.
   */
  async exportFullBackupJson(): Promise<{ json: string; examCount: number; docCount: number }> {
    try {
      const [idbExams, idbDocs] = await Promise.all([
        IndexedDbStorage.getAllExams(),
        IndexedDbStorage.getAllDocuments(),
      ]);
      if (idbExams && idbExams.length > 0) indexedDbExamsCache = idbExams;
      if (idbDocs && idbDocs.length > 0) indexedDbDocumentsCache = idbDocs;
    } catch {}

    const seedExamIds = new Set(INITIAL_EXAMS.map((e) => e.id));
    const seedDocIds = new Set(INITIAL_DOCUMENTS.map((d) => d.id));
    const customExams = this.getExams().filter((e) => !seedExamIds.has(e.id));
    const customDocs = this.getDocuments().filter((d) => !seedDocIds.has(d.id));

    const docsWithPdf: Array<{ doc: StudyDocument; pdfBase64?: string }> = [];
    for (const d of customDocs) {
      let pdfBase64: string | undefined;
      if (d.fileType === 'pdf') {
        const blob = await IndexedDbStorage.getPdfBlob(d.id);
        if (blob && blob.size > 0) {
          pdfBase64 = await new Promise<string>((resolve) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || ''));
            reader.onerror = () => resolve('');
            reader.readAsDataURL(blob);
          });
        }
      }
      docsWithPdf.push({ doc: d, pdfBase64: pdfBase64 || undefined });
    }

    const payload = {
      version: 1,
      exportedAt: Date.now(),
      exams: customExams,
      documents: docsWithPdf,
      schedules: this.getExamSchedules(),
    };

    return {
      json: JSON.stringify(payload),
      examCount: customExams.length,
      docCount: docsWithPdf.length,
    };
  },

  /**
   * Imports a portable JSON backup file cleanly into local storage + IndexedDB,
   * and pushes to Firebase Cloud automatically if Admin Google Auth is active.
   */
  async importFullBackupJson(
    rawJson: string,
    onProgress?: (msg: string) => void
  ): Promise<{ examsImported: number; docsImported: number; cloudSynced: boolean }> {
    const parsed = JSON.parse(rawJson);
    if (!parsed || typeof parsed !== 'object') {
      throw new Error('File sao lưu không đúng định dạng JSON.');
    }

    const examsList: Exam[] = Array.isArray(parsed.exams) ? parsed.exams : [];
    const docsList: Array<{ doc: StudyDocument; pdfBase64?: string }> = Array.isArray(parsed.documents)
      ? parsed.documents
      : [];

    let examsImported = 0;
    let docsImported = 0;

    for (let i = 0; i < examsList.length; i++) {
      const ex = examsList[i];
      if (!ex || !ex.id || !ex.title) continue;
      onProgress?.(`Đang khôi phục đề thi (${i + 1}/${examsList.length}): ${ex.title}`);
      this.saveExam(ex);
      examsImported++;
    }

    for (let i = 0; i < docsList.length; i++) {
      const entry = docsList[i];
      if (!entry?.doc?.id || !entry?.doc?.title) continue;
      onProgress?.(`Đang khôi phục sách 3D (${i + 1}/${docsList.length}): ${entry.doc.title}`);
      let pdfBlob: Blob | null = null;
      if (entry.pdfBase64 && entry.pdfBase64.includes('base64,')) {
        try {
          const resp = await fetch(entry.pdfBase64);
          pdfBlob = await resp.blob();
        } catch {}
      }
      await this.saveDocument(entry.doc, pdfBlob);
      docsImported++;
    }

    if (Array.isArray(parsed.schedules) && parsed.schedules.length > 0) {
      this.saveExamSchedules(parsed.schedules);
    }

    const isCloudAdmin = CloudSyncService.getCloudAuthStatus().isCloudAdmin;
    return { examsImported, docsImported, cloudSynced: isCloudAdmin };
  },

  getCurrentUser(): User | null {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.CURRENT_USER);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  },

  setCurrentUser(user: User | null) {
    if (user) {
      localStorage.setItem(STORAGE_KEYS.CURRENT_USER, JSON.stringify(user));
    } else {
      localStorage.removeItem(STORAGE_KEYS.CURRENT_USER);
    }
  },

  /**
   * Returns an instant zero-login Guest Student profile so anyone opening the web
   * immediately enters the Exam & 3D E-Book Portal with zero registration friction.
   */
  getOrCreateGuestUser(): User {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.GUEST_USER);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed.id === 'string' && parsed.id.startsWith('guest-')) {
          return buildGuestUser(parsed.id, { name: parsed.name, school: parsed.school });
        }
      }
    } catch {}
    const fresh = buildGuestUser();
    try {
      localStorage.setItem(STORAGE_KEYS.GUEST_USER, JSON.stringify(fresh));
    } catch {}
    return fresh;
  },

  /**
   * Updates the optional Name & School for a Guest Student in 1 click (no password or email required).
   */
  updateGuestProfile(name: string, school: string): User {
    const existing = this.getOrCreateGuestUser();
    const cleaned = sanitizeGuestProfile({ name, school });
    const updated: User = {
      ...existing,
      name: cleaned.name,
      school: cleaned.school,
      isGuest: true,
    };
    try {
      localStorage.setItem(STORAGE_KEYS.GUEST_USER, JSON.stringify(updated));
    } catch {}
    const current = this.getCurrentUser();
    if (!current || current.isGuest) {
      this.setCurrentUser(updated);
    }
    return updated;
  },

  /**
   * Resolves the immediate startup user:
   * - Never traps visitors behind a login screen (defaults immediately to Guest Student).
   * - Never grants stale unverified local admin access without active Firebase Google Auth.
   */
  resolveInitialPortalUser(): User {
    const stored = this.getCurrentUser();
    if (stored && !stored.isGuest && stored.role === 'user') {
      return stored;
    }
    const guest = this.getOrCreateGuestUser();
    this.setCurrentUser(guest);
    return guest;
  },

  getUsers(): User[] {
    let localUsers: User[] = [];
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.USERS);
      localUsers = raw ? JSON.parse(raw) : [];
    } catch {
      localUsers = [];
    }
    const merged = new Map<string, User>();
    for (const u of localUsers) {
      if (u && u.id) merged.set(u.id, u);
    }
    for (const u of cloudUsersCache) {
      if (u && u.id && !merged.has(u.id)) merged.set(u.id, u);
    }
    return Array.from(merged.values());
  },

  logout(): void {
    void CloudSyncService.signOutCloud();
    this.setCurrentUser(null);
  },

  getDeletedDocIds(): string[] {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.DELETED_DOCS);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  },

  getExams(): Exam[] {
    const deletedIds = new Set(this.getDeletedExamIds());
    let localExams: Exam[] = [];
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.EXAMS);
      localExams = raw ? JSON.parse(raw) : INITIAL_EXAMS;
    } catch {
      localExams = INITIAL_EXAMS;
    }

    // Merge Cloud (highest priority) + IndexedDB + localStorage cleanly without duplicates
    const mergedMap = new Map<string, Exam>();
    for (const e of cloudExamsCache) {
      if (e && e.id && !deletedIds.has(e.id)) mergedMap.set(e.id, e);
    }
    for (const e of indexedDbExamsCache) {
      if (e && e.id && !deletedIds.has(e.id) && !mergedMap.has(e.id)) mergedMap.set(e.id, e);
    }
    for (const e of localExams) {
      if (e && e.id && !deletedIds.has(e.id) && !mergedMap.has(e.id)) mergedMap.set(e.id, e);
    }

    return Array.from(mergedMap.values()).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  },

  getExamById(id: string): Exam | undefined {
    return this.getExams().find(e => e.id === id);
  },

  saveExam(exam: Exam): {
    exam: Exam;
    notificationDispatched?: ExamNotification;
    cloudSyncPromise: Promise<{ synced: boolean; reason?: string }>;
  } {
    exam.id = sanitizeFirestoreId(exam.id || `exam-${Date.now()}`, 'exam');
    exam.updatedAt = Date.now();
    if (!exam.createdAt) exam.createdAt = Date.now();

    // 1. Immediately backup to IndexedDB (unlimited quota, supports large SVG diagrams & hundreds of questions)
    try {
      indexedDbExamsCache = [exam, ...indexedDbExamsCache.filter((e) => e.id !== exam.id)];
      IndexedDbStorage.saveExam(exam);
    } catch (e) {
      console.warn('IndexedDB saveExam warning:', e);
    }

    // 2. If previously in deletedIds blacklist, remove it
    try {
      const deletedIds = this.getDeletedExamIds().filter(dId => dId !== exam.id);
      localStorage.setItem(STORAGE_KEYS.DELETED_EXAMS, JSON.stringify(deletedIds));
    } catch {}

    // 3. Update active exams array
    const exams = this.getExams();
    const index = exams.findIndex(e => e.id === exam.id);
    if (index >= 0) {
      exams[index] = { ...exam };
    } else {
      exams.unshift({ ...exam });
    }

    // 4. Quota-safe write to localStorage (never truncate or wipe student attempt history!)
    try {
      localStorage.setItem(STORAGE_KEYS.EXAMS, JSON.stringify(exams));
    } catch (quotaErr) {
      console.warn('localStorage quota reached when saving exams. Preserving full attempts in IndexedDB...', quotaErr);
      try {
        const lightweightAttempts = this.getAttempts().map((a) => this.stripHeavyImagesForLocalStorage(a));
        localStorage.setItem(STORAGE_KEYS.ATTEMPTS, JSON.stringify(lightweightAttempts));
        localStorage.setItem(STORAGE_KEYS.EXAMS, JSON.stringify(exams));
      } catch {
        console.warn('Exam saved in IndexedDB and in-memory cache successfully.');
      }
    }

    // 5. Sync to Firebase Firestore so ALL student accounts on ALL devices see this exam immediately
    const cloudSyncPromise = CloudSyncService.publishExamToCloud(exam)
      .then((res) => {
        if (res.synced) {
          cloudExamsCache = [exam, ...cloudExamsCache.filter((e) => e.id !== exam.id)];
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('vact_exams_updated', { detail: { examId: exam.id, action: 'cloud_synced' } }));
          }
        }
        return res;
      })
      .catch((cloudErr: any) => {
        console.warn('Cloud exam sync notice:', cloudErr);
        return { synced: false, reason: cloudErr?.message || 'Lỗi ghi Firestore' };
      });

    // 6. Dispatch custom event so Admin and Candidate views update instantly
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('vact_exams_updated', { detail: { examId: exam.id, action: 'save' } }));
    }

    let notificationDispatched: ExamNotification | undefined;

    // If official exam created with fixed time, trigger automatic email broadcast to all users!
    if (exam.examType === 'official') {
      notificationDispatched = this.dispatchExamNotification(exam);
    }

    return { exam, notificationDispatched, cloudSyncPromise };
  },

  deleteExam(id: string) {
    // 1. Remove from IndexedDB & memory caches
    indexedDbExamsCache = indexedDbExamsCache.filter((e) => e.id !== id);
    cloudExamsCache = cloudExamsCache.filter((e) => e.id !== id);
    try {
      IndexedDbStorage.deleteExam(id);
    } catch {}

    // 2. Blacklist ID permanently so INITIAL_EXAMS never resurrects it
    const deletedIds = this.getDeletedExamIds();
    if (!deletedIds.includes(id)) {
      deletedIds.push(id);
      try {
        localStorage.setItem(STORAGE_KEYS.DELETED_EXAMS, JSON.stringify(deletedIds));
      } catch {}
    }

    // 3. Remove from active localStorage exams
    const exams = this.getExams().filter(e => e.id !== id);
    try {
      localStorage.setItem(STORAGE_KEYS.EXAMS, JSON.stringify(exams));
    } catch {}

    // 4. Delete from Firebase Firestore if Admin is cloud-authenticated
    CloudSyncService.deleteExamFromCloud(id).catch((err) => {
      console.warn('Cloud exam delete notice:', err);
    });

    // 5. Dispatch sync events
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('vact_exams_updated', { detail: { examId: id, action: 'delete' } }));
    }
  },

  stripHeavyImagesForLocalStorage(attempt: ExamAttempt): ExamAttempt {
    const stripImg = (val: any): any => {
      if (val && typeof val === 'object' && !Array.isArray(val) && 'imageBase64' in val && typeof val.imageBase64 === 'string' && val.imageBase64.length > 50000) {
        const copy = { ...val };
        delete copy.imageBase64;
        return copy;
      }
      return val;
    };
    const nextAnswers: Record<string, any> = {};
    for (const [k, v] of Object.entries(attempt.answers || {})) {
      nextAnswers[k] = stripImg(v);
    }
    const nextBreakdown = (attempt.breakdown || []).map((b) => ({
      ...b,
      userAnswer: stripImg(b.userAnswer),
    }));
    return {
      ...attempt,
      answers: nextAnswers,
      breakdown: nextBreakdown,
    };
  },

  hasRichAttemptDetails(attempt?: ExamAttempt | null): boolean {
    if (!attempt) return false;
    if (attempt.hasFullDetails) return true;
    const hasBreakdown = Array.isArray(attempt.breakdown) && attempt.breakdown.length > 0;
    const hasAnswers = Boolean(attempt.answers && Object.keys(attempt.answers).length > 0);
    return hasBreakdown || hasAnswers;
  },

  getAttempts(): ExamAttempt[] {
    let localAttempts: ExamAttempt[] = [];
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.ATTEMPTS);
      localAttempts = raw ? JSON.parse(raw) : [];
    } catch {
      localAttempts = [];
    }

    const merged = new Map<string, ExamAttempt>();
    const putAttempt = (incoming: ExamAttempt) => {
      if (!incoming || !incoming.id) return;
      const essayCount = incoming.essayCount ?? (incoming.breakdown || []).filter((b) => b.type === 'essay').length;
      const enriched: ExamAttempt = {
        ...incoming,
        hasEssay: Boolean(incoming.hasEssay || essayCount > 0),
        essayCount,
        hasFullDetails: this.hasRichAttemptDetails(incoming),
      };
      const existing = merged.get(incoming.id);
      if (!existing) {
        merged.set(incoming.id, enriched);
        return;
      }
      // Always keep whichever copy has full answers/breakdown (never let a lightweight cloud summary overwrite rich details!)
      const existingRich = this.hasRichAttemptDetails(existing);
      const incomingRich = this.hasRichAttemptDetails(enriched);
      if (incomingRich && !existingRich) {
        merged.set(incoming.id, { ...existing, ...enriched, userEmail: enriched.userEmail || existing.userEmail });
      } else if (existingRich && !incomingRich) {
        merged.set(incoming.id, {
          ...enriched,
          answers: existing.answers,
          breakdown: existing.breakdown,
          hasFullDetails: true,
          hasEssay: Boolean(existing.hasEssay || enriched.hasEssay),
          essayCount: Math.max(existing.essayCount || 0, enriched.essayCount || 0),
          userEmail: existing.userEmail || enriched.userEmail,
        });
      } else {
        merged.set(incoming.id, {
          ...existing,
          ...enriched,
          userEmail: enriched.userEmail || existing.userEmail,
        });
      }
    };

    // Merge Cloud -> localStorage -> IndexedDB (IndexedDB holds full un-stripped MC + Essay details)
    for (const a of cloudAttemptsCache) putAttempt(a);
    for (const a of localAttempts) putAttempt(a);
    for (const a of indexedDbAttemptsCache) putAttempt(a);

    return Array.from(merged.values()).sort((a, b) => b.submittedAt - a.submittedAt);
  },

  saveHydratedAttemptDetails(
    attemptId: string,
    details: { answers: ExamAttempt['answers']; breakdown: ExamAttempt['breakdown'] }
  ): ExamAttempt | null {
    const all = this.getAttempts();
    const target = all.find((a) => a.id === attemptId);
    if (!target) return null;
    const essayCount = (details.breakdown || []).filter((b) => b.type === 'essay').length;
    const updated: ExamAttempt = {
      ...target,
      answers: details.answers,
      breakdown: details.breakdown,
      hasEssay: Boolean(target.hasEssay || essayCount > 0),
      essayCount: Math.max(target.essayCount || 0, essayCount),
      hasFullDetails: true,
    };
    indexedDbAttemptsCache = [updated, ...indexedDbAttemptsCache.filter((a) => a.id !== attemptId)];
    void IndexedDbStorage.saveAttempt(updated);
    return updated;
  },

  saveAttempt(attempt: ExamAttempt) {
    if (attempt.scaledScore === undefined) {
      attempt.scaledScore = attempt.score;
    }
    if (attempt.score === undefined) {
      attempt.score = attempt.scaledScore;
    }
    const essayCount = (attempt.breakdown || []).filter((b) => b.type === 'essay').length;
    attempt.hasEssay = Boolean(attempt.hasEssay || essayCount > 0);
    attempt.essayCount = essayCount;
    attempt.hasFullDetails = this.hasRichAttemptDetails(attempt);

    // 1. Permanently save full submission (MC + Essay + photos) into IndexedDB (no 5MB cap, never truncated)
    indexedDbAttemptsCache = [attempt, ...indexedDbAttemptsCache.filter((a) => a.id !== attempt.id)];
    void IndexedDbStorage.saveAttempt(attempt);

    // 2. Save to localStorage (strip oversized photos ONLY from localStorage copy if quota is exceeded)
    const attempts = [attempt, ...this.getAttempts().filter((a) => a.id !== attempt.id)];
    try {
      localStorage.setItem(STORAGE_KEYS.ATTEMPTS, JSON.stringify(attempts));
    } catch {
      try {
        const lightweight = attempts.map((a) => this.stripHeavyImagesForLocalStorage(a));
        localStorage.setItem(STORAGE_KEYS.ATTEMPTS, JSON.stringify(lightweight));
      } catch {}
    }

    // 3. Sync summary + full submission details privately to Firebase Firestore
    CloudSyncService.saveAttemptToCloud(attempt).catch(() => {});

    // 4. Auto-record daily study attendance for this candidate (local + cloud)
    try {
      this.recordAttendance(
        attempt.userId,
        attempt.userName,
        attempt.userEmail,
        attempt.userSchool,
        attempt.examTitle,
        attempt.score,
        attempt.timeSpentSeconds
      );
    } catch (err) {
      console.warn('Attendance auto-log notice:', err);
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('vact_exams_updated', { detail: { source: 'save_attempt' } }));
    }
  },

  getNotifications(): ExamNotification[] {
    const raw = localStorage.getItem(STORAGE_KEYS.NOTIFICATIONS);
    return raw ? JSON.parse(raw) : [];
  },

  // Broadcast email notification to all registered candidate emails (real accounts only)
  dispatchExamNotification(exam: Exam): ExamNotification {
    const users = this.getUsers().filter((u) => u.role === 'user');
    const recipientEmails = users.map((u) => u.email).filter(Boolean);

    const timeNotice = exam.timeMinutes ? `${exam.timeMinutes} phút` : 'Vô thời hạn';
    const message = `[THÔNG BÁO TỔNG KHẢO THÍ 2027]
Kính gửi các thí sinh tham gia kỳ thi ${exam.category === 'vact' ? 'ĐGNL V-ACT 2027' : 'THPT Quốc Gia 2027'},
Kỳ thi chính thức: "${exam.title}" đã được kích hoạt trên hệ thống khảo thí.
- Môn thi: ${exam.subject}
- Thời gian làm bài: ${timeNotice}
- Thang điểm chuẩn: ${exam.totalPoints} điểm
Vui lòng truy cập ngay vào hệ thống để bắt đầu làm bài và nộp bài đúng thời gian quy định!`;

    const notif: ExamNotification = {
      id: 'notif-' + Date.now(),
      examId: exam.id,
      examTitle: exam.title,
      subject: exam.subject,
      category: exam.category,
      examType: exam.examType,
      timeMinutes: exam.timeMinutes,
      scheduledTimeStr: 'Kỳ thi đang diễn ra ngay bây giờ',
      recipientEmails,
      recipientCount: recipientEmails.length,
      message,
      sentAt: Date.now(),
      status: 'delivered',
    };

    const notifs = this.getNotifications();
    notifs.unshift(notif);
    localStorage.setItem(STORAGE_KEYS.NOTIFICATIONS, JSON.stringify(notifs));

    return notif;
  },

  getMotivationalFeedback(score: number, maxScore: number, category: ExamCategory) {
    return _getMotivationalFeedback(score, maxScore, category);
  },

  gradeExam(exam: Exam, userAnswers: Record<string, any>) {
    return _gradeExam(exam, userAnswers);
  },

  // --- Error Notebook Storage (SM-2 Spaced Repetition) ---
  getErrorNotebook(userId: string): ErrorNotebookItem[] {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.ERROR_NOTEBOOK);
      const all: ErrorNotebookItem[] = raw ? JSON.parse(raw) : [];
      return all.filter((item) => item.userId === userId);
    } catch {
      return [];
    }
  },

  getActiveErrorNotebook(userId: string): ErrorNotebookItem[] {
    return getActiveErrorItems(this.getErrorNotebook(userId));
  },

  getDueErrorNotebook(userId: string, nowMs: number = Date.now()): ErrorNotebookItem[] {
    return getDueReviewItems(this.getErrorNotebook(userId), nowMs);
  },

  saveErrorItems(items: ErrorNotebookItem[]): void {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.ERROR_NOTEBOOK);
      const all: ErrorNotebookItem[] = raw ? JSON.parse(raw) : [];
      const existingMap = new Map(all.map((item) => [`${item.userId}_${item.question.id}`, item]));
      for (const item of items) {
        const key = `${item.userId}_${item.question.id}`;
        const prev = existingMap.get(key);
        // Never resurrect a question that the student already reviewed & mastered
        if (prev?.mastered || prev?.resolved) {
          continue;
        }
        existingMap.set(key, {
          ...prev,
          ...item,
          easeFactor: item.easeFactor ?? prev?.easeFactor ?? 2.5,
          interval: item.interval ?? prev?.interval ?? 0,
          repetitions: item.repetitions ?? prev?.repetitions ?? 0,
          nextReviewDate: item.nextReviewDate ?? prev?.nextReviewDate ?? Date.now(),
        });
      }
      localStorage.setItem(STORAGE_KEYS.ERROR_NOTEBOOK, JSON.stringify(Array.from(existingMap.values())));
      window.dispatchEvent(new CustomEvent('vact_error_notebook_updated'));
    } catch (e) {
      console.error('Error saving error notebook items:', e);
    }
  },

  reviewErrorItem(
    userId: string,
    itemId: string,
    rating: SrsRating,
    answeredCorrectly: boolean = false
  ): ErrorNotebookItem | null {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.ERROR_NOTEBOOK);
      const all: ErrorNotebookItem[] = raw ? JSON.parse(raw) : [];
      let updated: ErrorNotebookItem | null = null;
      const nextAll = all.map((item) => {
        if (item.userId === userId && (item.id === itemId || item.question.id === itemId)) {
          const srs = computeNextSrsState(item, rating, Date.now(), answeredCorrectly);
          updated = { ...item, ...srs };
          return updated;
        }
        return item;
      });
      localStorage.setItem(STORAGE_KEYS.ERROR_NOTEBOOK, JSON.stringify(nextAll));
      window.dispatchEvent(new CustomEvent('vact_error_notebook_updated'));
      return updated;
    } catch (e) {
      console.error('Error updating SRS review item:', e);
      return null;
    }
  },

  removeErrorItem(userId: string, itemId: string): void {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.ERROR_NOTEBOOK);
      let all: ErrorNotebookItem[] = raw ? JSON.parse(raw) : [];
      all = all.filter((item) => !(item.userId === userId && (item.id === itemId || item.question.id === itemId)));
      localStorage.setItem(STORAGE_KEYS.ERROR_NOTEBOOK, JSON.stringify(all));
      window.dispatchEvent(new CustomEvent('vact_error_notebook_updated'));
    } catch (e) {
      console.error('Error removing error notebook item:', e);
    }
  },

  clearErrorNotebook(userId: string): void {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.ERROR_NOTEBOOK);
      let all: ErrorNotebookItem[] = raw ? JSON.parse(raw) : [];
      all = all.filter((item) => item.userId !== userId);
      localStorage.setItem(STORAGE_KEYS.ERROR_NOTEBOOK, JSON.stringify(all));
      window.dispatchEvent(new CustomEvent('vact_error_notebook_updated'));
    } catch (e) {
      console.error('Error clearing error notebook:', e);
    }
  },

  // --- Study With Me (Pomodoro) Sessions ---
  getStudySessions(userId: string): StudySessionRecord[] {
    try {
      const raw = localStorage.getItem('vact_study_sessions_db');
      const all: StudySessionRecord[] = raw ? JSON.parse(raw) : [];
      return all.filter((s) => s.userId === userId).sort((a, b) => b.endedAt - a.endedAt);
    } catch {
      return [];
    }
  },

  getTodayStudyMinutes(userId: string): number {
    const today = toVietnamDateString(Date.now());
    return this.getStudySessions(userId)
      .filter((s) => s.date === today)
      .reduce((acc, s) => acc + (s.focusMinutes || 0), 0);
  },

  saveStudySession(record: StudySessionRecord): void {
    try {
      const raw = localStorage.getItem('vact_study_sessions_db');
      const all: StudySessionRecord[] = raw ? JSON.parse(raw) : [];
      const next = [record, ...all.filter((s) => s.id !== record.id)].slice(0, 500);
      localStorage.setItem('vact_study_sessions_db', JSON.stringify(next));
      window.dispatchEvent(new CustomEvent('vact_study_sessions_updated'));
    } catch (e) {
      console.error('Error saving study session:', e);
    }
  },

  // --- Candidate Attempt Submission History Tracking ---
  getUserExamAttempts(userId: string, examId: string): ExamAttempt[] {
    const attempts = this.getAttempts();
    return attempts
      .filter((a) => a.userId === userId && a.examId === examId)
      .sort((a, b) => a.submittedAt - b.submittedAt);
  },

  getAttemptOrder(attemptId: string): { attemptNumber: number; totalAttempts: number; historySummary: { index: number; score: number; maxScore: number }[] } {
    const attempts = this.getAttempts();
    const current = attempts.find((a) => a.id === attemptId);
    if (!current) {
      return { attemptNumber: 1, totalAttempts: 1, historySummary: [] };
    }
    const userExamAttempts = attempts
      .filter((a) => a.userId === current.userId && a.examId === current.examId)
      .sort((a, b) => a.submittedAt - b.submittedAt);

    const attemptNumber = userExamAttempts.findIndex((a) => a.id === attemptId) + 1;
    const historySummary = userExamAttempts.map((a, idx) => ({
      index: idx + 1,
      score: a.scaledScore ?? a.score,
      maxScore: a.maxScore,
    }));

    return {
      attemptNumber: attemptNumber > 0 ? attemptNumber : 1,
      totalAttempts: userExamAttempts.length,
      historySummary,
    };
  },

  // --- Dynamic Knowledge Heatmap & Real 4-Level Cognitive Weakness Analyzer ---
  getWeaknessAnalytics(userId: string): WeaknessAnalyticsSummary {
    return analyzeStudentWeaknesses(this.getAttempts(), this.getExams(), userId);
  },

  getKnowledgeGraph(userId: string): KnowledgeTopic[] {
    return this.getWeaknessAnalytics(userId).topics;
  },

  // --- Study Document & Realistic E-Book Management ---
  getDocuments(): StudyDocument[] {
    const deletedDocIds = new Set(this.getDeletedDocIds());
    let localDocs: StudyDocument[] = [];
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.STUDY_DOCUMENTS);
      localDocs = raw ? JSON.parse(raw) : INITIAL_DOCUMENTS;
    } catch {
      localDocs = INITIAL_DOCUMENTS;
    }

    // Merge Cloud (highest priority) + IndexedDB + localStorage cleanly without duplicates
    const mergedMap = new Map<string, StudyDocument>();
    for (const d of cloudDocumentsCache) {
      if (d && d.id && !deletedDocIds.has(d.id)) mergedMap.set(d.id, d);
    }
    for (const d of indexedDbDocumentsCache) {
      if (d && d.id && !deletedDocIds.has(d.id) && !mergedMap.has(d.id)) mergedMap.set(d.id, d);
    }
    for (const d of localDocs) {
      if (d && d.id && !deletedDocIds.has(d.id) && !mergedMap.has(d.id)) mergedMap.set(d.id, d);
    }

    return Array.from(mergedMap.values()).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  },

  async saveDocument(
    doc: StudyDocument,
    pdfBlob?: Blob | null,
    onProgress?: (percent: number, label: string) => void
  ): Promise<{ cloudSynced: boolean; reason?: string }> {
    doc.id = sanitizeFirestoreId(doc.id || `doc-${Date.now()}`, 'doc');
    // 1. Save full document (with native PDF Blob) to IndexedDB & in-memory cache
    indexedDbDocumentsCache = [doc, ...indexedDbDocumentsCache.filter((d) => d.id !== doc.id)];
    try {
      await IndexedDbStorage.saveFullDocument(doc, pdfBlob);
    } catch (e) {
      console.warn('Error saving document to IndexedDB:', e);
    }

    // Remove from deleted blacklist if re-added
    try {
      const deletedDocIds = this.getDeletedDocIds().filter((id) => id !== doc.id);
      localStorage.setItem(STORAGE_KEYS.DELETED_DOCS, JSON.stringify(deletedDocIds));
    } catch {}

    // 2. Save lightweight metadata in localStorage (strip heavy thumbnails/binaries so quota NEVER fails)
    try {
      const docs = this.getDocuments();
      const safeDoc: StudyDocument = { ...doc };
      delete safeDoc.pdfDataUrl;
      if (safeDoc.fileUrl && safeDoc.fileUrl.length > 20000) {
        delete safeDoc.fileUrl;
      }
      if (safeDoc.coverImageUrl && safeDoc.coverImageUrl.length > 60000) {
        safeDoc.coverImageUrl = 'https://images.unsplash.com/photo-1544716278-ca5e3f4abd8c?auto=format&fit=crop&w=600&q=80';
      }

      const idx = docs.findIndex((d) => d.id === safeDoc.id);
      if (idx >= 0) {
        docs[idx] = { ...safeDoc, updatedAt: Date.now() };
      } else {
        docs.unshift({ ...safeDoc, createdAt: Date.now(), updatedAt: Date.now() });
      }

      localStorage.setItem(STORAGE_KEYS.STUDY_DOCUMENTS, JSON.stringify(docs));
    } catch (storageErr) {
      console.warn('localStorage quota warning for study documents (safely saved in IndexedDB):', storageErr);
    }

    // 3. Publish metadata + chunked PDF binary to Firebase Firestore so ALL student accounts see it live!
    let cloudResult: { synced: boolean; reason?: string } = { synced: false };
    try {
      cloudResult = await CloudSyncService.publishDocumentToCloud(doc, pdfBlob, onProgress);
    } catch (cloudErr: any) {
      console.warn('Cloud document publish notice:', cloudErr);
      cloudResult = { synced: false, reason: cloudErr?.message };
    }

    window.dispatchEvent(new CustomEvent('vact_documents_updated'));
    return { cloudSynced: cloudResult.synced, reason: cloudResult.reason };
  },

  async deleteDocument(id: string): Promise<void> {
    indexedDbDocumentsCache = indexedDbDocumentsCache.filter((d) => d.id !== id);
    cloudDocumentsCache = cloudDocumentsCache.filter((d) => d.id !== id);
    try {
      const deletedDocIds = this.getDeletedDocIds();
      if (!deletedDocIds.includes(id)) {
        deletedDocIds.push(id);
        localStorage.setItem(STORAGE_KEYS.DELETED_DOCS, JSON.stringify(deletedDocIds));
      }
    } catch {}
    try {
      await IndexedDbStorage.deleteDocument(id);
    } catch (e) {
      console.warn('IndexedDB delete error:', e);
    }
    try {
      const docs = this.getDocuments().filter((d) => d.id !== id);
      localStorage.setItem(STORAGE_KEYS.STUDY_DOCUMENTS, JSON.stringify(docs));
    } catch (e) {
      console.warn('localStorage delete error:', e);
    }
    CloudSyncService.deleteDocumentFromCloud(id).catch((err) => {
      console.warn('Cloud document delete notice:', err);
    });
    window.dispatchEvent(new CustomEvent('vact_documents_updated'));
  },

  async getDocumentPdf(id: string): Promise<string | null> {
    // 1. Check inline pdfDataUrl
    const local = this.getDocuments().find(d => d.id === id);
    if (local && local.pdfDataUrl) return local.pdfDataUrl;

    // 2. Check fast local IndexedDB cache
    const localIdbUrl = await IndexedDbStorage.getPdfDataUrl(id);
    if (localIdbUrl) return localIdbUrl;

    // 3. Stream chunked PDF from Firebase Firestore (for students opening Admin's 3D books on any device!)
    try {
      const cloudBlob = await CloudSyncService.fetchCloudPdfBlob(id);
      if (cloudBlob && cloudBlob.size > 0) {
        if (local) {
          await IndexedDbStorage.saveFullDocument(local, cloudBlob);
          return await IndexedDbStorage.getPdfDataUrl(id);
        }
        return URL.createObjectURL(cloudBlob);
      }
    } catch (err) {
      console.warn('Cloud PDF stream fallback notice:', err);
    }
    return null;
  },

  incrementDocumentReadCount(id: string): void {
    try {
      const docs = this.getDocuments();
      const doc = docs.find((d) => d.id === id);
      if (doc) {
        doc.readCount = (doc.readCount || 0) + 1;
        localStorage.setItem(STORAGE_KEYS.STUDY_DOCUMENTS, JSON.stringify(docs));
      }
    } catch (e) {
      console.warn('Increment read count error:', e);
    }
  },

  // --- Real-time Daily Attendance & Study Streak Tracking ---
  getTodayDateString(): string {
    return toVietnamDateString(Date.now());
  },

  recordDailyPresence(user: User | null | undefined, activityLabel?: string): DailyAttendanceRecord | null {
    if (!user || !user.id || user.role === 'admin' || user.isGuest) return null;
    const todayStr = this.getTodayDateString();
    const recordId = `${user.id}_${todayStr}`;
    const allRecords: DailyAttendanceRecord[] = this.getRawAttendanceRecords();
    const existingIdx = allRecords.findIndex((r) => r.id === recordId);

    let record: DailyAttendanceRecord;
    if (existingIdx >= 0) {
      record = {
        ...allRecords[existingIdx],
        userName: user.name || allRecords[existingIdx].userName,
        userEmail: user.email || allRecords[existingIdx].userEmail,
        userSchool: user.school || allRecords[existingIdx].userSchool,
        attended: true,
        lastActiveAt: Date.now(),
      };
      allRecords[existingIdx] = record;
    } else {
      record = {
        id: recordId,
        date: todayStr,
        userId: user.id,
        userName: user.name || 'Thí sinh',
        userEmail: user.email || '',
        userSchool: user.school || '',
        examsCompletedCount: 0,
        examTitles: activityLabel ? [activityLabel] : [],
        totalScoreAccumulated: 0,
        totalTimeSpentSeconds: 0,
        attended: true,
        lastActiveAt: Date.now(),
      };
      allRecords.push(record);
    }

    try {
      localStorage.setItem(STORAGE_KEYS.ATTENDANCE, JSON.stringify(allRecords));
    } catch {}
    CloudSyncService.saveAttendancePresenceToCloud(record).catch(() => {});
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('vact_attendance_updated'));
    }
    return record;
  },

  recordAttendance(
    userId: string,
    userName: string,
    userEmail: string,
    userSchool: string,
    examTitle: string,
    score: number,
    timeSpentSeconds: number
  ): DailyAttendanceRecord {
    const todayStr = this.getTodayDateString();
    const recordId = `${userId}_${todayStr}`;
    const allRecords: DailyAttendanceRecord[] = this.getRawAttendanceRecords();

    const existingIdx = allRecords.findIndex((r) => r.id === recordId);
    let record: DailyAttendanceRecord;

    if (existingIdx >= 0) {
      record = { ...allRecords[existingIdx] };
      record.examsCompletedCount = (record.examsCompletedCount || 0) + 1;
      if (!record.examTitles) record.examTitles = [];
      if (examTitle && !record.examTitles.includes(examTitle)) {
        record.examTitles = [...record.examTitles, examTitle];
      }
      record.totalScoreAccumulated = (record.totalScoreAccumulated || 0) + score;
      record.totalTimeSpentSeconds = (record.totalTimeSpentSeconds || 0) + timeSpentSeconds;
      record.attended = true;
      record.lastActiveAt = Date.now();
      allRecords[existingIdx] = record;
    } else {
      record = {
        id: recordId,
        date: todayStr,
        userId,
        userName,
        userEmail,
        userSchool,
        examsCompletedCount: 1,
        examTitles: examTitle ? [examTitle] : [],
        totalScoreAccumulated: score,
        totalTimeSpentSeconds: timeSpentSeconds,
        attended: true,
        lastActiveAt: Date.now(),
      };
      allRecords.push(record);
    }

    try {
      localStorage.setItem(STORAGE_KEYS.ATTENDANCE, JSON.stringify(allRecords));
    } catch {}
    CloudSyncService.saveAttendancePresenceToCloud(record).catch(() => {});
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('vact_attendance_updated'));
    }
    return record;
  },

  getRawAttendanceRecords(): DailyAttendanceRecord[] {
    let local: DailyAttendanceRecord[] = [];
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.ATTENDANCE);
      local = raw ? JSON.parse(raw) : [];
    } catch {
      local = [];
    }
    const merged = new Map<string, DailyAttendanceRecord>();
    for (const r of cloudAttendanceCache) {
      if (r && r.id) merged.set(r.id, r);
    }
    for (const r of local) {
      if (!r || !r.id) continue;
      const existing = merged.get(r.id);
      if (!existing) {
        merged.set(r.id, r);
      } else {
        merged.set(r.id, {
          ...existing,
          ...r,
          userEmail: r.userEmail || existing.userEmail,
          examsCompletedCount: Math.max(existing.examsCompletedCount || 0, r.examsCompletedCount || 0),
          lastActiveAt: Math.max(existing.lastActiveAt || 0, r.lastActiveAt || 0),
          examTitles: Array.from(new Set([...(existing.examTitles || []), ...(r.examTitles || [])])),
          attended: Boolean(existing.attended || r.attended),
        });
      }
    }
    return Array.from(merged.values());
  },

  getDailyAttendance(dateStr?: string): DailyAttendanceRecord[] {
    const targetDate = dateStr || this.getTodayDateString();
    return this.getRawAttendanceRecords().filter((r) => (r.date || r.dateStr) === targetDate);
  },

  getUnifiedAttendanceRows(dateStr?: string): UnifiedAttendanceRow[] {
    const targetDate = dateStr || this.getTodayDateString();
    return buildUnifiedAttendanceRows({
      users: this.getUsers(),
      attempts: this.getAttempts(),
      attendanceRecords: this.getRawAttendanceRecords(),
      dateStr: targetDate,
    });
  },

  getAllUsersAttendance(
    dateStr?: string
  ): { user: User; record?: DailyAttendanceRecord; attended: boolean; status?: 'completed' | 'active' | 'absent'; examsCompletedCount?: number }[] {
    return this.getUnifiedAttendanceRows(dateStr).map((row) => ({
      user: row.user,
      record: row.record || undefined,
      attended: row.attended,
      status: row.status,
      examsCompletedCount: row.examsCompletedCount,
    }));
  },

  getUserAttendanceStreak(userId: string): number {
    const activeDates: string[] = [];
    for (const r of this.getRawAttendanceRecords()) {
      if (r.userId === userId && (r.attended || r.examsCompletedCount > 0)) {
        const d = r.date || r.dateStr;
        if (d) activeDates.push(d);
      }
    }
    for (const att of this.getAttempts()) {
      if (att.userId === userId && att.submittedAt) {
        activeDates.push(toVietnamDateString(att.submittedAt));
      }
    }
    return computeAttendanceStreak(activeDates, this.getTodayDateString());
  },

  getUserAttendanceHistory(userId: string): DailyAttendanceRecord[] {
    const records = this.getRawAttendanceRecords().filter((r) => r.userId === userId);
    const byDate = new Map<string, DailyAttendanceRecord>();
    for (const r of records) {
      const d = r.date || r.dateStr || '';
      if (d) byDate.set(d, r);
    }
    for (const att of this.getAttempts()) {
      if (att.userId !== userId || !att.submittedAt) continue;
      const d = toVietnamDateString(att.submittedAt);
      const prev = byDate.get(d);
      if (prev) {
        const titles = new Set(prev.examTitles || []);
        if (att.examTitle) titles.add(att.examTitle);
        byDate.set(d, {
          ...prev,
          attended: true,
          examsCompletedCount: Math.max(prev.examsCompletedCount || 0, 1),
          examTitles: Array.from(titles),
          lastActiveAt: Math.max(prev.lastActiveAt || 0, att.submittedAt),
        });
      } else {
        byDate.set(d, {
          id: `${userId}_${d}`,
          date: d,
          userId,
          userName: att.userName,
          userEmail: att.userEmail,
          userSchool: att.userSchool,
          attended: true,
          examsCompletedCount: 1,
          examTitles: att.examTitle ? [att.examTitle] : [],
          totalScoreAccumulated: att.score,
          totalTimeSpentSeconds: att.timeSpentSeconds,
          lastActiveAt: att.submittedAt,
        });
      }
    }
    return Array.from(byDate.values()).sort((a, b) => b.date.localeCompare(a.date));
  },

  sendStudyReminder(adminEmail: string, targetUserId: string, customMessage?: string): ExamNotification {
    const users = this.getUsers();
    const targetUser = users.find((u) => u.id === targetUserId);
    const recipientEmail = targetUser?.email || 'thptqg2027@edu.vn';

    const message = customMessage || `[NHẮC NHỞ HỌC TẬP & ĐIỂM DANH HẰNG NGÀY - THPTQG 2027]
Chào bạn ${targetUser?.name || 'thí sinh'},
Hôm nay bạn chưa hoàn thành bài thi thử nào trên hệ thống. Kỳ thi THPT Quốc Gia & ĐGNL V-ACT 2027 đang đến rất gần!
Hãy dành 15-30 phút làm ngay 1 bài thi hoặc luyện tập chuyên đề để duy trì chuỗi học tập và điểm danh ngày hôm nay nhé! Cố lên bạn!`;

    const notif: ExamNotification = {
      id: 'notif-reminder-' + Date.now(),
      examId: 'daily-reminder',
      examTitle: 'Nhắc Nhở Điểm Danh Học Tập Hằng Ngày 2027',
      examType: 'practice',
      timeMinutes: 45,
      subject: 'Toàn Diện',
      category: 'thptqg',
      scheduledTimeStr: 'Hôm nay',
      recipientEmails: [recipientEmail],
      recipientCount: 1,
      message,
      sentAt: Date.now(),
      status: 'delivered',
    };

    const notifs = this.getNotifications();
    notifs.unshift(notif);
    localStorage.setItem(STORAGE_KEYS.NOTIFICATIONS, JSON.stringify(notifs));
    window.dispatchEvent(new CustomEvent('vact_notifications_updated'));
    return notif;
  },

  // --- Dynamic Exam Countdown Calendar & Schedules (Admin Controlled) ---
  getExamSchedules(): ExamScheduleItem[] {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.EXAM_SCHEDULES);
      return raw ? JSON.parse(raw) : DEFAULT_EXAM_SCHEDULES;
    } catch {
      return DEFAULT_EXAM_SCHEDULES;
    }
  },

  saveExamSchedules(schedules: ExamScheduleItem[]): void {
    localStorage.setItem(STORAGE_KEYS.EXAM_SCHEDULES, JSON.stringify(schedules));
    CloudSyncService.saveSchedulesToCloud(schedules).catch(() => {});
    window.dispatchEvent(new CustomEvent('vact_exam_schedules_updated'));
  },

  updateExamSchedule(id: string, updates: Partial<ExamScheduleItem>): void {
    const list = this.getExamSchedules();
    const idx = list.findIndex((s) => s.id === id);
    if (idx >= 0) {
      list[idx] = { ...list[idx], ...updates };
      this.saveExamSchedules(list);
    }
  },

  addExamSchedule(schedule: ExamScheduleItem): void {
    const list = this.getExamSchedules();
    list.push(schedule);
    this.saveExamSchedules(list);
  },

  deleteExamSchedule(id: string): void {
    const list = this.getExamSchedules().filter((s) => s.id !== id);
    this.saveExamSchedules(list);
  },

  // --- Environment Variables & External Integration Config ---
  getEnvConfig(): EnvConfig {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.ENV_CONFIG);
      return raw ? { ...DEFAULT_ENV_CONFIG, ...JSON.parse(raw) } : DEFAULT_ENV_CONFIG;
    } catch {
      return DEFAULT_ENV_CONFIG;
    }
  },

  saveEnvConfig(config: EnvConfig): void {
    localStorage.setItem(STORAGE_KEYS.ENV_CONFIG, JSON.stringify(config));
    window.dispatchEvent(new CustomEvent('vact_env_config_updated'));
  },
};

// Initialize
StorageService.init();

