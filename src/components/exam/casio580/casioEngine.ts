export type AngleUnit = 'DEG' | 'RAD' | 'GRAD';

export interface CasioVariables {
  A: number;
  B: number;
  C: number;
  D: number;
  E: number;
  F: number;
  x: number;
  y: number;
  z: number;
  M: number;
  Ans: number;
  PreAns: number;
}

export const DEFAULT_CASIO_VARS: CasioVariables = {
  A: 0,
  B: 0,
  C: 0,
  D: 0,
  E: 0,
  F: 0,
  x: 0,
  y: 0,
  z: 0,
  M: 0,
  Ans: 0,
  PreAns: 0,
};

export interface CasioEvalResult {
  ok: boolean;
  value?: number;
  display: string;
  fraction?: string;
  error?: string;
}

export interface ComplexNumber {
  re: number;
  im: number;
}

function toRadians(val: number, unit: AngleUnit): number {
  if (unit === 'DEG') return (val * Math.PI) / 180;
  if (unit === 'GRAD') return (val * Math.PI) / 200;
  return val;
}

function fromRadians(rad: number, unit: AngleUnit): number {
  if (unit === 'DEG') return (rad * 180) / Math.PI;
  if (unit === 'GRAD') return (rad * 200) / Math.PI;
  return rad;
}

export function factorial(n: number): number {
  if (!Number.isFinite(n) || n < 0 || Math.abs(n - Math.round(n)) > 1e-9 || n > 170) {
    throw new Error('Math ERROR');
  }
  const k = Math.round(n);
  let res = 1;
  for (let i = 2; i <= k; i++) res *= i;
  return res;
}

export function nCr(n: number, r: number): number {
  const nn = Math.round(n);
  const rr = Math.round(r);
  if (nn < 0 || rr < 0 || rr > nn || Math.abs(n - nn) > 1e-9 || Math.abs(r - rr) > 1e-9) {
    throw new Error('Math ERROR');
  }
  const k = Math.min(rr, nn - rr);
  let res = 1;
  for (let i = 1; i <= k; i++) {
    res = (res * (nn - k + i)) / i;
  }
  return Math.round(res);
}

export function nPr(n: number, r: number): number {
  const nn = Math.round(n);
  const rr = Math.round(r);
  if (nn < 0 || rr < 0 || rr > nn || Math.abs(n - nn) > 1e-9 || Math.abs(r - rr) > 1e-9) {
    throw new Error('Math ERROR');
  }
  let res = 1;
  for (let i = 0; i < rr; i++) res *= nn - i;
  return Math.round(res);
}

export function gcd(a: number, b: number): number {
  let x = Math.abs(Math.round(a));
  let y = Math.abs(Math.round(b));
  while (y !== 0) {
    const t = y;
    y = x % y;
    x = t;
  }
  return x;
}

export function lcm(a: number, b: number): number {
  const g = gcd(a, b);
  if (g === 0) return 0;
  return Math.abs(Math.round(a) * Math.round(b)) / g;
}

/**
 * Converts a finite real number into a reduced rational string (e.g. 0.75 -> "3/4").
 * Returns null if the number does not approximate a compact fraction.
 */
export function toFractionString(value: number, maxDenominator = 1000): string | null {
  if (!Number.isFinite(value)) return null;
  if (Math.abs(value) < 1e-12) return '0';
  if (Math.abs(value - Math.round(value)) < 1e-10) return String(Math.round(value));
  if (Math.abs(value) > 1e7) return null;

  const sign = value < 0 ? -1 : 1;
  const x = Math.abs(value);
  let h1 = 1;
  let h2 = 0;
  let k1 = 0;
  let k2 = 1;
  let b = x;

  for (let i = 0; i < 24; i++) {
    const a = Math.floor(b);
    const auxH = h1;
    h1 = a * h1 + h2;
    h2 = auxH;
    const auxK = k1;
    k1 = a * k1 + k2;
    k2 = auxK;
    if (k1 > maxDenominator) break;
    if (Math.abs(x - h1 / k1) < 1e-9) {
      return `${sign < 0 ? '-' : ''}${h1}/${k1}`;
    }
    const diff = b - a;
    if (Math.abs(diff) < 1e-12) break;
    b = 1 / diff;
  }
  return null;
}

