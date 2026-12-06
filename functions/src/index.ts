import * as admin from 'firebase-admin';
import { onRequest } from 'firebase-functions/v2/https';
import { defineSecret, defineString } from 'firebase-functions/params';
import type { Request, Response } from 'express';
import {
  DEFAULT_MODEL_CATALOG,
  FREE_FAILOVER_CHAIN,
  type ModelCatalogItem,
  type ProviderId,
} from './models';
import {
  completeOnce,
  ProviderHttpError,
  streamFromProvider,
  type ChatTurn,
} from './providers';

admin.initializeApp();
const db = admin.firestore();

// =============================================================================
// Firebase Secret Manager Declarations (ZERO secrets in frontend or git!)
// Set these with: firebase functions:secrets:set <SECRET_NAME>
// =============================================================================
const GEMINI_API_KEY = defineSecret('GEMINI_API_KEY');
const GROQ_API_KEY = defineSecret('GROQ_API_KEY');
const OPENROUTER_API_KEY = defineSecret('OPENROUTER_API_KEY');
const MISTRAL_API_KEY = defineSecret('MISTRAL_API_KEY');
const CEREBRAS_API_KEY = defineSecret('CEREBRAS_API_KEY');
const NVIDIA_API_KEY = defineSecret('NVIDIA_API_KEY');
const HUGGINGFACE_API_KEY = defineSecret('HUGGINGFACE_API_KEY');
const FREELMAPI_API_KEY = defineSecret('FREELMAPI_API_KEY');
const OPENAI_API_KEY = defineSecret('OPENAI_API_KEY');
const ANTHROPIC_API_KEY = defineSecret('ANTHROPIC_API_KEY');

// Optional custom base URL for a self-hosted FreeLLMAPI router
const FREELMAPI_BASE_URL = defineString('FREELMAPI_BASE_URL', {
  default: '',
  description: 'Optional /v1 base URL for a self-hosted FreeLLMAPI gateway',
});

const ALL_SECRETS = [
  GEMINI_API_KEY,
  GROQ_API_KEY,
  OPENROUTER_API_KEY,
  MISTRAL_API_KEY,
  CEREBRAS_API_KEY,
  NVIDIA_API_KEY,
  HUGGINGFACE_API_KEY,
  FREELMAPI_API_KEY,
  OPENAI_API_KEY,
  ANTHROPIC_API_KEY,
];

function getProviderApiKey(provider: ProviderId): string {
  const map: Record<ProviderId, () => string> = {
    gemini: () => GEMINI_API_KEY.value(),
    groq: () => GROQ_API_KEY.value(),
    openrouter: () => OPENROUTER_API_KEY.value(),
    mistral: () => MISTRAL_API_KEY.value(),
    cerebras: () => CEREBRAS_API_KEY.value(),
    nvidia: () => NVIDIA_API_KEY.value(),
    huggingface: () => HUGGINGFACE_API_KEY.value(),
    freellmapi: () => FREELMAPI_API_KEY.value(),
    openai: () => OPENAI_API_KEY.value(),
    anthropic: () => ANTHROPIC_API_KEY.value(),
  };

  try {
    return (map[provider]() || '').trim();
  } catch {
    return '';
  }
}

function getTodayDateUtc(): string {
  return new Date().toISOString().slice(0, 10);
}

interface VerifiedUser {
  uid: string;
  role: 'user' | 'admin';
  status: 'pending' | 'approved' | 'suspended';
  dailyLimit: number;
  memoryEnabled: boolean;
}

/**
 * Verifies the Firebase Auth Bearer token and enforces `status === 'approved'`.
 */
