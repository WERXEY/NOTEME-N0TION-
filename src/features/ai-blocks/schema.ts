import type {
  Block,
  BlockType,
  DatabaseData,
  DatabasePriority,
  DatabaseRow,
  DatabaseStatus,
  DatabaseViewMode,
  Page,
  TableData,
} from '../../types';
import { createId, sanitizeInlineHtml, stripHtml } from '../../utils/workspaceLogic';
import { createDefaultDrawingData, type DrawingData } from '../drawing-block/drawingTypes';

export const ALL_BLOCK_TYPES: readonly BlockType[] = [
  'paragraph',
  'h1',
  'h2',
  'h3',
  'bullet',
  'numbered',
  'todo',
  'toggle',
  'quote',
  'callout',
  'code',
  'divider',
  'table',
  'database',
  'drawing',
  'math',
  'mermaid',
  'image',
  'file',
  'synced',
] as const;

const BLOCK_TYPE_SET = new Set<string>(ALL_BLOCK_TYPES);
const CALLOUT_TONES = new Set(['neutral', 'blue', 'amber', 'green']);
const DB_STATUSES: readonly DatabaseStatus[] = ['À faire', 'En cours', 'En revue', 'Terminé'];
const DB_PRIORITIES: readonly DatabasePriority[] = ['Haute', 'Moyenne', 'Basse'];
const DB_VIEW_MODES: readonly DatabaseViewMode[] = ['table', 'kanban', 'gallery', 'calendar'];

export interface BlockNodeProps {
  checked?: boolean;
  isOpen?: boolean;
  toggleBody?: string;
  calloutIcon?: string;
  calloutTone?: 'neutral' | 'blue' | 'amber' | 'green';
  language?: string;
  tableData?: TableData;
  databaseData?: DatabaseData;
  drawingData?: DrawingData;
  latex?: string;
  mermaidCode?: string;
  syncedGroupId?: string;
}

/**
 * Représentation JSON canonique d'un bloc (de base ou avancé).
 * Supporte les propriétés spécifiques et des enfants optionnels.
 */
export interface BlockNode {
  type: BlockType;
  content: string;
  props?: BlockNodeProps;
  children?: BlockNode[];
}

export type BlockInsertPosition =
  | 'start'
  | 'end'
  | { after: string }
  | { before: string }
  | { index: number };

export interface InsertBlockToolCall {
  tool: 'insert_block';
  block: BlockNode;
  position?: BlockInsertPosition;
}

export interface UpdateBlockToolCall {
  tool: 'update_block';
  blockId: string;
  patch: {
    type?: BlockType;
    content?: string;
    props?: BlockNodeProps;
  };
}

export interface DeleteBlockToolCall {
  tool: 'delete_block';
  blockId: string;
}

export type BlockToolCall =
  | InsertBlockToolCall
  | UpdateBlockToolCall
  | DeleteBlockToolCall;

export interface AIBlockResponse {
  summary: string;
  actions: BlockToolCall[];
}

/**
 * Schéma JSON unique décrivant tous les blocs disponibles (de base et avancés).
 */
export const BLOCK_NODE_JSON_SCHEMA: Record<string, unknown> = {
  type: 'object',
  additionalProperties: false,
  required: ['type', 'content'],
  properties: {
    type: {
      type: 'string',
      enum: [...ALL_BLOCK_TYPES],
    },
    content: {
      type: 'string',
      description: 'Texte principal du bloc (vide pour divider/table/database).',
    },
    props: {
      type: 'object',
      additionalProperties: false,
      properties: {
        checked: { type: 'boolean' },
        isOpen: { type: 'boolean' },
        toggleBody: { type: 'string' },
        calloutIcon: { type: 'string' },
        calloutTone: { type: 'string', enum: ['neutral', 'blue', 'amber', 'green'] },
        language: { type: 'string' },
        tableData: {
          type: 'object',
          additionalProperties: false,
          required: ['headers', 'rows'],
          properties: {
            headers: { type: 'array', items: { type: 'string' } },
            rows: {
              type: 'array',
              items: { type: 'array', items: { type: 'string' } },
            },
          },
        },
        databaseData: {
          type: 'object',
          additionalProperties: false,
          required: ['title', 'viewMode', 'rows'],
          properties: {
            title: { type: 'string' },
            viewMode: { type: 'string', enum: [...DB_VIEW_MODES] },
            rows: {
              type: 'array',
              items: {
                type: 'object',
                additionalProperties: false,
                required: ['title', 'status', 'priority'],
                properties: {
                  title: { type: 'string' },
                  status: { type: 'string', enum: [...DB_STATUSES] },
                  priority: { type: 'string', enum: [...DB_PRIORITIES] },
                  category: { type: 'string' },
                  assignee: { type: 'string' },
                  dueDate: { type: 'string' },
                  notes: { type: 'string' },
                },
              },
            },
          },
        },
      },
    },
    children: {
      type: 'array',
      description: 'Blocs enfants éventuels (ex: contenu d’un bloc toggle ou d’une section).',
      items: {
        type: 'object',
        required: ['type', 'content'],
        properties: {
          type: { type: 'string', enum: [...ALL_BLOCK_TYPES] },
          content: { type: 'string' },
          props: { type: 'object' },
        },
      },
    },
  },
};

