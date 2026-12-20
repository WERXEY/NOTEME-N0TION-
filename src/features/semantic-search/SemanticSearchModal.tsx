import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Cpu,
  Database,
  MessageSquare,
  Search,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import type { AISettings, Page } from '../../types';
import { describeLocalError, streamLocalChat } from '../../utils/localAi';
import { applyTaskModel, resolveTaskModel } from '../model-routing';
import {
  buildRagPrompt,
  chunkPagesForIndex,
  rankHybridSearch,
  type IndexedNoteChunk,
  type SearchHit,
} from './engine';
import {
  buildLocalVectorIndex,
  clearIndexedChunks,
  fetchLocalEmbedding,
  loadIndexedChunks,
} from './vectorStore';

interface SemanticSearchModalProps {
  isOpen: boolean;
  pages: Page[];
  aiSettings: AISettings;
  onClose: () => void;
  onSelectPage: (pageId: string) => void;
  onOpenAiSettings: () => void;
}

interface RagMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  sources?: SearchHit[];
  isError?: boolean;
}

export function SemanticSearchModal({
  isOpen,
  pages,
  aiSettings,
  onClose,
  onSelectPage,
  onOpenAiSettings,
}: SemanticSearchModalProps) {
  const [tab, setTab] = useState<'search' | 'chat'>('search');
  const [query, setQuery] = useState('');
  const [chunks, setChunks] = useState<IndexedNoteChunk[]>([]);
  const [indexing, setIndexing] = useState(false);
  const [indexPct, setIndexPct] = useState(0);
  const [indexLabel, setIndexLabel] = useState('');
  const [indexNotice, setIndexNotice] = useState<string | null>(null);

  const [hits, setHits] = useState<SearchHit[]>([]);
  const [searching, setSearching] = useState(false);

  const [question, setQuestion] = useState('');
  const [messages, setMessages] = useState<RagMessage[]>([]);
  const [chatBusy, setChatBusy] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const activePageIds = useMemo(
    () => new Set(pages.filter((p) => !p.isDeleted).map((p) => p.id)),
    [pages]
  );
  const liveFallbackChunks = useMemo(() => chunkPagesForIndex(pages), [pages]);
  const validIndexedChunks = useMemo(
    () => chunks.filter((c) => activePageIds.has(c.pageId)),
    [chunks, activePageIds]
  );
  const activeChunks = validIndexedChunks.length > 0 ? validIndexedChunks : liveFallbackChunks;
  const embeddedCount = useMemo(
    () => validIndexedChunks.filter((c) => Array.isArray(c.embedding) && c.embedding.length > 0).length,
    [validIndexedChunks]
  );

  const handleClose = useCallback(() => {
    abortRef.current?.abort();
    onClose();
  }, [onClose]);

  useEffect(() => {
    if (!isOpen) return;
    void loadIndexedChunks().then((loaded) => setChunks(loaded));
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        handleClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, handleClose]);

  // Recherche lexicale instantanée pendant la saisie
  useEffect(() => {
    if (!isOpen || !query.trim()) {
      setHits([]);
      return;
    }
    setHits(rankHybridSearch(query, activeChunks, undefined, 8));
  }, [isOpen, query, activeChunks]);

  const handleRunSemanticSearch = async () => {
    if (!query.trim()) return;
    setSearching(true);
    setIndexNotice(null);
    try {
      let queryVec: number[] | undefined;
      if (embeddedCount > 0) {
        queryVec = await fetchLocalEmbedding(query, aiSettings);
      }
      setHits(rankHybridSearch(query, activeChunks, queryVec, 10));
    } catch (err) {
      setHits(rankHybridSearch(query, activeChunks, undefined, 10));
      setIndexNotice(
        err instanceof Error
          ? `${err.message} — résultats affichés en mode lexical.`
          : 'Recherche lexicale utilisée.'
      );
    } finally {
      setSearching(false);
    }
  };

  const handleReindex = async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setIndexing(true);
    setIndexPct(0);
    setIndexNotice(null);
    try {
      const res = await buildLocalVectorIndex(pages, aiSettings, {
        signal: controller.signal,
        onProgress: (pct, label) => {
          setIndexPct(pct);
          setIndexLabel(label);
        },
      });
      setChunks(res.chunks);
      if (res.warning) {
        setIndexNotice(res.warning);
      } else {
        setIndexNotice(
          `Index local mis à jour : ${res.chunks.length} extraits (${res.embeddingsCount} vecteurs).`
        );
      }
    } catch (err) {
      if (!(err instanceof DOMException && err.name === 'AbortError')) {
        setIndexNotice(err instanceof Error ? err.message : 'Erreur d’indexation.');
      }
    } finally {
      setIndexing(false);
    }
  };

  const handleClearIndex = async () => {
    await clearIndexedChunks();
    setChunks([]);
    setIndexNotice('Index IndexedDB vidé.');
  };

  const handleAskNotes = async () => {
    const q = question.trim();
    if (!q || chatBusy) return;
    setQuestion('');
    setChatBusy(true);

    let qVec: number[] | undefined;
    if (embeddedCount > 0) {
      try {
        qVec = await fetchLocalEmbedding(q, aiSettings);
      } catch {
        qVec = undefined;
      }
    }

    const sources = rankHybridSearch(q, activeChunks, qVec, 5);
    const userMsg: RagMessage = {
      id: `u_${Date.now()}`,
      role: 'user',
      content: q,
    };
    const assistantId = `a_${Date.now()}`;
    setMessages((prev) => [
      ...prev,
      userMsg,
      { id: assistantId, role: 'assistant', content: '', sources },
    ]);

    if (sources.length === 0) {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantId
            ? {
                ...m,
                content:
                  'Aucun extrait pertinent trouvé dans vos notes locales. Essayez d’autres mots-clés ou indexez votre espace.',
              }
            : m
        )
      );
      setChatBusy(false);
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const routedSettings = applyTaskModel(aiSettings, 'writing');
      const answer = await streamLocalChat({
        settings: routedSettings,
        signal: controller.signal,
        messages: [
          { role: 'system', content: aiSettings.systemPrompt },
          { role: 'user', content: buildRagPrompt(q, sources) },
        ],
        onToken: (_delta, full) => {
          setMessages((prev) =>
            prev.map((m) => (m.id === assistantId ? { ...m, content: full } : m))
          );
        },
      });
      setMessages((prev) =>
        prev.map((m) => (m.id === assistantId ? { ...m, content: answer } : m))
      );
    } catch (err) {
      const msg = describeLocalError(err, aiSettings);
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantId
            ? {
                ...m,
                isError: true,
                content: `${msg}\n\nExtraits trouvés localement ci-dessous.`,
              }
            : m
        )
      );
    } finally {
      setChatBusy(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Recherche sémantique et discuter avec mes notes"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-[1px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <div className="w-full max-w-[740px] max-h-[90vh] flex flex-col overflow-hidden rounded-xl bg-white dark:bg-[#1E1E1E] border border-[#37352F]/12 dark:border-white/12 shadow-[0_24px_64px_rgba(0,0,0,0.28)]">
        {/* En-tête */}
        <div className="px-5 py-3.5 border-b border-[#37352F]/10 dark:border-white/10 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <Database className="w-4 h-4 text-[#2383E2] dark:text-[#58A6F5] shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-[#37352F] dark:text-white truncate">
                Recherche sémantique &amp; Discuter avec mes notes
              </h2>
              <p className="text-[11px] text-[#37352F]/55 dark:text-white/50 truncate">
                Index local IndexedDB · Embeddings : <code className="font-mono">{resolveTaskModel(aiSettings, 'embeddings')}</code>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Fermer la recherche sémantique"
            className="p-1.5 rounded-md hover:bg-[#37352F]/[0.06] dark:hover:bg-white/[0.08] text-[#37352F]/60 dark:text-white/60"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Barre indexation locale */}
        <div className="px-5 py-2.5 bg-[#FAFAF9] dark:bg-[#232323] border-b border-[#37352F]/8 dark:border-white/8 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
          <span className="text-[#37352F]/65 dark:text-white/60 tabular-nums">
            {chunks.length > 0
              ? `Indexé : ${chunks.length} extraits (${embeddedCount} vecteurs)`
              : `Mode lexical prêt (${liveFallbackChunks.length} extraits) — indexez pour activer les vecteurs`}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={indexing}
              onClick={() => void handleReindex()}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#2383E2] text-white font-medium hover:bg-[#1A6FC4] disabled:opacity-45"
            >
              <Cpu className="w-3 h-3" />
              {indexing ? `Indexation ${indexPct}%…` : 'Indexer en local'}
            </button>
            {chunks.length > 0 && (
              <button
                type="button"
                onClick={() => void handleClearIndex()}
                aria-label="Vider l'index IndexedDB"
                className="p-1 rounded hover:bg-[#37352F]/[0.08] dark:hover:bg-white/[0.1] text-[#37352F]/55 dark:text-white/50 hover:text-rose-600"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {indexing && (
          <div className="px-5 py-1.5 bg-[#F7F7F5] dark:bg-[#262626] border-b border-[#37352F]/8 dark:border-white/8 space-y-1 shrink-0">
            <div className="h-1.5 rounded-full bg-[#37352F]/10 dark:bg-white/10 overflow-hidden">
              <div className="h-full bg-[#2383E2] transition-all" style={{ width: `${indexPct}%` }} />
            </div>
            <div className="text-[10px] text-[#37352F]/55 dark:text-white/50 truncate">{indexLabel}</div>
          </div>
        )}

        {/* Onglets */}
        <div className="px-5 flex gap-2 border-b border-[#37352F]/10 dark:border-white/10 shrink-0">
          <button
            type="button"
            onClick={() => setTab('search')}
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border-b-2 -mb-px ${
              tab === 'search'
                ? 'border-[#2383E2] text-[#2383E2] dark:text-[#58A6F5]'
                : 'border-transparent text-[#37352F]/60 dark:text-white/55'
            }`}
          >
            <Search className="w-3.5 h-3.5" />
            Recherche hybride
          </button>
          <button
            type="button"
            onClick={() => setTab('chat')}
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border-b-2 -mb-px ${
              tab === 'chat'
                ? 'border-[#2383E2] text-[#2383E2] dark:text-[#58A6F5]'
                : 'border-transparent text-[#37352F]/60 dark:text-white/55'
            }`}
          >
            <MessageSquare className="w-3.5 h-3.5" />
            Discuter avec mes notes
          </button>
        </div>

        {/* Corps */}
        <div className="flex-1 overflow-y-auto notion-scroll p-5 space-y-3">
          {indexNotice && (
            <div className="p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/25 border border-amber-200 dark:border-amber-900/40 flex items-start justify-between gap-2 text-xs text-amber-900 dark:text-amber-200">
              <span className="flex items-start gap-2">
                <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                {indexNotice}
              </span>
              <button
                type="button"
                onClick={onOpenAiSettings}
                className="underline shrink-0 text-[11px]"
              >
                Configurer
              </button>
            </div>
          )}

          {tab === 'search' && (
            <>
              <div className="flex gap-2">
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void handleRunSemanticSearch();
                  }}
                  placeholder="Recherchez une idée, un concept ou une phrase…"
                  className="flex-1 px-3 py-2 text-xs rounded-lg bg-[#F7F7F5] dark:bg-[#262626] border border-[#37352F]/12 dark:border-white/12 text-[#37352F] dark:text-white focus:outline-none focus:border-[#2383E2]"
                />
                <button
                  type="button"
                  disabled={searching || !query.trim()}
                  onClick={() => void handleRunSemanticSearch()}
                  className="px-3.5 py-2 text-xs font-medium rounded-lg bg-[#2383E2] text-white hover:bg-[#1A6FC4] disabled:opacity-45"
                >
                  {searching ? '…' : 'Chercher'}
                </button>
              </div>

              {hits.length === 0 ? (
                <div className="py-10 text-center text-xs text-[#37352F]/45 dark:text-white/40">
                  {query.trim()
                    ? 'Aucun résultat pertinent dans vos notes.'
                    : 'Saisissez une requête pour explorer vos notes par sens et mots-clés.'}
                </div>
              ) : (
                <div className="space-y-2">
                  {hits.map((hit) => (
                    <button
                      key={hit.pageId}
                      type="button"
                      onClick={() => {
                        onSelectPage(hit.pageId);
                        handleClose();
                      }}
                      className="w-full text-left p-3 rounded-lg border border-[#37352F]/10 dark:border-white/10 hover:bg-[#F7F7F5] dark:hover:bg-[#262626] transition-colors space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[#37352F] dark:text-white truncate">
                          {hit.pageIcon} {hit.pageTitle}
                        </span>
                        <span className="text-[10px] font-mono text-[#37352F]/50 dark:text-white/45 tabular-nums shrink-0">
                          {Math.round(hit.score * 100)} % · {hit.mode === 'hybrid' ? 'hybride' : hit.mode === 'semantic' ? 'vecteur' : 'lexical'}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#37352F]/65 dark:text-white/60 line-clamp-2 leading-relaxed">
                        {hit.snippet}
                      </p>
                    </button>
                  ))}
                </div>
              )}
            </>
          )}

          {tab === 'chat' && (
            <div className="space-y-3">
              {messages.length === 0 ? (
                <div className="py-10 text-center text-xs text-[#37352F]/45 dark:text-white/40 space-y-1">
                  <div>Posez une question à propos de tout votre espace local.</div>
                  <div className="text-[11px]">
                    Ex. « Quelles sont les prochaines étapes de la roadmap ? »
                  </div>
                </div>
              ) : (
                messages.map((m) => (
                  <div
                    key={m.id}
                    className={`p-3 rounded-lg text-xs leading-relaxed space-y-2 ${
                      m.role === 'user'
                        ? 'bg-[#2383E2]/10 dark:bg-[#3D98F0]/15 text-[#37352F] dark:text-white ml-8'
                        : m.isError
                          ? 'bg-amber-50 dark:bg-amber-950/25 border border-amber-200 dark:border-amber-900/40 text-amber-900 dark:text-amber-200 mr-4'
                          : 'bg-[#F7F7F5] dark:bg-[#252525] text-[#37352F] dark:text-white/90 mr-4'
                    }`}
                  >
                    <div className="whitespace-pre-wrap">{m.content || 'Réflexion locale…'}</div>
                    {m.sources && m.sources.length > 0 && (
                      <div className="pt-2 border-t border-[#37352F]/10 dark:border-white/10 flex flex-wrap gap-1.5">
                        {m.sources.map((s, idx) => (
                          <button
                            key={s.pageId}
                            type="button"
                            onClick={() => {
                              onSelectPage(s.pageId);
                              handleClose();
                            }}
                            className="px-2 py-0.5 rounded bg-white dark:bg-[#303030] border border-[#37352F]/12 dark:border-white/12 text-[10px] hover:border-[#2383E2]"
                          >
                            [Source {idx + 1}] {s.pageIcon} {s.pageTitle}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          )}
        </div>

        {/* Barre question RAG */}
        {tab === 'chat' && (
          <div className="px-5 py-3 border-t border-[#37352F]/10 dark:border-white/10 bg-[#FAFAF9] dark:bg-[#222222] flex gap-2 shrink-0">
            <input
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void handleAskNotes();
                }
              }}
              placeholder="Posez une question à vos notes locales…"
              className="flex-1 px-3 py-2 text-xs rounded-lg bg-white dark:bg-[#2A2A2A] border border-[#37352F]/12 dark:border-white/12 text-[#37352F] dark:text-white focus:outline-none focus:border-[#2383E2]"
            />
            <button
              type="button"
              disabled={chatBusy || !question.trim()}
              onClick={() => void handleAskNotes()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#2383E2] text-white text-xs font-medium hover:bg-[#1A6FC4] disabled:opacity-45"
            >
              <Send className="w-3.5 h-3.5" />
              Envoyer
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
