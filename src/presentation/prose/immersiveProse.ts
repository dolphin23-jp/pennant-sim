import { SPECIAL_INDEX, TINFO } from '../../data';
import type { BreakthroughEventRecord } from '../../engine/awakeningBreakthrough';
import { decisionPitcherName, type GameBoxScore, type GameSummary } from '../../engine/boxScore';
import {
  DEPARTMENT_SHORT_LABELS,
  effectiveScoutingPower,
  scoutingRankLabel,
} from '../../engine/clubFacilities';
import type { ClubProspectScoutView } from '../../engine/draftScouting';
import type { PostseasonSeries, PostseasonState } from '../../engine/postseason';
import { aptitudeFor, displayOVR, velocityToKmh } from '../../engine/ratings';
import { formatWar } from '../../engine/sabermetrics';
import { specialLevel } from '../../engine/specials';
import { formatRate } from '../../engine/statsFormat';
import { playerCeilingOVR, prospectTalentTier } from '../../engine/teamAnalysis';
import type {
  AccumulatedStats,
  ClubFacilities,
  FieldPosition,
  MonthlyMvpRecord,
  Player,
  PlayerStats,
  Team,
  TeamKey,
} from '../../engine/types';
import { applicable } from './gameFacts';
import { pickCombo2, pickTemplate, pickVariant } from './templateEngine';

/**
 * Immersive deterministic prose expansion (#46–#55).
 *
 * CRITICAL INVARIANT: Uses `pickTemplate` / `pickVariant` (`proseHash`) exclusively — ZERO calls
 * to `random()`. Safe to render anywhere in UI tabs, modals, and banners with 0 impact on
 * simulation RNG streams or 100-season baselines.
 */

// ── #46 オーダー編成タブ：ヘッドコーチ打線＆守備陣形診断 ────────────────────────────

export function describeLineupIdentity(
  lineup: readonly Player[],
  teamKey: TeamKey,
  stats: AccumulatedStats,
  year: number,
): { badge: string; commentary: string } {
  const valid = lineup.filter(Boolean);
  if (valid.length < 9) {
    return {
      badge: '編成調整中',
      commentary:
        '9人すべての打順・守備位置を埋めると、ヘッドコーチによる打線カラー・守備陣形診断が表示されます。',
    };
  }

  const leadoff = valid[0]!;
  const second = valid[1]!;
  const third = valid[2]!;
  const cleanup = valid[3]!;
  const fifth = valid[4]!;

  const tableSpeed = ((leadoff.p.sp ?? 50) + (second.p.sp ?? 50)) / 2;
  const tableEye = ((leadoff.p.dc ?? 50) + (second.p.dc ?? 50)) / 2;
  const corePower = ((third.p.pw ?? 50) + (cleanup.p.pw ?? 50) + (fifth.p.pw ?? 50)) / 3;
  const youthCount = valid.filter((p) => p.age <= 23).length;

  let zigzagSwitches = 0;
  for (let i = 1; i < valid.length; i += 1) {
    const prevBat = valid[i - 1]!.hand?.bat ?? '右';
    const curBat = valid[i]!.hand?.bat ?? '右';
    if (prevBat !== curBat || curBat === '両' || prevBat === '両') {
      zigzagSwitches += 1;
    }
  }

  const CENTER_LINE: readonly FieldPosition[] = ['捕手', '二塁手', '遊撃手', '中堅手'];
  const upMiddle = valid.flatMap((p) => {
    const pos = p._isDH ? 'DH' : (p._assignedPos ?? p.pos);
    return CENTER_LINE.includes(pos as FieldPosition) ? [{ p, pos: pos as FieldPosition }] : [];
  });
  // Fielding where he plays: his fielding rating scaled by his aptitude for the position, so
  // a shortstop with a D aptitude does not make the center line strong.
  const centerDef =
    upMiddle.reduce((sum, { p, pos }) => sum + (p.p.df ?? 50) * (aptitudeFor(p, pos) / 100), 0) /
    Math.max(1, upMiddle.length);

  let totalHr = 0;
  for (const p of valid) {
    const st = stats[p.id];
    if (st && st.type === 'bat') totalHr += st.hr;
  }

  const sig = valid.map((p) => p.id).join(',');
  const key = `lineup-id:${year}:${teamKey}:${sig}`;

  let badge: string;
  let leadSentence: string;

  if (corePower >= 77) {
    badge = pickVariant(`${key}:bPow`, [
      '重量級ダイナマイト打線',
      '超攻撃型ビッグバン打線',
      '一発必殺・主砲3連星オーダー',
    ]);
    leadSentence = pickTemplate(
      `${key}:sPow`,
      [
        `3番・{third}、4番・{cleanup}、5番・{fifth}と長距離砲を並べた破壊力抜群のクリーンアップが最大の看板{hrNote}。`,
        `4番・{cleanup}を中心に{third}・{fifth}が脇を固める重量中軸は、相手先発にとって息つく暇もない威圧感を放つ{hrNote}。`,
        `どこからでもスタンドへ運べる3〜5番（{third}・{cleanup}・{fifth}）を軸に据え、一振りで試合をひっくり返せる攻撃型布陣だ{hrNote}。`,
      ],
      {
        third: third.name,
        cleanup: cleanup.name,
        fifth: fifth.name,
        hrNote: totalHr >= 30 ? `（スタメン合計${totalHr}本塁打）` : '',
      },
    );
  } else if (tableSpeed >= 75) {
    badge = pickVariant(`${key}:bSpd`, [
      '電光石火・機動力オーダー',
      '俊足チャンスメイク打線',
      'スピード＆波状攻撃布陣',
    ]);
    leadSentence = pickTemplate(
      `${key}:sSpd`,
      [
        `1番・{leadoff}と2番・{second}の快足コンビが塁上をかき回し、4番・{cleanup}の前に走者を溜める理想的なスピード打線。`,
        `切り込み隊長・{leadoff}が出塁すれば即得点圏の機動力野球！2番・{second}との連係から{cleanup}の一打で仕留める形が明確だ。`,
      ],
      { leadoff: leadoff.name, second: second.name, cleanup: cleanup.name },
    );
  } else if (zigzagSwitches >= 6) {
    badge = pickVariant(`${key}:bZig`, ['左右ジグザグ機能美打線', '継投封じ・左右交互オーダー']);
    leadSentence = pickTemplate(
      `${key}:sZig`,
      [
        `1番・{leadoff}から中軸・{cleanup}まで左右の打者を巧みに交互配置しており、相手のワンポイント継投を許さない機能美が光る。`,
        `右腕・左腕どちらが来ても組みしやすいジグザグ打順を構築。{leadoff}の出塁から4番・{cleanup}へ淀みなくつながる設計だ。`,
      ],
      { leadoff: leadoff.name, cleanup: cleanup.name },
    );
  } else if (youthCount >= 3) {
    badge = pickVariant(`${key}:bYth`, ['躍動・ヤングスター打線', '次世代育成＆実戦抜擢オーダー']);
    leadSentence = pickTemplate(
      `${key}:sYth`,
      [
        `23歳以下の若手を{youthCount}名スタメンに抜擢した意欲的なオーダー！4番・{cleanup}を軸にしながら実戦経験で一気に殻を破らせる編成だ。`,
        `フレッシュな若武者{youthCount}名が並ぶ活気あふれる布陣。{leadoff}と{cleanup}が牽引役となり、試合ごとに成長が楽しみな打線となっている。`,
      ],
      { youthCount, leadoff: leadoff.name, cleanup: cleanup.name },
    );
  } else {
    badge = pickVariant(`${key}:bBal`, [
      'つながり重視・実戦派打線',
      '好球必打バランスオーダー',
      '堅実つなぎの線になる打線',
    ]);
    leadSentence = pickTemplate(
      `${key}:sBal`,
      [
        `1番・{leadoff}（選球・出塁意識）から中軸の{third}・{cleanup}へ手堅くつなぐ、大崩れしにくいバランス型オーダー。`,
        `上位の{leadoff}・{second}がしっかり球数を投げさせ、勝負強い4番・{cleanup}で還すオーソドックスかつ計算しやすい打線だ。`,
      ],
      {
        leadoff: leadoff.name,
        second: second.name,
        third: third.name,
        cleanup: cleanup.name,
      },
    );
  }

  const defTail =
    centerDef >= 72
      ? 'センターラインの守備力も高水準にまとまっており、ディフェンスからリズムを作れる陣容だ。'
      : centerDef < 56
        ? '守備よりも打力を優先した攻撃的シートのため、序盤から積極的に点を取って主導権を握りたい。'
        : tableEye >= 68
          ? '上位打線の選球眼も良く、相手先発の球数を早めに削れるのも強みとなっている。'
          : '攻守のバランスが取れており、終盤の代打・守備固めカードも切りやすい構成だ。';

  return {
    badge,
    commentary: `ヘッドコーチ診断：「${leadSentence}${defTail}」`,
  };
}

