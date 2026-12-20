import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DragEvent, KeyboardEvent } from 'react';
import {
  AlertCircle,
  Bold,
  Check,
  ChevronRight,
  Code as CodeIcon,
  Copy,
  Cpu,
  GripVertical,
  Hash,
  Image as ImageIcon,
  Italic,
  Link as LinkIcon,
  Link2,
  Plus,
  RotateCcw,
  Smile,
  Square,
  Strikethrough,
  Trash2,
  Underline,
  Wand2,
  X,
} from 'lucide-react';
import type {
  AIActionId,
  AISettings,
  Block,
  BlockType,
  DatabaseRow,
  Page,
  SlashCommandItem,
} from '../types';
import { COVER_OPTIONS, PAGE_ICONS, isImageCover } from '../data/covers';
import {
  countWordsInPage,
  createId,
  detectMarkdownShortcut,
  escapeHtml,
  extractTagsFromPage,
  filterSlashCommands,
  normalizeTag,
  pageToPlainText,
  parseSimpleMarkdownToBlocks,
  sanitizeInlineHtml,
  stripHtml,
} from '../utils/workspaceLogic';
import { AI_ACTIONS, describeLocalError, streamLocalChat } from '../utils/localAi';
import {
  AiBlocksPreview,
  runStructuredAiBlocks,
  type AIBlockResponse,
} from '../features/ai-blocks';
import {
  DrawingBlock,
  createDefaultDrawingData,
  type DrawingData,
} from '../features/drawing-block';
import { BacklinksPanel } from '../features/knowledge-graph';
import { applyTaskModel, resolveTaskModel } from '../features/model-routing';
import { AttachmentBlock } from '../features/attachments';
import { MathBlock, MermaidBlock } from '../features/rich-blocks';
import {
  computeHiddenBlockIds,
  indexAllDatabaseRows,
} from '../features/workspace-power';
import { DatabaseBlock } from './DatabaseBlock';
import { SLASH_COMMANDS, SlashMenu } from './SlashMenu';

const BLOCK_PLACEHOLDERS: Record<BlockType, string> = {
  paragraph: "Saisissez du texte ou « / » pour les commandes et GPT OSS…",
  h1: 'Titre 1',
  h2: 'Titre 2',
  h3: 'Titre 3',
  bullet: 'Élément de liste',
  numbered: 'Élément numéroté',
  todo: 'Tâche à faire',
  toggle: 'Titre dépliable',
  quote: 'Citation',
  callout: 'Note importante…',
  code: 'Code ou commande…',
  divider: '',
  table: '',
  database: '',
  drawing: '',
  math: '',
  mermaid: '',
  image: '',
  file: '',
  synced: 'Contenu synchronisé entre toutes les pages liées…',
};

const CODE_LANGUAGES = ['bash', 'typescript', 'javascript', 'python', 'json', 'sql', 'markdown', 'plaintext'];

interface RichTextFieldProps {
  id: string;
  value: string;
  placeholder: string;
  className: string;
  disabled: boolean;
  onInput: (html: string, plainText: string) => void;
  onKeyDown: (e: KeyboardEvent<HTMLDivElement>) => void;
  onFocus: () => void;
  registerRef: (id: string, el: HTMLElement | null) => void;
}

function RichTextField({
  id,
  value,
  placeholder,
  className,
  disabled,
  onInput,
  onKeyDown,
  onFocus,
  registerRef,
}: RichTextFieldProps) {
  const elRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    registerRef(id, elRef.current);
    return () => registerRef(id, null);
  }, [id, registerRef]);

  // Synchronise uniquement lorsque la valeur externe change réellement (sans écraser le curseur pendant la saisie)
  useEffect(() => {
    const el = elRef.current;
    if (!el) return;
    if (document.activeElement === el) return;
    const safe = sanitizeInlineHtml(value);
    if (el.innerHTML !== safe) {
      el.innerHTML = safe;
    }
  }, [value]);

  return (
    <div
      ref={elRef}
      contentEditable={!disabled}
      suppressContentEditableWarning
      role="textbox"
      aria-multiline="true"
      data-placeholder={placeholder}
      onFocus={onFocus}
      onKeyDown={onKeyDown}
      onPaste={(e) => {
        if (disabled) return;
        const htmlData = e.clipboardData.getData('text/html');
        if (htmlData) {
          e.preventDefault();
          const cleaned = sanitizeInlineHtml(htmlData);
          document.execCommand('insertHTML', false, cleaned);
        }
      }}
      onInput={(e) => {
        const target = e.currentTarget;
        onInput(target.innerHTML, target.textContent ?? '');
      }}
      className={`notion-editable outline-none break-words whitespace-pre-wrap ${className}`}
    />
  );
}

interface InlineAiState {
  status: 'loading' | 'done' | 'error';
  actionLabel: string;
  actionId: AIActionId;
  targetBlockId: string;
  targetText: string;
  resultText: string;
  error?: string;
}

interface StructuredAiPreviewState {
  status: 'loading' | 'done' | 'error';
  title: string;
  instruction: string;
  targetBlockId?: string;
  targetText?: string;
  attempt: number;
  maxAttempts: number;
  phase: 'generating' | 'retrying' | 'fallback_no_schema';
  rawText: string;
  response: AIBlockResponse | null;
  usedSchemaConstraint?: boolean;
  error?: string;
}

interface BlockEditorProps {
  page: Page;
  allPages: Page[];
  aiSettings: AISettings;
  onUpdatePage: (pageId: string, patch: Partial<Page>) => void;
  onSelectPage: (pageId: string) => void;
  onCreatePageWithTitle: (title: string) => void;
  onOpenAiSettings: () => void;
  onOpenVoiceModal?: () => void;
  onOpenDocumentImport?: () => void;
  onOpenMeetingMinutes?: () => void;
  onOpenFlashcards?: () => void;
  onOpenWebClipper?: () => void;
  onOpenGraph?: () => void;
  onOpenSemanticSearch?: () => void;
  onRecognizeHandwriting?: (blockId: string, data: DrawingData) => void;
  onBeforeAiApply?: () => void;
  onSyncedBlockChange?: (syncedGroupId: string, content: string) => void;
  isDark?: boolean;
  onAskAiWithPrompt: (prompt: string) => void;
  onNotify: (msg: string) => void;
}

