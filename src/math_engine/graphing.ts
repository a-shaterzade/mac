import * as math from 'mathjs';
import nerdamer from 'nerdamer';
import { toMathDisplay } from './normalizer';
import { fmtRadicalOrNum } from './symbolicFormat';
import { GraphKeyPoint, GraphPayload } from './types';
import { computeRobustYRange, isLogYScaleValid } from './globalSolver';

export { computeRobustYRange, isLogYScaleValid };

export interface AdaptiveCurveSample {
  x: Array<number | null>;
  y: Array<number | null>;
  finiteYs: number[];
}

/**
 * Adaptive curve sampler:
 * - Splits segments cleanly (null gap) across undefined regions, asymptotes, and discontinuities
 * - Recursively refines high-curvature regions & steep slopes
 * - Always injects known keyXs (roots, extrema, inflection, discontinuity borders)
 */
export function sampleAdaptiveCurve(
  fn: (x: number) => number,
  xMin: number,
  xMax: number,
  options: {
    baseSegments?: number;
    maxDepth?: number;
    maxPoints?: number;
    keyXs?: number[];
    discontinuityXs?: number[];
    yJumpLimit?: number;
  } = {}
): AdaptiveCurveSample {
  const span = Math.max(xMax - xMin, 1e-6);
  const baseSegments = Math.max(60, Math.min(260, options.baseSegments ?? 120));
  const maxDepth = Math.max(1, Math.min(5, options.maxDepth ?? 4));
  const maxPoints = Math.max(400, Math.min(3500, options.maxPoints ?? 1600));
  const discXs = (options.discontinuityXs ?? []).filter((d) => d > xMin && d < xMax);
  const keyXs = (options.keyXs ?? []).filter((k) => k >= xMin && k <= xMax);

  // Build sorted initial x nodes including key feature Xs and tiny brackets around discontinuities
  const rawNodes: number[] = [];
  for (let i = 0; i <= baseSegments; i++) {
    rawNodes.push(xMin + (span * i) / baseSegments);
  }
  for (const k of keyXs) rawNodes.push(k);
  const discEps = Math.max(span * 1e-4, 1e-6);
  for (const d of discXs) {
    rawNodes.push(d - discEps, d, d + discEps);
  }
  rawNodes.sort((a, b) => a - b);

  // Deduplicate close nodes
  const nodes: number[] = [];
  for (const n of rawNodes) {
    if (!nodes.length || n - nodes[nodes.length - 1] > span * 1e-7) {
      nodes.push(n);
    }
  }

  const xOut: Array<number | null> = [];
  const yOut: Array<number | null> = [];
  const finiteYs: number[] = [];
  let pointCount = 0;

  const evalSafe = (x: number): number => {
    if (discXs.some((d) => Math.abs(x - d) < discEps * 0.4)) return NaN;
    const v = fn(x);
    return Number.isFinite(v) && Math.abs(v) < 1e7 ? v : NaN;
  };

  // Initial pass to estimate vertical scale for curvature tolerance
  const prelimYs = nodes.map(evalSafe).filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  const q1 = prelimYs.length >= 8 ? prelimYs[Math.floor(prelimYs.length * 0.25)] : -5;
  const q3 = prelimYs.length >= 8 ? prelimYs[Math.floor(prelimYs.length * 0.75)] : 5;
  const yScale = Math.max(q3 - q1, 2);
  const curvatureTol = yScale * 0.004;
  const yJumpLimit = options.yJumpLimit ?? Math.max(yScale * 6, 40);

  const pushBreak = () => {
    if (yOut.length && yOut[yOut.length - 1] !== null) {
      xOut.push(null);
      yOut.push(null);
    }
  };

  const pushPoint = (x: number, y: number) => {
    xOut.push(Number(x.toFixed(7)));
    yOut.push(Number(y.toFixed(7)));
    finiteYs.push(y);
    pointCount++;
  };

  const subdivide = (xa: number, ya: number, xb: number, yb: number, depth: number) => {
    if (pointCount >= maxPoints || depth >= maxDepth || xb - xa < span * 1e-6) {
      if (Number.isFinite(yb)) pushPoint(xb, yb);
      return;
    }
    const crossesDisc = discXs.some((d) => d > xa && d < xb);
    if (crossesDisc) {
      pushBreak();
      if (Number.isFinite(yb)) pushPoint(xb, yb);
      return;
    }
    const xm = (xa + xb) / 2;
    const ym = evalSafe(xm);
    if (!Number.isFinite(ya) || !Number.isFinite(yb) || !Number.isFinite(ym)) {
      pushBreak();
      if (Number.isFinite(ym)) pushPoint(xm, ym);
      if (Number.isFinite(yb)) pushPoint(xb, yb);
      return;
    }
    const linearMid = (ya + yb) / 2;
    const err = Math.abs(ym - linearMid);
    const jump = Math.abs(yb - ya);
    if (jump > yJumpLimit && depth >= 2) {
      pushBreak();
      pushPoint(xb, yb);
      return;
    }
    if (err > curvatureTol || jump > yScale * 0.45) {
      subdivide(xa, ya, xm, ym, depth + 1);
      subdivide(xm, ym, xb, yb, depth + 1);
    } else {
      pushPoint(xb, yb);
    }
  };

  let prevX: number | null = null;
  let prevY = NaN;
  for (const x of nodes) {
    const y = evalSafe(x);
    if (!Number.isFinite(y)) {
      pushBreak();
      prevX = null;
      prevY = NaN;
      continue;
    }
    if (prevX === null || !Number.isFinite(prevY)) {
      pushPoint(x, y);
    } else {
      const crossesDisc = discXs.some((d) => d > prevX! && d < x);
      if (crossesDisc || Math.abs(y - prevY) > yJumpLimit) {
        pushBreak();
        pushPoint(x, y);
      } else {
        subdivide(prevX, prevY, x, y, 0);
      }
    }
    prevX = x;
    prevY = y;
  }

  return { x: xOut, y: yOut, finiteYs };
}