// ── #47 投手編成タブ：投手コーチ先発ローテ＆ブルペン診断 ────────────────────────────

export function describePitchingStaffIdentity(
  rotation: readonly Player[],
  closers: readonly Player[],
  relievers: readonly Player[],
  teamKey: TeamKey,
  stats: AccumulatedStats,
  year: number,
): { badge: string; commentary: string } {
  if (!rotation.length) {
    return {
      badge: '投手陣編成中',
      commentary:
        '先発ローテーションと抑えを設定すると、投手コーチによる投手陣診断が表示されます。',
    };
  }

  const ace = rotation[0]!;
  const secondStarter = rotation[1] ?? ace;
  const closer = closers[0] ?? relievers[0] ?? null;
  const setup = closers[1] ?? relievers[0] ?? null;

  const avgRotOvr =
    rotation.reduce((sum, p) => sum + displayOVR(p), 0) / Math.max(1, rotation.length);
  const leftyStarters = rotation.filter((p) => p.hand?.th === '左').length;
  const ironStarters = rotation.filter((p) => (p.p.stam ?? 50) >= 75).length;
  const closerOvr = closer ? displayOVR(closer) : 55;
  const closerKmh = closer ? velocityToKmh(closer.p.vel) : 145;

  let aceWins = 0;
  const aceSt = stats[ace.id];
  if (aceSt && aceSt.type === 'pit') aceWins = aceSt.w;

  const sig = `${rotation.map((p) => p.id).join(',')}:${closer?.id ?? ''}`;
  const key = `pit-id:${year}:${teamKey}:${sig}`;

  let badge: string;
  let rotLine: string;

  if (avgRotOvr >= 72) {
    badge = pickVariant(`${key}:bKing`, ['球界屈指・先発王国ローテ', '本格派エース揃い踏み陣容']);
    rotLine = pickTemplate(
      `${key}:rKing`,
      [
        `大黒柱・{ace}{winNote}と{second}の二枚看板を筆頭に、どのカード頭でも勝ちを計算できる強力な先発ローテーション。`,
        `{ace}{winNote}から{second}へと続くハイレベルな先発陣はリーグ屈指の安定感を誇り、大連敗しにくい最大の強みだ。`,
      ],
      {
        ace: ace.name,
        second: secondStarter.name,
        winNote: aceWins >= 3 ? `（${aceWins}勝）` : '',
      },
    );
  } else if (closerOvr >= 74 && setup && displayOVR(setup) >= 68) {
    badge = pickVariant(`${key}:bPen`, ['鉄壁・勝利の方程式ブルペン', '終盤逃げ切り型救援陣']);
    rotLine = pickTemplate(
      `${key}:rPen`,
      [
        `先発・{ace}らが6〜7回まで試合を作れば、セットアッパー・{setup}から絶対的守護神・{closer}（最速{kmh}キロ）へつなぐ鉄壁のリレーが待っている。`,
        `リードして終盤に入れば勝率が一気に跳ね上がる陣容。{setup}と守護神・{closer}の勝ちパターンがチームの生命線だ。`,
      ],
      {
        ace: ace.name,
        setup: setup.name,
        closer: closer?.name ?? '抑え',
        kmh: closerKmh,
      },
    );
  } else if (leftyStarters >= 2) {
    badge = pickVariant(`${key}:bMix`, ['左右多彩バランスローテ', '緩急＆左右コンビネーション陣']);
    rotLine = pickTemplate(
      `${key}:rMix`,
      [
        `ローテ内に左腕を{leftyCount}枚組み込んだバランスの良い編成。軸となる{ace}を中心に、相手打線の目先を変えながらカード勝ち越しを狙える。`,
        `エース格の{ace}に加えサウスポー{leftyCount}枚が揃う多彩な先発陣。同一カード3連戦で相手の左打者・右打者に的を絞らせない。`,
      ],
      { ace: ace.name, leftyCount: leftyStarters },
    );
  } else {
    badge = pickVariant(`${key}:bStd`, ['全員継投・総力戦スタッフ', '粘投ゲームメイク投手陣']);
    rotLine = pickTemplate(
      `${key}:rStd`,
      [
        `先発1番手の{ace}を軸にローテを回し、早めの継投も視野にブルペン一丸で1点を守り抜く現実的な編成。`,
        `{ace}・{second}らが粘り強くゲームを作り、中継ぎ陣の継投リレーで接戦を拾っていく全員野球スタイルだ。`,
      ],
      { ace: ace.name, second: secondStarter.name },
    );
  }

  const penTail =
    closer && closerOvr >= 72
      ? `最終回に${closer.name}がどっしり構えている安心感は大きく、接戦での強さが光る。`
      : ironStarters >= 3
        ? `完投能力の高いタフな先発が${ironStarters}枚揃っており、夏場の連戦でもブルペンの消耗を抑えやすい。`
        : closer
          ? `抑え候補の${closer.name}へ負担が集中しすぎないよう、連投管理とビハインド組の踏ん張りが鍵になる。`
          : '調子の良い中継ぎを柔軟に回して終盤を乗り切りたい。';

  return {
    badge,
    commentary: `投手コーチ診断：「${rotLine}${penTail}」`,
  };
}

// ── #48 ポストシーズン展望コラム ＆ シリーズ突破祝勝コメント ─────────────────────────

