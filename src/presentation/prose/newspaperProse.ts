import { CENTRAL, PACIFIC, TINFO } from '../../data';
import type { BatterLine, GameBoxScore, PitcherLine } from '../../engine/boxScore';
import { displayOVR } from '../../engine/ratings';
import { fip, wrcPlus } from '../../engine/sabermetrics';
import type {
  AccumulatedStats,
  League,
  Player,
  ScheduleGame,
  StandingRecord,
  TeamKey,
  Teams,
} from '../../engine/types';
import {
  detectRivalries,
  formerClubFact,
  type FormerClubIndex,
  type Rivalry,
} from '../../engine/rivalries';
import { applicable, buildGameFacts } from './gameFacts';
import { pickTemplate, pickVariant } from './templateEngine';

export interface SportsPaperDeck {
  /** Dramatic 4-8 character sports-paper kicker badge (e.g. "劇的幕切れ", "剛腕対決制す"). */
  kicker: string;
  /** Rich subhead capturing game flow (comeback, slugfest, pitchers' duel, etc.). Color:
   * template wording, chosen so that what it states holds (GameFacts). */
  subhead: string;
  /** Optional pennant showdown / historic card lead-in (#10). Color. */
  showdownLead: string | null;
  /** Facts that make the meeting more than a game: last October's series, the season
   * series, a player against a former club. Read from the record, never invented. */
  facts: string[];
}

/** What the deck can know beyond the box score. */
export interface DeckStory {
  /** The meeting's rivalries (detectRivalries), strongest first. */
  rivalries?: readonly Rivalry[];
  /** Every player's clubs by season (formerClubsByPlayer), for 古巣 facts. */
  formerClubs?: FormerClubIndex;
  /** Each club's record just after this game, when the season's games are known; without
   * it the standings passed are read. */
  recordAfter?: (teamKey: TeamKey) => { w: number; l: number } | null;
}

/** Color leads for the historic cards only (rivalries.ts TRADITIONAL_CARDS). */
const TRADITIONAL_LEADS: Record<string, readonly string[]> = {
  伝統の一戦: [
    '球史を彩る宿命のライバル対決「伝統の一戦」は、今夜も意地とプライドがぶつかり合った。',
    '世代を超えて日本中が注目する「伝統の一戦」。ベンチの采配から1球の配球まで火花が散った。',
    '絶対に負けられない盟主と猛虎の激突。スタンドを二分する大声援の中、濃密なドラマが紡がれた。',
  ],
  東京ダービー: [
    '首都・東京の覇権を争うライバル対決は、スタンドの応援合戦そのままの熱戦となった。',
    '同じ東京を本拠地とする両軍の対決。プライドを懸けた主砲と救援陣の意地が交錯した。',
  ],
  関西ダービー: [
    '関西の野球ファンを二分する注目のダービーマッチに、球場は異様な熱気に包まれた。',
    'なにわと阪神間の威信を懸けた関西対決。独特の熱量と大歓声がグラウンドを揺らした。',
  ],
  北日本ダービー: [
    '北海道と東北の誇りを背負う北日本対決。熱い地元ファンの声援がグラウンドに響いた。',
    '北の大地と杜の都を結ぶライバルカード。両軍の地元ファンが声を張り上げた。',
  ],
};

function computeMaxDeficitOvercome(box: GameBoxScore, winnerSide: 'home' | 'away'): number {
  let homeRunning = 0;
  let awayRunning = 0;
  let maxDeficit = 0;
  for (const inn of box.innings) {
    awayRunning += inn.away ?? 0;
    if (winnerSide === 'home') {
      maxDeficit = Math.max(maxDeficit, awayRunning - homeRunning);
    } else {
      maxDeficit = Math.max(maxDeficit, homeRunning - awayRunning);
    }
    homeRunning += inn.home ?? 0;
    if (winnerSide === 'home') {
      maxDeficit = Math.max(maxDeficit, awayRunning - homeRunning);
    } else {
      maxDeficit = Math.max(maxDeficit, homeRunning - awayRunning);
    }
  }
  return maxDeficit;
}

/**
 * #7 & #10: 60+ game-flow sports-paper subheads & showdown/rivalry lead-ins. A template that
 * states a fact (継投, 先制, 終盤の逆転, 貯金, 敵地) is used only when the game's facts hold it.
 */