export function formatCasioNumber(num: number): string {
  if (!Number.isFinite(num)) return 'Math ERROR';
  if (Math.abs(num) < 1e-12) return '0';
  if (Math.abs(num) >= 1e10 || (Math.abs(num) < 1e-4 && Math.abs(num) > 0)) {
    return num.toExponential(6).replace(/\.?0+e/, '×10^').replace('e', '×10^').replace('+', '');
  }
  const rounded = Number(num.toPrecision(10));
  return String(rounded);
}

/**
 * Normalizes Casio display notation into a safe evaluable expression string.
 * Supports implicit multiplication, symbols (π, ×, ÷, −, √, ∛, ^), and variables.
 */
function normalizeExpression(raw: string): string {
  let s = raw.trim();
  if (!s) return '';
  s = s
    .replace(/×10\^/g, '*10^')
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/[−–]/g, '-')
    .replace(/π/g, 'pi')
    .replace(/²/g, '^2')
    .replace(/³/g, '^3')
    .replace(/⁻¹/g, '^(-1)')
    .replace(/∛/g, 'cbrt')
    .replace(/√/g, 'sqrt')
    .replace(/(\d+(?:\.\d+)?)%/g, '($1/100)');

  // Replace standalone nCr / nPr infix syntax like 5C2 or 5P2
  s = s.replace(/(\d+(?:\.\d+)?)\s*C\s*(\d+(?:\.\d+)?)/g, 'nCr($1,$2)');
  s = s.replace(/(\d+(?:\.\d+)?)\s*P\s*(\d+(?:\.\d+)?)/g, 'nPr($1,$2)');

  // Replace postfix factorial e.g. 5! or (3+2)!
  let prev = '';
  while (prev !== s) {
    prev = s;
    s = s.replace(/(\([^()]*\)|\d+(?:\.\d+)?|[a-zA-Z]+)\s*!/g, 'fact($1)');
  }

  // Handle log_a(b) written as log(base,val) OR base-10 log(val)
  // Handle caret ^ -> **
  s = s.replace(/\^/g, '**');

  // Implicit multiplication: 2pi -> 2*pi, 2(3) -> 2*(3), )( -> )*(, 2sin -> 2*sin, 2x -> 2*x
  const fnNames = '(?:sin|cos|tan|asin|acos|atan|sinh|cosh|tanh|asinh|acosh|atanh|sqrt|cbrt|ln|log|abs|int|intg|rnd|fact|nCr|nPr|gcd|lcm|pol|rec|pi|Ans|PreAns|x|y|z|A|B|C|D|E|F|M|e)';
  s = s.replace(new RegExp(`(\\d|\\))(?=${fnNames}\\b|\\()`, 'g'), '$1*');
  s = s.replace(/(\bpi|\bAns|\bPreAns|\b[xy zABCDEFMe]\b)(?=\d|\()/g, '$1*');

  return s;
}

const SAFE_TOKEN_REGEX = /^(?:\s|[0-9+\-*/().,a-zA-Z_]+)+$/;

/**
 * Pure, safe scientific expression evaluator without touching global window/DOM.
 */
