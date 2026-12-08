import { initializeApp, type FirebaseApp } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  updateProfile,
  type Auth,
  type User,
} from 'firebase/auth';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  writeBatch,
  type Firestore,
} from 'firebase/firestore';
import type {
  ChatAttachment,
  ChatMessage,
  ChatThread,
  MemoryCategory,
  ModelOption,
  PersonalModelOption,
  ProjectItem,
  SavedCoworkSession,
  SharedProviderKeys,
  SharedProvidersConfig,
  TokenUsage,
  UsageLogEntry,
  UserAiSettings,
  UserMemory,
  UserProfile,
  UserStatus,
} from '../types';
import { DEFAULT_MODELS } from './defaultModels';

// Public Firebase Web App config (officially public client identifiers — NEVER put AI keys here).
// Can be overridden via .env or GitHub Actions variables (VITE_FIREBASE_*).
export const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || 'AIzaSyADcTwgk4TvVr0m73hCA93jxEKoEHgh0YA',
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || 'hearth-ai-family-am.firebaseapp.com',
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || 'hearth-ai-family-am',
  storageBucket:
    import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || 'hearth-ai-family-am.firebasestorage.app',
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '873154362726',
  appId:
    import.meta.env.VITE_FIREBASE_APP_ID || '1:873154362726:web:b0613ac33bbfae0ad95ca7',
};

export const isFirebaseConfigured = Boolean(
  firebaseConfig.apiKey &&
    firebaseConfig.projectId &&
    firebaseConfig.apiKey !== 'your-firebase-web-api-key' &&
    firebaseConfig.projectId !== 'your-project-id'
);

let app: FirebaseApp | null = null;
let authInstance: Auth | null = null;
let dbInstance: Firestore | null = null;

if (isFirebaseConfigured) {
  app = initializeApp(firebaseConfig);
  authInstance = getAuth(app);
  dbInstance = getFirestore(app);
}

export const auth = authInstance;
export const db = dbInstance;

function requireAuth(): Auth {
  if (!auth) throw new Error('Firebase is not configured yet. Follow SETUP.md to add your Firebase Web App config.');
  return auth;
}

function requireDb(): Firestore {
  if (!db) throw new Error('Firebase is not configured yet. Follow SETUP.md to add your Firebase Web App config.');
  return db;
}

function toMillis(val: unknown): number {
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'number') return val;
  return Date.now();
}

function todayUtc(): string {
  return new Date().toISOString().slice(0, 10);
}

function parseUserProfile(uid: string, data: Record<string, unknown>): UserProfile {
  const usage = (data.dailyUsage || {}) as { date?: string; count?: number };
  return {
    uid,
    email: String(data.email || ''),
    displayName: String(data.displayName || 'Family Member'),
    photoURL: typeof data.photoURL === 'string' ? data.photoURL : undefined,
    role: data.role === 'admin' ? 'admin' : 'user',
    status:
      data.status === 'approved' || data.status === 'suspended' ? data.status : 'pending',
    dailyLimit: typeof data.dailyLimit === 'number' ? data.dailyLimit : 300,
    dailyUsage: {
      date: typeof usage.date === 'string' ? usage.date : todayUtc(),
      count: typeof usage.count === 'number' ? usage.count : 0,
    },
    memoryEnabled: data.memoryEnabled !== false,
    createdAtMs: toMillis(data.createdAt),
    lastLoginAtMs: toMillis(data.lastLoginAt),
  };
}

// =============================================================================
// Authentication
// =============================================================================

export function subscribeAuth(callback: (user: User | null) => void): () => void {
  if (!auth) {
    callback(null);
    return () => {};
  }
  // Complete any pending mobile redirect sign-in seamlessly
  getRedirectResult(auth)
    .then((res) => {
      if (res?.user) {
        ensureUserProfileExists(res.user).catch(() => {});
      }
    })
    .catch(() => {});
  return onAuthStateChanged(auth, callback);
}

export async function signInWithGoogle(): Promise<User | null> {
  const a = requireAuth();
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });

  // Try popup first (works on desktop AND modern iOS Safari / Android Chrome without cross-origin ITP cookie issues).
  // Fall back to redirect only when the browser blocks popups or runs in a restricted WebView/PWA.
  try {
    const cred = await signInWithPopup(a, provider);
    await ensureUserProfileExists(cred.user);
    return cred.user;
  } catch (err: unknown) {
    const code = (err as { code?: string })?.code || '';
    if (
      code === 'auth/popup-blocked' ||
      code === 'auth/operation-not-supported-in-this-environment'
    ) {
      await signInWithRedirect(a, provider);
      return null;
    }
    throw err;
  }
}

