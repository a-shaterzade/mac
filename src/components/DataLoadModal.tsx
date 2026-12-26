import React, { useMemo, useState } from 'react';
import { Check, Copy, X } from 'lucide-react';
import {
  docToDisplayString,
  EditorDocument,
  slotToLatex,
  slotToSolverExpression,
} from '../editor/tree';
import { toLatexSafe, toMathDisplay } from '../math_engine/normalizer';
import { MathResult } from '../math_engine/types';
import { KatexFormula } from './KatexFormula';

interface DataLoadModalProps {
  open: boolean;
  doc: EditorDocument;
  result: MathResult | null;
  onClose: () => void;
}

type CopyKey =
  | 'expr_latex'
  | 'expr_symbolic'
  | 'expr_engine'
  | 'ans_latex'
  | 'ans_symbolic';

export const DataLoadModal: React.FC<DataLoadModalProps> = ({
  open,
  doc,
  result,
  onClose,
}) => {
  const [copiedKey, setCopiedKey] = useState<CopyKey | null>(null);

  const solverText = useMemo(
    () => slotToSolverExpression(doc.rootSlot).trim(),
    [doc]
  );

  const exprSymbolic = useMemo(() => {
    if (!solverText) return '';
    return docToDisplayString(doc) || toMathDisplay(solverText);
  }, [doc, solverText]);

  const exprLatex = useMemo(() => {
    if (!solverText) return '';
    const treeTex = slotToLatex(doc.rootSlot).trim();
    if (treeTex) return treeTex;
    if (result?.latex_expression) return result.latex_expression;
    return toLatexSafe(solverText);
  }, [doc, solverText, result]);

  const displayAnswer = result?.final_display
    ? toMathDisplay(result.final_display)
    : '';

  const answerLatex = useMemo(() => {
    if (!result) return '';
    if (result.final_latex && result.final_latex.trim()) {
      return result.final_latex.trim();
    }
    if (result.final_answer && result.final_answer.trim()) {
      return toLatexSafe(result.final_answer.trim());
    }
    if (displayAnswer) {
      return toLatexSafe(displayAnswer);
    }
    return '';
  }, [result, displayAnswer]);

  const fractionLatex = useMemo(() => {
    if (!result?.fraction_answer) return '';
    return toLatexSafe(result.fraction_answer);
  }, [result]);

  if (!open) return null;

  const copyValue = async (key: CopyKey, value: string) => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const renderCopyBtn = (
    key: CopyKey,
    label: string,
    value: string,
    tooltip: string,
    testId?: string
  ) => (
    <button
      type="button"
      data-testid={testId}
      onClick={() => copyValue(key, value)}
      disabled={!value}
      data-tooltip={tooltip}
      className="cad-btn-secondary px-2.5 py-1 rounded-md text-[11px] font-medium text-[#E8E9EC] inline-flex items-center gap-1.5 disabled:opacity-40 shrink-0"
    >
      {copiedKey === key ? (
        <Check className="w-3 h-3 text-[#22C55E]" />
      ) : (
        <Copy className="w-3 h-3 text-[#92959D]" />
      )}
      <span>{label}</span>
    </button>
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="dataload-title"
      data-testid="dataload-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center cad-modal-overlay p-4"
    >
      <section className="w-full max-w-[680px] cad-modal-surface rounded-xl overflow-hidden flex flex-col">
        <div className="min-h-[48px] px-4 py-2.5 cad-panel-header flex items-center justify-between gap-2">
          <h2 id="dataload-title" className="text-[11.5px] font-semibold tracking-[0.08em] uppercase text-[#E8E9EC]">
            DataLoad — Expression &amp; Answer Output
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close DataLoad"
            data-tooltip="Close DataLoad"
            className="w-7 h-7 inline-flex items-center justify-center rounded-md cad-btn-secondary text-[#92959D] hover:text-[#E8E9EC]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 flex flex-col gap-5 max-h-[82vh] overflow-y-auto">
          {/* ================= EXPRESSION / PROBLEM ================= */}
          <div className="flex flex-col gap-2.5">
            <div className="text-[11px] font-semibold tracking-[0.08em] uppercase text-[#1685F8] border-b border-[#303238] pb-1.5">
              Expression / Problem
            </div>

            {/* 1. True Mathematical Form (KaTeX) */}
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-[#92959D]">Mathematical Form</span>
                {renderCopyBtn('expr_latex', 'Copy LaTeX', exprLatex, 'Copy mathematical LaTeX', 'dataload-copy-expr-latex')}
              </div>
              <div
                data-testid="dataload-expr-math"
                className="cad-well border-[rgba(22,133,248,0.22)] rounded-lg px-3.5 py-3 min-h-[50px] flex items-center overflow-x-auto text-base text-[#E8E9EC]"
              >
                {exprLatex ? (
                  <KatexFormula latex={exprLatex} fallback={exprSymbolic || solverText} />
                ) : (
                  <span className="text-xs text-[#666971]">(Empty expression)</span>
                )}
              </div>
            </div>

            {/* 2. Symbolic Form (Unicode Math Notation) */}
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-[#92959D]">Symbolic Form</span>
                {renderCopyBtn('expr_symbolic', 'Copy Symbolic', exprSymbolic, 'Copy symbolic form', 'dataload-copy-expr-symbolic')}
              </div>
              <div
                data-testid="dataload-expr-symbolic"
                className="cad-well rounded-lg px-3.5 py-2.5 font-math-mono text-xs text-[#E8E9EC] break-all"
              >
                {exprSymbolic || <span className="text-[#666971]">(Empty expression)</span>}
              </div>
            </div>

            {/* 3. Engine Expression (Raw Text) */}
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-[#92959D]">Engine Expression</span>
                {renderCopyBtn('expr_engine', 'Copy Text', solverText, 'Copy engine expression', 'dataload-copy-expr-engine')}
              </div>
              <div
                data-testid="dataload-engine-text"
                className="cad-well rounded-lg px-3.5 py-2.5 font-math-mono text-xs text-[#B4B7C0] break-all"
              >
                {solverText || '(Empty expression)'}
              </div>
            </div>
          </div>

          {/* ================= COMPUTED ANSWER ================= */}
          <div className="flex flex-col gap-2.5">
            <div className="text-[11px] font-semibold tracking-[0.08em] uppercase text-[#22C55E] border-b border-[#303238] pb-1.5">
              Computed Answer
            </div>

            {result ? (
              <>
                {/* 1. Answer Mathematical Form (KaTeX) */}
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-[#92959D]">Mathematical Form</span>
                    {renderCopyBtn('ans_latex', 'Copy LaTeX', answerLatex, 'Copy answer LaTeX', 'dataload-copy-ans-latex')}
                  </div>
                  <div
                    data-testid="dataload-answer-math"
                    className="bg-gradient-to-br from-[#1B1C20] to-[#112420] border border-[rgba(52,211,153,0.28)] rounded-lg px-3.5 py-3 min-h-[50px] flex flex-wrap items-center gap-4 overflow-x-auto text-base text-[#22C55E]"
                  >
                    <KatexFormula latex={answerLatex} fallback={displayAnswer} />
                    {fractionLatex && result.fraction_answer !== result.final_display && (
                      <span className="text-sm text-[#B4B7C0] inline-flex items-center gap-1.5 border-l border-[#3F424A] pl-3">
                        <span className="text-[10.5px] uppercase tracking-wide text-[#92959D]">Exact:</span>
                        <KatexFormula latex={fractionLatex} fallback={result.fraction_answer} />
                      </span>
                    )}
                    {result.approximate_answer && (
                      <span className="text-sm text-[#B4B7C0] font-math-mono border-l border-[#3F424A] pl-3 tabular-nums">
                        ≈ {toMathDisplay(result.approximate_answer)}
                      </span>
                    )}
                  </div>
                </div>

                {/* 2. Answer Symbolic Form & Values */}
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-[#92959D]">Symbolic Form</span>
                    {renderCopyBtn('ans_symbolic', 'Copy Answer', displayAnswer, 'Copy computed answer', 'dataload-copy-ans-symbolic')}
                  </div>
                  <div
                    data-testid="dataload-answer"
                    className="cad-well rounded-lg px-3.5 py-2.5 font-math-mono text-xs text-[#E8E9EC] flex flex-col gap-1.5 break-all tabular-nums"
                  >
                    <div className="text-[#22C55E] font-semibold">{displayAnswer}</div>
                    {result.fraction_answer && (
                      <div className="text-[#B4B7C0]">
                        Fraction: {toMathDisplay(result.fraction_answer)}
                      </div>
                    )}
                    {result.approximate_answer && (
                      <div className="text-[#B4B7C0]">
                        Decimal: ≈ {toMathDisplay(result.approximate_answer)}
                      </div>
                    )}
                    {result.final_answer && result.final_answer !== displayAnswer && (
                      <div className="text-[#92959D]">
                        Raw Value: {result.final_answer}
                      </div>
                    )}
                  </div>
                </div>
              </>
            ) : (
              <div
                data-testid="dataload-answer"
                className="cad-well rounded-lg px-3.5 py-3 text-xs text-[#666971]"
              >
                No computed answer yet. Click COMPUTE to see answer forms.
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
};
