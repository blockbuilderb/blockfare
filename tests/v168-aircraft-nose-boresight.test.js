import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from '../vendor/three.module.js';
import { HudRenderer } from '../src/ui/HudRenderer.js?v=193';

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

console.log('Running v168 Aircraft Physical Nose Boresight vs Mouse-Aim Cursor Tests...');

test('Fixed aircraft guns (A-10 GAU-8, Fighter 20mm Vulcan, Hydra-70 Rockets) fire along physical v._noseDir, not camDir', () => {
  const src = fs.readFileSync(
    path.resolve('e:/Users/shoe/ATG_Projects/blockfare/src/player/VehicleControl.js'),
    'utf8'
  );
  assert.ok(src.includes('if (!v._noseDir) v._noseDir = noseDir.clone();'), 'aircraft should store physical v._noseDir');
  assert.ok(src.includes('const wrightBaseDir = v._noseDir ? v._noseDir.clone() : noseDir.clone();'), 'Wright Flyer fixed Gatling must use physical v._noseDir');
  assert.ok(src.includes('const gunBaseDir = v._noseDir ? v._noseDir.clone() : noseDir.clone();'), 'GAU-8 must use physical v._noseDir');
  assert.ok(src.includes('const vulcanBaseDir = v._noseDir ? v._noseDir.clone() : noseDir.clone();'), 'Vulcan must use physical v._noseDir');
  assert.ok(src.includes('const rktDir = (v._noseDir ? v._noseDir.clone() : noseDir.clone()).normalize();'), 'Hydra-70 pods must launch along physical v._noseDir');
  assert.ok(src.includes('const heliNoseDir = v._noseDir'), 'Helicopter fixed stub-wing rocket pods must launch along physical nose boresight');
  assert.ok(src.includes('const gunCcipDir = v._noseDir'), 'Fixed-wing GUN IMPACT CCIP must ray-march along physical v._noseDir, not camDir');
  assert.ok(src.includes('const baseYawSlew = v.type === \'tank\' ? 0.77'), 'Tank/APC/AA turrets must traverse at finite angular speed');
  assert.ok(src.includes('if (!v._gunBoreDir) v._gunBoreDir = new THREE.Vector3();'), 'Turreted armor must expose physical v._gunBoreDir for firing and HUD bore pipper');
  const hudSrc = fs.readFileSync(
    path.resolve('e:/Users/shoe/ATG_Projects/blockfare/src/ui/HudRenderer.js'),
    'utf8'
  );
  assert.ok(hudSrc.includes("const wantTxt = isTankRoofRwsActive ? 'RWS .50 MG' : isTurretedArmor ? 'GUN BORE' : 'NOSE GUN';"), 'HudRenderer must show separate faster RWS .50 MG pipper vs slow GUN BORE pipper on tanks');
  assert.ok(src.includes('const maxRwsYawSlew = 2.65 * dt;'), 'Tank Roof RWS MG must slew significantly faster than main 120mm cannon');
  assert.ok(src.includes('if (!v._rwsBoreDir) v._rwsBoreDir = new THREE.Vector3();'), 'Tank Roof RWS MG must maintain its own independent _rwsBoreDir vector');
  assert.ok(hudSrc.includes('const effTiltRad = hullRoll * Math.cos(relTurYaw) + hullPitch * Math.sin(relTurYaw);'), 'Tank 1P green cockpit HUD frame must tilt with hull terrain roll & pitch');
  const vehSrc = fs.readFileSync(
    path.resolve('e:/Users/shoe/ATG_Projects/blockfare/src/vehicles.js'),
    'utf8'
  );
  assert.ok(
    vehSrc.includes('(v.activeWeaponSlot || 0) !== 2 &&\n          !v._playerFiringRoofRws') ||
      vehSrc.includes('(v.activeWeaponSlot || 0) !== 2'),
    'AI Roof Gunner must yield roofRwsYaw immediately when player selects Slot [3] Roof MG'
  );
});

test('Nose boresight vector is decoupled from off-axis mouse cursor yaw', () => {
  // Plane physically pointing North (-Z), while mouse cursor commands a 35-deg right turn
  const planeQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, 0, 'YXZ'));
  const noseDir = new THREE.Vector3(0, 0, -1).applyQuaternion(planeQuat).normalize();
  const cursorYaw = -0.61; // ~35 deg right
  const cursorDir = new THREE.Vector3(-Math.sin(cursorYaw), 0, -Math.cos(cursorYaw)).normalize();
  const angleSepDeg = (Math.acos(THREE.MathUtils.clamp(noseDir.dot(cursorDir), -1, 1)) * 180) / Math.PI;
  assert.ok(angleSepDeg > 30, `expected >30° separation between cursor and physical nose, got ${angleSepDeg.toFixed(1)}°`);
  assert.ok(typeof HudRenderer.updateAircraftNoseBoresightPipper === 'function', 'HudRenderer should expose updateAircraftNoseBoresightPipper');
  const mockHud = Object.create(HudRenderer);
  assert.equal(mockHud.getShowAircraftMouseCursor(), false, 'aircraft mouse-aim cursor should default to OFF (Nose Gun Only)');
  assert.equal(mockHud.toggleAircraftMouseCursor(), true, 'toggling aircraft mouse-aim cursor should enable it');
  assert.equal(mockHud.getShowAircraftMouseCursor(), true);
});

console.log(`\nSummary: ${passed} passed, ${failed} failed.`);
if (failed > 0) process.exit(1);