export async function signInWithEmail(email: string, password: string): Promise<User> {
  const cred = await signInWithEmailAndPassword(requireAuth(), email.trim(), password);
  await ensureUserProfileExists(cred.user);
  return cred.user;
}

export async function signUpWithEmail(
  email: string,
  password: string,
  displayName: string
): Promise<User> {
  const cred = await createUserWithEmailAndPassword(requireAuth(), email.trim(), password);
  const cleanName = displayName.trim() || email.split('@')[0] || 'Family Member';
  await updateProfile(cred.user, { displayName: cleanName });
  await ensureUserProfileExists(cred.user, cleanName);
  return cred.user;
}

export async function sendPasswordReset(email: string): Promise<void> {
  await sendPasswordResetEmail(requireAuth(), email.trim());
}

export async function signOutUser(): Promise<void> {
  if (auth) await signOut(auth);
}

// Per-UID in-flight deduplication so concurrent calls from `onAuthStateChanged` (App.tsx)
// and `signUpWithEmail` / `signInWithGoogle` never race to double-create `users/{uid}`
// (which would hit Firestore's immutable `createdAt` update rule and throw permission-denied!).
const ensuringProfileByUid = new Map<string, Promise<void>>();

/**
 * Automatically creates `users/{uid}` with `role: "user"` and `status: "pending"`
 * on first sign-up / Google Sign-In. Existing users only update `lastLoginAt` (and displayName if requested).
 */
export async function ensureUserProfileExists(
  user: User,
  overrideDisplayName?: string
): Promise<void> {
  const inFlight = ensuringProfileByUid.get(user.uid);
  if (inFlight) {
    await inFlight.catch(() => {});
    if (overrideDisplayName?.trim()) {
      const firestore = requireDb();
      const ref = doc(firestore, 'users', user.uid);
      await updateDoc(ref, {
        displayName: overrideDisplayName.trim().slice(0, 100),
        lastLoginAt: serverTimestamp(),
      }).catch(() => {});
    }
    return;
  }

  const run = (async () => {
    const firestore = requireDb();
    const ref = doc(firestore, 'users', user.uid);
    const snap = await getDoc(ref);

    if (!snap.exists()) {
      const cleanName = (
        overrideDisplayName ||
        user.displayName ||
        user.email?.split('@')[0] ||
        'Family Member'
      ).slice(0, 100);

      try {
        await setDoc(ref, {
          email: (user.email || '').slice(0, 200),
          displayName: cleanName,
          photoURL: (user.photoURL || '').slice(0, 500),
          role: 'user',
          status: 'pending',
          dailyLimit: 300,
          dailyUsage: { date: todayUtc(), count: 0 },
          memoryEnabled: true,
          createdAt: serverTimestamp(),
          lastLoginAt: serverTimestamp(),
        });
      } catch (err) {
        // If another tab/listener created the doc milliseconds earlier, recover cleanly
        const recheck = await getDoc(ref).catch(() => null);
        if (recheck && recheck.exists()) {
          if (overrideDisplayName?.trim()) {
            await updateDoc(ref, {
              displayName: overrideDisplayName.trim().slice(0, 100),
              lastLoginAt: serverTimestamp(),
            }).catch(() => {});
          }
          return;
        }
        throw err;
      }
    } else {
      const updates: Record<string, unknown> = { lastLoginAt: serverTimestamp() };
      if (overrideDisplayName?.trim()) {
        updates.displayName = overrideDisplayName.trim().slice(0, 100);
      }
      await updateDoc(ref, updates).catch(() => {});
    }
  })();

  ensuringProfileByUid.set(user.uid, run);
  try {
    await run;
  } finally {
    ensuringProfileByUid.delete(user.uid);
  }
}

export function subscribeUserProfile(
  uid: string,
  callback: (profile: UserProfile | null) => void
): () => void {
  const ref = doc(requireDb(), 'users', uid);
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        callback(null);
        return;
      }
      callback(parseUserProfile(snap.id, snap.data()));
    },
    () => callback(null)
  );
}

