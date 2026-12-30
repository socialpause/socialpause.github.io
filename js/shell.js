// ---------------------------------------------------------------------------
// socialpause — shared layout shell (header, sidebar, footer, theme, search)
// Every page includes this module; it fills the placeholder elements.
// ---------------------------------------------------------------------------

import { APP_CONFIG, isConfigured } from "./config.js";
import {
  initFirebase, fb, waitAuth, onAuthChange, signOutUser,
  getMyProfile, searchUsers, getFriends, nearbyUsers, saveCoarseLocation
} from "./firebase.js";

export const state = { user: null, profile: null, ready: false };

const PAGE = document.body.dataset.page || "";
// Pages served from a subfolder (chat/index.html) set data-root="../" on <body>.
export const ROOT = document.body.dataset.root || "";

export function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => (
    { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]
  ));
}

export function avatarUrl(avatarId) {
  const safe = /^avatar-\d+$/.test(String(avatarId || "")) ? avatarId : "avatar-1";
  return `${ROOT}assets/avatars/${safe}.svg`;
}

export function toast(message) {
  document.querySelectorAll(".toast").forEach((n) => n.remove());
  const el = document.createElement("div");
  el.className = "toast";
  el.textContent = message;
  el.setAttribute("role", "status");
  document.body.appendChild(el);
  setTimeout(() => {
    el.classList.add("out");
    setTimeout(() => el.remove(), 220);
  }, 2400);
}

/** Shimmering placeholder rows shown while a list loads. */
export function skeleton(rows = 3) {
  return Array.from({ length: rows }).map(() => `
    <div class="skeleton-row">
      <div class="skeleton avatar avatar-36"></div>
      <div style="flex:1">
        <div class="skeleton skeleton-line" style="width:45%"></div>
        <div class="skeleton skeleton-line" style="width:28%"></div>
      </div>
    </div>`).join("");
}

export function timeAgo(ms) {
  const s = Math.floor((Date.now() - ms) / 1000);
  if (s < 60) return "just now";
  const m = Math.floor(s / 60);
  if (m < 60) return m + "m ago";
  const h = Math.floor(m / 60);
  if (h < 24) return h + "h ago";
  return Math.floor(h / 24) + "d ago";
}

export function joinedLabel(createdAt) {
  if (!createdAt) return "";
  const d = createdAt.toDate ? createdAt.toDate() : new Date(createdAt);
  if (isNaN(d.getTime())) return "";
  return "Joined " + d.toLocaleString("en-US", { month: "long", year: "numeric" });
}

// --- theme -----------------------------------------------------------------
function applyTheme(theme) {
  document.documentElement.setAttribute("data-theme", theme);
  try { localStorage.setItem("sp-theme", theme); } catch (e) { /* ignore */ }
}

function currentTheme() {
  // Light (white) is the default on a first visit; dark only when the user picked it.
  try { return localStorage.getItem("sp-theme") === "dark" ? "dark" : "light"; }
  catch (e) { return "light"; }
}

