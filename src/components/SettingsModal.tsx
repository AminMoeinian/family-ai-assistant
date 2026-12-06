import React, { useState } from 'react';
import {
  X,
  Brain,
  Plus,
  Pencil,
  Trash2,
  Check,
  Sun,
  Moon,
  Sparkles,
  KeyRound,
  Eye,
  EyeOff,
  Save,
  ExternalLink,
  Loader2,
  Download,
  Upload,
  Copy,
  Wand2,
  Crown,
} from 'lucide-react';
import type {
  MemoryCategory,
  PersonalModelOption,
  ProviderId,
  SharedProviderKeys,
  UserAiSettings,
  UserMemory,
  UserProfile,
} from '../types';
import {
  addUserMemory,
  deleteUserMemory,
  saveUserAiSettings,
  updateSelfPreferences,
  updateUserMemory,
} from '../lib/firebase';
import { fetchProviderModels, testProviderKey } from '../lib/api';
import { ALL_PROVIDER_PRESETS, PROVIDER_LABELS } from '../lib/defaultModels';
import { useI18n } from '../i18n';

interface SettingsModalProps {
  profile: UserProfile;
  memories: UserMemory[];
  userAiSettings: UserAiSettings;
  darkMode: boolean;
  initialTab?: 'memory' | 'models' | 'general';
  onToggleDarkMode: () => void;
  onClose: () => void;
}

const CATEGORIES: MemoryCategory[] = ['preference', 'fact', 'family', 'work', 'goal', 'other'];

const MEMORY_EXPORT_PROMPT_EN = `Export everything you know and remember about me so I can import it into my new AI assistant.
Include:
- My communication & formatting preferences
- My background, work, studies, and skills
- My family, lifestyle, and recurring routines
- My ongoing projects, interests, and goals

Rules:
- Output ONLY a clean bulleted list (one concise 1-sentence fact per line starting with "- ").
- No intro, no outro, no markdown headings.`;

const MEMORY_EXPORT_PROMPT_FA = `هر چیزی که درباره من می‌دانی و در حافظه‌ات ذخیره کرده‌ای را خلاصه کن تا به دستیار هوش مصنوعی جدیدم منتقل کنم.
شامل این موارد باشد:
- سبک پاسخ‌دهی و ترجیحات من
- شغل، تحصیلات، مهارت‌ها و علایق من
- اطلاعات خانواده، سبک زندگی و برنامه‌های تکرارشونده
- پروژه‌ها و اهداف فعلی من

قوانین:
- فقط یک لیست بولت‌پوینت تمیز خروجی بده (در هر خط یک جمله کوتاه با "- " شروع شود).
- هیچ مقدمه یا توضیح اضافه‌ای ننویس.`;

function inferMemoryCategory(text: string): MemoryCategory {
  const lower = text.toLowerCase();
  if (/(prefer|like|style|tone|concise|bullet|persian|farsi|english|ترجیح|دوست دارم|لحن|خلاصه|فارسی)/.test(lower)) {
    return 'preference';
  }
  if (/(work|job|engineer|study|student|university|project|code|developer|کار|شغل|دانشگاه|پروژه|برنامه|درس)/.test(lower)) {
    return 'work';
  }
  if (/(family|wife|husband|girlfriend|boyfriend|mom|dad|sister|brother|child|خانواده|مادر|پدر|خواهر|برادر|همسر)/.test(lower)) {
    return 'family';
  }
  if (/(goal|plan|want to|learning|target|هدف|برنامه دارم|یاد بگیرم|قصد دارم)/.test(lower)) {
    return 'goal';
  }
  return 'fact';
}

