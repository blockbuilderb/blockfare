import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from '../vendor/three.module.js';
import { MineSystem } from '../src/world/MineSystem.js?v=210';
import { CombatMethods } from '../src/player/PlayerCombat.js?v=210';
import { PlayerController } from '../src/player/PlayerController.js?v=210';
import { CommanderMethods } from '../src/player/CommanderAbilities.js?v=210';
import { VehicleManager } from '../src/vehicles.js?v=210';
import { VEHICLE_UPGRADE_CATALOG } from '../src/player/GunsmithState.js?v=210';
import { VehicleControlMethods } from '../src/player/VehicleControl.js?v=210';
import { applyMovingVehicleAvoidance, stepTacticalThreatResponse } from '../src/bots/BotAI.js?v=210';
import { evaluateRescueScoreUtility } from '../src/bots/MedicAI.js?v=210';
import { createVehicleMesh } from '../src/models/vehicle-model.js?v=210';
import { getMapDefinition } from '../src/maps/index.js?v=210';
import { createWeaponViewModel } from '../src/models/weapon-model.js?v=210';
import { parseGlbBuffer } from '../src/models/gltf-asset-loader.js?v=210';
import { WEAPON_DEFS } from '../src/weapons.js?v=210';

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
    vcSrc.includes("if (strictDoctrine && this.role !== 'pilot' && !isActiveAirliftRide)"),
    'Non-ride aircraft must require pilot role under strict doctrine while called Airlift Ride helicopters allow passenger boarding'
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

test('9. CoD-style Fallen Soldier Weapon Swap + Warzone Auto/Spare Armor Plate Pickup', () => {
  const p = Object.create(CombatMethods);
  p.team = 'US';
  p.dead = false;
  p.downed = false;
  p.activeVehicle = null;
  p.maxArmor = 100;
  p.armor = 100;
  p.spareArmorPlates = 0;
  p.slots = [{ def: { id: 'm4a1', name: 'M4A1', shortName: 'M4A1' } }];
  let swappedTo = null;
  p.swapFieldWeapon = (id) => {
    swappedTo = id;
    p.slots[0] = { def: { id, name: id.toUpperCase(), shortName: id.toUpperCase() } };
    return true;
  };
  p.onAwardXp = () => {};

  const pack = {
    ownerName: 'FallenRU',
    cashAutoLooted: true,
    items: [
      { id: 'w1', type: 'weapon', weaponId: 'sv98', name: 'SV-98', shortName: 'SV-98', looted: false },
      { id: 'a1', type: 'armor', armorAmount: 40, looted: false }
    ]
  };
  p.world = { lootPacks: [pack] };
  p.findNearbyEnemyLootPacks = () => [pack];

  // Walking over fallen soldier with full armor pockets 1 spare armor plate!
  p.autoLootNearbyEnemyCash(4.2);
  assert.equal(p.spareArmorPlates, 1, 'walking over fallen soldier with full armor should pocket a spare plate');
  assert.equal(pack.items[1].looted, true);

  // Taking damage and pressing [Shift+F] inserts the spare armor plate (+45 Armor HP)
  p.armor = 50;
  assert.equal(p.useSpareArmorPlate(), true);
  assert.equal(p.armor, 95, 'inserting spare plate should restore +45 armor HP');
  assert.equal(p.spareArmorPlates, 0);

  // CoD-style quick weapon swap picks up SV-98 and drops previous M4A1 into pack for swap-back!
  assert.equal(p.quickSwapDroppedWeaponFromPack(pack), true);
  assert.equal(swappedTo, 'sv98');
  assert.equal(pack.items[0].weaponId, 'm4a1', 'previous gun must be left on the ground for swap-back');
  assert.equal(pack.items[0].looted, false);
});

