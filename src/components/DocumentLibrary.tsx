import React, { useState, useRef } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { StudyDocument, User, STANDARD_SUBJECTS, DocumentPage } from '../types';
import { StorageService } from '../services/storage';
import { auth } from '../services/firebase';
import { CloudSyncService } from '../services/cloudSync';
import { PdfRendererService } from '../services/pdfRenderer';
import { classifyFirebaseAuthError, ClassifiedAuthError } from '../utils/pdfChunkUtils';
import { FirebaseDomainHelpBanner } from './FirebaseDomainHelpBanner';
import { EBookReaderModal } from './EBookReaderModal';
import { matchesSubjectFilter } from '../utils/examSubjectAndEssay';
import { 
  BookOpen, Search, Sparkles, Download, Eye, Plus, 
  Trash2, Bookmark, FileText, CheckCircle2, RefreshCw,
  Flame, Award, Layers, ChevronRight, X, Upload, FileUp, Clock, HardDrive, Check, Cloud
} from 'lucide-react';

interface DocumentLibraryProps {
  currentUser: User;
  onOpenAdminUpload?: () => void;
}

export const DocumentLibrary: React.FC<DocumentLibraryProps> = ({
  currentUser,
}) => {
  const [documents, setDocuments] = useState<StudyDocument[]>(() =>
    StorageService.getDocuments()
  );
  const [activeReadingDoc, setActiveReadingDoc] = useState<StudyDocument | null>(null);
  const [subjectFilter, setSubjectFilter] = useState<string>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Admin Direct Local File Upload State
  const [showUploadModal, setShowUploadModal] = useState<boolean>(false);
  const [uploadedFileName, setUploadedFileName] = useState<string>('');
  const [uploadedFileDataUrl, setUploadedFileDataUrl] = useState<string>('');
  const [uploadedPdfBlob, setUploadedPdfBlob] = useState<Blob | null>(null);
  const [uploadedFileSizeMb, setUploadedFileSizeMb] = useState<number>(0);
  const [uploadedFileType, setUploadedFileType] = useState<'pdf' | 'docx' | 'markdown' | 'text'>('pdf');
  const [detectedPagesCount, setDetectedPagesCount] = useState<number>(1);
  const [detectedOutline, setDetectedOutline] = useState<{ title: string; pageNumber: number }[]>([]);
  const [isProcessingFile, setIsProcessingFile] = useState<boolean>(false);
  const [isPublishing, setIsPublishing] = useState<boolean>(false);
  const [publishFeedback, setPublishFeedback] = useState<{ type: 'error' | 'success'; message: string } | null>(null);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const [cloudSyncBanner, setCloudSyncBanner] = useState<string | null>(null);
  const [domainAuthHelp, setDomainAuthHelp] = useState<ClassifiedAuthError | null>(null);
  const [isSyncingAll, setIsSyncingAll] = useState<boolean>(false);
  const [isRefreshingCloud, setIsRefreshingCloud] = useState<boolean>(false);
  const [cloudAuthStatus, setCloudAuthStatus] = useState(() => CloudSyncService.getCloudAuthStatus());

  const [newTitle, setNewTitle] = useState<string>('');
  const [newSubject, setNewSubject] = useState<string>('Toán Học');
  const [newCategory, setNewCategory] = useState<StudyDocument['category']>('ebook');
  const [newAuthor, setNewAuthor] = useState<string>(currentUser.name);
  const [newDescription, setNewDescription] = useState<string>('');
  const [coverPreviewUrl, setCoverPreviewUrl] = useState<string>('');

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const isAdmin = currentUser.role === 'admin';

  const refreshDocs = () => {
    setDocuments(StorageService.getDocuments());
  };

  React.useEffect(() => {
    refreshDocs();
    const handleUpdate = () => {
      refreshDocs();
      setCloudAuthStatus(CloudSyncService.getCloudAuthStatus());
    };
    const unsubAuth = onAuthStateChanged(auth, handleUpdate);
    window.addEventListener('vact_documents_updated', handleUpdate);
    window.addEventListener('vact_cloud_metrics_updated', handleUpdate);
    return () => {
      unsubAuth();
      window.removeEventListener('vact_documents_updated', handleUpdate);
      window.removeEventListener('vact_cloud_metrics_updated', handleUpdate);
    };
  }, []);

  const [parsedTextPages, setParsedTextPages] = useState<DocumentPage[]>([]);

  // Helper to split raw text or markdown into structured readable pages
  const splitTextIntoPages = (rawText: string, title: string): DocumentPage[] => {
    const clean = rawText.replace(/\r\n/g, '\n').trim();
    if (!clean) return [];

    const headerSplit = clean.split(/\n(?=#{1,3}\s+|Phần\s+\d+|Chương\s+\d+)/i);
    const pages: DocumentPage[] = [];

    if (headerSplit.length >= 2) {
      headerSplit.forEach((section, idx) => {
        const lines = section.trim().split('\n');
        const firstLine = lines[0].replace(/^#{1,3}\s*/, '').trim();
        const content = lines.slice(1).join('\n').trim() || firstLine;
        pages.push({
          pageNumber: idx + 1,
          chapter: `Phần ${idx + 1}`,
          title: firstLine.slice(0, 80) || `Trang ${idx + 1}`,
          content: content,
        });
      });
    } else {
      const paragraphs = clean.split(/\n\s*\n/);
      let currentPageText = '';
      let pageNum = 1;

      paragraphs.forEach((para) => {
        if (currentPageText.length + para.length > 1300 && currentPageText.length > 0) {
          pages.push({
            pageNumber: pageNum,
            chapter: title,
            title: `Trang ${pageNum}`,
            content: currentPageText.trim(),
          });
          pageNum++;
          currentPageText = para + '\n\n';
        } else {
          currentPageText += para + '\n\n';
        }
      });

      if (currentPageText.trim()) {
        pages.push({
          pageNumber: pageNum,
          chapter: title,
          title: `Trang ${pageNum}`,
          content: currentPageText.trim(),
        });
      }
    }

    return pages.length > 0
      ? pages
      : [
          {
            pageNumber: 1,
            chapter: title,
            title: 'Nội Dung Tài Liệu',
            content: clean,
          },
        ];
  };

  // Fast local file processing: PDFs stay native Blob (no slow base64 conversion / no server roundtrip)
  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsProcessingFile(true);
    setPublishFeedback(null);
    setParsedTextPages([]);
    setUploadedFileDataUrl('');
    setUploadedPdfBlob(null);

    const sizeMb = Number((file.size / (1024 * 1024)).toFixed(2));
    setUploadedFileSizeMb(sizeMb);
    setUploadedFileName(file.name);

    const cleanTitle = file.name.replace(/\.[^/.]+$/, '');
    if (!newTitle) setNewTitle(cleanTitle);

    const isPdfExt = file.name.toLowerCase().endsWith('.pdf') || file.type === 'application/pdf';
    const isDocxExt = file.name.toLowerCase().endsWith('.docx') || file.name.toLowerCase().endsWith('.doc');

    try {
      if (isPdfExt) {
        setUploadedFileType('pdf');
        setUploadedPdfBlob(file);

        const tempId = 'temp-pdf-' + Date.now();
        let pagesCount = 1;
        let outlineList: { title: string; pageNumber: number }[] = [];

        try {
          const loaded = await PdfRendererService.loadPdf(tempId, file);
          pagesCount = loaded.numPages || 1;
          outlineList = loaded.outline || [];

          // Lightweight 0.55x cover thumbnail (4x faster than 1.0x)
          const thumb = await PdfRendererService.renderPageToDataUrl(tempId, file, 1, 0.55);
          setCoverPreviewUrl(thumb);

          // Local text sample extraction for fast Text mode & search fallback
          const samplePages = await PdfRendererService.extractSampleTextPages(tempId, file, cleanTitle, 12);
          if (samplePages.length > 0) {
            setParsedTextPages(samplePages);
          }
          PdfRendererService.clearCache(tempId);
        } catch (clientErr) {
          console.warn('Local PDF parse notice:', clientErr);
          setCoverPreviewUrl('https://images.unsplash.com/photo-1544716278-ca5e3f4abd8c?auto=format&fit=crop&w=600&q=80');
        }

        setDetectedPagesCount(Math.max(1, pagesCount));
        setDetectedOutline(outlineList);
        setIsProcessingFile(false);
        return;
      }

      if (isDocxExt) {
        setUploadedFileType('docx');
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.onerror = () => reject(new Error('Không thể đọc tệp DOCX'));
          reader.readAsDataURL(file);
        });
        setUploadedFileDataUrl(dataUrl);

        try {
          const resp = await fetch('/api/document/process-file', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              fileBase64: dataUrl,
              fileName: file.name,
              mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            }),
          });
          const data = await resp.json();
          if (data.success && Array.isArray(data.pages) && data.pages.length > 0) {
            setParsedTextPages(data.pages);
            setDetectedPagesCount(data.pages.length);
          } else {
            const fallback = splitTextIntoPages(`Tài liệu ${file.name}`, cleanTitle);
            setParsedTextPages(fallback);
            setDetectedPagesCount(fallback.length);
          }
        } catch {
          const fallback = splitTextIntoPages(`Tài liệu ${file.name}`, cleanTitle);
          setParsedTextPages(fallback);
          setDetectedPagesCount(fallback.length);
        }
        setCoverPreviewUrl('https://images.unsplash.com/photo-1544716278-ca5e3f4abd8c?auto=format&fit=crop&w=600&q=80');
        setIsProcessingFile(false);
        return;
      }

      // Plain text / Markdown — instant native UTF-8 read
      setUploadedFileType('text');
      const rawText = await file.text();
      const generatedPages = splitTextIntoPages(rawText || `Nội dung tài liệu ${file.name}`, cleanTitle);
      setParsedTextPages(generatedPages);
      setDetectedPagesCount(generatedPages.length);
      setCoverPreviewUrl('https://images.unsplash.com/photo-1544716278-ca5e3f4abd8c?auto=format&fit=crop&w=600&q=80');
      setIsProcessingFile(false);
    } catch (err: any) {
      setPublishFeedback({
        type: 'error',
        message: err?.message || 'Không thể đọc file đã chọn. Vui lòng thử file khác.',
      });
      setIsProcessingFile(false);
    }
  };

  const handleSaveUploadedDoc = async () => {
    if (!newTitle.trim()) {
      setPublishFeedback({ type: 'error', message: 'Vui lòng nhập tiêu đề cho cuốn sách / tài liệu.' });
      return;
    }

    if (!uploadedPdfBlob && !uploadedFileDataUrl && parsedTextPages.length === 0) {
      setPublishFeedback({ type: 'error', message: 'Vui lòng chọn 1 file từ máy tính của bạn (PDF, DOCX, TXT).' });
      return;
    }

    setIsPublishing(true);
    setPublishFeedback(null);

    try {
      const docId = 'doc-' + Date.now();
      const isActualPdf = uploadedFileType === 'pdf';
      const pageCount = Math.max(1, detectedPagesCount);

      let finalPages: DocumentPage[] = [];
      if (parsedTextPages.length > 0) {
        finalPages = parsedTextPages;
      } else if (isActualPdf) {
        finalPages = Array.from({ length: Math.min(pageCount, 30) }, (_, i) => ({
          pageNumber: i + 1,
          chapter: newTitle.trim(),
          title: `Trang ${i + 1}`,
          content: `Tài liệu "${newTitle.trim()}" — Trang ${i + 1}. Chuyển sang chế độ Sách 3D hoặc PDF Gốc để xem đầy đủ hình ảnh và bố cục gốc.`,
        }));
      } else {
        finalPages = [
          {
            pageNumber: 1,
            chapter: newTitle.trim(),
            title: newTitle.trim(),
            content: `Tài liệu ${uploadedFileName} đã được lưu trữ thành công.`,
          },
        ];
      }

      const newDoc: StudyDocument = {
        id: docId,
        title: newTitle.trim(),
        subject: newSubject,
        category: newCategory,
        author: newAuthor.trim() || currentUser.name,
        description: newDescription.trim() || `Tài liệu "${newTitle.trim()}" được Quản Trị Viên đăng tải chính thức.`,
        coverImageUrl:
          coverPreviewUrl || 'https://images.unsplash.com/photo-1544716278-ca5e3f4abd8c?auto=format&fit=crop&w=600&q=80',
        pdfDataUrl: undefined,
        fileUrl: isActualPdf ? '' : uploadedFileDataUrl,
        fileType: uploadedFileType,
        fileSizeMb: uploadedFileSizeMb || 1.2,
        totalPageCount: pageCount,
        totalPages: pageCount,
        outline: detectedOutline,
        readCount: 1,
        uploadedBy: currentUser.email,
        createdAt: Date.now(),
        pages: finalPages,
      };

      const saveResult = await StorageService.saveDocument(
        newDoc,
        isActualPdf ? uploadedPdfBlob : null,
        (_pct, label) => setPublishFeedback({ type: 'success', message: label })
      );
      refreshDocs();
      setShowUploadModal(false);
      if (saveResult.cloudSynced) {
        setCloudSyncBanner(`Đã tải lên & đồng bộ đám mây sách "${newDoc.title}" — mọi tài khoản thí sinh đã có thể đọc ngay!`);
      } else {
        setCloudSyncBanner(`Đã lưu sách "${newDoc.title}" trên máy. Bấm "Đồng Bộ Sách 3D Lên Đám Mây" để chia sẻ sang toàn bộ tài khoản thí sinh.`);
      }

      // Reset upload form
      setNewTitle('');
      setNewDescription('');
      setUploadedFileDataUrl('');
      setUploadedPdfBlob(null);
      setUploadedFileName('');
      setCoverPreviewUrl('');
      setParsedTextPages([]);
      setDetectedPagesCount(1);
      setDetectedOutline([]);
      setPublishFeedback(null);
    } catch (err: any) {
      console.error('Lỗi xuất bản sách:', err);
      setPublishFeedback({
        type: 'error',
        message: 'Lỗi khi xuất bản tài liệu: ' + (err?.message || 'Vui lòng thử lại'),
      });
    } finally {
      setIsPublishing(false);
    }
  };

  const handleSyncAllBooksToCloud = async () => {
    setIsSyncingAll(true);
    setDomainAuthHelp(null);
    setCloudSyncBanner('Đang kết nối đám mây...');
    try {
      let status = CloudSyncService.getCloudAuthStatus();
      if (!status.isCloudAdmin) {
        setCloudSyncBanner('Vui lòng chọn tài khoản Google Quản Trị Viên trong cửa sổ vừa bật lên...');
        await CloudSyncService.signInWithGoogle();
        status = CloudSyncService.getCloudAuthStatus();
      }
      if (!status.isCloudAdmin) {
        setCloudSyncBanner('Tài khoản Google vừa chọn chưa có quyền Quản Trị Viên.');
        return;
      }
      const res = await StorageService.syncAllLocalAdminDataToCloud((msg) => setCloudSyncBanner(msg));
      if (res.failedItems.length > 0) {
        setCloudSyncBanner(
          `Đã đồng bộ ${res.docsSynced} sách 3D, ${res.examsSynced} đề thi (Tổng trên Cloud: ${res.totalCloudDocs} sách, ${res.totalCloudExams} đề). Có ${res.failedItems.length} mục lỗi: ${res.failedItems[0].title}.`
        );
      } else {
        setCloudSyncBanner(
          `Đồng bộ thành công! Hiện có ${res.totalCloudDocs} sách 3D và ${res.totalCloudExams} đề thi trên Firebase Cloud — hiển thị ngay trên Render & toàn bộ tài khoản thí sinh.`
        );
      }
      refreshDocs();
    } catch (err: any) {
      const classified = classifyFirebaseAuthError(
        err,
        typeof window !== 'undefined' ? window.location.hostname : '',
        CloudSyncService.getProjectId()
      );
      if (classified.needsAuthorizedDomain) {
        setDomainAuthHelp(classified);
        setCloudSyncBanner(null);
      } else {
        setCloudSyncBanner('Không thể đồng bộ đám mây: ' + classified.message);
      }
    } finally {
      setIsSyncingAll(false);
    }
  };

  const handleRefreshCloudDocs = async () => {
    setIsRefreshingCloud(true);
    setCloudSyncBanner('Đang tải sách 3D mới nhất từ Firebase Cloud...');
    try {
      const res = await StorageService.refreshFromCloudNow();
      refreshDocs();
      setCloudSyncBanner(`Đã tải mới từ đám mây: ${res.cloudDocs} sách 3D và ${res.cloudExams} đề thi.`);
    } catch (err: any) {
      setCloudSyncBanner('Không thể kết nối đám mây: ' + (err?.message || 'Vui lòng thử lại.'));
    } finally {
      setIsRefreshingCloud(false);
    }
  };

  const handleDeleteDoc = async (id: string) => {
    await StorageService.deleteDocument(id);
    setPendingDeleteId(null);
    refreshDocs();
  };

  // Filter documents
  const filteredDocs = documents.filter((doc) => {
    if (subjectFilter !== 'all' && !matchesSubjectFilter(doc.subject, subjectFilter)) {
      return false;
    }
    if (categoryFilter !== 'all' && doc.category !== categoryFilter) {
      return false;
    }
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const matchTitle = doc.title.toLowerCase().includes(q);
      const matchAuthor = doc.author.toLowerCase().includes(q);
      const matchDesc = doc.description.toLowerCase().includes(q);
      if (!matchTitle && !matchAuthor && !matchDesc) return false;
    }
    return true;
  });

  return (
    <div className="space-y-8 pb-16">
      {/* Hero Banner for Document Library */}
      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-slate-900 via-emerald-950/30 to-slate-900 border border-emerald-500/30 p-6 sm:p-10 shadow-2xl">
        <div className="absolute top-0 right-0 w-96 h-96 bg-emerald-500/10 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute bottom-0 left-1/3 w-80 h-80 bg-amber-500/10 rounded-full blur-3xl pointer-events-none" />

        <div className="relative z-10 max-w-3xl space-y-3">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs font-bold">
            <Sparkles className="w-3.5 h-3.5 text-emerald-400" />
            Thư Viện Sách & E-Book 3D Trực Tuyến 2027
          </div>
          <h1 className="text-2xl sm:text-4xl font-black text-white leading-tight">
            Kho Tài Liệu Lý Thuyết & Sách Ebook <span className="text-emerald-400">Lật Trang 3D Chân Thực</span>
          </h1>
          <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
            Thí sinh có thể đọc trực tiếp các cẩm nang toán học, sổ tay công thức, bài đọc hiểu tiếng Anh và tài liệu V-ACT ngay trên trình duyệt với hiệu ứng lật trang 3D sống động, phóng to thu nhỏ rõ nét, có mục lục phụ lục chuyển trang tức thì hoặc tải về máy hoàn toàn miễn phí.
          </p>

          {/* Admin Upload & Cloud Sync Action Buttons (Admin ONLY) */}
          {isAdmin && (
            <div className="pt-2 space-y-2.5">
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  onClick={() => setShowUploadModal(true)}
                  className="px-5 py-2.5 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-slate-950 font-bold text-xs sm:text-sm flex items-center gap-2 shadow-lg shadow-emerald-500/20 cursor-pointer transition"
                >
                  <FileUp className="w-4 h-4" />
                  <span>Tải Sách / File PDF Từ Máy Tính (Admin)</span>
                </button>
                <button
                  type="button"
                  onClick={handleSyncAllBooksToCloud}
                  disabled={isSyncingAll}
                  className="px-4 py-2.5 rounded-2xl bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/40 text-sky-200 font-bold text-xs sm:text-sm flex items-center gap-2 cursor-pointer transition disabled:opacity-60"
                >
                  <Cloud className="w-4 h-4 text-sky-300" />
                  <span>{isSyncingAll ? 'Đang đồng bộ đám mây...' : 'Đẩy Sách 3D Lên Cloud (Render & Thí Sinh)'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleRefreshCloudDocs}
                  disabled={isRefreshingCloud}
                  className="px-3.5 py-2.5 rounded-2xl bg-slate-800/80 hover:bg-slate-700 border border-slate-700 text-slate-200 font-semibold text-xs flex items-center gap-1.5 cursor-pointer transition disabled:opacity-60"
                >
                  <RefreshCw className={`w-3.5 h-3.5 text-emerald-400 ${isRefreshingCloud ? 'animate-spin' : ''}`} />
                  <span>Tải Lại Từ Cloud</span>
                </button>
              </div>
              {!cloudAuthStatus.isCloudAdmin && (
                <div className="px-3.5 py-2.5 rounded-xl bg-amber-500/12 border border-amber-400/35 text-amber-200 text-xs leading-relaxed">
                  <strong>Lưu ý đồng bộ thiết bị khác &amp; Render:</strong> Phiên Quản Trị hiện chưa kết nối xác thực Đám Mây Firebase. Sách tải lên sẽ chỉ nằm trên máy này cho đến khi bạn bấm <strong>&ldquo;Đẩy Sách 3D Lên Cloud&rdquo;</strong> để kết nối Google Quản Trị!
                </div>
              )}
              {domainAuthHelp && (
                <FirebaseDomainHelpBanner
                  mode={domainAuthHelp.needsEmailPasswordProvider ? 'email-password-provider' : 'authorized-domain'}
                  hostname={domainAuthHelp.hostname}
                  consoleUrl={domainAuthHelp.consoleUrl}
                  providersConsoleUrl={domainAuthHelp.providersConsoleUrl}
                  onDismiss={() => setDomainAuthHelp(null)}
                />
              )}
              {cloudSyncBanner && (
                <div className="px-3.5 py-2 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-200 text-xs flex items-center justify-between gap-2">
                  <span>{cloudSyncBanner}</span>
                  <button
                    type="button"
                    onClick={() => setCloudSyncBanner(null)}
                    className="text-emerald-300 hover:text-white cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col md:flex-row items-center justify-between gap-4">
        {/* Search Input */}
        <div className="relative w-full md:w-80">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Tìm tên sách, tác giả, chuyên đề..."
            className="w-full pl-10 pr-4 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 text-xs text-slate-900 dark:text-slate-200 placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-emerald-500 dark:focus:border-emerald-400"
          />
        </div>

        {/* Filters */}
        <div className="flex items-center gap-3 w-full md:w-auto flex-wrap">
          {/* Subject Filter */}
          <div className="flex items-center gap-1.5">
            <span className="text-xs text-slate-600 dark:text-slate-400 whitespace-nowrap">Môn học:</span>
            <select
              value={subjectFilter}
              onChange={(e) => setSubjectFilter(e.target.value)}
              className="px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 text-xs text-slate-900 dark:text-slate-300 font-semibold focus:outline-none focus:border-emerald-500 dark:focus:border-emerald-400"
            >
              <option value="all">Tất Cả Các Môn</option>
              {STANDARD_SUBJECTS.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>

          {/* Category Filter */}
          <div className="flex items-center gap-1.5">
            <span className="text-xs text-slate-600 dark:text-slate-400 whitespace-nowrap">Thể loại:</span>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 text-xs text-slate-900 dark:text-slate-300 font-semibold focus:outline-none focus:border-emerald-500 dark:focus:border-emerald-400"
            >
              <option value="all">Tất Cả Thể Loại</option>
              <option value="ebook">Sách E-Book Trọn Bộ</option>
              <option value="quick_formula">Cẩm Nang Công Thức</option>
              <option value="theory">Lý Thuyết Trọng Tâm</option>
              <option value="handbook">Sổ Tay Ôn Thi</option>
              <option value="reference">Tài Liệu Chuyên Sâu</option>
            </select>
          </div>
        </div>
      </div>

      {/* Documents Grid */}
      {filteredDocs.length === 0 ? (
        <div className="p-12 text-center rounded-3xl bg-slate-900/60 border border-slate-800 space-y-3">
          <BookOpen className="w-12 h-12 text-slate-600 mx-auto" />
          <h3 className="text-base font-bold text-slate-300">Không tìm thấy tài liệu phù hợp</h3>
          <p className="text-xs text-slate-500">Hãy thử thay đổi từ khóa tìm kiếm hoặc bộ lọc môn học.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {filteredDocs.map((doc) => {
            const isPdfDoc = Boolean(doc.pdfDataUrl || doc.fileType === 'pdf' || doc.title.toLowerCase().endsWith('.pdf'));
            const pageCount = doc.totalPages || doc.totalPageCount || doc.pages.length || 1;

            return (
              <div
                key={doc.id}
                className="group relative rounded-3xl bg-slate-900/90 border border-slate-800 hover:border-emerald-500/50 p-5 flex flex-col justify-between transition-all duration-300 hover:shadow-2xl hover:shadow-emerald-500/10 hover:-translate-y-1"
              >
                <div className="space-y-4">
                  {/* Book Cover Preview */}
                  <div 
                    onClick={() => setActiveReadingDoc(doc)}
                    className="relative w-full h-52 rounded-2xl overflow-hidden bg-slate-950 border border-slate-800/80 cursor-pointer group-hover:scale-[1.01] transition-transform flex items-center justify-center shadow-inner"
                  >
                    {doc.coverImageUrl ? (
                      <img
                        src={doc.coverImageUrl}
                        alt={doc.title}
                        className="w-full h-full object-cover object-top group-hover:scale-105 transition-transform duration-500"
                      />
                    ) : (
                      <div className="w-full h-full bg-gradient-to-tr from-slate-900 to-emerald-950 flex flex-col items-center justify-center p-4 text-center">
                        <BookOpen className="w-12 h-12 text-emerald-400 mb-2" />
                        <span className="text-xs font-bold text-white line-clamp-2">{doc.title}</span>
                      </div>
                    )}

                    {/* Badge Overlay */}
                    <div className="absolute top-3 left-3 flex items-center gap-1.5">
                      <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-slate-950/80 text-emerald-300 border border-emerald-500/30 backdrop-blur-md">
                        {doc.subject}
                      </span>
                      {isPdfDoc && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-500/80 text-white backdrop-blur-md">
                          PDF
                        </span>
                      )}
                    </div>

                    <div className="absolute bottom-3 right-3 text-[10px] font-mono px-2 py-0.5 rounded-md bg-slate-950/80 text-slate-300 border border-slate-800 backdrop-blur-md">
                      {pageCount} trang
                    </div>

                    {/* Hover read overlay */}
                    <div className="absolute inset-0 bg-slate-950/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center backdrop-blur-[2px]">
                      <span className="px-4 py-2 rounded-xl bg-emerald-500 text-slate-950 font-bold text-xs flex items-center gap-1.5 shadow-lg shadow-emerald-500/30">
                        <Eye className="w-4 h-4" />
                        <span>Mở Sách Lật 3D</span>
                      </span>
                    </div>
                  </div>

                  {/* Metadata */}
                  <div className="space-y-1.5">
                    <h3 
                      onClick={() => setActiveReadingDoc(doc)}
                      className="font-bold text-base text-white hover:text-emerald-300 cursor-pointer line-clamp-2 transition-colors"
                    >
                      {doc.title}
                    </h3>
                    <p className="text-xs text-slate-400 line-clamp-2 leading-relaxed">
                      {doc.description}
                    </p>
                    <div className="flex items-center justify-between text-[11px] text-slate-500 pt-1">
                      <span>Tác giả: {doc.author}</span>
                      <span>{doc.fileSizeMb || 2.5} MB</span>
                    </div>
                  </div>
                </div>

                {/* Actions bottom */}
                <div className="pt-4 mt-4 border-t border-slate-800/80 flex items-center justify-between gap-2">
                  <button
                    onClick={() => setActiveReadingDoc(doc)}
                    className="flex-1 py-2 px-3 rounded-xl bg-emerald-500/15 hover:bg-emerald-500 hover:text-slate-950 text-emerald-300 font-bold text-xs flex items-center justify-center gap-1.5 transition-all cursor-pointer"
                  >
                    <BookOpen className="w-3.5 h-3.5" />
                    <span>Đọc Sách 3D</span>
                  </button>

                  {/* Admin Delete Action (Inline confirmation, no browser confirm) */}
                  {isAdmin && (
                    pendingDeleteId === doc.id ? (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleDeleteDoc(doc.id)}
                          className="px-2.5 py-1.5 rounded-lg bg-rose-500 hover:bg-rose-400 text-white text-[11px] font-bold cursor-pointer"
                        >
                          Xác nhận xóa
                        </button>
                        <button
                          type="button"
                          onClick={() => setPendingDeleteId(null)}
                          className="px-2 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px] font-semibold cursor-pointer"
                        >
                          Hủy
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setPendingDeleteId(doc.id)}
                        className="p-2 rounded-xl text-slate-500 hover:text-rose-400 hover:bg-rose-500/10 transition cursor-pointer"
                        title="Xóa tài liệu khỏi thư viện (Chỉ Admin)"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ADMIN DIRECT LOCAL FILE UPLOAD MODAL */}
      {showUploadModal && isAdmin && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/85 backdrop-blur-md animate-in fade-in">
          <div className="bg-slate-900 border border-emerald-500/40 rounded-3xl max-w-xl w-full p-6 sm:p-8 shadow-2xl space-y-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-4 border-b border-slate-800 pb-4">
              <div className="flex items-center gap-3">
                <div className="p-3 rounded-2xl bg-emerald-500/20 text-emerald-400 border border-emerald-500/40">
                  <FileUp className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-white">
                    Tải File Sách / PDF Từ Máy Tính Lên Thư Viện
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Tải trực tiếp file PDF, Word hoặc sách từ máy của Quản Trị Viên để thí sinh đọc online lật trang 3D.
                  </p>
                </div>
              </div>

              <button
                onClick={() => setShowUploadModal(false)}
                className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-4 text-xs">
              {/* Drag & Drop / File Input */}
              <div>
                <label className="block font-bold text-slate-300 mb-2 uppercase tracking-wider">
                  Chọn Tệp Từ Máy Tính (PDF, DOCX, TXT):
                </label>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".pdf,.docx,.doc,.txt,.epub,image/*"
                  onChange={handleFileChange}
                  className="hidden"
                />

                <div
                  onClick={() => fileInputRef.current?.click()}
                  className={`border-2 border-dashed rounded-2xl p-6 text-center cursor-pointer transition flex flex-col items-center justify-center gap-2 ${
                    uploadedFileName
                      ? 'border-emerald-500/60 bg-emerald-500/5'
                      : 'border-slate-700 hover:border-emerald-500/40 bg-slate-950/50'
                  }`}
                >
                  <Upload className="w-8 h-8 text-emerald-400 animate-bounce" />
                  {isProcessingFile ? (
                    <div className="text-amber-400 font-semibold animate-pulse">
                      Đang phân tích cấu trúc PDF và trích xuất số trang...
                    </div>
                  ) : uploadedFileName ? (
                    <div>
                      <div className="font-bold text-emerald-300 text-sm flex items-center justify-center gap-1.5">
                        <Check className="w-4 h-4 text-emerald-400" />
                        <span>{uploadedFileName}</span>
                      </div>
                      <div className="text-[11px] text-slate-400 mt-1">
                        Dung lượng: {uploadedFileSizeMb} MB • {detectedPagesCount} trang • Nhấp để đổi file khác
                      </div>
                    </div>
                  ) : (
                    <div>
                      <span className="font-bold text-white block">
                        Nhấp để chọn tệp hoặc kéo thả file PDF vào đây
                      </span>
                      <span className="text-[11px] text-slate-500 mt-0.5 block">
                        Hỗ trợ file PDF (khuyên dùng để lật 3D nét nhất), DOCX, TXT
                      </span>
                    </div>
                  )}
                </div>
              </div>

              {/* Form fields */}
              <div>
                <label className="block font-semibold text-slate-300 mb-1">Tiêu Đề Cuốn Sách:</label>
                <input
                  type="text"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="VD: Cẩm Nang Toán THPTQG 2027 (Công thức & Tích phân)..."
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-slate-200 focus:outline-none focus:border-emerald-400"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-300 mb-1">Môn Học:</label>
                  <select
                    value={newSubject}
                    onChange={(e) => setNewSubject(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-slate-200 focus:outline-none focus:border-emerald-400"
                  >
                    {STANDARD_SUBJECTS.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-300 mb-1">Thể Loại Tài Liệu:</label>
                  <select
                    value={newCategory}
                    onChange={(e) => setNewCategory(e.target.value as any)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-slate-200 focus:outline-none focus:border-emerald-400"
                  >
                    <option value="ebook">Sách E-Book Trọn Bộ</option>
                    <option value="quick_formula">Cẩm Nang Công Thức</option>
                    <option value="theory">Lý Thuyết Trọng Tâm</option>
                    <option value="handbook">Sổ Tay Ôn Thi</option>
                    <option value="reference">Tài Liệu Chuyên Sâu</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-300 mb-1">Tác Giả / Người Biên Soạn:</label>
                  <input
                    type="text"
                    value={newAuthor}
                    onChange={(e) => setNewAuthor(e.target.value)}
                    placeholder="Tên tác giả hoặc Ban Khảo Thí..."
                    className="w-full px-3.5 py-2 rounded-xl bg-slate-950 border border-slate-700 text-slate-200 focus:outline-none focus:border-emerald-400"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-300 mb-1">Số Trang Dự Kiến:</label>
                  <input
                    type="number"
                    min={1}
                    value={detectedPagesCount}
                    onChange={(e) => setDetectedPagesCount(Math.max(1, parseInt(e.target.value, 10) || 1))}
                    className="w-full px-3.5 py-2 rounded-xl bg-slate-950 border border-slate-700 text-slate-200 font-mono focus:outline-none focus:border-emerald-400"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-300 mb-1">Mô Tả Tóm Tắt:</label>
                <textarea
                  rows={2}
                  value={newDescription}
                  onChange={(e) => setNewDescription(e.target.value)}
                  placeholder="Mô tả nội dung cuốn sách hoặc chuyên đề trọng tâm..."
                  className="w-full px-3.5 py-2 rounded-xl bg-slate-950 border border-slate-700 text-slate-200 focus:outline-none focus:border-emerald-400"
                />
              </div>

              {publishFeedback && (
                <div
                  className={`p-3 rounded-xl border text-xs font-semibold ${
                    publishFeedback.type === 'error'
                      ? 'bg-rose-500/15 border-rose-500/40 text-rose-300'
                      : 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                  }`}
                >
                  {publishFeedback.message}
                </div>
              )}

              {/* Action buttons */}
              <div className="pt-4 border-t border-slate-800 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setShowUploadModal(false)}
                  className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-semibold cursor-pointer"
                >
                  Hủy Bỏ
                </button>
                <button
                  type="button"
                  onClick={handleSaveUploadedDoc}
                  disabled={(!uploadedPdfBlob && !uploadedFileDataUrl && parsedTextPages.length === 0) || isProcessingFile || isPublishing}
                  className="px-6 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-slate-950 font-bold flex items-center gap-1.5 shadow-lg shadow-emerald-500/25 cursor-pointer transition"
                >
                  {isPublishing ? (
                    <>
                      <div className="w-4 h-4 border-2 border-slate-950 border-t-transparent rounded-full animate-spin" />
                      <span>Đang Xuất Bản Sách...</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Xuất Bản Lên Thư Viện 3D</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* FULLSCREEN 3D FLIPBOOK VIEWER MODAL */}
      {activeReadingDoc && (
        <EBookReaderModal
          document={activeReadingDoc}
          onClose={() => setActiveReadingDoc(null)}
          onIncrementRead={() => StorageService.incrementDocumentReadCount(activeReadingDoc.id)}
        />
      )}
    </div>
  );
};
