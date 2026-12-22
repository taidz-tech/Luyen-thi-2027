/**
 * IndexedDB Storage Service for Large E-Books, PDF Documents & Large Exams.
 * Stores native PDF Blobs (zero base64 bloat, instant saving/loading) while staying
 * backward-compatible with legacy base64 pdfDataUrl entries.
 */

import { StudyDocument, Exam, ExamAttempt } from '../types';

const DB_NAME = 'VACT_APP_STORAGE_DB';
const DB_VERSION = 3;
const STORE_DOCS = 'documents_store';
const STORE_PDFS = 'pdf_binaries_store';
const STORE_EXAMS = 'exams_store';
const STORE_ATTEMPTS = 'attempts_store';

// In-memory instant caches
const memoryPdfUrlCache = new Map<string, string>(); // docId -> blob: URL or data: URL
const memoryPdfBlobCache = new Map<string, Blob>();
const memoryDocCache = new Map<string, StudyDocument>();
const memoryExamCache = new Map<string, Exam>();
const memoryAttemptCache = new Map<string, ExamAttempt>();

class IndexedDbStorageService {
  private dbPromise: Promise<IDBDatabase> | null = null;

  private getDb(): Promise<IDBDatabase> {
    if (this.dbPromise) return this.dbPromise;

    this.dbPromise = new Promise((resolve, reject) => {
      if (typeof window === 'undefined' || !window.indexedDB) {
        reject(new Error('IndexedDB not supported in this environment'));
        return;
      }

      const request = window.indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = (event: IDBVersionChangeEvent) => {
        const db = (event.target as IDBOpenDBRequest).result;
        if (!db.objectStoreNames.contains(STORE_DOCS)) {
          db.createObjectStore(STORE_DOCS, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORE_PDFS)) {
          db.createObjectStore(STORE_PDFS, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORE_EXAMS)) {
          db.createObjectStore(STORE_EXAMS, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORE_ATTEMPTS)) {
          db.createObjectStore(STORE_ATTEMPTS, { keyPath: 'id' });
        }
      };

      request.onsuccess = () => resolve(request.result);
      request.onerror = () => {
        console.warn('IndexedDB open error:', request.error);
        reject(request.error);
      };
    });

    return this.dbPromise;
  }

  // ==================== EXAMS ====================

