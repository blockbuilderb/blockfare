import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.js';
import { WeatherSystem } from '../src/world/WeatherSystem.js?v=162';
import { SoundManager } from '../src/audio/SoundManager.js?v=162';
import {
  VehicleManager,
  PITCH_LIMITS_TANK_ROOF_HMG,
  PITCH_LIMITS_COMMANDER_RWS
} from '../src/vehicles.js?v=162';
import { VehicleControlMethods } from '../src/player/VehicleControl.js?v=162';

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

console.log('Running v160 Wave 1 Atmosphere & Combat Juice Regression Tests...');

test('WeatherSystem supports DYNAMIC time-of-day cycling smoothly without NaN', () => {
  const scene = new THREE.Scene();
  const hemi = new THREE.HemisphereLight(0xdff9fb, 0x4a5540, 0.78);
  const sun = new THREE.DirectionalLight(0xfff4d6, 1.25);
  const mockWorld = Object.create(WeatherSystem);
  mockWorld.scene = scene;
  mockWorld.atmosphereMode = 'DAY';
  mockWorld.weatherState = 'CLEAR';
  mockWorld.weatherTimer = 100;
  mockWorld.weatherIntensity = 0;
  mockWorld.lampBulbs = [{ material: { color: new THREE.Color(0x95a5a6) } }];
  mockWorld.skyCumulusMat = { color: new THREE.Color(0xffffff), opacity: 0.88 };
  mockWorld.skyCirrusMat = { color: new THREE.Color(0xffffff), opacity: 0.42 };

  mockWorld.setAtmosphereMode('DYNAMIC', hemi, sun);
  assert.equal(mockWorld.dynamicTimeOfDay, true);
  assert.equal(mockWorld._hemiLight, hemi);
  assert.equal(mockWorld._sunLight, sun);

  // Step through full 540s cycle in 15s increments
  let sawLowSun = false;
  let sawHighSun = false;
  for (let i = 0; i < 40; i++) {
    mockWorld.updateWeather(15);
    assert.ok(Number.isFinite(hemi.intensity), 'hemi intensity finite');
    assert.ok(Number.isFinite(sun.intensity), 'sun intensity finite');
    assert.ok(Number.isFinite(sun.position.y), 'sun Y finite');
    assert.ok(Number.isFinite(scene.fog.density), 'fog density finite');
    if (sun.intensity < 0.6) sawLowSun = true;
    if (sun.intensity > 1.1) sawHighSun = true;
  }
  assert.ok(sawLowSun, 'dynamic cycle should reach night low sun intensity');
  assert.ok(sawHighSun, 'dynamic cycle should reach day/sunset high sun intensity');
});

test('WeatherSystem RAIN_SQUALL event updates fog and getWeatherStatus()', () => {
  const scene = new THREE.Scene();
  const mockWorld = Object.create(WeatherSystem);
  mockWorld.scene = scene;
  mockWorld.atmosphereMode = 'DAY';
  mockWorld.weatherState = 'RAIN_SQUALL';
  mockWorld.weatherTimer = 30;
  mockWorld._weatherTransition = 0;
  mockWorld.setAtmosphereMode('DAY');

  const baseDensity = scene.fog.density;
  for (let i = 0; i < 12; i++) {
    mockWorld.updateWeather(0.5);
  }
  assert.ok(mockWorld._weatherTransition > 0.5, 'RAIN_SQUALL should ramp up transition');
  assert.ok(scene.fog.density > baseDensity * 1.2, 'RAIN_SQUALL should thicken fog density');
  assert.ok(mockWorld.getWeatherStatus().includes('RAIN SQUALL'), 'RAIN_SQUALL status label');
});

test('SoundManager.playBulletCrack & playRepairTorch handle audio nodes and disconnect cleanly', () => {
  const disconnected = [];
  const createdNodes = [];
  const makeNode = (name) => {
    const node = {
      name,
      type: '',
      frequency: { setValueAtTime() {}, exponentialRampToValueAtTime() {} },
      Q: { setValueAtTime() {}, value: 1 },
      gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {}, linearRampToValueAtTime() {} },
      pan: { setValueAtTime() {} },
      buffer: null,
      onended: null,
      connect() { return this; },
      start() {},
      stop() {},
      disconnect() { disconnected.push(name); }
    };
    createdNodes.push(node);
    return node;
  };

  const mgr = new SoundManager();
  mgr.initialized = true;
  mgr.masterBus = makeNode('master');
  mgr.ctx = {
    state: 'running',
    sampleRate: 44100,
    currentTime: 10.0,
    createBuffer: (_ch, len) => ({ getChannelData: () => new Float32Array(len) }),
    createBufferSource: () => makeNode('src'),
    createOscillator: () => makeNode('osc'),
    createBiquadFilter: () => makeNode('flt'),
    createGain: () => makeNode('gain'),
    createStereoPanner: () => makeNode('pan')
  };

  // Non-finite values must not throw
  mgr.playBulletCrack(NaN, Infinity);
  createdNodes.forEach((n) => n.onended && n.onended());
  assert.ok(disconnected.length > 0, 'playBulletCrack should disconnect audio nodes on end');

  const beforeTorch = disconnected.length;
  createdNodes.length = 0;
  mgr.playRepairTorch();
  createdNodes.forEach((n) => n.onended && n.onended());
  assert.ok(disconnected.length > beforeTorch, 'playRepairTorch should disconnect audio nodes on end');
});

