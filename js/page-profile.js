// Profile page — view any user, edit your own, add/remove friend, message.

import { state, authReady, esc, avatarUrl, joinedLabel, toast } from "./shell.js";
import { fs, getMyProfile, isFriend, addFriend, removeFriend } from "./firebase.js";

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);

let viewingUid = "";
let viewingProfile = null;
let editing = false;

function show(el) { el.classList.remove("hidden"); }
function hide(el) { el.classList.add("hidden"); }

function renderView(p, isOwner, friend) {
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
    settings.href = "settings.html";
    settings.textContent = "Settings";
    actions.appendChild(settings);
  } else {
    const msg = document.createElement("a");
    msg.className = "btn btn-primary";
    msg.href = "chat/?u=" + encodeURIComponent(p.uid);
    msg.textContent = "Message";
    actions.appendChild(msg);

    const add = document.createElement("button");
    add.className = friend ? "btn" : "btn btn-primary";
    add.textContent = friend ? "Remove friend" : "Add friend";
    add.addEventListener("click", async () => {
      add.disabled = true;
      try {
        if (friend) { await removeFriend(state.user.uid, p.uid); friend = false; }
        else { await addFriend(state.user.uid, p.uid); friend = true; }
        add.textContent = friend ? "Remove friend" : "Add friend";
        add.className = friend ? "btn" : "btn btn-primary";
        toast(friend ? "Added to friends." : "Removed from friends.");
      } catch (e) {
        toast("Could not update friends: " + (e.message || e.code));
      }
      add.disabled = false;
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

  if (!st.user) {
    hide($("profile-loading"));
    $("profile-missing").querySelector("h2").textContent = "Sign in to view profiles";
    $("profile-missing").querySelector("p").textContent = "Profiles are visible to signed-in members only.";
    show($("profile-missing"));
    return;
  }
  if (!st.profile) { location.href = "setup.html"; return; }

  viewingUid = params.get("u") || st.user.uid;
  const isOwner = viewingUid === st.user.uid;

  viewingProfile = isOwner ? st.profile : await getMyProfile(viewingUid).catch(() => null);
  if (!viewingProfile) {
    hide($("profile-loading"));
    show($("profile-missing"));
    return;
  }

  let friend = false;
  if (!isOwner) friend = await isFriend(st.user.uid, viewingUid).catch(() => false);

  renderView(viewingProfile, isOwner, friend);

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
      renderView(viewingProfile, true, false);
    } catch (ex) {
      console.error(ex);
      err.textContent = "Could not save: " + (ex.message || ex.code);
      err.classList.remove("hidden");
    }
    btn.disabled = false;
  });
}

boot();
