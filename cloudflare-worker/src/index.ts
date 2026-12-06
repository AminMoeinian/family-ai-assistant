/**
 * Hearth AI — 100% Free, Zero-Risk Cloudflare Worker AI Proxy
 *
 * Security Guarantees:
 * 1. ALL Admin AI API keys live ONLY in Cloudflare Worker Secrets (encrypted at rest).
 *    No user — not even with Chrome DevTools — can ever see the admin's API keys.
 * 2. Every request verifies the Firebase Auth ID token cryptographically (RS256 via Google's
 *    official public JWKS endpoint) and checks issuer, audience, and expiration.
 * 3. Checks `users/{uid}` in Firestore using the caller's own verified token to enforce
 *    `status == "approved"` and daily shared quota.
 * 4. Strict CORS allowlist (only your GitHub Pages site + localhost dev server).
 */

export interface Env {
  FIREBASE_PROJECT_ID: string;
  ALLOWED_ORIGINS: string;
  // Encrypted Cloudflare Secrets (`npx wrangler secret put <NAME>`)
  GEMINI_API_KEY?: string;
  GROQ_API_KEY?: string;
  CEREBRAS_API_KEY?: string;
  OPENROUTER_API_KEY?: string;
  MISTRAL_API_KEY?: string;
  NVIDIA_API_KEY?: string;
  HUGGINGFACE_API_KEY?: string;
  COHERE_API_KEY?: string;
  OPENAI_API_KEY?: string;
  ANTHROPIC_API_KEY?: string;
  // Optional Google Drive Storage Bridge (stores full images/files in your 2 TB Google Drive!)
  DRIVE_BRIDGE_URL?: string;
  DRIVE_BRIDGE_SECRET?: string;
}

type ProviderId =
  | 'auto'
  | 'gemini'
  | 'groq'
  | 'cerebras'
  | 'openrouter'
  | 'mistral'
  | 'nvidia'
  | 'huggingface'
  | 'cohere'
  | 'openai'
  | 'anthropic';

type ThinkingEffort = 'low' | 'medium' | 'high';

interface ChatAttachment {
  kind: 'image' | 'file';
  name: string;
  mimeType: string;
  dataUrl?: string;
  extractedText?: string;
}

interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
  attachments?: ChatAttachment[];
}