/**
 * Schéma JSON de la réponse complète attendue du modèle local en mode outils.
 */
export const AI_BLOCKS_RESPONSE_JSON_SCHEMA: Record<string, unknown> = {
  type: 'object',
  additionalProperties: false,
  required: ['summary', 'actions'],
  properties: {
    summary: {
      type: 'string',
      description: 'Résumé bref en français des modifications proposées.',
    },
    actions: {
      type: 'array',
      minItems: 1,
      items: {
        anyOf: [
          {
            type: 'object',
            additionalProperties: false,
            required: ['tool', 'block'],
            properties: {
              tool: { type: 'string', enum: ['insert_block'] },
              position: {
                type: 'string',
                description: '"start", "end", "after:blockId", "before:blockId" ou "index:0".',
              },
              block: BLOCK_NODE_JSON_SCHEMA,
            },
          },
          {
            type: 'object',
            additionalProperties: false,
            required: ['tool', 'blockId', 'patch'],
            properties: {
              tool: { type: 'string', enum: ['update_block'] },
              blockId: { type: 'string' },
              patch: {
                type: 'object',
                additionalProperties: false,
                properties: {
                  type: { type: 'string', enum: [...ALL_BLOCK_TYPES] },
                  content: { type: 'string' },
                  props: { type: 'object' },
                },
              },
            },
          },
          {
            type: 'object',
            additionalProperties: false,
            required: ['tool', 'blockId'],
            properties: {
              tool: { type: 'string', enum: ['delete_block'] },
              blockId: { type: 'string' },
            },
          },
        ],
      },
    },
  },
};

export type ValidationResult<T> =
  | { ok: true; value: T }
  | { ok: false; errors: string[] };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function sanitizeTextForBlock(type: BlockType, raw: string): string {
  return type === 'code' ? raw : sanitizeInlineHtml(raw);
}

function validateTableData(raw: unknown, path: string, errors: string[]): TableData | undefined {
  if (!isRecord(raw)) {
    errors.push(`${path} doit être un objet { headers, rows }.`);
    return undefined;
  }
  if (!Array.isArray(raw.headers) || raw.headers.length === 0) {
    errors.push(`${path}.headers doit être un tableau non vide de textes.`);
    return undefined;
  }
  const headers = raw.headers.map((h) => String(h ?? '').trim() || 'Colonne');
  const rawRows = Array.isArray(raw.rows) ? raw.rows : [];
  const rows = rawRows
    .filter((r): r is unknown[] => Array.isArray(r))
    .map((r) => headers.map((_, idx) => String(r[idx] ?? '')));
  return { headers, rows };
}

