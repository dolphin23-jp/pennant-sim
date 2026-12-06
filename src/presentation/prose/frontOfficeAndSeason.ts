import { CENTRAL, PACIFIC, TINFO } from '../../data';
import { ALL_STAR_SELECTION_LABEL, type AllStarSelection } from '../../engine/allStar';
import type { ClubPlanMode } from '../../engine/clubPlan';
import type { ForeignLifecycleEvent } from '../../engine/offseason';
import type { ManagerGrade, ManagerSeason } from '../../engine/management';
import { magicLit, pennantRace, type RaceStatus } from '../../engine/pennantRace';
import { displayOVR } from '../../engine/ratings';
import { formatWar } from '../../engine/sabermetrics';
import { qualifiesForRate } from '../../engine/statsQualification';
import type { ClubStrengthReport } from '../../engine/teamAnalysis';
import type {
  AccumulatedStats,
  InjuryEvent,
  Player,
  ScheduleGame,
  StandingRecord,
  TeamKey,
  Teams,
  TrainPolicyId,
} from '../../engine/types';
import { applicable, type FactTemplate } from './gameFacts';
import { pickCombo2, pickTemplate, pickVariant } from './templateEngine';

/** #21: Rival GM direct trade negotiation dialogue for user proposals. */
export function buildGmTradeDialogue(input: {
  partnerTeam: TeamKey;
  verdict: 'accept' | 'close' | 'reject';
  partnerPlanMode?: ClubPlanMode;
  reasons: readonly string[];
  userGiveNames: readonly string[];
  partnerGiveNames: readonly string[];
}): string {
  const club = TINFO[input.partnerTeam].press;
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
          `{club}GM「再建プランを進める我々のニーズに{giveStr}が見事に合致する。気持ちよく握手を交わそうじゃないか。」`,
          `{club}GM「スカウト部も{giveStr}の伸びしろを高く買っていた。{askStr}の新天地での活躍も祈りつつ、サインしよう！」`,
        ],
        { club, giveStr, askStr },
      );
    }
    return pickTemplate(
      `${key}:accStd`,
      [
        `{club}GM「ちょうど補強したかったポジションに{giveStr}がピタリと噛み合う。双方にメリットのある好条件だ、ぜひ成立させよう！」`,
        `{club}GM「現場の首脳陣とも意見が一致したよ。{giveStr}を迎え入れられるなら文句なしだ、契約書にサインしよう。」`,
        `{club}GM「これぞウィンウィンのトレードだね。{giveStr}の加入でうちの戦力厚みが増す、正式合意といこう！」`,
        `{club}GM「誠意あるパッケージに感謝するよ。{askStr}を出す決断に見合うだけの戦力として{giveStr}を歓迎したい。」`,
      ],
      { club, giveStr, askStr },
    );
  }

  if (input.verdict === 'close') {
    return pickTemplate(
      `${key}:close`,
      [
        `{club}GM「悪くない着眼点だが、{askStr}を手放すにはあと一歩決め手が足りない。もう一段上の実戦級か若手を添えてもらえないか？」`,
        `{club}GM「交渉のテーブルには乗る提案だ。ただ現場を納得させるには、こちらの補強ポイントにもう少し寄せてほしいところだね。」`,
        `{club}GM「惜しい線までは来ているよ。{askStr}の穴を埋めるだけのプラスアルファがあれば、前向きに決裁へ回せるんだが。」`,
        `{club}GM「編成会議でも議論が割れる微妙なバランスだ。もう1枚魅力あるカードを切ってくれるなら話は早いぞ。」`,
      ],
      { club, askStr },
    );
  }

  const isProtected = input.reasons.some((r) => r.includes('プロテクト'));
  if (isProtected) {
    return pickTemplate(
      `${key}:prot`,
      [
        `{club}GM「申し訳ないが、{askStr}は当球団の看板・コア戦力としてプロテクト対象だ。どんな条件でも放出には応じられないよ。」`,
        `{club}GM「{askStr}はチームの顔でありアンタッチャブルな存在だ。別の選手を軸に再検討してもらいたい。」`,
      ],
      { club, askStr },
    );
  }

  return pickTemplate(
    `${key}:rej`,
    [
      `{club}GM「率直に言って、{askStr}の戦力価値と提示された条件の釣り合いが取れていない。このままでは呑めないな。」`,
      `{club}GM「うちの編成方針とは合わない提案だ。{askStr}を動かすつもりは今のところないよ。」`,
      `{club}GM「現場からの評価が高い{askStr}を出すには条件が厳しすぎる。今回は白紙に戻させてもらおう。」`,
      `{club}GM「うーん、計算をしてみたが当球団にメリットが見出しにくい。条件を根本から練り直してほしいね。」`,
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
  const club = TINFO[offer.fromTeam].press;
  const giveNames = offer.give.map((p) => p.name).join('・');
  const recvNames = offer.receive.map((p) => p.name).join('・');
  const planTone =
    offer.plan === 'contend'
      ? '今季の勝負を懸けるため即戦力がどうしても欲しい'
      : offer.plan === 'rebuild'
        ? 'チームの若返りを進める中で編成を見直している'
        : 'お互いの弱点を補い合えると考えた';

  return pickTemplate(
    `inOffer:${offer.id}:${offer.fromTeam}`,
    [
      `{club}GM「{planTone}。貴球団の{recvNames}を譲っていただけるなら、うちからは{giveNames}を送り出す用意がある。前向きに検討してもらえないか。」`,
      `{club}GM「単刀直入に相談したい。{planTone}状況でね、{recvNames}を獲得できれば大きい。見返りとして{giveNames}を提示したいのだがどうだろう。」`,
      `{club}GM「水面下で編成を練った結果、{giveNames}と貴球団の{recvNames}の交換が双方のプラスになると判断した（{planTone}）。ぜひ決断をお願いしたい。」`,
    ],
    { club, planTone, giveNames, recvNames },
  );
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
        `「熟考の末、仲間たちとまだやり残したことがあると感じました。これからも{toClub}のために腕を振り・バットを振ります！」`,
        `「フロントから温かい言葉をいただき迷いが消えました。生涯{toClub}の覚悟で来季に臨みます！」`,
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
        `「ベテランと呼ばれる年齢になりましたが、まだ成長できると信じています。{toClub}の頂点奪取のピースになります！」`,
        `「環境を変える挑戦を選びました。{toClub}の若い選手たちと切磋琢磨し、秋に最高の美酒を味わいたいです！」`,
      ],
      { toClub },
    );
  }

  return pickTemplate(
    `${key}:prime`,
    [
      `「一番最初に熱心に声をかけてくれた{toClub}でプレーする決断をしました。重圧を力に変えて結果で応えます！」`,
      `「新しい挑戦にワクワクしています。{toClub}の本拠地でファンの皆さんに一日も早く認めてもらえるよう全力で戦います！」`,
      `「プロ野球選手として一度きりのFA権、最も自分を必要としてくれた{toClub}に骨を埋めるつもりで来ました！」`,
      `「プレッシャーが大きいほど燃えるタイプです。{toClub}の優勝請負人と呼ばれるような数字を残します！」`,
    ],
    { toClub },
  );
}

/** #23: Contract renewal mini-presser ("1億円突破", "3億円到達", "5億円突破", big raise, steep cut). */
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
        '「両親や支えてくれた裏方さんにやっと少し恩返しができます。1億円プレーヤーに恥じない成績を来季も残します！」',
        '「判を押す手が少し震えました（笑）。一流の仲間入りをした自覚を持って、来季はタイトルを狙います！」',
      ]),
    };
  }

  if (oldSalary < 50000 && newSalary >= 50000) {
    return {
      badge: '超一流5億円到達！',
      quote: pickVariant(`${key}:5oku`, [
        '「球界トップクラスの評価をいただき身が引き締まる思いです。チームの顔として優勝請負人の働きを見せます！」',
        '「夢のある金額を提示していただいた球団に感謝します。子どもたちから目標にされる圧倒的なプレーを見せ続けます！」',
      ]),
    };
  }

  if (oldSalary < 30000 && newSalary >= 30000) {
    return {
      badge: '看板3億円突破！',
      quote: pickVariant(`${key}:3oku`, [
        '「主力としての責任をずっしり感じる金額です。苦しい試合でこそ頼られる存在であり続けたいですね。」',
        '「最大限の誠意を見せていただきました。来季はペナント奪還と個人タイトルの両方を本気で取りにいきます！」',
      ]),
    };
  }

  if (diff >= 4000) {
    return {
      badge: `大幅増額（+${(diff / 10000).toFixed(1)}億円）`,
      quote: pickVariant(`${key}:raise`, [
        '「想像以上の高い評価をしてもらえました。オフはしっかり体を鍛え直して、連覇・頂点に貢献したいです。」',
        '「1年間積み上げてきた数字を細かく見ていただけて納得のサインです。来季はさらに上積みを狙います！」',
        '「笑顔でハンコを押せました。オフの自主トレにしっかり投資して、もう一段スケールアップして戻ってきます！」',
      ]),
    };
  }

  if (diff <= -2500) {
    return {
      badge: '減額更改・雪辱誓う',
      quote: pickVariant(`${key}:cut`, [
        '「悔しいシーズンになってしまったので当然の査定です。この悔しさをバネに、来季は必ず見返せるようキャンプ初日からアピールします。」',
        '「プロは結果の世界なので受け止めています。オフは基礎から徹底的にやり直して、来年の今頃は笑って会見したいです。」',
        '「チームに迷惑をかけてしまった1年でした。倍返しするつもりで泥臭く這い上がります。」',
      ]),
    };
  }

  return null;
}