function buildTextWithFiles(turn: ChatTurn): string {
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

const OPENAI_ENDPOINTS: Partial<Record<ProviderId, string>> = {
  groq: 'https://api.groq.com/openai/v1/chat/completions',
  cerebras: 'https://api.cerebras.ai/v1/chat/completions',
  openrouter: 'https://openrouter.ai/api/v1/chat/completions',
  mistral: 'https://api.mistral.ai/v1/chat/completions',
  nvidia: 'https://integrate.api.nvidia.com/v1/chat/completions',
  huggingface: 'https://router.huggingface.co/v1/chat/completions',
  cohere: 'https://api.cohere.ai/compatibility/v1/chat/completions',
  openai: 'https://api.openai.com/v1/chat/completions',
};

const FREE_FAILOVER_CHAIN: Array<{ provider: ProviderId; modelId: string }> = [
  { provider: 'gemini', modelId: 'gemini-4-hydrogen' },
  { provider: 'gemini', modelId: 'gemini-3.8-flash' },
  { provider: 'gemini', modelId: 'gemini-3.5-flash-lite' },
  { provider: 'groq', modelId: 'qwen/qwen3.8-27b' },
  { provider: 'groq', modelId: 'openai/gpt-oss-120b' },
  { provider: 'openrouter', modelId: 'google/gemma-4-31b-it:free' },
  { provider: 'openrouter', modelId: 'nvidia/nemotron-3-ultra-550b-a55b:free' },
];

/**
 * Smart Auto-Router: picks the optimal ordered candidate list based on prompt intent,
 * image attachments, web search requirement, and thinking effort — while load-balancing
 * quick tasks to preserve flagship Gemini Hydrogen quota.
 */
function pickAutoCandidates(
  messages: ChatTurn[],
  effort: ThinkingEffort,
  enableWebSearch: boolean,
  env: Env
): Array<{ provider: ProviderId; modelId: string }> {
  const lastUser = [...messages].reverse().find((m) => m.role === 'user');
  const text = (lastUser?.content || '').toLowerCase();
  const hasImage = (lastUser?.attachments || []).some((a) => a.kind === 'image' && a.dataUrl);
  const hasFile = (lastUser?.attachments || []).some((a) => a.kind === 'file');

  const isCodingOrMath =
    text.includes('```') ||
    /\b(code|bug|error|typescript|python|react|sql|algorithm|math|prove|calculate|debug|function)\b/.test(
      text
    ) ||
    /(کد|برنامه|ارور|خطا|ریاضی|اثبات|تحلیل|الگوریتم|پایتون|مقایسه)/.test(text);

  const isWritingOrTranslate =
    /\b(write|email|letter|translate|essay|story|poem|summarize|rewrite)\b/.test(text) ||
    /(ترجمه|ایمیل|نامه|خلاصه|داستان|شعر|متن|بازنویسی)/.test(text);

  let ranked: Array<{ provider: ProviderId; modelId: string }>;

  if (enableWebSearch) {
    // Only Gemini supports built-in Google Search grounding
    ranked = [
      { provider: 'gemini', modelId: 'gemini-4-hydrogen' },
      { provider: 'gemini', modelId: 'gemini-3.8-flash' },
      { provider: 'gemini', modelId: 'gemini-3.5-flash-lite' },
    ];
  } else if (hasImage) {
    ranked = [
      { provider: 'gemini', modelId: 'gemini-4-hydrogen' },
      { provider: 'gemini', modelId: 'gemini-3.8-flash' },
      { provider: 'openai', modelId: 'gpt-4o' },
      { provider: 'anthropic', modelId: 'claude-sonnet-4-5' },
    ];
  } else if (effort === 'high' || isCodingOrMath || hasFile || text.length > 400) {
    ranked = [
      { provider: 'gemini', modelId: 'gemini-4-hydrogen' },
      { provider: 'groq', modelId: 'qwen/qwen3.8-27b' },
      { provider: 'groq', modelId: 'openai/gpt-oss-120b' },
      { provider: 'openrouter', modelId: 'nvidia/nemotron-3-ultra-550b-a55b:free' },
      { provider: 'gemini', modelId: 'gemini-3.8-flash' },
    ];
  } else if (isWritingOrTranslate) {
    ranked = [
      { provider: 'gemini', modelId: 'gemini-4-hydrogen' },
      { provider: 'gemini', modelId: 'gemini-3.8-flash' },
      { provider: 'openrouter', modelId: 'google/gemma-4-31b-it:free' },
      { provider: 'groq', modelId: 'qwen/qwen3.8-27b' },
    ];
  } else if (effort === 'low' || text.length < 90) {
    // Rotate quick tasks between Gemini Flash-Lite and Groq Qwen 3.8 to double effective free throughput!
    const useGroqFirst = Date.now() % 2 === 0;
    ranked = useGroqFirst
      ? [
          { provider: 'groq', modelId: 'qwen/qwen3.8-27b' },
          { provider: 'gemini', modelId: 'gemini-3.5-flash-lite' },
          { provider: 'gemini', modelId: 'gemini-3.8-flash' },
          { provider: 'gemini', modelId: 'gemini-4-hydrogen' },
        ]
      : [
          { provider: 'gemini', modelId: 'gemini-3.5-flash-lite' },
          { provider: 'groq', modelId: 'qwen/qwen3.8-27b' },
          { provider: 'gemini', modelId: 'gemini-3.8-flash' },
          { provider: 'gemini', modelId: 'gemini-4-hydrogen' },
        ];
  } else {
    ranked = [
      { provider: 'gemini', modelId: 'gemini-3.8-flash' },
      { provider: 'groq', modelId: 'qwen/qwen3.8-27b' },
      { provider: 'gemini', modelId: 'gemini-4-hydrogen' },
      { provider: 'openrouter', modelId: 'google/gemma-4-31b-it:free' },
    ];
  }

  const combined = [...ranked, ...FREE_FAILOVER_CHAIN];
  const seen = new Set<string>();
  return combined.filter((c) => {
    const key = `${c.provider}:${c.modelId}`;
    if (seen.has(key) || getSecretKeys(env, c.provider).length === 0) return false;
    seen.add(key);
    return true;
  });
}

const DEPRECATED_MODELS: Record<string, string> = {
  'gemini-2.5-flash': 'gemini-4-hydrogen',
  'gemini-2.0-flash': 'gemini-4-hydrogen',
  'gemini-1.5-flash': 'gemini-3.5-flash-lite',
  'llama-3.3-70b-versatile': 'openai/gpt-oss-20b',
};

// =============================================================================
// CORS Helpers
// =============================================================================

function getCorsHeaders(req: Request, env: Env): Record<string, string> {
  const origin = req.headers.get('Origin') || '';
  const allowed = (env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const allowOrigin = allowed.includes(origin) ? origin : allowed[0] || '';
  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function jsonResponse(
  body: Record<string, unknown>,
  status: number,
  cors: Record<string, string>
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...cors },
  });
}

