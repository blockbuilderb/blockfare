import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.js';
import { BotManager } from '../src/bots/BotManager.js?v=209';
import { MEDIC_RESCUE_EVENTS, createMedicRescueFSM } from '../src/core/StateMachines.js?v=209';

function makeStubWorld() {
  return {
    era: 'modern',
    mapDef: { era: 'modern', dimensions: { riverWaterY: -0.85 } },
    spawns: {
      US_BASE: new THREE.Vector3(-900, 0, 0),
      RU_BASE: new THREE.Vector3(900, 0, 0)
    },
    flags: [
      { id: 'A', pos: new THREE.Vector3(-400, 0, 0), owner: 'NEUTRAL', contested: false, radius: 34, captureProgress: 0 },
      { id: 'B', pos: new THREE.Vector3(-200, 0, 0), owner: 'NEUTRAL', contested: false, radius: 34, captureProgress: 0 },
      { id: 'C', pos: new THREE.Vector3(0, 0, 0), owner: 'NEUTRAL', contested: false, radius: 34, captureProgress: 0 },
      { id: 'D', pos: new THREE.Vector3(200, 0, 0), owner: 'NEUTRAL', contested: false, radius: 34, captureProgress: 0 },
      { id: 'E', pos: new THREE.Vector3(400, 0, 0), owner: 'NEUTRAL', contested: false, radius: 34, captureProgress: 0 }
    ],
    voxels: new Map(),
    buildings: [],
    ammoCrates: [],
    projectiles: [],
    key: (gx, gy, gz) => `${gx},${gy},${gz}`,
    worldToGrid: (x, y, z) => ({
      gx: Math.round(x / 1.25),
      gy: Math.floor(y / 1.25),
      gz: Math.round(z / 1.25)
    }),
    getGroundHeightAt: () => 0,
    findSafeSpawnPoint: (x, z) => new THREE.Vector3(x, 0, z),
    pushOutOfBuildingFootprint: (x, z) => ({ x, z }),
    isInsideBuildingOrContainer: () => false,
    raycastVoxel: () => null,
    spawnDebris: () => {}
  };
}

function makeStubScene() {
  const children = [];
  return {
    children,
    add(obj) {
      children.push(obj);
    },
    remove(obj) {
      const idx = children.indexOf(obj);
      if (idx >= 0) children.splice(idx, 1);
    }
  };
}

test('q-bots: Medic completing PLAYER revive transitions medicRescueFSM back to IDLE for subsequent rescues', () => {
  const scene = makeStubScene();
  const world = makeStubWorld();
  const mgr = new BotManager(scene, world);
  mgr.spawnBot('US', 'MedicOne', 2); // ALPHA slot 2 = MEDIC
  mgr.spawnBot('US', 'CasualtyTwo', 0);

  const medic = mgr.bots[0];
  const casualty = mgr.bots[1];
  medic.role = 'MEDIC';
  medic.fieldDressings = 9;
  medic.pos.set(0, 0, 0);
  casualty.pos.set(2, 0, 0);
  casualty.downed = true;
  casualty.hp = 0;
  casualty.bleedOutTimer = 60;

  let playerRevived = false;
  const player = {
    name: 'YOU (PLAYER)',
    team: 'US',
    squad: 'ALPHA',
    role: 'assault',
    pos: new THREE.Vector3(1, 0, 0),
    yaw: 0,
    dead: false,
    downed: true,
    hp: 0,
    reviveFromDowned() {
      playerRevived = true;
      this.downed = false;
      this.hp = 40;
    }
  };

  createMedicRescueFSM(medic);
  medic.medicRescueFSM.send(MEDIC_RESCUE_EVENTS.CLAIM_CASUALTY, { target: 'PLAYER' });
  medic.medicRescueFSM.send(MEDIC_RESCUE_EVENTS.SECTOR_CLEAR_APPROACH);
  medic.medicRescueFSM.send(MEDIC_RESCUE_EVENTS.REACHED_CASUALTY_DRAG);
  medic.medicRescueFSM.send(MEDIC_RESCUE_EVENTS.REACHED_COVER_REVIVE);
  medic.rescueTimer = 0.05;

  mgr.updateMedicRescue(medic, 0.1, player, null);

  assert.equal(playerRevived, true, 'Player should be revived');
  assert.equal(medic.rescueTarget, null);
  assert.equal(medic.rescueState, null);
  assert.equal(medic.medicRescueFSM.state, 'IDLE', 'FSM must return to IDLE after PLAYER revive');

  // Verify medic can now claim a second downed casualty cleanly
  const claimed = medic.medicRescueFSM.send(MEDIC_RESCUE_EVENTS.CLAIM_CASUALTY, { target: casualty });
  assert.equal(claimed, true, 'Medic must be able to claim another casualty after PLAYER revive');
  assert.equal(medic.rescueState, 'ASSESS_THREAT');
  assert.equal(casualty.rescuer, medic);
});

