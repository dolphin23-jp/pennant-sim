import { TINFO } from '../../data';
import { SEASON_HONOR_LABEL, type SeasonHonorRecord } from '../honors';
import { createPreProHistory, type PreProHighlight } from '../preProHistory';
import { aptitudeFor, bestBreakingBall, displayOVR, velocityToKmh } from '../ratings';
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
} from '../sabermetrics';
import { playerCeilingOVR } from '../teamAnalysis';
import type {
  BatterStats,
  FieldPosition,
  PitcherStats,
  Player,
  PlayerSeasonRecord,
  PlayerStats,
  TeamKey,
} from '../types';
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

  if (prospect.generationalTalent) {
    return prospect.isP
      ? pickVariant(`${key}:genP`, ['10年に1人の怪物剛腕', '世代を統べる超高校級エース'])
      : pickVariant(`${key}:genB`, ['10年に1人の超逸材スラッガー', '世代屈指の怪物バットマン']);
  }

  if (prospect.isP) {
    const kmh = velocityToKmh(Math.max(prospect.p.vel ?? 50, (prospect.pot.vel ?? 50) * 0.94));
    const ctrl = Math.max(prospect.p.ctrl ?? 50, prospect.pot.ctrl ?? 50);
    const brk = bestBreakingBall(prospect.p);
    if (kmh >= 155) {
      return origin === '高卒'
        ? `最速${kmh}キロのみちのく・剛腕原石`
        : origin === '大卒'
          ? `大学球界最速${kmh}キロの剛腕`
          : `即戦力${kmh}キロの剛球右腕・左腕`;
    }
    if (brk >= 72) {
      return origin === '大卒'
        ? '大学球界のドクターK'
        : origin === '社会人'
          ? '社会人屈指の魔球使い'
          : '切れ味鋭い変化球の申し子';
    }
    if (ctrl >= 74) {
      return origin === '社会人' ? '精密機械と謳われる即戦力投手' : '針の穴を通す制球派右腕・左腕';
    }
    return origin === '高卒'
      ? '伸びしろ無限大の本格派原石'
      : origin === '大卒'
        ? 'ゲームメイク光る大学エース格'
        : '実戦派の社会人タフネス腕';
  }

  const hrHighlight = findPreProValue(prePro.highlights, 'career-home-runs');
  const pw = Math.max(prospect.p.pw ?? 50, prospect.pot.pw ?? 50);
  const sp = Math.max(prospect.p.sp ?? 50, prospect.pot.sp ?? 50);
  const df = Math.max(prospect.p.df ?? 50, prospect.pot.df ?? 50);

  if (hrHighlight?.value && hrHighlight.value >= 35) {
    return `高校通算${hrHighlight.value}発のスラッガー`;
  }
  if (pw >= 80) {
    return origin === '大卒'
      ? '大学球界屈指の和製大砲候補'
      : origin === '社会人'
        ? '社会人No.1の豪快アーチスト'
        : '将来の4番候補・超大型長距離砲';
  }
  if (prospect.pos === '捕手' && (df >= 72 || (prospect.p.arm ?? 50) >= 75)) {
    return `${origin}No.1の強肩扇の要`;
  }
  if (sp >= 80) {
    return 'ダイヤモンドを駆ける超俊足スペシャリスト';
  }
  if (df >= 78 && (prospect.pos === '遊撃手' || prospect.pos === '二塁手')) {
    return '華麗なグラブ捌きの次世代守備職人';
  }
  return origin === '高卒'
    ? '走攻守にセンス光る好素材'
    : origin === '大卒'
      ? '巧打と堅守が光る大学巧打者'
      : '開幕一軍を狙える社会人巧打者';
}

