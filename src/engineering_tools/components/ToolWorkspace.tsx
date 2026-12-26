import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  BookmarkPlus,
  Calculator,
  ChevronDown,
  ChevronRight,
  Copy,
  Info,
  Play,
  RotateCcw,
} from 'lucide-react';
import { CustomSelect } from '../../components/CustomSelect';
import { KatexFormula } from '../../components/KatexFormula';
import { SolutionTracePanel } from '../../components/SolutionTracePanel';
import { AnswerMode, CalculationTrace } from '../../math_engine/types';
import { ENGINEERING_TOOL_CATALOG, getDisciplineMeta, getSubcategoryMeta, getToolMeta } from '../registry';
import { formatResultExport } from '../shared/engineeringCore';
import { generateEngineeringPdfBlob } from '../shared/pdfExport';
import { convertMetricSymbolic } from '../shared/symbolicEngine';
import {
  AnyToolFormState,
  executeEngineeringTool,
  getDefaultToolState,
} from '../shared/toolFormDefaults';
import {
  EngineeringCalculationResult,
  EngineeringToolId,
  SharedEngineeringVariable,
} from '../shared/types';
import {
  DimensionKey,
  formatValueForCalculator,
  UNIT_GROUPS,
} from '../shared/unitBridge';
import { EngineeringChart } from './EngineeringChart';
import { EngineeringSchematicView } from './EngineeringSchematic';
import { ToolInputForm } from './ToolInputForm';

interface ToolWorkspaceProps {
  toolId: EngineeringToolId;
  initialModeId?: string;
  initialFormState?: AnyToolFormState | null;
  initialSymbolicDrafts?: Record<string, string> | null;
  initialResult?: EngineeringCalculationResult | null;
  answerMode?: AnswerMode;
  showSolution?: boolean;
  sharedVariables: SharedEngineeringVariable[];
  onBackToHub: () => void;
  onNavigateDiscipline?: (disciplineId: import('../shared/types').DisciplineId) => void;
  onNavigateSubcategory?: (disciplineId: import('../shared/types').DisciplineId, subcategoryId: string) => void;
  onSelectTool: (id: EngineeringToolId) => void;
  onCalculated: (result: EngineeringCalculationResult, formState: AnyToolFormState) => void;
  onSendToCalculator: (expr: string, label: string) => void;
  onSaveToHistory: (
    result: EngineeringCalculationResult,
    formState: AnyToolFormState,
    symbolicDrafts?: Record<string, string>
  ) => Promise<void>;
  onCopyText: (text: string, label?: string) => void;
}

