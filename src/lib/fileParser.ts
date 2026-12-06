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

/**
 * Parses uploaded text, markdown, CSV, JSON, or PDF files client-side
 * so users can attach reference context to any Project.
 */
export async function extractTextFromFile(file: File): Promise<string> {
  const lower = file.name.toLowerCase();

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
