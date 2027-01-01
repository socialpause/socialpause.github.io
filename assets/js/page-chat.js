// Chat workspace — encrypted conversation, typing indicator, 24h expiry, limits.

import { state, authReady, esc, avatarUrl, toast, ROOT } from "./shell.js";
import {
  fs, getMyProfile, getFriends, getLocalPrivateKey, saveLocalPrivateKey, ensureIdentity,
  isFriend, sendFriendRequest, hasSentRequest
} from "./firebase.js";
import { deriveSharedKey, encryptText, decryptText, chatIdFor } from "./crypto.js";
import { idbPut, idbGet, idbDelete } from "./idb.js";
import { notifyPeer } from "./push.js";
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
let editingId = null;
let replyTo = null;   // { id, text, senderId } — the message we are answering
let firstSnapshot = true;
let peopleUnsubs = [];
let notifyOn = false;

// ---- local prefs -----------------------------------------------------------
// names you give people and chats you pinned — both live only in this browser
const NICK_KEY = "sp-nicknames";
const PIN_KEY = "sp-pins";
let nicknames = loadMap(NICK_KEY, "{}");
let pins = loadMap(PIN_KEY, "[]");

function nickOf(uid) { return nicknames[uid] || ""; }
function nameOf(u) { return nickOf(u.uid) || u.displayName; }
function setNick(uid, name) {
  const clean = String(name || "").trim().slice(0, 24);
  if (clean) nicknames[uid] = clean; else delete nicknames[uid];
  saveMap(NICK_KEY, nicknames);
}
function isPinned(uid) { return pins.includes(uid); }
function togglePin(uid) {
  if (isPinned(uid)) pins = pins.filter((x) => x !== uid);
  else pins.push(uid);
  saveMap(PIN_KEY, pins);
}

const readKey = "sp-lastread";
const muteKey = "sp-mute";

function loadMap(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key) || fallback); } catch (e) { return JSON.parse(fallback); }
}
function saveMap(key, val) {
  try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) { /* ignore */ }
}
let lastRead = loadMap(readKey, "{}");
let muted = loadMap(muteKey, "[]");

function isMuted(id) { return muted.includes(id); }
function setMuted(id, on) {
  muted = on ? [...new Set([...muted, id])] : muted.filter((x) => x !== id);
  saveMap(muteKey, muted);
}
function markRead(id) {
  lastRead[id] = Date.now();
  saveMap(readKey, lastRead);
}

function canNotify() {
  return notifyOn && "Notification" in window && Notification.permission === "granted";
}
function notify(title, body) {
  if (!canNotify()) return;
  try { new Notification(title, { body, icon: ROOT + "assets/img/logo-mark.png", tag: "socialpause" }); } catch (e) { /* ignore */ }
}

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
  const left = RATE_MAX - rateTimestamps().filter((t) => Date.now() - t < 60000).length;
  if (wait) {
    el.textContent = `Slow down — try again in ${wait}s`;
    el.classList.add("over");
    el.hidden = false;
  } else if (left <= 2) {
    el.textContent = `${left} left this minute`;
    el.classList.remove("over");
    el.hidden = false;
  } else {
    el.textContent = "";
    el.classList.remove("over");
    el.hidden = true;
  }
}

