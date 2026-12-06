import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ChevronDown,
  Sparkles,
  Zap,
  Brain,
  Check,
  Crown,
  KeyRound,
  Wand2,
  X,
} from 'lucide-react';
import type { ModelCategory, ModelOption } from '../types';
import { useI18n } from '../i18n';

interface ModelSelectorProps {
  models: ModelOption[];
  selectedModelId: string;
  onSelect: (modelId: string) => void;
}

function cleanBadge(badge?: string): string {
  const cleaned = (badge || '')
    .replace(/^\s*free\s*[·•-]\s*/i, '')
    .replace(/\s*\(free\)\s*/gi, '')
    .replace(/^\s*free\s*$/i, 'Fast')
    .trim();
  return cleaned || 'Fast';
}

function cleanModelName(name: string): string {
  return name.replace(/\s*\(free\)\s*/gi, '').trim();
}

function inferCategory(model: ModelOption): ModelCategory {
  if (model.isPersonal) return 'personal';
  if (model.provider === 'auto' || model.id === 'auto-smart') return 'auto';
  if (model.tier === 'paid') return 'premium';
  if (model.category === 'reasoning') return 'reasoning';
  // Merge Writing & Multilingual into Fast / Everyday for a cleaner selector
  if (model.category === 'writing' || model.category === 'fast') return 'fast';
  const lower = `${model.friendlyName} ${model.badge}`.toLowerCase();
  if (lower.includes('reason') || lower.includes('flagship') || lower.includes('deep') || lower.includes('coding') || lower.includes('kimi') || lower.includes('large 4')) {
    return 'reasoning';
  }
  return 'fast';
}

function getModelIcon(model: ModelOption) {
  const cat = inferCategory(model);
  if (cat === 'auto') return <Wand2 className="w-4 h-4" />;
  if (cat === 'personal') return <KeyRound className="w-4 h-4" />;
  if (cat === 'premium') return <Crown className="w-4 h-4" />;
  if (cat === 'reasoning') return <Brain className="w-4 h-4" />;
  if (cat === 'fast') return <Zap className="w-4 h-4" />;
  return <Sparkles className="w-4 h-4" />;
}

const CATEGORY_ORDER: ModelCategory[] = [
  'auto',
  'reasoning',
  'fast',
  'premium',
  'personal',
];

