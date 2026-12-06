/**
 * Supported LLM providers — includes free-tier providers inspired by
 * tashfeenahmed/freellmapi (Google AI Studio, Groq, OpenRouter Free, Mistral,
 * Cerebras, NVIDIA NIM, HuggingFace, and self-hosted FreeLLMAPI gateway)
 * alongside flagship paid providers (OpenAI, Anthropic).
 */
export type ProviderId =
  | 'gemini'
  | 'groq'
  | 'openrouter'
  | 'mistral'
  | 'cerebras'
  | 'nvidia'
  | 'huggingface'
  | 'freellmapi'
  | 'openai'
  | 'anthropic';

export type WireFormat = 'gemini' | 'anthropic' | 'openai-compatible';

export interface ProviderEndpointConfig {
  id: ProviderId;
  name: string;
  wireFormat: WireFormat;
  baseUrl: string;
  secretName: string;
  isFreeTierAvailable: boolean;
  extraHeaders?: Record<string, string>;
}

export interface ModelCatalogItem {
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
}

export const PROVIDER_REGISTRY: Record<ProviderId, ProviderEndpointConfig> = {
  gemini: {
    id: 'gemini',
    name: 'Google AI Studio (Gemini)',
    wireFormat: 'gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    secretName: 'GEMINI_API_KEY',
    isFreeTierAvailable: true,
  },
  groq: {
    id: 'groq',
    name: 'Groq Cloud',
    wireFormat: 'openai-compatible',
    baseUrl: 'https://api.groq.com/openai/v1',
    secretName: 'GROQ_API_KEY',
    isFreeTierAvailable: true,
  },
  openrouter: {
    id: 'openrouter',
    name: 'OpenRouter (Free & Paid)',
    wireFormat: 'openai-compatible',
    baseUrl: 'https://openrouter.ai/api/v1',
    secretName: 'OPENROUTER_API_KEY',
    isFreeTierAvailable: true,
    extraHeaders: {
      'HTTP-Referer': 'https://family-ai-assistant.local',
      'X-Title': 'Family AI Assistant',
    },
  },
  mistral: {
    id: 'mistral',
    name: 'Mistral AI (La Plateforme)',
    wireFormat: 'openai-compatible',
    baseUrl: 'https://api.mistral.ai/v1',
    secretName: 'MISTRAL_API_KEY',
    isFreeTierAvailable: true,
  },
  cerebras: {
    id: 'cerebras',
    name: 'Cerebras Inference',
    wireFormat: 'openai-compatible',
    baseUrl: 'https://api.cerebras.ai/v1',
    secretName: 'CEREBRAS_API_KEY',
    isFreeTierAvailable: true,
  },
  nvidia: {
    id: 'nvidia',
    name: 'NVIDIA NIM',
    wireFormat: 'openai-compatible',
    baseUrl: 'https://integrate.api.nvidia.com/v1',
    secretName: 'NVIDIA_API_KEY',
    isFreeTierAvailable: true,
  },
  huggingface: {
    id: 'huggingface',
    name: 'HuggingFace Router',
    wireFormat: 'openai-compatible',
    baseUrl: 'https://router.huggingface.co/v1',
    secretName: 'HUGGINGFACE_API_KEY',
    isFreeTierAvailable: true,
  },
  freellmapi: {
    id: 'freellmapi',
    name: 'FreeLLMAPI Router',
    wireFormat: 'openai-compatible',
    // Override via FREELMAPI_BASE_URL param in Firebase Functions if self-hosted
    baseUrl: 'http://localhost:3001/v1',
    secretName: 'FREELMAPI_API_KEY',
    isFreeTierAvailable: true,
  },
  openai: {
    id: 'openai',
    name: 'OpenAI',
    wireFormat: 'openai-compatible',
    baseUrl: 'https://api.openai.com/v1',
    secretName: 'OPENAI_API_KEY',
    isFreeTierAvailable: false,
  },
  anthropic: {
    id: 'anthropic',
    name: 'Anthropic (Claude)',
    wireFormat: 'anthropic',
    baseUrl: 'https://api.anthropic.com/v1',
    secretName: 'ANTHROPIC_API_KEY',
    isFreeTierAvailable: false,
  },
};

