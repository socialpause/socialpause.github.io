// Chat workspace — encrypted conversation, typing indicator, 24h expiry, limits.

import { state, authReady, esc, avatarUrl, toast, ROOT } from "./shell.js";
import {
  fs, getMyProfile, getFriends, getLocalPrivateKey, ensureIdentity
} from "./firebase.js";
import { deriveSharedKey, encryptText, decryptText, chatIdFor } from "./crypto.js";
import { idbPut, idbGet } from "./idb.js";
import { APP_CONFIG } from "./config.js";

const $ = (id) => document.getElementById(id);

const MAX_CHARS = APP_CONFIG.messageMaxChars;
const MAX_WORDS = APP_CONFIG.messageMaxWords;
const RATE_MAX = APP_CONFIG.rateLimitPerMinute;
const TTL_MS = APP_CONFIG.messageTtlHours * 3600 * 1000;

// Words blocked by the client-side filter before encryption.
const BLOCKED = ["fuck", "shit", "bitch", "asshole", "bastard", "cunt", "dick", "piss", "slut", "whore", "nigger", "faggot", "rape"];

const myUid = () => state.user?.uid || "";
const params = new URLSearchParams(location.search);
let peerUid = params.get("u") || "";

let peer = null;
let sharedKey = null;
let chatId = null;
let myPrivateJwk = null;
let unsubMessages = null;
let unsubTyping = null;
let typingTimer = null;
let lastTypingWrite = 0;
let messages = [];

// ---------- helpers --------------------------------------------------------
function wordCount(text) {
  return text.trim() ? text.trim().split(/\s+/).length : 0;
}

function containsBlocked(text) {
  const words = text.toLowerCase().match(/[a-z]+/g) || [];
  return words.some((w) => BLOCKED.includes(w));
}

function rateTimestamps() {
  try { return JSON.parse(localStorage.getItem("sp-rl-" + myUid()) || "[]"); }
  catch (e) { return []; }
}

function rateBlocked() {
  const now = Date.now();
  const recent = rateTimestamps().filter((t) => now - t < 60000);
  if (recent.length >= RATE_MAX) {
    const wait = Math.ceil((60000 - (now - recent[0])) / 1000);
    return wait;
  }
  return 0;
}

function recordSend() {
  const now = Date.now();
  const recent = rateTimestamps().filter((t) => now - t < 60000);
  recent.push(now);
  try { localStorage.setItem("sp-rl-" + myUid(), JSON.stringify(recent)); } catch (e) { /* ignore */ }
}

function updateRateStatus() {
  const el = $("rate-status");
  if (!el) return;
  const wait = rateBlocked();
  el.textContent = wait ? `Slow down — try again in ${wait}s` : `${RATE_MAX - rateTimestamps().filter((t) => Date.now() - t < 60000).length} messages left this minute`;
  el.classList.toggle("over", !!wait);
}

function updateCounter() {
  const input = $("msg-input");
  const text = input.value;
  const chars = text.length;
  const words = wordCount(text);
  const el = $("counter");
  el.textContent = `${chars} / ${MAX_CHARS} characters · ${words} / ${MAX_WORDS} words`;
  el.classList.toggle("over", chars > MAX_CHARS || words > MAX_WORDS);
  input.style.height = "auto";
  input.style.height = Math.min(input.scrollHeight, 150) + "px";
}

function expiryLabel(expiresAtMs) {
  const left = expiresAtMs - Date.now();
  if (left <= 0) return "expired";
  const h = Math.floor(left / 3600000);
  const m = Math.floor((left % 3600000) / 60000);
  return h > 0 ? `deletes in ${h}h ${m}m` : `deletes in ${m}m`;
}

function dayLabel(ms) {
  const d = new Date(ms);
  const today = new Date();
  const yesterday = new Date(Date.now() - 86400000);
  if (d.toDateString() === today.toDateString()) return "Today";
  if (d.toDateString() === yesterday.toDateString()) return "Yesterday";
  return d.toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" });
}

