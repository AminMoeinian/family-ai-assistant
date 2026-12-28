import type {
  ChatAttachment,
  MemoryCategory,
  ModelOption,
  PersonalModelOption,
  ProjectItem,
  ProviderId,
  SharedProvidersConfig,
  ThinkingEffort,
  TokenUsage,
  UserAiSettings,
  UserMemory,
  UserProfile,
} from '../types';
import { addUserMemory, auth, recordSharedDailyUsage } from './firebase';

const DEFAULT_PROXY_BASE_URL = 'https://hearth-ai-proxy.aminmoeinian.workers.dev';

export function getProxyBaseUrl(): string {
  return (import.meta.env.VITE_PROXY_BASE_URL || DEFAULT_PROXY_BASE_URL).trim().replace(/\/+$/, '');
}

export async function fetchProxyLiveModels(): Promise<{
  ok: boolean;
  models: Partial<Record<ProviderId, string[]>>;
  error?: string;
}> {
  const url = getProxyBaseUrl();
  if (!url) return { ok: false, models: {}, error: 'Proxy URL not configured.' };
  try {
    const res = await fetch(`${url}/models`);
    if (!res.ok) return { ok: false, models: {}, error: `HTTP ${res.status}` };
    const data = (await res.json()) as {
      ok?: boolean;
      models?: Partial<Record<ProviderId, string[]>>;
    };
    return { ok: Boolean(data.ok), models: data.models || {} };
  } catch (err) {
    return {
      ok: false,
      models: {},
      error: err instanceof Error ? err.message : 'Failed to sync live models.',
    };
  }
}

export async function fetchProxyStatus(): Promise<{
  configured: boolean;
  url: string;
  ok: boolean;
  providers: Partial<Record<ProviderId, boolean>>;
  poolCounts?: Partial<Record<ProviderId, number>>;
  webSearchProvider?: string;
  error?: string;
}> {
  const url = getProxyBaseUrl();
  if (!url) {
    return { configured: false, url: '', ok: false, providers: {}, poolCounts: {} };
  }
  try {
    const res = await fetch(`${url}/status`);
    if (!res.ok) {
      return {
        configured: true,
        url,
        ok: false,
        providers: {},
        poolCounts: {},
        error: `HTTP ${res.status}`,
      };
    }
    const data = (await res.json()) as {
      ok?: boolean;
      providers?: Partial<Record<ProviderId, boolean>>;
      poolCounts?: Partial<Record<ProviderId, number>>;
      webSearchProvider?: string;
    };
    return {
      configured: true,
      url,
      ok: Boolean(data.ok),
      providers: data.providers || {},
      poolCounts: data.poolCounts || {},
      webSearchProvider: data.webSearchProvider,
    };
  } catch (err) {
    return {
      configured: true,
      url,
      ok: false,
      providers: {},
      poolCounts: {},
      error: err instanceof Error ? err.message : 'Unable to reach proxy.',
    };
  }
}

export interface ProxyUsageBucket {
  requests: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
}

export interface ProxyLiveUsageResponse {
  ok: boolean;
  date?: string;
  startedAt?: string;
  byApp?: Record<string, ProxyUsageBucket>;
  byProvider?: Record<string, ProxyUsageBucket>;
  byModel?: Array<ProxyUsageBucket & { app: string; provider: string; modelId: string }>;
  recentCalls?: Array<{
    ts: number;
    app: string;
    provider: string;
    modelId: string;
    inputTokens: number;
    outputTokens: number;
    totalTokens: number;
    estimated: boolean;
  }>;
  error?: string;
}

export async function fetchProxyLiveUsage(): Promise<ProxyLiveUsageResponse> {
  const url = getProxyBaseUrl();
  const user = auth?.currentUser;
  if (!url || !user) return { ok: false, error: 'Not signed in or proxy not configured.' };
  try {
    const idToken = await user.getIdToken();
    const res = await fetch(`${url}/usage`, {
      headers: { Authorization: `Bearer ${idToken}` },
    });
    if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
    return (await res.json()) as ProxyLiveUsageResponse;
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Unable to fetch proxy usage.' };
  }
}

export interface StreamChatResult {
  text: string;
  usage: TokenUsage;
  routedModelId?: string;
  routedProvider?: string;
  webSearched?: boolean;
}

/**
 * RTK-inspired context token optimizer: compacts noisy whitespace/blank lines
 * in older conversation turns while keeping the latest user message 100% verbatim.
 */
function compactHistoryForTokens(messages: ChatTurnInput[]): ChatTurnInput[] {
  const recent = messages.slice(-24);
  return recent.map((m, idx) => {
    const isLatest = idx === recent.length - 1;
    if (isLatest) return m;
    const compacted = m.content
      .replace(/\n{3,}/g, '\n\n')
      .replace(/[ \t]{3,}/g, ' ')
      .trim()
      .slice(0, 10000);
    const keepAttachments =
      idx >= recent.length - 2
        ? m.attachments
        : m.attachments?.filter((a) => a.kind === 'file');
    return { ...m, content: compacted, attachments: keepAttachments };
  });
}

