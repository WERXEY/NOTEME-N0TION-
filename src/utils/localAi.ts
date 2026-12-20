import type { AIActionId, AIConnectionInfo, AIProvider, AISettings } from '../types';
import { buildChatEndpoint, buildModelsEndpoint } from './workspaceLogic';

export const DEFAULT_AI_SETTINGS: AISettings = {
  provider: 'ollama',
  baseUrl: 'http://localhost:11434',
  model: 'gpt-oss:20b',
  apiKey: '',
  temperature: 0.4,
  maxTokens: 2048,
  stream: true,
  systemPrompt:
    "Tu es un assistant d'écriture et de structuration intégré à un espace de travail Notion. Tu réponds toujours en français clair, structuré (Markdown léger si utile), précis et sans blabla inutile. Tu t'exécutes en local via GPT OSS 20B.",
};

export interface ProviderPreset {
  id: AIProvider;
  label: string;
  description: string;
  baseUrl: string;
  defaultModel: string;
  commandHint: string;
  corsHint: string;
}

export const PROVIDER_PRESETS: ProviderPreset[] = [
  {
    id: 'ollama',
    label: 'Ollama',
    description: 'Recommandé pour lancer GPT OSS 20B en une commande.',
    baseUrl: 'http://localhost:11434',
    defaultModel: 'gpt-oss:20b',
    commandHint: 'ollama pull gpt-oss:20b && ollama run gpt-oss:20b',
    corsHint: 'OLLAMA_ORIGINS="*" ollama serve',
  },
  {
    id: 'lmstudio',
    label: 'LM Studio',
    description: 'Interface graphique locale compatible OpenAI.',
    baseUrl: 'http://localhost:1234/v1',
    defaultModel: 'openai/gpt-oss-20b',
    commandHint: 'Chargez gpt-oss-20b puis démarrez le serveur local dans LM Studio.',
    corsHint: 'Activez « Enable CORS » dans les paramètres du serveur local LM Studio.',
  },
  {
    id: 'openai-compatible',
    label: 'Serveur OpenAI compatible',
    description: 'Pour llama.cpp, vLLM, Jan ou un serveur local personnalisé.',
    baseUrl: 'http://localhost:8080/v1',
    defaultModel: 'gpt-oss-20b',
    commandHint: 'Démarrez votre serveur avec l’API /v1/chat/completions activée.',
    corsHint: 'Autorisez l’origine du navigateur dans les en-têtes CORS de votre serveur.',
  },
];

export interface AIActionDefinition {
  id: AIActionId;
  label: string;
  shortDescription: string;
  category: 'edit' | 'generate' | 'translate';
  needsSelection: boolean;
  buildPrompt: (targetText: string, pageContext: string, customPrompt?: string) => string;
}

