/**
 * Hearth AI — 100% Free, Zero-Risk Cloudflare Worker AI Proxy
 *
 * Security Guarantees:
 * 1. ALL Admin AI API keys live ONLY in Cloudflare Worker Secrets (encrypted at rest).
 *    No user — not even with Chrome DevTools — can ever see the admin's API keys.
 * 2. Every request verifies the Firebase Auth ID token cryptographically (RS256 via Google's
 *    official public JWKS endpoint) and checks issuer, audience, and expiration.
 * 3. Checks `users/{uid}` in Firestore using the caller's own verified token to enforce
 *    `status == "approved"` and daily shared quota.
 * 4. Strict CORS allowlist (only your GitHub Pages site + localhost dev server).
 */

export interface Env {
  FIREBASE_PROJECT_ID: string;
  ALLOWED_ORIGINS: string;
  // Encrypted Cloudflare Secrets (`npx wrangler secret put <NAME>`)
  GEMINI_API_KEY?: string;
  GEMINI_PAID_API_KEY?: string;
  GROQ_API_KEY?: string;
  CEREBRAS_API_KEY?: string;
  OPENROUTER_API_KEY?: string;
  MISTRAL_API_KEY?: string;
  NVIDIA_API_KEY?: string;
  HUGGINGFACE_API_KEY?: string;
  COHERE_API_KEY?: string;
  OPENAI_API_KEY?: string;
  ANTHROPIC_API_KEY?: string;
  // Optional search API keys (Worker also has built-in 100% free live search!)
  TAVILY_API_KEY?: string;
  BRAVE_SEARCH_API_KEY?: string;
  SERPER_API_KEY?: string;
  // Optional server-to-server secret for trusted sibling apps on the same Cloudflare account (e.g. SedaNote)
  INTERNAL_APP_SECRET?: string;
  // Dynamic numbered pool slots (e.g. GEMINI_API_KEY_2 .. GEMINI_API_KEY_15, GROQ_API_KEY_2, etc.)
  [key: string]: string | undefined;
}

interface WebSearchResult {
  title: string;
  url: string;
  snippet: string;
}

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(Number(dec)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanSearchQuery(raw: string): string {
  let q = raw.replace(/\s+/g, ' ').trim();
  // Remove conversational filler words for sharper web search results
  const cleaned = q
    .replace(/[؟?!.،,«»"']+/g, ' ')
    .replace(
      /^(آیا|ایا|ببینم|لطفا|لطفاً|میشه بگی|می‌شه بگی|بگو|بهم بگو|به من بگو|میخوام بدونم|می‌خوام بدونم|سرچ کن|جستجو کن|درباره|درباره‌ی|در مورد|راجع به|راجب|please|can you tell me|tell me about|tell me|search for|look up|find out|do you know|have you heard of)\s+/gi,
      ''
    )
    .replace(
      /\s+(?:(?:رو|را)\s+)?(میشناسیش|می‌شناسیش|میشناسی|می‌شناسی|میشناسید|می‌شناسید|بشناس|معرفی کن|توضیح بده|برام پیدا کن|پیدا کن|سرچ کن|جستجو کن|کیه|کیست|چیه|چیست|کجاست|چه کسی است|چه کسی هست|چی هست)$/gi,
      ''
    )
    .replace(/^(who is|what is|who was|what was)\s+/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.length >= 2 ? cleaned.slice(0, 180) : q.slice(0, 180);
}

function unwrapDdgUrl(href: string): string {
  const cleanHref = decodeHtmlEntities(href);
  try {
    const full = cleanHref.startsWith('//') ? `https:${cleanHref}` : cleanHref;
    const u = new URL(full);
    const uddg = u.searchParams.get('uddg');
    if (uddg) return uddg;
    if (full.startsWith('http')) return full;
  } catch {
    // ignore
  }
  return cleanHref;
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs = 3800
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function isSafePublicUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
    const host = u.hostname.toLowerCase();
    if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal') || host.endsWith('.localhost')) {
      return false;
    }
    if (host.includes(':')) return false; // block IPv6 literals
    // Block raw private/link-local/loopback IPv4 ranges (SSRF guard)
    const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
    if (ipv4) {
      const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
      if (
        a === 0 ||
        a === 10 ||
        a === 127 ||
        (a === 169 && b === 254) ||
        (a === 172 && b >= 16 && b <= 31) ||
        (a === 192 && b === 168) ||
        (a === 100 && b >= 64 && b <= 127)
      ) {
        return false;
      }
    }
    return true;
  } catch {
    return false;
  }
}

function extractPublicUrls(text: string): string[] {
  const matches = text.match(/https?:\/\/[^\s<>()\[\]"'`]+/gi) || [];
  const cleaned = matches
    .map((m) => m.replace(/[.,;:!?؟،)]+$/, ''))
    .filter((u) => isSafePublicUrl(u));
  return Array.from(new Set(cleaned)).slice(0, 2);
}

async function fetchReadablePage(url: string): Promise<{ url: string; title: string; text: string } | null> {
  if (!isSafePublicUrl(url)) return null;
  try {
    const res = await fetchWithTimeout(
      url,
      {
        redirect: 'follow',
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
          Accept: 'text/html,application/xhtml+xml,text/plain,application/json;q=0.9,*/*;q=0.5',
          'Accept-Language': 'fa-IR,fa;q=0.9,en-US;q=0.8,en;q=0.7',
        },
      },
      4500
    );
    if (!res.ok) return null;
    if (!isSafePublicUrl(res.url || url)) return null;

    const ct = (res.headers.get('Content-Type') || '').toLowerCase();
    if (
      ct &&
      !ct.includes('text/') &&
      !ct.includes('json') &&
      !ct.includes('xml') &&
      !ct.includes('xhtml')
    ) {
      return null;
    }

    const raw = (await res.text()).slice(0, 260_000);
    if (ct.includes('json') || ct.includes('text/plain')) {
      return { url: res.url || url, title: new URL(url).hostname, text: raw.slice(0, 7000).trim() };
    }

    const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(raw);
    const descMatch =
      /<meta[^>]+name=["']description["'][^>]+content=["']([\s\S]*?)["'][^>]*>/i.exec(raw) ||
      /<meta[^>]+content=["']([\s\S]*?)["'][^>]+name=["']description["'][^>]*>/i.exec(raw);
    const title = titleMatch ? decodeHtmlEntities(titleMatch[1]).slice(0, 160) : new URL(url).hostname;
    const desc = descMatch ? decodeHtmlEntities(descMatch[1]).slice(0, 320) : '';

    const stripped = raw
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
      .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
      .replace(/<nav[\s\S]*?<\/nav>/gi, ' ')
      .replace(/<footer[\s\S]*?<\/footer>/gi, ' ')
      .replace(/<(p|div|h[1-6]|li|tr|br)\b[^>]*>/gi, '\n')
      .replace(/<[^>]+>/g, ' ');

    const cleanedText = decodeHtmlEntities(stripped)
      .replace(/[ \t]+/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trim()
      .slice(0, 7000);

    const finalBody = desc ? `Description: ${desc}\n\n${cleanedText}` : cleanedText;
    if (finalBody.length < 40) return null;
    return { url: res.url || url, title, text: finalBody };
  } catch {
    return null;
  }
}

async function searchBraveHtml(query: string): Promise<WebSearchResult[]> {
  try {
    const res = await fetchWithTimeout(
      `https://search.brave.com/search?q=${encodeURIComponent(query)}`,
      {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
          Accept: 'text/html,application/xhtml+xml',
          'Accept-Language': 'en-US,en;q=0.9,fa;q=0.8',
        },
      },
      4000
    );
    if (!res.ok) return [];
    const html = await res.text();
    const parts = html.split('data-type="web"').slice(1, 10);
    const results: WebSearchResult[] = [];

    for (const block of parts) {
      const chunk = block.slice(0, 4200);
      const hrefMatch = chunk.match(/href="((?:\/go\/v1\/|https?:\/\/)[^"]+)"/);
      const titleMatch = chunk.match(/search-snippet-title[^>]*>([\s\S]*?)<\/div>/);
      const descMatch = chunk.match(/class="content [^"]*"[^>]*>([\s\S]*?)<\/div>/);
      const citeMatch = chunk.match(/class="snippet-url[^"]*"[^>]*>([\s\S]*?)<\/cite>/);

      const stripComments = (s: string) => s.replace(/<!--[\s\S]*?-->/g, ' ');
      const title = titleMatch ? decodeHtmlEntities(stripComments(titleMatch[1])) : '';
      const snippet = descMatch ? decodeHtmlEntities(stripComments(descMatch[1])) : '';
      const citeText = citeMatch
        ? decodeHtmlEntities(stripComments(citeMatch[1])).replace(/\s*›\s*/g, '/').replace(/\s+/g, '')
        : '';

      let url = '';
      if (hrefMatch) {
        const rawHref = decodeHtmlEntities(hrefMatch[1]);
        url = rawHref.startsWith('/go/v1/') ? `https://search.brave.com${rawHref}` : rawHref;
      } else if (citeText.startsWith('http')) {
        url = citeText;
      }

      if (title && url.startsWith('http')) {
        results.push({
          title,
          url,
          snippet: snippet || (citeText ? `Source: ${citeText}` : ''),
        });
      }
    }
    return results;
  } catch {
    return [];
  }
}

/**
 * Fast context-aware & bilingual Google query builder (~200ms via Groq free tier):
 * - Rewrites follow-up questions using recent chat turns (e.g. "تحصیلاتش چیه؟" -> "امین معینیان تحصیلات OR Amin Moeinian education")
 * - For Persian people/brands/global topics, creates a clean bilingual OR-query (e.g. `"امین معینیان" OR "Amin Moeinian"`)
 *   without over-quoting normal Persian questions (like "قیمت دلار امروز").
 */
async function buildCombinedSearchQuery(
  cleanedQuery: string,
  env: Env,
  recentMessages?: ChatTurn[]
): Promise<string> {
  const isFa = /[\u0600-\u06FF]/.test(cleanedQuery);
  const priorTurns = (recentMessages || []).slice(-4, -1);
  const looksLikeFollowUp =
    priorTurns.length > 0 &&
    (cleanedQuery.length < 48 ||
      /\b(he|she|his|her|they|their|it|its|that|this|there)\b/i.test(cleanedQuery) ||
      /(ایشون|او |اون |توش|آنجا|اونجا|بیشتر بگو|ادامه|تحصیلاتش|سنش|شغلش|سایتش|لینکش|کتابش|فیلمش|قیمتش)/.test(
        cleanedQuery
      ));

  if (!isFa && !looksLikeFollowUp) return cleanedQuery;

  const groqKey = getSecretKey(env, 'groq');
  if (!groqKey) return cleanedQuery;

  const contextBlock = looksLikeFollowUp
    ? priorTurns
        .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${(m.content || '').slice(0, 220)}`)
        .join('\n')
    : '';

  try {
    const res = await fetchWithTimeout(
      'https://api.groq.com/openai/v1/chat/completions',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${groqKey}`,
        },
        body: JSON.stringify({
          model: 'qwen/qwen3.8-27b',
          temperature: 0,
          max_tokens: 120,
          reasoning_format: 'hidden',
          messages: [
            {
              role: 'system',
              content:
                'You optimize a user message into ONE crisp Google search query. Rules:\n' +
                '1. If prior context is provided and the latest message is a follow-up, resolve pronouns/references into a standalone query.\n' +
                '2. If the query asks about a Persian/Iranian person, brand, or global topic in Persian, output: "Persian Name" OR "Standard English Spelling" (e.g. "امین معینیان" OR "Amin Moeinian").\n' +
                '3. For Iran-local live queries (dollar/gold price in Iran, Tehran weather, local Iranian news), keep a clean unquoted Persian query.\n' +
                '4. Never wrap general multi-word questions in quotes. Output ONLY the final search query on one line, no explanation.',
            },
            {
              role: 'user',
              content: contextBlock
                ? `Recent chat:\n${contextBlock}\n\nLatest query: ${cleanedQuery}`
                : cleanedQuery,
            },
          ],
        }),
      },
      2200
    );
    if (res.ok) {
      const data = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const optimized = (data.choices?.[0]?.message?.content || '')
        .replace(/<think>[\s\S]*?<\/think>/gi, '')
        .replace(/[\r\n]+/g, ' ')
        .trim()
        .slice(0, 140);
      if (optimized.length >= 2) {
        return optimized;
      }
    }
  } catch {
    // ignore
  }
  return cleanedQuery;
}

