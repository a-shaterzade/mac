import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Check, ChevronDown, ChevronUp, Copy } from 'lucide-react';
import { buildCalculationTraceFromResult } from '../math_engine/calculationTrace';
import { FunctionOpParams, ParsedFunctionDefinition } from '../math_engine/functionDef';
import { toLatexSafe, toMathDisplay } from '../math_engine/normalizer';
import { MathResult, OperationOption, AnswerMode } from '../math_engine/types';
import { CustomSelect } from './CustomSelect';
import { FunctionOperationsPanel } from './FunctionOperationsPanel';
import { KatexFormula } from './KatexFormula';
import { SolutionTracePanel } from './SolutionTracePanel';

const CONCEPT_STYLES: Record<string, string> = {
  algebra: 'text-[#8EC5FF] bg-[#1685F8]/12 border-[#1685F8]/32',
  calculus: 'text-[#FCD34D] bg-[#F59E0B]/12 border-[#F59E0B]/32',
  linear: 'text-[#86EFAC] bg-[#22C55E]/12 border-[#22C55E]/32',
  trigonometry: 'text-[#B4B7C0] bg-[#25272C] border-[#3F424A]',
  geometry: 'text-[#E8E9EC] bg-[#25272C] border-[#3F424A]',
  statistics: 'text-[#8EC5FF] bg-[#1685F8]/12 border-[#1685F8]/32',
  complex: 'text-[#FCA5A5] bg-[#EF4444]/12 border-[#EF4444]/32',
  sequences: 'text-[#86EFAC] bg-[#22C55E]/12 border-[#22C55E]/32',
  units: 'text-[#B4B7C0] bg-[#25272C] border-[#3F424A]',
};

interface ResultPanelProps {
  result: MathResult | null;
  availableOps: OperationOption[];
  selectedOp: string;
  errorMessage: string | null;
  unitMode: 'auto' | 'custom';
  customUnit: string;
  answerMode?: AnswerMode;
  showConcepts?: boolean;
  showSolution?: boolean;
  compactDensity?: boolean;
  onSelectOp: (opId: string) => void;
  onChangeUnitMode: (mode: 'auto' | 'custom') => void;
  onApplyCustomUnit: (unitStr: string) => void;
  onCopyAnswer: () => void;
  onCopyDecimal?: () => void;
  onViewInGraph?: () => void;
  onCopyText?: (text: string, label?: string) => void;
  copiedAnswer: boolean;
  copiedDecimal?: boolean;
  activeFunctionDef?: ParsedFunctionDefinition | null;
  onExecuteFunctionOp?: (opId: string, params: FunctionOpParams) => void;
}