async function authenticateAndVerifyUser(
  req: Request,
  res: Response
): Promise<VerifiedUser | null> {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Missing Authorization Bearer token.' });
    return null;
  }

  const idToken = authHeader.slice(7).trim();
  let decoded: admin.auth.DecodedIdToken;
  try {
    decoded = await admin.auth().verifyIdToken(idToken);
  } catch {
    res.status(401).json({ error: 'Invalid or expired authentication token.' });
    return null;
  }

  const userSnap = await db.collection('users').doc(decoded.uid).get();
  if (!userSnap.exists) {
    res.status(403).json({
      error: 'Account profile not found. Please wait for admin approval.',
      code: 'ACCOUNT_NOT_APPROVED',
    });
    return null;
  }

  const data = userSnap.data()!;
  const status = data.status as VerifiedUser['status'];
  const role = data.role === 'admin' ? 'admin' : 'user';

  if (status !== 'approved') {
    res.status(403).json({
      error:
        status === 'suspended'
          ? 'Your account has been suspended by the administrator.'
          : 'Your account is pending administrator approval.',
      code: status === 'suspended' ? 'ACCOUNT_SUSPENDED' : 'ACCOUNT_PENDING',
    });
    return null;
  }

  return {
    uid: decoded.uid,
    role,
    status,
    dailyLimit: typeof data.dailyLimit === 'number' ? data.dailyLimit : 30,
    memoryEnabled: data.memoryEnabled !== false,
  };
}

async function loadModelCatalog(): Promise<ModelCatalogItem[]> {
  try {
    const snap = await db.collection('config').doc('models').get();
    if (snap.exists && Array.isArray(snap.data()?.items) && snap.data()!.items.length > 0) {
      return snap.data()!.items as ModelCatalogItem[];
    }
  } catch {
    // Fall back to default catalog
  }
  return DEFAULT_MODEL_CATALOG;
}

function writeSseEvent(res: Response, payload: Record<string, unknown>): void {
  res.write(`data: ${JSON.stringify(payload)}\n\n`);
}

function buildSystemPrompt(opts: {
  projectInstructions?: string;
  projectContextFiles?: Array<{ name: string; content: string }>;
  memories?: string[];
}): string {
  const sections: string[] = [
    'You are a warm, helpful, thoughtful, and family-friendly AI assistant. Give clear, accurate, well-structured answers using Markdown when helpful. Keep tone welcoming and accessible for both technical and non-technical family members.',
  ];

  if (opts.memories && opts.memories.length > 0) {
    sections.push(
      '### Remembered Context About This User\nUse these saved preferences and facts naturally when relevant (do not awkwardly announce them unless asked):\n' +
        opts.memories.map((m) => `- ${m}`).join('\n')
    );
  }

  if (opts.projectInstructions && opts.projectInstructions.trim()) {
    sections.push(`### Project Custom Instructions\n${opts.projectInstructions.trim()}`);
  }

  if (opts.projectContextFiles && opts.projectContextFiles.length > 0) {
    const filesBlock = opts.projectContextFiles
      .map((f) => `--- File: ${f.name} ---\n${f.content.slice(0, 15000)}`)
      .join('\n\n');
    sections.push(
      `### Project Reference Documents\nUse the following uploaded documents to answer questions accurately:\n\n${filesBlock}`
    );
  }

  return sections.join('\n\n');
}