async function searchBingRss(query: string): Promise<WebSearchResult[]> {
  try {
    const res = await fetch(
      `https://www.bing.com/search?q=${encodeURIComponent(query)}&format=rss&count=8`,
      {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
          Accept: 'application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.8',
          'Accept-Language': 'fa-IR,fa;q=0.9,en-US;q=0.8,en;q=0.7',
        },
      }
    );
    if (!res.ok) return [];
    const xml = await res.text();
    const results: WebSearchResult[] = [];
    const itemRegex =
      /<item>[\s\S]*?<title>([\s\S]*?)<\/title>[\s\S]*?<link>([\s\S]*?)<\/link>[\s\S]*?(?:<description>([\s\S]*?)<\/description>)?[\s\S]*?<\/item>/g;
    let m: RegExpExecArray | null;
    while ((m = itemRegex.exec(xml)) !== null && results.length < 8) {
      const title = decodeHtmlEntities(m[1].replace(/<!\[CDATA\[|\]\]>/g, ''));
      const url = decodeHtmlEntities(m[2].replace(/<!\[CDATA\[|\]\]>/g, '')).trim();
      const snippet = decodeHtmlEntities((m[3] || '').replace(/<!\[CDATA\[|\]\]>/g, ''));
      if (title && url.startsWith('http')) {
        results.push({ title, url, snippet });
      }
    }
    return results;
  } catch {
    return [];
  }
}

async function searchDuckDuckGoHtml(query: string): Promise<WebSearchResult[]> {
  try {
    const res = await fetch(
      `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`,
      {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
          Accept: 'text/html,application/xhtml+xml',
          'Accept-Language': 'fa-IR,fa;q=0.9,en-US;q=0.8,en;q=0.7',
        },
      }
    );
    if (!res.ok) return [];
    const html = await res.text();
    const results: WebSearchResult[] = [];

    const linkRegex = /class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g;
    const snippetRegex = /class="result__snippet"[^>]*>([\s\S]*?)<\/(?:a|div|span)>/g;

    const links: Array<{ url: string; title: string }> = [];
    let m: RegExpExecArray | null;
    while ((m = linkRegex.exec(html)) !== null && links.length < 8) {
      const url = unwrapDdgUrl(m[1]);
      const title = decodeHtmlEntities(m[2]);
      if (title && url.startsWith('http')) {
        links.push({ url, title });
      }
    }

    const snippets: string[] = [];
    while ((m = snippetRegex.exec(html)) !== null && snippets.length < 8) {
      snippets.push(decodeHtmlEntities(m[1]));
    }

    for (let i = 0; i < links.length; i++) {
      results.push({
        title: links[i].title,
        url: links[i].url,
        snippet: snippets[i] || '',
      });
    }
    return results;
  } catch {
    return [];
  }
}

async function searchDuckDuckGoLite(query: string): Promise<WebSearchResult[]> {
  try {
    const res = await fetch('https://lite.duckduckgo.com/lite/', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      },
      body: `q=${encodeURIComponent(query)}`,
    });
    if (!res.ok) return [];
    const html = await res.text();
    const results: WebSearchResult[] = [];
    const linkRegex = /<a[^>]+class=['"]result-link['"][^>]+href=['"]([^'"]+)['"][^>]*>([\s\S]*?)<\/a>/g;
    const snipRegex = /<td[^>]+class=['"]result-snippet['"][^>]*>([\s\S]*?)<\/td>/g;

    const links: Array<{ url: string; title: string }> = [];
    let m: RegExpExecArray | null;
    while ((m = linkRegex.exec(html)) !== null && links.length < 8) {
      const url = unwrapDdgUrl(m[1]);
      const title = decodeHtmlEntities(m[2]);
      if (title && url.startsWith('http')) links.push({ url, title });
    }
    const snippets: string[] = [];
    while ((m = snipRegex.exec(html)) !== null && snippets.length < 8) {
      snippets.push(decodeHtmlEntities(m[1]));
    }
    for (let i = 0; i < links.length; i++) {
      results.push({ title: links[i].title, url: links[i].url, snippet: snippets[i] || '' });
    }
    return results;
  } catch {
    return [];
  }
}

async function searchWikipediaAndNews(query: string): Promise<WebSearchResult[]> {
  const results: WebSearchResult[] = [];
  const isFa = /[\u0600-\u06FF]/.test(query);
  const wikiLang = isFa ? 'fa' : 'en';

  const [wikiRes, newsRes] = await Promise.allSettled([
    fetch(
      `https://${wikiLang}.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(
        query
      )}&srlimit=4&format=json&utf8=1`,
      { headers: { 'User-Agent': 'HearthAI/1.0 (Family Assistant)' } }
    ).then((r) => (r.ok ? r.json() : null)),
    fetch(
      `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=${
        isFa ? 'fa&gl=IR&ceid=IR:fa' : 'en-US&gl=US&ceid=US:en'
      }`,
      { headers: { 'User-Agent': 'Mozilla/5.0' } }
    ).then((r) => (r.ok ? r.text() : '')),
  ]);

  if (wikiRes.status === 'fulfilled' && wikiRes.value) {
    const items = (
      wikiRes.value as {
        query?: { search?: Array<{ title: string; snippet?: string }> };
      }
    ).query?.search;
    const queryWords = query
      .toLowerCase()
      .split(/\s+/)
      .filter((w) => w.length >= 2);
    for (const item of items || []) {
      const cleanSnip = decodeHtmlEntities(item.snippet || '');
      const haystack = `${item.title} ${cleanSnip}`.toLowerCase();
      // Only include Wikipedia results that genuinely match the query (avoid unrelated namesake pages!)
      const matchesAll =
        queryWords.length <= 3
          ? queryWords.every((w) => haystack.includes(w))
          : queryWords.filter((w) => haystack.includes(w)).length >= Math.ceil(queryWords.length * 0.6);
      if (!matchesAll) continue;
      results.push({
        title: `${item.title} — Wikipedia`,
        url: `https://${wikiLang}.wikipedia.org/wiki/${encodeURIComponent(
          item.title.replace(/ /g, '_')
        )}`,
        snippet: cleanSnip,
      });
    }
  }

  if (newsRes.status === 'fulfilled' && newsRes.value) {
    const xml = newsRes.value;
    const itemRegex = /<item>[\s\S]*?<title>([\s\S]*?)<\/title>[\s\S]*?<link>([\s\S]*?)<\/link>[\s\S]*?(?:<pubDate>([\s\S]*?)<\/pubDate>)?[\s\S]*?<\/item>/g;
    let m: RegExpExecArray | null;
    let count = 0;
    while ((m = itemRegex.exec(xml)) !== null && count < 4) {
      const title = decodeHtmlEntities(m[1].replace(/<!\[CDATA\[|\]\]>/g, ''));
      const url = m[2].trim();
      const pubDate = m[3] ? m[3].trim() : '';
      if (title && url.startsWith('http')) {
        results.push({ title, url, snippet: pubDate ? `Published: ${pubDate}` : '' });
        count++;
      }
    }
  }

  return results;
}

async function performLiveWebSearch(
  rawQuery: string,
  env: Env,
  recentMessages?: ChatTurn[]
): Promise<{
  query: string;
  results: WebSearchResult[];
  engine: string;
}> {
  const query = cleanSearchQuery(rawQuery);
  if (!query) return { query: '', results: [], engine: 'none' };

  // Build context-aware & bilingual query once (handles follow-ups & Persian+English transliteration)
  const searchQuery = await buildCombinedSearchQuery(query, env, recentMessages);

  // 0. Optional Serper.dev Google Search API (2,500 free Google searches, supports multi-key pool!)
  for (const serperKey of collectPoolKeysByEnvPrefix(env, 'SERPER_API_KEY')) {
    try {
      const res = await fetchWithTimeout(
        'https://google.serper.dev/search',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-API-KEY': serperKey,
          },
          body: JSON.stringify({ q: searchQuery, num: 8 }),
        },
        3500
      );
      if (res.ok) {
        const data = (await res.json()) as {
          answerBox?: { title?: string; answer?: string; snippet?: string; link?: string };
          knowledgeGraph?: { title?: string; type?: string; description?: string; website?: string; descriptionLink?: string };
          organic?: Array<{ title: string; link: string; snippet?: string }>;
        };
        const mapped: WebSearchResult[] = [];
        if (data.answerBox && (data.answerBox.answer || data.answerBox.snippet)) {
          mapped.push({
            title: data.answerBox.title || query,
            url: data.answerBox.link || 'https://www.google.com',
            snippet: data.answerBox.answer || data.answerBox.snippet || '',
          });
        }
        if (data.knowledgeGraph && (data.knowledgeGraph.description || data.knowledgeGraph.type)) {
          mapped.push({
            title: `${data.knowledgeGraph.title || query}${data.knowledgeGraph.type ? ` (${data.knowledgeGraph.type})` : ''}`,
            url: data.knowledgeGraph.descriptionLink || data.knowledgeGraph.website || 'https://www.google.com',
            snippet: data.knowledgeGraph.description || '',
          });
        }
        for (const r of data.organic || []) {
          mapped.push({
            title: r.title,
            url: r.link,
            snippet: r.snippet || '',
          });
        }
        if (mapped.length > 0) return { query: searchQuery, results: mapped.slice(0, 8), engine: 'serper-google' };
      }
    } catch {
      // try next key or fall through
    }
  }

  // 1. Optional Tavily API key (1,000 free AI searches/month, supports multi-key pool!)
  for (const tavilyKey of collectPoolKeysByEnvPrefix(env, 'TAVILY_API_KEY')) {
    try {
      const res = await fetchWithTimeout(
        'https://api.tavily.com/search',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            api_key: tavilyKey,
            query: searchQuery,
            max_results: 6,
          }),
        },
        3500
      );
      if (res.ok) {
        const data = (await res.json()) as {
          results?: Array<{ title: string; url: string; content: string }>;
        };
        const mapped = (data.results || []).map((r) => ({
          title: r.title,
          url: r.url,
          snippet: r.content.slice(0, 320),
        }));
        if (mapped.length > 0) return { query: searchQuery, results: mapped, engine: 'tavily' };
      }
    } catch {
      // try next key or fall through
    }
  }

  // 2. Optional Brave Search API key (supports multi-key pool!)
  for (const braveKey of collectPoolKeysByEnvPrefix(env, 'BRAVE_SEARCH_API_KEY')) {
    try {
      const res = await fetchWithTimeout(
        `https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(searchQuery)}&count=6`,
        {
          headers: {
            Accept: 'application/json',
            'X-Subscription-Token': braveKey,
          },
        },
        3500
      );
      if (res.ok) {
        const data = (await res.json()) as {
          web?: { results?: Array<{ title: string; url: string; description: string }> };
        };
        const mapped = (data.web?.results || []).map((r) => ({
          title: r.title,
          url: r.url,
          snippet: decodeHtmlEntities(r.description || '').slice(0, 320),
        }));
        if (mapped.length > 0) return { query: searchQuery, results: mapped, engine: 'brave' };
      }
    } catch {
      // try next key or fall through
    }
  }

  // 3. Free Brave Search HTML (SINGLE bilingual OR-query request — fast, zero burst rate-limit!)
  const braveResults = await searchBraveHtml(searchQuery);
  if (braveResults.length > 0) {
    return { query: searchQuery, results: braveResults.slice(0, 8), engine: 'brave-web' };
  }

  // 4. Fast fallback: Wikipedia + Google News RSS (never blocked, <500ms)
  const fallback = await searchWikipediaAndNews(query);
  if (fallback.length > 0) return { query, results: fallback.slice(0, 6), engine: 'wiki-news' };

  return { query, results: [], engine: 'empty' };
}

