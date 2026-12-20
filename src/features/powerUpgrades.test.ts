import test from 'node:test';
import assert from 'node:assert/strict';
import type { Page } from '../types';
import {
  blockNodeToBlocks,
  extractJsonObject,
  validateAiBlockResponse,
} from './ai-blocks';
import {
  decryptJsonPayload,
  encryptJsonPayload,
  isEncryptedEnvelope,
} from './vault-security/cryptoLogic';
import {
  buildDailyBackupFileName,
  buildWorkspaceBackupZip,
  extractPagesFromBackupZip,
  selectBackupsToPrune,
} from './vault-security/backupLogic';
import {
  computePagesFingerprint,
  mergePagesWithConflictCopies,
  shouldTriggerConflict,
} from './vault-security/conflictLogic';
import {
  computeHiddenBlockIds,
  extractTocHeadings,
} from './workspace-power/tocLogic';
import {
  appendQuickCaptureBlock,
  buildDailyNotePage,
  ensureJournalFolder,
  findDailyNote,
  formatIsoDate,
} from './workspace-power/dailyNotesLogic';
import {
  createTemplateFromPage,
  instantiateCustomTemplate,
  listSyncedBlockGroups,
  propagateSyncedBlockUpdate,
} from './workspace-power/templatesAndSyncLogic';
import {
  buildIcsCalendar,
  collectUpcomingItems,
} from './workspace-power/upcomingAndIcsLogic';
import {
  computeRelationProgress,
  indexAllDatabaseRows,
  toggleDatabaseRowLink,
} from './workspace-power/databaseRelationsLogic';
import { computeWorkspaceStats } from './workspace-power/writingStatsLogic';

function makePage(overrides: Partial<Page> = {}): Page {
  const now = Date.now();
  return {
    id: overrides.id ?? 'page_1',
    parentId: overrides.parentId ?? null,
    title: overrides.title ?? 'Page Test',
    icon: overrides.icon ?? '📄',
    cover: null,
    font: 'sans',
    fullWidth: false,
    smallText: false,
    locked: false,
    isFavorite: false,
    isDeleted: false,
    createdAt: overrides.createdAt ?? now,
    updatedAt: overrides.updatedAt ?? now,
    tags: overrides.tags ?? [],
    blocks: overrides.blocks ?? [{ id: 'b1', type: 'paragraph', content: 'Bonjour monde' }],
    ...overrides,
  };
}

test('ai-blocks handles double-stringified JSON, aliases, plain strings, arrays, and new block types', () => {
  const doubleStringified = JSON.stringify(
    JSON.stringify({ type: 'math', content: 'E = mc^2', props: { latex: 'E = mc^2' } })
  );
  const res1 = validateAiBlockResponse({
    summary: 'Double string',
    actions: [{ tool: 'add_block', block: doubleStringified, position: 'end' }],
  });
  assert.equal(res1.ok, true);
  if (res1.ok && res1.value.actions[0].tool === 'insert_block') {
    assert.equal(res1.value.actions[0].block.type, 'math');
    const [blk] = blockNodeToBlocks(res1.value.actions[0].block);
    assert.equal(blk.latex, 'E = mc^2');
  }

  const res2 = validateAiBlockResponse({
    summary: 'Aliases and plain string',
    actions: [
      { tool: 'create_block', block: 'Paragraphe brut' },
      { tool: 'edit_block', blockId: 'b1', patch: { content: 'Modifié' } },
      { tool: 'remove_block', blockId: 'b2' },
      {
        tool: 'insert_block',
        block: [
          { type: 'mermaid', content: 'graph TD; A-->B;' },
          { type: 'synced', content: 'Bloc partagé', props: { syncedGroupId: 'grp1' } },
        ],
      },
    ],
  });
  assert.equal(res2.ok, true);
  if (res2.ok) {
    assert.equal(res2.value.actions.length, 5);
    assert.equal(res2.value.actions[0].tool, 'insert_block');
    assert.equal(res2.value.actions[1].tool, 'update_block');
    assert.equal(res2.value.actions[2].tool, 'delete_block');
    assert.equal(res2.value.actions[3].tool, 'insert_block');
    assert.equal(res2.value.actions[4].tool, 'insert_block');
  }

  assert.equal(extractJsonObject('[{"tool":"delete_block","blockId":"x"}]'), '[{"tool":"delete_block","blockId":"x"}]');
});

test('cryptoLogic encrypts/decrypts roundtrip and rejects wrong passphrase', async () => {
  const payload = { pages: [makePage({ title: 'Secret' })] };
  const envelope = await encryptJsonPayload(payload, 'MonSuperMotDePasse!');
  assert.equal(isEncryptedEnvelope(envelope), true);
  assert.equal(isEncryptedEnvelope(payload), false);

  const decrypted = await decryptJsonPayload<typeof payload>(envelope, 'MonSuperMotDePasse!');
  assert.equal(decrypted.pages[0].title, 'Secret');

  await assert.rejects(
    () => decryptJsonPayload(envelope, 'MauvaisMotDePasse'),
    /Mot de passe incorrect/
  );
  await assert.rejects(() => encryptJsonPayload(payload, '12'), /4 caractères/);
});

