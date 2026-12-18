import type { BattleHistoryTeamMember } from '../state/history';
import { SpeciesSprite } from './SpeciesSprite';

export interface HistoryTeamSpritesProps {
  members: readonly BattleHistoryTeamMember[];
  class?: string;
}

/**
 * Own-team roster snapshot for history cards and the history viewer header: up to six front
 * sprites, no team name, with the species name available to assistive tech and hover. Unknown
 * team snapshots render nothing (callers hide the whole section).
 */
export function HistoryTeamSprites({ members = [], class: className }: HistoryTeamSpritesProps) {
  const visible = members.filter((member) => member.species.trim().length > 0).slice(0, 6);
  if (visible.length === 0) return null;
  const classes = className ? `history-team-sprites ${className}` : 'history-team-sprites';
  return (
    <span class={classes} role="list" aria-label="Team used Pokémon">
      {visible.map((member, index) => (
        <span
          class="history-team-sprite"
          role="listitem"
          title={member.species}
          data-species={member.species}
          key={`${member.species}-${index}`}
        >
          <SpeciesSprite
            species={member.species}
            shiny={member.shiny === true}
            class="history-team-sprite-img"
          />
          <span class="sr-only">{member.species}</span>
        </span>
      ))}
    </span>
  );
}