type ProviderId =
  | 'auto'
  | 'gemini'
  | 'groq'
  | 'cerebras'
  | 'openrouter'
  | 'mistral'
  | 'nvidia'
  | 'huggingface'
  | 'cohere'
  | 'openai'
  | 'anthropic';

type ThinkingEffort = 'low' | 'medium' | 'high';

interface ChatAttachment {
  kind: 'image' | 'file';
  name: string;
  mimeType: string;
  dataUrl?: string;
  extractedText?: string;
}

interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
  attachments?: ChatAttachment[];
}

function buildTextWithFiles(turn: ChatTurn): string {
  const fileBlocks = (turn.attachments || [])
    .filter((a) => a.kind === 'file' && a.extractedText)
    .map((a) => `--- Attached File: ${a.name} ---\n${a.extractedText!.slice(0, 30000)}`)
    .join('\n\n');
  const main = (turn.content || '').slice(0, 32000);
  if (!fileBlocks) return main;
  return main ? `${fileBlocks}\n\n${main}` : fileBlocks;
}

function parseDataUrl(dataUrl: string): { mimeType: string; base64: string } | null {
  const m = /^data:([^;]+);base64,(.+)$/.exec(dataUrl);
  if (!m) return null;
  return { mimeType: m[1], base64: m[2] };
}

const OPENAI_ENDPOINTS: Partial<Record<ProviderId, string>> = {
  groq: 'https://api.groq.com/openai/v1/chat/completions',
  cerebras: 'https://api.cerebras.ai/v1/chat/completions',
  openrouter: 'https://openrouter.ai/api/v1/chat/completions',
  mistral: 'https://api.mistral.ai/v1/chat/completions',
  nvidia: 'https://integrate.api.nvidia.com/v1/chat/completions',
  huggingface: 'https://router.huggingface.co/v1/chat/completions',
  cohere: 'https://api.cohere.ai/compatibility/v1/chat/completions',
  openai: 'https://api.openai.com/v1/chat/completions',
};

// Failover chain prioritizes ultra-high-quota Groq (28,800 req/day on 2x pool) first
// so failing over from NVIDIA/OpenRouter/Cohere NEVER drains precious Gemini Hydrogen quota!
const FREE_FAILOVER_CHAIN: Array<{ provider: ProviderId; modelId: string }> = [
  { provider: 'groq', modelId: 'qwen/qwen3.8-27b' },
  { provider: 'groq', modelId: 'openai/gpt-oss-120b' },
  { provider: 'cohere', modelId: 'command-a-plus-05-2026' },
  { provider: 'gemini', modelId: 'gemini-3.8-flash' },
  { provider: 'gemini', modelId: 'gemini-4-hydrogen' },
  { provider: 'nvidia', modelId: 'moonshotai/kimi-k3.1-pro' },
  { provider: 'mistral', modelId: 'mistral-medium-3.5' },
  { provider: 'openrouter', modelId: 'z-ai/glm-5.3:free' },
  { provider: 'openrouter', modelId: 'nvidia/nemotron-3-ultra-550b-a55b:free' },
  { provider: 'nvidia', modelId: 'qwen/qwen4-35b-a3b' },
  { provider: 'gemini', modelId: 'gemini-3.5-flash-lite' },
];

/**
 * Smart Automatic Web Search Classifier (zero latency, Persian + English):
 * High-recall detector for real-world factual questions (people, dates, history, news,
 * prices, weather, places, products, comparisons, explicit searches) while skipping
 * pure coding, translation, creative writing, and casual greetings.
 */
function shouldAutoWebSearch(messages: ChatTurn[], env: Env): boolean {
  const hasRealSearchApi =
    collectPoolKeysByEnvPrefix(env, 'SERPER_API_KEY').length > 0 ||
    collectPoolKeysByEnvPrefix(env, 'TAVILY_API_KEY').length > 0 ||
    collectPoolKeysByEnvPrefix(env, 'BRAVE_SEARCH_API_KEY').length > 0;
  if (!hasRealSearchApi) return false;

  const lastUser = [...messages].reverse().find((m) => m.role === 'user');
  if (!lastUser) return false;
  const text = (lastUser.content || '').trim();
  if (!text || text.length < 4) return false;

  const lower = text.toLowerCase();

  // 1. Explicit search request ALWAYS triggers
  if (
    /(سرچ|جستجو|توی اینترنت|در اینترنت|از گوگل|گوگل کن|آنلاین چک کن|\bgoogle\b|\bsearch\b|\blook up\b|\bfind online\b|\bcheck online\b)/i.test(
      lower
    )
  ) {
    return true;
  }

  // 2. Skip pure greetings, code blocks, long pasted texts, files, translations, or creative writing
  if (
    text.includes('```') ||
    text.length > 360 ||
    (lastUser.attachments && lastUser.attachments.length > 0) ||
    /^(سلام|درود|خوبی|چطوری|چخبرا|مرسی|ممنون|تشکر|ممنونم|دمت گرم|عالیه|اوکی|باشه|hi|hello|hey|thanks|thank you|ok|okay|bye)[!?.؟\s]*$/i.test(
      lower
    ) ||
    /^(translate|ترجمه|خلاصه کن|خلاصه‌سازی|summarize|rewrite|بازنویسی|ویرایش کن|اصلاح کن|fix this|debug|write a |بنوس|بنویس|یه شعر|شعر بگو|داستان بنویس|کد بنویس|create a |generate a )/i.test(
      lower
    )
  ) {
    return false;
  }

  // 3. Current events, prices, weather, sports, recent years
  if (
    /(امروز|الان|دیروز|امسال|پارسال|جدیدترین|آخرین|اخبار|خبر|قیمت|نرخ|دلار|یورو|طلا|سکه|بیت ?کوین|بیت‌کوین|تتر|بورس|آب ?و ?هوا|هواشناسی|نتیجه|بازی|لیگ|قهرمان|جام|ساعت الان|۲۰۲۴|۲۰۲۵|۲۰۲۶|۱۴۰۳|۱۴۰۴|۱۴۰۵)/.test(
      lower
    ) ||
    /\b(today|right now|latest|breaking|current|news|price|cost|weather|forecast|score|standings|who won|release date|launched|2024|2025|2026|stock|bitcoin|btc|eth|usd|exchange rate|near me|open hours)\b/.test(
      lower
    )
  ) {
    return true;
  }

  // 4. People, biography, dates, history, places, products, comparisons, factual lookups
  if (
    /(کیه|کیست|چه کسی|میشناسی|می‌شناسی|میشناسید|می‌شناسید|چنده|چقدره|چه سالی|کی مرد|کی فوت|فوت کرد|درگذشت|متولد|تولد|چند سالشه|سنش|تحصیلات|شغل|کجاست|کجا|آدرس|تلفن|سایت|وبسایت|بیوگرافی|معرفی|رئیس|مدیرعامل|موسس|سازنده|کارگردان|بازیگر|خواننده|نویسنده|مخترع|فوتبالیست|ورزشکار|شرکت|برند|گوشی|ماشین|نسخه|بهترین|مقایسه|تفاوت|جمعیت|پایتخت|فاصله|فیلم|سریال|کتاب|دانشگاه|دارو|عوارض|قانون|شرایط|تاریخ|نتایج|جدول)/.test(
      lower
    ) ||
    /\b(who is|who was|do you know|when did|what year|how old|born|died|where is|what happened|official site|official website|linkedin|github|biography|ceo of|founder of|president of|director of|specs|review of|best | vs |compare|population of|capital of)\b/.test(
      lower
    )
  ) {
    return true;
  }

  // 5. Short follow-up question right after a grounded assistant reply (e.g. "تحصیلاتش؟", "لینکش چیه")
  const prevAssistant = [...messages].reverse().find((m) => m.role === 'assistant');
  if (
    prevAssistant &&
    /https?:\/\//.test(prevAssistant.content || '') &&
    text.length <= 90 &&
    /(ایشون|او |اون |ش\b|بیشتر|لینک|منبع|سایت|ادامه|\bhe\b|\bshe\b|\bhis\b|\bher\b|\bmore\b|\blink\b|\bsource\b)/i.test(
      lower
    )
  ) {
    return true;
  }

  // 5. Any concise question ending with ? or ؟ (likely a real-world factual lookup)
  if ((text.endsWith('?') || text.endsWith('؟')) && text.length <= 160) {
    const isMathOrCode =
      /\b(code|function|react|python|typescript|javascript|css|html|sql|regex|solve|calculate|integral|derivative)\b/.test(
        lower
      ) || /(کد|تابع|ارور|خطا|معادله|انتگرال|مشتق|پایتون|ری‌اکت)/.test(lower);
    if (!isMathOrCode) return true;
  }

  return false;
}

/**
 * Smart Auto-Router: picks the optimal ordered candidate list based on prompt intent,
 * image attachments, web search requirement, and thinking effort — while load-balancing
 * quick tasks to preserve flagship Gemini Hydrogen quota.
 */
