// ---------------------------------------------------------------------------
// socialpause — Firebase layer
// Loads the modular SDK from the CDN on demand, so pages still render
// (with a "configure me" notice) before config.js is filled in.
// ---------------------------------------------------------------------------

import { firebaseConfig, isConfigured, APP_CONFIG } from "./config.js";
import { generateIdentity } from "./crypto.js";
import { metaSet, metaGet } from "./idb.js";

const SDK = "https://www.gstatic.com/firebasejs/11.0.0/";

export const fb = {
  ready: false,
  app: null,
  auth: null,
  db: null,
  authMod: null,
  fsMod: null
};

let initPromise = null;

export function initFirebase() {
  if (initPromise) return initPromise;
  initPromise = (async () => {
    if (!isConfigured()) return null;
    const [appMod, authMod, fsMod] = await Promise.all([
      import(SDK + "firebase-app.js"),
      import(SDK + "firebase-auth.js"),
      import(SDK + "firebase-firestore.js")
    ]);
    fb.app = appMod.initializeApp(firebaseConfig);
    fb.auth = authMod.getAuth(fb.app);
    fb.db = fsMod.getFirestore(fb.app);
    fb.authMod = authMod;
    fb.fsMod = fsMod;
    fb.ready = true;
    return fb;
  })();
  return initPromise;
}

/** Resolve with the signed-in user, or null. Waits for the first auth event. */
export function waitAuth() {
  return new Promise((resolve) => {
    if (!fb.auth) return resolve(null);
    const unsub = fb.authMod.onAuthStateChanged(
      fb.auth,
      (user) => { unsub(); resolve(user || null); },
      () => { unsub(); resolve(null); }
    );
  });
}

export function onAuthChange(cb) {
  if (!fb.auth) return () => {};
  return fb.authMod.onAuthStateChanged(fb.auth, cb);
}

// Popup errors that mean "try the redirect flow instead".
const POPUP_FALLBACK = new Set([
  "auth/popup-blocked",
  "auth/operation-not-supported-in-this-environment",
  "auth/web-storage-unsupported"
]);

export async function signInWithGoogle() {
  const provider = new fb.authMod.GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  try {
    const cred = await fb.authMod.signInWithPopup(fb.auth, provider);
    return cred.user;
  } catch (e) {
    if (POPUP_FALLBACK.has(e.code)) {
      // Full-page redirect; onAuthStateChanged picks the user up on return.
      await fb.authMod.signInWithRedirect(fb.auth, provider);
      return null;
    }
    throw e;
  }
}

/**
 * Delete the signed-in user's account.
 * The verification step is Google itself: reauthenticateWithPopup makes the person
 * prove they control the Google account that owns this profile, before anything is deleted.
 */
export async function deleteMyAccount(uid) {
  const provider = new fb.authMod.GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "consent" });
  await fb.authMod.reauthenticateWithPopup(fb.auth.currentUser, provider);

  // messages this user sent, plus the chat records they belong to
  const chats = await fs.getDocs(fs.query(
    fs.collection("chats"),
    fs.where("participants", "array-contains", uid)
  ));
  for (const chat of chats.docs) {
    const msgs = await fs.getDocs(fs.collection("chats", chat.id, "messages"));
    for (const m of msgs.docs) {
      if (m.data().senderId === uid) {
        await fs.deleteDoc(fs.doc("chats", chat.id, "messages", m.id));
      }
    }
    await fs.deleteDoc(fs.doc("chats", chat.id));
  }

  // friend list
  const friends = await fs.getDocs(fs.collection("users", uid, "friends"));
  for (const f of friends.docs) {
    await fs.deleteDoc(fs.doc("users", uid, "friends", f.id));
  }

  // profile
  await fs.deleteDoc(fs.doc("users", uid));

  // the Google account link itself
  await fb.authMod.deleteUser(fb.auth.currentUser);
}

/** Surfaces an error left behind by the redirect flow, if any. */
export async function checkRedirectError() {
  if (!fb.authMod || typeof fb.authMod.getRedirectResult !== "function") return null;
  try {
    await fb.authMod.getRedirectResult(fb.auth);
    return null;
  } catch (e) {
    // Only real auth errors are worth showing; anything else is noise.
    return e && typeof e.code === "string" && e.code.startsWith("auth/") ? e : null;
  }
}

