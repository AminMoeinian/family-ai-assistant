import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Shield,
  Users,
  Cpu,
  CheckCircle2,
  Ban,
  Trash2,
  Plus,
  Save,
  RotateCcw,
  AlertCircle,
  KeyRound,
  ExternalLink,
  Loader2,
  RefreshCw,
  Search,
  Gauge,
  HardDrive,
} from 'lucide-react';
import type {
  ModelOption,
  ProviderId,
  SharedProvidersConfig,
  UsageLogEntry,
  UserProfile,
  UserStatus,
} from '../types';
import {
  adminDeleteUserDocOnly,
  adminUpdateUser,
  fetchFamilyUsageLogs,
  saveModelsConfig,
} from '../lib/firebase';
import { callAdminDeleteUser, fetchProxyLiveModels, fetchProxyStatus } from '../lib/api';
import { formatTokensCompact } from './UsageReportView';
import {
  ALL_PROVIDER_PRESETS,
  DEFAULT_MODELS,
  PROVIDER_LABELS,
} from '../lib/defaultModels';
import { useI18n } from '../i18n';

interface AdminPanelProps {
  currentAdmin: UserProfile;
  users: UserProfile[];
  models: ModelOption[];
  sharedProviders: SharedProvidersConfig;
  onBackToChat: () => void;
}

const PROVIDER_LIST = Object.keys(PROVIDER_LABELS) as ProviderId[];

