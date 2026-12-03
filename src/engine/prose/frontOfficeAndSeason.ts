import { CENTRAL, PACIFIC, TINFO } from '../../data';
import { ALL_STAR_SELECTION_LABEL, type AllStarSelection } from '../allStar';
import type { ClubPlanMode } from '../clubPlan';
import type { ForeignLifecycleEvent } from '../offseason';
import type { ManagerGrade, ManagerSeason } from '../management';
import { pennantRace } from '../pennantRace';
import { displayOVR } from '../ratings';
import { formatWar } from '../sabermetrics';
import { qualifiesForRate } from '../statsQualification';
import type { ClubStrengthReport } from '../teamAnalysis';
import type {
  AccumulatedStats,
  InjuryEvent,
  Player,
  ScheduleGame,
  StandingRecord,
  TeamKey,
  Teams,
  TrainPolicyId,
} from '../types';
import { pickTemplate, pickVariant } from './templateEngine';

/** #21: Rival GM direct trade negotiation dialogue for user proposals. */
export function buildGmTradeDialogue(input: {
  partnerTeam: TeamKey;
  verdict: 'accept' | 'close' | 'reject';
  partnerPlanMode?: ClubPlanMode;
  reasons: readonly string[];
  userGiveNames: readonly string[];
  partnerGiveNames: readonly string[];
}): string {
  const club = TINFO[input.partnerTeam].ab;
  const giveStr = input.userGiveNames.join('・') || '提示選手';
  const askStr = input.partnerGiveNames.join('・') || '対象選手';
  const key = `gm:${input.partnerTeam}:${input.verdict}:${giveStr}:${askStr}`;

  if (input.verdict === 'accept') {
    if (input.partnerPlanMode === 'rebuild') {
      return pickTemplate(
        `${key}:accRebuild`,
        [
          `{club}GM「次世代を見据える当球団にとって、{giveStr}は非常に魅力的なパッケージだ。喜んでこのトレードを成立させよう！」`,
          `{club}GM「将来の軸になる戦力が手に入る良い提案だ。{askStr}を送り出すのは寂しいが、合意させてもらうよ。」`,
        ],
        { club, giveStr, askStr },
      );
    }
    return pickTemplate(
      `${key}:accStd`,
      [
        `{club}GM「ちょうど補強したかったポジションに{giveStr}がピタリと噛み合う。双方にメリットのある好条件だ、ぜひ成立させよう！」`,
        `{club}GM「現場の首脳陣とも意見が一致したよ。{giveStr}を迎え入れられるなら文句なしだ、契約書にサインしよう。」`,
      ],
      { club, giveStr },
    );
  }

  if (input.verdict === 'close') {
    return pickTemplate(
      `${key}:close`,
      [
        `{club}GM「悪くない着眼点だが、{askStr}を手放すにはあと一歩決め手が足りない。もう一段上の実戦級か若手を添えてもらえないか？」`,
        `{club}GM「交渉のテーブルには乗る提案だ。ただ現場を納得させるには、こちらの補強ポイントにもう少し寄せてほしいところだね。」`,
      ],
      { club, askStr },
    );
  }

  const isProtected = input.reasons.some((r) => r.includes('プロテクト'));
  if (isProtected) {
    return `${club}GM「申し訳ないが、${askStr}は当球団の看板・コア戦力としてプロテクト対象だ。どんな条件でも放出には応じられないよ。」`;
  }

  return pickTemplate(
    `${key}:rej`,
    [
      `{club}GM「率直に言って、{askStr}の戦力価値と提示された条件の釣り合いが取れていない。このままでは呑めないな。」`,
      `{club}GM「うちの編成方針とは合わない提案だ。{askStr}を動かすつもりは今のところないよ。」`,
    ],
    { club, askStr },
  );
}

/** #21: CPU incoming trade offer pitch quote. */
export function buildIncomingOfferPitch(offer: {
  id: string;
  fromTeam: TeamKey;
  give: readonly Player[];
  receive: readonly Player[];
  plan?: ClubPlanMode;
  reason?: string;
}): string {
  const club = TINFO[offer.fromTeam].ab;
  const giveNames = offer.give.map((p) => p.name).join('・');
  const recvNames = offer.receive.map((p) => p.name).join('・');
  const planTone =
    offer.plan === 'contend'
      ? '今季の勝負を懸けるため即戦力がどうしても欲しい'
      : offer.plan === 'rebuild'
        ? 'チームの若返りを進める中で編成を見直している'
        : 'お互いの弱点を補い合えると考えた';

  return `${club}GM「${planTone}。貴球団の${recvNames}を譲っていただけるなら、うちからは${giveNames}を送り出す用意がある。前向きに検討してもらえないか。」`;
}

