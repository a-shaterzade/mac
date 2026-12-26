import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Delete, Eraser, X } from 'lucide-react';

export interface SymbolicKeyDef {
  label: string;
  insert: string;
  cursorOffset?: number;
  title?: string;
}

const CONSTANTS: SymbolicKeyDef[] = [
  { label: 'π', insert: 'π', title: 'Pi (3.14159…)' },
  { label: 'e', insert: 'e', title: "Euler's number (2.71828…)" },
  { label: 'φ', insert: 'φ', title: 'Golden ratio (1.61803…)' },
];

const OPERATIONS: SymbolicKeyDef[] = [
  { label: '+', insert: '+', title: 'Add' },
  { label: '−', insert: '-', title: 'Subtract' },
  { label: '×', insert: '*', title: 'Multiply' },
  { label: '÷', insert: '/', title: 'Divide' },
  { label: '^', insert: '^', title: 'Power' },
  { label: '√', insert: 'sqrt()', cursorOffset: -1, title: 'Square root' },
  { label: '∛', insert: 'cbrt()', cursorOffset: -1, title: 'Cube root' },
  { label: '(', insert: '(', title: 'Open parenthesis' },
  { label: ')', insert: ')', title: 'Close parenthesis' },
  { label: 'a/b', insert: '()/()', cursorOffset: -4, title: 'Fraction' },
];

const FUNCTIONS: SymbolicKeyDef[] = [
  { label: 'sin', insert: 'sin()', cursorOffset: -1 },
  { label: 'cos', insert: 'cos()', cursorOffset: -1 },
  { label: 'tan', insert: 'tan()', cursorOffset: -1 },
  { label: 'asin', insert: 'asin()', cursorOffset: -1 },
  { label: 'acos', insert: 'acos()', cursorOffset: -1 },
  { label: 'atan', insert: 'atan()', cursorOffset: -1 },
  { label: 'ln', insert: 'ln()', cursorOffset: -1 },
  { label: 'log', insert: 'log()', cursorOffset: -1 },
  { label: 'exp', insert: 'exp()', cursorOffset: -1 },
  { label: 'abs', insert: 'abs()', cursorOffset: -1 },
];

const SYMBOLS: SymbolicKeyDef[] = [
  { label: 'θ', insert: 'θ', title: 'Theta' },
  { label: 'α', insert: 'α', title: 'Alpha' },
  { label: 'β', insert: 'β', title: 'Beta' },
  { label: 'ω', insert: 'ω', title: 'Omega' },
  { label: 'Δ', insert: 'Δ', title: 'Delta' },
  { label: '∞', insert: '∞', title: 'Infinity' },
];

interface SymbolicKeyboardProps {
  open: boolean;
  fieldLabel: string;
  anchorRect: DOMRect | null;
  getAnchorRect?: () => DOMRect | null;
  onInsert: (text: string, cursorOffset?: number) => void;
  onBackspace: () => void;
  onClear: () => void;
  onClose: () => void;
}

