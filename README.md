# socialpause — ephemeral end-to-end encrypted messaging

A static, 11-page messaging app. Messages are encrypted in the browser with the Web Crypto API
(ECDH P-256 key exchange → HKDF → AES-GCM 256), stored as ciphertext in Cloud Firestore, and
deleted automatically 24 hours after they are sent by a Firestore TTL policy.

Branding: the site name lives in one place — `APP_CONFIG.appName` in `assets/js/config.js`.
The logo files are `assets/img/logo-mark.png` (header + favicon) and
`assets/img/logo-lockup.png` (landing hero + About page).

```
socialpause/
├── index.html            Sign-in landing page (signed-in users are sent to /chat/)
├── setup.html            Onboarding: username, display name, bio, preset avatar
├── chat/index.html       Chat workspace (served at /chat/)
├── chat.html             Redirect stub -> chat/ (keeps old links and ?u= working)
├── 404.html              Not-found page (GitHub Pages serves this automatically)
├── profile.html          Profile (view / edit / add friend / message)
├── settings.html         Cache export & clear, key backup, theme, log out
├── contact.html          Contact form + account deletion request
├── blogs/index.html      Blog index (served at /blogs/); one folder per post
├── about.html            Purpose, tech stack, data map
├── faq.html              Accordion FAQ
├── privacy.html          Privacy Policy
├── terms.html            Terms of Service
├── assets/
│   ├── css/styles.css    Shared stylesheet (light + dark)
│   ├── js/config.js      ← put your Firebase keys here
│   ├── js/firebase.js    Firebase layer (auth, firestore, users, friends, nearby)
│   ├── js/crypto.js      ECDH + HKDF + AES-GCM helpers
│   ├── js/idb.js         IndexedDB cache
│   ├── js/shell.js       Header / sidebar / footer / theme / user search
│   ├── js/page-*.js      Per-page logic
│   ├── avatars/          ← 12 preset avatars (Open Peeps by Pablo Stanley, CC0)
│   ├── img/logo-mark.png  Logo mark (header icon + favicon)
│   ├── img/logo-lockup.png  Full logo lockup (landing hero, About page)
│   └── avatars/          12 preset SVG avatars
├── firestore.rules       Security rules to paste into the Firebase console
└── README.md
```

## Design and motion

- **Palette:** ink on warm paper (`#17150f` on `#f7f5f0`) with the brand cream (`#efe6cd`) as the only
  accent. Dark theme inverts it — all tokens live at the top of `assets/css/styles.css`.
- **Default theme:** light (white). Dark only applies when the user picks it; the choice is stored
  under `sp-theme` in localStorage.
- **Motion:** page fade-in, cross-document View Transitions between pages, staggered dashboard cards,
  animated new-message bubbles, typing dots, skeleton loaders, toast enter/exit, header elevation on
  scroll, button press scale, avatar picker lift, and rotating theme icon.
- **Accessibility:** every animation is disabled under `prefers-reduced-motion: reduce`; focus rings
  are visible; "/" focuses the user search and Esc leaves it.
- The chat typing indicator and message list only animate *new* items — existing messages are not
  re-animated on each snapshot.

## 1. Create the Firebase project

1. Go to <https://console.firebase.google.com> → **Add project**.
2. In the project, **Build → Authentication → Get started → Sign-in method → Google → Enable**.
3. **Build → Firestore Database → Create database** (production mode, pick the region nearest your users).
4. **Project settings (gear) → General → Your apps → Web (`</>`)** → register an app → copy the
   `firebaseConfig` object.

## 2. `assets/js/config.js` (already filled)

The Firebase web config for project **socialpause-c394a** is already in
`assets/js/config.js`. A Firebase web API key is public by design — access is
controlled by the Firestore rules and the Authorized domains list, not by hiding it.

Still to do in the Firebase console for that project:

1. **Authentication → Sign-in method → Google → Enable** (and set a support email).
2. **Firestore Database → Create database** (production mode).
3. **Firestore → Rules** → paste `firestore.rules` → Publish.
4. **Firestore → Time-to-live** → policy on collection group `messages`, field `expiresAt`.
5. **Authentication → Settings → Authorized domains** → add your GitHub Pages host
   (`<you>.github.io`) and your custom domain.

Also set in the same file:

