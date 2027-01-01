// ---------------------------------------------------------------------------
// socialpause — shared layout shell (header, sidebar, footer, theme, search)
// Every page includes this module; it fills the placeholder elements.
// ---------------------------------------------------------------------------

import { APP_CONFIG, isConfigured } from "./config.js";
import { registerDevice } from "./devices.js";
import { registerPush, pushConfigured } from "./push.js";
import {
  initFirebase, fb, waitAuth, onAuthChange, signOutUser,
  getMyProfile, getFriends, getIncomingRequests, hasSentRequest, cancelFriendRequest,
  acceptFriendRequest, declineFriendRequest, findUserByUsername, touchDirectory,
  ensureUsernameClaim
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

// --- winter theme (snow + cooler palette) ----------------------------------
const WINTER_KEY = "sp-winter";
let snowRaf = 0;
let snowFlakes = [];

export function winterOn() {
  try { return localStorage.getItem(WINTER_KEY) !== "off"; } catch (e) { return true; }
}

export function setWinter(on) {
  try { localStorage.setItem(WINTER_KEY, on ? "on" : "off"); } catch (e) { /* ignore */ }
  applyWinter();
}

function applyWinter() {
  const on = winterOn();
  if (on) document.documentElement.setAttribute("data-season", "winter");
  else document.documentElement.removeAttribute("data-season");
  if (on) startSnow(); else stopSnow();
}

function stopSnow() {
  cancelAnimationFrame(snowRaf);
  snowRaf = 0;
  const c = document.getElementById("snow");
  if (c) c.remove();
  snowFlakes = [];
}

function startSnow() {
  if (snowRaf) return;
  if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

  const canvas = document.createElement("canvas");
  canvas.id = "snow";
  canvas.setAttribute("aria-hidden", "true");
  document.body.appendChild(canvas);
  const ctx = canvas.getContext("2d");

  const resize = () => {
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
  };
  resize();
  window.addEventListener("resize", resize);

  const count = Math.min(90, Math.round(window.innerWidth / 16));
  snowFlakes = Array.from({ length: count }, () => ({
    x: Math.random() * canvas.width,
    y: Math.random() * canvas.height,
    r: 1 + Math.random() * 2.6,
    vy: 0.4 + Math.random() * 1.1,
    vx: -0.4 + Math.random() * 0.8,
    sway: Math.random() * Math.PI * 2
  }));

  const tick = () => {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const dark = document.documentElement.getAttribute("data-theme") === "dark";
    ctx.fillStyle = dark ? "rgba(226,236,247,0.75)" : "rgba(255,255,255,0.95)";
    for (const f of snowFlakes) {
      f.sway += 0.01;
      f.x += f.vx + Math.sin(f.sway) * 0.5;
      f.y += f.vy;
      if (f.y > canvas.height + 5) { f.y = -5; f.x = Math.random() * canvas.width; }
      if (f.x > canvas.width + 5) f.x = -5;
      if (f.x < -5) f.x = canvas.width + 5;
      ctx.beginPath();
      ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
      ctx.fill();
    }
    snowRaf = requestAnimationFrame(tick);
  };
  tick();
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
  snow: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 2v20M4.2 6.5l15.6 11M19.8 6.5L4.2 17.5"/><path d="M12 6l2-2M12 6l-2-2M12 18l2 2M12 18l-2 2"/></svg>',
  back: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 12H5"/><path d="M11 6l-6 6 6 6"/></svg>',
  logo: `<img class="brand-logo" src="${ROOT}assets/img/logo-mark.png" alt="">`,
  home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5L12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/></svg>',
  chat: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a8 8 0 01-8 8H7l-4 3V12a8 8 0 018-8h2a8 8 0 018 8z"/></svg>',
  user: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-8 8-8s8 3.6 8 8"/></svg>',
  gear: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/></svg>',
  chevronLeft: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg>',
  sideClose: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/><path d="M16.5 9.5L14 12l2.5 2.5"/></svg>',
  sideOpen: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/><path d="M14 9.5L16.5 12 14 14.5"/></svg>',
  install: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12"/><path d="M7 11l5 5 5-5"/><path d="M4 21h16"/></svg>',
  chess: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 3h6l-1 4h-4L9 3z"/><path d="M8 7h8l-1 5H9L8 7z"/><path d="M9 12h6l1 5H8l1-5z"/><path d="M7 17h10v4H7z"/></svg>',
};

function headerHtml() {
  const p = state.profile;
  return `
    <button class="btn btn-icon sidebar-toggle" id="sidebar-toggle" type="button" aria-label="Toggle sidebar" title="Toggle sidebar ( [ )">${document.body.classList.contains("sidebar-collapsed") ? ICON.sideOpen : ICON.sideClose}</button>
    <a class="brand" href="${ROOT}?stay=1">${ICON.logo}<span>${esc(APP_CONFIG.appName)}</span></a>
    <div class="header-actions">
      <button class="btn btn-icon winter-btn" id="winter-toggle" type="button" aria-label="Toggle winter theme" title="Winter theme">${ICON.snow}</button>
      <button class="btn btn-icon" id="theme-toggle" aria-label="Toggle theme">${document.documentElement.getAttribute("data-theme") === "dark" ? ICON.sun : ICON.moon}</button>
      ${p ? `
      <div class="profile-menu">
        <button id="profile-menu-btn" aria-label="Profile menu">
          <img class="avatar avatar-36" src="${avatarUrl(p.avatar)}" alt="">
        </button>
        <div class="menu" id="profile-menu" hidden>
          <div class="menu-head"><strong>${esc(p.displayName)}</strong><span>@${esc(p.username)}</span></div>
          <a href="${ROOT}profile/">My profile</a>
          <a href="${ROOT}settings/">Settings</a>
          <a href="${ROOT}contact/">Contact &amp; support</a>
        </div>
      </div>` : `
      ${state.ready
        ? `<button class="btn btn-sm btn-primary" id="header-signin" type="button">Sign in</button>`
        : `<span class="header-skeleton" aria-hidden="true"></span>`}`}
    </div>`;
}

function sidebarHtml() {
  const main = [
    { page: "home", href: `${ROOT}?stay=1`, label: "Home", icon: ICON.home },
    { page: "chat", href: `${ROOT}chat/`, label: "Chat", icon: ICON.chat },
    { page: "search", href: `${ROOT}search/`, label: "Search people", icon: ICON.search },
    { page: "chess", href: `${ROOT}chess/`, label: "Chess", icon: ICON.chess }
  ];
  const you = [
    { page: "profile", href: `${ROOT}profile/`, label: "Profile", icon: ICON.user },
    { page: "settings", href: `${ROOT}settings/`, label: "Settings", icon: ICON.gear }
  ];
  const link = (l) => `<a class="side-link${l.page === PAGE ? " active" : ""}" href="${l.href}"${l.page === PAGE ? ' aria-current="page"' : ""} data-tip="${l.label}" title="${l.label}">${l.icon}<span>${l.label}</span></a>`;

  const p = state.profile;
  const account = p
    ? `<a class="side-account" href="${ROOT}profile/" title="Your profile" aria-label="Your profile">
         <img class="avatar avatar-32" src="${avatarUrl(p.avatar)}" alt="">
         <span class="side-account-name">${esc(p.displayName)}</span>
       </a>`
    : `<div class="side-account side-account-empty"><span class="sp-sub">Not signed in</span></div>`;

  return `
    <button class="side-collapse" id="side-collapse" type="button" title="Collapse sidebar ( [ )" aria-label="Collapse sidebar">${ICON.chevronLeft}</button>
    <div class="side-scroll">
      <nav class="side-group" aria-label="Main">
        ${main.map(link).join("")}
        ${you.map(link).join("")}
        <button class="side-link side-install" id="install-app" type="button" data-tip="Install the app" title="Install the app"${isInstalled() ? " hidden" : ""}>${ICON.install}<span>Install app</span></button>
      </nav>
      <div class="side-group" id="side-requests-wrap" hidden>
        <div class="side-title">Requests</div>
        <div id="side-requests"></div>
      </div>
    </div>
    ${account}`;
}

function footerHtml() {
  return `
    <div class="footer-inner">
      <nav class="footer-links">
        <a href="${ROOT}about/">About</a>
        <a href="${ROOT}blogs/">Blog</a>
        <a href="${ROOT}faq/">FAQ</a>
        <a href="${ROOT}terms/">Terms</a>
        <a href="${ROOT}privacy/">Privacy</a>
        <a href="${ROOT}contact/">Contact</a>
        <a id="admin-link" href="${ROOT}${encodeURIComponent(APP_CONFIG.authorUsername || "mohak")}" title="Admin profile">Admin · @${esc(APP_CONFIG.authorUsername || "mohak")}</a>
      </nav>
      <div class="footer-meta">
        <span>&copy; ${new Date().getFullYear()} ${esc(APP_CONFIG.appName)}</span>
        <a class="btn btn-sm" href="${esc(APP_CONFIG.repoUrl)}" target="_blank" rel="noopener">&lt;/&gt; View Source Code</a>
        <span class="build-stamp">v${esc(APP_CONFIG.version || "1.10")}</span>
      </div>
    </div>`;
}

// --- mobile bottom nav (Instagram-style) ------------------------------------
function buildBottomNav() {
  if (document.querySelector(".bottom-nav")) return;
  const items = [
    { page: "home", href: `${ROOT}?stay=1`, label: "Home", icon: ICON.home },
    { page: "search", href: `${ROOT}search/`, label: "Search", icon: ICON.search },
    { page: "chat", href: `${ROOT}chat/`, label: "Chat", icon: ICON.chat },
    { page: "chess", href: `${ROOT}chess/`, label: "Chess", icon: ICON.chess },
    { page: "profile", href: `${ROOT}profile/`, label: "Profile", icon: ICON.user }
  ];
  const nav = document.createElement("nav");
  nav.className = "bottom-nav";
  nav.setAttribute("aria-label", "Main navigation");
  nav.innerHTML = items.map((i) =>
    `<a class="bn-item${i.page === PAGE ? " active" : ""}" href="${i.href}">${i.icon}<span>${i.label}</span></a>`).join("");
  document.body.appendChild(nav);
}

// --- back button -----------------------------------------------------------
const LAST_KEY = "sp-last-page";

function canGoBack() {
  const here = location.pathname + location.search;
  const prev = sessionStorage.getItem(LAST_KEY);
  if (prev && prev !== here) return true;
  try {
    if (document.referrer) {
      const u = new URL(document.referrer);
      if (u.origin === location.origin && u.pathname + u.search !== here) return true;
    }
  } catch (e) { /* ignore */ }
  return false;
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

  // header "Sign in" — on the landing page it starts the same Google flow as the hero button,
  // everywhere else it takes you to the landing page.
  const headerSignin = document.getElementById("header-signin");
  if (headerSignin) headerSignin.addEventListener("click", () => {
    if (PAGE === "home" && document.getElementById("signin-btn")) {
      document.getElementById("signin-btn").click();
    } else {
      location.href = ROOT + "./";
    }
  });

  const winterBtn = document.getElementById("winter-toggle");
  if (winterBtn) {
    winterBtn.classList.toggle("on", winterOn());
    winterBtn.setAttribute("aria-pressed", String(winterOn()));
    winterBtn.addEventListener("click", () => {
      const next = !winterOn();
      setWinter(next);
      winterBtn.classList.toggle("on", next);
      winterBtn.setAttribute("aria-pressed", String(next));
      toast(next ? "Winter theme on" : "Winter theme off");
    });
  }

  const toggle = document.getElementById("sidebar-toggle");
  const syncToggleIcon = () => {
    if (!toggle) return;
    const closed = document.body.classList.contains("sidebar-collapsed");
    toggle.innerHTML = closed ? ICON.sideOpen : ICON.sideClose;
    toggle.setAttribute("aria-expanded", String(!closed));
  };
  const toggleSidebar = () => {
    if (window.matchMedia("(max-width: 900px)").matches) {
      document.body.classList.toggle("sidebar-open");
    } else {
      const collapsed = document.body.classList.toggle("sidebar-collapsed");
      try { localStorage.setItem("sp-sidebar", collapsed ? "closed" : "open"); } catch (e) { /* ignore */ }
      syncToggleIcon();
    }
  };
  if (toggle) toggle.addEventListener("click", toggleSidebar);
  syncToggleIcon();

  const collapseBtn = document.getElementById("side-collapse");
  if (collapseBtn) collapseBtn.addEventListener("click", () => {
    if (window.matchMedia("(max-width: 900px)").matches) document.body.classList.remove("sidebar-open");
    else document.body.dispatchEvent(new CustomEvent("sp:toggle-sidebar"));
  });


  // keyboard: "[" (or Ctrl/Cmd+B) opens/closes the sidebar — attached once
  if (!window.__spSidebarKey) {
  window.__spSidebarKey = true;
  document.addEventListener("keydown", (e) => {
    const t = e.target;
    const typing = t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable);
    const chord = (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "b";
    if (typing && !chord) return;
    if (e.key === "[" || chord) {
      e.preventDefault();
      document.body.dispatchEvent(new CustomEvent("sp:toggle-sidebar"));
    }
  });
  document.body.addEventListener("sp:toggle-sidebar", () => {
    if (window.matchMedia("(max-width: 900px)").matches) {
      document.body.classList.toggle("sidebar-open");
    } else {
      const collapsed = document.body.classList.toggle("sidebar-collapsed");
      try { localStorage.setItem("sp-sidebar", collapsed ? "closed" : "open"); } catch (err) { /* ignore */ }
      const t = document.getElementById("sidebar-toggle");
      if (t) { t.innerHTML = collapsed ? ICON.sideOpen : ICON.sideClose; t.setAttribute("aria-expanded", String(!collapsed)); }
    }
  });
  }

  const closeSidebar = document.getElementById("sidebar-close");
  if (closeSidebar) closeSidebar.addEventListener("click", () => {
    document.body.classList.remove("sidebar-open");
    document.body.classList.add("sidebar-collapsed");
    try { localStorage.setItem("sp-sidebar", "closed"); } catch (e) { /* ignore */ }
  });

  // close the sidebar the moment any link is used (including bottom-nav → chat/),
  // and on Escape
  document.addEventListener("click", (e) => {
    if (e.target.closest("a")) document.body.classList.remove("sidebar-open");
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") document.body.classList.remove("sidebar-open");
  });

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
  const requestsBox = document.getElementById("side-requests");
  const wrap = document.getElementById("side-requests-wrap");
  if (!state.user || !requestsBox || !wrap) return;

  let html = "";
  let count = 0;

  // --- incoming friend requests ---
  try {
    const reqs = await getIncomingRequests(state.user.uid);
    count += reqs.length;
    if (reqs.length) {
      const profiles = await Promise.all(reqs.map((r) => getMyProfile(r.from).catch(() => null)));
      html += profiles.filter(Boolean).map((u) => `
        <div class="side-request" data-uid="${esc(u.uid)}">
          <a class="side-person" href="${ROOT}${encodeURIComponent(u.username)}">
            <img class="avatar avatar-28" src="${avatarUrl(u.avatar)}" alt="">
            <span class="sp-text"><span class="sp-name">${esc(u.displayName)}</span><span class="sp-sub">@${esc(u.username)}</span></span>
          </a>
          <div class="side-request-actions">
            <button class="btn btn-sm btn-primary" data-accept="${esc(u.uid)}" type="button">Accept</button>
            <button class="btn btn-sm" data-decline="${esc(u.uid)}" type="button">Decline</button>
          </div>
        </div>`).join("");
    }
  } catch (e) { /* ignore */ }

  // --- requests you sent, still waiting ---
  try {
    let outgoing = [];
    try { outgoing = JSON.parse(localStorage.getItem("sp-outgoing") || "[]"); } catch (e) { outgoing = []; }
    if (outgoing.length) {
      const still = [];
      for (const uid of outgoing) {
        const pending = await hasSentRequest(state.user.uid, uid).catch(() => false);
        if (pending) still.push(uid);
      }
      if (still.length !== outgoing.length) {
        try { localStorage.setItem("sp-outgoing", JSON.stringify(still)); } catch (e) { /* ignore */ }
      }
      count += still.length;
      if (still.length) {
        const profiles = (await Promise.all(still.map((id) => getMyProfile(id).catch(() => null)))).filter(Boolean);
        html += profiles.map((u) => `
          <div class="side-request waiting" data-uid="${esc(u.uid)}">
            <a class="side-person" href="${ROOT}${encodeURIComponent(u.username)}">
              <img class="avatar avatar-28" src="${avatarUrl(u.avatar)}" alt="">
              <span class="sp-text"><span class="sp-name">${esc(u.displayName)}</span><span class="sp-sub">Waiting for them to accept</span></span>
            </a>
            <div class="side-request-actions">
              <button class="btn btn-sm" data-cancel-request="${esc(u.uid)}" type="button">Cancel</button>
            </div>
          </div>`).join("");
      }
    }
  } catch (e) { /* outgoing list is best-effort */ }

  wrap.hidden = count === 0;           // no "no requests" noise when there is nothing to do
  requestsBox.innerHTML = html;

  requestsBox.querySelectorAll("[data-accept]").forEach((b) => b.addEventListener("click", async () => {
    b.disabled = true;
    try { await acceptFriendRequest(state.user.uid, b.dataset.accept); toast("Friend added."); renderSidebarLists(); }
    catch (e) { toast("Could not accept: " + (e.message || e.code)); b.disabled = false; }
  }));
  requestsBox.querySelectorAll("[data-decline]").forEach((b) => b.addEventListener("click", async () => {
    b.disabled = true;
    try { await declineFriendRequest(state.user.uid, b.dataset.decline); renderSidebarLists(); }
    catch (e) { toast("Could not decline: " + (e.message || e.code)); b.disabled = false; }
  }));
  requestsBox.querySelectorAll("[data-cancel-request]").forEach((b) => b.addEventListener("click", async () => {
    b.disabled = true;
    try {
      await cancelFriendRequest(state.user.uid, b.dataset.cancelRequest);
      const left = JSON.parse(localStorage.getItem("sp-outgoing") || "[]").filter((x) => x !== b.dataset.cancelRequest);
      localStorage.setItem("sp-outgoing", JSON.stringify(left));
      toast("Request cancelled.");
      renderSidebarLists();
    } catch (e) { toast("Could not cancel: " + (e.code || e.message)); b.disabled = false; }
  }));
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
    if (admin) admin.href = `${ROOT}${encodeURIComponent(APP_CONFIG.authorUsername || uid)}`;  // short link: /<username>
    const pinned = document.getElementById("pinned-author");
    if (pinned) pinned.href = `${ROOT}chat/?u=${encodeURIComponent(uid)}`;
  }
  return uid;
}
export function authReady() { return readyPromise; }