export function buildSportsPaperDeck(
  box: GameBoxScore,
  standings?: Partial<Record<TeamKey, StandingRecord>>,
  story: DeckStory = {},
): SportsPaperDeck {
  const key = `deck:${box.gameId}`;
  const homeWon = box.homeScore > box.awayScore;
  const winnerKey = box.tie ? box.homeKey : homeWon ? box.homeKey : box.awayKey;
  const loserKey = box.tie ? box.awayKey : homeWon ? box.awayKey : box.homeKey;
  const winClub = TINFO[winnerKey].press;
  const loseClub = TINFO[loserKey].press;
  const totalRuns = box.homeScore + box.awayScore;
  const totalHits = box.homeHits + box.awayHits;
  const margin = Math.abs(box.homeScore - box.awayScore);
  const maxDeficit = box.tie ? 0 : computeMaxDeficitOvercome(box, homeWon ? 'home' : 'away');
  const facts = buildGameFacts(box, story.recordAfter ?? ((teamKey) => standings?.[teamKey]));
  const relay = facts.winnerPitchers >= 2;
  const goAhead = facts.goAheadInning ?? box.innings.length;

  const rivalries =
    story.rivalries ??
    detectRivalries({ homeKey: box.homeKey, awayKey: box.awayKey, date: box.date, schedule: [] });
  const meetingFacts = rivalries.filter((rivalry) => rivalry.fact).map((rivalry) => rivalry.fact);
  const formerClub = story.formerClubs ? formerClubFact(box, story.formerClubs) : null;
  const deckFacts = [...meetingFacts.slice(0, 2), ...(formerClub ? [formerClub] : [])];

  // #10: Showdown / historic card lead
  let showdownLead: string | null = null;
  const isInterleague = TINFO[box.homeKey].lg !== TINFO[box.awayKey].lg;
  const hStand = standings?.[box.homeKey];
  const aStand = standings?.[box.awayKey];
  const tradition = rivalries.find((rivalry) => rivalry.kind === 'tradition');
  if (
    !isInterleague &&
    hStand?.rank &&
    aStand?.rank &&
    ((hStand.rank === 1 && aStand.rank === 2) || (hStand.rank === 2 && aStand.rank === 1)) &&
    (hStand.g ?? 0) >= 25
  ) {
    showdownLead = pickVariant(`${key}:tennozan`, [
      `【天王山・首位攻防戦】ペナントの行方を占う1位・2位直接対決。1敗の重みが違うヒリつく一戦となった。`,
      `【首位決戦・直接対決】ゲーム差が1試合で2つ動く大一番。ベンチもスタンドも短期決戦さながらの緊張感に包まれた。`,
      `【頂上激突カード】リーグの覇権を争う上位2球団が激突。互いに勝ちパターンを惜しみなく注ぎ込んだ。`,
    ]);
  } else if (
    !isInterleague &&
    hStand?.rank &&
    aStand?.rank &&
    hStand.rank <= 4 &&
    aStand.rank <= 4 &&
    Math.abs(hStand.rank - aStand.rank) === 1 &&
    (hStand.g ?? 0) >= 85
  ) {
    showdownLead = pickVariant(`${key}:csrace`, [
      `【Aクラス生き残り決戦】クライマックスシリーズ進出圏内を巡る直接対決は、執念と執念がぶつかり合った。`,
      `【終盤サバイバル直接対決】順位ひとつで明暗が分かれる秋の大一番。1球への集中力が極限まで高まった。`,
    ]);
  } else if (tradition && TRADITIONAL_LEADS[tradition.title]) {
    showdownLead = `【${tradition.title}】${pickVariant(`${key}:rival`, TRADITIONAL_LEADS[tradition.title]!)}`;
  } else if (isInterleague) {
    showdownLead = pickVariant(`${key}:ilLead`, [
      `【セ・パ交流戦】普段は交わらない両リーグの野球観が激突する交流戦カード。`,
      `【セ・パ威信対決】リーグ間の貯金とプライドを懸けた交流戦ならではの緊迫カード。`,
      `【交流戦スペシャル】リーグの垣根を越えたバッテリーと打者が火花を散らす交流戦。`,
    ]);
  }
  const deck = (kicker: string, subhead: string): SportsPaperDeck => ({
    kicker,
    subhead,
    showdownLead,
    facts: deckFacts,
  });

  if (box.tie) {
    return deck(
      pickVariant(`${key}:tieK`, [
        '総力戦ドロー',
        '死闘痛み分け',
        '譲らぬ執念',
        '決着つかず熱戦',
        '両軍粘りの引分',
      ]),
      pickTemplate(
        `${key}:tieS`,
        applicable([
          [
            `両軍ベンチが継投と采配を尽くした総力戦は決着つかず。{homeScore}対{awayScore}で勝敗なしの痛み分けに終わった。`,
            facts.extraInnings,
          ],
          `互いに一歩も引かない息詰まる攻防。あと一本を許さぬ粘りの守りで引き分けに持ち込んだ。`,
          [
            `延長までもつれ込んだ熱戦は両投手陣が踏ん張りドロー決着。次戦へ意地を持ち越した。`,
            facts.extraInnings,
          ],
          [
            `ベンチ入り戦力を総動員した消耗戦は{homeScore}―{awayScore}の引き分け。敗北を拒む両軍の底力が光った。`,
            facts.extraInnings,
          ],
          [
            `決定打を許さぬリリーフ陣の意地の張り合い！息を呑むロングゲームは痛み分けで幕を閉じた。`,
            facts.extraInnings,
          ],
          `{homeScore}対{awayScore}で勝敗はつかず、両軍が星を分け合った。`,
        ]),
        { homeScore: box.homeScore, awayScore: box.awayScore },
      ),
    );
  }

  const hasNoHit = box.notableEvents.some(
    (e) => e.type === 'perfectGame' || e.type === 'noHitter' || e.type === 'combinedNoHitter',
  );
  if (hasNoHit) {
    return deck(
      pickVariant(`${key}:nohitK`, ['球史に刻む快挙', '伝説の無安打劇', '大記録達成の夜']),
      pickTemplate(
        `${key}:nohit`,
        [
          `相手打線に1本の安打も許さぬ圧巻の投球ショー！{winClub}が歴史的ノーヒット快挙で球場を震撼させた。`,
          `スコアボードに並び続けた「0」と無安打の勲章。{winClub}バッテリーが完璧な配球で大記録を打ち立てた。`,
          `27個のアウトすべてがドラマだった。球威・制球・守備が極限で融合し、{winClub}が不滅の金字塔を樹立した。`,
          `球場全体が1球ごとにどよめいた最終回。{winClub}が一切の反撃を封じ込め、記憶に残る無安打勝利を飾った。`,
        ],
        { winClub },
      ),
    );
  }

  if (box.walkoff) {
    const isWalkoffHr = box.notableEvents.some((e) => e.type === 'walkoffHr');
    return deck(
      isWalkoffHr
        ? pickVariant(`${key}:woHrK`, ['劇的サヨナラ弾', '衝撃サヨナラ砲', '一閃サヨナラ弾'])
        : pickVariant(`${key}:woK`, ['歓喜のサヨナラ劇', '劇的サヨナラ決着', '執念のサヨナラ打']),
      pickTemplate(
        `${key}:wo`,
        [
          `最後の最後にドラマが待っていた！{winClub}が本拠地総立ちの劇的サヨナラ勝ちで{loseClub}を振り切った。`,
          `土壇場の集中力が勝敗を分けた。歓喜の輪が広がるホームベース上で{winClub}ナインが勝利を分かち合った。`,
          `諦めない執念が結実！終盤の緊迫した空気を一振りで破り、{winClub}が劇的な幕切れを演出した。`,
          `本拠地ファンの祈りが届いた最終盤。{winClub}が勝負強さを発揮し、劇的なサヨナラ白星をつかみ取った。`,
          `ウォーターシャワーが夜空に舞った！粘る{loseClub}を最終盤で仕留め、{winClub}が劇的サヨナラ勝利！`,
          `1球に懸けた思いが白球に乗り移った。スタジアムを熱狂の渦に叩き込む{winClub}の千両役者ぶり！`,
        ],
        { winClub, loseClub },
      ),
    );
  }

  if (maxDeficit >= 4) {
    return deck(
      pickVariant(`${key}:bigCbK`, [
        `${maxDeficit}点差大逆転`,
        `驚異の${maxDeficit}点差逆転`,
        `怒涛の大逆転劇`,
      ]),
      pickTemplate(
        `${key}:bigComeback`,
        applicable([
          [
            `最大{maxDeficit}点のビハインドを跳ね返す驚異の執念！{winClub}が終盤の猛攻で試合をひっくり返した。`,
            goAhead >= 7,
          ],
          [
            `最大{maxDeficit}点のビハインドを跳ね返す驚異の執念！{winClub}が{goAhead}回に試合をひっくり返した。`,
            facts.goAheadFromBehind,
          ],
          [
            `最大{maxDeficit}点のビハインドを跳ね返す驚異の執念！追いついた{winClub}が{goAhead}回に勝ち越した。`,
            !facts.goAheadFromBehind,
          ],
          `敗色濃厚のムードを一変させる怒涛の反撃！{winClub}打線が火を噴き、{loseClub}投手陣を飲み込んだ。`,
          [
            `これぞ野球の醍醐味という大逆転劇。粘る中継ぎ陣が流れを呼び込み、{winClub}が劇的勝利を飾った。`,
            relay,
          ],
          [
            `序盤の大量失点にも心は折れなかった。着実に差を詰めた{winClub}が終盤に鮮やかな逆転劇を完成させた。`,
            (facts.maxDeficitInning ?? 99) <= 3 && goAhead >= 7,
          ],
          [
            `ベンチの声出しが奇跡を呼んだ！{maxDeficit}点差をひっくり返した{winClub}の底力に敵地も騒然。`,
            facts.winnerHome === false,
          ],
          [
            `つないで、つないで一気に大逆転！{loseClub}の安全圏リードを粉砕した{winClub}の驚異的な爆発力！`,
            facts.biggestInning >= 4,
          ],
        ]),
        { maxDeficit, winClub, loseClub, goAhead },
      ),
    );
  }

  if (box.shutoutTeam === winnerKey && margin <= 2) {
    return deck(
      relay
        ? pickVariant(`${key}:shutK`, ['鉄壁の零封リレー', '完璧な完封継投', '息詰まる零封劇'])
        : pickVariant(`${key}:cgsoK`, ['圧巻の完封劇', '孤高の完封ショー', '熱投ゼロ封勝利']),
      pickTemplate(
        `${key}:tightShutout`,
        applicable([
          `わずか{winRuns}点を守り抜く痺れる投手戦！{winClub}投手陣が最後まで得点を許さず完封勝利を収めた。`,
          [
            `1球の失投も許されない緊迫のゼロ行進。{winClub}が虎の子のリードを完封リレーで守り切った。`,
            relay,
          ],
          [
            `これぞプロの投手戦。{winClub}が要所を締める完璧な継投と堅守で{loseClub}打線を零封した。`,
            relay,
          ],
          [
            `{winClub}の先発が一人で投げ抜き、{loseClub}打線にスコアボードのゼロを並べ続けた。`,
            !relay,
          ],
          [
            `スコアボードに並べた9つのゼロ。{winClub}バッテリーの緻密な配球が{margin}点差のゲームを制した。`,
            !facts.extraInnings,
          ],
          `少ない好機でもぎ取った{winRuns}点を最後まで死守！{winClub}のディフェンス力が凝縮された完封白星。`,
          `ピンチでも動じないマウンド度胸！{loseClub}の反撃の芽を摘み続けた{winClub}が会心のシャットアウト勝ち。`,
        ]),
        {
          winClub,
          loseClub,
          margin,
          winRuns: Math.max(box.homeScore, box.awayScore),
        },
      ),
    );
  }

  if (box.extraInnings) {
    return deck(
      pickVariant(`${key}:exK`, ['延長死闘を制す', '執念の延長決着', '延長戦の末に凱歌']),
      pickTemplate(
        `${key}:extra`,
        applicable([
          `9回では決着がつかぬ総力戦！延長で均衡を破った{winClub}が、粘る{loseClub}を振り切って大きな1勝を手にした。`,
          [
            `ベンチ総動員の延長サバイバルを制したのは{winClub}！勝負どころの1本と救援陣の踏ん張りが光った。`,
            relay,
          ],
          [
            `時計の針が進む死闘の果て、最後に笑ったのは{winClub}。リリーフ陣の我慢強さが勝ち越し打を呼び込んだ。`,
            relay,
          ],
          [
            `互いに譲らぬ延長戦、わずかな好機を逃さなかった{winClub}が敵地で価値ある白星をもぎ取った。`,
            facts.winnerHome === false,
          ],
        ]),
        { winClub, loseClub },
      ),
    );
  }

  if (totalRuns >= 15 || totalHits >= 24) {
    return deck(
      pickVariant(`${key}:slugK`, ['壮絶な空中戦', '火の出る乱打戦', '猛打爆発の死闘']),
      pickTemplate(
        `${key}:slugfest`,
        applicable([
          `両軍合わせて{totalHits}安打・{totalRuns}得点が飛び交う大乱打戦！最後は打ち勝った{winClub}が死闘を制した。`,
          [
            `取られたら取り返すノーガードの打撃戦。火の出るような打線の応酬を{winClub}がねじ伏せた。`,
            facts.leadChanges >= 1,
          ],
          `スコアボードが休む暇もない激しい点の取り合い！中軸の破壊力で上回った{winClub}に軍配が上がった。`,
          [
            `投手陣が悲鳴を上げる猛打の嵐。計{totalRuns}得点のシーソーゲームを{winClub}が制して大きな1勝。`,
            facts.leadChanges >= 2,
          ],
          [
            `スタンドが何度も沸き返った計{totalHits}安打の打撃ショー！終盤に突き放した{winClub}が乱戦にケリをつけた。`,
            facts.winnerRuns.late >= 2,
          ],
        ]),
        { totalHits, totalRuns, winClub },
      ),
    );
  }

  if (margin >= 7) {
    return deck(
      pickVariant(
        `${key}:blowK`,
        applicable([
          '投打圧倒の大勝',
          ['猛攻ビッグイニング', facts.biggestInning >= 4],
          '圧巻の快勝劇',
        ]),
      ),
      pickTemplate(
        `${key}:blowout`,
        applicable([
          [
            `序盤から主導権を握った{winClub}が猛攻{winRuns}得点！投打が完璧に噛み合い{loseClub}を一蹴した。`,
            goAhead <= 3 && facts.maxDeficit === 0,
          ],
          [
            `打線がつながり一気のビッグイニング！{winClub}が先発を大量援護で楽にし、快勝を収めた。`,
            facts.biggestInning >= 4,
          ],
          `上位から下位まで快音が響いた{winClub}。圧倒的な得点力でワンサイドゲームに持ち込んだ。`,
          [
            `上位から下位まで切れ目なく快音が響いた{winClub}！計{winRuns}得点の猛攻でリリーフ陣も温存する理想的な大勝。`,
            facts.winnerPitchers <= 2,
          ],
          `勢いに乗ったら止まらない！{winClub}打線が相手投手陣を次々と攻略し、文句なしの圧勝を飾った。`,
        ]),
        { winClub, loseClub, winRuns: Math.max(box.homeScore, box.awayScore) },
      ),
    );
  }

  if (maxDeficit >= 1) {
    return deck(
      pickVariant(
        `${key}:cbK`,
        applicable([
          '鮮やかな逆転勝ち',
          '執念の逆転白星',
          ['中盤に試合覆す', goAhead >= 4 && goAhead <= 6],
        ]),
      ),
      pickTemplate(
        `${key}:comeback`,
        applicable([
          [
            `先制を許す展開も慌てず騒がず。好機を確実にものにした{winClub}が試合巧者ぶりを発揮して逆転勝利！`,
            !facts.winnerScoredFirst,
          ],
          [
            `中盤の集中打で流れを引き寄せた{winClub}。リードを奪ってからは盤石の継投で逃げ切った。`,
            goAhead >= 4 && goAhead <= 6 && relay,
          ],
          [
            `粘り強い攻撃で流れを引き寄せた{winClub}が、{goAhead}回に試合をひっくり返した。`,
            facts.goAheadFromBehind,
          ],
          [
            `先行を許しながらも追いついた{winClub}が、{goAhead}回に勝ち越して試合を決めた。`,
            !facts.goAheadFromBehind,
          ],
          `一時ビハインドもベンチの采配が的中。攻守にリズムを取り戻した{winClub}が逆転で白星をつかんだ。`,
          `我慢の投球が逆転劇を生んだ。粘り強く反撃の機会を待った{winClub}が好機をモノにして{loseClub}をうっちゃった。`,
        ]),
        { winClub, loseClub, goAhead },
      ),
    );
  }

  if (margin === 1) {
    return deck(
      pickVariant(`${key}:oneK`, ['1点差の死闘制す', '執念の1点差勝利', '僅差の接戦に凱歌']),
      pickTemplate(
        `${key}:oneRun`,
        applicable([
          [
            `最終回まで息もつかせぬ1点差の攻防！{winClub}が執念の継投と好守で{loseClub}の反撃を断ち切った。`,
            relay,
          ],
          `わずかな隙も許されない接戦をものにした{winClub}。接戦での強さが光る価値ある白星となった。`,
          [
            `あと一本を許さないバッテリーの意地！{winClub}が痺れる1点差ゲームを制して貯金を積み上げた。`,
            facts.winnerAboveFive === true,
          ],
          [
            `終盤のピンチを凌ぎ切った{winClub}リリーフ陣に拍手。1点の重みを感じる緊迫の好ゲームだった。`,
            relay,
          ],
          `紙一重の勝負を分けたのは守備と走塁の精度。しぶとく1点を守り抜いた{winClub}が接戦をモノにした。`,
        ]),
        { winClub, loseClub },
      ),
    );
  }

  const winPitchers = box.pitcherLines.filter((p) => p.teamKey === winnerKey);
  if (winPitchers.length === 1 && winPitchers[0]!.ip3 >= 27) {
    return deck(
      pickVariant(`${key}:cgK`, ['圧巻の完投勝利', 'エース堂々の完投', '1人で投げ抜く快投']),
      pickTemplate(
        `${key}:cgS`,
        [
          `先発・{ace}が9回を1人で投げ抜く圧巻の完投ショー！ブルペンを休ませる最高の形で{winClub}が快勝した。`,
          `最後まで球威が衰えなかった{ace}の熱投！打線の援護にも恵まれ、{winClub}が堂々の完投白星を挙げた。`,
        ],
        { ace: winPitchers[0]!.name, winClub },
      ),
    );
  }

  return deck(
    pickVariant(
      `${key}:stdK`,
      applicable([
        '投打噛み合い快勝',
        '盤石の試合運び',
        '危なげなく白星',
        ['理想的な先行逃げ切り', facts.winnerScoredFirst],
      ]),
    ),
    pickTemplate(
      `${key}:standard`,
      applicable([
        [
          `先制・中押し・ダメ押しと理想的な試合運び！{winClub}が安定した戦いぶりで{loseClub}を下した。`,
          facts.winnerScoredFirst &&
            facts.winnerRuns.early > 0 &&
            facts.winnerRuns.middle > 0 &&
            facts.winnerRuns.late > 0,
        ],
        [
          `先発が試合を作り、打線が効率よく加点。{winClub}が隙のない野球で着実に白星を手にした。`,
          facts.winnerStarterQuality,
        ],
        `攻守に安定した内容を見せた{winClub}。一度もリードを許さず、危なげない勝利を収めた。`,
        `要所を締める投球とつながる打線。{winClub}がチーム力を示す快勝でカードの主導権を握った。`,
        [
          `序盤のリードを勝利の方程式できっちり締めくくり！{winClub}が横綱相撲で{loseClub}を退けた。`,
          goAhead <= 3 && facts.winnerPitchers >= 3,
        ],
        `好守が投手を盛り立て、好機でしっかりタイムリー。{winClub}らしい手堅い野球が光る1勝となった。`,
      ]),
      { winClub, loseClub },
    ),
  );
}

