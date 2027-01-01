// ---------------------------------------------------------------------------
// socialpause — configuration
// Firebase project: socialpause-c394a
// ---------------------------------------------------------------------------

export const firebaseConfig = {
  apiKey: "AIzaSyCnOYKN-SkDX1x4STCV7S0JcrGVfqgBTrY",
  authDomain: "socialpause-c394a.firebaseapp.com",
  projectId: "socialpause-c394a",
  storageBucket: "socialpause-c394a.firebasestorage.app",
  messagingSenderId: "539589360362",
  appId: "1:539589360362:web:a2ce8e1d64239cff083593",
  // Only used if you ever add Firebase Analytics — the app loads no analytics SDK.
  measurementId: "G-GYQZG7GBFV"
};

export const APP_CONFIG = {
  appName: "socialpause",
  // The admin / author account. The footer "Admin" link and the pinned chat use this @username.
  authorUsername: "mohak",
  // Optional: set the UID directly to skip the username lookup.
  authorUid: "",
  // Public repo shown by the "</> View Source Code" footer button.
  repoUrl: "https://github.com/socialpause/socialpause.github.io",
  // Public site URL — used by sitemap.xml, robots.txt and the canonical/OG tags in every page.
  siteUrl: "https://socialpause.github.io/",
  // Free IP lookup used for coarse "nearby" suggestions (no raw IP is stored).
  ipLookupUrl: "https://ipapi.co/json/",
  // Message limits
  messageMaxChars: 1000,
  messageMaxWords: 200,
  rateLimitPerMinute: 10,
  messageTtlHours: 24,
  // Public version shown in the footer.
  version: "1.42",
  // Internal build stamp — used to version asset URLs (?v=) so browsers pick up new files.
  build: "2027.01.02.1"
};

// Background push (Firebase Cloud Messaging). Both values must be filled in for
// push to run — with either one empty, the app sends nothing and shows nothing.
//   vapidKey: Firebase Console -> Project settings -> Cloud Messaging ->
//             Web Push certificates -> Generate key pair -> the "key=" string
//   sendUrl:  the URL of the Cloudflare Worker in push-worker/ (see PUSH-SETUP.md)
export const PUSH_CONFIG = {
  vapidKey: "BPQ_KvX7kYNC0G9abT3R41w74kVphk8UH6pJHDgwFZkGlUQX_qeyBRPohGmaiJIBhDtMf6nU1ahwfTrnDZDBWa4",
  sendUrl: "socialpause-push.mohakchoubey.workers.dev"
};

export function isConfigured() {
  return !firebaseConfig.apiKey.startsWith("YOUR_") && !firebaseConfig.projectId.startsWith("your-");
}
