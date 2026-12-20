import type { Page } from '../../types';
import { pageToDocxBytes, pageToStandaloneHtml } from './pageExportLogic';

function makeSlug(title: string): string {
  return (
    (title || 'note')
      .toLowerCase()
      .replace(/[^a-z0-9àâéèêîïôùûç]+/gi, '-')
      .replace(/^-|-$/g, '') || 'note'
  );
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadHtmlExport(page: Page): void {
  const html = pageToStandaloneHtml(page);
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  triggerDownload(blob, `${makeSlug(page.title)}.html`);
}

export async function downloadDocxExport(page: Page): Promise<void> {
  const bytes = await pageToDocxBytes(page);
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  });
  triggerDownload(blob, `${makeSlug(page.title)}.docx`);
}

/**
 * Imprime la page en PDF via une iframe cachée (compatible Electron et sandbox sans window.open).
 */
export function printPageAsPdf(page: Page): void {
  const html = pageToStandaloneHtml(page, { forPrint: true });
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.setAttribute('aria-hidden', 'true');
  document.body.appendChild(iframe);

  const cleanup = () => {
    window.setTimeout(() => {
      iframe.remove();
    }, 1500);
  };

  iframe.onload = () => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } finally {
      cleanup();
    }
  };
  iframe.srcdoc = html;
}
