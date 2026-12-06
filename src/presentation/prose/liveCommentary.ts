import { ballparkFor, TINFO } from '../../data';
import { displayOVR, outPitchOf, velocityToKmh } from '../../engine/ratings';
import { outsLabelJa } from '../../engine/statsFormat';
import type { PlayLogDecision, PlayLogPlay } from '../../engine/playLog';
import type { AtBatResult, BattedBallType, Player, TeamKey } from '../../engine/types';
import { pickCombo2, pickTemplate, pickVariant } from './templateEngine';

export interface BallparkMeta {
  /** The club's home park, from the same table the field diagrams and schedule use. */
  stadiumName: string;
  roof: 'dome' | 'retractable' | 'outdoor';
  styleLabel: string;
  flavors: readonly string[];
}

const BALLPARK_FLAVOR: Record<TeamKey, Omit<BallparkMeta, 'stadiumName'>> = {
  giants: {
    roof: 'dome',
    styleLabel: '空調ドーム・右中間左中間が浅い空中戦仕様',
    flavors: [
      '白い膜屋根に大歓声が反響するビッグエッグ。上昇気流に乗れば一振りでスタンド中段まで届く。',
      '無風のドーム空間。左中間・右中間の膨らみが浅く、長距離砲の一発が試合を動かしやすい舞台だ。',
      '伝統の本拠地に独特の緊張感が漂う。緻密な継投と一発の攻防が勝敗を分ける。',
      'オレンジ色のタオルが揺れるスタンド。看板直撃弾も飛び出す華やかなアーチ合戦の聖地だ。',
      '人工芝のゴロは初速が速く、三遊間・一二塁間の1歩目の反応が明暗を分ける高速フィールド。',
      '満員の熱気が天井にこだまする伝統の舞台。わずかな高めの失投が命取りになる。',
      '天候無用の快適空間ながら、投手にとっては外野フェンスの圧迫感と戦うタフなマウンドだ。',
      '幾多の名勝負が刻まれてきた水道橋の夜。主砲の一振りが一気に試合の空気を塗り替える。',
    ],
  },
  tigers: {
    roof: 'outdoor',
    styleLabel: '黒土と天然芝・浜風が吹く伝統の投手球場',
    flavors: [
      '右翼から左翼へ浜風が吹き抜ける聖地・甲子園。左打者の大飛球が押し戻され、黒土のゴロ処理が鍵を握る。',
      '広大なアルプスと深い左中間・右中間。投手力と堅守がそのまま勝敗に直結する伝統の舞台だ。',
      '夕暮れの浜風と地鳴りのような声援。1点を巡る重厚な投手戦になりやすい。',
      '丁寧に整備された黒土のダイヤモンド。イレギュラーを読む内野陣の熟練度が問われる名門球場。',
      '360度を埋め尽くす圧倒的な声援が敵味方の鼓動を速める。重圧を力に変えた者が主役になる。',
      'ツタの記憶を宿す歴史の球場。深い外野の間を破るライナーと中継プレーが勝敗を左右する。',
      'ナイター照明に浮かび上がる緑の天然芝。低めに集める本格派投手が本領を発揮する舞台だ。',
      '右中間・左中間118メートルの深さが長打を阻む。送りバントや進塁打の1点が千金の重みを持つ。',
    ],
  },
  baystars: {
    roof: 'outdoor',
    styleLabel: '港町の夜風・フェンスが近く打撃戦必至',
    flavors: [
      '港町の夜風が吹き込むベイサイドスタジアム。両翼・中堅ともにコンパクトで、中軸の一振りが一気に試合をひっくり返す。',
      '高いフェンスを越える放物線が名物の打撃戦パーク。終盤までリードが安全圏にならない空中戦の舞台だ。',
      '潮風を感じる開放的なスタンド。ライナー性の打球がそのままスタンドインするスリリングな球場。',
      '青く染まるウィング席から降り注ぐ歓声。ビッグイニングがいつ生まれてもおかしくない熱狂の箱庭だ。',
      '汽笛が遠くに響く横浜の夜空へ、次々と白球が舞い上がる。リリーフ陣の度胸と制球が試される。',
      'フェンス直撃の単打・二塁打も多く、外野手のクッションボール処理ひとつで展開が一変する。',
      '3点差はセーフティリードにあらず。9回2死まで何が起きるか分からないベイサイド劇場が幕を開ける。',
      '開放感あふれる都市型ボールパーク。思い切りの良いフルスイングが最大の魅力を放つ。',
    ],
  },
  dragons: {
    roof: 'dome',
    styleLabel: '高いフェンスと広い外野・屈指の投手天国',
    flavors: [
      '4.8メートルの高い外野フェンスがそびえる屈指の投手球場。本塁打が出にくく、二遊間と外野の守備範囲が光る。',
      '広大な外野エリアを誇るドーム球場。単打と犠打で1点を積み上げる緻密な野球が求められる。',
      '大飛球もフェンス前で失速しやすい難攻不落のマウンド。先発投手のゲームメイク力が際立つ。',
      '他球場ならスタンドインの当たりがフェンス直撃に変わる巨大空間。走塁判断の鋭さが得点力を左右する。',
      '青くそびえる外野の壁が打者の前に立ちはだかる。1点を守り切る鉄壁のディフェンス野球の真骨頂だ。',
      '広大なファウルゾーンも投手陣の味方。粘る打者を邪飛で仕留めやすい設計がロースコアの好勝負を生む。',
      '外野の頭を越すには真芯のライナーが不可欠。俊足巧打の1・2番がいかに塁上を賑わすかが焦点となる。',
      '静謐な緊張感と熱い竜党の声援が交錯するナゴヤ。1球の重みが際立つ玄人好みの舞台だ。',
    ],
  },
  carp: {
    roof: 'outdoor',
    styleLabel: '天然芝の非対称フィールド・機動力と強肩が映える',
    flavors: [
      '鮮やかな天然芝が広がる左右非対称のボールパーク。クッションボール処理と積極的な走塁が勝敗を左右する。',
      '赤く染まるスタンドと開放感ある夜空。外野の間を抜ける二塁打・三塁打が生まれやすい舞台だ。',
      '内野の芝生が打球の勢いを吸収する本格派球場。強肩の内野手と機動力のぶつかり合いが見どころ。',
      '新幹線の車窓からも望める開放的なコンコース。スクワット応援の熱波がホームナインの足をさらに速める。',
      'レフト側とライト側で異なるフェンス形状が独特のドラマを生む。外野陣のポジショニングが腕の見せ所。',
      '天然芝特有の柔らかいバウンド。三遊間の深い位置から一塁を刺す強肩スローがスタジアムを沸かせる。',
      '夏の夕暮れから夜へと染まる広島の空。機動力を絡めた伝統の波状攻撃が相手バッテリーを揺さぶる。',
      '1塁から一気に本塁を陥れる積極走塁が似合うフィールド。一瞬の判断ミスが命取りになる。',
    ],
  },
  swallows: {
    roof: 'outdoor',
    styleLabel: '夜空にアーチが舞う都心の花火工場',
    flavors: [
      '都心の夜空へ次々とアーチが吸い込まれる外苑のナイターパーク。何点差あっても油断できない乱打戦の名所だ。',
      '狭い外野と独特の風向きが重なり、打球がぐんぐん伸びるヒッターズパーク。リリーフ陣の制球力が試される。',
      '学生野球の聖地でもある伝統の杜。一発で空気が一変するスリル満点のナイター舞台。',
      'ビル群の向こうへ放物線が消えていく東京の原風景。夏場は打ち上げ花火とともにアーチが乱れ飛ぶ。',
      '詰まった当たりでも外野の頭を越えていく魔性のグラウンド。低めへの徹底した集球が生命線だ。',
      '傘の花が揺れるスタンドと心地よい夜風。大量リードでも最後まで気が抜けない劇場型ボールパーク。',
      '長い球史を見つめてきたレトロな佇まい。中軸から下位打線まで一発の怖さを秘めた攻防が続く。',
      '外野フェンスまでの距離が近く、逆方向への軽打がそのままスタンドインする光景も珍しくない。',
    ],
  },
  hawks: {
    roof: 'retractable',
    styleLabel: 'テラス席を備える巨大ドーム・投打のバランス型',
    flavors: [
      'ホームランテラスが設けられた巨大ドーム。剛腕の真っ直ぐと鋭いライナー弾が交錯する華やかな舞台だ。',
      '重厚な屋根の下に熱気が渦巻く福岡の本拠地。人工芝の速いゴロを捌く内野守備も見逃せない。',
      '適度な広さとテラス席が同居する現代的ドーム。一発の怖さと投手戦の緊張感が共存する。',
      '150キロ超のパワーピッチャーとフルスイング打線が真っ向から激突する、パ・リーグ屈指の豪華ステージ。',
      '勝利の花火と光の演出が待つ玄界灘の要塞。テラス席ギリギリへ飛び込むライナー弾が試合を動かす。',
      '広いファウルゾーンと引き締まった人工芝。俊足の外野手が縦横無尽に駆け回るスピード感あふれる球場だ。',
      '満員のスタンドが一体となる終盤のプレッシャーは絶大。王者の風格が漂う大舞台で真価が問われる。',
      '投手戦にも空中戦にも転びうる絶妙なパークバランス。ベンチの継投タイミングが勝敗を分ける。',
    ],
  },
  eagles: {
    roof: 'outdoor',
    styleLabel: '東北の澄んだ空気と天然芝・観覧車が見守る球場',
    flavors: [
      '左翼後方の観覧車が輝く東北の天然芝ボールパーク。春先や秋口はひんやりとした空気が打球を重くする。',
      '天然芝のバウンドと風の読みが重要になる屋外球場。粘り強い先発と守備の連係が生きる舞台だ。',
      '杜の都の夜風がグラウンドを抜ける。中堅から左中間への伸びと外野陣のポジショニングが鍵を握る。',
      '季節によって表情を大きく変える東北の空。春と秋は投手戦、真夏は打球が伸びる打撃戦になりやすい。',
      '美しく刈り込まれた天然芝の上で、内野手のグラブ捌きと一歩目のダッシュが際立つ本格派スタジアム。',
      '観覧車のイルミネーションが彩る仙台のナイター。粘り強く繋ぐ打線が終盤にドラマを呼び込む。',
      '冷涼な夜気の中で投手の指先の感覚が冴え渡る。キレ味鋭い変化球が打者のバットを空に切らせる。',
      '地元ファンの温かい手拍子がスタジアムを包む。1点を大切に守り抜く堅実な野球が似合う場所だ。',
    ],
  },
  marines: {
    roof: 'outdoor',
    styleLabel: '名物・幕張の海風！フライと変化球が舞う魔境',
    flavors: [
      '東京湾から吹き付ける名物・幕張の強風。上空で打球が押し戻され、投手の変化球が鋭く変化する独特の舞台だ。',
      '風速表示から目が離せない海辺のスタジアム。高々と上がった飛球の落下点を読む外野守備が生命線になる。',
      '潮風が唸りを上げるマリン。逆風を切り裂く低弾道ライナーと、風を味方につける配球術がぶつかる。',
      'センターからホームへ向かう強風が吹けば、特大の大飛球すら外野手の定位置へ押し戻される魔境となる。',
      '風に乗ったスライダーやフォークが普段以上の落差を生む。マリン特有の「風を読むバッテリー」が光る。',
      'ジャンプ応援と一体感あふれる声援が海風に乗って轟く。ビジター球団にとっては屈指の難所だ。',
      'フライを上げれば風任せ、だからこそ低いライナーと足を使った揺さぶりが最大の攻略法になる。',
      '風向きひとつで投手天国にも波乱の舞台にも変わる幕張の海辺。集中力を切らさぬ守備が求められる。',
    ],
  },
  lions: {
    roof: 'dome',
    styleLabel: '自然の風が抜ける半屋外ドーム・長打が伸びる舞台',
    flavors: [
      '屋根とスタンドの隙間から狭山丘陵の風が吹き抜ける独特のドーム。打球が外野の頭上を越えやすく長打力が映える。',
      'すり鉢状のスタンドに打球音が響き渡る。伝統的に強打者が育つ、フルスイングの魅力が詰まった球場だ。',
      '季節の空気をそのまま感じるフィールド。後半戦は体力勝負と一発の破壊力が試される。',
      '緑豊かな丘陵に抱かれたボールパーク。乾いた快音とともに白球がスタンド上段へと吸い込まれていく。',
      '夏場は熱気がこもりやすく、先発投手のスタミナ配分とブルペン陣の厚みが勝敗に直結するタフな環境だ。',
      '外野の間を抜ける打球が速く、俊足ランナーが一気に一塁から長躯ホームインするダイナミックな展開が多い。',
      '歴代の名スラッガーたちが放物線を描いてきた伝統の打撃球場。思い切りの良いスイングが結果を生む。',
      'ホームベース後方から外野へ抜ける気流に乗れば、逆方向の飛球もひと伸びしてフェンスを越えていく。',
    ],
  },
  buffaloes: {
    roof: 'dome',
    styleLabel: '高いフェンスと広大なファウルゾーン・本格派投手陣の城',
    flavors: [
      '高い外野フェンスと独特の多層リング天井を持つスカイリングドーム。角度のつきすぎた飛球よりも鋭いライナーが生きる。',
      '天候に左右されない完全屋内空間。150キロ超の本格派右腕・左腕が真っ向勝負を挑む投手有利の舞台だ。',
      '落ち着いた照明の下で球威が際立つ大阪の本拠地。1点を守り抜く継投策が輝く。',
      '高いラバーフェンスに阻まれ本塁打は簡単に出ない。先発エース同士がゼロを並べる緊迫の投手戦が名物だ。',
      '硬めの人工芝でゴロの抜けが速く、二遊間の守備範囲とポジショニングの妙が存分に発揮される。',
      '天井のスカイリングを睨みながらのフライ捕球。本拠地を知り尽くした外野陣の経験値がものを言う。',
      '力勝負の真っ直ぐと鋭く落ちるフォークが映えるマウンド。奪三振ショーが堪能できる本格派の城だ。',
      'タオルダンスに彩られるスタンドの熱気。終盤の少ない好機を確実に仕留める集中力が勝敗を分ける。',
    ],
  },
  fighters: {
    roof: 'retractable',
    styleLabel: '巨大なガラス壁と天然芝・北の大地の次世代ボールパーク',
    flavors: [
      '巨大なガラスウォールから光が差し込む天然芝フィールド。右翼フェンスが近く、逆方向への一発も飛び出しやすい。',
      '360度コンコースの歓声がグラウンドを包む北の新天地。アグレッシブな走塁と長打が絡み合う攻撃的パークだ。',
      '美しい天然芝と低いフェンスが好プレーと本塁打を呼ぶ。一瞬の隙がビッグイニングにつながる舞台。',
      'ブルペンがスタンドと一体化した臨場感抜群の設計。リリーフ陣が肩を作る姿そのものがドラマになる。',
      '左右非対称のフェンスラインと低い外野壁。思い切った流し打ちがそのままブルペン席へ飛び込む。',
      '北の大地に誕生した最新鋭の天然芝スタジアム。深い芝を駆ける外野手のダイビングが絵になる舞台だ。',
      '開閉式屋根の向こうに北海道の空が広がる。若い才能が躍動し、常識にとらわれない攻撃野球が展開される。',
      'ファウルゾーンがコンパクトで客席との距離が極めて近い。打者有利のカウントから一気の猛攻が生まれやすい。',
    ],
  },
};