| Key | What it does |
| --- | --- |
| `authorUid` | Your own Firebase UID. Pins the **Message the Author** chat in the sidebar and on the contact page. Leave `""` to hide it until you know your UID (it appears in the dashboard's "Signed in as" line, or in Authentication → Users). |
| `repoUrl` | The GitHub repo the footer's `</> View Source Code` button opens. |
| `ipLookupUrl` | IP lookup endpoint for nearby suggestions. Default `https://ipapi.co/json/` (free tier). |
| `build` | Build stamp shown in the footer. Bump it whenever you change files. |

## 3. Deploy the Firestore rules

Firebase console → **Firestore Database → Rules** → paste the contents of `firestore.rules` → **Publish**.

The rules:

- let signed-in members read profiles (needed for search and chat), but only the owner can write,
  with username pattern `^[A-Za-z0-9_]{3,20}$`, display name ≤ 30 chars and bio ≤ 150 chars;
- restrict `chats/{chatId}` and its messages to the two participants, require `senderId` to match
  the auth UID, and cap the ciphertext `payload` at 2,000 characters.

## 4. Turn on the 24-hour TTL

Firestore console → **Firestore Database → Time-to-live** → **Create policy**:

- Collection group: `messages`
- Timestamp field: `expiresAt`
- Click **Create**.

Firestore then deletes each message document after its `expiresAt` passes. (TTL runs on a
best-effort basis — typically within 24 hours of expiry; the app also hides expired messages
immediately.)

## If Google sign-in fails

The sign-in button prints the exact Firebase error code under it. The common ones:

| Code | What to do |
| --- | --- |
| `auth/unauthorized-domain` | Firebase Console → Authentication → Settings → **Authorized domains** → add the host shown in the message (e.g. `you.github.io` or `localhost`). |
| `auth/operation-not-allowed` / `auth/configuration-not-found` | Authentication → **Sign-in method** → Google → **Enable**. |
| `auth/popup-blocked` | Allow popups for the site. The app then retries with a full-page redirect automatically. |
| `auth/invalid-api-key` | The key in `assets/js/config.js` does not match the project. |
| `auth/network-request-failed` | The browser could not reach Firebase — check the connection or an ad-blocker. |

Also make sure you are not opening the pages as `file://` — browsers refuse to load JavaScript
modules there, and the page shows a red notice saying so. Use GitHub Pages or a local server.

## 5. Host on GitHub Pages

```bash
git init
git add .
git commit -m "socialpause v1"
git branch -M main
git remote add origin https://github.com/<you>/socialpause.git
git push -u origin main
```

Then **Settings → Pages → Build and deployment → Source: Deploy from a branch → main / root → Save**.
The site goes live at `https://<you>.github.io/socialpause/`.

In Firebase console → **Authentication → Settings → Authorized domains**, add
`<you>.github.io` (and your custom domain) or Google sign-in will be rejected.

## 6. Cloudflare in front

1. Add your custom domain to Cloudflare and point the DNS `CNAME` at `<you>.github.io` (proxied, orange cloud).
2. **SSL/TLS → Overview → Full (strict)**; **SSL/TLS → Edge Certificates → Always Use HTTPS: On**.
3. **Security → WAF → Rate limiting rules** — e.g. block an IP that makes more than 60 requests per
   minute to `/`. (Message-level limits are enforced in the app: 200 words / 1,000 chars per
   message, 10 messages per minute.)
4. GitHub Pages → Settings → Pages → **Custom domain** → your domain.

## How the encryption works

1. On first setup, the browser generates an **ECDH P-256** key pair. The public half is saved to
   `users/{uid}.publicKey`. The private half is stored in **IndexedDB** on that device only.
2. To message someone, the browser derives a shared secret from your private key + their public
   key, runs it through **HKDF-SHA-256**, and gets an **AES-GCM 256** key. The other side derives
   the same key from their private key + your public key.
3. The message text is encrypted with that key (random 12-byte IV per message). Only
   `{v, alg, iv, ct}` is written to Firestore — as a JSON string in the `payload` field.
4. The receiver decrypts on read and caches the plaintext in IndexedDB.
5. If a browser has no private key for the account (new device), it generates a new pair and
   re-publishes the public key. Older messages then cannot be decrypted unless the user restores
   a key backup from **Settings → Restore key**.

## Data model

```
users/{uid}
  username, displayName, bio, avatar, createdAt, publicKey {kty,crv,x,y},
  location {city, region, country, updatedAt}
users/{uid}/friends/{friendUid}      { createdAt }
chats/{chatId}                        chatId = sorted(uidA, uidB).join("_")
  participants [uidA, uidB], lastMessageAt
chats/{chatId}/messages/{msgId}
  senderId, payload (ciphertext JSON string), createdAt, expiresAt
chats/{chatId}/typing/{uid}           { at }
```

## Local development

Any static server works, for example:

```bash
python3 -m http.server 8080
# then open http://localhost:8080
```

`file://` will not work — ES modules need HTTP.

## Notes

- The profanity filter is a small client-side word list in `assets/js/page-chat.js`
  (`BLOCKED`). Edit it to suit your audience; it runs before encryption so blocked text never
  leaves the browser.
- Rate limiting is tracked in `localStorage` per account (10 messages per 60 s). It is a
  courtesy limit; a determined user could clear storage, so pair it with the Cloudflare WAF rule.
- No analytics, no cookies, no third-party scripts beyond the Firebase SDK.

## Routes and redirects

- Signed-in users are sent from `index.html` to `chat/`; visiting `index.html` while signed
  in redirects again, so the landing page is only ever seen logged out.
- The chat workspace lives at `chat/index.html` (URL `/chat/`). Its `<body>` carries
  `data-root="../"`, and `shell.js` prefixes every link and asset with that root, so the
  page works from a subfolder.
- `chat.html` at the site root is a redirect stub to `chat/` — old links and `?u=` keep working.
- `404.html` is self-contained (inline CSS) and works out the site root at runtime, so it
  works on both `<user>.github.io` and `<user>.github.io/<repo>/`.

## Deleting an account (verified, not by email)

Deletion is **self-service and verified by Google**, never by an email request:

1. Settings → **Delete my account** → type your username.
2. `reauthenticateWithPopup(GoogleAuthProvider)` opens Google's consent screen. That popup is the
   verification: only the person who owns the Google account can pass it.
3. On success the app deletes, in order: the messages you sent, the chat records you are in,
   your friend list, your profile document, and finally the Firebase Auth user
   (`deleteUser`). The local cache and private key are wiped from the browser.

`firestore.rules` was widened just enough for this: the owner may delete `users/{uid}`, a sender
may delete their own message, and either participant may delete a chat record. Nobody can edit
a message.

An email saying "please delete my account" proves nothing — anyone can send one from any
address — so `contact.html` explains this and routes people to Settings. The contact form is
only for someone who is locked out of their Google account, and even then nothing is deleted
until they verify.

## Logging out

There is no logout button in the header or on the homepage. To log out: **Settings → Log out**,
then type your username into the dialog to confirm. The button stays disabled until it matches.

## Contact form

`contact.html` posts to Formspree (`https://formspree.io/f/mgayqwpy`), configured in
`assets/js/page-contact.js`. Change `FORMSPREE_ENDPOINT` there to point somewhere else.

## Avatars

The 12 preset avatars in `assets/avatars/` are generated with
[DiceBear](https://dicebear.com) using the **Open Peeps** style by Pablo Stanley (CC0 1.0 —
public domain, no attribution required). Regenerate any of them with:

```js
import { createAvatar } from '@dicebear/core';
import { openPeeps } from '@dicebear/collection';
createAvatar(openPeeps, { seed: 'sp-alpha', size: 128 }).toString();
```

## Blogs

`blogs/index.html` is the index (URL `/blogs/`) and every post is a folder of its own:
`blogs/<slug>/index.html`, so a post is reachable at `/blogs/<slug>/`.

| Post | URL |
| --- | --- |
| Why your messages should have an expiry date | `/blogs/why-messages-should-expire/` |
| How end-to-end encryption actually works | `/blogs/how-end-to-end-encryption-works/` |
| What your chat app knows about you | `/blogs/what-your-chat-app-knows-about-you/` |
| The 'last seen' bar is a privacy leak | `/blogs/last-seen-is-a-leak/` |
| Back up your encryption key before you need it | `/blogs/key-backup-guide/` |
| Encryption doesn't stop a screenshot | `/blogs/screenshots-are-forever/` |
| A ten-minute account security checklist | `/blogs/ten-minute-account-security-checklist/` |
| How to shrink your digital footprint in a weekend | `/blogs/shrink-your-digital-footprint/` |
| How socialpause is built | `/blogs/how-socialpause-is-built/` |
| Your group chat is leaking more than you think | `/blogs/group-chats-leak-metadata/` |

The old `blog.html` at the site root redirects to `blogs/`.

To add a post: copy any folder under `blogs/`, change the slug, edit the `<title>`, `<h1>` and
the body, then add a card to `blogs/index.html` (or re-run `make-blog.py`, which regenerates the
whole section from the `POSTS` list at the top).

## CDN and caching

What is already in place:

| Piece | Where it is served from |
| --- | --- |
| HTML, CSS, JS, SVG avatars, images | GitHub Pages (Fastly CDN) behind **Cloudflare** |
| Firebase SDK (`firebase-app.js`, `firebase-auth.js`, `firebase-firestore.js`) | `www.gstatic.com` — Google's CDN |
| Fonts | none — the site uses the system font stack, so zero font requests |

Speed details baked into the pages:

- `preconnect` + `dns-prefetch` to `www.gstatic.com` on every page, so the TLS handshake for the
  SDK starts while the page is still parsing.
- `modulepreload` for the three Firebase modules on `index.html`, `chat/index.html` and
  `setup.html` — the pages people hit first — so sign-in does not wait on a cold module fetch.
- Every stylesheet and script URL carries `?v=<build>` (the `build` value in `assets/js/config.js`).
  Bump the build and browsers pick up the new file on the next load instead of running a stale one.
- Images were resized for their display size: `logo-lockup.png` 640 px wide (56 KB, was 134 KB),
  `logo-mark.png` 128 px (8 KB, was 22 KB).
- Avatars are small SVGs (8–16 KB each) and only the ones actually shown are requested.

### Cloudflare cache rules (recommended)

In the Cloudflare dashboard for the domain → **Caching → Cache Rules**:

1. **Cache everything under `/assets/` for a year**
   - When: URI Path starts with `/assets/`
   - Then: Edge TTL → *Override origin* → 1 year; Browser TTL → *Override origin* → 1 year.
   - Safe because every asset URL is versioned with `?v=<build>`.
2. **Do not cache HTML**
   - When: URI Path ends with `.html` OR URI Path ends with `/`
   - Then: Bypass cache. (HTML is small and must stay fresh for redirects and auth state.)

Also turn on **Speed → Optimization → Brotli** and **Early Hints**; both are one switch and free.

If you later move the assets to their own CDN (jsDelivr can serve a public GitHub repo:
`https://cdn.jsdelivr.net/gh/<user>/<repo>@<tag>/assets/...`), only the paths in the HTML heads
and `shell.js` would need to change — everything is relative right now.

## Go-live checklist — socialpause.github.io

The site is set up for a GitHub Pages **user site**: the repository must be named
`socialpause.github.io` (owner: the GitHub account `socialpause`), and the site lives at the
root — `https://socialpause.github.io/`.

### A. GitHub Pages

1. Create the repository `socialpause.github.io` on GitHub (public).
2. Upload everything **inside** this folder to the repository root — so `index.html` sits at the
   repo root, not inside a `socialpause/` folder.
3. Repository → **Settings → Pages → Source: Deploy from a branch → `main` / `/ (root)` → Save**.
4. Wait 1–2 minutes, then open <https://socialpause.github.io/>.
5. `https://socialpause.github.io/chat/` should open the chat page (it redirects to sign-in if
   you are logged out).

### B. Firebase console (project `socialpause-c394a`)

| Step | Where | What |
| --- | --- | --- |
| 1 | Authentication → Sign-in method | **Google → Enable**, pick a support email, Save |
| 2 | Authentication → Settings → **Authorized domains** | **Add domain → `socialpause.github.io`** (also keep `localhost` for testing) |
| 3 | Firestore Database | Create database → production mode → nearest region |
| 4 | Firestore → **Rules** | Paste `firestore.rules` → Publish |
| 5 | Firestore → **Time-to-live** | Create policy → collection group `messages`, timestamp field `expiresAt` |

Without step 2 the sign-in button fails with `auth/unauthorized-domain` — the app prints that
code under the button, and the fix is exactly this list.

### C. Indexing (Google)

1. Open <https://search.google.com/search-console> → **Add property** → *URL prefix* →
   `https://socialpause.github.io/`.
2. Verify. Easiest: **HTML tag** — copy the `<meta name="google-site-verification" ...>` tag and
   paste it into the `<head>` of `index.html` (one line, right after `<title>`). Then press Verify.
   (Alternative: upload the `google….html` file they give you to the repo root.)
3. In Search Console → **Sitemaps** → enter `sitemap.xml` → Submit. It reads
   `https://socialpause.github.io/sitemap.xml`.
4. **URL Inspection** → paste `https://socialpause.github.io/` → **Request indexing** (do the same
   for `/blogs/`). Repeat for new posts after you publish them.
5. Optional: <https://www.bing.com/webmasters> — you can import the site straight from Google
   Search Console, and submit the same sitemap.

Already in the files: `sitemap.xml` (17 URLs), `robots.txt` (points at the sitemap), a
`<link rel="canonical">` on every public page, Open Graph + Twitter cards for link previews, and
`noindex` on the private pages (`chat/`, `setup.html`, `profile.html`, `settings.html`, `404.html`).

### D. Optional — Cloudflare

Only needed if you later put a custom domain in front of the GitHub Pages site. Steps are in the
"CDN and caching" section above.

## What the site talks to (every external service)

| Service | What for | Key needed? |
| --- | --- | --- |
| Firebase Authentication (Google) | sign-in | no — the web config in `config.js` is enough |
| Cloud Firestore | profiles, friend lists, encrypted messages | no |
| `www.gstatic.com` | loads the Firebase SDK (Google's CDN) | no |
| `ipapi.co` | city/region for "nearby people" (optional, fails quietly) | no |
| Formspree (`formspree.io/f/mgayqwpy`) | the contact form | no |
| Google Search Console | indexing | verification tag only |

There is no other API, no backend of ours, no analytics and no fonts to load.

## No billing? Skip the TTL policy

A Firestore TTL policy needs billing enabled. On the free (Spark) plan the app still expires
messages on its own:

- The chat page hides any message whose `expiresAt` has passed (it always did).
- It now also **deletes** it — `chats/{chatId}/messages/{id}` is removed as soon as the chat is
  opened, and the rules allow that: `allow delete: if isParticipant() && (senderId == uid ||
  expiresAt < request.time)`.

So expired messages are removed the next time either person opens that chat. The catch: if
nobody ever opens an old chat, its expired messages stay in the database (they are hidden in the
UI, but they still count as storage). If you ever enable billing, create the TTL policy as
described above and it will clean those up automatically.

## Friends, requests and chess

- **Friend requests.** Press *Send friend request* on a profile. It lands in the other person's
  `users/{uid}/requests/{fromUid}` and shows up in their sidebar under **Requests**, with
  Accept / Decline. Accepting writes both sides of `users/{a}/friends/{b}`. Only friends can
  message — the chat composer stays hidden until the request is accepted.
- **No location.** The old "nearby people" feature and the IP lookup are gone: no city, region
  or IP is read or stored.
- **Search.** `search.html` (sidebar → *Search people*) is the only user search.
- **Chess.** `chess/` — one game per pair of friends, stored in `games/{uidA_uidB}` with the
  current FEN and move list. Legal moves come from chess.js (MIT, vendored at
  `assets/vendor/chess.js`). Open it from the **♞ Chess** button in a chat header or from the
  sidebar. The board state is not encrypted — it holds no message text — but only the two
  players can read it.
- **Admin link.** The footer links to the admin profile; the account is
  `APP_CONFIG.authorUsername` (`mohak`) in `config.js`.

### Firestore rules to re-publish

The rules file changed for requests and chess — paste `firestore.rules` into the console again:

```
match /users/{uid}/requests/{fromUid}   — sender creates, owner reads/accepts/declines
match /users/{uid}/friends/{friendUid}  — created on accept by either side
match /games/{gameId}                   — read/write for the two players in the id
```

## Navigation and mobile

- On phones (≤ 700px) a **bottom tab bar** appears (Home, Search, Chat, Chess, Profile) — the sidebar
  still opens from the ☰ button for the full list, friends and requests.
- The sidebar closes as soon as you tap a link in it, on the backdrop, or on Escape.
- A **back arrow** appears in the header whenever you arrived from another page of this site
  (tracked with `sessionStorage` + `document.referrer`); it calls `history.back()`.
- The header **Sign in** button runs the Google flow directly on the landing page, and takes you to
  the landing page from anywhere else.

## Chess (`/chess/`)

- **Friend game** — pick a board theme and a clock, press *Start game*: you get a 6-character room
  code and an invite link (`/chess/?room=CODE`). The friend joins from *Join a game* or the link.
  One Firestore document per room (`games/{CODE}`) holds the FEN, moves, clocks and status, so both
  boards update live.
- **Bot** — plays in the browser: a depth-2 minimax with alpha-beta and material scoring. No server,
  no network.
- **Themes** — Classic, Walnut, Midnight, Ice (chosen before the game).
- **Clocks** — none, 3, 5 or 10 minutes per side; a flag falls when a clock runs out.
- **Sounds** — move, capture, check, low-time. The four MP3s in `assets/sounds/` come from the
  [lichess-org/lila](https://github.com/lichess-org/lila) repository (AGPL-3.0) — credit them if you
  publish the repo.
- **Leave game** deletes the room.

### Firestore rules

`games/{code}` is now a room, not a uid pair — re-publish `firestore.rules`:

```
match /games/{code} {
  allow read: if signedIn();
  allow create: if signedIn() && request.resource.data.host == request.auth.uid;
  allow update: if signedIn() && (host || guest || claiming the empty guest seat);
  allow delete: if signedIn() && resource.data.host == request.auth.uid;
}
```

## Version 1.10

- **Search / explore page** (`search.html`) — a large search bar on top; focusing it blurs and dims
  the rest of the page. Below: an explore grid of people (tap → profile) and "From the blog" tiles.
  Typing swaps the grid for results, with a count and an empty state.
- **Copy pass** — removed developer-facing text from the public pages (the "Setup needed" notice,
  the file:// banner, the build stamp) and rewrote the marketing lines on the landing page in plain
  language.
- **Footer version** — `v1.10`, from `APP_CONFIG.version` in `config.js`.
- **Accessibility** — skip-to-content link, `aria-current` on the active nav item, labelled icon
  buttons, 44px touch targets in the bottom bar, focus rings that never disappear behind the sticky
  header, reduced-motion respected, live regions for toasts.

## Version 1.11

- **Chat bubbles** are grouped like a DM thread: consecutive messages from one person sit together,
  the last bubble in a group gets the pointed corner and the timestamp, and an avatar appears next
  to the other person's group.
- **Chess**: the board now fills its column (max 560px, full width on phones); selecting a piece
  shows a dot on every legal square and a ring on every capture, and the last move stays tinted.
- **Puzzles**: a new "Puzzle" mode in the lobby with six built-in positions (five mate-in-one and
  one mate-in-two). A wrong move is taken back; a correct line is played out with the forced reply.
  Every line was verified with chess.js.
- **Winter theme**: falling snow (canvas, `#snow`) and a cooler palette, on by default. Turn it off
  in Settings → Winter theme (stored as `sp-winter` in localStorage).

## Version 1.12

- **Full-screen chat view** (`chat/`): the site header, sidebar and footer are hidden; a compact
  top bar inside the people column carries the logo link, "Messages" and your avatar.
- **People list**: unread count badges (1, 2, 3…), "typing…" in place of the @handle while someone
  is typing, mute state dims the badge.
- **Message actions** — hover a sent message for `⋯`: **Edit** (re-encrypts the same document, shows
  "edited") and **Unsend** (deletes the document). Rules updated: the sender may update the payload
  and `editedAt` only.
- **Mute** — bell button in the chat header; stored per chat in `sp-mute`. **Notifications** —
  switch in Settings (asks the browser for permission); a desktop notification fires for a new
  message while the tab is hidden, unless the chat is muted.
- **Sidebar close** — an × in the sidebar (and a floating reopen button), remembered in `sp-sidebar`.
- **Winter toggle in the header** — a snowflake button next to the theme toggle; still also in Settings.
- **Chess button** — icon + label pill in the chat header.

## Version 1.13 — speed, chat switching, home

- **Chat switching without a reload**: clicking a person in the list calls `history.pushState` and
  swaps the conversation in place (back/forward still works through `popstate`). Ctrl/Cmd-click
  still opens a new tab.
- **Lighter people list**: one small `chats/{id}` document listener per friend instead of a
  30-message query; the unread count query only runs when `lastMessageAt` is newer than your last
  read. Friend profiles are cached in `sp-people` and painted instantly on the next visit.
- **Icon rail in chat**: the chat view now shows a 64px icon-only sidebar (Home, Chat, Search,
  Chess, Profile, Settings) instead of hiding it; on phones the bottom bar covers this.
- **Home link works when signed in**: `index.html?stay=1` shows the landing page (CTA becomes
  "Open chat"); the plain `index.html` still redirects to `/chat/`.

## Version 1.14 — chess rebuilt

**Layout**

- Two-column desktop stage: board (max 560px, capped by viewport height) on the left, a sticky side
  panel on the right with the status line, move list, Resign / Rematch / New game.
- Player rows above and below the board with avatar, name, captured pieces and the clock.
- Board coordinates (a–h, 1–8) in the corners, check highlight, last-move tint, legal-move dots.
- Below 820px the panel drops under the board; the board is full width on phones.

**Logic**

- Promotion picker (queen / rook / bishop / knight) instead of always-queen.
- Bot: negamax with alpha-beta, piece-square tables and move ordering; three strengths
  (Easy = depth 1 with a random pick among the top 4, Medium = 2, Hard = 3).
- Game-over reasons: checkmate, stalemate, threefold, insufficient material, 50-move rule, flag,
  resignation, opponent left.
- Resign button, Rematch (restarts the room or the bot game), captured-piece display, move list.
- Puzzle 7 "Promote with check" exercises the promotion picker; every puzzle line is re-checked
  against chess.js (`Ra8#`, `Qxf7#`, `Nf7#`, `Rxc8#`, `Rh8#`, `Ra7 Kg8 Rb8#`, `a8=Q+ Kf7`).

## Version 1.15 — clean URLs, puzzles page, chess layout

- **No `.html` in URLs.** `about/ faq/ privacy/ terms/ contact/ search/ profile/ settings/ setup/`
  are folders with an `index.html`; the old `about.html` style URLs are 10-line redirect stubs.
  `chat/`, `blogs/`, `chess/` and `puzzles/` were already folders. Root is `/`.
- **Puzzles moved to `/puzzles/`** — a small trainer: puzzle list with ticks, board, Hint (highlights
  the piece), Retry, Next, progress `n / 7 solved` stored in `sp-puzzles-solved`. The puzzle chip is
  gone from the chess lobby; a *Puzzles* button sits in the chess header.
- **Chess layout is now a single column** — opponent row, board, your row, status + buttons, and a
  horizontally scrolling move strip. The board is capped at 560px and every square is forced to the
  same size (`grid-template-columns: repeat(8,1fr); grid-template-rows: repeat(8,1fr)` +
  `aspect-ratio: 1`).
- **5 more blog posts** (20 total): what socialpause stores, why the message countdown went, how
  puzzles work, what makes chat feel fast, what account deletion removes.

## Version 1.16 — reply, delivery state, security dashboard

- **Reply to a message** — the ⋯ menu on any bubble now has *Reply* (mine also have Edit / Unsend).
  A reply bar shows above the composer, and the sent bubble carries the quoted message.
  The quote lives **inside the same ciphertext**: messages are now a small JSON envelope
  `{ v: 2, t: text, r: { id, t, s } }`; older plain-text payloads still decrypt (the reader checks).
- **Delivery feedback** — an optimistic bubble appears immediately with "Sending…", then switches to
  the timestamp once the write lands. If the write fails the bubble disappears, your text goes back
  into the composer and the error is shown. No read receipts.
- **Expiry countdown** — hovering (or focusing) a bubble reveals "deletes in 23h 59m", refreshed
  every 30 s. Hidden by default so the thread stays calm.
- **Privacy & security dashboard** in Settings — encryption, whether a private key is on this
  device, whether a backup was ever downloaded (timestamp in `sp-key-backup-at`), the account
  status, plus a plain explanation of what is stored. No key material is ever displayed.
- **Outgoing friend requests** — the sidebar now lists requests you sent ("Waiting for them to
  accept") with a Cancel button; the list is tracked in `sp-outgoing` and re-checked against Firestore.
- **Accessibility** — `role="log"` on the message list, a `role="status"` live region for
  announcements, labelled icon buttons.
- **Mobile keyboard** — `interactive-widget=resizes-content` on the chat viewport.

## Version 1.20 — installable app, pins, local names, sidebar

- **PWA**: `manifest.webmanifest` (name, icons 192/512 + maskable, shortcuts) and `sw.js`
  (app-shell cache, network-first for pages, stale-while-revalidate for assets; only same-origin
  GETs are touched, Firebase and gstatic go straight to the network). Registered from `shell.js`.
  An **Install app** button appears in the sidebar when the browser offers `beforeinstallprompt`.
- **Local nicknames**: rename anyone from the chat header (✎). Stored in `sp-nicknames` on this
  device only — nothing is written to Firestore, so the other person never sees it. Used in the
  header, the people list, reply quotes and notifications.
- **Pinned chats**: pin/unpin from the people list or the chat header (`sp-pins`); pinned chats
  sort first with a pin mark. The old "Pinned · Message the Author" row is gone from the sidebar.
- **Sidebar**: opens by default; one toggle button whose icon swaps (panel-close / panel-open);
  shortcut `[` or Ctrl/Cmd+B; hover tooltips on every nav icon; the bottom account row shows the
  avatar + display name only, on its own shaded card.
- **Notifications**: a one-time bar asks for permission after sign-in (Enable / Not now, remembered
  in `sp-notify-asked`) instead of only living in Settings.
- **Homepage tagline** is now "Say it today. It is gone tomorrow."
- **Fixes**: the header no longer flashes "Sign in" before auth resolves (placeholder instead);
  the `[` shortcut was attached twice and toggled twice; the chat key warning now has an inline
  *Restore key backup* picker that restores the key and reloads.

## Version 1.22 — devices, restore code, chat sidebar, install popup

- **Where you're logged in** (Settings): every browser writes a small label to
  `users/<uid>/devices/<deviceId>`; the list shows browser + OS + last active with a
  "this device" tag and a Remove button.
- **Restore code**: Settings → *Create code* encrypts your private key with a key derived from a
  one-time code (PBKDF2-SHA256, 150k → AES-GCM 256) and stores the blob at
  `users/<uid>/keyBackup/current`. Type the code on another browser → the key is restored.
  The code never reaches the server.
- **"Restore old messages?"** popup on a browser with no key, with links to the guide
  (`blogs/how-to-read-old-messages-on-a-new-device/`) and the restore-code card.
- **Account deletion fixed**: it queried `/chats` with `array-contains`, which the rules refuse
  (they read the document id). It now builds the chat ids from the friend list and deletes
  devices, key backup and requests too.
- **Chat page shows the real sidebar** (no more icon rail) with a collapse chevron, the `[`
  shortcut (Ctrl/Cmd+B works while typing) and an edge handle to bring it back.
- **Sidebar account card** is a fixed footer — the scroll area is separate, so it is never clipped.
- **No friends list on the landing page** (chat-only).
- **Install app**: always visible until installed, opens a popup with *Install now* / *Not now*
  or *How to install* steps (Android / iOS / desktop).
- **Mobile**: chat composer sits above the tab bar again, drawer opens from the header,
  no horizontal overflow on home, settings, chess or chat at 390×844.

## Version 1.23 — header flash, visible sidebar button, settings redesign

- **Header flash fixed for real**: `state.ready` was set *after* the header was drawn, so a
  signed-out visitor got the pulsing placeholder forever instead of the "Sign in" button.
  The auth state is now settled before the first header render.
- **Sidebar close button always visible** — the collapse chevron inside the sidebar is no longer
  hover-only (it is the only close control on desktop; the `[` shortcut and the edge handle still
  work).
- **Friends list stays off the landing page** (already the case since 1.22; verified: no
  `#side-friends` and no "Friends" text in the home sidebar).
- **Settings redesign**: profile strip (avatar, display name, @handle, Edit profile), a sticky
  section nav (Security · Devices · Restore code · Appearance · Cache · Account), roomier rows and
  a footer row of quick links (Privacy, Terms, FAQ, Contact, About).

## Version 1.24 — audit round: chess engine, chat without a key, sidebar, chat UI

- **Chat works without restoring**: the "no key on this device" popup and the warning bar now have
  **Start fresh** — it creates a new key pair on this browser and republishes the public key, so you
  can chat immediately. Messages from before show "🔒 Sent before this browser had your key".
- **Chess engine**: quiescence search at the leaves, iterative deepening inside a time budget
  (Easy 80 ms / Medium 400 ms / Hard 1400 ms, up to depth 6), bishop-pair and doubled-pawn terms.
  New **Hint** (shows a suggested move, highlighted) and **Undo** (takes back both moves in bot games).
- **Sidebar is Instagram-like**: no section titles, no friends list anywhere, requests only appear
  when there is something to answer, and collapsing turns it into a 68 px icon rail (tooltips on
  hover) instead of hiding it.
- **Chat redesign**: flatter cards, pill search, pill composer, round send button, softer bubbles,
  and on phones the list and the conversation are separate screens with a back arrow.
- **Delete / log-out modals** rebuilt: icon, short lead, bullet list of what happens, labelled
  confirm input, stacked full-width buttons on phones.

## Version 1.25 — the ten fixes

1. Header back arrow removed (the chat back arrow stays).
2. Restore / install popups resized: 380px card, tighter padding, close ✕.
3. **Chess is a request now** — the Chess button in a chat creates a room and sends a
   "Chess challenge · code XXXX" card with **Accept** / **Decline**; accepting opens the room.
4. **Create room** button in the chess lobby (code shown immediately).
5. Theme picker is four **small boards** instead of one big preview.
6. Each player picks **their own board theme** (`themeWhite` / `themeBlack` on the room).
7. Home CTA no longer flips: the signed-in state is remembered in `sp-signed-in`, so the
   landing shows "Open chat" from the first paint (or redirects straight to the chat).
8. Phone chat header fits on one line (name ellipsis, compact actions, Chess label hidden).
9. Join-with-code now sits next to a matching **Create room** button.
10. Sidebar has no scrollbars and is narrower (232px).

## Version 1.27 — chess bug fixes

- **Could not play**: the room was rebuilt from the FEN on every snapshot, which wiped the move
  list, the last-move tint and the history. `applyDoc` now replays `data.moves` and only falls
  back to the FEN. Also the Start button was hidden in the default (friend) mode — it is always
  there now and reads "Create room & get a code".
- **Board too big**: the game view owns the viewport (footer and page head hidden, tighter
  padding) and the board is `min(100%, 560px, 100dvh - 306px)` with a definite-width stage, so it
  fits at 1280×900 (560), 1366×768 (462) and 390×844 (358) with no page scroll.
- **Theme could not be changed**: `wireChipRow` only listened for `.chip`; the new theme cards are
  `.theme-card`. Both are handled now.
- **Invite link** was `https://site../chess/?room=…` (ROOT was concatenated onto the origin);
  it is resolved with `new URL(...)` now.

## Version 1.28 — profile links, share, logged-out page, chess join fixes

- **Short profile links**: `socialpause.github.io/<username>`. `404.html` sends a single
  username-shaped path to `/profile/?u=<username>`, and the profile page resolves a `u` value
  that is not a uid through `findUserByUsername`.
- **Share profile** button on your own profile — uses the Web Share API when available,
  otherwise copies `https://socialpause.github.io/<username>`.
- **Logged-out page** at `/logged-out/`: Settings → Log out now lands there with a
  *Sign in with Google* button (and a Home link). If the browser is already signed in it goes
  straight to the chat.
- **Chess join fixes**: the host could not reopen their own room after someone joined
  ("That room is already full") because the full-check ran before the host-check; the guest now
  joins on the host's board theme; the status says "Waiting for <name> to move…" instead of
  "Waiting for the other player…"; and the board is sized by JS (`fitBoard`) to the space that is
  actually left, so the waiting-room card no longer overlaps it.

## Version 1.29 — public profiles, short links everywhere, board no longer clipped

- **Profiles are public**: `firestore.rules` opens `users/{uid}` to reads, and the profile page
  renders for signed-out visitors with a *Sign in to message* button instead of a gate.
  Friend lists, requests, devices and the key backup stay private.
- **Every profile link is now the username URL**: chat header, search tiles, request rows and the
  admin link use `/<username>`; the profile page rewrites the address bar to `/<username>` after
  resolving it.
- **Board clipped at 100% zoom**: `fitBoard()` had a 160px floor, so at short viewports the board
  was larger than the space left and got cut. The floor is gone (only a 60px sanity guard), and
  while waiting for a friend the room card is compact and the empty move strip is hidden.

## Version 1.31 — footer admin link, fast /<username>

- Footer **Admin · @mohak** now links to the short URL `/mohak` (set in the footer markup, so it
  is right even when signed out).
- The short profile link no longer reloads the page: `404.html` carries the profile markup and,
  when the path is a username, removes the 404 UI, shows it and dynamically imports `shell.js` +
  `page-profile.js`. A small script in `<head>` injects preconnect + modulepreload for the
  Firebase SDK, `shell.js`, `page-profile.js` and the stylesheet as early as possible.

## Version 1.32 — documentation made consistent

- **About** no longer claims a "coarse city/region" is stored — nothing location-related is collected
  anywhere in the code. It now lists what the server really holds: profile fields, friend list and
  requests, device labels, the encrypted restore-code blob, encrypted messages.
- **24-hour wording** is the same everywhere: the app hides a message the moment it expires and
  deletes it when either person next opens the chat; a Firestore TTL policy (when enabled) clears
  it on Firestore's own schedule and can lag by hours. Homepage copy and the meta description no
  longer say "self-destruct".
- **FAQ** gains two honest answers: the other person can always screenshot, and decrypted messages
  stay in this browser's IndexedDB cache until you clear it in Settings.
- **Privacy** section 3 and 12 say the same, including that a local cache copy is not wiped when a
  message expires.

## Version 1.33 — the last documentation mismatches

- Homepage now says the same thing as the FAQ: hidden at 24 hours, deleted from the database the
  next time either person opens the chat, and Firestore's own cleanup can lag by hours.
- Privacy policy lists the **device list** (browser, OS, last-active time) and the **restore-code
  blob** in "what we collect", and both the "never store" section and the security section now say
  the private key is never stored *in readable form* — the encrypted restore-code copy is the one
  exception, and the code itself never leaves the device.
- The same exception was added to the FAQ, Terms, Settings key card and the five blog posts that
  said "never uploaded".

## Version 1.34 — docs housekeeping + no 404 flash on /<username>

- **Privacy Policy** renumbered 1–14 with one Children, one Changes and one Contact section; the
  empty "What we do NOT collect any more" section now says what it means (the old nearby-people
  IP lookup, location, last-seen, read receipts, follower counts, analytics ids are all gone).
- **Terms** de-duplicated to 17 sections (account responsibilities merged into "Your account",
  the two termination sections merged, service availability kept once).
- **Blogs**: "Why your messages should have an expiry date" no longer claims every bubble shows a
  countdown, and both it and "Why we removed the countdown" now describe the real expiry (hidden
  at 24 h, deleted when the chat is next opened, TTL cleanup can lag; the countdown shows on hover).
- **`/<username>` no longer flashes the 404 page**: the head script sets `data-profile-route` and
  the inline CSS hides the 404 block before first paint.

## Version 1.35 — chess board responsive across displays

- `fitBoard()` sizes the board from the space actually left in the column (never bigger), and
  takes 90% of it so it never sits edge to edge.
- Compact chrome on short windows (<= 620px tall), hidden move strip below 480px, and a
  two-column layout for phones held sideways (board left, controls right).
- Measured at 12 viewport sizes: fits everywhere, no horizontal overflow.

## Version 1.36 / 1.37 — board a little smaller

- The compact rules in 1.35 freed ~16px, which ate the reduction on short windows; those now use
  0.85 (1.36).
- Final size: 0.8 of the available box, 0.75 on short windows (1.37). 1366x600 -> 228px board,
  1920x1080 -> 448px.

## Version 1.38 — folder cleanup

- Removed the duplicate root folders `avatars/`, `css/`, `img/`, `js/` (old copies from before
  the `assets/` restructure; nothing referenced them) and the stale tracked `socialpause/`
  folder in git. Redirect stubs (`about.html`, `chat.html`, ... and `index/`) are kept on purpose.

## Version 1.40 — chessboard uses the whole available space

One sizing strategy: `fitBoard()` is the only thing that sets the board width; CSS only
supplies a same-shaped fallback before the script runs.

- Removed the artificial 0.8 / 0.75 shrink in `fitBoard()` — the board is now the largest
  square that fits: `min(container width, container height)`.
- Raised the caps that were clipping the column: `.chess-stage` 560 -> 760,
  `#chess-game .chess-stage` 560 -> 760, `#chess-game .chess-board` max-width 560 -> 760,
  and `body.chess-playing .chess-shell` 820 (the lobby keeps its 620px column).
- Stacked (phone/tablet) layout: the height limit is now measured from the real siblings
  (player rows, controls, moves, gaps) instead of a fixed `innerHeight - 280` guess, so the
  board is as large as the screen allows and the page still does not scroll.
- Verified at 1920x1080, 1366x768, 1280x720, 1024x768, 768x1024, 390x844: squares equal
  (1:1), board centred in the column, controls and move list visible, no horizontal
  overflow, no vertical scroll. A move (e4) and the bot reply still work.

## Version 1.41 — dark-mode badge, mobile settings, case-insensitive profiles, admin directory

- **Hero badge in dark mode**: `html[data-season="winter"] .hero-badge` had a hard-coded light-blue
  background, so the cream text vanished on it in dark theme. Added a dark-winter override
  (`#16222f` / `#27384a`).
- **Settings on phones**: the restore-code row (input + Restore button) overflowed the card and
  made the page 23px wider than the screen. On <= 700px the settings rows now wrap: the label
  block takes the full width, the control sits below it, and `.code-in` stretches to 100%.
  Also the sticky section nav no longer lets content show through its faded bottom.
- **`/<username>` profiles**: `findUserByUsername()` lower-cased the query but usernames were
  stored exactly as typed, so any account with a capital letter ("Priya") could not be found —
  only the all-lowercase admin link worked. Usernames are now stored lower-case at setup, and
  the lookup tries the name as typed and then its lower-case form.
- **Admin directory**: every signed-in visit writes a small `directory/{uid}` row (email, handle,
  name, joined, last seen, days active). Only the admin account can read it
  (`request.auth.token.email == 'mohakchoubey1@gmail.com'` in firestore.rules); a user can write
  only their own row and the email must be their own. It is deleted with the account.
  The dashboard itself is a separate file and is NOT part of this zip.
- Privacy Policy and About now list the email directory row and the activity days.

**After deploying: publish `firestore.rules` again** (it has the new `directory` block).
