import React, { useMemo, useState } from 'react';
import { Keyboard, Play, Search, X } from 'lucide-react';
import { getCommandDisplaySpec, getCommandMathSymbol } from '../math_engine/commandSymbols';
import { toLatexSafe } from '../math_engine/normalizer';
import {
  COMMAND_CATEGORIES,
  COMMAND_REGISTRY,
  CommandCategory,
  CommandDefinition,
  searchCommands,
} from '../services/commandRegistry';
import { CommandIcon } from './CommandIcon';
import { KatexFormula } from './KatexFormula';

interface CommandsModalProps {
  open: boolean;
  onInsertCommand: (cmd: CommandDefinition) => void;
  onLoadExample: (example: string) => void;
  onClose: () => void;
}

export const CommandsModal: React.FC<CommandsModalProps> = ({
  open,
  onInsertCommand,
  onLoadExample,
  onClose,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<CommandCategory | 'ALL'>('ALL');
  const [activeCommandName, setActiveCommandName] = useState<string>(
    COMMAND_REGISTRY[0]?.command || 'sqrt'
  );

  const categoryCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const c of COMMAND_REGISTRY) {
      if (c.status === 'Implemented') {
        counts.set(c.category, (counts.get(c.category) ?? 0) + 1);
      }
    }
    return counts;
  }, []);

  const filteredCommands = useMemo(() => {
    const hits = searchCommands(searchQuery, true);
    if (selectedCategory === 'ALL') return hits;
    return hits.filter((c) => c.category === selectedCategory);
  }, [searchQuery, selectedCategory]);

  const activeCommand = useMemo(() => {
    return (
      filteredCommands.find((c) => c.command === activeCommandName) ||
      filteredCommands[0] ||
      null
    );
  }, [filteredCommands, activeCommandName]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Commands Library"
      data-testid="commands-modal"
      className="fixed inset-0 z-50 flex items-center justify-center cad-modal-overlay p-3 sm:p-5"
      onClick={onClose}
    >
      <div
        className="cad-modal-surface w-full max-w-[1060px] h-[min(82vh,680px)] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 py-3 border-b border-[#303238] bg-[#202226] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <CommandIcon className="w-6 h-6" />
            <div className="min-w-0">
              <h2 className="text-[14px] font-semibold text-[#E8E9EC] truncate">
                Commands Library
              </h2>
              <p className="text-[11px] text-[#92959D] truncate">
                Mac CMD — type <span className="font-math-mono text-[#8EC5FF]">/cmd</span>
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Commands Library"
            className="w-8 h-8 rounded-[6px] cad-btn-secondary inline-flex items-center justify-center text-[#92959D] hover:text-[#E8E9EC] shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Search Bar */}
        <div className="px-4 py-2.5 border-b border-[#303238] bg-[#1B1C20] shrink-0">
          <div className="relative">
            <Search className="w-4 h-4 text-[#666971] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              data-testid="commands-search-input"
              placeholder="Search by command, math name, category, or keyword (e.g. prime, range, dijkstra, laplace)..."
              className="w-full h-9 pl-9 pr-8 rounded-[7px] bg-[#25272C] border border-[#3F424A] focus:border-[#1685F8] outline-none text-[12.5px] text-[#E8E9EC] placeholder:text-[#666971]"
              autoFocus
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#666971] hover:text-[#E8E9EC]"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* 3-Column Body */}
        <div className="flex-1 min-h-0 flex flex-col md:flex-row">
          {/* Categories Rail */}
          <div className="md:w-[220px] border-b md:border-b-0 md:border-r border-[#303238] bg-[#1B1C20] overflow-x-auto md:overflow-y-auto p-2 flex md:flex-col gap-0.5 shrink-0">
            <button
              type="button"
              onClick={() => setSelectedCategory('ALL')}
              className={`px-2.5 h-8 rounded-[6px] text-[12px] font-medium flex items-center justify-between gap-2 whitespace-nowrap shrink-0 transition-colors ${
                selectedCategory === 'ALL'
                  ? 'bg-[#1685F8]/14 text-[#8EC5FF] border border-[#1685F8]/35'
                  : 'text-[#92959D] hover:text-[#E8E9EC] hover:bg-[#2C2F36] border border-transparent'
              }`}
            >
              <span>All Commands</span>
              <span className="font-math-mono text-[10.5px] text-[#666971]">
                {COMMAND_REGISTRY.filter((c) => c.status === 'Implemented').length}
              </span>
            </button>
            {COMMAND_CATEGORIES.map((cat) => {
              const count = categoryCounts.get(cat) ?? 0;
              if (count === 0) return null;
              const active = selectedCategory === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  className={`px-2.5 h-8 rounded-[6px] text-[12px] font-medium flex items-center justify-between gap-2 whitespace-nowrap shrink-0 transition-colors text-left ${
                    active
                      ? 'bg-[#1685F8]/14 text-[#8EC5FF] border border-[#1685F8]/35'
                      : 'text-[#92959D] hover:text-[#E8E9EC] hover:bg-[#2C2F36] border border-transparent'
                  }`}
                >
                  <span className="truncate">{cat}</span>
                  <span className="font-math-mono text-[10.5px] text-[#666971]">{count}</span>
                </button>
              );
            })}
          </div>

          {/* Commands List */}
          <div className="flex-1 min-h-0 overflow-y-auto p-2 bg-[#202226] md:max-w-[360px] md:border-r border-[#303238]">
            {filteredCommands.length === 0 ? (
              <div className="p-6 text-center text-[12.5px] text-[#92959D]">
                No commands match <span className="font-math-mono text-[#E8E9EC]">"{searchQuery}"</span>.
              </div>
            ) : (
              <div className="flex flex-col gap-1">
                {filteredCommands.map((cmd) => {
                  const isActive = activeCommand?.command === cmd.command;
                  return (
                    <button
                      key={cmd.command}
                      type="button"
                      data-testid={`command-item-${cmd.command}`}
                      onClick={() => setActiveCommandName(cmd.command)}
                      onDoubleClick={() => {
                        onInsertCommand(cmd);
                        onClose();
                      }}
                      className={`w-full text-left px-3 py-2 rounded-[7px] border transition-colors ${
                        isActive
                          ? 'bg-[#25272C] border-[#1685F8]/55 text-[#E8E9EC]'
                          : 'bg-transparent border-transparent hover:bg-[#2C2F36] text-[#B4B7C0]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 min-w-0">
                          {getCommandMathSymbol(cmd.command) && (
                            <span className="font-math-mono text-[12.5px] font-semibold px-1.5 py-0.5 rounded bg-[#1B1C20] border border-[#303238] text-[#FCD34D] shrink-0">
                              {getCommandMathSymbol(cmd.command)}
                            </span>
                          )}
                          <span className="font-math-mono text-[12.5px] font-semibold text-[#8EC5FF] truncate">
                            {cmd.command}()
                          </span>
                        </span>
                        {cmd.keyboardAvailable && (
                          <Keyboard className="w-3 h-3 text-[#666971] shrink-0" />
                        )}
                      </div>
                      <div className="text-[11.5px] text-[#E8E9EC] truncate mt-0.5">
                        {cmd.displayName}
                      </div>
                      <div className="text-[10.5px] text-[#666971] truncate">{cmd.category}</div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Detail Inspector */}
          <div className="flex-1 min-h-0 bg-[#202226] flex flex-col">
            {activeCommand ? (
              <>
                <div className="flex-1 min-h-0 overflow-y-auto p-5 flex flex-col gap-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        {getCommandMathSymbol(activeCommand.command) && (
                          <span className="font-math-mono text-[15px] font-semibold px-2 py-0.5 rounded-[6px] bg-[#1B1C20] border border-[#3F424A] text-[#FCD34D]">
                            {getCommandMathSymbol(activeCommand.command)}
                          </span>
                        )}
                        <h3 className="text-[16px] font-semibold text-[#E8E9EC]">
                          {activeCommand.displayName}
                        </h3>
                      </div>
                      <p className="text-[12px] text-[#92959D] mt-1">
                        {activeCommand.category} · {activeCommand.requiredEngine}
                      </p>
                    </div>
                  </div>

                  <p className="text-[13px] leading-relaxed text-[#D4D6DC]">
                    {activeCommand.description}
                  </p>

                  <div className="flex flex-col gap-1.5">
                    <span className="text-[10.5px] font-semibold uppercase tracking-wider text-[#666971]">
                      Mathematical Form &amp; Syntax
                    </span>
                    <div className="px-3 py-2.5 rounded-[7px] bg-[#1B1C20] border border-[#303238] flex flex-col gap-1.5">
                      <div className="text-[16px] text-[#E8E9EC] overflow-x-auto" dir="ltr">
                        <KatexFormula
                          latex={getCommandDisplaySpec(activeCommand.command).latexPreview}
                          fallback={activeCommand.syntax}
                        />
                      </div>
                      <div className="font-math-mono text-[11px] text-[#666971]">
                        Syntax: <span className="text-[#8EC5FF]">{activeCommand.syntax}</span>
                      </div>
                    </div>
                  </div>

                  {activeCommand.parameters.length > 0 && (
                    <div className="flex flex-col gap-1.5">
                      <span className="text-[10.5px] font-semibold uppercase tracking-wider text-[#666971]">
                        Parameters
                      </span>
                      <div className="rounded-[7px] border border-[#303238] bg-[#1B1C20] divide-y divide-[#303238]">
                        {activeCommand.parameters.map((p) => (
                          <div key={p.name} className="px-3 py-2 flex flex-col gap-0.5">
                            <div className="flex items-center gap-2">
                              <span className="font-math-mono text-[12px] font-semibold text-[#E8E9EC]">
                                {p.name}
                              </span>
                              {p.optional && (
                                <span className="text-[10px] text-[#666971]">optional</span>
                              )}
                            </div>
                            <span className="text-[11.5px] text-[#92959D]">{p.description}</span>
                            {p.unitNote && (
                              <span className="text-[10.5px] text-[#FCD34D]">Unit: {p.unitNote}</span>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="flex flex-col gap-1.5">
                    <span className="text-[10.5px] font-semibold uppercase tracking-wider text-[#666971]">
                      Runnable Example
                    </span>
                    <div className="p-3 rounded-[7px] bg-[#1B1C20] border border-[#303238] flex flex-col gap-2">
                      <div className="text-[14px] text-[#E8E9EC] overflow-x-auto" dir="ltr">
                        <KatexFormula
                          latex={toLatexSafe(activeCommand.example)}
                          fallback={activeCommand.example}
                        />
                      </div>
                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#303238]">
                        <span className="text-[12px] text-[#86EFAC] overflow-x-auto" dir="ltr">
                          → <KatexFormula latex={toLatexSafe(activeCommand.expectedResult)} fallback={activeCommand.expectedResult} />
                        </span>
                        <button
                          type="button"
                          data-testid="commands-run-example-btn"
                          onClick={() => {
                            onLoadExample(activeCommand.example);
                            onClose();
                          }}
                          className="h-7 px-2.5 rounded-[5px] cad-btn-secondary text-[11px] font-semibold inline-flex items-center gap-1.5 text-[#E8E9EC] shrink-0"
                        >
                          <Play className="w-3 h-3 text-[#22C55E]" />
                          Load Example
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="shrink-0 px-5 py-3 border-t border-[#303238] bg-[#202226] flex items-center justify-end gap-2">
                  <button
                    type="button"
                    data-testid="commands-insert-btn"
                    onClick={() => {
                      onInsertCommand(activeCommand);
                      onClose();
                    }}
                    className="h-9 px-4 cad-btn-primary text-[12.5px] font-semibold inline-flex items-center gap-2"
                  >
                    Insert {getCommandMathSymbol(activeCommand.command) || `${activeCommand.command}()`}
                  </button>
                </div>
              </>
            ) : (
              <div className="flex-1 flex items-center justify-center p-5 text-[13px] text-[#666971]">
                Select a command to inspect its syntax and runnable example.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