function pickAutoCandidates(
  messages: ChatTurn[],
  effort: ThinkingEffort,
  enableWebSearch: boolean,
  env: Env
): Array<{ provider: ProviderId; modelId: string }> {
  const lastUser = [...messages].reverse().find((m) => m.role === 'user');
  const text = (lastUser?.content || '').toLowerCase();
  const hasImage = (lastUser?.attachments || []).some((a) => a.kind === 'image' && a.dataUrl);
  const hasFile = (lastUser?.attachments || []).some((a) => a.kind === 'file');

  const isCodingOrMath =
    text.includes('```') ||
    /\b(code|bug|error|typescript|python|react|sql|algorithm|math|prove|calculate|debug|function)\b/.test(
      text
    ) ||
    /(کد|برنامه|ارور|خطا|ریاضی|اثبات|تحلیل|الگوریتم|پایتون|مقایسه)/.test(text);

  const isWritingOrTranslate =
    /\b(write|email|letter|translate|essay|story|poem|summarize|rewrite)\b/.test(text) ||
    /(ترجمه|ایمیل|نامه|خلاصه|داستان|شعر|متن|بازنویسی)/.test(text);

  let ranked: Array<{ provider: ProviderId; modelId: string }>;

  if (hasImage) {
    ranked = [
      { provider: 'gemini', modelId: 'gemini-4-hydrogen' },
      { provider: 'gemini', modelId: 'gemini-3.8-flash' },
      { provider: 'nvidia', modelId: 'nvidia/nemotron-3.5-super-vl-120b-a12b' },
      { provider: 'cohere', modelId: 'command-a-vision-07-2025' },
      { provider: 'openrouter', modelId: 'nvidia/nemotron-3.5-super-vl:free' },
      { provider: 'openai', modelId: 'gpt-4o' },
      { provider: 'anthropic', modelId: 'claude-sonnet-4-5' },
    ];
  } else if (enableWebSearch) {
    // Highest quality + fast synthesis models for grounded live web search results
    ranked = [
      { provider: 'gemini', modelId: 'gemini-4-hydrogen' },
      { provider: 'gemini', modelId: 'gemini-3.8-flash' },
      { provider: 'groq', modelId: 'qwen/qwen3.8-27b' },
      { provider: 'nvidia', modelId: 'moonshotai/kimi-k3.1-pro' },
      { provider: 'cohere', modelId: 'command-a-plus-05-2026' },
    ];
  } else if (effort === 'high' || isCodingOrMath || hasFile || text.length > 400) {
    // Strongest frontier reasoning & coding pool
    ranked = [
      { provider: 'gemini', modelId: 'gemini-4-hydrogen' },
      { provider: 'groq', modelId: 'qwen/qwen3.8-27b' },
      { provider: 'nvidia', modelId: 'moonshotai/kimi-k3.1-pro' },
      { provider: 'mistral', modelId: 'mistral-medium-3.5' },
      { provider: 'openrouter', modelId: 'z-ai/glm-5.3:free' },
      { provider: 'groq', modelId: 'openai/gpt-oss-120b' },
      { provider: 'openrouter', modelId: 'nvidia/nemotron-3-ultra-550b-a55b:free' },
      { provider: 'gemini', modelId: 'gemini-3.8-flash' },
    ];
  } else if (isWritingOrTranslate) {
    // Top quality Persian & English writing/translation
    ranked = [
      { provider: 'gemini', modelId: 'gemini-4-hydrogen' },
      { provider: 'gemini', modelId: 'gemini-3.8-flash' },
      { provider: 'groq', modelId: 'qwen/qwen3.8-27b' },
      { provider: 'cohere', modelId: 'command-a-plus-05-2026' },
    ];
  } else if (effort === 'low') {
    // Low effort explicitly asked for instant speed: Groq Qwen 3.8 (~250ms!) -> Gemini 3.8 Flash
    ranked = [
      { provider: 'groq', modelId: 'qwen/qwen3.8-27b' },
      { provider: 'gemini', modelId: 'gemini-3.8-flash' },
      { provider: 'groq', modelId: 'openai/gpt-oss-120b' },
      { provider: 'gemini', modelId: 'gemini-4-hydrogen' },
    ];
  } else {
    // Default / Everyday (medium): ALWAYS prioritize flagship quality first (2x Gemini key pool handles family volume cleanly)
    ranked = [
      { provider: 'gemini', modelId: 'gemini-4-hydrogen' },
      { provider: 'gemini', modelId: 'gemini-3.8-flash' },
      { provider: 'nvidia', modelId: 'moonshotai/kimi-k3.1-pro' },
      { provider: 'groq', modelId: 'qwen/qwen3.8-27b' },
    ];
  }

  const combined = [...ranked, ...FREE_FAILOVER_CHAIN];
  const seen = new Set<string>();
  return combined.filter((c) => {
    const key = `${c.provider}:${c.modelId}`;
    if (seen.has(key) || getSecretKeys(env, c.provider).length === 0) return false;
    seen.add(key);
    return true;
  });
}

const DEPRECATED_MODELS: Record<string, string> = {
  'gemini-2.5-flash': 'gemini-4-hydrogen',
  'gemini-2.0-flash': 'gemini-4-hydrogen',
  'gemini-1.5-flash': 'gemini-3.5-flash-lite',
  'llama-3.3-70b-versatile': 'openai/gpt-oss-20b',
};

// =============================================================================
// CORS Helpers
// =============================================================================

function getCorsHeaders(req: Request, env: Env): Record<string, string> {
  const origin = req.headers.get('Origin') || '';
  const allowed = (env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const allowOrigin = allowed.includes(origin) ? origin : allowed[0] || '';
  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function sanitizeErrorText(raw: string): string {
  return raw
    .replace(/([?&]key=)[^&\s"']+/gi, '$1[REDACTED]')
    .replace(/\b(AIza[0-9A-Za-z_-]{10,}|AQ\.[0-9A-Za-z_-]{10,}|gsk_[0-9A-Za-z_-]{10,}|sk-[0-9A-Za-z_-]{10,}|nvapi-[0-9A-Za-z_-]{10,}|tvly-[0-9A-Za-z_-]{10,}|hf_[0-9A-Za-z_-]{10,}|mstrl_[0-9A-Za-z_-]{10,})\b/g, '[REDACTED]')
    .slice(0, 240);
}

// =============================================================================
// Abuse Guards (defense-in-depth, per Worker isolate)
// =============================================================================

const VALID_PROVIDERS = new Set<string>([
  'auto', 'gemini', 'groq', 'cerebras', 'openrouter', 'mistral',
  'nvidia', 'huggingface', 'cohere', 'openai', 'anthropic',
]);

/** Model IDs are interpolated into upstream URLs/bodies — allow only safe characters. */
function isSafeModelId(id: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9._:\/@+-]{0,119}$/.test(id) && !id.includes('..');
}

/** Per-user burst limiter: max N requests per rolling minute (per isolate). */
const burstWindow = new Map<string, number[]>();
function isBurstLimited(uid: string, maxPerMinute: number): boolean {
  const now = Date.now();
  const recent = (burstWindow.get(uid) || []).filter((t) => now - t < 60_000);
  if (recent.length >= maxPerMinute) {
    burstWindow.set(uid, recent);
    return true;
  }
  recent.push(now);
  burstWindow.set(uid, recent);
  if (burstWindow.size > 500) {
    for (const [k, v] of burstWindow) if (!v.some((t) => now - t < 60_000)) burstWindow.delete(k);
  }
  return false;
}

/** Server-side daily counter (per isolate) so skipping the client-side increment can't bypass quota. */
const serverDailyCount = new Map<string, number>();
function bumpServerDaily(uid: string, today: string): number {
  const k = `${today}|${uid}`;
  const next = (serverDailyCount.get(k) || 0) + 1;
  serverDailyCount.set(k, next);
  if (serverDailyCount.size > 1000) {
    for (const key of serverDailyCount.keys()) if (!key.startsWith(today)) serverDailyCount.delete(key);
  }
  return next;
}

let modelsCache: { data: Record<string, unknown>; expiresAt: number } | null = null;

// =============================================================================
// Live Multi-App Proxy Usage Tracker (Hearth AI + SedaNote + any sibling app)
// =============================================================================

interface UsageBucket {
  requests: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
}

interface RecentProxyCall {
  ts: number;
  app: string;
  provider: string;
  modelId: string;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  estimated: boolean;
}

const proxyUsageState = {
  date: new Date().toISOString().slice(0, 10),
  startedAt: new Date().toISOString(),
  byApp: {} as Record<string, UsageBucket>,
  byProvider: {} as Record<string, UsageBucket>,
  byModel: {} as Record<string, UsageBucket & { app: string; provider: string; modelId: string }>,
  recentCalls: [] as RecentProxyCall[],
};

function resetProxyUsageIfNewDay(): void {
  const today = new Date().toISOString().slice(0, 10);
  if (proxyUsageState.date !== today) {
    proxyUsageState.date = today;
    proxyUsageState.startedAt = new Date().toISOString();
    proxyUsageState.byApp = {};
    proxyUsageState.byProvider = {};
    proxyUsageState.byModel = {};
    proxyUsageState.recentCalls = [];
  }
}

function addToBucket(b: UsageBucket, inp: number, out: number, tot: number): void {
  b.requests += 1;
  b.inputTokens += inp;
  b.outputTokens += out;
  b.totalTokens += tot;
}

function recordProxyUsage(entry: {
  app: string;
  provider: string;
  modelId: string;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  estimated: boolean;
}): void {
  resetProxyUsageIfNewDay();
  const inp = Math.max(0, Math.round(entry.inputTokens));
  const out = Math.max(0, Math.round(entry.outputTokens));
  const tot = Math.max(inp + out, Math.round(entry.totalTokens));

  if (!proxyUsageState.byApp[entry.app]) {
    proxyUsageState.byApp[entry.app] = { requests: 0, inputTokens: 0, outputTokens: 0, totalTokens: 0 };
  }
  addToBucket(proxyUsageState.byApp[entry.app], inp, out, tot);

  if (!proxyUsageState.byProvider[entry.provider]) {
    proxyUsageState.byProvider[entry.provider] = { requests: 0, inputTokens: 0, outputTokens: 0, totalTokens: 0 };
  }
  addToBucket(proxyUsageState.byProvider[entry.provider], inp, out, tot);

  const modelKey = `${entry.app}|${entry.provider}|${entry.modelId}`;
  if (!proxyUsageState.byModel[modelKey]) {
    proxyUsageState.byModel[modelKey] = {
      app: entry.app,
      provider: entry.provider,
      modelId: entry.modelId,
      requests: 0,
      inputTokens: 0,
      outputTokens: 0,
      totalTokens: 0,
    };
  }
  addToBucket(proxyUsageState.byModel[modelKey], inp, out, tot);

  proxyUsageState.recentCalls.unshift({
    ts: Date.now(),
    app: entry.app,
    provider: entry.provider,
    modelId: entry.modelId,
    inputTokens: inp,
    outputTokens: out,
    totalTokens: tot,
    estimated: entry.estimated,
  });
  if (proxyUsageState.recentCalls.length > 30) {
    proxyUsageState.recentCalls.length = 30;
  }
}

function jsonResponse(
  body: Record<string, unknown>,
  status: number,
  cors: Record<string, string>
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Cache-Control': 'no-store',
      ...cors,
    },
  });
}

