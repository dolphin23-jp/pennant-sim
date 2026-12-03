import { TINFO } from '../../data';
import { velocityToKmh } from '../ratings';
import type { PlayLogDecision, PlayLogPlay } from '../playLog';
import type { AtBatResult, BattedBallType, Player, TeamKey } from '../types';
import { pickTemplate, pickVariant } from './templateEngine';

export interface BallparkMeta {
  stadiumName: string;
  roof: 'dome' | 'retractable' | 'outdoor';
  styleLabel: string;
  flavors: readonly string[];
}

export const BALLPARK_FLAVOR_BY_TEAM: Record<TeamKey, BallparkMeta> = {
  giants: {
    stadiumName: '東京ドーム',
    roof: 'dome',
    styleLabel: '空調ドーム・右中間左中間が浅い空中戦仕様',
    flavors: [
      '白い膜屋根に大歓声が反響する東京ドーム。上昇気流に乗れば一振りでスタンド中段まで届く。',
      '無風のドーム空間。左中間・右中間の膨らみが浅く、長距離砲の一発が試合を動かしやすい舞台だ。',
      '伝統の本拠地に独特の緊張感が漂う。緻密な継投と一発の攻防が勝敗を分ける。',
    ],
  },
  tigers: {
    stadiumName: '阪神甲子園球場',
    roof: 'outdoor',
    styleLabel: '黒土と天然芝・浜風が吹く伝統の投手球場',
    flavors: [
      '右翼から左翼へ浜風が吹き抜ける聖地・甲子園。左打者の大飛球が押し戻され、黒土のゴロ処理が鍵を握る。',
      '広大なアルプスと深い左中間・右中間。投手力と堅守がそのまま勝敗に直結する伝統の舞台だ。',
      '夕暮れの浜風と地鳴りのような声援。1点を巡る重厚な投手戦になりやすい。',
    ],
  },
  baystars: {
    stadiumName: '横浜スタジアム',
    roof: 'outdoor',
    styleLabel: '港町の夜風・フェンスが近く打撃戦必至',
    flavors: [
      '港町の夜風が吹き込むハマスタ。両翼・中堅ともにコンパクトで、中軸の一振りが一気に試合をひっくり返す。',
      '高いフェンスを越える放物線が名物の打撃戦パーク。終盤までリードが安全圏にならない空中戦の舞台だ。',
      '潮風を感じる開放的なスタンド。ライナー性の打球がそのままスタンドインするスリリングな球場。',
    ],
  },
  dragons: {
    stadiumName: 'バンテリンドーム ナゴヤ',
    roof: 'dome',
    styleLabel: '高いフェンスと広い外野・屈指の投手天国',
    flavors: [
      '4.8メートルの高い外野フェンスがそびえる屈指の投手球場。本塁打が出にくく、二遊間と外野の守備範囲が光る。',
      '広大な外野エリアを誇るドーム球場。単打と犠打で1点を積み上げる緻密な野球が求められる。',
      '大飛球もフェンス前で失速しやすい難攻不落のマウンド。先発投手のゲームメイク力が際立つ。',
    ],
  },
  carp: {
    stadiumName: 'MAZDA Zoom-Zoom スタジアム広島',
    roof: 'outdoor',
    styleLabel: '天然芝の非対称フィールド・機動力と強肩が映える',
    flavors: [
      '鮮やかな天然芝が広がる左右非対称のボールパーク。クッションボール処理と積極的な走塁が勝敗を左右する。',
      '赤く染まるスタンドと開放感ある夜空。外野の間を抜ける二塁打・三塁打が生まれやすい舞台だ。',
      '内野の芝生が打球の勢いを吸収する本格派球場。強肩の内野手と機動力のぶつかり合いが見どころ。',
    ],
  },
  swallows: {
    stadiumName: '明治天皇記念神宮球場',
    roof: 'outdoor',
    styleLabel: '夜空にアーチが舞う都心の花火工場',
    flavors: [
      '都心の夜空へ次々とアーチが吸い込まれる神宮球場。何点差あっても油断できない乱打戦の名所だ。',
      '狭い外野と独特の風向きが重なり、打球がぐんぐん伸びるヒッターズパーク。リリーフ陣の制球力が試される。',
      '学生野球の聖地でもある伝統の杜。一発で空気が一変するスリル満点のナイター舞台。',
    ],
  },
  hawks: {
    stadiumName: 'みずほPayPayドーム福岡',
    roof: 'retractable',
    styleLabel: 'テラス席を備える巨大ドーム・投打のバランス型',
    flavors: [
      'ホームランテラスが設けられた巨大ドーム。剛腕の真っ直ぐと鋭いライナー弾が交錯する華やかな舞台だ。',
      '重厚な屋根の下に熱気が渦巻く福岡の本拠地。人工芝の速いゴロを捌く内野守備も見逃せない。',
      '適度な広さとテラス席が同居する現代的ドーム。一発の怖さと投手戦の緊張感が共存する。',
    ],
  },
  eagles: {
    stadiumName: '楽天モバイルパーク宮城',
    roof: 'outdoor',
    styleLabel: '東北の澄んだ空気と天然芝・観覧車が見守る球場',
    flavors: [
      '左翼後方の観覧車が輝く東北の天然芝ボールパーク。春先や秋口はひんやりとした空気が打球を重くする。',
      '天然芝のバウンドと風の読みが重要になる屋外球場。粘り強い先発と守備の連係が生きる舞台だ。',
      '杜の都の夜風がグラウンドを抜ける。中堅から左中間への伸びと外野陣のポジショニングが鍵を握る。',
    ],
  },
  marines: {
    stadiumName: 'ZOZOマリンスタジアム',
    roof: 'outdoor',
    styleLabel: '名物・幕張の海風！フライと変化球が舞う魔境',
    flavors: [
      '東京湾から吹き付ける名物・幕張の強風。上空で打球が押し戻され、投手の変化球が鋭く変化する独特の舞台だ。',
      '風速表示から目が離せない海辺のスタジアム。高々と上がった飛球の落下点を読む外野守備が生命線になる。',
      '潮風が唸りを上げるマリン。逆風を切り裂く低弾道ライナーと、風を味方につける配球術がぶつかる。',
    ],
  },
  lions: {
    stadiumName: 'ベルーナドーム',
    roof: 'dome',
    styleLabel: '自然の風が抜ける半屋外ドーム・長打が伸びる舞台',
    flavors: [
      '屋根とスタンドの隙間から狭山丘陵の風が吹き抜ける独特のドーム。打球が外野の頭上を越えやすく長打力が映える。',
      'すり鉢状のスタンドに打球音が響き渡る。伝統的に強打者が育つ、フルスイングの魅力が詰まった球場だ。',
      '季節の空気をそのまま感じるフィールド。後半戦は体力勝負と一発の破壊力が試される。',
    ],
  },
  buffaloes: {
    stadiumName: '京セラドーム大阪',
    roof: 'dome',
    styleLabel: '高いフェンスと広大なファウルゾーン・本格派投手陣の城',
    flavors: [
      '高い外野フェンスと独特の多層リング天井を持つ京セラドーム。角度のつきすぎた飛球よりも鋭いライナーが生きる。',
      '天候に左右されない完全屋内空間。150キロ超の本格派右腕・左腕が真っ向勝負を挑む投手有利の舞台だ。',
      '落ち着いた照明の下で球威が際立つ大阪の本拠地。1点を守り抜く継投策が輝く。',
    ],
  },
  fighters: {
    stadiumName: 'エスコンフィールドHOKKAIDO',
    roof: 'retractable',
    styleLabel: '巨大なガラス壁と天然芝・北の大地の次世代ボールパーク',
    flavors: [
      '巨大なガラスウォールから光が差し込む天然芝フィールド。右翼フェンスが近く、逆方向への一発も飛び出しやすい。',
      '360度コンコースの歓声がグラウンドを包む北の新天地。アグレッシブな走塁と長打が絡み合う攻撃的パークだ。',
      '美しい天然芝と低いフェンスが好プレーと本塁打を呼ぶ。一瞬の隙がビッグイニングにつながる舞台。',
    ],
  },
};

