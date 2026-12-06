import { TINFO } from '../../data';
import { SEASON_HONOR_LABEL, type SeasonHonorRecord } from '../../engine/honors';
import { createPreProHistory, type PreProHighlight } from '../../engine/preProHistory';
import { aptitudeFor, bestBreakingBall, displayOVR, velocityToKmh } from '../../engine/ratings';
import {
  batterWar,
  fieldingContextFromPlayer,
  fip,
  formatSignedRuns,
  formatWar,
  isolatedPower,
  kMinusBbPct,
  pitcherWar,
  uzr,
  woba,
  wrcPlus,
} from '../../engine/sabermetrics';
import type { ClubProspectScoutView } from '../../engine/draftScouting';
import { playerCeilingOVR, prospectTalentTier } from '../../engine/teamAnalysis';
import type {
  BatterStats,
  FieldPosition,
  PitcherStats,
  Player,
  PlayerSeasonRecord,
  PlayerStats,
  TeamKey,
} from '../../engine/types';
import { pickTemplate, pickVariant } from './templateEngine';

export interface ScoutEvaluationReport {
  /** Catchy prospect nickname / epithet (#13). */
  epithet: string;
  /** Line 1: Biggest weapon / upside. */
  strengthLine: string;
  /** Line 2: Current technical risk / challenge. */
  challengeLine: string;
  /** Line 3: Future role / ceiling projection. */
  projectionLine: string;
  /** Natural biographical amateur lore (#14). */
  amateurBiography: string;
}

function findPreProValue(highlights: readonly PreProHighlight[], kind: PreProHighlight['kind']) {
  return highlights.find((h) => h.kind === kind);
}

/** #13: Prospect epithet / nickname ("二つ名") for draft candidates. */
export function buildProspectEpithet(prospect: Player): string {
  const prePro = prospect.preProHistory ?? createPreProHistory(prospect, { entryYear: 0 });
  const origin = prospect.draftOrigin ?? prePro.origin;
  const key = `epithet:prospect:${prospect.id}`;
  const armSide = prospect.hand?.th === '左' ? '左腕' : '右腕';

  const originArena = origin === '高卒' ? '高校' : origin === '大卒' ? '大学' : '社会人';
  const tier = prospectTalentTier(prospect);
  if (tier === 'onceADecade') {
    return prospect.isP
      ? pickVariant(`${key}:genP`, [
          '10年に1人の怪物剛腕',
          '球史を塗り替える怪物プロスペクト',
          origin === '高卒' ? '世代を統べる超高校級エース' : `${originArena}球界を統べた怪物エース`,
        ])
      : pickVariant(`${key}:genB`, [
          '10年に1人の超逸材スラッガー',
          '球界の未来を背負う黄金スラッガー',
          `${originArena}球界を席巻した怪物5ツール`,
        ]);
  }
  if (tier === 'classHeadliner') {
    return prospect.isP
      ? pickVariant(`${key}:headP`, [
          `今ドラフトの目玉と評される${originArena}No.1${armSide}`,
          origin === '高卒'
            ? `超高校級の本格派${armSide}`
            : `${originArena}球界屈指の本格派${armSide}`,
          '全12球団がマークする世代屈指の剛腕',
        ])
      : pickVariant(`${key}:headB`, [
          `${originArena}No.1の呼び声高い強打者`,
          '世代屈指の怪物バットマン',
          origin === '高卒' ? '超高校級のスラッガー候補' : `${originArena}球界屈指のスラッガー`,
        ]);
  }
  if (tier === 'national') {
    return prospect.isP
      ? pickVariant(`${key}:natP`, [
          `全国区の評価を受ける${originArena}の大器${armSide}`,
          `上位指名が確実視される${originArena}の本格派`,
        ])
      : pickVariant(`${key}:natB`, [
          `全国区の評価を受ける${originArena}の大型野手`,
          `上位指名が確実視される${originArena}の好打者`,
        ]);
  }

  if (prospect.isP) {
    // 「最速○キロ」 is what the pitcher throws now: the same figure his ability card shows.
    const kmh = velocityToKmh(prospect.p.vel ?? 50);
    const projectedKmh = velocityToKmh(Math.max(prospect.p.vel ?? 50, prospect.pot.vel ?? 50));
    const ctrl = Math.max(prospect.p.ctrl ?? 50, prospect.pot.ctrl ?? 50);
    const brk = bestBreakingBall(prospect.p);
    if (kmh >= 155) {
      return origin === '高卒'
        ? pickVariant(`${key}:hsVel`, [
            `最速${kmh}キロの剛腕原石`,
            `最速${kmh}キロを誇る超高校級剛腕`,
            `ロマン溢れる${kmh}キロの怪童${armSide}`,
          ])
        : origin === '大卒'
          ? pickVariant(`${key}:uniVel`, [
              `大学球界最速${kmh}キロの剛腕`,
              `神宮を沸かせた${kmh}キロの本格派${armSide}`,
              `1年目から通用する${kmh}キロの剛球エース`,
            ])
          : pickVariant(`${key}:socVel`, [
              `即戦力${kmh}キロの剛球${armSide}`,
              `都市対抗を唸らせた${kmh}キロのパワーアーム`,
              `社会人No.1出力を誇る${kmh}キロ${armSide}`,
            ]);
    }
    if (projectedKmh >= 155 && origin === '高卒') {
      return pickVariant(`${key}:hsVelProj`, [
        `将来の${projectedKmh}キロも夢ではない剛腕原石`,
        `球速の伸びしろに期待が集まる本格派${armSide}`,
      ]);
    }
    if (brk >= 72) {
      return origin === '大卒'
        ? pickVariant(`${key}:uniBrk`, [
            '大学球界のドクターK',
            '伝家の宝刀が冴える大学奪三振王',
            '緩急自在の大学ナンバーワン技巧派',
          ])
        : origin === '社会人'
          ? pickVariant(`${key}:socBrk`, [
              '社会人屈指の魔球使い',
              '実戦を知り尽くした変化球スペシャリスト',
              '打者の芯を外す社会人ドクターK',
            ])
          : pickVariant(`${key}:hsBrk`, [
              '切れ味鋭い変化球の申し子',
              `高校生離れしたスピンの変化球${armSide}`,
              '指先の感覚が光る技巧派原石',
            ]);
    }
    if (ctrl >= 74) {
      return origin === '社会人'
        ? pickVariant(`${key}:socCtrl`, [
            '精密機械と謳われる即戦力投手',
            '四球で崩れない社会人ゲームメイカー',
            '低めへの制球が光る実戦派エース',
          ])
        : pickVariant(`${key}:stdCtrl`, [
            `針の穴を通す制球派${armSide}`,
            `コーナーを自在に突くクレバー${armSide}`,
            `抜群の安定感を誇る実戦型${armSide}`,
          ]);
    }
    return origin === '高卒'
      ? pickVariant(`${key}:hsRaw`, [
          '伸びしろ無限大の本格派原石',
          `しなやかな腕の振りが光る将来性${armSide}`,
          `素材型としてスカウト注目の長身${armSide}`,
        ])
      : origin === '大卒'
        ? pickVariant(`${key}:uniStd`, [
            'ゲームメイク光る大学エース格',
            '大崩れしない完成度の高い大学投手',
            `先発も救援もこなす大学実戦派${armSide}`,
          ])
        : pickVariant(`${key}:socStd`, [
            '実戦派の社会人タフネス腕',
            '連投も辞さない社会人ブルペン候補',
            '経験豊富な社会人オールラウンダー投手',
          ]);
  }

  const hrHighlight = findPreProValue(prePro.highlights, 'career-home-runs');
  const pw = Math.max(prospect.p.pw ?? 50, prospect.pot.pw ?? 50);
  const sp = Math.max(prospect.p.sp ?? 50, prospect.pot.sp ?? 50);
  const df = Math.max(prospect.p.df ?? 50, prospect.pot.df ?? 50);

  if (hrHighlight?.value && hrHighlight.value >= 35) {
    return origin === '高卒'
      ? pickVariant(`${key}:hsHr`, [
          `高校通算${hrHighlight.value}発のスラッガー`,
          `高校通算${hrHighlight.value}本塁打の超高校級大砲`,
          `アーチ量産・通算${hrHighlight.value}発の怪物候補`,
        ])
      : pickVariant(`${key}:hsHrLater`, [
          `高校通算${hrHighlight.value}発の実績を持つ${originArena}の大砲`,
          `高校時代から${hrHighlight.value}発を放った${originArena}のスラッガー`,
        ]);
  }
  if (pw >= 80) {
    return origin === '大卒'
      ? pickVariant(`${key}:uniPw`, [
          '大学球界屈指の和製大砲候補',
          'リーグ戦を席巻した大学ホームランアーチスト',
          '一振りで試合を決める大学4番候補',
        ])
      : origin === '社会人'
        ? pickVariant(`${key}:socPw`, [
            '社会人No.1の豪快アーチスト',
            '即中軸を狙える社会人長距離砲',
            'スタンド中段へ運ぶ社会人スラッガー',
          ])
        : pickVariant(`${key}:hsPw`, [
            '将来の4番候補・超大型長距離砲',
            '天性の飛距離を秘める大器スラッガー',
            '夢の詰まったフルスイング原石',
          ]);
  }
  if (prospect.pos === '捕手' && (df >= 72 || (prospect.p.arm ?? 50) >= 75)) {
    return pickVariant(`${key}:c`, [
      `${originArena}No.1の強肩捕手`,
      `強肩と頭脳を兼ね備える${originArena}球界の司令塔`,
      `二塁送球タイム抜群の次世代正捕手候補`,
    ]);
  }
  if (sp >= 80) {
    return pickVariant(`${key}:sp`, [
      'ダイヤモンドを駆ける超俊足スペシャリスト',
      '1塁到達タイム屈指のスピードスター候補',
      '足で流れを変える電光石火のリードオフ候補',
    ]);
  }
  if (df >= 78 && (prospect.pos === '遊撃手' || prospect.pos === '二塁手')) {
    return pickVariant(`${key}:midInf`, [
      '華麗なグラブ捌きの次世代守備職人',
      '鉄壁の二遊間を担うアマ球界の名手',
      '守備力だけで一軍切符を掴める好遊撃・二塁手',
    ]);
  }
  return origin === '高卒'
    ? pickVariant(`${key}:hsBat`, [
        '走攻守にセンス光る好素材',
        '柔らかいバット捌きが光る高卒巧打者',
        '将来性豊かなアスリート型野手',
      ])
    : origin === '大卒'
      ? pickVariant(`${key}:uniBat`, [
          '巧打と堅守が光る大学巧打者',
          'シュアな打撃が持ち味の大学ヒットメーカー',
          '三拍子揃った大卒即戦力野手',
        ])
      : pickVariant(`${key}:socBat`, [
          '開幕一軍を狙える社会人巧打者',
          '勝負強さと実戦感覚が光る社会人野手',
          '泥臭く結果を出せる社会人即戦力',
        ]);
}