/** #13 & #16: Active / retired player epithet ("二つ名") including late-round sleeper ("叩き上げ") honors. */
export function buildPlayerEpithet(
  player: Player,
  stats?: PlayerStats | null,
  honorsCount = 0,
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
      ]),
      isSleeperStar: true,
    };
  }

  if (player.isP) {
    const kmh = velocityToKmh(player.p.vel);
    const ctrl = player.p.ctrl ?? 50;
    if (player.role === 'クローザー' && ovr >= 72) {
      return { epithet: '最終回に君臨する絶対的守護神', isSleeperStar: false };
    }
    if (kmh >= 157) {
      return { epithet: `最速${kmh}キロの剛腕エンジン`, isSleeperStar: false };
    }
    if (ctrl >= 80) {
      return { epithet: 'コーナーを射抜く精密機械', isSleeperStar: false };
    }
    if (stats?.type === 'pit' && stats.hld >= 25) {
      return { epithet: '終盤を支える鉄腕セットアッパー', isSleeperStar: false };
    }
    return {
      epithet: ovr >= 75 ? 'ローテを牽引する大黒柱' : '実戦派のマウンド職人',
      isSleeperStar: false,
    };
  }

  const pw = player.p.pw ?? 50;
  const cf = ((player.p.cf ?? 50) + (player.p.cb ?? 50)) / 2;
  const sp = player.p.sp ?? 50;
  const df = player.p.df ?? 50;

  if (pw >= 82 && cf >= 72) {
    return { epithet: '球界屈指の三冠級スラッガー', isSleeperStar: false };
  }
  if (pw >= 80) {
    return { epithet: '一振りで空気を変える和製大砲', isSleeperStar: false };
  }
  if (cf >= 80) {
    return { epithet: '広角へ打ち分ける安打製造機', isSleeperStar: false };
  }
  if (sp >= 82) {
    return { epithet: '塁上をかき回す電光石火の韋駄天', isSleeperStar: false };
  }
  if (df >= 80) {
    return { epithet: '鉄壁の守備範囲を誇る守備職人', isSleeperStar: false };
  }
  return {
    epithet: ovr >= 74 ? '攻守の要を担う主力野手' : 'いぶし銀の働きを見せるバイプレーヤー',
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
    return `大学球界の厳しいリーグ戦を通じて実戦力を磨き上げ、${joined}。プロ1年目から一軍戦力として計算できる完成度を持つ。`;
  }

  // 社会人
  return `社会人野球のトーナメントを勝ち抜く中で勝負強さを研ぎ澄まし、${joined}。豊富な実戦経験と落ち着きを兼ね備える即戦力だ。`;
}

