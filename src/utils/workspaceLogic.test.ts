import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildBreadcrumbs,
  buildChatEndpoint,
  buildModelsEndpoint,
  countWordsInPage,
  detectMarkdownShortcut,
  escapeHtml,
  extractAllTodos,
  filterSlashCommands,
  getDescendantIds,
  normalizeBaseUrl,
  parseSimpleMarkdownToBlocks,
  sanitizeInlineHtml,
  searchPages,
  stripHtml,
} from './workspaceLogic';
import type { AISettings, Page, SlashCommandItem } from '../types';

function makePage(partial: Partial<Page> & { id: string; title: string }): Page {
  return {
    parentId: null,
    icon: '📄',
    cover: null,
    font: 'sans',
    fullWidth: false,
    smallText: false,
    locked: false,
    isFavorite: false,
    isDeleted: false,
    createdAt: 1000,
    updatedAt: 2000,
    blocks: [],
    ...partial,
  };
}

test('normalizeBaseUrl trims trailing slashes', () => {
  assert.equal(normalizeBaseUrl('http://localhost:11434/// '), 'http://localhost:11434');
});

test('buildChatEndpoint and buildModelsEndpoint handle Ollama and LM Studio', () => {
  const ollama: AISettings = {
    provider: 'ollama',
    baseUrl: 'http://localhost:11434/',
    model: 'gpt-oss:20b',
    apiKey: '',
    temperature: 0.4,
    maxTokens: 2048,
    stream: true,
    systemPrompt: '',
  };
  assert.equal(buildChatEndpoint(ollama), 'http://localhost:11434/api/chat');
  assert.equal(buildModelsEndpoint(ollama), 'http://localhost:11434/api/tags');

  const lmstudio: AISettings = {
    ...ollama,
    provider: 'lmstudio',
    baseUrl: 'http://localhost:1234/v1',
    model: 'openai/gpt-oss-20b',
  };
  assert.equal(buildChatEndpoint(lmstudio), 'http://localhost:1234/v1/chat/completions');
  assert.equal(buildModelsEndpoint(lmstudio), 'http://localhost:1234/v1/models');
});

test('buildBreadcrumbs resolves nested parent chains safely', () => {
  const pages = [
    makePage({ id: 'p1', title: 'Racine' }),
    makePage({ id: 'p2', title: 'Projet', parentId: 'p1' }),
    makePage({ id: 'p3', title: 'Notes', parentId: 'p2' }),
  ];
  const chain = buildBreadcrumbs(pages, 'p3');
  assert.deepEqual(
    chain.map((p) => p.title),
    ['Racine', 'Projet', 'Notes']
  );
  assert.deepEqual(getDescendantIds(pages, 'p1'), ['p2', 'p3']);
});

test('detectMarkdownShortcut recognizes headings, lists, todos, quotes, divider, code', () => {
  assert.deepEqual(detectMarkdownShortcut('# '), { type: 'h1', content: '' });
  assert.deepEqual(detectMarkdownShortcut('## '), { type: 'h2', content: '' });
  assert.deepEqual(detectMarkdownShortcut('- '), { type: 'bullet', content: '' });
  assert.deepEqual(detectMarkdownShortcut('1. '), { type: 'numbered', content: '' });
  assert.deepEqual(detectMarkdownShortcut('[] '), { type: 'todo', content: '', checked: false });
  assert.deepEqual(detectMarkdownShortcut('[x] '), { type: 'todo', content: '', checked: true });
  assert.deepEqual(detectMarkdownShortcut('> '), { type: 'quote', content: '' });
  assert.deepEqual(detectMarkdownShortcut('---'), { type: 'divider', content: '' });
  assert.deepEqual(detectMarkdownShortcut('```'), { type: 'code', content: '' });
  assert.equal(detectMarkdownShortcut('bonjour'), null);
});

