import { toMathDisplay } from '../math_engine/normalizer';
import { formatUnitPretty, getUnitDefinition } from '../math_engine/units';
import { getCommandEditorTemplate } from '../math_engine/commandSymbols';

export const STRUCTURED_CLIPBOARD_PREFIX = 'MACTENSOR_STRUCTURED_V1:';

export interface TextNode {
  kind: 'text';
  id: string;
  text: string;
}

export interface SlotNode {
  kind: 'slot';
  id: string;
  children: Array<TextNode | TemplateNode>;
}

export type TemplateNode =
  | { kind: 'sqrt'; id: string; body: SlotNode }
  | { kind: 'nthroot'; id: string; index: SlotNode; body: SlotNode }
  | { kind: 'frac'; id: string; num: SlotNode; den: SlotNode }
  | { kind: 'pow'; id: string; base: SlotNode; exp: SlotNode }
  | { kind: 'sub'; id: string; base: SlotNode; sub: SlotNode }
  | { kind: 'abs'; id: string; body: SlotNode }
  | { kind: 'paren'; id: string; body: SlotNode }
  | { kind: 'func'; id: string; name: string; arg: SlotNode }
  | { kind: 'binom'; id: string; n: SlotNode; k: SlotNode }
  | { kind: 'logbase'; id: string; base: SlotNode; arg: SlotNode }
  | { kind: 'limit'; id: string; varSlot: SlotNode; toSlot: SlotNode; body: SlotNode; dir?: 'left' | 'right' | 'both' }
  | { kind: 'sum'; id: string; indexVar: SlotNode; start: SlotNode; end: SlotNode; body: SlotNode }
  | { kind: 'product'; id: string; indexVar: SlotNode; start: SlotNode; end: SlotNode; body: SlotNode }
  | { kind: 'integral'; id: string; body: SlotNode; varSlot: SlotNode }
  | { kind: 'def_integral'; id: string; lower: SlotNode; upper: SlotNode; body: SlotNode; varSlot: SlotNode }
  | { kind: 'dblint'; id: string; body: SlotNode; xLo: SlotNode; xHi: SlotNode; yLo: SlotNode; yHi: SlotNode }
  | { kind: 'tplint'; id: string; body: SlotNode; xLo: SlotNode; xHi: SlotNode; yLo: SlotNode; yHi: SlotNode; zLo: SlotNode; zHi: SlotNode }
  | { kind: 'lineint'; id: string; body: SlotNode; curve: SlotNode; tLo: SlotNode; tHi: SlotNode }
  | { kind: 'surfint'; id: string; body: SlotNode; surf: SlotNode; uLo: SlotNode; uHi: SlotNode; vLo: SlotNode; vHi: SlotNode }
  | { kind: 'deriv'; id: string; body: SlotNode; varSlot: SlotNode; isPartial?: boolean; order?: SlotNode }
  | { kind: 'vector_op'; id: string; op: 'grad' | 'div' | 'curl' | 'laplacian'; body: SlotNode; vars: SlotNode }
  | { kind: 'transform'; id: string; op: 'laplace' | 'invlaplace' | 'fourier' | 'invfourier'; body: SlotNode; fromVar: SlotNode; toVar: SlotNode }
  | { kind: 'matrix'; id: string; cells: SlotNode[][] }
  | { kind: 'vector'; id: string; cells: SlotNode[] }
  | { kind: 'unit'; id: string; unitId: string; label: string };

export interface CursorPos {
  slotId: string;
  textIndex: number;
  pos: number;
}

export interface EditorDocument {
  rootSlot: SlotNode;
  cursor: CursorPos;
}

let idSeq = 1;
export function nextNodeId(prefix = 'n'): string {
  idSeq += 1;
  return `${prefix}_${Date.now().toString(36)}_${idSeq}`;
}

export function makeTextNode(text = ''): TextNode {
  return { kind: 'text', id: nextNodeId('t'), text };
}

export function makeSlotNode(children?: Array<TextNode | TemplateNode>): SlotNode {
  return {
    kind: 'slot',
    id: nextNodeId('s'),
    children: children && children.length ? children : [makeTextNode('')],
  };
}

export function createInitialEditorDoc(initialText = ''): EditorDocument {
  const rootSlot = makeSlotNode([makeTextNode(initialText)]);
  return {
    rootSlot,
    cursor: { slotId: rootSlot.id, textIndex: 0, pos: initialText.length },
  };
}

export function cloneDoc(doc: EditorDocument): EditorDocument {
  return JSON.parse(JSON.stringify(doc)) as EditorDocument;
}

export function getChildSlots(node: TemplateNode): SlotNode[] {
  switch (node.kind) {
    case 'nthroot':
      return [node.index, node.body];
    case 'sqrt':
    case 'abs':
    case 'paren':
      return [node.body];
    case 'frac':
      return [node.num, node.den];
    case 'pow':
      return [node.base, node.exp];
    case 'sub':
      return [node.base, node.sub];
    case 'func':
      return [node.arg];
    case 'binom':
      return [node.n, node.k];
    case 'logbase':
      return [node.base, node.arg];
    case 'limit':
      return [node.varSlot, node.toSlot, node.body];
    case 'sum':
    case 'product':
      return [node.indexVar, node.start, node.end, node.body];
    case 'integral':
      return [node.body, node.varSlot];
    case 'def_integral':
      return [node.lower, node.upper, node.body, node.varSlot];
    case 'dblint':
      return [node.xLo, node.xHi, node.yLo, node.yHi, node.body];
    case 'tplint':
      return [node.xLo, node.xHi, node.yLo, node.yHi, node.zLo, node.zHi, node.body];
    case 'lineint':
      return [node.curve, node.tLo, node.tHi, node.body];
    case 'surfint':
      return [node.surf, node.uLo, node.uHi, node.vLo, node.vHi, node.body];
    case 'deriv':
      return node.order ? [node.order, node.body, node.varSlot] : [node.body, node.varSlot];
    case 'vector_op':
      return [node.body, node.vars];
    case 'transform':
      return [node.body, node.fromVar, node.toVar];
    case 'matrix':
      return node.cells.flat();
    case 'vector':
      return node.cells;
    case 'unit':
      return [];
  }
}

export function normalizeSlotChildren(slot: SlotNode): void {
  const merged: Array<TextNode | TemplateNode> = [];
  for (const ch of slot.children) {
    if (ch.kind === 'text') {
      const prev = merged[merged.length - 1];
      if (prev && prev.kind === 'text') {
        prev.text += ch.text;
      } else {
        merged.push(ch);
      }
    } else {
      if (!merged.length || merged[merged.length - 1].kind !== 'text') {
        merged.push(makeTextNode(''));
      }
      merged.push(ch);
    }
  }
  if (!merged.length || merged[merged.length - 1].kind !== 'text') {
    merged.push(makeTextNode(''));
  }
  slot.children = merged;
}

export function findSlotById(slot: SlotNode, targetId: string): SlotNode | null {
  if (slot.id === targetId) return slot;
  for (const ch of slot.children) {
    if (ch.kind === 'text') continue;
    for (const cs of getChildSlots(ch)) {
      const found = findSlotById(cs, targetId);
      if (found) return found;
    }
  }
  return null;
}

export function findParentTemplate(
  slot: SlotNode,
  targetSlotId: string
): { template: TemplateNode; parentSlot: SlotNode } | null {
  for (const ch of slot.children) {
    if (ch.kind === 'text') continue;
    const childSlots = getChildSlots(ch);
    if (childSlots.some((cs) => cs.id === targetSlotId)) {
      return { template: ch, parentSlot: slot };
    }
    for (const cs of childSlots) {
      const deeper = findParentTemplate(cs, targetSlotId);
      if (deeper) return deeper;
    }
  }
  return null;
}

export function slotHasContent(slot: SlotNode): boolean {
  return slot.children.some((ch) => (ch.kind === 'text' && ch.text.length > 0) || ch.kind !== 'text');
}

export function getAllCursorStops(slot: SlotNode, acc: CursorPos[] = []): CursorPos[] {
  normalizeSlotChildren(slot);
  slot.children.forEach((ch, idx) => {
    if (ch.kind === 'text') {
      for (let pos = 0; pos <= ch.text.length; pos++) {
        acc.push({ slotId: slot.id, textIndex: idx, pos });
      }
    } else {
      for (const cs of getChildSlots(ch)) {
        getAllCursorStops(cs, acc);
      }
    }
  });
  return acc;
}

export function clampCursorInDoc(doc: EditorDocument): void {
  const slot = findSlotById(doc.rootSlot, doc.cursor.slotId);
  if (!slot) {
    normalizeSlotChildren(doc.rootSlot);
    doc.cursor = { slotId: doc.rootSlot.id, textIndex: 0, pos: 0 };
    return;
  }
  normalizeSlotChildren(slot);
  const current = slot.children[doc.cursor.textIndex];
  if (!current || current.kind !== 'text') {
    const firstTextIdx = slot.children.findIndex((c) => c.kind === 'text');
    const txt = slot.children[firstTextIdx] as TextNode;
    doc.cursor = { slotId: slot.id, textIndex: firstTextIdx, pos: Math.min(doc.cursor.pos, txt.text.length) };
  } else {
    doc.cursor.pos = Math.max(0, Math.min(doc.cursor.pos, current.text.length));
  }
}

