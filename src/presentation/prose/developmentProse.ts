import type {
  CareerArcPoint,
  PeerRivalEntry,
  SeasonBreakoutHighlight,
} from '../../engine/careerMilestones';
import type { CoachingBonusSummary } from '../../engine/coachingStaff';
import type { ExperienceGaugeInfo } from '../../engine/experienceGauge';
import type { FarmPlayerLine, FarmPromotionCandidate } from '../../engine/farmStats';
import type { JerseyInheritanceSuggestion } from '../../engine/jerseyNumbers';
import type {
  CoachAppointment,
  FirstCareerMark,
  MentorHistoryEntry,
  Player,
  RetiredJerseyRecord,
  SkillLabHistoryEntry,
} from '../../engine/types';
import { pickTemplate } from './templateEngine';

/**
 * Deterministic player-development, career-storyline & club-legacy prose engine.
 *
 * CRITICAL INVARIANT: Uses `pickTemplate` (`proseHash`) exclusively — ZERO calls to `random()`.
 * Safe to invoke anywhere in React renders, modals, cards, or auto-advance summaries without
 * perturbing simulation RNG streams or 100-season baselines.
 */

// ── #1 二軍（ファーム）公式戦＆昇格猛アピール寸評 ──────────────────────────────────

const FARM_HOT_BAT_TEMPLATES = [
  '二軍公式戦で{line}とバットが火を噴き、首脳陣へ一軍昇格を猛アピール中。球際の強さと打球速度はすでにファームの枠に収まらない。',
  'ファームで{line}のハイアベレージを叩き出し、二軍首脳陣からも「いつ声がかかっても即戦力」と太鼓判を押されている。',
  '暑い二軍球場で汗にまみれながら{line}を記録。甘く入った球を一振りで仕留める集中力が際立っている。',
  '二軍戦で{line}と圧倒的な存在感。一軍の枠をこじ開ける準備は整っており、昇格テストの最有力候補だ。',
  'ファームの投手陣を粉砕する{line}の猛打！特守・早出練習も欠かさず、一軍からの招集電話を今や遅しと待っている。',
  '連日のマルチ安打・長打で{line}と絶好調。スイングの迷いが消え、一軍の代打・スタメン起用に即応できる仕上がりだ。',
  '二軍で{line}と格の違いを見せつける活躍。選球眼と捉えるポイントが噛み合い、昇格推薦リストの筆頭に名を連ねる。',
] as const;

const FARM_STEADY_BAT_TEMPLATES = [
  '二軍で{line}と実戦打席を重ね、プロの球筋への対応力を着実に養っている段階だ。',
  'ファーム公式戦で{line}。課題だった変化球への見極めとスイング軌道の修正にじっくり取り組んでいる。',
  '二軍で{line}を記録しながら土台作りを継続中。まずは確実性を一段引き上げて一軍コールを待ちたい。',
  'ファームで{line}と毎試合フル出場に近い経験を消化。失敗を恐れずフルスイングを磨く育成期間となっている。',
  '二軍戦{line}。打撃コーチと二人三脚で下半身の粘りを鍛え直しており、夏場以降の浮上を狙う。',
  '実戦感覚を切らさぬよう二軍で{line}を記録。守備・走塁の確認も含めて一軍再昇格への準備を進める。',
] as const;

const FARM_HOT_PIT_TEMPLATES = [
  '二軍マウンドで{line}と圧巻の投球を披露。直球の押し込みと変化球の制球が噛み合い、一軍昇格へ視界良好だ。',
  'ファームで{line}と打者を寄せ付けず、二軍投手コーチも「いつでも一軍の戦力になれる状態」と高く評価している。',
  '二軍公式戦で{line}の好成績。ブルペンでの球威も充実しており、一軍投手陣の起爆剤として期待が高まる。',
  '二軍戦で{line}と安定したゲームメイクを継続。ピンチでも動じないマウンド度胸が光っている。',
  'ファームで{line}と無双状態のピッチング！指にかかった直球の回転数が上がり、一軍合流への準備は万端だ。',
  '二軍打線を圧倒する{line}の内容。先頭打者への入りと決め球の精度が抜群で、緊急先発・救援どちらでも計算できる。',
  'ファーム公式戦で{line}をマーク。フォームの再現性が固まり、一軍の苦しい台所事情を救う切り札候補となっている。',
] as const;

const FARM_STEADY_PIT_TEMPLATES = [
  '二軍で{line}と実戦登板を積み、フォームの再現性とカウント球の精度を磨いている。',
  'ファームで{line}。焦らず下半身主導の投球バランスを固め、次の昇格チャンスに備えている。',
  '二軍公式戦で{line}を記録。長いシーズンを戦い抜くためのスタミナと球数管理を実戦で養う日々だ。',
  'ファームで{line}と計画的にイニングを消化中。新しい配球パターンを試しながら投球の幅を広げている。',
  '二軍戦{line}。リリースポイントの安定をテーマに投げ込みを続け、一軍で通用する球質を追求している。',
] as const;

