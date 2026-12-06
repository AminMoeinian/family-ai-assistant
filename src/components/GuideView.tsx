import React, { useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Brain,
  Briefcase,
  CheckCircle2,
  Cpu,
  Crown,
  ExternalLink,
  FolderKanban,
  Globe,
  HardDrive,
  KeyRound,
  Languages,
  Lock,
  MessageSquare,
  Mic,
  Paperclip,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Terminal,
  Wand2,
} from 'lucide-react';
import { useI18n } from '../i18n';

interface GuideViewProps {
  onGoHome: () => void;
  onOpenSettingsTab: (tab: 'memory' | 'models' | 'general') => void;
  onOpenCowork: () => void;
}

export const GuideView: React.FC<GuideViewProps> = ({
  onGoHome,
  onOpenSettingsTab,
  onOpenCowork,
}) => {
  const { lang, toggleLang } = useI18n();
  const isFa = lang === 'fa';
  const [activeSection, setActiveSection] = useState<'all' | 'features' | 'keys' | 'neon' | 'tips'>('all');

  const BackIcon = isFa ? ArrowRight : ArrowLeft;

  const features = isFa
    ? [
        {
          icon: Wand2,
          title: 'چت هوشمند و روتر خودکار (Smart Auto-Router)',
          desc: 'در حالت Auto، هارت AI بر اساس نوع سوال شما (کدنویسی، ترجمه، فارسی، عکس، جستجوی وب یا سوال سریع) به‌صورت خودکار بهترین مدل رایگان موجود را انتخاب می‌کند و در صورت شلوغی یک سرویس، بدون قطعی سراغ مدل بعدی می‌رود.',
          badge: 'رایگان و خودکار',
        },
        {
          icon: Briefcase,
          title: 'استودیو Cowork (دستیار مستقل ساخت فایل)',
          desc: 'مثل Claude Cowork: هدفتان را بگویید تا خودش برنامه‌ریزی کند و مرحله‌به‌مرحله سند Word (.doc)، ارائه اسلاید (Slides)، جدول اکسل (CSV) یا ابزارک تعاملی HTML بسازد. روی دسکتاپ حتی می‌تواند مستقیم با پوشه روی کامپیوتر شما کار کند و تاریخچه جلسات را ذخیره می‌کند.',
          badge: 'سند · اسلاید · اکسل · HTML',
        },
        {
          icon: FolderKanban,
          title: 'پوشه‌ها و پروژه‌های اختصاصی (Projects)',
          desc: 'چت‌ها را با کشیدن و رها کردن (Drag & Drop) یا راست‌کلیک داخل پوشه دسته‌بندی کنید. هر پوشه صفحه اختصاصی دارد و می‌توانید به آن دستورالعمل ثابت (System Instructions) و فایل مرجع (PDF، Word، متن) بدهید تا تمام چت‌های آن پوشه طبق آن عمل کنند.',
          badge: 'مثل Claude / ChatGPT Projects',
        },
        {
          icon: Brain,
          title: 'حافظه شخصی + انتقال حافظه از ChatGPT و Claude',
          desc: 'ترجیحات و نکات مهم شما را به شکل خصوصی در طول زمان به خاطر می‌سپارد. همچنین ویزارد انتقال حافظه دارد با پرامپت آماده تا در یک دقیقه تمام حافظه خودتان را از ChatGPT، Claude یا Gemini به هارت AI منتقل کنید.',
          badge: '۱۰۰٪ خصوصی برای هر نفر',
        },
        {
          icon: Paperclip,
          title: 'آپلود عکس و فایل + خزانه محلی (Local Vault)',
          desc: 'عکس، PDF، Word، CSV و فایل کد را بکشید و رها کنید یا Paste کنید. عکس‌های باکیفیت روی حافظه دستگاه خودتان ذخیره می‌شوند تا فضای ابری پر نشود و حریم خصوصی کامل بماند.',
          badge: 'Vision + PDF + OCR',
        },
        {
          icon: Terminal,
          title: 'دستورات سریع / ، جستجوی وب و ویس',
          desc: 'با تایپ / منوی دستورات سریع (/plan، /translate، /summarize، /email، /compact، /cowork) باز می‌شود. دکمه Web Search پاسخ‌ها را با گوگل به‌روز می‌کند و با میکروفون فارسی/انگلیسی و پخش صوتی (Listen) می‌توانید صوتی تعامل کنید.',
          badge: 'سریع و کاربردی',
        },
      ]
    : [
        {
          icon: Wand2,
          title: 'Smart Chat & Auto-Router',
          desc: 'In Auto mode, Hearth AI analyzes your prompt (coding, Persian/English writing, vision, web search, or quick chat) and picks the best available free model automatically—with instant failover if any provider is busy.',
          badge: 'Free & Automatic',
        },
        {
          icon: Briefcase,
          title: 'Cowork Studio (Autonomous Workspace)',
          desc: 'Inspired by Claude Cowork: describe a goal and Hearth AI creates a step-by-step plan, then produces editable Word Documents (.doc), Slide Decks, Spreadsheets (CSV/Excel), and Interactive HTML apps. On desktop, it can also read/save directly to a Local Folder and stores your Cowork History.',
          badge: 'Docs · Slides · Sheets · HTML',
        },
        {
          icon: FolderKanban,
          title: 'Dedicated Projects & Folders',
          desc: 'Organize conversations via Drag & Drop, right-click menu, or the folder picker. Every folder has its own workspace where you can set persistent Custom Instructions and upload reference files (PDF, Word, TXT) shared across all chats in that folder.',
          badge: 'Like Claude / ChatGPT Projects',
        },
        {
          icon: Brain,
          title: 'Personal Memory & Import from Other AIs',
          desc: 'Privately remembers helpful facts and preferences across chats. Includes a built-in 2-step Memory Import Wizard with ready-to-copy prompts to bring over your entire memory from ChatGPT, Claude, or Gemini in 60 seconds.',
          badge: '100% Private per Member',
        },
        {
          icon: Paperclip,
          title: 'Images, Files & Local Privacy Vault',
          desc: 'Drag, drop, or paste images, PDFs, Word docs, spreadsheets, and code. Full-resolution images stay safely in your own device vault (IndexedDB) while chats sync cleanly across devices.',
          badge: 'Vision + Docs',
        },
        {
          icon: Terminal,
          title: 'Slash Commands (/), Web Search & Voice',
          desc: 'Type / to open the keyboard-navigable command palette (/plan, /translate, /summarize, /email, /compact, /cowork). Toggle live Web Search grounding, dictate in Persian or English with Voice Input, or click Listen to hear replies read aloud.',
          badge: 'Productivity Boosters',
        },
      ];

  const keySteps = isFa
    ? [
        {
          title: '۱. مدل‌های رایگان خانواده (بدون نیاز به هیچ تنظیمی)',
          body: 'به‌محض تایید اکانت شما توسط ادمین، مدل‌های قدرتمند رایگان (Gemini 4 Hydrogen، Gemini 3.8 Flash، Qwen 3.8، GPT-OSS 120B و Nemotron 550B) به‌صورت خودکار و از طریق پروکسی رمزنگاری‌شده فعال هستند و نیازی به وارد کردن کلید ندارید.',
        },
        {
          title: '۲. کلیدهای شخصی شما (BYOK) — مثل Claude، GPT-4o یا Gemini Neon',
          body: 'اگر خودتان کلید API از Anthropic (کلاد)، OpenAI (چت‌جی‌پی‌تی)، Google AI Studio (جیمنای رایگان یا پولی/نئون)، Groq یا OpenRouter دارید، می‌توانید آن را در بخش «تنظیمات ← مدل‌ها و کلیدهای من» (Settings → My Models & Keys) وارد کنید.',
        },
        {
          title: '۳. آیا کلیدهایی که اضافه می‌کنم برای خودم می‌ماند و امن است؟',
          body: 'بله، صددرصد! کلیدهای شخصی شما در بخش کاملاً خصوصی حساب خودتان ذخیره می‌شوند و با قوانین امنیتی دیتابیس طوری قفل شده‌اند که فقط و فقط خود شما به آن‌ها دسترسی دارید — حتی ادمین خانواده و اعضای دیگر به هیچ وجه نمی‌توانند کلیدهای شما را ببینند یا از آن‌ها استفاده کنند. همچنین روی تمام دستگاه‌های شما (گوشی، لپ‌تاپ، تبلت) همیشه همراهتان می‌ماند.',
        },
        {
          title: '۴. مزیت فعال کردن «اول از کلیدهای خودم استفاده کن»',
          body: 'با روشن کردن گزینه "Use My Own Keys First"، چت‌های شما مستقیم با کلید خودتان اجرا می‌شوند، هیچ محدودیت روزانه‌ای روی سهمیه اشتراکی خانواده نخواهید داشت و مدل‌های اختصاصی شما (مثل Claude Sonnet یا Gemini 4 Neon) در لیست مدل‌های بالای صفحه اضافه می‌شوند.',
        },
      ]
    : [
        {
          title: '1. Shared Family Free Models (Zero Setup Needed)',
          body: 'As soon as your account is approved, top free models (Gemini 4 Hydrogen, Gemini 3.8 Flash, Qwen 3.8, GPT-OSS 120B, Nemotron 550B) work immediately through an encrypted server proxy—no API keys or credit cards required.',
        },
        {
          title: '2. Your Own Personal Keys (BYOK) — Claude, GPT-4o, Gemini Neon & More',
          body: 'Want to use Anthropic Claude, OpenAI GPT-4o, Google Gemini 4 Neon, or your own dedicated free Groq/Gemini keys? Paste them once in Settings → My Models & Keys, and add any model you want.',
        },
        {
          title: '3. Do My Keys Stay Saved & Stay Private?',
          body: 'Yes — 100%! Your personal keys and custom models are saved permanently to your own private account record (locked by strict owner-only database security rules). Nobody else — not even the family Admin — can ever view or use your keys. They stay synced for you across your phone, tablet, and laptop.',
        },
        {
          title: '4. "Use My Own Keys First" (Unlimited Usage)',
          body: 'When enabled, your messages run directly on your own key so they never count toward the daily shared family quota, and your personal models appear right in the model selector under "My Personal Models".',
        },
      ];

  const keySources = [
    {
      name: 'Google AI Studio (Gemini)',
      type: isFa ? 'رایگان + گزینه پولی (Neon)' : 'Free Tier + Paid (Neon)',
      url: 'https://aistudio.google.com/apikey',
      note: isFa
        ? 'کلید رایگان برای Hydrogen و Flash بدون کارت بانکی؛ با فعال‌سازی Billing یا اعتبار رایگان Google Cloud، مدل Gemini 4 Neon هم باز می‌شود.'
        : 'Free key for Hydrogen & Flash (no card); link billing or Google Cloud $300 trial credits to unlock Gemini 4 Neon.',
    },
    {
      name: 'Anthropic Console (Claude)',
      type: isFa ? 'پولی (شارژ دلخواه)' : 'Paid (Pay-as-you-go)',
      url: 'https://console.anthropic.com/settings/keys',
      note: isFa
        ? 'برای استفاده از Claude Sonnet / Opus با کلید شخصی خودتان؛ فقط به اندازه مصرف واقعی هزینه دارد (نیاز به اشتراک ماهانه ۲۰ دلاری نیست).'
        : 'Use Claude Sonnet / Opus directly with pay-as-you-go credits (no $20/mo subscription required).',
    },
    {
      name: 'OpenAI Platform (GPT-4o / o3)',
      type: isFa ? 'پولی (شارژ دلخواه)' : 'Paid (Pay-as-you-go)',
      url: 'https://platform.openai.com/api-keys',
      note: isFa
        ? 'دسترسی مستقیم به مدل‌های OpenAI با کلید شخصی و خصوصی شما.'
        : 'Direct access to GPT-4o and reasoning models with your own private key.',
    },
    {
      name: 'OpenRouter (همه مدل‌ها با یک کلید)',
      type: isFa ? 'رایگان (:free) + پولی (Neon / Claude / GPT)' : 'Free (:free) + Paid All-in-One',
      url: 'https://openrouter.ai/keys',
      note: isFa
        ? 'یک کلید برای ده‌ها مدل رایگان (:free) و همچنین دسترسی راحت به google/gemini-4-neon، Claude و GPT-4o با شارژ کم (حتی ۵ دلار).'
        : 'One key for 30+ free (:free) models, plus instant access to google/gemini-4-neon, Claude & GPT-4o with even a small $5 top-up.',
    },
    {
      name: 'Groq Cloud (فوق‌سریع)',
      type: isFa ? 'کاملاً رایگان (بدون کارت)' : '100% Free (No Card)',
      url: 'https://console.groq.com/keys',
      note: isFa
        ? 'سرعت پاسخ‌دهی بسیار بالا (تا ۱۴,۴۰۰ درخواست رایگان در روز).'
        : 'Blazing-fast inference with generous free daily limits (up to 14,400 req/day).',
    },
  ];

  const tabs = [
    { id: 'all' as const, label: isFa ? 'همه بخش‌ها' : 'All Sections' },
    { id: 'features' as const, label: isFa ? 'قابلیت‌ها' : 'Features' },
    { id: 'keys' as const, label: isFa ? 'کلیدها و حریم خصوصی (BYOK)' : 'API Keys & Privacy' },
    { id: 'neon' as const, label: isFa ? 'مدل Gemini 4 Neon' : 'Gemini 4 Neon' },
    { id: 'tips' as const, label: isFa ? 'نکات و میان‌برها' : 'Tips & Mobile App' },
  ];

  const showSection = (name: 'features' | 'keys' | 'neon' | 'tips') =>
    activeSection === 'all' || activeSection === name;

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      {/* Sticky Top Header */}
      <header className="sticky top-0 z-20 pt-safe border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)]/92 backdrop-blur-md">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onGoHome}
              className="inline-flex items-center gap-2 rounded-xl px-2 py-1 hover:bg-[var(--bg-elevated)] transition-colors cursor-pointer group"
              title={isFa ? 'بازگشت به صفحه اول' : 'Return to Home'}
            >
              <div className="w-7 h-7 rounded-lg bg-[var(--accent)] text-white flex items-center justify-center shadow-2xs group-hover:scale-105 transition-transform">
                <Sparkles className="w-4 h-4" />
              </div>
              <span className="font-serif-display text-lg font-medium text-[var(--text-primary)]">
                Hearth AI
              </span>
            </button>
            <span className="hidden sm:inline text-[var(--border-subtle)]">/</span>
            <span className="hidden sm:inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--text-secondary)]">
              <BookOpen className="w-3.5 h-3.5 text-[var(--accent)]" />
              {isFa ? 'راهنمای کامل' : 'Complete Guide'}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleLang}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-elevated)] text-xs font-semibold text-[var(--text-primary)] cursor-pointer"
              title={isFa ? 'Switch to English' : 'تغییر به فارسی'}
            >
              <Languages className="w-3.5 h-3.5 text-[var(--accent)]" />
              {isFa ? 'English' : 'فارسی'}
            </button>
            <button
              type="button"
              onClick={onGoHome}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-medium cursor-pointer"
            >
              <BackIcon className="w-3.5 h-3.5" />
              {isFa ? 'صفحه اول' : 'Back Home'}
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-8 pb-16">
        {/* Hero Card */}
        <section className="rounded-3xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-6 sm:p-8 shadow-2xs space-y-5">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[var(--accent)]/10 text-[var(--accent)] text-xs font-semibold">
            <Sparkles className="w-3.5 h-3.5" />
            {isFa ? 'دستیار هوشمند خصوصی و چندمدله خانواده' : 'Private Multi-Model Family AI Workspace'}
          </div>
          <div className="space-y-2.5">
            <h1 className="font-serif-display text-2xl sm:text-3xl font-medium text-[var(--text-primary)] leading-snug">
              {isFa
                ? 'هارت AI (Hearth AI) چیست و چه کارهایی انجام می‌دهد؟'
                : 'What is Hearth AI & Everything You Can Do With It'}
            </h1>
            <p className="text-sm sm:text-[15px] text-[var(--text-secondary)] leading-relaxed max-w-3xl">
              {isFa
                ? 'هارت AI یک فضای کار هوش مصنوعی خصوصی، ساده و دوزبانه (فارسی و انگلیسی) برای اعضای خانواده است که بهترین مدل‌های دنیا (Google Gemini، Groq Qwen، OpenRouter و در صورت تمایل کلیدهای شخصی خودتان مثل Claude و GPT-4o) را در یک محیط گرم، امن و بدون تبلیغات کنار هم آورده است.'
                : 'Hearth AI is a warm, private, bilingual (English & Persian) AI workspace built for family. It brings together top free AI models (Google Gemini, Groq Qwen, OpenRouter) plus optional support for your own personal keys (Claude, GPT-4o, Gemini 4 Neon) in one clean, distraction-free app.'}
            </p>
          </div>

          {/* Quick Jump Actions */}
          <div className="flex flex-wrap gap-2.5 pt-1">
            <button
              type="button"
              onClick={onGoHome}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold cursor-pointer"
            >
              <MessageSquare className="w-3.5 h-3.5" />
              {isFa ? 'شروع گفتگوی جدید' : 'Start a New Chat'}
            </button>
            <button
              type="button"
              onClick={onOpenCowork}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--bg-elevated)] hover:bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs font-semibold text-[var(--text-primary)] cursor-pointer"
            >
              <Briefcase className="w-3.5 h-3.5 text-[var(--accent)]" />
              {isFa ? 'باز کردن استودیو Cowork' : 'Try Cowork Studio'}
            </button>
            <button
              type="button"
              onClick={() => onOpenSettingsTab('models')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--bg-elevated)] hover:bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs font-semibold text-[var(--text-primary)] cursor-pointer"
            >
              <KeyRound className="w-3.5 h-3.5 text-[var(--accent)]" />
              {isFa ? 'افزودن کلید شخصی (Claude / Neon / ...)' : 'Add Personal Keys (BYOK)'}
            </button>
            <button
              type="button"
              onClick={() => onOpenSettingsTab('memory')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--bg-elevated)] hover:bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs font-semibold text-[var(--text-primary)] cursor-pointer"
            >
              <Brain className="w-3.5 h-3.5 text-[var(--accent)]" />
              {isFa ? 'انتقال حافظه از ChatGPT / Claude' : 'Import Memory from ChatGPT / Claude'}
            </button>
          </div>
        </section>

        {/* Section Filter Pills */}
        <div className="flex flex-wrap gap-1.5">
          {tabs.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveSection(item.id)}
              className={`px-3.5 py-1.5 rounded-full text-xs font-semibold border transition-colors cursor-pointer ${
                activeSection === item.id
                  ? 'bg-[var(--accent)] text-white border-[var(--accent)]'
                  : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border-[var(--border-subtle)] hover:text-[var(--text-primary)]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {/* 1. Core Features Grid */}
        {showSection('features') && (
          <section className="space-y-4">
            <div className="flex items-center gap-2">
              <Cpu className="w-4 h-4 text-[var(--accent)]" />
              <h2 className="text-lg font-semibold text-[var(--text-primary)]">
                {isFa ? 'امکانات و قابلیت‌های اصلی هارت AI' : 'Key Capabilities & Features'}
              </h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {features.map((f) => {
                const Icon = f.icon;
                return (
                  <div
                    key={f.title}
                    className="p-5 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-2.5 shadow-2xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <div className="w-9 h-9 rounded-xl bg-[var(--accent)]/12 text-[var(--accent)] flex items-center justify-center shrink-0">
                          <Icon className="w-4.5 h-4.5" />
                        </div>
                        <h3 className="text-sm font-semibold text-[var(--text-primary)] leading-snug">
                          {f.title}
                        </h3>
                      </div>
                      <span className="shrink-0 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[var(--bg-elevated)] text-[var(--text-secondary)]">
                        {f.badge}
                      </span>
                    </div>
                    <p className="text-xs sm:text-[13px] text-[var(--text-secondary)] leading-relaxed">
                      {f.desc}
                    </p>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* 2. API Keys & BYOK Privacy */}
        {showSection('keys') && (
          <section className="space-y-4">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div className="flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-[var(--accent)]" />
                <h2 className="text-lg font-semibold text-[var(--text-primary)]">
                  {isFa
                    ? 'کلیدهای API چطور کار می‌کنند؟ (رایگان خانواده در برابر کلید شخصی شما)'
                    : 'How API Keys Work (Shared Free vs. Your Personal BYOK Keys)'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => onOpenSettingsTab('models')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--accent)]/12 text-[var(--accent)] hover:bg-[var(--accent)]/20 text-xs font-semibold cursor-pointer"
              >
                <KeyRound className="w-3.5 h-3.5" />
                {isFa ? 'رفتن به بخش کلیدهای من' : 'Open My Models & Keys'}
              </button>
            </div>

            {/* Security Guarantee Highlight */}
            <div className="p-4 sm:p-5 rounded-2xl bg-emerald-500/8 border border-emerald-500/25 flex items-start gap-3">
              <ShieldCheck className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
              <div className="space-y-1 text-xs sm:text-[13px]">
                <div className="font-semibold text-emerald-800 dark:text-emerald-300">
                  {isFa
                    ? 'خیالتان راحت باشد: کلید شخصی شما فقط مال خودتان است و همیشه برایتان می‌ماند'
                    : 'Privacy Guarantee: Your Personal Keys Stay Strictly Yours Forever'}
                </div>
                <p className="text-emerald-900/80 dark:text-emerald-200/80 leading-relaxed">
                  {isFa
                    ? 'هر کلیدی که خودتان اضافه کنید (مثل کلاد Anthropic، OpenAI یا Gemini شخصی) در بخش خصوصی اکانت شما قفل می‌شود. هیچ‌کس دیگر — حتی ادمین — نمی‌تواند آن را ببیند یا مصرف کند و روی گوشی و کامپیوتر خودتان ذخیره می‌ماند.'
                    : 'Any personal key you add (such as Anthropic Claude, OpenAI, or your own Gemini key) is locked to your private user record. No other member — not even the family Admin — can read or use it, and it stays synced across all your devices.'}
                </p>
              </div>
            </div>

            {/* 4-Step Explanation Cards */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {keySteps.map((step) => (
                <div
                  key={step.title}
                  className="p-4 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-1.5"
                >
                  <div className="flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 text-[var(--accent)] shrink-0 mt-0.5" />
                    <h3 className="text-xs sm:text-sm font-semibold text-[var(--text-primary)]">
                      {step.title}
                    </h3>
                  </div>
                  <p className="text-xs text-[var(--text-secondary)] leading-relaxed ps-6">
                    {step.body}
                  </p>
                </div>
              ))}
            </div>

            {/* Where to get keys table */}
            <div className="rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] overflow-hidden">
              <div className="px-5 py-3.5 border-b border-[var(--border-subtle)] flex items-center justify-between">
                <span className="text-xs font-semibold text-[var(--text-primary)]">
                  {isFa ? 'از کجا کلید رایگان یا شخصی بگیریم؟' : 'Where to Get Free or Personal API Keys'}
                </span>
                <span className="text-[11px] text-[var(--text-secondary)]">
                  {isFa ? 'همه با تست یک‌کلیکه در Settings' : '1-click Test inside Settings'}
                </span>
              </div>
              <div className="divide-y divide-[var(--border-subtle)]">
                {keySources.map((src) => (
                  <div
                    key={src.name}
                    className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                  >
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs sm:text-sm font-semibold text-[var(--text-primary)]">
                          {src.name}
                        </span>
                        <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-[var(--bg-elevated)] text-[var(--text-secondary)]">
                          {src.type}
                        </span>
                      </div>
                      <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                        {src.note}
                      </p>
                    </div>
                    <a
                      href={src.url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--accent)] hover:underline shrink-0"
                    >
                      {isFa ? 'دریافت کلید' : 'Get Key'}
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  </div>
                ))}
              </div>
            </div>
          </section>
        )}

        {/* 3. Gemini 4 Neon Section */}
        {showSection('neon') && (
          <section className="rounded-3xl bg-[var(--bg-surface)] border border-amber-500/30 p-5 sm:p-6 space-y-4 shadow-2xs">
            <div className="flex items-start justify-between gap-3 flex-wrap">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                  <Crown className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-base font-semibold text-[var(--text-primary)]">
                    {isFa
                      ? 'چطور مدل پرچم‌دار Gemini 4 Neon را اضافه و استفاده کنیم؟'
                      : 'How to Unlock & Use Gemini 4 Neon'}
                  </h2>
                  <p className="text-xs text-[var(--text-secondary)]">
                    {isFa
                      ? 'قوی‌ترین مدل استدلالی گوگل — کاملاً آماده پشتیبانی در هارت AI'
                      : 'Google’s flagship reasoning model — fully supported inside Hearth AI'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onOpenSettingsTab('models')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold cursor-pointer"
              >
                <Crown className="w-3.5 h-3.5" />
                {isFa ? 'افزودن یک‌کلیکه Neon در تنظیمات' : '1-Click Add Neon in Settings'}
              </button>
            </div>

            <p className="text-xs sm:text-[13px] text-[var(--text-secondary)] leading-relaxed">
              {isFa
                ? 'گوگل برای مدل Gemini 4 Neon (برخلاف Gemini 4 Hydrogen و Flash) سهمیه API رایگان ارائه نمی‌دهد (هزینه رسمی حدود ۳ دلار به ازای هر ۱ میلیون توکن ورودی). اما در هارت AI پشتیبانی کامل از آن (هم مستقیم از Google AI Studio و هم از OpenRouter) اضافه شده و ۲ راه خیلی بصرفه برای فعال کردنش دارید:'
                : 'Unlike Gemini 4 Hydrogen and Flash, Google does not offer a free API tier for Gemini 4 Neon ($3/1M input, $15/1M output). Hearth AI supports it natively via both Google AI Studio and OpenRouter, with two easy ways to unlock it:'}
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="p-4 rounded-2xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] space-y-1.5">
                <div className="font-semibold text-[var(--text-primary)]">
                  {isFa ? 'روش ۱: اعتبار رایگان ۳۰۰ دلاری Google Cloud' : 'Option 1: Google Cloud $300 Free Trial'}
                </div>
                <p className="text-[var(--text-secondary)] leading-relaxed">
                  {isFa
                    ? 'اگر اکانت جدید Google Cloud دارید، ۳۰۰ دلار اعتبار رایگان ۹۰ روزه می‌دهد. کلید AI Studio متصل به آن پروژه را در تنظیمات (یا پنل مدیریت برای کل خانواده) بگذارید و دکمه «+ Gemini 4 Neon» را بزنید.'
                    : 'New Google Cloud accounts include $300 in free 90-day credits. Link your AI Studio key to that billing account, paste it in Settings (or Cloudflare Worker as GEMINI_PAID_API_KEY), and click "+ Gemini 4 Neon".'}
                </p>
              </div>
              <div className="p-4 rounded-2xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] space-y-1.5">
                <div className="font-semibold text-[var(--text-primary)]">
                  {isFa ? 'روش ۲: شارژ کم روی OpenRouter (مثلاً ۵ دلار)' : 'Option 2: Small OpenRouter Top-Up ($5)'}
                </div>
                <p className="text-[var(--text-secondary)] leading-relaxed">
                  {isFa
                    ? 'بدون نیاز به اشتراک ماهانه، با ۵ دلار شارژ روی openrouter.ai هم به google/gemini-4-neon و هم به Claude و GPT-4o دسترسی دارید و برای صدها پیام کافی است. در Settings دکمه «+ Gemini 4 Neon (OpenRouter)» را بزنید.'
                    : 'No monthly subscription needed: a $5 balance on openrouter.ai unlocks google/gemini-4-neon, Claude, and GPT-4o for hundreds of chats. Just click "+ Gemini 4 Neon (OpenRouter)" in Settings.'}
                </p>
              </div>
            </div>
          </section>
        )}

        {/* 4. Tips, Shortcuts & Mobile App */}
        {showSection('tips') && (
          <section className="space-y-4">
            <h2 className="text-lg font-semibold text-[var(--text-primary)]">
              {isFa ? 'نکات کاربردی، میان‌برها و نصب روی گوشی' : 'Quick Tips, Shortcuts & Mobile App'}
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5 text-xs">
              <div className="p-4 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-2">
                <div className="flex items-center gap-2 font-semibold text-[var(--text-primary)]">
                  <Smartphone className="w-4 h-4 text-[var(--accent)]" />
                  {isFa ? 'نصب به شکل اپلیکیشن روی موبایل' : 'Install as Mobile App (PWA)'}
                </div>
                <p className="text-[var(--text-secondary)] leading-relaxed">
                  {isFa
                    ? 'در آیفون (Safari): دکمه Share ← گزینه Add to Home Screen را بزنید. در اندروید (Chrome): منوی سه نقطه ← Install App را بزنید تا مثل یک اپلیکیشن واقعی تمام‌صفحه باز شود.'
                    : 'On iPhone (Safari): tap Share → Add to Home Screen. On Android (Chrome): tap Menu → Install App for a full-screen native app experience.'}
                </p>
              </div>

              <div className="p-4 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-2">
                <div className="flex items-center gap-2 font-semibold text-[var(--text-primary)]">
                  <Globe className="w-4 h-4 text-[var(--accent)]" />
                  {isFa ? 'جستجوی زنده وب و صوتی' : 'Web Search & Voice Controls'}
                </div>
                <p className="text-[var(--text-secondary)] leading-relaxed">
                  {isFa
                    ? 'برای اخبار و قیمت‌های روز، دکمه Web را کنار کادر پیام روشن کنید. با آیکون میکروفون می‌توانید فارسی یا انگلیسی صحبت کنید و با دکمه Listen پاسخ‌ها را بشنوید.'
                    : 'Toggle the Web button in the composer for live Google Search grounding. Use the Microphone icon for Persian/English dictation and Listen for audio read-aloud.'}
                </p>
              </div>

              <div className="p-4 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-2">
                <div className="flex items-center gap-2 font-semibold text-[var(--text-primary)]">
                  <Lock className="w-4 h-4 text-[var(--accent)]" />
                  {isFa ? 'حریم خصوصی و امنیت داده‌ها' : 'Privacy & Data Security'}
                </div>
                <p className="text-[var(--text-secondary)] leading-relaxed">
                  {isFa
                    ? 'گفتگوها، پوشه‌ها، حافظه شخصی و کلیدهای هر عضو خانواده کاملاً جداگانه ذخیره می‌شوند و هیچ عضو دیگری نمی‌تواند چت‌ها یا کلیدهای شما را ببیند.'
                    : 'Every family member’s chats, folders, memories, and personal API keys are strictly isolated—no one else can view your conversations or personal keys.'}
                </p>
              </div>

              <div className="p-4 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-2">
                <div className="flex items-center gap-2 font-semibold text-[var(--text-primary)]">
                  <Terminal className="w-4 h-4 text-[var(--accent)]" />
                  {isFa ? 'کلیدهای میان‌بر در چت' : 'Chat Shortcuts'}
                </div>
                <p className="text-[var(--text-secondary)] leading-relaxed">
                  {isFa
                    ? 'تایپ / منوی دستورات را باز می‌کند (با ↑ و ↓ حرکت کنید و Enter بزنید). Shift+Enter به خط جدید می‌رود و روی هر پیام خودتان می‌توانید دکمه Edit را بزنید و اصلاحش کنید.'
                    : 'Type / for quick commands (navigate with ↑/↓ and press Enter). Shift+Enter inserts a new line, and you can Edit & Resend any of your previous messages.'}
                </p>
              </div>

              <div className="p-4 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-2">
                <div className="flex items-center gap-2 font-semibold text-[var(--text-primary)]">
                  <HardDrive className="w-4 h-4 text-[var(--accent)]" />
                  {isFa ? 'بکاپ و خروجی گرفتن' : 'Export & Backups'}
                </div>
                <p className="text-[var(--text-secondary)] leading-relaxed">
                  {isFa
                    ? 'هر گفتگو را با دکمه دانلود بالای چت به فایل Markdown ذخیره کنید، حافظه‌تان را در Settings به .txt خروجی بگیرید و فایل‌های Cowork را مستقیم به Word، اسلاید یا Excel تبدیل کنید.'
                    : 'Download any conversation as Markdown from the top bar, export your memories as .txt in Settings, or export Cowork deliverables to Word, Slides, CSV, or HTML.'}
                </p>
              </div>

              <div className="p-4 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-2">
                <div className="flex items-center gap-2 font-semibold text-[var(--text-primary)]">
                  <Mic className="w-4 h-4 text-[var(--accent)]" />
                  {isFa ? 'برگشت سریع به صفحه اول' : 'Quick Return Home'}
                </div>
                <p className="text-[var(--text-secondary)] leading-relaxed">
                  {isFa
                    ? 'هر زمان روی لوگوی Hearth AI کلیک کنید، بلافاصله به صفحه اول (شروع گفتگوی جدید) برمی‌گردید.'
                    : 'Click the Hearth AI logo anywhere in the app to instantly return to the Home / New Chat screen.'}
                </p>
              </div>
            </div>
          </section>
        )}
      </main>
    </div>
  );
};
