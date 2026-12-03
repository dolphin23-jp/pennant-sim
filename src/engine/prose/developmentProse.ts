import type { CareerArcPoint, PeerRivalEntry, SeasonBreakoutHighlight } from '../careerMilestones';
import type { CoachingBonusSummary } from '../coachingStaff';
import type { ExperienceGaugeInfo } from '../experienceGauge';
import type { FarmPlayerLine, FarmPromotionCandidate } from '../farmStats';
import type { JerseyInheritanceSuggestion } from '../jerseyNumbers';
import type {
  CoachAppointment,
  FirstCareerMark,
  MentorHistoryEntry,
  Player,
  RetiredJerseyRecord,
  SkillLabHistoryEntry,
} from '../types';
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
] as const;

const FARM_STEADY_BAT_TEMPLATES = [
  '二軍で{line}と実戦打席を重ね、プロの球筋への対応力を着実に養っている段階だ。',
  'ファーム公式戦で{line}。課題だった変化球への見極めとスイング軌道の修正にじっくり取り組んでいる。',
  '二軍で{line}を記録しながら土台作りを継続中。まずは確実性を一段引き上げて一軍コールを待ちたい。',
] as const;

const FARM_HOT_PIT_TEMPLATES = [
  '二軍マウンドで{line}と圧巻の投球を披露。直球の押し込みと変化球の制球が噛み合い、一軍昇格へ視界良好だ。',
  'ファームで{line}と打者を寄せ付けず、二軍投手コーチも「いつでも一軍の戦力になれる状態」と高く評価している。',
  '二軍公式戦で{line}の好成績。ブルペンでの球威も充実しており、一軍投手陣の起爆剤として期待が高まる。',
  '二軍戦で{line}と安定したゲームメイクを継続。ピンチでも動じないマウンド度胸が光っている。',
] as const;

const FARM_STEADY_PIT_TEMPLATES = [
  '二軍で{line}と実戦登板を積み、フォームの再現性とカウント球の精度を磨いている。',
  'ファームで{line}。焦らず下半身主導の投球バランスを固め、次の昇格チャンスに備えている。',
  '二軍公式戦で{line}を記録。長いシーズンを戦い抜くためのスタミナと球数管理を実戦で養う日々だ。',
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
] as const;

const SKILL_LAB_BAT_TEMPLATES = [
  '冬季トレーニングで「{label}」を決断。タイミングの取り方から一新し、{summary}と打撃スタイルを進化させた。',
  'さらなる飛躍を期してオフに「{label}」へ挑戦。地道なティー打撃とフォーム固めが実を結び、{summary}の成果を得た。',
  '従来の殻を破るため「{label}」に踏み切った冬。試行錯誤を乗り越え、{summary}と新たな打撃の形を完成させた。',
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
] as const;

const CAREER_ARC_LATE_BLOOM_TEMPLATES = [
  '若い頃の下積み時代を経て、20代後半から一気に才能が開花した「遅咲き」の美しい曲線。{peakYear}年（{peakAge}歳）にキャリア最高WAR {peakWar}を叩き出した叩き上げの軌跡だ。',
  '{mat}タイプの真骨頂ともいえる後半伸び型のキャリア。年齢を重ねるごとに技術が熟成し、{peakAge}歳でWAR {peakWar}のピークを築き上げた。',
] as const;

const CAREER_ARC_PRIME_LEGEND_TEMPLATES = [
  '{peakYear}年（{peakAge}歳）のWAR {peakWar}を頂点に、長年にわたり一線級で稼働し続けた堂々たるキャリア曲線。能力の円熟と実戦成績が高い次元で噛み合っている。',
  '全盛期の{peakAge}歳シーズンにWAR {peakWar}を記録。フィジカルのピークを過ぎた後も老獪な技術でチームを支える、名選手の年輪が刻まれたグラフだ。',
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
  ],
  firstHr: [
    '{detail}。美しい放物線がスタンドへ吸い込まれ、ダイヤモンドを一周した鮮烈なプロ第1号。',
    '{detail}。芯で捉えた打球がフェンスを越え、ベンチ総出の祝福を受けた記念すべき初アーチ。',
  ],
  firstWin: [
    '{detail}。ウイニングボールを強く握りしめ、プロ投手としての第一歩を刻んだ記念星。',
    '{detail}。粘りの投球でリードを守り抜き、ヒーローインタビューで初々しい笑顔を見せたプロ初勝利。',
  ],
  firstSave: [
    '{detail}。張り詰めた最終回のマウンドを託され、最後の打者を打ち取って挙げたプロ初セーブ。',
    '{detail}。1点差の重圧を跳ね返してゲームを締めくくり、守護神への道を歩み始めた記念記録。',
  ],
};

