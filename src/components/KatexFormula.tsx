import katex from 'katex';
import React, { useMemo } from 'react';
import { toMathDisplay } from '../math_engine/normalizer';

interface KatexFormulaProps {
  latex: string;
  fallback?: string;
  className?: string;
}

export const KatexFormula: React.FC<KatexFormulaProps> = ({ latex, fallback = '', className = '' }) => {
  const html = useMemo(() => {
    if (!latex) return '';
    try {
      return katex.renderToString(latex, {
        throwOnError: false,
        displayMode: false,
        strict: false,
      });
    } catch {
      return '';
    }
  }, [latex]);

  if (!html) {
    return <span className={className}>{toMathDisplay(fallback || latex)}</span>;
  }

  return (
    <span
      className={className}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
};
