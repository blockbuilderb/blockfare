import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.js';
import { SideMissionSystem } from '../src/world/SideMissionSystem.js?v=207';
import { stepInfantryArmorCooperation } from '../src/bots/BotAI.js?v=207';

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

console.log('Running v162 Side Missions (2.2) & Infantry-Armor Cooperation (3.1) Tests...');

test('SideMissionSystem DOWNED_PILOT CSAR spawns, extracts on approach, and awards XP/Cash/Tickets', () => {
  const scene = new THREE.Scene();
  const world = {
    flags: [{ id: 'C', owner: 'RU', contested: true, pos: new THREE.Vector3(0, 1.25, 0) }],
    getGroundHeightAt: () => 1.25,
    pushOutOfBuildingFootprint: (x, z) => ({ x, z })
  };
  const sms = new SideMissionSystem(scene, world);
  let ticketBonus = 0;
  let cashAdded = 0;
  const player = {
    team: 'US',
    dead: false,
    pos: new THREE.Vector3(0, 1.25, 0),
    score: 0,
    addCash(amt) { cashAdded += amt; },
    onAwardXp() {}
  };

  const m = sms.spawnMission(player, { vehicles: [] }, null, 'DOWNED_PILOT');
  assert.equal(m.type, 'DOWNED_PILOT');
  const snap = sms.getHudSnapshot(player.pos);
  assert.equal(snap.active, true);
  assert.ok(snap.title.includes('DOWNED PILOT'));

  // Move player directly onto the flare beacon and hold for extraction
  player.pos.copy(m.pos);
  let res = null;
  for (let i = 0; i < 15; i++) {
    res = sms.update(0.15, player, { vehicles: [] }, null, (_team, bonus) => {
      ticketBonus += bonus;
    });
    if (res && res.status === 'COMPLETED') break;
  }
  assert.equal(res?.status, 'COMPLETED');
  assert.equal(player.score, 350);
  assert.equal(cashAdded, 450);
  assert.equal(ticketBonus, 35);
  assert.equal(sms.activeMission, null);
  sms.dispose();
});

test('SideMissionSystem SUPPLY_CONVOY AMBUSH completes when target enemy truck is destroyed', () => {
  const scene = new THREE.Scene();
  const enemyTruck = {
    type: 'truck_transport',
    team: 'RU',
    dead: false,
    pos: new THREE.Vector3(120, 1, 40)
  };
  const sms = new SideMissionSystem(scene, { flags: [] });
  let ticketBonus = 0;
  const player = {
    team: 'US',
    dead: false,
    pos: new THREE.Vector3(0, 1, 0),
    score: 0,
    addCash() {},
    onAwardXp() {}
  };

  const m = sms.spawnMission(player, { vehicles: [enemyTruck] }, null, 'SUPPLY_CONVOY');
  assert.equal(m.type, 'SUPPLY_CONVOY');
  assert.equal(m.mode, 'AMBUSH');

  // Destroy the enemy supply truck -> mission completes on next update
  enemyTruck.dead = true;
  const res = sms.update(0.1, player, { vehicles: [enemyTruck] }, null, (_team, bonus) => {
    ticketBonus += bonus;
  });
  assert.equal(res?.status, 'COMPLETED');
  assert.equal(ticketBonus, 40);
  assert.equal(player.score, 400);
  sms.dispose();
});

test('3.1 AI Combat Engineer repairs damaged friendly tank hull, tracks & fuel and pops smoke under fire', () => {
  let smokeCount = 0;
  let debrisCount = 0;
  const manager = {
    spawnRescueSmoke() { smokeCount++; },
    world: { spawnDebris() { debrisCount++; } }
  };
  const tank = {
    type: 'tank',
    team: 'US',
    dead: false,
    hp: 900,
    maxHp: 1600,
    fuelPct: 50,
    pos: new THREE.Vector3(10, 0, 10),
    subsystems: { tracks: 'BROKEN', engine: 'OK', turret: 'OK', mainGun: 'OK', optics: 'OK' }
  };
  const engBot = {
    team: 'US',
    role: 'ENGINEER',
    dead: false,
    downed: false,
    hp: 100,
    maxHp: 100,
    suppression: 0.45,
    pos: new THREE.Vector3(14, 0, 12)
  };
  const secRef = { smokeCooldown: 0 };

  stepInfantryArmorCooperation(manager, engBot, 0.1, { vehicles: [tank] }, secRef, null);
  assert.equal(engBot._repairArmorTarget, tank, 'AI Engineer should lock onto damaged friendly tank');
  assert.equal(tank.hp, 1025, 'AI Engineer should repair +125 HP');
  assert.equal(tank.subsystems.tracks, 'OK', 'AI Engineer should restore broken tracks');
  assert.equal(tank.fuelPct, 75, 'AI Engineer should top up fuel');
  assert.ok(smokeCount >= 1, 'AI Engineer under fire should pop defensive smoke');
  assert.ok(debrisCount >= 1, 'AI Engineer should emit blowtorch repair sparks');
});

test('3.1 Friendly infantry escorts nearby advancing tank and suppressed squads pop smoke-to-flank', () => {
  let smokeCount = 0;
  const manager = { spawnRescueSmoke() { smokeCount++; } };
  const tank = {
    type: 'tank',
    team: 'US',
    dead: false,
    hp: 1600,
    maxHp: 1600,
    npcDriver: { name: 'DRIVER' },
    pos: new THREE.Vector3(0, 0, 0)
  };
  const rifleman = {
    team: 'US',
    role: 'ASSAULT',
    dead: false,
    downed: false,
    hp: 40,
    maxHp: 100,
    suppression: 0.65,
    pos: new THREE.Vector3(14, 0, 8)
  };
  const secRef = { smokeCooldown: 0 };

  stepInfantryArmorCooperation(manager, rifleman, 0.1, { vehicles: [tank] }, secRef, null);
  assert.equal(rifleman._escortTank, tank, 'friendly rifleman should escort nearby advancing friendly tank');
  assert.equal(smokeCount, 1, 'heavily suppressed squad should pop tactical smoke-to-flank');
  assert.ok(secRef.smokeCooldown > 0, 'smoke cooldown should be set after popping smoke');
});

console.log(`\nSummary: ${passed} passed, ${failed} failed.`);
if (failed > 0) process.exit(1);
