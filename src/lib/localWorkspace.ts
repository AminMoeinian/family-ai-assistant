import { compressImageToDataUrl, extractTextFromFile, isImageFile } from './fileParser';

export interface WorkspaceFile {
  id: string;
  name: string;
  size: number;
  content: string;
  source: 'folder' | 'upload';
  kind?: 'text' | 'image';
  dataUrl?: string;
  mimeType?: string;
}

interface DirEntryLike {
  kind: 'file' | 'directory';
  name: string;
  getFile?: () => Promise<File>;
  values?: () => AsyncIterable<DirEntryLike>;
}

interface DirHandleLike {
  name: string;
  values: () => AsyncIterable<DirEntryLike>;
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

const SKIP_DIRS = new Set([
  'node_modules',
  '.git',
  '.next',
  'dist',
  'build',
  'out',
  '__pycache__',
  '.venv',
  'venv',
  '.idea',
  '.vscode',
  '.cache',
  'coverage',
]);

const READABLE_EXT =
  /\.(docx|xlsx|pptx|pdf|txt|md|markdown|csv|tsv|json|jsonl|xml|yaml|yml|toml|ini|conf|cfg|env\.example|sql|html|htm|css|scss|less|js|jsx|mjs|cjs|ts|tsx|py|java|kt|swift|go|rs|c|cpp|cc|h|hpp|cs|php|rb|sh|bash|zsh|tex|log|svg|rtf)$/i;

const MAX_READABLE_FILES = 40;
const MAX_VISUAL_IMAGES = 8;
const MAX_TREE_ENTRIES = 300;
const MAX_SCAN_DEPTH = 4;

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function buildManifestFile(
  folderName: string,
  treeEntries: string[],
  readableCount: number,
  imageCount: number
): WorkspaceFile {
  const summary = [
    `Folder: ${folderName}`,
    `Total items indexed: ${treeEntries.length}${treeEntries.length >= MAX_TREE_ENTRIES ? '+' : ''}`,
    `Text/Office/PDF files extracted: ${readableCount}`,
    `Images attached directly for visual analysis: ${imageCount}`,
    '',
    'Directory listing:',
    ...treeEntries.map((line) => `- ${line}`),
  ].join('\n');

  return {
    id: `dir-manifest-${folderName}`,
    name: `[Folder Structure: ${folderName}]`,
    size: summary.length,
    content: summary,
    source: 'folder',
  };
}

/**
 * Opens a user-selected local folder via the browser File System Access API (Chrome/Edge/Brave/Arc),
 * recursively scans subfolders (up to depth 4), indexes the full directory tree, and extracts text
 * from up to 40 Office (.docx/.xlsx/.pptx), PDF, code, and text files.
 */
export async function pickLocalFolder(): Promise<{
  folderName: string;
  handle: DirHandleLike;
  files: WorkspaceFile[];
  totalIndexed: number;
}> {
  const picker = (window as unknown as { showDirectoryPicker: () => Promise<DirHandleLike> })
    .showDirectoryPicker;
  const handle = await picker();
  const files: WorkspaceFile[] = [];
  const treeEntries: string[] = [];
  let imageCount = 0;

  const scanDir = async (dir: { values?: () => AsyncIterable<DirEntryLike> }, prefix: string, depth: number) => {
    if (!dir.values || depth > MAX_SCAN_DEPTH) return;
    for await (const entry of dir.values()) {
      if (entry.name.startsWith('.') && entry.name !== '.env.example') continue;

      if (entry.kind === 'directory') {
        if (SKIP_DIRS.has(entry.name)) continue;
        const relDir = prefix ? `${prefix}/${entry.name}/` : `${entry.name}/`;
        if (treeEntries.length < MAX_TREE_ENTRIES) {
          treeEntries.push(`${relDir} (folder)`);
        }
        await scanDir(entry, prefix ? `${prefix}/${entry.name}` : entry.name, depth + 1);
      } else if (entry.kind === 'file' && entry.getFile) {
        const relPath = prefix ? `${prefix}/${entry.name}` : entry.name;
        try {
          const file = await entry.getFile();
          if (treeEntries.length < MAX_TREE_ENTRIES) {
            treeEntries.push(`${relPath} (${formatBytes(file.size)})`);
          }
          if (isImageFile(file) && imageCount < MAX_VISUAL_IMAGES && file.size > 0 && file.size <= 15 * 1024 * 1024) {
            const { dataUrl, mimeType } = await compressImageToDataUrl(file);
            imageCount++;
            files.push({
              id: `dir-img-${relPath}-${file.lastModified}`,
              name: relPath,
              size: file.size,
              content: `[Image attached visually as Image #${imageCount}: ${relPath}]`,
              source: 'folder',
              kind: 'image',
              dataUrl,
              mimeType,
            });
          } else if (
            files.length < MAX_READABLE_FILES &&
            READABLE_EXT.test(entry.name) &&
            file.size > 0 &&
            file.size <= 12 * 1024 * 1024
          ) {
            const text = await extractTextFromFile(file);
            if (text.trim()) {
              files.push({
                id: `dir-${relPath}-${file.lastModified}`,
                name: relPath,
                size: file.size,
                content: text.slice(0, 25000),
                source: 'folder',
                kind: 'text',
              });
            }
          }
        } catch {
          // Keep entry in tree even if unreadable
          if (treeEntries.length < MAX_TREE_ENTRIES && !treeEntries.some((t) => t.startsWith(relPath))) {
            treeEntries.push(`${relPath} (unreadable)`);
          }
        }
      }
    }
  };

  await scanDir(handle, '', 0);

  const textCount = files.filter((f) => f.kind !== 'image').length;
  const manifest = buildManifestFile(handle.name, treeEntries, textCount, imageCount);
  return {
    folderName: handle.name,
    handle,
    files: [manifest, ...files],
    totalIndexed: treeEntries.length,
  };
}

/**
 * Universal folder reader fallback (Safari, Firefox, mobile) using `<input type="file" webkitdirectory />`.
 */
export async function readFolderFromFileList(fileList: FileList): Promise<{
  folderName: string;
  files: WorkspaceFile[];
  totalIndexed: number;
}> {
  const rawFiles = Array.from(fileList);
  const firstRel = (rawFiles[0] as File & { webkitRelativePath?: string })?.webkitRelativePath || '';
  const folderName = firstRel.split('/')[0] || 'Selected Folder';

  const files: WorkspaceFile[] = [];
  const treeEntries: string[] = [];
  let imageCount = 0;

  for (const file of rawFiles) {
    const relFull = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
    const segments = relFull.split('/');
    if (segments.some((seg) => SKIP_DIRS.has(seg) || (seg.startsWith('.') && seg !== '.env.example'))) {
      continue;
    }
    const relPath = segments.length > 1 ? segments.slice(1).join('/') : file.name;
    if (treeEntries.length < MAX_TREE_ENTRIES) {
      treeEntries.push(`${relPath} (${formatBytes(file.size)})`);
    }

    if (isImageFile(file) && imageCount < MAX_VISUAL_IMAGES && file.size > 0 && file.size <= 15 * 1024 * 1024) {
      try {
        const { dataUrl, mimeType } = await compressImageToDataUrl(file);
        imageCount++;
        files.push({
          id: `dir-img-${relPath}-${file.lastModified}`,
          name: relPath,
          size: file.size,
          content: `[Image attached visually as Image #${imageCount}: ${relPath}]`,
          source: 'folder',
          kind: 'image',
          dataUrl,
          mimeType,
        });
      } catch {
        // skip unreadable image
      }
    } else if (
      files.length < MAX_READABLE_FILES &&
      READABLE_EXT.test(file.name) &&
      file.size > 0 &&
      file.size <= 12 * 1024 * 1024
    ) {
      try {
        const text = await extractTextFromFile(file);
        if (text.trim()) {
          files.push({
            id: `dir-${relPath}-${file.lastModified}`,
            name: relPath,
            size: file.size,
            content: text.slice(0, 25000),
            source: 'folder',
            kind: 'text',
          });
        }
      } catch {
        // skip unreadable file
      }
    }
  }

  const textCount = files.filter((f) => f.kind !== 'image').length;
  const manifest = buildManifestFile(folderName, treeEntries, textCount, imageCount);
  return {
    folderName,
    files: [manifest, ...files],
    totalIndexed: treeEntries.length,
  };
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