// =============================================================================
// Firebase Auth RS256 JWT Verification (Web Crypto API — zero dependencies)
// =============================================================================

interface JwkCache {
  keys: JsonWebKey[];
  expiresAt: number;
}
let jwkCache: JwkCache | null = null;

function base64UrlToUint8Array(b64url: string): Uint8Array {
  const padded = b64url.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (b64url.length % 4)) % 4);
  const bin = atob(padded);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return arr;
}

async function getFirebaseJwks(): Promise<JsonWebKey[]> {
  if (jwkCache && Date.now() < jwkCache.expiresAt) {
    return jwkCache.keys;
  }
  const res = await fetch(
    'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'
  );
  if (!res.ok) throw new Error('Failed to fetch Firebase public keys.');
  const data = (await res.json()) as { keys?: JsonWebKey[] };
  const keys = data.keys || [];
  jwkCache = { keys, expiresAt: Date.now() + 60 * 60 * 1000 };
  return keys;
}

async function verifyFirebaseIdToken(
  token: string,
  projectId: string
): Promise<{ uid: string; email: string }> {
  if (!token || token.length > 4096) throw new Error('Malformed token.');
  const parts = token.split('.');
  if (parts.length !== 3) throw new Error('Malformed token.');

  const header = JSON.parse(new TextDecoder().decode(base64UrlToUint8Array(parts[0]))) as {
    alg?: string;
    kid?: string;
  };
  const payload = JSON.parse(new TextDecoder().decode(base64UrlToUint8Array(parts[1]))) as {
    iss?: string;
    aud?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    email?: string;
  };

  if (header.alg !== 'RS256' || !header.kid) throw new Error('Invalid token algorithm.');
  const nowSec = Math.floor(Date.now() / 1000);
  if (!payload.exp || payload.exp < nowSec) throw new Error('Token expired.');
  if (payload.iat && payload.iat > nowSec + 300) throw new Error('Token issued in the future.');
  if (!payload.sub) throw new Error('Missing subject.');
  if (payload.aud !== projectId) throw new Error('Invalid token audience.');
  if (payload.iss !== `https://securetoken.google.com/${projectId}`) {
    throw new Error('Invalid token issuer.');
  }

  const jwks = await getFirebaseJwks();
  const jwk = jwks.find((k) => (k as { kid?: string }).kid === header.kid);
  if (!jwk) throw new Error('Signing key not found.');

  const cryptoKey = await crypto.subtle.importKey(
    'jwk',
    jwk,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['verify']
  );

  const signingInput = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
  const signature = base64UrlToUint8Array(parts[2]);
  const valid = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', cryptoKey, signature, signingInput);
  if (!valid) throw new Error('Invalid token signature.');

  return { uid: payload.sub, email: payload.email || '' };
}

// =============================================================================
// Firestore Approval & Quota Check (via caller's verified Firebase token)
// =============================================================================

interface VerifiedMember {
  uid: string;
  role: 'admin' | 'user';
  status: 'approved' | 'pending' | 'suspended';
  dailyLimit: number;
  dailyUsageDate: string;
  dailyUsageCount: number;
}

const memberCache = new Map<string, { member: VerifiedMember; expiresAt: number }>();

async function fetchApprovedMember(
  projectId: string,
  uid: string,
  idToken: string
): Promise<VerifiedMember | null> {
  const cached = memberCache.get(uid);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.member;
  }
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/(default)/documents/users/${encodeURIComponent(uid)}`;

  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${idToken}` },
  });
  if (!res.ok) return null;

  const doc = (await res.json()) as {
    fields?: {
      role?: { stringValue?: string };
      status?: { stringValue?: string };
      dailyLimit?: { integerValue?: string };
      dailyUsage?: {
        mapValue?: {
          fields?: {
            date?: { stringValue?: string };
            count?: { integerValue?: string };
          };
        };
      };
    };
  };

  const f = doc.fields;
  if (!f) return null;

  const status = (f.status?.stringValue || 'pending') as VerifiedMember['status'];
  const role = f.role?.stringValue === 'admin' ? 'admin' : 'user';
  const dailyLimit = Number(f.dailyLimit?.integerValue ?? 300);
  const dailyUsageDate = f.dailyUsage?.mapValue?.fields?.date?.stringValue || '';
  const dailyUsageCount = Number(f.dailyUsage?.mapValue?.fields?.count?.integerValue ?? 0);

  const result: VerifiedMember = { uid, role, status, dailyLimit, dailyUsageDate, dailyUsageCount };
  if (status === 'approved') {
    memberCache.set(uid, { member: result, expiresAt: Date.now() + 30_000 });
  }
  return result;
}

// =============================================================================
// Secret Lookup & Provider Streaming
// =============================================================================

/**
 * Multi-Account Key Pool with Round-Robin Rotation & Smart 429/402 Cooldown:
 * Supports BOTH:
 *  1) Comma- or newline-separated keys in the primary secret: `GEMINI_API_KEY="key1,key2,key3"`
 *  2) Numbered Cloudflare Worker variables from `_2` to `_15`: `GEMINI_API_KEY_2`, `GEMINI_API_KEY_3`, etc.
 * Automatically cools down rate-limited keys so healthy keys in the pool always answer first!
 */
const keyCooldownUntil = new Map<string, number>();
const providerRoundRobin = new Map<string, number>();

function keyFingerprint(provider: string, key: string): string {
  return `${provider}:${key.slice(0, 6)}:${key.slice(-6)}:${key.length}`;
}

function markKeyCooldown(provider: string, key: string, status: number, errText: string): void {
  const isHardExhausted =
    status === 402 ||
    status === 403 ||
    /quota|billing|credit|exceeded your current quota/i.test(errText);
  const ttlMs = isHardExhausted ? 5 * 60_000 : 65_000;
  keyCooldownUntil.set(keyFingerprint(provider, key), Date.now() + ttlMs);
}

function collectPoolKeysByEnvPrefix(env: Env, envPrefix: string): string[] {
  const rawValues: string[] = [];
  const primary = env[envPrefix];
  if (typeof primary === 'string' && primary.trim()) rawValues.push(primary);

  for (let i = 2; i <= 15; i++) {
    const extra = env[`${envPrefix}_${i}`];
    if (typeof extra === 'string' && extra.trim()) rawValues.push(extra);
  }

  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of rawValues) {
    for (const part of raw.split(/[,\n\r]+/)) {
      const k = part.trim();
      if (!k || k.toLowerCase() === 'none' || k.toLowerCase() === 'disabled') continue;
      if (!seen.has(k)) {
        seen.add(k);
        out.push(k);
      }
    }
  }
  return out;
}

const PROVIDER_ENV_PREFIX: Partial<Record<ProviderId, string>> = {
  gemini: 'GEMINI_API_KEY',
  groq: 'GROQ_API_KEY',
  cerebras: 'CEREBRAS_API_KEY',
  openrouter: 'OPENROUTER_API_KEY',
  mistral: 'MISTRAL_API_KEY',
  nvidia: 'NVIDIA_API_KEY',
  huggingface: 'HUGGINGFACE_API_KEY',
  cohere: 'COHERE_API_KEY',
  openai: 'OPENAI_API_KEY',
  anthropic: 'ANTHROPIC_API_KEY',
};

function getSecretKeys(env: Env, provider: ProviderId): string[] {
  const prefix = PROVIDER_ENV_PREFIX[provider];
  if (!prefix) return [];
  const keys = collectPoolKeysByEnvPrefix(env, prefix);
  if (keys.length <= 1) return keys;

  // Partition into healthy keys vs. keys currently in cooldown
  const now = Date.now();
  const healthy: string[] = [];
  const cooling: string[] = [];
  for (const k of keys) {
    const until = keyCooldownUntil.get(keyFingerprint(provider, k)) || 0;
    if (until > now) cooling.push(k);
    else healthy.push(k);
  }

  // Round-robin rotation across healthy keys so all accounts share load evenly
  const orderedHealthy =
    healthy.length > 1
      ? (() => {
          const next = (providerRoundRobin.get(provider) || 0) % healthy.length;
          providerRoundRobin.set(provider, next + 1);
          return [...healthy.slice(next), ...healthy.slice(0, next)];
        })()
      : healthy;

  // Always try healthy keys first; keep cooling keys at the end as last-resort fallback
  return [...orderedHealthy, ...cooling];
}

function getSecretKey(env: Env, provider: ProviderId): string {
  return getSecretKeys(env, provider)[0] || '';
}

function getConfiguredProviders(env: Env): Partial<Record<ProviderId, boolean>> {
  const providers = Object.keys(PROVIDER_ENV_PREFIX) as ProviderId[];
  const result: Partial<Record<ProviderId, boolean>> = {};
  for (const p of providers) result[p] = Boolean(getSecretKey(env, p));
  return result;
}

function getProviderPoolCounts(env: Env): Partial<Record<ProviderId, number>> {
  const providers = Object.keys(PROVIDER_ENV_PREFIX) as ProviderId[];
  const counts: Partial<Record<ProviderId, number>> = {};
  for (const p of providers) {
    const prefix = PROVIDER_ENV_PREFIX[p]!;
    counts[p] = collectPoolKeysByEnvPrefix(env, prefix).length;
  }
  return counts;
}

const MODELS_ENDPOINTS: Partial<Record<ProviderId, string>> = {
  groq: 'https://api.groq.com/openai/v1/models',
  cerebras: 'https://api.cerebras.ai/v1/models',
  openrouter: 'https://openrouter.ai/api/v1/models',
  mistral: 'https://api.mistral.ai/v1/models',
  nvidia: 'https://integrate.api.nvidia.com/v1/models',
  huggingface: 'https://router.huggingface.co/v1/models',
  cohere: 'https://api.cohere.ai/compatibility/v1/models',
  openai: 'https://api.openai.com/v1/models',
};

