import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';

export interface CustomSelectOption {
  value: string;
  label: string;
}

interface CustomSelectProps {
  value: string;
  options: CustomSelectOption[];
  onChange: (value: string) => void;
  placeholder?: string;
  ariaLabel?: string;
  className?: string;
  menuClassName?: string;
  testId?: string;
  resetAfterSelect?: boolean;
  align?: 'left' | 'right';
}

interface MenuCoords {
  top: number;
  left?: number;
  right?: number;
  minWidth: number;
  maxHeight: number;
}

export const CustomSelect: React.FC<CustomSelectProps> = ({
  value,
  options,
  onChange,
  placeholder = 'Select...',
  ariaLabel,
  className = '',
  menuClassName = '',
  testId,
  resetAfterSelect = false,
  align = 'left',
}) => {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [coords, setCoords] = useState<MenuCoords | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const listboxId = useId();

  const selectedOption = options.find((opt) => opt.value === value);
  const displayLabel = selectedOption ? selectedOption.label : placeholder;

  const updateMenuPosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const viewportW = window.innerWidth;
    const viewportH = window.innerHeight;

    // Close menu if its trigger scrolled completely out of the viewport
    if (rect.bottom < 0 || rect.top > viewportH || rect.right < 0 || rect.left > viewportW) {
      setOpen(false);
      return;
    }

    const estimatedHeight = Math.min(260, options.length * 34 + 12);
    const spaceBelow = viewportH - rect.bottom - 8;
    const spaceAbove = rect.top - 8;
    const openUpward = spaceBelow < estimatedHeight && spaceAbove > spaceBelow;
    const maxHeight = Math.max(120, Math.min(260, openUpward ? spaceAbove : spaceBelow));
    const minWidth = Math.max(rect.width, 168);
    const actualHeight = Math.min(estimatedHeight, maxHeight);
    const top = openUpward
      ? Math.max(8, rect.top - actualHeight - 4)
      : Math.min(viewportH - actualHeight - 8, rect.bottom + 4);

    if (align === 'right') {
      const right = Math.max(8, Math.min(viewportW - rect.right, viewportW - minWidth - 8));
      setCoords({ top, right, minWidth, maxHeight });
    } else {
      const left = Math.max(8, Math.min(rect.left, viewportW - minWidth - 8));
      setCoords({ top, left, minWidth, maxHeight });
    }
  }, [align, options.length]);

  useLayoutEffect(() => {
    if (!open) return;
    updateMenuPosition();
  }, [open, updateMenuPosition]);

  useEffect(() => {
    if (!open) return;

    const currentIdx = options.findIndex((opt) => opt.value === value);
    setActiveIndex(currentIdx >= 0 ? currentIdx : 0);

    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) {
        return;
      }
      setOpen(false);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((prev) => (options.length === 0 ? -1 : (prev + 1) % options.length));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((prev) =>
          options.length === 0 ? -1 : (prev - 1 + options.length) % options.length
        );
      } else if (e.key === 'Enter' && activeIndex >= 0 && activeIndex < options.length) {
        e.preventDefault();
        const chosen = options[activeIndex];
        onChange(chosen.value);
        if (resetAfterSelect) {
          setActiveIndex(-1);
        }
        setOpen(false);
        triggerRef.current?.focus();
      }
    };

    const handleScrollOrResize = (e?: Event) => {
      // Ignore scrolling inside the dropdown list itself
      if (e?.type === 'scroll' && menuRef.current?.contains(e.target as Node | null)) {
        return;
      }
      updateMenuPosition();
    };

    window.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleScrollOrResize);
    window.addEventListener('scroll', handleScrollOrResize, true);
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleScrollOrResize);
      window.removeEventListener('scroll', handleScrollOrResize, true);
    };
  }, [open, options, value, activeIndex, onChange, resetAfterSelect, updateMenuPosition]);

  const portalMenu =
    open && coords && typeof document !== 'undefined'
      ? createPortal(
          <div
            ref={menuRef}
            id={listboxId}
            role="listbox"
            aria-label={ariaLabel}
            style={{
              position: 'fixed',
              top: `${coords.top}px`,
              ...(coords.left !== undefined ? { left: `${coords.left}px` } : {}),
              ...(coords.right !== undefined ? { right: `${coords.right}px` } : {}),
              minWidth: `${coords.minWidth}px`,
              maxHeight: `${coords.maxHeight}px`,
              zIndex: 9999,
            }}
            className={`cad-glass-popover py-1 overflow-y-auto ${menuClassName}`}
          >
            {options.map((opt, idx) => {
              const isSelected = !resetAfterSelect && opt.value === value;
              const isHighlighted = idx === activeIndex;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={(e) => {
                    e.stopPropagation();
                    onChange(opt.value);
                    if (resetAfterSelect) {
                      setActiveIndex(-1);
                    }
                    setOpen(false);
                  }}
                  className={`w-full px-3 py-1.5 text-left text-xs flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-[#1685F8]/18 text-[#FFFFFF] font-medium'
                      : isHighlighted
                      ? 'bg-[#2C2F36] text-[#E8E9EC]'
                      : 'text-[#E8E9EC] hover:bg-[#2C2F36]'
                  }`}
                >
                  <span className="truncate">{opt.label}</span>
                  {isSelected && <Check className="w-3.5 h-3.5 text-[#1685F8] shrink-0" />}
                </button>
              );
            })}
          </div>,
          document.body
        )
      : null;

  return (
    <div className="relative inline-block">
      <button
        ref={triggerRef}
        type="button"
        role="combobox"
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-controls={open ? listboxId : undefined}
        data-testid={testId}
        onClick={() => setOpen((prev) => !prev)}
        className={`inline-flex items-center justify-between gap-2 bg-[#1B1C20] border rounded-[8px] px-2.5 py-1.5 text-xs text-[#E8E9EC] transition-colors focus:outline-none cursor-pointer ${
          open
            ? 'border-[#1685F8] ring-1 ring-[#1685F8]/35 bg-[#25272C]'
            : 'border-[#303238] hover:border-[#3F424A] hover:bg-[#25272C]'
        } ${className}`}
      >
        <span className={`truncate ${selectedOption ? 'text-[#E8E9EC]' : 'text-[#92959D]'}`}>
          {displayLabel}
        </span>
        <ChevronDown
          className={`w-3.5 h-3.5 text-[#92959D] shrink-0 transition-transform duration-150 ${
            open ? 'rotate-180 text-[#1685F8]' : ''
          }`}
        />
      </button>

      {portalMenu}
    </div>
  );
};

