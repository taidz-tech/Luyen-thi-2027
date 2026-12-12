/**
 * Resilient JSON parser for AI-generated exam payloads containing heavy LaTeX math.
 * Repairs common LLM JSON issues:
 * - Markdown code fences or leading/trailing prose
 * - Unescaped LaTeX backslashes inside strings (e.g. "\sqrt", "\alpha", "\cdot", "\frac", "\begin", "\right", "\theta")
 * - Literal newlines/tabs inside JSON strings
 * - Trailing commas before `}` or `]`
 * - Truncated responses on very long exams (recovers all complete question objects)
 */

const VALID_JSON_SIMPLE_ESCAPES = new Set(['"', '\\', '/', 'u']);
// Backslash sequences that are valid JSON escapes (\b, \f, \n, \r, \t)
// ONLY when NOT starting a common LaTeX command like \begin, \frac, \neq, \right, \theta, \times, \text, \to
const LATEX_COMMAND_AFTER_BFNRT =
  /^(?:begin|binom|beta|big|Big|bar|bmod|box|bot|bullet|frac|forall|flat|frown|neq|ne|not|nabla|nu|natural|ni|notin|nless|ngtr|nleq|ngeq|right|rightarrow|Rightarrow|rho|rangle|rceil|rfloor|rm|ref|text|textbf|textit|textrm|times|to|theta|Theta|tau|tan|tanh|triangle|top|tilde|tfrac|textstyle)\b/;

function extractJsonBlock(raw: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '{}';

  // Strip fenced markdown blocks first
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenceMatch ? fenceMatch[1].trim() : trimmed;

  const firstObj = candidate.indexOf('{');
  const firstArr = candidate.indexOf('[');
  let start = -1;
  let openChar = '{';
  let closeChar = '}';

  if (firstObj !== -1 && (firstArr === -1 || firstObj < firstArr)) {
    start = firstObj;
    openChar = '{';
    closeChar = '}';
  } else if (firstArr !== -1) {
    start = firstArr;
    openChar = '[';
    closeChar = ']';
  }

  if (start === -1) return candidate;

  const end = candidate.lastIndexOf(closeChar);
  if (end > start) {
    return candidate.slice(start, end + 1);
  }
  // Possibly truncated — return from start to end of string so recovery can salvage complete items
  return candidate.slice(start);
}

/**
 * Walks JSON text string-aware to fix invalid LaTeX escapes and literal control chars inside strings.
 */
export function repairJsonStringEscapes(input: string): string {
  let out = '';
  let inString = false;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];

    if (!inString) {
      if (ch === '"') {
        inString = true;
      }
      out += ch;
      continue;
    }

    // Inside a JSON string
    if (ch === '"') {
      inString = false;
      out += ch;
      continue;
    }

    if (ch === '\n') {
      out += '\\n';
      continue;
    }
    if (ch === '\r') {
      out += '\\r';
      continue;
    }
    if (ch === '\t') {
      out += '\\t';
      continue;
    }

    if (ch === '\\') {
      const next = input[i + 1];
      if (next === undefined) {
        out += '\\\\';
        continue;
      }

      if (next === '\\') {
        // Already escaped backslash — preserve pair intact
        out += '\\\\';
        i++;
        continue;
      }

      if (next === '"' || next === '/') {
        out += '\\' + next;
        i++;
        continue;
      }

      if (next === 'u') {
        const hex = input.slice(i + 2, i + 6);
        if (/^[0-9a-fA-F]{4}$/.test(hex)) {
          out += '\\u' + hex;
          i += 5;
          continue;
        }
        // Invalid \u escape (e.g. \underline, \cup) -> double-escape backslash
        out += '\\\\';
        continue;
      }

      if (next === 'b' || next === 'f' || next === 'n' || next === 'r' || next === 't') {
        const tail = input.slice(i + 1, i + 20);
        if (LATEX_COMMAND_AFTER_BFNRT.test(tail)) {
          // Single-escaped LaTeX command like \frac, \begin, \right, \theta -> double escape
          out += '\\\\';
          continue;
        }
        // Legitimate JSON escape (\n, \t, \r, etc.)
        out += '\\' + next;
        i++;
        continue;
      }

      if (!VALID_JSON_SIMPLE_ESCAPES.has(next)) {
        // Invalid JSON escape such as \sqrt, \alpha, \cdot, \left, \{, \}, \Delta, \int
        out += '\\\\';
        continue;
      }
    }

    out += ch;
  }

  // Strip trailing commas before closing brackets/braces outside strings
  return out.replace(/,\s*([}\]])/g, '$1');
}

/**
 * If a long exam JSON was truncated mid-stream, salvage every complete object inside `"questions": [...]`.
 */
function salvageTruncatedExamJson(repaired: string): any | null {
  const qKeyIdx = repaired.indexOf('"questions"');
  if (qKeyIdx === -1) return null;
  const arrStart = repaired.indexOf('[', qKeyIdx);
  if (arrStart === -1) return null;

  const questions: any[] = [];
  let inString = false;
  let escape = false;
  let depth = 0;
  let objStart = -1;

  for (let i = arrStart + 1; i < repaired.length; i++) {
    const ch = repaired[i];
    if (inString) {
      if (escape) {
        escape = false;
      } else if (ch === '\\') {
        escape = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
      continue;
    }

    if (ch === '{') {
      if (depth === 0) objStart = i;
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0 && objStart !== -1) {
        const slice = repaired.slice(objStart, i + 1);
        try {
          const parsedObj = JSON.parse(slice);
          if (parsedObj && typeof parsedObj === 'object' && parsedObj.prompt) {
            questions.push(parsedObj);
          }
        } catch {
          // Skip malformed trailing fragment
        }
        objStart = -1;
      }
    } else if (ch === ']' && depth === 0) {
      break;
    }
  }

  if (questions.length === 0) return null;

  // Salvage top-level metadata if present
  const headerChunk = repaired.slice(0, qKeyIdx);
  const titleMatch = headerChunk.match(/"title"\s*:\s*"([^"]+)"/);
  const subjectMatch = headerChunk.match(/"subject"\s*:\s*"([^"]+)"/);

  return {
    title: titleMatch ? titleMatch[1] : 'Đề Thi AI Trích Xuất',
    subject: subjectMatch ? subjectMatch[1] : undefined,
    questions,
  };
}

export function safeParseAiJson<T = any>(rawText: string): T {
  const extracted = extractJsonBlock(rawText);

  // Fast path: already valid JSON
  try {
    return JSON.parse(extracted) as T;
  } catch {
    // Proceed to repair
  }

  const repaired = repairJsonStringEscapes(extracted);
  try {
    return JSON.parse(repaired) as T;
  } catch (err) {
    const salvaged = salvageTruncatedExamJson(repaired);
    if (salvaged) {
      return salvaged as T;
    }
    throw err;
  }
}
