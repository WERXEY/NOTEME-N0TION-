import { useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Cpu,
  RefreshCw,
  X,
} from 'lucide-react';
import type { AIConnectionInfo, AIProvider, AISettings } from '../types';
import { AI_TASK_DEFINITIONS } from '../features/model-routing';
import { PROVIDER_PRESETS } from '../utils/localAi';

interface AiSettingsModalProps {
  isOpen: boolean;
  settings: AISettings;
  connection: AIConnectionInfo;
  onClose: () => void;
  onSave: (next: AISettings) => void;
  onTestConnection: (candidate: AISettings) => Promise<void>;
}

export function AiSettingsModal({
  isOpen,
  settings,
  connection,
  onClose,
  onSave,
  onTestConnection,
}: AiSettingsModalProps) {
  const [draft, setDraft] = useState<AISettings>(settings);
  const [copiedCmd, setCopiedCmd] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setDraft(settings);
    }
  }, [isOpen, settings]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const activePreset =
    PROVIDER_PRESETS.find((p) => p.id === draft.provider) ?? PROVIDER_PRESETS[0];

  const selectProvider = (provider: AIProvider) => {
    const preset = PROVIDER_PRESETS.find((p) => p.id === provider);
    if (!preset) return;
    setDraft((prev) => ({
      ...prev,
      provider,
      baseUrl: preset.baseUrl,
      model: preset.defaultModel,
    }));
  };

  const copyCommand = (cmd: string) => {
    void navigator.clipboard?.writeText(cmd);
    setCopiedCmd(cmd);
    setTimeout(() => setCopiedCmd(null), 1600);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/35 dark:bg-black/60"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Paramètres de l'IA locale GPT OSS 20B"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl max-h-[88vh] flex flex-col overflow-hidden rounded-xl bg-white dark:bg-[#1E1E1E] border border-[#37352F]/12 dark:border-white/12 shadow-[0_20px_56px_rgba(15,15,15,0.24)]"
      >
        {/* En-tête */}
        <div className="px-6 py-4 border-b border-[#37352F]/10 dark:border-white/10 flex items-center justify-between gap-3 shrink-0 bg-white dark:bg-[#1E1E1E]">
          <div className="flex items-center gap-2.5">
            <Cpu className="w-5 h-5 text-[#2383E2] dark:text-[#58A6F5]" />
            <div>
              <h2 className="text-base font-semibold text-[#37352F] dark:text-white">
                Configuration GPT OSS 20B (local)
              </h2>
              <p className="text-xs text-[#37352F]/55 dark:text-white/50">
                Votre navigateur dialogue directement avec le serveur installé sur votre ordinateur.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer les paramètres IA"
            className="p-1.5 rounded-md hover:bg-[#37352F]/[0.07] dark:hover:bg-white/[0.1] text-[#37352F]/60 dark:text-white/60"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto notion-scroll p-5 space-y-4">
          {/* Choix du moteur local */}
          <div className="space-y-2">
            <span className="text-xs font-medium text-[#37352F]/75 dark:text-white/75">
              Serveur local
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {PROVIDER_PRESETS.map((preset) => {
                const selected = draft.provider === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => selectProvider(preset.id)}
                    className={`p-3 rounded-lg border text-left transition-colors ${
                      selected
                        ? 'border-[#2383E2] bg-[#2383E2]/[0.06] dark:bg-[#3D98F0]/12'
                        : 'border-[#37352F]/12 dark:border-white/12 hover:bg-[#F7F7F5] dark:hover:bg-[#252525]'
                    }`}
                  >
                    <div className="text-[13px] font-semibold text-[#37352F] dark:text-white">
                      {preset.label}
                    </div>
                    <div className="mt-1 text-[11px] leading-snug text-[#37352F]/55 dark:text-white/50">
                      {preset.description}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* URL & Modèle */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label
                htmlFor="ai-base-url"
                className="block text-xs font-medium text-[#37352F]/75 dark:text-white/75"
              >
                Adresse du serveur local
              </label>
              <input
                id="ai-base-url"
                type="url"
                value={draft.baseUrl}
                onChange={(e) => setDraft({ ...draft, baseUrl: e.target.value })}
                placeholder="http://localhost:11434"
                className="w-full px-3 py-2 rounded-md text-xs font-mono bg-[#F7F7F5] dark:bg-[#262626] border border-[#37352F]/12 dark:border-white/12 text-[#37352F] dark:text-white"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="ai-model-name"
                className="block text-xs font-medium text-[#37352F]/75 dark:text-white/75"
              >
                Identifiant du modèle
              </label>
              <input
                id="ai-model-name"
                type="text"
                value={draft.model}
                onChange={(e) => setDraft({ ...draft, model: e.target.value })}
                placeholder="gpt-oss:20b"
                list="detected-local-models"
                className="w-full px-3 py-2 rounded-md text-xs font-mono bg-[#F7F7F5] dark:bg-[#262626] border border-[#37352F]/12 dark:border-white/12 text-[#37352F] dark:text-white"
              />
              {connection.models.length > 0 && (
                <datalist id="detected-local-models">
                  {connection.models.map((m) => (
                    <option key={m} value={m} />
                  ))}
                </datalist>
              )}
            </div>
          </div>

          {/* Bouton test + diagnostic réel */}
          <div className="p-4 rounded-lg bg-[#F7F7F5] dark:bg-[#242424] border border-[#37352F]/8 dark:border-white/10 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-medium text-[#37352F] dark:text-white/90">
                Vérification de la connexion locale
              </div>
              <button
                type="button"
                disabled={connection.status === 'checking'}
                onClick={() => void onTestConnection(draft)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-white dark:bg-[#2F2F2F] border border-[#37352F]/15 dark:border-white/15 hover:bg-[#EFEFEC] dark:hover:bg-[#3A3A3A] disabled:opacity-50"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${
                    connection.status === 'checking' ? 'animate-spin' : ''
                  }`}
                />
                {connection.status === 'checking' ? 'Test en cours…' : 'Tester la connexion'}
              </button>
            </div>

            {connection.status === 'connected' && (
              <div className="space-y-2 text-xs text-emerald-800 dark:text-emerald-300">
                <div className="flex items-center gap-2 font-medium">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span className="tabular-nums">
                    Connecté en {connection.latencyMs ?? 0} ms · {connection.models.length} modèle
                    {connection.models.length > 1 ? 's' : ''} détecté
                    {connection.models.length > 1 ? 's' : ''}
                  </span>
                </div>
                {connection.models.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {connection.models.map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setDraft((prev) => ({ ...prev, model: m }))}
                        className={`px-2 py-1 rounded font-mono text-[11px] border ${
                          draft.model === m
                            ? 'bg-emerald-600 text-white border-emerald-600'
                            : 'bg-white dark:bg-[#2B2B2B] text-[#37352F] dark:text-white/85 border-[#37352F]/15 dark:border-white/15'
                        }`}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {connection.status === 'error' && (
              <div className="flex items-start gap-2 text-xs text-rose-700 dark:text-rose-400 leading-relaxed">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{connection.error}</span>
              </div>
            )}

            {connection.status === 'unknown' && (
              <p className="text-xs text-[#37352F]/55 dark:text-white/50">
                Cliquez sur « Tester la connexion » pour vérifier si votre serveur local répond et récupérer la liste des modèles installés.
              </p>
            )}
          </div>

          {/* Guide de démarrage rapide pour le serveur sélectionné */}
          <div className="space-y-2">
            <div className="text-xs font-medium text-[#37352F]/75 dark:text-white/75">
              Commandes de démarrage ({activePreset.label})
            </div>
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-md bg-[#F7F7F5] dark:bg-[#252525] border border-[#37352F]/8 dark:border-white/8">
                <code className="text-[11px] font-mono text-[#37352F] dark:text-white/85 break-all">
                  {activePreset.commandHint}
                </code>
                {draft.provider === 'ollama' && (
                  <button
                    type="button"
                    onClick={() => copyCommand(activePreset.commandHint)}
                    aria-label="Copier la commande d'installation"
                    className="p-1 rounded hover:bg-[#37352F]/10 dark:hover:bg-white/10 shrink-0"
                  >
                    {copiedCmd === activePreset.commandHint ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                )}
              </div>
              <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-md bg-[#F7F7F5] dark:bg-[#252525] border border-[#37352F]/8 dark:border-white/8">
                <code className="text-[11px] font-mono text-[#37352F] dark:text-white/85 break-all">
                  {activePreset.corsHint}
                </code>
                {draft.provider === 'ollama' && (
                  <button
                    type="button"
                    onClick={() => copyCommand(activePreset.corsHint)}
                    aria-label="Copier la commande CORS Ollama"
                    className="p-1 rounded hover:bg-[#37352F]/10 dark:hover:bg-white/10 shrink-0"
                  >
                    {copiedCmd === activePreset.corsHint ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Paramètres avancés */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="space-y-1.5">
              <label
                htmlFor="ai-temp"
                className="flex items-center justify-between text-xs font-medium text-[#37352F]/75 dark:text-white/75"
              >
                <span>Température</span>
                <span className="font-mono tabular-nums">{draft.temperature.toFixed(1)}</span>
              </label>
              <input
                id="ai-temp"
                type="range"
                min={0}
                max={1.2}
                step={0.1}
                value={draft.temperature}
                onChange={(e) => setDraft({ ...draft, temperature: Number(e.target.value) })}
                className="w-full accent-[#2383E2]"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="ai-max-tokens"
                className="block text-xs font-medium text-[#37352F]/75 dark:text-white/75"
              >
                Tokens maximum
              </label>
              <input
                id="ai-max-tokens"
                type="number"
                min={128}
                max={16384}
                step={128}
                value={draft.maxTokens}
                onChange={(e) =>
                  setDraft({ ...draft, maxTokens: Math.max(128, Number(e.target.value) || 2048) })
                }
                className="w-full px-3 py-1.5 rounded-md text-xs font-mono tabular-nums bg-[#F7F7F5] dark:bg-[#262626] border border-[#37352F]/12 dark:border-white/12 text-[#37352F] dark:text-white"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="ai-api-key"
                className="block text-xs font-medium text-[#37352F]/75 dark:text-white/75"
              >
                Jeton local (optionnel)
              </label>
              <input
                id="ai-api-key"
                type="password"
                value={draft.apiKey}
                onChange={(e) => setDraft({ ...draft, apiKey: e.target.value })}
                placeholder="Vide pour Ollama"
                className="w-full px-3 py-1.5 rounded-md text-xs bg-[#F7F7F5] dark:bg-[#262626] border border-[#37352F]/12 dark:border-white/12 text-[#37352F] dark:text-white"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="ai-system-prompt"
              className="block text-xs font-medium text-[#37352F]/75 dark:text-white/75"
            >
              Instruction système
            </label>
            <textarea
              id="ai-system-prompt"
              rows={2}
              value={draft.systemPrompt}
              onChange={(e) => setDraft({ ...draft, systemPrompt: e.target.value })}
              className="w-full p-2.5 rounded-md text-xs leading-relaxed bg-[#F7F7F5] dark:bg-[#262626] border border-[#37352F]/12 dark:border-white/12 text-[#37352F] dark:text-white"
            />
          </div>

          {/* Choix du modèle local par tâche */}
          <div className="p-4 rounded-lg bg-[#F7F7F5] dark:bg-[#242424] border border-[#37352F]/8 dark:border-white/10 space-y-2.5">
            <div>
              <div className="text-xs font-medium text-[#37352F] dark:text-white/90">
                Choix du modèle par tâche (optionnel)
              </div>
              <p className="text-[11px] text-[#37352F]/55 dark:text-white/50">
                Laissez vide pour utiliser le modèle principal ({draft.model || 'gpt-oss:20b'}).
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {AI_TASK_DEFINITIONS.map((task) => (
                <div key={task.id} className="space-y-1">
                  <label
                    htmlFor={`task-model-${task.id}`}
                    className="block text-[11px] font-medium text-[#37352F]/75 dark:text-white/75"
                  >
                    {task.label}
                  </label>
                  <input
                    id={`task-model-${task.id}`}
                    type="text"
                    value={draft.taskModels?.[task.id] ?? ''}
                    list="detected-local-models"
                    placeholder={task.placeholder}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        taskModels: {
                          ...(prev.taskModels ?? {}),
                          [task.id]: e.target.value,
                        },
                      }))
                    }
                    className="w-full px-2.5 py-1.5 rounded-md text-xs font-mono bg-white dark:bg-[#2B2B2B] border border-[#37352F]/12 dark:border-white/12 text-[#37352F] dark:text-white"
                  />
                </div>
              ))}
            </div>
          </div>

          <label className="inline-flex items-center gap-2 text-xs text-[#37352F]/80 dark:text-white/80 cursor-pointer">
            <input
              type="checkbox"
              checked={draft.stream}
              onChange={(e) => setDraft({ ...draft, stream: e.target.checked })}
              className="accent-[#2383E2]"
            />
            Afficher la réponse en streaming mot à mot
          </label>
        </div>

        {/* Pied */}
        <div className="px-6 py-3.5 border-t border-[#37352F]/10 dark:border-white/10 flex items-center justify-end gap-2 bg-[#FAFAF9] dark:bg-[#222222] shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-2 text-xs font-medium rounded-md text-[#37352F]/75 dark:text-white/75 hover:bg-[#37352F]/[0.06] dark:hover:bg-white/[0.08]"
          >
            Annuler
          </button>
          <button
            type="button"
            onClick={() => {
              onSave(draft);
              onClose();
            }}
            className="px-4 py-2 text-xs font-medium rounded-md bg-[#2383E2] text-white hover:bg-[#1A6FC4]"
          >
            Enregistrer la configuration
          </button>
        </div>
      </div>
    </div>
  );
}
