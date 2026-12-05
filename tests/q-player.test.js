import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.js';
import { NetworkManager, sanitizeIncomingMessage } from '../src/network.js?v=156';
import { CombatMethods } from '../src/player/PlayerCombat.js?v=156';
import { GunsmithMethods } from '../src/player/GunsmithState.js?v=156';
import { TelemetryLogger } from '../src/telemetry.js?v=156';
import { events } from '../src/events.js?v=156';
import { WEAPON_DEFS } from '../src/weapons.js?v=156';

test('NetworkManager: sanitizeIncomingMessage strips markup, NaN/Infinity, and malformed positions', () => {
  const msg = {
    type: 'comms_message',
    name: '<img src=x onerror=alert(1)>Ghost',
    text: '<b>Push</b> "C" `now`\u0007',
    damage: Number.NaN,
    hp: Number.POSITIVE_INFINITY,
    pos: [10, Number.NaN, 20],
    vehState: {
      id: 'v1',
      pos: [1, 2, Number.NEGATIVE_INFINITY],
      yaw: Number.NaN,
      hp: 80
    }
  };
  const out = sanitizeIncomingMessage(msg);
  assert.equal(out, msg);
  assert.equal(out.name.includes('<'), false);
  assert.equal(out.name.includes('>'), false);
  assert.equal(out.text.includes('<'), false);
  assert.equal(out.text.includes('"'), false);
  assert.equal(out.text.includes('`'), false);
  assert.equal(out.text.includes('\u0007'), false);
  assert.equal('damage' in out, false);
  assert.equal('hp' in out, false);
  assert.equal('pos' in out, false);
  assert.equal('pos' in out.vehState, false);
  assert.equal('yaw' in out.vehState, false);
  assert.equal(out.vehState.hp, 80);
  assert.equal(sanitizeIncomingMessage(null), null);
});

test('NetworkManager: rejects NaN/malformed combat, voxel, bot_sync, drag, and shoot packets', () => {
  let damageCalls = 0;
  let lastDamage = null;
  let voxelDestroyCalls = 0;
  let voxelAddCalls = 0;
  let tracerCalls = 0;

  const scene = new THREE.Scene();
  const world = {
    era: 'modern',
    destroyVoxel: () => voxelDestroyCalls++,
    addVoxel: () => voxelAddCalls++
  };
  const player = {
    team: 'US',
    squad: 'ALPHA',
    role: 'engineer',
    pos: new THREE.Vector3(10, 2, 15),
    downed: true,
    dead: false,
    takeDamage: (dmg) => {
      damageCalls++;
      lastDamage = dmg;
    }
  };
  const bot0 = {
    id: 'b0',
    pos: new THREE.Vector3(5, 1, 5),
    yaw: 0.5,
    hp: 100,
    dead: false,
    downed: false
  };
  const botManager = {
    bots: [bot0],
    spawnTracer: () => tracerCalls++
  };

  const net = new NetworkManager(scene, world, player, botManager, {
    gameMode: 'MULTIPLAYER',
    clientId: 'p_local1',
    relayWsUrl: ''
  });
  net.isRoomAuthority = () => false;

  // Malformed voxel coords
  net.handleMessage({ type: 'voxel_destroy', senderId: 'p_rem1', gx: Number.NaN, gy: 1, gz: 2 });
  net.handleMessage({ type: 'voxel_add', senderId: 'p_rem1', gx: 1, gy: Number.POSITIVE_INFINITY, gz: 2 });
  assert.equal(voxelDestroyCalls, 0);
  assert.equal(voxelAddCalls, 0);

  // NaN damage ignored; negative damage clamped to 0
  net.handleMessage({ type: 'player_hit', senderId: 'p_rem1', targetId: 'p_local1', damage: Number.NaN });
  assert.equal(damageCalls, 0);
  net.handleMessage({ type: 'player_hit', senderId: 'p_rem1', targetId: 'p_local1', damage: -50 });
  assert.equal(damageCalls, 1);
  assert.equal(lastDamage, 0);

  // Invalid bot_sync rows (out-of-bounds idx & NaN coords) do not corrupt bot0
  net.applyRemoteBotSync({
    bots: [
      [-1, 1, 1, 1, 0, 50, 0],
      [99, 1, 1, 1, 0, 50, 0],
      [0, Number.NaN, 1, 1, 0, 50, 0],
      [0, 1, 1, 1, 0, Number.NaN, 0]
    ]
  });
  assert.equal(bot0.pos.x, 5);
  assert.equal(bot0.hp, 100);

  // NaN ally drag ignored
  net.applyRemoteAllyDrag({ targetId: 'p_local1', pos: [Number.NaN, 2, 3] });
  assert.equal(player.pos.x, 10);

  // Malformed shoot ignored; valid shoot triggers tracer without throwing
  net.handleRemoteShoot({ origin: [Number.NaN, 0, 0], end: [1, 2, 3] });
  assert.equal(tracerCalls, 0);
  net.handleRemoteShoot({ origin: [0, 1, 0], end: [10, 1, 0], isTracer: true });
  assert.equal(tracerCalls, 1);

  // updateRemotePlayer ignores missing/non-string senderId and sanitizes direct HTTP-path calls
  net.updateRemotePlayer({ senderId: null, pos: [1, 2, 3] });
  net.updateRemotePlayer({ senderId: 12345, pos: [1, 2, 3] });
  assert.equal(net.remotePlayers.size, 0);

  net.updateRemotePlayer({
    senderId: 'p_http1',
    name: '<script>x</script>Bravo',
    pos: [Number.NaN, 0, 0]
  });
  const rp = net.remotePlayers.get('p_http1');
  assert.ok(rp);
  assert.equal(rp.name.includes('<'), false);
  assert.equal(Number.isFinite(rp.pos.x), true);
});