/** A season long enough to be measured: 300 plate appearances, or 50 innings. */
const MEASURED_PA = 300;
const MEASURED_IP3 = 150;

/**
 * 8c: what a player's seasons back up, so a name does not claim more than the record shows.
 * NPB seasons (the season in progress included) and those in the majors; `measured` counts
 * the full seasons (at least once), and the bests are read from them alone.
 */
export interface EpithetRecord {
  measured: number;
  bestHr: number;
  bestAvg: number;
  /** The fewest walks per nine innings over a measured season; null without one. */
  bestBb9: number | null;
}

export function epithetRecord(
  player: Player,
  stats?: PlayerStats | null,
  yearlyRecords: readonly PlayerSeasonRecord[] = [],
): EpithetRecord {
  const lines: PlayerStats[] = [
    ...yearlyRecords.map((record) => record.stats),
    ...(player.mlbStats ?? []).flatMap((season) => (season.stats ? [season.stats] : [])),
    // The season in progress. Once it is filed among the yearly ones it is read twice, which
    // changes no best.
    ...(stats ? [stats] : []),
  ];
  const record: EpithetRecord = { measured: 0, bestHr: 0, bestAvg: 0, bestBb9: null };
  for (const line of lines) {
    if (line.type === 'bat' && !player.isP && line.pa >= MEASURED_PA && line.ab > 0) {
      record.measured += 1;
      record.bestHr = Math.max(record.bestHr, line.hr);
      record.bestAvg = Math.max(record.bestAvg, line.h / line.ab);
    }
    if (line.type === 'pit' && player.isP && line.ip3 >= MEASURED_IP3) {
      record.measured += 1;
      const bb9 = (line.bb * 27) / line.ip3;
      record.bestBb9 = record.bestBb9 === null ? bb9 : Math.min(record.bestBb9, bb9);
    }
  }
  return record;
}

/** The pitches' own command backs a 制球 name: B on average, and none below D. */
function pitchesCommanded(player: Player): boolean {
  const pitches = player.p.pitches ?? [];
  if (!pitches.length) return true;
  const mean = pitches.reduce((sum, pitch) => sum + pitch.ctl, 0) / pitches.length;
  return mean >= 70 && pitches.every((pitch) => pitch.ctl >= 50);
}