function addSkipLink() {
  if (document.querySelector(".skip-link")) return;
  const main = document.querySelector("main");
  if (main && !main.id) main.id = "main";
  const a = document.createElement("a");
  a.className = "skip-link";
  a.href = "#main";
  a.textContent = "Skip to content";
  document.body.insertBefore(a, document.body.firstChild);
}

async function boot() {
  applyTheme(currentTheme());
  applyWinter();
  addSkipLink();

  const header = document.getElementById("site-header");
  const sidebar = document.getElementById("site-sidebar");
  const footer = document.getElementById("site-footer");
  if (header) header.innerHTML = headerHtml();
  if (sidebar) sidebar.innerHTML = sidebarHtml();
  if (footer) footer.innerHTML = footerHtml();

  if (!isConfigured()) {
    if (header) header.innerHTML = `
      <button class="btn btn-icon sidebar-toggle" id="sidebar-toggle" type="button" aria-label="Toggle sidebar" title="Toggle sidebar ( [ )">${document.body.classList.contains("sidebar-collapsed") ? ICON.sideOpen : ICON.sideClose}</button>
      <a class="brand" href="${ROOT}?stay=1">${ICON.logo}<span>${esc(APP_CONFIG.appName)}</span></a>
      <div class="header-actions">
        <button class="btn btn-icon" id="theme-toggle" aria-label="Toggle theme">${document.documentElement.getAttribute("data-theme") === "dark" ? ICON.sun : ICON.moon}</button>
      </div>`;
    if (sidebar) sidebar.innerHTML = `<div class="side-title">Navigate</div>
      <a class="side-link" href="${ROOT}./">${ICON.home}Home</a>
      <a class="side-link" href="${ROOT}about/">${ICON.user}About</a>
      <a class="side-link" href="${ROOT}faq/">${ICON.chat}FAQ</a>`;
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

  state.ready = true;                       // auth is settled — the header can be drawn for real
  if (header) header.innerHTML = headerHtml();
  if (sidebar) sidebar.innerHTML = sidebarHtml();
  wireHeader();
  initMotion();
  buildBottomNav();

  // open by default — only a deliberate close is remembered
  try { if (localStorage.getItem("sp-sidebar") === "closed") document.body.classList.add("sidebar-collapsed"); } catch (e) { /* ignore */ }
  try { sessionStorage.setItem(LAST_KEY, location.pathname + location.search); } catch (e) { /* ignore */ }
  resolveReady(state);
  resolveAdmin();
  if (state.user) renderSidebarLists();

  wireInstall();
  registerServiceWorker();
  if (state.user) registerDevice(state.user.uid);
  if (state.user && state.profile) touchDirectory(state.user, state.profile);
  // older accounts claim their @handle in /usernames on the first sign-in after the update
  if (state.user && state.profile) ensureUsernameClaim(state.user.uid, state.profile.username);
  // refresh this browser's FCM token (no-op until push is configured and allowed)
  if (state.user) registerPush(state.user.uid);
  try { if (state.user) localStorage.setItem("sp-signed-in", "1"); else localStorage.removeItem("sp-signed-in"); } catch (e) { /* ignore */ }
  if (state.user) maybeAskNotifications();

  let lastUid = state.user ? state.user.uid : null;
  onAuthChange(async (user) => {
    const uid = user ? user.uid : null;
    if (uid === lastUid) return; // ignore the immediate echo of the current state
    lastUid = uid;
    try { if (user) localStorage.setItem("sp-signed-in", "1"); else localStorage.removeItem("sp-signed-in"); } catch (e) { /* ignore */ }
    state.user = user;
    state.profile = user ? await getMyProfile(user.uid).catch(() => null) : null;
    if (header) header.innerHTML = headerHtml();
    wireHeader();
    document.dispatchEvent(new CustomEvent("sp:auth", { detail: state }));
  });
}


  
// ---------------------------------------------------------------------------
// PWA: install button + service worker
// ---------------------------------------------------------------------------
let installEvent = null;

function isInstalled() {
  try {
    return (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) || navigator.standalone === true;
  } catch (e) { return false; }
}

function installHelp() {
  const ua = navigator.userAgent || "";
  if (/Android/.test(ua)) return "Chrome: ⋮ menu → <strong>Add to Home screen</strong> / <strong>Install app</strong>.";
  if (/iPhone|iPad|iPod/.test(ua)) return "Safari: <strong>Share</strong> → <strong>Add to Home Screen</strong>.";
  if (/Mac OS X/.test(ua) && /Safari\//.test(ua) && !/Chrome/.test(ua)) return "Safari: <strong>File</strong> → <strong>Add to Dock</strong>.";
  return "Chrome / Edge: the <strong>install icon</strong> in the address bar, or menu → <strong>Install Social Pause</strong>.";
}

function openInstallPopup() {
  if (document.getElementById("install-popup")) return;
  const canPrompt = !!installEvent;
  const el = document.createElement("div");
  el.id = "install-popup";
  el.className = "modal-backdrop";
  el.innerHTML = `
    <div class="modal" role="dialog" aria-modal="true" aria-labelledby="ip-title">
      <h3 id="ip-title">Install Social Pause</h3>
      <p>Add it to your home screen or desktop — it opens like an app, full screen, and keeps working when the network drops.</p>
      <p class="muted small">${canPrompt ? "No browser tabs, no address bar." : installHelp()}</p>
      <div class="modal-actions">
        ${canPrompt
          ? '<button class="btn btn-primary" id="ip-install" type="button">Install now</button>'
          : '<button class="btn btn-primary" id="ip-how" type="button">How to install</button>'}
        <button class="btn" id="ip-close" type="button">${canPrompt ? "Not now" : "Got it"}</button>
      </div>
      <div class="install-steps hidden" id="ip-steps">
        <p><strong>Android (Chrome):</strong> ⋮ menu → <em>Add to Home screen</em>.</p>
        <p><strong>iPhone (Safari):</strong> Share → <em>Add to Home Screen</em>.</p>
        <p><strong>Desktop (Chrome / Edge):</strong> the install icon in the address bar, or menu → <em>Install Social Pause</em>.</p>
      </div>
    </div>`;
  document.body.appendChild(el);

  const close = () => el.remove();
  el.querySelector("#ip-close").addEventListener("click", close);
  el.querySelector("#ip-how")?.addEventListener("click", () => {
    el.querySelector("#ip-steps").classList.toggle("hidden");
  });
  el.addEventListener("click", (e) => { if (e.target === el) close(); });
  el.querySelector("#ip-install")?.addEventListener("click", async () => {
    if (!installEvent) return close();
    installEvent.prompt();
    const choice = await installEvent.userChoice.catch(() => null);
    if (choice && choice.outcome === "accepted") {
      const btn = document.getElementById("install-app");
      if (btn) btn.hidden = true;
      toast("Installing — look for Social Pause on your home screen.");
    }
    installEvent = null;
    close();
  });
}

function wireInstall() {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    installEvent = e;
    const btn = document.getElementById("install-app");
    if (btn) btn.hidden = false;
  });
  window.addEventListener("appinstalled", () => {
    installEvent = null;
    const btn = document.getElementById("install-app");
    if (btn) btn.hidden = true;
    toast("Installed — you can open Social Pause from your home screen.");
  });
  document.addEventListener("click", (e) => {
    if (e.target.closest("#install-app")) openInstallPopup();
  });
}

