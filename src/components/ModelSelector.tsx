import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, Sparkles, Zap, Brain, Feather, Check } from 'lucide-react';
import type { ModelOption } from '../types';

interface ModelSelectorProps {
  models: ModelOption[];
  selectedModelId: string;
  onSelect: (modelId: string) => void;
}

function getModelIcon(model: ModelOption) {
  const lower = `${model.friendlyName} ${model.badge}`.toLowerCase();
  if (lower.includes('reason') || lower.includes('smart')) return <Brain className="w-4 h-4" />;
  if (lower.includes('creative') || lower.includes('writ')) return <Feather className="w-4 h-4" />;
  if (lower.includes('fast') || lower.includes('lightning') || lower.includes('instant'))
    return <Zap className="w-4 h-4" />;
  return <Sparkles className="w-4 h-4" />;
}

export const ModelSelector: React.FC<ModelSelectorProps> = ({
  models,
  selectedModelId,
  onSelect,
}) => {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const selected = models.find((m) => m.id === selectedModelId) || models[0];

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
        <div className="absolute left-0 mt-2 w-80 sm:w-96 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-lg p-1.5 z-50">
          <div className="px-3 py-2 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
            Choose Assistant Style
          </div>
          <div className="max-h-80 overflow-y-auto space-y-0.5">
            {models.map((model) => {
              const isSelected = model.id === selected.id;
              return (
                <button
                  key={model.id}
                  type="button"
                  onClick={() => {
                    onSelect(model.id);
                    setOpen(false);
                  }}
                  className={`w-full text-left flex items-start gap-3 p-2.5 rounded-xl transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-[var(--bg-elevated)]'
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
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-[var(--text-primary)] truncate">
                        {model.friendlyName}
                      </span>
                      <span
                        className={`text-[10px] font-medium px-2 py-0.5 rounded-full ${
                          model.tier === 'free'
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
        </div>
      )}
    </div>
  );
};
