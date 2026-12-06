export type UserRole = 'user' | 'admin';
export type UserStatus = 'pending' | 'approved' | 'suspended';

export type ProviderId =
  | 'gemini'
  | 'groq'
  | 'openrouter'
  | 'mistral'
  | 'cerebras'
  | 'nvidia'
  | 'huggingface'
  | 'freellmapi'
  | 'custom'
  | 'openai'
  | 'anthropic';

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

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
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
