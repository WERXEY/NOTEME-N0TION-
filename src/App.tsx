/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  ActiveViewState,
  AIConnectionInfo,
  AISettings,
  Page,
  TemplateDef,
} from './types';
import { createSeedPages } from './data/seedData';
import { DEFAULT_AI_SETTINGS, testLocalConnection } from './utils/localAi';
import {
  createId,
  getDescendantIds,
  movePageInTree,
  pageToMarkdown,
  parseSimpleMarkdownToBlocks,
  sanitizeInlineHtml,
} from './utils/workspaceLogic';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { BlockEditor } from './components/BlockEditor';
import { HomeView } from './components/HomeView';
import { AiPanel } from './components/AiPanel';
import { AiSettingsModal } from './components/AiSettingsModal';
import { SearchModal } from './components/SearchModal';
import { TrashModal } from './components/TrashModal';
import { ImportExportModal } from './components/ImportExportModal';
import { DocumentImportModal } from './features/document-import';
import { VoiceTranscriptionModal } from './features/voice-transcription';
import type { DrawingData } from './features/drawing-block';
import { SemanticSearchModal } from './features/semantic-search';
import { KnowledgeGraphModal } from './features/knowledge-graph';
import { MeetingMinutesModal } from './features/meeting-minutes';
import { HandwritingOcrModal } from './features/handwriting-ocr';
import { FlashcardsModal, getDueFlashcardsSummary } from './features/flashcards';
import { WebClipperModal } from './features/web-clipper';
import {
  loadPagesFromDesktopVault,
  loadPagesFromIndexedDb,
  savePagesToDesktopVault,
  savePagesToIndexedDb,
} from './features/local-vault';
import {
  savePageSnapshot,
  VersionHistoryModal,
  type PageSnapshot,
} from './features/version-history';
import {
  downloadDocxExport,
  downloadHtmlExport,
  printPageAsPdf,
} from './features/page-export';
import { FocusTimerBar } from './features/focus-timer';
import {
  buildDailyBackupFileName,
  buildWorkspaceBackupZip,
  ConflictBanner,
  decryptJsonPayload,
  encryptJsonPayload,
  isEncryptedEnvelope,
  mergePagesWithConflictCopies,
  VaultLockOverlay,
  type EncryptedEnvelope,
  type SyncConflict,
} from './features/vault-security';
import {
  appendQuickCaptureBlock,
  buildDailyNotePage,
  CommandPaletteModal,
  createTemplateFromPage,
  ensureJournalFolder,
  extractTocHeadings,
  findDailyNote,
  instantiateCustomTemplate,
  loadCustomTemplates,
  propagateSyncedBlockUpdate,
  QuickCaptureModal,
  saveCustomTemplates,
  TocPanel,
  UpcomingModal,
  type CustomPageTemplate,
  type PaletteAction,
} from './features/workspace-power';

const STORAGE_PAGES_KEY = 'atelier_notes_pages_v1';
const STORAGE_AI_KEY = 'atelier_notes_ai_settings_v1';
const STORAGE_THEME_KEY = 'atelier_notes_theme_v1';

