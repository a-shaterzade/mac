import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Copy,
  LineChart,
  ListOrdered,
  Play,
} from 'lucide-react';
import { toLatexSafe, toMathDisplay } from '../math_engine/normalizer';
import { CalculationTrace } from '../math_engine/types';
import { KatexFormula } from './KatexFormula';

interface SolutionTracePanelProps {
  trace: CalculationTrace;
  compactDensity?: boolean;
  onViewInGraph?: () => void;
  onCopyText?: (text: string, label?: string) => void;
  testIdPrefix?: string;
}

export const SolutionTracePanel: React.FC<SolutionTracePanelProps> = ({
  trace,
  compactDensity = false,
  onViewInGraph,
  onCopyText,
  testIdPrefix = 'solution-trace',
}) => {
  const [stepMode, setStepMode] = useState(false);
  const [activeStepIdx, setActiveStepIdx] = useState(0);
  const [expandedSteps, setExpandedSteps] = useState<Record<number, boolean>>({});
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [contextExpanded, setContextExpanded] = useState(true);
  const [showIntermediate, setShowIntermediate] = useState(false);

  const totalSteps = trace.steps.length;

  useEffect(() => {
    setActiveStepIdx(0);
    setExpandedSteps({});
  }, [trace.originalExpression, trace.selectedMethod, totalSteps]);

  const handleCopy = (text: string, key: string, label: string) => {
    if (!text) return;
    if (onCopyText) {
      onCopyText(text, label);
    } else if (navigator.clipboard) {
      navigator.clipboard.writeText(text).catch(() => {});
    }
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1500);
  };

  const toggleStep = (stepNum: number) => {
    setExpandedSteps((prev) => {
      const current = prev[stepNum] !== false;
      return { ...prev, [stepNum]: !current };
    });
  };

  const visibleSteps = stepMode && totalSteps > 0
    ? [trace.steps[Math.min(activeStepIdx, totalSteps - 1)]]
    : trace.steps;

  return (
    <div
      data-testid={`${testIdPrefix}-panel`}
      className={`flex flex-col ${compactDensity ? 'gap-2' : 'gap-2.5'}`}
    >
      {/* Interactive Toolbar: All Steps / Step Mode + Prev/Next + View in Graph */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#303238]">
        <div className="inline-flex items-center rounded-[6px] border border-[#303238] bg-[#1B1C20] p-0.5">
          <button
            type="button"
            data-testid={`${testIdPrefix}-all-steps-btn`}
            onClick={() => setStepMode(false)}
            className={`px-2 py-0.5 rounded-[5px] text-[10.5px] font-semibold inline-flex items-center gap-1 transition-colors ${
              !stepMode ? 'bg-[#1685F8] text-[#FFFFFF]' : 'text-[#92959D] hover:text-[#E8E9EC]'
            }`}
          >
            <ListOrdered className="w-3 h-3" />
            <span>All Steps</span>
          </button>
          <button
            type="button"
            data-testid={`${testIdPrefix}-step-mode-btn`}
            disabled={totalSteps === 0}
            onClick={() => {
              setStepMode(true);
              setActiveStepIdx(0);
            }}
            className={`px-2 py-0.5 rounded-[5px] text-[10.5px] font-semibold inline-flex items-center gap-1 transition-colors disabled:opacity-40 ${
              stepMode ? 'bg-[#1685F8] text-[#FFFFFF]' : 'text-[#92959D] hover:text-[#E8E9EC]'
            }`}
          >
            <Play className="w-3 h-3" />
            <span>Step Mode</span>
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          {trace.intermediateExpressions.length > 0 && (
            <button
              type="button"
              data-testid={`${testIdPrefix}-intermediate-btn`}
              onClick={() => setShowIntermediate((v) => !v)}
              className={`px-2 py-0.5 rounded-[5px] border text-[10.5px] font-medium transition-colors ${
                showIntermediate
                  ? 'border-[#1685F8]/50 bg-[#1685F8]/14 text-[#8EC5FF]'
                  : 'border-[#303238] bg-[#202226] text-[#92959D] hover:text-[#E8E9EC]'
              }`}
            >
              Intermediate
            </button>
          )}
          {trace.hasGraphRef && onViewInGraph && (
            <button
              type="button"
              data-testid={`${testIdPrefix}-view-graph-btn`}
              onClick={onViewInGraph}
              className="px-2 py-0.5 rounded-[5px] border border-[#1685F8]/45 bg-[#1685F8]/14 hover:bg-[#1685F8]/24 text-[#8EC5FF] text-[10.5px] font-semibold inline-flex items-center gap-1 transition-colors"
            >
              <LineChart className="w-3 h-3" />
              <span>View in Graph</span>
            </button>
          )}
        </div>
      </div>

      {/* Step Mode Navigation Bar */}
      {stepMode && totalSteps > 0 && (
        <div
          data-testid={`${testIdPrefix}-step-nav`}
          className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-[7px] bg-[#1B1C20] border border-[#1685F8]/35"
        >
          <button
            type="button"
            data-testid={`${testIdPrefix}-prev-step-btn`}
            disabled={activeStepIdx <= 0}
            onClick={() => setActiveStepIdx((i) => Math.max(0, i - 1))}
            className="px-2 py-1 rounded-[5px] cad-btn-secondary text-[11px] font-medium inline-flex items-center gap-1 disabled:opacity-35"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
            <span>Prev</span>
          </button>
          <span className="text-[11px] font-math-mono text-[#8EC5FF]">
            Step {activeStepIdx + 1} / {totalSteps}
          </span>
          <button
            type="button"
            data-testid={`${testIdPrefix}-next-step-btn`}
            disabled={activeStepIdx >= totalSteps - 1}
            onClick={() => setActiveStepIdx((i) => Math.min(totalSteps - 1, i + 1))}
            className="px-2 py-1 rounded-[5px] cad-btn-secondary text-[11px] font-medium inline-flex items-center gap-1 disabled:opacity-35"
          >
            <span>Next</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Problem Understanding, Given & Method Context (collapsible) */}
      {(trace.problemUnderstanding || trace.selectedMethod) && (
        <div className="rounded-[8px] border border-[#303238] bg-[#1B1C20] overflow-hidden">
          <button
            type="button"
            onClick={() => setContextExpanded((v) => !v)}
            aria-expanded={contextExpanded}
            className="w-full px-3 py-1.5 flex items-center justify-between text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[#92959D] hover:text-[#E8E9EC]"
          >
            <span>Overview &amp; Method</span>
            {contextExpanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
          </button>
          {contextExpanded && (
            <div className="px-3 pb-2.5 pt-0.5 flex flex-col gap-1.5 text-[11.5px]">
              {trace.problemUnderstanding && (
                <div>
                  <span className="text-[#666971] font-semibold">Goal: </span>
                  <span className="text-[#D4D6DC]">{trace.problemUnderstanding}</span>
                </div>
              )}
              {trace.givenInformation.length > 0 && (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px]">
                  <span className="text-[#666971] font-semibold">Given:</span>
                  {trace.givenInformation.map((g, i) => (
                    <span key={i} className="font-math-mono text-[#B4B7C0]" dir="ltr">
                      {g.startsWith('Input: ') ? (
                        <>
                          Input:{' '}
                          <KatexFormula
                            latex={toLatexSafe(trace.originalExpression)}
                            fallback={g.slice(7)}
                          />
                        </>
                      ) : (
                        g
                      )}
                    </span>
                  ))}
                </div>
              )}
              <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px]">
                <span>
                  <span className="text-[#666971] font-semibold">Method: </span>
                  <span className="text-[#8EC5FF] font-medium">{trace.selectedMethod}</span>
                </span>
                {trace.requiredResult && (
                  <span>
                    <span className="text-[#666971] font-semibold">Required: </span>
                    <span className="text-[#E8E9EC]">{trace.requiredResult}</span>
                  </span>
                )}
              </div>
              {trace.units && (
                <div className="text-[11px]">
                  <span className="text-[#666971] font-semibold">Units: </span>
                  <span className="font-math-mono text-[#FCD34D]">{trace.units}</span>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Intermediate Expressions Summary */}
      {showIntermediate && trace.intermediateExpressions.length > 0 && (
        <div
          data-testid={`${testIdPrefix}-intermediate-box`}
          className="rounded-[8px] border border-[#3F424A] bg-[#1B1C20] px-3 py-2 flex flex-col gap-1"
        >
          <span className="text-[10px] font-semibold uppercase tracking-[0.06em] text-[#8EC5FF]">
            Intermediate Results
          </span>
          {trace.intermediateExpressions.map((expr, idx) => (
            <div key={idx} className="text-[12px] text-[#E8E9EC] overflow-x-auto" dir="ltr">
              <span className="text-[#666971] font-math-mono mr-1.5">#{idx + 1}</span>
              <KatexFormula latex={toLatexSafe(expr)} fallback={toMathDisplay(expr)} />
            </div>
          ))}
        </div>
      )}

      {/* Step Cards */}
      {visibleSteps.length > 0 ? (
        <div className={`flex flex-col ${compactDensity ? 'gap-1.5' : 'gap-2'}`}>
          {visibleSteps.map((st, idx) => {
            const isExpanded = expandedSteps[st.step] !== false;
            const isHighlighted = stepMode || (activeStepIdx === idx && !stepMode && totalSteps > 1);
            const copyKey = `step-${st.step}`;
            return (
              <div
                key={st.step}
                data-testid={`${testIdPrefix}-step-${st.step}`}
                onClick={() => {
                  if (!stepMode) setActiveStepIdx(idx);
                }}
                className={`rounded-[8px] border transition-colors ${
                  compactDensity ? 'p-2' : 'p-2.5'
                } flex flex-col gap-1.5 ${
                  stepMode || isHighlighted
                    ? 'bg-[#202226] border-[#1685F8]/55'
                    : 'bg-[#202226] border-[#303238] hover:border-[#3F424A]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleStep(st.step);
                    }}
                    aria-expanded={isExpanded}
                    className="flex-1 min-w-0 text-left flex items-center gap-1.5 text-xs font-semibold text-[#E8E9EC]"
                  >
                    {isExpanded ? (
                      <ChevronDown className="w-3.5 h-3.5 text-[#666971] shrink-0" />
                    ) : (
                      <ChevronRight className="w-3.5 h-3.5 text-[#666971] shrink-0" />
                    )}
                    <span className="truncate">
                      {st.step}. {toMathDisplay(st.title)}
                    </span>
                  </button>
                  <div className="flex items-center gap-1 shrink-0">
                    {st.rule && (
                      <span className="font-math-mono text-[10px] px-1.5 py-0.5 rounded bg-[#1685F8]/12 border border-[#1685F8]/30 text-[#8EC5FF] max-w-[140px] truncate">
                        {toMathDisplay(st.rule)}
                      </span>
                    )}
                    {st.isApproximate && (
                      <span className="text-[9.5px] font-semibold uppercase px-1 py-0.5 rounded bg-[#F59E0B]/15 text-[#FCD34D] border border-[#F59E0B]/30">
                        Approx
                      </span>
                    )}
                    {st.expression && (
                      <button
                        type="button"
                        aria-label={`Copy formula for step ${st.step}`}
                        data-tooltip="Copy step formula"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleCopy(st.expression, copyKey, `Step ${st.step} formula copied`);
                        }}
                        className="w-6 h-6 rounded inline-flex items-center justify-center text-[#92959D] hover:text-[#E8E9EC] hover:bg-[#2C2F36]"
                      >
                        {copiedKey === copyKey ? (
                          <Check className="w-3 h-3 text-[#22C55E]" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                      </button>
                    )}
                  </div>
                </div>

                {isExpanded && (
                  <div className="pl-5 flex flex-col gap-1.5">
                    {st.explanation && (
                      <p className="text-[11.5px] text-[#B4B7C0] leading-relaxed">
                        {toMathDisplay(st.explanation)}
                      </p>
                    )}
                    {st.rationale && (
                      <p className="text-[11px] text-[#92959D] leading-relaxed italic">
                        Why: {st.rationale}
                      </p>
                    )}
                    {st.expression && (
                      <div
                        dir="ltr"
                        className="bg-[#17181B] border border-[#303238] rounded-[6px] px-2.5 py-1.5 text-[13px] text-[#E8E9EC] overflow-x-auto"
                      >
                        <KatexFormula
                          latex={st.latex || toLatexSafe(st.expression)}
                          fallback={st.expression}
                        />
                      </div>
                    )}
                    {st.result && (
                      <div dir="ltr" className="text-[12px] text-[#86EFAC] overflow-x-auto">
                        Result:{' '}
                        {/\[[^\]]*[a-zA-Z]{3,}[^\]]*\]|[a-zA-Z]{3,}\s+[a-zA-Z0-9]{2,}/.test(
                          st.result
                        ) ? (
                          <span className="font-math-mono">{toMathDisplay(st.result)}</span>
                        ) : (
                          <KatexFormula
                            latex={toLatexSafe(st.result)}
                            fallback={toMathDisplay(st.result)}
                          />
                        )}
                        {st.unit ? ` ${st.unit}` : ''}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="text-[11.5px] text-[#92959D] bg-[#1B1C20] border border-[#303238] rounded-[8px] px-3 py-2">
          No intermediate derivation steps were emitted by the engine for this computation.
        </div>
      )}

      {/* Graphical Interpretation */}
      {trace.graphicalInterpretation && (
        <div className="rounded-[8px] border border-[#1685F8]/28 bg-[#1685F8]/[0.07] px-3 py-2 text-[11.5px] text-[#B4B7C0] flex items-start justify-between gap-2">
          <div>
            <span className="text-[#8EC5FF] font-semibold">Graphical Interpretation: </span>
            <span>{trace.graphicalInterpretation}</span>
          </div>
          {trace.hasGraphRef && onViewInGraph && (
            <button
              type="button"
              onClick={onViewInGraph}
              className="text-[10.5px] font-semibold text-[#8EC5FF] hover:text-[#FFFFFF] underline underline-offset-2 shrink-0"
            >
              Open
            </button>
          )}
        </div>
      )}

      {/* Assumptions & Limitations */}
      {(trace.assumptions.length > 0 || trace.limitations.length > 0) && (
        <div className="rounded-[8px] border border-[#303238] bg-[#1B1C20] px-3 py-2 flex flex-col gap-1 text-[11px] text-[#92959D]">
          {trace.assumptions.map((a, i) => (
            <div key={`a-${i}`} className="flex items-start gap-1.5">
              <span className="text-[#8EC5FF] font-semibold shrink-0">Assumption:</span>
              <span>{a}</span>
            </div>
          ))}
          {trace.limitations.map((l, i) => (
            <div key={`l-${i}`} className="flex items-start gap-1.5 text-[#FCD34D]">
              <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>{l}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
