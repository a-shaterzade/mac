import {
  DISCIPLINES,
  ENGINEERING_TOOL_CATALOG,
  SUBCATEGORIES,
} from '../engineering_tools/registry';
import { DisciplineId, EngineeringToolId } from '../engineering_tools/shared/types';
import { getImplementedCommands } from './commandRegistry';
import { getCommandMathSymbol } from '../math_engine/commandSymbols';

export type SearchResultCategory =
  | 'Tools'
  | 'Navigation'
  | 'Functions & Commands'
  | 'Examples';

export interface SearchExampleItem {
  label: string;
  value: string;
}

export type SearchAction =
  | { type: 'open_tool'; toolId: EngineeringToolId; modeId?: string }
  | { type: 'open_discipline'; disciplineId: DisciplineId }
  | { type: 'open_subcategory'; disciplineId: DisciplineId; subcategoryId: string }
  | { type: 'open_workspace'; workspace: 'calculator' | 'engineering' }
  | { type: 'open_modal'; modal: 'history' | 'settings' | 'units' | 'dataload' | 'commands' }
  | { type: 'load_expression'; expression: string; autoCompute?: boolean }
  | { type: 'insert_command'; template: string; cursorOffsetFromEnd?: number; label: string }
  | { type: 'run_op'; opId: string };

export interface SearchIndexItem {
  id: string;
  title: string;
  subtitle: string;
  category: SearchResultCategory;
  keywords: string[];
  badge?: string;
  action: SearchAction;
}

export interface SearchResultMatch {
  item: SearchIndexItem;
  score: number;
}

// Concept / synonym expansion to support semantic-like discovery without duplicating tool registries
const CONCEPT_SYNONYMS: Array<{ terms: string[]; boostTargets: string[] }> = [
  {
    terms: ['torque', 'moment', 'twisting', 'torsion', 'shaft', 'gear', 'power transmission'],
    boostTargets: ['moment', 'torque', 'torsion', 'shaft', 'power transmission', 'gear', 'belt', 'key'],
  },
  {
    terms: ['derivative', 'differentiate', 'diff', 'slope', 'tangent', 'extrema', 'inflection'],
    boostTargets: ['derivative', 'second derivative', 'function analysis', 'tangent', 'critical', 'nthderiv'],
  },
  {
    terms: ['integral', 'integrate', 'antiderivative', 'area', 'volume'],
    boostTargets: ['integral', 'definite integral', 'double integral', 'triple integral', 'arc length', 'revolution'],
  },
  {
    terms: ['thermal efficiency', 'efficiency', 'carnot', 'otto', 'diesel', 'rankine', 'heat engine', 'thermo'],
    boostTargets: ['thermodynamic cycles', 'thermodynamic', 'heat transfer', 'heat exchanger', 'carnot', 'otto', 'diesel', 'rankine', 'cycle', 'efficiency'],
  },
  {
    terms: ['beam', 'bending', 'deflection', 'shear', 'stress', 'strain'],
    boostTargets: ['beam', 'bending', 'shear', 'stress', 'strain', 'moment of inertia', 'deflection'],
  },
  {
    terms: ['circuit', 'ohm', 'voltage', 'current', 'resistor', 'impedance', 'ac', 'dc'],
    boostTargets: ['ohm', 'resistor', 'ac / dc', 'impedance', 'power factor', 'voltage', 'kirchhoff'],
  },
  {
    terms: ['matrix', 'eigen', 'determinant', 'linear system', 'linsolve'],
    boostTargets: ['matrix', 'linsolve', 'eigen', 'determinant', 'linear'],
  },
  {
    terms: ['stats', 'statistics', 'probability', 'regression', 'anova', 'ttest', 'normal'],
    boostTargets: ['normal', 'poisson', 'binomial', 't-test', 'anova', 'regression', 'chi-square', 'confidence'],
  },
  {
    terms: ['fluid', 'flow', 'reynolds', 'bernoulli', 'pipe', 'pressure drop', 'chemical'],
    boostTargets: ['reynolds', 'bernoulli', 'pipe', 'pressure', 'flow', 'chemical', 'reactor', 'mass balance'],
  },
  {
    terms: ['unit', 'convert', 'conversion', 'temperature', 'celsius', 'fahrenheit'],
    boostTargets: ['units', 'conversion', 'ideal gas', 'heat transfer'],
  },
  {
    terms: ['graph', 'plot', 'asymptote', 'domain', 'range', 'intersection', 'root'],
    boostTargets: ['analyze', 'domain', 'range', 'asymptote', 'intersection', 'bisection', 'newton', 'secant', 'solve'],
  },
  {
    terms: ['prime', 'number theory', 'modulo', 'mod', 'divisors', 'diophantine', 'totient', 'crt'],
    boostTargets: ['isprime', 'primes', 'primefactor', 'nthprime', 'primecount', 'modinverse', 'modpow', 'diophantine', 'totient', 'crt'],
  },
  {
    terms: ['eigenvalue', 'eigenvector', 'eigen'],
    boostTargets: ['matrix', 'linsolve', 'eigen'],
  },
  {
    terms: ['series', 'sigma', 'infinite sum', 'convergence', 'product'],
    boostTargets: ['sum', 'product', 'taylor'],
  },
  {
    terms: ['logic', 'boolean', 'truth table', 'set', 'recurrence', 'fibonacci'],
    boostTargets: ['truthtable', 'tautology', 'equivalent', 'union', 'intersection', 'recurrence'],
  },
  {
    terms: ['shortest path', 'mst', 'spanning tree', 'bfs', 'dfs', 'network'],
    boostTargets: ['dijkstra', 'bellmanford', 'kruskal', 'prim', 'bfs', 'dfs', 'toposort'],
  },
];

