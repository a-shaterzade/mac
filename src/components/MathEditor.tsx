import React, { useMemo, useRef, useState } from 'react';
import { Redo2, Undo2 } from 'lucide-react';
import {
  CursorPos,
  EditorDocument,
  SlotNode,
  TemplateNode,
  findSlotById,
  shouldAutoStepOutOnKey,
  slotHasContent,
  stepOutInDoc,
} from '../editor/tree';
import { CommandPalette } from './CommandPalette';
import { CommandDefinition } from '../services/commandRegistry';

interface MathEditorProps {
  doc: EditorDocument;
  problemTypeLabel: string;
  canUndo: boolean;
  canRedo: boolean;
  onSetCursor: (cursor: CursorPos) => void;
  onInsertText: (text: string) => void;
  onInsertTemplate: (tpl: string) => void;
  onBackspace: () => void;
  onMoveCursor: (delta: number) => void;
  onStepOut: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onCompute: () => void;
  onPasteStructured: (doc: EditorDocument) => void;
  onCopyStructured: () => string;
  onSelectCommandFromPalette?: (cmd: CommandDefinition, removeChars: number) => void;
}

function classifyCharColor(ch: string): string {
  if (/[0-9.]/.test(ch)) return 'text-[#E8E9EC]';
  if (/[+\-*/=<>≤≥≠×÷−·]/.test(ch)) return 'text-[#22C55E]';
  if (/[πθαλβγΔ∞xyztuvmna-zA-Z]/.test(ch)) return 'text-[#B4B7C0]';
  if (/[|(),[\]{}⟨⟩]/.test(ch)) return 'text-[#A5B4FC]';
  return 'text-[#E8E9EC]';
}

function toVisualChar(ch: string): string {
  if (ch === ' ') return '\u00A0';
  if (ch === '*') return '×';
  if (ch === '-') return '−';
  return ch;
}

