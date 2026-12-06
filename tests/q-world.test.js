import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.js';
import { VoxelWorld } from '../src/world/VoxelWorld.js?v=159';
import { SpatialGrid2D } from '../src/utils/SpatialGrid2D.js?v=159';

test('q-world #1: resetWorldForNewRound does not duplicate watchtower ladders or _ownedWorldObjects and disposes transient resources', () => {
  const scene = new THREE.Scene();
  const world = new VoxelWorld(scene, 'frugis_river');

  const initWatchLadders = world.climbableLadders.filter((l) => l.label === 'watchtower_ladder').length;
  const initTotalLadders = world.climbableLadders.length;
  const initOwnedCount = world._ownedWorldObjects.length;

  // Add transient projectile, debris, temporary crate, and loot pack with tracked dispose flags
  let projGeoDisposed = false;
  let projMatDisposed = false;
  const projGeo = new THREE.BoxGeometry(0.2, 0.2, 0.2);
  projGeo.dispose = () => {
    projGeoDisposed = true;
  };
  const projMat = new THREE.MeshBasicMaterial({ color: 0xff0000 });
  projMat.dispose = () => {
    projMatDisposed = true;
  };
  const projMesh = new THREE.Mesh(projGeo, projMat);
  scene.add(projMesh);
  world.projectiles.push({ type: 'rpg', mesh: projMesh, vel: new THREE.Vector3(), gravity: 0, life: 5 });

  const bot = { id: 'b1', name: 'RU-1', team: 'RU', role: 'ASSAULT', pos: new THREE.Vector3(10, 2, 10) };
  const loot = world.spawnEnemyLootPack(bot);
  assert.ok(loot && bot.lootPack === loot);

  const tempCrate = world.addAmmoCrate(15, 15, 'US', 'TEST', false, 60);
  let ringMatDisposed = false;
  const origRingDispose = tempCrate.mesh.children[3].material.dispose.bind(tempCrate.mesh.children[3].material);
  tempCrate.mesh.children[3].material.dispose = () => {
    ringMatDisposed = true;
    origRingDispose();
  };

  world.resetWorldForNewRound();

  assert.equal(projGeoDisposed, true, 'resetWorldForNewRound must dispose non-shared projectile geometry');
  assert.equal(projMatDisposed, true, 'resetWorldForNewRound must dispose non-shared projectile material');
  assert.equal(ringMatDisposed, true, 'resetWorldForNewRound must dispose ammo crate ring material');
  assert.equal(bot.lootPack, null, 'resetWorldForNewRound must clear botRef.lootPack');
  assert.equal(
    world.climbableLadders.filter((l) => l.label === 'watchtower_ladder').length,
    initWatchLadders,
    'Watchtower ladders must not duplicate on round reset'
  );
  assert.equal(world.climbableLadders.length, initTotalLadders, 'Total climbable ladders must stay stable after reset');
  assert.equal(
    world._ownedWorldObjects.length,
    initOwnedCount,
    '_ownedWorldObjects must not accumulate stale keys/crates across round resets'
  );

  // Second reset must stay equally stable
  world.resetWorldForNewRound();
  assert.equal(world.climbableLadders.length, initTotalLadders);
  assert.equal(world._ownedWorldObjects.length, initOwnedCount);

  world.dispose();
  assert.equal(world.buildings.length, 0);
  assert.equal(world.ammoCrates.length, 0);
  assert.equal(world.lootPacks.length, 0);
  assert.equal(world._spatialFootprintGrid, null);
  assert.equal(world._rayObstacleGrid, null);
  assert.equal(world._staticStructGrid, null);
});

