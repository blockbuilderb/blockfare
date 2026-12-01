import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.js';
import { createSoldierMesh, updateSoldierEquippedWeapon } from '../src/models/soldier-model.js';
import { VoxelWorld } from '../src/world/VoxelWorld.js';
import { BotManager } from '../src/bots/BotManager.js';

test('FOB C Perf #1: updateSoldierEquippedWeapon bakes 3P firearms into 1 shared-geometry draw call + muzzleFlash', () => {
  const s1 = createSoldierMesh('US', 'ASSAULT', 'MEMBER', 'modern');
  const s2 = createSoldierMesh('US', 'ASSAULT', 'SQUAD_LEADER', 'modern');

  assert.equal(updateSoldierEquippedWeapon(s1, 'm4a1', 'US', { role: 'ASSAULT' }), true);
  assert.equal(updateSoldierEquippedWeapon(s2, 'm4a1', 'US', { role: 'ASSAULT' }), true);

  let s1GunMeshes = 0;
  let s1Baked = null;
  s1.userData.parts.gunGroup.traverse((ch) => {
    if (ch.isMesh) {
      s1GunMeshes++;
      if (ch.name === 'baked3pWeaponMesh') s1Baked = ch;
    }
  });

  let s2Baked = null;
  s2.userData.parts.gunGroup.traverse((ch) => {
    if (ch.isMesh && ch.name === 'baked3pWeaponMesh') s2Baked = ch;
  });

  assert.ok(s1Baked && s2Baked, 'Both soldiers must receive baked3pWeaponMesh');
  assert.ok(
    s1GunMeshes <= 2,
    `Expected <= 2 meshes in gunGroup (baked gun + muzzleFlash), got ${s1GunMeshes}`
  );
  assert.equal(
    s1Baked.geometry,
    s2Baked.geometry,
    'Soldiers with identical weapon signatures must share the exact same BufferGeometry'
  );
  assert.equal(s1Baked.matrixAutoUpdate, false, 'Baked 3P weapon mesh must freeze matrixAutoUpdate');
  assert.ok(
    s1.userData.parts.muzzleFlash instanceof THREE.Mesh,
    'Soldier parts.muzzleFlash must remain a valid toggleable Mesh'
  );
});

test('FOB C Perf #2: VoxelWorld 32m _rayObstacleGrid preserves skyscraper core, stairwell cutout, and platform raycasts', () => {
  const scene = new THREE.Scene();
  const world = new VoxelWorld(scene, 'default');

  // Verify obstacle grid lazily populates for downtown hulls & platforms
  const grid = world._ensureRayObstacleGrid();
  assert.ok(Array.isArray(grid) && grid.length === 128 * 80);

  if (Array.isArray(world.skyscraperHullBoxes) && world.skyscraperHullBoxes.length > 0) {
    const hb = world.skyscraperHullBoxes[0];
    const midY = (hb.minY + hb.maxY) * 0.5;
    // Ray aimed through solid outer core (outside stairwell shaft) must hit skyscraper core
    const solidZ = hb.maxZ - 0.8;
    const origin = new THREE.Vector3(hb.minX - 6, midY, solidZ);
    const dir = new THREE.Vector3(1, 0, 0);
    const hit = world.raycastVoxel(origin, dir, 25, 0);
    assert.ok(hit && hit.isSkyscraperCore, 'Ray must hit solid skyscraper hull via 32m obstacle grid');
    assert.equal(hit.buildingId, hb.buildingId);

    // Interior stairwell column must remain passable to hasSolidSkyscraperHullAt
    const stairCx = (hb.stairMinX + hb.stairMaxX) * 0.5;
    const stairCz = (hb.stairMinZ + hb.stairMaxZ) * 0.5;
    assert.equal(
      world.hasSolidSkyscraperHullAt(stairCx, midY, stairCz, 0.2, 1.5),
      false,
      'Interior stairwell cutout must stay passable'
    );
  }

  world.dispose();
});

test('FOB C Perf #3: VoxelWorld.damageVoxel quantizes minor bullet scratches without dirtying chunk every hit', () => {
  const scene = new THREE.Scene();
  const world = new VoxelWorld(scene, 'default');
  const vox = world.addVoxel(2, 5, 2, 'sandbag', false, true);
  assert.ok(vox, 'Expected test sandbag voxel');
  world.flushDirtyVoxelChunks();
  assert.equal(world._dirtyVoxelChunkKeys.size, 0);

  // Tiny 6 HP scratch on full-HP sandbag should NOT mark chunk dirty
  world.damageVoxel(2, 5, 2, 6);
  assert.equal(
    world._dirtyVoxelChunkKeys.size,
    0,
    'Minor 6 HP bullet chip should not trigger full 40m chunk rebuild'
  );

  // Heavy cumulative damage crossing brightness band MUST mark chunk dirty
  world.damageVoxel(2, 5, 2, Math.ceil(vox.maxHp * 0.45));
  assert.ok(
    world._dirtyVoxelChunkKeys.size >= 1,
    'Significant damage crossing brightness step must mark chunk dirty'
  );

  world.dispose();
});

test('FOB C Perf #4: BotManager.alertSquadUnderFire queries teamGrid instead of scanning full bots array', () => {
  let gridQueried = false;
  const victim = {
    team: 'US',
    squad: 'ALPHA',
    squadMemberIndex: 0,
    pos: new THREE.Vector3(0, 0, 0),
    dead: false,
    downed: false
  };
  const squadMate = {
    team: 'US',
    squad: 'ALPHA',
    role: 'ASSAULT',
    pos: new THREE.Vector3(8, 0, 6),
    dead: false,
    downed: false,
    drivingVehicle: null,
    suppressionLevel: 0,
    underFireTimer: 0
  };

  const fakeMgr = {
    getBotSectionKey: BotManager.prototype.getBotSectionKey,
    squadSections: new Map(),
    world: { era: 'modern', buildings: [] },
    bots: new Proxy([], {
      get() {
        throw new Error('alertSquadUnderFire should not touch this.bots when teamGrid is present');
      }
    }),
    teamGrid: {
      US: {
        forEachInRadius(_x, _z, _r, cb) {
          gridQueried = true;
          cb(victim);
          cb(squadMate);
        }
      }
    }
  };

  BotManager.prototype.alertSquadUnderFire.call(
    fakeMgr,
    victim,
    new THREE.Vector3(95, 22, 0),
    75,
    false
  );

  assert.equal(gridQueried, true, 'Expected teamGrid.forEachInRadius to be used');
  assert.ok(squadMate.underFireTimer >= 3.0, 'Nearby squadmate should receive underFireTimer');
  assert.equal(squadMate._squadUnderSniperAlert, true, 'Nearby squadmate should receive sniper alert');
});