export interface HeroInterview {
  heroId: string;
  heroName: string;
  teamKey: TeamKey;
  roleBadge: string;
  statSummary: string;
  quote: string;
}

function scoreBatterHero(line: BatterLine, walkoffPlayerId?: string): number {
  let s = line.h * 2 + line.hr * 7 + line.rbi * 4 + line.d * 1.5 + line.t * 2.5 + line.sb * 1.5;
  if (line.playerId === walkoffPlayerId) s += 18;
  return s;
}

function scorePitcherHero(line: PitcherLine): number {
  let s = (line.ip3 / 3) * 2.2 + line.k * 0.9 - line.er * 3.5;
  if (line.decision === 'W') s += 8;
  if (line.decision === 'S') s += 5;
  // A complete-game shutout is the starter's win; nine scoreless innings in a game won
  // later in extra innings are not.
  if (line.ip3 >= 27 && line.er === 0 && line.decision === 'W') s += 14;
  // Without the win or the save, a pitcher rarely stands alone on the podium.
  if (line.decision !== 'W' && line.decision !== 'S') s -= 6;
  return s;
}

/**
 * #8: Deterministic Hero Interview ("お立ち台") quote tailored to the hero's feat, age, origin, and temperament.
 */
export function buildHeroInterview(
  box: GameBoxScore,
  playerLookup?: ReadonlyMap<string, Player>,
): HeroInterview | null {
  if (box.tie) return null;
  const winnerKey = box.homeScore > box.awayScore ? box.homeKey : box.awayKey;
  const walkoffEvt = box.notableEvents.find(
    (e) => (e.type === 'walkoff' || e.type === 'walkoffHr') && e.teamKey === winnerKey,
  );

  const batters = box.batterLines.filter((b) => b.teamKey === winnerKey);
  const pitchers = box.pitcherLines.filter((p) => p.teamKey === winnerKey);

  let bestBatter: BatterLine | null = null;
  let bestBatterScore = -999;
  for (const b of batters) {
    const sc = scoreBatterHero(b, walkoffEvt?.playerId);
    if (sc > bestBatterScore) {
      bestBatterScore = sc;
      bestBatter = b;
    }
  }

  let bestPitcher: PitcherLine | null = null;
  let bestPitcherScore = -999;
  for (const p of pitchers) {
    const sc = scorePitcherHero(p);
    if (sc > bestPitcherScore) {
      bestPitcherScore = sc;
      bestPitcher = p;
    }
  }

  const pickPitcher =
    bestPitcher !== null && (bestPitcherScore >= bestBatterScore + 1.5 || bestBatter === null);

  if (pickPitcher && bestPitcher) {
    const player = playerLookup?.get(bestPitcher.playerId);
    const temp = player?.temperament ?? 'steady';
    const ipWhole = Math.floor(bestPitcher.ip3 / 3);
    const ipRem = bestPitcher.ip3 % 3;
    const ipStr = ipRem === 0 ? `${ipWhole}回` : `${ipWhole}回${ipRem}/3`;
    const season =
      bestPitcher.decision === 'S'
        ? `（今季${bestPitcher.seasonSvAfter}S）`
        : bestPitcher.decision === 'W'
          ? `（今季${bestPitcher.seasonWAfter}勝目）`
          : '';
    const statSummary = `${ipStr} ${bestPitcher.er}自責点 ${bestPitcher.k}奪三振${season}`;
    const key = `hero:pit:${box.gameId}:${bestPitcher.playerId}`;

    let quote: string;
    if (bestPitcher.ip3 >= 27 && bestPitcher.er === 0 && bestPitcher.decision === 'W') {
      quote = pickVariant(`${key}:cgso`, [
        '「最後までマウンドを譲らないつもりで投げました。捕手のリードとバックの守備に感謝したいです！」',
        '「9回のマウンドに上がった時の歓声で疲れが吹き飛びました。最高に気持ちいい完封です！」',
        '「1球1球丁寧に低めを突いた結果がゼロにつながりました。次もチームの勝利に貢献します！」',
        '「ブルペン陣が連投で頑張っていたので、今日は自分が9回まで投げ切ると決めていました！」',
        '「スコアボードにゼロが並んでいくのが心地よかったです。ファンの声援が最後のひと押しになりました！」',
      ]);
    } else if (bestPitcher.decision === 'S') {
      quote = pickVariant(`${key}:save`, [
        '「みんながつないでくれた1点だったので、絶対にホームを踏ませない気持ちで腕を振りました！」',
        '「9回のマウンドは独特の緊張感がありますが、それが自分の生きがいです。今日も締められてホッとしています！」',
        '「先発と中継ぎの汗を無駄にするわけにはいきません。次も呼ばれたら3人でピシャリと抑えます！」',
        '「登場曲と一緒にスタンドが沸くのを見てスイッチが入りました。チームの勝利が一番の薬です！」',
      ]);
    } else if (bestPitcher.k >= 10) {
      quote = pickVariant(`${key}:highK`, [
        '「今日は真っ直ぐの走りも変化球のキレも抜群でした。強気にストライクゾーンで勝負できた結果です！」',
        '「三振の数は意識していませんでしたが、追い込んでから理想通りのボールがいきましたね！」',
        '「捕手のミットめがけて思い切り腕を振った結果が二桁奪三振につながりました。手応え十分です！」',
      ]);
    } else if (player?.foreignProfile) {
      quote = pickVariant(`${key}:foreign`, [
        '「アリガトウゴザイマス！日本のファンの声援は本当にクレイジーで最高だよ！次も勝つためにベストを尽くすよ！」',
        '「キャッチャーのサインを信じて低めに集めたのが良かったね。チームメイトのディフェンスに感謝したい！」',
        '「日本の打者は本当に粘り強いけれど、今日は自分のベストピッチができた。サイコーでーす！」',
      ]);
    } else if (temp === 'bigStage') {
      quote = pickVariant(`${key}:big`, [
        '「大歓声の中で投げるのが本当に楽しいです！ピンチでも絶対に抑えてやると強気で腕を振りました！」',
        '「みんながつないでくれたリードだったので、気合だけで押し切りました！明日も応援よろしくお願いします！」',
        '「最高でーす！打線が点を取ってくれると信じていたので、自分のボールを投げ込むだけでした！」',
        '「こういう注目される試合ほど燃えるタイプなんです！皆さんの声援でもう5キロ球速が出ました！」',
      ]);
    } else if ((player?.age ?? 26) <= 22) {
      quote = pickVariant(`${key}:young`, [
        '「先輩方が声をかけてくれて落ち着いて投げられました。1勝ずつ信頼を積み重ねていきたいです！」',
        '「がむしゃらにミットだけを見て投げました。チームの勝ちに貢献できて本当にうれしいです！」',
        '「緊張で足が震えそうでしたが、初球のストライクで吹っ切れました。もっともっと成長します！」',
        '「一軍のマウンドで勝つことがこんなに嬉しいとは思いませんでした。ウイニングボールは大切に飾ります！」',
      ]);
    } else if ((player?.age ?? 26) >= 33) {
      quote = pickVariant(`${key}:vet`, [
        '「球速以上に緩急と間合いで勝負できました。若い投手たちにまだまだ負けない姿を見せたいですね。」',
        '「長年やってきて、苦しいイニングの凌ぎ方は体に染みついています。野手の援護に心から感謝です。」',
        '「1試合1試合が勝負のつもりでマウンドに上がっています。ベテランらしく粘りの投球ができて良かったです。」',
      ]);
    } else {
      quote = pickVariant(`${key}:steady`, [
        '「先頭打者を出すまいと意識したのが良いリズムにつながりました。野手の皆さんの好守のおかげです。」',
        '「自分の仕事はゲームを作ることだけ。粘り強く投げ切れて良かったですし、次戦へしっかり調整します。」',
        '「厳しい場面もありましたが、捕手と話し合って冷静にコースを突けました。大きな1勝だと思います。」',
        '「調子自体は絶好調ではありませんでしたが、使える球種でうまくカウントを整えられました。」',
        '「中盤のピンチを最少失点で切り抜けられたのが大きかったです。来週の登板も期待に応えます！」',
      ]);
    }

    return {
      heroId: bestPitcher.playerId,
      heroName: bestPitcher.name,
      teamKey: winnerKey,
      roleBadge:
        bestPitcher.decision === 'S'
          ? '守護神・お立ち台'
          : bestPitcher.decision === 'W'
            ? '勝利投手・お立ち台'
            : '好投・お立ち台',
      statSummary,
      quote,
    };
  }

  if (!bestBatter) return null;
  const player = playerLookup?.get(bestBatter.playerId);
  const temp = player?.temperament ?? 'steady';
  const statParts = [`${bestBatter.ab}打数${bestBatter.h}安打`];
  if (bestBatter.hr > 0) statParts.push(`${bestBatter.hr}本塁打`);
  if (bestBatter.rbi > 0) statParts.push(`${bestBatter.rbi}打点`);
  const statSummary = statParts.join(' ');
  const key = `hero:bat:${box.gameId}:${bestBatter.playerId}`;

  let quote: string;
  if (walkoffEvt?.playerId === bestBatter.playerId) {
    quote = pickVariant(`${key}:wo`, [
      '「後ろにつなぐ気持ちで振ったら最高の感触でした！ファンの皆さんの大声援が打球を運んでくれました！」',
      '「自分で決めてやると思って打席に入りました！みんながチャンスを作ってくれたので本当に最高です！」',
      '「頭が真っ白になるくらいうれしいです！苦しい試合でしたけど、最後に笑えて良かったです！」',
      '「ベンチのみんなに水をかけられて最高に冷たくて気持ちいいです！明日も勝って連勝しましょう！」',
      '「追い込まれても食らいつくだけでした。本拠地のお立ち台から見るこの景色は一生忘れません！」',
    ]);
  } else if (bestBatter.hr >= 1 && bestBatter.rbi >= 4) {
    quote = pickVariant(`${key}:slam`, [
      '「チャンスで回してくれた前の打者に感謝です！芯で捉えた瞬間、手応えは完璧でした！」',
      '「狙い球をしっかり絞ってフルスイングできました。大量打点で投手を楽にできて最高です！」',
      '「歓声がすごくてベースを回りながら鳥肌が立ちました！チームの勢いをさらに加速させたいです！」',
    ]);
  } else if (bestBatter.hr >= 2) {
    quote = pickVariant(`${key}:multihr`, [
      '「1本目で気持ちが楽になって、2本目も自分のスイングができました。手応えは完璧です！」',
      '「甘い球を一発で仕留められました。チームの勝利につながるホームランが一番うれしいですね！」',
      '「しっかりボールを長く見られています。今日は出来すぎなくらいですが、明日も打ちます！」',
      '「風も味方してくれましたが、下半身でしっかり粘って振り抜けたのが2本のアーチにつながりました！」',
    ]);
  } else if (player?.foreignProfile) {
    quote = pickVariant(`${key}:foreignBat`, [
      '「コンバンハ！日本のピッチャーは手強いけど、コンパクトなスイングを心がけたのが最高の結果になったよ！」',
      '「ファンの応援歌が大好きで、打席でいつもパワーをもらっている。明日もホームランを届けたいね！」',
      '「チームが勝つためのバッティングができてハッピーだよ！ミナサン、オウエンアリガトウ！」',
    ]);
  } else if (temp === 'bigStage') {
    quote = pickVariant(`${key}:big`, [
      '「チャンスで回ってこいとベンチから祈っていました！期待に応えられて最高に気持ちいいです！」',
      '「熱い声援が力になりました！この勢いのまま明日も打ちまくって連勝を伸ばします！」',
      '「ここぞの場面で打ってこそプロだと思っています！もっともっとスタジアムを沸かせますよ！」',
      '「スタンドのタオルが揺れるのを見てアドレナリンが全開になりました！最高の一打です！」',
    ]);
  } else if ((player?.age ?? 26) <= 22) {
    quote = pickVariant(`${key}:youngBat`, [
      '「一軍のスピードに必死で食らいついています。結果が出てホッとしましたし、明日も全力で走ります！」',
      '「コーチと毎日取り組んできたティー打撃の成果が出ました！もっとスタメンで使ってもらえるよう頑張ります！」',
      '「先輩たちの背中を見て思い切り振ることだけ考えました。お立ち台はすごく緊張しますね！」',
    ]);
  } else if ((player?.age ?? 26) >= 33) {
    quote = pickVariant(`${key}:vet`, [
      '「若い選手たちが頑張っているので、ベテランとしても意地を見せたかった。良いところで一本出てホッとしています。」',
      '「1球に対する準備だけは怠らずにやってきました。チームの勝利に少しでも力になれたなら何よりです。」',
      '「配球を読んで狙い球を絞れていたのが大きかったですね。まだまだ若いもんには負けませんよ！」',
      '「苦しい時間帯に流れを変えるのが年長者の役目。いい仕事ができて美味しいお酒が飲めそうです。」',
    ]);
  } else {
    quote = pickVariant(`${key}:steady`, [
      '「前の打者がつないでくれたチャンスだったので、コンパクトに弾き返すことだけを考えました。」',
      '「投手陣が粘り強く投げていたので、何とか援護したかったです。良い結果になって良かったです。」',
      '「追い込まれてからも粘って自分のポイントで捉えられました。明日も1打席ずつ集中していきます。」',
      '「センター返しを意識したのが良いコースに抜けてくれました。全員でもぎ取った1勝です！」',
      '「初球から積極的に振っていこうと決めていました。チームの勝利に貢献できて素直に嬉しいです。」',
    ]);
  }

  return {
    heroId: bestBatter.playerId,
    heroName: bestBatter.name,
    teamKey: winnerKey,
    roleBadge:
      walkoffEvt?.playerId === bestBatter.playerId ? 'サヨナラ殊勲・お立ち台' : '殊勲打・お立ち台',
    statSummary,
    quote,
  };
}