export function describeFirstMarkMemorial(playerId: string, mark: FirstCareerMark): string {
  return pickTemplate(
    `first-mark:${playerId}:${mark.kind}:${mark.date}`,
    FIRST_MARK_MEMORIAL_TEMPLATES[mark.kind],
    { detail: mark.detail },
  );
}

const CAREER_HIGH_BREAKOUT_TEMPLATES = [
  '{name}（{age}歳）が自己最高のWAR {war}（従来最高 {prevWar}）を叩き出しキャリアハイを更新！ {statLine}と充実一途のシーズンを送った。',
  '今季の飛躍頭は{name}（{age}歳）。{statLine}でWAR {war}まで数字を伸ばし、従来の自己ベスト（WAR {prevWar}）を大きく塗り替えた。',
  '地道な鍛錬が実を結んだ{name}（{age}歳）。{statLine}・WAR {war}と過去最高のパフォーマンスを発揮し、チームの屋台骨へと成長した。',
] as const;

const LATE_BLOOMER_BREAKOUT_TEMPLATES = [
  '{age}歳にして大輪の花を咲かせた遅咲きの星・{name}！ 従来の自己最高WAR {prevWar}から一躍WAR {war}（{statLine}）へと大ブレイクを果たした。',
  '「諦めずに磨き続けた技術は嘘をつかない」——{name}（{age}歳）が{statLine}・WAR {war}の快進撃を見せ、見事な遅咲きブレイクを成し遂げた。',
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
] as const;

const PEER_CHASER_TEMPLATES = [
  '{scopeLabel}{total}名中、現在通算WAR {rank}位。世代トップを走る{leaderName}（{leaderTeam}・WAR {leaderWar}）の背中を追い、さらなる飛躍を狙う。',
  '意識し合う{scopeLabel}（全{total}名）の中で{rank}位につける。先頭を行く{leaderName}（{leaderTeam}）に追いつき追い越せるかが見どころだ。',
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

const AUTO_TRACK_SURGE_TEMPLATES = [
  'OVR {before}→{after}（+{delta}）と大きく飛躍！ {line}を記録し、充実の1年を過ごした。',
  '1年間でOVR +{delta}（{before}→{after}）の急成長。実戦でも{line}と確かな爪痕を残した。',
] as const;

const AUTO_TRACK_STEADY_TEMPLATES = [
  'OVR {before}→{after}。{line}と着実にシーズンを戦い抜き、さらなる成長の糧を得た。',
  '{age}歳シーズンを{line}で完走（OVR {before}→{after}）。来季のさらなる飛躍に期待がかかる。',
] as const;

export function describeAutoAdvanceProspectArc(input: {
  playerId: string;
  year: number;
  age: number;
  ovrBefore: number;
  ovrAfter: number;
  seasonLine: string;
}): string {
  const delta = input.ovrAfter - input.ovrBefore;
  const key = `auto-track:${input.year}:${input.playerId}:${delta}`;
  const values = {
    age: input.age,
    before: input.ovrBefore,
    after: input.ovrAfter,
    delta,
    line: input.seasonLine,
  };
  return pickTemplate(
    key,
    delta >= 3 ? AUTO_TRACK_SURGE_TEMPLATES : AUTO_TRACK_STEADY_TEMPLATES,
    values,
  );
}

// ── #9 背番号継承会見 ＆ 永久欠番レリーフ碑文 ──────────────────────────────────────

const JERSEY_INHERIT_TEMPLATES = [
  '背番号「{oldNum}」から伝統の「{newNum}」へ昇格候補！ 若き主軸へと成長した{name}に、球団の顔となる番号を託す機運が高まっている。',
  '出世番号から憧れの背番号「{newNum}」へ——今季の活躍で一躍看板選手に名乗りを上げた{name}（現#{oldNum}）に継承の推薦が届いている。',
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
  return `${summary.coachName}コーチ（${summary.specialtyLabel}）の冬季指導により、${details}がレベルアップ！（${year}年オフ）`;
}

// ── #12 若手「一軍実戦経験ゲージ」育成アドバイス ───────────────────────────────────

const EXP_GAUGE_CLEARED_TEMPLATES = [
  'すでに今季の一軍実戦経験で「潜在上限突破ライン」をクリア！ 来春の成長ブースト+{boost}%に加え、オフの潜在能力（天井）拡大も確定圏内に入っている。',
  '一軍の真剣勝負を十分に経験し、来春の成長速度+{boost}%＆潜在キャップ解放条件を達成済み。さらなる出場で成長倍率の最大化（+35%）を狙える状態だ。',
] as const;

const EXP_GAUGE_BUILDING_TEMPLATES = [
  '現在の一軍経験による来春成長ブーストは+{boost}%。{nextLabel}——終盤戦での積極起用が来春の大きな飛躍につながる。',
  '一軍の空気を吸いながら実戦経験を蓄積中（現在成長補正+{boost}%）。{nextLabel}をクリアすれば、ドラフト順位の壁を超える「叩き上げ成長」が発動する。',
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
