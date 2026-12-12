/*
 * 違和感メーター over many plays: `npx tsx scripts/broadcast-fidelity.ts [games] [seed]`
 * (`--plain`: every figure the standard one, as without a box score).
 * Prints how far the ball jumps at catches and throws, how well the throws match the arm,
 * the fastest figure, the joints that pop or jolt and the feet that skate, worst first.
 */
import { BALLPARKS } from '../src/data/ballparks';
import type { TeamKey } from '../src/engine';
import type { SceneEnv } from '../src/components/live/broadcast/broadcastScene';
import { fenceProfile } from '../src/components/live/broadcast/fieldGeometry';
import { measurePlay, type Fidelity } from '../src/components/live/broadcast/fidelity';
import { fittedScript } from '../src/components/live/broadcast/director';
import { hasFieldPlay } from '../src/components/live/broadcast/playScript';
import { castOf, playedRecords } from '../tests/helpers/playedGames';

const games = Number(process.argv[2] ?? 6);
const seed = Number(process.argv[3] ?? 7);
const detail = process.argv.includes('--detail');
const plain = process.argv.includes('--plain');

const all: Array<{ tag: string; result: Fidelity }> = [];
for (const played of playedRecords(games, seed)) {
  const game = played.game;
  const fence = fenceProfile(BALLPARKS[game.homeKey as TeamKey]);
  for (const frame of game.frames) {
    if (!hasFieldPlay(frame)) continue;
    const side = frame.index % 2 ? 'L' : 'R';
    const throws = frame.index % 3 ? 'R' : 'L';
    const script = fittedScript(game.gameId, frame, side, fence, {
      battingHome: frame.battingTeam === game.homeKey,
      throws,
      ...(plain ? {} : { cast: castOf(played, frame) }),
    });
    const env: SceneEnv = {
      batterSide: side,
      throws,
      ballGround: null,
      batted: Boolean(frame.ball),
      bunt: frame.result === 'SH' || /バント/.test(frame.desc),
    };
    all.push({
      tag: `${game.gameId}#${frame.index} ${frame.result} ${frame.desc}`,
      result: measurePlay(script, env),
    });
  }
}

const quantiles = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const at = (q: number) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 0;
  return `n=${sorted.length} median ${at(0.5).toFixed(3)} p90 ${at(0.9).toFixed(3)} max ${(sorted.at(-1) ?? 0).toFixed(3)}`;
};

console.log(`plays ${all.length}`);
for (const kind of ['catch', 'release', 'handoff', 'bounce'] as const) {
  const gaps = all.flatMap(({ result }) =>
    result.contacts.filter((contact) => contact.kind === kind).map((contact) => contact.gap),
  );
  console.log(`ball jump at ${kind.padEnd(7)} (m): ${quantiles(gaps)}`);
}
const offsets = all.flatMap(({ result }) =>
  result.releases.map((release) => Math.abs(release.offset)),
);
console.log(`throw vs arm (s):           ${quantiles(offsets)}`);
console.log(
  `fastest figure (m/s):       ${quantiles(all.map(({ result }) => result.fastest.speed))}`,
);
const pops = all.flatMap(({ tag, result }) => result.pops.map((pop) => ({ tag, ...pop })));
const jolts = all.flatMap(({ tag, result }) => result.jolts.map((jolt) => ({ tag, ...jolt })));
console.log(`pops ${pops.length} (${(pops.length / all.length).toFixed(2)} a play)`);
console.log(`jolts ${jolts.length} (${(jolts.length / all.length).toFixed(2)} a play)`);
const ballPops = all.flatMap(({ tag, result }) => result.ballPops.map((pop) => ({ tag, ...pop })));
console.log(
  `ball pops in hand ${ballPops.length} (${(ballPops.length / all.length).toFixed(2)} a play)`,
);
const skate = all.flatMap(({ result }) => result.skate.map((entry) => entry.speed));
console.log(`planted foot speed (m/s):   ${quantiles(skate)}`);
const pickups = all.flatMap(({ result }) => result.pickups.map((pickup) => pickup.height));
console.log(`glove height at pick-ups (m): ${quantiles(pickups)}`);
const bats = all.flatMap(({ result }) => (result.bat === null ? [] : [result.bat]));
console.log(`bat to ball at contact (m):  ${quantiles(bats)}`);

if (detail) {
  const count = (items: Array<{ id: string; joint: string }>) => {
    const tally = new Map<string, number>();
    for (const item of items) {
      const key = `${item.id.replace(/^r\d$/, 'runner')} ${item.joint}`;
      tally.set(key, (tally.get(key) ?? 0) + 1);
    }
    return [...tally.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12);
  };
  console.log('pops by figure and joint', count(pops));
  console.log('jolts by figure and joint', count(jolts));
  for (const pop of [...pops].sort((a, b) => b.size - a.size).slice(0, 6))
    console.log(
      `  pop ${pop.size.toFixed(2)} ${pop.id} ${pop.joint} t=${pop.t.toFixed(2)} ${pop.tag}`,
    );
  for (const jolt of jolts.slice(0, 6))
    console.log(
      `  jolt ${jolt.size.toFixed(2)} ${jolt.id} ${jolt.joint} t=${jolt.t.toFixed(2)} ${jolt.tag}`,
    );
  for (const pop of ballPops.slice(0, 6))
    console.log(`  ball pop ${pop.size.toFixed(2)} ${pop.by} t=${pop.t.toFixed(2)} ${pop.tag}`);
  const worst = all
    .flatMap(({ tag, result }) => result.contacts.map((contact) => ({ tag, ...contact })))
    .sort((a, b) => b.gap - a.gap)
    .slice(0, 8);
  for (const contact of worst)
    console.log(
      `  ${contact.kind} ${contact.gap.toFixed(2)}m t=${contact.t.toFixed(2)} ${contact.by} ${contact.tag}`,
    );
  const late = all
    .flatMap(({ tag, result }) => result.releases.map((release) => ({ tag, ...release })))
    .sort((a, b) => Math.abs(b.offset) - Math.abs(a.offset))
    .slice(0, 5);
  for (const release of late)
    console.log(
      `  throw off ${release.offset.toFixed(2)}s ${release.by} t=${release.t.toFixed(2)} ${release.tag}`,
    );
  const fastest = all.sort((a, b) => b.result.fastest.speed - a.result.fastest.speed).slice(0, 5);
  for (const { tag, result } of fastest)
    console.log(
      `  fastest ${result.fastest.speed.toFixed(1)} ${result.fastest.id} t=${result.fastest.t.toFixed(2)} ${tag}`,
    );
}