export const BALLPARK_FLAVOR_BY_TEAM: Record<TeamKey, BallparkMeta> = Object.fromEntries(
  (Object.keys(BALLPARK_FLAVOR) as TeamKey[]).map((teamKey) => [
    teamKey,
    { stadiumName: ballparkFor(teamKey).name, ...BALLPARK_FLAVOR[teamKey] },
  ]),
) as Record<TeamKey, BallparkMeta>;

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
        `{year}年の頂点へ向けた第一歩。{park}で行われる{homeClub}対{awayClub}の開幕カード初戦は、{homeAce}と{awayAce}の両先発、そして4番・{homeFour}と{awayFour}が火花を散らす真っ向勝負でプレーボール！`,
        `セレモニーの余韻が残る{park}で、いよいよ{year}年シーズンが開幕！{homeClub}・{homeAce}と{awayClub}・{awayAce}の開幕投手対決、さらに両軍の看板・{homeFour}と{awayFour}の一振りに大観衆の視線が注がれる！`,
        `野球のある季節が帰ってきた！{year}年ペナント開幕戦の舞台は{park}。託された{homeAce}と{awayAce}の立ち上がり、そして4番に座る{homeFour}・{awayFour}の第一打席から目が離せない！`,
        `新たな伝説がここから始まる——{year}年開幕戦・{homeClub}対{awayClub}（{park}）。エースの称号を背負う{homeAce}と{awayAce}、主砲・{homeFour}と{awayFour}が威信を懸けて激突する！`,
      ],
      { year: input.year, park, homeClub, awayClub, homeAce, awayAce, homeFour, awayFour },
    );
  }

  const homeOvr = input.homeStarter ? displayOVR(input.homeStarter) : 60;
  const awayOvr = input.awayStarter ? displayOVR(input.awayStarter) : 60;
  const isInterleague = TINFO[input.homeKey].lg !== TINFO[input.awayKey].lg;

  if (homeOvr >= 75 && awayOvr >= 75) {
    return pickTemplate(
      `matchup:aceduel:${input.gameId}`,
      [
        `本日の{park}は球界屈指のエース対決！{homeClub}・{homeAce}と{awayClub}・{awayAce}が真っ向から投げ合う痺れる一戦。{homeFour}と{awayFour}のどちらが難攻不落の壁をこじ開けるか！`,
        `1点を争う極上の投手戦必至！{park}のマウンドに立つのは看板腕・{homeAce}と{awayAce}。わずかな失投を{homeFour}・{awayFour}が仕留められるかが勝負の分水嶺となる。`,
        `両軍の柱が激突する大注目ゲーム（{park}）。{homeAce}対{awayAce}の息詰まるゼロ行進か、それとも{homeFour}・{awayFour}のバットが均衡を破るか！`,
      ],
      { park, homeClub, awayClub, homeAce, awayAce, homeFour, awayFour },
    );
  }

  if (isInterleague) {
    return pickTemplate(
      `matchup:il:${input.gameId}`,
      [
        `セ・パの威信がぶつかる交流戦カード！舞台の{park}では{homeClub}・{homeAce}と{awayClub}・{awayAce}が先発。普段は交わらない{homeFour}と{awayFour}の主砲競演に注目だ！`,
        `他リーグ対決ならではの緊張感が漂う{park}。初対決も多い{homeAce}と{awayAce}の配球術、そして{homeFour}・{awayFour}の対応力が勝敗を左右する！`,
        `交流戦の熱気渦巻く{park}で{homeClub}対{awayClub}が激突！先発{homeAce}・{awayAce}のゲームメイクとベンチの采配から目が離せない。`,
      ],
      { park, homeClub, awayClub, homeAce, awayAce, homeFour, awayFour },
    );
  }

  return pickTemplate(
    `matchup:${input.gameId}`,
    [
      `本日の{park}は{homeClub}対{awayClub}の一戦。先発は{homeAce}と{awayAce}。中軸に座る{homeFour}・{awayFour}の一振りが試合の主導権を握りそうだ。`,
      `{park}で迎える注目カード。マウンドには{homeAce}と{awayAce}が上がり、序盤の立ち上がりから目が離せない展開となる。`,
      `スタンドの声援が熱を帯びる{park}。{homeClub}は{homeAce}、{awayClub}は{awayAce}が先発マウンドへ。4番・{homeFour}と{awayFour}の好機での打席が鍵を握る。`,
      `カードの趨勢を占う{homeClub}対{awayClub}（{park}）。先発{homeAce}と{awayAce}がいかに先頭打者を抑えてリズムを作るか、プレーボールの時を迎える！`,
      `ナイター照明が輝く{park}に両軍ナインが散る。{homeAce}と{awayAce}の投げ合い、そして{homeFour}・{awayFour}を中心とする打線のつながりに注目だ。`,
      `一球ごとに歓声が沸き起こる{park}。{homeClub}・{homeAce}と{awayClub}・{awayAce}の先発陣がどんな立ち上がりを見せるか、熱戦の火蓋が切られる！`,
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

  // #40: Former club matchup lore (every template preserves '古巣')
  if (input.formerClubRevenge && (isRisP || inning >= 7)) {
    return pickTemplate(
      `${key}:revenge`,
      [
        `古巣との因縁対決！かつての仲間の前で{batterName}が打席へ。意地の一打を見せられるか。`,
        `スタンドから複雑な拍手とどよめき。古巣相手に燃える{batterName}が、勝負どころで{pitcherName}と対峙する！`,
        `手の内を知り尽くした古巣ベンチを前に、{batterName}が鋭い眼光で打席に入る。恩返しの一撃なるか！`,
        `移籍後だからこそ結果で示したい古巣戦！好機で回ってきた{batterName}に球場の視線が一斉に集まる！`,
        `かつて慣れ親しんだ古巣のユニフォームを相手に、{batterName}が静かに闘志を燃やして{pitcherName}を睨む！`,
        `これぞプロ野球のドラマ！勝負を決める場面で古巣と相まみえる{batterName}、バットで存在感を証明できるか！`,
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
        `本拠地スタンドが総立ちで手拍子を送る！一振りで試合を終わらせるか、{trait}{batterName}がゆっくりと構えた！`,
        `外野前進守備、内野も緊張の面持ち。サヨナラの走者を置いて{trait}{batterName}と{pitcherName}の極限勝負！`,
        `ベンチのナインはすでに最前列で身を乗り出している！{inning}回裏の大チャンス、主役候補は{trait}{batterName}だ！`,
        `歓喜の瞬間まであと一本！重圧のかかる{pitcherName}に対し、{trait}{batterName}が渾身のスイングを狙う！`,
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
        `塁上はすべて埋まった！{outsText}満塁の大チャンス、{trait}{batterName}の一振りにベンチの期待が集まる！`,
        `絶体絶命か大量得点か――{outsText}満塁。マウンドの{pitcherName}が深呼吸ひとつ、{trait}{batterName}との勝負に入る！`,
        `押し出しも許されない極限の{outsText}満塁！球場の空気が張り詰める中、{trait}{batterName}が甘い球を待つ！`,
        `一打で試合が壊れかねない{outsText}満塁の攻防。{pitcherName}の勝負球か、{trait}{batterName}の走者一掃か！`,
        `スタンドの応援音量が一段上がった！{outsText}満塁、ここで{trait}{batterName}が捉えれば一気にビッグイニングだ！`,
        `逃げ場のない満塁のプレッシャー！{pitcherName}がセットポジションに入り、{trait}{batterName}と真っ向勝負！`,
      ],
      { outsText: outsLabelJa(outs), batterName, pitcherName, trait: basesLoadedTrait },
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
        `手に汗握る{inning}回の勝負所！ベンチの祈りを背に、{trait}{batterName}がタイムリーを狙って打席に立つ！`,
        `この1点を巡る神経戦。捕手のサインに頷いた{pitcherName}と、{trait}{batterName}の間合いがぶつかる！`,
        `球場全体が固唾を呑んで見守る{inning}回の好機！{trait}{batterName}が値千金の一打を放てるか！`,
        `流れを引き寄せるか断ち切るか——終盤{inning}回の得点圏で{pitcherName}と{trait}{batterName}が火花を散らす！`,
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
        `2アウトからの粘りが真骨頂。走者を還したい{batterName}と、切り抜けたい{pitcherName}の駆け引き！`,
        `二死得点圏、バッテリーは一塁ベースも使える状況だが真っ向勝負か。打席には{batterName}が入る。`,
        `ここで還せば2点以上の価値がある2死からの一打！{batterName}がバットを短く意識して食らいつく。`,
      ],
      { batterName, pitcherName },
    );
  }

  // 9th-inning+ leadoff rally starter when trailing closely
  if (inning >= 9 && outs === 0 && !bases[0] && !bases[1] && !bases[2] && diff < 0 && diff >= -3) {
    return pickTemplate(
      `${key}:rally9`,
      [
        `最終回の反撃はまず先頭打者の出塁から！何としても塁に出たい{batterName}が打席へ向かう。`,
        `まだ試合は終わらない！{inning}回無死、逆転への口火を切りたい先頭・{batterName}が{pitcherName}に挑む！`,
        `ベンチから「まずは一人出よう！」の声が飛ぶ{inning}回。先頭・{batterName}の選球と粘りが鍵を握る。`,
      ],
      { inning, batterName, pitcherName },
    );
  }

  // Early-game cleanup RBI chance
  if (inning <= 3 && isRisP && (batter?.p.pw ?? 50) >= 78) {
    return pickTemplate(
      `${key}:earlySlugger`,
      [
        `序盤から主導権を奪う好機で強打の{batterName}！長打も警戒される中、{pitcherName}はどう攻めるか。`,
        `早くも迎えた先制・加点のチャンス！打線の核・{batterName}のバットにスタンドの期待が高まる！`,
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
    const homeAbbr = TINFO[homeKey].press;
    return pickTemplate(
      `ato1:home:${gameId}:${inning}`,
      [
        `本拠地スタンドから大合唱の「あと一人」コール！{homeAbbr}の勝利までアウト残り1つ、{pitcher}が渾身の投球へ！`,
        `勝利目前の{inning}回表2死！総立ちのスタンドの手拍子に背中を押され、{pitcher}が最後の打者に向かう！`,
        `球場全体を揺らす「あと一人」の大声援！{homeAbbr}の白星まで残り1つ、マウンドの{pitcher}がギアを最高速に入れる！`,
        `{inning}回表2アウト、ウイニングボールまであと一人！ファンのボルテージが頂点に達する中、{pitcher}が最後の打者と対峙する！`,
        `歓喜の瞬間までアウト残り1つ！「あと一人」のコールが鳴り響く本拠地で、{pitcher}が締めくくりの1球を構える！`,
      ],
      { homeAbbr, inning, pitcher },
    );
  }
  // Bottom 9+, away team leads -> away closer trying to slam the door
  if (isBot && awayScore > homeScore && awayScore - homeScore <= 3) {
    return pickTemplate(
      `ato1:away:${gameId}:${inning}`,
      [
        `{inning}回裏2死、ゲームセットまでアウト残り1つ！粘る本拠地打線の最後の打者を{pitcher}が振り切れるか！`,
        `あと一人！ビジター応援席から熱い声援が飛ぶ中、{pitcher}が勝利を決める最後の打者を取りにいく！`,
        `敵地の反撃ムードを断ち切れるか——{inning}回裏2アウト、勝利まであと一人！{pitcher}が気迫の表情でセットに入る！`,
        `緊迫の{inning}回裏2死、逃げ切りまで残り1つ！レフトスタンドの応援団が見つめる中、{pitcher}が最後の打者へ腕を振る！`,
        `あと一人でカード勝利！本拠地の声援に呑まれず、{pitcher}が冷静に最後の打者を仕留めにかかる！`,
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

const OUTFIELD_AREA: Record<string, string> = {
  左: 'レフト',
  中: 'センター',
  右: 'ライト',
  左中: '左中間',
  右中: '右中間',
};

/**
 * Where a home run landed, as a noun the templates follow with 「スタンド」「の客席」 and the
 * like: レフト, 右中間, センター. Without a scorebook direction, the spray alone cannot
 * say which side, so a pulled or opposite-field drive is just 外野.
 */
function directionPhrase(spray?: 'pull' | 'center' | 'oppo', dir?: string | null): string {
  if (dir && OUTFIELD_AREA[dir]) return OUTFIELD_AREA[dir];
  if (spray === 'center') return 'センター';
  return '外野';
}

/** ソロ, 2ラン, 3ラン, 満塁: how the runs on a home run are named. */
function homeRunRunsLabel(rbi: number): string {
  if (rbi >= 4) return '満塁';
  return rbi <= 1 ? 'ソロ' : `${rbi}ラン`;
}

const INFIELD_SLOTS = new Set(['投手', '捕手', '一塁手', '二塁手', '三塁手', '遊撃手']);

/** The outfielder's side of the field, for 「レフト後方への大飛球」. */
const OUTFIELD_SLOT_AREA: Record<string, string> = {
  左翼手: 'レフト',
  中堅手: 'センター',
  右翼手: 'ライト',
};

/** How a double play started by each fielder is scored: 6-4-3, 4-6-3, 5-4-3. */
const DOUBLE_PLAY_NOTATION: Record<string, string> = {
  投手: '1-6-3',
  捕手: '2-6-3',
  一塁手: '3-6-3',
  二塁手: '4-6-3',
  三塁手: '5-4-3',
  遊撃手: '6-4-3',
};

/**
 * Where a hit went in scorebook terms (左, 右中, 遊撃内野), from the play when it kept the
 * direction, else from its description (「山田、右中二塁打」「田中、遊撃内野安打」).
 */
function scorebookDirection(play: {
  dir?: string | null;
  desc?: string;
  batter: string;
}): string | null {
  if (play.dir) return play.dir;
  if (!play.desc) return null;
  const fragment = play.desc.startsWith(`${play.batter}、`)
    ? play.desc.slice(play.batter.length + 1)
    : play.desc;
  const infield = /^(投手|捕手|一塁|二塁|三塁|遊撃)内野/.exec(fragment);
  if (infield) return `${infield[1]}内野`;
  return /^(左中|右中|左|中|右)/.exec(fragment)?.[1] ?? null;
}

/** The gap a single through the infield found, from who went for it and where it ended. */
function singleGap(slot: string | undefined, area: string | null): string | null {
  if (!slot || !area) return null;
  if (slot === '三塁手') return '三遊間';
  if (slot === '遊撃手') return area === 'センター' ? '二遊間' : '三遊間';
  if (slot === '二塁手') return area === 'センター' ? '二遊間' : '一二塁間';
  if (slot === '一塁手') return '一二塁間';
  if (slot === '投手') return '投手の足元';
  return null;
}

/** A pitch across the plate to the inside of a batter on the other side: a left-hander to a
 * right-handed batter, or the other way round. A switch hitter always stands opposite. */
function isCrossfire(pitcher?: Player | null, batter?: Player | null): boolean {
  const throws = pitcher?.hand?.th;
  const bats = batter?.hand?.bat;
  if (!throws || !bats) return false;
  return bats === '両' || bats !== throws;
}

/** The breaking ball a strikeout is called on: the 決め球 (outPitchOf, the one the card
 * marks) when it is a real weapon, its 伝家の宝刀; otherwise one of the two sharpest. */
function signatureBreakingPitch(
  pitcher?: Player | null,
  seedKey = '',
): { type: string; signature: boolean } | null {
  const out = outPitchOf(pitcher?.p.pitches);
  if (!out) return null;
  if (out.shr >= 64) return { type: out.type, signature: true };
  const sharpest = (pitcher?.p.pitches ?? [])
    .filter((pitch) => pitch.type !== '直球')
    .sort((a, b) => b.shr - a.shr);
  return { type: pickVariant(`${seedKey}:pitch`, sharpest.slice(0, 2)).type, signature: false };
}

type LivePlayInput = Pick<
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
> & { dir?: string | null; desc?: string };

/** A call's sentences with the players' names taken out: two calls that differ only in the
 * name still read as the same line. */
function callSentences(call: string, names: readonly string[]): string[] {
  let plain = call;
  for (const name of names) if (name) plain = plain.split(name).join('〇');
  return plain
    .split(/(?<=[！。])/)
    .map((sentence) => sentence.trim())
    .filter(Boolean);
}

/**
 * #1, #2, #3, #5, #40: Rich deterministic broadcast call for a resolved play.
 * Never alters `play.desc` (which stays compact for scorebooks and tests).
 *
 * `recent` holds the sentences of the calls just before (from `callSentences`): a call that
 * would repeat one of them is drawn again, a few times at most.
 */
export function describeLivePlay(
  play: LivePlayInput,
  ctx: LivePlayContext,
  recent?: ReadonlySet<string>,
): string {
  let call = describeLivePlayOnce(play, ctx, 0);
  if (!recent?.size) return call;
  const names = [play.batter, play.pitcher];
  for (let salt = 1; salt <= 6; salt += 1) {
    if (!callSentences(call, names).some((sentence) => recent.has(sentence))) return call;
    call = describeLivePlayOnce(play, ctx, salt);
  }
  return call;
}

/**
 * Each play's call in order, none repeating a sentence used by the few calls before it (two
 * singles in a row are not both 「コンパクトに弾き返して鮮やかなクリーンヒット！」).
 */
export function describeLivePlays(
  plays: ReadonlyArray<{ play: LivePlayInput; ctx: LivePlayContext }>,
  memory = 4,
): string[] {
  const window: string[][] = [];
  return plays.map(({ play, ctx }) => {
    const call = describeLivePlay(play, ctx, new Set(window.flat()));
    window.push(callSentences(call, [play.batter, play.pitcher]));
    if (window.length > memory) window.shift();
    return call;
  });
}

function describeLivePlayOnce(play: LivePlayInput, ctx: LivePlayContext, salt: number): string {
  const key = `play:${ctx.gameId}:${ctx.inning}:${ctx.isBot}:${ctx.playIndex}:${play.result}${salt ? `:${salt}` : ''}`;
  const batterName = play.batter;
  const pitcherName = play.pitcher;
  const rbi = play.rbi;
  const res: AtBatResult = play.result;

  // #5: Walk-off celebration calls (every template includes 'サヨナラ')
  if (ctx.isWalkoff) {
    if (res === 'HR') {
      return pickTemplate(
        `${key}:walkoffHr`,
        [
          `入ったぁーっ！劇的サヨナラホームラン！{batterName}の一振りで勝負あり、ダイヤモンドを歓喜の輪が待ち受ける！`,
          `打った瞬間それと分かるサヨナラ弾！{batterName}が右拳を高々と突き上げ、本拠地は総立ちの熱狂に包まれた！`,
          `夜空を切り裂くサヨナラアーチ！劇的な幕切れにベンチ全員がホームベースへ飛び出した！主役は{batterName}だ！`,
          `これぞ千両役者！{batterName}が土壇場で完璧に捉えたサヨナラ本塁打はスタンド中段へ、歓喜のウォーターシャワーが舞う！`,
          `球場全体が揺れている！{batterName}の劇的サヨナラ本塁打で死闘に終止符！語り継がれる一撃が生まれた！`,
          `文句なしのサヨナラホームラン！白球がスタンドに消えた瞬間、{batterName}がヘルメットを投げ捨てて歓喜のベース一周！`,
          `ドラマは最後に待っていた！{batterName}の起死回生サヨナラ弾！呆然とする相手ベンチを尻目に本拠地がお祭り騒ぎだ！`,
          `完璧な放物線で試合を決めたサヨナラアーチ！ホームベース上で手荒い祝福を受ける{batterName}、最高の笑顔が弾ける！`,
        ],
        { batterName },
      );
    }
    // Only a hit is a サヨナラ打; a walk, an error or an out that brings the run home is
    // called for what it was.
    if (res === 'BB' || res === 'HBP') {
      const pitchText = res === 'BB' ? '四球' : '死球';
      return pickTemplate(
        `${key}:walkoffForce`,
        [
          `押し出し${pitchText}でサヨナラ！満塁から{batterName}がじっくり選び、三塁走者がゆっくりとホームを踏んだ！`,
          `まさかの幕切れ！{pitcherName}の制球が乱れ、押し出し${pitchText}でサヨナラ。{batterName}が一塁へ歩き出すと同時にベンチが飛び出した！`,
          `最後は押し出し${pitchText}！粘った{batterName}が決着をもたらし、本拠地にサヨナラの歓声が響く！`,
        ],
        { batterName, pitcherName },
      );
    }
    if (res === 'SF') {
      return pickTemplate(
        `${key}:walkoffSf`,
        [
          `サヨナラ犠牲フライ！{batterName}の大飛球を外野手が捕った瞬間、三塁走者がタッチアップでホームへ滑り込んだ！`,
          `最低限以上の仕事！{batterName}の外野フライで三塁走者が生還、犠飛で劇的なサヨナラ勝ちだ！`,
        ],
        { batterName },
      );
    }
    if (res === 'E') {
      return pickTemplate(
        `${key}:walkoffError`,
        [
          `ああっと、守備が乱れた！{batterName}の打球をさばききれず、その間に三塁走者が生還。相手のミスでサヨナラ決着！`,
          `痛恨の失策でサヨナラ！{batterName}の当たりに守備陣が乱れ、ホームを踏んだ走者をナインが手荒く迎える！`,
        ],
        { batterName },
      );
    }
    if (res === 'SH') {
      return pickTemplate(
        `${key}:walkoffSqueeze`,
        [
          `サヨナラスクイズ成功！{batterName}が転がした打球の間に三塁走者が頭から滑り込み、劇的な幕切れ！`,
          `奇襲的中！{batterName}のバントで三塁走者がホームイン、ベンチの采配が光るサヨナラ勝ちだ！`,
        ],
        { batterName },
      );
    }
    if (res !== '1B' && res !== '2B' && res !== '3B') {
      return pickTemplate(
        `${key}:walkoffOut`,
        [
          `打球が転がる間に三塁走者がホームへ突入、セーフ！{batterName}の内野ゴロの間にサヨナラの1点がもぎ取られた！`,
          `泥臭くつかんだサヨナラ！{batterName}の打球でアウトひとつと引き換えに、三塁走者が決勝のホームを踏んだ！`,
        ],
        { batterName },
      );
    }
    // An infield hit is not 「抜けた」 or 「外野の間を破る」.
    if (res === '1B' && scorebookDirection(play)?.endsWith('内野'))
      return pickTemplate(
        `${key}:walkoffInfieldHit`,
        [
          `執念の内野安打でサヨナラ！{batterName}が一塁を駆け抜け、三塁走者がホームへ滑り込んだ！`,
          `{batterName}の全力疾走が実った！内野安打の間に三塁走者が還ってサヨナラ勝ち！`,
          `ボテボテの当たりが決勝打に！{batterName}の足で稼いだサヨナラ内野安打に本拠地が揺れる！`,
        ],
        { batterName },
      );
    return pickTemplate(
      `${key}:walkoffHit`,
      [
        `抜けたーっ！サヨナラタイムリー！三塁走者が生還し、ヒーロー・{batterName}のもとにナインが一斉に駆け寄る！`,
        `決着のサヨナラ打は{batterName}のバットから！歓喜のホームインで激闘にピリオド、本拠地が揺れるような大歓声！`,
        `執念で運んだサヨナラ打！{batterName}がガッツポーズを繰り出し、グラウンドは歓喜の渦に飲み込まれた！`,
        `勝負を決めたのは{batterName}！泥臭く食らいついて劇的なサヨナラ勝ちをもぎ取った！`,
        `最後まで諦めなかった！{batterName}の殊勲のサヨナラタイムリーで本拠地ファン総立ち、最高のフィナーレを迎えた！`,
        `外野の間を破るサヨナラヒット！三塁走者が両手を広げてホームイン、{batterName}がペットボトルの水しぶきを浴びる！`,
        `前進守備の網を鮮やかに抜いたサヨナラ打！激闘にケリをつけた{batterName}をベンチ総出で追いかけ回す！`,
        `値千金のサヨナラ劇！重圧をはねのけた{batterName}の一振りに、スタンドのタオルが一斉に宙を舞った！`,
      ],
      { batterName },
    );
  }

  // #1 & #40: Home Run matrix (battedBall × spray × slugger × grand slam × clutch × revenge)
  if (res === 'HR') {
    const dirText = directionPhrase(play.spray, scorebookDirection(play));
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
            `満塁の走者を一掃するグランドスラム！{batterName}の完璧な一撃が{dirText}スタンドへ突き刺さり、一気に4点が刻まれる！`,
            `豪快すぎる満塁ホームラン！{batterName}がフルスイングで捉えた打球は{dirText}スタンドの深くへ消えた！`,
            `試合を決定づける満塁弾！打った{batterName}も確信歩き、球場全体がどよめきに包まれている！`,
            `これ以上ない最高の答えはグランドスラム！{batterName}の快音一閃、満塁の走者全員が歓喜のホームを踏む！`,
            `スタンド総立ちの満塁アーチ！{pitcherName}の勝負球を完璧に粉砕した{batterName}、スコアボードに衝撃の「4」が灯る！`,
            `電光石火の満塁本塁打！{batterName}が振り抜いた白球が{dirText}スタンドへ飛び込み、ベンチはお祭り騒ぎだ！`,
          ],
          { batterName, pitcherName, dirText },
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
            `低い弾道から失速しないレーザーアーチ！{batterName}が{dirText}スタンドへ突き刺す{runs}ホームラン！`,
            `外野手が一歩も動けない高速ライナー弾！{batterName}の強烈なスイングが{pitcherName}の勝負球を粉砕した！`,
            `糸を引くような一直線の弾道！{batterName}の超速ライナーが瞬く間に{dirText}の客席へ突き刺さった！`,
            `滞空時間わずか数秒の衝撃弾！トップスピンも何のその、{batterName}がパワーでねじ込む{runs}アーチ！`,
            `ピンポン球のように弾き返されたライナーがそのまま柵越え！{batterName}のリストの強さが光る一撃だ！`,
          ],
          { batterName, pitcherName, dirText, runs: homeRunRunsLabel(rbi) },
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
            `外角球に逆らわず綺麗に乗せた！{batterName}の逆方向への一発が、切れずにポール際へ吸い込まれた！`,
            `「あそこまで届くのか！」とどよめく逆方向弾！懐深く呼び込んで押し込んだ{batterName}の高等技術だ！`,
            `風に負けず逆方向へひと伸び！好調のバロメーターともいえる美しい流し打ち本塁打を{batterName}が放った！`,
            `体を開かず完璧に捉えた逆方向への{runs}アーチ！{batterName}の熟練のバットコントロールが冴え渡る！`,
          ],
          { batterName, pitcherName, runs: homeRunRunsLabel(rbi) },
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
            `乾いた快音が球場全体に響き渡った！{batterName}の規格外の一発に、外野手はただ見送るしかない！`,
            `これぞ4番・主砲の仕事！高々と夜空へ舞い上がった白球が{dirText}の深いところへ着弾した！`,
            `バットに乗せて運ぶ芸術的な放物線！{batterName}の圧巻のパワーがスタジアムの空気を一変させた！`,
          ],
          { batterName, pitcherName, dirText },
        )
      );
    }

    if (ctx.isGoAheadOrTie) {
      return (
        revengePrefix +
        pickTemplate(
          `${key}:clutchHr`,
          [
            `試合をひっくり返す値千金の一発！{batterName}の{runs}ホームランが{dirText}スタンドへ飛び込み、ベンチが総立ちで迎える！`,
            `土壇場で飛び出した殊勲のアーチ！{batterName}の一振りが重い空気を打ち破り、スコアボードを書き換えた！`,
            `勝負所で最高の答えを出した{batterName}！{dirText}へ舞い上がる{runs}アーチにスタジアムが大揺れだ！`,
          ],
          { batterName, dirText, runs: homeRunRunsLabel(rbi) },
        )
      );
    }

    return (
      revengePrefix +
      pickTemplate(
        `${key}:stdHr`,
        [
          `伸びる、伸びる、入った！{batterName}の会心の一打が{dirText}のフェンスを越える{runs}ホームラン！`,
          `快音を残した打球がスタンドへ飛び込んだ！{batterName}の値千金の一発でベンチのムードが一気に跳ね上がる！`,
          `切れずにフェアゾーンのスタンドへ！{batterName}が思い切り振り抜き、鮮やかなアーチを描いた！`,
          `甘いコースを一閃！{batterName}が迷いなく振り抜いた白球は{dirText}スタンドのファンのもとへ届いた！`,
          `追い風に乗りグングン伸びて柵越え！{batterName}の嬉しい{runs}アーチで貴重な得点を刻む！`,
          `狙い澄ました一撃！{pitcherName}の初球・勝負球を完璧に捉えた{batterName}が力強く拳を握った！`,
        ],
        { batterName, pitcherName, dirText, runs: homeRunRunsLabel(rbi) },
      )
    );
  }

  // #2: Pitcher velocity (km/h) & signature breaking-ball strikeout calls
  if (res === 'K') {
    const kmh = ctx.pitcher ? velocityToKmh(ctx.pitcher.p.vel) : null;
    const signature = signatureBreakingPitch(ctx.pitcher, key);
    const bestPitch = signature?.type ?? null;
    const highK = hasSpecial(ctx.pitcher, '奪三振') || hasSpecial(ctx.pitcher, 'ドクターK');

    if (kmh !== null && kmh >= 153 && (proseHashMod(key, 2) === 0 || !bestPitch)) {
      return pickTemplate(
        `${key}:powerK`,
        [
          `唸る{kmh}キロの剛速球！{batterName}のバットが空を切り、{pitcherName}が力でねじ伏せた！`,
          `外角いっぱいへ{kmh}キロのストレートがズバリ！{batterName}は手が出ず見逃し三振！`,
          `高めの釣り球、計測{kmh}キロ！ノビのある直球で{pitcherName}が圧巻の奪三振ショー！`,
          `スピードガンは{kmh}キロを表示！捕手のミットを突き破らんばかりの剛球で{batterName}を圧倒した！`,
          `分かっていても打てない{kmh}キロの火の玉ストレート！{pitcherName}が吠える渾身の奪三振！`,
          isCrossfire(ctx.pitcher, ctx.batter)
            ? `内角膝元へ食い込む{kmh}キロ！{batterName}の腰が引けて見逃し三振、完璧なクロスファイヤーだ！`
            : `内角膝元へ食い込む{kmh}キロ！{batterName}の腰が引けて見逃し三振！`,
        ],
        { kmh, batterName, pitcherName },
      );
    }

    if (bestPitch) {
      return pickCombo2(
        `${key}:brkK`,
        [
          signature?.signature
            ? `勝負球は伝家の宝刀・{bestPitch}！`
            : `最後は丁寧に低めへ集めた{bestPitch}！`,
          `見事なコンビネーションから最後は切れ味抜群の{bestPitch}！`,
          `低めギリギリへ制球された渾身の{bestPitch}！`,
          `直球と同じ軌道から鋭く変化する{bestPitch}！`,
          `カウントを整えてから解き放った{bestPitch}！`,
          `ストライクからボールゾーンへ沈む絶妙な{bestPitch}！`,
          `打者の目線を完全に狂わせる{bestPitch}！`,
          `外角の出し入れから最後に選んだ勝負球は{bestPitch}！`,
          `指先にしっかりかかった一級品の{bestPitch}！`,
          `バッテリーの呼吸がピタリと合った{bestPitch}！`,
        ],
        [
          `鋭く落ちて{batterName}のバットが宙を舞う空振り三振！`,
          `タイミングを完全に外し、{pitcherName}が鮮やかな三振に仕留めた！`,
          `{pitcherName}{flair}の配球に{batterName}は反応できない！`,
          `{batterName}の体勢を崩して文句なしの三振アウト！`,
          `手元で消える軌道に、マウンドの{pitcherName}が小さく頷いた！`,
          `{batterName}のバットが止まらず空振り三振！`,
          `腰が砕けた{batterName}、捕手のミットが心地よい音を響かせる！`,
          `狙い球を絞らせない投球術で{pitcherName}がアウトをもぎ取った！`,
          `{batterName}は天を仰ぐしかない、完璧な奪三振！`,
          `ベンチも拍手を送る見事なフィニッシュボールで三振！`,
        ],
        {
          bestPitch,
          batterName,
          pitcherName,
          flair: highK ? '、まさにドクターKぶり' : 'の緩急自在',
        },
      );
    }

    return pickCombo2(
      `${key}:stdK`,
      [
        `追い込んでから厳しいコースを突いた！`,
        `フルカウントからの根比べはマウンドに軍配！`,
        `内外角を丁寧に突く大人の投球術！`,
        `粘る{batterName}を最後は低め一杯への1球で料理！`,
        `捕手のミットがピタリと止まる完璧な制球！`,
        `ファウルで粘られた後の渾身のウイニングショット！`,
        `一切の妥協なきコーナーワーク！`,
        `カウントを有利に進めて主導権を握った{pitcherName}！`,
        `打者の裏をかく配球チャート通りの一球！`,
        `球威とキレが勝った真っ向勝負！`,
      ],
      [
        `{pitcherName}が{batterName}を三振に切って取る！`,
        `気迫の投球で{pitcherName}が大きな三振を奪った！`,
        `{batterName}のバットは空を切り三振アウト！`,
        `コーナーギリギリを射抜き{pitcherName}が見逃し三振を奪う！`,
        `手が出ないコースへ決まり、{batterName}が悔しそうにベンチへ戻る。`,
        `{pitcherName}が落ち着いたマウンド捌きでアウトを重ねた！`,
        `球審の右手が力強く上がり三振コール！`,
        `{batterName}に仕事をさせず、リズム良く三振に仕留めた！`,
      ],
      { batterName, pitcherName },
    );
  }

  // #3: High-defense fine-play & double-play commentary
  const slot = play.fieldingSlot;
  const infieldSlot = slot ? INFIELD_SLOTS.has(slot) : false;

  if (res === 'DP') {
    const dpSlot = slot ?? '内野';
    const notation = slot ? DOUBLE_PLAY_NOTATION[slot] : undefined;
    return pickTemplate(
      `${key}:dp`,
      [
        `鮮やかな${notation ? `${notation}の` : ''}ダブルプレー！{slot}からの素早い転送でピンチの芽を一瞬で摘み取った！`,
        `注文通りの併殺打！流れるような内野の連係プレーに、マウンドの{pitcherName}もグラブを叩いて感謝！`,
        `鋭いゴロを{slot}が落ち着いて捌き二塁・一塁と転送完了！見事なゲッツーで流れを渡さない！`,
        `走者の足を上回る高速中継！{slot}を起点に一気に2つのアウトを奪い、{pitcherName}がガッツポーズ！`,
        `低めに集めて打たせた理想的なゴロ！{slot}から二塁、一塁へと糸を引くような送球でダブルプレー成立！`,
      ],
      { slot: dpSlot, pitcherName },
    );
  }

  if (res === 'GO' || res === 'FO') {
    const df = ctx.fielder?.p.df ?? 55;
    const arm = ctx.fielder?.p.arm ?? 55;
    const label = slot ?? (res === 'GO' ? '内野手' : '外野手');
    const fielderLabel = ctx.fielder ? `${label}・${ctx.fielder.name}` : label;
    const desc = play.desc ?? '';

    // A failed sacrifice: the lead runner cut down, or the bunt popped up.
    if (desc.includes('送りバント失敗')) {
      if (res === 'GO')
        return pickTemplate(
          `${key}:buntForced`,
          [
            `送りバントは勢いが死なずに{fielderLabel}の正面へ！素早く{base}へ送られ、先の走者が封殺。バント失敗だ。`,
            `転がしたが打球が強すぎた！{fielderLabel}が猛然とダッシュして{base}へ送球、送りバントは失敗に終わる。`,
          ],
          { fielderLabel, base: desc.includes('三塁封殺') ? '三塁' : '二塁' },
        );
      return pickTemplate(
        `${key}:buntPopped`,
        [
          `ああっと、送りバントを打ち上げてしまった！{fielderLabel}ががっちり捕球、走者は動けない。`,
          `バントは小フライに！{fielderLabel}が前進して捕り、送りバントは失敗。{batterName}が悔しそうにベンチへ。`,
        ],
        { fielderLabel, batterName },
      );
    }

    // The lead runner forced out: the batter stays on first.
    const forcedAt = desc.includes('三塁封殺') ? '三塁' : desc.includes('二塁封殺') ? '二塁' : null;
    if (res === 'GO' && forcedAt)
      return pickTemplate(
        `${key}:forced`,
        [
          `打球は{fielderLabel}へのゴロ。{base}へ送って先の走者を封殺、{batterName}は一塁に残る。`,
          `{fielderLabel}が捕って{base}で先の走者を封殺！打者走者と入れ替わった。`,
          `併殺は狙えなかったが、{fielderLabel}が{base}で先の走者を確実に封殺した。`,
        ],
        { fielderLabel, base: forcedAt, batterName },
      );

    const isWebGem =
      df >= 76 ||
      hasSpecial(ctx.fielder, '守備職人') ||
      (res === 'FO' && arm >= 80 && hasSpecial(ctx.fielder, 'レーザー'));

    if (isWebGem) {
      if (res === 'GO') {
        if (slot === '一塁手')
          return pickTemplate(
            `${key}:webgemGo1b`,
            [
              `一二塁間を抜けようかという打球に{fielderLabel}が横っ飛び！起き上がってベースを踏み、ヒット1本を奪った！`,
              `一塁線の痛烈なゴロを{fielderLabel}が逆シングルで好捕！そのままベースを踏んでアウト、職人芸だ！`,
            ],
            { fielderLabel },
          );
        return pickTemplate(
          `${key}:webgemGo`,
          [
            `抜ければヒットという痛烈な打球を{fielderLabel}が横っ飛びキャッチ！素早い送球で一塁アウト、値千金のファインプレー！`,
            `深い位置からの強肩スロー！名手・{fielderLabel}の華麗なグラブ捌きが{pitcherName}を大きく救った！`,
            `逆シングルで鮮やかに捕球し、体勢を崩しながらも矢のような一塁送球！{fielderLabel}の職人芸にスタンドが沸く！`,
            `1点モノの当たりを止めた！{fielderLabel}の驚異的な反応速度と守備範囲に{batterName}も天を仰ぐ！`,
            `ショートバウンドを柔らかく捌く芸術的グラブワーク！{fielderLabel}がヒット1本を完全に奪い取った！`,
          ],
          { fielderLabel, pitcherName, batterName },
        );
      }
      if (infieldSlot)
        return pickTemplate(
          `${key}:webgemInfieldFo`,
          [
            `痛烈なライナーに{fielderLabel}が横っ飛び！グラブの先で白球をもぎ取った！`,
            `頭上を襲う打球に{fielderLabel}がジャンプ一番！抜ければ長打の当たりを好捕した！`,
            `ファウルゾーンへ上がった難しい飛球を、{fielderLabel}が背走しながら掴み取った！`,
          ],
          { fielderLabel },
        );
      return pickTemplate(
        `${key}:webgemFo`,
        [
          `{area}後方への大飛球に{fielderLabel}が背走、最後はダイビングキャッチ！スタンドから大きな拍手が降り注ぐ！`,
          `フェンス際ジャンピングキャッチ！{fielderLabel}の超美技が長打を阻止し、{pitcherName}が帽子を取って応える！`,
          `浅い当たりに猛然と突っ込みスライディング捕球！芝生を滑りながら白球をもぎ取った{fielderLabel}のビッグプレー！`,
          `打球音と同時に完璧な一歩目！広い守備範囲を誇る{fielderLabel}が抜ければ長打のライナーを鮮やかに収めた！`,
          `フェンスに激突しながらもグラブは離さない！{fielderLabel}の魂の好捕にベンチ全員が拍手で出迎える！`,
        ],
        { fielderLabel, pitcherName, area: (slot && OUTFIELD_SLOT_AREA[slot]) ?? '外野' },
      );
    }

    if (res === 'GO') {
      // Who fielded it decides how the out was made: a first baseman steps on the bag
      // himself, nobody "throws to first" to him.
      const tails =
        slot === '一塁手'
          ? [
              `自らベースを踏んでアウトを積み重ねる。`,
              `落ち着いて捕球し、そのまま一塁ベースへ駆け込んでアウト。`,
              `ベースカバーの投手へトスして、危なげなくアウトを記録。`,
              `しっかり捕ってベースを踏み、{pitcherName}を盛り立てる。`,
            ]
          : [
              `軽快なステップで一塁へ送りアウトを積み重ねる。`,
              `堅実なグラブ捌きから安定したスローイングで一塁アウト。`,
              `ランニングスローで正確に一塁ミットへ届けた。`,
              `落ち着いたハンドリングで捌き、危なげなくアウトを記録。`,
              `きっちりと一塁へ送球し、{pitcherName}を盛り立てる。`,
              `無駄のない握り替えから余裕を持ってアウトに仕留めた。`,
              `お手本のような基本に忠実な守備で打者走者を封じた。`,
              `リズミカルに処理して{pitcherName}の球数を助けるワンアウト。`,
            ];
      return pickCombo2(
        `${key}:stdGo`,
        [
          `打球は{fielderLabel}の正面へ転がるゴロ。`,
          `バットの先で引っ掛けた当たりは{fielderLabel}のもとへ。`,
          `ボテボテのゴロに{fielderLabel}が素早く前進！`,
          `内角へ食い込む球に詰まらせた内野ゴロ。`,
          `低めの変化球に食らいついたが、打球は{fielderLabel}の守備範囲。`,
          `痛烈なバウンドだったが{fielderLabel}のポジショニングが見事に的中！`,
          `外角低めを転がさせた{pitcherName}の術中通りのゴロ。`,
          `高いバウンドのゴロに対して{fielderLabel}が落ち着いて間合いを計る。`,
          `ハーフバウンドになりかけた打球を{fielderLabel}が丁寧に抑えた。`,
          `打球の勢いを殺されたゴロが{fielderLabel}の前へ転がる。`,
        ],
        tails,
        { fielderLabel, pitcherName },
      );
    }

    // A line drive caught, a pop-up in the infield, and a fly to the outfield are three
    // different plays.
    if (play.battedBall === 'line')
      return pickCombo2(
        `${key}:lineOut`,
        [
          `ライナー性の鋭い当たりだったが{fielderLabel}の正面を突いた！`,
          `快音を残した痛烈なライナー！しかし打球は{fielderLabel}の守備範囲。`,
          `芯で捉えた弾丸ライナーが{fielderLabel}のもとへ一直線。`,
          `抜ければ長打という鋭い打球だったが、{fielderLabel}が一歩も動かずに待ち構えた。`,
        ],
        [
          `{fielderLabel}ががっちり掴んでアウト。`,
          `{batterName}は天を仰ぐ。ツキのないライナーアウトだ。`,
          `{pitcherName}も胸をなで下ろすワンアウト。`,
          `グラブにすっぽり収まり、打球の速さとは裏腹にあっさりアウト。`,
        ],
        { fielderLabel, batterName, pitcherName },
      );
    if (play.battedBall === 'popup' || infieldSlot)
      return pickCombo2(
        `${key}:popOut`,
        [
          `力のある球に押し込まれ、打球は内野へのフライ。`,
          `変化球の下を擦って、高く打ち上げてしまった。`,
          `バットの根元付近で捉えた打球がふわりと上がる。`,
          `タイミングをわずかに外され、打ち上げた飛球が{fielderLabel}の頭上へ。`,
        ],
        [
          `{fielderLabel}が落下点に入って危なげなく捕球。`,
          `{fielderLabel}が手を上げて周囲を制し、しっかりキャッチ。`,
          `最後は{fielderLabel}のグラブにすっぽりと収まった。`,
          `{pitcherName}も安心した表情で見届ける内野フライ。`,
        ],
        { fielderLabel, pitcherName },
      );
    return pickCombo2(
      `${key}:stdFo`,
      [
        `高く舞い上がった飛球は{fielderLabel}の守備圏内へ。`,
        `快音を残した角度のある打球だったが、ひと伸び欠いた。`,
        `定位置付近へのゆるやかなフライ。`,
        `力のある直球に押し込まれた飛球が外野へ上がる。`,
        `変化球の下を擦った打球が{fielderLabel}の方向へ高々と上がる。`,
        `風を計算しながら{fielderLabel}が落下点へ回り込む。`,
        `フルスイングした打球は高々と上がったが角度がつきすぎた。`,
        `タイミングをわずかに外された飛球が{fielderLabel}の方向へ。`,
      ],
      [
        `{fielderLabel}が落下点に入って危なげなく捕球。`,
        `最後は{fielderLabel}のグラブにすっぽりと収まった。`,
        `声をかけて周囲を確認し、余裕を持ってキャッチした。`,
        `{fielderLabel}が数歩前進しながら落ち着いて掴んでいる。`,
        `しっかり腰を落として捕球完了、アウトを1つ増やした。`,
        `両手を添えて丁寧にキャッチし、すぐさま内野へ返球する。`,
        `{pitcherName}も安心した表情で見届けるフライアウト。`,
        `守備陣の落ち着いた連係で危なげなく打ち取った。`,
      ],
      { fielderLabel, pitcherName },
    );
  }

  // Extra-base hits & clutch singles: the scorebook's direction (左中, 右, 遊撃内野) says where
  // the ball went, so no call names two places at once.
  const direction = scorebookDirection(play);
  const area = direction ? (OUTFIELD_AREA[direction] ?? null) : null;

  if (res === '3B') {
    return pickTemplate(
      `${key}:3b`,
      [
        area
          ? `{area}を真っ二つ！俊足を飛ばす{batterName}が二塁を蹴って一気に三塁へ滑り込むスリーベース！`
          : `外野の深いところを真っ二つ！俊足を飛ばす{batterName}が二塁を蹴って一気に三塁へ滑り込むスリーベース！`,
        `フェンス際まで転がる打球！{batterName}が迷わず三塁を陥れる激走でスタジアムを沸かせた！`,
        `クッションボールが跳ねる間にグングン加速！快足・{batterName}のスピードが光る鮮やかな三塁打だ！`,
        area
          ? `{area}の最深部を破った！中継プレーと競争しながらヘッドスライディングで三塁セーフ、{batterName}が吼える！`
          : `外野の最深部を破った！中継プレーと競争しながらヘッドスライディングで三塁セーフ、{batterName}が吼える！`,
      ],
      { batterName, area: area ?? '' },
    );
  }

  if (res === '2B') {
    const rbiText =
      rbi > 0 ? `走者が還り${rbi}点タイムリーツーベース！` : 'チャンスを広げる二塁打！';
    const gap = direction === '左中' || direction === '右中';
    const openers = !area
      ? [
          `鋭い打球が外野の間を破った！`,
          `フェンス直撃の痛烈なライナーが跳ね返る！`,
          `外野手の頭上を越える伸びのある打球！`,
          `甘い変化球を逃さず完璧に捉えた！`,
        ]
      : gap
        ? [
            `鋭い打球が{area}を真っ二つに破った！`,
            `{area}の深い芝生を切り裂く快打！`,
            `{area}へ弾む打球に外野手が追いつけない！`,
            `甘い変化球を逃さず{area}へ運んだ！`,
          ]
        : direction === '中'
          ? [
              `センターの頭上を越える伸びのある打球！`,
              `センターフェンス直撃の痛烈なライナーが跳ね返る！`,
              `中堅手が背走するも届かない、伸びのある当たり！`,
            ]
          : [
              `{area}線際へ鮮やかに弾き返すレーザー打球！`,
              `{area}の頭上を越える伸びのある打球！`,
              `{area}フェンス直撃の痛烈なライナーが跳ね返る！`,
              ...(play.spray === 'pull' ? [`甘い変化球を逃さず{area}へ完璧に引っ張った！`] : []),
              ...(play.spray === 'oppo' ? [`逆らわずに流した打球が{area}線を破る！`] : []),
            ];
    return pickCombo2(
      `${key}:2b`,
      openers,
      [
        `{batterName}が悠々二塁へ到達、{rbiText}`,
        `一塁を回って迷わず二塁へ滑り込んだ{batterName}、{rbiText}`,
        `{batterName}が二塁ベース上で力強くガッツポーズ、{rbiText}`,
        `ベンチも総立ちで応える{batterName}の快心の当たりは{rbiText}`,
      ],
      { batterName, rbiText, area: area ?? '' },
    );
  }

  if (res === '1B') {
    const infieldHit = Boolean(direction?.endsWith('内野'));
    const gap = infieldHit ? null : singleGap(slot, area);
    const outfieldSlot = Boolean(slot && OUTFIELD_SLOT_AREA[slot]);
    const openers = infieldHit
      ? [
          slot === '一塁手'
            ? `{fielderLabel}が飛びついたが、ベースカバーが間に合わない！全力疾走が光る内野安打！`
            : `{fielderLabel}が追いつくも一塁は間に合わない！全力疾走が光る内野安打！`,
          `深い位置へのゴロ、{batterName}が一塁を駆け抜けてセーフ！内野安打だ！`,
          `ボテボテの当たりが幸いした！{batterName}が足で稼いだ内野安打！`,
          slot === '一塁手'
            ? `一塁線の際どいゴロ、{batterName}が一塁ベースへ頭から飛び込んでセーフ！執念の内野安打！`
            : `{fielderLabel}が懸命に送球するも一塁はセーフ！執念の内野安打！`,
        ]
      : gap
        ? [
            `{gap}を鋭く破った！打球は{area}前へ。`,
            `しぶとく{gap}を抜けていく！`,
            `速球に振り負けず、痛烈なゴロで{gap}を破った！`,
            `{gap}を抜ける技ありのゴロ、{area}前ヒット！`,
          ]
        : area && outfieldSlot
          ? [
              `コンパクトに弾き返して{area}前へのクリーンヒット！`,
              `ライナーが{area}の前で弾む！`,
              ...(play.battedBall === 'fly' || play.battedBall === 'popup'
                ? [
                    `詰まりながらも{area}前へポトリと落とす巧打！`,
                    `ふらふらっと上がった打球が{area}前に落ちた！`,
                  ]
                : [`初球から迷いなく振っていき、ライナーが{area}の芝生で弾む！`]),
              ...(play.spray === 'oppo' ? [`外角球に逆らわず、軽やかに{area}前へ流し打ち！`] : []),
            ]
          : [
              `コンパクトに弾き返して鮮やかなクリーンヒット！`,
              `技ありのバットコントロールで野手の間を抜いた！`,
              `甘いコースを一閃、あっという間に外野へ抜ける快音！`,
            ];
    const values = {
      batterName,
      pitcherName,
      rbi,
      gap: gap ?? '',
      area: area ?? '',
      fielderLabel: slot ?? '内野手',
    };
    if (rbi > 0) {
      const revengeNote = ctx.formerClubRevenge ? '古巣から放つ意地の' : '勝負強い';
      return pickCombo2(
        `${key}:rbi1b`,
        openers,
        [
          `{batterName}の{revengeNote}{rbi}点タイムリーヒット！`,
          `走者が歓喜のホームイン！{batterName}が一塁上で力強く手を叩いた！`,
          `ベンチの期待に応える{batterName}の{revengeNote}{rbi}点適時打！`,
          `欲しかった点をもぎ取る{batterName}のクラッチヒット！`,
          `球場が沸き立つ{batterName}の{revengeNote}タイムリーでスコアが動く！`,
          `プレッシャーを振り払う{batterName}の快打で{rbi}点を刻んだ！`,
        ],
        { ...values, revengeNote },
      );
    }
    return pickCombo2(
      `${key}:1b`,
      openers,
      [
        `{batterName}が出塁して攻撃の糸口を作る。`,
        `{batterName}がシングルヒットで一塁ベースを踏んだ。`,
        `好調ぶりをうかがわせる{batterName}の快打で塁上を賑わせる。`,
        `{batterName}の執念が実を結び、打線にリズムを呼び込む一打。`,
        `{pitcherName}にとっては嫌な形で走者を出した。`,
        `一塁コーチャーとグータッチを交わす{batterName}、さあチャンスメイクだ。`,
        `ベンチのムードを明るくする{batterName}の安打が飛び出した。`,
        `ここからの盗塁やエンドランにも期待が膨らむ出塁だ。`,
      ],
      values,
    );
  }

  if (res === 'BB' || res === 'HBP') {
    if (rbi > 0) {
      return pickTemplate(
        `${key}:walkRbi`,
        [
          `押し出しの{kind}！{batterName}が際どいコースを冷静に見極め、貴重な1点が転がり込んだ。`,
          `フルカウントから指先がわずかに外れた！{batterName}の選球眼がもぎ取った押し出し{kind}で1点追加！`,
          `マウンドの{pitcherName}には痛恨の押し出し{kind}。バットを振らずに{batterName}が打点を挙げた。`,
        ],
        { kind: res === 'BB' ? '四球' : '死球', batterName, pitcherName },
      );
    }
    if (res === 'BB') {
      return pickCombo2(
        `${key}:bb`,
        [
          `際どいハーフスイングをこらえてボールを見極めた{batterName}！`,
          `低めの誘い球にピクリとも動かない冷静な選球眼！`,
          `ボール先行のカウントから無理に手を出さなかった{batterName}。`,
          `ファウルで何球も粘った末のフルカウント勝負！`,
          `外角ギリギリから外れる変化球をきっちり見送った！`,
          `警戒してコーナーを突きすぎた{pitcherName}の制球がわずかに乱れる。`,
        ],
        [
          `ヒット同然の価値がある四球で一塁へ歩く。`,
          `{batterName}が粘り勝ちのフォアボールを選んで出塁。`,
          `冷静なアプローチで後ろの打者へ好機をつないだ。`,
          `バットを置いてプロテクターを外す{batterName}、嫌な走者が出た。`,
          `球数を投げさせた上での四球出塁、いぶし銀の仕事ぶりだ。`,
        ],
        { batterName, pitcherName },
      );
    }
    return pickTemplate(
      `${key}:hbp`,
      [
        `内角を厳しく攻めた球が抜けて死球。{batterName}が表情を引き締めて一塁へ向かう。`,
        `すっぽ抜けた変化球がユニフォームをかすめデッドボール。思わぬ形で走者が出た。`,
      ],
      { batterName },
    );
  }

  if (res === 'SB') {
    return pickTemplate(
      `${key}:sb`,
      [
        `完璧なスタートを切った！{batterName}が捕手の送球より早く二塁ベースへ滑り込み盗塁成功！`,
        `自慢の快足で次の塁を奪った！バッテリーの警戒網を破る鮮やかなスチール！`,
        `投手のクセを完全に盗んでいた！低い姿勢のスライディングで{batterName}が鮮やかに二盗を決める！`,
        `変化球のカウントを読み切った電光石火のスタート！足でワンヒット分の価値をもぎ取った{batterName}！`,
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
        `ベース真上へのストライクスロー！相手の機動力を封じ込めるビッグプレーにマウンドも盛り上がる！`,
        `間一髪アウト！二遊間の素早いタッチワークと捕手の強肩がピンチを未然に防いだ！`,
      ],
      {},
    );
  }

  if (res === 'SH') {
    return pickTemplate(
      `${key}:sh`,
      [
        `{batterName}がきっちりと転がして犠打成功！手堅く走者を次の塁へ進めた。`,
        `打球の勢いを殺す職人技のバント！{batterName}が確実に仕事をこなし、得点圏にお膳立て完了。`,
        `プレッシャーのかかる場面で一発で決めた！{batterName}の献身的な送りバントにベンチが拍手で迎える。`,
      ],
      { batterName },
    );
  }

  if (res === 'SF') {
    return pickTemplate(
      `${key}:sf`,
      [
        `外野へ十分な飛距離の犠牲フライ！三塁走者がタッチアップからホームを陥れ、手堅く1点を追加！`,
        `最低限以上の仕事をやってのけた{batterName}！高々と打ち上げた外野飛球で貴重な1点をもぎ取る！`,
        `バックホーム送球よりも三塁走者の足が勝った！{batterName}の技あり犠飛でリードを広げる！`,
      ],
      { batterName },
    );
  }

  if (res === 'E') {
    return pickTemplate(
      `${key}:err`,
      [
        `痛恨のミスが出た！守備の乱れの間に{batterName}が一塁を駆け抜け、思わぬ形で出塁を許す。`,
        `まさかのファンブル・悪送球！嫌な流れになりかねないエラーで{batterName}が生きた。`,
        `バウンドがわずかに変わったか、捕球ミスを記録！ここからの{pitcherName}の粘りが問われる場面だ。`,
      ],
      { batterName, pitcherName },
    );
  }

  return `${batterName}と${pitcherName}の真っ向勝負。`;
}