export interface ManagerPostGameQuotes {
  winnerTeamKey: TeamKey;
  winnerQuote: string;
  loserTeamKey: TeamKey;
  loserQuote: string;
}

/** #9: Winning & Losing Manager post-game press comments. */
export function buildManagerPostGameQuotes(box: GameBoxScore): ManagerPostGameQuotes | null {
  if (box.tie) {
    const key = `mgr:tie:${box.gameId}`;
    const homeRelief = box.pitcherLines.filter(
      (line) => line.teamKey === box.homeKey && line.role === 'relief',
    );
    const reliefHeld = homeRelief.length > 0 && homeRelief.every((line) => line.r === 0);
    const awayCameBack = computeMaxDeficitOvercome(box, 'away') >= 1;
    return {
      winnerTeamKey: box.homeKey,
      winnerQuote: pickVariant(
        `${key}:h`,
        applicable([
          '「勝ち切りたかったが、投手陣がよく踏ん張って負けなかったことをプラスに捉えたい。」',
          '「あと一本が出なかったのは課題だが、全員が最後まで集中力を切らさず戦ってくれた。」',
          [
            '「総力戦になったが、ブルペン陣が無失点でつないでくれたのは大きい。明日に生きる引き分けだ。」',
            reliefHeld,
          ],
          '「本拠地のファンに白星を届けたかったけどね。ただ負けない野球ができているのは収穫だよ。」',
        ]),
      ),
      loserTeamKey: box.awayKey,
      loserQuote: pickVariant(
        `${key}:a`,
        applicable([
          '「敵地で粘り強く戦えた。リリーフ陣の疲労ケアをしっかりして明日に備える。」',
          '「チャンスは作れている。切り替えて次のカード頭を取りにいくよ。」',
          [
            '「お互い決定打を欠いたが、守備のミスが出なかった点は評価できる。しっかり休んでまた明日だ。」',
            box.awayErrors === 0,
          ],
          [
            '「苦しい展開からよく追いついてドローに持ち込んだ。選手の執念を感じたゲームだったね。」',
            awayCameBack,
          ],
        ]),
      ),
    };
  }

  const homeWon = box.homeScore > box.awayScore;
  const winnerKey = homeWon ? box.homeKey : box.awayKey;
  const loserKey = homeWon ? box.awayKey : box.homeKey;
  const margin = Math.abs(box.homeScore - box.awayScore);
  const maxDeficit = computeMaxDeficitOvercome(box, homeWon ? 'home' : 'away');
  const key = `mgr:${box.gameId}`;
  // 8c: a quote that states a fact (先制点を与えた, 先発がゲームを作った, 継投) is said only
  // when the box score holds it.
  const facts = buildGameFacts(box);
  const relay = facts.winnerPitchers >= 2;
  const starterHeld = facts.winnerStarterQuality;
  const loserConceded = facts.winnerScoredFirst;
  const winnerEarly = facts.winnerRuns.early > 0;

  const winnerQuote = box.walkoff
    ? pickVariant(
        `${key}:w:wo`,
        applicable([
          '「ベンチもスタンドも全員でつかみ取った勝利。最後まで諦めない姿勢が最高の結果を生んでくれた。」',
          [
            '「中継ぎがゼロでつないでくれたからこそのサヨナラ劇。選手たちの執念を褒めてやりたい。」',
            relay,
          ],
          '「こういう勝ち方はチームに大きな勢いをもたらす。本拠地の声援が最後のひと押しになったね。」',
          '「決めた打者も見事だが、その前で四球や進塁打でつないだ脇役たちの仕事ぶりを称えたい。」',
        ]),
      )
    : box.shutoutTeam === winnerKey
      ? pickVariant(
          `${key}:w:so`,
          applicable([
            '「バッテリーの配球が完璧だったし、バックもノーミスで盛り立てた。理想的な完封ゲームだよ。」',
            '「ゼロに抑えれば負けることはない。投手陣が本当に頼もしい働きを見せてくれたね。」',
            [
              '「先頭打者をしっかり切ってリズムを作れたのが勝因。投手コーチの継投プランもズバリ当たった。」',
              relay,
            ],
            [
              '「先頭打者をしっかり切ってリズムを作れたのが勝因。最後まで1人で投げ切ってくれた。」',
              !relay,
            ],
          ]),
        )
      : maxDeficit >= 3
        ? pickVariant(
            `${key}:w:cb`,
            applicable([
              [
                '「序盤のビハインドでもベンチの声は全く死んでいなかった。全員でひっくり返した価値ある1勝だ。」',
                (facts.maxDeficitInning ?? 99) <= 3,
              ],
              [
                '「2番手以降の中継ぎが流れを止めてくれたのが逆転につながった。チームの底力を感じるよ。」',
                relay,
              ],
              '「1点ずつ返していけば必ずチャンスが来ると信じていた。打線の集中力に脱帽だね。」',
            ]),
          )
        : margin === 1
          ? pickVariant(
              `${key}:w:1r`,
              applicable([
                '「こういう1点差のゲームをものにできるのが本物の強さ。バッテリーと守備陣が本当によく耐えた。」',
                [
                  '「痺れる展開だったが、継投に出た投手が1人ずつ自分の役割を完璧に果たしてくれたね。」',
                  relay,
                ],
                '「胃の痛くなる終盤だったけれど、守り勝てたことが自信になる。大きな1勝だよ。」',
                '「進塁打と犠飛、そういう細かい野球の精度が最後の1点差に出たと思う。」',
              ]),
            )
          : margin >= 6
            ? pickVariant(
                `${key}:w:big`,
                applicable([
                  [
                    '「打線が序盤からつながり、先発ものびのびと投げてくれた。投打に言うことなしのゲームだ。」',
                    winnerEarly && starterHeld,
                  ],
                  '「若い選手から中軸までよく振れている。ただ大勝の翌日こそ気を引き締めて臨みたい。」',
                  '「大量得点で勝ちパターンの投手を休ませられたのも大きい。良い形で次の試合に入れるよ。」',
                  '「狙い球の絞り方がベンチ全体で共有できていたね。見事な集中打だった。」',
                ]),
              )
            : pickVariant(
                `${key}:w:std`,
                applicable([
                  [
                    '「先発がしっかりゲームを作り、取るべきところで点が取れた。全員野球でつかんだ良い勝ち方だ。」',
                    starterHeld,
                  ],
                  '「苦しい時間帯もあったが、守備からリズムを作れたのが大きかった。この流れを続けたいね。」',
                  [
                    '「中押し、ダメ押しと理想的な加点ができた。投打の歯車がうまく噛み合っているよ。」',
                    facts.winnerRuns.middle > 0 && facts.winnerRuns.late > 0,
                  ],
                  '「1人ひとりが自分の役割を理解してプレーしてくれている。安定した戦いができたね。」',
                ]),
              );

  const loserQuote = box.walkoff
    ? pickVariant(
        `${key}:l:wo`,
        applicable([
          '「最後の1球の怖さを思い知らされた。投げた投手を責めるつもりはない、明日は全員で取り返す。」',
          [
            '「追いつかれる前に突き放すもう1点が欲しかった。悔しい敗戦だが前を向くしかないよ。」',
            facts.loserLed,
          ],
          '「敵地の雰囲気に呑まれてしまったかな。この悔しさを明日のゲームにぶつけてもらいたい。」',
        ]),
      )
    : box.shutoutTeam === winnerKey
      ? pickVariant(`${key}:l:so`, [
          '「相手投手のボールが今日は素晴らしかった。ただ同じ相手に二度やられるわけにはいかないよ。」',
          '「淡白な打席が少し目立ったね。追い込まれてからの粘りともう一工夫が必要だ。」',
          '「ゼロに抑えられては勝機はない。打順の組み替えも含めて明日に向けて頭を整理する。」',
        ])
      : margin === 1
        ? pickVariant(`${key}:l:1r`, [
            '「紙一重の勝負だった。あと一本の場面で打ち切れなかったのは私の采配の責任。明日やり返す。」',
            '「投手陣はよく粘っただけに援護してやりたかった。下を向いている暇はないよ。」',
            '「1球の失投、1つの走塁ミスがそのまま勝敗に直結した。高い授業料と思って次に生かす。」',
            '「最後まで相手を追い詰めた姿勢は悪くない。あと一歩の壁をどうやって破るかだね。」',
          ])
        : margin >= 6
          ? pickVariant(
              `${key}:l:big`,
              applicable([
                [
                  '「序盤の失点でリズムを崩してしまった。ファンの皆さんに申し訳ない、明日は気持ちを入れ替えて戦う。」',
                  winnerEarly,
                ],
                '「今日は完敗。こういう試合をいつまでも引きずらないことが長いペナントでは大事になる。」',
                [
                  '「四球から崩れてビッグイニングを作られたのがすべて。バッテリーにはもう一度原点に返ってほしい。」',
                  facts.biggestInning >= 4,
                ],
                '「大敗も1敗は1敗。しっかり反省するところは反省して、明日はすっきり切り替えて臨むよ。」',
              ]),
            )
          : pickVariant(
              `${key}:l:std`,
              applicable([
                '「勝負どころでの1球、1打の差が出た。課題ははっきりしているし、切り替えて次戦に臨む。」',
                '「相手投手の攻略に手間取ったね。打線の状態自体は悪くないので明日は頭から仕掛けていく。」',
                [
                  '「先制点を簡単に与えてしまったのが響いた。立ち上がりの入り方をもう一度確認したい。」',
                  loserConceded && winnerEarly,
                ],
                [
                  '「先制はできたが、そこから突き放せなかった。追加点の取り方が課題だね。」',
                  !loserConceded,
                ],
                '「チャンスであと一本が出なかった。流れを呼び込む守備と走塁から立て直していくよ。」',
              ]),
            );

  return {
    winnerTeamKey: winnerKey,
    winnerQuote,
    loserTeamKey: loserKey,
    loserQuote,
  };
}

