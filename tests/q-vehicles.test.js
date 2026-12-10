import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.js';
import { VehicleManager } from '../src/vehicles.js?v=210';
import { VehicleControlMethods } from '../src/player/VehicleControl.js?v=210';

function makeStubScene() {
  const children = [];
  return {
    children,
    add(obj) {
      children.push(obj);
    },
    remove(obj) {
      const idx = children.indexOf(obj);
      if (idx !== -1) children.splice(idx, 1);
    }
  };
}

function makeStubWorld() {
  return {
    flags: [],
    voxels: new Map(),
    getGroundHeightAt: () => 0,
    spawnExplosionVisual: () => {},
    spawnDebris: () => {},
    explodeAt: () => {}
  };
}

function makeDisposableMesh(shared = false) {
  let geoDisposed = 0;
  let matDisposed = 0;
  const geo = {
    userData: shared ? { shared: true } : {},
    dispose() {
      geoDisposed++;
    }
  };
  const mat = {
    userData: shared ? { shared: true } : {},
    dispose() {
      matDisposed++;
    }
  };
  const group = new THREE.Group();
  const child = {
    geometry: geo,
    material: mat,
    traverse(fn) {
      fn(this);
    }
  };
  group.traverse = (fn) => {
    fn(group);
    fn(child);
  };
  return {
    mesh: group,
    get geoDisposed() {
      return geoDisposed;
    },
    get matDisposed() {
      return matDisposed;
    }
  };
}