export async function updateSelfPreferences(
  uid: string,
  updates: { displayName?: string; memoryEnabled?: boolean }
): Promise<void> {
  await updateDoc(doc(requireDb(), 'users', uid), {
    ...updates,
    lastLoginAt: serverTimestamp(),
  });
}

// =============================================================================
// Models Config (`config/models`)
// =============================================================================

const CURRENT_CATALOG_VERSION = 5;

export function subscribeModelsConfig(callback: (models: ModelOption[]) => void): () => void {
  const ref = doc(requireDb(), 'config', 'models');
  return onSnapshot(
    ref,
    (snap) => {
      const data = snap.exists() ? snap.data() : null;
      if (
        data &&
        Number(data.catalogVersion || 0) >= CURRENT_CATALOG_VERSION &&
        Array.isArray(data.items) &&
        data.items.length > 0
      ) {
        const items = [...(data.items as ModelOption[])].sort(
          (a, b) => (a.sortOrder ?? 99) - (b.sortOrder ?? 99)
        );
        callback(items);
      } else {
        callback(DEFAULT_MODELS);
      }
    },
    () => callback(DEFAULT_MODELS)
  );
}

export async function saveModelsConfig(items: ModelOption[]): Promise<void> {
  await setDoc(doc(requireDb(), 'config', 'models'), {
    items,
    catalogVersion: CURRENT_CATALOG_VERSION,
    updatedAt: Date.now(),
  });
}

// =============================================================================
// Projects & Folders (`users/{uid}/projects`)
// =============================================================================

export function subscribeProjects(
  uid: string,
  callback: (projects: ProjectItem[]) => void
): () => void {
  const q = query(
    collection(requireDb(), 'users', uid, 'projects'),
    orderBy('updatedAt', 'desc')
  );
  return onSnapshot(
    q,
    (snap) => {
      const list: ProjectItem[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          name: String(data.name || 'Untitled Project'),
          description: String(data.description || ''),
          color: String(data.color || '#c25e3e'),
          type: data.type === 'folder' ? 'folder' : 'project',
          systemInstructions: String(data.systemInstructions || ''),
          contextFiles: Array.isArray(data.contextFiles) ? data.contextFiles : [],
          createdAt: Number(data.createdAt) || Date.now(),
          updatedAt: Number(data.updatedAt) || Date.now(),
        };
      });
      callback(list);
    },
    () => callback([])
  );
}

export async function saveProject(
  uid: string,
  project: Omit<ProjectItem, 'id' | 'createdAt' | 'updatedAt'> & { id?: string; createdAt?: number }
): Promise<string> {
  const firestore = requireDb();
  const now = Date.now();
  // Cap total context file content at ~450KB to stay safely under Firestore's 1MB doc limit
  let budget = 450_000;
  const trimmedFiles = (project.contextFiles || []).slice(0, 10).map((f) => {
    const content = f.content.slice(0, Math.max(0, budget));
    budget -= content.length;
    return {
      id: f.id,
      name: f.name.slice(0, 160),
      size: f.size,
      content,
      addedAt: f.addedAt || now,
    };
  });

  if (project.id) {
    await updateDoc(doc(firestore, 'users', uid, 'projects', project.id), {
      name: project.name.trim().slice(0, 100),
      description: (project.description || '').trim().slice(0, 500),
      color: project.color || '#c25e3e',
      type: project.type,
      systemInstructions: (project.systemInstructions || '').slice(0, 8000),
      contextFiles: trimmedFiles,
      updatedAt: now,
    });
    return project.id;
  }

  const created = await addDoc(collection(firestore, 'users', uid, 'projects'), {
    name: project.name.trim().slice(0, 100),
    description: (project.description || '').trim().slice(0, 500),
    color: project.color || '#c25e3e',
    type: project.type,
    systemInstructions: (project.systemInstructions || '').slice(0, 8000),
    contextFiles: trimmedFiles,
    createdAt: now,
    updatedAt: now,
  });
  return created.id;
}

export async function deleteProject(uid: string, projectId: string): Promise<void> {
  await deleteDoc(doc(requireDb(), 'users', uid, 'projects', projectId));
}

// =============================================================================
// Chats & Messages (`users/{uid}/chats`)
// =============================================================================

