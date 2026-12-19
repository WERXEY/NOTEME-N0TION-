import assert from 'node:assert/strict';
import test from 'node:test';
import { computeFittedBackgroundRect, buildDrawingSvg, createDefaultDrawingData } from '../drawing-block';
import {
  csvToTableBlock,
  detectCsvDelimiter,
  detectDocumentFormat,
  extractedTextToBlocks,
  htmlToBlocks,
  parseCsvRows,
  pptxSlideXmlToBlocks,
} from './parsers';

test('detectDocumentFormat recognizes all Phase 4 extensions and rejects unknown ones', () => {
  assert.equal(detectDocumentFormat('rapport.pdf'), 'pdf');
  assert.equal(detectDocumentFormat('contrat.DOCX'), 'docx');
  assert.equal(detectDocumentFormat('slides.pptx'), 'pptx');
  assert.equal(detectDocumentFormat('notes.txt'), 'txt');
  assert.equal(detectDocumentFormat('readme.md'), 'md');
  assert.equal(detectDocumentFormat('budget.csv'), 'csv');
  assert.equal(detectDocumentFormat('scan.png'), 'image');
  assert.equal(detectDocumentFormat('photo.jpeg'), 'image');
  assert.equal(detectDocumentFormat('archive.zip'), null);
});

test('parseCsvRows handles semicolons, quoted cells, and escaped quotes', () => {
  const raw = '\uFEFF"Nom";"Note";"Ville"\r\n"Dupont, Jean";"Dit ""Bonjour""";"Paris"\n"Martin";"Test";"Lyon"';
  assert.equal(detectCsvDelimiter(raw), ';');
  const rows = parseCsvRows(raw);
  assert.equal(rows.length, 3);
  assert.deepEqual(rows[0], ['Nom', 'Note', 'Ville']);
  assert.deepEqual(rows[1], ['Dupont, Jean', 'Dit "Bonjour"', 'Paris']);
  assert.deepEqual(rows[2], ['Martin', 'Test', 'Lyon']);
});

test('csvToTableBlock produces an editable table block with normalized columns', () => {
  const { blocks } = csvToTableBlock('A,B,C\n1,2\n4,5,6', 'data.csv');
  assert.equal(blocks[0].type, 'h2');
  assert.equal(blocks[0].content, 'data');
  assert.equal(blocks[1].type, 'table');
  assert.deepEqual(blocks[1].tableData?.headers, ['A', 'B', 'C']);
  assert.deepEqual(blocks[1].tableData?.rows[0], ['1', '2', '']);
  assert.deepEqual(blocks[1].tableData?.rows[1], ['4', '5', '6']);
});

test('htmlToBlocks converts DOCX headings, lists, tables and strips unsafe scripts', () => {
  const html = `
    <h1>Rapport annuel</h1>
    <p>Texte <strong>important</strong><script>alert(1)</script></p>
    <ul><li>Point un</li><li>Point deux</li></ul>
    <table><tr><th>Col 1</th><th>Col 2</th></tr><tr><td>A</td><td>B</td></tr></table>
  `;
  const { blocks } = htmlToBlocks(html);
  assert.equal(blocks[0].type, 'h1');
  assert.equal(blocks[1].type, 'paragraph');
  assert.ok(!blocks[1].content.includes('<script'));
  assert.equal(blocks[2].type, 'bullet');
  assert.equal(blocks[3].type, 'bullet');
  assert.equal(blocks[4].type, 'table');
  assert.deepEqual(blocks[4].tableData?.headers, ['Col 1', 'Col 2']);
});

test('pptxSlideXmlToBlocks extracts title, bullets, and speaker notes', () => {
  const slideXml = `
    <p:sld>
      <a:p><a:r><a:t>Architecture locale</a:t></a:r></a:p>
      <a:p><a:r><a:t>Zéro cloud</a:t></a:r></a:p>
      <a:p><a:r><a:t>OCR Tesseract</a:t></a:r></a:p>
    </p:sld>
  `;
  const notesXml = `
    <p:notes>
      <a:p><a:r><a:t>Insister sur la confidentialité</a:t></a:r></a:p>
      <a:p><a:r><a:t>1</a:t></a:r></a:p>
    </p:notes>
  `;
  const parsed = pptxSlideXmlToBlocks(1, slideXml, notesXml);
  assert.equal(parsed.title, 'Architecture locale');
  assert.equal(parsed.blocks[0].type, 'h2');
  assert.equal(parsed.blocks[1].type, 'bullet');
  assert.equal(parsed.blocks[2].type, 'bullet');
  assert.equal(parsed.blocks[3].type, 'callout');
  assert.match(parsed.blocks[3].content, /confidentialité/);
});

test('extractedTextToBlocks converts uppercase headings, bullets, and paragraphs', () => {
  const blocks = extractedTextToBlocks('INTRODUCTION\n\n- Premier point\n- Deuxième point\n\nParagraphe normal.');
  assert.equal(blocks[0].type, 'h3');
  assert.equal(blocks[1].type, 'bullet');
  assert.equal(blocks[2].type, 'bullet');
  assert.equal(blocks[3].type, 'paragraph');
});

test('computeFittedBackgroundRect preserves aspect ratio and SVG embeds safe background image', () => {
  const rect = computeFittedBackgroundRect(920, 460, 1000, 1000);
  assert.equal(rect.width, 460);
  assert.equal(rect.height, 460);
  assert.equal(rect.x, 230);
  assert.equal(rect.y, 0);

  const data = createDefaultDrawingData();
  data.backgroundImage = {
    dataUrl: 'data:image/png;base64,iVBORw0KGgo=',
    name: 'page1.png',
    pageNumber: 1,
    opacity: 0.8,
    naturalWidth: 1000,
    naturalHeight: 500,
  };
  const svg = buildDrawingSvg(data);
  assert.match(svg, /<image href="data:image\/png;base64,iVBORw0KGgo="/);
  assert.match(svg, /opacity="0.80"/);
});
