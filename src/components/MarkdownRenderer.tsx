import React, { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeHighlight from 'rehype-highlight';
import { Check, Copy } from 'lucide-react';
import { KnowledgeGraphCard, parseGraphifyJson } from './KnowledgeGraphCard';

interface MarkdownRendererProps {
  content: string;
}

const CodeBlock: React.FC<{
  className?: string;
  children?: React.ReactNode;
}> = ({ className, children }) => {
  const [copied, setCopied] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const match = /language-([\w-]+)/.exec(className || '');
  const language = match ? match[1] : 'code';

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
  if (language.toLowerCase() === 'graphify' && parseGraphifyJson(rawText)) {
    return <KnowledgeGraphCard rawJson={rawText} />;
  }
  const lineCount = rawText ? rawText.split('\n').length : 0;
  const isLong = lineCount > 18;

  const handleCopy = async () => {
    await navigator.clipboard.writeText(rawText);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div
      dir="ltr"
      className="my-3.5 w-full max-w-full rounded-xl overflow-hidden border border-stone-800/80 bg-[#1c1b1a] text-stone-100 shadow-xs"
    >
      <div className="flex items-center justify-between px-3.5 py-2 bg-[#262523] border-b border-stone-800 text-xs text-stone-400">
        <div className="flex items-center gap-2">
          <span className="font-mono-code lowercase text-stone-300">{language}</span>
          {lineCount > 1 && (
            <span className="text-[10px] text-stone-500 font-mono-code">{lineCount} lines</span>
          )}
        </div>
        <div className="flex items-center gap-3">
          {isLong && (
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
      <pre
        className={`p-4 overflow-auto text-[13px] leading-relaxed font-mono-code ${
          expanded ? 'max-h-[80vh]' : 'max-h-[380px]'
        }`}
      >
        <code className={className}>{children}</code>
      </pre>
    </div>
  );
};

export const MarkdownRenderer: React.FC<MarkdownRendererProps> = ({ content }) => {
  return (
    <div dir="auto" className="ai-markdown max-w-full overflow-x-hidden break-words">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[rehypeHighlight]}
        components={{
          pre({ children }) {
            return <>{children}</>;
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