function updateCounter() {
  const input = $("msg-input");
  const text = input.value;
  const chars = text.length;
  const words = wordCount(text);
  const el = $("counter");
  el.textContent = `${chars} / ${MAX_CHARS}`;
  el.classList.toggle("over", chars > MAX_CHARS || words > MAX_WORDS);
  input.style.height = "auto";
  input.style.height = Math.min(input.scrollHeight, 120) + "px";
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
// per-friend state shown in the people list
const peopleState = new Map();   // uid -> { typing: bool, unread: number }

function stopPeopleSubs() {
  peopleUnsubs.forEach((u) => { try { u(); } catch (e) { /* ignore */ } });
  peopleUnsubs = [];
}

function subscribePeople(profiles) {
  stopPeopleSubs();
  for (const u of profiles) {
    const cid = chatIdFor(myUid(), u.uid);

    // typing…
    peopleUnsubs.push(fs.onSnapshot(fs.doc("chats", cid, "typing", u.uid), (snap) => {
      const at = snap.exists() ? (snap.data().at?.toMillis?.() || 0) : 0;
      setPeopleState(u.uid, { typing: at && Date.now() - at < 6000 });
    }, () => {}));

    // unread: watch the chat document (one tiny read) and only count messages when it is
    // newer than what we last read — this keeps the people list cheap to open
    peopleUnsubs.push(fs.onSnapshot(fs.doc("chats", cid), async (snap) => {
      const lastAt = snap.exists() ? (snap.data().lastMessageAt?.toMillis?.() || 0) : 0;
      const since = lastRead[cid] || 0;
      if (!lastAt || lastAt <= since) { setPeopleState(u.uid, { unread: 0 }); return; }
      try {
        const snapMsgs = await fs.getDocs(fs.query(
          fs.collection("chats", cid, "messages"), fs.orderBy("createdAt", "desc"), fs.limit(10)
        ));
        const now = Date.now();
        let n = 0;
        snapMsgs.forEach((d) => {
          const m = d.data();
          const exp = m.expiresAt?.toMillis?.() ?? 0;
          const created = m.createdAt?.toMillis?.() || 0;
          if (m.senderId !== myUid() && created > since && (!exp || exp > now)) n++;
        });
        setPeopleState(u.uid, { unread: n });
      } catch (e) { /* ignore */ }
    }, () => {}));
  }
}

function setPeopleState(uid, patch) {
  const cur = peopleState.get(uid) || { typing: false, unread: 0 };
  peopleState.set(uid, { ...cur, ...patch });
  updatePersonRow(uid);
}

function updatePersonRow(uid) {
  const row = document.querySelector(`.person-row[data-uid="${uid}"]`);
  if (!row) return;
  const st = peopleState.get(uid) || {};
  const sub = row.querySelector(".pr-sub");
  const badge = row.querySelector(".pr-badge");
  if (sub) {
    sub.textContent = st.typing ? "typing…" : "";
    sub.hidden = !st.typing;
    sub.classList.toggle("typing", !!st.typing);
  }
  if (badge) {
    badge.textContent = st.unread ? String(st.unread) : "";
    badge.hidden = !st.unread;
    badge.classList.toggle("muted", isMuted(chatIdFor(myUid(), uid)));
  }
}

const PEOPLE_CACHE = "sp-people";

function cachedPeople() {
  try { return JSON.parse(localStorage.getItem(PEOPLE_CACHE) || "[]"); } catch (e) { return []; }
}

async function renderPeople(filter = "") {
  const box = $("people-list");
  const f = filter.trim().toLowerCase();
  const rows = [];

  let profiles = [];
  try {
    const ids = await getFriends(myUid());
    profiles = (await Promise.all(ids.map((id) => getMyProfile(id).catch(() => null)))).filter(Boolean);
    // pinned chats first, then by name (the name you gave them counts)
    profiles.sort((a, b) => {
      const pa = isPinned(a.uid) ? 0 : 1, pb = isPinned(b.uid) ? 0 : 1;
      if (pa !== pb) return pa - pb;
      return nameOf(a).localeCompare(nameOf(b));
    });
    for (const u of profiles) {
      if (f && !(u.displayName || "").toLowerCase().includes(f) && !(u.username || "").toLowerCase().includes(f)) continue;
      rows.push(personLink(u, "@" + u.username, u.uid === peerUid));
    }
  } catch (e) {
    rows.push('<div class="side-empty">Could not load friends.</div>');
  }

  if (profiles.length) {
    try { localStorage.setItem(PEOPLE_CACHE, JSON.stringify(profiles.map((u) => ({
      uid: u.uid, username: u.username, displayName: u.displayName, avatar: u.avatar
    })))); } catch (e) { /* ignore */ }
  }

  box.innerHTML = rows.length ? rows.join("") : '<div class="side-empty">No friends yet. Find people from Search people, then add them.</div>';
  subscribePeople(profiles);
  profiles.forEach((u) => updatePersonRow(u.uid));
}

function personLink(u, sub, active) {
  const st = peopleState.get(u.uid) || {};
  const pinned = isPinned(u.uid);
  return `<div class="person-row${active ? " active" : ""}${pinned ? " pinned" : ""}" data-uid="${esc(u.uid)}">
      <a class="pr-main" href="${ROOT}chat/?u=${encodeURIComponent(u.uid)}">
        <img class="avatar avatar-40" src="${avatarUrl(u.avatar)}" alt="">
        <span class="pr-text">
          <span class="pr-name">${esc(nameOf(u))}</span>
          <span class="pr-sub" hidden></span>
        </span>
      </a>
      <button class="pr-pin-btn${pinned ? " on" : ""}" type="button" data-pin="${esc(u.uid)}" title="${pinned ? "Unpin" : "Pin to top"}" aria-label="${pinned ? "Unpin" : "Pin to top"}" aria-pressed="${pinned}">${pinned ? "📌" : "📍"}</button>
      <span class="pr-badge" ${st.unread ? "" : "hidden"}>${st.unread || ""}</span>
    </div>`;
}

// ---------- switching chats without a page load ---------------------------
let switching = false;

async function switchChat(uid) {
  if (!uid || uid === peerUid || switching) return;
  switching = true;
  try {
    peerUid = uid;
    // change the URL without a reload, so back/forward still works
    const url = new URL(location.href);
    url.searchParams.set("u", uid);
    history.pushState({ u: uid }, "", url);
    document.querySelectorAll(".person-row").forEach((r) => {
      r.classList.toggle("active", r.dataset.uid === uid);
    });
    await openChat(uid);
  } finally {
    switching = false;
  }
}

window.addEventListener("popstate", () => {
  const u = new URLSearchParams(location.search).get("u") || "";
  if (u && u !== peerUid) { peerUid = u; openChat(u); }
  else if (!u && peerUid) { closeChat(); }
});

// ---------- rendering ------------------------------------------------------
const seenMsgIds = new Set();
const purgeTried = new Set();

function renderMessages() {
  const body = $("chat-body");
  if (!messages.length) {
    body.innerHTML = `<div class="msg-empty">No messages yet. Say hi — it will be encrypted before it leaves your browser.</div>`;
    return;
  }
  let lastDay = "";
  body.innerHTML = messages.map((m, i) => {
    const mine = m.senderId === myUid();
    const fresh = !seenMsgIds.has(m.id);
    seenMsgIds.add(m.id);

    const prev = messages[i - 1];
    const next = messages[i + 1];
    const sameDay = (a, b) => a && b && new Date(a.createdAt).toDateString() === new Date(b.createdAt).toDateString();
    const groupedTop = prev && prev.senderId === m.senderId && sameDay(prev, m);
    const groupedBottom = next && next.senderId === m.senderId && sameDay(next, m);

    const day = new Date(m.createdAt).toDateString();
    let divider = "";
    if (day !== lastDay) { divider = `<div class="chat-day">${dayLabel(m.createdAt)}</div>`; lastDay = day; }

    // avatar sits next to the last bubble of a group, like a DM thread
    const avatar = (!mine && !groupedBottom)
      ? `<img class="msg-avatar avatar avatar-28" src="${avatarUrl(peer ? peer.avatar : "")}" alt="">`
      : `<span class="msg-avatar-spacer"></span>`;

    const cls = [
      "msg",
      mine ? "mine" : "theirs",
      groupedTop ? "" : "first",
      groupedBottom ? "" : "last",
      fresh ? "msg-new" : ""
    ].filter(Boolean).join(" ");

    const actions = `<div class="msg-side">
           <button class="msg-more" type="button" data-more="${esc(m.id)}" aria-label="Message options">⋯</button>
           <div class="msg-menu" data-menu="${esc(m.id)}" hidden>
             <button type="button" data-act="reply" data-id="${esc(m.id)}">Reply</button>
             ${mine ? `<button type="button" data-act="edit" data-id="${esc(m.id)}">Edit</button>
             <button type="button" data-act="unsend" data-id="${esc(m.id)}">Unsend</button>` : ""}
           </div>
         </div>`;

    const quoted = m.reply
      ? `<span class="msg-reply"><span class="mr-who">${m.reply.s === myUid() ? "You" : esc(peer ? nameOf(peer) : "them")}</span>${esc(m.reply.t)}</span>`
      : "";

    if (m.chess) {
      const accept = mine
        ? `<span class="ccm-wait">Waiting for them to accept…</span>`
        : `<a class="btn btn-sm btn-primary" href="${ROOT}chess/?room=${encodeURIComponent(m.chess)}" data-ccm-accept="${esc(m.chess)}">Accept</a>
           <button class="btn btn-sm" type="button" data-ccm-decline="${esc(m.id)}">Decline</button>`;
      return `${divider}<div class="msg-row ${mine ? "mine" : "theirs"}" data-id="${esc(m.id)}">
          ${avatar}
          <div class="chess-challenge${mine ? " mine" : ""}">
            <div class="ccm-head">
              <span class="ccm-icon" aria-hidden="true">♟</span>
              <div>
                <div class="ccm-title">Chess challenge</div>
                <div class="ccm-sub">${mine ? "Sent to " + esc(peer ? nameOf(peer) : "them") : "From " + esc(peer ? nameOf(peer) : "them")} · code <strong>${esc(m.chess)}</strong></div>
              </div>
            </div>
            <div class="ccm-actions">${accept}</div>
          </div>
        </div>`;
    }

    const meta = m.pending
      ? `<span class="msg-meta pending">Sending…</span>`
      : `<span class="msg-meta">${timeLabel(m.createdAt)}${m.editedAt ? " · edited" : ""}<span class="msg-exp" data-exp="${m.expiresAt || 0}">${expiryLabel(m.expiresAt || 0)}</span></span>`;

    return `${divider}<div class="msg-row ${mine ? "mine" : "theirs"}" data-id="${esc(m.id)}">
        ${avatar}
        ${actions}
        <div class="${cls}" data-exp="${m.expiresAt || 0}">
          ${quoted}
          <span class="msg-text">${esc(m.text)}</span>
          ${groupedBottom ? "" : meta}
        </div>
      </div>`;
  }).join("");
  body.scrollTo({ top: body.scrollHeight, behavior: "smooth" });
}

function tickExpiry() {
  updateRateStatus();
  document.querySelectorAll(".msg-exp").forEach((el) => {
    const exp = Number(el.dataset.exp || 0);
    if (exp) el.textContent = expiryLabel(exp);
  });
}

async function startFreshKey() {
  const ok = window.confirm(
    "Start with a new key on this browser?\n\n" +
    "Messages sent before today cannot be read here — but you can chat normally from now on."
  );
  if (!ok) return;
  try {
    myPrivateJwk = await ensureIdentity(myUid(), state.profile);
    toast("New key created on this browser.");
    setTimeout(() => location.reload(), 500);
  } catch (e) {
    toast("Could not create a key: " + (e.message || e.code));
  }
}

function closeChat() {
  if (unsubMessages) { unsubMessages(); unsubMessages = null; }
  if (unsubTyping) { unsubTyping(); unsubTyping = null; }
  peer = null;
  peerUid = "";
  messages = [];
  document.body.classList.remove("chat-open");
  history.pushState({}, "", location.pathname);
  $("chat-head").innerHTML = '<div class="ch-name muted">Pick someone to chat with</div>';
  $("chat-body").innerHTML = '<div class="msg-empty">Select a friend from the left, or open someone\'s profile and press <strong>Message</strong>.</div>';
  $("chat-composer").hidden = true;
  document.querySelectorAll(".person-row").forEach((r) => r.classList.remove("active"));
}

function showRestorePopup() {
  if (document.getElementById("restore-popup")) return;
  const el = document.createElement("div");
  el.id = "restore-popup";
  el.className = "modal-backdrop";
  el.innerHTML = `
    <div class="modal" role="dialog" aria-modal="true" aria-labelledby="rp-title">
      <h3 id="rp-title">Restore old messages?</h3>
      <p>This browser does not have your private key, so the messages from before cannot be read here.
      You can bring the key back with a <strong>restore code</strong> or your key backup file.</p>
      <div class="modal-actions">
        <a class="btn btn-primary" href="${ROOT}settings/#restore-code-card">Enter restore code</a>
        <button class="btn" id="rp-fresh" type="button">Start fresh</button>
        <a class="btn btn-quiet" href="${ROOT}blogs/how-to-read-old-messages-on-a-new-device/">How to restore</a>
      </div>
      <button class="modal-dismiss" id="rp-close" type="button" aria-label="Close">✕</button>
    </div>`;
  document.body.appendChild(el);
  el.querySelector("#rp-close").addEventListener("click", () => el.remove());
  el.querySelector("#rp-fresh").addEventListener("click", () => { el.remove(); startFreshKey(); });
  el.addEventListener("click", (e) => { if (e.target === el) el.remove(); });
}

function showKeyWarning() {
  const win = document.querySelector(".chat-window");
  if (!win || document.getElementById("key-warning")) return;
  const n = document.createElement("div");
  n.id = "key-warning";
  n.className = "notice warn key-warning";
  n.innerHTML = 'This browser has no private key yet, so messages from before cannot be read here. ' +
    '<button class="btn btn-sm btn-primary" id="key-restore-btn" type="button">Restore key</button> ' +
    '<input type="file" id="key-restore-file" accept="application/json,.json" hidden> ' +
    '<button class="btn btn-sm" id="key-fresh-btn" type="button">Start fresh</button> ' +
    '<a href="' + ROOT + 'settings/">Settings</a>';
  win.prepend(n);
  document.getElementById("key-fresh-btn").addEventListener("click", startFreshKey);

  try {
    if (!sessionStorage.getItem("sp-restore-popup")) {
      sessionStorage.setItem("sp-restore-popup", "1");
      showRestorePopup();
    }
  } catch (e) { /* ignore */ }

  const btn = document.getElementById("key-restore-btn");
  const file = document.getElementById("key-restore-file");
  btn.addEventListener("click", () => file.click());
  file.addEventListener("change", async () => {
    const f = file.files && file.files[0];
    if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      const jwk = data.privateJwk || data;
      if (jwk.kty !== "EC" || jwk.crv !== "P-256" || !jwk.d) throw new Error("That is not a socialpause key file.");
      if (data.uid && data.uid !== myUid()) throw new Error("That key belongs to a different account.");
      await saveLocalPrivateKey(myUid(), jwk);
      toast("Key restored — reloading your messages…");
      setTimeout(() => location.reload(), 700);
    } catch (e) {
      toast("Restore failed: " + (e.message || e));
    }
    file.value = "";
  });
}

