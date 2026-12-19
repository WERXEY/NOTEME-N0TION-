/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useState } from 'react';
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
import { FlashcardsModal } from './features/flashcards';
import { WebClipperModal } from './features/web-clipper';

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
    const initial = loadInitialPages().find((p) => !p.isDeleted);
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
  const [handwritingTarget, setHandwritingTarget] = useState<{
    blockId: string;
    data: DrawingData;
  } | null>(null);
  const [queuedAiPrompt, setQueuedAiPrompt] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const notify = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 2800);
  }, []);

  // Persistance locale automatique
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_PAGES_KEY, JSON.stringify(pages));
    } catch {
      // ignore quota errors
    }
  }, [pages]);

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

  // Raccourcis clavier globaux : Ctrl+K (recherche), Ctrl+J (GPT OSS)
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'j') {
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
      const clone: Page = {
        ...JSON.parse(JSON.stringify(orig)),
        id: createId('page'),
        title: `${orig.title || 'Sans titre'} (copie)`,
        isFavorite: false,
        createdAt: now,
        updatedAt: now,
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
    setPages((prev) => prev.filter((p) => p.id !== pageId));
  }, []);

  const emptyTrash = useCallback(() => {
    setPages((prev) => prev.filter((p) => !p.isDeleted));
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
      const sanitized = importedPages.map((p) => ({
        ...p,
        blocks: Array.isArray(p.blocks)
          ? p.blocks.map((b) =>
              b.type === 'code'
                ? b
                : { ...b, content: sanitizeInlineHtml(String(b.content ?? '')) }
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
          onToggleFavorite={toggleFavorite}
          onUpdatePage={updatePage}
          onDuplicatePage={duplicatePage}
          onExportMarkdown={handleExportMarkdown}
          onDeletePage={deletePage}
        />

        {view.mode === 'home' || !activePage ? (
          <HomeView
            pages={pages}
            aiSettings={aiSettings}
            aiConnection={aiConnection}
            onSelectPage={(pageId) => setView({ mode: 'page', pageId })}
            onCreatePage={() => createPage(null)}
            onCreateFromTemplate={createFromTemplate}
            onToggleTodo={toggleTodoOnPage}
            onOpenAiPanel={() => setAiPanelOpen(true)}
            onOpenAiSettings={() => setAiSettingsOpen(true)}
          />
        ) : (
          <BlockEditor
            page={activePage}
            allPages={pages}
            aiSettings={aiSettings}
            onUpdatePage={updatePage}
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
            onAskAiWithPrompt={(prompt) => {
              setQueuedAiPrompt(prompt);
              setAiPanelOpen(true);
            }}
            onNotify={notify}
          />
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
        onExportJson={handleExportJson}
        onImportMarkdown={handleImportMarkdown}
        onImportJson={handleImportJson}
        onOpenDocumentImport={() => setDocImportOpen(true)}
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
          onClose={() => setFlashcardsOpen(false)}
        />
      )}

      <WebClipperModal
        isOpen={webClipOpen}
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
              ? { id: createId('blk'), type: 'code' as const, language: 'latex', content }
              : { id: createId('blk'), type: 'paragraph' as const, content };
          const next = [...activePage.blocks];
          if (idx === -1) next.push(newBlock);
          else next.splice(idx + 1, 0, newBlock);
          updatePage(activePage.id, { blocks: next });
          notify(mode === 'latex' ? 'Formule LaTeX insérée.' : 'Texte manuscrit inséré.');
        }}
      />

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
