// Onboarding / setup page — first-time profile + key pair generation.

import { state, authReady, avatarUrl, toast, ROOT } from "./shell.js";
import { fs, fb, saveLocalPrivateKey, publicPartOf, claimUsername, releaseUsername } from "./firebase.js";
import { generateIdentity } from "./crypto.js";

const $ = (id) => document.getElementById(id);
const USERNAME_RE = /^[A-Za-z0-9_]{3,20}$/;
let chosenAvatar = "avatar-1";

function buildPicker() {
  const picker = $("avatar-picker");
  picker.innerHTML = "";
  for (let i = 1; i <= 12; i++) {
    const id = "avatar-" + i;
    const b = document.createElement("button");
    b.type = "button";
    b.className = i === 1 ? "selected" : "";
    b.dataset.avatar = id;
    b.innerHTML = `<img src="${avatarUrl(id)}" alt="Avatar ${i}">`;
    b.addEventListener("click", () => {
      chosenAvatar = id;
      picker.querySelectorAll("button").forEach((n) => n.classList.remove("selected"));
      b.classList.add("selected");
    });
    picker.appendChild(b);
  }
}

function fail(msg) {
  const el = $("setup-error");
  el.textContent = msg;
  el.classList.remove("hidden");
}

async function usernameTaken(username) {
  // usernames/<handle> is the real claim (one doc per handle)
  const snap = await fs.getDoc(fs.doc("usernames", username));
  return snap.exists();
}

async function boot() {
  buildPicker();

  $("displayName").addEventListener("input", (e) => { $("dn-count").textContent = e.target.value.length; });
  $("bio").addEventListener("input", (e) => { $("bio-count").textContent = e.target.value.length; });

  const st = await authReady();
  if (!st.ready) return;

  if (!st.user) { location.replace(ROOT + "./"); return; }
  if (st.profile) { location.replace("chat/"); return; }

  $("setup-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    $("setup-error").classList.add("hidden");

    const username = $("username").value.trim().toLowerCase();
    const displayName = $("displayName").value.trim();
    const bio = $("bio").value.trim();

    if (!USERNAME_RE.test(username)) return fail("Username must be 3–20 characters: letters, numbers and underscores only.");
    if (!displayName) return fail("Please enter a display name.");
    if (displayName.length > 30) return fail("Display name must be 30 characters or fewer.");
    if (bio.length > 150) return fail("Bio must be 150 characters or fewer.");

    const btn = $("setup-submit");
    btn.disabled = true;
    btn.textContent = "Creating profile…";

    try {
      if (await usernameTaken(username)) {
        btn.disabled = false;
        btn.textContent = "Create my profile";
        return fail("That username is already taken. Try another.");
      }

      // claim the handle first — usernames/<handle> is what makes it unique,
      // and the create fails if someone else already holds it
      try {
        await claimUsername(st.user.uid, username);
      } catch (err) {
        btn.disabled = false;
        btn.textContent = "Create my profile";
        return fail(err.code === "username-taken" ? err.message : "Could not claim that username: " + (err.message || err.code));
      }

      const identity = await generateIdentity();
      await saveLocalPrivateKey(st.user.uid, identity.privateJwk);

      try {
        await fs.setDoc(fs.doc("users", st.user.uid), {
          username,
          displayName,
          bio,
          avatar: chosenAvatar,
          createdAt: fs.serverTimestamp(),
          publicKey: publicPartOf(identity.privateJwk)
        });
      } catch (err) {
        // do not leave the handle claimed by an account with no profile
        await releaseUsername(username);
        throw err;
      }

      toast("Profile created.");
      location.href = ROOT + "./";
    } catch (err) {
      console.error(err);
      btn.disabled = false;
      btn.textContent = "Create my profile";
      fail("Could not save your profile: " + (err.message || err.code || err));
    }
  });
}

boot();
