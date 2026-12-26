import React, { useState } from 'react';
import { ArrowLeft, ArrowRight, Delete, Diff, Trash2 } from 'lucide-react';
import { getCommandMathSymbol } from '../math_engine/commandSymbols';

export type KeyboardTab = 'Numbers & Ops' | 'Variables' | 'Functions' | 'Calculus' | 'Advanced';

interface KeyDef {
  id: string;
  label: string;
  ariaLabel?: string;
  tooltip?: string;
  plain?: string;
  template?: string;
  cmdInsert?: string;
  cmdCursorBack?: number;
  commandName?: string;
  matrixOp?: string;
  cat?: 'num' | 'var' | 'op' | 'fn' | 'trig' | 'calc';
  span?: number;
  matrixDims?: [number, number];
}

interface MathKeyboardProps {
  isComputing: boolean;
  onInsertText: (text: string) => void;
  onInsertTemplate: (tpl: string, rows?: number, cols?: number) => void;
  onInsertCommand?: (template: string, cursorOffsetFromEnd?: number, commandName?: string) => void;
  onRunMatrixOp?: (op: string) => void;
  onStepOut: () => void;
  onMoveCursor: (delta: number) => void;
  onBackspace: () => void;
  onClear: () => void;
  onCompute: () => void;
  onOpenUnits: () => void;
}

const TAB_NAMES: KeyboardTab[] = ['Numbers & Ops', 'Variables', 'Functions', 'Calculus', 'Advanced'];

const TAB_TOOLTIPS: Record<KeyboardTab, string> = {
  'Numbers & Ops': 'Numbers, Operators & Templates',
  Variables: 'Variables, Greek Symbols, Matrices & Vectors',
  Functions: 'Trigonometric, Hyperbolic, Log & Root Functions',
  Calculus: 'Derivatives, Integrals, Limits, Series & Plots',
  Advanced: 'ODE, Numerical Solvers, Vector Calculus & Stats',
};

