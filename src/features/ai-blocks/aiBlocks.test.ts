import test from 'node:test';
import assert from 'node:assert/strict';
import type { Block } from '../../types';
import {
  ALL_BLOCK_TYPES,
  applyToolCalls,
  buildBlocksSystemPrompt,
  extractJsonObject,
  validateAiBlockResponse,
  validateBlockNode,
} from './index';

test('validateBlockNode accepts all block types and sanitizes unsafe HTML', () => {
  for (const type of ALL_BLOCK_TYPES) {
    const res = validateBlockNode({ type, content: 'Exemple' });
    assert.equal(res.ok, true, `Le type ${type} devrait être valide`);
  }

  const dirty = validateBlockNode({
    type: 'paragraph',
    content: '<script>alert(1)</script><strong>Texte</strong> <a href="javascript:alert(2)">lien</a>',
  });
  assert.equal(dirty.ok, true);
  if (dirty.ok) {
    assert.equal(dirty.value.content.includes('<script'), false);
    assert.equal(dirty.value.content.includes('javascript:'), false);
    assert.ok(dirty.value.content.includes('<strong>Texte</strong>'));
  }

  const invalid = validateBlockNode({ type: 'inconnu', content: 'x' });
  assert.equal(invalid.ok, false);
});

test('validateBlockNode validates table, database, and children props', () => {
  const table = validateBlockNode({
    type: 'table',
    content: '',
    props: {
      tableData: {
        headers: ['Critère', 'Statut'],
        rows: [['Local', 'OK'], ['Cloud']],
      },
    },
  });
  assert.equal(table.ok, true);
  if (table.ok) {
    assert.equal(table.value.props?.tableData?.rows[1].length, 2);
  }

  const toggle = validateBlockNode({
    type: 'toggle',
    content: 'Détails',
    children: [{ type: 'paragraph', content: 'Contenu enfant' }],
  });
  assert.equal(toggle.ok, true);
  if (toggle.ok) {
    assert.equal(toggle.value.children?.length, 1);
  }
});

test('extractJsonObject handles raw JSON, markdown fences, and surrounding prose', () => {
  const fenced = 'Voici ma proposition :\n```json\n{"summary":"OK","actions":[]}\n```\nBonne lecture.';
  assert.equal(extractJsonObject(fenced), '{"summary":"OK","actions":[]}');

  const prose = 'Réponse : {"summary":"Note","actions":[{"tool":"delete_block","blockId":"b1"}]} fin';
  assert.equal(
    extractJsonObject(prose),
    '{"summary":"Note","actions":[{"tool":"delete_block","blockId":"b1"}]}'
  );

  assert.equal(extractJsonObject('Pas de JSON ici'), null);
});

test('applyToolCalls handles insert_block, update_block, delete_block, and unknown IDs', () => {
  const initial: Block[] = [
    { id: 'b1', type: 'h1', content: 'Titre initial' },
    { id: 'b2', type: 'paragraph', content: 'Paragraphe existant' },
  ];

  const response = validateAiBlockResponse({
    summary: 'Structuration de la note',
    actions: [
      {
        tool: 'insert_block',
        position: { after: 'b1' },
        block: { type: 'callout', content: 'Point clé', props: { calloutTone: 'blue' } },
      },
      {
        tool: 'update_block',
        blockId: 'b2',
        patch: { type: 'todo', content: 'Relire le document', props: { checked: false } },
      },
      {
        tool: 'insert_block',
        position: 'end',
        block: {
          type: 'toggle',
          content: 'Voir plus',
          children: [{ type: 'paragraph', content: 'Texte replié' }],
        },
      },
      {
        tool: 'delete_block',
        blockId: 'missing_id',
      },
    ],
  });

  assert.equal(response.ok, true);
  if (!response.ok) return;

  const report = applyToolCalls(initial, response.value.actions);
  assert.equal(report.insertedCount, 2);
  assert.equal(report.updatedCount, 1);
  assert.equal(report.deletedCount, 0);
  assert.equal(report.skippedCount, 1);
  assert.equal(report.nextBlocks[1].type, 'callout');
  assert.equal(report.nextBlocks[1].calloutTone, 'blue');
  assert.equal(report.nextBlocks[2].type, 'todo');
  assert.equal(report.nextBlocks[2].content, 'Relire le document');
  assert.equal(report.nextBlocks[3].type, 'toggle');
  assert.equal(report.nextBlocks[3].toggleBody, 'Texte replié');

  // Immutabilité : le tableau initial n'est pas modifié
  assert.equal(initial.length, 2);
  assert.equal(initial[1].type, 'paragraph');
});