/** Turn a Firebase auth error code into something a human can act on. */
export function signInErrorHelp(err) {
  const code = (err && err.code) || "unknown";
  const host = location.hostname || "this domain";
  const table = {
    "auth/unauthorized-domain":
      `This domain (${host}) is not on the Firebase authorized list. Open Firebase Console → Authentication → Settings → Authorized domains → Add domain, and add "${host}".`,
    "auth/operation-not-allowed":
      "Google sign-in is not enabled for this project. Firebase Console → Authentication → Sign-in method → Google → Enable, then try again.",
    "auth/configuration-not-found":
      "Google sign-in is not set up yet. Firebase Console → Authentication → Sign-in method → Google → Enable, then try again.",
    "auth/app-not-authorized":
      `This app's domain (${host}) is not authorized for the Firebase project. Add it under Authentication → Settings → Authorized domains.`,
    "auth/invalid-api-key":
      "The API key in assets/js/config.js is not valid for this Firebase project.",
    "auth/popup-blocked":
      "The browser blocked the sign-in popup. Allow popups for this site and try again.",
    "auth/popup-closed-by-user":
      "The sign-in window closed before you finished.",
    "auth/cancelled-popup-request":
      "Another sign-in window was already open.",
    "auth/network-request-failed":
      "Could not reach Firebase. Check your internet connection and try again.",
    "auth/internal-error":
      "Firebase returned an internal error. Check that Google sign-in is enabled and that this domain is authorized.",
    "auth/account-exists-with-different-credential":
      "An account already exists with this email using a different sign-in method."
  };
  return { code, message: table[code] || "Sign-in failed. Error code: " + code };
}

export async function signOutUser() {
  if (fb.auth) await fb.authMod.signOut(fb.auth);
}

// --- Firestore shortcuts ---------------------------------------------------
export const fs = {
  doc: (...a) => fb.fsMod.doc(fb.db, ...a),
  collection: (...a) => fb.fsMod.collection(fb.db, ...a),
  getDoc: (ref) => fb.fsMod.getDoc(ref),
  setDoc: (ref, data, opts) => fb.fsMod.setDoc(ref, data, opts),
  updateDoc: (ref, data) => fb.fsMod.updateDoc(ref, data),
  addDoc: (ref, data) => fb.fsMod.addDoc(ref, data),
  deleteDoc: (ref) => fb.fsMod.deleteDoc(ref),
  getDocs: (q) => fb.fsMod.getDocs(q),
  onSnapshot: (ref, cb) => fb.fsMod.onSnapshot(ref, cb),
  query: (...a) => fb.fsMod.query(...a),
  where: (...a) => fb.fsMod.where(...a),
  orderBy: (...a) => fb.fsMod.orderBy(...a),
  limit: (n) => fb.fsMod.limit(n),
  serverTimestamp: () => fb.fsMod.serverTimestamp(),
  get Timestamp() { return fb.fsMod.Timestamp; },
  deleteField: () => fb.fsMod.deleteField()
};

// --- users -----------------------------------------------------------------
export async function getUserDoc(uid) {
  const snap = await fs.getDoc(fs.doc("users", uid));
  return snap.exists() ? { uid, ...snap.data() } : null;
}

export async function getMyProfile(uid) {
  return getUserDoc(uid);
}

/**
 * Make sure this browser holds a private key and that the user's public key
 * is published on their profile. Returns the private JWK.
 */
export async function ensureIdentity(uid, profile) {
  const key = "privkey:" + uid;
  let privateJwk = await metaGet(key);
  if (privateJwk && profile && profile.publicKey) return privateJwk;

  if (!privateJwk) {
    const id = await generateIdentity();
    privateJwk = id.privateJwk;
    await metaSet(key, privateJwk);
    if (profile && !profile.publicKey) {
      await fs.updateDoc(fs.doc("users", uid), { publicKey: id.publicJwk });
      profile.publicKey = id.publicJwk;
    } else if (profile && profile.publicKey) {
      // We have no private key for an existing published key: keep local key and re-publish.
      await fs.updateDoc(fs.doc("users", uid), { publicKey: id.publicJwk });
      profile.publicKey = id.publicJwk;
    }
  } else if (profile && !profile.publicKey) {
    // restore: re-publish the public part of our saved key
    const pub = publicPartOf(privateJwk);
    await fs.updateDoc(fs.doc("users", uid), { publicKey: pub });
    profile.publicKey = pub;
  }
  return privateJwk;
}

export function publicPartOf(privateJwk) {
  return { kty: privateJwk.kty, crv: privateJwk.crv, x: privateJwk.x, y: privateJwk.y };
}

export async function getLocalPrivateKey(uid) {
  return metaGet("privkey:" + uid);
}

export async function saveLocalPrivateKey(uid, privateJwk) {
  return metaSet("privkey:" + uid, privateJwk);
}

