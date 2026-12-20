import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

if (typeof window !== 'undefined') {
  pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
}

export interface VisualExamPage {
  pageNumber: number;
  dataUrl: string;
}

export interface DetectedFigureRegion {
  questionNumber: number;
  pageNumber: number;
  target: 'question' | 'passage';
  bbox: [number, number, number, number]; // [ymin, xmin, ymax, xmax] normalized 0..1000
}

/**
 * Detects PDF pages that contain embedded raster images or substantial vector diagrams/graphs
 * and renders compressed JPEG snapshots for AI visual figure bounding-box detection & exact cropping.
 */
export async function extractVisualPagesFromPdfBase64(
  pdfBase64: string,
  maxPagesToSend = 8
): Promise<VisualExamPage[]> {
  try {
    const clean = pdfBase64.replace(/^data:application\/pdf;base64,/, '');
    const binaryStr = atob(clean);
    const bytes = new Uint8Array(binaryStr.length);
    for (let i = 0; i < binaryStr.length; i++) {
      bytes[i] = binaryStr.charCodeAt(i);
    }

    const loadingTask = pdfjsLib.getDocument({ data: bytes });
    const pdf = await loadingTask.promise;
    const ops: any = pdfjsLib.OPS;
    const imageOpCodes = new Set<number>(
      [
        ops.paintImageXObject,
        ops.paintInlineImageXObject,
        ops.paintImageMaskXObject,
        ops.paintImageXObjectRepeat,
      ].filter((v) => typeof v === 'number')
    );
    const vectorPathOpCodes = new Set<number>(
      [ops.constructPath, ops.curveTo, ops.curveTo2, ops.curveTo3].filter((v) => typeof v === 'number')
    );

    const candidatePages: number[] = [];
    const scanLimit = Math.min(pdf.numPages, 25);

    for (let p = 1; p <= scanLimit; p++) {
      const page = await pdf.getPage(p);
      try {
        const opList = await page.getOperatorList();
        let imageCount = 0;
        let pathCount = 0;
        for (const fn of opList.fnArray) {
          if (imageOpCodes.has(fn)) imageCount++;
          else if (vectorPathOpCodes.has(fn)) pathCount++;
        }
        // Keep pages with raster images OR dense vector graphics (graphs/variation tables/geometry)
        if (imageCount > 0 || pathCount >= 35 || pdf.numPages <= 4) {
          candidatePages.push(p);
        }
      } catch {
        if (p <= 3) candidatePages.push(p);
      }
      if (candidatePages.length >= maxPagesToSend) break;
    }

    const selected = candidatePages.length > 0 ? candidatePages : [1];
    const visualPages: VisualExamPage[] = [];

    for (const p of selected.slice(0, maxPagesToSend)) {
      const page = await pdf.getPage(p);
      const baseVp = page.getViewport({ scale: 1 });
      const scale = Math.min(1.8, 1280 / Math.max(baseVp.width, 1));
      const viewport = page.getViewport({ scale });

      const canvas = document.createElement('canvas');
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      const ctx = canvas.getContext('2d');
      if (!ctx) continue;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      await page.render({ canvasContext: ctx, viewport, canvas }).promise;
      visualPages.push({
        pageNumber: p,
        dataUrl: canvas.toDataURL('image/jpeg', 0.86),
      });
    }

    await (pdf as { destroy?: () => Promise<void> }).destroy?.();
    await (loadingTask as { destroy?: () => Promise<void> }).destroy?.();
    return visualPages;
  } catch (err) {
    console.warn('[PDF Visual Extractor] Fallback notice:', err);
    return [];
  }
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = (e) => reject(e);
    img.src = src;
  });
}

/**
 * Crops exact figure diagrams from rendered PDF/image pages onto matching exam questions/passages.
 */
export async function applyCroppedFiguresToQuestions(
  questions: any[],
  visualPages: VisualExamPage[],
  figureRegions: DetectedFigureRegion[]
): Promise<{ nextQuestions: any[]; croppedCount: number }> {
  if (!Array.isArray(questions) || !visualPages.length || !figureRegions.length) {
    return { nextQuestions: questions, croppedCount: 0 };
  }

  const pageMap = new Map<number, string>(visualPages.map((p) => [p.pageNumber, p.dataUrl]));
  const imageCache = new Map<number, HTMLImageElement>();
  const nextQuestions = questions.map((q) => ({ ...q }));
  let croppedCount = 0;

  for (const fr of figureRegions) {
    const qIdx = fr.questionNumber - 1;
    if (qIdx < 0 || qIdx >= nextQuestions.length) continue;

    const pageDataUrl = pageMap.get(fr.pageNumber);
    if (!pageDataUrl) continue;

    let img = imageCache.get(fr.pageNumber);
    if (!img) {
      try {
        img = await loadImageElement(pageDataUrl);
        imageCache.set(fr.pageNumber, img);
      } catch {
        continue;
      }
    }

    const [ymin, xmin, ymax, xmax] = fr.bbox;
    // Add modest padding (8/1000) so axis labels/arrowheads never clip
    const pad = 8;
    const sx = Math.max(0, ((xmin - pad) / 1000) * img.naturalWidth);
    const sy = Math.max(0, ((ymin - pad) / 1000) * img.naturalHeight);
    const sw = Math.min(img.naturalWidth - sx, ((xmax - xmin + pad * 2) / 1000) * img.naturalWidth);
    const sh = Math.min(img.naturalHeight - sy, ((ymax - ymin + pad * 2) / 1000) * img.naturalHeight);

    if (sw < 24 || sh < 24) continue;

    const canvas = document.createElement('canvas');
    canvas.width = Math.round(sw);
    canvas.height = Math.round(sh);
    const ctx = canvas.getContext('2d');
    if (!ctx) continue;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);

    const croppedDataUrl = canvas.toDataURL('image/jpeg', 0.9);
    const targetQ = nextQuestions[qIdx];

    if (fr.target === 'passage' && !targetQ.passageImageUrl) {
      targetQ.passageImageUrl = croppedDataUrl;
      // Propagate to sibling questions sharing same passageId
      if (targetQ.passageId) {
        for (const sib of nextQuestions) {
          if (sib.passageId === targetQ.passageId && !sib.passageImageUrl) {
            sib.passageImageUrl = croppedDataUrl;
          }
        }
      }
      croppedCount++;
    } else if (!targetQ.imageUrl) {
      targetQ.imageUrl = croppedDataUrl;
      croppedCount++;
    }
  }

  return { nextQuestions, croppedCount };
}