function validateDatabaseData(
  raw: unknown,
  path: string,
  errors: string[]
): DatabaseData | undefined {
  if (!isRecord(raw)) {
    errors.push(`${path} doit être un objet { title, viewMode, rows }.`);
    return undefined;
  }
  const title = typeof raw.title === 'string' && raw.title.trim() ? raw.title.trim() : 'Nouvelle base';
  const viewMode: DatabaseViewMode =
    typeof raw.viewMode === 'string' && DB_VIEW_MODES.includes(raw.viewMode as DatabaseViewMode)
      ? (raw.viewMode as DatabaseViewMode)
      : 'table';
  const rawRows = Array.isArray(raw.rows) ? raw.rows : [];
  const rows: DatabaseRow[] = [];

  rawRows.forEach((item, idx) => {
    if (!isRecord(item)) {
      errors.push(`${path}.rows[${idx}] doit être un objet.`);
      return;
    }
    const rowTitle = String(item.title ?? '').trim();
    if (!rowTitle) {
      errors.push(`${path}.rows[${idx}].title est requis.`);
      return;
    }
    const status: DatabaseStatus =
      typeof item.status === 'string' && DB_STATUSES.includes(item.status as DatabaseStatus)
        ? (item.status as DatabaseStatus)
        : 'À faire';
    const priority: DatabasePriority =
      typeof item.priority === 'string' && DB_PRIORITIES.includes(item.priority as DatabasePriority)
        ? (item.priority as DatabasePriority)
        : 'Moyenne';

    rows.push({
      id: typeof item.id === 'string' && item.id.trim() ? item.id.trim() : createId('row'),
      title: rowTitle,
      status,
      priority,
      category: typeof item.category === 'string' ? item.category.trim() : '',
      assignee: typeof item.assignee === 'string' ? item.assignee.trim() : '',
      dueDate: typeof item.dueDate === 'string' ? item.dueDate.trim() : '',
      notes: typeof item.notes === 'string' ? item.notes.trim() : '',
    });
  });

  return { title, viewMode, rows };
}

function validateProps(
  rawProps: unknown,
  path: string,
  errors: string[]
): BlockNodeProps | undefined {
  if (rawProps === undefined || rawProps === null) return undefined;
  if (!isRecord(rawProps)) {
    errors.push(`${path} doit être un objet.`);
    return undefined;
  }
  const props: BlockNodeProps = {};
  if (typeof rawProps.checked === 'boolean') props.checked = rawProps.checked;
  if (typeof rawProps.isOpen === 'boolean') props.isOpen = rawProps.isOpen;
  if (typeof rawProps.toggleBody === 'string') {
    props.toggleBody = rawProps.toggleBody;
  }
  if (typeof rawProps.calloutIcon === 'string' && rawProps.calloutIcon.trim()) {
    props.calloutIcon = rawProps.calloutIcon.trim().slice(0, 8);
  }
  if (typeof rawProps.calloutTone === 'string' && CALLOUT_TONES.has(rawProps.calloutTone)) {
    props.calloutTone = rawProps.calloutTone as BlockNodeProps['calloutTone'];
  }
  if (typeof rawProps.language === 'string' && rawProps.language.trim()) {
    props.language = rawProps.language.trim().toLowerCase().slice(0, 32);
  }
  if (rawProps.tableData !== undefined) {
    const tableData = validateTableData(rawProps.tableData, `${path}.tableData`, errors);
    if (tableData) props.tableData = tableData;
  }
  if (rawProps.databaseData !== undefined) {
    const databaseData = validateDatabaseData(rawProps.databaseData, `${path}.databaseData`, errors);
    if (databaseData) props.databaseData = databaseData;
  }
  if (typeof rawProps.latex === 'string' && rawProps.latex.trim()) {
    props.latex = rawProps.latex.trim();
  }
  if (typeof rawProps.mermaidCode === 'string' && rawProps.mermaidCode.trim()) {
    props.mermaidCode = rawProps.mermaidCode.trim();
  }
  if (typeof rawProps.syncedGroupId === 'string' && rawProps.syncedGroupId.trim()) {
    props.syncedGroupId = rawProps.syncedGroupId.trim().slice(0, 80);
  }
  return Object.keys(props).length > 0 ? props : undefined;
}