test('10. Tank-to-Tank Tow Cable pulls disabled ally, Outside/Buddy Repair fixes allied tracks, and Heli drops use parachutes', () => {
  const vehSrc = fs.readFileSync(
    path.resolve('e:/Users/shoe/ATG_Projects/blockfare/src/vehicles.js'),
    'utf8'
  );
  assert.ok(vehSrc.includes('pax.parachuting = true;'), 'AI heli drops must parachute visibly from heli altitude');
  assert.ok(vehSrc.includes('if (heliAgl <= 42 && (nearOwnBase || nearFriendlyFob))'), 'AI heli must only pick up troops near base/friendly FOB at low altitude');

  const p = Object.create(VehicleControlMethods);
  p.team = 'US';
  p.role = 'armor';
  p.pos = new THREE.Vector3(0, 0, 0);
  p.world = { getGroundHeightAt: () => 0, spawnDebris: () => {} };
  p.scene = { add: () => {} };
  p.onAwardXp = () => {};
  p.addCash = () => {};

  const myTank = { type: 'tank', name: 'M1A2', team: 'US', dead: false, hp: 1600, maxHp: 1600, pos: new THREE.Vector3(0, 0, 0), forwardSpeed: 10 };
  const allyTank = {
    type: 'tank',
    name: 'M1A2 ALLY',
    team: 'US',
    dead: false,
    hp: 900,
    maxHp: 1600,
    pos: new THREE.Vector3(0, 0, 14),
    yaw: 0,
    subsystems: { tracks: 'BROKEN', engine: 'OK', turret: 'OK', mainGun: 'OK', optics: 'OK' }
  };
  p.activeVehicle = myTank;
  p.vehicleManager = { vehicles: [myTank, allyTank] };

  // Attach tow cable & pull disabled allied tank closer
  assert.equal(p.toggleVehicleTowCable(), true, 'should hook tow cable to disabled ally within 20m');
  assert.equal(myTank._towedVehicle, allyTank);
  const beforeZ = allyTank.pos.z;
  p.updateVehicleTowCable(myTank, 0.5);
  assert.ok(allyTank.pos.z < beforeZ - 2.0, `towed tank should be pulled toward towing tank (was ${beforeZ}, now ${allyTank.pos.z})`);

  // Detach tow cable cleanly
  assert.equal(p.toggleVehicleTowCable(), false);
  assert.equal(myTank._towedVehicle, null);

  // Outside / buddy repair restores hull HP and fixes broken tracks on allied tank
  p.pos.set(0, 0, 12);
  p.repairNearestFriendlyVehicle(2.5, 10.0, null);
  assert.ok(allyTank.hp > 900, 'allied tank HP should increase during buddy/outside repair');
  assert.equal(allyTank.subsystems.tracks, 'OK', 'broken tracks on allied tank should be repaired');
});

test('11. Infantry bots proactively sprint laterally out of the path of oncoming tanks/vehicles', () => {
  const tank = {
    type: 'tank',
    team: 'US',
    dead: false,
    pos: new THREE.Vector3(0, 0, 0),
    yaw: 0, // driving toward -Z
    forwardSpeed: 12.0
  };
  const botInPath = {
    team: 'US',
    dead: false,
    downed: false,
    isProne: true,
    pos: new THREE.Vector3(0.6, 0, -9.0),
    velX: 0,
    velZ: 0
  };
  const evaded = applyMovingVehicleAvoidance(botInPath, { vehicles: [tank] }, 0.05);
  assert.equal(evaded, true, 'bot standing in oncoming tank corridor must trigger avoidance');
  assert.equal(botInPath.isProne, false, 'bot must stand up from prone to dodge tank');
  assert.ok(botInPath.velX > 3.0, `bot should sprint laterally (+X) out of tank path (got velX=${botInPath.velX})`);

  const vcSrc = fs.readFileSync(path.resolve('e:/Users/shoe/ATG_Projects/blockfare/src/player/VehicleControl.js'), 'utf8');
  assert.ok(vcSrc.includes('v._recoilPitchVel = (v._recoilPitchVel || 0) + Math.cos(relTurYaw) * 0.46;'), 'Tank 120mm firing must kick hull suspension recoil spring');
  assert.ok(vcSrc.includes('b.flinchTimer = Math.max(b.flinchTimer || 0, 0.55);'), 'Nearby infantry must flinch/duck from 120mm muzzle blast');
});