export function describePostseasonStageOutlook(
  state: PostseasonState,
  ownTeam: TeamKey | null,
): { tag: string; body: string } {
  const js = state.series.japanSeries;
  const cf = state.series.centralFinal;
  const pf = state.series.pacificFinal;
  const c1 = state.series.centralFirst;
  const p1 = state.series.pacificFirst;
  const key = `ps-out:${state.year}:${ownTeam ?? 'none'}`;

  if (js?.finished && js.winner) {
    const champ = TINFO[js.winner].n;
    const loser = TINFO[js.winner === js.first ? js.second : js.first].press;
    return {
      tag: `${state.year}年 秋の頂上決戦・閉幕`,
      body: pickTemplate(
        `${key}:done:${js.winner}:${js.games.length}`,
        [
          `秋の短期決戦を駆け抜けたポストシーズンは、{champ}が{loser}との日本シリーズを制して歓喜の日本一で幕を閉じた。短期決戦ならではの1球のドラマが今年も球史に刻まれた。`,
          `セ・パの代表が激突した頂上決戦は{champ}に軍配！ペナントの激闘から続いた{year}年シーズンのすべてが結実し、ストーブリーグへと季節が移り変わる。`,
        ],
        { champ, loser, year: state.year },
      ),
    };
  }

  if (js && !js.finished) {
    const cClub = TINFO[js.first].n;
    const pClub = TINFO[js.second].n;
    const played = js.games.length;
    return {
      tag: `SMBC日本シリーズ 第${played + 1}戦展望`,
      body: pickTemplate(
        `${key}:js:${played}:${js.firstWins}:${js.secondWins}`,
        [
          `ついに迎えた頂上決戦・{cClub}（{fw}勝）対{pClub}（{sw}勝）！短期決戦では先発の立ち上がりと1つの四球・走塁判断がシリーズ全体の流れを決定づける。`,
          `日本一まで先に4勝へ到達するのはセ覇者・{cClub}（{fw}勝）か、パ代表・{pClub}（{sw}勝）か。本拠地移動とDH制の有無を含めたベンチワークの総力戦だ！`,
          `日本中の野球ファンが見つめる大舞台（現在{cClub}{fw}勝―{pClub}{sw}勝）。疲労を超えた精神力と、ラッキーボーイの出現が勝敗の鍵を握る。`,
        ],
        { cClub, pClub, fw: js.firstWins, sw: js.secondWins },
      ),
    };
  }

  if ((cf && !cf.finished) || (pf && !pf.finished)) {
    const cLeader = TINFO[state.central[0]].ab;
    const pLeader = TINFO[state.pacific[0]].ab;
    const ownNote =
      ownTeam &&
      (cf?.first === ownTeam ||
        cf?.second === ownTeam ||
        pf?.first === ownTeam ||
        pf?.second === ownTeam)
        ? `${TINFO[ownTeam].n}も日本シリーズ切符を懸けた極限の6戦制へ突入中！`
        : `リーグ王者・${cLeader}と${pLeader}がアドバンテージ1勝を携えて迎え撃つ！`;
    return {
      tag: 'クライマックスシリーズ ファイナルステージ',
      body: pickTemplate(
        `${key}:final:${cf?.games.length ?? 0}:${pf?.games.length ?? 0}`,
        [
          `リーグ優勝球団の本拠地で行われるCSファイナルステージ！{ownNote}勢いに乗る突破組の下克上か、王者の貫禄か、1敗の重みが違う総力戦が続く。`,
          `日本シリーズへの最後の関門・ファイナルステージが開幕。{ownNote}エースの投入順と終盤の継投タイミングが運命を分ける。`,
        ],
        { ownNote },
      ),
    };
  }

  const c2 = TINFO[c1?.first ?? state.central[1]].ab;
  const c3 = TINFO[c1?.second ?? state.central[2]].ab;
  const p2 = TINFO[p1?.first ?? state.pacific[1]].ab;
  const p3 = TINFO[p1?.second ?? state.pacific[2]].ab;
  return {
    tag: 'クライマックスシリーズ ファーストステージ',
    body: pickTemplate(
      `${key}:first:${c1?.games.length ?? 0}:${p1?.games.length ?? 0}`,
      [
        `秋の短期決戦がいよいよ開幕！セは{c2}対{c3}、パは{p2}対{p3}による3戦制サバイバル。2勝先取、初戦を取った側が王手をかける。`,
        `レギュラーシーズン2位と3位が激突するCSファーストステージ（セ：{c2}×{c3} ／ パ：{p2}×{p3}）。わずか2勝先取の超短期決戦に両軍が表ローテをぶつける！`,
      ],
      { c2, c3, p2, p3 },
    ),
  };
}

export function describeSeriesCelebrationProse(
  series: PostseasonSeries,
  winnerTeam: TeamKey,
  year: number,
): string {
  const club = TINFO[winnerTeam].n;
  const loserKey = series.first === winnerTeam ? series.second : series.first;
  const loser = TINFO[loserKey].press;
  const wasUnderdog = series.second === winnerTeam && series.id !== 'japanSeries';
  const key = `cel:${year}:${series.id}:${winnerTeam}:${series.games.length}`;

  if (series.id === 'japanSeries') {
    return pickTemplate(
      `${key}:js`,
      [
        `激闘の果てに掴み取った最高の栄冠！{loser}との頂上決戦を制した{club}ナインがマウンドへ駆け寄り、歓喜の胴上げが夜空を舞う！`,
        `春からの143試合と秋の死闘すべてが報われた瞬間！{club}が{year}年日本シリーズを制覇し、12球団の頂点に君臨した！`,
        `スタンドを埋め尽くすファンの涙と大歓声！強敵・{loser}を振り切った{club}が、球団史に輝く日本一フラッグを高々と掲げた！`,
      ],
      { club, loser, year },
    );
  }

  if (series.id === 'centralFinal' || series.id === 'pacificFinal') {
    return wasUnderdog
      ? pickTemplate(
          `${key}:upsetFinal`,
          [
            `劇的な下克上達成！アドバンテージの壁を打ち破った{club}が王者・{loser}を撃破し、日本シリーズへの挑戦権をもぎ取った！`,
            `勢いは本物だった！敵地での重圧を跳ね返した{club}がCSファイナルを制覇、いざ頂上決戦・日本シリーズへ乗り込む！`,
          ],
          { club, loser },
        )
      : pickTemplate(
          `${key}:champFinal`,
          [
            `リーグ王者の貫禄を示した！本拠地の大声援を背に{loser}を退けた{club}がCS制覇、堂々たる足取りで日本シリーズへ進出！`,
            `ペナント覇者の強さに揺るぎなし！{club}が短期決戦でも盤石の戦いを見せつけ、日本一を懸けた最終舞台へ駒を進めた！`,
          ],
          { club, loser },
        );
  }

  return wasUnderdog
    ? pickTemplate(
        `${key}:upset1st`,
        [
          `敵地で鮮やかな下克上！3位から勢いに乗る{club}が{loser}を破ってファーストステージ突破、王者への挑戦権を手にした！`,
          `短期決戦の集中力が爆発！ビジターの空気を跳ね返した{club}がCSファイナルステージへ躍り出た！`,
        ],
        { club, loser },
      )
    : pickTemplate(
        `${key}:host1st`,
        [
          `本拠地の利を活かして見事突破！2位・{club}が粘る{loser}を振り切り、リーグ王者が待つファイナルステージへ進軍！`,
          `痺れる短期決戦の第1関門をクリア！投打が噛み合った{club}が勢いそのままにファイナル決戦へ挑む！`,
        ],
        { club, loser },
      );
}

// ── #49 ストーブリーグ：FA市場・新外国人市場 編成部レポート ─────────────────────────

