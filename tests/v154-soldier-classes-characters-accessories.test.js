import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.js';
import {
  CLASS_VARIATIONS,
  SPECIAL_CHARACTERS,
  SOLDIER_HATS,
  SOLDIER_CAPES,
  SOLDIER_FACE_GEAR,
  sanitizeSoldierAppearance,
  pickAiSoldierAppearance
} from '../src/assets/soldier-cosmetics.js?v=165';
import { createSoldierMesh, applySoldierAccessories } from '../src/models/soldier-model.js?v=165';
import { NetworkManager } from '../src/network.js?v=165';

test('v154 #1: All Modern classes have multiple 1-draw-call baked 3D variations with shared geometries & fair hitboxes', () => {
  for (const [role, vars] of Object.entries(CLASS_VARIATIONS)) {
    assert.ok(vars.length >= 2, `${role} should have at least 2 variations`);
    const geos = [];
    for (const v of vars) {
      const m1 = createSoldierMesh('US', role, 'MEMBER', 'modern', 'US', { variant: v.id });
      const m2 = createSoldierMesh('US', role, 'MEMBER', 'modern', 'US', { variant: v.id });
      const gear1 = m1.getObjectByName('classTorsoGearMesh');
      const gear2 = m2.getObjectByName('classTorsoGearMesh');
      assert.ok(gear1 instanceof THREE.Mesh, `${role} variant ${v.id} must build classTorsoGearMesh`);
      assert.equal(gear1.geometry, gear2.geometry, `${role} variant ${v.id} must share cached BufferGeometry`);
      assert.equal(gear1.geometry.userData.shared, true);
      assert.equal(gear1.userData.skipHitbox, true, 'Cosmetic class gear must not bloat hitboxes');
      geos.push(gear1.geometry);
    }
    assert.notEqual(geos[0], geos[1], `${role} variations 0 and 1 must have distinct geometries`);
  }
});

test('v154 #2: All Special Characters, Hats, Capes, and Face accessories build cleanly and respect dinosaur immunity', () => {
  for (const ch of SPECIAL_CHARACTERS) {
    const root = createSoldierMesh('US', 'ASSAULT', 'MEMBER', 'modern', 'US', { character: ch.id });
    assert.ok(root.userData.appearance, `Character ${ch.id} must record resolved appearance`);
  }

  for (const hat of SOLDIER_HATS) {
    if (hat.id === 'default') continue;
    const root = createSoldierMesh('RU', 'ASSAULT', 'MEMBER', 'modern', 'RU', { hat: hat.id });
    const hatMesh = root.getObjectByName('soldierHatMesh');
    assert.ok(hatMesh instanceof THREE.Mesh, `Hat ${hat.id} must attach soldierHatMesh`);
    assert.equal(hatMesh.userData.skipHitbox, true);
  }

  for (const cape of SOLDIER_CAPES) {
    if (cape.id === 'default') continue;
    const root = createSoldierMesh('US', 'RECON', 'MEMBER', 'modern', 'US', { cape: cape.id });
    const capeMesh = root.getObjectByName('soldierCapeMesh');
    assert.ok(capeMesh instanceof THREE.Mesh, `Cape ${cape.id} must attach soldierCapeMesh`);
    assert.ok(root.userData.parts.capePivot instanceof THREE.Group, `Cape ${cape.id} must expose capePivot for sway`);
    assert.equal(capeMesh.userData.skipHitbox, true);
  }

  for (const face of SOLDIER_FACE_GEAR) {
    if (face.id === 'default') continue;
    const root = createSoldierMesh('US', 'SUPPORT', 'MEMBER', 'modern', 'US', { face: face.id });
    const faceMesh = root.getObjectByName('soldierFaceGearMesh');
    assert.ok(faceMesh instanceof THREE.Mesh, `Face gear ${face.id} must attach soldierFaceGearMesh`);
    assert.equal(faceMesh.userData.skipHitbox, true);
  }

  // Re-applying accessories cleanly replaces previous hat/cape without leaving duplicates
  const soldier = createSoldierMesh('US', 'ASSAULT', 'MEMBER', 'modern', 'US', {
    hat: 'top_hat',
    cape: 'royal_cape'
  });
  applySoldierAccessories(soldier, 'US', 'ASSAULT', { hat: 'crown', cape: 'jetpack_pack' });
  let hatCount = 0;
  let capeCount = 0;
  soldier.traverse((ch) => {
    if (ch.name === 'soldierHatMesh') hatCount++;
    if (ch.name === 'soldierCapeMesh') capeCount++;
  });
  assert.equal(hatCount, 1);
  assert.equal(capeCount, 1);

  // Jurassic dinosaurs never wear human hats or capes
  const trex = createSoldierMesh('RU', 'TREX', 'COMMANDER', 'jurassic', 'RU', {
    hat: 'top_hat',
    cape: 'royal_cape'
  });
  assert.equal(trex.getObjectByName('soldierHatMesh'), undefined);
  assert.equal(trex.getObjectByName('soldierCapeMesh'), undefined);
});

