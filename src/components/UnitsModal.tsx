import React, { useMemo, useState } from 'react';
import { Search, X } from 'lucide-react';
import { UNIT_CATEGORIES, UnitDefinition } from '../math_engine/units';

interface UnitsModalProps {
  open: boolean;
  onSelectUnit: (unitId: string, label: string) => void;
  onClose: () => void;
}

export const UnitsModal: React.FC<UnitsModalProps> = ({ open, onSelectUnit, onClose }) => {
  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('All');

  const filteredGroups = useMemo(() => {
    const q = search.trim().toLowerCase();
    return UNIT_CATEGORIES.filter((cat) => selectedCategory === 'All' || cat.name === selectedCategory)
      .map((cat) => {
        if (!q) return cat;
        const matched = cat.units.filter(
          (u) =>
            u.label.toLowerCase().includes(q) ||
            u.unitId.toLowerCase().includes(q) ||
            (u.subtitle || '').toLowerCase().includes(q) ||
            cat.name.toLowerCase().includes(q)
        );
        return { ...cat, units: matched };
      })
      .filter((cat) => cat.units.length > 0);
  }, [search, selectedCategory]);

  if (!open) return null;

  const handlePick = (u: UnitDefinition) => {
    onSelectUnit(u.unitId, u.label);
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="units-modal-title"
      data-testid="units-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center cad-modal-overlay p-4"
    >
      <section className="w-full max-w-[740px] max-h-[85vh] cad-modal-surface rounded-xl overflow-hidden flex flex-col">
        <div className="min-h-[48px] px-4 py-2.5 cad-panel-header flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <h2 id="units-modal-title" className="text-[11.5px] font-semibold tracking-[0.08em] uppercase text-[#E8E9EC]">
              Physical Units
            </h2>
            <span className="text-[11px] text-[#666971] hidden sm:inline">
              Select a unit to insert as a dimensional token
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Units"
            className="w-7 h-7 inline-flex items-center justify-center rounded-md cad-btn-secondary text-[#92959D] hover:text-[#E8E9EC]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Compact Search & Category Filter */}
        <div className="px-4 py-3 bg-[#202226]/75 border-b border-[#303238] flex flex-col gap-2.5">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#666971] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter units (km, m/s², psi, °C, Energy...)"
              aria-label="Filter physical units"
              className="w-full cad-input rounded-md pl-8 pr-3 py-1.5 text-xs focus:border-[#B4B7C0]"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {['All', ...UNIT_CATEGORIES.map((c) => c.name)].map((catName) => {
              const active = selectedCategory === catName;
              return (
                <button
                  key={catName}
                  type="button"
                  data-testid={`unit-category-${catName}`}
                  onClick={() => setSelectedCategory(catName)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium whitespace-nowrap shrink-0 border transition-colors ${
                    active
                      ? 'bg-[rgba(34,211,238,0.14)] border-[rgba(34,211,238,0.55)] text-[#B4B7C0]'
                      : 'bg-[#202226]/80 border-[#303238] text-[#92959D] hover:text-[#E8E9EC] hover:border-[#3F424A]'
                  }`}
                >
                  {catName}
                </button>
              );
            })}
          </div>
        </div>

        {/* Grouped Units Grid */}
        <div className="p-4 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-3">
          {filteredGroups.map((group) => (
            <div
              key={group.name}
              className="cad-well rounded-lg p-3 flex flex-col gap-2.5"
            >
              <div className="flex items-center justify-between border-b border-[#303238] pb-1.5">
                <span className="text-[11px] font-semibold tracking-[0.06em] uppercase text-[#92959D]">
                  {group.name}
                </span>
                <span className="text-[10px] font-math-mono text-[#666971] tabular-nums">
                  {group.units.length}
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {group.units.map((u) => (
                  <button
                    key={`${group.name}-${u.unitId}`}
                    type="button"
                    data-testid={`pick-unit-${u.unitId}`}
                    onClick={() => handlePick(u)}
                    className="px-2.5 py-1.5 rounded-md border border-[rgba(34,211,238,0.26)] bg-[#202226] hover:bg-[rgba(34,211,238,0.14)] hover:border-[#B4B7C0] text-[#B4B7C0] font-math-mono text-xs font-semibold inline-flex flex-col items-center justify-center transition-colors min-w-[44px]"
                  >
                    <span>{u.label}</span>
                    {u.unitId === 'g0' && (
                      <span className="text-[9px] font-normal text-[#92959D] leading-tight">
                        9.81 m/s²
                      </span>
                    )}
                  </button>
                ))}
              </div>
            </div>
          ))}
          {filteredGroups.length === 0 && (
            <div className="col-span-full text-center py-6 text-xs text-[#666971]">
              No matching physical units found.
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