// Strictly zero duplicate keys across tabs.
// Numbers 7-8-9 / 4-5-6 / 1-2-3 / 0 strictly follow standard left-to-right calculator layout!
const NUMBERS_OPS_GRID: KeyDef[] = [
  // Row 1 (12 cols): 7 8 9 | + - × ÷ | ( ) | □/□ √□ ^
  { id: 'n7', label: '7', tooltip: 'Digit 7', plain: '7', cat: 'num' },
  { id: 'n8', label: '8', tooltip: 'Digit 8', plain: '8', cat: 'num' },
  { id: 'n9', label: '9', tooltip: 'Digit 9', plain: '9', cat: 'num' },
  { id: 'add', label: '+', tooltip: 'Addition (+)', plain: '+', cat: 'op' },
  { id: 'sub', label: '−', tooltip: 'Subtraction (−)', plain: '−', cat: 'op' },
  { id: 'mul', label: '×', tooltip: 'Multiplication (×)', plain: '×', cat: 'op' },
  { id: 'div', label: '÷', tooltip: 'Division (÷)', plain: '÷', cat: 'op' },
  { id: 'lp', label: '(', tooltip: 'Left Parenthesis', plain: '(', cat: 'fn' },
  { id: 'rp', label: ')', tooltip: 'Right Parenthesis', plain: ')', cat: 'fn' },
  { id: 'frac', label: '□/□', ariaLabel: 'Fraction', tooltip: 'Fraction (numerator / denominator)', template: 'frac', cat: 'fn' },
  { id: 'sqrt', label: '√□', ariaLabel: 'Square root', tooltip: 'Square Root (√)', template: 'sqrt', cat: 'fn' },
  { id: 'pow', label: '□ⁿ', ariaLabel: 'Exponent', tooltip: 'Power / Exponent (xⁿ)', template: 'pow', cat: 'fn' },

  // Row 2: 4 5 6 | = < > ≤ ≥ | |□| □² □ₙ !
  { id: 'n4', label: '4', tooltip: 'Digit 4', plain: '4', cat: 'num' },
  { id: 'n5', label: '5', tooltip: 'Digit 5', plain: '5', cat: 'num' },
  { id: 'n6', label: '6', tooltip: 'Digit 6', plain: '6', cat: 'num' },
  { id: 'eq', label: '=', tooltip: 'Equals (=)', plain: '=', cat: 'op' },
  { id: 'lt', label: '<', tooltip: 'Less Than (<)', plain: '<', cat: 'op' },
  { id: 'gt', label: '>', tooltip: 'Greater Than (>)', plain: '>', cat: 'op' },
  { id: 'le', label: '≤', tooltip: 'Less Than or Equal (≤)', plain: '≤', cat: 'op' },
  { id: 'ge', label: '≥', tooltip: 'Greater Than or Equal (≥)', plain: '≥', cat: 'op' },
  { id: 'abs', label: '|□|', ariaLabel: 'Absolute value', tooltip: 'Absolute Value (|x|)', template: 'abs', cat: 'fn' },
  { id: 'pow2', label: '□²', ariaLabel: 'Square', tooltip: 'Square (x²)', template: 'pow2', cat: 'fn' },
  { id: 'sub_idx', label: '□ₙ', ariaLabel: 'Subscript', tooltip: 'Subscript Index (xₙ)', template: 'sub', cat: 'fn' },
  { id: 'fact', label: '!', ariaLabel: 'Factorial', tooltip: 'Factorial (n!)', plain: '!', cat: 'op' },

  // Row 3: 1 2 3 | ≠ % x y z i π e
  { id: 'n1', label: '1', tooltip: 'Digit 1', plain: '1', cat: 'num' },
  { id: 'n2', label: '2', tooltip: 'Digit 2', plain: '2', cat: 'num' },
  { id: 'n3', label: '3', tooltip: 'Digit 3', plain: '3', cat: 'num' },
  { id: 'ne', label: '≠', tooltip: 'Not Equal (≠)', plain: '≠', cat: 'op' },
  { id: 'pct', label: '%', tooltip: 'Percent / Modulo (%)', plain: '%', cat: 'op' },
  { id: 'vx', label: 'x', tooltip: 'Variable x', plain: 'x', cat: 'var' },
  { id: 'vy', label: 'y', tooltip: 'Variable y', plain: 'y', cat: 'var' },
  { id: 'vz', label: 'z', tooltip: 'Variable z', plain: 'z', cat: 'var' },
  { id: 'vi', label: 'i', tooltip: 'Imaginary Unit (i = √−1)', plain: 'i', cat: 'var' },
  { id: 'vpi', label: 'π', tooltip: 'Pi (π ≈ 3.14159265)', plain: 'π', cat: 'var' },
  { id: 've', label: 'e', tooltip: 'Euler Number (e ≈ 2.7182818)', plain: 'e', cat: 'var' },
  { id: 'semi', label: ';', ariaLabel: 'System equation separator', tooltip: 'System Equation Separator (;)', plain: '; ', cat: 'op' },

  // Row 4: 0 . , [ ] ⟨ ⟩ ∞ Step Out
  { id: 'n0', label: '0', tooltip: 'Digit 0', plain: '0', cat: 'num' },
  { id: 'dot', label: '.', tooltip: 'Decimal Point', plain: '.', cat: 'num' },
  { id: 'comma', label: ',', tooltip: 'Argument Separator Comma', plain: ', ', cat: 'op' },
  { id: 'lbr', label: '[', tooltip: 'Left Bracket', plain: '[', cat: 'op' },
  { id: 'rbr', label: ']', tooltip: 'Right Bracket', plain: ']', cat: 'op' },
  { id: 'lang', label: '⟨', ariaLabel: 'Vector open', tooltip: 'Vector Opening Bracket ⟨', plain: '⟨', cat: 'op' },
  { id: 'rang', label: '⟩', ariaLabel: 'Vector close', tooltip: 'Vector Closing Bracket ⟩', plain: '⟩', cat: 'op' },
  { id: 'inf', label: '∞', tooltip: 'Infinity (∞)', plain: '∞', cat: 'var' },
  { id: 'colon', label: 'Step Out ⇥', ariaLabel: 'Step out of slot', tooltip: 'Move cursor out of current template slot (Tab)', template: '__step_out__', cat: 'op', span: 4 },
];