/** #13 & #16: Active / retired player epithet ("二つ名") including late-round sleeper ("叩き上げ") honors. */
export function buildPlayerEpithet(
  player: Player,
  stats?: PlayerStats | null,
  honorsCount = 0,
  yearlyRecords: readonly PlayerSeasonRecord[] = [],
): { epithet: string; isSleeperStar: boolean } {
  const ovr = displayOVR(player, player.isP ? undefined : player.pos);
  const isLatePick = (player.draftRound ?? 0) >= 4 || Boolean(player.signedVia?.includes('育成'));
  const isSleeperStar = isLatePick && (ovr >= 70 || honorsCount > 0);
  const key = `epithet:active:${player.id}`;

  if (isSleeperStar) {
    const roundText = player.draftRound
      ? `ドラフト${player.draftRound}位から這い上がった`
      : '下位から這い上がった';
    return {
      epithet: pickVariant(`${key}:sleeper`, [
        `${roundText}雑草魂の主軸`,
        `${roundText}叩き上げの星`,
        `${roundText}不屈のレギュラー`,
        `${roundText}努力の結晶スター`,
        `${roundText}下克上の象徴`,
      ]),
      isSleeperStar: true,
    };
  }

  if (player.isP) {
    const kmh = velocityToKmh(player.p.vel);
    const ctrl = player.p.ctrl ?? 50;
    const stam = player.p.stam ?? 50;
    if (player.role === 'クローザー' && ovr >= 72) {
      return {
        epithet: pickVariant(`${key}:cl`, [
          '最終回に君臨する絶対的守護神',
          '9回の扉を閉ざす劇場知らずのクローザー',
          '勝利のラストピースを担う剛腕守護神',
        ]),
        isSleeperStar: false,
      };
    }
    if (kmh >= 157) {
      return {
        epithet: pickVariant(`${key}:vel`, [
          `最速${kmh}キロの剛腕エンジン`,
          `唸る${kmh}キロでねじ伏せる火の玉腕`,
          `球界屈指の${kmh}キロ・パワーピッチャー`,
        ]),
        isSleeperStar: false,
      };
    }
    const record = epithetRecord(player, stats, yearlyRecords);
    // 8c: 精密機械 needs pitches that are commanded, and, once measured, few walks.
    if (
      ctrl >= 80 &&
      pitchesCommanded(player) &&
      (record.bestBb9 === null || record.bestBb9 <= 2.5)
    ) {
      return {
        epithet: pickVariant(`${key}:ctrl`, [
          'コーナーを射抜く精密機械',
          '制球芸術を極めたマウンドのマエストロ',
          '寸分の狂いもなきコマンド職人',
        ]),
        isSleeperStar: false,
      };
    }
    if (stats?.type === 'pit' && stats.hld >= 25) {
      return {
        epithet: pickVariant(`${key}:setup`, [
          '終盤を支える鉄腕セットアッパー',
          '火消しと8回を担う勝利の方程式',
          'ブルペン陣の大黒柱・タフネス救援陣',
        ]),
        isSleeperStar: false,
      };
    }
    if (stam >= 82 && player.role === '先発') {
      return {
        epithet: pickVariant(`${key}:iron`, [
          '長いイニングを喰う完投型イニングイーター',
          '無尽蔵のスタミナを誇る先発鉄腕',
        ]),
        isSleeperStar: false,
      };
    }
    return {
      epithet:
        ovr >= 75
          ? pickVariant(`${key}:ace`, [
              'ローテを牽引する大黒柱',
              'カードの頭を任される看板エース',
              '安定感抜群のゲームメイカー',
            ])
          : pickVariant(`${key}:pitStd`, [
              '実戦派のマウンド職人',
              '粘り強い投球が光る実力派投手',
              '緩急で打たせて取る仕事人',
            ]),
      isSleeperStar: false,
    };
  }

  const pw = player.p.pw ?? 50;
  const cf = ((player.p.cf ?? 50) + (player.p.cb ?? 50)) / 2;
  const sp = player.p.sp ?? 50;
  const df = player.p.df ?? 50;
  const dc = player.p.dc ?? 50;

  // 8c: the names that claim a record need one. A player without a full season yet is named
  // for what he can become; one whose seasons fall short is named for something else.
  const record = epithetRecord(player, stats, yearlyRecords);
  const unproven = record.measured === 0;
  if (pw >= 82 && cf >= 72) {
    if (record.bestHr >= 30 && record.bestAvg >= 0.29) {
      return {
        epithet: pickVariant(`${key}:3c`, [
          '球界屈指の三冠級スラッガー',
          '確実性と破壊力を兼備する怪物主砲',
          '死角なき完成度を誇る最強クリーンアップ',
        ]),
        isSleeperStar: false,
      };
    }
    if (unproven) {
      return {
        epithet: pickVariant(`${key}:3cProspect`, [
          '確実性と破壊力を併せ持つ主砲候補',
          '打撃三冠も夢ではない大器',
        ]),
        isSleeperStar: false,
      };
    }
  }
  if (pw >= 80) {
    if (record.bestHr >= 25) {
      return {
        epithet: pickVariant(`${key}:slug`, [
          '一振りで空気を変える和製大砲',
          '放物線で魅せる生粋のホームランアーチスト',
          '相手バッテリーが最も恐れる豪快主砲',
        ]),
        isSleeperStar: false,
      };
    }
    if (unproven) {
      return {
        epithet: pickVariant(`${key}:slugProspect`, [
          '球界屈指のパワーを秘めた大砲候補',
          '一発の魅力にあふれる長距離砲候補',
        ]),
        isSleeperStar: false,
      };
    }
  }
  if (cf >= 80) {
    if (record.bestAvg >= 0.29) {
      return {
        epithet: pickVariant(`${key}:hit`, [
          '広角へ打ち分ける安打製造機',
          '3割を当たり前に狙う巧打のバットマン',
          'ヒットゾーンを自在に操る天才肌ヒッター',
        ]),
        isSleeperStar: false,
      };
    }
    if (unproven) {
      return {
        epithet: pickVariant(`${key}:hitProspect`, [
          '柔らかなバット捌きが光る巧打者候補',
          '広角に打ち返す技術を備えた好打者',
        ]),
        isSleeperStar: false,
      };
    }
  }
  if (sp >= 82) {
    return {
      epithet: pickVariant(`${key}:spd`, [
        '塁上をかき回す電光石火の韋駄天',
        'ダイヤモンドを支配するスピードスター',
        '出塁すれば即得点圏の超快足ランナー',
      ]),
      isSleeperStar: false,
    };
  }
  if (player.pos === '捕手' && df >= 76) {
    return {
      epithet: pickVariant(`${key}:catcher`, [
        '投手陣を導く扇の要・フィールドの司令塔',
        '強肩と洞察力でゲームを支配する名捕手',
      ]),
      isSleeperStar: false,
    };
  }
  if (df >= 80) {
    return {
      epithet: pickVariant(`${key}:def`, [
        '鉄壁の守備範囲を誇る守備職人',
        '幾多のヒットを奪い去るゴールデングラブの使い手',
        '華麗なるグラブワークの名手',
      ]),
      isSleeperStar: false,
    };
  }
  if (dc >= 80) {
    return {
      epithet: pickVariant(`${key}:eye`, [
        '抜群の選球眼を誇る出塁マシーン',
        'ボール球に手を出さない職人肌のチャンスメーカー',
      ]),
      isSleeperStar: false,
    };
  }
  return {
    epithet:
      ovr >= 74
        ? pickVariant(`${key}:starBat`, [
            '攻守の要を担う主力野手',
            '打線の軸として頼れる看板レギュラー',
            '試合を決める勝負強さを持つ中核打者',
          ])
        : pickVariant(`${key}:roleBat`, [
            'いぶし銀の働きを見せるバイプレーヤー',
            '堅実な仕事ぶりが光る実戦派野手',
            'ベンチに欠かせない献身的プレーヤー',
          ]),
    isSleeperStar: false,
  };
}

/** #14: Natural biographical Amateur Lore prose built from `PreProHistory`. */
export function formatNaturalAmateurLore(player: Player): string {
  const prePro = player.preProHistory ?? createPreProHistory(player, { entryYear: 0 });
  const key = `amateur:${player.id}`;
  const texts = prePro.highlights.map((h) => h.text);
  const joined = texts.length ? texts.join('、') : `${prePro.origin}球界で着実に実力を磨いた`;

  if (prePro.origin === '高卒') {
    const tourney = findPreProValue(prePro.highlights, 'national-tournament');
    const hrs = findPreProValue(prePro.highlights, 'career-home-runs');
    const captain = findPreProValue(prePro.highlights, 'captain');
    if (tourney && hrs) {
      return `${tourney.competition ?? '全国大会'}で${tourney.result ?? '活躍'}を果たし、高校通算${hrs.value}本塁打を記録${captain ? '。主将としてもチームを牽引した' : ''}世代屈指の注目株。`;
    }
    return pickTemplate(
      `${key}:hs`,
      [
        `高校時代は{joined}。粗削りながらプロのスカウト陣が早くから熱視線を送ってきた逸材だ。`,
        `18歳にして高い身体能力を備え、{joined}という実績を引っ提げてプロの世界へ飛び込む。`,
        `地方大会から強烈なインパクトを残し、{joined}。将来の主力候補として大きな夢を抱かせる高卒ルーキー。`,
        `まだ体つきに伸びしろを残しながらも{joined}。プロの鍛錬でどこまで大化けするか楽しみな原石だ。`,
      ],
      { joined },
    );
  }

  if (prePro.origin === '大卒') {
    const japan = findPreProValue(prePro.highlights, 'national-team');
    const b9 = findPreProValue(prePro.highlights, 'university-award');
    if (japan || b9) {
      return `大学4年間で大きく飛躍し、${b9 ? 'リーグ戦ベストナイン受賞' : '主力として活躍'}${japan ? '、さらに大学日本代表にも選出された' : ''}エリート街道の即戦力候補。`;
    }
    return pickTemplate(
      `${key}:uni`,
      [
        `大学球界の厳しいリーグ戦を通じて実戦力を磨き上げ、{joined}。プロ1年目から一軍戦力として計算できる完成度を持つ。`,
        `4年間の鍛錬で心技体が大きく成長し、{joined}。高い野球IQと安定感を兼ね備えた大卒プレーヤーだ。`,
        `春・秋の大学リーグ戦で着実に結果を積み重ね、{joined}。即戦力としての再現性の高さが光る。`,
      ],
      { joined },
    );
  }

  // 社会人
  return pickTemplate(
    `${key}:soc`,
    [
      `社会人野球のトーナメントを勝ち抜く中で勝負強さを研ぎ澄まし、{joined}。豊富な実戦経験と落ち着きを兼ね備える即戦力だ。`,
      `一発勝負の都市対抗・日本選手権で鍛え抜かれ、{joined}。1年目からプロの厳しい場面を任せられる頼もしさがある。`,
      `企業チームの主力として厳しい競争を勝ち抜き、{joined}。心身ともにタフな社会人出身の仕事人だ。`,
    ],
    { joined },
  );
}

