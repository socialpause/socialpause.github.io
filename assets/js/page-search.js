// Search — an explore grid (people + blog posts) with a big search bar on top.
// Focusing the bar blurs everything else on the page.

import { state, authReady, esc, avatarUrl, ROOT } from "./shell.js";
import { searchUsers, getFriends, getSuggestedPeople, getIncomingRequests, hasSentRequest } from "./firebase.js";

const $ = (id) => document.getElementById(id);

const BLOG = [
  { slug: "we-removed-nearby-suggestions", title: "We removed nearby suggestions", tag: "Privacy", date: "30 Dec 2026" },
  { slug: "friend-requests-not-follows", title: "Friend requests, not follows", tag: "Design", date: "30 Dec 2026" },
  { slug: "chess-with-a-friend", title: "Play chess with a friend, live", tag: "Guide", date: "29 Dec 2026" },
  { slug: "what-your-private-key-really-is", title: "What your private key really is", tag: "Explainer", date: "28 Dec 2026" },
  { slug: "why-messages-should-expire", title: "Why your messages should have an expiry date", tag: "Privacy", date: "30 Dec 2026" },
  { slug: "how-end-to-end-encryption-works", title: "How end-to-end encryption works", tag: "Explainer", date: "29 Dec 2026" },
  { slug: "key-backup-guide", title: "Back up your encryption key", tag: "Guide", date: "26 Dec 2026" },
  { slug: "last-seen-is-a-leak", title: "The 'last seen' bar is a privacy leak", tag: "Opinion", date: "27 Dec 2026" }
];

let friendIds = new Set();
let requestIds = new Set();
let sentIds = new Set();

function personTile(u) {
  const badge = friendIds.has(u.uid) ? "Friend"
    : requestIds.has(u.uid) ? "Requested you"
    : sentIds.has(u.uid) ? "Request sent"
    : "";
  return `<a class="explore-tile" href="${ROOT}profile/?u=${encodeURIComponent(u.uid)}">
      <img class="avatar avatar-96" src="${avatarUrl(u.avatar)}" alt="">
      <span class="et-name">${esc(u.displayName)}</span>
      <span class="et-sub">@${esc(u.username)}</span>
      ${badge ? `<span class="et-badge">${badge}</span>` : ""}
    </a>`;
}

function blogTile(b) {
  return `<a class="explore-tile explore-post" href="${ROOT}blogs/${b.slug}/">
      <span class="ep-tag">${esc(b.tag)}</span>
      <span class="ep-title">${esc(b.title)}</span>
      <span class="ep-date">${esc(b.date)}</span>
    </a>`;
}

async function renderExplore() {
  const grid = $("people-grid");
  if (!state.user) {
    grid.innerHTML = '<p class="muted small">Sign in to see people here.</p>';
    $("blog-grid").innerHTML = BLOG.slice(0, 6).map(blogTile).join("");
    return;
  }

  try {
    const people = await getSuggestedPeople(state.user.uid, [...friendIds, ...requestIds, ...sentIds]);
    grid.innerHTML = people.length
      ? people.map(personTile).join("")
      : '<p class="muted small">No one else here yet — share your @username with a friend.</p>';
  } catch (e) {
    grid.innerHTML = '<p class="muted small">Could not load people right now.</p>';
  }

  $("blog-grid").innerHTML = BLOG.slice(0, 6).map(blogTile).join("");
}

async function runSearch(term) {
  const box = $("search-results");
  const explore = $("explore");
  const q = term.trim();

  if (!q) {
    box.hidden = true;
    explore.hidden = false;
    return;
  }

  explore.hidden = true;
  box.hidden = false;

  if (!state.user) {
    box.innerHTML = '<p class="muted small">Sign in to search people.</p>';
    return;
  }

  box.innerHTML = '<p class="muted small">Searching…</p>';
  try {
    const rows = await searchUsers(q);
    if (!rows.length) {
      box.innerHTML = `<div class="search-empty">
          <strong>No one matches "${esc(q)}".</strong>
          <span class="muted small">Check the spelling, or try a name instead of a @username.</span>
        </div>`;
      return;
    }
    box.innerHTML = `<div class="search-count muted small">${rows.length} ${rows.length === 1 ? "person" : "people"}</div>
      <div class="explore-grid">${rows.map(personTile).join("")}</div>`;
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

  renderExplore();

  const input = $("people-search");
  const clear = $("search-clear");
  let timer = null;

  const update = () => {
    clear.hidden = !input.value;
    clearTimeout(timer);
    timer = setTimeout(() => runSearch(input.value), 200);
  };

  input.addEventListener("input", update);

  // blur the rest of the page while the search bar has focus
  input.addEventListener("focus", () => document.body.classList.add("searching"));
  input.addEventListener("blur", () => document.body.classList.remove("searching"));
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && document.activeElement === input) input.blur();
  });

  clear.addEventListener("click", () => {
    input.value = "";
    input.focus();
    update();
  });

  if (input.value.trim()) update();
}

boot();