/** #43: Deterministic ballpark & park-factor atmospheric flavor line. */
export function describeBallparkFlavor(homeKey: TeamKey, seedSuffix = ''): string {
  const meta = BALLPARK_FLAVOR_BY_TEAM[homeKey];
  const header = `【${meta.stadiumName}｜${meta.styleLabel}】`;
  const line = pickVariant(`park:${homeKey}:${seedSuffix}`, meta.flavors);
  return `${header} ${line}`;
}

/** #27: Opening Day / marquee game broadcast intro. */
export function describeOpeningDayIntro(input: {
  gameId: string;
  year: number;
  awayKey: TeamKey;
  homeKey: TeamKey;
  awayStarter?: Player | null;
  homeStarter?: Player | null;
  awayCleanup?: Player | null;
  homeCleanup?: Player | null;
  isOpeningGame?: boolean;
}): string {
  const awayClub = TINFO[input.awayKey].n;
  const homeClub = TINFO[input.homeKey].n;
  const park = BALLPARK_FLAVOR_BY_TEAM[input.homeKey].stadiumName;
  const awayAce = input.awayStarter?.name ?? '開幕投手';
  const homeAce = input.homeStarter?.name ?? '開幕投手';
  const awayFour = input.awayCleanup?.name ?? '主砲';
  const homeFour = input.homeCleanup?.name ?? '主砲';

  if (input.isOpeningGame) {
    return pickTemplate(
      `opening:${input.gameId}`,
      [
        `ついに{year}年ペナントレースが幕を開ける！舞台は満員の{park}。{homeClub}はエース・{homeAce}、迎え撃つ{awayClub}は{awayAce}に開幕マウンドを託した。4番・{homeFour}と{awayFour}のバットが火を噴くか、長い143試合の号砲が今鳴り響く！`,
        `待ちに待った球春到来！{year}年シーズンの開幕戦、{park}は異様な熱気に包まれている。{homeAce}と{awayAce}によるプライドを懸けた投げ合い、そして{homeFour}対{awayFour}の主砲対決に注目が集まる！`,
        `{year}年の頂点へ向けた第一歩。{park}で行われる{homeClub}対{awayClub}の開幕カード初戦は、{homeAce}と{awayAce}の両先発が火花を散らす真っ向勝負でプレーボール！`,
      ],
      { year: input.year, park, homeClub, awayClub, homeAce, awayAce, homeFour, awayFour },
    );
  }

  return pickTemplate(
    `matchup:${input.gameId}`,
    [
      `本日の{park}は{homeClub}対{awayClub}の一戦。先発は{homeAce}と{awayAce}。中軸に座る{homeFour}・{awayFour}の一振りが試合の主導権を握りそうだ。`,
      `{park}で迎える注目カード。マウンドには{homeAce}と{awayAce}が上がり、序盤の立ち上がりから目が離せない展開となる。`,
    ],
    { park, homeClub, awayClub, homeAce, awayAce, homeFour, awayFour },
  );
}