/**
 * #12: 3-line Scout Evaluation Report (Strength / Challenge / Future Projection). Given the
 * club's scouting view, its numbers are the club's estimates (推定OVR, 推定潜在, the scouted
 * control), the same the prospect card shows; a prospect's true ratings are first shown in
 * the ドラフト答え合わせ. The radar gun's velocity is public and stays as measured.
 */
export function buildProspectScoutReport(
  prospect: Player,
  view?: Pick<ClubProspectScoutView, 'estimatedOvr' | 'estimatedPotOvr' | 'abilityEstimates'>,
): ScoutEvaluationReport {
  const epithet = buildProspectEpithet(prospect);
  const amateurBiography = formatNaturalAmateurLore(prospect);
  const curOvr =
    view?.estimatedOvr ?? displayOVR(prospect, prospect.isP ? undefined : prospect.pos);
  const ceilOvr = view?.estimatedPotOvr ?? playerCeilingOVR(prospect);
  const curLabel = view ? '推定OVR' : '現在OVR';
  const ceilLabel = view ? '推定潜在' : '将来上限目安';
  const scouted = (abilityKey: string, actual: number) =>
    view?.abilityEstimates.find((item) => item.key === abilityKey)?.estimated ?? actual;
  const key = `scout:${prospect.id}`;

  if (prospect.isP) {
    const kmh = velocityToKmh(prospect.p.vel);
    const potKmh = velocityToKmh(prospect.pot.vel ?? prospect.p.vel);
    const ctrl = scouted('ctrl', prospect.p.ctrl ?? 50);
    const stam = prospect.p.stam ?? 50;
    const brk = bestBreakingBall(prospect.p);

    const strengthLine =
      kmh >= 150 || potKmh >= 154
        ? pickVariant(`${key}:pStrVel`, [
            `最速${kmh}キロ（将来予測${potKmh}キロ台）の力強いストレートが最大の武器。打者の手元で伸びる球質は一級品。`,
            `スピン量の多い最速${kmh}キロの直球が唸りを上げる（上限${potKmh}キロ級）。力で空振りを奪える本格派の器だ。`,
            `リリースポイントが高く角度のある${kmh}キロ直球が魅力。出力が上がれば${potKmh}キロ台に到達するエンジンを持つ。`,
          ])
        : brk >= 68
          ? pickVariant(`${key}:pStrBrk`, [
              `完成度の高い変化球コンビネーションが光り、カウント球でも勝負球でも空振りを奪える投球術を備える。`,
              `直球と同じ腕の振りから鋭く曲がり落ちる変化球が最大の武器。打者のタイミングを外すセンスに優れる。`,
            ])
          : pickVariant(`${key}:pStrCtrl`, [
              `大崩れしない制球力（現${ctrl}）と丁寧なコーナーワークが持ち味で、実戦でのゲームメイク能力が高い。`,
              `内外角へ投げ分けるコマンド力（現${ctrl}）が秀逸。走者を背負っても落ち着いてゴロを打たせられる実戦派だ。`,
            ]);

    const challengeLine =
      ctrl < 52
        ? pickVariant(`${key}:pChalCtrl`, [
            `指にかかった時の球威は抜群だが制球にばらつきがあり、四球から崩れないフォーム固めがプロの課題。`,
            `出力優先になるとリリースが浮く傾向があるため、下半身の粘りと再現性の向上が一軍定着への鍵となる。`,
          ])
        : stam < 55 && prospect.role === '先発'
          ? pickVariant(`${key}:pChalStam`, [
              `長いイニングを投げ抜くスタミナ面に伸びしろを残しており、プロのローテ体力づくりが鍵となる。`,
              `中盤以降の球威維持がテーマ。走り込みと体幹強化で100球前後を投げ切る土台を作りたい。`,
            ])
          : pickVariant(`${key}:pChalStd`, [
              `一軍の強打者に対して甘く入った変化球を痛打されないよう、決め球の精度をもう一段引き上げたい。`,
              `左打者・右打者双方のインコースを厳しく突くもう1球種が加われば、投球の幅が一気に広がる。`,
            ]);

    const projectionLine =
      ceilOvr >= 78
        ? pickVariant(`${key}:pProjAce`, [
            `順調に育てば球団の開幕投手を張れるエース器（${curLabel} ${curOvr} → ${ceilLabel} ${ceilOvr}）。`,
            `将来はタイトル争いの常連となる大黒柱候補（${curLabel} ${curOvr} → ${ceilLabel} ${ceilOvr}）。1位指名の価値十分だ。`,
          ])
        : prospect.role === '先発'
          ? pickVariant(`${key}:pProjSp`, [
              `2〜3年後には先発ローテーションの一角として二桁勝利を計算できる好素材（${ceilLabel} ${ceilOvr}）。`,
              `実戦経験を積めば年間を通してローテを守れる安定型スターターへ育つ見込み（${ceilLabel} ${ceilOvr}）。`,
            ])
          : pickVariant(`${key}:pProjRp`, [
              `早期から一軍ブルペンの勝ちパターン・火消し役としてフル回転が期待できる（${ceilLabel} ${ceilOvr}）。`,
              `短いイニングで出力を全開にできる適性があり、将来のセットアッパー・抑え候補（${ceilLabel} ${ceilOvr}）。`,
            ]);

    return { epithet, strengthLine, challengeLine, projectionLine, amateurBiography };
  }

  const pw = prospect.p.pw ?? 50;
  const potPw = prospect.pot.pw ?? pw;
  const contact = scouted('meet', Math.round(((prospect.p.cf ?? 50) + (prospect.p.cb ?? 50)) / 2));
  const sp = scouted('sp', prospect.p.sp ?? 50);
  const df = scouted('df', prospect.p.df ?? 50);

  const strengthLine =
    potPw >= 78
      ? pickVariant(`${key}:bStrPw`, [
          `芯で捉えた時の打球速度と飛距離は天性のものがあり、将来は中軸で25〜30本塁打を狙える長打力を秘める。`,
          `リストが強く逆方向へもスタンドインできる希少なパワーヒッター候補。一振りで球場の空気を変える魅力がある。`,
          `アマチュア離れしたスイングスピードを誇り、将来のクリーンアップ候補としてこれ以上ない長打ポテンシャルを持つ。`,
        ])
      : contact >= 64
        ? pickVariant(`${key}:bStrCon`, [
            `直球・変化球ともにバットコントロールが柔らかく、広角へ打ち分けられるミートセンスが際立つ。`,
            `ボールを長く呼び込んで逆方向へ弾き返す技術が秀逸。プロの速球にも早期に対応できる好打者だ。`,
          ])
        : sp >= 74 || df >= 72
          ? pickVariant(`${key}:bStrSpd`, [
              `一歩目の速い守備範囲とベースランニングのスピードが魅力で、守備・走塁から即座に一軍で計算できる。`,
              `俊足と強肩を生かしたダイナミックなプレーが光る。終盤の代走・守備固めからレギュラーを狙える機動力型。`,
            ])
          : pickVariant(`${key}:bStrBal`, [
              `走攻守に大きな穴がなく、試合状況に応じたチームバッティングができる野球脳の高さが光る。`,
              `基礎技術がしっかり身についたバランス型野手。実戦での対応力が高く大崩れしないタイプだ。`,
            ]);

  const challengeLine =
    (prospect.p.cb ?? 50) < 52
      ? pickVariant(`${key}:bChalCb`, [
          `プロのキレ味鋭い変化球への対応が最大の壁。二軍でしっかり選球眼と変化球打ちを磨きたい。`,
          `低めに落ちるボールへの見極めに課題を残す。実戦打席を重ねてストライクゾーンを整理したい。`,
        ])
      : df < 52
        ? pickVariant(`${key}:bChalDf`, [
            `打撃のスケールは申し分ない一方、スローイングと守備位置の安定感にはまだ鍛錬が必要。`,
            `フットワークと送球の正確性をキャンプで徹底的に鍛え、守れるポジションを確立したい。`,
          ])
        : pickVariant(`${key}:batChal`, [
            '木製バットでの内角厳しい攻めに対する捌きと、年間戦うフィジカル強化が飛躍のカギ。',
            'トップの位置を安定させ、好不調の波を小さくできれば一気にレギュラー争いに食い込める。',
            '一軍レベルの150キロ超の直球に振り負けない体幹づくりが、次のステージへのテーマとなる。',
          ]);

  const projectionLine =
    ceilOvr >= 78
      ? pickVariant(`${key}:bProjStar`, [
          `将来はチームの顔となる看板クリーンアップ・ゴールデンルーキー候補（${curLabel} ${curOvr} → ${ceilLabel} ${ceilOvr}）。`,
          `オールスター常連・主要タイトル争いを狙えるスター候補生（${curLabel} ${curOvr} → ${ceilLabel} ${ceilOvr}）。`,
        ])
      : ceilOvr >= 68
        ? pickVariant(`${key}:bProjReg`, [
            `経験を積めば不動のレギュラーとして長年スタメンを支える中核選手になれる器（${ceilLabel} ${ceilOvr}）。`,
            `攻守の軸として20代中盤から全盛期を迎える好素材（${curLabel} ${curOvr} → ${ceilLabel} ${ceilOvr}）。`,
          ])
        : pickVariant(`${key}:bProjDepth`, [
            `貴重な一軍戦力・ユーティリティとして選手層を厚くする堅実な指名候補（${ceilLabel} ${ceilOvr}）。`,
            `役割を明確にして磨けばバイプレーヤーとして長く一軍に貢献できる存在（${ceilLabel} ${ceilOvr}）。`,
          ]);

  return { epithet, strengthLine, challengeLine, projectionLine, amateurBiography };
}