// =============================================================================
// Firebase Auth RS256 JWT Verification (Web Crypto API — zero dependencies)
// =============================================================================

interface JwkCache {
  keys: JsonWebKey[];
  expiresAt: number;
}
let jwkCache: JwkCache | null = null;

function base64UrlToUint8Array(b64url: string): Uint8Array {
  const padded = b64url.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (b64url.length % 4)) % 4);
  const bin = atob(padded);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return arr;
}

async function getFirebaseJwks(): Promise<JsonWebKey[]> {
  if (jwkCache && Date.now() < jwkCache.expiresAt) {
    return jwkCache.keys;
  }
  const res = await fetch(
    'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'
  );
  if (!res.ok) throw new Error('Failed to fetch Firebase public keys.');
  const data = (await res.json()) as { keys?: JsonWebKey[] };
  const keys = data.keys || [];
  jwkCache = { keys, expiresAt: Date.now() + 60 * 60 * 1000 };
  return keys;
}

async function verifyFirebaseIdToken(
  token: string,
  projectId: string
): Promise<{ uid: string; email: string }> {
  const parts = token.split('.');
  if (parts.length !== 3) throw new Error('Malformed token.');

  const header = JSON.parse(new TextDecoder().decode(base64UrlToUint8Array(parts[0]))) as {
    alg?: string;
    kid?: string;
  };
  const payload = JSON.parse(new TextDecoder().decode(base64UrlToUint8Array(parts[1]))) as {
    iss?: string;
    aud?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    email?: string;
  };

  if (header.alg !== 'RS256' || !header.kid) throw new Error('Invalid token algorithm.');
  const nowSec = Math.floor(Date.now() / 1000);
  if (!payload.exp || payload.exp < nowSec) throw new Error('Token expired.');
  if (!payload.sub) throw new Error('Missing subject.');
  if (payload.aud !== projectId) throw new Error('Invalid token audience.');
  if (payload.iss !== `https://securetoken.google.com/${projectId}`) {
    throw new Error('Invalid token issuer.');
  }

  const jwks = await getFirebaseJwks();
  const jwk = jwks.find((k) => (k as { kid?: string }).kid === header.kid);
  if (!jwk) throw new Error('Signing key not found.');

  const cryptoKey = await crypto.subtle.importKey(
    'jwk',
    jwk,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['verify']
  );

  const signingInput = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
  const signature = base64UrlToUint8Array(parts[2]);
  const valid = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', cryptoKey, signature, signingInput);
  if (!valid) throw new Error('Invalid token signature.');

  return { uid: payload.sub, email: payload.email || '' };
}

// =============================================================================
// Firestore Approval & Quota Check (via caller's verified Firebase token)
// =============================================================================

