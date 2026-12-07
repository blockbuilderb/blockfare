import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from '../vendor/three.module.js';
import { MineSystem } from '../src/world/MineSystem.js?v=181';
import { CombatMethods } from '../src/player/PlayerCombat.js?v=181';
import { CommanderMethods } from '../src/player/CommanderAbilities.js?v=181';
import { VehicleManager } from '../src/vehicles.js?v=181';
import { VEHICLE_UPGRADE_CATALOG } from '../src/player/GunsmithState.js?v=181';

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

console.log('Running v179 Nose Pipper Exit, Engineer Mine Defusal, AI Crew, Infantry Transports, In-Tank Orders & Smart AI Lights Tests...');

test('1. Plane NOSE GUN / Tank GUN BORE pipper hides cleanly when exiting vehicle', () => {
  const hudSrc = fs.readFileSync(
    path.resolve('e:/Users/shoe/ATG_Projects/blockfare/src/ui/HudRenderer.js'),
    'utf8'
  );
  assert.ok(
    hudSrc.includes('this.updateAircraftNoseBoresightPipper?.(\n      activeVeh && !activeVeh.isSecretOmegaFlyer ? activeVeh : null\n    );') ||
      hudSrc.includes('activeVeh && !activeVeh.isSecretOmegaFlyer ? activeVeh : null'),
    'HudRenderer must sync/hide nose pipper on every HUD frame including on-foot'
  );
});

test('2. Engineers can safely defuse nearest enemy mine via MineSystem.defuseNearestMine', () => {
  const world = { getGroundHeightAt: () => 1.0, spawnDebris: () => {} };
  const scene = { add: () => {}, remove: () => {} };
  const ms = new MineSystem(scene, world);
  ms.placeMine('AT_MINE', new THREE.Vector3(10, 1, 10), 'RU', null);
  ms.placeMine('AP_MINE', new THREE.Vector3(11, 1, 10), 'US', null);
  assert.equal(ms.mines.length, 2);

  // US Engineer defuses: should prioritize the hostile RU AT_MINE first!
  const defused = ms.defuseNearestMine(new THREE.Vector3(10.5, 1, 10), 4.2, 'US');
  assert.ok(defused && defused.team === 'RU' && defused.type === 'AT_MINE', 'should prioritize hostile mine');
  assert.equal(ms.mines.length, 1);
});

test('3. Vehicles embark AI crew/riders who spot & mark nearby hostiles', () => {
  const vm = Object.create(VehicleManager.prototype);
  const tank = { type: 'tank', team: 'US', dead: false, pos: new THREE.Vector3(0, 0, 0), driver: { name: 'P1' }, aiPassengers: [] };
  const ally1 = { team: 'US', dead: false, downed: false, pos: new THREE.Vector3(8, 0, 4), mesh: { visible: true } };
  const ally2 = { team: 'US', dead: false, downed: false, pos: new THREE.Vector3(12, 0, -5), mesh: { visible: true } };
  const enemy = { team: 'RU', dead: false, downed: false, role: 'ENGINEER', pos: new THREE.Vector3(45, 0, 0), spottedTimer: 0 };
  vm.vehicles = [tank];
  const botManager = { bots: [ally1, ally2, enemy] };

  const added = vm.populateVehicleAiCrew(tank, botManager, tank.driver);
  assert.equal(added, 2, 'tank should embark 2 nearby friendly AI crew');
  assert.equal(tank.aiPassengers.length, 2);
  assert.equal(ally1.ridingVehicle, tank);

  vm.stepVehicleAiCrewAndSpotters(1.0, botManager, tank.driver);
  assert.ok(enemy.spottedTimer >= 6.5, 'AI crew spotters should mark nearby enemy infantry');
});

