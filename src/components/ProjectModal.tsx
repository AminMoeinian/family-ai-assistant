import React, { useRef, useState } from 'react';
import {
  X,
  Folder,
  FolderKanban,
  Upload,
  FileText,
  Trash2,
  Loader2,
  AlertCircle,
} from 'lucide-react';
import type { ContextFile, ProjectItem } from '../types';
import { extractTextFromFile } from '../lib/fileParser';

interface ProjectModalProps {
  project?: ProjectItem | null;
  onClose: () => void;
  onSave: (data: {
    id?: string;
    name: string;
    description: string;
    color: string;
    type: 'folder' | 'project';
    systemInstructions: string;
    contextFiles: ContextFile[];
  }) => Promise<void>;
  onDelete?: (projectId: string) => Promise<void>;
}

const COLOR_SWATCHES = [
  '#c25e3e',
  '#b45309',
  '#0f766e',
  '#2563eb',
  '#4f46e5',
  '#be123c',
  '#57534e',
];

const ISOLATED_MEMORY_TAG = '[ISOLATED_AGENT_MEMORY]';

const AGENT_PRESETS = [
  {
    name: 'Code & Security Auditor',
    color: '#2563eb',
    description: 'Two-stage adversarial code review & security auditor (Cloudflare style)',
    instructions:
      'You are a rigorous senior software engineer and security auditor. Always verify trust boundaries, edge cases, and try to disprove candidate bugs before reporting them. Classify security findings as Confirmed, Needs Validation, or Rejected.',
  },
  {
    name: 'Research & Graphify Analyst',
    color: '#0f766e',
    description: 'Turns papers, notes & PDFs into structured insights and interactive Knowledge Graphs',
    instructions:
      'You are an expert research analyst. Synthesize complex documents clearly and proactively use ```graphify JSON knowledge graphs (nodes + edges) whenever mapping relationships helps understanding.',
  },
  {
    name: 'Persian ↔ English Writing Coach',
    color: '#c25e3e',
    description: 'Natural translation, polished emails, and tone refinement',
    instructions:
      'You are a warm bilingual Persian and English editor. Translate naturally without robotic phrasing, preserve nuance and cultural tone, and offer concise polished drafts.',
  },
  {
    name: 'Family Planner & Study Tutor',
    color: '#b45309',
    description: 'Trips, healthy meals, schedules & patient step-by-step tutoring',
    instructions:
      'You are a warm, practical family planner and patient tutor. Give clear, realistic, well-organized plans and explain difficult concepts with everyday analogies.',
  },
];

