import { SPECIAL_DESCRIPTIONS, SPECIAL_INDEX } from '../../../data';
import { specialLevel } from '../../../engine';
import type { Player } from '../../../engine';
import { describeSpecialAbilitySynergy } from '../../../presentation/prose';
import { Card, EmptyState, SectionTitle } from '../../ui';

/** 特殊能力: each special ability with its tier, level and what it does. */
export function SpecialTab({ player }: { player: Player }) {
  const specials = player.specials ?? [];
  if (!specials.length) return <EmptyState>特殊能力はありません。</EmptyState>;
  const synergy = describeSpecialAbilitySynergy(player);
  return (
    <Card className="detail-card" ariaLabel="特殊能力一覧">
      <SectionTitle>特殊能力</SectionTitle>
      {synergy && <p className="prose-special-synergy">{synergy}</p>}
      <div className="special-list">
        {specials.map((special) => {
          const definition = SPECIAL_INDEX[special.id] ?? special;
          const level = specialLevel(player, special.id);
          const tier = definition.rarity === 'gold' ? 'gold' : level >= 3 ? 'silver' : 'bronze';
          const icon = tier === 'gold' ? '★' : tier === 'silver' ? '◆' : '●';
          const tierLabel = tier === 'gold' ? '金' : tier === 'silver' ? '銀' : '銅';
          return (
            <div
              className="special-ability-detail"
              key={special.id}
              aria-label={`${tierLabel}特殊能力 ${definition.n}${definition.rarity === 'gold' ? '' : ` レベル${level}`}。${SPECIAL_DESCRIPTIONS[special.id] ?? '試合中の能力判定へ補正を加えます。'}`}
            >
              <span className={`special-badge special-badge--${tier}`}>
                <span aria-hidden="true">{icon}</span>
                <span>{definition.n}</span>
                {definition.rarity !== 'gold' && <span>Lv{level}</span>}
              </span>
              <p>{SPECIAL_DESCRIPTIONS[special.id] ?? '試合中の能力判定へ補正を加えます。'}</p>
            </div>
          );
        })}
      </div>
    </Card>
  );
}
