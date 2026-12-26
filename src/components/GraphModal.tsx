import Plotly from 'plotly.js-dist-min';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ChevronRight,
  Compass,
  Download,
  Eye,
  EyeOff,
  Focus,
  Grid3X3,
  Hand,
  Maximize2,
  PanelRightClose,
  PanelRightOpen,
  RotateCcw,
  Ruler,
  ScanSearch,
  Sparkles,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  AnalysisFeature,
  analyzeFunction,
  compileSafeFn,
  computeMeasurements,
  FeatureCategory,
  findIntersections,
  fmtNum,
  formatIntervalsList,
} from '../math_engine/functionAnalysis';
import { computeRobustYRange, isLogYScaleValid, sampleAdaptiveCurve } from '../math_engine/graphing';
import { toMathDisplay } from '../math_engine/normalizer';
import { AnswerMode, GraphPayload } from '../math_engine/types';

interface GraphModalProps {
  open: boolean;
  graph: GraphPayload | null;
  expression?: string;
  xMin: number;
  xMax: number;
  showGrid: boolean;
  answerMode?: AnswerMode;
  decimalPrecision?: number;
  onUpdateRange: (xMin: number, xMax: number) => void;
  onClose: () => void;
}

type InspectorTab = 'geometry' | 'analysis' | 'measurements';

const LAYER_LABELS: Array<{ key: FeatureCategory; label: string; color: string }> = [
  { key: 'root', label: 'Roots', color: '#22C55E' },
  { key: 'intercept', label: 'Y-Int', color: '#38BDF8' },
  { key: 'extrema', label: 'Extrema', color: '#F59E0B' },
  { key: 'inflection', label: 'Inflect', color: '#C084FC' },
  { key: 'asymptote', label: 'Asymp', color: '#EF4444' },
  { key: 'discontinuity', label: 'Disc.', color: '#F43F5E' },
  { key: 'intersection', label: 'Cross', color: '#2DD4BF' },
  { key: 'nondiff', label: 'Corner', color: '#FB923C' },
];