function timeLabel(ms) {
  return new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

// ---------- people list ----------------------------------------------------
async function renderPeople(filter = "") {
  const box = $("people-list");
  const f = filter.trim().toLowerCase();
  const rows = [];

  if (APP_CONFIG.authorUid && APP_CONFIG.authorUid !== myUid()) {
    const author = await getMyProfile(APP_CONFIG.authorUid).catch(() => null);
    if (author) rows.push(personLink(author, "Pinned · Message the Author", true));
  }

  try {
    const ids = await getFriends(myUid());
    const profiles = (await Promise.all(ids.map((id) => getMyProfile(id).catch(() => null)))).filter(Boolean);
    profiles.sort((a, b) => (a.displayName || "").localeCompare(b.displayName || ""));
    for (const u of profiles) {
      if (f && !(u.displayName || "").toLowerCase().includes(f) && !(u.username || "").toLowerCase().includes(f)) continue;
      rows.push(personLink(u, "@" + u.username, u.uid === peerUid));
    }
  } catch (e) {
    rows.push('<div class="side-empty">Could not load friends.</div>');
  }

  box.innerHTML = rows.length ? rows.join("") : '<div class="side-empty">No friends yet. Find people with the search bar, open their profile and add them.</div>';
}

function personLink(u, sub, active) {
  return `<a class="person-row" href="${ROOT}chat/?u=${encodeURIComponent(u.uid)}" style="${active ? "background:var(--accent-soft)" : ""}">
      <img class="avatar avatar-36" src="${avatarUrl(u.avatar)}" alt="">
      <span class="pr-text"><span class="pr-name">${esc(u.displayName)}</span><br><span class="pr-sub">${esc(sub)}</span></span>
    </a>`;
}

// ---------- rendering ------------------------------------------------------
const seenMsgIds = new Set();

function renderMessages() {
  const body = $("chat-body");
  if (!messages.length) {
    body.innerHTML = `<div class="msg-empty">No messages yet. Say hi — it will be encrypted before it leaves your browser.</div>`;
    return;
  }
  let lastDay = "";
  body.innerHTML = messages.map((m) => {
    const mine = m.senderId === myUid();
    const fresh = !seenMsgIds.has(m.id);
    seenMsgIds.add(m.id);

    const day = new Date(m.createdAt).toDateString();
    let divider = "";
    if (day !== lastDay) { divider = `<div class="chat-day">${dayLabel(m.createdAt)}</div>`; lastDay = day; }

    return `${divider}<div class="msg ${mine ? "mine" : ""} ${fresh ? "msg-new" : ""}" data-exp="${m.expiresAt || 0}">
      ${esc(m.text)}
      <span class="msg-meta">${timeLabel(m.createdAt)} · <span class="msg-exp">${expiryLabel(m.expiresAt)}</span></span>
    </div>`;
  }).join("");
  body.scrollTo({ top: body.scrollHeight, behavior: "smooth" });
}

function tickExpiry() {
  document.querySelectorAll(".msg[data-exp]").forEach((el) => {
    const exp = Number(el.dataset.exp);
    const span = el.querySelector(".msg-exp");
    if (span && exp) span.textContent = expiryLabel(exp);
  });
  updateRateStatus();
}

// ---------- conversation ---------------------------------------------------
async function openChat(uid) {
  if (!uid || uid === myUid()) return;

  if (unsubMessages) { unsubMessages(); unsubMessages = null; }
  if (unsubTyping) { unsubTyping(); unsubTyping = null; }

  peer = await getMyProfile(uid).catch(() => null);
  if (!peer) {
    $("chat-head").innerHTML = `<div class="ch-name muted">User not found</div>`;
    $("chat-body").innerHTML = `<div class="msg-empty">This account does not exist or has no profile.</div>`;
    $("chat-composer").hidden = true;
    return;
  }
  if (!peer.publicKey) {
    $("chat-head").innerHTML = `<div class="ch-name">${esc(peer.displayName)}</div>`;
    $("chat-body").innerHTML = `<div class="msg-empty">${esc(peer.displayName)} has not set up encryption keys yet, so you cannot message them.</div>`;
    $("chat-composer").hidden = true;
    return;
  }

  chatId = chatIdFor(myUid(), uid);
  seenMsgIds.clear();
  $("chat-head").innerHTML = `
    <img class="avatar avatar-36" src="${avatarUrl(peer.avatar)}" alt="">
    <div>
      <div class="ch-name">${esc(peer.displayName)}</div>
      <div class="ch-sub" id="ch-sub">@${esc(peer.username)}</div>
    </div>
    <div class="ch-actions">
      <a class="btn btn-sm" href="${ROOT}profile.html?u=${encodeURIComponent(peer.uid)}">Profile</a>
    </div>`;
  $("chat-composer").hidden = false;

  try {
    sharedKey = await deriveSharedKey(myPrivateJwk, peer.publicKey);
  } catch (e) {
    console.error(e);
    $("chat-body").innerHTML = `<div class="msg-empty">Could not set up encryption with this user.</div>`;
    $("chat-composer").hidden = true;
    return;
  }

  $("chat-body").innerHTML = `<div class="msg-empty">Loading messages…</div>`;

  const q = fs.query(
    fs.collection("chats", chatId, "messages"),
    fs.orderBy("createdAt", "desc"),
    fs.limit(100)
  );

  unsubMessages = fs.onSnapshot(q, async (snap) => {
    const now = Date.now();
    const items = [];
    for (const d of snap.docs) {
      const data = d.data();
      const expiresAt = data.expiresAt?.toMillis?.() ?? 0;
      if (expiresAt && expiresAt < now) continue;

      const cached = await idbGet("messages", d.id);
      let text = cached?.text;
      if (text == null) {
        try {
          text = await decryptText(sharedKey, JSON.parse(data.payload));
        } catch (e) {
          text = "⚠ This message could not be decrypted — it was encrypted with a different key.";
        }
        await idbPut("messages", {
          id: d.id,
          chatId,
          senderId: data.senderId,
          text,
          createdAt: data.createdAt?.toMillis?.() || now,
          expiresAt
        });
      }
      items.push({
        id: d.id,
        senderId: data.senderId,
        text,
        createdAt: data.createdAt?.toMillis?.() || now,
        expiresAt
      });
    }
    items.sort((a, b) => a.createdAt - b.createdAt);
    messages = items;
    renderMessages();
  }, (err) => {
    console.error(err);
    $("chat-body").innerHTML = `<div class="msg-empty">Could not load messages: ${esc(err.message)}</div>`;
  });

  // typing indicator — the peer writes to chats/{chatId}/typing/{peerUid}
  unsubTyping = fs.onSnapshot(fs.doc("chats", chatId, "typing", uid), (snap) => {
    const sub = $("ch-sub");
    if (!sub) return;
    const at = snap.exists() ? (snap.data().at?.toMillis?.() || 0) : 0;
    if (at && Date.now() - at < 6000) {
      sub.innerHTML = 'typing<span class="typing-dots" aria-hidden="true"><i></i><i></i><i></i></span>';
      sub.classList.add("typing");
    } else {
      sub.textContent = "@" + peer.username;
      sub.classList.remove("typing");
    }
  });

  $("msg-input").focus();
}

async function sendMessage() {
  const input = $("msg-input");
  const text = input.value.trim();
  if (!text || !sharedKey || !chatId) return;

  if (text.length > MAX_CHARS) return toast(`Too long — max ${MAX_CHARS} characters.`);
  if (wordCount(text) > MAX_WORDS) return toast(`Too long — max ${MAX_WORDS} words.`);
  if (containsBlocked(text)) return toast("That message contains blocked language and was not sent.");
  const wait = rateBlocked();
  if (wait) return toast(`Rate limit: try again in ${wait}s.`);

  const btn = $("send-btn");
  btn.disabled = true;
  try {
    const payload = JSON.stringify(await encryptText(sharedKey, text));
    const now = Date.now();

    const ref = await fs.addDoc(fs.collection("chats", chatId, "messages"), {
      senderId: myUid(),
      payload,
      createdAt: fs.serverTimestamp(),
      expiresAt: fs.Timestamp.fromMillis(now + TTL_MS)
    });

    await fs.setDoc(fs.doc("chats", chatId), {
      participants: [myUid(), peerUid],
      lastMessageAt: fs.serverTimestamp()
    }, { merge: true });

    await idbPut("messages", {
      id: ref.id,
      chatId,
      senderId: myUid(),
      text,
      createdAt: now,
      expiresAt: now + TTL_MS
    });

    recordSend();
    input.value = "";
    updateCounter();
    updateRateStatus();
    clearTyping();
  } catch (e) {
    console.error(e);
    toast("Message not sent: " + (e.message || e.code || e));
  } finally {
    btn.disabled = false;
    input.focus();
  }
}

async function writeTyping() {
  if (!chatId) return;
  const now = Date.now();
  if (now - lastTypingWrite < 2000) return;
  lastTypingWrite = now;
  try {
    await fs.setDoc(fs.doc("chats", chatId, "typing", myUid()), { at: fs.serverTimestamp() });
  } catch (e) { /* typing is best-effort */ }
}

function clearTyping() {
  clearTimeout(typingTimer);
  if (!chatId) return;
  fs.setDoc(fs.doc("chats", chatId, "typing", myUid()), { at: null }).catch(() => {});
}

// ---------- boot -----------------------------------------------------------
async function boot() {
  const st = await authReady();
  if (!st.ready) return;

  if (!st.user) {
    $("chat-gate").classList.remove("hidden");
    return;
  }
  if (!st.profile) { location.href = "setup.html"; return; }

  $("chat-layout").classList.remove("hidden");

  myPrivateJwk = await getLocalPrivateKey(myUid());
  if (!myPrivateJwk) {
    myPrivateJwk = await ensureIdentity(myUid(), st.profile);
    toast("New encryption key created on this device.");
  }

  $("people-search").addEventListener("input", (e) => renderPeople(e.target.value));
  renderPeople();

  $("msg-input").addEventListener("input", () => {
    updateCounter();
    writeTyping();
    clearTimeout(typingTimer);
    typingTimer = setTimeout(clearTyping, 3000);
  });
  $("msg-input").addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendMessage(); }
  });
  $("send-btn").addEventListener("click", sendMessage);

  updateCounter();
  updateRateStatus();
  setInterval(tickExpiry, 30000);

  if (peerUid) openChat(peerUid);
}

boot();