export function describeMarketOverview(
  kind: 'fa' | 'foreign',
  players: readonly Player[],
  year: number,
  /** What the club can tell of each player's OVR: its scouts' estimate for a player it
   * has not seen play in Japan (the true one by default). */
  ovrOf: (player: Player) => number = (player) =>
    displayOVR(player, player.isP ? undefined : player.pos),
): { badge: string; summary: string } {
  const key = `mkt:${kind}:${year}:${players.length}`;
  if (!players.length) {
    return {
      badge: '市場クローズ',
      summary:
        kind === 'fa'
          ? '今オフのFA宣言選手はすべて去就が決まりました。'
          : '現在リストアップされている新外国人候補はいません。',
    };
  }

  const sorted = [...players].sort((a, b) => ovrOf(b) - ovrOf(a));
  const top = sorted[0]!;
  const topOvr = ovrOf(top);
  const pitCount = players.filter((p) => p.isP).length;
  const batCount = players.length - pitCount;

  if (kind === 'fa') {
    const abRankCount = players.filter((p) => p.faRank === 'A' || p.faRank === 'B').length;
    const cRankCount = players.length - abRankCount;
    const badge =
      topOvr >= 78
        ? '超目玉クラスの大型FA市場'
        : players.length >= 6
          ? '実力者揃いの活況FA戦線'
          : '少数精鋭のFA交渉戦線';

    const summary = pickTemplate(
      `${key}:fa:${top.id}`,
      [
        `編成部レポート：「今オフのFA市場には計{total}名（投手{pit}・野手{bat}）が宣言。最大の大物は{topName}（OVR {topOvr}）です。人的補償が絡むA/Bランク{ab}名と、補償不要で狙い目のCランク{c}名を予算と天秤にかけて判断しましょう」`,
        `ストーブリーグ総括：「目玉の{topName}（OVR {topOvr}）を筆頭に計{total}名が市場へ。即戦力補強の絶好機ですが、複数年・高額年俸による来季以降のペイロール圧迫と人的補償リスクの見極めが重要です」`,
      ],
      {
        total: players.length,
        pit: pitCount,
        bat: batCount,
        topName: top.name,
        topOvr,
        ab: abRankCount,
        c: cRankCount,
      },
    );
    return { badge, summary };
  }

  // Foreign scouting market
  const powerBats = players.filter((p) => !p.isP && (p.p.pw ?? 50) >= 78).length;
  const flameArms = players.filter((p) => p.isP && velocityToKmh(p.p.vel) >= 154).length;
  const badge =
    topOvr >= 75
      ? 'メジャー実績級の優良リスト'
      : powerBats >= 2 || flameArms >= 2
        ? '一芸特化・ロマン助っ人市場'
        : '堅実派揃いの国際スカウト網';

  const summary = pickTemplate(
    `${key}:for:${top.id}`,
    [
      `国際スカウト部報告：「今季の調査リストは計{total}名（投手{pit}・野手{bat}）。筆頭評価の{topName}（推定OVR {topOvr}）をはじめ、長距離砲{pwCnt}名・154キロ超の剛腕{velCnt}名をリストアップしました。一軍外国人枠の空きと補強ポイントを照らし合わせて獲得へ動けます」`,
      `海外編成メモ：「北米・中南米・アジアルートから計{total}名を厳選。最注目は{topName}（推定OVR {topOvr}）ですが、日本の配球への順応性やポジション重複も考慮したピンポイント補強が効果的です」`,
    ],
    {
      total: players.length,
      pit: pitCount,
      bat: batCount,
      topName: top.name,
      topOvr,
      pwCnt: powerBats,
      velCnt: flameArms,
    },
  );
  return { badge, summary };
}

export function describeMarketCandidatePitch(
  kind: 'fa' | 'foreign',
  player: Player,
  playerTeam: TeamKey,
  /** The OVR the club can tell (its scouts' estimate for a player new to Japan). */
  ovr: number = displayOVR(player, player.isP ? undefined : player.pos),
): string {
  const key = `mkt-cand:${kind}:${player.id}:${playerTeam}`;

  if (kind === 'fa') {
    if (player.faFrom === playerTeam) {
      return `編成メモ：自球団から宣言した主力（OVR ${ovr}）。流出を防げば戦力維持はもちろん、ファンの士気にも大きくプラスとなる最重要引き留め対象。`;
    }
    if (player.faRank === 'A' || player.faRank === 'B') {
      return pickTemplate(
        `${key}:ab`,
        [
          `編成メモ：即座に中軸・ローテを任せられる実力者（{rank}ランク・OVR {ovr}）。獲得時は旧所属球団への人的補償が発生するためプロテクト外の若手流出に注意。`,
          `編成メモ：{rank}ランクの大物ターゲット（OVR {ovr}）。人的補償リスクを背負ってでも勝負をかける価値がある優勝請負人候補。`,
        ],
        { rank: player.faRank, ovr },
      );
    }
    return `編成メモ：人的補償不要のCランク銘柄（OVR ${ovr}）。プロテクト枠を痛めずに選手層を底上げできるコストパフォーマンス抜群の選択肢だ。`;
  }

  const origin = player.foreignProfile?.origin ?? '海外';
  if (player.isP) {
    const kmh = velocityToKmh(player.p.vel);
    return `国際スカウト寸評：${origin}出身、最速${kmh}キロの球威が光る${player.role ?? '投手'}（推定OVR ${ovr}）。日本の低めゾーンに順応できれば大きな戦力アップが見込める。`;
  }
  const pw = player.p.pw ?? 50;
  return pw >= 78
    ? `国際スカウト寸評：${origin}出身のパワーヒッター（推定OVR ${ovr}・パワー${pw}）。ツボにハマれば本塁打量産が期待できる大砲候補だ。`
    : `国際スカウト寸評：${origin}出身の実戦派${player.pos ?? '野手'}（推定OVR ${ovr}）。確実性と守備を含めた総合力で日本の野球にも馴染みやすいタイプ。`;
}

// ── #50 ドラフト会議：チーフスカウトによる今年の候補クラス全体総括 ───────────────────

export function describeDraftPoolOverview(
  prospects: readonly Player[],
  year: number,
): { badge: string; summary: string } {
  if (!prospects.length) {
    return { badge: '候補集計中', summary: 'ドラフト候補データを集計しています。' };
  }
  const genCount = prospects.filter((p) => p.generationalTalent).length;
  const eliteCount = prospects.filter((p) => playerCeilingOVR(p) >= 78).length;
  const hsCount = prospects.filter((p) => p.draftOrigin === '高卒').length;
  const uniCount = prospects.filter((p) => p.draftOrigin === '大卒').length;
  const socCount = prospects.filter((p) => p.draftOrigin === '社会人').length;

  const topProspect = [...prospects].sort((a, b) => playerCeilingOVR(b) - playerCeilingOVR(a))[0]!;
  const fastestPit = [...prospects]
    .filter((p) => p.isP)
    .sort((a, b) => (b.p.vel ?? 0) - (a.p.vel ?? 0))[0];
  const maxKmh = fastestPit ? velocityToKmh(fastestPit.p.vel) : 150;

  const decadeTalents = prospects.filter((p) => prospectTalentTier(p) === 'onceADecade').length;
  const badge =
    decadeTalents >= 1
      ? '10年に1人の逸材が現れたドラフト'
      : genCount >= 6
        ? '怪物候補がひしめく豊作年'
        : eliteCount >= 8
          ? '1位候補ひしめく豊作年'
          : uniCount + socCount > hsCount * 1.3
            ? '大卒・社会人即戦力充実年'
            : '高卒ロマン型＆粒揃いクラス';

  const summary = pickTemplate(
    `draft-pool:${year}:${prospects.length}:${topProspect.id}`,
    [
      `チーフスカウト総括：「{year}年ドラフト候補（全{total}名：高卒{hs}・大卒{uni}・社会人{soc}）の目玉は{topName}を筆頭とする上位{elite}名の特Aクラス。投手は最速{kmh}キロの{fastestArm}を筆頭に本格派が揃い、1位入札の重複抽選と外れ1位戦略が明暗を分けます」`,
      `スカウト会議最終報告：「{year}年クラスの市場は高卒{hs}名・大卒{uni}名・社会人{soc}名の計{total}名。看板候補の{topName}には複数球団の競合が必至です。上位でコア候補（将来上限78超が{elite}名）を押さえつつ、中位以降で自球団の手薄ポジションを補う指名が有効です」`,
    ],
    {
      year,
      total: prospects.length,
      hs: hsCount,
      uni: uniCount,
      soc: socCount,
      topName: topProspect.name,
      elite: Math.max(1, eliteCount),
      kmh: maxKmh,
      fastestArm: fastestPit?.hand?.th === '左' ? '左腕' : '右腕',
    },
  );

  return { badge, summary };
}

