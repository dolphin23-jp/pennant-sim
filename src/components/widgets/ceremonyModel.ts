import { formatManYen } from '../../engine/contracts';

/*
 * The arithmetic behind the off-field ceremonies (ceremony.css): where each character of a
 * signature falls so the pen can follow it, the glyphs of a salary for the slot reels, and
 * the words that say what a trade moved. Kept apart from the components so the tests can
 * reach it without a browser.
 */

/** One character of a signature: where it starts and how wide it is, in em. */
export interface SignatureGlyph {
  char: string;
  /** Left edge from the start of the signature (em). */
  x: number;
  /** How far the pen moves across it (em). */
  advance: number;
  /** When the pen reaches it, as a share of the whole signature (0-1). */
  start: number;
  /** How long the pen stays on it, as a share of the whole signature. */
  span: number;
}

export interface SignatureLayout {
  glyphs: SignatureGlyph[];
  /** The whole signature's width (em). */
  width: number;
}

/** A space is a short gap; Latin letters and half-width kana are narrow; the rest is a full
 * square, as kanji and kana are set. */
function advanceOf(char: string): number {
  if (/\s/.test(char)) return 0.5;
  const code = char.codePointAt(0) ?? 0;
  if (code <= 0x024f) return 0.6;
  if (code >= 0xff61 && code <= 0xff9f) return 0.5;
  return 1;
}

/**
 * The signature written one character at a time. Names are stored as 「姓 名」, so the space
 * between becomes a half-square gap and no glyph is drawn for it. The pen moves at an even
 * speed, so each character is written over the share of the time its width takes.
 */
export function signatureLayout(name: string): SignatureLayout {
  const chars = Array.from(name.trim());
  const placed: Omit<SignatureGlyph, 'start' | 'span'>[] = [];
  let x = 0;
  for (const char of chars) {
    const advance = advanceOf(char);
    if (!/\s/.test(char)) placed.push({ char, x, advance });
    x += advance;
  }
  const width = x;
  const glyphs = placed.map((glyph) => ({
    ...glyph,
    start: width ? glyph.x / width : 0,
    span: width ? glyph.advance / width : 0,
  }));
  return { glyphs, width };
}

/** A piece of a formatted salary: a digit for a reel (`column` counts the reels from the
 * left), or the text between (億, 万円, a comma). */
export type SalaryGlyph =
  { kind: 'digit'; digit: number; column: number } | { kind: 'text'; text: string };

/** 「1億2000万円」 → 1 億 2 0 0 0 万円: each digit gets a reel, the units stand still. */
export function salaryGlyphs(text: string): SalaryGlyph[] {
  const glyphs: SalaryGlyph[] = [];
  let column = 0;
  for (const char of Array.from(text)) {
    if (/[0-9]/.test(char)) {
      glyphs.push({ kind: 'digit', digit: Number(char), column });
      column += 1;
      continue;
    }
    const last = glyphs[glyphs.length - 1];
    if (last?.kind === 'text') last.text += char;
    else glyphs.push({ kind: 'text', text: char });
  }
  return glyphs;
}

export type SalaryTrend = 'up' | 'down' | 'same';

/** A raise, a cut, or the same pay as this season. */
export function salaryTrend(before: number, after: number): SalaryTrend {
  if (after > before) return 'up';
  if (after < before) return 'down';
  return 'same';
}

/** Full turns of the reel before it settles: the further right, the longer it spins, so the
 * reels stop one after another from the left as a slot machine's do. */
export function reelTurns(column: number): number {
  return 1 + Math.min(Math.max(column, 0), 4);
}

/**
 * The strip on one reel: whole turns of 0-9, then up to the digit it stops on, which is the
 * last cell. `stop` is that cell's index, how many cells the strip moves up.
 */
export function slotReel(digit: number, column: number): { cells: number[]; stop: number } {
  const target = Math.min(Math.max(Math.round(digit), 0), 9);
  const cells: number[] = [];
  for (let turn = 0; turn < reelTurns(column); turn++)
    for (let cell = 0; cell <= 9; cell++) cells.push(cell);
  for (let cell = 0; cell <= target; cell++) cells.push(cell);
  return { cells, stop: cells.length - 1 };
}

/** What a trade moves one way: players by name, and the cash if it goes that way. */
export interface TradeSide {
  players: string[];
  /** 「金銭1億円」, when cash moves this way. */
  cash: string | null;
}

/**
 * The two sides of a trade as the user's club sees it. `receive` and `give` follow
 * TradeOffer: `receive` is what the user's club sends away, `give` what it gets; cash is
 * positive when the user's club receives it.
 */
export function tradeSides(offer: {
  give: readonly { name: string }[];
  receive: readonly { name: string }[];
  cash: number;
}): { outgoing: TradeSide; incoming: TradeSide } {
  const cash = offer.cash ? `金銭${formatManYen(Math.abs(offer.cash))}` : null;
  return {
    outgoing: {
      players: offer.receive.map((player) => player.name),
      cash: offer.cash < 0 ? cash : null,
    },
    incoming: {
      players: offer.give.map((player) => player.name),
      cash: offer.cash > 0 ? cash : null,
    },
  };
}

function sideText(side: TradeSide): string {
  const items = [...side.players, ...(side.cash ? [side.cash] : [])];
  return items.length ? items.join('・') : 'なし';
}

/** The trade in one sentence, for the screen reader under 「トレード成立」. */
export function tradeSummary(
  partner: string,
  sides: { outgoing: TradeSide; incoming: TradeSide },
): string {
  return `${partner}とのトレードが成立しました。放出：${sideText(sides.outgoing)}。獲得：${sideText(sides.incoming)}。`;
}
