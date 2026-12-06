import type { SeasonRecap } from '../../state/seasonRecap';

/**
 * 8a: シーズンの総括, the body shared by the season-end card and the postseason screen: the
 * owner's word on the season, the club's MVP (and a young player to watch), the season's
 * moments, and a line to next season.
 */
export function SeasonRecapPanel({
  recap,
  onSelectPlayer,
  showOwner = true,
}: {
  recap: SeasonRecap;
  onSelectPlayer?(playerId: string): void;
  /** The season-end card shows the owner's word above its own lines. */
  showOwner?: boolean;
}) {
  const playerButton = (playerId: string, name: string) =>
    onSelectPlayer ? (
      <button
        type="button"
        className="season-recap__player"
        onClick={() => onSelectPlayer(playerId)}
        aria-label={`${name}の選手詳細を見る`}
      >
        {name}
      </button>
    ) : (
      <strong>{name}</strong>
    );
  return (
    <section className="season-recap" aria-label={`${recap.year}年シーズンの総括`}>
      {showOwner && <blockquote className="prose-owner-quote">{recap.ownerQuote}</blockquote>}
      <dl className="season-recap__facts">
        {recap.mvp && (
          <div className="season-recap__fact">
            <dt>チームMVP</dt>
            <dd>
              {playerButton(recap.mvp.playerId, recap.mvp.playerName)}
              <span className="season-recap__line">{recap.mvp.summary}</span>
            </dd>
          </div>
        )}
        {recap.rising && (
          <div className="season-recap__fact">
            <dt>来季が楽しみな若手</dt>
            <dd>
              {playerButton(recap.rising.playerId, recap.rising.playerName)}
              <span className="season-recap__line">
                {recap.rising.age}歳・{recap.rising.summary}
              </span>
            </dd>
          </div>
        )}
      </dl>
      {recap.highlights.length > 0 && (
        <div className="season-recap__moments">
          <span className="season-recap__label">今季の名場面</span>
          <ol className="season-recap__moment-list">
            {recap.highlights.map((moment) => (
              <li key={`${moment.date}:${moment.text}`}>
                <span className="season-recap__date">{moment.date}</span>
                {moment.text}
              </li>
            ))}
          </ol>
        </div>
      )}
      <p className="season-recap__next">{recap.nextSeason}</p>
    </section>
  );
}