export const AI_ACTIONS: AIActionDefinition[] = [
  {
    id: 'improve',
    label: 'Améliorer l’écriture',
    shortDescription: 'Fluidifier le style et clarifier les idées',
    category: 'edit',
    needsSelection: true,
    buildPrompt: (text) =>
      `Améliore la clarté, le rythme et la qualité rédactionnelle du texte suivant tout en conservant exactement le sens. Renvoie uniquement le texte amélioré :\n\n${text}`,
  },
  {
    id: 'fix_spelling',
    label: 'Corriger l’orthographe',
    shortDescription: 'Corriger grammaire, accords et ponctuation',
    category: 'edit',
    needsSelection: true,
    buildPrompt: (text) =>
      `Corrige l'orthographe, la grammaire et la ponctuation du texte suivant sans modifier son style ni son sens. Renvoie uniquement le texte corrigé :\n\n${text}`,
  },
  {
    id: 'shorter',
    label: 'Raccourcir',
    shortDescription: 'Aller à l’essentiel en moins de mots',
    category: 'edit',
    needsSelection: true,
    buildPrompt: (text) =>
      `Condense le texte suivant pour qu'il soit nettement plus court et percutant, sans perdre les informations essentielles. Renvoie uniquement le résultat :\n\n${text}`,
  },
  {
    id: 'longer',
    label: 'Développer',
    shortDescription: 'Enrichir avec davantage de détails',
    category: 'edit',
    needsSelection: true,
    buildPrompt: (text) =>
      `Développe et approfondis le texte suivant avec des précisions utiles et un ton naturel. Renvoie uniquement le texte enrichi :\n\n${text}`,
  },
  {
    id: 'tone_professional',
    label: 'Ton professionnel',
    shortDescription: 'Formulation claire et adaptée au travail',
    category: 'edit',
    needsSelection: true,
    buildPrompt: (text) =>
      `Réécris le texte suivant sur un ton professionnel, posé et précis. Renvoie uniquement le texte réécrit :\n\n${text}`,
  },
  {
    id: 'tone_casual',
    label: 'Ton décontracté',
    shortDescription: 'Style plus naturel et accessible',
    category: 'edit',
    needsSelection: true,
    buildPrompt: (text) =>
      `Réécris le texte suivant sur un ton plus naturel, chaleureux et décontracté. Renvoie uniquement le texte réécrit :\n\n${text}`,
  },
  {
    id: 'tone_direct',
    label: 'Ton direct',
    shortDescription: 'Phrases courtes orientées action',
    category: 'edit',
    needsSelection: true,
    buildPrompt: (text) =>
      `Réécris le texte suivant de façon directe, concise et orientée action. Renvoie uniquement le texte réécrit :\n\n${text}`,
  },
  {
    id: 'summarize',
    label: 'Résumer',
    shortDescription: 'Extraire les points clés en quelques lignes',
    category: 'generate',
    needsSelection: false,
    buildPrompt: (text, pageContext) =>
      `Fais un résumé clair et structuré (quelques puces concises + 1 phrase de synthèse) du contenu suivant :\n\n${text || pageContext}`,
  },
  {
    id: 'extract_todos',
    label: 'Extraire les tâches',
    shortDescription: 'Convertir en liste de cases à cocher',
    category: 'generate',
    needsSelection: false,
    buildPrompt: (text, pageContext) =>
      `Identifie toutes les actions concrètes à réaliser dans le contenu ci-dessous et renvoie-les uniquement sous forme de liste de tâches Markdown (- [ ] tâche) :\n\n${text || pageContext}`,
  },
  {
    id: 'continue_writing',
    label: 'Rédiger la suite',
    shortDescription: 'Prolonger la page dans le même ton',
    category: 'generate',
    needsSelection: false,
    buildPrompt: (text, pageContext) =>
      `Rédige la suite logique et cohérente du document ci-dessous dans le même style. Ne répète pas le texte existant :\n\n${pageContext}\n\n${text ? `Dernier paragraphe : ${text}` : ''}`,
  },
  {
    id: 'explain',
    label: 'Expliquer simplement',
    shortDescription: 'Vulgariser un passage technique',
    category: 'generate',
    needsSelection: true,
    buildPrompt: (text) =>
      `Explique simplement et clairement le concept ou passage suivant à quelqu'un qui découvre le sujet :\n\n${text}`,
  },
  {
    id: 'brainstorm',
    label: 'Trouver des idées',
    shortDescription: 'Proposer 6 pistes concrètes',
    category: 'generate',
    needsSelection: false,
    buildPrompt: (text, pageContext) =>
      `Propose 6 idées concrètes, originales et actionnables à partir du sujet suivant, présentées en liste à puces :\n\n${text || pageContext}`,
  },
  {
    id: 'outline',
    label: 'Créer un plan structuré',
    shortDescription: 'Générer une structure de page complète',
    category: 'generate',
    needsSelection: false,
    buildPrompt: (text, pageContext) =>
      `Crée un plan Markdown structuré (titres ##, sous-parties et points clés) pour organiser le sujet suivant :\n\n${text || pageContext}`,
  },
  {
    id: 'structure_page',
    label: 'Structurer en blocs',
    shortDescription: 'Réorganiser la page avec titres, listes, tâches et tableaux',
    category: 'generate',
    needsSelection: false,
    buildPrompt: (text, pageContext) =>
      `Analyse le contenu ci-dessous et propose des opérations JSON structurées (insert_block, update_block, delete_block) pour organiser clairement la page avec des titres, listes à puces, cases à cocher, encadrés ou tableaux si pertinent :\n\n${text || pageContext}`,
  },
  {
    id: 'translate_en',
    label: 'Traduire en anglais',
    shortDescription: 'Traduction fidèle et idiomatique',
    category: 'translate',
    needsSelection: true,
    buildPrompt: (text, pageContext) =>
      `Traduis fidèlement le texte suivant en anglais naturel et courant. Renvoie uniquement la traduction :\n\n${text || pageContext}`,
  },
  {
    id: 'translate_es',
    label: 'Traduire en espagnol',
    shortDescription: 'Traduction fidèle et naturelle',
    category: 'translate',
    needsSelection: true,
    buildPrompt: (text, pageContext) =>
      `Traduis fidèlement le texte suivant en espagnol naturel. Renvoie uniquement la traduction :\n\n${text || pageContext}`,
  },
  {
    id: 'translate_de',
    label: 'Traduire en allemand',
    shortDescription: 'Traduction claire et rigoureuse',
    category: 'translate',
    needsSelection: true,
    buildPrompt: (text, pageContext) =>
      `Traduis fidèlement le texte suivant en allemand naturel. Renvoie uniquement la traduction :\n\n${text || pageContext}`,
  },
  {
    id: 'custom',
    label: 'Instruction libre',
    shortDescription: 'Demander ce que vous voulez à GPT OSS 20B',
    category: 'generate',
    needsSelection: false,
    buildPrompt: (text, pageContext, customPrompt) =>
      `${customPrompt ?? 'Analyse le texte suivant.'}\n\n${text ? `Texte ciblé :\n${text}\n\n` : ''}${pageContext ? `Contexte de la page :\n${pageContext}` : ''}`.trim(),
  },
];

