import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

const MAX_EXTRACTED_CHARS = 60_000;

/**
 * Parses uploaded text, markdown, CSV, JSON, or PDF files client-side
 * so users can attach reference context to any Project.
 */
export async function extractTextFromFile(file: File): Promise<string> {
  const lower = file.name.toLowerCase();

  if (lower.endsWith('.pdf') || file.type === 'application/pdf') {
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
