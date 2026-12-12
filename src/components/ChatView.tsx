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
  Paperclip,
  X,
  UploadCloud,
  Loader2,
  Briefcase,
  Globe,
  Mic,
  MicOff,
  Download,
  Terminal,
  Volume2,
  VolumeX,
  Pencil,
  BookOpen,
  SquarePen,
  Clock,
  Zap,
} from 'lucide-react';
import type {
  ChatAttachment,
  ChatMessage,
  ModelOption,
  ProjectItem,
  ThinkingEffort,
  UserProfile,
} from '../types';
import { ModelSelector } from './ModelSelector';
import { MarkdownRenderer } from './MarkdownRenderer';
import { SkillsModal } from './SkillsModal';
import type { HearthSkill } from '../lib/skills';
import { useI18n } from '../i18n';
import { parseChatAttachment } from '../lib/fileParser';
import { loadMediaFromVault } from '../lib/mediaVault';
import { exportToDocx, exportToPdf } from '../lib/fileExporters';

interface ChatViewProps {
  profile: UserProfile;
  models: ModelOption[];
  selectedModelId: string;
  onSelectModel: (modelId: string) => void;
  thinkingEffort: ThinkingEffort;
  onSelectThinkingEffort: (effort: ThinkingEffort) => void;
  webSearchMode: 'auto' | 'on' | 'off';
  onCycleWebSearchMode: () => void;
  onOpenCowork: () => void;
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
  onNewChat: () => void;
  onOpenGuide: () => void;
  onOpenSettings: () => void;
  onEditProject: (project: ProjectItem) => void;
  onSendMessage: (content: string, attachments?: ChatAttachment[]) => void;
  onEditMessage?: (messageIndex: number, newContent: string) => void;
  onStopStreaming: () => void;
  onRegenerate: () => void;
  skills: HearthSkill[];
  activeSkillId: string | null;
  onSelectSkill: (skillId: string | null) => void;
  onSaveCustomSkill: (skill: HearthSkill) => void;
  onDeleteCustomSkill: (skillId: string) => void;
}

