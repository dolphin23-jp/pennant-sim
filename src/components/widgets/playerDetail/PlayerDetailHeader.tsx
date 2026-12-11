import type { CSSProperties, PointerEvent } from 'react';
import { TINFO } from '../../../data';
import {
  displayOVRBreakdown,
  FORM_LEVEL_LABEL,
  formLevel,
  formOf,
  popularityLabel,
  popularityOf,
  TEMPERAMENT_DESCRIPTION,
  TEMPERAMENT_LABEL,
  temperamentOf,
} from '../../../engine';
import type { ClubProspectScoutView, Player, TeamKey } from '../../../engine';
import { Button, LampFigure } from '../../ui';
import { AllStarTicket } from '../AllStarHistory';
import { CARD_RARITY_LABEL, cardRarity, cardRarityNote } from '../cardRarity';
import { roleArtFor, roleArtSrc } from '../../roleArt';
import { PlayerPortrait } from '../PlayerPortrait';
import { PlayerStatusBadges } from '../PlayerStatusBadges';
import { TeamCrest } from '../TeamCrest';
import { Term } from '../Term';

/** 調子 during the season: the level and the number behind it (-10 to +10). */
function FormTicket({ player }: { player: Player }) {
  const form = formOf(player);
  const level = formLevel(form);
  const signed = `${form > 0 ? '+' : form < 0 ? '−' : '±'}${Math.abs(form).toFixed(1)}`;
  return (
    <span
      className={`player-modal__ticket player-modal__ticket--form player-modal__ticket--form-${level}`}
    >
      <Term id="form">調子</Term> {FORM_LEVEL_LABEL[level]}（{signed}）
    </span>
  );
}

/** The light on a gold or legend frame follows the pointer across the card. */
function trackCardLight(event: PointerEvent<HTMLElement>) {
  const box = event.currentTarget.getBoundingClientRect();
  if (box.width === 0 || box.height === 0) return;
  const x = ((event.clientX - box.left) / box.width) * 100;
  const y = ((event.clientY - box.top) / box.height) * 100;
  event.currentTarget.style.setProperty('--card-light-x', `${x.toFixed(1)}%`);
  event.currentTarget.style.setProperty('--card-light-y', `${y.toFixed(1)}%`);
}

/** The player's card at the top of 選手詳細: portrait, tickets, OVR lamp and the actions. */
export function PlayerDetailHeader({
  player,
  clubKey,
  restDate,
  scouting,
  isFavorite,
  onToggleFavorite,
  onClose,
}: {
  player: Player;
  /** The club the player is with (none once retired or abroad). */
  clubKey: TeamKey | null;
  /** The club's next game, for 調子 and rest (null outside the season). */
  restDate: string | null;
  scouting: ClubProspectScoutView | null;
  isFavorite: boolean;
  onToggleFavorite?(playerId: string): void;
  onClose(): void;
}) {
  const headline = displayOVRBreakdown(player, player.isP ? undefined : player.pos);
  const teamColor = clubKey ? TINFO[clubKey].c : null;
  const art = roleArtFor(player);
  // A prospect's OVR is only an estimate, so the card has no frame yet.
  const rarity = scouting ? null : cardRarity(headline.total);
  const shining = rarity === 'gold' || rarity === 'legend';
  return (
    <header
      className={`player-modal__header player-modal__header--illustrated player-modal__header--${art}${rarity ? ` card-rarity card-rarity--${rarity}` : ''}`}
      onPointerMove={shining ? trackCardLight : undefined}
      style={
        {
          borderLeft: `5px solid ${teamColor ?? 'var(--color-accent)'}`,
          '--player-art': `url(${roleArtSrc(art)})`,
          '--player-art-team': teamColor ?? 'var(--color-accent)',
        } as CSSProperties
      }
    >
      {rarity && (
        <>
          {/* The frame cut from the generated card borders, and for gold and legend the
              foil that catches the light (showpiece.css). */}
          <span className="card-rarity__frame" aria-hidden="true" />
          {shining && <span className="card-rarity__foil" aria-hidden="true" />}
        </>
      )}
      <div className="player-modal__identity">
        <PlayerPortrait
          player={player}
          teamKey={clubKey}
          size={64}
          className="player-modal__portrait"
        />
        <div className="player-modal__identity-text">
          <div className="player-modal__title-row">
            {clubKey && <TeamCrest teamKey={clubKey} size={32} className="player-modal__crest" />}
            {player.jerseyNumber !== undefined && (
              <span className="player-modal__jersey">#{player.jerseyNumber}</span>
            )}
            <h1 className="player-modal__title" id="player-modal-title">
              {player.name}
            </h1>
            {rarity && (
              <span
                className={`card-rarity-badge card-rarity-badge--${rarity}`}
                title={cardRarityNote(rarity)}
              >
                {CARD_RARITY_LABEL[rarity]}
              </span>
            )}
          </div>
          <div className="player-modal__meta" id="player-modal-description">
            <span className="player-modal__ticket" style={{ borderColor: teamColor ?? undefined }}>
              {player.age}歳
            </span>
            <span className="player-modal__ticket" style={{ borderColor: teamColor ?? undefined }}>
              {player.isP ? player.role : player.pos}
            </span>
            <span className="player-modal__ticket player-modal__ticket--popularity">
              <Term id="popularity">人気</Term> {popularityOf(player)}・
              {popularityLabel(popularityOf(player))}
            </span>
            <span
              className={`player-modal__ticket player-modal__ticket--temperament player-modal__ticket--${temperamentOf(player)}`}
              title={TEMPERAMENT_DESCRIPTION[temperamentOf(player)]}
            >
              <Term id="temperament">{TEMPERAMENT_LABEL[temperamentOf(player)]}</Term>
            </span>
            <AllStarTicket playerId={player.id} />
            {restDate && <FormTicket player={player} />}
            <PlayerStatusBadges player={player} restDate={restDate} />
          </div>
        </div>
      </div>
      <div className="player-modal__actions">
        {scouting ? (
          <LampFigure
            label="推定OVR"
            value={scouting.estimatedOvr}
            elite={false}
            compact
            ariaLabel={`推定OVR ${scouting.ovrRange[0]}から${scouting.ovrRange[1]}`}
          />
        ) : (
          <LampFigure
            label="OVR"
            value={headline.total}
            elite={headline.total >= 80}
            compact
            ariaLabel={`OVR ${headline.total}`}
          />
        )}
        {onToggleFavorite && (
          <button
            type="button"
            className={`favorite-toggle${isFavorite ? ' favorite-toggle--on' : ''}`}
            aria-pressed={isFavorite}
            aria-label={
              isFavorite ? `${player.name}を推し選手から外す` : `${player.name}を推し選手にする`
            }
            title={isFavorite ? '推し選手から外す' : '推し選手にする'}
            onClick={() => onToggleFavorite(player.id)}
          >
            <span aria-hidden="true">{isFavorite ? '★' : '☆'}</span>
            推し
          </button>
        )}
        <Button onClick={onClose} color="var(--color-surface-muted)" ariaLabel="選手詳細を閉じる">
          閉じる
        </Button>
      </div>
    </header>
  );
}
