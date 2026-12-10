import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.js';
import { VoxelWorld } from '../src/world/VoxelWorld.js?v=201';
import { VehicleManager } from '../src/vehicles.js?v=201';
import { VehicleControlMethods } from '../src/player/VehicleControl.js?v=201';

test('v153 #1: checkAircraftStructureCollision detects hybrid Downtown skyscraper hulls (including stairwell core) & swept midpoints', () => {
  const scene = new THREE.Scene();
  const world = new VoxelWorld(scene, 'default');
  assert.ok(
    Array.isArray(world.skyscraperHullBoxes) && world.skyscraperHullBoxes.length > 0,
    'Default map must contain Downtown hybrid skyscraper hull boxes'
  );

  const hb = world.skyscraperHullBoxes[0];
  const midY = (hb.minY + hb.maxY) * 0.5;
  const cx = (hb.minX + hb.maxX) * 0.5;
  const cz = (hb.minZ + hb.maxZ) * 0.5;
  const stairCx = (hb.stairMinX + hb.stairMaxX) * 0.5;
  const stairCz = (hb.stairMinZ + hb.stairMaxZ) * 0.5;

  // Infantry stairwell cutout stays passable (`ignoreStairwell = false`), while aircraft are blocked (`ignoreStairwell = true`)
  assert.equal(world.hasSolidSkyscraperHullAt(stairCx, midY, stairCz, 0.25, 1.6, false), false);
  assert.equal(world.hasSolidSkyscraperHullAt(stairCx, midY, stairCz, 1.2, 2.0, true), true);

  const fakePlayer = { world };
  const jet = { isAircraft: true, isHelicopter: false, aircraftRole: 'fighter', yaw: 0, roll: 0 };
  const dir = new THREE.Vector3(1, 0, 0);

  // Direct hit inside middle glass shaft of skyscraper (no voxels at midY, only skyscraperHullBox!)
  const hitCore = VehicleControlMethods.checkAircraftStructureCollision.call(
    fakePlayer,
    jet,
    new THREE.Vector3(cx, midY, cz),
    dir
  );
  assert.ok(hitCore && hitCore.isSkyscraper, 'Plane must collide with solid skyscraper hull core');

  // High-speed swept midpoint check: prevPos outside left wall, candPos outside right wall -> midpoint inside hull!
  const thinHull = {
    active: true,
    buildingId: 'thin_test_tower',
    minX: 100,
    maxX: 102,
    minY: 10,
    maxY: 90,
    minZ: 100,
    maxZ: 108,
    stairMinX: 100.5,
    stairMaxX: 101.5,
    stairMinZ: 102,
    stairMaxZ: 104
  };
  world.skyscraperHullBoxes.push(thinHull);
  const sweptHit = VehicleControlMethods.checkAircraftStructureCollision.call(
    fakePlayer,
    jet,
    new THREE.Vector3(107, 45, 104),
    dir,
    new THREE.Vector3(95, 45, 104)
  );
  assert.ok(sweptHit && sweptHit.isSkyscraper, 'High-speed swept midpoint must catch thin tower walls');

  world.dispose();
});

test('v153 #2: VehicleManager.getAircraftSupportHeightAt & checkAircraftBuildingCollisionAt detect skyscrapers and voxel walls', () => {
  const scene = new THREE.Scene();
  const world = new VoxelWorld(scene, 'default');
  const vm = new VehicleManager(scene, world);

  const hb = world.skyscraperHullBoxes[0];
  const cx = (hb.minX + hb.maxX) * 0.5;
  const cz = (hb.minZ + hb.maxZ) * 0.5;
  const midY = (hb.minY + hb.maxY) * 0.5;

  const supY = vm.getAircraftSupportHeightAt(cx, cz, 175, false);
  assert.ok(supY >= hb.maxY - 0.5, `Expected support height >= ${hb.maxY}, got ${supY}`);

  const col = vm.checkAircraftBuildingCollisionAt(cx, midY, cz, 3.0, 2.4);
  assert.ok(col && col.isSkyscraper, 'Expected AI aircraft building collision inside skyscraper core');

  // Verify open sky well above the skyscraper is clear
  const skyClear = vm.checkAircraftBuildingCollisionAt(cx, hb.maxY + 25, cz, 3.0, 2.4);
  assert.equal(skyClear, null, 'Open sky above skyscraper roof must be clear');

  world.dispose();
});

