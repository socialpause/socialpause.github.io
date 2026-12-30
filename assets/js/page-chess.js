// Chess — one game per pair of friends, shared live through Firestore.
// Rules and legality come from chess.js (vendored at assets/vendor/chess.js, MIT).

import { state, authReady, esc, avatarUrl, toast, ROOT } from "./shell.js";
import { fs, getMyProfile, getFriends } from "./firebase.js";
import { Chess } from "../vendor/chess.js";

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);

const GLYPH = {
  w: { k: "♔", q: "♕", r: "♖", b: "♗", n: "♘", p: "♙" },
  b: { k: "♚", q: "♛", r: "♜", b: "♝", n: "♞", p: "♟" }
};

let me = "";
let peer = null;
let gameId = "";
let game = new Chess();
let myColor = "w";
let selected = null;
let unsub = null;
let busy = false;

const gameIdFor = (a, b) => [a, b].sort().join("_");

function board() {
  return game.board(); // 8 rows of {type, color, square} | null
}

function render() {
  const el = $("chess-board");
  const flipped = myColor === "b";
  const rows = board();
  const order = flipped ? [...rows].reverse().map((r) => [...r].reverse()) : rows;

  el.innerHTML = order.map((row, ri) => row.map((sq, ci) => {
    if (!sq) {
      const light = (ri + ci) % 2 === 0;
      return `<button class="sq ${light ? "light" : "dark"}" data-square="${squareName(ri, ci, flipped)}" type="button"></button>`;
    }
    const name = squareName(ri, ci, flipped);
    const light = (ri + ci) % 2 === 0;
    const sel = selected === name ? " selected" : "";
    return `<button class="sq ${light ? "light" : "dark"}${sel}" data-square="${name}" type="button">
        <span class="piece ${sq.color === "w" ? "white" : "black"}">${GLYPH[sq.color][sq.type]}</span>
      </button>`;
  }).join("")).join("");
}

function squareName(rowIndex, colIndex, flipped) {
  const files = flipped ? "hgfedcba" : "abcdefgh";
  const ranks = flipped ? "12345678" : "87654321";
  return files[colIndex] + ranks[rowIndex];
}

function renderStatus() {
  const el = $("chess-status");
  if (game.isCheckmate()) {
    const winner = game.turn() === "w" ? "Black" : "White";
    el.textContent = `Checkmate — ${winner} wins.`;
    el.className = "chess-status done";
    return;
  }
  if (game.isDraw()) { el.textContent = "Draw."; el.className = "chess-status done"; return; }
  if (game.isStalemate()) { el.textContent = "Stalemate — draw."; el.className = "chess-status done"; return; }
  const mine = game.turn() === myColor;
  el.textContent = mine
    ? (game.inCheck() ? "Your move — you are in check." : "Your move.")
    : "Waiting for the other player…";
  el.className = "chess-status" + (mine ? " mine" : "");
}

function renderPlayers() {
  const top = myColor === "w" ? peer : state.profile;
  const bottom = myColor === "w" ? state.profile : peer;
  $("cp-top-name").textContent = top.displayName;
  $("cp-top-avatar").src = avatarUrl(top.avatar);
  $("cp-top-color").textContent = myColor === "w" ? "black" : "white";
  $("cp-bottom-name").textContent = bottom.displayName;
  $("cp-bottom-avatar").src = avatarUrl(bottom.avatar);
  $("cp-bottom-color").textContent = myColor === "w" ? "white" : "black";
}

async function saveGame() {
  await fs.setDoc(fs.doc("games", gameId), {
    players: [me, peer.uid],
    fen: game.fen(),
    moves: game.history(),
    white: myColor === "w" ? me : peer.uid,
    black: myColor === "w" ? peer.uid : me,
    updatedAt: fs.serverTimestamp(),
    createdAt: fs.serverTimestamp()
  }, { merge: true });
}