export function createTemplateNode(tpl: string, matrixRows = 2, matrixCols = 2): TemplateNode {
  switch (tpl) {
    case 'nthroot':
      return { kind: 'nthroot', id: nextNodeId('nrt'), index: makeSlotNode([makeTextNode('3')]), body: makeSlotNode() };
    case 'cbrt':
      return { kind: 'nthroot', id: nextNodeId('crt'), index: makeSlotNode([makeTextNode('3')]), body: makeSlotNode() };
    case 'sqrt':
      return { kind: 'sqrt', id: nextNodeId('rt'), body: makeSlotNode() };
    case 'frac':
      return { kind: 'frac', id: nextNodeId('fr'), num: makeSlotNode(), den: makeSlotNode() };
    case 'pow':
      return { kind: 'pow', id: nextNodeId('pw'), base: makeSlotNode(), exp: makeSlotNode() };
    case 'pow2':
      return { kind: 'pow', id: nextNodeId('pw'), base: makeSlotNode(), exp: makeSlotNode([makeTextNode('2')]) };
    case 'expx':
      return { kind: 'pow', id: nextNodeId('pw'), base: makeSlotNode([makeTextNode('e')]), exp: makeSlotNode() };
    case 'exp10':
      return { kind: 'pow', id: nextNodeId('pw'), base: makeSlotNode([makeTextNode('10')]), exp: makeSlotNode() };
    case 'sub':
      return { kind: 'sub', id: nextNodeId('sb'), base: makeSlotNode(), sub: makeSlotNode() };
    case 'abs':
      return { kind: 'abs', id: nextNodeId('ab'), body: makeSlotNode() };
    case 'paren':
      return { kind: 'paren', id: nextNodeId('pr'), body: makeSlotNode() };
    case 'binom':
      return { kind: 'binom', id: nextNodeId('bn'), n: makeSlotNode(), k: makeSlotNode() };
    case 'logbase':
      return { kind: 'logbase', id: nextNodeId('lg'), base: makeSlotNode([makeTextNode('2')]), arg: makeSlotNode() };
    case 'limit':
      return { kind: 'limit', id: nextNodeId('lm'), varSlot: makeSlotNode([makeTextNode('x')]), toSlot: makeSlotNode([makeTextNode('0')]), body: makeSlotNode() };
    case 'limit_right':
      return { kind: 'limit', id: nextNodeId('lmr'), varSlot: makeSlotNode([makeTextNode('x')]), toSlot: makeSlotNode([makeTextNode('0')]), body: makeSlotNode(), dir: 'right' };
    case 'limit_left':
      return { kind: 'limit', id: nextNodeId('lml'), varSlot: makeSlotNode([makeTextNode('x')]), toSlot: makeSlotNode([makeTextNode('0')]), body: makeSlotNode(), dir: 'left' };
    case 'sum':
      return { kind: 'sum', id: nextNodeId('sm'), indexVar: makeSlotNode([makeTextNode('n')]), start: makeSlotNode([makeTextNode('1')]), end: makeSlotNode([makeTextNode('5')]), body: makeSlotNode() };
    case 'sum_inf':
      return { kind: 'sum', id: nextNodeId('smi'), indexVar: makeSlotNode([makeTextNode('n')]), start: makeSlotNode([makeTextNode('1')]), end: makeSlotNode([makeTextNode('∞')]), body: makeSlotNode() };
    case 'product':
      return { kind: 'product', id: nextNodeId('pd'), indexVar: makeSlotNode([makeTextNode('n')]), start: makeSlotNode([makeTextNode('1')]), end: makeSlotNode([makeTextNode('5')]), body: makeSlotNode() };
    case 'prod_inf':
      return { kind: 'product', id: nextNodeId('pdi'), indexVar: makeSlotNode([makeTextNode('n')]), start: makeSlotNode([makeTextNode('1')]), end: makeSlotNode([makeTextNode('∞')]), body: makeSlotNode() };
    case 'integral':
      return { kind: 'integral', id: nextNodeId('in'), body: makeSlotNode(), varSlot: makeSlotNode([makeTextNode('x')]) };
    case 'def_integral':
      return { kind: 'def_integral', id: nextNodeId('din'), lower: makeSlotNode([makeTextNode('0')]), upper: makeSlotNode([makeTextNode('1')]), body: makeSlotNode(), varSlot: makeSlotNode([makeTextNode('x')]) };
    case 'dblint':
      return {
        kind: 'dblint',
        id: nextNodeId('dbl'),
        body: makeSlotNode(),
        xLo: makeSlotNode([makeTextNode('0')]),
        xHi: makeSlotNode([makeTextNode('1')]),
        yLo: makeSlotNode([makeTextNode('0')]),
        yHi: makeSlotNode([makeTextNode('1')]),
      };
    case 'tplint':
      return {
        kind: 'tplint',
        id: nextNodeId('tpl'),
        body: makeSlotNode(),
        xLo: makeSlotNode([makeTextNode('0')]),
        xHi: makeSlotNode([makeTextNode('1')]),
        yLo: makeSlotNode([makeTextNode('0')]),
        yHi: makeSlotNode([makeTextNode('1')]),
        zLo: makeSlotNode([makeTextNode('0')]),
        zHi: makeSlotNode([makeTextNode('1')]),
      };
    case 'lineint':
      return {
        kind: 'lineint',
        id: nextNodeId('lin'),
        body: makeSlotNode(),
        curve: makeSlotNode([makeTextNode('[cos(t), sin(t)]')]),
        tLo: makeSlotNode([makeTextNode('0')]),
        tHi: makeSlotNode([makeTextNode('2×π')]),
      };
    case 'surfint':
      return {
        kind: 'surfint',
        id: nextNodeId('srf'),
        body: makeSlotNode([makeTextNode('1')]),
        surf: makeSlotNode([makeTextNode('[u, v, u + v]')]),
        uLo: makeSlotNode([makeTextNode('0')]),
        uHi: makeSlotNode([makeTextNode('1')]),
        vLo: makeSlotNode([makeTextNode('0')]),
        vHi: makeSlotNode([makeTextNode('1')]),
      };
    case 'deriv':
      return { kind: 'deriv', id: nextNodeId('dv'), body: makeSlotNode(), varSlot: makeSlotNode([makeTextNode('x')]), isPartial: false };
    case 'nthderiv':
      return { kind: 'deriv', id: nextNodeId('ndv'), body: makeSlotNode(), varSlot: makeSlotNode([makeTextNode('x')]), isPartial: false, order: makeSlotNode([makeTextNode('2')]) };
    case 'partial_deriv':
      return { kind: 'deriv', id: nextNodeId('pdv'), body: makeSlotNode(), varSlot: makeSlotNode([makeTextNode('x')]), isPartial: true };
    case 'grad':
      return { kind: 'vector_op', id: nextNodeId('grd'), op: 'grad', body: makeSlotNode(), vars: makeSlotNode([makeTextNode('x, y, z')]) };
    case 'div':
    case 'divergence':
      return { kind: 'vector_op', id: nextNodeId('div'), op: 'div', body: makeSlotNode([makeTextNode('[, , ]')]), vars: makeSlotNode([makeTextNode('x, y, z')]) };
    case 'curl':
      return { kind: 'vector_op', id: nextNodeId('crl'), op: 'curl', body: makeSlotNode([makeTextNode('[, , ]')]), vars: makeSlotNode([makeTextNode('x, y, z')]) };
    case 'laplacian':
      return { kind: 'vector_op', id: nextNodeId('lpl'), op: 'laplacian', body: makeSlotNode(), vars: makeSlotNode([makeTextNode('x, y, z')]) };
    case 'laplace':
      return { kind: 'transform', id: nextNodeId('lp'), op: 'laplace', body: makeSlotNode(), fromVar: makeSlotNode([makeTextNode('t')]), toVar: makeSlotNode([makeTextNode('s')]) };
    case 'invlaplace':
      return { kind: 'transform', id: nextNodeId('ilp'), op: 'invlaplace', body: makeSlotNode(), fromVar: makeSlotNode([makeTextNode('s')]), toVar: makeSlotNode([makeTextNode('t')]) };
    case 'fourier':
      return { kind: 'transform', id: nextNodeId('frt'), op: 'fourier', body: makeSlotNode(), fromVar: makeSlotNode([makeTextNode('t')]), toVar: makeSlotNode([makeTextNode('w')]) };
    case 'invfourier':
      return { kind: 'transform', id: nextNodeId('ifrt'), op: 'invfourier', body: makeSlotNode(), fromVar: makeSlotNode([makeTextNode('w')]), toVar: makeSlotNode([makeTextNode('t')]) };
    case 'vec2':
      return { kind: 'vector', id: nextNodeId('vc2'), cells: [makeSlotNode(), makeSlotNode()] };
    case 'vec3':
      return { kind: 'vector', id: nextNodeId('vc3'), cells: [makeSlotNode(), makeSlotNode(), makeSlotNode()] };
    case 'mat2':
      return {
        kind: 'matrix',
        id: nextNodeId('m2'),
        cells: [
          [makeSlotNode(), makeSlotNode()],
          [makeSlotNode(), makeSlotNode()],
        ],
      };
    case 'mat3':
      return {
        kind: 'matrix',
        id: nextNodeId('m3'),
        cells: Array.from({ length: 3 }, () => Array.from({ length: 3 }, () => makeSlotNode())),
      };
    case 'mat_custom':
      return {
        kind: 'matrix',
        id: nextNodeId('mc'),
        cells: Array.from({ length: Math.max(1, Math.min(6, matrixRows)) }, () =>
          Array.from({ length: Math.max(1, Math.min(6, matrixCols)) }, () => makeSlotNode())
        ),
      };
    default: {
      if (tpl === 'func_f') {
        return { kind: 'func', id: nextNodeId('fn'), name: 'f', arg: makeSlotNode([makeTextNode('x')]) };
      }
      const fnNameMap: Record<string, string> = {
        asin: 'arcsin',
        acos: 'arccos',
        atan: 'arctan',
      };
      return { kind: 'func', id: nextNodeId('fn'), name: fnNameMap[tpl] || tpl, arg: makeSlotNode() };
    }
  }
}

export function insertTextInDoc(doc: EditorDocument, text: string): EditorDocument {
  const next = cloneDoc(doc);
  clampCursorInDoc(next);
  const slot = findSlotById(next.rootSlot, next.cursor.slotId);
  if (!slot) return next;
  const txtNode = slot.children[next.cursor.textIndex] as TextNode;
  const before = txtNode.text.slice(0, next.cursor.pos);
  const after = txtNode.text.slice(next.cursor.pos);
  txtNode.text = before + text + after;
  next.cursor.pos = before.length + text.length;
  return next;
}

