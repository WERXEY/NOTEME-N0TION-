import assert from 'node:assert/strict';
import test from 'node:test';
import type { AISettings, Page } from '../types';
import { DEFAULT_AI_SETTINGS } from '../utils/localAi';
import { applyTaskModel, DEFAULT_EMBEDDING_MODEL, resolveTaskModel } from './model-routing';
import {
  chunkPagesForIndex,
  cosineSimilarity,
  rankHybridSearch,
  tokenize,
} from './semantic-search/engine';
import { buildEmbeddingsEndpoint } from './semantic-search/vectorStore';
import {
  buildKnowledgeGraph,
  extractWikiLinks,
  getPageConnections,
} from './knowledge-graph/graphLogic';
import {
  extractMeetingMinutesLocally,
  meetingMinutesToBlocks,
} from './meeting-minutes/logic';
import { convertTextToLatex } from './handwriting-ocr/latexConverter';
import {
  extractFlashcardsLocally,
  generateQuizFromCards,
  parseAiFlashcardsJson,
  scheduleReview,
} from './flashcards/flashcardLogic';
import {
  clipWebContentToBlocks,
  extractHtmlTitle,
  isValidHttpUrl,
  stripHtmlNoise,
} from './web-clipper/webClipLogic';

function makePage(id: string, title: string, content: string, parentId: string | null = null): Page {
  return {
    id,
    parentId,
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
    blocks: [{ id: `${id}_b1`, type: 'paragraph', content }],
  };
}

test('model-routing: resolveTaskModel et applyTaskModel respectent les overrides', () => {
  const settings: AISettings = {
    ...DEFAULT_AI_SETTINGS,
    model: 'gpt-oss:20b',
    taskModels: {
      summary: 'llama3.2:8b',
      embeddings: 'mxbai-embed-large',
    },
  };
  assert.equal(resolveTaskModel(settings, 'writing'), 'gpt-oss:20b');
  assert.equal(resolveTaskModel(settings, 'summary'), 'llama3.2:8b');
  assert.equal(resolveTaskModel(settings, 'embeddings'), 'mxbai-embed-large');
  assert.equal(resolveTaskModel(DEFAULT_AI_SETTINGS, 'embeddings'), DEFAULT_EMBEDDING_MODEL);
  assert.equal(applyTaskModel(settings, 'summary').model, 'llama3.2:8b');
});

test('semantic-search: tokenize, cosineSimilarity, chunking et rankHybridSearch', () => {
  assert.deepEqual(tokenize('L’architecture locale avec embeddings!'), [
    'architecture',
    'locale',
    'embeddings',
  ]);
  assert.equal(Math.round(cosineSimilarity([1, 0], [1, 0]) * 100), 100);
  assert.equal(cosineSimilarity([1, 0], [0, 1]), 0);

  const pages = [
    makePage('p1', 'Guide Whisper', 'Transcription audio locale rapide et privée.'),
    makePage('p2', 'Recette crêpes', 'Farine, lait, œufs et beurre fondu.'),
  ];
  const chunks = chunkPagesForIndex(pages);
  assert.equal(chunks.length, 2);

  // Recherche lexicale
  const lexHits = rankHybridSearch('transcription locale', chunks);
  assert.equal(lexHits[0]?.pageId, 'p1');

  // Recherche hybride avec embeddings simulés
  chunks[0].embedding = [0.9, 0.1];
  chunks[1].embedding = [0.1, 0.9];
  const hybHits = rankHybridSearch('pâte sucrée', chunks, [0.05, 0.95]);
  assert.equal(hybHits[0]?.pageId, 'p2');
  assert.equal(hybHits[0]?.mode, 'semantic');
});

test('knowledge-graph: extraction [[Page]], liens entrants/sortants et graphe', () => {
  const p1 = makePage('p1', 'Roadmap', 'Voir [[Architecture]] et [[Page manquante|Alias]].');
  const p2 = makePage('p2', 'Architecture', 'Lien retour vers [[Roadmap]].', 'p1');
  const p3 = makePage('p3', 'Notes libres', 'Sans lien.');

  assert.deepEqual(extractWikiLinks('Voir [[A]], [[B|Alias]] et [[a]].'), ['A', 'B']);

  const conn = getPageConnections(p1, [p1, p2, p3]);
  assert.equal(conn.outgoing.length, 1);
  assert.equal(conn.outgoing[0].id, 'p2');
  assert.equal(conn.incoming.length, 1);
  assert.equal(conn.incoming[0].id, 'p2');
  assert.deepEqual(conn.unresolvedTitles, ['Page manquante']);

  const graph = buildKnowledgeGraph([p1, p2, p3]);
  assert.equal(graph.nodes.length, 3);
  assert.equal(graph.edges.filter((e) => e.kind === 'wikilink').length, 2);
  assert.equal(graph.edges.filter((e) => e.kind === 'hierarchy').length, 1);
});

test('meeting-minutes: extraction locale et conversion en blocs structurés', () => {
  const transcript = [
    'On a revu les objectifs du trimestre.',
    'Nous avons décidé de garder le moteur 100 % local.',
    'Il faut préparer la démo Windows avant vendredi.',
    'Reste à savoir si la version portable inclura Whisper ?',
  ].join(' ');

  const minutes = extractMeetingMinutesLocally(transcript, 'Point produit');
  assert.equal(minutes.title, 'Point produit');
  assert.ok(minutes.decisions.length >= 1);
  assert.ok(minutes.actions.length >= 1);
  assert.ok(minutes.openQuestions.length >= 1);

  const blocks = meetingMinutesToBlocks(minutes, {
    date: '19/12/2026',
    participants: 'Niels, Claire',
  });
  assert.ok(blocks.some((b) => b.type === 'callout' && b.content.includes('Niels')));
  assert.ok(blocks.some((b) => b.type === 'todo'));
});

