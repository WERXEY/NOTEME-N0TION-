import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Copy,
  Cpu,
  FilePlus2,
  Plus,
  Send,
  Settings,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import type { AIConnectionInfo, AIMessage, AISettings, Block, Page } from '../types';
import { createId, pageToPlainText } from '../utils/workspaceLogic';
import { describeLocalError, streamLocalChat } from '../utils/localAi';
import {
  AiBlocksPreview,
  runStructuredAiBlocks,
  type AIBlockResponse,
} from '../features/ai-blocks';
import { applyTaskModel, resolveTaskModel } from '../features/model-routing';

interface AiPanelProps {
  isOpen: boolean;
  activePage: Page | null;
  pages: Page[];
  settings: AISettings;
  connection: AIConnectionInfo;
  queuedPrompt: string | null;
  onConsumeQueuedPrompt: () => void;
  onClose: () => void;
  onOpenSettings: () => void;
  onInsertIntoPage: (markdown: string) => void;
  onApplyBlocks?: (nextBlocks: Block[], summary: string) => void;
  onCreatePageFromAi: (title: string, markdown: string) => void;
  onNotify: (msg: string) => void;
}

const QUICK_PROMPTS = [
  'Résume cette page en 5 points clés',
  'Extrais les tâches concrètes en cases à cocher',
  'Améliore la structure et propose des sous-titres',
  'Trouve 5 idées complémentaires pertinentes',
];

