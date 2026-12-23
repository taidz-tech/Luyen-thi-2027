import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateCasioExpression,
  numericalDerivative,
  numericalIntegral,
  solveEquationNewton,
  solveLinearSystem2x2,
  solveQuadratic,
  solveCubic,
  solveQuadraticInequality,
  toFractionString,
  convertBase,
  stats1Var,
  normalCdf,
  binomialPdf,
  vectorCross3D,
  det3x3,
  summation,
} from './casioEngine.ts';

test('basic arithmetic, fraction S<=>D, factorial, nCr, nPr, GCD/LCM', () => {
  assert.equal(evaluateCasioExpression('2+3×4').value, 14);
  assert.equal(toFractionString(0.75), '3/4');
  assert.equal(evaluateCasioExpression('5!').value, 120);
  assert.equal(evaluateCasioExpression('nCr(5,2)').value, 10);
  assert.equal(evaluateCasioExpression('5P2').value, 20);
  assert.equal(evaluateCasioExpression('gcd(12,18)').value, 6);
  assert.equal(evaluateCasioExpression('lcm(4,6)').value, 12);
});

test('trig functions respect DEG, RAD, GRAD units', () => {
  assert.ok(Math.abs((evaluateCasioExpression('sin(30)', 'DEG').value ?? 0) - 0.5) < 1e-9);
  assert.ok(Math.abs((evaluateCasioExpression('sin(pi/6)', 'RAD').value ?? 0) - 0.5) < 1e-9);
  assert.ok(Math.abs((evaluateCasioExpression('cos(100)', 'GRAD').value ?? 1)) < 1e-9);
  assert.ok(Math.abs((evaluateCasioExpression('asin(0.5)', 'DEG').value ?? 0) - 30) < 1e-9);
});

test('logarithms, roots, constants and variables', () => {
  assert.ok(Math.abs((evaluateCasioExpression('log(2,8)').value ?? 0) - 3) < 1e-9);
  assert.equal(evaluateCasioExpression('log(100)').value, 2);
  assert.ok(Math.abs((evaluateCasioExpression('ln(e^3)').value ?? 0) - 3) < 1e-9);
  assert.equal(evaluateCasioExpression('√(16)+∛(27)').value, 7);
  assert.equal(evaluateCasioExpression('2A+B', 'DEG', { A: 3, B: 4 }).value, 10);
});

test('numerical derivative, integral, summation, and Newton solve', () => {
  const deriv = numericalDerivative('x^2 + 3*x', 2, 'RAD');
  assert.ok(deriv.ok && Math.abs((deriv.value ?? 0) - 7) < 1e-4);

  const integral = numericalIntegral('x^2', 0, 3, 'RAD');
  assert.ok(integral.ok && Math.abs((integral.value ?? 0) - 9) < 1e-4);

  const sum = summation('x', 1, 10, 'RAD');
  assert.ok(sum.ok && sum.value === 55);

  const solved = solveEquationNewton('x^2 - 4', 3, 'RAD');
  assert.ok(solved.ok && Math.abs((solved.value ?? 0) - 2) < 1e-6);
});

test('equation solvers, inequalities, base-N, stats, vector, matrix, distributions', () => {
  const sys = solveLinearSystem2x2(1, 1, 5, 1, -1, 1);
  assert.equal(sys.status, 'unique');
  assert.equal(sys.x, 3);
  assert.equal(sys.y, 2);

  const quad = solveQuadratic(1, -3, 2);
  assert.equal(quad.length, 2);
  assert.ok(quad[0].includes('2') && quad[1].includes('1'));

  const cubic = solveCubic(1, -6, 11, -6);
  assert.equal(cubic.length, 3);
  assert.ok(cubic[0].includes('3'));

  assert.equal(solveQuadraticInequality(1, -3, 2, '<'), '1 < x < 2');
  assert.equal(convertBase('255', 10)?.hex, 'FF');
  assert.equal(convertBase('1010', 2)?.dec, '10');

  const st = stats1Var([2, 4, 4, 4, 5, 5, 7, 9]);
  assert.ok(st && st.mean === 5 && Math.abs(st.sigma - 2) < 1e-9);

  assert.ok(Math.abs(normalCdf(0, 0, 1) - 0.5) < 1e-6);
  assert.ok(Math.abs(binomialPdf(2, 4, 0.5) - 0.375) < 1e-9);
  assert.deepEqual(vectorCross3D([1, 0, 0], [0, 1, 0]), [0, 0, 1]);
  assert.equal(
    det3x3([
      [1, 0, 0],
      [0, 2, 0],
      [0, 0, 3],
    ]),
    6
  );
});