// ── #51 球団財務カード：球団本部長による経営・動員・懐事情レポート ───────────────────

export function describeClubFinanceNarrative(input: {
  team: Team;
  payroll: number;
  effectiveBudgetAmount: number;
  reserve: number;
  merchandiseRevenue: number;
  popularity: number;
  attendance: number | null;
  year: number;
  /** 8b: FA and foreign signings the club made in the latest winter. */
  winterSignings?: number;
}): string {
  const { team, payroll, effectiveBudgetAmount, reserve, merchandiseRevenue, popularity } = input;
  const room = effectiveBudgetAmount - payroll;
  const attText =
    input.attendance !== null
      ? `1試合平均${input.attendance.toLocaleString('ja-JP')}人の動員と`
      : '';
  const key = `fin-nar:${input.year}:${team.key}:${Math.round(room / 500)}:${popularity}`;

  if (room < 0) {
    // 8b: when the winter's own signings put the payroll over, the memo says so, rather
    // than advising caution about the very market the club has just spent in.
    const signings = input.winterSignings ?? 0;
    if (signings > 0)
      return pickTemplate(
        `${key}:over-signed`,
        [
          `経営管理部メモ：「この冬のFA・新外国人{n}人の獲得で、年俸総額が実質予算を{over}万円超過しています。補強の成果を勝ち星で示し、興行収入で穴を埋めることが求められます」`,
          `球団本部長レポート：「この冬の補強（{n}人）でペイロールが予算を{over}万円上回りました。これ以上の上積みは控え、高年俸選手の整理も視野に入れる局面です」`,
        ],
        { n: signings, over: (-room).toLocaleString('ja-JP') },
      );
    return pickTemplate(
      `${key}:over`,
      [
        `球団本部長レポート：「現在ペイロールが実質予算を{over}万円超過しており台所事情はタイトです。主力維持を優先するなら高年俸ベテランの整理やトレードでの年俸圧縮、さらに上位躍進による興行収入増が不可欠です」`,
        `経営管理部メモ：「大型契約が重なり予算超過状態にあります。新たな大型補強は慎重にならざるを得ず、ドラフトと若手抜擢によるコスト効率の高い戦力維持が求められます」`,
      ],
      { over: (-room).toLocaleString('ja-JP') },
    );
  }

  if (room >= 8000 && reserve >= 3000) {
    return pickTemplate(
      `${key}:rich`,
      [
        `球団本部長レポート：「{attText}グッズ・スポンサー収入（{merch}万円）が好調で、繰越留保{res}万円を含め十分な資金余力があります。主力の複数年引き留めやオフの大型補強にも積極的に打って出られる健全経営です」`,
        `経営管理部メモ：「人気指数{pop}に支えられた堅調な興行と前年から繰り越した留保金により、球界屈指の補強資金を確保しています。勝負所でのFA・助っ人投資に迷いは不要です」`,
      ],
      {
        attText,
        merch: merchandiseRevenue.toLocaleString('ja-JP'),
        res: reserve.toLocaleString('ja-JP'),
        pop: popularity,
      },
    );
  }

  return pickTemplate(
    `${key}:std`,
    [
      `球団本部長レポート：「{attText}収支バランスはおおむね健全な範囲内で推移しています（人気指数 {pop}）。余剰予算の半分は翌年へ繰越留保できるため、無理な散財を避けて勝負年に備えるのも有効な戦略です」`,
      `経営管理部メモ：「年俸総額と予算のバランスが取れた堅実な運営状況です。スター選手の育成で球団人気（現在{pop}）を高めれば、グッズ売上増を通じてさらなる予算拡大の好循環に入れます」`,
    ],
    { attText, pop: popularity },
  );
}

// ── #52 選手詳細モーダル（特殊能力タブ）：特殊能力シナジー＆プレースタイル総合解説 ──

export function describeSpecialAbilitySynergy(player: Player): string | null {
  const specials = player.specials ?? [];
  if (!specials.length) return null;

  const names = specials.map((s) => (SPECIAL_INDEX[s.id] ?? s).n);
  const goldNames = specials
    .filter((s) => (SPECIAL_INDEX[s.id] ?? s).rarity === 'gold')
    .map((s) => (SPECIAL_INDEX[s.id] ?? s).n);
  const highLvCount = specials.filter((s) => specialLevel(player, s.id) >= 3).length;
  const hasAny = (...keywords: string[]) =>
    names.some((n) => keywords.some((kw) => n.includes(kw)));
  const key = `spec-syn:${player.id}:${names.join(',')}`;

  const goldLead =
    goldNames.length >= 2
      ? `金特「${goldNames.slice(0, 2).join('」「')}」を併せ持つ規格外のタレント。`
      : goldNames.length === 1
        ? `象徴となる金特「${goldNames[0]}」が最大の代名詞。`
        : highLvCount >= 2
          ? `高レベルの特殊能力を複数備えた実戦巧者。`
          : '';

  if (player.isP) {
    if (hasAny('ドクターK', '奪三振') && hasAny('豪速球', 'ノビ', '怪物球威')) {
      return `${goldLead}直球の威力系スキルと奪三振スキルが強烈なシナジーを生み、走者を背負った絶体絶命の場面でもバットに当てさせず三振で切り抜けられる支配型ピッチャーだ。`;
    }
    if (hasAny('精密機械', '低め', 'コントロール') && hasAny('打たれ強さ', '尻上がり', '緩急')) {
      return `${goldLead}コーナーを突く制球系スキルと粘り強さが噛み合い、球数を抑えながら長いイニングを大崩れせずにゲームメイクできる職人肌の投球スタイルを確立している。`;
    }
    if (hasAny('守護神', '火消し', '対ピンチ', '回跨ぎ')) {
      return `${goldLead}高レバレッジ場面でこそ真価を発揮するメンタル・救援向きのスキル構成。終盤の1点差マウンドを安心して託せるブルペンの要だ。`;
    }
    return pickTemplate(
      `${key}:pitGen`,
      [
        `{goldLead}「{first}」を軸にした実戦向きのスキル構成で、素の能力値以上にマウンド上での安定感と勝負強さが光る投手。`,
        `{goldLead}「{first}」などの特殊能力が配球のアクセントとなり、要所で打者のタイミングを外せるのが強みだ。`,
      ],
      { goldLead, first: names[0]! },
    );
  }

  if (hasAny('アーチスト', 'パワーヒッター', '広角砲') && hasAny('勝負師', 'チャンス', '威圧感')) {
    return `${goldLead}天性の長打系スキルに好機での集中力が掛け合わさった「最強の4番型」コンボ。相手バッテリーが敬遠すら検討せざるを得ない圧倒的なクラッチ破壊力を誇る。`;
  }
  if (hasAny('安打製造機', 'アベレージヒッター', '広角打法') && hasAny('選球眼', '粘り打ち')) {
    return `${goldLead}広角へのミート技術と選球・粘り系スキルが高次元で融合。簡単にはアウトにならず、出塁率と高打率を同時に叩き出す理想的な好打者スタイルだ。`;
  }
  if (hasAny('電光石火', '盗塁', '走塁') && hasAny('守備職人', 'レーザービーム')) {
    return `${goldLead}走塁系と守備系のスペシャリスト能力を兼備しており、バットが湿っている日でも足とグラブだけでチームの勝率を引き上げられる貢献度の高いプレーヤー。`;
  }
  return pickTemplate(
    `${key}:batGen`,
    [
      `{goldLead}「{first}」をはじめとする特殊能力が試合のここ一番で発動し、カタログスペック以上の働きを見せる実戦型野手だ。`,
      `{goldLead}「{first}」の特性がプレースタイルの核となっており、打線の中で独自の役割と存在感を放っている。`,
    ],
    { goldLead, first: names[0]! },
  );
}