export function AiPanel({
  isOpen,
  activePage,
  pages,
  settings,
  connection,
  queuedPrompt,
  onConsumeQueuedPrompt,
  onClose,
  onOpenSettings,
  onInsertIntoPage,
  onApplyBlocks,
  onCreatePageFromAi,
  onNotify,
}: AiPanelProps) {
  const [messages, setMessages] = useState<AIMessage[]>([]);
  const [input, setInput] = useState('');
  const [includeCurrentPage, setIncludeCurrentPage] = useState(true);
  const [extraPageIds, setExtraPageIds] = useState<string[]>([]);
  const [showContextPicker, setShowContextPicker] = useState(false);
  const [blocksMode, setBlocksMode] = useState(false);
  const [isStreaming, setIsStreaming] = useState(false);
  const [pendingBlocks, setPendingBlocks] = useState<{
    status: 'loading' | 'done' | 'error';
    prompt: string;
    attempt: number;
    maxAttempts: number;
    phase: 'generating' | 'retrying' | 'fallback_no_schema';
    rawText: string;
    response: AIBlockResponse | null;
    usedSchemaConstraint?: boolean;
    error?: string;
  } | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isStreaming]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const runBlocksMode = async (prompt: string) => {
    if (!activePage || !prompt.trim() || isStreaming) return;
    setInput('');
    setIsStreaming(true);

    const controller = new AbortController();
    abortRef.current = controller;

    const extraPages = extraPageIds
      .map((id) => pages.find((item) => item.id === id && !item.isDeleted))
      .filter((p): p is Page => Boolean(p && p.id !== activePage.id));
    const extraContext = extraPages
      .map((p) => `### Page de référence : ${p.title}\n${pageToPlainText(p).slice(0, 2000)}`)
      .join('\n\n');

    setPendingBlocks({
      status: 'loading',
      prompt,
      attempt: 1,
      maxAttempts: 3,
      phase: 'generating',
      rawText: '',
      response: null,
    });

    const routedStructured = applyTaskModel(settings, 'structured');
    try {
      const result = await runStructuredAiBlocks({
        settings: routedStructured,
        page: activePage,
        instruction: prompt,
        extraContext: extraContext || undefined,
        signal: controller.signal,
        onProgress: (p) => {
          setPendingBlocks((prev) =>
            prev
              ? {
                  ...prev,
                  status: 'loading',
                  attempt: p.attempt,
                  maxAttempts: p.maxAttempts,
                  phase: p.phase,
                  rawText: p.rawText,
                }
              : null
          );
        },
      });
      setPendingBlocks((prev) =>
        prev
          ? {
              ...prev,
              status: 'done',
              attempt: result.attempts,
              rawText: result.rawText,
              response: result.response,
              usedSchemaConstraint: result.usedSchemaConstraint,
            }
          : null
      );
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setPendingBlocks(null);
      } else {
        setPendingBlocks((prev) =>
          prev
            ? {
                ...prev,
                status: 'error',
                error: describeLocalError(err, routedStructured),
              }
            : null
        );
      }
    } finally {
      setIsStreaming(false);
      abortRef.current = null;
    }
  };

  const sendMessage = async (rawPrompt: string) => {
    const prompt = rawPrompt.trim();
    if (!prompt || isStreaming) return;
    if (blocksMode && activePage) {
      await runBlocksMode(prompt);
      return;
    }

    const contextPages: Page[] = [];
    if (includeCurrentPage && activePage) contextPages.push(activePage);
    for (const id of extraPageIds) {
      const p = pages.find((item) => item.id === id && !item.isDeleted);
      if (p && !contextPages.some((cp) => cp.id === p.id)) contextPages.push(p);
    }

    const contextText = contextPages
      .map((p) => `### Page : ${p.title}\n${pageToPlainText(p)}`)
      .join('\n\n---\n\n')
      .slice(0, 9000);

    const userMsg: AIMessage = {
      id: createId('msg'),
      role: 'user',
      content: prompt,
      createdAt: Date.now(),
      contextPageTitles: contextPages.map((p) => p.title || 'Sans titre'),
    };

    const routedWriting = applyTaskModel(settings, 'writing');
    const assistantId = createId('msg');
    const placeholderMsg: AIMessage = {
      id: assistantId,
      role: 'assistant',
      content: '',
      createdAt: Date.now(),
      model: routedWriting.model,
    };

    setMessages((prev) => [...prev, userMsg, placeholderMsg]);
    setInput('');
    setIsStreaming(true);

    const controller = new AbortController();
    abortRef.current = controller;

    const historyTurns = messages
      .filter((m) => !m.isError && m.content.trim())
      .slice(-8)
      .map((m) => ({
        role: m.role,
        content: m.content,
      }));

    const finalUserContent = contextText
      ? `Contexte de mon espace Notion :\n${contextText}\n\nMa demande :\n${prompt}`
      : prompt;

    try {
      const finalText = await streamLocalChat({
        settings: routedWriting,
        messages: [
          { role: 'system', content: routedWriting.systemPrompt },
          ...historyTurns,
          { role: 'user', content: finalUserContent },
        ],
        signal: controller.signal,
        onToken: (_delta, full) => {
          setMessages((prev) =>
            prev.map((m) => (m.id === assistantId ? { ...m, content: full } : m))
          );
        },
      });

      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantId
            ? { ...m, content: finalText || '(Réponse vide du modèle local)' }
            : m
        )
      );
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? { ...m, content: m.content || 'Génération interrompue.' }
              : m
          )
        );
      } else {
        const message = describeLocalError(err, routedWriting);
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? { ...m, isError: true, error: message, content: message }
              : m
          )
        );
      }
    } finally {
      setIsStreaming(false);
      abortRef.current = null;
    }
  };

  useEffect(() => {
    if (isOpen && queuedPrompt) {
      const p = queuedPrompt;
      onConsumeQueuedPrompt();
      void sendMessage(p);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, queuedPrompt]);

  if (!isOpen) return null;

  const otherPages = pages.filter((p) => !p.isDeleted && p.id !== activePage?.id);

  return (
    <aside
      aria-label="Assistant local GPT OSS 20B"
      className="fixed sm:static inset-y-0 right-0 z-40 w-full sm:w-[372px] shrink-0 bg-white dark:bg-[#1E1E1E] border-l border-[#37352F]/10 dark:border-white/10 flex flex-col"
    >
      {/* En-tête */}
      <div className="h-12 px-4 flex items-center justify-between gap-2 border-b border-[#37352F]/9 dark:border-white/9 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <Cpu className="w-4 h-4 text-[#2383E2] dark:text-[#58A6F5] shrink-0" />
          <div className="min-w-0">
            <div className="text-[13px] font-semibold text-[#37352F] dark:text-white/90 truncate">
              GPT OSS 20B
            </div>
            <div className="text-[11px] text-[#37352F]/50 dark:text-white/45 truncate">
              {connection.status === 'connected'
                ? `Local connecté · ${settings.provider}`
                : connection.status === 'error'
                  ? 'Serveur local non joignable'
                  : `${settings.provider} · ${settings.baseUrl}`}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {messages.length > 0 && (
            <button
              type="button"
              onClick={() => setMessages([])}
              aria-label="Effacer la conversation"
              title="Effacer la conversation"
              className="p-1.5 rounded hover:bg-[#37352F]/[0.07] dark:hover:bg-white/[0.08] text-[#37352F]/60 dark:text-white/60"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={onOpenSettings}
            aria-label="Paramètres GPT OSS 20B"
            title="Paramètres GPT OSS 20B"
            className="p-1.5 rounded hover:bg-[#37352F]/[0.07] dark:hover:bg-white/[0.08] text-[#37352F]/60 dark:text-white/60"
          >
            <Settings className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer le panneau GPT OSS"
            className="p-1.5 rounded hover:bg-[#37352F]/[0.07] dark:hover:bg-white/[0.08] text-[#37352F]/60 dark:text-white/60"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Corps de conversation */}
      <div className="flex-1 overflow-y-auto notion-scroll p-4 space-y-4">
        {pendingBlocks && activePage && (
          <AiBlocksPreview
            title="Outils de blocs"
            modelName={resolveTaskModel(settings, 'structured')}
            status={pendingBlocks.status}
            attempt={pendingBlocks.attempt}
            maxAttempts={pendingBlocks.maxAttempts}
            phase={pendingBlocks.phase}
            rawText={pendingBlocks.rawText}
            response={pendingBlocks.response}
            currentBlocks={activePage.blocks}
            error={pendingBlocks.error}
            usedSchemaConstraint={pendingBlocks.usedSchemaConstraint}
            onAccept={(nextBlocks, summary) => {
              onApplyBlocks?.(nextBlocks, summary);
              setPendingBlocks(null);
            }}
            onRegenerate={() => void runBlocksMode(pendingBlocks.prompt)}
            onCancel={() => {
              abortRef.current?.abort();
              setPendingBlocks(null);
            }}
            onStop={() => abortRef.current?.abort()}
            onOpenSettings={onOpenSettings}
          />
        )}

        {messages.length === 0 && !pendingBlocks ? (
          <div className="space-y-5 pt-4">
            <div>
              <h2 className="text-base font-semibold text-[#37352F] dark:text-white">
                Demandez à votre IA locale
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-[#37352F]/60 dark:text-white/55">
                Les requêtes sont envoyées directement depuis votre navigateur vers{' '}
                <span className="font-mono text-[11px]">{settings.baseUrl}</span> avec le modèle{' '}
                <span className="font-mono text-[11px]">{settings.model}</span>.
              </p>
            </div>

            {connection.status === 'error' && (
              <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/50 space-y-2">
                <div className="flex items-start gap-2 text-xs text-rose-800 dark:text-rose-300 leading-relaxed">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{connection.error}</span>
                </div>
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="text-xs font-medium text-rose-700 dark:text-rose-300 underline"
                >
                  Ouvrir le guide de connexion Ollama / LM Studio
                </button>
              </div>
            )}

            <div className="space-y-1.5">
              <div className="text-[11px] font-medium text-[#37352F]/45 dark:text-white/40">
                Suggestions rapides
              </div>
              {QUICK_PROMPTS.map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => void sendMessage(q)}
                  className="w-full text-left px-3 py-2 rounded-md text-xs text-[#37352F]/85 dark:text-white/80 bg-[#F7F7F5] dark:bg-[#262626] hover:bg-[#EFEFEC] dark:hover:bg-[#303030] transition-colors"
                >
                  {q}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((msg) => (
            <div key={msg.id} className="space-y-1.5">
              <div className="text-[11px] text-[#37352F]/45 dark:text-white/40 flex items-center gap-1.5">
                <span className="font-medium text-[#37352F]/70 dark:text-white/70">
                  {msg.role === 'user' ? 'Vous' : msg.model || 'GPT OSS 20B'}
                </span>
                {msg.contextPageTitles && msg.contextPageTitles.length > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="truncate">
                      Contexte : {msg.contextPageTitles.join(', ')}
                    </span>
                  </>
                )}
              </div>

              {msg.isError ? (
                <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/50 space-y-2.5">
                  <div className="flex items-start gap-2 text-xs text-rose-800 dark:text-rose-300 leading-relaxed">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{msg.error}</span>
                  </div>
                  <button
                    type="button"
                    onClick={onOpenSettings}
                    className="px-2.5 py-1 text-xs font-medium rounded bg-white dark:bg-[#2A2A2A] border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300 hover:bg-rose-50"
                  >
                    Configurer le serveur local
                  </button>
                </div>
              ) : (
                <div
                  className={`rounded-lg px-3.5 py-2.5 text-[13px] leading-relaxed whitespace-pre-wrap break-words ${
                    msg.role === 'user'
                      ? 'bg-[#F7F7F5] dark:bg-[#292929] text-[#37352F] dark:text-white/90'
                      : 'notion-ai-markdown text-[#37352F] dark:text-[#E0E0E0] border border-[#37352F]/8 dark:border-white/8'
                  }`}
                >
                  {msg.content || 'Réflexion locale…'}
                </div>
              )}

              {msg.role === 'assistant' && !msg.isError && msg.content && !isStreaming && (
                <div className="flex flex-wrap items-center gap-1 pt-0.5">
                  {activePage && (
                    <button
                      type="button"
                      onClick={() => onInsertIntoPage(msg.content)}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium text-[#2383E2] dark:text-[#58A6F5] hover:bg-[#2383E2]/[0.08]"
                    >
                      <Plus className="w-3 h-3" />
                      Insérer dans la page
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      onCreatePageFromAi(
                        `Note GPT OSS — ${new Date().toLocaleDateString('fr-FR')}`,
                        msg.content
                      )
                    }
                    className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] text-[#37352F]/65 dark:text-white/60 hover:bg-[#37352F]/[0.06] dark:hover:bg-white/[0.08]"
                  >
                    <FilePlus2 className="w-3 h-3" />
                    Nouvelle page
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(msg.content);
                      onNotify('Réponse copiée dans le presse-papiers.');
                    }}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] text-[#37352F]/65 dark:text-white/60 hover:bg-[#37352F]/[0.06] dark:hover:bg-white/[0.08]"
                  >
                    <Copy className="w-3 h-3" />
                    Copier
                  </button>
                </div>
              )}
            </div>
          ))
        )}
        <div ref={bottomRef} />
      </div>

      {/* Zone de saisie + sélection du contexte */}
      <div className="p-3 border-t border-[#37352F]/9 dark:border-white/9 space-y-2 shrink-0">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <label className="inline-flex items-center gap-1.5 text-[#37352F]/70 dark:text-white/65 cursor-pointer">
            <input
              type="checkbox"
              checked={includeCurrentPage}
              disabled={!activePage}
              onChange={(e) => setIncludeCurrentPage(e.target.checked)}
              className="rounded accent-[#2383E2]"
            />
            <span className="truncate max-w-[165px]">
              Inclure « {activePage?.title || 'aucune page'} »
            </span>
          </label>
          <button
            type="button"
            onClick={() => setShowContextPicker((prev) => !prev)}
            className="text-[#2383E2] dark:text-[#58A6F5] hover:underline whitespace-nowrap shrink-0"
          >
            + Autres pages ({extraPageIds.length})
          </button>
        </div>

        {activePage && onApplyBlocks && (
          <label className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-md bg-[#F7F7F5] dark:bg-[#252525] border border-[#37352F]/8 dark:border-white/8 text-[11px] cursor-pointer">
            <span className="text-[#37352F]/80 dark:text-white/80">
              Écrire avec les blocs (insert / update / delete)
            </span>
            <input
              type="checkbox"
              checked={blocksMode}
              onChange={(e) => setBlocksMode(e.target.checked)}
              className="accent-[#2383E2]"
            />
          </label>
        )}

        {showContextPicker && otherPages.length > 0 && (
          <div className="max-h-28 overflow-y-auto notion-scroll p-2 rounded-md bg-[#F7F7F5] dark:bg-[#252525] space-y-1 text-xs">
            {otherPages.map((p) => {
              const checked = extraPageIds.includes(p.id);
              return (
                <label
                  key={p.id}
                  className="flex items-center gap-2 px-1 py-0.5 cursor-pointer text-[#37352F]/80 dark:text-white/80"
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() =>
                      setExtraPageIds((prev) =>
                        checked ? prev.filter((id) => id !== p.id) : [...prev, p.id]
                      )
                    }
                    className="accent-[#2383E2]"
                  />
                  <span className="truncate">
                    {p.icon} {p.title || 'Sans titre'}
                  </span>
                </label>
              );
            })}
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void sendMessage(input);
          }}
          className="flex items-end gap-2 p-2 rounded-lg bg-[#F7F7F5] dark:bg-[#262626] border border-[#37352F]/10 dark:border-white/10 focus-within:border-[#2383E2]"
        >
          <textarea
            rows={2}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void sendMessage(input);
              }
            }}
            placeholder="Posez une question à GPT OSS 20B…"
            aria-label="Message pour GPT OSS 20B"
            className="flex-1 resize-none bg-transparent text-[13px] text-[#37352F] dark:text-white/90 placeholder:text-[#37352F]/40 dark:placeholder:text-white/35 focus:outline-none"
          />
          {isStreaming ? (
            <button
              type="button"
              onClick={() => abortRef.current?.abort()}
              aria-label="Interrompre la génération"
              className="p-2 rounded-md bg-rose-600 text-white hover:bg-rose-700 shrink-0"
            >
              <Square className="w-3.5 h-3.5" />
            </button>
          ) : (
            <button
              type="submit"
              disabled={!input.trim()}
              aria-label="Envoyer à GPT OSS 20B"
              className="p-2 rounded-md bg-[#2383E2] text-white hover:bg-[#1A6FC4] disabled:opacity-40 shrink-0"
            >
              <Send className="w-3.5 h-3.5" />
            </button>
          )}
        </form>
      </div>
    </aside>
  );
}
