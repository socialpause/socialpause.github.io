// ---------------------------------------------------------------------------
// socialpause — shared layout shell (header, sidebar, footer, theme, search)
// Every page includes this module; it fills the placeholder elements.
// ---------------------------------------------------------------------------

import { APP_CONFIG, isConfigured } from "./config.js";
import {
  initFirebase, fb, waitAuth, onAuthChange, signOutUser,
  getMyProfile, getFriends, getIncomingRequests,
  acceptFriendRequest, declineFriendRequest, findUserByUsername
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
  chess: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 3h6l-1 4h-4L9 3z"/><path d="M8 7h8l-1 5H9L8 7z"/><path d="M9 12h6l1 5H8l1-5z"/><path d="M7 17h10v4H7z"/></svg>',
};

function headerHtml() {
  const p = state.profile;
  return `
    <button class="btn btn-icon sidebar-toggle" id="sidebar-toggle" aria-label="Toggle menu">${ICON.menu}</button>
    <a class="brand" href="${ROOT}index.html">${ICON.logo}<span>${esc(APP_CONFIG.appName)}</span></a>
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
    { page: "search", href: `${ROOT}search.html`, label: "Search people", icon: ICON.search },
    { page: "chess", href: `${ROOT}chess/`, label: "Chess", icon: ICON.chess },
    { page: "profile", href: `${ROOT}profile.html`, label: "Profile", icon: ICON.user },
    { page: "settings", href: `${ROOT}settings.html`, label: "Settings", icon: ICON.gear }
  ];
  const nav = links.map((l) => `<a class="side-link${l.page === PAGE ? " active" : ""}" href="${l.href}">${l.icon}${l.label}</a>`).join("");

  const pinned = (APP_CONFIG.authorUid || APP_CONFIG.authorUsername)
    ? `<div class="side-title">Pinned</div>
       <a class="side-person" id="pinned-author" href="${ROOT}profile.html">
         <img class="avatar avatar-28" src="${avatarUrl("avatar-9")}" alt="">
         <span class="sp-text"><span class="sp-name">Message the Author</span><span class="sp-sub">@${esc(APP_CONFIG.authorUsername || "")}</span></span>
       </a>`
    : "";

  return `
    <div class="side-title">Navigate</div>
    ${nav}
    ${pinned}
    <div class="side-title">Requests</div>
    <div id="side-requests"><div class="side-empty">Sign in to see friend requests.</div></div>
    <div class="side-title">Friends</div>
    <div id="side-friends"><div class="side-empty">Sign in to see friends.</div></div>`;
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
        <a id="admin-link" href="${ROOT}profile.html" title="Admin profile">Admin · @${esc(APP_CONFIG.authorUsername || "mohak")}</a>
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
}

async function renderSidebarLists() {
  const friendsBox = document.getElementById("side-friends");
  const requestsBox = document.getElementById("side-requests");
  if (!friendsBox || !state.user) return;

  // --- incoming friend requests ---
  try {
    const reqs = await getIncomingRequests(state.user.uid);
    if (!reqs.length) {
      requestsBox.innerHTML = '<div class="side-empty">No pending requests.</div>';
    } else {
      const profiles = await Promise.all(reqs.map((r) => getMyProfile(r.from).catch(() => null)));
      requestsBox.innerHTML = profiles.filter(Boolean).map((u) => `
        <div class="side-request" data-uid="${esc(u.uid)}">
          <a class="side-person" href="${ROOT}profile.html?u=${encodeURIComponent(u.uid)}">
            <img class="avatar avatar-28" src="${avatarUrl(u.avatar)}" alt="">
            <span class="sp-text"><span class="sp-name">${esc(u.displayName)}</span><span class="sp-sub">@${esc(u.username)}</span></span>
          </a>
          <div class="side-request-actions">
            <button class="btn btn-sm btn-primary" data-accept="${esc(u.uid)}" type="button">Accept</button>
            <button class="btn btn-sm" data-decline="${esc(u.uid)}" type="button">Decline</button>
          </div>
        </div>`).join("");

      requestsBox.querySelectorAll("[data-accept]").forEach((b) => b.addEventListener("click", async () => {
        b.disabled = true;
        try { await acceptFriendRequest(state.user.uid, b.dataset.accept); toast("Friend added."); renderSidebarLists(); }
        catch (e) { toast("Could not accept: " + (e.code || e.message)); b.disabled = false; }
      }));
      requestsBox.querySelectorAll("[data-decline]").forEach((b) => b.addEventListener("click", async () => {
        b.disabled = true;
        try { await declineFriendRequest(state.user.uid, b.dataset.decline); renderSidebarLists(); }
        catch (e) { toast("Could not decline: " + (e.code || e.message)); b.disabled = false; }
      }));
    }
  } catch (e) {
    requestsBox.innerHTML = '<div class="side-empty">Could not load requests.</div>';
  }

  // --- friends ---
  try {
    const ids = await getFriends(state.user.uid);
    if (!ids.length) {
      friendsBox.innerHTML = '<div class="side-empty">No friends yet. Find someone from Search people.</div>';
    } else {
      const profiles = await Promise.all(ids.slice(0, 8).map((id) => getMyProfile(id).catch(() => null)));
      friendsBox.innerHTML = profiles.filter(Boolean).map((u) => `
        <a class="side-person" href="${ROOT}chat/?u=${encodeURIComponent(u.uid)}">
          <img class="avatar avatar-28" src="${avatarUrl(u.avatar)}" alt="">
          <span class="sp-text"><span class="sp-name">${esc(u.displayName)}</span><span class="sp-sub">@${esc(u.username)}</span></span>
        </a>`).join("");
    }
  } catch (e) {
    friendsBox.innerHTML = '<div class="side-empty">Could not load friends.</div>';
  }
}

let resolveReady;
const readyPromise = new Promise((r) => { resolveReady = r; });

/** Find the admin account (config.authorUid, or look up @authorUsername) and link to it. */
async function resolveAdmin() {
  let uid = APP_CONFIG.authorUid || "";
  if (!uid && APP_CONFIG.authorUsername && state.user) {
    const u = await findUserByUsername(APP_CONFIG.authorUsername).catch(() => null);
    if (u) uid = u.uid;
  }
  if (uid) {
    const admin = document.getElementById("admin-link");
    if (admin) admin.href = `${ROOT}profile.html?u=${encodeURIComponent(uid)}`;
    const pinned = document.getElementById("pinned-author");
    if (pinned) pinned.href = `${ROOT}chat/?u=${encodeURIComponent(uid)}`;
  }
  return uid;
}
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
  resolveAdmin();
  if (state.user) {
    const sideFriends = document.getElementById("side-friends");
    const sideRequests = document.getElementById("side-requests");
    if (sideFriends) sideFriends.innerHTML = skeleton(2);
    if (sideRequests) sideRequests.innerHTML = skeleton(1);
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
