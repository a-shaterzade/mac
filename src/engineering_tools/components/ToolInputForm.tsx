import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Plus, Sigma, Trash2 } from 'lucide-react';
import { CustomSelect, CustomSelectOption } from '../../components/CustomSelect';
import { THERMO_SUBSTANCES } from '../thermodynamics/thermoProperties';
import { TOOL_FORM_SCHEMAS } from '../shared/formSchemas';
import {
  isSymbolicFieldInput,
  parseEngineeringSymbolicInput,
  SymbolicInputResult,
} from '../shared/symbolicInput';
import { AnyToolFormState } from '../shared/toolFormDefaults';
import { EngineeringToolId, SharedEngineeringVariable } from '../shared/types';
import {
  areUnitsCompatible,
  convertBetweenUnits,
  UNIT_GROUPS,
} from '../shared/unitBridge';
import { SymbolicKeyboard } from './SymbolicKeyboard';

interface ToolInputFormProps {
  toolId: EngineeringToolId;
  modeId: string;
  state: AnyToolFormState;
  onChange: (updates: AnyToolFormState) => void;
  sharedVariables: SharedEngineeringVariable[];
  symbolicDrafts?: Record<string, string>;
  symbolicErrors?: Record<string, string>;
  onSymbolicDraftChange?: (fieldKey: string, raw: string | null) => void;
  onSymbolicErrorChange?: (fieldKey: string, error: string | null) => void;
}

interface ActiveSymbolicTarget {
  fieldKey: string;
  label: string;
  anchorRect: DOMRect | null;
  getAnchorRect: () => DOMRect | null;
  getInput: () => HTMLInputElement | null;
  getRawValue: () => string;
  applyRawValue: (next: string) => void;
}

interface SymbolicFieldCtxValue {
  toolId: EngineeringToolId;
  modeId: string;
  sharedVariables: SharedEngineeringVariable[];
  drafts: Record<string, string>;
  setDraft: (fieldKey: string, raw: string | null) => void;
  setError: (fieldKey: string, error: string | null) => void;
  activeKey: string | null;
  toggleKeyboard: (target: ActiveSymbolicTarget) => void;
  updateActiveTarget: (target: ActiveSymbolicTarget) => void;
  closeKeyboard: () => void;
}

const SymbolicFieldContext = createContext<SymbolicFieldCtxValue | null>(null);

interface FieldRowProps {
  fieldKey?: string;
  label: string;
  value: number | string;
  onValueChange: (val: any) => void;
  unitValue?: string;
  unitOptions?: readonly CustomSelectOption[];
  onUnitChange?: (u: string) => void;
  sharedVariables?: SharedEngineeringVariable[];
  step?: string;
  hint?: string;
}

const FieldRow: React.FC<FieldRowProps> = ({
  fieldKey,
  label,
  value,
  onValueChange,
  unitValue,
  unitOptions,
  onUnitChange,
  sharedVariables = [],
  hint,
}) => {
  const ctx = useContext(SymbolicFieldContext);
  const inputRef = useRef<HTMLInputElement>(null);
  const toggleBtnRef = useRef<HTMLButtonElement>(null);
  const resolvedKey = fieldKey || `${ctx?.toolId || 'tool'}:${ctx?.modeId || 'mode'}:${label}`;
  const effectiveVars = sharedVariables.length > 0 ? sharedVariables : ctx?.sharedVariables || [];

  const draft = ctx?.drafts[resolvedKey];
  const displayValue = draft !== undefined ? draft : value === null || value === undefined ? '' : String(value);
  const [localPreview, setLocalPreview] = useState<SymbolicInputResult | null>(null);

  const compatibleVars = unitValue !== undefined
    ? effectiveVars.filter((v) =>
        !unitValue ? v.unitId === '' : areUnitsCompatible(v.unitId, unitValue)
      )
    : effectiveVars;

  const evaluateAndCommit = useCallback(
    (raw: string, nextTargetUnit?: string) => {
      const targetUnit = nextTargetUnit !== undefined ? nextTargetUnit : unitValue;
      const trimmed = raw.trim();

      if (trimmed === '') {
        ctx?.setDraft(resolvedKey, null);
        ctx?.setError(resolvedKey, null);
        setLocalPreview(null);
        onValueChange('');
        return;
      }

      if (!isSymbolicFieldInput(raw)) {
        const parsed = Number(trimmed);
        ctx?.setDraft(resolvedKey, null);
        if (Number.isFinite(parsed)) {
          ctx?.setError(resolvedKey, null);
          setLocalPreview(null);
          onValueChange(parsed);
        } else {
          ctx?.setError(resolvedKey, 'Enter a valid number.');
          setLocalPreview({
            ok: false,
            isSymbolic: false,
            symbolicRaw: raw,
            error: 'Enter a valid number.',
          });
        }
        return;
      }

      // Keep symbolic text intact while editing
      ctx?.setDraft(resolvedKey, raw);
      const res = parseEngineeringSymbolicInput(raw, {
        targetUnit,
        sharedVariables: effectiveVars,
        fieldLabel: label,
      });
      setLocalPreview(res);

      if (res.ok && res.convertedValue !== undefined) {
        ctx?.setError(resolvedKey, null);
        onValueChange(res.convertedValue);
      } else {
        ctx?.setError(resolvedKey, res.error || 'Invalid symbolic expression.');
      }
    },
    [ctx, effectiveVars, label, onValueChange, resolvedKey, unitValue]
  );

  // Re-evaluate existing symbolic draft if the field's target unit changes
  const prevUnitRef = useRef<string | undefined>(unitValue);
  useEffect(() => {
    if (prevUnitRef.current !== unitValue) {
      prevUnitRef.current = unitValue;
      if (draft !== undefined && draft.trim() !== '') {
        evaluateAndCommit(draft, unitValue);
      }
    }
  }, [unitValue, draft, evaluateAndCommit]);

  // Clear preview if draft was wiped externally (e.g. Reset)
  useEffect(() => {
    if (draft === undefined && localPreview !== null) {
      setLocalPreview(null);
    }
  }, [draft, localPreview]);

  const makeTarget = useCallback((): ActiveSymbolicTarget => {
    const getRect = () =>
      toggleBtnRef.current?.getBoundingClientRect() ||
      inputRef.current?.getBoundingClientRect() ||
      null;
    return {
      fieldKey: resolvedKey,
      label,
      anchorRect: getRect(),
      getAnchorRect: getRect,
      getInput: () => inputRef.current,
      getRawValue: () => displayValue,
      applyRawValue: (nextRaw: string) => evaluateAndCommit(nextRaw),
    };
  }, [displayValue, evaluateAndCommit, label, resolvedKey]);

  const isKbActive = ctx?.activeKey === resolvedKey;
  const hasError = !!localPreview && !localPreview.ok && !!localPreview.error;
  const showSymbolicPreview =
    !!localPreview && localPreview.ok && localPreview.isSymbolic && displayValue.trim() !== '';

  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center justify-between gap-2 min-h-[24px]">
        <label className="text-[11.5px] font-medium text-[#92959D] truncate">{label}</label>
        {compatibleVars.length > 0 && (
          <CustomSelect
            ariaLabel={`Use saved variable for ${label}`}
            value=""
            placeholder="Use Var"
            resetAfterSelect
            align="right"
            className="py-0.5 px-1.5 text-[10.5px] border-[#303238] bg-[#1B1C20]"
            menuClassName="w-[230px]"
            options={compatibleVars.map((v) => ({
              value: v.id,
              label: `${v.name}: ${v.formatted}`,
            }))}
            onChange={(varId) => {
              const found = compatibleVars.find((v) => v.id === varId);
              if (!found) return;
              ctx?.setDraft(resolvedKey, null);
              ctx?.setError(resolvedKey, null);
              setLocalPreview(null);
              try {
                const converted =
                  unitValue && found.unitId
                    ? convertBetweenUnits(found.value, found.unitId, unitValue)
                    : found.value;
                onValueChange(Number(converted.toPrecision(6)));
              } catch {
                onValueChange(found.value);
              }
            }}
          />
        )}
      </div>
      <div className="flex items-center gap-1.5">
        <div className="relative flex-1 min-w-0 flex items-center">
          <input
            ref={inputRef}
            type="text"
            inputMode="text"
            autoComplete="off"
            spellCheck={false}
            data-symbolic-input="true"
            aria-label={label}
            aria-invalid={hasError ? true : undefined}
            value={displayValue}
            onFocus={() => {
              if (ctx?.activeKey && ctx.activeKey !== resolvedKey) {
                ctx.updateActiveTarget(makeTarget());
              }
            }}
            onChange={(e) => {
              evaluateAndCommit(e.target.value);
            }}
            className={`w-full min-w-0 cad-input rounded-md pl-2.5 pr-7 py-1.5 text-xs font-math-mono tabular-nums ${
              hasError ? 'border-[#EF4444]/70 focus:border-[#EF4444]' : ''
            }`}
          />
          {ctx && (
            <button
              ref={toggleBtnRef}
              type="button"
              tabIndex={-1}
              data-symbolic-toggle="true"
              data-testid={`symbolic-toggle-${resolvedKey}`}
              aria-label={`Toggle symbolic keyboard for ${label}`}
              title="Symbolic keyboard (π, √, sin, units)"
              onClick={() => ctx.toggleKeyboard(makeTarget())}
              className={`absolute right-1 w-5 h-5 rounded-[4px] inline-flex items-center justify-center transition-colors ${
                isKbActive
                  ? 'bg-[#1685F8] text-white'
                  : 'text-[#666971] hover:text-[#E8E9EC] hover:bg-[#2C2F36]'
              }`}
            >
              <Sigma className="w-3 h-3" />
            </button>
          )}
        </div>
        {unitOptions && unitValue !== undefined && onUnitChange && (
          <CustomSelect
            ariaLabel={`${label} unit`}
            value={unitValue}
            options={[...unitOptions]}
            onChange={(u) => {
              onUnitChange(u);
              if (draft !== undefined && draft.trim() !== '') {
                evaluateAndCommit(draft, u);
              }
            }}
            className="min-w-[82px] py-1.5 font-math-mono"
            align="right"
          />
        )}
      </div>
      {hasError && (
        <span
          role="alert"
          data-testid={`symbolic-error-${resolvedKey}`}
          className="text-[10.5px] text-[#FCA5A5] leading-snug"
        >
          {localPreview.error}
        </span>
      )}
      {!hasError && showSymbolicPreview && (
        <span
          data-testid={`symbolic-preview-${resolvedKey}`}
          className="text-[10.5px] font-math-mono text-[#7DD3FC] leading-snug truncate"
        >
          {localPreview.exactDisplay && localPreview.approxDisplay
            ? `= ${localPreview.exactDisplay} (≈ ${localPreview.approxDisplay})`
            : localPreview.convertedNote
            ? `→ ${localPreview.convertedNote}`
            : `≈ ${localPreview.approxDisplay}`}
          {localPreview.exactDisplay && localPreview.convertedNote
            ? ` → ${localPreview.convertedNote}`
            : ''}
        </span>
      )}
      {!hasError && !showSymbolicPreview && hint && (
        <span className="text-[10.5px] text-[#666971]">{hint}</span>
      )}
    </div>
  );
};

