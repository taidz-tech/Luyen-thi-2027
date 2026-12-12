/**
 * High-performance Local-Worker PDF Rendering & Caching Service
 * Uses Vite-bundled pdf.worker.min.mjs (zero CDN failures/CORS errors),
 * binary ArrayBuffer/Blob input (no main-thread atob freeze),
 * in-flight render deduplication, and bounded LRU page cache.
 */
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

if (typeof window !== 'undefined') {
  pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
}

export interface LoadedPdfDoc {
  pdf: any;
  numPages: number;
  outline: { title: string; pageNumber: number }[];
}

export type PdfSourceInput = string | Uint8Array | ArrayBuffer | Blob;

const pdfDocCache = new Map<string, Promise<LoadedPdfDoc>>();
const renderedPageCache = new Map<string, string>();
const inFlightPageRenders = new Map<string, Promise<string>>();
const MAX_CACHED_PAGES = 16;

function setLruCache(key: string, value: string) {
  if (renderedPageCache.has(key)) {
    renderedPageCache.delete(key);
  }
  renderedPageCache.set(key, value);
  if (renderedPageCache.size > MAX_CACHED_PAGES) {
    const oldestKey = renderedPageCache.keys().next().value;
    if (oldestKey) renderedPageCache.delete(oldestKey);
  }
}

async function resolvePdfBytes(input: PdfSourceInput): Promise<Uint8Array | null> {
  if (input instanceof Uint8Array) {
    return new Uint8Array(input.buffer.slice(input.byteOffset, input.byteOffset + input.byteLength));
  }
  if (input instanceof ArrayBuffer) {
    return new Uint8Array(input.slice(0));
  }
  if (typeof Blob !== 'undefined' && input instanceof Blob) {
    const ab = await input.arrayBuffer();
    return new Uint8Array(ab);
  }

  const rawStr = String(input || '').trim();
  if (!rawStr) return null;

  if (rawStr.startsWith('blob:') || rawStr.startsWith('http://') || rawStr.startsWith('https://') || rawStr.startsWith('/')) {
    const resp = await fetch(rawStr);
    if (!resp.ok) throw new Error(`Không tải được tệp PDF (${resp.status})`);
    const ab = await resp.arrayBuffer();
    return new Uint8Array(ab);
  }

  // Data URL or raw base64: use fetch(dataUrl) for fast native browser decoding instead of slow JS char loop
  if (rawStr.startsWith('data:')) {
    const resp = await fetch(rawStr);
    const ab = await resp.arrayBuffer();
    return new Uint8Array(ab);
  }

  // Fallback for raw base64 string without data: prefix
  const dataUrl = `data:application/pdf;base64,${rawStr.replace(/\s+/g, '')}`;
  const resp = await fetch(dataUrl);
  const ab = await resp.arrayBuffer();
  return new Uint8Array(ab);
}

