import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  query,
  where,
  limit,
  serverTimestamp,
  writeBatch,
  Unsubscribe,
} from 'firebase/firestore';
import {
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  updateProfile,
  sendPasswordResetEmail,
  signOut as firebaseSignOut,
  User as FirebaseUser,
} from 'firebase/auth';
import {
  db,
  auth,
  googleProvider,
  OperationType,
  handleFirestoreError,
  isBootstrappedAdminEmail,
  ACTIVE_FIREBASE_CONFIG,
} from './firebase';
import { DailyAttendanceRecord, Exam, ExamAttempt, ExamScheduleItem, StudyDocument, StudySessionRecord, User } from '../types';
import {
  sanitizeFirestoreId,
  sliceBase64IntoChunks,
  reassembleBase64Chunks,
  trimExamQuestionsToFirestoreBudget,
  encodeUserProfileDisplay,
  decodeUserProfileDisplay,
} from '../utils/pdfChunkUtils';

export const FIREBASE_PROJECT_ID = ACTIVE_FIREBASE_CONFIG.projectId || 'luyen-127fc';

export interface CloudSyncStatus {
  firebaseUid: string | null;
  firebaseEmail: string | null;
  emailVerified: boolean;
  isCloudAdmin: boolean;
}

export interface CloudCatalogMetrics {
  examsCount: number;
  documentsCount: number;
  connected: boolean;
  lastSyncedAt: number | null;
  lastError: string | null;
}

const cloudMetrics: CloudCatalogMetrics = {
  examsCount: 0,
  documentsCount: 0,
  connected: false,
  lastSyncedAt: null,
  lastError: null,
};

function notifyCloudMetricsUpdated() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('vact_cloud_metrics_updated', { detail: { ...cloudMetrics } }));
  }
}

/**
 * Recursively strips `undefined` values because Firestore rejects explicit `undefined` fields.
 */
function stripUndefinedDeep<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(value as Record<string, any>)) {
      if (v !== undefined) {
        out[k] = stripUndefinedDeep(v);
      }
    }
    return out as T;
  }
  return value;
}

/**
 * Converts a Blob or File into a raw base64 string (without data:... prefix).
 */
async function blobToBase64(blob: Blob): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = String(reader.result || '');
      const idx = res.indexOf('base64,');
      resolve(idx >= 0 ? res.slice(idx + 7) : res);
    };
    reader.onerror = () => reject(new Error('Không thể đọc dữ liệu tệp PDF để đồng bộ.'));
    reader.readAsDataURL(blob);
  });
}

/**
 * Converts raw base64 back into a native PDF Blob (fast fetch decoding).
 */
async function base64ToPdfBlob(base64: string): Promise<Blob> {
  const resp = await fetch(`data:application/pdf;base64,${base64}`);
  return await resp.blob();
}