/** #24: New foreign player arrival press conference quote & Year-2 NPB adaptation note (every template includes `{club}`). */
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
        `「カリブの太陽のような情熱を持って来日したよ！{club}のユニフォームに袖を通せて誇らしいし、毎日100%のプレーを見せるよ！」`,
      ],
      { club },
    );
  }

  if (origin === '韓国' || origin === '台湾') {
    return pickTemplate(
      `${key}:asia`,
      [
        `「以前から映像で見ていたNPBの舞台に挑戦できて光栄です。日本の配球にいち早く適応し、{club}の勝利のピースになります！」`,
        `「アジアの隣国から来た分、環境にもすぐ馴染めると思います。1試合でも早く{club}の一軍戦力として貢献したいです！」`,
        `「厳しい競争があることは覚悟の上です。{club}のファンに愛される選手になれるよう、キャンプから全力でアピールします！」`,
      ],
      { club },
    );
  }

  return pickTemplate(
    `${key}:na`,
    [
      `「伝統ある{club}の一員になれてエキサイトしているよ。日本のストライクゾーンと変化球をしっかり研究して、ベストパフォーマンスを見せる！」`,
      `「日本のファンの熱狂的な応援はアメリカでも有名だ。{club}のチャンピオンシップ獲得のためにハードワークを約束するよ！」`,
      `「日本食も文化も大好きだし、何より{club}で新しい挑戦ができることに燃えている。開幕戦からフルスロットルでいくよ！」`,
    ],
    { club },
  );
}

/** #24: Year-2+ foreign player adaptation commentary (gained branch always includes '順応'). */
export function buildForeignAdaptationNote(event: ForeignLifecycleEvent): string {
  const key = `foreign:adapt:${event.playerId}:${event.npbSeasons}`;
  if (event.type === 'adaptation') {
    const gained = event.adaptationAfter > event.adaptationBefore;
    return gained
      ? pickTemplate(
          `${key}:gain`,
          [
            `{name}は来日{yr}年目を迎え、日本の配球傾向とストライクゾーンへの順応が一気に進んだ。来季はさらなる爆発が期待される。`,
            `NPB{yr}年目となる{name}が日本のマウンド・変化球攻めに完全順応！データ研究も実を結び、真価発揮のシーズンへ臨む。`,
            `生活面も含めて日本野球への順応を深めた{name}（来日{yr}年目）。1年目の経験を糧にタイトル争いへ名乗りを上げる。`,
          ],
          { name: event.name, yr: event.npbSeasons + 1 },
        )
      : `${event.name}はNPB${event.npbSeasons + 1}年目のシーズンへ向け、独自の調整でコンディションを整えている。`;
  }
  if (event.type === 'renewed') {
    return pickTemplate(
      `${key}:renew`,
      [
        `{name}が残留契約に合意。日本の野球に慣れた頼れる助っ人として来季も戦力となる。`,
        `優良助っ人・{name}の引き留めに成功！日本の環境を知り尽くした計算できる戦力として来季も期待がかかる。`,
      ],
      { name: event.name },
    );
  }
  return `${event.name}が新天地での挑戦へ向けて動き出した。`;
}

/** #25: Expanded Owner direct season evaluation quote (every template includes 'オーナー「'). */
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
    return pickVariant(`${key}:champ`, [
      `オーナー「悲願の日本一達成、本当によくやってくれた！興行もグッズ売上も最高潮だ。来季の編成予算も最大限バックアップするぞ！」`,
      `オーナー「日本シリーズの胴上げには心から感動したよ！${club}の歴史に刻まれる名采配だ、来季の連覇へ向けて何でも相談してくれ！」`,
    ]);
  }
  if (grade === 'S') {
    return pickVariant(`${key}:S`, [
      `オーナー「下馬評を覆す見事な采配だった！スタンドの活気も素晴らしいし、来季の補強資金を上積みしよう。」`,
      `オーナー「文句なしのS評価だ。若手と主力をうまく噛み合わせてくれた手腕に深く感謝しているよ。」`,
      `オーナー「素晴らしい1年だった！グループ全体が沸き立っているよ。来季もそのままの勢いで突き進んでくれ！」`,
    ]);
  }
  if (grade === 'A') {
    return pickVariant(`${key}:A`, [
      `オーナー「掲げた目標（${evaluation.targetLabel}）以上の結果を残してくれた。この安定感を維持して、来季はさらなる高みを目指してくれ。」`,
      `オーナー「非常に手堅く、かつ魅力的な野球を見せてくれたね（目標：${evaluation.targetLabel}）。フロントも高く評価しているよ。」`,
    ]);
  }
  if (grade === 'B') {
    return pickVariant(`${key}:B`, [
      `オーナー「まずは課したノルマ（${evaluation.targetLabel}）をクリアしてくれて安堵している。オフの補強ポイントを精査して一歩上を狙おう。」`,
      `オーナー「最低限のライン（${evaluation.targetLabel}）は守ってくれたね。来季はさらにファンを熱狂させる順位を期待しているよ。」`,
    ]);
  }
  if (grade === 'C') {
    return pickVariant(`${key}:C`, [
      `オーナー「目標の${evaluation.targetLabel}に届かなかったのは残念だ。敗因を冷静に分析し、来季は必ず巻き返してもらいたい。」`,
      `オーナー「もうひと踏ん張り欲しかったというのが正直な感想だ（目標：${evaluation.targetLabel}）。オフの編成と育成で立て直してくれ。」`,
    ]);
  }
  return pickVariant(`${key}:D`, [
    `オーナー「ファンの期待を大きく裏切る厳しい順位（${evaluation.finalRank}位）だ。予算面も厳しく査定せざるを得ない。背水の陣で立て直しを頼む。」`,
    `オーナー「${evaluation.finalRank}位という結果は重く受け止めてもらわねば困る。来季は開幕から結果が求められるシーズンになるぞ。」`,
  ]);
}

/** #29: All-Star selection spotlight blurb ('fan' branch always includes 'ファン投票'). */
export function buildAllStarSelectionBlurb(
  selection: AllStarSelection,
  player?: Player | null,
): string {
  const club = TINFO[selection.teamKey].press;
  const kindLabel = ALL_STAR_SELECTION_LABEL[selection.kind];
  const key = `as:${selection.playerId}:${selection.kind}:${selection.position}`;
  if (selection.kind === 'fan') {
    const votesStr = selection.votes ? `${selection.votes.toLocaleString()}票` : '多数の支持';
    return pickTemplate(
      `${key}:fan`,
      [
        `{club}・{name}が{pos}部門で{votesStr}を集め堂々のファン投票選出！真夏の球宴でも華のあるプレーに注目だ。`,
        `全国の野球ファンから{votesStr}の熱烈支持！{club}の顔・{name}が{pos}部門ファン投票1位でオールスターの舞台へ！`,
        `人気・実力ともに球界屈指！{votesStr}を獲得してファン投票選出を果たした{club}・{name}が、夢の祭典を彩る。`,
      ],
      { club, name: selection.name, pos: selection.position, votesStr },
    );
  }
  if ((player?.age ?? 26) <= 22) {
    return pickTemplate(
      `${key}:young`,
      [
        `新星・{name}（{club}）が前半戦の躍進で{kindLabel}に抜擢！フレッシュな全力プレーで球宴を盛り上げる。`,
        `球界の未来を担う若武者・{name}（{club}）が{kindLabel}で初々しく球宴入り！先輩スターたちとの競演に胸を躍らせる。`,
      ],
      { club, name: selection.name, kindLabel },
    );
  }
  return pickTemplate(
    `${key}:std`,
    [
      `前半戦の好成績が光った{club}・{name}が{kindLabel}（{pos}）で選出。セ・パのスターが集う夢舞台へ臨む。`,
      `現場からも高い評価を受ける実力者・{name}（{club}）が{kindLabel}でオールスター出場決定！{pos}の職人技を披露する。`,
    ],
    { club, name: selection.name, kindLabel, pos: selection.position },
  );
}