const UnitOnlyRow: React.FC<{
  label: string;
  value: string;
  options: readonly CustomSelectOption[];
  onChange: (v: string) => void;
}> = ({ label, value, options, onChange }) => (
  <div className="flex flex-col gap-1">
    <label className="text-[11.5px] font-medium text-[#92959D]">{label}</label>
    <CustomSelect
      ariaLabel={label}
      value={value}
      options={[...options]}
      onChange={onChange}
      className="w-full py-1.5 font-math-mono"
    />
  </div>
);

export const ToolInputForm: React.FC<ToolInputFormProps> = ({
  toolId,
  modeId,
  state,
  onChange,
  sharedVariables,
  symbolicDrafts,
  symbolicErrors: _symbolicErrors,
  onSymbolicDraftChange,
  onSymbolicErrorChange,
}) => {
  const [internalDrafts, setInternalDrafts] = useState<Record<string, string>>({});
  const drafts = symbolicDrafts ?? internalDrafts;
  const activeTargetRef = useRef<ActiveSymbolicTarget | null>(null);
  const [activeMeta, setActiveMeta] = useState<{
    fieldKey: string;
    label: string;
    anchorRect: DOMRect | null;
  } | null>(null);

  const setDraft = useCallback(
    (fieldKey: string, raw: string | null) => {
      if (onSymbolicDraftChange) {
        onSymbolicDraftChange(fieldKey, raw);
      } else {
        setInternalDrafts((prev) => {
          const next = { ...prev };
          if (raw === null) delete next[fieldKey];
          else next[fieldKey] = raw;
          return next;
        });
      }
    },
    [onSymbolicDraftChange]
  );

  const setError = useCallback(
    (fieldKey: string, error: string | null) => {
      onSymbolicErrorChange?.(fieldKey, error);
    },
    [onSymbolicErrorChange]
  );

  const closeKeyboard = useCallback(() => {
    activeTargetRef.current = null;
    setActiveMeta(null);
  }, []);

  useEffect(() => {
    closeKeyboard();
  }, [toolId, modeId, closeKeyboard]);

  const toggleKeyboard = useCallback((target: ActiveSymbolicTarget) => {
    if (activeTargetRef.current?.fieldKey === target.fieldKey) {
      activeTargetRef.current = null;
      setActiveMeta(null);
      return;
    }
    activeTargetRef.current = target;
    setActiveMeta({
      fieldKey: target.fieldKey,
      label: target.label,
      anchorRect: target.anchorRect,
    });
    const el = target.getInput();
    if (el) el.focus();
  }, []);

  const getActiveAnchorRect = useCallback(
    () => activeTargetRef.current?.getAnchorRect() ?? null,
    []
  );

  const updateActiveTarget = useCallback((target: ActiveSymbolicTarget) => {
    activeTargetRef.current = target;
    setActiveMeta({
      fieldKey: target.fieldKey,
      label: target.label,
      anchorRect: target.anchorRect,
    });
  }, []);

  const handleKbInsert = useCallback((text: string, cursorOffset = 0) => {
    const target = activeTargetRef.current;
    if (!target) return;
    const el = target.getInput();
    const cur = el ? el.value : target.getRawValue();
    const start = el && el.selectionStart !== null ? el.selectionStart : cur.length;
    const end = el && el.selectionEnd !== null ? el.selectionEnd : cur.length;
    const nextVal = cur.slice(0, start) + text + cur.slice(end);
    target.applyRawValue(nextVal);
    const nextPos = Math.max(0, start + text.length + cursorOffset);
    requestAnimationFrame(() => {
      const refEl = target.getInput();
      if (refEl) {
        refEl.focus();
        try {
          refEl.setSelectionRange(nextPos, nextPos);
        } catch {
          // ignore
        }
      }
    });
  }, []);

  const handleKbBackspace = useCallback(() => {
    const target = activeTargetRef.current;
    if (!target) return;
    const el = target.getInput();
    const cur = el ? el.value : target.getRawValue();
    const start = el && el.selectionStart !== null ? el.selectionStart : cur.length;
    const end = el && el.selectionEnd !== null ? el.selectionEnd : cur.length;
    let nextVal: string;
    let nextPos: number;
    if (start !== end) {
      nextVal = cur.slice(0, start) + cur.slice(end);
      nextPos = start;
    } else if (start > 0) {
      nextVal = cur.slice(0, start - 1) + cur.slice(end);
      nextPos = start - 1;
    } else {
      return;
    }
    target.applyRawValue(nextVal);
    requestAnimationFrame(() => {
      const refEl = target.getInput();
      if (refEl) {
        refEl.focus();
        try {
          refEl.setSelectionRange(nextPos, nextPos);
        } catch {
          // ignore
        }
      }
    });
  }, []);

  const handleKbClear = useCallback(() => {
    const target = activeTargetRef.current;
    if (!target) return;
    target.applyRawValue('');
    requestAnimationFrame(() => {
      target.getInput()?.focus();
    });
  }, []);

  const set = (key: string, val: unknown) => onChange({ ...state, [key]: val });

  const renderFormBody = (): React.ReactNode => {

  // 1. FORCE CALCULATOR
  if (toolId === 'force') {
    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {(modeId === 'compute_force' || modeId === 'compute_accel') && (
          <FieldRow
            label="Mass (m)"
            value={state.mass}
            onValueChange={(v) => set('mass', v)}
            unitValue={state.massUnit}
            unitOptions={UNIT_GROUPS.mass}
            onUnitChange={(u) => set('massUnit', u)}
            sharedVariables={sharedVariables}
          />
        )}
        {(modeId === 'compute_force' || modeId === 'compute_mass') && (
          <FieldRow
            label="Acceleration (a)"
            value={state.accel}
            onValueChange={(v) => set('accel', v)}
            unitValue={state.accelUnit}
            unitOptions={UNIT_GROUPS.accel}
            onUnitChange={(u) => set('accelUnit', u)}
            sharedVariables={sharedVariables}
          />
        )}
        {(modeId === 'compute_mass' || modeId === 'compute_accel' || modeId === 'convert_force') && (
          <FieldRow
            label="Force (F)"
            value={state.force}
            onValueChange={(v) => set('force', v)}
            unitValue={state.forceUnit}
            unitOptions={UNIT_GROUPS.force}
            onUnitChange={(u) => set('forceUnit', u)}
            sharedVariables={sharedVariables}
          />
        )}
        {(modeId === 'compute_force' || modeId === 'convert_force' || modeId === 'components_3d') && (
          <UnitOnlyRow
            label="Output Force Unit"
            value={state.outputForceUnit}
            options={UNIT_GROUPS.force}
            onChange={(u) => set('outputForceUnit', u)}
          />
        )}
        {modeId === 'compute_mass' && (
          <UnitOnlyRow
            label="Output Mass Unit"
            value={state.outputMassUnit}
            options={UNIT_GROUPS.mass}
            onChange={(u) => set('outputMassUnit', u)}
          />
        )}
        {modeId === 'compute_accel' && (
          <UnitOnlyRow
            label="Output Acceleration Unit"
            value={state.outputAccelUnit}
            options={UNIT_GROUPS.accel}
            onChange={(u) => set('outputAccelUnit', u)}
          />
        )}
        {modeId === 'components_3d' && (
          <>
            <UnitOnlyRow
              label="Input Mode"
              value={state.compInputKind}
              options={[
                { value: 'angles', label: 'Magnitude + Direction Angles (θx, θy, θz)' },
                { value: 'vector', label: 'Cartesian Vector (Fx, Fy, Fz)' },
              ]}
              onChange={(v) => set('compInputKind', v)}
            />
            <UnitOnlyRow
              label="Input Force Unit"
              value={state.forceUnit}
              options={UNIT_GROUPS.force}
              onChange={(u) => set('forceUnit', u)}
            />
            {state.compInputKind === 'angles' ? (
              <>
                <FieldRow label="Force Magnitude |F|" value={state.force} onValueChange={(v) => set('force', v)} sharedVariables={sharedVariables} />
                <FieldRow label="Direction Angle θx (deg)" value={state.thetaXDeg} onValueChange={(v) => set('thetaXDeg', v)} />
                <FieldRow label="Direction Angle θy (deg)" value={state.thetaYDeg} onValueChange={(v) => set('thetaYDeg', v)} />
                <FieldRow label="Direction Angle θz (deg)" value={state.thetaZDeg} onValueChange={(v) => set('thetaZDeg', v)} />
              </>
            ) : (
              <>
                <FieldRow label="Fx Component" value={state.fx} onValueChange={(v) => set('fx', v)} />
                <FieldRow label="Fy Component" value={state.fy} onValueChange={(v) => set('fy', v)} />
                <FieldRow label="Fz Component" value={state.fz} onValueChange={(v) => set('fz', v)} />
              </>
            )}
          </>
        )}
      </div>
    );
  }

  // 2. MOMENT & TORQUE
  if (toolId === 'moment') {
    if (modeId === 'scalar_moment' || modeId === 'solve_force' || modeId === 'solve_arm') {
      return (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {modeId !== 'solve_force' && (
            <FieldRow
              label="Force (F)"
              value={state.force}
              onValueChange={(v) => set('force', v)}
              unitValue={state.forceUnit}
              unitOptions={UNIT_GROUPS.force}
              onUnitChange={(u) => set('forceUnit', u)}
              sharedVariables={sharedVariables}
            />
          )}
          {modeId !== 'solve_arm' && (
            <FieldRow
              label="Lever Arm Distance (d)"
              value={state.distance}
              onValueChange={(v) => set('distance', v)}
              unitValue={state.lengthUnit}
              unitOptions={UNIT_GROUPS.length}
              onUnitChange={(u) => set('lengthUnit', u)}
              sharedVariables={sharedVariables}
            />
          )}
          {modeId !== 'scalar_moment' && (
            <FieldRow
              label="Target Moment (M)"
              value={state.moment}
              onValueChange={(v) => set('moment', v)}
              unitValue={state.momentUnit}
              unitOptions={UNIT_GROUPS.moment}
              onUnitChange={(u) => set('momentUnit', u)}
              sharedVariables={sharedVariables}
            />
          )}
          <FieldRow label="Angle θ between r & F (deg)" value={state.angleDeg} onValueChange={(v) => set('angleDeg', v)} />
          {modeId === 'scalar_moment' && (
            <UnitOnlyRow
              label="Output Moment Unit"
              value={state.outputMomentUnit}
              options={UNIT_GROUPS.moment}
              onChange={(u) => set('outputMomentUnit', u)}
            />
          )}
          {modeId === 'solve_force' && (
            <UnitOnlyRow label="Output Force Unit" value={state.forceUnit} options={UNIT_GROUPS.force} onChange={(u) => set('forceUnit', u)} />
          )}
          {modeId === 'solve_arm' && (
            <UnitOnlyRow label="Output Distance Unit" value={state.lengthUnit} options={UNIT_GROUPS.length} onChange={(u) => set('lengthUnit', u)} />
          )}
        </div>
      );
    }

    const isAboutO = modeId === 'about_point_3d';
    return (
      <div className="flex flex-col gap-3">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <UnitOnlyRow label="Coordinate Unit" value={state.lengthUnit} options={UNIT_GROUPS.length} onChange={(u) => set('lengthUnit', u)} />
          <UnitOnlyRow label="Force Unit" value={state.forceUnit} options={UNIT_GROUPS.force} onChange={(u) => set('forceUnit', u)} />
          <UnitOnlyRow label="Output Moment Unit" value={state.outputMomentUnit} options={UNIT_GROUPS.moment} onChange={(u) => set('outputMomentUnit', u)} />
        </div>
        {isAboutO ? (
          <>
            <div className="grid grid-cols-3 gap-2">
              <FieldRow label="Reference Ox" value={state.ox} onValueChange={(v) => set('ox', v)} />
              <FieldRow label="Reference Oy" value={state.oy} onValueChange={(v) => set('oy', v)} />
              <FieldRow label="Reference Oz" value={state.oz} onValueChange={(v) => set('oz', v)} />
            </div>
            <div className="grid grid-cols-3 gap-2">
              <FieldRow label="Point Px" value={state.px} onValueChange={(v) => set('px', v)} />
              <FieldRow label="Point Py" value={state.py} onValueChange={(v) => set('py', v)} />
              <FieldRow label="Point Pz" value={state.pz} onValueChange={(v) => set('pz', v)} />
            </div>
          </>
        ) : (
          <div className="grid grid-cols-3 gap-2">
            <FieldRow label="Position rx" value={state.rx} onValueChange={(v) => set('rx', v)} />
            <FieldRow label="Position ry" value={state.ry} onValueChange={(v) => set('ry', v)} />
            <FieldRow label="Position rz" value={state.rz} onValueChange={(v) => set('rz', v)} />
          </div>
        )}
        <div className="grid grid-cols-3 gap-2">
          <FieldRow label="Force Fx" value={state.fx} onValueChange={(v) => set('fx', v)} />
          <FieldRow label="Force Fy" value={state.fy} onValueChange={(v) => set('fy', v)} />
          <FieldRow label="Force Fz" value={state.fz} onValueChange={(v) => set('fz', v)} />
        </div>
      </div>
    );
  }

  // 3. STATICS CALCULATOR
  if (toolId === 'statics') {
    if (modeId === 'support_reactions') {
      const loads = (state.loads || []) as Array<{ kind: 'point' | 'udl' | 'moment'; magnitude: number; posA: number; posB?: number }>;
      return (
        <div className="flex flex-col gap-3">
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            <UnitOnlyRow label="Force Unit" value={state.forceUnit} options={UNIT_GROUPS.force} onChange={(u) => set('forceUnit', u)} />
            <UnitOnlyRow label="Length Unit" value={state.lengthUnit} options={UNIT_GROUPS.length} onChange={(u) => set('lengthUnit', u)} />
            <UnitOnlyRow label="UDL Unit" value={state.lineLoadUnit} options={UNIT_GROUPS.lineLoad} onChange={(u) => set('lineLoadUnit', u)} />
          </div>
          <div className="grid grid-cols-3 gap-2">
            <FieldRow label="Span Length L" value={state.spanLength} onValueChange={(v) => set('spanLength', v)} />
            <FieldRow label="Pin Support xA" value={state.supportAPos} onValueChange={(v) => set('supportAPos', v)} />
            <FieldRow label="Roller Support xB" value={state.supportBPos} onValueChange={(v) => set('supportBPos', v)} />
          </div>
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#92959D]">Applied Loads</span>
            <button
              type="button"
              onClick={() => set('loads', [...loads, { kind: 'point', magnitude: '', posA: '', posB: '' }])}
              className="px-2 py-1 rounded border border-[#3F424A] bg-[#25272C] hover:bg-[#2C2F36] hover:border-[#3F424A] text-[#E8E9EC] transition-colors text-[11px] inline-flex items-center gap-1"
            >
              <Plus className="w-3 h-3 text-[#1685F8]" />
              <span>Add Load</span>
            </button>
          </div>
          <div className="flex flex-col gap-2">
            {loads.map((ld, idx) => (
              <div key={idx} className="p-2.5 rounded cad-well grid grid-cols-2 sm:grid-cols-5 gap-2 items-end">
                <UnitOnlyRow
                  label="Type"
                  value={ld.kind}
                  options={[
                    { value: 'point', label: 'Point Force' },
                    { value: 'udl', label: 'UDL' },
                    { value: 'moment', label: 'Couple M' },
                  ]}
                  onChange={(k) => {
                    const next = [...loads];
                    next[idx] = { ...ld, kind: k as 'point' | 'udl' | 'moment' };
                    set('loads', next);
                  }}
                />
                <FieldRow
                  fieldKey={`loads.${idx}.mag`}
                  label={ld.kind === 'udl' ? `w (${state.lineLoadUnit})` : ld.kind === 'moment' ? `M (${state.momentUnit})` : `P (${state.forceUnit})`}
                  value={ld.magnitude}
                  onValueChange={(v) => {
                    const next = [...loads];
                    next[idx] = { ...ld, magnitude: v };
                    set('loads', next);
                  }}
                />
                <FieldRow
                  fieldKey={`loads.${idx}.posA`}
                  label={ld.kind === 'udl' ? 'Start x1' : 'Pos x'}
                  value={ld.posA}
                  onValueChange={(v) => {
                    const next = [...loads];
                    next[idx] = { ...ld, posA: v };
                    set('loads', next);
                  }}
                />
                {ld.kind === 'udl' ? (
                  <FieldRow
                    fieldKey={`loads.${idx}.posB`}
                    label="End x2"
                    value={ld.posB ?? ''}
                    onValueChange={(v) => {
                      const next = [...loads];
                      next[idx] = { ...ld, posB: v };
                      set('loads', next);
                    }}
                  />
                ) : (
                  <div className="hidden sm:block" />
                )}
                <button
                  type="button"
                  onClick={() => set('loads', loads.filter((_, i) => i !== idx))}
                  disabled={loads.length <= 1}
                  aria-label="Remove load"
                  className="h-7 w-7 inline-flex items-center justify-center rounded border border-[#303238] bg-[#202226] hover:bg-[rgba(248,113,113,0.16)] hover:border-[rgba(248,113,113,0.38)] text-[#92959D] hover:text-[#FCA5A5] transition-colors disabled:opacity-40 justify-self-end"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      );
    }

    if (modeId === 'equilibrium_2d') {
      const forces2D = (state.forces2D || []) as Array<{ fx: number; fy: number; x: number; y: number }>;
      const freeM = (state.freeMoments2D || []) as number[];
      return (
        <div className="flex flex-col gap-3">
          <div className="grid grid-cols-3 gap-2">
            <UnitOnlyRow label="Force Unit" value={state.forceUnit} options={UNIT_GROUPS.force} onChange={(u) => set('forceUnit', u)} />
            <UnitOnlyRow label="Coord Unit" value={state.lengthUnit} options={UNIT_GROUPS.length} onChange={(u) => set('lengthUnit', u)} />
            <UnitOnlyRow label="Moment Unit" value={state.momentUnit} options={UNIT_GROUPS.moment} onChange={(u) => set('momentUnit', u)} />
          </div>
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#92959D]">2D Forces (Fx, Fy @ x, y)</span>
            <button
              type="button"
              onClick={() => set('forces2D', [...forces2D, { fx: '', fy: '', x: '', y: '' }])}
              className="px-2 py-1 rounded border border-[#3F424A] bg-[#25272C] hover:bg-[#2C2F36] hover:border-[#3F424A] text-[#E8E9EC] transition-colors text-[11px] inline-flex items-center gap-1"
            >
              <Plus className="w-3 h-3 text-[#1685F8]" />
              <span>Add Force</span>
            </button>
          </div>
          {forces2D.map((f, idx) => (
            <div key={idx} className="p-2 rounded cad-well grid grid-cols-5 gap-1.5 items-end">
              <FieldRow fieldKey={`forces2D.${idx}.fx`} label="Fx" value={f.fx} onValueChange={(v) => { const n = [...forces2D]; n[idx] = { ...f, fx: v }; set('forces2D', n); }} />
              <FieldRow fieldKey={`forces2D.${idx}.fy`} label="Fy" value={f.fy} onValueChange={(v) => { const n = [...forces2D]; n[idx] = { ...f, fy: v }; set('forces2D', n); }} />
              <FieldRow fieldKey={`forces2D.${idx}.x`} label="x" value={f.x} onValueChange={(v) => { const n = [...forces2D]; n[idx] = { ...f, x: v }; set('forces2D', n); }} />
              <FieldRow fieldKey={`forces2D.${idx}.y`} label="y" value={f.y} onValueChange={(v) => { const n = [...forces2D]; n[idx] = { ...f, y: v }; set('forces2D', n); }} />
              <button type="button" onClick={() => set('forces2D', forces2D.filter((_, i) => i !== idx))} disabled={forces2D.length <= 1} className="h-7 w-7 inline-flex items-center justify-center rounded border border-[#303238] bg-[#202226] hover:bg-[rgba(248,113,113,0.16)] hover:border-[rgba(248,113,113,0.38)] text-[#92959D] hover:text-[#FCA5A5] transition-colors justify-self-end">
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
          <FieldRow
            label={`Net Free Couple Moment ΣM_c (${state.momentUnit})`}
            value={freeM[0] ?? ''}
            onValueChange={(v) => set('freeMoments2D', v === '' ? [] : [v])}
          />
        </div>
      );
    }

    const forces3D = (state.forces3D || []) as Array<{ fx: number; fy: number; fz: number; x: number; y: number; z: number }>;
    return (
      <div className="flex flex-col gap-3">
        <div className="grid grid-cols-3 gap-2">
          <UnitOnlyRow label="Force Unit" value={state.forceUnit} options={UNIT_GROUPS.force} onChange={(u) => set('forceUnit', u)} />
          <UnitOnlyRow label="Coord Unit" value={state.lengthUnit} options={UNIT_GROUPS.length} onChange={(u) => set('lengthUnit', u)} />
          <UnitOnlyRow label="Moment Unit" value={state.momentUnit} options={UNIT_GROUPS.moment} onChange={(u) => set('momentUnit', u)} />
        </div>
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-bold uppercase tracking-wider text-[#92959D]">3D Forces (Fx, Fy, Fz @ x, y, z)</span>
          <button
            type="button"
            onClick={() => set('forces3D', [...forces3D, { fx: '', fy: '', fz: '', x: '', y: '', z: '' }])}
            className="px-2 py-1 rounded border border-[#3F424A] bg-[#25272C] hover:bg-[#2C2F36] hover:border-[#3F424A] text-[#E8E9EC] transition-colors text-[11px] inline-flex items-center gap-1"
          >
            <Plus className="w-3 h-3 text-[#1685F8]" />
            <span>Add Force</span>
          </button>
        </div>
        {forces3D.map((f, idx) => (
          <div key={idx} className="p-2 rounded cad-well grid grid-cols-3 sm:grid-cols-7 gap-1.5 items-end">
            <FieldRow fieldKey={`forces3D.${idx}.fx`} label="Fx" value={f.fx} onValueChange={(v) => { const n = [...forces3D]; n[idx] = { ...f, fx: v }; set('forces3D', n); }} />
            <FieldRow fieldKey={`forces3D.${idx}.fy`} label="Fy" value={f.fy} onValueChange={(v) => { const n = [...forces3D]; n[idx] = { ...f, fy: v }; set('forces3D', n); }} />
            <FieldRow fieldKey={`forces3D.${idx}.fz`} label="Fz" value={f.fz} onValueChange={(v) => { const n = [...forces3D]; n[idx] = { ...f, fz: v }; set('forces3D', n); }} />
            <FieldRow fieldKey={`forces3D.${idx}.x`} label="x" value={f.x} onValueChange={(v) => { const n = [...forces3D]; n[idx] = { ...f, x: v }; set('forces3D', n); }} />
            <FieldRow fieldKey={`forces3D.${idx}.y`} label="y" value={f.y} onValueChange={(v) => { const n = [...forces3D]; n[idx] = { ...f, y: v }; set('forces3D', n); }} />
            <FieldRow fieldKey={`forces3D.${idx}.z`} label="z" value={f.z} onValueChange={(v) => { const n = [...forces3D]; n[idx] = { ...f, z: v }; set('forces3D', n); }} />
            <button type="button" onClick={() => set('forces3D', forces3D.filter((_, i) => i !== idx))} disabled={forces3D.length <= 1} className="h-7 w-7 inline-flex items-center justify-center rounded border border-[#303238] bg-[#202226] hover:bg-[rgba(248,113,113,0.16)] hover:border-[rgba(248,113,113,0.38)] text-[#92959D] hover:text-[#FCA5A5] transition-colors justify-self-end">
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        ))}
      </div>
    );
  }

  // 4. CENTROID
  if (toolId === 'centroid') {
    if (modeId === 'simple_shape') {
      const noB = ['circle', 'semicircle', 'quarter_circle'].includes(state.simpleShape);
      return (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <UnitOnlyRow
            label="Geometric Shape"
            value={state.simpleShape}
            options={[
              { value: 'rectangle', label: 'Rectangle (b × h)' },
              { value: 'right_triangle', label: 'Right Triangle (b × h)' },
              { value: 'circle', label: 'Circle (radius r)' },
              { value: 'semicircle', label: 'Semicircle (radius r)' },
              { value: 'quarter_circle', label: 'Quarter Circle (radius r)' },
              { value: 'annulus', label: 'Annulus Ring (R, r_in)' },
            ]}
            onChange={(v) => set('simpleShape', v)}
          />
          <UnitOnlyRow label="Length Unit" value={state.lengthUnit} options={UNIT_GROUPS.length} onChange={(u) => set('lengthUnit', u)} />
          <FieldRow label={noB ? 'Radius r' : state.simpleShape === 'annulus' ? 'Outer Radius R' : 'Width b'} value={state.dimA} onValueChange={(v) => set('dimA', v)} sharedVariables={sharedVariables} />
          {!noB && (
            <FieldRow label={state.simpleShape === 'annulus' ? 'Inner Radius r' : 'Height h'} value={state.dimB} onValueChange={(v) => set('dimB', v)} sharedVariables={sharedVariables} />
          )}
        </div>
      );
    }

    if (modeId === 'composite_2d') {
      const els = (state.elements2D || []) as Array<{ kind: 'rectangle' | 'triangle' | 'circle' | 'semicircle'; sign: 1 | -1; width: number; height: number; cx: number; cy: number }>;
      return (
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <UnitOnlyRow label="Coordinate Unit" value={state.lengthUnit} options={UNIT_GROUPS.length} onChange={(u) => set('lengthUnit', u)} />
            <button
              type="button"
              onClick={() => set('elements2D', [...els, { kind: 'rectangle', sign: 1, width: '', height: '', cx: '', cy: '' }])}
              className="mt-4 px-2.5 py-1.5 rounded border border-[#3F424A] bg-[#25272C] hover:bg-[#2C2F36] hover:border-[#3F424A] text-[#E8E9EC] transition-colors text-xs inline-flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5 text-[#1685F8]" />
              <span>Add Shape</span>
            </button>
          </div>
          {els.map((el, idx) => (
            <div key={idx} className="p-2.5 rounded cad-well grid grid-cols-2 sm:grid-cols-7 gap-2 items-end">
              <UnitOnlyRow
                label="Shape"
                value={el.kind}
                options={[
                  { value: 'rectangle', label: 'Rect' },
                  { value: 'triangle', label: 'Triangle' },
                  { value: 'circle', label: 'Circle (r)' },
                  { value: 'semicircle', label: 'Semicircle (r)' },
                ]}
                onChange={(k) => { const n = [...els]; n[idx] = { ...el, kind: k as any }; set('elements2D', n); }}
              />
              <UnitOnlyRow
                label="Sign"
                value={String(el.sign)}
                options={[
                  { value: '1', label: '+ Solid' },
                  { value: '-1', label: '− Hole' },
                ]}
                onChange={(s) => { const n = [...els]; n[idx] = { ...el, sign: Number(s) as 1 | -1 }; set('elements2D', n); }}
              />
              <FieldRow fieldKey={`centroid2D.${idx}.w`} label={el.kind === 'circle' || el.kind === 'semicircle' ? 'Radius r' : 'Width b'} value={el.width} onValueChange={(v) => { const n = [...els]; n[idx] = { ...el, width: v }; set('elements2D', n); }} />
              {el.kind === 'circle' || el.kind === 'semicircle' ? (
                <div className="text-[11px] text-[#666971] pb-2">—</div>
              ) : (
                <FieldRow fieldKey={`centroid2D.${idx}.h`} label="Height h" value={el.height} onValueChange={(v) => { const n = [...els]; n[idx] = { ...el, height: v }; set('elements2D', n); }} />
              )}
              <FieldRow fieldKey={`centroid2D.${idx}.cx`} label="Centroid xᵢ" value={el.cx} onValueChange={(v) => { const n = [...els]; n[idx] = { ...el, cx: v }; set('elements2D', n); }} />
              <FieldRow fieldKey={`centroid2D.${idx}.cy`} label="Centroid yᵢ" value={el.cy} onValueChange={(v) => { const n = [...els]; n[idx] = { ...el, cy: v }; set('elements2D', n); }} />
              <button type="button" onClick={() => set('elements2D', els.filter((_, i) => i !== idx))} disabled={els.length <= 1} className="h-7 w-7 inline-flex items-center justify-center rounded border border-[#303238] bg-[#202226] hover:bg-[rgba(248,113,113,0.16)] hover:border-[rgba(248,113,113,0.38)] text-[#92959D] hover:text-[#FCA5A5] transition-colors justify-self-end">
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      );
    }

    const masses = (state.masses3D || []) as Array<{ mass: number; x: number; y: number; z: number }>;
    return (
      <div className="flex flex-col gap-3">
        <div className="grid grid-cols-2 gap-2">
          <UnitOnlyRow label="Mass Unit" value={state.massUnit} options={UNIT_GROUPS.mass} onChange={(u) => set('massUnit', u)} />
          <UnitOnlyRow label="Coordinate Unit" value={state.lengthUnit} options={UNIT_GROUPS.length} onChange={(u) => set('lengthUnit', u)} />
        </div>
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-bold uppercase tracking-wider text-[#92959D]">Point / Body Masses</span>
          <button type="button" onClick={() => set('masses3D', [...masses, { mass: '', x: '', y: '', z: '' }])} className="px-2 py-1 rounded border border-[#3F424A] bg-[#25272C] hover:bg-[#2C2F36] text-[#E8E9EC] transition-colors text-[11px] inline-flex items-center gap-1">
            <Plus className="w-3 h-3 text-[#1685F8]" />
            <span>Add Mass</span>
          </button>
        </div>
        {masses.map((pt, idx) => (
          <div key={idx} className="p-2 rounded cad-well grid grid-cols-5 gap-1.5 items-end">
            <FieldRow fieldKey={`masses3D.${idx}.m`} label="Mass" value={pt.mass} onValueChange={(v) => { const n = [...masses]; n[idx] = { ...pt, mass: v }; set('masses3D', n); }} />
            <FieldRow fieldKey={`masses3D.${idx}.x`} label="x" value={pt.x} onValueChange={(v) => { const n = [...masses]; n[idx] = { ...pt, x: v }; set('masses3D', n); }} />
            <FieldRow fieldKey={`masses3D.${idx}.y`} label="y" value={pt.y} onValueChange={(v) => { const n = [...masses]; n[idx] = { ...pt, y: v }; set('masses3D', n); }} />
            <FieldRow fieldKey={`masses3D.${idx}.z`} label="z" value={pt.z} onValueChange={(v) => { const n = [...masses]; n[idx] = { ...pt, z: v }; set('masses3D', n); }} />
            <button type="button" onClick={() => set('masses3D', masses.filter((_, i) => i !== idx))} disabled={masses.length <= 1} className="h-7 w-7 inline-flex items-center justify-center rounded border border-[#303238] bg-[#202226] hover:bg-[rgba(248,113,113,0.16)] hover:border-[rgba(248,113,113,0.38)] text-[#92959D] hover:text-[#FCA5A5] transition-colors justify-self-end">
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        ))}
      </div>
    );
  }

  // 5. MOMENT OF INERTIA
  if (toolId === 'moment_of_inertia') {
    if (modeId === 'standard_section') {
      return (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <UnitOnlyRow
            label="Section Profile"
            value={state.sectionShape}
            options={[
              { value: 'i_beam', label: 'I-Beam (Wide Flange)' },
              { value: 'rectangle', label: 'Solid Rectangle' },
              { value: 'circle', label: 'Solid Circle' },
              { value: 'hollow_circle', label: 'Hollow Tube (Pipe)' },
              { value: 'triangle', label: 'Right Triangle' },
            ]}
            onChange={(v) => set('sectionShape', v)}
          />
          <UnitOnlyRow label="Dimension Unit" value={state.lengthUnit} options={UNIT_GROUPS.length} onChange={(u) => set('lengthUnit', u)} />
          <FieldRow label={state.sectionShape.includes('circle') ? 'Outer Diameter Do' : 'Width b'} value={state.b} onValueChange={(v) => set('b', v)} />
          {state.sectionShape !== 'circle' && (
            <FieldRow label={state.sectionShape === 'hollow_circle' ? 'Inner Diameter Di' : 'Height h'} value={state.h} onValueChange={(v) => set('h', v)} />
          )}
          {state.sectionShape === 'i_beam' && (
            <>
              <FieldRow label="Flange Thickness tf" value={state.tf} onValueChange={(v) => set('tf', v)} />
              <FieldRow label="Web Thickness tw" value={state.tw} onValueChange={(v) => set('tw', v)} />
            </>
          )}
          <UnitOnlyRow label="Output Inertia Unit" value={state.inertiaAreaUnit} options={UNIT_GROUPS.secondMoment} onChange={(u) => set('inertiaAreaUnit', u)} />
        </div>
      );
    }

    if (modeId === 'parallel_axis') {
      const isMass = state.areaOrMassKind === 'mass';
      return (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <UnitOnlyRow
            label="Theorem Domain"
            value={state.areaOrMassKind}
            options={[
              { value: 'area', label: 'Area Inertia (Ic + A·d²)' },
              { value: 'mass', label: 'Mass Inertia (Icm + m·d²)' },
            ]}
            onChange={(v) => set('areaOrMassKind', v)}
          />
          <FieldRow
            label="Centroidal Inertia (Ic)"
            value={state.icValue}
            onValueChange={(v) => set('icValue', v)}
            unitValue={isMass ? 'kg*m^2' : state.icUnit}
            unitOptions={isMass ? UNIT_GROUPS.massInertia : UNIT_GROUPS.secondMoment}
            onUnitChange={(u) => {
              if (!isMass) set('icUnit', u);
            }}
          />
          <FieldRow
            label={isMass ? 'Body Mass (m)' : 'Section Area (A)'}
            value={state.areaOrMass}
            onValueChange={(v) => set('areaOrMass', v)}
            unitValue={isMass ? state.massUnit : state.areaUnit}
            unitOptions={isMass ? UNIT_GROUPS.mass : UNIT_GROUPS.area}
            onUnitChange={(u) => set(isMass ? 'massUnit' : 'areaUnit', u)}
          />
          <FieldRow
            label="Axis Offset (d)"
            value={state.offsetD}
            onValueChange={(v) => set('offsetD', v)}
            unitValue={state.lengthUnit}
            unitOptions={UNIT_GROUPS.length}
            onUnitChange={(u) => set('lengthUnit', u)}
          />
          {!isMass && (
            <UnitOnlyRow label="Output Inertia Unit" value={state.inertiaAreaUnit} options={UNIT_GROUPS.secondMoment} onChange={(u) => set('inertiaAreaUnit', u)} />
          )}
        </div>
      );
    }

    if (modeId === 'composite_section') {
      const els = (state.elements2D || []) as Array<{ kind: 'rectangle' | 'triangle' | 'circle' | 'semicircle'; sign: 1 | -1; width: number; height: number; cx: number; cy: number }>;
      return (
        <div className="flex flex-col gap-3">
          <div className="grid grid-cols-2 gap-2">
            <UnitOnlyRow label="Length Unit" value={state.lengthUnit} options={UNIT_GROUPS.length} onChange={(u) => set('lengthUnit', u)} />
            <UnitOnlyRow label="Output Inertia Unit" value={state.inertiaAreaUnit} options={UNIT_GROUPS.secondMoment} onChange={(u) => set('inertiaAreaUnit', u)} />
          </div>
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#92959D]">Section Components</span>
            <button
              type="button"
              onClick={() => set('elements2D', [...els, { kind: 'rectangle', sign: 1, width: '', height: '', cx: '', cy: '' }])}
              className="px-2 py-1 rounded border border-[#3F424A] bg-[#25272C] hover:bg-[#2C2F36] text-[#E8E9EC] transition-colors text-[11px] inline-flex items-center gap-1"
            >
              <Plus className="w-3 h-3 text-[#1685F8]" />
              <span>Add Component</span>
            </button>
          </div>
          {els.map((el, idx) => (
            <div key={idx} className="p-2 rounded cad-well grid grid-cols-2 sm:grid-cols-7 gap-1.5 items-end">
              <UnitOnlyRow
                label="Shape"
                value={el.kind}
                options={[
                  { value: 'rectangle', label: 'Rect' },
                  { value: 'triangle', label: 'Tri' },
                  { value: 'circle', label: 'Circle' },
                  { value: 'semicircle', label: 'Semi' },
                ]}
                onChange={(k) => { const n = [...els]; n[idx] = { ...el, kind: k as any }; set('elements2D', n); }}
              />
              <UnitOnlyRow
                label="Sign"
                value={String(el.sign)}
                options={[{ value: '1', label: '+ Solid' }, { value: '-1', label: '− Hole' }]}
                onChange={(s) => { const n = [...els]; n[idx] = { ...el, sign: Number(s) as 1 | -1 }; set('elements2D', n); }}
              />
              <FieldRow fieldKey={`moi2D.${idx}.w`} label={el.kind === 'circle' || el.kind === 'semicircle' ? 'Radius r' : 'Width b'} value={el.width} onValueChange={(v) => { const n = [...els]; n[idx] = { ...el, width: v }; set('elements2D', n); }} />
              {el.kind === 'circle' || el.kind === 'semicircle' ? (
                <div className="text-[11px] text-[#666971] pb-2">—</div>
              ) : (
                <FieldRow fieldKey={`moi2D.${idx}.h`} label="Height h" value={el.height} onValueChange={(v) => { const n = [...els]; n[idx] = { ...el, height: v }; set('elements2D', n); }} />
              )}
              <FieldRow fieldKey={`moi2D.${idx}.cx`} label="cx" value={el.cx} onValueChange={(v) => { const n = [...els]; n[idx] = { ...el, cx: v }; set('elements2D', n); }} />
              <FieldRow fieldKey={`moi2D.${idx}.cy`} label="cy" value={el.cy} onValueChange={(v) => { const n = [...els]; n[idx] = { ...el, cy: v }; set('elements2D', n); }} />
              <button type="button" onClick={() => set('elements2D', els.filter((_, i) => i !== idx))} disabled={els.length <= 1} className="h-7 w-7 inline-flex items-center justify-center rounded border border-[#303238] bg-[#202226] hover:bg-[rgba(248,113,113,0.16)] hover:border-[rgba(248,113,113,0.38)] text-[#92959D] hover:text-[#FCA5A5] transition-colors justify-self-end">
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      );
    }

    const needsSecondDim = ['hollow_cylinder', 'rect_plate'].includes(state.massBody);
    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <UnitOnlyRow
          label="Rigid Body Geometry"
          value={state.massBody}
          options={[
            { value: 'solid_cylinder', label: 'Solid Cylinder / Disk (½mr²)' },
            { value: 'hollow_cylinder', label: 'Hollow Cylinder (½m(R²+r²))' },
            { value: 'solid_sphere', label: 'Solid Sphere (⅖mr²)' },
            { value: 'rod_center', label: 'Slender Rod @ Center (mL²/12)' },
            { value: 'rod_end', label: 'Slender Rod @ End (mL²/3)' },
            { value: 'rect_plate', label: 'Rectangular Plate (m(a²+b²)/12)' },
          ]}
          onChange={(v) => set('massBody', v)}
        />
        <FieldRow
          label="Mass (m)"
          value={state.massVal}
          onValueChange={(v) => set('massVal', v)}
          unitValue={state.massUnit}
          unitOptions={UNIT_GROUPS.mass}
          onUnitChange={(u) => set('massUnit', u)}
        />
        <FieldRow
          label={state.massBody.includes('rod') ? 'Length L' : state.massBody === 'rect_plate' ? 'Width a' : 'Radius R'}
          value={state.dim1}
          onValueChange={(v) => set('dim1', v)}
          unitValue={state.lengthUnit}
          unitOptions={UNIT_GROUPS.length}
          onUnitChange={(u) => set('lengthUnit', u)}
        />
        {needsSecondDim && (
          <FieldRow
            label={state.massBody === 'hollow_cylinder' ? 'Inner Radius r' : 'Depth b'}
            value={state.dim2}
            onValueChange={(v) => set('dim2', v)}
          />
        )}
      </div>
    );
  }

  // 6. OHM'S LAW
  if (toolId === 'ohms_law') {
    const needV = ['given_VR', 'given_VI', 'given_PV'].includes(modeId);
    const needI = ['given_IR', 'given_VI', 'given_PI'].includes(modeId);
    const needR = ['given_IR', 'given_VR', 'given_PR'].includes(modeId);
    const needP = ['given_PV', 'given_PI', 'given_PR'].includes(modeId);
    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {needV && (
          <FieldRow label="Voltage (V)" value={state.voltage} onValueChange={(v) => set('voltage', v)} unitValue={state.voltageUnit} unitOptions={UNIT_GROUPS.voltage} onUnitChange={(u) => set('voltageUnit', u)} sharedVariables={sharedVariables} />
        )}
        {needI && (
          <FieldRow label="Current (I)" value={state.current} onValueChange={(v) => set('current', v)} unitValue={state.currentUnit} unitOptions={UNIT_GROUPS.current} onUnitChange={(u) => set('currentUnit', u)} sharedVariables={sharedVariables} />
        )}
        {needR && (
          <FieldRow label="Resistance (R)" value={state.resistance} onValueChange={(v) => set('resistance', v)} unitValue={state.resistanceUnit} unitOptions={UNIT_GROUPS.resistance} onUnitChange={(u) => set('resistanceUnit', u)} sharedVariables={sharedVariables} />
        )}
        {needP && (
          <FieldRow label="Power (P)" value={state.power} onValueChange={(v) => set('power', v)} unitValue={state.powerUnit} unitOptions={UNIT_GROUPS.power} onUnitChange={(u) => set('powerUnit', u)} sharedVariables={sharedVariables} />
        )}
        {!needV && <UnitOnlyRow label="Output Voltage Unit" value={state.voltageUnit} options={UNIT_GROUPS.voltage} onChange={(u) => set('voltageUnit', u)} />}
        {!needI && <UnitOnlyRow label="Output Current Unit" value={state.currentUnit} options={UNIT_GROUPS.current} onChange={(u) => set('currentUnit', u)} />}
        {!needR && <UnitOnlyRow label="Output Resistance Unit" value={state.resistanceUnit} options={UNIT_GROUPS.resistance} onChange={(u) => set('resistanceUnit', u)} />}
        {!needP && <UnitOnlyRow label="Output Power Unit" value={state.powerUnit} options={UNIT_GROUPS.power} onChange={(u) => set('powerUnit', u)} />}
      </div>
    );
  }

  // 8. SERIES & PARALLEL CIRCUITS
  if (toolId === 'series_parallel') {
    const isCombo = modeId === 'combo_series_parallel';
    const list = (isCombo ? state.comboParallelBranch : state.resistors) as number[];
    const key = isCombo ? 'comboParallelBranch' : 'resistors';
    return (
      <div className="flex flex-col gap-3">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <FieldRow label="Supply Vs" value={state.supplyVoltage} onValueChange={(v) => set('supplyVoltage', v)} unitValue={state.voltageUnit} unitOptions={UNIT_GROUPS.voltage} onUnitChange={(u) => set('voltageUnit', u)} />
          <UnitOnlyRow label="Resistor Unit" value={state.resistanceUnit} options={UNIT_GROUPS.resistance} onChange={(u) => set('resistanceUnit', u)} />
          <UnitOnlyRow label="Current Unit" value={state.currentUnit} options={UNIT_GROUPS.current} onChange={(u) => set('currentUnit', u)} />
          <UnitOnlyRow label="Power Unit" value={state.powerUnit} options={UNIT_GROUPS.power} onChange={(u) => set('powerUnit', u)} />
        </div>
        {isCombo && (
          <FieldRow label={`Series Element Rs (${state.resistanceUnit})`} value={state.comboSeriesR1} onValueChange={(v) => set('comboSeriesR1', v)} />
        )}
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-bold uppercase tracking-wider text-[#92959D]">
            {isCombo ? 'Parallel Bank Branches' : 'Resistors'}
          </span>
          <button type="button" onClick={() => set(key, [...list, ''])} className="px-2 py-1 rounded border border-[#3F424A] bg-[#25272C] hover:bg-[#2C2F36] text-[#E8E9EC] transition-colors text-[11px] inline-flex items-center gap-1">
            <Plus className="w-3 h-3 text-[#F59E0B]" />
            <span>Add Resistor</span>
          </button>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {list.map((val, idx) => (
            <div key={idx} className="flex items-end gap-1.5 cad-well rounded p-2">
              <FieldRow
                fieldKey={`resistors.${key}.${idx}`}
                label={`${isCombo ? 'Rp' : 'R'}${idx + 1} (${state.resistanceUnit})`}
                value={val}
                onValueChange={(v) => { const n = [...list]; n[idx] = v; set(key, n); }}
              />
              <button type="button" onClick={() => set(key, list.filter((_, i) => i !== idx))} disabled={list.length <= 1} className="h-7 w-7 inline-flex items-center justify-center rounded border border-[#303238] bg-[#202226] hover:bg-[rgba(248,113,113,0.16)] hover:border-[rgba(248,113,113,0.38)] text-[#92959D] hover:text-[#FCA5A5] transition-colors shrink-0">
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      </div>
    );
  }

  // 9. AC / DC CALCULATOR
  if (toolId === 'ac_dc') {
    if (modeId === 'sinusoid_rms') {
      return (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <UnitOnlyRow
            label="Amplitude Input Type"
            value={state.ampSource}
            options={[
              { value: 'rms', label: 'RMS Voltage (V_rms)' },
              { value: 'peak', label: 'Peak Voltage (V_p)' },
              { value: 'pp', label: 'Peak-to-Peak (V_pp)' },
            ]}
            onChange={(v) => set('ampSource', v)}
          />
          <FieldRow label="Amplitude Magnitude" value={state.amplitudeVal} onValueChange={(v) => set('amplitudeVal', v)} unitValue={state.voltageUnit} unitOptions={UNIT_GROUPS.voltage} onUnitChange={(u) => set('voltageUnit', u)} />
          <UnitOnlyRow
            label="Timing Specification"
            value={state.freqOrPeriodKind}
            options={[
              { value: 'freq', label: 'Specify Frequency (f)' },
              { value: 'period', label: 'Specify Period (T)' },
            ]}
            onChange={(v) => set('freqOrPeriodKind', v)}
          />
          {state.freqOrPeriodKind === 'freq' ? (
            <FieldRow label="Frequency (f)" value={state.frequency} onValueChange={(v) => set('frequency', v)} unitValue={state.freqUnit} unitOptions={UNIT_GROUPS.frequency} onUnitChange={(u) => set('freqUnit', u)} />
          ) : (
            <FieldRow label="Period (T)" value={state.period} onValueChange={(v) => set('period', v)} unitValue={state.timeUnit} unitOptions={UNIT_GROUPS.time} onUnitChange={(u) => set('timeUnit', u)} />
          )}
          <FieldRow label="Phase Shift φ (deg)" value={state.phaseDeg} onValueChange={(v) => set('phaseDeg', v)} />
        </div>
      );
    }
    if (modeId === 'ac_vi_power') {
      return (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <FieldRow label="RMS Voltage (V_rms)" value={state.vRms} onValueChange={(v) => set('vRms', v)} unitValue={state.voltageUnit} unitOptions={UNIT_GROUPS.voltage} onUnitChange={(u) => set('voltageUnit', u)} />
          <FieldRow label="RMS Current (I_rms)" value={state.iRms} onValueChange={(v) => set('iRms', v)} unitValue={state.currentUnit} unitOptions={UNIT_GROUPS.current} onUnitChange={(u) => set('currentUnit', u)} />
          <FieldRow label="Frequency (f)" value={state.frequency} onValueChange={(v) => set('frequency', v)} unitValue={state.freqUnit} unitOptions={UNIT_GROUPS.frequency} onUnitChange={(u) => set('freqUnit', u)} />
          <FieldRow label="Phase Angle θ = θv − θi (deg)" value={state.phaseDiffDeg} onValueChange={(v) => set('phaseDiffDeg', v)} />
        </div>
      );
    }
    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <FieldRow label="DC Voltage (V)" value={state.dcVoltage} onValueChange={(v) => set('dcVoltage', v)} unitValue={state.voltageUnit} unitOptions={UNIT_GROUPS.voltage} onUnitChange={(u) => set('voltageUnit', u)} />
        <FieldRow label="DC Current (I)" value={state.dcCurrent} onValueChange={(v) => set('dcCurrent', v)} unitValue={state.currentUnit} unitOptions={UNIT_GROUPS.current} onUnitChange={(u) => set('currentUnit', u)} />
        <FieldRow label="Operating Duration (t)" value={state.duration} onValueChange={(v) => set('duration', v)} unitValue={state.timeUnit} unitOptions={UNIT_GROUPS.time} onUnitChange={(u) => set('timeUnit', u)} />
      </div>
    );
  }

  // 10. IMPEDANCE
  if (toolId === 'impedance') {
    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <FieldRow label="Resistance (R)" value={state.resistance} onValueChange={(v) => set('resistance', v)} unitValue={state.resistanceUnit} unitOptions={UNIT_GROUPS.resistance} onUnitChange={(u) => set('resistanceUnit', u)} sharedVariables={sharedVariables} />
        <FieldRow label="Inductance (L)" value={state.inductance} onValueChange={(v) => set('inductance', v)} unitValue={state.inductanceUnit} unitOptions={UNIT_GROUPS.inductance} onUnitChange={(u) => set('inductanceUnit', u)} />
        <FieldRow label="Capacitance (C)" value={state.capacitance} onValueChange={(v) => set('capacitance', v)} unitValue={state.capacitanceUnit} unitOptions={UNIT_GROUPS.capacitance} onUnitChange={(u) => set('capacitanceUnit', u)} />
        <FieldRow label="Operating Frequency (f)" value={state.frequency} onValueChange={(v) => set('frequency', v)} unitValue={state.freqUnit} unitOptions={UNIT_GROUPS.frequency} onUnitChange={(u) => set('freqUnit', u)} />
      </div>
    );
  }

  // 11. ELECTRICAL POWER
  if (toolId === 'electrical_power') {
    const isSolveI = modeId.endsWith('_current');
    const is3Ph = modeId.startsWith('three_phase');
    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <FieldRow label={is3Ph ? 'Line-to-Line Voltage (VL)' : 'RMS Voltage (V)'} value={state.voltage} onValueChange={(v) => set('voltage', v)} unitValue={state.voltageUnit} unitOptions={UNIT_GROUPS.voltage} onUnitChange={(u) => set('voltageUnit', u)} />
        {isSolveI ? (
          <FieldRow label="Active Power (P)" value={state.activePower} onValueChange={(v) => set('activePower', v)} unitValue={state.powerUnit} unitOptions={UNIT_GROUPS.power} onUnitChange={(u) => set('powerUnit', u)} />
        ) : (
          <FieldRow label={is3Ph ? 'Line Current (IL)' : 'Current (I)'} value={state.current} onValueChange={(v) => set('current', v)} unitValue={state.currentUnit} unitOptions={UNIT_GROUPS.current} onUnitChange={(u) => set('currentUnit', u)} />
        )}
        <FieldRow label="Power Factor (0 < PF ≤ 1)" value={state.powerFactor} onValueChange={(v) => set('powerFactor', v)} step="0.01" />
        <UnitOnlyRow
          label="PF Load Characteristic"
          value={state.pfType}
          options={[
            { value: 'lagging', label: 'Lagging (Inductive +Q)' },
            { value: 'leading', label: 'Leading (Capacitive −Q)' },
          ]}
          onChange={(v) => set('pfType', v)}
        />
        {is3Ph && (
          <UnitOnlyRow
            label="3-Phase Winding Connection"
            value={state.threePhaseConn}
            options={[
              { value: 'wye', label: 'Wye / Star (Y)' },
              { value: 'delta', label: 'Delta (Δ)' },
            ]}
            onChange={(v) => set('threePhaseConn', v)}
          />
        )}
      </div>
    );
  }

  // 12. GAS LAWS
  if (toolId === 'gas_laws') {
    if (modeId.startsWith('ideal_')) {
      return (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {modeId !== 'ideal_P' && <FieldRow label="Pressure (P)" value={state.p1} onValueChange={(v) => set('p1', v)} unitValue={state.pressureUnit} unitOptions={UNIT_GROUPS.pressure} onUnitChange={(u) => set('pressureUnit', u)} />}
          {modeId !== 'ideal_V' && <FieldRow label="Volume (V)" value={state.v1} onValueChange={(v) => set('v1', v)} unitValue={state.volumeUnit} unitOptions={UNIT_GROUPS.volume} onUnitChange={(u) => set('volumeUnit', u)} />}
          {modeId !== 'ideal_n' && <FieldRow label="Moles (n)" value={state.n} onValueChange={(v) => set('n', v)} unitValue={state.amountUnit} unitOptions={UNIT_GROUPS.amount} onUnitChange={(u) => set('amountUnit', u)} />}
          {modeId !== 'ideal_T' && <FieldRow label="Temperature (T)" value={state.t1} onValueChange={(v) => set('t1', v)} unitValue={state.tempUnit} unitOptions={UNIT_GROUPS.temperature} onUnitChange={(u) => set('tempUnit', u)} />}
          {modeId === 'ideal_P' && <UnitOnlyRow label="Output Pressure Unit" value={state.pressureUnit} options={UNIT_GROUPS.pressure} onChange={(u) => set('pressureUnit', u)} />}
          {modeId === 'ideal_V' && <UnitOnlyRow label="Output Volume Unit" value={state.volumeUnit} options={UNIT_GROUPS.volume} onChange={(u) => set('volumeUnit', u)} />}
          {modeId === 'ideal_n' && <UnitOnlyRow label="Output Moles Unit" value={state.amountUnit} options={UNIT_GROUPS.amount} onChange={(u) => set('amountUnit', u)} />}
          {modeId === 'ideal_T' && <UnitOnlyRow label="Output Temp Unit" value={state.tempUnit} options={UNIT_GROUPS.temperature} onChange={(u) => set('tempUnit', u)} />}
        </div>
      );
    }
    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {(modeId === 'boyle_P2' || modeId === 'combined_P2') && (
          <>
            <FieldRow label="Initial Pressure P1" value={state.p1} onValueChange={(v) => set('p1', v)} unitValue={state.pressureUnit} unitOptions={UNIT_GROUPS.pressure} onUnitChange={(u) => set('pressureUnit', u)} />
            <FieldRow label="Initial Volume V1" value={state.v1} onValueChange={(v) => set('v1', v)} unitValue={state.volumeUnit} unitOptions={UNIT_GROUPS.volume} onUnitChange={(u) => set('volumeUnit', u)} />
            <FieldRow label="Final Volume V2" value={state.v2} onValueChange={(v) => set('v2', v)} />
          </>
        )}
        {modeId === 'charles_V2' && (
          <>
            <FieldRow label="Initial Volume V1" value={state.v1} onValueChange={(v) => set('v1', v)} unitValue={state.volumeUnit} unitOptions={UNIT_GROUPS.volume} onUnitChange={(u) => set('volumeUnit', u)} />
          </>
        )}
        {(modeId === 'charles_V2' || modeId === 'combined_P2') && (
          <>
            <FieldRow label="Initial Temperature T1" value={state.t1} onValueChange={(v) => set('t1', v)} unitValue={state.tempUnit} unitOptions={UNIT_GROUPS.temperature} onUnitChange={(u) => set('tempUnit', u)} />
            <FieldRow label="Final Temperature T2" value={state.t2} onValueChange={(v) => set('t2', v)} />
          </>
        )}
      </div>
    );
  }

  // 13. THERMODYNAMIC PROPERTIES
  if (toolId === 'thermo_properties') {
    const subMeta = THERMO_SUBSTANCES.find((s) => s.id === modeId);
    return (
      <div className="flex flex-col gap-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <FieldRow label="State Pressure (P)" value={state.pressure} onValueChange={(v) => set('pressure', v)} unitValue={state.pressureUnit} unitOptions={UNIT_GROUPS.pressure} onUnitChange={(u) => set('pressureUnit', u)} />
          <FieldRow label="State Temperature (T)" value={state.temperature} onValueChange={(v) => set('temperature', v)} unitValue={state.tempUnit} unitOptions={UNIT_GROUPS.temperature} onUnitChange={(u) => set('tempUnit', u)} />
          {modeId === 'steam_saturated' && (
            <FieldRow
              label="Steam Quality x (0–1, optional)"
              value={state.qualityX}
              onValueChange={(v) => set('qualityX', v)}
              step="0.01"
              hint="0 = sat. liquid (f), 1 = sat. vapor (g). Leave blank for x = 1."
            />
          )}
        </div>
        {modeId === 'steam_saturated' && (
          <div className="px-3 py-2 rounded cad-well text-[11px] text-[#92959D]">
            Documented Saturated Steam Table Window: <span className="font-math-mono text-[#E8E9EC]">0.01 °C – 300 °C</span> (NIST / Çengel Table A-4 linear anchor interpolation; no extrapolation outside range).
          </div>
        )}
        {subMeta && (
          <div className="px-3 py-2 rounded cad-well text-[11px] text-[#92959D]">
            Documented Model Window: <span className="font-math-mono text-[#E8E9EC]">{subMeta.validTMinK} K – {subMeta.validTMaxK} K</span>, up to <span className="font-math-mono text-[#E8E9EC]">{(subMeta.validPMaxPa / 1e6).toFixed(1)} MPa</span> ({subMeta.source})
          </div>
        )}
        {modeId === 'custom' && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 p-2.5 rounded cad-well">
            <div className="flex flex-col gap-1">
              <label className="text-[11px] text-[#92959D]">Substance Label</label>
              <input type="text" value={state.customName} onChange={(e) => set('customName', e.target.value)} className="cad-input rounded-md px-2.5 py-1.5 text-xs" />
            </div>
            <FieldRow label="Molar Mass M (g/mol)" value={state.customMolarMassGPerMol} onValueChange={(v) => set('customMolarMassGPerMol', v)} />
            <FieldRow label="Specific Heat cp (kJ/kg·K)" value={state.customCpKJPerKgK} onValueChange={(v) => set('customCpKJPerKgK', v)} />
          </div>
        )}
      </div>
    );
  }

  // 14. HEAT TRANSFER
  if (toolId === 'heat_transfer') {
    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <FieldRow label="Heat Transfer Area (A)" value={state.area} onValueChange={(v) => set('area', v)} unitValue={state.areaUnit} unitOptions={UNIT_GROUPS.area} onUnitChange={(u) => set('areaUnit', u)} />
        <UnitOnlyRow label="Temperature Unit" value={state.tempUnit} options={UNIT_GROUPS.temperature} onChange={(u) => set('tempUnit', u)} />
        <FieldRow label={modeId === 'conduction' ? 'Hot Surface T₁' : 'Hot / Fluid Temp T₁'} value={state.temp1} onValueChange={(v) => set('temp1', v)} />
        <FieldRow label={modeId === 'conduction' ? 'Cold Surface T₂' : 'Ambient / Surroundings T₂'} value={state.temp2} onValueChange={(v) => set('temp2', v)} />
        {(modeId === 'conduction' || modeId === 'composite_wall') && (
          <>
            <FieldRow label="Wall Thickness (L)" value={state.thickness} onValueChange={(v) => set('thickness', v)} unitValue={state.lengthUnit} unitOptions={UNIT_GROUPS.length} onUnitChange={(u) => set('lengthUnit', u)} />
            <FieldRow label="Conductivity k [W/(m·K)]" value={state.thermalK} onValueChange={(v) => set('thermalK', v)} />
          </>
        )}
        {modeId === 'convection' && (
          <FieldRow label="Convection Coeff h [W/(m²·K)]" value={state.convectionH} onValueChange={(v) => set('convectionH', v)} />
        )}
        {modeId === 'radiation' && (
          <FieldRow label="Surface Emissivity ε (0–1)" value={state.emissivity} onValueChange={(v) => set('emissivity', v)} step="0.01" />
        )}
        {modeId === 'composite_wall' && (
          <>
            <FieldRow label="Inside h₁ [W/(m²·K)]" value={state.hInside} onValueChange={(v) => set('hInside', v)} />
            <FieldRow label="Outside h₂ [W/(m²·K)]" value={state.hOutside} onValueChange={(v) => set('hOutside', v)} />
          </>
        )}
      </div>
    );
  }

  // 15. THERMODYNAMIC CYCLES
  if (toolId === 'thermo_cycles') {
    if (modeId === 'carnot') {
      return (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <UnitOnlyRow label="Temperature Unit" value={state.tempUnit} options={UNIT_GROUPS.temperature} onChange={(u) => set('tempUnit', u)} />
          <FieldRow label="Hot Reservoir (TH)" value={state.tHot} onValueChange={(v) => set('tHot', v)} />
          <FieldRow label="Cold Reservoir (TC)" value={state.tCold} onValueChange={(v) => set('tCold', v)} />
          <FieldRow label="Heat Input (Q_in)" value={state.qInCarnot} onValueChange={(v) => set('qInCarnot', v)} unitValue={state.energyUnit} unitOptions={UNIT_GROUPS.energy} onUnitChange={(u) => set('energyUnit', u)} />
        </div>
      );
    }
    if (modeId === 'otto' || modeId === 'diesel') {
      return (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <FieldRow label="Initial Temp T1" value={state.t1} onValueChange={(v) => set('t1', v)} unitValue={state.tempUnit} unitOptions={UNIT_GROUPS.temperature} onUnitChange={(u) => set('tempUnit', u)} />
          <FieldRow label="Initial Pressure P1" value={state.p1} onValueChange={(v) => set('p1', v)} unitValue={state.pressureUnit} unitOptions={UNIT_GROUPS.pressure} onUnitChange={(u) => set('pressureUnit', u)} />
          <FieldRow label="Compression Ratio r = V1/V2" value={state.compressionRatio} onValueChange={(v) => set('compressionRatio', v)} />
          <FieldRow label="Specific Heat Ratio γ" value={state.gamma} onValueChange={(v) => set('gamma', v)} step="0.01" />
          {modeId === 'otto' ? (
            <>
              <FieldRow label="Specific Heat cv [kJ/(kg·K)]" value={state.cvKJPerKgK} onValueChange={(v) => set('cvKJPerKgK', v)} />
              <FieldRow label="Heat Added q_in [kJ/kg]" value={state.qInSpecificKJPerKg} onValueChange={(v) => set('qInSpecificKJPerKg', v)} />
            </>
          ) : (
            <>
              <FieldRow label="Cutoff Ratio rc = V3/V2" value={state.cutoffRatio} onValueChange={(v) => set('cutoffRatio', v)} />
              <FieldRow label="Specific Heat cp [kJ/(kg·K)]" value={state.cpKJPerKgK} onValueChange={(v) => set('cpKJPerKgK', v)} />
            </>
          )}
        </div>
      );
    }
    return (
      <div className="flex flex-col gap-3">
        <UnitOnlyRow
          label="Rankine Thermodynamic Source"
          value={state.rankineSubMode}
          options={[
            { value: 'steam_anchor', label: 'ASME Saturated Steam Anchor [5 kPa – 15,000 kPa]' },
            { value: 'explicit_enthalpies', label: 'Explicit Steam-Table Enthalpies (h1, h2, h3, h4)' },
          ]}
          onChange={(v) => set('rankineSubMode', v)}
        />
        {state.rankineSubMode === 'steam_anchor' ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FieldRow label="Boiler Pressure (kPa)" value={state.pBoilerKPa} onValueChange={(v) => set('pBoilerKPa', v)} hint="Valid range: 50 – 15,000 kPa" />
            <FieldRow label="Condenser Pressure (kPa)" value={state.pCondenserKPa} onValueChange={(v) => set('pCondenserKPa', v)} hint="Valid range: 5 – 500 kPa" />
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <FieldRow label="h1 (Pump In, kJ/kg)" value={state.h1} onValueChange={(v) => set('h1', v)} />
            <FieldRow label="h2 (Boiler In, kJ/kg)" value={state.h2} onValueChange={(v) => set('h2', v)} />
            <FieldRow label="h3 (Turbine In, kJ/kg)" value={state.h3} onValueChange={(v) => set('h3', v)} />
            <FieldRow label="h4 (Condenser In, kJ/kg)" value={state.h4} onValueChange={(v) => set('h4', v)} />
          </div>
        )}
      </div>
    );
  }

  // Declarative schema renderer for all expanded Engineering Studio solvers
  const schema = TOOL_FORM_SCHEMAS[toolId];
  if (schema) {
    const visibleFields = schema.filter((f) => !f.modes || f.modes.includes(modeId));
    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {visibleFields.map((f) => {
          if (f.kind === 'select') {
            return (
              <UnitOnlyRow
                key={f.key}
                label={f.label}
                value={String(state[f.key] ?? f.defaultValue)}
                options={f.options}
                onChange={(v) => set(f.key, v)}
              />
            );
          }
          const unitOpts = f.unitGroup ? UNIT_GROUPS[f.unitGroup] : undefined;
          const unitVal = f.unitKey ? String(state[f.unitKey] ?? f.defaultUnit ?? '') : undefined;
          return (
            <FieldRow
              key={f.key}
              fieldKey={`${toolId}:${modeId}:${f.key}`}
              label={f.label}
              value={state[f.key] ?? ''}
              onValueChange={(v) => set(f.key, v)}
              unitValue={unitOpts && f.unitKey ? unitVal : undefined}
              unitOptions={unitOpts && f.unitKey ? unitOpts : undefined}
              onUnitChange={unitOpts && f.unitKey ? (u) => set(f.unitKey!, u) : undefined}
              sharedVariables={sharedVariables}
              hint={f.optional ? 'Optional' : undefined}
            />
          );
        })}
      </div>
    );
  }

  return null;
  };

  return (
    <SymbolicFieldContext.Provider
      value={{
        toolId,
        modeId,
        sharedVariables,
        drafts,
        setDraft,
        setError,
        activeKey: activeMeta?.fieldKey ?? null,
        toggleKeyboard,
        updateActiveTarget,
        closeKeyboard,
      }}
    >
      {renderFormBody()}
      <SymbolicKeyboard
        open={activeMeta !== null}
        fieldLabel={activeMeta?.label ?? ''}
        anchorRect={activeMeta?.anchorRect ?? null}
        getAnchorRect={getActiveAnchorRect}
        onInsert={handleKbInsert}
        onBackspace={handleKbBackspace}
        onClear={handleKbClear}
        onClose={closeKeyboard}
      />
    </SymbolicFieldContext.Provider>
  );
};