export const PdfRendererService = {
  /**
   * Load PDF document from Blob, ArrayBuffer, Object URL, or Data URL.
   * Always clones bytes so PDF.js worker transfer never detaches caller buffers.
   */
  async loadPdf(docId: string, pdfSource: PdfSourceInput): Promise<LoadedPdfDoc> {
    if (pdfDocCache.has(docId)) {
      return pdfDocCache.get(docId)!;
    }

    const loadPromise = (async () => {
      if (typeof window !== 'undefined' && !pdfjsLib.GlobalWorkerOptions.workerSrc) {
        pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
      }

      const bytes = await resolvePdfBytes(pdfSource);
      if (!bytes || bytes.byteLength === 0) {
        throw new Error('Dữ liệu PDF rỗng hoặc không hợp lệ.');
      }

      const loadingTask = pdfjsLib.getDocument({
        data: bytes,
        useSystemFonts: true,
      });

      const pdf = await loadingTask.promise;
      const numPages = pdf.numPages || 1;

      // Extract outline (table of contents) safely
      const outline: { title: string; pageNumber: number }[] = [];
      try {
        const rawOutline = await pdf.getOutline();
        if (Array.isArray(rawOutline) && rawOutline.length > 0) {
          for (const item of rawOutline.slice(0, 60)) {
            let pageNum = 1;
            if (item.dest) {
              const dest = typeof item.dest === 'string' ? await pdf.getDestination(item.dest) : item.dest;
              if (dest && dest[0]) {
                const pageIndex = await pdf.getPageIndex(dest[0]);
                pageNum = pageIndex + 1;
              }
            }
            outline.push({
              title: item.title || `Trang ${pageNum}`,
              pageNumber: pageNum,
            });
          }
        }
      } catch {
        // Ignore optional outline parse issues
      }

      if (outline.length === 0) {
        const step = numPages > 60 ? 10 : numPages > 20 ? 5 : 2;
        for (let p = 1; p <= numPages; p += step) {
          outline.push({
            title: `Trang ${p} – Mục ${Math.floor((p - 1) / step) + 1}`,
            pageNumber: p,
          });
        }
      }

      return { pdf, numPages, outline };
    })();

    pdfDocCache.set(docId, loadPromise);
    try {
      return await loadPromise;
    } catch (err) {
      // Never cache failed promises so retries work cleanly
      pdfDocCache.delete(docId);
      throw err;
    }
  },

  /**
   * Extract clean text from the first N pages locally as a fast fallback for search/text mode.
   */
  async extractSampleTextPages(
    docId: string,
    pdfSource: PdfSourceInput,
    title: string,
    maxPages: number = 12
  ): Promise<{ pageNumber: number; chapter: string; title: string; content: string }[]> {
    try {
      const { pdf, numPages } = await this.loadPdf(docId, pdfSource);
      const limit = Math.min(numPages, maxPages);
      const result: { pageNumber: number; chapter: string; title: string; content: string }[] = [];

      for (let p = 1; p <= limit; p++) {
        const page = await pdf.getPage(p);
        const textContent = await page.getTextContent();
        const text = (textContent.items || [])
          .map((item: any) => (typeof item.str === 'string' ? item.str : ''))
          .join(' ')
          .replace(/\s{2,}/g, ' ')
          .trim();

        result.push({
          pageNumber: p,
          chapter: title,
          title: `Trang ${p}`,
          content: text || `Trang ${p} của tài liệu "${title}" (chứa hình ảnh/đồ thị — hãy xem ở chế độ Sách 3D hoặc PDF Gốc).`,
        });
      }
      return result;
    } catch {
      return [];
    }
  },

  /**
   * Render a PDF page to JPEG Data URL with deduplication and bounded LRU cache.
   * Uses adaptive scale (1.4x default) for crisp text & 3x faster rendering than 2.0x.
   */
  async renderPageToDataUrl(
    docId: string,
    pdfSource: PdfSourceInput,
    pageNumber: number,
    scale: number = 1.4
  ): Promise<string> {
    const cacheKey = `${docId}_p${pageNumber}_s${scale}`;
    if (renderedPageCache.has(cacheKey)) {
      return renderedPageCache.get(cacheKey)!;
    }
    if (inFlightPageRenders.has(cacheKey)) {
      return inFlightPageRenders.get(cacheKey)!;
    }

    const renderPromise = (async () => {
      const { pdf } = await this.loadPdf(docId, pdfSource);
      const page = await pdf.getPage(pageNumber);
      const viewport = page.getViewport({ scale });

      const canvas = document.createElement('canvas');
      const context = canvas.getContext('2d', { alpha: false });
      canvas.width = Math.max(1, Math.floor(viewport.width));
      canvas.height = Math.max(1, Math.floor(viewport.height));

      if (!context) {
        throw new Error('Canvas 2D context not available');
      }

      context.fillStyle = '#ffffff';
      context.fillRect(0, 0, canvas.width, canvas.height);

      const renderTask = page.render({
        canvasContext: context,
        viewport,
      });

      if (renderTask && typeof renderTask.promise !== 'undefined') {
        await renderTask.promise;
      } else if (renderTask && typeof (renderTask as any).then === 'function') {
        await renderTask;
      }

      const dataUrl = canvas.toDataURL('image/jpeg', 0.88);
      // Help GC release canvas memory immediately
      canvas.width = 0;
      canvas.height = 0;

      setLruCache(cacheKey, dataUrl);
      return dataUrl;
    })();

    inFlightPageRenders.set(cacheKey, renderPromise);
    try {
      return await renderPromise;
    } finally {
      inFlightPageRenders.delete(cacheKey);
    }
  },

  clearCache(docId?: string) {
    if (docId) {
      pdfDocCache.delete(docId);
      for (const key of renderedPageCache.keys()) {
        if (key.startsWith(docId)) {
          renderedPageCache.delete(key);
        }
      }
    } else {
      pdfDocCache.clear();
      renderedPageCache.clear();
    }
  },
};