function hasSpecial(player: Player | null | undefined, idOrName: string): boolean {
  if (!player?.specials) return false;
  return player.specials.some((s) => s.id === idOrName || s.n.includes(idOrName));
}

/** #4 & #40: Pre-at-bat clutch / bases-loaded / former-club revenge lead-in. */
export function describeAtBatLeadIn(input: {
  gameId: string;
  inning: number;
  isBot: boolean;
  outs: number;
  bases: readonly [boolean, boolean, boolean];
  awayScore: number;
  homeScore: number;
  batter?: Player | null;
  pitcher?: Player | null;
  formerClubRevenge?: boolean;
  atBatIndex?: number;
}): string | null {
  const { gameId, inning, isBot, outs, bases, awayScore, homeScore, batter, pitcher } = input;
  const key = `leadin:${gameId}:${inning}:${isBot}:${input.atBatIndex ?? 0}:${batter?.id ?? ''}`;
  const batterName = batter?.name ?? '打者';
  const pitcherName = pitcher?.name ?? '投手';
  const isBasesLoaded = bases[0] && bases[1] && bases[2];
  const isRisP = bases[1] || bases[2];
  const battingScore = isBot ? homeScore : awayScore;
  const fieldingScore = isBot ? awayScore : homeScore;
  const diff = battingScore - fieldingScore;

  // #40: Former club matchup lore
  if (input.formerClubRevenge && (isRisP || inning >= 7)) {
    return pickTemplate(
      `${key}:revenge`,
      [
        `古巣との因縁対決！かつての仲間の前で{batterName}が打席へ。意地の一打を見せられるか。`,
        `スタンドから複雑な拍手とどよめき。古巣相手に燃える{batterName}が、勝負どころで{pitcherName}と対峙する！`,
      ],
      { batterName, pitcherName },
    );
  }

  // Walk-off opportunity in bottom 9th+
  if (isBot && inning >= 9 && diff <= 0 && diff >= -2 && (isRisP || (bases[0] && diff === 0))) {
    const sayonaraTrait = hasSpecial(batter, 'サヨナラ') ? '「サヨナラ男」の異名を持つ' : '';
    return pickTemplate(
      `${key}:walkoffChance`,
      [
        `一打サヨナラの絶好機！スタジアムのボルテージが最高潮に達する中、{trait}{batterName}が打席に入る！`,
        `{inning}回裏、決着の時か！{pitcherName}も一歩も引けない極限の場面で、打席には{trait}{batterName}！`,
      ],
      { inning, batterName, pitcherName, trait: sayonaraTrait },
    );
  }

  // Bases loaded
  if (isBasesLoaded) {
    const basesLoadedTrait = hasSpecial(batter, '満塁') ? '満塁に滅法強い' : '';
    return pickTemplate(
      `${key}:loaded`,
      [
        `塁上はすべて埋まった！{outs}死満塁の大チャンス、{trait}{batterName}の一振りにベンチの期待が集まる！`,
        `絶体絶命か大量得点か――{outs}死満塁。マウンドの{pitcherName}が深呼吸ひとつ、{trait}{batterName}との勝負に入る！`,
      ],
      { outs, batterName, pitcherName, trait: basesLoadedTrait },
    );
  }

  // Late high-leverage RISP
  if (inning >= 7 && Math.abs(diff) <= 2 && isRisP) {
    const clutchTrait =
      hasSpecial(batter, '勝負師') || hasSpecial(batter, 'チャンス')
        ? '勝負強さが光る'
        : batter?.temperament === 'bigStage'
          ? '大舞台でこそ輝く'
          : '';
    return pickTemplate(
      `${key}:lateRisp`,
      [
        `終盤{inning}回、試合の行方を左右する得点圏の攻防！{trait}{batterName}が集中力を研ぎ澄ませる。`,
        `1点が重い終盤戦、走者を背負った{pitcherName}に対し、打席には{trait}{batterName}。ここが最大の山場だ！`,
      ],
      { inning, batterName, pitcherName, trait: clutchTrait },
    );
  }

  // Regular RISP with 2 outs
  if (isRisP && outs === 2) {
    return pickTemplate(
      `${key}:risp2out`,
      [
        `2死からつないだ好機。ここで一本出るかどうかで流れが大きく変わる場面、打席は{batterName}。`,
        `あとアウト一つでチェンジか、それともタイムリーか。{pitcherName}と{batterName}の根比べだ。`,
      ],
      { batterName, pitcherName },
    );
  }

  return null;
}