/** #15: Contested Round 1 lottery drama & "外れ1位" strategy-pivot commentary. */
export function describeDraftLotteryDrama(input: {
  year: number;
  prospectName: string;
  bidderKeys: readonly TeamKey[];
  winnerKey: TeamKey;
  wave: number;
}): string {
  const count = input.bidderKeys.length;
  const clubs = input.bidderKeys.map((k) => TINFO[k].press).join('・');
  const winner = TINFO[input.winnerKey].n;
  const key = `lottery:${input.year}:${input.wave}:${input.prospectName}`;

  if (count >= 4) {
    return pickTemplate(
      `${key}:mega`,
      [
        `会場がどよめいた！目玉・{prospect}に{clubs}の計{count}球団が1位入札で激突！緊迫の抽選箱から交渉権確定の封筒を引き当てたのは{winner}、会場にガッツポーズが弾けた！`,
        `まさにドラフト会議のハイライト！{count}球団競合（{clubs}）の超激戦となった{prospect}の抽選は、{winner}が強運を発揮して見事交渉権を獲得！`,
        `司会者の読み上げが終わらない——{prospect}になんと{count}球団（{clubs}）が集中！確率の壁を突き破り、黄金の当たりクジを高々と掲げたのは{winner}だ！`,
        `フラッシュが一斉に焚かれる{count}球団競合（{clubs}）の大抽選会！{prospect}の交渉権を引き当てた{winner}テーブルに歓喜の拍手が沸き起こった！`,
      ],
      { prospect: input.prospectName, clubs, count, winner },
    );
  }

  return pickTemplate(
    `${key}:std`,
    [
      `1位入札で{clubs}の{count}球団が{prospect}に重複指名！運命のクジ引きの末、{winner}が交渉権を引き当てた。`,
      `静まり返る会場で封筒が開かれ、「交渉権確定」の印を手にしたのは{winner}！競合{count}球団（{clubs}）の争奪戦を制して{prospect}を射止めた。`,
      `{prospect}を巡り{clubs}の{count}球団が火花を散らす抽選へ！祈るような視線が集まる中、{winner}が見事に当たりクジを引き寄せた！`,
      `重複{count}球団（{clubs}）による緊張の抽選箱。引き当てた{winner}の代表者が笑顔で右拳を突き上げ、{prospect}との交渉権を手中に収めた！`,
    ],
    { prospect: input.prospectName, clubs, count, winner },
  );
}

/** #15: Waiver / consolation 1st-round ("外れ1位") pivot commentary (every template includes '外れ1位'). */
export function describeDraftWaiverPivot(input: {
  year: number;
  teamKey: TeamKey;
  lostProspectName: string;
  pickedProspect: Player;
}): string {
  const club = TINFO[input.teamKey].press;
  const picked = input.pickedProspect.name;
  const roleLabel = input.pickedProspect.isP
    ? (input.pickedProspect.role ?? '投手')
    : (input.pickedProspect.pos ?? '野手');
  const key = `waiver:${input.year}:${input.teamKey}:${picked}`;

  return pickTemplate(
    key,
    [
      `{club}は{lost}の抽選を外した直後、スカウト陣と素早く協議して{role}・{picked}へ外れ1位入札を切り替え、手堅く戦力確保に成功した。`,
      `クジを外した{club}テーブルだが事前に用意していたプランBを即断！外れ1位で実力派の{role}・{picked}を指名し、編成の穴をきっちり埋めた。`,
      `{lost}を逃した{club}は気持ちを切り替えて外れ1位入札へ。高く評価していた{role}・{picked}の交渉権を確保し、納得の表情を見せた。`,
      `過去にも数々の名選手を生んできた「外れ1位」のドラマ。{lost}抽選敗退の{club}は、次世代の柱候補・{picked}（{role}）を迷わず指名した。`,
    ],
    { club, lost: input.lostProspectName, role: roleLabel, picked },
  );
}

/** #35: Position conversion & multi-position utility adaptation story. */
export function describeConversionStory(player: Player): string | null {
  if (player.isP) return null;
  const key = `conv:${player.id}`;
  const multi = (player.positions ?? []).filter(
    (entry) => entry.pos !== player.pos && entry.apt >= 72,
  );
  if (player.conversionTarget) {
    const target = player.conversionTarget.pos;
    const curApt = aptitudeFor(player, target);
    return pickTemplate(
      `${key}:target`,
      [
        `出場機会の拡大とチーム編成の要請に応え、{age}歳から{target}へのコンバート練習に挑戦中（現在の{target}適性 {apt}）。新天地での定位置奪取を狙う。`,
        `打力を最大限に活かすため{age}歳より{target}へのコンバートを敢行（現在適性 {apt}）。連日の特守で新しい景色を切り拓いている。`,
        `チーム事情と自身の飛躍を見据え、{age}歳から{target}コンバートに取り組む（適性 {apt}）。慣れない動きも吸収しながらスタメン定着を目指す。`,
      ],
      { age: player.conversionTarget.startedAge, target, apt: curApt },
    );
  }
  if (multi.length >= 2) {
    const subList = multi.map((m) => m.pos).join('・');
    return pickTemplate(
      `${key}:multi2`,
      [
        `本職の{pos}のみならず{subList}も高水準にこなす万能ユーティリティ。故障者や休養日が出た際にベンチの采配を助ける頼もしい存在だ。`,
        `複数のグラブを遠征バッグに忍ばせ、{pos}から{subList}まで自在に守るスーパーサブ。編成上の価値は計り知れない。`,
      ],
      { pos: player.pos ?? '内野', subList },
    );
  }
  if (multi.length === 1) {
    return pickTemplate(
      `${key}:multi1`,
      [
        `{pos}に加えて{sub}も守れる複数ポジション適性を持ち、起用の幅を広げている。`,
        `本職の{pos}だけでなく{sub}での出場にも対応でき、試合終盤のシート変更でも重宝される。`,
      ],
      { pos: player.pos ?? '本職', sub: multi[0]!.pos },
    );
  }
  return null;
}

