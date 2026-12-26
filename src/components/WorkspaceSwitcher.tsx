import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Calculator, Wrench } from 'lucide-react';

export type WorkspaceView = 'calculator' | 'engineering';

interface IndicatorRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface WorkspaceSwitcherProps {
  activeView: WorkspaceView;
  onChange: (view: WorkspaceView) => void;
  variant?: 'desktop' | 'mobile';
}

export const WorkspaceSwitcher: React.FC<WorkspaceSwitcherProps> = ({
  activeView,
  onChange,
  variant = 'desktop',
}) => {
  const containerRef = useRef<HTMLElement | null>(null);
  const calcBtnRef = useRef<HTMLButtonElement | null>(null);
  const engBtnRef = useRef<HTMLButtonElement | null>(null);
  const prevViewRef = useRef<WorkspaceView>(activeView);

  const [rect, setRect] = useState<IndicatorRect | null>(null);
  const [enableTransition, setEnableTransition] = useState<boolean>(false);
  const [glowPulse, setGlowPulse] = useState<number>(0);
  const [studioGradientActive, setStudioGradientActive] = useState<boolean>(false);
  const gradientTimerRef = useRef<number | null>(null);

  const measureActive = useCallback(() => {
    const activeBtn = activeView === 'calculator' ? calcBtnRef.current : engBtnRef.current;
    if (!activeBtn) return false;
    const width = activeBtn.offsetWidth;
    const height = activeBtn.offsetHeight;
    if (width === 0 || height === 0) return false;

    const next: IndicatorRect = {
      left: activeBtn.offsetLeft,
      top: activeBtn.offsetTop,
      width,
      height,
    };

    setRect((prev) => {
      if (
        prev &&
        prev.left === next.left &&
        prev.top === next.top &&
        prev.width === next.width &&
        prev.height === next.height
      ) {
        return prev;
      }
      return next;
    });
    return true;
  }, [activeView]);

  useLayoutEffect(() => {
    const measured = measureActive();
    if (measured && !enableTransition) {
      const raf = requestAnimationFrame(() => setEnableTransition(true));
      return () => cancelAnimationFrame(raf);
    }
  }, [measureActive, enableTransition]);

  useEffect(() => {
    if (prevViewRef.current !== activeView) {
      prevViewRef.current = activeView;
      setGlowPulse((n) => n + 1);

      if (gradientTimerRef.current !== null) {
        window.clearTimeout(gradientTimerRef.current);
        gradientTimerRef.current = null;
      }

      if (activeView === 'engineering') {
        setStudioGradientActive(true);
        gradientTimerRef.current = window.setTimeout(() => {
          setStudioGradientActive(false);
          gradientTimerRef.current = null;
        }, 3000);
      } else {
        setStudioGradientActive(false);
      }
    }
  }, [activeView]);

  useEffect(() => {
    return () => {
      if (gradientTimerRef.current !== null) {
        window.clearTimeout(gradientTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const ro = new ResizeObserver(() => {
      const measured = measureActive();
      if (measured && !enableTransition) {
        requestAnimationFrame(() => setEnableTransition(true));
      }
    });
    ro.observe(container);
    if (calcBtnRef.current) ro.observe(calcBtnRef.current);
    if (engBtnRef.current) ro.observe(engBtnRef.current);

    let cancelled = false;
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      document.fonts.ready.then(() => {
        if (!cancelled) measureActive();
      });
    }

    return () => {
      cancelled = true;
      ro.disconnect();
    };
  }, [measureActive, enableTransition]);

  const isMobile = variant === 'mobile';

  const calcTestId = isMobile ? 'mobile-nav-calculator-btn' : 'nav-calculator-btn';
  const engTestId = isMobile ? 'mobile-nav-engineering-btn' : 'nav-engineering-btn';
  const btnBase = isMobile
    ? 'relative z-10 flex-1 py-1.5 rounded text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors duration-300 ease-out cursor-pointer'
    : 'relative z-10 px-3 py-1 rounded text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors duration-300 ease-out cursor-pointer';

  const activeFallbackBg = !rect ? 'bg-[#1685F8]' : '';

  return (
    <nav
      ref={containerRef}
      aria-label={isMobile ? 'Mobile Workspace Switcher' : 'Workspace Switcher'}
      data-testid={isMobile ? 'mobile-workspace-switcher' : 'desktop-workspace-switcher'}
      className={`relative inline-flex items-center rounded-[8px] bg-[#1B1C20] border border-[#303238] p-[3px] shadow-[inset_0_1px_2px_rgba(0,0,0,0.4)] ${
        isMobile ? 'w-full' : 'shrink-0'
      }`}
    >
      {rect && (
        <span
          aria-hidden="true"
          data-testid={isMobile ? 'mobile-switcher-indicator' : 'desktop-switcher-indicator'}
          data-active-view={activeView}
          data-glow-pulse={glowPulse}
          data-studio-gradient={studioGradientActive ? 'true' : 'false'}
          className={`pointer-events-none absolute left-0 top-0 z-0 ${
            enableTransition ? 'workspace-switcher-indicator' : ''
          }`}
          style={{
            width: `${rect.width}px`,
            height: `${rect.height}px`,
            transform: `translate3d(${rect.left}px, ${rect.top}px, 0)`,
          }}
        >
          <span
            key={`aura-${glowPulse}`}
            data-testid={isMobile ? 'mobile-switcher-aura' : 'desktop-switcher-aura'}
            className={`absolute -inset-[4px] rounded-[7px] workspace-switcher-aura ${
              glowPulse > 0 ? 'workspace-switcher-aura-bloom' : ''
            }`}
          />
          <span
            data-testid={isMobile ? 'mobile-switcher-aura-studio' : 'desktop-switcher-aura-studio'}
            className={`absolute -inset-[5px] rounded-[8px] workspace-switcher-aura-studio ${
              studioGradientActive ? 'workspace-switcher-aura-studio-active' : ''
            }`}
          />
          <span
            key={`pill-${glowPulse}`}
            className={`absolute inset-0 rounded workspace-switcher-pill ${
              glowPulse > 0 ? 'workspace-switcher-pill-bloom' : ''
            }`}
          />
          <span
            data-testid={isMobile ? 'mobile-switcher-pill-studio' : 'desktop-switcher-pill-studio'}
            className={`absolute inset-0 rounded workspace-switcher-pill-studio ${
              studioGradientActive ? 'workspace-switcher-pill-studio-active' : ''
            }`}
          />
        </span>
      )}

      <button
        ref={calcBtnRef}
        type="button"
        data-testid={calcTestId}
        aria-pressed={activeView === 'calculator'}
        onClick={() => onChange('calculator')}
        className={`${btnBase} ${
          activeView === 'calculator'
            ? `text-[#FFFFFF] ${activeFallbackBg}`
            : 'text-[#92959D] hover:text-[#E8E9EC]'
        }`}
      >
        <Calculator className="w-3.5 h-3.5 transition-colors duration-300 ease-out" />
        <span>Calculator</span>
      </button>

      <button
        ref={engBtnRef}
        type="button"
        data-testid={engTestId}
        aria-pressed={activeView === 'engineering'}
        onClick={() => onChange('engineering')}
        className={`${btnBase} ${
          activeView === 'engineering'
            ? `text-[#FFFFFF] ${studioGradientActive ? 'workspace-switcher-label-shadow' : ''} ${activeFallbackBg}`
            : 'text-[#92959D] hover:text-[#E8E9EC]'
        }`}
      >
        <Wrench className="w-3.5 h-3.5 transition-colors duration-300 ease-out" />
        <span>Engineering Studio</span>
      </button>
    </nav>
  );
};