test('v154 #3: pickAiSoldierAppearance varies teammates and sanitizeSoldierAppearance blocks invalid inputs', () => {
  const seen = new Set();
  for (let i = 0; i < 6; i++) {
    const a = pickAiSoldierAppearance('US', 'ASSAULT', 'MEMBER', i);
    seen.add(a.variant);
  }
  assert.equal(seen.size, 3, 'AI Assault squadmates should distribute across all 3 variations');

  const cmd = pickAiSoldierAppearance('US', 'ASSAULT', 'COMMANDER', 0);
  assert.equal(cmd.cape, 'commander_cape');

  const bad = sanitizeSoldierAppearance({
    variant: 999,
    character: '<script>',
    hat: 'invalid_hat',
    cape: null,
    face: 42
  });
  assert.deepEqual(bad, {
    variant: 0,
    character: 'none',
    hat: 'default',
    cape: 'default',
    face: 'default'
  });
});

test('v154 #4: NetworkManager syncs remote player custom hat & cape and rebuilds 3D mesh on appearance change', () => {
  const scene = new THREE.Scene();
  const net = new NetworkManager(
    scene,
    { era: 'modern' },
    {
      team: 'US',
      role: 'assault',
      pos: new THREE.Vector3(),
      soldierAppearance: { variant: 1, character: 'ghost_reaper', hat: 'cowboy', cape: 'royal_cape', face: 'skull_mask' }
    },
    null
  );

  net.updateRemotePlayer({
    senderId: 'peer_cosmetic_1',
    name: 'RangerTest',
    team: 'RU',
    role: 'RECON',
    commandRank: 'MEMBER',
    pos: [10, 0, 10],
    yaw: 0,
    appearance: { variant: 1, character: 'none', hat: 'top_hat', cape: 'commander_cape', face: 'aviators' }
  });

  const rp = net.remotePlayers.get('peer_cosmetic_1');
  assert.ok(rp && rp.mesh);
  assert.equal(rp.mesh.userData.appearance.hat, 'top_hat');
  assert.equal(rp.mesh.userData.appearance.cape, 'commander_cape');
  const firstMesh = rp.mesh;

  // Peer switches to Viking Helm + Banner Flag -> triggers live 3D mesh rebuild!
  net.updateRemotePlayer({
    senderId: 'peer_cosmetic_1',
    name: 'RangerTest',
    team: 'RU',
    role: 'RECON',
    commandRank: 'MEMBER',
    pos: [12, 0, 10],
    yaw: 0.2,
    appearance: { variant: 2, character: 'none', hat: 'viking_helm', cape: 'banner_flag', face: 'default' }
  });

  assert.notEqual(rp.mesh, firstMesh, 'Changing remote player appearance must rebuild 3D soldier mesh');
  assert.equal(rp.mesh.userData.appearance.hat, 'viking_helm');
  assert.equal(rp.mesh.userData.appearance.cape, 'banner_flag');
});