test('parseSimpleMarkdownToBlocks converts markdown to native blocks', () => {
  const md = [
    '# Titre principal',
    '',
    'Un paragraphe simple.',
    '',
    '- [ ] Tâche à faire',
    '- [x] Tâche terminée',
    '- Élément de liste',
    '1. Première étape',
    '> Une citation',
    '```bash',
    'ollama run gpt-oss:20b',
    '```',
  ].join('\n');

  const blocks = parseSimpleMarkdownToBlocks(md);
  assert.deepEqual(
    blocks.map((b) => b.type),
    ['h1', 'paragraph', 'todo', 'todo', 'bullet', 'numbered', 'quote', 'code']
  );
  assert.equal(blocks[2].checked, false);
  assert.equal(blocks[3].checked, true);
  assert.equal(blocks[7].language, 'bash');
  assert.equal(blocks[7].content, 'ollama run gpt-oss:20b');
});

test('searchPages prioritizes title matches and ignores deleted pages', () => {
  const pages = [
    makePage({
      id: '1',
      title: 'Guide local',
      blocks: [{ id: 'b1', type: 'paragraph', content: 'Installation sur ordinateur' }],
    }),
    makePage({
      id: '2',
      title: 'Notes diverses',
      blocks: [{ id: 'b2', type: 'paragraph', content: 'Voir le guide de lancement' }],
    }),
    makePage({
      id: '3',
      title: 'Guide supprimé',
      isDeleted: true,
    }),
  ];

  const results = searchPages(pages, 'guide');
  assert.deepEqual(
    results.map((r) => r.page.id),
    ['1', '2']
  );
});

test('extractAllTodos and countWordsInPage return accurate figures', () => {
  const page = makePage({
    id: 'p1',
    title: 'Plan de semaine',
    blocks: [
      { id: 'b1', type: 'todo', content: 'Installer GPT OSS 20B', checked: false },
      { id: 'b2', type: 'todo', content: 'Tester Ollama', checked: true },
    ],
  });
  const todos = extractAllTodos([page]);
  assert.equal(todos.length, 2);
  assert.equal(todos[0].checked, false);
  assert.equal(todos[1].checked, true);
  assert.ok(countWordsInPage(page) >= 8);
});

test('filterSlashCommands matches French labels and keywords', () => {
  const cmds: SlashCommandItem[] = [
    {
      id: 'ai-sum',
      group: 'ai',
      label: 'Résumer',
      description: 'Créer une synthèse claire',
      keywords: ['ia', 'gpt', 'synthese'],
      aiAction: 'summarize',
    },
    {
      id: 'h2',
      group: 'basic',
      label: 'Titre 2',
      description: 'Section moyenne',
      keywords: ['h2', 'heading'],
      blockType: 'h2',
    },
  ];
  assert.equal(filterSlashCommands(cmds, 'gpt').length, 1);
  assert.equal(filterSlashCommands(cmds, 'h2')[0].id, 'h2');
});

test('sanitizeInlineHtml strips scripts, event handlers and unsafe links', () => {
  const dirty =
    '<img src=x onerror=alert(1)><script>alert(2)</script><strong>Ok</strong> <a href="javascript:alert(3)">bad</a> <a href="https://example.com">bon</a>';
  const clean = sanitizeInlineHtml(dirty);
  assert.equal(clean.includes('<script'), false);
  assert.equal(clean.includes('onerror'), false);
  assert.equal(clean.includes('javascript:'), false);
  assert.ok(clean.includes('<strong>Ok</strong>'));
  assert.ok(clean.includes('<a href="https://example.com" target="_blank" rel="noopener noreferrer">bon</a>'));
  assert.equal(escapeHtml('<a&"b">'), '&lt;a&amp;&quot;b&quot;&gt;');
});

test('stripHtml decodes &amp; last to avoid double-unescaping', () => {
  assert.equal(stripHtml('&amp;lt;script&amp;gt;'), '&lt;script&gt;');
});

test('parseSimpleMarkdownToBlocks strips unsafe HTML tags outside code blocks', () => {
  const blocks = parseSimpleMarkdownToBlocks('<script>x()</script>Bonjour <strong>ok</strong>');
  assert.equal(blocks.length, 1);
  assert.equal(blocks[0].content.includes('<script'), false);
  assert.ok(blocks[0].content.includes('<strong>ok</strong>'));
});
