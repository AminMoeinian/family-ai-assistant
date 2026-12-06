import React from 'react';
import { Clock, ShieldBan, LogOut, Sparkles } from 'lucide-react';
import type { UserProfile } from '../types';
import { signOutUser } from '../lib/firebase';

interface PendingApprovalViewProps {
  profile: UserProfile;
}

export const PendingApprovalView: React.FC<PendingApprovalViewProps> = ({ profile }) => {
  const isSuspended = profile.status === 'suspended';

  return (
    <div className="min-h-screen flex items-center justify-center p-4 sm:p-6 bg-[var(--bg-canvas)]">
      <div className="w-full max-w-md rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-sm p-7 sm:p-8 text-center">
        <div
          className={`mx-auto w-14 h-14 rounded-2xl flex items-center justify-center mb-5 ${
            isSuspended
              ? 'bg-red-100 text-red-600 dark:bg-red-950/50 dark:text-red-400'
              : 'bg-amber-100 text-amber-700 dark:bg-amber-950/50 dark:text-amber-400'
          }`}
        >
          {isSuspended ? <ShieldBan className="w-7 h-7" /> : <Clock className="w-7 h-7" />}
        </div>

        <h1 className="font-serif-display text-2xl font-medium text-[var(--text-primary)]">
          {isSuspended ? 'Account Suspended' : 'Account Pending Admin Approval'}
        </h1>

        <p className="mt-3 text-sm text-[var(--text-secondary)] leading-relaxed">
          {isSuspended ? (
            <>
              Hi <span className="font-medium text-[var(--text-primary)]">{profile.displayName}</span>,
              access for <span className="font-medium">{profile.email}</span> is currently paused.
              Please reach out to your family administrator if you believe this is a mistake.
            </>
          ) : (
            <>
              Welcome, <span className="font-medium text-[var(--text-primary)]">{profile.displayName}</span>!
              Your account (<span className="font-medium">{profile.email}</span>) has been created
              and is waiting for the family admin to approve access.
            </>
          )}
        </p>

        {!isSuspended && (
          <div className="mt-6 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] px-4 py-3 text-xs text-[var(--text-secondary)] flex items-center justify-center gap-2">
            <Sparkles className="w-4 h-4 text-[var(--accent)] shrink-0" />
            <span>This page unlocks automatically as soon as you are approved.</span>
          </div>
        )}

        <button
          type="button"
          onClick={() => signOutUser()}
          className="mt-6 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-[var(--border-subtle)] hover:bg-[var(--bg-elevated)] text-sm font-medium text-[var(--text-primary)] transition-colors cursor-pointer"
        >
          <LogOut className="w-4 h-4" />
          Sign Out
        </button>
      </div>
    </div>
  );
};