function estimateTokenCount(text: string): number {
  if (!text) return 0;
  // Persian/Arabic/non-ASCII chars average ~2.5 chars/token; ASCII ~4 chars/token
  let nonAscii = 0;
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) > 127) nonAscii++;
  }
  const ascii = text.length - nonAscii;
  return Math.max(1, Math.ceil(ascii / 4 + nonAscii / 2.4));
}

function estimateInputTokens(systemPrompt: string, messages: ChatTurnInput[]): number {
  let total = estimateTokenCount(systemPrompt);
  for (const m of messages.slice(-30)) {
    total += estimateTokenCount(buildTextWithFiles(m));
    const imgCount = (m.attachments || []).filter((a) => a.kind === 'image').length;
    total += imgCount * 258; // standard vision tile token estimate
  }
  return total;
}

async function streamViaSecureProxy(opts: {
  provider: ProviderId;
  modelId: string;
  systemPrompt: string;
  messages: ChatTurnInput[];
  thinkingEffort: ThinkingEffort;
  enableWebSearch?: boolean;
  webSearchMode?: 'off' | 'auto' | 'on';
  supportsFailover?: boolean;
  signal?: AbortSignal;
  onToken: (token: string) => void;
}): Promise<{
  text: string;
  usage?: TokenUsage;
  routed?: { provider: string; modelId: string; webSearched?: boolean };
}> {
  const proxyUrl = getProxyBaseUrl();
  if (!proxyUrl) {
    throw new Error(
      'Secure Cloudflare Worker proxy URL (VITE_PROXY_BASE_URL) is not configured yet. Deploy cloudflare-worker/ and set VITE_PROXY_BASE_URL, or add your own personal API key in Settings → My Models & Keys.'
    );
  }
  const user = auth?.currentUser;
  if (!user) throw new Error('You must be signed in.');
  const idToken = await user.getIdToken();

  const res = await fetch(`${proxyUrl}/chat`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({
      provider: opts.provider,
      modelId: opts.modelId,
      systemPrompt: opts.systemPrompt,
      messages: opts.messages.slice(-30),
      thinkingEffort: opts.thinkingEffort,
      enableWebSearch: Boolean(opts.enableWebSearch),
      webSearchMode: opts.webSearchMode,
      supportsFailover: opts.supportsFailover !== false,
    }),
    signal: opts.signal,
  });

  if (!res.ok) {
    throw new ProviderHttpError(res.status, await parseError(res));
  }
  if (!res.body) throw new Error('Empty streaming response from secure proxy.');

  const reader = res.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let fullText = '';
  let capturedUsage: TokenUsage | undefined;
  let routed: { provider: string; modelId: string; webSearched?: boolean } | undefined;

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? '';

      for (const raw of lines) {
        const line = raw.trim();
        if (!line.startsWith('data:')) continue;
        const jsonStr = line.slice(5).trim();
        if (!jsonStr) continue;
        try {
          const evt = JSON.parse(jsonStr) as {
            token?: string;
            error?: string;
            routed?: { provider: string; modelId: string; webSearched?: boolean };
            usage?: { inputTokens: number; outputTokens: number; totalTokens: number };
          };
          if (evt.error) throw new Error(evt.error);
          if (evt.routed) routed = evt.routed;
          if (typeof evt.token === 'string' && evt.token) {
            fullText += evt.token;
            opts.onToken(evt.token);
          }
          if (evt.usage) {
            capturedUsage = {
              inputTokens: evt.usage.inputTokens,
              outputTokens: evt.usage.outputTokens,
              totalTokens: evt.usage.totalTokens,
              estimated: false,
              usedPersonalKey: false,
            };
          }
        } catch (e) {
          if (e instanceof Error && e.message !== 'Unexpected end of JSON input') {
            if (!jsonStr.startsWith('{') || jsonStr.endsWith('}')) throw e;
          }
        }
      }
    }
  } finally {
    reader.releaseLock();
  }

  return { text: fullText, usage: capturedUsage, routed };
}

const OPENAI_COMPAT_ENDPOINTS: Partial<Record<ProviderId, string>> = {
  groq: 'https://api.groq.com/openai/v1',
  cerebras: 'https://api.cerebras.ai/v1',
  openrouter: 'https://openrouter.ai/api/v1',
  mistral: 'https://api.mistral.ai/v1',
  nvidia: 'https://integrate.api.nvidia.com/v1',
  huggingface: 'https://router.huggingface.co/v1',
  cohere: 'https://api.cohere.ai/compatibility/v1',
  openai: 'https://api.openai.com/v1',
};

const FREE_FAILOVER_CHAIN: Array<{ provider: ProviderId; modelId: string }> = [
  { provider: 'gemini', modelId: 'gemini-4-hydrogen' },
  { provider: 'gemini', modelId: 'gemini-3.8-flash' },
  { provider: 'gemini', modelId: 'gemini-3.5-flash-lite' },
  { provider: 'groq', modelId: 'openai/gpt-oss-20b' },
  { provider: 'cerebras', modelId: 'llama-3.3-70b' },
  { provider: 'openrouter', modelId: 'meta-llama/llama-3.3-70b-instruct:free' },
  { provider: 'mistral', modelId: 'mistral-small-latest' },
  { provider: 'nvidia', modelId: 'meta/llama-3.3-70b-instruct' },
  { provider: 'huggingface', modelId: 'Qwen/Qwen2.5-72B-Instruct' },
  { provider: 'cohere', modelId: 'command-a-03-2025' },
];