function rankSituationDetail(
  seedKey: string,
  rank: number,
  values: Readonly<Record<string, string | number>>,
  phase: 'spring' | 'mayJune' | 'interleague' | 'summer' | 'stretch',
): string {
  const phaseTailPool: Record<typeof phase, readonly string[]> = {
    spring: [
      'まずはカード頭の先発でリズムを作り、春先の主導権を握りたい。',
      '開幕直後の手探り期間だからこそ、守備のミスを減らして1点ずつ積み上げたい。',
      '打順のつながりと中継ぎの役割分担を早めに見極めることが好循環を生む。',
      '大型連休の連戦を見据え、先発ローテの谷間でも粘り強く白星を拾いたい。',
      '序盤の勢いはチーム全体の自信に直結する。好調な打者を積極的に上位へ据えたい。',
      'バッテリーの配球傾向を整理し、同リーグ対戦の一巡目で優位に立ちたいところだ。',
    ],
    mayJune: [
      '一巡した対戦相手のデータが揃う時期。研究を上回る仕掛けが勝敗を分ける。',
      '梅雨時の日程変更や連戦に備え、ブルペンの登板過多を未然にケアしたい。',
      'セ・パ交流戦前後の切り替えが大きな山場。投打の噛み合わせを一段引き上げたい。',
      '二軍で結果を残す若手の抜擢が、中盤戦の新たな起爆剤になり得る季節だ。',
      '接戦をモノにする終盤7〜9回の継投パターンを盤石に固めておきたい。',
      '得点圏でのあと一本を引き出す作戦面と走塁意識の徹底がカギを握る。',
    ],
    interleague: [
      '普段対戦しない他リーグの剛腕・強打者とのカードが続く。データ班と現場の連携が生命線だ。',
      'DH制の有無に応じた柔軟な野手起用がベンチワークの腕の見せ所となる。',
      '交流戦での貯金・借金はそのまま夏場のペナント勢力図を大きく塗り替える。',
      '初見の投手を早めに攻略できるよう、選球眼と球数稼ぎで突破口を開きたい。',
      '短期決戦に近い独特の緊張感がある18試合。カード勝ち越しを一つずつ積み重ねたい。',
      'パのパワーとセの緻密さが激突する名物カード。勢いに乗れば一気に連勝街道が見えてくる。',
    ],
    summer: [
      '酷暑の長期連戦は総力戦。一軍・二軍の入れ替えと休養管理がペナントの生命線になる。',
      '夏場を制する者がペナントを制す。疲れの見える投手陣を野手の援護で助けたい。',
      '気温が上がり打球が伸びる季節。被本塁打を防ぎ、ビッグイニングを作らせない配球が重要だ。',
      'オールスター前後の山場を越え、8月の勝負所で一気にギアを上げられるかが問われる。',
      '中継ぎ陣の連投制限に目を配りつつ、フレッシュな戦力を思い切って投入したい。',
      '蒸し暑いナイターが続く8月戦線。集中力を切らさず終盤の1点差勝負を制したい。',
    ],
    stretch: [
      '残り試合が刻一刻と減る中、直接対決の1勝は2勝分の重みを持つ。',
      'ベンチ入り全員を総動員する秋の陣。代打・代走の切り札投入タイミングが勝負を決める。',
      '重圧のかかる9月・10月こそ、バッテリーの制球力と守備の堅さが最大の武器になる。',
      '1球の失投、1つの進塁打が順位を揺るがすヒリつく毎日。悔いのない采配で挑みたい。',
      '個人タイトル争いとチームの勝利が交錯する最終盤。ベテランの経験値が頼りになる。',
      'スタンドの声援も一段と熱を帯びる秋。目の前の1試合にすべてを注ぎ込みたい。',
    ],
  };

  // 8c: a line that states a fact (射程圏, 借金, 白星先行) is kept only when the record holds it.
  const gbLeader = Number(values.gbLeader ?? 0);
  const hasThird = values.gbThirdGames !== undefined;
  const gbThird = Number(values.gbThirdGames ?? Number.POSITIVE_INFINITY);
  const w = Number(values.w ?? 0);
  const l = Number(values.l ?? 0);
  const close = gbLeader <= 3;
  const rankLeadPool: Record<number, readonly FactTemplate[]> = {
    1: [
      '堂々の首位に立ちペナントレースを牽引中！追う球団からの包囲網をはね返している。',
      '投打の歯車がガッチリと噛み合いリーグトップを快走！安定した試合運びが光る。',
      '現在リーグ1位の座をキープ！追撃を受ける立場だが、受け身に回らず攻め続けたい。',
      '勝ちパターンが確立され首位を走る充実ぶり。連敗しない粘り強さが最大の強みだ。',
      ['首位の景色を守りながら白星を先行させている。驕りなく目の前のカード勝ち越しを狙う。', w > l],
      '先発とクリーンアップがしっかり機能しトップを疾走中！周囲のマークも厳しさを増している。',
    ],
    2: [
      [
        '首位・{leaderAb}の背中を{gb}差でピタリと捉える2位！射程圏内で虎視眈々と逆転を狙う。',
        close,
      ],
      '2位につけ、トップ{leaderAb}（{gb}差）を追う。直接対決で差を詰めたい。',
      ['Aクラス2位から首位奪取を窺う展開！直接対決を制すれば一気に景色が変わる位置だ。', close],
      '2位を確保（首位と{gb}差）。もう一段の連勝で首位との差を縮めたい。',
      'トップ{leaderAb}を追走する2番手！下位からの突き上げもかわしつつ上だけを見て戦える位置。',
      [
        '首位まで{gb}差の2位と視界良好。勝負所での取りこぼしをなくせば自然と首位が見えてくる。',
        close,
      ],
    ],
    3: [
      'CS進出ラインのAクラス3位（首位と{gb}差）で奮闘中！上下どちらにも動ける重要な分岐点だ。',
      '現在3位でAクラス圏内をキープ！4位以下の追撃を振り切りつつ上位2球団の背中を追いたい。',
      'しぶとく3位の座を守る展開（首位{leaderAb}と{gb}差）。ここからの大型連勝で上位争いへ割って入りたい。',
      [
        'AクラスとBクラスの境界線・3位で踏ん張りを見せる。カード頭を取って貯金体質へ持ち込みたい。',
        w <= l,
      ],
      '現在リーグ3位。背後の足音を感じながらも、攻めの姿勢で2位浮上を狙えるポジションだ。',
      '混戦の3位ラインを走行中！接戦での勝率を引き上げれば一気に上位を脅かせる。',
    ],
    4: [
      // The gap that matters to the 4th club is to 3rd, the last CS place.
      [
        'Aクラスの3位・{thirdAb}を{gbThird}差で追う4位！連勝ひとつでCS圏内へ浮上できる射程圏だ。',
        hasThird && gbThird <= 1.5,
      ],
      [
        'Aクラスの3位・{thirdAb}まで{gbThird}差の4位。カード勝ち越しを重ねてCS圏を取り戻したい。',
        hasThird && gbThird > 1.5,
      ],
      ['現在4位と食らいつく展開。まずは勝率5割復帰と3位奪還を当面のターゲットに据えたい。', w < l],
      'Bクラス4位ながら上位陣との差はまだ詰められる！投打の噛み合いを取り戻すきっかけが欲しい。',
      [
        'あと一歩でAクラスに届く4位の位置。接戦での取りこぼしを減らせば一気に浮上の目が出る。',
        gbThird <= 3,
      ],
      '中位4位でもどかしい星勘定が続くが、主力の一振りで空気は一変するはずだ。',
      '現在4位。上位カードで勝ち越せれば一気にAクラス争いの主役へ躍り出られる。',
    ],
    5: [
      '現在5位（首位と{gb}差）と苦しい星勘定だが、巻き返しの余地は十分に残されている。',
      ['投打の歯車がやや噛み合わず5位に沈む展開。まずは借金を一つずつ返したい。', w < l],
      '下位5位からの反撃を期す局面。打線の組み替えや先発再編でチームの空気を一新したい。',
      '苦戦が続き現在5位。それでも好調な選手を軸に据え直せば、中位・Aクラスへの道は開ける。',
      '我慢の戦いが続く5位。接戦を拾う粘りを取り戻し、反転攻勢の狼煙を上げたい。',
      '現在5位と試練の時間帯。失点を抑えてロースコアの展開に持ち込み活路を見出したい。',
    ],
    6: [
      '現在6位（首位と{gb}差）と試練の戦いが続くが、ここから這い上がるドラマを描きたい。',
      '最下位に苦しむ現状を打破したい正念場。思い切った若手起用や打順変更で風穴を開けよう。',
      '苦しい6位の位置だが下を向いている暇はない。まずは目の前のカードを勝ち越して勢いをつけたい。',
      '投打に課題が重なり現在6位。1つの快勝がチームの雰囲気をガラリと変える良薬になる。',
      '最下位脱出へ向けた総力戦。ベテランの意地と新戦力の台頭を融合させて反撃開始といきたい。',
      '現在6位と我慢のシーズン模様。守備と四球から崩れる展開を防ぎ、着実に白星を拾いたい。',
    ],
  };

  const leads = applicable(rankLeadPool[Math.min(6, Math.max(1, rank))] ?? rankLeadPool[3]!);
  return pickCombo2(seedKey, leads, phaseTailPool[phase], values, '');
}

