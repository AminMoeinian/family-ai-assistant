import type { ModelOption, ProviderId } from '../types';

export const PROVIDER_LABELS: Record<ProviderId, { name: string; freeTier: boolean }> = {
  gemini: { name: 'Google AI Studio (Gemini)', freeTier: true },
  groq: { name: 'Groq Cloud', freeTier: true },
  openrouter: { name: 'OpenRouter', freeTier: true },
  mistral: { name: 'Mistral AI', freeTier: true },
  cerebras: { name: 'Cerebras', freeTier: true },
  nvidia: { name: 'NVIDIA NIM', freeTier: true },
  huggingface: { name: 'HuggingFace Router', freeTier: true },
  freellmapi: { name: 'FreeLLMAPI Router', freeTier: true },
  custom: { name: 'Custom OpenAI-Compatible', freeTier: true },
  openai: { name: 'OpenAI', freeTier: false },
  anthropic: { name: 'Anthropic (Claude)', freeTier: false },
};

export const FREE_PROVIDER_PRESETS: Array<{
  id: ProviderId;
  name: string;
  keyUrl: string;
  defaultModel: string;
  placeholder: string;
}> = [
  {
    id: 'gemini',
    name: 'Google AI Studio (Gemini)',
    keyUrl: 'https://aistudio.google.com/apikey',
    defaultModel: 'gemini-4-hydrogen',
    placeholder: 'AIza...',
  },
  {
    id: 'groq',
    name: 'Groq Cloud (Ultra-Fast)',
    keyUrl: 'https://console.groq.com/keys',
    defaultModel: 'llama-3.3-70b-versatile',
    placeholder: 'gsk_...',
  },
  {
    id: 'cerebras',
    name: 'Cerebras Inference',
    keyUrl: 'https://cloud.cerebras.ai/',
    defaultModel: 'llama-3.3-70b',
    placeholder: 'csk-...',
  },
  {
    id: 'openrouter',
    name: 'OpenRouter (:free models)',
    keyUrl: 'https://openrouter.ai/keys',
    defaultModel: 'meta-llama/llama-3.3-70b-instruct:free',
    placeholder: 'sk-or-v1-...',
  },
  {
    id: 'mistral',
    name: 'Mistral AI',
    keyUrl: 'https://console.mistral.ai/api-keys',
    defaultModel: 'mistral-small-latest',
    placeholder: 'Mistral key...',
  },
];

export const PAID_PROVIDER_PRESETS: Array<{
  id: ProviderId;
  name: string;
  keyUrl: string;
  defaultModel: string;
  placeholder: string;
}> = [
  {
    id: 'openai',
    name: 'OpenAI (GPT-4o / o3)',
    keyUrl: 'https://platform.openai.com/api-keys',
    defaultModel: 'gpt-4o',
    placeholder: 'sk-proj-...',
  },
  {
    id: 'anthropic',
    name: 'Anthropic (Claude)',
    keyUrl: 'https://console.anthropic.com/settings/keys',
    defaultModel: 'claude-sonnet-4-5',
    placeholder: 'sk-ant-...',
  },
];

export const ALL_PROVIDER_PRESETS = [...FREE_PROVIDER_PRESETS, ...PAID_PROVIDER_PRESETS];

export const DEFAULT_MODELS: ModelOption[] = [
  {
    id: 'gemini-4-hydrogen',
    friendlyName: 'Gemini 4 Hydrogen',
    description: 'Google flagship free-tier model — top intelligence for Persian, English, coding & deep tasks.',
    badge: 'Free · Flagship',
    tier: 'free',
    provider: 'gemini',
    modelId: 'gemini-4-hydrogen',
    enabled: true,
    supportsFailover: true,
    sortOrder: 1,
  },
  {
    id: 'gemini-3-8-flash',
    friendlyName: 'Gemini 3.8 Flash',
    description: 'Super fast, balanced Google model for everyday questions, summaries & writing.',
    badge: 'Free · Fast',
    tier: 'free',
    provider: 'gemini',
    modelId: 'gemini-3.8-flash',
    enabled: true,
    supportsFailover: true,
    sortOrder: 2,
  },
  {
    id: 'fast-free',
    friendlyName: 'Gemini 3.5 Flash-Lite',
    description: 'Ultra-lightweight instant Google model with high free-tier quota.',
    badge: 'Free · Instant',
    tier: 'free',
    provider: 'gemini',
    modelId: 'gemini-3.5-flash-lite',
    enabled: true,
    supportsFailover: true,
    sortOrder: 3,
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
    sortOrder: 4,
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
    sortOrder: 5,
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
    sortOrder: 6,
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
    sortOrder: 7,
  },
  {
    id: 'gemini-4-neon',
    friendlyName: 'Gemini 4 Neon',
    description: 'Google top-tier paid reasoning & complex problem solving (requires paid Gemini key).',
    badge: 'Premium',
    tier: 'paid',
    provider: 'gemini',
    modelId: 'gemini-4-neon',
    enabled: false,
    supportsFailover: false,
    sortOrder: 8,
  },
  {
    id: 'creative-claude',
    friendlyName: 'Claude Sonnet',
    description: 'Warm, nuanced writing, storytelling, and deep analysis (requires Anthropic key).',
    badge: 'Premium',
    tier: 'paid',
    provider: 'anthropic',
    modelId: 'claude-sonnet-4-5',
    enabled: false,
    supportsFailover: false,
    sortOrder: 9,
  },
  {
    id: 'pro-openai',
    friendlyName: 'OpenAI GPT-4o',
    description: 'All-around flagship intelligence for complex tasks (requires OpenAI key).',
    badge: 'Premium',
    tier: 'paid',
    provider: 'openai',
    modelId: 'gpt-4o',
    enabled: false,
    supportsFailover: false,
    sortOrder: 10,
  },
];