function proseHashMod(key: string, mod: number): number {
  return pickVariant(
    key,
    Array.from({ length: mod }, (_, i) => i),
  );
}

/** The engine's reasons from before 8c, which named its own rules (「戦略評価順」), as fans
 * would be told them. Logs saved earlier still carry them. */
const LEGACY_DECISION_REASON: Record<string, string> = {
  抑えの球数が限界に達したため2人目の抑えを投入: '抑えの球数が限界に達し、2人目の抑えへ',
  '9回以降の同点または3点差以内のリードでクローザーを投入': '9回以降の接戦で抑えを投入',
  低レバレッジのため主力以外の救援を選択: '勝ちパターン以外の救援へ',
  接戦のため戦略評価最上位の救援を選択: '接戦のため、ブルペンで最も信頼できる救援へ',
  登板可能な救援から戦略評価順に選択: '救援が手薄のため、投げられる投手を送る',
};

/** A manager's reason as the play-by-play shows it. */
export function displayDecisionReason(reason: string): string {
  return LEGACY_DECISION_REASON[reason] ?? reason;
}

export interface BenchDecisionContext {
  /** The deciding club's lead just before the move (negative: behind). */
  lead?: number;
}

/**
 * #6: Bench-work commentary for pitching changes, substitutions, steals and bunts. A pitching
 * change is described by the score it came at: a 9th-inning arm is only "protecting the lead"
 * when there is one to protect. The reason itself is shown on its own line, so the
 * commentary does not repeat it.
 */
