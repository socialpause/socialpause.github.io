// ---------------------------------------------------------------------------
// socialpause — background push (Firebase Cloud Messaging)
//
// Two halves:
//   1. this browser gets an FCM token and saves it on its own device doc
//      (users/<uid>/devices/<deviceId>.fcmToken)
//   2. when you send a message, the browser asks your Cloudflare Worker
//      (push-worker/worker.js) to push "new message" to the other person's
//      devices — the worker never sees the message, it is encrypted
//
// Nothing here runs until PUSH_CONFIG.vapidKey and PUSH_CONFIG.sendUrl are set
// in config.js. Until then the app behaves exactly as it does today.
// ---------------------------------------------------------------------------

import { PUSH_CONFIG } from "./config.js";
import { fb, fs } from "./firebase.js";
import { deviceId } from "./devices.js";

const SDK = "https://www.gstatic.com/firebasejs/11.0.0/";
// FCM needs its worker at the site root, but the app shell worker already owns
// "/" — so the messaging worker gets its own narrow scope instead.
const MESSAGING_SW = "/firebase-messaging-sw.js";
const MESSAGING_SCOPE = "/firebase-cloud-messaging-push-scope";

let messaging = null;

/** Both the VAPID key and the worker URL must be filled in. */
export function pushConfigured() {
  return !!(PUSH_CONFIG.vapidKey && PUSH_CONFIG.sendUrl);
}

export function pushSupported() {
  return pushConfigured()
    && "serviceWorker" in navigator
    && "PushManager" in window
    && "Notification" in window;
}

async function messagingInstance() {
  if (messaging) return messaging;
  const mod = await import(SDK + "firebase-messaging.js");
  messaging = { mod, inst: mod.getMessaging(fb.app) };
  return messaging;
}

async function messagingSw() {
  const scope = new URL(MESSAGING_SCOPE, location.origin + "/").href;
  const hit = await navigator.serviceWorker.getRegistration(scope);
  const reg = hit || await navigator.serviceWorker.register(MESSAGING_SW, { scope });
  // getToken needs an ACTIVE worker — wait for the first install to finish
  if (!reg.active) {
    const w = reg.installing || reg.waiting;
    if (w) await new Promise((resolve) => {
      const done = () => { if (w.state === "activated" || w.state === "redundant") resolve(); };
      w.addEventListener("statechange", done);
      done();
      setTimeout(resolve, 4000);
    });
  }
  return reg;
}

/** Ask FCM for this browser's token and store it on the device doc. */
export async function registerPush(uid) {
  if (!pushSupported() || !uid || !fb.ready) return null;
  if (Notification.permission !== "granted") return null;
  // the Settings switch is the source of truth — off means no token at all
  try { if (localStorage.getItem("sp-notify") !== "on") return null; } catch (e) { return null; }
  try {
    const reg = await messagingSw();
    const { mod, inst } = await messagingInstance();
    const token = await mod.getToken(inst, {
      vapidKey: PUSH_CONFIG.vapidKey,
      serviceWorkerRegistration: reg
    });
    if (!token) return null;
    await fs.setDoc(fs.doc("users", uid, "devices", deviceId()), {
      fcmToken: token,
      fcmAt: fs.serverTimestamp()
    }, { merge: true });
    return token;
  } catch (e) {
    // A browser without push (or a blocked permission) is not an error state
    console.warn("push registration skipped:", e && (e.code || e.message || e));
    return null;
  }
}

/** Notifications switched off: drop this browser's token. */
export async function unregisterPush(uid) {
  if (!uid) return;
  try {
    if (messaging) await messaging.mod.deleteToken(messaging.inst).catch(() => {});
  } catch (e) { /* ignore */ }
  try {
    await fs.setDoc(fs.doc("users", uid, "devices", deviceId()), {
      fcmToken: null,
      fcmAt: null
    }, { merge: true });
  } catch (e) { /* ignore */ }
}

/**
 * Ask the worker to push "new message" to the other person's devices.
 * Best effort: the message itself is already saved, so a failure here is silent.
 */
export async function notifyPeer(toUid) {
  if (!pushConfigured() || !toUid) return;
  try {
    const user = fb.auth && fb.auth.currentUser;
    if (!user) return;
    const token = await user.getIdToken();
    await fetch(PUSH_CONFIG.sendUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
      body: JSON.stringify({ toUid }),
      keepalive: true
    });
  } catch (e) { /* ignore */ }
}