interface VerifiedMember {
  uid: string;
  role: 'admin' | 'user';
  status: 'approved' | 'pending' | 'suspended';
  dailyLimit: number;
  dailyUsageDate: string;
  dailyUsageCount: number;
}

async function fetchApprovedMember(
  projectId: string,
  uid: string,
  idToken: string
): Promise<VerifiedMember | null> {
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/(default)/documents/users/${encodeURIComponent(uid)}`;

  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${idToken}` },
  });
  if (!res.ok) return null;

  const doc = (await res.json()) as {
    fields?: {
      role?: { stringValue?: string };
      status?: { stringValue?: string };
      dailyLimit?: { integerValue?: string };
      dailyUsage?: {
        mapValue?: {
          fields?: {
            date?: { stringValue?: string };
            count?: { integerValue?: string };
          };
        };
      };
    };
  };

  const f = doc.fields;
  if (!f) return null;

  const status = (f.status?.stringValue || 'pending') as VerifiedMember['status'];
  const role = f.role?.stringValue === 'admin' ? 'admin' : 'user';
  const dailyLimit = Number(f.dailyLimit?.integerValue ?? 30);
  const dailyUsageDate = f.dailyUsage?.mapValue?.fields?.date?.stringValue || '';
  const dailyUsageCount = Number(f.dailyUsage?.mapValue?.fields?.count?.integerValue ?? 0);

  return { uid, role, status, dailyLimit, dailyUsageDate, dailyUsageCount };
}

// =============================================================================
// Secret Lookup & Provider Streaming
// =============================================================================

/**
 * Multi-Key Pool: supports either a single API key OR comma-separated keys (key1,key2,key3)
 * with round-robin starting offset and automatic next-key failover on 429/402/5xx!
 */
function getSecretKeys(env: Env, provider: ProviderId): string[] {
  const map: Partial<Record<ProviderId, string | undefined>> = {
    gemini: env.GEMINI_API_KEY,
    groq: env.GROQ_API_KEY,
    cerebras: env.CEREBRAS_API_KEY,
    openrouter: env.OPENROUTER_API_KEY,
    mistral: env.MISTRAL_API_KEY,
    nvidia: env.NVIDIA_API_KEY,
    huggingface: env.HUGGINGFACE_API_KEY,
    cohere: env.COHERE_API_KEY,
    openai: env.OPENAI_API_KEY,
    anthropic: env.ANTHROPIC_API_KEY,
  };
  const raw = (map[provider] || '').trim();
  if (!raw || raw.toLowerCase() === 'none' || raw.toLowerCase() === 'disabled') return [];
  const keys = raw
    .split(',')
    .map((k) => k.trim())
    .filter((k) => k && k.toLowerCase() !== 'none' && k.toLowerCase() !== 'disabled');
  if (keys.length <= 1) return keys;
  // Rotate starting key across requests for balanced quota usage
  const start = Math.floor(Date.now() / 1000) % keys.length;
  return [...keys.slice(start), ...keys.slice(0, start)];
}

function getSecretKey(env: Env, provider: ProviderId): string {
  return getSecretKeys(env, provider)[0] || '';
}

function getConfiguredProviders(env: Env): Partial<Record<ProviderId, boolean>> {
  const providers: ProviderId[] = [
    'gemini',
    'groq',
    'cerebras',
    'openrouter',
    'mistral',
    'nvidia',
    'huggingface',
    'cohere',
    'openai',
    'anthropic',
  ];
  const result: Partial<Record<ProviderId, boolean>> = {};
  for (const p of providers) result[p] = Boolean(getSecretKey(env, p));
  return result;
}

const MODELS_ENDPOINTS: Partial<Record<ProviderId, string>> = {
  groq: 'https://api.groq.com/openai/v1/models',
  cerebras: 'https://api.cerebras.ai/v1/models',
  openrouter: 'https://openrouter.ai/api/v1/models',
  mistral: 'https://api.mistral.ai/v1/models',
  nvidia: 'https://integrate.api.nvidia.com/v1/models',
  huggingface: 'https://router.huggingface.co/v1/models',
  cohere: 'https://api.cohere.ai/compatibility/v1/models',
  openai: 'https://api.openai.com/v1/models',
};

