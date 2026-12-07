import assert from 'node:assert/strict';
import { GunsmithMethods } from '../src/player/GunsmithState.js?v=187';
import { CombatMethods } from '../src/player/PlayerCombat.js?v=187';
import { ATTACHMENT_CATALOG, WEAPON_DEFS } from '../src/weapons.js?v=187';
import { buildWeaponSvg } from '../src/assets/gunsmith-svg.js?v=187';
import { createWeaponViewModel } from '../src/models/weapon-model.js?v=187';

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

console.log('Running v170 Workshop Per-Gun One-Time Attachment Ownership Tests...');

test('Buying an attachment unlocks it permanently for THAT gun only, and swapping back/forth on that gun is free', () => {
  const paidMuzzle = ATTACHMENT_CATALOG.muzzle.find((it) => (it.price || 0) > 0);
  const stockMuzzle = ATTACHMENT_CATALOG.muzzle.find((it) => (it.price || 0) === 0);
  assert.ok(paidMuzzle && stockMuzzle, 'muzzle catalog must have paid and stock items');

  const p = Object.create(GunsmithMethods);
  p.role = 'assault';
  p.warehouseCash = 5000;
  p.matchCash = 0;
  p.cash = 5000;
  p.equippedUpgrades = {};
  p.applyCustomizationsToActiveLoadout = () => {};
  p.saveGunsmithState = () => {};
  p.emitCashUpdate = () => {};
  p.ensureWarehouseStructures();

  // Initially not owned on m4a1 or ak15
  assert.equal(p.isAttachmentOwnedForWeapon('m4a1', 'muzzle', paidMuzzle.id), false);
  assert.equal(p.isAttachmentOwnedForWeapon('ak15', 'muzzle', paidMuzzle.id), false);

  // Buy once for m4a1
  const r1 = p.buyOrEquipUpgrade('muzzle', paidMuzzle.id, 'm4a1', 'warehouse');
  assert.equal(r1.ok, true);
  assert.equal(r1.boughtNow, true);
  assert.equal(p.warehouseCash, 5000 - paidMuzzle.price);
  assert.equal(p.isAttachmentOwnedForWeapon('m4a1', 'muzzle', paidMuzzle.id), true);
  assert.equal(p.isAttachmentOwnedForWeapon('ak15', 'muzzle', paidMuzzle.id), false, 'buying on m4a1 must NOT unlock on ak15');

  // Unequip on m4a1 and re-equip on m4a1 -> FREE!
  p.buyOrEquipUpgrade('muzzle', stockMuzzle.id, 'm4a1', 'warehouse');
  const r2 = p.buyOrEquipUpgrade('muzzle', paidMuzzle.id, 'm4a1', 'warehouse');
  assert.equal(r2.ok, true);
  assert.equal(r2.boughtNow, false, 're-equipping owned attachment on same gun must be free');
  assert.equal(p.warehouseCash, 5000 - paidMuzzle.price);

  // Buying on ak15 charges once for ak15
  const r3 = p.buyOrEquipUpgrade('muzzle', paidMuzzle.id, 'ak15', 'warehouse');
  assert.equal(r3.ok, true);
  assert.equal(r3.boughtNow, true, 'buying on a second gun charges once for that gun');
  assert.equal(p.warehouseCash, 5000 - paidMuzzle.price * 2);
  assert.equal(p.isAttachmentOwnedForWeapon('ak15', 'muzzle', paidMuzzle.id), true);
});

test('Customizable Buttstock attachments provide authentic Tarkov/CoD/Delta Force recoil vs ADS/mobility tradeoffs per gun', () => {
  const stocks = ATTACHMENT_CATALOG.buttstock;
  assert.ok(Array.isArray(stocks) && stocks.length >= 6, 'buttstock catalog should expose >=6 stock options');
  const noStock = stocks.find((s) => s.id === 'no_stock');
  const zenit = stocks.find((s) => s.id === 'zenit_pt3');
  const prs = stocks.find((s) => s.id === 'prs_precision');
  assert.ok(noStock.adsSpeedMult > 1.15 && noStock.recoilMult > 1.15, 'No Stock boosts ADS/mobility at recoil cost');
  assert.ok(zenit.recoilMult < 0.8 && zenit.adsSpeedMult < 1.0, 'Zenitco PT-3 reduces recoil at ADS speed cost');
  assert.ok(prs.swayMult <= 0.65 && prs.spreadMult < 0.8, 'PRS Gen3 cuts scope breathing sway and spread');

  const p = Object.create(GunsmithMethods);
  p.role = 'assault';
  p.warehouseCash = 5000;
  p.matchCash = 0;
  p.cash = 5000;
  p.equippedUpgrades = {};
  p.applyCustomizationsToActiveLoadout = () => {};
  p.saveGunsmithState = () => {};
  p.emitCashUpdate = () => {};
  p.ensureWarehouseStructures();

  const buyRes = p.buyOrEquipUpgrade('buttstock', 'zenit_pt3', 'm4a1', 'warehouse');
  assert.equal(buyRes.ok, true);
  assert.equal(p.isAttachmentOwnedForWeapon('m4a1', 'buttstock', 'zenit_pt3'), true);
  assert.equal(p.isAttachmentOwnedForWeapon('ak15', 'buttstock', 'zenit_pt3'), false);

  // Verify Folding Stock exists and 2D Workshop SVG + 3D Viewmodel visibly reflect no_stock & folding_stock!
  const folding = stocks.find((s) => s.id === 'folding_stock');
  assert.ok(folding && folding.isCompactCrewStock, 'folding_stock must exist for Tank Crew / Pilots');
  const svgNoStock = buildWeaponSvg('m4a1', { buttstock: 'no_stock' });
  assert.ok(svgNoStock.includes('data-stock="no_stock"'), 'Workshop SVG must render no-stock rear end-cap');
  const svgFold = buildWeaponSvg('m4a1', { buttstock: 'folding_stock' });
  assert.ok(svgFold.includes('data-stock="folding_stock"'), 'Workshop SVG must render side-folded stock');
  const vmNoStock = createWeaponViewModel(WEAPON_DEFS.m4a1, 'US', { buttstock: 'no_stock' });
  assert.ok(vmNoStock.getObjectByName('noStockEndCap'), '3D viewmodel with no_stock must omit buttstock and render end-cap');
  const vmFold = createWeaponViewModel(WEAPON_DEFS.m4a1, 'US', { buttstock: 'folding_stock' });
  assert.ok(vmFold.getObjectByName('foldingStockMesh'), '3D viewmodel with folding_stock must render side-folded stock');
});