// ── #53 ダッシュボード「直近の試合」ワンポイント戦評 ────────────────────────────────

/**
 * The dashboard's one line on the club's last game. With the box score's pitching lines it
 * can say the winner's starter "made the game" or that a shutout was a relay; without them
 * it says neither.
 */
export function describeLatestGameOneLiner(
  summary: GameSummary & Partial<Pick<GameBoxScore, 'pitcherLines'>>,
  playerTeam: TeamKey,
): string {
  const isHome = summary.homeKey === playerTeam;
  const ownScore = isHome ? summary.homeScore : summary.awayScore;
  const oppScore = isHome ? summary.awayScore : summary.homeScore;
  const oppKey = isHome ? summary.awayKey : summary.homeKey;
  const oppAb = TINFO[oppKey].press;
  const margin = Math.abs(ownScore - oppScore);
  const winPit = decisionPitcherName(summary.decisions.winnerText);
  const svPit = decisionPitcherName(summary.decisions.saveText);
  const key = `latest1:${summary.gameId}:${playerTeam}`;
  const ownPitching = summary.pitcherLines?.filter((line) => line.teamKey === playerTeam);
  // Whether the winning pitcher started (null: the lines are not at hand).
  const winnerStarted = ownPitching
    ? ownPitching.some(
        (line) => line.playerId === summary.decisions.winnerId && line.role === 'start',
      )
    : null;
  const pitchersUsed = ownPitching?.length ?? null;
  const ownRunsIn = (from: number, to: number): number =>
    summary.innings
      .slice(from - 1, to)
      .reduce((sum, inning) => sum + ((isHome ? inning.home : inning.away) ?? 0), 0);
  const scoredMiddleAndLate = ownRunsIn(4, 6) > 0 && ownRunsIn(7, 99) > 0;
  // The innings before the last half: a walk-off from behind turns the game round, one from
  // a tie only breaks it.
  const walkoffFromBehind = (() => {
    const last = summary.innings.at(-1);
    const homeBefore = summary.homeScore - (last?.home ?? 0);
    return homeBefore < summary.awayScore;
  })();

  if (summary.tie) {
    return pickTemplate(
      `${key}:tie`,
      [
        `{oppAb}との総力戦は{own}対{opp}の痛み分け。負けなかった粘りを次戦の白星へつなげたい。`,
        `互いに決定打を許さず{own}―{opp}でドロー決着。リリーフ陣の踏ん張りが光った一戦。`,
      ],
      { oppAb, own: ownScore, opp: oppScore },
    );
  }

  const won = ownScore > oppScore;
  if (won) {
    if (summary.walkoff) {
      return pickCombo2(
        `${key}:woW`,
        applicable([
          `本拠地が揺れた劇的サヨナラ勝利！`,
          `最後の最後に執念が結実したサヨナラ劇！`,
          [`土壇場で試合をひっくり返す歓喜のフィナーレ！`, walkoffFromBehind],
          `ベンチ総出で歓喜の輪が広がるサヨナラ決着！`,
        ]),
        [
          `{oppAb}を土壇場で振り切り、チームのムードは最高潮だ。`,
          `{oppAb}との死闘を制し、勢いに乗る大きな1勝をもぎ取った！`,
          `スタンドの熱狂とともに連勝への追い風が吹き始める！`,
        ],
        { oppAb },
      );
    }
    if (summary.shutoutTeam === playerTeam) {
      return pickCombo2(
        `${key}:soW`,
        applicable([
          `{pitNote}{oppAb}打線を完璧に封じ込める零封勝利！`,
          [`スコアボードにゼロを並べ続ける会心の完封リレー！`, (pitchersUsed ?? 0) >= 2],
          [`スコアボードにゼロを並べ続ける会心の完封劇！`, pitchersUsed === 1],
          `{pitNote}快投で{oppAb}をシャットアウト！`,
          `投手陣の制球と守備の集中力が冴え渡った完封勝ち！`,
        ]),
        applicable([
          `投守のリズムが抜群に噛み合った理想的な白星だ。`,
          `{oppAb}に付け入る隙を一切与えず快勝を収めた。`,
          [`ブルペンの消耗も抑えつつカードの流れを引き寄せた。`, pitchersUsed === 1],
        ]),
        {
          oppAb,
          pitNote: winPit
            ? pitchersUsed === 1
              ? `${winPit}の完封で`
              : pitchersUsed === null
                ? `${winPit}の好投で`
                : `${winPit}らの好投で`
            : '',
        },
      );
    }
    if (margin === 1) {
      return pickCombo2(
        `${key}:1rW`,
        [
          `痺れる1点差ゲームをモノにした！`,
          `接戦での強さを発揮し{own}―{opp}で逃げ切り勝利！`,
          `終盤の息詰まる攻防を制して{own}対{opp}の辛勝！`,
          `虎の子のリードを守り抜く執念の1点差白星！`,
        ],
        [
          `{svNote}{oppAb}の反撃を断ち切る価値ある1勝。`,
          `{svNote}守備と継投の勝利と呼ぶにふさわしい試合運び。`,
          `接戦を拾えたことでチーム全体に大きな自信が宿る。`,
        ],
        {
          oppAb,
          own: ownScore,
          opp: oppScore,
          svNote: svPit ? `最後は${svPit}が締め、` : '',
        },
      );
    }
    if (margin >= 6) {
      return pickCombo2(
        `${key}:bigW`,
        [
          `打線が爆発し{own}得点の圧勝劇！`,
          `序盤から主導権を握り続け{own}―{opp}の大勝！`,
          `つながる打線が止まらず{oppAb}投手陣を粉砕（{own}得点）！`,
        ],
        [
          `{oppAb}を圧倒し、投打ともに文句なしの試合運びを見せた。`,
          `ベンチの雰囲気も最高潮のまま次のカードへ乗り込める。`,
          `主力から控えまで快音が響き、得点力を存分に見せつけた。`,
        ],
        { oppAb, own: ownScore, opp: oppScore },
      );
    }
    return pickCombo2(
      `${key}:stdW`,
      applicable([
        `{pitNote}手堅い加点で{oppAb}に{own}―{opp}で快勝！`,
        [`先発と打線がしっかり噛み合い{own}対{opp}で白星！`, winnerStarted === true],
        `要所を締める落ち着いた試合運びで{oppAb}を撃破！`,
        [`効果的に中押し・ダメ押しを奪い{own}―{opp}で勝利！`, scoredMiddleAndLate],
      ]),
      [
        `良い流れのまま次の試合へ臨める充実の内容だ。`,
        `投打のバランスが取れた理想的な勝ちパターンを描けた。`,
        `着実に貯金を積み上げる大きな1勝となった。`,
      ],
      {
        oppAb,
        own: ownScore,
        opp: oppScore,
        // Only a starter "makes the game"; a reliever who got the win came in and held.
        pitNote: winPit
          ? winnerStarted
            ? `${winPit}が試合を作り、`
            : winnerStarted === false
              ? `救援の${winPit}が流れを渡さず、`
              : ''
          : '',
      },
    );
  }

  // Loss
  if (summary.walkoff) {
    return pickCombo2(
      `${key}:woL`,
      [
        `敵地で痛恨のサヨナラ負け（{own}―{opp}）。`,
        `最終回に捕まり{oppAb}に悔しいサヨナラ決着（{own}対{opp}）。`,
      ],
      [
        `悔しい幕切れとなったが、引きずらずに明日の試合へ切り替えたい。`,
        `終盤の1球の怖さを糧に、ブルペン陣の再整備を図りたい。`,
      ],
      { oppAb, own: ownScore, opp: oppScore },
    );
  }
  if (oppScore > 0 && ownScore === 0) {
    return pickCombo2(
      `${key}:soL`,
      [
        `{oppAb}投手陣の前に無得点と打線が沈黙（0―{opp}）。`,
        `散発に封じ込められ{oppAb}に悔しい完封負け。`,
      ],
      [
        `打順の組み替えや積極策で湿った空気を打破したい。`,
        `相手投手の配球データを洗い直し、次戦の序盤から仕掛けたい。`,
      ],
      { oppAb, opp: oppScore },
    );
  }
  if (margin === 1) {
    return pickCombo2(
      `${key}:1rL`,
      [
        `{oppAb}にあと一本が出ず{own}―{opp}の惜敗。`,
        `終盤まで食い下がったが1点届かず敗戦（{own}対{opp}）。`,
        `走者を出しながらも決定打を欠き{own}―{opp}で競り負けた。`,
      ],
      [
        `紙一重の勝負だけに、次戦での雪辱を期す。`,
        `内容は悪くないだけに、好機での1球の集中力を高めたい。`,
        `最小失点で踏ん張った投手陣に明日はバットで応えたい。`,
      ],
      { oppAb, own: ownScore, opp: oppScore },
    );
  }
  if (margin >= 6) {
    return pickCombo2(
      `${key}:bigL`,
      [
        `{oppAb}打線の猛攻を浴びて{own}―{opp}の苦しい大敗。`,
        `序盤の失点が響き{oppAb}に{own}対{opp}で押し切られた。`,
      ],
      [
        `大量失点の試合こそ翌日に尾を引かない切り替えが肝心だ。`,
        `バッテリーの配球と守備位置を再確認して立て直しを図りたい。`,
      ],
      { oppAb, own: ownScore, opp: oppScore },
    );
  }
  return pickCombo2(
    `${key}:stdL`,
    [
      `{oppAb}に主導権を握られ{own}―{opp}で敗戦。`,
      `中盤の失点が重くのしかかり{oppAb}に{own}対{opp}で屈した。`,
      `反撃及ばず{oppAb}に星を落とす結果（{own}―{opp}）。`,
    ],
    [
      `課題を整理して次の試合でしっかり巻き返したい。`,
      `連敗にしないことがペナントを戦い抜く鉄則だ。`,
      `先制点を奪う攻撃の形を取り戻して流れを変えたい。`,
    ],
    { oppAb, own: ownScore, opp: oppScore },
  );
}