export function insertUnitInDoc(doc: EditorDocument, unitId: string, label?: string): EditorDocument {
  const next = cloneDoc(doc);
  clampCursorInDoc(next);
  const slot = findSlotById(next.rootSlot, next.cursor.slotId);
  if (!slot) return next;
  const txtNode = slot.children[next.cursor.textIndex] as TextNode;
  const before = txtNode.text.slice(0, next.cursor.pos);
  const after = txtNode.text.slice(next.cursor.pos);
  const unitNode: TemplateNode = {
    kind: 'unit',
    id: nextNodeId('un'),
    unitId,
    label: label || formatUnitPretty(unitId),
  };
  txtNode.text = before;
  slot.children.splice(next.cursor.textIndex + 1, 0, unitNode, makeTextNode(after));
  normalizeSlotChildren(slot);
  const insertedIdx = slot.children.findIndex((c) => c.id === unitNode.id);
  const afterIdx = insertedIdx >= 0 ? insertedIdx + 1 : next.cursor.textIndex + 2;
  next.cursor = { slotId: slot.id, textIndex: afterIdx, pos: 0 };
  return next;
}

// Only single-argument math functions (plus vec, which auto-steps on comma) auto-upgrade
// when typing '(' directly. Multi-argument commands stay clean typed text so their
// typed arguments never duplicate default template slots; toolbar/keyboard buttons
// still insert the rich visual templates via insertTemplateInDoc.
const KEYWORD_FUNCTIONS = new Set([
  'sqrt', 'cbrt', 'abs', 'sin', 'cos', 'tan', 'cot', 'sec', 'csc',
  'asin', 'acos', 'atan', 'arcsin', 'arccos', 'arctan',
  'sinh', 'cosh', 'tanh', 'ln', 'log', 'floor', 'ceil', 'vec',
]);

const SYMBOL_WORDS: Record<string, string> = {
  pi: 'π',
  theta: 'θ',
  alpha: 'α',
  beta: 'β',
  gamma: 'γ',
  Delta: 'Δ',
  oo: '∞',
  inf: '∞',
  infinity: '∞',
};

