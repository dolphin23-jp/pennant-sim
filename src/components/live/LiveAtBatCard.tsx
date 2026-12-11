import { useId, useState } from 'react';

import { useMediaQuery } from '../widgets/useMediaQuery';
import type { AtBatCardData, BatterCard, CardRating, CardSplit, PitcherCard } from './atBatCard';
import { readCardOpen, storeCardOpen } from './livePreferences';
import { FormMark } from './LiveLineupCard';

/** Phones fold the card to one line; held sideways it stays folded (the field needs the
 * little height there is). */
const PHONE_QUERY = '(max-width: 640px)';
const LANDSCAPE_PHONE_QUERY = '(max-height: 500px) and (orientation: landscape)';
/** With the animated broadcast on, a screen short of height folds the card too: the
 * broadcast takes the room. */
const SHORT_QUERY = '(max-height: 1000px)';

function Ratings({ ratings }: { ratings: readonly CardRating[] }) {
  return (
    <ul className="live-card__ratings">
      {ratings.map((entry) => (
        <li key={entry.label} className="live-card__rating">
          <span className="live-card__rating-label">{entry.label}</span>
          <span className={`live-card__grade live-card__grade--${entry.grade}`}>{entry.grade}</span>
          <span className="live-card__rating-value">{entry.value}</span>
          <span className="live-card__bar" aria-hidden="true">
            <span
              className={`live-card__bar-fill live-card__grade--${entry.grade}`}
              style={{ width: `${Math.round(entry.fill * 100)}%` }}
            />
          </span>
        </li>
      ))}
    </ul>
  );
}

function Splits({ splits }: { splits: readonly CardSplit[] }) {
  if (!splits.length) return null;
  return (
    <>
      {splits.map((split) => (
        <span
          key={split.label}
          className={split.current ? 'live-card__split live-card__split--now' : 'live-card__split'}
        >
          {split.label} {split.value}
          {split.current && <span className="visually-hidden">（この打席）</span>}
        </span>
      ))}
    </>
  );
}

