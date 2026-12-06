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
  onToggleDarkMode: () => void;
  onClose: () => void;
}

const CATEGORIES: MemoryCategory[] = ['preference', 'fact', 'family', 'work', 'goal', 'other'];

export const SettingsModal: React.FC<SettingsModalProps> = ({
  profile,
  memories,
  userAiSettings,
  darkMode,
  onToggleDarkMode,
  onClose,
}) => {
  const { lang } = useI18n();
  const [tab, setTab] = useState<'memory' | 'models' | 'general'>('memory');
  const [newContent, setNewContent] = useState('');
  const [newCategory, setNewCategory] = useState<MemoryCategory>('preference');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editContent, setEditContent] = useState('');
  const [editCategory, setEditCategory] = useState<MemoryCategory>('fact');
  const [saving, setSaving] = useState(false);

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
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 backdrop-blur-[2px]">
      <div className="w-full max-w-2xl max-h-[88vh] flex flex-col rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[var(--border-subtle)]">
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
        <div className="flex-1 overflow-y-auto p-6">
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
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                    My Personal Free Provider Keys
                  </h3>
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
