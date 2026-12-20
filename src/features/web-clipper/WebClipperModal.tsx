import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, Globe, Loader2, X } from 'lucide-react';
import type { Block } from '../../types';
import { clipWebContentToBlocks, isValidHttpUrl } from './webClipLogic';

interface WebClipperModalProps {
  isOpen: boolean;
  hasActivePage?: boolean;
  onClose: () => void;
  onInsert: (payload: {
    destination: 'new_page' | 'active_page';
    title: string;
    blocks: Block[];
  }) => void;
}

export function WebClipperModal({
  isOpen,
  hasActivePage = true,
  onClose,
  onInsert,
}: WebClipperModalProps) {
  const [url, setUrl] = useState('');
  const [title, setTitle] = useState('');
  const [rawContent, setRawContent] = useState('');
  const [destination, setDestination] = useState<'new_page' | 'active_page'>('new_page');
  const [fetching, setFetching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const effectiveDestination: 'new_page' | 'active_page' = hasActivePage ? destination : 'new_page';

  const handleClose = useCallback(() => {
    onClose();
  }, [onClose]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        handleClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, handleClose]);

  const preview = useMemo(() => {
    if (!rawContent.trim()) return null;
    return clipWebContentToBlocks({ url, title, rawContent });
  }, [url, title, rawContent]);

  if (!isOpen) return null;

  const handleFetchUrl = async () => {
    setError(null);
    setInfo(null);
    const trimmed = url.trim();
    if (!isValidHttpUrl(trimmed)) {
      setError('Entrez une URL valide commençant par http:// ou https://.');
      return;
    }

    setFetching(true);
    try {
      let html = '';
      if (window.atelierDesktop?.webclip?.fetchUrl) {
        const res = await window.atelierDesktop.webclip.fetchUrl(trimmed);
        if (!res.ok || !res.html) {
          throw new Error(res.error || 'Récupération impossible.');
        }
        html = res.html;
      } else {
        const response = await fetch(trimmed);
        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`);
        }
        html = await response.text();
      }
      setRawContent(html);
      const clipped = clipWebContentToBlocks({ url: trimmed, title, rawContent: html });
      if (!title.trim() && clipped.title) setTitle(clipped.title);
      setInfo(`${clipped.blocks.length} bloc${clipped.blocks.length > 1 ? 's' : ''} détecté${clipped.blocks.length > 1 ? 's' : ''} depuis la page.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erreur réseau';
      setError(
        window.atelierDesktop?.webclip
          ? `Impossible de récupérer cette URL (${msg}). Collez le HTML ou le texte de l'article ci-dessous.`
          : `Le navigateur bloque la récupération directe (CORS : ${msg}). Collez simplement l'article ou le HTML ci-dessous (en version Desktop Electron, l'import par URL est direct).`
      );
    } finally {
      setFetching(false);
    }
  };

  const handleConfirm = () => {
    if (!preview) {
      setError('Collez du contenu HTML/texte ou récupérez une URL d’abord.');
      return;
    }
    onInsert({
      destination: effectiveDestination,
      title: preview.title,
      blocks: preview.blocks,
    });
    setUrl('');
    setTitle('');
    setRawContent('');
    setError(null);
    setInfo(null);
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Clip web"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-[1px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <div className="w-full max-w-[660px] max-h-[90vh] flex flex-col overflow-hidden rounded-xl bg-white dark:bg-[#1E1E1E] border border-[#37352F]/12 dark:border-white/12 shadow-[0_24px_64px_rgba(0,0,0,0.28)]">
        <div className="px-5 py-3.5 border-b border-[#37352F]/10 dark:border-white/10 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <Globe className="w-4 h-4 text-[#2383E2] dark:text-[#58A6F5]" />
            <div>
              <h2 className="text-sm font-semibold text-[#37352F] dark:text-white">
                Clip web
              </h2>
              <p className="text-[11px] text-[#37352F]/55 dark:text-white/50">
                Convertissez une page web ou du HTML/texte collé en blocs propres et locaux
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Fermer le clip web"
            className="p-1.5 rounded-md hover:bg-[#37352F]/[0.06] dark:hover:bg-white/[0.08] text-[#37352F]/60 dark:text-white/60"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto notion-scroll flex-1 space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="webclip-url" className="text-xs font-medium text-[#37352F]/75 dark:text-white/75">
              URL de la page (optionnel)
            </label>
            <div className="flex gap-2">
              <input
                id="webclip-url"
                type="url"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://exemple.fr/article"
                className="flex-1 px-3 py-2 text-xs rounded-md bg-[#F7F7F5] dark:bg-[#262626] border border-[#37352F]/12 dark:border-white/12 text-[#37352F] dark:text-white focus:outline-none focus:border-[#2383E2]"
              />
              <button
                type="button"
                onClick={handleFetchUrl}
                disabled={fetching || !url.trim()}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-[#37352F]/15 dark:border-white/15 bg-white dark:bg-[#2A2A2A] text-[#37352F] dark:text-white hover:bg-[#F3F3F1] dark:hover:bg-[#333333] disabled:opacity-50 whitespace-nowrap"
              >
                {fetching && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Récupérer
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="webclip-title" className="text-xs font-medium text-[#37352F]/75 dark:text-white/75">
              Titre de la note (auto-détecté si vide)
            </label>
            <input
              id="webclip-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ex. Guide de prise de notes efficace"
              className="w-full px-3 py-2 text-xs rounded-md bg-[#F7F7F5] dark:bg-[#262626] border border-[#37352F]/12 dark:border-white/12 text-[#37352F] dark:text-white focus:outline-none focus:border-[#2383E2]"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="webclip-content" className="text-xs font-medium text-[#37352F]/75 dark:text-white/75">
              Contenu HTML ou texte collé
            </label>
            <textarea
              id="webclip-content"
              rows={8}
              value={rawContent}
              onChange={(e) => setRawContent(e.target.value)}
              placeholder="Collez ici le HTML brut ou le texte d'un article…"
              className="w-full p-3 text-xs font-mono rounded-md bg-[#F7F7F5] dark:bg-[#262626] border border-[#37352F]/12 dark:border-white/12 text-[#37352F] dark:text-white focus:outline-none focus:border-[#2383E2] leading-relaxed"
            />
          </div>

          {error && (
            <div className="flex items-start gap-2 p-3 rounded-lg bg-amber-50 dark:bg-amber-950/35 border border-amber-200/80 dark:border-amber-800/60 text-xs text-amber-800 dark:text-amber-300">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {info && !error && (
            <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-emerald-50 dark:bg-emerald-950/35 border border-emerald-200/80 dark:border-emerald-800/60 text-xs text-emerald-800 dark:text-emerald-300">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              <span>{info}</span>
            </div>
          )}

          {preview && (
            <div className="p-3 rounded-lg bg-[#FAFAF9] dark:bg-[#252525] border border-[#37352F]/10 dark:border-white/10 text-xs text-[#37352F]/75 dark:text-white/75 flex items-center justify-between gap-2">
              <span className="truncate">
                Aperçu : <strong className="text-[#37352F] dark:text-white">{preview.title}</strong>
              </span>
              <span className="tabular-nums whitespace-nowrap text-[#37352F]/55 dark:text-white/50">
                {preview.blocks.length} bloc{preview.blocks.length > 1 ? 's' : ''}
              </span>
            </div>
          )}
        </div>

        <div className="px-5 py-3 border-t border-[#37352F]/10 dark:border-white/10 bg-[#FAFAF9] dark:bg-[#222222] flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-3 text-xs text-[#37352F]/75 dark:text-white/75">
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="radio"
                name="webclip-dest"
                checked={effectiveDestination === 'new_page'}
                onChange={() => setDestination('new_page')}
              />
              Nouvelle page
            </label>
            <label
              className={`inline-flex items-center gap-1.5 ${
                hasActivePage ? 'cursor-pointer' : 'cursor-not-allowed opacity-45'
              }`}
              title={hasActivePage ? undefined : 'Ouvrez une page pour y ajouter le contenu'}
            >
              <input
                type="radio"
                name="webclip-dest"
                disabled={!hasActivePage}
                checked={effectiveDestination === 'active_page'}
                onChange={() => setDestination('active_page')}
              />
              Ajouter à la page active
            </label>
          </div>

          <button
            type="button"
            onClick={handleConfirm}
            disabled={!preview}
            className="px-4 py-1.5 rounded-md text-xs font-medium bg-[#2383E2] hover:bg-[#1A6FC4] text-white disabled:opacity-50"
          >
            Importer en blocs
          </button>
        </div>
      </div>
    </div>
  );
}