export function describeFarmPlayerAppeal(
  player: Player,
  farmLine: FarmPlayerLine,
  year: number,
): string {
  const key = `farm-appeal:${year}:${player.id}:${farmLine.g}:${farmLine.isHotAppeal ? 'hot' : 'std'}`;
  const values = { name: player.name, line: farmLine.compactLine };
  if (farmLine.kind === 'bat') {
    return pickTemplate(
      key,
      farmLine.isHotAppeal ? FARM_HOT_BAT_TEMPLATES : FARM_STEADY_BAT_TEMPLATES,
      values,
    );
  }
  return pickTemplate(
    key,
    farmLine.isHotAppeal ? FARM_HOT_PIT_TEMPLATES : FARM_STEADY_PIT_TEMPLATES,
    values,
  );
}

const FARM_MANAGER_REPORT_TEMPLATES = [
  '二軍監督レポート：「{topName}（{topLine}）を筆頭に、ファームで状態が上がっている選手が揃っています。一軍の疲労度や調子を見ながら入れ替えをご検討ください」',
  'ファーム連絡便：「現在二軍では{topName}（{topLine}）が結果・内容ともに抜けています。若い力を一軍の空気で試す好機です」',
  '育成・二軍統括報告：「{topName}（{topLine}）が連日快音を響かせており、いつでも一軍に合流できるコンディションにあります」',
  '二軍首脳陣推薦：「{topName}（{topLine}）の仕上がりは一軍レベルに達しています。カンフル剤としての抜擢を強く推薦します」',
  'ファーム定期便：「{topName}（{topLine}）が目覚ましいアピールを続けています。遠征合流やローテ谷間での起用も面白い状態です」',
] as const;

export function buildFarmManagerReport(
  candidates: readonly FarmPromotionCandidate[],
  year: number,
  teamGames: number,
): string | null {
  if (!candidates.length) return null;
  const top = candidates[0]!;
  return pickTemplate(
    `farm-mgr:${year}:${top.player.id}:${Math.floor(teamGames / 6)}`,
    FARM_MANAGER_REPORT_TEMPLATES,
    {
      topName: top.player.name,
      topLine: top.line.compactLine,
    },
  );
}

// ── #2 ベテラン×若手の「師弟システム（自主トレ同行）」物語文 ────────────────────────

const MENTORSHIP_STORY_TEMPLATES = [
  '{mentor}の合同自主トレに{apprentice}が志願の弟子入り。寝食を共にする猛特訓の末、{summary}と確かな進化を遂げた。',
  '百戦錬磨のベテラン・{mentor}が{apprentice}へマンツーマンで極意を伝授。プロの準備術と技術を吸収し、{summary}の成果を手にした。',
  '冬の自主トレで実現した{mentor}×{apprentice}の師弟タッグ。一流のルーティンを間近で学んだ若武者が、{summary}と一皮むけて春を迎える。',
  '{mentor}から「来季は自分のポジションを脅かすくらいになれ」と檄を受けた{apprentice}。徹底した反復練習で{summary}をモノにした。',
  '南国での強化自主トレに同行した{apprentice}が、師匠・{mentor}の背中を追って早朝から猛練習。結果、{summary}と大きな成長を刻んだ。',
  '「技術だけでなく1年間戦う体のケアを学べた」と語る{apprentice}。名手・{mentor}の薫陶を受け、{summary}の手応えを掴んだ。',
] as const;

export function describeMentorshipStory(
  mentorName: string,
  apprenticeName: string,
  entry: MentorHistoryEntry,
): string {
  return pickTemplate(
    `mentor-story:${entry.year}:${entry.mentorId}:${apprenticeName}`,
    MENTORSHIP_STORY_TEMPLATES,
    {
      mentor: mentorName,
      apprentice: apprenticeName,
      summary: entry.summary,
    },
  );
}

// ── #3 オフの「新球種習得」＆「打撃スタイル改造」物語文 ────────────────────────────

const SKILL_LAB_PITCH_TEMPLATES = [
  'オフのブルペンで指先の感覚を徹底追求し、「{label}」に挑戦。試行錯誤の末に{summary}と新たな武器をモノにした。',
  '来季の投球の幅を広げるべく「{label}」へ着手。データ計測と投げ込みを重ね、{summary}の手応えを掴んでキャンプインする。',
  '「もう一段上のステージで勝負するために」とオフ返上で「{label}」を敢行。{summary}と新境地を切り拓いた。',
  'ハイスピードカメラで回転軸を解析しながら「{label}」に取り組んだ冬。{summary}という頼もしい成果を引っ提げて春を迎える。',
  '捕手陣も驚く変化の軌道を求めて「{label}」を特訓。握りの改良がピタリとハマり、{summary}を達成した。',
] as const;

