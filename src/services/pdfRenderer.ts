/**
 * High-performance Local-Worker PDF Rendering & Caching Service (PDF.js v6 hardened)
 * Eliminates blank-white 3D book pages across ALL PDF types:
 * - Local CMap, Standard Fonts, ICC profiles & WASM decoders (JPEG2000/JBIG2/QCMS) under ./pdfjs/
 * - Alpha-safe compositing (prevents Canva/PowerPoint/Illustrator transparency groups turning solid white)
 * - Adaptive canvas scale capping (prevents 300dpi/A3 scanned PDFs overflowing browser canvas limits)
 * - Active blank-canvas detection + automatic vector-font fallback retry (disableFontFace: true)
 */
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { computeSafePdfScale, isPixelDataVirtuallyBlank } from '../utils/pdfChunkUtils';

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
const pdfFallbackDocCache = new Map<string, Promise<any>>();
const renderedPageCache = new Map<string, string>();
const inFlightPageRenders = new Map<string, Promise<string>>();
const MAX_CACHED_PAGES = 20;

function getPdfJsAssetBase(): string {
  if (typeof window === 'undefined') return './pdfjs/';
  try {
    return new URL('./pdfjs/', window.location.href).href;
  } catch {
    return './pdfjs/';
  }
}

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

  if (
    rawStr.startsWith('blob:') ||
    rawStr.startsWith('http://') ||
    rawStr.startsWith('https://') ||
    rawStr.startsWith('/') ||
    rawStr.startsWith('./')
  ) {
    const resp = await fetch(rawStr);
    if (!resp.ok) throw new Error(`Không tải được tệp PDF (${resp.status})`);
    const ab = await resp.arrayBuffer();
    return new Uint8Array(ab);
  }

  if (rawStr.startsWith('data:')) {
    const resp = await fetch(rawStr);
    const ab = await resp.arrayBuffer();
    return new Uint8Array(ab);
  }

  const dataUrl = `data:application/pdf;base64,${rawStr.replace(/\s+/g, '')}`;
  const resp = await fetch(dataUrl);
  const ab = await resp.arrayBuffer();
  return new Uint8Array(ab);
}

function buildPdfDocumentParams(bytes: Uint8Array, options?: { disableFontFace?: boolean }) {
  const base = getPdfJsAssetBase();
  return {
    data: bytes,
    cMapUrl: `${base}cmaps/`,
    cMapPacked: true,
    standardFontDataUrl: `${base}standard_fonts/`,
    wasmUrl: `${base}wasm/`,
    iccUrl: `${base}iccs/`,
    useSystemFonts: true,
    isOffscreenCanvasSupported: false,
    useWorkerFetch: false,
    disableFontFace: Boolean(options?.disableFontFace),
  };
}

async function renderPdfPageOntoCanvas(
  pdf: any,
  pageNumber: number,
  requestedScale: number
): Promise<{ dataUrl: string; isBlank: boolean }> {
  const page = await pdf.getPage(pageNumber);
  const unscaledViewport = page.getViewport({ scale: 1 });
  const safeScale = computeSafePdfScale(
    unscaledViewport.width,
    unscaledViewport.height,
    requestedScale
  );
  const viewport = page.getViewport({ scale: safeScale });

  const width = Math.max(1, Math.floor(viewport.width));
  const height = Math.max(1, Math.floor(viewport.height));

  // CRITICAL: Keep alpha channel enabled during PDF.js render so transparency groups,
  // Canva/PowerPoint masks, and blend modes composite cleanly instead of turning solid white!
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: true });

  if (!context) {
    throw new Error('Canvas 2D context not available');
  }

  context.clearRect(0, 0, width, height);

  const renderTask = page.render({
    canvasContext: context,
    canvas,
    viewport,
    intent: 'display',
  });

  if (renderTask && typeof renderTask.promise !== 'undefined') {
    await renderTask.promise;
  } else if (renderTask && typeof (renderTask as any).then === 'function') {
    await renderTask;
  }

  // Paint crisp white paper BEHIND the rendered PDF pixels after alpha compositing finishes
  context.save();
  context.globalCompositeOperation = 'destination-over';
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, width, height);
  context.restore();

  // Fast blank-page detection on the rendered canvas
  let isBlank = false;
  try {
    const imgData = context.getImageData(0, 0, width, height);
    isBlank = isPixelDataVirtuallyBlank(imgData.data, width, height);
  } catch {
    isBlank = false;
  }

  const dataUrl = canvas.toDataURL('image/jpeg', 0.89);

  // Help GC release canvas memory immediately
  canvas.width = 0;
  canvas.height = 0;

  return { dataUrl, isBlank };
}

