import React, { useMemo, useState } from 'react';
import katex from 'katex';
import 'katex/dist/katex.min.css';
import { Check, Edit3, Sigma } from 'lucide-react';

interface MathBlockProps {
  latex: string;
  readOnly?: boolean;
  onChange: (nextLatex: string) => void;
}

const MATH_SNIPPETS: ReadonlyArray<{ label: string; value: string }> = [
  { label: 'Fraction', value: '\\frac{a}{b}' },
  { label: 'Somme', value: '\\sum_{i=1}^{n} x_i' },
  { label: 'Intégrale', value: '\\int_{a}^{b} f(x)\\,dx' },
  { label: 'Racine', value: '\\sqrt{x^2 + y^2}' },
  { label: 'Matrice', value: '\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}' },
];

export const MathBlock: React.FC<MathBlockProps> = ({ latex, readOnly = false, onChange }) => {
  const [editing, setEditing] = useState(!latex.trim());

  const rendered = useMemo(() => {
    try {
      const html = katex.renderToString(latex || 'E = mc^2', {
        displayMode: true,
        throwOnError: false,
        strict: 'ignore',
        trust: false,
      });
      return { html, error: null as string | null };
    } catch (err) {
      return {
        html: '',
        error: err instanceof Error ? err.message : 'Erreur de syntaxe LaTeX.',
      };
    }
  }, [latex]);

  return (
    <div className="rounded-xl border border-neutral-200 bg-neutral-50/70 p-3 dark:border-neutral-800 dark:bg-neutral-900/50">
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-neutral-500">
          <Sigma className="h-3.5 w-3.5" />
          Équation LaTeX
        </span>
        {!readOnly && (
          <button
            type="button"
            onClick={() => setEditing((v) => !v)}
            className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium text-neutral-600 transition hover:bg-neutral-200/70 dark:text-neutral-300 dark:hover:bg-neutral-800"
          >
            {editing ? <Check className="h-3 w-3" /> : <Edit3 className="h-3 w-3" />}
            {editing ? 'Aperçu' : 'Modifier'}
          </button>
        )}
      </div>

      {editing && !readOnly && (
        <div className="mb-3 space-y-2">
          <textarea
            value={latex}
            onChange={(e) => onChange(e.target.value)}
            rows={2}
            placeholder="Ex : \int_0^\infty e^{-x^2}\,dx = \frac{\sqrt{\pi}}{2}"
            className="w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 font-mono text-xs text-neutral-800 outline-none focus:border-blue-500 dark:border-neutral-700 dark:bg-neutral-950 dark:text-neutral-100"
          />
          <div className="flex flex-wrap gap-1.5">
            {MATH_SNIPPETS.map((s) => (
              <button
                key={s.label}
                type="button"
                onClick={() => onChange(latex ? `${latex} ${s.value}` : s.value)}
                className="rounded-md border border-neutral-200 bg-white px-2 py-0.5 text-[11px] text-neutral-600 hover:bg-neutral-100 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-300 dark:hover:bg-neutral-700"
              >
                + {s.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {rendered.error ? (
        <p className="text-xs text-red-500">{rendered.error}</p>
      ) : (
        <div
          className="overflow-x-auto py-2 text-center text-neutral-900 dark:text-neutral-100"
          dangerouslySetInnerHTML={{ __html: rendered.html }}
        />
      )}
    </div>
  );
};