const SKILL_LAB_BAT_TEMPLATES = [
  '冬季トレーニングで「{label}」を決断。タイミングの取り方から一新し、{summary}と打撃スタイルを進化させた。',
  'さらなる飛躍を期してオフに「{label}」へ挑戦。地道なティー打撃とフォーム固めが実を結び、{summary}の成果を得た。',
  '従来の殻を破るため「{label}」に踏み切った冬。試行錯誤を乗り越え、{summary}と新たな打撃の形を完成させた。',
  'バットの重さとグリップ位置まで見直す本格的な「{label}」を敢行。数千スイングの反復を経て、{summary}と進化を遂げた。',
  '「自分の武器をより明確にしたい」とオフに「{label}」を選択。フィジカル改造とも噛み合い、{summary}の手応えを得た。',
] as const;

export function describeSkillLabStory(player: Player, entry: SkillLabHistoryEntry): string {
  const templates = player.isP ? SKILL_LAB_PITCH_TEMPLATES : SKILL_LAB_BAT_TEMPLATES;
  return pickTemplate(`skill-lab:${entry.year}:${player.id}:${entry.kind}`, templates, {
    name: player.name,
    label: entry.label,
    summary: entry.summary,
  });
}

// ── #5 年齢別「能力(OVR)×成績(WAR)」2軸キャリア成長グラフ解説 ──────────────────────

const CAREER_ARC_RISING_TEMPLATES = [
  '{name}のキャリア曲線は現在も上昇途上。{peakYear}年（{peakAge}歳）にWAR {peakWar}を記録しており、{mat}タイプらしく今後のさらなる飛躍が楽しみな段階だ。',
  'プロ入り後の実戦経験とともにOVR・WAR双方が右肩上がりを描く成長軌道。{peakAge}歳時点でWAR {peakWar}に到達し、主力としての地位を固めつつある。',
  '{name}が確かな成長角度を描いている。{peakYear}年（{peakAge}歳）にはWAR {peakWar}をマークし、いよいよ全盛期の入り口に差し掛かってきた。',
  '実戦を重ねるごとに能力値と勝利貢献度が連動して伸びる理想的なグラフ（最高は{peakAge}歳のWAR {peakWar}）。これからどんな頂を築くか目が離せない。',
] as const;

const CAREER_ARC_LATE_BLOOM_TEMPLATES = [
  '若い頃の下積み時代を経て、20代後半から一気に才能が開花した「遅咲き」の美しい曲線。{peakYear}年（{peakAge}歳）にキャリア最高WAR {peakWar}を叩き出した叩き上げの軌跡だ。',
  '{mat}タイプの真骨頂ともいえる後半伸び型のキャリア。年齢を重ねるごとに技術が熟成し、{peakAge}歳でWAR {peakWar}のピークを築き上げた。',
  '焦らず研鑽を積んだ20代前半の土台が、後半に入って大爆発！{peakYear}年（{peakAge}歳）にWAR {peakWar}へ到達した遅咲きスターの物語が刻まれている。',
  '経験と野球観の深化によって30歳前後で最高到達点（{peakAge}歳・WAR {peakWar}）を迎えた熟成曲線。努力が実を結ぶプロ野球の醍醐味を体現している。',
] as const;

const CAREER_ARC_PRIME_LEGEND_TEMPLATES = [
  '{peakYear}年（{peakAge}歳）のWAR {peakWar}を頂点に、長年にわたり一線級で稼働し続けた堂々たるキャリア曲線。能力の円熟と実戦成績が高い次元で噛み合っている。',
  '全盛期の{peakAge}歳シーズンにWAR {peakWar}を記録。フィジカルのピークを過ぎた後も老獪な技術でチームを支える、名選手の年輪が刻まれたグラフだ。',
  '黄金期となった{peakYear}年（{peakAge}歳・WAR {peakWar}）を筆頭に、幾多のシーズンで安定した勝利貢献を積み重ねてきたベテランの誇り高き軌跡。',
  '一時代を築いた全盛期（{peakAge}歳時にWAR {peakWar}）から円熟の現在へ。能力の推移以上に実戦での仕事ぶりが光るプロフェッショナルの曲線だ。',
] as const;

export function describeCareerArcCommentary(
  player: Player,
  points: readonly CareerArcPoint[],
): string {
  if (!points.length)
    return `${player.name}の一軍年度別記録はまだ刻まれていません。これからの一歩がキャリアグラフの起点になります。`;
  const peak = points.find((p) => p.isPeakWar) ?? points[points.length - 1]!;
  const latest = points[points.length - 1]!;
  const values = {
    name: player.name,
    mat: player.mat,
    peakYear: peak.year,
    peakAge: peak.age,
    peakWar: peak.war.toFixed(1),
  };
  const key = `career-arc:${player.id}:${points.length}:${peak.year}`;
  if ((player.mat === '晩成' || player.mat === '超晩成') && peak.age >= 28) {
    return pickTemplate(key, CAREER_ARC_LATE_BLOOM_TEMPLATES, values);
  }
  if (latest.age <= 26 || latest.year === peak.year) {
    return pickTemplate(key, CAREER_ARC_RISING_TEMPLATES, values);
  }
  return pickTemplate(key, CAREER_ARC_PRIME_LEGEND_TEMPLATES, values);
}