async function pageActuallyHasContent(pdf: any, pageNumber: number): Promise<boolean> {
  try {
    const page = await pdf.getPage(pageNumber);
    const textContent = await page.getTextContent();
    const hasText = (textContent.items || []).some(
      (item: any) => typeof item.str === 'string' && item.str.trim().length > 0
    );
    if (hasText) return true;

    const opList = await page.getOperatorList();
    // Pages with scanned images/paths have dozens of drawing operators even without selectable text
    return Array.isArray(opList?.fnArray) && opList.fnArray.length > 10;
  } catch {
    return true;
  }
}

async function getVectorFontFallbackPdf(docId: string, pdfSource: PdfSourceInput): Promise<any> {
  if (pdfFallbackDocCache.has(docId)) {
    return pdfFallbackDocCache.get(docId)!;
  }
  const promise = (async () => {
    const bytes = await resolvePdfBytes(pdfSource);
    if (!bytes || bytes.byteLength === 0) {
      throw new Error('Dữ liệu PDF rỗng.');
    }
    const task = pdfjsLib.getDocument(buildPdfDocumentParams(bytes, { disableFontFace: true }));
    return await task.promise;
  })();
  pdfFallbackDocCache.set(docId, promise);
  try {
    return await promise;
  } catch (err) {
    pdfFallbackDocCache.delete(docId);
    throw err;
  }
}

export const PdfRendererService = {
  /**
   * Load PDF document from Blob, ArrayBuffer, Object URL, or Data URL with full local CMap/WASM/Font support.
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

      const loadingTask = pdfjsLib.getDocument(buildPdfDocumentParams(bytes));
      const pdf = await loadingTask.promise;
      const numPages = pdf.numPages || 1;

      const outline: { title: string; pageNumber: number }[] = [];
      try {
        const rawOutline = await pdf.getOutline();
        if (Array.isArray(rawOutline) && rawOutline.length > 0) {
          for (const item of rawOutline.slice(0, 60)) {
            let pageNum = 1;
            if (item.dest) {
              const dest =
                typeof item.dest === 'string' ? await pdf.getDestination(item.dest) : item.dest;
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
        // Optional outline parse errors are non-fatal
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
          content:
            text ||
            `Trang ${p} của tài liệu "${title}" (chứa hình ảnh/đồ thị — hãy xem ở chế độ Sách 3D hoặc PDF Gốc).`,
        });
      }
      return result;
    } catch {
      return [];
    }
  },

  /**
   * Render a PDF page to JPEG Data URL with alpha-safe compositing, safe scaling,
   * and automatic blank-page self-healing (retries with vector font paths if canvas rendered white).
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
      let rendered = await renderPdfPageOntoCanvas(pdf, pageNumber, scale);

      // Self-healing: if canvas came out solid white even though the page has text/graphics,
      // retry with disableFontFace: true (renders problematic Vietnamese/custom PDF fonts as vector paths!)
      if (rendered.isBlank) {
        const hasContent = await pageActuallyHasContent(pdf, pageNumber);
        if (hasContent) {
          try {
            const fallbackPdf = await getVectorFontFallbackPdf(docId, pdfSource);
            const retryRendered = await renderPdfPageOntoCanvas(
              fallbackPdf,
              pageNumber,
              Math.min(scale, 1.25)
            );
            if (!retryRendered.isBlank) {
              rendered = retryRendered;
            } else {
              throw new Error('BLANK_CANVAS_RENDER');
            }
          } catch (retryErr: any) {
            if (retryErr?.message === 'BLANK_CANVAS_RENDER') throw retryErr;
            throw new Error('BLANK_CANVAS_RENDER');
          }
        }
      }

      setLruCache(cacheKey, rendered.dataUrl);
      return rendered.dataUrl;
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
      pdfFallbackDocCache.delete(docId);
      for (const key of renderedPageCache.keys()) {
        if (key.startsWith(docId)) {
          renderedPageCache.delete(key);
        }
      }
    } else {
      pdfDocCache.clear();
      pdfFallbackDocCache.clear();
      renderedPageCache.clear();
    }
  },
};