const BUILTIN_COMMANDS: SearchIndexItem[] = [
  {
    id: 'nav-calculator',
    title: 'Computational Calculator',
    subtitle: 'Symbolic & exact math workspace',
    category: 'Navigation',
    keywords: ['calculator', 'calc', 'math', 'symbolic', 'exact', 'solver', 'home'],
    badge: 'Workspace',
    action: { type: 'open_workspace', workspace: 'calculator' },
  },
  {
    id: 'nav-studio',
    title: 'Engineering Studio',
    subtitle: 'Browse all engineering disciplines & solvers',
    category: 'Navigation',
    keywords: ['engineering', 'studio', 'hub', 'tools', 'solvers', 'cad'],
    badge: 'Workspace',
    action: { type: 'open_workspace', workspace: 'engineering' },
  },
  {
    id: 'nav-history',
    title: 'Calculation History',
    subtitle: 'View saved calculator & engineering runs',
    category: 'Navigation',
    keywords: ['history', 'saved', 'recent', 'records', 'favorites'],
    action: { type: 'open_modal', modal: 'history' },
  },
  {
    id: 'nav-units',
    title: 'Units Library & Converter',
    subtitle: 'Insert physical units into expressions',
    category: 'Navigation',
    keywords: ['units', 'convert', 'conversion', 'si', 'metric', 'imperial'],
    action: { type: 'open_modal', modal: 'units' },
  },
  {
    id: 'nav-settings',
    title: 'Engine Settings',
    subtitle: 'Answer mode (Auto / Exact / Decimal / Both), angles & precision',
    category: 'Navigation',
    keywords: ['settings', 'preferences', 'answer mode', 'exact', 'decimal', 'both', 'radians', 'degrees'],
    action: { type: 'open_modal', modal: 'settings' },
  },
  {
    id: 'nav-commands',
    title: 'Commands Library',
    subtitle: 'Browse all executable math, calculus, number theory, discrete & graph commands',
    category: 'Navigation',
    keywords: ['commands', 'library', 'reference', 'syntax', 'help', '/cmd', 'functions'],
    badge: 'Library',
    action: { type: 'open_modal', modal: 'commands' },
  },
  {
    id: 'nav-dataload',
    title: 'DataLoad Inspector',
    subtitle: 'Inspect structured expression output & LaTeX',
    category: 'Navigation',
    keywords: ['dataload', 'inspect', 'latex', 'json', 'structured'],
    action: { type: 'open_modal', modal: 'dataload' },
  },
];

export function buildSearchIndex(exampleProblems: SearchExampleItem[] = []): SearchIndexItem[] {
  const items: SearchIndexItem[] = [...BUILTIN_COMMANDS];

  // Dynamically ingest ALL Implemented commands from Unified Command Registry (Single Source of Truth)
  for (const cmd of getImplementedCommands()) {
    const mathSym = getCommandMathSymbol(cmd.command);
    items.push({
      id: `cmd-${cmd.command.toLowerCase()}`,
      title: mathSym ? `${mathSym} · ${cmd.displayName} (${cmd.command})` : `${cmd.displayName} (${cmd.command})`,
      subtitle: `${cmd.syntax} — ${cmd.description}`,
      category: 'Functions & Commands',
      keywords: [cmd.command, cmd.displayName, cmd.category, cmd.requiredEngine, mathSym || '', ...cmd.keywords],
      badge: cmd.category,
      action: {
        type: 'insert_command',
        template: cmd.insertionTemplate,
        cursorOffsetFromEnd: cmd.cursorOffsetFromEnd ?? 1,
        label: cmd.command,
      },
    });
  }

  // Real Disciplines
  for (const d of DISCIPLINES) {
    items.push({
      id: `disc-${d.id}`,
      title: d.title,
      subtitle: d.subtitle || d.description,
      category: 'Navigation',
      keywords: [d.id, d.title, d.subtitle || '', d.description || '', 'discipline', 'engineering'],
      badge: 'Discipline',
      action: { type: 'open_discipline', disciplineId: d.id },
    });
  }

  // Real Subcategories
  for (const s of SUBCATEGORIES) {
    const disc = DISCIPLINES.find((d) => d.id === s.discipline);
    items.push({
      id: `sub-${s.id}`,
      title: s.title,
      subtitle: `${disc?.title || s.discipline} · ${s.shortDesc}`,
      category: 'Navigation',
      keywords: [s.id, s.title, s.shortDesc, s.discipline, disc?.title || ''],
      badge: 'Category',
      action: { type: 'open_subcategory', disciplineId: s.discipline, subcategoryId: s.id },
    });
  }

  // Real Engineering Tool Catalog
  for (const tool of ENGINEERING_TOOL_CATALOG) {
    const disc = DISCIPLINES.find((d) => d.id === tool.discipline);
    const sub = SUBCATEGORIES.find((s) => s.id === tool.subcategory);
    const modeLabels = tool.modes.map((m) => `${m.label} ${m.description}`);
    items.push({
      id: `tool-${tool.id}`,
      title: tool.title,
      subtitle: `${disc?.title || tool.discipline}${sub ? ` · ${sub.title}` : ''} — ${tool.shortDesc}`,
      category: 'Tools',
      keywords: [
        tool.id,
        tool.title,
        tool.shortDesc,
        tool.formulaPreview,
        tool.discipline,
        disc?.title || '',
        sub?.title || '',
        ...modeLabels,
      ],
      badge: disc?.title,
      action: { type: 'open_tool', toolId: tool.id },
    });
  }

  // Real Example Problems from App.tsx
  for (const ex of exampleProblems) {
    items.push({
      id: `ex-${ex.value}`,
      title: ex.label,
      subtitle: ex.value,
      category: 'Examples',
      keywords: [ex.label, ex.value, 'example'],
      badge: 'Example',
      action: { type: 'load_expression', expression: ex.value, autoCompute: true },
    });
  }

  return items;
}

