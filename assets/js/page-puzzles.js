// Chess puzzles — a small trainer, separate from the game page.
// Every line in puzzles-data.js was verified with chess.js.

import { state, authReady, esc, toast, ROOT } from "./shell.js";
import { Chess } from "../vendor/chess.js";
import { PUZZLES } from "./puzzles-data.js";

const $ = (id) => document.getElementById(id);

const GLYPH = {
  w: { k: "♔", q: "♕", r: "♖", b: "♗", n: "♘", p: "♙" },
  b: { k: "♚", q: "♛", r: "♜", b: "♝", n: "♞", p: "♟" }
};

const SOLVED_KEY = "sp-puzzles-solved";
let solved = (() => { try { return new Set(JSON.parse(localStorage.getItem(SOLVED_KEY) || "[]")); } catch (e) { return new Set(); } })();

let idx = 0;
let chess = new Chess();
let myColor = "w";
let selected = null;
let legalTargets = new Set();
let lastMove = { from: "", to: "" };
let hintSquare = "";
let step = 0;
let done = false;
let busy = false;

const puzzle = () => PUZZLES[idx];

function saveSolved() {
  try { localStorage.setItem(SOLVED_KEY, JSON.stringify([...solved])); } catch (e) { /* ignore */ }
}

function renderBoard() {
  const el = $("pz-board");
  const rows = chess.board();
  el.innerHTML = rows.map((row, ri) => row.map((sq, ci) => {
    const name = "abcdefgh"[ci] + (8 - ri);
    const light = (ri + ci) % 2 === 0;
    const piece = sq ? `<span class="piece ${sq.color === "w" ? "white" : "black"}">${GLYPH[sq.color][sq.type]}</span>` : "";
    const cls = ["sq", light ? "light" : "dark"];
    if (selected === name) cls.push("selected");
    if (lastMove.from === name || lastMove.to === name) cls.push("lastmove");
    if (legalTargets.has(name)) cls.push(sq ? "hint-capture" : "hint");
    if (hintSquare === name) cls.push("pz-hint-square");
    return `<button class="${cls.join(" ")}" data-square="${name}" type="button" aria-label="${name}">${piece}</button>`;
  }).join("")).join("");
}

function renderStatus() {
  const el = $("pz-status");
  if (done) { el.textContent = "Solved — " + puzzle().title + "."; el.className = "pz-status done"; return; }
  el.textContent = chess.turn() === myColor ? "Your move — find the best move." : "…";
  el.className = "pz-status";
}

function renderList() {
  const list = $("pz-list");
  list.innerHTML = PUZZLES.map((p, i) => `
    <li>
      <button class="pz-item${i === idx ? " active" : ""}" type="button" data-i="${i}">
        <span class="pz-num">${i + 1}</span>
        <span class="pz-name">${esc(p.title)}</span>
        <span class="pz-tick">${solved.has(i) ? "✓" : ""}</span>
      </button>
    </li>`).join("");
  $("pz-count").textContent = `${solved.size} / ${PUZZLES.length} solved`;
}

function renderAll() {
  renderBoard();
  renderStatus();
  renderList();
}

function load(i) {
  idx = ((i % PUZZLES.length) + PUZZLES.length) % PUZZLES.length;
  chess = new Chess(puzzle().fen);
  myColor = chess.turn();
  selected = null;
  legalTargets = new Set();
  lastMove = { from: "", to: "" };
  hintSquare = "";
  step = 0;
  done = false;
  busy = false;
  $("pz-title").textContent = puzzle().title;
  renderAll();
}

function tryMove(from, to) {
  const piece = chess.get(from);
  const move = { from, to };
  if (piece && piece.type === "p" && (to[1] === "8" || to[1] === "1")) move.promotion = "q";
  let played;
  try { played = chess.move(move).san; } catch (e) { return false; }

  if (played !== puzzle().moves[step]) {
    chess.undo();
    toast("Not the move — try again.");
    return false;
  }

  lastMove = { from, to };
  hintSquare = "";
  step++;

  if (step >= puzzle().moves.length) {
    done = true;
    solved.add(idx);
    saveSolved();
    renderAll();
    return true;
  }

  // the forced reply
  busy = true;
  setTimeout(() => {
    try {
      const reply = chess.move(puzzle().moves[step]);
      lastMove = { from: reply.from, to: reply.to };
      step++;
    } catch (e) { console.error(e); }
    busy = false;
    if (step >= puzzle().moves.length) { done = true; solved.add(idx); saveSolved(); }
    renderAll();
  }, 520);
  return true;
}

function onSquare(name) {
  if (busy || done) return;
  if (chess.turn() !== myColor) return;

  if (selected) {
    if (name === selected) { selected = null; legalTargets = new Set(); renderBoard(); return; }
    if (!legalTargets.has(name)) {
      const piece = chess.get(name);
      if (piece && piece.color === myColor) {
        selected = name;
        legalTargets = new Set(chess.moves({ square: name, verbose: true }).map((m) => m.to));
      } else { selected = null; legalTargets = new Set(); }
      renderBoard();
      return;
    }
    const from = selected;
    selected = null;
    legalTargets = new Set();
    tryMove(from, name);
    renderBoard();
    renderStatus();
    return;
  }

  const piece = chess.get(name);
  if (piece && piece.color === myColor) {
    selected = name;
    legalTargets = new Set(chess.moves({ square: name, verbose: true }).map((m) => m.to));
    renderBoard();
  }
}

function hint() {
  if (done) return;
  const want = puzzle().moves[step];
  const found = chess.moves({ verbose: true }).find((m) => m.san === want);
  if (!found) return;
  hintSquare = found.from;
  selected = null;
  legalTargets = new Set();
  renderBoard();
  toast("Look at the highlighted piece.");
}

async function boot() {
  const st = await authReady();
  if (!st.ready) return;

  $("pz-board").addEventListener("click", (e) => {
    const sq = e.target.closest(".sq");
    if (sq) onSquare(sq.dataset.square);
  });
  $("pz-list").addEventListener("click", (e) => {
    const b = e.target.closest(".pz-item");
    if (b) load(Number(b.dataset.i));
  });
  $("pz-next").addEventListener("click", () => load(idx + 1));
  $("pz-retry").addEventListener("click", () => load(idx));
  $("pz-hint").addEventListener("click", hint);

  const wanted = new URLSearchParams(location.search).get("p");
  load(wanted ? Number(wanted) : 0);
}

boot();
