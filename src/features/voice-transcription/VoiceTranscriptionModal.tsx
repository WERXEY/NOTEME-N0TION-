import { useCallback, useEffect, useRef, useState } from 'react';
import type { DragEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Cpu,
  Download,
  FileAudio,
  Mic,
  Pause,
  Play,
  Square,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { AISettings, Block, Page } from '../../types';
import { describeLocalError } from '../../utils/localAi';
import {
  AiBlocksPreview,
  runStructuredAiBlocks,
  type AIBlockResponse,
} from '../ai-blocks';
import { applyTaskModel, resolveTaskModel } from '../model-routing';
import { formatBytes, formatDuration } from './audioUtils';
import {
  WHISPER_LANGUAGES,
  WHISPER_MODELS,
  type TranscriptionOutputMode,
  type WhisperDownloadProgress,
  type WhisperLanguage,
  type WhisperModelId,
  type WhisperStatus,
} from './types';
import { useLiveMicTranscription } from './useLiveMicTranscription';
import { getWhisperBridge } from './whisperClient';

interface VoiceTranscriptionModalProps {
  isOpen: boolean;
  activePage: Page | null;
  aiSettings: AISettings;
  onClose: () => void;
  onOpenAiSettings: () => void;
  onInsertPlainText: (text: string) => void;
  onApplyStructuredBlocks: (nextBlocks: Block[], summary: string) => void;
  onCreateMeetingMinutes?: (transcript: string) => void;
}

export function VoiceTranscriptionModal({
  isOpen,
  activePage,
  aiSettings,
  onClose,
  onOpenAiSettings,
  onInsertPlainText,
  onApplyStructuredBlocks,
  onCreateMeetingMinutes,
}: VoiceTranscriptionModalProps) {
  const [tab, setTab] = useState<'mic' | 'file'>('mic');
  const [modelId, setModelId] = useState<WhisperModelId>('base');
  const [language, setLanguage] = useState<WhisperLanguage>('fr');
  const [outputMode, setOutputMode] = useState<TranscriptionOutputMode>('plain');

  const [whisperStatus, setWhisperStatus] = useState<WhisperStatus | null>(null);
  const [downloadProgress, setDownloadProgress] = useState<WhisperDownloadProgress | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  const [transcript, setTranscript] = useState('');
  const [fileBusy, setFileBusy] = useState(false);
  const [fileProgress, setFileProgress] = useState(0);
  const [fileName, setFileName] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);

  const [aiPreview, setAiPreview] = useState<{
    status: 'loading' | 'done' | 'error';
    attempt: number;
    maxAttempts: number;
    phase: 'generating' | 'retrying' | 'fallback_no_schema';
    rawText: string;
    response: AIBlockResponse | null;
    usedSchemaConstraint?: boolean;
    error?: string;
  } | null>(null);

  const aiAbortRef = useRef<AbortController | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const bridge = getWhisperBridge();

  const refreshStatus = useCallback(async () => {
    const b = getWhisperBridge();
    if (!b) return;
    try {
      const s = await b.getStatus();
      setWhisperStatus(s);
    } catch {
      // ignore status error
    }
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    void refreshStatus();

    const b = getWhisperBridge();
    if (!b) return;
    const unsubDl = b.onDownloadProgress((prog) => {
      setDownloadProgress(prog);
      if (prog.done) {
        void refreshStatus();
      }
    });
    const unsubTr = b.onTranscribeProgress((prog) => {
      setFileProgress(prog.percent);
    });
    return () => {
      unsubDl();
      unsubTr();
    };
  }, [isOpen, refreshStatus]);

  const appendTranscript = useCallback((chunk: string) => {
    setTranscript((prev) => (prev ? `${prev} ${chunk}` : chunk));
  }, []);

  const mic = useLiveMicTranscription({
    modelId,
    language,
    onChunkTranscript: appendTranscript,
  });

  const handleClose = useCallback(() => {
    if (mic.status === 'recording' || mic.status === 'paused') {
      mic.stop();
    }
    aiAbortRef.current?.abort();
    onClose();
  }, [mic, onClose]);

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

  const handleDownloadModel = async () => {
    if (!bridge) return;
    setDownloadError(null);
    setDownloadProgress({
      modelId,
      receivedBytes: 0,
      totalBytes: 0,
      percent: 0,
      done: false,
    });
    try {
      await bridge.downloadModel(modelId);
      await refreshStatus();
    } catch (err) {
      setDownloadError(err instanceof Error ? err.message : 'Échec du téléchargement du modèle.');
    } finally {
      setDownloadProgress(null);
    }
  };

  const handleCancelDownload = async () => {
    if (!bridge) return;
    await bridge.cancelDownload();
    setDownloadProgress(null);
    await refreshStatus();
  };

  const handleDeleteModel = async () => {
    if (!bridge) return;
    await bridge.deleteModel(modelId);
    await refreshStatus();
  };

  const runFileTranscriptionBuffer = async (file: File) => {
    if (!bridge) {
      setFileError(
        'La transcription de fichiers audio s’exécute dans la version bureau (.exe) via whisper.cpp en local.'
      );
      return;
    }
    setFileError(null);
    setFileName(file.name);
    setFileProgress(0);
    setFileBusy(true);
    try {
      const bytes = await file.arrayBuffer();
      const res = await bridge.transcribeBuffer({
        bytes,
        fileName: file.name,
        modelId,
        language,
      });
      setTranscript((prev) => (prev ? `${prev}\n\n${res.text}` : res.text));
      setFileProgress(100);
    } catch (err) {
      setFileError(err instanceof Error ? err.message : 'Erreur lors de la transcription.');
    } finally {
      setFileBusy(false);
    }
  };

  const handlePickNativeFile = async () => {
    if (!bridge) {
      fileInputRef.current?.click();
      return;
    }
    setFileError(null);
    const picked = await bridge.pickAudioFile();
    if (!picked) return;
    setFileName(picked.fileName);
    setFileProgress(0);
    setFileBusy(true);
    try {
      const res = await bridge.transcribePath({
        filePath: picked.filePath,
        modelId,
        language,
      });
      setTranscript((prev) => (prev ? `${prev}\n\n${res.text}` : res.text));
      setFileProgress(100);
    } catch (err) {
      setFileError(err instanceof Error ? err.message : 'Erreur lors de la transcription.');
    } finally {
      setFileBusy(false);
    }
  };

  const handleCancelFile = async () => {
    if (!bridge) return;
    await bridge.cancelTranscription();
    setFileBusy(false);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragActive(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void runFileTranscriptionBuffer(file);
  };

  const runAiStructureFromTranscript = async () => {
    if (!activePage || !transcript.trim()) return;
    aiAbortRef.current?.abort();
    const controller = new AbortController();
    aiAbortRef.current = controller;

    setAiPreview({
      status: 'loading',
      attempt: 1,
      maxAttempts: 3,
      phase: 'generating',
      rawText: '',
      response: null,
    });

    const routedSettings = applyTaskModel(aiSettings, 'structured');
    try {
      const res = await runStructuredAiBlocks({
        settings: routedSettings,
        page: activePage,
        instruction: `À partir de cette transcription vocale brute, génère des blocs structurés (titres h2/h3, paragraphes propres, listes à puces et tâches à cocher si des actions sont mentionnées) en corrigeant la ponctuation sans inventer d'informations :\n\n"""\n${transcript.trim()}\n"""`,
        signal: controller.signal,
        onProgress: (p) => {
          setAiPreview((prev) =>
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
      setAiPreview((prev) =>
        prev
          ? {
              ...prev,
              status: 'done',
              attempt: res.attempts,
              rawText: res.rawText,
              response: res.response,
              usedSchemaConstraint: res.usedSchemaConstraint,
            }
          : null
      );
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setAiPreview(null);
        return;
      }
      setAiPreview((prev) =>
        prev
          ? {
              ...prev,
              status: 'error',
              error: describeLocalError(err, routedSettings),
            }
          : null
      );
    }
  };

  const handleInsertAction = () => {
    if (!transcript.trim() || !activePage) return;
    if (outputMode === 'plain') {
      onInsertPlainText(transcript.trim());
      handleClose();
      return;
    }
    void runAiStructureFromTranscript();
  };

  if (!isOpen) return null;

  const isDownloaded = Boolean(whisperStatus?.downloadedModels.includes(modelId));
  const selectedModelMeta = WHISPER_MODELS.find((m) => m.id === modelId) ?? WHISPER_MODELS[1];
  const isDownloadingThis = downloadProgress?.modelId === modelId;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Transcription vocale locale (Whisper)"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-[1px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <div className="w-full max-w-[660px] max-h-[90vh] flex flex-col overflow-hidden rounded-xl bg-white dark:bg-[#1E1E1E] border border-[#37352F]/12 dark:border-white/12 shadow-[0_24px_64px_rgba(0,0,0,0.28)]">
        {/* En-tête */}
        <div className="px-5 py-3.5 border-b border-[#37352F]/10 dark:border-white/10 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <Mic className="w-4 h-4 text-[#2383E2] dark:text-[#58A6F5] shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-[#37352F] dark:text-white truncate">
                Transcription vocale locale (Whisper)
              </h2>
              <p className="text-[11px] text-[#37352F]/55 dark:text-white/50 truncate">
                Traitement 100 % hors-ligne via whisper.cpp dans le processus Electron
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Fermer la fenêtre de transcription"
            className="p-1.5 rounded-md hover:bg-[#37352F]/[0.06] dark:hover:bg-white/[0.08] text-[#37352F]/60 dark:text-white/60"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Corps scrollable */}
        <div className="flex-1 overflow-y-auto notion-scroll p-5 space-y-4">
          {/* État du moteur local */}
          {!bridge ? (
            <div className="p-3.5 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <div className="font-medium">Exécutable bureau requis pour Whisper local</div>
                <p className="mt-0.5 opacity-90">
                  Vous êtes actuellement dans un navigateur web. Pour lancer <strong>whisper.cpp</strong> en local sans cloud, ouvrez l’application Windows <strong>.exe</strong> (les binaires vont dans <code className="font-mono text-[11px]">electron/resources/</code>).
                </p>
              </div>
            </div>
          ) : whisperStatus && !whisperStatus.available ? (
            <div className="p-3.5 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <div className="font-medium">Binaire whisper-cli.exe introuvable</div>
                <p className="mt-0.5 opacity-90">
                  Placez <code className="font-mono text-[11px]">whisper-cli.exe</code> (et optionnellement <code className="font-mono text-[11px]">ffmpeg.exe</code> pour les fichiers mp3/m4a/ogg) dans{' '}
                  <code className="font-mono text-[11px] break-all">{whisperStatus.userBinDir}</code>.
                </p>
              </div>
            </div>
          ) : whisperStatus?.available ? (
            <div className="px-3 py-2 rounded-lg bg-emerald-50 dark:bg-emerald-950/25 border border-emerald-200 dark:border-emerald-900/40 flex items-center gap-2 text-xs text-emerald-800 dark:text-emerald-300">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span className="truncate">
                Moteur local prêt · {whisperStatus.ffmpegAvailable ? 'WAV, MP3, M4A, OGG supportés' : 'WAV natif prêt (ajoutez ffmpeg.exe pour MP3/M4A/OGG)'}
              </span>
            </div>
          ) : null}

          {/* Configuration : Modèle, Langue, Sortie */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] font-medium text-[#37352F]/60 dark:text-white/55 mb-1">
                Modèle Whisper
              </label>
              <select
                value={modelId}
                onChange={(e) => setModelId(e.target.value as WhisperModelId)}
                className="w-full px-2.5 py-1.5 text-xs rounded-md bg-[#F7F7F5] dark:bg-[#262626] border border-[#37352F]/12 dark:border-white/12 text-[#37352F] dark:text-white/90 focus:outline-none focus:border-[#2383E2]"
              >
                {WHISPER_MODELS.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label} ({m.sizeLabel}){whisperStatus?.downloadedModels.includes(m.id) ? ' ✓' : ''}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-[#37352F]/60 dark:text-white/55 mb-1">
                Langue
              </label>
              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value as WhisperLanguage)}
                className="w-full px-2.5 py-1.5 text-xs rounded-md bg-[#F7F7F5] dark:bg-[#262626] border border-[#37352F]/12 dark:border-white/12 text-[#37352F] dark:text-white/90 focus:outline-none focus:border-[#2383E2]"
              >
                {WHISPER_LANGUAGES.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-[#37352F]/60 dark:text-white/55 mb-1">
                Format de sortie
              </label>
              <select
                value={outputMode}
                onChange={(e) => setOutputMode(e.target.value as TranscriptionOutputMode)}
                className="w-full px-2.5 py-1.5 text-xs rounded-md bg-[#F7F7F5] dark:bg-[#262626] border border-[#37352F]/12 dark:border-white/12 text-[#37352F] dark:text-white/90 focus:outline-none focus:border-[#2383E2]"
              >
                <option value="plain">Texte brut</option>
                <option value="structured_blocks">Blocs structurés (IA locale)</option>
              </select>
            </div>
          </div>

          {/* Barre de gestion / téléchargement du modèle */}
          {bridge && (
            <div className="p-3 rounded-lg bg-[#F7F7F5] dark:bg-[#252525] border border-[#37352F]/8 dark:border-white/8 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-[#37352F]/75 dark:text-white/75">
                  <strong>{selectedModelMeta.label}</strong> · {selectedModelMeta.sizeLabel} — {selectedModelMeta.hint}
                </span>
                {isDownloaded ? (
                  <div className="flex items-center gap-2">
                    <span className="text-emerald-700 dark:text-emerald-400 font-medium">Installé</span>
                    <button
                      type="button"
                      onClick={() => void handleDeleteModel()}
                      aria-label="Supprimer ce modèle du disque"
                      className="p-1 rounded text-[#37352F]/50 dark:text-white/50 hover:text-rose-600 dark:hover:text-rose-400"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ) : isDownloadingThis ? (
                  <button
                    type="button"
                    onClick={() => void handleCancelDownload()}
                    className="text-rose-600 dark:text-rose-400 hover:underline"
                  >
                    Annuler
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void handleDownloadModel()}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#2383E2] text-white font-medium hover:bg-[#1A6FC4]"
                  >
                    <Download className="w-3 h-3" />
                    Télécharger ({selectedModelMeta.sizeLabel})
                  </button>
                )}
              </div>

              {isDownloadingThis && downloadProgress && (
                <div className="space-y-1">
                  <div className="h-1.5 w-full rounded-full bg-[#37352F]/10 dark:bg-white/10 overflow-hidden">
                    <div
                      className="h-full bg-[#2383E2] transition-all"
                      style={{ width: `${downloadProgress.percent}%` }}
                    />
                  </div>
                  <div className="flex justify-between text-[11px] text-[#37352F]/55 dark:text-white/50 tabular-nums">
                    <span>Téléchargement local du modèle…</span>
                    <span>
                      {formatBytes(downloadProgress.receivedBytes)} / {formatBytes(downloadProgress.totalBytes)} ({downloadProgress.percent} %)
                    </span>
                  </div>
                </div>
              )}

              {downloadError && (
                <div className="text-xs text-rose-600 dark:text-rose-400">{downloadError}</div>
              )}
            </div>
          )}

          {/* Onglets Micro / Fichier */}
          <div className="flex gap-1 border-b border-[#37352F]/10 dark:border-white/10">
            <button
              type="button"
              onClick={() => setTab('mic')}
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border-b-2 -mb-px transition-colors ${
                tab === 'mic'
                  ? 'border-[#2383E2] text-[#2383E2] dark:text-[#58A6F5]'
                  : 'border-transparent text-[#37352F]/60 dark:text-white/55 hover:text-[#37352F] dark:hover:text-white'
              }`}
            >
              <Mic className="w-3.5 h-3.5" />
              Micro en direct
            </button>
            <button
              type="button"
              onClick={() => setTab('file')}
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border-b-2 -mb-px transition-colors ${
                tab === 'file'
                  ? 'border-[#2383E2] text-[#2383E2] dark:text-[#58A6F5]'
                  : 'border-transparent text-[#37352F]/60 dark:text-white/55 hover:text-[#37352F] dark:hover:text-white'
              }`}
            >
              <FileAudio className="w-3.5 h-3.5" />
              Importer un fichier audio
            </button>
          </div>

          {/* Zone onglet Micro en direct */}
          {tab === 'mic' && (
            <div className="p-4 rounded-lg border border-[#37352F]/10 dark:border-white/10 bg-[#FAFAF9] dark:bg-[#232323] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  {mic.status === 'idle' || mic.status === 'error' ? (
                    <button
                      type="button"
                      onClick={() => void mic.start()}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-[#2383E2] text-white text-xs font-medium hover:bg-[#1A6FC4]"
                    >
                      <Mic className="w-3.5 h-3.5" />
                      Démarrer l’enregistrement
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={mic.togglePause}
                        disabled={mic.status === 'processing'}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md bg-white dark:bg-[#2D2D2D] border border-[#37352F]/15 dark:border-white/15 text-[#37352F] dark:text-white/90 text-xs font-medium disabled:opacity-40"
                      >
                        {mic.status === 'paused' ? (
                          <>
                            <Play className="w-3.5 h-3.5" />
                            Reprendre
                          </>
                        ) : (
                          <>
                            <Pause className="w-3.5 h-3.5" />
                            Pause
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={mic.stop}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md bg-rose-600 text-white text-xs font-medium hover:bg-rose-700"
                      >
                        <Square className="w-3.5 h-3.5" />
                        Arrêter
                      </button>
                    </>
                  )}
                </div>

                <div className="text-xs text-[#37352F]/65 dark:text-white/60 tabular-nums flex items-center gap-2">
                  <span>{formatDuration(mic.elapsedSeconds)}</span>
                  {mic.status === 'recording' && (
                    <span className={mic.isSpeaking ? 'text-emerald-600 dark:text-emerald-400 font-medium' : ''}>
                      · {mic.isSpeaking ? 'Parole détectée' : 'Silence'}
                    </span>
                  )}
                  {mic.pendingChunks > 0 && (
                    <span className="text-[#2383E2] dark:text-[#58A6F5]">
                      · Transcription ({mic.pendingChunks})…
                    </span>
                  )}
                </div>
              </div>

              {/* Vu-mètre VAD */}
              <div className="h-2 w-full rounded-full bg-[#37352F]/10 dark:bg-white/10 overflow-hidden">
                <div
                  className={`h-full transition-all duration-75 ${
                    mic.isSpeaking ? 'bg-emerald-500' : 'bg-[#2383E2]/55'
                  }`}
                  style={{ width: `${Math.round(mic.audioLevel * 100)}%` }}
                />
              </div>

              {mic.error && (
                <div className="flex items-start gap-2 text-xs text-rose-700 dark:text-rose-400">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{mic.error}</span>
                </div>
              )}
            </div>
          )}

          {/* Zone onglet Fichier audio */}
          {tab === 'file' && (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={handleDrop}
              className={`p-6 rounded-lg border-2 border-dashed text-center space-y-3 transition-colors ${
                dragActive
                  ? 'border-[#2383E2] bg-[#2383E2]/[0.06]'
                  : 'border-[#37352F]/15 dark:border-white/15 bg-[#FAFAF9] dark:bg-[#232323]'
              }`}
            >
              <Upload className="w-6 h-6 mx-auto text-[#37352F]/45 dark:text-white/40" />
              <div className="space-y-1">
                <div className="text-xs font-medium text-[#37352F] dark:text-white/90">
                  Glissez-déposez un fichier audio ici
                </div>
                <div className="text-[11px] text-[#37352F]/55 dark:text-white/50">
                  Formats supportés : WAV, MP3, M4A, OGG, FLAC, WEBM, AAC
                </div>
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept="audio/*,.wav,.mp3,.m4a,.ogg,.flac,.webm,.aac"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void runFileTranscriptionBuffer(file);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                disabled={fileBusy}
                onClick={() => void handlePickNativeFile()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-white dark:bg-[#2D2D2D] border border-[#37352F]/15 dark:border-white/15 text-[#37352F] dark:text-white/90 text-xs font-medium hover:bg-[#F7F7F5] dark:hover:bg-[#353535] disabled:opacity-45"
              >
                <FileAudio className="w-3.5 h-3.5" />
                Choisir un fichier audio
              </button>

              {fileBusy && (
                <div className="space-y-2 pt-2 max-w-sm mx-auto">
                  <div className="h-1.5 w-full rounded-full bg-[#37352F]/10 dark:bg-white/10 overflow-hidden">
                    <div
                      className="h-full bg-[#2383E2] transition-all"
                      style={{ width: `${fileProgress}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-[#37352F]/60 dark:text-white/55">
                    <span className="truncate">{fileName} — {fileProgress} %</span>
                    <button
                      type="button"
                      onClick={() => void handleCancelFile()}
                      className="text-rose-600 dark:text-rose-400 hover:underline ml-2"
                    >
                      Arrêter
                    </button>
                  </div>
                </div>
              )}

              {fileError && (
                <div className="text-xs text-rose-700 dark:text-rose-400">{fileError}</div>
              )}
            </div>
          )}

          {/* Zone de texte de la transcription */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label
                htmlFor="whisper-transcript-area"
                className="text-xs font-medium text-[#37352F]/75 dark:text-white/75"
              >
                Transcription
              </label>
              {transcript && (
                <button
                  type="button"
                  onClick={() => setTranscript('')}
                  className="text-[11px] text-[#37352F]/50 dark:text-white/45 hover:text-rose-600 dark:hover:text-rose-400"
                >
                  Effacer
                </button>
              )}
            </div>
            <textarea
              id="whisper-transcript-area"
              rows={5}
              value={transcript}
              onChange={(e) => setTranscript(e.target.value)}
              placeholder="Le texte transcrit apparaîtra ici en quasi temps réel (vous pouvez aussi coller une transcription pour la structurer en blocs avec GPT OSS 20B)…"
              className="w-full p-3 rounded-lg bg-[#F7F7F5] dark:bg-[#252525] border border-[#37352F]/12 dark:border-white/12 text-xs leading-relaxed text-[#37352F] dark:text-white/90 focus:outline-none focus:border-[#2383E2] resize-y"
            />
          </div>

          {/* Aperçu IA structuré (Phase 1 réutilisée) */}
          {aiPreview && activePage && (
            <AiBlocksPreview
              title="Structuration de la transcription"
              modelName={resolveTaskModel(aiSettings, 'structured')}
              status={aiPreview.status}
              attempt={aiPreview.attempt}
              maxAttempts={aiPreview.maxAttempts}
              phase={aiPreview.phase}
              rawText={aiPreview.rawText}
              response={aiPreview.response}
              currentBlocks={activePage.blocks}
              error={aiPreview.error}
              usedSchemaConstraint={aiPreview.usedSchemaConstraint}
              onAccept={(nextBlocks, summary) => {
                onApplyStructuredBlocks(nextBlocks, summary);
                setAiPreview(null);
                handleClose();
              }}
              onRegenerate={() => void runAiStructureFromTranscript()}
              onCancel={() => {
                aiAbortRef.current?.abort();
                setAiPreview(null);
              }}
              onStop={() => aiAbortRef.current?.abort()}
              onOpenSettings={onOpenAiSettings}
            />
          )}
        </div>

        {/* Pied fixe */}
        <div className="px-5 py-3 border-t border-[#37352F]/10 dark:border-white/10 flex flex-wrap items-center justify-between gap-2 bg-[#FAFAF9] dark:bg-[#222222] shrink-0">
          <span className="text-[11px] text-[#37352F]/50 dark:text-white/45 truncate">
            {activePage
              ? `Page cible : ${activePage.title || 'Sans titre'}`
              : 'Ouvrez une page pour insérer la transcription'}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleClose}
              className="px-3 py-1.5 text-xs rounded-md text-[#37352F]/70 dark:text-white/70 hover:bg-[#37352F]/[0.06] dark:hover:bg-white/[0.08]"
            >
              Fermer
            </button>
            {onCreateMeetingMinutes && transcript.trim() && (
              <button
                type="button"
                onClick={() => {
                  const text = transcript.trim();
                  handleClose();
                  onCreateMeetingMinutes(text);
                }}
                className="px-3 py-1.5 text-xs font-medium rounded-md border border-[#37352F]/15 dark:border-white/15 bg-white dark:bg-[#2A2A2A] text-[#37352F] dark:text-white hover:bg-[#F3F3F1] dark:hover:bg-[#333333]"
              >
                Compte rendu
              </button>
            )}
            <button
              type="button"
              disabled={!transcript.trim() || !activePage}
              onClick={handleInsertAction}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md bg-[#2383E2] text-white hover:bg-[#1A6FC4] disabled:opacity-40"
            >
              {outputMode === 'structured_blocks' ? (
                <>
                  <Cpu className="w-3.5 h-3.5" />
                  Structurer en blocs (IA)
                </>
              ) : (
                'Insérer dans la page'
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
