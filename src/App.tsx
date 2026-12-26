import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Braces, Calculator, Check, ChevronDown, History as HistoryIcon, LineChart, Loader2, Menu, Settings, Trash2, Wrench, X } from 'lucide-react';
import { ContextMenuState, CustomContextMenu, CustomTooltipLayer } from './components/AppOverlays';
import { AppSidebar } from './components/AppSidebar';
import { CustomSelect } from './components/CustomSelect';
import { DataLoadModal } from './components/DataLoadModal';
import { GraphModal } from './components/GraphModal';
import { HistoryModal } from './components/HistoryModal';
import { MathEditor } from './components/MathEditor';
import { MathKeyboard } from './components/MathKeyboard';
import { ResultPanel } from './components/ResultPanel';
import { SettingsModal } from './components/SettingsModal';
import { SmartSearchField } from './components/SmartSearchField';
import { UnitsModal } from './components/UnitsModal';
import { CommandsModal } from './components/CommandsModal';
import { CommandDefinition } from './services/commandRegistry';
import { appNotifications } from './services/notificationQueue';
import { SearchAction } from './services/searchRegistry';
import { EngineeringHub } from './engineering_tools/components/EngineeringHub';
import { ToolWorkspace } from './engineering_tools/components/ToolWorkspace';
import { getToolMeta } from './engineering_tools/registry';
import { AnyToolFormState } from './engineering_tools/shared/toolFormDefaults';
import {
  DisciplineId,
  EngineeringCalculationResult,
  EngineeringToolId,
  SharedEngineeringVariable,
} from './engineering_tools/shared/types';
import { fmtEng } from './engineering_tools/shared/unitBridge';
import {
  backspaceInDoc,
  createInitialEditorDoc,
  CursorPos,
  EditorDocument,
  insertCommandTemplateInDoc,
  insertSmartTextInDoc,
  insertTemplateInDoc,
  insertTextInDoc,
  insertUnitInDoc,
  moveCursorInDoc,
  parseExpressionToEditorDoc,
  serializeStructuredDoc,
  slotToSolverExpression,
  stepOutInDoc,
} from './editor/tree';
import { toMathDisplay } from './math_engine/normalizer';
import { buildGraphForExpression, detectProblemInfo, solveProblem } from './math_engine/solver';
import { isAdvancedCalculusExpression } from './math_engine/advancedCalculus';
import { isAdvancedMatrixOp, isLinSolveExpression } from './math_engine/advancedLinearAlgebra';
import { isAdvancedStatsExpression } from './math_engine/advancedStats';
import {
  FunctionOpParams,
  ParsedFunctionDefinition,
  executeFunctionOperation,
  isFunctionCallInput,
  isFunctionContextInput,
  parseFunctionContextInput,
  parseFunctionDefinition,
  solveFunctionContext,
} from './math_engine/functionDef';
import {
  AppSettings,
  DEFAULT_SETTINGS,
  GraphPayload,
  HistoryRecord,
  MathResult,
  OperationOption,
} from './math_engine/types';

const EXAMPLE_PROBLEMS = [
  // Core Algebra & Equations
  { label: 'Quadratic: x² − 5x + 6 = 0', value: 'x^2 - 5x + 6 = 0' },
  { label: 'Function Eval: f(x)=sin(x²)+|x|, x=7', value: 'f(x)=sin(x^2)+abs(x), x=7' },
  { label: 'System: 2x + y = 5 ; x − y = 1', value: '2x + y = 5 ; x - y = 1' },
  { label: 'Inequality: x² − 4 ≤ 0', value: 'x^2 - 4 <= 0' },
  { label: 'Sequence: 2, 5, 8, 11', value: '2, 5, 8, 11' },

  // Function Analysis (best explored in Graph Popup)
  { label: 'Rational & Asymptotes: (x² − 1)/(x − 2)', value: '(x^2 - 1)/(x - 2)' },
  { label: 'Cubic (Extrema & Inflection): x³ − 3x', value: 'x^3 - 3x' },
  { label: 'Hole (Removable Disc.): (x² − 4)/(x − 2)', value: '(x^2 - 4)/(x - 2)' },
  { label: 'Radical Domain: sqrt(x − 1)', value: 'sqrt(x - 1)' },
  { label: 'Log Domain: ln(x + 2)', value: 'ln(x + 2)' },
  { label: 'Periodic Trig: sin(x)', value: 'sin(x)' },
  { label: 'Absolute Corner (Non-Diff): |x − 1|', value: 'abs(x - 1)' },
  { label: 'Analyze Cmd: analyze((x² − 1)/(x − 2))', value: 'analyze((x^2 - 1)/(x - 2))' },
  { label: 'Domain & Range: domain(sqrt(4 − x²))', value: 'domain(sqrt(4 - x^2))' },
  { label: 'Asymptotes: asymptotes((2x² + 1)/(x − 1))', value: 'asymptotes((2*x^2 + 1)/(x - 1))' },
  { label: 'Intersection: intersect(x², 2x + 3)', value: 'intersect(x^2, 2*x + 3)' },
  { label: 'Tangent Line: tangent(x², 3)', value: 'tangent(x^2, 3)' },
  { label: 'Normal Line: normal(x², 3)', value: 'normal(x^2, 3)' },

  // Geometry, Surfaces, Curves & Vectors
  { label: '3D Surface: x² − y²', value: 'x^2 - y^2' },
  { label: 'Parametric: (cos t, sin t)', value: 'parametric(cos(t), sin(t), 0, 2*pi)' },
  { label: 'Polar: r = 1 + cos(θ)', value: 'polar(1 + cos(theta), 0, 2*pi)' },
  { label: 'Vectors: ⟨3, 4⟩ · ⟨1, −2⟩', value: 'vec(3, 4) * vec(1, -2)' },

  // Calculus, ODEs & Numerical Methods
  { label: 'Definite Integral: ∫₀¹ x² dx', value: 'Integral(x^2, (x, 0, 1))' },
  { label: 'nth Derivative: nthderiv(sin(x), x, 4)', value: 'nthderiv(sin(x), x, 4)' },
  { label: 'ODE IVP (RK4): ode(-2y + t, 0, 1, 2)', value: 'ode(-2*y + t, 0, 1, 2, 0.05)' },
  { label: 'ODE BVP (Shooting): bvp(-y, 0, 0, π/2, 1)', value: 'bvp(-y, 0, 0, pi/2, 1)' },
  { label: 'Root Bisection: x³ − x − 2 on [1, 2]', value: 'bisection(x^3 - x - 2, 1, 2)' },
  { label: 'Root Newton: x³ − 2x − 5, x₀=2', value: 'newton(x^3 - 2*x - 5, 2)' },
  { label: 'Root Secant: cos(x) − x, [0, 1]', value: 'secant(cos(x) - x, 0, 1)' },
  { label: 'Double Integral: ∬(x² + y²) dA', value: 'dblint(x^2 + y^2, 0, 1, 0, 1)' },
  { label: 'Triple Integral: ∭(xyz) dV', value: 'tplint(x*y*z, 0, 1, 0, 1, 0, 1)' },
  { label: 'Line Integral (Work): ∫ F·dr', value: 'lineint([-y, x], [cos(t), sin(t)], 0, pi)' },
  { label: 'Surface Integral: Sphere Area', value: 'surfint(1, [sin(u)*cos(v), sin(u)*sin(v), cos(u)], 0, pi, 0, 2*pi)' },
  { label: 'Arc Length: x² on [0, 1]', value: 'arclength(x^2, 0, 1)' },
  { label: 'Rev. Volume (X): √x on [0, 4]', value: 'revvolume(sqrt(x), 0, 4, x)' },
  { label: 'Rev. Volume (Y): √x on [0, 4]', value: 'revvolume(sqrt(x), 0, 4, y)' },
  { label: 'Rev. Surface (X): √x on [0, 4]', value: 'revsurface(sqrt(x), 0, 4)' },
  { label: 'Optimize 1D: min (x − 2)² + 1', value: 'minimize((x - 2)^2 + 1, -5, 5)' },
  { label: 'Optimize 2D Constrained: x²+y², x+y=2', value: 'minimize(x^2 + y^2, 0, 0, x + y = 2)' },

  // Vector Calculus
  { label: 'Gradient: ∇(x²y + yz³)', value: 'grad(x^2*y + y*z^3, [x, y, z])' },
  { label: 'Jacobian: J([x²y, 5x + sin(y)])', value: 'jacobian([x^2*y, 5*x + sin(y)], [x, y])' },
  { label: 'Hessian: H(x³ − 2xy + y²)', value: 'hessian(x^3 - 2*x*y + y^2, [x, y])' },
  { label: 'Divergence: ∇·[x², y², z²]', value: 'divergence([x^2, y^2, z^2], [x, y, z])' },
  { label: 'Curl: ∇×[yz, xz, xy]', value: 'curl([y*z, x*z, x*y], [x, y, z])' },

  // Linear Algebra & Matrices
  { label: 'Matrix 2×2 (SPD): [[4, 1], [1, 3]]', value: 'Matrix([[4, 1], [1, 3]])' },
  { label: 'Matrix 2×2: [[2, 1], [1, 3]]', value: 'Matrix([[2, 1], [1, 3]])' },
  { label: 'Linear System Ax=b: linsolve()', value: 'linsolve([[2, 1], [1, 3]], [5, 7])' },

  // Statistics & Probability (PDF/PMF vs CDF clearly separated)
  { label: 'Normal PDF (density): N(0,1) at 0', value: 'normalpdf(0, 0, 1)' },
  { label: 'Normal CDF (prob.): P(Z ≤ 1.96)', value: 'normalcdf(1.96, 0, 1)' },
  { label: 'Normal Inv (quantile): p = 0.975', value: 'normalinv(0.975, 0, 1)' },
  { label: 'Poisson PMF: P(X = 3), λ = 2', value: 'poissonpmf(3, 2)' },
  { label: 'Poisson CDF: P(X ≤ 3), λ = 2', value: 'poissoncdf(3, 2)' },
  { label: 'Exponential PDF: f(1), λ = 0.5', value: 'exppdf(1, 0.5)' },
  { label: 'Exponential CDF: P(X ≤ 1), λ = 0.5', value: 'expcdf(1, 0.5)' },
  { label: 'Uniform PDF: f(3), U(1, 5)', value: 'uniformpdf(3, 1, 5)' },
  { label: 'Uniform CDF: P(X ≤ 3), U(1, 5)', value: 'uniformcdf(3, 1, 5)' },
  { label: 'Binomial PMF: k = 3, B(10, 0.4)', value: 'binompmf(3, 10, 0.4)' },
  { label: 'Binomial CDF: P(X ≤ 3), B(10, 0.4)', value: 'binomcdf(3, 10, 0.4)' },
  { label: 'One-Sample t-Test: μ₀ = 12', value: 'ttest([12, 14, 15, 13, 16], 12)' },
  { label: 'Two-Sample Welch t-Test', value: 'ttest([12, 14, 15, 13], [18, 20, 19, 21])' },
  { label: 'Chi-Square GoF Test', value: 'chisqtest([18, 22, 20, 15, 25], [20, 20, 20, 20, 20])' },
  { label: 'Confidence Interval (95%): ci()', value: 'ci([10, 12, 13, 15, 14, 16], 0.95)' },
  { label: 'One-Way ANOVA (3 groups)', value: 'anova([5, 6, 7], [8, 9, 10], [12, 14, 13])' },
  { label: 'Polynomial Regression (deg 2)', value: 'polyreg([1, 2, 3, 4, 5], [2, 5, 10, 17, 26], 2)' },
  { label: 'Multivariate Regression', value: 'mvreg([[1, 2], [2, 1], [3, 4], [4, 3]], [5, 5, 11, 11])' },
  { label: 'Residuals Analysis', value: 'residuals([1, 2, 3, 4], [2.1, 3.9, 6.2, 7.8], 1)' },
  { label: 'Covariance Matrix: covmat()', value: 'covmat([[1, 2], [2, 4], [3, 5], [4, 8]])' },
  { label: 'Correlation Matrix: corrmat()', value: 'corrmat([[1, 2], [2, 4], [3, 5], [4, 8]])' },
];