test('PlayerCombat.toggleEngineerLauncherMode: uses currentSlotIndex, guards loadoutIds, disposes old viewmodel', () => {
  const vmGroup = new THREE.Group();
  let disposedGeo = 0;
  let disposedMat = 0;
  let sharedDisposed = 0;

  const oldGroup = new THREE.Group();
  const unsharedGeo = new THREE.BoxGeometry(1, 1, 1);
  unsharedGeo.dispose = () => disposedGeo++;
  const unsharedMat = new THREE.MeshBasicMaterial();
  unsharedMat.dispose = () => disposedMat++;
  const sharedGeo = new THREE.BoxGeometry(1, 1, 1);
  sharedGeo.userData.shared = true;
  sharedGeo.dispose = () => sharedDisposed++;
  oldGroup.add(new THREE.Mesh(unsharedGeo, unsharedMat));
  oldGroup.add(new THREE.Mesh(sharedGeo, unsharedMat));
  vmGroup.add(oldGroup);

  const playerStub = {
    team: 'US',
    currentSlotIndex: 2,
    activeVehicle: null,
    viewModelGroup: vmGroup,
    slots: [
      { def: WEAPON_DEFS.m4a1 },
      { def: WEAPON_DEFS.m9_beretta },
      { def: { ...WEAPON_DEFS.rpg7 }, mesh: oldGroup, clip: 1, reserve: 3 }
    ],
    // Intentionally omit `loadoutIds` (matches real PlayerController)
    toggleEngineerLauncherMode: CombatMethods.toggleEngineerLauncherMode
  };

  const ok = playerStub.toggleEngineerLauncherMode();
  assert.equal(ok, true);
  assert.equal(playerStub.slots[2].def.id, 'stinger');
  assert.equal(playerStub.slots[2].mesh.visible, true);
  assert.equal(disposedGeo, 1);
  assert.ok(disposedMat >= 1);
  assert.equal(sharedDisposed, 0);
});

test('GunsmithMethods.applyCustomizationsToActiveLoadout: disposes previous slot viewmodel meshes before rebuilding', () => {
  const vmGroup = new THREE.Group();
  let disposedCount = 0;
  const oldMesh = new THREE.Group();
  const g = new THREE.BoxGeometry(0.1, 0.1, 0.1);
  g.dispose = () => disposedCount++;
  oldMesh.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial()));
  vmGroup.add(oldMesh);

  const stub = {
    role: 'engineer',
    team: 'US',
    currentSlotIndex: 0,
    viewModelGroup: vmGroup,
    world: { era: 'modern' },
    slots: [{ weaponId: 'm4a1', mesh: oldMesh }],
    equippedUpgrades: {},
    classLoadoutSelections: { engineer: { primary: 'm4a1', secondary: 'm9_beretta', gadget: 'rpg7' } },
    ensureWarehouseStructures: () => {},
    syncActiveEquippedUpgrades: () => {},
    getEquippedItem: () => null,
    getRoleLoadoutSelection: () => ({ primary: 'm4a1', secondary: 'm9_beretta', gadget: 'rpg7' }),
    buildCustomizedWeaponDef: (baseDef) => ({ ...baseDef }),
    getWeaponAttachmentMap: () => ({}),
    buildMagArray: (clip, res) => [clip, res],
    switchSlot: () => {},
    applyCustomizationsToActiveLoadout: GunsmithMethods.applyCustomizationsToActiveLoadout
  };

  stub.applyCustomizationsToActiveLoadout(false);
  assert.equal(disposedCount, 1);
  assert.equal(oldMesh.parent, null);
  assert.ok(Array.isArray(stub.slots) && stub.slots.length >= 3);
});

test('TelemetryLogger: destroy unsubscribes listener and update tolerates missing fetch', () => {
  const logger = new TelemetryLogger(null);
  const before = logger.events.length;
  events.emit('telemetry:event', { type: 'TEST_PING', payload: { ok: true } });
  assert.equal(logger.events.length, before + 1);

  logger.destroy();
  events.emit('telemetry:event', { type: 'TEST_PING_AFTER_DESTROY', payload: {} });
  assert.equal(logger.events.length, before + 1);

  const origFetch = globalThis.fetch;
  try {
    globalThis.fetch = undefined;
    logger.remoteApiDisabled = false;
    logger.flushTimer = 0;
    logger.pendingBatch.push({ type: 'X' });
    assert.doesNotThrow(() => logger.update(0.016));
  } finally {
    globalThis.fetch = origFetch;
  }
});
