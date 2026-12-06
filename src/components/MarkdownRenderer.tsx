import React, { useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeHighlight from 'rehype-highlight';
import rehypeKatex from 'rehype-katex';
import 'katex/dist/katex.min.css';
import { Check, Code2, Copy, Download, Eye, FileSpreadsheet } from 'lucide-react';
import { KnowledgeGraphCard, parseGraphifyJson } from './KnowledgeGraphCard';
import { ArtifactCard, type ArtifactKind } from './ArtifactCard';
import {
  downloadTextFile,
  exportToXlsx,
  getFileMetaForLanguage,
} from '../lib/fileExporters';

interface MarkdownRendererProps {
  content: string;
}

const ARTIFACT_KINDS = new Set<ArtifactKind>([
  'docx',
  'xlsx',
  'pptx',
  'pdf',
  'csv',
  'html',
  'md',
]);

const CodeBlock: React.FC<{
  className?: string;
  children?: React.ReactNode;
}> = ({ className, children }) => {
  const [copied, setCopied] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [showLivePreview, setShowLivePreview] = useState(false);
  const match = /language-([\w-]+)/.exec(className || '');
  const language = match ? match[1] : 'code';
  const langLower = language.toLowerCase();

  const extractText = (node: React.ReactNode): string => {
    if (typeof node === 'string') return node;
    if (typeof node === 'number') return String(node);
    if (Array.isArray(node)) return node.map(extractText).join('');
    if (React.isValidElement<{ children?: React.ReactNode }>(node)) {
      return extractText(node.props.children);
    }
    return '';
  };

  const rawText = extractText(children).replace(/\n$/, '');

  // 1. Graphify Knowledge Graph Card
  if (langLower === 'graphify' && parseGraphifyJson(rawText)) {
    return <KnowledgeGraphCard rawJson={rawText} />;
  }

  // 2. Claude/Gemini-style Downloadable File Artifact Card (`artifact-docx`, `artifact-xlsx`, `artifact-pptx`, `artifact-pdf`, etc.)
  if (langLower.startsWith('artifact-')) {
    const kind = langLower.slice('artifact-'.length) as ArtifactKind;
    if (ARTIFACT_KINDS.has(kind)) {
      return <ArtifactCard kind={kind} rawContent={rawText} />;
    }
  }

  const lineCount = rawText ? rawText.split('\n').length : 0;
  const isLong = lineCount > 18;
  const isPreviewable =
    (langLower === 'html' || langLower === 'htm' || langLower === 'svg') &&
    rawText.length > 24;

  const handleCopy = async () => {
    await navigator.clipboard.writeText(rawText);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleDownload = async () => {
    if (langLower === 'csv') {
      await exportToXlsx('hearth-table', rawText);
      return;
    }
    const { ext, mime } = getFileMetaForLanguage(langLower);
    downloadTextFile(`hearth-snippet.${ext}`, rawText, mime);
  };

  const previewDoc =
    langLower === 'svg'
      ? `<!DOCTYPE html><html><body style="margin:0;display:flex;align-items:center;justify-content:center;min-height:100vh;background:#faf9f6;">${rawText}</body></html>`
      : rawText;

  return (
    <div
      dir="ltr"
      className="my-3.5 w-full max-w-full rounded-xl overflow-hidden border border-stone-800/80 bg-[#1c1b1a] text-stone-100 shadow-xs"
    >
      <div className="flex items-center justify-between gap-2 px-3.5 py-2 bg-[#262523] border-b border-stone-800 text-xs text-stone-400">
        <div className="flex items-center gap-2 min-w-0">
          <span className="font-mono-code lowercase text-stone-300">{language}</span>
          {lineCount > 1 && (
            <span className="text-[10px] text-stone-500 font-mono-code">{lineCount} lines</span>
          )}
        </div>
        <div className="flex items-center gap-2.5 shrink-0">
          {isPreviewable && (
            <button
              type="button"
              onClick={() => setShowLivePreview((p) => !p)}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
                showLivePreview
                  ? 'bg-[#c25e3e] text-white'
                  : 'bg-stone-800 text-stone-200 hover:bg-stone-700'
              }`}
            >
              {showLivePreview ? (
                <>
                  <Code2 className="w-3 h-3" />
                  <span>Code</span>
                </>
              ) : (
                <>
                  <Eye className="w-3 h-3" />
                  <span>Preview</span>
                </>
              )}
            </button>
          )}
          {isLong && !showLivePreview && (
            <button
              type="button"
              onClick={() => setExpanded((e) => !e)}
              className="text-[11px] text-stone-400 hover:text-white transition-colors cursor-pointer"
            >
              {expanded ? 'Collapse' : 'Expand'}
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleDownload()}
            className="inline-flex items-center gap-1 text-stone-300 hover:text-white transition-colors cursor-pointer"
            title={langLower === 'csv' ? 'Download as Excel (.xlsx)' : 'Download file'}
          >
            <Download className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{langLower === 'csv' ? '.xlsx' : 'Download'}</span>
          </button>
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 text-stone-300 hover:text-white transition-colors cursor-pointer"
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-400" />
                <span className="text-emerald-400">Copied</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                <span>Copy</span>
              </>
            )}
          </button>
        </div>
      </div>
      {showLivePreview && isPreviewable ? (
        <div className="bg-white">
          <iframe
            title="Live Preview"
            srcDoc={previewDoc}
            sandbox="allow-scripts"
            className="w-full h-[380px] border-0"
          />
        </div>
      ) : (
        <pre
          className={`p-4 overflow-auto text-[13px] leading-relaxed font-mono-code ${
            expanded ? 'max-h-[80vh]' : 'max-h-[380px]'
          }`}
        >
          <code className={className}>{children}</code>
        </pre>
      )}
    </div>
  );
};

const ExportableTable: React.FC<{ children?: React.ReactNode }> = ({ children }) => {
  const tableRef = useRef<HTMLTableElement | null>(null);
  const [exported, setExported] = useState(false);

  const extractTableRows = (): string[][] => {
    const el = tableRef.current;
    if (!el) return [];
    const rows: string[][] = [];
    el.querySelectorAll('tr').forEach((tr) => {
      const cells: string[] = [];
      tr.querySelectorAll('th, td').forEach((cell) => {
        cells.push((cell.textContent || '').trim());
      });
      if (cells.length > 0) rows.push(cells);
    });
    return rows;
  };

  const handleExportExcel = async () => {
    const rows = extractTableRows();
    if (rows.length === 0) return;
    await exportToXlsx('hearth-table', rows);
    setExported(true);
    setTimeout(() => setExported(false), 1800);
  };

  const handleExportCsv = () => {
    const rows = extractTableRows();
    if (rows.length === 0) return;
    const csv = rows
      .map((r) =>
        r.map((c) => (/[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(',')
      )
      .join('\n');
    downloadTextFile('hearth-table.csv', csv, 'text/csv;charset=utf-8');
  };

  return (
    <div className="my-3.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden">
      <div className="flex items-center justify-end gap-1.5 px-2.5 py-1.5 bg-[var(--bg-elevated)]/60 border-b border-[var(--border-subtle)]">
        <button
          type="button"
          onClick={() => void handleExportExcel()}
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-medium bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--accent)] transition-colors cursor-pointer"
        >
          <FileSpreadsheet className="w-3 h-3" />
          <span>{exported ? 'Downloaded!' : 'Excel (.xlsx)'}</span>
        </button>
        <button
          type="button"
          onClick={handleExportCsv}
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-medium bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
        >
          <Download className="w-3 h-3" />
          <span>CSV</span>
        </button>
      </div>
      <div className="overflow-x-auto">
        <table ref={tableRef} className="!my-0">
          {children}
        </table>
      </div>
    </div>
  );
};

export const MarkdownRenderer: React.FC<MarkdownRendererProps> = ({ content }) => {
  return (
    <div dir="auto" className="ai-markdown max-w-full overflow-x-hidden break-words">
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[rehypeHighlight, rehypeKatex]}
        components={{
          pre({ children }) {
            return <>{children}</>;
          },
          table({ children }) {
            return <ExportableTable>{children}</ExportableTable>;
          },
          code({ className, children, ...props }) {
            const isBlock = Boolean(className) || String(children).includes('\n');
            if (isBlock) {
              return <CodeBlock className={className}>{children}</CodeBlock>;
            }
            return (
              <code
                className="font-mono-code text-[0.86em] px-1.5 py-0.5 rounded-md bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
                {...props}
              >
                {children}
              </code>
            );
          },
          a({ href, children }) {
            return (
              <a href={href} target="_blank" rel="noopener noreferrer">
                {children}
              </a>
            );
          },
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
};