function BatterSide({ batter }: { batter: BatterCard }) {
  return (
    <section className="live-card__side" aria-label={`打者 ${batter.name}`}>
      <header className="live-card__head">
        <span className="live-card__role">打者</span>
        {(batter.order || batter.position) && (
          <span className="live-card__slot">
            {batter.order}
            {batter.position && ` ${batter.position}`}
          </span>
        )}
        <strong className="live-card__name">{batter.name}</strong>
        {batter.hand && <span className="live-card__hand">{batter.hand}</span>}
        <FormMark form={batter.form ?? undefined} />
      </header>
      <dl className="live-card__lines">
        <div>
          <dt>今日</dt>
          <dd>
            {batter.today}
            {batter.marks.length > 0 && (
              <span className="live-card__marks" aria-label={`打席結果 ${batter.marks.join('、')}`}>
                {batter.marks.map((mark, index) => (
                  <span key={index} className="live-card__mark" aria-hidden="true">
                    {mark}
                  </span>
                ))}
              </span>
            )}
          </dd>
        </div>
        {batter.season && (
          <div>
            <dt>今季</dt>
            <dd>{batter.season}</dd>
          </div>
        )}
        {(batter.splits.length > 0 || batter.versus) && (
          <div>
            <dt>相性</dt>
            <dd className="live-card__splits">
              <Splits splits={batter.splits} />
              {batter.versus && <span className="live-card__versus">{batter.versus}</span>}
            </dd>
          </div>
        )}
      </dl>
      <Ratings ratings={batter.ratings} />
      {batter.specials.length > 0 && (
        <ul className="live-card__chips" aria-label="特殊能力">
          {batter.specials.map((special) => (
            <li key={special.name} className={`live-card__chip live-card__chip--${special.tier}`}>
              {special.name}
              {special.level !== null && <small>Lv{special.level}</small>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function PitcherSide({ pitcher }: { pitcher: PitcherCard }) {
  return (
    <section className="live-card__side" aria-label={`投手 ${pitcher.name}`}>
      <header className="live-card__head">
        <span className="live-card__role">投手</span>
        <span className="live-card__slot">{pitcher.role}</span>
        <strong className="live-card__name">{pitcher.name}</strong>
        {pitcher.hand && <span className="live-card__hand">{pitcher.hand}</span>}
        <FormMark form={pitcher.form ?? undefined} />
        {pitcher.pitches !== null && (
          <span className="live-card__pitches">{pitcher.pitches}球</span>
        )}
      </header>
      <dl className="live-card__lines">
        <div>
          <dt>今日</dt>
          <dd>{pitcher.today}</dd>
        </div>
        {pitcher.season && (
          <div>
            <dt>今季</dt>
            <dd>{pitcher.season}</dd>
          </div>
        )}
        {pitcher.splits.length > 0 && (
          <div>
            <dt>被打率</dt>
            <dd className="live-card__splits">
              <Splits splits={pitcher.splits} />
            </dd>
          </div>
        )}
      </dl>
      <Ratings ratings={pitcher.ratings} />
      {pitcher.staminaLeft !== null && (
        <div className="live-card__stamina">
          <span className="live-card__rating-label">スタミナ残り</span>
          <span
            className="live-card__bar live-card__bar--stamina"
            role="meter"
            aria-label="スタミナ残り"
            aria-valuemin={20}
            aria-valuemax={100}
            aria-valuenow={pitcher.staminaLeft}
            aria-valuetext={`${pitcher.staminaLeft}%`}
          >
            <span
              className={
                pitcher.staminaLeft <= 50
                  ? 'live-card__bar-fill live-card__bar-fill--low'
                  : 'live-card__bar-fill live-card__bar-fill--stamina'
              }
              style={{ width: `${pitcher.staminaLeft}%` }}
            />
          </span>
          <span className="live-card__rating-value">{pitcher.staminaLeft}%</span>
        </div>
      )}
      {pitcher.pitchTypes.length > 0 && (
        <ul className="live-card__chips" aria-label="変化球（変化量1〜7）">
          {pitcher.pitchTypes.map((pitch) => (
            <li
              key={pitch.type}
              className={
                pitch.outPitch ? 'live-card__chip live-card__chip--out' : 'live-card__chip'
              }
            >
              {pitch.type}
              <small>{pitch.breakLevel}</small>
              {pitch.outPitch && <span className="live-card__out">決め球</span>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/**
 * 打席カード: the batter and the pitcher of the at-bat in view, side by side under the field.
 * Always open on a wide screen; on a phone folded to one line until tapped (the choice is
 * remembered), and folded whenever the phone is held sideways.
 */
export function LiveAtBatCard({
  card,
  broadcast = false,
}: {
  card: AtBatCardData;
  broadcast?: boolean;
}) {
  const short = useMediaQuery(SHORT_QUERY);
  const phone = useMediaQuery(PHONE_QUERY) || (broadcast && short);
  const sideways = useMediaQuery(LANDSCAPE_PHONE_QUERY);
  const [open, setOpen] = useState(readCardOpen);
  const bodyId = useId();
  const compact = phone || sideways;
  const shown = !compact || (open && !sideways);

  return (
    <div
      className={
        sideways
          ? 'live-card live-card--compact live-card--sideways'
          : compact
            ? 'live-card live-card--compact'
            : 'live-card'
      }
      aria-label="打席カード"
      role="group"
    >
      {sideways ? (
        <p className="live-card__toggle">
          <span className="live-card__summary">{card.summary}</span>
        </p>
      ) : (
        phone && (
          <button
            type="button"
            className="live-card__toggle"
            aria-expanded={shown}
            aria-controls={bodyId}
            onClick={() => {
              setOpen(!open);
              storeCardOpen(!open);
            }}
          >
            <span className="live-card__summary">{card.summary}</span>
            <span className="live-card__toggle-label" aria-hidden="true">
              {shown ? '閉じる' : '詳しく'}
            </span>
          </button>
        )
      )}
      <div id={bodyId} className="live-card__body" hidden={!shown}>
        <BatterSide batter={card.batter} />
        <PitcherSide pitcher={card.pitcher} />
      </div>
    </div>
  );
}
