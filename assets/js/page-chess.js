// Chess — friend rooms (live over Firestore) and the bot. Puzzles live at /puzzles/.
// Legal moves come from chess.js (MIT, vendored at assets/vendor/chess.js).

import { state, authReady, esc, avatarUrl, toast, ROOT } from "./shell.js";
import { fs, getMyProfile } from "./firebase.js";
import { Chess } from "../vendor/chess.js";

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);

const GLYPH = {
  w: { k: "♔", q: "♕", r: "♖", b: "♗", n: "♘", p: "♙" },
  b: { k: "♚", q: "♛", r: "♜", b: "♝", n: "♞", p: "♟" }
};
const FILES = "abcdefgh";

// ---------------------------------------------------------------------------
// state
// ---------------------------------------------------------------------------
let me = "";
let profile = null;
let chess = new Chess();
let myColor = "w";
let selected = null;
let legalTargets = new Set();
let lastMove = { from: "", to: "" };
let busy = false;
let online = false;
let roomCode = "";
let unsub = null;
let opponent = null;
let clocks = { w: 0, b: 0 };
let timeControl = 0;
let lastMoveAt = Date.now();
let status = "active";        // active | waiting | checkmate | draw | flag | resigned | left
let lowWarned = { w: false, b: false };
let thinking = false;
let hintSquares = [];

const lobby = { mode: "friend", theme: "classic", time: 0, side: "w", level: 2 };


// ---------------------------------------------------------------------------
// sound
// ---------------------------------------------------------------------------
const audioCache = {};
function playSound(name) {
  try {
    if (!audioCache[name]) audioCache[name] = new Audio(`${ROOT}assets/sounds/${name}.mp3`);
    const a = audioCache[name];
    a.currentTime = 0;
    a.volume = 0.55;
    a.play().catch(() => {});
  } catch (e) { /* autoplay blocked — fine */ }
}

// ---------------------------------------------------------------------------
// board rendering
// ---------------------------------------------------------------------------
function squareName(rowIndex, colIndex, flipped) {
  const files = flipped ? "hgfedcba" : "abcdefgh";
  const ranks = flipped ? "12345678" : "87654321";
  return files[colIndex] + ranks[rowIndex];
}

function renderBoard() {
  const el = $("chess-board");
  const flipped = myColor === "b";
  const rows = chess.board();
  const order = flipped ? [...rows].reverse().map((r) => [...r].reverse()) : rows;

  el.innerHTML = order.map((row, ri) => row.map((sq, ci) => {
    const name = squareName(ri, ci, flipped);
    const light = (ri + ci) % 2 === 0;
    const piece = sq ? `<span class="piece ${sq.color === "w" ? "white" : "black"}">${GLYPH[sq.color][sq.type]}</span>` : "";
    const cls = ["sq", light ? "light" : "dark"];
    if (selected === name) cls.push("selected");
    if (lastMove.from === name || lastMove.to === name) cls.push("lastmove");
    if (legalTargets.has(name)) cls.push(sq ? "hint-capture" : "hint");
    if (sq && sq.type === "k" && chess.inCheck() && sq.color === chess.turn()) cls.push("check");
    if (hintSquares.includes(name)) cls.push("hint-move");
    const coord = [];
    if (ci === 0) coord.push(`<span class="coord coord-rank">${name[1]}</span>`);
    if (ri === 7) coord.push(`<span class="coord coord-file">${name[0]}</span>`);
    return `<button class="${cls.join(" ")}" data-square="${name}" type="button" aria-label="${name}">${piece}${coord.join("")}</button>`;
  }).join("")).join("");
}

