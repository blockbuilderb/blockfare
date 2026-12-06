import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.js';
import { MineSystem } from '../src/world/MineSystem.js?v=173';
import { VehicleManager } from '../src/vehicles.js?v=173';
import { FortificationMethods } from '../src/player/FortificationBuilder.js?v=173';
import { BOT } from '../src/config.js?v=173';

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

console.log('Running v167 Anti-Tank Mines, Anti-Personnel Mines & Boosted Infantry AT Tests...');

test('AT_MINE ignores friendly tanks, detonates on hostile tank for 680 underbelly DMG & snaps tracks', () => {
  const scene = new THREE.Scene();
  const world = { getGroundHeightAt: () => 0, spawnDebris() {}, spawnExplosionVisual() {}, explodeAt() {} };
  const ms = new MineSystem(scene, world);
  const vm = Object.create(VehicleManager.prototype);
  vm.world = world;
  vm.scene = scene;

  const friendlyTank = {
    type: 'tank',
    name: 'M1A2 ABRAMS',
    team: 'US',
    dead: false,
    hp: 1600,
    maxHp: 1600,
    yaw: 0,
    forwardSpeed: 12,
    pos: new THREE.Vector3(10, 0, 10),
    mesh: { visible: true },
    subsystems: { tracks: 'OK', engine: 'OK', turret: 'OK', mainGun: 'OK', optics: 'OK' }
  };
  const enemyTank = {
    type: 'tank',
    name: 'T-90M PRORYV',
    team: 'RU',
    dead: false,
    hp: 1600,
    maxHp: 1600,
    yaw: 0,
    forwardSpeed: 14,
    pos: new THREE.Vector3(10, 0, 10),
    mesh: { visible: true },
    subsystems: { tracks: 'OK', engine: 'OK', turret: 'OK', mainGun: 'OK', optics: 'OK' }
  };

  const mine = ms.placeMine('AT_MINE', new THREE.Vector3(10, 0, 10), 'US', null, 'C');
  mine.armTimer = 0;

  // Friendly tank safely drives over US AT mine
  vm.vehicles = [friendlyTank];
  assert.equal(ms.update(0.1, vm, { bots: [] }, null), 0);
  assert.equal(friendlyTank.hp, 1600);
  assert.equal(ms.mines.length, 1);

  // Hostile RU tank drives over US AT mine -> 680 underbelly DMG + tracks BROKEN + fuel leak!
  vm.vehicles = [enemyTank];
  assert.equal(ms.update(0.1, vm, { bots: [] }, null), 1);
  assert.ok(enemyTank.hp <= 1000, `AT mine should deal heavy underbelly DMG (hp=${enemyTank.hp})`);
  assert.equal(enemyTank.subsystems.tracks, 'BROKEN', 'AT mine should snap tank tracks immediately');
  assert.equal(enemyTank.subsystems.engine, 'FUEL_LEAK', 'AT mine should damage tank engine');
  assert.equal(ms.mines.length, 0);
  ms.dispose();
});

test('AP_MINE detonates on hostile infantry and explosions clear mines via detonateMinesInRadius()', () => {
  const scene = new THREE.Scene();
  const world = { getGroundHeightAt: () => 0, spawnDebris() {}, spawnExplosionVisual() {} };
  const ms = new MineSystem(scene, world);

  const ap1 = ms.placeMine('AP_MINE', new THREE.Vector3(0, 0, 0), 'US', null, 'A');
  ap1.armTimer = 0;
  let dmgApplied = 0;
  const enemyBot = {
    team: 'RU',
    dead: false,
    downed: false,
    pos: new THREE.Vector3(1.0, 0, 0.5)
  };
  const bm = {
    bots: [enemyBot],
    damageBot(_b, dmg) { dmgApplied += dmg; }
  };
  assert.equal(ms.update(0.1, { vehicles: [] }, bm, null), 1);
  assert.equal(dmgApplied, 145, 'AP mine should deal 145 shrapnel damage to hostile infantry');

  // Counterplay: explosion clears planted enemy mines
  ms.placeMine('AT_MINE', new THREE.Vector3(50, 0, 50), 'RU', null, 'D');
  ms.placeMine('AP_MINE', new THREE.Vector3(52, 0, 50), 'RU', null, 'D');
  const cleared = ms.detonateMinesInRadius(new THREE.Vector3(51, 0, 50), 5.0);
  assert.equal(cleared, 2, 'explosives should clear enemy minefields');
  assert.equal(ms.mines.length, 0);
  ms.dispose();
});

test('Player placeDeployableMine() plants AT & AP mines on foot and Engineer RPG capacity is boosted to 4', () => {
  assert.ok(BOT.RPG_ROCKETS_PER_SPAWN >= 4, 'infantry AT RPG rockets per spawn should be boosted to >=4');
  const ms = new MineSystem(null, { getGroundHeightAt: () => 0 });
  const mockPlayer = Object.create(FortificationMethods);
  mockPlayer.team = 'US';
  mockPlayer.role = 'engineer';
  mockPlayer.dead = false;
  mockPlayer.downed = false;
  mockPlayer.activeVehicle = null;
  mockPlayer.pos = new THREE.Vector3(0, 0, 0);
  mockPlayer.yaw = 0;
  mockPlayer.world = { era: 'modern', mineSystem: ms };
  mockPlayer.onAwardXp = () => {};

  const m1 = mockPlayer.placeDeployableMine('AT_MINE');
  const m2 = mockPlayer.placeDeployableMine('AP_MINE');
  assert.equal(m1?.type, 'AT_MINE');
  assert.equal(m2?.type, 'AP_MINE');
  assert.equal(mockPlayer.atMinesLeft, 4);
  assert.equal(mockPlayer.apMinesLeft, 3);
  assert.equal(ms.mines.length, 2);
});

console.log(`\nSummary: ${passed} passed, ${failed} failed.`);
if (failed > 0) process.exit(1);
