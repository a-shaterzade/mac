import React, { useMemo, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  Atom,
  Box,
  Calculator,
  Check,
  ChevronRight,
  CircuitBoard,
  Cog,
  Compass,
  Droplets,
  Flame,
  FlaskConical,
  Gauge,
  Layers,
  Radio,
  Settings2,
  ShieldCheck,
  Thermometer,
  Trash2,
  Wind,
  X,
  Zap,
} from 'lucide-react';
import {
  DISCIPLINES,
  ENGINEERING_TOOL_CATALOG,
  getDisciplineMeta,
  getSubcategoriesForDiscipline,
  getSubcategoryMeta,
  getToolsForSubcategory,
} from '../registry';
import {
  DisciplineId,
  EngineeringToolId,
  SharedEngineeringVariable,
} from '../shared/types';
import { formatValueForCalculator } from '../shared/unitBridge';
import { ScrewdriverIcon } from '../../components/ScrewdriverIcon';

interface EngineeringHubProps {
  onSelectTool: (toolId: EngineeringToolId) => void;
  sharedVariables: SharedEngineeringVariable[];
  onSendVariableToCalculator: (expr: string, label: string, options?: { append?: boolean }) => void;
  onRemoveVariable: (id: string) => void;
  onClearVariables: () => void;
  selectedDisciplineId?: DisciplineId | null;
  selectedSubcategoryId?: string | null;
  onSelectDiscipline?: (disciplineId: DisciplineId | null) => void;
  onSelectSubcategory?: (subcategoryId: string | null) => void;
}

const DISCIPLINE_ICONS: Record<DisciplineId, React.ReactNode> = {
  mechanics: <Cog className="w-5 h-5 text-[#1685F8]" />,
  electrical: <Zap className="w-5 h-5 text-[#F59E0B]" />,
  thermodynamics: <Flame className="w-5 h-5 text-[#EF4444]" />,
  machine_design: <ScrewdriverIcon className="w-5 h-5 text-[#A855F7]" />,
  chemical: <FlaskConical className="w-5 h-5 text-[#22C55E]" />,
};

const DISCIPLINE_ICON_SM: Record<DisciplineId, React.ReactNode> = {
  mechanics: <Cog className="w-4 h-4 text-[#1685F8]" />,
  electrical: <Zap className="w-4 h-4 text-[#F59E0B]" />,
  thermodynamics: <Flame className="w-4 h-4 text-[#EF4444]" />,
  machine_design: <ScrewdriverIcon className="w-4 h-4 text-[#A855F7]" />,
  chemical: <FlaskConical className="w-4 h-4 text-[#22C55E]" />,
};

const SUBCATEGORY_ICONS: Record<string, React.ReactNode> = {
  statics_equilibrium: <Compass className="w-4 h-4 text-[#1685F8]" />,
  geometry_properties: <Box className="w-4 h-4 text-[#1685F8]" />,
  dynamics_energy: <Activity className="w-4 h-4 text-[#1685F8]" />,
  dc_fundamentals: <CircuitBoard className="w-4 h-4 text-[#F59E0B]" />,
  ac_transients_filters: <Radio className="w-4 h-4 text-[#F59E0B]" />,
  power_three_phase: <Zap className="w-4 h-4 text-[#F59E0B]" />,
  machines_cables_protection: <ShieldCheck className="w-4 h-4 text-[#F59E0B]" />,
  properties_gas_laws: <Gauge className="w-4 h-4 text-[#EF4444]" />,
  heat_transfer_cycles: <Thermometer className="w-4 h-4 text-[#EF4444]" />,
  fluids_turbomachinery_hvac: <Wind className="w-4 h-4 text-[#EF4444]" />,
  shafts_bearings_springs: <Settings2 className="w-4 h-4 text-[#A855F7]" />,
  drives_clutches_transmission: <Layers className="w-4 h-4 text-[#A855F7]" />,
  material_energy_balances: <Atom className="w-4 h-4 text-[#22C55E]" />,
  solutions_gas_mixtures: <Droplets className="w-4 h-4 text-[#22C55E]" />,
  kinetics_reactors_separation: <FlaskConical className="w-4 h-4 text-[#22C55E]" />,
};

