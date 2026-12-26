import Plotly from 'plotly.js-dist-min';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Crosshair,
  Download,
  Grid3X3,
  Hand,
  RotateCcw,
  ScanSearch,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { CustomSelect } from '../../components/CustomSelect';
import { EngineeringChartData } from '../shared/types';
import { fmtEng } from '../shared/unitBridge';

interface EngineeringChartProps {
  chart: EngineeringChartData;
}

interface HoverReadout {
  x: number;
  points: Array<{ name: string; y: number; unit: string; color: string }>;
}

export const EngineeringChart: React.FC<EngineeringChartProps> = ({ chart }) => {
  const plotRef = useRef<HTMLDivElement | null>(null);
  const [dragMode, setDragMode] = useState<'pan' | 'zoom'>('pan');
  const [gridEnabled, setGridEnabled] = useState(true);
  const [logX, setLogX] = useState(false);
  const [xScaleIdx, setXScaleIdx] = useState(0);
  const [yScaleIdx, setYScaleIdx] = useState(0);
  const [visibleTraceIds, setVisibleTraceIds] = useState<Set<string>>(
    () => new Set(chart.traces.map((t) => t.id))
  );
  const [hoverInfo, setHoverInfo] = useState<HoverReadout | null>(null);

  useEffect(() => {
    setVisibleTraceIds(new Set(chart.traces.map((t) => t.id)));
    setXScaleIdx(0);
    setYScaleIdx(0);
    setLogX(false);
    setHoverInfo(null);
  }, [chart]);

  const activeXScale = chart.scaleOptions?.xScales?.[xScaleIdx];
  const activeYScale = chart.scaleOptions?.yScales?.[yScaleIdx];
  const xFactor = activeXScale?.factor ?? 1;
  const yFactor = activeYScale?.factor ?? 1;
  const effectiveXUnit = activeXScale?.unit ?? chart.xUnit;

  const hasY2 = useMemo(
    () => chart.traces.some((t) => t.yaxis === 'y2' && visibleTraceIds.has(t.id)),
    [chart.traces, visibleTraceIds]
  );

  const plotlyData = useMemo(() => {
    const traces: Plotly.Data[] = [];

    chart.traces.forEach((tr) => {
      if (!visibleTraceIds.has(tr.id)) return;
      const useYScale = tr.yaxis !== 'y2' ? yFactor : 1;
      traces.push({
        type: 'scatter',
        mode: 'lines',
        name: tr.name,
        x: tr.x.map((v) => v * xFactor),
        y: tr.y.map((v) => v * useYScale),
        yaxis: tr.yaxis === 'y2' ? 'y2' : 'y',
        line: {
          color: tr.color,
          width: 2.2,
          dash: tr.dash || 'solid',
        },
        fill: tr.fill === 'tozeroy' ? 'tozeroy' : 'none',
        fillcolor: tr.fill === 'tozeroy' ? `${tr.color}18` : undefined,
        hovertemplate: `%{y:.4g} ${tr.unitLabel || ''}<extra>${tr.name}</extra>`,
      } as Plotly.Data);
    });

    if (chart.keyPoints?.length) {
      const visibleKeyPoints = chart.keyPoints.filter(
        (kp) => !kp.traceId || visibleTraceIds.has(kp.traceId)
      );
      if (visibleKeyPoints.length > 0) {
        const allX = traces.flatMap((t) => ((t as { x?: number[] }).x || []).filter(Number.isFinite));
        const xMin = allX.length ? Math.min(...allX) : 0;
        const xMax = allX.length ? Math.max(...allX) : 1;
        const xSpan = Math.max(xMax - xMin, 1e-9);
        const textPositions = visibleKeyPoints.map((k) => {
          const xScaled = k.x * xFactor;
          const frac = (xScaled - xMin) / xSpan;
          if (frac < 0.14) return 'top right';
          if (frac > 0.86) return 'top left';
          return 'top center';
        });
        traces.push({
          type: 'scatter',
          mode: 'markers+text',
          name: 'Key Extrema',
          x: visibleKeyPoints.map((k) => k.x * xFactor),
          y: visibleKeyPoints.map((k) => {
            const matchedTrace = chart.traces.find((t) => t.id === k.traceId);
            const scale = matchedTrace?.yaxis === 'y2' ? 1 : yFactor;
            return k.y * scale;
          }),
          text: visibleKeyPoints.map((k) => k.label),
          textposition: textPositions as unknown as 'top center',
          textfont: { color: '#E8E9EC', size: 10, family: 'JetBrains Mono, monospace' },
          marker: {
            size: 8,
            color: visibleKeyPoints.map((k) => k.color || '#F59E0B'),
            line: { color: '#1B1C20', width: 1.5 },
          },
          hovertemplate: `%{text}<br>x = %{x:.4g} ${effectiveXUnit}<extra></extra>`,
        } as Plotly.Data);
      }
    }

    return traces;
  }, [chart, visibleTraceIds, xFactor, yFactor, effectiveXUnit]);

  useEffect(() => {
    const el = plotRef.current;
    if (!el) return;

    const layout: Partial<Plotly.Layout> = {
      autosize: true,
      margin: { l: 54, r: hasY2 ? 56 : 22, t: 26, b: 44 },
      paper_bgcolor: '#1B1C20',
      plot_bgcolor: '#1B1C20',
      font: { color: '#E8E9EC', family: 'JetBrains Mono, monospace', size: 11 },
      hovermode: 'x unified',
      showlegend: false,
      dragmode: dragMode,
      hoverlabel: {
        bgcolor: '#202226',
        bordercolor: '#3F424A',
        font: { color: '#E8E9EC', family: 'JetBrains Mono, monospace', size: 11 },
      },
      xaxis: {
        title: { text: effectiveXUnit ? `${chart.xLabel} (${effectiveXUnit})` : chart.xLabel, font: { size: 11, color: '#92959D' } },
        type: logX ? 'log' : 'linear',
        showgrid: gridEnabled,
        gridcolor: '#303238',
        zerolinecolor: '#3F424A',
        showspikes: true,
        spikecolor: '#1685F8',
        spikethickness: 1,
        spikedash: 'dot',
        spikemode: 'across',
      },
      yaxis: {
        title: { text: activeYScale?.unit ? `${chart.yLabel} (${activeYScale.unit})` : chart.yLabel, font: { size: 11, color: '#92959D' } },
        showgrid: gridEnabled,
        gridcolor: '#303238',
        zerolinecolor: '#3F424A',
        showspikes: true,
        spikecolor: '#1685F8',
        spikethickness: 1,
        spikedash: 'dot',
      },
      ...(hasY2
        ? {
            yaxis2: {
              title: {
                text:
                  chart.y2Unit && chart.y2Label && !chart.y2Label.includes(`(${chart.y2Unit})`)
                    ? `${chart.y2Label} (${chart.y2Unit})`
                    : chart.y2Label,
                font: { size: 11, color: '#22C55E' },
              },
              overlaying: 'y',
              side: 'right',
              showgrid: false,
              zeroline: false,
              tickfont: { color: '#22C55E' },
            },
          }
        : {}),
    };

    Plotly.react(el, plotlyData, layout, {
      responsive: true,
      displayModeBar: false,
      displaylogo: false,
    });

    const handleHover = (evt: { points?: Array<{ x?: number; y?: number; data?: { name?: string; line?: { color?: string } } }> }) => {
      if (!evt?.points?.length) return;
      const xVal = Number(evt.points[0].x);
      if (!Number.isFinite(xVal)) return;
      const pts = evt.points
        .filter((p) => p.data?.name && p.data.name !== 'Key Extrema')
        .map((p) => {
          const orig = chart.traces.find((t) => t.name === p.data?.name);
          return {
            name: p.data?.name || '',
            y: Number(p.y),
            unit: orig?.unitLabel || '',
            color: p.data?.line?.color || '#1685F8',
          };
        });
      if (pts.length > 0) {
        setHoverInfo({ x: xVal, points: pts });
      }
    };

    const handleUnhover = () => setHoverInfo(null);

    const plotlyEl = el as unknown as {
      on?: (ev: string, fn: (e: never) => void) => void;
      removeAllListeners?: (ev: string) => void;
    };
    plotlyEl.removeAllListeners?.('plotly_hover');
    plotlyEl.removeAllListeners?.('plotly_unhover');
    plotlyEl.on?.('plotly_hover', handleHover as (e: never) => void);
    plotlyEl.on?.('plotly_unhover', handleUnhover);

    return () => {
      plotlyEl.removeAllListeners?.('plotly_hover');
      plotlyEl.removeAllListeners?.('plotly_unhover');
    };
  }, [plotlyData, chart, gridEnabled, dragMode, logX, hasY2, effectiveXUnit, activeYScale]);

  const handleZoom = (factor: number) => {
    const el = plotRef.current;
    if (!el) return;
    const fl = (el as unknown as { _fullLayout?: Record<string, { range?: [number, number] }> })._fullLayout;
    if (fl?.xaxis?.range && fl?.yaxis?.range) {
      const [x0, x1] = fl.xaxis.range;
      const [y0, y1] = fl.yaxis.range;
      const xm = (x0 + x1) / 2;
      const ym = (y0 + y1) / 2;
      const xh = ((x1 - x0) / 2) * factor;
      const yh = ((y1 - y0) / 2) * factor;
      Plotly.relayout(el, {
        'xaxis.range': [xm - xh, xm + xh],
        'yaxis.range': [ym - yh, ym + yh],
      } as Partial<Plotly.Layout>);
    }
  };

  const handleReset = () => {
    const el = plotRef.current;
    if (!el) return;
    Plotly.relayout(el, {
      'xaxis.autorange': true,
      'yaxis.autorange': true,
      ...(hasY2 ? { 'yaxis2.autorange': true } : {}),
    } as Partial<Plotly.Layout>);
  };

  const handleExportPng = async () => {
    if (!plotRef.current) return;
    try {
      await Plotly.downloadImage(plotRef.current, {
        format: 'png',
        filename: 'mac-tensor-engineering-plot',
        width: 1280,
        height: 760,
      });
    } catch {}
  };

  const toggleTrace = (id: string) => {
    setVisibleTraceIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        if (next.size > 1) next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  return (
    <div className="cad-panel rounded-lg overflow-hidden flex flex-col" data-testid="engineering-chart-card">
      {/* Chart Toolbar */}
      <div className="px-3.5 py-2 cad-panel-header flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs font-semibold text-[#E8E9EC] truncate">{chart.title}</div>

        <div className="flex flex-wrap items-center gap-1.5">
          {chart.scaleOptions?.xScales && chart.scaleOptions.xScales.length > 1 && (
            <CustomSelect
              ariaLabel="X axis scale"
              value={String(xScaleIdx)}
              options={chart.scaleOptions.xScales.map((s, idx) => ({ value: String(idx), label: `X: ${s.label}` }))}
              onChange={(v) => setXScaleIdx(Number(v))}
              className="py-1 text-[11px]"
              align="right"
            />
          )}

          {chart.scaleOptions?.yScales && chart.scaleOptions.yScales.length > 1 && (
            <CustomSelect
              ariaLabel="Y axis scale"
              value={String(yScaleIdx)}
              options={chart.scaleOptions.yScales.map((s, idx) => ({ value: String(idx), label: `Y: ${s.label}` }))}
              onChange={(v) => setYScaleIdx(Number(v))}
              className="py-1 text-[11px]"
              align="right"
            />
          )}

          {chart.scaleOptions?.allowLogX && (
            <button
              type="button"
              onClick={() => setLogX((v) => !v)}
              aria-pressed={logX}
              className={`px-2 py-1 rounded-md border text-[11px] font-medium transition-colors whitespace-nowrap ${
                logX
                  ? 'border-[rgba(22,133,248,0.45)] bg-[rgba(22,133,248,0.14)] text-[#1685F8]'
                  : 'cad-btn-secondary text-[#92959D] hover:text-[#E8E9EC]'
              }`}
            >
              {logX ? 'Log X' : 'Linear X'}
            </button>
          )}

          <div className="inline-flex items-center rounded-md border border-[#303238] bg-[#1B1C20] p-0.5 gap-0.5">
            <button
              type="button"
              onClick={() => setDragMode('pan')}
              aria-label="Pan chart"
              aria-pressed={dragMode === 'pan'}
              data-tooltip="Pan chart"
              className={`w-6 h-6 inline-flex items-center justify-center rounded transition-colors ${
                dragMode === 'pan' ? 'bg-[#1685F8] text-white' : 'text-[#92959D] hover:text-[#E8E9EC]'
              }`}
            >
              <Hand className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setDragMode('zoom')}
              aria-label="Box zoom chart"
              aria-pressed={dragMode === 'zoom'}
              data-tooltip="Box zoom"
              className={`w-6 h-6 inline-flex items-center justify-center rounded transition-colors ${
                dragMode === 'zoom' ? 'bg-[#1685F8] text-white' : 'text-[#92959D] hover:text-[#E8E9EC]'
              }`}
            >
              <ScanSearch className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => handleZoom(0.65)}
            aria-label="Zoom in"
            data-tooltip="Zoom in"
            className="w-7 h-7 inline-flex items-center justify-center rounded-md cad-btn-secondary text-[#92959D] hover:text-[#E8E9EC]"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => handleZoom(1.5)}
            aria-label="Zoom out"
            data-tooltip="Zoom out"
            className="w-7 h-7 inline-flex items-center justify-center rounded-md cad-btn-secondary text-[#92959D] hover:text-[#E8E9EC]"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setGridEnabled((v) => !v)}
            aria-label="Toggle grid"
            aria-pressed={gridEnabled}
            data-tooltip="Toggle grid"
            className={`w-7 h-7 inline-flex items-center justify-center rounded-md border transition-colors ${
              gridEnabled
                ? 'border-[rgba(22,133,248,0.45)] bg-[rgba(22,133,248,0.14)] text-[#1685F8]'
                : 'cad-btn-secondary text-[#92959D]'
            }`}
          >
            <Grid3X3 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={handleReset}
            aria-label="Reset chart view"
            data-tooltip="Reset zoom"
            className="w-7 h-7 inline-flex items-center justify-center rounded-md cad-btn-secondary text-[#92959D] hover:text-[#E8E9EC]"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={handleExportPng}
            aria-label="Export PNG"
            data-tooltip="Export chart PNG"
            className="w-7 h-7 inline-flex items-center justify-center rounded-md cad-btn-secondary text-[#1685F8]"
          >
            <Download className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Curve Visibility Toggles & Live Coordinate Readout */}
      <div className="px-3.5 py-2 bg-[#202226]/70 border-b border-[#303238] flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <div className="flex flex-wrap items-center gap-2">
          {chart.traces.map((tr) => {
            const active = visibleTraceIds.has(tr.id);
            return (
              <button
                key={tr.id}
                type="button"
                onClick={() => toggleTrace(tr.id)}
                aria-pressed={active}
                className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border transition-colors ${
                  active
                    ? 'bg-[#25272C] border-[#3F424A] text-[#E8E9EC]'
                    : 'bg-[#1B1C20] border-[#303238] text-[#666971]'
                }`}
              >
                <span
                  className="w-2.5 h-0.5 rounded-sm shrink-0"
                  style={{ backgroundColor: active ? tr.color : '#3F424A' }}
                />
                <span>{tr.name}</span>
              </button>
            );
          })}
        </div>

        <div className="inline-flex items-center gap-2 font-math-mono text-[#92959D] tabular-nums" data-testid="chart-coordinate-hud">
          <Crosshair className="w-3 h-3 text-[#1685F8] shrink-0" />
          {hoverInfo ? (
            <span className="text-[#E8E9EC]">
              x={fmtEng(hoverInfo.x, 4)} {effectiveXUnit}
              {hoverInfo.points.map((pt, idx) => (
                <span key={idx} className="ml-2" style={{ color: pt.color }}>
                  {pt.name.split(' ')[0]}={fmtEng(pt.y, 4)} {pt.unit}
                </span>
              ))}
            </span>
          ) : (
            <span>Hover curve to inspect exact coordinates</span>
          )}
        </div>
      </div>

      {/* Plotly Canvas */}
      <div className="w-full p-2 bg-[#1B1C20]">
        <div ref={plotRef} className="w-full h-[300px]" data-testid="engineering-plotly-container" />
      </div>
    </div>
  );
};