export function evaluateCasioExpression(
  rawExpr: string,
  angleUnit: AngleUnit = 'DEG',
  vars: Partial<CasioVariables> = {}
): CasioEvalResult {
  const expr = normalizeExpression(rawExpr);
  if (!expr) return { ok: true, value: 0, display: '0' };
  if (!SAFE_TOKEN_REGEX.test(expr)) {
    return { ok: false, display: 'Syntax ERROR', error: 'Syntax ERROR' };
  }

  const mergedVars: CasioVariables = { ...DEFAULT_CASIO_VARS, ...vars };

  const scope: Record<string, unknown> = {
    pi: Math.PI,
    e: Math.E,
    ...mergedVars,
    sin: (v: number) => {
      const r = Math.sin(toRadians(v, angleUnit));
      return Math.abs(r) < 1e-12 ? 0 : r;
    },
    cos: (v: number) => {
      const r = Math.cos(toRadians(v, angleUnit));
      return Math.abs(r) < 1e-12 ? 0 : r;
    },
    tan: (v: number) => {
      const rad = toRadians(v, angleUnit);
      if (Math.abs(Math.cos(rad)) < 1e-12) throw new Error('Math ERROR');
      const r = Math.tan(rad);
      return Math.abs(r) < 1e-12 ? 0 : r;
    },
    asin: (v: number) => {
      if (v < -1 || v > 1) throw new Error('Math ERROR');
      return fromRadians(Math.asin(v), angleUnit);
    },
    acos: (v: number) => {
      if (v < -1 || v > 1) throw new Error('Math ERROR');
      return fromRadians(Math.acos(v), angleUnit);
    },
    atan: (v: number) => fromRadians(Math.atan(v), angleUnit),
    sinh: Math.sinh,
    cosh: Math.cosh,
    tanh: Math.tanh,
    asinh: Math.asinh,
    acosh: Math.acosh,
    atanh: Math.atanh,
    sqrt: (v: number) => {
      if (v < 0) throw new Error('Math ERROR');
      return Math.sqrt(v);
    },
    cbrt: Math.cbrt,
    nthroot: (n: number, v: number) => {
      if (n === 0) throw new Error('Math ERROR');
      if (v < 0 && Math.abs(n % 2) === 1) return -Math.pow(-v, 1 / n);
      if (v < 0) throw new Error('Math ERROR');
      return Math.pow(v, 1 / n);
    },
    ln: (v: number) => {
      if (v <= 0) throw new Error('Math ERROR');
      return Math.log(v);
    },
    log: (a: number, b?: number) => {
      if (b === undefined) {
        if (a <= 0) throw new Error('Math ERROR');
        return Math.log10(a);
      }
      if (a <= 0 || a === 1 || b <= 0) throw new Error('Math ERROR');
      return Math.log(b) / Math.log(a);
    },
    abs: Math.abs,
    int: Math.trunc,
    intg: Math.floor,
    rnd: (v: number, digits = 0) => {
      const f = Math.pow(10, digits);
      return Math.round(v * f) / f;
    },
    fact: factorial,
    nCr,
    nPr,
    gcd,
    lcm,
    Pol: (px: number, py: number) => Math.hypot(px, py),
    Rec: (r: number, theta: number) => r * Math.cos(toRadians(theta, angleUnit)),
  };

  // Validate identifiers against allowlist before evaluating
  const identifiers = expr.match(/[A-Za-z_][A-Za-z0-9_]*/g) || [];
  for (const id of identifiers) {
    if (!(id in scope)) {
      return { ok: false, display: 'Syntax ERROR', error: `Biến/hàm không hỗ trợ: ${id}` };
    }
  }

  try {
    const keys = Object.keys(scope);
    const values = Object.values(scope);
    // eslint-disable-next-line no-new-func
    const fn = new Function(...keys, `"use strict"; return (${expr});`);
    const result = fn(...values);
    if (typeof result !== 'number' || !Number.isFinite(result)) {
      return { ok: false, display: 'Math ERROR', error: 'Math ERROR' };
    }
    const clean = Math.abs(result) < 1e-12 ? 0 : result;
    const fraction = toFractionString(clean);
    return {
      ok: true,
      value: clean,
      display: formatCasioNumber(clean),
      fraction: fraction && fraction.includes('/') ? fraction : undefined,
    };
  } catch (err: any) {
    const msg = err?.message === 'Math ERROR' ? 'Math ERROR' : 'Syntax ERROR';
    return { ok: false, display: msg, error: msg };
  }
}