// ── #6 プロ初記録メモリアル ＆ キャリアハイ更新（Career High!）寸評 ─────────────────

const FIRST_MARK_MEMORIAL_TEMPLATES: Record<FirstCareerMark['kind'], readonly string[]> = {
  firstHit: [
    '{detail}。一塁ベース上でほっと頬を緩ませ、記念球がベンチへ届けられたプロ生活の原点。',
    '{detail}。快音が響いた瞬間、スタンドから温かい拍手が降り注いだ忘れられないプロ初H。',
    '{detail}。プロのスピードに食らいついてHランプを灯し、確かな一歩を踏み出した記念打席。',
    '{detail}。ベンチの最前列で先輩たちが笑顔で手招きし、大切な記念ボールが回収された瞬間。',
  ],
  firstHr: [
    '{detail}。美しい放物線がスタンドへ吸い込まれ、ダイヤモンドを一周した鮮烈なプロ第1号。',
    '{detail}。芯で捉えた打球がフェンスを越え、ベンチ総出の祝福を受けた記念すべき初アーチ。',
    '{detail}。手応え十分の打球が夜空を舞い、サイレントトリートメントと笑顔で迎えられた初本塁打。',
    '{detail}。プロの壁を豪快な一振りで打ち破り、スラッガーとしての物語が始まった記念弾。',
  ],
  firstWin: [
    '{detail}。ウイニングボールを強く握りしめ、プロ投手としての第一歩を刻んだ記念星。',
    '{detail}。粘りの投球でリードを守り抜き、ヒーローインタビューで初々しい笑顔を見せたプロ初勝利。',
    '{detail}。野手陣の好守と援護に支えられ、憧れの一軍マウンドで嬉しい初白星を手にした1日。',
    '{detail}。試合終了の瞬間、帽子を取って深々と一礼した姿が印象的な記念すべきプロ1勝目。',
  ],
  firstSave: [
    '{detail}。張り詰めた最終回のマウンドを託され、最後の打者を打ち取って挙げたプロ初セーブ。',
    '{detail}。1点差の重圧を跳ね返してゲームを締めくくり、守護神への道を歩み始めた記念記録。',
    '{detail}。足が震えるような9回の空気を力に変え、チームの白星を守り抜いた勲章の初S。',
    '{detail}。捕手と固い握手を交わし、クローザーとしての適性を証明した忘れられない初セーブ。',
  ],
};

/** A foreign player's first in NPB (来日初): his first steps in a new league. */
const FOREIGN_FIRST_MARK_TEMPLATES: Record<FirstCareerMark['kind'], readonly string[]> = {
  firstHit: [
    '{detail}。日本の投手の攻め方を見極め、新天地で最初のHランプを灯した記念の一打。',
    '{detail}。一塁ベース上で通訳と笑顔を交わし、記念球がベンチへ届けられた来日初H。',
  ],
  firstHr: [
    '{detail}。来日後の初アーチがスタンドへ消え、ベンチ前で恒例のパフォーマンスが披露された。',
    '{detail}。助っ人に期待される長打がようやく生まれ、ファンに名前を覚えさせた記念弾。',
  ],
  firstWin: [
    '{detail}。日本のマウンドと公式球に適応し、新天地で挙げた記念すべき初白星。',
    '{detail}。ウイニングボールを手に家族へ報告したいと笑った、来日初勝利の1日。',
  ],
  firstSave: [
    '{detail}。最終回を任されて試合を締め、日本で守護神を務める第一歩を刻んだ。',
    '{detail}。捕手と抱き合って喜んだ、新天地での初めてのセーブ。',
  ],
};

/** A player back from MLB (日本復帰後初): the first of his second NPB career. */
const RETURN_FIRST_MARK_TEMPLATES: Record<FirstCareerMark['kind'], readonly string[]> = {
  firstHit: [
    '{detail}。海を渡って戻った打席で快音を響かせ、スタンドがお帰りの拍手で迎えた一打。',
    '{detail}。メジャーで磨いた打撃で日本球界復帰後のHランプを灯した記念の打席。',
  ],
  firstHr: [
    '{detail}。日本球界に戻って最初の一発がスタンドへ吸い込まれ、健在ぶりを示した。',
    '{detail}。メジャー帰りの長打力を見せつけた、日本復帰後の第1号。',
  ],
  firstWin: [
    '{detail}。メジャーで積んだ経験を日本のマウンドで生かし、復帰後最初の白星を手にした。',
    '{detail}。懐かしいマウンドで試合をつくり、日本球界復帰を勝利で飾った1日。',
  ],
  firstSave: [
    '{detail}。メジャーで鍛えた投球で最終回を締め、日本復帰後初のセーブを挙げた。',
    '{detail}。日本で再び9回を任され、経験に裏打ちされた投球で試合を締めくくった。',
  ],
};