async function fetchLiveModelsForProvider(
  env: Env,
  provider: ProviderId
): Promise<string[]> {
  const apiKey = getSecretKey(env, provider);
  if (!apiKey) return [];

  try {
    if (provider === 'gemini') {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}&pageSize=100`
      );
      if (!res.ok) return [];
      const data = (await res.json()) as {
        models?: Array<{ name?: string; supportedGenerationMethods?: string[] }>;
      };
      const blocked = ['embedding', 'imagen', 'veo', 'tts', 'audio', 'image', 'aqa', 'robotics'];
      return (data.models || [])
        .filter(
          (m) =>
            m.name &&
            m.supportedGenerationMethods?.includes('generateContent') &&
            !blocked.some((b) => m.name!.toLowerCase().includes(b))
        )
        .map((m) => m.name!.replace(/^models\//, ''))
        .sort()
        .reverse();
    }

    const endpoint = MODELS_ENDPOINTS[provider];
    if (!endpoint) return [];

    const res = await fetch(endpoint, {
      headers: { Authorization: `Bearer ${apiKey}` },
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { data?: Array<{ id?: string }> };
    let ids = (data.data || []).map((m) => m.id || '').filter(Boolean);

    if (provider === 'openrouter') {
      ids = ids.filter((id) => id.endsWith(':free'));
    } else if (provider === 'groq') {
      ids = ids.filter((id) => !/(whisper|tts|guard|playai)/i.test(id));
    } else if (provider === 'mistral') {
      ids = ids.filter((id) => !/(embed|ocr|moderation|voxtral)/i.test(id));
    } else if (provider === 'openai') {
      ids = ids.filter((id) => /^(gpt-|o1|o3|o4)/i.test(id));
    }

    return Array.from(new Set(ids)).sort();
  } catch {
    return [];
  }
}

async function openUpstreamStream(opts: {
  provider: ProviderId;
  modelId: string;
  apiKey: string;
  systemPrompt: string;
  messages: ChatTurn[];
  thinkingEffort: ThinkingEffort;
  maxTokens?: number;
  enableWebSearch?: boolean;
  origin: string;
}): Promise<Response> {
  const effortDirective =
    opts.thinkingEffort === 'low'
      ? '\n\n[Response style: Be concise, fast, and direct.]'
      : opts.thinkingEffort === 'high'
        ? '\n\n[Response style: Think deeply, reason step-by-step, verify edge cases, and give a thorough, well-structured answer.]'
        : '';
  const finalSystemPrompt = `${opts.systemPrompt}${effortDirective}`;

  if (opts.provider === 'gemini') {
    const model = DEPRECATED_MODELS[opts.modelId] || opts.modelId;
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model
    )}:streamGenerateContent?alt=sse&key=${encodeURIComponent(opts.apiKey)}`;
    const isNeon = /neon/i.test(model);
    const thinkingBudget =
      opts.thinkingEffort === 'low'
        ? isNeon
          ? 1024
          : 0
        : opts.thinkingEffort === 'high'
          ? 6144
          : 1024;
    const geminiBaseMax =
      opts.maxTokens ?? (opts.thinkingEffort === 'high' ? 12288 : 8192);
    const geminiMaxOutputTokens = Math.min(16384, Math.max(geminiBaseMax, thinkingBudget + 4096));
    return fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: finalSystemPrompt }] },
        generationConfig: {
          maxOutputTokens: geminiMaxOutputTokens,
          thinkingConfig: { thinkingBudget },
        },
        ...(opts.enableWebSearch ? { tools: [{ google_search: {} }] } : {}),
        contents: opts.messages.slice(-30).map((m) => {
          const parts: Array<Record<string, unknown>> = [];
          for (const att of m.attachments || []) {
            if (att.kind === 'image' && att.dataUrl) {
              const parsed = parseDataUrl(att.dataUrl);
              if (parsed) {
                parts.push({
                  inlineData: { mimeType: parsed.mimeType, data: parsed.base64 },
                });
              }
            }
          }
          const text = buildTextWithFiles(m);
          if (text || parts.length === 0) {
            parts.push({ text: text || 'Please describe this image.' });
          }
          return {
            role: m.role === 'assistant' ? 'model' : 'user',
            parts,
          };
        }),
      }),
    });
  }

  if (opts.provider === 'anthropic') {
    return fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': opts.apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: opts.modelId,
        max_tokens: Math.min(8192, opts.maxTokens ?? (opts.thinkingEffort === 'high' ? 8192 : 4096)),
        stream: true,
        system: finalSystemPrompt,
        messages: opts.messages.slice(-30).map((m) => {
          const images = (m.attachments || []).filter((a) => a.kind === 'image' && a.dataUrl);
          const text = buildTextWithFiles(m);
          if (images.length === 0) {
            return { role: m.role, content: text };
          }
          const blocks: Array<Record<string, unknown>> = [];
          for (const img of images) {
            const parsed = parseDataUrl(img.dataUrl!);
            if (parsed) {
              blocks.push({
                type: 'image',
                source: { type: 'base64', media_type: parsed.mimeType, data: parsed.base64 },
              });
            }
          }
          blocks.push({ type: 'text', text: text || 'Please analyze this image.' });
          return { role: m.role, content: blocks };
        }),
      }),
    });
  }

  const endpoint = OPENAI_ENDPOINTS[opts.provider];
  if (!endpoint) throw new Error(`Unsupported provider: ${opts.provider}`);

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${opts.apiKey}`,
  };
  if (opts.provider === 'openrouter') {
    headers['HTTP-Referer'] = opts.origin || 'https://aminmoeinian.github.io';
    headers['X-Title'] = 'Hearth AI Family Assistant';
  }

  const effectiveModelId = DEPRECATED_MODELS[opts.modelId] || opts.modelId;
  // NVIDIA NIM / Cohere / Mistral strictly reject `stream_options` with 400/422!
  const supportsStreamOptions =
    opts.provider === 'openai' || opts.provider === 'groq' || opts.provider === 'openrouter';
  const groqReasoningHidden =
    opts.provider === 'groq' && /(qwen|gpt-oss|deepseek)/i.test(effectiveModelId);
  return fetch(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model: effectiveModelId,
      stream: true,
      max_tokens: Math.min(8192, opts.maxTokens ?? (opts.thinkingEffort === 'high' ? 8192 : 4096)),
      ...(supportsStreamOptions ? { stream_options: { include_usage: true } } : {}),
      ...(groqReasoningHidden ? { reasoning_format: 'hidden' } : {}),
      messages: [
        { role: 'system', content: finalSystemPrompt },
        ...opts.messages.slice(-30).map((m) => {
          const images = (m.attachments || []).filter((a) => a.kind === 'image' && a.dataUrl);
          const text = buildTextWithFiles(m);
          if (images.length === 0) {
            return { role: m.role, content: text };
          }
          const parts: Array<Record<string, unknown>> = [
            { type: 'text', text: text || 'Please analyze this image.' },
            ...images.map((img) => ({
              type: 'image_url',
              image_url: { url: img.dataUrl },
            })),
          ];
          return { role: m.role, content: parts };
        }),
      ],
    }),
  });
}

function normalizeSseStream(
  upstream: Response,
  provider: ProviderId,
  routedMeta?: { provider: ProviderId; modelId: string; webSearched?: boolean },
  usageTrack?: { app: string; estimatedInputTokens: number }
): ReadableStream {
  const reader = upstream.body!.getReader();
  const decoder = new TextDecoder('utf-8');
  const encoder = new TextEncoder();
  let buffer = '';
  let inputTokens = 0;
  let outputTokens = 0;
  let totalTokens = 0;
  let outputChars = 0;
  let sentRouted = false;
  let inThinkBlock = false;
  let thinkCarry = '';
  const groundingLinks = new Map<string, string>(); // uri -> title

  // Strips <think>...</think> internal monologue chunks from OpenAI-compat reasoning models
  const stripThinkChunk = (chunk: string): string => {
    let text = thinkCarry + chunk;
    thinkCarry = '';
    let out = '';
    while (text.length > 0) {
      if (inThinkBlock) {
        const endIdx = text.indexOf('</think>');
        if (endIdx !== -1) {
          inThinkBlock = false;
          text = text.slice(endIdx + 8).replace(/^\s+/, '');
        } else {
          // Keep last 8 chars in case </think> is split across SSE chunks
          thinkCarry = text.slice(-8);
          break;
        }
      } else {
        const startIdx = text.indexOf('<think>');
        if (startIdx !== -1) {
          out += text.slice(0, startIdx);
          inThinkBlock = true;
          text = text.slice(startIdx + 7);
        } else {
          // Hold trailing partial '<think' prefix if present
          const ltIdx = text.lastIndexOf('<');
          if (ltIdx !== -1 && '<think>'.startsWith(text.slice(ltIdx))) {
            out += text.slice(0, ltIdx);
            thinkCarry = text.slice(ltIdx);
          } else {
            out += text;
          }
          break;
        }
      }
    }
    return out;
  };

  return new ReadableStream({
    async pull(controller) {
      if (routedMeta && !sentRouted) {
        sentRouted = true;
        controller.enqueue(
          encoder.encode(`data: ${JSON.stringify({ routed: routedMeta })}\n\n`)
        );
      }
      while (true) {
        const { value, done } = await reader.read();
        if (done) {
          if (!inThinkBlock && thinkCarry) {
            controller.enqueue(encoder.encode(`data: ${JSON.stringify({ token: thinkCarry })}\n\n`));
            thinkCarry = '';
          }
          if (groundingLinks.size > 0) {
            const sourcesMd =
              '\n\n---\n**Sources:**\n' +
              Array.from(groundingLinks.entries())
                .slice(0, 6)
                .map(([uri, title]) => `- [${title}](${uri})`)
                .join('\n');
            controller.enqueue(
              encoder.encode(`data: ${JSON.stringify({ token: sourcesMd })}\n\n`)
            );
          }
          const hasRealUsage = totalTokens > 0 || inputTokens > 0 || outputTokens > 0;
          const usagePayload = hasRealUsage
            ? {
                inputTokens,
                outputTokens,
                totalTokens: totalTokens || inputTokens + outputTokens,
              }
            : undefined;
          if (usageTrack && routedMeta) {
            const estOut = Math.max(1, Math.ceil(outputChars / 3.5));
            const finalIn = hasRealUsage && inputTokens > 0 ? inputTokens : usageTrack.estimatedInputTokens;
            const finalOut = hasRealUsage && outputTokens > 0 ? outputTokens : estOut;
            recordProxyUsage({
              app: usageTrack.app,
              provider: routedMeta.provider,
              modelId: routedMeta.modelId,
              inputTokens: finalIn,
              outputTokens: finalOut,
              totalTokens: hasRealUsage && totalTokens > 0 ? totalTokens : finalIn + finalOut,
              estimated: !hasRealUsage,
            });
          }
          controller.enqueue(
            encoder.encode(
              `data: ${JSON.stringify({ done: true, ...(usagePayload ? { usage: usagePayload } : {}) })}\n\n`
            )
          );
          controller.close();
          return;
        }
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() ?? '';

        for (const raw of lines) {
          const line = raw.trim();
          if (!line.startsWith('data:')) continue;
          const jsonStr = line.slice(5).trim();
          if (!jsonStr || jsonStr === '[DONE]') continue;

          try {
            const parsed = JSON.parse(jsonStr);
            let token = '';
            if (provider === 'gemini') {
              const parts = parsed?.candidates?.[0]?.content?.parts;
              if (Array.isArray(parts)) {
                token = parts
                  .filter((p: { thought?: boolean; text?: string }) => !p?.thought)
                  .map((p: { text?: string }) => p?.text || '')
                  .join('');
              }
              if (parsed?.usageMetadata) {
                inputTokens = Number(parsed.usageMetadata.promptTokenCount || inputTokens);
                outputTokens = Number(parsed.usageMetadata.candidatesTokenCount || outputTokens);
                totalTokens = Number(
                  parsed.usageMetadata.totalTokenCount || inputTokens + outputTokens
                );
              }
              const chunks = parsed?.candidates?.[0]?.groundingMetadata?.groundingChunks;
              if (Array.isArray(chunks)) {
                for (const ch of chunks) {
                  const uri = ch?.web?.uri;
                  const title = ch?.web?.title || uri;
                  if (typeof uri === 'string' && uri.startsWith('http') && !groundingLinks.has(uri)) {
                    groundingLinks.set(uri, String(title).slice(0, 120));
                  }
                }
              }
            } else if (provider === 'anthropic') {
              if (parsed?.type === 'content_block_delta' && typeof parsed?.delta?.text === 'string') {
                token = parsed.delta.text;
              }
              if (parsed?.type === 'message_start' && parsed?.message?.usage) {
                inputTokens = Number(parsed.message.usage.input_tokens || inputTokens);
              }
              if (parsed?.type === 'message_delta' && parsed?.usage) {
                outputTokens = Number(parsed.usage.output_tokens || outputTokens);
                totalTokens = inputTokens + outputTokens;
              }
            } else {
              token = parsed?.choices?.[0]?.delta?.content || '';
              if (parsed?.usage) {
                inputTokens = Number(parsed.usage.prompt_tokens || inputTokens);
                outputTokens = Number(parsed.usage.completion_tokens || outputTokens);
                totalTokens = Number(parsed.usage.total_tokens || inputTokens + outputTokens);
              }
            }
            if (token) {
              const visibleToken = provider === 'gemini' || provider === 'anthropic' ? token : stripThinkChunk(token);
              if (visibleToken) {
                outputChars += visibleToken.length;
                controller.enqueue(encoder.encode(`data: ${JSON.stringify({ token: visibleToken })}\n\n`));
              }
            }
          } catch {
            // ignore partial JSON
          }
        }
      }
    },
    cancel() {
      reader.cancel();
    },
  });
}

// =============================================================================
// Main Worker Entrypoint
// =============================================================================

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const cors = getCorsHeaders(req, env);
    if (req.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: cors });
    }

    const url = new URL(req.url);

    // 1. Public-safe status endpoint (returns ONLY booleans, NEVER key values!)
    if (url.pathname === '/status' && req.method === 'GET') {
      const webSearchProvider = env.SERPER_API_KEY?.trim()
        ? 'serper'
        : env.TAVILY_API_KEY?.trim()
          ? 'tavily'
          : env.BRAVE_SEARCH_API_KEY?.trim()
            ? 'brave-api'
            : 'built-in-free';
      return jsonResponse(
        {
          ok: true,
          providers: getConfiguredProviders(env),
          poolCounts: getProviderPoolCounts(env),
          webSearchProvider,
        },
        200,
        cors
      );
    }

    // 2. Live model discovery across all configured providers (returns ONLY model IDs, NEVER keys!)
    if (url.pathname === '/models' && req.method === 'GET') {
      // Cache for 10 minutes so this public endpoint can't be used to burn upstream quota
      if (modelsCache && modelsCache.expiresAt > Date.now()) {
        return jsonResponse(modelsCache.data, 200, cors);
      }
      const targetProviders: ProviderId[] = [
        'gemini',
        'groq',
        'openrouter',
        'mistral',
        'huggingface',
        'nvidia',
        'cohere',
        'cerebras',
        'openai',
      ];
      const entries = await Promise.all(
        targetProviders.map(async (p) => [p, await fetchLiveModelsForProvider(env, p)] as const)
      );
      const modelsByProvider: Partial<Record<ProviderId, string[]>> = {};
      for (const [p, list] of entries) {
        if (list.length > 0) modelsByProvider[p] = list;
      }
      const modelsPayload = { ok: true, models: modelsByProvider };
      modelsCache = { data: modelsPayload, expiresAt: Date.now() + 10 * 60 * 1000 };
      return jsonResponse(modelsPayload, 200, cors);
    }

    // 2.5 Admin-only live proxy usage breakdown across Hearth AI + sibling apps (e.g. SedaNote)
    if (url.pathname === '/usage' && req.method === 'GET') {
      const authHeader = req.headers.get('Authorization') || '';
      if (!authHeader.startsWith('Bearer ')) {
        return jsonResponse({ error: 'Missing Authorization Bearer token.' }, 401, cors);
      }
      const idToken = authHeader.slice(7).trim();
      let verified: { uid: string; email: string };
      try {
        verified = await verifyFirebaseIdToken(idToken, env.FIREBASE_PROJECT_ID);
      } catch {
        return jsonResponse({ error: 'Invalid or expired sign-in token.' }, 401, cors);
      }
      const adminMember = await fetchApprovedMember(env.FIREBASE_PROJECT_ID, verified.uid, idToken);
      if (!adminMember || adminMember.status !== 'approved' || adminMember.role !== 'admin') {
        return jsonResponse({ error: 'Admin access required.' }, 403, cors);
      }
      resetProxyUsageIfNewDay();
      return jsonResponse(
        {
          ok: true,
          date: proxyUsageState.date,
          startedAt: proxyUsageState.startedAt,
          byApp: proxyUsageState.byApp,
          byProvider: proxyUsageState.byProvider,
          byModel: Object.values(proxyUsageState.byModel).sort((a, b) => b.totalTokens - a.totalTokens),
          recentCalls: proxyUsageState.recentCalls,
        },
        200,
        cors
      );
    }

    // 3. Authenticated chat proxy (`POST /chat`)
    if (url.pathname !== '/chat' || req.method !== 'POST') {
      return jsonResponse({ error: 'Not found.' }, 404, cors);
    }

    const contentLength = Number(req.headers.get('Content-Length') || 0);
    if (contentLength > 6 * 1024 * 1024) {
      return jsonResponse({ error: 'Request payload too large (max 6 MB).' }, 413, cors);
    }

    const internalHeader = (req.headers.get('X-Internal-App-Secret') || '').trim();
    const configuredInternalSecret = (env.INTERNAL_APP_SECRET || '').trim();

    let member: {
      uid: string;
      role: string;
      status: string;
      dailyLimit: number;
      dailyUsageCount: number;
      dailyUsageDate: string;
    } | null = null;

    if (internalHeader) {
      if (configuredInternalSecret.length < 32 || internalHeader.length !== configuredInternalSecret.length) {
        return jsonResponse({ error: 'Unauthorized internal app credential.' }, 401, cors);
      }
      let diff = 0;
      for (let i = 0; i < internalHeader.length; i += 1) {
        diff |= internalHeader.charCodeAt(i) ^ configuredInternalSecret.charCodeAt(i);
      }
      if (diff !== 0) {
        return jsonResponse({ error: 'Unauthorized internal app credential.' }, 401, cors);
      }
      member = {
        uid: 'internal-sibling-app',
        role: 'admin',
        status: 'approved',
        dailyLimit: 999999,
        dailyUsageCount: 0,
        dailyUsageDate: '',
      };
    } else {
      const authHeader = req.headers.get('Authorization') || '';
      if (!authHeader.startsWith('Bearer ')) {
        return jsonResponse({ error: 'Missing Authorization Bearer token.' }, 401, cors);
      }
      const idToken = authHeader.slice(7).trim();

      let verified: { uid: string; email: string };
      try {
        verified = await verifyFirebaseIdToken(idToken, env.FIREBASE_PROJECT_ID);
      } catch (err) {
        const msg = err instanceof Error && err.message === 'Token expired.' ? 'Token expired.' : 'Invalid or expired sign-in token. Please sign in again.';
        return jsonResponse({ error: msg }, 401, cors);
      }

      member = await fetchApprovedMember(env.FIREBASE_PROJECT_ID, verified.uid, idToken);
      if (!member || member.status !== 'approved') {
        return jsonResponse(
          { error: 'Your account is not approved by the family administrator.' },
          403,
          cors
        );
      }
    }

    if (member.role !== 'admin' && isBurstLimited(member.uid, 20)) {
      return jsonResponse(
        { error: 'Too many requests in a short time. Please wait a minute and try again.' },
        429,
        cors
      );
    }

    const today = new Date().toISOString().slice(0, 10);
    // A future-dated usage record (tampered) must never reset the quota to zero.
    const tamperedDate = member.dailyUsageDate > today;
    const firestoreUsed = member.dailyUsageDate === today ? member.dailyUsageCount : 0;
    const serverUsed = member.role === 'admin' ? 0 : bumpServerDaily(member.uid, today) - 1;
    const usedToday = tamperedDate ? Number.MAX_SAFE_INTEGER : Math.max(firestoreUsed, Math.floor(serverUsed / 3)); // server counter also sees background calls (memory/title), so allow 3x headroom
    if (member.role !== 'admin' && usedToday >= member.dailyLimit) {
      return jsonResponse(
        {
          error: `You have reached your daily limit of ${member.dailyLimit} shared family messages. Add your own free key in Settings → My Models & Keys to continue unlimited.`,
        },
        429,
        cors
      );
    }

    // Enforce size on the actual body too (chunked uploads have no Content-Length)
    const rawBody = await req.text().catch(() => '');
    if (rawBody.length > 6 * 1024 * 1024) {
      return jsonResponse({ error: 'Request payload too large (max 6 MB).' }, 413, cors);
    }
    const body = ((): unknown => {
      try {
        return JSON.parse(rawBody);
      } catch {
        return null;
      }
    })() as {
      provider?: ProviderId;
      modelId?: string;
      systemPrompt?: string;
      messages?: ChatTurn[];
      thinkingEffort?: ThinkingEffort;
      maxTokens?: number;
      enableWebSearch?: boolean;
      webSearchMode?: 'off' | 'auto' | 'on';
      supportsFailover?: boolean;
    } | null;

    if (!body || !body.provider || !body.modelId || !Array.isArray(body.messages)) {
      return jsonResponse({ error: 'Invalid chat request payload.' }, 400, cors);
    }
    if (
      typeof body.provider !== 'string' ||
      typeof body.modelId !== 'string' ||
      !VALID_PROVIDERS.has(body.provider) ||
      !isSafeModelId(body.modelId)
    ) {
      return jsonResponse({ error: 'Invalid provider or model.' }, 400, cors);
    }
    // Non-admins may only use free OpenRouter models (prevents draining any OpenRouter credit)
    if (member.role !== 'admin' && body.provider === 'openrouter' && !body.modelId.endsWith(':free')) {
      return jsonResponse({ error: 'This model is not available on the shared family plan.' }, 403, cors);
    }
    // Keep only well-formed turns, cap history length
    body.messages = body.messages
      .filter(
        (m) =>
          m &&
          (m.role === 'user' || m.role === 'assistant') &&
          typeof m.content === 'string'
      )
      .slice(-80);
    if (body.messages.length === 0) {
      return jsonResponse({ error: 'Invalid chat request payload.' }, 400, cors);
    }

    const effort: ThinkingEffort =
      body.thinkingEffort === 'low' || body.thinkingEffort === 'high'
        ? body.thinkingEffort
        : 'medium';
    const requestedMaxTokens =
      typeof body.maxTokens === 'number' && Number.isFinite(body.maxTokens)
        ? Math.max(512, Math.min(16384, Math.round(body.maxTokens)))
        : undefined;

    // Smart Auto Web Search: runs automatically when needed in 'auto' mode, or always in 'on' mode!
    const effectiveSearchMode: 'off' | 'auto' | 'on' =
      body.webSearchMode === 'off' || body.webSearchMode === 'auto' || body.webSearchMode === 'on'
        ? body.webSearchMode
        : body.enableWebSearch
          ? 'on'
          : 'auto';

    const shouldRunWebSearch =
      effectiveSearchMode === 'on' ||
      (effectiveSearchMode === 'auto' && shouldAutoWebSearch(body.messages, env));

    // Real Live Web Search Grounding + Direct URL Page Reader (works 100% free across ALL models!)
    let effectiveSystemPrompt = (body.systemPrompt || '').slice(0, 40000);
    let useNativeGeminiGoogleSearch = false;
    let didWebSearch = false;

    const lastUserMsg = [...body.messages].reverse().find((m) => m.role === 'user');
    const lastUserText = (lastUserMsg?.content || '').trim();
    const detectedUrls = effectiveSearchMode !== 'off' ? extractPublicUrls(lastUserText) : [];
    if (detectedUrls.length > 0) {
      const fetchedPages = (await Promise.all(detectedUrls.map((u) => fetchReadablePage(u)))).filter(
        (p): p is { url: string; title: string; text: string } => Boolean(p)
      );
      if (fetchedPages.length > 0) {
        didWebSearch = true;
        const pagesBlock = fetchedPages
          .map(
            (p, idx) =>
              `[Page ${idx + 1}] ${p.title}\nURL: ${p.url}\nExtracted Content:\n${p.text}`
          )
          .join('\n\n---\n\n');
        effectiveSystemPrompt += `\n\n### Live Fetched Web Page Content (Read Directly From User's Link)\n${pagesBlock}\n\n### Page Reading Rules\n- Use the extracted page content above directly to answer, summarize, translate, or analyze the user's link accurately.\n- Cite the page with a clickable Markdown link [Title](URL).`;
      }
    }

    if (shouldRunWebSearch && !didWebSearch) {
      const lastUser = [...body.messages].reverse().find((m) => m.role === 'user');
      const rawQuery = (lastUser?.content || '').trim();
      const searchOut = rawQuery
        ? await performLiveWebSearch(rawQuery, env, body.messages)
        : { query: '', results: [], engine: 'none' };

      const todayIso = new Date().toISOString().slice(0, 10);
      if (searchOut.results.length > 0) {
        didWebSearch = true;
        const formattedResults = searchOut.results
          .map(
            (r, i) =>
              `[${i + 1}] ${r.title}\nURL: ${r.url}\nSnippet: ${r.snippet || '(no snippet)'}`
          )
          .join('\n\n');
        effectiveSystemPrompt += `\n\n### Live Web Search Results (Query: "${searchOut.query}", Retrieved: ${todayIso})\n${formattedResults}\n\n### Web Grounding Rules (STRICT)\n- Answer the user's question directly, accurately, and thoroughly using the live web search results above.\n- If the user asked in Persian and the search results are in English (e.g. LinkedIn, GitHub, Google Scholar, news for a transliterated Persian name or topic), they ARE valid matching results — synthesize and translate the relevant facts clearly into fluent, natural Persian!\n- Cite relevant sources inline with clickable Markdown links like [Title](URL), and include a short "Sources" (or "منابع" in Persian) list at the bottom.\n- NEVER invent, guess, or fabricate unrelated people, biographies, or facts that are NOT supported by the search results.\n- If multiple people share the name or info is partial, clearly present what the search results actually show.`;
        // If only wiki-news returned (DDG blocked on edge IP), also allow Gemini native Google Search to enrich!
        if (searchOut.engine === 'wiki-news') {
          useNativeGeminiGoogleSearch = true;
        }
      } else {
        // Only try Gemini native google_search tool if a paid Gemini key is configured (free tier always returns 429)
        if (env.GEMINI_PAID_API_KEY?.trim()) {
          useNativeGeminiGoogleSearch = true;
        }
        effectiveSystemPrompt += `\n\n### Live Web Search Status (${todayIso})\nLive web search ran for "${searchOut.query}" and returned no verified matching public web results. Be completely honest and say you could not find verified live web results for "${searchOut.query}" (and mention that adding a free Tavily or Serper search key on the server unlocks full Google-grade web search). NEVER invent fake people, fake biographies, or unrelated guesses!`;
      }
    }

    // Gracefully redirect removed NVIDIA Mistral Large 4 ID to live Mistral Medium 3.5
    if (body.provider === 'nvidia' && body.modelId === 'mistralai/mistral-large-4-1t-a52b') {
      body.provider = 'mistral';
      body.modelId = 'mistral-medium-3.5';
    }

    const isAuto = body.provider === 'auto' || body.modelId === 'auto';
    const requestHasImages = body.messages.some((m) =>
      (m.attachments || []).some((a) => a.kind === 'image' && a.dataUrl)
    );
    const isVisionCapable = (p: ProviderId, m: string) =>
      p === 'gemini' || p === 'openai' || p === 'anthropic' || /(vision|vl|pixtral|llava)/i.test(m);

    const candidates: Array<{ provider: ProviderId; modelId: string }> = isAuto
      ? pickAutoCandidates(body.messages, effort, didWebSearch, env)
      : requestHasImages && !isVisionCapable(body.provider, body.modelId)
        ? [
            { provider: 'gemini', modelId: 'gemini-4-hydrogen' },
            { provider: 'gemini', modelId: 'gemini-3.8-flash' },
            { provider: 'nvidia', modelId: 'nvidia/nemotron-3.5-super-vl-120b-a12b' },
          ]
        : [{ provider: body.provider, modelId: body.modelId }];

    // If requesting Gemini 4 Neon via proxy, also allow automatic OpenRouter google/gemini-4-neon fallback if funded
    if (
      !isAuto &&
      body.provider === 'gemini' &&
      /neon/i.test(body.modelId) &&
      getSecretKeys(env, 'openrouter').length > 0
    ) {
      candidates.push({ provider: 'openrouter', modelId: 'google/gemini-4-neon' });
    }

    if (!isAuto && body.supportsFailover !== false) {
      for (const fb of FREE_FAILOVER_CHAIN) {
        if (
          (fb.provider !== body.provider || fb.modelId !== body.modelId) &&
          getSecretKeys(env, fb.provider).length > 0
        ) {
          candidates.push(fb);
        }
      }
    }

    let lastError = 'No API key is configured on the secure proxy for this provider yet.';
    for (const c of candidates) {
      const baseKeys = getSecretKeys(env, c.provider);
      const paidGeminiKeys =
        c.provider === 'gemini' && /neon/i.test(c.modelId) && env.GEMINI_PAID_API_KEY
          ? env.GEMINI_PAID_API_KEY.split(',').map((k) => k.trim()).filter(Boolean)
          : [];
      const apiKeys = Array.from(new Set([...paidGeminiKeys, ...baseKeys]));
      if (apiKeys.length === 0) continue;

      for (const apiKey of apiKeys) {
        const wantGeminiTool = useNativeGeminiGoogleSearch && c.provider === 'gemini';
        // Strict TTFB timeout: give explicitly chosen NVIDIA/OpenRouter models 22s, keep Auto snappy at 11s
        const ttfbMs =
          c.provider === 'nvidia' || c.provider === 'openrouter'
            ? isAuto
              ? 11_000
              : 22_000
            : 15_000;
        let upstream: Response;
        try {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), ttfbMs);
          try {
            upstream = await Promise.race([
              openUpstreamStream({
                provider: c.provider,
                modelId: c.modelId,
                apiKey,
                systemPrompt: effectiveSystemPrompt,
                messages: body.messages,
                thinkingEffort: effort,
                maxTokens: requestedMaxTokens,
                enableWebSearch: wantGeminiTool,
                origin: req.headers.get('Origin') || '',
              }),
              new Promise<never>((_, reject) => {
                controller.signal.addEventListener('abort', () =>
                  reject(new Error(`Upstream TTFB timeout (${ttfbMs}ms)`))
                );
              }),
            ]);
          } finally {
            clearTimeout(timer);
          }
        } catch (err) {
          lastError = err instanceof Error ? err.message : 'Upstream timeout';
          markKeyCooldown(c.provider, apiKey, 429, lastError);
          continue;
        }

        // If Gemini native google_search tool failed (e.g. free-tier 429/400), retry the SAME Gemini model without tools instead of dumping onto Groq!
        if (!upstream.ok && wantGeminiTool && (upstream.status === 400 || upstream.status === 403 || upstream.status === 429)) {
          await upstream.text().catch(() => '');
          upstream = await openUpstreamStream({
            provider: c.provider,
            modelId: c.modelId,
            apiKey,
            systemPrompt: effectiveSystemPrompt,
            messages: body.messages,
            thinkingEffort: effort,
            maxTokens: requestedMaxTokens,
            enableWebSearch: false,
            origin: req.headers.get('Origin') || '',
          });
        }

        if (upstream.ok && upstream.body) {
          const rawAppHeader = (req.headers.get('X-App-Source') || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 32);
          const appSource = rawAppHeader || (internalHeader ? 'sedanote' : 'hearth-ai');
          const estInChars =
            effectiveSystemPrompt.length +
            body.messages.reduce((sum, m) => sum + (m.content?.length || 0), 0);
          return new Response(
            normalizeSseStream(
              upstream,
              c.provider,
              {
                provider: c.provider,
                modelId: c.modelId,
                webSearched: didWebSearch,
              },
              {
                app: appSource,
                estimatedInputTokens: Math.max(1, Math.ceil(estInChars / 3.5)),
              }
            ),
            {
              status: 200,
              headers: {
                'Content-Type': 'text/event-stream; charset=utf-8',
                'Cache-Control': 'no-cache, no-transform',
                'X-Content-Type-Options': 'nosniff',
                'Referrer-Policy': 'no-referrer',
                ...cors,
              },
            }
          );
        }

        const errText = await upstream.text().catch(() => '');
        lastError =
          sanitizeErrorText(errText) || `Provider ${c.provider} returned HTTP ${upstream.status}`;
        if (upstream.status === 429 || upstream.status === 402 || upstream.status === 403) {
          markKeyCooldown(c.provider, apiKey, upstream.status, errText);
        }
        const retryable =
          upstream.status === 402 ||
          upstream.status === 403 ||
          upstream.status === 404 ||
          upstream.status === 429 ||
          upstream.status >= 500 ||
          errText.includes('model_not_found');
        if (!retryable) {
          return jsonResponse({ error: lastError }, upstream.status, cors);
        }
      }
    }

    return jsonResponse({ error: lastError }, 502, cors);
  },
};
