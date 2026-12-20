import JSZip from 'jszip';
import type { Block, Page } from '../../types';
import { escapeHtml, sanitizeInlineHtml, stripHtml } from '../../utils/workspaceLogic';
import { buildDrawingSvg } from '../drawing-block/geometry';

function escapeXml(raw: string): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function renderBlockHtml(block: Block): string {
  const safeContent = sanitizeInlineHtml(block.content || '');
  switch (block.type) {
    case 'h1':
      return `<h1>${safeContent}</h1>`;
    case 'h2':
      return `<h2>${safeContent}</h2>`;
    case 'h3':
      return `<h3>${safeContent}</h3>`;
    case 'bullet':
      return `<ul><li>${safeContent}</li></ul>`;
    case 'numbered':
      return `<ol><li>${safeContent}</li></ol>`;
    case 'todo':
      return `<div class="todo"><span class="checkbox">${block.checked ? '☑' : '☐'}</span><span class="${
        block.checked ? 'done' : ''
      }">${safeContent}</span></div>`;
    case 'quote':
      return `<blockquote>${safeContent}</blockquote>`;
    case 'callout': {
      const tone = block.calloutTone ?? 'neutral';
      const icon = escapeHtml(block.calloutIcon ?? '💡');
      return `<div class="callout callout-${tone}"><span class="callout-icon">${icon}</span><div>${safeContent}</div></div>`;
    }
    case 'toggle': {
      const body = sanitizeInlineHtml(block.toggleBody || '');
      return `<details open><summary>${safeContent}</summary><div class="toggle-body">${body}</div></details>`;
    }
    case 'code': {
      const lang = escapeHtml(block.language || 'plaintext');
      return `<pre data-lang="${lang}"><code>${escapeHtml(block.content || '')}</code></pre>`;
    }
    case 'divider':
      return '<hr />';
    case 'table': {
      if (!block.tableData) return '';
      const head = block.tableData.headers
        .map((h) => `<th>${escapeHtml(stripHtml(h))}</th>`)
        .join('');
      const rows = block.tableData.rows
        .map(
          (row) =>
            `<tr>${row.map((cell) => `<td>${escapeHtml(stripHtml(cell))}</td>`).join('')}</tr>`
        )
        .join('');
      return `<table><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table>`;
    }
    case 'database': {
      if (!block.databaseData) return '';
      const rows = block.databaseData.rows
        .map(
          (r) =>
            `<tr><td>${escapeHtml(r.title)}</td><td>${escapeHtml(r.status)}</td><td>${escapeHtml(
              r.priority
            )}</td><td>${escapeHtml(r.category || '—')}</td><td>${escapeHtml(
              r.dueDate || '—'
            )}</td></tr>`
        )
        .join('');
      return `<h3>${escapeHtml(
        block.databaseData.title
      )}</h3><table><thead><tr><th>Titre</th><th>Statut</th><th>Priorité</th><th>Catégorie</th><th>Échéance</th></tr></thead><tbody>${rows}</tbody></table>`;
    }
    case 'drawing': {
      if (!block.drawingData) return '';
      const svg = buildDrawingSvg(block.drawingData, { isDark: false, includeBackground: true });
      return `<figure class="drawing">${svg}<figcaption>${escapeHtml(
        block.drawingData.title || 'Dessin'
      )}</figcaption></figure>`;
    }
    case 'math': {
      const expr = block.latex || block.content || '';
      return expr ? `<pre class="math-block">$$ ${escapeHtml(expr)} $$</pre>` : '';
    }
    case 'mermaid': {
      const src = block.mermaidCode || block.content || '';
      return src ? `<pre><code>${escapeHtml(src)}</code></pre>` : '';
    }
    case 'image':
      return `<p><em>[Image : ${escapeHtml(block.attachment?.caption || block.attachment?.name || 'image locale')}]</em></p>`;
    case 'file':
      return `<p><em>[Pièce jointe : ${escapeHtml(block.attachment?.name || 'fichier local')}]</em></p>`;
    case 'synced':
      return safeContent ? `<blockquote>${safeContent}</blockquote>` : '';
    default:
      return safeContent ? `<p>${safeContent}</p>` : '';
  }
}

/**
 * Génère un document HTML autonome et prêt à imprimer en PDF pour une page Atelier Notes.
 */
export function pageToStandaloneHtml(page: Page, options?: { forPrint?: boolean }): string {
  const title = escapeHtml(page.title || 'Sans titre');
  const tagsHtml =
    page.tags && page.tags.length > 0
      ? `<div class="tags">${page.tags
          .map((t) => `<span class="tag">#${escapeHtml(t)}</span>`)
          .join('')}</div>`
      : '';
  const body = page.blocks.map(renderBlockHtml).join('\n');
  const fontStack =
    page.font === 'serif'
      ? 'Georgia, Cambria, "Times New Roman", serif'
      : page.font === 'mono'
        ? 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace'
        : '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';

  return `<!doctype html>
