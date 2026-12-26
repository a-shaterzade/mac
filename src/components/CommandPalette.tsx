import React, { useEffect, useState } from 'react';
import { getCommandDisplaySpec } from '../math_engine/commandSymbols';
import { CommandDefinition, searchCommands } from '../services/commandRegistry';
import { CommandIcon } from './CommandIcon';
import { KatexFormula } from './KatexFormula';

interface CommandPaletteProps {
  query: string;
  open: boolean;
  onSelect: (cmd: CommandDefinition) => void;
  onClose: () => void;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  query,
  open,
  onSelect,
  onClose,
}) => {
  const [activeIndex, setActiveIndex] = useState(0);
  const trimmedQuery = query.trim();
  const hasQuery = trimmedQuery.length > 0;
  const matches = hasQuery ? searchCommands(trimmedQuery, true).slice(0, 8) : [];

  useEffect(() => {
    setActiveIndex(0);
  }, [trimmedQuery, open]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }
      if (!hasQuery) return;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        e.stopPropagation();
        setActiveIndex((prev) => (matches.length ? (prev + 1) % matches.length : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        e.stopPropagation();
        setActiveIndex((prev) => (matches.length ? (prev - 1 + matches.length) % matches.length : 0));
      } else if (e.key === 'Enter') {
        if (matches.length > 0) {
          e.preventDefault();
          e.stopPropagation();
          onSelect(matches[Math.min(activeIndex, matches.length - 1)]);
        } else {
          e.preventDefault();
          e.stopPropagation();
          onClose();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [open, hasQuery, matches, activeIndex, onSelect, onClose]);

  if (!open) return null;

  // When only "/cmd" is typed without a query, show only the compact cmd icon chip.
  if (!hasQuery) {
    return (
      <div
        data-testid="cmd-palette-chip"
        className="mt-2 inline-flex items-center gap-2 px-2.5 py-1.5 rounded-[8px] border border-[#1685F8]/40 bg-[#1B1C20] shadow-lg w-fit"
      >
        <CommandIcon className="w-4 h-4" />
        <span className="font-math-mono text-[12px] font-semibold text-[#8EC5FF]">cmd</span>
      </div>
    );
  }

  return (
    <div
      data-testid="cmd-palette"
      className="mt-2 rounded-[8px] border border-[#3F424A] bg-[#1B1C20] shadow-xl overflow-hidden z-30"
    >
      <div className="px-3 py-1.5 border-b border-[#303238] flex items-center justify-between text-[10.5px] text-[#666971]">
        <span className="inline-flex items-center gap-1.5">
          <CommandIcon className="w-3.5 h-3.5" />
          <span>
            <span className="font-math-mono text-[#8EC5FF]">/cmd {trimmedQuery}</span>
          </span>
        </span>
        <span>↑/↓ navigate · Enter insert · Esc close</span>
      </div>
      {matches.length === 0 ? (
        <div
          data-testid="cmd-palette-empty"
          className="px-3 py-3 text-[12px] text-[#92959D]"
        >
          No matching command for <span className="font-math-mono text-[#E8E9EC]">"{trimmedQuery}"</span>.
        </div>
      ) : (
        <div className="max-h-[240px] overflow-y-auto divide-y divide-[#303238]/60">
          {matches.map((cmd, idx) => {
            const active = idx === activeIndex;
            const spec = getCommandDisplaySpec(cmd.command);
            return (
              <button
                key={cmd.command}
                type="button"
                data-testid={`cmd-palette-item-${cmd.command}`}
                onMouseDown={(e) => {
                  e.preventDefault();
                  onSelect(cmd);
                }}
                onMouseEnter={() => setActiveIndex(idx)}
                className={`w-full px-3 py-2 text-left flex items-center justify-between gap-3 transition-colors ${
                  active ? 'bg-[#1685F8]/18 text-[#E8E9EC]' : 'bg-transparent text-[#B4B7C0] hover:bg-[#25272C]'
                }`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span
                      dir="ltr"
                      className="text-[12.5px] font-semibold px-1.5 py-0.5 rounded bg-[#25272C] border border-[#3F424A] text-[#FCD34D] shrink-0"
                    >
                      {spec.symbol ? (
                        <KatexFormula latex={spec.latexPreview} fallback={spec.symbol} />
                      ) : (
                        <span className="font-math-mono">{cmd.command}()</span>
                      )}
                    </span>
                    <span className="text-[12px] font-medium text-[#E8E9EC] truncate">
                      {cmd.displayName}
                    </span>
                    <span className="font-math-mono text-[10.5px] text-[#666971] truncate hidden sm:inline">
                      {cmd.command}
                    </span>
                  </div>
                  <div className="text-[11px] text-[#92959D] truncate">{cmd.description}</div>
                </div>
                <span className="text-[10px] text-[#666971] shrink-0 hidden sm:inline">
                  {cmd.category}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