describe('VehicleManager & VehicleControl code quality regressions', () => {
  it('dispose() removes meshes and disposes non-shared geometries/materials only', () => {
    const scene = makeStubScene();
    const vm = Object.create(VehicleManager.prototype);
    vm.scene = scene;
    vm.world = makeStubWorld();
    vm.activeWrecks = [];
    vm.pilotSupportRequests = { US: [{ id: 1 }], RU: [] };
    vm.boardableGroundByTeam = { US: [{}], RU: [] };
    vm.activeGroundTargetsByTeam = { US: [], RU: [{}] };
    vm.activeAircraftByTeam = { US: [{}], RU: [] };

    const uniqueAsset = makeDisposableMesh(false);
    const sharedAsset = makeDisposableMesh(true);
    scene.add(uniqueAsset.mesh);
    scene.add(sharedAsset.mesh);

    const npc = { drivingVehicle: true };
    const pax = { ridingVehicle: true };
    vm.vehicles = [
      {
        id: 'v1',
        mesh: uniqueAsset.mesh,
        npcDriver: npc,
        aiPassengers: [pax],
        crewSeats: [{}],
        driver: {}
      },
      {
        id: 'v2',
        mesh: sharedAsset.mesh,
        npcDriver: null,
        aiPassengers: [],
        crewSeats: []
      }
    ];

    vm.dispose();

    assert.equal(vm.vehicles.length, 0);
    assert.equal(scene.children.length, 0);
    assert.equal(uniqueAsset.geoDisposed, 1);
    assert.equal(uniqueAsset.matDisposed, 1);
    assert.equal(sharedAsset.geoDisposed, 0);
    assert.equal(sharedAsset.matDisposed, 0);
    assert.equal(npc.drivingVehicle, null);
    assert.equal(pax.ridingVehicle, null);
    assert.equal(vm.boardableGroundByTeam.US.length, 0);
  });

  it('resetForNewRound() disposes temporary spawns and resets _killCredited and respawn payment flags', () => {
    const scene = makeStubScene();
    const vm = Object.create(VehicleManager.prototype);
    vm.scene = scene;
    vm.world = makeStubWorld();
    vm.activeWrecks = [];
    vm.isB2UnlockedForTeam = () => false;

    const tempAsset = makeDisposableMesh(false);
    scene.add(tempAsset.mesh);

    const baseVehicle = {
      id: 'us_tank_1',
      type: 'tank',
      team: 'US',
      maxHp: 1200,
      hp: 0,
      dead: true,
      _killCredited: true,
      shotDownAttacker: { attackerName: 'Bot' },
      replacementTicketPaid: true,
      replacementFundsPaid: true,
      pos: new THREE.Vector3(50, 0, 50),
      spawnPos: new THREE.Vector3(0, 0, 0),
      spawnYaw: 0,
      mesh: new THREE.Group()
    };
    const tempVehicle = {
      id: 'ride_heli_1',
      isTemporaryRide: true,
      mesh: tempAsset.mesh
    };
    vm.vehicles = [baseVehicle, tempVehicle];

    vm.resetForNewRound();

    assert.equal(vm.vehicles.length, 1);
    assert.equal(tempAsset.geoDisposed, 1);
    assert.equal(tempAsset.matDisposed, 1);
    assert.equal(scene.children.length, 0);
    assert.equal(baseVehicle._killCredited, false);
    assert.equal(baseVehicle.shotDownAttacker, null);
    assert.equal(baseVehicle.replacementTicketPaid, false);
    assert.equal(baseVehicle.replacementFundsPaid, false);
    assert.equal(baseVehicle.dead, false);
  });

  it('finalizeShotDownCrash() clears stale driver HUD/seat state, crewSeats, aiPassengers, and npcDriver', () => {
    const scene = makeStubScene();
    const vm = Object.create(VehicleManager.prototype);
    vm.scene = scene;
    vm.world = makeStubWorld();
    vm.activeWrecks = [];
    vm.vehicles = [];
    vm.spawnVehicleWreck = () => null;

    const canopyPart = { visible: false };
    const driver = {
      pos: new THREE.Vector3(10, 50, 10),
      activeVehicle: null,
      vehicleSeatIndex: 1,
      sensorMode: 'FLIR',
      nvgActive: true,
      aircraftLockTarget: { id: 'tgt' },
      aircraftLockProgress: 0.9,
      aircraftCcipPoint: new THREE.Vector3(1, 2, 3),
      aircraftLeadData: { dist: 100 },
      aircraftRadarGimbalExceeded: true,
      ccipMarkerMesh: { visible: true },
      _gunshipOrbitVisGroup: { visible: true },
      _runwayAssistVisGroup: { visible: true },
      viewModelGroup: { visible: false },
      takeDamageCalls: 0,
      takeDamage() {
        this.takeDamageCalls++;
      }
    };
    const pax = { ridingVehicle: true };
    const npc = { drivingVehicle: true };
    const plane = {
      id: 'us_cas_1',
      name: 'A-10C',
      team: 'US',
      type: 'plane',
      isAircraft: true,
      aircraftRole: 'cas',
      dead: false,
      isShotDown: true,
      pos: new THREE.Vector3(10, 2, 10),
      mesh: { visible: true, userData: { cockpitCanopyParts: [canopyPart] } },
      driver,
      npcDriver: npc,
      crewSeats: [driver, null],
      aiPassengers: [pax]
    };
    driver.activeVehicle = plane;

    vm.finalizeShotDownCrash(plane);

    assert.equal(plane.driver, null);
    assert.equal(driver.activeVehicle, null);
    assert.equal(driver.vehicleSeatIndex, 0);
    assert.equal(driver.sensorMode, 'OFF');
    assert.equal(driver.nvgActive, false);
    assert.equal(driver.aircraftLockTarget, null);
    assert.equal(driver.aircraftLockProgress, 0);
    assert.equal(driver.aircraftCcipPoint, null);
    assert.equal(driver.aircraftLeadData, null);
    assert.equal(driver.aircraftRadarGimbalExceeded, false);
    assert.equal(driver.ccipMarkerMesh.visible, false);
    assert.equal(driver._gunshipOrbitVisGroup.visible, false);
    assert.equal(driver._runwayAssistVisGroup.visible, false);
    assert.equal(driver.viewModelGroup.visible, true);
    assert.equal(canopyPart.visible, true);
    assert.deepEqual(plane.crewSeats, [null, null]);
    assert.equal(plane.aiPassengers.length, 0);
    assert.equal(pax.ridingVehicle, null);
    assert.equal(npc.drivingVehicle, null);
    assert.equal(plane.npcDriver, null);
    assert.equal(driver.takeDamageCalls, 1);
  });

  it('updateVehicleControl() dead-vehicle path clears stale crew/HUD state without throwing when viewModelGroup is null', () => {
    const deadVeh = {
      dead: true,
      driver: null,
      crewSeats: [null, null]
    };
    const player = {
      ...VehicleControlMethods,
      activeVehicle: deadVeh,
      vehicleSeatIndex: 1,
      sensorMode: 'THERMAL',
      nvgActive: true,
      aircraftLockTarget: { id: 'x' },
      aircraftLockProgress: 0.7,
      aircraftCcipPoint: new THREE.Vector3(),
      aircraftLeadData: { ok: true },
      aircraftRadarGimbalExceeded: true,
      ccipMarkerMesh: { visible: true },
      _gunshipOrbitVisGroup: { visible: true },
      _runwayAssistVisGroup: { visible: true },
      viewModelGroup: null
    };
    deadVeh.driver = player;
    deadVeh.crewSeats[1] = player;

    player.updateVehicleControl(0.016);

    assert.equal(player.activeVehicle, null);
    assert.equal(player.vehicleSeatIndex, 0);
    assert.equal(deadVeh.driver, null);
    assert.equal(deadVeh.crewSeats[1], null);
    assert.equal(player.sensorMode, 'OFF');
    assert.equal(player.nvgActive, false);
    assert.equal(player.aircraftLockTarget, null);
    assert.equal(player.aircraftLockProgress, 0);
    assert.equal(player.aircraftCcipPoint, null);
    assert.equal(player.aircraftLeadData, null);
    assert.equal(player.aircraftRadarGimbalExceeded, false);
    assert.equal(player.ccipMarkerMesh.visible, false);
  });

  it('resolveCameraWallCollision() returns distinct Vector3 instances across calls', () => {
    const ctx = {
      ...VehicleControlMethods,
      world: {
        getGroundHeightAt: () => 0,
        raycastVoxel: () => null
      }
    };
    const p1 = new THREE.Vector3(0, 2, 0);
    const d1 = new THREE.Vector3(0, 3, 5);
    const d2 = new THREE.Vector3(4, 3, 5);
    const out1 = ctx.resolveCameraWallCollision(p1, d1, 0.4);
    const out2 = ctx.resolveCameraWallCollision(p1, d2, 0.4);
    assert.notEqual(out1, out2);
    assert.equal(out1.x, 0);
    assert.equal(out2.x, 4);
  });

  it('stepAiGroundRide() guards missing pickupPos without throwing', () => {
    const vm = Object.create(VehicleManager.prototype);
    vm.world = makeStubWorld();
    const v = {
      pos: new THREE.Vector3(0, 0, 0),
      rideTask: { active: true, phase: 'APPROACHING_PICKUP', pickupPos: null, destPos: null }
    };
    assert.doesNotThrow(() => vm.stepAiGroundRide(v, 0.016, null));
  });
});