/** #17 (& #16, #35): Commercial Player Directory style 3-4 sentence scouting/stat blurb ("選手名鑑寸評"). */
export function buildPlayerDirectoryBlurb(
  player: Player,
  currentStats?: PlayerStats | null,
  yearlyRecords?: readonly PlayerSeasonRecord[],
  honorsCount = 0,
): string {
  const { epithet, isSleeperStar } = buildPlayerEpithet(
    player,
    currentStats,
    honorsCount,
    yearlyRecords,
  );
  const ovr = displayOVR(player, player.isP ? undefined : player.pos);
  const key = `dir:${player.id}:${player.age}:${ovr}`;

  const lastSeason = yearlyRecords?.length ? yearlyRecords[yearlyRecords.length - 1] : null;
  const sleeperSentence = isSleeperStar
    ? `下位指名から弛まぬ努力でレギュラー格へと駆け上がった叩き上げの象徴でもある。`
    : '';

  if (player.isP) {
    const kmh = velocityToKmh(player.p.vel);
    const pitches = (player.p.pitches ?? [])
      .filter((p) => p.type !== '直球')
      .sort((a, b) => b.shr - a.shr)
      .slice(0, 2)
      .map((p) => p.type);
    const pitchText = pitches.length ? `と切れ味鋭い${pitches.join('・')}` : '';

    let statText = '';
    const refStats =
      currentStats?.type === 'pit' && currentStats.g > 0
        ? currentStats
        : lastSeason?.stats.type === 'pit'
          ? lastSeason.stats
          : null;
    const statLabel =
      currentStats?.type === 'pit' && currentStats.g > 0 ? '今季はここまで' : '昨季は';
    if (refStats && refStats.g > 0) {
      const era = refStats.ip3 > 0 ? ((refStats.er * 27) / refStats.ip3).toFixed(2) : '-.--';
      statText = `${statLabel}${refStats.g}試合に登板し${refStats.w}勝${refStats.l}敗${refStats.sv > 0 ? `・${refStats.sv}S` : ''}${refStats.hld > 0 ? `・${refStats.hld}H` : ''}、防御率${era}をマーク。`;
    } else if (player.rookieSeason) {
      statText = `ルーキーイヤーの今季はプロの球威と配球を吸収し、一軍初勝利・初登板を目指す。`;
    }

    const outlook =
      player.age <= 23
        ? pickVariant(`${key}:pOutY`, [
            'さらなる球速と変化球の精度向上が楽しみな若武者だ。',
            '一軍の修羅場をくぐるたびに逞しさを増す次代のエース候補。',
          ])
        : player.age >= 33
          ? pickVariant(`${key}:pOutV`, [
              '熟練の投球術とマウンド度胸で若い投手陣の手本となるベテラン。',
              '打者の呼吸を外す老獪な配球は健在で、ここ一番で頼りになる歴戦の腕だ。',
            ])
          : pickVariant(`${key}:pOutM`, [
              '心技体が充実期を迎え、首脳陣からの信頼も厚い。',
              '脂の乗った全盛期にあり、投手陣の屋台骨としてフル回転が期待される。',
            ]);

    return pickTemplate(
      `${key}:pit`,
      [
        `「{epithet}」と評される{age}歳の{role}。最速{kmh}キロの直球{pitchText}を武器に打者を翻弄する。{statText}{sleeperSentence}{outlook}`,
        `最速{kmh}キロのストレート{pitchText}を操る{role}（{epithet}）。{statText}{sleeperSentence}{outlook}`,
        `{age}歳を迎えた「{epithet}」。唸る{kmh}キロ直球{pitchText}のコンビネーションが光る{role}だ。{statText}{sleeperSentence}{outlook}`,
        `マウンドでの存在感が際立つ{role}・{age}歳（異名は「{epithet}」）。{kmh}キロの速球{pitchText}を軸に勝負する。{statText}{sleeperSentence}{outlook}`,
      ],
      {
        epithet,
        age: player.age,
        role: player.role ?? '投手',
        kmh,
        pitchText,
        statText,
        sleeperSentence,
        outlook,
      },
    );
  }

  const pw = player.p.pw ?? 50;
  const sp = player.p.sp ?? 50;
  const df = player.p.df ?? 50;
  const measured = epithetRecord(player, currentStats, yearlyRecords);
  const styleDesc =
    pw >= 76
      ? measured.bestHr >= 20
        ? '豪快なフルスイングからアーチを量産する長打力'
        : '豪快なフルスイングから放つ長打力'
      : sp >= 76
        ? 'ダイヤモンドを駆け抜ける俊足と広い守備範囲'
        : df >= 76
          ? '堅実無比なグラブ捌きと強肩'
          : '状況に応じた巧みなバットコントロール';

  const refBat =
    currentStats?.type === 'bat' && currentStats.pa > 0
      ? currentStats
      : lastSeason?.stats.type === 'bat'
        ? lastSeason.stats
        : null;
  const statLabel = currentStats?.type === 'bat' && currentStats.pa > 0 ? '今季は' : '前年は';
  let statText = '';
  if (refBat && refBat.ab > 0) {
    const avg = (refBat.h / refBat.ab).toFixed(3).replace(/^0/, '');
    statText = `${statLabel}${refBat.g}試合で打率${avg}、${refBat.hr}本塁打、${refBat.rbi}打点${refBat.sb >= 10 ? `、${refBat.sb}盗塁` : ''}を記録。`;
  } else if (player.rookieSeason) {
    statText = `プロ1年目の今季はまず実戦経験を積み、一軍定着への足掛かりを築きたい。`;
  }

  const conv = describeConversionStory(player);
  const tail =
    conv ??
    (player.age <= 23
      ? pickVariant(`${key}:bOutY`, [
          '実戦を重ねるごとに打撃の確実性が増しており、次世代の主軸として期待がかかる。',
          '思い切りの良いプレーが魅力で、近い将来のレギュラー筆頭候補だ。',
        ])
      : player.age >= 33
        ? pickVariant(`${key}:bOutV`, [
            '勝負どころでの集中力と経験値は健在で、ベンチに欠かせない精神的支柱だ。',
            '1打席の重みを知る熟練の仕事ぶりで、若い打線を引き締める。',
          ])
        : pickVariant(`${key}:bOutM`, [
            '働き盛りの年齢を迎え、さらなるキャリアハイ更新を狙う。',
            '攻守ともに計算できる中核選手として、優勝争いの鍵を握る存在だ。',
          ]));

  return pickTemplate(
    `${key}:bat`,
    [
      `「{epithet}」の異名を持つ{age}歳の{pos}。{styleDesc}が持ち味だ。{statText}{sleeperSentence}{tail}`,
      `{styleDesc}でファンを魅了する{age}歳の{pos}（{epithet}）。{statText}{sleeperSentence}{tail}`,
      `チームに欠かせない{age}歳の{pos}にして「{epithet}」。武器は{styleDesc}。{statText}{sleeperSentence}{tail}`,
    ],
    {
      epithet,
      age: player.age,
      pos: player.pos ?? '野手',
      styleDesc,
      statText,
      sleeperSentence,
      tail,
    },
  );
}