/** #22: FA declaration & signing press conference player quotes. */
export function buildFaPressQuote(input: {
  player: Player;
  fromTeam?: TeamKey | null;
  toTeam: TeamKey;
  salary?: number;
}): string {
  const toClub = TINFO[input.toTeam].n;
  const isRetention = input.fromTeam === input.toTeam;
  const key = `fa:${input.player.id}:${input.toTeam}:${input.salary ?? 0}`;

  if (isRetention) {
    return pickTemplate(
      `${key}:stay`,
      [
        `「他球団からの評価もありがたかったですが、やはり育ててもらった{toClub}のファンの前で優勝したい気持ちが勝りました。」`,
        `「このユニフォームに強い愛着があります。残留を決めたからには、来季キャリア最高の成績で恩返しします！」`,
      ],
      { toClub },
    );
  }

  if (input.player.age >= 31) {
    return pickTemplate(
      `${key}:ring`,
      [
        `「野球人生の集大成として、新しい環境で自分の力を試したかった。{toClub}の『どうしても力が必要だ』という熱意に心を動かされました。」`,
        `「これまで培った経験をすべて{toClub}に注ぎ込み、1つでも多くの勝利と優勝に貢献する覚悟です！」`,
      ],
      { toClub },
    );
  }

  return pickTemplate(
    `${key}:prime`,
    [
      `「一番最初に熱心に声をかけてくれた{toClub}でプレーする決断をしました。重圧を力に変えて結果で応えます！」`,
      `「新しい挑戦にワクワクしています。{toClub}の本拠地でファンの皆さんに一日も早く認めてもらえるよう全力で戦います！」`,
    ],
    { toClub },
  );
}

/** #23: Contract renewal mini-presser ("1億円突破", "5億円突破", big raise, steep cut). */
export function buildContractRenewalNote(
  player: Player,
  oldSalary: number,
  newSalary: number,
  year: number,
): { badge: string; quote: string } | null {
  if (oldSalary <= 0 && newSalary <= 0) return null;
  const diff = newSalary - oldSalary;
  const key = `contract:${year}:${player.id}:${newSalary}`;

  if (oldSalary < 10000 && newSalary >= 10000) {
    return {
      badge: '大台1億円突破！',
      quote: pickVariant(`${key}:1oku`, [
        '「プロに入った時からの目標だった1億円の大台に届いて素直にうれしいです。ここがゴールではなく、来季さらに数字を伸ばします！」',
        '「しっかり評価していただきました。金額に見合うだけの責任感を持って、来季は全試合でチームを引っ張ります！」',
      ]),
    };
  }

  if (oldSalary < 50000 && newSalary >= 50000) {
    return {
      badge: '超一流5億円到達！',
      quote:
        '「球界トップクラスの評価をいただき身が引き締まる思いです。チームの顔として優勝請負人の働きを見せます！」',
    };
  }

  if (diff >= 4000) {
    return {
      badge: `大幅増額（+${(diff / 10000).toFixed(1)}億円）`,
      quote:
        '「想像以上の高い評価をしてもらえました。オフはしっかり体を鍛え直して、連覇・頂点に貢献したいです。」',
    };
  }

  if (diff <= -2500) {
    return {
      badge: '減額更改・雪辱誓う',
      quote:
        '「悔しいシーズンになってしまったので当然の査定です。この悔しさをバネに、来季は必ず見返せるようキャンプ初日からアピールします。」',
    };
  }

  return null;
}

/** #24: New foreign player arrival press conference quote & Year-2 NPB adaptation note. */
export function buildForeignArrivalQuote(player: Player, teamKey: TeamKey): string {
  const origin = player.foreignProfile?.origin ?? 'アメリカ';
  const club = TINFO[teamKey].n;
  const key = `foreign:arr:${player.id}:${teamKey}`;

  if (
    origin === 'ドミニカ共和国' ||
    origin === 'ベネズエラ' ||
    origin === 'キューバ' ||
    origin === 'メキシコ'
  ) {
    return pickTemplate(
      `${key}:latin`,
      [
        `「コンニチハ！日本の繊細でレベルの高い野球にずっと憧れていた。{club}の熱いファンの前でアグレッシブにプレーしてタイトルを狙うよ！」`,
        `「家族も日本での生活をとても楽しみにしている。自分のフルスイング・全力投球で{club}にたくさんの勝利を届けたい。バモス！」`,
      ],
      { club },
    );
  }

  if (origin === '韓国' || origin === '台湾') {
    return pickTemplate(
      `${key}:asia`,
      [
        `「以前から映像で見ていたNPBの舞台に挑戦できて光栄です。日本の配球にいち早く適応し、{club}の勝利のピースになります！」`,
        `「アジアの隣国から来た分、環境にもすぐ馴染めると思います。1試合でも早く一軍の戦力として貢献したいです！」`,
      ],
      { club },
    );
  }

  return pickTemplate(
    `${key}:na`,
    [
      `「伝統ある{club}の一員になれてエキサイトしているよ。日本のストライクゾーンと変化球をしっかり研究して、ベストパフォーマンスを見せる！」`,
      `「日本のファンの熱狂的な応援はアメリカでも有名だ。チームのチャンピオンシップ獲得のためにハードワークを約束するよ！」`,
    ],
    { club },
  );
}

