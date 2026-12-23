import React, { useState, useRef, useEffect } from 'react';
import { X, GripHorizontal, Minimize2, Maximize2 } from 'lucide-react';
import {
  AngleUnit,
  CasioVariables,
  DEFAULT_CASIO_VARS,
  evaluateCasioExpression,
  formatCasioNumber,
  formatComplex,
  complexOps,
  numericalDerivative,
  numericalIntegral,
  summation,
  productSeries,
  solveEquationNewton,
  solveLinearSystem2x2,
  solveLinearSystem3x3,
  solveQuadratic,
  solveCubic,
  solveQuadraticInequality,
  convertBase,
  det2x2,
  det3x3,
  vectorDot,
  vectorCross3D,
  vectorNorm,
  stats1Var,
  normalPdf,
  normalCdf,
  binomialPdf,
  toFractionString,
} from './casioEngine';
import {
  CASIO_MODES,
  CASIO_CONSTANTS,
  CASIO_CONVERSIONS,
  CasioModeId,
} from './casioModes';

interface Casio580ModalProps {
  onClose: () => void;
}

export const Casio580Modal: React.FC<Casio580ModalProps> = ({ onClose }) => {
  const [mode, setMode] = useState<CasioModeId>('calc');
  const [overlay, setOverlay] = useState<'none' | 'menu' | 'setup' | 'const' | 'conv' | 'calculus' | 'sto'>('none');
  const [calcTool, setCalcTool] = useState<'deriv' | 'integ' | 'sum' | 'prod' | 'solve'>('deriv');
  const [compact, setCompact] = useState(false);

  const [expr, setExpr] = useState('');
  const [displayResult, setDisplayResult] = useState('0');
  const [subLine, setSubLine] = useState('');
  const [showFraction, setShowFraction] = useState(true);
  const [lastNumeric, setLastNumeric] = useState<number | null>(null);
  const [lastFraction, setLastFraction] = useState<string | null>(null);
  const [history, setHistory] = useState<string[]>([]);
  const [histIdx, setHistIdx] = useState(-1);

  const [shiftActive, setShiftActive] = useState(false);
  const [alphaActive, setAlphaActive] = useState(false);
  const [angleUnit, setAngleUnit] = useState<AngleUnit>('DEG');
  const [vars, setVars] = useState<CasioVariables>({ ...DEFAULT_CASIO_VARS });
  const [poweredOn, setPoweredOn] = useState(true);

  // Calculus tool inputs
  const [cExpr, setCExpr] = useState('x^2');
  const [cA, setCA] = useState('0');
  const [cB, setCB] = useState('2');
  const [cOut, setCOut] = useState('');

  // Mode-specific compact states
  const [cplxA, setCplxA] = useState('3');
  const [cplxAi, setCplxAi] = useState('4');
  const [cplxB, setCplxB] = useState('1');
  const [cplxBi, setCplxBi] = useState('-2');
  const [cplxOp, setCplxOp] = useState<'+' | '-' | '*' | '/'>('+');
  const [cplxOut, setCplxOut] = useState('');

  const [baseIn, setBaseIn] = useState('255');
  const [baseFrom, setBaseFrom] = useState<2 | 8 | 10 | 16>(10);

  const [eqnType, setEqnType] = useState<'sys2' | 'sys3' | 'quad' | 'cubic'>('quad');
  const [eqnVals, setEqnVals] = useState<string[]>(['1', '-3', '2', '0', '0', '0', '0', '0', '0', '0', '0', '0']);
  const [eqnOut, setEqnOut] = useState<string[]>([]);

  const [ineqA, setIneqA] = useState('1');
  const [ineqB, setIneqB] = useState('-3');
  const [ineqC, setIneqC] = useState('2');
  const [ineqOp, setIneqOp] = useState<'>' | '<' | '>=' | '<='>('<');

  const [ratioA, setRatioA] = useState('2');
  const [ratioB, setRatioB] = useState('5');
  const [ratioD, setRatioD] = useState('20');

  const [tableFn, setTableFn] = useState('x^2 - 2*x');
  const [tableStart, setTableStart] = useState('-2');
  const [tableEnd, setTableEnd] = useState('4');
  const [tableStep, setTableStep] = useState('1');

  const [statsInput, setStatsInput] = useState('7, 8, 8, 9, 6, 10, 8');
  const [distType, setDistType] = useState<'npdf' | 'ncdf' | 'bpdf'>('ncdf');
  const [distArgs, setDistArgs] = useState(['1.96', '0', '1']);

  const [vecA, setVecA] = useState('1, 2, 3');
  const [vecB, setVecB] = useState('4, 5, 6');

  const [matSize, setMatSize] = useState<2 | 3>(2);
  const [matVals, setMatVals] = useState('1, 2, 3, 4');

  const [sheetCells, setSheetCells] = useState<string[]>(['10', '20', '30', '40', '50']);

  // Draggable position
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const dragRef = useRef<{ dx: number; dy: number } | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const handleMove = (e: PointerEvent) => {
      if (!dragRef.current) return;
      const nx = Math.max(8, Math.min(window.innerWidth - 330, e.clientX - dragRef.current.dx));
      const ny = Math.max(8, Math.min(window.innerHeight - 120, e.clientY - dragRef.current.dy));
      setPos({ x: nx, y: ny });
    };
    const handleUp = () => {
      dragRef.current = null;
    };
    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
    };
  }, []);

  const startDrag = (e: React.PointerEvent) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    dragRef.current = { dx: e.clientX - rect.left, dy: e.clientY - rect.top };
  };

  const clearMods = () => {
    setShiftActive(false);
    setAlphaActive(false);
  };

  const append = (tok: string) => {
    if (!poweredOn) return;
    setOverlay('none');
    setExpr((prev) => prev + tok);
    clearMods();
  };

  const handleEvaluate = () => {
    if (!poweredOn) return;
    if (overlay === 'calculus') {
      runCalculusTool();
      return;
    }
    const target = expr.trim() || String(vars.Ans);
    const res = evaluateCasioExpression(target, angleUnit, vars);
    if (res.ok && res.value !== undefined) {
      setVars((prev) => ({ ...prev, PreAns: prev.Ans, Ans: res.value! }));
      setLastNumeric(res.value);
      setLastFraction(res.fraction || null);
      setShowFraction(Boolean(res.fraction));
      setDisplayResult(res.fraction || res.display);
      setSubLine(target);
      setHistory((prev) => [target, ...prev.filter((h) => h !== target)].slice(0, 20));
      setHistIdx(-1);
    } else {
      setDisplayResult(res.display);
      setLastNumeric(null);
      setLastFraction(null);
    }
    clearMods();
  };

  const handleSD = () => {
    if (lastNumeric === null) return;
    if (lastFraction) {
      const next = !showFraction;
      setShowFraction(next);
      setDisplayResult(next ? lastFraction : formatCasioNumber(lastNumeric));
    } else {
      const frac = toFractionString(lastNumeric);
      if (frac && frac.includes('/')) {
        setLastFraction(frac);
        setShowFraction(true);
        setDisplayResult(frac);
      }
    }
  };

  const runCalculusTool = () => {
    const a = Number(cA);
    const b = Number(cB);
    let r;
    if (calcTool === 'deriv') r = numericalDerivative(cExpr, a, angleUnit, vars);
    else if (calcTool === 'integ') r = numericalIntegral(cExpr, a, b, angleUnit, vars);
    else if (calcTool === 'sum') r = summation(cExpr, a, b, angleUnit, vars);
    else if (calcTool === 'prod') r = productSeries(cExpr, a, b, angleUnit, vars);
    else r = solveEquationNewton(cExpr, Number.isFinite(a) ? a : 1, angleUnit, vars);
    setCOut(r.display);
    setDisplayResult(r.display);
    if (r.ok && r.value !== undefined) {
      setVars((prev) => ({ ...prev, PreAns: prev.Ans, Ans: r.value! }));
    }
  };

  const handleAC = () => {
    if (shiftActive) {
      setPoweredOn(false);
      setExpr('');
      setDisplayResult('');
      clearMods();
      return;
    }
    setPoweredOn(true);
    setExpr('');
    setDisplayResult('0');
    setSubLine('');
    setOverlay('none');
    clearMods();
  };

  const handleDEL = () => {
    if (!poweredOn) return;
    setExpr((prev) => prev.slice(0, -1));
    clearMods();
  };

  const handleMemAdd = () => {
    const val = lastNumeric ?? (evaluateCasioExpression(expr || '0', angleUnit, vars).value || 0);
    setVars((prev) => ({ ...prev, M: shiftActive ? prev.M - val : prev.M + val }));
    setSubLine(shiftActive ? 'M−' : 'M+');
    clearMods();
  };

  const handleStoVar = (letter: keyof CasioVariables) => {
    const val = lastNumeric ?? evaluateCasioExpression(expr || '0', angleUnit, vars).value ?? 0;
    setVars((prev) => ({ ...prev, [letter]: val }));
    setSubLine(`Ans → ${letter}`);
    setDisplayResult(formatCasioNumber(val));
    setOverlay('none');
    clearMods();
  };

  const parseNums = (raw: string) =>
    raw
      .split(/[,;\s]+/)
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isFinite(n));

  const renderLcdContent = () => {
    if (!poweredOn) {
      return <div className="h-full flex items-center justify-center text-[10px] text-[#7c8976]">OFF — nhấn ON</div>;
    }

    if (overlay === 'menu') {
      return (
        <div className="grid grid-cols-3 gap-1 text-[9px] leading-tight">
          {CASIO_MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => {
                setMode(m.id);
                setOverlay('none');
              }}
              className={`px-1 py-1 rounded text-left cursor-pointer border transition ${
                mode === m.id
                  ? 'bg-[#1f291e] text-[#dce8d5] border-[#1f291e]'
                  : 'bg-[#c5d3bd] text-[#1f291e] border-[#96a68d] hover:bg-[#b5c6ac]'
              }`}
            >
              <div className="font-black">{m.key}: {m.shortLabel}</div>
            </button>
          ))}
        </div>
      );
    }

    if (overlay === 'setup') {
      return (
        <div className="space-y-1.5 text-[10px] text-[#1c241b]">
          <div className="font-black uppercase tracking-wide border-b border-[#8fa087] pb-0.5">Angle Unit (SETUP)</div>
          <div className="flex gap-1.5">
            {(['DEG', 'RAD', 'GRAD'] as AngleUnit[]).map((u) => (
              <button
                key={u}
                type="button"
                onClick={() => {
                  setAngleUnit(u);
                  setOverlay('none');
                }}
                className={`flex-1 py-1 rounded font-bold border cursor-pointer ${
                  angleUnit === u ? 'bg-[#1f291e] text-[#e0ebd9] border-[#1f291e]' : 'bg-[#c5d3bd] border-[#8fa087]'
                }`}
              >
                {u}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => {
              setVars({ ...DEFAULT_CASIO_VARS });
              setSubLine('Memory Cleared');
              setOverlay('none');
            }}
            className="w-full py-1 rounded bg-[#c5d3bd] border border-[#8fa087] font-bold cursor-pointer hover:bg-[#b5c6ac]"
          >
            Reset biến nhớ (A-F, M, Ans)
          </button>
        </div>
      );
    }

    if (overlay === 'const') {
      return (
        <div className="max-h-20 overflow-y-auto grid grid-cols-2 gap-1 text-[9px]">
          {CASIO_CONSTANTS.map((c) => (
            <button
              key={c.code}
              type="button"
              onClick={() => {
                setExpr((prev) => prev + String(c.value));
                setSubLine(`${c.symbol} = ${c.value} ${c.unit}`);
                setOverlay('none');
              }}
              className="px-1 py-0.5 rounded bg-[#c5d3bd] hover:bg-[#1f291e] hover:text-[#e0ebd9] text-left cursor-pointer truncate border border-[#94a68c]"
            >
              <strong>{c.symbol}</strong> {c.name}
            </button>
          ))}
        </div>
      );
    }

    if (overlay === 'conv') {
      return (
        <div className="max-h-20 overflow-y-auto grid grid-cols-2 gap-1 text-[9px]">
          {CASIO_CONVERSIONS.map((cv) => (
            <button
              key={cv.code}
              type="button"
              onClick={() => {
                const cur = lastNumeric ?? (evaluateCasioExpression(expr || '0', angleUnit, vars).value ?? 0);
                let out = cur * cv.factor;
                if (cv.type === 'c2f') out = (cur * 9) / 5 + 32;
                if (cv.type === 'f2c') out = ((cur - 32) * 5) / 9;
                if (cv.type === 'c2k') out = cur + 273.15;
                if (cv.type === 'k2c') out = cur - 273.15;
                setDisplayResult(formatCasioNumber(out));
                setSubLine(`${formatCasioNumber(cur)} (${cv.label})`);
                setLastNumeric(out);
                setOverlay('none');
              }}
              className="px-1 py-0.5 rounded bg-[#c5d3bd] hover:bg-[#1f291e] hover:text-[#e0ebd9] text-left cursor-pointer truncate border border-[#94a68c]"
            >
              {cv.label}
            </button>
          ))}
        </div>
      );
    }

    if (overlay === 'sto') {
      return (
        <div className="space-y-1 text-[10px]">
          <div className="font-bold">Lưu giá trị hiện tại vào biến:</div>
          <div className="grid grid-cols-5 gap-1">
            {(['A', 'B', 'C', 'D', 'E', 'F', 'x', 'y', 'z', 'M'] as const).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => handleStoVar(k)}
                className="py-0.5 rounded bg-[#c5d3bd] hover:bg-[#1f291e] hover:text-[#e0ebd9] font-black border border-[#94a68c] cursor-pointer"
              >
                {k}
              </button>
            ))}
          </div>
        </div>
      );
    }

    if (overlay === 'calculus') {
      return (
        <div className="space-y-1 text-[9px] text-[#1c241b]">
          <div className="flex gap-1">
            {(
              [
                ['deriv', 'd/dx'],
                ['integ', '∫'],
                ['sum', 'Σ'],
                ['prod', 'Π'],
                ['solve', 'SOLVE'],
              ] as const
            ).map(([id, lbl]) => (
              <button
                key={id}
                type="button"
                onClick={() => setCalcTool(id)}
                className={`px-1 py-0.5 rounded font-bold border cursor-pointer ${
                  calcTool === id ? 'bg-[#1f291e] text-[#dce8d5] border-[#1f291e]' : 'bg-[#c5d3bd] border-[#8fa087]'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-12 gap-1 items-center">
            <input
              value={cExpr}
              onChange={(e) => setCExpr(e.target.value)}
              placeholder="f(x)"
              className="col-span-6 px-1 py-0.5 rounded bg-[#edf4e8] border border-[#8fa087] font-mono text-[10px] text-[#182018]"
            />
            <input
              value={cA}
              onChange={(e) => setCA(e.target.value)}
              placeholder={calcTool === 'deriv' || calcTool === 'solve' ? 'x0' : 'a'}
              className="col-span-3 px-1 py-0.5 rounded bg-[#edf4e8] border border-[#8fa087] font-mono text-[10px] text-[#182018]"
            />
            {calcTool !== 'deriv' && calcTool !== 'solve' && (
              <input
                value={cB}
                onChange={(e) => setCB(e.target.value)}
                placeholder="b"
                className="col-span-3 px-1 py-0.5 rounded bg-[#edf4e8] border border-[#8fa087] font-mono text-[10px] text-[#182018]"
              />
            )}
          </div>
          <div className="flex justify-between items-center">
            <span className="font-mono font-bold text-[11px]">{cOut || 'Nhấn = để tính'}</span>
            <button
              type="button"
              onClick={runCalculusTool}
              className="px-2 py-0.5 rounded bg-[#1f291e] text-[#dce8d5] font-bold cursor-pointer"
            >
              Tính
            </button>
          </div>
        </div>
      );
    }

    if (mode === 'complex') {
      return (
        <div className="space-y-1 text-[9px] text-[#1c241b]">
          <div className="grid grid-cols-5 gap-1 items-center">
            <input value={cplxA} onChange={(e) => setCplxA(e.target.value)} className="px-1 py-0.5 rounded bg-[#edf4e8] border border-[#8fa087] font-mono" />
            <input value={cplxAi} onChange={(e) => setCplxAi(e.target.value)} className="px-1 py-0.5 rounded bg-[#edf4e8] border border-[#8fa087] font-mono" />
            <select value={cplxOp} onChange={(e) => setCplxOp(e.target.value as any)} className="px-0.5 py-0.5 rounded bg-[#edf4e8] border border-[#8fa087] font-bold">
              <option value="+">+</option>
              <option value="-">−</option>
              <option value="*">×</option>
              <option value="/">÷</option>
            </select>
            <input value={cplxB} onChange={(e) => setCplxB(e.target.value)} className="px-1 py-0.5 rounded bg-[#edf4e8] border border-[#8fa087] font-mono" />
            <input value={cplxBi} onChange={(e) => setCplxBi(e.target.value)} className="px-1 py-0.5 rounded bg-[#edf4e8] border border-[#8fa087] font-mono" />
          </div>
          <div className="flex items-center justify-between gap-1">
            <button
              type="button"
              onClick={() => {
                try {
                  const res = complexOps({ re: Number(cplxA), im: Number(cplxAi) }, { re: Number(cplxB), im: Number(cplxBi) }, cplxOp);
                  setCplxOut(`${formatComplex(res)} | |z₁|=${formatCasioNumber(Math.hypot(Number(cplxA), Number(cplxAi)))}`);
                } catch {
                  setCplxOut('Math ERROR');
                }
              }}
              className="px-2 py-0.5 rounded bg-[#1f291e] text-[#dce8d5] font-bold cursor-pointer"
            >
              Tính z₁ op z₂
            </button>
            <span className="font-mono font-bold truncate">{cplxOut || 'a+bi'}</span>
          </div>
        </div>
      );
    }

    if (mode === 'base_n') {
      const conv = convertBase(baseIn, baseFrom);
      return (
        <div className="space-y-1 text-[9px] text-[#1c241b]">
          <div className="flex gap-1">
            <select value={baseFrom} onChange={(e) => setBaseFrom(Number(e.target.value) as any)} className="px-1 py-0.5 rounded bg-[#edf4e8] border border-[#8fa087] font-bold">
              <option value={10}>DEC</option>
              <option value={16}>HEX</option>
              <option value={2}>BIN</option>
              <option value={8}>OCT</option>
            </select>
            <input value={baseIn} onChange={(e) => setBaseIn(e.target.value)} className="flex-1 px-1 py-0.5 rounded bg-[#edf4e8] border border-[#8fa087] font-mono" />
          </div>
          {conv ? (
            <div className="grid grid-cols-2 gap-x-2 font-mono font-bold text-[9px]">
              <div>D: {conv.dec}</div>
              <div>H: {conv.hex}</div>
              <div>O: {conv.oct}</div>
              <div className="truncate">B: {conv.bin}</div>
            </div>
          ) : (
            <div className="font-bold">Syntax ERROR</div>
          )}
        </div>
      );
    }

    if (mode === 'equation') {
      const runEqn = () => {
        const n = eqnVals.map((v) => Number(v) || 0);
        if (eqnType === 'quad') setEqnOut(solveQuadratic(n[0], n[1], n[2]));
        else if (eqnType === 'cubic') setEqnOut(solveCubic(n[0], n[1], n[2], n[3]));
        else if (eqnType === 'sys2') setEqnOut([solveLinearSystem2x2(n[0], n[1], n[2], n[3], n[4], n[5]).text]);
        else {
          setEqnOut([
            solveLinearSystem3x3(
              [
                [n[0], n[1], n[2]],
                [n[4], n[5], n[6]],
                [n[8], n[9], n[10]],
              ],
              [n[3], n[7], n[11]]
            ).text,
          ]);
        }
      };
      const count = eqnType === 'quad' ? 3 : eqnType === 'cubic' ? 4 : eqnType === 'sys2' ? 6 : 12;
      return (
        <div className="space-y-1 text-[9px]">
          <div className="flex gap-1">
            {([['quad', 'ax²'], ['cubic', 'ax³'], ['sys2', 'Hệ 2'], ['sys3', 'Hệ 3']] as const).map(([id, lb]) => (
              <button key={id} type="button" onClick={() => setEqnType(id)} className={`px-1 py-0.5 rounded font-bold border cursor-pointer ${eqnType === id ? 'bg-[#1f291e] text-[#dce8d5]' : 'bg-[#c5d3bd]'}`}>
                {lb}
              </button>
            ))}
            <button type="button" onClick={runEqn} className="ml-auto px-1.5 py-0.5 rounded bg-[#1f291e] text-[#dce8d5] font-bold cursor-pointer">Giải</button>
          </div>
          <div className={`grid gap-0.5 ${count <= 4 ? 'grid-cols-4' : count === 6 ? 'grid-cols-3' : 'grid-cols-4'}`}>
            {Array.from({ length: count }).map((_, i) => (
              <input
                key={i}
                value={eqnVals[i]}
                onChange={(e) => {
                  const cp = [...eqnVals];
                  cp[i] = e.target.value;
                  setEqnVals(cp);
                }}
                className="px-1 py-0.5 rounded bg-[#edf4e8] border border-[#8fa087] font-mono text-[9px]"
              />
            ))}
          </div>
          {eqnOut.length > 0 && <div className="font-mono font-bold text-[9px] truncate">{eqnOut.join(' | ')}</div>}
        </div>
      );
    }

    if (mode === 'inequality') {
      return (
        <div className="space-y-1 text-[9px]">
          <div className="flex gap-1 items-center">
            <input value={ineqA} onChange={(e) => setIneqA(e.target.value)} className="w-10 px-1 py-0.5 bg-[#edf4e8] border border-[#8fa087] rounded font-mono" />
            <span>x²+</span>
            <input value={ineqB} onChange={(e) => setIneqB(e.target.value)} className="w-10 px-1 py-0.5 bg-[#edf4e8] border border-[#8fa087] rounded font-mono" />
            <span>x+</span>
            <input value={ineqC} onChange={(e) => setIneqC(e.target.value)} className="w-10 px-1 py-0.5 bg-[#edf4e8] border border-[#8fa087] rounded font-mono" />
            <select value={ineqOp} onChange={(e) => setIneqOp(e.target.value as any)} className="px-0.5 py-0.5 bg-[#edf4e8] border border-[#8fa087] rounded font-bold">
              <option value=">">&gt;0</option>
              <option value="<">&lt;0</option>
              <option value=">=">≥0</option>
              <option value="<=">≤0</option>
            </select>
          </div>
          <div className="font-mono font-bold text-[10px]">
            {solveQuadraticInequality(Number(ineqA), Number(ineqB), Number(ineqC), ineqOp)}
          </div>
        </div>
      );
    }

    if (mode === 'ratio') {
      const a = Number(ratioA);
      const b = Number(ratioB);
      const d = Number(ratioD);
      const x = b !== 0 ? (a * d) / b : NaN;
      return (
        <div className="space-y-1 text-[9px]">
          <div className="flex items-center gap-1 font-bold">
            <input value={ratioA} onChange={(e) => setRatioA(e.target.value)} className="w-12 px-1 py-0.5 bg-[#edf4e8] border border-[#8fa087] rounded font-mono" />
            <span>:</span>
            <input value={ratioB} onChange={(e) => setRatioB(e.target.value)} className="w-12 px-1 py-0.5 bg-[#edf4e8] border border-[#8fa087] rounded font-mono" />
            <span>= X :</span>
            <input value={ratioD} onChange={(e) => setRatioD(e.target.value)} className="w-12 px-1 py-0.5 bg-[#edf4e8] border border-[#8fa087] rounded font-mono" />
          </div>
          <div className="font-mono font-bold text-[11px]">X = {Number.isFinite(x) ? formatCasioNumber(x) : 'Math ERROR'}</div>
        </div>
      );
    }

    if (mode === 'table') {
      const s = Number(tableStart);
      const e = Number(tableEnd);
      const st = Math.max(0.01, Number(tableStep) || 1);
      const rows: { x: number; y: string }[] = [];
      for (let x = s; x <= e && rows.length < 12; x += st) {
        const rx = Number(x.toFixed(6));
        rows.push({ x: rx, y: evaluateCasioExpression(tableFn, angleUnit, { ...vars, x: rx }).display });
      }
      return (
        <div className="space-y-1 text-[9px]">
          <div className="flex gap-1">
            <input value={tableFn} onChange={(ev) => setTableFn(ev.target.value)} className="flex-1 px-1 py-0.5 bg-[#edf4e8] border border-[#8fa087] rounded font-mono" />
            <input value={tableStart} onChange={(ev) => setTableStart(ev.target.value)} className="w-9 px-0.5 py-0.5 bg-[#edf4e8] border border-[#8fa087] rounded font-mono" />
            <input value={tableEnd} onChange={(ev) => setTableEnd(ev.target.value)} className="w-9 px-0.5 py-0.5 bg-[#edf4e8] border border-[#8fa087] rounded font-mono" />
            <input value={tableStep} onChange={(ev) => setTableStep(ev.target.value)} className="w-9 px-0.5 py-0.5 bg-[#edf4e8] border border-[#8fa087] rounded font-mono" />
          </div>
          <div className="max-h-12 overflow-y-auto grid grid-cols-3 gap-x-2 font-mono font-bold text-[9px]">
            {rows.map((r) => (
              <div key={r.x}>{r.x}→{r.y}</div>
            ))}
          </div>
        </div>
      );
    }

    if (mode === 'stats') {
      const st = stats1Var(parseNums(statsInput));
      return (
        <div className="space-y-1 text-[9px]">
          <input value={statsInput} onChange={(e) => setStatsInput(e.target.value)} className="w-full px-1 py-0.5 bg-[#edf4e8] border border-[#8fa087] rounded font-mono" />
          {st ? (
            <div className="grid grid-cols-2 gap-x-2 font-mono font-bold">
              <div>n={st.n} | x̄={formatCasioNumber(st.mean)}</div>
              <div>σ={formatCasioNumber(st.sigma)}</div>
              <div>Σx={formatCasioNumber(st.sum)}</div>
              <div>s={formatCasioNumber(st.sampleS)}</div>
            </div>
          ) : (
            <div>Nhập dữ liệu cách nhau dấu phẩy</div>
          )}
        </div>
      );
    }

    if (mode === 'dist') {
      const [a, b, c] = distArgs.map(Number);
      let out = '—';
      try {
        if (distType === 'npdf') out = formatCasioNumber(normalPdf(a, b, c));
        else if (distType === 'ncdf') out = formatCasioNumber(normalCdf(a, b, c));
        else out = formatCasioNumber(binomialPdf(a, b, c));
      } catch {
        out = 'Math ERROR';
      }
      return (
        <div className="space-y-1 text-[9px]">
          <div className="flex gap-1">
            {([['ncdf', 'NormCD'], ['npdf', 'NormPD'], ['bpdf', 'BinoPD']] as const).map(([id, lb]) => (
              <button key={id} type="button" onClick={() => setDistType(id)} className={`px-1 py-0.5 rounded font-bold border cursor-pointer ${distType === id ? 'bg-[#1f291e] text-[#dce8d5]' : 'bg-[#c5d3bd]'}`}>
                {lb}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-3 gap-1">
            {distArgs.map((val, idx) => (
              <input key={idx} value={val} onChange={(e) => { const cp = [...distArgs]; cp[idx] = e.target.value; setDistArgs(cp); }} className="px-1 py-0.5 bg-[#edf4e8] border border-[#8fa087] rounded font-mono" />
            ))}
          </div>
          <div className="font-mono font-bold text-[10px]">P = {out}</div>
        </div>
      );
    }

    if (mode === 'vector') {
      const a = parseNums(vecA);
      const b = parseNums(vecB);
      const a3: [number, number, number] = [a[0] || 0, a[1] || 0, a[2] || 0];
      const b3: [number, number, number] = [b[0] || 0, b[1] || 0, b[2] || 0];
      const cross = vectorCross3D(a3, b3);
      return (
        <div className="space-y-1 text-[9px] font-mono">
          <div className="flex gap-1">
            <input value={vecA} onChange={(e) => setVecA(e.target.value)} className="flex-1 px-1 py-0.5 bg-[#edf4e8] border border-[#8fa087] rounded" />
            <input value={vecB} onChange={(e) => setVecB(e.target.value)} className="flex-1 px-1 py-0.5 bg-[#edf4e8] border border-[#8fa087] rounded" />
          </div>
          <div className="font-bold">a·b={formatCasioNumber(vectorDot(a3, b3))} | |a|={formatCasioNumber(vectorNorm(a3))}</div>
          <div className="font-bold truncate">a×b=({cross.join(', ')})</div>
        </div>
      );
    }

    if (mode === 'matrix') {
      const vals = parseNums(matVals);
      const d =
        matSize === 2
          ? det2x2([
              [vals[0] || 0, vals[1] || 0],
              [vals[2] || 0, vals[3] || 0],
            ])
          : det3x3([
              [vals[0] || 0, vals[1] || 0, vals[2] || 0],
              [vals[3] || 0, vals[4] || 0, vals[5] || 0],
              [vals[6] || 0, vals[7] || 0, vals[8] || 0],
            ]);
      return (
        <div className="space-y-1 text-[9px] font-mono">
          <div className="flex gap-1">
            <button type="button" onClick={() => { setMatSize(2); setMatVals('1, 2, 3, 4'); }} className={`px-1.5 py-0.5 rounded font-bold cursor-pointer ${matSize === 2 ? 'bg-[#1f291e] text-[#dce8d5]' : 'bg-[#c5d3bd]'}`}>2×2</button>
            <button type="button" onClick={() => { setMatSize(3); setMatVals('1,0,0,0,2,0,0,0,3'); }} className={`px-1.5 py-0.5 rounded font-bold cursor-pointer ${matSize === 3 ? 'bg-[#1f291e] text-[#dce8d5]' : 'bg-[#c5d3bd]'}`}>3×3</button>
            <input value={matVals} onChange={(e) => setMatVals(e.target.value)} className="flex-1 px-1 py-0.5 bg-[#edf4e8] border border-[#8fa087] rounded" />
          </div>
          <div className="font-bold text-[10px]">Det(MatA) = {formatCasioNumber(d)}</div>
        </div>
      );
    }

    if (mode === 'spreadsheet') {
      const nums = sheetCells.map(Number).filter(Number.isFinite);
      const sum = nums.reduce((a, b) => a + b, 0);
      return (
        <div className="space-y-1 text-[9px]">
          <div className="grid grid-cols-5 gap-1">
            {sheetCells.map((c, idx) => (
              <input key={idx} value={c} onChange={(e) => { const cp = [...sheetCells]; cp[idx] = e.target.value; setSheetCells(cp); }} className="px-1 py-0.5 bg-[#edf4e8] border border-[#8fa087] rounded font-mono text-center" />
            ))}
          </div>
          <div className="font-mono font-bold">Sum = {formatCasioNumber(sum)} | Mean = {nums.length ? formatCasioNumber(sum / nums.length) : 0}</div>
        </div>
      );
    }

    // Default CALC mode: authentic Natural Display LCD
    return (
      <div className="flex flex-col justify-between h-full">
        <div className="text-[11px] font-mono text-[#2d382c] min-h-[18px] break-all leading-tight">
          {expr || subLine || ''}
        </div>
        <div className="text-right font-mono font-extrabold text-[22px] tracking-tight text-[#111811] leading-none overflow-x-auto whitespace-nowrap">
          {displayResult}
        </div>
      </div>
    );
  };

  const modeLabel = CASIO_MODES.find((m) => m.id === mode)?.shortLabel || 'CALC';

  const SciKey: React.FC<{
    label: string;
    shiftLbl?: string;
    alphaLbl?: string;
    onClick: () => void;
    tone?: 'dark' | 'blue' | 'optn';
  }> = ({ label, shiftLbl, alphaLbl, onClick, tone = 'dark' }) => (
    <div className="flex flex-col items-center">
      <div className="h-[11px] w-full flex items-end justify-between px-0.5 text-[7.5px] font-extrabold leading-none tracking-tight whitespace-nowrap">
        <span className="text-[#f0c659]">{shiftLbl || ''}</span>
        <span className="text-[#f27ca3]">{alphaLbl || ''}</span>
      </div>
      <button
        type="button"
        onClick={onClick}
        className={`w-full h-[24px] rounded-[5px] text-[10px] font-bold flex items-center justify-center transition active:scale-95 cursor-pointer shadow-[0_2px_0_rgba(0,0,0,0.45)] border ${
          tone === 'blue'
            ? 'bg-[#2b7cf6] hover:bg-[#3f8af9] text-white border-[#1b56b0] text-[11px]'
            : tone === 'optn'
            ? 'bg-[#2d3034] hover:bg-[#3a3e43] text-white border-[#1f2225] text-[9px] tracking-tight'
            : 'bg-[#25282c] hover:bg-[#34383e] text-white border-[#17191c]'
        }`}
      >
        {label}
      </button>
    </div>
  );

  const NumKey: React.FC<{
    label: string;
    shiftLbl?: string;
    alphaLbl?: string;
    onClick: () => void;
  }> = ({ label, shiftLbl, alphaLbl, onClick }) => (
    <div className="flex flex-col items-center">
      <div className="h-[11px] w-full flex items-end justify-between px-0.5 text-[7.5px] font-extrabold leading-none whitespace-nowrap">
        <span className="text-[#f0c659]">{shiftLbl || ''}</span>
        <span className="text-[#f27ca3]">{alphaLbl || ''}</span>
      </div>
      <button
        type="button"
        onClick={onClick}
        className="w-full h-[30px] rounded-[6px] bg-[#f4f5f6] hover:bg-white text-[#1b1e22] font-extrabold text-[15px] flex items-center justify-center shadow-[0_2px_0_rgba(0,0,0,0.35)] border border-[#c8ccd0] active:scale-95 transition cursor-pointer"
      >
        {label}
      </button>
    </div>
  );

  return (
    <div
      ref={containerRef}
      data-testid="casio-580-modal"
      style={pos ? { left: pos.x, top: pos.y, right: 'auto', bottom: 'auto' } : undefined}
      className={`fixed z-50 select-none ${pos ? '' : 'bottom-4 right-4'} ${compact ? 'w-[280px]' : 'w-[318px]'}`}
    >
      {/* Silver Outer Bezel matching Casio fx-580VN X Emulator */}
      <div className="rounded-[24px] p-[4px] bg-gradient-to-b from-[#e4e7ea] via-[#c7ccd1] to-[#9fa5ab] shadow-2xl shadow-black/50 border border-[#7c8288]">
        {/* Dark Slate Inner Chassis */}
        <div className="rounded-[20px] bg-gradient-to-b from-[#4d5156] via-[#45494e] to-[#3b3f44] px-3.5 pt-2.5 pb-3.5 text-white border border-[#2c2f33]">
          {/* Drag Bar + Window Actions */}
          <div
            onPointerDown={startDrag}
            className="flex items-center justify-between mb-1.5 cursor-grab active:cursor-grabbing"
          >
            <div className="flex items-center gap-1.5">
              <GripHorizontal className="w-3.5 h-3.5 text-slate-300/60" />
              <span className="font-black tracking-[0.14em] text-[15px] text-white leading-none font-sans">
                CASIO
              </span>
              <span className="text-[8px] font-semibold text-slate-300 tracking-wide">fx-580VN X</span>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setCompact((v) => !v)}
                aria-label="Thu gọn hoặc mở rộng máy tính"
                className="p-1 rounded-md hover:bg-white/10 text-slate-200 cursor-pointer"
              >
                {compact ? <Maximize2 className="w-3 h-3" /> : <Minimize2 className="w-3 h-3" />}
              </button>
              <button
                type="button"
                onClick={onClose}
                aria-label="Đóng máy tính Casio fx-580VN X"
                className="p-1 rounded-md hover:bg-rose-500/80 text-slate-200 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Salmon-coral CLASSWIZ branding */}
          <div className="text-center text-[11px] font-bold tracking-[0.28em] text-[#e58980] mb-1.5">
            CLASSWIZ
          </div>

          {/* Recessed Black Screen Bezel + Sage-Green LCD */}
          <div className="rounded-[12px] bg-[#141618] p-[7px] shadow-inner mb-2.5 border border-[#0b0c0d]">
            <div className="rounded-[6px] bg-[#d4e0ce] text-[#172017] px-2.5 py-1.5 min-h-[82px] flex flex-col justify-between shadow-[inset_0_2px_4px_rgba(0,0,0,0.18)] border border-[#96a68d]">
              {/* LCD Indicators row */}
              <div className="flex items-center justify-between text-[8.5px] font-mono font-extrabold text-[#1c261c] border-b border-[#b2c2a9] pb-0.5 mb-1">
                <div className="flex items-center gap-1.5">
                  {shiftActive && <span className="px-1 bg-[#1f291e] text-[#dce8d5] rounded-[2px]">S</span>}
                  {alphaActive && <span className="px-1 bg-[#1f291e] text-[#dce8d5] rounded-[2px]">A</span>}
                  {Math.abs(vars.M) > 1e-12 && <span className="px-1 bg-[#1f291e] text-[#dce8d5] rounded-[2px]">M</span>}
                  <span>√□</span>
                  <span className="px-1 border border-[#2a3829] rounded-[2px] leading-none">{angleUnit[0]}</span>
                </div>
                <span className="text-[8px] font-bold opacity-80">{modeLabel}</span>
              </div>

              <div className="flex-1 flex flex-col justify-center">{renderLcdContent()}</div>
            </div>
          </div>

          {/* Top Control Row: SHIFT / ALPHA / D-Pad / MENU SETUP / ON */}
          <div className="grid grid-cols-12 items-center gap-1 mb-2">
            <div className="col-span-2 flex flex-col items-center">
              <span className="text-[7px] font-extrabold text-[#f0c659] mb-0.5">SHIFT</span>
              <button
                type="button"
                onClick={() => {
                  setShiftActive((v) => !v);
                  setAlphaActive(false);
                }}
                aria-label="SHIFT"
                className={`w-7 h-7 rounded-full border shadow-[0_2px_0_rgba(0,0,0,0.45)] cursor-pointer transition ${
                  shiftActive
                    ? 'bg-[#f0c659] border-[#a8821d]'
                    : 'bg-gradient-to-b from-[#9ca2a8] to-[#797f85] border-[#51565b]'
                }`}
              />
            </div>

            <div className="col-span-2 flex flex-col items-center">
              <span className="text-[7px] font-extrabold text-[#f27ca3] mb-0.5">ALPHA</span>
              <button
                type="button"
                onClick={() => {
                  setAlphaActive((v) => !v);
                  setShiftActive(false);
                }}
                aria-label="ALPHA"
                className={`w-7 h-7 rounded-full border shadow-[0_2px_0_rgba(0,0,0,0.45)] cursor-pointer transition ${
                  alphaActive
                    ? 'bg-[#f27ca3] border-[#a83e63]'
                    : 'bg-gradient-to-b from-[#9ca2a8] to-[#797f85] border-[#51565b]'
                }`}
              />
            </div>

            {/* Diamond D-Pad */}
            <div className="col-span-4 flex items-center justify-center">
              <div className="relative w-[62px] h-[44px] rounded-[18px] bg-[#2a2d31] border border-[#191b1e] shadow-inner flex items-center justify-center">
                <button
                  type="button"
                  aria-label="Lịch sử trước"
                  onClick={() => {
                    if (history.length === 0) return;
                    const next = Math.min(history.length - 1, histIdx + 1);
                    setHistIdx(next);
                    setExpr(history[next]);
                  }}
                  className="absolute top-0.5 left-1/2 -translate-x-1/2 w-6 h-3 rounded-t-full bg-[#8f959c] hover:bg-[#a9afb6] cursor-pointer text-[7px] text-[#222] flex items-center justify-center"
                >
                  ▲
                </button>
                <button
                  type="button"
                  aria-label="Lịch sử sau"
                  onClick={() => {
                    if (histIdx <= 0) {
                      setHistIdx(-1);
                      setExpr('');
                      return;
                    }
                    const next = histIdx - 1;
                    setHistIdx(next);
                    setExpr(history[next]);
                  }}
                  className="absolute bottom-0.5 left-1/2 -translate-x-1/2 w-6 h-3 rounded-b-full bg-[#8f959c] hover:bg-[#a9afb6] cursor-pointer text-[7px] text-[#222] flex items-center justify-center"
                >
                  ▼
                </button>
                <button
                  type="button"
                  aria-label="Trái"
                  onClick={() => setOverlay('none')}
                  className="absolute left-0.5 top-1/2 -translate-y-1/2 w-3 h-5 rounded-l-full bg-[#8f959c] hover:bg-[#a9afb6] cursor-pointer text-[7px] text-[#222] flex items-center justify-center"
                >
                  ◀
                </button>
                <button
                  type="button"
                  aria-label="Phải"
                  onClick={() => handleSD()}
                  className="absolute right-0.5 top-1/2 -translate-y-1/2 w-3 h-5 rounded-r-full bg-[#8f959c] hover:bg-[#a9afb6] cursor-pointer text-[7px] text-[#222] flex items-center justify-center"
                >
                  ▶
                </button>
                <div className="w-3.5 h-3.5 rounded-full bg-[#383c41]" />
              </div>
            </div>

            <div className="col-span-2 flex flex-col items-center">
              <span className="text-[6.5px] font-extrabold text-white mb-0.5 whitespace-nowrap">
                MENU <span className="text-[#f0c659]">SETUP</span>
              </span>
              <button
                type="button"
                onClick={() => {
                  setOverlay(shiftActive ? 'setup' : overlay === 'menu' ? 'none' : 'menu');
                  clearMods();
                }}
                aria-label="MENU SETUP"
                className="w-7 h-7 rounded-full bg-gradient-to-b from-[#9ca2a8] to-[#797f85] border border-[#51565b] shadow-[0_2px_0_rgba(0,0,0,0.45)] cursor-pointer hover:brightness-110"
              />
            </div>

            <div className="col-span-2 flex flex-col items-center">
              <span className="text-[7px] font-extrabold text-white mb-0.5">ON</span>
              <button
                type="button"
                onClick={() => {
                  setPoweredOn(true);
                  setOverlay('none');
                  setMode('calc');
                  setExpr('');
                  setDisplayResult('0');
                  clearMods();
                }}
                aria-label="ON"
                className="w-7 h-7 rounded-full bg-gradient-to-b from-[#9ca2a8] to-[#797f85] border border-[#51565b] shadow-[0_2px_0_rgba(0,0,0,0.45)] cursor-pointer hover:brightness-110"
              />
            </div>
          </div>

          {/* Scientific Row 1: OPTN / CALC / ∫ / x */}
          <div className="grid grid-cols-6 gap-1 mb-0.5">
            <SciKey label="OPTN" tone="optn" onClick={() => setOverlay(overlay === 'menu' ? 'none' : 'menu')} />
            <SciKey
              label="CALC"
              shiftLbl="SOLVE"
              tone="optn"
              onClick={() => {
                if (shiftActive) {
                  setCalcTool('solve');
                  setOverlay('calculus');
                  clearMods();
                } else {
                  setOverlay(overlay === 'calculus' ? 'none' : 'calculus');
                }
              }}
            />
            <div className="col-span-2" />
            <SciKey
              label="∫□"
              shiftLbl="d/dx"
              onClick={() => {
                setCalcTool(shiftActive ? 'deriv' : 'integ');
                setOverlay(overlay === 'calculus' ? 'none' : 'calculus');
                clearMods();
              }}
            />
            <SciKey
              label="x"
              shiftLbl="Σ"
              alphaLbl="Π"
              onClick={() => {
                if (shiftActive) {
                  setCalcTool('sum');
                  setOverlay('calculus');
                  clearMods();
                } else if (alphaActive) {
                  setCalcTool('prod');
                  setOverlay('calculus');
                  clearMods();
                } else append('x');
              }}
            />
          </div>

          {/* Scientific Row 2 */}
          <div className="grid grid-cols-6 gap-1 mb-0.5">
            <SciKey label="□/□" shiftLbl="a b/c" onClick={() => append('/')} />
            <SciKey label="√□" shiftLbl="∛□" onClick={() => append(shiftActive ? '∛(' : '√(')} />
            <SciKey label="x²" shiftLbl="x³" alphaLbl="DEC" onClick={() => append(shiftActive ? '^3' : '^2')} />
            <SciKey label="x^□" shiftLbl="ⁿ√" alphaLbl="HEX" onClick={() => append(shiftActive ? 'nthroot(' : '^')} />
            <SciKey label="log" shiftLbl="10^x" alphaLbl="BIN" onClick={() => append(shiftActive ? '10^(' : 'log(')} />
            <SciKey label="ln" shiftLbl="e^x" alphaLbl="OCT" onClick={() => append(shiftActive ? 'e^(' : 'ln(')} />
          </div>

          {/* Scientific Row 3 */}
          <div className="grid grid-cols-6 gap-1 mb-0.5">
            <SciKey label="(−)" alphaLbl="A" onClick={() => append(alphaActive ? 'A' : '-')} />
            <SciKey label="° ′ ″" shiftLbl="FACT" alphaLbl="B" onClick={() => append(alphaActive ? 'B' : shiftActive ? '!' : '°')} />
            <SciKey label="x⁻¹" shiftLbl="x!" alphaLbl="C" onClick={() => append(alphaActive ? 'C' : shiftActive ? '!' : '^(-1)')} />
            <SciKey label="sin" shiftLbl="sin⁻¹" alphaLbl="D" onClick={() => append(alphaActive ? 'D' : shiftActive ? 'asin(' : 'sin(')} />
            <SciKey label="cos" shiftLbl="cos⁻¹" alphaLbl="E" onClick={() => append(alphaActive ? 'E' : shiftActive ? 'acos(' : 'cos(')} />
            <SciKey label="tan" shiftLbl="tan⁻¹" alphaLbl="F" onClick={() => append(alphaActive ? 'F' : shiftActive ? 'atan(' : 'tan(')} />
          </div>

          {/* Scientific Row 4 */}
          <div className="grid grid-cols-6 gap-1 mb-1.5">
            <SciKey label="STO" shiftLbl="RECALL" onClick={() => setOverlay(overlay === 'sto' ? 'none' : 'sto')} />
            <SciKey label="ENG" alphaLbl="i" onClick={() => append(alphaActive ? 'i' : '×10^')} />
            <SciKey label="(" shiftLbl="Abs" alphaLbl="x" onClick={() => append(alphaActive ? 'x' : shiftActive ? 'abs(' : '(')} />
            <SciKey label=")" shiftLbl="," alphaLbl="y" onClick={() => append(alphaActive ? 'y' : shiftActive ? ',' : ')')} />
            <SciKey label="S⇔D" alphaLbl="z" onClick={() => (alphaActive ? append('z') : handleSD())} />
            <SciKey label="M+" shiftLbl="M−" alphaLbl="M" onClick={() => (alphaActive ? append('M') : handleMemAdd())} />
          </div>

          {/* Numeric Keypad (5 columns matching fx-580VN X white keys + blue DEL/AC) */}
          <div className="grid grid-cols-5 gap-1">
            <NumKey label="7" shiftLbl="CONST" onClick={() => (shiftActive ? (setOverlay('const'), clearMods()) : append('7'))} />
            <NumKey label="8" shiftLbl="CONV" onClick={() => (shiftActive ? (setOverlay('conv'), clearMods()) : append('8'))} />
            <NumKey label="9" shiftLbl="RESET" onClick={() => (shiftActive ? (setOverlay('setup'), clearMods()) : append('9'))} />
            <SciKey label="DEL" shiftLbl="INS" tone="blue" onClick={handleDEL} />
            <SciKey label="AC" shiftLbl="OFF" tone="blue" onClick={handleAC} />

            <NumKey label="4" onClick={() => append('4')} />
            <NumKey label="5" onClick={() => append('5')} />
            <NumKey label="6" onClick={() => append('6')} />
            <NumKey label="×" shiftLbl="nPr" alphaLbl="GCD" onClick={() => append(alphaActive ? 'gcd(' : shiftActive ? 'nPr(' : '×')} />
            <NumKey label="÷" shiftLbl="nCr" alphaLbl="LCM" onClick={() => append(alphaActive ? 'lcm(' : shiftActive ? 'nCr(' : '÷')} />

            <NumKey label="1" onClick={() => append('1')} />
            <NumKey label="2" onClick={() => append('2')} />
            <NumKey label="3" onClick={() => append('3')} />
            <NumKey label="+" shiftLbl="Pol" alphaLbl="Int" onClick={() => append(alphaActive ? 'int(' : shiftActive ? 'Pol(' : '+')} />
            <NumKey label="−" shiftLbl="Rec" alphaLbl="Intg" onClick={() => append(alphaActive ? 'intg(' : shiftActive ? 'Rec(' : '−')} />

            <NumKey label="0" shiftLbl="Rnd" onClick={() => append(shiftActive ? 'rnd(' : '0')} />
            <NumKey label="•" shiftLbl="Ran#" onClick={() => append(shiftActive ? String(Number(Math.random().toFixed(3))) : '.')} />
            <NumKey label="×10ˣ" shiftLbl="π" alphaLbl="e" onClick={() => append(alphaActive ? 'e' : shiftActive ? 'π' : '×10^')} />
            <NumKey label="Ans" shiftLbl="%" alphaLbl="PreAns" onClick={() => append(alphaActive ? 'PreAns' : shiftActive ? '%' : 'Ans')} />
            <NumKey label="=" shiftLbl="≈" onClick={handleEvaluate} />
          </div>
        </div>
      </div>
    </div>
  );
};
