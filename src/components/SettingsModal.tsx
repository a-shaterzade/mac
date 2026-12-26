import React from 'react';
import { RotateCcw, X } from 'lucide-react';
import { AppSettings, DEFAULT_SETTINGS } from '../math_engine/types';
import { CustomSelect } from './CustomSelect';

interface SettingsModalProps {
  open: boolean;
  settings: AppSettings;
  onUpdate: (updates: Partial<AppSettings>) => void;
  onResetDefaults?: () => void;
  onClose: () => void;
}

interface ToggleSwitchRowProps {
  id: string;
  label: string;
  description?: string;
  checked: boolean;
  onChange: (nextVal: boolean) => void;
}

const ToggleSwitchRow: React.FC<ToggleSwitchRowProps> = ({
  id,
  label,
  description,
  checked,
  onChange,
}) => (
  <div className="flex items-center justify-between gap-3">
    <div className="min-w-0">
      <label htmlFor={id} className="text-[#E8E9EC] cursor-pointer select-none block">
        {label}
      </label>
      {description && (
        <span className="text-[11px] text-[#666971] block mt-0.5">{description}</span>
      )}
    </div>
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="inline-flex items-center gap-2 shrink-0 focus:outline-none group cursor-pointer"
    >
      <span
        className={`text-[10px] font-semibold tracking-wider uppercase w-6 text-right ${
          checked ? 'text-[#1685F8]' : 'text-[#666971]'
        }`}
      >
        {checked ? 'ON' : 'OFF'}
      </span>
      <span
        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors ${
          checked
            ? 'bg-[#1685F8] border-[#1685F8]'
            : 'bg-[#1B1C20] border-[#3F424A] group-hover:border-[#525660]'
        }`}
      >
        <span
          className={`inline-block h-3.5 w-3.5 transform rounded-full bg-[#FFFFFF] shadow transition-transform ${
            checked ? 'translate-x-[18px]' : 'translate-x-[3px]'
          }`}
        />
      </span>
    </button>
  </div>
);

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  settings,
  onUpdate,
  onResetDefaults,
  onClose,
}) => {
  if (!open) return null;

  const handleReset = () => {
    if (onResetDefaults) {
      onResetDefaults();
    } else {
      onUpdate(DEFAULT_SETTINGS);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-title"
      data-testid="settings-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center cad-modal-overlay p-4"
    >
      <section className="w-full max-w-[540px] max-h-[88vh] cad-modal-surface rounded-xl overflow-hidden flex flex-col">
        <div className="min-h-[48px] px-4 py-2.5 cad-panel-header flex items-center justify-between shrink-0">
          <h2 id="settings-title" className="text-[11.5px] font-semibold tracking-[0.08em] uppercase text-[#E8E9EC]">
            Engine Settings
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Settings"
            className="w-7 h-7 inline-flex items-center justify-center rounded-md cad-btn-secondary text-[#92959D] hover:text-[#E8E9EC]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 flex flex-col gap-5 text-xs overflow-y-auto">
          {/* Computation Section */}
          <div className="flex flex-col gap-3">
            <h3 className="text-[10.5px] font-semibold tracking-[0.08em] uppercase text-[#B4B7C0] pb-1.5 border-b border-[#303238]">
              Computation
            </h3>

            <div className="flex items-center justify-between gap-3">
              <span className="text-[#E8E9EC]">Trigonometric Angle Mode</span>
              <CustomSelect
                ariaLabel="Trigonometric Angle Mode"
                testId="select-angle-mode"
                value={settings.angleMode}
                onChange={(val) => onUpdate({ angleMode: val as AppSettings['angleMode'] })}
                options={[
                  { value: 'radians', label: 'Radians' },
                  { value: 'degrees', label: 'Degrees' },
                ]}
                className="min-w-[160px]"
              />
            </div>

            <div className="flex items-center justify-between gap-3">
              <span className="text-[#E8E9EC]">Answer Output Mode</span>
              <CustomSelect
                ariaLabel="Answer Output Mode"
                testId="select-answer-mode"
                value={settings.answerMode}
                onChange={(val) => onUpdate({ answerMode: val as AppSettings['answerMode'] })}
                options={[
                  { value: 'auto', label: 'Auto (Default)' },
                  { value: 'exact', label: 'Exact / Symbolic' },
                  { value: 'decimal', label: 'Decimal' },
                  { value: 'both', label: 'Both' },
                ]}
                className="min-w-[160px]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
              <label className="flex flex-col gap-1">
                <span className="text-[11px] text-[#92959D]">Decimal Precision</span>
                <input
                  type="number"
                  min={2}
                  max={12}
                  data-testid="input-decimal-precision"
                  value={settings.decimalPrecision}
                  onChange={(e) => {
                    const v = Math.max(2, Math.min(12, Number(e.target.value) || 6));
                    onUpdate({ decimalPrecision: v });
                  }}
                  className="w-full cad-input rounded-md px-2.5 py-1.5 text-xs font-math-mono tabular-nums"
                />
              </label>

              <label className="flex flex-col gap-1">
                <span className="text-[11px] text-[#92959D]">Timeout (sec)</span>
                <input
                  type="number"
                  min={2}
                  max={60}
                  data-testid="input-calc-timeout"
                  value={settings.calculationTimeoutSec}
                  onChange={(e) => {
                    const v = Math.max(2, Math.min(60, Number(e.target.value) || 8));
                    onUpdate({ calculationTimeoutSec: v });
                  }}
                  className="w-full cad-input rounded-md px-2.5 py-1.5 text-xs font-math-mono tabular-nums"
                />
              </label>

              <label className="flex flex-col gap-1">
                <span className="text-[11px] text-[#92959D]">Max Expr Length</span>
                <input
                  type="number"
                  min={100}
                  max={10000}
                  step={100}
                  data-testid="input-max-expr-len"
                  value={settings.maxExpressionLength}
                  onChange={(e) => {
                    const v = Math.max(100, Math.min(10000, Number(e.target.value) || 2000));
                    onUpdate({ maxExpressionLength: v });
                  }}
                  className="w-full cad-input rounded-md px-2.5 py-1.5 text-xs font-math-mono tabular-nums"
                />
              </label>
            </div>

            <ToggleSwitchRow
              id="switch-implicit-mult"
              label="Implicit Multiplication (e.g. 2x)"
              checked={Boolean(settings.implicitMultiplication)}
              onChange={(val) => onUpdate({ implicitMultiplication: val })}
            />
          </div>

          {/* Display & Output Section */}
          <div className="flex flex-col gap-3">
            <h3 className="text-[10.5px] font-semibold tracking-[0.08em] uppercase text-[#B4B7C0] pb-1.5 border-b border-[#303238]">
              Display &amp; Output
            </h3>

            <div className="flex items-center justify-between gap-3">
              <span className="text-[#E8E9EC]">Solution Detail Level</span>
              <CustomSelect
                ariaLabel="Solution Detail Level"
                testId="select-detail-level"
                value={settings.stepDetailLevel}
                onChange={(val) => onUpdate({ stepDetailLevel: val as AppSettings['stepDetailLevel'] })}
                options={[
                  { value: 'detailed', label: 'Detailed Breakdown' },
                  { value: 'compact', label: 'Compact Summary' },
                ]}
                className="min-w-[170px]"
              />
            </div>

            <div className="flex items-center justify-between gap-3">
              <span className="text-[#E8E9EC]">Clipboard Copy Format</span>
              <CustomSelect
                ariaLabel="Clipboard Copy Format"
                testId="select-copy-format"
                value={settings.copyFormat || 'symbolic'}
                onChange={(val) => onUpdate({ copyFormat: val as AppSettings['copyFormat'] })}
                options={[
                  { value: 'symbolic', label: 'Formatted Text' },
                  { value: 'latex', label: 'LaTeX Source' },
                  { value: 'raw', label: 'Raw Expression' },
                ]}
                className="min-w-[170px]"
              />
            </div>

            <ToggleSwitchRow
              id="switch-show-solution"
              label="Show Solution"
              description="Display step-by-step educational solution breakdown (final result always stays visible)"
              checked={settings.showSolution !== false}
              onChange={(val) => onUpdate({ showSolution: val })}
            />

            <ToggleSwitchRow
              id="switch-show-concepts"
              label="Show Concepts Used Panel"
              checked={settings.showConcepts !== false}
              onChange={(val) => onUpdate({ showConcepts: val })}
            />

            <ToggleSwitchRow
              id="switch-domain-warnings"
              label="Show Domain Restrictions & Extraneous Checks"
              checked={Boolean(settings.showDomainWarnings)}
              onChange={(val) => onUpdate({ showDomainWarnings: val })}
            />

            <ToggleSwitchRow
              id="switch-verification"
              label="Show Answer Verification Notes"
              checked={Boolean(settings.showVerification)}
              onChange={(val) => onUpdate({ showVerification: val })}
            />

            <ToggleSwitchRow
              id="switch-compact-density"
              label="Compact Interface Density"
              description="Reduces vertical spacing inside result cards and breakdown rows"
              checked={Boolean(settings.compactDensity)}
              onChange={(val) => onUpdate({ compactDensity: val })}
            />
          </div>

          {/* Workspace & Graphs Section */}
          <div className="flex flex-col gap-3">
            <h3 className="text-[10.5px] font-semibold tracking-[0.08em] uppercase text-[#B4B7C0] pb-1.5 border-b border-[#303238]">
              Workspace &amp; Graphs
            </h3>

            <ToggleSwitchRow
              id="switch-show-examples"
              label="Show Examples Toolbar"
              checked={Boolean(settings.showExamples)}
              onChange={(val) => onUpdate({ showExamples: val })}
            />

            <ToggleSwitchRow
              id="switch-auto-save-history"
              label="Auto-Save Calculator History"
              description="Automatically record computed expressions to History"
              checked={settings.autoSaveHistory !== false}
              onChange={(val) => onUpdate({ autoSaveHistory: val })}
            />

            <ToggleSwitchRow
              id="switch-graph-grid"
              label="Show Graph Coordinate Grid"
              checked={Boolean(settings.graphGrid)}
              onChange={(val) => onUpdate({ graphGrid: val })}
            />

            <ToggleSwitchRow
              id="switch-graph-extrema"
              label="Highlight Graph Extrema & Key Points"
              checked={Boolean(settings.graphShowExtrema)}
              onChange={(val) => onUpdate({ graphShowExtrema: val })}
            />
          </div>
        </div>

        <div className="px-5 py-3 border-t border-[#303238] bg-[#1B1C20] flex items-center justify-between gap-3 shrink-0">
          <button
            type="button"
            data-testid="settings-reset-btn"
            onClick={handleReset}
            className="px-3 py-1.5 cad-btn-secondary text-xs font-medium text-[#92959D] hover:text-[#E8E9EC] inline-flex items-center gap-1.5"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset Defaults</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 cad-btn-primary text-xs font-semibold"
          >
            Done
          </button>
        </div>
      </section>
    </div>
  );
};
