import React, { useEffect, useRef, useState } from 'react';
import { Eraser, PenLine, RotateCcw, Trash2, X } from 'lucide-react';

interface ScratchpadOverlayProps {
  draftKey: string;
  isPaper: boolean;
  onClose: () => void;
}

const PEN_COLORS_LIGHT = ['#0f172a', '#2563eb', '#dc2626', '#059669'];
const PEN_COLORS_DARK = ['#f8fafc', '#60a5fa', '#f87171', '#34d399'];

export const ScratchpadOverlay: React.FC<ScratchpadOverlayProps> = ({
  draftKey,
  isPaper,
  onClose,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const undoStackRef = useRef<string[]>([]);

  const colors = isPaper ? PEN_COLORS_LIGHT : PEN_COLORS_DARK;
  const [penColor, setPenColor] = useState(colors[0]);
  const [penSize, setPenSize] = useState(2.5);
  const [isEraser, setIsEraser] = useState(false);

  const storageKey = `vact_scratch_${draftKey}`;

  useEffect(() => {
    setPenColor(colors[0]);
  }, [isPaper]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = canvas.getBoundingClientRect();
    canvas.width = Math.max(1, Math.floor(rect.width * dpr));
    canvas.height = Math.max(1, Math.floor(rect.height * dpr));
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.scale(dpr, dpr);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    undoStackRef.current = [];
    try {
      const saved = sessionStorage.getItem(storageKey);
      if (saved) {
        const img = new Image();
        img.onload = () => {
          ctx.drawImage(img, 0, 0, rect.width, rect.height);
        };
        img.src = saved;
      }
    } catch {
      // ignore sessionStorage failure
    }
  }, [storageKey]);

  const persistSnapshot = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    try {
      sessionStorage.setItem(storageKey, canvas.toDataURL('image/png'));
    } catch {
      // quota exceeded, skip quietly
    }
  };

  const getPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = canvasRef.current!.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Save state before stroke for undo
    try {
      undoStackRef.current.push(canvas.toDataURL('image/png'));
      if (undoStackRef.current.length > 20) undoStackRef.current.shift();
    } catch {
      // ignore
    }

    drawingRef.current = true;
    const p = getPoint(e);
    canvas.setPointerCapture(e.pointerId);
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.globalCompositeOperation = isEraser ? 'destination-out' : 'source-over';
    ctx.strokeStyle = penColor;
    ctx.lineWidth = isEraser ? penSize * 6 : penSize;
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    const p = getPoint(e);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
  };

  const handlePointerUp = () => {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    persistSnapshot();
  };

  const handleUndo = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const prev = undoStackRef.current.pop();
    const rect = canvas.getBoundingClientRect();
    ctx.clearRect(0, 0, rect.width, rect.height);
    if (!prev) {
      sessionStorage.removeItem(storageKey);
      return;
    }
    const img = new Image();
    img.onload = () => {
      ctx.globalCompositeOperation = 'source-over';
      ctx.drawImage(img, 0, 0, rect.width, rect.height);
      persistSnapshot();
    };
    img.src = prev;
  };

  const handleClear = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const rect = canvas.getBoundingClientRect();
    ctx.clearRect(0, 0, rect.width, rect.height);
    undoStackRef.current = [];
    try {
      sessionStorage.removeItem(storageKey);
    } catch {
      // ignore
    }
  };

  return (
    <div
      data-testid="scratchpad-panel"
      className={`rounded-2xl border overflow-hidden shadow-lg ${
        isPaper
          ? 'bg-amber-50/90 border-amber-300 text-slate-900'
          : 'bg-slate-950/95 border-slate-700 text-slate-100'
      }`}
    >
      <div
        className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b ${
          isPaper ? 'bg-amber-100/80 border-amber-200' : 'bg-slate-900 border-slate-800'
        }`}
      >
        <div className="flex items-center gap-2 text-xs font-bold">
          <PenLine className="w-3.5 h-3.5 text-amber-500" />
          <span>Bảng Nháp Trực Tiếp</span>
          <span className="text-[10px] font-normal opacity-70 hidden sm:inline">
            (Tự lưu theo từng câu)
          </span>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          {colors.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => {
                setIsEraser(false);
                setPenColor(c);
              }}
              aria-label={`Chọn màu bút ${c}`}
              className={`w-5 h-5 rounded-full border-2 cursor-pointer transition ${
                !isEraser && penColor === c ? 'border-amber-500 scale-110' : 'border-slate-400/50'
              }`}
              style={{ backgroundColor: c }}
            />
          ))}

          <select
            value={penSize}
            onChange={(e) => setPenSize(Number(e.target.value))}
            aria-label="Cỡ nét bút"
            className={`text-[11px] px-1.5 py-0.5 rounded border cursor-pointer ${
              isPaper ? 'bg-white border-slate-300 text-slate-900' : 'bg-slate-800 border-slate-700 text-slate-100'
            }`}
          >
            <option value={1.5}>Mảnh</option>
            <option value={2.5}>Vừa</option>
            <option value={4.5}>Đậm</option>
          </select>

          <button
            type="button"
            onClick={() => setIsEraser((v) => !v)}
            title="Tẩy"
            aria-label="Tẩy"
            className={`p-1.5 rounded-lg border cursor-pointer transition ${
              isEraser
                ? 'bg-amber-500 text-slate-950 border-amber-500'
                : isPaper
                ? 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'
                : 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700'
            }`}
          >
            <Eraser className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={handleUndo}
            title="Hoàn tác"
            aria-label="Hoàn tác"
            className={`p-1.5 rounded-lg border cursor-pointer transition ${
              isPaper ? 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100' : 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700'
            }`}
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={handleClear}
            title="Xóa hết"
            aria-label="Xóa hết bảng nháp"
            className={`p-1.5 rounded-lg border cursor-pointer transition ${
              isPaper ? 'bg-white border-rose-200 text-rose-600 hover:bg-rose-50' : 'bg-slate-800 border-rose-500/30 text-rose-400 hover:bg-rose-500/10'
            }`}
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng bảng nháp"
            className={`p-1.5 rounded-lg border cursor-pointer transition ${
              isPaper ? 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100' : 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700'
            }`}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <canvas
        ref={canvasRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        className="w-full h-56 touch-none cursor-crosshair block"
      />
    </div>
  );
};
