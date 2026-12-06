import { PROVIDER_REGISTRY, type ProviderId } from './models';

export interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

export interface StreamRequestOptions {
  provider: ProviderId;
  modelId: string;
  apiKey: string;
  systemPrompt: string;
  messages: ChatTurn[];
  customBaseUrl?: string;
  temperature?: number;
  maxTokens?: number;
  onToken: (token: string) => void;
  signal?: AbortSignal;
}

export class ProviderHttpError extends Error {
  constructor(
    public readonly status: number,
    public readonly provider: ProviderId,
    message: string
  ) {
    super(message);
    this.name = 'ProviderHttpError';
  }
}

/**
 * Streams a chat completion from Gemini, Anthropic, or any OpenAI-compatible
 * endpoint (OpenAI, Groq, OpenRouter, Mistral, Cerebras, NVIDIA, HuggingFace,
 * FreeLLMAPI) and invokes `onToken` for each text delta.
 */
export async function streamFromProvider(opts: StreamRequestOptions): Promise<string> {
  const config = PROVIDER_REGISTRY[opts.provider];
  if (!config) {
    throw new Error(`Unsupported provider: ${opts.provider}`);
  }

  switch (config.wireFormat) {
    case 'gemini':
      return streamGemini(opts, config.baseUrl);
    case 'anthropic':
      return streamAnthropic(opts, config.baseUrl);
    case 'openai-compatible': {
      const baseUrl =
        opts.provider === 'freellmapi' && opts.customBaseUrl
          ? opts.customBaseUrl.replace(/\/+$/, '')
          : config.baseUrl;
      return streamOpenAICompatible(opts, baseUrl, config.extraHeaders);
    }
  }
}

async function streamGemini(opts: StreamRequestOptions, baseUrl: string): Promise<string> {
  const url = `${baseUrl}/models/${encodeURIComponent(opts.modelId)}:streamGenerateContent?alt=sse&key=${encodeURIComponent(opts.apiKey)}`;

  const contents = opts.messages.map((m) => ({
    role: m.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: m.content }],
  }));

  const body: Record<string, unknown> = {
    contents,
    generationConfig: {
      temperature: opts.temperature ?? 0.7,
      maxOutputTokens: opts.maxTokens ?? 4096,
    },
  };

  if (opts.systemPrompt.trim()) {
    body.systemInstruction = {
      parts: [{ text: opts.systemPrompt }],
    };
  }

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: opts.signal,
  });

  if (!res.ok) {
    const errText = await safeReadText(res);
    throw new ProviderHttpError(res.status, 'gemini', `Gemini error (${res.status}): ${errText}`);
  }

  let fullText = '';
  await consumeSseLines(res, (dataLine) => {
    try {
      const parsed = JSON.parse(dataLine);
      const parts = parsed?.candidates?.[0]?.content?.parts;
      if (Array.isArray(parts)) {
        for (const part of parts) {
          if (typeof part?.text === 'string' && part.text.length > 0) {
            fullText += part.text;
            opts.onToken(part.text);
          }
        }
      }
    } catch {
      // Ignore partial/keepalive frames
    }
  });

  return fullText;
}

async function streamAnthropic(opts: StreamRequestOptions, baseUrl: string): Promise<string> {
  const url = `${baseUrl}/messages`;

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': opts.apiKey,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: opts.modelId,
      max_tokens: opts.maxTokens ?? 4096,
      temperature: opts.temperature ?? 0.7,
      stream: true,
      ...(opts.systemPrompt.trim() ? { system: opts.systemPrompt } : {}),
      messages: opts.messages.map((m) => ({
        role: m.role,
        content: m.content,
      })),
    }),
    signal: opts.signal,
  });

  if (!res.ok) {
    const errText = await safeReadText(res);
    throw new ProviderHttpError(
      res.status,
      'anthropic',
      `Anthropic error (${res.status}): ${errText}`
    );
  }

  let fullText = '';
  await consumeSseLines(res, (dataLine) => {
    try {
      const parsed = JSON.parse(dataLine);
      if (parsed?.type === 'content_block_delta' && parsed?.delta?.type === 'text_delta') {
        const text = parsed.delta.text;
        if (typeof text === 'string' && text.length > 0) {
          fullText += text;
          opts.onToken(text);
        }
      }
    } catch {
      // Ignore non-JSON frames
    }
  });

  return fullText;
}

async function streamOpenAICompatible(
  opts: StreamRequestOptions,
  baseUrl: string,
  extraHeaders?: Record<string, string>
): Promise<string> {
  const url = `${baseUrl}/chat/completions`;

  const messages: Array<{ role: string; content: string }> = [];
  if (opts.systemPrompt.trim()) {
    messages.push({ role: 'system', content: opts.systemPrompt });
  }
  for (const m of opts.messages) {
    messages.push({ role: m.role, content: m.content });
  }

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${opts.apiKey}`,
      ...(extraHeaders ?? {}),
    },
    body: JSON.stringify({
      model: opts.modelId,
      messages,
      temperature: opts.temperature ?? 0.7,
      max_tokens: opts.maxTokens ?? 4096,
      stream: true,
    }),
    signal: opts.signal,
  });

  if (!res.ok) {
    const errText = await safeReadText(res);
    throw new ProviderHttpError(
      res.status,
      opts.provider,
      `${opts.provider} error (${res.status}): ${errText}`
    );
  }

  let fullText = '';
  await consumeSseLines(res, (dataLine) => {
    if (dataLine === '[DONE]') return;
    try {
      const parsed = JSON.parse(dataLine);
      const delta = parsed?.choices?.[0]?.delta;
      const token = delta?.content;
      if (typeof token === 'string' && token.length > 0) {
        fullText += token;
        opts.onToken(token);
      }
    } catch {
      // Ignore partial frames
    }
  });

  return fullText;
}

/**
 * Lightweight non-streaming helper used by `extractMemories`.
 */
export async function completeOnce(opts: Omit<StreamRequestOptions, 'onToken'>): Promise<string> {
  let acc = '';
  await streamFromProvider({
    ...opts,
    onToken: (t) => {
      acc += t;
    },
  });
  return acc;
}

async function consumeSseLines(
  res: Response,
  onData: (payload: string) => void
): Promise<void> {
  if (!res.body) return;
  const reader = res.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? '';

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line || line.startsWith(':')) continue;
        if (line.startsWith('data:')) {
          const payload = line.slice(5).trim();
          if (payload) onData(payload);
        }
      }
    }

    // Flush remaining buffer
    const tail = buffer.trim();
    if (tail.startsWith('data:')) {
      const payload = tail.slice(5).trim();
      if (payload) onData(payload);
    }
  } finally {
    reader.releaseLock();
  }
}

async function safeReadText(res: Response): Promise<string> {
  try {
    const text = await res.text();
    return text.slice(0, 400);
  } catch {
    return res.statusText || 'Unknown upstream error';
  }
}