const VARIABLES_GRID: KeyDef[] = [
  ...'abcdfghjkmnpqrstuvw'.split('').map((ch) => ({
    id: `var_${ch}`,
    label: ch,
    tooltip: `Variable ${ch}`,
    plain: ch,
    cat: 'var' as const,
  })),
  { id: 'theta', label: 'θ', tooltip: 'Theta (θ)', plain: 'θ', cat: 'trig' },
  { id: 'alpha', label: 'α', tooltip: 'Alpha (α)', plain: 'α', cat: 'var' },
  { id: 'beta', label: 'β', tooltip: 'Beta (β)', plain: 'β', cat: 'var' },
  { id: 'gamma', label: 'γ', tooltip: 'Gamma (γ)', plain: 'γ', cat: 'var' },
  { id: 'delta', label: 'Δ', tooltip: 'Delta (Δ — change/difference)', plain: 'Δ', cat: 'var' },
  { id: 'mat2', label: '2×2 Matrix', tooltip: 'Insert 2×2 Matrix Template', template: 'mat2', cat: 'fn', span: 3 },
  { id: 'mat3', label: '3×3 Matrix', tooltip: 'Insert 3×3 Matrix Template', template: 'mat3', cat: 'fn', span: 3 },
  { id: 'mat23', label: '2×3 Matrix', tooltip: 'Insert 2×3 Matrix Template', template: 'mat_custom', matrixDims: [2, 3], cat: 'fn', span: 3 },
  { id: 'mat32', label: '3×2 Matrix', tooltip: 'Insert 3×2 Matrix Template', template: 'mat_custom', matrixDims: [3, 2], cat: 'fn', span: 3 },
  { id: 'vec_tpl', label: '⟨□, □⟩', ariaLabel: '2D Vector', tooltip: 'Insert 2D Vector Template', template: 'vec2', cat: 'fn', span: 3 },
  { id: 'vec3_tpl', label: '⟨□, □, □⟩', ariaLabel: '3D Vector', tooltip: 'Insert 3D Vector Template', template: 'vec3', cat: 'fn', span: 3 },
  { id: 'dot_tpl', label: 'u · v', ariaLabel: 'Dot product symbol', tooltip: 'Dot Product Operator (·)', plain: ' · ', cat: 'op', span: 3 },
  { id: 'cross_tpl', label: 'cross', ariaLabel: 'Cross product', tooltip: 'Cross Product (u × v)', template: 'cross', cat: 'fn', span: 3 },
];

const FUNCTIONS_GRID: KeyDef[] = [
  { id: 'sin', label: 'sin', tooltip: 'Sine — sin(x)', template: 'sin', cat: 'trig', span: 2 },
  { id: 'cos', label: 'cos', tooltip: 'Cosine — cos(x)', template: 'cos', cat: 'trig', span: 2 },
  { id: 'tan', label: 'tan', tooltip: 'Tangent — tan(x)', template: 'tan', cat: 'trig', span: 2 },
  { id: 'cot', label: 'cot', tooltip: 'Cotangent — cot(x)', template: 'cot', cat: 'trig', span: 2 },
  { id: 'sec', label: 'sec', tooltip: 'Secant — sec(x)', template: 'sec', cat: 'trig', span: 2 },
  { id: 'csc', label: 'csc', tooltip: 'Cosecant — csc(x)', template: 'csc', cat: 'trig', span: 2 },

  { id: 'asin', label: 'arcsin', tooltip: 'Inverse Sine — arcsin(x)', template: 'arcsin', cat: 'trig', span: 2 },
  { id: 'acos', label: 'arccos', tooltip: 'Inverse Cosine — arccos(x)', template: 'arccos', cat: 'trig', span: 2 },
  { id: 'atan', label: 'arctan', tooltip: 'Inverse Tangent — arctan(x)', template: 'arctan', cat: 'trig', span: 2 },
  { id: 'sinh', label: 'sinh', tooltip: 'Hyperbolic Sine — sinh(x)', template: 'sinh', cat: 'trig', span: 2 },
  { id: 'cosh', label: 'cosh', tooltip: 'Hyperbolic Cosine — cosh(x)', template: 'cosh', cat: 'trig', span: 2 },
  { id: 'tanh', label: 'tanh', tooltip: 'Hyperbolic Tangent — tanh(x)', template: 'tanh', cat: 'trig', span: 2 },

  { id: 'ln', label: 'ln', tooltip: 'Natural Logarithm — ln(x)', template: 'ln', cat: 'fn', span: 2 },
  { id: 'log', label: 'log', tooltip: 'Base-10 Logarithm — log₁₀(x)', template: 'log', cat: 'fn', span: 2 },
  { id: 'logbase', label: 'logₐ', tooltip: 'Custom Base Logarithm — logₐ(x)', template: 'logbase', cat: 'fn', span: 2 },
  { id: 'expx', label: 'eˣ', tooltip: 'Exponential Function — eˣ', template: 'expx', cat: 'fn', span: 2 },
  { id: 'exp10', label: '10ˣ', tooltip: 'Power of 10 — 10ˣ', template: 'exp10', cat: 'fn', span: 2 },
  { id: 'nthroot', label: 'ⁿ√□', tooltip: 'Nth Root — ⁿ√x', template: 'nthroot', cat: 'fn', span: 2 },

  { id: 'funcf', label: 'f(□)', tooltip: 'Function Call — f(x)', template: 'func_f', cat: 'fn', span: 2 },
  { id: 'floor', label: 'floor', tooltip: 'Floor (round down)', template: 'floor', cat: 'fn', span: 2 },
  { id: 'ceil', label: 'ceil', tooltip: 'Ceiling (round up)', template: 'ceil', cat: 'fn', span: 2 },
  { id: 'binom', label: 'nCr', tooltip: 'Binomial Coefficient (n choose r)', template: 'binom', cat: 'fn', span: 2 },
  { id: 'mean', label: 'mean', tooltip: 'Arithmetic Mean', template: 'mean', cat: 'fn', span: 2 },
  { id: 'std', label: 'std', tooltip: 'Standard Deviation', template: 'std', cat: 'fn', span: 2 },
];