export const ProjectModal: React.FC<ProjectModalProps> = ({
  project,
  onClose,
  onSave,
  onDelete,
}) => {
  const rawInstr = project?.systemInstructions || '';
  const initialIsolated = rawInstr.includes(ISOLATED_MEMORY_TAG);
  const cleanedInitialInstr = rawInstr.replace(ISOLATED_MEMORY_TAG, '').trim();

  const [type, setType] = useState<'folder' | 'project'>(project?.type || 'project');
  const [name, setName] = useState(project?.name || '');
  const [description, setDescription] = useState(project?.description || '');
  const [color, setColor] = useState(project?.color || COLOR_SWATCHES[0]);
  const [systemInstructions, setSystemInstructions] = useState(cleanedInitialInstr);
  const [isolateMemory, setIsolateMemory] = useState(initialIsolated);
  const [contextFiles, setContextFiles] = useState<ContextFile[]>(
    project?.contextFiles || []
  );
  const [parsing, setParsing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFilesSelected = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setError(null);
    setParsing(true);
    try {
      const added: ContextFile[] = [];
      for (const file of Array.from(files)) {
        if (contextFiles.length + added.length >= 10) {
          setError('Maximum 10 reference files per project.');
          break;
        }
        const content = await extractTextFromFile(file);
        added.push({
          id: crypto.randomUUID(),
          name: file.name,
          size: file.size,
          content,
          addedAt: Date.now(),
        });
      }
      setContextFiles((prev) => [...prev, ...added]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not read uploaded file.');
    } finally {
      setParsing(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    setError(null);
    try {
      const finalInstructions =
        type === 'project'
          ? isolateMemory
            ? `${ISOLATED_MEMORY_TAG}\n${systemInstructions.trim()}`.trim()
            : systemInstructions.trim()
          : '';
      await onSave({
        id: project?.id,
        name: name.trim(),
        description: description.trim(),
        color,
        type,
        systemInstructions: finalInstructions.slice(0, 8000),
        contextFiles: type === 'project' ? contextFiles : [],
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/50 backdrop-blur-[2px]">
      <div className="w-full sm:max-w-xl max-h-[92dvh] sm:max-h-[90vh] flex flex-col rounded-t-3xl sm:rounded-2xl bg-[var(--bg-surface)] border-t sm:border border-[var(--border-subtle)] shadow-2xl overflow-hidden animate-sheet-up sm:animate-none pb-safe">
        <div className="w-10 h-1 rounded-full bg-[var(--border-subtle)] mx-auto mt-2.5 sm:hidden shrink-0" />
        {/* Header */}
        <div className="flex items-center justify-between px-4 sm:px-6 py-3.5 sm:py-4 border-b border-[var(--border-subtle)]">
          <h2 className="text-base font-semibold text-[var(--text-primary)]">
            {project ? 'Edit' : 'New'} {type === 'project' ? 'Project' : 'Folder'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-5">
          {error && (
            <div className="flex items-start gap-2 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 p-3 text-xs text-red-700 dark:text-red-300">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* Type Switcher */}
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => setType('project')}
              className={`flex items-center gap-2.5 p-3 rounded-xl border text-left transition-all cursor-pointer ${
                type === 'project'
                  ? 'border-[var(--accent)] bg-[var(--accent)]/8'
                  : 'border-[var(--border-subtle)] hover:bg-[var(--bg-elevated)]'
              }`}
            >
              <FolderKanban className="w-5 h-5 text-[var(--accent)] shrink-0" />
              <div>
                <div className="text-sm font-medium text-[var(--text-primary)]">Project</div>
                <div className="text-[11px] text-[var(--text-secondary)]">
                  Custom instructions + PDF/text files
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setType('folder')}
              className={`flex items-center gap-2.5 p-3 rounded-xl border text-left transition-all cursor-pointer ${
                type === 'folder'
                  ? 'border-[var(--accent)] bg-[var(--accent)]/8'
                  : 'border-[var(--border-subtle)] hover:bg-[var(--bg-elevated)]'
              }`}
            >
              <Folder className="w-5 h-5 text-[var(--accent)] shrink-0" />
              <div>
                <div className="text-sm font-medium text-[var(--text-primary)]">Folder</div>
                <div className="text-[11px] text-[var(--text-secondary)]">
                  Simple chat organization
                </div>
              </div>
            </button>
          </div>

          {/* Name & Color */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                Name
              </label>
              <input
                type="text"
                required
                maxLength={100}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={type === 'project' ? 'e.g. Summer Italy Trip' : 'e.g. Recipes'}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]/30 focus:border-[var(--accent)]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                Color Tag
              </label>
              <div className="flex items-center gap-1.5 h-[42px]">
                {COLOR_SWATCHES.map((swatch) => (
                  <button
                    key={swatch}
                    type="button"
                    onClick={() => setColor(swatch)}
                    className={`w-6 h-6 rounded-full transition-transform cursor-pointer ${
                      color === swatch ? 'scale-115 ring-2 ring-offset-2 ring-[var(--text-primary)] dark:ring-offset-stone-900' : 'opacity-80 hover:opacity-100'
                    }`}
                    style={{ backgroundColor: swatch }}
                    aria-label={`Select color ${swatch}`}
                  />
                ))}
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
              Short Description (optional)
            </label>
            <input
              type="text"
              maxLength={500}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="What is this space for?"
              className="w-full px-3.5 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]/30 focus:border-[var(--accent)]"
            />
          </div>

          {type === 'project' && (
            <>
              {/* MausBot-style 1-Click Custom Agent Presets */}
              {!project && (
                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-[var(--text-secondary)]">
                    Quick Agent Templates (Optional · 1-Click)
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {AGENT_PRESETS.map((preset) => (
                      <button
                        key={preset.name}
                        type="button"
                        onClick={() => {
                          setName(preset.name);
                          setDescription(preset.description);
                          setColor(preset.color);
                          setSystemInstructions(preset.instructions);
                        }}
                        className="px-2.5 py-1.5 rounded-xl bg-[var(--bg-elevated)] hover:bg-[var(--accent)]/12 border border-[var(--border-subtle)] text-[11px] font-medium text-[var(--text-primary)] cursor-pointer transition-colors"
                      >
                        + {preset.name}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* MausBot-style Isolated Memory Toggle */}
              <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-[var(--bg-elevated)]/80 border border-[var(--border-subtle)]">
                <div>
                  <div className="text-xs font-semibold text-[var(--text-primary)]">
                    Isolated Agent Memory (Separate Context)
                  </div>
                  <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                    When ON, this project/agent uses ONLY its own instructions &amp; files without mixing with your general personal memories.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={isolateMemory}
                  onClick={() => setIsolateMemory((v) => !v)}
                  className={`relative inline-flex h-6 w-11 shrink-0 rounded-full transition-colors cursor-pointer ${
                    isolateMemory ? 'bg-[var(--accent)]' : 'bg-stone-400/50'
                  }`}
                >
                  <span
                    className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform mt-0.5 ${
                      isolateMemory ? 'translate-x-5.5' : 'translate-x-0.5'
                    }`}
                  />
                </button>
              </div>

              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                  Custom Instructions
                </label>
                <textarea
                  rows={4}
                  maxLength={8000}
                  value={systemInstructions}
                  onChange={(e) => setSystemInstructions(e.target.value)}
                  placeholder="Tell the assistant how to behave in this project (e.g., 'Always reply in simple English and suggest vegetarian options for our family of 4.')"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]/30 focus:border-[var(--accent)] resize-y"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-xs font-medium text-[var(--text-secondary)]">
                    Reference Files (PDF, TXT, MD, CSV, JSON)
                  </label>
                  <span className="text-[11px] text-[var(--text-secondary)]">
                    {contextFiles.length} / 10 files
                  </span>
                </div>

                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept=".pdf,.txt,.md,.csv,.json"
                  onChange={(e) => handleFilesSelected(e.target.files)}
                  className="hidden"
                />

                <button
                  type="button"
                  disabled={parsing || contextFiles.length >= 10}
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full flex items-center justify-center gap-2 py-3 px-4 rounded-xl border border-dashed border-[var(--border-subtle)] hover:border-[var(--accent)] bg-[var(--bg-canvas)] text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer disabled:opacity-50"
                >
                  {parsing ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin text-[var(--accent)]" />
                      Extracting text from file...
                    </>
                  ) : (
                    <>
                      <Upload className="w-4 h-4 text-[var(--accent)]" />
                      Upload PDF or Text Documents
                    </>
                  )}
                </button>

                {contextFiles.length > 0 && (
                  <div className="mt-3 space-y-2">
                    {contextFiles.map((file) => (
                      <div
                        key={file.id}
                        className="flex items-center justify-between gap-3 px-3 py-2 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-xs"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <FileText className="w-4 h-4 text-[var(--accent)] shrink-0" />
                          <span className="font-medium text-[var(--text-primary)] truncate">
                            {file.name}
                          </span>
                          <span className="text-[var(--text-secondary)] shrink-0">
                            ({Math.max(1, Math.round(file.content.length / 1000))}k chars)
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setContextFiles((prev) => prev.filter((f) => f.id !== file.id))
                          }
                          className="p-1 rounded-lg text-[var(--text-secondary)] hover:text-red-500 cursor-pointer"
                          title="Remove file"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}

          {/* Footer Buttons */}
          <div className="flex items-center justify-between pt-3 border-t border-[var(--border-subtle)]">
            {project && onDelete ? (
              <button
                type="button"
                onClick={async () => {
                  if (confirm(`Delete "${project.name}"? Chats inside will remain in your history.`)) {
                    await onDelete(project.id);
                    onClose();
                  }
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Delete
              </button>
            ) : (
              <div />
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving || !name.trim()}
                className="px-4 py-2 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-medium transition-colors disabled:opacity-50 cursor-pointer"
              >
                {saving ? 'Saving...' : project ? 'Save Changes' : 'Create'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
