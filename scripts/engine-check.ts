/**
 * Rules verification: perft against published reference counts, plus
 * incremental-hash, SAN, PGN and make/unmake integrity checks.
 * Run with: npm run check:engine
 */
import { Position, moveToSan, parsePgn, buildPgn } from '../src/engine/position';
import { START_FEN } from '../src/engine/constants';

interface PerftCase {
  name: string;
  fen: string;
  counts: number[];
}

const cases: PerftCase[] = [
  { name: 'startpos', fen: START_FEN, counts: [20, 400, 8902, 197281] },
  {
    name: 'kiwipete',
    fen: 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1',
    counts: [48, 2039, 97862],
  },
  { name: 'position 3', fen: '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1', counts: [14, 191, 2812, 43238] },
  {
    name: 'position 4',
    fen: 'r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1',
    counts: [6, 264, 9467],
  },
  {
    name: 'position 5',
    fen: 'rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8',
    counts: [44, 1486, 62379],
  },
  {
    name: 'position 6',
    fen: 'r4rk1/1pp1qppp/p1np1n2/2b1p1B1/2B1P1b1/P1NP1N2/1PP1QPPP/R4RK1 w - - 0 10',
    counts: [46, 2079, 89890],
  },
];

let failures = 0;
const fail = (message: string) => {
  failures += 1;
  console.error(`  ✗ ${message}`);
};

for (const testCase of cases) {
  for (let depth = 1; depth <= testCase.counts.length; depth += 1) {
    const position = new Position(testCase.fen);
    const startHash = position.hash;
    const nodes = position.perft(depth);
    const expected = testCase.counts[depth - 1];
    const hashAfter = position.computeHash();
    const ok = nodes === expected && startHash === hashAfter && position.fen() === testCase.fen;
    console.log(`${ok ? '✓' : '✗'} ${testCase.name} depth ${depth}: ${nodes} (expected ${expected})`);
    if (!ok) {
      failures += 1;
      if (startHash !== hashAfter) console.error('  hash drift after perft');
      if (position.fen() !== testCase.fen) console.error(`  fen drift: ${position.fen()}`);
    }
  }
}

// Incremental hash must equal a fresh hash after every move at depth 2.
{
  const root = new Position();
  let mismatches = 0;
  const walk = (position: Position, depth: number) => {
    if (position.hash !== position.computeHash()) mismatches += 1;
    if (depth === 0) return;
    for (const move of position.legalMoves()) {
      const undo = position.makeMove(move);
      walk(position, depth - 1);
      position.unmakeMove(undo);
    }
  };
  walk(root, 2);
  if (mismatches) fail(`${mismatches} incremental hash mismatches`);
  else console.log('✓ incremental zobrist hash matches full recompute');
}

// Make/unmake restores the exact position string and hash.
{
  const root = new Position('r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1');
  let mismatches = 0;
  for (const move of root.legalMoves()) {
    const fen = root.fen();
    const hash = root.hash;
    const undo = root.makeMove(move);
    root.unmakeMove(undo);
    if (root.fen() !== fen || root.hash !== hash) mismatches += 1;
  }
  if (mismatches) fail(`${mismatches} make/unmake mismatches`);
  else console.log('✓ make/unmake round-trips cleanly');
}

// SAN and PGN round trip.
{
  const moves = ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1b5', 'a7a6', 'b5a4', 'g8f6', 'e1g1', 'f6e4', 'd2d4', 'b7b5'];
  const position = new Position();
  const sans: string[] = [];
  for (const uci of moves) {
    const move = position.moveFromUci(uci);
    if (!move) {
      fail(`legal move lookup failed for ${uci}`);
      break;
    }
    sans.push(moveToSan(position, move));
    position.makeMove(move);
  }
  const ruy = sans.join(' ');
  const expected = 'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Nxe4 d4 b5';
  if (ruy !== expected) fail(`SAN mismatch:\n    got      ${ruy}\n    expected ${expected}`);
  else console.log('✓ SAN generation (castling, captures)');

  const pgn = buildPgn({
    moves,
    headers: { White: 'Test', Black: 'Test' },
    result: '*',
  });
  const parsed = parsePgn(pgn);
  if (parsed.moves.join(' ') !== moves.join(' ')) fail(`PGN round trip mismatch: ${parsed.moves.join(' ')}`);
  else console.log('✓ PGN write/parse round trip');

  const annotated = parsePgn(`[Event "Test"]\n1. e4 e5 2. Nf3 Nc6 3. Bb5 {the Spanish} a6 4. Ba4 Nf6 5. O-O Nxe4 1/2-1/2`);
  if (annotated.moves.length !== 10 || annotated.result !== '1/2-1/2') {
    fail(`annotated PGN parse produced ${annotated.moves.length} moves, ${annotated.result}`);
  } else {
    console.log('✓ PGN with comments, results and move numbers');
  }
}

// Checkmate / stalemate detection.
{
  const mate = new Position('rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3');
  const mateStatus = mate.legalMoves().length === 0 && mate.inCheck();
  const stalemate = new Position('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1');
  const stalemateStatus = stalemate.legalMoves().length === 0 && !stalemate.inCheck();
  const insufficient = new Position('7k/8/8/8/8/8/6K1/8 w - - 0 1').insufficientMaterial();
  if (!mateStatus) fail('checkmate not detected');
  if (!stalemateStatus) fail('stalemate not detected');
  if (!insufficient) fail('K vs K not detected as insufficient');
  if (mateStatus && stalemateStatus && insufficient) console.log('✓ mate, stalemate and dead positions');
}

// Promotion and en passant edge cases.
{
  const promo = new Position('8/P7/8/8/8/8/8/7k w - - 0 1');
  const promos = promo.legalMoves().filter((move) => move.promo);
  if (promos.length !== 4) fail(`expected 4 promotion moves, got ${promos.length}`);
  const ep = new Position('rnbqkbnr/ppp1p1pp/8/3pPp2/8/8/PPPP1PPP/RNBQKBNR w KQkq f6 0 3');
  const epMove = ep.moveFromUci('e5f6');
  if (!epMove) fail('en passant capture not generated');
  else {
    const undo = ep.makeMove(epMove);
    if (ep.board[45] !== 0) fail('en passant did not remove the captured pawn');
    ep.unmakeMove(undo);
  }
  if (promos.length === 4 && epMove) console.log('✓ promotion and en passant');
}

if (failures) {
  console.error(`\n${failures} engine check(s) failed.`);
  process.exit(1);
}
console.log('\nAll engine checks passed.');