export const SymbolicKeyboard: React.FC<SymbolicKeyboardProps> = ({
  open,
  fieldLabel,
  anchorRect,
  getAnchorRect,
  onInsert,
  onBackspace,
  onClear,
  onClose,
}) => {
  const panelRef = useRef<HTMLDivElement>(null);
  const [liveRect, setLiveRect] = useState<DOMRect | null>(anchorRect);
  const [isMobile, setIsMobile] = useState<boolean>(
    () => typeof window !== 'undefined' && window.innerWidth < 640
  );

  useEffect(() => {
    setLiveRect(getAnchorRect ? getAnchorRect() || anchorRect : anchorRect);
  }, [open, anchorRect, getAnchorRect]);

  useEffect(() => {
    if (!open) return;
    const syncPos = () => {
      setIsMobile(window.innerWidth < 640);
      if (getAnchorRect) {
        const next = getAnchorRect();
        if (next) setLiveRect(next);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (panelRef.current?.contains(target)) return;
      if (target.closest('[data-symbolic-toggle="true"]')) return;
      if (target.closest('[data-symbolic-input="true"]')) return;
      onClose();
    };
    window.addEventListener('scroll', syncPos, true);
    window.addEventListener('resize', syncPos);
    document.addEventListener('keydown', handleKey);
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      window.removeEventListener('scroll', syncPos, true);
      window.removeEventListener('resize', syncPos);
      document.removeEventListener('keydown', handleKey);
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [open, onClose, getAnchorRect]);

  if (!open || typeof document === 'undefined') return null;

  // Position cleanly near the anchor on desktop; fixed bottom dock on narrow screens
  let posStyle: React.CSSProperties | undefined;
  const activeRect = liveRect || anchorRect;
  if (!isMobile && activeRect && typeof window !== 'undefined') {
    const width = 344;
    const estimatedHeight = 248;
    let left = activeRect.right - width;
    if (left < 12) left = 12;
    if (left + width > window.innerWidth - 12) left = window.innerWidth - width - 12;

    let top = activeRect.bottom + 6;
    if (top + estimatedHeight > window.innerHeight - 12) {
      top = Math.max(12, activeRect.top - estimatedHeight - 6);
    }
    posStyle = { position: 'fixed', top: `${top}px`, left: `${left}px`, width: `${width}px` };
  }

  const preventFocusLoss = (e: React.MouseEvent) => {
    e.preventDefault();
  };

  return createPortal(
    <div
      ref={panelRef}
      role="dialog"
      aria-label={`Symbolic Keyboard for ${fieldLabel}`}
      data-testid="symbolic-keyboard"
      style={posStyle}
      className={`${
        isMobile ? 'fixed left-2 right-2 bottom-2' : ''
      } z-[9999] rounded-[12px] bg-[#202226] border border-[#3F424A] shadow-[0_18px_40px_rgba(0,0,0,0.65)] p-2.5 flex flex-col gap-2 select-none`}
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-[#303238]">
        <div className="min-w-0 flex items-center gap-1.5">
          <span className="text-[10.5px] font-semibold uppercase tracking-[0.08em] text-[#1685F8] shrink-0">
            Symbolic
          </span>
          <span className="text-[10.5px] text-[#92959D] truncate">{fieldLabel}</span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            tabIndex={-1}
            onMouseDown={preventFocusLoss}
            onClick={onBackspace}
            aria-label="Backspace"
            title="Backspace"
            className="h-6 px-1.5 rounded-[6px] bg-[#25272C] hover:bg-[#2C2F36] border border-[#303238] text-[#B4B7C0] hover:text-[#E8E9EC] inline-flex items-center justify-center transition-colors"
          >
            <Delete className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            tabIndex={-1}
            onMouseDown={preventFocusLoss}
            onClick={onClear}
            aria-label="Clear field"
            title="Clear"
            className="h-6 px-1.5 rounded-[6px] bg-[#25272C] hover:bg-[#2C2F36] border border-[#303238] text-[#B4B7C0] hover:text-[#E8E9EC] inline-flex items-center justify-center transition-colors"
          >
            <Eraser className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            tabIndex={-1}
            data-testid="symbolic-kb-close"
            onMouseDown={preventFocusLoss}
            onClick={onClose}
            aria-label="Close symbolic keyboard"
            title="Close"
            className="h-6 w-6 rounded-[6px] bg-[#25272C] hover:bg-[#EF4444]/15 border border-[#303238] hover:border-[#EF4444]/40 text-[#92959D] hover:text-[#FCA5A5] inline-flex items-center justify-center transition-colors"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Constants + Symbols */}
      <div className="flex items-center gap-1.5 flex-wrap">
        <div className="flex items-center gap-1">
          {CONSTANTS.map((k) => (
            <button
              key={k.label}
              type="button"
              tabIndex={-1}
              title={k.title}
              data-testid={`sym-key-${k.label}`}
              onMouseDown={preventFocusLoss}
              onClick={() => onInsert(k.insert, k.cursorOffset)}
              className="h-7 min-w-[34px] px-2 rounded-[6px] bg-[#1685F8]/14 hover:bg-[#1685F8]/24 border border-[#1685F8]/35 text-[#E8E9EC] font-math-mono text-xs font-semibold transition-colors"
            >
              {k.label}
            </button>
          ))}
        </div>
        <div className="h-4 w-px bg-[#303238]" />
        <div className="flex items-center gap-1 flex-1 min-w-0">
          {SYMBOLS.map((k) => (
            <button
              key={k.label}
              type="button"
              tabIndex={-1}
              title={k.title}
              data-testid={`sym-key-${k.label}`}
              onMouseDown={preventFocusLoss}
              onClick={() => onInsert(k.insert, k.cursorOffset)}
              className="h-7 flex-1 min-w-[28px] rounded-[6px] bg-[#1B1C20] hover:bg-[#2C2F36] border border-[#303238] text-[#B4B7C0] hover:text-[#E8E9EC] font-math-mono text-xs transition-colors"
            >
              {k.label}
            </button>
          ))}
        </div>
      </div>

      {/* Operations */}
      <div className="grid grid-cols-5 gap-1">
        {OPERATIONS.map((k) => (
          <button
            key={k.label}
            type="button"
            tabIndex={-1}
            title={k.title}
            data-testid={`sym-key-${k.label}`}
            onMouseDown={preventFocusLoss}
            onClick={() => onInsert(k.insert, k.cursorOffset)}
            className="h-7 rounded-[6px] bg-[#25272C] hover:bg-[#2C2F36] border border-[#303238] hover:border-[#3F424A] text-[#E8E9EC] font-math-mono text-xs font-medium transition-colors"
          >
            {k.label}
          </button>
        ))}
      </div>

      {/* Functions */}
      <div className="grid grid-cols-5 gap-1">
        {FUNCTIONS.map((k) => (
          <button
            key={k.label}
            type="button"
            tabIndex={-1}
            data-testid={`sym-key-${k.label}`}
            onMouseDown={preventFocusLoss}
            onClick={() => onInsert(k.insert, k.cursorOffset)}
            className="h-7 rounded-[6px] bg-[#1B1C20] hover:bg-[#2C2F36] border border-[#303238] hover:border-[#3F424A] text-[#92959D] hover:text-[#E8E9EC] font-math-mono text-[11px] transition-colors"
          >
            {k.label}
          </button>
        ))}
      </div>
    </div>,
    document.body
  );
};