const DEPRECATED_GEMINI_MAP: Record<string, string> = {
  'gemini-2.5-flash': 'gemini-3.5-flash-lite',
  'gemini-2.0-flash': 'gemini-3.5-flash-lite',
  'gemini-1.5-flash': 'gemini-3.5-flash-lite',
};

function normalizeModelId(provider: ProviderId, modelId: string): string {
  const trimmed = modelId.trim();
  if (provider === 'gemini' && DEPRECATED_GEMINI_MAP[trimmed]) {
    return DEPRECATED_GEMINI_MAP[trimmed];
  }
  return trimmed;
}

class ProviderHttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export interface ChatTurnInput {
  role: 'user' | 'assistant';
  content: string;
  attachments?: ChatAttachment[];
}

function buildTextWithFiles(turn: ChatTurnInput): string {
  const fileBlocks = (turn.attachments || [])
    .filter((a) => a.kind === 'file' && a.extractedText)
    .map((a) => `--- Attached File: ${a.name} ---\n${a.extractedText!.slice(0, 30000)}`)
    .join('\n\n');
  const main = (turn.content || '').slice(0, 32000);
  if (!fileBlocks) return main;
  return main ? `${fileBlocks}\n\n${main}` : fileBlocks;
}

function parseDataUrl(dataUrl: string): { mimeType: string; base64: string } | null {
  const m = /^data:([^;]+);base64,(.+)$/.exec(dataUrl);
  if (!m) return null;
  return { mimeType: m[1], base64: m[2] };
}

export interface StreamChatParams {
  model: ModelOption | PersonalModelOption;
  messages: ChatTurnInput[];
  thinkingEffort?: ThinkingEffort;
  enableWebSearch?: boolean;
  webSearchMode?: 'off' | 'auto' | 'on';
  profile: UserProfile;
  project?: ProjectItem | null;
  memories?: UserMemory[];
  activeSkillInstructions?: string;
  sharedProviders: SharedProvidersConfig;
  userAiSettings: UserAiSettings;
  signal?: AbortSignal;
  onToken: (token: string) => void;
  onMeta?: (meta: {
    fallback?: boolean;
    provider?: string;
    modelId?: string;
    usedPersonalKey?: boolean;
  }) => void;
}

function formatCurrentDateContext(): string {
  const now = new Date();
  const enDate = now.toLocaleDateString('en-US', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
  let faDate = '';
  try {
    faDate = new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    }).format(now);
  } catch {
    // ignore
  }
  return faDate ? `${enDate} (${faDate})` : enDate;
}

function buildSystemPrompt(opts: {
  project?: ProjectItem | null;
  memories?: UserMemory[];
  includeMemories: boolean;
  activeSkillInstructions?: string;
}): string {
  const sections: string[] = [
    `You are Hearth AI, a sharp, warm, accurate, and highly capable AI assistant. Current date: ${formatCurrentDateContext()}.
Core guidelines:
- Give direct, well-structured, thorough, and genuinely helpful answers using Markdown (and LaTeX $...$ / $$...$$ for math) when useful.
- Match the user's language automatically. When writing Persian, use natural, fluent, modern idiomatic Persian — never stiff or robotic literal translations.
- Be honest about uncertainty; never fabricate facts, citations, or biographies.
- Native File Generation: When the user asks to create, generate, or export a downloadable file (Word, Excel, PowerPoint, PDF, or interactive HTML app), wrap the complete file content in a dedicated fenced block so Hearth AI renders an interactive Download Card:
  • Word (.docx): \`\`\`artifact-docx\\n# Title: <Document Title>\\n<clean Markdown body>\\n\`\`\`
  • Excel (.xlsx): \`\`\`artifact-xlsx\\n# Title: <Sheet Title>\\n<clean CSV with header row>\\n\`\`\`
  • PowerPoint (.pptx): \`\`\`artifact-pptx\\n# Title: <Deck Title>\\n## Slide 1 Title\\n- Bullet 1\\n- Bullet 2\\n---\\n## Slide 2 Title\\n- Bullet 1\\n\`\`\`
  • PDF (.pdf): \`\`\`artifact-pdf\\n# Title: <Document Title>\\n<clean Markdown body>\\n\`\`\`
  • Interactive HTML App: \`\`\`artifact-html\\n# Title: <App Title>\\n<!DOCTYPE html>...\\n\`\`\`
  Only use these artifact blocks when the user asks for a file/document/spreadsheet/slides/app to download.`,
  ];

  const rawProjectInstructions = opts.project?.systemInstructions || '';
  const isIsolatedAgent = rawProjectInstructions.includes('[ISOLATED_AGENT_MEMORY]');
  const cleanProjectInstructions = rawProjectInstructions
    .replace('[ISOLATED_AGENT_MEMORY]', '')
    .trim();

  if (opts.includeMemories && !isIsolatedAgent && opts.memories && opts.memories.length > 0) {
    sections.push(
      '### Remembered Context About This User\nUse these saved preferences and facts naturally when relevant (do not awkwardly announce them unless asked):\n' +
        opts.memories
          .slice(0, 25)
          .map((m) => `- ${m.content}`)
          .join('\n')
    );
  }

  if (cleanProjectInstructions) {
    sections.push(`### Project / Agent Custom Instructions\n${cleanProjectInstructions}`);
  }

  if (opts.activeSkillInstructions?.trim()) {
    sections.push(
      `### Active Specialized Skill Instructions\nFollow this active skill carefully for this response:\n${opts.activeSkillInstructions.trim().slice(0, 4000)}`
    );
  }

  if (opts.project?.contextFiles && opts.project.contextFiles.length > 0) {
    const filesBlock = opts.project.contextFiles
      .slice(0, 6)
      .map((f) => `--- File: ${f.name} ---\n${f.content.slice(0, 15000)}`)
      .join('\n\n');
    sections.push(
      `### Project Reference Documents\nUse the following uploaded documents to answer questions accurately:\n\n${filesBlock}`
    );
  }

  return sections.join('\n\n');
}