// ==================== CALCULUS & SOLVERS ====================

export function numericalDerivative(
  expr: string,
  atX: number,
  angleUnit: AngleUnit = 'RAD',
  vars: Partial<CasioVariables> = {}
): CasioEvalResult {
  const h = 1e-6 * Math.max(1, Math.abs(atX));
  const fPlus = evaluateCasioExpression(expr, angleUnit, { ...vars, x: atX + h });
  const fMinus = evaluateCasioExpression(expr, angleUnit, { ...vars, x: atX - h });
  if (!fPlus.ok || !fMinus.ok || fPlus.value === undefined || fMinus.value === undefined) {
    return { ok: false, display: 'Math ERROR', error: 'Math ERROR' };
  }
  const deriv = (fPlus.value - fMinus.value) / (2 * h);
  if (!Number.isFinite(deriv)) return { ok: false, display: 'Math ERROR', error: 'Math ERROR' };
  return { ok: true, value: deriv, display: formatCasioNumber(deriv) };
}

/**
 * Composite Simpson's rule numerical integral.
 */
export function numericalIntegral(
  expr: string,
  a: number,
  b: number,
  angleUnit: AngleUnit = 'RAD',
  vars: Partial<CasioVariables> = {},
  subintervals = 200
): CasioEvalResult {
  const n = subintervals % 2 === 0 ? subintervals : subintervals + 1;
  const h = (b - a) / n;
  let sum = 0;
  for (let i = 0; i <= n; i++) {
    const x = a + i * h;
    const fx = evaluateCasioExpression(expr, angleUnit, { ...vars, x });
    if (!fx.ok || fx.value === undefined) return { ok: false, display: 'Math ERROR', error: 'Math ERROR' };
    const coef = i === 0 || i === n ? 1 : i % 2 === 0 ? 2 : 4;
    sum += coef * fx.value;
  }
  const val = (h / 3) * sum;
  if (!Number.isFinite(val)) return { ok: false, display: 'Math ERROR', error: 'Math ERROR' };
  return { ok: true, value: val, display: formatCasioNumber(val) };
}

export function summation(
  expr: string,
  start: number,
  end: number,
  angleUnit: AngleUnit = 'RAD',
  vars: Partial<CasioVariables> = {}
): CasioEvalResult {
  const s = Math.round(start);
  const e = Math.round(end);
  if (e < s || e - s > 10000) return { ok: false, display: 'Math ERROR', error: 'Range ERROR' };
  let total = 0;
  for (let i = s; i <= e; i++) {
    const r = evaluateCasioExpression(expr, angleUnit, { ...vars, x: i });
    if (!r.ok || r.value === undefined) return r;
    total += r.value;
  }
  return { ok: true, value: total, display: formatCasioNumber(total) };
}

export function productSeries(
  expr: string,
  start: number,
  end: number,
  angleUnit: AngleUnit = 'RAD',
  vars: Partial<CasioVariables> = {}
): CasioEvalResult {
  const s = Math.round(start);
  const e = Math.round(end);
  if (e < s || e - s > 500) return { ok: false, display: 'Math ERROR', error: 'Range ERROR' };
  let prod = 1;
  for (let i = s; i <= e; i++) {
    const r = evaluateCasioExpression(expr, angleUnit, { ...vars, x: i });
    if (!r.ok || r.value === undefined) return r;
    prod *= r.value;
  }
  return { ok: true, value: prod, display: formatCasioNumber(prod) };
}

/**
 * Newton-Raphson solver for f(x) = 0 starting at guess x0.
 */