export const EngineeringHub: React.FC<EngineeringHubProps> = ({
  onSelectTool,
  sharedVariables,
  onSendVariableToCalculator,
  onRemoveVariable,
  onClearVariables,
  selectedDisciplineId: controlledDisc,
  selectedSubcategoryId: controlledSub,
  onSelectDiscipline,
  onSelectSubcategory,
}) => {
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [internalDisc, setInternalDisc] = useState<DisciplineId | null>(null);
  const [internalSub, setInternalSub] = useState<string | null>(null);

  const activeDisciplineId = controlledDisc !== undefined ? controlledDisc : internalDisc;
  const activeSubcategoryId = controlledSub !== undefined ? controlledSub : internalSub;

  const setDiscipline = (discId: DisciplineId | null) => {
    if (onSelectDiscipline) {
      onSelectDiscipline(discId);
    } else {
      setInternalDisc(discId);
    }
    if (onSelectSubcategory) {
      onSelectSubcategory(null);
    } else {
      setInternalSub(null);
    }
  };

  const setSubcategory = (subId: string | null) => {
    if (onSelectSubcategory) {
      onSelectSubcategory(subId);
    } else {
      setInternalSub(subId);
    }
  };

  const visibleVariables = useMemo(() => sharedVariables.slice(0, 12), [sharedVariables]);

  const activeSelectedVars = useMemo(
    () => visibleVariables.filter((v) => selectedIds.includes(v.id)),
    [visibleVariables, selectedIds]
  );

  const toggleSelectVar = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleSendSelected = (append = false) => {
    if (!activeSelectedVars.length) return;
    const expr = activeSelectedVars
      .map((v) => formatValueForCalculator(v.value, v.unitId))
      .join(' + ');
    const label = `${activeSelectedVars.length} calculation${activeSelectedVars.length > 1 ? 's' : ''}`;
    onSendVariableToCalculator(expr, label, { append });
    setSelectedIds([]);
  };

  const activeDiscipline = useMemo(
    () => (activeDisciplineId ? getDisciplineMeta(activeDisciplineId) : null),
    [activeDisciplineId]
  );

  const activeSubcategories = useMemo(
    () => (activeDisciplineId ? getSubcategoriesForDiscipline(activeDisciplineId) : []),
    [activeDisciplineId]
  );

  const activeSubcategory = useMemo(
    () => (activeSubcategoryId ? getSubcategoryMeta(activeSubcategoryId) ?? null : null),
    [activeSubcategoryId]
  );

  const activeTools = useMemo(
    () => (activeSubcategoryId ? getToolsForSubcategory(activeSubcategoryId) : []),
    [activeSubcategoryId]
  );

  return (
    <div className="flex-1 flex flex-col gap-4 p-3.5 sm:p-4 max-w-[1600px] w-full mx-auto" data-testid="engineering-hub">
      {/* Top Overview & Filter Strip */}
      <div className="cad-panel p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="w-1.5 h-1.5 rounded-full bg-[#1685F8] shrink-0" aria-hidden="true" />
            <h1 className="text-[17px] font-semibold tracking-tight text-[#E8E9EC]">
              Engineering Studio
            </h1>
          </div>
          <p className="text-[12.5px] text-[#92959D] mt-1 leading-relaxed">
            Specialized solvers across Mechanics, Electrical &amp; Electronics, Thermodynamics, Machine Design, and Chemical Engineering.
          </p>
        </div>
      </div>

      {/* Saved Cross-Tool Variables Tray */}
      {visibleVariables.length > 0 && (
        <div className="cad-panel overflow-hidden" data-testid="shared-vars-tray">
          <div className="px-4 py-2.5 cad-panel-header flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-semibold tracking-[0.08em] uppercase text-[#92959D]">
              Recent Saved Engineering Results
            </span>

            <div className="flex flex-wrap items-center gap-1.5">
              {activeSelectedVars.length > 0 && (
                <>
                  <button
                    type="button"
                    data-testid="eng-send-selected-calc-btn"
                    onClick={() => handleSendSelected(false)}
                    aria-label={`Send ${activeSelectedVars.length} selected results to Calculator`}
                    data-tooltip="Send selected results to Calculator"
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 cad-btn-accent text-[11px] font-semibold"
                  >
                    <Calculator className="w-3.5 h-3.5" />
                    <span>({activeSelectedVars.length})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedIds([])}
                    className="px-2 py-1 cad-btn-secondary text-[11px] text-[#92959D]"
                  >
                    Deselect
                  </button>
                </>
              )}

              {visibleVariables.length > 1 && activeSelectedVars.length < visibleVariables.length && (
                <button
                  type="button"
                  data-testid="eng-select-all-vars-btn"
                  onClick={() => setSelectedIds(visibleVariables.map((v) => v.id))}
                  className="px-2 py-1 cad-btn-secondary text-[11px] text-[#92959D] hover:text-[#E8E9EC]"
                >
                  Select All
                </button>
              )}

              <button
                type="button"
                data-testid="eng-clear-all-vars-btn"
                onClick={() => {
                  setSelectedIds([]);
                  onClearVariables();
                }}
                className="inline-flex items-center gap-1 px-2 py-1 cad-btn-secondary text-[11px] text-[#92959D] hover:text-[#EF4444]"
              >
                <Trash2 className="w-3 h-3" />
                <span>Clear</span>
              </button>
            </div>
          </div>

          <div className="p-3 flex flex-wrap gap-2">
            {visibleVariables.map((v) => {
              const isSelected = selectedIds.includes(v.id);
              return (
                <div
                  key={v.id}
                  data-testid={`saved-eng-var-${v.id}`}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[8px] border text-xs transition-colors ${
                    isSelected
                      ? 'bg-[#1685F8]/10 border-[#1685F8]/45'
                      : 'bg-[#1B1C20] border-[#303238]'
                  }`}
                >
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={isSelected}
                    aria-label={`Select ${v.toolTitle}: ${v.formatted}`}
                    data-testid={`select-saved-var-${v.id}`}
                    onClick={() => toggleSelectVar(v.id)}
                    className={`w-4 h-4 rounded-[4px] border inline-flex items-center justify-center shrink-0 transition-colors ${
                      isSelected
                        ? 'bg-[#1685F8] border-[#1685F8] text-white'
                        : 'bg-[#25272C] border-[#3F424A] hover:border-[#1685F8]'
                    }`}
                  >
                    {isSelected && <Check className="w-3 h-3 stroke-[2.5]" />}
                  </button>

                  <span className="text-[#92959D]">{v.toolTitle}:</span>
                  <span className="font-math-mono font-semibold text-[#B4B7C0]">{v.formatted}</span>

                  <button
                    type="button"
                    onClick={() =>
                      onSendVariableToCalculator(
                        formatValueForCalculator(v.value, v.unitId),
                        v.formatted
                      )
                    }
                    aria-label={`Send ${v.formatted} to Calculator`}
                    data-tooltip="Send to Calculator"
                    data-testid={`calc-saved-var-${v.id}`}
                    className="ml-1 w-6 h-6 inline-flex items-center justify-center cad-btn-accent shrink-0"
                  >
                    <Calculator className="w-3.5 h-3.5" />
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setSelectedIds((prev) => prev.filter((item) => item !== v.id));
                      onRemoveVariable(v.id);
                    }}
                    aria-label={`Delete ${v.toolTitle}: ${v.formatted}`}
                    data-tooltip="Delete saved result"
                    data-testid={`delete-saved-var-${v.id}`}
                    className="w-6 h-6 inline-flex items-center justify-center rounded-[6px] border border-[#303238] bg-[#202226] hover:bg-[#EF4444]/15 hover:border-[#EF4444]/40 text-[#92959D] hover:text-[#EF4444] transition-colors shrink-0"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {activeDiscipline && activeSubcategory ? (
        /* LEVEL 3: Tools inside selected Subcategory */
        <section className="flex flex-col gap-3.5" data-testid={`subcategory-view-${activeSubcategory.id}`}>
          <div className="cad-panel px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5 min-w-0">
              <button
                type="button"
                data-testid="back-to-discipline-btn"
                onClick={() => setSubcategory(null)}
                className="px-2.5 py-1.5 cad-btn-secondary text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <ArrowLeft className="w-3.5 h-3.5 text-[#1685F8]" />
                <span>{activeDiscipline.title}</span>
              </button>

              <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1.5 text-xs min-w-0">
                <button
                  type="button"
                  data-testid="breadcrumb-studio"
                  onClick={() => setDiscipline(null)}
                  className="text-[#92959D] hover:text-[#E8E9EC] transition-colors"
                >
                  Engineering Studio
                </button>
                <ChevronRight className="w-3.5 h-3.5 text-[#666971] shrink-0" />
                <button
                  type="button"
                  data-testid="breadcrumb-discipline"
                  onClick={() => setSubcategory(null)}
                  className="text-[#92959D] hover:text-[#E8E9EC] transition-colors"
                >
                  {activeDiscipline.title}
                </button>
                <ChevronRight className="w-3.5 h-3.5 text-[#666971] shrink-0" />
                <span className="font-semibold text-[#E8E9EC] truncate">{activeSubcategory.title}</span>
              </nav>
            </div>

            <span className="text-[11px] font-math-mono text-[#92959D] bg-[#1B1C20] border border-[#303238] px-2.5 py-0.5 rounded-[6px] shrink-0">
              {activeTools.length} {activeTools.length === 1 ? 'Tool' : 'Tools'}
            </span>
          </div>

          <div className="cad-panel p-4">
            <div className="flex items-center gap-3 mb-4 pb-3.5 border-b border-[#303238]">
              <div className="w-9 h-9 rounded-[8px] bg-[#1B1C20] border border-[#303238] inline-flex items-center justify-center shrink-0">
                {SUBCATEGORY_ICONS[activeSubcategory.id] || DISCIPLINE_ICON_SM[activeDiscipline.id]}
              </div>
              <div className="min-w-0">
                <h2 className="text-[15px] font-semibold text-[#E8E9EC]">{activeSubcategory.title}</h2>
                <p className="text-xs text-[#92959D] mt-0.5">{activeSubcategory.shortDesc}</p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
              {activeTools.map((tool) => (
                <button
                  key={tool.id}
                  type="button"
                  data-testid={`open-tool-${tool.id}`}
                  onClick={() => onSelectTool(tool.id)}
                  className="w-full text-left p-4 cad-card-interactive flex flex-col justify-between gap-3 group h-full"
                >
                  <div className="min-w-0">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-7 h-7 rounded-[7px] bg-[#1B1C20] border border-[#303238] inline-flex items-center justify-center shrink-0">
                          {DISCIPLINE_ICON_SM[activeDiscipline.id]}
                        </div>
                        <span className="text-[13px] font-semibold text-[#E8E9EC] group-hover:text-white leading-snug">
                          {tool.title}
                        </span>
                      </div>
                      <ArrowRight className="w-4 h-4 text-[#666971] group-hover:text-[#1685F8] shrink-0 transition-transform group-hover:translate-x-0.5 mt-0.5" />
                    </div>

                    <p className="text-[11.5px] text-[#92959D] mt-2.5 line-clamp-2 leading-relaxed">
                      {tool.shortDesc}
                    </p>
                  </div>

                  <div className="pt-2.5 border-t border-[#303238] flex items-center justify-between gap-2">
                    <span className="font-math-mono text-[10.5px] px-2 py-0.5 rounded-[5px] bg-[#1B1C20] border border-[#303238] text-[#92959D] truncate max-w-full">
                      {tool.formulaPreview}
                    </span>
                    {tool.hasChart && (
                      <span className="text-[9.5px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded-[5px] bg-[#1685F8]/12 border border-[#1685F8]/30 text-[#B4B7C0] shrink-0">
                        Plot
                      </span>
                    )}
                  </div>
                </button>
              ))}
            </div>
          </div>
        </section>
      ) : activeDiscipline ? (
        /* LEVEL 2: Subcategories inside selected Discipline */
        <section className="flex flex-col gap-3.5" data-testid={`discipline-view-${activeDiscipline.id}`}>
          <div className="cad-panel px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5 min-w-0">
              <button
                type="button"
                data-testid="back-to-studio-btn"
                onClick={() => setDiscipline(null)}
                className="px-2.5 py-1.5 cad-btn-secondary text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <ArrowLeft className="w-3.5 h-3.5 text-[#1685F8]" />
                <span>Engineering Studio</span>
              </button>

              <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-xs min-w-0">
                <button
                  type="button"
                  data-testid="breadcrumb-studio"
                  onClick={() => setDiscipline(null)}
                  className="text-[#92959D] hover:text-[#E8E9EC] transition-colors"
                >
                  Engineering Studio
                </button>
                <ChevronRight className="w-3.5 h-3.5 text-[#666971] shrink-0" />
                <span className="font-semibold text-[#E8E9EC] truncate">{activeDiscipline.title}</span>
              </nav>
            </div>

            <span className="text-[11px] font-math-mono text-[#92959D] bg-[#1B1C20] border border-[#303238] px-2.5 py-0.5 rounded-[6px] shrink-0">
              {activeSubcategories.length} Subcategories ·{' '}
              {ENGINEERING_TOOL_CATALOG.filter((t) => t.discipline === activeDiscipline.id).length} Tools
            </span>
          </div>

          <div className="cad-panel p-4">
            <div className="flex items-center gap-3 mb-4 pb-3.5 border-b border-[#303238]">
              <div className="w-10 h-10 rounded-[10px] bg-[#1B1C20] border border-[#303238] inline-flex items-center justify-center shrink-0">
                {DISCIPLINE_ICONS[activeDiscipline.id]}
              </div>
              <div className="min-w-0">
                <h2 className="text-[15px] font-semibold text-[#E8E9EC]">{activeDiscipline.title}</h2>
                <p className="text-xs text-[#92959D] mt-0.5">{activeDiscipline.description}</p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
              {activeSubcategories.map((sub) => {
                const count = getToolsForSubcategory(sub.id).length;
                return (
                  <button
                    key={sub.id}
                    type="button"
                    data-testid={`subcategory-card-${sub.id}`}
                    onClick={() => setSubcategory(sub.id)}
                    className="text-left p-4 cad-card-interactive flex flex-col justify-between gap-3 group h-full"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2.5">
                        <div className="w-9 h-9 rounded-[8px] bg-[#1B1C20] border border-[#303238] inline-flex items-center justify-center shrink-0">
                          {SUBCATEGORY_ICONS[sub.id] || DISCIPLINE_ICON_SM[activeDiscipline.id]}
                        </div>
                        <span className="text-[10.5px] font-math-mono text-[#92959D] bg-[#1B1C20] border border-[#303238] px-2 py-0.5 rounded-[5px] shrink-0">
                          {count} {count === 1 ? 'Tool' : 'Tools'}
                        </span>
                      </div>

                      <h3 className="text-[14px] font-semibold text-[#E8E9EC] group-hover:text-white mt-3.5">
                        {sub.title}
                      </h3>
                      <p className="text-[11.5px] text-[#92959D] mt-1 leading-relaxed line-clamp-2">
                        {sub.shortDesc}
                      </p>
                    </div>

                    <div className="pt-2.5 border-t border-[#303238] flex items-center justify-between text-[11px] font-medium text-[#92959D] group-hover:text-[#E8E9EC]">
                      <span>Browse solvers</span>
                      <ArrowRight className="w-3.5 h-3.5 text-[#666971] group-hover:text-[#1685F8] transition-transform group-hover:translate-x-0.5" />
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </section>
      ) : (
        /* LEVEL 1: Compact, Uniform 5 Discipline Hub Cards ONLY */
        <div
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5 gap-3.5"
          data-testid="discipline-grid"
        >
          {DISCIPLINES.map((disc) => {
            const discSubCount = getSubcategoriesForDiscipline(disc.id).length;
            const discToolCount = ENGINEERING_TOOL_CATALOG.filter(
              (t) => t.discipline === disc.id
            ).length;

            return (
              <button
                key={disc.id}
                type="button"
                data-testid={`discipline-card-${disc.id}`}
                onClick={() => setDiscipline(disc.id)}
                className="text-left cad-card-interactive p-4 sm:p-5 flex flex-col justify-between gap-4 group h-full relative overflow-hidden"
              >
                <span
                  aria-hidden="true"
                  className="absolute top-0 inset-x-0 h-[2px] opacity-55 group-hover:opacity-100 transition-opacity"
                  style={{ background: `linear-gradient(90deg, ${disc.accentHex} 0%, transparent 90%)` }}
                />
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="w-10 h-10 rounded-[10px] bg-[#1B1C20] border border-[#303238] inline-flex items-center justify-center shrink-0">
                      {DISCIPLINE_ICONS[disc.id]}
                    </div>
                    <ArrowRight className="w-4 h-4 text-[#666971] group-hover:text-[#1685F8] shrink-0 transition-transform group-hover:translate-x-0.5 mt-1" />
                  </div>

                  <h2 className="text-[14.5px] font-semibold text-[#E8E9EC] group-hover:text-white mt-4 leading-snug">
                    {disc.title}
                  </h2>
                  <p
                    className="text-[11px] font-medium mt-1 truncate"
                    style={{ color: disc.accentHex }}
                  >
                    {disc.subtitle}
                  </p>
                  <p className="text-[11.5px] text-[#92959D] mt-2 line-clamp-3 leading-relaxed">
                    {disc.description}
                  </p>
                </div>

                <div className="pt-3 border-t border-[#303238] flex items-center justify-between text-[11px] font-math-mono text-[#92959D]">
                  <span>{discSubCount} Groups</span>
                  <span className="text-[#E8E9EC] font-semibold">{discToolCount} Tools</span>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
