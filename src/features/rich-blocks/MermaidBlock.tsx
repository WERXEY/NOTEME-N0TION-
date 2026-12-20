import React, { useEffect, useId, useState } from 'react';
import { Check, Edit3, GitFork } from 'lucide-react';

interface MermaidBlockProps {
  code: string;
  isDark?: boolean;
  readOnly?: boolean;
  onChange: (nextCode: string) => void;
}

const MERMAID_TEMPLATES: ReadonlyArray<{ label: string; code: string }> = [
  {
    label: 'Organigramme',
    code: 'flowchart TD\n  A[Idée] --> B{Valide ?}\n  B -->|Oui| C[Développer]\n  B -->|Non| D[Itérer]',
  },
  {
    label: 'Séquence',
    code: 'sequenceDiagram\n  Utilisateur->>App: Crée une note\n  App->>Coffre: Sauvegarde locale\n  Coffre-->>App: OK',
  },
  {
    label: 'Timeline',
    code: 'timeline\n  title Feuille de route\n  Phase 1 : Fondation\n  Phase 2 : IA locale\n  Phase 3 : Productivité',
  },
];

function sanitizeSvgMarkup(rawSvg: string): string {
  if (typeof DOMParser === 'undefined') return '';
  const doc = new DOMParser().parseFromString(rawSvg, 'image/svg+xml');
  const svg = doc.querySelector('svg');
  if (!svg) return '';
  svg.querySelectorAll('script, foreignObject').forEach((el) => el.remove());
  svg.querySelectorAll('*').forEach((el) => {
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase();
      const val = attr.value.trim().toLowerCase();
      if (name.startsWith('on') || ((name === 'href' || name === 'xlink:href') && val.startsWith('javascript:'))) {
        el.removeAttribute(attr.name);
      }
    }
  });
  return svg.outerHTML;
}

export const MermaidBlock: React.FC<MermaidBlockProps> = ({
  code,
  isDark = false,
  readOnly = false,
  onChange,
}) => {
  const reactId = useId().replace(/[^a-zA-Z0-9]/g, '');
  const [editing, setEditing] = useState(!code.trim());
  const [svgHtml, setSvgHtml] = useState<string>('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const source = code.trim();
    if (!source) {
      setSvgHtml('');
      setError(null);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const mod = await import('mermaid');
        const mermaid = mod.default;
        mermaid.initialize({
          startOnLoad: false,
          securityLevel: 'strict',
          theme: isDark ? 'dark' : 'default',
        });
        const renderId = `mmd_${reactId}_${Date.now()}`;
        const { svg } = await mermaid.render(renderId, source);
        if (!active) return;
        setSvgHtml(sanitizeSvgMarkup(svg));
        setError(null);
      } catch (err) {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Diagramme Mermaid invalide.');
      }
    }, 220);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [code, isDark, reactId]);

  return (
    <div className="rounded-xl border border-neutral-200 bg-neutral-50/70 p-3 dark:border-neutral-800 dark:bg-neutral-900/50">
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-neutral-500">
          <GitFork className="h-3.5 w-3.5" />
          Diagramme Mermaid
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
            value={code}
            onChange={(e) => onChange(e.target.value)}
            rows={5}
            placeholder="flowchart TD&#10;  A[Début] --> B[Fin]"
            className="w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 font-mono text-xs text-neutral-800 outline-none focus:border-blue-500 dark:border-neutral-700 dark:bg-neutral-950 dark:text-neutral-100"
          />
          <div className="flex flex-wrap gap-1.5">
            {MERMAID_TEMPLATES.map((tpl) => (
              <button
                key={tpl.label}
                type="button"
                onClick={() => onChange(tpl.code)}
                className="rounded-md border border-neutral-200 bg-white px-2 py-0.5 text-[11px] text-neutral-600 hover:bg-neutral-100 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-300 dark:hover:bg-neutral-700"
              >
                Modèle : {tpl.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {error ? (
        <p className="rounded-lg bg-red-500/10 p-2 text-xs text-red-600 dark:text-red-400">
          {error}
        </p>
      ) : svgHtml ? (
        <div
          className="flex justify-center overflow-x-auto py-2 [&_svg]:max-w-full"
          dangerouslySetInnerHTML={{ __html: svgHtml }}
        />
      ) : (
        <p className="py-4 text-center text-xs text-neutral-400">
          Cliquez sur « Modifier » pour saisir un diagramme Mermaid.
        </p>
      )}
    </div>
  );
};