export function BlockEditor({
  page,
  allPages,
  aiSettings,
  onUpdatePage,
  onSelectPage,
  onCreatePageWithTitle,
  onOpenAiSettings,
  onOpenVoiceModal,
  onOpenDocumentImport,
  onOpenMeetingMinutes,
  onOpenFlashcards,
  onOpenWebClipper,
  onOpenGraph,
  onOpenSemanticSearch,
  onRecognizeHandwriting,
  onBeforeAiApply,
  onSyncedBlockChange,
  isDark = false,
  onAskAiWithPrompt,
  onNotify,
}: BlockEditorProps) {
  const fieldRefs = useRef<Record<string, HTMLElement | null>>({});
  const allDatabaseRows = useMemo(() => indexAllDatabaseRows(allPages), [allPages]);
  const hiddenBlockIds = useMemo(
    () => computeHiddenBlockIds(page.blocks, page.foldedHeadingIds ?? []),
    [page.blocks, page.foldedHeadingIds]
  );
  const toggleHeadingFold = useCallback(
    (headingId: string) => {
      const current = new Set(page.foldedHeadingIds ?? []);
      if (current.has(headingId)) current.delete(headingId);
      else current.add(headingId);
      onUpdatePage(page.id, { foldedHeadingIds: Array.from(current) });
    },
    [onUpdatePage, page.foldedHeadingIds, page.id]
  );
  const titleRef = useRef<HTMLTextAreaElement>(null);
  const [focusedBlockId, setFocusedBlockId] = useState<string | null>(null);
  const [coverPickerOpen, setCoverPickerOpen] = useState(false);
  const [iconPickerOpen, setIconPickerOpen] = useState(false);
  const [blockMenuId, setBlockMenuId] = useState<string | null>(null);
  const [dragBlockId, setDragBlockId] = useState<string | null>(null);
  const [dropTargetId, setDropTargetId] = useState<string | null>(null);
  const [copiedCodeId, setCopiedCodeId] = useState<string | null>(null);

  // Menu Slash
  const [slashState, setSlashState] = useState<{
    open: boolean;
    blockId: string;
    query: string;
    activeIndex: number;
    position: { top: number; left: number };
  } | null>(null);

  // Menu autocomplétion [[Page]]
  const [wikiState, setWikiState] = useState<{
    open: boolean;
    blockId: string;
    query: string;
    activeIndex: number;
    position: { top: number; left: number };
  } | null>(null);

  // Saisie d'étiquettes explicites
  const [tagDraft, setTagDraft] = useState('');

  // Barre de formatage flottante + IA sur sélection
  const [selectionBar, setSelectionBar] = useState<{
    top: number;
    left: number;
    text: string;
    blockId: string;
    showAiMenu: boolean;
    showLinkInput?: boolean;
  } | null>(null);
  const [linkDraftUrl, setLinkDraftUrl] = useState('');
  const savedRangeRef = useRef<Range | null>(null);

  // Aperçu IA en ligne & aperçu structuré (outils de blocs)
  const [inlineAi, setInlineAi] = useState<InlineAiState | null>(null);
  const [structuredAi, setStructuredAi] = useState<StructuredAiPreviewState | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const registerRef = useCallback((id: string, el: HTMLElement | null) => {
    fieldRefs.current[id] = el;
  }, []);

  // Ajuster la hauteur du titre automatiquement
  useEffect(() => {
    const el = titleRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [page.title, page.id, page.fullWidth, page.font]);

  // Réinitialiser les popovers lors d'un changement de page
  useEffect(() => {
    setSlashState(null);
    setWikiState(null);
    setTagDraft('');
    setSelectionBar(null);
    setBlockMenuId(null);
    setCoverPickerOpen(false);
    setIconPickerOpen(false);
  }, [page.id]);

  // Détecter la sélection de texte dans l'éditeur
  useEffect(() => {
    const handleSelection = () => {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed || !sel.toString().trim()) {
        setSelectionBar((prev) =>
          prev?.showAiMenu || prev?.showLinkInput ? prev : null
        );
        return;
      }
      const text = sel.toString().trim();
      if (text.length < 2) return;
      const range = sel.getRangeAt(0);
      const container = range.commonAncestorContainer;
      const el = container instanceof Element ? container : container.parentElement;
      if (!el || !el.closest('[data-editor-canvas="true"]')) return;

      const blockEl = el.closest('[data-block-id]');
      const blockId = blockEl?.getAttribute('data-block-id') ?? focusedBlockId ?? '';
      const rect = range.getBoundingClientRect();
      setSelectionBar({
        top: Math.max(12, rect.top - 48),
        left: Math.min(Math.max(16, rect.left + rect.width / 2 - 150), window.innerWidth - 320),
        text,
        blockId,
        showAiMenu: false,
      });
    };

    document.addEventListener('mouseup', handleSelection);
    return () => document.removeEventListener('mouseup', handleSelection);
  }, [focusedBlockId]);

  const focusBlock = useCallback((blockId: string, toEnd = true) => {
    requestAnimationFrame(() => {
      const el = fieldRefs.current[blockId];
      if (!el) return;
      el.focus();
      if (toEnd && el.contentEditable === 'true') {
        const range = document.createRange();
        const sel = window.getSelection();
        range.selectNodeContents(el);
        range.collapse(false);
        sel?.removeAllRanges();
        sel?.addRange(range);
      } else if (el instanceof HTMLTextAreaElement && toEnd) {
        el.selectionStart = el.value.length;
        el.selectionEnd = el.value.length;
      }
    });
  }, []);

  const updateBlocks = useCallback(
    (nextBlocks: Block[]) => {
      onUpdatePage(page.id, { blocks: nextBlocks });
    },
    [onUpdatePage, page.id]
  );

  const updateBlock = useCallback(
    (blockId: string, patch: Partial<Block>) => {
      const next = page.blocks.map((b) => (b.id === blockId ? { ...b, ...patch } : b));
      updateBlocks(next);
    },
    [page.blocks, updateBlocks]
  );

  const buildNewBlock = (type: BlockType, content = ''): Block => {
    const base: Block = {
      id: createId('blk'),
      type,
      content,
    };
    if (type === 'todo') base.checked = false;
    if (type === 'toggle') {
      base.isOpen = true;
      base.toggleBody = '';
    }
    if (type === 'callout') {
      base.calloutIcon = '💡';
      base.calloutTone = 'neutral';
    }
    if (type === 'code') base.language = 'bash';
    if (type === 'table') {
      base.tableData = {
        headers: ['Colonne 1', 'Colonne 2', 'Colonne 3'],
        rows: [
          ['', '', ''],
          ['', '', ''],
        ],
      };
    }
    if (type === 'database') {
      base.databaseData = {
        title: 'Nouvelle base',
        viewMode: 'table',
        rows: [
          {
            id: createId('row'),
            title: 'Première entrée',
            status: 'À faire',
            priority: 'Moyenne',
            category: 'Général',
            assignee: '',
            dueDate: '',
            notes: '',
          },
        ],
      };
    }
    if (type === 'drawing') {
      base.drawingData = createDefaultDrawingData();
    }
    if (type === 'math') {
      base.latex = content || 'E = mc^2';
    }
    if (type === 'mermaid') {
      base.mermaidCode =
        content || 'flowchart TD\n  A[Idée] --> B[Action]\n  B --> C[Résultat]';
    }
    if (type === 'synced') {
      base.syncedGroupId = createId('sync');
    }
    return base;
  };

  const insertBlockAfter = useCallback(
    (afterId: string | null, type: BlockType = 'paragraph', content = '') => {
      const newBlock = buildNewBlock(type, content);
      const next = [...page.blocks];
      if (afterId === null) {
        next.unshift(newBlock);
      } else {
        const idx = next.findIndex((b) => b.id === afterId);
        if (idx === -1) next.push(newBlock);
        else next.splice(idx + 1, 0, newBlock);
      }
      updateBlocks(next);
      if (
        type !== 'divider' &&
        type !== 'table' &&
        type !== 'database' &&
        type !== 'drawing' &&
        type !== 'math' &&
        type !== 'mermaid' &&
        type !== 'image' &&
        type !== 'file'
      ) {
        focusBlock(newBlock.id, false);
      }
      return newBlock.id;
    },
    [page.blocks, updateBlocks, focusBlock]
  );

  const deleteBlock = useCallback(
    (blockId: string) => {
      const idx = page.blocks.findIndex((b) => b.id === blockId);
      if (idx === -1) return;
      const next = page.blocks.filter((b) => b.id !== blockId);
      if (next.length === 0) {
        const empty = buildNewBlock('paragraph');
        updateBlocks([empty]);
        focusBlock(empty.id, false);
        return;
      }
      updateBlocks(next);
      const prev = next[Math.max(0, idx - 1)];
      if (prev) focusBlock(prev.id, true);
    },
    [page.blocks, updateBlocks, focusBlock]
  );

  const duplicateBlock = (blockId: string) => {
    const idx = page.blocks.findIndex((b) => b.id === blockId);
    if (idx === -1) return;
    const orig = page.blocks[idx];
    const clone: Block = {
      ...JSON.parse(JSON.stringify(orig)),
      id: createId('blk'),
    };
    const next = [...page.blocks];
    next.splice(idx + 1, 0, clone);
    updateBlocks(next);
    setBlockMenuId(null);
  };

  const moveBlock = (blockId: string, direction: -1 | 1) => {
    const idx = page.blocks.findIndex((b) => b.id === blockId);
    const target = idx + direction;
    if (idx === -1 || target < 0 || target >= page.blocks.length) return;
    const next = [...page.blocks];
    const [moved] = next.splice(idx, 1);
    next.splice(target, 0, moved);
    updateBlocks(next);
    setBlockMenuId(null);
  };

  const handleDragStart = (e: DragEvent<HTMLDivElement>, blockId: string) => {
    setDragBlockId(blockId);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', blockId);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>, targetBlockId: string) => {
    e.preventDefault();
    const sourceId = dragBlockId || e.dataTransfer.getData('text/plain');
    setDragBlockId(null);
    setDropTargetId(null);
    if (!sourceId || sourceId === targetBlockId) return;
    const fromIdx = page.blocks.findIndex((b) => b.id === sourceId);
    const toIdx = page.blocks.findIndex((b) => b.id === targetBlockId);
    if (fromIdx === -1 || toIdx === -1) return;
    const next = [...page.blocks];
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved);
    updateBlocks(next);
  };

  // Lancement d'une action IA locale en ligne (GPT OSS 20B)
  const runInlineAiAction = useCallback(
    async (actionId: AIActionId, targetBlockId: string, targetText: string) => {
      const def = AI_ACTIONS.find((a) => a.id === actionId);
      if (!def) return;

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setSelectionBar(null);
      setSlashState(null);
      setBlockMenuId(null);

      // Mode structuré par outils JSON (Phase 1) pour /structure
      if (actionId === 'structure_page') {
        const instruction = targetText
          ? `Structure et enrichis le passage suivant avec des blocs adaptés : « ${targetText} ».`
          : 'Organise et structure la page entière avec des titres, listes, tâches, citations, encadrés ou tableaux pertinents sans perdre d’informations.';

        setInlineAi(null);
        setStructuredAi({
          status: 'loading',
          title: def.label,
          instruction,
          targetBlockId,
          targetText,
          attempt: 1,
          maxAttempts: 3,
          phase: 'generating',
          rawText: '',
          response: null,
        });

        const routedSettings = applyTaskModel(aiSettings, 'structured');
        try {
          const result = await runStructuredAiBlocks({
            settings: routedSettings,
            page,
            instruction,
            targetBlockId: targetBlockId || undefined,
            targetText: targetText || undefined,
            signal: controller.signal,
            onProgress: (p) => {
              setStructuredAi((prev) =>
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
          setStructuredAi((prev) =>
            prev
              ? {
                  ...prev,
                  status: 'done',
                  attempt: result.attempts,
                  rawText: result.rawText,
                  response: result.response,
                  usedSchemaConstraint: result.usedSchemaConstraint,
                }
              : null
          );
        } catch (err) {
          if (err instanceof DOMException && err.name === 'AbortError') {
            setStructuredAi(null);
            return;
          }
          setStructuredAi((prev) =>
            prev
              ? {
                  ...prev,
                  status: 'error',
                  error: describeLocalError(err, routedSettings),
                }
              : null
          );
        }
        return;
      }

      setStructuredAi(null);
      setInlineAi({
        status: 'loading',
        actionLabel: def.label,
        actionId,
        targetBlockId,
        targetText,
        resultText: '',
      });

      const context = pageToPlainText(page).slice(0, 6000);
      const userPrompt = def.buildPrompt(targetText, context);

      const taskKey = actionId === 'summarize' ? 'summary' : 'writing';
      const routedSettings = applyTaskModel(aiSettings, taskKey);
      try {
        const finalText = await streamLocalChat({
          settings: routedSettings,
          messages: [
            { role: 'system', content: routedSettings.systemPrompt },
            { role: 'user', content: userPrompt },
          ],
          signal: controller.signal,
          onToken: (_delta, full) => {
            setInlineAi((prev) =>
              prev ? { ...prev, status: 'loading', resultText: full } : null
            );
          },
        });

        setInlineAi((prev) =>
          prev ? { ...prev, status: 'done', resultText: finalText.trim() } : null
        );
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          setInlineAi((prev) =>
            prev ? { ...prev, status: 'done' } : null
          );
          return;
        }
        setInlineAi((prev) =>
          prev
            ? {
                ...prev,
                status: 'error',
                error: describeLocalError(err, routedSettings),
              }
            : null
        );
      }
    },
    [aiSettings, page]
  );

  const applyInlineAi = (mode: 'replace' | 'insert_below') => {
    if (!inlineAi || !inlineAi.resultText.trim()) return;
    const newBlocks = parseSimpleMarkdownToBlocks(inlineAi.resultText);
    const idx = page.blocks.findIndex((b) => b.id === inlineAi.targetBlockId);

    if (mode === 'replace' && idx !== -1) {
      const next = [...page.blocks];
      next.splice(idx, 1, ...newBlocks);
      updateBlocks(next);
    } else {
      const insertAt = idx !== -1 ? idx + 1 : page.blocks.length;
      const next = [...page.blocks];
      next.splice(insertAt, 0, ...newBlocks);
      updateBlocks(next);
    }

    setInlineAi(null);
    onNotify(mode === 'replace' ? 'Bloc remplacé par GPT OSS.' : 'Contenu inséré dans la page.');
  };

  const handleSelectSlash = useCallback(
    (item: SlashCommandItem) => {
      if (!slashState) return;
      const targetId = slashState.blockId;
      const targetBlock = page.blocks.find((b) => b.id === targetId);
      setSlashState(null);

      // Retirer la commande /... du texte du bloc
      const el = fieldRefs.current[targetId];
      const currentText = targetBlock ? stripHtml(targetBlock.content) : '';
      const cleaned = currentText.replace(/\/[^\s]*$/, '').trimEnd();

      if (item.id === 'action_voice') {
        updateBlock(targetId, { content: cleaned });
        if (el) el.textContent = cleaned;
        onOpenVoiceModal?.();
        return;
      }

      if (item.id === 'action_import_doc') {
        updateBlock(targetId, { content: cleaned });
        if (el) el.textContent = cleaned;
        onOpenDocumentImport?.();
        return;
      }

      if (item.id === 'action_meeting') {
        updateBlock(targetId, { content: cleaned });
        if (el) el.textContent = cleaned;
        onOpenMeetingMinutes?.();
        return;
      }

      if (item.id === 'action_flashcards') {
        updateBlock(targetId, { content: cleaned });
        if (el) el.textContent = cleaned;
        onOpenFlashcards?.();
        return;
      }

      if (item.id === 'action_webclip') {
        updateBlock(targetId, { content: cleaned });
        if (el) el.textContent = cleaned;
        onOpenWebClipper?.();
        return;
      }

      if (item.id === 'action_graph') {
        updateBlock(targetId, { content: cleaned });
        if (el) el.textContent = cleaned;
        onOpenGraph?.();
        return;
      }

      if (item.id === 'action_semantic') {
        updateBlock(targetId, { content: cleaned });
        if (el) el.textContent = cleaned;
        onOpenSemanticSearch?.();
        return;
      }

      if (item.aiAction) {
        updateBlock(targetId, { content: cleaned });
        if (el) el.textContent = cleaned;
        void runInlineAiAction(item.aiAction, targetId, cleaned);
        return;
      }

      if (item.blockType) {
        const nextType = item.blockType;
        if (
          nextType === 'table' ||
          nextType === 'database' ||
          nextType === 'divider' ||
          nextType === 'drawing' ||
          nextType === 'math' ||
          nextType === 'mermaid' ||
          nextType === 'image' ||
          nextType === 'file'
        ) {
          const updated = buildNewBlock(nextType);
          updated.id = targetId;
          const next = page.blocks.map((b) => (b.id === targetId ? updated : b));
          // Ajouter un paragraphe vide dessous pour pouvoir continuer à écrire
          next.splice(
            next.findIndex((b) => b.id === targetId) + 1,
            0,
            buildNewBlock('paragraph')
          );
          updateBlocks(next);
          return;
        }
        const patch: Partial<Block> = {
          type: nextType,
          content: cleaned,
        };
        if (nextType === 'todo') patch.checked = false;
        if (nextType === 'toggle') {
          patch.isOpen = true;
          patch.toggleBody = '';
        }
        if (nextType === 'callout') {
          patch.calloutIcon = '💡';
          patch.calloutTone = 'neutral';
        }
        if (nextType === 'code') patch.language = 'bash';
        updateBlock(targetId, patch);
        if (el) el.textContent = cleaned;
        focusBlock(targetId, true);
      }
    },
    [
      slashState,
      page.blocks,
      updateBlock,
      updateBlocks,
      runInlineAiAction,
      focusBlock,
      onOpenVoiceModal,
      onOpenDocumentImport,
      onOpenMeetingMinutes,
      onOpenFlashcards,
      onOpenWebClipper,
      onOpenGraph,
      onOpenSemanticSearch,
    ]
  );

  const slashFiltered = useMemo(
    () => (slashState ? filterSlashCommands(SLASH_COMMANDS, slashState.query) : []),
    [slashState]
  );

  const wikiMatches = useMemo(() => {
    if (!wikiState?.open) return [];
    const q = wikiState.query.trim().toLowerCase();
    return allPages
      .filter((p) => !p.isDeleted && p.id !== page.id)
      .filter((p) => !q || (p.title || 'Sans titre').toLowerCase().includes(q))
      .slice(0, 7);
  }, [wikiState, allPages, page.id]);

  const wikiShowCreate = Boolean(
    wikiState?.open &&
      wikiState.query.trim().length > 0 &&
      !allPages.some(
        (p) => !p.isDeleted && (p.title || '').trim().toLowerCase() === wikiState.query.trim().toLowerCase()
      )
  );

  const handleInsertWikiLink = useCallback(
    (targetTitle: string, createIfMissing = false) => {
      if (!wikiState) return;
      const el = fieldRefs.current[wikiState.blockId];
      const cleanTitle = targetTitle.trim();
      if (!cleanTitle) {
        setWikiState(null);
        return;
      }
      if (el) {
        const currentText = el.textContent ?? '';
        const replaced = currentText.replace(/\[\[[^\]\n]*$/, `[[${cleanTitle}]] `);
        const safeHtml = escapeHtml(replaced);
        el.innerHTML = safeHtml;
        updateBlock(wikiState.blockId, { content: safeHtml });
        // Placer le curseur à la fin
        const range = document.createRange();
        const sel = window.getSelection();
        range.selectNodeContents(el);
        range.collapse(false);
        sel?.removeAllRanges();
        sel?.addRange(range);
      }
      setWikiState(null);
      if (createIfMissing) {
        onCreatePageWithTitle(cleanTitle);
      }
    },
    [wikiState, updateBlock, onCreatePageWithTitle]
  );

  const handleBlockKeyDown = (e: KeyboardEvent<HTMLDivElement>, block: Block, idx: number) => {
    if (wikiState?.open && wikiState.blockId === block.id) {
      const totalItems = wikiMatches.length + (wikiShowCreate ? 1 : 0);
      if (e.key === 'ArrowDown' && totalItems > 0) {
        e.preventDefault();
        setWikiState((prev) =>
          prev ? { ...prev, activeIndex: Math.min(totalItems - 1, prev.activeIndex + 1) } : null
        );
        return;
      }
      if (e.key === 'ArrowUp' && totalItems > 0) {
        e.preventDefault();
        setWikiState((prev) =>
          prev ? { ...prev, activeIndex: Math.max(0, prev.activeIndex - 1) } : null
        );
        return;
      }
      if (e.key === 'Enter' && totalItems > 0) {
        e.preventDefault();
        const idxSelected = Math.min(wikiState.activeIndex, totalItems - 1);
        if (idxSelected < wikiMatches.length) {
          handleInsertWikiLink(wikiMatches[idxSelected].title || 'Sans titre', false);
        } else if (wikiShowCreate) {
          handleInsertWikiLink(wikiState.query.trim(), true);
        }
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setWikiState(null);
        return;
      }
    }

    if (slashState?.open && slashState.blockId === block.id) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSlashState((prev) =>
          prev
            ? {
                ...prev,
                activeIndex: Math.min(slashFiltered.length - 1, prev.activeIndex + 1),
              }
            : null
        );
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSlashState((prev) =>
          prev ? { ...prev, activeIndex: Math.max(0, prev.activeIndex - 1) } : null
        );
        return;
      }
      if (e.key === 'Enter' && slashFiltered[slashState.activeIndex]) {
        e.preventDefault();
        handleSelectSlash(slashFiltered[slashState.activeIndex]);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setSlashState(null);
        return;
      }
    }

    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      const isListLike =
        block.type === 'bullet' || block.type === 'numbered' || block.type === 'todo';
      const plain = (e.currentTarget.textContent ?? '').trim();
      if (isListLike && !plain) {
        updateBlock(block.id, { type: 'paragraph', content: '' });
        return;
      }
      insertBlockAfter(block.id, isListLike ? block.type : 'paragraph', '');
      return;
    }

    if (e.key === 'Backspace') {
      const plain = e.currentTarget.textContent ?? '';
      if (!plain) {
        if (block.type !== 'paragraph') {
          e.preventDefault();
          updateBlock(block.id, { type: 'paragraph' });
          return;
        }
        if (page.blocks.length > 1) {
          e.preventDefault();
          deleteBlock(block.id);
        }
      }
      return;
    }

    if (e.key === 'ArrowUp' && idx > 0) {
      const sel = window.getSelection();
      if (sel && sel.anchorOffset === 0) {
        e.preventDefault();
        focusBlock(page.blocks[idx - 1].id, true);
      }
    } else if (e.key === 'ArrowDown' && idx < page.blocks.length - 1) {
      const len = (e.currentTarget.textContent ?? '').length;
      const sel = window.getSelection();
      if (sel && sel.anchorOffset >= len) {
        e.preventDefault();
        focusBlock(page.blocks[idx + 1].id, false);
      }
    }
  };

  const handleBlockInput = (block: Block, html: string, plainText: string) => {
    // Raccourcis Markdown automatiques en début de bloc
    const shortcut = detectMarkdownShortcut(plainText);
    if (shortcut) {
      if (shortcut.type === 'divider') {
        const nextPara = buildNewBlock('paragraph');
        updateBlocks(
          page.blocks.flatMap((b) =>
            b.id === block.id
              ? [
                  { id: block.id, type: 'divider' as BlockType, content: '' },
                  nextPara,
                ]
              : [b]
          )
        );
        focusBlock(nextPara.id, false);
        return;
      }
      const patch: Partial<Block> = {
        type: shortcut.type,
        content: shortcut.content,
      };
      if (shortcut.type === 'todo') patch.checked = Boolean(shortcut.checked);
      if (shortcut.type === 'code') patch.language = 'bash';
      updateBlock(block.id, patch);
      const el = fieldRefs.current[block.id];
      if (el) el.innerHTML = '';
      setSlashState(null);
      return;
    }

    updateBlock(block.id, { content: html });

    // Détecter l'autocomplétion [[Page]]
    const wikiMatch = plainText.match(/\[\[([^\]\n]{0,60})$/);
    if (wikiMatch) {
      const el = fieldRefs.current[block.id];
      const rect = el?.getBoundingClientRect();
      setSlashState(null);
      setWikiState({
        open: true,
        blockId: block.id,
        query: wikiMatch[1] ?? '',
        activeIndex: 0,
        position: {
          top: (rect?.bottom ?? 200) + 6,
          left: rect?.left ?? 200,
        },
      });
      return;
    } else if (wikiState?.open && wikiState.blockId === block.id) {
      setWikiState(null);
    }

    // Détecter la commande /
    const slashMatch = plainText.match(/(?:^|\s)\/([^\s]*)$/);
    if (slashMatch) {
      const el = fieldRefs.current[block.id];
      const rect = el?.getBoundingClientRect();
      setSlashState({
        open: true,
        blockId: block.id,
        query: slashMatch[1] ?? '',
        activeIndex: 0,
        position: {
          top: (rect?.bottom ?? 200) + 6,
          left: rect?.left ?? 200,
        },
      });
    } else if (slashState?.open && slashState.blockId === block.id) {
      setSlashState(null);
    }
  };

  const applyFormat = (command: string, value?: string) => {
    document.execCommand(command, false, value);
  };

  // Numéro séquentiel pour les listes numérotées
  const getNumberIndex = (idx: number): number => {
    let count = 1;
    for (let i = idx - 1; i >= 0; i--) {
      if (page.blocks[i].type === 'numbered') count++;
      else break;
    }
    return count;
  };

  const fontClass =
    page.font === 'serif'
      ? 'font-notion-serif'
      : page.font === 'mono'
        ? 'font-notion-mono'
        : 'font-notion-sans';

  const containerWidth = page.fullWidth ? 'max-w-[1160px]' : 'max-w-[760px]';
  const bodySize = page.smallText ? 'text-[14px]' : 'text-[15.5px]';
  const wordCount = useMemo(() => countWordsInPage(page), [page]);

  return (
    <div
      data-editor-canvas="true"
      className={`flex-1 overflow-y-auto notion-scroll bg-white dark:bg-[#191919] ${fontClass}`}
    >
      {/* Couverture */}
      {page.cover && (
        <div className="group relative h-[180px] sm:h-[220px] w-full overflow-hidden bg-[#EAEAE6] dark:bg-[#242424]">
          {isImageCover(page.cover) ? (
            <img
              src={page.cover}
              alt={`Couverture de ${page.title}`}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="w-full h-full" style={{ background: page.cover }} />
          )}

          {!page.locked && (
            <div className="absolute right-4 bottom-3 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setCoverPickerOpen((prev) => !prev)}
                className="px-2.5 py-1 text-xs font-medium rounded-md bg-white/90 dark:bg-[#202020]/90 text-[#37352F] dark:text-white shadow-sm hover:bg-white dark:hover:bg-[#2A2A2A]"
              >
                Changer la couverture
              </button>
              <button
                type="button"
                onClick={() => {
                  onUpdatePage(page.id, { cover: null });
                  setCoverPickerOpen(false);
                }}
                className="px-2.5 py-1 text-xs font-medium rounded-md bg-white/90 dark:bg-[#202020]/90 text-[#37352F] dark:text-white shadow-sm hover:bg-white dark:hover:bg-[#2A2A2A]"
              >
                Retirer
              </button>
            </div>
          )}
        </div>
      )}

      {/* Corps du document */}
      <div className={`mx-auto ${containerWidth} px-6 sm:px-14 pb-36 ${page.cover ? 'pt-6' : 'pt-14'}`}>
        {/* Barre d'actions discrète au-dessus du titre */}
        {!page.locked && (
          <div className="flex flex-wrap items-center gap-2 mb-3 text-xs text-[#37352F]/50 dark:text-white/45">
            <button
              type="button"
              onClick={() => setIconPickerOpen((prev) => !prev)}
              className="inline-flex items-center gap-1 px-2 py-1 rounded hover:bg-[#37352F]/[0.06] dark:hover:bg-white/[0.06] transition-colors"
            >
              <Smile className="w-3.5 h-3.5" />
              Changer l’icône
            </button>
            <button
              type="button"
              onClick={() => setCoverPickerOpen((prev) => !prev)}
              className="inline-flex items-center gap-1 px-2 py-1 rounded hover:bg-[#37352F]/[0.06] dark:hover:bg-white/[0.06] transition-colors"
            >
              <ImageIcon className="w-3.5 h-3.5" />
              {page.cover ? 'Couverture' : 'Ajouter une couverture'}
            </button>
            <span className="ml-auto tabular-nums">
              {wordCount} mot{wordCount > 1 ? 's' : ''}
            </span>
          </div>
        )}

        {/* Sélecteur de couverture */}
        {coverPickerOpen && !page.locked && (
          <div className="mb-5 p-4 rounded-lg border border-[#37352F]/12 dark:border-white/12 bg-[#FAFAF9] dark:bg-[#222222]">
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs font-medium text-[#37352F] dark:text-white/90">
                Choisir une couverture
              </span>
              <button
                type="button"
                onClick={() => setCoverPickerOpen(false)}
                aria-label="Fermer le sélecteur de couverture"
                className="p-1 rounded hover:bg-[#37352F]/8 dark:hover:bg-white/10"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {COVER_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    onUpdatePage(page.id, { cover: opt.value });
                    setCoverPickerOpen(false);
                  }}
                  className="group relative h-16 rounded-md overflow-hidden border border-[#37352F]/10 dark:border-white/10 hover:ring-2 hover:ring-[#2383E2] text-left"
                >
                  {opt.type === 'image' ? (
                    <img
                      src={opt.value}
                      alt={opt.label}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full" style={{ background: opt.value }} />
                  )}
                  <span className="absolute inset-x-0 bottom-0 px-1.5 py-0.5 text-[10px] text-white bg-gradient-to-t from-black/70 to-transparent truncate">
                    {opt.label}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Icône + sélecteur */}
        <div className="relative mb-2">
          <button
            type="button"
            disabled={page.locked}
            onClick={() => setIconPickerOpen((prev) => !prev)}
            aria-label="Choisir l'icône de la page"
            className="text-5xl leading-none p-1 -ml-1 rounded-lg hover:bg-[#37352F]/[0.05] dark:hover:bg-white/[0.06] transition-colors"
          >
            {page.icon}
          </button>

          {iconPickerOpen && !page.locked && (
            <div className="absolute left-0 top-16 z-30 w-[264px] p-2.5 rounded-lg bg-white dark:bg-[#252525] border border-[#37352F]/12 dark:border-white/12 shadow-[0_12px_32px_rgba(15,15,15,0.16)] grid grid-cols-8 gap-1">
              {PAGE_ICONS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => {
                    onUpdatePage(page.id, { icon: emoji });
                    setIconPickerOpen(false);
                  }}
                  className="w-7 h-7 flex items-center justify-center rounded text-lg hover:bg-[#37352F]/[0.08] dark:hover:bg-white/[0.1]"
                >
                  {emoji}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Titre de page */}
        <textarea
          ref={titleRef}
          rows={1}
          disabled={page.locked}
          value={page.title}
          onChange={(e) => onUpdatePage(page.id, { title: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              if (page.blocks[0]) focusBlock(page.blocks[0].id, false);
              else insertBlockAfter(null, 'paragraph', '');
            }
          }}
          placeholder="Sans titre"
          aria-label="Titre de la page"
          className="w-full resize-none overflow-hidden bg-transparent text-[clamp(2rem,3.4vw,2.5rem)] font-bold leading-[1.18] tracking-[-0.02em] text-[#37352F] dark:text-white placeholder:text-[#37352F]/25 dark:placeholder:text-white/25 focus:outline-none mb-2"
        />

        {/* Étiquettes de la page (explicites + #tags en ligne) */}
        <div className="flex flex-wrap items-center gap-1.5 mb-5">
          {extractTagsFromPage(page).map((tag) => {
            const isExplicit = Boolean(page.tags?.some((t) => normalizeTag(t) === tag));
            return (
              <span
                key={tag}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] bg-[#37352F]/[0.05] dark:bg-white/[0.07] text-[#37352F]/75 dark:text-white/75"
              >
                <Hash className="w-2.5 h-2.5 opacity-60" />
                {tag}
                {isExplicit && !page.locked && (
                  <button
                    type="button"
                    aria-label={`Retirer l’étiquette ${tag}`}
                    onClick={() =>
                      onUpdatePage(page.id, {
                        tags: (page.tags ?? []).filter((t) => normalizeTag(t) !== tag),
                      })
                    }
                    className="ml-0.5 opacity-60 hover:opacity-100"
                  >
                    <X className="w-2.5 h-2.5" />
                  </button>
                )}
              </span>
            );
          })}
          {!page.locked && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const norm = normalizeTag(tagDraft);
                if (!norm || norm.length < 2) return;
                const current = page.tags ?? [];
                if (!current.some((t) => normalizeTag(t) === norm)) {
                  onUpdatePage(page.id, { tags: [...current, norm] });
                }
                setTagDraft('');
              }}
              className="inline-flex items-center"
            >
              <input
                type="text"
                value={tagDraft}
                onChange={(e) => setTagDraft(e.target.value)}
                placeholder="+ étiquette"
                aria-label="Ajouter une étiquette"
                className="w-24 focus:w-32 transition-all bg-transparent px-1.5 py-0.5 text-[11px] text-[#37352F]/75 dark:text-white/75 placeholder:text-[#37352F]/35 dark:placeholder:text-white/30 rounded hover:bg-[#37352F]/[0.04] focus:bg-[#37352F]/[0.05] dark:focus:bg-white/[0.06] focus:outline-none"
              />
            </form>
          )}
        </div>

        {page.locked && (
          <div className="mb-4 text-xs text-[#37352F]/55 dark:text-white/50">
            Cette page est verrouillée en lecture seule. Déverrouillez-la depuis le menu d’options.
          </div>
        )}

        {/* Aperçu des outils de blocs structurés (Phase 1) */}
        {structuredAi && (
          <AiBlocksPreview
            title={structuredAi.title}
            modelName={resolveTaskModel(aiSettings, 'structured')}
            status={structuredAi.status}
            attempt={structuredAi.attempt}
            maxAttempts={structuredAi.maxAttempts}
            phase={structuredAi.phase}
            rawText={structuredAi.rawText}
            response={structuredAi.response}
            currentBlocks={page.blocks}
            error={structuredAi.error}
            usedSchemaConstraint={structuredAi.usedSchemaConstraint}
            onAccept={(nextBlocks, summary) => {
              onBeforeAiApply?.();
              updateBlocks(nextBlocks);
              setStructuredAi(null);
              onNotify(`Modifications appliquées : ${summary}`);
            }}
            onRegenerate={() =>
              void runInlineAiAction(
                'structure_page',
                structuredAi.targetBlockId ?? '',
                structuredAi.targetText ?? ''
              )
            }
            onCancel={() => {
              abortRef.current?.abort();
              setStructuredAi(null);
            }}
            onStop={() => abortRef.current?.abort()}
            onOpenSettings={onOpenAiSettings}
          />
        )}

        {/* Aperçu IA GPT OSS 20B en ligne */}
        {inlineAi && (
          <div
            role="status"
            aria-live="polite"
            className="mb-6 rounded-lg border border-[#2383E2]/25 dark:border-[#3D98F0]/30 bg-[#F6F8FB] dark:bg-[#1D222A] p-4"
          >
            <div className="flex items-center justify-between gap-2 mb-2">
              <div className="flex items-center gap-2 text-xs font-medium text-[#2383E2] dark:text-[#58A6F5]">
                <Cpu className="w-3.5 h-3.5" />
                <span>
                  GPT OSS 20B · {inlineAi.actionLabel}
                  {inlineAi.status === 'loading' ? ' · Génération en cours…' : ''}
                </span>
              </div>
              <div className="flex items-center gap-1">
                {inlineAi.status === 'loading' && (
                  <button
                    type="button"
                    onClick={() => abortRef.current?.abort()}
                    className="inline-flex items-center gap-1 px-2 py-1 text-xs rounded text-[#37352F]/70 dark:text-white/70 hover:bg-[#37352F]/8 dark:hover:bg-white/10"
                  >
                    <Square className="w-3 h-3" />
                    Arrêter
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    abortRef.current?.abort();
                    setInlineAi(null);
                  }}
                  aria-label="Fermer l'aperçu IA"
                  className="p-1 rounded text-[#37352F]/55 dark:text-white/55 hover:bg-[#37352F]/8 dark:hover:bg-white/10"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {inlineAi.status === 'error' ? (
              <div className="space-y-3">
                <div className="flex items-start gap-2 text-xs text-rose-700 dark:text-rose-400 leading-relaxed">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{inlineAi.error}</span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={onOpenAiSettings}
                    className="px-3 py-1.5 text-xs font-medium rounded-md bg-[#2383E2] text-white hover:bg-[#1A6FC4]"
                  >
                    Configurer GPT OSS 20B
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void runInlineAiAction(
                        inlineAi.actionId,
                        inlineAi.targetBlockId,
                        inlineAi.targetText
                      )
                    }
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs rounded-md border border-[#37352F]/15 dark:border-white/15 hover:bg-[#37352F]/5 dark:hover:bg-white/5"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Réessayer
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div className="text-sm leading-relaxed whitespace-pre-wrap text-[#37352F] dark:text-white/90 max-h-64 overflow-y-auto notion-scroll">
                  {inlineAi.resultText || 'Connexion au modèle local…'}
                </div>
                {inlineAi.status === 'done' && inlineAi.resultText && (
                  <div className="mt-3 pt-2.5 border-t border-[#37352F]/10 dark:border-white/10 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => applyInlineAi('replace')}
                      className="px-3 py-1.5 text-xs font-medium rounded-md bg-[#2383E2] text-white hover:bg-[#1A6FC4]"
                    >
                      Accepter (remplacer)
                    </button>
                    <button
                      type="button"
                      onClick={() => applyInlineAi('insert_below')}
                      className="px-3 py-1.5 text-xs font-medium rounded-md bg-white dark:bg-[#2A2A2A] border border-[#37352F]/12 dark:border-white/12 hover:bg-[#F7F7F5] dark:hover:bg-[#333333]"
                    >
                      Insérer dessous
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void runInlineAiAction(
                          inlineAi.actionId,
                          inlineAi.targetBlockId,
                          inlineAi.targetText
                        )
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-md text-[#37352F]/70 dark:text-white/70 hover:bg-[#37352F]/6 dark:hover:bg-white/8"
                    >
                      <RotateCcw className="w-3 h-3" />
                      Régénérer
                    </button>
                    <button
                      type="button"
                      onClick={() => setInlineAi(null)}
                      className="px-2.5 py-1.5 text-xs rounded-md text-[#37352F]/55 dark:text-white/55 hover:bg-[#37352F]/6 dark:hover:bg-white/8"
                    >
                      Refuser
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* Liste des blocs */}
        <div className="space-y-1">
          {page.blocks.map((block, idx) => {
            if (hiddenBlockIds.has(block.id)) return null;
            const isHeading = block.type === 'h1' || block.type === 'h2' || block.type === 'h3';
            const isFolded = (page.foldedHeadingIds ?? []).includes(block.id);
            const isDropTarget = dropTargetId === block.id && dragBlockId !== block.id;
            const numberedIdx = block.type === 'numbered' ? getNumberIndex(idx) : 0;

            return (
              <div
                key={block.id}
                id={`block-${block.id}`}
                data-block-id={block.id}
                draggable={!page.locked && block.type !== 'drawing'}
                onDragStart={(e) => handleDragStart(e, block.id)}
                onDragOver={(e) => {
                  e.preventDefault();
                  if (dragBlockId && dragBlockId !== block.id) setDropTargetId(block.id);
                }}
                onDragLeave={() => setDropTargetId((prev) => (prev === block.id ? null : prev))}
                onDrop={(e) => handleDrop(e, block.id)}
                onDragEnd={() => {
                  setDragBlockId(null);
                  setDropTargetId(null);
                }}
                className={`group relative flex items-start gap-1 rounded transition-opacity ${
                  dragBlockId === block.id ? 'opacity-40' : 'opacity-100'
                } ${isDropTarget ? 'border-t-2 border-[#2383E2]' : ''}`}
              >
                {/* Poignées + et glisser-déposer */}
                {!page.locked && (
                  <div className="hidden sm:flex items-center -ml-12 w-11 pt-1 shrink-0 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                    <button
                      type="button"
                      onClick={() => insertBlockAfter(block.id, 'paragraph', '')}
                      aria-label="Insérer un bloc dessous"
                      className="p-0.5 rounded text-[#37352F]/40 dark:text-white/35 hover:bg-[#37352F]/[0.07] dark:hover:bg-white/[0.08]"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      draggable={!page.locked && block.type === 'drawing'}
                      onDragStart={(e) => {
                        if (block.type === 'drawing') {
                          handleDragStart(e as unknown as DragEvent<HTMLDivElement>, block.id);
                        }
                      }}
                      onClick={() =>
                        setBlockMenuId((prev) => (prev === block.id ? null : block.id))
                      }
                      aria-label="Options du bloc"
                      className="p-0.5 rounded cursor-grab active:cursor-grabbing text-[#37352F]/40 dark:text-white/35 hover:bg-[#37352F]/[0.07] dark:hover:bg-white/[0.08]"
                    >
                      <GripVertical className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                {/* Menu contextuel du bloc */}
                {blockMenuId === block.id && !page.locked && (
                  <div className="absolute left-0 top-7 z-40 w-52 rounded-lg bg-white dark:bg-[#252525] border border-[#37352F]/12 dark:border-white/12 shadow-[0_12px_32px_rgba(15,15,15,0.16)] p-1.5 text-[13px]">
                    <button
                      type="button"
                      onClick={() =>
                        void runInlineAiAction('improve', block.id, stripHtml(block.content))
                      }
                      className="w-full flex items-center gap-2 px-2 py-1.5 rounded text-[#2383E2] dark:text-[#58A6F5] hover:bg-[#2383E2]/[0.08]"
                    >
                      <Wand2 className="w-3.5 h-3.5" />
                      Améliorer (GPT OSS)
                    </button>
                    <button
                      type="button"
                      onClick={() => moveBlock(block.id, -1)}
                      disabled={idx === 0}
                      className="w-full text-left px-2 py-1.5 rounded hover:bg-[#37352F]/[0.05] dark:hover:bg-white/[0.06] disabled:opacity-40"
                    >
                      Monter d’un cran
                    </button>
                    <button
                      type="button"
                      onClick={() => moveBlock(block.id, 1)}
                      disabled={idx === page.blocks.length - 1}
                      className="w-full text-left px-2 py-1.5 rounded hover:bg-[#37352F]/[0.05] dark:hover:bg-white/[0.06] disabled:opacity-40"
                    >
                      Descendre d’un cran
                    </button>
                    <button
                      type="button"
                      onClick={() => duplicateBlock(block.id)}
                      className="w-full text-left px-2 py-1.5 rounded hover:bg-[#37352F]/[0.05] dark:hover:bg-white/[0.06]"
                    >
                      Dupliquer
                    </button>
                    <div className="h-px bg-[#37352F]/8 dark:bg-white/8 my-1" />
                    <button
                      type="button"
                      onClick={() => {
                        setBlockMenuId(null);
                        deleteBlock(block.id);
                      }}
                      className="w-full flex items-center gap-2 px-2 py-1.5 rounded text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Supprimer
                    </button>
                  </div>
                )}

                {/* Contenu du bloc selon le type */}
                <div className="flex-1 min-w-0">
                  {block.type === 'h1' && (
                    <div className="flex items-center gap-1 pt-5 pb-1">
                      <button
                        type="button"
                        onClick={() => toggleHeadingFold(block.id)}
                        aria-label={isFolded ? 'Déplier la section' : 'Replier la section'}
                        className="p-0.5 rounded text-[#37352F]/40 hover:bg-[#37352F]/[0.07] dark:text-white/40 dark:hover:bg-white/[0.08] shrink-0"
                      >
                        <ChevronRight
                          className={`w-4 h-4 transition-transform ${isFolded ? '' : 'rotate-90'}`}
                        />
                      </button>
                      <RichTextField
                        id={block.id}
                        value={block.content}
                        placeholder={BLOCK_PLACEHOLDERS.h1}
                        disabled={page.locked}
                        onFocus={() => setFocusedBlockId(block.id)}
                        onInput={(html, plain) => handleBlockInput(block, html, plain)}
                        onKeyDown={(e) => handleBlockKeyDown(e, block, idx)}
                        registerRef={registerRef}
                        className="flex-1 text-[1.75rem] font-bold leading-tight tracking-[-0.015em] text-[#37352F] dark:text-white"
                      />
                    </div>
                  )}

                  {block.type === 'h2' && (
                    <div className="flex items-center gap-1 pt-4 pb-1">
                      <button
                        type="button"
                        onClick={() => toggleHeadingFold(block.id)}
                        aria-label={isFolded ? 'Déplier la section' : 'Replier la section'}
                        className="p-0.5 rounded text-[#37352F]/40 hover:bg-[#37352F]/[0.07] dark:text-white/40 dark:hover:bg-white/[0.08] shrink-0"
                      >
                        <ChevronRight
                          className={`w-3.5 h-3.5 transition-transform ${isFolded ? '' : 'rotate-90'}`}
                        />
                      </button>
                      <RichTextField
                        id={block.id}
                        value={block.content}
                        placeholder={BLOCK_PLACEHOLDERS.h2}
                        disabled={page.locked}
                        onFocus={() => setFocusedBlockId(block.id)}
                        onInput={(html, plain) => handleBlockInput(block, html, plain)}
                        onKeyDown={(e) => handleBlockKeyDown(e, block, idx)}
                        registerRef={registerRef}
                        className="flex-1 text-[1.35rem] font-semibold leading-snug tracking-[-0.01em] text-[#37352F] dark:text-white"
                      />
                    </div>
                  )}

                  {block.type === 'h3' && (
                    <div className="flex items-center gap-1 pt-3 pb-0.5">
                      <button
                        type="button"
                        onClick={() => toggleHeadingFold(block.id)}
                        aria-label={isFolded ? 'Déplier la section' : 'Replier la section'}
                        className="p-0.5 rounded text-[#37352F]/40 hover:bg-[#37352F]/[0.07] dark:text-white/40 dark:hover:bg-white/[0.08] shrink-0"
                      >
                        <ChevronRight
                          className={`w-3.5 h-3.5 transition-transform ${isFolded ? '' : 'rotate-90'}`}
                        />
                      </button>
                      <RichTextField
                        id={block.id}
                        value={block.content}
                        placeholder={BLOCK_PLACEHOLDERS.h3}
                        disabled={page.locked}
                        onFocus={() => setFocusedBlockId(block.id)}
                        onInput={(html, plain) => handleBlockInput(block, html, plain)}
                        onKeyDown={(e) => handleBlockKeyDown(e, block, idx)}
                        registerRef={registerRef}
                        className="flex-1 text-[1.1rem] font-semibold leading-snug text-[#37352F] dark:text-white"
                      />
                    </div>
                  )}
                  {isHeading && isFolded && (
                    <span className="ml-6 text-[11px] text-[#37352F]/45 dark:text-white/40 italic">
                      Section repliée
                    </span>
                  )}

                  {block.type === 'paragraph' && (
                    <RichTextField
                      id={block.id}
                      value={block.content}
                      placeholder={
                        focusedBlockId === block.id || page.blocks.length === 1
                          ? BLOCK_PLACEHOLDERS.paragraph
                          : ''
                      }
                      disabled={page.locked}
                      onFocus={() => setFocusedBlockId(block.id)}
                      onInput={(html, plain) => handleBlockInput(block, html, plain)}
                      onKeyDown={(e) => handleBlockKeyDown(e, block, idx)}
                      registerRef={registerRef}
                      className={`py-1 leading-[1.65] ${bodySize} text-[#37352F] dark:text-[#D4D4D4]`}
                    />
                  )}

                  {block.type === 'bullet' && (
                    <div className="flex items-start gap-2.5 py-0.5 pl-1">
                      <span
                        aria-hidden="true"
                        className="mt-[0.62em] w-1.5 h-1.5 rounded-full bg-[#37352F]/80 dark:bg-white/75 shrink-0"
                      />
                      <RichTextField
                        id={block.id}
                        value={block.content}
                        placeholder={BLOCK_PLACEHOLDERS.bullet}
                        disabled={page.locked}
                        onFocus={() => setFocusedBlockId(block.id)}
                        onInput={(html, plain) => handleBlockInput(block, html, plain)}
                        onKeyDown={(e) => handleBlockKeyDown(e, block, idx)}
                        registerRef={registerRef}
                        className={`flex-1 leading-[1.6] ${bodySize} text-[#37352F] dark:text-[#D4D4D4]`}
                      />
                    </div>
                  )}

                  {block.type === 'numbered' && (
                    <div className="flex items-start gap-2.5 py-0.5 pl-1">
                      <span className="mt-0.5 text-[14px] tabular-nums font-medium text-[#37352F]/70 dark:text-white/65 min-w-[1.25rem] text-right shrink-0">
                        {numberedIdx}.
                      </span>
                      <RichTextField
                        id={block.id}
                        value={block.content}
                        placeholder={BLOCK_PLACEHOLDERS.numbered}
                        disabled={page.locked}
                        onFocus={() => setFocusedBlockId(block.id)}
                        onInput={(html, plain) => handleBlockInput(block, html, plain)}
                        onKeyDown={(e) => handleBlockKeyDown(e, block, idx)}
                        registerRef={registerRef}
                        className={`flex-1 leading-[1.6] ${bodySize} text-[#37352F] dark:text-[#D4D4D4]`}
                      />
                    </div>
                  )}

                  {block.type === 'todo' && (
                    <div className="flex items-start gap-2.5 py-1 pl-0.5">
                      <input
                        type="checkbox"
                        checked={Boolean(block.checked)}
                        disabled={page.locked}
                        aria-label={stripHtml(block.content) || 'Tâche'}
                        onChange={(e) => updateBlock(block.id, { checked: e.target.checked })}
                        className="mt-1.5 w-4 h-4 rounded accent-[#2383E2] cursor-pointer shrink-0"
                      />
                      <RichTextField
                        id={block.id}
                        value={block.content}
                        placeholder={BLOCK_PLACEHOLDERS.todo}
                        disabled={page.locked}
                        onFocus={() => setFocusedBlockId(block.id)}
                        onInput={(html, plain) => handleBlockInput(block, html, plain)}
                        onKeyDown={(e) => handleBlockKeyDown(e, block, idx)}
                        registerRef={registerRef}
                        className={`flex-1 leading-[1.6] ${bodySize} transition-opacity ${
                          block.checked
                            ? 'line-through text-[#37352F]/45 dark:text-white/40'
                            : 'text-[#37352F] dark:text-[#D4D4D4]'
                        }`}
                      />
                    </div>
                  )}

                  {block.type === 'toggle' && (
                    <div className="py-1">
                      <div className="flex items-start gap-1.5">
                        <button
                          type="button"
                          onClick={() => updateBlock(block.id, { isOpen: !block.isOpen })}
                          aria-expanded={Boolean(block.isOpen)}
                          aria-label="Afficher ou masquer le contenu"
                          className="mt-1 p-0.5 rounded hover:bg-[#37352F]/8 dark:hover:bg-white/10 text-[#37352F]/70 dark:text-white/70 shrink-0"
                        >
                          <ChevronRight
                            className={`w-4 h-4 transition-transform ${
                              block.isOpen ? 'rotate-90' : ''
                            }`}
                          />
                        </button>
                        <RichTextField
                          id={block.id}
                          value={block.content}
                          placeholder={BLOCK_PLACEHOLDERS.toggle}
                          disabled={page.locked}
                          onFocus={() => setFocusedBlockId(block.id)}
                          onInput={(html, plain) => handleBlockInput(block, html, plain)}
                          onKeyDown={(e) => handleBlockKeyDown(e, block, idx)}
                          registerRef={registerRef}
                          className={`flex-1 font-medium leading-[1.6] ${bodySize} text-[#37352F] dark:text-white/90`}
                        />
                      </div>
                      {block.isOpen && (
                        <textarea
                          rows={2}
                          disabled={page.locked}
                          value={block.toggleBody ?? ''}
                          onChange={(e) => updateBlock(block.id, { toggleBody: e.target.value })}
                          placeholder="Contenu caché du bloc dépliable…"
                          className="mt-1 ml-6 w-[calc(100%-1.5rem)] resize-y bg-[#FAFAF9] dark:bg-[#222222] rounded-md px-3 py-2 text-sm leading-relaxed text-[#37352F]/85 dark:text-white/80 border border-[#37352F]/8 dark:border-white/8 focus:outline-none focus:border-[#2383E2]"
                        />
                      )}
                    </div>
                  )}

                  {block.type === 'quote' && (
                    <div className="my-2 pl-4 py-1 border-l border-[#37352F]/25 dark:border-white/25">
                      <RichTextField
                        id={block.id}
                        value={block.content}
                        placeholder={BLOCK_PLACEHOLDERS.quote}
                        disabled={page.locked}
                        onFocus={() => setFocusedBlockId(block.id)}
                        onInput={(html, plain) => handleBlockInput(block, html, plain)}
                        onKeyDown={(e) => handleBlockKeyDown(e, block, idx)}
                        registerRef={registerRef}
                        className={`italic leading-[1.65] ${bodySize} text-[#37352F]/80 dark:text-white/75`}
                      />
                    </div>
                  )}

                  {block.type === 'callout' && (
                    <div
                      className={`my-2 p-4 rounded-lg border flex items-start gap-3 ${
                        block.calloutTone === 'blue'
                          ? 'bg-[#EEF5FC] dark:bg-[#1B2633] border-[#2383E2]/20 dark:border-[#3D98F0]/25'
                          : 'bg-[#F7F7F5] dark:bg-[#242424] border-[#37352F]/8 dark:border-white/10'
                      }`}
                    >
                      <span className="text-lg leading-none mt-0.5 shrink-0" aria-hidden="true">
                        {block.calloutIcon ?? '💡'}
                      </span>
                      <RichTextField
                        id={block.id}
                        value={block.content}
                        placeholder={BLOCK_PLACEHOLDERS.callout}
                        disabled={page.locked}
                        onFocus={() => setFocusedBlockId(block.id)}
                        onInput={(html, plain) => handleBlockInput(block, html, plain)}
                        onKeyDown={(e) => handleBlockKeyDown(e, block, idx)}
                        registerRef={registerRef}
                        className={`flex-1 leading-[1.6] ${
                          page.smallText ? 'text-[13.5px]' : 'text-[14.5px]'
                        } text-[#37352F] dark:text-white/90`}
                      />
                    </div>
                  )}

                  {block.type === 'code' && (
                    <div className="my-2.5 rounded-lg bg-[#F7F7F5] dark:bg-[#232323] border border-[#37352F]/10 dark:border-white/10 overflow-hidden">
                      <div className="flex items-center justify-between px-3 py-1.5 border-b border-[#37352F]/8 dark:border-white/8 text-[11px] text-[#37352F]/55 dark:text-white/50">
                        <select
                          aria-label="Langage du bloc de code"
                          value={block.language ?? 'bash'}
                          disabled={page.locked}
                          onChange={(e) => updateBlock(block.id, { language: e.target.value })}
                          className="bg-transparent font-mono focus:outline-none cursor-pointer"
                        >
                          {CODE_LANGUAGES.map((lang) => (
                            <option key={lang} value={lang} className="bg-white dark:bg-[#252525]">
                              {lang}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() => {
                            void navigator.clipboard?.writeText(block.content);
                            setCopiedCodeId(block.id);
                            setTimeout(() => setCopiedCodeId(null), 1500);
                          }}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded hover:bg-[#37352F]/8 dark:hover:bg-white/10"
                        >
                          {copiedCodeId === block.id ? (
                            <>
                              <Check className="w-3 h-3" />
                              Copié
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3" />
                              Copier
                            </>
                          )}
                        </button>
                      </div>
                      <textarea
                        ref={(el) => registerRef(block.id, el)}
                        rows={Math.max(2, block.content.split('\n').length)}
                        disabled={page.locked}
                        value={block.content}
                        onChange={(e) => updateBlock(block.id, { content: e.target.value })}
                        placeholder={BLOCK_PLACEHOLDERS.code}
                        spellCheck={false}
                        className="w-full p-3.5 bg-transparent font-mono text-[13px] leading-relaxed text-[#37352F] dark:text-[#E5E5E5] focus:outline-none resize-y"
                      />
                    </div>
                  )}

                  {block.type === 'divider' && (
                    <div className="py-4">
                      <hr className="border-t border-[#37352F]/12 dark:border-white/12" />
                    </div>
                  )}

                  {block.type === 'table' && block.tableData && (
                    <div className="my-3 overflow-x-auto rounded-lg border border-[#37352F]/12 dark:border-white/12">
                      <table className="w-full border-collapse text-left text-[13px]">
                        <thead>
                          <tr className="bg-[#F7F7F5] dark:bg-[#252525]">
                            {block.tableData.headers.map((header, hIdx) => (
                              <th
                                key={hIdx}
                                className="border-b border-r last:border-r-0 border-[#37352F]/10 dark:border-white/10 p-0"
                              >
                                <input
                                  type="text"
                                  disabled={page.locked}
                                  value={header}
                                  onChange={(e) => {
                                    const headers = [...block.tableData!.headers];
                                    headers[hIdx] = e.target.value;
                                    updateBlock(block.id, {
                                      tableData: { ...block.tableData!, headers },
                                    });
                                  }}
                                  className="w-full px-3 py-2 bg-transparent font-semibold text-[#37352F] dark:text-white/90 focus:outline-none focus:bg-white dark:focus:bg-[#2F2F2F]"
                                />
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {block.tableData.rows.map((row, rIdx) => (
                            <tr key={rIdx} className="border-b last:border-b-0 border-[#37352F]/10 dark:border-white/10">
                              {row.map((cell, cIdx) => (
                                <td
                                  key={cIdx}
                                  className="border-r last:border-r-0 border-[#37352F]/10 dark:border-white/10 p-0"
                                >
                                  <input
                                    type="text"
                                    disabled={page.locked}
                                    value={cell}
                                    onChange={(e) => {
                                      const rows = block.tableData!.rows.map((r, ri) =>
                                        ri === rIdx
                                          ? r.map((cv, ci) => (ci === cIdx ? e.target.value : cv))
                                          : r
                                      );
                                      updateBlock(block.id, {
                                        tableData: { ...block.tableData!, rows },
                                      });
                                    }}
                                    className="w-full px-3 py-2 bg-transparent text-[#37352F]/85 dark:text-white/80 focus:outline-none focus:bg-[#FAFAF9] dark:focus:bg-[#242424]"
                                  />
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      {!page.locked && (
                        <div className="flex items-center gap-3 px-3 py-1.5 bg-[#FAFAF9] dark:bg-[#202020] border-t border-[#37352F]/8 dark:border-white/8 text-[11px] text-[#37352F]/60 dark:text-white/55">
                          <button
                            type="button"
                            onClick={() => {
                              const emptyRow = block.tableData!.headers.map(() => '');
                              updateBlock(block.id, {
                                tableData: {
                                  ...block.tableData!,
                                  rows: [...block.tableData!.rows, emptyRow],
                                },
                              });
                            }}
                            className="hover:text-[#37352F] dark:hover:text-white"
                          >
                            + Ligne
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              updateBlock(block.id, {
                                tableData: {
                                  headers: [
                                    ...block.tableData!.headers,
                                    `Colonne ${block.tableData!.headers.length + 1}`,
                                  ],
                                  rows: block.tableData!.rows.map((r) => [...r, '']),
                                },
                              });
                            }}
                            className="hover:text-[#37352F] dark:hover:text-white"
                          >
                            + Colonne
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {block.type === 'database' && block.databaseData && (
                    <DatabaseBlock
                      data={block.databaseData}
                      locked={page.locked}
                      allDatabaseRows={allDatabaseRows}
                      currentPageId={page.id}
                      currentBlockId={block.id}
                      onChange={(nextDb) => updateBlock(block.id, { databaseData: nextDb })}
                      onAskAiForRow={(row: DatabaseRow) =>
                        onAskAiWithPrompt(
                          `Développe un plan d'action clair pour la fiche « ${row.title} » (statut : ${row.status}, priorité : ${row.priority}, notes actuelles : ${row.notes || 'aucune'}).`
                        )
                      }
                    />
                  )}

                  {block.type === 'drawing' && block.drawingData && (
                    <DrawingBlock
                      data={block.drawingData}
                      locked={page.locked}
                      onChange={(nextDrawing) => updateBlock(block.id, { drawingData: nextDrawing })}
                      onNotify={onNotify}
                      onRecognizeHandwriting={
                        onRecognizeHandwriting
                          ? (drawing) => onRecognizeHandwriting(block.id, drawing)
                          : undefined
                      }
                    />
                  )}

                  {block.type === 'math' && (
                    <div className="my-2">
                      <MathBlock
                        latex={block.latex ?? block.content ?? ''}
                        readOnly={page.locked}
                        onChange={(nextLatex) =>
                          updateBlock(block.id, { latex: nextLatex, content: nextLatex })
                        }
                      />
                    </div>
                  )}

                  {block.type === 'mermaid' && (
                    <div className="my-2">
                      <MermaidBlock
                        code={block.mermaidCode ?? block.content ?? ''}
                        isDark={isDark}
                        readOnly={page.locked}
                        onChange={(nextCode) =>
                          updateBlock(block.id, { mermaidCode: nextCode, content: nextCode })
                        }
                      />
                    </div>
                  )}

                  {(block.type === 'image' || block.type === 'file') && (
                    <div className="my-2">
                      <AttachmentBlock
                        mode={block.type}
                        attachment={block.attachment}
                        readOnly={page.locked}
                        onChange={(nextAtt) =>
                          updateBlock(block.id, {
                            attachment: nextAtt,
                            content: nextAtt?.name ?? '',
                          })
                        }
                      />
                    </div>
                  )}

                  {block.type === 'synced' && (
                    <div className="my-2 rounded-xl border border-indigo-400/50 bg-indigo-50/40 dark:border-indigo-500/40 dark:bg-indigo-950/20 px-3 py-2">
                      <div className="mb-1 flex items-center justify-between gap-2 text-[10.5px] font-medium text-indigo-700 dark:text-indigo-300">
                        <span className="inline-flex items-center gap-1">
                          <Link2 className="w-3 h-3" />
                          Bloc synchronisé
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            if (block.syncedGroupId && navigator.clipboard) {
                              void navigator.clipboard.writeText(block.syncedGroupId);
                              onNotify('Identifiant de synchronisation copié.');
                            }
                          }}
                          className="hover:underline font-mono opacity-80"
                        >
                          ID: {(block.syncedGroupId ?? '').slice(-6)}
                        </button>
                      </div>
                      <RichTextField
                        id={block.id}
                        value={block.content}
                        placeholder={BLOCK_PLACEHOLDERS.synced}
                        disabled={page.locked}
                        onFocus={() => setFocusedBlockId(block.id)}
                        onInput={(html) => {
                          if (block.syncedGroupId && onSyncedBlockChange) {
                            onSyncedBlockChange(block.syncedGroupId, html);
                          } else {
                            updateBlock(block.id, { content: html });
                          }
                        }}
                        onKeyDown={(e) => handleBlockKeyDown(e, block, idx)}
                        registerRef={registerRef}
                        className="text-[14px] leading-relaxed text-[#37352F] dark:text-white/90"
                      />
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Zone cliquable en bas pour ajouter rapidement un bloc */}
        {!page.locked && (
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                const last = page.blocks[page.blocks.length - 1];
                insertBlockAfter(last?.id ?? null, 'paragraph', '');
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs text-[#37352F]/50 dark:text-white/45 hover:bg-[#37352F]/[0.05] dark:hover:bg-white/[0.06] transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              Ajouter un bloc
            </button>
            <button
              type="button"
              onClick={() => {
                const last = page.blocks[page.blocks.length - 1];
                void runInlineAiAction('continue_writing', last?.id ?? '', '');
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs text-[#2383E2] dark:text-[#58A6F5] hover:bg-[#2383E2]/[0.08] transition-colors"
            >
              <Cpu className="w-3.5 h-3.5" />
              Rédiger la suite avec GPT OSS
            </button>
          </div>
        )}

        <BacklinksPanel
          page={page}
          allPages={allPages}
          locked={page.locked}
          onSelectPage={onSelectPage}
          onInsertWikiLink={(targetTitle) => {
            const last = page.blocks[page.blocks.length - 1];
            insertBlockAfter(last?.id ?? null, 'paragraph', `Voir [[${targetTitle}]]`);
            onNotify(`Lien [[${targetTitle}]] ajouté.`);
          }}
          onCreatePageFromLink={onCreatePageWithTitle}
          onOpenGraph={() => onOpenGraph?.()}
        />
      </div>

      {/* Menu Slash / */}
      {slashState?.open && !page.locked && (
        <SlashMenu
          query={slashState.query}
          activeIndex={slashState.activeIndex}
          position={slashState.position}
          onSelect={handleSelectSlash}
          onHover={(index) =>
            setSlashState((prev) => (prev ? { ...prev, activeIndex: index } : null))
          }
          onClose={() => setSlashState(null)}
        />
      )}

      {wikiState?.open && !page.locked && (wikiMatches.length > 0 || wikiShowCreate) && (
        <div
          role="listbox"
          aria-label="Lier une page existante"
          style={{
            top: Math.min(wikiState.position.top, typeof window !== 'undefined' ? window.innerHeight - 240 : 400),
            left: Math.min(wikiState.position.left, typeof window !== 'undefined' ? window.innerWidth - 280 : 300),
          }}
          className="fixed z-50 w-64 max-h-60 overflow-y-auto notion-scroll rounded-lg bg-white dark:bg-[#252525] border border-[#37352F]/14 dark:border-white/14 shadow-[0_12px_32px_rgba(15,15,15,0.2)] py-1"
          onMouseDown={(e) => e.preventDefault()}
        >
          <div className="px-2.5 py-1 text-[10.5px] font-medium text-[#37352F]/50 dark:text-white/45">
            Lier une page [[…]]
          </div>
          {wikiMatches.map((p, i) => (
            <button
              key={p.id}
              type="button"
              role="option"
              aria-selected={wikiState.activeIndex === i}
              onClick={() => handleInsertWikiLink(p.title || 'Sans titre', false)}
              className={`w-full flex items-center gap-2 px-2.5 py-1.5 text-xs text-left ${
                wikiState.activeIndex === i
                  ? 'bg-[#2383E2]/12 dark:bg-[#3D98F0]/20 text-[#2383E2] dark:text-[#58A6F5]'
                  : 'text-[#37352F] dark:text-white/90 hover:bg-[#37352F]/[0.06] dark:hover:bg-white/[0.08]'
              }`}
            >
              <span aria-hidden="true">{p.icon}</span>
              <span className="truncate">{p.title || 'Sans titre'}</span>
            </button>
          ))}
          {wikiShowCreate && (
            <button
              type="button"
              role="option"
              aria-selected={wikiState.activeIndex === wikiMatches.length}
              onClick={() => handleInsertWikiLink(wikiState.query.trim(), true)}
              className={`w-full flex items-center gap-2 px-2.5 py-1.5 text-xs text-left border-t border-[#37352F]/8 dark:border-white/8 ${
                wikiState.activeIndex === wikiMatches.length
                  ? 'bg-[#2383E2]/12 dark:bg-[#3D98F0]/20 text-[#2383E2] dark:text-[#58A6F5]'
                  : 'text-[#2383E2] dark:text-[#58A6F5] hover:bg-[#37352F]/[0.06] dark:hover:bg-white/[0.08]'
              }`}
            >
              <Plus className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">Créer « {wikiState.query.trim()} »</span>
            </button>
          )}
        </div>
      )}

      {/* Barre flottante de formatage + IA sur sélection */}
      {selectionBar && !page.locked && (
        <div
          style={{ top: selectionBar.top, left: selectionBar.left }}
          className="fixed z-50"
          onMouseDown={(e) => e.preventDefault()}
        >
          <div className="flex items-center gap-0.5 p-1 rounded-lg bg-white dark:bg-[#252525] border border-[#37352F]/14 dark:border-white/14 shadow-[0_8px_28px_rgba(15,15,15,0.18)]">
            <button
              type="button"
              onClick={() =>
                setSelectionBar((prev) =>
                  prev ? { ...prev, showAiMenu: !prev.showAiMenu } : null
                )
              }
              className="inline-flex items-center gap-1 px-2 py-1 rounded text-xs font-medium text-[#2383E2] dark:text-[#58A6F5] hover:bg-[#2383E2]/10"
            >
              <Wand2 className="w-3.5 h-3.5" />
              GPT OSS
            </button>
            <div className="w-px h-4 bg-[#37352F]/12 dark:bg-white/12 mx-0.5" />
            <button
              type="button"
              onClick={() => applyFormat('bold')}
              aria-label="Gras"
              className="p-1.5 rounded hover:bg-[#37352F]/[0.07] dark:hover:bg-white/[0.1]"
            >
              <Bold className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => applyFormat('italic')}
              aria-label="Italique"
              className="p-1.5 rounded hover:bg-[#37352F]/[0.07] dark:hover:bg-white/[0.1]"
            >
              <Italic className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => applyFormat('underline')}
              aria-label="Souligné"
              className="p-1.5 rounded hover:bg-[#37352F]/[0.07] dark:hover:bg-white/[0.1]"
            >
              <Underline className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => applyFormat('strikeThrough')}
              aria-label="Barré"
              className="p-1.5 rounded hover:bg-[#37352F]/[0.07] dark:hover:bg-white/[0.1]"
            >
              <Strikethrough className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                const escaped = escapeHtml(selectionBar.text);
                applyFormat('insertHTML', `<code>${escaped}</code>`);
                setSelectionBar(null);
              }}
              aria-label="Code en ligne"
              className="p-1.5 rounded hover:bg-[#37352F]/[0.07] dark:hover:bg-white/[0.1]"
            >
              <CodeIcon className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                const sel = window.getSelection();
                if (sel && sel.rangeCount > 0) {
                  savedRangeRef.current = sel.getRangeAt(0).cloneRange();
                }
                setLinkDraftUrl('https://');
                setSelectionBar((prev) =>
                  prev ? { ...prev, showAiMenu: false, showLinkInput: !prev.showLinkInput } : null
                );
              }}
              aria-label="Ajouter un lien"
              className="p-1.5 rounded hover:bg-[#37352F]/[0.07] dark:hover:bg-white/[0.1]"
            >
              <LinkIcon className="w-3.5 h-3.5" />
            </button>
          </div>

          {selectionBar.showLinkInput && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const cleanedUrl = linkDraftUrl.trim();
                if (/^https?:\/\//i.test(cleanedUrl)) {
                  const sel = window.getSelection();
                  if (savedRangeRef.current && sel) {
                    sel.removeAllRanges();
                    sel.addRange(savedRangeRef.current);
                  }
                  applyFormat('createLink', cleanedUrl);
                  onNotify('Lien ajouté.');
                } else {
                  onNotify('URL invalide (utilisez http:// ou https://).');
                }
                savedRangeRef.current = null;
                setLinkDraftUrl('');
                setSelectionBar(null);
              }}
              onMouseDown={(e) => e.stopPropagation()}
              className="mt-1.5 p-2 w-72 flex items-center gap-1.5 rounded-lg bg-white dark:bg-[#252525] border border-[#37352F]/14 dark:border-white/14 shadow-[0_12px_32px_rgba(15,15,15,0.2)]"
            >
              <input
                type="url"
                autoFocus
                value={linkDraftUrl}
                onChange={(e) => setLinkDraftUrl(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.stopPropagation();
                    savedRangeRef.current = null;
                    setSelectionBar((prev) => (prev ? { ...prev, showLinkInput: false } : null));
                  }
                }}
                placeholder="https://exemple.fr"
                aria-label="Adresse du lien"
                className="flex-1 min-w-0 px-2 py-1 text-xs rounded bg-[#F7F7F5] dark:bg-[#1E1E1E] border border-[#37352F]/12 dark:border-white/12 text-[#37352F] dark:text-white focus:outline-none focus:border-[#2383E2]"
              />
              <button
                type="submit"
                className="px-2.5 py-1 text-xs font-medium rounded bg-[#2383E2] text-white hover:bg-[#1A6FC4] shrink-0"
              >
                OK
              </button>
            </form>
          )}

          {selectionBar.showAiMenu && (
            <div className="mt-1.5 w-60 max-h-72 overflow-y-auto notion-scroll rounded-lg bg-white dark:bg-[#252525] border border-[#37352F]/14 dark:border-white/14 shadow-[0_12px_32px_rgba(15,15,15,0.2)] py-1.5">
              {AI_ACTIONS.filter((a) => a.id !== 'custom').map((action) => (
                <button
                  key={action.id}
                  type="button"
                  onClick={() =>
                    void runInlineAiAction(
                      action.id,
                      selectionBar.blockId,
                      selectionBar.text
                    )
                  }
                  className="w-full text-left px-3 py-1.5 text-xs hover:bg-[#37352F]/[0.06] dark:hover:bg-white/[0.08]"
                >
                  <span className="block font-medium text-[#37352F] dark:text-white/90">
                    {action.label}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