// =============================================================================
// 1. chatProxy — Authenticated, Quota-Enforced, Streaming Multi-Provider Proxy
// =============================================================================
export const chatProxy = onRequest(
  {
    region: 'us-central1',
    cors: true,
    timeoutSeconds: 180,
    memory: '512MiB',
    secrets: ALL_SECRETS,
  },
  async (req, res) => {
    if (req.method !== 'POST') {
      res.status(405).json({ error: 'Method not allowed. Use POST.' });
      return;
    }

    // 1. Verify Firebase Auth ID token & Firestore status === 'approved'
    const user = await authenticateAndVerifyUser(req, res);
    if (!user) return;

    // 2. Parse & validate request body
    const body = req.body as {
      modelId?: string;
      messages?: ChatTurn[];
      projectId?: string | null;
      includeMemories?: boolean;
    };

    if (!body || !Array.isArray(body.messages) || body.messages.length === 0) {
      res.status(400).json({ error: 'Request must include a non-empty messages array.' });
      return;
    }

    const sanitizedMessages: ChatTurn[] = body.messages
      .slice(-30)
      .filter(
        (m) =>
          m &&
          (m.role === 'user' || m.role === 'assistant') &&
          typeof m.content === 'string' &&
          m.content.trim().length > 0
      )
      .map((m) => ({
        role: m.role,
        content: m.content.slice(0, 32000),
      }));

    if (sanitizedMessages.length === 0) {
      res.status(400).json({ error: 'No valid messages provided.' });
      return;
    }

    // 3. Resolve selected model from Firestore config/models
    const catalog = await loadModelCatalog();
    const selectedModel =
      catalog.find((m) => m.id === body.modelId) ||
      catalog.find((m) => m.enabled) ||
      DEFAULT_MODEL_CATALOG[0];

    if (!selectedModel.enabled && user.role !== 'admin') {
      res.status(403).json({ error: 'Selected model is currently disabled by the administrator.' });
      return;
    }

    // 4. Atomically check & increment daily message quota
    const today = getTodayDateUtc();
    const userRef = db.collection('users').doc(user.uid);
    let updatedUsage = { date: today, count: 0 };

    try {
      updatedUsage = await db.runTransaction(async (tx) => {
        const snap = await tx.get(userRef);
        const data = snap.data() || {};
        const limit = typeof data.dailyLimit === 'number' ? data.dailyLimit : 30;
        const current = data.dailyUsage as { date?: string; count?: number } | undefined;
        const currentCount = current?.date === today ? Number(current.count || 0) : 0;

        // Admins with limit 0 are unlimited; regular users are capped at `limit`
        if (user.role !== 'admin' && currentCount >= limit) {
          throw new Error('QUOTA_EXCEEDED');
        }

        const nextUsage = { date: today, count: currentCount + 1 };
        tx.update(userRef, {
          dailyUsage: nextUsage,
          lastLoginAt: admin.firestore.FieldValue.serverTimestamp(),
        });
        return nextUsage;
      });
    } catch (err) {
      if (err instanceof Error && err.message === 'QUOTA_EXCEEDED') {
        res.status(429).json({
          error: `You have reached your daily limit of ${user.dailyLimit} messages. Your quota resets tomorrow (UTC), or ask the family admin to increase your limit.`,
          code: 'QUOTA_EXCEEDED',
        });
        return;
      }
      res.status(500).json({ error: 'Failed to verify daily quota.' });
      return;
    }

    // 5. Load optional Project context and Persistent User Memories from Firestore
    let projectInstructions = '';
    let projectContextFiles: Array<{ name: string; content: string }> = [];
    let memories: string[] = [];

    const contextPromises: Promise<void>[] = [];

    if (body.projectId && typeof body.projectId === 'string') {
      contextPromises.push(
        db
          .collection('users')
          .doc(user.uid)
          .collection('projects')
          .doc(body.projectId)
          .get()
          .then((snap) => {
            if (snap.exists) {
              const pData = snap.data()!;
              projectInstructions = String(pData.systemInstructions || '');
              if (Array.isArray(pData.contextFiles)) {
                projectContextFiles = pData.contextFiles
                  .filter((f) => f && typeof f.content === 'string')
                  .slice(0, 6)
                  .map((f) => ({ name: String(f.name || 'Document'), content: String(f.content) }));
              }
            }
          })
          .catch(() => {})
      );
    }

    if (user.memoryEnabled && body.includeMemories !== false) {
      contextPromises.push(
        db
          .collection('users')
          .doc(user.uid)
          .collection('memories')
          .orderBy('updatedAt', 'desc')
          .limit(25)
          .get()
          .then((snap) => {
            memories = snap.docs
              .map((d) => String(d.data().content || '').trim())
              .filter(Boolean);
          })
          .catch(() => {})
      );
    }

    await Promise.all(contextPromises);

    const systemPrompt = buildSystemPrompt({
      projectInstructions,
      projectContextFiles,
      memories,
    });

    // 6. Prepare candidate provider attempts (primary + optional free-tier failover)
    const candidates: Array<{ provider: ProviderId; modelId: string; isFallback: boolean }> = [
      { provider: selectedModel.provider, modelId: selectedModel.modelId, isFallback: false },
    ];

    if (selectedModel.supportsFailover) {
      for (const fb of FREE_FAILOVER_CHAIN) {
        if (fb.provider !== selectedModel.provider || fb.modelId !== selectedModel.modelId) {
          if (getProviderApiKey(fb.provider)) {
            candidates.push({ ...fb, isFallback: true });
          }
        }
      }
    }

    // 7. Stream response via Server-Sent Events (SSE)
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const abortController = new AbortController();
    req.on('close', () => abortController.abort());

    let streamedAnyToken = false;
    let lastErrorMessage = 'No configured API key found for this model.';

    for (const candidate of candidates) {
      const apiKey = getProviderApiKey(candidate.provider);
      if (!apiKey) {
        lastErrorMessage = `API key not configured for ${candidate.provider}. Ask the admin to set its secret in Firebase Secret Manager.`;
        continue;
      }

      try {
        if (candidate.isFallback) {
          writeSseEvent(res, {
            meta: {
              fallback: true,
              provider: candidate.provider,
              modelId: candidate.modelId,
            },
          });
        }

        await streamFromProvider({
          provider: candidate.provider,
          modelId: candidate.modelId,
          apiKey,
          customBaseUrl: FREELMAPI_BASE_URL.value(),
          systemPrompt,
          messages: sanitizedMessages,
          signal: abortController.signal,
          onToken: (token) => {
            streamedAnyToken = true;
            writeSseEvent(res, { token });
          },
        });

        writeSseEvent(res, {
          done: true,
          dailyUsage: updatedUsage,
          dailyLimit: user.dailyLimit,
        });
        res.end();
        return;
      } catch (err) {
        if (abortController.signal.aborted) {
          res.end();
          return;
        }

        lastErrorMessage = err instanceof Error ? err.message : 'Upstream provider error';
        const retryable =
          !streamedAnyToken &&
          err instanceof ProviderHttpError &&
          (err.status === 429 || err.status >= 500);

        if (!retryable) {
          break;
        }
      }
    }

    writeSseEvent(res, { error: lastErrorMessage });
    res.end();
  }
);

