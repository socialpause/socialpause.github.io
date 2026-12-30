# socialpause

**socialpause** is a calm, serverless, end-to-end encrypted messaging and photo-first social web app built as a quiet alternative to noisy social feeds and short-form Reels.

---

## How It Tackles Mainstream Social Media Apps

* **No Reels or Autoplay Feeds:** Removes endless short-form video loops and algorithm-driven outrage cycles so conversations stay intentional.
* **No Clout Metrics:** Skips follower/following counts, public popularity bars, and "online / last-seen" tracking—only a clean add/remove friend list and live typing indicators.
* **Ephemeral by Default:** Messages are encrypted before leaving the browser, stored in Cloud Firestore with a 24-hour TTL expiration, and cached locally for fast access.
* **Privacy-Minded Discovery:** Uses coarse region-based nearby suggestions instead of storing raw IP addresses, and blocks custom profile-photo uploads to avoid tracking/storage bloat.
* **Built-In Anti-Abuse:** Combines per-minute message rate limits, word caps, client/rule validation, and a dedicated contact/account-deletion path.

---

## How People Can Use It

1. **Sign In:** Open the site and authenticate with Google.
2. **Set Up Your Profile:** Pick a preset site-hosted avatar, choose a validated `@username`, name, and bio, and record your join date.
3. **Find & Connect:** Search for people, browse nearby suggestions, and add or remove friends in your messaging list (plus message the site author when needed).
4. **Message Privately:** Send encrypted messages within the word and per-minute limits; recent chats load fast from local browser cache and expire from the database after 24 hours.
5. **Manage Data & Session:** Export or clear your local cache in Settings, log out anytime, or submit an account-deletion request via the Contact page.

---

## How to Use / Self-Host (For Developers)

1. **Clone the repository** and serve the static site (for example, via **GitHub Pages**).
2. **Configure Firebase:**
   * Enable **Google Sign-In** in Firebase Authentication and authorize your `*.github.io` and custom domains.
   * Create a **Cloud Firestore** database, publish your security rules, and enable a **TTL policy** on the message expiration field.
   * Optionally configure **Firebase Realtime Database** for low-latency typing state.
3. **Wire Edge & Support:**
   * Proxy your custom domain through **Cloudflare** for HTTPS, DNS, and WAF rate limiting.
   * Connect a coarse geo/region lookup (such as a Cloudflare Worker) and a contact/deletion form endpoint.
4. **Add Your Config:** Plug your public Firebase web config into the frontend and deploy.

---

## Tech Stack & Languages

* **Languages:** HTML, CSS, JavaScript (plus JSON/Markdown for static content and Firestore rules syntax).
* **Frontend & Browser APIs:** Static SPA/multi-page UI, **Web Crypto API** (`crypto.subtle` for E2EE), **IndexedDB** for local caching.
* **Backend-as-a-Service:** **Firebase Authentication**, **Cloud Firestore**, optional **Firebase Realtime Database**.
* **Hosting, Edge & Forms:** **GitHub Pages**, **Cloudflare** (DNS/HTTPS/WAF), external form endpoint (e.g., Formspree) for contact/deletion requests.
