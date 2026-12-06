# Hearth AI — Family Multi-Model Assistant Setup Guide

This guide walks you step-by-step through configuring Firebase, storing your AI API keys securely in **Firebase Secret Manager**, deploying Cloud Functions v2 and Firestore Security Rules, publishing to **GitHub Pages**, and promoting your own account to **Admin**.

---

## Architecture & Security Recap

- **Frontend (GitHub Pages):** Static React + TypeScript + Tailwind CSS bundle (`vite.config.ts` uses `base: './'`, matching `AminMoeinian/notebooklm-book-splitter`). Contains **zero** AI API keys.
- **Backend (Firebase Cloud Functions v2):** `chatProxy`, `extractMemories`, and `adminManageUser` verify the Firebase Auth ID token, check `users/{uid}.status == "approved"`, enforce daily message quotas, and read AI API keys exclusively from **Firebase Secret Manager**.
- **Supported Free & Paid Providers** (inspired by your starred `tashfeenahmed/freellmapi` repo):
  - **Free-tier providers:** Google AI Studio (Gemini), Groq, OpenRouter (`:free` models), Mistral, Cerebras, NVIDIA NIM, HuggingFace Router, and optional self-hosted **FreeLLMAPI** gateway (`/v1`).
  - **Paid / Flagship providers:** OpenAI and Anthropic (Claude).
  - Automatic free-tier failover retries the next configured free provider if one returns `429` or `5xx` before streaming begins.

---

## Step 1: Create & Prepare Your Firebase Project