test('applyToolCalls guarantees at least one empty paragraph when deleting everything', () => {
  const initial: Block[] = [{ id: 'only', type: 'paragraph', content: 'À supprimer' }];
  const report = applyToolCalls(initial, [{ tool: 'delete_block', blockId: 'only' }]);
  assert.equal(report.deletedCount, 1);
  assert.equal(report.nextBlocks.length, 1);
  assert.equal(report.nextBlocks[0].type, 'paragraph');
  assert.equal(report.nextBlocks[0].content, '');
});

test('buildBlocksSystemPrompt documents all block types and tools', () => {
  const prompt = buildBlocksSystemPrompt('Base locale.');
  assert.ok(prompt.includes('Base locale.'));
  for (const type of ALL_BLOCK_TYPES) {
    assert.ok(prompt.includes(`"${type}"`), `Le type "${type}" manque dans le prompt système`);
  }
  assert.ok(prompt.includes('insert_block'));
  assert.ok(prompt.includes('update_block'));
  assert.ok(prompt.includes('delete_block'));
  assert.ok(prompt.includes('"calendar"'));
});

test('validateAiBlockResponse recovers common local-model insert_block shapes and sanitizes HTML', () => {
  const flat = validateAiBlockResponse({
    summary: 'Ajout à plat',
    actions: [
      {
        tool: 'insert_block',
        type: 'h2',
        content: '<script>x()</script>Section',
        position: 'index:1',
      },
    ],
  });
  assert.equal(flat.ok, true);
  if (flat.ok && flat.value.actions[0].tool === 'insert_block') {
    assert.equal(flat.value.actions[0].block.type, 'h2');
    assert.equal(flat.value.actions[0].block.content, 'Section');
    assert.deepEqual(flat.value.actions[0].position, { index: 1 });
  }

  const stringified = validateAiBlockResponse({
    summary: 'Bloc sérialisé en chaîne',
    actions: [
      {
        tool: 'insert_block',
        block: JSON.stringify({ type: 'paragraph', content: 'Texte parsé' }),
        position: 'end',
      },
    ],
  });
  assert.equal(stringified.ok, true);
  if (stringified.ok && stringified.value.actions[0].tool === 'insert_block') {
    assert.equal(stringified.value.actions[0].block.type, 'paragraph');
    assert.equal(stringified.value.actions[0].block.content, 'Texte parsé');
  }

  const plural = validateAiBlockResponse({
    summary: 'Tableau blocks',
    actions: [
      {
        tool: 'insert_block',
        position: 'end',
        blocks: [
          { type: 'h3', content: 'Sous-titre' },
          { type: 'todo', content: 'Tâche', props: { checked: false } },
        ],
      },
    ],
  });
  assert.equal(plural.ok, true);
  if (plural.ok) {
    assert.equal(plural.value.actions.length, 2);
    assert.equal(plural.value.actions[0].tool, 'insert_block');
    assert.equal(plural.value.actions[1].tool, 'insert_block');
  }

  const invalid = validateAiBlockResponse({
    summary: 'Invalide',
    actions: [{ tool: 'insert_block', position: 'end' }],
  });
  assert.equal(invalid.ok, false);
  if (!invalid.ok) {
    assert.ok(invalid.errors[0].includes('reçu : clés [tool, position]'));
  }

  const aliasNode = validateAiBlockResponse({
    summary: 'Alias node',
    actions: [
      {
        tool: 'insert_block',
        node: {
          type: 'database',
          content: '',
          props: {
            databaseData: {
              title: 'Planning',
              viewMode: 'calendar',
              rows: [{ title: 'Lancement', status: 'À faire', priority: 'Haute' }],
            },
          },
        },
      },
    ],
  });
  assert.equal(aliasNode.ok, true);
  if (aliasNode.ok && aliasNode.value.actions[0].tool === 'insert_block') {
    assert.equal(aliasNode.value.actions[0].block.props?.databaseData?.viewMode, 'calendar');
  }
});

test('applyToolCalls update_block initializes safe defaults when switching block types', () => {
  const initial: Block[] = [
    { id: 'b1', type: 'paragraph', content: 'Tableau' },
    { id: 'b2', type: 'paragraph', content: 'Base' },
    { id: 'b3', type: 'paragraph', content: 'Dessin' },
  ];
  const report = applyToolCalls(initial, [
    { tool: 'update_block', blockId: 'b1', patch: { type: 'table' } },
    { tool: 'update_block', blockId: 'b2', patch: { type: 'database' } },
    { tool: 'update_block', blockId: 'b3', patch: { type: 'drawing' } },
  ]);
  assert.equal(report.updatedCount, 3);
  assert.ok(report.nextBlocks[0].tableData);
  assert.ok(report.nextBlocks[1].databaseData);
  assert.ok(report.nextBlocks[2].drawingData);
});

