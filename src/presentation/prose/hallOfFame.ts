import { TINFO } from '../../data';
import type { SeasonHonorId } from '../../engine/honors';
import type { SeasonTitleId } from '../../engine/awards';
import type { BatterStats, PitcherStats, PlayerStats, TeamKey } from '../../engine/types';
import { pickVariant } from './templateEngine';

/** What the record books hold of a career (state/history's HallOfFameProfile). */
export interface HallOfFamePlaqueProfile {
  stats: PlayerStats;
  mlb: PlayerStats | null;
  clubs: readonly TeamKey[];
  seasons: number;
  titles: Partial<Record<SeasonTitleId, number>>;
  honors: Partial<Record<SeasonHonorId, number>>;
  specials: readonly string[];
  position: string | null;
}

export interface HallOfFamePlaqueEntry {
  playerId: string;
  playerName: string;
  isPitcher: boolean;
  teamKey: TeamKey | null;
  retiredYear: number | null;
  careerLine: string;
  reasons: readonly string[];
  vote?: { year: number; ballot: number; percent: number } | null;
  profile?: HallOfFamePlaqueProfile;
}

const TITLE_LABEL: Record<SeasonTitleId, string> = {
  battingAverage: '首位打者',
  hits: '最多安打',
  homeRuns: '本塁打王',
  runsBattedIn: '打点王',
  stolenBases: '盗塁王',
  earnedRunAverage: '最優秀防御率',
  wins: '最多勝',
  strikeouts: '最多奪三振',
  saves: '最多セーブ',
  holds: '最優秀中継ぎ',
};

/** The honors a plaque names, in the order it names them. */
const HONOR_ORDER: Array<{ id: SeasonHonorId; label: string }> = [
  { id: 'tripleCrown', label: '三冠王' },
  { id: 'pitchingTripleCrown', label: '投手三冠' },
  { id: 'mvp', label: 'MVP' },
  { id: 'sawamura', label: '沢村賞' },
  { id: 'japanSeriesMvp', label: '日本シリーズMVP' },
  { id: 'bestNine', label: 'ベストナイン' },
  { id: 'goldenGlove', label: 'ゴールデングラブ賞' },
];

const rate = (value: number) => value.toFixed(3).replace(/^0/, '');
const clubName = (teamKey: TeamKey) => TINFO[teamKey].n;

function clubSentence(entry: HallOfFamePlaqueEntry, profile: HallOfFamePlaqueProfile): string {
  // The books may not hold a career's first seasons, so the plaque counts clubs, not years.
  const { clubs } = profile;
  if (!clubs.length) return '';
  if (clubs.length === 1)
    return profile.mlb
      ? `${clubName(clubs[0]!)}の主力として活躍。`
      : profile.seasons >= 8
        ? `日本でのプロ生活のすべてを、${clubName(clubs[0]!)}で過ごした。`
        : `${clubName(clubs[0]!)}でプレー。`;
  if (clubs.length <= 3) return `${clubs.map(clubName).join('、')}でプレー。`;
  return pickVariant(`hof:${entry.playerId}:clubs`, [
    `${clubName(clubs[0]!)}をはじめ${clubs.length}球団を渡り歩いた。`,
    `${clubName(clubs[0]!)}から${clubs.length}つのユニフォームに袖を通した。`,
  ]);
}

function mlbSentence(profile: HallOfFamePlaqueProfile): string {
  const mlb = profile.mlb;
  if (!mlb) return '';
  if (mlb.type === 'bat')
    return mlb.h > 0
      ? `海を渡り、メジャーでも${mlb.h}安打${mlb.hr ? `・${mlb.hr}本塁打` : ''}を記録した。`
      : '海を渡り、メジャーの舞台にも挑んだ。';
  if (mlb.sv >= 30) return `海を渡り、メジャーでも${mlb.sv}セーブを挙げた。`;
  return mlb.w > 0
    ? `海を渡り、メジャーでも${mlb.w}勝を挙げた。`
    : '海を渡り、メジャーのマウンドにも挑んだ。';
}

