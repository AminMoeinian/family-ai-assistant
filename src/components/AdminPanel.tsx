import React, { useMemo, useState } from 'react';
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
} from 'lucide-react';
import type { ModelOption, ProviderId, UserProfile, UserStatus } from '../types';
import {
  adminDeleteUserDocOnly,
  adminUpdateUser,
  saveModelsConfig,
} from '../lib/firebase';
import { callAdminDeleteUser } from '../lib/api';
import { DEFAULT_MODELS, PROVIDER_LABELS } from '../lib/defaultModels';

interface AdminPanelProps {
  currentAdmin: UserProfile;
  users: UserProfile[];
  models: ModelOption[];
  onBackToChat: () => void;
}

const PROVIDER_LIST = Object.keys(PROVIDER_LABELS) as ProviderId[];

export const AdminPanel: React.FC<AdminPanelProps> = ({
  currentAdmin,
  users,
  models,
  onBackToChat,
}) => {
  const [activeTab, setActiveTab] = useState<'users' | 'models'>('users');
  const [statusFilter, setStatusFilter] = useState<'all' | UserStatus>('all');
  const [busyUid, setBusyUid] = useState<string | null>(null);
  const [draftLimits, setDraftLimits] = useState<Record<string, string>>({});
  const [draftModels, setDraftModels] = useState<ModelOption[]>(models);
  const [savingModels, setSavingModels] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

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
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      {/* Top Bar */}
      <header className="sticky top-0 z-20 bg-[var(--bg-surface)]/90 backdrop-blur border-b border-[var(--border-subtle)]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onBackToChat}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] hover:bg-[var(--bg-elevated)] text-xs font-medium cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              Back to Chat
            </button>
            <div className="flex items-center gap-2">
              <Shield className="w-5 h-5 text-[var(--accent)]" />
              <h1 className="text-base font-semibold">Family Admin Panel</h1>
            </div>
          </div>

          <div className="flex items-center gap-1 bg-[var(--bg-elevated)] p-1 rounded-xl text-xs font-medium">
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
              Models & Providers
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
        ) : (
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                  Curated Family Model Roster
                </h2>
                <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                  Toggle which models family members can pick. API keys are read securely from Firebase Secret Manager.
                </p>
              </div>
              <div className="flex items-center gap-2">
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
        )}
      </main>
    </div>
  );
};
