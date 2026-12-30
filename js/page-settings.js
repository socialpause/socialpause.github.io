// Settings page — cache export/clear, key backup/restore, theme, logout.

import { state, authReady, toast } from "./shell.js";
import { signOutUser, getLocalPrivateKey, saveLocalPrivateKey, fs } from "./firebase.js";
import { idbGetAll, idbClear } from "./idb.js";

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

async function boot() {
  const st = await authReady();
  if (!st.ready) return;

  if (!st.user) {
    $("settings-gate").classList.remove("hidden");
    return;
  }
  if (!st.profile) { location.href = "setup.html"; return; }

  $("settings-body").classList.remove("hidden");
  refreshCacheCount();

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
    toast("Key backup downloaded. Keep the file private.");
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
    } catch (err) {
      toast("Restore failed: " + err.message);
    }
    e.target.value = "";
  });

  // Logging out is deliberately a two-step thing: open the dialog, type your username.
  const modal = $("logout-modal");
  const username = st.profile.username || "";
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
    location.href = "index.html";
  });
}

boot();
