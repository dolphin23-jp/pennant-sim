import { useEffect, useRef, useState, type CSSProperties } from 'react';

import { sound } from '../../../audio/sound';
import { TINFO } from '../../../data';
import type { TeamKey } from '../../../engine';
import { useAdvanceProgress, useGameState } from '../../../state/gameState';
import { useSettings } from '../../../state/settings';
import { SeasonDrift } from '../../widgets/SeasonDrift';
import { TeamCrest } from '../../widgets/TeamCrest';
import {
  pendingSpringOpening,
  rememberMoment,
  springOpeningKey,
  springProspects,
  type SpringName,
  type SpringOpeningPending,
} from '../../widgets/seasonMoments';

/** How long the card stays before it clears itself (the fade starts 0.35 s before). */
const SPRING_MS = 5600;
/** The calendar's page turns at 1.1 s (season-moments.css): the chime sounds then. */
const FLIP_AT_MS = 1100;

/**
 * 球春到来: the winter giving way to spring as a new season opens. Snow falls over a cold,
 * dim spring-camp bullpen (spring-arrival.webp), the wall calendar turns from last year to this
 * one, the picture warms into a bright day and sakura petals take over from the snow; then
 * 「2028年シーズン 開幕」 and a few of the club's players: those who grew most over the winter
 * or, when nobody did, its best young players (season-moments.css). It clears itself, or on a
 * click or Escape. Under 演出を控えめに it is the bright picture and the words, standing still.
 */
export function SpringOpening({
  year,
  team,
  names,
  kind,
  onDone,
}: {
  year: number;
  team: TeamKey;
  names: readonly SpringName[];
  /** 'risers': grew most this winter; 'prospects': young players to watch. */
  kind: 'risers' | 'prospects';
  onDone(): void;
}) {
  const { reduceEffects } = useSettings();
  const doneRef = useRef(onDone);
  useEffect(() => {
    doneRef.current = onDone;
  });

  useEffect(() => {
    const flip = reduceEffects ? 0 : window.setTimeout(() => sound.play('chime'), FLIP_AT_MS);
    const timer = window.setTimeout(() => doneRef.current(), SPRING_MS);
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') doneRef.current();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.clearTimeout(flip);
      window.clearTimeout(timer);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [reduceEffects]);

  const club = TINFO[team];
  const heading = kind === 'risers' ? 'この冬に伸びた選手' : '期待の若手';
  const summary = names
    .map((name) =>
      name.gain !== undefined
        ? `${name.name}（${name.pos}、OVR ${name.ovr - name.gain}から${name.ovr}）`
        : `${name.name}（${name.pos}、${name.age}歳、OVR ${name.ovr}）`,
    )
    .join('、');

  return (
    <div
      className={`spring-opening${reduceEffects ? ' spring-opening--still' : ''}`}
      role="presentation"
      onClick={() => doneRef.current()}
      style={{ '--club-color': club.c } as CSSProperties}
    >
      <div className="spring-opening__photo" aria-hidden="true" />
      <div className="spring-opening__winter" aria-hidden="true" />
      {!reduceEffects && (
        <>
          <div className="spring-opening__drift spring-opening__drift--snow" aria-hidden="true">
            <SeasonDrift season="snow" />
          </div>
          <div className="spring-opening__drift spring-opening__drift--sakura" aria-hidden="true">
            <SeasonDrift season="sakura" />
          </div>
        </>
      )}
      <div className="spring-opening__stage" aria-hidden="true">
        <div className="spring-opening__calendar">
          <span className="spring-opening__rings" />
          <div className="spring-opening__page spring-opening__page--new">
            <span className="spring-opening__page-year">{year}</span>
            <span className="spring-opening__page-season">春</span>
          </div>
          {!reduceEffects && (
            <div className="spring-opening__page spring-opening__page--old">
              <span className="spring-opening__page-year">{year - 1}</span>
              <span className="spring-opening__page-season">冬</span>
            </div>
          )}
        </div>
        <p className="spring-opening__eyebrow">球春到来</p>
        <h2 className="spring-opening__title">{year}年シーズン 開幕</h2>
        <p className="spring-opening__club">
          <TeamCrest teamKey={team} size={26} />
          {club.n}
        </p>
        {names.length > 0 && (
          <div className="spring-opening__names">
            <p className="spring-opening__names-head">{heading}</p>
            <ul>
              {names.map((name) => (
                <li key={name.id}>
                  <span className="spring-opening__name">{name.name}</span>
                  <span className="spring-opening__pos">{name.pos}</span>
                  {name.gain !== undefined ? (
                    <span className="spring-opening__gain">
                      OVR {name.ovr - name.gain}→{name.ovr}
                      <strong>+{name.gain}</strong>
                    </span>
                  ) : (
                    <span className="spring-opening__gain">
                      {name.age}歳 OVR {name.ovr}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
      <p className="visually-hidden" role="status">
        球春到来。{year}年シーズン開幕、{club.n}。{names.length ? `${heading}：${summary}` : ''}
      </p>
    </div>
  );
}

/**
 * Brings up 球春到来 on the season screen once per world and season: when the winter was
 * completed on the offseason screen (it leaves a record, seasonMoments.queueSpringOpening),
 * the new season has not played a game yet, and おまかせ進行 is not running. The names are
 * the players the record carries; if nobody grew, the club's best young players now.
 */
export function SpringOpeningGate() {
  const game = useGameState();
  const advancing = useAdvanceProgress() !== null;
  const [shown, setShown] = useState<SpringOpeningPending | null>(null);
  const { worldId, playerTeam } = game;
  const year = game.season.year;
  const opened = game.season.schedule.some((scheduled) => scheduled.played);
  useEffect(() => {
    if (shown || advancing || opened || !playerTeam) return;
    const pending = pendingSpringOpening(worldId, year);
    const key = springOpeningKey(worldId, year);
    if (!pending || !key) return;
    rememberMoment(key);
    setShown(pending);
  }, [shown, advancing, opened, playerTeam, worldId, year]);

  if (!shown || !playerTeam || !game.teams) return null;
  const risers = shown.risers.length > 0;
  return (
    <SpringOpening
      year={shown.year}
      team={playerTeam}
      names={risers ? shown.risers : springProspects(game.teams[playerTeam])}
      kind={risers ? 'risers' : 'prospects'}
      onDone={() => setShown(null)}
    />
  );
}
