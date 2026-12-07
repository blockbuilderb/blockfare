import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.js';
import { stepInfantryArmorCooperation } from '../src/bots/BotAI.js?v=192';
import { computeEndOfRoundAceMedals } from '../src/ui/VictoryScreen.js?v=192';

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

console.log('Running v163 JTAC Laser Datalink (2.3), Hot-LZ Air Assault (3.2) & Ace Medals (4.1) Tests...');

test('2.3 AI Recon JTAC auto-paints enemy tank with ◆ LASER 1688 when friendly player is flying', () => {
  const world = { activeLaserDesignations: {} };
  const manager = { world };
  const enemyTank = {
    type: 'tank',
    name: 'T-90M PRORYV MBT',
    team: 'RU',
    dead: false,
    pos: new THREE.Vector3(120, 1, 30)
  };
  const reconBot = {
    name: 'RECON-2',
    team: 'US',
    role: 'RECON',
    dead: false,
    downed: false,
    hp: 100,
    maxHp: 100,
    pos: new THREE.Vector3(20, 1, 10)
  };
  const playerPilot = {
    team: 'US',
    activeVehicle: { isAircraft: true, aircraftRole: 'cas' }
  };

  stepInfantryArmorCooperation(manager, reconBot, 0.1, { vehicles: [enemyTank] }, { smokeCooldown: 0 }, playerPilot);
  const desig = world.activeLaserDesignations.US;
  assert.ok(desig, 'friendly AI Recon should register a live laser designation for player pilot');
  assert.equal(desig.code, 1688);
  assert.equal(desig.targetVehicle, enemyTank);
  assert.ok(desig.timer >= 20);
  assert.equal(enemyTank.jtacLaserTimer, 22.0);
});

test('4.1 computeEndOfRoundAceMedals awards Ace Medals & Cosmetic Unlocks for match achievements', () => {
  const acePlayer = {
    team: 'US',
    kills: 14,
    headshots: 4,
    longestKillDist: 215,
    revives: 5,
    armorKills: 3,
    airKills: 2,
    captures: 3
  };
  const medals = computeEndOfRoundAceMedals(acePlayer, 'US');
  const ids = medals.map((m) => m.id);
  assert.ok(ids.includes('tank_buster'), 'should award Tank Buster');
  assert.ok(ids.includes('deadeye_sniper'), 'should award Deadeye Sniper');
  assert.ok(ids.includes('combat_medic'), 'should award Combat Medic');
  assert.ok(ids.includes('sky_ace'), 'should award Sky Ace');
  assert.ok(ids.includes('frontline_hero'), 'should award Front-Line Hero');
  assert.ok(medals.every((m) => Boolean(m.unlock)), 'every Ace Medal should include a cosmetic unlock');

  const rookie = { team: 'US', kills: 1, headshots: 0, revives: 0, armorKills: 0, airKills: 0, captures: 0 };
  const rookieMedals = computeEndOfRoundAceMedals(rookie, 'RU');
  assert.equal(rookieMedals.length, 0, 'rookie on losing team with 0 milestones should not earn unearned medals');
});

console.log(`\nSummary: ${passed} passed, ${failed} failed.`);
if (failed > 0) process.exit(1);