/**
 * Determine if a query string looks like a direct math expression the user can compute immediately.
 */
export function detectComputableExpression(rawQuery: string): string | null {
  const q = rawQuery.trim();
  if (!q || q.length < 2) return null;
  // Natural language queries with only plain words shouldn't trigger compute shortcut
  if (/^[a-zA-Z\s]+$/.test(q)) return null;
  const hasMathCue =
    /[0-9=+\-*/^()√∛π]/.test(q) ||
    /\b(sin|cos|tan|asin|acos|atan|sqrt|cbrt|ln|log|diff|integrate|solve|analyze|domain|asymptotes|intersect|tangent|normal|Matrix|vec|linsolve)\s*\(/i.test(
      q
    );
  return hasMathCue ? q : null;
}

export function searchTensorIndex(
  query: string,
  index: SearchIndexItem[],
  limit = 16
): SearchResultMatch[] {
  const q = query.trim().toLowerCase();
  if (!q) {
    // Quick default suggestions: key tools + nav + top commands
    const featuredIds = [
      'nav-commands',
      'nav-calculator',
      'nav-studio',
      'cmd-sum',
      'cmd-limit',
      'cmd-isprime',
      'cmd-dijkstra',
      'nav-history',
    ];
    return featuredIds
      .map((id) => index.find((it) => it.id === id))
      .filter((it): it is SearchIndexItem => Boolean(it))
      .map((item, idx) => ({ item, score: 100 - idx }));
  }

  const tokens = q.split(/\s+/).filter(Boolean);

  // Gather synonym boost terms matching the query
  const boostTerms = new Set<string>();
  for (const syn of CONCEPT_SYNONYMS) {
    if (syn.terms.some((t) => q.includes(t) || tokens.some((tok) => t.startsWith(tok) && tok.length >= 3))) {
      for (const bt of syn.boostTargets) boostTerms.add(bt);
    }
  }

  const results: SearchResultMatch[] = [];

  for (const item of index) {
    const titleL = item.title.toLowerCase();
    const subL = item.subtitle.toLowerCase();
    const kwL = item.keywords.join(' ').toLowerCase();
    const hay = `${titleL} ${subL} ${kwL}`;

    let score = 0;

    if (titleL === q) score += 140;
    else if (titleL.startsWith(q)) score += 95;
    else if (titleL.includes(q)) score += 70;
    else if (subL.includes(q)) score += 40;
    else if (kwL.includes(q)) score += 32;

    // Multi-token match scoring
    let matchedTokens = 0;
    for (const tok of tokens) {
      if (titleL.includes(tok)) {
        score += 24;
        matchedTokens++;
      } else if (hay.includes(tok)) {
        score += 12;
        matchedTokens++;
      }
    }

    // Concept / synonym boosting
    let synonymBoost = 0;
    for (const bt of boostTerms) {
      if (titleL.includes(bt)) synonymBoost += 26;
      else if (hay.includes(bt)) synonymBoost += 10;
    }
    if (synonymBoost > 0) {
      score += Math.min(synonymBoost, 55);
    }

    // Keep item if full query matched, all tokens matched, or strong synonym hit
    if (score > 0 && (matchedTokens === tokens.length || score >= 36)) {
      // Slight preference for Tools & Commands over raw Examples when scores tie
      if (item.category === 'Tools') score += 6;
      else if (item.category === 'Functions & Commands') score += 4;
      results.push({ item, score });
    }
  }

  results.sort((a, b) => b.score - a.score || a.item.title.localeCompare(b.item.title));
  return results.slice(0, limit);
}