// ── #56 月間MVP選出コメント・祝賀記事 ────────────────────────────────────────────────

export function describeMonthlyMvpBlurb(record: MonthlyMvpRecord): string {
  const club = TINFO[record.teamKey].n;
  const lgLabel = record.league === 'central' ? 'セ・リーグ' : 'パ・リーグ';
  const kindLabel = record.kind === 'bat' ? '打者部門' : '投手部門';
  const key = `mmvp:${record.year}:${record.period}:${record.league}:${record.kind}:${record.playerId}`;
  return pickCombo2(
    key,
    [
      `【{period} 月間MVP】{lgLabel}{kindLabel}は{club}・{name}が受賞！`,
      `{period}の主役は文句なしでこの男！{club}・{name}が{lgLabel}{kindLabel}月間MVPに輝く！`,
      `圧巻の月間スタッツを記録した{club}・{name}が{period}の{lgLabel}{kindLabel}MVPを受賞！`,
    ],
    [
      `期間成績「{summary}」の働きでチームの勝利を牽引した。`,
      `「{summary}」の数字で、同部門の候補たちを上回る評価を集めた。`,
      `好調を維持して「{summary}」をマーク、スタンドのファンを連日熱狂させた勲章だ。`,
    ],
    {
      period: record.period,
      lgLabel,
      kindLabel,
      club,
      name: record.playerName,
      summary: record.summary,
    },
  );
}

// ── #57 若手・中堅の「大覚醒（ブレイクスルー）」ドキュメンタリー寸評 ────────────────

export function describeBreakthroughAwakeningProse(record: BreakthroughEventRecord): string {
  const club = TINFO[record.teamKey].press;
  const key = `brk-prose:${record.playerId}:${record.age}:${record.newCeilingOvr}`;
  return pickCombo2(
    key,
    [
      `【覚醒ドキュメント】地道な鍛錬を続けてきた{club}・{name}（{age}歳）が劇的な変貌を遂げた！`,
      `【ブレイクスルー】一軍・二軍で泥にまみれてきた{club}・{name}（{age}歳）の才能が一気に開花！`,
      `【急成長レポート】「まるで別人のようだ」と首脳陣も目を丸くする{club}・{name}（{age}歳）の大覚醒！`,
    ],
    [
      `フォームの噛み合わせと実戦感覚がピタリと一致し、潜在上限が{oldPot}から{newPot}へ急上昇。一気にチームの主力候補へと躍り出た。`,
      `これまでの壁を突き破る手応えを掴み、将来上限は{oldPot}→{newPot}へ大幅にスケールアップ！シンデレラストーリーが始まる。`,
    ],
    {
      club,
      name: record.playerName,
      age: record.age,
      oldPot: record.oldCeilingOvr,
      newPot: record.newCeilingOvr,
    },
  );
}

// ── #58 球団インフラ・フロント投資診断コメント ───────────────────────────────────────

export function describeFacilityStatusProse(
  team: Team,
  facilities: ClubFacilities,
  year: number,
): string {
  const scoutPow = effectiveScoutingPower(team, facilities);
  const scoutRank = scoutingRankLabel(scoutPow);
  const entries = (['scouting', 'farm', 'medical'] as const).map((k) => ({
    key: k,
    lv: facilities[k],
    label: DEPARTMENT_SHORT_LABELS[k],
  }));
  const best = [...entries].sort((a, b) => b.lv - a.lv)[0]!;
  const totalLv = facilities.scouting + facilities.farm + facilities.medical;
  const key = `fac-prose:${year}:${team.key}:${facilities.scouting}:${facilities.farm}:${facilities.medical}`;

  if (totalLv >= 12) {
    return `球団経営統括レポート：「${best.label}（Lv${best.lv}）をはじめ全設備が12球団屈指の水準（スカウト力 ${scoutPow}・${scoutRank.rank}評価）に達しています。発掘・育成・コンディショニングの好循環が常勝軍団の礎を支えています」`;
  }
  return pickTemplate(
    key,
    [
      `フロント編成部メモ：「現在の当球団スカウト力は{scoutPow}（{rank}ランク：{rankLabel}）。繰越留保金や余剰予算を『スカウト網』『二軍施設』『メディカル』へ計画投資することで、数年先まで効き続ける球団基盤を築けます」`,
      `球団インフラ診断：「設備投資の筆頭は{bestLabel}（Lv{bestLv}）、スカウト調査力は{scoutPow}（{rank}評価）です。常勝と世代交代を両立させるには、黒字年の留保金を設備アップグレードへ回すのが効果的です」`,
    ],
    {
      scoutPow,
      rank: scoutRank.rank,
      rankLabel: scoutRank.label,
      bestLabel: best.label,
      bestLv: best.lv,
    },
  );
}

