// Home page — the sign-in landing page.
// Signed-in users never stay here: they are sent straight to /chat/.

import { authReady, esc, toast } from "./shell.js";
import { signInWithGoogle, checkRedirectError, signInErrorHelp } from "./firebase.js";

const $ = (id) => document.getElementById(id);
const STAY = new URLSearchParams(location.search).has("stay");

function showLanding() {
  $("view-logged-out")?.classList.remove("hidden");
}

function showSignInError(err) {
  const box = $("signin-error");
  if (!box) return;
  const { code, message } = signInErrorHelp(err);
  box.innerHTML = `<strong>Google sign-in failed (${esc(code)})</strong><br>${esc(message)}`;
  box.classList.remove("hidden");
  console.error("Sign-in failed:", err);
}

async function startSignIn(btn) {
  if (STAY && btn && btn.dataset.chat === "1") { location.href = "chat/"; return; }
  const box = $("signin-error");
  if (box) box.classList.add("hidden");
  const label = btn ? btn.textContent : "";
  if (btn) { btn.disabled = true; btn.textContent = "Opening Google…"; }
  try {
    await signInWithGoogle(); // resolves with null when it falls back to the redirect flow
  } catch (e) {
    showSignInError(e);
    if (btn) { btn.disabled = false; btn.textContent = label; }
  }
}

// Remembered across page loads so the landing page never flashes the wrong button:
// "Continue with Google" then "Open chat" a second later.
const SIGNED_KEY = "sp-signed-in";

function markSignedIn(on) {
  try { if (on) localStorage.setItem(SIGNED_KEY, "1"); else localStorage.removeItem(SIGNED_KEY); } catch (e) { /* ignore */ }
}

function showOpenChat() {
  for (const id of ["signin-btn", "signin-btn-2"]) {
    const b = $(id);
    if (!b) continue;
    b.textContent = "Open chat";
    b.dataset.chat = "1";
  }
}

async function boot() {
  $("signin-btn")?.addEventListener("click", (e) => startSignIn(e.currentTarget));
  $("signin-btn-2")?.addEventListener("click", (e) => startSignIn(e.currentTarget));

  // already known to be signed in: go straight to the chat, or show "Open chat" at once
  let remembered = false;
  try { remembered = localStorage.getItem(SIGNED_KEY) === "1"; } catch (e) { remembered = false; }
  if (remembered) {
    if (!STAY) { location.replace("chat/"); return; }
    showLanding();
    showOpenChat();
  }

  const st = await authReady();
  if (!st.ready) return;

  if (st.user && !st.profile) { location.replace("setup/"); return; }

  // signed in: normally straight to the chat, but the sidebar "Home" link can ask to stay
  if (st.user && st.profile) {
    markSignedIn(true);
    if (!STAY) { location.replace("chat/"); return; }
    showLanding();
    showOpenChat();
    return;
  }

  markSignedIn(false);
  showLanding();

  const redirectError = await checkRedirectError();
  if (redirectError) showSignInError(redirectError);

  // a sign-in that finishes without leaving the page
  document.addEventListener("sp:auth", (e) => {
    const { user, profile } = e.detail;
    if (!user) return;
    if (profile) location.replace("chat/");
    else location.replace("setup/");
  });
}

boot();