export interface ChatTurn {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

function buildHeaders(settings: AISettings): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (settings.apiKey.trim()) {
    headers.Authorization = `Bearer ${settings.apiKey.trim()}`;
  }
  return headers;
}

export function describeLocalError(err: unknown, settings: AISettings): string {
  const isHttpsPage =
    typeof window !== 'undefined' && window.location.protocol === 'https:';
  const isHttpTarget = /^http:\/\//i.test(settings.baseUrl.trim());
  const isLocalhost =
    /^http:\/\/(localhost|127\.0\.0\.1|\[\:\:1\])/i.test(settings.baseUrl.trim());

  if (err instanceof DOMException && err.name === 'AbortError') {
    return 'Génération interrompue.';
  }

  const rawMsg = err instanceof Error ? err.message : String(err);

  if (/Failed to fetch|NetworkError|Load failed/i.test(rawMsg)) {
    if (isHttpsPage && isHttpTarget && !isLocalhost) {
      return `Le navigateur bloque l’appel HTTP depuis une page HTTPS (${settings.baseUrl}). Utilisez localhost ou un tunnel HTTPS.`;
    }
    if (settings.provider === 'ollama') {
      return `Impossible de joindre Ollama sur ${settings.baseUrl}. Vérifiez qu'Ollama est lancé avec CORS autorisé (OLLAMA_ORIGINS="*" ollama serve) et que le modèle « ${settings.model} » est installé.`;
    }
    if (settings.provider === 'lmstudio') {
      return `Impossible de joindre LM Studio sur ${settings.baseUrl}. Vérifiez que le serveur local est démarré et que « Enable CORS » est activé.`;
    }
    return `Impossible de joindre votre serveur local sur ${settings.baseUrl}. Vérifiez l'URL, que le serveur est actif et que les en-têtes CORS autorisent ce navigateur.`;
  }

  return rawMsg || 'Erreur inconnue lors de la communication avec GPT OSS 20B.';
}

export async function testLocalConnection(
  settings: AISettings,
  timeoutMs = 5000
): Promise<AIConnectionInfo> {
  const endpoint = buildModelsEndpoint(settings);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const start = performance.now();

  try {
    const res = await fetch(endpoint, {
      method: 'GET',
      headers: buildHeaders(settings),
      signal: controller.signal,
    });
    const latencyMs = Math.round(performance.now() - start);

    if (!res.ok) {
      return {
        status: 'error',
        latencyMs,
        models: [],
        checkedAt: Date.now(),
        error: `Le serveur a répondu HTTP ${res.status} sur ${endpoint}.`,
      };
    }

    const data = (await res.json()) as {
      models?: Array<{ name?: string; model?: string }>;
      data?: Array<{ id?: string }>;
    };

    const models: string[] = [];
    if (Array.isArray(data.models)) {
      for (const m of data.models) {
        const name = m.name ?? m.model;
        if (name) models.push(name);
      }
    } else if (Array.isArray(data.data)) {
      for (const m of data.data) {
        if (m.id) models.push(m.id);
      }
    }

    return {
      status: 'connected',
      latencyMs,
      models,
      checkedAt: Date.now(),
    };
  } catch (err) {
    return {
      status: 'error',
      models: [],
      checkedAt: Date.now(),
      error:
        err instanceof DOMException && err.name === 'AbortError'
          ? `Délai dépassé (${Math.round(timeoutMs / 1000)} s) en tentant de joindre ${endpoint}.`
          : describeLocalError(err, settings),
    };
  } finally {
    clearTimeout(timer);
  }
}

