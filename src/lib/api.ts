import { auth, firebaseConfig } from './firebase';

function getFunctionsBaseUrl(): string {
  const configured = (import.meta.env.VITE_FUNCTIONS_BASE_URL || '').trim();
  if (configured) {
    return configured.replace(/\/+$/, '');
  }
  const projectId = firebaseConfig.projectId;
  if (!projectId) {
    throw new Error('Firebase project ID is not configured.');
  }
  return `https://us-central1-${projectId}.cloudfunctions.net`;
}

async function getIdToken(): Promise<string> {
  const user = auth?.currentUser;
  if (!user) throw new Error('You must be signed in.');
  return user.getIdToken();
}

export interface StreamChatParams {
  modelId: string;
  messages: Array<{ role: 'user' | 'assistant'; content: string }>;
  projectId?: string | null;
  includeMemories?: boolean;
  signal?: AbortSignal;
  onToken: (token: string) => void;
  onMeta?: (meta: { fallback?: boolean; provider?: string; modelId?: string }) => void;
  onDone?: (info: { dailyUsage?: { date: string; count: number }; dailyLimit?: number }) => void;
}

/**
 * Streams a chat completion through the authenticated Firebase Cloud Function
 * `chatProxy`. No AI API keys ever touch the browser.
 */
export async function streamChatCompletion(params: StreamChatParams): Promise<string> {
  const token = await getIdToken();
  const url = `${getFunctionsBaseUrl()}/chatProxy`;

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      modelId: params.modelId,
      messages: params.messages,
      projectId: params.projectId ?? null,
      includeMemories: params.includeMemories ?? true,
    }),
    signal: params.signal,
  });

  if (!response.ok) {
    let message = `Request failed (${response.status})`;
    try {
      const errJson = (await response.json()) as { error?: string };
      if (errJson?.error) message = errJson.error;
    } catch {
      // keep default message
    }
    throw new Error(message);
  }

  if (!response.body) {
    throw new Error('Streaming response body unavailable.');
  }

  const reader = response.body.getReader();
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

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line.startsWith('data:')) continue;
        const jsonStr = line.slice(5).trim();
        if (!jsonStr) continue;

        let evt: {
          token?: string;
          error?: string;
          done?: boolean;
          meta?: { fallback?: boolean; provider?: string; modelId?: string };
          dailyUsage?: { date: string; count: number };
          dailyLimit?: number;
        };

        try {
          evt = JSON.parse(jsonStr);
        } catch {
          continue;
        }

        if (evt.error) {
          throw new Error(evt.error);
        }
        if (evt.meta && params.onMeta) {
          params.onMeta(evt.meta);
        }
        if (typeof evt.token === 'string') {
          fullText += evt.token;
          params.onToken(evt.token);
        }
        if (evt.done && params.onDone) {
          params.onDone({
            dailyUsage: evt.dailyUsage,
            dailyLimit: evt.dailyLimit,
          });
        }
      }
    }
  } finally {
    reader.releaseLock();
  }

  return fullText;
}

/**
 * Asynchronously asks the backend to extract any durable user facts/preferences
 * from the latest exchange and persist them in `users/{uid}/memories`.
 */
export async function triggerMemoryExtraction(payload: {
  userMessage: string;
  assistantMessage: string;
  chatId: string;
}): Promise<Array<{ id: string; content: string; category: string }>> {
  try {
    const token = await getIdToken();
    const res = await fetch(`${getFunctionsBaseUrl()}/extractMemories`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(payload),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as {
      added?: Array<{ id: string; content: string; category: string }>;
    };
    return Array.isArray(data.added) ? data.added : [];
  } catch {
    return [];
  }
}

/**
 * Calls the admin-only Cloud Function to permanently remove a user from both
 * Firebase Auth and Firestore.
 */
export async function callAdminDeleteUser(targetUid: string): Promise<void> {
  const token = await getIdToken();
  const res = await fetch(`${getFunctionsBaseUrl()}/adminManageUser`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ action: 'delete', targetUid }),
  });

  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error || `Failed to delete user (${res.status})`);
  }
}
