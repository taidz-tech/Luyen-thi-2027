import React, { useState, useEffect, useRef, useMemo } from 'react';
import { StudyDocument, DocumentPage } from '../types';
import { StorageService } from '../services/storage';
import { PdfRendererService } from '../services/pdfRenderer';
import { MathText } from './MathText';
import {
  X, ChevronLeft, ChevronRight, BookOpen, Download,
  Volume2, VolumeX, Bookmark, List, Move,
  ZoomIn, ZoomOut, RotateCcw, FileText, Layers, AlertTriangle, RefreshCw
} from 'lucide-react';

interface EBookReaderModalProps {
  document: StudyDocument;
  onClose: () => void;
  onIncrementRead?: () => void;
}

type ReaderViewMode = '3d' | 'native_pdf' | 'text';

export const EBookReaderModal: React.FC<EBookReaderModalProps> = ({
  document,
  onClose,
  onIncrementRead,
}) => {
  const initialDirectPdfUrl = useMemo(() => {
    if (document.pdfDataUrl && document.pdfDataUrl.trim()) return document.pdfDataUrl;
    if (
      document.fileUrl &&
      (document.fileUrl.startsWith('data:application/pdf') ||
        document.fileUrl.startsWith('blob:') ||
        (document.fileType === 'pdf' && document.fileUrl.trim().length > 0))
    ) {
      return document.fileUrl;
    }
    return null;
  }, [document.pdfDataUrl, document.fileUrl, document.fileType]);

  const [activePdfUrl, setActivePdfUrl] = useState<string | null>(initialDirectPdfUrl);
  const [pdfLookupDone, setPdfLookupDone] = useState<boolean>(
    Boolean(initialDirectPdfUrl) || document.fileType !== 'pdf'
  );
  const [pdfFailed, setPdfFailed] = useState<boolean>(false);
  const [pdfErrorMsg, setPdfErrorMsg] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<ReaderViewMode>('3d');

  const textPages = useMemo<DocumentPage[]>(() => document.pages || [], [document.pages]);
  const hasPdfBinary = Boolean(activePdfUrl);
  const usePdfCanvas = Boolean(hasPdfBinary && !pdfFailed && viewMode === '3d');

  // Current left page index in 2-page view (0-based)
  const [currentPageIndex, setCurrentPageIndex] = useState<number>(0);
  const [totalPdfPages, setTotalPdfPages] = useState<number>(() =>
    Math.max(1, document.totalPages || document.totalPageCount || textPages.length || 1)
  );
  const [pdfOutline, setPdfOutline] = useState<{ title: string; pageNumber: number }[]>(
    document.outline || []
  );
  const [paperTheme, setPaperTheme] = useState<'sepia' | 'white' | 'dark'>('sepia');
  const [zoomLevel, setZoomLevel] = useState<number>(100);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const dragStartRef = useRef<{
    pointerId: number;
    pointerX: number;
    pointerY: number;
    startPanX: number;
    startPanY: number;
  } | null>(null);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(true);
  const [showToc, setShowToc] = useState<boolean>(false);
  const [isTwoPageView, setIsTwoPageView] = useState<boolean>(true);

  // 3D Flip state
  const [isFlipping, setIsFlipping] = useState<boolean>(false);
  const [flipDirection, setFlipDirection] = useState<'next' | 'prev'>('next');
  const [flipRotated, setFlipRotated] = useState<boolean>(false);

  // Cached page images & per-page failure tracking (prevents infinite spinner!)
  const [pageCache, setPageCache] = useState<Record<number, string>>({});
  const [failedPages, setFailedPages] = useState<Record<number, boolean>>({});
  const [loadingPdfMeta, setLoadingPdfMeta] = useState<boolean>(false);
  const [renderRetryToken, setRenderRetryToken] = useState<number>(0);

  const containerRef = useRef<HTMLDivElement | null>(null);

  const clampPan = (x: number, y: number, zoom: number) => {
    if (zoom <= 100) return { x: 0, y: 0 };
    const ratio = (zoom - 100) / 100;
    const maxX = Math.round(ratio * (isTwoPageView ? 700 : 420) + 180);
    const maxY = Math.round(ratio * 480 + 160);
    return {
      x: Math.max(-maxX, Math.min(maxX, x)),
      y: Math.max(-maxY, Math.min(maxY, y)),
    };
  };

  // Auto-reset pan when changing page, switching view mode, or returning to <=100% zoom
  useEffect(() => {
    if (zoomLevel <= 100) {
      setPan({ x: 0, y: 0 });
    } else {
      setPan((prev) => clampPan(prev.x, prev.y, zoomLevel));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zoomLevel, isTwoPageView]);

  useEffect(() => {
    setPan({ x: 0, y: 0 });
  }, [currentPageIndex, viewMode]);

  const handleViewportPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (viewMode !== '3d' || zoomLevel <= 100) return;
    // Do not hijack clicks on buttons/links inside overlays
    if ((e.target as HTMLElement).closest('button, a, input, select')) return;
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic pointer events without active pointer id
    }
    dragStartRef.current = {
      pointerId: e.pointerId,
      pointerX: e.clientX,
      pointerY: e.clientY,
      startPanX: pan.x,
      startPanY: pan.y,
    };
    setIsDragging(true);
  };

  const handleViewportPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStartRef.current) return;
    const dx = e.clientX - dragStartRef.current.pointerX;
    const dy = e.clientY - dragStartRef.current.pointerY;
    setPan(
      clampPan(
        dragStartRef.current.startPanX + dx,
        dragStartRef.current.startPanY + dy,
        zoomLevel
      )
    );
  };

  const handleViewportPointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStartRef.current) return;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore if capture was not set
    }
    dragStartRef.current = null;
    setIsDragging(false);
  };

  const handleViewportWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (viewMode !== '3d') return;
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      const step = e.deltaY < 0 ? 25 : -25;
      setZoomLevel((z) => Math.max(75, Math.min(250, z + step)));
      return;
    }
    if (zoomLevel > 100) {
      e.preventDefault();
      setPan((prev) => clampPan(prev.x - e.deltaX, prev.y - e.deltaY, zoomLevel));
    }
  };

  // Step 1: Resolve PDF binary from IndexedDB if not inline
  useEffect(() => {
    let mounted = true;
    setPdfFailed(false);
    setPdfErrorMsg(null);
    setPageCache({});
    setFailedPages({});
    setCurrentPageIndex(0);

    if (initialDirectPdfUrl) {
      setActivePdfUrl(initialDirectPdfUrl);
      setPdfLookupDone(true);
      return;
    }

    if (document.fileType !== 'pdf') {
      setActivePdfUrl(null);
      setPdfLookupDone(true);
      return;
    }

    setPdfLookupDone(false);
    StorageService.getDocumentPdf(document.id)
      .then((url) => {
        if (!mounted) return;
        setActivePdfUrl(url || null);
        setPdfLookupDone(true);
        if (!url && textPages.length > 0) {
          setTotalPdfPages(textPages.length);
        }
      })
      .catch(() => {
        if (!mounted) return;
        setActivePdfUrl(null);
        setPdfLookupDone(true);
      });

    return () => {
      mounted = false;
    };
  }, [document.id, document.fileType, initialDirectPdfUrl, textPages.length]);

  useEffect(() => {
    if (onIncrementRead) onIncrementRead();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [document.id]);

  // Responsive two-page vs single-page view
  useEffect(() => {
    const handleResize = () => {
      setIsTwoPageView(window.innerWidth >= 1024);
    };
    handleResize();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Step 2: Load PDF metadata & outline via fast local PDF.js worker
  useEffect(() => {
    if (!hasPdfBinary || !activePdfUrl || pdfFailed) return;

    let isMounted = true;
    setLoadingPdfMeta(true);

    PdfRendererService.loadPdf(document.id, activePdfUrl)
      .then((loaded) => {
        if (!isMounted) return;
        if (loaded.numPages && loaded.numPages > 0) {
          setTotalPdfPages(loaded.numPages);
        }
        if (loaded.outline && loaded.outline.length > 0) {
          setPdfOutline(loaded.outline);
        }
        setLoadingPdfMeta(false);
      })
      .catch((err) => {
        console.warn('PDF.js canvas fallback notice:', err);
        if (!isMounted) return;
        setLoadingPdfMeta(false);
        setPdfFailed(true);
        setPdfErrorMsg(err?.message || 'Không thể dựng ảnh PDF bằng canvas.');
        // Automatically switch to native PDF viewer so the user sees content immediately
        setViewMode('native_pdf');
      });

    return () => {
      isMounted = false;
    };
  }, [document.id, activePdfUrl, hasPdfBinary, pdfFailed, renderRetryToken]);

  // Step 3: Render ONLY visible page(s) first at fast 1.4x scale, then defer prefetch of next 2 pages
  useEffect(() => {
    if (!usePdfCanvas || !activePdfUrl || loadingPdfMeta) return;

    let isMounted = true;
    const visiblePages = (
      isTwoPageView ? [currentPageIndex + 1, currentPageIndex + 2] : [currentPageIndex + 1]
    ).filter((p) => p >= 1 && p <= totalPdfPages);

    const renderSinglePage = (pageNum: number) => {
      if (pageCache[pageNum] || failedPages[pageNum]) return;
      PdfRendererService.renderPageToDataUrl(document.id, activePdfUrl, pageNum, 1.4)
        .then((url) => {
          if (isMounted) {
            setPageCache((prev) => ({ ...prev, [pageNum]: url }));
          }
        })
        .catch(() => {
          if (isMounted) {
            setFailedPages((prev) => ({ ...prev, [pageNum]: true }));
          }
        });
    };

    // Immediate render of visible page(s)
    visiblePages.forEach(renderSinglePage);

    // Deferred light prefetch of next 2 pages only (prevents CPU spikes)
    const prefetchTimer = window.setTimeout(() => {
      if (!isMounted) return;
      const upcoming = [currentPageIndex + 3, currentPageIndex + 4].filter(
        (p) => p >= 1 && p <= totalPdfPages
      );
      upcoming.forEach(renderSinglePage);
    }, 250);

    return () => {
      isMounted = false;
      window.clearTimeout(prefetchTimer);
    };
  }, [
    currentPageIndex,
    totalPdfPages,
    usePdfCanvas,
    loadingPdfMeta,
    isTwoPageView,
    document.id,
    activePdfUrl,
    pageCache,
    failedPages,
    renderRetryToken,
  ]);

  // Web Audio API: Lightweight paper swoosh sound
  const playPageFlipSound = () => {
    if (!soundEnabled) return;
    try {
      const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioContextClass) return;
      const ctx = new AudioContextClass();
      const bufferSize = Math.floor(ctx.sampleRate * 0.14);
      const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const data = buffer.getChannelData(0);

      for (let i = 0; i < bufferSize; i++) {
        const white = Math.random() * 2 - 1;
        const envelope = Math.sin((i / bufferSize) * Math.PI);
        data[i] = white * envelope * 0.14;
      }

      const noise = ctx.createBufferSource();
      noise.buffer = buffer;

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(1600, ctx.currentTime);

      noise.connect(filter);
      filter.connect(ctx.destination);
      noise.start();
      window.setTimeout(() => {
        ctx.close().catch(() => {});
      }, 250);
    } catch {
      // Audio policy safe
    }
  };

  const effectiveTotalPages = useMemo(() => {
    if (viewMode === 'text' && textPages.length > 0) return textPages.length;
    return Math.max(1, totalPdfPages, textPages.length);
  }, [viewMode, totalPdfPages, textPages.length]);

  const pagesStep = viewMode === '3d' && isTwoPageView ? 2 : 1;
  const maxPageIndex = Math.max(0, effectiveTotalPages - 1);

  const goToNextPage = () => {
    if (currentPageIndex >= maxPageIndex || isFlipping) return;
    if (viewMode !== '3d' || !isTwoPageView) {
      setCurrentPageIndex((prev) => Math.min(maxPageIndex, prev + pagesStep));
      playPageFlipSound();
      return;
    }

    setIsFlipping(true);
    setFlipDirection('next');
    setFlipRotated(false);
    playPageFlipSound();

    requestAnimationFrame(() => {
      setFlipRotated(true);
    });

    window.setTimeout(() => {
      setCurrentPageIndex((prev) => Math.min(maxPageIndex, prev + pagesStep));
      setIsFlipping(false);
      setFlipRotated(false);
    }, 420);
  };

  const goToPrevPage = () => {
    if (currentPageIndex <= 0 || isFlipping) return;
    if (viewMode !== '3d' || !isTwoPageView) {
      setCurrentPageIndex((prev) => Math.max(0, prev - pagesStep));
      playPageFlipSound();
      return;
    }

    setIsFlipping(true);
    setFlipDirection('prev');
    setFlipRotated(false);
    playPageFlipSound();

    requestAnimationFrame(() => {
      setFlipRotated(true);
    });

    window.setTimeout(() => {
      setCurrentPageIndex((prev) => Math.max(0, prev - pagesStep));
      setIsFlipping(false);
      setFlipRotated(false);
    }, 420);
  };

  const jumpToPage = (pageNum: number) => {
    const targetIdx = Math.max(0, Math.min(maxPageIndex, pageNum - 1));
    const normalizedIdx =
      viewMode === '3d' && isTwoPageView && targetIdx % 2 !== 0 ? targetIdx - 1 : targetIdx;
    setCurrentPageIndex(normalizedIdx);
    playPageFlipSound();
  };

  // Keyboard navigation
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (viewMode !== 'native_pdf') {
        if (e.key === 'ArrowRight' || e.key === 'PageDown') {
          goToNextPage();
        } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
          goToPrevPage();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentPageIndex, isFlipping, maxPageIndex, isTwoPageView, viewMode]);

  const themeClasses = {
    sepia: 'bg-[#fbf7ed] text-[#2c2214] border-[#e4d7bf]',
    white: 'bg-[#ffffff] text-[#111827] border-slate-200',
    dark: 'bg-[#181d27] text-slate-100 border-slate-800',
  };

  const handleRetryPdf = () => {
    PdfRendererService.clearCache(document.id);
    setPdfFailed(false);
    setPdfErrorMsg(null);
    setFailedPages({});
    setPageCache({});
    setViewMode('3d');
    setRenderRetryToken((n) => n + 1);
  };

  const handleDownloadBook = async () => {
    const urlToDownload = activePdfUrl || (await StorageService.getDocumentPdf(document.id));
    if (urlToDownload) {
      const a = window.document.createElement('a');
      a.href = urlToDownload;
      a.download = document.title.toLowerCase().endsWith('.pdf')
        ? document.title
        : `${document.title.replace(/[/?<>\\:*|":]/g, '_')}.pdf`;
      window.document.body.appendChild(a);
      a.click();
      window.document.body.removeChild(a);
      return;
    }

    const element = window.document.createElement('a');
    const file = new Blob(
      [
        `# ${document.title}\nTác giả: ${document.author}\nMôn: ${document.subject}\n\n` +
          textPages
            .map((p: DocumentPage) => `## Trang ${p.pageNumber}: ${p.title || ''}\n${p.content}`)
            .join('\n\n---\n\n'),
      ],
      { type: 'text/markdown;charset=utf-8' }
    );
    const objUrl = URL.createObjectURL(file);
    element.href = objUrl;
    element.download = `${document.title.replace(/[/?<>\\:*|":]/g, '_')}.md`;
    window.document.body.appendChild(element);
    element.click();
    window.document.body.removeChild(element);
    window.setTimeout(() => URL.revokeObjectURL(objUrl), 1500);
  };

  const renderTextPageContent = (pageNumber: number, isRightSide: boolean) => {
    const textPage = textPages[pageNumber - 1];
    if (textPage && textPage.content && textPage.content.trim()) {
      return (
        <div className="w-full h-full p-6 sm:p-8 overflow-y-auto space-y-4 relative flex flex-col justify-between select-text">
          <div className="space-y-3">
            <div className="pb-2 border-b border-current/15 flex items-center justify-between gap-2">
              <span className="text-[10px] font-bold uppercase tracking-wider opacity-75 truncate">
                {textPage.chapter || document.title}
              </span>
              <span className="font-mono text-[11px] font-bold opacity-60 shrink-0">
                Trang {pageNumber}
              </span>
            </div>
            <h3 className="text-sm sm:text-base font-extrabold text-inherit">
              {textPage.title || `Trang ${pageNumber}`}
            </h3>
            <div className="text-xs sm:text-sm leading-relaxed space-y-2.5 text-inherit">
              <MathText content={textPage.content} />
            </div>
          </div>
          <div
            className={`pt-3 text-[10px] font-mono opacity-55 border-t border-current/10 ${
              isRightSide ? 'text-right' : 'text-left'
            }`}
          >
            Trang {pageNumber} / {effectiveTotalPages}
          </div>
        </div>
      );
    }

    return (
      <div className="w-full h-full p-8 flex flex-col items-center justify-center text-center space-y-3">
        <BookOpen className="w-9 h-9 opacity-40 text-amber-500" />
        <h4 className="font-bold text-sm">{document.title} — Trang {pageNumber}</h4>
        <p className="text-xs opacity-70 max-w-xs leading-relaxed">
          {document.description || 'Nội dung tóm tắt tài liệu ôn thi THPTQG & V-ACT 2027.'}
        </p>
        {hasPdfBinary && (
          <button
            type="button"
            onClick={() => setViewMode('native_pdf')}
            className="mt-2 px-3.5 py-2 rounded-xl bg-amber-500 text-slate-950 text-xs font-bold cursor-pointer hover:bg-amber-400 transition"
          >
            Mở bằng Trình Xem PDF Gốc
          </button>
        )}
      </div>
    );
  };

  /**
   * Universal Single Page Renderer for 3D Book Mode:
   * Never gets trapped on an empty white spinner!
   */
  const renderBookPage = (pageNumber: number, isRightSide: boolean) => {
    if (pageNumber < 1) {
      return (
        <div className="w-full h-full flex items-center justify-center text-slate-400 text-xs italic">
          (Bìa trước sách)
        </div>
      );
    }

    if (pageNumber > effectiveTotalPages) {
      return (
        <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center opacity-60">
          <BookOpen className="w-10 h-10 opacity-40 mb-2" />
          <span className="text-xs italic font-semibold">(Hết nội dung cuốn sách)</span>
          <span className="text-[10px] opacity-75 mt-1">Cảm ơn bạn đã đọc tài liệu</span>
        </div>
      );
    }

    if (!pdfLookupDone) {
      return (
        <div className="w-full h-full flex flex-col items-center justify-center p-8 text-center space-y-3">
          <div className="w-7 h-7 border-2 border-amber-500 border-t-transparent rounded-full animate-spin" />
          <span className="text-xs font-semibold opacity-80">Đang mở dữ liệu sách từ bộ nhớ...</span>
        </div>
      );
    }

    const cachedImg = pageCache[pageNumber];
    const pageErrored = Boolean(failedPages[pageNumber]);

    if (usePdfCanvas && cachedImg) {
      return (
        <div className="w-full h-full p-2 sm:p-3 flex flex-col items-center justify-center bg-white overflow-hidden relative">
          <img
            src={cachedImg}
            alt={`Trang ${pageNumber}`}
            className="max-w-full max-h-full object-contain pointer-events-none drop-shadow-sm select-none"
          />
          <div
            className={`absolute bottom-2 ${
              isRightSide ? 'right-4' : 'left-4'
            } text-[10px] font-mono text-slate-600 bg-white/85 px-1.5 py-0.5 rounded shadow-sm`}
          >
            {pageNumber} / {effectiveTotalPages}
          </div>
        </div>
      );
    }

    if (usePdfCanvas && !cachedImg && !pageErrored) {
      return (
        <div className="w-full h-full flex flex-col items-center justify-center p-8 text-center space-y-3 bg-white text-slate-800">
          <div className="w-8 h-8 border-3 border-amber-500 border-t-transparent rounded-full animate-spin" />
          <span className="text-xs font-semibold">Đang dựng trang {pageNumber}...</span>
          <span className="text-[10px] text-slate-500 font-mono">PDF Local Worker Siêu Tốc</span>
          {hasPdfBinary && (
            <button
              type="button"
              onClick={() => setViewMode('native_pdf')}
              className="mt-1 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-amber-100 text-slate-700 text-[11px] font-bold border border-slate-300 cursor-pointer transition"
            >
              Chuyển sang PDF Gốc ngay
            </button>
          )}
        </div>
      );
    }

    if (usePdfCanvas && pageErrored) {
      // Ultimate self-healing fallback: embed the browser's native PDF renderer directly for this page
      // inside the 3D book slot so even exotic XFA/encrypted-filter PDFs NEVER show a blank white page!
      if (hasPdfBinary && activePdfUrl) {
        return (
          <div className="w-full h-full flex flex-col bg-white relative overflow-hidden">
            <iframe
              src={`${activePdfUrl}#page=${pageNumber}&toolbar=0&navpanes=0&view=Fit`}
              title={`${document.title} - Trang ${pageNumber}`}
              className="w-full h-full border-0 bg-white"
            />
            <div className="absolute bottom-2 left-3 right-3 flex items-center justify-between pointer-events-none">
              <span className="text-[10px] font-mono text-slate-700 bg-white/90 px-2 py-0.5 rounded shadow-sm">
                Trang {pageNumber} / {effectiveTotalPages}
              </span>
              <button
                type="button"
                onClick={() => setViewMode('native_pdf')}
                className="pointer-events-auto px-2.5 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-[10px] font-bold shadow cursor-pointer"
              >
                Mở Toàn Màn Hình PDF
              </button>
            </div>
          </div>
        );
      }

      const fallbackText = textPages[pageNumber - 1];
      if (fallbackText && fallbackText.content) {
        return renderTextPageContent(pageNumber, isRightSide);
      }
      return (
        <div className="w-full h-full p-6 flex flex-col items-center justify-center text-center space-y-3 bg-slate-50 text-slate-800">
          <AlertTriangle className="w-8 h-8 text-amber-500" />
          <div className="text-xs font-bold">Trang {pageNumber} không thể dựng ảnh 3D</div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setViewMode('native_pdf')}
              className="px-3 py-1.5 rounded-xl bg-amber-500 text-slate-950 text-xs font-bold cursor-pointer hover:bg-amber-400"
            >
              Xem bằng PDF Gốc
            </button>
            <button
              type="button"
              onClick={handleRetryPdf}
              className="px-3 py-1.5 rounded-xl bg-slate-200 text-slate-800 text-xs font-semibold cursor-pointer hover:bg-slate-300 flex items-center gap-1"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Thử lại
            </button>
          </div>
        </div>
      );
    }

    return renderTextPageContent(pageNumber, isRightSide);
  };

  const currentLeftNum = currentPageIndex + 1;
  const currentRightNum = currentPageIndex + 2;

  return (
    <div className="fixed inset-0 z-[100] bg-slate-950/98 backdrop-blur-xl flex flex-col overflow-hidden select-none">
      {/* TOP HEADER BAR */}
      <header className="min-h-16 px-4 sm:px-6 py-2 bg-slate-900/95 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3 z-40 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <div className="p-2.5 rounded-2xl bg-amber-500/20 text-amber-400 border border-amber-500/40 shrink-0">
            <BookOpen className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="text-sm sm:text-base font-extrabold text-white truncate max-w-[200px] sm:max-w-md">
                {document.title}
              </h2>
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 font-bold border border-emerald-500/30 uppercase shrink-0">
                {hasPdfBinary ? 'PDF E-Book' : 'E-Book Văn Bản'}
              </span>
            </div>
            <p className="text-[11px] text-slate-400 truncate hidden sm:block">
              {document.subject} • {effectiveTotalPages} trang • Bấm ◀ ▶ để chuyển trang
            </p>
          </div>
        </div>

        {/* View Mode Switcher (Sách 3D | PDF Gốc | Văn Bản) */}
        <div className="flex items-center gap-1 bg-slate-950 p-1 rounded-xl border border-slate-800">
          <button
            type="button"
            onClick={() => setViewMode('3d')}
            className={`px-2.5 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition cursor-pointer ${
              viewMode === '3d'
                ? 'bg-amber-500 text-slate-950 shadow'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Sách 3D</span>
          </button>
          {hasPdfBinary && (
            <button
              type="button"
              onClick={() => setViewMode('native_pdf')}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition cursor-pointer ${
                viewMode === 'native_pdf'
                  ? 'bg-emerald-500 text-slate-950 shadow'
                  : 'text-slate-400 hover:text-white'
              }`}
              title="Trình xem PDF gốc siêu nhanh của trình duyệt"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>PDF Gốc</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setViewMode('text')}
            className={`px-2.5 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition cursor-pointer ${
              viewMode === 'text'
                ? 'bg-sky-500 text-slate-950 shadow'
                : 'text-slate-400 hover:text-white'
            }`}
            title="Chế độ đọc văn bản & công thức sắc nét"
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span>Văn Bản</span>
          </button>
        </div>

        {/* Right controls */}
        <div className="flex items-center gap-2 shrink-0">
          {viewMode !== 'native_pdf' && (
            <>
              <button
                type="button"
                onClick={() => setShowToc(!showToc)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 border transition cursor-pointer ${
                  showToc
                    ? 'bg-amber-500 text-slate-950 border-amber-400 shadow-md shadow-amber-500/20'
                    : 'bg-slate-800/80 text-slate-200 border-slate-700 hover:bg-slate-700'
                }`}
                title="Mở mục lục sách"
              >
                <List className="w-4 h-4" />
                <span className="hidden md:inline">Mục Lục</span>
              </button>

              <div className="flex items-center gap-1 bg-slate-800/80 p-1 rounded-xl border border-slate-700">
                <button
                  type="button"
                  onClick={() => setZoomLevel((z) => Math.max(75, z - 25))}
                  className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-700 transition cursor-pointer"
                  title="Thu nhỏ (-)"
                  aria-label="Thu nhỏ trang sách"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <span className="text-[11px] font-mono font-bold text-amber-300 px-1 min-w-[38px] text-center">
                  {zoomLevel}%
                </span>
                <button
                  type="button"
                  onClick={() => setZoomLevel((z) => Math.min(250, z + 25))}
                  className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-700 transition cursor-pointer"
                  title="Phóng to (+)"
                  aria-label="Phóng to trang sách"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
                {(zoomLevel !== 100 || pan.x !== 0 || pan.y !== 0) && (
                  <button
                    type="button"
                    onClick={() => {
                      setZoomLevel(100);
                      setPan({ x: 0, y: 0 });
                    }}
                    className="p-1 rounded-lg text-slate-400 hover:text-amber-300 transition cursor-pointer"
                    title="Khôi phục 100% & căn giữa"
                    aria-label="Khôi phục 100%"
                  >
                    <RotateCcw className="w-3 h-3" />
                  </button>
                )}
              </div>

              <div className="hidden sm:flex items-center gap-1 bg-slate-800/80 p-1 rounded-xl border border-slate-700">
                <button
                  type="button"
                  onClick={() => setPaperTheme('sepia')}
                  className={`w-5 h-5 rounded-md transition cursor-pointer ${
                    paperTheme === 'sepia' ? 'ring-2 ring-amber-400' : ''
                  }`}
                  style={{ backgroundColor: '#fbf7ed' }}
                  title="Giấy Sepia dịu mắt"
                />
                <button
                  type="button"
                  onClick={() => setPaperTheme('white')}
                  className={`w-5 h-5 rounded-md transition cursor-pointer ${
                    paperTheme === 'white' ? 'ring-2 ring-amber-400' : ''
                  }`}
                  style={{ backgroundColor: '#ffffff' }}
                  title="Giấy Trắng thanh lịch"
                />
                <button
                  type="button"
                  onClick={() => setPaperTheme('dark')}
                  className={`w-5 h-5 rounded-md transition cursor-pointer ${
                    paperTheme === 'dark' ? 'ring-2 ring-amber-400' : ''
                  }`}
                  style={{ backgroundColor: '#181d27' }}
                  title="Chế độ Tối"
                />
              </div>

              <button
                type="button"
                onClick={() => setSoundEnabled(!soundEnabled)}
                className="p-2 rounded-xl bg-slate-800/80 hover:bg-slate-700 text-slate-300 transition cursor-pointer"
                title={soundEnabled ? 'Tắt âm thanh lật trang' : 'Bật âm thanh lật trang'}
              >
                {soundEnabled ? (
                  <Volume2 className="w-4 h-4 text-emerald-400" />
                ) : (
                  <VolumeX className="w-4 h-4 text-slate-500" />
                )}
              </button>
            </>
          )}

          <button
            type="button"
            onClick={handleDownloadBook}
            className="p-2 rounded-xl bg-slate-800/80 hover:bg-amber-500 hover:text-slate-950 text-slate-300 transition cursor-pointer"
            title="Tải sách / tài liệu về máy"
          >
            <Download className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={onClose}
            className="p-2.5 rounded-2xl bg-rose-500/20 hover:bg-rose-500 text-rose-300 hover:text-white border border-rose-500/40 transition cursor-pointer ml-1"
            title="Đóng chế độ xem sách (Esc)"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </header>

      {/* Optional PDF fallback notice */}
      {pdfFailed && pdfErrorMsg && (
        <div className="px-4 py-2 bg-amber-500/15 border-b border-amber-500/30 text-amber-200 text-xs flex items-center justify-between gap-3">
          <span>
            Chế độ dựng ảnh PDF 3D gặp lỗi ({pdfErrorMsg}). Hệ thống đã tự động chuyển sang trình xem ổn định.
          </span>
          <button
            type="button"
            onClick={handleRetryPdf}
            className="px-2.5 py-1 rounded-lg bg-amber-500/25 hover:bg-amber-500/40 text-amber-200 font-bold shrink-0 cursor-pointer"
          >
            Thử lại 3D
          </button>
        </div>
      )}

      {/* MAIN READING ARENA */}
      <div
        ref={containerRef}
        className="relative flex-1 flex overflow-hidden p-2 sm:p-5 items-center justify-center bg-gradient-to-b from-slate-950 via-slate-900 to-slate-950"
      >
        {/* Slide-out Table of Contents */}
        {showToc && viewMode !== 'native_pdf' && (
          <div className="absolute left-4 top-4 bottom-4 w-72 sm:w-80 bg-slate-900/95 border border-slate-700/80 rounded-3xl shadow-2xl z-40 p-4 flex flex-col backdrop-blur-xl">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <span className="text-xs font-bold uppercase tracking-wider text-amber-400 flex items-center gap-1.5">
                <Bookmark className="w-4 h-4" />
                Mục Lục ({effectiveTotalPages} trang)
              </span>
              <button
                type="button"
                onClick={() => setShowToc(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-white cursor-pointer"
                title="Đóng mục lục"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto space-y-1.5 pt-3 pr-1 text-xs">
              {pdfOutline.length > 0
                ? pdfOutline.map((item, idx) => (
                    <button
                      type="button"
                      key={idx}
                      onClick={() => {
                        jumpToPage(item.pageNumber);
                        setShowToc(false);
                      }}
                      className={`w-full text-left p-2.5 rounded-xl border transition flex items-center justify-between gap-2 cursor-pointer ${
                        currentPageIndex + 1 === item.pageNumber ||
                        (viewMode === '3d' && isTwoPageView && currentPageIndex + 2 === item.pageNumber)
                          ? 'bg-amber-500/20 text-amber-300 border-amber-500/40 font-bold'
                          : 'bg-slate-950/60 border-slate-800 text-slate-300 hover:bg-slate-800/80'
                      }`}
                    >
                      <span className="truncate">{item.title}</span>
                      <span className="font-mono text-[10px] text-amber-400 bg-amber-500/10 px-1.5 py-0.5 rounded shrink-0">
                        Trang {item.pageNumber}
                      </span>
                    </button>
                  ))
                : Array.from({ length: effectiveTotalPages }).map((_, idx) => {
                    const tp = textPages[idx];
                    return (
                      <button
                        type="button"
                        key={idx}
                        onClick={() => {
                          jumpToPage(idx + 1);
                          setShowToc(false);
                        }}
                        className={`w-full text-left p-2.5 rounded-xl border transition flex items-center justify-between gap-2 cursor-pointer ${
                          currentPageIndex === idx ||
                          (viewMode === '3d' && isTwoPageView && currentPageIndex + 1 === idx)
                            ? 'bg-amber-500/20 text-amber-300 border-amber-500/40 font-bold'
                            : 'bg-slate-950/60 border-slate-800 text-slate-300 hover:bg-slate-800/80'
                        }`}
                      >
                        <span className="truncate">
                          {tp?.title ? `Trang ${idx + 1}: ${tp.title}` : `Trang ${idx + 1}`}
                        </span>
                        <ChevronRight className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                      </button>
                    );
                  })}
            </div>
          </div>
        )}

        {/* MODE A: NATIVE BROWSER PDF VIEWER */}
        {viewMode === 'native_pdf' && activePdfUrl && (
          <div className="w-full h-full max-w-6xl rounded-2xl overflow-hidden border border-slate-700 bg-white shadow-2xl">
            <iframe
              src={activePdfUrl}
              title={document.title}
              className="w-full h-full border-0 bg-white"
            />
          </div>
        )}

        {/* MODE B: CLEAN SINGLE-COLUMN TEXT & MATH READER */}
        {viewMode === 'text' && (
          <div className="w-full h-full max-w-4xl flex flex-col items-center justify-center overflow-hidden">
            <div
              className={`w-full h-full rounded-3xl border shadow-2xl overflow-hidden transition-colors ${themeClasses[paperTheme]}`}
              style={{
                fontSize: `${Math.round((zoomLevel / 100) * 100)}%`,
              }}
            >
              {renderTextPageContent(currentLeftNum, false)}
            </div>
          </div>
        )}

        {/* MODE C: 3D TWO-PAGE OPEN BOOK SPREAD (Interactive Zoom + Free Pan) */}
        {viewMode === '3d' && (
          <div
            data-testid="ebook-3d-viewport"
            data-zoom={zoomLevel}
            data-pan-x={Math.round(pan.x)}
            data-pan-y={Math.round(pan.y)}
            onPointerDown={handleViewportPointerDown}
            onPointerMove={handleViewportPointerMove}
            onPointerUp={handleViewportPointerEnd}
            onPointerCancel={handleViewportPointerEnd}
            onWheel={handleViewportWheel}
            className={`relative w-full h-full flex items-center justify-center overflow-hidden ${
              zoomLevel > 100
                ? isDragging
                  ? 'cursor-grabbing select-none touch-none'
                  : 'cursor-grab select-none touch-none'
                : ''
            }`}
          >
            {/* Floating Pan Guide & Reset Position Control when zoomed in */}
            {zoomLevel > 100 && (
              <div className="absolute bottom-3 right-3 z-30 flex items-center gap-2 px-3 py-1.5 rounded-xl bg-slate-950/90 border border-amber-500/40 shadow-xl backdrop-blur-md text-[11px] text-amber-200">
                <Move className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span className="hidden sm:inline">Kéo chuột hoặc cuộn để xem mọi góc trang</span>
                <span className="sm:hidden">Kéo để di chuyển</span>
                {(pan.x !== 0 || pan.y !== 0) && (
                  <button
                    type="button"
                    onClick={() => setPan({ x: 0, y: 0 })}
                    className="ml-1 px-2 py-0.5 rounded-lg bg-amber-500/20 hover:bg-amber-500 text-amber-300 hover:text-slate-950 font-bold transition cursor-pointer"
                    aria-label="Đặt lại vị trí trang"
                  >
                    Đặt lại vị trí
                  </button>
                )}
              </div>
            )}

            <div
              className={`relative flex items-center justify-center max-w-full max-h-full ${
                isDragging ? '' : 'transition-transform duration-200 ease-out'
              }`}
              style={{
                transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoomLevel / 100})`,
                transformOrigin: 'center center',
                willChange: 'transform',
              }}
            >
            <div
              className="relative flex rounded-2xl shadow-[0_25px_70px_-15px_rgba(0,0,0,0.95)] border-4 border-slate-800 overflow-hidden"
              style={{
                perspective: '2500px',
                maxWidth: isTwoPageView ? '1180px' : '600px',
                height: '76vh',
                minHeight: '460px',
              }}
            >
              {/* LEFT PAGE */}
              <div
                className={`w-[320px] sm:w-[480px] lg:w-[580px] h-full flex flex-col relative overflow-hidden transition-colors ${themeClasses[paperTheme]}`}
                style={{
                  boxShadow: 'inset -20px 0 30px -15px rgba(0,0,0,0.25)',
                }}
              >
                {renderBookPage(
                  isFlipping && flipDirection === 'prev'
                    ? Math.max(1, currentLeftNum - 2)
                    : currentLeftNum,
                  false
                )}
              </div>

              {/* Middle Spine Crease */}
              <div
                className="absolute left-1/2 top-0 bottom-0 w-8 -ml-4 pointer-events-none z-20 hidden lg:block"
                style={{
                  background:
                    'linear-gradient(to right, rgba(0,0,0,0.45) 0%, rgba(0,0,0,0.08) 40%, rgba(0,0,0,0.04) 50%, rgba(0,0,0,0.08) 60%, rgba(0,0,0,0.45) 100%)',
                }}
              />

              {/* RIGHT PAGE */}
              {isTwoPageView && (
                <div
                  className={`w-[320px] sm:w-[480px] lg:w-[580px] h-full flex flex-col relative overflow-hidden transition-colors ${themeClasses[paperTheme]}`}
                  style={{
                    boxShadow: 'inset 20px 0 30px -15px rgba(0,0,0,0.25)',
                  }}
                >
                  {renderBookPage(
                    isFlipping && flipDirection === 'next' ? currentRightNum + 2 : currentRightNum,
                    true
                  )}
                </div>
              )}

              {/* 2-FACED 3D PAGE CURL LEAF */}
              {isFlipping && isTwoPageView && (
                <div
                  className="absolute top-0 bottom-0 w-1/2 z-30 pointer-events-none"
                  style={{
                    left: flipDirection === 'next' ? '50%' : '0%',
                    transformOrigin: flipDirection === 'next' ? 'left center' : 'right center',
                    transformStyle: 'preserve-3d',
                    transition: 'transform 420ms cubic-bezier(0.25, 0.46, 0.45, 0.94)',
                    transform: flipRotated
                      ? flipDirection === 'next'
                        ? 'rotateY(-180deg)'
                        : 'rotateY(180deg)'
                      : 'rotateY(0deg)',
                    boxShadow: flipRotated
                      ? flipDirection === 'next'
                        ? '-25px 0 45px rgba(0,0,0,0.6)'
                        : '25px 0 45px rgba(0,0,0,0.6)'
                      : '0 0 10px rgba(0,0,0,0.2)',
                  }}
                >
                  <div
                    className={`absolute inset-0 overflow-hidden ${themeClasses[paperTheme]}`}
                    style={{
                      backfaceVisibility: 'hidden',
                      WebkitBackfaceVisibility: 'hidden',
                    }}
                  >
                    {renderBookPage(
                      flipDirection === 'next' ? currentRightNum : currentLeftNum,
                      flipDirection === 'next'
                    )}
                  </div>
                  <div
                    className={`absolute inset-0 overflow-hidden ${themeClasses[paperTheme]}`}
                    style={{
                      backfaceVisibility: 'hidden',
                      WebkitBackfaceVisibility: 'hidden',
                      transform: 'rotateY(180deg)',
                    }}
                  >
                    {renderBookPage(
                      flipDirection === 'next' ? currentRightNum + 1 : currentLeftNum - 1,
                      flipDirection !== 'next'
                    )}
                  </div>
                </div>
              )}
            </div>
            </div>
          </div>
        )}

        {/* Side Navigation Arrows (hidden in native PDF iframe mode) */}
        {viewMode !== 'native_pdf' && (
          <>
            <button
              type="button"
              onClick={goToPrevPage}
              disabled={currentPageIndex <= 0 || isFlipping}
              className={`absolute left-2 sm:left-6 top-1/2 -translate-y-1/2 p-3 sm:p-4 rounded-full bg-slate-900/90 hover:bg-amber-500 hover:text-slate-950 text-white border border-slate-700 shadow-2xl transition-all z-30 ${
                currentPageIndex <= 0 || isFlipping
                  ? 'opacity-30 cursor-not-allowed'
                  : 'cursor-pointer hover:scale-110 active:scale-95'
              }`}
              title="Trang trước (Mũi tên trái)"
            >
              <ChevronLeft className="w-6 h-6" />
            </button>

            <button
              type="button"
              onClick={goToNextPage}
              disabled={currentPageIndex >= maxPageIndex || isFlipping}
              className={`absolute right-2 sm:right-6 top-1/2 -translate-y-1/2 p-3 sm:p-4 rounded-full bg-slate-900/90 hover:bg-amber-500 hover:text-slate-950 text-white border border-slate-700 shadow-2xl transition-all z-30 ${
                currentPageIndex >= maxPageIndex || isFlipping
                  ? 'opacity-30 cursor-not-allowed'
                  : 'cursor-pointer hover:scale-110 active:scale-95'
              }`}
              title="Trang sau (Mũi tên phải)"
            >
              <ChevronRight className="w-6 h-6" />
            </button>
          </>
        )}
      </div>

      {/* BOTTOM CONTROL BAR */}
      {viewMode !== 'native_pdf' && (
        <footer className="h-14 px-4 sm:px-8 bg-slate-900/95 border-t border-slate-800 flex items-center justify-between gap-4 z-40 shrink-0">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => jumpToPage(1)}
              disabled={currentPageIndex <= 0}
              className="text-[11px] font-bold text-slate-400 hover:text-amber-300 disabled:opacity-30 transition hidden sm:block cursor-pointer"
            >
              Về đầu trang
            </button>
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={goToPrevPage}
              disabled={currentPageIndex <= 0 || isFlipping}
              className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 disabled:opacity-30 transition cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>

            <div className="flex items-center gap-1.5 bg-slate-950 px-3 py-1 rounded-xl border border-slate-800 text-xs font-mono font-bold text-amber-300">
              <span>Trang</span>
              <input
                type="number"
                min={1}
                max={effectiveTotalPages}
                value={currentLeftNum}
                onChange={(e) => {
                  const val = parseInt(e.target.value, 10);
                  if (!isNaN(val)) jumpToPage(val);
                }}
                className="w-12 text-center bg-slate-900 border border-slate-700 rounded text-amber-400 font-bold focus:outline-none"
              />
              <span className="text-slate-400 font-normal">/ {effectiveTotalPages}</span>
            </div>

            <button
              type="button"
              onClick={goToNextPage}
              disabled={currentPageIndex >= maxPageIndex || isFlipping}
              className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 disabled:opacity-30 transition cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => jumpToPage(effectiveTotalPages)}
              disabled={currentPageIndex >= maxPageIndex}
              className="text-[11px] font-bold text-slate-400 hover:text-amber-300 disabled:opacity-30 transition hidden sm:block cursor-pointer"
            >
              Trang cuối
            </button>
          </div>
        </footer>
      )}
    </div>
  );
};