function getVisualizationButtonLabel(result: MathResult | null, problemType: string): string {
  if (result?.graph?.title) return result.graph.title;
  switch (problemType) {
    case 'matrix':
      return 'Matrix Visualization';
    case 'vector':
      return 'Vector Visualization';
    case 'multivariable':
      return '3D Surface';
    case 'sequence':
      return 'Sequence Plot';
    case 'statistics':
      return 'Statistical Chart';
    case 'inequality':
      return 'Inequality Graph';
    case 'system':
      return 'System Graph';
    default:
      return 'Function Graph';
  }
}

export default function App() {
  const [doc, setDoc] = useState<EditorDocument>(() => createInitialEditorDoc(''));
  const [undoStack, setUndoStack] = useState<EditorDocument[]>([]);
  const [redoStack, setRedoStack] = useState<EditorDocument[]>([]);

  const [selectedOp, setSelectedOp] = useState<string>('auto');
  const [isComputing, setIsComputing] = useState<boolean>(false);
  const [result, setResult] = useState<MathResult | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [definedFunctions, setDefinedFunctions] = useState<Record<string, ParsedFunctionDefinition>>({});
  const [activeFunctionDef, setActiveFunctionDef] = useState<ParsedFunctionDefinition | null>(null);

  const [settings, setSettings] = useState<AppSettings>(() => {
    try {
      const cached = localStorage.getItem('mactensor_settings');
      if (cached) {
        return { ...DEFAULT_SETTINGS, ...JSON.parse(cached) };
      }
    } catch {}
    return DEFAULT_SETTINGS;
  });
  const [historyItems, setHistoryItems] = useState<HistoryRecord[]>(() => {
    try {
      return JSON.parse(localStorage.getItem('mactensor_history') || '[]');
    } catch {
      return [];
    }
  });
  const [graphModalOpen, setGraphModalOpen] = useState(false);
  const [activeGraph, setActiveGraph] = useState<GraphPayload | null>(null);
  const [xMin, setXMin] = useState(-10);
  const [xMax, setXMax] = useState(10);

  const [dataLoadOpen, setDataLoadOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [unitsOpen, setUnitsOpen] = useState(false);
  const [commandsOpen, setCommandsOpen] = useState(false);
  const [unitMode, setUnitMode] = useState<'auto' | 'custom'>('auto');
  const [customUnit, setCustomUnit] = useState<string>('');
  const [copiedAnswer, setCopiedAnswer] = useState(false);
  const [copiedDecimal, setCopiedDecimal] = useState(false);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [workspaceView, setWorkspaceView] = useState<'calculator' | 'engineering'>('calculator');
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('mactensor_sidebar_collapsed') === '1';
    } catch {
      return false;
    }
  });
  const [mobileNavOpen, setMobileNavOpen] = useState<boolean>(false);
  const [engDisciplineId, setEngDisciplineId] = useState<DisciplineId | null>(null);
  const [engSubcategoryId, setEngSubcategoryId] = useState<string | null>(null);
  const [activeEngineeringTool, setActiveEngineeringTool] = useState<EngineeringToolId | null>(null);
  const [restoredEngSession, setRestoredEngSession] = useState<{
    modeId: string;
    formState: AnyToolFormState;
    symbolicDrafts?: Record<string, string>;
    result: EngineeringCalculationResult;
    nonce: number;
  } | null>(null);
  const [sharedEngVars, setSharedEngVars] = useState<SharedEngineeringVariable[]>(() => {
    try {
      return JSON.parse(localStorage.getItem('mactensor_eng_vars') || '[]');
    } catch {
      return [];
    }
  });
  const [studioTrayOpen, setStudioTrayOpen] = useState<boolean>(false);
  const [calcSelectedVarIds, setCalcSelectedVarIds] = useState<string[]>([]);
  const studioTrayRef = useRef<HTMLDivElement | null>(null);
  const [splashHidden, setSplashHidden] = useState<boolean>(() => {
    try {
      return new URLSearchParams(window.location.search).get('autostart') === '1';
    } catch {
      return false;
    }
  });
  const [isMdUp, setIsMdUp] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return true;
    return window.matchMedia('(min-width: 768px)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(min-width: 768px)');
    const handler = (e: MediaQueryListEvent) => setIsMdUp(e.matches);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);

  const showToast = useCallback((msg: string) => {
    appNotifications.success(msg);
  }, []);

  const solverExpr = useMemo(() => slotToSolverExpression(doc.rootSlot).trim(), [doc]);

  const liveDetection = useMemo(() => {
    if (!solverExpr) {
      return {
        problemType: 'expression',
        problemTypeLabel: 'Ready',
        operations: [
          { id: 'auto', label: 'Auto', description: 'Detect and compute automatically' },
          { id: 'simplify', label: 'Simplify', description: 'Simplify expression' },
          { id: 'factor', label: 'Factor', description: 'Factor expression' },
          { id: 'expand', label: 'Expand', description: 'Expand expression' },
        ] as OperationOption[],
      };
    }
    try {
      return detectProblemInfo(solverExpr);
    } catch {
      return {
        problemType: 'expression',
        problemTypeLabel: 'Expression',
        operations: [{ id: 'auto', label: 'Auto', description: 'Default computation' }],
      };
    }
  }, [solverExpr]);

  const syncHistoryFromBackend = useCallback(async () => {
    try {
      const resp = await fetch('/api/history');
      if (!resp.ok) return;
      const data = await resp.json();
      if (Array.isArray(data.items)) {
        setHistoryItems(data.items);
        try {
          localStorage.setItem('mactensor_history', JSON.stringify(data.items.slice(0, 100)));
        } catch {}
      }
    } catch {
      // keep cached local history
    }
  }, []);

  useEffect(() => {
    syncHistoryFromBackend();
    fetch('/api/settings')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.settings) {
          setSettings((prev) => {
            const merged = { ...DEFAULT_SETTINGS, ...prev, ...d.settings };
            try {
              localStorage.setItem('mactensor_settings', JSON.stringify(merged));
            } catch {}
            return merged;
          });
        }
      })
      .catch(() => {});
  }, [syncHistoryFromBackend]);

  useEffect(() => {
    if (splashHidden) return;
    let timerId: number | undefined;
    const startDismissTimer = () => {
      timerId = window.setTimeout(() => {
        setSplashHidden(true);
      }, 1500);
    };

    if (document.readyState === 'complete') {
      startDismissTimer();
    } else {
      window.addEventListener('load', startDismissTimer, { once: true });
    }

    return () => {
      window.removeEventListener('load', startDismissTimer);
      if (timerId !== undefined) window.clearTimeout(timerId);
    };
  }, [splashHidden]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (studioTrayOpen) setStudioTrayOpen(false);
      else if (commandsOpen) setCommandsOpen(false);
      else if (unitsOpen) setUnitsOpen(false);
      else if (settingsOpen) setSettingsOpen(false);
      else if (dataLoadOpen) setDataLoadOpen(false);
      else if (historyOpen) setHistoryOpen(false);
      else if (graphModalOpen) setGraphModalOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [studioTrayOpen, commandsOpen, unitsOpen, settingsOpen, dataLoadOpen, historyOpen, graphModalOpen]);

  useEffect(() => {
    if (!studioTrayOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (studioTrayRef.current && !studioTrayRef.current.contains(e.target as Node)) {
        setStudioTrayOpen(false);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    return () => window.removeEventListener('mousedown', onPointerDown);
  }, [studioTrayOpen]);

  const switchWorkspace = useCallback((nextView: 'calculator' | 'engineering') => {
    setStudioTrayOpen(false);
    setWorkspaceView(nextView);
  }, []);

  const commitDocChange = useCallback(
    (updater: (prev: EditorDocument) => EditorDocument) => {
      setDoc((prev) => {
        setUndoStack((u) => [...u.slice(-79), prev]);
        setRedoStack([]);
        return updater(prev);
      });
    },
    []
  );

  const handleUndo = useCallback(() => {
    setUndoStack((u) => {
      if (!u.length) return u;
      const prevDoc = u[u.length - 1];
      setDoc((cur) => {
        setRedoStack((r) => [...r, cur]);
        return prevDoc;
      });
      return u.slice(0, -1);
    });
  }, []);

  const handleRedo = useCallback(() => {
    setRedoStack((r) => {
      if (!r.length) return r;
      const nextDoc = r[r.length - 1];
      setDoc((cur) => {
        setUndoStack((u) => [...u, cur]);
        return nextDoc;
      });
      return r.slice(0, -1);
    });
  }, []);

  const handleSetCursor = useCallback((cursor: CursorPos) => {
    setDoc((prev) => ({ ...prev, cursor }));
  }, []);

  const handleInsertText = useCallback(
    (txt: string) => commitDocChange((prev) => insertSmartTextInDoc(prev, txt)),
    [commitDocChange]
  );

  const handleInsertTemplate = useCallback(
    (tpl: string, rows = 2, cols = 2) => commitDocChange((prev) => insertTemplateInDoc(prev, tpl, rows, cols)),
    [commitDocChange]
  );

  const focusMathEditor = useCallback(() => {
    requestAnimationFrame(() => {
      const el = document.querySelector<HTMLElement>('[aria-label="Mathematical expression editor"]');
      el?.focus();
    });
  }, []);

  const handleInsertCommandTemplate = useCallback(
    (template: string, cursorOffsetFromEnd = 1, commandName?: string) => {
      commitDocChange((prev) => {
        if (commandName) {
          return insertCommandTemplateInDoc(prev, commandName, template, cursorOffsetFromEnd);
        }
        let next = insertTextInDoc(prev, template);
        for (let i = 0; i < cursorOffsetFromEnd; i++) {
          next = moveCursorInDoc(next, -1);
        }
        return next;
      });
      focusMathEditor();
    },
    [commitDocChange, focusMathEditor]
  );

  const handleSelectCommandFromPalette = useCallback(
    (cmd: CommandDefinition, removeChars: number) => {
      commitDocChange((prev) => {
        let next = prev;
        for (let i = 0; i < removeChars; i++) {
          next = backspaceInDoc(next);
        }
        return insertCommandTemplateInDoc(
          next,
          cmd.command,
          cmd.insertionTemplate,
          cmd.cursorOffsetFromEnd ?? 1
        );
      });
      focusMathEditor();
    },
    [commitDocChange, focusMathEditor]
  );

  const handleInsertUnit = useCallback(
    (unitId: string, label: string) => {
      commitDocChange((prev) => insertUnitInDoc(prev, unitId, label));
      focusMathEditor();
    },
    [commitDocChange, focusMathEditor]
  );

  const handleBackspace = useCallback(
    () => commitDocChange((prev) => backspaceInDoc(prev)),
    [commitDocChange]
  );

  const handleClear = useCallback(() => {
    commitDocChange(() => createInitialEditorDoc(''));
    setResult(null);
    setErrorMessage(null);
    setSelectedOp('auto');
    setUnitMode('auto');
    setCustomUnit('');
  }, [commitDocChange]);

  const handleMoveCursor = useCallback((delta: number) => {
    setDoc((prev) => moveCursorInDoc(prev, delta));
  }, []);

  const handleStepOut = useCallback(() => {
    setDoc((prev) => stepOutInDoc(prev));
  }, []);

  const runCompute = useCallback(
    async (
      opOverride?: string,
      options?: {
        openGraph?: boolean;
        customRange?: [number, number];
        unitMode?: 'auto' | 'custom';
        targetUnit?: string;
        keepResultOnError?: boolean;
      }
    ) => {
      if (isComputing) return;
      const expr = slotToSolverExpression(doc.rootSlot).trim();
      if (!expr) {
        setErrorMessage('Please enter a mathematical expression before computing.');
        return;
      }

      const opToUse = opOverride || selectedOp || 'auto';
      const activeUnitMode = options?.unitMode ?? (opOverride === undefined ? 'auto' : unitMode);
      const activeTargetUnit =
        options?.targetUnit !== undefined
          ? options.targetUnit
          : activeUnitMode === 'custom'
          ? customUnit
          : '';
      if (opOverride === undefined && options?.unitMode === undefined) {
        setUnitMode('auto');
        setCustomUnit('');
      }
      setSelectedOp(opToUse);
      setIsComputing(true);
      setErrorMessage(null);

      try {
        const range = options?.customRange || [xMin, xMax];
        let data: MathResult | null = null;
        let shouldFallback = false;

        const isFnDef = parseFunctionDefinition(expr) !== null;
        const isFnCtx = isFunctionContextInput(expr);
        const isFnCall = isFunctionCallInput(expr, definedFunctions);

        const preferLocal =
          isFnDef ||
          isFnCtx ||
          isFnCall ||
          isAdvancedCalculusExpression(expr) ||
          isAdvancedStatsExpression(expr) ||
          isLinSolveExpression(expr) ||
          isAdvancedMatrixOp(opToUse);

        if (preferLocal) {
          shouldFallback = true;
        } else try {
          const resp = await fetch('/api/solve', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              expression: expr,
              operation: opToUse,
              include_graph: true,
              save_history: Boolean(settings.autoSaveHistory !== false) && !options?.customRange && !options?.unitMode,
              folder_name: 'General',
              structured_json: serializeStructuredDoc(doc),
              x_min: range[0],
              x_max: range[1],
              unit_mode: activeUnitMode,
              target_unit: activeTargetUnit,
            }),
          });
          const rawData = await resp.json().catch(() => null);
          const fallbackCodes = new Set([
            'UNSUPPORTED_OPERATION',
            'VECTOR_OPERATION_UNSUPPORTED',
            'MATRIX_OPERATION_UNSUPPORTED',
            'LINE_ANALYSIS_UNSUPPORTED',
            'GRAPH_UNSUPPORTED',
            'NOT_FOUND',
          ]);
          if (resp.ok && rawData?.success && rawData.problem_type_label && rawData.final_display !== undefined) {
            data = rawData as MathResult;
            if (!data.graph) {
              try {
                const localGraph = buildGraphForExpression(expr, range[0], range[1], 450, settings);
                if (localGraph) data.graph = localGraph;
              } catch {}
            }
          } else if (
            resp.status === 404 ||
            resp.status === 501 ||
            !rawData ||
            fallbackCodes.has(String(rawData.code || ''))
          ) {
            shouldFallback = true;
          } else {
            throw new Error(rawData?.error || 'Computation failed.');
          }
        } catch (fetchErr) {
          if (fetchErr instanceof TypeError) {
            shouldFallback = true;
          } else {
            throw fetchErr;
          }
        }

        if (shouldFallback || !data) {
          const singleDef = parseFunctionDefinition(expr);
          const ctxInput = parseFunctionContextInput(expr);
          if (singleDef || ctxInput || isFunctionCallInput(expr, definedFunctions)) {
            const out = solveFunctionContext(expr, settings, definedFunctions, {
              includeGraph: true,
              xMin: range[0],
              xMax: range[1],
            });
            data = out.result;
            setDefinedFunctions(out.definedFunctions);
            if (singleDef) {
              setActiveFunctionDef(singleDef);
            } else if (ctxInput && ctxInput.definitions.length > 0) {
              setActiveFunctionDef(ctxInput.definitions[ctxInput.definitions.length - 1]);
            }
          } else {
            data = solveProblem(expr, opToUse, settings, {
              includeGraph: true,
              xMin: range[0],
              xMax: range[1],
              unitMode: activeUnitMode,
              targetUnit: activeTargetUnit,
              definedFunctions,
            });
            if (data.problem_type !== 'function_definition') {
              setActiveFunctionDef(null);
            }
          }
          if (Boolean(settings.autoSaveHistory !== false) && !options?.customRange && !options?.unitMode) {
            try {
              const histResp = await fetch('/api/history', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  workspace: 'Algebra Session 01',
                  subject: 'Algebra',
                  original_expression: data.original_expression,
                  parsed_expression: data.parsed_expression,
                  display_expression: data.display_expression,
                  latex_expression: data.latex_expression,
                  structured_json: serializeStructuredDoc(doc),
                  problem_type: data.problem_type,
                  operation: data.selected_operation,
                  final_answer: data.final_answer,
                  final_display: data.final_display,
                  final_latex: data.final_latex,
                  steps: data.steps,
                  concepts: data.concepts,
                  warnings: data.warnings,
                  graph: data.graph || null,
                  folder_name: 'General',
                }),
              });
              if (histResp.ok) {
                const hd = await histResp.json().catch(() => null);
                if (hd?.item) data.history_record = hd.item;
              }
            } catch {}
          }
        }

        setResult(data);
        if (data.graph) {
          setActiveGraph(data.graph);
          if (options?.openGraph) setGraphModalOpen(true);
        } else if (options?.openGraph) {
          appNotifications.warning('No visual plot is available for this scalar expression.', {
            title: 'Graph Unavailable',
            input: expr,
            operation: opToUse,
          });
        }
        if (data.history_record) {
          await syncHistoryFromBackend();
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to compute expression.';
        if (!options?.keepResultOnError) {
          setResult(null);
        }
        setErrorMessage(msg);
        appNotifications.error(msg, {
          title: 'Computation Error',
          input: expr,
          operation: opToUse,
        });
      } finally {
        setIsComputing(false);
      }
    },
    [isComputing, doc, selectedOp, settings, xMin, xMax, unitMode, customUnit, definedFunctions, showToast, syncHistoryFromBackend]
  );

  const handleExecuteFunctionOp = useCallback(
    (opId: string, params: FunctionOpParams) => {
      if (!activeFunctionDef) return;
      setSelectedOp(opId);
      setErrorMessage(null);
      try {
        const res = executeFunctionOperation(activeFunctionDef, opId, params, settings, {
          includeGraph: true,
          xMin,
          xMax,
        });
        setResult(res);
        if (res.graph) {
          setActiveGraph(res.graph);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to execute function operation.';
        setErrorMessage(msg);
        appNotifications.error(msg, {
          title: 'Function Operation Error',
          input: activeFunctionDef.canonicalRaw,
          operation: opId,
        });
      }
    },
    [activeFunctionDef, settings, xMin, xMax]
  );

  const handleRunMatrixOp = useCallback(
    (op: string) => {
      const expr = slotToSolverExpression(doc.rootSlot).trim();
      const hasMatrix = /^\[\[/.test(expr) || /^Matrix\s*\(/i.test(expr);
      if (hasMatrix) {
        void runCompute(op);
        return;
      }
      handleInsertTemplate('mat2');
      setSelectedOp(op);
      showToast(`Matrix template inserted — fill entries and press COMPUTE for ${op.toUpperCase()}`);
    },
    [doc, handleInsertTemplate, runCompute, showToast]
  );

  const handleOpenVisualization = async () => {
    if (result?.graph) {
      setActiveGraph(result.graph);
      setGraphModalOpen(true);
      return;
    }
    await runCompute(selectedOp, { openGraph: true });
  };

  const handleUpdateGraphRange = async (nextMin: number, nextMax: number) => {
    setXMin(nextMin);
    setXMax(nextMax);
    const expr = slotToSolverExpression(doc.rootSlot).trim();
    if (!expr) return;
    try {
      const resp = await fetch('/api/graph', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ expression: expr, x_min: nextMin, x_max: nextMax }),
      });
      const data = await resp.json().catch(() => null);
      if (resp.ok && data?.graph) {
        setActiveGraph(data.graph);
        return;
      }
    } catch {
      // fall through to local graph builder
    }
    try {
      const localGraph = buildGraphForExpression(expr, nextMin, nextMax, 450, settings);
      if (localGraph) setActiveGraph(localGraph);
    } catch {}
  };

  const handleLoadFromDataLoadOrExample = (val: string | EditorDocument) => {
    commitDocChange(() => {
      if (typeof val === 'string') {
        return parseExpressionToEditorDoc(val);
      }
      return val;
    });
    setSelectedOp('auto');
    setUnitMode('auto');
    setCustomUnit('');
    setErrorMessage(null);
  };

  const handleSmartSearchAction = useCallback(
    (action: SearchAction) => {
      if (action.type === 'open_workspace') {
        switchWorkspace(action.workspace);
        return;
      }
      if (action.type === 'open_tool') {
        const meta = getToolMeta(action.toolId);
        setEngDisciplineId(meta.discipline);
        setEngSubcategoryId(meta.subcategory);
        setRestoredEngSession(null);
        setActiveEngineeringTool(action.toolId);
        setWorkspaceView('engineering');
        appNotifications.info(`Opened ${meta.title}`);
        return;
      }
      if (action.type === 'open_discipline') {
        setActiveEngineeringTool(null);
        setRestoredEngSession(null);
        setEngDisciplineId(action.disciplineId);
        setEngSubcategoryId(null);
        setWorkspaceView('engineering');
        return;
      }
      if (action.type === 'open_subcategory') {
        setActiveEngineeringTool(null);
        setRestoredEngSession(null);
        setEngDisciplineId(action.disciplineId);
        setEngSubcategoryId(action.subcategoryId);
        setWorkspaceView('engineering');
        return;
      }
      if (action.type === 'open_modal') {
        if (action.modal === 'history') {
          syncHistoryFromBackend();
          setHistoryOpen(true);
        } else if (action.modal === 'settings') {
          setSettingsOpen(true);
        } else if (action.modal === 'units') {
          setUnitsOpen(true);
        } else if (action.modal === 'dataload') {
          setDataLoadOpen(true);
        } else if (action.modal === 'commands') {
          setCommandsOpen(true);
        }
        return;
      }
      if (action.type === 'insert_command') {
        switchWorkspace('calculator');
        handleInsertCommandTemplate(action.template, action.cursorOffsetFromEnd ?? 1, action.label);
        appNotifications.info(`Inserted ${action.label}()`);
        return;
      }
      if (action.type === 'load_expression') {
        switchWorkspace('calculator');
        const nextDoc = parseExpressionToEditorDoc(action.expression);
        commitDocChange(() => nextDoc);
        setSelectedOp('auto');
        setUnitMode('auto');
        setCustomUnit('');
        setErrorMessage(null);
        focusMathEditor();
        appNotifications.info(`Loaded ${action.expression}`);
        return;
      }
      if (action.type === 'run_op') {
        switchWorkspace('calculator');
        runCompute(action.opId);
      }
    },
    [commitDocChange, focusMathEditor, handleInsertCommandTemplate, runCompute, switchWorkspace, syncHistoryFromBackend]
  );

  const handleSmartSearchCompute = useCallback(
    (expr: string) => {
      switchWorkspace('calculator');
      const nextDoc = parseExpressionToEditorDoc(expr);
      commitDocChange(() => nextDoc);
      setSelectedOp('auto');
      setUnitMode('auto');
      setCustomUnit('');
      setErrorMessage(null);
      setResult(null);
      window.setTimeout(() => {
        try {
          const computed = solveProblem(expr, 'auto', settings, {
            includeGraph: true,
            xMin,
            xMax,
          });
          setResult(computed);
          if (computed.graph) setActiveGraph(computed.graph);
          appNotifications.success(`Computed ${expr}`);
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Unable to compute expression.';
          setErrorMessage(msg);
          appNotifications.error(msg, {
            title: 'Computation Error',
            input: expr,
            operation: 'auto',
          });
        }
      }, 20);
    },
    [commitDocChange, settings, switchWorkspace, xMax, xMin]
  );

  const handleRestoreHistoryItem = (item: HistoryRecord) => {
    if (item.structured_json?.startsWith('MACTENSOR_ENG_V1:')) {
      try {
        const parsed = JSON.parse(item.structured_json.slice('MACTENSOR_ENG_V1:'.length)) as {
          toolId: EngineeringToolId;
          modeId: string;
          formState: AnyToolFormState;
          symbolicDrafts?: Record<string, string>;
          result: EngineeringCalculationResult;
        };
        if (parsed?.toolId && parsed?.result) {
          setActiveEngineeringTool(parsed.toolId);
          setRestoredEngSession({
            modeId: parsed.modeId,
            formState: parsed.formState,
            symbolicDrafts: parsed.symbolicDrafts,
            result: parsed.result,
            nonce: Date.now(),
          });
          setWorkspaceView('engineering');
          showToast(`Restored ${getToolMeta(parsed.toolId).title}`);
          return;
        }
      } catch {}
    }

    switchWorkspace('calculator');
    commitDocChange(() => {
      if (item.structured_json?.startsWith('MACTENSOR_STRUCTURED_V1:')) {
        try {
          const parsed = JSON.parse(item.structured_json.slice('MACTENSOR_STRUCTURED_V1:'.length)) as EditorDocument;
          if (parsed?.rootSlot?.kind === 'slot') return parsed;
        } catch {}
      }
      return parseExpressionToEditorDoc(item.original_expression);
    });
    setSelectedOp(item.operation || 'auto');
    setUnitMode('auto');
    setCustomUnit('');
    setErrorMessage(null);
    setResult({
      success: true,
      original_expression: item.original_expression,
      normalized_expression: item.parsed_expression,
      parsed_expression: item.parsed_expression,
      display_expression: item.display_expression,
      latex_expression: item.latex_expression,
      problem_type: item.problem_type,
      problem_type_label: item.problem_type,
      selected_operation: item.operation,
      available_operations: detectProblemInfo(item.parsed_expression || item.original_expression).operations,
      final_answer: item.final_answer,
      final_display: item.final_display,
      final_latex: item.final_latex,
      steps: item.steps || [],
      concepts: item.concepts || [],
      warnings: item.warnings || [],
      graph: item.graph || null,
      meta: { engine: 'MAC TENSOR History', elapsed_ms: 0, timestamp: item.created_at },
    });
  };

  const upsertSharedEngVar = useCallback((engRes: EngineeringCalculationResult) => {
    const toolMeta = getToolMeta(engRes.toolId);
    const pm = engRes.primaryMetric;
    if (!Number.isFinite(pm.value)) return;
    const newVar: SharedEngineeringVariable = {
      id: `${engRes.toolId}_${pm.id}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: pm.label,
      toolId: engRes.toolId,
      toolTitle: toolMeta.title,
      value: pm.value,
      unitId: pm.unitId,
      unitLabel: pm.unitLabel,
      dimensionKey: pm.dimensionKey || 'dimensionless',
      formatted: pm.formatted,
      symbolicValue: pm.symbolicValue,
      symbolicFormatted: pm.symbolicFormatted,
      isExact: pm.isExact,
      createdAt: engRes.timestamp,
    };
    setSharedEngVars((prev) => {
      const filtered = prev.filter(
        (v) => !(v.toolId === newVar.toolId && v.formatted === newVar.formatted)
      );
      const next = [newVar, ...filtered].slice(0, 12);
      try {
        localStorage.setItem('mactensor_eng_vars', JSON.stringify(next));
      } catch {}
      return next;
    });
  }, []);

  // Only explicitly saved Engineering Studio calculations (via Save to History)
  // are added to sharedEngVars / Studio Results.
  const handleEngineeringCalculated = useCallback(
    (_engRes: EngineeringCalculationResult) => {
      // intentionally no-op: do not pollute Studio Results with unsaved calculations
    },
    []
  );

  const handleRemoveEngVariable = useCallback((id: string) => {
    setSharedEngVars((prev) => {
      const next = prev.filter((v) => v.id !== id);
      try {
        localStorage.setItem('mactensor_eng_vars', JSON.stringify(next));
      } catch {}
      return next;
    });
    setCalcSelectedVarIds((prev) => prev.filter((item) => item !== id));
  }, []);

  const handleSendEngToCalculator = useCallback(
    (expr: string, label: string, options?: { append?: boolean }) => {
      commitDocChange((prev) => {
        if (options?.append) {
          const existing = slotToSolverExpression(prev.rootSlot).trim();
          if (existing) {
            const sep = /[+\-*/^(,;]$/.test(existing) ? ' ' : ' + ';
            return parseExpressionToEditorDoc(`${existing}${sep}${expr}`);
          }
        }
        return parseExpressionToEditorDoc(expr);
      });
      setSelectedOp('auto');
      setUnitMode('auto');
      setCustomUnit('');
      setErrorMessage(null);
      setResult(null);
      switchWorkspace('calculator');
      focusMathEditor();
      showToast(options?.append ? `Added ${label} to Calculator` : `Sent ${label} to Calculator`);
    },
    [commitDocChange, focusMathEditor, showToast, switchWorkspace]
  );

  const handleInsertSavedVarsAtCursor = useCallback(
    (vars: SharedEngineeringVariable[]) => {
      if (!vars.length) return;
      commitDocChange((prev) => {
        let next = prev;
        for (let i = 0; i < vars.length; i += 1) {
          const v = vars[i];
          const existing = slotToSolverExpression(next.rootSlot).trim();
          const needsOp = existing.length > 0 && !/[+\-*/^(=,;]$/.test(existing);
          if (needsOp) {
            next = insertSmartTextInDoc(next, ' + ');
          }
          next = insertSmartTextInDoc(next, fmtEng(v.value, 8));
          if (v.unitId) {
            next = insertUnitInDoc(next, v.unitId, v.unitLabel || v.unitId);
          }
        }
        return next;
      });
      setStudioTrayOpen(false);
      setCalcSelectedVarIds([]);
      focusMathEditor();
      showToast(
        vars.length === 1
          ? `Inserted ${vars[0].formatted}`
          : `Inserted ${vars.length} engineering values`
      );
    },
    [commitDocChange, focusMathEditor, showToast]
  );

  const handleSaveEngineeringToHistory = useCallback(
    async (
      engRes: EngineeringCalculationResult,
      formState: AnyToolFormState,
      symbolicDrafts?: Record<string, string>
    ) => {
      upsertSharedEngVar(engRes);
      const toolMeta = getToolMeta(engRes.toolId);
      const pm = engRes.primaryMetric;
      const summaryLabel = `[${toolMeta.title}] ${engRes.modeLabel}`;
      const structuredPayload = `MACTENSOR_ENG_V1:${JSON.stringify({
        toolId: engRes.toolId,
        modeId: engRes.modeId,
        formState,
        symbolicDrafts: symbolicDrafts && Object.keys(symbolicDrafts).length > 0 ? symbolicDrafts : undefined,
        result: engRes,
      })}`;
      const exactDisplay =
        pm.isExact && pm.symbolicFormatted && pm.symbolicFormatted !== (pm.numericFormatted || pm.formatted)
          ? `${pm.symbolicFormatted} (≈ ${pm.numericFormatted || pm.formatted})`
          : pm.symbolicFormatted || pm.formatted;
      const fallbackRecord: HistoryRecord = {
        id: `eng_${Date.now()}`,
        workspace: 'Engineering Studio',
        subject: engRes.discipline,
        original_expression: summaryLabel,
        parsed_expression: engRes.formulaPlain,
        display_expression: summaryLabel,
        latex_expression: engRes.formulaLatex,
        structured_json: structuredPayload,
        problem_type: `eng_${engRes.discipline}`,
        operation: engRes.modeId,
        final_answer: pm.symbolicFormatted || pm.formatted,
        final_display: exactDisplay,
        final_latex: pm.symbolicLatex || '',
        steps: engRes.steps.map((s) => ({
          step: s.step,
          title: s.title,
          rule: s.rule,
          explanation: s.explanation,
          expression: s.expression,
          latex: s.latex,
        })),
        concepts: [{ label: toolMeta.title, category: 'units' }],
        warnings: engRes.warnings,
        graph: null,
        folder_name: 'Engineering',
        favorite: false,
        created_at: engRes.timestamp,
      };

      let savedToBackend = false;
      try {
        const resp = await fetch('/api/history', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            workspace: fallbackRecord.workspace,
            subject: fallbackRecord.subject,
            original_expression: fallbackRecord.original_expression,
            parsed_expression: fallbackRecord.parsed_expression,
            display_expression: fallbackRecord.display_expression,
            latex_expression: fallbackRecord.latex_expression,
            structured_json: fallbackRecord.structured_json,
            problem_type: fallbackRecord.problem_type,
            operation: fallbackRecord.operation,
            final_answer: fallbackRecord.final_answer,
            final_display: fallbackRecord.final_display,
            final_latex: fallbackRecord.final_latex,
            steps: fallbackRecord.steps,
            concepts: fallbackRecord.concepts,
            warnings: fallbackRecord.warnings,
            graph: null,
            folder_name: 'Engineering',
          }),
        });
        if (resp.ok) {
          savedToBackend = true;
          await syncHistoryFromBackend();
        }
      } catch {}

      if (!savedToBackend) {
        setHistoryItems((prev) => {
          const next = [fallbackRecord, ...prev].slice(0, 100);
          try {
            localStorage.setItem('mactensor_history', JSON.stringify(next));
          } catch {}
          return next;
        });
      }
      showToast('Saved engineering calculation');
    },
    [syncHistoryFromBackend, showToast, upsertSharedEngVar]
  );

  const handleUpdateSettings = async (updates: Partial<AppSettings>) => {
    const next = { ...settings, ...updates };
    setSettings(next);
    try {
      localStorage.setItem('mactensor_settings', JSON.stringify(next));
    } catch {}
    try {
      const resp = await fetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updates),
      });
      if (resp.ok) {
        const d = await resp.json();
        if (d.settings) {
          const merged = { ...next, ...d.settings };
          setSettings(merged);
          try {
            localStorage.setItem('mactensor_settings', JSON.stringify(merged));
          } catch {}
        }
      }
    } catch {}
  };

  const formatAnswerForCopy = (res: MathResult): string => {
    if (settings.copyFormat === 'latex' && res.final_latex) return res.final_latex;
    if (settings.copyFormat === 'raw' && res.final_answer) return res.final_answer;
    return toMathDisplay(res.final_display);
  };

  const copyText = async (text: string, label = 'Copied to clipboard') => {
    try {
      await navigator.clipboard.writeText(text);
      showToast(label);
    } catch {
      showToast('Copy failed');
    }
  };

  const vizButtonLabel = getVisualizationButtonLabel(result, result?.problem_type || liveDetection.problemType);

  const handlePasteFromContextMenu = async () => {
    try {
      const raw = await navigator.clipboard.readText();
      if (!raw) {
        showToast('Clipboard is empty');
        return;
      }
      if (raw.startsWith('MACTENSOR_STRUCTURED_V1:')) {
        try {
          const parsed = JSON.parse(raw.slice('MACTENSOR_STRUCTURED_V1:'.length)) as EditorDocument;
          if (parsed?.rootSlot?.kind === 'slot') {
            commitDocChange(() => parsed);
            return;
          }
        } catch {}
      }
      handleInsertText(raw);
    } catch {
      showToast('Use Ctrl/Cmd+V inside editor to paste');
    }
  };

  const toggleSidebarCollapsed = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('mactensor_sidebar_collapsed', next ? '1' : '0');
      } catch {}
      return next;
    });
  };

  const activeContextTitle =
    workspaceView === 'engineering'
      ? activeEngineeringTool
        ? getToolMeta(activeEngineeringTool).title
        : 'Engineering Studio'
      : 'Computational Calculator';

  return (
    <div
      onContextMenu={(e) => {
        e.preventDefault();
        setContextMenu({ x: e.clientX, y: e.clientY });
      }}
      className="min-h-screen flex cad-backdrop text-[#E8E9EC] overflow-x-clip"
    >
      <div
        id="splashScreen"
        data-testid="splash-screen"
        className={splashHidden ? 'splash-hidden' : undefined}
        aria-hidden={splashHidden}
      >
        <img
          src="/static/mac.svg"
          alt="Mac Tensor"
          onError={(e) => {
            const img = e.currentTarget;
            const step = Number(img.dataset.fallbackStep || '0');
            const fallbacks = ['/statics/mac.svg', '/static/logo.svg', '/statics/logo.svg'];
            if (step < fallbacks.length) {
              img.dataset.fallbackStep = String(step + 1);
              img.src = fallbacks[step];
            } else {
              img.style.display = 'none';
            }
          }}
        />
      </div>

      {/* Collapsible CAD Desktop Left Sidebar */}
      <AppSidebar
        workspaceView={workspaceView}
        activeDisciplineId={engDisciplineId}
        collapsed={sidebarCollapsed}
        mobileOpen={mobileNavOpen}
        historyCount={historyItems.length}
        onToggleCollapse={toggleSidebarCollapsed}
        onCloseMobile={() => setMobileNavOpen(false)}
        onSelectWorkspace={switchWorkspace}
        onSelectDiscipline={(discId) => {
          setWorkspaceView('engineering');
          setActiveEngineeringTool(null);
          setRestoredEngSession(null);
          setEngDisciplineId(discId);
          setEngSubcategoryId(null);
        }}
        onOpenDataLoad={() => setDataLoadOpen(true)}
        onOpenUnits={() => setUnitsOpen(true)}
        onOpenHistory={() => {
          syncHistoryFromBackend();
          setHistoryOpen(true);
        }}
        onOpenSettings={() => setSettingsOpen(true)}
        onOpenCommands={() => setCommandsOpen(true)}
      />

      {/* Right Content Column: Glass Top Bar + Workspace */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Compact Glass Top Application Bar */}
        <header className="h-[60px] cad-glass-chrome border-b border-[#303238] px-3.5 sm:px-4 flex items-center justify-between md:grid md:grid-cols-[minmax(0,1fr)_minmax(300px,460px)_minmax(0,1fr)] gap-3 sticky top-0 z-20">
          <div className="flex items-center gap-2.5 min-w-0 justify-self-start">
            <button
              type="button"
              data-testid="mobile-menu-btn"
              aria-label="Open navigation menu"
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden w-8 h-8 rounded-[6px] cad-btn-secondary inline-flex items-center justify-center shrink-0 text-[#92959D] hover:text-[#E8E9EC]"
            >
              <Menu className="w-4 h-4" />
            </button>

            <img
              src="/static/logo.svg"
              alt="Mac Tensor Logo"
              className="lg:hidden h-7 w-auto object-contain shrink-0"
              onError={(e) => {
                const img = e.currentTarget;
                if (!img.dataset.triedStatics) {
                  img.dataset.triedStatics = '1';
                  img.src = '/statics/logo.svg';
                } else {
                  img.style.display = 'none';
                }
              }}
            />

            <span className="text-[13.5px] font-semibold tracking-tight whitespace-nowrap text-[#E8E9EC] truncate">
              {activeContextTitle}
            </span>
          </div>

          {/* Center Header: Unified Smart Search & Notification Center */}
          <div className="hidden md:flex items-center justify-center justify-self-center w-full max-w-[460px]">
            {isMdUp && (
              <SmartSearchField
                examples={EXAMPLE_PROBLEMS}
                onExecuteAction={handleSmartSearchAction}
                onComputeExpression={handleSmartSearchCompute}
              />
            )}
          </div>

          <div className="flex items-center justify-end gap-1.5 shrink-0 justify-self-end">
            {workspaceView === 'calculator' && (
              <button
                type="button"
                id="dataLoadBtn"
                data-tooltip="Inspect formatted expression output"
                onClick={() => setDataLoadOpen(true)}
                className="h-8 px-2.5 cad-btn-secondary text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Braces className="w-3.5 h-3.5 text-[#92959D]" />
                <span className="hidden xl:inline">DataLoad</span>
              </button>
            )}

            <button
              type="button"
              id="historyToggleBtn"
              data-tooltip="View calculation history"
              onClick={() => {
                syncHistoryFromBackend();
                setHistoryOpen(true);
              }}
              className="h-8 px-2.5 cad-btn-secondary text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <HistoryIcon className="w-3.5 h-3.5 text-[#92959D]" />
              <span className="hidden xl:inline">History</span>
            </button>

            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              aria-label="Engine Settings"
              data-tooltip="Engine Settings"
              className="w-8 h-8 cad-btn-secondary inline-flex items-center justify-center shrink-0"
            >
              <Settings className="w-4 h-4 text-[#92959D]" />
            </button>
          </div>
        </header>

        {/* Mobile Smart Search & Notification Center (< md) */}
        {!isMdUp && (
          <div className="md:hidden cad-glass-chrome border-b border-[#303238] px-3.5 py-2 flex items-center justify-center">
            <SmartSearchField
              examples={EXAMPLE_PROBLEMS}
              onExecuteAction={handleSmartSearchAction}
              onComputeExpression={handleSmartSearchCompute}
            />
          </div>
        )}

        {/* Main Workspace: Computational Calculator OR Studio */}
        {workspaceView === 'engineering' ? (
        activeEngineeringTool ? (
          <ToolWorkspace
            key={`${activeEngineeringTool}_${restoredEngSession?.nonce ?? 'fresh'}`}
            toolId={activeEngineeringTool}
            initialModeId={restoredEngSession?.modeId}
            initialFormState={restoredEngSession?.formState}
            initialSymbolicDrafts={restoredEngSession?.symbolicDrafts}
            initialResult={restoredEngSession?.result}
            answerMode={settings.answerMode}
            showSolution={settings.showSolution !== false}
            sharedVariables={sharedEngVars}
            onBackToHub={() => {
              setActiveEngineeringTool(null);
              setRestoredEngSession(null);
              setEngDisciplineId(null);
              setEngSubcategoryId(null);
            }}
            onNavigateDiscipline={(discId) => {
              setActiveEngineeringTool(null);
              setRestoredEngSession(null);
              setEngDisciplineId(discId);
              setEngSubcategoryId(null);
            }}
            onNavigateSubcategory={(discId, subId) => {
              setActiveEngineeringTool(null);
              setRestoredEngSession(null);
              setEngDisciplineId(discId);
              setEngSubcategoryId(subId);
            }}
            onSelectTool={(id) => {
              const meta = getToolMeta(id);
              setEngDisciplineId(meta.discipline);
              setEngSubcategoryId(meta.subcategory);
              setRestoredEngSession(null);
              setActiveEngineeringTool(id);
            }}
            onCalculated={(res) => handleEngineeringCalculated(res)}
            onSendToCalculator={handleSendEngToCalculator}
            onSaveToHistory={handleSaveEngineeringToHistory}
            onCopyText={copyText}
          />
        ) : (
          <EngineeringHub
            selectedDisciplineId={engDisciplineId}
            selectedSubcategoryId={engSubcategoryId}
            onSelectDiscipline={(discId) => {
              setEngDisciplineId(discId);
              setEngSubcategoryId(null);
            }}
            onSelectSubcategory={(subId) => setEngSubcategoryId(subId)}
            onSelectTool={(id) => {
              const meta = getToolMeta(id);
              setEngDisciplineId(meta.discipline);
              setEngSubcategoryId(meta.subcategory);
              setRestoredEngSession(null);
              setActiveEngineeringTool(id);
            }}
            sharedVariables={sharedEngVars}
            onSendVariableToCalculator={handleSendEngToCalculator}
            onRemoveVariable={handleRemoveEngVariable}
            onClearVariables={() => {
              setSharedEngVars([]);
              setCalcSelectedVarIds([]);
              try {
                localStorage.removeItem('mactensor_eng_vars');
              } catch {}
            }}
          />
        )
      ) : (
        <main className="flex-1 flex flex-col xl:flex-row gap-4 p-3.5 sm:p-4 max-w-[1600px] w-full mx-auto items-start">
        <section className="w-full xl:flex-1 min-w-0">
          <div className="cad-panel overflow-hidden flex flex-col">
            <div className="min-h-[44px] cad-panel-header px-3.5 py-2 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="w-1.5 h-1.5 rounded-full bg-[#1685F8]" aria-hidden="true" />
                <span className="text-[11px] font-semibold tracking-[0.08em] uppercase text-[#B4B7C0]">
                  Workspace
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {sharedEngVars.length > 0 && (
                  <div className="relative" ref={studioTrayRef}>
                    <button
                      type="button"
                      data-testid="calc-studio-results-btn"
                      onClick={() => setStudioTrayOpen((o) => !o)}
                      aria-expanded={studioTrayOpen}
                      className="px-2.5 py-1 cad-btn-accent text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <Wrench className="w-3 h-3" />
                      <span>Studio Results ({sharedEngVars.length})</span>
                      <ChevronDown className={`w-3.5 h-3.5 transition-transform ${studioTrayOpen ? 'rotate-180' : ''}`} />
                    </button>

                    {studioTrayOpen && (
                      <div
                        data-testid="calc-studio-results-menu"
                        className="absolute right-0 mt-1.5 w-[330px] max-w-[calc(100vw-2rem)] cad-glass-popover z-40 overflow-hidden"
                      >
                        <div className="px-3 py-2 cad-panel-header flex items-center justify-between gap-2">
                          <span className="text-[10.5px] font-semibold uppercase tracking-[0.08em] text-[#92959D]">
                            Insert Saved Results
                          </span>
                          <div className="flex items-center gap-1.5">
                            {calcSelectedVarIds.length > 0 && (
                              <button
                                type="button"
                                data-testid="calc-insert-selected-vars-btn"
                                onClick={() => {
                                  const selected = sharedEngVars.filter((v) => calcSelectedVarIds.includes(v.id));
                                  handleInsertSavedVarsAtCursor(selected);
                                }}
                                className="inline-flex items-center gap-1 px-2 py-0.5 cad-btn-accent text-[11px] font-semibold"
                              >
                                <Calculator className="w-3 h-3" />
                                <span>({calcSelectedVarIds.length})</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setSharedEngVars([]);
                                setCalcSelectedVarIds([]);
                                setStudioTrayOpen(false);
                                try {
                                  localStorage.removeItem('mactensor_eng_vars');
                                } catch {}
                              }}
                              aria-label="Clear all saved results"
                              className="p-1 rounded-[6px] border border-[#303238] bg-[#202226] hover:bg-[#EF4444]/15 text-[#92959D] hover:text-[#EF4444] transition-colors"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                        <div className="max-h-[260px] overflow-y-auto p-1.5 flex flex-col gap-1">
                          {sharedEngVars.map((v) => {
                            const checked = calcSelectedVarIds.includes(v.id);
                            return (
                              <div
                                key={`calc-tray-${v.id}`}
                                className="flex items-center gap-1.5 px-2 py-1.5 rounded-[8px] bg-[#1B1C20] border border-[#303238] hover:border-[#3F424A] text-xs transition-colors"
                              >
                                <button
                                  type="button"
                                  role="checkbox"
                                  aria-checked={checked}
                                  aria-label={`Select ${v.toolTitle}: ${v.formatted}`}
                                  onClick={() =>
                                    setCalcSelectedVarIds((prev) =>
                                      prev.includes(v.id) ? prev.filter((id) => id !== v.id) : [...prev, v.id]
                                    )
                                  }
                                  className={`w-4 h-4 rounded-[4px] border inline-flex items-center justify-center shrink-0 transition-colors ${
                                    checked
                                      ? 'bg-[#1685F8] border-[#1685F8] text-white'
                                      : 'bg-[#25272C] border-[#3F424A] hover:border-[#1685F8]'
                                  }`}
                                >
                                  {checked && <Check className="w-3 h-3 stroke-[2.5]" />}
                                </button>
                                <div className="min-w-0 flex-1">
                                  <div className="text-[10.5px] text-[#92959D] truncate">{v.toolTitle}</div>
                                  <div className="font-math-mono font-semibold text-[#B4B7C0] truncate">{v.formatted}</div>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => handleInsertSavedVarsAtCursor([v])}
                                  aria-label={`Insert ${v.formatted} into Calculator`}
                                  data-tooltip="Insert at cursor"
                                  className="w-6 h-6 inline-flex items-center justify-center cad-btn-accent shrink-0"
                                >
                                  <Calculator className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleRemoveEngVariable(v.id)}
                                  aria-label={`Delete ${v.formatted}`}
                                  data-tooltip="Delete"
                                  className="w-6 h-6 inline-flex items-center justify-center rounded-[6px] border border-[#303238] bg-[#202226] hover:bg-[#EF4444]/15 text-[#92959D] hover:text-[#EF4444] shrink-0 transition-colors"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {settings.showExamples && (
                  <div className="flex items-center gap-2" data-testid="examples-toolbar">
                    <div className="text-xs text-[#92959D] inline-flex items-center gap-1.5">
                      <span>Examples:</span>
                      <CustomSelect
                        ariaLabel="Load example problem"
                        testId="select-example-problem"
                        value=""
                        placeholder="Select example..."
                        resetAfterSelect
                        options={EXAMPLE_PROBLEMS}
                        onChange={(val) => {
                          if (val) handleLoadFromDataLoadOrExample(val);
                        }}
                        className="max-w-[210px] py-1"
                        menuClassName="w-[240px]"
                        align="right"
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="p-4 flex flex-col gap-4">
              <MathEditor
                doc={doc}
                problemTypeLabel={liveDetection.problemTypeLabel}
                canUndo={undoStack.length > 0}
                canRedo={redoStack.length > 0}
                onSetCursor={handleSetCursor}
                onInsertText={handleInsertText}
                onInsertTemplate={handleInsertTemplate}
                onBackspace={handleBackspace}
                onMoveCursor={handleMoveCursor}
                onStepOut={handleStepOut}
                onUndo={handleUndo}
                onRedo={handleRedo}
                onCompute={() => runCompute()}
                onPasteStructured={(parsed) => commitDocChange(() => parsed)}
                onCopyStructured={() => serializeStructuredDoc(doc)}
                onSelectCommandFromPalette={handleSelectCommandFromPalette}
              />

              <MathKeyboard
                isComputing={isComputing}
                onInsertText={handleInsertText}
                onInsertTemplate={handleInsertTemplate}
                onInsertCommand={handleInsertCommandTemplate}
                onRunMatrixOp={handleRunMatrixOp}
                onStepOut={handleStepOut}
                onMoveCursor={handleMoveCursor}
                onBackspace={handleBackspace}
                onClear={handleClear}
                onCompute={() => runCompute()}
                onOpenUnits={() => setUnitsOpen(true)}
              />
            </div>

            {/* Footer quick actions & domain-accurate Visualization trigger */}
            <div className="px-4 py-2.5 border-t border-[#303238] bg-[rgba(32,34,38,0.72)] flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => runCompute('simplify')}
                  disabled={isComputing}
                  className="px-3 py-1.5 cad-btn-secondary text-xs font-medium"
                >
                  Simplify
                </button>
                <button
                  type="button"
                  onClick={() => runCompute('factor')}
                  disabled={isComputing}
                  className="px-3 py-1.5 cad-btn-secondary text-xs font-medium"
                >
                  Factor
                </button>
                <button
                  type="button"
                  onClick={() => runCompute('expand')}
                  disabled={isComputing}
                  className="px-3 py-1.5 cad-btn-secondary text-xs font-medium"
                >
                  Expand
                </button>
              </div>

              <button
                type="button"
                data-testid="visualization-open-btn"
                onClick={handleOpenVisualization}
                disabled={isComputing}
                className="px-3.5 py-1.5 cad-btn-accent text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <LineChart className="w-3.5 h-3.5" />
                <span>{vizButtonLabel}</span>
              </button>
            </div>
          </div>
        </section>

        <ResultPanel
          result={result}
          availableOps={result?.available_operations || liveDetection.operations}
          selectedOp={result?.selected_operation || selectedOp}
          errorMessage={errorMessage}
          unitMode={unitMode}
          customUnit={customUnit}
          showConcepts={settings.showConcepts !== false}
          showSolution={settings.showSolution !== false}
          compactDensity={Boolean(settings.compactDensity)}
          onSelectOp={(opId) => runCompute(opId)}
          onViewInGraph={handleOpenVisualization}
          onCopyText={copyText}
          activeFunctionDef={activeFunctionDef}
          onExecuteFunctionOp={handleExecuteFunctionOp}
          onChangeUnitMode={(mode) => {
            setUnitMode(mode);
            if (mode === 'auto') {
              setCustomUnit('');
              runCompute('auto', { unitMode: 'auto', targetUnit: '', keepResultOnError: true });
            } else if (result?.unit_info?.selectedUnit) {
              const initialTarget = customUnit || result.unit_info.selectedUnit;
              setCustomUnit(initialTarget);
              runCompute('auto', { unitMode: 'custom', targetUnit: initialTarget, keepResultOnError: true });
            }
          }}
          onApplyCustomUnit={(unitStr) => {
            setUnitMode('custom');
            setCustomUnit(unitStr);
            runCompute('auto', { unitMode: 'custom', targetUnit: unitStr, keepResultOnError: true });
          }}
          onCopyAnswer={() => {
            if (!result?.final_display) return;
            copyText(formatAnswerForCopy(result), 'Symbolic result copied');
            setCopiedAnswer(true);
            setTimeout(() => setCopiedAnswer(false), 1800);
          }}
          copiedAnswer={copiedAnswer}
          answerMode={settings.answerMode}
          onCopyDecimal={() => {
            const dec = result?.decimal_answer || result?.approximate_answer;
            if (!dec) return;
            copyText(dec, 'Decimal result copied');
            setCopiedDecimal(true);
            setTimeout(() => setCopiedDecimal(false), 1800);
          }}
          copiedDecimal={copiedDecimal}
        />
      </main>
      )}

      <GraphModal
        open={graphModalOpen}
        graph={activeGraph}
        expression={solverExpr}
        xMin={xMin}
        xMax={xMax}
        showGrid={settings.graphGrid}
        answerMode={settings.answerMode}
        decimalPrecision={settings.decimalPrecision}
        onUpdateRange={handleUpdateGraphRange}
        onClose={() => setGraphModalOpen(false)}
      />

      <DataLoadModal
        open={dataLoadOpen}
        doc={doc}
        result={result}
        onClose={() => setDataLoadOpen(false)}
      />

      <HistoryModal
        open={historyOpen}
        items={historyItems}
        onToggleFavorite={async (id, fav) => {
          await fetch('/api/history', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id, favorite: fav }),
          });
          await syncHistoryFromBackend();
        }}
        onDeleteItem={async (id) => {
          await fetch(`/api/history?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
          await syncHistoryFromBackend();
        }}
        onClearAll={async () => {
          await fetch('/api/history?all=1', { method: 'DELETE' });
          await syncHistoryFromBackend();
        }}
        onRestoreItem={handleRestoreHistoryItem}
        onCopyText={copyText}
        onClose={() => setHistoryOpen(false)}
      />

      <SettingsModal
        open={settingsOpen}
        settings={settings}
        onUpdate={handleUpdateSettings}
        onResetDefaults={() => handleUpdateSettings(DEFAULT_SETTINGS)}
        onClose={() => setSettingsOpen(false)}
      />

      <UnitsModal
        open={unitsOpen}
        onSelectUnit={handleInsertUnit}
        onClose={() => {
          setUnitsOpen(false);
          focusMathEditor();
        }}
      />

      <CommandsModal
        open={commandsOpen}
        onInsertCommand={(cmd) => {
          switchWorkspace('calculator');
          handleInsertCommandTemplate(cmd.insertionTemplate, cmd.cursorOffsetFromEnd ?? 1, cmd.command);
        }}
        onLoadExample={(example) => {
          switchWorkspace('calculator');
          handleLoadFromDataLoadOrExample(example);
          focusMathEditor();
        }}
        onClose={() => {
          setCommandsOpen(false);
          focusMathEditor();
        }}
      />

      {isComputing && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Computing symbolic result"
          data-testid="computing-popup"
          className="fixed inset-0 z-50 flex items-center justify-center cad-modal-overlay p-4"
        >
          <div className="cad-modal-surface px-7 py-5 flex items-center gap-3.5">
            <Loader2 className="w-6 h-6 text-[#1685F8] animate-spin shrink-0" />
            <div className="flex flex-col">
              <span className="text-sm font-semibold text-[#E8E9EC]">Computing symbolic result...</span>
              <span className="text-xs text-[#92959D]">Running symbolic engine &amp; step analysis</span>
            </div>
          </div>
        </div>
      )}

      <CustomContextMenu
        menu={contextMenu}
        hasExpression={Boolean(solverExpr)}
        hasAnswer={Boolean(result?.final_display)}
        canUndo={undoStack.length > 0}
        canRedo={redoStack.length > 0}
        onClose={() => setContextMenu(null)}
        onCompute={() => runCompute()}
        onQuickOp={(op) => runCompute(op)}
        onCopyExpression={() => {
          if (solverExpr) copyText(toMathDisplay(solverExpr), 'Expression copied');
        }}
        onCopyAnswer={() => {
          if (result?.final_display) copyText(formatAnswerForCopy(result), 'Answer copied');
        }}
        onPaste={handlePasteFromContextMenu}
        onUndo={handleUndo}
        onRedo={handleRedo}
        onClear={handleClear}
        onOpenGraph={handleOpenVisualization}
        onOpenDataLoad={() => setDataLoadOpen(true)}
        onOpenHistory={() => {
          syncHistoryFromBackend();
          setHistoryOpen(true);
        }}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      <CustomTooltipLayer />
      </div>
    </div>
  );
}