export function solveEquationNewton(
  expr: string,
  x0 = 1,
  angleUnit: AngleUnit = 'RAD',
  vars: Partial<CasioVariables> = {}
): CasioEvalResult {
  let x = x0;
  for (let iter = 0; iter < 80; iter++) {
    const fx = evaluateCasioExpression(expr, angleUnit, { ...vars, x });
    if (!fx.ok || fx.value === undefined) return { ok: false, display: "Can't Solve", error: "Can't Solve" };
    if (Math.abs(fx.value) < 1e-10) {
      return { ok: true, value: x, display: formatCasioNumber(x) };
    }
    const dfx = numericalDerivative(expr, x, angleUnit, vars);
    if (!dfx.ok || dfx.value === undefined || Math.abs(dfx.value) < 1e-12) {
      x += 0.37; // escape stationary point
      continue;
    }
    const next = x - fx.value / dfx.value;
    if (!Number.isFinite(next)) return { ok: false, display: "Can't Solve", error: "Can't Solve" };
    if (Math.abs(next - x) < 1e-11) {
      return { ok: true, value: next, display: formatCasioNumber(next) };
    }
    x = next;
  }
  return { ok: false, display: "Can't Solve", error: "Can't Solve" };
}

// ==================== EQUATION & INEQUALITY SOLVERS ====================

export function solveLinearSystem2x2(
  a1: number,
  b1: number,
  c1: number,
  a2: number,
  b2: number,
  c2: number
): { status: 'unique' | 'infinite' | 'none'; x?: number; y?: number; text: string } {
  const det = a1 * b2 - a2 * b1;
  const dx = c1 * b2 - c2 * b1;
  const dy = a1 * c2 - a2 * c1;
  if (Math.abs(det) < 1e-12) {
    if (Math.abs(dx) < 1e-12 && Math.abs(dy) < 1e-12) {
      return { status: 'infinite', text: 'Vô số nghiệm' };
    }
    return { status: 'none', text: 'Vô nghiệm' };
  }
  const x = dx / det;
  const y = dy / det;
  return { status: 'unique', x, y, text: `x = ${formatCasioNumber(x)};  y = ${formatCasioNumber(y)}` };
}

export function solveLinearSystem3x3(m: number[][], rhs: number[]): {
  status: 'unique' | 'singular';
  roots?: [number, number, number];
  text: string;
} {
  const detA = det3x3(m);
  if (Math.abs(detA) < 1e-12) return { status: 'singular', text: 'Vô nghiệm / Vô số nghiệm' };
  const rep = (col: number) => m.map((row, r) => row.map((val, c) => (c === col ? rhs[r] : val)));
  const x = det3x3(rep(0)) / detA;
  const y = det3x3(rep(1)) / detA;
  const z = det3x3(rep(2)) / detA;
  return {
    status: 'unique',
    roots: [x, y, z],
    text: `x = ${formatCasioNumber(x)}; y = ${formatCasioNumber(y)}; z = ${formatCasioNumber(z)}`,
  };
}

export function solveQuadratic(a: number, b: number, c: number): string[] {
  if (Math.abs(a) < 1e-12) {
    if (Math.abs(b) < 1e-12) return [Math.abs(c) < 1e-12 ? 'Vô số nghiệm' : 'Vô nghiệm'];
    return [`x = ${formatCasioNumber(-c / b)}`];
  }
  const delta = b * b - 4 * a * c;
  if (delta > 1e-12) {
    const x1 = (-b + Math.sqrt(delta)) / (2 * a);
    const x2 = (-b - Math.sqrt(delta)) / (2 * a);
    return [`x₁ = ${formatCasioNumber(x1)}`, `x₂ = ${formatCasioNumber(x2)}`];
  }
  if (Math.abs(delta) <= 1e-12) {
    return [`x₁ = x₂ = ${formatCasioNumber(-b / (2 * a))}`];
  }
  const re = -b / (2 * a);
  const im = Math.sqrt(-delta) / Math.abs(2 * a);
  return [`x₁ = ${formatCasioNumber(re)} + ${formatCasioNumber(im)}i`, `x₂ = ${formatCasioNumber(re)} - ${formatCasioNumber(im)}i`];
}

