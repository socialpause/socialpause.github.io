// Profile page — view any user, edit your own, add/remove friend, message.

import { state, authReady, esc, avatarUrl, joinedLabel, toast, ROOT } from "./shell.js";
import { fs, getMyProfile, isFriend, findUserByUsername, removeFriend, sendFriendRequest, hasSentRequest, cancelFriendRequest, acceptFriendRequest, declineFriendRequest, getIncomingRequests } from "./firebase.js";

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);

let viewingUid = "";
let viewingProfile = null;
let editing = false;

/** Copies the short profile link: https://socialpause.github.io/<username> */
async function shareProfile(p) {
  const link = location.origin + "/" + encodeURIComponent(p.username);
  try {
    if (navigator.share) { await navigator.share({ title: p.displayName, text: "My profile on Social Pause", url: link }); return; }
  } catch (e) { if (e && e.name === "AbortError") return; }
  try { await navigator.clipboard.writeText(link); toast("Profile link copied — " + link); }
  catch (e) { toast(link); }
}

function show(el) { el.classList.remove("hidden"); }
function hide(el) { el.classList.add("hidden"); }

function renderView(p, isOwner, friend, incomingRequest = false, sentRequest = false) {
  $("p-avatar").src = avatarUrl(p.avatar);
  $("p-name").textContent = p.displayName;
  $("p-handle").textContent = "@" + p.username;
  $("p-bio").textContent = p.bio || "";
  $("p-bio").style.display = p.bio ? "" : "none";
  $("p-joined").textContent = joinedLabel(p.createdAt);

  const actions = $("p-actions");
  actions.innerHTML = "";

  if (isOwner) {
    const edit = document.createElement("button");
    edit.className = "btn";
    edit.textContent = "Edit profile";
    edit.addEventListener("click", () => startEdit(p));
    actions.appendChild(edit);

    const settings = document.createElement("a");
    settings.className = "btn";
    settings.href = ROOT + "settings/";
    settings.textContent = "Settings";
    actions.appendChild(settings);

    const share = document.createElement("button");
    share.className = "btn";
    share.type = "button";
    share.textContent = "Share profile";
    share.addEventListener("click", () => shareProfile(p));
    actions.appendChild(share);
  } else if (incomingRequest) {
    const accept = document.createElement("button");
    accept.className = "btn btn-primary";
    accept.textContent = "Accept request";
    accept.addEventListener("click", async () => {
      accept.disabled = true;
      try { await acceptFriendRequest(state.user.uid, p.uid); toast("Friend added."); location.reload(); }
      catch (e) { toast("Could not accept: " + (e.message || e.code)); accept.disabled = false; }
    });
    const decline = document.createElement("button");
    decline.className = "btn";
    decline.textContent = "Decline";
    decline.addEventListener("click", async () => {
      decline.disabled = true;
      try { await declineFriendRequest(state.user.uid, p.uid); toast("Request declined."); location.reload(); }
      catch (e) { toast("Could not decline: " + (e.code || e.message)); decline.disabled = false; }
    });
    actions.appendChild(accept);
    actions.appendChild(decline);
  } else if (friend) {
    const msg = document.createElement("a");
    msg.className = "btn btn-primary";
    msg.href = ROOT + "chat/?u=" + encodeURIComponent(p.uid);
    msg.textContent = "Message";
    actions.appendChild(msg);

    const remove = document.createElement("button");
    remove.className = "btn";
    remove.textContent = "Remove friend";
    remove.addEventListener("click", async () => {
      remove.disabled = true;
      try { await removeFriend(state.user.uid, p.uid); toast("Removed from friends."); location.reload(); }
      catch (e) { toast("Could not remove: " + (e.code || e.message)); remove.disabled = false; }
    });
    actions.appendChild(remove);
  } else if (sentRequest) {
    const sent = document.createElement("button");
    sent.className = "btn";
    sent.textContent = "Request sent · cancel";
    sent.addEventListener("click", async () => {
      sent.disabled = true;
      try { await cancelFriendRequest(state.user.uid, p.uid); toast("Request cancelled."); location.reload(); }
      catch (e) { toast("Could not cancel: " + (e.code || e.message)); sent.disabled = false; }
    });
    actions.appendChild(sent);
  } else {
    const add = document.createElement("button");
    add.className = "btn btn-primary";
    add.textContent = "Send friend request";
    add.addEventListener("click", async () => {
      add.disabled = true;
      try { await sendFriendRequest(state.user.uid, p.uid); toast("Request sent — they have to accept it."); location.reload(); }
      catch (e) { toast("Could not send request: " + (e.code || e.message)); add.disabled = false; }
    });
    actions.appendChild(add);
  }

  hide($("profile-loading"));
  show($("profile-view"));
}