export function validateBlockNode(
  raw: unknown,
  path = 'block',
  depth = 0
): ValidationResult<BlockNode> {
  const errors: string[] = [];
  if (!isRecord(raw)) {
    return { ok: false, errors: [`${path} doit être un objet JSON.`] };
  }
  const typeRaw = raw.type;
  if (typeof typeRaw !== 'string' || !BLOCK_TYPE_SET.has(typeRaw)) {
    return {
      ok: false,
      errors: [`${path}.type invalide (${String(typeRaw)}). Valeurs autorisées : ${ALL_BLOCK_TYPES.join(', ')}.`],
    };
  }
  const type = typeRaw as BlockType;
  if (
    raw.content !== undefined &&
    typeof raw.content !== 'string' &&
    typeof raw.content !== 'number' &&
    typeof raw.content !== 'boolean'
  ) {
    errors.push(`${path}.content doit être une chaîne de caractères.`);
  }
  const rawContentStr =
    typeof raw.content === 'string'
      ? raw.content
      : typeof raw.content === 'number' || typeof raw.content === 'boolean'
      ? String(raw.content)
      : '';
  const content = sanitizeTextForBlock(type, rawContentStr);
  const props = validateProps(raw.props, `${path}.props`, errors);

  let children: BlockNode[] | undefined;
  if (raw.children !== undefined) {
    if (!Array.isArray(raw.children)) {
      errors.push(`${path}.children doit être un tableau.`);
    } else if (depth >= 3) {
      errors.push(`${path}.children dépasse la profondeur maximale autorisée (3).`);
    } else {
      const validatedChildren: BlockNode[] = [];
      raw.children.forEach((child, idx) => {
        const res = validateBlockNode(child, `${path}.children[${idx}]`, depth + 1);
        if (res.ok) validatedChildren.push(res.value);
        else errors.push(...res.errors);
      });
      if (validatedChildren.length > 0) children = validatedChildren;
    }
  }

  if (errors.length > 0) return { ok: false, errors };
  return {
    ok: true,
    value: {
      type,
      content,
      ...(props ? { props } : {}),
      ...(children ? { children } : {}),
    },
  };
}

function parseInsertPosition(raw: unknown): BlockInsertPosition {
  if (raw === undefined || raw === null || raw === 'end') return 'end';
  if (raw === 'start') return 'start';
  if (typeof raw === 'number' && Number.isInteger(raw) && raw >= 0) {
    return { index: raw };
  }
  if (typeof raw === 'string') {
    if (raw.startsWith('after:')) return { after: raw.slice(6).trim() };
    if (raw.startsWith('before:')) return { before: raw.slice(7).trim() };
    if (raw.startsWith('index:')) {
      const idx = Number(raw.slice(6).trim());
      if (Number.isInteger(idx) && idx >= 0) return { index: idx };
    }
    return 'end';
  }
  if (isRecord(raw)) {
    if (typeof raw.after === 'string' && raw.after.trim()) {
      return { after: raw.after.trim() };
    }
    if (typeof raw.before === 'string' && raw.before.trim()) {
      return { before: raw.before.trim() };
    }
    if (typeof raw.index === 'number' && Number.isInteger(raw.index) && raw.index >= 0) {
      return { index: raw.index };
    }
  }
  return 'end';
}

function tryParseJsonString(value: unknown): unknown {
  let current: unknown = value;
  for (let depth = 0; depth < 3; depth++) {
    if (typeof current !== 'string') return current;
    let trimmed = current.trim();
    const fence = trimmed.match(/^```(?:json)?\s*([\s\S]*?)```$/i);
    if (fence) trimmed = fence[1].trim();
    if (!trimmed.startsWith('{') && !trimmed.startsWith('[') && !trimmed.startsWith('"')) {
      return current;
    }
    try {
      current = JSON.parse(trimmed);
    } catch {
      try {
        current = JSON.parse(trimmed.replace(/,\s*([}\]])/g, '$1'));
      } catch {
        return current;
      }
    }
  }
  return current;
}

function normalizeToolName(rawTool: unknown): string {
  const t = String(rawTool ?? '').trim().toLowerCase();
  if (['insert_block', 'add_block', 'create_block', 'append_block', 'insert'].includes(t)) {
    return 'insert_block';
  }
  if (['update_block', 'edit_block', 'modify_block', 'replace_block', 'update'].includes(t)) {
    return 'update_block';
  }
  if (['delete_block', 'remove_block', 'delete'].includes(t)) {
    return 'delete_block';
  }
  return t;
}

function describeReceivedKeys(raw: Record<string, unknown>): string {
  const keys = Object.keys(raw);
  return keys.length > 0 ? `reçu : clés [${keys.join(', ')}]` : 'reçu : objet vide';
}