export interface EditorialColumn {
  id: string;
  tag: string;
  title: string;
  paragraphs: string[];
}

/** #26: Preseason / Opening Media 12-Club Standings Forecast & Key Man column. */
export function buildPreseasonMediaForecast(teams: Teams, year: number): EditorialColumn {
  const rankLeague = (leagueKeys: readonly TeamKey[]) =>
    [...leagueKeys]
      .map((tk) => {
        const club = teams[tk];
        const topPit = [...club.pitchers]
          .map((p) => displayOVR(p))
          .sort((a, b) => b - a)
          .slice(0, 6);
        const topBat = [...club.fielders]
          .map((f) => displayOVR(f, f.pos))
          .sort((a, b) => b - a)
          .slice(0, 8);
        const avgPit = topPit.reduce((s, v) => s + v, 0) / Math.max(1, topPit.length);
        const avgBat = topBat.reduce((s, v) => s + v, 0) / Math.max(1, topBat.length);
        const keyMan = [...club.pitchers, ...club.fielders].sort(
          (a, b) =>
            displayOVR(b, b.isP ? undefined : b.pos) - displayOVR(a, a.isP ? undefined : a.pos),
        )[0];
        return { tk, score: avgPit * 0.48 + avgBat * 0.52, avgPit, avgBat, keyMan };
      })
      .sort((a, b) => b.score - a.score);

  const centralOrder = rankLeague(CENTRAL);
  const pacificOrder = rankLeague(PACIFIC);

  const describeLeague = (
    label: string,
    ordered: ReturnType<typeof rankLeague>,
    seedTag: string,
  ): string => {
    const fav = ordered[0]!;
    const rival = ordered[1]!;
    const darkHorse = ordered[2]!;
    const favName = TINFO[fav.tk].n;
    const rivalName = TINFO[rival.tk].press;
    const darkName = TINFO[darkHorse.tk].press;
    const favKeyMan = fav.keyMan ? `大黒柱・${fav.keyMan.name}` : '主力陣';
    const orderStr = ordered.map((x, idx) => `${idx + 1}位${TINFO[x.tk].press}`).join('・');
    return pickTemplate(
      `preseason:${year}:${seedTag}`,
      [
        `【{label}予想：{orderStr}】解説陣の本命印が集まったのは{favName}。{favKeyMan}を軸に投打のバランスが抜けており、それを{rivalName}が僅差で追う展開か。ダークホースは若手の突き上げが目立つ{darkName}だ。`,
        `【{label}展望：{orderStr}】総合力で頭一つ抜ける{favName}（注目：{favKeyMan}）が優勝候補筆頭。対抗一番手の{rivalName}、一発の爆発力を秘める{darkName}までを含めた三つ巴のV争いが予想される。`,
        `【{label}戦力診断：{orderStr}】評論家アンケートの1位指名は{favName}に集中。{favKeyMan}の稼働が鍵を握るが、投手層の厚い{rivalName}と台風の目・{darkName}にも十分な逆転Vの目がある。`,
        `【{label}大予測：{orderStr}】今季も混戦模様ながら、選手層の厚さで{favName}（軸は{favKeyMan}）が優位との見立て。直接対決に強い{rivalName}、勢いに乗ると怖い{darkName}がどこまで食い下がるか注目だ。`,
      ],
      { label, orderStr, favName, favKeyMan, rivalName, darkName },
    );
  };

  return {
    id: `preseason-forecast-${year}`,
    tag: '開幕直前メディア大予想',
    title: `${year}年ペナントレース評論家順位予想＆注目キーマン`,
    paragraphs: [
      describeLeague('セ・リーグ', centralOrder, 'central'),
      describeLeague('パ・リーグ', pacificOrder, 'pacific'),
    ],
  };
}

