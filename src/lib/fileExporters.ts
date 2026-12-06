/**
 * Native client-side file exporters (all heavy libraries lazy-loaded on demand):
 * - Genuine Word (.docx) via `docx` with full Persian RTL support
 * - Genuine Excel (.xlsx) OOXML via `jszip` with styled headers, numeric cells, auto widths & RTL sheet view
 * - Genuine PowerPoint (.pptx) OOXML (16:9) via `jszip` with warm executive theme & RTL support
 * - Vector-sharp PDF via styled print-to-PDF sheet (100% crisp Persian ligatures & tables)
 */

import type { SlideItem } from './localWorkspace';

function xmlEscape(str: string): string {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function htmlEscape(str: string): string {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function hasPersianText(text: string): boolean {
  return /[\u0600-\u06FF]/.test(text || '');
}

export function sanitizeFileName(name: string, fallback = 'hearth-file'): string {
  const cleaned = (name || fallback)
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  return cleaned || fallback;
}

export function triggerDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function downloadTextFile(
  fileName: string,
  content: string,
  mimeType = 'text/plain;charset=utf-8'
): void {
  const bom = mimeType.includes('csv') ? '\uFEFF' : '';
  triggerDownload(new Blob([bom + content], { type: mimeType }), fileName);
}

const LANG_EXTENSIONS: Record<string, { ext: string; mime: string }> = {
  html: { ext: 'html', mime: 'text/html;charset=utf-8' },
  htm: { ext: 'html', mime: 'text/html;charset=utf-8' },
  svg: { ext: 'svg', mime: 'image/svg+xml;charset=utf-8' },
  css: { ext: 'css', mime: 'text/css;charset=utf-8' },
  js: { ext: 'js', mime: 'text/javascript;charset=utf-8' },
  javascript: { ext: 'js', mime: 'text/javascript;charset=utf-8' },
  jsx: { ext: 'jsx', mime: 'text/javascript;charset=utf-8' },
  ts: { ext: 'ts', mime: 'text/typescript;charset=utf-8' },
  typescript: { ext: 'ts', mime: 'text/typescript;charset=utf-8' },
  tsx: { ext: 'tsx', mime: 'text/typescript;charset=utf-8' },
  py: { ext: 'py', mime: 'text/x-python;charset=utf-8' },
  python: { ext: 'py', mime: 'text/x-python;charset=utf-8' },
  json: { ext: 'json', mime: 'application/json;charset=utf-8' },
  csv: { ext: 'csv', mime: 'text/csv;charset=utf-8' },
  sql: { ext: 'sql', mime: 'application/sql;charset=utf-8' },
  md: { ext: 'md', mime: 'text/markdown;charset=utf-8' },
  markdown: { ext: 'md', mime: 'text/markdown;charset=utf-8' },
  sh: { ext: 'sh', mime: 'text/x-shellscript;charset=utf-8' },
  bash: { ext: 'sh', mime: 'text/x-shellscript;charset=utf-8' },
  yaml: { ext: 'yaml', mime: 'text/yaml;charset=utf-8' },
  yml: { ext: 'yml', mime: 'text/yaml;charset=utf-8' },
  xml: { ext: 'xml', mime: 'application/xml;charset=utf-8' },
  java: { ext: 'java', mime: 'text/x-java-source;charset=utf-8' },
  cpp: { ext: 'cpp', mime: 'text/x-c++src;charset=utf-8' },
  c: { ext: 'c', mime: 'text/x-csrc;charset=utf-8' },
  go: { ext: 'go', mime: 'text/x-go;charset=utf-8' },
  rs: { ext: 'rs', mime: 'text/x-rust;charset=utf-8' },
  rust: { ext: 'rs', mime: 'text/x-rust;charset=utf-8' },
};

export function getFileMetaForLanguage(lang: string): { ext: string; mime: string } {
  const key = (lang || '').toLowerCase().trim();
  return LANG_EXTENSIONS[key] || { ext: 'txt', mime: 'text/plain;charset=utf-8' };
}

/**
 * Parses CSV or Markdown table text into a 2D array of cell strings.
 */
export function parseTabularText(raw: string): string[][] {
  const trimmed = (raw || '').trim();
  if (!trimmed) return [];
  const lines = trimmed.split(/\r?\n/).filter((l) => l.trim().length > 0);

  // Detect Markdown pipe table (e.g. | A | B |)
  if (lines.length >= 2 && lines[0].includes('|') && /^\s*\|?[\s:-]+\|/.test(lines[1])) {
    return lines
      .filter((_, idx) => idx !== 1) // skip separator row
      .map((line) =>
        line
          .trim()
          .replace(/^\|/, '')
          .replace(/\|$/, '')
          .split('|')
          .map((c) => c.trim())
      );
  }

  // Standard RFC-4180 CSV parser
  return lines.map((line) => {
    const cells: string[] = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === ',' && !inQuotes) {
        cells.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    cells.push(cur.trim());
    return cells;
  });
}

// =============================================================================
// 1. Native Word (.docx) Exporter
// =============================================================================

export async function exportToDocx(
  title: string,
  markdown: string,
  forceRtl?: boolean
): Promise<void> {
  const docx = await import('docx');
  const {
    AlignmentType,
    BorderStyle,
    Document,
    HeadingLevel,
    Packer,
    Paragraph,
    ShadingType,
    Table,
    TableCell,
    TableRow,
    TextRun,
    WidthType,
  } = docx;

  const isRtl = forceRtl ?? hasPersianText(`${title}\n${markdown}`);
  const fontName = isRtl ? 'Tahoma' : 'Calibri';

  const makeRuns = (text: string, baseOpts: { bold?: boolean; size?: number; color?: string } = {}) => {
    const tokens = text.split(/(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g).filter(Boolean);
    return tokens.map((tok) => {
      if (tok.startsWith('**') && tok.endsWith('**')) {
        return new TextRun({
          text: tok.slice(2, -2),
          bold: true,
          font: fontName,
          size: baseOpts.size ?? 22,
          color: baseOpts.color ?? '1C1917',
          rightToLeft: isRtl,
        });
      }
      if (tok.startsWith('`') && tok.endsWith('`')) {
        return new TextRun({
          text: tok.slice(1, -1),
          font: 'Consolas',
          size: 20,
          color: 'C25E3E',
        });
      }
      if (tok.startsWith('*') && tok.endsWith('*') && tok.length > 2) {
        return new TextRun({
          text: tok.slice(1, -1),
          italics: true,
          font: fontName,
          size: baseOpts.size ?? 22,
          color: baseOpts.color ?? '1C1917',
          rightToLeft: isRtl,
        });
      }
      return new TextRun({
        text: tok,
        bold: baseOpts.bold,
        font: fontName,
        size: baseOpts.size ?? 22,
        color: baseOpts.color ?? '1C1917',
        rightToLeft: isRtl,
      });
    });
  };

  const children: Array<InstanceType<typeof Paragraph> | InstanceType<typeof Table>> = [];

  if (title) {
    children.push(
      new Paragraph({
        heading: HeadingLevel.TITLE,
        bidirectional: isRtl,
        alignment: isRtl ? AlignmentType.RIGHT : AlignmentType.LEFT,
        spacing: { after: 240 },
        children: [
          new TextRun({
            text: title,
            bold: true,
            size: 36,
            color: 'C25E3E',
            font: fontName,
            rightToLeft: isRtl,
          }),
        ],
      })
    );
  }

  const lines = (markdown || '').split(/\r?\n/);
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // Markdown table block
    if (
      trimmed.includes('|') &&
      i + 1 < lines.length &&
      /^\s*\|?[\s:-]+\|/.test(lines[i + 1])
    ) {
      const tableLines: string[] = [];
      while (i < lines.length && lines[i].includes('|')) {
        tableLines.push(lines[i]);
        i++;
      }
      const rows = parseTabularText(tableLines.join('\n'));
      if (rows.length > 0) {
        const colCount = Math.max(...rows.map((r) => r.length));
        children.push(
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            visuallyRightToLeft: isRtl,
            rows: rows.map(
              (row, rIdx) =>
                new TableRow({
                  tableHeader: rIdx === 0,
                  children: Array.from({ length: colCount }, (_, cIdx) => {
                    const val = row[cIdx] ?? '';
                    return new TableCell({
                      shading:
                        rIdx === 0
                          ? { type: ShadingType.SOLID, color: 'C25E3E', fill: 'C25E3E' }
                          : rIdx % 2 === 0
                            ? { type: ShadingType.SOLID, color: 'FAF9F6', fill: 'FAF9F6' }
                            : undefined,
                      borders: {
                        top: { style: BorderStyle.SINGLE, size: 4, color: 'E7E3DA' },
                        bottom: { style: BorderStyle.SINGLE, size: 4, color: 'E7E3DA' },
                        left: { style: BorderStyle.SINGLE, size: 4, color: 'E7E3DA' },
                        right: { style: BorderStyle.SINGLE, size: 4, color: 'E7E3DA' },
                      },
                      children: [
                        new Paragraph({
                          bidirectional: isRtl,
                          alignment: isRtl ? AlignmentType.RIGHT : AlignmentType.LEFT,
                          spacing: { before: 60, after: 60 },
                          children: makeRuns(val, {
                            bold: rIdx === 0,
                            color: rIdx === 0 ? 'FFFFFF' : '1C1917',
                            size: 20,
                          }),
                        }),
                      ],
                    });
                  }),
                })
            ),
          })
        );
      }
      continue;
    }

    // Headings
    if (trimmed.startsWith('### ')) {
      children.push(
        new Paragraph({
          heading: HeadingLevel.HEADING_3,
          bidirectional: isRtl,
          alignment: isRtl ? AlignmentType.RIGHT : AlignmentType.LEFT,
          spacing: { before: 180, after: 80 },
          children: makeRuns(trimmed.slice(4), { bold: true, size: 24, color: '9A4328' }),
        })
      );
    } else if (trimmed.startsWith('## ')) {
      children.push(
        new Paragraph({
          heading: HeadingLevel.HEADING_2,
          bidirectional: isRtl,
          alignment: isRtl ? AlignmentType.RIGHT : AlignmentType.LEFT,
          spacing: { before: 220, after: 100 },
          children: makeRuns(trimmed.slice(3), { bold: true, size: 28, color: 'C25E3E' }),
        })
      );
    } else if (trimmed.startsWith('# ')) {
      children.push(
        new Paragraph({
          heading: HeadingLevel.HEADING_1,
          bidirectional: isRtl,
          alignment: isRtl ? AlignmentType.RIGHT : AlignmentType.LEFT,
          spacing: { before: 260, after: 120 },
          children: makeRuns(trimmed.slice(2), { bold: true, size: 32, color: 'C25E3E' }),
        })
      );
    } else if (/^[-*•]\s+/.test(trimmed)) {
      children.push(
        new Paragraph({
          bullet: { level: 0 },
          bidirectional: isRtl,
          alignment: isRtl ? AlignmentType.RIGHT : AlignmentType.LEFT,
          spacing: { after: 80 },
          children: makeRuns(trimmed.replace(/^[-*•]\s+/, '')),
        })
      );
    } else if (/^\d+[.)]\s+/.test(trimmed)) {
      children.push(
        new Paragraph({
          bidirectional: isRtl,
          alignment: isRtl ? AlignmentType.RIGHT : AlignmentType.LEFT,
          spacing: { after: 80 },
          children: makeRuns(trimmed),
        })
      );
    } else if (trimmed.startsWith('```')) {
      // Skip fence delimiter lines
      i++;
      const codeLines: string[] = [];
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i++;
      }
      if (codeLines.length > 0) {
        children.push(
          new Paragraph({
            spacing: { before: 100, after: 100 },
            shading: { type: ShadingType.SOLID, color: 'F4F2EC', fill: 'F4F2EC' },
            children: [
              new TextRun({
                text: codeLines.join('\n'),
                font: 'Consolas',
                size: 18,
                color: '292524',
              }),
            ],
          })
        );
      }
    } else {
      children.push(
        new Paragraph({
          bidirectional: isRtl,
          alignment: isRtl ? AlignmentType.RIGHT : AlignmentType.LEFT,
          spacing: { after: 120 },
          children: makeRuns(trimmed),
        })
      );
    }
    i++;
  }

  const doc = new Document({
    sections: [
      {
        properties: {},
        children,
      },
    ],
  });

  const blob = await Packer.toBlob(doc);
  triggerDownload(blob, `${sanitizeFileName(title, 'hearth-document')}.docx`);
}