async function fetchLiveModelsForProvider(
  env: Env,
  provider: ProviderId
): Promise<string[]> {
  const apiKey = getSecretKey(env, provider);
  if (!apiKey) return [];

  try {
    if (provider === 'gemini') {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}&pageSize=100`
      );
      if (!res.ok) return [];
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

    const endpoint = MODELS_ENDPOINTS[provider];
    if (!endpoint) return [];

    const res = await fetch(endpoint, {
      headers: { Authorization: `Bearer ${apiKey}` },
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { data?: Array<{ id?: string }> };
    let ids = (data.data || []).map((m) => m.id || '').filter(Boolean);

    if (provider === 'openrouter') {
      ids = ids.filter((id) => id.endsWith(':free'));
    } else if (provider === 'groq') {
      ids = ids.filter((id) => !/(whisper|tts|guard|playai)/i.test(id));
    } else if (provider === 'mistral') {
      ids = ids.filter((id) => !/(embed|ocr|moderation|voxtral)/i.test(id));
    } else if (provider === 'openai') {
      ids = ids.filter((id) => /^(gpt-|o1|o3|o4)/i.test(id));
    }

    return Array.from(new Set(ids)).sort();
  } catch {
    return [];
  }
}

async function openUpstreamStream(opts: {
  provider: ProviderId;
  modelId: string;
  apiKey: string;
  systemPrompt: string;
  messages: ChatTurn[];
  thinkingEffort: ThinkingEffort;
  enableWebSearch?: boolean;
  origin: string;
}): Promise<Response> {
  const effortDirective =
    opts.thinkingEffort === 'low'
      ? '\n\n[Response style: Be concise, fast, and direct.]'
      : opts.thinkingEffort === 'high'
        ? '\n\n[Response style: Think deeply, reason step-by-step, verify edge cases, and give a thorough, well-structured answer.]'
        : '';
  const finalSystemPrompt = `${opts.systemPrompt}${effortDirective}`;

  if (opts.provider === 'gemini') {
    const model = DEPRECATED_MODELS[opts.modelId] || opts.modelId;
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model
    )}:streamGenerateContent?alt=sse&key=${encodeURIComponent(opts.apiKey)}`;
    const thinkingBudget =
      opts.thinkingEffort === 'low' ? 0 : opts.thinkingEffort === 'high' ? 8192 : 2048;
    return fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: finalSystemPrompt }] },
        generationConfig: {
          thinkingConfig: { thinkingBudget },
        },
        ...(opts.enableWebSearch ? { tools: [{ google_search: {} }] } : {}),
        contents: opts.messages.slice(-30).map((m) => {
          const parts: Array<Record<string, unknown>> = [];
          for (const att of m.attachments || []) {
            if (att.kind === 'image' && att.dataUrl) {
              const parsed = parseDataUrl(att.dataUrl);
              if (parsed) {
                parts.push({
                  inlineData: { mimeType: parsed.mimeType, data: parsed.base64 },
                });
              }
            }
          }
          const text = buildTextWithFiles(m);
          if (text || parts.length === 0) {
            parts.push({ text: text || 'Please describe this image.' });
          }
          return {
            role: m.role === 'assistant' ? 'model' : 'user',
            parts,
          };
        }),
      }),
    });
  }

  if (opts.provider === 'anthropic') {
    return fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': opts.apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: opts.modelId,
        max_tokens: opts.thinkingEffort === 'high' ? 8192 : 4096,
        stream: true,
        system: finalSystemPrompt,
        messages: opts.messages.slice(-30).map((m) => {
          const images = (m.attachments || []).filter((a) => a.kind === 'image' && a.dataUrl);
          const text = buildTextWithFiles(m);
          if (images.length === 0) {
            return { role: m.role, content: text };
          }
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
    });
  }

  const endpoint = OPENAI_ENDPOINTS[opts.provider];
  if (!endpoint) throw new Error(`Unsupported provider: ${opts.provider}`);

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${opts.apiKey}`,
  };
  if (opts.provider === 'openrouter') {
    headers['HTTP-Referer'] = opts.origin || 'https://aminmoeinian.github.io';
    headers['X-Title'] = 'Hearth AI Family Assistant';
  }

  const effectiveModelId = DEPRECATED_MODELS[opts.modelId] || opts.modelId;
  return fetch(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model: effectiveModelId,
      stream: true,
      stream_options: { include_usage: true },
      messages: [
        { role: 'system', content: finalSystemPrompt },
        ...opts.messages.slice(-30).map((m) => {
          const images = (m.attachments || []).filter((a) => a.kind === 'image' && a.dataUrl);
          const text = buildTextWithFiles(m);
          if (images.length === 0) {
            return { role: m.role, content: text };
          }
          const parts: Array<Record<string, unknown>> = [
            { type: 'text', text: text || 'Please analyze this image.' },
            ...images.map((img) => ({
              type: 'image_url',
              image_url: { url: img.dataUrl },
            })),
          ];
          return { role: m.role, content: parts };
        }),
      ],
    }),
  });
}

function normalizeSseStream(
  upstream: Response,
  provider: ProviderId,
  routedMeta?: { provider: ProviderId; modelId: string }
): ReadableStream {
  const reader = upstream.body!.getReader();
  const decoder = new TextDecoder('utf-8');
  const encoder = new TextEncoder();
  let buffer = '';
  let inputTokens = 0;
  let outputTokens = 0;
  let totalTokens = 0;
  let sentRouted = false;

  return new ReadableStream({
    async pull(controller) {
      if (routedMeta && !sentRouted) {
        sentRouted = true;
        controller.enqueue(
          encoder.encode(`data: ${JSON.stringify({ routed: routedMeta })}\n\n`)
        );
      }
      while (true) {
        const { value, done } = await reader.read();
        if (done) {
          const usagePayload =
            totalTokens > 0 || inputTokens > 0 || outputTokens > 0
              ? {
                  inputTokens,
                  outputTokens,
                  totalTokens: totalTokens || inputTokens + outputTokens,
                }
              : undefined;
          controller.enqueue(
            encoder.encode(
              `data: ${JSON.stringify({ done: true, ...(usagePayload ? { usage: usagePayload } : {}) })}\n\n`
            )
          );
          controller.close();
          return;
        }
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
            let token = '';
            if (provider === 'gemini') {
              const parts = parsed?.candidates?.[0]?.content?.parts;
              if (Array.isArray(parts)) {
                token = parts.map((p: { text?: string }) => p?.text || '').join('');
              }
              if (parsed?.usageMetadata) {
                inputTokens = Number(parsed.usageMetadata.promptTokenCount || inputTokens);
                outputTokens = Number(parsed.usageMetadata.candidatesTokenCount || outputTokens);
                totalTokens = Number(
                  parsed.usageMetadata.totalTokenCount || inputTokens + outputTokens
                );
              }
            } else if (provider === 'anthropic') {
              if (parsed?.type === 'content_block_delta' && typeof parsed?.delta?.text === 'string') {
                token = parsed.delta.text;
              }
              if (parsed?.type === 'message_start' && parsed?.message?.usage) {
                inputTokens = Number(parsed.message.usage.input_tokens || inputTokens);
              }
              if (parsed?.type === 'message_delta' && parsed?.usage) {
                outputTokens = Number(parsed.usage.output_tokens || outputTokens);
                totalTokens = inputTokens + outputTokens;
              }
            } else {
              token = parsed?.choices?.[0]?.delta?.content || '';
              if (parsed?.usage) {
                inputTokens = Number(parsed.usage.prompt_tokens || inputTokens);
                outputTokens = Number(parsed.usage.completion_tokens || outputTokens);
                totalTokens = Number(parsed.usage.total_tokens || inputTokens + outputTokens);
              }
            }
            if (token) {
              controller.enqueue(encoder.encode(`data: ${JSON.stringify({ token })}\n\n`));
            }
          } catch {
            // ignore partial JSON
          }
        }
      }
    },
    cancel() {
      reader.cancel();
    },
  });
}

// =============================================================================
// Main Worker Entrypoint
// =============================================================================

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const cors = getCorsHeaders(req, env);
    if (req.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: cors });
    }

    const url = new URL(req.url);

    // 1. Public-safe status endpoint (returns ONLY booleans, NEVER key values!)
    if (url.pathname === '/status' && req.method === 'GET') {
      return jsonResponse(
        {
          ok: true,
          providers: getConfiguredProviders(env),
          driveConnected: Boolean(env.DRIVE_BRIDGE_URL && env.DRIVE_BRIDGE_SECRET),
        },
        200,
        cors
      );
    }

    // 1b. Authenticated Google Drive Storage Proxy (`POST /drive/upload` & `POST /drive/download`)
    if ((url.pathname === '/drive/upload' || url.pathname === '/drive/download') && req.method === 'POST') {
      if (!env.DRIVE_BRIDGE_URL || !env.DRIVE_BRIDGE_SECRET) {
        return jsonResponse({ error: 'Google Drive bridge not configured yet.' }, 503, cors);
      }
      const authHeader = req.headers.get('Authorization') || '';
      if (!authHeader.startsWith('Bearer ')) {
        return jsonResponse({ error: 'Missing Authorization Bearer token.' }, 401, cors);
      }
      const idToken = authHeader.slice(7).trim();
      let verified: { uid: string; email: string };
      try {
        verified = await verifyFirebaseIdToken(idToken, env.FIREBASE_PROJECT_ID);
      } catch {
        return jsonResponse({ error: 'Invalid auth token.' }, 401, cors);
      }
      const member = await fetchApprovedMember(env.FIREBASE_PROJECT_ID, verified.uid, idToken);
      if (!member || member.status !== 'approved') {
        return jsonResponse({ error: 'Account not approved.' }, 403, cors);
      }

      const payload = (await req.json().catch(() => ({}))) as Record<string, unknown>;
      const bridgeRes = await fetch(env.DRIVE_BRIDGE_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...payload,
          action: url.pathname === '/drive/upload' ? 'upload' : 'download',
          uid: verified.uid,
          secret: env.DRIVE_BRIDGE_SECRET,
        }),
      });
      const data = (await bridgeRes.json().catch(() => ({ ok: false, error: 'Invalid Drive response' }))) as Record<
        string,
        unknown
      >;
      return jsonResponse(data, data.ok ? 200 : 502, cors);
    }

    // 2. Live model discovery across all configured providers (returns ONLY model IDs, NEVER keys!)
    if (url.pathname === '/models' && req.method === 'GET') {
      const targetProviders: ProviderId[] = [
        'gemini',
        'groq',
        'openrouter',
        'mistral',
        'huggingface',
        'nvidia',
        'cohere',
        'cerebras',
        'openai',
      ];
      const entries = await Promise.all(
        targetProviders.map(async (p) => [p, await fetchLiveModelsForProvider(env, p)] as const)
      );
      const modelsByProvider: Partial<Record<ProviderId, string[]>> = {};
      for (const [p, list] of entries) {
        if (list.length > 0) modelsByProvider[p] = list;
      }
      return jsonResponse({ ok: true, models: modelsByProvider }, 200, cors);
    }

    // 3. Authenticated chat proxy (`POST /chat`)
    if (url.pathname !== '/chat' || req.method !== 'POST') {
      return jsonResponse({ error: 'Not found.' }, 404, cors);
    }

    const authHeader = req.headers.get('Authorization') || '';
    if (!authHeader.startsWith('Bearer ')) {
      return jsonResponse({ error: 'Missing Authorization Bearer token.' }, 401, cors);
    }
    const idToken = authHeader.slice(7).trim();

    let verified: { uid: string; email: string };
    try {
      verified = await verifyFirebaseIdToken(idToken, env.FIREBASE_PROJECT_ID);
    } catch (err) {
      return jsonResponse(
        { error: err instanceof Error ? err.message : 'Invalid auth token.' },
        401,
        cors
      );
    }

    const member = await fetchApprovedMember(env.FIREBASE_PROJECT_ID, verified.uid, idToken);
    if (!member || member.status !== 'approved') {
      return jsonResponse(
        { error: 'Your account is not approved by the family administrator.' },
        403,
        cors
      );
    }

    const today = new Date().toISOString().slice(0, 10);
    const usedToday = member.dailyUsageDate === today ? member.dailyUsageCount : 0;
    if (member.role !== 'admin' && usedToday >= member.dailyLimit) {
      return jsonResponse(
        {
          error: `You have reached your daily limit of ${member.dailyLimit} shared family messages. Add your own free key in Settings → My Models & Keys to continue unlimited.`,
        },
        429,
        cors
      );
    }

    const body = (await req.json().catch(() => null)) as {
      provider?: ProviderId;
      modelId?: string;
      systemPrompt?: string;
      messages?: ChatTurn[];
      thinkingEffort?: ThinkingEffort;
      enableWebSearch?: boolean;
      supportsFailover?: boolean;
    } | null;

    if (!body || !body.provider || !body.modelId || !Array.isArray(body.messages)) {
      return jsonResponse({ error: 'Invalid chat request payload.' }, 400, cors);
    }

    const effort: ThinkingEffort =
      body.thinkingEffort === 'low' || body.thinkingEffort === 'high'
        ? body.thinkingEffort
        : 'medium';

    const isAuto = body.provider === 'auto' || body.modelId === 'auto';
    const candidates: Array<{ provider: ProviderId; modelId: string }> = isAuto
      ? pickAutoCandidates(body.messages, effort, Boolean(body.enableWebSearch), env)
      : [{ provider: body.provider, modelId: body.modelId }];

    if (!isAuto && body.supportsFailover !== false) {
      for (const fb of FREE_FAILOVER_CHAIN) {
        if (
          (fb.provider !== body.provider || fb.modelId !== body.modelId) &&
          getSecretKeys(env, fb.provider).length > 0
        ) {
          candidates.push(fb);
        }
      }
    }

    let lastError = 'No API key is configured on the secure proxy for this provider yet.';
    for (const c of candidates) {
      const apiKeys = getSecretKeys(env, c.provider);
      if (apiKeys.length === 0) continue;

      for (const apiKey of apiKeys) {
        const upstream = await openUpstreamStream({
          provider: c.provider,
          modelId: c.modelId,
          apiKey,
          systemPrompt: (body.systemPrompt || '').slice(0, 40000),
          messages: body.messages,
          thinkingEffort: effort,
          enableWebSearch: Boolean(body.enableWebSearch),
          origin: req.headers.get('Origin') || '',
        });

        if (upstream.ok && upstream.body) {
          return new Response(
            normalizeSseStream(upstream, c.provider, { provider: c.provider, modelId: c.modelId }),
            {
              status: 200,
              headers: {
                'Content-Type': 'text/event-stream; charset=utf-8',
                'Cache-Control': 'no-cache, no-transform',
                ...cors,
              },
            }
          );
        }

        const errText = await upstream.text().catch(() => '');
        lastError = errText.slice(0, 240) || `Provider ${c.provider} returned HTTP ${upstream.status}`;
        const retryable =
          upstream.status === 402 ||
          upstream.status === 403 ||
          upstream.status === 404 ||
          upstream.status === 429 ||
          upstream.status >= 500 ||
          errText.includes('model_not_found');
        if (!retryable) {
          return jsonResponse({ error: lastError }, upstream.status, cors);
        }
      }
    }

    return jsonResponse({ error: lastError }, 502, cors);
  },
};