function toggleTheme() {
  applyTheme(document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark");
}

// --- markup ----------------------------------------------------------------
const ICON = {
  sun: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
  moon: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>',
  search: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>',
  menu: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 6h18M3 12h18M3 18h18"/></svg>',
  logo: `<img class="brand-logo" src="${ROOT}assets/img/logo-mark.png" alt="">`,
  home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5L12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/></svg>',
  chat: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a8 8 0 01-8 8H7l-4 3V12a8 8 0 018-8h2a8 8 0 018 8z"/></svg>',
  user: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-8 8-8s8 3.6 8 8"/></svg>',
  gear: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/></svg>',
};

function headerHtml() {
  const p = state.profile;
  return `
    <button class="btn btn-icon sidebar-toggle" id="sidebar-toggle" aria-label="Toggle menu">${ICON.menu}</button>
    <a class="brand" href="${ROOT}index.html">${ICON.logo}<span>${esc(APP_CONFIG.appName)}</span></a>
    <div class="header-search">
      <span class="search-icon">${ICON.search}</span>
      <input type="search" id="user-search" placeholder="Search @username or name" autocomplete="off" aria-label="Search users">
      <div class="search-results" id="search-results" hidden></div>
    </div>
    <div class="header-actions">
      <button class="btn btn-icon" id="theme-toggle" aria-label="Toggle theme">${document.documentElement.getAttribute("data-theme") === "dark" ? ICON.sun : ICON.moon}</button>
      ${p ? `
      <div class="profile-menu">
        <button id="profile-menu-btn" aria-label="Profile menu">
          <img class="avatar avatar-36" src="${avatarUrl(p.avatar)}" alt="">
        </button>
        <div class="menu" id="profile-menu" hidden>
          <div class="menu-head"><strong>${esc(p.displayName)}</strong><span>@${esc(p.username)}</span></div>
          <a href="${ROOT}profile.html">My profile</a>
          <a href="${ROOT}settings.html">Settings</a>
          <a href="${ROOT}contact.html">Contact &amp; support</a>
        </div>
      </div>` : `
      <a class="btn btn-sm btn-primary" href="${ROOT}index.html#signin">Sign in</a>`}
    </div>`;
}

function sidebarHtml() {
  const links = [
    { page: "home", href: `${ROOT}index.html`, label: "Home", icon: ICON.home },
    { page: "chat", href: `${ROOT}chat/`, label: "Chat", icon: ICON.chat },
    { page: "profile", href: `${ROOT}profile.html`, label: "Profile", icon: ICON.user },
    { page: "settings", href: `${ROOT}settings.html`, label: "Settings", icon: ICON.gear }
  ];
  const nav = links.map((l) => `<a class="side-link${l.page === PAGE ? " active" : ""}" href="${l.href}">${l.icon}${l.label}</a>`).join("");

  const pinned = APP_CONFIG.authorUid
    ? `<div class="side-title">Pinned</div>
       <a class="side-person" href="${ROOT}chat/?u=${encodeURIComponent(APP_CONFIG.authorUid)}">
         <img class="avatar avatar-28" src="${avatarUrl("avatar-9")}" alt="">
         <span class="sp-text"><span class="sp-name">Message the Author</span><span class="sp-sub">Pinned chat</span></span>
       </a>`
    : "";

  return `
    <div class="side-title">Navigate</div>
    ${nav}
    ${pinned}
    <div class="side-title">Friends</div>
    <div id="side-friends"><div class="side-empty">Sign in to see friends.</div></div>
    <div class="side-title">Nearby</div>
    <div id="side-nearby"><div class="side-empty">Sign in to see nearby people.</div></div>`;
}

function footerHtml() {
  return `
    <div class="footer-inner">
      <nav class="footer-links">
        <a href="${ROOT}about.html">About</a>
        <a href="${ROOT}blogs/">Blog</a>
        <a href="${ROOT}faq.html">FAQ</a>
        <a href="${ROOT}terms.html">Terms</a>
        <a href="${ROOT}privacy.html">Privacy</a>
        <a href="${ROOT}contact.html">Contact</a>
      </nav>
      <div class="footer-meta">
        <span>&copy; ${new Date().getFullYear()} ${esc(APP_CONFIG.appName)}</span>
        <a class="btn btn-sm" href="${esc(APP_CONFIG.repoUrl)}" target="_blank" rel="noopener">&lt;/&gt; View Source Code</a>
        <span class="build-stamp">build ${esc(APP_CONFIG.build)}</span>
      </div>
    </div>`;
}

// --- motion ----------------------------------------------------------------
function initMotion() {
  // scroll-reveal
  const items = document.querySelectorAll(".reveal");
  if (items.length) {
    if (!("IntersectionObserver" in window)) {
      items.forEach((el) => el.classList.add("in"));
    } else {
      const io = new IntersectionObserver((entries) => {
        entries.forEach((en) => {
          if (en.isIntersecting) { en.target.classList.add("in"); io.unobserve(en.target); }
        });
      }, { rootMargin: "0px 0px -10% 0px", threshold: 0.08 });
      items.forEach((el) => io.observe(el));
    }
  }

  // pointer spotlight on the feature cards
  document.addEventListener("pointermove", (e) => {
    const card = e.target && e.target.closest ? e.target.closest(".feature") : null;
    if (!card) return;
    const r = card.getBoundingClientRect();
    card.style.setProperty("--mx", (e.clientX - r.left) + "px");
    card.style.setProperty("--my", (e.clientY - r.top) + "px");
  }, { passive: true });
}

// --- wiring ----------------------------------------------------------------
function wireHeader() {
  const themeBtn = document.getElementById("theme-toggle");
  if (themeBtn) themeBtn.addEventListener("click", () => {
    toggleTheme();
    themeBtn.innerHTML = document.documentElement.getAttribute("data-theme") === "dark" ? ICON.sun : ICON.moon;
    themeBtn.animate(
      [{ transform: "rotate(0deg) scale(1)" }, { transform: "rotate(180deg) scale(1.15)" }, { transform: "rotate(360deg) scale(1)" }],
      { duration: 420, easing: "cubic-bezier(.34,1.4,.64,1)" }
    );
  });

  // header lifts off the page once you scroll
  const headerEl = document.getElementById("site-header");
  if (headerEl) {
    const onScroll = () => headerEl.classList.toggle("scrolled", window.scrollY > 6);
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
  }

  // "/" jumps to the user search, Esc leaves it
  document.addEventListener("keydown", (e) => {
    const input = document.getElementById("user-search");
    if (!input) return;
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName);
    if (e.key === "/" && !typing) { e.preventDefault(); input.focus(); input.select(); }
    if (e.key === "Escape" && document.activeElement === input) input.blur();
  });

  const toggle = document.getElementById("sidebar-toggle");
  if (toggle) toggle.addEventListener("click", () => document.body.classList.toggle("sidebar-open"));

  if (!document.querySelector(".sidebar-backdrop")) {
    const backdrop = document.createElement("div");
    backdrop.className = "sidebar-backdrop";
    backdrop.addEventListener("click", () => document.body.classList.remove("sidebar-open"));
    document.body.appendChild(backdrop);
  }

  const menuBtn = document.getElementById("profile-menu-btn");
  const menu = document.getElementById("profile-menu");
  if (menuBtn && menu) {
    menuBtn.addEventListener("click", (e) => { e.stopPropagation(); menu.hidden = !menu.hidden; });
    document.addEventListener("click", () => { menu.hidden = true; });
  }
  wireSearch();
}

