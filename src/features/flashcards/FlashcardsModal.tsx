import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  GraduationCap,
  Loader2,
  RotateCcw,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { AISettings, Page } from '../../types';
import { streamLocalChat } from '../../utils/localAi';
import { stripHtml } from '../../utils/workspaceLogic';
import { applyTaskModel } from '../model-routing';
import {
  extractFlashcardsLocally,
  generateQuizFromCards,
  loadSavedFlashcards,
  parseAiFlashcardsJson,
  saveFlashcardsForPage,
  scheduleReview,
  type Flashcard,
  type ReviewRating,
} from './flashcardLogic';

interface FlashcardsModalProps {
  isOpen: boolean;
  page: Page;
  aiSettings: AISettings;
  onClose: () => void;
}

type ModalTab = 'cards' | 'quiz';

export function FlashcardsModal({
  isOpen,
  page,
  aiSettings,
  onClose,
}: FlashcardsModalProps) {
  const [tab, setTab] = useState<ModalTab>('cards');
  const [cards, setCards] = useState<Flashcard[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [loadingAi, setLoadingAi] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  // Quiz state
  const [quizIndex, setQuizIndex] = useState(0);
  const [selectedOption, setSelectedOption] = useState<string | null>(null);
  const [score, setScore] = useState(0);
  const [quizFinished, setQuizFinished] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const saved = loadSavedFlashcards(page.id);
    setCards(saved);
    setCurrentIndex(0);
    setFlipped(false);
    setError(null);
    setStatusMessage(null);
    setQuizIndex(0);
    setSelectedOption(null);
    setScore(0);
    setQuizFinished(false);
  }, [isOpen, page.id]);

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

  const quizQuestions = useMemo(() => generateQuizFromCards(cards), [cards]);

  if (!isOpen) return null;

  const updateCards = (next: Flashcard[]) => {
    setCards(next);
    saveFlashcardsForPage(page.id, next);
  };

  const handleGenerateLocal = () => {
    setError(null);
    const extracted = extractFlashcardsLocally(page, 16);
    if (extracted.length === 0) {
      setError(
        'Aucune définition, section ou tableau exploitable n’a été trouvé dans cette page. Ajoutez des titres, des lignes « Terme : Définition » ou essayez l’IA locale.'
      );
      return;
    }
    updateCards(extracted);
    setCurrentIndex(0);
    setFlipped(false);
    setQuizIndex(0);
    setSelectedOption(null);
    setScore(0);
    setQuizFinished(false);
    setStatusMessage(`${extracted.length} carte${extracted.length > 1 ? 's' : ''} générée${extracted.length > 1 ? 's' : ''} hors-ligne.`);
  };

  const handleGenerateWithAi = async () => {
    setError(null);
    setStatusMessage(null);
    const pageText = page.blocks
      .map((b) => stripHtml(b.content || '').trim())
      .filter(Boolean)
      .join('\n')
      .slice(0, 6000);

    if (!pageText) {
      setError('La page est vide. Ajoutez du contenu avant de générer des cartes.');
      return;
    }

    setLoadingAi(true);
    try {
      const effectiveSettings = applyTaskModel(aiSettings, 'study');
      let fullResponse = '';
      await streamLocalChat({
        settings: effectiveSettings,
        messages: [
          {
            role: 'system',
            content:
              'Tu crées des cartes de révision (flashcards) concises en français. Réponds UNIQUEMENT par un tableau JSON strict : [{"question":"...","answer":"..."}]. Maximum 8 cartes.',
          },
          {
            role: 'user',
            content: `Titre de la page : ${page.title}\n\nContenu :\n${pageText}`,
          },
        ],
        onToken: (chunk) => {
          fullResponse += chunk;
        },
      });
      const parsed = parseAiFlashcardsJson(fullResponse, page.id);
      if (parsed.length === 0) {
        throw new Error('Réponse IA vide ou JSON invalide.');
      }
      updateCards(parsed);
      setCurrentIndex(0);
      setFlipped(false);
      setQuizIndex(0);
      setSelectedOption(null);
      setScore(0);
      setQuizFinished(false);
      setStatusMessage(
        `${parsed.length} carte${parsed.length > 1 ? 's' : ''} générée${parsed.length > 1 ? 's' : ''} via ${effectiveSettings.model}.`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erreur inconnue.';
      setError(
        `Modèle local inaccessible ou réponse invalide (${msg}). Utilisez « Extraire hors-ligne » pour continuer sans serveur IA.`
      );
    } finally {
      setLoadingAi(false);
    }
  };

  const handleRate = (rating: ReviewRating) => {
    const active = cards[currentIndex];
    if (!active) return;
    const updated = scheduleReview(active, rating);
    const nextCards = cards.map((c) => (c.id === active.id ? updated : c));
    updateCards(nextCards);
    setFlipped(false);
    setCurrentIndex((prev) => (prev + 1 < nextCards.length ? prev + 1 : 0));
  };

  const handleDeleteCurrent = () => {
    const active = cards[currentIndex];
    if (!active) return;
    const next = cards.filter((c) => c.id !== active.id);
    updateCards(next);
    setFlipped(false);
    setCurrentIndex((prev) => (prev >= next.length ? Math.max(0, next.length - 1) : prev));
  };

  const handleAnswerQuiz = (option: string) => {
    if (selectedOption !== null) return;
    setSelectedOption(option);
    const currentQ = quizQuestions[quizIndex];
    if (currentQ && option === currentQ.correctAnswer) {
      setScore((s) => s + 1);
    }
  };

  const handleNextQuiz = () => {
    if (quizIndex + 1 >= quizQuestions.length) {
      setQuizFinished(true);
    } else {
      setQuizIndex((i) => i + 1);
      setSelectedOption(null);
    }
  };

  const handleRestartQuiz = () => {
    setQuizIndex(0);
    setSelectedOption(null);
    setScore(0);
    setQuizFinished(false);
  };

  const activeCard = cards[currentIndex];
  const currentQuiz = quizQuestions[quizIndex];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Flashcards et quiz"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-[1px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <div className="w-full max-w-[680px] max-h-[90vh] flex flex-col overflow-hidden rounded-xl bg-white dark:bg-[#1E1E1E] border border-[#37352F]/12 dark:border-white/12 shadow-[0_24px_64px_rgba(0,0,0,0.28)]">
        {/* En-tête */}
        <div className="px-5 py-3.5 border-b border-[#37352F]/10 dark:border-white/10 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <GraduationCap className="w-4 h-4 text-[#2383E2] dark:text-[#58A6F5] shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-[#37352F] dark:text-white truncate">
                Flashcards & Quiz
              </h2>
              <p className="text-[11px] text-[#37352F]/55 dark:text-white/50 truncate">
                {page.title || 'Page sans titre'} · {cards.length} carte{cards.length > 1 ? 's' : ''} enregistrée{cards.length > 1 ? 's' : ''}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleClose}
            aria-label="Fermer les flashcards"
            className="p-1.5 rounded-md hover:bg-[#37352F]/[0.06] dark:hover:bg-white/[0.08] text-[#37352F]/60 dark:text-white/60"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Barre d'actions & onglets */}
        <div className="px-5 py-2.5 border-b border-[#37352F]/8 dark:border-white/8 bg-[#FAFAF9] dark:bg-[#222222] flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="inline-flex p-0.5 rounded-md bg-[#EFEFED] dark:bg-[#2D2D2D]">
            <button
              type="button"
              onClick={() => setTab('cards')}
              className={`px-3 py-1 text-xs font-medium rounded transition-colors ${
                tab === 'cards'
                  ? 'bg-white dark:bg-[#3D3D3D] text-[#37352F] dark:text-white shadow-xs'
                  : 'text-[#37352F]/60 dark:text-white/60'
              }`}
            >
              Cartes mémoire
            </button>
            <button
              type="button"
              onClick={() => setTab('quiz')}
              className={`px-3 py-1 text-xs font-medium rounded transition-colors ${
                tab === 'quiz'
                  ? 'bg-white dark:bg-[#3D3D3D] text-[#37352F] dark:text-white shadow-xs'
                  : 'text-[#37352F]/60 dark:text-white/60'
              }`}
            >
              Quiz (QCM)
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleGenerateLocal}
              disabled={loadingAi}
              className="px-2.5 py-1.5 text-xs font-medium rounded-md border border-[#37352F]/15 dark:border-white/15 bg-white dark:bg-[#2A2A2A] text-[#37352F] dark:text-white/90 hover:bg-[#F3F3F1] dark:hover:bg-[#333333] disabled:opacity-50"
            >
              Extraire hors-ligne
            </button>
            <button
              type="button"
              onClick={handleGenerateWithAi}
              disabled={loadingAi}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md bg-[#2383E2] hover:bg-[#1A6FC4] text-white disabled:opacity-50"
            >
              {loadingAi ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
              Générer via IA
            </button>
          </div>
        </div>

        {/* Contenu */}
        <div className="p-5 overflow-y-auto notion-scroll flex-1 space-y-4">
          {error && (
            <div className="flex items-start gap-2 p-3 rounded-lg bg-amber-50 dark:bg-amber-950/35 border border-amber-200/80 dark:border-amber-800/60 text-xs text-amber-800 dark:text-amber-300">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {statusMessage && !error && (
            <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-emerald-50 dark:bg-emerald-950/35 border border-emerald-200/80 dark:border-emerald-800/60 text-xs text-emerald-800 dark:text-emerald-300">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              <span>{statusMessage}</span>
            </div>
          )}

          {cards.length === 0 ? (
            <div className="py-12 text-center space-y-2">
              <p className="text-sm font-medium text-[#37352F] dark:text-white/90">
                Aucune carte pour cette page
              </p>
              <p className="text-xs text-[#37352F]/55 dark:text-white/50 max-w-sm mx-auto leading-relaxed">
                Cliquez sur « Extraire hors-ligne » pour transformer vos titres, définitions et tableaux, ou sur « Générer via IA » pour créer un jeu ciblé.
              </p>
            </div>
          ) : tab === 'cards' && activeCard ? (
            <div className="space-y-4">
              <div className="flex items-center justify-between text-xs text-[#37352F]/55 dark:text-white/50">
                <span className="tabular-nums">
                  Carte {currentIndex + 1} / {cards.length}
                  {activeCard.sourceLabel ? ` · ${activeCard.sourceLabel}` : ''}
                </span>
                <button
                  type="button"
                  onClick={handleDeleteCurrent}
                  className="inline-flex items-center gap-1 hover:text-rose-600 dark:hover:text-rose-400"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Supprimer
                </button>
              </div>

              <button
                type="button"
                onClick={() => setFlipped((f) => !f)}
                className="w-full min-h-[200px] p-6 rounded-xl border border-[#37352F]/12 dark:border-white/12 bg-[#FAFAF9] dark:bg-[#252525] hover:border-[#2383E2]/50 transition-colors flex flex-col items-center justify-center text-center gap-3"
              >
                <span className="text-[11px] font-medium uppercase tracking-wider text-[#2383E2] dark:text-[#58A6F5]">
                  {flipped ? 'Réponse' : 'Question · cliquez pour retourner'}
                </span>
                <p className="text-base font-medium text-[#37352F] dark:text-white leading-relaxed max-w-lg">
                  {flipped ? activeCard.answer : activeCard.question}
                </p>
              </button>

              {flipped ? (
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => handleRate('again')}
                    className="py-2 rounded-lg text-xs font-medium bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200/80 dark:border-rose-800/60 hover:bg-rose-100 dark:hover:bg-rose-950/60"
                  >
                    À revoir (10 min)
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRate('good')}
                    className="py-2 rounded-lg text-xs font-medium bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-200/80 dark:border-amber-800/60 hover:bg-amber-100 dark:hover:bg-amber-950/60"
                  >
                    Moyen
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRate('easy')}
                    className="py-2 rounded-lg text-xs font-medium bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200/80 dark:border-emerald-800/60 hover:bg-emerald-100 dark:hover:bg-emerald-950/60"
                  >
                    Facile
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setFlipped(true)}
                  className="w-full py-2 rounded-lg text-xs font-medium bg-[#37352F] dark:bg-white text-white dark:text-[#191919]"
                >
                  Afficher la réponse
                </button>
              )}
            </div>
          ) : quizFinished ? (
            <div className="py-10 text-center space-y-4">
              <div className="text-3xl font-bold text-[#37352F] dark:text-white tabular-nums">
                {score} / {quizQuestions.length}
              </div>
              <p className="text-sm text-[#37352F]/65 dark:text-white/60">
                {score === quizQuestions.length
                  ? 'Sans faute ! Vous maîtrisez cette page.'
                  : 'Bon entraînement ! Relisez les cartes marquées à revoir.'}
              </p>
              <button
                type="button"
                onClick={handleRestartQuiz}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium bg-[#2383E2] text-white"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Recommencer le quiz
              </button>
            </div>
          ) : currentQuiz ? (
            <div className="space-y-4">
              <div className="flex items-center justify-between text-xs text-[#37352F]/55 dark:text-white/50 tabular-nums">
                <span>
                  Question {quizIndex + 1} / {quizQuestions.length}
                </span>
                <span>Score : {score}</span>
              </div>

              <div className="p-4 rounded-xl bg-[#FAFAF9] dark:bg-[#252525] border border-[#37352F]/10 dark:border-white/10">
                <p className="text-sm font-semibold text-[#37352F] dark:text-white leading-relaxed">
                  {currentQuiz.question}
                </p>
              </div>

              <div className="space-y-2">
                {currentQuiz.options.map((opt, idx) => {
                  const isPicked = selectedOption === opt;
                  const isCorrect = opt === currentQuiz.correctAnswer;
                  let style =
                    'bg-white dark:bg-[#2A2A2A] border-[#37352F]/12 dark:border-white/12 text-[#37352F] dark:text-white/90 hover:border-[#2383E2]';
                  if (selectedOption !== null) {
                    if (isCorrect) {
                      style =
                        'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-500 text-emerald-800 dark:text-emerald-200';
                    } else if (isPicked) {
                      style =
                        'bg-rose-50 dark:bg-rose-950/40 border-rose-500 text-rose-800 dark:text-rose-200';
                    } else {
                      style =
                        'bg-[#FAFAF9] dark:bg-[#222222] border-[#37352F]/8 dark:border-white/8 text-[#37352F]/45 dark:text-white/40';
                    }
                  }
                  return (
                    <button
                      key={`${currentQuiz.id}-${idx}`}
                      type="button"
                      disabled={selectedOption !== null}
                      onClick={() => handleAnswerQuiz(opt)}
                      className={`w-full text-left px-3.5 py-2.5 rounded-lg border text-xs leading-relaxed transition-colors ${style}`}
                    >
                      {opt}
                    </button>
                  );
                })}
              </div>

              {selectedOption !== null && (
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={handleNextQuiz}
                    className="px-4 py-1.5 rounded-md text-xs font-medium bg-[#2383E2] text-white"
                  >
                    {quizIndex + 1 >= quizQuestions.length ? 'Voir le résultat' : 'Question suivante'}
                  </button>
                </div>
              )}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