/** #11: Weekly Pennant Digest column ("今週のセ・パ振り返り"). */
export function buildWeeklyPennantDigest(input: {
  teams: Teams;
  standings: Record<TeamKey, StandingRecord>;
  schedule: readonly ScheduleGame[];
  stats: AccumulatedStats;
  year: number;
}): EditorialColumn | null {
  const played = input.schedule.filter((g) => g.played);
  if (played.length < 12) return null;
  const latestDate = played.at(-1)!.date;
  const recentWindow = played.slice(-36); // roughly the last 6 games per club

  const tallyRecent = (tk: TeamKey) => {
    let w = 0;
    let l = 0;
    for (const g of recentWindow) {
      if (g.homeKey !== tk && g.awayKey !== tk) continue;
      if ((g.hs ?? 0) === (g.as ?? 0)) continue;
      const won = g.homeKey === tk ? (g.hs ?? 0) > (g.as ?? 0) : (g.as ?? 0) > (g.hs ?? 0);
      if (won) w += 1;
      else l += 1;
    }
    return { w, l, diff: w - l };
  };

  const buildLeagueLine = (label: string, keys: readonly TeamKey[], lgKey: League): string => {
    const byRank = [...keys].sort(
      (a, b) => (input.standings[a]?.rank ?? 6) - (input.standings[b]?.rank ?? 6),
    );
    const leader = byRank[0]!;
    const second = byRank[1]!;
    const third = byRank[2]!;
    const gb = input.standings[second]?.gb ?? '-';
    const hot = [...keys]
      .map((tk) => ({ tk, ...tallyRecent(tk) }))
      .sort((a, b) => b.diff - a.diff || b.w - a.w)[0]!;
    const cold = [...keys]
      .map((tk) => ({ tk, ...tallyRecent(tk) }))
      .sort((a, b) => a.diff - b.diff || b.l - a.l)[0]!;

    return pickTemplate(
      `weekly:${latestDate}:${lgKey}`,
      [
        `【{label}】首位・{leaderAb}を2位・{secondAb}が{gbText}で追走。直近は{hotAb}（{hotW}勝{hotL}敗）が勢いに乗る一方、{coldAb}（{coldW}勝{coldL}敗）は踏ん張りどころを迎えている（{shortLg}集計）。`,
        `【{label}】{leaderAb}が首位を走り、{secondAb}（{gbText}）・3位{thirdAb}がAクラス圏を形成。直近6戦スパンでは{hotAb}が{hotW}勝{hotL}敗と好調、{coldAb}（{coldW}勝{coldL}敗）は立て直しが急務だ。`,
        `【{label}】トップ{leaderAb}と2位{secondAb}は{gbText}の攻防。ここへ来て{hotAb}（直近{hotW}勝{hotL}敗）が急上昇を見せており、足踏みの{coldAb}（{coldW}勝{coldL}敗）との明暗がくっきり分かれた。`,
      ],
      {
        label,
        leaderAb: TINFO[leader].press,
        secondAb: TINFO[second].press,
        thirdAb: TINFO[third].press,
        gbText: gb === '-' ? '同率' : `${gb}差`,
        hotAb: TINFO[hot.tk].press,
        hotW: hot.w,
        hotL: hot.l,
        coldAb: TINFO[cold.tk].press,
        coldW: cold.w,
        coldL: cold.l,
        shortLg: lgKey === 'central' ? 'セ' : 'パ',
      },
    );
  };

  // Standout season batter & pitcher by sabermetrics
  let bestBatter: { name: string; ab: string; hr: number; wrc: number } | null = null;
  let bestPitcher: { name: string; ab: string; w: number; fipVal: number } | null = null;

  for (const tk of [...CENTRAL, ...PACIFIC]) {
    const club = input.teams[tk];
    for (const f of club.fielders) {
      const st = input.stats[f.id];
      if (!st || st.type !== 'bat' || st.pa < 30) continue;
      const wrc = wrcPlus(st) ?? 100;
      if (!bestBatter || wrc > bestBatter.wrc) {
        bestBatter = { name: f.name, ab: TINFO[tk].press, hr: st.hr, wrc };
      }
    }
    for (const p of club.pitchers) {
      const st = input.stats[p.id];
      if (!st || st.type !== 'pit' || st.ip3 < 27) continue;
      const fv = fip(st) ?? 4.5;
      if (!bestPitcher || fv < bestPitcher.fipVal) {
        bestPitcher = { name: p.name, ab: TINFO[tk].press, w: st.w, fipVal: fv };
      }
    }
  }

  const standoutLine =
    bestBatter && bestPitcher
      ? pickTemplate(
          `weekly:standout:${latestDate}`,
          [
            `個人成績では打の{batName}（{batAb}・{hr}本塁打 / wRC+ {wrc}）、投の{pitName}（{pitAb}・{w}勝 / FIP {fip}）が高い指標を叩き出し、リーグの話題をさらっている。`,
            `セイバー指標の注目株はwRC+ {wrc}（{hr}本塁打）を記録中の{batName}（{batAb}）と、FIP {fip}（{w}勝）で安定感抜群の{pitName}（{pitAb}）。両者のハイレベルな数字が際立つ。`,
          ],
          {
            batName: bestBatter.name,
            batAb: bestBatter.ab,
            hr: bestBatter.hr,
            wrc: bestBatter.wrc,
            pitName: bestPitcher.name,
            pitAb: bestPitcher.ab,
            w: bestPitcher.w,
            fip: bestPitcher.fipVal.toFixed(2),
          },
        )
      : null;

  return {
    id: `weekly-digest-${latestDate}`,
    tag: `週間ペナント通信（${latestDate}時点）`,
    title: pickVariant(`weekly:title:${latestDate}`, [
      '今週のセ・パ戦線振り返り＆好不調チェック',
      '週刊ペナント定点観測：勢力図と注目スタッツ',
      'セ・パ順位戦線レポート＆今週の好調チーム診断',
    ]),
    paragraphs: [
      buildLeagueLine('セ・リーグ', CENTRAL, 'central'),
      buildLeagueLine('パ・リーグ', PACIFIC, 'pacific'),
      ...(standoutLine ? [standoutLine] : []),
    ],
  };
}

