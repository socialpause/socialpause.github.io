// Chess puzzles — every line was verified with chess.js (SAN matches, mates are mates).
// "moves" alternates: your move, the forced reply, your move, …
// "level" is a rough difficulty: 1 = mate in one, 2 = mate in two / promotion.
export const PUZZLES = [
  { title: "Back-rank mate", fen: "6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1", moves: ["Ra8#"] },
  { title: "Scholar's mate", fen: "r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5Q2/PPPP1PPP/RNB1K1NR w KQkq - 4 4", moves: ["Qxf7#"] },
  { title: "Smothered mate", fen: "6rk/6pp/8/4N3/8/8/8/6K1 w - - 0 1", moves: ["Nf7#"] },
  { title: "Take the last rank", fen: "2r3k1/5ppp/8/8/8/8/5PPP/2R3K1 w - - 0 1", moves: ["Rxc8#"] },
  { title: "Rook on the eighth", fen: "4k3/8/4K3/8/8/8/8/7R w - - 0 1", moves: ["Rh8#"] },
  { title: "Ladder mate in two", fen: "7k/8/8/8/8/8/R7/1R5K w - - 0 1", moves: ["Ra7", "Kg8", "Rb8#"] },
  { title: "Promote with check", fen: "6k1/P5pp/8/8/8/8/8/6K1 w - - 0 1", moves: ["a8=Q+", "Kf7"] }
];