export function solveCubic(a: number, b: number, c: number, d: number): string[] {
  if (Math.abs(a) < 1e-12) return solveQuadratic(b, c, d);
  // depressed cubic t^3 + pt + q = 0
  const b1 = b / a;
  const c1 = c / a;
  const d1 = d / a;
  const p = c1 - (b1 * b1) / 3;
  const q = (2 * b1 * b1 * b1) / 27 - (b1 * c1) / 3 + d1;
  const disc = (q * q) / 4 + (p * p * p) / 27;
  const shift = -b1 / 3;

  if (disc > 1e-12) {
    const u = Math.cbrt(-q / 2 + Math.sqrt(disc));
    const v = Math.cbrt(-q / 2 - Math.sqrt(disc));
    const x1 = u + v + shift;
    const re = -(u + v) / 2 + shift;
    const im = (Math.sqrt(3) / 2) * Math.abs(u - v);
    return [
      `x₁ = ${formatCasioNumber(x1)}`,
      `x₂ = ${formatCasioNumber(re)} + ${formatCasioNumber(im)}i`,
      `x₃ = ${formatCasioNumber(re)} - ${formatCasioNumber(im)}i`,
    ];
  }
  if (Math.abs(disc) <= 1e-12) {
    const u = Math.cbrt(-q / 2);
    return [
      `x₁ = ${formatCasioNumber(2 * u + shift)}`,
      `x₂ = x₃ = ${formatCasioNumber(-u + shift)}`,
    ];
  }
  const r = Math.sqrt((-p * p * p) / 27);
  const phi = Math.acos(Math.max(-1, Math.min(1, -q / (2 * r))));
  const m = 2 * Math.cbrt(r);
  const roots = [0, 1, 2]
    .map((k) => m * Math.cos((phi + 2 * Math.PI * k) / 3) + shift)
    .sort((u, v) => v - u);
  return roots.map((val, i) => `x${['₁', '₂', '₃'][i]} = ${formatCasioNumber(val)}`);
}

export function solveQuadraticInequality(
  a: number,
  b: number,
  c: number,
  op: '>' | '<' | '>=' | '<='
): string {
  if (Math.abs(a) < 1e-12) return 'Hệ số a phải khác 0';
  const delta = b * b - 4 * a * c;
  const strict = op === '>' || op === '<';
  const wantPositive = op === '>' || op === '>=';
  const sameSignAsA = wantPositive ? a > 0 : a < 0;
  const l = strict ? '<' : '≤';
  const g = strict ? '>' : '≥';

  if (delta < -1e-12) {
    return sameSignAsA ? 'Tất cả số thực (ℝ)' : 'Vô nghiệm (∅)';
  }
  if (Math.abs(delta) <= 1e-12) {
    const x0 = formatCasioNumber(-b / (2 * a));
    if (sameSignAsA) return strict ? `x ≠ ${x0}` : 'Tất cả số thực (ℝ)';
    return strict ? 'Vô nghiệm (∅)' : `x = ${x0}`;
  }
  const r1 = (-b - Math.sqrt(delta)) / (2 * a);
  const r2 = (-b + Math.sqrt(delta)) / (2 * a);
  const lo = formatCasioNumber(Math.min(r1, r2));
  const hi = formatCasioNumber(Math.max(r1, r2));
  return sameSignAsA ? `x ${l} ${lo} hoặc x ${g} ${hi}` : `${lo} ${l} x ${l} ${hi}`;
}

// ==================== COMPLEX, MATRIX, VECTOR, BASE-N, STATS, DIST ====================