/** #30: Always-on Dashboard Pennant Race Live Narration banner. */
export function buildPennantRaceNarration(input: {
  playerTeam: TeamKey;
  standings: Record<TeamKey, StandingRecord>;
  schedule: readonly ScheduleGame[];
  year: number;
  /** The club's last 日本一, null if it has none on record; left out when not known. */
  lastTitleYear?: number | null;
}): { tag: string; headline: string; detail: string } {
  const { playerTeam, standings, schedule, year } = input;
  const club = TINFO[playerTeam].n;
  const clubAb = TINFO[playerTeam].press;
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
  const leaderAb = TINFO[leaderKey].press;
  const leaderRace = raceMap?.[leaderKey];
  const gb = st.gb && st.gb !== '-' ? `${st.gb}ゲーム` : '0.0ゲーム';
  const seedKey = `nar:${year}:${playerTeam}:${playedCount}:${st.w}:${st.l}:${rank}`;

  if (playedCount === 0) {
    return {
      tag: `${year}年 球春到来`,
      headline: pickTemplate(
        `${seedKey}:openH`,
        applicable([
          `いよいよ開幕！{club}の143試合の戦いが始まる`,
          // 悲願 only for a club without a title in a decade; the champions defend theirs.
          [
            `球春到来！{club}が悲願の頂点を目指す新シーズン開幕`,
            input.lastTitleYear !== undefined &&
              (input.lastTitleYear === null || year - input.lastTitleYear >= 10),
          ],
          [
            `球春到来！前年日本一の{club}が連覇へ挑む新シーズン開幕`,
            input.lastTitleYear === year - 1,
          ],
          `準備万端！{club}の新たなペナント航海がいま幕を開ける`,
          `スタンド満員の熱気！{year}年{club}の挑戦がいよいよプレイボール`,
          `新戦力と主力が融合！{club}、{leagueLabel}制覇への号砲`,
          `長いペナントの幕開け！{club}が開幕カードから全力発進`,
        ]),
        { club, year, leagueLabel },
      ),
      detail: pickTemplate(
        `${seedKey}:openD`,
        [
          `春季キャンプとオープン戦を経て準備完了。開幕ダッシュで{leagueLabel}の主導権を握りたい。`,
          `開幕カードの入り方が春先のリズムを左右する。ベストメンバーで{leagueLabel}の頂へ挑もう。`,
          `開幕投手に託された初戦の重みは格別。投打の軸で快勝発進を飾りたい。`,
          `143試合のドラマが今日から始まる。怪我なく主力を稼働させ、秋に歓喜の胴上げを目指そう。`,
        ],
        { leagueLabel },
      ),
    };
  }

  if (!nextGame) {
    return {
      tag: `${year}年 レギュラーシーズン終了`,
      headline: pickTemplate(
        `${seedKey}:endH`,
        [
          `{club}は{w}勝{l}敗{d}分（{rank}位）で143試合を完走！`,
          `全日程終了！{club}のレギュラーシーズンは{rank}位（{w}勝{l}敗{d}分）で決着`,
          `激闘のペナント閉幕――{club}は{w}勝{l}敗{d}分のリーグ{rank}位`,
        ],
        { club, w: st.w, l: st.l, d: st.d, rank },
      ),
      detail:
        rank === 1
          ? '堂々のリーグ王者としてクライマックスシリーズ最終ステージ、そして日本シリーズ制覇へ挑む！'
          : rank <= 3
            ? 'Aクラス入りを達成！短期決戦のクライマックスシリーズから下克上・日本一を狙う。'
            : '悔しさを胸にオフシーズンへ。ドラフト・FA・育成で戦力を鍛え直し、来季の逆襲を誓う。',
    };
  }

  const ownRemaining = schedule.filter(
    (g) => !g.played && (g.homeKey === playerTeam || g.awayKey === playerTeam),
  ).length;
  if (ownRemaining === 0) {
    // The club's own games are done while others still play: nothing is 「最終盤へ」 any more.
    return {
      tag: `${year}年 全日程終了`,
      headline: pickTemplate(
        `${seedKey}:ownEndH`,
        [
          `{club}は全日程を終えて{w}勝{l}敗{d}分の{rank}位――他球団の残り試合を見守る`,
          `143試合を戦い終えた{clubAb}、現在{rank}位で最終順位の確定を待つ`,
        ],
        { club, clubAb, w: st.w, l: st.l, d: st.d, rank },
      ),
      detail: myRace?.clinchedPennant
        ? 'リーグ優勝はすでに確定。他球団の消化試合が終わればポストシーズンが始まる。'
        : '自力で順位を動かす試合はもうない。残る他球団の結果で最終順位が決まる。',
    };
  }

  const month = Number(nextGame.date.slice(5, 7));

  if (myRace?.clinchedPennant) {
    return {
      tag: 'リーグ優勝決定！',
      headline: pickTemplate(
        `${seedKey}:clinchH`,
        [
          `祝・ペナント制覇！{club}は残り{rem}試合を戦い抜き短期決戦へ調整`,
          `王者・{club}！リーグ優勝を決め、視線はクライマックス＆日本シリーズへ（残り{rem}試合）`,
          `歓喜のV達成！{clubAb}が圧倒的な強さで頂点に立ち、残り{rem}試合で最終調整へ`,
        ],
        { club, clubAb, rem: myRace.remaining },
      ),
      detail: pickVariant(`${seedKey}:clinchD`, [
        `現在${st.w}勝${st.l}敗。主力の疲労抜きと個人タイトル争いの後押しを両立しながらポストシーズンの決戦に備えたい。`,
        `優勝決定後の消化試合こそ若手の絶好のテスト機会。層の厚さをさらに磨いてポストシーズンへ臨もう。`,
        `本拠地のファンへ勝利を届けつつ、先発陣のローテーションを短期決戦仕様へ整えていく段階だ。`,
      ]),
    };
  }

  // Strictly gate magic number announcement on NPB's magicLit (remaining <= 60 AND all rivals lost self-control)!
  if (rank === 1 && magicLit(myRace) && myRace.magic > 0) {
    return {
      tag: `優勝マジック「${myRace.magic}」点灯中`,
      headline: pickTemplate(
        `${seedKey}:magicH`,
        [
          `首位快走の{clubAb}！歓喜のゴールテープまでマジック{m}（残り{rem}試合）`,
          `優勝へのカウントダウン！{club}にマジック「{m}」が灯る終盤戦（残り{rem}試合）`,
          `頂点は目前！マジック{m}の{clubAb}、1勝ごとに胴上げが近づく秋（残り{rem}試合）`,
          `ペナント奪取へマジック{m}！首位・{clubAb}が他球団の自力Vを消滅させ独走態勢（残り{rem}試合）`,
        ],
        { club, clubAb, m: myRace.magic, rem: myRace.remaining },
      ),
      detail: pickCombo2(
        `${seedKey}:magicD`,
        [
          'ライバル球団の自力優勝が消滅し、主導権は完全に手の中にある。',
          'スタンドも毎日マジックボードの数字が減るたびに大歓声に包まれている。',
          '1つ勝つごとに重圧が歓喜へと変わっていく充実の終盤戦。',
          '投打ともに王者の風格が漂う戦いぶりだが、油断は禁物だ。',
        ],
        [
          '足元をすくわれぬよう1戦必勝で一気にゴールテープを切りたい。',
          '直接対決をきっちり制して、本拠地での華やかな胴上げを実現しよう！',
          '主力とリリーフのコンディションを万全に保ちながら歓喜の瞬間へ突き進もう。',
          '最後まで自分たちの野球を貫き、文句なしのペナント制覇を成し遂げたい。',
        ],
      ),
    };
  }

  // The club in 3rd, the last CS place, and how far the club is behind it.
  const thirdKey = leagueKeys.find((key) => standings[key]?.rank === 3);
  const third = thirdKey ? standings[thirdKey] : null;
  const gbThirdGames = third ? Math.max(0, (third.w - st.w + (st.l - third.l)) / 2) : null;
  const values = {
    club,
    clubAb,
    leagueLabel,
    playedCount,
    rank,
    w: st.w,
    l: st.l,
    gb,
    leaderAb,
    gbLeader: st.gb && st.gb !== '-' ? Number(st.gb) : 0,
    thirdAb: thirdKey ? TINFO[thirdKey].press : '',
    ...(gbThirdGames === null ? {} : { gbThirdGames, gbThird: `${gbThirdGames.toFixed(1)}ゲーム` }),
  };

  // Opening burst (first ~12 games): emphasize early sample size rather than overreacting
  if (playedCount <= 12) {
    return {
      tag: '開幕序盤カード',
      headline: pickTemplate(
        `${seedKey}:earlyH`,
        [
          `開幕{playedCount}試合消化――{clubAb}は{w}勝{l}敗の{rank}位スタート`,
          `ペナント最序盤（{playedCount}試合終了）、{club}は現在{rank}位（{w}勝{l}敗）`,
          `立ち上がりの{playedCount}戦を終え{w}勝{l}敗！{clubAb}は{leagueLabel}{rank}位につける`,
          `新シーズン序盤戦！{playedCount}試合を終えて{clubAb}は{w}勝{l}敗（現在{rank}位）`,
        ],
        values,
      ),
      detail: rankSituationDetail(`${seedKey}:earlyD`, rank, values, 'spring'),
    };
  }

  if (month <= 4) {
    return {
      tag: '春の序盤戦レポート（4月）',
      headline: pickTemplate(
        `${seedKey}:aprH`,
        [
          `春先の{playedCount}試合消化、{clubAb}は現在{rank}位（{w}勝{l}敗）`,
          `4月戦線が白熱！{club}は{w}勝{l}敗で{leagueLabel}{rank}位を走行中`,
          `序盤の勢力図が見え始める4月――{clubAb}は{rank}位（{w}勝{l}敗）`,
          `春のペナント攻防、{playedCount}戦を終えた{clubAb}は現在{rank}位（{w}勝{l}敗）`,
        ],
        values,
      ),
      detail: rankSituationDetail(`${seedKey}:aprD`, rank, values, 'spring'),
    };
  }

  if (nextGame.isInterleague) {
    return {
      tag: 'セ・パ交流戦',
      headline: pickTemplate(
        `${seedKey}:ilH`,
        [
          `鬼門か飛躍か――セ・パ交流戦の真っ只中（現在{leagueLabel}{rank}位・{w}勝{l}敗）`,
          `他リーグとの真剣勝負！交流戦を戦う{clubAb}は現在{leagueLabel}{rank}位（{w}勝{l}敗）`,
          `ペナントの風向きを変える交流戦シーズン！{club}は{rank}位（{w}勝{l}敗）で挑む`,
          `セ・パ激突の交流戦カード！{leagueLabel}{rank}位（{w}勝{l}敗）の{clubAb}が勝負に出る`,
        ],
        values,
      ),
      detail: rankSituationDetail(`${seedKey}:ilD`, rank, values, 'interleague'),
    };
  }

  if (month === 5 || month === 6) {
    const tag = month === 5 ? '初夏のペナント攻防（5月）' : 'リーグ戦再開・前半戦終盤（6月）';
    return {
      tag,
      headline: pickTemplate(
        `${seedKey}:mjH`,
        [
          `{month}月戦線！{clubAb}は{w}勝{l}敗で{leagueLabel}{rank}位{gapNote}`,
          `中盤へ差し掛かる{month}月の陣――{club}は現在{rank}位（{w}勝{l}敗{gapNote}）`,
          `一進一退の{month}月ペナントレース、{clubAb}は{rank}位（{w}勝{l}敗）で推移`,
          `前半戦の折り返しが見える{month}月！{clubAb}は現在{leagueLabel}{rank}位（{w}勝{l}敗）`,
        ],
        {
          ...values,
          month,
          gapNote: rank === 1 ? '・首位堅持' : `（首位${leaderAb}と${gb}差）`,
        },
      ),
      detail: rankSituationDetail(`${seedKey}:mjD`, rank, values, 'mayJune'),
    };
  }

  if (month === 7 || month === 8) {
    const gbText = rank === 1 ? '首位をキープ' : `首位・${leaderAb}と${gb}差`;
    return {
      tag: month === 7 ? '球宴前後の勝負所（7月）' : '真夏の総力戦・長期ロード（8月）',
      headline: pickTemplate(
        `${seedKey}:sumH`,
        [
          `酷暑の{month}月戦線！{clubAb}は{rank}位（{gbText}）で勝負の夏場へ`,
          `サバイバルの{month}月連戦――{club}は{w}勝{l}敗の{rank}位（{gbText}）`,
          `ペナント最大の山場・{month}月！{clubAb}は現在{rank}位（{gbText}）で奮闘中`,
          `熱帯夜の激闘が続く{month}月、{clubAb}は{leagueLabel}{rank}位（{gbText}）`,
        ],
        { ...values, month, gbText },
      ),
      detail: rankSituationDetail(`${seedKey}:sumD`, rank, values, 'summer'),
    };
  }

  // September - October stretch run
  const leaderMagicNote =
    rank > 1 && magicLit(leaderRace) && !leaderRace.clinchedPennant
      ? `首位・${leaderAb}にM${leaderRace.magic}が灯る中、`
      : '';

  if (rank <= 3) {
    return {
      tag: '秋の最終決戦（9・10月）',
      headline: pickTemplate(
        `${seedKey}:sepTopH`,
        [
          `{leaderMagicNote}{clubAb}は現在Aクラス{rank}位（残り{rem}試合）！`,
          `ヒリつく秋の順位争い！{leaderMagicNote}{club}は{rank}位（残り{rem}試合）で最終盤へ`,
          `1戦の重みが倍増する終盤戦――{leaderMagicNote}{clubAb}は現在{rank}位（残り{rem}試合）`,
          `クライマックスへ向けた正念場！{leaderMagicNote}{clubAb}は{w}勝{l}敗の{rank}位（残り{rem}試合）`,
        ],
        { ...values, leaderMagicNote, rem: myRace?.remaining ?? 0 },
      ),
      detail: rankSituationDetail(`${seedKey}:sepTopD`, rank, values, 'stretch'),
    };
  }

  return {
    tag: myRace?.eliminatedClimax ? '終盤戦・来季への布石' : '終盤CS争いサバイバル',
    headline: pickTemplate(
      `${seedKey}:sepLowH`,
      [
        `{clubAb}は現在{rank}位（残り{rem}試合）――意地を見せる秋の終盤戦`,
        `残り{rem}試合のサバイバル！{club}は現在{rank}位（{w}勝{l}敗）から反撃を狙う`,
        `最後まで目の離せない秋――{clubAb}は{leagueLabel}{rank}位（残り{rem}試合）`,
      ],
      { ...values, rem: myRace?.remaining ?? 0 },
    ),
    detail: myRace?.eliminatedClimax
      ? pickVariant(`${seedKey}:elimCs`, [
          'CS進出の可能性は潰えたが、来季につながる若手の実戦抜擢と個人タイトル後押しに注力したい。',
          '上位球団の優勝・CS争いに一泡吹かせる意地の戦いと、次世代の芽吹きを両立させたい終盤戦だ。',
          '悔しいシーズンとなった分、残り試合で来季の軸となる投打の収穫を一つでも多く持ち帰りたい。',
        ])
      : rankSituationDetail(`${seedKey}:sepLowD`, rank, values, 'stretch'),
  };
}