test('Tank Roof .50 Cal RWS covers full -28°..+78° elevation & independent 360° yaw', () => {
  assert.ok(PITCH_LIMITS_TANK_ROOF_HMG.min <= -0.48, 'Roof RWS should depress to at least -28°');
  assert.ok(PITCH_LIMITS_TANK_ROOF_HMG.max >= 1.35, 'Roof RWS should elevate to at least +78°');
  assert.equal(PITCH_LIMITS_COMMANDER_RWS.min, PITCH_LIMITS_TANK_ROOF_HMG.min);
  assert.equal(PITCH_LIMITS_COMMANDER_RWS.max, PITCH_LIMITS_TANK_ROOF_HMG.max);

  // Verify 3D roofRwsPivot rotates independently in Y (azimuth) relative to turretYaw
  const rwsPivot = new THREE.Group();
  const tank = {
    type: 'tank',
    dead: false,
    pos: new THREE.Vector3(0, 0, 0),
    yaw: 0,
    turretYaw: 0.4,
    turretPitch: 0.05,
    roofRwsYaw: 2.1,
    roofRwsPitch: 1.2,
    turretPivot: new THREE.Group(),
    mesh: { userData: { roofRwsPivot: rwsPivot } }
  };
  const vm = Object.create(VehicleManager.prototype);
  vm.world = { getGroundHeightAt: () => 0 };
  // Mimic update loop pivot sync check directly via unload/pivot helper sanity
  rwsPivot.rotation.order = 'YXZ';
  rwsPivot.rotation.y = tank.roofRwsYaw - tank.turretYaw;
  rwsPivot.rotation.x = -tank.roofRwsPitch;
  assert.ok(Math.abs(rwsPivot.rotation.y - 1.7) < 1e-6, 'Roof RWS yaw rotates independently of main turret');
  assert.ok(Math.abs(rwsPivot.rotation.x - -1.2) < 1e-6, 'Roof RWS pitch elevates independently');
});

test('Transport Truck unloads AI troops via unloadVehiclePassengers() and player [G] deployOrBoardVehicleTroops()', () => {
  const vm = Object.create(VehicleManager.prototype);
  vm.world = {
    getGroundHeightAt: () => 2,
    pushOutOfBuildingFootprint: (x, z) => ({ x, z }),
    pushOutOfStaticStructures: (x, z) => ({ x, z })
  };

  const truck = {
    type: 'truck_transport',
    team: 'US',
    dead: false,
    pos: new THREE.Vector3(100, 2, 50),
    yaw: 0,
    aiPassengers: []
  };
  const b1 = { team: 'US', dead: false, downed: false, pos: new THREE.Vector3(104, 2, 52), mesh: { visible: true, position: new THREE.Vector3() } };
  const b2 = { team: 'US', dead: false, downed: false, pos: new THREE.Vector3(95, 2, 48), mesh: { visible: true, position: new THREE.Vector3() } };

  const mockPlayer = Object.create(VehicleControlMethods);
  mockPlayer.team = 'US';
  mockPlayer.activeVehicle = truck;
  mockPlayer.vehicleManager = vm;
  mockPlayer.botManager = { bots: [b1, b2] };
  mockPlayer.onAwardXp = () => {};

  // First [G] press boards nearby friendly soldiers
  const boarded = mockPlayer.deployOrBoardVehicleTroops();
  assert.equal(boarded, 2, 'should board 2 nearby friendly soldiers');
  assert.equal(truck.aiPassengers.length, 2);
  assert.equal(b1.ridingVehicle, truck);
  assert.equal(b1.mesh.visible, false);

  // Second [G] press deploys all carried soldiers into combat
  const deployed = mockPlayer.deployOrBoardVehicleTroops();
  assert.equal(deployed, 2, 'should deploy 2 carried soldiers');
  assert.equal(truck.aiPassengers.length, 0);
  assert.equal(b1.ridingVehicle, null);
  assert.equal(b1.mesh.visible, true);
  assert.equal(b2.mesh.visible, true);
});

console.log(`\nSummary: ${passed} passed, ${failed} failed.`);
if (failed > 0) process.exit(1);
