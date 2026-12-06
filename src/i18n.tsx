import React, { createContext, useContext, useEffect, useState } from 'react';

export type Language = 'en' | 'fa';

const DICT = {
  en: {
    appName: 'Hearth AI',
    appSubtitle: 'Family Personal Assistant',
    newChat: 'New Chat',
    searchChats: 'Search chats…',
    projects: 'Projects & Folders',
    newProject: 'New',
    recentChats: 'Recent Chats',
    noChatsYet: 'No chats yet. Start a conversation!',
    settingsAndMemory: 'Settings & Memory',
    adminPanel: 'Admin Panel',
    signOut: 'Sign Out',
    dailyQuota: 'Daily Shared Quota',
    unlimitedAdmin: 'Unlimited (Admin)',
    messagesUsed: 'used today',
    welcomeGreeting: 'How can I help you today,',
    welcomeSub: 'Ask anything in English or Persian, brainstorm ideas, or upload files to a project.',
    composerPlaceholder: 'Message Hearth AI… (Shift+Enter for new line)',
    send: 'Send',
    stop: 'Stop',
    copy: 'Copy',
    copied: 'Copied',
    regenerate: 'Regenerate',
    memoryBadge: 'Memory',
    chooseModel: 'Choose Assistant Style',
    backToChat: 'Back to Chat',
    signInTitle: 'Welcome to Hearth AI',
    signInSub: 'Private, family-friendly multi-model AI assistant.',
    continueWithGoogle: 'Continue with Google',
    pendingTitle: 'Account Pending Admin Approval',
    pendingSub: 'Your account has been created safely. Once the family admin approves it, this page will unlock automatically.',
    suspendedTitle: 'Account Suspended',
    starter1Title: 'Plan a cozy weekend meal',
    starter1Prompt: 'Suggest 3 easy, healthy family dinner ideas we can cook in under 35 minutes.',
    starter2Title: 'Explain a topic simply',
    starter2Prompt: 'Explain how solar panels work in simple, everyday language with a quick analogy.',
    starter3Title: 'Help polish an email',
    starter3Prompt: 'Help me write a polite, warm email to a teacher asking for a quick meeting next week.',
    starter4Title: 'Brainstorm travel ideas',
    starter4Prompt: 'Create a relaxed 4-day family itinerary for a spring trip with kids and grandparents.',
  },
  fa: {
    appName: 'هارت AI',
    appSubtitle: 'دستیار هوشمند خانوادگی',
    newChat: 'گفتگوی جدید',
    searchChats: 'جستجو در گفتگوها…',
    projects: 'پروژه‌ها و پوشه‌ها',
    newProject: 'جدید',
    recentChats: 'گفتگوهای اخیر',
    noChatsYet: 'هنوز گفتگویی ندارید. اولین پیام را بفرستید!',
    settingsAndMemory: 'تنظیمات، حافظه و کلیدها',
    adminPanel: 'پنل مدیریت',
    signOut: 'خروج',
    dailyQuota: 'سهمیه اشتراکی روزانه',
    unlimitedAdmin: 'نامحدود (ادمین)',
    messagesUsed: 'مصرف امروز',
    welcomeGreeting: 'امروز چطور می‌تونم کمکت کنم،',
    welcomeSub: 'هر سوالی داری به فارسی یا انگلیسی بپرس، ایده‌پردازی کن، یا فایل‌ها رو توی پروژه آپلود کن.',
    composerPlaceholder: 'پیام خود را بنویسید… (Shift+Enter برای خط جدید)',
    send: 'ارسال',
    stop: 'توقف',
    copy: 'کپی',
    copied: 'کپی شد',
    regenerate: 'پاسخ مجدد',
    memoryBadge: 'حافظه',
    chooseModel: 'انتخاب مدل دستیار',
    backToChat: 'بازگشت به گفتگو',
    signInTitle: 'خوش آمدید به هارت AI',
    signInSub: 'دستیار هوشمند خصوصی و چندمدله برای خانواده.',
    continueWithGoogle: 'ورود با اکانت گوگل',
    pendingTitle: 'در انتظار تایید ادمین خانواده',
    pendingSub: 'اکانت شما با موفقیت ساخته شد. به محض اینکه ادمین خانواده آن را تایید کند، این صفحه به‌صورت خودکار باز می‌شود.',
    suspendedTitle: 'حساب کاربری غیرفعال شده است',
    starter1Title: 'پیشنهاد شام سریع و سالم',
    starter1Prompt: '۳ ایده شام خوشمزه، سالم و خانوادگی پیشنهاد بده که زیر ۳۵ دقیقه آماده بشه.',
    starter2Title: 'توضیح ساده یک موضوع علمی',
    starter2Prompt: 'به زبان خیلی ساده و با یک مثال روزمره توضیح بده پنل‌های خورشیدی چطور برق تولید می‌کنن.',
    starter3Title: 'نوشتن یک پیام محترمانه',
    starter3Prompt: 'کمکم کن یک پیام محترمانه و صمیمی برای معلم بنویسم و وقت یک جلسه کوتاه برای هفته آینده بگیرم.',
    starter4Title: 'برنامه‌ریزی سفر خانوادگی',
    starter4Prompt: 'یک برنامه سفر ۳ روزه و آرامش‌بخش خانوادگی برای آخر هفته پیشنهاد بده.',
  },
} as const;

export type TranslationKey = keyof typeof DICT.en;

interface I18nContextValue {
  lang: Language;
  isRtl: boolean;
  setLang: (lang: Language) => void;
  toggleLang: () => void;
  t: (key: TranslationKey) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export const I18nProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [lang, setLangState] = useState<Language>(() => {
    const saved = localStorage.getItem('hearth-lang');
    return saved === 'fa' ? 'fa' : 'en';
  });

  useEffect(() => {
    localStorage.setItem('hearth-lang', lang);
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'fa' ? 'rtl' : 'ltr';
  }, [lang]);

  const setLang = (next: Language) => setLangState(next);
  const toggleLang = () => setLangState((prev) => (prev === 'en' ? 'fa' : 'en'));
  const t = (key: TranslationKey) => DICT[lang][key];

  return (
    <I18nContext.Provider value={{ lang, isRtl: lang === 'fa', setLang, toggleLang, t }}>
      {children}
    </I18nContext.Provider>
  );
};

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) {
    throw new Error('useI18n must be used inside I18nProvider');
  }
  return ctx;
}