function wireSearch() {
  const input = document.getElementById("user-search");
  const box = document.getElementById("search-results");
  if (!input || !box) return;
  let timer = null;

  const render = (rows, term) => {
    if (!term) { box.hidden = true; return; }
    if (!rows.length) { box.innerHTML = `<div class="sr-empty">No users match "${esc(term)}".</div>`; box.hidden = false; return; }
    box.innerHTML = rows.map((u) => `
      <a href="${ROOT}profile.html?u=${encodeURIComponent(u.uid)}">
        <img class="avatar avatar-28" src="${avatarUrl(u.avatar)}" alt="">
        <span><span class="sr-name">${esc(u.displayName)}</span><br><span class="muted small">@${esc(u.username)}</span></span>
      </a>`).join("");
    box.hidden = false;
  };

  input.addEventListener("input", () => {
    const term = input.value.trim();
    clearTimeout(timer);
    if (!term) { box.hidden = true; return; }
    timer = setTimeout(async () => {
      if (!state.user) { box.innerHTML = '<div class="sr-empty">Sign in to search users.</div>'; box.hidden = false; return; }
      try { render(await searchUsers(term), term); }
      catch (e) { box.innerHTML = '<div class="sr-empty">Search failed.</div>'; box.hidden = false; }
    }, 220);
  });

  input.addEventListener("focus", () => { if (input.value.trim()) box.hidden = false; });
  document.addEventListener("click", (e) => { if (!box.contains(e.target) && e.target !== input) box.hidden = true; });
}