/** #28: Interleague opening preview & post-interleague wrap-up column. */
export function buildInterleagueColumn(input: {
  schedule: readonly ScheduleGame[];
  year: number;
}): EditorialColumn | null {
  const ilGames = input.schedule.filter((g) => g.isInterleague);
  if (!ilGames.length) return null;
  const playedIl = ilGames.filter((g) => g.played);
  const nextGame = input.schedule.find((g) => !g.played);

  // Preview right before or during early interleague
  if (playedIl.length === 0 && nextGame) {
    const firstIlDate = ilGames[0]!.date;
    if (nextGame.date < `${input.year}-05-15` || nextGame.date > firstIlDate) return null;
    return {
      id: `il-preview-${input.year}`,
      tag: 'セ・パ交流戦展望',
      title: `${input.year}年日本生命セ・パ交流戦 まもなく開幕！DH制と未知の対決がペナントを揺らす`,
      paragraphs: [
        pickVariant(`il:prev1:${input.year}`, [
          `今年もペナントレース最大の分岐点・セ・パ交流戦が幕を開ける。パ本拠地でのDH制採用、セ本拠地での投手の打席と代打策など、普段と異なる采配が勝敗を大きく左右する18連戦だ。`,
          `年に一度のリーグ対抗戦がいよいよスタート。パの強打・剛腕とセの緻密な継投・戦術が真っ向からぶつかり合う約3週間は、毎年ドラマチックな順位変動を生み出してきた。`,
        ]),
        pickVariant(`il:prev2:${input.year}`, [
          `過去にも交流戦の貯金で一気に首位へ躍り出る球団が続出している。先発ローテーションの再編とリリーフ陣の休養管理が、梅雨時のサバイバルを勝ち抜く鍵となる。`,
          `普段対戦データが少ない相手だからこそ、初球からの積極性とバッテリーの観察眼が試される。交流戦明けの後半戦を笑って迎えるのはどの球団か。`,
        ]),
      ],
    };
  }

  if (playedIl.length > 0 && playedIl.length < ilGames.length) {
    let centralW = 0;
    let pacificW = 0;
    const clubWins = new Map<TeamKey, { w: number; l: number }>();
    for (const g of playedIl) {
      const hs = g.hs ?? 0;
      const as = g.as ?? 0;
      if (hs === as) continue;
      const winner = hs > as ? g.homeKey : g.awayKey;
      const loser = hs > as ? g.awayKey : g.homeKey;
      if (TINFO[winner].lg === 'central') centralW += 1;
      else pacificW += 1;
      const wRec = clubWins.get(winner) ?? { w: 0, l: 0 };
      wRec.w += 1;
      clubWins.set(winner, wRec);
      const lRec = clubWins.get(loser) ?? { w: 0, l: 0 };
      lRec.l += 1;
      clubWins.set(loser, lRec);
    }
    const topClub = [...clubWins.entries()].sort(
      (a, b) => b[1].w - b[1].l - (a[1].w - a[1].l) || b[1].w - a[1].w,
    )[0];
    const leaderText = topClub
      ? `現在は${TINFO[topClub[0]].n}が${topClub[1].w}勝${topClub[1].l}敗で交流戦首位争いを牽引中。`
      : '';
    return {
      id: `il-live-${input.year}-${playedIl.length}`,
      tag: 'セ・パ交流戦速報',
      title: `交流戦真っ只中！通算はセ${centralW}勝・パ${pacificW}勝の鍔迫り合い`,
      paragraphs: [
        pickTemplate(
          `il:live:${input.year}:${playedIl.length}`,
          [
            `リーグの威信を懸けた交流戦はここまで{cnt}試合を消化し、セ・リーグ{cW}勝、パ・リーグ{pW}勝。{leaderText}`,
            `連日満員の盛り上がりを見せる交流戦（{cnt}試合消化時点）はセ{cW}勝対パ{pW}勝と白熱の展開。{leaderText}`,
          ],
          { cnt: playedIl.length, cW: centralW, pW: pacificW, leaderText },
        ),
      ],
    };
  }

  // Wrap-up right after interleague finishes (within ~18 league games after IL)
  const nonIlAfter = input.schedule.filter(
    (g) => g.played && !g.isInterleague && g.date > (ilGames.at(-1)?.date ?? ''),
  );
  if (playedIl.length === ilGames.length && nonIlAfter.length <= 36) {
    let centralW = 0;
    let pacificW = 0;
    const clubWins = new Map<TeamKey, { w: number; l: number }>();
    for (const g of playedIl) {
      const hs = g.hs ?? 0;
      const as = g.as ?? 0;
      if (hs === as) continue;
      const winner = hs > as ? g.homeKey : g.awayKey;
      const loser = hs > as ? g.awayKey : g.homeKey;
      if (TINFO[winner].lg === 'central') centralW += 1;
      else pacificW += 1;
      const wRec = clubWins.get(winner) ?? { w: 0, l: 0 };
      wRec.w += 1;
      clubWins.set(winner, wRec);
      const lRec = clubWins.get(loser) ?? { w: 0, l: 0 };
      lRec.l += 1;
      clubWins.set(loser, lRec);
    }
    const champ = [...clubWins.entries()].sort(
      (a, b) => b[1].w / Math.max(1, b[1].w + b[1].l) - a[1].w / Math.max(1, a[1].w + a[1].l),
    )[0];
    const champText = champ
      ? `${TINFO[champ[0]].n}（${champ[1].w}勝${champ[1].l}敗）が堂々の交流戦最高勝率に輝いた。`
      : '';
    const leagueWinner =
      centralW > pacificW
        ? `セ・リーグが${centralW}勝${pacificW}敗で勝ち越し`
        : pacificW > centralW
          ? `パ・リーグが${pacificW}勝${centralW}敗で勝ち越し`
          : `セ・パ${centralW}勝${pacificW}敗の完全五分`;
    return {
      id: `il-wrap-${input.year}`,
      tag: 'セ・パ交流戦総括',
      title: `交流戦全日程終了！${leagueWinner}、ペナントは再び同一リーグ決戦へ`,
      paragraphs: [
        `熱戦が続いた${input.year}年交流戦は${leagueWinner}で幕を閉じた。${champText}`,
        `交流戦でつくった貯金と勢いをそのまま後半戦へ持ち込むか、それとも同一リーグ再開で巻き返すか。夏場の長期ロードへ向けた第2幕が始まる。`,
      ],
    };
  }

  return null;
}