// ---------- conversation ---------------------------------------------------
async function openChat(uid) {
  if (!uid || uid === myUid()) return;
  if (!myPrivateJwk) {
    $("chat-head").innerHTML = `<div class="ch-name muted">No key on this device</div>`;
    $("chat-body").innerHTML = `<div class="msg-empty">Restore your key backup from Settings, then reopen this chat.</div>`;
    $("chat-composer").hidden = true;
    return;
  }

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
    $("chat-head").innerHTML = `<div class="ch-name">${esc(nameOf(peer))}</div>`;
    $("chat-body").innerHTML = `<div class="msg-empty">${esc(nameOf(peer))} has not set up encryption keys yet, so you cannot message them.</div>`;
    $("chat-composer").hidden = true;
    return;
  }

  chatId = chatIdFor(myUid(), uid);
  document.body.classList.add("chat-open");
  firstSnapshot = true;
  seenMsgIds.clear();
  purgeTried.clear();
  $("chat-head").innerHTML = `
    <button class="ch-back" id="ch-back" type="button" aria-label="Back to messages" title="Back to messages">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 12H5"/><path d="M11 6l-6 6 6 6"/></svg>
    </button>
    <img class="avatar avatar-36" src="${avatarUrl(peer.avatar)}" alt="">
    <div class="ch-id">
      <div class="ch-name-row">
        <div class="ch-name" id="ch-name">${esc(nameOf(peer))}</div>
        <button class="ch-mini" id="chat-rename" type="button" title="Rename for yourself — they never see it" aria-label="Rename this chat">✎</button>
      </div>
      <div class="ch-sub" id="ch-sub" hidden></div>
    </div>
    <div class="ch-actions">
      <button class="btn btn-icon ch-pin${isPinned(peer.uid) ? " on" : ""}" id="chat-pin" type="button" title="${isPinned(peer.uid) ? "Unpin chat" : "Pin chat to top"}" aria-label="${isPinned(peer.uid) ? "Unpin chat" : "Pin chat to top"}" aria-pressed="${isPinned(peer.uid)}">📌</button>
      <button class="btn btn-icon ch-mute${isMuted(chatId) ? " muted" : ""}" id="chat-mute" type="button" aria-label="${isMuted(chatId) ? "Unmute notifications" : "Mute notifications"}" title="${isMuted(chatId) ? "Unmute" : "Mute"}">
        ${isMuted(chatId)
          ? '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 8a6 6 0 10-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9"/><path d="M4 4l16 16"/></svg>'
          : '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 8a6 6 0 10-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9"/><path d="M10 21h4"/></svg>'}
      </button>
      <button class="btn btn-sm ch-chess" id="chat-chess" type="button" title="Send a chess challenge to ${esc(nameOf(peer))}">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 3h6l-1 4h-4L9 3z"/><path d="M8 7h8l-1 5H9L8 7z"/><path d="M9 12h6l1 5H8l1-5z"/><path d="M7 17h10v4H7z"/></svg>
        <span>Chess</span>
      </button>
      <a class="btn btn-sm" href="${ROOT}${encodeURIComponent(peer.username)}">Profile</a>
    </div>`;

  $("ch-back")?.addEventListener("click", closeChat);
  $("chat-chess")?.addEventListener("click", sendChessChallenge);

  $("chat-rename")?.addEventListener("click", () => {
    const cur = nickOf(peer.uid) || "";
    const next = window.prompt(`Name for ${peer.displayName} — only you will see it. Leave it empty to use their real name.`, cur);
    if (next === null) return;
    setNick(peer.uid, next);
    $("ch-name").textContent = nameOf(peer);
    const sub = $("ch-sub");
    if (sub) { sub.textContent = ""; sub.hidden = true; }
    renderPeople($("people-search").value);
    toast(nickOf(peer.uid) ? "Saved — only you see this name." : "Name reset to their own.");
  });
  $("chat-pin")?.addEventListener("click", () => {
    togglePin(peer.uid);
    const on = isPinned(peer.uid);
    const b = $("chat-pin");
    b.classList.toggle("on", on);
    b.setAttribute("aria-pressed", String(on));
    b.title = on ? "Unpin chat" : "Pin chat to top";
    renderPeople($("people-search").value);
    toast(on ? "Pinned to the top of your chats." : "Unpinned.");
  });

  // Only friends can message. If they are not a friend yet, offer to send a request.
  const friends = await isFriend(myUid(), uid).catch(() => true);
  if (!friends) {
    $("chat-composer").hidden = true;
    const sent = await hasSentRequest(myUid(), uid).catch(() => false);
    $("chat-body").innerHTML = `<div class="msg-empty">
        You and ${esc(nameOf(peer))} are not friends yet.
        ${sent
          ? "Your friend request is waiting for them to accept."
          : `<button class="btn btn-sm btn-primary" id="ask-friend" type="button">Send friend request</button>`}
      </div>`;
    const ask = document.getElementById("ask-friend");
    if (ask) ask.addEventListener("click", async () => {
      ask.disabled = true;
      try { await sendFriendRequest(myUid(), uid); toast("Friend request sent."); ask.textContent = "Request sent"; }
      catch (e) { toast("Could not send: " + (e.code || e.message)); ask.disabled = false; }
    });
    return;
  }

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
      if (expiresAt && expiresAt < now) {
        // No TTL policy (it needs billing) — so delete the expired message ourselves.
        // The rules allow any participant to delete a message once expiresAt has passed.
        if (!purgeTried.has(d.id)) {
          purgeTried.add(d.id);
          fs.deleteDoc(fs.doc("chats", chatId, "messages", d.id)).catch(() => {});
        }
        continue;
      }

      const cached = await idbGet("messages", d.id);
      let text = cached?.text;
      let reply = cached?.reply || null;
      let chessCode = cached?.chess || null;
      if (text == null) {
        try {
          const plain = await decryptText(sharedKey, JSON.parse(data.payload));
          // messages from this build are a small JSON envelope { v:2, t, r } so a reply
          // can carry the quoted text inside the same ciphertext; older ones are plain text
          try {
            const env = JSON.parse(plain);
            if (env && typeof env === "object" && typeof env.t === "string") {
              text = env.t;
              reply = env.r && typeof env.r === "object" ? env.r : null;
              chessCode = env.c && typeof env.c === "object" && typeof env.c.chess === "string" ? env.c.chess : null;
            } else {
              text = plain;
            }
          } catch (e) {
            text = plain;
          }
        } catch (e) {
          text = "🔒 Sent before this browser had your key — it cannot be read here.";
        }
        await idbPut("messages", {
          id: d.id,
          chatId,
          senderId: data.senderId,
          text,
          reply,
          chess: chessCode,
          createdAt: data.createdAt?.toMillis?.() || now,
          expiresAt
        });
      }
      items.push({
        id: d.id,
        senderId: data.senderId,
        text,
        reply,
        chess: chessCode,
        createdAt: data.createdAt?.toMillis?.() || now,
        expiresAt,
        editedAt: data.editedAt?.toMillis?.() || 0
      });
    }
    items.sort((a, b) => a.createdAt - b.createdAt);

    // notify about brand-new messages from the other person (not the first load)
    if (firstSnapshot) {
      for (const it of items) {
        if (it.senderId !== myUid() && !seenMsgIds.has(it.id) && !isMuted(chatId)) {
          if (document.hidden) notify(peer ? nameOf(peer) : "New message", it.text.slice(0, 120));
        }
      }
    }
    firstSnapshot = false;

    messages = items;
    renderMessages();
    markRead(chatId);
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
      sub.hidden = false;
      sub.innerHTML = 'typing<span class="typing-dots" aria-hidden="true"><i></i><i></i><i></i></span>';
      sub.classList.add("typing");
    } else {
      sub.textContent = "";
      sub.hidden = true;
      sub.classList.remove("typing");
    }
  });

  $("msg-input").focus();
}

function makeRoomCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let out = "";
  for (let i = 0; i < 6; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}

/** Creates a room and sends a challenge card into the chat. */
async function sendChessChallenge() {
  if (!sharedKey || !chatId || !peer) return;
  const btn = $("chat-chess");
  if (btn) btn.disabled = true;
  try {
    const code = makeRoomCode();
    await fs.setDoc(fs.doc("games", code), {
      code, host: myUid(), guest: null,
      white: myUid(), black: null,
      themeWhite: "classic", themeBlack: null,
      timeControl: 0,
      fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
      moves: [], turn: "w",
      clocks: { w: 0, b: 0 }, lastMoveAt: Date.now(),
      status: "waiting",
      createdAt: fs.serverTimestamp(), updatedAt: fs.serverTimestamp()
    });

    const now = Date.now();
    const env = { v: 2, t: "♟ Chess challenge", c: { chess: code } };
    const payload = JSON.stringify(await encryptText(sharedKey, JSON.stringify(env)));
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
      id: ref.id, chatId, senderId: myUid(), text: "♟ Chess challenge", chess: code,
      createdAt: now, expiresAt: now + TTL_MS
    });
    toast("Chess challenge sent — room " + code);
    notifyPeer(peerUid);   // background push, best effort
  } catch (e) {
    console.error(e);
    toast("Could not send the challenge: " + (e.code || e.message));
  } finally {
    if (btn) btn.disabled = false;
  }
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
    const now = Date.now();

    // editing an existing message: rewrite the ciphertext in place
    if (editingId) {
      const payload = JSON.stringify(await encryptText(sharedKey, text));
      await fs.updateDoc(fs.doc("chats", chatId, "messages", editingId), {
        payload,
        editedAt: fs.serverTimestamp()
      });
      const cached = await idbGet("messages", editingId);
      if (cached) await idbPut("messages", { ...cached, text });
      // show it right away (the snapshot may still read the old cache for a moment)
      const entry = messages.find((x) => x.id === editingId);
      if (entry) entry.text = text;
      renderMessages();
      stopEditing();
      recordSend();
      input.value = "";
      updateCounter();
      return;
    }

    // a reply carries the quoted text inside the same ciphertext
    const env = { v: 2, t: text };
    if (replyTo) env.r = { id: replyTo.id, t: replyTo.text.slice(0, 140), s: replyTo.senderId };
    const payload = JSON.stringify(await encryptText(sharedKey, JSON.stringify(env)));

    // optimistic bubble: shows "Sending…" until the write lands
    const tempId = "tmp-" + now + "-" + Math.random().toString(36).slice(2, 7);
    const pending = {
      id: tempId, senderId: myUid(), text,
      reply: replyTo ? { id: replyTo.id, t: replyTo.text.slice(0, 140), s: replyTo.senderId } : null,
      createdAt: now, expiresAt: now + TTL_MS, pending: true
    };
    messages.push(pending);
    renderMessages();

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
      reply: pending.reply,
      createdAt: now,
      expiresAt: now + TTL_MS
    });

    const i = messages.findIndex((m) => m.id === tempId);
    if (i >= 0) { messages[i].id = ref.id; messages[i].pending = false; }
    clearReply();
    renderMessages();

    recordSend();
    input.value = "";
    updateCounter();
    updateRateStatus();
    clearTyping();
    notifyPeer(peerUid);   // background push to their other devices, best effort
  } catch (e) {
    console.error(e);
    messages = messages.filter((m) => !m.pending);
    renderMessages();
    if (!input.value) input.value = text;
    updateCounter();
    toast("Message not sent — " + (e.code || e.message || e) + ". Your text is back in the box.");
  } finally {
    btn.disabled = false;
    input.focus();
  }
}