/** #24: Year-2+ foreign player adaptation commentary. */
export function buildForeignAdaptationNote(event: ForeignLifecycleEvent): string {
  if (event.type === 'adaptation') {
    const gained = event.adaptationAfter > event.adaptationBefore;
    return gained
      ? `${event.name}は来日${event.npbSeasons + 1}年目を迎え、日本の配球傾向とストライクゾーンへの順応が一気に進んだ。来季はさらなる爆発が期待される。`
      : `${event.name}はNPB${event.npbSeasons + 1}年目のシーズンへ向け、独自の調整でコンディションを整えている。`;
  }
  if (event.type === 'renewed') {
    return `${event.name}が残留契約に合意。日本の野球に慣れた頼れる助っ人として来季も戦力となる。`;
  }
  return `${event.name}が新天地での挑戦へ向けて動き出した。`;
}

/** #25: Expanded Owner direct season evaluation quote. */
export function buildOwnerVerdictQuote(
  evaluation: ManagerSeason | null,
  trust: number,
  teamKey: TeamKey,
): string {
  const club = TINFO[teamKey].n;
  if (!evaluation) {
    return trust >= 75
      ? `オーナー「これまでの手腕には全幅の信頼を置いている。${club}のさらなる黄金期を築いてくれ。」`
      : trust <= 35
        ? `オーナー「ファンもフロントも厳しい目を向けているぞ。結果で周囲を黙らせてほしい。」`
        : `オーナー「設定した今季目標の達成を期待している。現場の采配は君に任せたよ。」`;
  }

  const grade: ManagerGrade = evaluation.grade;
  const key = `owner:${evaluation.year}:${teamKey}:${grade}`;
  if (evaluation.postseason === 'champion') {
    return `オーナー「悲願の日本一達成、本当によくやってくれた！興行もグッズ売上も最高潮だ。来季の編成予算も最大限バックアップするぞ！」`;
  }
  if (grade === 'S') {
    return pickVariant(`${key}:S`, [
      `オーナー「下馬評を覆す見事な采配だった！スタンドの活気も素晴らしいし、来季の補強資金を上積みしよう。」`,
      `オーナー「文句なしのS評価だ。若手と主力をうまく噛み合わせてくれた手腕に深く感謝しているよ。」`,
    ]);
  }
  if (grade === 'A') {
    return `オーナー「掲げた目標（${evaluation.targetLabel}）以上の結果を残してくれた。この安定感を維持して、来季はさらなる高みを目指してくれ。」`;
  }
  if (grade === 'B') {
    return `オーナー「まずは課したノルマ（${evaluation.targetLabel}）をクリアしてくれて安堵している。オフの補強ポイントを精査して一歩上を狙おう。」`;
  }
  if (grade === 'C') {
    return `オーナー「目標の${evaluation.targetLabel}に届かなかったのは残念だ。敗因を冷静に分析し、来季は必ず巻き返してもらいたい。」`;
  }
  return `オーナー「ファンの期待を大きく裏切る厳しい順位（${evaluation.finalRank}位）だ。予算面も厳しく査定せざるを得ない。背水の陣で立て直しを頼む。」`;
}

/** #29: All-Star selection spotlight blurb. */
export function buildAllStarSelectionBlurb(
  selection: AllStarSelection,
  player?: Player | null,
): string {
  const club = TINFO[selection.teamKey].ab;
  const kindLabel = ALL_STAR_SELECTION_LABEL[selection.kind];
  if (selection.kind === 'fan') {
    const votesStr = selection.votes ? `${selection.votes.toLocaleString()}票` : '多数の支持';
    return `${club}・${selection.name}が${selection.position}部門で${votesStr}を集め堂々のファン投票選出！真夏の球宴でも華のあるプレーに注目だ。`;
  }
  if ((player?.age ?? 26) <= 22) {
    return `新星・${selection.name}（${club}）が前半戦の躍進で${kindLabel}に抜擢！フレッシュな全力プレーで球宴を盛り上げる。`;
  }
  return `前半戦の好成績が光った${club}・${selection.name}が${kindLabel}（${selection.position}）で選出。セ・パのスターが集う夢舞台へ臨む。`;
}