  async saveExam(exam: Exam): Promise<void> {
    memoryExamCache.set(exam.id, exam);

    try {
      const db = await this.getDb();
      const tx = db.transaction(STORE_EXAMS, 'readwrite');
      tx.objectStore(STORE_EXAMS).put(exam);

      await new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(new Error('Transaction aborted'));
      });
    } catch (err) {
      console.warn('IndexedDB saveExam error, preserved in memory:', err);
    }
  }

  async getExam(id: string): Promise<Exam | null> {
    if (memoryExamCache.has(id)) return memoryExamCache.get(id)!;

    try {
      const db = await this.getDb();
      const tx = db.transaction(STORE_EXAMS, 'readonly');
      const req = tx.objectStore(STORE_EXAMS).get(id);

      const exam = await new Promise<Exam | null>((resolve) => {
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      });

      if (exam) {
        memoryExamCache.set(id, exam);
        return exam;
      }
    } catch (err) {
      console.warn('IndexedDB getExam error:', err);
    }

    return null;
  }

  async getAllExams(): Promise<Exam[]> {
    try {
      const db = await this.getDb();
      const tx = db.transaction(STORE_EXAMS, 'readonly');
      const req = tx.objectStore(STORE_EXAMS).getAll();

      const exams = await new Promise<Exam[]>((resolve) => {
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => resolve([]);
      });

      for (const e of exams) memoryExamCache.set(e.id, e);
      return exams;
    } catch {
      return Array.from(memoryExamCache.values());
    }
  }

  async deleteExam(id: string): Promise<void> {
    memoryExamCache.delete(id);
    try {
      const db = await this.getDb();
      const tx = db.transaction(STORE_EXAMS, 'readwrite');
      tx.objectStore(STORE_EXAMS).delete(id);
    } catch (err) {
      console.warn('IndexedDB deleteExam error:', err);
    }
  }

  // ==================== DOCUMENTS & PDF BLOBS ====================

  async saveFullDocument(doc: StudyDocument, pdfBlob?: Blob | null): Promise<void> {
    // Store clean metadata without duplicating huge base64 inside STORE_DOCS
    const docMeta: StudyDocument = { ...doc };
    if (pdfBlob) {
      const objectUrl = URL.createObjectURL(pdfBlob);
      memoryPdfBlobCache.set(doc.id, pdfBlob);
      memoryPdfUrlCache.set(doc.id, objectUrl);
      delete docMeta.pdfDataUrl;
      delete docMeta.fileUrl;
    } else if (doc.pdfDataUrl) {
      memoryPdfUrlCache.set(doc.id, doc.pdfDataUrl);
    }
    memoryDocCache.set(doc.id, docMeta);

    try {
      const db = await this.getDb();
      const tx = db.transaction([STORE_DOCS, STORE_PDFS], 'readwrite');
      const docsStore = tx.objectStore(STORE_DOCS);
      const pdfStore = tx.objectStore(STORE_PDFS);

      docsStore.put(docMeta);

      if (pdfBlob) {
        pdfStore.put({ id: doc.id, pdfBlob, updatedAt: Date.now() });
      } else if (doc.pdfDataUrl) {
        pdfStore.put({ id: doc.id, pdfDataUrl: doc.pdfDataUrl, updatedAt: Date.now() });
      }

      await new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(new Error('Transaction aborted'));
      });
    } catch (err) {
      console.warn('IndexedDB saveFullDocument error, kept in memory cache:', err);
    }
  }

  async getFullDocument(id: string): Promise<StudyDocument | null> {
    if (memoryDocCache.has(id)) return memoryDocCache.get(id)!;

    try {
      const db = await this.getDb();
      const tx = db.transaction(STORE_DOCS, 'readonly');
      const req = tx.objectStore(STORE_DOCS).get(id);

      const doc = await new Promise<StudyDocument | null>((resolve) => {
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      });

      if (doc) {
        memoryDocCache.set(id, doc);
        return doc;
      }
    } catch (err) {
      console.warn('IndexedDB getFullDocument error:', err);
    }

    return null;
  }

  /**
   * Returns an Object URL (blob:...) or legacy data URL for a PDF document.
   * Fast, zero base64 re-encoding!
   */
  async getPdfDataUrl(id: string): Promise<string | null> {
    if (memoryPdfUrlCache.has(id)) {
      return memoryPdfUrlCache.get(id)!;
    }

    try {
      const db = await this.getDb();
      const tx = db.transaction(STORE_PDFS, 'readonly');
      const req = tx.objectStore(STORE_PDFS).get(id);

      const res = await new Promise<any>((resolve) => {
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      });

      if (res?.pdfBlob instanceof Blob) {
        const objectUrl = URL.createObjectURL(res.pdfBlob);
        memoryPdfBlobCache.set(id, res.pdfBlob);
        memoryPdfUrlCache.set(id, objectUrl);
        return objectUrl;
      }

      if (res?.pdfDataUrl) {
        memoryPdfUrlCache.set(id, res.pdfDataUrl);
        return res.pdfDataUrl;
      }
    } catch (err) {
      console.warn('IndexedDB getPdfDataUrl error:', err);
    }

    return null;
  }

  async getPdfBlob(id: string): Promise<Blob | null> {
    if (memoryPdfBlobCache.has(id)) return memoryPdfBlobCache.get(id)!;

    const url = await this.getPdfDataUrl(id);
    if (memoryPdfBlobCache.has(id)) return memoryPdfBlobCache.get(id)!;
    if (url) {
      try {
        const resp = await fetch(url);
        const blob = await resp.blob();
        memoryPdfBlobCache.set(id, blob);
        return blob;
      } catch {
        return null;
      }
    }
    return null;
  }

  async deleteDocument(id: string): Promise<void> {
    const existingUrl = memoryPdfUrlCache.get(id);
    if (existingUrl && existingUrl.startsWith('blob:')) {
      URL.revokeObjectURL(existingUrl);
    }
    memoryDocCache.delete(id);
    memoryPdfUrlCache.delete(id);
    memoryPdfBlobCache.delete(id);

    try {
      const db = await this.getDb();
      const tx = db.transaction([STORE_DOCS, STORE_PDFS], 'readwrite');
      tx.objectStore(STORE_DOCS).delete(id);
      tx.objectStore(STORE_PDFS).delete(id);
    } catch (err) {
      console.warn('IndexedDB deleteDocument error:', err);
    }
  }

  async getAllDocuments(): Promise<StudyDocument[]> {
    try {
      const db = await this.getDb();
      const tx = db.transaction(STORE_DOCS, 'readonly');
      const req = tx.objectStore(STORE_DOCS).getAll();

      const docs = await new Promise<StudyDocument[]>((resolve) => {
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => resolve([]);
      });

      for (const d of docs) memoryDocCache.set(d.id, d);
      return docs;
    } catch {
      return Array.from(memoryDocCache.values());
    }
  }

  // ==================== FULL EXAM ATTEMPTS (MC + ESSAY) ====================

  async saveAttempt(attempt: ExamAttempt): Promise<void> {
    if (!attempt || !attempt.id) return;
    memoryAttemptCache.set(attempt.id, attempt);
    try {
      const db = await this.getDb();
      const tx = db.transaction(STORE_ATTEMPTS, 'readwrite');
      tx.objectStore(STORE_ATTEMPTS).put(attempt);
      await new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(new Error('Transaction aborted'));
      });
    } catch (err) {
      console.warn('IndexedDB saveAttempt error, preserved in memory:', err);
    }
  }

  async getAttempt(id: string): Promise<ExamAttempt | null> {
    if (memoryAttemptCache.has(id)) return memoryAttemptCache.get(id)!;
    try {
      const db = await this.getDb();
      const tx = db.transaction(STORE_ATTEMPTS, 'readonly');
      const req = tx.objectStore(STORE_ATTEMPTS).get(id);
      const res = await new Promise<ExamAttempt | null>((resolve) => {
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      });
      if (res) {
        memoryAttemptCache.set(id, res);
        return res;
      }
    } catch (err) {
      console.warn('IndexedDB getAttempt error:', err);
    }
    return null;
  }

  async getAllAttempts(): Promise<ExamAttempt[]> {
    try {
      const db = await this.getDb();
      const tx = db.transaction(STORE_ATTEMPTS, 'readonly');
      const req = tx.objectStore(STORE_ATTEMPTS).getAll();
      const list = await new Promise<ExamAttempt[]>((resolve) => {
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => resolve([]);
      });
      for (const a of list) {
        if (a && a.id) memoryAttemptCache.set(a.id, a);
      }
      return list;
    } catch {
      return Array.from(memoryAttemptCache.values());
    }
  }
}

export const IndexedDbStorage = new IndexedDbStorageService();