function extractInsertBlockCandidate(raw: Record<string, unknown>): unknown {
  const direct = tryParseJsonString(raw.block);
  if (isRecord(direct)) return direct;

  // Variantes fréquentes des modèles locaux (ex: gpt-oss:20b) :
  // - bloc imbriqué sous un alias (node / item / data / payload / patch)
  for (const alias of ['node', 'item', 'data', 'payload', 'patch'] as const) {
    const candidate = tryParseJsonString(raw[alias]);
    if (isRecord(candidate) && typeof candidate.type === 'string') {
      return candidate;
    }
  }

  // - propriétés du bloc placées à plat directement sur l'action
  if (typeof raw.type === 'string') {
    const flat: Record<string, unknown> = {
      type: raw.type,
      content: raw.content ?? raw.text ?? raw.value ?? raw.markdown ?? '',
    };
    if (raw.props !== undefined) flat.props = raw.props;
    if (raw.children !== undefined) flat.children = raw.children;
    return flat;
  }

  // - chaîne brute dans "block", "text", "markdown" ou "value"
  for (const key of ['block', 'text', 'markdown', 'value'] as const) {
    if (typeof raw[key] === 'string' && raw[key].trim()) {
      return {
        type: typeof raw.blockType === 'string' ? raw.blockType : 'paragraph',
        content: raw[key],
      };
    }
  }

  return direct;
}

export function validateToolCall(raw: unknown, path = 'action'): ValidationResult<BlockToolCall> {
  if (!isRecord(raw)) {
    return { ok: false, errors: [`${path} doit être un objet JSON.`] };
  }
  const tool = normalizeToolName(raw.tool);
  if (tool === 'insert_block') {
    const candidate = extractInsertBlockCandidate(raw);
    const blockRes = validateBlockNode(candidate, `${path}.block`);
    if (!blockRes.ok) {
      if (!isRecord(candidate)) {
        return {
          ok: false,
          errors: [
            `${path}.block doit être un objet JSON { type, content } (${describeReceivedKeys(raw)}, block=${String(raw.block)}).`,
          ],
        };
      }
      return { ok: false, errors: blockRes.errors };
    }
    return {
      ok: true,
      value: {
        tool: 'insert_block',
        block: blockRes.value,
        position: parseInsertPosition(raw.position),
      },
    };
  }
  if (tool === 'update_block') {
    const blockId = typeof raw.blockId === 'string' ? raw.blockId.trim() : '';
    if (!blockId) {
      return { ok: false, errors: [`${path}.blockId est requis pour update_block.`] };
    }
    if (!isRecord(raw.patch)) {
      return { ok: false, errors: [`${path}.patch doit être un objet pour update_block.`] };
    }
    const errors: string[] = [];
    const patch: UpdateBlockToolCall['patch'] = {};
    if (raw.patch.type !== undefined) {
      if (typeof raw.patch.type !== 'string' || !BLOCK_TYPE_SET.has(raw.patch.type)) {
        errors.push(`${path}.patch.type invalide (${String(raw.patch.type)}).`);
      } else {
        patch.type = raw.patch.type as BlockType;
      }
    }
    if (raw.patch.content !== undefined) {
      if (typeof raw.patch.content !== 'string') {
        errors.push(`${path}.patch.content doit être une chaîne.`);
      } else {
        patch.content = sanitizeTextForBlock(patch.type ?? 'paragraph', raw.patch.content);
      }
    }
    if (raw.patch.props !== undefined) {
      const props = validateProps(raw.patch.props, `${path}.patch.props`, errors);
      if (props) patch.props = props;
    }
    if (patch.type === undefined && patch.content === undefined && patch.props === undefined) {
      errors.push(`${path}.patch doit modifier au moins type, content ou props.`);
    }
    if (errors.length > 0) return { ok: false, errors };
    return { ok: true, value: { tool: 'update_block', blockId, patch } };
  }
  if (tool === 'delete_block') {
    const blockId = typeof raw.blockId === 'string' ? raw.blockId.trim() : '';
    if (!blockId) {
      return { ok: false, errors: [`${path}.blockId est requis pour delete_block.`] };
    }
    return { ok: true, value: { tool: 'delete_block', blockId } };
  }
  return {
    ok: false,
    errors: [
      `${path}.tool invalide (${String(tool)}). Valeurs autorisées : insert_block, update_block, delete_block.`,
    ],
  };
}