function sanitizeDisplayChars(raw: string): string {
  return raw
    .replace(/<=/g, '≤')
    .replace(/>=/g, '≥')
    .replace(/!=/g, '≠')
    .replace(/\*/g, '×')
    .replace(/−|-/g, '−')
    .replace(/\//g, '÷')
    .replace(/\bpi\b/gi, 'π')
    .replace(/\btheta\b/gi, 'θ')
    .replace(/\balpha\b/gi, 'α')
    .replace(/\bbeta\b/gi, 'β')
    .replace(/\bgamma\b/gi, 'γ')
    .replace(/\b(?:oo|Infinity)\b/g, '∞');
}

export function insertSmartTextInDoc(doc: EditorDocument, rawInput: string): EditorDocument {
  if (!rawInput) return doc;

  // Multi-character inputs (pasted math expressions or toolbar inserts like ', ', '; ', ' · ', ' | ')
  if (rawInput.length > 1) {
    // Keep simple punctuation/operator snippets verbatim
    if (/^[\s,;.|·×÷−+]+$/.test(rawInput)) {
      return insertTextInDoc(doc, rawInput);
    }
    const next = cloneDoc(doc);
    clampCursorInDoc(next);
    const slot = findSlotById(next.rootSlot, next.cursor.slotId);
    if (!slot) return next;
    const isEmptyRoot =
      next.rootSlot.id === slot.id &&
      slot.children.length === 1 &&
      slot.children[0].kind === 'text' &&
      slot.children[0].text === '';
    if (isEmptyRoot) {
      return parseExpressionToEditorDoc(rawInput);
    }
    return insertTextInDoc(next, sanitizeDisplayChars(rawInput));
  }

  const ch = rawInput;
  const next = cloneDoc(doc);
  clampCursorInDoc(next);
  const slot = findSlotById(next.rootSlot, next.cursor.slotId);
  if (!slot) return next;
  const txtNode = slot.children[next.cursor.textIndex] as TextNode;
  let before = txtNode.text.slice(0, next.cursor.pos);
  const after = txtNode.text.slice(next.cursor.pos);

  // Compound comparison operators: <= -> ≤, >= -> ≥, != -> ≠
  if (ch === '=') {
    if (before.endsWith('<')) {
      txtNode.text = before.slice(0, -1) + '≤' + after;
      next.cursor.pos = before.length;
      return next;
    }
    if (before.endsWith('>')) {
      txtNode.text = before.slice(0, -1) + '≥' + after;
      next.cursor.pos = before.length;
      return next;
    }
    if (before.endsWith('!')) {
      txtNode.text = before.slice(0, -1) + '≠' + after;
      next.cursor.pos = before.length;
      return next;
    }
  }

  // Typing '(' right after a known math keyword upgrades it into a visual template
  if (ch === '(') {
    const fnMatch = before.match(/([A-Za-z]+)$/);
    if (fnMatch) {
      const word = fnMatch[1].toLowerCase();
      if (KEYWORD_FUNCTIONS.has(word)) {
        txtNode.text = before.slice(0, before.length - fnMatch[1].length) + after;
        next.cursor.pos = before.length - fnMatch[1].length;
        const aliasMap: Record<string, string> = {
          vec: 'vec2',
          derivative: 'deriv',
          diff: 'deriv',
          partial: 'partial_deriv',
          inverselaplace: 'invlaplace',
          inversefourier: 'invfourier',
          sum: 'sum_inf',
          product: 'prod_inf',
        };
        return insertTemplateInDoc(next, aliasMap[word] || word);
      }
    }
  }

  // Typing '/' converts trailing operand (or preceding template) into a stacked fraction
  if (ch === '/') {
    const trailingToken = before.match(/([A-Za-z0-9πθαβγΔ∞.]+)$/);
    if (trailingToken) {
      const token = trailingToken[1];
      const prefix = before.slice(0, before.length - token.length);
      txtNode.text = prefix;
      const fracNode: TemplateNode = {
        kind: 'frac',
        id: nextNodeId('fr'),
        num: makeSlotNode([makeTextNode(token)]),
        den: makeSlotNode(),
      };
      slot.children.splice(next.cursor.textIndex + 1, 0, fracNode, makeTextNode(after));
      normalizeSlotChildren(slot);
      next.cursor = { slotId: fracNode.den.id, textIndex: 0, pos: 0 };
      return next;
    }
    if (!before && next.cursor.textIndex > 0 && slot.children[next.cursor.textIndex - 1]?.kind !== 'text') {
      const prevTpl = slot.children[next.cursor.textIndex - 1] as TemplateNode;
      const numChildren: Array<TextNode | TemplateNode> = [];
      let removeCount = 1;
      let startIdx = next.cursor.textIndex - 1;
      if (prevTpl.kind === 'unit' && startIdx > 0 && slot.children[startIdx - 1]?.kind === 'text') {
        const leftTxt = slot.children[startIdx - 1] as TextNode;
        const mNum = leftTxt.text.match(/([0-9.]+\s*)$/);
        if (mNum) {
          leftTxt.text = leftTxt.text.slice(0, leftTxt.text.length - mNum[1].length);
          numChildren.push(makeTextNode(mNum[1].trim()));
        }
      }
      numChildren.push(prevTpl);
      const numSlot = makeSlotNode(numChildren);
      normalizeSlotChildren(numSlot);
      const fracNode: TemplateNode = {
        kind: 'frac',
        id: nextNodeId('fr'),
        num: numSlot,
        den: makeSlotNode(),
      };
      slot.children.splice(startIdx, removeCount, fracNode);
      txtNode.text = after;
      normalizeSlotChildren(slot);
      next.cursor = { slotId: fracNode.den.id, textIndex: 0, pos: 0 };
      return next;
    }
    // No preceding operand (e.g. slot start or after space/operator): keep literal '/'
    // so command prefixes like `/cmd` work naturally. Clicking □/□ inserts an empty fraction.
    txtNode.text = before + '/' + after;
    next.cursor.pos = before.length + 1;
    return next;
  }

  // Convert standalone trailing symbol words (pi, theta, alpha, oo...) on delimiter
  if (!/[A-Za-z0-9_]/.test(ch)) {
    const wordMatch = before.match(/(?:^|[^A-Za-z_])([A-Za-z]+)$/);
    if (wordMatch) {
      const word = wordMatch[1];
      const mapped = SYMBOL_WORDS[word] ?? SYMBOL_WORDS[word.toLowerCase()];
      if (mapped) {
        before = before.slice(0, before.length - word.length) + mapped;
      }
    }
  }

  const mappedChar =
    ch === '*' ? '×' : ch === '-' ? '−' : ch;
  txtNode.text = before + mappedChar + after;
  next.cursor.pos = before.length + mappedChar.length;
  return next;
}

export function insertTemplateInDoc(
  doc: EditorDocument,
  tplName: string,
  matrixRows = 2,
  matrixCols = 2
): EditorDocument {
  const next = cloneDoc(doc);
  clampCursorInDoc(next);
  const slot = findSlotById(next.rootSlot, next.cursor.slotId);
  if (!slot) return next;

  const tplNode = createTemplateNode(tplName, matrixRows, matrixCols);
  const txtNode = slot.children[next.cursor.textIndex] as TextNode;
  const before = txtNode.text.slice(0, next.cursor.pos);
  const after = txtNode.text.slice(next.cursor.pos);

  // Smart wrapping: if user just typed `x`, `(e)`, `(x + 2)`, or inserted a unit/paren/func/frac/sqrt/abs
  // and presses `□²` or `□ⁿ` or `^`, wrap that operand inside `base` if base is empty!
  // For `2x` + `^`, wrap only `x` so `2x^2` becomes `2(x)^2`, never `(2x)^2`.
  let insertOffset = 0;
  if ((tplNode.kind === 'pow' || tplNode.kind === 'sub') && !slotHasContent(tplNode.base)) {
    const prevNode = !before && next.cursor.textIndex > 0 ? slot.children[next.cursor.textIndex - 1] : null;
    if (
      prevNode &&
      (prevNode.kind === 'unit' ||
        prevNode.kind === 'paren' ||
        prevNode.kind === 'func' ||
        prevNode.kind === 'frac' ||
        prevNode.kind === 'sqrt' ||
        prevNode.kind === 'nthroot' ||
        prevNode.kind === 'abs' ||
        prevNode.kind === 'logbase')
    ) {
      tplNode.base = makeSlotNode([prevNode as TemplateNode]);
      normalizeSlotChildren(tplNode.base);
      slot.children.splice(next.cursor.textIndex - 1, 1);
      insertOffset = -1;
      txtNode.text = before;
    } else if (before.endsWith(')')) {
      // Find matching '(' for the trailing ')' in `before`
      let depth = 0;
      let openIdx = -1;
      for (let i = before.length - 1; i >= 0; i--) {
        if (before[i] === ')') depth++;
        else if (before[i] === '(') {
          depth--;
          if (depth === 0) {
            openIdx = i;
            break;
          }
        }
      }
      if (openIdx >= 0) {
        // Include preceding function name if e.g. `sin(x)^2`
        const prefixBeforeParen = before.slice(0, openIdx);
        const fnCallMatch = prefixBeforeParen.match(/([A-Za-z]+)$/);
        const startIdx =
          fnCallMatch &&
          /^(sin|cos|tan|cot|sec|csc|asin|acos|atan|arcsin|arccos|arctan|sinh|cosh|tanh|ln|log|exp|sqrt|cbrt|abs)$/i.test(
            fnCallMatch[1]
          )
            ? openIdx - fnCallMatch[1].length
            : openIdx;
        const wrapped = before.slice(startIdx);
        txtNode.text = before.slice(0, startIdx);
        tplNode.base = makeSlotNode([makeTextNode(wrapped)]);
      } else {
        txtNode.text = before;
      }
    } else {
      const digitVarMatch = before.match(/^([\s\S]*?[0-9])([A-Za-zπθαβγΔ∞]+)$/);
      if (digitVarMatch) {
        txtNode.text = digitVarMatch[1];
        tplNode.base = makeSlotNode([makeTextNode(digitVarMatch[2])]);
      } else {
        const trailingMatch = before.match(/([A-Za-zπθαβγΔ∞]+|[0-9]+)$/);
        if (trailingMatch) {
          const token = trailingMatch[1];
          txtNode.text = before.slice(0, before.length - token.length);
          tplNode.base = makeSlotNode([makeTextNode(token)]);
        } else {
          txtNode.text = before;
        }
      }
    }
  } else {
    txtNode.text = before;
  }

  slot.children.splice(next.cursor.textIndex + insertOffset + 1, 0, tplNode, makeTextNode(after));
  normalizeSlotChildren(slot);

  const slots = getChildSlots(tplNode);
  let entrySlot: SlotNode | undefined = slots[0];
  if (tplNode.kind === 'pow' && slotHasContent(tplNode.base)) entrySlot = tplNode.exp;
  else if (tplNode.kind === 'sub' && slotHasContent(tplNode.base)) entrySlot = tplNode.sub;
  else if (tplNode.kind === 'limit') entrySlot = tplNode.body;
  else if (tplNode.kind === 'sum' || tplNode.kind === 'product') entrySlot = tplNode.body;
  else if (
    tplNode.kind === 'integral' ||
    tplNode.kind === 'def_integral' ||
    tplNode.kind === 'dblint' ||
    tplNode.kind === 'tplint' ||
    tplNode.kind === 'lineint' ||
    tplNode.kind === 'deriv' ||
    tplNode.kind === 'vector_op' ||
    tplNode.kind === 'transform'
  ) {
    entrySlot = tplNode.body;
  } else if (tplNode.kind === 'surfint') {
    entrySlot = tplNode.surf;
  } else if (tplNode.kind === 'logbase') entrySlot = tplNode.arg;
  else if (tplNode.kind === 'nthroot') entrySlot = tplNode.body;

  if (entrySlot) {
    normalizeSlotChildren(entrySlot);
    const firstTxtIdx = entrySlot.children.findIndex((c) => c.kind === 'text');
    const tNode = entrySlot.children[firstTxtIdx] as TextNode;
    next.cursor = { slotId: entrySlot.id, textIndex: firstTxtIdx, pos: tNode.text.length };
  }
  return next;
}

/**
 * Unified command insertion path shared by Math Keyboard, Commands Library,
 * Header Search, and `/cmd` Palette. Inserts a structured visual TemplateNode
 * whenever the command has one in commandSymbols.ts, otherwise falls back to
 * clean readable text insertion with cursor positioning.
 */
export function insertCommandTemplateInDoc(
  doc: EditorDocument,
  commandName: string,
  fallbackTemplate?: string,
  cursorOffsetFromEnd = 1
): EditorDocument {
  const tplKey = getCommandEditorTemplate(commandName);
  if (tplKey) {
    return insertTemplateInDoc(doc, tplKey);
  }
  if (!fallbackTemplate) {
    return insertTemplateInDoc(doc, commandName);
  }
  let next = insertTextInDoc(doc, fallbackTemplate);
  for (let i = 0; i < cursorOffsetFromEnd; i++) {
    next = moveCursorInDoc(next, -1);
  }
  return next;
}

export function moveCursorInDoc(doc: EditorDocument, delta: number): EditorDocument {
  const next = cloneDoc(doc);
  clampCursorInDoc(next);
  const stops = getAllCursorStops(next.rootSlot);
  if (!stops.length) return next;
  const idx = stops.findIndex(
    (s) => s.slotId === next.cursor.slotId && s.textIndex === next.cursor.textIndex && s.pos === next.cursor.pos
  );
  const nextIdx = idx < 0 ? 0 : Math.max(0, Math.min(stops.length - 1, idx + delta));
  next.cursor = { ...stops[nextIdx] };
  return next;
}

export function stepOutInDoc(doc: EditorDocument): EditorDocument {
  // Move cursor forward stop-by-stop across every character and into/out of template slots
  return moveCursorInDoc(doc, 1);
}

function hasZeroUnclosedParens(slot: SlotNode): boolean {
  let depth = 0;
  for (const ch of slot.children) {
    if (ch.kind !== 'text') continue;
    for (const c of ch.text) {
      if (c === '(' || c === '[' || c === '{') depth += 1;
      else if (c === ')' || c === ']' || c === '}') depth = Math.max(0, depth - 1);
    }
  }
  return depth === 0;
}

export function shouldAutoStepOutOnKey(doc: EditorDocument, key: string): { stepOut: boolean; consumeKey: boolean } {
  const parent = findParentTemplate(doc.rootSlot, doc.cursor.slotId);
  if (!parent) return { stepOut: false, consumeKey: false };
  const slot = findSlotById(doc.rootSlot, doc.cursor.slotId);
  if (!slot) return { stepOut: false, consumeKey: false };

  const isAtLastNode = doc.cursor.textIndex === slot.children.length - 1;
  const curNode = slot.children[doc.cursor.textIndex];
  const isAtEnd = isAtLastNode && curNode?.kind === 'text' && doc.cursor.pos >= curNode.text.length;

  if (key === ',' && isAtEnd && parent.template.kind === 'vector') {
    const childSlots = getChildSlots(parent.template);
    const idx = childSlots.findIndex((cs) => cs.id === slot.id);
    if (idx >= 0 && idx < childSlots.length - 1 && hasZeroUnclosedParens(slot)) {
      return { stepOut: true, consumeKey: true };
    }
  }

  if (key === ')' && isAtEnd) {
    const tplKind = parent.template.kind;
    if (
      tplKind === 'func' ||
      tplKind === 'abs' ||
      tplKind === 'sqrt' ||
      tplKind === 'paren' ||
      tplKind === 'vector' ||
      tplKind === 'nthroot' ||
      tplKind === 'logbase'
    ) {
      const childSlots = getChildSlots(parent.template);
      const isLastSlot = childSlots[childSlots.length - 1]?.id === slot.id;
      if (isLastSlot && hasZeroUnclosedParens(slot)) {
        return { stepOut: true, consumeKey: true };
      }
    }
  }

  const isFracDen = parent.template.kind === 'frac' && parent.template.den.id === doc.cursor.slotId;
  if (isFracDen && slotHasContent(slot) && isAtEnd && hasZeroUnclosedParens(slot)) {
    if (key === ',' || key === ')' || key === ']' || key === '=' || key === '+' || key === '-' || key === '−' || key === ' ') {
      return { stepOut: true, consumeKey: key === ' ' };
    }
  }

  const isPowOrSubTail =
    (parent.template.kind === 'pow' && parent.template.exp.id === doc.cursor.slotId) ||
    (parent.template.kind === 'sub' && parent.template.sub.id === doc.cursor.slotId);
  if (!isPowOrSubTail) return { stepOut: false, consumeKey: false };
  if (!slotHasContent(slot)) return { stepOut: false, consumeKey: false };
  if (!isAtEnd) return { stepOut: false, consumeKey: false };

  if (key === ' ' || key === '=') {
    return { stepOut: true, consumeKey: key === ' ' };
  }
  if ((key === '+' || key === '-' || key === '−' || key === '*' || key === '×' || key === ',' || key === ')' || key === ']' || key === '/') && hasZeroUnclosedParens(slot)) {
    return { stepOut: true, consumeKey: false };
  }
  return { stepOut: false, consumeKey: false };
}

export function backspaceInDoc(doc: EditorDocument): EditorDocument {
  const next = cloneDoc(doc);
  clampCursorInDoc(next);
  const slot = findSlotById(next.rootSlot, next.cursor.slotId);
  if (!slot) return next;
  const txtNode = slot.children[next.cursor.textIndex] as TextNode;
  if (next.cursor.pos > 0) {
    txtNode.text = txtNode.text.slice(0, next.cursor.pos - 1) + txtNode.text.slice(next.cursor.pos);
    next.cursor.pos -= 1;
    return next;
  }
  if (next.cursor.textIndex > 0 && slot.children[next.cursor.textIndex - 1]?.kind !== 'text') {
    const prevTplIdx = next.cursor.textIndex - 1;
    const prevTextIdx = Math.max(0, next.cursor.textIndex - 2);
    slot.children.splice(prevTplIdx, 1);
    normalizeSlotChildren(slot);
    const prevTxt = slot.children[prevTextIdx] as TextNode;
    next.cursor = { slotId: slot.id, textIndex: prevTextIdx, pos: prevTxt.text.length };
    return next;
  }
  const parent = findParentTemplate(next.rootSlot, next.cursor.slotId);
  if (parent) {
    normalizeSlotChildren(parent.parentSlot);
    const tplIdx = parent.parentSlot.children.findIndex((c) => c.id === parent.template.id);
    if (tplIdx > 0 && parent.parentSlot.children[tplIdx - 1].kind === 'text') {
      const leftTxt = parent.parentSlot.children[tplIdx - 1] as TextNode;
      next.cursor = { slotId: parent.parentSlot.id, textIndex: tplIdx - 1, pos: leftTxt.text.length };
      return next;
    }
  }
  return next;
}

function replaceSymbolsForSolver(s: string): string {
  return (s || '')
    .replace(/π/g, 'pi')
    .replace(/θ/g, 'theta')
    .replace(/α/g, 'alpha')
    .replace(/β/g, 'beta')
    .replace(/γ/g, 'gamma')
    .replace(/Δ/g, 'Delta')
    .replace(/∞/g, 'oo')
    .replace(/×/g, '*')
    .replace(/·/g, '*')
    .replace(/−/g, '-')
    .replace(/÷/g, '/')
    .replace(/≤/g, '<=')
    .replace(/≥/g, '>=')
    .replace(/≠/g, '!=')
    .replace(/⟨/g, '<')
    .replace(/⟩/g, '>');
}

export function slotToSolverExpression(slot: SlotNode): string {
  normalizeSlotChildren(slot);
  return slot.children
    .map((ch) => {
      if (ch.kind === 'text') return replaceSymbolsForSolver(ch.text);
      switch (ch.kind) {
        case 'nthroot': {
          const idx = slotToSolverExpression(ch.index).trim();
          const body = slotToSolverExpression(ch.body).trim();
          if (!body) return '';
          if (idx === '3') return `cbrt(${body})`;
          return idx ? `root(${body}, ${idx})` : `sqrt(${body})`;
        }
        case 'sqrt': {
          const b = slotToSolverExpression(ch.body).trim();
          return b ? `sqrt(${b})` : '';
        }
        case 'frac':
          return `(${slotToSolverExpression(ch.num).trim() || '0'})/(${slotToSolverExpression(ch.den).trim() || '1'})`;
        case 'pow': {
          const wrapsInOuterParens = (s: string): boolean => {
            if (!(s.startsWith('(') && s.endsWith(')'))) return false;
            let depth = 0;
            for (let i = 0; i < s.length; i++) {
              if (s[i] === '(') depth++;
              else if (s[i] === ')') {
                depth--;
                if (depth === 0 && i < s.length - 1) return false;
              }
            }
            return true;
          };
          const rawBase = slotToSolverExpression(ch.base).trim() || 'x';
          const wrappedBase = wrapsInOuterParens(rawBase) ? rawBase : `(${rawBase})`;
          const rawExp = slotToSolverExpression(ch.exp).trim() || '1';
          const wrappedExp = wrapsInOuterParens(rawExp) ? rawExp : `(${rawExp})`;
          return `${wrappedBase}^${wrappedExp}`;
        }
        case 'sub':
          return `${slotToSolverExpression(ch.base).trim() || 'x'}_${slotToSolverExpression(ch.sub).trim() || '0'}`;
        case 'abs': {
          const b = slotToSolverExpression(ch.body).trim();
          return b ? `abs(${b})` : '';
        }
        case 'paren':
          return `(${slotToSolverExpression(ch.body).trim()})`;
        case 'func': {
          const solverName =
            ch.name === 'arcsin' ? 'asin' : ch.name === 'arccos' ? 'acos' : ch.name === 'arctan' ? 'atan' : ch.name;
          return `${solverName}(${slotToSolverExpression(ch.arg).trim()})`;
        }
        case 'binom': {
          const n = slotToSolverExpression(ch.n).trim();
          const k = slotToSolverExpression(ch.k).trim();
          return n && k ? `binomial(${n}, ${k})` : '';
        }
        case 'logbase': {
          const base = slotToSolverExpression(ch.base).trim();
          const arg = slotToSolverExpression(ch.arg).trim();
          return arg ? `log(${arg}, ${base || '10'})` : '';
        }
        case 'limit': {
          const dirSuffix = ch.dir === 'left' || ch.dir === 'right' ? `, ${ch.dir}` : '';
          return `Limit(${slotToSolverExpression(ch.body).trim() || '0'}, ${slotToSolverExpression(ch.varSlot).trim() || 'x'}, ${slotToSolverExpression(ch.toSlot).trim() || '0'}${dirSuffix})`;
        }
        case 'sum':
          return `Sum(${slotToSolverExpression(ch.body).trim() || '0'}, (${slotToSolverExpression(ch.indexVar).trim() || 'n'}, ${slotToSolverExpression(ch.start).trim() || '1'}, ${slotToSolverExpression(ch.end).trim() || '5'}))`;
        case 'product':
          return `Product(${slotToSolverExpression(ch.body).trim() || '1'}, (${slotToSolverExpression(ch.indexVar).trim() || 'n'}, ${slotToSolverExpression(ch.start).trim() || '1'}, ${slotToSolverExpression(ch.end).trim() || '5'}))`;
        case 'integral':
          return `Integral(${slotToSolverExpression(ch.body).trim() || '0'}, ${slotToSolverExpression(ch.varSlot).trim() || 'x'})`;
        case 'def_integral':
          return `Integral(${slotToSolverExpression(ch.body).trim() || '0'}, (${slotToSolverExpression(ch.varSlot).trim() || 'x'}, ${slotToSolverExpression(ch.lower).trim() || '0'}, ${slotToSolverExpression(ch.upper).trim() || '1'}))`;
        case 'dblint':
          return `dblint(${slotToSolverExpression(ch.body).trim() || '0'}, ${slotToSolverExpression(ch.xLo).trim() || '0'}, ${slotToSolverExpression(ch.xHi).trim() || '1'}, ${slotToSolverExpression(ch.yLo).trim() || '0'}, ${slotToSolverExpression(ch.yHi).trim() || '1'})`;
        case 'tplint':
          return `tplint(${slotToSolverExpression(ch.body).trim() || '0'}, ${slotToSolverExpression(ch.xLo).trim() || '0'}, ${slotToSolverExpression(ch.xHi).trim() || '1'}, ${slotToSolverExpression(ch.yLo).trim() || '0'}, ${slotToSolverExpression(ch.yHi).trim() || '1'}, ${slotToSolverExpression(ch.zLo).trim() || '0'}, ${slotToSolverExpression(ch.zHi).trim() || '1'})`;
        case 'lineint':
          return `lineint(${slotToSolverExpression(ch.body).trim() || '0'}, ${slotToSolverExpression(ch.curve).trim() || '[cos(t), sin(t)]'}, ${slotToSolverExpression(ch.tLo).trim() || '0'}, ${slotToSolverExpression(ch.tHi).trim() || '2*pi'})`;
        case 'surfint':
          return `surfint(${slotToSolverExpression(ch.body).trim() || '1'}, ${slotToSolverExpression(ch.surf).trim() || '[u, v, u + v]'}, ${slotToSolverExpression(ch.uLo).trim() || '0'}, ${slotToSolverExpression(ch.uHi).trim() || '1'}, ${slotToSolverExpression(ch.vLo).trim() || '0'}, ${slotToSolverExpression(ch.vHi).trim() || '1'})`;
        case 'deriv': {
          const body = slotToSolverExpression(ch.body).trim() || '0';
          const v = slotToSolverExpression(ch.varSlot).trim() || 'x';
          const ord = ch.order ? slotToSolverExpression(ch.order).trim() : '';
          if (ord && ord !== '1') {
            return `nthderiv(${body}, ${v}, ${ord})`;
          }
          return `Derivative(${body}, ${v})`;
        }
        case 'vector_op': {
          const rawBody = slotToSolverExpression(ch.body).trim() || (ch.op === 'div' || ch.op === 'curl' ? '[0, 0, 0]' : '0');
          const rawVars = slotToSolverExpression(ch.vars).trim() || 'x, y, z';
          const varsList = rawVars.startsWith('[') && rawVars.endsWith(']') ? rawVars : `[${rawVars}]`;
          const fnName = ch.op === 'div' ? 'divergence' : ch.op;
          return `${fnName}(${rawBody}, ${varsList})`;
        }
        case 'transform': {
          const fnMap = {
            laplace: 'Laplace',
            invlaplace: 'InverseLaplace',
            fourier: 'Fourier',
            invfourier: 'InverseFourier',
          };
          const defFrom = ch.op === 'laplace' || ch.op === 'fourier' ? 't' : ch.op === 'invlaplace' ? 's' : 'w';
          const defTo = ch.op === 'laplace' ? 's' : ch.op === 'fourier' ? 'w' : 't';
          return `${fnMap[ch.op]}(${slotToSolverExpression(ch.body).trim() || '0'}, ${slotToSolverExpression(ch.fromVar).trim() || defFrom}, ${slotToSolverExpression(ch.toVar).trim() || defTo})`;
        }
        case 'matrix': {
          const rows = ch.cells
            .map((r) => `[${r.map((c) => slotToSolverExpression(c).trim() || '0').join(', ')}]`)
            .join(', ');
          return `Matrix([${rows}])`;
        }
        case 'vector': {
          return `vec(${ch.cells.map((c) => slotToSolverExpression(c).trim() || '0').join(', ')})`;
        }
        case 'unit': {
          return `[${ch.unitId}]`;
        }
      }
    })
    .join('');
}

const LATEX_FUNC_MACROS: Record<string, string> = {
  sin: '\\sin',
  cos: '\\cos',
  tan: '\\tan',
  sec: '\\sec',
  csc: '\\csc',
  cot: '\\cot',
  asin: '\\arcsin',
  acos: '\\arccos',
  atan: '\\arctan',
  arcsin: '\\arcsin',
  arccos: '\\arccos',
  arctan: '\\arctan',
  sinh: '\\sinh',
  cosh: '\\cosh',
  tanh: '\\tanh',
  asinh: '\\operatorname{asinh}',
  acosh: '\\operatorname{acosh}',
  atanh: '\\operatorname{atanh}',
  ln: '\\ln',
  log: '\\log',
  log10: '\\log_{10}',
  log2: '\\log_{2}',
  exp: '\\exp',
  min: '\\min',
  max: '\\max',
  det: '\\det',
  dim: '\\dim',
};

function escapeTextForLatex(text: string): string {
  return text
    .replace(/×/g, '\\cdot ')
    .replace(/·/g, '\\cdot ')
    .replace(/÷/g, '\\div ')
    .replace(/−/g, '-')
    .replace(/≤/g, '\\le ')
    .replace(/≥/g, '\\ge ')
    .replace(/≠/g, '\\ne ')
    .replace(/π/g, '\\pi ')
    .replace(/θ/g, '\\theta ')
    .replace(/α/g, '\\alpha ')
    .replace(/β/g, '\\beta ')
    .replace(/γ/g, '\\gamma ')
    .replace(/Δ/g, '\\Delta ')
    .replace(/∞/g, '\\infty ')
    .replace(/⟨/g, '\\langle ')
    .replace(/⟩/g, '\\rangle ')
    .replace(/%/g, '\\%')
    .replace(/,/g, ',\\,');
}

function shouldWrapPowBaseLatex(baseLatex: string): boolean {
  const t = baseLatex.trim();
  if (!t || t.length === 1) return false;
  if (/^[0-9]+(?:\.[0-9]+)?$/.test(t)) return false;
  if (/^\\[a-zA-Z]+\s*$/.test(t)) return false;
  if (/^\\left\(.*\\right\)$/.test(t)) return false;
  if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(t)) return false;
  return /[+\-\\/]/.test(t);
}