// ---------- reply -----------------------------------------------------------
function startReply(id) {
  const m = messages.find((x) => x.id === id);
  if (!m || m.pending) return;
  replyTo = { id: m.id, text: m.text, senderId: m.senderId };
  $("reply-quote").innerHTML = `<span class="mr-who">${m.senderId === myUid() ? "You" : esc(peer ? nameOf(peer) : "them")}</span>${esc(m.text.slice(0, 120))}`;
  $("reply-bar").classList.remove("hidden");
  closeAllMenus();
  $("msg-input").focus();
}

function clearReply() {
  replyTo = null;
  $("reply-bar").classList.add("hidden");
}

// ---------- edit / unsend ---------------------------------------------------
function startEditing(id) {
  const m = messages.find((x) => x.id === id);
  if (!m || m.senderId !== myUid()) return;
  clearReply();
  editingId = id;
  const input = $("msg-input");
  input.value = m.text;
  input.focus();
  updateCounter();
  $("edit-bar").classList.remove("hidden");
  $("edit-bar-text").textContent = "Editing message";
  $("send-btn").setAttribute("aria-label", "Save changes");
  $("send-btn").classList.add("saving");
  closeAllMenus();
}

function stopEditing() {
  editingId = null;
  const input = $("msg-input");
  input.value = "";
  updateCounter();
  $("edit-bar").classList.add("hidden");
  $("send-btn").setAttribute("aria-label", "Send message");
  $("send-btn").classList.remove("saving");
}