function cleanKey(val?: string): string {
  const t = (val || '').trim();
  if (!t || t.toLowerCase() === 'none' || t.toLowerCase() === 'disabled') return '';
  return t;
}

function splitKeyPool(val?: string): string[] {
  const raw = cleanKey(val);
  if (!raw) return [];
  const keys = Array.from(
    new Set(
      raw
        .split(/[,\n\r]+/)
        .map((k) => cleanKey(k))
        .filter(Boolean)
    )
  );
  if (keys.length <= 1) return keys;
  const start = Math.floor(Date.now() / 1000) % keys.length;
  return [...keys.slice(start), ...keys.slice(0, start)];
}

interface CandidateAttempt {
  provider: ProviderId;
  modelId: string;
  apiKey: string;
  baseUrl?: string;
  isFallback: boolean;
  isPersonalKey: boolean;
}

function resolveCandidates(params: StreamChatParams): CandidateAttempt[] {
  const { model, sharedProviders, userAiSettings } = params;
  const candidates: CandidateAttempt[] = [];
  const seen = new Set<string>();

  const pushCandidate = (c: CandidateAttempt) => {
    const sig = `${c.provider}:${c.modelId}:${c.apiKey.slice(0, 8)}:${c.apiKey.slice(-4)}:${c.isPersonalKey ? 'p' : 's'}`;
    if (seen.has(sig) || !c.apiKey) return;
    seen.add(sig);
    candidates.push(c);
  };

  // 1. Personal model chosen by the user -> strictly use their own key(s) (supports comma-separated multi-key pool!)
  if (model.isPersonal) {
    const pm = model as PersonalModelOption;
    const keys = splitKeyPool(pm.apiKey).length
      ? splitKeyPool(pm.apiKey)
      : splitKeyPool(userAiSettings.personalKeys[pm.provider]);
    keys.forEach((key, idx) => {
      pushCandidate({
        provider: pm.provider,
        modelId: pm.modelId,
        apiKey: key,
        baseUrl: pm.baseUrl,
        isFallback: idx > 0,
        isPersonalKey: true,
      });
    });
    return candidates;
  }

  // 2. Shared family model: prefer user's own key pool if enabled (optimizes family tokens!)
  const personalKeysPool = splitKeyPool(userAiSettings.personalKeys[model.provider]);
  const sharedKeysPool = splitKeyPool(sharedProviders.keys[model.provider]);

  if (userAiSettings.preferPersonalKeys && personalKeysPool.length > 0) {
    personalKeysPool.forEach((key, idx) => {
      pushCandidate({
        provider: model.provider,
        modelId: model.modelId,
        apiKey: key,
        baseUrl: model.baseUrl || sharedProviders.customBaseUrl,
        isFallback: idx > 0,
        isPersonalKey: true,
      });
    });
  }

  sharedKeysPool.forEach((key) => {
    pushCandidate({
      provider: model.provider,
      modelId: model.modelId,
      apiKey: key,
      baseUrl: model.baseUrl || sharedProviders.customBaseUrl,
      isFallback: candidates.length > 0,
      isPersonalKey: false,
    });
  });

  // 3. Automatic free-tier failover chain (inspired by freellmapi)
  if (model.supportsFailover !== false) {
    for (const fb of FREE_FAILOVER_CHAIN) {
      const pKey = userAiSettings.preferPersonalKeys
        ? cleanKey(userAiSettings.personalKeys[fb.provider])
        : '';
      if (pKey) {
        pushCandidate({
          provider: fb.provider,
          modelId: fb.modelId,
          apiKey: pKey,
          isFallback: true,
          isPersonalKey: true,
        });
      }
      const sKey = cleanKey(sharedProviders.keys[fb.provider]);
      if (sKey) {
        pushCandidate({
          provider: fb.provider,
          modelId: fb.modelId,
          apiKey: sKey,
          isFallback: true,
          isPersonalKey: false,
        });
      }
    }
  }

  return candidates;
}