export function describeFirstMarkMemorial(playerId: string, mark: FirstCareerMark): string {
  const templates =
    mark.scope === 'npb'
      ? FOREIGN_FIRST_MARK_TEMPLATES
      : mark.scope === 'return'
        ? RETURN_FIRST_MARK_TEMPLATES
        : FIRST_MARK_MEMORIAL_TEMPLATES;
  return pickTemplate(`first-mark:${playerId}:${mark.kind}:${mark.date}`, templates[mark.kind], {
    detail: mark.detail,
  });
}

const CAREER_HIGH_BREAKOUT_TEMPLATES = [
  '{name}（{age}歳）が自己最高のWAR {war}（従来最高 {prevWar}）を叩き出しキャリアハイを更新！ {statLine}と充実一途のシーズンを送った。',
  '今季の飛躍頭は{name}（{age}歳）。{statLine}でWAR {war}まで数字を伸ばし、従来の自己ベスト（WAR {prevWar}）を大きく塗り替えた。',
  '地道な鍛錬が実を結んだ{name}（{age}歳）。{statLine}・WAR {war}と過去最高のパフォーマンスを発揮し、チームの屋台骨へと成長した。',
  'ついに本格開花の1年！{name}（{age}歳）が{statLine}の好成績で自己最高WAR {war}（旧ベスト {prevWar}）をマークし、不動の主力へ躍り出た。',
  '心技体が噛み合った{name}（{age}歳）がWAR {war}で堂々のキャリアハイ達成（従来 {prevWar}）。{statLine}と文句なしの働きを見せた。',
] as const;

const LATE_BLOOMER_BREAKOUT_TEMPLATES = [
  '{age}歳にして大輪の花を咲かせた遅咲きの星・{name}！ 従来の自己最高WAR {prevWar}から一躍WAR {war}（{statLine}）へと大ブレイクを果たした。',
  '「諦めずに磨き続けた技術は嘘をつかない」——{name}（{age}歳）が{statLine}・WAR {war}の快進撃を見せ、見事な遅咲きブレイクを成し遂げた。',
  '長い下積みを乗り越えた苦労人・{name}（{age}歳）が覚醒！{statLine}でWAR {war}（従来最高 {prevWar}）を記録し、球界に感動を呼ぶ飛躍を遂げた。',
  '円熟味を増した{age}歳シーズンにまさかの大化け！{name}が{statLine}・WAR {war}で過去最高成績を更新し、遅咲きのドラマを体現した。',
] as const;

export function describeCareerHighBreakout(item: SeasonBreakoutHighlight, year: number): string {
  const templates = item.isLateBloomer
    ? LATE_BLOOMER_BREAKOUT_TEMPLATES
    : CAREER_HIGH_BREAKOUT_TEMPLATES;
  return pickTemplate(`ch-breakout:${year}:${item.playerId}`, templates, {
    name: item.playerName,
    age: item.age,
    war: item.war.toFixed(1),
    prevWar: item.prevBestWar.toFixed(1),
    statLine: item.statLine,
  });
}

// ── #7 同期ドラフト・同世代ライバル比較寸評 ────────────────────────────────────────

const PEER_TOP_TEMPLATES = [
  '{scopeLabel}全{total}名の中で通算WAR堂々のトップを走る世代の旗手。{rivalName}（{rivalTeam}）ら同世代の追随を許さない実績を積み上げている。',
  '{scopeLabel}（{total}名）の筆頭格として君臨。ライバルの{rivalName}（{rivalTeam}）と切磋琢磨しながら世代を牽引している。',
  '群雄割拠の{scopeLabel}（計{total}名）において通算貢献度No.1！2番手の{rivalName}（{rivalTeam}）とともに世代の顔として輝く。',
  '同世代から目標とされる{scopeLabel}（{total}名）のトップランナー。{rivalName}（{rivalTeam}）とのハイレベルな一番星争いが続く。',
] as const;

const PEER_CHASER_TEMPLATES = [
  '{scopeLabel}{total}名中、現在通算WAR {rank}位。世代トップを走る{leaderName}（{leaderTeam}・WAR {leaderWar}）の背中を追い、さらなる飛躍を狙う。',
  '意識し合う{scopeLabel}（全{total}名）の中で{rank}位につける。先頭を行く{leaderName}（{leaderTeam}）に追いつき追い越せるかが見どころだ。',
  '{scopeLabel}{total}名の通算WARランキングで現在{rank}位。世代筆頭の{leaderName}（{leaderTeam}・WAR {leaderWar}）をライバルに据え、牙を研ぐ。',
  '互いに刺激を受け合う{scopeLabel}（{total}名）で{rank}位に位置。{leaderName}（{leaderTeam}）との差を詰める活躍が期待される。',
] as const;

