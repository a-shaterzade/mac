import { MathEngineError } from './normalizer';
import { ConceptItem, GraphPayload, StepItem } from './types';

export interface GraphTheoryResult {
  problemTypeLabel: string;
  finalAnswer: string;
  finalDisplay: string;
  finalLatex: string;
  isExact: boolean;
  steps: StepItem[];
  concepts: ConceptItem[];
  warnings: string[];
  verification?: string;
  graph: GraphPayload | null;
}

const GRAPH_FN_RE =
  /^(graph|adjacency|bfs|dfs|dijkstra|bellmanford|kruskal|prim|toposort|connected|hascycle|bipartite|degrees)\s*\(/i;

export function isGraphTheoryExpression(norm: string): boolean {
  return GRAPH_FN_RE.test(norm.trim());
}

function splitArgsTopLevel(raw: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = '';
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === '(' || ch === '[' || ch === '{') depth++;
    else if (ch === ')' || ch === ']' || ch === '}') depth--;
    if (ch === ',' && depth === 0) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

interface Edge {
  u: string;
  v: string;
  w: number;
}

interface ParsedGraph {
  nodes: string[];
  edges: Edge[];
  directed: boolean;
  weighted: boolean;
  adj: Map<string, Array<{ to: string; w: number }>>;
}

function cleanToken(s: string): string {
  return s.trim().replace(/^['"`]|['"`]$/g, '');
}

function parseBoolFlag(raw?: string): boolean {
  if (!raw) return false;
  const s = cleanToken(raw).toLowerCase();
  return s === 'true' || s === 'directed' || s === '1' || s === 'yes';
}

function parseEdgeList(raw: string, directed: boolean): ParsedGraph {
  const s = raw.trim();
  if (!s.startsWith('[') || !s.endsWith(']')) {
    throw new MathEngineError(
      'Edges must be a nested list, e.g. [[A,B,4],[A,C,2],[C,B,1]].',
      'INVALID_GRAPH'
    );
  }
  const inner = s.slice(1, -1).trim();
  const edges: Edge[] = [];
  const nodeSet = new Set<string>();
  let weighted = false;

  if (inner) {
    const items = splitArgsTopLevel(inner);
    for (const item of items) {
      const t = item.trim();
      if (!t.startsWith('[') || !t.endsWith(']')) {
        throw new MathEngineError(`Invalid edge "${item}". Use [u, v] or [u, v, weight].`, 'INVALID_GRAPH');
      }
      const parts = splitArgsTopLevel(t.slice(1, -1));
      if (parts.length < 2 || parts.length > 3) {
        throw new MathEngineError(`Edge "${item}" must have 2 or 3 entries: [u, v] or [u, v, weight].`, 'INVALID_GRAPH');
      }
      const u = cleanToken(parts[0]);
      const v = cleanToken(parts[1]);
      let w = 1;
      if (parts.length === 3) {
        const wNum = Number(cleanToken(parts[2]).replace(/−/g, '-'));
        if (!Number.isFinite(wNum)) throw new MathEngineError(`Invalid edge weight "${parts[2]}".`, 'INVALID_GRAPH');
        w = wNum;
        weighted = true;
      }
      nodeSet.add(u);
      nodeSet.add(v);
      edges.push({ u, v, w });
    }
  }

  const nodes = Array.from(nodeSet).sort();
  const adj = new Map<string, Array<{ to: string; w: number }>>();
  for (const n of nodes) adj.set(n, []);
  for (const e of edges) {
    adj.get(e.u)!.push({ to: e.v, w: e.w });
    if (!directed) {
      adj.get(e.v)!.push({ to: e.u, w: e.w });
    }
  }
  // Sort adjacency lists for deterministic traversals
  for (const list of adj.values()) {
    list.sort((a, b) => a.to.localeCompare(b.to));
  }
  return { nodes, edges, directed, weighted, adj };
}

function buildNetworkGraphPayload(
  g: ParsedGraph,
  title: string,
  highlightEdges: Array<[string, string]> = [],
  highlightNodes: string[] = []
): GraphPayload {
  const N = Math.max(1, g.nodes.length);
  const pos = new Map<string, [number, number]>();
  g.nodes.forEach((node, idx) => {
    const theta = (2 * Math.PI * idx) / N - Math.PI / 2;
    pos.set(node, [Math.cos(theta) * 4, Math.sin(theta) * 4]);
  });

  const isHighlighted = (u: string, v: string) =>
    highlightEdges.some(([a, b]) => (a === u && b === v) || (!g.directed && a === v && b === u));

  const edgeX: Array<number | null> = [];
  const edgeY: Array<number | null> = [];
  const hiX: Array<number | null> = [];
  const hiY: Array<number | null> = [];
  const labelX: number[] = [];
  const labelY: number[] = [];
  const labelTxt: string[] = [];

  for (const e of g.edges) {
    const p1 = pos.get(e.u)!;
    const p2 = pos.get(e.v)!;
    if (isHighlighted(e.u, e.v)) {
      hiX.push(p1[0], p2[0], null);
      hiY.push(p1[1], p2[1], null);
    } else {
      edgeX.push(p1[0], p2[0], null);
      edgeY.push(p1[1], p2[1], null);
    }
    if (g.weighted) {
      labelX.push((p1[0] + p2[0]) / 2);
      labelY.push((p1[1] + p2[1]) / 2 + 0.25);
      labelTxt.push(String(e.w));
    }
  }

  const traces: Array<Record<string, unknown>> = [];
  if (edgeX.length) {
    traces.push({
      x: edgeX,
      y: edgeY,
      type: 'scatter',
      mode: 'lines',
      name: 'Edges',
      line: { color: '#64748B', width: 2 },
      hoverinfo: 'none',
    });
  }
  if (hiX.length) {
    traces.push({
      x: hiX,
      y: hiY,
      type: 'scatter',
      mode: 'lines',
      name: 'Selected Path / Tree',
      line: { color: '#22C55E', width: 3.5 },
      hoverinfo: 'none',
    });
  }
  if (labelX.length) {
    traces.push({
      x: labelX,
      y: labelY,
      type: 'scatter',
      mode: 'text',
      text: labelTxt,
      textfont: { color: '#E2E8F0', size: 11 },
      hoverinfo: 'none',
      showlegend: false,
    });
  }
  const hiSet = new Set(highlightNodes);
  traces.push({
    x: g.nodes.map((n) => pos.get(n)![0]),
    y: g.nodes.map((n) => pos.get(n)![1]),
    type: 'scatter',
    mode: 'markers+text',
    name: 'Vertices',
    text: g.nodes,
    textposition: 'middle center',
    textfont: { color: '#FFFFFF', size: 12 },
    marker: {
      size: 32,
      color: g.nodes.map((n) => (hiSet.has(n) ? '#1685F8' : '#2D3139')),
      line: { color: g.nodes.map((n) => (hiSet.has(n) ? '#38BDF8' : '#94A3B8')), width: 2 },
    },
  });

  return {
    kind: 'function2d',
    title,
    xRange: [-5.5, 5.5],
    yRange: [-5.5, 5.5],
    traces,
    caption: `${g.nodes.length} vertices, ${g.edges.length} ${g.directed ? 'directed' : 'undirected'} edge(s)`,
  };
}

class DisjointSet {
  parent = new Map<string, string>();
  constructor(nodes: string[]) {
    for (const n of nodes) this.parent.set(n, n);
  }
  find(x: string): string {
    const p = this.parent.get(x)!;
    if (p === x) return x;
    const r = this.find(p);
    this.parent.set(x, r);
    return r;
  }
  union(a: string, b: string): boolean {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra === rb) return false;
    this.parent.set(ra, rb);
    return true;
  }
}

export function solveGraphTheory(norm: string, includeGraph = true): GraphTheoryResult {
  const m = norm.trim().match(/^([A-Za-z]+)\s*\(([\s\S]*)\)$/);
  if (!m) throw new MathEngineError('Invalid graph theory syntax.', 'INVALID_SYNTAX');
  const fn = m[1].toLowerCase();
  const args = splitArgsTopLevel(m[2]);
  if (args.length === 0) throw new MathEngineError(`Provide an edge list for ${fn}(...).`, 'INVALID_ARGS');

  const steps: StepItem[] = [];
  const concepts: ConceptItem[] = [{ label: 'Graph Theory', category: 'geometry' }];
  const warnings: string[] = [];

  if (fn === 'graph') {
    const directed = parseBoolFlag(args[1]);
    const g = parseEdgeList(args[0], directed);
    const summary = `V = {${g.nodes.join(', ')}}, |V| = ${g.nodes.length}, |E| = ${g.edges.length} (${directed ? 'Directed' : 'Undirected'}${g.weighted ? ', Weighted' : ''})`;
    steps.push({ step: 1, title: 'Construct Graph', rule: 'G = (V, E)', explanation: summary, expression: summary, latex: `|V|=${g.nodes.length},\\;|E|=${g.edges.length}` });
    return {
      problemTypeLabel: 'Graph Representation',
      finalAnswer: summary,
      finalDisplay: summary,
      finalLatex: `|V|=${g.nodes.length},\\;|E|=${g.edges.length}`,
      isExact: true,
      steps,
      concepts,
      warnings,
      graph: includeGraph ? buildNetworkGraphPayload(g, 'Graph G = (V, E)') : null,
    };
  }

  if (fn === 'adjacency') {
    const directed = parseBoolFlag(args[1]);
    const g = parseEdgeList(args[0], directed);
    const idx = new Map(g.nodes.map((n, i) => [n, i]));
    const mat: number[][] = g.nodes.map(() => g.nodes.map(() => 0));
    for (const e of g.edges) {
      const i = idx.get(e.u)!;
      const j = idx.get(e.v)!;
      mat[i][j] = g.weighted ? e.w : 1;
      if (!directed) mat[j][i] = g.weighted ? e.w : 1;
    }
    const rows = mat.map((r) => `[${r.join(', ')}]`).join(', ');
    const display = `[${rows}]`;
    const latex = `\\begin{bmatrix}${mat.map((r) => r.join(' & ')).join(' \\\\ ')}\\end{bmatrix}`;
    steps.push({ step: 1, title: `Adjacency Matrix (${g.nodes.join(', ')})`, rule: 'Aᵢⱼ = weight / 1 if (i,j) ∈ E', explanation: `Order of vertices: [${g.nodes.join(', ')}].`, expression: display, latex });
    return {
      problemTypeLabel: 'Adjacency Matrix',
      finalAnswer: display,
      finalDisplay: display,
      finalLatex: latex,
      isExact: true,
      steps,
      concepts,
      warnings,
      graph: includeGraph ? buildNetworkGraphPayload(g, 'Graph & Adjacency Matrix') : null,
    };
  }

  if (fn === 'degrees') {
    const directed = parseBoolFlag(args[1]);
    const g = parseEdgeList(args[0], directed);
    const lines = g.nodes.map((n) => {
      if (!directed) return `${n}: ${g.adj.get(n)!.length}`;
      const outD = g.adj.get(n)!.length;
      const inD = g.edges.filter((e) => e.v === n).length;
      return `${n}: in=${inD}, out=${outD}`;
    });
    const disp = lines.join(', ');
    steps.push({ step: 1, title: 'Vertex Degrees', rule: 'Handshaking Lemma', explanation: disp, expression: disp, latex: `\\text{${lines.join('; ')}}` });
    return { problemTypeLabel: 'Vertex Degrees', finalAnswer: disp, finalDisplay: disp, finalLatex: `\\text{deg}`, isExact: true, steps, concepts, warnings, graph: includeGraph ? buildNetworkGraphPayload(g, 'Vertex Degrees') : null };
  }

  if (fn === 'bfs' || fn === 'dfs') {
    const directed = parseBoolFlag(args[2]);
    const g = parseEdgeList(args[0], directed);
    const start = args[1] ? cleanToken(args[1]) : g.nodes[0];
    if (!g.adj.has(start)) throw new MathEngineError(`Start vertex "${start}" is not in the graph.`, 'INVALID_VERTEX');
    const visited = new Set<string>();
    const order: string[] = [];
    const treeEdges: Array<[string, string]> = [];

    if (fn === 'bfs') {
      const q: string[] = [start];
      visited.add(start);
      while (q.length) {
        const u = q.shift()!;
        order.push(u);
        for (const { to } of g.adj.get(u)!) {
          if (!visited.has(to)) {
            visited.add(to);
            treeEdges.push([u, to]);
            q.push(to);
          }
        }
      }
    } else {
      const dfs = (u: string) => {
        visited.add(u);
        order.push(u);
        for (const { to } of g.adj.get(u)!) {
          if (!visited.has(to)) {
            treeEdges.push([u, to]);
            dfs(to);
          }
        }
      };
      dfs(start);
    }

    const disp = order.join(' → ');
    steps.push({
      step: 1,
      title: `${fn.toUpperCase()} Traversal from ${start}`,
      rule: fn === 'bfs' ? 'Queue (FIFO) Level Order' : 'Stack / Recursion Depth-First',
      explanation: `Visited ${order.length}/${g.nodes.length} reachable vertex(es): ${disp}.`,
      expression: disp,
      latex: order.join(' \\to '),
    });
    return {
      problemTypeLabel: fn === 'bfs' ? 'Breadth-First Search' : 'Depth-First Search',
      finalAnswer: `[${order.join(', ')}]`,
      finalDisplay: disp,
      finalLatex: order.join(' \\to '),
      isExact: true,
      steps,
      concepts,
      warnings,
      graph: includeGraph ? buildNetworkGraphPayload(g, `${fn.toUpperCase()} from ${start}`, treeEdges, order) : null,
    };
  }

  if (fn === 'dijkstra' || fn === 'bellmanford') {
    const directed = parseBoolFlag(args[3]);
    const g = parseEdgeList(args[0], directed);
    if (fn === 'dijkstra' && g.edges.some((e) => e.w < 0)) {
      throw new MathEngineError('Dijkstra requires non-negative edge weights. Use bellmanford() for negative weights.', 'NEGATIVE_WEIGHT');
    }
    const start = args[1] ? cleanToken(args[1]) : g.nodes[0];
    const target = args[2] ? cleanToken(args[2]) : '';
    if (!g.adj.has(start)) throw new MathEngineError(`Start vertex "${start}" is not in the graph.`, 'INVALID_VERTEX');

    const dist = new Map<string, number>();
    const prev = new Map<string, string | null>();
    for (const n of g.nodes) {
      dist.set(n, Infinity);
      prev.set(n, null);
    }
    dist.set(start, 0);

    if (fn === 'dijkstra') {
      const done = new Set<string>();
      for (let iter = 0; iter < g.nodes.length; iter++) {
        let u: string | null = null;
        let best = Infinity;
        for (const n of g.nodes) {
          if (!done.has(n) && dist.get(n)! < best) {
            best = dist.get(n)!;
            u = n;
          }
        }
        if (u === null) break;
        done.add(u);
        for (const { to, w } of g.adj.get(u)!) {
          if (best + w < dist.get(to)!) {
            dist.set(to, best + w);
            prev.set(to, u);
          }
        }
      }
    } else {
      const relaxEdges = directed
        ? g.edges
        : [...g.edges, ...g.edges.map((e) => ({ u: e.v, v: e.u, w: e.w }))];
      for (let i = 0; i < g.nodes.length - 1; i++) {
        for (const e of relaxEdges) {
          if (dist.get(e.u)! + e.w < dist.get(e.v)!) {
            dist.set(e.v, dist.get(e.u)! + e.w);
            prev.set(e.v, e.u);
          }
        }
      }
      for (const e of relaxEdges) {
        if (dist.get(e.u)! + e.w < dist.get(e.v)!) {
          throw new MathEngineError('Graph contains a negative-weight cycle reachable from the source.', 'NEGATIVE_CYCLE');
        }
      }
    }

    const algoName = fn === 'dijkstra' ? 'Dijkstra' : 'Bellman-Ford';
    const tableStr = g.nodes.map((n) => `${n}: ${dist.get(n) === Infinity ? '∞' : dist.get(n)}`).join(', ');
    steps.push({ step: 1, title: `${algoName} Shortest Distances from ${start}`, rule: 'Edge Relaxation', explanation: tableStr, expression: tableStr, latex: `\\text{dist from ${start}}` });

    if (target && g.adj.has(target)) {
      const d = dist.get(target)!;
      if (d === Infinity) {
        return {
          problemTypeLabel: `${algoName} Shortest Path`,
          finalAnswer: 'No path',
          finalDisplay: `No path from ${start} to ${target}`,
          finalLatex: '\\text{No path}',
          isExact: true,
          steps,
          concepts,
          warnings,
          graph: includeGraph ? buildNetworkGraphPayload(g, `${algoName}: ${start} → ${target} (Unreachable)`) : null,
        };
      }
      const path: string[] = [];
      let cur: string | null = target;
      while (cur) {
        path.unshift(cur);
        cur = prev.get(cur) ?? null;
      }
      const hiEdges: Array<[string, string]> = [];
      for (let i = 0; i < path.length - 1; i++) hiEdges.push([path[i], path[i + 1]]);
      const disp = `${path.join(' → ')} (cost = ${d})`;
      steps.push({ step: 2, title: `Shortest Path to ${target}`, rule: 'Backtrack Predecessors', explanation: disp, expression: disp, latex: `${path.join(' \\to ')} \\; (\\text{cost } ${d})` });
      return {
        problemTypeLabel: `${algoName} Shortest Path`,
        finalAnswer: disp,
        finalDisplay: disp,
        finalLatex: `${path.join(' \\to ')} \\; (${d})`,
        isExact: true,
        steps,
        concepts,
        warnings,
        graph: includeGraph ? buildNetworkGraphPayload(g, `${algoName}: ${disp}`, hiEdges, path) : null,
      };
    }

    return {
      problemTypeLabel: `${algoName} Distances`,
      finalAnswer: tableStr,
      finalDisplay: tableStr,
      finalLatex: `\\text{${tableStr}}`,
      isExact: true,
      steps,
      concepts,
      warnings,
      graph: includeGraph ? buildNetworkGraphPayload(g, `${algoName} from ${start}`, [], [start]) : null,
    };
  }

  if (fn === 'kruskal' || fn === 'prim') {
    const g = parseEdgeList(args[0], false);
    const mst: Edge[] = [];
    let total = 0;

    if (fn === 'kruskal') {
      const sorted = [...g.edges].sort((a, b) => a.w - b.w);
      const dsu = new DisjointSet(g.nodes);
      for (const e of sorted) {
        if (dsu.union(e.u, e.v)) {
          mst.push(e);
          total += e.w;
        }
      }
    } else {
      const start = args[1] ? cleanToken(args[1]) : g.nodes[0];
      if (!g.adj.has(start)) throw new MathEngineError(`Start vertex "${start}" is not in the graph.`, 'INVALID_VERTEX');
      const inTree = new Set<string>([start]);
      while (inTree.size < g.nodes.length) {
        let bestEdge: Edge | null = null;
        for (const u of inTree) {
          for (const { to, w } of g.adj.get(u)!) {
            if (!inTree.has(to) && (!bestEdge || w < bestEdge.w)) {
              bestEdge = { u, v: to, w };
            }
          }
        }
        if (!bestEdge) break;
        inTree.add(bestEdge.v);
        mst.push(bestEdge);
        total += bestEdge.w;
      }
    }

    if (mst.length < g.nodes.length - 1) {
      warnings.push('Graph is disconnected; returned Minimum Spanning Forest.');
    }
    const edgeStr = mst.map((e) => `(${e.u}−${e.v}:${e.w})`).join(', ');
    const disp = `MST cost = ${total} | Edges: ${edgeStr}`;
    steps.push({
      step: 1,
      title: `${fn === 'kruskal' ? "Kruskal's" : "Prim's"} Minimum Spanning Tree`,
      rule: fn === 'kruskal' ? 'Sort Edges + Union-Find' : 'Greedy Cut Expansion',
      explanation: `Selected ${mst.length} edge(s) with total weight ${total}.`,
      expression: disp,
      latex: `\\text{cost} = ${total}`,
    });
    return {
      problemTypeLabel: `Minimum Spanning Tree (${fn === 'kruskal' ? 'Kruskal' : 'Prim'})`,
      finalAnswer: disp,
      finalDisplay: disp,
      finalLatex: `\\text{MST cost} = ${total}`,
      isExact: true,
      steps,
      concepts,
      warnings,
      graph: includeGraph
        ? buildNetworkGraphPayload(
            g,
            `${fn === 'kruskal' ? 'Kruskal' : 'Prim'} MST (cost = ${total})`,
            mst.map((e) => [e.u, e.v]),
            g.nodes
          )
        : null,
    };
  }

  if (fn === 'toposort') {
    const g = parseEdgeList(args[0], true);
    const inDeg = new Map<string, number>();
    for (const n of g.nodes) inDeg.set(n, 0);
    for (const e of g.edges) inDeg.set(e.v, (inDeg.get(e.v) ?? 0) + 1);
    const q = g.nodes.filter((n) => inDeg.get(n) === 0).sort();
    const order: string[] = [];
    while (q.length) {
      const u = q.shift()!;
      order.push(u);
      for (const { to } of g.adj.get(u)!) {
        const nd = (inDeg.get(to) ?? 1) - 1;
        inDeg.set(to, nd);
        if (nd === 0) q.push(to);
      }
      q.sort();
    }
    if (order.length !== g.nodes.length) {
      throw new MathEngineError('Graph contains a directed cycle; no topological ordering exists.', 'CYCLE_DETECTED');
    }
    const disp = order.join(' → ');
    steps.push({ step: 1, title: "Kahn's Topological Sort", rule: 'Zero In-Degree Queue', explanation: `Valid DAG ordering: ${disp}.`, expression: disp, latex: order.join(' \\to ') });
    return { problemTypeLabel: 'Topological Sort', finalAnswer: `[${order.join(', ')}]`, finalDisplay: disp, finalLatex: order.join(' \\to '), isExact: true, steps, concepts, warnings, graph: includeGraph ? buildNetworkGraphPayload(g, `Topological Order: ${disp}`, [], order) : null };
  }

  if (fn === 'connected') {
    const directed = parseBoolFlag(args[1]);
    const g = parseEdgeList(args[0], directed);
    const visited = new Set<string>();
    const components: string[][] = [];
    // For undirected, standard DFS. For directed, check weakly connected.
    const undAdj = new Map<string, string[]>();
    for (const n of g.nodes) undAdj.set(n, []);
    for (const e of g.edges) {
      undAdj.get(e.u)!.push(e.v);
      undAdj.get(e.v)!.push(e.u);
    }
    for (const n of g.nodes) {
      if (visited.has(n)) continue;
      const comp: string[] = [];
      const stack = [n];
      visited.add(n);
      while (stack.length) {
        const u = stack.pop()!;
        comp.push(u);
        for (const v of undAdj.get(u)!) {
          if (!visited.has(v)) {
            visited.add(v);
            stack.push(v);
          }
        }
      }
      components.push(comp.sort());
    }
    const isConn = components.length <= 1;
    const disp = isConn ? 'true (Connected)' : `false (${components.length} components: ${components.map((c) => `{${c.join(',')}}`).join(', ')})`;
    steps.push({ step: 1, title: 'Connectivity Analysis', rule: 'DFS Component Scan', explanation: disp, expression: disp, latex: isConn ? '\\text{true}' : '\\text{false}' });
    return { problemTypeLabel: 'Graph Connectivity', finalAnswer: isConn ? 'true' : 'false', finalDisplay: disp, finalLatex: isConn ? '\\text{true}' : '\\text{false}', isExact: true, steps, concepts, warnings, graph: includeGraph ? buildNetworkGraphPayload(g, `Connectivity: ${isConn ? 'Connected' : `${components.length} Components`}`) : null };
  }

  if (fn === 'hascycle') {
    const directed = parseBoolFlag(args[1]);
    const g = parseEdgeList(args[0], directed);
    let found = false;
    if (directed) {
      const state = new Map<string, number>(); // 0=unvisited,1=visiting,2=done
      const dfs = (u: string) => {
        state.set(u, 1);
        for (const { to } of g.adj.get(u)!) {
          const st = state.get(to) ?? 0;
          if (st === 1) {
            found = true;
            return;
          }
          if (st === 0) dfs(to);
        }
        state.set(u, 2);
      };
      for (const n of g.nodes) if ((state.get(n) ?? 0) === 0 && !found) dfs(n);
    } else {
      const dsu = new DisjointSet(g.nodes);
      for (const e of g.edges) {
        if (!dsu.union(e.u, e.v)) {
          found = true;
          break;
        }
      }
    }
    const disp = found ? 'true (Cycle detected)' : 'false (Acyclic)';
    steps.push({ step: 1, title: 'Cycle Detection', rule: directed ? '3-Color DFS' : 'Union-Find', explanation: disp, expression: disp, latex: found ? '\\text{true}' : '\\text{false}' });
    return { problemTypeLabel: 'Cycle Detection', finalAnswer: found ? 'true' : 'false', finalDisplay: disp, finalLatex: found ? '\\text{true}' : '\\text{false}', isExact: true, steps, concepts, warnings, graph: includeGraph ? buildNetworkGraphPayload(g, `Cycle Check: ${disp}`) : null };
  }

  if (fn === 'bipartite') {
    const g = parseEdgeList(args[0], false);
    const color = new Map<string, number>();
    let ok = true;
    for (const start of g.nodes) {
      if (color.has(start)) continue;
      color.set(start, 0);
      const q = [start];
      while (q.length && ok) {
        const u = q.shift()!;
        for (const { to } of g.adj.get(u)!) {
          if (!color.has(to)) {
            color.set(to, 1 - color.get(u)!);
            q.push(to);
          } else if (color.get(to) === color.get(u)) {
            ok = false;
            break;
          }
        }
      }
    }
    const setA = g.nodes.filter((n) => color.get(n) === 0);
    const setB = g.nodes.filter((n) => color.get(n) === 1);
    const disp = ok ? `true ({${setA.join(',')}} | {${setB.join(',')}})` : 'false (Contains odd cycle)';
    steps.push({ step: 1, title: '2-Coloring Bipartite Test', rule: 'BFS Bicoloring', explanation: disp, expression: disp, latex: ok ? '\\text{true}' : '\\text{false}' });
    return { problemTypeLabel: 'Bipartite Test', finalAnswer: ok ? 'true' : 'false', finalDisplay: disp, finalLatex: ok ? '\\text{true}' : '\\text{false}', isExact: true, steps, concepts, warnings, graph: includeGraph ? buildNetworkGraphPayload(g, `Bipartite: ${ok ? 'Yes' : 'No'}`, [], setA) : null };
  }

  throw new MathEngineError(`Unknown graph theory command "${fn}".`, 'UNKNOWN_COMMAND');
}
