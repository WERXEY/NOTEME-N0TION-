import type { AISettings, AITaskId } from '../../types';

export interface AITaskDefinition {
  id: AITaskId;
  label: string;
  description: string;
  placeholder: string;
}

export const AI_TASK_DEFINITIONS: ReadonlyArray<AITaskDefinition> = [
  {
    id: 'writing',
    label: 'Rédaction & reformulation',
    description: 'Actions d’édition, suite du texte, chat général',
    placeholder: 'Ex. gpt-oss:20b',
  },
  {
    id: 'structured',
    label: 'Structuration JSON en blocs',
    description: '/structure, conversion de notes et transcriptions',
    placeholder: 'Ex. gpt-oss:20b ou qwen2.5:14b',
  },
  {
    id: 'summary',
    label: 'Résumé rapide',
    description: '/résume, condensé de page et documents importés',
    placeholder: 'Ex. llama3.2:8b (plus rapide)',
  },
  {
    id: 'meeting',
    label: 'Compte rendu de réunion',
    description: 'Synthèse audio, décisions et actions à cocher',
    placeholder: 'Ex. gpt-oss:20b',
  },
  {
    id: 'study',
    label: 'Flashcards & quiz',
    description: 'Génération de cartes mémoire et QCM locaux',
    placeholder: 'Ex. gpt-oss:20b',
  },
  {
    id: 'embeddings',
    label: 'Embeddings (recherche sémantique)',
    description: 'Vectorisation locale pour « discuter avec mes notes »',
    placeholder: 'Ex. nomic-embed-text ou mxbai-embed-large',
  },
];

export const DEFAULT_EMBEDDING_MODEL = 'nomic-embed-text';

/**
 * Résout le modèle local effectif pour une tâche donnée.
 * - Retombe sur le modèle principal si aucun override n'est défini.
 * - Pour `embeddings`, utilise `nomic-embed-text` par défaut si non précisé.
 */
export function resolveTaskModel(settings: AISettings, task: AITaskId): string {
  const override = settings.taskModels?.[task]?.trim();
  if (override) return override;
  if (task === 'embeddings') return DEFAULT_EMBEDDING_MODEL;
  return settings.model.trim() || 'gpt-oss:20b';
}

/**
 * Retourne une copie des paramètres IA configurée pour la tâche demandée.
 */
export function applyTaskModel(settings: AISettings, task: AITaskId): AISettings {
  return {
    ...settings,
    model: resolveTaskModel(settings, task),
  };
}