test('4. Ground transports (APC/Humvee) open to regular infantry while helicopters remain Pilot-only', () => {
  const vcSrc = fs.readFileSync(
    path.resolve('e:/Users/shoe/ATG_Projects/blockfare/src/player/VehicleControl.js'),
    'utf8'
  );
  assert.ok(
    vcSrc.includes('if (strictDoctrine && this.role !== \'pilot\')'),
    'All aircraft including transport helicopters must require pilot role under strict doctrine'
  );
  assert.ok(
    vcSrc.includes("(nearVehicle.type === 'tank' || nearVehicle.type === 'aa')"),
    'Only heavy tanks & AA require armor crew; APC/Humvee transports are open to all infantry'
  );
});

test('5. Commo Rose FOLLOW ME and HOLD THIS POSITION work inside a tank and rally nearby infantry', () => {
  const p = Object.create(CommanderMethods);
  p.team = 'US';
  p.pos = new THREE.Vector3(0, 0, 0);
  p.activeVehicle = { type: 'tank', isAircraft: false };
  p.commoRoseCooldown = 0;
  const b1 = { team: 'US', dead: false, downed: false, pos: new THREE.Vector3(15, 0, 10), playerOrderPos: new THREE.Vector3() };
  const b2 = { team: 'US', dead: false, downed: false, pos: new THREE.Vector3(20, 0, -8), playerOrderPos: new THREE.Vector3() };
  p.botManager = { bots: [b1, b2] };
  let ack = '';
  p.onAwardXp = (_xp, msg) => { ack = msg; };

  p.sendCommoCommand('follow_me');
  assert.equal(b1.playerOrderMode, 'FOLLOW');
  assert.equal(b2.playerOrderMode, 'FOLLOW');
  assert.ok(ack.includes('ESCORTING YOUR TANK'), `expected tank escort ack, got ${ack}`);

  p.commoRoseCooldown = 0;
  p.sendCommoCommand('hold_position');
  assert.equal(b1.playerOrderMode, 'DEFEND');
  assert.equal(b2.playerOrderMode, 'DEFEND');
});

test('6. Smart AI Flashlights turn OFF outdoors in bright daylight and ON at night, indoors, or CQB', () => {
  const p = Object.create(CombatMethods);
  p.team = 'US';
  p.dead = false;
  p.pos = new THREE.Vector3(0, 0, 0);
  p.world = { timeOfDay: 'day', weather: 'clear', getVoxel: () => 0 };

  const farBot = { team: 'RU', dead: false, downed: false, hasQuadSunFlashlight: true, pos: new THREE.Vector3(80, 0, 0) };
  assert.equal(p.shouldBotUseFlashlight(farBot), false, 'daytime outdoor bot far from enemies should turn flashlight OFF');

  // Nighttime -> ON
  p.world.timeOfDay = 'night';
  assert.equal(p.shouldBotUseFlashlight(farBot), true, 'nighttime bot should turn flashlight ON');

  // Daytime + indoors (ceiling voxel) -> ON
  p.world.timeOfDay = 'day';
  p.world.getVoxel = (_x, y, _z) => (y === 4 ? 1 : 0);
  assert.equal(p.shouldBotUseFlashlight(farBot), true, 'indoor bot under roof should turn flashlight ON');

  // Daytime + outdoors + CQB enemy within 32m -> ON
  p.world.getVoxel = () => 0;
  const closeBot = { team: 'RU', dead: false, downed: false, hasQuadSunFlashlight: true, pos: new THREE.Vector3(20, 0, 0) };
  assert.equal(p.shouldBotUseFlashlight(closeBot), true, 'CQB bot within 32m should snap flashlight ON');
});