test('backupLogic creates/extracts zip and prunes old backups keeping newest N', async () => {
  const pages = [makePage({ id: 'p1', title: 'Note Alpha' }), makePage({ id: 'p2', title: 'Note Suppr', isDeleted: true })];
  const bytes = await buildWorkspaceBackupZip(pages);
  const extracted = await extractPagesFromBackupZip(bytes);
  assert.equal(extracted.length, 2);
  assert.equal(extracted[0].title, 'Note Alpha');

  assert.equal(
    buildDailyBackupFileName(new Date('2026-03-05T10:00:00Z')),
    'atelier-backup-2026-03-05.zip'
  );

  const names = [
    'atelier-backup-2026-01-01.zip',
    'atelier-backup-2026-01-03.zip',
    'atelier-backup-2026-01-02.zip',
    'atelier-backup-2026-01-04.zip',
    'unrelated.txt',
  ];
  const pruned = selectBackupsToPrune(names, 2);
  assert.deepEqual(pruned, [
    'atelier-backup-2026-01-02.zip',
    'atelier-backup-2026-01-01.zip',
  ]);
});

test('conflictLogic detects divergent edits and merges non-destructively', () => {
  const base = [makePage({ id: 'p1', title: 'V1', updatedAt: 100 })];
  const baseFp = computePagesFingerprint(base);

  const localSame = [makePage({ id: 'p1', title: 'V1', updatedAt: 100 })];
  const extChanged = [makePage({ id: 'p1', title: 'V2-ext', updatedAt: 200 })];
  assert.equal(
    shouldTriggerConflict({ lastSavedFingerprint: baseFp, localPages: localSame, externalPages: extChanged }),
    false
  );

  const localChanged = [makePage({ id: 'p1', title: 'V2-local', updatedAt: 150 })];
  assert.equal(
    shouldTriggerConflict({ lastSavedFingerprint: baseFp, localPages: localChanged, externalPages: extChanged }),
    true
  );

  const merged = mergePagesWithConflictCopies(localChanged, [
    ...extChanged,
    makePage({ id: 'p-only-ext', title: 'Nouvelle Externe' }),
  ]);
  assert.equal(merged.length, 3);
  assert.ok(merged.some((p) => p.title === 'V2-local'));
  assert.ok(merged.some((p) => p.title === 'V2-ext (Copie conflit)'));
  assert.ok(merged.some((p) => p.title === 'Nouvelle Externe'));
});

test('tocLogic extracts headings and computes folded hidden block IDs cleanly', () => {
  const blocks = [
    { id: 'h1', type: 'h1' as const, content: '<b>Chapitre 1</b>' },
    { id: 'p1', type: 'paragraph' as const, content: 'Intro' },
    { id: 'h2', type: 'h2' as const, content: 'Section 1.1' },
    { id: 'p2', type: 'paragraph' as const, content: 'Détail' },
    { id: 'h1b', type: 'h1' as const, content: 'Chapitre 2' },
    { id: 'p3', type: 'paragraph' as const, content: 'Fin' },
  ];
  const headings = extractTocHeadings(blocks);
  assert.equal(headings.length, 3);
  assert.equal(headings[0].text, 'Chapitre 1');

  const hiddenByH2 = computeHiddenBlockIds(blocks, ['h2']);
  assert.deepEqual([...hiddenByH2], ['p2']);

  const hiddenByH1 = computeHiddenBlockIds(blocks, ['h1']);
  assert.deepEqual([...hiddenByH1], ['p1', 'h2', 'p2']);
});

test('dailyNotesLogic ensures Journal folder, builds daily note, and appends quick captures', () => {
  const { folder, created } = ensureJournalFolder([]);
  assert.equal(created, true);
  assert.equal(folder.title, 'Journal');
  assert.ok(folder.blocks[0].content.includes('Ctrl+Shift+J'));

  const d = new Date('2026-04-12T08:00:00Z');
  const note = buildDailyNotePage(folder.id, d);
  assert.equal(note.isDailyNote, true);
  assert.equal(note.dailyDate, formatIsoDate(d));
  assert.equal(findDailyNote([folder, note], formatIsoDate(d))?.id, note.id);

  const updated = appendQuickCaptureBlock(note, 'Acheter du café', 'todo');
  assert.equal(updated.blocks.length, note.blocks.length + 1);
  assert.equal(updated.blocks[updated.blocks.length - 1].type, 'todo');
  assert.equal(updated.blocks[updated.blocks.length - 1].checked, false);
});