/** #12: 3-line Scout Evaluation Report (Strength / Challenge / Future Projection). */
export function buildProspectScoutReport(prospect: Player): ScoutEvaluationReport {
  const epithet = buildProspectEpithet(prospect);
  const amateurBiography = formatNaturalAmateurLore(prospect);
  const curOvr = displayOVR(prospect, prospect.isP ? undefined : prospect.pos);
  const ceilOvr = playerCeilingOVR(prospect);
  const key = `scout:${prospect.id}`;

  if (prospect.isP) {
    const kmh = velocityToKmh(prospect.p.vel);
    const potKmh = velocityToKmh(prospect.pot.vel ?? prospect.p.vel);
    const ctrl = prospect.p.ctrl ?? 50;
    const stam = prospect.p.stam ?? 50;
    const brk = bestBreakingBall(prospect.p);

    const strengthLine =
      kmh >= 150 || potKmh >= 154
        ? `最速${kmh}キロ（将来予測${potKmh}キロ台）の力強いストレートが最大の武器。打者の手元で伸びる球質は一級品。`
        : brk >= 68
          ? `完成度の高い変化球コンビネーションが光り、カウント球でも勝負球でも空振りを奪える投球術を備える。`
          : `大崩れしない制球力（現${ctrl}）と丁寧なコーナーワークが持ち味で、実戦でのゲームメイク能力が高い。`;

    const challengeLine =
      ctrl < 52
        ? `指にかかった時の球威は抜群だが制球にばらつきがあり、四球から崩れないフォーム固めがプロの課題。`
        : stam < 55 && prospect.role === '先発'
          ? `長いイニングを投げ抜くスタミナ面に伸びしろを残しており、プロのローテ体力づくりが鍵となる。`
          : `一軍の強打者に対して甘く入った変化球を痛打されないよう、決め球の精度をもう一段引き上げたい。`;

    const projectionLine =
      ceilOvr >= 78
        ? `順調に育てば球団の開幕投手を張れるエース器（現在OVR ${curOvr} → 将来上限目安 ${ceilOvr}）。`
        : prospect.role === '先発'
          ? `2〜3年後には先発ローテーションの一角として二桁勝利を計算できる好素材（将来上限目安 ${ceilOvr}）。`
          : `早期から一軍ブルペンの勝ちパターン・火消し役としてフル回転が期待できる（将来上限目安 ${ceilOvr}）。`;

    return { epithet, strengthLine, challengeLine, projectionLine, amateurBiography };
  }

  const pw = prospect.p.pw ?? 50;
  const potPw = prospect.pot.pw ?? pw;
  const contact = Math.round(((prospect.p.cf ?? 50) + (prospect.p.cb ?? 50)) / 2);
  const sp = prospect.p.sp ?? 50;
  const df = prospect.p.df ?? 50;

  const strengthLine =
    potPw >= 78
      ? `芯で捉えた時の打球速度と飛距離は天性のものがあり、将来は中軸で25〜30本塁打を狙える長打力を秘める。`
      : contact >= 64
        ? `直球・変化球ともにバットコントロールが柔らかく、広角へ打ち分けられるミートセンスが際立つ。`
        : sp >= 74 || df >= 72
          ? `一歩目の速い守備範囲とベースランニングのスピードが魅力で、守備・走塁から即座に一軍で計算できる。`
          : `走攻守に大きな穴がなく、試合状況に応じたチームバッティングができる野球脳の高さが光る。`;

  const challengeLine =
    (prospect.p.cb ?? 50) < 52
      ? `プロのキレ味鋭い変化球への対応が最大の壁。二軍でしっかり選球眼と変化球打ちを磨きたい。`
      : df < 52
        ? `打撃のスケールは申し分ない一方、スローイングと守備位置の安定感にはまだ鍛錬が必要。`
        : pickVariant(`${key}:batChal`, [
            '木製バットでの内角厳しい攻めに対する捌きと、年間戦うフィジカル強化が飛躍のカギ。',
            'トップの位置を安定させ、好不調の波を小さくできれば一気にレギュラー争いに食い込める。',
          ]);

  const projectionLine =
    ceilOvr >= 78
      ? `将来はチームの顔となる看板クリーンアップ・ゴールデンルーキー候補（現在OVR ${curOvr} → 将来上限目安 ${ceilOvr}）。`
      : ceilOvr >= 68
        ? `経験を積めば不動のレギュラーとして長年スタメンを支える中核選手になれる器（将来上限目安 ${ceilOvr}）。`
        : `貴重な一軍戦力・ユーティリティとして選手層を厚くする堅実な指名候補（将来上限目安 ${ceilOvr}）。`;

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
  const clubs = input.bidderKeys.map((k) => TINFO[k].ab).join('・');
  const winner = TINFO[input.winnerKey].n;
  const key = `lottery:${input.year}:${input.wave}:${input.prospectName}`;

  if (count >= 4) {
    return pickTemplate(
      `${key}:mega`,
      [
        `会場がどよめいた！目玉・{prospect}に{clubs}の計{count}球団が1位入札で激突！緊迫の抽選箱から交渉権確定の封筒を引き当てたのは{winner}、会場にガッツポーズが弾けた！`,
        `まさにドラフト会議のハイライト！{count}球団競合（{clubs}）の超激戦となった{prospect}の抽選は、{winner}が強運を発揮して見事交渉権を獲得！`,
      ],
      { prospect: input.prospectName, clubs, count, winner },
    );
  }

  return pickTemplate(
    `${key}:std`,
    [
      `1位入札で{clubs}の{count}球団が{prospect}に重複指名！運命のクジ引きの末、{winner}が交渉権を引き当てた。`,
      `静まり返る会場で封筒が開かれ、「交渉権確定」の印を手にしたのは{winner}！競合{count}球団（{clubs}）の争奪戦を制して{prospect}を射止めた。`,
    ],
    { prospect: input.prospectName, clubs, count, winner },
  );
}

/** #15: Waiver / consolation 1st-round ("外れ1位") pivot commentary. */
export function describeDraftWaiverPivot(input: {
  year: number;
  teamKey: TeamKey;
  lostProspectName: string;
  pickedProspect: Player;
}): string {
  const club = TINFO[input.teamKey].ab;
  const picked = input.pickedProspect.name;
  const roleLabel = input.pickedProspect.isP
    ? (input.pickedProspect.role ?? '投手')
    : (input.pickedProspect.pos ?? '野手');
  return `${club}は${input.lostProspectName}の抽選を外した直後、スカウト陣と素早く協議して${roleLabel}・${picked}へ外れ1位入札を切り替え、手堅く戦力確保に成功した。`;
}

