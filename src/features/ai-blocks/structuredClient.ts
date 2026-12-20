import type { AISettings, Page } from '../../types';
import { streamLocalChat, type ChatTurn } from '../../utils/localAi';
import {
  AI_BLOCKS_RESPONSE_JSON_SCHEMA,
  pageToBlockContext,
  validateAiBlockResponse,
  type AIBlockResponse,
} from './schema';
import { buildBlocksSystemPrompt, buildStructuredActionPrompt } from './systemPrompt';

/**
 * Extrait un objet ou tableau JSON équilibré depuis une réponse brute du modèle local,
 * même entourée de texte ou de balises ```json ... ```.
 */
export function extractJsonObject(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;

  const objStart = candidate.indexOf('{');
  const arrStart = candidate.indexOf('[');
  let start = -1;
  let openChar = '{';
  let closeChar = '}';
  if (objStart !== -1 && (arrStart === -1 || objStart < arrStart)) {
    start = objStart;
  } else if (arrStart !== -1) {
    start = arrStart;
    openChar = '[';
    closeChar = ']';
  }
  if (start === -1) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = start; i < candidate.length; i++) {
    const ch = candidate[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === '\\' && inString) {
      escaped = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      continue;
    }
    if (inString) continue;
    if (ch === openChar) depth++;
    else if (ch === closeChar) {
      depth--;
      if (depth === 0) {
        return candidate.slice(start, i + 1);
      }
    }
  }

  return null;
}

function parseJsonLenient(slice: string): unknown {
  try {
    return JSON.parse(slice);
  } catch {
    // Corrige les virgules traînantes fréquentes produites par les modèles locaux
    const cleaned = slice.replace(/,\s*([}\]])/g, '$1');
    return JSON.parse(cleaned);
  }
}

export interface StructuredRunProgress {
  attempt: number;
  maxAttempts: number;
  phase: 'generating' | 'retrying' | 'fallback_no_schema';
  rawText: string;
  validationErrors?: string[];
}

export interface StructuredRunResult {
  response: AIBlockResponse;
  rawText: string;
  attempts: number;
  usedSchemaConstraint: boolean;
}

function isSchemaUnsupportedError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /HTTP (400|422)|response_format|format|json_schema|invalid schema|grammar|oneOf|anyOf|not supported|unknown field/i.test(msg);
}

/**
 * Appelle le modèle local pour produire une réponse JSON structurée conforme au schéma.
 * - Active la sortie contrainte par schéma JSON si le serveur local la supporte.
 * - Bascule automatiquement en mode texte JSON strict si le moteur rejette le schéma.
 * - Valide le JSON retourné et réessaie automatiquement en renvoyant l'erreur précise.
 */
export async function runStructuredAiBlocks(params: {
  settings: AISettings;
  page: Page;
  instruction: string;
  targetBlockId?: string;
  targetText?: string;
  extraContext?: string;
  maxRetries?: number;
  signal?: AbortSignal;
  onProgress?: (progress: StructuredRunProgress) => void;
}): Promise<StructuredRunResult> {
  const {
    settings,
    page,
    instruction,
    targetBlockId,
    targetText,
    extraContext,
    maxRetries = 2,
    signal,
    onProgress,
  } = params;

  const maxAttempts = maxRetries + 1;
  const pageContext = [pageToBlockContext(page), extraContext].filter(Boolean).join('\n\n');
  const systemPrompt = buildBlocksSystemPrompt(settings.systemPrompt);
  const initialUserPrompt = buildStructuredActionPrompt(
    instruction,
    pageContext,
    targetBlockId,
    targetText
  );

  const messages: ChatTurn[] = [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: initialUserPrompt },
  ];

  // Température plus basse pour fiabiliser la syntaxe JSON structurée
  const structuredSettings: AISettings = {
    ...settings,
    temperature: Math.min(settings.temperature, 0.25),
  };

  let useSchemaConstraint = true;
  let lastErrors: string[] = [];
  let lastRawText = '';

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    onProgress?.({
      attempt,
      maxAttempts,
      phase: attempt === 1 ? 'generating' : 'retrying',
      rawText: '',
      validationErrors: attempt > 1 ? lastErrors : undefined,
    });

    let rawText = '';
    try {
      rawText = await streamLocalChat({
        settings: structuredSettings,
        messages,
        signal,
        responseFormat: useSchemaConstraint
          ? {
              type: 'json_schema',
              name: 'noteme_block_actions',
              schema: AI_BLOCKS_RESPONSE_JSON_SCHEMA,
            }
          : undefined,
        onToken: (_delta, full) => {
          onProgress?.({
            attempt,
            maxAttempts,
            phase: attempt === 1 ? 'generating' : 'retrying',
            rawText: full,
          });
        },
      });
    } catch (err) {
      if (useSchemaConstraint && isSchemaUnsupportedError(err)) {
        useSchemaConstraint = false;
        onProgress?.({
          attempt,
          maxAttempts,
          phase: 'fallback_no_schema',
          rawText: '',
        });
        rawText = await streamLocalChat({
          settings: structuredSettings,
          messages,
          signal,
          onToken: (_delta, full) => {
            onProgress?.({
              attempt,
              maxAttempts,
              phase: 'fallback_no_schema',
              rawText: full,
            });
          },
        });
      } else {
        throw err;
      }
    }

    lastRawText = rawText;
    const jsonSlice = extractJsonObject(rawText);

    if (!jsonSlice) {
      lastErrors = ['Aucun objet JSON valide trouvé dans la réponse du modèle.'];
    } else {
      let parsed: unknown;
      try {
        const rawParsed = parseJsonLenient(jsonSlice);
        parsed = Array.isArray(rawParsed)
          ? { summary: 'Modifications proposées par l’IA locale', actions: rawParsed }
          : rawParsed;
        const validation = validateAiBlockResponse(parsed);
        if (validation.ok) {
          return {
            response: validation.value,
            rawText,
            attempts: attempt,
            usedSchemaConstraint: useSchemaConstraint,
          };
        }
        lastErrors = validation.errors;
      } catch (parseErr) {
        lastErrors = [
          `JSON mal formé : ${parseErr instanceof Error ? parseErr.message : String(parseErr)}`,
        ];
      }
    }

    if (attempt < maxAttempts) {
      messages.push({ role: 'assistant', content: rawText.slice(0, 3000) });
      messages.push({
        role: 'user',
        content: [
          "La réponse précédente n'est pas conforme au schéma JSON requis.",
          'Erreurs détectées :',
          ...lastErrors.map((e) => `- ${e}`),
          '',
          'Exemple EXACT attendu pour insert_block (type et content DOIVENT être dans "block") :',
          '{"summary":"Ajout d’un titre","actions":[{"tool":"insert_block","position":"end","block":{"type":"h2","content":"Mon titre"}}]}',
          '',
          'Corrige et renvoie UNIQUEMENT l’objet JSON valide { "summary": string, "actions": [...] }.',
        ].join('\n'),
      });
    }
  }

  throw new Error(
    `Le modèle local n'a pas produit un JSON de blocs valide après ${maxAttempts} tentatives (${lastErrors[0] ?? 'format invalide'}).`
  );
}