export function subscribeChats(
  uid: string,
  callback: (chats: ChatThread[]) => void
): () => void {
  const q = query(
    collection(requireDb(), 'users', uid, 'chats'),
    orderBy('updatedAt', 'desc')
  );
  return onSnapshot(
    q,
    (snap) => {
      const chats: ChatThread[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          title: String(data.title || 'New Chat'),
          projectId: typeof data.projectId === 'string' ? data.projectId : null,
          modelId: String(data.modelId || 'fast-free'),
          lastMessagePreview: String(data.lastMessagePreview || ''),
          messageCount: Number(data.messageCount) || 0,
          createdAt: Number(data.createdAt) || Date.now(),
          updatedAt: Number(data.updatedAt) || Date.now(),
        };
      });
      callback(chats);
    },
    () => callback([])
  );
}

export async function createChatThread(
  uid: string,
  opts: { title: string; modelId: string; projectId?: string | null }
): Promise<string> {
  const now = Date.now();
  const ref = await addDoc(collection(requireDb(), 'users', uid, 'chats'), {
    title: opts.title.trim().slice(0, 160) || 'New Chat',
    projectId: opts.projectId ?? null,
    modelId: opts.modelId,
    lastMessagePreview: '',
    messageCount: 0,
    createdAt: now,
    updatedAt: now,
  });
  return ref.id;
}

export async function updateChatThread(
  uid: string,
  chatId: string,
  updates: Partial<Pick<ChatThread, 'title' | 'projectId' | 'modelId' | 'lastMessagePreview' | 'messageCount'>>
): Promise<void> {
  await updateDoc(doc(requireDb(), 'users', uid, 'chats', chatId), {
    ...updates,
    updatedAt: Date.now(),
  });
}

export async function deleteChatThread(uid: string, chatId: string): Promise<void> {
  const firestore = requireDb();
  const msgsSnap = await getDocs(
    collection(firestore, 'users', uid, 'chats', chatId, 'messages')
  );
  const batch = writeBatch(firestore);
  msgsSnap.docs.forEach((m) => batch.delete(m.ref));
  batch.delete(doc(firestore, 'users', uid, 'chats', chatId));
  await batch.commit();
}

export function subscribeMessages(
  uid: string,
  chatId: string,
  callback: (messages: ChatMessage[]) => void
): () => void {
  const q = query(
    collection(requireDb(), 'users', uid, 'chats', chatId, 'messages'),
    orderBy('createdAt', 'asc')
  );
  return onSnapshot(
    q,
    (snap) => {
      const list: ChatMessage[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          role: data.role === 'assistant' ? 'assistant' : 'user',
          content: String(data.content || ''),
          attachments: Array.isArray(data.attachments)
            ? (data.attachments as ChatAttachment[])
            : undefined,
          usage:
            data.usage && typeof data.usage === 'object'
              ? (data.usage as TokenUsage)
              : undefined,
          modelId: typeof data.modelId === 'string' ? data.modelId : undefined,
          modelLabel: typeof data.modelLabel === 'string' ? data.modelLabel : undefined,
          createdAt: Number(data.createdAt) || Date.now(),
        };
      });
      callback(list);
    },
    () => callback([])
  );
}

export async function addChatMessage(
  uid: string,
  chatId: string,
  msg: Omit<ChatMessage, 'id'>
): Promise<string> {
  const ref = await addDoc(
    collection(requireDb(), 'users', uid, 'chats', chatId, 'messages'),
    {
      role: msg.role,
      content: msg.content.slice(0, 100000),
      ...(msg.attachments && msg.attachments.length > 0
        ? {
            // Ultra-lean Firestore persistence (~95% smaller!): store only tiny ~5KB thumbnail
            // + Google Drive file ID instead of 200KB base64 images or 30KB raw PDF dumps.
            attachments: msg.attachments.slice(0, 5).map((a) => ({
              id: a.id,
              kind: a.kind,
              name: a.name.slice(0, 160),
              mimeType: a.mimeType.slice(0, 80),
              size: a.size,
              ...(a.driveFileId ? { driveFileId: a.driveFileId } : {}),
              ...(a.thumbnailUrl
                ? { thumbnailUrl: a.thumbnailUrl }
                : a.dataUrl && a.dataUrl.length <= 20000
                  ? { thumbnailUrl: a.dataUrl }
                  : {}),
              ...(a.extractedText
                ? { extractedText: a.extractedText.slice(0, 2000) }
                : {}),
            })),
          }
        : {}),
      ...(msg.usage
        ? {
            usage: {
              inputTokens: Math.max(0, Math.round(msg.usage.inputTokens)),
              outputTokens: Math.max(0, Math.round(msg.usage.outputTokens)),
              totalTokens: Math.max(0, Math.round(msg.usage.totalTokens)),
              estimated: Boolean(msg.usage.estimated),
              usedPersonalKey: Boolean(msg.usage.usedPersonalKey),
            },
          }
        : {}),
      ...(msg.modelId ? { modelId: msg.modelId } : {}),
      ...(msg.modelLabel ? { modelLabel: msg.modelLabel } : {}),
      createdAt: msg.createdAt,
    }
  );
  return ref.id;
}