/** #5: 9th-inning 2-out final-out call ("あと一人"). */
export function describeNinthInningDrama(input: {
  gameId: string;
  inning: number;
  isBot: boolean;
  outs: number;
  awayScore: number;
  homeScore: number;
  homeKey: TeamKey;
  pitcherName?: string;
}): string | null {
  const { gameId, inning, isBot, outs, awayScore, homeScore, homeKey } = input;
  if (inning < 9 || outs !== 2) return null;
  const pitcher = input.pitcherName ?? '守護神';
  // Top 9+, home team leads -> home crowd chants "あと一人！"
  if (!isBot && homeScore > awayScore && homeScore - awayScore <= 4) {
    const homeAbbr = TINFO[homeKey].ab;
    return pickTemplate(
      `ato1:home:${gameId}:${inning}`,
      [
        `本拠地スタンドから大合唱の「あと一人」コール！{homeAbbr}の勝利までアウト残り1つ、{pitcher}が渾身の投球へ！`,
        `勝利目前の{inning}回表2死！総立ちのスタンドの手拍子に背中を押され、{pitcher}が最後の打者に向かう！`,
      ],
      { homeAbbr, inning, pitcher },
    );
  }
  // Bottom 9+, away team leads -> away closer trying to slam the door
  if (isBot && awayScore > homeScore && awayScore - homeScore <= 3) {
    return pickTemplate(
      `ato1:away:${gameId}:${inning}`,
      [
        `{inning}回裏2死、ゲームセットまであとアウト1つ！粘る本拠地打線を{pitcher}が振り切れるか！`,
        `あと一人！ビジター応援席から熱い声援が飛ぶ中、{pitcher}が最後のアウトを取りにいく！`,
      ],
      { inning, pitcher },
    );
  }
  return null;
}

export interface LivePlayContext {
  gameId: string;
  inning: number;
  isBot: boolean;
  playIndex: number;
  homeKey?: TeamKey;
  batter?: Player | null;
  pitcher?: Player | null;
  fielder?: Player | null;
  isWalkoff?: boolean;
  isGoAheadOrTie?: boolean;
  formerClubRevenge?: boolean;
}

