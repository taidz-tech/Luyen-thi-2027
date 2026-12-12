import React, { useMemo } from 'react';
import { MathDiagram } from './MathDiagram';
import { tokenizeMathText, renderKatexSafe } from '../utils/latexSanitizer';
import { formatRichExamHtml } from '../utils/examContentUtils';

interface MathTextProps {
  content?: string;
  text?: string;
  className?: string;
  inline?: boolean;
}

interface RenderedChunk {
  type: 'html' | 'svg';
  value: string;
}

/**
 * Renders text containing LaTeX math formulas ($...$, $$...$$, \(...\), \[...\]),
 * Markdown data tables (| ... |), poetry stanzas ([POEM]...[/POEM] & auto-detected verse),
 * and embedded SVG diagrams/variation tables using KaTeX and MathDiagram.
 */
export const MathText: React.FC<MathTextProps> = ({ content, text, className = '', inline = false }) => {
  const chunks = useMemo<RenderedChunk[]>(() => {
    const rawInput = content ?? text ?? '';
    if (!rawInput) return [];

    const tokens = tokenizeMathText(rawInput);
    const result: RenderedChunk[] = [];
    let textBuffer = '';
    const mathHtmlSlots: string[] = [];

    const flushBuffer = () => {
      if (!textBuffer) return;
      let html = formatRichExamHtml(textBuffer);
      html = html.replace(/@@MATHSLOT(\d+)@@/g, (_m, idxStr) => {
        const idx = parseInt(idxStr, 10);
        return mathHtmlSlots[idx] ?? '';
      });
      result.push({ type: 'html', value: html });
      textBuffer = '';
      mathHtmlSlots.length = 0;
    };

    for (const token of tokens) {
      if (token.type === 'svg') {
        flushBuffer();
        result.push({ type: 'svg', value: token.value });
      } else if (token.type === 'math') {
        const slotIdx = mathHtmlSlots.length;
        const rendered = renderKatexSafe(token.value, Boolean(token.display));
        const wrapped = token.display
          ? `<span class="block my-2 overflow-x-auto text-center">${rendered}</span>`
          : `<span class="inline-block align-baseline mx-[1px]">${rendered}</span>`;
        mathHtmlSlots.push(wrapped);
        textBuffer += `@@MATHSLOT${slotIdx}@@`;
      } else {
        textBuffer += token.value;
      }
    }

    flushBuffer();
    return result;
  }, [content, text]);

  if (inline) {
    return (
      <span className={`math-text-inline ${className}`}>
        {chunks.map((chunk, idx) =>
          chunk.type === 'svg' ? (
            <MathDiagram key={idx} svgContent={chunk.value} title="Hình vẽ minh họa" />
          ) : (
            <span key={idx} dangerouslySetInnerHTML={{ __html: chunk.value }} />
          )
        )}
      </span>
    );
  }

  return (
    <div className={`math-text-block leading-relaxed break-words ${className}`}>
      {chunks.map((chunk, idx) =>
        chunk.type === 'svg' ? (
          <div key={idx} className="my-4">
            <MathDiagram svgContent={chunk.value} title="Bảng biến thiên / Đồ thị minh họa" />
          </div>
        ) : (
          <div key={idx} dangerouslySetInnerHTML={{ __html: chunk.value }} />
        )
      )}
    </div>
  );
};