function loadInitialPages(): Page[] {
  try {
    const raw = localStorage.getItem(STORAGE_PAGES_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Page[];
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {
    // fallback sur les pages initiales
  }
  return createSeedPages();
}

function loadInitialAiSettings(): AISettings {
  try {
    const raw = localStorage.getItem(STORAGE_AI_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AISettings>;
      return { ...DEFAULT_AI_SETTINGS, ...parsed, apiKey: '' };
    }
  } catch {
    // fallback sur les réglages par défaut
  }
  return DEFAULT_AI_SETTINGS;
}

function downloadFile(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export default function App() {
  const [pages, setPages] = useState<Page[]>(loadInitialPages);
  const [aiSettings, setAiSettings] = useState<AISettings>(loadInitialAiSettings);
  const [aiConnection, setAiConnection] = useState<AIConnectionInfo>({
    status: 'unknown',
    models: [],
  });
  const [isDark, setIsDark] = useState<boolean>(() => {
    try {
      return localStorage.getItem(STORAGE_THEME_KEY) === 'dark';
    } catch {
      return false;
    }
  });

  const [view, setView] = useState<ActiveViewState>(() => {
    const initial = pages.find((p) => !p.isDeleted);
    return { mode: 'page', pageId: initial?.id ?? 'page_welcome' };
  });

  const [sidebarOpen, setSidebarOpen] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true
  );
  const [aiPanelOpen, setAiPanelOpen] = useState(false);
  const [aiSettingsOpen, setAiSettingsOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [trashOpen, setTrashOpen] = useState(false);
  const [importExportOpen, setImportExportOpen] = useState(false);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [docImportOpen, setDocImportOpen] = useState(false);
  const [semanticOpen, setSemanticOpen] = useState(false);
  const [graphOpen, setGraphOpen] = useState(false);
  const [meetingOpen, setMeetingOpen] = useState(false);
  const [meetingInitialTranscript, setMeetingInitialTranscript] = useState('');
  const [flashcardsOpen, setFlashcardsOpen] = useState(false);
  const [webClipOpen, setWebClipOpen] = useState(false);
  const [versionHistoryOpen, setVersionHistoryOpen] = useState(false);
  const [focusMode, setFocusMode] = useState(false);
  const [tocOpen, setTocOpen] = useState(false);
  const [splitPageId, setSplitPageId] = useState<string | null>(null);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [quickCaptureOpen, setQuickCaptureOpen] = useState(false);
  const [upcomingOpen, setUpcomingOpen] = useState(false);
  const [customTemplates, setCustomTemplates] = useState<CustomPageTemplate[]>(loadCustomTemplates);
  const [syncConflict, setSyncConflict] = useState<SyncConflict | null>(null);
  const [lockedEnvelope, setLockedEnvelope] = useState<EncryptedEnvelope | null>(null);
  const [vaultEncrypted, setVaultEncrypted] = useState(false);
  const vaultPassphraseRef = useRef<string | null>(null);
  const vaultMtimeRef = useRef<number | null>(null);
  const autoBackupDoneRef = useRef(false);
  const [flashcardRefreshTick, setFlashcardRefreshTick] = useState(0);
  const [vaultHydrated, setVaultHydrated] = useState(false);
  const [handwritingTarget, setHandwritingTarget] = useState<{
    blockId: string;
    data: DrawingData;
  } | null>(null);
  const [queuedAiPrompt, setQueuedAiPrompt] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const quotaWarnedRef = useRef(false);
  const pagesRef = useRef(pages);
  pagesRef.current = pages;

  const notify = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 2800);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  // Hydratation asynchrone depuis le coffre disque Electron (avec chiffrement optionnel) ou IndexedDB
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const vaultBridge = typeof window !== 'undefined' ? window.atelierDesktop?.vault : undefined;
      if (vaultBridge) {
        try {
          const res = await vaultBridge.loadAll();
          if (!cancelled && res.ok) {
            vaultMtimeRef.current = res.mtimeMs ?? null;
            if (isEncryptedEnvelope(res.encryptedEnvelope)) {
              setVaultEncrypted(true);
              setLockedEnvelope(res.encryptedEnvelope);
              setVaultHydrated(true);
              return;
            }
            if (Array.isArray(res.pages) && res.pages.length > 0) {
              const loaded = res.pages as Page[];
              setPages(loaded);
              const first = loaded.find((p) => !p.isDeleted);
              if (first) setView({ mode: 'page', pageId: first.id });
              setVaultHydrated(true);
              return;
            }
          }
        } catch {
          // fallback sur IndexedDB
        }
      } else {
        const fromVault = await loadPagesFromDesktopVault();
        if (!cancelled && fromVault) {
          setPages(fromVault);
          const first = fromVault.find((p) => !p.isDeleted);
          if (first) setView({ mode: 'page', pageId: first.id });
          setVaultHydrated(true);
          return;
        }
      }
      const fromIdb = await loadPagesFromIndexedDb();
      if (!cancelled && fromIdb) {
        setPages(fromIdb);
        const first = fromIdb.find((p) => !p.isDeleted);
        if (first) setView({ mode: 'page', pageId: first.id });
      }
      if (!cancelled) setVaultHydrated(true);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Sauvegarde automatique quotidienne tournante dans backups/ (Electron uniquement)
  useEffect(() => {
    if (!vaultHydrated || lockedEnvelope || autoBackupDoneRef.current) return;
    const vaultBridge = typeof window !== 'undefined' ? window.atelierDesktop?.vault : undefined;
    if (!vaultBridge?.saveBackup || !vaultBridge.listBackups) return;
    autoBackupDoneRef.current = true;
    void (async () => {
      const info = await vaultBridge.getInfo();
      if (!info.ok || !info.vaultPath) return;
      const todayFile = buildDailyBackupFileName();
      const existing = await vaultBridge.listBackups!();
      if (existing.ok && existing.backups.some((b) => b.fileName === todayFile)) return;
      const bytes = await buildWorkspaceBackupZip(pagesRef.current);
      await vaultBridge.saveBackup!({ fileName: todayFile, bytes, maxKeep: 14 });
    })();
  }, [vaultHydrated, lockedEnvelope]);

  // Persistance locale automatique : IndexedDB + coffre disque Electron (concurrence optimiste + AES-GCM) + localStorage
  useEffect(() => {
    if (!vaultHydrated || lockedEnvelope) return;
    const saveNow = (data: Page[], force = false) => {
      if (!vaultPassphraseRef.current) {
        void savePagesToIndexedDb(data).then((idbOk) => {
          try {
            localStorage.setItem(STORAGE_PAGES_KEY, JSON.stringify(data));
            quotaWarnedRef.current = false;
          } catch {
            if (!idbOk && !quotaWarnedRef.current) {
              quotaWarnedRef.current = true;
              notify('Stockage local plein : exportez une sauvegarde JSON ou supprimez des pages lourdes.');
            }
          }
        });
      }
      const vaultBridge = typeof window !== 'undefined' ? window.atelierDesktop?.vault : undefined;
      if (vaultBridge) {
        void (async () => {
          const payload = vaultPassphraseRef.current
            ? {
                encryptedEnvelope: await encryptJsonPayload({ version: 1, pages: data }, vaultPassphraseRef.current),
                expectedMtimeMs: vaultMtimeRef.current,
                force,
              }
            : {
                pages: data,
                expectedMtimeMs: vaultMtimeRef.current,
                force,
              };
          const res = await vaultBridge.saveAll(payload);
          if (res.ok && res.mtimeMs !== undefined) {
            vaultMtimeRef.current = res.mtimeMs;
          } else if (res.conflict) {
            const extRes = await vaultBridge.loadAll();
            if (extRes.ok && Array.isArray(extRes.pages)) {
              setSyncConflict({
                detectedAt: Date.now(),
                externalMtimeMs: extRes.mtimeMs ?? res.externalMtimeMs ?? null,
                externalPages: extRes.pages as Page[],
                externalCount: extRes.pages.length,
                localCount: data.length,
              });
            }
          }
        })();
      } else {
        void savePagesToDesktopVault(data);
      }
    };
    const timer = window.setTimeout(() => saveNow(pages), 350);
    const flush = () => saveNow(pagesRef.current);
    window.addEventListener('beforeunload', flush);
    window.addEventListener('pagehide', flush);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('beforeunload', flush);
      window.removeEventListener('pagehide', flush);
    };
  }, [pages, vaultHydrated, lockedEnvelope, notify]);

  // Raccourci global Electron (Ctrl+Shift+Space) pour capture rapide
  useEffect(() => {
    const off = typeof window !== 'undefined' ? window.atelierDesktop?.onQuickCapture?.(() => {
      setQuickCaptureOpen(true);
    }) : undefined;
    return () => {
      off?.();
    };
  }, []);

  useEffect(() => {
    try {
      const { apiKey: _sessionOnly, ...persistedSettings } = aiSettings;
      localStorage.setItem(STORAGE_AI_KEY, JSON.stringify(persistedSettings));
    } catch {
      // ignore quota errors
    }
  }, [aiSettings]);

  // Synchroniser la classe .dark sur <html>
  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
    try {
      localStorage.setItem(STORAGE_THEME_KEY, isDark ? 'dark' : 'light');
    } catch {
      // ignore
    }
  }, [isDark]);

  // Raccourcis clavier globaux : Ctrl+K (recherche), Ctrl+Shift+P (palette), Ctrl+J (GPT OSS), Ctrl+Shift+J (note du jour), Ctrl+Shift+Space (capture)
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && key === 'p') {
        e.preventDefault();
        setCommandPaletteOpen((prev) => !prev);
      } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && key === 'j') {
        e.preventDefault();
        setView((curr) => curr);
        window.dispatchEvent(new CustomEvent('atelier:open-daily-note'));
      } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.code === 'Space') {
        e.preventDefault();
        setQuickCaptureOpen((prev) => !prev);
      } else if ((e.ctrlKey || e.metaKey) && key === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      } else if ((e.ctrlKey || e.metaKey) && key === 'j') {
        e.preventDefault();
        setAiPanelOpen((prev) => !prev);
      }
    };
    const handleResize = () => {
      if (window.innerWidth < 1024) setSidebarOpen(false);
    };
    window.addEventListener('keydown', handleKey);
    window.addEventListener('resize', handleResize);
    return () => {
      window.removeEventListener('keydown', handleKey);
      window.removeEventListener('resize', handleResize);
    };
  }, []);

  const activePage =
    pages.find((p) => p.id === view.pageId && !p.isDeleted) ??
    pages.find((p) => !p.isDeleted) ??
    null;

  const trashCount = pages.filter((p) => p.isDeleted).length;

  const dueFlashcardsSummary = useMemo(() => {
    const activeIds = pages.filter((p) => !p.isDeleted).map((p) => p.id);
    return getDueFlashcardsSummary(activeIds);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pages, flashcardRefreshTick]);

  const updatePage = useCallback((pageId: string, patch: Partial<Page>) => {
    setPages((prev) =>
      prev.map((p) =>
        p.id === pageId ? { ...p, ...patch, updatedAt: Date.now() } : p
      )
    );
  }, []);

  const createPage = useCallback(
    (parentId: string | null = null) => {
      const now = Date.now();
      const newPage: Page = {
        id: createId('page'),
        parentId,
        title: '',
        icon: '📄',
        cover: null,
        font: 'sans',
        fullWidth: false,
        smallText: false,
        locked: false,
        isFavorite: false,
        isDeleted: false,
        createdAt: now,
        updatedAt: now,
        blocks: [{ id: createId('blk'), type: 'paragraph', content: '' }],
      };
      setPages((prev) => [...prev, newPage]);
      setView({ mode: 'page', pageId: newPage.id });
    },
    []
  );

  const createFromTemplate = useCallback((tpl: TemplateDef) => {
    const now = Date.now();
    const newPage: Page = {
      id: createId('page'),
      parentId: null,
      title: tpl.title,
      icon: tpl.icon,
      cover: tpl.cover,
      font: 'sans',
      fullWidth: tpl.id === 'tpl_project_db',
      smallText: false,
      locked: false,
      isFavorite: false,
      isDeleted: false,
      createdAt: now,
      updatedAt: now,
      blocks: tpl.buildBlocks(),
    };
    setPages((prev) => [...prev, newPage]);
    setView({ mode: 'page', pageId: newPage.id });
  }, []);

  const duplicatePage = useCallback(
    (pageId: string) => {
      const orig = pages.find((p) => p.id === pageId);
      if (!orig) return;
      const now = Date.now();
      const rawClone = JSON.parse(JSON.stringify(orig)) as Page;
      const clone: Page = {
        ...rawClone,
        id: createId('page'),
        title: `${orig.title || 'Sans titre'} (copie)`,
        isFavorite: false,
        createdAt: now,
        updatedAt: now,
        blocks: (rawClone.blocks ?? []).map((b) => ({
          ...b,
          id: createId('blk'),
        })),
      };
      setPages((prev) => [...prev, clone]);
      setView({ mode: 'page', pageId: clone.id });
      notify('Page dupliquée.');
    },
    [pages, notify]
  );

  const deletePage = useCallback(
    (pageId: string) => {
      const toDelete = new Set([pageId, ...getDescendantIds(pages, pageId)]);
      const now = Date.now();
      setPages((prev) =>
        prev.map((p) =>
          toDelete.has(p.id) ? { ...p, isDeleted: true, deletedAt: now } : p
        )
      );
      if (toDelete.has(view.pageId)) {
        const next = pages.find((p) => !p.isDeleted && !toDelete.has(p.id));
        if (next) setView({ mode: 'page', pageId: next.id });
        else setView({ mode: 'home', pageId: '' });
      }
      notify('Page déplacée dans la corbeille.');
    },
    [pages, view.pageId, notify]
  );

  const restorePage = useCallback(
    (pageId: string) => {
      setPages((prev) => {
        const target = prev.find((p) => p.id === pageId);
        const parentDeleted = target?.parentId
          ? prev.find((p) => p.id === target.parentId)?.isDeleted
          : false;
        return prev.map((p) =>
          p.id === pageId
            ? {
                ...p,
                isDeleted: false,
                deletedAt: undefined,
                parentId: parentDeleted ? null : p.parentId,
                updatedAt: Date.now(),
              }
            : p
        );
      });
      notify('Page restaurée.');
    },
    [notify]
  );

  const deleteForever = useCallback((pageId: string) => {
    setPages((prev) =>
      prev
        .filter((p) => p.id !== pageId)
        .map((p) => (p.parentId === pageId ? { ...p, parentId: null } : p))
    );
  }, []);

  const emptyTrash = useCallback(() => {
    setPages((prev) => {
      const removed = new Set(prev.filter((p) => p.isDeleted).map((p) => p.id));
      return prev
        .filter((p) => !p.isDeleted)
        .map((p) => (p.parentId && removed.has(p.parentId) ? { ...p, parentId: null } : p));
    });
    notify('Corbeille vidée.');
  }, [notify]);

  const toggleFavorite = useCallback((pageId: string) => {
    setPages((prev) =>
      prev.map((p) =>
        p.id === pageId ? { ...p, isFavorite: !p.isFavorite } : p
      )
    );
  }, []);

  const toggleTodoOnPage = useCallback(
    (pageId: string, blockId: string, checked: boolean) => {
      setPages((prev) =>
        prev.map((p) =>
          p.id === pageId
            ? {
                ...p,
                updatedAt: Date.now(),
                blocks: p.blocks.map((b) =>
                  b.id === blockId ? { ...b, checked } : b
                ),
              }
            : p
        )
      );
    },
    []
  );

  const handleTestConnection = useCallback(async (candidate: AISettings) => {
    setAiConnection((prev) => ({ ...prev, status: 'checking', error: undefined }));
    const info = await testLocalConnection(candidate);
    setAiConnection(info);
  }, []);

  const handleSaveAiSettings = useCallback(
    (next: AISettings) => {
      setAiSettings(next);
      notify(`Configuration enregistrée (${next.model}).`);
    },
    [notify]
  );

  const handleInsertMarkdownIntoActivePage = useCallback(
    (markdown: string) => {
      if (!activePage) return;
      const newBlocks = parseSimpleMarkdownToBlocks(markdown);
      updatePage(activePage.id, {
        blocks: [...activePage.blocks, ...newBlocks],
      });
      notify('Réponse GPT OSS insérée dans la page.');
    },
    [activePage, updatePage, notify]
  );

  const handleCreatePageFromAi = useCallback(
    (title: string, markdown: string) => {
      const now = Date.now();
      const newPage: Page = {
        id: createId('page'),
        parentId: null,
        title,
        icon: '🧠',
        cover: null,
        font: 'sans',
        fullWidth: false,
        smallText: false,
        locked: false,
        isFavorite: false,
        isDeleted: false,
        createdAt: now,
        updatedAt: now,
        blocks: parseSimpleMarkdownToBlocks(markdown),
      };
      setPages((prev) => [...prev, newPage]);
      setView({ mode: 'page', pageId: newPage.id });
      notify('Nouvelle page créée à partir de GPT OSS.');
    },
    [notify]
  );

  const handleMovePage = useCallback(
    (draggedId: string, targetId: string, position: 'before' | 'after' | 'inside') => {
      setPages((prev) => movePageInTree(prev, draggedId, targetId, position));
    },
    []
  );

  const handleToggleFocusMode = useCallback(() => {
    setFocusMode((prev) => {
      const next = !prev;
      if (next) {
        setSidebarOpen(false);
        setAiPanelOpen(false);
      }
      return next;
    });
  }, []);

  const handleRestoreSnapshot = useCallback(
    (snapshot: PageSnapshot) => {
      if (!activePage) return;
      void savePageSnapshot(activePage, 'auto', 'Avant restauration');
      updatePage(activePage.id, {
        title: snapshot.title,
        icon: snapshot.icon,
        tags: snapshot.tags,
        blocks: snapshot.blocks,
      });
      notify(`Version « ${snapshot.label} » restaurée.`);
    },
    [activePage, updatePage, notify]
  );

  const handleExportMarkdown = useCallback(
    (page: Page) => {
      const slug = (page.title || 'page-sans-titre')
        .toLowerCase()
        .replace(/[^a-z0-9àâéèêîïôùûç]+/gi, '-')
        .replace(/^-|-$/g, '');
      downloadFile(`${slug || 'note'}.md`, pageToMarkdown(page), 'text/markdown;charset=utf-8');
      notify('Export Markdown téléchargé.');
    },
    [notify]
  );

  const handleExportHtml = useCallback(
    (page: Page) => {
      downloadHtmlExport(page);
      notify('Export HTML téléchargé.');
    },
    [notify]
  );

  const handleExportPdf = useCallback(
    (page: Page) => {
      printPageAsPdf(page);
      notify('Aperçu d’impression PDF ouvert.');
    },
    [notify]
  );

  const handleExportDocx = useCallback(
    (page: Page) => {
      void downloadDocxExport(page).then(() => {
        notify('Export Word (.docx) téléchargé.');
      });
    },
    [notify]
  );

  const handleExportJson = useCallback(() => {
    const payload = JSON.stringify({ exportedAt: new Date().toISOString(), pages }, null, 2);
    downloadFile('atelier-notes-sauvegarde.json', payload, 'application/json');
    notify('Sauvegarde JSON téléchargée.');
  }, [pages, notify]);

  const handleImportMarkdown = useCallback(
    (title: string, content: string) => {
      const now = Date.now();
      const newPage: Page = {
        id: createId('page'),
        parentId: null,
        title,
        icon: '📥',
        cover: null,
        font: 'sans',
        fullWidth: false,
        smallText: false,
        locked: false,
        isFavorite: false,
        isDeleted: false,
        createdAt: now,
        updatedAt: now,
        blocks: parseSimpleMarkdownToBlocks(content),
      };
      setPages((prev) => [...prev, newPage]);
      setView({ mode: 'page', pageId: newPage.id });
      notify('Fichier Markdown importé.');
    },
    [notify]
  );

  const handleImportJson = useCallback(
    (importedPages: Page[]) => {
      const sanitized = importedPages
        .filter((p): p is Page => Boolean(p && typeof p === 'object' && typeof p.id === 'string'))
        .map((p) => ({
          ...p,
          blocks: Array.isArray(p.blocks)
            ? p.blocks.map((b) =>
                b.type === 'code'
                  ? b
                  : {
                      ...b,
                      content: sanitizeInlineHtml(String(b.content ?? '')),
                      ...(b.toggleBody !== undefined
                        ? { toggleBody: sanitizeInlineHtml(String(b.toggleBody)) }
                        : {}),
                    }
              )
            : [],
        }));
      setPages(sanitized);
      const first = sanitized.find((p) => !p.isDeleted);
      if (first) setView({ mode: 'page', pageId: first.id });
      else setView({ mode: 'home', pageId: '' });
      notify('Sauvegarde JSON restaurée.');
    },
    [notify]
  );

  // --- Actions avancées (Notes quotidiennes, Capture rapide, Blocs sync, Modèles perso, Chiffrement, Palette) ---
  const handleOpenDailyNote = useCallback(() => {
    const existing = findDailyNote(pagesRef.current);
    if (existing) {
      setView({ mode: 'page', pageId: existing.id });
      return;
    }
    const { folder, created } = ensureJournalFolder(pagesRef.current);
    const note = buildDailyNotePage(folder.id);
    setPages((prev) => [...prev, ...(created ? [folder] : []), note]);
    setView({ mode: 'page', pageId: note.id });
    notify(`Note quotidienne ${note.title} créée.`);
  }, [notify]);

  useEffect(() => {
    const listener = () => handleOpenDailyNote();
    window.addEventListener('atelier:open-daily-note', listener);
    return () => window.removeEventListener('atelier:open-daily-note', listener);
  }, [handleOpenDailyNote]);

  const handleQuickCapture = useCallback(
    (text: string, kind: 'paragraph' | 'todo' | 'bullet') => {
      setPages((prev) => {
        const existing = findDailyNote(prev);
        if (existing) {
          return prev.map((p) => (p.id === existing.id ? appendQuickCaptureBlock(p, text, kind) : p));
        }
        const { folder, created } = ensureJournalFolder(prev);
        const note = appendQuickCaptureBlock(buildDailyNotePage(folder.id), text, kind);
        return [...prev, ...(created ? [folder] : []), note];
      });
      notify('Ajouté à la note du jour.');
    },
    [notify]
  );

  const handleSyncedBlockChange = useCallback((groupId: string, content: string) => {
    setPages((prev) => propagateSyncedBlockUpdate(prev, groupId, content));
  }, []);

  const handleSaveAsTemplate = useCallback(
    (page: Page) => {
      const tpl = createTemplateFromPage(page);
      setCustomTemplates((prev) => {
        const next = [tpl, ...prev];
        saveCustomTemplates(next);
        return next;
      });
      notify(`Modèle personnel « ${tpl.title} » enregistré.`);
    },
    [notify]
  );

  const handleUseCustomTemplate = useCallback((tpl: CustomPageTemplate) => {
    const newPage = instantiateCustomTemplate(tpl, null);
    setPages((prev) => [...prev, newPage]);
    setView({ mode: 'page', pageId: newPage.id });
  }, []);

  const handleDeleteCustomTemplate = useCallback(
    (tplId: string) => {
      setCustomTemplates((prev) => {
        const next = prev.filter((t) => t.id !== tplId);
        saveCustomTemplates(next);
        return next;
      });
      notify('Modèle supprimé.');
    },
    [notify]
  );

  const handleUnlockVault = useCallback(async (passphrase: string) => {
    if (!lockedEnvelope) return;
    const decrypted = await decryptJsonPayload<{ pages?: Page[] } | Page[]>(lockedEnvelope, passphrase);
    const loaded = Array.isArray(decrypted)
      ? decrypted
      : Array.isArray(decrypted?.pages)
      ? decrypted.pages
      : [];
    vaultPassphraseRef.current = passphrase;
    setPages(loaded);
    const first = loaded.find((p) => !p.isDeleted);
    if (first) setView({ mode: 'page', pageId: first.id });
    setLockedEnvelope(null);
    notify('Coffre déverrouillé.');
  }, [lockedEnvelope, notify]);

  const handleSetVaultEncryption = useCallback(
    async (passphrase: string | null) => {
      const vaultBridge = typeof window !== 'undefined' ? window.atelierDesktop?.vault : undefined;
      if (!vaultBridge) {
        notify('Chiffrement disque disponible dans la version bureau.');
        return;
      }
      if (!passphrase) {
        vaultPassphraseRef.current = null;
        setVaultEncrypted(false);
        const res = await vaultBridge.saveAll({ pages: pagesRef.current, force: true });
        if (res.ok && res.mtimeMs !== undefined) vaultMtimeRef.current = res.mtimeMs;
        notify('Chiffrement du coffre désactivé.');
        return;
      }
      const env = await encryptJsonPayload({ version: 1, pages: pagesRef.current }, passphrase);
      const res = await vaultBridge.saveAll({ encryptedEnvelope: env, force: true });
      if (!res.ok) throw new Error(res.error || 'Impossible d’enregistrer le coffre chiffré.');
      if (res.mtimeMs !== undefined) vaultMtimeRef.current = res.mtimeMs;
      vaultPassphraseRef.current = passphrase;
      setVaultEncrypted(true);
      notify('Coffre chiffré avec AES-GCM-256.');
    },
    [notify]
  );

  const tocHeadings = useMemo(
    () => (activePage ? extractTocHeadings(activePage.blocks) : []),
    [activePage]
  );

  const splitPage = useMemo(
    () => (splitPageId ? pages.find((p) => p.id === splitPageId && !p.isDeleted) ?? null : null),
    [pages, splitPageId]
  );

  const paletteActions = useMemo<PaletteAction[]>(
    () => [
      { id: 'daily', label: 'Ouvrir la note du jour', hint: 'Ctrl+Shift+J', group: 'Quotidien', run: handleOpenDailyNote },
      { id: 'capture', label: 'Capture rapide', hint: 'Ctrl+Shift+Espace', group: 'Quotidien', run: () => setQuickCaptureOpen(true) },
      { id: 'upcoming', label: 'Échéances & export calendrier (.ics)', group: 'Organisation', run: () => setUpcomingOpen(true) },
      { id: 'new_page', label: 'Nouvelle page', group: 'Édition', run: () => createPage(null) },
      { id: 'focus', label: focusMode ? 'Quitter le mode focus' : 'Mode focus & Pomodoro', group: 'Productivité', run: handleToggleFocusMode },
      { id: 'toc', label: tocOpen ? 'Masquer la table des matières' : 'Afficher la table des matières', group: 'Navigation', run: () => setTocOpen((v) => !v) },
      { id: 'split', label: splitPageId ? 'Fermer la vue scindée' : 'Vue scindée (2 pages)', group: 'Navigation', run: () => setSplitPageId((curr) => (curr ? null : pages.find((p) => !p.isDeleted && p.id !== activePage?.id)?.id ?? activePage?.id ?? null)) },
      { id: 'graph', label: 'Ouvrir le graphe de connaissances', group: 'Navigation', run: () => setGraphOpen(true) },
      { id: 'semantic', label: 'Recherche sémantique locale', group: 'Recherche', run: () => setSemanticOpen(true) },
      { id: 'meeting', label: 'Compte rendu de réunion', group: 'IA locale', run: () => setMeetingOpen(true) },
      { id: 'flashcards', label: 'Flashcards & Quiz', group: 'Étude', run: () => setFlashcardsOpen(true) },
      { id: 'backup', label: 'Sauvegarde ZIP / Chiffrement coffre', group: 'Données', run: () => setImportExportOpen(true) },
      { id: 'theme', label: isDark ? 'Passer au thème clair' : 'Passer au thème sombre', group: 'Apparence', run: () => setIsDark((d) => !d) },
    ],
    [activePage?.id, createPage, focusMode, handleOpenDailyNote, handleToggleFocusMode, isDark, pages, splitPageId, tocOpen]
  );

  return (
    <div className="h-screen w-screen overflow-hidden flex bg-white dark:bg-[#191919] text-[#37352F] dark:text-[#D4D4D4]">
      <Sidebar
        pages={pages}
        activeMode={view.mode}
        activePageId={activePage?.id ?? ''}
        isDark={isDark}
        isOpen={sidebarOpen}
        aiSettings={aiSettings}
        aiConnection={aiConnection}
        trashCount={trashCount}
        onCloseMobile={() => {
          if (typeof window !== 'undefined' && window.innerWidth < 1024) {
            setSidebarOpen(false);
          }
        }}
        onGoHome={() => setView({ mode: 'home', pageId: '' })}
        onSelectPage={(pageId) => setView({ mode: 'page', pageId })}
        onCreatePage={createPage}
        onMovePage={handleMovePage}
        onToggleFavorite={toggleFavorite}
        onDeletePage={deletePage}
        onOpenSearch={() => setSearchOpen(true)}
        onOpenSemanticSearch={() => setSemanticOpen(true)}
        onOpenGraph={() => setGraphOpen(true)}
        onOpenAiPanel={() => setAiPanelOpen(true)}
        onOpenAiSettings={() => setAiSettingsOpen(true)}
        onOpenTrash={() => setTrashOpen(true)}
        onOpenImportExport={() => setImportExportOpen(true)}
        onToggleTheme={() => setIsDark((prev) => !prev)}
      />

      <main className="flex-1 min-w-0 flex flex-col overflow-hidden">
        <TopBar
          pages={pages}
          activeMode={view.mode}
          activePage={activePage}
          sidebarOpen={sidebarOpen}
          onToggleSidebar={() => setSidebarOpen((prev) => !prev)}
          onSelectPage={(pageId) => setView({ mode: 'page', pageId })}
          onOpenAiPanel={() => setAiPanelOpen((prev) => !prev)}
          onOpenVoiceModal={() => setVoiceOpen(true)}
          onOpenDocumentImport={() => setDocImportOpen(true)}
          onOpenMeetingMinutes={() => {
            setMeetingInitialTranscript('');
            setMeetingOpen(true);
          }}
          onOpenFlashcards={() => setFlashcardsOpen(true)}
          onOpenWebClipper={() => setWebClipOpen(true)}
          onOpenVersionHistory={() => setVersionHistoryOpen(true)}
          onOpenCommandPalette={() => setCommandPaletteOpen(true)}
          onToggleToc={() => setTocOpen((v) => !v)}
          tocOpen={tocOpen}
          onToggleSplitView={() =>
            setSplitPageId((curr) =>
              curr ? null : pages.find((p) => !p.isDeleted && p.id !== activePage?.id)?.id ?? activePage?.id ?? null
            )
          }
          splitViewOpen={Boolean(splitPageId)}
          onSaveAsTemplate={handleSaveAsTemplate}
          focusMode={focusMode}
          onToggleFocusMode={handleToggleFocusMode}
          onToggleFavorite={toggleFavorite}
          onUpdatePage={updatePage}
          onDuplicatePage={duplicatePage}
          onExportMarkdown={handleExportMarkdown}
          onExportHtml={handleExportHtml}
          onExportPdf={handleExportPdf}
          onExportDocx={handleExportDocx}
          onDeletePage={deletePage}
        />

        {syncConflict && (
          <ConflictBanner
            conflict={syncConflict}
            onKeepLocal={() => {
              const vaultBridge = typeof window !== 'undefined' ? window.atelierDesktop?.vault : undefined;
              if (vaultBridge) {
                void vaultBridge.saveAll({ pages: pagesRef.current, force: true }).then((res) => {
                  if (res.ok && res.mtimeMs !== undefined) vaultMtimeRef.current = res.mtimeMs;
                });
              }
              setSyncConflict(null);
              notify('Votre version locale a été conservée.');
            }}
            onLoadExternal={() => {
              setPages(syncConflict.externalPages);
              vaultMtimeRef.current = syncConflict.externalMtimeMs;
              setSyncConflict(null);
              notify('Version du disque chargée.');
            }}
            onMergeBoth={() => {
              const merged = mergePagesWithConflictCopies(pagesRef.current, syncConflict.externalPages);
              setPages(merged);
              vaultMtimeRef.current = syncConflict.externalMtimeMs;
              setSyncConflict(null);
              notify('Versions fusionnées sans perte.');
            }}
          />
        )}

        {view.mode === 'home' || !activePage ? (
          <HomeView
            pages={pages}
            aiSettings={aiSettings}
            aiConnection={aiConnection}
            dueFlashcardsCount={dueFlashcardsSummary.dueCount}
            customTemplates={customTemplates}
            onOpenFlashcardsReview={() => {
              const targetId = dueFlashcardsSummary.pageIdsWithDue[0] ?? activePage?.id;
              if (targetId) {
                setView({ mode: 'page', pageId: targetId });
                setFlashcardsOpen(true);
              }
            }}
            onOpenDailyNote={handleOpenDailyNote}
            onOpenUpcoming={() => setUpcomingOpen(true)}
            onUseCustomTemplate={handleUseCustomTemplate}
            onDeleteCustomTemplate={handleDeleteCustomTemplate}
            onSelectPage={(pageId) => setView({ mode: 'page', pageId })}
            onCreatePage={() => createPage(null)}
            onCreateFromTemplate={createFromTemplate}
            onToggleTodo={toggleTodoOnPage}
            onOpenAiPanel={() => setAiPanelOpen(true)}
            onOpenAiSettings={() => setAiSettingsOpen(true)}
          />
        ) : (
          <div className="flex-1 min-h-0 flex overflow-hidden">
            <div className="flex-1 min-w-0 flex overflow-hidden">
              <BlockEditor
                page={activePage}
                allPages={pages}
                aiSettings={aiSettings}
                isDark={isDark}
                onUpdatePage={updatePage}
                onSyncedBlockChange={handleSyncedBlockChange}
                onSelectPage={(pageId) => setView({ mode: 'page', pageId })}
                onCreatePageWithTitle={(title) => {
                  const now = Date.now();
                  const newPage: Page = {
                    id: createId('page'),
                    parentId: null,
                    title,
                    icon: '📄',
                    cover: null,
                    font: 'sans',
                    fullWidth: false,
                    smallText: false,
                    locked: false,
                    isFavorite: false,
                    isDeleted: false,
                    createdAt: now,
                    updatedAt: now,
                    blocks: [{ id: createId('blk'), type: 'paragraph', content: '' }],
                  };
                  setPages((prev) => [...prev, newPage]);
                  setView({ mode: 'page', pageId: newPage.id });
                  notify(`Page « ${title} » créée.`);
                }}
                onOpenAiSettings={() => setAiSettingsOpen(true)}
                onOpenVoiceModal={() => setVoiceOpen(true)}
                onOpenDocumentImport={() => setDocImportOpen(true)}
                onOpenMeetingMinutes={() => {
                  setMeetingInitialTranscript('');
                  setMeetingOpen(true);
                }}
                onOpenFlashcards={() => setFlashcardsOpen(true)}
                onOpenWebClipper={() => setWebClipOpen(true)}
                onOpenGraph={() => setGraphOpen(true)}
                onOpenSemanticSearch={() => setSemanticOpen(true)}
                onRecognizeHandwriting={(blockId, data) => setHandwritingTarget({ blockId, data })}
                onBeforeAiApply={() => {
                  if (activePage) void savePageSnapshot(activePage, 'ai');
                }}
                onAskAiWithPrompt={(prompt) => {
                  setQueuedAiPrompt(prompt);
                  setAiPanelOpen(true);
                }}
                onNotify={notify}
              />
            </div>

            {splitPage && (
              <div className="hidden md:flex flex-1 min-w-0 flex-col overflow-hidden border-l border-[#37352F]/12 dark:border-white/12">
                <div className="h-9 px-3 flex items-center justify-between gap-2 border-b border-[#37352F]/8 dark:border-white/8 bg-[#FAFAF9] dark:bg-[#202020] shrink-0">
                  <select
                    aria-label="Page affichée en vue scindée"
                    value={splitPage.id}
                    onChange={(e) => setSplitPageId(e.target.value)}
                    className="min-w-0 flex-1 bg-transparent text-xs font-medium outline-none truncate"
                  >
                    {pages
                      .filter((p) => !p.isDeleted)
                      .map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.icon} {p.title || 'Sans titre'}
                        </option>
                      ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => setSplitPageId(null)}
                    aria-label="Fermer la vue scindée"
                    className="text-xs px-2 py-0.5 rounded hover:bg-[#37352F]/10 dark:hover:bg-white/10"
                  >
                    Fermer
                  </button>
                </div>
                <BlockEditor
                  page={splitPage}
                  allPages={pages}
                  aiSettings={aiSettings}
                  isDark={isDark}
                  onUpdatePage={updatePage}
                  onSyncedBlockChange={handleSyncedBlockChange}
                  onSelectPage={(pageId) => setSplitPageId(pageId)}
                  onCreatePageWithTitle={(title) => {
                    const now = Date.now();
                    const newPage: Page = {
                      id: createId('page'),
                      parentId: null,
                      title,
                      icon: '📄',
                      cover: null,
                      font: 'sans',
                      fullWidth: false,
                      smallText: false,
                      locked: false,
                      isFavorite: false,
                      isDeleted: false,
                      createdAt: now,
                      updatedAt: now,
                      blocks: [{ id: createId('blk'), type: 'paragraph', content: '' }],
                    };
                    setPages((prev) => [...prev, newPage]);
                    setSplitPageId(newPage.id);
                  }}
                  onOpenAiSettings={() => setAiSettingsOpen(true)}
                  onAskAiWithPrompt={(prompt) => {
                    setQueuedAiPrompt(prompt);
                    setAiPanelOpen(true);
                  }}
                  onNotify={notify}
                />
              </div>
            )}
          </div>
        )}
      </main>

      <AiPanel
        isOpen={aiPanelOpen}
        activePage={view.mode === 'page' ? activePage : null}
        pages={pages}
        settings={aiSettings}
        connection={aiConnection}
        queuedPrompt={queuedAiPrompt}
        onConsumeQueuedPrompt={() => setQueuedAiPrompt(null)}
        onClose={() => setAiPanelOpen(false)}
        onOpenSettings={() => setAiSettingsOpen(true)}
        onInsertIntoPage={handleInsertMarkdownIntoActivePage}
        onApplyBlocks={(nextBlocks, summary) => {
          if (!activePage) return;
          void savePageSnapshot(activePage, 'ai');
          updatePage(activePage.id, { blocks: nextBlocks });
          notify(`Blocs mis à jour : ${summary}`);
        }}
        onCreatePageFromAi={handleCreatePageFromAi}
        onNotify={notify}
      />

      <AiSettingsModal
        isOpen={aiSettingsOpen}
        settings={aiSettings}
        connection={aiConnection}
        onClose={() => setAiSettingsOpen(false)}
        onSave={handleSaveAiSettings}
        onTestConnection={handleTestConnection}
      />

      <SearchModal
        isOpen={searchOpen}
        pages={pages}
        isDark={isDark}
        onClose={() => setSearchOpen(false)}
        onSelectPage={(pageId) => setView({ mode: 'page', pageId })}
        onCreatePage={() => createPage(null)}
        onOpenAiPanel={() => setAiPanelOpen(true)}
        onOpenAiSettings={() => setAiSettingsOpen(true)}
        onOpenTrash={() => setTrashOpen(true)}
        onToggleTheme={() => setIsDark((prev) => !prev)}
      />

      <TrashModal
        isOpen={trashOpen}
        pages={pages}
        onClose={() => setTrashOpen(false)}
        onRestore={restorePage}
        onDeleteForever={deleteForever}
        onEmptyTrash={emptyTrash}
      />

      <ImportExportModal
        isOpen={importExportOpen}
        activePage={view.mode === 'page' ? activePage : null}
        pages={pages}
        onClose={() => setImportExportOpen(false)}
        onExportActiveMarkdown={handleExportMarkdown}
        onExportActiveHtml={handleExportHtml}
        onExportActivePdf={handleExportPdf}
        onExportActiveDocx={handleExportDocx}
        onExportJson={handleExportJson}
        onImportMarkdown={handleImportMarkdown}
        onImportJson={handleImportJson}
        onOpenDocumentImport={() => setDocImportOpen(true)}
        onNotify={notify}
        vaultEncrypted={vaultEncrypted}
        onSetVaultEncryption={handleSetVaultEncryption}
        onRestoreBackupPages={(restored) => {
          setPages(restored);
          const first = restored.find((p) => !p.isDeleted);
          if (first) setView({ mode: 'page', pageId: first.id });
        }}
      />

      <DocumentImportModal
        isOpen={docImportOpen}
        activePage={view.mode === 'page' ? activePage : null}
        aiSettings={aiSettings}
        onClose={() => setDocImportOpen(false)}
        onOpenAiSettings={() => setAiSettingsOpen(true)}
        onInsertIntoActivePage={(blocksToInsert, summary) => {
          if (!activePage) return;
          updatePage(activePage.id, { blocks: [...activePage.blocks, ...blocksToInsert] });
          notify(`Document inséré : ${summary}.`);
        }}
        onCreateNewPage={(title, icon, blocksToInsert) => {
          const now = Date.now();
          const newPage: Page = {
            id: createId('page'),
            parentId: null,
            title,
            icon,
            cover: null,
            font: 'sans',
            fullWidth: blocksToInsert.some((b) => b.type === 'drawing'),
            smallText: false,
            locked: false,
            isFavorite: false,
            isDeleted: false,
            createdAt: now,
            updatedAt: now,
            blocks:
              blocksToInsert.length > 0
                ? blocksToInsert
                : [{ id: createId('blk'), type: 'paragraph', content: '' }],
          };
          setPages((prev) => [...prev, newPage]);
          setView({ mode: 'page', pageId: newPage.id });
          notify(`Page « ${title} » créée depuis le document.`);
        }}
      />

      <VoiceTranscriptionModal
        isOpen={voiceOpen}
        activePage={view.mode === 'page' ? activePage : null}
        aiSettings={aiSettings}
        onClose={() => setVoiceOpen(false)}
        onOpenAiSettings={() => setAiSettingsOpen(true)}
        onInsertPlainText={(text) => {
          if (!activePage) return;
          const blocks = parseSimpleMarkdownToBlocks(text);
          updatePage(activePage.id, { blocks: [...activePage.blocks, ...blocks] });
          notify('Transcription insérée dans la page.');
        }}
        onApplyStructuredBlocks={(nextBlocks, summary) => {
          if (!activePage) return;
          updatePage(activePage.id, { blocks: nextBlocks });
          notify(`Transcription structurée : ${summary}`);
        }}
        onCreateMeetingMinutes={(text) => {
          setMeetingInitialTranscript(text);
          setMeetingOpen(true);
        }}
      />

      <SemanticSearchModal
        isOpen={semanticOpen}
        pages={pages}
        aiSettings={aiSettings}
        onClose={() => setSemanticOpen(false)}
        onSelectPage={(pageId) => setView({ mode: 'page', pageId })}
        onOpenAiSettings={() => setAiSettingsOpen(true)}
      />

      <KnowledgeGraphModal
        isOpen={graphOpen}
        pages={pages}
        activePageId={view.mode === 'page' ? activePage?.id : undefined}
        onClose={() => setGraphOpen(false)}
        onSelectPage={(pageId) => setView({ mode: 'page', pageId })}
      />

      <MeetingMinutesModal
        isOpen={meetingOpen}
        activePage={view.mode === 'page' ? activePage : null}
        aiSettings={aiSettings}
        initialTranscript={meetingInitialTranscript}
        onClose={() => setMeetingOpen(false)}
        onOpenAiSettings={() => setAiSettingsOpen(true)}
        onCreatePage={(title, icon, blocksToInsert) => {
          const now = Date.now();
          const newPage: Page = {
            id: createId('page'),
            parentId: null,
            title,
            icon,
            cover: null,
            font: 'sans',
            fullWidth: false,
            smallText: false,
            locked: false,
            isFavorite: false,
            isDeleted: false,
            createdAt: now,
            updatedAt: now,
            blocks: blocksToInsert,
          };
          setPages((prev) => [...prev, newPage]);
          setView({ mode: 'page', pageId: newPage.id });
          notify(`Compte rendu « ${title} » créé.`);
        }}
        onInsertIntoActivePage={(blocksToInsert) => {
          if (!activePage) return;
          updatePage(activePage.id, { blocks: [...activePage.blocks, ...blocksToInsert] });
          notify('Compte rendu inséré dans la page.');
        }}
      />

      {activePage && (
        <FlashcardsModal
          isOpen={flashcardsOpen}
          page={activePage}
          aiSettings={aiSettings}
          onClose={() => {
            setFlashcardsOpen(false);
            setFlashcardRefreshTick((t) => t + 1);
          }}
        />
      )}

      {activePage && (
        <VersionHistoryModal
          isOpen={versionHistoryOpen}
          page={activePage}
          onClose={() => setVersionHistoryOpen(false)}
          onRestore={handleRestoreSnapshot}
        />
      )}

      <FocusTimerBar
        focusMode={focusMode}
        onExitFocusMode={() => setFocusMode(false)}
        onNotify={notify}
      />

      <WebClipperModal
        isOpen={webClipOpen}
        hasActivePage={Boolean(view.mode === 'page' && activePage)}
        onClose={() => setWebClipOpen(false)}
        onInsert={({ destination, title, blocks: clippedBlocks }) => {
          if (destination === 'active_page' && activePage) {
            updatePage(activePage.id, { blocks: [...activePage.blocks, ...clippedBlocks] });
            notify(`Extrait web inséré (${clippedBlocks.length} blocs).`);
            return;
          }
          const now = Date.now();
          const newPage: Page = {
            id: createId('page'),
            parentId: null,
            title,
            icon: '🌐',
            cover: null,
            font: 'sans',
            fullWidth: false,
            smallText: false,
            locked: false,
            isFavorite: false,
            isDeleted: false,
            createdAt: now,
            updatedAt: now,
            blocks: clippedBlocks,
          };
          setPages((prev) => [...prev, newPage]);
          setView({ mode: 'page', pageId: newPage.id });
          notify(`Page « ${title} » créée depuis le web.`);
        }}
      />

      <HandwritingOcrModal
        isOpen={handwritingTarget !== null}
        drawingData={handwritingTarget?.data ?? null}
        onClose={() => setHandwritingTarget(null)}
        onInsertResult={(content, mode) => {
          if (!activePage || !handwritingTarget) return;
          const idx = activePage.blocks.findIndex((b) => b.id === handwritingTarget.blockId);
          const newBlock =
            mode === 'latex'
              ? { id: createId('blk'), type: 'math' as const, content, latex: content }
              : { id: createId('blk'), type: 'paragraph' as const, content };
          const next = [...activePage.blocks];
          if (idx === -1) next.push(newBlock);
          else next.splice(idx + 1, 0, newBlock);
          updatePage(activePage.id, { blocks: next });
          notify(mode === 'latex' ? 'Formule LaTeX rendue insérée.' : 'Texte manuscrit inséré.');
        }}
      />

      {tocOpen && view.mode === 'page' && activePage && (
        <TocPanel
          headings={tocHeadings}
          foldedIds={activePage.foldedHeadingIds ?? []}
          onClose={() => setTocOpen(false)}
          onJump={(blockId) => {
            document.getElementById(`block-${blockId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }}
        />
      )}

      <QuickCaptureModal
        open={quickCaptureOpen}
        onClose={() => setQuickCaptureOpen(false)}
        onCapture={handleQuickCapture}
      />

      <CommandPaletteModal
        open={commandPaletteOpen}
        pages={pages}
        actions={paletteActions}
        onClose={() => setCommandPaletteOpen(false)}
        onSelectPage={(pageId) => setView({ mode: 'page', pageId })}
      />

      <UpcomingModal
        open={upcomingOpen}
        pages={pages}
        onClose={() => setUpcomingOpen(false)}
        onOpenPage={(pageId) => setView({ mode: 'page', pageId })}
      />

      {lockedEnvelope && (
        <VaultLockOverlay
          onUnlock={handleUnlockVault}
          onResetVault={() => {
            void window.atelierDesktop?.vault?.clearFolder().then(() => {
              setLockedEnvelope(null);
              setVaultEncrypted(false);
              notify('Dossier de coffre détaché.');
            });
          }}
        />
      )}

      {/* Notification discrète */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-lg bg-[#37352F] dark:bg-white text-white dark:text-[#191919] text-xs font-medium shadow-lg"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
