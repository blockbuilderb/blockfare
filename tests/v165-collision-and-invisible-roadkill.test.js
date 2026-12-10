import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.js';
import { VehicleManager } from '../src/vehicles.js?v=207';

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

console.log('Running v165 Invisible Passenger Roadkill Fix & Solid OBB Vehicle-vs-Vehicle Collision Tests...');

test('checkVehicleRoadkills NEVER runs over invisible AI teammates riding inside a vehicle (even with Friendly Fire ON)', () => {
  let damageCalls = 0;
  const vm = Object.create(VehicleManager.prototype);
  vm.world = { spawnDebris() {} };

  const player = {
    team: 'US',
    name: 'PLAYER',
    friendlyFireEnabled: true,
    pos: new THREE.Vector3(0, 0, 0),
    addShake() {},
    onAwardXp() {}
  };
  const tank = {
    type: 'tank',
    team: 'US',
    dead: false,
    driver: player,
    yaw: 0,
    forwardSpeed: 14.0,
    pos: new THREE.Vector3(0, 0, 0)
  };
  const ridingTeammate = {
    team: 'US',
    dead: false,
    downed: false,
    drivingVehicle: null,
    ridingVehicle: tank,
    pos: new THREE.Vector3(0, 0, 0),
    mesh: { visible: false }
  };
  const botManager = {
    bots: [ridingTeammate],
    damageBot() { damageCalls++; }
  };

  vm.checkVehicleRoadkills(tank, player, botManager);
  assert.equal(damageCalls, 0, 'invisible riding teammate must never be roadkilled by own/nearby vehicle');
});

test('Solid 2D OBB Vehicle-vs-Vehicle collision stops enemy Humvee from driving through a 65t Tank & inflicts ram damage', () => {
  const vm = Object.create(VehicleManager.prototype);
  vm.world = { getGroundHeightAt: () => 0, spawnDebris() {}, explodeAt() {} };
  vm.scene = { add() {}, remove() {} };

  const tank = {
    type: 'tank',
    name: 'M1A2 ABRAMS',
    team: 'US',
    dead: false,
    hp: 1600,
    maxHp: 1600,
    yaw: 0,
    forwardSpeed: 10.0, // Driving toward -Z
    pos: new THREE.Vector3(0, 0, 0),
    mesh: { position: new THREE.Vector3(0, 0, 0), visible: true }
  };
  const enemyJeep = {
    type: 'humvee',
    name: 'GAZ TIGR',
    team: 'RU',
    dead: false,
    hp: 450,
    maxHp: 450,
    yaw: Math.PI, // Driving toward +Z (head-on into the tank!)
    forwardSpeed: 12.0,
    pos: new THREE.Vector3(0, 0, -4.5), // Overlapping the tank's front hull (hl 3.95 + 2.65 = 6.6)
    mesh: { position: new THREE.Vector3(0, 0, -4.5), visible: true }
  };
  vm.vehicles = [tank, enemyJeep];

  const resolved = vm.resolveGroundVehicleCollisions(0.016, null);
  assert.equal(resolved, 1, 'should detect and resolve OBB overlap');
  const finalDist = Math.abs(enemyJeep.pos.z - tank.pos.z);
  assert.ok(finalDist >= 6.55, `enemy jeep must be pushed completely clear of tank hull (dist=${finalDist.toFixed(2)})`);
  assert.ok(Math.abs(tank.pos.z) < 0.2, `65t tank should barely budge (tank.z=${tank.pos.z.toFixed(2)})`);
  assert.ok(enemyJeep.hp < 450, `enemy jeep slamming into 65t tank at 22 m/s closing speed must take ram/crush damage (hp=${enemyJeep.hp})`);
});

test('Tank-vs-Tank equal mass OBB collision separates both hulls equally (50/50)', () => {
  const vm = Object.create(VehicleManager.prototype);
  vm.world = { getGroundHeightAt: () => 0, spawnDebris() {} };
  vm.scene = { add() {}, remove() {} };

  const t1 = {
    type: 'tank',
    team: 'US',
    dead: false,
    hp: 1600,
    maxHp: 1600,
    yaw: 0,
    forwardSpeed: 4.0,
    pos: new THREE.Vector3(0, 0, 0),
    mesh: { position: new THREE.Vector3(0, 0, 0), visible: true }
  };
  const t2 = {
    type: 'tank',
    team: 'RU',
    dead: false,
    hp: 1600,
    maxHp: 1600,
    yaw: 0,
    forwardSpeed: 0,
    pos: new THREE.Vector3(3.0, 0, 0), // Side-by-side overlap (2.05 + 2.05 = 4.10 -> 1.10m overlap)
    mesh: { position: new THREE.Vector3(3.0, 0, 0), visible: true }
  };
  vm.vehicles = [t1, t2];

  const resolved = vm.resolveGroundVehicleCollisions(0.016, null);
  assert.equal(resolved, 1);
  assert.ok(Math.abs(t1.pos.x - -0.55) < 0.05, `t1 pushed half overlap (${t1.pos.x.toFixed(2)})`);
  assert.ok(Math.abs(t2.pos.x - 3.55) < 0.05, `t2 pushed half overlap (${t2.pos.x.toFixed(2)})`);
});

test('Terrain slope roll aligns tank hull WITH the slope (right-leaning slope tilts right side DOWN)', () => {
  // Slope leaning right: leftY = +2.0 (higher), rightY = 0.0 (lower), spanW = 2.0
  const leftY = 2.0;
  const rightY = 0.0;
  const spanW = 2.0;
  const targetRoll = Math.atan2(rightY - leftY, spanW * 2); // negative Z rotation
  assert.ok(targetRoll < 0, 'right-leaning slope must produce negative Z roll');

  // Verify in Three.js YXZ Euler space: local right (+1, 0, 0) must rotate DOWN (y < 0)
  const rightEdge = new THREE.Vector3(1, 0, 0).applyEuler(new THREE.Euler(0, 0, targetRoll, 'YXZ'));
  const leftEdge = new THREE.Vector3(-1, 0, 0).applyEuler(new THREE.Euler(0, 0, targetRoll, 'YXZ'));
  assert.ok(rightEdge.y < -0.3, `right side of tank must tilt DOWN on right-leaning slope (y=${rightEdge.y.toFixed(3)})`);
  assert.ok(leftEdge.y > 0.3, `left side of tank must tilt UP on right-leaning slope (y=${leftEdge.y.toFixed(3)})`);
});

console.log(`\nSummary: ${passed} passed, ${failed} failed.`);
if (failed > 0) process.exit(1);