/**
 * Converts a visual editor SlotNode tree directly into textbook LaTeX for KaTeX rendering,
 * preserving function notation like f(x)=sin(x^2)+|x|, x=7 verbatim without CAS rewriting.
 */
export function slotToLatex(slot: SlotNode): string {
  normalizeSlotChildren(slot);
  return slot.children
    .map((ch) => {
      if (ch.kind === 'text') return escapeTextForLatex(ch.text);
      switch (ch.kind) {
        case 'nthroot': {
          const idx = slotToLatex(ch.index).trim();
          const body = slotToLatex(ch.body).trim() || '\\square';
          return idx ? `\\sqrt[${idx}]{${body}}` : `\\sqrt{${body}}`;
        }
        case 'sqrt': {
          const b = slotToLatex(ch.body).trim() || '\\square';
          return `\\sqrt{${b}}`;
        }
        case 'frac': {
          const n = slotToLatex(ch.num).trim() || '\\square';
          const d = slotToLatex(ch.den).trim() || '\\square';
          return `\\frac{${n}}{${d}}`;
        }
        case 'pow': {
          const rawBase = slotToLatex(ch.base).trim() || 'x';
          const base = shouldWrapPowBaseLatex(rawBase) ? `\\left(${rawBase}\\right)` : rawBase;
          const exp = slotToLatex(ch.exp).trim() || '\\square';
          return `{${base}}^{${exp}}`;
        }
        case 'sub': {
          const base = slotToLatex(ch.base).trim() || 'x';
          const sub = slotToLatex(ch.sub).trim() || '\\square';
          return `{${base}}_{${sub}}`;
        }
        case 'abs': {
          const b = slotToLatex(ch.body).trim() || '\\square';
          return `\\left|${b}\\right|`;
        }
        case 'paren': {
          const b = slotToLatex(ch.body).trim();
          return `\\left(${b}\\right)`;
        }
        case 'func': {
          const macro =
            LATEX_FUNC_MACROS[ch.name] ||
            (/^[A-Za-z]$/.test(ch.name) ? ch.name : `\\operatorname{${ch.name}}`);
          const arg = slotToLatex(ch.arg).trim();
          return `${macro}\\left(${arg}\\right)`;
        }
        case 'binom': {
          const n = slotToLatex(ch.n).trim() || 'n';
          const k = slotToLatex(ch.k).trim() || 'k';
          return `\\binom{${n}}{${k}}`;
        }
        case 'logbase': {
          const base = slotToLatex(ch.base).trim() || '10';
          const arg = slotToLatex(ch.arg).trim();
          return `\\log_{${base}}\\left(${arg}\\right)`;
        }
        case 'limit': {
          const v = slotToLatex(ch.varSlot).trim() || 'x';
          const to = slotToLatex(ch.toSlot).trim() || '0';
          const dirTex = ch.dir === 'left' ? '^{-}' : ch.dir === 'right' ? '^{+}' : '';
          const body = slotToLatex(ch.body).trim() || '\\square';
          return `\\lim_{${v} \\to ${to}${dirTex}} ${body}`;
        }
        case 'sum': {
          const idx = slotToLatex(ch.indexVar).trim() || 'n';
          const start = slotToLatex(ch.start).trim() || '1';
          const end = slotToLatex(ch.end).trim() || '5';
          const body = slotToLatex(ch.body).trim() || '\\square';
          return `\\sum_{${idx}=${start}}^{${end}} ${body}`;
        }
        case 'product': {
          const idx = slotToLatex(ch.indexVar).trim() || 'n';
          const start = slotToLatex(ch.start).trim() || '1';
          const end = slotToLatex(ch.end).trim() || '5';
          const body = slotToLatex(ch.body).trim() || '\\square';
          return `\\prod_{${idx}=${start}}^{${end}} ${body}`;
        }
        case 'integral': {
          const body = slotToLatex(ch.body).trim() || '\\square';
          const v = slotToLatex(ch.varSlot).trim() || 'x';
          return `\\int ${body}\\,d${v}`;
        }
        case 'def_integral': {
          const lo = slotToLatex(ch.lower).trim() || '0';
          const hi = slotToLatex(ch.upper).trim() || '1';
          const body = slotToLatex(ch.body).trim() || '\\square';
          const v = slotToLatex(ch.varSlot).trim() || 'x';
          return `\\int_{${lo}}^{${hi}} ${body}\\,d${v}`;
        }
        case 'dblint': {
          const x0 = slotToLatex(ch.xLo).trim() || '0';
          const x1 = slotToLatex(ch.xHi).trim() || '1';
          const y0 = slotToLatex(ch.yLo).trim() || '0';
          const y1 = slotToLatex(ch.yHi).trim() || '1';
          const body = slotToLatex(ch.body).trim() || '\\square';
          return `\\int_{${y0}}^{${y1}} \\int_{${x0}}^{${x1}} ${body}\\,dx\\,dy`;
        }
        case 'tplint': {
          const x0 = slotToLatex(ch.xLo).trim() || '0';
          const x1 = slotToLatex(ch.xHi).trim() || '1';
          const y0 = slotToLatex(ch.yLo).trim() || '0';
          const y1 = slotToLatex(ch.yHi).trim() || '1';
          const z0 = slotToLatex(ch.zLo).trim() || '0';
          const z1 = slotToLatex(ch.zHi).trim() || '1';
          const body = slotToLatex(ch.body).trim() || '\\square';
          return `\\int_{${z0}}^{${z1}} \\int_{${y0}}^{${y1}} \\int_{${x0}}^{${x1}} ${body}\\,dx\\,dy\\,dz`;
        }
        case 'lineint': {
          const body = slotToLatex(ch.body).trim() || '\\square';
          const t0 = slotToLatex(ch.tLo).trim() || '0';
          const t1 = slotToLatex(ch.tHi).trim() || '2\\pi';
          return `\\oint_{C\\,:\\,[${t0},${t1}]} ${body}\\,ds`;
        }
        case 'surfint': {
          const body = slotToLatex(ch.body).trim() || '\\square';
          return `\\iint_{S} ${body}\\,dS`;
        }
        case 'deriv': {
          const body = slotToLatex(ch.body).trim() || '\\square';
          const v = slotToLatex(ch.varSlot).trim() || 'x';
          const dSym = ch.isPartial ? '\\partial' : 'd';
          const dSep = ch.isPartial ? ' ' : '';
          const ord = ch.order ? slotToLatex(ch.order).trim() : '';
          if (ord && ord !== '1') {
            return `\\frac{${dSym}^{${ord}}}{${dSym}${dSep}${v}^{${ord}}}\\left(${body}\\right)`;
          }
          return `\\frac{${dSym}}{${dSym}${dSep}${v}}\\left(${body}\\right)`;
        }
        case 'vector_op': {
          const body = slotToLatex(ch.body).trim() || '\\square';
          if (ch.op === 'grad') return `\\nabla\\left(${body}\\right)`;
          if (ch.op === 'div') return `\\nabla \\cdot ${body}`;
          if (ch.op === 'curl') return `\\nabla \\times ${body}`;
          return `\\nabla^{2}\\left(${body}\\right)`;
        }
        case 'transform': {
          const body = slotToLatex(ch.body).trim() || '\\square';
          const opTex =
            ch.op === 'laplace'
              ? '\\mathcal{L}'
              : ch.op === 'invlaplace'
              ? '\\mathcal{L}^{-1}'
              : ch.op === 'fourier'
              ? '\\mathcal{F}'
              : '\\mathcal{F}^{-1}';
          return `${opTex}\\left\\{${body}\\right\\}`;
        }
        case 'matrix': {
          const rows = ch.cells
            .map((r) => r.map((c) => slotToLatex(c).trim() || '0').join(' & '))
            .join(' \\\\ ');
          return `\\begin{bmatrix} ${rows} \\end{bmatrix}`;
        }
        case 'vector': {
          const comps = ch.cells.map((c) => slotToLatex(c).trim() || '0').join(', ');
          return `\\left\\langle ${comps} \\right\\rangle`;
        }
        case 'unit': {
          const lbl = (ch.label || ch.unitId).replace(/°/g, '^\\circ ');
          return `\\,\\mathrm{${lbl}}`;
        }
      }
    })
    .join('');
}