export function describePeerRivalrySummary(
  target: Player,
  entries: readonly PeerRivalEntry[],
  targetRank: number,
  totalPeers: number,
  mode: 'sameAge' | 'sameDraftYear',
): string {
  const scopeLabel = mode === 'sameAge' ? `${target.age}歳世代` : '同期入団世代';
  if (totalPeers <= 1 || entries.length <= 1) {
    return `${scopeLabel}の中で独自のキャリアを切り拓いている存在だ。`;
  }
  const key = `peer-rival:${target.id}:${mode}:${targetRank}:${totalPeers}`;
  if (targetRank === 1) {
    const second = entries[1]!;
    return pickTemplate(key, PEER_TOP_TEMPLATES, {
      scopeLabel,
      total: totalPeers,
      rivalName: second.player.name,
      rivalTeam: second.teamLabel,
    });
  }
  const leader = entries[0]!;
  return pickTemplate(key, PEER_CHASER_TEMPLATES, {
    scopeLabel,
    total: totalPeers,
    rank: targetRank,
    leaderName: leader.player.name,
    leaderTeam: leader.teamLabel,
    leaderWar: leader.careerWar.toFixed(1),
  });
}

// ── #8 おまかせ進行中の「有望株・推し選手成長トラッカー」寸評 ──────────────────────

// 8b: the line is chosen from what the year's numbers say, so a player who never reached the
// first team is not said to have 爪痕 there, and a WAR below zero is not called 上々.

/** Grew a lot (+3 or more) and produced (WAR 1.0 or more). */
const AUTO_TRACK_SURGE_TEMPLATES = [
  'OVR {before}→{after}（+{delta}）と大きく飛躍！ {line}を記録し、充実の1年を過ごした。',
  '1年間でOVR +{delta}（{before}→{after}）の急成長。実戦でも{line}と確かな爪痕を残した。',
  '才能が一気に開花してOVR +{delta}（{before}→{after}）！ {line}と来季がさらに楽しみになる躍進を見せた。',
  'たくましさを増した1年でOVR {before}→{after}（+{delta}）へジャンプアップ。成績も{line}と上々の内容だ。',
] as const;

/** Grew a lot, but the first-team numbers have not followed yet. */
const AUTO_TRACK_SURGE_QUIET_TEMPLATES = [
  'OVR {before}→{after}（+{delta}）と力を伸ばした1年。一軍では{line}と、結果が数字に表れるのはこれからだ。',
  '能力はOVR +{delta}（{before}→{after}）と大きく伸びた。成績は{line}にとどまり、一軍の壁も味わった。',
  'OVR {before}→{after}（+{delta}）の成長を遂げた。{line}と一軍の数字はまだ物足りないが、伸びしろは示した。',
] as const;

/** Grew a lot without a first-team game. */
const AUTO_TRACK_SURGE_FARM_TEMPLATES = [
  '一軍出場はなかったが、二軍でじっくり鍛えてOVR {before}→{after}（+{delta}）。一軍デビューへの準備は着々と進んでいる。',
  '二軍で力を蓄え、OVR +{delta}（{before}→{after}）と大きく伸びた。一軍の舞台はまだ先だが、確かな成長の跡が見える。',
  '{age}歳シーズンは二軍で汗を流し、OVR {before}→{after}（+{delta}）。一軍から声がかかる日も近い。',
] as const;

/** About the same, and produced. */
const AUTO_TRACK_STEADY_TEMPLATES = [
  'OVR {before}→{after}。{line}と着実にシーズンを戦い抜き、さらなる成長の糧を得た。',
  '{age}歳シーズンを{line}で完走（OVR {before}→{after}）。来季のさらなる飛躍に期待がかかる。',
  'OVR {before}→{after}と堅実に推移し、シーズン成績は{line}。持ち味を発揮しながらキャリアを積み重ねた。',
] as const;

/** About the same, a first-team year with modest numbers (WAR 0 to 1). */
const AUTO_TRACK_STEADY_QUIET_TEMPLATES = [
  'OVR {before}→{after}。{line}と一軍で経験を積み、次の一歩への足場を固めた。',
  '{age}歳シーズンは{line}（OVR {before}→{after}）。一軍で目立つ数字を残すのは来季以降の課題だ。',
  '一軍では{line}。OVR {before}→{after}と大きな変化はなく、存在感を示すにはもう一押し欲しい。',
] as const;

/** A first-team year below the replacement level (WAR under 0). */
const AUTO_TRACK_STRUGGLE_TEMPLATES = [
  'OVR {before}→{after}。一軍では{line}と苦しみ、課題の残る1年となった。',
  '{age}歳シーズンは{line}と結果を残せず（OVR {before}→{after}）。来季は殻を破れるか。',
  '一軍の壁に跳ね返された1年。成績は{line}で、OVR {before}→{after}と足踏みが続く。',
] as const;

/** No first-team game, and little change. */
const AUTO_TRACK_FARM_TEMPLATES = [
  '一軍出場はなく、二軍で鍛錬を積んだ1年（OVR {before}→{after}）。',
  'OVR {before}→{after}。一軍の出番はなく、二軍で次のチャンスを待った。',
  '{age}歳シーズンは二軍で過ごした（OVR {before}→{after}）。一軍定着へ、まずは昇格の機会をつかみたい。',
] as const;

