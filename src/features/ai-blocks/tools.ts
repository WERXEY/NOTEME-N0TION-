import type { Block } from '../../types';
import { createId, stripHtml } from '../../utils/workspaceLogic';
import { createDefaultDrawingData } from '../drawing-block/drawingTypes';
import {
  BLOCK_TYPE_LABELS,
  blockNodeToBlocks,
  type BlockInsertPosition,
  type BlockToolCall,
} from './schema';

export interface ToolExecutionEntry {
  index: number;
  tool: BlockToolCall['tool'];
  status: 'applied' | 'skipped';
  label: string;
  detail: string;
  reason?: string;
  call: BlockToolCall;
}

export interface ToolExecutionReport {
  nextBlocks: Block[];
  entries: ToolExecutionEntry[];
  insertedCount: number;
  updatedCount: number;
  deletedCount: number;
  skippedCount: number;
}

function describePosition(position: BlockInsertPosition | undefined): string {
  if (!position || position === 'end') return 'en fin de page';
  if (position === 'start') return 'en début de page';
  if ('after' in position) return `après ${position.after}`;
  if ('before' in position) return `avant ${position.before}`;
  if ('index' in position) return `à la position ${position.index + 1}`;
  return 'en fin de page';
}

function previewSnippet(block: { type: Block['type']; content: string }): string {
  if (block.type === 'divider') return 'Ligne de séparation';
  const plain = stripHtml(block.content).trim();
  if (!plain) return `Bloc ${BLOCK_TYPE_LABELS[block.type].toLowerCase()}`;
  return plain.length > 88 ? `${plain.slice(0, 88)}…` : plain;
}

function resolveInsertIndex(blocks: Block[], position: BlockInsertPosition | undefined): number {
  if (!position || position === 'end') return blocks.length;
  if (position === 'start') return 0;
  if ('index' in position) {
    return Math.max(0, Math.min(blocks.length, position.index));
  }
  if ('after' in position) {
    const idx = blocks.findIndex((b) => b.id === position.after);
    return idx === -1 ? blocks.length : idx + 1;
  }
  if ('before' in position) {
    const idx = blocks.findIndex((b) => b.id === position.before);
    return idx === -1 ? 0 : idx;
  }
  return blocks.length;
}

/**
 * Exécute de manière pure et immuable une liste d'appels d'outils sur les blocs d'une page.
 * Garantit qu'il reste toujours au moins un bloc paragraphe vide si tout est supprimé.
 */