/**
 * Rich deterministic standings / pennant-race commentary for `RaceCard` (`DashboardTab` & `StandingsTab`).
 * Produces hundreds of varied lines for the exact same rank by combining lead situation + tactical tail.
 */
export function describeRaceCardCommentary(input: {
  team: TeamKey;
  rank: number;
  record: StandingRecord;
  status?: RaceStatus;
  leaderKey: TeamKey;
  leaderStatus?: RaceStatus;
  secondGapNum?: number;
  csMarginNum?: number;
  streak?: string;
  year: number;
}): string {
  const { team, rank, record, status, leaderKey, leaderStatus, year } = input;
  const clubAb = TINFO[team].press;
  const leaderAb = TINFO[leaderKey].press;
  const played = record.g;
  const diff = record.w - record.l;
  const chokinText = diff > 0 ? `貯金${diff}` : diff < 0 ? `借金${Math.abs(diff)}` : '勝率5割';
  const gbText = record.gb && record.gb !== '-' ? `${record.gb}差` : 'ゲーム差なし';
  const leaderMagicPrefix =
    rank > 1 && magicLit(leaderStatus) && !leaderStatus.clinchedPennant
      ? `首位・${leaderAb}にM${leaderStatus.magic}が灯る中、`
      : '';
  const seedKey = `racecard:${year}:${team}:${played}:${record.w}:${record.l}:${rank}:${input.streak ?? ''}`;

  if (played === 0) {
    return pickVariant(`${seedKey}:zero`, [
      `${clubAb}はいよいよ開幕戦を迎える。最初の3連戦で勝ち越し、勢いよく滑り出したい。`,
      `横一線から始まる143試合のペナントレース。開幕ダッシュで上位の風をつかみたい。`,
      `充実のキャンプを経ていざ開幕へ。投打の軸で初戦の白星をもぎ取りたい。`,
    ]);
  }

  if (status?.clinchedPennant) {
    return pickVariant(`${seedKey}:pennant`, [
      `見事リーグ制覇を達成（${chokinText}）！万全のコンディション調整で短期決戦の頂点を目指す。`,
      `他球団を寄せ付けぬ強さでペナント奪取！ここからはCS・日本シリーズ制覇へ視線を切り替える。`,
      `歓喜の優勝決定後も${chokinText}の貫禄。主力休養と若手の実戦テストを両立したい。`,
    ]);
  }

  if (rank === 1 && magicLit(status) && status.magic > 0) {
    return pickCombo2(
      `${seedKey}:mLit`,
      [
        `全ライバルの自力Vを消し去り、優勝マジック「${status.magic}」が点灯中（${chokinText}）！`,
        `歓喜へのカウントダウンは残りM${status.magic}（${chokinText}）！`,
        `首位・${clubAb}に輝くマジック${status.magic}！`,
        `頂点までマジック${status.magic}と独走態勢に入った${clubAb}（${chokinText}）。`,
      ],
      [
        '2位との直接対決を叩けば一気にマジックが減る絶好の展開だ。',
        '浮足立つことなく普段通りの投手を中心とした守りの野球を貫きたい。',
        '残り試合数を考えれば圧倒的優位。怪我人だけを出さずにゴールへ駆け抜けよう。',
        '本拠地ファンの前で胴上げを決めるべく、1戦ごとに着実に白星を積み上げたい。',
      ],
    );
  }

  if (played <= 10) {
    return pickCombo2(
      `${seedKey}:early`,
      [
        `開幕${played}試合を終えて${chokinText}の現在${rank}位。`,
        `まだ最序盤の${played}試合消化時点（${rank}位・${chokinText}）。`,
        `立ち上がりは${record.w}勝${record.l}敗で${rank}位につける展開。`,
        `開幕カードからの入りは現在${rank}位（${chokinText}）。`,
      ],
      [
        'まだマジックや順位を気にする段階ではなく、先発が一巡・二巡する中でチームの型を作りたい。',
        '一戦ごとに首位が入れ替わる春先。目の前のカード勝ち越しだけを積み重ねていこう。',
        '投打の状態を見極めつつ、調子の上がっている選手を柔軟に起用したい時期だ。',
        '序盤の星勘定以上に、救援陣の無茶な連投を避けて長いシーズンに備えたい。',
      ],
    );
  }

  if (rank === 1) {
    const leadMargin = input.secondGapNum ?? 0;
    const isTight = leadMargin <= 2.0;
    return isTight
      ? pickCombo2(
          `${seedKey}:r1tight`,
          [
            `現在${chokinText}で首位に立つものの、2位以下が僅差でひしめく大混戦！`,
            `紙一重の首位攻防をリードする${clubAb}（${chokinText}）！`,
            `連敗すれば即座に順位が入れ替わる緊迫の首位キープ（${chokinText}）。`,
            `頭一つ抜け出したい首位・${clubAb}（現在${chokinText}）。`,
          ],
          [
            'まだ追う球団に自力優勝が残っており、直接対決のカード頭が極めて重要になる。',
            '1点差ゲームを確実に拾うブルペン運用で、混戦から一歩抜け出したい。',
            'マークが厳しくなる中、下位打線からのチャンスメイクで主砲を楽にしたいところだ。',
            '焦らずカード2勝1敗ペースを守り続ければ、終盤に自然とマジック点灯が見えてくる。',
          ],
        )
      : pickCombo2(
          `${seedKey}:r1wide`,
          [
            `${chokinText}を蓄え、2位に${leadMargin.toFixed(1)}差をつけて堂々の首位快走！`,
            `安定した投打のバランスでリーグの主導権を握る首位・${clubAb}（${chokinText}）！`,
            `大崩れしない試合運びが光り、${leadMargin.toFixed(1)}差リードでトップを疾走中！`,
            `貯金を順調に伸ばし（${chokinText}）、首位固めに入る${clubAb}。`,
          ],
          [
            '追う展開でも終盤に引っ繰り返せる総合力の高さが際立っている。',
            '無理な酷使を避けて主力のコンディションを整えながら、さらに差を広げたい。',
            'ライバル球団の自力V消滅・マジック点灯へ向けて着実に包囲網を狭めている。',
            '連敗を2で止める復元力の高さこそ、今の首位の座を支える最大の要因だ。',
          ],
        );
  }

  if (rank === 2) {
    return (
      leaderMagicPrefix +
      pickCombo2(
        `${seedKey}:r2`,
        [
          `首位・${leaderAb}を${gbText}で追う好位置の2位（${chokinText}）！`,
          `トップ${leaderAb}の背中をロックオンするリーグ2位（${gbText}・${chokinText}）。`,
          `Aクラス2位を堅実にキープしつつ、首位まで${gbText}に迫る${clubAb}！`,
          `逆転ペナントとCS本拠地開催権の両方を睨む2位（首位と${gbText}）。`,
        ],
        [
          '首位との直接対決で勝ち越せば一気にゲーム差を詰められる絶好のポジションだ。',
          '下位球団との取りこぼしをなくし、大型連勝の波を待ちたい。',
          '先発の柱を上位カードにぶつけるローテ再編も十分に選択肢に入る局面だ。',
          '追う立場ならではの思い切りの良さで、首位のプレッシャーを煽り続けたい。',
        ],
      )
    );
  }

  if (rank === 3) {
    return pickCombo2(
      `${seedKey}:r3`,
      [
        `Aクラス最後の椅子・3位を死守する戦いが続く（${chokinText}・首位と${gbText}）。`,
        `現在CS圏内の3位（${chokinText}）！4位以下との攻防と上位追撃が交錯する位置だ。`,
        `しぶとく3位ラインに踏みとどまる${clubAb}（首位${leaderAb}と${gbText}）。`,
        `貯金と借金の狭間で踏ん張るリーグ3位（現在${chokinText}）。`,
      ],
      [
        'まずは4位との直接対決で確実に星を拾い、Aクラスの足場を固めたい。',
        '接戦での継投ミスや守備のほころびを防げば、2位浮上も十分に射程圏内だ。',
        '打線のつながりをもう一段高め、カード勝ち越しを積み重ねていきたい。',
        'ここでの粘りが秋のクライマックスシリーズ進出へ直結する正念場だ。',
      ],
    );
  }

  if (rank === 4) {
    return pickCombo2(
      `${seedKey}:r4`,
      [
        `CS圏内の3位背中を追いかける4位（${chokinText}・首位と${gbText}）。`,
        `Aクラス浮上へ虎視眈々と牙を研ぐリーグ4位（現在${chokinText}）！`,
        `あとひと押しで上位グループに食い込める4位の位置（首位と${gbText}）。`,
        `中位4位で我慢の星勘定が続く${clubAb}（${chokinText}）。`,
      ],
      [
        '連勝ひとつで景色が一変する位置だけに、まずは勝率5割ライン突破を目指したい。',
        '3位球団との直接対決に照準を合わせ、表ローテをぶつけて差を詰めたい。',
        '得点力不足の試合を減らすため、機動力を絡めた攻撃で1点をもぎ取りたい。',
        'ファームで好調な選手を一軍へ吸い上げ、チームに新しい風を吹き込みたいところだ。',
      ],
    );
  }

  if (rank === 5) {
    return pickCombo2(
      `${seedKey}:r5`,
      [
        `現在5位（${chokinText}・首位と${gbText}）と苦しい戦いが続く${clubAb}。`,
        `反撃の糸口を探るリーグ5位（現在${chokinText}）。`,
        `投打の噛み合わせを立て直したい5位の位置（首位${leaderAb}と${gbText}）。`,
        `下位5位に甘んじているが、まだ諦める段階ではない（${chokinText}）。`,
      ],
      [
        '大型連敗さえ防ぎながらカード勝ち越しを拾えば、中位戦線へ一気に戻れる。',
        '先発陣がゲームを作り、終盤勝負に持ち込む基本の形を再構築したい。',
        '不振のベテランと伸び盛りの若手の見極めを行い、打線の活力を取り戻そう。',
        '1つの劇的勝利がチームの重い空気を吹き飛ばすきっかけになるはずだ。',
      ],
    );
  }

  return pickCombo2(
    `${seedKey}:r6`,
    [
      `現在6位（${chokinText}・首位と${gbText}）から巻き返しを期す${clubAb}。`,
      `最下位脱出へ向けた試練の戦いが続く（現在${chokinText}）。`,
      `苦しい星勘定（${record.w}勝${record.l}敗）で6位に沈む正念場。`,
      `ここから意地の反撃を見せたい6位・${clubAb}（${chokinText}）。`,
    ],
    [
      'まずは連敗ストップとカード勝ち越しを最優先に、守備からリズムを立て直したい。',
      '思い切ったコンバートや若手抜擢など、常識にとらわれない一手で空気を変えたい。',
      '四死球や失策絡みの失点を減らせば、自然と接戦を拾えるようになるはずだ。',
      '上位球団に一泡吹かせる快勝劇を演出し、スタンドのファンに希望を届けたい。',
    ],
  );
}

