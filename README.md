# Hearth AI — Private Family Multi-Model AI Assistant

A warm, private, mobile-installable (**PWA**) multi-model AI chat web application built with **React + TypeScript + Tailwind CSS**, hosted on **GitHub Pages**, powered by **Firebase Spark (Auth + Firestore)** and a **100% free Cloudflare Worker AI Proxy**.

**Live App:** [https://aminmoeinian.github.io/family-ai-assistant/](https://aminmoeinian.github.io/family-ai-assistant/)

---

## Highlights

- **Smart Auto-Router (`Auto`)**: Automatically selects the best configured model for each prompt (vision for images, deep reasoning for code/math, multilingual for Persian/writing, or ultra-fast models for quick Q&A) with automatic failover on `429`/`5xx`.
- **Multi-Provider Free & Paid Support**:
  - **Free-tier providers:** Google AI Studio (`Gemini 4 Hydrogen`, `Gemini 3.8 Flash`, `Gemini 3.5 Flash-Lite`), Groq (`Llama 3.3 70B`), OpenRouter (`DeepSeek R1 :free`, `Llama 3.3 :free`), Mistral (`Mistral Small`), HuggingFace Router (`Qwen 2.5 72B`), NVIDIA NIM, Cohere.
  - **Optional Paid providers:** Gemini 4 Neon, OpenAI (`GPT-4o`), Anthropic (`Claude Sonnet`), Cerebras.
- **Thinking Effort Control**: Adjust reasoning depth (`Low` / `Medium` / `High`) directly from the chat composer.
- **Multimodal Uploads & Drag-and-Drop**: Attach, drag-and-drop, or clipboard-paste (`Cmd+V` / `Ctrl+V`) images (client-side compressed for vision models) and documents (`PDF`, `TXT`, `MD`, `CSV`, `JSON`, code files).
- **BYOK (Bring Your Own Key)**: Every approved family member can optionally add their own private API keys and custom OpenAI-compatible models in **Settings → My Models & Keys** (stored strictly owner-only in Firestore — even admins cannot read them) to save shared family quota.
- **Token Usage Analytics**: Real-time token pill under every reply, sidebar token meter, and a full **Usage Report** (`#/usage`) with 14-day charts, per-model breakdown, family-wide admin overview, and CSV export.
- **Projects & Persistent Personal Memory**: Create project folders with custom instructions and PDF/document context, plus automatic personal memory that remembers preferences across chats.
- **Bilingual (English & Persian) + Mobile PWA**: English default with one-click switch to Persian (`فا`) using **Vazirmatn** font, full RTL layout + `dir="auto"` messages, installable on iOS & Android home screens, and hash routing (`#/chat/:id`, `#/usage`, `#/admin`) for native Back/Forward navigation.

---

## Security Architecture ($0 Free Tier)

```text
Browser (GitHub Pages PWA)
  ├── Firebase Auth + Firestore (Spark Free Plan)
  │     ├── Pending Approval Gate (`status == "approved"` required for all access)
  │     ├── Strict Ownership Isolation (`users/{uid}/chats`, `projects`, `memories`)
  │     ├── Owner-Only BYOK Keys (`users/{uid}/private/ai_settings` — hidden even from admins)
  │     └── Admin Shared Keys DENIED in Firestore (`config/shared_providers`: allow read, write: if false)
  └── Cloudflare Worker Proxy (Free Plan — 100k req/day)
        ├── Verifies Firebase Auth ID Token (RS256 via Google JWKS)
        ├── Enforces Firestore `status == "approved"` & daily shared quota
        ├── Strict CORS allowlist
        └── Holds ALL Admin API keys in encrypted Cloudflare Worker Secrets (never sent to browsers)
```

---

## Quick Start

1. **Install dependencies & run locally:**
   ```bash
   npm install
   cp .env.example .env
   # Fill in your public VITE_FIREBASE_* and VITE_PROXY_BASE_URL values
   npm run dev
   ```
2. **Deploy Firestore Security Rules:**
   ```bash
   npx -y firebase-tools@latest deploy --only firestore:rules,firestore:indexes
   ```
3. **Deploy the Free Cloudflare Worker Proxy & add your API secrets:**
   ```bash
   cd cloudflare-worker
   npx wrangler login
   npx wrangler deploy
   npx wrangler secret put GEMINI_API_KEY
   # Optional additional free keys:
   # npx wrangler secret put GROQ_API_KEY
   # npx wrangler secret put OPENROUTER_API_KEY
   # npx wrangler secret put MISTRAL_API_KEY
   # npx wrangler secret put HUGGINGFACE_API_KEY
   ```

See [SETUP.md](./SETUP.md) for detailed configuration steps.

---

## License

Released under the [MIT License](./LICENSE).
