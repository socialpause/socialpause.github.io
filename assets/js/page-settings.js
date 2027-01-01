// Settings page — cache export/clear, key backup/restore, theme, logout.

import { state, authReady, toast, winterOn, setWinter, ROOT, avatarUrl } from "./shell.js";
import { signOutUser, getLocalPrivateKey, saveLocalPrivateKey, fs, deleteMyAccount } from "./firebase.js";
import { idbGetAll, idbClear, idbDelete } from "./idb.js";
import { makeRestoreCode, normalizeCode, wrapWithCode, unwrapWithCode } from "./keybackup.js";
import { listDevices, forgetDevice } from "./devices.js";
import { registerPush, unregisterPush } from "./push.js";

const $ = (id) => document.getElementById(id);

function download(filename, text) {
  const blob = new Blob([text], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

async function refreshCacheCount() {
  try {
    const rows = await idbGetAll("messages");
    $("cache-count").textContent = rows.length;
  } catch (e) {
    $("cache-count").textContent = "?";
  }
}

/** The little profile strip at the top of Settings. */
function fillHero(st) {
  const p = st.profile;
  if (!p) return;
  const av = $("set-avatar");
  if (av) av.src = avatarUrl(p.avatar);
  const name = $("set-name");
  if (name) name.textContent = p.displayName;
  const sub = $("set-sub");
  if (sub) sub.textContent = "@" + p.username + (p.bio ? " · " + p.bio : "");
}

/** Privacy & security dashboard: real state, not a green tick for decoration. */
async function renderSecurity(st) {
  const set = (id, text, state) => {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
    const dot = document.getElementById(id + "-dot");
    if (dot) dot.dataset.state = state;
  };
  if (!st || !st.user) return;

  // encryption — this is a property of the code, not of the account
  set("sec-enc", "On — every message is encrypted in this browser (ECDH P-256 → HKDF → AES-GCM 256) before it is sent.", "ok");

  // is the private key actually here?
  let hasKey = false;
  try { hasKey = !!(await getLocalPrivateKey(st.user.uid)); } catch (e) { hasKey = false; }
  if (hasKey) set("sec-key", "Present in this browser. It never leaves this device.", "ok");
  else set("sec-key", "Not found on this device — open a chat to create one, or restore your backup below.", "warn");

  // backup
  let backed = 0;
  try { backed = Number(localStorage.getItem("sp-key-backup-at") || 0); } catch (e) { backed = 0; }
  if (backed) set("sec-backup", "Downloaded " + new Date(backed).toLocaleDateString() + " on this device. Keep the file private.", "ok");
  else set("sec-backup", "No backup downloaded yet. Use “Back up key” below — without it, a cleared browser means unreadable history.", "warn");

  // account
  const email = st.user.email || "Google account";
  const verified = st.user.emailVerified ? "" : " (email not verified)";
  set("sec-account", "Signed in with Google as " + email + verified + ". Delete your account any time below.", "ok");
}


// ---------------------------------------------------------------------------
// where you're logged in
// ---------------------------------------------------------------------------
function ago(ms) {
  if (!ms) return "unknown";
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (s < 60) return "just now";
  if (s < 3600) return Math.round(s / 60) + " min ago";
  if (s < 86400) return Math.round(s / 3600) + " h ago";
  return new Date(ms).toLocaleDateString();
}

async function renderDevices(st) {
  const box = $("device-list");
  if (!box) return;
  const rows = await listDevices(st.user.uid);
  if (!rows.length) {
    box.innerHTML = '<div class="muted small">No other browser is signed in.</div>';
    return;
  }
  box.innerHTML = rows.map((d) => `
    <div class="device-row${d.thisOne ? " this" : ""}">
      <div class="device-text">
        <div class="sr-label">${d.label}${d.thisOne ? ' <span class="device-tag">this device</span>' : ""}</div>
        <div class="sr-desc">Last active ${ago(d.lastSeen)}</div>
      </div>
      ${d.thisOne ? "" : `<button class="btn btn-sm" data-forget="${d.id}" type="button">Remove</button>`}
    </div>`).join("");

  box.querySelectorAll("[data-forget]").forEach((b) => b.addEventListener("click", async () => {
    b.disabled = true;
    try { await forgetDevice(st.user.uid, b.dataset.forget); toast("Removed from the list."); renderDevices(st); }
    catch (e) { toast("Could not remove: " + (e.message || e.code)); b.disabled = false; }
  }));
}

// ---------------------------------------------------------------------------
// restore code
// ---------------------------------------------------------------------------
function wireRestoreCode(st) {
  const makeBtn = $("make-code");
  const useBtn = $("use-code");
  const input = $("code-input");
  if (!makeBtn || !useBtn) return;

  makeBtn.addEventListener("click", async () => {
    makeBtn.disabled = true;
    try {
      const jwk = await getLocalPrivateKey(st.user.uid);
      if (!jwk) { toast("No key on this browser — open a chat first, or restore your key file."); return; }
      const code = makeRestoreCode();
      const blob = await wrapWithCode(jwk, code);
      await fs.setDoc(fs.doc("users", st.user.uid, "keyBackup", "current"), {
        blob, updatedAt: fs.serverTimestamp()
      });
      $("code-value").textContent = code;
      $("code-out").classList.remove("hidden");
      toast("Restore code created — copy it now, it is shown only once.");
    } catch (e) {
      toast("Could not create the code: " + (e.message || e.code));
    } finally { makeBtn.disabled = false; }
  });

  $("code-copy")?.addEventListener("click", async () => {
    const code = $("code-value").textContent;
    try { await navigator.clipboard.writeText(code); toast("Code copied."); }
    catch (e) { toast(code); }
  });

  useBtn.addEventListener("click", async () => {
    const code = normalizeCode(input.value);
    if (code.length < 8) return toast("That code looks too short.");
    useBtn.disabled = true;
    try {
      const snap = await fs.getDoc(fs.doc("users", st.user.uid, "keyBackup", "current"));
      if (!snap.exists()) { toast("No restore code has been created yet. Create one on the browser that has your key."); return; }
      const jwk = await unwrapWithCode(snap.data().blob, code);
      if (jwk.kty !== "EC" || jwk.crv !== "P-256" || !jwk.d) throw new Error("That did not decrypt to a key.");
      await saveLocalPrivateKey(st.user.uid, jwk);
      toast("Key restored — reloading your messages…");
      setTimeout(() => location.reload(), 700);
    } catch (e) {
      toast("That code did not work — check it and try again.");
    } finally { useBtn.disabled = false; }
  });
}

async function boot() {
  const st = await authReady();
  if (!st.ready) return;

  if (!st.user) {
    $("settings-gate").classList.remove("hidden");
    return;
  }
  if (!st.profile) { location.href = ROOT + "setup/"; return; }

  $("settings-body").classList.remove("hidden");
  fillHero(st);
  refreshCacheCount();
  renderSecurity(st);
  renderDevices(st);
  wireRestoreCode(st);

  const myUid = st.user.uid;
  const myUsername = (st.profile.username || "").toLowerCase();

  // notifications switch
  const notifySwitch = $("notify-switch");
  if (notifySwitch) {
    const syncNotify = () => {
      const on = localStorage.getItem("sp-notify") === "on";
      notifySwitch.setAttribute("aria-checked", String(on));
    };
    syncNotify();
    notifySwitch.addEventListener("click", async () => {
      const on = localStorage.getItem("sp-notify") === "on";
      if (on) {
        localStorage.setItem("sp-notify", "off");
        syncNotify();
        unregisterPush(myUid);          // stop background pushes to this browser too
        toast("Notifications off");
        return;
      }
      if (!("Notification" in window)) return toast("This browser has no notifications.");
      const perm = await Notification.requestPermission();
      if (perm === "granted") {
        localStorage.setItem("sp-notify", "on");
        await registerPush(myUid);      // FCM token, so closed-app pushes work
        toast("Notifications on");
      }
      else toast("Permission denied by the browser.");
      syncNotify();
    });
  }

  // winter theme switch
  const winterSwitch = $("winter-switch");
  if (winterSwitch) {
    winterSwitch.setAttribute("aria-checked", String(winterOn()));
    winterSwitch.addEventListener("click", () => {
      const next = !winterOn();
      setWinter(next);
      winterSwitch.setAttribute("aria-checked", String(next));
      toast(next ? "Winter theme on" : "Winter theme off");
    });
  }

  $("theme-btn").addEventListener("click", () => {
    const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    try { localStorage.setItem("sp-theme", next); } catch (e) { /* ignore */ }
    toast(next === "dark" ? "Dark theme on" : "Light theme on");
  });

  $("export-cache").addEventListener("click", async () => {
    const rows = await idbGetAll("messages");
    download(`socialpause-cache-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify({
      exportedAt: new Date().toISOString(),
      uid: st.user.uid,
      messages: rows
    }, null, 2));
    toast("Cache exported.");
  });

  $("clear-cache").addEventListener("click", async () => {
    if (!confirm("Clear all decrypted messages stored on this device?")) return;
    await idbClear("messages");
    await refreshCacheCount();
    toast("Local cache cleared.");
  });

  $("backup-key").addEventListener("click", async () => {
    const jwk = await getLocalPrivateKey(st.user.uid);
    if (!jwk) return toast("No local key found. Open a chat to create one.");
    download(`socialpause-key-${st.user.uid.slice(0, 6)}.json`, JSON.stringify({
      type: "socialpause-private-key",
      uid: st.user.uid,
      createdAt: new Date().toISOString(),
      privateJwk: jwk
    }, null, 2));
    try { localStorage.setItem("sp-key-backup-at", String(Date.now())); } catch (e) { /* ignore */ }
    toast("Key backup downloaded. Keep the file private.");
    renderSecurity(st);
  });

  $("restore-btn").addEventListener("click", () => $("restore-key").click());
  $("restore-key").addEventListener("change", async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      const jwk = data.privateJwk || data;
      if (jwk.kty !== "EC" || jwk.crv !== "P-256" || !jwk.d) throw new Error("Not a socialpause key file.");
      if (data.uid && data.uid !== st.user.uid) throw new Error("This key belongs to a different account.");
      await saveLocalPrivateKey(st.user.uid, jwk);
      toast("Key restored on this browser.");
      renderSecurity(st);
    } catch (err) {
      toast("Restore failed: " + err.message);
    }
    e.target.value = "";
  });

  // --- delete account: type your username, then Google asks you to confirm ---
  const dModal = $("delete-modal");
  const dInput = $("delete-username");
  const dConfirm = $("delete-confirm");
  const dError = $("delete-error");

  const closeDelete = () => { dModal.classList.add("hidden"); dInput.value = ""; dConfirm.disabled = true; dError.classList.add("hidden"); };

  $("delete-account").addEventListener("click", () => {
    dModal.classList.remove("hidden");
    dInput.value = "";
    dConfirm.disabled = true;
    dError.classList.add("hidden");
    setTimeout(() => dInput.focus(), 60);
  });
  $("delete-cancel").addEventListener("click", closeDelete);
  dModal.addEventListener("click", (e) => { if (e.target === dModal) closeDelete(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !dModal.classList.contains("hidden")) closeDelete(); });

  dInput.addEventListener("input", () => {
    dConfirm.disabled = dInput.value.trim().replace(/^@/, "").toLowerCase() !== myUsername;
  });

  dConfirm.addEventListener("click", async () => {
    dConfirm.disabled = true;
    dConfirm.textContent = "Waiting for Google…";
    dError.classList.add("hidden");
    try {
      await deleteMyAccount(myUid);
      // wipe the local copy too
      await idbClear("messages").catch(() => {});
      await idbDelete("meta", "privkey:" + myUid).catch(() => {});
      location.href = ROOT + "./";
    } catch (e) {
      const code = e && e.code ? e.code : "";
      const msg = code === "auth/popup-closed-by-user" || code === "auth/cancelled-popup-request"
        ? "The Google confirmation window was closed, so nothing was deleted."
        : code === "auth/requires-recent-login"
          ? "Google wants a fresh sign-in. Log out, sign in again, then retry."
          : "Could not delete the account: " + (e.message || code || e);
      dError.textContent = msg;
      dError.classList.remove("hidden");
      dConfirm.textContent = "Delete forever";
      dConfirm.disabled = false;
      console.error(e);
    }
  });

  // Logging out is deliberately a two-step thing: open the dialog, type your username.
  const modal = $("logout-modal");
  const username = myUsername;
  const confirmBtn = $("logout-confirm");
  const input = $("logout-username");
  const err = $("logout-error");

  const closeModal = () => { modal.classList.add("hidden"); input.value = ""; confirmBtn.disabled = true; err.classList.add("hidden"); };

  $("logout").addEventListener("click", () => {
    modal.classList.remove("hidden");
    input.value = "";
    confirmBtn.disabled = true;
    setTimeout(() => input.focus(), 60);
  });
  $("logout-cancel").addEventListener("click", closeModal);
  modal.addEventListener("click", (e) => { if (e.target === modal) closeModal(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !modal.classList.contains("hidden")) closeModal(); });

  input.addEventListener("input", () => {
    const typed = input.value.trim().replace(/^@/, "").toLowerCase();
    confirmBtn.disabled = typed !== username.toLowerCase();
    err.classList.add("hidden");
  });

  $("logout-confirm").addEventListener("click", async () => {
    const typed = input.value.trim().replace(/^@/, "").toLowerCase();
    if (typed !== username.toLowerCase()) {
      err.textContent = "That does not match your username.";
      err.classList.remove("hidden");
      return;
    }
    confirmBtn.disabled = true;
    await signOutUser();
    location.href = ROOT + "logged-out/";
  });
}

boot();
