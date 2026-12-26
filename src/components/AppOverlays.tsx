import React, { useEffect, useRef, useState } from 'react';
import {
  Braces,
  ClipboardPaste,
  Copy,
  History as HistoryIcon,
  LineChart,
  Play,
  Redo2,
  Settings,
  Sparkles,
  Trash2,
  Undo2,
} from 'lucide-react';

interface TooltipState {
  text: string;
  x: number;
  y: number;
  arrowOffsetX: number;
  placement: 'top' | 'bottom';
}

export const CustomTooltipLayer: React.FC = () => {
  const [tooltip, setTooltip] = useState<TooltipState | null>(null);
  const timerRef = useRef<number | null>(null);
  const activeTargetRef = useRef<HTMLElement | null>(null);
  const restoredTitlesRef = useRef<WeakMap<HTMLElement, string>>(new WeakMap());

  useEffect(() => {
    const clearTimer = () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };

    const suppressNativeTitle = (el: HTMLElement) => {
      const nativeTitle = el.getAttribute('title');
      if (nativeTitle) {
        restoredTitlesRef.current.set(el, nativeTitle);
        el.removeAttribute('title');
        if (!el.getAttribute('data-tooltip')) {
          el.setAttribute('data-tooltip', nativeTitle);
          el.setAttribute('data-mt-from-title', '1');
        }
      }
    };

    const restoreNativeTitle = (el: HTMLElement | null) => {
      if (!el) return;
      const saved = restoredTitlesRef.current.get(el);
      if (saved !== undefined) {
        el.setAttribute('title', saved);
        restoredTitlesRef.current.delete(el);
      }
      if (el.getAttribute('data-mt-from-title') === '1') {
        el.removeAttribute('data-tooltip');
        el.removeAttribute('data-mt-from-title');
      }
    };

    const resolveTooltipTarget = (node: EventTarget | null): HTMLElement | null => {
      const start = node as HTMLElement | null;
      if (!start?.closest) return null;
      const el = start.closest('[data-tooltip], [title]') as HTMLElement | null;
      if (!el) return null;
      if (el.hasAttribute('title')) {
        suppressNativeTitle(el);
      }
      const text = el.getAttribute('data-tooltip');
      if (!text || !text.trim()) return null;
      return el;
    };

    const showForTarget = (el: HTMLElement) => {
      const text = el.getAttribute('data-tooltip')?.trim();
      if (!text) return;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) return;

      const rawCenterX = rect.left + rect.width / 2;
      const halfEstWidth = Math.min(140, Math.max(48, text.length * 3.8 + 16));
      const clampedX = Math.max(
        halfEstWidth + 10,
        Math.min(window.innerWidth - halfEstWidth - 10, rawCenterX)
      );
      const arrowOffsetX = Math.max(-halfEstWidth + 14, Math.min(halfEstWidth - 14, rawCenterX - clampedX));
      const preferTop = rect.top > 56;
      const y = preferTop ? rect.top - 9 : rect.bottom + 9;
      setTooltip({
        text,
        x: clampedX,
        y,
        arrowOffsetX,
        placement: preferTop ? 'top' : 'bottom',
      });
    };

    const handlePointerOver = (e: PointerEvent) => {
      const target = resolveTooltipTarget(e.target);
      if (!target) {
        if (activeTargetRef.current) {
          restoreNativeTitle(activeTargetRef.current);
        }
        clearTimer();
        activeTargetRef.current = null;
        setTooltip(null);
        return;
      }
      if (activeTargetRef.current === target) return;
      if (activeTargetRef.current) {
        restoreNativeTitle(activeTargetRef.current);
      }
      activeTargetRef.current = target;
      clearTimer();
      timerRef.current = window.setTimeout(() => {
        if (activeTargetRef.current === target) {
          showForTarget(target);
        }
      }, 110);
    };

    const handlePointerOut = (e: PointerEvent) => {
      const leaving = (e.target as HTMLElement | null)?.closest?.('[data-tooltip], [title]') as HTMLElement | null;
      const entering = (e.relatedTarget as HTMLElement | null)?.closest?.('[data-tooltip], [title]') as HTMLElement | null;
      if (leaving && leaving !== entering) {
        restoreNativeTitle(leaving);
        clearTimer();
        if (activeTargetRef.current === leaving) {
          activeTargetRef.current = null;
        }
        setTooltip(null);
      }
    };

    const handleFocusIn = (e: FocusEvent) => {
      const target = resolveTooltipTarget(e.target);
      if (!target) return;
      if (activeTargetRef.current && activeTargetRef.current !== target) {
        restoreNativeTitle(activeTargetRef.current);
      }
      activeTargetRef.current = target;
      clearTimer();
      showForTarget(target);
    };

    const handleDismiss = () => {
      if (activeTargetRef.current) {
        restoreNativeTitle(activeTargetRef.current);
      }
      clearTimer();
      activeTargetRef.current = null;
      setTooltip(null);
    };

    document.addEventListener('pointerover', handlePointerOver, true);
    document.addEventListener('pointerout', handlePointerOut, true);
    document.addEventListener('focusin', handleFocusIn, true);
    document.addEventListener('focusout', handleDismiss, true);
    document.addEventListener('pointerdown', handleDismiss, true);
    document.addEventListener('scroll', handleDismiss, true);
    window.addEventListener('keydown', handleDismiss);

    return () => {
      clearTimer();
      if (activeTargetRef.current) {
        restoreNativeTitle(activeTargetRef.current);
      }
      document.removeEventListener('pointerover', handlePointerOver, true);
      document.removeEventListener('pointerout', handlePointerOut, true);
      document.removeEventListener('focusin', handleFocusIn, true);
      document.removeEventListener('focusout', handleDismiss, true);
      document.removeEventListener('pointerdown', handleDismiss, true);
      document.removeEventListener('scroll', handleDismiss, true);
      window.removeEventListener('keydown', handleDismiss);
    };
  }, []);

  if (!tooltip) return null;

  return (
    <div
      role="tooltip"
      data-testid="custom-tooltip"
      style={{
        left: `${tooltip.x}px`,
        top: `${tooltip.y}px`,
        transform: tooltip.placement === 'top' ? 'translate(-50%, -100%)' : 'translate(-50%, 0)',
      }}
      className="fixed z-[10000] pointer-events-none px-2.5 py-1.5 rounded-[7px] bg-[#1E2025]/96 backdrop-blur-md border border-[#3F424A] border-l-2 border-l-[#1685F8] shadow-[0_8px_24px_rgba(0,0,0,0.55)] text-[11px] font-medium leading-snug text-[#E8E9EC] max-w-[280px] whitespace-normal text-center"
    >
      {tooltip.text}
      <span
        aria-hidden="true"
        style={{
          left: `calc(50% + ${tooltip.arrowOffsetX}px)`,
        }}
        className={`absolute w-2 h-2 bg-[#1E2025] border-[#3F424A] rotate-45 -translate-x-1/2 ${
          tooltip.placement === 'top'
            ? '-bottom-[5px] border-r border-b'
            : '-top-[5px] border-l border-t'
        }`}
      />
    </div>
  );
};

