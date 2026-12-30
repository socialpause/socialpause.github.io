// Home page — the sign-in landing page.
// Signed-in users never stay here: they are sent straight to /chat/.

import { authReady, esc, toast } from "./shell.js";
import { signInWithGoogle, checkRedirectError, signInErrorHelp } from "./firebase.js";

const $ = (id) => document.getElementById(id);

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

async function boot() {
  $("signin-btn")?.addEventListener("click", (e) => startSignIn(e.currentTarget));
  $("signin-btn-2")?.addEventListener("click", (e) => startSignIn(e.currentTarget));

  const st = await authReady();
  if (!st.ready) return;

  if (st.user && st.profile) { location.replace("chat/"); return; }
  if (st.user && !st.profile) { location.replace("setup.html"); return; }

  showLanding();

  const redirectError = await checkRedirectError();
  if (redirectError) showSignInError(redirectError);

  // a sign-in that finishes without leaving the page
  document.addEventListener("sp:auth", (e) => {
    const { user, profile } = e.detail;
    if (!user) return;
    if (profile) location.replace("chat/");
    else location.replace("setup.html");
  });
}

boot();
