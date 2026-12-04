import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { MISSIONS, WORLD } from './data.js';
import { MissionVisuals, missionMarkerKind } from './missionVisuals.js';

test('mission visuals follow the active stage and stay on the appropriate sidewalks', () => {
  const visuals = new MissionVisuals(new THREE.Scene(), () => {});
  // Use stand-ins for the asynchronously loaded GLBs to test all stage changes.
  visuals.ensure = key => {
    if (visuals.models.has(key)) return;
    const models = Array.from({ length: key === 'race' ? 2 : 1 }, () => new THREE.Group());
    visuals.models.set(key, models);
    visuals.group.add(...models);
  };

  const deliveryCorners = [[1, -1], [-1, 1]];
  for (const mission of MISSIONS) {
    mission.checkpoints.forEach(([x, z], stage) => {
      visuals.update({ x, z }, { ...mission, stage });
      const kind = missionMarkerKind({ id: mission.id, stage, total: mission.checkpoints.length });
      const signs = visuals.models.get(kind);
      assert.equal(visuals.group.visible, true);
      assert.equal(signs.length, kind === 'race' ? 2 : 1);

      const centerX = Math.round(x / WORLD.spacing) * WORLD.spacing;
      const centerZ = Math.round(z / WORLD.spacing) * WORLD.spacing;
      const corners = signs.map(sign => {
        assert.equal(sign.visible, true);
        const dx = sign.position.x - centerX;
        const dz = sign.position.z - centerZ;
        assert(Math.abs(dx) > WORLD.roadWidth / 2);
        assert(Math.abs(dz) > WORLD.roadWidth / 2);
        return [Math.sign(dx), Math.sign(dz)];
      });
      if (kind === 'race') assert.deepEqual(corners, [[1, 1], [-1, -1]]);
      else if (mission.id === 'delivery') assert.deepEqual(corners, [deliveryCorners[stage]]);
      else assert.deepEqual(corners, [[1, 1]]);
      for (const key of ['parcel', 'satchel']) {
        const isPickupCargo = kind === 'pickup' && key === (mission.id === 'delivery' ? 'parcel' : 'satchel');
        assert.equal(Boolean(visuals.models.get(key)?.[0].visible), isPickupCargo);
      }
    });
    visuals.update(null, { ...mission, stage: mission.checkpoints.length });
    assert.equal(visuals.group.visible, false);
    assert.equal(visuals.group.children.every(model => !model.visible), true);
  }
  visuals.dispose();
});