/** #30: Always-on Dashboard Pennant Race Live Narration banner. */
export function buildPennantRaceNarration(input: {
  playerTeam: TeamKey;
  standings: Record<TeamKey, StandingRecord>;
  schedule: readonly ScheduleGame[];
  year: number;
}): { tag: string; headline: string; detail: string } {
  const { playerTeam, standings, schedule, year } = input;
  const club = TINFO[playerTeam].n;
  const clubAb = TINFO[playerTeam].ab;
  const leagueKeys = CENTRAL.includes(playerTeam) ? CENTRAL : PACIFIC;
  const leagueLabel = CENTRAL.includes(playerTeam) ? 'セ・リーグ' : 'パ・リーグ';
  const playedCount = schedule.filter(
    (g) => g.played && (g.homeKey === playerTeam || g.awayKey === playerTeam),
  ).length;
  const nextGame = schedule.find((g) => !g.played);
  const st = standings[playerTeam] ?? { w: 0, l: 0, d: 0, rs: 0, ra: 0, g: 0, rank: 1 };
  const rank = st.rank ?? 1;
  const raceMap = schedule.length ? pennantRace([...schedule], leagueKeys) : null;
  const myRace = raceMap?.[playerTeam];
  const leaderKey =
    [...leagueKeys].sort((a, b) => (standings[a]?.rank ?? 6) - (standings[b]?.rank ?? 6))[0] ??
    playerTeam;
  const leaderRace = raceMap?.[leaderKey];

  if (playedCount === 0) {
    return {
      tag: `${year}年 球春到来`,
      headline: `いよいよ開幕！${club}の143試合の戦いが始まる`,
      detail: `春季キャンプとオープン戦を経て準備完了。開幕ダッシュで${leagueLabel}の主導権を握りたい。`,
    };
  }

  if (!nextGame) {
    return {
      tag: `${year}年 レギュラーシーズン終了`,
      headline: `${club}は${st.w}勝${st.l}敗${st.d}分（${rank}位）で全日程を完走！`,
      detail:
        rank <= 3
          ? 'クライマックスシリーズ・日本一を懸けた短期決戦の舞台へ進む。'
          : '1年間の戦いを糧に、来季の巻き返しへ向けたオフシーズン編成が始まる。',
    };
  }

  const month = Number(nextGame.date.slice(5, 7));

  if (myRace?.clinchedPennant) {
    return {
      tag: 'リーグ優勝決定！',
      headline: `祝・ペナント制覇！${club}は残り${myRace.remaining}試合を消化しつつ短期決戦へ調整`,
      detail: `現在${st.w}勝${st.l}敗。主力休養と個人タイトル争いの両立を図りながら10月の決戦に備えたい。`,
    };
  }

  if (rank === 1 && myRace?.magic !== null && myRace?.magic !== undefined && myRace.magic > 0) {
    return {
      tag: `優勝マジック「${myRace.magic}」点灯中`,
      headline: `首位快走の${clubAb}！歓喜のゴールテープまでマジック${myRace.magic}（残り${myRace.remaining}試合）`,
      detail: `1つ勝つごとにカウントダウンが進む終盤戦。プレッシャーをはねのけ一気に駆け抜けたい。`,
    };
  }

  if (month <= 4) {
    return {
      tag: '春の序盤戦レポート',
      headline: `開幕${playedCount}試合消化、${clubAb}は現在${rank}位（${st.w}勝${st.l}敗）`,
      detail:
        rank <= 2
          ? '投打が噛み合い好スタートに成功！この勢いのまま春先の貯金を積み上げたい。'
          : 'まだ序盤戦、先発ローテと打線の組み替えで早めのリズム修正を図りたい時期だ。',
    };
  }

  if (nextGame.isInterleague || (month === 5 && playedCount >= 38)) {
    return {
      tag: '交流戦シーズン',
      headline: `鬼門か飛躍か――セ・パ交流戦の真っ只中（現在${leagueLabel}${rank}位・${st.w}勝${st.l}敗）`,
      detail:
        '普段対戦しない他リーグの強打者・剛腕とのカードが続く。ここでの勝ち越しが夏場の順位を左右する。',
    };
  }

  if (month === 7 || month === 8) {
    const gbText = rank === 1 ? '首位をキープ' : `首位・${TINFO[leaderKey].ab}と${st.gb ?? '-'}差`;
    return {
      tag: '真夏の総力戦・長期ロード',
      headline: `酷暑の${month}月戦線！${clubAb}は${rank}位（${gbText}）で勝負の夏場へ`,
      detail:
        '先発・中継ぎともに疲労が溜まりやすい季節。一軍・二軍の入れ替えと休養管理がペナントの生命線になる。',
    };
  }

  // September - October stretch run
  if (rank <= 3) {
    const leaderMagicNote =
      rank > 1 && leaderRace?.magic
        ? `首位・${TINFO[leaderKey].ab}にM${leaderRace.magic}が灯る中、`
        : '';
    return {
      tag: '秋の最終決戦（9・10月）',
      headline: `${leaderMagicNote}${clubAb}は現在Aクラス${rank}位（残り${myRace?.remaining ?? 0}試合）！`,
      detail:
        rank === 1
          ? '1敗も許されないヒリつく首位攻防！継投も代打も惜しみなく投入する勝負所だ。'
          : '逆転Vへの望みとCS本拠地開催権を懸け、直接対決にすべてをぶつける終盤戦！',
    };
  }

  return {
    tag: '終盤CS争いサバイバル',
    headline: `${clubAb}は現在${rank}位（残り${myRace?.remaining ?? 0}試合）――意地の終盤戦`,
    detail: myRace?.eliminatedClimax
      ? 'CS進出の可能性は潰えたが、来季につながる若手の実戦抜擢と個人タイトル後押しに注力したい。'
      : '3位Aクラス滑り込みへまだ望みは残っている！1戦必勝で連勝街道をつくりたい。',
  };
}