async function parseError(res: Response): Promise<string> {
  const txt = await res.text().catch(() => '');
  try {
    const parsed = JSON.parse(txt);
    if (parsed?.error?.message) return String(parsed.error.message);
    if (parsed?.message) return String(parsed.message);
  } catch {
    // ignore
  }
  return txt ? txt.slice(0, 200) : `HTTP ${res.status}`;
}

async function streamGemini(opts: {
  modelId: string;
  apiKey: string;
  systemPrompt: string;
  messages: ChatTurnInput[];
  enableWebSearch?: boolean;
  signal?: AbortSignal;
  onToken: (token: string) => void;
}): Promise<string> {
  const effectiveModelId = normalizeModelId('gemini', opts.modelId);
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    effectiveModelId
  )}:streamGenerateContent?alt=sse&key=${encodeURIComponent(opts.apiKey)}`;

  const contents = opts.messages.slice(-30).map((m) => {
    const parts: Array<Record<string, unknown>> = [];
    for (const att of m.attachments || []) {
      if (att.kind === 'image' && att.dataUrl) {
        const parsed = parseDataUrl(att.dataUrl);
        if (parsed) {
          parts.push({ inlineData: { mimeType: parsed.mimeType, data: parsed.base64 } });
        }
      }
    }
    const text = buildTextWithFiles(m);
    if (text || parts.length === 0) {
      parts.push({ text: text || 'Please analyze this image.' });
    }
    return {
      role: m.role === 'assistant' ? 'model' : 'user',
      parts,
    };
  });

  let res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: opts.systemPrompt }] },
      ...(opts.enableWebSearch ? { tools: [{ google_search: {} }] } : {}),
      contents,
    }),
    signal: opts.signal,
  });

  // Graceful retry without tools if a free personal Gemini key rejects google_search
  if (!res.ok && opts.enableWebSearch && (res.status === 400 || res.status === 403 || res.status === 429)) {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: opts.systemPrompt }] },
        contents,
      }),
      signal: opts.signal,
    });
  }

  if (!res.ok) {
    throw new ProviderHttpError(res.status, await parseError(res));
  }
  if (!res.body) throw new Error('Empty streaming response from Gemini.');

  const reader = res.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let fullText = '';

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? '';

      for (const raw of lines) {
        const line = raw.trim();
        if (!line.startsWith('data:')) continue;
        const jsonStr = line.slice(5).trim();
        if (!jsonStr || jsonStr === '[DONE]') continue;
        try {
          const parsed = JSON.parse(jsonStr);
          const parts = parsed?.candidates?.[0]?.content?.parts;
          if (Array.isArray(parts)) {
            for (const part of parts) {
              if (!part?.thought && typeof part?.text === 'string' && part.text) {
                fullText += part.text;
                opts.onToken(part.text);
              }
            }
          }
        } catch {
          // ignore partial chunks
        }
      }
    }
  } finally {
    reader.releaseLock();
  }

  return fullText;
}

async function streamOpenAiCompat(opts: {
  provider: ProviderId;
  modelId: string;
  apiKey: string;
  baseUrl?: string;
  systemPrompt: string;
  messages: ChatTurnInput[];
  signal?: AbortSignal;
  onToken: (token: string) => void;
}): Promise<string> {
  const root = (opts.baseUrl || OPENAI_COMPAT_ENDPOINTS[opts.provider] || '').replace(/\/+$/, '');
  if (!root) {
    throw new Error(`No API base URL configured for provider "${opts.provider}".`);
  }
  const url = root.endsWith('/chat/completions') ? root : `${root}/chat/completions`;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${opts.apiKey}`,
  };
  if (opts.provider === 'openrouter') {
    headers['HTTP-Referer'] = window.location.origin;
    headers['X-Title'] = 'Hearth AI Family Assistant';
  }

  const res = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model: opts.modelId,
      stream: true,
      messages: [
        { role: 'system', content: opts.systemPrompt },
        ...opts.messages.slice(-30).map((m) => {
          const images = (m.attachments || []).filter((a) => a.kind === 'image' && a.dataUrl);
          const text = buildTextWithFiles(m);
          if (images.length === 0) {
            return { role: m.role, content: text };
          }
          return {
            role: m.role,
            content: [
              { type: 'text', text: text || 'Please analyze this image.' },
              ...images.map((img) => ({ type: 'image_url', image_url: { url: img.dataUrl } })),
            ],
          };
        }),
      ],
    }),
    signal: opts.signal,
  });

  if (!res.ok) {
    throw new ProviderHttpError(res.status, await parseError(res));
  }
  if (!res.body) throw new Error(`Empty streaming response from ${opts.provider}.`);

  const reader = res.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let fullText = '';

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? '';

      for (const raw of lines) {
        const line = raw.trim();
        if (!line.startsWith('data:')) continue;
        const jsonStr = line.slice(5).trim();
        if (!jsonStr || jsonStr === '[DONE]') continue;
        try {
          const parsed = JSON.parse(jsonStr);
          const delta = parsed?.choices?.[0]?.delta?.content;
          if (typeof delta === 'string' && delta) {
            fullText += delta;
            opts.onToken(delta);
          }
        } catch {
          // ignore partial chunks
        }
      }
    }
  } finally {
    reader.releaseLock();
  }

  return fullText;
}