test('Tactical Laser, Weapon Flashlight, and 40mm UGL propagate through buildCustomizedWeaponDef & fire 40mm grenades', () => {
  const grips = ATTACHMENT_CATALOG.grip;
  const redLaser = grips.find((g) => g.id === 'match_laser');
  const greenLaser = grips.find((g) => g.id === 'mawl_c1');
  const flashlight = grips.find((g) => g.id === 'tactical_flashlight');
  const ubgl = grips.find((g) => g.id === 'ubgl_40mm');
  assert.ok(redLaser?.hasLaser && redLaser.laserColor === 0xff2a2a, 'PEQ-15 should expose red 3D laser');
  assert.ok(greenLaser?.hasLaser && greenLaser.laserColor === 0x39ff88, 'MAWL-C1+ should expose green 3D laser');
  assert.ok(flashlight?.hasFlashlight, 'SureFire M600DF should expose hasFlashlight');
  assert.ok(ubgl?.hasUgLauncher && ubgl.uglMaxRounds === 3, 'M203/GP-25 UGL should expose 3 rounds');

  const p = Object.create(GunsmithMethods);
  Object.assign(p, CombatMethods);
  p.role = 'assault';
  p.warehouseCash = 10000;
  p.matchCash = 0;
  p.cash = 10000;
  p.equippedUpgrades = {};
  p.tacticalRailEnabled = true;
  p.applyCustomizationsToActiveLoadout = () => {};
  p.saveGunsmithState = () => {};
  p.emitCashUpdate = () => {};
  p.ensureWarehouseStructures();

  // Equip 40mm UGL on m4a1 and verify buildCustomizedWeaponDef + firing
  assert.equal(p.buyOrEquipUpgrade('grip', 'ubgl_40mm', 'm4a1', 'warehouse').ok, true);
  const customDef = p.buildCustomizedWeaponDef(WEAPON_DEFS.m4a1, true, 'm4a1');
  assert.equal(customDef.hasUgLauncher, true);
  assert.equal(customDef.uglMaxRounds, 3);

  const slot = { def: customDef };
  p.currentWeapon = () => slot;
  p.scene = { add: () => {} };
  p.world = { projectiles: [] };
  p.camera = {
    getWorldPosition: (v) => v.set(0, 2, 0),
    getWorldQuaternion: (q) => q.set(0, 0, 0, 1)
  };
  p.pitch = 0;
  p.recoilKick = 0;

  assert.equal(p.fireUnderbarrelGrenade(), true, 'first 40mm UGL shot should fire');
  assert.equal(slot.uglRounds, 2, '40mm UGL ammo should decrement from 3 to 2');
  assert.equal(p.world.projectiles.length, 1);
  assert.equal(p.world.projectiles[0].type, 'ubgl_40mm');
  assert.equal(p.world.projectiles[0].blastRadius, 5.5);

  // Cooldown guard prevents instant double-shot
  assert.equal(p.fireUnderbarrelGrenade(), false, '40mm UGL should respect cycle cooldown');

  // Toggle laser/flashlight
  assert.equal(p.buyOrEquipUpgrade('grip', 'tactical_flashlight', 'm4a1', 'warehouse').ok, true);
  slot.def = p.buildCustomizedWeaponDef(WEAPON_DEFS.m4a1, true, 'm4a1');
  assert.equal(slot.def.hasFlashlight, true);
  assert.equal(slot.def.flashlightCount, 1);
  assert.equal(p.toggleTacticalRail(), false);
  assert.equal(p.toggleTacticalRail(), true);

  // Quad-Rail 4x "Portable Sun" Flashlight Array blinds enemy bots in cone up to 34m!
  assert.equal(p.buyOrEquipUpgrade('grip', 'quad_sun_flashlights', 'm4a1', 'warehouse').ok, true);
  const sunDef = p.buildCustomizedWeaponDef(WEAPON_DEFS.m4a1, true, 'm4a1');
  assert.equal(sunDef.hasFlashlight, true);
  assert.equal(sunDef.flashlightCount, 4);
  assert.ok(sunDef.flashlightIntensity >= 20, 'Quad Sun should output blazing spotlight intensity');
  assert.ok(sunDef.flashlightBlindMult >= 3.5, 'Quad Sun should severely blind enemy bots');

  p.team = 'US';
  const botInFront = { team: 'RU', dead: false, pos: { x: 0, y: 0.5, z: -18 }, suppressionLevel: 0 };
  const botBehind = { team: 'RU', dead: false, pos: { x: 0, y: 0.5, z: 12 }, suppressionLevel: 0 };
  const friendlyInFront = { team: 'US', dead: false, pos: { x: 0, y: 0.5, z: -10 }, suppressionLevel: 0 };
  p.botManager = { bots: [botInFront, botBehind, friendlyInFront] };
  const blinded = p.applyFlashlightBlindingToBots(
    { x: 0, y: 2, z: 0 },
    { x: 0, y: 0, z: -1 },
    sunDef,
    10000
  );
  assert.equal(blinded, 1, 'only enemy bot inside forward cone should be blinded');
  assert.equal(botInFront._flashlightBlindMult, sunDef.flashlightBlindMult);
  assert.ok(botInFront._flashlightBlindedUntil > 10000);
  assert.equal(botBehind._flashlightBlindedUntil, undefined);
  assert.equal(friendlyInFront._flashlightBlindedUntil, undefined);

  // Enemy AI carrying the 4x Quad Sun blinds the player when facing them with clear LOS!
  const sunBotFacingPlayer = {
    team: 'RU',
    dead: false,
    downed: false,
    hasQuadSunFlashlight: true,
    pos: { x: 0, y: 0.6, z: -14 },
    yaw: 0 // +Z faces player at z=0
  };
  p.botManager = { bots: [sunBotFacingPlayer] };
  p.world = { raycastVoxel: () => null };
  p.enemyFlashlightGlare = 0;
  const glareVal = p.computeEnemyFlashlightGlare();
  assert.ok(glareVal > 0.2, `enemy 4x Quad Sun bot facing player should blind player (got ${glareVal})`);

  // Turning the bot away or blocking LOS drops glare back toward 0
  sunBotFacingPlayer.yaw = Math.PI; // -Z facing away
  p.enemyFlashlightGlare = 0;
  assert.equal(p.computeEnemyFlashlightGlare(), 0, 'bot facing away must not blind player');
});

