import assert from 'node:assert/strict';
import { GunsmithMethods } from '../src/player/GunsmithState.js?v=171';
import { ATTACHMENT_CATALOG } from '../src/weapons.js?v=171';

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

console.log(`\nSummary: ${passed} passed, ${failed} failed.`);
if (failed > 0) process.exit(1);
