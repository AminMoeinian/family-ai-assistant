import React, { useState } from 'react';
import { Check, Pencil, Plus, Sparkles, Trash2, X } from 'lucide-react';
import type { HearthSkill } from '../lib/skills';

interface SkillsModalProps {
  lang: 'en' | 'fa';
  skills: HearthSkill[];
  activeSkillId: string | null;
  onSelectSkill: (skillId: string | null) => void;
  onSaveCustomSkill: (skill: HearthSkill) => void;
  onDeleteCustomSkill: (skillId: string) => void;
  onClose: () => void;
}

const EMOJI_CHOICES = ['⚡', '🧠', '📝', '💼', '🔬', '🎨', '🍳', '⚖️', '🏋️', '📚', '💻', '🌟'];

export const SkillsModal: React.FC<SkillsModalProps> = ({
  lang,
  skills,
  activeSkillId,
  onSelectSkill,
  onSaveCustomSkill,
  onDeleteCustomSkill,
  onClose,
}) => {
  const isFa = lang === 'fa';
  const [editing, setEditing] = useState<HearthSkill | null>(null);
  const [name, setName] = useState('');
  const [desc, setDesc] = useState('');
  const [emoji, setEmoji] = useState('⚡');
  const [instructions, setInstructions] = useState('');

  const openCreate = () => {
    setEditing({
      id: `custom-${Date.now().toString(36)}`,
      nameEn: '',
      nameFa: '',
      descEn: '',
      descFa: '',
      emoji: '⚡',
      instructions: '',
      isBuiltIn: false,
    });
    setName('');
    setDesc('');
    setEmoji('⚡');
    setInstructions('');
  };

  const openEdit = (s: HearthSkill) => {
    setEditing(s);
    setName(isFa ? s.nameFa || s.nameEn : s.nameEn || s.nameFa);
    setDesc(isFa ? s.descFa || s.descEn : s.descEn || s.descFa);
    setEmoji(s.emoji || '⚡');
    setInstructions(s.instructions);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing || !name.trim() || !instructions.trim()) return;
    const saved: HearthSkill = {
      id: editing.isBuiltIn ? `custom-${Date.now().toString(36)}` : editing.id,
      nameEn: name.trim().slice(0, 60),
      nameFa: name.trim().slice(0, 60),
      descEn: desc.trim().slice(0, 140) || 'Custom Skill',
      descFa: desc.trim().slice(0, 140) || 'مهارت سفارشی',
      emoji,
      instructions: instructions.trim().slice(0, 4000),
      isBuiltIn: false,
    };
    onSaveCustomSkill(saved);
    onSelectSkill(saved.id);
    setEditing(null);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        dir={isFa ? 'rtl' : 'ltr'}
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-xl max-h-[86vh] flex flex-col rounded-t-3xl sm:rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center">
              <Sparkles className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                {isFa ? 'مهارت‌ها (Skills)' : 'AI Skills'}
              </h2>
              <p className="text-[11px] text-[var(--text-secondary)]">
                {isFa
                  ? 'یک مهارت تخصصی فعال کن یا مهارت دلخواه خودت را بساز'
                  : 'Activate a specialized skill or create your own reusable instructions'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3">
          {editing ? (
            <form onSubmit={handleSubmit} className="space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                  {isFa ? 'آیکون' : 'Icon'}
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {EMOJI_CHOICES.map((em) => (
                    <button
                      key={em}
                      type="button"
                      onClick={() => setEmoji(em)}
                      className={`w-8 h-8 rounded-lg text-base flex items-center justify-center border cursor-pointer ${
                        emoji === em
                          ? 'bg-[var(--accent-soft)] border-[var(--accent)]'
                          : 'bg-[var(--bg-canvas)] border-[var(--border-subtle)]'
                      }`}
                    >
                      {em}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                  {isFa ? 'نام مهارت' : 'Skill Name'}
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={isFa ? 'مثلاً: مربی زبان انگلیسی یا بررسی قرارداد' : 'e.g. Contract Reviewer'}
                  className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]/25"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                  {isFa ? 'توضیح کوتاه (اختیاری)' : 'Short Description (optional)'}
                </label>
                <input
                  type="text"
                  value={desc}
                  onChange={(e) => setDesc(e.target.value)}
                  placeholder={isFa ? 'یک خط توضیح درباره کارکرد این مهارت' : 'One-line summary'}
                  className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]/25"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                  {isFa ? 'دستورالعمل مهارت (Prompt)' : 'Skill Instructions'}
                </label>
                <textarea
                  required
                  rows={5}
                  value={instructions}
                  onChange={(e) => setInstructions(e.target.value)}
                  placeholder={
                    isFa
                      ? 'بگو هوش مصنوعی وقتی این مهارت فعاله دقیقاً چطور رفتار کنه و چه خروجی بده…'
                      : 'Tell the AI exactly how to behave, format answers, or apply rules when this skill is active…'
                  }
                  className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]/25 resize-y"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setEditing(null)}
                  className="px-3.5 py-2 rounded-xl text-xs font-medium bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  {isFa ? 'انصراف' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl text-xs font-semibold bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white cursor-pointer"
                >
                  {isFa ? 'ذخیره و فعال‌سازی' : 'Save & Activate'}
                </button>
              </div>
            </form>
          ) : (
            <>
              <div className="flex items-center justify-between gap-2">
                {activeSkillId ? (
                  <button
                    type="button"
                    onClick={() => {
                      onSelectSkill(null);
                      onClose();
                    }}
                    className="text-xs font-medium text-[var(--accent)] hover:underline cursor-pointer"
                  >
                    {isFa ? 'غیرفعال کردن مهارت فعلی (حالت عادی)' : 'Deactivate current skill'}
                  </button>
                ) : (
                  <span className="text-xs text-[var(--text-secondary)]">
                    {isFa ? 'حالت عادی فعاله' : 'Default assistant mode active'}
                  </span>
                )}
                <button
                  type="button"
                  onClick={openCreate}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{isFa ? 'ساخت مهارت جدید' : 'New Skill'}</span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {skills.map((s) => {
                  const isActive = s.id === activeSkillId;
                  return (
                    <div
                      key={s.id}
                      className={`p-3.5 rounded-2xl border transition-all flex flex-col justify-between gap-2.5 ${
                        isActive
                          ? 'bg-[var(--accent-soft)]/70 border-[var(--accent)] shadow-xs'
                          : 'bg-[var(--bg-canvas)] border-[var(--border-subtle)] hover:border-[var(--accent)]/40'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          onSelectSkill(isActive ? null : s.id);
                          onClose();
                        }}
                        className="text-start cursor-pointer"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
                            <span>{s.emoji}</span>
                            <span className="truncate">{isFa ? s.nameFa : s.nameEn}</span>
                          </span>
                          {isActive && <Check className="w-4 h-4 text-[var(--accent)] shrink-0" />}
                        </div>
                        <p className="mt-1 text-[11px] leading-relaxed text-[var(--text-secondary)] line-clamp-2">
                          {isFa ? s.descFa : s.descEn}
                        </p>
                      </button>

                      <div className="flex items-center justify-between pt-1 border-t border-[var(--border-subtle)]/60">
                        <span className="text-[10px] text-[var(--text-secondary)]">
                          {s.isBuiltIn
                            ? isFa
                              ? 'آماده'
                              : 'Built-in'
                            : isFa
                              ? 'سفارشی'
                              : 'Custom'}
                        </span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEdit(s)}
                            className="p-1 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] cursor-pointer"
                            title={s.isBuiltIn ? (isFa ? 'شخصی‌سازی' : 'Customize copy') : isFa ? 'ویرایش' : 'Edit'}
                          >
                            <Pencil className="w-3 h-3" />
                          </button>
                          {!s.isBuiltIn && (
                            <button
                              type="button"
                              onClick={() => onDeleteCustomSkill(s.id)}
                              className="p-1 rounded-lg text-[var(--text-secondary)] hover:text-red-500 hover:bg-red-500/10 cursor-pointer"
                              title={isFa ? 'حذف' : 'Delete'}
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