function renderStatus() {
  const el = $("chess-status");
  if (status === "waiting") { el.textContent = "Waiting for your friend to join…"; el.className = "chess-status"; return; }
  if (status === "left") { el.textContent = "Your friend left the game."; el.className = "chess-status done"; return; }
  if (status === "resigned") { el.textContent = "You resigned."; el.className = "chess-status done"; return; }
  if (status === "flag") { el.textContent = "Time out — the clock ran out."; el.className = "chess-status done"; return; }
  if (chess.isCheckmate()) {
    const winner = chess.turn() === "w" ? "Black" : "White";
    el.textContent = `Checkmate — ${winner} wins.`;
    el.className = "chess-status done";
    return;
  }
  if (chess.isStalemate()) { el.textContent = "Stalemate — draw."; el.className = "chess-status done"; return; }
  if (chess.isThreefoldRepetition()) { el.textContent = "Draw — repetition."; el.className = "chess-status done"; return; }
  if (chess.isInsufficientMaterial()) { el.textContent = "Draw — not enough pieces."; el.className = "chess-status done"; return; }
  if (chess.isDraw()) { el.textContent = "Draw — 50-move rule."; el.className = "chess-status done"; return; }
  if (thinking) { el.textContent = "Thinking…"; el.className = "chess-status"; return; }
  const mine = chess.turn() === myColor;
  el.textContent = mine
    ? (chess.inCheck() ? "Your move — you are in check." : "Your move.")
    : "Waiting for " + (opponent ? opponent.displayName : "the other player") + " to move…";
  el.className = "chess-status" + (mine ? " mine" : "");
}

function renderPlayers() {
  const waiting = { displayName: "Waiting for a friend…", avatar: "avatar-1" };
  const top = (myColor === "w" ? opponent : profile) || waiting;
  const bottom = (myColor === "w" ? profile : opponent) || waiting;
  $("cp-top-name").textContent = top.displayName;
  $("cp-top-avatar").src = top.bot ? `${ROOT}assets/img/logo-mark.png` : avatarUrl(top.avatar);
  $("cp-bottom-name").textContent = bottom.displayName;
  $("cp-bottom-avatar").src = bottom.bot ? `${ROOT}assets/img/logo-mark.png` : avatarUrl(bottom.avatar);
  $("row-top").classList.toggle("turn", chess.turn() !== myColor);
  $("row-bottom").classList.toggle("turn", chess.turn() === myColor);
  renderCaptured();
}

function renderCaptured() {
  // count what is missing compared with the starting army
  const start = { p: 8, n: 2, b: 2, r: 2, q: 1 };
  const onBoard = { w: { p: 0, n: 0, b: 0, r: 0, q: 0 }, b: { p: 0, n: 0, b: 0, r: 0, q: 0 } };
  for (const row of chess.board()) for (const sq of row) {
    if (sq && sq.type !== "k") onBoard[sq.color][sq.type]++;
  }
  const missing = (color) => {
    const out = [];
    for (const t of ["q", "r", "b", "n", "p"]) {
      const n = start[t] - onBoard[color][t];
      for (let i = 0; i < n; i++) out.push(GLYPH[color][t]);
    }
    return out.join(" ");
  };
  // white captured = black pieces missing, and vice versa
  $("cp-top-captured").textContent = missing(myColor === "w" ? "b" : "w");
  $("cp-bottom-captured").textContent = missing(myColor === "w" ? "w" : "b");
}

function renderMoves() {
  const list = $("chess-moves");
  const hist = chess.history();
  if (!hist.length) { list.innerHTML = '<li class="cm-empty">No moves yet.</li>'; return; }
  const rows = [];
  for (let i = 0; i < hist.length; i += 2) {
    rows.push(`<li><span class="cm-n">${i / 2 + 1}.</span> ${esc(hist[i])}${hist[i + 1] ? " " + esc(hist[i + 1]) : ""}</li>`);
  }
  list.innerHTML = rows.join("");
  list.scrollTop = list.scrollHeight;
}

function renderClocks() {
  const on = timeControl > 0;
  $("clock-top").classList.toggle("off", !on);
  $("clock-bottom").classList.toggle("off", !on);
  if (!on) return;
  const turn = chess.turn();
  const elapsed = status === "active" ? (Date.now() - lastMoveAt) / 1000 : 0;
  const rem = (c) => Math.max(0, clocks[c] - (c === turn ? elapsed : 0));
  const topColor = myColor === "w" ? "b" : "w";
  setClock($("clock-top"), rem(topColor), turn === topColor, topColor);
  setClock($("clock-bottom"), rem(myColor), turn === myColor, myColor);
}

function setClock(el, seconds, active, color) {
  el.textContent = fmtClock(seconds);
  el.classList.toggle("active", active);
  el.classList.toggle("low", seconds < 30);
  if (seconds < 30 && active && !lowWarned[color]) { lowWarned[color] = true; playSound("lowtime"); }
}

