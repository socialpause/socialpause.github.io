// Device list — which browsers are signed in to your account.
// Each browser writes one small document under users/<uid>/devices/<deviceId>.
// It is only a label (browser, OS, last seen) — no location, no IP, no fingerprint.

import { fs } from "./firebase.js";

const ID_KEY = "sp-device";

export function deviceId() {
  let id = null;
  try { id = localStorage.getItem(ID_KEY); } catch (e) { /* ignore */ }
  if (!id) {
    id = "d" + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
    try { localStorage.setItem(ID_KEY, id); } catch (e) { /* ignore */ }
  }
  return id;
}

export function describeDevice() {
  const ua = navigator.userAgent || "";
  const browser =
    /Edg\//.test(ua) ? "Edge" :
    /OPR\//.test(ua) ? "Opera" :
    /Chrome\//.test(ua) ? "Chrome" :
    /Firefox\//.test(ua) ? "Firefox" :
    /Safari\//.test(ua) ? "Safari" : "Browser";
  const os =
    /Windows/.test(ua) ? "Windows" :
    /Android/.test(ua) ? "Android" :
    /iPhone|iPad|iPod/.test(ua) ? "iOS" :
    /Mac OS X/.test(ua) ? "macOS" :
    /Linux/.test(ua) ? "Linux" : "Unknown OS";
  return { browser, os, label: `${browser} on ${os}` };
}

/** Called on every page load while signed in — cheap merge write. */
export async function registerDevice(uid) {
  const id = deviceId();
  const d = describeDevice();
  try {
    await fs.setDoc(fs.doc("users", uid, "devices", id), {
      label: d.label,
      browser: d.browser,
      os: d.os,
      lastSeen: fs.serverTimestamp()
    }, { merge: true });
  } catch (e) { /* the device list is a convenience, never block the app on it */ }
}

export async function listDevices(uid) {
  try {
    const snap = await fs.getDocs(fs.collection("users", uid, "devices"));
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        label: data.label || "Unknown browser",
        lastSeen: data.lastSeen?.toMillis?.() || 0,
        thisOne: d.id === deviceId()
      };
    }).sort((a, b) => (b.thisOne ? 1 : 0) - (a.thisOne ? 1 : 0) || b.lastSeen - a.lastSeen);
  } catch (e) {
    return [];
  }
}

export async function forgetDevice(uid, id) {
  await fs.deleteDoc(fs.doc("users", uid, "devices", id));
}
