import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  BarChart3,
  Cpu,
  Download,
  KeyRound,
  MessageSquare,
  Sparkles,
  Users,
} from 'lucide-react';
import type { UsageLogEntry, UserProfile } from '../types';
import { fetchFamilyUsageLogs } from '../lib/firebase';
import { useI18n } from '../i18n';

interface UsageReportViewProps {
  profile: UserProfile;
  userLogs: UsageLogEntry[];
  allUsers: UserProfile[];
  onBack: () => void;
}

export function formatTokensCompact(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

export const UsageReportView: React.FC<UsageReportViewProps> = ({
  profile,
  userLogs,
  allUsers,
  onBack,
}) => {
  const { lang } = useI18n();
  const isFa = lang === 'fa';
  const isAdmin = profile.role === 'admin';

  const [scope, setScope] = useState<'me' | 'family'>('me');
  const [familyLogs, setFamilyLogs] = useState<UsageLogEntry[]>([]);
  const [loadingFamily, setLoadingFamily] = useState(false);

  useEffect(() => {
    if (!isAdmin || scope !== 'family' || allUsers.length === 0) return;
    setLoadingFamily(true);
    fetchFamilyUsageLogs(allUsers)
      .then(setFamilyLogs)
      .finally(() => setLoadingFamily(false));
  }, [isAdmin, scope, allUsers]);

  const activeLogs = scope === 'family' && isAdmin ? familyLogs : userLogs;
  const todayStr = new Date().toISOString().slice(0, 10);

  const summary = useMemo(() => {
    let totalTokens = 0;
    let inputTokens = 0;
    let outputTokens = 0;
    let todayTokens = 0;
    let personalTokens = 0;
    let sharedTokens = 0;

    for (const l of activeLogs) {
      totalTokens += l.totalTokens;
      inputTokens += l.inputTokens;
      outputTokens += l.outputTokens;
      if (l.date === todayStr) todayTokens += l.totalTokens;
      if (l.usedPersonalKey) personalTokens += l.totalTokens;
      else sharedTokens += l.totalTokens;
    }

    return {
      totalTokens,
      inputTokens,
      outputTokens,
      todayTokens,
      personalTokens,
      sharedTokens,
      messages: activeLogs.length,
    };
  }, [activeLogs, todayStr]);

  // Last 14 days chart
  const dailySeries = useMemo(() => {
    const map = new Map<string, number>();
    const days: string[] = [];
    for (let i = 13; i >= 0; i--) {
      const d = new Date(Date.now() - i * 86400_000).toISOString().slice(0, 10);
      days.push(d);
      map.set(d, 0);
    }
    for (const l of activeLogs) {
      if (map.has(l.date)) {
        map.set(l.date, (map.get(l.date) || 0) + l.totalTokens);
      }
    }
    const maxVal = Math.max(1, ...Array.from(map.values()));
    return days.map((d) => ({
      date: d,
      label: d.slice(5),
      tokens: map.get(d) || 0,
      pct: Math.round(((map.get(d) || 0) / maxVal) * 100),
    }));
  }, [activeLogs]);

  // Per-model breakdown
  const byModel = useMemo(() => {
    const map = new Map<
      string,
      { label: string; provider: string; count: number; input: number; output: number; total: number }
    >();
    for (const l of activeLogs) {
      const key = `${l.provider}:${l.modelId}`;
      const existing = map.get(key) || {
        label: l.modelLabel || l.modelId,
        provider: l.provider || 'unknown',
        count: 0,
        input: 0,
        output: 0,
        total: 0,
      };
      existing.count += 1;
      existing.input += l.inputTokens;
      existing.output += l.outputTokens;
      existing.total += l.totalTokens;
      map.set(key, existing);
    }
    return Array.from(map.values()).sort((a, b) => b.total - a.total);
  }, [activeLogs]);

  // Per-user breakdown (Admin family view)
  const byUser = useMemo(() => {
    if (!isAdmin || scope !== 'family') return [];
    const userMap = new Map(allUsers.map((u) => [u.uid, u]));
    const agg = new Map<
      string,
      { name: string; email: string; count: number; total: number; personal: number; shared: number }
    >();
    for (const l of familyLogs) {
      const uid = l.uid || 'unknown';
      const u = userMap.get(uid);
      const cur = agg.get(uid) || {
        name: u?.displayName || uid.slice(0, 8),
        email: u?.email || '',
        count: 0,
        total: 0,
        personal: 0,
        shared: 0,
      };
      cur.count += 1;
      cur.total += l.totalTokens;
      if (l.usedPersonalKey) cur.personal += l.totalTokens;
      else cur.shared += l.totalTokens;
      agg.set(uid, cur);
    }
    return Array.from(agg.values()).sort((a, b) => b.total - a.total);
  }, [isAdmin, scope, familyLogs, allUsers]);

  const handleExportCsv = () => {
    const header = 'date,model,provider,input_tokens,output_tokens,total_tokens,source\n';
    const rows = activeLogs
      .map(
        (l) =>
          `${l.date},"${(l.modelLabel || l.modelId).replace(/"/g, '""')}",${l.provider},${l.inputTokens},${l.outputTokens},${l.totalTokens},${l.usedPersonalKey ? 'personal_key' : 'shared_proxy'}`
      )
      .join('\n');
    const blob = new Blob([header + rows], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `hearth-ai-usage-${scope}-${todayStr}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="min-h-[100dvh] bg-[var(--bg-canvas)] text-[var(--text-primary)] pb-safe">
      <header className="sticky top-0 z-20 pt-safe bg-[var(--bg-surface)]/92 backdrop-blur-md border-b border-[var(--border-subtle)]">
        <div className="max-w-5xl mx-auto px-3.5 sm:px-6 py-2.5 sm:py-0 sm:h-16 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-[var(--border-subtle)] hover:bg-[var(--bg-elevated)] active:scale-95 text-xs font-medium cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
              {isFa ? 'بازگشت' : 'Back'}
            </button>
            <div className="flex items-center gap-2 min-w-0">
              <BarChart3 className="w-4.5 h-4.5 sm:w-5 sm:h-5 text-[var(--accent)] shrink-0" />
              <h1 className="text-sm sm:text-base font-semibold truncate">
                {isFa ? 'گزارش دقیق مصرف توکن' : 'Token Usage Report'}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {isAdmin && (
              <div className="flex items-center gap-1 bg-[var(--bg-elevated)] p-1 rounded-xl text-xs font-medium">
                <button
                  type="button"
                  onClick={() => setScope('me')}
                  className={`px-2.5 py-1 rounded-lg cursor-pointer ${
                    scope === 'me'
                      ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-2xs'
                      : 'text-[var(--text-secondary)]'
                  }`}
                >
                  {isFa ? 'مصرف من' : 'My Usage'}
                </button>
                <button
                  type="button"
                  onClick={() => setScope('family')}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg cursor-pointer ${
                    scope === 'family'
                      ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-2xs'
                      : 'text-[var(--text-secondary)]'
                  }`}
                >
                  <Users className="w-3.5 h-3.5" />
                  {isFa ? 'کل خانواده' : 'All Family'}
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={handleExportCsv}
              disabled={activeLogs.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-medium disabled:opacity-40 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              CSV
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
        {loadingFamily && (
          <div className="text-xs text-[var(--text-secondary)]">
            {isFa ? 'در حال بارگذاری گزارش کل خانواده…' : 'Loading family usage logs…'}
          </div>
        )}

        {/* KPI Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <div className="p-4 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
            <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
              <Sparkles className="w-4 h-4 text-[var(--accent)]" />
              {isFa ? 'کل توکن مصرفی' : 'Total Tokens'}
            </div>
            <div className="mt-2 text-2xl font-bold text-[var(--text-primary)]">
              {formatTokensCompact(summary.totalTokens)}
            </div>
            <div className="mt-1 text-[11px] text-[var(--text-secondary)]">
              {formatTokensCompact(summary.inputTokens)} in · {formatTokensCompact(summary.outputTokens)} out
            </div>
          </div>

          <div className="p-4 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
            <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
              <BarChart3 className="w-4 h-4 text-emerald-500" />
              {isFa ? 'مصرف امروز' : 'Today'}
            </div>
            <div className="mt-2 text-2xl font-bold text-[var(--text-primary)]">
              {formatTokensCompact(summary.todayTokens)}
            </div>
            <div className="mt-1 text-[11px] text-[var(--text-secondary)]">{todayStr}</div>
          </div>

          <div className="p-4 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
            <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
              <MessageSquare className="w-4 h-4 text-sky-500" />
              {isFa ? 'تعداد پاسخ‌ها' : 'Responses'}
            </div>
            <div className="mt-2 text-2xl font-bold text-[var(--text-primary)]">
              {summary.messages}
            </div>
            <div className="mt-1 text-[11px] text-[var(--text-secondary)]">
              {summary.messages > 0
                ? `~${formatTokensCompact(Math.round(summary.totalTokens / summary.messages))} / msg`
                : '—'}
            </div>
          </div>

          <div className="p-4 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
            <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
              <KeyRound className="w-4 h-4 text-amber-500" />
              {isFa ? 'پروکسی / کلید شخصی' : 'Proxy vs Personal'}
            </div>
            <div className="mt-2 text-lg font-bold text-[var(--text-primary)]">
              {formatTokensCompact(summary.sharedTokens)} / {formatTokensCompact(summary.personalTokens)}
            </div>
            <div className="mt-1 text-[11px] text-[var(--text-secondary)]">
              {isFa ? 'اشتراکی · شخصی' : 'Shared · Personal'}
            </div>
          </div>
        </div>

        {/* 14-Day Daily Bar Chart */}
        <section className="p-5 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              {isFa ? 'روند مصرف ۱۴ روز اخیر' : 'Last 14 Days Token Usage'}
            </h2>
          </div>
          <div className="h-40 flex items-end gap-1.5 sm:gap-2 pt-4">
            {dailySeries.map((day) => (
              <div key={day.date} className="flex-1 flex flex-col items-center gap-1.5 h-full justify-end">
                <div className="w-full flex-1 flex items-end">
                  <div
                    className="w-full rounded-t-lg bg-[var(--accent)]/85 hover:bg-[var(--accent)] transition-all min-h-[3px]"
                    style={{ height: `${Math.max(day.tokens > 0 ? 8 : 2, day.pct)}%` }}
                    title={`${day.date}: ${day.tokens.toLocaleString()} tokens`}
                  />
                </div>
                <span className="text-[10px] text-[var(--text-secondary)] font-mono-code">
                  {day.label}
                </span>
              </div>
            ))}
          </div>
        </section>

        {/* Breakdown by Model */}
        <section className="p-5 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-4">
          <div className="flex items-center gap-2">
            <Cpu className="w-4 h-4 text-[var(--accent)]" />
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              {isFa ? 'مصرف به تفکیک مدل' : 'Usage by Model'}
            </h2>
          </div>
          {byModel.length === 0 ? (
            <p className="text-xs text-[var(--text-secondary)] py-4">
              {isFa ? 'هنوز داده‌ای ثبت نشده است.' : 'No usage recorded yet.'}
            </p>
          ) : (
            <div className="space-y-3">
              {byModel.map((m) => {
                const pct = Math.max(
                  2,
                  Math.round((m.total / Math.max(1, summary.totalTokens)) * 100)
                );
                return (
                  <div key={`${m.provider}:${m.label}`} className="space-y-1">
                    <div className="flex items-center justify-between text-xs gap-2">
                      <span className="font-medium text-[var(--text-primary)] truncate">
                        {m.label}{' '}
                        <span className="text-[11px] text-[var(--text-secondary)]">
                          ({m.provider} · {m.count} {isFa ? 'پیام' : 'msgs'})
                        </span>
                      </span>
                      <span className="font-mono-code text-[var(--text-primary)] shrink-0">
                        {m.total.toLocaleString()} tok
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-[var(--bg-elevated)] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[var(--accent)]"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Admin: Family Member Breakdown */}
        {isAdmin && scope === 'family' && (
          <section className="p-5 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-4">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-[var(--accent)]" />
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                {isFa ? 'مصرف به تفکیک اعضای خانواده' : 'Usage by Family Member'}
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-[var(--border-subtle)] text-[var(--text-secondary)] text-start">
                    <th className="py-2 pe-3 text-start">{isFa ? 'کاربر' : 'Member'}</th>
                    <th className="py-2 px-3 text-start">{isFa ? 'پیام‌ها' : 'Msgs'}</th>
                    <th className="py-2 px-3 text-start">{isFa ? 'اشتراکی' : 'Shared'}</th>
                    <th className="py-2 px-3 text-start">{isFa ? 'کلید شخصی' : 'Personal'}</th>
                    <th className="py-2 ps-3 text-start">{isFa ? 'مجموع توکن' : 'Total Tokens'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {byUser.map((u) => (
                    <tr key={u.email || u.name}>
                      <td className="py-2.5 pe-3">
                        <div className="font-medium text-[var(--text-primary)]">{u.name}</div>
                        <div className="text-[11px] text-[var(--text-secondary)]">{u.email}</div>
                      </td>
                      <td className="py-2.5 px-3">{u.count}</td>
                      <td className="py-2.5 px-3 font-mono-code">{formatTokensCompact(u.shared)}</td>
                      <td className="py-2.5 px-3 font-mono-code">{formatTokensCompact(u.personal)}</td>
                      <td className="py-2.5 ps-3 font-mono-code font-semibold">
                        {u.total.toLocaleString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </main>
    </div>
  );
};