test('3D Laser Beam swings sideways with weapon mesh rotation during sprint and converges to center in ADS', () => {
  const p = Object.create(CombatMethods);
  p.tacticalRailEnabled = true;
  p.dead = false;
  p.downed = false;
  p.activeVehicle = null;
  p.adsAmount = 0;
  p.scene = { add: () => {} };
  p.world = { raycastVoxel: () => null };
  p.camera = {
    updateMatrixWorld: () => {},
    getWorldPosition: (v) => v.set(0, 2, 0),
    getWorldQuaternion: (q) => q.set(0, 0, 0, 1) // looking straight -Z
  };
  // Simulate sprinting weapon cant rotated +0.48 rad around Y (tilted left across chest)
  const sprintHalfY = Math.sin(0.48 * 0.5);
  const sprintCosY = Math.cos(0.48 * 0.5);
  const mockMuzzle = {
    getWorldPosition: (v) => v.set(0.18, 1.88, -0.5)
  };
  const mockMesh = {
    updateMatrixWorld: () => {},
    getWorldQuaternion: (q) => q.set(0, sprintHalfY, 0, sprintCosY),
    getWorldPosition: (v) => v.set(0.18, 1.88, -0.3),
    userData: { animRefs: { muzzleFlash: mockMuzzle } }
  };
  p.currentWeapon = () => ({
    def: { hasLaser: true, laserColor: 0xff2a2a },
    mesh: mockMesh
  });

  p.updateTacticalRailVisuals();
  assert.ok(p._tacticalLaserLine?.visible, 'laser beam should be visible');
  const posAttr = p._tacticalLaserLine.geometry.getAttribute('position');
  const endXSprint = posAttr.getX(1);
  assert.ok(Math.abs(endXSprint) > 25, `laser endpoint X should swing strongly sideways when sprinting (got ${endXSprint})`);

  // In full ADS, laser converges back toward center camera bore (X ~ 0)
  p.adsAmount = 1.0;
  p.updateTacticalRailVisuals();
  const endXAds = posAttr.getX(1);
  assert.ok(Math.abs(endXAds) < 1.0, `laser endpoint X should converge to center bore in ADS (got ${endXAds})`);
});

console.log(`\nSummary: ${passed} passed, ${failed} failed.`);
if (failed > 0) process.exit(1);