test('handwriting-ocr: conversion texte OCR vers LaTeX', () => {
  assert.equal(convertTextToLatex('alpha + beta <= gamma'), '\\alpha + \\beta \\le \\gamma');
  assert.equal(convertTextToLatex('sqrt(x) + 1/2'), '\\sqrt{x} + \\frac{1}{2}');
  assert.equal(convertTextToLatex('x² -> infini'), 'x^2 \\rightarrow \\infty');
  assert.equal(convertTextToLatex('alpha/beta'), '\\frac{\\alpha}{\\beta}');
  assert.equal(convertTextToLatex('12/05/2026'), '12/05/2026');
  assert.equal(convertTextToLatex('https://exemple.fr/a/b'), 'https://exemple.fr/a/b');
});

test('flashcards: extraction locale, SM-2, parsing JSON IA et QCM', () => {
  const page: Page = {
    ...makePage('study1', 'Cours Réseau', ''),
    blocks: [
      { id: 'b1', type: 'h2', content: 'Protocoles' },
      { id: 'b2', type: 'bullet', content: 'HTTP : Protocole de transfert hypertexte sans état.' },
      { id: 'b3', type: 'bullet', content: 'TCP : Protocole orienté connexion garantissant l’ordre des paquets.' },
      { id: 'b4', type: 'toggle', content: 'Que fait DNS', toggleBody: 'Il traduit un nom de domaine en adresse IP.' },
    ],
  };

  const cards = extractFlashcardsLocally(page);
  assert.equal(cards.length, 3);

  const reviewedGood = scheduleReview(cards[0], 'good', new Date('2026-12-19T12:00:00Z'));
  assert.equal(reviewedGood.intervalDays, 1);
  assert.equal(reviewedGood.repetitions, 1);

  const reviewedAgain = scheduleReview(reviewedGood, 'again', new Date('2026-12-19T12:00:00Z'));
  assert.equal(reviewedAgain.intervalDays, 0);
  assert.equal(reviewedAgain.repetitions, 0);

  const parsed = parseAiFlashcardsJson('```json\n[{"question":"Q1","answer":"R1"}]\n```', 'study1');
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].question, 'Q1');

  const quiz = generateQuizFromCards(cards);
  assert.equal(quiz.length, 3);
  assert.ok(quiz[0].options.includes(quiz[0].correctAnswer));
});

test('web-clipper: nettoyage HTML, titre et conversion en blocs', () => {
  const html = `
    <html>
      <head><title>Mon article local</title><style>.x{color:red}</style></head>
      <body>
        <nav>Menu bruit</nav>
        <article>
          <h1>Mon article local</h1>
          <p>Voici un paragraphe très utile et suffisamment long pour être détecté comme le cœur de l'article web sans aucun élément parasite autour.</p>
          <ul><li>Point un</li><li>Point deux</li></ul>
        </article>
        <footer>Pied de page</footer>
        <script>alert(1)</script>
      </body>
    </html>
  `;
  assert.equal(isValidHttpUrl('https://exemple.fr/page'), true);
  assert.equal(isValidHttpUrl('javascript:alert(1)'), false);
  assert.equal(extractHtmlTitle(html), 'Mon article local');

  const cleaned = stripHtmlNoise(html);
  assert.ok(!cleaned.includes('alert(1)'));
  assert.ok(!cleaned.includes('Menu bruit'));

  const result = clipWebContentToBlocks({
    url: 'https://exemple.fr/article',
    rawContent: html,
  });
  assert.equal(result.title, 'Mon article local');
  assert.equal(result.blocks[0].type, 'callout');
  assert.ok(result.blocks.some((b) => b.type === 'bullet'));

  const withPre = stripHtmlNoise('<article><p>' + 'a'.repeat(130) + '</p><pre>ligne1\n  ligne2</pre></article>');
  assert.ok(withPre.includes('ligne1\n  ligne2'));

  const escapedSource = clipWebContentToBlocks({
    url: 'https://exemple.fr/?q=<script>',
    rawContent: 'Texte simple',
  });
  assert.equal(escapedSource.blocks[0].content.includes('<script>'), false);
  assert.ok(escapedSource.blocks[0].content.includes('&lt;script&gt;'));
});

test('semantic-search: buildEmbeddingsEndpoint normalise Ollama et OpenAI-compatible', () => {
  assert.equal(
    buildEmbeddingsEndpoint({ ...DEFAULT_AI_SETTINGS, provider: 'ollama', baseUrl: 'http://localhost:11434' }),
    'http://localhost:11434/api/embed'
  );
  assert.equal(
    buildEmbeddingsEndpoint({ ...DEFAULT_AI_SETTINGS, provider: 'ollama', baseUrl: 'http://localhost:11434/v1/' }),
    'http://localhost:11434/api/embed'
  );
  assert.equal(
    buildEmbeddingsEndpoint({ ...DEFAULT_AI_SETTINGS, provider: 'lmstudio', baseUrl: 'http://localhost:1234' }),
    'http://localhost:1234/v1/embeddings'
  );
  assert.equal(
    buildEmbeddingsEndpoint({ ...DEFAULT_AI_SETTINGS, provider: 'lmstudio', baseUrl: 'http://localhost:1234/v1' }),
    'http://localhost:1234/v1/embeddings'
  );
});