const cmdSym = (cmd: string, fallback: string): string => getCommandMathSymbol(cmd) || fallback;

const CALCULUS_GRID: KeyDef[] = [
  // Row 1 (12 cols): Derivative, Nth Derivative, Partial, Indefinite, Definite, Double Integral
  { id: 'deriv', label: cmdSym('diff', 'd/dx'), ariaLabel: 'Derivative', tooltip: 'Ordinary Derivative (d/dx)', template: 'deriv', cat: 'calc', span: 2 },
  { id: 'nthderiv', label: cmdSym('nthderiv', 'dⁿ/dxⁿ'), ariaLabel: 'Nth derivative', tooltip: 'Higher-Order Derivative (dⁿ/dxⁿ)', template: 'nthderiv', cat: 'calc', span: 2 },
  { id: 'pderiv', label: cmdSym('partial', '∂/∂x'), ariaLabel: 'Partial derivative', tooltip: 'Partial Derivative (∂/∂x)', template: 'partial_deriv', cat: 'calc', span: 2 },
  { id: 'int', label: cmdSym('integrate', '∫'), ariaLabel: 'Indefinite integral', tooltip: 'Indefinite Integral (∫ f(x) dx)', template: 'integral', cat: 'calc', span: 2 },
  { id: 'dint', label: cmdSym('defint', '∫ₐᵇ'), ariaLabel: 'Definite integral', tooltip: 'Definite Integral (∫ₐᵇ f(x) dx)', template: 'def_integral', cat: 'calc', span: 2 },
  { id: 'dblint_k', label: cmdSym('dblint', '∬'), ariaLabel: 'Double integral', tooltip: 'Double Integral (∬ f dx dy)', template: 'dblint', cat: 'calc', span: 2 },

  // Row 2 (12 cols): Triple, Contour/Line, Limit, Left Limit, Right Limit, Gradient
  { id: 'tplint_k', label: cmdSym('tplint', '∭'), ariaLabel: 'Triple integral', tooltip: 'Triple Integral (∭ f dx dy dz)', template: 'tplint', cat: 'calc', span: 2 },
  { id: 'lineint_k', label: cmdSym('lineint', '∮'), ariaLabel: 'Line integral', tooltip: 'Contour / Line Integral (∮ f ds)', template: 'lineint', cat: 'calc', span: 2 },
  { id: 'lim', label: cmdSym('Limit', 'lim'), ariaLabel: 'Limit', tooltip: 'Two-Sided Limit (lim x→a)', template: 'limit', cat: 'calc', span: 2 },
  { id: 'lim_l', label: cmdSym('Limit-', 'lim⁻'), ariaLabel: 'Left-hand limit', tooltip: 'Left-Hand Limit (lim x→a⁻)', template: 'limit_left', cat: 'calc', span: 2 },
  { id: 'lim_r', label: cmdSym('Limit+', 'lim⁺'), ariaLabel: 'Right-hand limit', tooltip: 'Right-Hand Limit (lim x→a⁺)', template: 'limit_right', cat: 'calc', span: 2 },
  { id: 'nabla_k', label: cmdSym('grad', '∇f'), ariaLabel: 'Gradient', tooltip: 'Gradient (∇f)', template: 'grad', cat: 'fn', span: 2 },

  // Row 3 (12 cols): Laplacian, Finite Sum, Infinite Sum, Finite Product, Infinite Product, Surface Integral
  { id: 'lap_k', label: cmdSym('laplacian', '∇²f'), ariaLabel: 'Laplacian', tooltip: 'Laplacian (∇²f)', template: 'laplacian', cat: 'fn', span: 2 },
  { id: 'sum', label: cmdSym('SumFinite', '∑'), ariaLabel: 'Finite summation', tooltip: 'Finite Summation ∑', template: 'sum', cat: 'calc', span: 2 },
  { id: 'sum_inf', label: cmdSym('Sum', '∑∞'), ariaLabel: 'Infinite summation', tooltip: 'Infinite Summation (∑ from n=1 to ∞, auto convergence tests)', template: 'sum_inf', cat: 'calc', span: 2 },
  { id: 'prod', label: cmdSym('product', '∏'), ariaLabel: 'Finite product', tooltip: 'Finite Product ∏', template: 'product', cat: 'calc', span: 2 },
  { id: 'prod_inf', label: cmdSym('Product', '∏∞'), ariaLabel: 'Infinite product', tooltip: 'Infinite Product (∏ from n=1 to ∞)', template: 'prod_inf', cat: 'calc', span: 2 },
  { id: 'surfint_k', label: cmdSym('surfint', '∬ₛ'), ariaLabel: 'Surface integral', tooltip: 'Surface Integral (∬ₛ f dS)', template: 'surfint', cat: 'calc', span: 2 },

  // Row 4 (12 cols): Implemented Row-4 Calculus commands only (Improper Integral, standalone 2nd Partial, Convergence Test & Series Analysis remain outside until engine support exists)
  { id: 'taylor_k', label: cmdSym('taylor', 'Tₙ(x)'), ariaLabel: 'Taylor series', tooltip: 'Taylor Series — taylor(f, x, a, n)', cmdInsert: 'taylor(, x, 0, 5)', cmdCursorBack: 10, commandName: 'taylor', cat: 'calc', span: 6 },
  { id: 'arclen_k', label: cmdSym('arclength', 'L=∫ds'), ariaLabel: 'Arc length', tooltip: 'Arc Length — arclength(f(x), a, b)', cmdInsert: 'arclength(, 0, 1)', cmdCursorBack: 7, commandName: 'arclength', cat: 'calc', span: 6 },
];