export interface ContextMenuState {
  x: number;
  y: number;
}

interface CustomContextMenuProps {
  menu: ContextMenuState | null;
  hasExpression: boolean;
  hasAnswer: boolean;
  canUndo: boolean;
  canRedo: boolean;
  onClose: () => void;
  onCompute: () => void;
  onQuickOp: (op: 'simplify' | 'factor' | 'expand') => void;
  onCopyExpression: () => void;
  onCopyAnswer: () => void;
  onPaste: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onClear: () => void;
  onOpenGraph: () => void;
  onOpenDataLoad: () => void;
  onOpenHistory: () => void;
  onOpenSettings: () => void;
}

export const CustomContextMenu: React.FC<CustomContextMenuProps> = ({
  menu,
  hasExpression,
  hasAnswer,
  canUndo,
  canRedo,
  onClose,
  onCompute,
  onQuickOp,
  onCopyExpression,
  onCopyAnswer,
  onPaste,
  onUndo,
  onRedo,
  onClear,
  onOpenGraph,
  onOpenDataLoad,
  onOpenHistory,
  onOpenSettings,
}) => {
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menu) return;
    const handlePointerDown = (e: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const handleScroll = () => onClose();

    document.addEventListener('pointerdown', handlePointerDown, true);
    document.addEventListener('scroll', handleScroll, true);
    window.addEventListener('keydown', handleKey);
    window.addEventListener('resize', handleScroll);

    return () => {
      document.removeEventListener('pointerdown', handlePointerDown, true);
      document.removeEventListener('scroll', handleScroll, true);
      window.removeEventListener('keydown', handleKey);
      window.removeEventListener('resize', handleScroll);
    };
  }, [menu, onClose]);

  if (!menu) return null;

  const menuWidth = 236;
  const menuHeight = 365;
  const clampedX = typeof window !== 'undefined' ? Math.max(8, Math.min(window.innerWidth - menuWidth - 8, menu.x)) : menu.x;
  const clampedY = typeof window !== 'undefined' ? Math.max(8, Math.min(window.innerHeight - menuHeight - 8, menu.y)) : menu.y;

  const runAction = (fn: () => void) => {
    onClose();
    fn();
  };

  return (
    <div
      ref={menuRef}
      role="menu"
      aria-label="Mac Tensor Context Menu"
      data-testid="custom-context-menu"
      style={{ left: `${clampedX}px`, top: `${clampedY}px` }}
      onContextMenu={(e) => e.preventDefault()}
      className="fixed z-[90] w-[240px] cad-glass-popover py-1 text-xs text-[#E8E9EC] select-none"
    >
      <div className="px-3 py-1.5 border-b border-[#303238] flex items-center justify-between text-[10px] font-semibold tracking-[0.08em] uppercase text-[#666971]">
        <span>Mac Tensor Actions</span>
        <span className="text-[#1685F8]">Menu</span>
      </div>

      <div className="py-1 border-b border-[#303238]">
        <button
          type="button"
          role="menuitem"
          disabled={!hasExpression}
          onClick={() => runAction(onCompute)}
          className="w-full px-3 py-1.5 flex items-center justify-between gap-2 hover:bg-[#1685F8]/15 hover:text-[#B4B7C0] disabled:opacity-40 disabled:pointer-events-none text-left transition-colors"
        >
          <span className="inline-flex items-center gap-2 font-medium">
            <Play className="w-3.5 h-3.5 text-[#1685F8]" />
            <span>Compute Result</span>
          </span>
          <span className="font-math-mono text-[10px] text-[#666971]">Enter</span>
        </button>

        <div className="px-2.5 pt-1 pb-0.5 flex items-center gap-1">
          {(['simplify', 'factor', 'expand'] as const).map((op) => (
            <button
              key={op}
              type="button"
              role="menuitem"
              disabled={!hasExpression}
              onClick={() => runAction(() => onQuickOp(op))}
              className="flex-1 py-1 cad-btn-secondary disabled:opacity-40 disabled:pointer-events-none text-[11px] font-medium capitalize text-center"
            >
              {op}
            </button>
          ))}
        </div>
      </div>

      <div className="py-1 border-b border-[#303238]">
        <button
          type="button"
          role="menuitem"
          disabled={!hasExpression}
          onClick={() => runAction(onCopyExpression)}
          className="w-full px-3 py-1.5 flex items-center justify-between gap-2 hover:bg-[#25272C] disabled:opacity-40 disabled:pointer-events-none text-left transition-colors"
        >
          <span className="inline-flex items-center gap-2">
            <Copy className="w-3.5 h-3.5 text-[#92959D]" />
            <span>Copy Expression</span>
          </span>
        </button>

        <button
          type="button"
          role="menuitem"
          disabled={!hasAnswer}
          onClick={() => runAction(onCopyAnswer)}
          className="w-full px-3 py-1.5 flex items-center justify-between gap-2 hover:bg-[#25272C] disabled:opacity-40 disabled:pointer-events-none text-left transition-colors"
        >
          <span className="inline-flex items-center gap-2">
            <Sparkles className="w-3.5 h-3.5 text-[#22C55E]" />
            <span>Copy Final Answer</span>
          </span>
        </button>

        <button
          type="button"
          role="menuitem"
          onClick={() => runAction(onPaste)}
          className="w-full px-3 py-1.5 flex items-center justify-between gap-2 hover:bg-[#25272C] text-left transition-colors"
        >
          <span className="inline-flex items-center gap-2">
            <ClipboardPaste className="w-3.5 h-3.5 text-[#92959D]" />
            <span>Paste Expression</span>
          </span>
          <span className="font-math-mono text-[10px] text-[#666971]">Ctrl+V</span>
        </button>
      </div>

      <div className="py-1 border-b border-[#303238]">
        <button
          type="button"
          role="menuitem"
          disabled={!canUndo}
          onClick={() => runAction(onUndo)}
          className="w-full px-3 py-1.5 flex items-center justify-between gap-2 hover:bg-[#25272C] disabled:opacity-40 disabled:pointer-events-none text-left transition-colors"
        >
          <span className="inline-flex items-center gap-2">
            <Undo2 className="w-3.5 h-3.5 text-[#92959D]" />
            <span>Undo</span>
          </span>
          <span className="font-math-mono text-[10px] text-[#666971]">Ctrl+Z</span>
        </button>

        <button
          type="button"
          role="menuitem"
          disabled={!canRedo}
          onClick={() => runAction(onRedo)}
          className="w-full px-3 py-1.5 flex items-center justify-between gap-2 hover:bg-[#25272C] disabled:opacity-40 disabled:pointer-events-none text-left transition-colors"
        >
          <span className="inline-flex items-center gap-2">
            <Redo2 className="w-3.5 h-3.5 text-[#92959D]" />
            <span>Redo</span>
          </span>
          <span className="font-math-mono text-[10px] text-[#666971]">Ctrl+Y</span>
        </button>

        <button
          type="button"
          role="menuitem"
          disabled={!hasExpression}
          onClick={() => runAction(onClear)}
          className="w-full px-3 py-1.5 flex items-center justify-between gap-2 hover:bg-[#EF4444]/15 hover:text-[#FCA5A5] disabled:opacity-40 disabled:pointer-events-none text-left transition-colors"
        >
          <span className="inline-flex items-center gap-2">
            <Trash2 className="w-3.5 h-3.5" />
            <span>Clear Workspace</span>
          </span>
        </button>
      </div>

      <div className="py-1">
        <button
          type="button"
          role="menuitem"
          onClick={() => runAction(onOpenGraph)}
          className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-[#25272C] text-left transition-colors"
        >
          <LineChart className="w-3.5 h-3.5 text-[#1685F8]" />
          <span>Visualization</span>
        </button>
        <button
          type="button"
          role="menuitem"
          onClick={() => runAction(onOpenDataLoad)}
          className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-[#25272C] text-left transition-colors"
        >
          <Braces className="w-3.5 h-3.5 text-[#1685F8]" />
          <span>DataLoad</span>
        </button>
        <button
          type="button"
          role="menuitem"
          onClick={() => runAction(onOpenHistory)}
          className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-[#25272C] text-left transition-colors"
        >
          <HistoryIcon className="w-3.5 h-3.5 text-[#22C55E]" />
          <span>History</span>
        </button>
        <button
          type="button"
          role="menuitem"
          onClick={() => runAction(onOpenSettings)}
          className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-[#25272C] text-left transition-colors"
        >
          <Settings className="w-3.5 h-3.5 text-[#92959D]" />
          <span>Engine Settings</span>
        </button>
      </div>
    </div>
  );
};