<html lang="fr">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${title} — Atelier Notes</title>
  <style>
    :root { color-scheme: light; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: ${options?.forPrint ? '20px 28px' : '48px 24px'};
      font-family: ${fontStack};
      font-size: ${page.smallText ? '13.5px' : '15px'};
      line-height: 1.65;
      color: #2f2e2a;
      background: #ffffff;
    }
    main { max-width: ${page.fullWidth ? '1080px' : '760px'}; margin: 0 auto; }
    .page-title { font-size: 2.1rem; line-height: 1.2; margin: 0 0 8px; letter-spacing: -0.02em; }
    .page-meta { font-size: 12px; color: #6e6c64; margin-bottom: 16px; }
    .tags { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 24px; }
    .tag { font-size: 11px; padding: 2px 8px; border-radius: 999px; background: #f2f2ef; color: #4b4942; }
    h1 { font-size: 1.6rem; margin: 1.6rem 0 0.6rem; }
    h2 { font-size: 1.3rem; margin: 1.3rem 0 0.5rem; }
    h3 { font-size: 1.1rem; margin: 1.1rem 0 0.4rem; }
    p { margin: 0.55rem 0; }
    ul, ol { margin: 0.25rem 0; padding-left: 1.4rem; }
    .todo { display: flex; gap: 8px; align-items: flex-start; margin: 0.3rem 0; }
    .todo .checkbox { font-size: 15px; line-height: 1.45; }
    .todo .done { text-decoration: line-through; color: #8c8a82; }
    blockquote { margin: 0.8rem 0; padding: 4px 14px; border-left: 3px solid #2f2e2a; color: #4e4d47; }
    .callout { display: flex; gap: 10px; padding: 12px 14px; border-radius: 8px; margin: 0.9rem 0; background: #f5f5f2; }
    .callout-blue { background: #eff6ff; }
    .callout-amber { background: #fffbeb; }
    .callout-green { background: #ecfdf5; }
    details { margin: 0.7rem 0; padding: 8px 12px; border: 1px solid #e6e5e0; border-radius: 6px; }
    summary { font-weight: 600; cursor: pointer; }
    .toggle-body { margin-top: 6px; }
    pre { background: #f5f5f3; border: 1px solid #e5e4df; border-radius: 6px; padding: 12px 14px; overflow-x: auto; font-size: 12.5px; line-height: 1.5; }
    code { font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; background: #f3f3f0; padding: 1px 4px; border-radius: 4px; font-size: 0.9em; }
    pre code { background: transparent; padding: 0; }
    hr { border: 0; border-top: 1px solid #e4e3de; margin: 1.4rem 0; }
    table { width: 100%; border-collapse: collapse; margin: 1rem 0; font-size: 13px; }
    th, td { border: 1px solid #deddd7; padding: 7px 10px; text-align: left; vertical-align: top; }
    th { background: #f7f7f5; font-weight: 600; }
    figure.drawing { margin: 1rem 0; padding: 10px; border: 1px solid #e6e5e0; border-radius: 8px; break-inside: avoid; }
    figure.drawing svg { width: 100%; height: auto; display: block; }
    figcaption { font-size: 11px; color: #6e6c64; margin-top: 6px; text-align: center; }
    @media print {
      body { padding: 0; }
      a { color: #1d4ed8; text-decoration: none; }
    }
  </style>
</head>
<body>
  <main>
    <h1 class="page-title">${escapeHtml(page.icon)} ${title}</h1>
    <div class="page-meta">Exporté depuis Atelier Notes le ${new Date().toLocaleDateString('fr-FR')}</div>
    ${tagsHtml}
    ${body}
  </main>
</body>
</html>`;
}

function docxParagraph(text: string, style?: string): string {
  const pPr = style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : '';
  return `<w:p>${pPr}<w:r><w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r></w:p>`;
}

function blockToDocxXml(block: Block): string {
  const text = stripHtml(block.content || '');
  switch (block.type) {
    case 'h1':
      return docxParagraph(text, 'Heading1');
    case 'h2':
      return docxParagraph(text, 'Heading2');
    case 'h3':
      return docxParagraph(text, 'Heading3');
    case 'bullet':
      return docxParagraph(`• ${text}`);
    case 'numbered':
      return docxParagraph(`- ${text}`);
    case 'todo':
      return docxParagraph(`${block.checked ? '☑' : '☐'} ${text}`);
    case 'quote':
      return docxParagraph(`« ${text} »`, 'Quote');
    case 'callout':
      return docxParagraph(`${block.calloutIcon ?? '💡'} ${text}`);
    case 'toggle': {
      const body = stripHtml(block.toggleBody || '');
      return docxParagraph(`▸ ${text}`) + (body ? docxParagraph(`  ${body}`) : '');
    }
    case 'code': {
      const lines = (block.content || '').split('\n');
      return lines.map((l) => docxParagraph(l, 'Code')).join('');
    }
    case 'divider':
      return docxParagraph('────────────────────────────────');
    case 'table': {
      if (!block.tableData) return '';
      const allRows = [block.tableData.headers, ...block.tableData.rows];
      const rowsXml = allRows
        .map(
          (row, rIdx) =>
            `<w:tr>${row
              .map(
                (cell) =>
                  `<w:tc><w:p><w:r>${
                    rIdx === 0 ? '<w:rPr><w:b/></w:rPr>' : ''
                  }<w:t xml:space="preserve">${escapeXml(stripHtml(cell))}</w:t></w:r></w:p></w:tc>`
              )
              .join('')}</w:tr>`
        )
        .join('');
      return `<w:tbl><w:tblPr><w:tblBorders><w:top w:val="single" w:sz="4" w:color="CCCCCC"/><w:left w:val="single" w:sz="4" w:color="CCCCCC"/><w:bottom w:val="single" w:sz="4" w:color="CCCCCC"/><w:right w:val="single" w:sz="4" w:color="CCCCCC"/><w:insideH w:val="single" w:sz="4" w:color="CCCCCC"/><w:insideV w:val="single" w:sz="4" w:color="CCCCCC"/></w:tblBorders></w:tblPr>${rowsXml}</w:tbl>`;
    }
    case 'database': {
      if (!block.databaseData) return '';
      const header = ['Titre', 'Statut', 'Priorité', 'Catégorie', 'Échéance'];
      const allRows = [
        header,
        ...block.databaseData.rows.map((r) => [
          r.title,
          r.status,
          r.priority,
          r.category || '',
          r.dueDate || '',
        ]),
      ];
      const rowsXml = allRows
        .map(
          (row, rIdx) =>
            `<w:tr>${row
              .map(
                (cell) =>
                  `<w:tc><w:p><w:r>${
                    rIdx === 0 ? '<w:rPr><w:b/></w:rPr>' : ''
                  }<w:t xml:space="preserve">${escapeXml(cell)}</w:t></w:r></w:p></w:tc>`
              )
              .join('')}</w:tr>`
        )
        .join('');
      return (
        docxParagraph(block.databaseData.title, 'Heading3') +
        `<w:tbl><w:tblPr><w:tblBorders><w:top w:val="single" w:sz="4" w:color="CCCCCC"/><w:left w:val="single" w:sz="4" w:color="CCCCCC"/><w:bottom w:val="single" w:sz="4" w:color="CCCCCC"/><w:right w:val="single" w:sz="4" w:color="CCCCCC"/><w:insideH w:val="single" w:sz="4" w:color="CCCCCC"/><w:insideV w:val="single" w:sz="4" w:color="CCCCCC"/></w:tblBorders></w:tblPr>${rowsXml}</w:tbl>`
      );
    }
    case 'drawing':
      return docxParagraph(
        `[Zone de dessin : ${block.drawingData?.title || 'Dessin'} (${
          block.drawingData?.strokes.length ?? 0
        } traits)]`
      );
    default:
      return text ? docxParagraph(text) : docxParagraph('');
  }
}

/**
 * Génère un fichier Word (.docx) OOXML valide entièrement en local via JSZip.
 */
export async function pageToDocxBytes(page: Page): Promise<Uint8Array> {
  const zip = new JSZip();

  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
</Types>`
  );

  zip.file(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`
  );

  zip.file(
    'word/_rels/document.xml.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`
  );

  zip.file(
    'word/styles.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:style w:type="paragraph" w:default="1" w:styleId="Normal">
    <w:name w:val="Normal"/>
    <w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri"/><w:sz w:val="22"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading1">
    <w:name w:val="heading 1"/>
    <w:pPr><w:spacing w:before="240" w:after="120"/></w:pPr>
    <w:rPr><w:b/><w:sz w:val="36"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading2">
    <w:name w:val="heading 2"/>
    <w:pPr><w:spacing w:before="200" w:after="80"/></w:pPr>
    <w:rPr><w:b/><w:sz w:val="28"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading3">
    <w:name w:val="heading 3"/>
    <w:pPr><w:spacing w:before="160" w:after="60"/></w:pPr>
    <w:rPr><w:b/><w:sz w:val="24"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Quote">
    <w:name w:val="Quote"/>
    <w:pPr><w:ind w:left="480"/></w:pPr>
    <w:rPr><w:i/><w:color w:val="555555"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Code">
    <w:name w:val="Code"/>
    <w:rPr><w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/><w:sz w:val="19"/></w:rPr>
  </w:style>
</w:styles>`
  );

  const paragraphsXml = [
    docxParagraph(`${page.icon} ${page.title || 'Sans titre'}`, 'Heading1'),
    ...(page.tags && page.tags.length > 0
      ? [docxParagraph(`Étiquettes : ${page.tags.map((t) => `#${t}`).join(' ')}`)]
      : []),
    ...page.blocks.map(blockToDocxXml),
  ].join('');

  zip.file(
    'word/document.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    ${paragraphsXml}
    <w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134"/></w:sectPr>
  </w:body>
</w:document>`
  );

  return zip.generateAsync({ type: 'uint8array' });
}
