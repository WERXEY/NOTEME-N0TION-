import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ClipboardList, Cpu, FileText, Sparkles, Users, X } from 'lucide-react';
import type { AISettings, Block, Page } from '../../types';
import { describeLocalError } from '../../utils/localAi';
import { pageToPlainText } from '../../utils/workspaceLogic';
import {
  AiBlocksPreview,
  runStructuredAiBlocks,
  type AIBlockResponse,
} from '../ai-blocks';
import { applyTaskModel, resolveTaskModel } from '../model-routing';
import {
  applySpeakerRenames,
  detectSpeakers,
  extractMeetingMinutesLocally,
  meetingMinutesToBlocks,
} from './logic';

interface MeetingMinutesModalProps {
  isOpen: boolean;
  activePage: Page | null;
  aiSettings: AISettings;
  initialTranscript?: string;
  onClose: () => void;
  onOpenAiSettings: () => void;
  onCreatePage: (title: string, icon: string, blocks: Block[]) => void;
  onInsertIntoActivePage: (blocks: Block[]) => void;
}

export function MeetingMinutesModal({
  isOpen,
  activePage,
  aiSettings,
  initialTranscript = '',
  onClose,
  onOpenAiSettings,
  onCreatePage,
  onInsertIntoActivePage,
}: MeetingMinutesModalProps) {
  const [title, setTitle] = useState('Compte rendu de réunion');
  const [participants, setParticipants] = useState('');
  const [transcript, setTranscript] = useState(initialTranscript);
  const [speakerRenames, setSpeakerRenames] = useState<Record<string, string>>({});
  const [destination, setDestination] = useState<'new_page' | 'active_page'>('new_page');
  const detectedSpeakers = useMemo(() => detectSpeakers(transcript), [transcript]);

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

  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (initialTranscript) setTranscript(initialTranscript);
  }, [initialTranscript]);

  const handleClose = useCallback(() => {
    abortRef.current?.abort();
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

  const commitBlocks = (blocks: Block[]) => {
    if (destination === 'active_page' && activePage) {
      onInsertIntoActivePage(blocks);
    } else {
      onCreatePage(title.trim() || 'Compte rendu de réunion', '📋', blocks);
    }
    setAiPreview(null);
    handleClose();
  };

  const handleLocalExtract = () => {
    if (!transcript.trim()) return;
    const parsed = extractMeetingMinutesLocally(
      transcript,
      title.trim() || 'Compte rendu',
      speakerRenames
    );
    commitBlocks(
      meetingMinutesToBlocks(parsed, {
        date: new Date().toLocaleDateString('fr-FR'),
        participants,
      })
    );
  };

  const handleRunAiMinutes = async () => {
    if (!transcript.trim()) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    const targetPage: Page = activePage ?? {
      id: 'temp_meeting',
      parentId: null,
      title,
      icon: '📋',
      cover: null,
      font: 'sans',
      fullWidth: false,
      smallText: false,
      locked: false,
      isFavorite: false,
      isDeleted: false,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      blocks: [],
    };

    setAiPreview({
      status: 'loading',
      attempt: 1,
      maxAttempts: 3,
      phase: 'generating',
      rawText: '',
      response: null,
    });

    const routed = applyTaskModel(aiSettings, 'meeting');
    const preparedTranscript = applySpeakerRenames(transcript.trim(), speakerRenames);
    const effectiveParticipants =
      participants.trim() ||
      detectedSpeakers.map((s) => (speakerRenames[s] || s).trim()).join(', ');
    try {
      const res = await runStructuredAiBlocks({
        settings: routed,
        page: { ...targetPage, blocks: [] },
        instruction: `À partir de cette transcription ou prise de notes de réunion${
          effectiveParticipants ? ` (participants : ${effectiveParticipants})` : ''
        }, génère un compte rendu complet structuré en blocs Atelier Notes :
- Un encadré (callout) avec la date (${new Date().toLocaleDateString('fr-FR')}) et les participants
- Un titre h2 "Résumé" suivi de 2 à 4 phrases concises
- Un titre h2 "Décisions" suivi de puces (bullet) en conservant le nom des locuteurs si pertinent
- Un titre h2 "Actions & tâches" suivi de cases à cocher (todo) précisant qui fait quoi si mentionné
- Un titre h2 "Questions ouvertes" si pertinent

Texte source :
"""
${preparedTranscript}
"""`,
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
        prev ? { ...prev, status: 'error', error: describeLocalError(err, routed) } : null
      );
    }
  };

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Compte rendu de réunion"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-[1px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <div className="w-full max-w-[680px] max-h-[90vh] flex flex-col overflow-hidden rounded-xl bg-white dark:bg-[#1E1E1E] border border-[#37352F]/12 dark:border-white/12 shadow-[0_24px_64px_rgba(0,0,0,0.28)]">
        <div className="px-5 py-3.5 border-b border-[#37352F]/10 dark:border-white/10 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <ClipboardList className="w-4 h-4 text-[#2383E2] dark:text-[#58A6F5] shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-[#37352F] dark:text-white truncate">
                Compte rendu de réunion
              </h2>
              <p className="text-[11px] text-[#37352F]/55 dark:text-white/50 truncate">
                Transcription → Résumé, Décisions &amp; Tâches · Modèle : <code className="font-mono">{resolveTaskModel(aiSettings, 'meeting')}</code>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Fermer le compte rendu de réunion"
            className="p-1.5 rounded-md hover:bg-[#37352F]/[0.06] dark:hover:bg-white/[0.08] text-[#37352F]/60 dark:text-white/60"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto notion-scroll p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-medium text-[#37352F]/60 dark:text-white/55 mb-1">
                Titre de la réunion
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs rounded-md bg-[#F7F7F5] dark:bg-[#262626] border border-[#37352F]/12 dark:border-white/12 text-[#37352F] dark:text-white"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-[#37352F]/60 dark:text-white/55 mb-1">
                Participants (optionnel)
              </label>
              <input
                type="text"
                value={participants}
                onChange={(e) => setParticipants(e.target.value)}
                placeholder="Ex. Camille, Marc, Niels"
                className="w-full px-2.5 py-1.5 text-xs rounded-md bg-[#F7F7F5] dark:bg-[#262626] border border-[#37352F]/12 dark:border-white/12 text-[#37352F] dark:text-white"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label
                htmlFor="meeting-transcript"
                className="text-xs font-medium text-[#37352F]/75 dark:text-white/75"
              >
                Transcription audio ou notes brutes
              </label>
              {activePage && (
                <button
                  type="button"
                  onClick={() => setTranscript(pageToPlainText(activePage))}
                  className="inline-flex items-center gap-1 text-[11px] text-[#2383E2] dark:text-[#58A6F5] hover:underline"
                >
                  <FileText className="w-3 h-3" />
                  Utiliser la page active
                </button>
              )}
            </div>
            <textarea
              id="meeting-transcript"
              rows={7}
              value={transcript}
              onChange={(e) => setTranscript(e.target.value)}
              placeholder="Collez ici une transcription Whisper ou vos notes de réunion… (ex. « Locuteur 1 : Nous avons décidé de livrer vendredi. »)"
              className="w-full p-3 rounded-lg bg-[#F7F7F5] dark:bg-[#252525] border border-[#37352F]/12 dark:border-white/12 text-xs leading-relaxed text-[#37352F] dark:text-white/90 focus:outline-none focus:border-[#2383E2] resize-y"
            />
          </div>

          {detectedSpeakers.length > 0 && (
            <div className="p-3 rounded-lg border border-[#37352F]/10 dark:border-white/10 bg-[#FAFAF9] dark:bg-[#242424] space-y-2">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#37352F]/70 dark:text-white/70">
                <Users className="w-3.5 h-3.5 text-[#2383E2] dark:text-[#58A6F5]" />
                <span>Locuteurs détectés ({detectedSpeakers.length}) — renommez-les si besoin :</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {detectedSpeakers.map((spk) => (
                  <div key={spk} className="flex items-center gap-1.5 text-xs">
                    <span className="px-2 py-1 rounded bg-[#37352F]/[0.06] dark:bg-white/[0.08] text-[#37352F]/75 dark:text-white/75 truncate max-w-[115px] shrink-0">
                      {spk}
                    </span>
                    <span className="text-[#37352F]/40">→</span>
                    <input
                      type="text"
                      value={speakerRenames[spk] ?? ''}
                      onChange={(e) =>
                        setSpeakerRenames((prev) => ({ ...prev, [spk]: e.target.value }))
                      }
                      placeholder={spk}
                      aria-label={`Renommer ${spk}`}
                      className="flex-1 min-w-0 px-2 py-1 rounded bg-white dark:bg-[#1C1C1C] border border-[#37352F]/12 dark:border-white/12 text-[#37352F] dark:text-white text-xs"
                    />
                  </div>
                ))}
              </div>
            </div>
          )}

          {aiPreview && (
            <AiBlocksPreview
              title="Compte rendu structuré"
              modelName={resolveTaskModel(aiSettings, 'meeting')}
              status={aiPreview.status}
              attempt={aiPreview.attempt}
              maxAttempts={aiPreview.maxAttempts}
              phase={aiPreview.phase}
              rawText={aiPreview.rawText}
              response={aiPreview.response}
              currentBlocks={[]}
              error={aiPreview.error}
              usedSchemaConstraint={aiPreview.usedSchemaConstraint}
              onAccept={(nextBlocks) => commitBlocks(nextBlocks)}
              onRegenerate={() => void handleRunAiMinutes()}
              onCancel={() => {
                abortRef.current?.abort();
                setAiPreview(null);
              }}
              onStop={() => abortRef.current?.abort()}
              onOpenSettings={onOpenAiSettings}
            />
          )}
        </div>

        <div className="px-5 py-3 border-t border-[#37352F]/10 dark:border-white/10 flex flex-wrap items-center justify-between gap-2 bg-[#FAFAF9] dark:bg-[#222222] shrink-0">
          <select
            value={destination}
            onChange={(e) => setDestination(e.target.value as 'new_page' | 'active_page')}
            className="px-2 py-1 text-xs rounded-md bg-white dark:bg-[#2A2A2A] border border-[#37352F]/12 dark:border-white/12 text-[#37352F] dark:text-white/90"
          >
            <option value="new_page">Nouvelle page</option>
            <option value="active_page" disabled={!activePage}>
              Insérer dans la page active
            </option>
          </select>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={!transcript.trim()}
              onClick={handleLocalExtract}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-[#37352F]/15 dark:border-white/15 bg-white dark:bg-[#2A2A2A] text-[#37352F] dark:text-white/90 hover:bg-[#F7F7F5] dark:hover:bg-[#333333] disabled:opacity-40"
            >
              <Sparkles className="w-3.5 h-3.5" />
              Structurer hors-ligne
            </button>
            <button
              type="button"
              disabled={!transcript.trim()}
              onClick={() => void handleRunAiMinutes()}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md bg-[#2383E2] text-white hover:bg-[#1A6FC4] disabled:opacity-40"
            >
              <Cpu className="w-3.5 h-3.5" />
              Générer via IA locale
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
