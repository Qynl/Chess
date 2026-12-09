/**
 * Plain-language explanations of the unit's evaluation and search.
 *
 * These are generated from the exact linear terms and the exact search result.
 * They describe what the model rewards — not a hidden human-like reasoning
 * process. That distinction is kept explicit in the copy.
 */
import { Position } from '../engine/position';
import { explainPosition, evaluateWhite, FeatureContribution } from '../engine/eval';
import { Weights } from '../engine/model';
import { SearchResult } from '../engine/search';
import { sanList } from './chess';
import { formatCp, formatDuration, formatNumber } from './format';

const FEATURE_PHRASES: Record<string, string> = {
  mat_pawn: 'the material count',
  mat_knight: 'a knight',
  mat_bishop: 'a bishop',
  mat_rook: 'a rook',
  mat_queen: 'a queen',
  pawn_advance: 'advanced pawns',
  center_pawns: 'central pawns',
  doubled_pawns: 'the healthier pawn structure',
  isolated_pawns: 'fewer isolated pawns',
  passed_pawns: 'a dangerous passed pawn',
  pawn_islands: 'connected pawn groups',
  mobility: 'more active pieces',
  king_shield: 'a stronger pawn shield',
  castled: 'a castled king',
  bishop_pair: 'the bishop pair',
  rook_open_file: 'a rook on an open file',
  rook_seventh: 'a rook on the seventh rank',
  development: 'faster development',
  early_queen: 'the opponent’s early queen',
  connected_rooks: 'connected rooks',
  central_control: 'central control',
  placement: 'where the pieces stand',
};

const GROUP_PHRASES: Record<string, string> = {
  Material: 'material',
  Structure: 'pawn structure',
  Activity: 'piece activity',
  'King safety': 'king safety',
  Development: 'development',
};

function signedPawns(cp: number): string {
  const pawns = cp / 100;
  if (Math.abs(pawns) < 0.01) return 'level';
  return `${pawns > 0 ? '+' : ''}${pawns.toFixed(2)}`;
}

function sideName(white: boolean): string {
  return white ? 'White' : 'Black';
}

export interface PositionStory {
  headline: string;
  material: string;
  turn: string;
  scoreCp: number;
  factors: { text: string; tone: 'positive' | 'negative' | 'neutral' }[];
}

export function describePosition(fen: string, weights: Weights): PositionStory {
  let position: Position;
  try {
    position = new Position(fen);
  } catch {
    return {
      headline: 'This position cannot be read.',
      material: '',
      turn: '',
      scoreCp: 0,
      factors: [],
    };
  }

  const score = evaluateWhite(position, weights);
  const explanation = explainPosition(position, weights);
  const materialCp = explanation
    .filter((item) => item.group === 'Material')
    .reduce((sum, item) => sum + item.contribution, 0);
  const materialPawns = position.materialCount();
  const turn = position.turn === 0 ? 'White' : 'Black';

  let headline: string;
  if (Math.abs(score) < 25) headline = 'The position is balanced.';
  else {
    const side = score > 0 ? 'White' : 'Black';
    const pawns = Math.abs(score) / 100;
    headline = `${side} is ahead by about ${pawns.toFixed(2)} pawns.`;
  }

  let material: string;
  if (Math.abs(materialPawns) < 0.5) material = 'Material is level.';
  else {
    const side = materialPawns > 0 ? 'White' : 'Black';
    const amount = Math.abs(materialPawns);
    const piece =
      amount >= 8 ? 'a queen' : amount >= 4.5 ? 'a rook' : amount >= 2.5 ? 'a minor piece' : 'a pawn or two';
    material = `${side} is up ${piece} (${amount.toFixed(1)} points of standard material).`;
  }

  const factors = explanation
    .filter((item) => item.group !== 'Material' && Math.abs(item.contribution) >= 8)
    .slice(0, 4)
    .map((item) => {
      const white = item.contribution > 0;
      const phrase = FEATURE_PHRASES[item.key] ?? item.label.toLowerCase();
      const group = GROUP_PHRASES[item.group] ?? item.group.toLowerCase();
      return {
        text: `${sideName(white)} gains ${(Math.abs(item.contribution) / 100).toFixed(2)} pawns from ${phrase} (${group}).`,
        tone: (white ? 'positive' : 'negative') as 'positive' | 'negative',
      };
    });

  const modelMaterial = materialCp / 100;
  if (Math.abs(modelMaterial) >= 0.3) {
    factors.unshift({
      text: `The model’s own material terms are worth ${modelMaterial > 0 ? '+' : ''}${modelMaterial.toFixed(2)} pawns for White.`,
      tone: modelMaterial > 0 ? 'positive' : 'negative',
    });
  }

  return {
    headline,
    material,
    turn: `${turn} to move.`,
    scoreCp: score,
    factors,
  };
}

export interface SearchStory {
  headline: string;
  lines: string[];
}

export interface ChosenMove {
  uci: string;
  san: string;
  score: number;
}

function moverPerspective(item: FeatureContribution, mover: 0 | 1): number {
  return mover === 0 ? item.contribution : -item.contribution;
}