async function streamAnthropic(opts: {
  modelId: string;
  apiKey: string;
  systemPrompt: string;
  messages: ChatTurnInput[];
  signal?: AbortSignal;
  onToken: (token: string) => void;
}): Promise<string> {
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': opts.apiKey,
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
    },
    body: JSON.stringify({
      model: opts.modelId,
      max_tokens: 4096,
      stream: true,
      system: opts.systemPrompt,
      messages: opts.messages.slice(-30).map((m) => {
        const images = (m.attachments || []).filter((a) => a.kind === 'image' && a.dataUrl);
        const text = buildTextWithFiles(m);
        if (images.length === 0) return { role: m.role, content: text };
        const blocks: Array<Record<string, unknown>> = [];
        for (const img of images) {
          const parsed = parseDataUrl(img.dataUrl!);
          if (parsed) {
            blocks.push({
              type: 'image',
              source: { type: 'base64', media_type: parsed.mimeType, data: parsed.base64 },
            });
          }
        }
        blocks.push({ type: 'text', text: text || 'Please analyze this image.' });
        return { role: m.role, content: blocks };
      }),
    }),
    signal: opts.signal,
  });

  if (!res.ok) {
    throw new ProviderHttpError(res.status, await parseError(res));
  }
  if (!res.body) throw new Error('Empty streaming response from Anthropic.');

  const reader = res.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let fullText = '';

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? '';

      for (const raw of lines) {
        const line = raw.trim();
        if (!line.startsWith('data:')) continue;
        const jsonStr = line.slice(5).trim();
        if (!jsonStr) continue;
        try {
          const parsed = JSON.parse(jsonStr);
          if (parsed?.type === 'content_block_delta' && typeof parsed?.delta?.text === 'string') {
            fullText += parsed.delta.text;
            opts.onToken(parsed.delta.text);
          }
        } catch {
          // ignore partial chunks
        }
      }
    }
  } finally {
    reader.releaseLock();
  }

  return fullText;
}

/**
 * Streams a chat completion:
 * 1. If the user selected a Personal Model (or enabled "Use My Own Keys First" and has a personal
 *    key for that provider), calls the provider directly with their own private key (unlimited!).
 * 2. Otherwise routes securely through the Cloudflare Worker proxy (`VITE_PROXY_BASE_URL`) where
 *    ALL Admin API keys live in encrypted Worker Secrets — NEVER exposed to any user's browser!
 */
export async function streamChatCompletion(params: StreamChatParams): Promise<StreamChatResult> {
  const effort: ThinkingEffort = params.thinkingEffort || 'medium';
  const compactedMessages = compactHistoryForTokens(params.messages);
  const systemPrompt = buildSystemPrompt({
    project: params.project,
    memories: params.memories,
    includeMemories: params.profile.memoryEnabled,
    activeSkillInstructions: params.activeSkillInstructions,
  });

  const buildFallbackUsage = (text: string, usedPersonalKey: boolean): TokenUsage => {
    const inputTokens = estimateInputTokens(systemPrompt, compactedMessages);
    const outputTokens = estimateTokenCount(text);
    return {
      inputTokens,
      outputTokens,
      totalTokens: inputTokens + outputTokens,
      estimated: true,
      usedPersonalKey,
    };
  };

  // 1. Check if we should use the user's OWN personal key (BYOK)
  const personalCandidates = resolveCandidates({
    ...params,
    messages: compactedMessages,
    sharedProviders: { keys: {}, updatedAt: 0 },
  }).filter((c) => c.isPersonalKey);

  if (params.model.isPersonal) {
    if (personalCandidates.length === 0) {
      throw new Error(
        'No personal API key found for this custom model. Add your key in Settings → My Models & Keys.'
      );
    }
  }

  let streamedAnyToken = false;
  let lastError = 'Unable to reach AI provider.';

  // Try user's personal key first (saves family shared quota!)
  for (const candidate of personalCandidates) {
    try {
      params.onMeta?.({
        fallback: candidate.isFallback,
        provider: candidate.provider,
        modelId: candidate.modelId,
        usedPersonalKey: true,
      });

      const text =
        candidate.provider === 'gemini'
          ? await streamGemini({
              modelId: candidate.modelId,
              apiKey: candidate.apiKey,
              systemPrompt,
              messages: compactedMessages,
              enableWebSearch: Boolean(params.enableWebSearch),
              signal: params.signal,
              onToken: (tok) => {
                streamedAnyToken = true;
                params.onToken(tok);
              },
            })
          : candidate.provider === 'anthropic'
            ? await streamAnthropic({
                modelId: candidate.modelId,
                apiKey: candidate.apiKey,
                systemPrompt,
                messages: compactedMessages,
                signal: params.signal,
                onToken: (tok) => {
                  streamedAnyToken = true;
                  params.onToken(tok);
                },
              })
            : await streamOpenAiCompat({
                provider: candidate.provider,
                modelId: candidate.modelId,
                apiKey: candidate.apiKey,
                baseUrl: candidate.baseUrl,
                systemPrompt,
                messages: compactedMessages,
                signal: params.signal,
                onToken: (tok) => {
                  streamedAnyToken = true;
                  params.onToken(tok);
                },
              });

      return {
        text,
        usage: buildFallbackUsage(text, true),
        routedModelId: candidate.modelId,
        routedProvider: candidate.provider,
      };
    } catch (err) {
      if (params.signal?.aborted) throw err;
      lastError = err instanceof Error ? err.message : 'Personal provider error';
      if (params.model.isPersonal || streamedAnyToken) {
        throw new Error(lastError);
      }
    }
  }

  // 2. Shared family model -> route through secure Cloudflare Worker Proxy (Admin keys stay 100% hidden!)
  const today = new Date().toISOString().slice(0, 10);
  const usedToday =
    params.profile.dailyUsage.date === today ? params.profile.dailyUsage.count : 0;
  if (params.profile.role !== 'admin' && usedToday >= params.profile.dailyLimit) {
    throw new Error(
      `You have reached your daily limit of ${params.profile.dailyLimit} shared family messages. Add your own free API key in Settings → My Models & Keys to continue unlimited!`
    );
  }

  const proxyRes = await streamViaSecureProxy({
    provider: params.model.provider,
    modelId: params.model.modelId,
    systemPrompt,
    messages: compactedMessages,
    thinkingEffort: effort,
    enableWebSearch: Boolean(params.enableWebSearch || params.webSearchMode === 'on'),
    webSearchMode: params.webSearchMode || (params.enableWebSearch ? 'on' : 'auto'),
    supportsFailover: params.model.supportsFailover,
    signal: params.signal,
    onToken: params.onToken,
  });

  await recordSharedDailyUsage(params.profile);
  return {
    text: proxyRes.text,
    usage: proxyRes.usage || buildFallbackUsage(proxyRes.text, false),
    routedModelId: proxyRes.routed?.modelId,
    routedProvider: proxyRes.routed?.provider,
    webSearched: Boolean(proxyRes.routed?.webSearched),
  };
}