// =============================================================================
// 2. Native Excel (.xlsx) OOXML Exporter via JSZip
// =============================================================================

function colIndexToLetter(idx: number): string {
  let n = idx + 1;
  let s = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    s = String.fromCharCode(65 + rem) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

export async function exportToXlsx(
  title: string,
  rowsOrRaw: string[][] | string,
  forceRtl?: boolean
): Promise<void> {
  const JSZip = (await import('jszip')).default;
  const rows = typeof rowsOrRaw === 'string' ? parseTabularText(rowsOrRaw) : rowsOrRaw;
  if (rows.length === 0) return;

  const isRtl =
    forceRtl ??
    hasPersianText(
      `${title}\n${rows
        .slice(0, 6)
        .map((r) => r.join(' '))
        .join('\n')}`
    );

  const colCount = Math.max(...rows.map((r) => r.length));
  const colWidths = Array.from({ length: colCount }, (_, c) => {
    let maxLen = 10;
    for (const r of rows) {
      const len = String(r[c] ?? '').length;
      if (len > maxLen) maxLen = len;
    }
    return Math.min(48, maxLen + 4);
  });

  const colsXml = colWidths
    .map((w, idx) => `<col min="${idx + 1}" max="${idx + 1}" width="${w}" customWidth="1"/>`)
    .join('');

  const sheetRowsXml = rows
    .map((row, rIdx) => {
      const rowNum = rIdx + 1;
      const cellsXml = Array.from({ length: colCount }, (_, cIdx) => {
        const ref = `${colIndexToLetter(cIdx)}${rowNum}`;
        const rawVal = String(row[cIdx] ?? '').trim();
        const styleId = rIdx === 0 ? 1 : rIdx % 2 === 0 ? 2 : 0;

        // Detect clean numeric value (excluding leading-zero IDs/phone numbers)
        const normalizedNum = rawVal.replace(/,/g, '');
        const isNumeric =
          rIdx > 0 &&
          rawVal.length > 0 &&
          !/^0\d+/.test(normalizedNum) &&
          /^-?\d+(\.\d+)?$/.test(normalizedNum);

        if (isNumeric) {
          return `<c r="${ref}" s="${styleId}"><v>${normalizedNum}</v></c>`;
        }
        return `<c r="${ref}" t="inlineStr" s="${styleId}"><is><t>${xmlEscape(rawVal)}</t></is></c>`;
      }).join('');
      const ht = rIdx === 0 ? ' ht="24" customHeight="1"' : ' ht="20" customHeight="1"';
      return `<row r="${rowNum}"${ht}>${cellsXml}</row>`;
    })
    .join('');

  const sheetName = sanitizeFileName(title || 'Sheet1', 'Sheet1')
    .replace(/[\[\]:*?\/\\]/g, '')
    .slice(0, 31) || 'Sheet1';

  const zip = new JSZip();

  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`
  );

  zip.file(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`
  );

  zip.file(
    'xl/workbook.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="${xmlEscape(sheetName)}" sheetId="1" r:id="rId1"/>
  </sheets>
</workbook>`
  );

  zip.file(
    'xl/_rels/workbook.xml.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`
  );

  zip.file(
    'xl/styles.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="2">
    <font><sz val="11"/><color rgb="FF1C1917"/><name val="${isRtl ? 'Tahoma' : 'Calibri'}"/></font>
    <font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="${isRtl ? 'Tahoma' : 'Calibri'}"/></font>
  </fonts>
  <fills count="4">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFC25E3E"/><bgColor indexed="64"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFFAF9F6"/><bgColor indexed="64"/></patternFill></fill>
  </fills>
  <borders count="2">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border>
      <left style="thin"><color rgb="FFE7E3DA"/></left>
      <right style="thin"><color rgb="FFE7E3DA"/></right>
      <top style="thin"><color rgb="FFE7E3DA"/></top>
      <bottom style="thin"><color rgb="FFE7E3DA"/></bottom>
      <diagonal/>
    </border>
  </borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="3">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="0" fillId="3" borderId="1" xfId="0" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>
  </cellXfs>
</styleSheet>`
  );

  zip.file(
    'xl/worksheets/sheet1.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetViews>
    <sheetView tabSelected="1" rightToLeft="${isRtl ? '1' : '0'}" workbookViewId="0">
      <pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>
    </sheetView>
  </sheetViews>
  <sheetFormatPr defaultRowHeight="20"/>
  <cols>${colsXml}</cols>
  <sheetData>${sheetRowsXml}</sheetData>
</worksheet>`
  );

  const blob = await zip.generateAsync({
    type: 'blob',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  triggerDownload(blob, `${sanitizeFileName(title, 'hearth-spreadsheet')}.xlsx`);
}

// =============================================================================
// 3. Native PowerPoint (.pptx) OOXML Exporter (16:9 Widescreen) via JSZip
// =============================================================================

export async function exportToPptx(
  deckTitle: string,
  slides: SlideItem[],
  forceRtl?: boolean
): Promise<void> {
  if (!slides || slides.length === 0) return;
  const JSZip = (await import('jszip')).default;
  const isRtl =
    forceRtl ??
    hasPersianText(`${deckTitle}\n${slides.map((s) => `${s.title} ${s.bullets.join(' ')}`).join(' ')}`);

  const fontFace = isRtl ? 'Tahoma' : 'Calibri';
  const align = isRtl ? 'r' : 'l';
  const rtlAttr = isRtl ? ' rtl="1"' : '';

  const zip = new JSZip();

  const slideOverrides = slides
    .map(
      (_, i) =>
        `  <Override PartName="/ppt/slides/slide${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`
    )
    .join('\n');

  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>
  <Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/>
  <Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/>
${slideOverrides}
</Types>`
  );

  zip.file(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>
</Relationships>`
  );

  const sldIdList = slides
    .map((_, i) => `    <p:sldId id="${256 + i}" r:id="rId${i + 2}"/>`)
    .join('\n');

  zip.file(
    'ppt/presentation.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:presentation xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>
  <p:sldIdLst>
${sldIdList}
  </p:sldIdLst>
  <p:sldSz cx="12192000" cy="6858000"/>
  <p:notesSz cx="6858000" cy="9144000"/>
</p:presentation>`
  );

  const slideRels = slides
    .map(
      (_, i) =>
        `  <Relationship Id="rId${i + 2}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide${i + 1}.xml"/>`
    )
    .join('\n');

  zip.file(
    'ppt/_rels/presentation.xml.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="slideMasters/slideMaster1.xml"/>
${slideRels}
</Relationships>`
  );

  zip.file(
    'ppt/slideMasters/slideMaster1.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sldMaster xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld>
    <p:bg><p:bgPr><a:solidFill><a:srgbClr val="FAF9F6"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>
    <p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree>
  </p:cSld>
  <p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>
  <p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst>
</p:sldMaster>`
  );

  zip.file(
    'ppt/slideMasters/_rels/slideMaster1.xml.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>
</Relationships>`
  );

  zip.file(
    'ppt/slideLayouts/slideLayout1.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sldLayout xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" type="blank">
  <p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld>
</p:sldLayout>`
  );

  zip.file(
    'ppt/slideLayouts/_rels/slideLayout1.xml.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="../slideMasters/slideMaster1.xml"/>
</Relationships>`
  );

  slides.forEach((slide, idx) => {
    const bulletParagraphs = (slide.bullets || [])
      .map(
        (b) => `
          <a:p>
            <a:pPr algn="${align}"${rtlAttr}><a:spcBef><a:spcPts val="1000"/></a:spcBef></a:pPr>
            <a:r>
              <a:rPr lang="${isRtl ? 'fa-IR' : 'en-US'}" sz="2000" dirty="0">
                <a:solidFill><a:srgbClr val="C25E3E"/></a:solidFill>
                <a:latin typeface="${fontFace}"/><a:cs typeface="${fontFace}"/>
              </a:rPr>
              <a:t>• </a:t>
            </a:r>
            <a:r>
              <a:rPr lang="${isRtl ? 'fa-IR' : 'en-US'}" sz="2000" dirty="0">
                <a:solidFill><a:srgbClr val="1C1917"/></a:solidFill>
                <a:latin typeface="${fontFace}"/><a:cs typeface="${fontFace}"/>
              </a:rPr>
              <a:t>${xmlEscape(b)}</a:t>
            </a:r>
          </a:p>`
      )
      .join('');

    const subtitleBlock = slide.subtitle
      ? `<a:p>
            <a:pPr algn="${align}"${rtlAttr}><a:spcBef><a:spcPts val="600"/></a:spcBef></a:pPr>
            <a:r>
              <a:rPr lang="${isRtl ? 'fa-IR' : 'en-US'}" sz="1800" dirty="0">
                <a:solidFill><a:srgbClr val="57534E"/></a:solidFill>
                <a:latin typeface="${fontFace}"/><a:cs typeface="${fontFace}"/>
              </a:rPr>
              <a:t>${xmlEscape(slide.subtitle)}</a:t>
            </a:r>
          </a:p>`
      : '';

    const slideXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld>
    <p:bg><p:bgPr><a:solidFill><a:srgbClr val="FAF9F6"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>
    <p:spTree>
      <p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
      <p:grpSpPr/>
      <p:sp>
        <p:nvSpPr><p:cNvPr id="2" name="AccentBar"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>
        <p:spPr>
          <a:xfrm><a:off x="0" y="0"/><a:ext cx="12192000" cy="110000"/></a:xfrm>
          <a:prstGeom prst="rect"><a:avLst/></a:prstGeom>
          <a:solidFill><a:srgbClr val="C25E3E"/></a:solidFill>
          <a:ln><a:noFill/></a:ln>
        </p:spPr>
      </p:sp>
      <p:sp>
        <p:nvSpPr><p:cNvPr id="3" name="Title"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>
        <p:spPr><a:xfrm><a:off x="685800" y="480000"/><a:ext cx="10820400" cy="1400000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>
        <p:txBody>
          <a:bodyPr wrap="square"/>
          <a:lstStyle/>
          <a:p>
            <a:pPr algn="${align}"${rtlAttr}/>
            <a:r>
              <a:rPr lang="${isRtl ? 'fa-IR' : 'en-US'}" sz="3400" b="1" dirty="0">
                <a:solidFill><a:srgbClr val="C25E3E"/></a:solidFill>
                <a:latin typeface="${fontFace}"/><a:cs typeface="${fontFace}"/>
              </a:rPr>
              <a:t>${xmlEscape(slide.title)}</a:t>
            </a:r>
          </a:p>
          ${subtitleBlock}
        </p:txBody>
      </p:sp>
      <p:sp>
        <p:nvSpPr><p:cNvPr id="4" name="Body"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>
        <p:spPr><a:xfrm><a:off x="685800" y="2000000"/><a:ext cx="10820400" cy="4000000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>
        <p:txBody>
          <a:bodyPr wrap="square"/>
          <a:lstStyle/>
          ${bulletParagraphs || `<a:p><a:endParaRPr lang="${isRtl ? 'fa-IR' : 'en-US'}"/></a:p>`}
        </p:txBody>
      </p:sp>
      <p:sp>
        <p:nvSpPr><p:cNvPr id="5" name="Footer"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>
        <p:spPr><a:xfrm><a:off x="685800" y="6250000"/><a:ext cx="10820400" cy="360000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>
        <p:txBody>
          <a:bodyPr/>
          <a:lstStyle/>
          <a:p>
            <a:pPr algn="${isRtl ? 'l' : 'r'}"/>
            <a:r>
              <a:rPr lang="en-US" sz="1200" dirty="0">
                <a:solidFill><a:srgbClr val="78716C"/></a:solidFill>
                <a:latin typeface="${fontFace}"/><a:cs typeface="${fontFace}"/>
              </a:rPr>
              <a:t>${xmlEscape(deckTitle)}  •  ${idx + 1} / ${slides.length}</a:t>
            </a:r>
          </a:p>
        </p:txBody>
      </p:sp>
    </p:spTree>
  </p:cSld>
</p:sld>`;

    zip.file(`ppt/slides/slide${idx + 1}.xml`, slideXml);
    zip.file(
      `ppt/slides/_rels/slide${idx + 1}.xml.rels`,
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>
</Relationships>`
    );
  });

  const blob = await zip.generateAsync({
    type: 'blob',
    mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  });
  triggerDownload(blob, `${sanitizeFileName(deckTitle, 'hearth-presentation')}.pptx`);
}

