import React, { useState } from 'react';
import { Copy, Star, Trash2, X } from 'lucide-react';
import { toMathDisplay } from '../math_engine/normalizer';
import { HistoryRecord } from '../math_engine/types';

interface HistoryModalProps {
  open: boolean;
  items: HistoryRecord[];
  onToggleFavorite: (id: string, fav: boolean) => Promise<void>;
  onDeleteItem: (id: string) => Promise<void>;
  onClearAll: () => Promise<void>;
  onRestoreItem: (item: HistoryRecord) => void;
  onCopyText: (text: string, label: string) => void;
  onClose: () => void;
}

export const HistoryModal: React.FC<HistoryModalProps> = ({
  open,
  items,
  onToggleFavorite,
  onDeleteItem,
  onClearAll,
  onRestoreItem,
  onCopyText,
  onClose,
}) => {
  const [search, setSearch] = useState('');
  const [favOnly, setFavOnly] = useState(false);

  if (!open) return null;

  const filtered = items.filter((item) => {
    if (favOnly && !item.favorite) return false;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      const hay = `${item.original_expression} ${item.display_expression} ${item.final_display} ${item.problem_type}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="history-modal-title"
      data-testid="history-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center cad-modal-overlay p-4"
    >
      <section className="w-full max-w-[780px] max-h-[85vh] cad-modal-surface rounded-xl overflow-hidden flex flex-col">
        <div className="min-h-[48px] px-4 py-2.5 cad-panel-header flex items-center justify-between gap-2">
          <h2 id="history-modal-title" className="text-[11.5px] font-semibold tracking-[0.08em] uppercase text-[#E8E9EC]">
            Calculation History ({items.length})
          </h2>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClearAll}
              disabled={items.length === 0}
              data-tooltip="Delete all saved calculations"
              className="px-2.5 py-1 rounded-md border border-[rgba(248,113,113,0.35)] bg-[rgba(248,113,113,0.12)] hover:bg-[rgba(248,113,113,0.20)] text-[#FCA5A5] text-xs font-medium disabled:opacity-40 transition-colors"
            >
              Clear All
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close History"
              data-tooltip="Close History"
              className="w-7 h-7 inline-flex items-center justify-center rounded-md cad-btn-secondary text-[#92959D] hover:text-[#E8E9EC]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-4 flex flex-col gap-3 overflow-y-auto">
          {/* Search & Favorites Toolbar */}
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              aria-label="Search history"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search expressions or results..."
              className="flex-1 min-w-[180px] cad-input rounded-md px-3 py-1.5 text-xs"
            />

            <button
              type="button"
              onClick={() => setFavOnly((v) => !v)}
              aria-pressed={favOnly}
              data-tooltip="Show starred items only"
              className={`px-2.5 py-1.5 rounded-md border text-xs inline-flex items-center gap-1.5 transition-colors ${
                favOnly
                  ? 'bg-[rgba(251,191,36,0.14)] border-[rgba(251,191,36,0.45)] text-[#F59E0B]'
                  : 'cad-btn-secondary text-[#92959D] hover:text-[#E8E9EC]'
              }`}
            >
              <Star className="w-3.5 h-3.5" fill={favOnly ? 'currentColor' : 'none'} />
              <span>Favorites</span>
            </button>
          </div>

          {/* Items List */}
          <div className="flex flex-col gap-2" data-testid="history-items-list">
            {filtered.length === 0 ? (
              <div className="text-center py-8 text-xs text-[#666971]">
                No history entries match your current search.
              </div>
            ) : (
              filtered.map((item) => (
                <div
                  key={item.id}
                  className="cad-well hover:border-[rgba(22,133,248,0.34)] flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg transition-colors"
                >
                  <button
                    type="button"
                    onClick={() => {
                      onRestoreItem(item);
                      onClose();
                    }}
                    className="flex-1 min-w-0 text-left flex flex-col gap-0.5"
                  >
                    <div className="font-math-mono text-xs font-semibold text-[#E8E9EC] truncate">
                      {toMathDisplay(item.display_expression || item.original_expression)}
                    </div>
                    <div className="font-math-mono text-xs text-[#1685F8] truncate tabular-nums">
                      = {toMathDisplay(item.final_display || item.final_answer)}
                    </div>
                    <div className="text-[11px] text-[#666971] flex items-center gap-1.5">
                      <span>{item.problem_type.replace(/_/g, ' ')}</span>
                      <span aria-hidden="true">·</span>
                      <span>{item.operation}</span>
                    </div>
                  </button>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => onToggleFavorite(item.id, !item.favorite)}
                      aria-label={`Favorite ${item.display_expression}`}
                      data-tooltip={item.favorite ? 'Remove from favorites' : 'Mark as favorite'}
                      className={`w-7 h-7 inline-flex items-center justify-center rounded-md border transition-colors ${
                        item.favorite
                          ? 'text-[#F59E0B] bg-[rgba(251,191,36,0.14)] border-[rgba(251,191,36,0.40)]'
                          : 'cad-btn-secondary text-[#92959D]'
                      }`}
                    >
                      <Star className="w-3.5 h-3.5" fill={item.favorite ? 'currentColor' : 'none'} />
                    </button>
                    <button
                      type="button"
                      onClick={() => onCopyText(toMathDisplay(item.display_expression || item.original_expression), 'Expression copied')}
                      aria-label={`Copy expression ${item.display_expression}`}
                      data-tooltip="Copy expression"
                      className="px-2 h-7 inline-flex items-center gap-1 rounded-md cad-btn-secondary text-[11px] text-[#E8E9EC]"
                    >
                      <Copy className="w-3 h-3 text-[#92959D]" />
                      <span>Expr</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onCopyText(toMathDisplay(item.final_display || item.final_answer), 'Answer copied')}
                      aria-label={`Copy answer ${item.final_display}`}
                      data-tooltip="Copy answer"
                      className="px-2 h-7 inline-flex items-center gap-1 rounded-md cad-btn-secondary text-[11px] text-[#E8E9EC]"
                    >
                      <Copy className="w-3 h-3 text-[#92959D]" />
                      <span>Ans</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteItem(item.id)}
                      aria-label={`Delete ${item.display_expression}`}
                      data-tooltip="Delete history item"
                      className="w-7 h-7 inline-flex items-center justify-center rounded-md cad-btn-secondary hover:bg-[rgba(248,113,113,0.16)] hover:border-[rgba(248,113,113,0.38)] hover:text-[#FCA5A5] text-[#92959D]"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </section>
    </div>
  );
};