function directionPhrase(spray?: 'pull' | 'center' | 'oppo', dir?: string | null): string {
  if (dir) return `${dir}方向`;
  if (spray === 'pull') return '引っ張った打球はレフト・ライト線際';
  if (spray === 'center') return 'バックスクリーン方向';
  if (spray === 'oppo') return '逆方向へ伸びた打球';
  return '外野スタンド方向';
}

function signatureBreakingPitch(pitcher?: Player | null, seedKey = ''): string | null {
  const pitches = (pitcher?.p.pitches ?? []).filter((p) => p.type !== '直球');
  if (!pitches.length) return null;
  const sorted = [...pitches].sort((a, b) => b.shr + b.brk - (a.shr + a.brk));
  const best = sorted[0]!;
  if (best.shr >= 64 || best.brk >= 64) {
    return best.type;
  }
  return pickVariant(`${seedKey}:pitch`, sorted.slice(0, 2)).type;
}

/**
 * #1, #2, #3, #5, #40: Rich deterministic broadcast call for a resolved play.
 * Never alters `play.desc` (which stays compact for scorebooks and tests).
 */
export function describeLivePlay(
  play: Pick<
    PlayLogPlay,
    | 'batter'
    | 'pitcher'
    | 'result'
    | 'rbi'
    | 'battedBall'
    | 'spray'
    | 'fieldingSlot'
    | 'outsBefore'
    | 'basesBefore'
    | 'away'
    | 'home'
  > & { dir?: string | null },
  ctx: LivePlayContext,
): string {
  const key = `play:${ctx.gameId}:${ctx.inning}:${ctx.isBot}:${ctx.playIndex}:${play.result}`;
  const batterName = play.batter;
  const pitcherName = play.pitcher;
  const rbi = play.rbi;
  const res: AtBatResult = play.result;

  // #5: Walk-off celebration calls (10+ templates across walk-off HR & walk-off hit/walk)
  if (ctx.isWalkoff) {
    if (res === 'HR') {
      return pickTemplate(
        `${key}:walkoffHr`,
        [
          `入ったぁーっ！劇的サヨナラホームラン！{batterName}の一振りで勝負あり、ダイヤモンドを歓喜の輪が待ち受ける！`,
          `打った瞬間それと分かるサヨナラ弾！{batterName}が右拳を高々と突き上げ、本拠地は総立ちの熱狂に包まれた！`,
          `夜空を切り裂くサヨナラアーチ！劇的な幕切れにベンチ全員がホームベースへ飛び出した！主役は{batterName}だ！`,
          `これぞ千両役者！{batterName}が土壇場で完璧に捉えた打球はスタンド中段へ、歓喜のウォーターシャワーが舞う！`,
          `球場全体が揺れている！{batterName}の劇的サヨナラ本塁打で死闘に終止符！語り継がれる一撃が生まれた！`,
        ],
        { batterName },
      );
    }
    return pickTemplate(
      `${key}:walkoffHit`,
      [
        `抜けたーっ！サヨナラタイムリー！三塁走者が生還し、ヒーロー・{batterName}のもとにナインが一斉に駆け寄る！`,
        `決着の一打は{batterName}のバットから！歓喜のホームインで激闘にピリオド、本拠地が揺れるような大歓声！`,
        `執念で運んだサヨナラ打！{batterName}がガッツポーズを繰り出し、グラウンドは歓喜の渦に飲み込まれた！`,
        `勝負を決めたのは{batterName}！泥臭く食らいついて劇的なサヨナラ勝ちをもぎ取った！`,
        `最後まで諦めなかった！{batterName}の殊勲の一打で本拠地ファン総立ち、最高のフィナーレを迎えた！`,
      ],
      { batterName },
    );
  }

  // #1 & #40: Home Run matrix (battedBall × spray × slugger × grand slam × revenge × park)
  if (res === 'HR') {
    const dirText = directionPhrase(play.spray, play.dir);
    const isGrandSlam = rbi >= 4;
    const isSlugger = (ctx.batter?.p.pw ?? 0) >= 78 || hasSpecial(ctx.batter, 'アーチスト');
    const ballType: BattedBallType = play.battedBall ?? 'fly';
    const revengePrefix = ctx.formerClubRevenge ? '古巣への強烈な恩返し弾！' : '';

    if (isGrandSlam) {
      return (
        revengePrefix +
        pickTemplate(
          `${key}:grandslam`,
          [
            `満塁の走者を一掃するグランドスラム！{batterName}の完璧な一撃が{dirText}へ突き刺さり、一気に4点が刻まれる！`,
            `豪快すぎる満塁ホームラン！{batterName}がフルスイングで捉えた打球は{dirText}のスタンド深くへ消えた！`,
            `試合を決定づける満塁弾！打った{batterName}も確信歩き、球場全体がどよめきに包まれている！`,
          ],
          { batterName, dirText },
        )
      );
    }

    if (ballType === 'line') {
      return (
        revengePrefix +
        pickTemplate(
          `${key}:lineHr`,
          [
            `鋭い弾丸ライナーがそのまま伸びてスタンドイン！{batterName}の驚異的な打球速度、あっという間にフェンスを越えた！`,
            `低い弾道から失速しないレーザーアーチ！{batterName}が{dirText}へ突き刺す{rbi}点本塁打！`,
            `外野手が一步も動けない高速ライナー弾！{batterName}の強烈なスイングが{pitcherName}の勝負球を粉砕した！`,
          ],
          { batterName, pitcherName, dirText, rbi: Math.max(1, rbi) },
        )
      );
    }

    if (play.spray === 'oppo') {
      return (
        revengePrefix +
        pickTemplate(
          `${key}:oppoHr`,
          [
            `逆方向へグングン伸びる！{batterName}の技術とパワーが詰まった打球はフェンス際を越えてスタンドへ！`,
            `流し打ってスタンドまで運んだ！{batterName}が見事な逆方向アーチ、これには{pitcherName}も呆然！`,
          ],
          { batterName, pitcherName },
        )
      );
    }

    if (isSlugger) {
      return (
        revengePrefix +
        pickTemplate(
          `${key}:sluggerHr`,
          [
            `完璧に捉えた特大の放物線！主砲・{batterName}の打球は高々と舞い上がり、{dirText}の上段席へ吸い込まれた！`,
            `打った瞬間に確信！{batterName}の豪快なアーチが夜空を彩り、ゆっくりとダイヤモンドを一周する！`,
            `滞空時間の長い美しいアーチ！スラッガー・{batterName}の真骨頂、{pitcherName}の失投を逃さなかった！`,
          ],
          { batterName, pitcherName, dirText },
        )
      );
    }

    return (
      revengePrefix +
      pickTemplate(
        `${key}:stdHr`,
        [
          `伸びる、伸びる、入った！{batterName}の会心の一打が{dirText}のフェンスを越える{rbi}点本塁打！`,
          `快音を残した打球がスタンドへ飛び込んだ！{batterName}の値千金の一発でベンチのムードが一気に跳ね上がる！`,
          `切れずにフェアゾーンのスタンドへ！{batterName}が思い切り振り抜き、鮮やかなアーチを描いた！`,
        ],
        { batterName, dirText, rbi: Math.max(1, rbi) },
      )
    );
  }

  // #2: Pitcher velocity (km/h) & signature breaking-ball strikeout calls
  if (res === 'K') {
    const kmh = ctx.pitcher ? velocityToKmh(ctx.pitcher.p.vel) : null;
    const bestPitch = signatureBreakingPitch(ctx.pitcher, key);
    const highK = hasSpecial(ctx.pitcher, '奪三振') || hasSpecial(ctx.pitcher, 'ドクターK');

    if (kmh !== null && kmh >= 153 && (proseHashMod(key, 2) === 0 || !bestPitch)) {
      return pickTemplate(
        `${key}:powerK`,
        [
          `唸る{kmh}キロの剛速球！{batterName}のバットが空を切り、{pitcherName}が力でねじ伏せた！`,
          `外角いっぱいへ{kmh}キロのストレートがズバリ！{batterName}手が出ず見逃し三振！`,
          `高めの釣り球、計測{kmh}キロ！ノビのある直球で{pitcherName}が圧巻の奪三振ショー！`,
        ],
        { kmh, batterName, pitcherName },
      );
    }

    if (bestPitch) {
      return pickTemplate(
        `${key}:brkK`,
        [
          `勝負球は伝家の宝刀・{bestPitch}！鋭く落ちて{batterName}のバットが宙を舞う空振り三振！`,
          `見事なコンビネーション！最後は切れ味抜群の{bestPitch}でタイミングを外し、{pitcherName}が三振に仕留めた！`,
          `低めギリギリへ制球された{bestPitch}！{pitcherName}{flair}の配球に{batterName}は反応できない！`,
        ],
        {
          bestPitch,
          batterName,
          pitcherName,
          flair: highK ? '、まさにドクターKぶり' : 'の緩急自在',
        },
      );
    }

    return pickTemplate(
      `${key}:stdK`,
      [
        `追い込んでから厳しいコースを突いた！{pitcherName}が{batterName}を三振に切って取る！`,
        `フルカウントからの根比べは{pitcherName}に軍配！気迫の投球で三振を奪った！`,
      ],
      { batterName, pitcherName },
    );
  }

  // #3: High-defense fine-play & double-play commentary
  if (res === 'DP') {
    const slot = play.fieldingSlot ?? '内野';
    return pickTemplate(
      `${key}:dp`,
      [
        `鮮やかな6-4-3のダブルプレー！{slot}からの素早い転送でピンチの芽を一瞬で摘み取った！`,
        `注文通りの併殺打！流れるような二遊間の連係プレーに、マウンドの{pitcherName}もグラブを叩いて感謝！`,
        `鋭いゴロを{slot}が落ち着いて捌き二塁・一塁と転送完了！見事なゲッツーで流れを渡さない！`,
      ],
      { slot, pitcherName },
    );
  }

  if (res === 'GO' || res === 'FO') {
    const df = ctx.fielder?.p.df ?? 55;
    const arm = ctx.fielder?.p.arm ?? 55;
    const slot = play.fieldingSlot ?? (res === 'GO' ? '内野手' : '外野手');
    const fielderLabel = ctx.fielder ? `${slot}・${ctx.fielder.name}` : slot;
    const isWebGem =
      df >= 76 ||
      hasSpecial(ctx.fielder, '守備職人') ||
      (res === 'FO' && arm >= 80 && hasSpecial(ctx.fielder, 'レーザー'));

    if (isWebGem) {
      if (res === 'GO') {
        return pickTemplate(
          `${key}:webgemGo`,
          [
            `抜ければヒットという痛烈な打球を{fielderLabel}が横っ飛びキャッチ！素早い送球で一塁アウト、値千金のファインプレー！`,
            `深い位置からの強肩スロー！名手・{fielderLabel}の華麗なグラブ捌きが{pitcherName}を大きく救った！`,
          ],
          { fielderLabel, pitcherName },
        );
      }
      return pickTemplate(
        `${key}:webgemFo`,
        [
          `左中間・右中間を破ろうかという大飛球に{fielderLabel}が背走ダイビングキャッチ！スタンドから大きな拍手が降り注ぐ！`,
          `フェンス際ジャンピングキャッチ！{fielderLabel}の超美技が長打を阻止し、{pitcherName}が帽子を取って応える！`,
        ],
        { fielderLabel, pitcherName },
      );
    }

    if (res === 'GO') {
      return pickTemplate(
        `${key}:stdGo`,
        [
          `打球は{fielderLabel}の正面へ。軽快なステップで一塁へ送りアウトを積み重ねる。`,
          `バットの先で捉えたゴロは{fielderLabel}が堅実に処理。{pitcherName}が打たせて取った。`,
        ],
        { fielderLabel, pitcherName },
      );
    }
    return pickTemplate(
      `${key}:stdFo`,
      [
        `高く上がった飛球は{fielderLabel}が落下点に入って危なげなく捕球。`,
        `いい角度で上がったが、ひと伸び欠いて{fielderLabel}のグラブに収まった。`,
      ],
      { fielderLabel },
    );
  }

  // Extra-base hits & clutch singles
  if (res === '3B') {
    return pickTemplate(
      `${key}:3b`,
      [
        `外野の深いところを真っ二つ！俊足を飛ばす{batterName}が二塁を蹴って一気に三塁へ滑り込むスリーベース！`,
        `フェンス際まで転がる打球！{batterName}が迷わず三塁を陥れる激走でスタジアムを沸かせた！`,
      ],
      { batterName },
    );
  }

  if (res === '2B') {
    const rbiText =
      rbi > 0 ? `走者が還り${rbi}点タイムリーツーベース！` : 'チャンスを広げる二塁打！';
    return pickTemplate(
      `${key}:2b`,
      [
        `鋭い打球が外野の間を破った！{batterName}が悠々二塁へ到達、{rbiText}`,
        `ライン際へ鮮やかに弾き返す！{batterName}の快心の当たりは{rbiText}`,
      ],
      { batterName, rbiText },
    );
  }

  if (res === '1B') {
    if (rbi > 0) {
      const revengeNote = ctx.formerClubRevenge ? '古巣から放つ意地の' : '勝負強い';
      return pickTemplate(
        `${key}:rbi1b`,
        [
          `しぶとく一二塁間・三遊間を抜いた！{batterName}の{revengeNote}{rbi}点タイムリーヒット！`,
          `外野の前に落ちる値千金の適時打！{batterName}が一塁ベース上で力強く手を叩いた！`,
        ],
        { batterName, rbi, revengeNote },
      );
    }
    return pickTemplate(
      `${key}:1b`,
      [
        `コンパクトに弾き返してクリーンヒット！{batterName}が出塁して攻撃の糸口を作る。`,
        `技ありのバットコントロール！{batterName}が野手の間を抜く安打で一塁へ。`,
      ],
      { batterName },
    );
  }

  if (res === 'BB' || res === 'HBP') {
    if (rbi > 0) {
      return `押し出しの${res === 'BB' ? '四球' : '死球'}！${batterName}が冷静に見極め、貴重な1点が転がり込んだ。`;
    }
    return res === 'BB'
      ? `際どいボールを見極めた${batterName}。選球眼が光る四球で一塁へ歩く。`
      : `内角を攻めた球が抜けて死球。${batterName}が一塁へ向かう。`;
  }

  if (res === 'SB') {
    return pickTemplate(
      `${key}:sb`,
      [
        `完璧なスタートを切った！{batterName}が捕手の送球より早く二塁ベースへ滑り込み盗塁成功！`,
        `自慢の快足で次の塁を奪った！バッテリーの警戒網を破る鮮やかなスチール！`,
      ],
      { batterName },
    );
  }

  if (res === 'CS') {
    return pickTemplate(
      `${key}:cs`,
      [
        `スタートを切ったが捕手が矢のような二塁送球！タッチアウトで盗塁阻止、強肩が光った！`,
        `バッテリーが完全に読んでいた！素早いクイックとドンピシャの送球で走者を刺す！`,
      ],
      {},
    );
  }

  if (res === 'SH') {
    return `${batterName}がきっちりと転がして犠打成功！手堅く走者を次の塁へ進めた。`;
  }

  if (res === 'SF') {
    return `外野へ十分な飛距離の犠牲フライ！三塁走者がタッチアップからホームを陥れ、手堅く1点を追加！`;
  }

  if (res === 'E') {
    return `痛恨のミスが出た！守備の乱れの間に${batterName}が一塁を駆け抜け、思わぬ形で出塁を許す。`;
  }

  return `${batterName}と${pitcherName}の真っ向勝負。`;
}