1. Go to the [Firebase Console](https://console.firebase.google.com/) and create a new project (or select your existing project).
2. **Upgrade to the Blaze (Pay-as-you-go) plan** — required for Cloud Functions v2 and Firebase Secret Manager. (Firebase's free monthly allowance is generous: 2M function invocations/month + 50k Firestore reads/day, so family usage typically costs \$0/month.)
3. **Enable Authentication:**
   - Go to **Authentication → Sign-in method**.
   - Enable **Google** and **Email/Password**.
   - Under **Authentication → Settings → Authorized domains**, add your GitHub Pages domain:
     `aminmoeinian.github.io`
4. **Enable Cloud Firestore:**
   - Go to **Firestore Database → Create database** (Production mode, choose `us-central1` or your preferred region).
5. **Register a Web App:**
   - Go to **Project Settings → Your apps → Add app (`</>`)**.
   - Copy the 6 public Firebase config values (`apiKey`, `authDomain`, `projectId`, `storageBucket`, `messagingSenderId`, `appId`).

---

## Step 2: Install Firebase CLI & Link Your Project

```bash
npm install -g firebase-tools
firebase login
```

Update `.firebaserc` with your actual Firebase Project ID, or run:

```bash
firebase use --add
```

Install dependencies for both the frontend and Cloud Functions:

```bash
npm install
npm --prefix functions install
```

---

## Step 3: Store AI API Keys in Firebase Secret Manager

Run the commands below for the providers you want to use. **At minimum, set at least one free provider** (such as `GEMINI_API_KEY` or `GROQ_API_KEY`). You can leave unused providers empty by setting them to an empty string or skipping them—note that Firebase Functions v2 requires every secret declared in `secrets: ALL_SECRETS` to exist in Secret Manager before deployment, so set any unused key to `""` (or a space) or remove it from `ALL_SECRETS` in `functions/src/index.ts`.

### Free-Tier Providers (Recommended Starting Set)

```bash
# Google AI Studio (https://aistudio.google.com/apikey)
firebase functions:secrets:set GEMINI_API_KEY

# Groq Cloud (https://console.groq.com/keys)
firebase functions:secrets:set GROQ_API_KEY

# OpenRouter free models (https://openrouter.ai/keys)
firebase functions:secrets:set OPENROUTER_API_KEY

# Mistral AI free tier (https://console.mistral.ai/api-keys)
firebase functions:secrets:set MISTRAL_API_KEY

# Cerebras free tier (https://cloud.cerebras.ai/)
firebase functions:secrets:set CEREBRAS_API_KEY

# NVIDIA NIM free tier (https://build.nvidia.com/)
firebase functions:secrets:set NVIDIA_API_KEY

# HuggingFace Router (https://huggingface.co/settings/tokens)
firebase functions:secrets:set HUGGINGFACE_API_KEY

# Optional: Self-hosted FreeLLMAPI router unified bearer token
firebase functions:secrets:set FREELMAPI_API_KEY
```

### Paid / Flagship Providers (Optional)

```bash
# OpenAI (https://platform.openai.com/api-keys)
firebase functions:secrets:set OPENAI_API_KEY

# Anthropic Claude (https://console.anthropic.com/settings/keys)
firebase functions:secrets:set ANTHROPIC_API_KEY
```

> **Tip for unused secrets:** If you only have Gemini + Groq + OpenRouter right now, you can still satisfy Firebase's secret check by entering `none` (or removing unused secrets from `ALL_SECRETS` in `functions/src/index.ts`) and disabling those providers in `/admin`.

---

## Step 4: Deploy Firestore Rules, Indexes, and Cloud Functions

```bash
# 1. Deploy strict Firestore security rules & composite indexes
firebase deploy --only firestore:rules,firestore:indexes

# 2. Build and deploy Cloud Functions v2 (chatProxy, extractMemories, adminManageUser)
firebase deploy --only functions
```

After deploying functions, Firebase CLI prints the HTTPS URLs for your functions (for example `https://us-central1-<your-project-id>.cloudfunctions.net/chatProxy`).
- If you deployed to `us-central1`, the frontend automatically derives `https://us-central1-<VITE_FIREBASE_PROJECT_ID>.cloudfunctions.net`.
- If you deployed to a different region or want to specify the base URL explicitly, set `VITE_FUNCTIONS_BASE_URL`.

---

## Step 5: Configure GitHub Pages Deployment

The included `.github/workflows/deploy.yml` matches your `AminMoeinian/notebooklm-book-splitter` GitHub Actions Pages workflow.

1. Push this repository to GitHub (on the `main` branch).
2. In your GitHub repository, go to **Settings → Pages**:
   - Set **Source** to **GitHub Actions**.
3. Go to **Settings → Secrets and variables → Actions → Variables** tab (not Secrets, since these are public Firebase client identifiers) and add:
   - `VITE_FIREBASE_API_KEY`
   - `VITE_FIREBASE_AUTH_DOMAIN`
   - `VITE_FIREBASE_PROJECT_ID`
   - `VITE_FIREBASE_STORAGE_BUCKET`
   - `VITE_FIREBASE_MESSAGING_SENDER_ID`
   - `VITE_FIREBASE_APP_ID`
   - `VITE_FUNCTIONS_BASE_URL` *(optional if deployed in `us-central1`)*
4. Trigger a deploy by pushing to `main` or clicking **Actions → Deploy to GitHub Pages → Run workflow**.

> **Never** add `GEMINI_API_KEY`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, or any other AI key to GitHub Actions variables or `.env` files!

---

## Step 6: Promote Your Own Account to Admin

Because Firestore security rules strictly block any user from changing their own `role` or `status`, you must promote your own account once from the Firebase Console (or Admin SDK):

1. Open your deployed site (or run `npm run dev` locally with a `.env` file copied from `.env.example`).
2. Sign in with your Google account or Email/Password.
3. You will see the **"Account Pending Admin Approval"** screen — this confirms the approval gate is working!
4. Open **Firebase Console → Firestore Database → `users` collection**.
5. Click your user document (`users/{your-uid}`) and edit two fields:
   - Change `role` from `"user"` → `"admin"`
   - Change `status` from `"pending"` → `"approved"`
6. Return to the browser tab — it will **automatically unlock** in real time!
7. Click **Admin Panel** in the sidebar (or visit `#/admin`) to:
   - Approve, suspend, or delete family members and tune their daily message limits.
   - Toggle which models appear in the family dropdown and customize their friendly names.

---

## Local Development

```bash
cp .env.example .env
# Fill in your 6 public VITE_FIREBASE_* values in .env
npm run dev
```

To test Cloud Functions locally with the Firebase Emulator:

```bash
npm --prefix functions run serve
```