/** #32: September+ Individual Title Race Dead-Heat Ticker. */
export function buildTitleDeadHeatAlerts(input: {
  teams: Teams;
  schedule: readonly ScheduleGame[];
  stats: AccumulatedStats;
}): string[] {
  const played = input.schedule.filter((g) => g.played);
  if (played.length < 480) return []; // Show from mid/late August onward (~80+ games per club)

  const alerts: string[] = [];
  const checkLeague = (lgName: string, leagueKeys: readonly TeamKey[]) => {
    const teamGamesPlayed = Math.max(
      1,
      Math.round(
        leagueKeys.reduce(
          (sum, tk) =>
            sum +
            input.schedule.filter((g) => g.played && (g.homeKey === tk || g.awayKey === tk)).length,
          0,
        ) / leagueKeys.length,
      ),
    );

    const batters: Array<{
      name: string;
      ab: string;
      avg: number;
      hr: number;
      rbi: number;
      qual: boolean;
    }> = [];
    const pitchers: Array<{
      name: string;
      ab: string;
      w: number;
      sv: number;
      k: number;
      era: number;
      qual: boolean;
    }> = [];

    for (const tk of leagueKeys) {
      const club = input.teams[tk];
      for (const f of club.fielders) {
        const st = input.stats[f.id];
        if (!st || st.type !== 'bat' || st.ab <= 0) continue;
        const qual = qualifiesForRate(st, teamGamesPlayed);
        batters.push({
          name: f.name,
          ab: TINFO[tk].ab,
          avg: st.h / st.ab,
          hr: st.hr,
          rbi: st.rbi,
          qual,
        });
      }
      for (const p of club.pitchers) {
        const st = input.stats[p.id];
        if (!st || st.type !== 'pit' || st.ip3 <= 0) continue;
        const qual = qualifiesForRate(st, teamGamesPlayed);
        pitchers.push({
          name: p.name,
          ab: TINFO[tk].ab,
          w: st.w,
          sv: st.sv,
          k: st.k,
          era: (st.er * 27) / st.ip3,
          qual,
        });
      }
    }

    const qualBat = batters.filter((b) => b.qual).sort((a, b) => b.avg - a.avg);
    if (qualBat.length >= 2 && qualBat[0]!.avg - qualBat[1]!.avg <= 0.008) {
      const a = qualBat[0]!;
      const b = qualBat[1]!;
      const rin = Math.round((a.avg - b.avg) * 1000);
      alerts.push(
        `【${lgName}首位打者デッドヒート】${a.name}（${a.ab}・${a.avg.toFixed(3).replace(/^0/, '')}）と${b.name}（${b.ab}・${b.avg.toFixed(3).replace(/^0/, '')}）がわずか${rin}厘差の熾烈な争い！`,
      );
    }

    const byHr = [...batters].sort((a, b) => b.hr - a.hr);
    if (byHr.length >= 2 && byHr[0]!.hr >= 15 && byHr[0]!.hr - byHr[1]!.hr <= 2) {
      const a = byHr[0]!;
      const b = byHr[1]!;
      alerts.push(
        `【${lgName}本塁打王争い】トップ${a.name}（${a.ab}・${a.hr}本）と${b.name}（${b.ab}・${b.hr}本）が${a.hr === b.hr ? '同数並走' : `${a.hr - b.hr}本差`}の大接戦！`,
      );
    }

    const byWins = [...pitchers].sort((a, b) => b.w - a.w);
    if (byWins.length >= 2 && byWins[0]!.w >= 9 && byWins[0]!.w - byWins[1]!.w <= 1) {
      const a = byWins[0]!;
      const b = byWins[1]!;
      alerts.push(
        `【${lgName}最多勝レース】${a.name}（${a.ab}・${a.w}勝）と${b.name}（${b.ab}・${b.w}勝）が${a.w === b.w ? 'トップタイ' : '1勝差'}で最終盤へ！`,
      );
    }
  };

  checkLeague('セ', CENTRAL);
  checkLeague('パ', PACIFIC);
  return alerts.slice(0, 4);
}