test('q-world #2: Medieval resetWorldForNewRound rebuilds castles without duplicating static 3D scene props', () => {
  const scene = new THREE.Scene();
  const world = new VoxelWorld(scene, 'medieval_citadel');

  const initOwnedCount = world._ownedWorldObjects.length;
  const initSceneChildren = scene.children.length;
  const initWatchLadders = world.climbableLadders.filter((l) => l.label === 'watchtower_ladder').length;
  const initAmmoCrates = world.ammoCrates.length;

  world.resetWorldForNewRound();

  assert.equal(
    world._ownedWorldObjects.length,
    initOwnedCount,
    'Medieval round reset must not duplicate static cGroup/millGroup entries in _ownedWorldObjects'
  );
  assert.equal(
    world.climbableLadders.filter((l) => l.label === 'watchtower_ladder').length,
    initWatchLadders,
    'Medieval watchtower ladders must be preserved without duplication on round reset'
  );
  assert.equal(world.ammoCrates.length, initAmmoCrates, 'Medieval ammo crates must be restored on round reset');
  assert.ok(
    scene.children.length <= initSceneChildren + 2,
    `Medieval scene child count must not grow across resets (before=${initSceneChildren}, after=${scene.children.length})`
  );

  world.dispose();
});

test('q-world #3: BuildingFactory pushOutOfBuildingFootprint clears staticStructureBoxes in spatial-grid path and buildSquadEmplacement works headless', () => {
  const scene = new THREE.Scene();
  const world = new VoxelWorld(scene, 'frugis_river');

  world.registerStaticStructureBox(500, 506, 500, 506, 'test_pier');
  assert.ok(world._spatialFootprintGrid, 'Spatial footprint grid should be active');

  const pushed = world.pushOutOfBuildingFootprint(503, 503, 1.5);
  assert.equal(
    world.isInsideStaticStructure(pushed.x, pushed.z, 1.4),
    false,
    'pushOutOfBuildingFootprint fast spatial path must push points outside staticStructureBoxes'
  );

  // Headless buildSquadEmplacement with no window and no vehicleManager should not throw
  const emp = world.buildSquadEmplacement(420, 420, 0, 'HMG_NEST', 'US', null, null, null);
  assert.equal(emp.ok, true);
  assert.ok(emp.blocksBuilt > 0);

  world.dispose();
});

test('q-world #4: ProjectileManager spatial collapse check, loot eviction cleanup, and zero-alloc SACLOS ATGM steering', () => {
  const scene = new THREE.Scene();
  const world = new VoxelWorld(scene, 'frugis_river');

  // 1. Loot pack eviction clears oldest.botRef.lootPack
  const bots = [];
  for (let i = 0; i < 30; i++) {
    const b = { id: `ru_${i}`, name: `RU-${i}`, team: 'RU', role: 'ASSAULT', pos: new THREE.Vector3(i * 2, 2, 0) };
    bots.push(b);
    world.spawnEnemyLootPack(b);
  }
  assert.equal(world.lootPacks.length, 28, 'Loot pack pool caps at 28');
  assert.equal(bots[0].lootPack, null, 'Evicted oldest loot pack must clear botRef.lootPack');
  assert.equal(bots[1].lootPack, null, 'Second evicted loot pack must clear botRef.lootPack');
  assert.ok(bots[29].lootPack, 'Newest loot pack remains attached');

  // 2. Spatial collapse check detects a building whose foundation voxels are destroyed
  const targetBld = world.buildings.find((b) => !b.collapsed && Array.isArray(b.floorSupportKeys) && b.floorSupportKeys[0]?.length > 0);
  assert.ok(targetBld, 'Expected an intact building with floorSupportKeys');
  const keys = targetBld.floorSupportKeys[0];
  for (let i = 0; i < keys.length; i++) {
    const v = world.voxels.get(keys[i]);
    if (v) world.destroyVoxel(v.gx, v.gy, v.gz, false, false);
  }
  const collapsedCount = world.checkBuildingClusterCollapse(targetBld.startGx + 1, targetBld.startGz + 1);
  assert.ok(collapsedCount > 0 && targetBld.collapsed === true, 'Spatial checkBuildingClusterCollapse must collapse undermined building');

  // 3. SACLOS ATGM guidance steers cleanly toward gunner camera aim without throwing
  const cam = new THREE.PerspectiveCamera();
  cam.position.set(0, 5, 0);
  cam.lookAt(0, 5, -200);
  cam.updateMatrixWorld(true);
  const srcVeh = { id: 'ifv_1' };
  const owner = { dead: false, team: 'US', activeVehicle: srcVeh, camera: cam };
  const missileMesh = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 1), new THREE.MeshBasicMaterial());
  missileMesh.position.set(0, 15, -10);
  scene.add(missileMesh);
  const missile = {
    type: 'atgm_missile',
    isSaclosGuided: true,
    owner,
    sourceVehicle: srcVeh,
    mesh: missileMesh,
    vel: new THREE.Vector3(40, 0, -100),
    gravity: 0,
    maxSpeed: 235,
    accel: 115,
    turnRate: 5.0,
    life: 5
  };
  world.projectiles.push(missile);
  const initVx = missile.vel.x;
  world.updateProjectiles(0.05, [], null, null, []);
  assert.ok(missile.vel.x < initVx, 'SACLOS ATGM should steer back toward centerline aim');

  world.dispose();
});