test('12. Optional AI Tactical Training: distinct threat drills for Tanks, Aircraft, Snipers & Wounded Help Calls', () => {
  const enemyTank = { type: 'tank', team: 'RU', dead: false, pos: new THREE.Vector3(40, 0, 0), spottedTimer: 0 };
  const enemyJet = { type: 'plane', isAircraft: true, team: 'RU', dead: false, pos: new THREE.Vector3(120, 60, 0), spottedTimer: 0 };
  const alliedEng = { team: 'US', role: 'ENGINEER', rpgRocketsLeft: 2, dead: false, downed: false, pos: new THREE.Vector3(10, 0, 10) };
  const alliedMedic = { team: 'US', role: 'MEDIC', dead: false, downed: false, pos: new THREE.Vector3(12, 0, -8) };
  const rifleman = { team: 'US', role: 'ASSAULT', hp: 100, maxHp: 100, dead: false, downed: false, pos: new THREE.Vector3(0, 0, 0), velX: 0, velZ: 0 };
  const manager = { tacticalTrainingEnabled: true, bots: [rifleman, alliedEng, alliedMedic] };

  // 1) Facing enemy tank -> non-AT rifleman evades laterally, marks tank & alerts allied Engineer!
  assert.equal(stepTacticalThreatResponse(manager, rifleman, 0.1, { vehicles: [enemyTank] }, null), 'EVADE_TANK');
  assert.ok(enemyTank.spottedTimer >= 9.5, 'rifleman must spot enemy tank');
  assert.equal(alliedEng._cachedArmorTarget, enemyTank, 'rifleman must alert nearby allied Engineer');

  // 2) Hostile aircraft overhead -> infantry drops prone & takes cover!
  rifleman._tacticalDrillTimer = 0;
  assert.equal(stepTacticalThreatResponse(manager, rifleman, 0.1, { vehicles: [enemyJet] }, null), 'TAKE_COVER_AIR');
  assert.equal(rifleman.isProne, true, 'infantry must drop prone under hostile air attack');

  // 3) Wounded soldier -> calls nearest allied Medic for help!
  rifleman._tacticalDrillTimer = 0;
  rifleman.hp = 30;
  assert.equal(stepTacticalThreatResponse(manager, rifleman, 0.1, { vehicles: [] }, null), 'CALL_MEDIC_COVER');
  assert.equal(alliedMedic.healTarget, rifleman, 'wounded soldier must call nearby Medic');

  // 4) When optional toggle is OFF, tactical drills are skipped cleanly
  manager.tacticalTrainingEnabled = false;
  rifleman._tacticalDrillTimer = 0;
  assert.equal(stepTacticalThreatResponse(manager, rifleman, 0.1, { vehicles: [enemyTank] }, null), null);

  // 5) Realistic distinct US M1A2 Abrams vs RU T-90M silhouettes (ZERO arcade colored flags!)
  const usTankMesh = createVehicleMesh({ type: 'tank', team: 'US' });
  const ruTankMesh = createVehicleMesh({ type: 'tank', team: 'RU' });
  assert.equal(usTankMesh.group.getObjectByName('factionIffPennant'), undefined, 'arcade colored flags must be removed');
  assert.ok(usTankMesh.group.getObjectByName('usAbramsCipPanel'), 'US M1A2 Abrams must have NATO CIP thermal louvers');
  assert.ok(ruTankMesh.group.getObjectByName('ruShtoraIrEye'), 'RU T-90M must have twin red Shtora-1 IR dazzler eyes');
  assert.ok(ruTankMesh.group.getObjectByName('ruUnditchingLog'), 'RU T-90M must have rear timber unditching log');

  // 6) Live 3D Rail Attachments (40mm UGL & 4x Quad-Sun Flashlights)
  const vmUgl = createWeaponViewModel(WEAPON_DEFS.m4a1, 'US', { grip: 'ubgl_40mm' });
  assert.ok(vmUgl.getObjectByName('ubglTubeMesh'), '3D viewmodel with ubgl_40mm must mount 40mm launcher tube');
  const vmSun = createWeaponViewModel(WEAPON_DEFS.m4a1, 'US', { grip: 'quad_sun_flashlights' });
  assert.ok(vmSun.getObjectByName('quadSunClusterMesh'), '3D viewmodel with quad_sun_flashlights must mount 4-flashlight cluster');

  // 7) Combined-Arms AI Engineer Field Repair on Player Tank
  const eng = { team: 'US', role: 'ENGINEER', dead: false, downed: false, pos: new THREE.Vector3(2, 0, 0), _tacticalDrillTimer: 0 };
  const dmgTank = { type: 'tank', team: 'US', dead: false, hp: 900, maxHp: 1600, pos: new THREE.Vector3(0, 0, 0), subsystems: { tracks: 'BROKEN', engine: 'OK', turret: 'OK' } };
  assert.equal(stepTacticalThreatResponse({ tacticalTrainingEnabled: true, bots: [eng] }, eng, 0.1, { vehicles: [dmgTank] }, null), 'AI_ENG_REPAIR_TANK');
  assert.equal(dmgTank.subsystems.tracks, 'OK', 'AI Engineer should repair broken tracks on friendly tank');

  // 8) Nuketown-Style Blocktown CQB Arena (urban_docks): infantry-only, 1 center hill, 18v18, no 5 FOBs!
  const docksMap = getMapDefinition('urban_docks');
  assert.equal(docksMap.id, 'urban_docks');
  assert.equal(docksMap.era, 'modern');
  assert.equal(docksMap.isInfantryCqb, true, 'Blocktown CQB must be infantry-only');
  assert.equal(docksMap.flags.length, 1, 'Blocktown CQB should have 1 center point instead of 5 spread-out FOBs');
  assert.equal(docksMap.maxBotsPerTeam, 18, 'Blocktown CQB should cap bots to 18v18 for tight arena gunfights');
  assert.ok(docksMap.buildings.length >= 4 && docksMap.shippingContainers.length >= 6, 'Blocktown CQB must have opposing 2-story houses and center buses');
});