export function complexOps(a: ComplexNumber, b: ComplexNumber, op: '+' | '-' | '*' | '/'): ComplexNumber {
  if (op === '+') return { re: a.re + b.re, im: a.im + b.im };
  if (op === '-') return { re: a.re - b.re, im: a.im - b.im };
  if (op === '*') return { re: a.re * b.re - a.im * b.im, im: a.re * b.im + a.im * b.re };
  const denom = b.re * b.re + b.im * b.im;
  if (denom === 0) throw new Error('Math ERROR');
  return { re: (a.re * b.re + a.im * b.im) / denom, im: (a.im * b.re - a.re * b.im) / denom };
}

export function formatComplex(z: ComplexNumber): string {
  const re = Math.abs(z.re) < 1e-12 ? 0 : z.re;
  const im = Math.abs(z.im) < 1e-12 ? 0 : z.im;
  if (im === 0) return formatCasioNumber(re);
  if (re === 0) return `${formatCasioNumber(im)}i`;
  return `${formatCasioNumber(re)} ${im >= 0 ? '+' : '−'} ${formatCasioNumber(Math.abs(im))}i`;
}

export function det2x2(m: [[number, number], [number, number]]): number {
  return m[0][0] * m[1][1] - m[0][1] * m[1][0];
}

export function det3x3(m: number[][]): number {
  return (
    m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) -
    m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) +
    m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0])
  );
}

export function convertBase(input: string, fromBase: 2 | 8 | 10 | 16): {
  dec: string;
  hex: string;
  bin: string;
  oct: string;
} | null {
  const cleaned = input.trim().replace(/\s+/g, '');
  if (!cleaned) return null;
  const parsed = parseInt(cleaned, fromBase);
  if (!Number.isFinite(parsed) || Number.isNaN(parsed)) return null;
  return {
    dec: String(parsed),
    hex: parsed.toString(16).toUpperCase(),
    bin: (parsed >>> 0).toString(2),
    oct: (parsed >>> 0).toString(8),
  };
}

export function vectorDot(a: number[], b: number[]): number {
  return a.reduce((sum, v, i) => sum + v * (b[i] ?? 0), 0);
}

export function vectorCross3D(a: [number, number, number], b: [number, number, number]): [number, number, number] {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

export function vectorNorm(v: number[]): number {
  return Math.hypot(...v);
}

export function stats1Var(values: number[]): {
  n: number;
  mean: number;
  sum: number;
  sumSq: number;
  sigma: number;
  sampleS: number;
  min: number;
  max: number;
} | null {
  if (values.length === 0) return null;
  const n = values.length;
  const sum = values.reduce((a, b) => a + b, 0);
  const sumSq = values.reduce((a, b) => a + b * b, 0);
  const mean = sum / n;
  const variancePop = values.reduce((a, b) => a + (b - mean) ** 2, 0) / n;
  const varianceSample = n > 1 ? values.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1) : 0;
  return {
    n,
    mean,
    sum,
    sumSq,
    sigma: Math.sqrt(variancePop),
    sampleS: Math.sqrt(varianceSample),
    min: Math.min(...values),
    max: Math.max(...values),
  };
}

export function normalPdf(x: number, mu = 0, sigma = 1): number {
  if (sigma <= 0) throw new Error('Math ERROR');
  const z = (x - mu) / sigma;
  return Math.exp(-0.5 * z * z) / (sigma * Math.sqrt(2 * Math.PI));
}

function erf(x: number): number {
  const sign = x < 0 ? -1 : 1;
  const ax = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * ax);
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-ax * ax);
  return sign * y;
}

export function normalCdf(x: number, mu = 0, sigma = 1): number {
  if (sigma <= 0) throw new Error('Math ERROR');
  return 0.5 * (1 + erf((x - mu) / (sigma * Math.SQRT2)));
}

export function binomialPdf(k: number, n: number, p: number): number {
  if (p < 0 || p > 1 || k < 0 || k > n) throw new Error('Math ERROR');
  return nCr(n, k) * Math.pow(p, k) * Math.pow(1 - p, n - k);
}
