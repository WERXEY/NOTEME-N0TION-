import assert from 'node:assert/strict';
import test from 'node:test';
import JSZip from 'jszip';
import type { Page } from '../types';
import {
  extractTagsFromPage,
  filterPagesByTag,
  getAllWorkspaceTags,
  getChildPages,
  movePageInTree,
} from '../utils/workspaceLogic';
import { buildKnowledgeGraph, getPageConnections } from './knowledge-graph/graphLogic';
import {
  applySpeakerRenames,
  detectSpeakers,
  extractMeetingMinutesLocally,
  meetingMinutesToBlocks,
} from './meeting-minutes/logic';
import { pageToDocxBytes, pageToStandaloneHtml } from './page-export/pageExportLogic';
import {
  computeSnapshotDiff,
  createPageSnapshot,
  shouldAutoSnapshot,
  trimSnapshots,
} from './version-history/versionLogic';

function makePage(id: string, title: string, partial: Partial<Page> = {}): Page {
  return {
    id,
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
    createdAt: 1000,
    updatedAt: 2000,
    blocks: [{ id: `${id}_b1`, type: 'paragraph', content: '' }],
    ...partial,
  };
}

test('movePageInTree reorders siblings, nests subpages, and blocks invalid cycles', () => {
  const p1 = makePage('p1', 'A', { createdAt: 1 });
  const p2 = makePage('p2', 'B', { createdAt: 2 });
  const p3 = makePage('p3', 'C', { createdAt: 3, parentId: 'p1' });

  // Déplacer B avant A
  const reordered = movePageInTree([p1, p2, p3], 'p2', 'p1', 'before');
  assert.deepEqual(
    getChildPages(reordered, null).map((p) => p.id),
    ['p2', 'p1']
  );

  // Imbriquer B dans A
  const nested = movePageInTree(reordered, 'p2', 'p1', 'inside');
  assert.equal(nested.find((p) => p.id === 'p2')?.parentId, 'p1');

  // Empêcher de déplacer un parent (p1) dans son propre enfant (p3)
  const unchanged = movePageInTree([p1, p2, p3], 'p1', 'p3', 'inside');
  assert.equal(unchanged.find((p) => p.id === 'p1')?.parentId, null);
});

test('tags helpers extract explicit and inline tags while ignoring hex colors and code blocks', () => {
  const p1 = makePage('p1', 'Cours IA', {
    tags: ['Projet', '#ia'],
    blocks: [
      { id: 'b1', type: 'paragraph', content: 'Notes sur #ollama et couleur #2383e2 ou #fff.' },
      { id: 'b2', type: 'code', content: '#ignored_in_code' },
    ],
  });
  const p2 = makePage('p2', 'Idées', {
    blocks: [{ id: 'b3', type: 'paragraph', content: 'Voir aussi #ollama et #design.' }],
  });

  assert.deepEqual(extractTagsFromPage(p1), ['projet', 'ia', 'ollama']);
  const all = getAllWorkspaceTags([p1, p2]);
  assert.equal(all[0].tag, 'ollama');
  assert.equal(all[0].count, 2);
  assert.deepEqual(
    filterPagesByTag([p1, p2], '#design').map((p) => p.id),
    ['p2']
  );
});

test('knowledge-graph detects [[Page]] links inside table cells and database rows', () => {
  const target = makePage('t1', 'Architecture');
  const source = makePage('s1', 'Plan', {
    blocks: [
      {
        id: 'tb1',
        type: 'table',
        content: '',
        tableData: {
          headers: ['Module', 'Doc'],
          rows: [['Backend', 'Voir [[Architecture]]']],
        },
      },
      {
        id: 'db1',
        type: 'database',
        content: '',
        databaseData: {
          title: 'Tâches',
          viewMode: 'table',
          rows: [
            {
              id: 'r1',
              title: 'Revue [[Plan]]',
              status: 'À faire',
              priority: 'Haute',
              category: 'Tech',
              assignee: 'Niels',
              dueDate: '2026-12-30',
              notes: 'Détails dans [[Architecture]]',
            },
          ],
        },
      },
    ],
  });

  const conn = getPageConnections(source, [source, target]);
  assert.deepEqual(
    conn.outgoing.map((p) => p.id),
    ['t1']
  );
  const graph = buildKnowledgeGraph([source, target]);
  assert.ok(graph.edges.some((e) => e.source === 's1' && e.target === 't1' && e.kind === 'wikilink'));
});