function compileEvaluator(exprStr: string, varNames: string[]): ((...args: number[]) => number) | null {
  try {
    const clean = exprStr
      .replace(/π/g, 'pi')
      .replace(/θ/g, 'theta')
      .replace(/×/g, '*')
      .replace(/−/g, '-')
      .replace(/\bln\(/g, 'log(')
      .replace(/\bAbs\(/g, 'abs(');
    const compiled = math.compile(clean);
    return (...vals: number[]) => {
      const scope: Record<string, number> = {
        e: Math.E,
        pi: Math.PI,
      };
      varNames.forEach((v, idx) => {
        scope[v] = vals[idx];
      });
      try {
        const res = compiled.evaluate(scope);
        const num = typeof res === 'number' ? res : Number(res);
        return Number.isFinite(num) && Math.abs(num) < 1e7 ? num : NaN;
      } catch {
        return NaN;
      }
    };
  } catch {
    return null;
  }
}

export function buildFunction2DGraph(
  exprs: Array<{ expr: string; label?: string; color?: string; dash?: string }>,
  options: {
    title?: string;
    xMin?: number;
    xMax?: number;
    numPoints?: number;
    varName?: string;
    keyPoints?: GraphKeyPoint[];
    keyXs?: number[];
    discontinuityXs?: number[];
    inequalityOp?: string;
    caption?: string;
  } = {}
): GraphPayload {
  const xMin = options.xMin ?? -10;
  const xMax = options.xMax ?? 10;
  const varName = options.varName ?? 'x';
  const palette = ['#38BDF8', '#A78BFA', '#34D399', '#F59E0B', '#F472B6'];

  const traces: Array<Record<string, unknown>> = [];

  exprs.forEach((item, idx) => {
    const fn = compileEvaluator(item.expr, [varName]);
    if (!fn) return;
    const sampled = sampleAdaptiveCurve(fn, xMin, xMax, {
      baseSegments: options.numPoints ? Math.min(240, Math.round(options.numPoints / 3)) : 140,
      maxDepth: 4,
      maxPoints: 1800,
      keyXs: options.keyXs,
      discontinuityXs: options.discontinuityXs,
    });
    const displayLabel = item.label ? toMathDisplay(item.label) : `y = ${toMathDisplay(item.expr)}`;
    const trace: Record<string, unknown> = {
      type: 'scatter',
      mode: 'lines',
      name: displayLabel,
      x: sampled.x,
      y: sampled.y,
      connectgaps: false,
      line: {
        color: item.color || palette[idx % palette.length],
        width: 2.5,
        dash: item.dash || 'solid',
      },
    };
    if (options.inequalityOp && idx === 0) {
      trace.fill = options.inequalityOp.includes('<') ? 'tozeroy' : undefined;
      trace.fillcolor = 'rgba(56, 189, 248, 0.14)';
    }
    traces.push(trace);
  });

  if (options.keyPoints && options.keyPoints.length) {
    traces.push({
      type: 'scatter',
      mode: 'markers+text',
      name: 'Key Points',
      x: options.keyPoints.map((p) => p.x),
      y: options.keyPoints.map((p) => p.y),
      text: options.keyPoints.map((p) => p.label),
      textposition: 'top center',
      marker: {
        size: 8,
        color: '#F59E0B',
        line: { width: 1.5, color: '#17181B' },
      },
      textfont: { color: '#FCD34D', size: 11 },
    });
  }

  return {
    kind: exprs.length > 1 ? 'multi2d' : 'function2d',
    title: options.title ? toMathDisplay(options.title) : 'Function Graph',
    xRange: [xMin, xMax],
    traces,
    keyPoints: options.keyPoints || [],
    caption: options.caption ? toMathDisplay(options.caption) : undefined,
    layout: {
      xaxis: { title: varName, range: [xMin, xMax], gridcolor: '#303238', zerolinecolor: '#666971' },
      yaxis: { title: 'y', gridcolor: '#303238', zerolinecolor: '#666971' },
    },
  };
}

export function buildInequality1DGraph(
  exprStr: string,
  relOp: string,
  rhsStr: string,
  xMin = -10,
  xMax = 10
): GraphPayload {
  const diffExpr = `(${exprStr}) - (${rhsStr})`;
  const fn = compileEvaluator(diffExpr, ['x']);
  const numPoints = 400;
  const step = (xMax - xMin) / (numPoints - 1);
  const xs: number[] = [];
  const ys: Array<number | null> = [];
  const satX: number[] = [];
  const satY: number[] = [];

  if (fn) {
    for (let i = 0; i < numPoints; i++) {
      const x = xMin + i * step;
      const y = fn(x);
      xs.push(Number(x.toFixed(5)));
      if (Number.isFinite(y)) {
        ys.push(Number(y.toFixed(6)));
        const ok =
          relOp === '<' ? y < 0 :
          relOp === '<=' ? y <= 1e-9 :
          relOp === '>' ? y > 0 :
          relOp === '>=' ? y >= -1e-9 :
          Math.abs(y) > 1e-6;
        if (ok) {
          satX.push(Number(x.toFixed(5)));
          satY.push(0);
        }
      } else {
        ys.push(null);
      }
    }
  }

  const traces: Array<Record<string, unknown>> = [
    {
      type: 'scatter',
      mode: 'lines',
      name: `f(x) = ${toMathDisplay(diffExpr)}`,
      x: xs,
      y: ys,
      line: { color: '#38BDF8', width: 2.5 },
    },
    {
      type: 'scatter',
      mode: 'markers',
      name: 'Solution Interval on Axis',
      x: satX,
      y: satY,
      marker: { color: '#22C55E', size: 6 },
    },
  ];

  return {
    kind: 'inequality2d',
    title: `Inequality Graph: ${toMathDisplay(`${exprStr} ${relOp} ${rhsStr}`)}`,
    xRange: [xMin, xMax],
    traces,
    caption: 'Green markers along y = 0 indicate x values satisfying the inequality.',
    layout: {
      xaxis: { title: 'x', range: [xMin, xMax], gridcolor: '#303238', zerolinecolor: '#666971' },
      yaxis: { title: 'LHS − RHS', gridcolor: '#303238', zerolinecolor: '#666971' },
    },
  };
}

export function buildParametricGraph(
  xExpr: string,
  yExpr: string,
  tMin = 0,
  tMax = 2 * Math.PI
): GraphPayload | null {
  const fx = compileEvaluator(xExpr, ['t']);
  const fy = compileEvaluator(yExpr, ['t']);
  if (!fx || !fy) return null;
  const n = 400;
  const xs: number[] = [];
  const ys: number[] = [];
  for (let i = 0; i < n; i++) {
    const t = tMin + ((tMax - tMin) * i) / (n - 1);
    const x = fx(t);
    const y = fy(t);
    if (Number.isFinite(x) && Number.isFinite(y)) {
      xs.push(Number(x.toFixed(5)));
      ys.push(Number(y.toFixed(5)));
    }
  }
  return {
    kind: 'parametric',
    title: 'Parametric Plot',
    xRange: [Math.min(...xs, -5), Math.max(...xs, 5)],
    traces: [
      {
        type: 'scatter',
        mode: 'lines',
        name: `(${toMathDisplay(xExpr)}, ${toMathDisplay(yExpr)})`,
        x: xs,
        y: ys,
        line: { color: '#38BDF8', width: 2.5 },
      },
    ],
    caption: `Parameter t ∈ [${Number(tMin.toFixed(3))}, ${Number(tMax.toFixed(3))}]`,
    layout: {
      xaxis: { title: 'x(t)', gridcolor: '#303238', scaleanchor: 'y', scaleratio: 1 },
      yaxis: { title: 'y(t)', gridcolor: '#303238' },
    },
  };
}

export function buildPolarGraph(rExpr: string, thetaMin = 0, thetaMax = 2 * Math.PI): GraphPayload | null {
  const fr = compileEvaluator(rExpr, ['theta', 't', 'x']);
  if (!fr) return null;
  const n = 450;
  const rVals: number[] = [];
  const thetaDeg: number[] = [];
  for (let i = 0; i < n; i++) {
    const th = thetaMin + ((thetaMax - thetaMin) * i) / (n - 1);
    const r = fr(th, th, th);
    if (Number.isFinite(r)) {
      rVals.push(Number(r.toFixed(5)));
      thetaDeg.push(Number(((th * 180) / Math.PI).toFixed(3)));
    }
  }
  return {
    kind: 'polar',
    title: 'Polar Graph',
    xRange: [thetaMin, thetaMax],
    traces: [
      {
        type: 'scatterpolar',
        mode: 'lines',
        name: `r = ${toMathDisplay(rExpr)}`,
        r: rVals,
        theta: thetaDeg,
        line: { color: '#38BDF8', width: 2.5 },
      },
    ],
    caption: `θ ∈ [${Number(thetaMin.toFixed(3))}, ${Number(thetaMax.toFixed(3))}] rad`,
    layout: {
      polar: {
        bgcolor: '#17181B',
        radialaxis: { gridcolor: '#303238', linecolor: '#3F424A' },
        angularaxis: { gridcolor: '#303238', linecolor: '#3F424A' },
      },
    },
  };
}

export function buildSurface3DGraph(expr: string, xMin = -5, xMax = 5, yMin = -5, yMax = 5): GraphPayload | null {
  const fn = compileEvaluator(expr, ['x', 'y']);
  if (!fn) return null;
  const gridN = 36;
  const xs = Array.from({ length: gridN }, (_, i) => xMin + ((xMax - xMin) * i) / (gridN - 1));
  const ys = Array.from({ length: gridN }, (_, j) => yMin + ((yMax - yMin) * j) / (gridN - 1));
  const zMat: Array<Array<number | null>> = ys.map((y) =>
    xs.map((x) => {
      const z = fn(x, y);
      return Number.isFinite(z) ? Number(z.toFixed(4)) : null;
    })
  );
  return {
    kind: 'surface3d',
    title: '3D Surface',
    xRange: [xMin, xMax],
    yRange: [yMin, yMax],
    traces: [
      {
        type: 'surface',
        x: xs,
        y: ys,
        z: zMat,
        colorscale: 'Viridis',
        showscale: true,
      },
    ],
    caption: `z = ${toMathDisplay(expr)}`,
    layout: {
      scene: {
        xaxis: { title: 'x', gridcolor: '#303238' },
        yaxis: { title: 'y', gridcolor: '#303238' },
        zaxis: { title: 'z', gridcolor: '#303238' },
      },
    },
  };
}

export function buildSequenceGraph(terms: number[], label = 'aₙ'): GraphPayload {
  const indices = terms.map((_, i) => i + 1);
  const partialSums: number[] = [];
  let acc = 0;
  for (const t of terms) {
    acc += t;
    partialSums.push(Number(acc.toFixed(6)));
  }
  return {
    kind: 'sequence',
    title: 'Sequence Plot',
    xRange: [1, Math.max(2, terms.length)],
    traces: [
      {
        type: 'scatter',
        mode: 'lines+markers',
        name: `Term ${label}`,
        x: indices,
        y: terms,
        line: { color: '#38BDF8', width: 2, dash: 'dot' },
        marker: { size: 8, color: '#38BDF8' },
      },
      {
        type: 'scatter',
        mode: 'lines+markers',
        name: 'Partial Sum Sₙ',
        x: indices,
        y: partialSums,
        line: { color: '#34D399', width: 2 },
        marker: { size: 7, color: '#34D399' },
      },
    ],
    caption: `Terms n = 1 … ${terms.length}`,
    layout: {
      xaxis: { title: 'n', dtick: 1, gridcolor: '#303238' },
      yaxis: { title: 'Value', gridcolor: '#303238' },
    },
  };
}

export function buildStatsChart(
  values: number[],
  mode: 'bar' | 'histogram' | 'scatter' = 'bar',
  extraPairs?: Array<[number, number]>,
  reg?: { m: number; b: number }
): GraphPayload {
  if (mode === 'scatter' && extraPairs) {
    const xs = extraPairs.map((p) => p[0]);
    const ys = extraPairs.map((p) => p[1]);
    const traces: Array<Record<string, unknown>> = [
      {
        type: 'scatter',
        mode: 'markers',
        name: 'Data Points',
        x: xs,
        y: ys,
        marker: { size: 9, color: '#38BDF8' },
      },
    ];
    if (reg) {
      const minX = Math.min(...xs);
      const maxX = Math.max(...xs);
      traces.push({
        type: 'scatter',
        mode: 'lines',
        name: `ŷ = ${reg.m.toFixed(4)}x + ${reg.b.toFixed(4)}`,
        x: [minX, maxX],
        y: [reg.m * minX + reg.b, reg.m * maxX + reg.b],
        line: { color: '#F59E0B', width: 2.5 },
      });
    }
    return {
      kind: 'statistics',
      title: 'Statistical Chart',
      xRange: [Math.min(...xs) - 1, Math.max(...xs) + 1],
      traces,
      caption: reg ? `Linear regression: ŷ = ${reg.m.toFixed(4)}x + ${reg.b.toFixed(4)}` : 'Scatter plot',
      layout: {
        xaxis: { title: 'x', gridcolor: '#303238' },
        yaxis: { title: 'y', gridcolor: '#303238' },
      },
    };
  }

  return {
    kind: 'statistics',
    title: 'Statistical Chart',
    xRange: [1, Math.max(2, values.length)],
    traces: [
      {
        type: 'bar',
        name: 'Values',
        x: values.map((_, i) => `#${i + 1}`),
        y: values,
        marker: { color: '#38BDF8' },
      },
    ],
    caption: `n = ${values.length} observations`,
    layout: {
      xaxis: { title: 'Index', gridcolor: '#303238' },
      yaxis: { title: 'Value', gridcolor: '#303238' },
    },
  };
}

export function extractKeyPointsForExpr(expr: string, xMin = -10, xMax = 10): GraphKeyPoint[] {
  const pts: GraphKeyPoint[] = [];
  const fn = compileEvaluator(expr, ['x']);
  if (!fn) return pts;
  const y0 = fn(0);
  if (Number.isFinite(y0)) {
    const yf = fmtRadicalOrNum(y0, 3);
    pts.push({ x: 0, y: Number(y0.toFixed(4)), label: `(0, ${yf.text})`, kind: 'intercept' });
  }
  try {
    const roots = nerdamer
      .solve(expr, 'x')
      .toString()
      .trim()
      .replace(/^[\[{]|[\]}]$/g, '')
      .split(',')
      .map((s) => s.trim());
    for (const r of roots) {
      if (!r || r.includes('i')) continue;
      const val = Number(math.evaluate(r));
      if (Number.isFinite(val) && val >= xMin && val <= xMax) {
        const rf = fmtRadicalOrNum(val, 3);
        pts.push({ x: Number(val.toFixed(4)), y: 0, label: `(${rf.text}, 0)`, kind: 'root' });
      }
    }
  } catch {
    // ignore
  }
  return pts.slice(0, 8);
}