// --- friends: requests first, then friends --------------------------------
export async function getFriends(uid) {
  const snap = await fs.getDocs(fs.collection("users", uid, "friends"));
  return snap.docs.map((d) => d.id);
}

export async function isFriend(uid, otherUid) {
  const snap = await fs.getDoc(fs.doc("users", uid, "friends", otherUid));
  return snap.exists();
}

/** Send a friend request. It lands in the other person's inbox, not in their friend list. */
export async function sendFriendRequest(fromUid, toUid) {
  await fs.setDoc(fs.doc("users", toUid, "requests", fromUid), {
    from: fromUid,
    createdAt: fs.serverTimestamp()
  });
  // remember who we asked, so the sidebar can show "waiting" + a cancel button.
  // Requests live in the other person's inbox, so there is no query for our own outgoing ones.
  try {
    const list = JSON.parse(localStorage.getItem("sp-outgoing") || "[]");
    if (!list.includes(toUid)) {
      list.push(toUid);
      localStorage.setItem("sp-outgoing", JSON.stringify(list));
    }
  } catch (e) { /* ignore */ }
}

export async function getIncomingRequests(uid) {
  const snap = await fs.getDocs(fs.collection("users", uid, "requests"));
  return snap.docs.map((d) => ({ from: d.id, ...d.data() }));
}

/** Has this user already sent a request to the other person? */
export async function hasSentRequest(uid, toUid) {
  const snap = await fs.getDoc(fs.doc("users", toUid, "requests", uid));
  return snap.exists();
}

export async function cancelFriendRequest(uid, toUid) {
  await fs.deleteDoc(fs.doc("users", toUid, "requests", uid));
}

/** Accept: both people become friends, and the request disappears. */
export async function acceptFriendRequest(uid, fromUid) {
  try {
    // our side of the friendship
    await fs.setDoc(fs.doc("users", uid, "friends", fromUid), { createdAt: fs.serverTimestamp() });
    // their side — allowed by the rules only while their request is in our inbox
    await fs.setDoc(fs.doc("users", fromUid, "friends", uid), { createdAt: fs.serverTimestamp() });
    // the request is answered, so it goes away
    await fs.deleteDoc(fs.doc("users", uid, "requests", fromUid));
  } catch (e) {
    if (e && (e.code === "permission-denied" || /permission/i.test(String(e.message || "")))) {
      throw new Error("Firestore blocked the write — publish the latest firestore.rules (Firebase console → Firestore → Rules → Publish).");
    }
    throw e;
  }
}

export async function declineFriendRequest(uid, fromUid) {
  await fs.deleteDoc(fs.doc("users", uid, "requests", fromUid));
}

/** Remove a friend from both sides. */
export async function removeFriend(uid, otherUid) {
  await fs.deleteDoc(fs.doc("users", uid, "friends", otherUid));
  await fs.deleteDoc(fs.doc("users", otherUid, "friends", uid)).catch(() => {});
}

/** Look a user up by @username. Returns the profile or null. */
export async function findUserByUsername(username) {
  const handle = String(username || "").replace(/^@/, "").toLowerCase();
  if (!handle) return null;
  const snap = await fs.getDocs(fs.query(
    fs.collection("users"),
    fs.where("username", "==", handle),
    fs.limit(1)
  ));
  if (snap.empty) return null;
  const d = snap.docs[0];
  return { uid: d.id, ...d.data() };
}

// --- user search -----------------------------------------------------------
export async function searchUsers(term) {
  const t = term.trim().toLowerCase().replace(/^@/, "");
  if (!t) return [];
  const snap = await fs.getDocs(fs.query(fs.collection("users"), fs.limit(300)));
  const out = [];
  snap.forEach((d) => {
    const u = { uid: d.id, ...d.data() };
    const name = (u.displayName || "").toLowerCase();
    const handle = (u.username || "").toLowerCase();
    if (handle.includes(t) || name.includes(t)) out.push(u);
  });
  out.sort((a, b) => (a.username || "").localeCompare(b.username || ""));
  return out.slice(0, 20);
}

/** A few other people to show on the explore page (no friends, no self). */
export async function getSuggestedPeople(uid, excludeIds = [], limit = 24) {
  const snap = await fs.getDocs(fs.query(fs.collection("users"), fs.limit(60)));
  const skip = new Set([uid, ...excludeIds]);
  const out = [];
  snap.forEach((d) => {
    if (skip.has(d.id)) return;
    const u = { uid: d.id, ...d.data() };
    if (u.username) out.push(u);
  });
  // shuffle so the grid is not always the same order
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out.slice(0, limit);
}