/** #18: Sabermetrics diagnostic text (FIP vs ERA gap, wRC+/ISO/BB discipline, UZR, WAR tier). */
export function buildSabermetricsDiagnostic(
  player: Player,
  stats?: PlayerStats | null,
): string | null {
  if (!stats) return null;
  const key = `saber:${player.id}`;

  if (stats.type === 'pit') {
    const ps: PitcherStats = stats;
    if (ps.ip3 < 15) return null;
    const ip = ps.ip3 / 3;
    const era = (ps.er * 27) / ps.ip3;
    const fipVal = fip(ps) ?? era;
    const kbb = kMinusBbPct(ps) ?? 0;
    const war = pitcherWar(ps);
    const gap = era - fipVal;

    const warTier =
      war >= 4.0
        ? `WAR ${formatWar(war)}は沢村賞・エース級の圧倒的貢献度。`
        : war >= 2.0
          ? `WAR ${formatWar(war)}でローテ・ブルペンの中核として確かな勝ち星を上積みしている。`
          : war >= 0.8
            ? `WAR ${formatWar(war)}と一軍戦力として手堅く計算できる水準。`
            : `WAR ${formatWar(war)}にとどまっており、被本塁打・四球の抑制が課題だ。`;

    const fipNote =
      gap >= 0.65
        ? pickVariant(`${key}:pUnlucky`, [
            `防御率${era.toFixed(2)}に対してFIPは${fipVal.toFixed(2)}と優秀で、不運な被安打が多く本来の投球内容は数字以上に高い（今後の良化に期待）。`,
            `見かけの防御率${era.toFixed(2)}よりもFIP ${fipVal.toFixed(2)}が大幅に良く、奪三振と制球の基礎指標は良好。揺り戻しでの成績向上が見込める。`,
          ])
        : gap <= -0.65
          ? pickVariant(`${key}:pLucky`, [
              `防御率${era.toFixed(2)}は好調だがFIP ${fipVal.toFixed(2)}との乖離があり、バックの好守や粘りに助けられている面もある。`,
              `防御率${era.toFixed(2)}と好結果を残す一方、FIPは${fipVal.toFixed(2)}。要所の粘り強さが光るが、K-BB%の改善でさらに盤石になる。`,
            ])
          : `防御率${era.toFixed(2)}・FIP ${fipVal.toFixed(2)}と実力通りの安定した投球指標（K-BB% ${kbb.toFixed(1)}% / ${ip.toFixed(1)}回）。`;

    return `${fipNote}${warTier}`;
  }

  const bs: BatterStats = stats;
  if (bs.pa < 25 || bs.ab <= 0) return null;
  const ctx = fieldingContextFromPlayer(player);
  const avg = bs.h / bs.ab;
  const wrc = wrcPlus(bs) ?? 100;
  const wobaVal = woba(bs) ?? 0.315;
  const iso = isolatedPower(bs) ?? 0;
  const uzrVal = uzr(bs, ctx);
  const war = batterWar(bs, ctx);

  const offNote =
    avg < 0.255 && wrc >= 115
      ? pickVariant(`${key}:bMoneyball`, [
          `打率${avg.toFixed(3).replace(/^0/, '')}は控えめながら、四球選びと長打（ISO ${iso.toFixed(3).replace(/^0/, '')}）によってwRC+ ${wrc}・wOBA ${wobaVal.toFixed(3).replace(/^0/, '')}を記録する「セイバー好みの高効率打者」。`,
          `表面上の打率${avg.toFixed(3).replace(/^0/, '')}以上に、選球眼と純長打率（ISO ${iso.toFixed(3).replace(/^0/, '')}）でwRC+ ${wrc}を叩き出す「セイバー好みの高効率打者」だ。`,
        ])
      : wrc >= 135
        ? pickVariant(`${key}:bElite`, [
            `wRC+ ${wrc}（リーグ平均を${wrc - 100}%上回る創出得点力）と傑出した打撃生産性を誇り、打線の得点源として機能している。`,
            `wOBA ${wobaVal.toFixed(3).replace(/^0/, '')}・wRC+ ${wrc}はリーグトップクラスの破壊力。1打席あたりの得点期待値が極めて高い。`,
          ])
        : wrc >= 100
          ? `wRC+ ${wrc}・ISO ${iso.toFixed(3).replace(/^0/, '')}と平均以上の打撃水準を維持。`
          : `wRC+ ${wrc}と打撃面では苦戦しており、出塁率または長打の底上げが欲しい。`;

  const defNote = ctx.isDH
    ? '指名打者起用中心のため打撃でのさらなる上積みが求められる。'
    : uzrVal >= 5.0
      ? `守備指標UZRは${formatSignedRuns(uzrVal)}とゴールデングラブ級の失点阻止力を発揮し、総合WAR ${formatWar(war)}を強く押し上げている。`
      : uzrVal <= -4.0
        ? `守備UZR ${formatSignedRuns(uzrVal)}が足を引っ張っており（総合WAR ${formatWar(war)}）、起用ポジションの最適化も一案だ。`
        : `守備UZR ${formatSignedRuns(uzrVal)}を含めた総合WARは${formatWar(war)}。`;

  return `${offNote}${defNote}`;
}

/** #19: Retirement speech & career farewell story. 8b: told from the player's own path:
 * the clubs played for in order, how the player came in (draft, from abroad, or not known)
 * and the seasons in MLB, so a player from abroad is not 生え抜き and only a draftee
 * remembers the day of the draft. */