export type LocalResponseFormat =
  | { type: 'json_schema'; name?: string; schema: Record<string, unknown> }
  | { type: 'json_object' };

export async function streamLocalChat(params: {
  settings: AISettings;
  messages: ChatTurn[];
  signal?: AbortSignal;
  responseFormat?: LocalResponseFormat;
  onToken?: (delta: string, fullText: string) => void;
}): Promise<string> {
  const { settings, messages, signal, responseFormat, onToken } = params;
  const endpoint = buildChatEndpoint(settings);

  const isOllama = settings.provider === 'ollama';
  const payload: Record<string, unknown> = isOllama
    ? {
        model: settings.model,
        messages,
        stream: settings.stream,
        options: {
          temperature: settings.temperature,
          num_predict: settings.maxTokens,
        },
        ...(responseFormat
          ? {
              format:
                responseFormat.type === 'json_schema'
                  ? responseFormat.schema
                  : 'json',
            }
          : {}),
      }
    : {
        model: settings.model,
        messages,
        stream: settings.stream,
        temperature: settings.temperature,
        max_tokens: settings.maxTokens,
        ...(responseFormat
          ? {
              response_format:
                responseFormat.type === 'json_schema'
                  ? {
                      type: 'json_schema',
                      json_schema: {
                        name: responseFormat.name ?? 'noteme_blocks',
                        strict: true,
                        schema: responseFormat.schema,
                      },
                    }
                  : { type: 'json_object' },
            }
          : {}),
      };

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: buildHeaders(settings),
    body: JSON.stringify(payload),
    signal,
  });

  if (!res.ok) {
    let detail = '';
    try {
      const errBody = await res.text();
      detail = errBody.slice(0, 240);
    } catch {
      // ignore body read error
    }
    if (res.status === 404 && isOllama) {
      throw new Error(
        `Modèle « ${settings.model} » introuvable dans Ollama. Lancez : ollama pull ${settings.model}`
      );
    }
    throw new Error(
      `Erreur HTTP ${res.status} de ${endpoint}${detail ? ` — ${detail}` : ''}`
    );
  }

  if (!settings.stream || !res.body) {
    const json = (await res.json()) as {
      message?: { content?: string };
      choices?: Array<{ message?: { content?: string } }>;
    };
    const text =
      json.message?.content ?? json.choices?.[0]?.message?.content ?? '';
    if (onToken && text) onToken(text, text);
    return text;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let fullText = '';

  const processLine = (rawLine: string) => {
    const line = rawLine.trim();
    if (!line) return;

    if (isOllama) {
      try {
        const parsed = JSON.parse(line) as {
          message?: { content?: string };
          error?: string;
        };
        if (parsed.error) throw new Error(parsed.error);
        const delta = parsed.message?.content ?? '';
        if (delta) {
          fullText += delta;
          onToken?.(delta, fullText);
        }
      } catch (parseErr) {
        if (parseErr instanceof SyntaxError) return;
        throw parseErr;
      }
    } else {
      if (!line.startsWith('data:')) return;
      const payloadStr = line.slice(5).trim();
      if (payloadStr === '[DONE]') return;
      try {
        const parsed = JSON.parse(payloadStr) as {
          choices?: Array<{ delta?: { content?: string } }>;
          error?: { message?: string };
        };
        if (parsed.error?.message) throw new Error(parsed.error.message);
        const delta = parsed.choices?.[0]?.delta?.content ?? '';
        if (delta) {
          fullText += delta;
          onToken?.(delta, fullText);
        }
      } catch (parseErr) {
        if (parseErr instanceof SyntaxError) return;
        throw parseErr;
      }
    }
  };

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';

    for (const rawLine of lines) {
      processLine(rawLine);
    }
  }

  buffer += decoder.decode();
  if (buffer.trim()) {
    processLine(buffer);
  }

  return fullText;
}
