import type {
  ChatAttachment,
  ModelOption,
  SharedProvidersConfig,
  ThinkingEffort,
  UserAiSettings,
  UserMemory,
  UserProfile,
} from '../types';
import { streamChatCompletion } from './api';
import type { SlideItem, WorkspaceFile } from './localWorkspace';

export type DeliverableType = 'doc' | 'slides' | 'sheet' | 'html';

export interface CoworkStep {
  id: string;
  title: string;
  deliverableType: DeliverableType | 'none';
  deliverableTitle?: string;
  status: 'pending' | 'running' | 'done' | 'error';
  outputSummary?: string;
  error?: string;
}

export interface CoworkDeliverable {
  id: string;
  type: DeliverableType;
  title: string;
  content: string; // Markdown for doc, JSON string for slides, CSV for sheet, HTML for html
  slides?: SlideItem[];
  updatedAt: number;
}

export interface CoworkRunContext {
  model: ModelOption;
  thinkingEffort: ThinkingEffort;
  enableWebSearch: boolean;
  profile: UserProfile;
  memories: UserMemory[];
  sharedProviders: SharedProvidersConfig;
  userAiSettings: UserAiSettings;
  workspaceFiles: WorkspaceFile[];
  signal?: AbortSignal;
}

function buildImageAttachments(files: WorkspaceFile[]): ChatAttachment[] {
  return files
    .filter((f) => f.kind === 'image' && f.dataUrl)
    .slice(0, 8)
    .map((f) => ({
      id: f.id,
      kind: 'image' as const,
      name: f.name,
      mimeType: f.mimeType || 'image/jpeg',
      size: f.size,
      dataUrl: f.dataUrl,
    }));
}

function buildFilesContext(files: WorkspaceFile[]): string {
  if (files.length === 0) return '';
  const manifest = files.find((f) => f.id.startsWith('dir-manifest-'));
  const images = files.filter((f) => f.kind === 'image' && f.dataUrl).slice(0, 8);
  const regular = files
    .filter((f) => !f.id.startsWith('dir-manifest-') && f.kind !== 'image')
    .slice(0, 35);
  const perFileBudget = Math.max(2000, Math.min(12000, Math.floor(80000 / Math.max(1, regular.length))));

  const sections: string[] = [
    '### Connected Local Folder & Workspace Files (FULL ACCESS GRANTED)',
    'IMPORTANT: You HAVE direct access to the connected folder tree, extracted file contents, AND all attached visual images below. Always inspect, analyze visually, and cite exact file paths and real details from these files and images. NEVER claim you cannot read or see the files/images!',
  ];
  if (manifest) {
    sections.push(`--- ${manifest.name} ---\n${manifest.content.slice(0, 12000)}`);
  }
  if (images.length > 0) {
    sections.push(
      '### Attached Images (Directly Visible in This Request — in exact attachment order)\n' +
        images.map((img, i) => `- Image #${i + 1}: ${img.name}`).join('\n')
    );
  }
  for (const f of regular) {
    sections.push(`--- File: ${f.name} ---\n${f.content.slice(0, perFileBudget)}`);
  }
  return sections.join('\n\n');
}

/**
 * Phase 1: Ask the model to break the user's goal into a crisp 3-5 step Cowork execution plan.
 */