/** #33: Mid-season growth & veteran fatigue narrative context. */
export function describeMidSeasonShiftReason(shift: {
  playerId: string;
  playerName: string;
  age: number;
  deltaOvr: number;
  summary: string;
  checkpoint: 'interleague' | 'lateSummer';
}): string {
  const cpLabel = shift.checkpoint === 'interleague' ? '交流戦期間の一軍実戦' : '真夏の連戦';
  if (shift.summary.includes('実戦成長') || shift.deltaOvr > 0) {
    return `${cpLabel}でプロの球筋と勝負勘を掴み、${shift.summary}（OVR ${shift.deltaOvr >= 0 ? `+${shift.deltaOvr}` : shift.deltaOvr}）の手応え！`;
  }
  return `長丁場の${cpLabel}による蓄積疲労が見られ、${shift.summary}。休養日を挟んだ起用ケアも検討したい。`;
}

/** #34: Coach training-policy commentary in offseason development notices & training UI. */
export function describeCoachTrainingComment(policy: TrainPolicyId, deltaOvr: number): string {
  if (policy === 'balanced') {
    return deltaOvr >= 3
      ? 'コーチ評「基礎体力から実戦技術までバランス良く底上げできた充実のキャンプだった。」'
      : 'コーチ評「大きな偏りなく全体メニューを消化し、シーズンを戦う土台を整えている。」';
  }
  const map: Record<Exclude<TrainPolicyId, 'balanced'>, string> = {
    power:
      'コーチ評「連日のロングティーとウエイト強化で、打球の初速と角度が目に見えて変わったぞ。」',
    contact:
      'コーチ評「徹底した逆方向打ちと緩急対応マシン練習で、バットコントロールに磨きがかかった。」',
    speed:
      'コーチ評「スタート姿勢と帰塁・ベースランニングを徹底的に鍛え、一歩目の切れが増している。」',
    defense:
      'コーチ評「特守での泥まみれの反復練習が実を結び、ゴロへの入り方と送球の安定感が向上した。」',
    velocity:
      'コーチ評「下半身主導のフォーム改造と出力強化がハマり、直球の球威が一段上がったな。」',
    control:
      'コーチ評「ブルペンでの徹底した低め・コーナーへの投げ込みで、リリースの再現性が高まった。」',
    stamina_t:
      'コーチ評「走り込みと投げ込みの量を増やし、終盤でも球威が落ちないタフな体を作れた。」',
  };
  return map[policy];
}

/** #36: Contextual injury description flavor & star-player return welcome notice. */
export function describeInjuryContext(injury: InjuryEvent): string {
  const key = `inj:${injury.playerId}:${injury.days}:${injury.severity}`;
  if (injury.isP) {
    if (injury.severity === 'heavy') {
      return pickVariant(`${key}:pH`, [
        '登板後に強い張りを訴えて精密検査を受け、長期のリハビリプログラムに入ることとなった。',
        '投球フォームのバランスを崩した際に患部を痛め、今季の戦線から長期離脱を余儀なくされた。',
      ]);
    }
    if (injury.severity === 'mid') {
      return 'ブルペン調整中に違和感を覚え、大事を取って登録抹消・ノースロー調整に入る。';
    }
    return '連戦による軽度の張りが見られるため、無理をさせず短期のコンディショニング調整を行う。';
  }

  if (injury.severity === 'heavy') {
    return pickVariant(`${key}:bH`, [
      '全力疾走・交錯プレーの際に患部を強く痛め、長期離脱の痛いアクシデントとなった。',
      'フルスイング後の強い痛みにより戦線離脱。代役メンバーの奮起が急務となる。',
    ]);
  }
  if (injury.severity === 'mid') {
    return '守備・走塁中に違和感を訴えて途中交代。数週間の別メニュー調整で回復を待つ。';
  }
  return '軽度のコンディション不良のため、数日間の休養と治療で早期復帰を見込む。';
}

export function describeInjuryReturnWelcome(player: Player, date: string): string {
  const ovr = displayOVR(player, player.isP ? undefined : player.pos);
  const role = player.isP ? (player.role ?? '投手陣') : (player.pos ?? '打線');
  if (ovr >= 72) {
    return `待望の主力が帰ってきた！リハビリと二軍実戦を経た${player.name}（OVR ${ovr}）が${date}付で戦線復帰、${role}に大きな厚みをもたらす。`;
  }
  return `${player.name}が故障から順調に回復し実戦復帰。${role}の起用オプションが再び広がる。`;
}