function afterMovePosition(fen: string, uci: string): Position | null {
  if (!uci) return null;
  try {
    const position = new Position(fen);
    const move = position.moveFromUci(uci);
    if (!move) return null;
    position.makeMove(move);
    return position;
  } catch {
    return null;
  }
}

export function describeSearch(
  fen: string,
  result: SearchResult,
  weights: Weights,
  chosen?: ChosenMove,
): SearchStory {
  let position: Position;
  try {
    position = new Position(fen);
  } catch {
    return { headline: '', lines: [] };
  }
  const mover = position.turn;
  const moverName = mover === 0 ? 'White' : 'Black';
  const lines: string[] = [];

  lines.push(
    `It searched ${result.depth} ${result.depth === 1 ? 'ply' : 'plies'}, scored ${result.branching} legal moves and visited ${formatNumber(
      result.nodes,
    )} nodes in ${formatDuration(result.timeMs)}.`,
  );

  const bestSan = result.bestSan || result.bestUci;
  const playedSan = chosen?.san || chosen?.uci || bestSan;
  const playedScore = chosen?.score ?? result.score;
  const chosenIsBest = !chosen || chosen.uci === result.bestUci;
  let headline: string;
  if (!result.bestUci) {
    headline = 'No legal move was found.';
  } else if (chosenIsBest) {
    headline = `It chooses ${bestSan} for ${moverName}. From ${moverName}’s side, the resulting position is worth ${formatCp(
      result.score,
      result.mateIn,
    )}.`;
  } else {
    const gap = (result.candidates[0].score - (chosen?.score ?? result.score)) / 100;
    headline = `The search’s first choice is ${bestSan}. The unit played ${playedSan} from its human move window${
      gap > 0.001 ? `, ${gap.toFixed(2)} pawns behind` : ', also inside the top group'
    }. From ${moverName}’s side, the resulting position is worth ${formatCp(playedScore)}.`;
  }

  const runnerUp = result.candidates[1];
  if (runnerUp) {
    const margin = result.candidates[0].score - runnerUp.score;
    lines.push(
      `The next choice, ${runnerUp.san || runnerUp.uci}, is ${(margin / 100).toFixed(
        2,
      )} pawns behind. Everything else it considered sits further back.`,
    );
  }

  const after = afterMovePosition(fen, chosen?.uci || result.bestUci);
  if (after) {
    const afterExplain = explainPosition(after, weights);
    const gains = afterExplain
      .filter((item) => moverPerspective(item, mover) >= 4)
      .slice(0, 3)
      .map((item) => `${FEATURE_PHRASES[item.key] ?? item.label.toLowerCase()} ${signedPawns(moverPerspective(item, mover))}`);
    if (gains.length) {
      lines.push(
        `Among the terms it likes after ${playedSan}: ${gains.join(
          ', ',
        )}. Those are concrete reasons the search likes the move — they are components, not the whole score.`,
      );
    }

    if (playedScore < -4) {
      const opponent = mover === 0 ? 'Black' : 'White';
      const drags = afterExplain
        .map((item) => ({ item, value: moverPerspective(item, mover) }))
        .filter((entry) => entry.value <= -4)
        .slice(0, 2)
        .map(
          (entry) =>
            `${FEATURE_PHRASES[entry.item.key] ?? entry.item.label.toLowerCase()} ${signedPawns(entry.value)}`,
        );
      lines.push(
        `The total still sits at ${formatCp(playedScore)} from ${moverName}’s side because ${
          drags.length ? drags.join(' and ') : `${opponent} is on move next and collects the tempo bonus`
        }.`,
      );
    }
    const risks = afterExplain
      .filter((item) => moverPerspective(item, mover) <= -20)
      .slice(0, 2)
      .map((item) => FEATURE_PHRASES[item.key] ?? item.label.toLowerCase());
    if (risks.length) {
      lines.push(`It accepts a cost in ${risks.join(' and ')}, which is already inside the score.`);
    }
  }

  const pvSan = sanList(fen, result.pv)
    .map((entry) => entry.san)
    .filter(Boolean);
  if (pvSan.length > 1) {
    lines.push(
      `${chosenIsBest ? 'The line it expects is' : 'The line after its top choice is'} ${pvSan
        .slice(0, 6)
        .join(' ')}.`,
    );
  }
  if (result.mateIn != null) {
    lines.push(`It sees a forced mate in ${Math.abs(result.mateIn)}.`);
  }
  if (result.aborted) {
    lines.push('The search hit its node or time budget, so the last completed depth is shown.');
  }

  return { headline, lines };
}

/** A one-sentence coaching note for a played move, using the review data. */
export function coachingNote(quality: string, san: string, bestSan: string, note: string): string {
  if (quality === 'best' || quality === 'excellent') return `${san} is right. ${note}`;
  if (quality === 'good') return `${san} is fine. ${note}`;
  if (quality === 'book') return `${san} follows opening theory. ${note}`;
  return `${san}: ${note}${bestSan ? ` The engine’s move was ${bestSan}.` : ''}`;
}