export const AdminPanel: React.FC<AdminPanelProps> = ({
  currentAdmin,
  users,
  models,
  sharedProviders: _sharedProviders,
  onBackToChat,
}) => {
  const { lang } = useI18n();
  const [activeTab, setActiveTab] = useState<'users' | 'models' | 'keys' | 'budgets'>('users');
  const [statusFilter, setStatusFilter] = useState<'all' | UserStatus>('all');
  const [busyUid, setBusyUid] = useState<string | null>(null);
  const [draftLimits, setDraftLimits] = useState<Record<string, string>>({});
  const [draftModels, setDraftModels] = useState<ModelOption[]>(models);
  const [savingModels, setSavingModels] = useState(false);
  const [liveCatalog, setLiveCatalog] = useState<Partial<Record<ProviderId, string[]>>>({});
  const [syncingLive, setSyncingLive] = useState(false);
  const [liveSearch, setLiveSearch] = useState('');
  const [liveOpen, setLiveOpen] = useState(false);
  const [familyLogs, setFamilyLogs] = useState<UsageLogEntry[]>([]);
  const [loadingBudgets, setLoadingBudgets] = useState(false);
  const [proxyStatus, setProxyStatus] = useState<{
    loading: boolean;
    configured: boolean;
    url: string;
    ok: boolean;
    providers: Partial<Record<ProviderId, boolean>>;
    poolCounts?: Partial<Record<ProviderId, number>>;
    webSearchProvider?: string;
    error?: string;
  }>({ loading: false, configured: false, url: '', ok: false, providers: {}, poolCounts: {} });
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const refreshProxyStatus = async () => {
    setProxyStatus((prev) => ({ ...prev, loading: true }));
    const res = await fetchProxyStatus();
    setProxyStatus({ loading: false, ...res });
  };

  const refreshBudgets = async () => {
    setLoadingBudgets(true);
    try {
      const [statusRes, logsRes] = await Promise.all([
        fetchProxyStatus(),
        fetchFamilyUsageLogs(users),
      ]);
      setProxyStatus({ loading: false, ...statusRes });
      setFamilyLogs(logsRes);
    } finally {
      setLoadingBudgets(false);
    }
  };

  useEffect(() => {
    refreshProxyStatus();
  }, []);

  useEffect(() => {
    if (activeTab === 'keys') {
      refreshProxyStatus();
    } else if (activeTab === 'budgets') {
      refreshBudgets();
    }
  }, [activeTab]);

  const counts = useMemo(
    () => ({
      all: users.length,
      pending: users.filter((u) => u.status === 'pending').length,
      approved: users.filter((u) => u.status === 'approved').length,
      suspended: users.filter((u) => u.status === 'suspended').length,
    }),
    [users]
  );

  const filteredUsers = useMemo(() => {
    if (statusFilter === 'all') return users;
    return users.filter((u) => u.status === statusFilter);
  }, [users, statusFilter]);

  const showNotice = (type: 'ok' | 'err', text: string) => {
    setFeedback({ type, text });
    setTimeout(() => setFeedback(null), 4000);
  };

  const handleSetStatus = async (user: UserProfile, status: UserStatus) => {
    setBusyUid(user.uid);
    try {
      await adminUpdateUser(user.uid, { status });
      showNotice('ok', `${user.displayName} is now ${status}.`);
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Failed to update status.');
    } finally {
      setBusyUid(null);
    }
  };

  const handleUpdateLimit = async (user: UserProfile) => {
    const raw = draftLimits[user.uid];
    const parsed = Math.max(0, Math.min(10000, Number.parseInt(raw ?? String(user.dailyLimit), 10) || 0));
    setBusyUid(user.uid);
    try {
      await adminUpdateUser(user.uid, { dailyLimit: parsed });
      showNotice('ok', `Updated daily limit for ${user.displayName} to ${parsed} messages/day.`);
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Failed to update limit.');
    } finally {
      setBusyUid(null);
    }
  };

  const [bulkBusy, setBulkBusy] = useState(false);
  const handleBulkLimit = async (limit: number) => {
    const targets = users.filter((u) => u.role !== 'admin' && u.dailyLimit !== limit);
    if (targets.length === 0) {
      showNotice('ok', `Everyone is already at ${limit} messages/day.`);
      return;
    }
    setBulkBusy(true);
    try {
      for (const u of targets) {
        await adminUpdateUser(u.uid, { dailyLimit: limit });
      }
      showNotice('ok', `Daily limit set to ${limit} messages/day for ${targets.length} family member(s).`);
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Failed to update limits.');
    } finally {
      setBulkBusy(false);
    }
  };

  const handleDeleteUser = async (user: UserProfile) => {
    if (user.uid === currentAdmin.uid) return;
    if (!confirm(`Permanently delete ${user.displayName} (${user.email}) and all their chats?`)) {
      return;
    }
    setBusyUid(user.uid);
    try {
      try {
        await callAdminDeleteUser(user.uid);
      } catch {
        // Fallback if Cloud Function is not deployed yet
        await adminDeleteUserDocOnly(user.uid);
      }
      showNotice('ok', `Deleted ${user.displayName}.`);
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Failed to delete user.');
    } finally {
      setBusyUid(null);
    }
  };

  const handleModelChange = (index: number, patch: Partial<ModelOption>) => {
    setDraftModels((prev) =>
      prev.map((item, i) => (i === index ? { ...item, ...patch } : item))
    );
  };

  const handleAddModel = () => {
    const id = `custom-${Date.now().toString(36)}`;
    setDraftModels((prev) => [
      ...prev,
      {
        id,
        friendlyName: 'New Assistant',
        description: 'Custom model endpoint',
        badge: 'Free',
        tier: 'free',
        provider: 'openrouter',
        modelId: 'meta-llama/llama-3.3-70b-instruct:free',
        enabled: true,
        supportsFailover: true,
        sortOrder: prev.length + 1,
      },
    ]);
  };

  const handleSyncLiveModels = async () => {
    setSyncingLive(true);
    setLiveOpen(true);
    try {
      const res = await fetchProxyLiveModels();
      if (!res.ok) {
        showNotice('err', res.error || 'Could not fetch live models from proxy.');
        return;
      }
      setLiveCatalog(res.models);
      const total = Object.values(res.models).reduce((sum, arr) => sum + (arr?.length || 0), 0);
      showNotice('ok', `Synced ${total} real live models across your active providers!`);
    } finally {
      setSyncingLive(false);
    }
  };

  const handleQuickAddLiveModel = (provider: ProviderId, modelId: string) => {
    if (draftModels.some((m) => m.provider === provider && m.modelId === modelId)) {
      showNotice('ok', `${modelId} is already in your model list.`);
      return;
    }
    const cleanName = modelId
      .split('/')
      .pop()!
      .replace(/:free$/, '')
      .replace(/[-_]/g, ' ')
      .replace(/\b\w/g, (c) => c.toUpperCase());
    const lower = modelId.toLowerCase();
    const category =
      lower.includes('r1') ||
      lower.includes('reason') ||
      lower.includes('qwen') ||
      lower.includes('kimi') ||
      lower.includes('hydrogen') ||
      lower.includes('coder')
        ? 'reasoning'
        : lower.includes('mistral') || lower.includes('command')
          ? 'writing'
          : 'fast';
    setDraftModels((prev) => [
      ...prev,
      {
        id: `live-${provider}-${Date.now().toString(36)}`,
        friendlyName: cleanName,
        description: `Live ${PROVIDER_LABELS[provider].name} model (${modelId})`,
        badge: PROVIDER_LABELS[provider].freeTier ? 'Free · Live' : 'Premium',
        tier: PROVIDER_LABELS[provider].freeTier ? 'free' : 'paid',
        category,
        provider,
        modelId,
        enabled: true,
        supportsFailover: true,
        sortOrder: prev.length + 1,
      },
    ]);
    showNotice('ok', `Added "${cleanName}" — click Save Changes to publish to family!`);
  };

  const handleRemoveModel = (index: number) => {
    setDraftModels((prev) => prev.filter((_, i) => i !== index));
  };

  const handleSaveModels = async () => {
    setSavingModels(true);
    try {
      const normalized = draftModels.map((m, idx) => ({
        ...m,
        sortOrder: idx + 1,
      }));
      await saveModelsConfig(normalized);
      showNotice('ok', 'Model catalog saved! Changes are live for all family members.');
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Failed to save model config.');
    } finally {
      setSavingModels(false);
    }
  };

  const todayStr = new Date().toISOString().slice(0, 10);

  return (
    <div className="min-h-[100dvh] bg-[var(--bg-canvas)] text-[var(--text-primary)] pb-safe">
      {/* Top Bar */}
      <header className="sticky top-0 z-20 pt-safe bg-[var(--bg-surface)] border-b border-[var(--border-subtle)]">
        <div className="max-w-6xl mx-auto px-3.5 sm:px-6 py-2.5 sm:py-0 sm:h-16 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={onBackToChat}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-[var(--border-subtle)] hover:bg-[var(--bg-elevated)] active:scale-95 text-xs font-medium cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
              <span className="hidden xs:inline sm:inline">Back</span>
            </button>
            <div className="flex items-center gap-2 min-w-0">
              <Shield className="w-4.5 h-4.5 sm:w-5 sm:h-5 text-[var(--accent)] shrink-0" />
              <h1 className="text-sm sm:text-base font-semibold truncate">Family Admin Panel</h1>
            </div>
          </div>

          <div className="flex items-center gap-1 bg-[var(--bg-elevated)] p-1 rounded-xl text-xs font-medium overflow-x-auto no-scrollbar">
            <button
              type="button"
              onClick={() => setActiveTab('users')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
                activeTab === 'users'
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-2xs'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              Users
              {counts.pending > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-amber-500/20 text-amber-700 dark:text-amber-300 text-[10px] font-bold">
                  {counts.pending}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('models')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
                activeTab === 'models'
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-2xs'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Cpu className="w-3.5 h-3.5" />
              Models
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('keys')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
                activeTab === 'keys'
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-2xs'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <KeyRound className="w-3.5 h-3.5" />
              Shared Keys
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('budgets')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
                activeTab === 'budgets'
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-2xs'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Gauge className="w-3.5 h-3.5" />
              {lang === 'fa' ? 'بودجه و فضا' : 'Budgets & Storage'}
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
        {feedback && (
          <div
            className={`flex items-center gap-2.5 px-4 py-3 rounded-xl text-xs font-medium border ${
              feedback.type === 'ok'
                ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-300'
                : 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-900 text-red-800 dark:text-red-300'
            }`}
          >
            {feedback.type === 'ok' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
        )}

        {activeTab === 'users' ? (
          <section className="space-y-4">
            {/* Filter Pills */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                {(['all', 'pending', 'approved', 'suspended'] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setStatusFilter(st)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-medium border transition-colors cursor-pointer ${
                      statusFilter === st
                        ? 'bg-[var(--accent)] text-white border-[var(--accent)]'
                        : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border-[var(--border-subtle)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {st.charAt(0).toUpperCase() + st.slice(1)} ({counts[st]})
                  </button>
                ))}
              </div>
              <p className="text-xs text-[var(--text-secondary)]">
                Approve family members and tune daily quotas to protect API budgets.
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-[var(--text-secondary)]">Set everyone to:</span>
                {[100, 300, 600].map((n) => (
                  <button
                    key={n}
                    type="button"
                    disabled={bulkBusy}
                    onClick={() => void handleBulkLimit(n)}
                    className="px-3 py-1.5 rounded-xl text-xs font-medium border bg-[var(--bg-surface)] text-[var(--text-secondary)] border-[var(--border-subtle)] hover:text-[var(--text-primary)] cursor-pointer disabled:opacity-50"
                  >
                    {n} / day
                  </button>
                ))}
              </div>
            </div>

            {/* Users List */}
            <div className="rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] overflow-hidden shadow-2xs">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60 text-xs text-[var(--text-secondary)]">
                      <th className="py-3 px-4 font-semibold">User</th>
                      <th className="py-3 px-4 font-semibold">Signed Up</th>
                      <th className="py-3 px-4 font-semibold">Status</th>
                      <th className="py-3 px-4 font-semibold">Daily Quota</th>
                      <th className="py-3 px-4 font-semibold text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {filteredUsers.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-10 text-center text-xs text-[var(--text-secondary)]">
                          No users match this filter.
                        </td>
                      </tr>
                    ) : (
                      filteredUsers.map((u) => {
                        const usedToday = u.dailyUsage.date === todayStr ? u.dailyUsage.count : 0;
                        const isSelf = u.uid === currentAdmin.uid;
                        const isBusy = busyUid === u.uid;

                        return (
                          <tr key={u.uid} className="hover:bg-[var(--bg-elevated)]/30">
                            <td className="py-3.5 px-4">
                              <div className="flex items-center gap-3">
                                <div className="w-8 h-8 rounded-full bg-[var(--accent)]/15 text-[var(--accent)] font-semibold text-xs flex items-center justify-center shrink-0">
                                  {u.displayName.slice(0, 1).toUpperCase()}
                                </div>
                                <div className="min-w-0">
                                  <div className="font-medium text-[var(--text-primary)] flex items-center gap-1.5">
                                    <span className="truncate">{u.displayName}</span>
                                    {u.role === 'admin' && (
                                      <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-[var(--accent)]/15 text-[var(--accent)]">
                                        Admin
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-xs text-[var(--text-secondary)] truncate">
                                    {u.email}
                                  </div>
                                </div>
                              </div>
                            </td>

                            <td className="py-3.5 px-4 text-xs text-[var(--text-secondary)] whitespace-nowrap">
                              {new Date(u.createdAtMs).toLocaleDateString(undefined, {
                                month: 'short',
                                day: 'numeric',
                                year: 'numeric',
                              })}
                            </td>

                            <td className="py-3.5 px-4">
                              <span
                                className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                                  u.status === 'approved'
                                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                                    : u.status === 'suspended'
                                    ? 'bg-red-500/15 text-red-700 dark:text-red-400'
                                    : 'bg-amber-500/20 text-amber-800 dark:text-amber-300'
                                }`}
                              >
                                {u.status}
                              </span>
                            </td>

                            <td className="py-3.5 px-4">
                              <div className="flex items-center gap-2">
                                <span className="text-xs text-[var(--text-secondary)] whitespace-nowrap">
                                  {usedToday} /
                                </span>
                                <input
                                  type="number"
                                  min={0}
                                  max={10000}
                                  value={draftLimits[u.uid] ?? String(u.dailyLimit)}
                                  onChange={(e) =>
                                    setDraftLimits((prev) => ({ ...prev, [u.uid]: e.target.value }))
                                  }
                                  className="w-18 px-2 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs text-[var(--text-primary)]"
                                />
                                {draftLimits[u.uid] !== undefined &&
                                  Number(draftLimits[u.uid]) !== u.dailyLimit && (
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => handleUpdateLimit(u)}
                                      className="px-2 py-1 rounded-lg bg-[var(--accent)] text-white text-[11px] font-medium cursor-pointer"
                                    >
                                      Save
                                    </button>
                                  )}
                              </div>
                            </td>

                            <td className="py-3.5 px-4 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5">
                                {u.status !== 'approved' && (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => handleSetStatus(u, 'approved')}
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium transition-colors disabled:opacity-50 cursor-pointer"
                                  >
                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                    Approve
                                  </button>
                                )}

                                {!isSelf && u.status !== 'suspended' && (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => handleSetStatus(u, 'suspended')}
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-amber-500/40 text-amber-700 dark:text-amber-300 hover:bg-amber-500/10 text-xs font-medium transition-colors disabled:opacity-50 cursor-pointer"
                                  >
                                    <Ban className="w-3.5 h-3.5" />
                                    Suspend
                                  </button>
                                )}

                                {!isSelf && (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => handleDeleteUser(u)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-red-500/40 text-red-600 dark:text-red-400 hover:bg-red-500/10 text-xs font-medium transition-colors disabled:opacity-50 cursor-pointer"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                    Delete
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </section>
        ) : activeTab === 'models' ? (
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                  Curated Family Model Roster
                </h2>
                <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                  Toggle which free models family members can pick. Configure free provider keys in the Shared Keys tab.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={syncingLive}
                  onClick={handleSyncLiveModels}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[var(--accent)]/40 bg-[var(--accent)]/10 hover:bg-[var(--accent)]/15 text-[var(--accent)] text-xs font-semibold disabled:opacity-50 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${syncingLive ? 'animate-spin' : ''}`} />
                  {syncingLive ? 'Syncing…' : 'Sync Live Models'}
                </button>
                <button
                  type="button"
                  onClick={() => setDraftModels(DEFAULT_MODELS)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[var(--border-subtle)] hover:bg-[var(--bg-elevated)] text-xs font-medium cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Reset Defaults
                </button>
                <button
                  type="button"
                  onClick={handleAddModel}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-elevated)] text-xs font-medium cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Model
                </button>
                <button
                  type="button"
                  disabled={savingModels}
                  onClick={handleSaveModels}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-medium disabled:opacity-50 cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  {savingModels ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </div>

            {/* Interactive Live Model Discovery Panel */}
            {liveOpen && (
              <div className="p-4 rounded-2xl bg-[var(--bg-surface)] border border-[var(--accent)]/35 space-y-3 shadow-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold text-[var(--text-primary)]">
                      Live Available Models on Your Active Providers
                    </div>
                    <p className="text-[11px] text-[var(--text-secondary)]">
                      Search (e.g. <code className="font-mono-code">kimi</code>,{' '}
                      <code className="font-mono-code">qwen</code>,{' '}
                      <code className="font-mono-code">deepseek</code>,{' '}
                      <code className="font-mono-code">gemini</code>) and click + to add to your family roster.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 absolute start-2.5 top-1/2 -translate-y-1/2 text-[var(--text-secondary)]" />
                      <input
                        type="text"
                        value={liveSearch}
                        onChange={(e) => setLiveSearch(e.target.value)}
                        placeholder="Search kimi, qwen, deepseek…"
                        className="ps-8 pe-3 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs text-[var(--text-primary)] w-52"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => setLiveOpen(false)}
                      className="px-2.5 py-1.5 rounded-lg text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] cursor-pointer"
                    >
                      Close
                    </button>
                  </div>
                </div>

                {syncingLive ? (
                  <div className="flex items-center gap-2 py-4 text-xs text-[var(--text-secondary)]">
                    <Loader2 className="w-4 h-4 animate-spin text-[var(--accent)]" />
                    Querying live models from Gemini, Groq, OpenRouter, Mistral, HuggingFace…
                  </div>
                ) : (
                  <div className="space-y-3 max-h-72 overflow-y-auto pe-1">
                    {(Object.entries(liveCatalog) as Array<[ProviderId, string[]]>).map(
                      ([prov, list]) => {
                        const q = liveSearch.trim().toLowerCase();
                        const filtered = q
                          ? list.filter(
                              (id) =>
                                id.toLowerCase().includes(q) ||
                                PROVIDER_LABELS[prov].name.toLowerCase().includes(q)
                            )
                          : list;
                        if (filtered.length === 0) return null;
                        return (
                          <div key={prov} className="space-y-1.5">
                            <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                              {PROVIDER_LABELS[prov].name} ({filtered.length})
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {filtered.slice(0, 40).map((mid) => {
                                const alreadyAdded = draftModels.some(
                                  (m) => m.provider === prov && m.modelId === mid
                                );
                                return (
                                  <button
                                    key={`${prov}:${mid}`}
                                    type="button"
                                    onClick={() => handleQuickAddLiveModel(prov, mid)}
                                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-mono-code transition-colors cursor-pointer ${
                                      alreadyAdded
                                        ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-700 dark:text-emerald-400'
                                        : 'bg-[var(--bg-canvas)] border-[var(--border-subtle)] text-[var(--text-primary)] hover:border-[var(--accent)]'
                                    }`}
                                  >
                                    <span>{alreadyAdded ? '✓' : '+'}</span>
                                    <span>{mid}</span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        );
                      }
                    )}
                  </div>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {draftModels.map((model, idx) => (
                <div
                  key={model.id}
                  className={`rounded-2xl p-4 border transition-all ${
                    model.enabled
                      ? 'bg-[var(--bg-surface)] border-[var(--border-subtle)] shadow-2xs'
                      : 'bg-[var(--bg-elevated)]/40 border-[var(--border-subtle)]/70 opacity-75'
                  }`}
                >
                  <div className="flex items-center justify-between gap-3 mb-3">
                    <div className="flex items-center gap-2.5">
                      <button
                        type="button"
                        role="switch"
                        aria-checked={model.enabled}
                        onClick={() => handleModelChange(idx, { enabled: !model.enabled })}
                        className={`relative inline-flex h-5 w-9 shrink-0 rounded-full transition-colors cursor-pointer ${
                          model.enabled ? 'bg-[var(--accent)]' : 'bg-stone-400/50'
                        }`}
                      >
                        <span
                          className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform mt-0.5 ${
                            model.enabled ? 'translate-x-4.5' : 'translate-x-0.5'
                          }`}
                        />
                      </button>
                      <span className="text-xs font-semibold text-[var(--text-primary)]">
                        {model.enabled ? 'Visible to Family' : 'Hidden'}
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleRemoveModel(idx)}
                      className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-red-500 hover:bg-[var(--bg-elevated)] cursor-pointer"
                      title="Remove model"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-3 text-xs">
                    <div>
                      <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                        Friendly Name
                      </label>
                      <input
                        type="text"
                        value={model.friendlyName}
                        onChange={(e) =>
                          handleModelChange(idx, { friendlyName: e.target.value })
                        }
                        className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                        Badge
                      </label>
                      <input
                        type="text"
                        value={model.badge}
                        onChange={(e) => handleModelChange(idx, { badge: e.target.value })}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)]"
                      />
                    </div>
                    <div className="col-span-2">
                      <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                        Description
                      </label>
                      <input
                        type="text"
                        value={model.description}
                        onChange={(e) =>
                          handleModelChange(idx, { description: e.target.value })
                        }
                        className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                        Provider
                      </label>
                      <select
                        value={model.provider}
                        onChange={(e) => {
                          const prov = e.target.value as ProviderId;
                          handleModelChange(idx, {
                            provider: prov,
                            tier: PROVIDER_LABELS[prov].freeTier ? 'free' : 'paid',
                          });
                        }}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)]"
                      >
                        {PROVIDER_LIST.map((pid) => (
                          <option key={pid} value={pid}>
                            {PROVIDER_LABELS[pid].name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                        Provider Model ID
                      </label>
                      <input
                        type="text"
                        value={model.modelId}
                        onChange={(e) => handleModelChange(idx, { modelId: e.target.value })}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] font-mono-code text-[11px] text-[var(--text-primary)]"
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>
        ) : activeTab === 'keys' ? (
          <section className="space-y-5">
            <div className="p-5 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <div className="flex items-center gap-2">
                  <Shield className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                  <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                    Secure Server-Side Proxy (Cloudflare Worker · $0 Free Tier)
                  </h2>
                </div>
                <p className="text-xs text-[var(--text-secondary)] mt-1.5 max-w-2xl leading-relaxed">
                  All Admin shared API keys (free or paid) live exclusively inside encrypted Cloudflare
                  Worker Secrets — <strong>zero admin keys are stored in Firestore or sent to any user&apos;s browser</strong>.
                  Even Chrome DevTools cannot see your keys.
                </p>
                <div className="mt-2 text-xs">
                  {proxyStatus.loading ? (
                    <span className="inline-flex items-center gap-1.5 text-[var(--text-secondary)]">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" /> Checking proxy…
                    </span>
                  ) : !proxyStatus.configured ? (
                    <span className="text-amber-700 dark:text-amber-400 font-medium">
                      Not connected yet — deploy <code className="font-mono-code">cloudflare-worker/</code> and set{' '}
                      <code className="font-mono-code">VITE_PROXY_BASE_URL</code>.
                    </span>
                  ) : proxyStatus.ok ? (
                    <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                      Connected to <code className="font-mono-code">{proxyStatus.url}</code>
                    </span>
                  ) : (
                    <span className="text-red-600 dark:text-red-400 font-medium">
                      Proxy unreachable ({proxyStatus.error || 'check URL'})
                    </span>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={refreshProxyStatus}
                disabled={proxyStatus.loading}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-canvas)] text-xs font-medium text-[var(--text-primary)] shrink-0 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Refresh Status
              </button>
            </div>

            {/* Multi-Account Key Pool Scaling Banner */}
            <div className="p-4 sm:p-5 rounded-2xl bg-[var(--accent)]/6 border border-[var(--accent)]/25 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs sm:text-sm font-semibold text-[var(--text-primary)]">
                  {lang === 'fa'
                    ? 'استخر چندکلیده (Multi-Account API Key Pool) — ظرفیت ۲×، ۳× تا ۱۵× رایگان!'
                    : 'Multi-Account API Key Pool — Multiply Free Capacity 2×, 3× up to 15×!'}
                </div>
                <a
                  href="https://dash.cloudflare.com/af489f92c00930c742ee55f101aba5ca/workers/services/view/hearth-ai-proxy/production/settings"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 px-3 py-1 rounded-xl bg-[var(--accent)] text-white text-[11px] font-semibold"
                >
                  {lang === 'fa' ? 'تنظیمات کلیدها در Cloudflare' : 'Open Cloudflare Variables'}
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>
              <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                {lang === 'fa'
                  ? 'برای بالا بردن ظرفیت رایگان، می‌توانید چند کلید از اکانت‌های مختلف خانواده را به یک سرویس اضافه کنید. پروکسی به‌صورت خودکار بین کلیدها چرخش (Round-Robin) انجام می‌دهد و هر کلیدی که به محدودیت ۴۲۹ برسد را موقتاً استراحت داده و فوری سراغ کلید بعدی می‌رود:'
                  : 'Combine free API keys from multiple accounts to multiply your family quota. The proxy automatically round-robins across healthy keys and puts any rate-limited (429) key on automatic cooldown:'}
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                <div className="p-2.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-1">
                  <div className="font-semibold text-[var(--text-primary)]">
                    {lang === 'fa' ? 'روش ۱ (تمیزترین): متغیرهای شماره‌دار (_2 تا _15)' : 'Option 1 (Cleanest): Numbered Vars (_2 .. _15)'}
                  </div>
                  <code className="block font-mono-code text-[10px] text-[var(--text-secondary)]">
                    GEMINI_API_KEY, GEMINI_API_KEY_2, GEMINI_API_KEY_3
                  </code>
                </div>
                <div className="p-2.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-1">
                  <div className="font-semibold text-[var(--text-primary)]">
                    {lang === 'fa' ? 'روش ۲: جدا کردن با ویرگول در یک کلید' : 'Option 2: Comma-Separated in One Secret'}
                  </div>
                  <code className="block font-mono-code text-[10px] text-[var(--text-secondary)]">
                    GEMINI_API_KEY = key1,key2,key3
                  </code>
                </div>
              </div>
              <p className="text-[11px] text-amber-800 dark:text-amber-300">
                {lang === 'fa'
                  ? 'نکته مهم برای Gemini: هر کلید باید از یک اکانت/پروژه Google Cloud جداگانه ساخته شده باشد (دو کلید داخل یک پروژه، سهمیه مشترک دارند).'
                  : 'Gemini Tip: Each free key must come from a separate Google account / Google Cloud project (keys inside the same project share one quota).'}
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {ALL_PROVIDER_PRESETS.map((preset) => {
                const secretName = `${preset.id.toUpperCase()}_API_KEY`;
                const keyCount = proxyStatus.poolCounts?.[preset.id] || (proxyStatus.providers[preset.id] ? 1 : 0);
                const isSet = keyCount > 0;
                return (
                  <div
                    key={preset.id}
                    className="p-4 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <div className="text-sm font-semibold text-[var(--text-primary)]">
                          {preset.name}
                        </div>
                        <div className="text-[11px] text-[var(--text-secondary)]">
                          Default: <span className="font-mono-code">{preset.defaultModel}</span> ·{' '}
                          <span className="text-emerald-700 dark:text-emerald-400">{preset.quotaNote}</span>
                        </div>
                      </div>
                      <span
                        className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full shrink-0 ${
                          isSet
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                            : 'bg-stone-500/15 text-[var(--text-secondary)]'
                        }`}
                      >
                        {keyCount > 1
                          ? lang === 'fa'
                            ? `${keyCount} کلید · ظرفیت ${keyCount}×`
                            : `${keyCount} Keys · ${keyCount}× Pool`
                          : isSet
                            ? lang === 'fa'
                              ? '۱ کلید فعال'
                              : '1 Key Active'
                            : 'Not Set'}
                      </span>
                    </div>

                    <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
                      {lang === 'fa' ? preset.guideFa : preset.guideEn}
                    </p>

                    <div className="flex items-center justify-between gap-2 pt-1">
                      <code className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[11px] font-mono-code text-[var(--text-secondary)] truncate">
                        {secretName} / {secretName}_2 …
                      </code>
                      <a
                        href={preset.keyUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--accent)] hover:underline shrink-0"
                      >
                        Get Key
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        ) : activeTab === 'budgets' ? (
          <section className="space-y-6">
            {(() => {
              const FREE_BUDGETS: Array<{
                id: ProviderId;
                name: string;
                dailyReqCap: number;
                dailyTokenCap: number;
                consoleUrl: string;
              }> = [
                {
                  id: 'gemini',
                  name: 'Google AI Studio (Gemini)',
                  dailyReqCap: 550,
                  dailyTokenCap: 1_000_000,
                  consoleUrl: 'https://aistudio.google.com/usage',
                },
                {
                  id: 'groq',
                  name: 'Groq Cloud',
                  dailyReqCap: 14400,
                  dailyTokenCap: 500_000,
                  consoleUrl: 'https://console.groq.com/settings/limits',
                },
                {
                  id: 'nvidia',
                  name: 'NVIDIA NIM (Kimi K3.1 / Mistral 1T)',
                  dailyReqCap: 1000,
                  dailyTokenCap: 1_000_000,
                  consoleUrl: 'https://build.nvidia.com/',
                },
                {
                  id: 'cohere',
                  name: 'Cohere (Command A Plus / Translate)',
                  dailyReqCap: 100,
                  dailyTokenCap: 300_000,
                  consoleUrl: 'https://dashboard.cohere.com/usage',
                },
                {
                  id: 'openrouter',
                  name: 'OpenRouter (:free)',
                  dailyReqCap: 200,
                  dailyTokenCap: 500_000,
                  consoleUrl: 'https://openrouter.ai/activity',
                },
                {
                  id: 'mistral',
                  name: 'Mistral AI',
                  dailyReqCap: 500,
                  dailyTokenCap: 500_000,
                  consoleUrl: 'https://console.mistral.ai/usage',
                },
                {
                  id: 'huggingface',
                  name: 'HuggingFace Router',
                  dailyReqCap: 300,
                  dailyTokenCap: 300_000,
                  consoleUrl: 'https://huggingface.co/settings/billing',
                },
              ];

              const totalActiveKeys = Object.values(proxyStatus.poolCounts || {}).reduce(
                (sum, n) => sum + (n || 0),
                0
              );
              const activeProviderCount = Object.values(proxyStatus.poolCounts || {}).filter(
                (n) => (n || 0) > 0
              ).length;
              const combinedDailyReqCapacity = FREE_BUDGETS.reduce((sum, prov) => {
                const count =
                  proxyStatus.poolCounts?.[prov.id] ||
                  (proxyStatus.providers[prov.id] ? 1 : 0);
                return sum + prov.dailyReqCap * count;
              }, 0);

              const sharedLogs = familyLogs.filter((l) => !l.usedPersonalKey);
              const monthPrefix = todayStr.slice(0, 7);

              // Accurate Firestore Spark 1 GB storage estimate:
              // Avg chat exchange (~2.2 KB text + ~6 KB lean thumbnail if image + Firestore index overhead ~1.4x)
              const totalFamilyResponses = familyLogs.length;
              const totalTokensTracked = familyLogs.reduce((s, l) => s + l.totalTokens, 0);
              const estTextBytes = totalTokensTracked * 4.5; // ~4.5 bytes/token UTF-8 + metadata
              const estDocsOverheadBytes = (users.length * 2 + totalFamilyResponses * 3 + 20) * 1024;
              const estTotalBytes = estTextBytes + estDocsOverheadBytes;
              const sparkQuotaBytes = 1024 * 1024 * 1024; // 1 GiB
              const usedMb = estTotalBytes / (1024 * 1024);
              const remainingMb = Math.max(0, 1024 - usedMb);
              const storagePct = Math.min(100, Number(((estTotalBytes / sparkQuotaBytes) * 100).toFixed(2)));

              return (
                <>
                  {/* Firebase Spark 1 GB Storage Gauge */}
                  <div className="p-5 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5">
                        <div className="w-9 h-9 rounded-xl bg-[var(--accent)]/12 text-[var(--accent)] flex items-center justify-center">
                          <HardDrive className="w-5 h-5" />
                        </div>
                        <div>
                          <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                            {lang === 'fa'
                              ? 'فضای ذخیره‌سازی Firebase Spark (سهمیه ۱ گیگابایت رایگان)'
                              : 'Firebase Spark Storage Quota (1 GB Free Tier)'}
                          </h2>
                          <p className="text-xs text-[var(--text-secondary)]">
                            {lang === 'fa'
                              ? 'تخمین زنده بر اساس تعداد کاربران، گفتگوها و توکن‌های ذخیره‌شده (عکس‌های سنگین در IndexedDB دستگاه می‌مانند)'
                              : 'Live estimate from tracked messages & docs (full-res images stay in local IndexedDB — 95% saved!)'}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={loadingBudgets}
                          onClick={refreshBudgets}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-xs font-medium cursor-pointer"
                        >
                          <RefreshCw className={`w-3.5 h-3.5 ${loadingBudgets ? 'animate-spin' : ''}`} />
                          {lang === 'fa' ? 'بروزرسانی' : 'Refresh'}
                        </button>
                        <a
                          href="https://console.firebase.google.com/project/hearth-ai-family-am/usage"
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[var(--accent)] text-white text-xs font-medium"
                        >
                          Firebase Console
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      </div>
                    </div>

                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-[var(--text-primary)]">
                          {lang === 'fa' ? 'مصرف تخمینی:' : 'Estimated Used:'}{' '}
                          <span className="font-mono-code font-bold">{usedMb.toFixed(2)} MB</span> / 1,024 MB ({storagePct}%)
                        </span>
                        <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                          {lang === 'fa' ? 'باقی‌مانده:' : 'Remaining:'}{' '}
                          <span className="font-mono-code">{remainingMb.toFixed(1)} MB</span>
                        </span>
                      </div>
                      <div className="h-3 rounded-full bg-[var(--bg-elevated)] overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all ${
                            storagePct > 80
                              ? 'bg-red-500'
                              : storagePct > 50
                                ? 'bg-amber-500'
                                : 'bg-emerald-500'
                          }`}
                          style={{ width: `${Math.max(1.5, storagePct)}%` }}
                        />
                      </div>
                      <div className="flex flex-wrap gap-4 text-[11px] text-[var(--text-secondary)] pt-1">
                        <span>
                          {lang === 'fa' ? 'کاربران:' : 'Users:'} <strong>{users.length}</strong>
                        </span>
                        <span>
                          {lang === 'fa' ? 'پاسخ‌های ثبت‌شده:' : 'Logged Responses:'}{' '}
                          <strong>{totalFamilyResponses.toLocaleString()}</strong>
                        </span>
                        <span>
                          {lang === 'fa' ? 'کل توکن‌های ثبت‌شده:' : 'Tracked Tokens:'}{' '}
                          <strong>{formatTokensCompact(totalTokensTracked)}</strong>
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Combined Multi-Account Pool Capacity Hero */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="p-4 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
                      <div className="text-[11px] text-[var(--text-secondary)]">
                        {lang === 'fa' ? 'کلیدهای فعال در استخر' : 'Active Pool Keys'}
                      </div>
                      <div className="text-xl font-bold text-[var(--text-primary)] mt-1 font-mono-code">
                        {totalActiveKeys || Object.values(proxyStatus.providers).filter(Boolean).length}{' '}
                        <span className="text-xs font-sans font-normal text-[var(--text-secondary)]">
                          ({activeProviderCount} {lang === 'fa' ? 'سرویس' : 'providers'})
                        </span>
                      </div>
                    </div>
                    <div className="p-4 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
                      <div className="text-[11px] text-[var(--text-secondary)]">
                        {lang === 'fa' ? 'ظرفیت ترکیبی روزانه' : 'Combined Daily Capacity'}
                      </div>
                      <div className="text-xl font-bold text-emerald-700 dark:text-emerald-400 mt-1 font-mono-code">
                        ~{combinedDailyReqCapacity.toLocaleString()}{' '}
                        <span className="text-xs font-sans font-normal text-[var(--text-secondary)]">
                          {lang === 'fa' ? 'درخواست/روز' : 'req/day'}
                        </span>
                      </div>
                    </div>
                    <div className="p-4 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
                      <div className="text-[11px] text-[var(--text-secondary)]">
                        {lang === 'fa' ? 'موتور جستجوی زنده وب' : 'Live Web Search Engine'}
                      </div>
                      <div className="text-base font-bold text-[var(--accent)] mt-1.5">
                        {proxyStatus.webSearchProvider === 'serper'
                          ? 'Google Serper + Tavily'
                          : proxyStatus.webSearchProvider === 'tavily'
                            ? 'Tavily AI Search'
                            : proxyStatus.webSearchProvider === 'brave-api'
                              ? 'Brave Search API'
                              : 'Built-in Fallback'}
                      </div>
                    </div>
                  </div>

                  {/* Per-Provider Free Model Daily Budgets */}
                  <div className="space-y-3">
                    <div>
                      <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                        {lang === 'fa'
                          ? 'بودجه و سهمیه باقی‌مانده مدل‌های رایگان (امروز UTC)'
                          : 'Remaining Free-Tier Model Budgets (Today UTC)'}
                      </h2>
                      <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                        {lang === 'fa'
                          ? 'فقط مصرف پروکسی اشتراکی شما را حساب می‌کند (کلیدهای شخصی اعضا جداگانه هستند).'
                          : 'Tracks shared proxy consumption only (personal BYOK keys do not consume shared budgets).'}
                      </p>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {FREE_BUDGETS.map((prov) => {
                        const keyCount =
                          proxyStatus.poolCounts?.[prov.id] ||
                          (proxyStatus.providers[prov.id] ? 1 : 0);
                        const isActive = keyCount > 0;
                        const effectiveReqCap = prov.dailyReqCap * Math.max(1, keyCount);
                        const effectiveTokenCap = prov.dailyTokenCap * Math.max(1, keyCount);
                        const provToday = sharedLogs.filter(
                          (l) => l.provider === prov.id && l.date === todayStr
                        );
                        const provMonth = sharedLogs.filter(
                          (l) => l.provider === prov.id && l.date.startsWith(monthPrefix)
                        );
                        const reqsToday = provToday.length;
                        const toksToday = provToday.reduce((s, l) => s + l.totalTokens, 0);
                        const toksMonth = provMonth.reduce((s, l) => s + l.totalTokens, 0);

                        const reqPct = Math.min(100, Math.round((reqsToday / effectiveReqCap) * 100));
                        const tokPct = Math.min(100, Math.round((toksToday / effectiveTokenCap) * 100));
                        const maxPct = Math.max(reqPct, tokPct);
                        const remainPct = Math.max(0, 100 - maxPct);

                        return (
                          <div
                            key={prov.id}
                            className="p-4 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-3"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div>
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="text-sm font-semibold text-[var(--text-primary)]">
                                    {prov.name}
                                  </span>
                                  {keyCount > 1 && (
                                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[var(--accent)]/12 text-[var(--accent)]">
                                      {keyCount}× Pool
                                    </span>
                                  )}
                                </div>
                                <div className="text-[11px] text-[var(--text-secondary)]">
                                  {lang === 'fa' ? 'ماه جاری:' : 'This month:'}{' '}
                                  <span className="font-mono-code font-medium text-[var(--text-primary)]">
                                    {formatTokensCompact(toksMonth)} tok
                                  </span>{' '}
                                  ({provMonth.length} {lang === 'fa' ? 'درخواست' : 'reqs'})
                                </div>
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                <span
                                  className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                                    isActive
                                      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                                      : 'bg-stone-500/15 text-[var(--text-secondary)]'
                                  }`}
                                >
                                  {isActive ? `${remainPct}% left` : 'Not Set'}
                                </span>
                                <a
                                  href={prov.consoleUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="text-[var(--accent)] hover:underline"
                                  title="Open provider usage dashboard"
                                >
                                  <ExternalLink className="w-3.5 h-3.5" />
                                </a>
                              </div>
                            </div>

                            <div className="space-y-1.5 text-[11px]">
                              <div className="flex justify-between text-[var(--text-secondary)]">
                                <span>{lang === 'fa' ? 'درخواست‌های امروز:' : 'Requests today:'}</span>
                                <span className="font-mono-code text-[var(--text-primary)]">
                                  {reqsToday.toLocaleString()} / {effectiveReqCap.toLocaleString()}
                                </span>
                              </div>
                              <div className="h-1.5 rounded-full bg-[var(--bg-elevated)] overflow-hidden">
                                <div
                                  className="h-full rounded-full bg-[var(--accent)]"
                                  style={{ width: `${Math.max(reqsToday > 0 ? 3 : 0, reqPct)}%` }}
                                />
                              </div>

                              <div className="flex justify-between text-[var(--text-secondary)] pt-1">
                                <span>{lang === 'fa' ? 'توکن‌های امروز:' : 'Tokens today:'}</span>
                                <span className="font-mono-code text-[var(--text-primary)]">
                                  {formatTokensCompact(toksToday)} / {formatTokensCompact(effectiveTokenCap)}
                                </span>
                              </div>
                              <div className="h-1.5 rounded-full bg-[var(--bg-elevated)] overflow-hidden">
                                <div
                                  className="h-full rounded-full bg-emerald-500"
                                  style={{ width: `${Math.max(toksToday > 0 ? 3 : 0, tokPct)}%` }}
                                />
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </>
              );
            })()}
          </section>
        ) : null}
      </main>
    </div>
  );
};
