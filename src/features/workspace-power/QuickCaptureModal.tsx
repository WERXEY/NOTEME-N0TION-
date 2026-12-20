import React, { useState } from 'react';
import { CheckSquare, FileText, List, X, Zap } from 'lucide-react';

interface QuickCaptureModalProps {
  open: boolean;
  onClose: () => void;
  onCapture: (text: string, kind: 'paragraph' | 'todo' | 'bullet') => void;
}

export const QuickCaptureModal: React.FC<QuickCaptureModalProps> = ({
  open,
  onClose,
  onCapture,
}) => {
  const [text, setText] = useState('');
  const [kind, setKind] = useState<'paragraph' | 'todo' | 'bullet'>('todo');

  if (!open) return null;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    onCapture(text.trim(), kind);
    setText('');
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 p-4 pt-24 backdrop-blur-xs"
      onClick={onClose}
    >
      <form
        onSubmit={submit}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg rounded-2xl border border-neutral-200 bg-white p-4 shadow-2xl dark:border-neutral-800 dark:bg-neutral-900"
      >
        <div className="mb-3 flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-neutral-800 dark:text-neutral-100">
            <Zap className="h-4 w-4 text-amber-500" />
            Capture rapide vers la note du jour
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer la capture rapide"
            className="rounded-lg p-1 text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <textarea
          autoFocus
          rows={3}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') submit(e);
            if (e.key === 'Escape') onClose();
          }}
          placeholder="Notez une idée, une tâche ou un rappel… (Ctrl+Entrée pour enregistrer)"
          className="w-full rounded-xl border border-neutral-200 bg-neutral-50 px-3 py-2 text-sm text-neutral-900 outline-none focus:border-blue-500 dark:border-neutral-700 dark:bg-neutral-950 dark:text-neutral-100"
        />

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1">
            {(
              [
                { id: 'todo', label: 'Tâche', icon: CheckSquare },
                { id: 'bullet', label: 'Puce', icon: List },
                { id: 'paragraph', label: 'Note', icon: FileText },
              ] as const
            ).map((opt) => {
              const Icon = opt.icon;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setKind(opt.id)}
                  className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                    kind === opt.id
                      ? 'bg-blue-600 text-white'
                      : 'bg-neutral-100 text-neutral-600 hover:bg-neutral-200 dark:bg-neutral-800 dark:text-neutral-300'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {opt.label}
                </button>
              );
            })}
          </div>
          <button
            type="submit"
            disabled={!text.trim()}
            className="rounded-lg bg-neutral-900 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-neutral-800 disabled:opacity-40 dark:bg-neutral-100 dark:text-neutral-900 dark:hover:bg-white"
          >
            Ajouter au Journal
          </button>
        </div>
      </form>
    </div>
  );
};
