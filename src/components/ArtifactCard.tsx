import React, { useMemo, useState } from 'react';
import {
  Check,
  Code2,
  Copy,
  Download,
  Eye,
  FileSpreadsheet,
  FileText,
  Loader2,
  Presentation,
  Printer,
} from 'lucide-react';
import {
  downloadTextFile,
  exportToDocx,
  exportToPdf,
  exportToPptx,
  exportToXlsx,
  hasPersianText,
  parseTabularText,
  sanitizeFileName,
} from '../lib/fileExporters';
import type { SlideItem } from '../lib/localWorkspace';

export type ArtifactKind = 'docx' | 'xlsx' | 'pptx' | 'pdf' | 'csv' | 'html' | 'md';

interface ArtifactCardProps {
  kind: ArtifactKind;
  rawContent: string;
}

function extractTitleAndBody(raw: string, fallback: string): { title: string; body: string } {
  const lines = raw.split(/\r?\n/);
  const first = (lines[0] || '').trim();
  const titleMatch = /^(?:#\s*)?(?:title|عنوان)\s*[:：]\s*(.+)$/i.exec(first);
  if (titleMatch) {
    return {
      title: titleMatch[1].trim(),
      body: lines.slice(1).join('\n').trim(),
    };
  }
  const h1Match = /^#\s+(.+)$/.exec(first);
  if (h1Match) {
    return {
      title: h1Match[1].trim(),
      body: raw.trim(),
    };
  }
  return { title: fallback, body: raw.trim() };
}

function parseSlidesFromBody(body: string, fallbackTitle: string): SlideItem[] {
  // 1. Try JSON array or { slides: [...] }
  try {
    const jsonMatch = body.match(/(\[[\s\S]*\]|\{[\s\S]*\})/);
    if (jsonMatch) {
      const parsed = JSON.parse(jsonMatch[0]);
      const arr = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.slides) ? parsed.slides : null;
      if (arr && arr.length > 0) {
        return arr.map((s: Record<string, unknown>, idx: number) => ({
          title: String(s.title || `Slide ${idx + 1}`),
          subtitle: s.subtitle ? String(s.subtitle) : undefined,
          bullets: Array.isArray(s.bullets) ? s.bullets.map(String) : [],
          notes: s.notes ? String(s.notes) : undefined,
        }));
      }
    }
  } catch {
    // fallback to markdown slide syntax
  }

  // 2. Parse Markdown slides separated by `---` or `## `
  const chunks = body
    .split(/\n---+\n|\n(?=##\s+)/)
    .map((c) => c.trim())
    .filter(Boolean);

  if (chunks.length === 0) {
    return [{ title: fallbackTitle, bullets: body.split('\n').filter(Boolean).slice(0, 6) }];
  }

  return chunks.map((chunk, idx) => {
    const lines = chunk.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const title = (lines[0] || `Slide ${idx + 1}`).replace(/^#+\s*/, '');
    const bullets = lines
      .slice(1)
      .map((l) => l.replace(/^[-*•\d.)]+\s*/, '').trim())
      .filter(Boolean);
    return { title, bullets };
  });
}

const META: Record<
  ArtifactKind,
  { label: string; ext: string; badgeClass: string; Icon: React.FC<{ className?: string }> }
> = {
  docx: {
    label: 'Word Document',
    ext: '.docx',
    badgeClass: 'bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20',
    Icon: FileText,
  },
  xlsx: {
    label: 'Excel Spreadsheet',
    ext: '.xlsx',
    badgeClass: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/20',
    Icon: FileSpreadsheet,
  },
  csv: {
    label: 'Spreadsheet',
    ext: '.csv',
    badgeClass: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/20',
    Icon: FileSpreadsheet,
  },
  pptx: {
    label: 'PowerPoint Deck',
    ext: '.pptx',
    badgeClass: 'bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/20',
    Icon: Presentation,
  },
  pdf: {
    label: 'PDF Document',
    ext: '.pdf',
    badgeClass: 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20',
    Icon: Printer,
  },
  html: {
    label: 'Interactive App',
    ext: '.html',
    badgeClass: 'bg-purple-500/10 text-purple-600 dark:text-purple-400 border-purple-500/20',
    Icon: Code2,
  },
  md: {
    label: 'Markdown File',
    ext: '.md',
    badgeClass: 'bg-stone-500/10 text-stone-600 dark:text-stone-300 border-stone-500/20',
    Icon: FileText,
  },
};

export const ArtifactCard: React.FC<ArtifactCardProps> = ({ kind, rawContent }) => {
  const [showPreview, setShowPreview] = useState(kind === 'html');
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  const meta = META[kind];
  const Icon = meta.Icon;

  const { title, body } = useMemo(
    () => extractTitleAndBody(rawContent, meta.label),
    [rawContent, meta.label]
  );

  const isRtl = useMemo(() => hasPersianText(`${title}\n${body}`), [title, body]);
  const rows = useMemo(
    () => (kind === 'xlsx' || kind === 'csv' ? parseTabularText(body) : []),
    [kind, body]
  );
  const slides = useMemo(
    () => (kind === 'pptx' ? parseSlidesFromBody(body, title) : []),
    [kind, body, title]
  );

  const subtitleInfo = useMemo(() => {
    if (kind === 'xlsx' || kind === 'csv') {
      return `${Math.max(0, rows.length - 1)} rows × ${rows[0]?.length || 0} cols`;
    }
    if (kind === 'pptx') return `${slides.length} slides`;
    const words = body.split(/\s+/).filter(Boolean).length;
    return `${words} words`;
  }, [kind, rows, slides, body]);

  const handlePrimaryDownload = async () => {
    setBusy(true);
    try {
      if (kind === 'docx') {
        await exportToDocx(title, body, isRtl);
      } else if (kind === 'xlsx') {
        await exportToXlsx(title, rows, isRtl);
      } else if (kind === 'csv') {
        downloadTextFile(`${sanitizeFileName(title)}.csv`, body, 'text/csv;charset=utf-8');
      } else if (kind === 'pptx') {
        await exportToPptx(title, slides, isRtl);
      } else if (kind === 'pdf') {
        exportToPdf(title, body, isRtl);
      } else if (kind === 'html') {
        downloadTextFile(`${sanitizeFileName(title)}.html`, body, 'text/html;charset=utf-8');
      } else {
        downloadTextFile(`${sanitizeFileName(title)}.md`, body, 'text/markdown;charset=utf-8');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleCopy = async () => {
    await navigator.clipboard.writeText(body);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  return (
    <div
      dir={isRtl ? 'rtl' : 'ltr'}
      className="my-3.5 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-xs overflow-hidden"
    >
      {/* Header bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 px-4 py-3 bg-[var(--bg-elevated)]/60 border-b border-[var(--border-subtle)]">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center shrink-0">
            <Icon className="w-4.5 h-4.5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-sm font-semibold text-[var(--text-primary)] truncate">
                {title}
              </span>
              <span
                className={`text-[10px] font-mono-code font-semibold px-1.5 py-0.5 rounded-md border uppercase ${meta.badgeClass}`}
              >
                {meta.ext}
              </span>
            </div>
            <div className="text-[11px] text-[var(--text-secondary)]">{subtitleInfo}</div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setShowPreview((p) => !p)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-medium bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
          >
            <Eye className="w-3.5 h-3.5" />
            <span>{showPreview ? (isRtl ? 'بستن' : 'Hide') : isRtl ? 'پیش‌نمایش' : 'Preview'}</span>
          </button>

          {(kind === 'docx' || kind === 'md') && (
            <button
              type="button"
              onClick={() => exportToPdf(title, body, isRtl)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-medium bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
              title="Export as PDF"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>PDF</span>
            </button>
          )}

          {kind === 'xlsx' && (
            <button
              type="button"
              onClick={() =>
                downloadTextFile(`${sanitizeFileName(title)}.csv`, body, 'text/csv;charset=utf-8')
              }
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-medium bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
              title="Download CSV"
            >
              <span>CSV</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleCopy}
            className="p-1.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
            title="Copy content"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={() => void handlePrimaryDownload()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-[var(--accent)] text-white hover:bg-[var(--accent-hover)] transition-colors cursor-pointer disabled:opacity-60"
          >
            {busy ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Download className="w-3.5 h-3.5" />
            )}
            <span>{isRtl ? `دانلود ${meta.ext}` : `Download ${meta.ext}`}</span>
          </button>
        </div>
      </div>

      {/* Expandable Preview */}
      {showPreview && (
        <div className="p-4 max-h-[420px] overflow-auto bg-[var(--bg-surface)]">
          {kind === 'html' ? (
            <iframe
              title={title}
              srcDoc={body}
              sandbox="allow-scripts"
              className="w-full h-[360px] rounded-xl border border-[var(--border-subtle)] bg-white"
            />
          ) : kind === 'xlsx' || kind === 'csv' ? (
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                {rows[0] && (
                  <thead>
                    <tr className="bg-[var(--accent)] text-white">
                      {rows[0].map((cell, ci) => (
                        <th key={ci} className="px-3 py-2 text-start font-semibold border border-[var(--accent)]">
                          {cell}
                        </th>
                      ))}
                    </tr>
                  </thead>
                )}
                <tbody>
                  {rows.slice(1, 25).map((r, ri) => (
                    <tr key={ri} className="even:bg-[var(--bg-elevated)]/40">
                      {r.map((cell, ci) => (
                        <td key={ci} className="px-3 py-1.5 border border-[var(--border-subtle)]">
                          {cell}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
              {rows.length > 26 && (
                <p className="mt-2 text-[11px] text-[var(--text-secondary)]">
                  Showing first 25 rows — download {meta.ext} for all {rows.length - 1} rows.
                </p>
              )}
            </div>
          ) : kind === 'pptx' ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {slides.map((s, idx) => (
                <div
                  key={idx}
                  className="p-3.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-main)]"
                >
                  <div className="flex items-center justify-between text-[10px] text-[var(--text-secondary)] mb-1">
                    <span>Slide {idx + 1}</span>
                  </div>
                  <div className="text-sm font-bold text-[var(--accent)] mb-1.5">{s.title}</div>
                  {s.subtitle && (
                    <div className="text-xs text-[var(--text-secondary)] mb-1.5">{s.subtitle}</div>
                  )}
                  <ul className="space-y-1 text-xs text-[var(--text-primary)] list-disc ps-4">
                    {s.bullets.map((b, bi) => (
                      <li key={bi}>{b}</li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          ) : (
            <pre className="whitespace-pre-wrap text-xs leading-relaxed text-[var(--text-primary)] font-sans">
              {body}
            </pre>
          )}
        </div>
      )}
    </div>
  );
};