test('7. Tank Mine Plow / Rollers sweeps hostile AT mines harmlessly without damaging tracks or hull', () => {
  const scene = { add: () => {}, remove: () => {} };
  const world = { getGroundHeightAt: () => 1.0, spawnDebris: () => {} };
  const ms = new MineSystem(scene, world);
  const mine = ms.placeMine('AT_MINE', new THREE.Vector3(10, 1, 10), 'RU', null);
  mine.armTimer = 0;

  let damaged = false;
  const tank = {
    type: 'tank',
    team: 'US',
    dead: false,
    hasMinePlow: true,
    pos: new THREE.Vector3(10.5, 1, 10.2),
    subsystems: { tracks: 'OK', engine: 'OK' }
  };
  const vm = {
    vehicles: [tank],
    damageVehicle: () => { damaged = true; }
  };
  ms.update(0.1, vm, { bots: [] }, null);
  assert.equal(ms.mines.length, 0, 'mine plow should sweep & remove enemy AT mine');
  assert.equal(damaged, false, 'mine plow must prevent mine damage to tank');
  assert.equal(tank.subsystems.tracks, 'OK', 'mine plow must keep tank tracks intact');
});

test('8. Transport Turret Swaps (Mk19 AGL, M134 Minigun, TOW ATGM) + Tank Loader 2nd Roof MG AI Gunner', () => {
  const turrets = VEHICLE_UPGRADE_CATALOG.transportTurret;
  assert.ok(Array.isArray(turrets) && turrets.length >= 4, 'transportTurret catalog should expose 4 turret options');
  assert.ok(turrets.some((t) => t.id === 'mk19_agl'), 'Mk19 40mm AGL must be available');
  assert.ok(turrets.some((t) => t.id === 'm134_minigun'), 'M134 Minigun must be available');
  assert.ok(turrets.some((t) => t.id === 'tow_atgm'), 'TOW ATGM must be available');

  const vm = Object.create(VehicleManager.prototype);
  vm.world = { spawnTracer: () => {}, spawnExplosionVisual: () => {} };
  const tank = {
    type: 'tank',
    team: 'US',
    dead: false,
    hasLoaderPintleMg: false,
    pos: new THREE.Vector3(0, 0, 0),
    driver: { name: 'P1' },
    aiPassengers: [{ name: 'Cmdr', dead: false, ridingVehicle: null }, { name: 'Loader', dead: false, ridingVehicle: null }]
  };
  tank.aiPassengers[0].ridingVehicle = tank;
  tank.aiPassengers[1].ridingVehicle = tank;
  const enemy = { team: 'RU', dead: false, downed: false, pos: new THREE.Vector3(30, 0, 0), spottedTimer: 0 };
  let lastWeaponLabel = '';
  let totalDmg = 0;
  const botManager = {
    bots: [enemy],
    damageBot: (_b, dmg, _att, _team, label) => {
      totalDmg += dmg;
      lastWeaponLabel = label;
    }
  };
  vm.vehicles = [tank];
  // Stock tank without optional Loader Pintle MG attachment should NOT fire the 2nd MG
  vm.stepVehicleAiCrewAndSpotters(1.0, botManager, tank.driver);
  assert.equal(totalDmg, 0, 'Stock tank without optional loader_pintle_mg must not fire Loader 2nd MG');

  // With optional loader_pintle_mg equipped, 2nd AI crewman fires Loader 7.62mm Pintle MG
  assert.ok(
    VEHICLE_UPGRADE_CATALOG.armorWeaponMod.some((m) => m.id === 'loader_pintle_mg' && m.hasLoaderPintleMg),
    'loader_pintle_mg must be an optional purchasable attachment in armorWeaponMod'
  );
  tank.hasLoaderPintleMg = true;
  vm.stepVehicleAiCrewAndSpotters(1.0, botManager, tank.driver);
  assert.ok(totalDmg > 0, 'Tank with optional loader_pintle_mg should fire Loader 7.62mm Pintle MG at close enemy');
  assert.ok(lastWeaponLabel.includes('LOADER 7.62MM'), `expected Loader Pintle MG label, got ${lastWeaponLabel}`);
});

console.log(`\nSummary: ${passed} passed, ${failed} failed.`);
if (failed > 0) process.exit(1);