/** Lost ground (−2 or more) but still produced (WAR 2.0 or more). */
const AUTO_TRACK_DECLINE_PRODUCTIVE_TEMPLATES = [
  'OVR {before}→{after}（{delta}）と衰えの兆しは見えたが、{line}と結果は残した。',
  '能力面ではOVR {before}→{after}（{delta}）と後退したものの、{line}と経験でカバーした。',
] as const;

/** Lost ground. */
const AUTO_TRACK_DECLINE_TEMPLATES = [
  'OVR {before}→{after}（{delta}）と力を落とした1年。成績は{line}だった。',
  '能力面ではOVR {before}→{after}（{delta}）と後退。{line}と、立て直しが求められる。',
] as const;

/** Lost ground without a first-team game. */
const AUTO_TRACK_DECLINE_FARM_TEMPLATES = [
  'OVR {before}→{after}（{delta}）と力を落とし、一軍の出番もなかった。',
  '一軍出場はなく、OVR {before}→{after}（{delta}）と苦しい1年を過ごした。',
] as const;

/** Which templates fit the year's numbers. */
function autoTrackTemplates(delta: number, played: boolean, war: number): readonly string[] {
  if (delta >= 3)
    return !played
      ? AUTO_TRACK_SURGE_FARM_TEMPLATES
      : war >= 1
        ? AUTO_TRACK_SURGE_TEMPLATES
        : AUTO_TRACK_SURGE_QUIET_TEMPLATES;
  if (delta <= -2)
    return !played
      ? AUTO_TRACK_DECLINE_FARM_TEMPLATES
      : war >= 2
        ? AUTO_TRACK_DECLINE_PRODUCTIVE_TEMPLATES
        : AUTO_TRACK_DECLINE_TEMPLATES;
  if (!played) return AUTO_TRACK_FARM_TEMPLATES;
  if (war < 0) return AUTO_TRACK_STRUGGLE_TEMPLATES;
  return war >= 1 ? AUTO_TRACK_STEADY_TEMPLATES : AUTO_TRACK_STEADY_QUIET_TEMPLATES;
}

export function describeAutoAdvanceProspectArc(input: {
  playerId: string;
  year: number;
  age: number;
  ovrBefore: number;
  ovrAfter: number;
  seasonLine: string;
  /** Appeared for the first team (else the line says so). Defaults from the line. */
  played?: boolean;
  /** The season's WAR (0 when unknown). */
  war?: number;
}): string {
  const delta = input.ovrAfter - input.ovrBefore;
  const played = input.played ?? !input.seasonLine.includes('一軍出場なし');
  const war = input.war ?? 0;
  const key = `auto-track:${input.year}:${input.playerId}:${delta}`;
  const values = {
    age: input.age,
    before: input.ovrBefore,
    after: input.ovrAfter,
    delta,
    line: input.seasonLine,
  };
  return pickTemplate(key, autoTrackTemplates(delta, played, war), values);
}

// ── #9 背番号継承会見 ＆ 永久欠番レリーフ碑文 ──────────────────────────────────────

const JERSEY_INHERIT_TEMPLATES = [
  '背番号「{oldNum}」から伝統の「{newNum}」へ昇格候補！ 若き主軸へと成長した{name}に、球団の顔となる番号を託す機運が高まっている。',
  '出世番号から憧れの背番号「{newNum}」へ——今季の活躍で一躍看板選手に名乗りを上げた{name}（現#{oldNum}）に継承の推薦が届いている。',
  '歴代の名選手が背負ってきた伝統の「{newNum}」番。大きな飛躍を遂げた{name}（現#{oldNum}）こそ次代の継承者にふさわしいとの声がフロント内で強まっている。',
  '重い番号を背負う覚悟は整ったか——急成長の{name}に「{oldNum}」から主力ナンバー「{newNum}」への変更案が浮上している。',
] as const;

export function describeJerseyInheritancePress(
  suggestion: JerseyInheritanceSuggestion,
  year: number,
): string {
  return pickTemplate(
    `jersey-inh:${year}:${suggestion.player.id}:${suggestion.suggestedNumber}`,
    JERSEY_INHERIT_TEMPLATES,
    {
      name: suggestion.player.name,
      oldNum: suggestion.currentNumber,
      newNum: suggestion.suggestedNumber,
    },
  );
}

const RETIRED_PLAQUE_TEMPLATES = [
  '背番号「{num}」は{name}の誇り高き献身とともに永遠に刻まれる。{reason}（{careerLine}）。幾多の歓喜をもたらしたその背中は、これからも球団の道標であり続ける。',
  '栄光のナンバー「{num}」——{name}が築いた不滅の金字塔（{reason}／{careerLine}）を讃え、球団永久欠番として顕彰する。',
  'スタンドを熱狂させ続けた伝説の背番号「{num}」。{name}が遺した偉大なる足跡（{reason}・{careerLine}）に最大の敬意を表し、この番号を永久に欠番とする。',
  '時代を超えて語り継がれる「{num}」番の記憶。球団史を彩った象徴・{name}（{reason}／{careerLine}）の栄誉をここに永遠に封じ込める。',
] as const;

