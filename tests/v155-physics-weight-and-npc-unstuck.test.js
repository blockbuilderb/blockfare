import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.js';
import { SightlineMethods } from '../src/bots/SightlineSystem.js?v=156';
import { VehicleControlMethods } from '../src/player/VehicleControl.js?v=156';
import { createVehicleMesh } from '../src/models/vehicle-model.js?v=156';
import { SHARED_ACCESSORY_MAT } from '../src/models/soldier-accessories.js?v=156';
import { createSoldierMesh } from '../src/models/soldier-model.js?v=156';

describe('v155: Physics Weight/Inertia & NPC Obstacle Awareness', () => {
  test('isPointBlocked detects static structures (towers/fences/hangars) and ignores non-solid props', () => {
    const voxels = new Map();
    voxels.set('2,1,2', { type: 'grass_tuft', isProp: true });
    voxels.set('5,1,5', { type: 'concrete', isProp: false });

    const ctx = {
      world: {
        voxels,
        key: (gx, gy, gz) => `${gx},${gy},${gz}`,
        worldToGrid: (x, y, z) => ({
          gx: Math.round(x),
          gy: Math.round(y),
          gz: Math.round(z)
        }),
        getVoxel: (gx, gy, gz) => voxels.get(`${gx},${gy},${gz}`) || null,
        isInsideBuildingOrContainer: () => false,
        isInsideStaticStructure: (wx, wz, pad) =>
          wx >= 10 - pad && wx <= 14 + pad && wz >= 10 - pad && wz <= 14 + pad
      }
    };

    // Decorative prop voxel must NOT block bot pathing
    assert.equal(SightlineMethods.isPointBlocked.call(ctx, 2, 0.25, 2, 0.1), false);
    // Solid concrete voxel MUST block bot pathing
    assert.equal(SightlineMethods.isPointBlocked.call(ctx, 5, 0.25, 5, 0.1), true);
    // Static structure box (e.g., ATC tower / fence / guard booth) MUST block bot pathing
    assert.equal(SightlineMethods.isPointBlocked.call(ctx, 12, 0, 12, 0.4), true);
    // Open ground outside structures must remain clear
    assert.equal(SightlineMethods.isPointBlocked.call(ctx, -10, 0, -10, 0.4), false);
  });

  test('helicopter starts, stops, and turns obey heavy rotorcraft spool and rotational inertia', () => {
    const makeHeli = (role) => ({
      isAircraft: true,
      isHelicopter: true,
      aircraftRole: role,
      team: 'US',
      hp: 1200,
      maxHp: 1200,
      speed: 68,
      maxSpeed: 84,
      yaw: 0,
      pitch: 0,
      roll: 0,
      pos: new THREE.Vector3(0, 30, 0),
      velVector: new THREE.Vector3(),
      mesh: { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() }
    });

    const runStep = (v, keys, yawCmd, dt = 0.05) => {
      const ctrl = {
        keys,
        yaw: yawCmd,
        pitch: 0,
        pos: new THREE.Vector3(),
        camera: new THREE.PerspectiveCamera(75, 16 / 9, 0.42, 5000),
        cameraShake: 0,
        thirdPersonVehicle: true,
        vehicleCameraMode: 'CHASE_3P',
        mouseAimWorldPoint: new THREE.Vector3(),
        isModalOpen: () => false,
        aircraftCollisionAvoidance: true,
        vehicleSeatIndex: 0,
        world: { getGroundHeightAt: () => 0 },
        getHeliSupportHeightAt: () => 0,
        resolveCameraWallCollision: (_a, b) => b,
        computeVehicleAimTarget: () => new THREE.Vector3(0, 30, -100),
        updateGunshipOrbitVisualizer: () => {},
        updateRunwayFlightDirector: () => {},
        updateVehicleBombImpactVisual: () => {},
        addShake: () => {},
        updateAircraftControl: VehicleControlMethods.updateAircraftControl
      };
      ctrl.updateAircraftControl(dt, v);
    };

    const transport = makeHeli('heli_transport');
    const attack = makeHeli('heli_attack');

    // Command a sharp turn + forward acceleration for 1 step (50ms)
    runStep(transport, { KeyW: true, Space: true }, 1.0, 0.05);
    runStep(attack, { KeyW: true, Space: true }, 1.0, 0.05);

    // Neither helicopter should snap to target yaw (1.0 rad) or top speed in 50ms
    assert.ok(transport.yaw > 0 && transport.yaw < 0.05, `transport yaw=${transport.yaw}`);
    assert.ok(attack.yaw > 0 && attack.yaw < 0.06, `attack yaw=${attack.yaw}`);
    // Heavier transport helicopter must turn more slowly than agile attack helicopter
    assert.ok(transport._heliYawRate < attack._heliYawRate, 'transport should have heavier yaw inertia than attack heli');
    // Rotor thrust should spool gradually rather than snapping to max in 50ms
    assert.ok(transport._heliRotorThrust > 9.81 && transport._heliRotorThrust < 12.0);
  });

  test('motorcycles and scooters expose frontSteerPivot and kickstandPivot for wheel steering and parked lean', () => {
    const bike = createVehicleMesh({ type: 'bike', bikeSubKind: 'military_recon', team: 'US' });
    assert.ok(bike.group.userData.frontSteerPivot, 'motorcycle must have frontSteerPivot');
    assert.ok(bike.group.userData.kickstandPivot, 'motorcycle must have kickstandPivot');

    const scooter = createVehicleMesh({ type: 'bike', bikeSubKind: 'scooter_g4max', team: 'US' });
    assert.ok(scooter.group.userData.frontSteerPivot, 'scooter must have frontSteerPivot');
    assert.ok(scooter.group.userData.kickstandPivot, 'scooter must have kickstandPivot');
  });

  test('soldier overlay and accessory materials enable polygonOffset to prevent distant z-fighting', () => {
    assert.equal(SHARED_ACCESSORY_MAT.polygonOffset, true);
    assert.ok(SHARED_ACCESSORY_MAT.polygonOffsetFactor < 0);

    const s = createSoldierMesh('US', 'MEDIC', 'COMMANDER', 'modern');
    let offsetMatCount = 0;
    (s.group || s.root || s).traverse((obj) => {
      if (obj.isMesh && obj.material && obj.material.polygonOffset) {
        offsetMatCount++;
      }
    });
    assert.ok(offsetMatCount >= 3, `expected >=3 polygonOffset overlay meshes on soldier, got ${offsetMatCount}`);
  });
});
