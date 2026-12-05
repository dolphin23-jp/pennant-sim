// 用語集: the words a screen uses without explaining them, each with a one-line summary (shown
// where the word is tapped) and a fuller note (the glossary sheet). The notes say what the
// number means in this game, not only in baseball at large.

export type GlossaryCategory = 'ability' | 'stats' | 'club' | 'game';

export const GLOSSARY_CATEGORY_LABEL: Record<GlossaryCategory, string> = {
  ability: '選手の能力',
  stats: '成績の指標',
  club: '球団運営',
  game: '試合と日程',
};

export interface GlossaryEntry {
  id: string;
  term: string;
  /** Other spellings a search should find. */
  aliases?: readonly string[];
  category: GlossaryCategory;
  /** One sentence. */
  summary: string;
  /** A short paragraph: how it is made and how to read it. */
  detail: string;
}

export const GLOSSARY: readonly GlossaryEntry[] = [
  // 選手の能力
  {
    id: 'ovr',
    term: 'OVR（総合OVR）',
    aliases: ['OVR', '総合'],
    category: 'ability',
    summary: '本職の守備位置（投手は役割）での総合評価。どの画面でも同じ値です。',
    detail:
      '基礎能力（ミート・パワー・走力・守備、投手なら球速・制球・変化球など）と特殊能力を、守備位置や役割ごとの重みで合わせた評価です。上限はなく、各球団のレギュラーはおおむね50〜90前後、100を超えるのはリーグでもひと握りのスターです。',
  },
  {
    id: 'positionOvr',
    term: '守備位置OVR',
    aliases: ['遊撃OVR', '二塁OVR', '捕手OVR'],
    category: 'ability',
    summary: 'その守備位置に就いたときの評価。本職以外では守備適性に応じて下がります。',
    detail:
      '「遊撃OVR」「二塁OVR」のように、守備位置の名前が付いたOVRです。打撃は同じでも、守備の重みと守備適性による補正が位置ごとに違うため、同じ選手でも位置によって値が変わります。オーダー編成で選手を本職以外に置くときの判断材料です。',
  },
  {
    id: 'potential',
    term: '潜在OVR',
    aliases: ['潜在', 'ポテンシャル'],
    category: 'ability',
    summary: 'すべての能力が潜在の上限に届いたときのOVR。将来の最高到達点の目安。',
    detail:
      '今の実力ではなく伸びしろの目安で、どの画面でも同じ尺度（総合OVRと同じ）で示します。実際に届くかどうかは出場機会、練習方針、施設、コーチ、故障などで変わります。成長期を過ぎて能力が下がり始めた選手には表示しません。ドラフト候補や外国人候補の潜在は、スカウトの見立てとして幅（レンジ）と確度で示されます。',
  },
  {
    id: 'aptitude',
    term: '守備適性',
    aliases: ['適性'],
    category: 'ability',
    summary: '各守備位置をどれだけこなせるか。本職以外では守備位置OVRが下がります。',
    detail:
      '本職の位置は最も高い適性を持ちます。近い位置（二塁と遊撃、左翼と右翼など）は比較的こなせますが、捕手は専門性が高く、本職以外の選手を置くと大きく評価が下がります。',
  },
  {
    id: 'special',
    term: '特殊能力',
    aliases: ['特能', '金特'],
    category: 'ability',
    summary: '基礎能力とは別に、特定の場面や技術で力を発揮する能力。段階が上がるほど効果が大きい。',
    detail:
      '多くの特殊能力は段階（レベル）を持ち、段階が上がるほど効果が大きくなります。金色の特殊能力（金特）は段階のない特別な能力で、ごく一部の選手だけが持ちます。総合OVRには特殊能力の分も含まれます。',
  },
  {
    id: 'maturity',
    term: '成長タイプ',
    aliases: ['早熟', '晩成', '超早熟', '超晩成'],
    category: 'ability',
    summary: '能力が伸びる時期と衰える時期の傾向（超早熟〜超晩成）。',
    detail:
      '早熟型は若いうちに伸びて早めに衰え、晩成型は20代後半以降に伸びて長く現役を続けやすい傾向です。同じ潜在でも、成長タイプによってピークの年齢が変わります。',
  },
  {
    id: 'temperament',
    term: '気質',
    aliases: ['大舞台に強い', '平常心', '注目で力む'],
    category: 'ability',
    summary: '注目される場面での強さ。人気が高い選手ほど影響が大きい。',
    detail:
      '「大舞台に強い」選手は、終盤の接戦やポストシーズンでわずかに力を増し、「注目で力む」選手はわずかに力を落とします。「平常心」はどちらにも動きません。効果は数％にとどまり、能力値そのものは変わりません。',
  },
  {
    id: 'popularity',
    term: '人気',
    category: 'ability',
    summary: 'ファンの注目度（0〜100）。成績、タイトル、在籍年数などで上下します。',
    detail:
      '人気が高い選手ほど観客動員や球団収入への貢献が大きく、気質の効果も強く表れます。活躍が続くと上がり、出場が減ったり移籍したりすると下がります。',
  },
  {
    id: 'form',
    term: '調子',
    aliases: ['絶好調', '好調', '不調', '絶不調'],
    category: 'ability',
    summary: '最近の試合内容による一時的な上下（絶好調〜絶不調）。',
    detail:
      '試合のたびに、その選手のシーズン平均と比べた出来で少しずつ動き、時間がたつと普通へ戻ります。能力の高さだけでは好調になりません。打席や投球の結果をわずかに上下させます。',
  },
  {
    id: 'fatigue',
    term: '疲労',
    aliases: ['スタミナ'],
    category: 'ability',
    summary: '連戦や連投でたまる消耗。たまるほど成績が落ち、故障もしやすくなります。',
    detail:
      '投手は投球数と登板間隔、野手は連続出場で疲労がたまります。野手は守る位置で疲れ方が違い（捕手が最も重く、指名打者が最も軽い）、スタミナが低い選手やベテランほど疲れやすくなります。休養日や登録抹消で回復します。公式戦では、疲労がたまった野手は、同じ守備位置を守れる控えがいれば、その試合を休みます（休養日。自球団のオーダーも同じです）。どこまで出し続けるかは球団の方針で少し違います。救援投手の連投が続くと、ブルペンの入れ替えを促す通知が出ます。',
  },
  // 成績の指標
  {
    id: 'war',
    term: 'WAR',
    aliases: ['勝利貢献度'],
    category: 'stats',
    summary: '打撃・走塁・守備・守備位置を合わせ、控えレベルの選手より何勝多くもたらしたか。',
    detail:
      '代替可能な選手（控えや二軍から上がってくるレベル）と比べた勝利数です。1シーズンで2前後なら主力、5を超えるとMVP級の目安です。投手のWARは失点の少なさと投球回から計算します。',
  },
  {
    id: 'ops',
    term: 'OPS',
    category: 'stats',
    summary: '出塁率と長打率を足した打撃指標。.800を超えると優秀。',
    detail:
      '出塁する力と長打を打つ力を一つにまとめた分かりやすい指標です。リーグ平均はおおむね.700前後で、.900を超えるとリーグ屈指の打者です。',
  },
  {
    id: 'woba',
    term: 'wOBA',
    category: 'stats',
    summary: '四球・単打・本塁打などを得点への価値で重み付けした出塁率。',
    detail:
      'OPSより打撃結果ごとの得点価値を正確に反映した指標で、出塁率に近い目盛りで読めます。リーグ平均はおおむね.310〜.320前後です。',
  },
  {
    id: 'wrcPlus',
    term: 'wRC+',
    category: 'stats',
    summary: 'リーグ平均を100とした、打席あたりの得点創出力。',
    detail:
      '120ならリーグ平均より20％多く得点を生み出している、という意味です。球場や年度の違いをならして比べられます。',
  },
  {
    id: 'uzr',
    term: 'UZR',
    category: 'stats',
    summary: '守備範囲・肩・失策の少なさで、平均的な野手より何点防いだか。',
    detail:
      '同じ守備位置の平均的な野手と比べた失点の増減です。プラスなら守備で失点を防いでおり、+10を超えると守備の名手です。',
  },
  {
    id: 'fip',
    term: 'FIP',
    category: 'stats',
    summary: '奪三振・与四死球・被本塁打だけから計算する、守備の影響を除いた防御率。',
    detail:
      '野手の守備に左右されない要素で投手を評価する指標で、防御率と同じ目盛りで読めます。防御率よりFIPがかなり低い投手は、守備や運に恵まれなかった可能性があります。',
  },
  {
    id: 'whip',
    term: 'WHIP',
    category: 'stats',
    summary: '1投球回あたりに許した走者（被安打＋与四球）。1.00を切れば一流。',
    detail:
      '（被安打＋与四球）÷投球回で計算する、走者を出さない力の指標です。リーグ平均はおおむね1.25前後で、救援投手は短いイニングのため数字がぶれやすくなります。',
  },
  {
    id: 'kbb',
    term: 'K-BB%',
    category: 'stats',
    summary: '対戦打者に占める奪三振の割合から、与四球の割合を引いた値。',
    detail:
      '投手の支配力を表す指標で、20％を超えると圧倒的です。打球の運に左右されにくく、翌年の成績を予測しやすい指標とされます。',
  },
  {
    id: 'hp',
    term: 'HP（ホールドポイント）',
    aliases: ['HP', 'ホールド'],
    category: 'stats',
    summary: 'ホールドと救援勝利の合計。中継ぎ投手のタイトル（最優秀中継ぎ）の基準です。',
    detail:
      'リードした場面（または同点）で登板し、リードを保ったまま降板した救援投手にホールドが付きます。救援で勝ち投手になった場合も1点として数えます。',
  },
  {
    id: 'qualified',
    term: '規定打席・規定投球回',
    aliases: ['規定打席', '規定投球回', '規定'],
    category: 'stats',
    summary: '打率や防御率のランキングに載るために必要な打席数・投球回。',
    detail:
      '規定打席は所属球団の試合数×3.1、規定投球回は試合数×1.0です。シーズン途中は、その時点の試合数で計算します。',
  },
  // 球団運営
  {
    id: 'activeRoster',
    term: '出場選手登録（一軍・二軍）',
    aliases: ['一軍', '二軍', '登録', '抹消', '登録抹消'],
    category: 'club',
    summary: '一軍に登録できるのは31人まで。抹消した選手は10日間再登録できません。',
    detail:
      '一軍の31人だけが試合に出られます。一軍から外した（登録抹消した）選手は、抹消した日を含めて10日間は再登録できないため、入れ替えは計画的に行う必要があります。二軍の選手は二軍戦に出場して経験を積みます。',
  },
  {
    id: 'farm',
    term: '二軍戦',
    aliases: ['ファーム'],
    category: 'club',
    summary: '一軍の試合日の多くに二軍も試合をし、二軍選手が出場機会と成績を得ます。',
    detail:
      '二軍で多く出場した若手は、出場機会のない選手より少し伸びやすくなります。二軍の成績（打撃ならOPS、投手なら防御率）は昇格候補を選ぶ目安になります。',
  },
  {
    id: 'budget',
    term: '予算と年俸総額',
    aliases: ['予算', '年俸', '年俸総額', '財務'],
    category: 'club',
    summary:
      'オーナーが認める年俸の総額。余力が提示額に足りないと、FAや外国人選手と契約できません。',
    detail:
      '基本予算に繰越留保を加えた実質予算から、年俸総額を引いた額が「余力」です。最低の提示額を加えると実質予算をわずかな許容幅以上に超えてしまう選手とは、契約交渉ができません。予算は毎年、前年の収入（市場規模・勝率・ポストシーズン・グッズ収入）に近づきます。上限はどの球団も同じ額（基本予算のリーグ平均の1.3倍、約34.3億円）で、自球団の上限だけ難易度で変わります。グッズ・スポンサー収入は、半分を自球団が受け取り、残りの半分はリーグで12球団に均等に分配されます。年俸総額が実質予算を超えたまま終わると、超過分の一部が課徴金として翌年の予算から引かれ、オーナーの信頼度も下がります。シーズンの評価が高いと翌年の予算が増え、低いと減ります。予算が上限に達しているときの増額分は、補強資金（繰越留保）に回ります。',
  },
  {
    id: 'trust',
    term: 'オーナー信頼度',
    aliases: ['信頼度', '解任'],
    category: 'club',
    summary: '監督に対するオーナーの評価（0〜100）。下がりすぎると解任されることがあります。',
    detail:
      '開幕前にオーナーが示す目標順位（戦力の順位と前年の順位から決まります）と、最終順位・ポストシーズンの結果でシーズンが評価され、信頼度が上下します。中期計画の達成・未達と、年俸総額の予算超過も反映されます。信頼度が60を超えていると、オーナーの期待が高まるぶん毎年少しずつ60に向かって戻ります。難易度が高いほど目標は厳しくなります。解任された場合は、他球団からの監督就任の打診を受けられることがあります。',
  },
  {
    id: 'midTermPlan',
    term: '中期計画',
    category: 'club',
    summary: 'オーナーと結ぶ3年間の目標。達成すると信頼度と予算に良い影響があります。',
    detail:
      '「3年以内にリーグ優勝」「生え抜きを主力に」「若手の主力を育てる」など、球団の状況に応じた目標が示されます。期限を迎えると達成したかどうかが評価されます。',
  },
  {
    id: 'fa',
    term: 'FA（フリーエージェント）',
    aliases: ['FA', 'フリーエージェント', '補償', 'プロテクト'],
    category: 'club',
    summary: '一定の在籍年数を満たした選手が、他球団と自由に契約できる権利。',
    detail:
      'オフにFA宣言した選手は、各球団と交渉します。AランクやBランクの選手を獲得した球団は、元の球団に補償（人的補償の選手か金銭）を払います。人的補償の対象からは、プロテクトした選手と外国人選手が外れます。',
  },
  {
    id: 'posting',
    term: 'ポスティング',
    category: 'club',
    summary: '所属球団の容認のもと、選手が海外球団へ移籍する制度。',
    detail:
      '海外移籍を希望する選手について、オフに容認するかどうかを決めます。容認すると選手を失う代わりに、年俸に応じた譲渡金が球団に入ります。',
  },
  {
    id: 'scouting',
    term: 'スカウトの見立て（確度）',
    aliases: ['確度', 'スカウト', 'レンジ'],
    category: 'club',
    summary: 'ドラフト候補や外国人候補の能力は、幅と確度（S〜C）で示されます。',
    detail:
      '確度が高いほど幅は狭く、実際の能力に近い見立てです。確度の低い候補は「当たり」も「外れ」もありえます。入団後、実戦を重ねると本当の能力が分かります。',
  },
  // 試合と日程
  {
    id: 'managerMode',
    term: '勝負所の采配',
    aliases: ['采配', '勝負所'],
    category: 'game',
    summary: '観戦中の試合で、終盤の接戦などの場面に代打・継投などを自分で決められます。',
    detail:
      '勝負所が来ると試合が止まり、選択肢が示されます。「おまかせ」を選ぶとAIの監督が判断します。',
  },
  {
    id: 'cs',
    term: 'クライマックスシリーズ（CS）',
    aliases: ['CS', 'クライマックス', 'アドバンテージ'],
    category: 'game',
    summary: '各リーグ上位3球団による日本シリーズ出場決定戦。',
    detail:
      'ファーストステージは2位と3位が戦い、勝者がファイナルステージで1位と戦います。ファイナルでは1位球団に1勝分のアドバンテージが与えられます。',
  },
  {
    id: 'magic',
    term: 'マジックナンバー',
    aliases: ['マジック', 'M'],
    category: 'game',
    summary: '首位球団が、他球団の結果に関係なく優勝を決めるために必要な勝利数。',
    detail: '首位球団が勝つか、2位以下の球団が負けると1ずつ減ります。0になると優勝が決まります。',
  },
];

const BY_ID = new Map(GLOSSARY.map((entry) => [entry.id, entry]));

export function glossaryEntry(id: string): GlossaryEntry | undefined {
  return BY_ID.get(id);
}

/** Entries whose term, aliases, summary or note contain `query` (case and width ignored). */
export function searchGlossary(query: string): GlossaryEntry[] {
  const normalize = (text: string) => text.normalize('NFKC').toLowerCase();
  const needle = normalize(query.trim());
  if (!needle) return [...GLOSSARY];
  return GLOSSARY.filter((entry) =>
    [entry.term, ...(entry.aliases ?? []), entry.summary, entry.detail].some((text) =>
      normalize(text).includes(needle),
    ),
  );
}