export const MathEditor: React.FC<MathEditorProps> = ({
  doc,
  problemTypeLabel,
  canUndo,
  canRedo,
  onSetCursor,
  onInsertText,
  onInsertTemplate,
  onBackspace,
  onMoveCursor,
  onStepOut,
  onUndo,
  onRedo,
  onCompute,
  onPasteStructured,
  onCopyStructured,
  onSelectCommandFromPalette,
}) => {
  const editorRef = useRef<HTMLDivElement>(null);
  const [dismissedCmdKey, setDismissedCmdKey] = useState<string | null>(null);

  const cmdMatch = useMemo(() => {
    const slot = findSlotById(doc.rootSlot, doc.cursor.slotId);
    if (!slot) return null;
    const node = slot.children[doc.cursor.textIndex];
    if (!node || node.kind !== 'text') return null;
    const before = node.text.slice(0, doc.cursor.pos);
    const m = before.match(/(?:^|[\s(,+\-=])(\/cmd(?:\s+[A-Za-z0-9_+\-^]*)?)$/i);
    if (!m) return null;
    const token = m[1];
    const query = token.replace(/^\/cmd\s*/i, '');
    return { token, query, length: token.length };
  }, [doc]);

  const cmdPaletteOpen = Boolean(
    cmdMatch && onSelectCommandFromPalette && dismissedCmdKey !== cmdMatch.token
  );

  const focusEditor = () => {
    editorRef.current?.focus();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (e.shiftKey) onRedo();
      else onUndo();
      return;
    }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') {
      e.preventDefault();
      onRedo();
      return;
    }
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      onMoveCursor(-1);
      return;
    }
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      onMoveCursor(1);
      return;
    }
    if (e.key === 'Tab') {
      e.preventDefault();
      onStepOut();
      return;
    }
    if (e.key === 'Backspace') {
      e.preventDefault();
      onBackspace();
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      onCompute();
      return;
    }
    if (e.metaKey || e.ctrlKey || e.altKey) return;

    if (e.key === '^') {
      e.preventDefault();
      onInsertTemplate('pow');
      return;
    }
    if (e.key.length === 1) {
      e.preventDefault();
      let cur = doc;
      let consumed = false;
      for (let i = 0; i < 4; i++) {
        const auto = shouldAutoStepOutOnKey(cur, e.key);
        if (!auto.stepOut) break;
        onStepOut();
        cur = stepOutInDoc(cur);
        if (auto.consumeKey) {
          consumed = true;
          break;
        }
      }
      if (!consumed) onInsertText(e.key);
    }
  };

  const handleCopy = (e: React.ClipboardEvent<HTMLDivElement>) => {
    const serialized = onCopyStructured();
    if (serialized) {
      e.preventDefault();
      e.clipboardData.setData('text/plain', serialized);
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    const raw = e.clipboardData.getData('text/plain');
    if (!raw) return;
    e.preventDefault();
    if (raw.startsWith('MACTENSOR_STRUCTURED_V1:')) {
      try {
        const parsed = JSON.parse(raw.slice('MACTENSOR_STRUCTURED_V1:'.length)) as EditorDocument;
        if (parsed?.rootSlot?.kind === 'slot') {
          onPasteStructured(parsed);
          return;
        }
      } catch {
        // fallback to plain insert
      }
    }
    onInsertText(raw);
  };

  const renderSlot = (slot: SlotNode, isRoot = false): React.ReactNode => {
    const isActiveSlot = doc.cursor.slotId === slot.id;
    const hasContent = slotHasContent(slot);

    const handleSlotClick = (e: React.MouseEvent) => {
      e.stopPropagation();
      const lastTextIdx = Math.max(0, slot.children.length - 1);
      const lastNode = slot.children[lastTextIdx];
      const pos = lastNode?.kind === 'text' ? lastNode.text.length : 0;
      onSetCursor({ slotId: slot.id, textIndex: lastTextIdx, pos });
      focusEditor();
    };

    const content = slot.children.map((ch, idx) => {
      if (ch.kind === 'text') {
        const isThisTextActive = isActiveSlot && doc.cursor.textIndex === idx;
        const text = ch.text || '';
        const nodes: React.ReactNode[] = [];

        if (!text.length) {
          if (isThisTextActive) {
            nodes.push(<span key={`caret-${idx}`} className="editor-caret" />);
          } else {
            nodes.push(
              <span
                key={`gap-${idx}`}
                onClick={(e) => {
                  e.stopPropagation();
                  onSetCursor({ slotId: slot.id, textIndex: idx, pos: 0 });
                  focusEditor();
                }}
                className="inline-flex min-w-[6px] cursor-text select-none"
              >
                {'\u200B'}
              </span>
            );
          }
        } else {
          const curPos = isThisTextActive ? Math.max(0, Math.min(doc.cursor.pos, text.length)) : -1;
          for (let cIdx = 0; cIdx <= text.length; cIdx++) {
            if (isThisTextActive && cIdx === curPos) {
              nodes.push(<span key={`caret-${idx}-${cIdx}`} className="editor-caret" />);
            }
            if (cIdx < text.length) {
              const char = text[cIdx];
              nodes.push(
                <span
                  key={`c-${idx}-${cIdx}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    const rect = e.currentTarget.getBoundingClientRect();
                    const afterHalf = e.clientX >= rect.left + rect.width / 2;
                    onSetCursor({ slotId: slot.id, textIndex: idx, pos: afterHalf ? cIdx + 1 : cIdx });
                    focusEditor();
                  }}
                  className={`inline-flex items-center justify-center min-w-[8px] rounded-[3px] cursor-text hover:bg-[#1685F8]/18 ${classifyCharColor(
                    char
                  )}`}
                >
                  {toVisualChar(char)}
                </span>
              );
            }
          }
        }
        return (
          <span key={ch.id} className="inline-flex items-center">
            {nodes}
          </span>
        );
      }
      if (ch.kind === 'unit') {
        const prevTextIdx = Math.max(0, idx - 1);
        const nextTextIdx = Math.min(slot.children.length - 1, idx + 1);
        const prevNode = slot.children[prevTextIdx];
        const prevLen = prevNode?.kind === 'text' ? prevNode.text.length : 0;
        const unitText = ch.unitId === 'g0' ? 'g₀' : ch.label;
        const unitHint = ch.unitId === 'g0' ? 'Standard gravity (9.80665 m/s²)' : `Unit: ${ch.label}`;
        return (
          <span
            key={ch.id}
            data-testid={`unit-token-${ch.unitId}`}
            data-tooltip={unitHint}
            onClick={(e) => {
              e.stopPropagation();
              const rect = e.currentTarget.getBoundingClientRect();
              const afterHalf = e.clientX >= rect.left + rect.width / 2;
              if (afterHalf) {
                onSetCursor({ slotId: slot.id, textIndex: nextTextIdx, pos: 0 });
              } else {
                onSetCursor({ slotId: slot.id, textIndex: prevTextIdx, pos: prevLen });
              }
              focusEditor();
            }}
            className="inline-flex items-center px-1.5 py-0.5 mx-0.5 rounded-[5px] border border-[#B4B7C0]/40 bg-[#B4B7C0]/12 text-[#B4B7C0] text-[15px] font-semibold leading-tight cursor-pointer hover:bg-[#B4B7C0]/22 select-none transition-colors"
          >
            {unitText}
          </span>
        );
      }
      return <React.Fragment key={ch.id}>{renderTemplate(ch)}</React.Fragment>;
    });

    if (isRoot) {
      return (
        <div
          ref={editorRef}
          id="visualCanvas"
          data-testid="math-editor-canvas"
          tabIndex={0}
          role="textbox"
          aria-label="Mathematical expression editor"
          aria-multiline="false"
          onKeyDown={handleKeyDown}
          onCopy={handleCopy}
          onPaste={handlePaste}
          onClick={handleSlotClick}
          dir="ltr"
          className="font-math-mono flex-1 w-full min-h-[82px] flex flex-wrap items-center gap-0.5 text-[21px] p-1 outline-none cursor-text"
        >
          {content}
          {!hasContent && (
            <span className="text-[#666971] text-sm font-math-mono ml-1 select-none pointer-events-none">
              Enter a mathematical expression, equation, matrix, or vector
            </span>
          )}
        </div>
      );
    }

    return (
      <span
        onClick={handleSlotClick}
        className={`inline-flex flex-wrap items-center min-w-[26px] min-h-[28px] px-1.5 py-0.5 mx-0.5 rounded-[6px] text-[15px] cursor-pointer transition-colors ${
          isActiveSlot
            ? 'border-[1.5px] border-solid border-[#1685F8] bg-[#1685F8]/14'
            : hasContent
            ? 'border border-solid border-[#1685F8]/40 bg-white/[0.03]'
            : 'border-[1.5px] border-dashed border-[#3F424A] bg-[#1685F8]/[0.06] hover:border-[#1685F8]'
        }`}
      >
        {content}
      </span>
    );
  };

  const renderTemplate = (node: TemplateNode): React.ReactNode => {
    switch (node.kind) {
      case 'frac':
        return (
          <span className="inline-flex flex-col items-center mx-1 align-middle">
            <span className="border-b-[1.5px] border-[#E8E9EC] px-1 pb-0.5">{renderSlot(node.num)}</span>
            <span className="px-1 pt-0.5">{renderSlot(node.den)}</span>
          </span>
        );
      case 'sqrt':
        return (
          <span className="inline-flex items-end mx-1">
            <span className="text-[22px] leading-none text-[#C4B5FD] mr-0.5 select-none">√</span>
            <span className="inline-flex items-center border-t-[1.8px] border-[#E8E9EC] pt-0.5 px-1">
              {renderSlot(node.body)}
            </span>
          </span>
        );
      case 'nthroot':
        return (
          <span className="inline-flex items-end mx-1">
            <span className="text-[11px] -mr-0.5 mb-4">{renderSlot(node.index)}</span>
            <span className="text-[22px] leading-none text-[#C4B5FD] mr-0.5 select-none">√</span>
            <span className="inline-flex items-center border-t-[1.8px] border-[#E8E9EC] pt-0.5 px-1">
              {renderSlot(node.body)}
            </span>
          </span>
        );
      case 'pow':
        return (
          <span className="inline-flex items-start mx-0.5">
            {renderSlot(node.base)}
            <span className="text-[12px] -mt-1">{renderSlot(node.exp)}</span>
          </span>
        );
      case 'sub':
        return (
          <span className="inline-flex items-end mx-0.5">
            {renderSlot(node.base)}
            <span className="text-[12px] -mb-1">{renderSlot(node.sub)}</span>
          </span>
        );
      case 'abs':
        return (
          <span className="inline-flex items-center mx-0.5 gap-0.5">
            <span className="text-[22px] text-[#92959D]">|</span>
            {renderSlot(node.body)}
            <span className="text-[22px] text-[#92959D]">|</span>
          </span>
        );
      case 'paren':
        return (
          <span className="inline-flex items-center mx-0.5 gap-0.5">
            <span className="text-[22px] text-[#92959D]">(</span>
            {renderSlot(node.body)}
            <span className="text-[22px] text-[#92959D]">)</span>
          </span>
        );
      case 'func':
        return (
          <span className="inline-flex items-center mx-0.5 gap-0.5">
            <span className="text-[#C4B5FD] font-medium">{node.name}</span>
            <span className="text-[20px] text-[#92959D]">(</span>
            {renderSlot(node.arg)}
            <span className="text-[20px] text-[#92959D]">)</span>
          </span>
        );
      case 'binom':
        return (
          <span className="inline-flex items-center mx-0.5 gap-0.5">
            <span className="text-[26px] text-[#92959D]">(</span>
            <span className="inline-flex flex-col items-center gap-0.5">
              {renderSlot(node.n)}
              {renderSlot(node.k)}
            </span>
            <span className="text-[26px] text-[#92959D]">)</span>
          </span>
        );
      case 'logbase':
        return (
          <span className="inline-flex items-center mx-0.5 gap-0.5">
            <span className="text-[#C4B5FD]">log</span>
            <span className="text-[11px] mt-2">{renderSlot(node.base)}</span>
            <span className="text-[20px] text-[#92959D]">(</span>
            {renderSlot(node.arg)}
            <span className="text-[20px] text-[#92959D]">)</span>
          </span>
        );
      case 'limit':
        return (
          <span className="inline-flex items-center mx-1 gap-1">
            <span className="inline-flex flex-col items-center">
              <span className="text-[#FCD34D] text-[15px] font-semibold leading-none">lim</span>
              <span className="inline-flex items-center gap-0.5 text-[11px] mt-0.5">
                {renderSlot(node.varSlot)}
                <span className="text-[#92959D]">→</span>
                {renderSlot(node.toSlot)}
                {node.dir === 'left' && <sup className="text-[#FCD34D] text-[10px] leading-none">−</sup>}
                {node.dir === 'right' && <sup className="text-[#FCD34D] text-[10px] leading-none">+</sup>}
              </span>
            </span>
            {renderSlot(node.body)}
          </span>
        );
      case 'sum':
      case 'product':
        return (
          <span className="inline-flex items-center mx-1 gap-1">
            <span className="inline-flex flex-col items-center text-[11px]">
              {renderSlot(node.end)}
              <span className="text-[#FCD34D] text-[20px] leading-none my-0.5">
                {node.kind === 'sum' ? '∑' : '∏'}
              </span>
              <span className="inline-flex items-center gap-0.5">
                {renderSlot(node.indexVar)}
                <span className="text-[#92959D]">=</span>
                {renderSlot(node.start)}
              </span>
            </span>
            {renderSlot(node.body)}
          </span>
        );
      case 'integral':
        return (
          <span className="inline-flex items-center mx-1 gap-1">
            <span className="text-[#FCD34D] text-[28px] leading-none">∫</span>
            {renderSlot(node.body)}
            <span className="text-[#92959D] text-[14px]">d</span>
            {renderSlot(node.varSlot)}
          </span>
        );
      case 'def_integral':
        return (
          <span className="inline-flex items-center mx-1 gap-1">
            <span className="inline-flex flex-col items-center text-[11px]">
              {renderSlot(node.upper)}
              <span className="text-[#FCD34D] text-[26px] leading-none">∫</span>
              {renderSlot(node.lower)}
            </span>
            {renderSlot(node.body)}
            <span className="text-[#92959D] text-[14px]">d</span>
            {renderSlot(node.varSlot)}
          </span>
        );
      case 'dblint':
        return (
          <span
            data-testid="tpl-dblint"
            className="inline-flex items-center mx-1 gap-1 flex-nowrap whitespace-nowrap"
          >
            <span className="inline-flex flex-col items-center text-[10.5px]">
              <span className="inline-flex items-center gap-0.5">
                {renderSlot(node.yHi)}
                <span className="text-[#666971] select-none">,</span>
                {renderSlot(node.xHi)}
              </span>
              <span className="text-[#FCD34D] text-[26px] leading-none my-0.5 select-none">∬</span>
              <span className="inline-flex items-center gap-0.5">
                {renderSlot(node.yLo)}
                <span className="text-[#666971] select-none">,</span>
                {renderSlot(node.xLo)}
              </span>
            </span>
            {renderSlot(node.body)}
            <span className="text-[#92959D] text-[13px] select-none whitespace-nowrap">dx dy</span>
          </span>
        );
      case 'tplint':
        return (
          <span
            data-testid="tpl-tplint"
            className="inline-flex items-center mx-1 gap-1 flex-nowrap whitespace-nowrap"
          >
            <span className="inline-flex flex-col items-center text-[10.5px]">
              <span className="inline-flex items-center gap-0.5">
                {renderSlot(node.zHi)}
                <span className="text-[#666971] select-none">,</span>
                {renderSlot(node.yHi)}
                <span className="text-[#666971] select-none">,</span>
                {renderSlot(node.xHi)}
              </span>
              <span className="text-[#FCD34D] text-[26px] leading-none my-0.5 select-none">∭</span>
              <span className="inline-flex items-center gap-0.5">
                {renderSlot(node.zLo)}
                <span className="text-[#666971] select-none">,</span>
                {renderSlot(node.yLo)}
                <span className="text-[#666971] select-none">,</span>
                {renderSlot(node.xLo)}
              </span>
            </span>
            {renderSlot(node.body)}
            <span className="text-[#92959D] text-[13px] select-none whitespace-nowrap">dx dy dz</span>
          </span>
        );
      case 'lineint':
        return (
          <span
            data-testid="tpl-lineint"
            className="inline-flex items-center mx-1 gap-1 flex-nowrap whitespace-nowrap"
          >
            <span className="inline-flex flex-col items-center text-[10.5px]">
              {renderSlot(node.tHi)}
              <span className="text-[#FCD34D] text-[26px] leading-none my-0.5 select-none">∮</span>
              {renderSlot(node.tLo)}
            </span>
            {renderSlot(node.body)}
            <span className="text-[#92959D] text-[12px] select-none whitespace-nowrap">ds</span>
            <span className="inline-flex items-center gap-0.5 text-[11px] text-[#92959D] whitespace-nowrap">
              <span className="select-none">r(t)=</span>
              {renderSlot(node.curve)}
            </span>
          </span>
        );
      case 'surfint':
        return (
          <span
            data-testid="tpl-surfint"
            className="inline-flex items-center mx-1 gap-1 flex-nowrap whitespace-nowrap"
          >
            <span className="inline-flex flex-col items-center text-[10.5px]">
              <span className="inline-flex items-center gap-0.5">
                {renderSlot(node.vHi)}
                <span className="text-[#666971] select-none">,</span>
                {renderSlot(node.uHi)}
              </span>
              <span className="inline-flex items-end leading-none my-0.5 select-none">
                <span className="text-[#FCD34D] text-[26px]">∬</span>
                <span className="text-[#FCD34D] text-[11px] font-semibold -ml-0.5 mb-0.5">S</span>
              </span>
              <span className="inline-flex items-center gap-0.5">
                {renderSlot(node.vLo)}
                <span className="text-[#666971] select-none">,</span>
                {renderSlot(node.uLo)}
              </span>
            </span>
            {renderSlot(node.body)}
            <span className="text-[#92959D] text-[12px] select-none whitespace-nowrap">dS</span>
            <span className="inline-flex items-center gap-0.5 text-[11px] text-[#92959D] whitespace-nowrap">
              <span className="select-none">r(u,v)=</span>
              {renderSlot(node.surf)}
            </span>
          </span>
        );
      case 'deriv': {
        const dSym = node.isPartial ? '∂' : 'd';
        const orderLabel = node.order
          ? node.order.children
              .map((c) => (c.kind === 'text' ? c.text : ''))
              .join('')
              .trim() || 'n'
          : '';
        return (
          <span
            data-testid={node.order ? 'tpl-nthderiv' : node.isPartial ? 'tpl-partial' : 'tpl-deriv'}
            className="inline-flex items-center mx-1 gap-1"
          >
            <span className="inline-flex flex-col items-center text-[12px] text-[#FCD34D]">
              <span className="border-b border-[#FCD34D] px-1 inline-flex items-start">
                <span>{dSym}</span>
                {node.order && <span className="text-[10px] -mt-1 ml-0.5">{renderSlot(node.order)}</span>}
              </span>
              <span className="inline-flex items-center pt-0.5">
                <span>{dSym}</span>
                {renderSlot(node.varSlot)}
                {node.order && (
                  <sup className="text-[10px] -mt-2 ml-0.5 text-[#FCD34D] font-semibold leading-none">
                    {orderLabel}
                  </sup>
                )}
              </span>
            </span>
            <span className="text-[#92959D] select-none">(</span>
            {renderSlot(node.body)}
            <span className="text-[#92959D] select-none">)</span>
          </span>
        );
      }
      case 'vector_op': {
        const opSym =
          node.op === 'grad'
            ? '∇'
            : node.op === 'div'
            ? '∇·'
            : node.op === 'curl'
            ? '∇×'
            : '∇²';
        return (
          <span
            data-testid={`tpl-${node.op}`}
            className="inline-flex items-center mx-1 gap-0.5 flex-nowrap whitespace-nowrap"
          >
            <span className="text-[#C4B5FD] text-[20px] font-semibold leading-none select-none">{opSym}</span>
            <span className="text-[#92959D] text-[18px] select-none">(</span>
            {renderSlot(node.body)}
            <span className="text-[#92959D] text-[18px] select-none">)</span>
            <span className="inline-flex items-center text-[10.5px] text-[#92959D] ml-0.5">
              <span className="select-none">wrt</span>
              {renderSlot(node.vars)}
            </span>
          </span>
        );
      }
      case 'transform': {
        const opSym =
          node.op === 'laplace'
            ? 'ℒ'
            : node.op === 'invlaplace'
            ? 'ℒ⁻¹'
            : node.op === 'fourier'
            ? 'ℱ'
            : 'ℱ⁻¹';
        return (
          <span
            data-testid={`tpl-${node.op}`}
            className="inline-flex items-center mx-1 gap-0.5 flex-wrap"
          >
            <span className="text-[#C4B5FD] text-[20px] font-semibold leading-none select-none">{opSym}</span>
            <span className="text-[#92959D] text-[20px] select-none">{'{'}</span>
            {renderSlot(node.body)}
            <span className="text-[#92959D] text-[20px] select-none">{'}'}</span>
            <span className="inline-flex items-center gap-0.5 text-[10.5px] text-[#92959D] ml-0.5">
              {renderSlot(node.fromVar)}
              <span className="select-none">→</span>
              {renderSlot(node.toVar)}
            </span>
          </span>
        );
      }
      case 'matrix':
        return (
          <span className="inline-flex flex-col gap-1 px-2 py-1 mx-1 border-l-2 border-r-2 border-[#E8E9EC] rounded">
            {node.cells.map((row, rIdx) => (
              <div key={rIdx} className="flex items-center gap-1.5">
                {row.map((cell) => (
                  <React.Fragment key={cell.id}>{renderSlot(cell)}</React.Fragment>
                ))}
              </div>
            ))}
          </span>
        );
      case 'vector':
        return (
          <span className="inline-flex items-center mx-1 gap-0.5">
            <span className="text-[24px] leading-none text-[#C4B5FD] select-none">⟨</span>
            {node.cells.map((cell, cIdx) => (
              <React.Fragment key={cell.id}>
                {cIdx > 0 && <span className="text-[#92959D] text-sm px-0.5">,</span>}
                {renderSlot(cell)}
              </React.Fragment>
            ))}
            <span className="text-[24px] leading-none text-[#C4B5FD] select-none">⟩</span>
          </span>
        );
      case 'unit':
        return null;
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs text-[#92959D]">
          <span className="font-medium">Expression Input</span>
          <span aria-hidden="true" className="text-[#666971]">·</span>
          <span className="text-[#1685F8] font-medium" data-testid="detected-problem-type">
            {problemTypeLabel}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onUndo}
            disabled={!canUndo}
            aria-label="Undo"
            data-tooltip="Undo (Ctrl/Cmd+Z)"
            className="w-8 h-8 cad-btn-secondary inline-flex items-center justify-center disabled:opacity-35 disabled:cursor-not-allowed"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onRedo}
            disabled={!canRedo}
            aria-label="Redo"
            data-tooltip="Redo (Ctrl/Cmd+Shift+Z)"
            className="w-8 h-8 cad-btn-secondary inline-flex items-center justify-center disabled:opacity-35 disabled:cursor-not-allowed"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div
        onClick={focusEditor}
        className="bg-[#1B1C20] border border-[#3F424A] focus-within:border-[#1685F8] focus-within:ring-2 focus-within:ring-[#1685F8]/18 rounded-[10px] px-4 py-3.5 min-h-[116px] flex items-center overflow-x-auto transition-colors shadow-[inset_0_2px_6px_rgba(0,0,0,0.30)]"
      >
        {renderSlot(doc.rootSlot, true)}
      </div>

      {onSelectCommandFromPalette && (
        <CommandPalette
          open={cmdPaletteOpen}
          query={cmdMatch?.query || ''}
          onSelect={(cmd) => {
            if (cmdMatch) {
              setDismissedCmdKey(null);
              onSelectCommandFromPalette(cmd, cmdMatch.length);
              focusEditor();
            }
          }}
          onClose={() => {
            if (cmdMatch) setDismissedCmdKey(cmdMatch.token);
            focusEditor();
          }}
        />
      )}
    </div>
  );
};