/**
 * Lightweight client-side persistent memory extraction using the first available free provider.
 */
export async function triggerMemoryExtraction(payload: {
  uid: string;
  userMessage: string;
  assistantMessage: string;
  existingMemories: UserMemory[];
  sharedProviders: SharedProvidersConfig;
  userAiSettings: UserAiSettings;
}): Promise<Array<{ content: string; category: MemoryCategory }>> {
  const userText = (payload.userMessage || '').trim();
  if (userText.length < 8) return [];

  // Only run background extraction when the message contains personal info, preferences, or explicit remember requests
  const hasMemorySignal =
    /(یادت بمونه|یادت باشه|به خاطر بسپار|حفظ کن|فراموش نکن|همیشه|دوست دارم|ترجیح میدم|ترجیح می‌دم|اسمم|شغلم|رشته‌ام|رشتم|دانشجو|مهندس|زندگی می‌کنم|زندگی میکنم|خانواده|همسرم|پسرم|دخترم|مادرم|پدرم|علاقه دارم|هدفم|پروژه‌ام|remember|don't forget|keep in mind|always |i prefer|i like |my name|i work|i study|i live|my job|my family|my goal|my project|call me )/i.test(
      userText
    );
  if (!hasMemorySignal) return [];

  // Prefer user's personal key if available; otherwise route cleanly via the secure Cloudflare Worker proxy!
  let picked: { provider: ProviderId; modelId: string; apiKey: string } | null = null;
  for (const fb of FREE_FAILOVER_CHAIN) {
    const key = splitKeyPool(payload.userAiSettings.personalKeys[fb.provider])[0];
    if (key) {
      picked = { provider: fb.provider, modelId: fb.modelId, apiKey: key };
      break;
    }
  }

  const existingList = payload.existingMemories.slice(0, 30).map((m) => m.content);
  const prompt = `Extract durable personal facts or preferences about the user so their AI assistant remembers them in future chats.
Existing memories (do NOT duplicate these):
${existingList.length ? existingList.map((m) => `- ${m}`).join('\n') : '(none)'}

Rules:
- Extract clear, lasting preferences (e.g., response style, language, tone), personal facts, family info, work/study, or goals.
- If the user explicitly asks to remember something (e.g. "یادت بمونه..." / "remember that..."), ALWAYS extract it.
- Write each memory concisely (1 short sentence) in the same language the user used (Persian or English).
- Return {"memories": []} if nothing new is worth remembering.
- Return ONLY valid JSON: {"memories": [{"content": "...", "category": "preference|fact|family|work|goal|other"}]} (max 2 items).`;

  try {
    let raw = '';
    const msgs = [
      {
        role: 'user' as const,
        content: `User said: "${userText.slice(0, 1500)}"\nAssistant replied: "${payload.assistantMessage.slice(0, 500)}"`,
      },
    ];
    if (picked) {
      if (picked.provider === 'gemini') {
        raw = await streamGemini({
          modelId: picked.modelId,
          apiKey: picked.apiKey,
          systemPrompt: prompt,
          messages: msgs,
          onToken: () => {},
        });
      } else {
        raw = await streamOpenAiCompat({
          provider: picked.provider,
          modelId: picked.modelId,
          apiKey: picked.apiKey,
          systemPrompt: prompt,
          messages: msgs,
          onToken: () => {},
        });
      }
    } else {
      // Route via secure Cloudflare Worker proxy using ultra-fast Groq (~250ms, webSearch off)
      const proxyRes = await streamViaSecureProxy({
        provider: 'groq',
        modelId: 'qwen/qwen3.8-27b',
        systemPrompt: prompt,
        messages: msgs,
        thinkingEffort: 'low',
        enableWebSearch: false,
        webSearchMode: 'off',
        supportsFailover: true,
        onToken: () => {},
      });
      raw = proxyRes.text;
    }

    const cleanedRaw = raw.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
    const match = cleanedRaw.match(/\{[\s\S]*\}/);
    if (!match) return [];
    const parsed = JSON.parse(match[0]) as {
      memories?: Array<{ content?: string; category?: string }>;
    };
    const validCategories = new Set<MemoryCategory>([
      'preference',
      'fact',
      'family',
      'work',
      'goal',
      'other',
    ]);
    const added: Array<{ content: string; category: MemoryCategory }> = [];

    for (const item of (parsed.memories || []).slice(0, 2)) {
      const content = String(item?.content || '').trim().slice(0, 500);
      const category = validCategories.has(item?.category as MemoryCategory)
        ? (item.category as MemoryCategory)
        : 'fact';
      if (content.length < 5) continue;
      if (existingList.some((e) => e.toLowerCase() === content.toLowerCase())) continue;
      await addUserMemory(payload.uid, content, category);
      added.push({ content, category });
    }
    return added;
  } catch {
    return [];
  }
}