function fmtClock(s) {
  s = Math.max(0, Math.ceil(s));
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, "0")}`;
}

function renderAll() {
  renderBoard();
  renderStatus();
  renderClocks();
  renderMoves();
  renderPlayers();
  fitBoard();
  requestAnimationFrame(fitBoard);   // after layout settles
}

/** The board is a square that must fit the space actually left in the column —
 *  the room card and the move list change how much that is. */
function fitBoard() {
  const wrap = document.querySelector(".chess-board-wrap");
  const b = $("chess-board");
  if (!wrap || !b) return;
  const r = wrap.getBoundingClientRect();
  if (r.width < 2) return;

  // Wide screens: the column's leftover height limits the square.
  // Phones: the column width limits it (the height just follows the width), so the
  // measurement does not feed back into itself.
  // Stacked phone layout: the width is the limit. Every other layout (desktop column,
  // phone held sideways with the board beside the controls) limits by height as well.
  const stacked = window.matchMedia("(max-width: 900px)").matches
    && !window.matchMedia("(orientation: landscape) and (max-height: 560px)").matches;

  let box;
  if (stacked) {
    // Stacked phone layout: the column width is the limit, but never taller than the
    // room left on screen — measure everything else in the stage instead of guessing.
    const stage = document.querySelector(".chess-stage");
    const stageTop = stage ? stage.getBoundingClientRect().top : 0;
    let others = 0;
    if (stage) {
      for (const el of stage.children) {
        if (el.classList.contains("chess-board-wrap")) continue;
        const cs = getComputedStyle(el);
        if (cs.display === "none") continue;
        others += el.getBoundingClientRect().height;
      }
      others += 8 * Math.max(0, stage.children.length - 1);   // the 8px gaps
    }
    const roomLeft = window.innerHeight - stageTop - others - 16;
    box = Math.min(r.width, roomLeft);
  } else {
    box = Math.min(r.width, r.height);                       // desktop column: height limits it
  }
  if (box < 2) return;

  // Use the whole box: the board is a square, so the smaller of the two available
  // dimensions is the largest it can be without overflowing or leaving a gap.
  const size = Math.floor(box);
  if (size < 60) return;
  b.style.width = size + "px";
}

// ---------------------------------------------------------------------------
// moves
// ---------------------------------------------------------------------------
function applyMove(move) {
  hintSquares = [];
  const mover = chess.turn();
  const capture = !!move.captured;
  chess.move(move);
  lastMove = { from: move.from, to: move.to };

  if (timeControl > 0) {
    const now = Date.now();
    clocks[mover] = Math.max(0, clocks[mover] - (now - lastMoveAt) / 1000);
    lastMoveAt = now;
  }

  if (chess.isCheckmate()) playSound("notify");
  else if (chess.inCheck()) playSound("notify");
  else if (capture) playSound("capture");
  else playSound("move");
}

async function pushOnline() {
  if (!online) return;
  const data = {
    fen: chess.fen(),
    moves: chess.history(),
    turn: chess.turn(),
    clocks,
    lastMoveAt,
    status: chess.isCheckmate() ? "checkmate" : chess.isDraw() ? "draw" : "active",
    updatedAt: fs.serverTimestamp()
  };
  try { await fs.updateDoc(fs.doc("games", roomCode), data); }
  catch (e) { toast("Could not save the move: " + (e.code || e.message)); }
}

function isPromotion(from, to) {
  const piece = chess.get(from);
  return piece && piece.type === "p" && (to[1] === "8" || to[1] === "1");
}

function askPromotion() {
  return new Promise((resolve) => {
    const box = $("promo");
    box.hidden = false;
    const onPick = (e) => {
      const btn = e.target.closest("[data-promo]");
      if (!btn) return;
      box.hidden = true;
      box.removeEventListener("click", onPick);
      resolve(btn.dataset.promo);
    };
    box.addEventListener("click", onPick);
  });
}

async function onSquare(name) {
  if (busy || status !== "active" || chess.isGameOver()) return;
  if (chess.turn() !== myColor) return;

  if (selected) {
    if (name === selected) { selected = null; legalTargets = new Set(); renderBoard(); return; }

    const from = selected;
    if (!legalTargets.has(name)) {          // clicked somewhere it cannot go
      const piece = chess.get(name);
      if (piece && piece.color === myColor) {
        selected = name;
        legalTargets = new Set(chess.moves({ square: name, verbose: true }).map((m) => m.to));
        renderBoard();
      } else {
        selected = null; legalTargets = new Set(); renderBoard();
      }
      return;
    }

    const move = { from, to: name };
    if (isPromotion(from, name)) {
      busy = true;
      const promo = await askPromotion();
      busy = false;
      move.promotion = promo;
    }

    let ok = true;
    try { applyMove(move); } catch (e) { ok = false; }
    selected = null;
    legalTargets = new Set();
    if (!ok) { renderBoard(); return; }

    renderAll();

    const done = chess.isCheckmate() || chess.isDraw() || chess.isGameOver();
    if (online) {
      pushOnline();
    } else if (!done) {
      botTurn();
    }
    return;
  }

  const piece = chess.get(name);
  if (piece && piece.color === myColor) {
    selected = name;
    legalTargets = new Set(chess.moves({ square: name, verbose: true }).map((m) => m.to));
    renderBoard();
  }
}

// ---------------------------------------------------------------------------
// bot — negamax with alpha-beta, piece-square tables, three strengths
// ---------------------------------------------------------------------------
const VALUE = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 };

const PST = {
  p: [0,0,0,0,0,0,0,0, 50,50,50,50,50,50,50,50, 10,10,20,30,30,20,10,10, 5,5,10,25,25,10,5,5, 0,0,0,20,20,0,0,0, 5,-5,-10,0,0,-10,-5,5, 5,10,10,-20,-20,10,10,5, 0,0,0,0,0,0,0,0],
  n: [-50,-40,-30,-30,-30,-30,-40,-50, -40,-20,0,0,0,0,-20,-40, -30,0,10,15,15,10,0,-30, -30,5,15,20,20,15,5,-30, -30,0,15,20,20,15,0,-30, -30,5,10,15,15,10,5,-30, -40,-20,0,5,5,0,-20,-40, -50,-40,-30,-30,-30,-30,-40,-50],
  b: [-20,-10,-10,-10,-10,-10,-10,-20, -10,0,0,0,0,0,0,-10, -10,0,5,10,10,5,0,-10, -10,5,5,10,10,5,5,-10, -10,0,10,10,10,10,0,-10, -10,10,10,10,10,10,10,-10, -10,5,0,0,0,0,5,-10, -20,-10,-10,-10,-10,-10,-10,-20],
  r: [0,0,0,0,0,0,0,0, 5,10,10,10,10,10,10,5, -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5, 0,0,0,5,5,0,0,0],
  q: [-20,-10,-10,-5,-5,-10,-10,-20, -10,0,0,0,0,0,0,-10, -10,0,5,5,5,5,0,-10, -5,0,5,5,5,5,0,-5, 0,0,5,5,5,5,0,-5, -10,5,5,5,5,5,0,-10, -10,0,5,0,0,0,0,-10, -20,-10,-10,-5,-5,-10,-10,-20],
  k: [-30,-40,-40,-50,-50,-40,-40,-30, -30,-40,-40,-50,-50,-40,-40,-30, -30,-40,-40,-50,-50,-40,-40,-30, -30,-40,-40,-50,-50,-40,-40,-30, -20,-30,-30,-40,-40,-30,-30,-20, -10,-20,-20,-20,-20,-20,-20,-10, 20,20,0,0,0,0,20,20, 20,30,10,0,0,10,30,20]
};

let searchDeadline = 0;

function evaluate(game) {
  let score = 0;
  const b = game.board();
  const pawns = { w: [0, 0, 0, 0, 0, 0, 0, 0], b: [0, 0, 0, 0, 0, 0, 0, 0] };
  let bishops = { w: 0, b: 0 };

  for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
    const sq = b[r][c];
    if (!sq) continue;
    const idx = r * 8 + c;
    const t = PST[sq.type] ? PST[sq.type][sq.color === "w" ? idx : (idx ^ 56)] : 0;
    const v = VALUE[sq.type] + t;
    score += sq.color === "w" ? v : -v;
    if (sq.type === "p") pawns[sq.color][c]++;
    if (sq.type === "b") bishops[sq.color]++;
  }

  // bishop pair, doubled pawns — small but they change how the bot plays
  if (bishops.w >= 2) score += 25;
  if (bishops.b >= 2) score -= 25;
  for (let c = 0; c < 8; c++) {
    if (pawns.w[c] > 1) score -= 12 * (pawns.w[c] - 1);
    if (pawns.b[c] > 1) score += 12 * (pawns.b[c] - 1);
  }
  return score;
}

function evalFor(game, side) {
  const e = evaluate(game);
  return side === "w" ? e : -e;
}

function orderMoves(moves) {
  return moves.sort((a, b) => {
    const av = (a.captured ? VALUE[a.captured] : 0) + (a.promotion ? 800 : 0) + (a.san.includes("+") ? 50 : 0);
    const bv = (b.captured ? VALUE[b.captured] : 0) + (b.promotion ? 800 : 0) + (b.san.includes("+") ? 50 : 0);
    return bv - av;
  });
}

/** Quiet search at the leaves: keep going while there are captures, so the bot
 *  does not stop counting in the middle of a trade. */
function quiesce(game, alpha, beta, depth) {
  const stand = evalFor(game, game.turn());
  if (stand >= beta) return beta;
  if (stand > alpha) alpha = stand;
  if (depth <= 0) return alpha;

  const caps = game.moves({ verbose: true }).filter((m) => m.captured || m.promotion);
  orderMoves(caps);
  for (const m of caps) {
    game.move(m);
    const s = -quiesce(game, -beta, -alpha, depth - 1);
    game.undo();
    if (s >= beta) return beta;
    if (s > alpha) alpha = s;
  }
  return alpha;
}

function negamax(game, depth, alpha, beta) {
  if (game.isCheckmate()) return -99999 - depth;
  if (game.isDraw() || game.isStalemate()) return 0;
  if (depth <= 0) return quiesce(game, alpha, beta, 4);
  if (Date.now() > searchDeadline) return evalFor(game, game.turn());

  let best = -Infinity;
  for (const m of orderMoves(game.moves({ verbose: true }))) {
    game.move(m);
    const s = -negamax(game, depth - 1, -beta, -alpha);
    game.undo();
    if (s > best) best = s;
    if (best > alpha) alpha = best;
    if (alpha >= beta) break;
  }
  return best;
}

function searchRoot(game, depth) {
  const moves = orderMoves(game.moves({ verbose: true }));
  if (!moves.length) return null;
  let alpha = -Infinity;
  const scored = [];
  for (const m of moves) {
    game.move(m);
    const s = -negamax(game, depth - 1, -Infinity, -alpha);
    game.undo();
    scored.push({ m, s });
    if (s > alpha) alpha = s;
    if (Date.now() > searchDeadline) break;
  }
  scored.sort((a, b) => b.s - a.s);
  return scored;
}

/** Iterative deepening inside a time budget: strong but never hangs the page. */
function pickMove(game, level) {
  const budget = level <= 1 ? 80 : level === 2 ? 400 : 1400;
  const maxDepth = level <= 1 ? 1 : level === 2 ? 3 : 6;
  searchDeadline = Date.now() + budget;

  let scored = null;
  for (let d = 1; d <= maxDepth; d++) {
    const res = searchRoot(game, d);
    if (res && res.length) scored = res;
    if (Date.now() > searchDeadline) break;
  }
  if (!scored || !scored.length) return null;

  if (level <= 1) {
    // easy: pick randomly among the top few, so it makes mistakes
    const pool = scored.slice(0, Math.min(4, scored.length));
    return pool[Math.floor(Math.random() * pool.length)].m;
  }
  return scored[0].m;
}

function botTurn() {
  if (online || chess.isGameOver()) return;
  if (chess.turn() === myColor) return;
  busy = true;
  thinking = true;
  renderStatus();
  setTimeout(() => {
    try {
      const m = pickMove(chess, lobby.level);
      if (m) applyMove(m);
    } catch (e) { console.error(e); }
    busy = false;
    thinking = false;
    renderAll();
  }, 260);
}

// ---------------------------------------------------------------------------
// online room
// ---------------------------------------------------------------------------
function makeCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let out = "";
  for (let i = 0; i < 6; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}

function applyDoc(data) {
  // Rebuild from the move list when we have it: a FEN has the position but no
  // history, so the move list, the last-move tint and castling/en-passant state
  // would all go blank on every snapshot.
  let rebuilt = false;
  if (Array.isArray(data.moves) && data.moves.length) {
    try {
      const g = new Chess();
      for (const san of data.moves) g.move(san);
      chess = g;
      const last = chess.history({ verbose: true }).slice(-1)[0];
      lastMove = last ? { from: last.from, to: last.to } : { from: "", to: "" };
      rebuilt = true;
    } catch (e) { rebuilt = false; }
  }
  if (!rebuilt && data.fen) { try { chess = new Chess(data.fen); } catch (e) { /* keep local */ } }
  clocks = data.clocks || { w: 0, b: 0 };
  timeControl = data.timeControl || 0;
  lastMoveAt = data.lastMoveAt || Date.now();
  status = data.status || "active";
  const mine = myColor === "w" ? data.themeWhite : data.themeBlack;
  const theme = mine || data.theme || "classic";
  $("chess-board").className = "chess-board board-" + theme;
  renderAll();
}

async function openRoom(code) {
  roomCode = code;
  online = true;
  $("chess-lobby").classList.add("hidden");
  $("chess-game").classList.remove("hidden");
  document.body.classList.add("chess-playing");
  $("chess-room").classList.add("hidden");

  if (unsub) unsub();
  unsub = fs.onSnapshot(fs.doc("games", code), async (snap) => {
    if (!snap.exists()) {
      status = "left";
      renderStatus();
      toast("That game ended.");
      return;
    }
    const data = snap.data();
    const iAmHost = data.host === me;
    myColor = data.white === me ? "w" : "b";
    applyDoc(data);

    if (data.status === "waiting") {
      document.body.classList.add("chess-waiting");
      $("chess-room").classList.remove("hidden");
      $("room-code").textContent = code;
      $("cp-top-name").textContent = iAmHost ? "Waiting for a friend…" : "…";
      renderStatus();
      return;
    }

    document.body.classList.remove("chess-waiting");
    $("chess-room").classList.add("hidden");
    // coming back to my own room: load the other player's name if we do not have it yet
    if (!opponent && data.guest && data.guest !== me) {
      opponent = await getMyProfile(data.guest).catch(() => null);
    }
    if (!opponent && data.host && data.host !== me) {
      opponent = await getMyProfile(data.host).catch(() => null);
    }
    renderPlayers();
  }, (err) => {
    console.error(err);
    toast("Could not load the game: " + (err.code || err.message));
  });
}

async function createRoom(guestUid) {
  const code = makeCode();
  myColor = "w";
  chess = new Chess();
  selected = null;
  legalTargets = new Set();
  clocks = { w: lobby.time, b: lobby.time };
  timeControl = lobby.time;
  lastMoveAt = Date.now();
  status = guestUid ? "active" : "waiting";

  const data = {
    code, host: me, guest: guestUid || null,
    white: me, black: guestUid || null,
    // each player's own board theme — nobody else's choice changes your board
    themeWhite: lobby.theme, themeBlack: null,
    theme: lobby.theme, timeControl: lobby.time,
    fen: chess.fen(), moves: [], turn: "w",
    clocks, lastMoveAt, status,
    createdAt: fs.serverTimestamp(), updatedAt: fs.serverTimestamp()
  };

  try { await fs.setDoc(fs.doc("games", code), data); }
  catch (e) { toast("Could not create the game: " + (e.code || e.message)); return; }

  if (guestUid) opponent = await getMyProfile(guestUid).catch(() => null);
  await openRoom(code);
  if (guestUid && opponent) renderPlayers();
}

async function joinRoom(code) {
  const clean = String(code || "").trim().toUpperCase();
  if (clean.length !== 6) return toast("Room codes are 6 characters.");
  try {
    const snap = await fs.getDoc(fs.doc("games", clean));
    if (!snap.exists()) return toast("No game with that code.");
    const data = snap.data();
    // the host always gets back into their own room, even after someone joined
    if (data.host === me) return openRoom(clean);
    if (data.guest && data.guest !== me) return toast("That room is already full.");

    const joinTheme = data.themeWhite || data.theme || lobby.theme;
    if (!data.guest) {
      await fs.updateDoc(fs.doc("games", clean), {
        guest: me, black: me, status: "active",
        themeBlack: joinTheme, lastMoveAt: Date.now(), updatedAt: fs.serverTimestamp()
      });
    } else if (data.guest === me) {
      // re-joining my own seat: keep the host's board unless I picked one myself
      await fs.updateDoc(fs.doc("games", clean), {
        themeBlack: lobby.theme || joinTheme, updatedAt: fs.serverTimestamp()
      }).catch(() => {});
    }
    opponent = await getMyProfile(data.host).catch(() => null);
    await openRoom(clean);
  } catch (e) {
    toast("Could not join: " + (e.code || e.message));
  }
}

// ---------------------------------------------------------------------------
// lobby
// ---------------------------------------------------------------------------
function wireChipRow(id, key, parse) {
  const row = $(id);
  if (!row) return;
  row.addEventListener("click", (e) => {
    const btn = e.target.closest(".chip, .theme-card");
    if (!btn) return;
    row.querySelectorAll(".chip, .theme-card").forEach((c) => c.classList.remove("on"));
    btn.classList.add("on");
    lobby[key] = parse(btn.dataset[key]);
    if (key === "theme" || key === "side") renderPreview();
  });
}

function renderPreview() {
  document.querySelectorAll("#opt-theme .theme-card").forEach((c) => {
    c.classList.toggle("on", c.dataset.theme === lobby.theme);
  });
}

function startBotGame() {
  online = false;
  if (unsub) { unsub(); unsub = null; }
  roomCode = "";
  chess = new Chess();
  selected = null;
  legalTargets = new Set();
  clocks = { w: lobby.time, b: lobby.time };
  timeControl = lobby.time;
  lastMoveAt = Date.now();
  status = "active";
  lowWarned = { w: false, b: false };

  myColor = lobby.side === "r" ? (Math.random() < 0.5 ? "w" : "b") : lobby.side;
  opponent = { bot: true, displayName: "Bot", avatar: "avatar-1" };

  $("chess-lobby").classList.add("hidden");
  $("chess-game").classList.remove("hidden");
  document.body.classList.add("chess-playing");
  $("chess-room").classList.add("hidden");
  $("chess-board").className = "chess-board board-" + lobby.theme;

  renderAll();
  if (myColor === "b") botTurn();
}

function backToLobby() {
  if (unsub) { unsub(); unsub = null; }
  online = false;
  roomCode = "";
  status = "active";
  $("chess-game").classList.add("hidden");
  $("chess-lobby").classList.remove("hidden");
}

// ---------------------------------------------------------------------------
// boot
// ---------------------------------------------------------------------------
async function boot() {
  const st = await authReady();
  if (!st.ready) return;

  if (!st.user) { $("chess-gate").classList.remove("hidden"); return; }
  if (!st.profile) { location.href = ROOT + "setup/"; return; }

  me = st.user.uid;
  profile = st.profile;
  $("chess-layout").classList.remove("hidden");

  wireChipRow("opt-mode", "mode", (v) => v);
  wireChipRow("opt-theme", "theme", (v) => v);
  wireChipRow("opt-time", "time", (v) => Number(v));
  wireChipRow("opt-side", "side", (v) => v);
  wireChipRow("opt-level", "level", (v) => Number(v));

  const syncOptions = () => {
    $("opt-side-wrap").classList.toggle("hidden", lobby.mode !== "bot");
    $("opt-level-wrap").classList.toggle("hidden", lobby.mode !== "bot");
    $("opt-time-wrap").classList.remove("hidden");
    // one obvious action: start the bot game, or create a room to share
    $("start-game").classList.remove("hidden");
    $("start-game").textContent = lobby.mode === "bot" ? "Start game with the bot" : "Create room & get a code";
  };
  $("opt-mode").addEventListener("click", syncOptions);
  syncOptions();
  renderPreview();

  $("start-game").addEventListener("click", () => {
    if (lobby.mode === "bot") startBotGame();
    else createRoom(null);
  });
  $("create-room-btn").addEventListener("click", () => createRoom(null));

  $("join-btn").addEventListener("click", () => joinRoom($("join-code").value));
  $("join-code").addEventListener("keydown", (e) => { if (e.key === "Enter") joinRoom($("join-code").value); });

  $("chess-board").addEventListener("click", (e) => {
    const sq = e.target.closest(".sq");
    if (sq) onSquare(sq.dataset.square);
  });

  $("leave-game")?.addEventListener("click", async () => {
    if (online && roomCode) {
      try { await fs.deleteDoc(fs.doc("games", roomCode)); } catch (e) { /* ignore */ }
    }
    backToLobby();
  });

  $("new-game").addEventListener("click", backToLobby);

  window.addEventListener("resize", fitBoard);
  window.addEventListener("load", fitBoard);
  window.addEventListener("orientationchange", () => setTimeout(fitBoard, 120));
  document.addEventListener("visibilitychange", () => { if (!document.hidden) fitBoard(); });
  if (window.ResizeObserver) {
    const wrapEl = document.querySelector(".chess-board-wrap");
    if (wrapEl) new ResizeObserver(fitBoard).observe(wrapEl);
  }

  $("hint-btn").addEventListener("click", () => {
    if (busy || status !== "active" || chess.turn() !== myColor || chess.isGameOver()) return;
    const m = pickMove(chess, 3);
    if (!m) return;
    hintSquares = [m.from, m.to];
    renderBoard();
    toast("Try " + m.san);
  });

  $("undo-btn").addEventListener("click", () => {
    if (online) return toast("Undo is for bot games only.");
    if (busy || chess.isGameOver()) return;
    const hist = chess.history({ verbose: true });
    if (!hist.length) return;
    chess.undo();
    // in a bot game take back both moves so it is your turn again
    if (chess.turn() !== myColor && chess.history().length) chess.undo();
    selected = null;
    legalTargets = new Set();
    hintSquares = [];
    const last = chess.history({ verbose: true }).slice(-1)[0];
    lastMove = last ? { from: last.from, to: last.to } : { from: "", to: "" };
    renderAll();
  });

  $("resign-btn").addEventListener("click", async () => {
    if (status !== "active" || chess.isGameOver()) return;
    status = "resigned";
    if (online && roomCode) {
      fs.updateDoc(fs.doc("games", roomCode), { status: "resigned", updatedAt: fs.serverTimestamp() }).catch(() => {});
    }
    renderStatus();
    $("rematch-btn").hidden = false;
  });

  $("rematch-btn").addEventListener("click", async () => {
    if (online && roomCode) {
      try {
        await fs.updateDoc(fs.doc("games", roomCode), {
          fen: new Chess().fen(), moves: [], turn: "w",
          status: "active", clocks: { w: timeControl, b: timeControl },
          lastMoveAt: Date.now(), updatedAt: fs.serverTimestamp()
        });
      } catch (e) { toast("Could not restart: " + (e.code || e.message)); }
      $("rematch-btn").hidden = true;
      return;
    }
    startBotGame();
  });

  const copy = async (text, label) => {
    try { await navigator.clipboard.writeText(text); toast(label); }
    catch (e) { toast(text); }
  };
  $("copy-code").addEventListener("click", () => copy(roomCode, "Code copied."));
  $("copy-link").addEventListener("click", () => {
    const link = new URL(ROOT + "chess/?room=" + encodeURIComponent(roomCode), location.href).href;
    copy(link, "Invite link copied.");
  });

  // clocks tick
  setInterval(() => {
    if (timeControl <= 0) return;
    renderClocks();
    if (status === "active" && !$("chess-game").classList.contains("hidden")) checkFlag();
  }, 200);

  const room = params.get("room");
  const peerUid = params.get("u");
  if (room) { await joinRoom(room); return; }
  if (peerUid) { await createRoom(peerUid); return; }
}

function checkFlag() {
  const turn = chess.turn();
  const elapsed = (Date.now() - lastMoveAt) / 1000;
  if (clocks[turn] - elapsed <= 0) {
    clocks[turn] = 0;
    status = "flag";
    playSound("lowtime");
    renderStatus();
    if (online && roomCode) {
      fs.updateDoc(fs.doc("games", roomCode), { status: "flag", clocks, updatedAt: fs.serverTimestamp() }).catch(() => {});
    }
  }
}

boot();