/** #37: Natural-language Club Strength Analyst Summary paragraph. */
export function buildClubStrengthSummaryParagraph(
  report: ClubStrengthReport,
  teamName: string,
): string {
  const sortedPillars = [...report.pillars].sort((a, b) => a.rank - b.rank);
  const best = sortedPillars[0]!;
  const second = sortedPillars[1]!;
  const weakest = sortedPillars[sortedPillars.length - 1]!;
  const urgent = report.reinforcements.filter(
    (r) => r.priority === 'urgent' || r.priority === 'future',
  );
  const urgentText = urgent.length
    ? `一方、${weakest.label}（12球団${weakest.rank}位・${weakest.grade}評価）や「${urgent
        .slice(0, 2)
        .map((u) => u.slotLabel)
        .join(
          '・',
        )}」は明確なボトルネックとなっており、ドラフト上位またはFA・トレードでのピンポイント補強が効果的だ。`
    : `大きな穴が少なく選手層も安定しており、現有戦力の維持と若手の計画的な世代交代で長期政権を狙える編成状態にある。`;

  return `【編成アナリスト総評】現在の${teamName}は12球団総合${report.overallRank}位（総合評価 ${report.overallGrade}）。最大の強みは${best.label}（${best.rank}位・${best.grade}）と${second.label}（${second.rank}位・${second.grade}）にあり、ここを軸に勝ち星を計算できる。${urgentText}`;
}

/** #38: 5-Year Draft Class Re-evaluation Verdict paragraph. */
export function buildDraftClassVerdictParagraph(input: {
  year: number;
  completedSeasons: number;
  provisional: boolean;
  clubName: string;
  rank: number;
  grade: 'S' | 'A' | 'B' | 'C' | 'D' | null;
  totalValue: number;
  picks: ReadonlyArray<{
    playerName: string;
    round: number;
    value: number;
    lateRoundStar: boolean;
    honors: readonly string[];
  }>;
}): string {
  const topPick = [...input.picks].sort((a, b) => b.value - a.value)[0];
  const sleepers = input.picks.filter((p) => p.lateRoundStar);
  const horizonText = input.provisional
    ? `指名から${input.completedSeasons}年経過時点の中間査定では`
    : `${input.completedSeasons}シーズンを経た最終答え合わせでは`;

  if (!input.grade) {
    return `${input.year}年ドラフト組はまだ一軍での実戦サンプルが少なく、これから本格評価が始まる段階だ。${topPick ? `現時点では${topPick.round}位・${topPick.playerName}が一歩リードしている。` : ''}`;
  }

  const gradeComment =
    input.grade === 'S' || input.grade === 'A'
      ? `${horizonText}12球団中${input.rank}位（クラス評価 ${input.grade}・通算貢献 +${input.totalValue.toFixed(1)} WAR相当）の大成功ドラフト！`
      : input.grade === 'B'
        ? `${horizonText}12球団中${input.rank}位（評価 ${input.grade}・計 +${input.totalValue.toFixed(1)}）と着実に一軍戦力を送り出した堅実な年となった。`
        : `${horizonText}12球団中${input.rank}位（評価 ${input.grade}）と苦戦しており、育成とスカウティングの反省材料を残す年となっている。`;

  const starText =
    topPick && topPick.value >= 2.0
      ? `筆頭株の${topPick.round}位・${topPick.playerName}（貢献 +${topPick.value.toFixed(1)}${topPick.honors.length ? ` / ${topPick.honors[0]}` : ''}）がチームの柱へと成長した。`
      : '';
  const sleeperText = sleepers.length
    ? `特に下位指名の${sleepers.map((s) => `${s.round}位・${s.playerName}`).join('、')}が大化けしたスカウト眼は特筆に値する。`
    : '';

  return `【${input.clubName} ${input.year}年組・編成総括】${gradeComment}${starText}${sleeperText}`;
}

/** #39: Franchise All-Time Dream Nine selection reason caption. */
export function buildDreamNineCaption(
  member: {
    slotLabel: string;
    playerName: string;
    isPitcher: boolean;
    seasons: number;
    firstYear: number;
    lastYear: number;
    war: number;
    subMetricLabel: string;
    subMetricValue: string;
    isActiveOnClub: boolean;
  },
  teamName: string,
): string {
  const span =
    member.firstYear === member.lastYear
      ? `${member.firstYear}年`
      : `${member.firstYear}〜${member.lastYear}年（計${member.seasons}季）`;
  const activeTag = member.isActiveOnClub ? '現在も現役で記録を更新し続ける、' : '';
  return `${span}に在籍し通算WAR ${formatWar(member.war)}（${member.subMetricLabel} ${member.subMetricValue}）を積み上げた、${activeTag}${teamName}歴代最強の${member.slotLabel}。`;
}