export const ChatView: React.FC<ChatViewProps> = ({
  profile,
  models,
  selectedModelId,
  onSelectModel,
  thinkingEffort,
  onSelectThinkingEffort,
  webSearchMode,
  onCycleWebSearchMode,
  onOpenCowork,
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
  onNewChat,
  onOpenGuide,
  onOpenSettings,
  onEditProject,
  onSendMessage,
  onEditMessage,
  onStopStreaming,
  onRegenerate,
  skills,
  activeSkillId,
  onSelectSkill,
  onSaveCustomSkill,
  onDeleteCustomSkill,
}) => {
  const [skillsOpen, setSkillsOpen] = useState(false);
  const activeSkill = skills.find((s) => s.id === activeSkillId) || null;
  const [clockNow, setClockNow] = useState(() => new Date());

  useEffect(() => {
    const id = setInterval(() => setClockNow(new Date()), 15_000);
    return () => clearInterval(id);
  }, []);

  const todayUtcStr = new Date().toISOString().slice(0, 10);
  const usedTodayCount =
    profile.dailyUsage.date === todayUtcStr ? profile.dailyUsage.count : 0;

  let lastAssistantUsage: { inputTokens: number; outputTokens: number; totalTokens: number } | null =
    null;
  let chatTotalTokens = 0;
  for (const m of messages) {
    if (m.role === 'assistant' && m.usage && m.usage.totalTokens > 0) {
      chatTotalTokens += m.usage.totalTokens;
      lastAssistantUsage = m.usage;
    }
  }

  const { lang, toggleLang, t } = useI18n();
  const formattedClock = clockNow.toLocaleTimeString(lang === 'fa' ? 'fa-IR' : 'en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const formattedDateTooltip = clockNow.toLocaleDateString(
    lang === 'fa' ? 'fa-IR-u-ca-persian' : 'en-US',
    { weekday: 'short', year: 'numeric', month: 'short', day: 'numeric' }
  );
  const [input, setInput] = useState('');
  const [pendingAttachments, setPendingAttachments] = useState<ChatAttachment[]>([]);
  const [attaching, setAttaching] = useState(false);
  const [attachError, setAttachError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [lightboxImage, setLightboxImage] = useState<string | null>(null);
  const [isListening, setIsListening] = useState(false);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const recognitionRef = useRef<any>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [slashIndex, setSlashIndex] = useState(0);
  const [slashDismissed, setSlashDismissed] = useState(false);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [editingMsgIdx, setEditingMsgIdx] = useState<number | null>(null);
  const [editingMsgText, setEditingMsgText] = useState('');
  const slashItemRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const handleToggleSpeak = (id: string, text: string) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    if (speakingId === id) {
      window.speechSynthesis.cancel();
      setSpeakingId(null);
      return;
    }
    window.speechSynthesis.cancel();
    const clean = text.replace(/```[\s\S]*?```/g, ' ').replace(/[#*_`>~-]/g, ' ').trim();
    const utter = new SpeechSynthesisUtterance(clean.slice(0, 3000));
    const hasPersian = /[\u0600-\u06FF]/.test(clean);
    utter.lang = hasPersian ? 'fa-IR' : 'en-US';
    utter.onend = () => setSpeakingId(null);
    utter.onerror = () => setSpeakingId(null);
    setSpeakingId(id);
    window.speechSynthesis.speak(utter);
  };

  const slashCommands = [
    {
      cmd: '/cowork',
      descEn: 'Switch to Cowork Studio (Docs, Slides, Sheets & Local Folders)',
      descFa: 'ورود به استودیو Cowork (سند، اسلاید، اکسل و پوشه)',
      action: 'cowork' as const,
    },
    {
      cmd: '/compact',
      descEn: 'Summarize this conversation into a compact brief to save tokens',
      descFa: 'خلاصه‌سازی کل این گفتگو برای صرفه‌جویی در مصرف توکن',
      promptEn:
        'Please summarize our entire conversation so far into a crisp, structured brief (key facts, decisions, and open items) so we can continue cleanly with minimal tokens.',
      promptFa:
        'لطفاً کل این گفتگو تا این لحظه را در یک خلاصه دقیق و ساختاریافته (نکات کلیدی، تصمیم‌ها و موارد باقی‌مانده) جمع‌بندی کن تا با توکن کمتر ادامه دهیم.',
    },
    {
      cmd: '/plan',
      descEn: 'Create a step-by-step action plan for a goal',
      descFa: 'ساخت برنامه قدم‌به‌قدم برای یک هدف',
      promptEn: 'Create a clear, step-by-step action plan for: ',
      promptFa: 'یک برنامه قدم‌به‌قدم و کاربردی بساز برای: ',
    },
    {
      cmd: '/translate',
      descEn: 'Natural Persian ↔ English translation',
      descFa: 'ترجمه روان و طبیعی فارسی ↔ انگلیسی',
      promptEn: 'Translate the following text naturally (preserve tone and nuance):\n\n',
      promptFa: 'متن زیر را خیلی روان و طبیعی ترجمه کن (با حفظ لحن اصلی):\n\n',
    },
    {
      cmd: '/summarize',
      descEn: 'Summarize text or attached files into key bullets',
      descFa: 'خلاصه‌سازی متن یا فایل پیوست به نکات کلیدی',
      promptEn: 'Summarize the following into clear, concise bullet points with key takeaways:\n\n',
      promptFa: 'متن یا فایل زیر را به صورت نکات کلیدی و خوانا خلاصه کن:\n\n',
    },
    {
      cmd: '/email',
      descEn: 'Draft a warm, polished email or message',
      descFa: 'نوشتن ایمیل یا پیام رسمی و صمیمی',
      promptEn: 'Draft a polite, clear, well-structured email about: ',
      promptFa: 'یک ایمیل یا پیام محترمانه و حرفه‌ای بنویس درباره: ',
    },
    {
      cmd: '/graphify',
      descEn: 'Build an interactive Knowledge Graph from text, PDFs, or code',
      descFa: 'ساخت گراف دانش تعاملی (Graphify) از متن، PDF یا کد',
      promptEn:
        'Turn the following topic, document, or code into an interactive Knowledge Graph. First output a valid ```graphify JSON code block with this exact schema: {"title":"...","nodes":[{"id":"n1","label":"Short Name","group":"category","summary":"1-sentence detail"}],"edges":[{"from":"n1","to":"n2","label":"relation"}]} (8-16 key nodes, clear connections), followed by a crisp summary of the key hubs and insights:\n\n',
      promptFa:
        'موضوع، متن، فایل یا کد زیر را به یک گراف دانش تعاملی (Graphify) تبدیل کن. ابتدا یک بلوک کد با زبان ```graphify و ساختار دقیق JSON زیر خروجی بده:\n{"title":"عنوان","nodes":[{"id":"n1","label":"نام کوتاه","group":"دسته","summary":"توضیح کوتاه"}],"edges":[{"from":"n1","to":"n2","label":"رابطه"}]}\n(بین ۸ تا ۱۶ گره کلیدی و روابط مهم)، و بعد زیرش خلاصه نکات کلیدی را به فارسی بنویس:\n\n',
    },
    {
      cmd: '/audit',
      descEn: 'Cloudflare-style two-stage adversarial security & code audit',
      descFa: 'ممیزی امنیتی دومرحله‌ای کد (روش Cloudflare Security Audit)',
      promptEn:
        'Run a Cloudflare-style Two-Stage Adversarial Security Audit on the code/architecture below.\nStage 1 (Discovery): Map trust boundaries, user inputs, auth checks, and list candidate vulnerabilities.\nStage 2 (Adversarial Verification): Try to DISPROVE every candidate from Stage 1 and classify each strictly as CONFIRMED (exact exploit trace + concrete fix), NEEDS VALIDATION (exact unresolved question), or REJECTED (false positive).\n\nCode / System to audit:\n\n',
      promptFa:
        'یک بررسی امنیتی دومرحله‌ای به سبک Cloudflare Security Audit روی کد یا معماری زیر انجام بده:\nمرحله ۱ (کشف): مرزهای اعتماد، ورودی‌های کاربر، احراز هویت و آسیب‌پذیری‌های احتمالی را استخراج کن.\nمرحله ۲ (راستی‌آزمایی نقادانه): سعی کن هر مورد مرحله ۱ را رد کنی و در نهایت هرکدام را دقیقاً در یکی از ۳ دسته «تاییدشده (با راه‌حل دقیق)»، «نیاز به بررسی بیشتر» یا «ردشده (خطای کاذب)» دسته‌بندی کن.\n\nکد یا سیستم مورد بررسی:\n\n',
    },
    {
      cmd: '/explain',
      descEn: 'Explain a complex topic simply with an analogy',
      descFa: 'توضیح ساده یک موضوع پیچیده با مثال',
      promptEn: 'Explain this topic simply with an everyday analogy: ',
      promptFa: 'این موضوع را به زبان خیلی ساده و با یک مثال روزمره توضیح بده: ',
    },
  ];

  const matchingSlash =
    !slashDismissed && input.startsWith('/') && !input.includes('\n') && input.length <= 20
      ? slashCommands.filter((c) => c.cmd.startsWith(input.trim().toLowerCase()))
      : [];

  useEffect(() => {
    setSlashIndex(0);
    if (!input.startsWith('/')) setSlashDismissed(false);
  }, [input]);

  useEffect(() => {
    slashItemRefs.current[slashIndex]?.scrollIntoView({ block: 'nearest' });
  }, [slashIndex]);

  const handleSelectSlash = (item: (typeof slashCommands)[number]) => {
    if (item.action === 'cowork') {
      setInput('');
      onOpenCowork();
      return;
    }
    if (item.cmd === '/compact') {
      setInput('');
      onSendMessage(lang === 'fa' ? item.promptFa! : item.promptEn!, []);
      return;
    }
    setInput(lang === 'fa' ? item.promptFa! : item.promptEn!);
    textareaRef.current?.focus();
  };

  const handleExportChatMarkdown = () => {
    if (messages.length === 0) return;
    const md = messages
      .map(
        (m) =>
          `## ${m.role === 'user' ? 'User' : m.modelLabel || 'Hearth AI'}\n\n${m.content}\n`
      )
      .join('\n---\n\n');
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `hearth-chat-${new Date().toISOString().slice(0, 10)}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleToggleVoice = () => {
    const SpeechRec =
      (window as unknown as { SpeechRecognition?: new () => unknown; webkitSpeechRecognition?: new () => unknown })
        .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => unknown })
        .webkitSpeechRecognition;
    if (!SpeechRec) return;

    if (isListening && recognitionRef.current) {
      recognitionRef.current.stop();
      setIsListening(false);
      return;
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const rec = new (SpeechRec as any)();
    rec.lang = lang === 'fa' ? 'fa-IR' : 'en-US';
    rec.interimResults = false;
    rec.continuous = false;
    rec.onresult = (event: { results?: ArrayLike<ArrayLike<{ transcript?: string }>> }) => {
      const transcript = event.results?.[0]?.[0]?.transcript || '';
      if (transcript) {
        setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
      }
    };
    rec.onerror = () => setIsListening(false);
    rec.onend = () => setIsListening(false);
    recognitionRef.current = rec;
    setIsListening(true);
    rec.start();
  };
  const bottomRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const dragCounterRef = useRef(0);

  const handleFilesSelected = async (files: FileList | File[]) => {
    const list = Array.from(files);
    if (list.length === 0) return;
    setAttachError(null);

    const remainingSlots = Math.max(0, 5 - pendingAttachments.length);
    if (remainingSlots === 0) {
      setAttachError(lang === 'fa' ? 'حداکثر ۵ فایل در هر پیام مجاز است.' : 'Maximum 5 attachments per message.');
      return;
    }

    setAttaching(true);
    try {
      const parsed: ChatAttachment[] = [];
      for (const file of list.slice(0, remainingSlots)) {
        try {
          const att = await parseChatAttachment(file);
          parsed.push(att);
        } catch (err) {
          setAttachError(
            err instanceof Error ? `${file.name}: ${err.message}` : `Failed to read ${file.name}`
          );
        }
      }
      if (parsed.length > 0) {
        setPendingAttachments((prev) => [...prev, ...parsed].slice(0, 5));
      }
    } finally {
      setAttaching(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleDragEnter = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragCounterRef.current += 1;
    if (e.dataTransfer?.types?.includes('Files')) {
      setIsDragging(true);
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragCounterRef.current -= 1;
    if (dragCounterRef.current <= 0) {
      dragCounterRef.current = 0;
      setIsDragging(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragCounterRef.current = 0;
    setIsDragging(false);
    if (e.dataTransfer?.files?.length) {
      handleFilesSelected(e.dataTransfer.files);
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = Array.from(e.clipboardData?.items || []);
    const pastedFiles = items
      .filter((item) => item.kind === 'file')
      .map((item) => item.getAsFile())
      .filter((f): f is File => Boolean(f));
    if (pastedFiles.length > 0) {
      e.preventDefault();
      handleFilesSelected(pastedFiles);
    }
  };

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
    if ((!trimmed && pendingAttachments.length === 0) || isStreaming || attaching) return;
    const toSend = pendingAttachments;
    setInput('');
    setPendingAttachments([]);
    setAttachError(null);
    onSendMessage(trimmed, toSend);
  };

  const handleCopyMessage = async (id: string, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1600);
  };

  const firstName = profile.displayName.split(' ')[0] || 'there';

  return (
    <div
      className="relative flex-1 flex flex-col h-full min-w-0 bg-[var(--bg-canvas)]"
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {/* Full-pane Drag & Drop Overlay */}
      {isDragging && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-[var(--bg-canvas)]/85 backdrop-blur-xs p-6 pointer-events-none">
          <div className="flex flex-col items-center justify-center gap-3 px-10 py-8 rounded-3xl border-2 border-dashed border-[var(--accent)] bg-[var(--bg-surface)] shadow-xl text-center">
            <div className="w-14 h-14 rounded-2xl bg-[var(--accent)]/12 text-[var(--accent)] flex items-center justify-center">
              <UploadCloud className="w-7 h-7" />
            </div>
            <div className="text-base font-semibold text-[var(--text-primary)]">
              {lang === 'fa' ? 'عکس یا فایل را اینجا رها کنید' : 'Drop images or files to attach'}
            </div>
            <p className="text-xs text-[var(--text-secondary)]">
              {lang === 'fa'
                ? 'پشتیبانی از عکس (PNG/JPG/WEBP)، PDF و فایل‌های متنی و کد'
                : 'Supports images (PNG, JPG, WEBP), PDFs, text, CSV, JSON & code files'}
            </p>
          </div>
        </div>
      )}

      {/* Image Lightbox Preview */}
      {lightboxImage && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-xs cursor-pointer"
          onClick={() => setLightboxImage(null)}
        >
          <img
            src={lightboxImage}
            alt="Preview"
            className="max-w-full max-h-[90vh] rounded-2xl shadow-2xl object-contain"
          />
        </div>
      )}
      {/* Top App Bar (Native Mobile + Full Desktop) */}
      <header className="shrink-0 pt-safe border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)] z-20">
        <div className="h-14 px-2.5 sm:px-5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-1 lg:flex-initial">
            <button
              type="button"
              onClick={onOpenMobileSidebar}
              className="lg:hidden w-10 h-10 shrink-0 rounded-xl flex items-center justify-center text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] active:scale-95 transition-all cursor-pointer"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>

            {/* Desktop Unified Chat | Cowork Mode Switcher */}
            <div className="hidden lg:inline-flex items-center rounded-xl bg-[var(--bg-elevated)] p-0.5 border border-[var(--border-subtle)] text-xs font-semibold shrink-0">
              <button
                type="button"
                className="px-2.5 py-1 rounded-lg bg-[var(--accent)] text-white shadow-2xs cursor-pointer"
              >
                {lang === 'fa' ? 'چت' : 'Chat'}
              </button>
              <button
                type="button"
                onClick={onOpenCowork}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                title={lang === 'fa' ? 'حالت Cowork: ساخت خودکار سند، اسلاید، اکسل و کار با پوشه' : 'Switch to Cowork Mode'}
              >
                <Briefcase className="w-3.5 h-3.5" />
                <span>Cowork</span>
              </button>
            </div>

            <div className="min-w-0 flex-1 lg:flex-initial flex justify-center lg:justify-start">
              <ModelSelector
                models={models}
                selectedModelId={selectedModelId}
                onSelect={onSelectModel}
              />
            </div>

            {activeProject && (
              <button
                type="button"
                onClick={() => onEditProject(activeProject)}
                className="hidden lg:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-primary)] hover:border-[var(--accent)]/50 transition-colors cursor-pointer truncate max-w-[200px]"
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

          {/* Mobile Right Quick Actions (Cowork + New Chat) */}
          <div className="flex lg:hidden items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={onOpenCowork}
              className="w-9 h-9 rounded-xl flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--accent)] hover:bg-[var(--bg-elevated)] active:scale-95 transition-all cursor-pointer"
              title={lang === 'fa' ? 'استودیو Cowork' : 'Cowork Studio'}
              aria-label="Cowork Studio"
            >
              <Briefcase className="w-[18px] h-[18px]" />
            </button>
            <button
              type="button"
              onClick={onNewChat}
              className="w-10 h-10 rounded-xl flex items-center justify-center text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] active:scale-95 transition-all cursor-pointer"
              title={t('newChat')}
              aria-label={t('newChat')}
            >
              <SquarePen className="w-[19px] h-[19px]" />
            </button>
          </div>

          {/* Desktop Right Controls */}
          <div className="hidden lg:flex items-center gap-1.5 shrink-0">
            {messages.length > 0 && (
              <button
                type="button"
                onClick={handleExportChatMarkdown}
                className="p-2 rounded-xl text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] transition-colors cursor-pointer"
                title={lang === 'fa' ? 'دانلود گفتگو (Markdown)' : 'Export chat as Markdown'}
              >
                <Download className="w-4 h-4" />
              </button>
            )}

            {profile.memoryEnabled && (
              <button
                type="button"
                onClick={onOpenSettings}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] transition-colors cursor-pointer"
                title="Manage Personal Memory"
              >
                <Brain className="w-3.5 h-3.5 text-[var(--accent)]" />
                <span>{memoryCount} {t('memoryBadge')}</span>
              </button>
            )}

            <button
              type="button"
              onClick={onOpenGuide}
              className="p-2 rounded-xl text-[var(--text-secondary)] hover:text-[var(--accent)] hover:bg-[var(--bg-elevated)] transition-colors cursor-pointer"
              title={lang === 'fa' ? 'راهنمای امکانات و کلیدها' : 'Guide & How It Works'}
            >
              <BookOpen className="w-4 h-4" />
            </button>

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
        </div>
      </header>

      {/* Compact Mobile Project Strip (when inside a Folder / Project) */}
      {activeProject && (
        <div className="lg:hidden shrink-0 px-3 py-1.5 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]/70 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => onEditProject(activeProject)}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-primary)] truncate cursor-pointer"
          >
            <FolderKanban
              className="w-3.5 h-3.5 shrink-0"
              style={{ color: activeProject.color }}
            />
            <span className="truncate">{activeProject.name}</span>
            {activeProject.contextFiles.length > 0 && (
              <span className="inline-flex items-center gap-0.5 text-[10px] text-[var(--text-secondary)] shrink-0">
                <FileText className="w-3 h-3" />
                {activeProject.contextFiles.length}
              </span>
            )}
          </button>
          <span className="text-[10px] text-[var(--text-secondary)] shrink-0">
            {lang === 'fa' ? 'تنظیمات پوشه' : 'Tap to edit'}
          </span>
        </div>
      )}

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
      <div className="flex-1 overflow-y-auto overflow-x-hidden scroll-touch px-3.5 sm:px-6 py-4 sm:py-6">
        <div className="max-w-3xl mx-auto">
          {messages.length === 0 && !isStreaming ? (
            <div className="py-5 sm:py-16 text-center">
              <div className="inline-flex items-center justify-center w-11 h-11 sm:w-12 sm:h-12 rounded-2xl bg-[var(--accent)]/12 text-[var(--accent)] mb-3 sm:mb-4">
                <Sparkles className="w-5 h-5 sm:w-6 sm:h-6" />
              </div>
              <h2 className="font-serif-display text-2xl sm:text-4xl font-normal text-[var(--text-primary)] tracking-tight px-2">
                {t('welcomeGreeting')} {firstName}
              </h2>
              <p className="mt-1.5 sm:mt-2 text-xs sm:text-sm text-[var(--text-secondary)] max-w-md mx-auto px-2 leading-relaxed">
                {activeProject
                  ? `${activeProject.name}${
                      activeProject.contextFiles.length > 0
                        ? ` (${activeProject.contextFiles.length})`
                        : ''
                    }`
                  : t('welcomeSub')}
              </p>

              {/* Mobile Quick App Pills (Cowork / Guide / Memory) */}
              <div className="mt-4 flex lg:hidden items-center justify-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={onOpenCowork}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-primary)] active:scale-95 transition-transform cursor-pointer"
                >
                  <Briefcase className="w-3.5 h-3.5 text-[var(--accent)]" />
                  Cowork
                </button>
                <button
                  type="button"
                  onClick={onOpenGuide}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-primary)] active:scale-95 transition-transform cursor-pointer"
                >
                  <BookOpen className="w-3.5 h-3.5 text-[var(--accent)]" />
                  {lang === 'fa' ? 'راهنما' : 'Guide'}
                </button>
                {profile.memoryEnabled && (
                  <button
                    type="button"
                    onClick={onOpenSettings}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-primary)] active:scale-95 transition-transform cursor-pointer"
                  >
                    <Brain className="w-3.5 h-3.5 text-[var(--accent)]" />
                    {memoryCount} {t('memoryBadge')}
                  </button>
                )}
              </div>

              <div className="mt-5 sm:mt-8 grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-3 text-start">
                {starterPrompts.map((item) => (
                  <button
                    key={item.title}
                    type="button"
                    onClick={() => onSendMessage(item.prompt)}
                    className="p-3.5 sm:p-4 rounded-2xl bg-[var(--bg-surface)] hover:bg-[var(--bg-elevated)] active:scale-[0.985] border border-[var(--border-subtle)] transition-all shadow-2xs cursor-pointer group"
                  >
                    <div className="text-[13px] sm:text-sm font-semibold text-[var(--text-primary)] group-hover:text-[var(--accent)] transition-colors">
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
            <div className="space-y-5 sm:space-y-6 pb-4">
              {messages.map((msg, idx) => {
                const isUser = msg.role === 'user';
                const isLastAssistant = !isUser && idx === messages.length - 1 && !isStreaming;

                return (
                  <div
                    key={msg.id}
                    className={`flex gap-2.5 sm:gap-4 ${isUser ? 'justify-end' : 'justify-start'}`}
                  >
                    {!isUser && (
                      <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-xl bg-[var(--accent)] text-white flex items-center justify-center shrink-0 mt-0.5 shadow-2xs">
                        <Sparkles className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                      </div>
                    )}

                    <div
                      className={`min-w-0 ${
                        isUser
                          ? 'max-w-[88%] sm:max-w-[78%] rounded-2xl rounded-ee-sm px-3.5 sm:px-4 py-2.5 sm:py-3 bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-primary)]'
                          : 'flex-1'
                      }`}
                    >
                      {!isUser && msg.modelLabel && (
                        <div className="text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                          {msg.modelLabel}
                        </div>
                      )}

                      {isUser ? (
                        <div className="space-y-2">
                          {msg.attachments && msg.attachments.length > 0 && (
                            <div className="flex flex-wrap gap-2">
                              {msg.attachments.map((att) =>
                                att.kind === 'image' && (att.dataUrl || att.thumbnailUrl) ? (
                                  <button
                                    key={att.id}
                                    type="button"
                                    onClick={async () => {
                                      const preview = att.dataUrl || att.thumbnailUrl!;
                                      setLightboxImage(preview);
                                      if (!att.dataUrl) {
                                        const localFull = await loadMediaFromVault(att.id);
                                        if (localFull) setLightboxImage(localFull);
                                      }
                                    }}
                                    className="block rounded-xl overflow-hidden border border-[var(--border-subtle)] hover:opacity-90 transition-opacity cursor-pointer"
                                    title={att.name}
                                  >
                                    <img
                                      src={att.dataUrl || att.thumbnailUrl}
                                      alt={att.name}
                                      className="max-h-44 max-w-[220px] object-cover"
                                    />
                                  </button>
                                ) : (
                                  <div
                                    key={att.id}
                                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)]"
                                  >
                                    <FileText className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
                                    <span className="truncate max-w-[180px]">{att.name}</span>
                                  </div>
                                )
                              )}
                            </div>
                          )}
                          {editingMsgIdx === idx ? (
                            <div className="space-y-2 min-w-[240px]">
                              <textarea
                                dir="auto"
                                rows={3}
                                value={editingMsgText}
                                onChange={(e) => setEditingMsgText(e.target.value)}
                                className="w-full px-3 py-2 rounded-xl border border-[var(--accent)] bg-[var(--bg-surface)] text-sm text-[var(--text-primary)] focus:outline-none"
                              />
                              <div className="flex items-center justify-end gap-2">
                                <button
                                  type="button"
                                  onClick={() => setEditingMsgIdx(null)}
                                  className="px-2.5 py-1 rounded-lg text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] cursor-pointer"
                                >
                                  {lang === 'fa' ? 'انصراف' : 'Cancel'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (editingMsgText.trim() && onEditMessage) {
                                      onEditMessage(idx, editingMsgText.trim());
                                    }
                                    setEditingMsgIdx(null);
                                  }}
                                  className="px-3 py-1 rounded-lg bg-[var(--accent)] text-white text-xs font-medium cursor-pointer"
                                >
                                  {lang === 'fa' ? 'ارسال مجدد' : 'Save & Resend'}
                                </button>
                              </div>
                            </div>
                          ) : (
                            msg.content && (
                              <div className="group/umsg relative">
                                <div
                                  dir="auto"
                                  className="text-[0.95rem] leading-relaxed whitespace-pre-wrap break-words"
                                >
                                  {msg.content}
                                </div>
                                {onEditMessage && !isStreaming && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingMsgIdx(idx);
                                      setEditingMsgText(msg.content);
                                    }}
                                    className="mt-1 opacity-65 sm:opacity-0 sm:group-hover/umsg:opacity-100 inline-flex items-center gap-1 text-[11px] sm:text-[10px] text-[var(--text-secondary)] hover:text-[var(--accent)] transition-opacity cursor-pointer"
                                  >
                                    <Pencil className="w-3 h-3" />
                                    {lang === 'fa' ? 'ویرایش' : 'Edit'}
                                  </button>
                                )}
                              </div>
                            )
                          )}
                        </div>
                      ) : (
                        <MarkdownRenderer content={msg.content} />
                      )}

                      {!isUser && (
                        <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[var(--text-secondary)]">
                          <button
                            type="button"
                            onClick={() => handleCopyMessage(msg.id, msg.content)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 sm:px-2 sm:py-1 rounded-xl sm:rounded-lg hover:bg-[var(--bg-elevated)] active:bg-[var(--bg-elevated)] text-xs sm:text-[11px] transition-colors cursor-pointer"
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

                          <button
                            type="button"
                            onClick={() => handleToggleSpeak(msg.id, msg.content)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 sm:px-2 sm:py-1 rounded-xl sm:rounded-lg hover:bg-[var(--bg-elevated)] active:bg-[var(--bg-elevated)] text-xs sm:text-[11px] transition-colors cursor-pointer"
                            title={lang === 'fa' ? 'خواندن صوتی پاسخ' : 'Read aloud'}
                          >
                            {speakingId === msg.id ? (
                              <>
                                <VolumeX className="w-3.5 h-3.5 text-[var(--accent)]" />
                                <span className="text-[var(--accent)]">{t('stop')}</span>
                              </>
                            ) : (
                              <>
                                <Volume2 className="w-3.5 h-3.5" />
                                <span className="hidden sm:inline">{lang === 'fa' ? 'بخوان' : 'Listen'}</span>
                              </>
                            )}
                          </button>

                          {isLastAssistant && (
                            <button
                              type="button"
                              onClick={onRegenerate}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 sm:px-2 sm:py-1 rounded-xl sm:rounded-lg hover:bg-[var(--bg-elevated)] active:bg-[var(--bg-elevated)] text-xs sm:text-[11px] transition-colors cursor-pointer"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              <span>{t('regenerate')}</span>
                            </button>
                          )}

                          {msg.content.length > 80 && (
                            <>
                              <button
                                type="button"
                                onClick={() =>
                                  void exportToDocx(
                                    activeProject?.name ||
                                      msg.content.split('\n')[0]?.replace(/^#+\s*/, '').slice(0, 60) ||
                                      'Hearth AI Response',
                                    msg.content
                                  )
                                }
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-xl sm:rounded-lg hover:bg-[var(--bg-elevated)] text-xs sm:text-[11px] transition-colors cursor-pointer"
                                title={lang === 'fa' ? 'دانلود به صورت Word (.docx)' : 'Export as Word (.docx)'}
                              >
                                <Download className="w-3.5 h-3.5" />
                                <span className="hidden sm:inline">.docx</span>
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  exportToPdf(
                                    activeProject?.name ||
                                      msg.content.split('\n')[0]?.replace(/^#+\s*/, '').slice(0, 60) ||
                                      'Hearth AI Response',
                                    msg.content
                                  )
                                }
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-xl sm:rounded-lg hover:bg-[var(--bg-elevated)] text-xs sm:text-[11px] transition-colors cursor-pointer"
                                title={lang === 'fa' ? 'خروجی PDF' : 'Export as PDF'}
                              >
                                <FileText className="w-3.5 h-3.5" />
                                <span className="hidden sm:inline">PDF</span>
                              </button>
                            </>
                          )}

                          {msg.usage && msg.usage.totalTokens > 0 && (
                            <span
                              className="ms-auto inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[var(--bg-elevated)]/80 text-[10px] font-mono-code text-[var(--text-secondary)]"
                              title={`Input: ${msg.usage.inputTokens} · Output: ${msg.usage.outputTokens}${msg.usage.estimated ? ' (estimated)' : ''}`}
                            >
                              <span>
                                {msg.usage.estimated ? '~' : ''}
                                {msg.usage.totalTokens.toLocaleString()} tok
                              </span>
                              <span className="hidden sm:inline opacity-75">
                                ({msg.usage.inputTokens}↑ {msg.usage.outputTokens}↓)
                              </span>
                              {msg.usage.usedPersonalKey && (
                                <span className="text-emerald-600 dark:text-emerald-400 font-sans font-semibold">
                                  · Key
                                </span>
                              )}
                            </span>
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

      {/* Bottom Composer (Native Floating Pill) */}
      <div className="shrink-0 px-2.5 sm:px-6 pb-safe pt-2 bg-gradient-to-t from-[var(--bg-canvas)] via-[var(--bg-canvas)]/95 to-transparent">
        <form
          onSubmit={handleSubmit}
          className="relative max-w-3xl mx-auto rounded-[24px] sm:rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-sm focus-within:border-[var(--accent)]/70 focus-within:ring-2 focus-within:ring-[var(--accent)]/15 transition-all p-2"
        >
          {/* Claude-Code Style Slash Command Palette */}
          {matchingSlash.length > 0 && (
            <div className="absolute bottom-full start-0 end-0 mb-2 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-xl p-1.5 z-30 max-h-64 overflow-y-auto">
              <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-[var(--text-secondary)] flex items-center gap-1.5">
                <Terminal className="w-3 h-3 text-[var(--accent)]" />
                {lang === 'fa' ? 'دستورهای سریع (Slash Commands)' : 'Quick Slash Commands'}
              </div>
              {matchingSlash.map((item, idx) => (
                <button
                  key={item.cmd}
                  ref={(el) => {
                    slashItemRefs.current[idx] = el;
                  }}
                  type="button"
                  onMouseEnter={() => setSlashIndex(idx)}
                  onClick={() => handleSelectSlash(item)}
                  className={`w-full text-start flex items-center justify-between gap-3 px-3 py-2 rounded-xl transition-colors cursor-pointer ${
                    idx === slashIndex
                      ? 'bg-[var(--bg-elevated)] ring-1 ring-[var(--accent)]/35'
                      : 'hover:bg-[var(--bg-elevated)]/60'
                  }`}
                >
                  <span className="font-mono-code text-xs font-semibold text-[var(--accent)]">
                    {item.cmd}
                  </span>
                  <span className="text-xs text-[var(--text-secondary)] truncate">
                    {lang === 'fa' ? item.descFa : item.descEn}
                  </span>
                </button>
              ))}
            </div>
          )}
          {/* Attachment Previews */}
          {(pendingAttachments.length > 0 || attaching || attachError) && (
            <div className="px-2 pt-1 pb-2 space-y-1.5 border-b border-[var(--border-subtle)]/70 mb-1">
              {attachError && (
                <div className="text-[11px] text-red-600 dark:text-red-400">{attachError}</div>
              )}
              <div className="flex flex-wrap items-center gap-2">
                {pendingAttachments.map((att) => (
                  <div
                    key={att.id}
                    className="relative group inline-flex items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-1.5 pr-7"
                  >
                    {att.kind === 'image' && att.dataUrl ? (
                      <img
                        src={att.dataUrl}
                        alt={att.name}
                        className="w-10 h-10 rounded-lg object-cover shrink-0"
                      />
                    ) : (
                      <div className="w-8 h-8 rounded-lg bg-[var(--accent)]/12 text-[var(--accent)] flex items-center justify-center shrink-0">
                        <FileText className="w-4 h-4" />
                      </div>
                    )}
                    <div className="min-w-0 max-w-[140px]">
                      <div className="text-xs font-medium text-[var(--text-primary)] truncate">
                        {att.name}
                      </div>
                      <div className="text-[10px] text-[var(--text-secondary)]">
                        {att.kind === 'image' ? 'Image' : `${Math.max(1, Math.round(att.size / 1024))} KB`}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setPendingAttachments((prev) => prev.filter((x) => x.id !== att.id))
                      }
                      className="absolute top-1 right-1 p-0.5 rounded-full bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-red-500 border border-[var(--border-subtle)] cursor-pointer"
                      title="Remove"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ))}
                {attaching && (
                  <span className="inline-flex items-center gap-1.5 text-xs text-[var(--text-secondary)] px-2">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--accent)]" />
                    {lang === 'fa' ? 'در حال پردازش فایل…' : 'Reading file…'}
                  </span>
                )}
              </div>
            </div>
          )}

          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="image/*,.pdf,.txt,.md,.csv,.json,.js,.ts,.tsx,.jsx,.py,.html,.css,.xml,.yaml,.yml"
            onChange={(e) => {
              if (e.target.files) handleFilesSelected(e.target.files);
            }}
            className="hidden"
          />

          <textarea
            ref={textareaRef}
            dir="auto"
            rows={1}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onPaste={handlePaste}
            onKeyDown={(e) => {
              if (matchingSlash.length > 0) {
                if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  setSlashIndex((i) => (i + 1) % matchingSlash.length);
                  return;
                }
                if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  setSlashIndex((i) => (i - 1 + matchingSlash.length) % matchingSlash.length);
                  return;
                }
                if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey)) {
                  e.preventDefault();
                  handleSelectSlash(matchingSlash[slashIndex] || matchingSlash[0]);
                  return;
                }
                if (e.key === 'Escape') {
                  e.preventDefault();
                  setSlashDismissed(true);
                  return;
                }
              }
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSubmit();
              }
            }}
            placeholder={
              activeProject
                ? `${activeProject.name}…`
                : lang === 'fa'
                  ? 'پیام به هارت AI…'
                  : 'Message Hearth AI…'
            }
            className="w-full px-3 py-2 bg-transparent text-[16px] sm:text-[15px] text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]/70 focus:outline-none resize-none max-h-40 sm:max-h-44"
          />

          <div className="flex items-center justify-between gap-1.5 px-1 pt-1">
            <div className="flex items-center gap-1 sm:gap-1.5 min-w-0">
              <button
                type="button"
                disabled={isStreaming || attaching}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center justify-center gap-1.5 w-9 h-9 sm:w-auto sm:px-2.5 sm:py-1.5 rounded-full sm:rounded-xl text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] active:scale-95 transition-all disabled:opacity-40 cursor-pointer shrink-0"
                title={lang === 'fa' ? 'افزودن عکس یا فایل (یا کشیدن و رها کردن)' : 'Attach image or file (or drag & drop / paste)'}
              >
                <Paperclip className="w-[18px] h-[18px] sm:w-4 sm:h-4" />
                <span className="hidden sm:inline">
                  {lang === 'fa' ? 'عکس / فایل' : 'Attach'}
                </span>
              </button>

              {/* Smart Live Web Search Mode: Auto (default) -> Always On -> Off */}
              <button
                type="button"
                onClick={onCycleWebSearchMode}
                className={`relative inline-flex items-center justify-center gap-1 h-9 px-2.5 sm:py-1.5 rounded-full sm:rounded-xl border text-xs font-medium active:scale-95 transition-all cursor-pointer shrink-0 ${
                  webSearchMode === 'on'
                    ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-400'
                    : webSearchMode === 'auto'
                      ? 'bg-[var(--accent)]/8 border-[var(--accent)]/25 text-[var(--accent)]'
                      : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]'
                }`}
                title={
                  webSearchMode === 'auto'
                    ? lang === 'fa'
                      ? 'جستجوی وب خودکار (هرجا لازم باشد خودش سرچ می‌کند) — برای همیشه روشن کلیک کنید'
                      : 'Auto Web Search (searches automatically when needed) — tap for Always On'
                    : webSearchMode === 'on'
                      ? lang === 'fa'
                        ? 'جستجوی وب همیشه روشن — برای خاموش کردن کلیک کنید'
                        : 'Web Search Always On — tap to turn Off'
                      : lang === 'fa'
                        ? 'جستجوی وب خاموش — برای حالت خودکار کلیک کنید'
                        : 'Web Search Off — tap for Auto'
                }
              >
                <Globe className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                {webSearchMode === 'auto' && (
                  <span className="sm:hidden absolute top-1.5 end-1.5 w-1.5 h-1.5 rounded-full bg-[var(--accent)]" />
                )}
                <span className="hidden sm:inline">
                  {webSearchMode === 'auto'
                    ? lang === 'fa'
                      ? 'وب خودکار'
                      : 'Web Auto'
                    : webSearchMode === 'on'
                      ? lang === 'fa'
                        ? 'وب روشن'
                        : 'Web On'
                      : lang === 'fa'
                        ? 'وب خاموش'
                        : 'Web Off'}
                </span>
              </button>

              {/* Voice Input (Persian & English Dictation) */}
              <button
                type="button"
                onClick={handleToggleVoice}
                className={`inline-flex items-center justify-center w-9 h-9 rounded-full sm:rounded-xl text-xs font-medium active:scale-95 transition-all cursor-pointer shrink-0 ${
                  isListening
                    ? 'bg-red-500/15 text-red-600 dark:text-red-400 animate-pulse'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]'
                }`}
                title={lang === 'fa' ? 'تایپ صوتی (فارسی و انگلیسی)' : 'Voice input (EN / FA)'}
              >
                {isListening ? <MicOff className="w-[18px] h-[18px]" /> : <Mic className="w-[18px] h-[18px]" />}
              </button>

              {/* Editable Skills Picker */}
              <button
                type="button"
                onClick={() => setSkillsOpen(true)}
                className={`inline-flex items-center justify-center gap-1.5 h-9 px-2.5 rounded-full sm:rounded-xl text-xs font-medium border active:scale-95 transition-all cursor-pointer shrink-0 ${
                  activeSkill
                    ? 'bg-[var(--accent-soft)] border-[var(--accent)]/40 text-[var(--accent)]'
                    : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]'
                }`}
                title={lang === 'fa' ? 'مهارت‌های تخصصی (Skills)' : 'Specialized AI Skills'}
              >
                <Sparkles className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                <span className="hidden sm:inline max-w-[110px] truncate">
                  {activeSkill
                    ? `${activeSkill.emoji} ${lang === 'fa' ? activeSkill.nameFa : activeSkill.nameEn}`
                    : lang === 'fa'
                      ? 'مهارت‌ها'
                      : 'Skills'}
                </span>
              </button>

              {/* Mobile Compact Effort Cycle Pill (1-tap cycle: Fast → Balanced → Deep) */}
              <button
                type="button"
                onClick={() =>
                  onSelectThinkingEffort(
                    thinkingEffort === 'low'
                      ? 'medium'
                      : thinkingEffort === 'medium'
                        ? 'high'
                        : 'low'
                  )
                }
                className="sm:hidden inline-flex items-center gap-1 h-9 px-2.5 rounded-full bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[11px] font-semibold text-[var(--text-primary)] active:scale-95 transition-all cursor-pointer shrink-0"
                title={lang === 'fa' ? 'تغییر دقت تفکر مدل' : 'Cycle thinking effort'}
              >
                <Brain className="w-3.5 h-3.5 text-[var(--accent)]" />
                <span>
                  {thinkingEffort === 'low'
                    ? lang === 'fa'
                      ? 'سریع'
                      : 'Fast'
                    : thinkingEffort === 'high'
                      ? lang === 'fa'
                        ? 'عمیق'
                        : 'Deep'
                      : lang === 'fa'
                        ? 'متعادل'
                        : 'Med'}
                </span>
              </button>

              {/* Desktop Thinking Effort Segmented Control */}
              <div
                className="hidden sm:inline-flex items-center rounded-xl bg-[var(--bg-elevated)] p-0.5 border border-[var(--border-subtle)] text-[11px]"
                title={lang === 'fa' ? 'میزان تفکر و دقت مدل' : 'Thinking / Reasoning Effort'}
              >
                <Brain className="w-3.5 h-3.5 text-[var(--accent)] mx-1.5 shrink-0" />
                {(
                  [
                    { id: 'low', en: 'Low', fa: 'سریع' },
                    { id: 'medium', en: 'Med', fa: 'متعادل' },
                    { id: 'high', en: 'High', fa: 'عمیق' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onSelectThinkingEffort(opt.id)}
                    className={`px-2 py-1 rounded-lg font-medium transition-colors cursor-pointer ${
                      thinkingEffort === opt.id
                        ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-2xs'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {lang === 'fa' ? opt.fa : opt.en}
                  </button>
                ))}
              </div>
            </div>

            {isStreaming ? (
              <button
                type="button"
                onClick={onStopStreaming}
                className="inline-flex items-center justify-center gap-1.5 h-9 px-3.5 rounded-full sm:rounded-xl bg-stone-800 dark:bg-stone-200 text-white dark:text-stone-900 text-xs font-medium active:scale-95 transition-transform cursor-pointer shrink-0"
              >
                <Square className="w-3 h-3 fill-current" />
                {t('stop')}
              </button>
            ) : (
              <button
                type="submit"
                disabled={(!input.trim() && pendingAttachments.length === 0) || attaching}
                className="inline-flex items-center justify-center w-9 h-9 rounded-full sm:rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] active:scale-95 text-white shadow-2xs transition-all disabled:opacity-40 cursor-pointer shrink-0"
                aria-label="Send message"
              >
                <Send className="w-4 h-4" />
              </button>
            )}
          </div>
        </form>

        {/* Subtle Live Clock & Per-Request Usage Status Strip */}
        <div className="max-w-3xl mx-auto mt-1.5 px-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px] text-[var(--text-secondary)]">
          <span
            className="inline-flex items-center gap-1.5 font-mono-code tabular-nums"
            title={formattedDateTooltip}
          >
            <Clock className="w-3 h-3 text-[var(--accent)]/80" />
            <span>{formattedClock}</span>
          </span>

          <div className="inline-flex items-center flex-wrap gap-x-2.5 gap-y-0.5 font-mono-code tabular-nums">
            {isStreaming ? (
              <span className="inline-flex items-center gap-1 text-[var(--accent)] animate-pulse font-sans">
                <Zap className="w-3 h-3" />
                {lang === 'fa' ? 'در حال محاسبه مصرف…' : 'Tracking usage…'}
              </span>
            ) : lastAssistantUsage ? (
              <span
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-[var(--accent-soft)]/70 text-[var(--accent)]"
                title={`Input: ${lastAssistantUsage.inputTokens.toLocaleString()} · Output: ${lastAssistantUsage.outputTokens.toLocaleString()}`}
              >
                <Zap className="w-3 h-3" />
                <span>
                  {lang === 'fa'
                    ? `آخرین: +${lastAssistantUsage.totalTokens.toLocaleString()} توکن`
                    : `Last: +${lastAssistantUsage.totalTokens.toLocaleString()} tok`}
                </span>
              </span>
            ) : null}

            {chatTotalTokens > 0 && (
              <span className="hidden sm:inline opacity-80">
                {lang === 'fa'
                  ? `کل چت: ${chatTotalTokens.toLocaleString()}`
                  : `Chat: ${chatTotalTokens.toLocaleString()} tok`}
              </span>
            )}

            <span className="opacity-85">
              {profile.role === 'admin'
                ? lang === 'fa'
                  ? `امروز: ${usedTodayCount} پیام`
                  : `Today: ${usedTodayCount} msgs`
                : lang === 'fa'
                  ? `امروز: ${usedTodayCount}/${profile.dailyLimit}`
                  : `Today: ${usedTodayCount}/${profile.dailyLimit}`}
            </span>
          </div>
        </div>
      </div>

      {skillsOpen && (
        <SkillsModal
          lang={lang}
          skills={skills}
          activeSkillId={activeSkillId}
          onSelectSkill={onSelectSkill}
          onSaveCustomSkill={onSaveCustomSkill}
          onDeleteCustomSkill={onDeleteCustomSkill}
          onClose={() => setSkillsOpen(false)}
        />
      )}
    </div>
  );
};