function startEdit(p) {
  editing = true;
  hide($("profile-view"));
  show($("profile-edit"));

  $("e-name").value = p.displayName || "";
  $("e-bio").value = p.bio || "";
  $("e-name-count").textContent = $("e-name").value.length;
  $("e-bio-count").textContent = $("e-bio").value.length;

  const picker = $("e-avatar-picker");
  picker.innerHTML = "";
  for (let i = 1; i <= 12; i++) {
    const id = "avatar-" + i;
    const b = document.createElement("button");
    b.type = "button";
    b.dataset.avatar = id;
    b.className = id === p.avatar ? "selected" : "";
    b.innerHTML = `<img src="${avatarUrl(id)}" alt="Avatar ${i}">`;
    b.addEventListener("click", () => {
      picker.querySelectorAll("button").forEach((n) => n.classList.remove("selected"));
      b.classList.add("selected");
    });
    picker.appendChild(b);
  }
}

function cancelEdit() {
  editing = false;
  hide($("profile-edit"));
  show($("profile-view"));
}

async function boot() {
  const st = await authReady();
  if (!st.ready) return;

  const signedIn = !!(st.user && st.profile);

  // profiles are public: /<username> opens for anyone, signed in or not
  // the short link /<username> is served by 404.html, which writes this page in place
  const ROUTES = ["profile", "chat", "chess", "puzzles", "blogs", "about", "faq", "contact",
    "privacy", "terms", "settings", "setup", "search", "logged-out", "index"];
  let fromPath = "";
  const segs = location.pathname.split("/").filter(Boolean);
  if (segs.length === 1 && !ROUTES.includes(segs[0].toLowerCase()) && /^[A-Za-z0-9_]{3,20}$/.test(segs[0])) {
    fromPath = segs[0];
  }
  viewingUid = params.get("u") || fromPath || (signedIn ? st.user.uid : "");
  if (!viewingUid) {
    hide($("profile-loading"));
    $("profile-missing").querySelector("h2").textContent = "No profile to show";
    $("profile-missing").querySelector("p").textContent = "Open a profile link, or sign in to see your own.";
    show($("profile-missing"));
    return;
  }
  // a profile link can be a username: socialpause.github.io/<username>
  let shortName = "";
  if (viewingUid.length <= 20) {
    const byName = await findUserByUsername(viewingUid).catch(() => null);
    if (byName) { viewingUid = byName.uid; shortName = byName.username || viewingUid; }
  }
  // keep the address bar on the clean link: /<username>
  if (shortName && !fromPath) {
    try { history.replaceState(null, "", ROOT + encodeURIComponent(shortName)); } catch (e) { /* ignore */ }
  }
  const isOwner = signedIn && viewingUid === st.user.uid;

  viewingProfile = isOwner ? st.profile : await getMyProfile(viewingUid).catch(() => null);
  if (!viewingProfile) {
    hide($("profile-loading"));
    show($("profile-missing"));
    return;
  }

  let friend = false, incoming = false, sent = false;
  if (signedIn && !isOwner) {
    friend = await isFriend(st.user.uid, viewingUid).catch(() => false);
    if (!friend) {
      sent = await hasSentRequest(st.user.uid, viewingUid).catch(() => false);
      // did they already send us a request?
      const inc = await getIncomingRequests(st.user.uid).catch(() => []);
      incoming = inc.some((r) => r.from === viewingUid);
    }
  }

  renderView(viewingProfile, isOwner, friend, incoming, sent);

  // a visitor who is not signed in only sees the profile + a sign-in button
  if (!signedIn) {
    const actions = $("p-actions");
    actions.innerHTML = "";
    const signin = document.createElement("a");
    signin.className = "btn btn-primary";
    signin.href = ROOT + "?stay=1";
    signin.textContent = "Sign in to message";
    actions.appendChild(signin);
    return;
  }

  // --- edit form
  $("e-name").addEventListener("input", (e) => { $("e-name-count").textContent = e.target.value.length; });
  $("e-bio").addEventListener("input", (e) => { $("e-bio-count").textContent = e.target.value.length; });
  $("e-cancel").addEventListener("click", cancelEdit);

  $("profile-edit").addEventListener("submit", async (e) => {
    e.preventDefault();
    const name = $("e-name").value.trim();
    const bio = $("e-bio").value.trim();
    const picked = $("e-avatar-picker").querySelector("button.selected");
    const avatar = picked ? picked.dataset.avatar : viewingProfile.avatar;

    const err = $("e-error");
    err.classList.add("hidden");

    if (!name) { err.textContent = "Display name cannot be empty."; err.classList.remove("hidden"); return; }
    if (name.length > 30) { err.textContent = "Display name must be 30 characters or fewer."; err.classList.remove("hidden"); return; }
    if (bio.length > 150) { err.textContent = "Bio must be 150 characters or fewer."; err.classList.remove("hidden"); return; }

    const btn = $("e-save");
    btn.disabled = true;
    try {
      await fs.updateDoc(fs.doc("users", st.user.uid), { displayName: name, bio, avatar });
      viewingProfile.displayName = name;
      viewingProfile.bio = bio;
      viewingProfile.avatar = avatar;
      toast("Profile updated.");
      editing = false;
      hide($("profile-edit"));
      renderView(viewingProfile, true, false, false, false);
    } catch (ex) {
      console.error(ex);
      err.textContent = "Could not save: " + (ex.message || ex.code);
      err.classList.remove("hidden");
    }
    btn.disabled = false;
  });
}

boot();
