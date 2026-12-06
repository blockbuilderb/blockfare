import assert from 'node:assert/strict';
import { GunsmithMethods } from '../src/player/GunsmithState.js?v=174';
import { ATTACHMENT_CATALOG } from '../src/weapons.js?v=174';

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
});

console.log(`\nSummary: ${passed} passed, ${failed} failed.`);
if (failed > 0) process.exit(1);