// ── #59 選手成績スプリット（対左右・得点圏）アナリスト短評 ──────────────────────────

export function describePlayerSplitsDiagnostic(player: Player, stats: PlayerStats): string | null {
  const vsRAb = stats.vsRAb ?? 0;
  const vsLAb = stats.vsLAb ?? 0;
  const rispAb = stats.rispAb ?? 0;
  if (vsRAb + vsLAb < 15) return null;

  const vsRAvg = vsRAb > 0 ? (stats.vsRH ?? 0) / vsRAb : 0;
  const vsLAvg = vsLAb > 0 ? (stats.vsLH ?? 0) / vsLAb : 0;
  const rispAvg = rispAb > 0 ? (stats.rispH ?? 0) / rispAb : null;
  const key = `split-diag:${player.id}:${vsRAb}:${vsLAb}:${rispAb}`;

  if (stats.type === 'bat') {
    const baseAvg = stats.ab > 0 ? stats.h / stats.ab : 0;
    if (rispAb >= 12 && rispAvg !== null && rispAvg - baseAvg >= 0.045) {
      return pickVariant(`${key}:clutchBat`, [
        `アナリスト分析：走者を二・三塁に置いた場面で打率${formatRate(rispAvg)}と抜群の勝負強さを発揮！好機でギアが上がる頼れるクラッチヒッターだ。`,
        `データ班メモ：通常時以上に得点圏（${formatRate(rispAvg)}）で無類の集中力を誇る。中軸・勝負所の代打で最も怖い存在。`,
      ]);
    }
    if (vsLAb >= 10 && vsRAb >= 10 && Math.abs(vsLAvg - vsRAvg) >= 0.055) {
      const strongSide = vsLAvg > vsRAvg ? '左投手' : '右投手';
      const strongRate = formatRate(Math.max(vsLAvg, vsRAvg));
      return `アナリスト分析：対${strongSide}で打率${strongRate}と顕著な好相性を記録。相手先発の左右に合わせた打順・プラトーン起用でさらに真価を発揮する。`;
    }
    return `アナリスト分析：左右の投手どちらに対しても大きな苦を作らず（対右${formatRate(vsRAvg)}／対左${formatRate(vsLAvg)}）、年間を通して計算しやすい打撃内容だ。`;
  }

  // Pitcher splits
  if (rispAb >= 10 && rispAvg !== null && rispAvg <= 0.215) {
    return `アナリスト分析：得点圏での被打率${formatRate(rispAvg)}と驚異の粘り腰！走者を背負ってから一段ギアを上げられるピンチに強い投球が光る。`;
  }
  if (vsLAb >= 10 && vsRAb >= 10 && Math.abs(vsLAvg - vsRAvg) >= 0.055) {
    const toughSide = vsLAvg < vsRAvg ? '左打者' : '右打者';
    const toughRate = formatRate(Math.min(vsLAvg, vsRAvg));
    return `アナリスト分析：対${toughSide}を被打率${toughRate}に封じ込めており、終盤のワンポイントや相手主砲にぶつける継投でも頼りになる。`;
  }
  return `アナリスト分析：対右（被打率${formatRate(vsRAvg)}）・対左（被打率${formatRate(vsLAvg)}）ともに偏りの少ない安定した配球を組み立てられている。`;
}

// ── #60 ドラフト候補スカウト調査・確度コメント ───────────────────────────────────────

export function describeScoutUncertaintyNote(
  view: ClubProspectScoutView,
  prospect: Player,
): string {
  const key = `scout-unc:${view.teamKey}:${prospect.id}:${view.confidenceTier}`;
  if (view.confidenceTier === 'S') {
    return pickVariant(`${key}:S`, [
      '担当スカウト報告：「全国舞台での実戦映像と計測データが豊富に揃っており、現在の実力・伸びしろともに極めて高い確度で裏付けが取れています」',
      '調査部コメント：「大舞台での実績十分。アマ球界トップクラスの評価に疑いの余地はなく、計算できる指名候補です」',
    ]);
  }
  if (view.confidenceTier === 'A') {
    return pickVariant(`${key}:A`, [
      '担当スカウト報告：「複数回の密着視察で長所と課題をしっかり把握できています。大きな見立て違いのリスクは低い候補です」',
      '調査部コメント：「トラックマン計測値と実戦内容が一致しており、プロ入り後の青写真を描きやすい有望株です」',
    ]);
  }
  if (view.confidenceTier === 'B') {
    return pickVariant(`${key}:B`, [
      '担当スカウト報告：「光る素材は間違いありませんが、対戦レベルや金属バット補正の分だけプロ適応後に上下の振れ幅が残ります」',
      '調査部コメント：「球団ごとに将来性の見立てが割れやすいタイプ。育成環境次第で化ける余地も課題も同居しています」',
    ]);
  }
  return pickVariant(`${key}:C`, [
    '担当スカウト報告：「全国大会でのサンプルが少なく未知数の原石です。大化けのロマンを秘める一方、見立て誤差も大きいハイリスク・ハイリターン枠です」',
    '調査部コメント：「視察機会が限られており評価レンジは広めです。スカウト網を強化すればこうした隠し玉の真贋をより正確に見抜けます」',
  ]);
}

// ── #61 功労者の「引退メモリアルカード」献辞 ─────────────────────────────────────────

export function describeLegendRetirementMemorial(input: {
  player: Player;
  teamKey: TeamKey;
  seasons: number;
  careerWar: number;
  careerLine: string;
  titles: readonly string[];
  careerHighLine?: string | null;
  year: number;
}): { badge: string; headline: string; body: string } {
  const club = TINFO[input.teamKey].n;
  const jersey =
    input.player.jerseyNumber !== undefined ? `背番号${input.player.jerseyNumber}・` : '';
  const warText = formatWar(input.careerWar);
  const titleNote = input.titles.length
    ? `主要タイトル（${input.titles.slice(0, 3).join('・')}）にも輝き、`
    : '';
  const highNote = input.careerHighLine ? `絶頂期の${input.careerHighLine}をはじめ、` : '';
  const key = `memorial:${input.year}:${input.player.id}:${input.seasons}`;

  const badge =
    input.careerWar >= 35 || input.titles.length >= 3
      ? '球団史に刻まれる不世出のレジェンド'
      : input.seasons >= 14
        ? '一時代を支えたフランチャイズの象徴'
        : '記憶と記録に残る功労者';

  const headline = pickTemplate(
    `${key}:head`,
    [
      `ありがとう{jersey}{name}――実働{seasons}年、{club}を彩った誇り高き野球人生に幕`,
      `惜別の最終章：{jersey}{name}（実働{seasons}季・通算WAR {war}）がユニフォームを脱ぐ`,
      `スタンド総立ちの花道――{club}を支え抜いた功労者・{jersey}{name}が現役引退`,
    ],
    { jersey, name: input.player.name, seasons: input.seasons, club, war: warText },
  );

  const body = pickCombo2(
    `${key}:body`,
    [
      `実働${input.seasons}シーズンにわたり積み上げた記録は「${input.careerLine}」（通算WAR ${warText}）。`,
      `苦しい時代も歓喜の瞬間もグラウンドに立ち続け、通算「${input.careerLine}」（WAR ${warText}）の金字塔を打ち立てた。`,
    ],
    [
      `${highNote}${titleNote}その背中は若手たちの確かな道標となって次の世代へ受け継がれていく。`,
      `${highNote}${titleNote}本拠地に響いた万雷の拍手とコールは、これからもファンの胸に生き続けるだろう。`,
    ],
  );

  return { badge, headline, body };
}