export function applyToolCalls(
  currentBlocks: Block[],
  calls: BlockToolCall[]
): ToolExecutionReport {
  const nextBlocks: Block[] = currentBlocks.map((b) => ({ ...b }));
  const entries: ToolExecutionEntry[] = [];
  let insertedCount = 0;
  let updatedCount = 0;
  let deletedCount = 0;
  let skippedCount = 0;

  calls.forEach((call, index) => {
    if (call.tool === 'insert_block') {
      const created = blockNodeToBlocks(call.block);
      const insertAt = resolveInsertIndex(nextBlocks, call.position);
      nextBlocks.splice(insertAt, 0, ...created);
      insertedCount += created.length;

      entries.push({
        index,
        tool: 'insert_block',
        status: 'applied',
        label: `Insérer · ${BLOCK_TYPE_LABELS[call.block.type]}`,
        detail: `${previewSnippet(call.block)} (${describePosition(call.position)})`,
        call,
      });
      return;
    }

    if (call.tool === 'update_block') {
      const idx = nextBlocks.findIndex((b) => b.id === call.blockId);
      if (idx === -1) {
        skippedCount++;
        entries.push({
          index,
          tool: 'update_block',
          status: 'skipped',
          label: 'Modifier · bloc introuvable',
          detail: call.blockId,
          reason: `Aucun bloc avec l'identifiant « ${call.blockId} ».`,
          call,
        });
        return;
      }

      const prev = nextBlocks[idx];
      const nextType = call.patch.type ?? prev.type;
      const updated: Block = {
        ...prev,
        type: nextType,
        ...(call.patch.content !== undefined ? { content: call.patch.content } : {}),
        ...(call.patch.props?.checked !== undefined ? { checked: call.patch.props.checked } : {}),
        ...(call.patch.props?.isOpen !== undefined ? { isOpen: call.patch.props.isOpen } : {}),
        ...(call.patch.props?.toggleBody !== undefined
          ? { toggleBody: call.patch.props.toggleBody }
          : {}),
        ...(call.patch.props?.calloutIcon !== undefined
          ? { calloutIcon: call.patch.props.calloutIcon }
          : {}),
        ...(call.patch.props?.calloutTone !== undefined
          ? { calloutTone: call.patch.props.calloutTone }
          : {}),
        ...(call.patch.props?.language !== undefined ? { language: call.patch.props.language } : {}),
        ...(call.patch.props?.tableData !== undefined
          ? { tableData: call.patch.props.tableData }
          : {}),
        ...(call.patch.props?.databaseData !== undefined
          ? { databaseData: call.patch.props.databaseData }
          : {}),
        ...(call.patch.props?.drawingData !== undefined
          ? { drawingData: call.patch.props.drawingData }
          : {}),
        ...(call.patch.props?.latex !== undefined ? { latex: call.patch.props.latex } : {}),
        ...(call.patch.props?.mermaidCode !== undefined
          ? { mermaidCode: call.patch.props.mermaidCode }
          : {}),
        ...(call.patch.props?.syncedGroupId !== undefined
          ? { syncedGroupId: call.patch.props.syncedGroupId }
          : {}),
      };
      if (updated.type === 'todo' && updated.checked === undefined) updated.checked = false;
      if (updated.type === 'toggle' && updated.isOpen === undefined) updated.isOpen = true;
      if (updated.type === 'callout') {
        updated.calloutIcon ??= '💡';
        updated.calloutTone ??= 'neutral';
      }
      if (updated.type === 'code' && !updated.language) updated.language = 'plaintext';
      if (updated.type === 'divider') updated.content = '';
      if (updated.type === 'table' && !updated.tableData) {
        updated.tableData = { headers: ['Colonne 1', 'Colonne 2'], rows: [['', '']] };
      }
      if (updated.type === 'database' && !updated.databaseData) {
        updated.databaseData = {
          title: stripHtml(updated.content) || 'Nouvelle base',
          viewMode: 'table',
          rows: [],
        };
      }
      if (updated.type === 'drawing' && !updated.drawingData) {
        updated.drawingData = createDefaultDrawingData();
      }
      if (updated.type === 'math' && !updated.latex) {
        updated.latex = updated.content || 'E = mc^2';
      }
      if (updated.type === 'mermaid' && !updated.mermaidCode) {
        updated.mermaidCode = updated.content || 'flowchart TD\n  A[Début] --> B[Fin]';
      }
      if (updated.type === 'synced' && !updated.syncedGroupId) {
        updated.syncedGroupId = createId('sync');
      }
      nextBlocks[idx] = updated;
      updatedCount++;

      entries.push({
        index,
        tool: 'update_block',
        status: 'applied',
        label: `Modifier · ${BLOCK_TYPE_LABELS[nextType]}`,
        detail: previewSnippet(updated),
        call,
      });
      return;
    }

    if (call.tool === 'delete_block') {
      const idx = nextBlocks.findIndex((b) => b.id === call.blockId);
      if (idx === -1) {
        skippedCount++;
        entries.push({
          index,
          tool: 'delete_block',
          status: 'skipped',
          label: 'Supprimer · bloc introuvable',
          detail: call.blockId,
          reason: `Aucun bloc avec l'identifiant « ${call.blockId} ».`,
          call,
        });
        return;
      }

      const [removed] = nextBlocks.splice(idx, 1);
      deletedCount++;
      entries.push({
        index,
        tool: 'delete_block',
        status: 'applied',
        label: `Supprimer · ${BLOCK_TYPE_LABELS[removed.type]}`,
        detail: previewSnippet(removed),
        call,
      });
    }
  });

  if (nextBlocks.length === 0) {
    nextBlocks.push({ id: createId('blk'), type: 'paragraph', content: '' });
  }

  return {
    nextBlocks,
    entries,
    insertedCount,
    updatedCount,
    deletedCount,
    skippedCount,
  };
}