export async function generateCoworkPlan(
  goal: string,
  ctx: CoworkRunContext
): Promise<{ summary: string; steps: CoworkStep[] }> {
  const filesBlock = buildFilesContext(ctx.workspaceFiles);
  const prompt = `You are Hearth Cowork, an autonomous multi-step AI coworker (like Claude Cowork).
Break the user's goal into 3 to 5 clear, actionable steps. Decide which steps should produce concrete deliverables:
- "doc": formatted report, brief, guide, letter, or plan (Markdown)
- "slides": presentation slide deck
- "sheet": structured CSV spreadsheet / budget / tracker
- "html": interactive visual tool, planner, chart, or web page
- "none": research, analysis, or synthesis step that feeds later steps

Respond in the SAME language as the user's goal (Persian if Persian, English if English).
Return ONLY valid JSON with this exact schema (no extra commentary):
{
  "summary": "1-sentence overview of the plan",
  "steps": [
    {
      "title": "Short imperative step title",
      "deliverableType": "none|doc|slides|sheet|html",
      "deliverableTitle": "Title of the deliverable if deliverableType != none"
    }
  ]
}

${filesBlock}

User Goal: ${goal}`;

  const res = await streamChatCompletion({
    model: ctx.model,
    messages: [{ role: 'user', content: prompt, attachments: buildImageAttachments(ctx.workspaceFiles) }],
    thinkingEffort: ctx.thinkingEffort,
    enableWebSearch: ctx.enableWebSearch,
    webSearchMode: ctx.enableWebSearch ? 'on' : 'off',
    profile: ctx.profile,
    memories: ctx.memories,
    sharedProviders: ctx.sharedProviders,
    userAiSettings: ctx.userAiSettings,
    signal: ctx.signal,
    onToken: () => {},
  });

  const match = res.text.match(/\{[\s\S]*\}/);
  if (match) {
    try {
      const parsed = JSON.parse(match[0]) as {
        summary?: string;
        steps?: Array<{
          title?: string;
          deliverableType?: string;
          deliverableTitle?: string;
        }>;
      };
      const validTypes = new Set(['none', 'doc', 'slides', 'sheet', 'html']);
      const steps: CoworkStep[] = (parsed.steps || [])
        .slice(0, 6)
        .map((s, idx) => ({
          id: `step-${idx + 1}`,
          title: String(s.title || `Step ${idx + 1}`).slice(0, 120),
          deliverableType: validTypes.has(String(s.deliverableType))
            ? (s.deliverableType as CoworkStep['deliverableType'])
            : 'none',
          deliverableTitle: s.deliverableTitle ? String(s.deliverableTitle).slice(0, 100) : undefined,
          status: 'pending',
        }));
      if (steps.length > 0) {
        return {
          summary: String(parsed.summary || goal).slice(0, 240),
          steps,
        };
      }
    } catch {
      // fall through to clean default plan
    }
  }

  return {
    summary: goal.slice(0, 200),
    steps: [
      { id: 'step-1', title: 'Analyze requirements & gather key points', deliverableType: 'none', status: 'pending' },
      {
        id: 'step-2',
        title: 'Draft complete structured document',
        deliverableType: 'doc',
        deliverableTitle: 'Cowork Deliverable',
        status: 'pending',
      },
    ],
  };
}

export function parseSlidesFromText(raw: string, fallbackTitle: string): SlideItem[] {
  const match = raw.match(/\[[\s\S]*\]/);
  if (match) {
    try {
      const arr = JSON.parse(match[0]) as Array<{
        title?: string;
        subtitle?: string;
        bullets?: string[];
        notes?: string;
      }>;
      if (Array.isArray(arr) && arr.length > 0) {
        return arr.map((s, i) => ({
          title: String(s.title || `Slide ${i + 1}`),
          subtitle: s.subtitle ? String(s.subtitle) : undefined,
          bullets: Array.isArray(s.bullets) ? s.bullets.map(String) : [],
          notes: s.notes ? String(s.notes) : undefined,
        }));
      }
    } catch {
      // fallback below
    }
  }
  return [
    {
      title: fallbackTitle,
      bullets: raw
        .split('\n')
        .map((l) => l.replace(/^[-*•\d.)\s]+/, '').trim())
        .filter(Boolean)
        .slice(0, 6),
    },
  ];
}

function cleanCodeBlock(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/^```[a-zA-Z]*\n([\s\S]*?)\n```$/);
  return fenced ? fenced[1].trim() : trimmed;
}

/**
 * Phase 2: Execute a single Cowork step autonomously, returning text & optional deliverable.
 */