/** #31: Pennant clinch / Japan Series documentary narration (every template includes `{wins}`). */
export function buildPennantClinchDocumentary(input: {
  year: number;
  teamKey: TeamKey;
  wins: number;
  losses: number;
  draws: number;
  isHomeClinch?: boolean;
  isJapanSeries?: boolean;
}): string {
  const club = TINFO[input.teamKey].n;
  const key = `clinch:${input.year}:${input.teamKey}:${Boolean(input.isJapanSeries)}`;

  if (input.isJapanSeries) {
    return pickTemplate(
      `${key}:js`,
      [
        `最後のアウトがグラブに収まった瞬間、マウンドに歓喜の輪が幾重にも広がった。レギュラーシーズン{wins}勝の激闘と短期決戦の重圧を乗り越え、{club}がついに{year}年の頂点・日本一の座に到達。夜空に舞う監督の胴上げに、スタジアムは惜しみない拍手と歓声に包まれた。`,
        `12球団の頂点に立ったのは{club}だった。レギュラーシーズン{wins}勝の底力をポストシーズンでも遺憾なく発揮し、悲願の{year}年日本シリーズ制覇。選手たちの目には光るものがあり、球団史に新たな黄金の1ページが刻まれた。`,
        `紙吹雪が舞うグラウンドでチャンピオンフラッグが誇らしげに揺れる。シーズン{wins}勝で鍛え上げた組織力と執念を結実させ、{club}が{year}年日本一を達成！歓喜のビールかけへと向かうナインの笑顔が輝いている。`,
        `秋深まる夜のスタジアムに「日本一」の歓声が鳴り響いた。ペナント{wins}勝を積み上げた{club}が頂上決戦も制し、{year}年プロ野球界の覇者に君臨。指揮官が何度も宙を舞う感動のフィナーレとなった。`,
      ],
      { club, year: input.year, wins: input.wins },
    );
  }

  const venueTone = input.isHomeClinch
    ? '地元ファンで埋め尽くされた本拠地グラウンドで'
    : '敵地に駆けつけた熱い応援団の目の前で';

  return pickTemplate(
    `${key}:pennant`,
    [
      `春先の開幕から積み上げた白星は「{wins}」。苦しい連敗も怪我人の試練も全員野球で乗り越え、{club}が{venueTone}歓喜のリーグ優勝テープを切った（{wins}勝{losses}敗{draws}分）。宙を舞う指揮官の姿が、1年間の激闘のすべてを物語っている。`,
      `ついにマジックがゼロになった！{venueTone}決めた{year}年リーグ制覇。投打の歯車が噛み合った{club}（{wins}勝{losses}敗{draws}分）が堂々のペナント奪取を果たし、次なる舞台・クライマックスシリーズと日本一への挑戦権を手にした。`,
      `143試合のマラソンを制したのは{club}だった！{venueTone}掴み取った{wins}勝目（{wins}勝{losses}敗{draws}分）が優勝決定のウイニングボールに。ベンチから飛び出す選手たちの歓喜の輪がダイヤモンドを彩った。`,
      `開幕からの汗と涙が報われた瞬間——{club}が{venueTone}{year}年のペナントフラッグを手中に収めた（通算{wins}勝{losses}敗{draws}分）。育成と補強が見事に融合した充実のV達成だ。`,
      `重圧のかかる終盤戦を勝ち抜き、大台の{wins}勝到達とともに決めたリーグ制覇！{venueTone}何度も宙に舞う監督とコーチ陣に、スタンドから万雷の拍手が降り注いだ（{club}：{wins}勝{losses}敗{draws}分）。`,
    ],
    {
      club,
      year: input.year,
      wins: input.wins,
      losses: input.losses,
      draws: input.draws,
      venueTone,
    },
  );
}