// ---------- Parser: raw mathematical expression -> structured visual EditorDocument ----------

function splitTopLevelArgs(raw: string): string[] {
  const parts: string[] = [];
  let depthParen = 0;
  let depthBracket = 0;
  let depthBrace = 0;
  let start = 0;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === '(') depthParen++;
    else if (ch === ')') depthParen = Math.max(0, depthParen - 1);
    else if (ch === '[') depthBracket++;
    else if (ch === ']') depthBracket = Math.max(0, depthBracket - 1);
    else if (ch === '{') depthBrace++;
    else if (ch === '}') depthBrace = Math.max(0, depthBrace - 1);
    else if (ch === ',' && depthParen === 0 && depthBracket === 0 && depthBrace === 0) {
      parts.push(raw.slice(start, i).trim());
      start = i + 1;
    }
  }
  const tail = raw.slice(start).trim();
  if (tail || parts.length > 0) parts.push(tail);
  return parts;
}

function findMatchingDelimiter(str: string, openIdx: number, openCh: string, closeCh: string): number {
  let depth = 0;
  for (let i = openIdx; i < str.length; i++) {
    if (str[i] === openCh) depth++;
    else if (str[i] === closeCh) {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function unwrapOuterParens(s: string): string {
  const trimmed = s.trim();
  if (!trimmed.startsWith('(') || !trimmed.endsWith(')')) return trimmed;
  if (findMatchingDelimiter(trimmed, 0, '(', ')') === trimmed.length - 1) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function parseTemplateCall(fnNameRaw: string, innerRaw: string): TemplateNode | null {
  const fnLower = fnNameRaw.toLowerCase();
  const args = splitTopLevelArgs(innerRaw);

  if (fnLower === 'matrix' && args.length >= 1) {
    let body = args[0].trim();
    if (body.startsWith('[') && body.endsWith(']')) {
      body = body.slice(1, -1).trim();
      const rowStrings = splitTopLevelArgs(body);
      const cells = rowStrings
        .filter((r) => r.startsWith('[') && r.endsWith(']'))
        .map((r) => splitTopLevelArgs(r.slice(1, -1)).map((cell) => parseStringToSlot(cell)));
      if (cells.length > 0 && cells.every((r) => r.length > 0)) {
        return { kind: 'matrix', id: nextNodeId('mat'), cells };
      }
    }
  }

  if (fnLower === 'vec' && args.length >= 1) {
    return { kind: 'vector', id: nextNodeId('vec'), cells: args.map((a) => parseStringToSlot(a)) };
  }

  if (fnLower === 'sqrt' && args.length === 1) {
    return { kind: 'sqrt', id: nextNodeId('rt'), body: parseStringToSlot(args[0]) };
  }
  if (fnLower === 'cbrt' && args.length === 1) {
    return { kind: 'nthroot', id: nextNodeId('crt'), index: makeSlotNode([makeTextNode('3')]), body: parseStringToSlot(args[0]) };
  }
  if (fnLower === 'root' && args.length === 2) {
    return { kind: 'nthroot', id: nextNodeId('nrt'), index: parseStringToSlot(args[1]), body: parseStringToSlot(args[0]) };
  }
  if (fnLower === 'abs' && args.length === 1) {
    return { kind: 'abs', id: nextNodeId('ab'), body: parseStringToSlot(args[0]) };
  }
  if (fnLower === 'binomial' && args.length === 2) {
    return { kind: 'binom', id: nextNodeId('bn'), n: parseStringToSlot(args[0]), k: parseStringToSlot(args[1]) };
  }
  if (fnLower === 'log' && args.length === 2) {
    return { kind: 'logbase', id: nextNodeId('lg'), base: parseStringToSlot(args[1]), arg: parseStringToSlot(args[0]) };
  }

  if (fnLower === 'integral' && args.length >= 2) {
    const body = parseStringToSlot(args[0]);
    const spec = args[1].trim();
    if (spec.startsWith('(') && spec.endsWith(')')) {
      const boundArgs = splitTopLevelArgs(spec.slice(1, -1));
      if (boundArgs.length >= 3) {
        return {
          kind: 'def_integral',
          id: nextNodeId('din'),
          body,
          varSlot: parseStringToSlot(boundArgs[0]),
          lower: parseStringToSlot(boundArgs[1]),
          upper: parseStringToSlot(boundArgs[2]),
        };
      }
    }
    return { kind: 'integral', id: nextNodeId('in'), body, varSlot: parseStringToSlot(spec) };
  }

  if (fnLower === 'dblint' && args.length >= 5) {
    return {
      kind: 'dblint',
      id: nextNodeId('dbl'),
      body: parseStringToSlot(args[0]),
      xLo: parseStringToSlot(args[1]),
      xHi: parseStringToSlot(args[2]),
      yLo: parseStringToSlot(args[3]),
      yHi: parseStringToSlot(args[4]),
    };
  }
  if (fnLower === 'tplint' && args.length >= 7) {
    return {
      kind: 'tplint',
      id: nextNodeId('tpl'),
      body: parseStringToSlot(args[0]),
      xLo: parseStringToSlot(args[1]),
      xHi: parseStringToSlot(args[2]),
      yLo: parseStringToSlot(args[3]),
      yHi: parseStringToSlot(args[4]),
      zLo: parseStringToSlot(args[5]),
      zHi: parseStringToSlot(args[6]),
    };
  }
  if (fnLower === 'lineint' && args.length >= 4) {
    return {
      kind: 'lineint',
      id: nextNodeId('lin'),
      body: parseStringToSlot(args[0]),
      curve: parseStringToSlot(args[1]),
      tLo: parseStringToSlot(args[2]),
      tHi: parseStringToSlot(args[3]),
    };
  }
  if (fnLower === 'surfint' && args.length >= 6) {
    return {
      kind: 'surfint',
      id: nextNodeId('srf'),
      body: parseStringToSlot(args[0]),
      surf: parseStringToSlot(args[1]),
      uLo: parseStringToSlot(args[2]),
      uHi: parseStringToSlot(args[3]),
      vLo: parseStringToSlot(args[4]),
      vHi: parseStringToSlot(args[5]),
    };
  }

  if ((fnLower === 'derivative' || fnLower === 'diff') && args.length >= 2) {
    return {
      kind: 'deriv',
      id: nextNodeId('dv'),
      body: parseStringToSlot(args[0]),
      varSlot: parseStringToSlot(args[1]),
      isPartial: false,
      ...(args.length >= 3 && args[2].trim() ? { order: parseStringToSlot(args[2]) } : {}),
    };
  }
  if (fnLower === 'nthderiv' && args.length >= 3) {
    return {
      kind: 'deriv',
      id: nextNodeId('ndv'),
      body: parseStringToSlot(args[0]),
      varSlot: parseStringToSlot(args[1]),
      isPartial: false,
      order: parseStringToSlot(args[2]),
    };
  }
  if (fnLower === 'partial' && args.length >= 2) {
    return {
      kind: 'deriv',
      id: nextNodeId('pdv'),
      body: parseStringToSlot(args[0]),
      varSlot: parseStringToSlot(args[1]),
      isPartial: true,
      ...(args.length >= 3 && args[2].trim() ? { order: parseStringToSlot(args[2]) } : {}),
    };
  }
  if ((fnLower === 'grad' || fnLower === 'gradient' || fnLower === 'divergence' || fnLower === 'curl' || fnLower === 'laplacian') && args.length >= 1) {
    const op =
      fnLower === 'gradient' ? 'grad' : fnLower === 'divergence' ? 'div' : (fnLower as 'grad' | 'curl' | 'laplacian');
    const rawVars = (args[1] || 'x, y, z').trim().replace(/^\[|\]$/g, '');
    return {
      kind: 'vector_op',
      id: nextNodeId('vop'),
      op,
      body: parseStringToSlot(args[0]),
      vars: parseStringToSlot(rawVars),
    };
  }
  if ((fnLower === 'laplace' || fnLower === 'inverselaplace' || fnLower === 'fourier' || fnLower === 'inversefourier') && args.length >= 1) {
    const op =
      fnLower === 'laplace'
        ? 'laplace'
        : fnLower === 'inverselaplace'
        ? 'invlaplace'
        : fnLower === 'fourier'
        ? 'fourier'
        : 'invfourier';
    const defFrom = op === 'laplace' || op === 'fourier' ? 't' : op === 'invlaplace' ? 's' : 'w';
    const defTo = op === 'laplace' ? 's' : op === 'fourier' ? 'w' : 't';
    return {
      kind: 'transform',
      id: nextNodeId('trf'),
      op,
      body: parseStringToSlot(args[0]),
      fromVar: parseStringToSlot(args[1] || defFrom),
      toVar: parseStringToSlot(args[2] || defTo),
    };
  }

  if (fnLower === 'limit' && args.length >= 3) {
    let dir: 'left' | 'right' | 'both' | undefined;
    if (args.length >= 4 && args[3].trim()) {
      const d = args[3].trim().toLowerCase().replace(/^['"]|['"]$/g, '');
      if (d === 'left' || d === '-' || d === '-1' || d === 'minus' || d === 'from left') dir = 'left';
      else if (d === 'right' || d === '+' || d === '+1' || d === 'plus' || d === 'from right') dir = 'right';
      else if (d === 'both') dir = 'both';
    }
    return {
      kind: 'limit',
      id: nextNodeId('lm'),
      body: parseStringToSlot(args[0]),
      varSlot: parseStringToSlot(args[1]),
      toSlot: parseStringToSlot(args[2]),
      ...(dir ? { dir } : {}),
    };
  }

  if ((fnLower === 'sum' || fnLower === 'product') && args.length >= 2) {
    const body = parseStringToSlot(args[0]);
    const spec = args[1].trim();
    if (spec.startsWith('(') && spec.endsWith(')')) {
      const boundArgs = splitTopLevelArgs(spec.slice(1, -1));
      if (boundArgs.length >= 3) {
        return {
          kind: fnLower === 'sum' ? 'sum' : 'product',
          id: nextNodeId(fnLower === 'sum' ? 'sm' : 'pd'),
          body,
          indexVar: parseStringToSlot(boundArgs[0]),
          start: parseStringToSlot(boundArgs[1]),
          end: parseStringToSlot(boundArgs[2]),
        };
      }
    }
  }

  const funcDisplayMap: Record<string, string> = {
    asin: 'arcsin',
    acos: 'arccos',
    atan: 'arctan',
  };
  return {
    kind: 'func',
    id: nextNodeId('fn'),
    name: funcDisplayMap[fnNameRaw] || fnNameRaw,
    arg: parseStringToSlot(innerRaw),
  };
}

export function parseStringToSlot(raw: string): SlotNode {
  const input = (raw || '').trim();
  if (!input) return makeSlotNode();

  const items: Array<TextNode | TemplateNode> = [];
  let i = 0;

  const pushText = (t: string) => {
    if (!t) return;
    const prev = items[items.length - 1];
    if (prev && prev.kind === 'text') prev.text += t;
    else items.push(makeTextNode(t));
  };

  while (i < input.length) {
    // 1. Angle-bracket vector literal like <3, 4>
    if (input[i] === '<' && input[i + 1] !== '=') {
      const closeIdx = input.indexOf('>', i + 1);
      if (closeIdx > i + 1) {
        const inner = input.slice(i + 1, closeIdx);
        if (inner.includes(',') && !inner.includes('<') && !inner.includes('=')) {
          const parts = splitTopLevelArgs(inner);
          if (parts.length >= 2) {
            items.push({
              kind: 'vector',
              id: nextNodeId('vc'),
              cells: parts.map((p) => parseStringToSlot(p)),
            });
            i = closeIdx + 1;
            continue;
          }
        }
      }
    }

    // 2.Unicode angle-bracket vector literal like ⟨3, 4⟩
    if (input[i] === '⟨') {
      const closeIdx = input.indexOf('⟩', i + 1);
      if (closeIdx > i + 1) {
        const parts = splitTopLevelArgs(input.slice(i + 1, closeIdx));
        items.push({
          kind: 'vector',
          id: nextNodeId('vc'),
          cells: parts.map((p) => parseStringToSlot(p)),
        });
        i = closeIdx + 1;
        continue;
      }
    }

    // 2b. Explicit bracketed unit literal [km], [m/s^2], [°C], [g0]
    if (input[i] === '[') {
      const closeIdx = input.indexOf(']', i + 1);
      if (closeIdx > i + 1) {
        const inner = input.slice(i + 1, closeIdx).trim();
        const def = getUnitDefinition(inner);
        if (def || (/^[A-Za-zμΩ°0-9/*^·()_-]+$/.test(inner) && !/^\[/.test(inner))) {
          items.push({
            kind: 'unit',
            id: nextNodeId('un'),
            unitId: def?.unitId || inner,
            label: def?.label || formatUnitPretty(inner),
          });
          i = closeIdx + 1;
          continue;
        }
      }
    }

    // 3. Compound operators <=, >=, !=
    const two = input.slice(i, i + 2);
    if (two === '<=') {
      pushText('≤');
      i += 2;
      continue;
    }
    if (two === '>=') {
      pushText('≥');
      i += 2;
      continue;
    }
    if (two === '!=') {
      pushText('≠');
      i += 2;
      continue;
    }

    // 4. Function or Template call e.g. Integral(...), Matrix(...), vec(...), sin(...)
    if (/[A-Za-z]/.test(input[i])) {
      const idMatch = input.slice(i).match(/^([A-Za-z_][A-Za-z0-9_]*)/);
      if (idMatch) {
        const word = idMatch[1];
        const afterWordIdx = i + word.length;
        const restAfter = input.slice(afterWordIdx);
        const wsLen = restAfter.match(/^\s*/)?.[0].length || 0;
        if (input[afterWordIdx + wsLen] === '(') {
          const openIdx = afterWordIdx + wsLen;
          const closeIdx = findMatchingDelimiter(input, openIdx, '(', ')');
          if (closeIdx > openIdx) {
            const inner = input.slice(openIdx + 1, closeIdx);
            const tpl = parseTemplateCall(word, inner);
            if (tpl) {
              items.push(tpl);
              i = closeIdx + 1;
              continue;
            }
          }
        }
        // Check symbol constants (pi, theta, alpha, beta, gamma, Delta, oo, Infinity)
        const sym = SYMBOL_WORDS[word] ?? SYMBOL_WORDS[word.toLowerCase()];
        if (sym) {
          pushText(sym);
          i += word.length;
          continue;
        }
        pushText(word);
        i += word.length;
        continue;
      }
    }

    // 5. Exponent `^` attaching to preceding operand or template
    if (input[i] === '^') {
      i++;
      while (i < input.length && input[i] === ' ') i++;
      let expStr = '';
      if (input[i] === '(') {
        const closeIdx = findMatchingDelimiter(input, i, '(', ')');
        if (closeIdx > i) {
          expStr = input.slice(i + 1, closeIdx);
          i = closeIdx + 1;
        }
      } else {
        const expMatch = input.slice(i).match(/^([A-Za-z0-9πθ]+(?:\.[0-9]+)?)/);
        if (expMatch) {
          expStr = expMatch[1];
          i += expStr.length;
        }
      }
      let baseSlot: SlotNode = makeSlotNode();
      const last = items[items.length - 1];
      if (last && last.kind !== 'text') {
        items.pop();
        baseSlot = makeSlotNode([last]);
      } else if (last && last.kind === 'text') {
        if (last.text.endsWith(')')) {
          let depth = 0;
          let openIdx = -1;
          for (let k = last.text.length - 1; k >= 0; k--) {
            if (last.text[k] === ')') depth++;
            else if (last.text[k] === '(') {
              depth--;
              if (depth === 0) {
                openIdx = k;
                break;
              }
            }
          }
          if (openIdx >= 0) {
            const parenTok = last.text.slice(openIdx);
            last.text = last.text.slice(0, openIdx);
            if (!last.text) items.pop();
            baseSlot = parseStringToSlot(unwrapOuterParens(parenTok));
          }
        } else {
          const m = last.text.match(/([A-Za-z0-9πθαβγΔ∞]+)$/);
          if (m) {
            const tok = m[1];
            last.text = last.text.slice(0, last.text.length - tok.length);
            if (!last.text) items.pop();
            baseSlot = makeSlotNode([makeTextNode(tok)]);
          }
        }
      }
      items.push({
        kind: 'pow',
        id: nextNodeId('pw'),
        base: baseSlot,
        exp: parseStringToSlot(expStr),
      });
      continue;
    }

    // 6. Division `/` converting simple left/right operand (like `(a)/(b)` or `sin(x)/x` or `3/4`) into stacked frac
    if (input[i] === '/') {
      i++;
      while (i < input.length && input[i] === ' ') i++;
      let denStr = '';
      if (input[i] === '(') {
        const closeIdx = findMatchingDelimiter(input, i, '(', ')');
        if (closeIdx > i) {
          denStr = unwrapOuterParens(input.slice(i, closeIdx + 1));
          i = closeIdx + 1;
        }
      } else {
        const denMatch = input.slice(i).match(/^([A-Za-z0-9πθ]+(?:\([^()]*\))?(?:\^[0-9A-Za-z]+)?)/);
        if (denMatch) {
          denStr = denMatch[1];
          i += denStr.length;
        }
      }
      let numSlot: SlotNode = makeSlotNode();
      const last = items[items.length - 1];
      if (last && last.kind !== 'text') {
        items.pop();
        numSlot = makeSlotNode([last]);
      } else if (last && last.kind === 'text') {
        const m = last.text.match(/([A-Za-z0-9πθαβγΔ∞.]+)$/);
        if (m) {
          const tok = m[1];
          last.text = last.text.slice(0, last.text.length - tok.length);
          if (!last.text) items.pop();
          numSlot = makeSlotNode([makeTextNode(tok)]);
        }
      }
      if (denStr) {
        items.push({
          kind: 'frac',
          id: nextNodeId('fr'),
          num: numSlot,
          den: parseStringToSlot(denStr),
        });
      } else {
        pushText('÷');
      }
      continue;
    }

    // 7. Parenthesized numerator before `/`, e.g. `(x+1)/(x-1)` -> stacked fraction!
    if (input[i] === '(') {
      const closeIdx = findMatchingDelimiter(input, i, '(', ')');
      if (closeIdx > i) {
        const afterClose = input.slice(closeIdx + 1).trimStart();
        if (afterClose.startsWith('/')) {
          const numInner = input.slice(i + 1, closeIdx);
          const slashIdx = input.indexOf('/', closeIdx + 1);
          i = slashIdx + 1;
          while (i < input.length && input[i] === ' ') i++;
          let denStr = '';
          if (input[i] === '(') {
            const denClose = findMatchingDelimiter(input, i, '(', ')');
            if (denClose > i) {
              denStr = input.slice(i + 1, denClose);
              i = denClose + 1;
            }
          } else {
            const denMatch = input.slice(i).match(/^([A-Za-z0-9πθ]+(?:\^[0-9A-Za-z]+)?)/);
            if (denMatch) {
              denStr = denMatch[1];
              i += denStr.length;
            }
          }
          items.push({
            kind: 'frac',
            id: nextNodeId('fr'),
            num: parseStringToSlot(numInner),
            den: parseStringToSlot(denStr),
          });
          continue;
        }
      }
    }

    // 8. Multiplication `*` -> `·` when adjacent to a vector, otherwise `×`
    if (input[i] === '*') {
      const prevNode = items[items.length - 1];
      const rest = input.slice(i + 1).trimStart();
      const nextIsVector = /^(?:vec\s*\(|<[^<>=]+,|⟨)/i.test(rest);
      const prevIsVector = prevNode && prevNode.kind === 'vector';
      pushText(prevIsVector || nextIsVector ? '·' : '×');
      i++;
      continue;
    }

    if (input[i] === '-') {
      pushText('−');
      i++;
      continue;
    }

    pushText(input[i]);
    i++;
  }

  const slot = makeSlotNode(items);
  normalizeSlotChildren(slot);
  return slot;
}

export function parseExpressionToEditorDoc(rawExpr: string): EditorDocument {
  const rootSlot = parseStringToSlot(rawExpr);
  normalizeSlotChildren(rootSlot);
  const lastIdx = Math.max(0, rootSlot.children.length - 1);
  const lastNode = rootSlot.children[lastIdx];
  return {
    rootSlot,
    cursor: {
      slotId: rootSlot.id,
      textIndex: lastIdx,
      pos: lastNode?.kind === 'text' ? lastNode.text.length : 0,
    },
  };
}

export function docToDisplayString(doc: EditorDocument): string {
  return toMathDisplay(slotToSolverExpression(doc.rootSlot).trim());
}

export function serializeStructuredDoc(doc: EditorDocument): string {
  return STRUCTURED_CLIPBOARD_PREFIX + JSON.stringify(doc);
}

export function tryParseStructuredDoc(raw: string): EditorDocument | null {
  if (typeof raw !== 'string' || !raw.startsWith(STRUCTURED_CLIPBOARD_PREFIX)) return null;
  try {
    const parsed = JSON.parse(raw.slice(STRUCTURED_CLIPBOARD_PREFIX.length)) as EditorDocument;
    if (parsed?.rootSlot?.kind === 'slot') return parsed;
  } catch {
    return null;
  }
  return null;
}