test('v153 #3: Shot-down spiraling aircraft crashes on impact with skyscraper instead of flying through it', () => {
  const scene = new THREE.Scene();
  const world = new VoxelWorld(scene, 'default');
  const vm = new VehicleManager(scene, world);

  const hb = world.skyscraperHullBoxes[0];
  const cx = (hb.minX + hb.maxX) * 0.5;
  const cz = (hb.minZ + hb.maxZ) * 0.5;
  const midY = (hb.minY + hb.maxY) * 0.5;

  let crashed = false;
  vm.finalizeShotDownCrash = () => {
    crashed = true;
  };

  const mockJet = {
    id: 'test_shotdown_jet',
    isAircraft: true,
    isHelicopter: false,
    isShotDown: true,
    shotDownTimer: 10.0,
    shotDownSpinDir: 1,
    pos: new THREE.Vector3(cx, midY, cz),
    yaw: 0,
    pitch: -0.2,
    roll: 0,
    forwardSpeed: 40,
    mesh: new THREE.Group()
  };

  vm.updateAircraftAiAndPhysics(mockJet, 0.05, null, null, false);
  assert.equal(crashed, true, 'Shot-down aircraft intersecting skyscraper must crash immediately');

  world.dispose();
});

test('v153 #4: Guided Auto-Landing ([R] / [Alt+R]) touches down on runway and brakes to a complete stop (0 m/s)', () => {
  const flatWorld = {
    era: 'modern',
    voxels: new Map(),
    elevatedPlatforms: [],
    skyscraperHullBoxes: [],
    getGroundHeightAt: () => 0,
    worldToGrid: (x, y, z, out = {}) => {
      out.gx = Math.round(x / 1.25);
      out.gy = Math.floor(y / 1.25);
      out.gz = Math.round(z / 1.25);
      return out;
    },
    getVoxel: () => null
  };

  const jet = {
    id: 'test_autoland_f15',
    name: 'F-15E',
    team: 'US',
    isAircraft: true,
    isHelicopter: false,
    aircraftRole: 'fighter',
    pos: new THREE.Vector3(-2320, 22, -68),
    yaw: Math.PI * 0.5, // Flying west toward US runway (-2735, -68)
    pitch: -0.05,
    roll: 0,
    throttle: 0.72,
    forwardSpeed: 48,
    speed: 64,
    minSpeed: 32,
    maxSpeed: 120,
    hp: 300,
    maxHp: 300,
    hasLeftRunwayOnce: true,
    autoFlightMode: 'LANDING',
    mesh: new THREE.Group()
  };

  const mockPilot = {
    ...VehicleControlMethods,
    team: 'US',
    role: 'pilot',
    keys: {},
    camera: new THREE.PerspectiveCamera(),
    isModalOpen: () => false,
    pos: jet.pos.clone(),
    yaw: jet.yaw,
    pitch: jet.pitch,
    activeVehicle: jet,
    aircraftCollisionAvoidance: true,
    world: flatWorld,
    vehicleManager: {
      vehicles: [jet],
      getAircraftSupportHeightAt: () => 0,
      updateAircraftControlSurfacesAndVortices: () => {}
    },
    onAwardXp: () => {}
  };

  // Simulate up to 25 seconds of guided auto-landing at 20 Hz
  for (let step = 0; step < 500; step++) {
    mockPilot.updateAircraftControl(0.05, jet);
    if (jet.autoFlightMode === null && jet.forwardSpeed === 0) break;
  }

  assert.equal(jet.autoFlightMode, null, 'Guided Auto-Landing must complete and clear autoFlightMode');
  assert.equal(jet.forwardSpeed, 0, 'Guided Auto-Landing must brake aircraft all the way to 0 m/s');
  assert.ok(jet.pos.y <= 0.1, `Aircraft must settle onto runway tarmac (y <= 0.1), got ${jet.pos.y}`);
  assert.equal(jet.hasLeftRunwayOnce, false, 'Landed aircraft must reset hasLeftRunwayOnce to false');
});