function parseImportedMemories(
  raw: string,
  existing: UserMemory[]
): Array<{ id: string; content: string; category: MemoryCategory; selected: boolean }> {
  const existingSet = new Set(existing.map((m) => m.content.trim().toLowerCase()));
  const lines = raw
    .split(/\r?\n/)
    .map((l) =>
      l
        .trim()
        .replace(/^[-*•▪▸►]\s*/, '')
        .replace(/^\d+[.)]\s*/, '')
        .replace(/^["']|["']$/g, '')
        .trim()
    )
    .filter((l) => l.length >= 6 && !l.startsWith('#') && !/^```/.test(l));

  const seen = new Set<string>();
  const out: Array<{ id: string; content: string; category: MemoryCategory; selected: boolean }> = [];
  for (let i = 0; i < lines.length && out.length < 40; i++) {
    const clean = lines[i].slice(0, 480);
    const key = clean.toLowerCase();
    if (seen.has(key) || existingSet.has(key)) continue;
    seen.add(key);
    out.push({
      id: `imp-${i}`,
      content: clean,
      category: inferMemoryCategory(clean),
      selected: true,
    });
  }
  return out;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  profile,
  memories,
  userAiSettings,
  darkMode,
  initialTab = 'memory',
  onToggleDarkMode,
  onClose,
}) => {
  const { lang } = useI18n();
  const [tab, setTab] = useState<'memory' | 'models' | 'general'>(initialTab);
  const [newContent, setNewContent] = useState('');
  const [newCategory, setNewCategory] = useState<MemoryCategory>('preference');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editContent, setEditContent] = useState('');
  const [editCategory, setEditCategory] = useState<MemoryCategory>('fact');
  const [saving, setSaving] = useState(false);

  // Import Memory from ChatGPT / Claude / Gemini wizard state
  const [importOpen, setImportOpen] = useState(false);
  const [promptLang, setPromptLang] = useState<'en' | 'fa'>(lang === 'fa' ? 'fa' : 'en');
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [importRaw, setImportRaw] = useState('');
  const [importPreview, setImportPreview] = useState<
    Array<{ id: string; content: string; category: MemoryCategory; selected: boolean }>
  >([]);
  const [importingBulk, setImportingBulk] = useState(false);
  const [importToast, setImportToast] = useState<string | null>(null);

  const handleCopyExportPrompt = async () => {
    const text = promptLang === 'fa' ? MEMORY_EXPORT_PROMPT_FA : MEMORY_EXPORT_PROMPT_EN;
    await navigator.clipboard.writeText(text);
    setCopiedPrompt(true);
    setTimeout(() => setCopiedPrompt(false), 1800);
  };

  const handleParseImport = (rawText: string) => {
    setImportRaw(rawText);
    setImportPreview(parseImportedMemories(rawText, memories));
  };

  const handleBulkImportMemories = async () => {
    const chosen = importPreview.filter((x) => x.selected);
    if (chosen.length === 0) return;
    setImportingBulk(true);
    try {
      for (const item of chosen) {
        await addUserMemory(profile.uid, item.content, item.category);
      }
      setImportToast(
        lang === 'fa'
          ? `${chosen.length} مورد با موفقیت به حافظه شما اضافه شد!`
          : `Successfully imported ${chosen.length} memories!`
      );
      setImportRaw('');
      setImportPreview([]);
      setTimeout(() => setImportToast(null), 4000);
    } finally {
      setImportingBulk(false);
    }
  };

  const handleExportMemories = () => {
    if (memories.length === 0) return;
    const content = memories.map((m) => `- [${m.category}] ${m.content}`).join('\n');
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `hearth-ai-memories-${new Date().toISOString().slice(0, 10)}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Personal BYOK state
  const [personalKeys, setPersonalKeys] = useState<SharedProviderKeys>(userAiSettings.personalKeys);
  const [personalModels, setPersonalModels] = useState<PersonalModelOption[]>(
    userAiSettings.personalModels
  );
  const [preferPersonalKeys, setPreferPersonalKeys] = useState<boolean>(
    userAiSettings.preferPersonalKeys
  );
  const [showKeyMap, setShowKeyMap] = useState<Record<string, boolean>>({});
  const [savingAi, setSavingAi] = useState(false);
  const [aiNotice, setAiNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [testingKey, setTestingKey] = useState<string | null>(null);

  // Add personal model form state
  const [pmName, setPmName] = useState('');
  const [pmProvider, setPmProvider] = useState<ProviderId>('gemini');
  const [pmModelId, setPmModelId] = useState('gemini-4-hydrogen');
  const [pmBaseUrl, setPmBaseUrl] = useState('');
  const [pmApiKey, setPmApiKey] = useState('');
  const [liveModels, setLiveModels] = useState<string[]>([]);
  const [loadingLiveModels, setLoadingLiveModels] = useState(false);

  const handleLoadLiveModels = async () => {
    const key = pmApiKey.trim() || personalKeys[pmProvider] || '';
    if (!key) {
      setAiNotice({ ok: false, text: 'Enter an API key above (or in this form) first to fetch live models.' });
      return;
    }
    setLoadingLiveModels(true);
    try {
      const list = await fetchProviderModels({
        provider: pmProvider,
        apiKey: key,
        baseUrl: pmProvider === 'custom' ? pmBaseUrl : undefined,
      });
      setLiveModels(list);
      if (list.length > 0) {
        setPmModelId(list[0]);
        setAiNotice({ ok: true, text: `Loaded ${list.length} real available models from ${PROVIDER_LABELS[pmProvider].name}!` });
      } else {
        setAiNotice({ ok: false, text: 'No models returned for this provider.' });
      }
    } catch (err) {
      setAiNotice({ ok: false, text: err instanceof Error ? err.message : 'Failed to fetch models.' });
    } finally {
      setLoadingLiveModels(false);
    }
  };

  const handleAddMemory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newContent.trim()) return;
    setSaving(true);
    try {
      await addUserMemory(profile.uid, newContent, newCategory);
      setNewContent('');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveEdit = async (memoryId: string) => {
    if (!editContent.trim()) return;
    await updateUserMemory(profile.uid, memoryId, editContent, editCategory);
    setEditingId(null);
  };

  const handleToggleMemory = async () => {
    await updateSelfPreferences(profile.uid, {
      memoryEnabled: !profile.memoryEnabled,
    });
  };

  const handleSaveAiSettings = async (
    nextKeys = personalKeys,
    nextModels = personalModels,
    nextPrefer = preferPersonalKeys
  ) => {
    setSavingAi(true);
    try {
      await saveUserAiSettings(profile.uid, {
        personalKeys: nextKeys,
        personalModels: nextModels,
        preferPersonalKeys: nextPrefer,
      });
      setAiNotice({ ok: true, text: 'Your personal API keys & models were saved privately!' });
      setTimeout(() => setAiNotice(null), 4000);
    } catch (err) {
      setAiNotice({
        ok: false,
        text: err instanceof Error ? err.message : 'Failed to save personal AI settings.',
      });
    } finally {
      setSavingAi(false);
    }
  };

  const handleAddPersonalModel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pmName.trim() || !pmModelId.trim()) return;
    const item: PersonalModelOption = {
      id: `my-${Date.now().toString(36)}`,
      friendlyName: pmName.trim(),
      description: `Personal ${PROVIDER_LABELS[pmProvider].name} model`,
      badge: 'My Key',
      tier: 'free',
      provider: pmProvider,
      modelId: pmModelId.trim(),
      baseUrl: pmProvider === 'custom' ? pmBaseUrl.trim() : undefined,
      apiKey: pmApiKey.trim() || undefined,
      enabled: true,
      supportsFailover: false,
      sortOrder: 100 + personalModels.length,
      isPersonal: true,
    };
    const updated = [...personalModels, item];
    setPersonalModels(updated);
    setPmName('');
    setPmApiKey('');
    setPmBaseUrl('');
    await handleSaveAiSettings(personalKeys, updated, preferPersonalKeys);
  };

  const handleDeletePersonalModel = async (id: string) => {
    const updated = personalModels.filter((m) => m.id !== id);
    setPersonalModels(updated);
    await handleSaveAiSettings(personalKeys, updated, preferPersonalKeys);
  };

  const QUICK_FLAGSHIP_MODELS: Array<{
    friendlyName: string;
    provider: ProviderId;
    modelId: string;
    noteEn: string;
    noteFa: string;
  }> = [
    {
      friendlyName: 'Gemini 4 Neon',
      provider: 'gemini',
      modelId: 'gemini-4-neon',
      noteEn: 'Uses your paid/trial Google AI Studio key above',
      noteFa: 'از کلید Google AI Studio (پولی یا اعتبار رایگان ۳۰۰ دلاری) بالا استفاده می‌کند',
    },
    {
      friendlyName: 'Gemini 4 Neon (OpenRouter)',
      provider: 'openrouter',
      modelId: 'google/gemini-4-neon',
      noteEn: 'Uses your OpenRouter key above (pay-as-you-go)',
      noteFa: 'از کلید OpenRouter بالا استفاده می‌کند (بدون اشتراک ماهانه)',
    },
    {
      friendlyName: 'Claude Sonnet 4.5',
      provider: 'anthropic',
      modelId: 'claude-sonnet-4-5',
      noteEn: 'Uses your Anthropic Claude key above',
      noteFa: 'از کلید Anthropic (کلاد) بالا استفاده می‌کند',
    },
    {
      friendlyName: 'OpenAI GPT-4o',
      provider: 'openai',
      modelId: 'gpt-4o',
      noteEn: 'Uses your OpenAI key above',
      noteFa: 'از کلید OpenAI بالا استفاده می‌کند',
    },
  ];

  const handleQuickAddFlagship = async (preset: (typeof QUICK_FLAGSHIP_MODELS)[number]) => {
    const exists = personalModels.some(
      (m) => m.provider === preset.provider && m.modelId === preset.modelId
    );
    if (exists) {
      setAiNotice({
        ok: true,
        text:
          lang === 'fa'
            ? `مدل «${preset.friendlyName}» قبلاً در مدل‌های شخصی شما وجود دارد.`
            : `"${preset.friendlyName}" is already in your Personal Models.`,
      });
      return;
    }
    const item: PersonalModelOption = {
      id: `my-${Date.now().toString(36)}`,
      friendlyName: preset.friendlyName,
      description: lang === 'fa' ? preset.noteFa : preset.noteEn,
      badge: 'My Key',
      tier: 'paid',
      provider: preset.provider,
      modelId: preset.modelId,
      enabled: true,
      supportsFailover: false,
      sortOrder: 100 + personalModels.length,
      isPersonal: true,
    };
    const updated = [...personalModels, item];
    setPersonalModels(updated);
    await handleSaveAiSettings(personalKeys, updated, preferPersonalKeys);
    const hasKey = Boolean((personalKeys[preset.provider] || '').trim());
    if (!hasKey) {
      setAiNotice({
        ok: true,
        text:
          lang === 'fa'
            ? `مدل «${preset.friendlyName}» اضافه شد! حالا کلید ${PROVIDER_LABELS[preset.provider].name} را بالا وارد و Save کنید تا فعال شود.`
            : `Added "${preset.friendlyName}"! Paste your ${PROVIDER_LABELS[preset.provider].name} key above and click Save Keys to start using it.`,
      });
    }
  };

  const handleTestPersonalKey = async (provider: ProviderId, defaultModel: string) => {
    setTestingKey(provider);
    try {
      const res = await testProviderKey({
        provider,
        apiKey: personalKeys[provider] || '',
        modelId: defaultModel,
      });
      setAiNotice({ ok: res.ok, text: `${PROVIDER_LABELS[provider].name}: ${res.message}` });
    } finally {
      setTestingKey(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/50 backdrop-blur-[2px]">
      <div className="w-full sm:max-w-2xl max-h-[92dvh] sm:max-h-[88vh] flex flex-col rounded-t-3xl sm:rounded-2xl bg-[var(--bg-surface)] border-t sm:border border-[var(--border-subtle)] shadow-2xl overflow-hidden animate-sheet-up sm:animate-none">
        {/* Mobile Sheet Handle */}
        <div className="w-10 h-1 rounded-full bg-[var(--border-subtle)] mx-auto mt-2.5 sm:hidden shrink-0" />
        {/* Header */}
        <div className="flex items-center justify-between px-4 sm:px-6 py-3.5 sm:py-4 border-b border-[var(--border-subtle)]">
          <div className="flex items-center gap-2.5">
            <Sparkles className="w-5 h-5 text-[var(--accent)]" />
            <h2 className="text-base font-semibold text-[var(--text-primary)]">
              Settings &amp; Memory
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex gap-1 px-6 pt-3 border-b border-[var(--border-subtle)] overflow-x-auto">
          <button
            type="button"
            onClick={() => setTab('memory')}
            className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
              tab === 'memory'
                ? 'border-[var(--accent)] text-[var(--text-primary)]'
                : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Brain className="w-4 h-4" />
            Personal Memory ({memories.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('models')}
            className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
              tab === 'models'
                ? 'border-[var(--accent)] text-[var(--text-primary)]'
                : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <KeyRound className="w-4 h-4" />
            My Models &amp; Keys ({personalModels.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('general')}
            className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
              tab === 'general'
                ? 'border-[var(--accent)] text-[var(--text-primary)]'
                : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            Appearance &amp; Account
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto scroll-touch p-4 sm:p-6 pb-safe">
          {tab === 'memory' ? (
            <div className="space-y-5">
              {/* Toggle */}
              <div className="flex items-center justify-between gap-4 p-4 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
                <div>
                  <div className="text-sm font-medium text-[var(--text-primary)]">
                    Automatic Personal Memory
                  </div>
                  <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                    Remembers helpful preferences and facts across your chats. Only you can see or edit these.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={profile.memoryEnabled}
                  onClick={handleToggleMemory}
                  className={`relative inline-flex h-6 w-11 shrink-0 rounded-full transition-colors cursor-pointer ${
                    profile.memoryEnabled ? 'bg-[var(--accent)]' : 'bg-stone-400/50'
                  }`}
                >
                  <span
                    className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform mt-0.5 ${
                      profile.memoryEnabled ? 'translate-x-5.5' : 'translate-x-0.5'
                    }`}
                  />
                </button>
              </div>

              {/* Import from ChatGPT / Claude / Gemini Action Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setImportOpen((o) => !o)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[var(--accent)]/40 bg-[var(--accent)]/10 hover:bg-[var(--accent)]/15 text-[var(--accent)] text-xs font-semibold cursor-pointer"
                >
                  <Wand2 className="w-3.5 h-3.5" />
                  {lang === 'fa'
                    ? 'انتقال حافظه از ChatGPT / Claude / Gemini'
                    : 'Import Memory from ChatGPT / Claude / Gemini'}
                </button>
                {memories.length > 0 && (
                  <button
                    type="button"
                    onClick={handleExportMemories}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-elevated)] text-xs font-medium text-[var(--text-secondary)] cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    {lang === 'fa' ? 'دانلود حافظه (.txt)' : 'Export (.txt)'}
                  </button>
                )}
              </div>

              {importToast && (
                <div className="px-3.5 py-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-xs font-medium text-emerald-800 dark:text-emerald-300">
                  {importToast}
                </div>
              )}

              {/* Guided Memory Migration Wizard */}
              {importOpen && (
                <div className="p-4 rounded-2xl bg-[var(--bg-canvas)] border border-[var(--accent)]/35 space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="text-xs font-semibold text-[var(--text-primary)]">
                        {lang === 'fa'
                          ? 'راهنمای انتقال حافظه از هوش مصنوعی‌های دیگر (۲ قدم ساده)'
                          : 'Migrate Your Memory from Another AI (2 Easy Steps)'}
                      </h3>
                      <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                        {lang === 'fa'
                          ? 'پرامپت زیر را کپی کنید، در ChatGPT، Claude یا Gemini بفرستید و جوابش را در کادر پایین پیست کنید.'
                          : 'Copy the prompt below, paste it into ChatGPT, Claude, or Gemini, then paste their reply here.'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setImportOpen(false)}
                      className="p-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  {/* Step 1: Ready-to-copy extraction prompt */}
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-[var(--accent)]">
                        {lang === 'fa' ? 'قدم ۱: کپی پرامپت استخراج حافظه' : 'Step 1: Copy Extraction Prompt'}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <div className="inline-flex rounded-lg bg-[var(--bg-elevated)] p-0.5 border border-[var(--border-subtle)] text-[10px] font-semibold">
                          <button
                            type="button"
                            onClick={() => setPromptLang('en')}
                            className={`px-2 py-0.5 rounded-md cursor-pointer ${
                              promptLang === 'en'
                                ? 'bg-[var(--bg-surface)] text-[var(--text-primary)]'
                                : 'text-[var(--text-secondary)]'
                            }`}
                          >
                            EN
                          </button>
                          <button
                            type="button"
                            onClick={() => setPromptLang('fa')}
                            className={`px-2 py-0.5 rounded-md cursor-pointer ${
                              promptLang === 'fa'
                                ? 'bg-[var(--bg-surface)] text-[var(--text-primary)]'
                                : 'text-[var(--text-secondary)]'
                            }`}
                          >
                            فارسی
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={handleCopyExportPrompt}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--accent)] text-white text-[11px] font-medium cursor-pointer"
                        >
                          {copiedPrompt ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                          {copiedPrompt
                            ? lang === 'fa'
                              ? 'کپی شد!'
                              : 'Copied!'
                            : lang === 'fa'
                              ? 'کپی پرامپت'
                              : 'Copy Prompt'}
                        </button>
                      </div>
                    </div>

                    <pre
                      dir={promptLang === 'fa' ? 'rtl' : 'ltr'}
                      className="p-3 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[11px] text-[var(--text-secondary)] whitespace-pre-wrap leading-relaxed max-h-36 overflow-y-auto"
                    >
                      {promptLang === 'fa' ? MEMORY_EXPORT_PROMPT_FA : MEMORY_EXPORT_PROMPT_EN}
                    </pre>

                    <div className="flex flex-wrap gap-1.5 text-[10px] text-[var(--text-secondary)]">
                      <span className="px-2 py-0.5 rounded-md bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
                        ChatGPT: Settings → Personalization → Memory (or paste in a chat)
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
                        Claude / Gemini: Paste directly in a new chat
                      </span>
                    </div>
                  </div>

                  {/* Step 2: Paste output or upload .txt/.md */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold text-[var(--accent)]">
                        {lang === 'fa'
                          ? 'قدم ۲: خروجی را اینجا پیست کنید (یا فایل .txt آپلود کنید)'
                          : 'Step 2: Paste the reply here (or upload .txt/.md)'}
                      </span>
                      <label className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[11px] font-medium text-[var(--text-primary)] cursor-pointer">
                        <Upload className="w-3 h-3" />
                        {lang === 'fa' ? 'آپلود فایل' : 'Upload .txt'}
                        <input
                          type="file"
                          accept=".txt,.md"
                          className="hidden"
                          onChange={async (e) => {
                            const f = e.target.files?.[0];
                            if (f) handleParseImport(await f.text());
                            e.target.value = '';
                          }}
                        />
                      </label>
                    </div>

                    <textarea
                      dir="auto"
                      rows={4}
                      value={importRaw}
                      onChange={(e) => handleParseImport(e.target.value)}
                      placeholder={
                        lang === 'fa'
                          ? '- من به پاسخ‌های خلاصه و فارسی علاقه دارم\n- مهندس نرم‌افزار هستم و با React کار می‌کنم…'
                          : '- I prefer concise bullet-point answers\n- I work in product design and love coffee…'
                      }
                      className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]/25"
                    />

                    {/* Auto-parsed preview checklist */}
                    {importPreview.length > 0 && (
                      <div className="space-y-2">
                        <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)]">
                          <span>
                            {lang === 'fa'
                              ? `${importPreview.filter((x) => x.selected).length} مورد جدید شناسایی شد (موارد تکراری خودکار حذف شدند):`
                              : `${importPreview.filter((x) => x.selected).length} new memories detected (duplicates auto-skipped):`}
                          </span>
                          <button
                            type="button"
                            disabled={importingBulk}
                            onClick={handleBulkImportMemories}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
                          >
                            {importingBulk ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Check className="w-3.5 h-3.5" />
                            )}
                            {lang === 'fa' ? 'افزودن همه به حافظه' : 'Import Selected'}
                          </button>
                        </div>

                        <div className="max-h-44 overflow-y-auto space-y-1 pe-1">
                          {importPreview.map((item) => (
                            <label
                              key={item.id}
                              className="flex items-start gap-2 p-2 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs cursor-pointer"
                            >
                              <input
                                type="checkbox"
                                checked={item.selected}
                                onChange={() =>
                                  setImportPreview((prev) =>
                                    prev.map((x) =>
                                      x.id === item.id ? { ...x, selected: !x.selected } : x
                                    )
                                  )
                                }
                                className="mt-0.5 accent-[var(--accent)]"
                              />
                              <span className="flex-1 text-[var(--text-primary)] leading-snug">
                                <span className="inline-block text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-[var(--bg-elevated)] text-[var(--text-secondary)] me-1.5">
                                  {item.category}
                                </span>
                                {item.content}
                              </span>
                            </label>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Add Memory Form */}
              <form onSubmit={handleAddMemory} className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  maxLength={500}
                  value={newContent}
                  onChange={(e) => setNewContent(e.target.value)}
                  placeholder="Add a memory manually (e.g., 'I prefer concise bullet-point answers')"
                  className="flex-1 px-3.5 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]/30"
                />
                <select
                  value={newCategory}
                  onChange={(e) => setNewCategory(e.target.value as MemoryCategory)}
                  className="px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs font-medium text-[var(--text-primary)]"
                >
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c.charAt(0).toUpperCase() + c.slice(1)}
                    </option>
                  ))}
                </select>
                <button
                  type="submit"
                  disabled={saving || !newContent.trim()}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-medium disabled:opacity-50 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  Add
                </button>
              </form>

              {/* Saved Memories List */}
              {memories.length === 0 ? (
                <div className="text-center py-10 px-4 rounded-xl border border-dashed border-[var(--border-subtle)] text-sm text-[var(--text-secondary)]">
                  No saved memories yet. As you chat, helpful preferences will appear here automatically—or add one above.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {memories.map((mem) => {
                    const isEditing = editingId === mem.id;
                    return (
                      <div
                        key={mem.id}
                        className="p-3.5 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] flex items-start justify-between gap-3"
                      >
                        {isEditing ? (
                          <div className="flex-1 space-y-2">
                            <input
                              type="text"
                              value={editContent}
                              onChange={(e) => setEditContent(e.target.value)}
                              className="w-full px-3 py-1.5 rounded-lg border border-[var(--accent)] bg-[var(--bg-surface)] text-sm text-[var(--text-primary)] focus:outline-none"
                            />
                            <div className="flex items-center gap-2">
                              <select
                                value={editCategory}
                                onChange={(e) =>
                                  setEditCategory(e.target.value as MemoryCategory)
                                }
                                className="px-2.5 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs"
                              >
                                {CATEGORIES.map((c) => (
                                  <option key={c} value={c}>
                                    {c}
                                  </option>
                                ))}
                              </select>
                              <button
                                type="button"
                                onClick={() => handleSaveEdit(mem.id)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--accent)] text-white text-xs font-medium cursor-pointer"
                              >
                                <Check className="w-3.5 h-3.5" />
                                Save
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingId(null)}
                                className="px-2.5 py-1 rounded-lg text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        ) : (
                          <>
                            <div className="min-w-0 flex-1">
                              <span className="inline-block text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full bg-[var(--bg-elevated)] text-[var(--text-secondary)] mb-1.5">
                                {mem.category}
                              </span>
                              <p className="text-sm text-[var(--text-primary)] leading-relaxed">
                                {mem.content}
                              </p>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingId(mem.id);
                                  setEditContent(mem.content);
                                  setEditCategory(mem.category);
                                }}
                                className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] cursor-pointer"
                                title="Edit memory"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => deleteUserMemory(profile.uid, mem.id)}
                                className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-red-500 hover:bg-[var(--bg-elevated)] cursor-pointer"
                                title="Delete memory"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : tab === 'models' ? (
            <div className="space-y-5">
              {aiNotice && (
                <div
                  className={`px-3.5 py-2.5 rounded-xl text-xs font-medium border ${
                    aiNotice.ok
                      ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-300'
                      : 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-900 text-red-800 dark:text-red-300'
                  }`}
                >
                  {aiNotice.text}
                </div>
              )}

              {/* Token optimization toggle */}
              <div className="flex items-center justify-between gap-4 p-4 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
                <div>
                  <div className="text-sm font-medium text-[var(--text-primary)]">
                    Use My Own Keys First (Save Family Quota)
                  </div>
                  <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                    When enabled, chats use your personal API keys first (unlimited, doesn&apos;t count
                    toward daily family limits). Stored privately — even admins cannot see your keys.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={preferPersonalKeys}
                  onClick={() => {
                    const next = !preferPersonalKeys;
                    setPreferPersonalKeys(next);
                    handleSaveAiSettings(personalKeys, personalModels, next);
                  }}
                  className={`relative inline-flex h-6 w-11 shrink-0 rounded-full transition-colors cursor-pointer ${
                    preferPersonalKeys ? 'bg-[var(--accent)]' : 'bg-stone-400/50'
                  }`}
                >
                  <span
                    className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform mt-0.5 ${
                      preferPersonalKeys ? 'translate-x-5.5' : 'translate-x-0.5'
                    }`}
                  />
                </button>
              </div>

              {/* Personal Provider Keys */}
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                      My Personal Provider Keys
                    </h3>
                    <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                      {lang === 'fa'
                        ? 'می‌توانید چند کلید را با ویرگول (key1,key2) وارد کنید تا خودکار بین آن‌ها چرخش انجام شود.'
                        : 'Tip: Separate multiple keys with commas (key1,key2) for automatic rotation & higher quota.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={savingAi}
                    onClick={() => handleSaveAiSettings()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-medium disabled:opacity-50 cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" />
                    {savingAi ? 'Saving…' : 'Save Keys'}
                  </button>
                </div>

                <div className="space-y-2.5">
                  {ALL_PROVIDER_PRESETS.map((preset) => {
                    const val = personalKeys[preset.id] || '';
                    const visible = Boolean(showKeyMap[preset.id]);
                    const testing = testingKey === preset.id;
                    return (
                      <div
                        key={preset.id}
                        className="p-3 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] space-y-2"
                      >
                        <div className="flex items-center justify-between text-xs gap-2">
                          <div>
                            <span className="font-medium text-[var(--text-primary)]">{preset.name}</span>
                            <span className="ms-2 text-[10px] text-emerald-700 dark:text-emerald-400">
                              {preset.quotaNote}
                            </span>
                          </div>
                          <a
                            href={preset.keyUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] text-[var(--accent)] hover:underline shrink-0"
                          >
                            Get Key
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        </div>
                        <p className="text-[11px] text-[var(--text-secondary)]">
                          {lang === 'fa' ? preset.guideFa : preset.guideEn}
                        </p>
                        <div className="flex items-center gap-2">
                          <div className="relative flex-1">
                            <input
                              type={visible ? 'text' : 'password'}
                              value={val}
                              onChange={(e) =>
                                setPersonalKeys((prev) => ({ ...prev, [preset.id]: e.target.value }))
                              }
                              placeholder={preset.placeholder}
                              className="w-full pr-8 pl-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-mono-code text-[var(--text-primary)]"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                setShowKeyMap((prev) => ({ ...prev, [preset.id]: !prev[preset.id] }))
                              }
                              className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--text-secondary)] cursor-pointer"
                            >
                              {visible ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                            </button>
                          </div>
                          <button
                            type="button"
                            disabled={testing || !val.trim()}
                            onClick={() => handleTestPersonalKey(preset.id, preset.defaultModel)}
                            className="px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-xs font-medium text-[var(--text-primary)] disabled:opacity-50 cursor-pointer"
                          >
                            {testing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Test'}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Quick 1-Click Flagship Models (Gemini 4 Neon, Claude, GPT-4o) */}
              <div className="p-4 rounded-xl bg-[var(--bg-elevated)]/70 border border-[var(--border-subtle)] space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
                    <Crown className="w-3.5 h-3.5 text-amber-500" />
                    {lang === 'fa'
                      ? 'افزودن سریع مدل‌های پرچم‌دار با کلید شخصی (۱ کلیک)'
                      : 'Quick-Add Flagship Models (1-Click BYOK)'}
                  </div>
                </div>
                <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
                  {lang === 'fa'
                    ? 'کلیدهای شخصی شما (مثل Gemini 4 Neon، کلاد یا GPT-4o) فقط برای خودتان ذخیره می‌ماند و حتی ادمین هم به آن دسترسی ندارد.'
                    : 'Add flagship models directly to your personal list — your keys stay saved privately to your account only (hidden even from admins).'}
                </p>
                <div className="flex flex-wrap gap-2">
                  {QUICK_FLAGSHIP_MODELS.map((preset) => {
                    const already = personalModels.some(
                      (m) => m.provider === preset.provider && m.modelId === preset.modelId
                    );
                    return (
                      <button
                        key={`${preset.provider}:${preset.modelId}`}
                        type="button"
                        disabled={savingAi}
                        onClick={() => handleQuickAddFlagship(preset)}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-medium transition-colors cursor-pointer ${
                          already
                            ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                            : 'bg-[var(--bg-surface)] hover:bg-[var(--bg-canvas)] border-[var(--border-subtle)] text-[var(--text-primary)]'
                        }`}
                      >
                        {already ? <Check className="w-3 h-3" /> : <Plus className="w-3 h-3 text-[var(--accent)]" />}
                        {preset.friendlyName}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Add Custom Personal Model */}
              <form
                onSubmit={handleAddPersonalModel}
                className="p-4 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] space-y-3"
              >
                <div className="text-xs font-semibold text-[var(--text-primary)]">
                  Add a Custom Personal Model
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                  <input
                    type="text"
                    required
                    value={pmName}
                    onChange={(e) => setPmName(e.target.value)}
                    placeholder="Display Name (e.g. My Gemini Pro)"
                    className="px-3 py-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)]"
                  />
                  <select
                    value={pmProvider}
                    onChange={(e) => {
                      const prov = e.target.value as ProviderId;
                      setPmProvider(prov);
                      const preset = ALL_PROVIDER_PRESETS.find((p) => p.id === prov);
                      if (preset) setPmModelId(preset.defaultModel);
                    }}
                    className="px-3 py-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)]"
                  >
                    {ALL_PROVIDER_PRESETS.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                    <option value="custom">Custom OpenAI-Compatible URL</option>
                  </select>
                  <div className="flex gap-1.5">
                    {liveModels.length > 0 ? (
                      <select
                        value={pmModelId}
                        onChange={(e) => setPmModelId(e.target.value)}
                        className="flex-1 min-w-0 px-2.5 py-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] font-mono-code text-[var(--text-primary)]"
                      >
                        {liveModels.map((id) => (
                          <option key={id} value={id}>
                            {id}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        type="text"
                        required
                        value={pmModelId}
                        onChange={(e) => setPmModelId(e.target.value)}
                        placeholder="Model ID (e.g. gemini-3.5-flash-lite)"
                        className="flex-1 min-w-0 px-3 py-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] font-mono-code text-[var(--text-primary)]"
                      />
                    )}
                    <button
                      type="button"
                      disabled={loadingLiveModels}
                      onClick={handleLoadLiveModels}
                      className="px-2.5 py-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-surface)] text-[11px] font-medium text-[var(--text-primary)] whitespace-nowrap cursor-pointer"
                      title="Fetch real live models from this provider's API"
                    >
                      {loadingLiveModels ? '…' : 'Fetch Models'}
                    </button>
                  </div>
                  <input
                    type="password"
                    value={pmApiKey}
                    onChange={(e) => setPmApiKey(e.target.value)}
                    placeholder="Optional API key (or uses provider key above)"
                    className="px-3 py-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] font-mono-code text-[var(--text-primary)]"
                  />
                  {pmProvider === 'custom' && (
                    <input
                      type="url"
                      required
                      value={pmBaseUrl}
                      onChange={(e) => setPmBaseUrl(e.target.value)}
                      placeholder="Base URL (e.g. https://my-gateway.example.com/v1)"
                      className="sm:col-span-2 px-3 py-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] font-mono-code text-[var(--text-primary)]"
                    />
                  )}
                </div>
                <button
                  type="submit"
                  disabled={savingAi || !pmName.trim() || !pmModelId.trim()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-medium disabled:opacity-50 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Personal Model
                </button>
              </form>

              {/* List of Personal Models */}
              {personalModels.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-[var(--text-secondary)]">
                    Your Added Models
                  </div>
                  {personalModels.map((pm) => (
                    <div
                      key={pm.id}
                      className="flex items-center justify-between gap-3 p-3 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-[var(--text-primary)]">{pm.friendlyName}</div>
                        <div className="text-[11px] text-[var(--text-secondary)] font-mono-code truncate">
                          {PROVIDER_LABELS[pm.provider]?.name || pm.provider} · {pm.modelId}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDeletePersonalModel(pm.id)}
                        className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-red-500 cursor-pointer"
                        title="Remove personal model"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-5">
              {/* Theme Switch */}
              <div className="flex items-center justify-between p-4 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
                <div>
                  <div className="text-sm font-medium text-[var(--text-primary)]">Theme</div>
                  <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                    Switch between warm daylight and calm evening mode.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onToggleDarkMode}
                  className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-primary)] cursor-pointer"
                >
                  {darkMode ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
                  {darkMode ? 'Light Mode' : 'Dark Mode'}
                </button>
              </div>

              {/* Account Details */}
              <div className="p-4 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] space-y-2 text-xs">
                <div className="flex justify-between">
                  <span className="text-[var(--text-secondary)]">Name</span>
                  <span className="font-medium text-[var(--text-primary)]">{profile.displayName}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[var(--text-secondary)]">Email</span>
                  <span className="font-medium text-[var(--text-primary)]">{profile.email}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[var(--text-secondary)]">Daily Shared Limit</span>
                  <span className="font-medium text-[var(--text-primary)]">
                    {profile.role === 'admin' ? 'Unlimited (Admin)' : `${profile.dailyLimit} / day (unlimited with My Keys)`}
                  </span>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