export function buildRetiredNumberPlaque(record: RetiredJerseyRecord): string {
  return pickTemplate(
    `retired-plaque:${record.teamKey}:${record.number}:${record.playerId}`,
    RETIRED_PLAQUE_TEMPLATES,
    {
      num: record.number,
      name: record.playerName,
      reason: record.reason,
      careerLine: record.careerLine,
    },
  );
}

// ── #10 引退選手のコーチ就任談話 ＆ 指導成果レポート ───────────────────────────────

const COACH_APPOINT_TEMPLATES = [
  '{name}新コーチ就任談話：「現役時代に培った『{specialty}』のすべてを後輩たちに伝え、常勝軍団の礎を作りたい」',
  'ユニフォームを脱いだ功労者・{name}が指導者として帰還。「若い選手の目を輝かせ、『{specialty}』で1勝でも多く貢献します」と意欲を語った。',
  '新任の{name}コーチが決意表明：「選手一人ひとりの個性を伸ばしながら、『{specialty}』を徹底して強いチームを育て上げます」',
  '指導者として新たな一歩を踏み出す{name}コーチ：「苦しかった経験も成功体験もすべて還元し、『{specialty}』で若手の背中を押したい」',
] as const;

export function describeCoachAppointmentQuote(coach: CoachAppointment): string {
  return pickTemplate(
    `coach-quote:${coach.appointedYear}:${coach.role}:${coach.playerId}`,
    COACH_APPOINT_TEMPLATES,
    {
      name: coach.name,
      specialty: coach.specialtyLabel,
    },
  );
}

export function describeCoachingImpactNote(summary: CoachingBonusSummary, year: number): string {
  const details = summary.beneficiaries.map((b) => `${b.playerName}（${b.detail}）`).join('・');
  return pickTemplate(
    `coach-imp:${year}:${summary.role}:${summary.coachName}`,
    [
      `{coach}コーチ（{spec}）の冬季指導により、{details}がレベルアップ！（{year}年オフ）`,
      `{coach}コーチ直伝の「{spec}」メニューが結実し、{details}に確かな成長が見られた！（{year}年オフ）`,
      `熱血指導にあたった{coach}コーチ（{spec}）のもと、{details}が一皮むけて春を迎える！（{year}年オフ）`,
    ],
    {
      coach: summary.coachName,
      spec: summary.specialtyLabel,
      details,
      year,
    },
  );
}

// ── #12 若手「一軍実戦経験ゲージ」育成アドバイス ───────────────────────────────────

const EXP_GAUGE_CLEARED_TEMPLATES = [
  'すでに今季の一軍実戦経験で「潜在上限突破ライン」をクリア！ 来春の成長ブースト+{boost}%に加え、オフの潜在能力（天井）拡大も確定圏内に入っている。',
  '一軍の真剣勝負を十分に経験し、来春の成長速度+{boost}%＆潜在キャップ解放条件を達成済み。さらなる出場で成長倍率の最大化（+35%）を狙える状態だ。',
  '実戦経験ゲージが突破ラインに到達！ 一軍の修羅場で揉まれた成果として来春の成長補正+{boost}%が確定し、能力の上限自体も押し広がる見込みだ。',
  '今季の積極起用が大きな財産に！ 潜在上限突破の条件をすでに満たしており（現在成長+{boost}%）、オフのキャンプで一段上の器へと進化する。',
] as const;

const EXP_GAUGE_BUILDING_TEMPLATES = [
  '現在の一軍経験による来春成長ブーストは+{boost}%。{nextLabel}——終盤戦での積極起用が来春の大きな飛躍につながる。',
  '一軍の空気を吸いながら実戦経験を蓄積中（現在成長補正+{boost}%）。{nextLabel}をクリアすれば、ドラフト順位の壁を超える「叩き上げ成長」が発動する。',
  '実戦経験を積むほど来春の伸び幅が加速中（現在+{boost}%）。まずは「{nextLabel}」が当面の育成ターゲットになる。',
  '一軍での1打席・1イニングが成長の栄養源（現在ブースト+{boost}%）。{nextLabel}まで出場機会を与えれば、潜在能力の殻を破るチャンスが生まれる。',
] as const;

export function describeExperienceGaugeAdvice(
  player: Player,
  gauge: ExperienceGaugeInfo,
  year: number,
): string {
  const key = `exp-gauge:${year}:${player.id}:${gauge.hasClearedBreakthrough ? 'clr' : 'bld'}`;
  return pickTemplate(
    key,
    gauge.hasClearedBreakthrough ? EXP_GAUGE_CLEARED_TEMPLATES : EXP_GAUGE_BUILDING_TEMPLATES,
    {
      boost: gauge.growthBoostPct,
      nextLabel: gauge.nextMilestoneLabel,
    },
  );
}