/** #32: September+ Individual Title Race Dead-Heat Ticker. */
export function buildTitleDeadHeatAlerts(input: {
  teams: Teams;
  schedule: readonly ScheduleGame[];
  stats: AccumulatedStats;
}): string[] {
  const played = input.schedule.filter((g) => g.played);
  if (played.length < 480) return []; // Show from mid/late August onward (~80+ games per club)
  // Once every game is in, the races are decided: the titles panel reports the winners,
  // and a 「最終盤へ」 alert would describe a race that is already over.
  if (played.length >= input.schedule.length) return [];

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
          ab: TINFO[tk].press,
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
          ab: TINFO[tk].press,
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

    const bySv = [...pitchers].sort((a, b) => b.sv - a.sv);
    if (bySv.length >= 2 && bySv[0]!.sv >= 20 && bySv[0]!.sv - bySv[1]!.sv <= 2) {
      const a = bySv[0]!;
      const b = bySv[1]!;
      alerts.push(
        `【${lgName}最多セーブ争い】守護神・${a.name}（${a.ab}・${a.sv}S）と${b.name}（${b.ab}・${b.sv}S）が僅差のデッドヒート！`,
      );
    }
  };

  checkLeague('セ', CENTRAL);
  checkLeague('パ', PACIFIC);
  return alerts.slice(0, 4);
}

/** #33: Mid-season growth & veteran fatigue narrative context (always includes `cpLabel`). */
export function describeMidSeasonShiftReason(shift: {
  playerId: string;
  playerName: string;
  age: number;
  deltaOvr: number;
  summary: string;
  checkpoint: 'interleague' | 'lateSummer';
}): string {
  const cpLabel = shift.checkpoint === 'interleague' ? '交流戦期間の一軍実戦' : '真夏の連戦';
  const key = `shift:${shift.playerId}:${shift.checkpoint}:${shift.deltaOvr}`;
  if (shift.summary.includes('実戦成長') || shift.deltaOvr > 0) {
    const sign = shift.deltaOvr >= 0 ? `+${shift.deltaOvr}` : String(shift.deltaOvr);
    return pickTemplate(
      `${key}:up`,
      [
        `{cpLabel}でプロの球筋と勝負勘を掴み、{summary}（OVR {sign}）の手応え！`,
        `緊張感ある{cpLabel}をくぐり抜けたことで一皮むけ、{summary}（OVR {sign}）と急成長を見せた！`,
        `{cpLabel}での出場機会がそのまま自信へと変わり、{summary}（OVR {sign}）の嬉しいステップアップ！`,
      ],
      { cpLabel, summary: shift.summary, sign },
    );
  }
  return pickTemplate(
    `${key}:down`,
    [
      `長丁場の{cpLabel}による蓄積疲労が見られ、{summary}。休養日を挟んだ起用ケアも検討したい。`,
      `過密日程の{cpLabel}でややコンディションが下降し、{summary}。早めのリフレッシュが鍵となる。`,
    ],
    { cpLabel, summary: shift.summary },
  );
}

/** #34: Coach training-policy commentary in offseason development notices & training UI
 * (every line starts with 'コーチ評'). 8b: the words follow the change: a fall is not praised
 * as building a base, +3 is not 大きく成長 (that is +5 and over), the training's own lines
 * are for a real gain (+2 and over), and a pitcher is not told about 走攻守. */
