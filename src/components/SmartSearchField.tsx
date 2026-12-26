import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Calculator,
  CheckCircle2,
  Compass,
  CornerDownLeft,
  Info,
  Search,
  Sparkles,
  Wrench,
  X,
} from 'lucide-react';
import {
  appNotifications,
  NotificationItem,
  NotificationSnapshot,
} from '../services/notificationQueue';
import {
  buildSearchIndex,
  detectComputableExpression,
  SearchAction,
  SearchExampleItem,
  SearchResultCategory,
  searchTensorIndex,
} from '../services/searchRegistry';

interface SmartSearchFieldProps {
  examples: SearchExampleItem[];
  onExecuteAction: (action: SearchAction) => void;
  onComputeExpression: (expr: string) => void;
}

const CATEGORY_ORDER: SearchResultCategory[] = [
  'Tools',
  'Functions & Commands',
  'Navigation',
  'Examples',
];

function getCategoryIcon(cat: SearchResultCategory) {
  switch (cat) {
    case 'Tools':
      return <Wrench className="w-3.5 h-3.5 text-[#1685F8] shrink-0" />;
    case 'Functions & Commands':
      return <Sparkles className="w-3.5 h-3.5 text-[#F59E0B] shrink-0" />;
    case 'Navigation':
      return <Compass className="w-3.5 h-3.5 text-[#22C55E] shrink-0" />;
    default:
      return <Calculator className="w-3.5 h-3.5 text-[#92959D] shrink-0" />;
  }
}

function getNotifStyle(kind: NotificationItem['kind']) {
  switch (kind) {
    case 'error':
      return {
        icon: <AlertCircle className="w-3.5 h-3.5 text-[#EF4444] shrink-0" />,
        bg: 'bg-[#2A191B]',
        border: 'border-[#EF4444]/60',
        text: 'text-[#FCA5A5]',
        badge: 'bg-[#EF4444]/20 text-[#FCA5A5]',
      };
    case 'warning':
      return {
        icon: <AlertTriangle className="w-3.5 h-3.5 text-[#F59E0B] shrink-0" />,
        bg: 'bg-[#282115]',
        border: 'border-[#F59E0B]/55',
        text: 'text-[#FCD34D]',
        badge: 'bg-[#F59E0B]/20 text-[#FCD34D]',
      };
    case 'info':
      return {
        icon: <Info className="w-3.5 h-3.5 text-[#1685F8] shrink-0" />,
        bg: 'bg-[#172130]',
        border: 'border-[#1685F8]/55',
        text: 'text-[#93C5FD]',
        badge: 'bg-[#1685F8]/20 text-[#93C5FD]',
      };
    default:
      return {
        icon: <CheckCircle2 className="w-3.5 h-3.5 text-[#22C55E] shrink-0" />,
        bg: 'bg-[#17271E]',
        border: 'border-[#22C55E]/50',
        text: 'text-[#86EFAC]',
        badge: 'bg-[#22C55E]/20 text-[#86EFAC]',
      };
  }
}