/** #35: Position conversion & multi-position utility adaptation story. */
export function describeConversionStory(player: Player): string | null {
  if (player.isP) return null;
  const multi = (player.positions ?? []).filter(
    (entry) => entry.pos !== player.pos && entry.apt >= 72,
  );
  if (player.conversionTarget) {
    const target = player.conversionTarget.pos;
    const curApt = aptitudeFor(player, target);
    return `出場機会の拡大とチーム編成の要請に応え、${player.conversionTarget.startedAge}歳から${target}へのコンバート練習に挑戦中（現在の${target}適性 ${curApt}）。新天地での定位置奪取を狙う。`;
  }
  if (multi.length >= 2) {
    const subList = multi.map((m) => m.pos).join('・');
    return `本職の${player.pos ?? '内野'}のみならず${subList}も高水準にこなす万能ユーティリティ。故障者や休養日が出た際にベンチの采配を助ける頼もしい存在だ。`;
  }
  if (multi.length === 1) {
    return `${player.pos ?? '本職'}に加えて${multi[0]!.pos}も守れる複数ポジション適性を持ち、起用の幅を広げている。`;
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
  const { epithet, isSleeperStar } = buildPlayerEpithet(player, currentStats, honorsCount);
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
        ? 'さらなる球速と変化球の精度向上が楽しみな若武者だ。'
        : player.age >= 33
          ? '熟練の投球術とマウンド度胸で若い投手陣の手本となるベテラン。'
          : '心技体が充実期を迎え、首脳陣からの信頼も厚い。';

    return pickTemplate(
      `${key}:pit`,
      [
        `「{epithet}」と評される{age}歳の{role}。最速{kmh}キロの直球{pitchText}を武器に打者を翻弄する。{statText}{sleeperSentence}{outlook}`,
        `最速{kmh}キロのストレート{pitchText}を操る{role}（{epithet}）。{statText}{sleeperSentence}{outlook}`,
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
  const styleDesc =
    pw >= 76
      ? '豪快なフルスイングからアーチを量産する長打力'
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
      ? '実戦を重ねるごとに打撃の確実性が増しており、次世代の主軸として期待がかかる。'
      : player.age >= 33
        ? '勝負どころでの集中力と経験値は健在で、ベンチに欠かせない精神的支柱だ。'
        : '働き盛りの年齢を迎え、さらなるキャリアハイ更新を狙う。');

  return `「${epithet}」の異名を持つ${player.age}歳の${player.pos ?? '野手'}。${styleDesc}が持ち味だ。${statText}${sleeperSentence}${tail}`;
}

/** #18: Sabermetrics diagnostic text (FIP vs ERA gap, wRC+/ISO/BB discipline, UZR, WAR tier). */
export function buildSabermetricsDiagnostic(
  player: Player,
  stats?: PlayerStats | null,
): string | null {
  if (!stats) return null;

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
        ? `防御率${era.toFixed(2)}に対してFIPは${fipVal.toFixed(2)}と優秀で、不運な被安打が多く本来の投球内容は数字以上に高い（今後の良化に期待）。`
        : gap <= -0.65
          ? `防御率${era.toFixed(2)}は好調だがFIP ${fipVal.toFixed(2)}との乖離があり、バックの好守や粘りに助けられている面もある。`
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
      ? `打率${avg.toFixed(3).replace(/^0/, '')}は控えめながら、四球選びと長打（ISO ${iso.toFixed(3).replace(/^0/, '')}）によってwRC+ ${wrc}・wOBA ${wobaVal.toFixed(3).replace(/^0/, '')}を記録する「セイバー好みの高効率打者」。`
      : wrc >= 135
        ? `wRC+ ${wrc}（リーグ平均を${wrc - 100}%上回る創出得点力）と傑出した打撃生産性を誇り、打線の得点源として機能している。`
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

/** #19: Retirement speech & career farewell story. */
export function buildRetirementSpeech(input: {
  playerId: string;
  playerName: string;
  isPitcher: boolean;
  seasons: number;
  clubs: readonly TeamKey[];
  honorsCount: number;
  careerHeadlineStat?: string;
}): { narrative: string; quote: string } {
  const key = `retire:${input.playerId}`;
  const isOneClub = input.clubs.length <= 1;
  const mainClub = input.clubs[0] ? TINFO[input.clubs[0]].n : '球団';
  const clubList = input.clubs.map((c) => TINFO[c].ab).join('・');

  const narrative = isOneClub
    ? `${mainClub}一筋${Math.max(1, input.seasons)}年。良い時も苦しい時も同じユニフォームで戦い抜き${input.careerHeadlineStat ? `（${input.careerHeadlineStat}）` : ''}、惜しまれながら現役生活に幕を下ろすフランチャイズプレイヤー。`
    : `${clubList}の${input.clubs.length}球団を渡り歩き、計${Math.max(1, input.seasons)}シーズンにわたりプロの厳しい世界で居場所を切り拓き続けた歴戦のプレーヤー。`;

  const quote =
    input.honorsCount >= 3 || input.seasons >= 15
      ? pickVariant(`${key}:legend`, [
          '「素晴らしい監督、仲間、そしてどんな時も背中を押してくれたファンの声援のおかげで、ここまで長い野球人生を歩めました。悔いは一つもありません。本当にありがとうございました！」',
          '「ボロボロになるまで大好きな野球をやり切ることができました。満員のスタンドから見た景色は一生の宝物です。」',
        ])
      : isOneClub
        ? pickVariant(`${key}:oneclub`, [
            '「この球団に拾ってもらい、このユニフォームのまま引退できることを誇りに思います。温かいご声援に心から感謝しています。」',
            '「一軍のマウンド・打席に立つ喜びを教えてくれたこのチームが大好きでした。次の世代の選手たちに夢を託します。」',
          ])
        : pickVariant(`${key}:journey`, [
            '「いくつもの球団でご縁をいただき、それぞれの土地で熱い応援をもらえた幸せな現役生活でした。すべての出会いに感謝します。」',
            '「移籍のたびに新しい野球を学び、自分らしく泥臭く戦い抜くことができました。長い間ありがとうございました。」',
          ]);

  return { narrative, quote };
}

/** #20: Hall of Fame bronze-plaque style tribute inscription (140-200 chars). */
export function buildHallOfFamePlaque(entry: {
  playerId: string;
  playerName: string;
  isPitcher: boolean;
  teamKey: TeamKey | null;
  retiredYear: number | null;
  careerLine: string;
  reasons: readonly string[];
}): string {
  const clubText = entry.teamKey
    ? `${TINFO[entry.teamKey].n}などで活躍し、`
    : '長年にわたり球界の第一線に君臨し、';
  const reasonText = entry.reasons.length ? entry.reasons.slice(0, 3).join('・') : '数々の金字塔';
  const roleWord = entry.isPitcher
    ? '気迫あふれる投球と卓越したゲームメイクで幾多の名勝負を演じた不世出の名投手'
    : '類まれな打撃技術と勝負強さでスタジアムを熱狂させ続けた稀代の名選手';
  const yearNote = entry.retiredYear ? `（${entry.retiredYear}年引退）` : '';

  return `${clubText}${entry.careerLine}という不滅の通算記録を樹立。${reasonText}の栄誉に輝き、${roleWord}である。その功績と記憶は野球殿堂レリーフとともに永遠に語り継がれる${yearNote}。`;
}

/** #42: Best Nine, Golden Glove & Rookie of the Year selection reason one-liners. */
export function describeHonorSelectionReason(honor: SeasonHonorRecord): string {
  const club = TINFO[honor.teamKey].ab;
  const label = SEASON_HONOR_LABEL[honor.honorId];
  const key = `honor:${honor.year}:${honor.league}:${honor.honorId}:${honor.playerId}:${honor.position ?? ''}`;

  switch (honor.honorId) {
    case 'goldenGlove':
      return pickTemplate(
        `${key}:gg`,
        [
          `{pos}部門で広い守備範囲と安定した送球を披露し、記者投票で高い支持を集めて選出（{summary}）。`,
          `{pos}の守備で幾度も投手を救う美技が光り、{club}のディフェンスを支えた功績で{label}に輝いた。`,
        ],
        { pos: honor.position ?? '守備', club, label, summary: honor.summary },
      );
    case 'bestNine':
      return pickTemplate(
        `${key}:b9`,
        [
          `{pos}部門トップクラスの打撃・投球成績（{summary}）を残し、リーグを代表する顔として選出。`,
          `シーズンを通して{club}の主軸を担い、{summary}の好成績で堂々の{pos}ベストナイン受賞。`,
        ],
        { pos: honor.position ?? '部門', club, summary: honor.summary },
      );
    case 'rookieOfYear':
      return `プロ1年目から一軍の舞台で躍動（${honor.summary}）。世代のトップランナーとして文句なしの新人王選出。`;
    case 'mvp':
      return `シーズンを通じて圧倒的な勝利貢献度（${honor.summary}）を示し、ペナントの主役として最優秀選手に選出。`;
    case 'sawamura':
      return `先発完投能力・防御率・奪三振すべてで高い水準（${honor.summary}）をクリアし、先発投手最高の栄誉・沢村賞を受賞。`;
    case 'tripleCrown':
      return `首位打者・本塁打王・打点王のすべてを独占（${honor.summary}）。球史に名を刻む打撃三冠王を達成。`;
    case 'pitchingTripleCrown':
      return `最多勝・最優秀防御率・最多奪三振を同時制覇（${honor.summary}）。無双の投球で投手三冠に輝いた。`;
    case 'japanSeriesMvp':
    case 'climaxMvp':
      return `短期決戦の大舞台で決定的な活躍（${honor.summary}）を見せ、シリーズ最高殊勲選手に輝いた。`;
  }
}

export type { FieldPosition };