test('q-world #5: ConquestSystem hoisted capture tallying matches SpatialGrid2D and WeatherSystem clamps fog lerp on lag spikes', () => {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x87b8d8);
  scene.fog = new THREE.FogExp2(0x87b8d8, 0.0014);
  const world = new VoxelWorld(scene, 'frugis_river');

  const flag = world.flags[0];
  flag.owner = 'NEUTRAL';
  flag.captureProgress = 0;

  const grid = new SpatialGrid2D();
  const bot1 = { team: 'US', dead: false, downed: false, hp: 100, pos: new THREE.Vector3(flag.pos.x + 2, 2, flag.pos.z) };
  const botDowned = { team: 'RU', dead: false, downed: true, hp: 0, pos: new THREE.Vector3(flag.pos.x + 1, 2, flag.pos.z) };
  const botHighJet = {
    team: 'RU',
    dead: false,
    downed: false,
    hp: 100,
    pos: new THREE.Vector3(flag.pos.x, 120, flag.pos.z),
    activeVehicle: { dead: false, isAircraft: true, pos: new THREE.Vector3(flag.pos.x, 120, flag.pos.z) }
  };
  grid.insert(bot1.pos.x, bot1.pos.z, bot1);
  grid.insert(botDowned.pos.x, botDowned.pos.z, botDowned);
  grid.insert(botHighJet.pos.x, botHighJet.pos.z, botHighJet);
  world.botManager = { spatialGrid: grid };

  const player = { team: 'US', dead: false, downed: false, hp: 100, pos: new THREE.Vector3(flag.pos.x + 5, 2, flag.pos.z) };
  world.updateFlags(0.5, [player, bot1, botDowned, botHighJet]);

  assert.equal(flag.usPresent, 2, 'Standing US player + bot should be counted');
  assert.equal(flag.ruPresent, 0, 'Downed RU bot and high-altitude RU jet must be excluded');
  assert.equal(flag.ruDownedPresent, 1, 'Downed RU bot should be tracked in ruDownedPresent');
  assert.ok(flag.captureProgress > 0, 'US should advance capture progress');

  // WeatherSystem lag spike clamping: dt = 0.5s with high lerp rate must never produce negative or overshot fog density
  world.weatherState = 'HEAVY_FOG';
  world.weatherTimer = 30;
  scene.fog.density = 0.01;
  world.updateWeather(0.5);
  assert.ok(
    Number.isFinite(scene.fog.density) && scene.fog.density >= 0 && scene.fog.density <= 0.02,
    `Fog density must remain finite and non-negative on large dt spikes (got ${scene.fog.density})`
  );

  world.dispose();
});