export async function executeCoworkStep(opts: {
  goal: string;
  step: CoworkStep;
  previousNotes: string;
  ctx: CoworkRunContext;
  onStream: (chunk: string) => void;
}): Promise<{ summaryText: string; deliverable?: CoworkDeliverable }> {
  const { goal, step, previousNotes, ctx, onStream } = opts;
  const filesBlock = buildFilesContext(ctx.workspaceFiles);

  let formatInstruction =
    'Produce a clear, structured analysis (bullet points) that later steps can build on.';
  if (step.deliverableType === 'doc') {
    formatInstruction =
      'Write the COMPLETE, polished, publication-ready document in clean Markdown with headings, bullet points, and tables where helpful. Do NOT wrap the whole response in a code fence.';
  } else if (step.deliverableType === 'slides') {
    formatInstruction = `Return ONLY a valid JSON array of 5 to 8 presentation slides with this exact shape:
[{"title": "Slide title", "subtitle": "optional short subtitle", "bullets": ["concise point 1", "concise point 2", "concise point 3"], "notes": "optional speaker note"}]`;
  } else if (step.deliverableType === 'sheet') {
    formatInstruction =
      'Return ONLY clean, valid CSV (comma-separated values) with a clear header row and well-structured data rows. No markdown explanation outside the CSV.';
  } else if (step.deliverableType === 'html') {
    formatInstruction =
      'Return ONLY a single self-contained, modern, responsive HTML document (<!DOCTYPE html>...) with inline CSS and JS, warm aesthetic (#faf9f6 background, #c25e3e accent), supporting Vazirmatn/RTL if Persian. No commentary outside the HTML.';
  }

  const prompt = `Overall Goal: ${goal}

Current Step to Execute: ${step.title}
${step.deliverableTitle ? `Deliverable Title: ${step.deliverableTitle}` : ''}

${filesBlock}

${previousNotes ? `### Context From Completed Steps\n${previousNotes.slice(0, 12000)}` : ''}

### Output Instructions
Reply in the same language as the Overall Goal (Persian if Persian, English if English).
${formatInstruction}`;

  const res = await streamChatCompletion({
    model: ctx.model,
    messages: [{ role: 'user', content: prompt, attachments: buildImageAttachments(ctx.workspaceFiles) }],
    thinkingEffort: ctx.thinkingEffort,
    enableWebSearch: ctx.enableWebSearch,
    webSearchMode: ctx.enableWebSearch ? 'on' : 'off',
    profile: ctx.profile,
    memories: ctx.memories,
    sharedProviders: ctx.sharedProviders,
    userAiSettings: ctx.userAiSettings,
    signal: ctx.signal,
    onToken: onStream,
  });

  if (step.deliverableType === 'none') {
    return { summaryText: res.text.trim() };
  }

  const title = step.deliverableTitle || step.title;
  const cleaned = cleanCodeBlock(res.text);
  const deliverable: CoworkDeliverable = {
    id: `del-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
    type: step.deliverableType,
    title,
    content: cleaned,
    slides: step.deliverableType === 'slides' ? parseSlidesFromText(cleaned, title) : undefined,
    updatedAt: Date.now(),
  };

  return {
    summaryText: `Created ${step.deliverableType.toUpperCase()}: "${title}"`,
    deliverable,
  };
}

/**
 * Refines an existing deliverable in-place based on a follow-up instruction.
 */
export async function refineCoworkDeliverable(opts: {
  deliverable: CoworkDeliverable;
  instruction: string;
  ctx: CoworkRunContext;
  onStream: (chunk: string) => void;
}): Promise<CoworkDeliverable> {
  const { deliverable, instruction, ctx, onStream } = opts;

  let formatRule = 'Return the complete updated Markdown document.';
  if (deliverable.type === 'slides') {
    formatRule =
      'Return ONLY the complete updated JSON array of slides: [{"title","subtitle","bullets":[],"notes"}].';
  } else if (deliverable.type === 'sheet') {
    formatRule = 'Return ONLY the complete updated valid CSV.';
  } else if (deliverable.type === 'html') {
    formatRule = 'Return ONLY the complete updated self-contained HTML document.';
  }

  const prompt = `Update the following ${deliverable.type} titled "${deliverable.title}" according to the user's request.
User request: ${instruction}

${buildFilesContext(ctx.workspaceFiles)}

${formatRule}

Current content:
${deliverable.content.slice(0, 24000)}`;

  const res = await streamChatCompletion({
    model: ctx.model,
    messages: [{ role: 'user', content: prompt, attachments: buildImageAttachments(ctx.workspaceFiles) }],
    thinkingEffort: ctx.thinkingEffort,
    enableWebSearch: ctx.enableWebSearch,
    webSearchMode: ctx.enableWebSearch ? 'on' : 'off',
    profile: ctx.profile,
    memories: ctx.memories,
    sharedProviders: ctx.sharedProviders,
    userAiSettings: ctx.userAiSettings,
    signal: ctx.signal,
    onToken: onStream,
  });

  const cleaned = cleanCodeBlock(res.text);
  return {
    ...deliverable,
    content: cleaned,
    slides:
      deliverable.type === 'slides'
        ? parseSlidesFromText(cleaned, deliverable.title)
        : undefined,
    updatedAt: Date.now(),
  };
}

