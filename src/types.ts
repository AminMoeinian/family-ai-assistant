export type UserRole = 'user' | 'admin';
export type UserStatus = 'pending' | 'approved' | 'suspended';

export type ProviderId =
  | 'auto'
  | 'gemini'
  | 'groq'
  | 'openrouter'
  | 'mistral'
  | 'cerebras'
  | 'nvidia'
  | 'huggingface'
  | 'cohere'
  | 'freellmapi'
  | 'custom'
  | 'openai'
  | 'anthropic';

export type ThinkingEffort = 'low' | 'medium' | 'high';

export type ModelCategory =
  | 'auto'
  | 'fast'
  | 'reasoning'
  | 'writing'
  | 'premium'
  | 'personal';

export interface DailyUsage {
  date: string; // YYYY-MM-DD (UTC)
  count: number;
}

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  photoURL?: string;
  role: UserRole;
  status: UserStatus;
  dailyLimit: number;
  dailyUsage: DailyUsage;
  memoryEnabled: boolean;
  createdAtMs: number;
  lastLoginAtMs: number;
}

export interface ModelOption {
  id: string;
  friendlyName: string;
  description: string;
  badge: string;
  tier: 'free' | 'paid';
  category?: ModelCategory;
  provider: ProviderId;
  modelId: string;
  enabled: boolean;
  supportsFailover?: boolean;
  sortOrder: number;
  baseUrl?: string;
  isPersonal?: boolean;
}

export type SharedProviderKeys = Partial<Record<ProviderId, string>>;

export interface SharedProvidersConfig {
  keys: SharedProviderKeys;
  customBaseUrl?: string;
  updatedAt: number;
}

export interface PersonalModelOption extends ModelOption {
  isPersonal: true;
  apiKey?: string;
}

export interface UserAiSettings {
  personalKeys: SharedProviderKeys;
  personalModels: PersonalModelOption[];
  preferPersonalKeys: boolean;
  updatedAt: number;
}

export interface ContextFile {
  id: string;
  name: string;
  size: number;
  content: string;
  addedAt: number;
}

export interface ProjectItem {
  id: string;
  name: string;
  description?: string;
  color: string;
  type: 'folder' | 'project';
  systemInstructions: string;
  contextFiles: ContextFile[];
  createdAt: number;
  updatedAt: number;
}

export interface ChatThread {
  id: string;
  title: string;
  projectId: string | null;
  modelId: string;
  lastMessagePreview: string;
  messageCount: number;
  createdAt: number;
  updatedAt: number;
}

export interface ChatAttachment {
  id: string;
  kind: 'image' | 'file';
  name: string;
  mimeType: string;
  size: number;
  /** Full compressed image data URL (kept in memory for AI vision; backed up to Google Drive) */
  dataUrl?: string;
  /** Tiny ~5KB thumbnail stored safely in Firestore to save 95%+ storage quota */
  thumbnailUrl?: string;
  /** Google Drive file ID inside your 2 TB AI Storge folder */
  driveFileId?: string;
  /** Extracted text content for PDF / text / code attachments */
  extractedText?: string;
}

export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  estimated?: boolean;
  usedPersonalKey?: boolean;
}

export interface UsageLogEntry {
  id: string;
  uid?: string;
  modelId: string;
  modelLabel: string;
  provider: string;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  usedPersonalKey: boolean;
  date: string; // YYYY-MM-DD (UTC)
  createdAt: number;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  attachments?: ChatAttachment[];
  usage?: TokenUsage;
  modelId?: string;
  modelLabel?: string;
  createdAt: number;
}

export type MemoryCategory = 'preference' | 'fact' | 'family' | 'work' | 'goal' | 'other';

export interface UserMemory {
  id: string;
  content: string;
  category: MemoryCategory;
  sourceChatId?: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface SavedCoworkSession {
  id: string;
  goal: string;
  planSummary: string;
  steps: Array<{
    id: string;
    title: string;
    deliverableType: 'none' | 'doc' | 'slides' | 'sheet' | 'html';
    deliverableTitle?: string;
    status: 'pending' | 'running' | 'done' | 'error';
    outputSummary?: string;
    error?: string;
  }>;
  deliverables: Array<{
    id: string;
    type: 'doc' | 'slides' | 'sheet' | 'html';
    title: string;
    content: string;
    slides?: Array<{
      title: string;
      subtitle?: string;
      bullets: string[];
      notes?: string;
    }>;
    updatedAt: number;
  }>;
  createdAt: number;
  updatedAt: number;
}