// =============================================================================
// 4. Vector-Sharp PDF Exporter (Print Sheet with Vazirmatn Persian Font)
// =============================================================================

function markdownToSimpleHtml(md: string): string {
  const lines = (md || '').split(/\r?\n/);
  const out: string[] = [];
  let i = 0;

  const inline = (s: string) =>
    htmlEscape(s)
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/\*([^*]+)\*/g, '<em>$1</em>')
      .replace(/`([^`]+)`/g, '<code>$1</code>');

  while (i < lines.length) {
    const t = lines[i].trim();
    if (!t) {
      i++;
      continue;
    }
    if (t.includes('|') && i + 1 < lines.length && /^\s*\|?[\s:-]+\|/.test(lines[i + 1])) {
      const tableLines: string[] = [];
      while (i < lines.length && lines[i].includes('|')) {
        tableLines.push(lines[i]);
        i++;
      }
      const rows = parseTabularText(tableLines.join('\n'));
      if (rows.length > 0) {
        const thead = `<thead><tr>${rows[0].map((c) => `<th>${inline(c)}</th>`).join('')}</tr></thead>`;
        const tbody = `<tbody>${rows
          .slice(1)
          .map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`)
          .join('')}</tbody>`;
        out.push(`<table>${thead}${tbody}</table>`);
      }
      continue;
    }
    if (t.startsWith('### ')) out.push(`<h3>${inline(t.slice(4))}</h3>`);
    else if (t.startsWith('## ')) out.push(`<h2>${inline(t.slice(3))}</h2>`);
    else if (t.startsWith('# ')) out.push(`<h1>${inline(t.slice(2))}</h1>`);
    else if (/^[-*•]\s+/.test(t)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*•]\s+/.test(lines[i].trim())) {
        items.push(`<li>${inline(lines[i].trim().replace(/^[-*•]\s+/, ''))}</li>`);
        i++;
      }
      out.push(`<ul>${items.join('')}</ul>`);
      continue;
    } else if (t.startsWith('```')) {
      i++;
      const codeLines: string[] = [];
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i++;
      }
      out.push(`<pre><code>${htmlEscape(codeLines.join('\n'))}</code></pre>`);
    } else {
      out.push(`<p>${inline(t)}</p>`);
    }
    i++;
  }
  return out.join('\n');
}