export function describeBenchDecision(
  decision: PlayLogDecision,
  gameId: string,
  inning: number,
  idx: number,
  context: BenchDecisionContext = {},
): string {
  const club = TINFO[decision.teamKey].press;
  const key = `bench:${gameId}:${inning}:${idx}:${decision.type}:${decision.playerName}`;
  const player = decision.playerName;
  const lead = context.lead;

  if (decision.type === 'pitchingChange') {
    if (lead === undefined)
      return pickTemplate(
        `${key}:change`,
        [
          `【{club}継投】{inning}回のマウンドに{player}が上がる。`,
          `【投手交代】{club}ベンチが動き、{player}がマウンドへ向かう。`,
          `【{club}ベンチ動く】ブルペンから{player}が呼ばれた。`,
        ],
        { club, player, inning },
      );
    if (inning >= 9 && lead >= 1 && lead <= 3)
      return pickTemplate(
        `${key}:save`,
        [
          `【守護神登場】場内に登場曲が鳴り響く！{club}は{player}へスイッチし、{lead}点のリードを守りにいく。`,
          `【{inning}回の決断】{lead}点のリードは渡さない！{club}ベンチが満を持して{player}をコールした。`,
          `【逃げ切り態勢】{club}が{inning}回のマウンドに{player}を送る。{lead}点差を守り切れるか。`,
        ],
        { club, player, lead, inning },
      );
    if (lead === 0)
      return pickTemplate(
        `${key}:tied`,
        [
          `【同点の{inning}回】{club}は{player}をマウンドへ。1点もやれない場面だ。`,
          `【勝負の継投】同点の{inning}回、{club}がマウンドに送るのは{player}。`,
          `【流れを渡さぬ継投】同点のまま試合は{inning}回、{club}は{player}に託す。`,
        ],
        { club, player, inning },
      );
    if (lead >= 4)
      return pickTemplate(
        `${key}:ahead`,
        [
          `【{club}継投】{lead}点のリードを保ったまま、{player}がマウンドへ。`,
          `【試合を締めに】{lead}点リードの{club}は{player}を送り、このまま押し切りにかかる。`,
          `【余裕の継投】{lead}点差の{inning}回、{club}は{player}に後を任せる。`,
        ],
        { club, player, lead, inning },
      );
    if (lead <= -1) {
      const behind = -lead;
      if (behind >= 3)
        return pickTemplate(
          `${key}:behindFar`,
          [
            `【{club}継投】{behind}点を追う展開、{player}がマウンドへ。これ以上は離されたくない。`,
            `【反撃を待つ継投】{behind}点ビハインドの{club}は{player}を送り、失点を止めにかかる。`,
            `【投手交代】{club}は{player}に{inning}回を託す。{behind}点差、まずは相手の勢いを止めたい。`,
          ],
          { club, player, behind, inning },
        );
      return pickTemplate(
        `${key}:behindClose`,
        [
          `【追う展開の継投】{behind}点を追う{club}、{player}をマウンドへ。これ以上の失点は許されない。`,
          `【反撃に望みをつなぐ】{behind}点差のまま踏みとどまりたい{club}は{player}に託す。`,
          `【{club}ベンチ動く】{behind}点ビハインドの{inning}回、{player}がマウンドへ向かう。`,
        ],
        { club, player, behind, inning },
      );
    }
    // A lead of 1 to 3 before the 9th.
    return pickTemplate(
      `${key}:holdLead`,
      [
        `【{club}継投策】ベンチから監督が歩み出る。{lead}点のリードを守るため{player}へスイッチ。`,
        `【リードを守る継投】{lead}点差の{inning}回、{club}は{player}をマウンドへ送る。`,
        `【勝ちパターン】{club}は{lead}点のリードを{player}に託す。ここが試合の分岐点だ。`,
        `【流れを切る継投】球場の空気を変えるべく{club}が投手交代を告げた。託されたのは{player}だ。`,
      ],
      { club, player, lead, inning },
    );
  }

  // Substitutions: the play-by-play shows the reason on its own line above, so the
  // commentary does not repeat it.
  if (decision.type === 'pinchHitter') {
    return pickTemplate(
      `${key}:ph`,
      [
        `【{club}ベンチ動く】ここが勝負所と見て代打・{player}を告げる。`,
        `【代打の切り札】{club}がベンチの{player}を打席へ送り込む。一振りに懸ける場面だ。`,
        `【勝負の一手】{club}首脳陣が動いた。打席には代打の{player}。`,
        `【ベンチの総力戦】{club}は代打攻勢。{player}がバットを手に打席へ向かう。`,
      ],
      { club, player },
    );
  }

  if (decision.type === 'pinchRunner') {
    return pickTemplate(
      `${key}:pr`,
      [
        `【足のスペシャリスト】{club}は代走に{player}を起用。1点をもぎ取りにいく。`,
        `【代走策】{club}ベンチが塁上に{player}を送る。次の塁を狙う構えだ。`,
        `【機動力で勝負】{club}が走者を交代。俊足の{player}がリードを取る。`,
      ],
      { club, player },
    );
  }

  if (decision.type === 'defensiveSub' && !decision.reason.startsWith('守備固め')) {
    // A pinch hitter or runner making way in the field, not a lead being protected.
    return pickTemplate(
      `${key}:field`,
      [
        `【守備位置の整理】{club}は{player}を守備に就かせる。`,
        `【守備交代】代打・代走で出た選手に代わり、{club}の{player}がグラウンドへ。`,
      ],
      { club, player },
    );
  }

  if (decision.type === 'defensiveSub') {
    return pickTemplate(
      `${key}:def`,
      [
        `【守り勝つ布陣】{club}は守備を固める。{player}が守備位置へ。`,
        `【逃げ切り態勢】リードを守るため{club}が守備交代。{player}がグラウンドへ駆け出す。`,
        `【鉄壁の守備へ】{club}ベンチが守りの手を打つ。{player}が守備に入る。`,
      ],
      { club, player },
    );
  }

  if (decision.type === 'steal') {
    return pickTemplate(
      `${key}:steal`,
      [
        `【{club}ベンチのサイン】一塁コーチャーと視線を交わし、{player}にグリーンライト！`,
        `【足で揺さぶる】{club}ベンチが勝負に出た！走者・{player}がバッテリーの配球を読んでスタートを切る！`,
        `【機動力発動】次の塁を奪うべく、{club}首脳陣が{player}に盗塁のサインを送った！`,
        `【積極果敢なスチール】投手のモーションを盗んだ{player}！{club}が足でプレッシャーをかける！`,
      ],
      { club, player },
    );
  }

  // bunt
  return pickTemplate(
    `${key}:bunt`,
    [
      `【1点を取りにいく采配】{club}ベンチは堅実な送りバントを選択。{player}がバットを短く持って構える。`,
      `【スモールベースボール】確実に得点圏へ進めるため、{club}首脳陣が{player}に犠打のサインを出した。`,
      `【手堅い進塁策】後の好打者に託すため、{club}は迷わず{player}へ送りバントを指示。1点への執念を見せる。`,
      `【緻密なベンチワーク】{club}は内野のチャージを警戒しつつ、{player}にバントのサイン。慎重に構えに入った。`,
    ],
    { club, player },
  );
}