/** #41: Favorite Player ("推し選手") dedicated spotlight feed lines. */
export function buildFavoritePlayerTicker(
  favoritePlayers: readonly Player[],
  stats: AccumulatedStats,
): Array<{ playerId: string; playerName: string; text: string }> {
  return favoritePlayers.slice(0, 5).map((player) => {
    const st = stats[player.id];
    if ((player.injuryDays ?? 0) > 0) {
      return {
        playerId: player.id,
        playerName: player.name,
        text: `現在リハビリ調整中（残り約${player.injuryDays}日）。一日も早い一軍復帰が待たれる。`,
      };
    }
    if (player.activeRoster === false) {
      return {
        playerId: player.id,
        playerName: player.name,
        text: `現在は二軍で実戦調整中。次の昇格チャンスへ向けて状態を上げている。`,
      };
    }
    if (!st) {
      return {
        playerId: player.id,
        playerName: player.name,
        text: `一軍ベンチ入り中。今季初出場・初登板の瞬間を虎視眈々と狙う。`,
      };
    }
    if (st.type === 'pit') {
      const era = st.ip3 > 0 ? ((st.er * 27) / st.ip3).toFixed(2) : '-.--';
      const detail =
        st.sv >= 5
          ? `ここまで${st.sv}セーブ（防御率${era}）と最終回の砦として奮闘中！`
          : st.hld >= 5
            ? `${st.g}登板で${st.hld}ホールド（防御率${era}）と勝ちパターンを支えている！`
            : `${st.g}登板・${st.w}勝${st.l}敗（防御率${era} / ${st.k}奪三振）とマウンドで存在感を発揮中。`;
      return { playerId: player.id, playerName: player.name, text: detail };
    }
    const avg = st.ab > 0 ? (st.h / st.ab).toFixed(3).replace(/^0/, '') : '.000';
    const detail =
      st.hr >= 15
        ? `打率${avg}・${st.hr}本塁打・${st.rbi}打点とアーチ量産態勢でスタンドを沸かせている！`
        : st.pa >= 30
          ? `${st.g}試合出場で打率${avg}・${st.hr}本・${st.rbi}打点${st.sb >= 5 ? `・${st.sb}盗塁` : ''}。1打席ごとの活躍から目が離せない！`
          : `ここまで${st.g}試合に出場（${st.h}安打）。さらなるスタメン定着へアピールが続く。`;
    return { playerId: player.id, playerName: player.name, text: detail };
  });
}

/** #44: Multi-year Auto-Advance Era Chronicle ("黄金時代" / "再建期" / "激動期"). */
export function buildAutoAdvanceEraChronicle(
  years: ReadonlyArray<{
    year: number;
    team: TeamKey;
    rank: number | null;
    pennant: boolean;
    japanSeries: boolean;
  }>,
): { title: string; body: string } | null {
  if (!years.length) return null;
  const club = TINFO[years[0]!.team].n;
  const firstYear = years[0]!.year;
  const lastYear = years[years.length - 1]!.year;
  const span =
    years.length === 1
      ? `${firstYear}年シーズン`
      : `${firstYear}〜${lastYear}年の${years.length}年間`;
  const jsCount = years.filter((y) => y.japanSeries).length;
  const pennantCount = years.filter((y) => y.pennant).length;
  const aClassCount = years.filter((y) => (y.rank ?? 6) <= 3).length;
  const avgRank = years.reduce((sum, y) => sum + (y.rank ?? 4), 0) / Math.max(1, years.length);

  if (jsCount >= 2 || pennantCount >= Math.max(2, Math.ceil(years.length * 0.5))) {
    return {
      title: `球団年代記：${club}「黄金時代」の到来`,
      body: `${span}でリーグ優勝${pennantCount}度・日本一${jsCount}度を成し遂げた圧倒的な常勝期。投打の主力と的確なオフ補強が噛み合い、球界の盟主として君臨した栄光の時代となった。`,
    };
  }

  if (pennantCount >= 1 || aClassCount >= Math.ceil(years.length * 0.6)) {
    return {
      title: `球団年代記：上位争いを演じた充実の${span}`,
      body: `${span}のうちAクラス入り${aClassCount}回${pennantCount > 0 ? `（リーグ制覇${pennantCount}回${jsCount > 0 ? `・日本一${jsCount}回` : ''}）` : ''}を記録。安定した戦力基盤を維持し、常にペナントレースの中心で戦い抜いた。`,
    };
  }

  if (years.length >= 2 && (years[0]!.rank ?? 5) >= 5 && (years.at(-1)!.rank ?? 5) <= 3) {
    return {
      title: `球団年代記：雌伏の再建から飛躍へ（${span}）`,
      body: `苦しい下位低迷からスタートしたものの、ドラフトと世代交代が徐々に実を結び最終年にはAクラス（${years.at(-1)!.rank}位）へ浮上。確かな夜明けを感じさせる再建の歩みとなった。`,
    };
  }

  if (avgRank >= 4.7) {
    return {
      title: `球団年代記：試練と世代交代の${span}`,
      body: `${span}は平均順位${avgRank.toFixed(1)}位と苦しいシーズンが続いた。蓄えたドラフト戦力と補強資金をどう開花させるか、ここからの手腕が問われる正念場だ。`,
    };
  }

  return {
    title: `球団年代記：一進一退のペナント攻防（${span}）`,
    body: `${span}はAクラス${aClassCount}回（平均${avgRank.toFixed(1)}位）。あと一歩で頂点に手が届く土台は整っており、勝負どころの補強と采配が次なる飛躍の鍵を握る。`,
  };
}