test('v196 CoD CQB Snappy Arcade Mode activates ONLY on urban_docks (0% mouse inertia + 1.5s respawn)', () => {
  const cqbPlayer = Object.create(PlayerController.prototype);
  cqbPlayer.world = { mapId: 'urban_docks', mapDef: { id: 'urban_docks', isInfantryCqb: true } };
  cqbPlayer.camera = { fov: 88 };
  cqbPlayer.dead = false;
  cqbPlayer.yaw = 0;
  cqbPlayer.pitch = 0;
  cqbPlayer.swayX = 0;
  cqbPlayer.swayY = 0;
  cqbPlayer.respawnDelay = 10;
  cqbPlayer.clearDeathCamVisuals = () => {};
  cqbPlayer.resetDeathCamFov = () => {};

  assert.equal(cqbPlayer.isCqbArcadeMode(), true, 'urban_docks enables CoD CQB arcade feel');
  cqbPlayer.applyLookDelta(40, 10, false, false);
  assert.equal(cqbPlayer._pendingLookYaw, 0, 'CQB arcade mode uses 0% mouse look inertia (raw 1:1 flick)');
  assert.equal(cqbPlayer._pendingLookPitch, 0, 'CQB arcade mode uses 0% pitch look inertia');
  assert.ok(cqbPlayer.yaw < 0, 'yaw applies immediately on raw flick');

  cqbPlayer.finalizeDeath();
  assert.equal(cqbPlayer.respawnTimer, 1.5, 'CQB arcade mode uses fast 1.5s Nuketown respawn');

  // Verify large Conquest map keeps tactical milsim feel untouched!
  const conqPlayer = Object.create(PlayerController.prototype);
  conqPlayer.world = { mapId: 'frugis_river', mapDef: { id: 'frugis_river', isInfantryCqb: false } };
  conqPlayer.camera = { fov: 75 };
  conqPlayer.dead = false;
  conqPlayer.yaw = 0;
  conqPlayer.pitch = 0;
  conqPlayer.swayX = 0;
  conqPlayer.swayY = 0;
  conqPlayer.respawnDelay = 10;
  conqPlayer.clearDeathCamVisuals = () => {};
  conqPlayer.resetDeathCamFov = () => {};

  assert.equal(conqPlayer.isCqbArcadeMode(), false, 'Conquest map keeps tactical medical/respawn rules');
  conqPlayer.applyLookDelta(40, 10, false, false);
  assert.equal(conqPlayer._pendingLookYaw, 0, 'v199 promotes 0% hipfire mouse inertia to ALL maps');
  conqPlayer.finalizeDeath();
  assert.equal(conqPlayer.respawnTimer, 10, 'Conquest map still preserves 10s tactical respawn');

  // Verify v197 underdamped CoD red-dot Z-zoom spring oscillates IN (+peak) then rebounds OUT (-overshoot) and settles
  cqbPlayer._cqbOpticZoom = 0;
  cqbPlayer._cqbOpticZoomVel = 5.0;
  cqbPlayer._cqbFovPunch = 0;
  cqbPlayer._cqbFovPunchVel = 28.0;
  cqbPlayer._cqbVibAmp = 1.0;
  let maxZoomIn = 0;
  let minZoomOut = 0;
  let maxFovPunch = 0;
  for (let i = 0; i < 40; i++) {
    cqbPlayer.stepCqbGunFeelSprings(0.016);
    if (cqbPlayer._cqbOpticZoom > maxZoomIn) maxZoomIn = cqbPlayer._cqbOpticZoom;
    if (cqbPlayer._cqbOpticZoom < minZoomOut) minZoomOut = cqbPlayer._cqbOpticZoom;
    if (cqbPlayer._cqbFovPunch > maxFovPunch) maxFovPunch = cqbPlayer._cqbFovPunch;
  }
  assert.ok(maxZoomIn > 0.09, `red-dot Z-zoom spring should snap IN noticeably (got ${maxZoomIn.toFixed(4)})`);
  assert.ok(minZoomOut < -0.005, `red-dot Z-zoom spring should rebound OUT for vibrating feel (got ${minZoomOut.toFixed(4)})`);
  assert.ok(maxFovPunch > 0.5, `micro FOV punch should pulse outward on shot (got ${maxFovPunch.toFixed(3)})`);
  assert.ok(Math.abs(cqbPlayer._cqbOpticZoom) < 0.01, 'spring should settle cleanly after burst');
});

