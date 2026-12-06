import type { ChatAttachment } from '../types';

const MAX_EXTRACTED_CHARS = 60_000;
const MAX_CHAT_FILE_CHARS = 30_000;
const MAX_IMAGE_DIM = 1280;

export function isImageFile(file: File): boolean {
  if (file.type.startsWith('image/')) return true;
  return /\.(png|jpe?g|webp|gif|bmp)$/i.test(file.name);
}

/**
 * Compresses & resizes an image client-side via Canvas so it stays crisp for AI vision
 * while keeping payload & Firestore storage tiny (~40-200 KB).
 */
export async function compressImageToDataUrl(file: File): Promise<{
  dataUrl: string;
  thumbnailUrl: string;
  mimeType: string;
}> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode image file.'));
      el.src = objectUrl;
    });

    let { width, height } = img;
    if (width > MAX_IMAGE_DIM || height > MAX_IMAGE_DIM) {
      const scale = MAX_IMAGE_DIM / Math.max(width, height);
      width = Math.round(width * scale);
      height = Math.round(height * scale);
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable.');
    ctx.drawImage(img, 0, 0, width, height);

    const mimeType = 'image/jpeg';
    let dataUrl = canvas.toDataURL(mimeType, 0.82);
    if (dataUrl.length > 350_000) {
      dataUrl = canvas.toDataURL(mimeType, 0.65);
    }

    // Generate tiny ~5KB thumbnail for ultra-lean Firestore storage
    const thumbScale = Math.min(1, 220 / Math.max(width, height));
    const tCanvas = document.createElement('canvas');
    tCanvas.width = Math.max(1, Math.round(width * thumbScale));
    tCanvas.height = Math.max(1, Math.round(height * thumbScale));
    const tCtx = tCanvas.getContext('2d');
    let thumbnailUrl = dataUrl;
    if (tCtx) {
      tCtx.drawImage(img, 0, 0, tCanvas.width, tCanvas.height);
      thumbnailUrl = tCanvas.toDataURL('image/jpeg', 0.6);
    }

    return { dataUrl, thumbnailUrl, mimeType };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Parses an image or document file into a ready-to-send ChatAttachment.
 */
export async function parseChatAttachment(file: File): Promise<ChatAttachment> {
  const id = `att-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

  if (isImageFile(file)) {
    const { dataUrl, thumbnailUrl, mimeType } = await compressImageToDataUrl(file);
    return {
      id,
      kind: 'image',
      name: file.name || 'image.jpg',
      mimeType,
      size: file.size,
      dataUrl,
      thumbnailUrl,
    };
  }

  const text = await extractTextFromFile(file);
  return {
    id,
    kind: 'file',
    name: file.name,
    mimeType: file.type || 'text/plain',
    size: file.size,
    extractedText: text.slice(0, MAX_CHAT_FILE_CHARS),
  };
}

function decodeXmlText(xml: string): string {
  return xml
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
}

async function extractDocxText(buffer: ArrayBuffer): Promise<string> {
  const JSZip = (await import('jszip')).default;
  const zip = await JSZip.loadAsync(buffer);
  const docXml = await zip.file('word/document.xml')?.async('string');
  if (!docXml) throw new Error('Invalid .docx file.');
  const paragraphs = docXml.split(/<\/w:p>/i).map((p) => {
    const runs = Array.from(p.matchAll(/<w:t[^>]*>([\s\S]*?)<\/w:t>/gi)).map((m) =>
      decodeXmlText(m[1])
    );
    return runs.join('').trim();
  });
  return paragraphs.filter(Boolean).join('\n');
}

async function extractXlsxText(buffer: ArrayBuffer): Promise<string> {
  const JSZip = (await import('jszip')).default;
  const zip = await JSZip.loadAsync(buffer);

  // Load shared strings table if present
  const sharedStrings: string[] = [];
  const ssXml = await zip.file('xl/sharedStrings.xml')?.async('string');
  if (ssXml) {
    for (const si of ssXml.split(/<\/si>/i)) {
      const texts = Array.from(si.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/gi)).map((m) =>
        decodeXmlText(m[1])
      );
      if (texts.length > 0) sharedStrings.push(texts.join(''));
    }
  }

  const sheetPaths = Object.keys(zip.files)
    .filter((p) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(p))
    .sort();
  if (sheetPaths.length === 0) throw new Error('No worksheets found in .xlsx file.');

  const out: string[] = [];
  for (let sIdx = 0; sIdx < Math.min(sheetPaths.length, 5); sIdx++) {
    const xml = await zip.file(sheetPaths[sIdx])?.async('string');
    if (!xml) continue;
    const rows: string[] = [];
    for (const rowMatch of xml.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/gi)) {
      const cells: string[] = [];
      for (const cellMatch of rowMatch[1].matchAll(/<c([^>]*)>([\s\S]*?)<\/c>/gi)) {
        const attrs = cellMatch[1];
        const inner = cellMatch[2];
        const typeMatch = /\bt="([^"]+)"/.exec(attrs);
        const cellType = typeMatch ? typeMatch[1] : '';
        let val = '';
        if (cellType === 'inlineStr') {
          val = Array.from(inner.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/gi))
            .map((m) => decodeXmlText(m[1]))
            .join('');
        } else {
          const vMatch = /<v[^>]*>([\s\S]*?)<\/v>/i.exec(inner);
          const raw = vMatch ? decodeXmlText(vMatch[1]) : '';
          val = cellType === 's' ? sharedStrings[Number(raw)] ?? raw : raw;
        }
        cells.push(val.replace(/[\r\n]+/g, ' ').trim());
      }
      if (cells.some(Boolean)) {
        rows.push(cells.join(', '));
      }
      if (rows.length >= 250) break;
    }
    if (rows.length > 0) {
      out.push(`[Sheet ${sIdx + 1}]\n${rows.join('\n')}`);
    }
  }
  return out.join('\n\n');
}

async function extractPptxText(buffer: ArrayBuffer): Promise<string> {
  const JSZip = (await import('jszip')).default;
  const zip = await JSZip.loadAsync(buffer);
  const slidePaths = Object.keys(zip.files)
    .filter((p) => /^ppt\/slides\/slide\d+\.xml$/i.test(p))
    .sort((a, b) => {
      const na = Number(/slide(\d+)\.xml/i.exec(a)?.[1] || 0);
      const nb = Number(/slide(\d+)\.xml/i.exec(b)?.[1] || 0);
      return na - nb;
    });
  if (slidePaths.length === 0) throw new Error('No slides found in .pptx file.');

  const out: string[] = [];
  for (let i = 0; i < slidePaths.length; i++) {
    const xml = await zip.file(slidePaths[i])?.async('string');
    if (!xml) continue;
    const texts = Array.from(xml.matchAll(/<a:t[^>]*>([\s\S]*?)<\/a:t>/gi))
      .map((m) => decodeXmlText(m[1]).trim())
      .filter(Boolean);
    if (texts.length > 0) {
      out.push(`[Slide ${i + 1}]\n${texts.join('\n')}`);
    }
  }
  return out.join('\n\n');
}

/**
 * Parses uploaded text, markdown, CSV, JSON, Office (.docx/.xlsx/.pptx), or PDF files client-side
 * so users can attach reference context to Chat, Projects, and Cowork.
 */
export async function extractTextFromFile(file: File): Promise<string> {
  const lower = file.name.toLowerCase();

  if (lower.endsWith('.docx')) {
    const text = await extractDocxText(await file.arrayBuffer());
    return text.slice(0, MAX_EXTRACTED_CHARS);
  }

  if (lower.endsWith('.xlsx')) {
    const text = await extractXlsxText(await file.arrayBuffer());
    return text.slice(0, MAX_EXTRACTED_CHARS);
  }

  if (lower.endsWith('.pptx')) {
    const text = await extractPptxText(await file.arrayBuffer());
    return text.slice(0, MAX_EXTRACTED_CHARS);
  }

  if (lower.endsWith('.pdf') || file.type === 'application/pdf') {
    const [pdfjsLib, workerMod] = await Promise.all([
      import('pdfjs-dist'),
      import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
    ]);
    pdfjsLib.GlobalWorkerOptions.workerSrc = workerMod.default;
    const buffer = await file.arrayBuffer();
    const pdf = await pdfjsLib.getDocument({ data: buffer }).promise;
    const chunks: string[] = [];
    let totalChars = 0;

    for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
      const page = await pdf.getPage(pageNum);
      const textContent = await page.getTextContent();
      const pageText = textContent.items
        .map((item) => ('str' in item ? item.str : ''))
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();

      if (pageText) {
        const labeled = `[Page ${pageNum}]\n${pageText}`;
        chunks.push(labeled);
        totalChars += labeled.length;
      }

      if (totalChars >= MAX_EXTRACTED_CHARS) {
        break;
      }
    }

    const joined = chunks.join('\n\n').slice(0, MAX_EXTRACTED_CHARS);
    if (!joined.trim()) {
      throw new Error('No selectable text found in this PDF.');
    }
    return joined;
  }

  // Plain text / Markdown / CSV / JSON / code files
  const text = await file.text();
  return text.slice(0, MAX_EXTRACTED_CHARS);
}
