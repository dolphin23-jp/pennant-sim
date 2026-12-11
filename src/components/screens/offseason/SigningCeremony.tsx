import { useEffect, useRef, type CSSProperties } from 'react';

import penUrl from '../../../assets/fountain-pen.webp';
import { sound } from '../../../audio/sound';
import { TINFO } from '../../../data';
import type { TeamKey } from '../../../engine';
import { askText } from '../../../state/offseasonView';
import { signatureLayout } from '../../widgets/ceremonyModel';
import type { PressConferenceSigning } from './PressConferenceModal';

/** The whole ceremony, from the paper rising to the seal; then it clears itself. */
const CEREMONY_MS = 3600;
/** The seal comes down at 2.75 s (the slam in ceremony.css starts at the same moment). */
const STAMP_AT_MS = 2750;

/* The signature is drawn in SVG units: one full square of the name is FONT units wide, so
   the pen (in the same units) follows the characters exactly however the paper is sized. */
const FONT = 40;
const PAD = 6;
const BASELINE = 44;
const HEIGHT = 56;
/** fountain-pen.webp is 520x281 with the nib at its bottom-left corner (0%, 98.9%). */
const PEN_W = FONT * 4.2;
const PEN_H = (PEN_W * 281) / 520;
const NIB_Y = 0.989;
/** The nib writes a little above the baseline, in the middle of the strokes. */
const WRITE_Y = BASELINE - FONT * 0.32;

/**
 * 契約調印: before the press conference, the contract comes up on the desk with the club,
 * the player and the terms set in type; the fountain pen writes the player's name on the
 * signature line, character by character, and the club's 契約 seal comes down on it
 * (ceremony.css). It clears itself, or on a click or Escape, and the caller then opens the
 * press conference. The caller leaves it out when effects are reduced.
 */
export function SigningCeremony({
  signing,
  playerTeam,
  onDone,
}: {
  signing: PressConferenceSigning;
  playerTeam: TeamKey;
  onDone(): void;
}) {
  // The latest callback, so the timers are set once however often the screen re-renders.
  const doneRef = useRef(onDone);
  useEffect(() => {
    doneRef.current = onDone;
  });

  useEffect(() => {
    sound.play('paper');
    const stamp = window.setTimeout(() => sound.play('stamp'), STAMP_AT_MS);
    const timer = window.setTimeout(() => doneRef.current(), CEREMONY_MS);
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') doneRef.current();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.clearTimeout(stamp);
      window.clearTimeout(timer);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const { player, kind } = signing;
  const club = TINFO[playerTeam];
  const resigned = kind === 'fa' && player.faFrom === playerTeam;
  const terms = askText(player);
  const signature = signatureLayout(player.name);
  const viewWidth = signature.width * FONT + PAD * 2;

  return (
    <div className="signing-ceremony" role="presentation" onClick={() => doneRef.current()}>
      <div className="signing-ceremony__paper">
        <div className="signing-ceremony__text" role="status">
          <p className="signing-ceremony__eyebrow">
            {resigned ? 'FA宣言残留' : kind === 'foreign' ? '新外国人選手' : 'FA移籍'}
          </p>
          <h2 className="signing-ceremony__title">選手契約書</h2>
          <dl className="signing-ceremony__terms">
            <div>
              <dt>球団</dt>
              <dd>{club.n}</dd>
            </div>
            <div>
              <dt>選手</dt>
              <dd>{player.name}</dd>
            </div>
            {terms && (
              <div>
                <dt>契約条件</dt>
                <dd>{terms}</dd>
              </div>
            )}
          </dl>
        </div>
        <div className="signing-ceremony__sign" aria-hidden="true">
          <span className="signing-ceremony__sign-label">署名</span>
          <span className="signing-ceremony__line">
            <svg
              className="signing-ceremony__signature"
              viewBox={`0 0 ${viewWidth} ${HEIGHT}`}
              style={{ '--sig-len': signature.width } as CSSProperties}
              focusable="false"
            >
              {signature.glyphs.map((glyph, index) => (
                <text
                  key={index}
                  className="signing-ceremony__glyph"
                  x={PAD + glyph.x * FONT}
                  y={BASELINE}
                  style={{ '--start': glyph.start, '--span': glyph.span } as CSSProperties}
                >
                  {glyph.char}
                </text>
              ))}
              <g
                className="signing-ceremony__pen"
                style={
                  {
                    '--travel': `${signature.width * FONT}px`,
                    '--strokes': Math.max(signature.glyphs.length, 1),
                  } as CSSProperties
                }
              >
                <g className="signing-ceremony__pen-bob">
                  <image
                    href={penUrl}
                    x={PAD}
                    y={WRITE_Y - PEN_H * NIB_Y}
                    width={PEN_W}
                    height={PEN_H}
                  />
                </g>
              </g>
            </svg>
          </span>
          <span className="signing-ceremony__stamp">
            <span className="signing-ceremony__stamp-text">契約</span>
          </span>
        </div>
      </div>
    </div>
  );
}