test('v200 AI Score-Optimized Revive Utility & Upgraded 3D Weapon Models/Grip Poses', () => {
  const mockCtx = {
    world: { mapId: 'frugis_river', mapDef: { isInfantryCqb: false }, flags: [{ x: 0, z: 0, radius: 16, owner: 'NEUTRAL' }] },
    findImmediateRescueThreat: () => null
  };
  const ally = { team: 'US', downed: true, dead: false, pos: new THREE.Vector3(18, 0, 0) };

  // 1) Assault bot actively in a gunfight should prioritize scoring the kill over a 18m revive
  const busyAssault = {
    role: 'ASSAULT',
    team: 'US',
    pos: new THREE.Vector3(0, 0, 0),
    combatTarget: { dead: false, downed: false, pos: new THREE.Vector3(20, 0, 10) }
  };
  const busyRes = evaluateRescueScoreUtility.call(mockCtx, busyAssault, ally, 18, null);
  assert.equal(busyRes.shouldRescue, false, 'Assault in active gunfight must not abandon combat for a 18m revive');

  // 2) Dedicated Medic with clear sightline should rescue a nearby downed teammate
  const safeMedic = { role: 'MEDIC', team: 'US', pos: new THREE.Vector3(5, 0, 0), combatTarget: null };
  const medRes = evaluateRescueScoreUtility.call(mockCtx, safeMedic, ally, 13, null);
  assert.equal(medRes.shouldRescue, true, 'Safe nearby Medic should rescue downed comrade');

  // 3) Grip-aware 3D weapon viewmodel: vertical foregrip lowers support hand vs bare C-clamp, & 3D star flash has material
  const m4Def = WEAPON_DEFS.m4a1 || Object.values(WEAPON_DEFS).find((w) => w.category === 'rifle');
  const bareMesh = createWeaponViewModel(m4Def, 'US', { optic: 'reddot' });
  const vgripMesh = createWeaponViewModel(m4Def, 'US', { optic: 'reddot', grip: 'vertical_grip' });
  const bareL = bareMesh.getObjectByName('leftArmGroup');
  const vgripL = vgripMesh.getObjectByName('leftArmGroup');
  assert.ok(bareL && vgripL, 'viewmodels should include leftArmGroup');
  assert.ok(vgripL.position.y < bareL.position.y - 0.02, 'vertical grip pose should place support hand lower than C-clamp');
  const flash = bareMesh.getObjectByName('muzzleFlash');
  assert.ok(flash && flash.material && flash.children.length >= 3, '3D star muzzle flash should be multi-plane group with material');
});

