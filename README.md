# socialpause

> A calm, serverless, end-to-end encrypted messaging and photo-first social web app—built as a quiet, Reels-free alternative.

[![Hosted on GitHub Pages](https://img.shields.io/badge/Hosted%20on-GitHub%20Pages-000000?style=flat-square&logo=github)](https://pages.github.com/) [![Secured by Cloudflare](https://img.shields.io/badge/Secured%20by-Cloudflare-F38020?style=flat-square&logo=cloudflare&logoColor=white)](https://www.cloudflare.com/) [![Powered by Firebase](https://img.shields.io/badge/Powered%20by-Firebase-FFCA28?style=flat-square&logo=firebase&logoColor=black)](https://firebase.google.com/)

---

## Overview

**socialpause** is designed for fast, intentional one-to-one conversations without algorithmic feeds, autoplay video noise, or clout metrics. Built on a zero-cost, static-first architecture, it runs completely in the browser with a responsive monochrome UI, Google Sign-In, a simple friend list (add/remove only—no followers), and a direct line to the site's author.

---

## Key Features

* **End-to-End Encryption (E2EE):** Uses the browser-native **Web Crypto API** (`ECDH` / `AES-GCM`) to encrypt messages client-side before they ever touch Cloud Firestore.
* **24-Hour Ephemeral Storage:** Messages are stored in Firestore with an `expiresAt` timestamp (`now + 24h`) and automatically purged via Firestore's native **TTL policy**.
* **Local Caching:** Decrypted message histories are cached locally in **IndexedDB** for fast reloads, offline viewing, and easy JSON export/clearing.
* **Google Sign-In & Onboarding:** Required to use the site, with one-click logout. First-time users set a unique `@username` (3–20 chars), display name (max 30 chars), bio (max 150 chars), and choose a **preset avatar** (no custom uploads).
* **Privacy-First Nearby Suggestions:** Uses coarse City/Region/Country lookup (via a Cloudflare Worker or IP lookup API) to suggest nearby users—**raw IP addresses are never stored**.
* **Calm Presence:** Live **typing indicators** (via Firebase Realtime Database or debounced flag) with strictly **no online/last-seen status bar**.
* **Friend List Only:** Add or remove people from your messaging list. No follower counts, no unfollowing drama.
* **Anti-Abuse & Rate Limiting:** Client-side profanity filters, word/character limits, and per-minute message cooldowns, backed by **Firestore Security Rules** and **Cloudflare WAF**.
* **Account Deletion:** Users can request account deletion directly from the **Contact** page or by messaging the author.

---

## Tech Stack

| Layer | Technology |
| :--- | :--- |
| **Hosting & Domain** | GitHub Pages (Static Frontend) |
| **Security & WAF** | Cloudflare DNS (Proxied, Always Use HTTPS, WAF Rate Limiting) |
| **Authentication** | Firebase Authentication (Google Sign-In) |
| **Database** | Cloud Firestore (Profiles, Friend Lists, 24h Encrypted Messages) |
| **Typing Indicators** | Firebase Realtime Database *(recommended)* |
| **Encryption** | Web Crypto API (`window.crypto.subtle`) |
| **Local Storage** | IndexedDB |
| **Contact Form** | Formspree *(or equivalent endpoint)* |

---

## Project Structure (11 Pages)

### Core App Pages (5)

1. `index.html` — Homepage (Dual State: Logged-Out landing / Logged-In dashboard)
2. `setup.html` — Onboarding / Account Setup (First-time users only)
3. `chat.html` — Messaging Workspace (Friend list, nearby suggestions, E2EE chat, typing indicator, limits)
4. `profile.html` — Profile Page (Avatar picker, edit mode, public view mode, joined date)
5. `settings.html` — Settings (Export/clear local cache, E2EE key backup, theme toggle, log out)

### Content, Support & Legal Pages (6)

 6. `contact.html` — Contact & Account Deletion Request form + author chat link
 7. `blog.html` — Blogs / Updates (Security explainers, changelogs)
 8. `about.html` — About (Purpose, author bio, zero-cost tech stack)
 9. `faq.html` — FAQ (24h TTL, preset avatars, IP privacy, rate limits)
10. `privacy.html` — Privacy Policy (Google Auth, coarse region, 24h TTL, local cache)
11. `terms.html` — Terms of Service (Anti-abuse rules, rate limiting, disclaimers)

Every page shares a global **Header** (logo, search, theme toggle, profile menu), **Sidebar** (friend list, author chat, nearby tab, nav), and **Footer** (legal/support links + **`</> View Source Code`** button).

---

## Setup & Deployment

1. **Clone the repository:**

   ```bash
   git clone https://github.com/<your-username>/socialpause.git
   cd socialpause
   ```
2. **Configure Firebase:**
   * Create a Firebase project and enable **Authentication → Google**.
   * Add `localhost`, `<your-username>.github.io`, and your custom domain to **Authorized domains**.
   * Create a **Cloud Firestore** database, paste your `firestore.rules`, and enable a **TTL policy** on the `expiresAt` field for your `messages` collection group.
   * *(Optional)* Enable **Firebase Realtime Database** for low-latency typing indicators.
   * Add your public Firebase web config (`apiKey`, `projectId`, `appId`, etc.) to your frontend config file.
3. **Configure Cloudflare & GitHub Pages:**
   * Enable **GitHub Pages** on your `main` branch.
   * Point your custom domain DNS through **Cloudflare** (Proxied / Orange Cloud) with **Always Use HTTPS** and rate-limiting rules enabled.
4. **Configure Contact Form:**
   * Set your **Formspree** endpoint in `contact.html` and lock submissions to your domain.

---

## Security Note

Never commit private keys or Firebase Admin credentials to this repository. The Firebase web config is intentionally public; all authorization, message size limits, and data isolation must be enforced via **Firestore Security Rules** and **Cloudflare**.

---

## License

This project is open source—click **View Source Code** in the app footer to inspect the code, report issues, or contribute.