export function validateAiBlockResponse(raw: unknown): ValidationResult<AIBlockResponse> {
  if (!isRecord(raw)) {
    return { ok: false, errors: ['La réponse JSON racine doit être un objet { summary, actions }.'] };
  }
  const errors: string[] = [];
  const summary =
    typeof raw.summary === 'string' && raw.summary.trim()
      ? raw.summary.trim()
      : 'Modifications proposées par l’IA locale';

  if (!Array.isArray(raw.actions) || raw.actions.length === 0) {
    return {
      ok: false,
      errors: ['Le champ "actions" doit être un tableau non vide d’appels d’outils.'],
    };
  }

  const actions: BlockToolCall[] = [];
  raw.actions.forEach((item, idx) => {
    // Supporte le cas où le modèle regroupe plusieurs blocs dans { tool: 'insert_block', blocks: [...] } ou block: [...]
    if (isRecord(item) && normalizeToolName(item.tool) === 'insert_block') {
      const parsedBlockField = tryParseJsonString(item.block);
      const list = Array.isArray(item.blocks)
        ? item.blocks
        : Array.isArray(parsedBlockField)
        ? parsedBlockField
        : null;
      if (list) {
        const basePos = parseInsertPosition(item.position);
        list.forEach((subBlock, subIdx) => {
          const res = validateToolCall(
            {
              tool: 'insert_block',
              block: subBlock,
              position: basePos,
            },
            `actions[${idx}].blocks[${subIdx}]`
          );
          if (res.ok) actions.push(res.value);
          else errors.push(...res.errors);
        });
        return;
      }
    }

    const res = validateToolCall(item, `actions[${idx}]`);
    if (res.ok) actions.push(res.value);
    else errors.push(...res.errors);
  });

  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, value: { summary, actions } };
}

/**
 * Convertit un BlockNode validé en un ou plusieurs Block natifs de l'éditeur.
 * Pour un bloc toggle, les enfants texte sont intégrés dans toggleBody.
 */
export function blockNodeToBlocks(node: BlockNode): Block[] {
  const base: Block = {
    id: createId('blk'),
    type: node.type,
    content: node.content,
  };

  if (node.type === 'todo') {
    base.checked = Boolean(node.props?.checked);
  }
  if (node.type === 'toggle') {
    base.isOpen = node.props?.isOpen ?? true;
    const childText = (node.children ?? [])
      .map((c) => stripHtml(c.content))
      .filter(Boolean)
      .join('\n');
    base.toggleBody = [node.props?.toggleBody ?? '', childText].filter(Boolean).join('\n');
  }
  if (node.type === 'callout') {
    base.calloutIcon = node.props?.calloutIcon ?? '💡';
    base.calloutTone = node.props?.calloutTone ?? 'neutral';
  }
  if (node.type === 'code') {
    base.language = node.props?.language ?? 'plaintext';
  }
  if (node.type === 'divider') {
    base.content = '';
  }
  if (node.type === 'table') {
    base.tableData = node.props?.tableData ?? {
      headers: ['Colonne 1', 'Colonne 2'],
      rows: [['', '']],
    };
  }
  if (node.type === 'database') {
    base.databaseData = node.props?.databaseData ?? {
      title: node.content || 'Nouvelle base',
      viewMode: 'table',
      rows: [],
    };
  }
  if (node.type === 'drawing') {
    base.drawingData = node.props?.drawingData ?? {
      ...createDefaultDrawingData(),
      ...(node.content ? { title: node.content } : {}),
    };
  }
  if (node.type === 'math') {
    base.latex = node.props?.latex ?? (node.content || 'E = mc^2');
  }
  if (node.type === 'mermaid') {
    base.mermaidCode =
      node.props?.mermaidCode ?? (node.content || 'flowchart TD\n  A[Début] --> B[Fin]');
  }
  if (node.type === 'synced') {
    base.syncedGroupId = node.props?.syncedGroupId ?? createId('sync');
  }

  const out: Block[] = [base];
  if (node.type !== 'toggle' && node.children && node.children.length > 0) {
    for (const child of node.children) {
      out.push(...blockNodeToBlocks(child));
    }
  }
  return out;
}