test('v201 Sniper / non-pilot infantry can board a called Airlift Ride Helicopter into Seat [F2] without hijacking [F1] Pilot', () => {
  const sniperPlayer = {
    role: 'sniper',
    team: 'US',
    squadDoctrineEnabled: true,
    world: { era: 'modern', getGroundHeightAt: () => 0 },
    pos: new THREE.Vector3(0, 0, 0),
    viewModelGroup: { visible: true },
    weaponSlots: [],
    onAwardXp() {}
  };
  const airliftHeli = {
    isAircraft: true,
    isHelicopter: true,
    type: 'heli',
    aircraftRole: 'heli_transport',
    team: 'US',
    dead: false,
    pos: new THREE.Vector3(0, 0, 0),
    yaw: 0,
    seatNames: ['PILOT', 'DOOR_GUNNER_L', 'DOOR_GUNNER_R', 'PASSENGER'],
    crewSeats: [null, null, null, null],
    rideTask: { active: true, phase: 'HOLDING_FOR_PICKUP', destPending: true, destLabel: 'OBJ C' }
  };
  assert.equal(
    VehicleControlMethods.enterVehicle.call(sniperPlayer, airliftHeli),
    true,
    'Sniper MUST be able to board a called Airlift Ride Helicopter as Passenger/Door-Gunner'
  );
  assert.equal(sniperPlayer.vehicleSeatIndex, 1, 'Sniper boarding Airlift Ride enters Seat [F2] Passenger/Door-Gunner');
  assert.equal(
    VehicleControlMethods.switchVehicleSeat.call(sniperPlayer, 0),
    false,
    'Sniper cannot hijack Seat [F1] Pilot controls on Airlift Ride Helicopter under strict doctrine'
  );
});

test('v202 CoD Gun-Feel Pool: 3D brass/12G shell ejection, muzzle smoke wisps & dynamic muzzle flash light', () => {
  const cam = new THREE.Group();
  const p = Object.create(PlayerController.prototype);
  p.camera = cam;
  p.adsAmount = 0.8;

  p.spawnFirstPersonShellAndFlash({ category: 'rifle', pellets: 1 }, false);
  assert.ok(Array.isArray(p._brassPool) && p._brassPool.length === 12, '12-slot recycled brass pool initialized');
  assert.equal(p._brassPool[0].mesh.visible, true, 'ejected brass casing becomes visible on shot');
  assert.ok(p._muzzleSmokePool && p._muzzleSmokePool[0].mesh.visible, 'rising muzzle smoke wisp spawns on shot');
  assert.ok(p._muzzleFlashLight && p._muzzleFlashLight.intensity > 1.5, 'dynamic muzzle flash light pulses on unsuppressed shot');

  // Step 0.6s -> brass & smoke recycle cleanly to invisible and flash light decays to 0
  for (let i = 0; i < 20; i++) p.stepFirstPersonShellsAndFlash(0.035);
  assert.equal(p._brassPool[0].mesh.visible, false, 'ejected brass recycles cleanly after flight');
  assert.equal(p._muzzleSmokePool[0].mesh.visible, false, 'muzzle smoke fades and hides cleanly');
  assert.equal(p._muzzleFlashLight.intensity, 0, 'dynamic muzzle flash light extinguishes after 1-2 frames');
});