export function describeCoachTrainingComment(
  policy: TrainPolicyId,
  deltaOvr: number,
  isPitcher = false,
): string {
  const tier = deltaOvr >= 5 ? 'big' : deltaOvr >= 2 ? 'up' : deltaOvr <= -2 ? 'down' : 'flat';
  const key = `train:${policy}:${deltaOvr}:${isPitcher ? 'p' : 'b'}`;
  if (tier === 'down') {
    return isPitcher
      ? pickVariant(`${key}:down`, [
          'コーチ評「球威の落ち込みは隠せない。投げ方と調整の仕方を見直して、もう一度立て直そう。」',
          'コーチ評「数字は正直に落ちた。登板間隔や役割も含めて、今の体に合ったやり方を一緒に探したい。」',
        ])
      : pickVariant(`${key}:down`, [
          'コーチ評「体のキレが落ちてきているのは確かだ。役割と調整法を見直して来季に備えたい。」',
          'コーチ評「数字は正直に落ちた。年齢と向き合いながら、今の体でできることを突き詰めよう。」',
        ]);
  }
  if (policy === 'balanced') {
    if (tier === 'big') {
      return isPitcher
        ? 'コーチ評「投球全体の出力がひと回り大きくなった。今季の飛躍が楽しみだぞ。」'
        : 'コーチ評「走攻守の出力がひと回り大きくなった。今季の飛躍が楽しみだぞ。」';
    }
    return tier === 'up'
      ? pickVariant(`${key}:balUp`, [
          'コーチ評「基礎体力から実戦技術まで、バランス良く底上げできた充実のキャンプだった。」',
          'コーチ評「全体メニューを地道にこなした分が、そのまま数字に表れてきた。」',
        ])
      : pickVariant(`${key}:balFlat`, [
          'コーチ評「大きな偏りなく全体メニューを消化し、今の力をしっかり保っている。」',
          'コーチ評「怪我なく総合練習を完走できた。実戦の中でさらに感覚を研ぎ澄ませていきたい。」',
        ]);
  }
  if (tier === 'flat') {
    const focus: Record<Exclude<TrainPolicyId, 'balanced'>, string> = {
      power: 'パワー',
      contact: 'ミート',
      speed: '走塁',
      defense: '守備',
      velocity: '球速',
      control: '制球',
      stamina_t: 'スタミナ',
    };
    return pickTemplate(
      `${key}:flat`,
      [
        'コーチ評「{focus}強化の手応えはあるが、数字にはまだ表れていない。続けることが大事だ。」',
        'コーチ評「{focus}のメニューは消化できた。形になるのはこれからだ。」',
      ],
      { focus: focus[policy] },
    );
  }
  const map: Record<Exclude<TrainPolicyId, 'balanced'>, readonly string[]> = {
    power: [
      'コーチ評「連日のロングティーとウエイト強化で、打球の初速と角度が目に見えて変わったぞ。」',
      'コーチ評「下半身の地面反力をバットに伝える感覚を掴んだな。逆方向にも伸びるようになった。」',
      'コーチ評「振り込みの量がスイングの厚みに直結している。甘い球を一発で仕留める迫力が出た。」',
    ],
    contact: [
      'コーチ評「徹底した逆方向打ちと緩急対応マシン練習で、バットコントロールに磨きがかかった。」',
      'コーチ評「ボールを懐まで長く呼び込めるようになり、追い込まれてからの粘りが段違いだ。」',
      'コーチ評「頭の位置がブレなくなったのが最大の収穫。確率の高いシュアな打撃が期待できるぞ。」',
    ],
    speed: [
      'コーチ評「スタート姿勢と帰塁・ベースランニングを徹底的に鍛え、一歩目の切れが増している。」',
      'コーチ評「瞬発系メニューの成果でトップスピードへの到達が速くなった。塁上で相手を揺さぶれるぞ。」',
      'コーチ評「スライディング技術と走塁判断も磨かれた。足で1点をもぎ取る準備は万端だ。」',
    ],
    defense: [
      'コーチ評「特守での泥まみれの反復練習が実を結び、ゴロへの入り方と送球の安定感が向上した。」',
      'コーチ評「一歩目の反応とグラブから握り替えるスピードが速くなった。安心して守備を任せられる。」',
      'コーチ評「ポジショニングと連係確認を徹底したことで、難しい打球も落ち着いて処理できている。」',
    ],
    velocity: [
      'コーチ評「下半身主導のフォーム改造と出力強化がハマり、直球の球威が一段上がったな。」',
      'コーチ評「指先への力の伝わり方が抜群に良くなり、打者の手元でホップする強い真っ直ぐになったぞ。」',
      'コーチ評「体幹と股関節の柔軟性が増し、終盤でもスピードが落ちない力強い腕の振りが身についた。」',
    ],
    control: [
      'コーチ評「ブルペンでの徹底した低め・コーナーへの投げ込みで、リリースの再現性が高まった。」',
      'コーチ評「軸足のバランスが安定したことで、苦しいカウントでも狙ったコースへ投げ切れている。」',
      'コーチ評「無駄な力みが抜けてフォームが洗練された。四球で自滅しない計算できる投球になりそうだ。」',
    ],
    stamina_t: [
      'コーチ評「走り込みと投げ込みの量を増やし、終盤でも球威が落ちないタフな体を作れた。」',
      'コーチ評「心肺機能と下半身の粘りが強化され、100球を超えてもフォームが崩れなくなっている。」',
      'コーチ評「年間を通してローテ・ブルペンを守り抜くための土台がしっかり出来上がったぞ。」',
    ],
  };
  return pickVariant(key, map[policy]);
}

/** #36: Contextual injury description flavor & star-player return welcome notice. */
export function describeInjuryContext(injury: InjuryEvent): string {
  const key = `inj:${injury.playerId}:${injury.days}:${injury.severity}`;
  if (injury.isP) {
    if (injury.severity === 'heavy') {
      return pickVariant(`${key}:pH`, [
        '登板後に強い張りを訴えて精密検査を受け、長期のリハビリプログラムに入ることとなった。',
        '投球フォームのバランスを崩した際に患部を痛め、今季の戦線から長期離脱を余儀なくされた。',
        '全力投球の負荷が重なり無念の長期離脱。焦らず万全の状態を取り戻すための治療に専念する。',
      ]);
    }
    if (injury.severity === 'mid') {
      return pickVariant(`${key}:pM`, [
        'ブルペン調整中に違和感を覚え、大事を取って戦列を離れ、ノースロー調整に入る。',
        '登板翌日に患部の張りが引かず一時離脱。二軍施設で段階的にキャッチボール再開を目指す。',
      ]);
    }
    return pickVariant(`${key}:pL`, [
      '連戦による軽度の張りが見られるため、無理をさせず短期のコンディショニング調整を行う。',
      '軽微な疲労症状のため数日間のリフレッシュ調整へ。大きな怪我を未然に防ぐ判断だ。',
    ]);
  }

  if (injury.severity === 'heavy') {
    return pickVariant(`${key}:bH`, [
      '全力疾走・交錯プレーの際に患部を強く痛め、長期離脱の痛いアクシデントとなった。',
      'フルスイング後の強い痛みにより戦線離脱。代役メンバーの奮起が急務となる。',
      'ダイビングプレーの際に負傷し精密検査へ。復帰まで時間を要する苦しい試練となった。',
    ]);
  }
  if (injury.severity === 'mid') {
    return pickVariant(`${key}:bM`, [
      '守備・走塁中に違和感を訴えて途中交代。数週間の別メニュー調整で回復を待つ。',
      '打席でのスイング時に張りを覚えて戦列を離れる。完治を優先して実戦復帰の時期を見極める。',
    ]);
  }
  return pickVariant(`${key}:bL`, [
    '軽度のコンディション不良のため、数日間の休養と治療で早期復帰を見込む。',
    '連戦の疲労による軽い張り。大事には至らず、短期調整でグラウンドへ戻れる見通しだ。',
  ]);
}

export function describeInjuryReturnWelcome(player: Player, date: string): string {
  const ovr = displayOVR(player, player.isP ? undefined : player.pos);
  const role = player.isP ? (player.role ?? '投手陣') : (player.pos ?? '打線');
  const key = `injRet:${player.id}:${date}`;
  if (ovr >= 72) {
    return pickTemplate(
      `${key}:star`,
      [
        `待望の主力が帰ってきた！リハビリと二軍実戦を経た{name}（OVR {ovr}）が{date}付で戦線復帰、{role}に大きな厚みをもたらす。`,
        `頼れる看板選手が戦線復帰！万全の調整を終えた{name}（OVR {ovr}）が{date}から合流し、{role}の雰囲気が一気に引き締まる。`,
      ],
      { name: player.name, ovr, date, role },
    );
  }
  return `${player.name}が故障から順調に回復し${date}付で戦線復帰。${role}の起用オプションが再び広がる。`;
}