function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) return;
  window.addEventListener("load", () => {
    try {
      const swUrl = new URL(ROOT + "sw.js", location.href).href;
      const scope = new URL(ROOT, location.href).href;
      navigator.serviceWorker.register(swUrl, { scope }).catch(() => {});
    } catch (e) { /* not fatal */ }
  });
}

// ---------------------------------------------------------------------------
// notifications: ask once, with a proper prompt instead of a surprise dialog
// ---------------------------------------------------------------------------
function maybeAskNotifications() {
  if (!("Notification" in window)) return;
  if (Notification.permission !== "default") return;
  let asked = false;
  try { asked = localStorage.getItem("sp-notify-asked") === "1"; } catch (e) { /* ignore */ }
  if (asked || document.getElementById("notify-ask")) return;

  const bar = document.createElement("div");
  bar.id = "notify-ask";
  bar.className = "notify-ask";
  bar.setAttribute("role", "dialog");
  bar.setAttribute("aria-label", "Enable notifications");
  bar.innerHTML = `
    <span class="na-text">${pushConfigured()
      ? "Get a notification when a message arrives — even when socialpause is closed."
      : "Get a notification when a message arrives — only while this tab is in the background."}</span>
    <button class="btn btn-sm btn-primary" id="na-yes" type="button">Enable</button>
    <button class="btn btn-sm" id="na-no" type="button">Not now</button>`;
  document.body.appendChild(bar);

  const close = (remember) => {
    if (remember) { try { localStorage.setItem("sp-notify-asked", "1"); } catch (e) { /* ignore */ } }
    bar.remove();
  };
  bar.querySelector("#na-no").addEventListener("click", () => close(true));
  bar.querySelector("#na-yes").addEventListener("click", async () => {
    try {
      const perm = await Notification.requestPermission();
      if (perm === "granted") {
        localStorage.setItem("sp-notify", "on");
        if (state.user) await registerPush(state.user.uid);
        toast("Notifications on.");
      } else {
        toast("Notifications stay off — you can turn them on from Settings.");
      }
    } catch (e) { /* ignore */ }
    close(true);
  });
}

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
else boot();