function batterSentence(
  entry: HallOfFamePlaqueEntry,
  stats: BatterStats,
  specials: readonly string[],
): string {
  const average = stats.ab ? stats.h / stats.ab : 0;
  const slugger =
    stats.hr >= 350 || (stats.hr >= 200 && stats.ab > 0 && stats.hr / stats.ab >= 0.05);
  const hitter = average >= 0.295 || stats.h >= 2000;
  const speed = stats.sb >= 250;
  const key = `hof:${entry.playerId}:bat`;
  let main: string;
  if (slugger && hitter)
    main = `通算${stats.h}安打・${stats.hr}本塁打、生涯打率${rate(average)}。確実性と長打を兼ね備えた強打者だった。`;
  else if (slugger)
    main = pickVariant(key, [
      `通算${stats.hr}本塁打。打球が描く大きな放物線で、幾度もスタンドを沸かせた長距離砲だった。`,
      `通算${stats.hr}本塁打。一振りで試合の流れを変える長打力が、最大の武器だった。`,
    ]);
  else if (hitter)
    main = `通算${stats.h}安打、生涯打率${rate(average)}。${
      specials.includes('spray') || specials.includes('spray_gold')
        ? '広角に打ち分ける技術'
        : '巧みなバットコントロール'
    }で安打を積み重ねた巧打者だった。`;
  else main = `${stats.g}試合に出場し、通算${stats.h}安打・${stats.hr}本塁打を記録した。`;
  return speed ? `${main}${stats.sb}盗塁の足でも相手を揺さぶった。` : main;
}

function pitcherSentence(entry: HallOfFamePlaqueEntry, stats: PitcherStats): string {
  const innings = Math.floor(stats.ip3 / 3);
  const era = stats.ip3 ? (stats.er * 27) / stats.ip3 : 0;
  const parts: string[] = [];
  if (stats.sv >= 150 && stats.sv * 2 >= stats.w)
    parts.push(
      pickVariant(`hof:${entry.playerId}:pit`, [
        `通算${stats.sv}セーブ。最終回のマウンドを託され続けた守護神だった。`,
        `通算${stats.sv}セーブ。試合を締めくくる役目を、長く背負い続けた。`,
      ]),
    );
  else if (stats.w >= 100 || stats.gs * 2 >= stats.g)
    parts.push(
      `通算${stats.w}勝${stats.l}敗、${innings}投球回。先発の柱としてマウンドを守り続けた。`,
    );
  else if (stats.hld >= 150) parts.push(`通算${stats.hld}ホールド。勝ち試合の終盤を支え続けた。`);
  else parts.push(`${stats.g}試合に登板し、通算${stats.w}勝${stats.sv}セーブを挙げた。`);
  if (stats.k >= 2000) parts.push(`積み上げた奪三振は${stats.k}。`);
  if (innings >= 1000 && era > 0 && era <= 2.9) parts.push(`生涯防御率${era.toFixed(2)}。`);
  return parts.join('');
}

function honorSentence(profile: HallOfFamePlaqueProfile): string {
  const named: string[] = [];
  const add = (label: string, count: number | undefined) => {
    if (count) named.push(count > 1 ? `${label}${count}回` : label);
  };
  for (const honor of HONOR_ORDER.slice(0, 5)) add(honor.label, profile.honors[honor.id]);
  const titles = (Object.entries(profile.titles) as Array<[SeasonTitleId, number]>)
    .filter(([, count]) => count > 0)
    .sort((first, second) => second[1] - first[1]);
  for (const [id, count] of titles) add(TITLE_LABEL[id], count);
  for (const honor of HONOR_ORDER.slice(5)) add(honor.label, profile.honors[honor.id]);
  if (!named.length) return '';
  const shown = named.slice(0, 5);
  return `${shown.join('、')}${named.length > shown.length ? 'など' : ''}に輝いた。`;
}