function proseHashMod(key: string, mod: number): number {
  return pickVariant(
    key,
    Array.from({ length: mod }, (_, i) => i),
  );
}

/** #6: Enriched bench-work commentary for pitching changes, steals, and bunts. */
export function describeBenchDecision(
  decision: PlayLogDecision,
  gameId: string,
  inning: number,
  idx: number,
): string {
  const club = TINFO[decision.teamKey].ab;
  const key = `bench:${gameId}:${inning}:${idx}:${decision.type}:${decision.playerName}`;

  if (decision.type === 'pitchingChange') {
    if (inning >= 9) {
      return pickTemplate(
        `${key}:closer`,
        [
          `【{club}ベンチ動く】最終回のマウンドに{player}を投入！勝利の方程式のアンカーにすべてを託す。`,
          `【勝負の継投】{club}首脳陣がブルペンに電話、マウンドへ送るのは{player}（{reason}）。`,
        ],
        { club, player: decision.playerName, reason: decision.reason },
      );
    }
    return pickTemplate(
      `${key}:reliever`,
      [
        `【{club}継投策】ベンチから監督が歩み出る。流れを渡さぬため{player}へスイッチ（{reason}）。`,
        `【マシンガン継投】{club}が早めの決断！火消し役として{player}をマウンドへ送り込む（{reason}）。`,
      ],
      { club, player: decision.playerName, reason: decision.reason },
    );
  }

  if (decision.type === 'steal') {
    return pickTemplate(
      `${key}:steal`,
      [
        `【{club}ベンチのサイン】一塁コーチャーと視線を交わし、韋駄天・{player}にグリーンライト！（{reason}）`,
        `【足で揺さぶる】{club}ベンチが勝負に出た！走者・{player}がバッテリーの配球を読んでスタートを切る！`,
      ],
      { club, player: decision.playerName, reason: decision.reason },
    );
  }

  // bunt
  return pickTemplate(
    `${key}:bunt`,
    [
      `【1点を取りにいく采配】{club}ベンチは堅実な送りバントを選択。{player}がバットを短く持って構える。`,
      `【スモールベースボール】確実に得点圏へ進めるため、{club}首脳陣が{player}に犠打のサインを出した。`,
    ],
    { club, player: decision.playerName },
  );
}
