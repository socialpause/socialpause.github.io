// Logged-out page — where "Log out" in Settings lands.
// One job: sign back in with Google, or go home.

import { authReady, esc, ROOT } from "./shell.js";
import { signInWithGoogle, signInErrorHelp } from "./firebase.js";

const $ = (id) => document.getElementById(id);

function showError(err) {
  const box = $("loggedout-error");
  if (!box) return;
  const { code, message } = signInErrorHelp(err);
  box.innerHTML = `<strong>Google sign-in failed (${esc(code)})</strong><br>${esc(message)}`;
  box.hidden = false;
}

async function boot() {
  const btn = $("signin-again");
  btn?.addEventListener("click", async () => {
    btn.disabled = true;
    const label = btn.querySelector("span");
    if (label) label.textContent = "Opening Google…";
    try {
      const user = await signInWithGoogle();
      if (user) location.replace(ROOT + "chat/");
    } catch (e) {
      showError(e);
      btn.disabled = false;
      if (label) label.textContent = "Sign in with Google";
    }
  });

  // if this browser is already signed in (another tab), just go to the chat
  const st = await authReady().catch(() => null);
  if (st && st.ready && st.user && st.profile) location.replace(ROOT + "chat/");
}

boot();
