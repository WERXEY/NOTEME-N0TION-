export type BlockType =
  | 'paragraph'
  | 'h1'
  | 'h2'
  | 'h3'
  | 'bullet'
  | 'numbered'
  | 'todo'
  | 'toggle'
  | 'quote'
  | 'callout'
  | 'code'
  | 'divider'
  | 'table'
  | 'database'
  | 'drawing'
  | 'math'
  | 'mermaid'
  | 'image'
  | 'file'
  | 'synced';

import type { DrawingData } from './features/drawing-block/drawingTypes';
export type { DrawingData };

export interface AttachmentMeta {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  storage: 'vault' | 'idb' | 'dataurl';
  caption?: string;
  /** Chemin relatif sûr dans attachments/ (uniquement si storage === 'vault') */
  vaultFileName?: string;
  /** Miniature / URL inline de secours pour les petits fichiers */
  dataUrl?: string;
  width?: number;
}

export interface DatabaseRowLink {
  pageId: string;
  blockId: string;
  rowId: string;
}

export type PageFont = 'sans' | 'serif' | 'mono';

export type DatabaseStatus = 'À faire' | 'En cours' | 'En revue' | 'Terminé';
export type DatabasePriority = 'Haute' | 'Moyenne' | 'Basse';
export type DatabaseViewMode = 'table' | 'kanban' | 'gallery' | 'calendar';

export interface DatabaseRow {
  id: string;
  title: string;
  status: DatabaseStatus;
  priority: DatabasePriority;
  category: string;
  assignee: string;
  dueDate: string;
  notes: string;
  linkedRows?: DatabaseRowLink[];
}

export interface DatabaseData {
  title: string;
  viewMode: DatabaseViewMode;
  rows: DatabaseRow[];
}

export interface TableData {
  headers: string[];
  rows: string[][];
}

export interface Block {
  id: string;
  type: BlockType;
  content: string;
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
  attachment?: AttachmentMeta;
  syncedGroupId?: string;
}

export interface Page {
  id: string;
  parentId: string | null;
  order?: number;
  tags?: string[];
  isDailyNote?: boolean;
  dailyDate?: string;
  foldedHeadingIds?: string[];
  title: string;
  icon: string;
  cover: string | null;
  font: PageFont;
  fullWidth: boolean;
  smallText: boolean;
  locked: boolean;
  isFavorite: boolean;
  isDeleted: boolean;
  deletedAt?: number;
  createdAt: number;
  updatedAt: number;
  blocks: Block[];
}

export type AIProvider = 'ollama' | 'lmstudio' | 'openai-compatible';

export type AIConnectionStatus = 'unknown' | 'checking' | 'connected' | 'error';

export type AITaskId =
  | 'writing'
  | 'structured'
  | 'summary'
  | 'meeting'
  | 'study'
  | 'embeddings';

export interface AISettings {
  provider: AIProvider;
  baseUrl: string;
  model: string;
  apiKey: string;
  temperature: number;
  maxTokens: number;
  stream: boolean;
  systemPrompt: string;
  taskModels?: Partial<Record<AITaskId, string>>;
}

export interface AIConnectionInfo {
  status: AIConnectionStatus;
  latencyMs?: number;
  models: string[];
  error?: string;
  checkedAt?: number;
}

export type AIActionId =
  | 'improve'
  | 'fix_spelling'
  | 'summarize'
  | 'longer'
  | 'shorter'
  | 'tone_professional'
  | 'tone_casual'
  | 'tone_direct'
  | 'translate_en'
  | 'translate_es'
  | 'translate_de'
  | 'explain'
  | 'extract_todos'
  | 'continue_writing'
  | 'brainstorm'
  | 'outline'
  | 'structure_page'
  | 'custom';

export interface AIMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: number;
  model?: string;
  error?: string;
  isError?: boolean;
  contextPageTitles?: string[];
}

export interface ActiveViewState {
  mode: 'home' | 'page';
  pageId: string;
}

export interface TemplateDef {
  id: string;
  title: string;
  description: string;
  icon: string;
  cover: string | null;
  category: string;
  buildBlocks: () => Block[];
}

export interface SlashCommandItem {
  id: string;
  group: 'ai' | 'basic' | 'advanced';
  label: string;
  description: string;
  keywords: string[];
  blockType?: BlockType;
  aiAction?: AIActionId;
  shortcut?: string;
}