/** A trait the plaque may name: only what the player has (a special ability, or a split in
 * his record), so a contact hitter is never praised for power he did not have. */
function traitSentence(profile: HallOfFamePlaqueProfile): string {
  const has = (...ids: string[]) => ids.some((id) => profile.specials.includes(id));
  const stats = profile.stats;
  if (stats.type === 'bat') {
    const average = stats.ab ? stats.h / stats.ab : 0;
    const rispAb = stats.rispAb ?? 0;
    const rispAverage = rispAb ? (stats.rispH ?? 0) / rispAb : 0;
    if (rispAb >= 400 && rispAverage >= average + 0.02)
      return `得点圏打率${rate(rispAverage)}。好機でこそ真価を発揮した。`;
    if (has('win', 'co')) return '好機に回ってくる打席ほど力を発揮する、勝負強さが持ち味だった。';
    if (has('eye', 'eye_gold')) return 'ボール球を見極める選球眼も一級品だった。';
    if (has('strong_arm') && profile.position === '捕手')
      return '強肩の捕手として、走者の足も封じた。';
    if (has('ld_art')) return '配球の妙で、投手陣を巧みにリードした。';
    if (has('iron')) return '故障に強く、毎年のように試合に出続けた鉄人でもあった。';
    if (has('run', 'sb', 'sb_gold') && stats.sb >= 100)
      return '塁に出れば、次の塁を狙う走塁も光った。';
    return '';
  }
  if (has('po', 'po_gold')) return '走者を背負ってから一段と力を増す投球が、持ち味だった。';
  if (has('kk', 'kk_gold', 'nobi') && stats.k >= 1000)
    return '空振りを奪う力のある球で、打者をねじ伏せた。';
  if (has('cnr', 'cnr_gold')) return 'コーナーを突く精密な制球で、打者を打ち取った。';
  if (has('gb', 'heavy', 'heavy_gold')) return '重い球でゴロを打たせ、大崩れしない投球を続けた。';
  if (has('tough', 'iron')) return '疲れを知らない体で、長くマウンドに立ち続けた。';
  return '';
}

function voteSentence(entry: HallOfFamePlaqueEntry): string {
  const vote = entry.vote;
  if (!vote)
    return entry.retiredYear == null
      ? '記録の残る以前に活躍した名選手として、殿堂に名を連ねる。'
      : '';
  const share = `${vote.percent.toFixed(1)}%`;
  return vote.ballot === 1
    ? `${vote.year}年、資格を得た最初の記者投票で得票率${share}を集め、殿堂入りした。`
    : `${vote.year}年、資格${vote.ballot}年目の記者投票で得票率${share}に達し、殿堂入りを果たした。`;
}

/**
 * The Hall of Fame plaque, written from the player's own career (8b): his clubs, what kind of
 * player his numbers say he was, the titles and honors he won, a trait his record backs, and
 * the vote that elected him. Always closes on 野球殿堂レリーフ.
 */
export function buildHallOfFamePlaque(entry: HallOfFamePlaqueEntry): string {
  const profile = entry.profile;
  if (!profile) {
    // A career the books hold only in outline: its line and its marks.
    const club = entry.teamKey ? `${TINFO[entry.teamKey].n}などで活躍し、` : '';
    const marks = entry.reasons.length ? `${entry.reasons.slice(0, 3).join('・')}。` : '';
    return `${club}${entry.careerLine}を記録。${marks}${voteSentence(entry)}その名を野球殿堂レリーフに刻む${
      entry.retiredYear ? `（${entry.retiredYear}年引退）` : ''
    }。`;
  }
  const stats = profile.stats;
  const body =
    stats.type === 'bat'
      ? batterSentence(entry, stats, profile.specials)
      : pitcherSentence(entry, stats);
  return [
    clubSentence(entry, profile),
    body,
    mlbSentence(profile),
    honorSentence(profile),
    traitSentence(profile),
    voteSentence(entry),
    'その名を野球殿堂レリーフに刻む。',
  ]
    .filter(Boolean)
    .join('');
}
