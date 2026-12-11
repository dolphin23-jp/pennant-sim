import { useEffect, useState } from 'react';

import { useSettings } from '../../state/settings';
import type { MonthlyMvpCalendar as Calendar } from './seasonSignals';

/** Notices whose page has already turned in this session: it turns once, when the notice
 * first appears, not each time the dashboard is opened again. */
const turned = new Set<string>();

/**
 * A small tear-off calendar beside a monthly MVP notice: the award's month on the page, the
 * year on the red header (season-signals.css). The first time the notice is shown the blank
 * page on top tears away and the month's page flips down. aria-hidden: the notice's title
 * already names the month.
 */
export function MonthlyMvpCalendar({
  noticeId,
  calendar,
}: {
  noticeId: string;
  calendar: Calendar;
}) {
  const { reduceEffects } = useSettings();
  // Read once, on mount, so the page turns through to the end even after it is marked.
  const [fresh] = useState(() => !turned.has(noticeId));
  useEffect(() => {
    turned.add(noticeId);
  }, [noticeId]);
  const turning = fresh && !reduceEffects;
  return (
    <span className={`mvp-calendar${turning ? ' mvp-calendar--turning' : ''}`} aria-hidden="true">
      <span className="mvp-calendar__head">{calendar.year}</span>
      <span className="mvp-calendar__page">
        <span className="mvp-calendar__month">
          {/* 3・4月: the dot set tight, so a two-month page stays narrow. */}
          {calendar.month.split('・').map((month, index) => (
            <span key={month}>
              {index > 0 && <span className="mvp-calendar__dot">・</span>}
              {month}
            </span>
          ))}
          <small>月</small>
        </span>
        {calendar.kind && <span className="mvp-calendar__kind">{calendar.kind}</span>}
      </span>
      {turning && <span className="mvp-calendar__torn" />}
    </span>
  );
}
