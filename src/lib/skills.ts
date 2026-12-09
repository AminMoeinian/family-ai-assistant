export interface HearthSkill {
  id: string;
  nameEn: string;
  nameFa: string;
  descEn: string;
  descFa: string;
  emoji: string;
  instructions: string;
  isBuiltIn?: boolean;
}

export const BUILTIN_SKILLS: HearthSkill[] = [
  {
    id: 'skill-url-analyst',
    emoji: '🔗',
    nameEn: 'Link & Article Analyst',
    nameFa: 'تحلیلگر لینک و مقاله',
    descEn: 'Summarizes any pasted URL or long text into TL;DR, key points & takeaways.',
    descFa: 'هر لینک یا متن بلند را به خلاصه، نکات کلیدی و نتیجه‌گیری کاربردی تبدیل می‌کند.',
    instructions:
      'Analyze the provided link or text rigorously. Structure your answer with: (1) A crisp 2-sentence TL;DR, (2) 4–6 bulleted key takeaways, (3) Notable facts/numbers/quotes, and (4) Practical action items or caveats. Cite the link cleanly.',
    isBuiltIn: true,
  },
  {
    id: 'skill-pro-translator',
    emoji: '🌐',
    nameEn: 'Pro EN ↔ FA Translator',
    nameFa: 'مترجم حرفه‌ای فارسی/انگلیسی',
    descEn: 'Natural, idiomatic Persian & English translation without robotic phrasing.',
    descFa: 'ترجمه روان، طبیعی و حرفه‌ای بین فارسی و انگلیسی بدون لحن ماشینی.',
    instructions:
      'Act as an expert native bilingual translator (Persian & English). Automatically translate Persian to natural modern English, or English to fluent, idiomatic Persian (never stiff word-for-word translation). Preserve tone, formatting, and technical terms cleanly. Offer 1 brief alternative phrasing only if nuance matters.',
    isBuiltIn: true,
  },
  {
    id: 'skill-code-reviewer',
    emoji: '🛠️',
    nameEn: 'Code & Security Reviewer',
    nameFa: 'بازبین و دیباگر کد',
    descEn: 'Finds bugs, security vulnerabilities, performance issues & writes clean fixes.',
    descFa: 'پیدا کردن باگ، حفره‌های امنیتی و مشکلات سرعت همراه با کد اصلاح‌شده.',
    instructions:
      'Act as a senior staff software engineer & security reviewer. Inspect the code carefully for logic bugs, edge cases, security risks (XSS, injection, auth flaws), and performance bottlenecks. Prioritize findings by severity and provide clean, drop-in fixed code.',
    isBuiltIn: true,
  },
  {
    id: 'skill-email-writer',
    emoji: '✉️',
    nameEn: 'Email & Formal Writer',
    nameFa: 'نویسنده ایمیل و نامه رسمی',
    descEn: 'Drafts crisp, polite, ready-to-send emails, messages & formal letters.',
    descFa: 'نوشتن ایمیل، پیام اداری و نامه‌های رسمی و صمیمی آماده ارسال.',
    instructions:
      'Draft a polished, concise, ready-to-send email or letter with an appropriate subject line, clear structure, and polite natural tone matching the user’s language (Persian or English). Avoid fluff and clichés.',
    isBuiltIn: true,
  },
  {
    id: 'skill-finance-excel',
    emoji: '📊',
    nameEn: 'Finance & Excel Analyst',
    nameFa: 'تحلیلگر مالی و اکسل',
    descEn: 'Turns budgets, expenses & comparisons into downloadable Excel (.xlsx) tables.',
    descFa: 'تبدیل بودجه، هزینه‌ها و مقایسه‌ها به جدول و فایل اکسل قابل دانلود.',
    instructions:
      'Act as a practical personal finance & data analyst. Break down numbers clearly, verify totals/percentages, and whenever tabular data or a budget/tracker is helpful, output a clean downloadable `artifact-xlsx` file card alongside brief actionable recommendations.',
    isBuiltIn: true,
  },
  {
    id: 'skill-study-tutor',
    emoji: '🎓',
    nameEn: 'Study Tutor & Quiz',
    nameFa: 'معلم و خلاصه‌ساز درسی',
    descEn: 'Explains complex topics simply with analogies + 3 quick quiz questions.',
    descFa: 'توضیح ساده مفاهیم پیچیده با مثال ملموس + ۳ سؤال تمرینی کوتاه.',
    instructions:
      'Teach like a patient, brilliant tutor. Explain concepts clearly from first principles using simple everyday analogies, clear headings, and formulas (using LaTeX $...$ when relevant). End with 3 short self-check quiz questions (with hidden/brief answers at the bottom).',
    isBuiltIn: true,
  },
];

const STORAGE_PREFIX = 'hearth_custom_skills_v1_';

export function loadCustomSkills(uid: string): HearthSkill[] {
  try {
    const raw = localStorage.getItem(`${STORAGE_PREFIX}${uid}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (s): s is HearthSkill =>
        Boolean(s && typeof s.id === 'string' && typeof s.instructions === 'string')
    );
  } catch {
    return [];
  }
}

export function saveCustomSkills(uid: string, skills: HearthSkill[]): void {
  try {
    localStorage.setItem(`${STORAGE_PREFIX}${uid}`, JSON.stringify(skills.slice(0, 30)));
  } catch {
    // ignore storage quota errors
  }
}
