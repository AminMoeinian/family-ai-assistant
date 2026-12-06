import React, { useEffect, useRef, useState } from 'react';
import {
  FileText,
  Folder,
  FolderKanban,
  Loader2,
  Menu,
  MessageSquare,
  Plus,
  Save,
  Send,
  Settings,
  Trash2,
  Upload,
  X,
  Check,
  Sparkles,
  BookOpen,
  Network,
} from 'lucide-react';
import type { ChatThread, ContextFile, ModelOption, ProjectItem } from '../types';
import { useI18n } from '../i18n';
import { ModelSelector } from './ModelSelector';
import { extractTextFromFile } from '../lib/fileParser';

interface ProjectWorkspaceViewProps {
  project: ProjectItem;
  projectChats: ChatThread[];
  otherChats: ChatThread[];
  models: ModelOption[];
  selectedModelId: string;
  onSelectModel: (id: string) => void;
  onOpenMobileSidebar: () => void;
  onSelectChat: (chatId: string) => void;
  onDeleteChat: (chatId: string) => void;
  onMoveChatToProject: (chatId: string, projectId: string | null) => void;
  onStartChatInProject: (prompt: string) => void;
  onUpdateProject: (updated: ProjectItem) => Promise<void>;
  onOpenProjectModal: (project: ProjectItem) => void;
}

