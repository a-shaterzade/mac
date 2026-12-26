import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Play } from 'lucide-react';
import {
  FUNCTION_OP_CATEGORY_META,
  FunctionOpCategory,
  FunctionOpDefinition,
  FunctionOpParams,
  ParsedFunctionDefinition,
  formatFunctionDefLatex,
  getFunctionOpsForDef,
} from '../math_engine/functionDef';
import { KatexFormula } from './KatexFormula';

interface FunctionOperationsPanelProps {
  activeFunctionDef: ParsedFunctionDefinition;
  activeOpId: string;
  onExecuteOp: (opId: string, params: FunctionOpParams) => void;
  compactDensity?: boolean;
}

export const FunctionOperationsPanel: React.FC<FunctionOperationsPanelProps> = ({
  activeFunctionDef,
  activeOpId,
  onExecuteOp,
  compactDensity = false,
}) => {
  const [openCategories, setOpenCategories] = useState<Record<FunctionOpCategory, boolean>>(() => {
    const initial = {} as Record<FunctionOpCategory, boolean>;
    for (const cat of FUNCTION_OP_CATEGORY_META) {
      initial[cat.id] = cat.defaultOpen;
    }
    return initial;
  });

  const [pendingOpId, setPendingOpId] = useState<string | null>(null);
  const [paramDrafts, setParamDrafts] = useState<Record<string, FunctionOpParams>>({});

  const availableOps = useMemo(() => getFunctionOpsForDef(activeFunctionDef), [activeFunctionDef]);

  const groupedOps = useMemo(() => {
    const map: Record<FunctionOpCategory, FunctionOpDefinition[]> = {
      basic: [],
      calculus: [],
      analysis: [],
      series: [],
      advanced: [],
    };
    for (const op of availableOps) {
      map[op.category].push(op);
    }
    return map;
  }, [availableOps]);

  const getDefaults = (op: FunctionOpDefinition): FunctionOpParams => {
    const vals: FunctionOpParams = {};
    for (const p of op.params || []) {
      if (p.key === 'variable') {
        vals[p.key] = activeFunctionDef.primaryVar;
      } else {
        vals[p.key] = p.defaultValue ?? '';
      }
    }
    return vals;
  };

  const getDraft = (op: FunctionOpDefinition): FunctionOpParams => {
    return { ...getDefaults(op), ...(paramDrafts[op.id] || {}) };
  };

  const updateDraft = (opId: string, key: string, value: string) => {
    setParamDrafts((prev) => ({
      ...prev,
      [opId]: { ...(prev[opId] || {}), [key]: value },
    }));
  };

  const handleClickOp = (op: FunctionOpDefinition) => {
    if (op.params && op.params.length > 0) {
      setPendingOpId((cur) => (cur === op.id ? null : op.id));
      return;
    }
    setPendingOpId(null);
    onExecuteOp(op.id, {});
  };

  const handleRunPending = (op: FunctionOpDefinition) => {
    onExecuteOp(op.id, getDraft(op));
  };

  const toggleCategory = (catId: FunctionOpCategory) => {
    setOpenCategories((prev) => ({ ...prev, [catId]: !prev[catId] }));
  };

  const activePendingOp = pendingOpId ? availableOps.find((o) => o.id === pendingOpId) || null : null;

  return (
    <div className="flex flex-col gap-2" data-testid="function-operations-panel">
      {/* Bound function context pill */}
      <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-[7px] bg-[#1685F8]/10 border border-[#1685F8]/30">
        <span className="text-[10px] font-semibold uppercase tracking-[0.06em] text-[#8EC5FF] shrink-0">
          Active Function
        </span>
        <div className="text-[12.5px] text-[#FFFFFF] overflow-x-auto no-scrollbar max-w-full">
          <KatexFormula latex={formatFunctionDefLatex(activeFunctionDef)} />
        </div>
      </div>

      {/* Categorized Accordion */}
      <div className="flex flex-col gap-1.5">
        {FUNCTION_OP_CATEGORY_META.map((cat) => {
          const ops = groupedOps[cat.id];
          if (!ops.length) return null;
          const isOpen = openCategories[cat.id];
          return (
            <div
              key={cat.id}
              className="rounded-[8px] border border-[#303238] bg-[#1E2024] overflow-hidden"
            >
              <button
                type="button"
                data-testid={`fn-cat-${cat.id}`}
                onClick={() => toggleCategory(cat.id)}
                className={`w-full ${
                  compactDensity ? 'px-2.5 py-1.5' : 'px-3 py-2'
                } flex items-center justify-between gap-2 text-left hover:bg-[#25272C] transition-colors`}
              >
                <span className="flex items-center gap-1.5 text-[11px] font-semibold tracking-[0.04em] text-[#E8E9EC]">
                  {isOpen ? (
                    <ChevronDown className="w-3.5 h-3.5 text-[#8EC5FF]" />
                  ) : (
                    <ChevronRight className="w-3.5 h-3.5 text-[#92959D]" />
                  )}
                  <span>{cat.title}</span>
                </span>
                <span className="text-[10px] text-[#92959D] font-mono">{ops.length}</span>
              </button>

              {isOpen && (
                <div className={`${compactDensity ? 'p-2' : 'p-2.5'} pt-0 flex flex-col gap-2 border-t border-[#303238]/60`}>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-2">
                    {ops.map((op) => {
                      const isActive = op.id === activeOpId;
                      const isPending = op.id === pendingOpId;
                      return (
                        <button
                          key={op.id}
                          type="button"
                          data-testid={`fn-op-${op.id}`}
                          data-tooltip={op.description}
                          onClick={() => handleClickOp(op)}
                          className={`px-2 py-1.5 rounded-[6px] border text-left flex items-center gap-2 transition-colors min-w-0 ${
                            isActive || isPending
                              ? 'bg-[#1685F8]/18 border-[#1685F8] text-[#FFFFFF]'
                              : 'bg-[#25272C] border-[#303238] text-[#E8E9EC] hover:bg-[#2C2F36] hover:border-[#3F424A]'
                          }`}
                        >
                          <span className="w-9 h-6 rounded-[4px] bg-[#16171A] border border-[#3F424A] text-[10.5px] font-mono text-[#8EC5FF] flex items-center justify-center shrink-0">
                            {op.symbol}
                          </span>
                          <span className="text-[11.5px] leading-tight truncate flex-1">
                            {op.label}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Inline parameter strip when an op in this category needs inputs */}
                  {activePendingOp && activePendingOp.category === cat.id && (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        handleRunPending(activePendingOp);
                      }}
                      className="rounded-[7px] bg-[#16171A] border border-[#1685F8]/45 p-2.5 flex flex-col gap-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold text-[#8EC5FF]">
                          {activePendingOp.label}
                        </span>
                        <span className="text-[10px] text-[#92959D]">
                          uses {activeFunctionDef.displaySignature}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-end gap-2">
                        {(activePendingOp.params || []).map((p) => {
                          const val = getDraft(activePendingOp)[p.key] ?? '';
                          return (
                            <label key={p.key} className="flex flex-col gap-1 flex-1 min-w-[78px]">
                              <span className="text-[10px] uppercase tracking-[0.05em] text-[#92959D]">
                                {p.label}
                              </span>
                              {p.type === 'select' && p.options ? (
                                <select
                                  data-testid={`fn-param-${p.key}`}
                                  value={val}
                                  onChange={(e) => updateDraft(activePendingOp.id, p.key, e.target.value)}
                                  className="h-8 px-2 rounded-[6px] bg-[#25272C] border border-[#3F424A] text-[#FFFFFF] text-xs outline-none focus:border-[#1685F8]"
                                >
                                  {p.options.map((opt) => (
                                    <option key={opt.value} value={opt.value}>
                                      {opt.label}
                                    </option>
                                  ))}
                                </select>
                              ) : (
                                <input
                                  type="text"
                                  data-testid={`fn-param-${p.key}`}
                                  value={val}
                                  placeholder={p.placeholder}
                                  onChange={(e) => updateDraft(activePendingOp.id, p.key, e.target.value)}
                                  className="h-8 px-2 rounded-[6px] bg-[#25272C] border border-[#3F424A] text-[#FFFFFF] text-xs font-mono outline-none focus:border-[#1685F8]"
                                />
                              )}
                            </label>
                          );
                        })}
                        <button
                          type="submit"
                          data-testid="fn-op-run"
                          className="h-8 px-3 rounded-[6px] bg-[#1685F8] hover:bg-[#1E90FF] text-white text-xs font-semibold inline-flex items-center gap-1 shrink-0 transition-colors"
                        >
                          <Play className="w-3 h-3 fill-current" />
                          <span>Run</span>
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