// =============================================================================
// 2. extractMemories — Automatic Persistent User Memory Extraction
// =============================================================================
export const extractMemories = onRequest(
  {
    region: 'us-central1',
    cors: true,
    timeoutSeconds: 45,
    memory: '256MiB',
    secrets: ALL_SECRETS,
  },
  async (req, res) => {
    if (req.method !== 'POST') {
      res.status(405).json({ error: 'Method not allowed.' });
      return;
    }

    const user = await authenticateAndVerifyUser(req, res);
    if (!user) return;

    if (!user.memoryEnabled) {
      res.json({ added: [] });
      return;
    }

    const { userMessage, assistantMessage, chatId } = (req.body || {}) as {
      userMessage?: string;
      assistantMessage?: string;
      chatId?: string;
    };

    if (!userMessage || userMessage.trim().length < 8) {
      res.json({ added: [] });
      return;
    }

    // Pick the first configured fast free provider
    const extractorCandidate = FREE_FAILOVER_CHAIN.find((c) => Boolean(getProviderApiKey(c.provider)));
    if (!extractorCandidate) {
      res.json({ added: [] });
      return;
    }

    const memoriesRef = db.collection('users').doc(user.uid).collection('memories');
    const existingSnap = await memoriesRef.orderBy('updatedAt', 'desc').limit(30).get();
    const existingList = existingSnap.docs.map((d) => String(d.data().content || ''));

    const extractionPrompt = `You extract durable, helpful personal facts or preferences about the user so their AI assistant remembers them in future chats.
Existing saved memories:
${existingList.length ? existingList.map((m) => `- ${m}`).join('\n') : '(none)'}

Rules:
- Only extract clear, lasting facts, preferences, family context, work/study info, or goals stated by the user.
- Do NOT extract temporary questions, one-off tasks, or anything already covered by existing memories.
- If there is nothing new worth remembering, return {"memories": []}.
- Return ONLY valid JSON with this exact shape:
{"memories": [{"content": "short 1-sentence fact", "category": "preference|fact|family|work|goal|other"}]}
- Maximum 2 items.`;

    try {
      const raw = await completeOnce({
        provider: extractorCandidate.provider,
        modelId: extractorCandidate.modelId,
        apiKey: getProviderApiKey(extractorCandidate.provider),
        customBaseUrl: FREELMAPI_BASE_URL.value(),
        systemPrompt: extractionPrompt,
        temperature: 0.1,
        maxTokens: 300,
        messages: [
          {
            role: 'user',
            content: `User said: "${userMessage.slice(0, 2000)}"\nAssistant replied: "${(assistantMessage || '').slice(0, 800)}"`,
          },
        ],
      });

      const jsonMatch = raw.match(/\{[\s\S]*\}/);
      if (!jsonMatch) {
        res.json({ added: [] });
        return;
      }

      const parsed = JSON.parse(jsonMatch[0]) as {
        memories?: Array<{ content?: string; category?: string }>;
      };

      const validCategories = new Set(['preference', 'fact', 'family', 'work', 'goal', 'other']);
      const added: Array<{ id: string; content: string; category: string }> = [];
      const now = Date.now();

      for (const item of (parsed.memories || []).slice(0, 2)) {
        const content = String(item?.content || '').trim().slice(0, 500);
        const category = validCategories.has(String(item?.category))
          ? String(item.category)
          : 'fact';

        if (!content || content.length < 5) continue;
        const duplicate = existingList.some(
          (e) => e.toLowerCase() === content.toLowerCase()
        );
        if (duplicate) continue;

        const docRef = await memoriesRef.add({
          content,
          category,
          sourceChatId: chatId || null,
          createdAt: now,
          updatedAt: now,
        });
        added.push({ id: docRef.id, content, category });
      }

      res.json({ added });
    } catch {
      res.json({ added: [] });
    }
  }
);