// =============================================================================
// Persistent User Memories (`users/{uid}/memories`)
// =============================================================================

export function subscribeMemories(
  uid: string,
  callback: (memories: UserMemory[]) => void
): () => void {
  const q = query(
    collection(requireDb(), 'users', uid, 'memories'),
    orderBy('updatedAt', 'desc')
  );
  return onSnapshot(
    q,
    (snap) => {
      const list: UserMemory[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          content: String(data.content || ''),
          category: (data.category as MemoryCategory) || 'fact',
          sourceChatId: typeof data.sourceChatId === 'string' ? data.sourceChatId : null,
          createdAt: Number(data.createdAt) || Date.now(),
          updatedAt: Number(data.updatedAt) || Date.now(),
        };
      });
      callback(list);
    },
    () => callback([])
  );
}

export async function addUserMemory(
  uid: string,
  content: string,
  category: MemoryCategory
): Promise<void> {
  const now = Date.now();
  await addDoc(collection(requireDb(), 'users', uid, 'memories'), {
    content: content.trim().slice(0, 500),
    category,
    sourceChatId: null,
    createdAt: now,
    updatedAt: now,
  });
}

export async function updateUserMemory(
  uid: string,
  memoryId: string,
  content: string,
  category: MemoryCategory
): Promise<void> {
  await updateDoc(doc(requireDb(), 'users', uid, 'memories', memoryId), {
    content: content.trim().slice(0, 500),
    category,
    updatedAt: Date.now(),
  });
}

export async function deleteUserMemory(uid: string, memoryId: string): Promise<void> {
  await deleteDoc(doc(requireDb(), 'users', uid, 'memories', memoryId));
}

// =============================================================================
// Admin Helpers (`users` collection)
// =============================================================================

export function subscribeAllUsers(callback: (users: UserProfile[]) => void): () => void {
  const q = query(collection(requireDb(), 'users'), orderBy('createdAt', 'desc'));
  return onSnapshot(
    q,
    (snap) => {
      callback(snap.docs.map((d) => parseUserProfile(d.id, d.data())));
    },
    () => callback([])
  );
}

export async function adminUpdateUser(
  targetUid: string,
  updates: { status?: UserStatus; role?: 'user' | 'admin'; dailyLimit?: number }
): Promise<void> {
  await updateDoc(doc(requireDb(), 'users', targetUid), updates);
}

export async function adminDeleteUserDocOnly(targetUid: string): Promise<void> {
  await deleteDoc(doc(requireDb(), 'users', targetUid));
}

// =============================================================================
// Admin Shared Free-Tier Providers (`config/shared_providers` — approved-only)
// =============================================================================

export const EMPTY_SHARED_PROVIDERS: SharedProvidersConfig = {
  keys: {},
  customBaseUrl: '',
  updatedAt: 0,
};

export function subscribeSharedProviders(
  callback: (config: SharedProvidersConfig) => void
): () => void {
  const ref = doc(requireDb(), 'config', 'shared_providers');
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        callback(EMPTY_SHARED_PROVIDERS);
        return;
      }
      const data = snap.data();
      const rawKeys = (data.keys || {}) as Record<string, unknown>;
      const cleanKeys: SharedProviderKeys = {};
      for (const [k, v] of Object.entries(rawKeys)) {
        if (typeof v === 'string' && v.trim()) {
          cleanKeys[k as keyof SharedProviderKeys] = v.trim();
        }
      }
      callback({
        keys: cleanKeys,
        customBaseUrl: typeof data.customBaseUrl === 'string' ? data.customBaseUrl : '',
        updatedAt: toMillis(data.updatedAt),
      });
    },
    () => callback(EMPTY_SHARED_PROVIDERS)
  );
}

