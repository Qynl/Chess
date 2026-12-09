/**
 * A small, verified curriculum. Each position is legal, each solution is
 * checked against the rules engine, and every explanation is about the chess
 * on the board rather than a generic tip.
 */
export type LessonKind = 'mate' | 'find' | 'defend';

export interface Lesson {
  id: string;
  title: string;
  level: string;
  concept: string;
  goal: string;
  fen: string;
  /** Accepted first moves in UCI. */
  solutions: string[];
  kind: LessonKind;
  hints: [string, string, string];
  explanation: string;
  followUp: string;
}

export const LESSONS: Lesson[] = [
  {
    id: 'loose-queen',
    title: 'Take the loose queen',
    level: '01 · board vision',
    concept: 'Checks, captures, threats',
    goal: 'Black’s queen is in the open. Win it.',
    fen: '4k3/pppp1ppp/8/3q4/8/2N5/PPPP1PPP/4K3 w - - 0 1',
    solutions: ['c3d5'],
    kind: 'find',
    hints: [
      'Before every move, look for checks, captures and threats — in that order.',
      'Your knight on c3 already attacks a square in Black’s half. Who is standing there?',
      'Play Nxd5. The queen has no defender, so the capture simply wins it.',
    ],
    explanation:
      'Nxd5 wins the queen because nothing defends d5. This is the simplest habit in chess: scan for free material before you plan anything. The knight was already attacking d5; the queen walked into it.',
    followUp:
      'A loose piece is not always a blunder. Ask “what is defending it?” before you take. Both sides get sharper at that question.',
  },
  {
    id: 'back-rank',
    title: 'The back rank',
    level: '02 · mate patterns',
    concept: 'Back-rank mate',
    goal: 'Deliver checkmate in one move.',
    fen: '6k1/5ppp/8/8/8/8/5PPP/4R1K1 w - - 0 1',
    solutions: ['e1e8'],
    kind: 'mate',
    hints: [
      'A king with no escape squares is a king in a cage.',
      'The g-file and the h-file are blocked by Black’s own pawns. Which open line is left?',
      'Re8#. The rook controls the whole eighth rank and the king has nowhere to go.',
    ],
    explanation:
      'Re8 is mate because the rook covers f8, g8 and h8 along the eighth rank, while Black’s own pawns occupy f7, g7 and h7. The king is not attacked by anything else — it simply has no legal square.',
    followUp:
      'This is why players make “luft” — a small pawn move that gives the king a flight square before the heavy pieces arrive.',
  },
  {
    id: 'scholars-finish',
    title: 'Finish the Scholar’s mate',
    level: '03 · attacking the king',
    concept: 'Weakest square: f7',
    goal: 'White has one move that ends the game.',
    fen: 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4',
    solutions: ['h5f7'],
    kind: 'mate',
    hints: [
      'The queen and bishop are both aimed at the same square near Black’s king.',
      'f7 is defended only by the king. Is it also attacked by the bishop?',
      'Qxf7#. The queen takes the pawn, the bishop protects the queen, and the king is trapped.',
    ],
    explanation:
      'Qxf7 is checkmate: the bishop on c4 defends the queen, so the king cannot take it. The king’s escape squares are occupied or covered: d8 by the queen, f8 by the bishop, e7 by the queen’s line.',
    followUp:
      'The Scholar’s mate punishes careless development. If Black had developed calmly and defended f7, the early queen would have been a target instead.',
  },
  {
    id: 'knight-fork',
    title: 'Fork the king and queen',
    level: '04 · tactics',
    concept: 'Knight forks',
    goal: 'Find the check that wins the queen.',
    fen: '2q3k1/5ppp/8/3N4/8/8/PPP2PPP/6K1 w - - 0 1',
    solutions: ['d5e7'],
    kind: 'find',
    hints: [
      'A knight fork works when one jump attacks two valuable things at once.',
      'Jump to a square that touches both g8 and c8.',
      'Ne7+ checks the king and attacks the queen. After the king moves, Nxc8.',
    ],
    explanation:
      'Ne7+ is a fork. The knight attacks g8 (the king) and c8 (the queen). Black must answer the check first, and the queen cannot capture the knight, so the queen is lost on the next move.',
    followUp:
      'Knights are the best forking pieces because their attack pattern is invisible to beginners. Before moving a knight, look at its eight possible landing squares.',
  },
  {
    id: 'castle-now',
    title: 'Castle before you attack',
    level: '05 · opening principles',
    concept: 'King safety and development',
    goal: 'Play the move that puts the king somewhere safe.',
    fen: 'r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4',
    solutions: ['e1g1'],
    kind: 'find',
    hints: [
      'The centre is about to open. Where do you want the king when that happens?',
      'The bishop on c5 is aimed at f2, next to your king. You have a move that fixes that.',
      'O-O. The king reaches g1, the rook reaches f1, and your king is no longer a target.',
    ],
    explanation:
      'Castling does two jobs at once: it tucks the king behind a pawn shield and brings the rook into the game. In this position White has developed a knight and a bishop; castling completes the opening.',
    followUp:
      '“Castle early” is not a rule for its own sake. It is a way to stop the opponent’s first real attack from landing on an exposed king.',
  },
  {
    id: 'promote',
    title: 'Promote the pawn',
    level: '06 · endgames',
    concept: 'Queening a pawn',
    goal: 'Turn the passed pawn into a winning piece.',
    fen: '6k1/1P4pp/8/8/8/8/6PP/6K1 w - - 0 1',
    solutions: ['b7b8q'],
    kind: 'find',
    hints: [
      'A pawn on the seventh rank is one square away from becoming the strongest piece.',
      'b8 is empty and the pawn is already on b7.',
      'b8=Q+ — promote to a queen. Do not settle for anything less when the queen is available.',
    ],
    explanation:
      'b8=Q+ gives check and gives White a queen. The black king cannot stop the promotion, so White converts the endgame immediately. A passed pawn on the seventh rank is often worth more than a piece.',
    followUp:
      'In some positions an underpromotion to a knight is the only win. Here the queen is clearly best: no stalemate, no piece can take it.',
  },
];

const KEY = 'noughtmate.learn.v1';

export function loadLessonsDone(): Set<string> {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as string[];
    return new Set(Array.isArray(parsed) ? parsed.filter((entry) => typeof entry === 'string') : []);
  } catch {
    return new Set();
  }
}

export function saveLessonsDone(done: Set<string>): void {
  try {
    localStorage.setItem(KEY, JSON.stringify([...done]));
  } catch {
    // Progress simply stays in memory if storage is blocked.
  }
}