test('q-bots: commanderOrders and squadOrders timers decrement in update() and expire to null', () => {
  const scene = makeStubScene();
  const world = makeStubWorld();
  const mgr = new BotManager(scene, world);
  mgr.spawnBot('US', 'Lead', 0);

  const player = {
    name: 'YOU (PLAYER)',
    team: 'US',
    squad: 'ALPHA',
    commandRank: 'COMMANDER',
    pos: new THREE.Vector3(0, 0, 0),
    yaw: 0,
    dead: false,
    downed: false,
    hp: 100
  };

  mgr.issueStrategicOrder(player, { scope: 'ALL', action: 'OBJECTIVE', flagId: 'C' });
  assert.ok(mgr.commanderOrders.US);
  assert.equal(mgr.commanderOrders.US.timer, 150);
  assert.equal(mgr.squadOrders.US.ALPHA.timer, 150);

  mgr.update(10, player);
  assert.ok(Math.abs(mgr.commanderOrders.US.timer - 140) < 1e-6);
  assert.ok(Math.abs(mgr.squadOrders.US.ALPHA.timer - 140) < 1e-6);

  mgr.update(145, player);
  assert.equal(mgr.commanderOrders.US, null, 'Expired commander order should clear to null');
  assert.equal(mgr.squadOrders.US.ALPHA, null, 'Expired squad order should clear to null');
});

test('q-bots: alertSquadUnderFire initializes finite fwdX/fwdZ so COVER_SCRAMBLE never produces NaN', () => {
  const scene = makeStubScene();
  const world = makeStubWorld();
  const mgr = new BotManager(scene, world);
  mgr.spawnBot('US', 'Rifleman1', 0);
  mgr.spawnBot('US', 'Rifleman2', 12); // Same squad ALPHA, memberIndex 1

  const victim = mgr.bots[0];
  const mate = mgr.bots[1];
  victim.pos.set(10, 0, 10);
  mate.pos.set(12, 0, 12);

  // Trigger sniper alert BEFORE updateSquadSections has ever created the section
  mgr.alertSquadUnderFire(victim, new THREE.Vector3(120, 25, 10), 85, true);
  const secKey = mgr.getBotSectionKey(victim);
  const sec = mgr.squadSections.get(secKey);

  assert.ok(sec, 'Section should be created');
  assert.ok(Number.isFinite(sec.fwdX), 'sec.fwdX must be finite');
  assert.ok(Number.isFinite(sec.fwdZ), 'sec.fwdZ must be finite');
  assert.equal(sec.tacticalMode, 'COVER_SCRAMBLE');

  // Run update with player=null to verify both NaN-free COVER_SCRAMBLE and null-player safety
  mgr.update(0.05, null);
  assert.ok(Number.isFinite(mate.pos.x) && Number.isFinite(mate.pos.z), 'Bot position must stay finite');
  assert.ok(Number.isFinite(mate.yaw), 'Bot yaw must stay finite');
});