export const ProjectWorkspaceView: React.FC<ProjectWorkspaceViewProps> = ({
  project,
  projectChats,
  otherChats,
  models,
  selectedModelId,
  onSelectModel,
  onOpenMobileSidebar,
  onSelectChat,
  onDeleteChat,
  onMoveChatToProject,
  onStartChatInProject,
  onUpdateProject,
  onOpenProjectModal,
}) => {
  const { lang } = useI18n();
  const isFa = lang === 'fa';

  const ISOLATED_TAG = '[ISOLATED_AGENT_MEMORY]';
  const hasIsolatedTag = (project.systemInstructions || '').includes(ISOLATED_TAG);
  const cleanStoredInstructions = (project.systemInstructions || '')
    .replace(ISOLATED_TAG, '')
    .trim();

  const [prompt, setPrompt] = useState('');
  const [instructions, setInstructions] = useState(cleanStoredInstructions);
  const [savingInstr, setSavingInstr] = useState(false);
  const [savedInstr, setSavedInstr] = useState(false);
  const [uploadingFile, setUploadingFile] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [showAddChats, setShowAddChats] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setInstructions(
      (project.systemInstructions || '').replace(ISOLATED_TAG, '').trim()
    );
    setFileError(null);
    setSavedInstr(false);
  }, [project.id, project.systemInstructions]);

  const instructionsDirty = instructions.trim() !== cleanStoredInstructions;

  const handleSaveInstructions = async () => {
    setSavingInstr(true);
    try {
      const nextText = hasIsolatedTag
        ? `${ISOLATED_TAG}\n${instructions.trim()}`.trim()
        : instructions.trim();
      await onUpdateProject({
        ...project,
        systemInstructions: nextText.slice(0, 8000),
      });
      setSavedInstr(true);
      setTimeout(() => setSavedInstr(false), 2000);
    } finally {
      setSavingInstr(false);
    }
  };

  const handleUploadFiles = async (files: FileList | File[]) => {
    const list = Array.from(files);
    if (list.length === 0) return;
    setFileError(null);

    const remaining = Math.max(0, 10 - project.contextFiles.length);
    if (remaining === 0) {
      setFileError(
        isFa ? 'حداکثر ۱۰ فایل مرجع برای هر پروژه مجاز است.' : 'Maximum 10 reference files per project.'
      );
      return;
    }

    setUploadingFile(true);
    try {
      const added: ContextFile[] = [];
      for (const file of list.slice(0, remaining)) {
        try {
          const text = await extractTextFromFile(file);
          added.push({
            id: `pf-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
            name: file.name,
            size: file.size,
            content: text.slice(0, 45000),
            addedAt: Date.now(),
          });
        } catch (err) {
          setFileError(
            err instanceof Error ? `${file.name}: ${err.message}` : `Could not parse ${file.name}`
          );
        }
      }
      if (added.length > 0) {
        await onUpdateProject({
          ...project,
          contextFiles: [...project.contextFiles, ...added].slice(0, 10),
        });
      }
    } finally {
      setUploadingFile(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleRemoveFile = async (fileId: string) => {
    await onUpdateProject({
      ...project,
      contextFiles: project.contextFiles.filter((f) => f.id !== fileId),
    });
  };

  const handlePromptSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = prompt.trim();
    if (!trimmed) return;
    setPrompt('');
    onStartChatInProject(trimmed);
  };

  return (
    <div className="flex-1 flex flex-col h-full min-w-0 bg-[var(--bg-canvas)] overflow-hidden">
      {/* Top Bar */}
      <header className="shrink-0 pt-safe border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)] z-20">
        <div className="h-14 px-3 sm:px-6 flex items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onOpenMobileSidebar}
            className="lg:hidden p-2 rounded-xl text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] cursor-pointer"
          >
            <Menu className="w-5 h-5" />
          </button>

          <div
            className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0 border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
            style={{ color: project.color }}
          >
            {project.type === 'project' ? (
              <FolderKanban className="w-4 h-4" />
            ) : (
              <Folder className="w-4 h-4" />
            )}
          </div>

          <div className="min-w-0">
            <h1 className="text-sm sm:text-base font-semibold text-[var(--text-primary)] truncate">
              {project.name}
            </h1>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() =>
              onStartChatInProject(
                isFa
                  ? `بر اساس تمام دستورالعمل‌ها و فایل‌های مرجع پروژه «${project.name}»، یک گراف دانش تعاملی (Graphify) بساز. ابتدا یک بلوک کد \`\`\`graphify با ساختار JSON شامل {"title":"${project.name}","nodes":[{"id":"n1","label":"...","group":"...","summary":"..."}],"edges":[{"from":"n1","to":"n2","label":"..."}]} خروجی بده و زیر آن نقشه ارتباطات کلیدی پروژه را خلاصه کن.`
                  : `Build an interactive Knowledge Graph (Graphify) mapping all concepts, instructions, and uploaded reference files in "${project.name}". Output a valid \`\`\`graphify JSON code block {"title":"${project.name}","nodes":[{"id":"n1","label":"...","group":"...","summary":"..."}],"edges":[{"from":"n1","to":"n2","label":"..."}]} followed by key insights.`
              )
            }
            className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-elevated)] text-xs font-medium text-[var(--text-primary)] cursor-pointer"
            title={isFa ? 'ساخت گراف دانش از این پروژه (Graphify)' : 'Build Knowledge Graph of this project'}
          >
            <Network className="w-3.5 h-3.5 text-[var(--accent)]" />
            <span>Graphify</span>
          </button>
          <ModelSelector
            models={models}
            selectedModelId={selectedModelId}
            onSelect={onSelectModel}
          />
          <button
            type="button"
            onClick={() => onOpenProjectModal(project)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-elevated)] text-xs font-medium text-[var(--text-primary)] cursor-pointer"
          >
            <Settings className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{isFa ? 'تنظیمات' : 'Settings'}</span>
          </button>
        </div>
        </div>
      </header>

      {/* Main Scrollable Project Workspace */}
      <div className="flex-1 overflow-y-auto scroll-touch px-3.5 sm:px-8 py-5 sm:py-8 pb-safe">
        <div className="max-w-5xl mx-auto space-y-6">
          {/* Hero + New Chat Composer inside this Project */}
          <div className="space-y-3">
            {project.description && (
              <p className="text-sm text-[var(--text-secondary)]">{project.description}</p>
            )}

            <form
              onSubmit={handlePromptSubmit}
              className="rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-sm focus-within:border-[var(--accent)]/70 focus-within:ring-2 focus-within:ring-[var(--accent)]/15 p-2.5 transition-all"
            >
              <textarea
                dir="auto"
                rows={2}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handlePromptSubmit(e);
                  }
                }}
                placeholder={
                  isFa
                    ? `شروع گفتگوی جدید داخل «${project.name}» (دستورالعمل‌ها و ${project.contextFiles.length} فایل مرجع خودکار اعمال میشن)…`
                    : `Start a new chat in "${project.name}" (instructions & ${project.contextFiles.length} knowledge files apply automatically)…`
                }
                className="w-full px-3 py-1.5 bg-transparent text-sm sm:text-[15px] text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]/70 focus:outline-none resize-none"
              />
              <div className="flex items-center justify-between px-2 pt-1">
                <span className="text-[11px] text-[var(--text-secondary)] inline-flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-[var(--accent)]" />
                  {project.systemInstructions
                    ? isFa
                      ? 'دستورالعمل پروژه فعال است'
                      : 'Project instructions active'
                    : isFa
                      ? 'می‌توانید پایین دستورالعمل و فایل اضافه کنید'
                      : 'Add custom instructions & files below'}
                </span>
                <button
                  type="submit"
                  disabled={!prompt.trim()}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold disabled:opacity-40 cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  {isFa ? 'شروع چت' : 'Start Chat'}
                </button>
              </div>
            </form>
          </div>

          {/* Two-Column Claude/ChatGPT Project Layout */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left Column: Chats in this Project */}
            <section className="lg:col-span-7 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-[var(--text-primary)] inline-flex items-center gap-2">
                  <MessageSquare className="w-4 h-4 text-[var(--accent)]" />
                  {isFa
                    ? `گفتگوهای این پوشه (${projectChats.length})`
                    : `Chats in this Project (${projectChats.length})`}
                </h2>
                {otherChats.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowAddChats((v) => !v)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-elevated)] text-xs font-medium text-[var(--text-primary)] cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5 text-[var(--accent)]" />
                    {isFa ? 'افزودن چت موجود' : 'Add existing chat'}
                  </button>
                )}
              </div>

              {showAddChats && otherChats.length > 0 && (
                <div className="p-3 rounded-2xl bg-[var(--bg-surface)] border border-[var(--accent)]/35 space-y-2 shadow-2xs">
                  <div className="flex items-center justify-between text-xs font-medium text-[var(--text-secondary)]">
                    <span>
                      {isFa ? 'انتخاب چت برای انتقال به این پوشه:' : 'Pick a chat to move here:'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowAddChats(false)}
                      className="cursor-pointer hover:text-[var(--text-primary)]"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="max-h-44 overflow-y-auto space-y-1">
                    {otherChats.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => onMoveChatToProject(c.id, project.id)}
                        className="w-full text-start flex items-center justify-between gap-2 px-3 py-2 rounded-xl hover:bg-[var(--bg-elevated)] text-xs text-[var(--text-primary)] cursor-pointer"
                      >
                        <span className="truncate">{c.title}</span>
                        <Plus className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {projectChats.length === 0 ? (
                <div className="p-8 rounded-2xl border border-dashed border-[var(--border-subtle)] bg-[var(--bg-surface)]/50 text-center space-y-1.5">
                  <p className="text-sm font-medium text-[var(--text-primary)]">
                    {isFa ? 'هنوز گفتگویی در این پوشه نیست' : 'No chats in this folder yet'}
                  </p>
                  <p className="text-xs text-[var(--text-secondary)]">
                    {isFa
                      ? 'بالا اولین پیام را بنویسید، یا از سایدبار چت‌های قبلی را بکشید و داخل این پوشه بیندازید.'
                      : 'Send a prompt above, or drag & drop existing chats from the sidebar into this folder.'}
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  {projectChats.map((chat) => (
                    <div
                      key={chat.id}
                      className="group flex items-start justify-between gap-3 p-3.5 rounded-2xl bg-[var(--bg-surface)] hover:bg-[var(--bg-elevated)]/70 border border-[var(--border-subtle)] transition-colors"
                    >
                      <button
                        type="button"
                        onClick={() => onSelectChat(chat.id)}
                        className="flex-1 min-w-0 text-start cursor-pointer"
                      >
                        <div className="text-sm font-semibold text-[var(--text-primary)] truncate">
                          {chat.title}
                        </div>
                        {chat.lastMessagePreview && (
                          <p className="text-xs text-[var(--text-secondary)] mt-1 line-clamp-1">
                            {chat.lastMessagePreview}
                          </p>
                        )}
                        <div className="text-[10px] text-[var(--text-secondary)] mt-1.5">
                          {new Date(chat.updatedAt).toLocaleDateString()} · {chat.messageCount}{' '}
                          {isFa ? 'پیام' : 'messages'}
                        </div>
                      </button>

                      <div className="flex items-center gap-1 opacity-75 group-hover:opacity-100 shrink-0">
                        <button
                          type="button"
                          onClick={() => onMoveChatToProject(chat.id, null)}
                          className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-canvas)] cursor-pointer"
                          title={isFa ? 'خارج کردن از پوشه' : 'Remove from folder'}
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteChat(chat.id)}
                          className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-red-500 hover:bg-[var(--bg-canvas)] cursor-pointer"
                          title={isFa ? 'حذف گفتگو' : 'Delete chat'}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Right Column: Project Instructions & Knowledge Files */}
            <aside className="lg:col-span-5 space-y-4">
              {/* Custom Instructions Card */}
              <div className="p-4 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-3 shadow-2xs">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
                    <Sparkles className="w-4 h-4 text-[var(--accent)]" />
                    {isFa ? 'دستورالعمل و پرامپت پروژه (Instructions)' : 'Project Instructions'}
                  </div>
                  <button
                    type="button"
                    disabled={savingInstr || !instructionsDirty}
                    onClick={handleSaveInstructions}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-[11px] font-semibold disabled:opacity-40 cursor-pointer"
                  >
                    {savingInstr ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : savedInstr ? (
                      <Check className="w-3 h-3" />
                    ) : (
                      <Save className="w-3 h-3" />
                    )}
                    {savedInstr ? (isFa ? 'ذخیره شد' : 'Saved') : isFa ? 'ذخیره' : 'Save'}
                  </button>
                </div>

                <textarea
                  dir="auto"
                  rows={5}
                  maxLength={8000}
                  value={instructions}
                  onChange={(e) => setInstructions(e.target.value)}
                  placeholder={
                    isFa
                      ? 'مثلاً: همیشه با لحن صمیمی و فارسی پاسخ بده، جواب‌ها را خلاصه و با بولت‌پوینت بنویس، یا نقش مربی زبان انگلیسی را بازی کن…'
                      : 'e.g., Always reply concisely with bullet points, act as my French tutor, or format outputs as executive briefs…'
                  }
                  className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs sm:text-sm text-[var(--text-primary)] leading-relaxed focus:outline-none focus:ring-2 focus:ring-[var(--accent)]/25 resize-y"
                />
              </div>

              {/* Project Knowledge / Reference Files Card */}
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDraggingFile(true);
                }}
                onDragLeave={() => setIsDraggingFile(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDraggingFile(false);
                  if (e.dataTransfer.files?.length) {
                    handleUploadFiles(e.dataTransfer.files);
                  }
                }}
                className={`p-4 rounded-2xl bg-[var(--bg-surface)] border transition-all space-y-3 shadow-2xs ${
                  isDraggingFile
                    ? 'border-[var(--accent)] ring-2 ring-[var(--accent)]/25'
                    : 'border-[var(--border-subtle)]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
                    <BookOpen className="w-4 h-4 text-[var(--accent)]" />
                    {isFa
                      ? `فایل‌های مرجع پروژه (${project.contextFiles.length}/10)`
                      : `Project Knowledge (${project.contextFiles.length}/10)`}
                  </div>
                  <button
                    type="button"
                    disabled={uploadingFile || project.contextFiles.length >= 10}
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-canvas)] text-[11px] font-medium text-[var(--text-primary)] disabled:opacity-40 cursor-pointer"
                  >
                    {uploadingFile ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <Upload className="w-3 h-3" />
                    )}
                    {isFa ? 'آپلود فایل' : 'Add Files'}
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    accept=".pdf,.txt,.md,.csv,.json,.js,.ts,.tsx,.py,.html,.css"
                    onChange={(e) => {
                      if (e.target.files) handleUploadFiles(e.target.files);
                    }}
                    className="hidden"
                  />
                </div>

                {fileError && (
                  <div className="text-[11px] text-red-600 dark:text-red-400">{fileError}</div>
                )}

                {project.contextFiles.length === 0 ? (
                  <div
                    onClick={() => fileInputRef.current?.click()}
                    className="p-5 rounded-xl border border-dashed border-[var(--border-subtle)] hover:border-[var(--accent)]/50 bg-[var(--bg-canvas)]/60 text-center cursor-pointer transition-colors"
                  >
                    <p className="text-xs font-medium text-[var(--text-primary)]">
                      {isFa
                        ? 'فایل‌های PDF، متنی، CSV یا کد را اینجا بکشید یا کلیک کنید'
                        : 'Drop PDFs, notes, CSVs, or code files here'}
                    </p>
                    <p className="text-[11px] text-[var(--text-secondary)] mt-1">
                      {isFa
                        ? 'هوش مصنوعی در تمام گفتگوهای این پوشه به این فایل‌ها دسترسی دارد.'
                        : 'Every chat inside this project automatically reads these files.'}
                    </p>
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    {project.contextFiles.map((f) => (
                      <div
                        key={f.id}
                        className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <FileText className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
                          <div className="min-w-0">
                            <div className="font-medium text-[var(--text-primary)] truncate">
                              {f.name}
                            </div>
                            <div className="text-[10px] text-[var(--text-secondary)]">
                              {Math.max(1, Math.round(f.size / 1024))} KB ·{' '}
                              {f.content.length.toLocaleString()} chars
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRemoveFile(f.id)}
                          className="p-1 text-[var(--text-secondary)] hover:text-red-500 cursor-pointer"
                          title={isFa ? 'حذف فایل' : 'Remove file'}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </aside>
          </div>
        </div>
      </div>
    </div>
  );
};
