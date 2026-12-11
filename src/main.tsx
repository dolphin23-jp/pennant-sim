import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import App from './App';
import { registerOfflineWorker } from './pwa/register';
import './styles.css';
import './styles/confirm-dialog.css';
import './styles/debug-edit.css';
import './styles/dashboard.css';
import './styles/draft.css';
import './styles/game-detail.css';
import './styles/game-results.css';
import './styles/manager.css';
import './styles/newspaper.css';
import './styles/offseason.css';
import './styles/market.css';
import './styles/history.css';
import './styles/live.css';
import './styles/live-card.css';
import './styles/play-by-play.css';
import './styles/player-development.css';
import './styles/player-tables.css';
import './styles/postseason.css';
import './styles/race.css';
import './styles/roster.css';
import './styles/schedule.css';
import './styles/scoreboard.css';
import './styles/season-nav.css';
import './styles/standings.css';
import './styles/team-select.css';
import './styles/title.css';
import './styles/year-review.css';
import './styles/records.css';
import './styles/draft-report.css';
import './styles/season-ux.css';
import './styles/tactics.css';
import './styles/season-flow.css';
import './styles/all-star.css';
import './styles/team-strength.css';
import './styles/collection.css';
import './styles/trade-builder.css';
import './styles/honors-history.css';
import './styles/prose.css';
import './styles/player-career.css';
import './styles/club-staff.css';
import './styles/jerseys-retirement.css';
import './styles/draft-scouting.css';
import './styles/graphics-upgrade.css';
import './styles/art-direction.css';
import './styles/spectacle.css';
import './styles/presentation.css';
import './styles/pitch-arsenal.css';
import './styles/save-status.css';
import './styles/help.css';
import './styles/showpiece.css';
import './styles/live-stage.css';
import './styles/live-broadcast.css';
import './styles/ceremony.css';
import './styles/honours.css';
import './styles/season-signals.css';
import './styles/live-moments.css';
import './styles/season-moments.css';
import './styles/career-moments.css';
// Last: the rules for screens with little height override the layouts above.
import './styles/short-screen.css';

const root = document.getElementById('root');

if (!root) {
  throw new Error('Root element was not found.');
}

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

registerOfflineWorker();