const ADVANCED_GRID: KeyDef[] = [
  // Row 1 (12 cols): ODE, BVP, Newton, Bisection, Function Analysis, Optimization
  { id: 'adv_ode', label: cmdSym('ode', "y′=f(x,y)"), ariaLabel: 'ODE solver', tooltip: 'ODE Solver (RK4) — ode(f, x₀, y₀, x₁, h)', cmdInsert: 'ode(, 0, 1, 1, 0.1)', cmdCursorBack: 14, commandName: 'ode', cat: 'calc', span: 2 },
  { id: 'adv_bvp', label: 'BVP', ariaLabel: 'BVP solver', tooltip: 'Boundary Value Problem — bvp(f, a, yₐ, b, yᵦ)', cmdInsert: 'bvp(, 0, 0, pi/2, 1)', cmdCursorBack: 15, commandName: 'bvp', cat: 'calc', span: 2 },
  { id: 'adv_newton', label: cmdSym('newton', 'xₙ₊₁'), ariaLabel: 'Newton method', tooltip: 'Newton-Raphson Method — newton(f, x₀)', cmdInsert: 'newton(, 1)', cmdCursorBack: 4, commandName: 'newton', cat: 'calc', span: 2 },
  { id: 'adv_bisect', label: cmdSym('bisection', '[a,b]'), ariaLabel: 'Bisection method', tooltip: 'Bisection Method — bisection(f, a, b)', cmdInsert: 'bisection(, 0, 2)', cmdCursorBack: 7, commandName: 'bisection', cat: 'calc', span: 2 },
  { id: 'adv_analyze', label: cmdSym('analyze', 'f, f′, f″'), ariaLabel: 'Function analysis', tooltip: 'Complete Function Analysis — analyze(f)', cmdInsert: 'analyze()', cmdCursorBack: 1, commandName: 'analyze', cat: 'calc', span: 2 },
  { id: 'adv_opt', label: cmdSym('minimize', 'min f'), ariaLabel: 'Optimization', tooltip: 'Optimization (Minimize) — minimize(f, a, b) · maximize in /cmd', cmdInsert: 'minimize(, -10, 10)', cmdCursorBack: 10, commandName: 'minimize', cat: 'calc', span: 2 },

  // Row 2 (12 cols): Vector Calculus (Divergence, Curl, Jacobian, Hessian, Gradient, Laplacian)
  { id: 'adv_div', label: cmdSym('divergence', '∇·F'), ariaLabel: 'Divergence', tooltip: 'Divergence (∇·F)', template: 'div', cat: 'fn', span: 2 },
  { id: 'adv_curl', label: cmdSym('curl', '∇×F'), ariaLabel: 'Curl', tooltip: 'Curl (∇×F)', template: 'curl', cat: 'fn', span: 2 },
  { id: 'adv_jac', label: cmdSym('jacobian', 'J(f)'), ariaLabel: 'Jacobian matrix', tooltip: 'Jacobian Matrix — jacobian([f₁, f₂], [x, y])', cmdInsert: 'jacobian([, ], [x, y])', cmdCursorBack: 11, commandName: 'jacobian', cat: 'fn', span: 2 },
  { id: 'adv_hess', label: cmdSym('hessian', 'H(f)'), ariaLabel: 'Hessian matrix', tooltip: 'Hessian Matrix — hessian(f, [x, y])', cmdInsert: 'hessian(, [x, y])', cmdCursorBack: 8, commandName: 'hessian', cat: 'fn', span: 2 },
  { id: 'adv_grad', label: cmdSym('grad', '∇f'), ariaLabel: 'Gradient', tooltip: 'Gradient (∇f)', template: 'grad', cat: 'fn', span: 2 },
  { id: 'adv_lap', label: cmdSym('laplacian', '∇²f'), ariaLabel: 'Laplacian', tooltip: 'Laplacian (∇²f)', template: 'laplacian', cat: 'fn', span: 2 },

  // Row 3 (12 cols): Linear Algebra Decompositions, Conditioning & Linear System Solver
  { id: 'adv_qr', label: cmdSym('qr', 'QR'), ariaLabel: 'QR decomposition', tooltip: 'QR Decomposition (A = QR) — runs on matrix or inserts 2×2 matrix', matrixOp: 'qr', cat: 'op', span: 2 },
  { id: 'adv_chol', label: cmdSym('cholesky', 'LLᵀ'), ariaLabel: 'Cholesky decomposition', tooltip: 'Cholesky Decomposition (A = LLᵀ) — runs on SPD matrix or inserts 2×2 matrix', matrixOp: 'cholesky', cat: 'op', span: 2 },
  { id: 'adv_svd', label: cmdSym('svd', 'UΣVᵀ'), ariaLabel: 'SVD', tooltip: 'Singular Value Decomposition (A = UΣVᵀ) — runs on matrix or inserts 2×2 matrix', matrixOp: 'svd', cat: 'op', span: 2 },
  { id: 'adv_eig', label: cmdSym('eigenvals', 'λ'), ariaLabel: 'Eigenvalues', tooltip: 'Eigenvalues (det(A−λI)=0) — runs on matrix or inserts 2×2 matrix', matrixOp: 'eigenvalues', cat: 'op', span: 2 },
  { id: 'adv_cond', label: 'κ(A)', ariaLabel: 'Condition number', tooltip: 'Condition Number κ₂(A) — runs on matrix or inserts 2×2 matrix', matrixOp: 'cond', cat: 'op', span: 2 },
  { id: 'adv_linsolve', label: cmdSym('linsolve', 'Ax=b'), ariaLabel: 'Linear system solver', tooltip: 'Linear System Solver — linsolve(A, b)', cmdInsert: 'linsolve([[, ], [, ]], [, ])', cmdCursorBack: 16, commandName: 'linsolve', cat: 'op', span: 2 },

  // Row 4 (12 cols): Statistics & Probability (Normal CDF, Chi-Square, T-Test, ANOVA, Regression, CI)
  { id: 'adv_normcdf', label: cmdSym('normalcdf', 'Φ(z)'), ariaLabel: 'Normal CDF', tooltip: 'Normal CDF Φ(z) — normalcdf(x, μ, σ)', cmdInsert: 'normalcdf(, 0, 1)', cmdCursorBack: 7, commandName: 'normalcdf', cat: 'trig', span: 2 },
  { id: 'adv_chisq', label: cmdSym('chisqtest', 'χ²'), ariaLabel: 'Chi-square test', tooltip: 'Chi-Square Test — chisqtest([obs], [exp])', cmdInsert: 'chisqtest([, ], [, ])', cmdCursorBack: 11, commandName: 'chisqtest', cat: 'trig', span: 2 },
  { id: 'adv_ttest', label: cmdSym('ttest', 't-test'), ariaLabel: 'T-test', tooltip: 'One-Sample t-Test — ttest([data], μ₀)', cmdInsert: 'ttest([, ], 0)', cmdCursorBack: 7, commandName: 'ttest', cat: 'trig', span: 2 },
  { id: 'adv_anova', label: cmdSym('anova', 'F-test'), ariaLabel: 'ANOVA', tooltip: 'One-Way ANOVA — anova([g₁], [g₂], ...)', cmdInsert: 'anova([, ], [, ])', cmdCursorBack: 9, commandName: 'anova', cat: 'trig', span: 2 },
  { id: 'adv_reg', label: cmdSym('polyreg', 'ŷ=∑aᵢxⁱ'), ariaLabel: 'Regression', tooltip: 'Regression — polyreg([x], [y], deg) (deg=1 linear)', cmdInsert: 'polyreg([, ], [, ], 1)', cmdCursorBack: 14, commandName: 'polyreg', cat: 'trig', span: 2 },
  { id: 'adv_ci', label: cmdSym('ci', 'CI'), ariaLabel: 'Confidence interval', tooltip: 'Confidence Interval — ci([data], level)', cmdInsert: 'ci([, ], 0.95)', cmdCursorBack: 10, commandName: 'ci', cat: 'trig', span: 2 },
];