export function blockToBlockNode(block: Block): BlockNode {
  const props: BlockNodeProps = {};
  if (block.checked !== undefined) props.checked = block.checked;
  if (block.isOpen !== undefined) props.isOpen = block.isOpen;
  if (block.toggleBody !== undefined) props.toggleBody = block.toggleBody;
  if (block.calloutIcon !== undefined) props.calloutIcon = block.calloutIcon;
  if (block.calloutTone !== undefined) props.calloutTone = block.calloutTone;
  if (block.language !== undefined) props.language = block.language;
  if (block.tableData) props.tableData = block.tableData;
  if (block.databaseData) props.databaseData = block.databaseData;
  if (block.drawingData) props.drawingData = block.drawingData;
  if (block.latex !== undefined) props.latex = block.latex;
  if (block.mermaidCode !== undefined) props.mermaidCode = block.mermaidCode;
  if (block.syncedGroupId !== undefined) props.syncedGroupId = block.syncedGroupId;

  return {
    type: block.type,
    content: block.type === 'code' ? block.content : stripHtml(block.content),
    ...(Object.keys(props).length > 0 ? { props } : {}),
  };
}

/**
 * Construit un résumé compact de la page avec les IDs de blocs pour update_block / delete_block.
 */
export function pageToBlockContext(page: Page, maxChars = 7500): string {
  const header = `Titre de la page : ${page.title || 'Sans titre'}\nBlocs actuels (id | type | contenu) :`;
  const lines = page.blocks.map((b, idx) => {
    let preview = '';
    if (b.type === 'divider') {
      preview = '---';
    } else if (b.type === 'table' && b.tableData) {
      preview = `[Tableau ${b.tableData.headers.length} col × ${b.tableData.rows.length} lignes : ${b.tableData.headers.join(', ')}]`;
    } else if (b.type === 'database' && b.databaseData) {
      preview = `[Base "${b.databaseData.title}" (${b.databaseData.rows.length} entrées)]`;
    } else if (b.type === 'drawing' && b.drawingData) {
      preview = `[Zone de dessin "${b.drawingData.title || 'Dessin'}" (${b.drawingData.strokes.length} traits)]`;
    } else if (b.type === 'math') {
      preview = `[Équation LaTeX : ${(b.latex || b.content || '').slice(0, 120)}]`;
    } else if (b.type === 'mermaid') {
      preview = `[Diagramme Mermaid : ${(b.mermaidCode || b.content || '').slice(0, 120)}]`;
    } else if (b.type === 'image' || b.type === 'file') {
      preview = `[${b.type === 'image' ? 'Image' : 'Pièce jointe'} : ${b.attachment?.name || b.content || 'fichier'}]`;
    } else if (b.type === 'todo') {
      preview = `[${b.checked ? 'x' : ' '}] ${stripHtml(b.content)}`;
    } else if (b.type === 'code') {
      preview = `[${b.language ?? 'code'}] ${b.content.slice(0, 140)}`;
    } else {
      preview = stripHtml(b.content).slice(0, 220);
    }
    return `${idx}. ${b.id} | ${b.type} | ${preview || '(vide)'}`;
  });
  return `${header}\n${lines.join('\n')}`.slice(0, maxChars);
}

export const BLOCK_TYPE_LABELS: Record<BlockType, string> = {
  paragraph: 'Paragraphe',
  h1: 'Titre 1',
  h2: 'Titre 2',
  h3: 'Titre 3',
  bullet: 'Puce',
  numbered: 'Liste numérotée',
  todo: 'Tâche',
  toggle: 'Dépliable',
  quote: 'Citation',
  callout: 'Encadré',
  code: 'Code',
  divider: 'Séparateur',
  table: 'Tableau',
  database: 'Base de données',
  drawing: 'Zone de dessin',
  math: 'Équation LaTeX',
  mermaid: 'Diagramme Mermaid',
  image: 'Image locale',
  file: 'Pièce jointe',
  synced: 'Bloc synchronisé',
};