test('templatesAndSyncLogic clones templates and propagates synced blocks across pages', () => {
  const source = makePage({
    id: 'src',
    title: 'Réunion Hebdo',
    blocks: [
      { id: 'b1', type: 'h2', content: 'Ordre du jour' },
      { id: 'b2', type: 'synced', content: 'V1', syncedGroupId: 'sync-A' },
    ],
  });
  const tpl = createTemplateFromPage(source, 'Hebdo');
  const copy = instantiateCustomTemplate(tpl);
  assert.notEqual(copy.id, source.id);
  assert.notEqual(copy.blocks[0].id, source.blocks[0].id);

  const p2 = makePage({
    id: 'p2',
    title: 'Autre',
    blocks: [{ id: 'x1', type: 'synced', content: 'V1', syncedGroupId: 'sync-A' }],
  });

  const groups = listSyncedBlockGroups([source, p2]);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].pageCount, 2);

  const propagated = propagateSyncedBlockUpdate([source, p2], 'sync-A', 'V2');
  assert.equal(propagated[0].blocks[1].content, 'V2');
  assert.equal(propagated[1].blocks[0].content, 'V2');

  const noop = propagateSyncedBlockUpdate(propagated, 'sync-A', 'V2');
  assert.equal(noop, propagated);
});

test('upcomingAndIcsLogic collects open dated items and emits valid RFC-5545 ICS', () => {
  const page = makePage({
    blocks: [
      { id: 't1', type: 'todo', content: 'Envoyer facture 2026-05-01', checked: false },
      { id: 't2', type: 'todo', content: 'Déjà fait 2026-05-02', checked: true },
      {
        id: 'db1',
        type: 'database',
        content: '',
        databaseData: {
          title: 'Sprint',
          viewMode: 'table',
          rows: [
            { id: 'r1', title: 'Déployer, v2', status: 'En cours', priority: 'Haute', category: '', assignee: '', dueDate: '2026-04-20', notes: '' },
            { id: 'r2', title: 'Clos', status: 'Terminé', priority: 'Basse', category: '', assignee: '', dueDate: '2026-04-19', notes: '' },
          ],
        },
      },
    ],
  });

  const items = collectUpcomingItems([page]);
  assert.equal(items.length, 2);
  assert.equal(items[0].dueDate, '2026-04-20');
  assert.equal(items[1].dueDate, '2026-05-01');

  const ics = buildIcsCalendar(items, 'Atelier Test');
  assert.ok(ics.includes('BEGIN:VCALENDAR'));
  assert.ok(ics.includes('DTSTART;VALUE=DATE:20260420'));
  assert.ok(ics.includes('DTEND;VALUE=DATE:20260421'));
  assert.ok(ics.includes('SUMMARY:Déployer\\, v2'));
  assert.ok(ics.includes('END:VCALENDAR'));
});

test('databaseRelationsLogic indexes rows, toggles links, and computes completion %', () => {
  const p = makePage({
    id: 'proj',
    blocks: [
      {
        id: 'db1',
        type: 'database',
        content: '',
        databaseData: {
          title: 'Tâches',
          viewMode: 'table',
          rows: [
            { id: 'r1', title: 'Design', status: 'Terminé', priority: 'Haute', category: '', assignee: '', dueDate: '', notes: '' },
            { id: 'r2', title: 'Code', status: 'En cours', priority: 'Haute', category: '', assignee: '', dueDate: '', notes: '' },
          ],
        },
      },
    ],
  });

  const indexed = indexAllDatabaseRows([p]);
  assert.equal(indexed.length, 2);

  let links = toggleDatabaseRowLink(undefined, { pageId: 'proj', blockId: 'db1', rowId: 'r1' });
  links = toggleDatabaseRowLink(links, { pageId: 'proj', blockId: 'db1', rowId: 'r2' });
  const prog = computeRelationProgress(links, indexed);
  assert.deepEqual(prog, { done: 1, total: 2, percent: 50 });

  links = toggleDatabaseRowLink(links, { pageId: 'proj', blockId: 'db1', rowId: 'r2' });
  assert.equal(links.length, 1);
  assert.deepEqual(computeRelationProgress(links, indexed), { done: 1, total: 1, percent: 100 });
});

test('writingStatsLogic computes totals, streak, and 7-day window', () => {
  const now = new Date('2026-05-10T12:00:00Z').getTime();
  const dayMs = 24 * 60 * 60 * 1000;
  const p1 = makePage({
    id: 'p1',
    createdAt: now - dayMs,
    updatedAt: now,
    blocks: [
      { id: 'b1', type: 'paragraph', content: 'Un deux trois quatre' },
      { id: 'b2', type: 'todo', content: 'Fait', checked: true },
      { id: 'b3', type: 'todo', content: 'À faire', checked: false },
    ],
  });
  const stats = computeWorkspaceStats([p1], now);
  assert.equal(stats.totalPages, 1);
  assert.ok(stats.totalWords >= 4);
  assert.equal(stats.totalTodosDone, 1);
  assert.equal(stats.totalTodosOpen, 1);
  assert.equal(stats.streakDays, 2);
  assert.equal(stats.last7Days.length, 7);
});