/**
 * Runs a conversational follow-up prompt in Cowork with full awareness of connected folder files,
 * attached images, and existing deliverables, producing a new deliverable card.
 */
export async function runCoworkFollowUp(opts: {
  question: string;
  deliverables: CoworkDeliverable[];
  ctx: CoworkRunContext;
  onStream: (chunk: string) => void;
}): Promise<CoworkDeliverable> {
  const { question, deliverables, ctx, onStream } = opts;
  const lower = question.toLowerCase();

  let type: DeliverableType = 'doc';
  let formatInstruction =
    'Write a clear, thorough, well-structured Markdown response (with headings, bullet points, and tables where helpful).';

  if (/(excel|csv|spreadsheet|جدول|اکسل|شیت)/.test(lower) && !/(word|pdf|slide|اسلاید|ورد)/.test(lower)) {
    type = 'sheet';
    formatInstruction =
      'Return ONLY clean, valid CSV (comma-separated values) with a header row and well-structured data rows. No commentary outside the CSV.';
  } else if (/(slide|powerpoint|pptx|deck|اسلاید|پاورپوینت|ارائه)/.test(lower)) {
    type = 'slides';
    formatInstruction =
      'Return ONLY a valid JSON array of 5 to 8 slides: [{"title": "...", "subtitle": "...", "bullets": ["..."], "notes": "..."}]';
  } else if (/(html|widget|dashboard|app|وب|داشبورد|اپ)/.test(lower) && /(build|create|make|بساز|طراحی)/.test(lower)) {
    type = 'html';
    formatInstruction =
      'Return ONLY a complete self-contained HTML document (<!DOCTYPE html>...) with inline CSS/JS and RTL/Vazirmatn support if Persian.';
  }

  const prevSummary = deliverables
    .slice(-4)
    .map((d) => `--- Existing Deliverable (${d.type}): ${d.title} ---\n${d.content.slice(0, 4000)}`)
    .join('\n\n');

  const prompt = `You are Hearth Cowork continuing an active workspace session with the user.

${buildFilesContext(ctx.workspaceFiles)}

${prevSummary ? `### Previous Deliverables in This Session\n${prevSummary}` : ''}

### User's Follow-up Request
${question}

### Output Instructions
Reply in the same language as the user's request (Persian if Persian, English if English).
${formatInstruction}`;

  const res = await streamChatCompletion({
    model: ctx.model,
    messages: [{ role: 'user', content: prompt, attachments: buildImageAttachments(ctx.workspaceFiles) }],
    thinkingEffort: ctx.thinkingEffort,
    enableWebSearch: ctx.enableWebSearch,
    webSearchMode: ctx.enableWebSearch ? 'on' : 'off',
    profile: ctx.profile,
    memories: ctx.memories,
    sharedProviders: ctx.sharedProviders,
    userAiSettings: ctx.userAiSettings,
    signal: ctx.signal,
    onToken: onStream,
  });

  const cleaned = cleanCodeBlock(res.text);
  const title = question.slice(0, 56).trim() || 'Follow-up Output';
  return {
    id: `del-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
    type,
    title,
    content: cleaned,
    slides: type === 'slides' ? parseSlidesFromText(cleaned, title) : undefined,
    updatedAt: Date.now(),
  };
}