function onSquare(name) {
  if (busy) return;
  const piece = game.get(name);

  if (selected) {
    if (name === selected) { selected = null; render(); return; }
    const move = { from: selected, to: name };
    // promotion: always queen (simple and legal)
    if (game.get(selected) && game.get(selected).type === "p" &&
        (name[1] === "8" || name[1] === "1")) move.promotion = "q";
    try {
      game.move(move);
      selected = null;
      render(); renderStatus();
      busy = true;
      saveGame().catch((e) => toast("Could not save the move: " + (e.code || e.message))).finally(() => { busy = false; });
    } catch (e) {
      selected = null;
      render();
    }
    return;
  }

  if (piece && piece.color === myColor && game.turn() === myColor) {
    selected = name;
    render();
  }
}

async function openGame(uid) {
  peer = await getMyProfile(uid).catch(() => null);
  if (!peer) { toast("That account was not found."); return; }

  gameId = gameIdFor(me, uid);
  myColor = me < uid ? "w" : "b";

  $("chess-picker").classList.add("hidden");
  $("chess-game").classList.remove("hidden");
  $("chess-title").textContent = "Chess with " + peer.displayName;
  $("chess-chat").href = `${ROOT}chat/?u=${encodeURIComponent(uid)}`;
  $("chess-back").href = `${ROOT}chat/?u=${encodeURIComponent(uid)}`;
  renderPlayers();

  if (unsub) unsub();

  unsub = fs.onSnapshot(fs.doc("games", gameId), async (snap) => {
    if (snap.exists()) {
      const data = snap.data();
      try { game = new Chess(data.fen || undefined); } catch (e) { game = new Chess(); }
      render(); renderStatus();
    } else {
      game = new Chess();
      render(); renderStatus();
      try { await saveGame(); } catch (e) { toast("Could not start the game: " + (e.code || e.message)); }
    }
  }, (err) => {
    console.error(err);
    toast("Could not load the game: " + (err.code || err.message));
  });

  render();
}

async function boot() {
  const st = await authReady();
  if (!st.ready) return;

  if (!st.user) { $("chess-gate").classList.remove("hidden"); return; }
  if (!st.profile) { location.href = "../setup.html"; return; }

  me = st.user.uid;
  $("chess-layout").classList.remove("hidden");

  $("chess-board").addEventListener("click", (e) => {
    const sq = e.target.closest(".sq");
    if (sq) onSquare(sq.dataset.square);
  });

  $("chess-new").addEventListener("click", async () => {
    if (!confirm("Start a new game? The current one will be reset for both players.")) return;
    game = new Chess();
    selected = null;
    render(); renderStatus();
    try { await saveGame(); toast("New game started."); }
    catch (e) { toast("Could not reset: " + (e.code || e.message)); }
  });

  $("chess-copy").addEventListener("click", async () => {
    const link = location.origin + ROOT + "chess/?u=" + encodeURIComponent(peer ? peer.uid : "");
    try { await navigator.clipboard.writeText(link); toast("Invite link copied."); }
    catch (e) { toast(link); }
  });

  const peerUid = params.get("u");
  if (peerUid) { await openGame(peerUid); return; }

  // no ?u= — let the user pick a friend
  $("chess-picker").classList.remove("hidden");
  try {
    const ids = await getFriends(me);
    const profiles = (await Promise.all(ids.map((id) => getMyProfile(id).catch(() => null)))).filter(Boolean);
    $("chess-friends").innerHTML = profiles.length
      ? profiles.map((u) => `
          <a class="person-row" href="${ROOT}chess/?u=${encodeURIComponent(u.uid)}">
            <img class="avatar avatar-36" src="${avatarUrl(u.avatar)}" alt="">
            <span class="pr-text"><span class="pr-name">${esc(u.displayName)}</span><br><span class="pr-sub">@${esc(u.username)}</span></span>
            <span class="pr-sub">Play →</span>
          </a>`).join("")
      : '<p class="muted small">No friends yet. Add someone from Search people, then invite them here.</p>';
  } catch (e) {
    $("chess-friends").innerHTML = '<p class="muted small">Could not load friends.</p>';
  }
}

boot();