test('v203 Zero-Dependency Binary glTF (.glb) Parser loads CC0 low-poly meshes cleanly', () => {
  // Construct a minimal valid binary glTF 2.0 (.glb) single-triangle buffer in memory
  const verts = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
  const binLen = verts.byteLength; // 36 bytes (already 4-byte aligned)
  const jsonObj = {
    asset: { version: '2.0' },
    buffers: [{ byteLength: binLen }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: binLen }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' }],
    materials: [{ pbrMetallicRoughness: { baseColorFactor: [0.2, 0.25, 0.3, 1], roughnessFactor: 0.5, metallicFactor: 0.7 } }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, material: 0 }] }]
  };
  let jsonStr = JSON.stringify(jsonObj);
  while (jsonStr.length % 4 !== 0) jsonStr += ' ';
  const jsonBytes = new TextEncoder().encode(jsonStr);
  const totalLen = 12 + 8 + jsonBytes.byteLength + 8 + binLen;
  const buf = new ArrayBuffer(totalLen);
  const dv = new DataView(buf);
  dv.setUint32(0, 0x46546c67, true); // 'glTF'
  dv.setUint32(4, 2, true);
  dv.setUint32(8, totalLen, true);
  dv.setUint32(12, jsonBytes.byteLength, true);
  dv.setUint32(16, 0x4e4f534a, true); // 'JSON'
  new Uint8Array(buf, 20, jsonBytes.byteLength).set(jsonBytes);
  const binChunkOff = 20 + jsonBytes.byteLength;
  dv.setUint32(binChunkOff, binLen, true);
  dv.setUint32(binChunkOff + 4, 0x004e4942, true); // 'BIN\0'
  new Uint8Array(buf, binChunkOff + 8, binLen).set(new Uint8Array(verts.buffer));

  const parsed = parseGlbBuffer(buf);
  assert.equal(parsed.name, 'glbAssetRoot');
  assert.equal(parsed.children.length, 1, 'GLB parser should produce 1 Three.js mesh');
  assert.equal(parsed.children[0].geometry.attributes.position.count, 3, 'GLB mesh should have 3 parsed vertices');
});

test('v204 BotAI moving-vehicle avoidance never throws TypeError on actualSpeed or freezes subsequent bots', () => {
  const botAiSrc = fs.readFileSync(
    path.resolve('e:/Users/shoe/ATG_Projects/blockfare/src/bots/BotAI.js'),
    'utf8'
  );
  assert.ok(
    botAiSrc.includes('let actualSpeed = Math.hypot(bot.velX, bot.velZ);'),
    'actualSpeed must be declared with let (not const) so applyMovingVehicleAvoidance never throws TypeError'
  );
  assert.ok(
    botAiSrc.includes('this._animFrameCounter = ((this._animFrameCounter || 0) + 1) | 0;'),
    'half-rate distant gait animation must use monotonic _animFrameCounter instead of _frameRaycasts'
  );
});

test('v206 Solid Ground Vehicle Hull Collision & Jump-On-Top Tank Riding Support', () => {
  const tank = { type: 'tank', team: 'US', dead: false, isAircraft: false, pos: new THREE.Vector3(10, 0, 10), yaw: 0, forwardSpeed: 6.0 };
  const p = Object.create(PlayerController.prototype);
  p.activeVehicle = null;
  p.vehicleManager = { vehicles: [tank] };
  p.world = {
    getGroundHeightAt: () => 0,
    worldToGrid: (x, y, z) => ({ gx: Math.floor(x), gy: Math.floor(y), gz: Math.floor(z) }),
    getVoxel: () => null,
    hasVoxel: () => false,
    voxels: new Map()
  };

  // Walking at ground level into the friendly tank hull is blocked (cannot walk through tank!)
  assert.equal(p.checkBodyOverlap(10, 0, 10, 0.4, 1.7), true, 'player at ground level must be blocked by friendly tank hull');

  // Jumping above tank deck height (1.65m) clears the hull and lands on top of the tank roof!
  assert.equal(p.checkBodyOverlap(10, 1.65, 10, 0.4, 1.7), false, 'player on top of tank deck (y=1.65m) is not blocked');
  const supY = p.getSupportSurfaceY(10, 1.8, 10, 0.4);
  assert.ok(Math.abs(supY - 1.65) < 0.01, `getSupportSurfaceY should return tank deck height 1.65m (got ${supY})`);
  assert.equal(p._standingOnVehicle, tank, 'standing on tank deck records _standingOnVehicle for moving tank riding');
});

console.log(`\nSummary: ${passed} passed, ${failed} failed.`);
if (failed > 0) process.exit(1);
