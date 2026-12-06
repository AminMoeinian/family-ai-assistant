import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Briefcase,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Circle,
  Copy,
  Check,
  Download,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  Globe,
  History,
  Layers,
  Loader2,
  Play,
  Plus,
  Presentation,
  Save,
  Sparkles,
  Square,
  Trash2,
  Upload,
  Wand2,
  X,
  Code2,
  Pencil,
  Eye,
  AlertCircle,
} from 'lucide-react';
import type {
  ModelOption,
  SavedCoworkSession,
  SharedProvidersConfig,
  ThinkingEffort,
  UserAiSettings,
  UserMemory,
  UserProfile,
} from '../types';
import {
  deleteCoworkSession,
  saveCoworkSession,
  subscribeCoworkSessions,
} from '../lib/firebase';
import { useI18n } from '../i18n';
import { ModelSelector } from './ModelSelector';
import { MarkdownRenderer } from './MarkdownRenderer';
import { compressImageToDataUrl, extractTextFromFile, isImageFile } from '../lib/fileParser';
import {
  downloadBlob,
  exportSlidesAsHtml,
  pickLocalFolder,
  readFolderFromFileList,
  saveFileToLocalFolder,
  supportsLocalFolderPicker,
  type WorkspaceFile,
} from '../lib/localWorkspace';
import {
  exportToDocx,
  exportToPdf,
  exportToPptx,
  exportToXlsx,
} from '../lib/fileExporters';
import {
  executeCoworkStep,
  generateCoworkPlan,
  refineCoworkDeliverable,
  runCoworkFollowUp,
  type CoworkDeliverable,
  type CoworkStep,
} from '../lib/coworkEngine';

interface CoworkViewProps {
  profile: UserProfile;
  models: ModelOption[];
  selectedModelId: string;
  onSelectModel: (id: string) => void;
  thinkingEffort: ThinkingEffort;
  onSelectThinkingEffort: (eff: ThinkingEffort) => void;
  memories: UserMemory[];
  sharedProviders: SharedProvidersConfig;
  userAiSettings: UserAiSettings;
  onSwitchToChat: () => void;
  onGoHome: () => void;
}

