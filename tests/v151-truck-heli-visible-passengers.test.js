import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.js';
import {
  createVehicleMesh,
  syncVehicleOccupantMeshes
} from '../src/models/vehicle-model.js?v=174';

describe('v151 — Visible Seated Crew & Exact Passenger Counts in 6x6 Trucks & Helicopters', () => {
  test('1. 6x6 Troop Truck displays exact 0..8 soldiers in the rear bed, cab driver, roof gunner & US/RU helmets', () => {
    for (const team of ['US', 'RU']) {
      const built = createVehicleMesh({ type: 'truck_transport', team });
      const mesh = built.group;
      const slots = mesh.userData.occupantSlots;
      assert.ok(slots && slots.kind === 'truck6x6', `${team} 6x6 truck exposes occupantSlots`);
      assert.equal(slots.rearTroops.length, 8, `${team} 6x6 truck has 8 individual rear bench soldier slots`);

      // Empty parked truck starts with all 10 occupant meshes hidden (zero extra draw calls!)
      for (const m of slots.all) {
        assert.equal(m.visible, false, 'Empty parked truck keeps occupant meshes hidden');
      }

      const veh = {
        type: 'truck_transport',
        team,
        dead: false,
        pos: new THREE.Vector3(0, 0, 0),
        mesh,
        driver: null,
        npcDriver: { id: 'bot_drv' },
        crewSeats: new Array(10).fill(null),
        aiPassengers: []
      };
      const observer = {
        dead: false,
        pos: new THREE.Vector3(15, 1.65, 15),
        activeVehicle: null
      };

      // Sweep 0..8 AI passengers boarding the back of the 6x6 truck and verify exact 1-to-1 rear soldier count!
      for (let count = 0; count <= 8; count++) {
        veh.aiPassengers = Array.from({ length: count }, (_, i) => ({ id: `pax_${i}` }));
        syncVehicleOccupantMeshes(veh, observer);

        assert.equal(slots.driver.visible, true, 'Cab driver is visible when NPC driver is driving');
        assert.equal(slots.roofGunner.visible, false, 'Roof gunner stays hidden while seat [F2] is empty');
        const litRear = slots.rearTroops.filter((m) => m.visible).length;
        assert.equal(
          litRear,
          count,
          `${team} 6x6 truck displays exactly ${count} visible soldiers in the back when ${count} troops are aboard`
        );
        assert.equal(veh.visibleRearTroopCount, count);
      }

      // 9th AI passenger (or human/remote seat [F2] gunner) mans the roof .50 Cal / Kord skate-ring!
      veh.aiPassengers = Array.from({ length: 9 }, (_, i) => ({ id: `pax_${i}` }));
      syncVehicleOccupantMeshes(veh, observer);
      assert.equal(slots.roofGunner.visible, true, '9th squad soldier mans the roof skate-ring MG');
      assert.equal(slots.rearTroops.filter((m) => m.visible).length, 8);

      // Local player driving in COCKPIT_1P hides own cab-driver mesh so 1P view never clips, while keeping rear troops visible!
      const localDriver = {
        dead: false,
        pos: new THREE.Vector3(0, 0, 0),
        activeVehicle: veh,
        vehicleSeatIndex: 0,
        vehicleCameraMode: 'COCKPIT_1P',
        thirdPersonVehicle: false
      };
      veh.driver = localDriver;
      veh.npcDriver = null;
      veh.aiPassengers = [{ id: 'p1' }, { id: 'p2' }, { id: 'p3' }];
      syncVehicleOccupantMeshes(veh, localDriver);
      assert.equal(slots.driver.visible, false, 'Local 1P driver mesh hides cleanly in COCKPIT_1P');
      assert.equal(slots.rearTroops.filter((m) => m.visible).length, 3, '3 rear soldiers remain visible');

      // Capturing truck for the opposite team dynamically swaps seated troop helmet/uniform geometry!
      const prevGeo = slots.rearTroops[0].geometry;
      veh.team = team === 'US' ? 'RU' : 'US';
      syncVehicleOccupantMeshes(veh, observer);
      assert.notEqual(
        slots.rearTroops[0].geometry,
        prevGeo,
        'Capturing truck swaps seated soldier geometry between US blue-helmet and RU red-helmet meshes'
      );
    }
  });

  test('2. Transport Helicopter (UH-60M / Mi-8) & Attack Helicopter (Apache / Ka-52) show seated pilots, door gunners & exact cabin troops', () => {
    for (const team of ['US', 'RU']) {
      const builtTrans = createVehicleMesh({
        type: 'plane',
        isAircraft: true,
        isHelicopter: true,
        aircraftRole: 'heli_transport',
        team
      });
      const tSlots = builtTrans.group.userData.occupantSlots;
      assert.ok(tSlots && tSlots.kind === 'heli_transport', `${team} transport heli exposes occupantSlots`);
      assert.equal(tSlots.cabinTroops.length, 6, `${team} transport heli has 6 open-cabin troop slots`);

      const heli = {
        isAircraft: true,
        isHelicopter: true,
        aircraftRole: 'heli_transport',
        team,
        dead: false,
        pos: new THREE.Vector3(0, 35, 0),
        mesh: builtTrans.group,
        driver: null,
        aiPilotActive: false,
        crewSeats: new Array(8).fill(null),
        aiPassengers: []
      };
      const groundWatcher = {
        dead: false,
        pos: new THREE.Vector3(0, 1.65, 25),
        activeVehicle: null
      };

      // Unoccupied parked heli at helipad has 0 visible soldiers
      syncVehicleOccupantMeshes(heli, groundWatcher);
      assert.equal(tSlots.all.filter((m) => m.visible).length, 0, 'Parked empty transport heli shows 0 soldiers');

      // Player piloting Airlift mission with 0..6 boarded AI Recon/Assault soldiers in the open cabin
      const pilotPlayer = {
        dead: false,
        pos: new THREE.Vector3(0, 35, 0),
        activeVehicle: heli,
        vehicleSeatIndex: 0,
        vehicleCameraMode: 'CHASE_3P',
        thirdPersonVehicle: true
      };
      heli.driver = pilotPlayer;
      for (let pax = 0; pax <= 6; pax++) {
        heli.aiPassengers = Array.from({ length: pax }, (_, i) => ({ id: `air_pax_${i}` }));
        syncVehicleOccupantMeshes(heli, pilotPlayer);
        assert.equal(tSlots.pilot.visible, true, 'Pilot visible in 3P Chase view');
        assert.equal(
          tSlots.cabinTroops.filter((m) => m.visible).length,
          pax,
          `${team} transport heli shows exact ${pax} seated soldiers in the open cabin`
        );
      }

      // Player riding as Door Gunner [F2] on AI Airlift Ride in 3P Chase sees Pilot, Co-Pilot & Left Door Gunner!
      pilotPlayer.vehicleSeatIndex = 1;
      heli.rideTask = { active: true, phase: 'EN_ROUTE_TO_DEST' };
      heli.aiPassengers = [{ id: 'sniper_buddy' }, { id: 'medic_buddy' }];
      syncVehicleOccupantMeshes(heli, pilotPlayer);
      assert.equal(tSlots.pilot.visible, true);
      assert.equal(tSlots.coPilot.visible, true);
      assert.equal(tSlots.leftGunner.visible, true, 'Door gunner visible at port M134/PKT minigun');
      assert.equal(tSlots.cabinTroops.filter((m) => m.visible).length, 2);

      // Attack Helicopter (AH-64E Apache / Ka-52 Alligator) shows Pilot + CPG Gunner in 3P and hides in 1P Cockpit
      const builtAtk = createVehicleMesh({
        type: 'plane',
        isAircraft: true,
        isHelicopter: true,
        aircraftRole: 'heli_attack',
        team
      });
      const aSlots = builtAtk.group.userData.occupantSlots;
      assert.ok(aSlots && aSlots.kind === 'heli_attack');
      const atkHeli = {
        isAircraft: true,
        isHelicopter: true,
        aircraftRole: 'heli_attack',
        team,
        dead: false,
        pos: new THREE.Vector3(0, 45, 0),
        mesh: builtAtk.group,
        aiPilotActive: true,
        crewSeats: [null, null]
      };
      syncVehicleOccupantMeshes(atkHeli, groundWatcher);
      assert.equal(aSlots.pilot.visible, true);
      assert.equal(aSlots.cpgGunner.visible, true);

      const atkPilot1P = {
        dead: false,
        pos: new THREE.Vector3(0, 45, 0),
        activeVehicle: atkHeli,
        vehicleSeatIndex: 0,
        vehicleCameraMode: 'COCKPIT_1P',
        thirdPersonVehicle: false
      };
      atkHeli.driver = atkPilot1P;
      syncVehicleOccupantMeshes(atkHeli, atkPilot1P);
      assert.equal(aSlots.pilot.visible, false, 'Attack heli hides cockpit crew in 1P Cockpit view');
      assert.equal(aSlots.cpgGunner.visible, false);
    }
  });
});