export function exportToPdf(title: string, markdown: string, forceRtl?: boolean): void {
  const isRtl = forceRtl ?? hasPersianText(`${title}\n${markdown}`);
  const safeTitle = htmlEscape(title || 'Hearth AI Document');
  const bodyHtml = markdownToSimpleHtml(markdown);

  const html = `<!DOCTYPE html>
<html dir="${isRtl ? 'rtl' : 'ltr'}" lang="${isRtl ? 'fa' : 'en'}">
<head>
<meta charset="utf-8" />
<title>${safeTitle}</title>
<link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;600;700&family=Vazirmatn:wght@400;600;700&display=swap" rel="stylesheet" />
<style>
  @page { margin: 18mm; }
  body { font-family: 'Vazirmatn', 'Plus Jakarta Sans', system-ui, sans-serif; color: #1c1917; line-height: 1.85; font-size: 13.5px; max-width: 780px; margin: 0 auto; padding: 12px; }
  .doc-header { border-bottom: 2px solid #c25e3e; padding-bottom: 10px; margin-bottom: 20px; }
  .doc-title { font-size: 24px; font-weight: 700; color: #c25e3e; margin: 0; }
  .doc-sub { font-size: 11px; color: #78716c; margin-top: 4px; }
  h1, h2, h3 { color: #c25e3e; margin-top: 20px; margin-bottom: 8px; }
  h1 { font-size: 20px; } h2 { font-size: 17px; } h3 { font-size: 14.5px; color: #9a4328; }
  p { margin: 8px 0; }
  ul { padding-inline-start: 22px; margin: 8px 0; }
  li { margin-bottom: 5px; }
  code { background: #f4f2ec; padding: 1px 5px; border-radius: 4px; font-family: monospace; font-size: 12px; color: #9a4328; }
  pre { background: #f4f2ec; padding: 12px; border-radius: 8px; overflow-x: auto; direction: ltr; text-align: left; }
  pre code { background: none; padding: 0; color: #1c1917; }
  table { width: 100%; border-collapse: collapse; margin: 14px 0; font-size: 12.5px; }
  th { background: #c25e3e; color: #fff; font-weight: 600; text-align: start; padding: 8px 10px; border: 1px solid #c25e3e; }
  td { padding: 7px 10px; border: 1px solid #e7e3da; }
  tr:nth-child(even) td { background: #faf9f6; }
</style>
</head>
<body>
  <div class="doc-header">
    <h1 class="doc-title">${safeTitle}</h1>
    <div class="doc-sub">Generated by Hearth AI • ${new Date().toLocaleDateString(isRtl ? 'fa-IR' : 'en-US')}</div>
  </div>
  ${bodyHtml}
</body>
</html>`;

  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);

  const doc = iframe.contentWindow?.document;
  if (!doc) {
    document.body.removeChild(iframe);
    return;
  }
  doc.open();
  doc.write(html);
  doc.close();

  const runPrint = () => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } finally {
      setTimeout(() => {
        if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
      }, 1500);
    }
  };
  setTimeout(runPrint, 450);
}