/**
 * Curated, family-friendly default model catalog.
 * Admins can edit, enable, disable, or add models from the /admin panel;
 * changes are persisted in Firestore `config/models`.
 */
export const DEFAULT_MODEL_CATALOG: ModelCatalogItem[] = [
  {
    id: 'fast-free',
    friendlyName: 'Fast & Free',
    description: 'Great for everyday questions, summaries, recipes, and quick help.',
    badge: 'Free · Instant',
    tier: 'free',
    provider: 'gemini',
    modelId: 'gemini-3.5-flash-lite',
    enabled: true,
    supportsFailover: true,
    sortOrder: 1,
  },
  {
    id: 'lightning-groq',
    friendlyName: 'Lightning Chat',
    description: 'Ultra-fast responses powered by Llama 3.3 70B on Groq free tier.',
    badge: 'Free · Ultra-Fast',
    tier: 'free',
    provider: 'groq',
    modelId: 'llama-3.3-70b-versatile',
    enabled: true,
    supportsFailover: true,
    sortOrder: 2,
  },
  {
    id: 'smart-reasoning',
    friendlyName: 'Smart Reasoning',
    description: 'Thinks step-by-step for math, homework, planning, and tricky problems.',
    badge: 'Free · Reasoning',
    tier: 'free',
    provider: 'openrouter',
    modelId: 'deepseek/deepseek-r1:free',
    enabled: true,
    supportsFailover: true,
    sortOrder: 3,
  },
  {
    id: 'multilingual-mistral',
    friendlyName: 'Everyday Writer',
    description: 'Polished writing, emails, and natural multilingual translation.',
    badge: 'Free · Writing',
    tier: 'free',
    provider: 'mistral',
    modelId: 'mistral-small-latest',
    enabled: true,
    supportsFailover: true,
    sortOrder: 4,
  },
  {
    id: 'speed-cerebras',
    friendlyName: 'Instant Brainstorm',
    description: 'Rapid brainstorming and Q&A via Cerebras free inference.',
    badge: 'Free · Fast',
    tier: 'free',
    provider: 'cerebras',
    modelId: 'llama-3.3-70b',
    enabled: false,
    supportsFailover: true,
    sortOrder: 5,
  },
  {
    id: 'freellmapi-auto',
    friendlyName: 'Auto Free Router',
    description: 'Routes through your FreeLLMAPI gateway with automatic multi-provider failover.',
    badge: 'Free · Auto-Route',
    tier: 'free',
    provider: 'freellmapi',
    modelId: 'auto',
    enabled: false,
    supportsFailover: false,
    sortOrder: 6,
  },
  {
    id: 'creative-claude',
    friendlyName: 'Creative Writing',
    description: 'Warm, nuanced writing, storytelling, and deep analysis (Claude).',
    badge: 'Premium',
    tier: 'paid',
    provider: 'anthropic',
    modelId: 'claude-3-5-sonnet-latest',
    enabled: false,
    supportsFailover: false,
    sortOrder: 7,
  },
  {
    id: 'pro-openai',
    friendlyName: 'Pro Assistant',
    description: 'All-around flagship intelligence for complex tasks (GPT-4o).',
    badge: 'Premium',
    tier: 'paid',
    provider: 'openai',
    modelId: 'gpt-4o',
    enabled: false,
    supportsFailover: false,
    sortOrder: 8,
  },
];

/**
 * Ordered fallback chain for free-tier models when a provider hits 429 or 5xx
 * before streaming begins (inspired by freellmapi's automatic failover).
 */
export const FREE_FAILOVER_CHAIN: Array<{ provider: ProviderId; modelId: string }> = [
  { provider: 'gemini', modelId: 'gemini-2.5-flash' },
  { provider: 'groq', modelId: 'llama-3.3-70b-versatile' },
  { provider: 'cerebras', modelId: 'llama-3.3-70b' },
  { provider: 'mistral', modelId: 'mistral-small-latest' },
  { provider: 'openrouter', modelId: 'meta-llama/llama-3.3-70b-instruct:free' },
  { provider: 'nvidia', modelId: 'meta/llama-3.3-70b-instruct' },
];