export async function saveSharedProviders(
  keys: SharedProviderKeys,
  customBaseUrl = ''
): Promise<void> {
  const cleanKeys: Record<string, string> = {};
  for (const [k, v] of Object.entries(keys)) {
    if (typeof v === 'string' && v.trim()) {
      cleanKeys[k] = v.trim();
    }
  }
  await setDoc(doc(requireDb(), 'config', 'shared_providers'), {
    keys: cleanKeys,
    customBaseUrl: customBaseUrl.trim().slice(0, 300),
    updatedAt: Date.now(),
  });
}

// =============================================================================
// Per-User Private BYOK AI Settings (`users/{uid}/private/ai_settings`)
// Strictly owner-only in Firestore rules — even admins cannot read these.
// =============================================================================

export const EMPTY_USER_AI_SETTINGS: UserAiSettings = {
  personalKeys: {},
  personalModels: [],
  preferPersonalKeys: true,
  updatedAt: 0,
};

export function subscribeUserAiSettings(
  uid: string,
  callback: (settings: UserAiSettings) => void
): () => void {
  const ref = doc(requireDb(), 'users', uid, 'private', 'ai_settings');
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        callback(EMPTY_USER_AI_SETTINGS);
        return;
      }
      const data = snap.data();
      const rawKeys = (data.personalKeys || {}) as Record<string, unknown>;
      const cleanKeys: SharedProviderKeys = {};
      for (const [k, v] of Object.entries(rawKeys)) {
        if (typeof v === 'string' && v.trim()) {
          cleanKeys[k as keyof SharedProviderKeys] = v.trim();
        }
      }
      const rawModels = Array.isArray(data.personalModels)
        ? (data.personalModels as PersonalModelOption[])
        : [];
      callback({
        personalKeys: cleanKeys,
        personalModels: rawModels.map((m) => ({ ...m, isPersonal: true })),
        preferPersonalKeys: data.preferPersonalKeys !== false,
        updatedAt: toMillis(data.updatedAt),
      });
    },
    () => callback(EMPTY_USER_AI_SETTINGS)
  );
}

export async function saveUserAiSettings(
  uid: string,
  settings: Omit<UserAiSettings, 'updatedAt'>
): Promise<void> {
  const cleanKeys: Record<string, string> = {};
  for (const [k, v] of Object.entries(settings.personalKeys)) {
    if (typeof v === 'string' && v.trim()) {
      cleanKeys[k] = v.trim();
    }
  }
  await setDoc(doc(requireDb(), 'users', uid, 'private', 'ai_settings'), {
    personalKeys: cleanKeys,
    personalModels: settings.personalModels.slice(0, 20),
    preferPersonalKeys: Boolean(settings.preferPersonalKeys),
    updatedAt: Date.now(),
  });
}

/**
 * Increments the user's daily shared-usage counter on Firebase Spark plan.
 * Matches the strict Firestore rule allowing +1 on same UTC day or reset to 1 on a new UTC day.
 */
export async function recordSharedDailyUsage(profile: UserProfile): Promise<void> {
  const today = todayUtc();
  const isSameDay = profile.dailyUsage.date === today;
  const nextCount = isSameDay ? profile.dailyUsage.count + 1 : 1;
  if (profile.role !== 'admin' && isSameDay && profile.dailyUsage.count >= profile.dailyLimit) {
    throw new Error(
      `You have reached your daily limit of ${profile.dailyLimit} shared family messages. Add your own free API key in Settings → My Models & Keys to continue unlimited, or wait until tomorrow (UTC).`
    );
  }
  await updateDoc(doc(requireDb(), 'users', profile.uid), {
    dailyUsage: { date: today, count: nextCount },
    lastLoginAt: serverTimestamp(),
  }).catch(() => {
    // Non-blocking if concurrent tab already updated
  });
}

// =============================================================================
// Token Usage Logs (`users/{uid}/usage_logs` — zero message content!)
// =============================================================================

export async function recordUsageLog(
  uid: string,
  entry: Omit<UsageLogEntry, 'id' | 'uid' | 'date' | 'createdAt'>
): Promise<void> {
  await addDoc(collection(requireDb(), 'users', uid, 'usage_logs'), {
    modelId: entry.modelId.slice(0, 120),
    modelLabel: entry.modelLabel.slice(0, 120),
    provider: entry.provider.slice(0, 60),
    inputTokens: Math.max(0, Math.round(entry.inputTokens)),
    outputTokens: Math.max(0, Math.round(entry.outputTokens)),
    totalTokens: Math.max(0, Math.round(entry.totalTokens)),
    usedPersonalKey: Boolean(entry.usedPersonalKey),
    date: todayUtc(),
    createdAt: Date.now(),
  }).catch(() => {
    // Non-blocking telemetry
  });
}