async function renderSidebarLists() {
  const friendsBox = document.getElementById("side-friends");
  const nearbyBox = document.getElementById("side-nearby");
  if (!friendsBox || !state.user) return;

  try {
    const ids = await getFriends(state.user.uid);
    if (!ids.length) {
      friendsBox.innerHTML = '<div class="side-empty">No friends yet. Open a profile and add one.</div>';
    } else {
      const profiles = await Promise.all(ids.slice(0, 6).map((id) => getMyProfile(id).catch(() => null)));
      friendsBox.innerHTML = profiles.filter(Boolean).map((u) => `
        <a class="side-person" href="${ROOT}chat/?u=${encodeURIComponent(u.uid)}">
          <img class="avatar avatar-28" src="${avatarUrl(u.avatar)}" alt="">
          <span class="sp-text"><span class="sp-name">${esc(u.displayName)}</span><span class="sp-sub">@${esc(u.username)}</span></span>
        </a>`).join("");
    }
  } catch (e) {
    friendsBox.innerHTML = '<div class="side-empty">Could not load friends.</div>';
  }

  try {
    const loc = await saveCoarseLocation(state.user.uid, state.profile);
    const near = await nearbyUsers(state.user.uid, loc);
    nearbyBox.innerHTML = near.length
      ? near.slice(0, 5).map((u) => `
          <a class="side-person" href="${ROOT}profile.html?u=${encodeURIComponent(u.uid)}">
            <img class="avatar avatar-28" src="${avatarUrl(u.avatar)}" alt="">
            <span class="sp-text"><span class="sp-name">${esc(u.displayName)}</span><span class="sp-sub">${esc(u.location?.city || u.location?.region || "")}</span></span>
          </a>`).join("")
      : '<div class="side-empty">No one nearby yet.</div>';
  } catch (e) {
    nearbyBox.innerHTML = '<div class="side-empty">Nearby suggestions unavailable.</div>';
  }
}

let resolveReady;
const readyPromise = new Promise((r) => { resolveReady = r; });
export function authReady() { return readyPromise; }

async function boot() {
  applyTheme(currentTheme());

  const header = document.getElementById("site-header");
  const sidebar = document.getElementById("site-sidebar");
  const footer = document.getElementById("site-footer");
  if (header) header.innerHTML = headerHtml();
  if (sidebar) sidebar.innerHTML = sidebarHtml();
  if (footer) footer.innerHTML = footerHtml();

  if (!isConfigured()) {
    if (header) header.innerHTML = `
      <button class="btn btn-icon sidebar-toggle" id="sidebar-toggle" aria-label="Toggle menu">${ICON.menu}</button>
      <a class="brand" href="${ROOT}index.html">${ICON.logo}<span>${esc(APP_CONFIG.appName)}</span></a>
      <div class="header-actions">
        <button class="btn btn-icon" id="theme-toggle" aria-label="Toggle theme">${document.documentElement.getAttribute("data-theme") === "dark" ? ICON.sun : ICON.moon}</button>
      </div>`;
    if (sidebar) sidebar.innerHTML = `<div class="side-title">Navigate</div>
      <a class="side-link" href="${ROOT}index.html">${ICON.home}Home</a>
      <a class="side-link" href="${ROOT}about.html">${ICON.user}About</a>
      <a class="side-link" href="${ROOT}faq.html">${ICON.chat}FAQ</a>`;
    wireHeader();
    initMotion();
    const note = document.getElementById("config-notice");
    if (note) note.classList.remove("hidden");
    state.ready = true;
    resolveReady(state);
    return;
  }

  try {
    await initFirebase();
  } catch (e) {
    console.error("Firebase failed to load:", e);
    toast("Could not load Firebase. Check your connection and config.js.");
    resolveReady(state);
    return;
  }

  state.user = await waitAuth();
  if (state.user) {
    state.profile = await getMyProfile(state.user.uid).catch(() => null);
  }

  if (header) header.innerHTML = headerHtml();
  wireHeader();
  initMotion();
  state.ready = true;
  resolveReady(state);
  if (state.user) {
    const sideFriends = document.getElementById("side-friends");
    const sideNearby = document.getElementById("side-nearby");
    if (sideFriends) sideFriends.innerHTML = skeleton(2);
    if (sideNearby) sideNearby.innerHTML = skeleton(2);
    renderSidebarLists();
  }

  let lastUid = state.user ? state.user.uid : null;
  onAuthChange(async (user) => {
    const uid = user ? user.uid : null;
    if (uid === lastUid) return; // ignore the immediate echo of the current state
    lastUid = uid;
    state.user = user;
    state.profile = user ? await getMyProfile(user.uid).catch(() => null) : null;
    if (header) header.innerHTML = headerHtml();
    wireHeader();
    document.dispatchEvent(new CustomEvent("sp:auth", { detail: state }));
  });
}

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
else boot();
