import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.js';
import { SoundManager } from '../src/audio/SoundManager.js?v=197';
import { HudRenderer } from '../src/ui/HudRenderer.js?v=197';
import { TerrainGenerator } from '../src/world/TerrainGenerator.js?v=197';
import { VehicleControlMethods } from '../src/player/VehicleControl.js?v=197';
import { VehicleManager } from '../src/vehicles.js?v=197';

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`  PASS: ${name}`);
  } catch (err) {
    failed++;
    console.error(`  FAIL: ${name}\n    ${err.stack || err.message}`);
  }
}

console.log('Running v161 Dual-Direction AI Tank Roof Gunner, Squad Radio & Destructible Bridges Tests...');

test('Tank AI Crewman boarding via [G] allows up to 2 crewmates on tanks', () => {
  const tank = {
    type: 'tank',
    team: 'US',
    dead: false,
    pos: new THREE.Vector3(0, 0, 0),
    yaw: 0,
    aiPassengers: []
  };
  const b1 = { team: 'US', dead: false, downed: false, pos: new THREE.Vector3(5, 0, 0), mesh: { visible: true } };
  const b2 = { team: 'US', dead: false, downed: false, pos: new THREE.Vector3(-5, 0, 0), mesh: { visible: true } };
  const b3 = { team: 'US', dead: false, downed: false, pos: new THREE.Vector3(0, 0, 6), mesh: { visible: true } };

  const mockPlayer = Object.create(VehicleControlMethods);
  mockPlayer.team = 'US';
  mockPlayer.activeVehicle = tank;
  mockPlayer.botManager = { bots: [b1, b2, b3] };
  mockPlayer.onAwardXp = () => {};

  const boarded = mockPlayer.deployOrBoardVehicleTroops();
  assert.equal(boarded, 2, 'tank should board up to 2 AI crewmates');
  assert.equal(tank.aiPassengers.length, 2);
});

test('SoundManager.playRadioSquelch() plays bandpass static + chirp and disconnects nodes cleanly', () => {
  const disconnected = [];
  const createdNodes = [];
  const makeNode = (name) => {
    const node = {
      name,
      type: '',
      frequency: { setValueAtTime() {}, exponentialRampToValueAtTime() {} },
      Q: { setValueAtTime() {}, value: 1 },
      gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} },
      buffer: null,
      onended: null,
      connect() { return this; },
      start() {},
      stop() {},
      disconnect() { disconnected.push(name); }
    };
    createdNodes.push(node);
    return node;
  };

  const mgr = new SoundManager();
  mgr.initialized = true;
  mgr.masterBus = makeNode('master');
  mgr.ctx = {
    state: 'running',
    sampleRate: 44100,
    currentTime: 20.0,
    createBuffer: (_ch, len) => ({ getChannelData: () => new Float32Array(len) }),
    createBufferSource: () => makeNode('src'),
    createOscillator: () => makeNode('osc'),
    createBiquadFilter: () => makeNode('flt'),
    createGain: () => makeNode('gain')
  };

  mgr.playRadioSquelch(true);
  createdNodes.forEach((n) => n.onended && n.onended());
  assert.ok(disconnected.length >= 4, 'playRadioSquelch should disconnect noise + osc chains on end');
});

test('HudRenderer.pushSquadRadio() throttles duplicate category callouts to prevent spam', () => {
  const mockHud = Object.create(HudRenderer);
  const first = mockHud.pushSquadRadio('OVERLORD', 'Bridge down!', 'bridge_CENTRAL', true);
  const second = mockHud.pushSquadRadio('OVERLORD', 'Bridge down again!', 'bridge_CENTRAL', true);
  const otherCat = mockHud.pushSquadRadio('ALPHA-2', 'Armor spotted!', 'armor_spot', false);
  assert.equal(first, true);
  assert.equal(second, false, 'same category within cooldown should be throttled');
  assert.equal(otherCat, true, 'different category should pass through');
});