export const SmartSearchField: React.FC<SmartSearchFieldProps> = ({
  examples,
  onExecuteAction,
  onComputeExpression,
}) => {
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [focused, setFocused] = useState(false);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [ringNonce, setRingNonce] = useState(0);
  const [errorPopoverOpen, setErrorPopoverOpen] = useState(false);
  const [notifSnap, setNotifSnap] = useState<NotificationSnapshot>(() =>
    appNotifications.getSnapshot()
  );

  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const ringTimerRef = useRef<number | null>(null);

  const searchIndex = useMemo(() => buildSearchIndex(examples), [examples]);

  // Subscribe to notification queue
  useEffect(() => {
    return appNotifications.subscribe(setNotifSnap);
  }, []);

  // Debounce search query slightly (fast enough to feel instantaneous)
  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedQuery(query), 60);
    return () => window.clearTimeout(t);
  }, [query]);

  // Clean up gradient timer on unmount
  useEffect(() => {
    return () => {
      if (ringTimerRef.current !== null) window.clearTimeout(ringTimerRef.current);
    };
  }, []);

  // Trigger ~2s 4-color gradient border & glow (restarts cleanly on every click)
  const triggerGradientRing = useCallback(() => {
    setRingNonce((n) => n + 1);
    if (ringTimerRef.current !== null) window.clearTimeout(ringTimerRef.current);
    ringTimerRef.current = window.setTimeout(() => {
      setRingNonce(0);
      ringTimerRef.current = null;
    }, 2050);
  }, []);

  // Global shortcut: Ctrl+K / Cmd+K or '/' when not inside editable inputs
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      const target = e.target as HTMLElement | null;
      const isEditable =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable ||
          target.getAttribute('role') === 'textbox' ||
          !!target.closest('[role="textbox"], [contenteditable="true"]'));

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setErrorPopoverOpen(false);
        setDropdownOpen(true);
        triggerGradientRing();
        inputRef.current?.focus();
        inputRef.current?.select();
        return;
      }

      if (e.key === '/' && !isEditable && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        setErrorPopoverOpen(false);
        setDropdownOpen(true);
        triggerGradientRing();
        inputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [triggerGradientRing]);

  // Close dropdown & error popover on outside click
  useEffect(() => {
    const onMouseDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
        setFocused(false);
        setErrorPopoverOpen(false);
      }
    };
    document.addEventListener('mousedown', onMouseDown);
    return () => document.removeEventListener('mousedown', onMouseDown);
  }, []);

  const matches = useMemo(
    () => searchTensorIndex(debouncedQuery, searchIndex, 16),
    [debouncedQuery, searchIndex]
  );

  const computableExpr = useMemo(
    () => detectComputableExpression(debouncedQuery),
    [debouncedQuery]
  );

  // Flatten displayed entries for arrow-key navigation
  const flatItems = useMemo(() => {
    const list: Array<
      | { kind: 'compute'; expr: string }
      | { kind: 'result'; item: (typeof matches)[number]['item'] }
    > = [];
    if (computableExpr) {
      list.push({ kind: 'compute', expr: computableExpr });
    }
    for (const cat of CATEGORY_ORDER) {
      for (const m of matches) {
        if (m.item.category === cat) {
          list.push({ kind: 'result', item: m.item });
        }
      }
    }
    return list;
  }, [matches, computableExpr]);

  useEffect(() => {
    setActiveIndex(0);
  }, [debouncedQuery, dropdownOpen]);

  const handleSelectFlat = useCallback(
    (entry: (typeof flatItems)[number]) => {
      setDropdownOpen(false);
      setFocused(false);
      setErrorPopoverOpen(false);
      setQuery('');
      setDebouncedQuery('');
      inputRef.current?.blur();
      if (entry.kind === 'compute') {
        onComputeExpression(entry.expr);
      } else {
        onExecuteAction(entry.item.action);
      }
    },
    [onComputeExpression, onExecuteAction]
  );

  const activeNotif = notifSnap.active;
  const userIsActivelySearching = focused || dropdownOpen || query.trim().length > 0;
  // Never hide user's active typing behind a notification banner; show notification inline only when idle
  const showBannerInField = !!activeNotif && !userIsActivelySearching;
  const notifStyle = activeNotif ? getNotifStyle(activeNotif.kind) : null;
  const hasRecentErrors = notifSnap.recentErrors.length > 0;

  return (
    <div
      ref={rootRef}
      className="relative w-full min-w-0"
      data-testid="smart-search-container"
    >
      {/* Shell with click-activated 2s 4-color gradient border + subtle glow */}
      <div
        className={`smart-search-shell relative rounded-[10px] ${
          ringNonce > 0 ? 'smart-search-active' : ''
        }`}
        onMouseEnter={() => {
          if (showBannerInField) appNotifications.setPaused(true);
        }}
        onMouseLeave={() => {
          appNotifications.setPaused(false);
        }}
      >
        {ringNonce > 0 && (
          <>
            <span
              key={`glow-${ringNonce}`}
              aria-hidden="true"
              className="smart-search-gradient-glow pointer-events-none"
            />
            <span
              key={`ring-${ringNonce}`}
              aria-hidden="true"
              className="smart-search-gradient-ring pointer-events-none"
            />
          </>
        )}

        <div
          className={`relative z-10 h-9 rounded-[10px] px-2.5 flex items-center gap-2 transition-colors border ${
            showBannerInField && notifStyle
              ? `${notifStyle.bg} ${notifStyle.border}`
              : focused || dropdownOpen
              ? 'bg-[#1B1C20] border-[#3F424A]'
              : 'bg-[#1B1C20] border-[#303238] hover:border-[#3F424A]'
          }`}
          onClick={() => {
            triggerGradientRing();
            if (!showBannerInField) {
              inputRef.current?.focus();
              setDropdownOpen(true);
            }
          }}
        >
          {showBannerInField && activeNotif && notifStyle ? (
            <>
              <button
                type="button"
                data-testid="smart-notif-banner"
                onClick={(e) => {
                  e.stopPropagation();
                  if (activeNotif.kind === 'error' || activeNotif.kind === 'warning') {
                    setErrorPopoverOpen((o) => !o);
                  } else {
                    inputRef.current?.focus();
                    setDropdownOpen(true);
                  }
                }}
                className="flex-1 min-w-0 flex items-center gap-2 text-left"
              >
                {notifStyle.icon}
                <span className={`text-xs font-medium truncate ${notifStyle.text}`}>
                  {activeNotif.message}
                </span>
                {activeNotif.count > 1 && (
                  <span
                    data-testid="smart-notif-count"
                    className={`text-[10px] font-math-mono font-semibold px-1.5 py-0.5 rounded-[4px] shrink-0 ${notifStyle.badge}`}
                  >
                    ×{activeNotif.count}
                  </span>
                )}
              </button>
              <button
                type="button"
                aria-label="Search Tensor"
                title="Focus search"
                onClick={(e) => {
                  e.stopPropagation();
                  setErrorPopoverOpen(false);
                  setDropdownOpen(true);
                  inputRef.current?.focus();
                }}
                className="w-5 h-5 rounded-[4px] text-[#92959D] hover:text-[#E8E9EC] hover:bg-[#2C2F36] inline-flex items-center justify-center shrink-0 transition-colors"
              >
                <Search className="w-3 h-3" />
              </button>
              <button
                type="button"
                data-testid="smart-notif-dismiss"
                aria-label="Dismiss notification"
                onClick={(e) => {
                  e.stopPropagation();
                  setErrorPopoverOpen(false);
                  appNotifications.dismissActive();
                }}
                className="w-5 h-5 rounded-[4px] text-[#92959D] hover:text-[#E8E9EC] hover:bg-[#2C2F36] inline-flex items-center justify-center shrink-0 transition-colors"
              >
                <X className="w-3 h-3" />
              </button>
            </>
          ) : (
            <>
              <Search className="w-3.5 h-3.5 text-[#666971] shrink-0 pointer-events-none" />
              <input
                ref={inputRef}
                type="text"
                role="combobox"
                aria-label="Search Tensor"
                aria-expanded={dropdownOpen}
                aria-controls="smart-search-listbox"
                data-testid="smart-search-input"
                placeholder="Search Tensor"
                value={query}
                onFocus={() => {
                  setFocused(true);
                  setErrorPopoverOpen(false);
                  setDropdownOpen(true);
                  triggerGradientRing();
                }}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setDropdownOpen(true);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    setDropdownOpen(true);
                    setActiveIndex((prev) =>
                      flatItems.length === 0 ? 0 : (prev + 1) % flatItems.length
                    );
                  } else if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    setDropdownOpen(true);
                    setActiveIndex((prev) =>
                      flatItems.length === 0 ? 0 : (prev - 1 + flatItems.length) % flatItems.length
                    );
                  } else if (e.key === 'Enter') {
                    if (flatItems.length > 0 && dropdownOpen) {
                      e.preventDefault();
                      handleSelectFlat(flatItems[Math.min(activeIndex, flatItems.length - 1)]);
                    } else if (computableExpr) {
                      e.preventDefault();
                      handleSelectFlat({ kind: 'compute', expr: computableExpr });
                    }
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    setDropdownOpen(false);
                    setErrorPopoverOpen(false);
                    inputRef.current?.blur();
                    setFocused(false);
                  }
                }}
                className="flex-1 min-w-0 bg-transparent text-xs text-[#E8E9EC] placeholder-[#666971] focus:outline-none"
              />
              {query && (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={(e) => {
                    e.stopPropagation();
                    setQuery('');
                    setDebouncedQuery('');
                    inputRef.current?.focus();
                  }}
                  className="w-5 h-5 rounded-[4px] text-[#92959D] hover:text-[#E8E9EC] hover:bg-[#2C2F36] inline-flex items-center justify-center shrink-0 transition-colors"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
              {!query && hasRecentErrors && (
                <button
                  type="button"
                  data-testid="smart-error-history-btn"
                  aria-label={`${notifSnap.recentErrors.length} recent errors`}
                  title="Recent errors & details"
                  onClick={(e) => {
                    e.stopPropagation();
                    setDropdownOpen(false);
                    setErrorPopoverOpen((o) => !o);
                  }}
                  className="h-5 px-1.5 rounded-[4px] bg-[#EF4444]/15 border border-[#EF4444]/40 text-[#FCA5A5] text-[10px] font-math-mono inline-flex items-center gap-1 shrink-0 hover:bg-[#EF4444]/25 transition-colors"
                >
                  <AlertCircle className="w-3 h-3" />
                  <span>{notifSnap.recentErrors.length}</span>
                </button>
              )}
              {!query && !hasRecentErrors && (
                <kbd className="hidden sm:inline-flex items-center px-1.5 py-0.5 rounded-[4px] bg-[#25272C] border border-[#303238] text-[10px] font-math-mono text-[#666971] shrink-0">
                  Ctrl K
                </kbd>
              )}
            </>
          )}
        </div>
      </div>

      {/* Grouped Search Results Dropdown */}
      {dropdownOpen && (
        <div
          id="smart-search-listbox"
          role="listbox"
          data-testid="smart-search-dropdown"
          className="smart-search-dropdown absolute left-0 right-0 mt-1.5 rounded-[12px] bg-[#202226] border border-[#3F424A] shadow-[0_18px_42px_rgba(0,0,0,0.62)] overflow-hidden z-[80] max-h-[65vh] overflow-y-auto"
        >
          {flatItems.length === 0 ? (
            <div className="px-4 py-5 text-center text-xs text-[#666971]">
              No matching tools, commands, or examples for &ldquo;{query}&rdquo;.
            </div>
          ) : (
            <div className="p-1.5 flex flex-col gap-1">
              {computableExpr && (
                <button
                  type="button"
                  role="option"
                  aria-selected={activeIndex === 0}
                  data-testid="smart-search-compute-item"
                  onMouseEnter={() => setActiveIndex(0)}
                  onClick={() => handleSelectFlat({ kind: 'compute', expr: computableExpr })}
                  className={`w-full px-2.5 py-2 rounded-[8px] flex items-center justify-between gap-2 text-left transition-colors ${
                    activeIndex === 0
                      ? 'bg-[#1685F8]/18 border border-[#1685F8]/40 text-[#E8E9EC]'
                      : 'border border-transparent text-[#E8E9EC] hover:bg-[#2C2F36]'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <Calculator className="w-3.5 h-3.5 text-[#1685F8] shrink-0" />
                    <div className="min-w-0">
                      <div className="text-xs font-medium truncate">
                        Compute <span className="font-math-mono text-[#7DD3FC]">{computableExpr}</span>
                      </div>
                      <div className="text-[10.5px] text-[#92959D]">
                        Send directly to Computational Calculator
                      </div>
                    </div>
                  </div>
                  <CornerDownLeft className="w-3.5 h-3.5 text-[#666971] shrink-0" />
                </button>
              )}

              {CATEGORY_ORDER.map((cat) => {
                const catMatches = matches.filter((m) => m.item.category === cat);
                if (catMatches.length === 0) return null;
                return (
                  <div key={cat} className="flex flex-col gap-0.5">
                    <div className="px-2.5 pt-2 pb-1 text-[10px] font-semibold uppercase tracking-[0.08em] text-[#666971]">
                      {cat}
                    </div>
                    {catMatches.map((m) => {
                      const flatIdx = flatItems.findIndex(
                        (fi) => fi.kind === 'result' && fi.item.id === m.item.id
                      );
                      const isActive = flatIdx === activeIndex;
                      return (
                        <button
                          key={m.item.id}
                          type="button"
                          role="option"
                          aria-selected={isActive}
                          data-testid={`smart-search-item-${m.item.id}`}
                          onMouseEnter={() => {
                            if (flatIdx >= 0) setActiveIndex(flatIdx);
                          }}
                          onClick={() => handleSelectFlat({ kind: 'result', item: m.item })}
                          className={`w-full px-2.5 py-2 rounded-[8px] flex items-center justify-between gap-2 text-left transition-colors ${
                            isActive
                              ? 'bg-[#2C2F36] border border-[#3F424A] text-[#E8E9EC]'
                              : 'border border-transparent text-[#E8E9EC] hover:bg-[#2C2F36]'
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            {getCategoryIcon(cat)}
                            <div className="min-w-0">
                              <div className="text-xs font-medium truncate">{m.item.title}</div>
                              <div className="text-[10.5px] text-[#92959D] truncate">
                                {m.item.subtitle}
                              </div>
                            </div>
                          </div>
                          {m.item.badge && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded-[4px] bg-[#1B1C20] border border-[#303238] text-[#92959D] shrink-0 whitespace-nowrap">
                              {m.item.badge}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Error / Warning Details Popover */}
      {errorPopoverOpen && (
        <div
          role="dialog"
          aria-label="Error and warning details"
          data-testid="smart-error-popover"
          className="absolute left-0 right-0 mt-1.5 rounded-[12px] bg-[#202226] border border-[#3F424A] shadow-[0_18px_42px_rgba(0,0,0,0.62)] overflow-hidden z-[85]"
        >
          <div className="px-3 py-2 border-b border-[#303238] flex items-center justify-between gap-2">
            <span className="text-[10.5px] font-semibold uppercase tracking-[0.08em] text-[#FCA5A5] inline-flex items-center gap-1.5">
              <AlertCircle className="w-3.5 h-3.5 text-[#EF4444]" />
              <span>Notification Details</span>
            </span>
            <div className="flex items-center gap-1.5">
              {hasRecentErrors && (
                <button
                  type="button"
                  onClick={() => {
                    appNotifications.clearRecentErrors();
                    setErrorPopoverOpen(false);
                  }}
                  className="text-[10.5px] text-[#92959D] hover:text-[#E8E9EC] px-1.5 py-0.5 rounded bg-[#25272C] border border-[#303238]"
                >
                  Clear
                </button>
              )}
              <button
                type="button"
                aria-label="Close details"
                onClick={() => setErrorPopoverOpen(false)}
                className="w-5 h-5 rounded inline-flex items-center justify-center text-[#92959D] hover:text-[#E8E9EC]"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="max-h-[260px] overflow-y-auto p-2 flex flex-col gap-2">
            {activeNotif && (activeNotif.kind === 'error' || activeNotif.kind === 'warning') && (
              <div className="p-2.5 rounded-[8px] bg-[#1B1C20] border border-[#EF4444]/35 flex flex-col gap-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-[#FCA5A5]">
                    {activeNotif.title || (activeNotif.kind === 'warning' ? 'Warning' : 'Error')}
                  </span>
                  {activeNotif.count > 1 && (
                    <span className="text-[10px] font-math-mono text-[#FCA5A5]">×{activeNotif.count}</span>
                  )}
                </div>
                <p className="text-xs text-[#E8E9EC] leading-relaxed">{activeNotif.message}</p>
                {(activeNotif.operation || activeNotif.input) && (
                  <div className="mt-1 pt-1.5 border-t border-[#303238] flex flex-col gap-0.5 text-[10.5px] font-math-mono text-[#92959D]">
                    {activeNotif.operation && (
                      <div>
                        <span className="text-[#666971]">Operation: </span>
                        <span className="text-[#B4B7C0]">{activeNotif.operation}</span>
                      </div>
                    )}
                    {activeNotif.input && (
                      <div className="break-all">
                        <span className="text-[#666971]">Input: </span>
                        <span className="text-[#B4B7C0]">{activeNotif.input}</span>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {notifSnap.recentErrors
              .filter((e) => e.id !== activeNotif?.id)
              .map((errItem) => (
                <div
                  key={errItem.id}
                  className="p-2.5 rounded-[8px] bg-[#1B1C20] border border-[#303238] flex flex-col gap-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-[#FCA5A5] truncate">
                      {errItem.title || 'Error'}
                    </span>
                    <span className="text-[10px] font-math-mono text-[#666971] shrink-0">
                      {errItem.count > 1 ? `×${errItem.count} · ` : ''}
                      {new Date(errItem.timestamp).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>
                  <p className="text-[11.5px] text-[#E8E9EC] leading-snug">{errItem.message}</p>
                  {(errItem.operation || errItem.input) && (
                    <div className="text-[10px] font-math-mono text-[#92959D] pt-1 border-t border-[#303238]">
                      {errItem.operation && <div>Operation: {errItem.operation}</div>}
                      {errItem.input && <div className="break-all">Input: {errItem.input}</div>}
                    </div>
                  )}
                </div>
              ))}
          </div>
        </div>
      )}
    </div>
  );
};