test('q-bots: bot respawn resets stale limbHealth/fractures/posture/RPG state and hides helmet on dinosaurs', () => {
  const scene = makeStubScene();
  const world = makeStubWorld();
  const mgr = new BotManager(scene, world);
  mgr.spawnBot('US', 'Engie', 6); // ALPHA slot 6 = ENGINEER

  const bot = mgr.bots[0];
  bot.limbHealth.head = 0;
  bot.limbHealth.leftLeg = 10;
  bot.armFractured = true;
  bot.legFractured = true;
  bot.isProne = true;
  bot.proneAmount = 1;
  bot.suppressionLevel = 0.9;
  bot.usingRpg = true;
  bot.healTarget = 'PLAYER';
  bot._detourWaypoint = { x: 1, z: 1, timer: 5 };
  bot.dead = true;
  bot.respawnTimer = 0.01;

  mgr.update(0.05, null);

  assert.equal(bot.dead, false);
  assert.equal(bot.limbHealth.head, 100);
  assert.equal(bot.limbHealth.leftLeg, 100);
  assert.equal(bot.armFractured, false);
  assert.equal(bot.legFractured, false);
  assert.equal(bot.isProne, false);
  assert.equal(bot.proneAmount, 0);
  assert.equal(bot.suppressionLevel, 0);
  assert.equal(bot.usingRpg, false);
  assert.equal(bot.healTarget, null);
  assert.equal(bot._detourWaypoint, null);

  // Dinosaur respawn must NOT enable human helmet visibility
  world.era = 'jurassic';
  mgr.spawnBot('RU', 'Rex', 0);
  const dino = mgr.bots[mgr.bots.length - 1];
  assert.equal(dino.isDinosaur, true);
  dino.dead = true;
  dino.respawnTimer = 0.01;
  mgr.update(0.05, null);
  assert.equal(dino.hasHelmet, false);
  assert.equal(dino.parts.helmet.visible, false);
});

test('q-bots: setBotCountPerSide cleans up claimedByBot, aiPassengers, and cached team lists', () => {
  const scene = makeStubScene();
  const world = makeStubWorld();
  const mgr = new BotManager(scene, world);
  mgr.setBotCountPerSide(25);

  const bot = mgr.bots[0];
  const fakeVeh = { claimedByBot: bot, aiPassengers: [bot], npcDriver: null, driver: null };
  bot._seekingVehicleRef = fakeVeh;
  bot.ridingVehicle = fakeVeh;

  mgr.setBotCountPerSide(0);
  assert.equal(fakeVeh.claimedByBot, null, 'claimedByBot must be cleared on bot removal');
  assert.equal(fakeVeh.aiPassengers.length, 0, 'aiPassengers must remove deleted bot');
  assert.equal(mgr.squadSections.size, 0, 'squadSections must be cleared');
  assert.equal(mgr.aliveByTeam.US.length, 0);
});

test('q-bots: SightlineSystem bounds _losCache size and spawnRescueSmoke shares 1 material across 7 puffs', () => {
  const scene = makeStubScene();
  const world = makeStubWorld();
  const mgr = new BotManager(scene, world);
  mgr.spawnBot('US', 'Scout', 0);
  const bot = mgr.bots[0];
  bot.pos.set(0, 0, 0);

  for (let i = 0; i < 80; i++) {
    bot._raycastsThisFrame = 0;
    mgr._frameRaycasts = 0;
    mgr.canBotSeeTarget(bot, `enemy_${i}`, new THREE.Vector3(20 + i, 0, 0), false);
  }
  assert.ok(bot._losCache.size <= 64, `Expected _losCache.size <= 64, got ${bot._losCache.size}`);

  mgr.spawnRescueSmoke(new THREE.Vector3(5, 0, 5));
  assert.equal(mgr.smokeClouds.length, 1);
  const sc = mgr.smokeClouds[0];
  assert.equal(sc.puffs.length, 7);
  for (let i = 1; i < sc.puffs.length; i++) {
    assert.strictEqual(sc.puffs[i].material, sc.puffs[0].material, 'All 7 puffs should share 1 material');
  }
  mgr.update(sc.maxLife + 1, null);
  assert.equal(mgr.smokeClouds.length, 0, 'Expired smoke cloud should be removed');
});
