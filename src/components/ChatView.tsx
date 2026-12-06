import React, { useEffect, useRef, useState } from 'react';
import {
  Menu,
  Send,
  Square,
  Copy,
  Check,
  RotateCcw,
  Sparkles,
  FolderKanban,
  FileText,
  Brain,
  Sun,
  Moon,
  AlertCircle,
  Languages,
} from 'lucide-react';
import type { ChatMessage, ModelOption, ProjectItem, UserProfile } from '../types';
import { ModelSelector } from './ModelSelector';
import { MarkdownRenderer } from './MarkdownRenderer';
import { useI18n } from '../i18n';

interface ChatViewProps {
  profile: UserProfile;
  models: ModelOption[];
  selectedModelId: string;
  onSelectModel: (modelId: string) => void;
  activeProject: ProjectItem | null;
  messages: ChatMessage[];
  streamingText: string;
  isStreaming: boolean;
  error: string | null;
  memoryToast: string | null;
  memoryCount: number;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  onOpenMobileSidebar: () => void;
  onOpenSettings: () => void;
  onEditProject: (project: ProjectItem) => void;
  onSendMessage: (content: string) => void;
  onStopStreaming: () => void;
  onRegenerate: () => void;
}

export const ChatView: React.FC<ChatViewProps> = ({
  profile,
  models,
  selectedModelId,
  onSelectModel,
  activeProject,
  messages,
  streamingText,
  isStreaming,
  error,
  memoryToast,
  memoryCount,
  darkMode,
  onToggleDarkMode,
  onOpenMobileSidebar,
  onOpenSettings,
  onEditProject,
  onSendMessage,
  onStopStreaming,
  onRegenerate,
}) => {
  const { lang, toggleLang, t } = useI18n();
  const [input, setInput] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const starterPrompts = [
    { title: t('starter1Title'), prompt: t('starter1Prompt') },
    { title: t('starter2Title'), prompt: t('starter2Prompt') },
    { title: t('starter3Title'), prompt: t('starter3Prompt') },
    { title: t('starter4Title'), prompt: t('starter4Prompt') },
  ];

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: isStreaming ? 'auto' : 'smooth' });
  }, [messages.length, streamingText, isStreaming]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }, [input]);

  const handleSubmit = (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || isStreaming) return;
    setInput('');
    onSendMessage(trimmed);
  };

  const handleCopyMessage = async (id: string, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1600);
  };

  const firstName = profile.displayName.split(' ')[0] || 'there';

  return (
    <div className="flex-1 flex flex-col h-full min-w-0 bg-[var(--bg-canvas)]">
      {/* Top Bar */}
      <header className="h-14 shrink-0 px-3 sm:px-5 border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)]/90 backdrop-blur flex items-center justify-between gap-2 z-10">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onOpenMobileSidebar}
            className="lg:hidden p-2 rounded-xl text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] cursor-pointer"
            aria-label="Open sidebar"
          >
            <Menu className="w-5 h-5" />
          </button>

          <ModelSelector
            models={models}
            selectedModelId={selectedModelId}
            onSelect={onSelectModel}
          />

          {activeProject && (
            <button
              type="button"
              onClick={() => onEditProject(activeProject)}
              className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-primary)] hover:border-[var(--accent)]/50 transition-colors cursor-pointer truncate max-w-[200px]"
              title="Project instructions & reference files"
            >
              <FolderKanban
                className="w-3.5 h-3.5 shrink-0"
                style={{ color: activeProject.color }}
              />
              <span className="truncate">{activeProject.name}</span>
              {activeProject.contextFiles.length > 0 && (
                <span className="inline-flex items-center gap-0.5 text-[10px] text-[var(--text-secondary)]">
                  <FileText className="w-3 h-3" />
                  {activeProject.contextFiles.length}
                </span>
              )}
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {profile.memoryEnabled && (
            <button
              type="button"
              onClick={onOpenSettings}
              className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] transition-colors cursor-pointer"
              title="Manage Personal Memory"
            >
              <Brain className="w-3.5 h-3.5 text-[var(--accent)]" />
              <span>{memoryCount} {t('memoryBadge')}</span>
            </button>
          )}

          <button
            type="button"
            onClick={toggleLang}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-elevated)] text-xs font-semibold text-[var(--text-primary)] transition-colors cursor-pointer"
            title={lang === 'en' ? 'تغییر زبان به فارسی' : 'Switch to English'}
          >
            <Languages className="w-3.5 h-3.5 text-[var(--accent)]" />
            <span>{lang === 'en' ? 'فا' : 'EN'}</span>
          </button>

          <button
            type="button"
            onClick={onToggleDarkMode}
            className="p-2 rounded-xl text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] transition-colors cursor-pointer"
            title={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
          >
            {darkMode ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>
      </header>

      {/* Memory Saved Toast */}
      {memoryToast && (
        <div className="px-4 pt-3 flex justify-center">
          <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-xs text-xs text-[var(--text-secondary)]">
            <Brain className="w-3.5 h-3.5 text-[var(--accent)]" />
            <span>{memoryToast}</span>
          </div>
        </div>
      )}

      {/* Messages Area */}
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-6">
        <div className="max-w-3xl mx-auto">
          {messages.length === 0 && !isStreaming ? (
            <div className="py-10 sm:py-16 text-center">
              <div className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-[var(--accent)]/12 text-[var(--accent)] mb-4">
                <Sparkles className="w-6 h-6" />
              </div>
              <h2 className="font-serif-display text-3xl sm:text-4xl font-normal text-[var(--text-primary)] tracking-tight">
                {t('welcomeGreeting')} {firstName}
              </h2>
              <p className="mt-2 text-sm text-[var(--text-secondary)] max-w-md mx-auto">
                {activeProject
                  ? `${activeProject.name}${
                      activeProject.contextFiles.length > 0
                        ? ` (${activeProject.contextFiles.length})`
                        : ''
                    }`
                  : t('welcomeSub')}
              </p>

              <div className="mt-8 grid grid-cols-1 sm:grid-cols-2 gap-3 text-start">
                {starterPrompts.map((item) => (
                  <button
                    key={item.title}
                    type="button"
                    onClick={() => onSendMessage(item.prompt)}
                    className="p-4 rounded-2xl bg-[var(--bg-surface)] hover:bg-[var(--bg-elevated)] border border-[var(--border-subtle)] transition-all shadow-2xs cursor-pointer group"
                  >
                    <div className="text-sm font-semibold text-[var(--text-primary)] group-hover:text-[var(--accent)] transition-colors">
                      {item.title}
                    </div>
                    <p className="mt-1 text-xs text-[var(--text-secondary)] line-clamp-2 leading-relaxed">
                      {item.prompt}
                    </p>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="space-y-6 pb-4">
              {messages.map((msg, idx) => {
                const isUser = msg.role === 'user';
                const isLastAssistant = !isUser && idx === messages.length - 1 && !isStreaming;

                return (
                  <div
                    key={msg.id}
                    className={`flex gap-3 sm:gap-4 ${isUser ? 'justify-end' : 'justify-start'}`}
                  >
                    {!isUser && (
                      <div className="w-8 h-8 rounded-xl bg-[var(--accent)] text-white flex items-center justify-center shrink-0 mt-0.5 shadow-2xs">
                        <Sparkles className="w-4 h-4" />
                      </div>
                    )}

                    <div
                      className={`min-w-0 ${
                        isUser
                          ? 'max-w-[85%] sm:max-w-[78%] rounded-2xl rounded-tr-sm px-4 py-3 bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-primary)]'
                          : 'flex-1'
                      }`}
                    >
                      {!isUser && msg.modelLabel && (
                        <div className="text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                          {msg.modelLabel}
                        </div>
                      )}

                      {isUser ? (
                        <div
                          dir="auto"
                          className="text-[0.95rem] leading-relaxed whitespace-pre-wrap break-words"
                        >
                          {msg.content}
                        </div>
                      ) : (
                        <MarkdownRenderer content={msg.content} />
                      )}

                      {!isUser && (
                        <div className="mt-2 flex items-center gap-1.5 text-[var(--text-secondary)]">
                          <button
                            type="button"
                            onClick={() => handleCopyMessage(msg.id, msg.content)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg hover:bg-[var(--bg-elevated)] text-[11px] transition-colors cursor-pointer"
                          >
                            {copiedId === msg.id ? (
                              <>
                                <Check className="w-3.5 h-3.5 text-emerald-500" />
                                <span className="text-emerald-600 dark:text-emerald-400">{t('copied')}</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3.5 h-3.5" />
                                <span>{t('copy')}</span>
                              </>
                            )}
                          </button>

                          {isLastAssistant && (
                            <button
                              type="button"
                              onClick={onRegenerate}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg hover:bg-[var(--bg-elevated)] text-[11px] transition-colors cursor-pointer"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              <span>{t('regenerate')}</span>
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}

              {/* Live Streaming Assistant Bubble */}
              {isStreaming && (
                <div className="flex gap-3 sm:gap-4 justify-start">
                  <div className="w-8 h-8 rounded-xl bg-[var(--accent)] text-white flex items-center justify-center shrink-0 mt-0.5 shadow-2xs">
                    <Sparkles className="w-4 h-4 animate-pulse" />
                  </div>
                  <div className="flex-1 min-w-0">
                    {streamingText ? (
                      <MarkdownRenderer content={streamingText} />
                    ) : (
                      <div className="flex items-center gap-1.5 py-2.5">
                        <span className="w-2 h-2 rounded-full bg-[var(--accent)] typing-dot" />
                        <span className="w-2 h-2 rounded-full bg-[var(--accent)] typing-dot" />
                        <span className="w-2 h-2 rounded-full bg-[var(--accent)] typing-dot" />
                      </div>
                    )}
                  </div>
                </div>
              )}

              {error && (
                <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 text-xs text-red-700 dark:text-red-300">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              <div ref={bottomRef} />
            </div>
          )}
        </div>
      </div>

      {/* Bottom Composer */}
      <div className="shrink-0 px-3 sm:px-6 pb-[max(1rem,env(safe-area-inset-bottom))] pt-2 bg-gradient-to-t from-[var(--bg-canvas)] via-[var(--bg-canvas)] to-transparent">
        <form
          onSubmit={handleSubmit}
          className="max-w-3xl mx-auto rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-sm focus-within:border-[var(--accent)]/70 focus-within:ring-2 focus-within:ring-[var(--accent)]/15 transition-all p-2"
        >
          <textarea
            ref={textareaRef}
            dir="auto"
            rows={1}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSubmit();
              }
            }}
            placeholder={
              activeProject
                ? `${activeProject.name} — ${t('composerPlaceholder')}`
                : t('composerPlaceholder')
            }
            className="w-full px-3 py-2 bg-transparent text-sm sm:text-[15px] text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]/70 focus:outline-none resize-none max-h-44"
          />

          <div className="flex items-center justify-between px-2 pt-1">
            <span className="text-[11px] text-[var(--text-secondary)]">
              {t('appName')}
            </span>

            {isStreaming ? (
              <button
                type="button"
                onClick={onStopStreaming}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-stone-800 dark:bg-stone-200 text-white dark:text-stone-900 text-xs font-medium cursor-pointer"
              >
                <Square className="w-3 h-3 fill-current" />
                {t('stop')}
              </button>
            ) : (
              <button
                type="submit"
                disabled={!input.trim()}
                className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white transition-colors disabled:opacity-40 cursor-pointer"
                aria-label="Send message"
              >
                <Send className="w-4 h-4" />
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
};