export const ModelSelector: React.FC<ModelSelectorProps> = ({
  models,
  selectedModelId,
  onSelect,
}) => {
  const { lang } = useI18n();
  const isFa = lang === 'fa';
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const selected = models.find((m) => m.id === selectedModelId) || models[0];

  const categoryLabels: Record<ModelCategory, string> = {
    auto: isFa ? 'انتخاب هوشمند خودکار' : 'Smart Auto-Router',
    reasoning: isFa ? 'پرچم‌دار و استدلال عمیق' : 'Flagship & Deep Reasoning',
    fast: isFa ? 'سریع و روزمره' : 'Everyday & Fast',
    writing: isFa ? 'سریع و روزمره' : 'Everyday & Fast',
    premium: isFa ? 'مدل‌های حرفه‌ای' : 'Premium Models',
    personal: isFa ? 'مدل‌های شخصی من' : 'My Personal Models',
  };

  const grouped = useMemo(() => {
    const map = new Map<ModelCategory, ModelOption[]>();
    for (const cat of CATEGORY_ORDER) map.set(cat, []);
    const sorted = [...models].sort((a, b) => (a.sortOrder ?? 99) - (b.sortOrder ?? 99));
    for (const m of sorted) {
      const cat = inferCategory(m);
      map.get(cat)?.push(m);
    }
    return CATEGORY_ORDER.filter((cat) => (map.get(cat)?.length || 0) > 0).map((cat) => ({
      cat,
      items: map.get(cat)!,
    }));
  }, [models]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        // Ignore clicks inside the portaled mobile bottom sheet
        const target = e.target as HTMLElement | null;
        if (target?.closest('[data-model-sheet="true"]')) return;
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  if (!selected) return null;

  const renderModelList = () => (
    <div className="space-y-3">
      {grouped.map(({ cat, items }) => (
        <div key={cat} className="space-y-1">
          <div className="px-2.5 pt-1 text-[10px] font-bold uppercase tracking-wider text-[var(--text-secondary)]">
            {categoryLabels[cat]}
          </div>
          {items.map((model) => {
            const isSelected = model.id === selected.id;
            return (
              <button
                key={model.id}
                type="button"
                onClick={() => {
                  onSelect(model.id);
                  setOpen(false);
                }}
                className={`w-full text-start flex items-start gap-3 p-3 sm:p-2.5 rounded-2xl sm:rounded-xl active:scale-[0.99] transition-all cursor-pointer ${
                  isSelected
                    ? 'bg-[var(--bg-elevated)] ring-1 ring-[var(--accent)]/35'
                    : 'hover:bg-[var(--bg-elevated)]/70 active:bg-[var(--bg-elevated)]'
                }`}
              >
                <div
                  className={`mt-0.5 p-2 rounded-xl sm:rounded-lg shrink-0 ${
                    isSelected
                      ? 'bg-[var(--accent)] text-white'
                      : 'bg-[var(--bg-canvas)] text-[var(--text-secondary)] border border-[var(--border-subtle)]'
                  }`}
                >
                  {getModelIcon(model)}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-semibold text-[var(--text-primary)] truncate">
                      {cleanModelName(model.friendlyName)}
                    </span>
                    <span
                      className={`text-[10px] font-medium px-2 py-0.5 rounded-full ${
                        model.isPersonal
                          ? 'bg-sky-500/15 text-sky-700 dark:text-sky-400'
                          : model.tier === 'free'
                            ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                            : 'bg-amber-500/15 text-amber-700 dark:text-amber-400'
                      }`}
                    >
                      {cleanBadge(model.badge)}
                    </span>
                  </div>
                  <p className="text-xs text-[var(--text-secondary)] mt-0.5 leading-snug">
                    {model.description}
                  </p>
                </div>
                {isSelected && (
                  <Check className="w-4 h-4 text-[var(--accent)] shrink-0 mt-1" />
                )}
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );

  return (
    <div ref={containerRef} className="relative min-w-0">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="inline-flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-3 py-1.5 min-h-[38px] rounded-2xl sm:rounded-xl bg-[var(--bg-surface)] hover:bg-[var(--bg-elevated)] active:scale-[0.98] border border-[var(--border-subtle)] text-[13px] sm:text-sm font-medium text-[var(--text-primary)] transition-all shadow-2xs cursor-pointer max-w-full"
        aria-haspopup="listbox"
        aria-expanded={open}
      >
        <span className="text-[var(--accent)] shrink-0">{getModelIcon(selected)}</span>
        <span className="truncate max-w-[135px] sm:max-w-[200px]">
          {cleanModelName(selected.friendlyName)}
        </span>
        <span className="hidden md:inline-block text-[11px] font-medium px-2 py-0.5 rounded-full bg-[var(--bg-elevated)] text-[var(--text-secondary)] shrink-0">
          {cleanBadge(selected.badge)}
        </span>
        <ChevronDown
          className={`w-4 h-4 text-[var(--text-secondary)] shrink-0 transition-transform ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      {/* Mobile Native Bottom Sheet (< sm) — Portaled to document.body so header stacking/blur NEVER clips it! */}
      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            data-model-sheet="true"
            className="fixed inset-0 z-[100] sm:hidden flex flex-col justify-end"
          >
            <div
              className="fixed inset-0 bg-black/55 animate-fade-in"
              onClick={() => setOpen(false)}
            />
            <div className="relative z-10 rounded-t-3xl bg-[var(--bg-surface)] border-t border-[var(--border-subtle)] shadow-2xl max-h-[82dvh] flex flex-col animate-sheet-up pb-safe">
              <div className="w-10 h-1 rounded-full bg-[var(--border-subtle)] mx-auto mt-2.5 mb-1 shrink-0" />
              <div className="flex items-center justify-between px-4 py-2.5 border-b border-[var(--border-subtle)] shrink-0">
                <span className="text-sm font-semibold text-[var(--text-primary)]">
                  {isFa ? 'انتخاب مدل هوش مصنوعی' : 'Choose AI Model'}
                </span>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="w-8 h-8 rounded-full bg-[var(--bg-elevated)] text-[var(--text-secondary)] flex items-center justify-center cursor-pointer"
                  aria-label="Close"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="flex-1 overflow-y-auto scroll-touch p-3">{renderModelList()}</div>
            </div>
          </div>,
          document.body
        )}

      {/* Desktop Dropdown Popover (sm+) */}
      {open && (
        <div className="hidden sm:block absolute start-0 mt-2 w-[380px] sm:w-[400px] rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-xl p-2 z-50">
          <div className="max-h-[70vh] overflow-y-auto pe-0.5">{renderModelList()}</div>
        </div>
      )}
    </div>
  );
};
