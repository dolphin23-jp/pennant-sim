import assert from 'node:assert/strict';
import test from 'node:test';

import { assignAllActiveRosters, initTeams } from '../src/engine';
import { ovrKindClass, ovrLabelAt, OVR_DESCRIPTIONS } from '../src/components/ovrLabels';

test('an OVR says which one it is: own position, another position, or none', () => {
  const teams = assignAllActiveRosters(initTeams());
  const shortstop = teams.giants.fielders.find((player) => player.pos === '遊撃手')!;
  const pitcher = teams.giants.pitchers[0]!;

  assert.deepEqual(ovrLabelAt(shortstop, '遊撃手'), { kind: 'overall', label: 'OVR' });
  assert.deepEqual(ovrLabelAt(shortstop), { kind: 'overall', label: 'OVR' });
  assert.deepEqual(ovrLabelAt(shortstop, '中堅手'), { kind: 'position', label: '中堅OVR' });
  assert.deepEqual(ovrLabelAt(shortstop, '捕手'), { kind: 'position', label: '捕手OVR' });
  assert.deepEqual(ovrLabelAt(pitcher, '一塁手'), { kind: 'overall', label: 'OVR' });
  assert.deepEqual(ovrLabelAt(null, '一塁手'), { kind: 'overall', label: 'OVR' });

  assert.equal(ovrKindClass('position'), 'ovr-kind ovr-kind--position');
  for (const kind of ['overall', 'position', 'potential'] as const)
    assert.ok(OVR_DESCRIPTIONS[kind].includes('OVR'), `${kind} has a description`);
});
