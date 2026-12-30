// Settings page — cache export/clear, key backup/restore, theme, logout.

import { state, authReady, toast, winterOn, setWinter, ROOT } from "./shell.js";
import { signOutUser, getLocalPrivateKey, saveLocalPrivateKey, fs, deleteMyAccount } from "./firebase.js";
import { idbGetAll, idbClear, idbDelete } from "./idb.js";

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

async function boot() {
  const st = await authReady();
  if (!st.ready) return;

  if (!st.user) {
    $("settings-gate").classList.remove("hidden");
    return;
  }
  if (!st.profile) { location.href = ROOT + "setup/"; return; }

  $("settings-body").classList.remove("hidden");
  refreshCacheCount();
  renderSecurity(st);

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
      if (on) { localStorage.setItem("sp-notify", "off"); syncNotify(); toast("Notifications off"); return; }
      if (!("Notification" in window)) return toast("This browser has no notifications.");
      const perm = await Notification.requestPermission();
      if (perm === "granted") { localStorage.setItem("sp-notify", "on"); toast("Notifications on"); }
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
    location.href = ROOT + "./";
  });
}

boot();
