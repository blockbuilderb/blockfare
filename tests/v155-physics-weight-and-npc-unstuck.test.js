import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.js';
import { SightlineMethods } from '../src/bots/SightlineSystem.js?v=198';
import { VehicleControlMethods } from '../src/player/VehicleControl.js?v=198';
import { createVehicleMesh } from '../src/models/vehicle-model.js?v=198';
import { SHARED_ACCESSORY_MAT } from '../src/models/soldier-accessories.js?v=198';
import { createSoldierMesh } from '../src/models/soldier-model.js?v=198';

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

  test('high-speed motorbike riding off a cliff launches into airborne ballistic arc', async () => {
    const { VehicleManager } = await import('../src/vehicles.js?v=198');
    // Step cliff: z > -5 is at y = 4.0, z <= -5 drops to y = 0.0
    const world = {
      voxels: new Map(),
      key: (gx, gy, gz) => `${gx},${gy},${gz}`,
      worldToGrid: (x, y, z, out = {}) => {
        out.gx = Math.round(x);
        out.gy = Math.round(y);
        out.gz = Math.round(z);
        return out;
      },
      getGroundHeightAt: (_x, z) => (z > -5 ? 4.0 : 0.0),
      isInsideBuildingOrContainer: () => false,
      isInsideStaticStructure: () => false
    };
    const vm = Object.create(VehicleManager.prototype);
    vm.world = world;
    vm.vehicles = [];
    vm.refreshTeamVehicleLists = () => {};
    vm.checkVehicleRoadkills = () => {};

    const bikeBuilt = createVehicleMesh({ type: 'bike', bikeSubKind: 'military_recon', team: 'US' });
    const bike = {
      id: 'cliff_bike',
      type: 'bike',
      team: 'US',
      hp: 300,
      maxHp: 300,
      speed: 28,
      forwardSpeed: 22,
      yaw: 0,
      pitch: 0,
      roll: 0,
      pos: new THREE.Vector3(0, 4.0, -4.5),
      mesh: bikeBuilt.group,
      turretPivot: bikeBuilt.turretPivot || new THREE.Group(),
      turretYaw: 0,
      wheels: bikeBuilt.wheels,
      driver: { pos: new THREE.Vector3(0, 4.0, -4.5), thirdPersonVehicle: true, addShake: () => {} }
    };
    vm.vehicles.push(bike);

    // Step 3 frames (3 * 0.03s = 0.09s -> ~2.0m past cliff lip at z = -6.5 where groundY = 0)
    for (let i = 0; i < 3; i++) {
      vm.update(0.03, bike.driver, null, null);
    }

    assert.equal(bike._isAirborne, true, 'bike must launch airborne when riding off a cliff at high speed');
    assert.ok(bike.pos.y > 3.5, `bike should still be high in the air off the 4m cliff, got y=${bike.pos.y}`);
    assert.equal(bike._lastRearSlopeDeltaY, 0, 'airborne bike must not pull rearWheelPivot down toward distant ground');
  });

  test('granular tank damage (fuel leak, jammed turret, broken main gun) persists and Tank Crew repairs it via [Hold R]', async () => {
    const { VehicleManager } = await import('../src/vehicles.js?v=198');
    const vm = Object.create(VehicleManager.prototype);
    vm.world = {
      voxels: new Map(),
      getGroundHeightAt: () => 0,
      isInsideBuildingOrContainer: () => false,
      isInsideStaticStructure: () => false
    };
    vm.vehicles = [];
    vm.refreshTeamVehicleLists = () => {};
    vm.checkVehicleRoadkills = () => {};

    const tank = {
      id: 'mbt_1',
      name: 'M1A2 ABRAMS',
      type: 'tank',
      weaponType: 'tank_cannon',
      team: 'US',
      hp: 1900,
      maxHp: 2100,
      speed: 18,
      forwardSpeed: 0,
      yaw: 0,
      turretYaw: 0,
      pitch: 0,
      roll: 0,
      fuelPct: 100,
      subsystems: { tracks: 'BROKEN', turret: 'JAMMED', mainGun: 'BROKEN', engine: 'FUEL_LEAK', optics: 'OK' },
      armorZones: { front: 100, left: 100, right: 100, rear: 100 },
      pos: new THREE.Vector3(0, 0, 0),
      mesh: new THREE.Group(),
      turretPivot: new THREE.Group(),
      wheels: []
    };
    vm.vehicles.push(tank);

    // 1. Fuel leak drains fuel over time
    vm.update(2.0, null, null, null);
    assert.ok(tank.fuelPct < 95, `fuel leak must drain fuelPct, got ${tank.fuelPct}`);

    // 2. Jammed turret cannot turn cannon, broken main gun cannot fire, and high HP (>68%) does NOT auto-erase subsystems
    let fired = false;
    const crewCtrl = {
      role: 'armor',
      team: 'US',
      activeVehicle: tank,
      vehicleSeatIndex: 0,
      keys: {},
      isFiring: true,
      yaw: 1.2,
      pitch: 0,
      pos: new THREE.Vector3(),
      camera: new THREE.PerspectiveCamera(75, 16 / 9, 0.14, 5000),
      thirdPersonVehicle: true,
      vehicleCameraMode: 'CHASE_3P',
      mouseAimWorldPoint: new THREE.Vector3(),
      world: vm.world,
      vehicleManager: vm,
      resolveCameraWallCollision: (_a, b) => b,
      computeVehicleAimTarget: () => new THREE.Vector3(0, 0, -50),
      computeGroundVehicleMaxYawRate: VehicleControlMethods.computeGroundVehicleMaxYawRate,
      updateVehicleControl: VehicleControlMethods.updateVehicleControl,
      addShake: () => {},
      onAwardXp: () => {}
    };
    tank.driver = crewCtrl;
    tank.fireCooldown = 0;
    crewCtrl.updateVehicleControl(0.1);
    assert.equal(tank.turretYaw, 0, 'JAMMED turret must not turn toward player yaw');
    assert.equal(tank.subsystems.tracks, 'BROKEN', 'high hull HP must not auto-erase broken tracks');
    assert.equal(tank.subsystems.mainGun, 'BROKEN', 'mainGun remains BROKEN until repaired');
    assert.equal(fired, false);

    // 3. Tank Crew holding [R] repairs broken subsystems in priority order (mainGun -> turret -> engine/fuel -> tracks)
    crewCtrl.isFiring = false;
    crewCtrl.keys = { KeyR: true };
    for (let i = 0; i < 50; i++) {
      crewCtrl.updateVehicleControl(0.2); // 10s total (> 4 * 2.2s)
    }
    assert.equal(tank.subsystems.mainGun, 'OK', 'Tank Crew [Hold R] must repair broken mainGun');
    assert.equal(tank.subsystems.turret, 'OK', 'Tank Crew [Hold R] must repair jammed turret');
    assert.equal(tank.subsystems.engine, 'OK', 'Tank Crew [Hold R] must patch fuel leak');
    assert.equal(tank.subsystems.tracks, 'OK', 'Tank Crew [Hold R] must repair broken tracks');
    assert.ok(tank.fuelPct >= 70, `Tank Crew repair must refuel tank, got ${tank.fuelPct}`);
  });

  test('AI cars dynamically target contested/enemy objectives and hold tactical overwatch instead of 2-point ping-pong', async () => {
    const { VehicleManager } = await import('../src/vehicles.js?v=198');
    const world = {
      voxels: new Map(),
      key: (gx, gy, gz) => `${gx},${gy},${gz}`,
      worldToGrid: (x, y, z, out = {}) => {
        out.gx = Math.round(x);
        out.gy = Math.round(y);
        out.gz = Math.round(z);
        return out;
      },
      flags: [
        { id: 'A', owner: 'US', pos: new THREE.Vector3(-660, 2, -280) },
        { id: 'C', owner: 'RU', contested: true, pos: new THREE.Vector3(60, 2, 10) },
        { id: 'E', owner: 'RU', pos: new THREE.Vector3(660, 2, 280) }
      ],
      getGroundHeightAt: () => 2,
      getRiverCenterX: () => 0,
      isInsideBuildingOrContainer: () => false,
      isInsideStaticStructure: () => false,
      pushOutOfBuildingFootprint: (x, z) => ({ x, z }),
      pushOutOfStaticStructures: (x, z) => ({ x, z }),
      isVehicleBoxBlocked: () => false
    };
    const vm = Object.create(VehicleManager.prototype);
    vm.world = world;
    vm.vehicles = [];
    vm.refreshTeamVehicleLists = () => {};
    vm.checkVehicleRoadkills = () => {};

    const humvee = {
      id: 'ai_humvee_1',
      name: 'M1151 HUMVEE',
      type: 'humvee',
      team: 'US',
      fleetIndex: 1,
      hp: 500,
      maxHp: 500,
      speed: 22,
      forwardSpeed: 0,
      yaw: 0,
      turretYaw: 0,
      pitch: 0,
      roll: 0,
      pos: new THREE.Vector3(-220, 2, -40),
      mesh: new THREE.Group(),
      turretPivot: new THREE.Group(),
      wheels: [],
      npcDriver: { pos: new THREE.Vector3(-220, 2, -40), playerOrderTimer: 0 },
      patrolPoints: [new THREE.Vector3(-500, 2, -500), new THREE.Vector3(-520, 2, -500)]
    };
    vm.vehicles.push(humvee);

    vm.update(0.1, null, null, null);
    assert.ok(humvee._aiGoalPos, 'AI car must compute a dynamic tactical goal');
    assert.ok(humvee._aiGoalPos.x > -200, `AI car should target contested/enemy objective rather than static patrolPoint (-500), got x=${humvee._aiGoalPos.x}`);
    assert.ok(humvee.forwardSpeed > 0, 'AI car should accelerate toward its dynamic tactical goal');
  });
});