function getKeyFontClass(label: string): string {
  const len = label.length;
  if (len === 1) return 'text-[16px] leading-none';
  if (len <= 3) return 'text-[14px] leading-none';
  if (len <= 6) return 'text-[12.5px] leading-none';
  if (len <= 10) return 'text-[11.5px] leading-none';
  return 'text-[10.5px] leading-none';
}

const CAT_STYLES: Record<NonNullable<KeyDef['cat']>, string> = {
  num: 'bg-[#1B1C20] border-[#303238] text-[#E8E9EC] hover:bg-[#2C2F36] hover:border-[#3F424A]',
  var: 'bg-[#1685F8]/[0.09] border-[#1685F8]/28 text-[#8EC5FF] hover:bg-[#1685F8]/18 hover:border-[#1685F8]/48',
  op: 'bg-[#22C55E]/[0.08] border-[#22C55E]/28 text-[#86EFAC] hover:bg-[#22C55E]/16 hover:border-[#22C55E]/44',
  fn: 'bg-[#25272C] border-[#3F424A] text-[#E8E9EC] hover:bg-[#2C2F36] hover:border-[#525660]',
  trig: 'bg-[#F59E0B]/[0.08] border-[#F59E0B]/28 text-[#FCD34D] hover:bg-[#F59E0B]/16 hover:border-[#F59E0B]/44',
  calc: 'bg-[#EF4444]/[0.08] border-[#EF4444]/28 text-[#FCA5A5] hover:bg-[#EF4444]/16 hover:border-[#EF4444]/44',
};

