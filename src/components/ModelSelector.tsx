import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  Sparkles,
  Zap,
  Brain,
  Feather,
  Check,
  Crown,
  KeyRound,
  Wand2,
} from 'lucide-react';
import type { ModelCategory, ModelOption } from '../types';
import { useI18n } from '../i18n';

interface ModelSelectorProps {
  models: ModelOption[];
  selectedModelId: string;
  onSelect: (modelId: string) => void;
}

function inferCategory(model: ModelOption): ModelCategory {
  if (model.isPersonal) return 'personal';
  if (model.category) return model.category;
  if (model.provider === 'auto' || model.id === 'auto-smart') return 'auto';
  if (model.tier === 'paid') return 'premium';
  const lower = `${model.friendlyName} ${model.badge}`.toLowerCase();
  if (lower.includes('reason') || lower.includes('flagship') || lower.includes('coding')) {
    return 'reasoning';
  }
  if (lower.includes('writ') || lower.includes('summary')) return 'writing';
  return 'fast';
}

function getModelIcon(model: ModelOption) {
  const cat = inferCategory(model);
  if (cat === 'auto') return <Wand2 className="w-4 h-4" />;
  if (cat === 'personal') return <KeyRound className="w-4 h-4" />;
  if (cat === 'premium') return <Crown className="w-4 h-4" />;
  if (cat === 'reasoning') return <Brain className="w-4 h-4" />;
  if (cat === 'writing') return <Feather className="w-4 h-4" />;
  if (cat === 'fast') return <Zap className="w-4 h-4" />;
  return <Sparkles className="w-4 h-4" />;
}

const CATEGORY_ORDER: ModelCategory[] = [
  'auto',
  'fast',
  'reasoning',
  'writing',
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
    fast: isFa ? 'سریع و روزمره (رایگان)' : 'Everyday & Fast (Free)',
    reasoning: isFa ? 'استدلال عمیق و کدنویسی (رایگان)' : 'Reasoning & Coding (Free)',
    writing: isFa ? 'نگارش و ترجمه (رایگان)' : 'Writing & Multilingual (Free)',
    premium: isFa ? 'مدل‌های حرفه‌ای (پولی)' : 'Premium Models (Paid)',
    personal: isFa ? 'مدل‌های شخصی من' : 'My Personal Models',
  };

  const grouped = useMemo(() => {
    const map = new Map<ModelCategory, ModelOption[]>();
    for (const cat of CATEGORY_ORDER) map.set(cat, []);
    for (const m of models) {
      const cat = inferCategory(m);
      map.get(cat)!.push(m);
    }
    return CATEGORY_ORDER.filter((cat) => (map.get(cat)?.length || 0) > 0).map((cat) => ({
      cat,
      items: map.get(cat)!,
    }));
  }, [models]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  if (!selected) return null;

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[var(--bg-surface)] hover:bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-sm font-medium text-[var(--text-primary)] transition-colors shadow-2xs cursor-pointer"
        aria-haspopup="listbox"
        aria-expanded={open}
      >
        <span className="text-[var(--accent)]">{getModelIcon(selected)}</span>
        <span className="truncate max-w-[140px] sm:max-w-[200px]">{selected.friendlyName}</span>
        <span className="hidden sm:inline-block text-[11px] font-medium px-2 py-0.5 rounded-full bg-[var(--bg-elevated)] text-[var(--text-secondary)]">
          {selected.badge}
        </span>
        <ChevronDown
          className={`w-4 h-4 text-[var(--text-secondary)] transition-transform ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      {open && (
        <div className="absolute start-0 mt-2 w-80 sm:w-[400px] rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-xl p-2 z-50">
          <div className="max-h-[70vh] overflow-y-auto space-y-3 pe-0.5">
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
                      className={`w-full text-start flex items-start gap-3 p-2.5 rounded-xl transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-[var(--bg-elevated)] ring-1 ring-[var(--accent)]/30'
                          : 'hover:bg-[var(--bg-elevated)]/70'
                      }`}
                    >
                      <div
                        className={`mt-0.5 p-2 rounded-lg shrink-0 ${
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
                            {model.friendlyName}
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
                            {model.badge}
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
        </div>
      )}
    </div>
  );
};
