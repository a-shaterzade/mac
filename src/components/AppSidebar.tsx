import React from 'react';
import {
  Braces,
  Calculator,
  Cog,
  Flame,
  FlaskConical,
  History as HistoryIcon,
  PanelLeftClose,
  PanelLeftOpen,
  Ruler,
  Settings,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import { DISCIPLINES } from '../engineering_tools/registry';
import { DisciplineId } from '../engineering_tools/shared/types';
import { CommandIcon } from './CommandIcon';
import { WorkspaceView } from './WorkspaceSwitcher';
import { ScrewdriverIcon } from './ScrewdriverIcon';

interface AppSidebarProps {
  workspaceView: WorkspaceView;
  activeDisciplineId: DisciplineId | null;
  collapsed: boolean;
  mobileOpen: boolean;
  historyCount: number;
  onToggleCollapse: () => void;
  onCloseMobile: () => void;
  onSelectWorkspace: (view: WorkspaceView) => void;
  onSelectDiscipline: (disciplineId: DisciplineId) => void;
  onOpenDataLoad: () => void;
  onOpenUnits: () => void;
  onOpenHistory: () => void;
  onOpenSettings: () => void;
  onOpenCommands: () => void;
}

const DOMAIN_ICONS: Record<DisciplineId, React.ReactNode> = {
  mechanics: <Cog className="w-3.5 h-3.5 text-[#1685F8]" />,
  electrical: <Zap className="w-3.5 h-3.5 text-[#F59E0B]" />,
  thermodynamics: <Flame className="w-3.5 h-3.5 text-[#EF4444]" />,
  machine_design: <ScrewdriverIcon className="w-3.5 h-3.5 text-[#A855F7]" />,
  chemical: <FlaskConical className="w-3.5 h-3.5 text-[#22C55E]" />,
};

export const AppSidebar: React.FC<AppSidebarProps> = ({
  workspaceView,
  activeDisciplineId,
  collapsed,
  mobileOpen,
  historyCount,
  onToggleCollapse,
  onCloseMobile,
  onSelectWorkspace,
  onSelectDiscipline,
  onOpenDataLoad,
  onOpenUnits,
  onOpenHistory,
  onOpenSettings,
  onOpenCommands,
}) => {
  const [logoFailed, setLogoFailed] = React.useState(false);

  const renderNavContent = (isCompact: boolean, isMobileDrawer: boolean) => {
    const closeIfMobile = () => {
      if (isMobileDrawer) onCloseMobile();
    };

    const navItemBase = (active: boolean) =>
      `w-full flex items-center ${
        isCompact ? 'justify-center px-0' : 'px-2.5 gap-2.5'
      } h-9 rounded-[8px] text-[12.5px] font-medium transition-colors border relative ${
        active
          ? 'bg-[#1685F8]/14 border-[#1685F8]/35 text-[#E8E9EC]'
          : 'bg-transparent border-transparent text-[#92959D] hover:text-[#E8E9EC] hover:bg-[#2C2F36] hover:border-[#303238]'
      }`;

    return (
      <div className="flex flex-col h-full select-none">
        {/* Brand Header */}
        <div
          className={`h-[60px] shrink-0 border-b border-[#303238] flex items-center ${
            isCompact ? 'justify-center px-2' : 'justify-between px-3.5'
          }`}
        >
          <button
            type="button"
            onClick={() => {
              onSelectWorkspace('calculator');
              closeIfMobile();
            }}
            data-tooltip={isCompact ? 'Mac Tensor' : undefined}
            className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer"
          >
            <div className="w-8 h-8 flex items-center justify-center shrink-0">
              {!logoFailed ? (
                <img
                  src="/static/logo.svg"
                  alt="Mac Tensor"
                  className="w-7 h-7 object-contain"
                  onError={(e) => {
                    const img = e.currentTarget;
                    if (!img.dataset.triedStatics) {
                      img.dataset.triedStatics = '1';
                      img.src = '/statics/logo.svg';
                    } else {
                      setLogoFailed(true);
                    }
                  }}
                />
              ) : (
                <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" aria-hidden="true">
                  <path
                    d="M12 2.5L20 7V17L12 21.5L4 17V7L12 2.5Z"
                    stroke="#1685F8"
                    strokeWidth="1.6"
                    strokeLinejoin="round"
                  />
                  <path
                    d="M12 2.5V12M12 12L20 7M12 12L4 7M12 12V21.5"
                    stroke="#B4B7C0"
                    strokeWidth="1.2"
                    strokeOpacity="0.65"
                  />
                  <circle cx="12" cy="12" r="2.1" fill="#E8E9EC" />
                </svg>
              )}
            </div>
            {!isCompact && (
              <div className="flex flex-col leading-tight min-w-0">
                <span className="text-[14px] font-bold tracking-tight text-[#E8E9EC] whitespace-nowrap truncate">
                  Mac Tensor
                </span>
                <span className="text-[10px] font-medium tracking-wider uppercase text-[#666971] whitespace-nowrap">
                  Computational Engine
                </span>
              </div>
            )}
          </button>

          {isMobileDrawer && (
            <button
              type="button"
              onClick={onCloseMobile}
              aria-label="Close navigation menu"
              className="w-7 h-7 rounded-[6px] cad-btn-secondary inline-flex items-center justify-center text-[#92959D] hover:text-[#E8E9EC]"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Navigation Sections */}
        <div className="flex-1 overflow-y-auto px-2.5 py-3 flex flex-col gap-4">
          {/* Primary Workspaces */}
          <div className="flex flex-col gap-1">
            {!isCompact && (
              <span className="px-2.5 pb-1 text-[10px] font-semibold tracking-[0.09em] uppercase text-[#666971]">
                Workspaces
              </span>
            )}
            <button
              type="button"
              data-testid={isMobileDrawer ? 'sidebar-mobile-calc' : 'sidebar-nav-calc'}
              data-tooltip={isCompact ? 'Calculator' : undefined}
              onClick={() => {
                onSelectWorkspace('calculator');
                closeIfMobile();
              }}
              className={navItemBase(workspaceView === 'calculator')}
            >
              {workspaceView === 'calculator' && (
                <span
                  aria-hidden="true"
                  className="absolute left-0 top-2 bottom-2 w-[2.5px] rounded-r bg-[#1685F8]"
                />
              )}
              <Calculator
                className={`w-4 h-4 shrink-0 ${
                  workspaceView === 'calculator' ? 'text-[#1685F8]' : 'text-[#92959D]'
                }`}
              />
              {!isCompact && <span className="truncate">Calculator</span>}
            </button>

            <button
              type="button"
              data-testid={isMobileDrawer ? 'sidebar-mobile-studio' : 'sidebar-nav-studio'}
              data-tooltip={isCompact ? 'Engineering Studio' : undefined}
              onClick={() => {
                onSelectWorkspace('engineering');
                closeIfMobile();
              }}
              className={navItemBase(workspaceView === 'engineering')}
            >
              {workspaceView === 'engineering' && (
                <span
                  aria-hidden="true"
                  className="absolute left-0 top-2 bottom-2 w-[2.5px] rounded-r bg-[#1685F8]"
                />
              )}
              <Wrench
                className={`w-4 h-4 shrink-0 ${
                  workspaceView === 'engineering' ? 'text-[#1685F8]' : 'text-[#92959D]'
                }`}
              />
              {!isCompact && <span className="truncate">Engineering Studio</span>}
            </button>
          </div>

          {/* 5 Real Engineering Studio Domains */}
          {!isCompact && (
            <div className="flex flex-col gap-0.5">
              <span className="px-2.5 pb-1 text-[10px] font-semibold tracking-[0.09em] uppercase text-[#666971]">
                ENGINEERING
              </span>
              {DISCIPLINES.map((disc) => {
                const isDomainActive =
                  workspaceView === 'engineering' && activeDisciplineId === disc.id;
                return (
                  <button
                    key={disc.id}
                    type="button"
                    data-testid={
                      isMobileDrawer
                        ? `sidebar-mobile-domain-${disc.id}`
                        : `sidebar-domain-${disc.id}`
                    }
                    onClick={() => {
                      onSelectDiscipline(disc.id);
                      closeIfMobile();
                    }}
                    className={`w-full flex items-center gap-2.5 px-2.5 h-8 rounded-[7px] text-[12px] transition-colors border ${
                      isDomainActive
                        ? 'bg-[#25272C] border-[#3F424A] text-[#E8E9EC] font-medium'
                        : 'bg-transparent border-transparent text-[#92959D] hover:text-[#E8E9EC] hover:bg-[#2C2F36]'
                    }`}
                  >
                    <span className="shrink-0">{DOMAIN_ICONS[disc.id]}</span>
                    <span className="truncate">{disc.title}</span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Utilities (Real existing modals only) */}
          <div className="flex flex-col gap-1 mt-auto pt-3 border-t border-[#303238]">
            {!isCompact && (
              <span className="px-2.5 pb-1 text-[10px] font-semibold tracking-[0.09em] uppercase text-[#666971]">
                Utilities
              </span>
            )}
            <button
              type="button"
              data-testid={isMobileDrawer ? 'sidebar-mobile-commands' : 'sidebar-nav-commands'}
              data-tooltip={isCompact ? 'Commands Library' : undefined}
              onClick={() => {
                onOpenCommands();
                closeIfMobile();
              }}
              className={navItemBase(false)}
            >
              <CommandIcon className="w-4 h-4 shrink-0" />
              {!isCompact && <span className="truncate">Commands</span>}
            </button>

            <button
              type="button"
              data-tooltip={isCompact ? 'DataLoad' : undefined}
              onClick={() => {
                onOpenDataLoad();
                closeIfMobile();
              }}
              className={navItemBase(false)}
            >
              <Braces className="w-4 h-4 shrink-0 text-[#92959D]" />
              {!isCompact && <span className="truncate">DataLoad</span>}
            </button>

            <button
              type="button"
              data-tooltip={isCompact ? 'Physical Units' : undefined}
              onClick={() => {
                onOpenUnits();
                closeIfMobile();
              }}
              className={navItemBase(false)}
            >
              <Ruler className="w-4 h-4 shrink-0 text-[#B4B7C0]" />
              {!isCompact && <span className="truncate">Physical Units</span>}
            </button>

            <button
              type="button"
              data-tooltip={isCompact ? `History (${historyCount})` : undefined}
              onClick={() => {
                onOpenHistory();
                closeIfMobile();
              }}
              className={navItemBase(false)}
            >
              <HistoryIcon className="w-4 h-4 shrink-0 text-[#92959D]" />
              {!isCompact && (
                <>
                  <span className="truncate flex-1 text-left">History</span>
                  {historyCount > 0 && (
                    <span className="font-math-mono text-[10.5px] text-[#666971]">
                      {historyCount}
                    </span>
                  )}
                </>
              )}
            </button>

            <button
              type="button"
              data-tooltip={isCompact ? 'Engine Settings' : undefined}
              onClick={() => {
                onOpenSettings();
                closeIfMobile();
              }}
              className={navItemBase(false)}
            >
              <Settings className="w-4 h-4 shrink-0 text-[#92959D]" />
              {!isCompact && <span className="truncate">Settings</span>}
            </button>
          </div>
        </div>

        {/* Desktop Collapse Toggle */}
        {!isMobileDrawer && (
          <div className="p-2.5 border-t border-[#303238] shrink-0">
            <button
              type="button"
              data-testid="sidebar-collapse-btn"
              aria-label={isCompact ? 'Expand sidebar' : 'Collapse sidebar'}
              data-tooltip={isCompact ? 'Expand sidebar' : 'Collapse sidebar'}
              onClick={onToggleCollapse}
              className={`w-full h-8 rounded-[7px] cad-btn-secondary inline-flex items-center ${
                isCompact ? 'justify-center px-0' : 'justify-between px-2.5'
              } text-[11.5px] text-[#92959D] hover:text-[#E8E9EC]`}
            >
              {!isCompact && <span>Collapse</span>}
              {isCompact ? (
                <PanelLeftOpen className="w-4 h-4" />
              ) : (
                <PanelLeftClose className="w-4 h-4" />
              )}
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <>
      {/* Desktop Sticky Sidebar */}
      <aside
        data-testid="app-sidebar"
        data-collapsed={collapsed ? 'true' : 'false'}
        className={`hidden lg:flex flex-col shrink-0 sticky top-0 h-screen cad-glass-chrome border-r border-[#303238] z-30 transition-[width] duration-200 ease-out ${
          collapsed ? 'w-[64px]' : 'w-[232px]'
        }`}
      >
        {renderNavContent(collapsed, false)}
      </aside>

      {/* Mobile / Tablet Slide-Over Drawer */}
      {mobileOpen && (
        <div
          className="lg:hidden fixed inset-0 z-50 flex"
          role="dialog"
          aria-modal="true"
          aria-label="Navigation menu"
          data-testid="mobile-sidebar-drawer"
        >
          <div
            className="fixed inset-0 cad-modal-overlay"
            onClick={onCloseMobile}
          />
          <aside className="relative z-10 w-[264px] max-w-[82vw] h-full cad-modal-surface rounded-none rounded-r-[16px] border-l-0 flex flex-col">
            {renderNavContent(false, true)}
          </aside>
        </div>
      )}
    </>
  );
};