test('version-history snapshots compute diffs and trim cleanly', () => {
  const v1 = makePage('p1', 'Doc', {
    blocks: [{ id: 'b1', type: 'paragraph', content: 'Bonjour le monde' }],
  });
  const snap = createPageSnapshot(v1, 'manual', 'V1');

  const v2 = makePage('p1', 'Doc', {
    blocks: [
      { id: 'b1', type: 'paragraph', content: 'Bonjour tout le monde entier' },
      { id: 'b2', type: 'todo', content: 'Ajouter un exemple', checked: false },
    ],
  });

  const diff = computeSnapshotDiff(snap, v2);
  assert.equal(diff.addedBlocks, 1);
  assert.equal(diff.modifiedBlocks, 1);
  assert.equal(diff.removedBlocks, 0);
  assert.ok(diff.wordDelta > 0);
  assert.equal(shouldAutoSnapshot(snap, v2, 0), true);

  const many = Array.from({ length: 30 }, (_, i) => ({
    ...snap,
    id: `s${i}`,
    createdAt: i * 1000,
  }));
  assert.equal(trimSnapshots(many, 25).length, 25);
  assert.equal(trimSnapshots(many, 25)[0].id, 's29');
});

test('page-export produces safe standalone HTML and valid OOXML DOCX zip', async () => {
  const page = makePage('exp1', 'Rapport <Final>', {
    tags: ['travail'],
    blocks: [
      { id: 'b1', type: 'h2', content: 'Synthèse <script>alert(1)</script>' },
      { id: 'b2', type: 'todo', content: 'Valider le PDF', checked: true },
      {
        id: 'b3',
        type: 'table',
        content: '',
        tableData: { headers: ['Col A', 'Col B'], rows: [['1', 'OK']] },
      },
      {
        id: 'b4',
        type: 'drawing',
        content: '',
        drawingData: {
          version: 1,
          title: 'Croquis',
          width: 400,
          height: 200,
          background: 'plain',
          strokes: [],
        },
      },
    ],
  });

  const html = pageToStandaloneHtml(page);
  assert.ok(html.includes('Rapport &lt;Final&gt;'));
  assert.equal(html.includes('<script>alert(1)</script>'), false);
  assert.ok(html.includes('#travail'));
  assert.ok(html.includes('<svg'));

  const docxBytes = await pageToDocxBytes(page);
  assert.ok(docxBytes.byteLength > 200);
  const zip = await JSZip.loadAsync(docxBytes);
  assert.ok(zip.file('[Content_Types].xml'));
  assert.ok(zip.file('word/document.xml'));
  const docXml = await zip.file('word/document.xml')!.async('string');
  assert.ok(docXml.includes('Rapport &lt;Final&gt;'));
  assert.ok(docXml.includes('Valider le PDF'));
});

test('meeting-minutes detects speakers, renames them, and keeps attribution', () => {
  const raw = [
    'Locuteur 1 : Nous avons décidé de lancer la bêta lundi.',
    '[Locuteur 2] : Il faut préparer les notes de version avant vendredi.',
    'Locuteur 1 : Qui valide le logo ?',
  ].join('\n');

  assert.deepEqual(detectSpeakers(raw), ['Locuteur 1', 'Locuteur 2']);
  const renamed = applySpeakerRenames(raw, {
    'Locuteur 1': 'Camille',
    'Locuteur 2': 'Niels',
  });
  assert.ok(renamed.includes('Camille : Nous avons décidé'));
  assert.ok(renamed.includes('Niels : Il faut préparer'));

  const minutes = extractMeetingMinutesLocally(raw, 'Point hebdo', {
    'Locuteur 1': 'Camille',
    'Locuteur 2': 'Niels',
  });
  assert.deepEqual(minutes.speakers, ['Camille', 'Niels']);
  assert.ok(minutes.decisions.some((d) => d.startsWith('Camille :')));
  assert.ok(minutes.actions.some((a) => a.startsWith('Niels :')));

  const blocks = meetingMinutesToBlocks(minutes);
  assert.ok(blocks[0].content.includes('Camille, Niels'));
});