export async function fetchProviderModels(opts: {
  provider: ProviderId;
  apiKey: string;
  baseUrl?: string;
}): Promise<string[]> {
  const key = cleanKey(opts.apiKey);
  if (!key) return [];

  if (opts.provider === 'gemini') {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(key)}&pageSize=100`
    );
    if (!res.ok) throw new Error(await parseError(res));
    const data = (await res.json()) as {
      models?: Array<{ name?: string; supportedGenerationMethods?: string[] }>;
    };
    const blocked = ['embedding', 'imagen', 'veo', 'tts', 'audio', 'image', 'aqa', 'robotics'];
    return (data.models || [])
      .filter(
        (m) =>
          m.name &&
          m.supportedGenerationMethods?.includes('generateContent') &&
          !blocked.some((b) => m.name!.toLowerCase().includes(b))
      )
      .map((m) => m.name!.replace(/^models\//, ''))
      .sort()
      .reverse();
  }

  const root = (opts.baseUrl || OPENAI_COMPAT_ENDPOINTS[opts.provider] || '').replace(/\/+$/, '');
  if (!root) return [];
  const res = await fetch(`${root}/models`, {
    headers: { Authorization: `Bearer ${key}` },
  });
  if (!res.ok) throw new Error(await parseError(res));
  const data = (await res.json()) as { data?: Array<{ id?: string }> };
  let ids = (data.data || []).map((m) => m.id || '').filter(Boolean);
  if (opts.provider === 'openrouter') {
    const freeOnly = ids.filter((id) => id.endsWith(':free'));
    if (freeOnly.length > 0) ids = freeOnly;
  }
  return ids.sort();
}

/**
 * Quick 1-click connection test for a provider API key.
 */
export async function testProviderKey(opts: {
  provider: ProviderId;
  apiKey: string;
  modelId: string;
  baseUrl?: string;
}): Promise<{ ok: boolean; message: string }> {
  const key = cleanKey(opts.apiKey);
  if (!key) return { ok: false, message: 'Please enter an API key first.' };

  try {
    let reply = '';
    if (opts.provider === 'gemini') {
      reply = await streamGemini({
        modelId: opts.modelId || 'gemini-4-hydrogen',
        apiKey: key,
        systemPrompt: 'Reply with a single word: OK',
        messages: [{ role: 'user', content: 'Say OK' }],
        onToken: () => {},
      });
    } else if (opts.provider === 'anthropic') {
      reply = await streamAnthropic({
        modelId: opts.modelId || 'claude-sonnet-4-5',
        apiKey: key,
        systemPrompt: 'Reply with a single word: OK',
        messages: [{ role: 'user', content: 'Say OK' }],
        onToken: () => {},
      });
    } else {
      reply = await streamOpenAiCompat({
        provider: opts.provider,
        modelId: opts.modelId,
        apiKey: key,
        baseUrl: opts.baseUrl,
        systemPrompt: 'Reply with a single word: OK',
        messages: [{ role: 'user', content: 'Say OK' }],
        onToken: () => {},
      });
    }
    return {
      ok: true,
      message: `Connected! Model replied: "${reply.trim().slice(0, 40)}"`,
    };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : 'Connection failed.',
    };
  }
}

export async function callAdminDeleteUser(_targetUid: string): Promise<void> {
  // On 100% Free Spark plan, user deletion removes the Firestore user doc directly.
  throw new Error('SPARK_PLAN_FALLBACK');
}