export const MathKeyboard: React.FC<MathKeyboardProps> = ({
  isComputing,
  onInsertText,
  onInsertTemplate,
  onInsertCommand,
  onRunMatrixOp,
  onStepOut,
  onMoveCursor,
  onBackspace,
  onClear,
  onCompute,
  onOpenUnits,
}) => {
  const [activeTab, setActiveTab] = useState<KeyboardTab>('Numbers & Ops');

  const keys =
    activeTab === 'Numbers & Ops'
      ? NUMBERS_OPS_GRID
      : activeTab === 'Variables'
      ? VARIABLES_GRID
      : activeTab === 'Functions'
      ? FUNCTIONS_GRID
      : activeTab === 'Calculus'
      ? CALCULUS_GRID
      : ADVANCED_GRID;

  const handleKeyPress = (k: KeyDef) => {
    if (k.matrixOp) {
      onRunMatrixOp?.(k.matrixOp);
      return;
    }
    if (k.cmdInsert) {
      if (onInsertCommand) {
        onInsertCommand(k.cmdInsert, k.cmdCursorBack ?? 1, k.commandName);
      } else {
        onInsertText(k.cmdInsert);
      }
      return;
    }
    if (k.template === '__step_out__') {
      onStepOut();
      return;
    }
    if (k.template) {
      if (k.matrixDims) {
        onInsertTemplate(k.template, k.matrixDims[0], k.matrixDims[1]);
      } else {
        onInsertTemplate(k.template);
      }
      return;
    }
    if (k.plain !== undefined) {
      onInsertText(k.plain);
    }
  };

  return (
    <div className="flex flex-col gap-2.5" data-testid="math-keyboard">
      {/* Category row with Separator (ONLY |), Clear (icon only), and CAD-primary COMPUTE */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          role="tablist"
          aria-label="Keyboard categories"
          className="flex items-center gap-1 bg-[#1B1C20] p-1 rounded-[8px] border border-[#303238] flex-1 min-w-[260px] overflow-x-auto"
        >
          {TAB_NAMES.map((tab) => {
            const active = activeTab === tab;
            const isNumbersTab = tab === 'Numbers & Ops';
            return (
              <button
                key={tab}
                type="button"
                role="tab"
                aria-selected={active}
                aria-label={tab}
                data-tooltip={TAB_TOOLTIPS[tab]}
                onClick={() => setActiveTab(tab)}
                className={`${
                  isNumbersTab ? 'px-2.5 shrink-0' : 'flex-1 px-2 min-w-0'
                } py-1.5 rounded-[6px] text-[11px] sm:text-xs font-semibold whitespace-nowrap inline-flex items-center justify-center transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#25272C] text-[#1685F8] border border-[#3F424A]'
                    : 'text-[#92959D] hover:text-[#E8E9EC] hover:bg-[#2C2F36]/60 border border-transparent'
                }`}
              >
                {isNumbersTab ? <Diff className="w-4 h-4" aria-hidden="true" /> : tab}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {/* Dedicated UNITS picker trigger */}
          <button
            type="button"
            id="unitsPickerBtn"
            data-testid="units-button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={onOpenUnits}
            aria-label="Open Physical Units"
            data-tooltip="Insert Physical Unit (Length, Mass, Force, Temp...)"
            className="h-9 px-3 inline-flex items-center justify-center rounded-[6px] text-xs font-bold tracking-wider uppercase border border-[#1685F8]/42 bg-[#1685F8]/14 text-[#E8E9EC] hover:bg-[#1685F8]/24 active:scale-[0.98] transition-colors whitespace-nowrap shrink-0"
          >
            <span>UNITS</span>
          </button>

          {/* Separator button: ONLY | symbol */}
          <button
            type="button"
            id="separatorInsertBtn"
            onClick={() => onInsertText(' | ')}
            aria-label="Insert separator"
            data-tooltip="Insert separator |"
            className="w-9 h-9 inline-flex items-center justify-center cad-btn-secondary font-math-mono text-base font-semibold"
          >
            |
          </button>

          {/* Clear button: icon only */}
          <button
            type="button"
            id="clearEditorBtn"
            onClick={onClear}
            aria-label="Clear expression"
            data-tooltip="Clear expression"
            className="w-9 h-9 inline-flex items-center justify-center cad-btn-secondary hover:bg-[#EF4444]/15 hover:border-[#EF4444]/40 hover:text-[#EF4444]"
          >
            <Trash2 className="w-4 h-4" />
          </button>

          {/* COMPUTE button: crisp primary CAD gradient */}
          <button
            type="button"
            id="computePrimaryBtn"
            data-testid="compute-button"
            disabled={isComputing}
            onClick={onCompute}
            data-tooltip="Evaluate expression (Enter)"
            className="h-9 px-5 inline-flex items-center justify-center gap-2 cad-btn-primary text-xs font-bold tracking-wider uppercase disabled:opacity-65 disabled:cursor-wait whitespace-nowrap shrink-0"
          >
            <span>COMPUTE</span>
          </button>
        </div>
      </div>

      {/* Stable-height grid so switching tabs never resizes the workspace (§12.3) */}
      <div className="min-h-[196px] flex flex-col justify-between gap-2">
        <div className="grid grid-cols-12 gap-1.5">
          {keys.map((k, idx) => (
            <button
              key={k.id}
              type="button"
              aria-label={k.ariaLabel || k.label}
              data-tooltip={k.tooltip || k.ariaLabel || k.label}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => handleKeyPress(k)}
              style={k.span ? { gridColumn: `span ${k.span} / span ${k.span}` } : undefined}
              className={`min-h-[38px] ${
                activeTab === 'Numbers & Ops' && idx === 31 ? 'px-0' : 'px-1'
              } rounded-[6px] border font-math-mono ${getKeyFontClass(
                k.label
              )} font-medium inline-flex items-center justify-center transition-colors whitespace-nowrap overflow-hidden ${
                CAT_STYLES[k.cat || 'num']
              }`}
            >
              {k.label}
            </button>
          ))}
        </div>

        {/* Bottom navigation & large Space bar */}
        <div className="grid grid-cols-12 gap-1.5 pt-2 border-t border-[#303238]">
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onMoveCursor(-1)}
            aria-label="Move cursor left"
            data-tooltip="Move cursor left (←)"
            className="col-span-2 min-h-[42px] rounded-[6px] border border-[#303238] bg-[#1B1C20] hover:bg-[#2C2F36] inline-flex items-center justify-center text-[#92959D] hover:text-[#E8E9EC] transition-colors"
          >
            <ArrowLeft className="w-[18px] h-[18px]" />
          </button>

          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onInsertText(' ')}
            aria-label="Space"
            data-tooltip="Insert space"
            className="col-span-6 min-h-[42px] cad-btn-secondary font-math-mono text-[13.5px] font-semibold tracking-wide inline-flex items-center justify-center"
          >
            Space
          </button>

          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onMoveCursor(1)}
            aria-label="Move cursor right"
            data-tooltip="Move cursor right (→)"
            className="col-span-2 min-h-[42px] rounded-[6px] border border-[#303238] bg-[#1B1C20] hover:bg-[#2C2F36] inline-flex items-center justify-center text-[#92959D] hover:text-[#E8E9EC] transition-colors"
          >
            <ArrowRight className="w-[18px] h-[18px]" />
          </button>

          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={onBackspace}
            aria-label="Backspace"
            data-tooltip="Delete previous symbol (Backspace)"
            className="col-span-2 min-h-[42px] rounded-[6px] border border-[#EF4444]/35 bg-[#EF4444]/12 hover:bg-[#EF4444]/22 inline-flex items-center justify-center text-[#EF4444] transition-colors"
          >
            <Delete className="w-[18px] h-[18px]" />
          </button>
        </div>
      </div>
    </div>
  );
};