export function buildRetirementSpeech(input: {
  playerId: string;
  playerName: string;
  isPitcher: boolean;
  seasons: number;
  clubs: readonly TeamKey[];
  honorsCount: number;
  careerHeadlineStat?: string;
  /** How the player came into NPB (careerPath); a draftee when not given. */
  entry?: 'draft' | 'foreign' | 'unknown';
  /** Seasons in MLB, majors and minors alike. */
  mlbSeasons?: number;
}): { narrative: string; quote: string } {
  const key = `retire:${input.playerId}`;
  const entry = input.entry ?? 'draft';
  const mlbSeasons = Math.max(0, input.mlbSeasons ?? 0);
  const isOneClub = input.clubs.length <= 1;
  const mainClub = input.clubs[0] ? TINFO[input.clubs[0]].n : '球団';
  const clubList = input.clubs.map((c) => TINFO[c].press).join('・');
  const seasonsCount = Math.max(1, input.seasons);
  const statNote = input.careerHeadlineStat ? `（${input.careerHeadlineStat}）` : '';
  const values = {
    mainClub,
    clubList,
    clubCount: input.clubs.length,
    seasons: seasonsCount,
    mlbSeasons,
    statNote,
  };

  const narrative =
    mlbSeasons > 0
      ? pickTemplate(
          `${key}:mlbNar`,
          isOneClub
            ? [
                `{mainClub}で{seasons}年、海を渡ってメジャーで{mlbSeasons}年。日米で戦い抜いた{statNote}野球人生に、古巣のユニフォームで幕を下ろす。`,
                `メジャーでの{mlbSeasons}年をはさみ、{mainClub}で通算{seasons}年{statNote}。海の向こうで磨いた経験を後輩に伝え続けた功労者がユニフォームを脱ぐ。`,
              ]
            : [
                `{clubList}の{clubCount}球団で{seasons}年、メジャーで{mlbSeasons}年{statNote}。日米を渡り歩いた野球人生が幕を閉じる。`,
                `NPBで{clubCount}球団・{seasons}年、メジャーで{mlbSeasons}年を戦った{statNote}歴戦のプレーヤーがユニフォームを脱ぐ。`,
              ],
          values,
        )
      : isOneClub
        ? pickTemplate(
            `${key}:oneClubNar`,
            entry === 'foreign'
              ? [
                  `来日から{mainClub}ひと筋{seasons}年{statNote}。異国の地で居場所を築き、ファンに愛された助っ人が日本でのキャリアに別れを告げる。`,
                  `海を渡って{mainClub}に加わってから{seasons}年{statNote}。助っ人の枠を超えてチームの顔となった功労者がユニフォームを脱ぐ。`,
                ]
              : [
                  `{mainClub}一筋{seasons}年。良い時も苦しい時も同じユニフォームで戦い抜き{statNote}、惜しまれながら現役生活に幕を下ろすフランチャイズプレイヤー。`,
                  `入団から引退まで{mainClub}一筋{seasons}年を貫いた生え抜きの象徴{statNote}。ファンの記憶に深く刻まれた背番号がグラウンドに別れを告げる。`,
                  `{mainClub}一筋{seasons}年の誇りを胸にユニフォームを脱ぐ功労者{statNote}。黄金期も再建期もチームを支え続けた姿勢が称えられる。`,
                ],
            values,
          )
        : pickTemplate(
            `${key}:multiNar`,
            [
              `{clubList}の{clubCount}球団を渡り歩き、計{seasons}シーズンにわたりプロの厳しい世界で居場所を切り拓き続けた歴戦のプレーヤー{statNote}。`,
              `{clubList}（計{clubCount}球団・{seasons}年）でそれぞれ確かな足跡を残した仕事人{statNote}。必要とされる場所で輝き続けた野球人生が幕を閉じる。`,
            ],
            values,
          );

  const legend = input.honorsCount >= 3 || input.seasons >= 15;
  const quote = legend
    ? pickVariant(`${key}:legend`, [
        '「素晴らしい監督、仲間、そしてどんな時も背中を押してくれたファンの声援のおかげで、ここまで長い野球人生を歩めました。悔いは一つもありません。本当にありがとうございました！」',
        '「ボロボロになるまで大好きな野球をやり切ることができました。満員のスタンドから見た景色は一生の宝物です。」',
        '「若い頃はがむしゃらに、ベテランになってからは1球の重みを噛みしめてプレーしてきました。最高のプロ野球人生でした！」',
        '「たくさんの歓喜と悔し涙をこのグラウンドで経験させてもらいました。これからはスタンドから後輩たちの夢を応援します！」',
      ])
    : mlbSeasons > 0
      ? pickVariant(`${key}:mlb`, [
          '「海の向こうで挑戦させてもらい、また日本でプレーできたことに感謝しています。メジャーで学んだことを、これからは若い選手たちに伝えていきたいです。」',
          '「日米どちらのマウンドでも、どちらの打席でも、送り出してくれたファンの皆さんの声援が支えでした。本当にありがとうございました。」',
        ])
      : entry === 'foreign'
        ? pickVariant(`${key}:foreign`, [
            '「言葉も文化も違う国で、チームメイトとファンの皆さんが家族のように迎えてくれました。日本で野球ができたことは私の誇りです。ありがとう！」',
            '「来日したときは、こんなに長くプレーできるとは思っていませんでした。応援してくれた日本のファンの皆さんを、ずっと忘れません。」',
          ])
        : isOneClub
          ? pickVariant(
              `${key}:oneclub`,
              entry === 'draft'
                ? [
                    '「この球団に拾ってもらい、このユニフォームのまま引退できることを誇りに思います。温かいご声援に心から感謝しています。」',
                    '「一軍のマウンド・打席に立つ喜びを教えてくれたこのチームが大好きでした。次の世代の選手たちに夢を託します。」',
                    '「ドラフトで指名された日から今日まで、ずっとこの球団のファン皆さんの声援が私の支えでした。本当に幸せでした！」',
                  ]
                : [
                    '「この球団に拾ってもらい、このユニフォームのまま引退できることを誇りに思います。温かいご声援に心から感謝しています。」',
                    '「一軍のマウンド・打席に立つ喜びを教えてくれたこのチームが大好きでした。次の世代の選手たちに夢を託します。」',
                  ],
            )
          : pickVariant(`${key}:journey`, [
              '「いくつもの球団でご縁をいただき、それぞれの土地で熱い応援をもらえた幸せな現役生活でした。すべての出会いに感謝します。」',
              '「移籍のたびに新しい野球を学び、自分らしく泥臭く戦い抜くことができました。長い間ありがとうございました。」',
              '「どのユニフォームを着ている時も、1球に魂を込めてプレーしてきました。支えてくれた全ての球団関係者とファンに感謝します。」',
            ]);

  return { narrative, quote };
}

/** #42: Best Nine, Golden Glove & Rookie of the Year selection reason one-liners. */
export function describeHonorSelectionReason(honor: SeasonHonorRecord): string {
  const club = TINFO[honor.teamKey].press;
  const label = SEASON_HONOR_LABEL[honor.honorId];
  const key = `honor:${honor.year}:${honor.league}:${honor.honorId}:${honor.playerId}:${honor.position ?? ''}`;

  switch (honor.honorId) {
    case 'goldenGlove':
      return pickTemplate(
        `${key}:gg`,
        [
          `{pos}部門で広い守備範囲と安定した送球を披露し、記者投票で高い支持を集めて選出（{summary}）。`,
          `{pos}の守備で幾度も投手を救う美技が光り、{club}のディフェンスを支えた功績で{label}に輝いた。`,
          `球際の強さと正確なスローイングで{pos}戦線をリード（{summary}）。文句なしの{label}受賞となった。`,
        ],
        { pos: honor.position ?? '守備', club, label, summary: honor.summary },
      );
    case 'bestNine':
      return pickTemplate(
        `${key}:b9`,
        [
          `{pos}部門トップクラスの打撃・投球成績（{summary}）を残し、リーグを代表する顔として選出。`,
          `シーズンを通して{club}の主軸を担い、{summary}の好成績で堂々の{pos}ベストナイン受賞。`,
          `攻守にわたる抜群の存在感（{summary}）が高く評価され、激戦の{pos}部門でベストナインの座を射止めた。`,
        ],
        { pos: honor.position ?? '部門', club, summary: honor.summary },
      );
    case 'rookieOfYear':
      return pickTemplate(
        `${key}:roy`,
        [
          `プロ1年目から一軍の舞台で躍動（{summary}）。世代のトップランナーとして文句なしの新人王選出。`,
          `ルーキー離れした落ち着きで{club}の戦力に定着（{summary}）。一生に一度の栄誉・最優秀新人に輝いた。`,
          `開幕から鮮烈なインパクトを残し（{summary}）、記者投票でも圧倒的な支持を集めて新人王を獲得。`,
        ],
        { club, summary: honor.summary },
      );
    case 'mvp':
      return pickTemplate(
        `${key}:mvp`,
        [
          `シーズンを通じて圧倒的な勝利貢献度（{summary}）を示し、ペナントの主役として最優秀選手に選出。`,
          `ここ一番での決定力と年間を通じた支配力（{summary}）が際立ち、リーグ最高の栄誉・MVPに輝いた。`,
        ],
        { summary: honor.summary },
      );
    case 'sawamura':
      return pickTemplate(
        `${key}:sawa`,
        [
          `先発完投能力・防御率・奪三振すべてで高い水準（{summary}）をクリアし、先発投手最高の栄誉・沢村賞を受賞。`,
          `年間を通してローテの柱として君臨（{summary}）。選考基準を高次元で満たし、憧れの沢村栄治賞を手にした。`,
        ],
        { summary: honor.summary },
      );
    case 'tripleCrown':
      return `首位打者・本塁打王・打点王のすべてを独占（${honor.summary}）。球史に名を刻む打撃三冠王を達成。`;
    case 'pitchingTripleCrown':
      return `最多勝・最優秀防御率・最多奪三振を同時制覇（${honor.summary}）。無双の投球で投手三冠に輝いた。`;
    case 'japanSeriesMvp':
    case 'climaxMvp':
      return pickTemplate(
        `${key}:psMvp`,
        [
          `短期決戦の大舞台で決定的な活躍（{summary}）を見せ、シリーズ最高殊勲選手に輝いた。`,
          `1球の重みが極限に達するポストシーズンで主役の働き（{summary}）。記憶に残るシリーズMVP受賞！`,
        ],
        { summary: honor.summary },
      );
  }
}

export type { FieldPosition };