export const ToolWorkspace: React.FC<ToolWorkspaceProps> = ({
  toolId,
  initialModeId,
  initialFormState,
  initialSymbolicDrafts,
  initialResult,
  answerMode = 'auto',
  showSolution = true,
  sharedVariables,
  onBackToHub,
  onNavigateDiscipline,
  onNavigateSubcategory,
  onSelectTool,
  onCalculated,
  onSendToCalculator,
  onSaveToHistory,
  onCopyText,
}) => {
  const toolMeta = useMemo(() => getToolMeta(toolId), [toolId]);
  const discMeta = useMemo(() => getDisciplineMeta(toolMeta.discipline), [toolMeta.discipline]);
  const subMeta = useMemo(() => getSubcategoryMeta(toolMeta.subcategory), [toolMeta.subcategory]);

  const [modeId, setModeId] = useState<string>(
    initialModeId || toolMeta.modes[0]?.id || ''
  );
  const [formState, setFormState] = useState<AnyToolFormState>(
    () => initialFormState || getDefaultToolState(toolId)
  );
  const [result, setResult] = useState<EngineeringCalculationResult | null>(
    initialResult || null
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [stepsExpanded, setStepsExpanded] = useState<boolean>(true);
  const [primaryUnitOverride, setPrimaryUnitOverride] = useState<string>('');
  const [savingHistory, setSavingHistory] = useState<boolean>(false);
  const [symbolicDrafts, setSymbolicDrafts] = useState<Record<string, string>>(
    () => initialSymbolicDrafts || {}
  );
  const [symbolicErrors, setSymbolicErrors] = useState<Record<string, string>>({});

  const handleSymbolicDraftChange = useCallback((fieldKey: string, raw: string | null) => {
    setSymbolicDrafts((prev) => {
      const next = { ...prev };
      if (raw === null) delete next[fieldKey];
      else next[fieldKey] = raw;
      return next;
    });
  }, []);

  const handleSymbolicErrorChange = useCallback((fieldKey: string, error: string | null) => {
    setSymbolicErrors((prev) => {
      const next = { ...prev };
      if (error === null) delete next[fieldKey];
      else next[fieldKey] = error;
      return next;
    });
  }, []);

  // Sync whenever toolId changes cleanly or history item restores
  useEffect(() => {
    const nextMeta = getToolMeta(toolId);
    const targetMode =
      initialModeId && nextMeta.modes.some((m) => m.id === initialModeId)
        ? initialModeId
        : nextMeta.modes[0]?.id || '';
    const nextState = initialFormState || getDefaultToolState(toolId);

    setModeId(targetMode);
    setFormState(nextState);
    setSymbolicDrafts(initialSymbolicDrafts || {});
    setSymbolicErrors({});
    setErrorMsg(null);
    setPrimaryUnitOverride('');
    setResult(initialResult || null);
  }, [toolId, initialModeId, initialFormState, initialSymbolicDrafts, initialResult]);

  const activeMode = useMemo(
    () => toolMeta.modes.find((m) => m.id === modeId) || toolMeta.modes[0],
    [toolMeta, modeId]
  );

  const handleCalculate = () => {
    setErrorMsg(null);
    setPrimaryUnitOverride('');
    const activeErrs = Object.values(symbolicErrors).filter(Boolean);
    if (activeErrs.length > 0) {
      setErrorMsg(activeErrs[0]);
      return;
    }
    try {
      const res = executeEngineeringTool(toolId, modeId, formState, symbolicDrafts);
      setResult(res);
      onCalculated(res, formState);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Invalid engineering inputs.');
    }
  };

  const handleReset = () => {
    const defState = getDefaultToolState(toolId);
    const defMode = toolMeta.modes[0]?.id || '';
    setModeId(defMode);
    setFormState(defState);
    setSymbolicDrafts({});
    setSymbolicErrors({});
    setPrimaryUnitOverride('');
    setErrorMsg(null);
    setResult(null);
  };

  // Compute live converted primary value preserving exact symbolic form
  const convertedPrimary = useMemo(() => {
    if (!result) return null;
    return convertMetricSymbolic(result.primaryMetric, primaryUnitOverride);
  }, [result, primaryUnitOverride]);

  const primaryUnitOptions = useMemo(() => {
    const dk = result?.primaryMetric.dimensionKey as DimensionKey | undefined;
    if (!dk || !UNIT_GROUPS[dk] || UNIT_GROUPS[dk].length <= 1) return null;
    return UNIT_GROUPS[dk];
  }, [result]);

  const hasExactPrimary = Boolean(convertedPrimary?.isExact && convertedPrimary?.symbolicFormatted);
  const primarySym = convertedPrimary?.symbolicFormatted || '';
  const primaryNum = convertedPrimary?.numericFormatted || convertedPrimary?.formatted || '';
  const primaryDistinct = hasExactPrimary && primarySym.trim() !== primaryNum.trim();

  const buildEffectiveExportResult = (): EngineeringCalculationResult | null => {
    if (!result) return null;
    if (!convertedPrimary) return result;
    return {
      ...result,
      primaryMetric: {
        ...result.primaryMetric,
        value: convertedPrimary.value,
        unitId: convertedPrimary.unitId,
        unitLabel: convertedPrimary.unitLabel,
        formatted: convertedPrimary.formatted,
        symbolicValue: convertedPrimary.symbolicValue,
        symbolicFormatted: convertedPrimary.symbolicFormatted,
        numericFormatted: convertedPrimary.numericFormatted,
        isExact: convertedPrimary.isExact,
        exactnessKind: convertedPrimary.exactnessKind,
      },
    };
  };

  return (
    <div className="flex-1 flex flex-col gap-4 p-3.5 sm:p-4 max-w-[1600px] w-full mx-auto" data-testid={`tool-workspace-${toolId}`}>
      {/* Breadcrumb & Tool Header */}
      <div className="cad-panel px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 min-w-0">
          <button
            type="button"
            data-testid="back-to-hub-btn"
            onClick={() => {
              if (subMeta && onNavigateSubcategory) {
                onNavigateSubcategory(toolMeta.discipline, subMeta.id);
              } else {
                onBackToHub();
              }
            }}
            className="px-2.5 py-1.5 cad-btn-secondary text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5 text-[#1685F8]" />
            <span>{subMeta ? subMeta.title : 'Engineering Studio'}</span>
          </button>

          <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1.5 text-xs min-w-0">
            <button
              type="button"
              data-testid="tool-breadcrumb-studio"
              onClick={onBackToHub}
              className="text-[#666971] hover:text-[#E8E9EC] transition-colors hidden sm:inline"
            >
              Engineering Studio
            </button>
            <ChevronRight className="w-3.5 h-3.5 text-[#666971] hidden sm:inline shrink-0" />
            <button
              type="button"
              data-testid="tool-breadcrumb-discipline"
              onClick={() =>
                onNavigateDiscipline ? onNavigateDiscipline(toolMeta.discipline) : onBackToHub()
              }
              className="text-[#666971] hover:text-[#E8E9EC] transition-colors hidden md:inline"
            >
              {discMeta.title}
            </button>
            {subMeta && (
              <>
                <ChevronRight className="w-3.5 h-3.5 text-[#666971] hidden md:inline shrink-0" />
                <button
                  type="button"
                  data-testid="tool-breadcrumb-subcategory"
                  onClick={() =>
                    onNavigateSubcategory
                      ? onNavigateSubcategory(toolMeta.discipline, subMeta.id)
                      : onBackToHub()
                  }
                  className="text-[#92959D] hover:text-[#E8E9EC] transition-colors hidden xl:inline"
                >
                  {subMeta.title}
                </button>
              </>
            )}
            <ChevronRight className="w-3.5 h-3.5 text-[#666971] hidden sm:inline shrink-0" />
            <h1 className="text-[14px] font-semibold text-[#E8E9EC] truncate">{toolMeta.title}</h1>
          </nav>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <CustomSelect
            ariaLabel="Switch engineering tool"
            testId="switch-engineering-tool"
            value={toolId}
            options={ENGINEERING_TOOL_CATALOG.map((t) => ({
              value: t.id,
              label: `${t.title}`,
            }))}
            onChange={(id) => onSelectTool(id as EngineeringToolId)}
            className="py-1.5 max-w-[220px]"
            menuClassName="w-[260px]"
            align="right"
          />

          <button
            type="button"
            data-testid="eng-reset-btn"
            onClick={handleReset}
            className="px-2.5 py-1.5 cad-btn-secondary text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5 text-[#92959D]" />
            <span>Reset</span>
          </button>

          <button
            type="button"
            data-testid="eng-save-history-btn"
            disabled={!result || savingHistory}
            onClick={async () => {
              if (!result) return;
              setSavingHistory(true);
              try {
                const effectiveResult = buildEffectiveExportResult() || result;
                await onSaveToHistory(effectiveResult, formState, symbolicDrafts);
              } finally {
                setSavingHistory(false);
              }
            }}
            className="px-2.5 py-1.5 cad-btn-secondary text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-40"
          >
            <BookmarkPlus className="w-3.5 h-3.5 text-[#22C55E]" />
            <span>Save to History</span>
          </button>

          <button
            type="button"
            data-testid="eng-send-calc-btn"
            disabled={!convertedPrimary}
            onClick={() => {
              if (!convertedPrimary) return;
              const expr = formatValueForCalculator(convertedPrimary.value, convertedPrimary.unitId);
              onSendToCalculator(expr, convertedPrimary.formatted);
            }}
            className="px-2.5 py-1.5 cad-btn-accent text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-40"
          >
            <Calculator className="w-3.5 h-3.5" />
            <span>Send to Calculator</span>
          </button>

          {result && (
            <CustomSelect
              ariaLabel="Export calculation report"
              testId="eng-export-select"
              value=""
              placeholder="Export"
              resetAfterSelect
              align="right"
              className="py-1.5 px-2.5 text-xs"
              options={[
                { value: 'download_pdf', label: 'Download Report (.pdf)' },
                { value: 'download_csv', label: 'Download Data (.csv)' },
                { value: 'download_txt', label: 'Download Report (.txt)' },
                { value: 'download_json', label: 'Download Data (.json)' },
                { value: 'copy_csv', label: 'Copy Data (CSV)' },
                { value: 'copy_txt', label: 'Copy Report (TXT)' },
                { value: 'copy_json', label: 'Copy Data (JSON)' },
              ]}
              onChange={(action) => {
                const effectiveResult = buildEffectiveExportResult() || result;
                if (action === 'download_pdf') {
                  const blob = generateEngineeringPdfBlob(effectiveResult);
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = `mactensor-${effectiveResult.toolId}-${effectiveResult.modeId}.pdf`;
                  document.body.appendChild(a);
                  a.click();
                  a.remove();
                  URL.revokeObjectURL(url);
                  onCopyText(`mactensor-${effectiveResult.toolId}-${effectiveResult.modeId}.pdf`, 'Exported .pdf');
                  return;
                }
                const fmt: 'json' | 'txt' | 'csv' = action.endsWith('json')
                  ? 'json'
                  : action.endsWith('csv')
                  ? 'csv'
                  : 'txt';
                const payload = formatResultExport(effectiveResult, fmt);
                if (action.startsWith('copy_')) {
                  onCopyText(payload, `${fmt.toUpperCase()} copied`);
                  return;
                }
                const mime =
                  fmt === 'json'
                    ? 'application/json'
                    : fmt === 'csv'
                    ? 'text/csv;charset=utf-8'
                    : 'text/plain;charset=utf-8';
                const blob = new Blob([payload], { type: mime });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `mactensor-${effectiveResult.toolId}-${effectiveResult.modeId}.${fmt}`;
                document.body.appendChild(a);
                a.click();
                a.remove();
                URL.revokeObjectURL(url);
                onCopyText(payload, `Exported .${fmt}`);
              }}
            />
          )}
        </div>
      </div>

      {/* Main 2-Column Solver Workspace */}
      <div className="flex flex-col xl:flex-row gap-4 items-start">
        {/* LEFT COLUMN: Inputs, Mode Selector, Governing Equation */}
        <section className="w-full xl:w-[46%] cad-panel overflow-hidden flex flex-col">
          <div className="px-4 py-2.5 cad-panel-header flex flex-col items-start gap-0.5">
            <span className="text-[11px] font-semibold tracking-[0.08em] uppercase text-[#92959D] whitespace-nowrap">
              Parameters &amp; Setup
            </span>
            <span className="text-[11px] text-[#666971] leading-snug">{toolMeta.shortDesc}</span>
          </div>

          <div className="p-4 flex flex-col gap-4">
            {/* Calculation Mode Selector */}
            <div className="flex flex-col gap-1.5">
              <label className="text-[11.5px] font-medium text-[#92959D]">Calculation Mode</label>
              <CustomSelect
                ariaLabel="Calculation Mode"
                testId="eng-mode-select"
                value={modeId}
                options={toolMeta.modes.map((m) => ({
                  value: m.id,
                  label: `${m.label} — ${m.description}`,
                }))}
                onChange={(nextMode) => {
                  setModeId(nextMode);
                  setErrorMsg(null);
                  setPrimaryUnitOverride('');
                  if (result) {
                    try {
                      const res = executeEngineeringTool(toolId, nextMode, formState, symbolicDrafts);
                      setResult(res);
                    } catch {
                      setResult(null);
                    }
                  }
                }}
                className="w-full py-2"
              />
            </div>

            {/* Governing Formula Reference Card */}
            {activeMode && (
              <div className="px-3.5 py-3 cad-well flex flex-col gap-1.5">
                <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#666971]">
                  Governing Formula
                </span>
                <div className="text-sm text-[#E8E9EC] overflow-x-auto py-0.5">
                  <KatexFormula latex={activeMode.formulaLatex} fallback={activeMode.formulaPlain} />
                </div>
              </div>
            )}

            {/* Dynamic Inputs */}
            <ToolInputForm
              toolId={toolId}
              modeId={modeId}
              state={formState}
              onChange={setFormState}
              sharedVariables={sharedVariables}
              symbolicDrafts={symbolicDrafts}
              symbolicErrors={symbolicErrors}
              onSymbolicDraftChange={handleSymbolicDraftChange}
              onSymbolicErrorChange={handleSymbolicErrorChange}
            />

            {/* Calculate CTA */}
            <div className="pt-1 flex items-center gap-2">
              <button
                type="button"
                data-testid="eng-calculate-btn"
                onClick={handleCalculate}
                className="flex-1 h-10 cad-btn-primary text-xs font-semibold tracking-wider uppercase inline-flex items-center justify-center gap-2"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>Calculate</span>
              </button>
            </div>
          </div>
        </section>

        {/* RIGHT COLUMN: Results, Charts, Schematic, Step-by-Step */}
        <section className="w-full xl:flex-1 min-w-0 flex flex-col gap-4">
          {errorMsg && (
            <div
              role="alert"
              data-testid="eng-error-banner"
              className="bg-[#EF4444]/10 border border-[#EF4444]/35 rounded-[12px] px-4 py-3 text-xs text-[#FCA5A5] flex items-start gap-2.5"
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[#EF4444]" />
              <span>{errorMsg}</span>
            </div>
          )}

          {result ? (
            <>
              {/* Warnings */}
              {result.warnings.length > 0 && (
                <div className="bg-[#F59E0B]/10 border border-[#F59E0B]/35 rounded-[12px] px-4 py-3 flex flex-col gap-1.5 text-xs text-[#FCD34D]">
                  {result.warnings.map((w, i) => (
                    <div key={i} className="flex items-start gap-2">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#F59E0B]" />
                      <span>{w}</span>
                    </div>
                  ))}
                </div>
              )}

              {/* Primary + Secondary Results Card */}
              <div className="cad-panel overflow-hidden">
                <div className="px-4 py-2.5 cad-panel-header flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold tracking-[0.08em] uppercase text-[#92959D]">
                    Engineering Output · {result.modeLabel}
                  </span>
                  {primaryUnitOptions && convertedPrimary && (
                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] text-[#666971]">Convert Output:</span>
                      <CustomSelect
                        ariaLabel="Convert primary result unit"
                        testId="eng-output-unit-select"
                        value={convertedPrimary.unitId}
                        options={[...primaryUnitOptions]}
                        onChange={(u) => setPrimaryUnitOverride(u)}
                        className="py-1 font-math-mono text-[11px]"
                        align="right"
                      />
                    </div>
                  )}
                </div>

                <div className="p-4 flex flex-col gap-3.5">
                  {/* Primary Result */}
                  {convertedPrimary && (() => {
                    const showDecimalAsPrimary = answerMode === 'decimal';
                    const showSymbolicPrimary = hasExactPrimary && !showDecimalAsPrimary;
                    const primaryText = showSymbolicPrimary ? primarySym : primaryNum;
                    const copyResultText = showSymbolicPrimary
                      ? primaryDistinct
                        ? `${primarySym} (≈ ${primaryNum})`
                        : primarySym
                      : primaryNum;
                    return (
                      <div
                        data-testid="eng-primary-result"
                        className="bg-gradient-to-br from-[#1B1C20] to-[#132234] border border-[#1685F8]/30 rounded-[12px] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-[11px] tracking-[0.04em] font-medium uppercase text-[#92959D]">
                              {result.primaryMetric.label}
                            </span>
                            {hasExactPrimary ? (
                              <span
                                data-testid="eng-exact-badge"
                                className="text-[10px] font-semibold uppercase tracking-[0.06em] px-1.5 py-0.5 rounded-[4px] bg-[#22C55E]/15 border border-[#22C55E]/35 text-[#4ADE80]"
                              >
                                Exact
                              </span>
                            ) : (
                              <span
                                data-testid="eng-approx-badge"
                                className="text-[10px] font-semibold uppercase tracking-[0.06em] px-1.5 py-0.5 rounded-[4px] bg-[#F59E0B]/12 border border-[#F59E0B]/30 text-[#FCD34D]"
                              >
                                Approximate Result
                              </span>
                            )}
                          </div>

                          {answerMode === 'both' && primaryDistinct ? (
                            <div className="mt-1.5 flex flex-col gap-1.5">
                              <div>
                                <span className="text-[10px] uppercase tracking-[0.06em] text-[#4ADE80] font-semibold">
                                  Symbolic
                                </span>
                                <div
                                  data-testid="eng-primary-exact"
                                  className="font-math-mono text-[24px] leading-tight font-bold text-[#E8E9EC] break-all tabular-nums"
                                >
                                  {primarySym}
                                </div>
                              </div>
                              <div>
                                <span className="text-[10px] uppercase tracking-[0.06em] text-[#92959D] font-semibold">
                                  Numeric
                                </span>
                                <div
                                  data-testid="eng-primary-numeric"
                                  className="font-math-mono text-[15px] leading-tight font-semibold text-[#B4B7C0] break-all tabular-nums"
                                >
                                  {primaryNum}
                                </div>
                              </div>
                            </div>
                          ) : (
                            <>
                              <div
                                data-testid={showSymbolicPrimary ? 'eng-primary-exact' : 'eng-primary-numeric'}
                                className={`font-math-mono text-[26px] leading-tight font-bold mt-1 break-all tabular-nums ${
                                  showSymbolicPrimary ? 'text-[#E8E9EC]' : 'text-[#B4B7C0]'
                                }`}
                              >
                                {primaryText}
                              </div>
                              {showSymbolicPrimary && primaryDistinct && answerMode !== 'exact' && (
                                <div
                                  data-testid="eng-primary-approx"
                                  className="font-math-mono text-xs text-[#92959D] mt-0.5 tabular-nums"
                                >
                                  Approximation: {primaryNum}
                                </div>
                              )}
                              {showSymbolicPrimary && primaryDistinct && answerMode === 'exact' && (
                                <div
                                  data-testid="eng-primary-approx"
                                  className="font-math-mono text-[11px] text-[#666971] mt-0.5 tabular-nums"
                                >
                                  Approximate: {primaryNum}
                                </div>
                              )}
                              {showDecimalAsPrimary && primaryDistinct && (
                                <div
                                  data-testid="eng-primary-exact"
                                  className="font-math-mono text-xs text-[#92959D] mt-0.5 tabular-nums"
                                >
                                  Exact Symbolic: {primarySym}
                                </div>
                              )}
                            </>
                          )}
                        </div>
                        <div className="flex items-center flex-wrap gap-1.5 shrink-0">
                          <button
                            type="button"
                            data-testid="eng-copy-result-btn"
                            onClick={() => onCopyText(copyResultText, 'Result copied')}
                            className="h-8 px-2.5 cad-btn-secondary text-[11px] font-medium inline-flex items-center gap-1 shrink-0"
                          >
                            <Copy className="w-3 h-3 text-[#92959D]" />
                            <span>Copy Result</span>
                          </button>
                          {hasExactPrimary && (
                            <button
                              type="button"
                              data-testid="eng-copy-symbolic-btn"
                              onClick={() => onCopyText(primarySym, 'Symbolic result copied')}
                              className="h-8 px-2.5 cad-btn-accent text-[11px] font-medium inline-flex items-center gap-1 shrink-0"
                            >
                              <Copy className="w-3 h-3" />
                              <span>Copy Symbolic</span>
                            </button>
                          )}
                          <button
                            type="button"
                            data-testid="eng-copy-decimal-btn"
                            onClick={() => onCopyText(primaryNum, 'Decimal value copied')}
                            className="h-8 px-2.5 cad-btn-secondary text-[11px] font-medium inline-flex items-center gap-1 shrink-0"
                          >
                            <Copy className="w-3 h-3 text-[#92959D]" />
                            <span>Copy Decimal</span>
                          </button>
                        </div>
                      </div>
                    );
                  })()}

                  {/* Secondary Metrics Grid */}
                  {result.secondaryMetrics.length > 0 && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 2xl:grid-cols-3 gap-2.5">
                      {result.secondaryMetrics.map((m) => {
                        const mHasExact = Boolean(m.isExact && m.symbolicFormatted);
                        const mSym = m.symbolicFormatted || '';
                        const mNum = m.numericFormatted || m.formatted;
                        const mDistinct = mHasExact && mSym.trim() !== mNum.trim();
                        const mShowSym = mHasExact && answerMode !== 'decimal';
                        return (
                          <div
                            key={m.id}
                            data-testid={`eng-metric-${m.id}`}
                            className="cad-well px-3 py-2.5 flex items-center justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span className="text-[11px] text-[#92959D] truncate">{m.label}</span>
                                {mHasExact && mDistinct && (
                                  <span className="w-1.5 h-1.5 rounded-full bg-[#22C55E] shrink-0" title="Exact symbolic" />
                                )}
                              </div>
                              <div className="font-math-mono text-[12.5px] font-semibold text-[#E8E9EC] truncate mt-0.5 tabular-nums">
                                {mShowSym ? mSym : mNum}
                              </div>
                              {mDistinct && (answerMode === 'both' || answerMode === 'auto' || answerMode === 'decimal') && (
                                <div className="font-math-mono text-[10.5px] text-[#666971] truncate tabular-nums">
                                  {answerMode === 'decimal' ? `Exact: ${mSym}` : `≈ ${mNum}`}
                                </div>
                              )}
                            </div>
                            {m.unitId && Number.isFinite(m.value) && (
                              <button
                                type="button"
                                onClick={() =>
                                  onSendToCalculator(
                                    formatValueForCalculator(m.value, m.unitId),
                                    mShowSym ? mSym : mNum
                                  )
                                }
                                aria-label={`Send ${m.label} to Calculator`}
                                data-tooltip="Send to Calculator"
                                className="w-6 h-6 cad-btn-accent inline-flex items-center justify-center shrink-0"
                              >
                                <Calculator className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              {/* Interactive Plot */}
              {result.chart && <EngineeringChart chart={result.chart} />}

              {/* Technical Schematic */}
              {result.schematic && <EngineeringSchematicView schematic={result.schematic} />}

              {/* Educational Step-by-Step Solution (controlled by Settings → Show Solution) */}
              {showSolution && (
                <div className="cad-panel overflow-hidden" data-testid="eng-solution-section">
                  <button
                    type="button"
                    data-testid="eng-steps-toggle"
                    onClick={() => setStepsExpanded((v) => !v)}
                    className="w-full px-4 py-2.5 cad-panel-header flex items-center justify-between text-[11px] font-semibold tracking-[0.08em] uppercase text-[#92959D] hover:text-[#E8E9EC] transition-colors"
                  >
                    <span>Solution ({result.steps.length})</span>
                    <ChevronDown
                      className={`w-4 h-4 transition-transform ${stepsExpanded ? '' : '-rotate-90'}`}
                    />
                  </button>
                  {stepsExpanded && (
                    <div className="p-3.5" data-testid="eng-steps-list">
                      <SolutionTracePanel
                        testIdPrefix="eng-trace"
                        onCopyText={onCopyText}
                        trace={{
                          originalExpression: result.formulaTitle || toolMeta.title,
                          normalizedExpression: result.formulaPlain || result.modeLabel,
                          problemUnderstanding: `Compute ${result.primaryMetric.label} for ${toolMeta.title}${result.modeLabel ? ` (${result.modeLabel})` : ''}.`,
                          givenInformation: result.formulaPlain ? [`Formula: ${result.formulaPlain}`] : [],
                          requiredResult: `${result.primaryMetric.label}${result.primaryMetric.unitLabel ? ` (${result.primaryMetric.unitLabel})` : ''}`,
                          selectedMethod: result.modeLabel || result.formulaTitle,
                          inputVariables: [],
                          assumptions: result.assumptions || [],
                          steps: result.steps.map((st, idx) => ({
                            step: st.step,
                            title: st.title,
                            rule: st.rule,
                            operation: st.rule,
                            explanation: st.explanation,
                            expression: st.expression,
                            latex: '',
                            unit: result.primaryMetric.unitLabel || undefined,
                            result: idx === result.steps.length - 1 ? result.primaryMetric.formatted : undefined,
                          })),
                          appliedRules: Array.from(new Set(result.steps.map((s) => s.rule).filter(Boolean))),
                          intermediateExpressions: result.steps.slice(0, -1).map((s) => s.expression).filter(Boolean),
                          intermediateValues: [],
                          units: result.primaryMetric.unitLabel || undefined,
                          exactResult: result.primaryMetric.isExact ? (result.primaryMetric.symbolicFormatted || result.primaryMetric.formatted) : undefined,
                          approximateResult: result.primaryMetric.numericFormatted || result.primaryMetric.formatted,
                          isApproximate: !result.primaryMetric.isExact,
                          hasGraphRef: Boolean(result.chart),
                          warnings: result.warnings || [],
                          limitations: result.limitations || [],
                        } satisfies CalculationTrace}
                      />
                    </div>
                  )}
                </div>
              )}

              {/* Model Scope, Assumptions, Limitations & References */}
              {(result.assumptions?.length || result.limitations?.length || result.references?.length) && (
                <div className="cad-panel p-4 flex flex-col gap-2 text-[11.5px] text-[#92959D]">
                  <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-[#E8E9EC] mb-0.5">
                    <Info className="w-3.5 h-3.5 text-[#1685F8]" />
                    <span>Engineering Assumptions, Bounds &amp; Citations</span>
                  </div>
                  {result.assumptions?.map((a, i) => (
                    <div key={`a-${i}`} className="leading-relaxed">• <span className="text-[#E8E9EC] font-medium">Assumption:</span> {a}</div>
                  ))}
                  {result.limitations?.map((l, i) => (
                    <div key={`l-${i}`} className="leading-relaxed">• <span className="text-[#F59E0B] font-medium">Limitation:</span> {l}</div>
                  ))}
                  {result.references?.map((r, i) => (
                    <div key={`r-${i}`} className="leading-relaxed">• <span className="text-[#22C55E] font-medium">Reference:</span> {r}</div>
                  ))}
                </div>
              )}
            </>
          ) : (
            <div data-testid="eng-empty-result" className="cad-panel p-10 text-center flex flex-col items-center justify-center gap-2">
              <div className="w-10 h-10 rounded-[10px] bg-[#1B1C20] border border-[#303238] flex items-center justify-center">
                <Calculator className="w-4 h-4 text-[#666971]" />
              </div>
              <p className="text-xs font-medium text-[#92959D]">Ready to compute</p>
              <p className="text-[11.5px] text-[#666971]">
                Enter parameters on the left and click Calculate.
              </p>
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