function parseCsvRows(csv: string): string[][] {
  const lines = csv
    .trim()
    .split(/\r?\n/)
    .filter((l) => l.trim().length > 0);
  return lines.map((line) => {
    const cells: string[] = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        inQuotes = !inQuotes;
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

const TEMPLATES = {
  en: [
    {
      title: 'Research Brief + Slide Deck',
      goal: 'Research the latest productivity habits for busy professionals, write a concise executive document, and create a 6-slide presentation deck.',
    },
    {
      title: 'Monthly Budget & Tracker Sheet',
      goal: 'Create a structured monthly personal budget spreadsheet (CSV) with categories, targets, and tips, plus a 1-page financial plan document.',
    },
    {
      title: 'Interactive Study / Planner App',
      goal: 'Build an interactive weekly habit & study planner web widget (HTML) with checkboxes and progress bar, plus a short guide.',
    },
    {
      title: 'Summarize Connected Files',
      goal: 'Analyze all my connected workspace files, extract key insights, action items, and produce a clean summary report.',
    },
  ],
  fa: [
    {
      title: 'گزارش کامل + اسلاید ارائه',
      goal: 'درباره بهترین روش‌های مدیریت زمان و برنامه‌ریزی روزانه تحقیق کن، یک گزارش کامل و کاربردی بنویس و یک ارائه ۶ اسلایدی شیک بساز.',
    },
    {
      title: 'اکسل بودجه و هزینه‌های ماهانه',
      goal: 'یک جدول اکسل (CSV) کامل برای مدیریت بودجه و پس‌انداز ماهانه بساز و کنارش یک راهنمای کوتاه مدیریت مالی بنویس.',
    },
    {
      title: 'برنامه‌ریز تعاملی هفتگی',
      goal: 'یک صفحه تعاملی (HTML) زیبا و فارسی برای برنامه‌ریزی هفتگی با چک‌لیست و نوار پیشرفت بساز.',
    },
    {
      title: 'تحلیل و خلاصه‌سازی فایل‌های من',
      goal: 'تمام فایل‌های متصل‌شده در فضای کارم را بخوان، نکات کلیدی و کارهای بعدی را استخراج کن و یک گزارش منظم تحویل بده.',
    },
  ],
};

export const CoworkView: React.FC<CoworkViewProps> = ({
  profile,
  models,
  selectedModelId,
  onSelectModel,
  thinkingEffort,
  onSelectThinkingEffort,
  memories,
  sharedProviders,
  userAiSettings,
  onSwitchToChat,
  onGoHome,
}) => {
  const { lang, isRtl } = useI18n();
  const isFa = lang === 'fa';

  const [goal, setGoal] = useState('');
  const [enableWebSearch, setEnableWebSearch] = useState(true);
  const [workspaceFiles, setWorkspaceFiles] = useState<WorkspaceFile[]>([]);
  const [folderName, setFolderName] = useState<string | null>(null);
  const [openingFolder, setOpeningFolder] = useState(false);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const folderHandleRef = useRef<any>(null);

  const [planSummary, setPlanSummary] = useState('');
  const [steps, setSteps] = useState<CoworkStep[]>([]);
  const [deliverables, setDeliverables] = useState<CoworkDeliverable[]>([]);
  const [activeDeliverableId, setActiveDeliverableId] = useState<string | null>(null);
  const [livePreviewText, setLivePreviewText] = useState('');
  const [isRunning, setIsRunning] = useState(false);
  const [runError, setRunError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Saved Cowork history (persisted in Firestore `users/{uid}/cowork_sessions`)
  const [savedSessions, setSavedSessions] = useState<SavedCoworkSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(true);
  const [mobilePane, setMobilePane] = useState<'plan' | 'studio'>('plan');

  useEffect(() => {
    return subscribeCoworkSessions(profile.uid, setSavedSessions);
  }, [profile.uid]);

  const handleLoadSession = (s: SavedCoworkSession) => {
    setActiveSessionId(s.id);
    setGoal(s.goal);
    setPlanSummary(s.planSummary);
    setSteps(s.steps);
    setDeliverables(s.deliverables);
    setActiveDeliverableId(s.deliverables[0]?.id || null);
    setSlideIdx(0);
    setArtifactViewMode('preview');
    setHistoryOpen(false);
    if (s.deliverables.length > 0) setMobilePane('studio');
  };

  const handleNewSession = () => {
    setActiveSessionId(null);
    setGoal('');
    setPlanSummary('');
    setSteps([]);
    setDeliverables([]);
    setActiveDeliverableId(null);
    setRunError(null);
    setHistoryOpen(false);
  };

  // Deliverable viewer states
  const [slideIdx, setSlideIdx] = useState(0);
  const [artifactViewMode, setArtifactViewMode] = useState<'preview' | 'code'>('preview');
  const [refinePrompt, setRefinePrompt] = useState('');
  const [followUpMode, setFollowUpMode] = useState<'followup' | 'refine'>('followup');
  const [refining, setRefining] = useState(false);
  const [copied, setCopied] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const fileUploadRef = useRef<HTMLInputElement>(null);
  const folderFallbackRef = useRef<HTMLInputElement>(null);

  const activeDeliverable = useMemo(
    () => deliverables.find((d) => d.id === activeDeliverableId) || deliverables[0] || null,
    [deliverables, activeDeliverableId]
  );

  const chosenModel = useMemo(
    () => models.find((m) => m.id === selectedModelId) || models[0],
    [models, selectedModelId]
  );

  const flashToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3500);
  };

  const handleOpenFolder = async () => {
    if (openingFolder) return;
    if (!supportsLocalFolderPicker()) {
      folderFallbackRef.current?.click();
      return;
    }
    setOpeningFolder(true);
    try {
      const res = await pickLocalFolder();
      setFolderName(res.folderName);
      folderHandleRef.current = res.handle;
      setWorkspaceFiles((prev) => [
        ...prev.filter((f) => f.source !== 'folder'),
        ...res.files,
      ]);
      const readableCount = Math.max(0, res.files.length - 1);
      flashToast(
        isFa
          ? `پوشه «${res.folderName}» خوانده شد (${res.totalIndexed} مورد فهرست، ${readableCount} فایل با متن کامل)`
          : `Connected "${res.folderName}" (${res.totalIndexed} items indexed, ${readableCount} files read)`
      );
    } catch (err) {
      if (
        err instanceof Error &&
        err.name !== 'AbortError' &&
        !err.message.includes('already active')
      ) {
        setRunError(err.message);
      }
    } finally {
      setOpeningFolder(false);
    }
  };

  const handleFallbackFolderSelected = async (fileList: FileList) => {
    if (!fileList || fileList.length === 0) return;
    setOpeningFolder(true);
    try {
      const res = await readFolderFromFileList(fileList);
      setFolderName(res.folderName);
      folderHandleRef.current = null;
      setWorkspaceFiles((prev) => [
        ...prev.filter((f) => f.source !== 'folder'),
        ...res.files,
      ]);
      const readableCount = Math.max(0, res.files.length - 1);
      flashToast(
        isFa
          ? `پوشه «${res.folderName}» خوانده شد (${res.totalIndexed} مورد فهرست، ${readableCount} فایل با متن کامل)`
          : `Loaded "${res.folderName}" (${res.totalIndexed} items indexed, ${readableCount} files read)`
      );
    } catch (err) {
      setRunError(err instanceof Error ? err.message : 'Failed to read folder.');
    } finally {
      setOpeningFolder(false);
    }
  };

  const handleUploadFiles = async (files: FileList) => {
    const added: WorkspaceFile[] = [];
    for (const file of Array.from(files).slice(0, 20)) {
      try {
        if (isImageFile(file)) {
          const { dataUrl, mimeType } = await compressImageToDataUrl(file);
          added.push({
            id: `up-img-${Date.now()}-${file.name}`,
            name: file.name,
            size: file.size,
            content: `[Image attached visually: ${file.name}]`,
            source: 'upload',
            kind: 'image',
            dataUrl,
            mimeType,
          });
        } else {
          const content = await extractTextFromFile(file);
          added.push({
            id: `up-${Date.now()}-${file.name}`,
            name: file.name,
            size: file.size,
            content: content.slice(0, 25000),
            source: 'upload',
            kind: 'text',
          });
        }
      } catch {
        // skip unsupported
      }
    }
    if (added.length > 0) {
      setWorkspaceFiles((prev) => [...prev, ...added].slice(0, 45));
      flashToast(
        isFa ? `${added.length} فایل اضافه شد` : `Added ${added.length} file(s) to workspace`
      );
    }
  };

  const handleRunCowork = async (goalOverride?: string) => {
    const activeGoal = (goalOverride ?? goal).trim();
    if (!activeGoal || isRunning || !chosenModel) return;
    if (goalOverride) setGoal(goalOverride);

    setRunError(null);
    setIsRunning(true);
    setSteps([]);
    setPlanSummary('');
    setDeliverables([]);
    setActiveDeliverableId(null);
    setLivePreviewText('');
    setSlideIdx(0);
    setArtifactViewMode('preview');

    const controller = new AbortController();
    abortRef.current = controller;

    const ctx = {
      model: chosenModel,
      thinkingEffort,
      enableWebSearch,
      profile,
      memories,
      sharedProviders,
      userAiSettings,
      workspaceFiles,
      signal: controller.signal,
    };

    try {
      // Phase 1: Plan
      const plan = await generateCoworkPlan(activeGoal, ctx);
      if (controller.signal.aborted) return;
      setPlanSummary(plan.summary);
      setSteps(plan.steps);

      // Phase 2: Autonomous Step Execution Loop
      let accumulatedNotes = '';
      let latestSteps = [...plan.steps];
      let latestDeliverables: CoworkDeliverable[] = [];
      const createdAt = Date.now();
      let sessionId: string | undefined = undefined;

      for (let i = 0; i < plan.steps.length; i++) {
        if (controller.signal.aborted) break;
        const step = plan.steps[i];
        setLivePreviewText('');
        latestSteps = latestSteps.map((s, idx) => (idx === i ? { ...s, status: 'running' } : s));
        setSteps(latestSteps);

        try {
          const result = await executeCoworkStep({
            goal: activeGoal,
            step,
            previousNotes: accumulatedNotes,
            ctx,
            onStream: (tok) => setLivePreviewText((prev) => prev + tok),
          });

          accumulatedNotes += `\n\n## ${step.title}\n${result.summaryText.slice(0, 4000)}`;

          if (result.deliverable) {
            const newDel = result.deliverable;
            latestDeliverables = [...latestDeliverables, newDel];
            setDeliverables(latestDeliverables);
            setActiveDeliverableId(newDel.id);
            setSlideIdx(0);
          }

          latestSteps = latestSteps.map((s, idx) =>
            idx === i
              ? { ...s, status: 'done', outputSummary: result.summaryText.slice(0, 140) }
              : s
          );
          setSteps(latestSteps);

          // Persist progress automatically to Firestore Cowork History
          sessionId = await saveCoworkSession(profile.uid, {
            id: sessionId,
            goal: activeGoal,
            planSummary: plan.summary,
            steps: latestSteps,
            deliverables: latestDeliverables,
            createdAt,
            updatedAt: Date.now(),
          }).catch(() => sessionId);
          if (sessionId) setActiveSessionId(sessionId);
        } catch (err) {
          if (controller.signal.aborted) break;
          const msg = err instanceof Error ? err.message : 'Step failed';
          latestSteps = latestSteps.map((s, idx) =>
            idx === i ? { ...s, status: 'error', error: msg } : s
          );
          setSteps(latestSteps);
          setRunError(msg);
          break;
        }
      }
    } catch (err) {
      if (!controller.signal.aborted) {
        setRunError(err instanceof Error ? err.message : 'Cowork run failed.');
      }
    } finally {
      setIsRunning(false);
      setLivePreviewText('');
      abortRef.current = null;
    }
  };

  const handleRefine = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!refinePrompt.trim() || refining || !chosenModel) return;
    const promptText = refinePrompt.trim();
    const isRefineAction = followUpMode === 'refine' && Boolean(activeDeliverable);
    setRefining(true);
    setRunError(null);
    const controller = new AbortController();
    abortRef.current = controller;

    const ctx = {
      model: chosenModel,
      thinkingEffort,
      enableWebSearch,
      profile,
      memories,
      sharedProviders,
      userAiSettings,
      workspaceFiles,
      signal: controller.signal,
    };

    try {
      let nextDeliverables: CoworkDeliverable[];
      if (isRefineAction && activeDeliverable) {
        const updated = await refineCoworkDeliverable({
          deliverable: activeDeliverable,
          instruction: promptText,
          ctx,
          onStream: () => {},
        });
        nextDeliverables = deliverables.map((d) => (d.id === updated.id ? updated : d));
        setDeliverables(nextDeliverables);
        flashToast(isFa ? 'خروجی با موفقیت ویرایش و ذخیره شد!' : 'Deliverable updated & saved!');
      } else {
        const created = await runCoworkFollowUp({
          question: promptText,
          deliverables,
          ctx,
          onStream: () => {},
        });
        nextDeliverables = [...deliverables, created];
        setDeliverables(nextDeliverables);
        setActiveDeliverableId(created.id);
        setSlideIdx(0);
        setArtifactViewMode('preview');
        flashToast(isFa ? 'پاسخ سؤال بعدی آماده شد!' : 'Follow-up ready!');
      }

      setRefinePrompt('');
      if (activeSessionId) {
        saveCoworkSession(profile.uid, {
          id: activeSessionId,
          goal,
          planSummary,
          steps,
          deliverables: nextDeliverables,
          createdAt: savedSessions.find((s) => s.id === activeSessionId)?.createdAt || Date.now(),
          updatedAt: Date.now(),
        }).catch(() => {});
      }
    } catch (err) {
      setRunError(err instanceof Error ? err.message : 'Follow-up failed.');
    } finally {
      setRefining(false);
      abortRef.current = null;
    }
  };

  const handleSaveToFolder = async (del: CoworkDeliverable) => {
    if (!folderHandleRef.current) return;
    const ext =
      del.type === 'sheet' ? '.csv' : del.type === 'html' ? '.html' : del.type === 'slides' ? '.json' : '.md';
    try {
      await saveFileToLocalFolder(folderHandleRef.current, `${del.title}${ext}`, del.content);
      flashToast(
        isFa ? `در پوشه «${folderName}» ذخیره شد!` : `Saved to "${folderName}" folder!`
      );
    } catch (err) {
      setRunError(err instanceof Error ? err.message : 'Failed to save to local folder.');
    }
  };

  const handleCopyDeliverable = async (del: CoworkDeliverable) => {
    await navigator.clipboard.writeText(del.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  const renderTypeIcon = (type: CoworkDeliverable['type']) => {
    if (type === 'slides') return <Presentation className="w-3.5 h-3.5" />;
    if (type === 'sheet') return <FileSpreadsheet className="w-3.5 h-3.5" />;
    if (type === 'html') return <Code2 className="w-3.5 h-3.5" />;
    return <FileText className="w-3.5 h-3.5" />;
  };

  return (
    <div className="fixed inset-0 flex flex-col bg-[var(--bg-canvas)] text-[var(--text-primary)] overflow-hidden">
      {/* Top Bar */}
      <header className="shrink-0 pt-safe border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] z-20">
        <div className="h-14 px-2.5 sm:px-5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onGoHome}
            className="inline-flex items-center gap-1.5 rounded-xl px-1.5 py-1 hover:bg-[var(--bg-elevated)] transition-colors cursor-pointer group shrink-0"
            title={isFa ? 'بازگشت به صفحه اول' : 'Go to Home'}
          >
            <div className="w-7 h-7 rounded-lg bg-[var(--accent)] text-white flex items-center justify-center shadow-2xs group-hover:scale-105 transition-transform">
              <Sparkles className="w-4 h-4" />
            </div>
            <span className="hidden md:inline font-serif-display text-base font-medium text-[var(--text-primary)]">
              Hearth AI
            </span>
          </button>

          {/* Mobile Compact Back-to-Chat Pill */}
          <button
            type="button"
            onClick={onSwitchToChat}
            className="sm:hidden inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-xs font-semibold text-[var(--text-primary)] active:scale-95 shrink-0 cursor-pointer"
          >
            {isFa ? 'چت' : 'Chat'}
          </button>

          {/* Desktop Chat / Cowork Mode Switcher */}
          <div className="hidden sm:inline-flex items-center rounded-xl bg-[var(--bg-elevated)] p-0.5 border border-[var(--border-subtle)] text-xs font-semibold shrink-0">
            <button
              type="button"
              onClick={onSwitchToChat}
              className="px-2.5 py-1 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              {isFa ? 'چت' : 'Chat'}
            </button>
            <button
              type="button"
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[var(--accent)] text-white shadow-2xs cursor-pointer"
            >
              <Briefcase className="w-3.5 h-3.5" />
              Cowork
            </button>
          </div>

          <div className="min-w-0 flex-1 sm:flex-initial">
            <ModelSelector
              models={models}
              selectedModelId={selectedModelId}
              onSelect={onSelectModel}
            />
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {/* Saved Cowork History Toggle */}
          <button
            type="button"
            onClick={() => setHistoryOpen((h) => !h)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-medium transition-colors cursor-pointer ${
              historyOpen
                ? 'bg-[var(--accent)]/12 border-[var(--accent)]/40 text-[var(--accent)]'
                : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
            title={isFa ? 'تاریخچه کارهای ذخیره شده Cowork' : 'Saved Cowork History'}
          >
            <History className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">
              {isFa ? `تاریخچه (${savedSessions.length})` : `History (${savedSessions.length})`}
            </span>
          </button>

          <button
            type="button"
            onClick={handleNewSession}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-elevated)] text-xs font-medium text-[var(--text-primary)] cursor-pointer"
            title={isFa ? 'پروژه Cowork جدید' : 'New Cowork Run'}
          >
            <Plus className="w-3.5 h-3.5" />
            <span className="hidden md:inline">{isFa ? 'جدید' : 'New'}</span>
          </button>

          {/* Web Search Toggle (sm+ in header; accessible inside Goal pane on mobile) */}
          <button
            type="button"
            onClick={() => setEnableWebSearch((w) => !w)}
            className={`hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-medium transition-colors cursor-pointer ${
              enableWebSearch
                ? 'bg-emerald-500/12 border-emerald-500/35 text-emerald-700 dark:text-emerald-400'
                : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
            }`}
            title={isFa ? 'جستجوی زنده وب (روی مدل‌های جمنای)' : 'Live Web Search Grounding'}
          >
            <Globe className="w-3.5 h-3.5" />
            <span>{isFa ? 'جستجوی وب' : 'Web Search'}</span>
          </button>

          {/* Thinking Effort */}
          <div className="hidden md:inline-flex items-center rounded-xl bg-[var(--bg-elevated)] p-0.5 border border-[var(--border-subtle)] text-[11px]">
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
                className={`px-2 py-1 rounded-lg font-medium cursor-pointer ${
                  thinkingEffort === opt.id
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-2xs'
                    : 'text-[var(--text-secondary)]'
                }`}
              >
                {isFa ? opt.fa : opt.en}
              </button>
            ))}
          </div>
        </div>
        </div>
      </header>

      {/* Mobile Pane Switcher (Plan & Files | Studio Output) */}
      <div className="lg:hidden shrink-0 px-3 py-2 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => setMobilePane('plan')}
          className={`flex-1 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
            mobilePane === 'plan'
              ? 'bg-[var(--accent)] text-white shadow-2xs'
              : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)]'
          }`}
        >
          {isFa ? 'هدف و مراحل کار' : 'Goal & Plan'}
        </button>
        <button
          type="button"
          onClick={() => setMobilePane('studio')}
          className={`flex-1 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
            mobilePane === 'studio'
              ? 'bg-[var(--accent)] text-white shadow-2xs'
              : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)]'
          }`}
        >
          {isFa
            ? `خروجی‌ها (${deliverables.length})`
            : `Studio Output (${deliverables.length})`}
        </button>
      </div>

      {toast && (
        <div className="fixed bottom-5 end-5 z-50 px-4 py-2.5 rounded-xl bg-[var(--accent)] text-white text-xs font-medium shadow-lg">
          {toast}
        </div>
      )}

      {/* Split Workspace: Left = Goal + Files + Agentic Checklist | Right = Deliverables Studio */}
      <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden">
        {/* Left Execution Pane */}
        <div
          className={`${
            mobilePane === 'plan' ? 'flex' : 'hidden lg:flex'
          } flex-1 lg:flex-initial w-full lg:w-[420px] xl:w-[460px] shrink-0 lg:border-e border-[var(--border-subtle)] bg-[var(--bg-sidebar)]/50 flex-col min-h-0`}
        >
          <div className="flex-1 overflow-y-auto scroll-touch p-3.5 sm:p-4 space-y-4 pb-safe">
            {/* Saved Cowork History List */}
            {historyOpen && (
              <div className="p-3.5 rounded-2xl bg-[var(--bg-surface)] border border-[var(--accent)]/35 space-y-2.5 shadow-xs">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[var(--text-primary)] inline-flex items-center gap-1.5">
                    <History className="w-3.5 h-3.5 text-[var(--accent)]" />
                    {isFa ? 'کارهای ذخیره‌شده Cowork' : 'Saved Cowork Sessions'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setHistoryOpen(false)}
                    className="p-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                {savedSessions.length === 0 ? (
                  <p className="text-xs text-[var(--text-secondary)] py-2">
                    {isFa
                      ? 'هنوز پروژه Cowork ذخیره نشده است. هر اجرا خودکار اینجا ذخیره می‌شود.'
                      : 'No saved Cowork runs yet. Every run saves here automatically.'}
                  </p>
                ) : (
                  <div className="space-y-1.5 max-h-56 overflow-y-auto">
                    {savedSessions.map((s) => (
                      <div
                        key={s.id}
                        className={`flex items-center justify-between gap-2 p-2.5 rounded-xl border text-xs transition-colors ${
                          s.id === activeSessionId
                            ? 'bg-[var(--accent)]/10 border-[var(--accent)]/40'
                            : 'bg-[var(--bg-canvas)] border-[var(--border-subtle)] hover:bg-[var(--bg-elevated)]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => handleLoadSession(s)}
                          className="flex-1 min-w-0 text-start cursor-pointer"
                        >
                          <div className="font-medium text-[var(--text-primary)] truncate">
                            {s.goal}
                          </div>
                          <div className="text-[10px] text-[var(--text-secondary)] mt-0.5">
                            {s.deliverables.length} {isFa ? 'خروجی' : 'deliverables'} ·{' '}
                            {new Date(s.updatedAt).toLocaleDateString()}
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            deleteCoworkSession(profile.uid, s.id);
                            if (activeSessionId === s.id) handleNewSession();
                          }}
                          className="p-1 text-[var(--text-secondary)] hover:text-red-500 shrink-0 cursor-pointer"
                          title={isFa ? 'حذف' : 'Delete'}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Goal Box */}
            <div className="p-3.5 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-3 shadow-2xs">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
                  <Wand2 className="w-4 h-4 text-[var(--accent)]" />
                  <span>{isFa ? 'هدفت رو بگو تا مرحله‌به‌مرحله بسازم' : 'Give Cowork a Goal'}</span>
                </div>
              </div>

              <textarea
                dir="auto"
                rows={3}
                value={goal}
                onChange={(e) => setGoal(e.target.value)}
                placeholder={
                  isFa
                    ? 'مثلاً: این فایل‌ها رو بخون، یک گزارش شیک، یک ارائه ۵ اسلایدی و یک جدول اکسل بساز…'
                    : 'e.g., Read my files, research key points, write a report, and build a 6-slide presentation…'
                }
                className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]/25 resize-none"
              />

              {/* Local Folder & File Upload Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={openingFolder}
                    onClick={handleOpenFolder}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-canvas)] text-xs font-medium text-[var(--text-primary)] disabled:opacity-50 cursor-pointer"
                    title={isFa ? 'اتصال و خواندن کامل یک پوشه (و زیرپوشه‌ها) از کامپیوتر' : 'Connect & recursively read a local folder'}
                  >
                    {openingFolder ? (
                      <Loader2 className="w-3.5 h-3.5 text-[var(--accent)] animate-spin" />
                    ) : (
                      <FolderOpen className="w-3.5 h-3.5 text-[var(--accent)]" />
                    )}
                    <span>
                      {openingFolder
                        ? isFa
                          ? 'در حال خواندن پوشه...'
                          : 'Reading folder...'
                        : folderName
                          ? folderName
                          : isFa
                            ? 'باز کردن پوشه'
                            : 'Local Folder'}
                    </span>
                  </button>
                  <input
                    ref={folderFallbackRef}
                    type="file"
                    multiple
                    {...({ webkitdirectory: '', directory: '' } as Record<string, string>)}
                    onChange={(e) => {
                      if (e.target.files) void handleFallbackFolderSelected(e.target.files);
                      e.target.value = '';
                    }}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileUploadRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-canvas)] text-xs font-medium text-[var(--text-primary)] cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>{isFa ? 'افزودن فایل' : 'Add Files'}</span>
                  </button>
                  <input
                    ref={fileUploadRef}
                    type="file"
                    multiple
                    accept=".jpg,.jpeg,.png,.webp,.gif,.docx,.xlsx,.pptx,.pdf,.txt,.md,.csv,.tsv,.json,.html,.css,.js,.jsx,.ts,.tsx,.py,.sql,.yaml,.yml,.xml"
                    onChange={(e) => {
                      if (e.target.files) handleUploadFiles(e.target.files);
                      e.target.value = '';
                    }}
                    className="hidden"
                  />
                </div>

                {isRunning ? (
                  <button
                    type="button"
                    onClick={() => abortRef.current?.abort()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-stone-800 dark:bg-stone-200 text-white dark:text-stone-900 text-xs font-semibold cursor-pointer"
                  >
                    <Square className="w-3 h-3 fill-current" />
                    {isFa ? 'توقف' : 'Stop'}
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={!goal.trim()}
                    onClick={() => handleRunCowork()}
                    className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold disabled:opacity-40 cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                    {isFa ? 'شروع اجرا' : 'Run Cowork'}
                  </button>
                )}
              </div>

              {/* Connected Files Chips + Auto CLAUDE.md / INSTRUCTIONS.md detection */}
              {workspaceFiles.length > 0 && (
                <div className="space-y-1.5 pt-1">
                  {workspaceFiles.some((f) =>
                    /^(claude|hearth|instructions|agents)\.md$/i.test(f.name)
                  ) && (
                    <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-500/12 border border-emerald-500/30 text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      {isFa ? 'فایل قوانین پوشه (CLAUDE.md / INSTRUCTIONS.md) خودکار بارگذاری شد' : 'Workspace rules file auto-loaded'}
                    </div>
                  )}
                  <div className="flex flex-wrap gap-1.5">
                  {workspaceFiles.map((f) => (
                    <span
                      key={f.id}
                      className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[11px] text-[var(--text-secondary)]"
                    >
                      {f.kind === 'image' && f.dataUrl ? (
                        <img
                          src={f.dataUrl}
                          alt={f.name}
                          className="w-4 h-4 rounded object-cover shrink-0 border border-[var(--border-subtle)]"
                        />
                      ) : (
                        <FileText className="w-3 h-3 text-[var(--accent)]" />
                      )}
                      <span className="truncate max-w-[130px]">{f.name}</span>
                      <button
                        type="button"
                        onClick={() =>
                          setWorkspaceFiles((prev) => prev.filter((x) => x.id !== f.id))
                        }
                        className="hover:text-red-500 cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                  </div>
                </div>
              )}
            </div>

            {runError && (
              <div className="flex items-start gap-2 p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{runError}</span>
              </div>
            )}

            {/* Quick Templates when idle */}
            {steps.length === 0 && !isRunning && (
              <div className="space-y-2">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)] px-1">
                  {isFa ? 'قالب‌های آماده Cowork' : 'Quick Cowork Templates'}
                </div>
                <div className="grid grid-cols-1 gap-2">
                  {(isFa ? TEMPLATES.fa : TEMPLATES.en).map((tpl) => (
                    <button
                      key={tpl.title}
                      type="button"
                      onClick={() => handleRunCowork(tpl.goal)}
                      className="p-3 rounded-xl bg-[var(--bg-surface)] hover:bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-start transition-colors cursor-pointer group"
                    >
                      <div className="text-xs font-semibold text-[var(--text-primary)] group-hover:text-[var(--accent)]">
                        {tpl.title}
                      </div>
                      <p className="text-[11px] text-[var(--text-secondary)] mt-0.5 line-clamp-2">
                        {tpl.goal}
                      </p>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Live Agentic Plan & Checklist */}
            {(steps.length > 0 || isRunning) && (
              <div className="p-4 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[var(--text-primary)] inline-flex items-center gap-1.5">
                    <Layers className="w-4 h-4 text-[var(--accent)]" />
                    {isFa ? 'برنامه اجرایی زنده' : 'Live Execution Plan'}
                  </span>
                  {isRunning && (
                    <span className="inline-flex items-center gap-1 text-[11px] text-[var(--accent)] font-medium">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      {isFa ? 'در حال اجرا…' : 'Executing…'}
                    </span>
                  )}
                </div>

                {planSummary && (
                  <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                    {planSummary}
                  </p>
                )}

                <div className="space-y-2">
                  {steps.map((s) => (
                    <div
                      key={s.id}
                      className={`p-2.5 rounded-xl border text-xs flex items-start gap-2.5 ${
                        s.status === 'running'
                          ? 'bg-[var(--accent)]/6 border-[var(--accent)]/40'
                          : 'bg-[var(--bg-canvas)] border-[var(--border-subtle)]'
                      }`}
                    >
                      <div className="mt-0.5 shrink-0">
                        {s.status === 'done' ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                        ) : s.status === 'running' ? (
                          <Loader2 className="w-4 h-4 text-[var(--accent)] animate-spin" />
                        ) : s.status === 'error' ? (
                          <AlertCircle className="w-4 h-4 text-red-500" />
                        ) : (
                          <Circle className="w-4 h-4 text-[var(--text-secondary)]/50" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="font-medium text-[var(--text-primary)]">{s.title}</div>
                        {s.deliverableType !== 'none' && (
                          <span className="inline-block mt-1 text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded bg-[var(--bg-elevated)] text-[var(--accent)]">
                            {s.deliverableType}
                          </span>
                        )}
                        {s.error && (
                          <div className="mt-1 text-[11px] text-red-600 dark:text-red-400">
                            {s.error}
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right Pane: Deliverables Studio (Docs / Slides / Sheets / Interactive HTML) */}
        <div
          className={`${
            mobilePane === 'studio' ? 'flex' : 'hidden lg:flex'
          } flex-1 flex-col min-w-0 min-h-0 bg-[var(--bg-canvas)]`}
        >
          {/* Deliverable Tabs & Export Bar */}
          {deliverables.length > 0 && activeDeliverable ? (
            <>
              <div className="shrink-0 px-4 py-2.5 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 overflow-x-auto">
                  {deliverables.map((d) => (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => {
                        setActiveDeliverableId(d.id);
                        setSlideIdx(0);
                        setArtifactViewMode('preview');
                      }}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium whitespace-nowrap cursor-pointer ${
                        d.id === activeDeliverable.id
                          ? 'bg-[var(--accent)] text-white shadow-2xs'
                          : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {renderTypeIcon(d.type)}
                      <span className="truncate max-w-[160px]">{d.title}</span>
                    </button>
                  ))}
                </div>

                {/* Actions: Claude-style Preview | Code toggle + Copy / Export / Save to Folder */}
                <div className="flex items-center gap-1.5 flex-wrap">
                  <div className="inline-flex items-center rounded-lg bg-[var(--bg-elevated)] p-0.5 border border-[var(--border-subtle)] text-xs font-medium">
                    <button
                      type="button"
                      onClick={() => setArtifactViewMode('preview')}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md cursor-pointer ${
                        artifactViewMode === 'preview'
                          ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-2xs'
                          : 'text-[var(--text-secondary)]'
                      }`}
                    >
                      <Eye className="w-3.5 h-3.5" />
                      {isFa ? 'پیش‌نمایش' : 'Preview'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setArtifactViewMode('code')}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md cursor-pointer ${
                        artifactViewMode === 'code'
                          ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-2xs'
                          : 'text-[var(--text-secondary)]'
                      }`}
                    >
                      {activeDeliverable.type === 'doc' ? (
                        <Pencil className="w-3.5 h-3.5" />
                      ) : (
                        <Code2 className="w-3.5 h-3.5" />
                      )}
                      {activeDeliverable.type === 'doc'
                        ? isFa
                          ? 'ویرایش'
                          : 'Edit'
                        : isFa
                          ? 'کد'
                          : 'Code'}
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleCopyDeliverable(activeDeliverable)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-xs font-medium cursor-pointer"
                  >
                    {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                    {copied ? (isFa ? 'کپی شد' : 'Copied') : isFa ? 'کپی' : 'Copy'}
                  </button>

                  {activeDeliverable.type === 'doc' && (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          void exportToDocx(activeDeliverable.title, activeDeliverable.content, isRtl)
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[var(--accent)] text-white text-xs font-medium cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Word (.docx)
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          exportToPdf(activeDeliverable.title, activeDeliverable.content, isRtl)
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-xs font-medium cursor-pointer"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        PDF
                      </button>
                    </>
                  )}

                  {activeDeliverable.type === 'slides' && activeDeliverable.slides && (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          void exportToPptx(activeDeliverable.title, activeDeliverable.slides!, isRtl)
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[var(--accent)] text-white text-xs font-medium cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        PowerPoint (.pptx)
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          exportSlidesAsHtml(activeDeliverable.title, activeDeliverable.slides!, isRtl)
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-xs font-medium cursor-pointer"
                      >
                        HTML / PDF
                      </button>
                    </>
                  )}

                  {activeDeliverable.type === 'sheet' && (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          void exportToXlsx(activeDeliverable.title, activeDeliverable.content, isRtl)
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[var(--accent)] text-white text-xs font-medium cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Excel (.xlsx)
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          downloadBlob(
                            `${activeDeliverable.title}.csv`,
                            `\uFEFF${activeDeliverable.content}`,
                            'text/csv;charset=utf-8'
                          )
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-xs font-medium cursor-pointer"
                      >
                        CSV
                      </button>
                    </>
                  )}

                  {activeDeliverable.type === 'html' && (
                    <button
                      type="button"
                      onClick={() =>
                        downloadBlob(
                          `${activeDeliverable.title}.html`,
                          activeDeliverable.content,
                          'text/html;charset=utf-8'
                        )
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[var(--accent)] text-white text-xs font-medium cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      HTML
                    </button>
                  )}

                  {folderName && (
                    <button
                      type="button"
                      onClick={() => handleSaveToFolder(activeDeliverable)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 text-xs font-medium cursor-pointer"
                    >
                      <Save className="w-3.5 h-3.5" />
                      {isFa ? 'ذخیره در پوشه' : 'Save to Folder'}
                    </button>
                  )}
                </div>
              </div>

              {/* Deliverable Content Renderer (Claude Artifact Style — bounded scroll!) */}
              <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6">
                {artifactViewMode === 'code' ? (
                  <div className="max-w-4xl mx-auto h-full flex flex-col rounded-2xl overflow-hidden border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-2xs">
                    <div className="px-4 py-2 bg-[var(--bg-elevated)] border-b border-[var(--border-subtle)] flex items-center justify-between text-xs text-[var(--text-secondary)]">
                      <span className="font-mono-code">{activeDeliverable.title}</span>
                      <span className="font-mono-code">
                        {activeDeliverable.content.split('\n').length} lines
                      </span>
                    </div>
                    <textarea
                      dir={activeDeliverable.type === 'doc' ? 'auto' : 'ltr'}
                      value={activeDeliverable.content}
                      onChange={(e) => {
                        const val = e.target.value;
                        setDeliverables((prev) =>
                          prev.map((d) =>
                            d.id === activeDeliverable.id ? { ...d, content: val } : d
                          )
                        );
                      }}
                      className="flex-1 w-full min-h-[58vh] max-h-[68vh] p-4 bg-[#1c1b1a] text-stone-100 text-xs sm:text-[13px] leading-relaxed font-mono-code focus:outline-none overflow-auto resize-none"
                    />
                  </div>
                ) : activeDeliverable.type === 'doc' ? (
                  <div className="max-w-3xl mx-auto p-6 sm:p-8 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-2xs">
                    <MarkdownRenderer content={activeDeliverable.content} />
                  </div>
                ) : null}

                {artifactViewMode === 'preview' && activeDeliverable.type === 'slides' && activeDeliverable.slides && (
                  <div className="max-w-3xl mx-auto space-y-4">
                    {(() => {
                      const slides = activeDeliverable.slides!;
                      const current = slides[Math.min(slideIdx, slides.length - 1)] || slides[0];
                      return (
                        <>
                          <div
                            dir="auto"
                            className="aspect-[16/10] p-8 sm:p-12 rounded-3xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-md flex flex-col justify-center relative"
                          >
                            <div className="absolute top-5 end-6 text-xs font-mono-code text-[var(--text-secondary)]">
                              {slideIdx + 1} / {slides.length}
                            </div>
                            <h2 className="font-serif-display text-2xl sm:text-4xl font-semibold text-[var(--accent)] leading-tight">
                              {current.title}
                            </h2>
                            {current.subtitle && (
                              <p className="mt-2 text-sm sm:text-base text-[var(--text-secondary)]">
                                {current.subtitle}
                              </p>
                            )}
                            <ul className="mt-6 space-y-2.5 list-disc ps-6 text-sm sm:text-base text-[var(--text-primary)] leading-relaxed">
                              {current.bullets.map((b, i) => (
                                <li key={i}>{b}</li>
                              ))}
                            </ul>
                            {current.notes && (
                              <div className="mt-auto pt-4 border-t border-dashed border-[var(--border-subtle)] text-xs text-[var(--text-secondary)]">
                                {current.notes}
                              </div>
                            )}
                          </div>

                          <div className="flex items-center justify-center gap-3">
                            <button
                              type="button"
                              disabled={slideIdx === 0}
                              onClick={() => setSlideIdx((i) => Math.max(0, i - 1))}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-medium disabled:opacity-40 cursor-pointer"
                            >
                              <ChevronLeft className="w-4 h-4" />
                              {isFa ? 'قبلی' : 'Prev'}
                            </button>
                            <span className="text-xs font-mono-code text-[var(--text-secondary)]">
                              {slideIdx + 1} / {slides.length}
                            </span>
                            <button
                              type="button"
                              disabled={slideIdx >= slides.length - 1}
                              onClick={() => setSlideIdx((i) => Math.min(slides.length - 1, i + 1))}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-medium disabled:opacity-40 cursor-pointer"
                            >
                              {isFa ? 'بعدی' : 'Next'}
                              <ChevronRight className="w-4 h-4" />
                            </button>
                          </div>
                        </>
                      );
                    })()}
                  </div>
                )}

                {artifactViewMode === 'preview' && activeDeliverable.type === 'sheet' && (
                  <div className="max-w-4xl mx-auto rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] overflow-x-auto shadow-2xs">
                    {(() => {
                      const rows = parseCsvRows(activeDeliverable.content);
                      if (rows.length === 0) return null;
                      const [head, ...body] = rows;
                      return (
                        <table dir="auto" className="w-full text-xs">
                          <thead className="bg-[var(--bg-elevated)] border-b border-[var(--border-subtle)]">
                            <tr>
                              {head.map((col, i) => (
                                <th
                                  key={i}
                                  className="px-4 py-3 text-start font-semibold text-[var(--text-primary)]"
                                >
                                  {col}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[var(--border-subtle)]">
                            {body.map((r, ri) => (
                              <tr key={ri} className="hover:bg-[var(--bg-elevated)]/40">
                                {r.map((cell, ci) => (
                                  <td
                                    key={ci}
                                    className="px-4 py-2.5 text-[var(--text-primary)]"
                                  >
                                    {cell}
                                  </td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      );
                    })()}
                  </div>
                )}

                {artifactViewMode === 'preview' && activeDeliverable.type === 'html' && (
                  <div className="h-[68vh] rounded-2xl overflow-hidden border border-[var(--border-subtle)] bg-white shadow-sm">
                    <iframe
                      title={activeDeliverable.title}
                      srcDoc={activeDeliverable.content}
                      sandbox="allow-scripts"
                      className="w-full h-full border-0"
                    />
                  </div>
                )}
              </div>

              {/* Elevated Follow-up & Refine Bar (comfortably lifted well above macOS Dock / Taskbar) */}
              <div className="shrink-0 px-4 sm:px-6 pt-2 pb-12 sm:pb-16 bg-gradient-to-t from-[var(--bg-canvas)] via-[var(--bg-canvas)] to-transparent">
                <div className="max-w-4xl mx-auto p-2.5 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-md space-y-2">
                  <div className="flex items-center gap-1.5 px-1">
                    <button
                      type="button"
                      onClick={() => setFollowUpMode('followup')}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                        followUpMode === 'followup'
                          ? 'bg-[var(--accent)] text-white'
                          : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {isFa ? 'سؤال / کار بعدی' : 'Follow-up Prompt'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setFollowUpMode('refine')}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                        followUpMode === 'refine'
                          ? 'bg-[var(--accent)] text-white'
                          : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {isFa ? 'ویرایش همین خروجی' : 'Refine Current'}
                    </button>
                  </div>
                  <form
                    onSubmit={handleRefine}
                    className="flex items-center gap-2 p-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] focus-within:ring-2 focus-within:ring-[var(--accent)]/25"
                  >
                    <input
                      type="text"
                      dir="auto"
                      value={refinePrompt}
                      onChange={(e) => setRefinePrompt(e.target.value)}
                      placeholder={
                        followUpMode === 'followup'
                          ? isFa
                            ? 'سؤال بعدی یا کار جدیدی روی همین پوشه و خروجی‌ها بنویس (مثلاً: از این‌ها جدول اکسل بساز، عکس سوم رو دقیق‌تر تحلیل کن)…'
                            : 'Ask a follow-up question or request a new deliverable on this folder…'
                          : isFa
                            ? 'بگو چطور همین خروجی رو تغییر بدم (مثلاً: خلاصه‌ترش کن، به فارسی ترجمه کن، یک اسلاید اضافه کن)…'
                            : 'Ask Cowork to refine this deliverable (e.g., "Make it shorter", "Translate to Persian")…'
                      }
                      className="flex-1 px-3 py-2 bg-transparent text-xs sm:text-sm text-[var(--text-primary)] focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={refining || !refinePrompt.trim()}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold disabled:opacity-40 cursor-pointer shrink-0"
                    >
                      {refining ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                      {followUpMode === 'followup'
                        ? isFa
                          ? 'ارسال'
                          : 'Send'
                        : isFa
                          ? 'اعمال تغییر'
                          : 'Refine'}
                    </button>
                  </form>
                </div>
              </div>
            </>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
              {livePreviewText ? (
                <div className="w-full max-w-2xl rounded-2xl overflow-hidden border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-sm text-start">
                  <div className="px-4 py-2.5 bg-[var(--bg-elevated)] border-b border-[var(--border-subtle)] flex items-center justify-between text-xs">
                    <span className="font-semibold text-[var(--accent)] inline-flex items-center gap-1.5">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      {isFa ? 'در حال ساخت خروجی…' : 'Building artifact…'}
                    </span>
                    <span className="font-mono-code text-[11px] text-[var(--text-secondary)]">
                      {livePreviewText.split('\n').length} lines
                    </span>
                  </div>
                  <pre
                    dir="auto"
                    className="p-4 max-h-72 overflow-auto text-xs font-mono-code text-[var(--text-secondary)] whitespace-pre-wrap break-words bg-[var(--bg-canvas)]"
                  >
                    {livePreviewText.slice(-2500)}
                  </pre>
                </div>
              ) : (
                <div className="max-w-md space-y-3">
                  <div className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-[var(--accent)]/12 text-[var(--accent)]">
                    <Briefcase className="w-7 h-7" />
                  </div>
                  <h2 className="font-serif-display text-2xl sm:text-3xl text-[var(--text-primary)]">
                    {isFa ? 'استودیو خروجی Hearth Cowork' : 'Hearth Cowork Studio'}
                  </h2>
                  <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
                    {isFa
                      ? 'یک هدف بنویس یا یکی از قالب‌های آماده را انتخاب کن — Cowork خودش برنامه‌ریزی می‌کند و اسناد Word، اسلاید ارائه، جدول اکسل یا ابزار تعاملی می‌سازد.'
                      : 'Describe a goal or pick a template — Cowork plans the steps and delivers real Documents, Slide Decks, Spreadsheets, and Interactive Canvases right here.'}
                  </p>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