// =============================================================================
// 3. adminManageUser — Admin-only full user deletion (Auth + Firestore)
// =============================================================================
export const adminManageUser = onRequest(
  {
    region: 'us-central1',
    cors: true,
    timeoutSeconds: 60,
    memory: '256MiB',
  },
  async (req, res) => {
    if (req.method !== 'POST') {
      res.status(405).json({ error: 'Method not allowed.' });
      return;
    }

    const caller = await authenticateAndVerifyUser(req, res);
    if (!caller) return;

    if (caller.role !== 'admin') {
      res.status(403).json({ error: 'Administrator privileges required.' });
      return;
    }

    const { action, targetUid } = (req.body || {}) as {
      action?: string;
      targetUid?: string;
    };

    if (action !== 'delete' || !targetUid || typeof targetUid !== 'string') {
      res.status(400).json({ error: 'Invalid request. Expected action: "delete" and targetUid.' });
      return;
    }

    if (targetUid === caller.uid) {
      res.status(400).json({ error: 'You cannot delete your own admin account.' });
      return;
    }

    try {
      // Recursively delete user Firestore document and all subcollections
      await db.recursiveDelete(db.collection('users').doc(targetUid));
      // Delete Firebase Authentication user record (ignore if already gone)
      await admin
        .auth()
        .deleteUser(targetUid)
        .catch(() => {});

      res.json({ deleted: true, targetUid });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to delete user.';
      res.status(500).json({ error: message });
    }
  }
);