export function subscribeUserUsageLogs(
  uid: string,
  callback: (logs: UsageLogEntry[]) => void
): () => void {
  const q = query(
    collection(requireDb(), 'users', uid, 'usage_logs'),
    orderBy('createdAt', 'desc'),
    limit(500)
  );
  return onSnapshot(
    q,
    (snap) => {
      callback(
        snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            uid,
            modelId: String(data.modelId || ''),
            modelLabel: String(data.modelLabel || data.modelId || ''),
            provider: String(data.provider || ''),
            inputTokens: Number(data.inputTokens || 0),
            outputTokens: Number(data.outputTokens || 0),
            totalTokens: Number(data.totalTokens || 0),
            usedPersonalKey: Boolean(data.usedPersonalKey),
            date: String(data.date || todayUtc()),
            createdAt: Number(data.createdAt || Date.now()),
          };
        })
      );
    },
    () => callback([])
  );
}

export async function fetchFamilyUsageLogs(users: UserProfile[]): Promise<UsageLogEntry[]> {
  const firestore = requireDb();
  const all: UsageLogEntry[] = [];
  await Promise.all(
    users.map(async (u) => {
      try {
        const q = query(
          collection(firestore, 'users', u.uid, 'usage_logs'),
          orderBy('createdAt', 'desc'),
          limit(300)
        );
        const snap = await getDocs(q);
        for (const d of snap.docs) {
          const data = d.data();
          all.push({
            id: d.id,
            uid: u.uid,
            modelId: String(data.modelId || ''),
            modelLabel: String(data.modelLabel || data.modelId || ''),
            provider: String(data.provider || ''),
            inputTokens: Number(data.inputTokens || 0),
            outputTokens: Number(data.outputTokens || 0),
            totalTokens: Number(data.totalTokens || 0),
            usedPersonalKey: Boolean(data.usedPersonalKey),
            date: String(data.date || todayUtc()),
            createdAt: Number(data.createdAt || Date.now()),
          });
        }
      } catch {
        // ignore
      }
    })
  );
  return all.sort((a, b) => b.createdAt - a.createdAt);
}

// =============================================================================
// Saved Cowork Sessions (`users/{uid}/cowork_sessions` — owner-only sync!)
// =============================================================================

export function subscribeCoworkSessions(
  uid: string,
  callback: (sessions: SavedCoworkSession[]) => void
): () => void {
  const q = query(
    collection(requireDb(), 'users', uid, 'cowork_sessions'),
    orderBy('updatedAt', 'desc'),
    limit(30)
  );
  return onSnapshot(
    q,
    (snap) => {
      callback(
        snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            goal: String(data.goal || ''),
            planSummary: String(data.planSummary || ''),
            steps: Array.isArray(data.steps) ? data.steps : [],
            deliverables: Array.isArray(data.deliverables) ? data.deliverables : [],
            createdAt: Number(data.createdAt || Date.now()),
            updatedAt: Number(data.updatedAt || Date.now()),
          };
        })
      );
    },
    () => callback([])
  );
}

export async function saveCoworkSession(
  uid: string,
  session: Omit<SavedCoworkSession, 'id'> & { id?: string }
): Promise<string> {
  const firestore = requireDb();
  const payload = {
    goal: session.goal.slice(0, 4000),
    planSummary: (session.planSummary || '').slice(0, 1000),
    steps: session.steps.slice(0, 12),
    deliverables: session.deliverables.slice(0, 10).map((d) => ({
      ...d,
      content: d.content.slice(0, 80000),
    })),
    createdAt: session.createdAt,
    updatedAt: Date.now(),
  };

  if (session.id) {
    await setDoc(doc(firestore, 'users', uid, 'cowork_sessions', session.id), payload);
    return session.id;
  }
  const ref = await addDoc(collection(firestore, 'users', uid, 'cowork_sessions'), payload);
  return ref.id;
}

export async function deleteCoworkSession(uid: string, sessionId: string): Promise<void> {
  await deleteDoc(doc(requireDb(), 'users', uid, 'cowork_sessions', sessionId));
}