export const ResultPanel: React.FC<ResultPanelProps> = ({
  result,
  availableOps,
  selectedOp,
  errorMessage,
  unitMode,
  customUnit,
  answerMode = 'auto',
  showConcepts = true,
  showSolution = true,
  compactDensity = false,
  onSelectOp,
  onChangeUnitMode,
  onApplyCustomUnit,
  onCopyAnswer,
  onCopyDecimal,
  onViewInGraph,
  onCopyText,
  copiedAnswer,
  copiedDecimal = false,
  activeFunctionDef = null,
  onExecuteFunctionOp,
}) => {
  const [breakdownExpanded, setBreakdownExpanded] = useState(true);
  const [showDecimalInAuto, setShowDecimalInAuto] = useState(false);
  const [unitDraft, setUnitDraft] = useState(customUnit);

  useEffect(() => {
    setUnitDraft(customUnit);
  }, [customUnit]);

  useEffect(() => {
    setShowDecimalInAuto(answerMode === 'both');
  }, [answerMode, result?.final_answer]);

  const calculationTrace = useMemo(() => {
    if (!result) return null;
    return result.trace || buildCalculationTraceFromResult(result);
  }, [result]);

  const decimalCandidate = result?.decimal_answer || result?.approximate_answer;
  const hasDistinctDecimal = Boolean(
    decimalCandidate &&
    result?.final_display &&
    decimalCandidate.replace(/\s+/g, '') !== result.final_display.replace(/\s+/g, '')
  );
  const resultKind = result?.result_kind || (result?.is_exact ? 'exact' : 'approximate');
  const exactnessBadge = result
    ? resultKind === 'exact'
      ? { label: 'Exact', cls: 'text-[#86EFAC] bg-[#22C55E]/12 border-[#22C55E]/35' }
      : resultKind === 'decimal'
      ? { label: 'Decimal', cls: 'text-[#8EC5FF] bg-[#1685F8]/12 border-[#1685F8]/35' }
      : { label: 'Approximate', cls: 'text-[#FCD34D] bg-[#F59E0B]/12 border-[#F59E0B]/35' }
    : null;
  const showDecimalRow = Boolean(
    hasDistinctDecimal &&
    (answerMode === 'both' || showDecimalInAuto)
  );

  return (
    <aside className="w-full xl:w-[35%] xl:min-w-[350px] xl:max-w-[520px] shrink-0 xl:sticky xl:top-[76px] xl:max-h-[calc(100vh-92px)] flex flex-col">
      <section className="cad-panel flex flex-col min-h-0 flex-1 overflow-hidden">
        <div className="min-h-[44px] cad-panel-header px-3.5 py-2 flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold tracking-[0.08em] uppercase text-[#B4B7C0] truncate">
            {result ? result.problem_type_label : 'ANALYSIS & SOLUTION'}
          </span>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              data-testid="copy-symbolic-btn"
              onClick={onCopyAnswer}
              disabled={!result?.final_display}
              className="px-2 py-1 cad-btn-secondary text-[11px] font-medium inline-flex items-center gap-1 disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
              title="Copy Symbolic Result"
            >
              {copiedAnswer ? <Check className="w-3 h-3 text-[#22C55E]" /> : <Copy className="w-3 h-3" />}
              <span>{copiedAnswer ? 'Copied' : hasDistinctDecimal ? 'Copy Symbolic' : 'Copy'}</span>
            </button>
            {hasDistinctDecimal && onCopyDecimal && (
              <button
                type="button"
                data-testid="copy-decimal-btn"
                onClick={onCopyDecimal}
                className="px-2 py-1 cad-btn-secondary text-[11px] font-medium inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                title="Copy Decimal Approximation"
              >
                {copiedDecimal ? <Check className="w-3 h-3 text-[#22C55E]" /> : <Copy className="w-3 h-3 text-[#1685F8]" />}
                <span>{copiedDecimal ? 'Copied' : 'Copy Decimal'}</span>
              </button>
            )}
          </div>
        </div>

        <div className={`${compactDensity ? 'p-3 gap-3' : 'p-4 gap-4'} flex flex-col overflow-y-auto`}>
          {/* Operations Section */}
          <div className="flex flex-col gap-2">
            <h2 className="text-[10.5px] font-semibold tracking-[0.08em] uppercase text-[#92959D] pb-1.5 border-b border-[#303238]">
              Operations
            </h2>
            <div className={`cad-well ${compactDensity ? 'p-2' : 'p-2.5'} flex flex-col gap-2`}>
              {result?.problem_type === 'function_definition' && activeFunctionDef && onExecuteFunctionOp ? (
                <FunctionOperationsPanel
                  activeFunctionDef={activeFunctionDef}
                  activeOpId={selectedOp}
                  onExecuteOp={onExecuteFunctionOp}
                  compactDensity={compactDensity}
                />
              ) : (
                <div className="flex flex-wrap gap-1.5" data-testid="operations-bar">
                  {availableOps.map((op) => {
                    const isActive = op.id === selectedOp;
                    return (
                      <button
                        key={op.id}
                        type="button"
                        data-tooltip={op.description}
                        onClick={() => onSelectOp(op.id)}
                        className={`px-2.5 py-1 rounded-[6px] text-xs border transition-colors whitespace-nowrap ${
                          isActive
                            ? 'bg-[#1685F8]/18 border-[#1685F8] text-[#FFFFFF] font-semibold'
                            : 'bg-[#25272C] border-[#303238] text-[#E8E9EC] hover:bg-[#2C2F36] hover:border-[#3F424A]'
                        }`}
                      >
                        {op.label}
                      </button>
                    );
                  })}
                </div>
              )}
              {errorMessage && (
                <div
                  role="alert"
                  data-testid="error-notice"
                  className="bg-[#EF4444]/12 border border-[#EF4444]/35 text-[#FCA5A5] rounded-[8px] px-3 py-2 text-xs flex items-start gap-2"
                >
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[#EF4444]" />
                  <span>{errorMessage}</span>
                </div>
              )}
            </div>
          </div>

          {/* Result Output Section */}
          <div className="flex flex-col gap-2">
            <h2 className="text-[10.5px] font-semibold tracking-[0.08em] uppercase text-[#92959D] pb-1.5 border-b border-[#303238]">
              Result Output
            </h2>
            <div
              data-testid="result-output-box"
              className={`bg-[#1B1C20] border border-[#3F424A] rounded-[10px] ${
                compactDensity ? 'p-3 gap-2' : 'p-4 gap-3'
              } flex flex-col`}
            >
              {result ? (
                <>
                  <div className="text-[11px] font-medium text-[#B4B7C0] flex items-center justify-between gap-2">
                    <span>{result.problem_type_label}</span>
                    {exactnessBadge && (
                      <span
                        data-testid="result-exactness-badge"
                        className={`text-[10px] font-semibold uppercase tracking-[0.06em] px-2 py-0.5 rounded-[5px] border shrink-0 ${exactnessBadge.cls}`}
                      >
                        {exactnessBadge.label}
                      </span>
                    )}
                  </div>

                  {(result.latex_expression || result.original_expression) && (
                    <div
                      dir="ltr"
                      data-testid="result-input-expression"
                      className="text-[13.5px] text-[#B4B7C0] overflow-x-auto pb-1.5 border-b border-[#303238]/70"
                    >
                      <KatexFormula
                        latex={
                          result.problem_type === 'function_definition' && result.latex_expression
                            ? result.latex_expression
                            : toLatexSafe(result.original_expression) || result.latex_expression
                        }
                        fallback={toMathDisplay(result.display_expression || result.original_expression)}
                      />
                    </div>
                  )}

                  <div
                    dir="ltr"
                    data-testid="final-answer-display"
                    className="text-lg font-math-mono text-[#E8E9EC] overflow-x-auto py-1 flex flex-wrap items-baseline gap-2"
                  >
                    <KatexFormula
                      latex={result.final_latex || toLatexSafe(result.final_display)}
                      fallback={result.final_display}
                    />
                    {result.degree_equivalent && (
                      <span
                        data-testid="degree-equivalent-display"
                        className="text-sm font-math-mono text-[#22C55E]"
                      >
                        = {result.degree_equivalent}
                      </span>
                    )}
                  </div>

                  {hasDistinctDecimal && answerMode !== 'decimal' && (
                    <div className="flex flex-wrap items-center gap-2">
                      {answerMode !== 'both' && (
                        <button
                          type="button"
                          data-testid="toggle-decimal-btn"
                          onClick={() => setShowDecimalInAuto((v) => !v)}
                          className="text-[11px] font-medium text-[#8EC5FF] hover:text-[#FFFFFF] underline underline-offset-2 decoration-[#1685F8]/50 cursor-pointer transition-colors"
                        >
                          {showDecimalInAuto ? 'Hide decimal' : 'Show decimal'}
                        </button>
                      )}
                      {showDecimalRow && decimalCandidate && (
                        <span
                          data-testid="decimal-approx-display"
                          className="font-math-mono text-xs text-[#1685F8]"
                        >
                          ≈ {toMathDisplay(decimalCandidate)}
                        </span>
                      )}
                    </div>
                  )}

                  {(result.fraction_answer || result.final_display.length > 36) && (
                    <div
                      data-testid="secondary-answer-display"
                      className="font-math-mono text-xs text-[#B4B7C0] break-words flex flex-wrap items-center gap-x-3 gap-y-1"
                    >
                      {result.final_display.length > 36 && <span>{toMathDisplay(result.final_display)}</span>}
                      {result.fraction_answer && (
                        <span className="text-[#22C55E]">
                          Fraction: {toMathDisplay(result.fraction_answer)}
                        </span>
                      )}
                    </div>
                  )}

                  {result.verification && (
                    <div className="text-[11.5px] text-[#86EFAC] bg-[#22C55E]/10 border border-[#22C55E]/28 rounded-[7px] px-3 py-1.5">
                      {toMathDisplay(result.verification)}
                    </div>
                  )}

                  {result.unit_info && (
                    <div
                      data-testid="unit-output-controls"
                      className="pt-2.5 border-t border-[#303238] flex flex-col gap-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold text-[#92959D]">
                          Output Unit ·{' '}
                          <span className="text-[#B4B7C0]">{result.unit_info.dimensionLabel}</span>
                        </span>
                        <div className="inline-flex rounded-[6px] border border-[#303238] bg-[#202226] p-0.5">
                          <button
                            type="button"
                            data-testid="unit-mode-auto"
                            onClick={() => onChangeUnitMode('auto')}
                            className={`px-2 py-0.5 rounded-[5px] text-[11px] font-semibold transition-colors whitespace-nowrap ${
                              unitMode === 'auto'
                                ? 'bg-[#1685F8] text-[#FFFFFF]'
                                : 'text-[#92959D] hover:text-[#E8E9EC]'
                            }`}
                          >
                            Auto Unit
                          </button>
                          <button
                            type="button"
                            data-testid="unit-mode-custom"
                            onClick={() => onChangeUnitMode('custom')}
                            className={`px-2 py-0.5 rounded-[5px] text-[11px] font-semibold transition-colors whitespace-nowrap ${
                              unitMode === 'custom'
                                ? 'bg-[#1685F8] text-[#FFFFFF]'
                                : 'text-[#92959D] hover:text-[#E8E9EC]'
                            }`}
                          >
                            Custom Unit
                          </button>
                        </div>
                      </div>

                      {unitMode === 'custom' && (
                        <div className="flex flex-col gap-2 bg-[#202226] border border-[#303238] rounded-[8px] p-2.5">
                          {result.unit_info.compatibleUnits.length > 0 && (
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[11px] text-[#92959D] shrink-0">Target:</span>
                              <CustomSelect
                                ariaLabel="Select target output unit"
                                testId="select-target-unit"
                                value={result.unit_info.selectedUnit}
                                options={result.unit_info.compatibleUnits.map((u) => ({
                                  value: u.unitId,
                                  label: u.label,
                                }))}
                                onChange={(val) => {
                                  setUnitDraft(val);
                                  onApplyCustomUnit(val);
                                }}
                                className="min-w-[130px] py-1"
                                align="right"
                              />
                            </div>
                          )}

                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              if (unitDraft.trim()) onApplyCustomUnit(unitDraft.trim());
                            }}
                            className="flex items-center gap-1.5"
                          >
                            <input
                              type="text"
                              value={unitDraft}
                              onChange={(e) => setUnitDraft(e.target.value)}
                              placeholder="Custom unit (e.g. km/h, mph, °C)"
                              aria-label="Custom output unit"
                              data-testid="custom-unit-input"
                              className="flex-1 min-w-0 cad-input px-2.5 py-1 text-xs font-math-mono"
                            />
                            <button
                              type="submit"
                              data-testid="custom-unit-apply"
                              className="px-2.5 py-1 rounded-[6px] border border-[#1685F8]/45 bg-[#1685F8]/14 hover:bg-[#1685F8]/24 text-[#FFFFFF] text-xs font-semibold whitespace-nowrap shrink-0 transition-colors"
                            >
                              Apply
                            </button>
                          </form>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Integrated Educational Solution Trace (controlled by Settings → Show Solution) */}
                  {showSolution && calculationTrace && (
                    <div
                      data-testid="solution-section"
                      className="pt-2.5 border-t border-[#303238] flex flex-col gap-2"
                    >
                      <button
                        type="button"
                        onClick={() => setBreakdownExpanded((v) => !v)}
                        aria-expanded={breakdownExpanded}
                        className="flex items-center justify-between text-xs font-semibold text-[#92959D] hover:text-[#E8E9EC] transition-colors"
                      >
                        <span>
                          Solution ({calculationTrace.steps.length})
                        </span>
                        {breakdownExpanded ? (
                          <ChevronUp className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5" />
                        )}
                      </button>

                      {breakdownExpanded && (
                        <div data-testid="integrated-solution-breakdown">
                          <SolutionTracePanel
                            trace={calculationTrace}
                            compactDensity={compactDensity}
                            onViewInGraph={onViewInGraph}
                            onCopyText={onCopyText}
                          />
                        </div>
                      )}
                    </div>
                  )}
                </>
              ) : (
                <div className="text-xs text-[#666971] py-3 leading-relaxed">
                  Enter an expression and click COMPUTE to see the symbolic result and solution breakdown.
                </div>
              )}
            </div>
          </div>

          {/* Domain & Extraneous Solution Warnings */}
          {result && result.warnings.length > 0 && (
            <div
              role="note"
              className="bg-[#F59E0B]/12 border border-[#F59E0B]/35 text-[#FCD34D] rounded-[8px] px-3 py-2 text-xs flex flex-col gap-1"
            >
              {result.warnings.map((w, idx) => (
                <div key={idx}>• {toMathDisplay(w)}</div>
              ))}
            </div>
          )}

          {/* Concepts Used Section */}
          {showConcepts && (
            <div className="flex flex-col gap-2" data-testid="panel-concepts-used">
              <h2 className="text-[10.5px] font-semibold tracking-[0.08em] uppercase text-[#92959D] pb-1.5 border-b border-[#303238]">
                Concepts Used
              </h2>
              <div className={`cad-well ${compactDensity ? 'p-2' : 'p-2.5'}`}>
                {result?.concepts?.length ? (
                  <div className="flex flex-wrap gap-1.5">
                    {result.concepts.map((c, idx) => (
                      <span
                        key={`${c.label}-${idx}`}
                        className={`inline-flex items-center px-2 py-0.5 rounded-[5px] border text-[11px] font-medium whitespace-nowrap ${
                          CONCEPT_STYLES[c.category] || CONCEPT_STYLES.algebra
                        }`}
                      >
                        {toMathDisplay(c.label)}
                      </span>
                    ))}
                  </div>
                ) : (
                  <span className="text-xs text-[#666971]">
                    Concepts will appear after computing.
                  </span>
                )}
              </div>
            </div>
          )}
        </div>
      </section>
    </aside>
  );
};