function closeAllMenus() {
  document.querySelectorAll(".msg-menu").forEach((m) => { m.hidden = true; });
}

async function unsendMessage(id) {
  closeAllMenus();
  try {
    await fs.deleteDoc(fs.doc("chats", chatId, "messages", id));
    await idbDelete("messages", id);
    toast("Message unsent.");
  } catch (e) {
    toast("Could not unsend: " + (e.code || e.message));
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
  if (!st.profile) { location.href = ROOT + "setup/"; return; }

  $("chat-layout").classList.remove("hidden");

  // my avatar in the chat sidebar header
  const meAvatar = $("chat-me-avatar");
  if (meAvatar && st.profile) meAvatar.src = avatarUrl(st.profile.avatar);

  try { notifyOn = localStorage.getItem("sp-notify") === "on"; } catch (e) { notifyOn = false; }

  myPrivateJwk = await getLocalPrivateKey(myUid());
  if (!myPrivateJwk) {
    if (st.profile.publicKey) {
      // This browser never had the key (or it was cleared). Do NOT replace it — that is
      // what made old messages unreadable. Ask for the backup instead.
      showKeyWarning();
    } else {
      myPrivateJwk = await ensureIdentity(myUid(), st.profile);
      toast("New encryption key created on this device.");
    }
  }

  $("people-list").addEventListener("click", (e) => {
    const pinBtn = e.target.closest(".pr-pin-btn");
    if (pinBtn) {
      e.preventDefault();
      const uid = pinBtn.dataset.pin;
      togglePin(uid);
      renderPeople($("people-search").value);
      return;
    }
    const row = e.target.closest(".person-row[data-uid]");
    if (!row) return;
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button === 1) return; // let "open in new tab" work
    e.preventDefault();
    switchChat(row.dataset.uid);
  });

  $("people-search").addEventListener("input", (e) => renderPeople(e.target.value));

  // paint the list from the local cache first, then refresh it from Firestore
  const cached = cachedPeople();
  if (cached.length) {
    $("people-list").innerHTML = cached.map((u) => personLink(u, "@" + u.username, u.uid === peerUid)).join("");
  }
  renderPeople();

  // message options: ⋯ menu → Edit / Unsend
  $("chat-body").addEventListener("click", (e) => {
    const decline = e.target.closest("[data-ccm-decline]");
    if (decline) {
      const row = decline.closest(".msg-row");
      if (row) row.remove();
      toast("Challenge declined.");
      return;
    }
    const more = e.target.closest("[data-more]");
    if (more) {
      const id = more.dataset.more;
      const menu = document.querySelector(`.msg-menu[data-menu="${CSS.escape(id)}"]`);
      const wasOpen = menu && !menu.hidden;
      closeAllMenus();
      if (menu && !wasOpen) menu.hidden = false;
      return;
    }
    const act = e.target.closest("[data-act]");
    if (act) {
      const id = act.dataset.id;
      if (act.dataset.act === "reply") startReply(id);
      if (act.dataset.act === "edit") startEditing(id);
      if (act.dataset.act === "unsend") unsendMessage(id);
    }
  });

  document.addEventListener("click", (e) => {
    if (!e.target.closest(".msg-menu") && !e.target.closest("[data-more]")) closeAllMenus();
  });

  $("edit-cancel").addEventListener("click", () => { stopEditing(); $("msg-input").focus(); });
  $("reply-cancel").addEventListener("click", () => { clearReply(); $("msg-input").focus(); });
  $("msg-input").addEventListener("keydown", (e) => {
    if (e.key === "Escape" && editingId) { e.preventDefault(); stopEditing(); }
    if (e.key === "Escape" && replyTo) { e.preventDefault(); clearReply(); }
  });

  $("msg-input").addEventListener("input", () => {
    updateCounter();
    writeTyping();
    clearTimeout(typingTimer);
    typingTimer = setTimeout(clearTyping, 3000);
  });
  $("msg-input").addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendMessage(); }
  });

  $("chat-head").addEventListener("click", (e) => {
    const muteBtn = e.target.closest("#chat-mute");
    if (!muteBtn || !chatId) return;
    const next = !isMuted(chatId);
    setMuted(chatId, next);
    muteBtn.classList.toggle("muted", next);
    muteBtn.setAttribute("aria-label", next ? "Unmute notifications" : "Mute notifications");
    toast(next ? "Notifications muted for this chat." : "Notifications on.");
    renderPeople($("people-search").value);
  });
  $("send-btn").addEventListener("click", sendMessage);

  updateCounter();
  updateRateStatus();
  setInterval(tickExpiry, 30000);

  if (peerUid) openChat(peerUid);
}

boot();
