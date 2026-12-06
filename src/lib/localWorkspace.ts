import { extractTextFromFile } from './fileParser';

export interface WorkspaceFile {
  id: string;
  name: string;
  size: number;
  content: string;
  source: 'folder' | 'upload';
}

interface DirHandleLike {
  name: string;
  values: () => AsyncIterable<{
    kind: 'file' | 'directory';
    name: string;
    getFile?: () => Promise<File>;
  }>;
  getFileHandle: (
    name: string,
    options?: { create?: boolean }
  ) => Promise<{
    createWritable: () => Promise<{
      write: (data: string | Blob) => Promise<void>;
      close: () => Promise<void>;
    }>;
  }>;
}

export function supportsLocalFolderPicker(): boolean {
  return typeof window !== 'undefined' && 'showDirectoryPicker' in window;
}

const READABLE_EXT = /\.(txt|md|markdown|csv|json|pdf|html|css|js|ts|tsx|py|xml|yaml|yml)$/i;

/**
 * Opens a user-selected local folder via the browser File System Access API (Chrome/Edge)
 * and reads up to 15 text/PDF files safely in memory.
 */
export async function pickLocalFolder(): Promise<{
  folderName: string;
  handle: DirHandleLike;
  files: WorkspaceFile[];
}> {
  const picker = (window as unknown as { showDirectoryPicker: () => Promise<DirHandleLike> })
    .showDirectoryPicker;
  const handle = await picker();
  const files: WorkspaceFile[] = [];

  for await (const entry of handle.values()) {
    if (files.length >= 15) break;
    if (entry.kind !== 'file' || !entry.getFile) continue;
    if (!READABLE_EXT.test(entry.name)) continue;

    try {
      const file = await entry.getFile();
      if (file.size > 8 * 1024 * 1024) continue;
      const text = await extractTextFromFile(file);
      files.push({
        id: `dir-${entry.name}-${file.lastModified}`,
        name: entry.name,
        size: file.size,
        content: text.slice(0, 25000),
        source: 'folder',
      });
    } catch {
      // Skip unreadable files
    }
  }

  return { folderName: handle.name, handle, files };
}

/**
 * Saves a generated deliverable directly into the connected local folder.
 */
export async function saveFileToLocalFolder(
  handle: DirHandleLike,
  fileName: string,
  content: string
): Promise<void> {
  const safeName = fileName.replace(/[^a-zA-Z0-9._\-\u0600-\u06FF ]/g, '_');
  const fileHandle = await handle.getFileHandle(safeName, { create: true });
  const writable = await fileHandle.createWritable();
  await writable.write(content);
  await writable.close();
}

export function downloadBlob(fileName: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * Exports a Markdown/text document as a Word-compatible `.doc` file with full Persian RTL + English support.
 */
export function exportDocumentAsWord(title: string, markdownContent: string, isRtl: boolean): void {
  const safeTitle = title
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
  const escaped = markdownContent
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/^### (.+)$/gm, '<h3>$1</h3>')
    .replace(/^## (.+)$/gm, '<h2>$1</h2>')
    .replace(/^# (.+)$/gm, '<h1>$1</h1>')
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\n/g, '<br/>');

  const html = `<!DOCTYPE html>
<html dir="${isRtl ? 'rtl' : 'ltr'}">
<head>
<meta charset="utf-8" />
<title>${safeTitle}</title>
<style>
  body { font-family: Tahoma, Arial, sans-serif; line-height: 1.8; color: #1c1917; max-width: 780px; margin: 40px auto; }
  h1, h2, h3 { color: #c25e3e; }
</style>
</head>
<body>${escaped}</body>
</html>`;

  const safe = (title || 'hearth-document').replace(/[^a-zA-Z0-9._\-\u0600-\u06FF ]/g, '_');
  downloadBlob(`${safe}.doc`, html, 'application/msword;charset=utf-8');
}

export interface SlideItem {
  title: string;
  subtitle?: string;
  bullets: string[];
  notes?: string;
}

function escapeHtml(raw: string): string {
  return (raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Exports a slide deck as a standalone, printable HTML presentation (works offline & prints cleanly to PDF).
 */
export function exportSlidesAsHtml(deckTitle: string, slides: SlideItem[], isRtl: boolean): void {
  const safeDeckTitle = escapeHtml(deckTitle || 'Hearth Slides');
  const slidesHtml = slides
    .map(
      (s, idx) => `
    <section class="slide">
      <div class="slide-num">${idx + 1} / ${slides.length}</div>
      <h1>${escapeHtml(s.title)}</h1>
      ${s.subtitle ? `<p class="sub">${escapeHtml(s.subtitle)}</p>` : ''}
      <ul>${s.bullets.map((b) => `<li>${escapeHtml(b)}</li>`).join('')}</ul>
      ${s.notes ? `<div class="notes">${escapeHtml(s.notes)}</div>` : ''}
    </section>`
    )
    .join('\n');

  const html = `<!DOCTYPE html>
<html dir="${isRtl ? 'rtl' : 'ltr'}">
<head>
<meta charset="utf-8" />
<title>${safeDeckTitle}</title>
<link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;600;700&family=Vazirmatn:wght@400;600;700&display=swap" rel="stylesheet" />
<style>
  body { margin: 0; background: #faf9f6; font-family: 'Vazirmatn', 'Plus Jakarta Sans', sans-serif; color: #1c1917; }
  .slide { min-height: 92vh; max-width: 960px; margin: 24px auto; padding: 56px; background: #fff; border-radius: 24px; border: 1px solid #e7e3da; box-shadow: 0 12px 30px rgba(0,0,0,0.05); page-break-after: always; display: flex; flex-direction: column; justify-content: center; position: relative; }
  .slide-num { position: absolute; top: 24px; inset-inline-end: 32px; font-size: 13px; color: #78716c; }
  h1 { color: #c25e3e; font-size: 36px; margin: 0 0 12px; }
  .sub { font-size: 18px; color: #57534e; margin: 0 0 28px; }
  ul { font-size: 20px; line-height: 1.9; padding-inline-start: 28px; }
  li { margin-bottom: 12px; }
  .notes { margin-top: auto; padding-top: 24px; border-top: 1px dashed #e7e3da; font-size: 13px; color: #78716c; }
  @media print { body { background: #fff; } .slide { box-shadow: none; border: none; margin: 0; } }
</style>
</head>
<body>${slidesHtml}</body>
</html>`;

  const safe = (deckTitle || 'hearth-slides').replace(/[^a-zA-Z0-9._\-\u0600-\u06FF ]/g, '_');
  downloadBlob(`${safe}-slides.html`, html, 'text/html;charset=utf-8');
}