/** #37: Natural-language Club Strength Analyst Summary paragraph (always includes '編成アナリスト総評'). */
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

  return pickTemplate(
    `analyst:${teamName}:${report.overallRank}:${best.label}`,
    [
      `【編成アナリスト総評】現在の{teamName}は12球団総合{rank}位（総合評価 {grade}）。最大の強みは{bestLabel}（{bestRank}位・{bestGrade}）と{secLabel}（{secRank}位・{secGrade}）にあり、ここを軸に勝ち星を計算できる。{urgentText}`,
      `【編成アナリスト総評】12球団比較で総合{rank}位（{grade}ランク）に位置する{teamName}。リーグ屈指の{bestLabel}（{bestRank}位・{bestGrade}）および{secLabel}（{secRank}位・{secGrade}）がチームを牽引する構造だ。{urgentText}`,
    ],
    {
      teamName,
      rank: report.overallRank,
      grade: report.overallGrade,
      bestLabel: best.label,
      bestRank: best.rank,
      bestGrade: best.grade,
      secLabel: second.label,
      secRank: second.rank,
      secGrade: second.grade,
      urgentText,
    },
  );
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

/** A career WAR for one club that makes the best at a slot a club legend (8c). */
export const DREAM_NINE_LEGEND_WAR = 25;
/** A career WAR that makes them one of the club's best at the slot (8c). */
export const DREAM_NINE_SOLID_WAR = 8;

/** #39: Franchise All-Time Dream Nine selection reason caption (always includes formatted WAR). */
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
  const warStr = formatWar(member.war);
  // 8c: the praise follows the record. The best at a slot is a legend only with a legend's
  // total; early in a world (or at a thin slot) the top of the list is just that.
  const templates =
    member.war >= DREAM_NINE_LEGEND_WAR
      ? [
          `{span}に在籍し通算WAR {war}（{subLabel} {subVal}）を積み上げた、{activeTag}{teamName}歴代最強の{slot}。`,
          `通算WAR {war}・{subLabel} {subVal}という圧倒的実績を{span}で刻んだ、{activeTag}{teamName}史に燦然と輝くベスト{slot}。`,
        ]
      : member.war >= DREAM_NINE_SOLID_WAR
        ? [
            `{span}に在籍し通算WAR {war}（{subLabel} {subVal}）を積み上げた、{activeTag}{teamName}歴代屈指の{slot}。`,
            `通算WAR {war}・{subLabel} {subVal}を{span}で残した、{activeTag}{teamName}の{slot}部門の筆頭。`,
          ]
        : [
            `通算WAR {war}（{subLabel} {subVal}、{span}）で、{teamName}の{slot}部門の現時点の首位。${member.isActiveOnClub ? '現役で、これからの積み上げで評価が固まっていく。' : ''}`,
          ];
  return pickTemplate(`dream9:${teamName}:${member.slotLabel}:${member.playerName}`, templates, {
    span,
    war: warStr,
    subLabel: member.subMetricLabel,
    subVal: member.subMetricValue,
    activeTag,
    teamName,
    slot: member.slotLabel,
  });
}

/** #41: Favorite Player ("推し選手") dedicated spotlight feed lines. */
export function buildFavoritePlayerTicker(
  favoritePlayers: readonly Player[],
  stats: AccumulatedStats,
): Array<{ playerId: string; playerName: string; text: string }> {
  return favoritePlayers.slice(0, 5).map((player) => {
    const st = stats[player.id];
    const key = `fav:${player.id}:${player.age}`;
    if ((player.injuryDays ?? 0) > 0) {
      return {
        playerId: player.id,
        playerName: player.name,
        text: `現在リハビリ調整中（残り約${player.injuryDays}試合）。一日も早い一軍復帰が待たれる。`,
      };
    }
    if (player.activeRoster === false) {
      return {
        playerId: player.id,
        playerName: player.name,
        text: pickVariant(`${key}:farm`, [
          `現在は二軍で実戦調整中。次の昇格チャンスへ向けて状態を上げている。`,
          `ファームで汗を流しながら牙を研ぐ日々。一軍コールに備えて準備を進める。`,
        ]),
      };
    }
    if (!st) {
      return {
        playerId: player.id,
        playerName: player.name,
        text: pickVariant(`${key}:bench`, [
          `一軍ベンチ入り中。今季初出場・初登板の瞬間を虎視眈々と狙う。`,
          `開幕一軍・ベンチ待機で出番を待つ。巡ってきた1打席・1イニングで結果を出したい。`,
        ]),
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
  const key = `era:${years[0]!.team}:${firstYear}:${lastYear}:${pennantCount}:${jsCount}`;

  if (jsCount >= 2 || pennantCount >= Math.max(2, Math.ceil(years.length * 0.5))) {
    return {
      title: `球団年代記：${club}「黄金時代」の到来`,
      body: pickVariant(`${key}:dynasty`, [
        `${span}でリーグ優勝${pennantCount}度・日本一${jsCount}度を成し遂げた圧倒的な常勝期。投打の主力と的確なオフ補強が噛み合い、球界の盟主として君臨した栄光の時代となった。`,
        `他球団の追随を許さぬ強さで${span}にペナント${pennantCount}回・日本シリーズ制覇${jsCount}回を達成。生え抜きの充実と勝利の文化が根付いた燦然たる黄金期として球史に刻まれた。`,
      ]),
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

/** 8a: how far October took the club: 'none' (no CS), the round it lost in, 'champion', or
 * null while it is still to play or under way. */
export type SeasonOctober = 'none' | 'firstStage' | 'final' | 'japanSeries' | 'champion' | null;

const OCTOBER_LOSS_LABEL: Record<'firstStage' | 'final' | 'japanSeries', string> = {
  firstStage: 'CSファーストステージ',
  final: 'CSファイナルステージ',
  japanSeries: '日本シリーズ',
};

/**
 * 8a: the owner's word at the end of the season, before the season's grade is decided
 * (buildOwnerVerdictQuote gives it after the Japan Series): it answers whether the goal was
 * met and how far October went, not the goal as if the season were still to play.
 */
export function buildSeasonEndOwnerQuote(input: {
  year: number;
  teamKey: TeamKey;
  rank: number;
  goal: { label: string; met: boolean } | null;
  october: SeasonOctober;
  trust: number;
}): string {
  const { year, teamKey, rank, goal, october, trust } = input;
  const key = `owner-season-end:${year}:${teamKey}:${october ?? 'ahead'}:${goal?.met ?? 'none'}`;
  const lost = october === 'firstStage' || october === 'final' || october === 'japanSeries';
  const stage = lost ? OCTOBER_LOSS_LABEL[october] : '';
  const shaky = trust <= 35;
  if (october === 'champion')
    return `オーナー「日本一、本当によくやってくれた！今季の戦いは${TINFO[teamKey].n}の誇りだ。」`;
  if (!goal)
    return october === null
      ? 'オーナー「長いシーズン、ご苦労だった。短期決戦も悔いのないように戦ってくれ。」'
      : `オーナー「${rank}位で今季を終えた。来季に向けて、編成の話をじっくりしよう。」`;
  if (goal.met) {
    if (october === null)
      return pickVariant(key, [
        `オーナー「目標の${goal.label}を果たしてくれた。短期決戦は勢いだ、存分に暴れてきてくれ。」`,
        `オーナー「${goal.label}、見事だった。ここからはおまけではない、頂点を狙ってくれ。」`,
      ]);
    if (october === 'none')
      return `オーナー「目標の${goal.label}は果たしてくれた。来季はCSの舞台に立つ姿を見たい。」`;
    if (october === 'japanSeries')
      return 'オーナー「日本シリーズまで勝ち進んでくれた。あと一歩の悔しさは、来季に晴らそう。」';
    return pickVariant(key, [
      `オーナー「目標は果たした。${stage}で敗れたのは悔しいが、来季につながる戦いだった。」`,
      `オーナー「${goal.label}は見事だった。${stage}の悔しさを、来季の糧にしてほしい。」`,
    ]);
  }
  if (october === null)
    return 'オーナー「目標には届かなかったが、まだ短期決戦が残っている。ここで意地を見せてくれ。」';
  if (lost)
    return shaky
      ? `オーナー「目標に届かず、${stage}で終わった。来季は結果で応えてもらわないと困る。」`
      : `オーナー「目標には届かなかったが、${stage}まで戦い抜いた。来季は結果で応えてほしい。」`;
  return shaky
    ? `オーナー「${rank}位、目標の${goal.label}には遠く及ばなかった。このままでは、私もかばいきれない。」`
    : pickVariant(key, [
        `オーナー「${rank}位、目標の${goal.label}には届かなかった。オフの編成で立て直しを頼む。」`,
        `オーナー「今季は${rank}位に終わった。何が足りなかったのか、一緒に洗い出そう。」`,
      ]);
}

/** 8a: the season summary's line to next season. */
export function buildNextSeasonLine(input: {
  year: number;
  teamKey: TeamKey;
  goalMet: boolean | null;
  october: SeasonOctober;
  rising: { name: string; age: number } | null;
}): string {
  const { year, teamKey, goalMet, october, rising } = input;
  const key = `next-season:${year}:${teamKey}:${october ?? 'ahead'}:${goalMet ?? 'none'}`;
  const aim =
    october === 'champion'
      ? '来季は連覇への挑戦が始まります。'
      : october === 'japanSeries'
        ? '来季は、日本一まであと一歩の壁を越えに行きます。'
        : goalMet
          ? pickVariant(key, [
              '来季は今季を上回る順位を目指します。',
              '来季は一段上の目標が待っています。',
            ])
          : pickVariant(key, [
              '来季こそ巻き返しを。オフの補強とドラフトが最初の一手になります。',
              '来季へ向けて、足りなかったところを冬のうちに埋めましょう。',
            ]);
  const young = rising ? `${rising.name}（${rising.age}歳）の伸びしろも楽しみです。` : '';
  return `${year + 1}年へ：${aim}${young}`;
}
