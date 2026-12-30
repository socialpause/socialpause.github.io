// Search page — find people by @username or display name, then send a friend request.

import { state, authReady, esc, avatarUrl, toast } from "./shell.js";
import { searchUsers, getFriends, getIncomingRequests, hasSentRequest } from "./firebase.js";

const $ = (id) => document.getElementById(id);

let friendIds = new Set();
let requestIds = new Set();
let sentIds = new Set();

function rowFor(u) {
  let status = "";
  let action = "";
  if (friendIds.has(u.uid)) {
    status = "Friend";
    action = `<a class="btn btn-sm" href="chat/?u=${encodeURIComponent(u.uid)}">Message</a>`;
  } else if (requestIds.has(u.uid)) {
    status = "Sent you a request";
    action = `<a class="btn btn-sm btn-primary" href="profile.html?u=${encodeURIComponent(u.uid)}">Review</a>`;
  } else if (sentIds.has(u.uid)) {
    status = "Request pending";
    action = `<a class="btn btn-sm" href="profile.html?u=${encodeURIComponent(u.uid)}">Cancel</a>`;
  } else {
    action = `<a class="btn btn-sm btn-primary" href="profile.html?u=${encodeURIComponent(u.uid)}">View profile</a>`;
  }
  return `<div class="search-row">
      <img class="avatar avatar-36" src="${avatarUrl(u.avatar)}" alt="">
      <div class="sr-text">
        <div class="sr-name">${esc(u.displayName)}</div>
        <div class="sr-sub">@${esc(u.username)}${status ? " · " + esc(status) : ""}</div>
      </div>
      ${action}
    </div>`;
}

async function run(term) {
  const box = $("search-results");
  if (!term) { box.innerHTML = '<p class="muted small">Type a name or a @username to start.</p>'; return; }
  if (!state.user) { box.innerHTML = '<p class="muted small">Sign in to search people.</p>'; return; }

  box.innerHTML = '<p class="muted small">Searching…</p>';
  try {
    const rows = await searchUsers(term);
    if (!rows.length) {
      box.innerHTML = `<p class="muted small">No one matches "${esc(term)}".</p>`;
      return;
    }
    box.innerHTML = rows.map(rowFor).join("");
  } catch (e) {
    console.error(e);
    box.innerHTML = '<p class="muted small">Search failed. Try again in a moment.</p>';
  }
}

async function boot() {
  const st = await authReady();
  if (!st.ready) return;

  if (st.user) {
    friendIds = new Set(await getFriends(st.user.uid).catch(() => []));
    const inc = await getIncomingRequests(st.user.uid).catch(() => []);
    requestIds = new Set(inc.map((r) => r.from));
  }

  const input = $("people-search");
  let timer = null;
  input.addEventListener("input", () => {
    clearTimeout(timer);
    const term = input.value.trim();
    timer = setTimeout(() => run(term), 220);
  });
  if (input.value.trim()) run(input.value.trim());
}

boot();