export const GraphModal: React.FC<GraphModalProps> = ({
  open,
  graph,
  expression,
  xMin,
  xMax,
  showGrid,
  answerMode = 'auto',
  decimalPrecision = 4,
  onUpdateRange,
  onClose,
}) => {
  const plotRef = useRef<HTMLDivElement>(null);
  const lastAutoFitExprRef = useRef<string>('');
  const relayoutLockRef = useRef<boolean>(false);

  const [viewXMin, setViewXMin] = useState(xMin);
  const [viewXMax, setViewXMax] = useState(xMax);
  const [minInput, setMinInput] = useState(String(xMin));
  const [maxInput, setMaxInput] = useState(String(xMax));
  const [yMinInput, setYMinInput] = useState('');
  const [yMaxInput, setYMaxInput] = useState('');
  const [autoScaleEnabled, setAutoScaleEnabled] = useState(true);
  const [independentScale, setIndependentScale] = useState(true);
  const [logYScale, setLogYScale] = useState(false);
  const [dragMode, setDragMode] = useState<'pan' | 'zoom' | 'orbit'>('pan');
  const [gridEnabled, setGridEnabled] = useState(showGrid);

  // Inspector state
  const [panelOpen, setPanelOpen] = useState(true);
  const [activeTab, setActiveTab] = useState<InspectorTab>('geometry');
  const [secondExpr, setSecondExpr] = useState('');
  const [selectedFeatureId, setSelectedFeatureId] = useState<string | null>(null);
  const [hiddenFeatureIds, setHiddenFeatureIds] = useState<Record<string, boolean>>({});
  const [layerVisible, setLayerVisible] = useState<Record<FeatureCategory, boolean>>({
    root: true,
    intercept: true,
    extrema: true,
    critical: true,
    inflection: true,
    stationary: true,
    nondiff: true,
    asymptote: true,
    discontinuity: true,
    intersection: true,
    tangent: true,
    normal: true,
  });

  // Measurements controls
  const [measA, setMeasA] = useState('0');
  const [measB, setMeasB] = useState('2');
  const [measX0, setMeasX0] = useState('1');
  const [showTangentOverlay, setShowTangentOverlay] = useState(false);
  const [showNormalOverlay, setShowNormalOverlay] = useState(false);
  const [showAreaOverlay, setShowAreaOverlay] = useState(false);

  const is3D = graph ? ['surface3d', 'vector3d'].includes(graph.kind) : false;
  const isCartesian2D = graph ? !['matrix', 'polar', 'surface3d', 'vector3d'].includes(graph.kind) : false;

  // Determine the single-variable expression eligible for deep global analysis
  const analyzableExpr = useMemo(() => {
    if (!graph || !['function2d', 'multi2d'].includes(graph.kind)) return '';
    const candidate = (expression || '').trim();
    if (!candidate) return '';
    if (/^(ode|ivp|bvp|polyreg|normalcdf|normalpdf|Matrix|parametric|polar|vec|linsolve)\s*\(/i.test(candidate)) {
      return '';
    }
    if (candidate.includes(';') || /[<>≤≥≠]/.test(candidate)) return '';
    if (/\by\b/.test(candidate) && !/^y\s*=/i.test(candidate)) return '';
    if (candidate.includes('=')) {
      const m = candidate.match(/^(?:y|f\s*\(\s*x\s*\))\s*=\s*(.+)$/i);
      if (m) return m[1].trim();
      const parts = candidate.split('=');
      if (parts.length === 2 && !parts[0].includes(',')) return `(${parts[0]}) - (${parts[1]})`;
      return '';
    }
    const compiled = compileSafeFn(candidate, 'x');
    return compiled ? candidate : '';
  }, [graph, expression]);

  const canAnalyze = Boolean(analyzableExpr);

  useEffect(() => {
    setGridEnabled(showGrid);
  }, [showGrid]);

  useEffect(() => {
    setSelectedFeatureId(null);
    setHiddenFeatureIds({});
    setLogYScale(false);
  }, [analyzableExpr]);

  useEffect(() => {
    if (!open) {
      lastAutoFitExprRef.current = '';
      return;
    }
    setDragMode(is3D ? 'orbit' : 'pan');
  }, [open, is3D]);

  // GLOBAL MATHEMATICAL ANALYSIS — STRICTLY DECOUPLED FROM VIEWPORT (NO xMin/xMax/viewXMin/viewXMax deps!)
  const analysis = useMemo(() => {
    if (!open || !canAnalyze) return null;
    return analyzeFunction(analyzableExpr, {
      scope: 'global',
      displayMode: answerMode,
      precision: Math.min(6, Math.max(2, decimalPrecision)),
    });
  }, [open, canAnalyze, analyzableExpr, answerMode, decimalPrecision]);

  // Apply intelligent initial viewport automatically when opening a new expression
  useEffect(() => {
    if (!open) return;
    if (canAnalyze && analysis?.valid) {
      if (lastAutoFitExprRef.current !== analyzableExpr) {
        lastAutoFitExprRef.current = analyzableExpr;
        const rv = analysis.recommendedViewport;
        setViewXMin(rv.xMin);
        setViewXMax(rv.xMax);
        setMinInput(String(rv.xMin));
        setMaxInput(String(rv.xMax));
        setYMinInput('');
        setYMaxInput('');
        setAutoScaleEnabled(true);
        setLogYScale(false);
      }
    } else if (!canAnalyze) {
      setViewXMin(xMin);
      setViewXMax(xMax);
      setMinInput(String(xMin));
      setMaxInput(String(xMax));
    }
  }, [open, canAnalyze, analyzableExpr, analysis, xMin, xMax]);

  // Adaptive curve sample for current viewport (used for plotting & Log-Y validity guard)
  const adaptivePrimarySample = useMemo(() => {
    if (!open || !canAnalyze) return null;
    const fComp = compileSafeFn(analyzableExpr);
    if (!fComp) return null;
    const keyXs = analysis
      ? [
          ...analysis.roots.map((r) => r.x),
          ...analysis.localExtrema.map((e) => e.x),
          ...analysis.inflectionPoints.map((ip) => ip.x),
          ...(analysis.yIntercept ? [0] : []),
        ]
      : [];
    const discontinuityXs = analysis
      ? [
          ...analysis.discontinuities.map((d) => d.x),
          ...analysis.asymptotes
            .filter((a) => a.kind === 'vertical' && typeof a.value === 'number')
            .map((a) => a.value as number),
        ]
      : [];
    return sampleAdaptiveCurve(fComp.eval, viewXMin, viewXMax, {
      baseSegments: 160,
      maxDepth: 4,
      maxPoints: 2200,
      keyXs,
      discontinuityXs,
    });
  }, [open, canAnalyze, analyzableExpr, viewXMin, viewXMax, analysis]);

  const logYAllowed = useMemo(() => {
    if (!adaptivePrimarySample) return false;
    return isLogYScaleValid(adaptivePrimarySample.finiteYs);
  }, [adaptivePrimarySample]);

  useEffect(() => {
    if (logYScale && !logYAllowed) {
      setLogYScale(false);
    }
  }, [logYScale, logYAllowed]);

  // Intersections with optional g(x) across current view window
  const intersections = useMemo(() => {
    if (!open || !canAnalyze || !secondExpr.trim()) return [];
    return findIntersections(
      analyzableExpr,
      secondExpr.trim(),
      viewXMin,
      viewXMax,
      500,
      answerMode,
      Math.min(6, Math.max(2, decimalPrecision))
    );
  }, [open, canAnalyze, analyzableExpr, secondExpr, viewXMin, viewXMax, answerMode, decimalPrecision]);

  // Combined feature list (global analysis + intersections)
  const allFeatures = useMemo<AnalysisFeature[]>(() => {
    const base = analysis?.features || [];
    const crossFeatures: AnalysisFeature[] = intersections.map((pt, idx) => ({
      id: `inter-${idx}`,
      name: `Intersection ${idx + 1}`,
      category: 'intersection',
      coordinates: pt.exactLabel || pt.approxLabel,
      equation: 'f(x) = g(x)',
      typeLabel: 'Curve Crossing',
      exactOrApprox: pt.exactLabel ? 'Exact' : 'Approximate',
      note: `Crossing with g(x) = ${toMathDisplay(secondExpr)}`,
      color: '#2DD4BF',
      plotX: pt.x,
      plotY: pt.y,
      xValue: pt.x,
      yValue: pt.y,
    }));
    return [...base, ...crossFeatures];
  }, [analysis, intersections, secondExpr]);

  // Live measurements (strictly interval-based on user a, b, x0)
  const measurements = useMemo(() => {
    if (!open || !canAnalyze) return null;
    const a = Number(measA);
    const b = Number(measB);
    const x0 = Number(measX0);
    if (!Number.isFinite(a) || !Number.isFinite(b) || !Number.isFinite(x0)) return null;
    return computeMeasurements(analyzableExpr, {
      a,
      b,
      x0,
      secondExpr: secondExpr.trim() || undefined,
    });
  }, [open, canAnalyze, analyzableExpr, measA, measB, measX0, secondExpr]);

  // Build augmented Plotly traces & shapes
  useEffect(() => {
    if (!open || !graph || graph.kind === 'matrix' || !plotRef.current) return;

    const traces: Array<Record<string, unknown>> = (graph.traces || []).map((t) => ({ ...t }));
    const shapes: Array<Record<string, unknown>> = [];

    if (canAnalyze) {
      const fComp = compileSafeFn(analyzableExpr);
      const gComp = secondExpr.trim() ? compileSafeFn(secondExpr.trim()) : null;

      // Replace primary function curve with adaptively resampled curve for current viewport
      if (adaptivePrimarySample) {
        traces.length = 0;
        traces.push({
          type: 'scatter',
          mode: 'lines',
          name: `f(x) = ${toMathDisplay(analyzableExpr)}`,
          x: adaptivePrimarySample.x,
          y: adaptivePrimarySample.y,
          connectgaps: false,
          line: { color: '#38BDF8', width: 2.5 },
        });
      } else {
        const filteredTraces = traces.filter((tr) => {
          const mode = String(tr.mode || '');
          const name = String(tr.name || '').toLowerCase();
          if (mode.includes('markers') && (name.includes('root') || name.includes('intercept') || name.includes('extrema') || name.includes('vertex') || name.includes('point'))) {
            return false;
          }
          return true;
        });
        traces.length = 0;
        traces.push(...filteredTraces);
      }

      // Shaded area under curve / between curves
      if (showAreaOverlay && fComp) {
        const aVal = Number(measA);
        const bVal = Number(measB);
        if (Number.isFinite(aVal) && Number.isFinite(bVal) && aVal !== bVal) {
          const lo = Math.min(aVal, bVal);
          const hi = Math.max(aVal, bVal);
          const xsArea: number[] = [];
          const ysArea: number[] = [];
          const N = 120;
          for (let i = 0; i <= N; i++) {
            const x = lo + ((hi - lo) * i) / N;
            const y = fComp.eval(x);
            if (Number.isFinite(y)) {
              xsArea.push(x);
              ysArea.push(y);
            }
          }
          if (gComp) {
            const gBackX: number[] = [];
            const gBackY: number[] = [];
            for (let i = N; i >= 0; i--) {
              const x = lo + ((hi - lo) * i) / N;
              const y = gComp.eval(x);
              if (Number.isFinite(y)) {
                gBackX.push(x);
                gBackY.push(y);
              }
            }
            traces.push({
              x: [...xsArea, ...gBackX],
              y: [...ysArea, ...gBackY],
              fill: 'toself',
              fillcolor: 'rgba(22, 133, 248, 0.16)',
              line: { width: 0 },
              hoverinfo: 'skip',
              name: `Area [f−g]`,
            });
          } else {
            traces.push({
              x: xsArea,
              y: ysArea,
              mode: 'lines',
              fill: 'tozeroy',
              fillcolor: 'rgba(22, 133, 248, 0.18)',
              line: { color: 'rgba(22, 133, 248, 0.5)', width: 1 },
              hoverinfo: 'skip',
              name: `Area [${fmtNum(lo, 2)}, ${fmtNum(hi, 2)}]`,
            });
          }
        }
      }

      // Overlay g(x) adaptively
      if (gComp) {
        const gSample = sampleAdaptiveCurve(gComp.eval, viewXMin, viewXMax, {
          baseSegments: 120,
          maxDepth: 3,
          maxPoints: 1200,
        });
        traces.push({
          x: gSample.x,
          y: gSample.y,
          connectgaps: false,
          mode: 'lines',
          name: `g(x) = ${toMathDisplay(secondExpr)}`,
          line: { color: '#2DD4BF', width: 2, dash: 'dot' },
        });
      }

      // Tangent & Normal overlays at x0
      if (measurements?.valid && measurements.fx0 !== null) {
        const x0 = Number(measX0);
        const y0 = measurements.fx0;
        const span = (viewXMax - viewXMin) * 0.45;
        if (showTangentOverlay && measurements.tangentSlope !== null) {
          const m = measurements.tangentSlope;
          traces.push({
            x: [x0 - span, x0 + span],
            y: [y0 - m * span, y0 + m * span],
            mode: 'lines',
            name: `Tangent at x₀=${fmtNum(x0, 2)}`,
            line: { color: '#22C55E', width: 1.8, dash: 'dash' },
          });
        }
        if (showNormalOverlay) {
          if (measurements.normalSlope !== null) {
            const mn = measurements.normalSlope;
            traces.push({
              x: [x0 - span, x0 + span],
              y: [y0 - mn * span, y0 + mn * span],
              mode: 'lines',
              name: `Normal at x₀=${fmtNum(x0, 2)}`,
              line: { color: '#F59E0B', width: 1.8, dash: 'dashdot' },
            });
          } else {
            shapes.push({
              type: 'line',
              x0,
              x1: x0,
              yref: 'paper',
              y0: 0,
              y1: 1,
              line: { color: '#F59E0B', width: 1.5, dash: 'dashdot' },
            });
          }
        }
        if (showTangentOverlay || showNormalOverlay) {
          traces.push({
            x: [x0],
            y: [y0],
            mode: 'markers',
            name: `P(x₀)`,
            marker: { color: '#E8E9EC', size: 8, symbol: 'diamond', line: { color: '#1685F8', width: 2 } },
          });
        }
      }

      // Asymptotes (shapes / oblique trace)
      const visibleFeatures = allFeatures.filter(
        (f) => layerVisible[f.category] && !hiddenFeatureIds[f.id]
      );

      for (const feat of visibleFeatures) {
        if (feat.category === 'asymptote') {
          const isSelected = selectedFeatureId === feat.id;
          if (feat.xValue !== undefined && feat.slope === undefined) {
            shapes.push({
              type: 'line',
              x0: feat.xValue,
              x1: feat.xValue,
              yref: 'paper',
              y0: 0,
              y1: 1,
              line: { color: isSelected ? '#FFFFFF' : '#EF4444', width: isSelected ? 2.4 : 1.5, dash: 'dash' },
            });
          } else if (feat.yValue !== undefined && feat.slope === undefined) {
            shapes.push({
              type: 'line',
              xref: 'paper',
              x0: 0,
              x1: 1,
              y0: feat.yValue,
              y1: feat.yValue,
              line: { color: isSelected ? '#FFFFFF' : '#EF4444', width: isSelected ? 2.4 : 1.5, dash: 'dot' },
            });
          } else if (feat.slope !== undefined) {
            const b = feat.intercept ?? 0;
            traces.push({
              x: [viewXMin, viewXMax],
              y: [feat.slope * viewXMin + b, feat.slope * viewXMax + b],
              mode: 'lines',
              name: `Oblique: ${feat.equation}`,
              line: { color: isSelected ? '#FFFFFF' : '#EF4444', width: isSelected ? 2.4 : 1.5, dash: 'dashdot' },
              hoverinfo: 'name',
            });
          }
        }
      }

      // Point markers grouped with customdata = feature.id for interactive plotly_click sync
      const pointFeatures = visibleFeatures.filter(
        (f) => f.plotX !== undefined && f.plotY !== undefined && Number.isFinite(f.plotY)
      );
      if (pointFeatures.length > 0) {
        traces.push({
          x: pointFeatures.map((f) => f.plotX),
          y: pointFeatures.map((f) => f.plotY),
          customdata: pointFeatures.map((f) => f.id),
          text: pointFeatures.map((f) => `${f.name}: ${f.coordinates}`),
          hovertemplate: '%{text}<extra></extra>',
          mode: 'markers',
          name: 'Key Features',
          marker: {
            color: pointFeatures.map((f) => (f.category === 'discontinuity' ? '#1B1C20' : f.color)),
            size: pointFeatures.map((f) => (f.id === selectedFeatureId ? 14 : f.category === 'discontinuity' ? 10 : 9)),
            symbol: pointFeatures.map((f) =>
              f.category === 'extrema'
                ? 'diamond'
                : f.category === 'inflection'
                ? 'square'
                : f.category === 'intersection'
                ? 'star'
                : 'circle'
            ),
            line: {
              color: pointFeatures.map((f) => (f.id === selectedFeatureId ? '#FFFFFF' : f.category === 'discontinuity' ? '#F43F5E' : '#17181B')),
              width: pointFeatures.map((f) => (f.id === selectedFeatureId ? 2.5 : f.category === 'discontinuity' ? 2.2 : 1.5)),
            },
          },
        });
      }
    }

    const rawLayout = (graph.layout || {}) as Record<string, unknown>;
    const manualYMin = yMinInput.trim() !== '' ? Number(yMinInput) : NaN;
    const manualYMax = yMaxInput.trim() !== '' ? Number(yMaxInput) : NaN;
    const hasManualY = Number.isFinite(manualYMin) && Number.isFinite(manualYMax) && manualYMin < manualYMax;

    // Smart independent Y-axis scaling using robust outlier rejection when Auto Scale is active
    let computedYRange: [number, number] | null = null;
    if (canAnalyze && !hasManualY && autoScaleEnabled && adaptivePrimarySample && !logYScale) {
      const visibleKeyYs = allFeatures
        .filter(
          (f) =>
            f.plotX !== undefined &&
            f.plotY !== undefined &&
            f.plotX >= viewXMin &&
            f.plotX <= viewXMax &&
            Number.isFinite(f.plotY)
        )
        .map((f) => f.plotY as number);
      const { yMin: ryMin, yMax: ryMax } = computeRobustYRange(adaptivePrimarySample.finiteYs, visibleKeyYs, {
        padRatio: 0.16,
        minSpan: 2,
      });
      computedYRange = [ryMin, ryMax];
    }

    const xaxisCfg: Record<string, unknown> = {
      gridcolor: '#303238',
      zerolinecolor: '#4B505A',
      ...(rawLayout.xaxis && typeof rawLayout.xaxis === 'object' ? (rawLayout.xaxis as Record<string, unknown>) : {}),
      showgrid: gridEnabled,
      ...(isCartesian2D ? { range: [viewXMin, viewXMax], autorange: false } : {}),
    };
    const yaxisCfg: Record<string, unknown> = {
      gridcolor: '#303238',
      zerolinecolor: '#4B505A',
      ...(rawLayout.yaxis && typeof rawLayout.yaxis === 'object' ? (rawLayout.yaxis as Record<string, unknown>) : {}),
      showgrid: gridEnabled,
      type: logYScale && logYAllowed ? 'log' : 'linear',
      ...(!independentScale && isCartesian2D ? { scaleanchor: 'x', scaleratio: 1 } : { scaleanchor: undefined }),
      ...(hasManualY
        ? { range: [manualYMin, manualYMax], autorange: false }
        : computedYRange
        ? { range: computedYRange, autorange: false }
        : {}),
    };

    const baseLayout: Record<string, unknown> = {
      autosize: true,
      margin: { l: 48, r: 20, t: 22, b: 40 },
      showlegend: traces.length > 1,
      legend: {
        bgcolor: 'rgba(23,24,27,0.88)',
        bordercolor: '#303238',
        borderwidth: 1,
        font: { color: '#E8E9EC', size: 10 },
        orientation: 'h',
        y: 1.02,
        x: 0,
      },
      paper_bgcolor: '#1B1C20',
      plot_bgcolor: '#1B1C20',
      font: { color: '#E8E9EC', family: 'JetBrains Mono, monospace', size: 11 },
      dragmode: is3D ? (dragMode === 'zoom' ? 'zoom' : dragMode) : dragMode === 'orbit' ? 'pan' : dragMode,
      hoverlabel: {
        bgcolor: '#202226',
        bordercolor: '#3F424A',
        font: { color: '#E8E9EC', family: 'JetBrains Mono, monospace', size: 11 },
      },
      ...rawLayout,
      xaxis: xaxisCfg,
      yaxis: yaxisCfg,
      shapes,
    };

    const el = plotRef.current;
    relayoutLockRef.current = true;
    Plotly.react(el, traces as Plotly.Data[], baseLayout as Partial<Plotly.Layout>, {
      responsive: true,
      displayModeBar: false,
      displaylogo: false,
    }).finally(() => {
      relayoutLockRef.current = false;
    });

    const handleClick = (evt: { points?: Array<{ customdata?: string }> }) => {
      const id = evt.points?.[0]?.customdata;
      if (id && typeof id === 'string') {
        setSelectedFeatureId(id);
        setPanelOpen(true);
        setActiveTab('geometry');
      }
    };

    const handleRelayout = (evtData: Record<string, unknown>) => {
      if (relayoutLockRef.current || !isCartesian2D) return;
      const rx0 = evtData['xaxis.range[0]'];
      const rx1 = evtData['xaxis.range[1]'];
      const ry0 = evtData['yaxis.range[0]'];
      const ry1 = evtData['yaxis.range[1]'];
      if (typeof rx0 === 'number' && typeof rx1 === 'number' && Number.isFinite(rx0) && Number.isFinite(rx1) && rx0 < rx1) {
        const nextMin = Number(rx0.toFixed(4));
        const nextMax = Number(rx1.toFixed(4));
        setViewXMin(nextMin);
        setViewXMax(nextMax);
        setMinInput(String(nextMin));
        setMaxInput(String(nextMax));
      }
      if (typeof ry0 === 'number' && typeof ry1 === 'number' && Number.isFinite(ry0) && Number.isFinite(ry1) && ry0 < ry1) {
        setYMinInput(String(Number(ry0.toFixed(4))));
        setYMaxInput(String(Number(ry1.toFixed(4))));
        setAutoScaleEnabled(false);
      }
    };

    const plotlyEl = el as unknown as {
      on?: (e: string, cb: (d: Record<string, unknown>) => void) => void;
      removeAllListeners?: (e: string) => void;
    };
    plotlyEl.removeAllListeners?.('plotly_click');
    plotlyEl.on?.('plotly_click', handleClick as unknown as (d: Record<string, unknown>) => void);
    plotlyEl.removeAllListeners?.('plotly_relayout');
    plotlyEl.on?.('plotly_relayout', handleRelayout);
  }, [
    open,
    graph,
    gridEnabled,
    dragMode,
    is3D,
    isCartesian2D,
    canAnalyze,
    analyzableExpr,
    adaptivePrimarySample,
    secondExpr,
    viewXMin,
    viewXMax,
    yMinInput,
    yMaxInput,
    autoScaleEnabled,
    independentScale,
    logYScale,
    logYAllowed,
    allFeatures,
    layerVisible,
    hiddenFeatureIds,
    selectedFeatureId,
    showTangentOverlay,
    showNormalOverlay,
    showAreaOverlay,
    measA,
    measB,
    measX0,
    measurements,
  ]);

  if (!open || !graph) return null;

  const handleSetDragMode = (nextMode: 'pan' | 'zoom' | 'orbit') => {
    setDragMode(nextMode);
    if (plotRef.current && graph.kind !== 'matrix') {
      Plotly.relayout(plotRef.current, { dragmode: nextMode } as Partial<Plotly.Layout>);
    }
  };

  const handleToggleGrid = () => {
    const next = !gridEnabled;
    setGridEnabled(next);
    if (plotRef.current && graph.kind !== 'matrix') {
      Plotly.relayout(plotRef.current, {
        'xaxis.showgrid': next,
        'yaxis.showgrid': next,
      } as Partial<Plotly.Layout>);
    }
  };

  const applyViewport = (nx0: number, nx1: number, ny0?: number | null, ny1?: number | null) => {
    const a = Number(nx0.toFixed(4));
    const b = Number(nx1.toFixed(4));
    setViewXMin(a);
    setViewXMax(b);
    setMinInput(String(a));
    setMaxInput(String(b));
    if (ny0 !== undefined && ny1 !== undefined) {
      if (ny0 === null || ny1 === null) {
        setYMinInput('');
        setYMaxInput('');
      } else {
        setYMinInput(String(Number(ny0.toFixed(4))));
        setYMaxInput(String(Number(ny1.toFixed(4))));
      }
    }
    onUpdateRange(a, b);
  };

  const handleApplyRange = () => {
    const a = Number(minInput);
    const b = Number(maxInput);
    if (Number.isFinite(a) && Number.isFinite(b) && a < b) {
      setViewXMin(a);
      setViewXMax(b);
      onUpdateRange(a, b);
    }
  };

  const handleAutoScale = () => {
    setAutoScaleEnabled(true);
    setYMinInput('');
    setYMaxInput('');
    if (canAnalyze && analysis?.valid) {
      const rv = analysis.recommendedViewport;
      applyViewport(rv.xMin, rv.xMax, null, null);
    }
  };

  const handleFitKeyFeatures = () => {
    if (canAnalyze && analysis?.valid) {
      const kf = analysis.keyFeaturesViewport;
      setAutoScaleEnabled(false);
      applyViewport(kf.xMin, kf.xMax, kf.yMin, kf.yMax);
    }
  };

  const handleFitAll = () => {
    if (canAnalyze && analysis?.valid) {
      const xsAll = [
        ...analysis.roots.map((r) => r.x),
        ...analysis.localExtrema.map((e) => e.x),
        ...analysis.inflectionPoints.map((ip) => ip.x),
        ...analysis.asymptotes.filter((a) => a.kind === 'vertical' && typeof a.value === 'number').map((a) => a.value as number),
        analysis.recommendedViewport.xMin,
        analysis.recommendedViewport.xMax,
      ].filter((v) => Number.isFinite(v) && Math.abs(v) < 1e4);
      const lo = xsAll.length ? Math.min(...xsAll) : -10;
      const hi = xsAll.length ? Math.max(...xsAll) : 10;
      const span = Math.max(hi - lo, 4);
      setAutoScaleEnabled(true);
      applyViewport(lo - span * 0.15, hi + span * 0.15, null, null);
    } else if (plotRef.current && graph.kind !== 'matrix') {
      Plotly.relayout(plotRef.current, { 'xaxis.autorange': true, 'yaxis.autorange': true } as Partial<Plotly.Layout>);
    }
  };

  const handleZoom = (factor: number) => {
    if (isCartesian2D) {
      const mid = (viewXMin + viewXMax) / 2;
      const half = Math.max(1e-4, ((viewXMax - viewXMin) / 2) * factor);
      applyViewport(mid - half, mid + half);
      return;
    }
    if (plotRef.current && graph.kind !== 'matrix') {
      const fullLayout = (plotRef.current as unknown as { _fullLayout?: Record<string, { range?: [number, number] }> })._fullLayout;
      if (fullLayout?.xaxis?.range && fullLayout?.yaxis?.range) {
        const [x0, x1] = fullLayout.xaxis.range;
        const [y0, y1] = fullLayout.yaxis.range;
        const xm = (x0 + x1) / 2;
        const ym = (y0 + y1) / 2;
        const xh = ((x1 - x0) / 2) * factor;
        const yh = ((y1 - y0) / 2) * factor;
        Plotly.relayout(plotRef.current, {
          'xaxis.range': [xm - xh, xm + xh],
          'yaxis.range': [ym - yh, ym + yh],
        } as Partial<Plotly.Layout>);
      }
    }
  };

  const handleReset = () => {
    setSelectedFeatureId(null);
    setLogYScale(false);
    setIndependentScale(true);
    setAutoScaleEnabled(true);
    setYMinInput('');
    setYMaxInput('');
    if (canAnalyze && analysis?.valid) {
      const rv = analysis.recommendedViewport;
      applyViewport(rv.xMin, rv.xMax, null, null);
    } else if (isCartesian2D) {
      applyViewport(-10, 10, null, null);
    }
    if (plotRef.current && graph.kind !== 'matrix' && is3D) {
      Plotly.relayout(plotRef.current, {
        'scene.camera': { eye: { x: 1.4, y: 1.4, z: 1.1 } },
      } as Partial<Plotly.Layout>);
    }
  };

  const handleDownloadPng = async () => {
    if (!plotRef.current || graph.kind === 'matrix') return;
    try {
      await Plotly.downloadImage(plotRef.current, {
        format: 'png',
        filename: 'mac-tensor-plot',
        width: 1200,
        height: 800,
      });
    } catch {}
  };

  const toggleLayer = (cat: FeatureCategory) => {
    setLayerVisible((prev) => ({ ...prev, [cat]: !prev[cat] }));
  };

  const toggleFeatureVisibility = (id: string) => {
    setHiddenFeatureIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="math-graph-title"
      data-testid="graph-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center cad-modal-overlay p-2 sm:p-4"
    >
      <section className="w-full max-w-[1320px] max-h-[94vh] cad-modal-surface rounded-xl flex flex-col overflow-hidden">
        {/* Top Header & Controls */}
        <div className="min-h-[52px] px-3.5 py-2 cad-panel-header flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <h2 id="math-graph-title" className="text-sm font-semibold text-[#E8E9EC] truncate max-w-[280px] sm:max-w-[380px]">
              {toMathDisplay(graph.title)}
            </h2>
            {canAnalyze && analysis && (
              <span className="hidden md:inline-flex text-[10px] font-math-mono uppercase tracking-wider px-1.5 py-0.5 rounded bg-[#25272C] border border-[#303238] text-[#B4B7C0]">
                {analysis.parity !== 'neither' ? `${analysis.parity} fn` : 'analyzed'}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5" data-testid="custom-graph-controls">
            {isCartesian2D && (
              <>
                <div className="inline-flex items-center gap-1">
                  <span className="text-[11px] text-[#92959D]">x:</span>
                  <input
                    type="number"
                    aria-label="x minimum"
                    value={minInput}
                    onChange={(e) => setMinInput(e.target.value)}
                    className="w-14 cad-input rounded-md px-1.5 py-1 text-[11px] font-math-mono tabular-nums"
                  />
                  <span className="text-[11px] text-[#666971]">–</span>
                  <input
                    type="number"
                    aria-label="x maximum"
                    value={maxInput}
                    onChange={(e) => setMaxInput(e.target.value)}
                    className="w-14 cad-input rounded-md px-1.5 py-1 text-[11px] font-math-mono tabular-nums"
                  />
                </div>
                <div className="hidden sm:inline-flex items-center gap-1">
                  <span className="text-[11px] text-[#92959D]">y:</span>
                  <input
                    type="number"
                    aria-label="y minimum"
                    placeholder="auto"
                    value={yMinInput}
                    onChange={(e) => setYMinInput(e.target.value)}
                    className="w-14 cad-input rounded-md px-1.5 py-1 text-[11px] font-math-mono tabular-nums"
                  />
                  <span className="text-[11px] text-[#666971]">–</span>
                  <input
                    type="number"
                    aria-label="y maximum"
                    placeholder="auto"
                    value={yMaxInput}
                    onChange={(e) => setYMaxInput(e.target.value)}
                    className="w-14 cad-input rounded-md px-1.5 py-1 text-[11px] font-math-mono tabular-nums"
                  />
                </div>
                <button
                  type="button"
                  onClick={handleApplyRange}
                  data-tooltip="Apply manual x/y axis ranges"
                  className="cad-btn-secondary px-2 py-1 rounded-md text-[11px] font-medium text-[#E8E9EC]"
                >
                  Apply
                </button>
                {canAnalyze && (
                  <div className="inline-flex items-center gap-1">
                    <button
                      type="button"
                      data-testid="graph-autoscale-btn"
                      onClick={handleAutoScale}
                      aria-pressed={autoScaleEnabled}
                      data-tooltip="Intelligent Auto Scale (independent X & robust Y)"
                      className={`h-7 px-2 inline-flex items-center gap-1 rounded-md border text-[11px] font-medium transition-colors ${
                        autoScaleEnabled
                          ? 'border-[#1685F8]/50 bg-[#1685F8]/16 text-[#8EC5FF]'
                          : 'cad-btn-secondary text-[#92959D] hover:text-[#E8E9EC]'
                      }`}
                    >
                      <Sparkles className="w-3 h-3" />
                      <span className="hidden xl:inline">Auto</span>
                    </button>
                    <button
                      type="button"
                      data-testid="graph-fit-key-btn"
                      onClick={handleFitKeyFeatures}
                      data-tooltip="Fit Key Features (extrema, inflection, roots, intercepts)"
                      className="h-7 px-2 inline-flex items-center gap-1 rounded-md cad-btn-secondary text-[11px] text-[#E8E9EC]"
                    >
                      <Focus className="w-3 h-3 text-[#F59E0B]" />
                      <span className="hidden xl:inline">Key Fit</span>
                    </button>
                    <button
                      type="button"
                      data-testid="graph-fit-all-btn"
                      onClick={handleFitAll}
                      data-tooltip="Fit All global features & asymptotes"
                      className="h-7 px-2 inline-flex items-center gap-1 rounded-md cad-btn-secondary text-[11px] text-[#E8E9EC]"
                    >
                      <Maximize2 className="w-3 h-3 text-[#22C55E]" />
                      <span className="hidden xl:inline">Fit All</span>
                    </button>
                    <button
                      type="button"
                      data-testid="graph-indep-scale-btn"
                      onClick={() => setIndependentScale((v) => !v)}
                      aria-pressed={independentScale}
                      data-tooltip={independentScale ? 'Independent X/Y scaling (click for 1:1 locked aspect)' : '1:1 locked aspect (click for independent X/Y scaling)'}
                      className={`h-7 px-1.5 inline-flex items-center rounded-md border text-[10px] font-math-mono font-semibold transition-colors ${
                        independentScale
                          ? 'border-[#3F424A] bg-[#25272C] text-[#E8E9EC]'
                          : 'border-[#1685F8]/50 bg-[#1685F8]/16 text-[#8EC5FF]'
                      }`}
                    >
                      {independentScale ? 'X≠Y' : '1:1'}
                    </button>
                    <button
                      type="button"
                      data-testid="graph-log-y-btn"
                      disabled={!logYAllowed}
                      onClick={() => setLogYScale((v) => !v)}
                      aria-pressed={logYScale}
                      data-tooltip={
                        logYAllowed
                          ? logYScale
                            ? 'Switch Y axis back to linear scale'
                            : 'Toggle logarithmic Y axis scale'
                          : 'Log Y unavailable: visible values include ≤ 0'
                      }
                      className={`h-7 px-1.5 inline-flex items-center rounded-md border text-[10px] font-math-mono font-semibold transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                        logYScale
                          ? 'border-[#22C55E]/50 bg-[#22C55E]/16 text-[#86EFAC]'
                          : 'cad-btn-secondary text-[#92959D] hover:text-[#E8E9EC]'
                      }`}
                    >
                      Log Y
                    </button>
                  </div>
                )}
              </>
            )}

            {graph.kind !== 'matrix' && (
              <>
                <div className="inline-flex items-center rounded-md border border-[#303238] bg-[#1B1C20] p-0.5 gap-0.5">
                  <button
                    type="button"
                    onClick={() => handleSetDragMode(is3D ? 'orbit' : 'pan')}
                    aria-label={is3D ? 'Orbit camera' : 'Pan view'}
                    aria-pressed={dragMode === (is3D ? 'orbit' : 'pan')}
                    data-tooltip={is3D ? 'Orbit 3D view' : 'Pan canvas'}
                    className={`w-6 h-6 inline-flex items-center justify-center rounded transition-colors ${
                      dragMode === (is3D ? 'orbit' : 'pan')
                        ? 'bg-[#1685F8] text-white'
                        : 'text-[#92959D] hover:text-[#E8E9EC]'
                    }`}
                  >
                    <Hand className="w-3.5 h-3.5" />
                  </button>
                  {!is3D && (
                    <button
                      type="button"
                      onClick={() => handleSetDragMode('zoom')}
                      aria-label="Box zoom"
                      aria-pressed={dragMode === 'zoom'}
                      data-tooltip="Box zoom selection"
                      className={`w-6 h-6 inline-flex items-center justify-center rounded transition-colors ${
                        dragMode === 'zoom'
                          ? 'bg-[#1685F8] text-white'
                          : 'text-[#92959D] hover:text-[#E8E9EC]'
                      }`}
                    >
                      <ScanSearch className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {!is3D && (
                  <>
                    <button
                      type="button"
                      onClick={() => handleZoom(0.6)}
                      aria-label="Zoom in"
                      data-tooltip="Zoom in"
                      className="w-7 h-7 inline-flex items-center justify-center rounded-md cad-btn-secondary text-[#92959D] hover:text-[#E8E9EC]"
                    >
                      <ZoomIn className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleZoom(1.6)}
                      aria-label="Zoom out"
                      data-tooltip="Zoom out"
                      className="w-7 h-7 inline-flex items-center justify-center rounded-md cad-btn-secondary text-[#92959D] hover:text-[#E8E9EC]"
                    >
                      <ZoomOut className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={handleToggleGrid}
                      aria-label="Toggle coordinate grid"
                      aria-pressed={gridEnabled}
                      data-tooltip={gridEnabled ? 'Hide coordinate grid' : 'Show coordinate grid'}
                      className={`w-7 h-7 inline-flex items-center justify-center rounded-md border transition-colors ${
                        gridEnabled
                          ? 'border-[rgba(22,133,248,0.45)] bg-[rgba(22,133,248,0.14)] text-[#1685F8]'
                          : 'cad-btn-secondary text-[#92959D]'
                      }`}
                    >
                      <Grid3X3 className="w-3.5 h-3.5" />
                    </button>
                  </>
                )}

                <button
                  type="button"
                  onClick={handleReset}
                  aria-label="Reset view"
                  data-tooltip="Reset plot view"
                  className="px-2 h-7 inline-flex items-center gap-1 rounded-md cad-btn-secondary text-[11px] text-[#E8E9EC]"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span className="hidden sm:inline">Reset</span>
                </button>

                <button
                  type="button"
                  onClick={handleDownloadPng}
                  aria-label="Export PNG"
                  data-tooltip="Export plot as PNG"
                  className="w-7 h-7 inline-flex items-center justify-center rounded-md cad-btn-secondary text-[#1685F8]"
                >
                  <Download className="w-3.5 h-3.5" />
                </button>
              </>
            )}

            {canAnalyze && (
              <button
                type="button"
                onClick={() => setPanelOpen((v) => !v)}
                aria-label={panelOpen ? 'Hide analysis panel' : 'Show analysis panel'}
                data-tooltip={panelOpen ? 'Hide Geometry & Analysis' : 'Show Geometry & Analysis'}
                className={`h-7 px-2 inline-flex items-center gap-1 rounded-md border text-[11px] font-medium transition-colors ${
                  panelOpen
                    ? 'border-[#1685F8]/45 bg-[#1685F8]/14 text-[#1685F8]'
                    : 'cad-btn-secondary text-[#92959D] hover:text-[#E8E9EC]'
                }`}
              >
                {panelOpen ? <PanelRightClose className="w-3.5 h-3.5" /> : <PanelRightOpen className="w-3.5 h-3.5" />}
                <span className="hidden sm:inline">Inspector</span>
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              aria-label="Close visualization"
              data-tooltip="Close visualization"
              className="w-7 h-7 inline-flex items-center justify-center rounded-md cad-btn-secondary text-[#92959D] hover:text-[#E8E9EC]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Main Body: Responsive Plot + Inspector */}
        <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-y-auto lg:overflow-hidden">
          {/* Left: Canvas + Overlay bar */}
          <div className="flex-1 min-w-0 p-3 flex flex-col gap-2.5 lg:overflow-y-auto">
            {canAnalyze && (
              <div className="flex flex-wrap items-center gap-2 bg-[#202226] border border-[#303238] rounded-lg px-2.5 py-1.5">
                <label className="flex items-center gap-1.5 text-[11px] text-[#92959D] flex-1 min-w-[200px]">
                  <span className="font-math-mono text-[#2DD4BF] font-semibold shrink-0">g(x) =</span>
                  <input
                    type="text"
                    value={secondExpr}
                    onChange={(e) => setSecondExpr(e.target.value)}
                    placeholder="Overlay curve, e.g. 2*x + 1 or sin(x)"
                    aria-label="Overlay second function g(x)"
                    className="flex-1 min-w-0 cad-input rounded px-2 py-1 text-xs font-math-mono"
                  />
                </label>
                {secondExpr.trim() && (
                  <button
                    type="button"
                    onClick={() => setSecondExpr('')}
                    className="text-[11px] text-[#92959D] hover:text-[#E8E9EC] px-1.5 py-0.5 rounded bg-[#25272C] border border-[#303238]"
                  >
                    Clear g(x)
                  </button>
                )}
              </div>
            )}

            <div className="w-full min-h-[360px] lg:min-h-[460px] flex-1 bg-[#1B1C20] border border-[#303238] rounded-lg p-2 flex items-center justify-center">
              {graph.kind === 'matrix' && graph.matrixRows ? (
                <div className="inline-flex flex-col gap-2 px-6 py-4 border-l-2 border-r-2 border-[#1685F8] rounded-md bg-[#202226] font-math-mono text-base text-[#E8E9EC]">
                  {graph.matrixRows.map((row, rIdx) => (
                    <div key={rIdx} className="flex items-center justify-center gap-6">
                      {row.map((cell, cIdx) => (
                        <span key={cIdx} className="min-w-[32px] text-center tabular-nums">
                          {toMathDisplay(cell)}
                        </span>
                      ))}
                    </div>
                  ))}
                </div>
              ) : (
                <div ref={plotRef} className="w-full h-[380px] lg:h-[470px]" data-testid="plotly-container" />
              )}
            </div>

            {graph.caption && (
              <div className="font-math-mono text-[11px] text-[#92959D] px-1">
                {toMathDisplay(graph.caption)}
              </div>
            )}
          </div>

          {/* Right: Structured Inspector Panel (Geometry / Analysis / Measurements) */}
          {canAnalyze && panelOpen && analysis && (
            <aside
              data-testid="graph-inspector"
              className="w-full lg:w-[400px] shrink-0 border-t lg:border-t-0 lg:border-l border-[#303238] bg-[#202226] flex flex-col max-h-[50vh] lg:max-h-none lg:overflow-hidden"
            >
              {/* Tabs */}
              <div role="tablist" aria-label="Function inspector tabs" className="grid grid-cols-3 border-b border-[#303238] bg-[#17181B]/60 p-1 gap-1 shrink-0">
                {(
                  [
                    { id: 'geometry', label: 'Geometry', icon: Compass },
                    { id: 'analysis', label: 'Analysis', icon: Activity },
                    { id: 'measurements', label: 'Measure', icon: Ruler },
                  ] as const
                ).map(({ id, label, icon: Icon }) => {
                  const active = activeTab === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setActiveTab(id)}
                      className={`py-1.5 px-2 rounded-md text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#25272C] text-[#1685F8] border border-[#3F424A]'
                          : 'text-[#92959D] hover:text-[#E8E9EC] border border-transparent'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span>{label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="flex-1 overflow-y-auto p-3 flex flex-col gap-3">
                {/* TAB 1: GEOMETRY */}
                {activeTab === 'geometry' && (
                  <>
                    {/* Layer toggles */}
                    <div className="flex flex-wrap gap-1.5">
                      {LAYER_LABELS.map((ly) => {
                        const on = layerVisible[ly.key];
                        const count = allFeatures.filter((f) => f.category === ly.key).length;
                        if (count === 0 && ly.key !== 'root' && ly.key !== 'extrema' && ly.key !== 'asymptote') return null;
                        return (
                          <button
                            key={ly.key}
                            type="button"
                            onClick={() => toggleLayer(ly.key)}
                            aria-pressed={on}
                            className={`px-2 py-1 rounded text-[10px] font-medium inline-flex items-center gap-1.5 border transition-colors ${
                              on
                                ? 'bg-[#25272C] border-[#3F424A] text-[#E8E9EC]'
                                : 'bg-[#1B1C20] border-[#303238] text-[#666971]'
                            }`}
                          >
                            <span
                              className="w-2 h-2 rounded-full"
                              style={{ backgroundColor: on ? ly.color : '#3F424A' }}
                            />
                            <span>{ly.label}</span>
                            <span className="font-math-mono text-[#92959D]">{count}</span>
                          </button>
                        );
                      })}
                    </div>

                    {/* Domain / Range quick strip (Global — independent of viewport) */}
                    <div className="grid grid-cols-1 gap-1.5 bg-[#1B1C20] border border-[#303238] rounded-lg p-2.5 text-[11px]">
                      <div className="flex items-center justify-between gap-2 pb-1 border-b border-[#303238]/70">
                        <span className="text-[9.5px] uppercase tracking-wider text-[#92959D]">Global Function Domain &amp; Range</span>
                        <span className="text-[9px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-[#1685F8]/14 text-[#8EC5FF]">
                          {analysis.range.method === 'analytical' ? 'Analytical' : analysis.range.method === 'hybrid' ? 'Hybrid' : 'Estimated'}
                        </span>
                      </div>
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-[#92959D] shrink-0">Domain</span>
                        <span className="font-math-mono text-[#E8E9EC] text-right" data-testid="analysis-domain-value">{analysis.domain.display}</span>
                      </div>
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-[#92959D] shrink-0">Range</span>
                        <span className="font-math-mono text-[#B4B7C0] text-right" data-testid="analysis-range-value">{analysis.range.display}</span>
                      </div>
                      {analysis.periodicity.isPeriodic && (
                        <div className="flex items-start justify-between gap-2">
                          <span className="text-[#92959D] shrink-0">Period</span>
                          <span className="font-math-mono text-[#22C55E] text-right">{analysis.periodicity.note}</span>
                        </div>
                      )}
                    </div>

                    {/* Feature list */}
                    <div className="flex flex-col gap-1.5">
                      {allFeatures.length === 0 ? (
                        <div className="text-xs text-[#92959D] bg-[#1B1C20] border border-[#303238] rounded-lg p-3 text-center">
                          No global roots, extrema, inflection points, or asymptotes detected.
                        </div>
                      ) : (
                        allFeatures.map((feat) => {
                          const selected = selectedFeatureId === feat.id;
                          const hidden = Boolean(hiddenFeatureIds[feat.id]) || !layerVisible[feat.category];
                          const isOutsideView =
                            feat.plotX !== undefined &&
                            Number.isFinite(feat.plotX) &&
                            (feat.plotX < viewXMin || feat.plotX > viewXMax);
                          return (
                            <div
                              key={feat.id}
                              className={`rounded-lg border px-2.5 py-2 transition-colors ${
                                selected
                                  ? 'bg-[#1685F8]/14 border-[#1685F8]/60'
                                  : 'bg-[#1B1C20] border-[#303238] hover:border-[#3F424A]'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <button
                                  type="button"
                                  onClick={() => setSelectedFeatureId(selected ? null : feat.id)}
                                  className="flex-1 min-w-0 text-left flex items-center gap-2 cursor-pointer"
                                >
                                  <span
                                    className="w-2.5 h-2.5 rounded-full shrink-0"
                                    style={{ backgroundColor: feat.color, opacity: hidden ? 0.3 : 1 }}
                                  />
                                  <div className="min-w-0 flex-1">
                                    <div className="flex items-center gap-1.5">
                                      <span className="text-xs font-semibold text-[#E8E9EC] truncate">{feat.name}</span>
                                      <span className="text-[9px] uppercase tracking-wider px-1 py-0.2 rounded bg-[#25272C] text-[#92959D]">
                                        {feat.exactOrApprox}
                                      </span>
                                      {isOutsideView && (
                                        <span
                                          data-tooltip="Exists globally outside the current X viewport"
                                          className="text-[9px] uppercase tracking-wider px-1 py-0.2 rounded bg-[#F59E0B]/14 text-[#FCD34D]"
                                        >
                                          off-view
                                        </span>
                                      )}
                                    </div>
                                    <div className="font-math-mono text-[11px] text-[#B4B7C0] truncate">
                                      {feat.coordinates}
                                    </div>
                                  </div>
                                  <ChevronRight className={`w-3.5 h-3.5 text-[#666971] transition-transform ${selected ? 'rotate-90 text-[#1685F8]' : ''}`} />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => toggleFeatureVisibility(feat.id)}
                                  aria-label={hidden ? `Show ${feat.name}` : `Hide ${feat.name}`}
                                  data-tooltip={hidden ? `Show ${feat.name} on graph` : `Hide ${feat.name} on graph`}
                                  className="w-6 h-6 rounded inline-flex items-center justify-center text-[#92959D] hover:text-[#E8E9EC] hover:bg-[#2C2F36]"
                                >
                                  {hidden ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                                </button>
                              </div>
                              {selected && (
                                <div className="mt-2 pt-2 border-t border-[#303238] text-[11px] flex flex-col gap-0.5 text-[#B4B7C0]">
                                  <div><span className="text-[#92959D]">Type:</span> {feat.typeLabel}</div>
                                  <div><span className="text-[#92959D]">Eq:</span> <span className="font-math-mono text-[#E8E9EC]">{feat.equation}</span></div>
                                  {feat.note && <div className="text-[#92959D]">{feat.note}</div>}
                                </div>
                              )}
                            </div>
                          );
                        })
                      )}
                    </div>
                  </>
                )}

                {/* TAB 2: ANALYSIS (Global — independent of viewport) */}
                {activeTab === 'analysis' && (
                  <div className="flex flex-col gap-2.5 text-xs" data-testid="analysis-global-panel">
                    <div className="flex items-center justify-between px-1 text-[10px] text-[#92959D]">
                      <span className="uppercase tracking-wider">Global Domain Analysis</span>
                      <span className="text-[#8EC5FF]">Independent of viewport</span>
                    </div>

                    <div className="bg-[#1B1C20] border border-[#303238] rounded-lg p-2.5 flex flex-col gap-1.5">
                      <div className="text-[10px] uppercase tracking-wider text-[#92959D]">Function &amp; Derivatives</div>
                      <div><span className="text-[#92959D]">f(x) = </span><span className="font-math-mono text-[#E8E9EC] break-all">{analysis.displayExpression}</span></div>
                      <div><span className="text-[#92959D]">f′(x) = </span><span className="font-math-mono text-[#8EC5FF] break-all">{analysis.derivative1}</span></div>
                      <div><span className="text-[#92959D]">f″(x) = </span><span className="font-math-mono text-[#C084FC] break-all">{analysis.derivative2}</span></div>
                      <p className="text-[10.5px] text-[#666971] leading-snug pt-0.5">
                        f′(x) gives the slope and critical points; f″(x) measures curvature and inflection points.
                      </p>
                    </div>

                    <div className="bg-[#1B1C20] border border-[#303238] rounded-lg p-2.5 flex flex-col gap-1.5">
                      <div className="text-[10px] uppercase tracking-wider text-[#92959D]">Monotonicity &amp; Concavity</div>
                      <div><span className="text-[#22C55E]">Increasing: </span><span className="font-math-mono text-[#E8E9EC]" data-testid="analysis-increasing">{formatIntervalsList(analysis.increasingIntervals, 2)}</span></div>
                      <div><span className="text-[#EF4444]">Decreasing: </span><span className="font-math-mono text-[#E8E9EC]" data-testid="analysis-decreasing">{formatIntervalsList(analysis.decreasingIntervals, 2)}</span></div>
                      <div><span className="text-[#1685F8]">Concave Up: </span><span className="font-math-mono text-[#E8E9EC]" data-testid="analysis-concave-up">{formatIntervalsList(analysis.concaveUpIntervals, 2)}</span></div>
                      <div><span className="text-[#F59E0B]">Concave Down: </span><span className="font-math-mono text-[#E8E9EC]" data-testid="analysis-concave-down">{formatIntervalsList(analysis.concaveDownIntervals, 2)}</span></div>
                      <p className="text-[10.5px] text-[#666971] leading-snug pt-0.5">
                        Intervals where f′ &gt; 0 rise (f′ &lt; 0 fall); f″ &gt; 0 bends upward (f″ &lt; 0 downward).
                      </p>
                    </div>

                    <div className="bg-[#1B1C20] border border-[#303238] rounded-lg p-2.5 flex flex-col gap-1.5">
                      <div className="text-[10px] uppercase tracking-wider text-[#92959D]">Sign Analysis</div>
                      <div><span className="text-[#22C55E]">f(x) &gt; 0: </span><span className="font-math-mono text-[#E8E9EC]" data-testid="analysis-sign-pos">{formatIntervalsList(analysis.signPositiveIntervals, 3)}</span></div>
                      <div><span className="text-[#EF4444]">f(x) &lt; 0: </span><span className="font-math-mono text-[#E8E9EC]" data-testid="analysis-sign-neg">{formatIntervalsList(analysis.signNegativeIntervals, 3)}</span></div>
                      {analysis.roots.length > 0 && (
                        <div><span className="text-[#92959D]">Zeros: </span><span className="font-math-mono text-[#E8E9EC]">{analysis.roots.map((r) => fmtNum(r.x, 4)).join(', ')}</span></div>
                      )}
                      {analysis.repeatedRoots.length > 0 && (
                        <div className="text-[11px] text-[#FCD34D]">Repeated roots: {analysis.repeatedRoots.map((r) => fmtNum(r, 4)).join(', ')}</div>
                      )}
                      <p className="text-[10.5px] text-[#666971] leading-snug pt-0.5">
                        Found by partitioning the domain at computed real roots and discontinuities.
                      </p>
                    </div>

                    <div className="bg-[#1B1C20] border border-[#303238] rounded-lg p-2.5 flex flex-col gap-1.5">
                      <div className="text-[10px] uppercase tracking-wider text-[#92959D]">Limits &amp; End Behavior</div>
                      <div className="grid grid-cols-2 gap-1.5 font-math-mono text-[11px]">
                        <div><span className="text-[#92959D]">x→+∞: </span><span className="text-[#E8E9EC]">{analysis.limits.plusInf}</span></div>
                        <div><span className="text-[#92959D]">x→−∞: </span><span className="text-[#E8E9EC]">{analysis.limits.minusInf}</span></div>
                        <div><span className="text-[#92959D]">x→0⁻: </span><span className="text-[#E8E9EC]">{analysis.limits.zeroLeft}</span></div>
                        <div><span className="text-[#92959D]">x→0⁺: </span><span className="text-[#E8E9EC]">{analysis.limits.zeroRight}</span></div>
                      </div>
                      <div className="text-[11px] text-[#92959D]">{analysis.endBehavior.summary}</div>
                      <div className="pt-1 border-t border-[#303238] text-[11px] text-[#B4B7C0]">
                        <div><span className="text-[#92959D]">Symmetry:</span> {analysis.parity}</div>
                        <div><span className="text-[#92959D]">Periodicity:</span> {analysis.periodicity.note}</div>
                        <div><span className="text-[#92959D]">Continuity:</span> {analysis.continuitySummary}</div>
                        <div><span className="text-[#92959D]">Range note:</span> {analysis.range.note}</div>
                      </div>
                    </div>

                    {analysis.domain.restrictions.length > 0 && (
                      <div className="bg-[#F59E0B]/10 border border-[#F59E0B]/30 rounded-lg p-2.5 flex flex-col gap-1">
                        <div className="text-[10px] uppercase tracking-wider text-[#F59E0B]">Domain Restrictions</div>
                        {analysis.domain.restrictions.map((r, i) => (
                          <div key={i} className="font-math-mono text-[11px] text-[#E8E9EC]">{r}</div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* TAB 3: MEASUREMENTS */}
                {activeTab === 'measurements' && (
                  <div className="flex flex-col gap-2.5 text-xs">
                    <div className="bg-[#1B1C20] border border-[#303238] rounded-lg p-2.5 grid grid-cols-3 gap-2">
                      <label className="flex flex-col gap-1">
                        <span className="text-[10px] text-[#92959D]">Interval a</span>
                        <input type="number" value={measA} onChange={(e) => setMeasA(e.target.value)} className="cad-input rounded px-2 py-1 text-xs font-math-mono" />
                      </label>
                      <label className="flex flex-col gap-1">
                        <span className="text-[10px] text-[#92959D]">Interval b</span>
                        <input type="number" value={measB} onChange={(e) => setMeasB(e.target.value)} className="cad-input rounded px-2 py-1 text-xs font-math-mono" />
                      </label>
                      <label className="flex flex-col gap-1">
                        <span className="text-[10px] text-[#92959D]">Point x₀</span>
                        <input type="number" value={measX0} onChange={(e) => setMeasX0(e.target.value)} className="cad-input rounded px-2 py-1 text-xs font-math-mono" />
                      </label>
                    </div>

                    {/* Plot overlay switches */}
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => setShowAreaOverlay((v) => !v)}
                        aria-pressed={showAreaOverlay}
                        className={`px-2 py-1 rounded text-[11px] border transition-colors ${showAreaOverlay ? 'bg-[#1685F8]/20 border-[#1685F8]/60 text-[#8EC5FF]' : 'bg-[#1B1C20] border-[#303238] text-[#92959D]'}`}
                      >
                        Shade Area
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowTangentOverlay((v) => !v)}
                        aria-pressed={showTangentOverlay}
                        className={`px-2 py-1 rounded text-[11px] border transition-colors ${showTangentOverlay ? 'bg-[#22C55E]/20 border-[#22C55E]/60 text-[#86EFAC]' : 'bg-[#1B1C20] border-[#303238] text-[#92959D]'}`}
                      >
                        Plot Tangent
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowNormalOverlay((v) => !v)}
                        aria-pressed={showNormalOverlay}
                        className={`px-2 py-1 rounded text-[11px] border transition-colors ${showNormalOverlay ? 'bg-[#F59E0B]/20 border-[#F59E0B]/60 text-[#FCD34D]' : 'bg-[#1B1C20] border-[#303238] text-[#92959D]'}`}
                      >
                        Plot Normal
                      </button>
                    </div>

                    {measurements && measurements.valid ? (
                      <>
                        <div className="bg-[#1B1C20] border border-[#303238] rounded-lg p-2.5 flex flex-col gap-1.5 font-math-mono text-[11px]">
                          <div className="text-[10px] font-sans uppercase tracking-wider text-[#92959D] mb-0.5">
                            Definite Geometric Integrals [{measA}, {measB}]
                          </div>
                          <div className="flex justify-between"><span className="text-[#92959D]">Arc Length L</span><span className="text-[#E8E9EC]">{measurements.arcLength !== null ? fmtNum(measurements.arcLength, 5) : 'undef'}</span></div>
                          <div className="flex justify-between"><span className="text-[#92959D]">Signed Area ∫f dx</span><span className="text-[#E8E9EC]">{measurements.signedArea !== null ? fmtNum(measurements.signedArea, 5) : 'undef'}</span></div>
                          <div className="flex justify-between"><span className="text-[#92959D]">Total Area ∫|f| dx</span><span className="text-[#E8E9EC]">{measurements.absArea !== null ? fmtNum(measurements.absArea, 5) : 'undef'}</span></div>
                          {secondExpr.trim() && (
                            <div className="flex justify-between"><span className="text-[#2DD4BF]">Area |f − g|</span><span className="text-[#2DD4BF]">{measurements.areaBetween !== null ? fmtNum(measurements.areaBetween, 5) : 'undef'}</span></div>
                          )}
                          <div className="flex justify-between"><span className="text-[#92959D]">Rev. Volume Vₓ (disk)</span><span className="text-[#E8E9EC]">{measurements.volumeRevX !== null ? fmtNum(measurements.volumeRevX, 5) : 'undef'}</span></div>
                          <div className="flex justify-between"><span className="text-[#92959D]">Rev. Volume Vᵧ (shell)</span><span className="text-[#E8E9EC]">{measurements.volumeRevY !== null ? fmtNum(measurements.volumeRevY, 5) : 'undef'}</span></div>
                          <div className="flex justify-between"><span className="text-[#92959D]">Rev. Surface Sₓ</span><span className="text-[#E8E9EC]">{measurements.surfaceRevX !== null ? fmtNum(measurements.surfaceRevX, 5) : 'undef'}</span></div>
                        </div>

                        <div className="bg-[#1B1C20] border border-[#303238] rounded-lg p-2.5 flex flex-col gap-1.5 font-math-mono text-[11px]">
                          <div className="text-[10px] font-sans uppercase tracking-wider text-[#92959D] mb-0.5">
                            Local Geometry at x₀ = {measX0}
                          </div>
                          <div className="flex justify-between"><span className="text-[#92959D]">f(x₀)</span><span className="text-[#E8E9EC]">{measurements.fx0 !== null ? fmtNum(measurements.fx0, 5) : 'undef'}</span></div>
                          <div className="flex justify-between"><span className="text-[#92959D]">Slope f′(x₀)</span><span className="text-[#E8E9EC]">{measurements.slopeAtX0 !== null ? fmtNum(measurements.slopeAtX0, 5) : 'undef'}</span></div>
                          <div className="pt-1 border-t border-[#303238]">
                            <div className="text-[#22C55E]">Tangent: {measurements.tangentEquation}</div>
                            <div className="text-[#F59E0B]">Normal: {measurements.normalEquation}</div>
                          </div>
                        </div>

                        <div className="text-[10px] text-[#666971] px-1">
                          {measurements.methodNote}
                        </div>
                        {measurements.warnings.map((w, i) => (
                          <div key={i} className="text-[11px] text-[#F59E0B] bg-[#F59E0B]/10 border border-[#F59E0B]/25 rounded p-2">
                            {w}
                          </div>
                        ))}
                      </>
                    ) : (
                      <div className="text-xs text-[#92959D] bg-[#1B1C20] border border-[#303238] rounded-lg p-3">
                        Enter valid finite numbers for a, b, and x₀.
                      </div>
                    )}
                  </div>
                )}
              </div>
            </aside>
          )}
        </div>
      </section>
    </div>
  );
};