export const CloudSyncService = {
  getProjectId(): string {
    return FIREBASE_PROJECT_ID;
  },

  getCloudMetrics(): CloudCatalogMetrics {
    return { ...cloudMetrics };
  },

  getCloudAuthStatus(): CloudSyncStatus {
    const u = auth.currentUser;
    const isAdminEmail = Boolean(u && isBootstrappedAdminEmail(u.email));
    const emailVerified = Boolean(u?.emailVerified);
    return {
      firebaseUid: u?.uid || null,
      firebaseEmail: u?.email || null,
      emailVerified,
      isCloudAdmin: Boolean(u && emailVerified && isAdminEmail),
    };
  },

  /**
   * Builds our app User object cleanly from any authenticated FirebaseUser (Google or Email/Password).
   * Admin role strictly requires a verified email matching PRIMARY_ADMIN_EMAIL.
   */
  buildAppUserFromFirebaseUser(
    fbUser: FirebaseUser,
    overrideName?: string,
    overrideSchool?: string
  ): User {
    const email = (fbUser.email || '').trim().toLowerCase();
    const isVerifiedAdmin = Boolean(fbUser.emailVerified && isBootstrappedAdminEmail(email));
    const defaultSchool = isVerifiedAdmin
      ? 'Ban Khảo Thí Quốc Gia THPTQG & V-ACT 2027'
      : 'Thí Sinh Ôn Thi 2027';
    const decoded = decodeUserProfileDisplay(fbUser.displayName, email, defaultSchool);
    const uid = sanitizeFirestoreId(fbUser.uid, 'user');
    return {
      id: uid,
      name: (overrideName || decoded.name || 'Thí Sinh 2027').slice(0, 120),
      email,
      school: (overrideSchool || decoded.school || defaultSchool).slice(0, 180),
      role: isVerifiedAdmin ? 'admin' : 'user',
      createdAt: Date.now(),
    };
  },

  /**
   * Syncs any authenticated Firebase user profile (Google or Email/Password) to Firestore
   * `/users/{uid}` and PII-isolated `/users/{uid}/private/profile`.
   */
  async syncVerifiedUserProfileToFirestore(
    fbUser: FirebaseUser,
    overrideName?: string,
    overrideSchool?: string
  ): Promise<User> {
    const appUser = this.buildAppUserFromFirebaseUser(fbUser, overrideName, overrideSchool);
    const uid = appUser.id;
    const userDocRef = doc(db, 'users', uid);

    try {
      const existingSnap = await getDoc(userDocRef);
      if (!existingSnap.exists()) {
        await setDoc(userDocRef, {
          uid,
          name: appUser.name,
          school: appUser.school,
          role: appUser.role,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        const existingData = existingSnap.data();
        const finalName = overrideName || existingData?.name || appUser.name;
        const finalSchool = overrideSchool || existingData?.school || appUser.school;
        appUser.name = finalName;
        appUser.school = finalSchool;
        await updateDoc(userDocRef, {
          name: finalName,
          school: finalSchool,
          updatedAt: serverTimestamp(),
        });
      }

      if (appUser.email) {
        const privateRef = doc(db, 'users', uid, 'private', 'profile');
        await setDoc(privateRef, {
          uid,
          email: appUser.email,
          updatedAt: serverTimestamp(),
        });
      }
    } catch (err) {
      console.warn('Firestore profile sync notice:', err);
    }

    return appUser;
  },

  /**
   * Google Sign-In via signInWithPopup + automatic Firestore profile sync (/users & /users/{uid}/private/profile).
   */
  async signInWithGoogle(): Promise<User> {
    const result = await signInWithPopup(auth, googleProvider);
    return await this.syncVerifiedUserProfileToFirestore(result.user);
  },

  /**
   * Cloud Email & Password Sign-In (works across all devices, browsers & Render).
   */
  async signInWithEmail(email: string, password: string): Promise<User> {
    const cleanEmail = email.trim().toLowerCase();
    const result = await signInWithEmailAndPassword(auth, cleanEmail, password);
    return await this.syncVerifiedUserProfileToFirestore(result.user);
  },

  /**
   * Cloud Email & Password Registration (persists account on Firebase Auth so students never lose their account across devices).
   */
  async registerWithEmail(params: {
    name: string;
    school: string;
    email: string;
    password: string;
  }): Promise<User> {
    const cleanEmail = params.email.trim().toLowerCase();
    const cleanName = params.name.trim().slice(0, 80) || 'Thí Sinh 2027';
    const cleanSchool = params.school.trim().slice(0, 120) || 'Thí Sinh Ôn Thi 2027';

    const result = await createUserWithEmailAndPassword(auth, cleanEmail, params.password);
    try {
      await updateProfile(result.user, {
        displayName: encodeUserProfileDisplay(cleanName, cleanSchool),
      });
    } catch (err) {
      console.warn('Firebase displayName update notice:', err);
    }
    return await this.syncVerifiedUserProfileToFirestore(result.user, cleanName, cleanSchool);
  },

  /**
   * Sends a Firebase Cloud password reset email.
   */
  async sendPasswordReset(email: string): Promise<void> {
    const cleanEmail = email.trim().toLowerCase();
    await sendPasswordResetEmail(auth, cleanEmail);
  },

  /**
   * Fetches real cloud-registered users for verified Admins (for Attendance / Notifications across devices).
   */
  async fetchCloudUsersForAdmin(): Promise<User[]> {
    const status = this.getCloudAuthStatus();
    if (!status.isCloudAdmin) return [];
    try {
      const snap = await getDocs(query(collection(db, 'users'), limit(200)));
      const users: User[] = [];
      snap.forEach((docSnap) => {
        const d = docSnap.data();
        users.push({
          id: d.uid || docSnap.id,
          name: d.name || 'Thí sinh',
          email: '',
          school: d.school || 'Thí Sinh Ôn Thi 2027',
          role: d.role === 'admin' ? 'admin' : 'user',
          createdAt: d.createdAt?.toMillis ? d.createdAt.toMillis() : Date.now(),
        });
      });
      return users;
    } catch (err) {
      console.warn('Cloud users fetch notice:', err);
      return [];
    }
  },

  async signOutCloud(): Promise<void> {
    try {
      await firebaseSignOut(auth);
    } catch {
      // Ignore if not signed into Firebase Auth
    }
  },

  // ==================== EXAMS CLOUD SYNC ====================

  subscribePublicExams(onUpdate: (exams: Exam[]) => void): Unsubscribe {
    const path = 'exams';
    const q = query(
      collection(db, path),
      where('visibility', '==', 'public'),
      limit(120)
    );
    return onSnapshot(
      q,
      (snap) => {
        const list: Exam[] = [];
        snap.forEach((docSnap) => {
          const d = docSnap.data();
          list.push({
            id: d.id || docSnap.id,
            title: d.title || 'Đề Thi',
            category: d.category || 'thptqg',
            subject: d.subject || 'Toán',
            examType: d.examType || 'practice',
            timeMinutes: typeof d.timeMinutes === 'number' ? d.timeMinutes : 50,
            totalPoints: typeof d.totalPoints === 'number' ? d.totalPoints : 10,
            description: d.description || '',
            questions: Array.isArray(d.questions) ? d.questions : [],
            createdBy: d.createdBy || 'Quản Trị Viên',
            createdAt: typeof d.createdAtMs === 'number' ? d.createdAtMs : Date.now(),
          });
        });
        list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
        cloudMetrics.examsCount = list.length;
        cloudMetrics.connected = true;
        cloudMetrics.lastSyncedAt = Date.now();
        cloudMetrics.lastError = null;
        notifyCloudMetricsUpdated();
        onUpdate(list);
      },
      (error) => {
        console.warn('Cloud exams subscription warning:', error?.message);
        cloudMetrics.lastError = error?.message || 'Lỗi kết nối Firestore (exams)';
        notifyCloudMetricsUpdated();
        try {
          handleFirestoreError(error, OperationType.LIST, path);
        } catch {
          // Keep app operational offline without crashing UI
        }
      }
    );
  },

  async publishExamToCloud(exam: Exam): Promise<{ synced: boolean; reason?: string }> {
    const status = this.getCloudAuthStatus();
    if (!status.isCloudAdmin || !status.firebaseUid) {
      return { synced: false, reason: 'Chưa đăng nhập Google Quản Trị Viên để đồng bộ lên đám mây.' };
    }

    const examId = sanitizeFirestoreId(exam.id, 'exam');
    const examPath = `exams/${examId}`;
    const docRef = doc(db, 'exams', examId);

    const rawQuestions = stripUndefinedDeep((exam.questions || []).slice(0, 150));
    const { questions: sanitizedQuestions } = trimExamQuestionsToFirestoreBudget(rawQuestions);
    const category = ['thptqg', 'vact', 'hsg', 'practice_quiz'].includes(exam.category)
      ? exam.category
      : 'thptqg';
    const examType = exam.examType === 'official' ? 'official' : 'practice';

    const basePayload = {
      id: examId,
      title: String(exam.title || 'Đề Thi').slice(0, 300),
      category,
      subject: String(exam.subject || 'Toán').slice(0, 120),
      examType,
      timeMinutes: Math.max(0, Math.min(600, Number(exam.timeMinutes) || 0)),
      totalPoints: Math.max(0, Math.min(2000, Number(exam.totalPoints) || 10)),
      description: String(exam.description || '').slice(0, 2000),
      questions: sanitizedQuestions,
      visibility: 'public',
      createdByUid: status.firebaseUid,
      createdBy: String(exam.createdBy || status.firebaseEmail || 'Quản Trị Viên').slice(0, 150),
      createdAtMs: typeof exam.createdAt === 'number' ? exam.createdAt : Date.now(),
      updatedAt: serverTimestamp(),
    };

    try {
      const existingSnap = await getDoc(docRef);
      if (existingSnap.exists()) {
        await updateDoc(docRef, {
          ...basePayload,
          createdByUid: existingSnap.data()?.createdByUid || status.firebaseUid,
          createdAt: existingSnap.data()?.createdAt,
        });
      } else {
        await setDoc(docRef, {
          ...basePayload,
          createdAt: serverTimestamp(),
        });
      }
      return { synced: true };
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, examPath);
    }
  },

  async deleteExamFromCloud(examId: string): Promise<boolean> {
    const status = this.getCloudAuthStatus();
    if (!status.isCloudAdmin) return false;
    const safeId = sanitizeFirestoreId(examId, 'exam');
    const examPath = `exams/${safeId}`;
    try {
      await deleteDoc(doc(db, 'exams', safeId));
      return true;
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, examPath);
    }
  },

  // ==================== 3D E-BOOKS & CHUNKED PDF CLOUD SYNC ====================

  subscribePublicDocuments(onUpdate: (docs: StudyDocument[]) => void): Unsubscribe {
    const path = 'documents';
    const q = query(
      collection(db, path),
      where('visibility', '==', 'public'),
      limit(120)
    );
    return onSnapshot(
      q,
      (snap) => {
        const list: StudyDocument[] = [];
        snap.forEach((docSnap) => {
          const d = docSnap.data();
          list.push({
            id: d.id || docSnap.id,
            title: d.title || 'Tài Liệu Ôn Thi',
            subject: d.subject || 'Toán',
            category: d.category || 'ebook',
            author: d.author || 'Quản Trị Viên',
            description: d.description || '',
            coverImageUrl: d.coverImageUrl || 'https://images.unsplash.com/photo-1544716278-ca5e3f4abd8c?auto=format&fit=crop&w=600&q=80',
            fileType: d.fileType || 'pdf',
            fileSizeMb: typeof d.fileSizeMb === 'number' ? d.fileSizeMb : 1,
            totalPageCount: typeof d.totalPageCount === 'number' ? d.totalPageCount : 1,
            totalPages: typeof d.totalPages === 'number' ? d.totalPages : (d.totalPageCount || 1),
            outline: Array.isArray(d.outline) ? d.outline : [],
            pages: Array.isArray(d.pages) ? d.pages : [],
            readCount: typeof d.readCount === 'number' ? d.readCount : 1,
            uploadedBy: d.uploadedBy || 'Quản Trị Viên',
            createdAt: typeof d.createdAtMs === 'number' ? d.createdAtMs : Date.now(),
          });
        });
        list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
        cloudMetrics.documentsCount = list.length;
        cloudMetrics.connected = true;
        cloudMetrics.lastSyncedAt = Date.now();
        cloudMetrics.lastError = null;
        notifyCloudMetricsUpdated();
        onUpdate(list);
      },
      (error) => {
        console.warn('Cloud documents subscription warning:', error?.message);
        cloudMetrics.lastError = error?.message || 'Lỗi kết nối Firestore (documents)';
        notifyCloudMetricsUpdated();
        try {
          handleFirestoreError(error, OperationType.LIST, path);
        } catch {
          // Keep app operational offline
        }
      }
    );
  },

  /**
   * Explicitly pulls latest public exams and 3D E-Books from Firestore right now
   * (useful on Render or after Admin finishes pushing data from AI Studio).
   */
  async fetchCloudCatalogNow(): Promise<{ exams: Exam[]; documents: StudyDocument[] }> {
    const [examsSnap, docsSnap] = await Promise.all([
      getDocs(query(collection(db, 'exams'), where('visibility', '==', 'public'), limit(120))),
      getDocs(query(collection(db, 'documents'), where('visibility', '==', 'public'), limit(120))),
    ]);

    const exams: Exam[] = [];
    examsSnap.forEach((docSnap) => {
      const d = docSnap.data();
      exams.push({
        id: d.id || docSnap.id,
        title: d.title || 'Đề Thi',
        category: d.category || 'thptqg',
        subject: d.subject || 'Toán',
        examType: d.examType || 'practice',
        timeMinutes: typeof d.timeMinutes === 'number' ? d.timeMinutes : 50,
        totalPoints: typeof d.totalPoints === 'number' ? d.totalPoints : 10,
        description: d.description || '',
        questions: Array.isArray(d.questions) ? d.questions : [],
        createdBy: d.createdBy || 'Quản Trị Viên',
        createdAt: typeof d.createdAtMs === 'number' ? d.createdAtMs : Date.now(),
      });
    });
    exams.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

    const documents: StudyDocument[] = [];
    docsSnap.forEach((docSnap) => {
      const d = docSnap.data();
      documents.push({
        id: d.id || docSnap.id,
        title: d.title || 'Tài Liệu Ôn Thi',
        subject: d.subject || 'Toán',
        category: d.category || 'ebook',
        author: d.author || 'Quản Trị Viên',
        description: d.description || '',
        coverImageUrl: d.coverImageUrl || 'https://images.unsplash.com/photo-1544716278-ca5e3f4abd8c?auto=format&fit=crop&w=600&q=80',
        fileType: d.fileType || 'pdf',
        fileSizeMb: typeof d.fileSizeMb === 'number' ? d.fileSizeMb : 1,
        totalPageCount: typeof d.totalPageCount === 'number' ? d.totalPageCount : 1,
        totalPages: typeof d.totalPages === 'number' ? d.totalPages : (d.totalPageCount || 1),
        outline: Array.isArray(d.outline) ? d.outline : [],
        pages: Array.isArray(d.pages) ? d.pages : [],
        readCount: typeof d.readCount === 'number' ? d.readCount : 1,
        uploadedBy: d.uploadedBy || 'Quản Trị Viên',
        createdAt: typeof d.createdAtMs === 'number' ? d.createdAtMs : Date.now(),
      });
    });
    documents.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

    cloudMetrics.examsCount = exams.length;
    cloudMetrics.documentsCount = documents.length;
    cloudMetrics.connected = true;
    cloudMetrics.lastSyncedAt = Date.now();
    cloudMetrics.lastError = null;
    notifyCloudMetricsUpdated();

    return { exams, documents };
  },

  async publishDocumentToCloud(
    studyDoc: StudyDocument,
    pdfBlob?: Blob | null,
    onProgress?: (percent: number, label: string) => void
  ): Promise<{ synced: boolean; chunkCount: number; reason?: string }> {
    const status = this.getCloudAuthStatus();
    if (!status.isCloudAdmin || !status.firebaseUid) {
      return {
        synced: false,
        chunkCount: 0,
        reason: 'Chưa đăng nhập Google Quản Trị Viên để đồng bộ sách 3D lên đám mây.',
      };
    }

    const docId = sanitizeFirestoreId(studyDoc.id, 'doc');
    const docPath = `documents/${docId}`;
    const docRef = doc(db, 'documents', docId);

    let pdfChunks: string[] = [];
    if (pdfBlob && pdfBlob.size > 0) {
      onProgress?.(10, 'Đang chuẩn bị dữ liệu PDF cho đồng bộ đám mây...');
      const b64 = await blobToBase64(pdfBlob);
      pdfChunks = sliceBase64IntoChunks(b64);
      if (pdfChunks.length > 120) {
        throw new Error('Tệp PDF vượt quá giới hạn đồng bộ đám mây (~42MB). Vui lòng nén nhẹ file PDF rồi tải lên lại.');
      }
    } else if (studyDoc.pdfDataUrl && studyDoc.pdfDataUrl.includes('base64,')) {
      pdfChunks = sliceBase64IntoChunks(studyDoc.pdfDataUrl);
    }

    // Ensure cover image fits strictly within blueprint maxLength (200,000 chars)
    let safeCover = String(studyDoc.coverImageUrl || '');
    if (safeCover.length > 190000) {
      safeCover = 'https://images.unsplash.com/photo-1544716278-ca5e3f4abd8c?auto=format&fit=crop&w=600&q=80';
    }

    // Keep text fallback pages compact so parent doc stays well below 1 MiB
    const safePages = stripUndefinedDeep((studyDoc.pages || []).slice(0, 60)).map((p, idx) => ({
      pageNumber: typeof p.pageNumber === 'number' ? p.pageNumber : idx + 1,
      chapter: String(p.chapter || studyDoc.title || '').slice(0, 120),
      title: String(p.title || `Trang ${idx + 1}`).slice(0, 140),
      content: String(p.content || '').slice(0, 3500),
    }));

    const safeOutline = stripUndefinedDeep((studyDoc.outline || []).slice(0, 100)).map((o) => ({
      title: String(o.title || '').slice(0, 140),
      pageNumber: Number(o.pageNumber) || 1,
    }));

    const category = ['ebook', 'quick_formula', 'past_paper', 'essay_guide', 'theory'].includes(studyDoc.category)
      ? studyDoc.category
      : 'ebook';
    const fileType = ['pdf', 'docx', 'markdown', 'text'].includes(studyDoc.fileType || '')
      ? studyDoc.fileType!
      : 'pdf';

    const parentPayload = {
      id: docId,
      title: String(studyDoc.title || 'Tài Liệu').slice(0, 300),
      subject: String(studyDoc.subject || 'Toán').slice(0, 120),
      category,
      author: String(studyDoc.author || 'Quản Trị Viên').slice(0, 160),
      description: String(studyDoc.description || '').slice(0, 2000),
      coverImageUrl: safeCover,
      fileType,
      fileSizeMb: Math.max(0, Math.min(500, Number(studyDoc.fileSizeMb) || 1)),
      totalPageCount: Math.max(1, Math.min(5000, Number(studyDoc.totalPageCount || studyDoc.totalPages) || 1)),
      totalPages: Math.max(1, Math.min(5000, Number(studyDoc.totalPages || studyDoc.totalPageCount) || 1)),
      outline: safeOutline,
      pages: safePages,
      hasCloudPdf: pdfChunks.length > 0,
      pdfChunkCount: pdfChunks.length,
      readCount: Math.max(0, Number(studyDoc.readCount) || 1),
      visibility: 'public',
      uploadedByUid: status.firebaseUid,
      uploadedBy: String(studyDoc.uploadedBy || status.firebaseEmail || 'Quản Trị Viên').slice(0, 160),
      createdAtMs: typeof studyDoc.createdAt === 'number' ? studyDoc.createdAt : Date.now(),
      updatedAt: serverTimestamp(),
    };

    try {
      onProgress?.(25, 'Đang lưu thông tin sách lên máy chủ đám mây...');
      const existingSnap = await getDoc(docRef);
      const existingAlreadyHasAllChunks =
        existingSnap.exists() &&
        existingSnap.data()?.hasCloudPdf === true &&
        existingSnap.data()?.pdfChunkCount === pdfChunks.length &&
        pdfChunks.length > 0;

      if (existingSnap.exists()) {
        await updateDoc(docRef, {
          ...parentPayload,
          uploadedByUid: existingSnap.data()?.uploadedByUid || status.firebaseUid,
          createdAt: existingSnap.data()?.createdAt,
        });
      } else {
        await setDoc(docRef, {
          ...parentPayload,
          createdAt: serverTimestamp(),
        });
      }

      // Upload PDF chunks in parallel batches of 3 (preserving immutable createdAt if chunk already exists!)
      if (pdfChunks.length > 0 && !existingAlreadyHasAllChunks) {
        const BATCH_CONCURRENCY = 3;
        for (let i = 0; i < pdfChunks.length; i += BATCH_CONCURRENCY) {
          const slice = pdfChunks.slice(i, i + BATCH_CONCURRENCY);
          await Promise.all(
            slice.map(async (chunkData, offset) => {
              const idx = i + offset;
              const chunkId = `chunk_${String(idx).padStart(4, '0')}`;
              const chunkRef = doc(db, 'documents', docId, 'pdfChunks', chunkId);
              const existingChunk = await getDoc(chunkRef);
              if (existingChunk.exists()) {
                await updateDoc(chunkRef, {
                  docId,
                  chunkIndex: idx,
                  totalChunks: pdfChunks.length,
                  data: chunkData,
                  visibility: 'public',
                  uploadedByUid: existingChunk.data()?.uploadedByUid || status.firebaseUid,
                  createdAt: existingChunk.data()?.createdAt,
                });
              } else {
                await setDoc(chunkRef, {
                  docId,
                  chunkIndex: idx,
                  totalChunks: pdfChunks.length,
                  data: chunkData,
                  visibility: 'public',
                  uploadedByUid: status.firebaseUid,
                  createdAt: serverTimestamp(),
                });
              }
            })
          );
          const pct = Math.min(95, 25 + Math.round(((i + slice.length) / pdfChunks.length) * 70));
          onProgress?.(pct, `Đang đồng bộ sách 3D lên đám mây (${Math.min(i + slice.length, pdfChunks.length)}/${pdfChunks.length} phần)...`);
        }
      }

      onProgress?.(100, 'Đã đồng bộ sách 3D lên đám mây cho toàn bộ thí sinh!');
      return { synced: true, chunkCount: pdfChunks.length };
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, docPath);
    }
  },

  /**
   * Downloads chunked PDF binary from Firestore so ANY student on ANY device can open Admin's 3D E-Book!
   */
  async fetchCloudPdfBlob(docId: string): Promise<Blob | null> {
    const safeId = sanitizeFirestoreId(docId, 'doc');
    const chunksPath = `documents/${safeId}/pdfChunks`;
    try {
      const q = query(
        collection(db, 'documents', safeId, 'pdfChunks'),
        where('visibility', '==', 'public'),
        limit(120)
      );
      const snap = await getDocs(q);
      if (snap.empty) return null;

      const chunks: Array<{ chunkIndex: number; data: string }> = [];
      snap.forEach((docSnap) => {
        const d = docSnap.data();
        if (typeof d.data === 'string' && typeof d.chunkIndex === 'number') {
          chunks.push({ chunkIndex: d.chunkIndex, data: d.data });
        }
      });

      if (chunks.length === 0) return null;
      const fullBase64 = reassembleBase64Chunks(chunks);
      if (!fullBase64) return null;
      return await base64ToPdfBlob(fullBase64);
    } catch (error) {
      console.warn('Cloud PDF fetch notice:', error);
      return null;
    }
  },

  async deleteDocumentFromCloud(docId: string): Promise<boolean> {
    const status = this.getCloudAuthStatus();
    if (!status.isCloudAdmin) return false;
    const safeId = sanitizeFirestoreId(docId, 'doc');
    const docPath = `documents/${safeId}`;
    try {
      // Delete chunks subcollection first
      const chunksSnap = await getDocs(
        query(collection(db, 'documents', safeId, 'pdfChunks'), limit(120))
      );
      if (!chunksSnap.empty) {
        const batch = writeBatch(db);
        chunksSnap.forEach((c) => batch.delete(c.ref));
        await batch.commit();
      }
      await deleteDoc(doc(db, 'documents', safeId));
      return true;
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, docPath);
    }
  },

  // ==================== ATTEMPTS & SCHEDULES CLOUD SYNC ====================

  subscribePublicAttempts(onUpdate: (attempts: ExamAttempt[]) => void): Unsubscribe {
    const path = 'attempts';
    const q = query(
      collection(db, path),
      where('isPublicLeaderboard', '==', true),
      limit(150)
    );
    return onSnapshot(
      q,
      (snap) => {
        const list: ExamAttempt[] = [];
        snap.forEach((docSnap) => {
          const d = docSnap.data();
          list.push({
            id: d.id || docSnap.id,
            examId: d.examId || '',
            examTitle: d.examTitle || '',
            examType: d.examType || 'practice',
            category: d.category || 'thptqg',
            subject: d.subject || '',
            userId: d.userId || '',
            userName: d.userName || 'Thí sinh',
            userEmail: '',
            userSchool: d.userSchool || '',
            score: Number(d.score) || 0,
            scaledScore: Number(d.score) || 0,
            maxScore: Number(d.maxScore) || 10,
            rawScore: Number(d.rawScore) || 0,
            maxPossibleScore: Number(d.maxPossibleScore) || 10,
            timeSpentSeconds: Number(d.timeSpentSeconds) || 0,
            submittedAt: Number(d.submittedAt) || Date.now(),
            answers: {},
            breakdown: [],
            officialLeaderboardUnlockAt: Number(d.officialLeaderboardUnlockAt) || 0,
            hasEssay: Boolean(d.hasEssay),
            essayCount: Number(d.essayCount) || 0,
            hasFullDetails: false,
          });
        });
        list.sort((a, b) => b.submittedAt - a.submittedAt);
        onUpdate(list);
      },
      (error) => {
        console.warn('Cloud attempts subscription warning:', error?.message);
      }
    );
  },

  async fetchAllAttemptsForAdmin(): Promise<ExamAttempt[]> {
    const status = this.getCloudAuthStatus();
    if (!status.isCloudAdmin) return [];
    try {
      const snap = await getDocs(query(collection(db, 'attempts'), limit(500)));
      const list: ExamAttempt[] = [];
      snap.forEach((docSnap) => {
        const d = docSnap.data();
        list.push({
          id: d.id || docSnap.id,
          examId: d.examId || '',
          examTitle: d.examTitle || '',
          examType: d.examType || 'practice',
          category: d.category || 'thptqg',
          subject: d.subject || '',
          userId: d.userId || '',
          userName: d.userName || 'Thí sinh',
          userEmail: '',
          userSchool: d.userSchool || '',
          score: Number(d.score) || 0,
          scaledScore: Number(d.score) || 0,
          maxScore: Number(d.maxScore) || 10,
          rawScore: Number(d.rawScore) || 0,
          maxPossibleScore: Number(d.maxPossibleScore) || 10,
          timeSpentSeconds: Number(d.timeSpentSeconds) || 0,
          submittedAt: Number(d.submittedAt) || Date.now(),
          answers: {},
          breakdown: [],
          officialLeaderboardUnlockAt: Number(d.officialLeaderboardUnlockAt) || 0,
          hasEssay: Boolean(d.hasEssay),
          essayCount: Number(d.essayCount) || 0,
          hasFullDetails: false,
        });
      });
      list.sort((a, b) => b.submittedAt - a.submittedAt);
      return list;
    } catch (error) {
      console.warn('Admin fetchAllAttempts warning:', error);
      return [];
    }
  },

  async fetchAttemptDetailsFromCloud(
    attemptId: string
  ): Promise<{ answers: ExamAttempt['answers']; breakdown: ExamAttempt['breakdown']; imagesTruncated?: boolean } | null> {
    if (!attemptId) return null;
    const safeId = sanitizeFirestoreId(attemptId, 'att');
    try {
      const snap = await getDoc(doc(db, 'attempts', safeId, 'details', 'submission'));
      if (!snap.exists()) return null;
      const d = snap.data();
      if (!d || typeof d !== 'object') return null;
      return {
        answers: (d.answers && typeof d.answers === 'object' ? d.answers : {}) as ExamAttempt['answers'],
        breakdown: (Array.isArray(d.breakdown) ? d.breakdown : []) as ExamAttempt['breakdown'],
        imagesTruncated: Boolean(d.imagesTruncated),
      };
    } catch (err: any) {
      console.warn('fetchAttemptDetailsFromCloud notice:', err?.message || err);
      return null;
    }
  },

  async saveAttemptToCloud(attempt: ExamAttempt): Promise<boolean> {
    const fbUser = auth.currentUser;
    if (!fbUser) return false;
    const attemptId = sanitizeFirestoreId(attempt.id, 'att');
    const examId = sanitizeFirestoreId(attempt.examId, 'exam');
    const path = `attempts/${attemptId}`;

    const stripUndefined = (val: any): any => {
      if (val === undefined) return undefined;
      if (val === null || typeof val !== 'object') return val;
      if (Array.isArray(val)) return val.map((item) => stripUndefined(item)).filter((item) => item !== undefined);
      const out: Record<string, any> = {};
      for (const [k, v] of Object.entries(val)) {
        const cleaned = stripUndefined(v);
        if (cleaned !== undefined) out[k] = cleaned;
      }
      return out;
    };

    const essayCount = (attempt.breakdown || []).filter((b) => b.type === 'essay').length;
    const hasEssay = Boolean(attempt.hasEssay || essayCount > 0);

    try {
      await setDoc(doc(db, 'attempts', attemptId), {
        id: attemptId,
        examId,
        examTitle: String(attempt.examTitle || 'Đề Thi').slice(0, 300),
        examType: attempt.examType === 'official' ? 'official' : 'practice',
        category: ['thptqg', 'vact', 'hsg', 'practice_quiz'].includes(attempt.category)
          ? attempt.category
          : 'thptqg',
        subject: String(attempt.subject || 'Tổng hợp').slice(0, 120),
        userId: fbUser.uid,
        userName: String(attempt.userName || fbUser.displayName || 'Thí sinh').slice(0, 120),
        userSchool: String(attempt.userSchool || '').slice(0, 180),
        score: Math.max(0, Math.min(2000, Number(attempt.score) || 0)),
        maxScore: Math.max(0, Math.min(2000, Number(attempt.maxScore) || 10)),
        rawScore: Number(attempt.rawScore) || 0,
        maxPossibleScore: Number(attempt.maxPossibleScore) || 10,
        timeSpentSeconds: Math.max(0, Math.min(86400, Number(attempt.timeSpentSeconds) || 0)),
        submittedAt: Number(attempt.submittedAt) || Date.now(),
        officialLeaderboardUnlockAt: Number(attempt.officialLeaderboardUnlockAt) || Date.now(),
        isPublicLeaderboard: true,
        hasEssay,
        essayCount,
        ...(typeof attempt.tabSwitchCount === 'number' && attempt.tabSwitchCount > 0
          ? { tabSwitchCount: Math.min(999, Math.max(0, Math.round(attempt.tabSwitchCount))) }
          : {}),
        createdAt: serverTimestamp(),
      });
    } catch (error) {
      // Retry without new optional fields in case deployed Firestore rules are an older version
      try {
        await setDoc(doc(db, 'attempts', attemptId), {
          id: attemptId,
          examId,
          examTitle: String(attempt.examTitle || 'Đề Thi').slice(0, 300),
          examType: attempt.examType === 'official' ? 'official' : 'practice',
          category: ['thptqg', 'vact', 'hsg', 'practice_quiz'].includes(attempt.category)
            ? attempt.category
            : 'thptqg',
          subject: String(attempt.subject || 'Tổng hợp').slice(0, 120),
          userId: fbUser.uid,
          userName: String(attempt.userName || fbUser.displayName || 'Thí sinh').slice(0, 120),
          userSchool: String(attempt.userSchool || '').slice(0, 180),
          score: Math.max(0, Math.min(2000, Number(attempt.score) || 0)),
          maxScore: Math.max(0, Math.min(2000, Number(attempt.maxScore) || 10)),
          rawScore: Number(attempt.rawScore) || 0,
          maxPossibleScore: Number(attempt.maxPossibleScore) || 10,
          timeSpentSeconds: Math.max(0, Math.min(86400, Number(attempt.timeSpentSeconds) || 0)),
          submittedAt: Number(attempt.submittedAt) || Date.now(),
          officialLeaderboardUnlockAt: Number(attempt.officialLeaderboardUnlockAt) || Date.now(),
          isPublicLeaderboard: true,
          createdAt: serverTimestamp(),
        });
      } catch (fallbackErr) {
        console.warn('Cloud attempt sync warning:', fallbackErr || error);
        try {
          handleFirestoreError(fallbackErr, OperationType.CREATE, path);
        } catch {
          return false;
        }
      }
    }

    // Save full MC + Essay submission details privately under /attempts/{id}/details/submission
    try {
      let cleanAnswers = stripUndefined(attempt.answers || {});
      let cleanBreakdown = stripUndefined((attempt.breakdown || []).slice(0, 200));
      let imagesTruncated = false;

      const estimateBytes = () =>
        JSON.stringify({ answers: cleanAnswers, breakdown: cleanBreakdown }).length;

      if (estimateBytes() > 750000) {
        imagesTruncated = true;
        const stripImage = (v: any): any => {
          if (v && typeof v === 'object' && !Array.isArray(v) && 'imageBase64' in v) {
            const copy = { ...v };
            delete copy.imageBase64;
            return copy;
          }
          return v;
        };
        const strippedAns: Record<string, any> = {};
        for (const [k, v] of Object.entries(cleanAnswers)) {
          strippedAns[k] = stripImage(v);
        }
        cleanAnswers = strippedAns;
        cleanBreakdown = cleanBreakdown.map((b: any) => ({
          ...b,
          userAnswer: stripImage(b?.userAnswer),
        }));
      }

      await setDoc(doc(db, 'attempts', attemptId, 'details', 'submission'), {
        attemptId,
        userId: fbUser.uid,
        answers: cleanAnswers,
        breakdown: cleanBreakdown,
        imagesTruncated,
        ...(attempt.questionTimings && Object.keys(attempt.questionTimings).length > 0
          ? { questionTimings: attempt.questionTimings }
          : {}),
        updatedAt: serverTimestamp(),
      });
    } catch (detailErr: any) {
      // Non-fatal: summary saved and full details remain permanently in local IndexedDB
      console.warn('Cloud attempt detail sync skipped:', detailErr?.message || detailErr);
    }

    return true;
  },

  async saveAttendancePresenceToCloud(record: DailyAttendanceRecord): Promise<boolean> {
    const fbUser = auth.currentUser;
    if (!fbUser) return false;
    const safeDate = String(record.date || '').match(/^\d{4}-\d{2}-\d{2}$/)
      ? record.date
      : '';
    if (!safeDate) return false;
    const recordId = sanitizeFirestoreId(`${fbUser.uid}_${safeDate}`, 'attrec');
    try {
      await setDoc(doc(db, 'attendance', recordId), {
        id: recordId,
        date: safeDate,
        userId: fbUser.uid,
        userName: String(record.userName || fbUser.displayName || 'Thí sinh').slice(0, 120),
        userSchool: String(record.userSchool || '').slice(0, 180),
        attended: Boolean(record.attended),
        examsCompletedCount: Math.max(0, Math.min(500, Number(record.examsCompletedCount) || 0)),
        examTitles: Array.isArray(record.examTitles)
          ? record.examTitles.map((t) => String(t).slice(0, 200)).slice(0, 100)
          : [],
        totalScoreAccumulated: Number(record.totalScoreAccumulated) || 0,
        totalTimeSpentSeconds: Number(record.totalTimeSpentSeconds) || 0,
        lastActiveAt: Number(record.lastActiveAt) || Date.now(),
        updatedAt: serverTimestamp(),
      });
      return true;
    } catch {
      // Non-fatal if attendance rules are not yet published in Firebase Console
      return false;
    }
  },

  async fetchAttendanceForAdmin(dateStr?: string): Promise<DailyAttendanceRecord[]> {
    const status = this.getCloudAuthStatus();
    if (!status.isCloudAdmin) return [];
    try {
      const q = dateStr
        ? query(collection(db, 'attendance'), where('date', '==', dateStr), limit(300))
        : query(collection(db, 'attendance'), limit(500));
      const snap = await getDocs(q);
      const list: DailyAttendanceRecord[] = [];
      snap.forEach((docSnap) => {
        const d = docSnap.data();
        list.push({
          id: d.id || docSnap.id,
          date: d.date || '',
          userId: d.userId || '',
          userName: d.userName || 'Thí sinh',
          userEmail: '',
          userSchool: d.userSchool || '',
          attended: Boolean(d.attended),
          examsCompletedCount: Number(d.examsCompletedCount) || 0,
          examTitles: Array.isArray(d.examTitles) ? d.examTitles : [],
          totalScoreAccumulated: Number(d.totalScoreAccumulated) || 0,
          totalTimeSpentSeconds: Number(d.totalTimeSpentSeconds) || 0,
          lastActiveAt: Number(d.lastActiveAt) || 0,
        });
      });
      return list;
    } catch {
      return [];
    }
  },

  subscribePublicSchedules(onUpdate: (schedules: ExamScheduleItem[]) => void): Unsubscribe {
    const path = 'schedules';
    const q = query(
      collection(db, path),
      where('visibility', '==', 'public'),
      limit(30)
    );
    return onSnapshot(
      q,
      (snap) => {
        if (snap.empty) return;
        const list: ExamScheduleItem[] = [];
        snap.forEach((docSnap) => {
          const d = docSnap.data();
          list.push({
            id: d.id || docSnap.id,
            name: d.name || '',
            shortName: d.shortName || '',
            targetDateTime: d.targetDateTime || '',
            description: d.description || '',
            colorScheme: (['amber', 'sky', 'rose', 'emerald', 'purple'].includes(d.color)
              ? d.color
              : 'amber') as ExamScheduleItem['colorScheme'],
            isActive: true,
          });
        });
        if (list.length > 0) onUpdate(list);
      },
      (error) => {
        console.warn('Cloud schedules subscription warning:', error?.message);
      }
    );
  },

  async saveSchedulesToCloud(schedules: ExamScheduleItem[]): Promise<boolean> {
    const status = this.getCloudAuthStatus();
    if (!status.isCloudAdmin || !status.firebaseUid) return false;
    try {
      for (const item of schedules.slice(0, 20)) {
        const schedId = sanitizeFirestoreId(item.id, 'sched');
        const ref = doc(db, 'schedules', schedId);
        const existingSnap = await getDoc(ref);
        const payload = {
          id: schedId,
          name: String(item.name || 'Kỳ thi').slice(0, 200),
          shortName: String(item.shortName || 'THI').slice(0, 50),
          targetDateTime: String(item.targetDateTime || '').slice(0, 64),
          description: String(item.description || '').slice(0, 500),
          color: String(item.colorScheme || 'amber').slice(0, 40),
          visibility: 'public',
          updatedByUid: status.firebaseUid,
          updatedAt: serverTimestamp(),
        };
        if (existingSnap.exists()) {
          await updateDoc(ref, { ...payload, createdAt: existingSnap.data()?.createdAt });
        } else {
          await setDoc(ref, { ...payload, createdAt: serverTimestamp() });
        }
      }
      return true;
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'schedules');
    }
  },

  // ==================== STUDY WITH ME (POMODORO) SESSIONS ====================

  async saveStudySessionToCloud(record: StudySessionRecord): Promise<boolean> {
    const fbUser = auth.currentUser;
    if (!fbUser) return false;
    const safeDate = String(record.date || '').match(/^\d{4}-\d{2}-\d{2}$/) ? record.date : '';
    if (!safeDate) return false;
    const recordId = sanitizeFirestoreId(record.id || `study_${fbUser.uid}_${Date.now()}`, 'study');
    try {
      await setDoc(doc(db, 'studySessions', recordId), {
        id: recordId,
        userId: fbUser.uid,
        date: safeDate,
        durationMinutes: Math.max(1, Math.min(480, Math.round(Number(record.focusMinutes) || 1))),
        mode: record.preset === '50_10' ? '50_10' : '25_5',
        subject: String(record.subject || 'Toán').slice(0, 120),
        completed: Boolean(record.completed),
        startedAt: Number(record.startedAt) || Date.now(),
        endedAt: Number(record.endedAt) || Date.now(),
        updatedAt: serverTimestamp(),
      });
      return true;
    } catch {
      // Non-fatal if studySessions rules are not yet published in Firebase Console
      return false;
    }
  },

  async fetchStudySessionsForUser(userId?: string): Promise<StudySessionRecord[]> {
    const fbUser = auth.currentUser;
    const targetUid = userId || fbUser?.uid;
    if (!fbUser || !targetUid) return [];
    try {
      const q = query(collection(db, 'studySessions'), where('userId', '==', targetUid), limit(120));
      const snap = await getDocs(q);
      const list: StudySessionRecord[] = [];
      snap.forEach((docSnap) => {
        const d = docSnap.data();
        list.push({
          id: d.id || docSnap.id,
          userId: d.userId || targetUid,
          date: d.date || '',
          focusMinutes: Number(d.durationMinutes) || 0,
          preset: d.mode === '50_10' ? '50_10' : '25_5',
          subject: d.subject || 'Toán',
          completed: Boolean(d.completed),
          startedAt: Number(d.startedAt) || 0,
          endedAt: Number(d.endedAt) || 0,
        });
      });
      return list.sort((a, b) => b.endedAt - a.endedAt);
    } catch {
      return [];
    }
  },
};