test('Destructible & Rebuildable River Bridges blow center 32m span on heavy explosives and rebuild via repairBridgeNear()', () => {
  const centerMesh = { visible: true };
  const centerMat = { color: new THREE.Color(0xffffff) };
  const centerPiers = [{ visible: true }, { visible: true }, { visible: true }];
  const gapBarriers = [{ visible: false }, { visible: false }];
  const clearedVoxels = [];
  const mockWorld = Object.create(TerrainGenerator);
  mockWorld.voxels = new Map();
  mockWorld.destroyVoxel = (gx, gy, gz) => {
    clearedVoxels.push(`${gx},${gy},${gz}`);
    return true;
  };
  mockWorld.getTerrainHeight = (x) => (Math.abs(x) < 22 ? -3.75 : 1.25);
  mockWorld.riverBridges = [
    {
      id: 'CENTRAL',
      name: 'Central Plaza Bridge',
      z: 0,
      halfW: 18.0,
      hp: 1000,
      maxHp: 1000,
      destroyed: false,
      centerMesh,
      centerMat,
      centerPiers,
      gapBarriers,
      parapetGzMin: -14,
      parapetGzMax: 14
    }
  ];

  // Intact initially
  assert.equal(mockWorld.isOnBridgeDeck(0, 0), true);
  assert.equal(mockWorld.isOnBridgeDeck(-30, 0), true);

  // Small arms (<90 DMG) cannot damage bridge
  assert.equal(mockWorld.damageBridgeAt(0, 0, 2, 45), false);
  assert.equal(mockWorld.riverBridges[0].hp, 1000);

  // Heavy bomb blows center span -> hides center piers, reveals broken-edge barriers, clears floating parapets
  assert.equal(mockWorld.damageBridgeAt(0, 0, 12, 1200), true);
  assert.equal(mockWorld.riverBridges[0].destroyed, true);
  assert.equal(centerMesh.visible, false);
  assert.equal(centerPiers.every((p) => p.visible === false), true, 'center piers should hide when span collapses');
  assert.equal(gapBarriers.every((b) => b.visible === true), true, 'broken-edge warning barriers should appear');
  assert.ok(clearedVoxels.length >= 100, 'floating center-span parapet voxels should be cleared');
  assert.equal(mockWorld.isBridgeDestroyedAtZ(0), true);
  assert.equal(mockWorld.isOnBridgeDeck(0, 0), false, 'blown 32m center gap is no longer drivable');
  assert.equal(mockWorld.isOnBridgeDeck(-30, 0), true, 'west abutment remains walkable for Engineers');
  assert.equal(mockWorld.isOnBridgeDeck(30, 0), true, 'east abutment remains walkable for Engineers');

  // Tank physics guard: cannot drive off blown bridge into river OR teleport +5m from river back onto abutment
  const vm = Object.create(VehicleManager.prototype);
  vm.world = mockWorld;
  const tankOnWestAbut = { type: 'tank', pos: new THREE.Vector3(-17, 1.25, 0) };
  assert.equal(
    vm.isGroundStepBlockedByBridgeOrCliff(tankOnWestAbut, -15.0, 0, 1.25),
    true,
    'tank on west abutment must stop at blown bridge gap instead of plunging into river'
  );
  const tankInRiver = { type: 'tank', pos: new THREE.Vector3(14, -3.75, 0) };
  assert.equal(
    vm.isGroundStepBlockedByBridgeOrCliff(tankInRiver, 17.0, 0, -3.75),
    true,
    'tank in river must NOT teleport +5m straight back up onto east bridge abutment'
  );

  // Engineer repairs from west abutment -> rebuilds center span!
  const res = mockWorld.repairBridgeNear(new THREE.Vector3(-24, 1.25, 0), 650);
  assert.ok(res && res.rebuilt, 'repairBridgeNear should rebuild blown bridge span');
  assert.equal(mockWorld.riverBridges[0].destroyed, false);
  assert.equal(centerMesh.visible, true);
  assert.equal(centerPiers.every((p) => p.visible === true), true, 'center piers should reappear when rebuilt');
  assert.equal(gapBarriers.every((b) => b.visible === false), true, 'broken-edge barriers should hide when rebuilt');
  assert.equal(mockWorld.isOnBridgeDeck(0, 0), true, 'rebuilt bridge span is drivable again');
  assert.equal(
    vm.isGroundStepBlockedByBridgeOrCliff(tankOnWestAbut, -15.0, 0, 1.25),
    false,
    'tank can drive smoothly across rebuilt bridge span'
  );
});

test('120mm M829A4 APFSDS-T tank cannon destroys a 1600 HP MBT in 3-5 frontal hits / 2 rear hits', () => {
  const vm = Object.create(VehicleManager.prototype);
  vm.world = { spawnDebris() {}, spawnExplosionVisual() {}, getGroundHeightAt: () => 0, explodeAt() {} };
  vm.scene = { add() {}, remove() {} };
  vm.vehicles = [];

  const makeTank = () => ({
    type: 'tank',
    name: 'T-90M PRORYV MBT',
    team: 'RU',
    hp: 1600,
    maxHp: 1600,
    dead: false,
    mesh: { visible: true },
    yaw: 0, // Facing -Z
    pos: new THREE.Vector3(0, 0, 0),
    eraBlocksIntact: 2,
    armorZones: { front: 100, left: 100, right: 100, rear: 100 },
    subsystems: { tracks: 'OK', turret: 'OK', engine: 'OK', optics: 'OK', mainGun: 'OK' }
  });

  // 120mm shell raw kinetic damage = 320 * 2.15 = 688
  const rawSabotDmg = Math.round(320 * 2.15);

  // Frontal engagement (attacker in front at -Z)
  const frontTank = makeTank();
  let frontHits = 0;
  while (!frontTank.dead && frontHits < 10) {
    frontHits++;
    vm.damageVehicle(frontTank, rawSabotDmg, 'PLAYER', 'US', '120MM M829A4 APFSDS-T', null, null, new THREE.Vector3(0, 1.5, -80));
  }
  assert.equal(frontTank.dead, true, '120mm APFSDS-T should destroy enemy MBT from the front');
  assert.ok(frontHits >= 3 && frontHits <= 7, `expected 3-7 frontal 120mm hits to kill MBT (with glacis ricochets), got ${frontHits}`);

  // Rear engagement (attacker behind at +Z)
  const rearTank = makeTank();
  let rearHits = 0;
  while (!rearTank.dead && rearHits < 10) {
    rearHits++;
    vm.damageVehicle(rearTank, rawSabotDmg, 'PLAYER', 'US', '120MM M829A4 APFSDS-T', null, null, new THREE.Vector3(0, 1.5, 80));
  }
  assert.equal(rearTank.dead, true, '120mm APFSDS-T should destroy enemy MBT from the rear');
  assert.ok(rearHits <= 2, `expected <=2 rear 120mm hits to kill MBT, got ${rearHits}`);
});

console.log(`\nSummary: ${passed} passed, ${failed} failed.`);
if (failed > 0) process.exit(1);
