import * as THREE from '../vendor/three.module.js';
import { sound } from './audio.js?v=219';
import { VEHICLE_STATS, ECONOMY, PROJECTILES } from './config.js?v=219';
import {
  VEHICLE_DEFS,
  MEDIEVAL_VEHICLE_DEFS,
  JURASSIC_VEHICLE_DEFS
} from './assets/vehicle-defs.js?v=219';
import {
  createVehicleMesh,
  syncMotoWheeliePose,
  syncVehicleOccupantMeshes
} from './models/vehicle-model.js?v=219';
import { tmpVec3, tmpVec3Copy } from './utils/VectorPool.js?v=219';
import { getRideShortcutLabel } from './utils/KeyboardShortcuts.js?v=219';
import { events, makeEventBridge } from './events.js?v=219';
import {
  AIRCRAFT_FLIGHT_EVENTS,
  AIRCRAFT_FLIGHT_STATES,
  GROUND_VEHICLE_EVENTS,
  VEHICLE_CM_EVENTS,
  VEHICLE_THERMAL_EVENTS,
  createAircraftFlightFSM,
  createGroundVehicleFSM,
  createVehicleSubsystemsFSM,
  syncAircraftFlightFSM,
  syncGroundVehicleFSM,
  syncVehicleSubsystemsFSM
} from './core/StateMachines.js?v=219';

function markShared(item) {
  item.userData.shared = true;
  return item;
}

const SHARED_WRECK_HULL_GEO = markShared(new THREE.BoxGeometry(3.4, 1.55, 6.2));
const SHARED_WRECK_TURRET_GEO = markShared(new THREE.BoxGeometry(2.3, 0.85, 2.7));
const SHARED_WRECK_BARREL_GEO = markShared(new THREE.CylinderGeometry(0.11, 0.13, 3.3, 7));
const SHARED_WRECK_CAB_GEO = markShared(new THREE.BoxGeometry(2.25, 0.92, 2.35));
const SHARED_AIR_FUSELAGE_GEO = markShared(new THREE.CylinderGeometry(0.56, 0.86, 7.8, 7));
const SHARED_AIR_CARGO_FUSELAGE_GEO = markShared(new THREE.CylinderGeometry(1.15, 1.24, 10.2, 8));
const SHARED_AIR_WING_GEO = markShared(new THREE.BoxGeometry(4.3, 0.16, 1.85));
const SHARED_AIR_CARGO_WING_GEO = markShared(new THREE.BoxGeometry(5.6, 0.24, 1.95));
const SHARED_AIR_TAIL_FIN_GEO = markShared(new THREE.BoxGeometry(0.16, 1.68, 1.45));
const SHARED_AIR_NOZZLE_GEO = markShared(new THREE.CylinderGeometry(0.35, 0.44, 1.15, 8));
const SHARED_AIR_B2_CENTER_GEO = markShared(new THREE.BoxGeometry(5.8, 0.42, 3.8));
const SHARED_AIR_B2_WING_GEO = markShared(new THREE.BoxGeometry(4.8, 0.18, 2.2));
const SHARED_AIR_SCORCH_GEO = markShared(new THREE.CircleGeometry(4.6, 12));
SHARED_AIR_SCORCH_GEO.rotateX(-Math.PI / 2);
const SHARED_WRECK_FIRE_GEO = markShared(new THREE.BoxGeometry(1.45, 1.25, 1.45));
const SHARED_WRECK_SCORCH_MAT = markShared(
  new THREE.MeshBasicMaterial({ color: 0x111315, transparent: true, opacity: 0.78 })
);
const SHARED_WRECK_HULL_MAT = markShared(
  new THREE.MeshLambertMaterial({ color: 0x1b1d20, flatShading: true })
);
const SHARED_WRECK_CHAR_MAT = markShared(
  new THREE.MeshLambertMaterial({ color: 0x26292d, flatShading: true })
);
const SHARED_WRECK_WOOD_CHAR_MAT = markShared(
  new THREE.MeshLambertMaterial({ color: 0x3b2a1e, flatShading: true })
);
const SHARED_WRECK_FIRE_MAT = markShared(
  new THREE.MeshBasicMaterial({ color: 0xff6b1a, transparent: true, opacity: 0.78 })
);

/**
 * Multi-Crew Seat Layout (`[F1–F4]`):
 * - Tanks / SPAAG AA: `['DRIVER', 'GUNNER', 'COMMANDER']` (3 seats)
 * - IFVs / APCs / Humvees: `['DRIVER', 'GUNNER', 'PASSENGER_1', 'PASSENGER_2']` (4 seats)
 * - AC-130 Gunship: `['PILOT', 'TV_GUNNER', 'HOWITZER_FCO', 'LOADMASTER']` (4 seats)
 * - Bikes / ATVs / Mounts: `['DRIVER', 'PILLION']` (2 seats)
 * - Single-seat Jets & Emplacements: `['PILOT']` / `['GUNNER']` (1 seat)
 */
export function getVehicleSeatLayout(v) {
  if (!v) return ['DRIVER'];
  if (v.isAircraft) {
    if (v.aircraftRole === 'heli_transport') {
      return [
        'PILOT',
        'LEFT_MINIGUN',
        'RIGHT_MINIGUN',
        'TROOP_1',
        'TROOP_2',
        'TROOP_3',
        'TROOP_4',
        'TROOP_5'
      ];
    }
    if (v.aircraftRole === 'heli_attack') {
      return ['PILOT', 'CPG_GUNNER'];
    }
    if (v.aircraftRole === 'gunship') {
      return ['PILOT', 'TV_GUNNER', 'HOWITZER_FCO', 'LOADMASTER'];
    }
    return ['PILOT'];
  }
  if (v.isEmplacement || v.type === 'trebuchet') {
    return ['GUNNER'];
  }
  if (v.type === 'truck_transport') {
    return [
      'DRIVER',
      'CO_GUNNER',
      'TROOP_1',
      'TROOP_2',
      'TROOP_3',
      'TROOP_4',
      'TROOP_5',
      'TROOP_6',
      'TROOP_7',
      'TROOP_8'
    ];
  }
  if (
    v.type === 'bike' ||
    v.type === 'atv' ||
    v.type === 'warhorse' ||
    v.type === 'raptor_mount'
  ) {
    return ['DRIVER', 'PILLION'];
  }
  if (v.type === 'tank' || v.type === 'aa' || v.type === 'trex_mount') {
    return ['DRIVER', 'GUNNER', 'COMMANDER'];
  }
  return ['DRIVER', 'GUNNER', 'PASSENGER_1', 'PASSENGER_2'];
}

/**
 * Initializes realistic finite vehicle ordnance pools (replenished via `<45m` HQ Runway Low-Pass,
 * HQ Helipads, HQ Motor Pool, Friendly FOB Supply Stations, or 6×6 Logistics Trucks!).
 */
export function initVehicleOrdnance(v) {
  if (!v) return null;
  if (v.isSecretOmegaFlyer) {
    v.ordnancePools = null;
    v.maxOrdnancePools = null;
    return null;
  }
  let maxPools = null;
  if (v.isAircraft) {
    const role = v.aircraftRole || 'cas';
    if (role === 'heli_transport') {
      maxPools = { slot0: 2400, slot1: 14, slot2: 4 }; // 2,400× Twin 7.62mm M134 Miniguns, 14× 70mm Hydra/S-8, 4× Stinger/Igla
    } else if (role === 'heli_attack') {
      maxPools = { slot0: 600, slot1: 19, slot2: 8 }; // 600× 30mm M230/2A42 Chain Gun, 19× Hydra-70/S-8, 8× AGM-114L Hellfire / 9K121 Vikhr ATGMs
    } else if (role === 'gunship') {
      maxPools = { slot0: 1800, slot1: 80, slot2: 20 }; // 1800× 25mm, 80× 40mm Bofors, 20× 105mm ready rack
    } else if (role === 'cas') {
      maxPools = { slot0: 1150, slot1: 14, slot2: 4 }; // 1150× 30mm GAU-8 drum, 14× Hydra-70, 4× AGM-65 Maverick
    } else if (role === 'b2_spirit') {
      maxPools = { slot0: 8, slot1: 1, slot2: 4 }; // Stock CSRL: 8 Carpet Waves (40× 500lb Mk-82), 1× Twin GBU-57 MOP drop (2 MOPs), 4× GBU-31 2,000lb Precision JDAMs (ZERO guns/A2A!)
    } else if (role === 'wright_flyer') {
      maxPools = { slot0: 600, slot1: 8, slot2: 4 };
    } else {
      maxPools = { slot0: 500, slot1: 6, slot2: 4 }; // 500× 20mm M61 Vulcan, 6× AIM-120D AMRAAM, 4× JDAM/GBU-28
    }
  } else if (v.type === 'tank') {
    maxPools = { slot0: 24, slot1: 1200, roofHmg: 1200, slot2: 4 }; // 24× 120mm/125mm Shells, 1,200× 7.62mm Coax MG, 1,200× .50/12.7mm Roof RWS AA HMG, 4× Gun-Launched ATGMs
  } else if (v.type === 'apc') {
    maxPools = { slot0: 210, slot1: 1200, slot2: 6 }; // 210× 30mm Autocannon, 1,200× Coax MG, 6× Wire-Guided TOW-2B / Kornet ATGMs
  } else if (v.type === 'aa' || v.type === 'emplace_aa') {
    maxPools = { slot0: 600, slot1: 8 }; // 600× Radar AA Bursts, 8× Ready-Pod Stinger / 9M311 SAMs
  } else if (v.type === 'emplace_mortar') {
    maxPools = { slot0: 24, slot1: 6 }; // 24× 81mm HE Shells, 6× 3-Round Rapid Barrages
  } else if (v.type === 'truck_transport') {
    maxPools = { slot0: 600, slot1: 600 }; // 600× 7.62mm M240B / PKP Roof Ring Defense MG
  } else if (v.type === 'humvee' || v.type === 'emplace_hmg') {
    maxPools = { slot0: 1200, slot1: 1200 }; // 1,200× .50 BMG (12.7×99mm M2HB / Kord — 6×200-rd heavy ammo cans)
  } else if (v.type === 'bike') {
    maxPools = { slot0: 240 }; // 240× 9×19mm Rider PDW (8×30-rd magazines — finite ammo, resupply at HQ/FOB/Stash)
  } else if (v.type === 'atv') {
    maxPools = { slot0: 360 }; // 360× 9×19mm Rider PDW (12×30-rd magazines — finite ammo, resupply at HQ/FOB/Stash)
  }

  v._baseOrdnancePools = maxPools ? { ...maxPools } : null;
  v.maxOrdnancePools = maxPools ? { ...maxPools } : null;
  v.ordnancePools = maxPools ? { ...maxPools } : null;
  return v.ordnancePools;
}

/**
 * Squad-style Ballistic Caliber vs. Armor Classification:
 * - Heavy Anti-Armor (`isHeavyAntiArmor`): 105mm/120mm/125mm Shells, RPG-7 HEAT, AGM/Maverick, JDAM/GBU/500lb Bombs, C4, Mortar, SAMs.
 * - Medium Autocannon (`isAutocannon`): 20mm/25mm/30mm/40mm Cannons & 70mm Hydra Rockets.
 * - Heavy MG .50 BMG (`isHeavyMg50`): 12.7mm / .50 Cal M2HB / Kord / 1903 Gatling.
 * - Infantry Small Arms (`isSmallArms`): Pistols, SMGs, Assault Rifles, 7.62mm LMGs/Snipers, Coax MGs & Hand Grenades.
 */
export function classifyWeaponBallistics(weaponName = '') {
  const w = String(weaponName || '').toUpperCase();
  const isFragGrenade = w.includes('GRENADE') || w.includes('M67') || w.includes('FRAG');
  const isHeavyAntiArmor =
    !isFragGrenade &&
    (w.includes('120MM') ||
      w.includes('125MM') ||
      w.includes('105MM') ||
      w.includes('HOWITZER') ||
      w.includes('RPG') ||
      w.includes('HEAT') ||
      w.includes('TOW') ||
      w.includes('KORNET') ||
      w.includes('REFLEKS') ||
      w.includes('LAHAT') ||
      w.includes('ATGM') ||
      w.includes('APFSDS') ||
      w.includes('APHE') ||
      w.includes('MAVERICK') ||
      w.includes('HELLFIRE') ||
      w.includes('VIKHR') ||
      w.includes('ATAKA') ||
      w.includes('AGM') ||
      w.includes('KH-29') ||
      w.includes('JDAM') ||
      w.includes('GBU') ||
      w.includes('CARPET BOMB') ||
      w.includes('MK-82') ||
      w.includes('500LB') ||
      w.includes('2,000LB') ||
      w.includes('30,000LB') ||
      w.includes('AIRSTRIKE') ||
      w.includes('ARTILLERY') ||
      w.includes('155MM') ||
      w.includes('C4') ||
      w.includes('MORTAR') ||
      w.includes('81MM') ||
      w.includes('82MM') ||
      w.includes('TREBUCHET') ||
      w.includes('BOULDER') ||
      w.includes('DYNAMITE') ||
      w.includes('T-REX') ||
      w.includes('RAM CRUSH') ||
      w.includes('ANTI-TANK MINE') ||
      w.includes('AT MINE') ||
      w.includes('MISSILE') ||
      w.includes('STINGER') ||
      w.includes('IGLA') ||
      w.includes('SAM') ||
      w.includes('AIM-') ||
      w.includes('R-73') ||
      w.includes('R-77'));

  const is20mmAmr =
    !isHeavyAntiArmor &&
    (w.includes('NTW-20') || w.includes('20MM AMR') || w.includes('20MM SAPHEI') || w.includes('20×82'));
  const is50BmgAmr =
    !isHeavyAntiArmor &&
    !is20mmAmr &&
    (w.includes('BARRETT') ||
      /\bM82(A\d)?\b/.test(w) ||
      w.includes('GM6') ||
      w.includes('LYNX') ||
      w.includes('RAUFOSS') ||
      w.includes('MK211') ||
      w.includes('ANTI-MATERIEL'));
  const isAntiMaterielRifle = is20mmAmr || is50BmgAmr;

  const isAutocannon =
    !isHeavyAntiArmor &&
    !isAntiMaterielRifle &&
    (w.includes('30MM') ||
      w.includes('25MM') ||
      w.includes('40MM') ||
      w.includes('20MM') ||
      w.includes('GAU-8') ||
      w.includes('AVENGER') ||
      w.includes('GAU-12') ||
      w.includes('EQUALIZER') ||
      w.includes('BOFORS') ||
      w.includes('VULCAN') ||
      w.includes('AUTOCANNON') ||
      w.includes('2A38') ||
      w.includes('2A42') ||
      w.includes('ZU-23') ||
      w.includes('70MM') ||
      w.includes('HYDRA') ||
      w.includes('ROCKET'));

  const isHeavyMg50 =
    !isHeavyAntiArmor &&
    !isAntiMaterielRifle &&
    !isAutocannon &&
    (w.includes('.50') ||
      w.includes('50 CAL') ||
      w.includes('50BMG') ||
      w.includes('M2HB') ||
      w.includes('12.7') ||
      w.includes('KORD') ||
      w.includes('1903 BRASS GATLING'));

  const isMeleeOrPrimitive =
    w.includes('SWORD') ||
    w.includes('POLEARM') ||
    w.includes('LANCE') ||
    w.includes('HALBERD') ||
    w.includes('SHIELD') ||
    w.includes('LONGBOW') ||
    w.includes('CROSSBOW') ||
    w.includes('ARROW') ||
    w.includes('VENOM') ||
    w.includes('TALON');

  const isSmallArms =
    !isHeavyAntiArmor && !isAntiMaterielRifle && !isAutocannon && !isHeavyMg50 && !isMeleeOrPrimitive;
  const isRotaryMinigun =
    isSmallArms &&
    (w.includes('M134') || w.includes('MINIGUN') || w.includes('PKT DOOR'));
  const isLmgOrSniper =
    isSmallArms &&
    !isFragGrenade &&
    (isRotaryMinigun ||
      w.includes('M249') ||
      w.includes('SAW') ||
      w.includes('PKP') ||
      w.includes('PECHENEG') ||
      w.includes('RPK') ||
      w.includes('LMG') ||
      w.includes('SV-98') ||
      w.includes('SVD') ||
      w.includes('M110') ||
      w.includes('SNIPER') ||
      w.includes('.338') ||
      w.includes('7.62') ||
      w.includes('COAX'));

  return {
    isHeavyAntiArmor,
    isAntiMaterielRifle,
    is20mmAmr,
    is50BmgAmr,
    isAutocannon,
    isHeavyMg50,
    isSmallArms,
    isRotaryMinigun,
    isLmgOrSniper,
    isFragGrenade,
    isMeleeOrPrimitive
  };
}

const SHARED_TREB_BOULDER_GEO = markShared(new THREE.DodecahedronGeometry(0.68, 1));
const SHARED_TREB_BOULDER_MAT = markShared(new THREE.MeshBasicMaterial({ color: 0xff6b00 }));
const SHARED_AI_SAM_GEO = markShared(new THREE.BoxGeometry(0.24, 0.24, 1.35));
const SHARED_AI_SAM_MAT = markShared(new THREE.MeshBasicMaterial({ color: 0x00d2d3 }));
const SHARED_AI_AA_SHELL_GEO = markShared(new THREE.BoxGeometry(0.18, 0.18, 0.65));
const SHARED_AI_AA_SHELL_MAT = markShared(new THREE.MeshBasicMaterial({ color: 0xff5252 }));
const SHARED_AI_TANK_SHELL_GEO = markShared(new THREE.BoxGeometry(0.24, 0.24, 0.78));
const SHARED_AI_TANK_SHELL_MAT = markShared(new THREE.MeshBasicMaterial({ color: 0xffaa00 }));
const SHARED_AI_AUTO_SHELL_GEO = markShared(new THREE.BoxGeometry(0.16, 0.16, 0.48));
const SHARED_AI_AUTO_SHELL_MAT = markShared(new THREE.MeshBasicMaterial({ color: 0xffcc00 }));

const PITCH_LIMITS_DEFAULT = Object.freeze({ min: -0.18, max: 0.35 }); // -10° to +20° authentic MBT turret mantlet elevation!
export const PITCH_LIMITS_TANK_CANNON = PITCH_LIMITS_DEFAULT;
export const PITCH_LIMITS_TANK_ROOF_HMG = Object.freeze({ min: -0.49, max: 1.36 }); // -28° to +78° Tank Roof .50 Cal CROWS / 12.7mm Kord all-angle RWS!
const PITCH_LIMITS_AA = Object.freeze({ min: -0.22, max: 1.48 });
const PITCH_LIMITS_MORTAR = Object.freeze({ min: -0.35, max: 0.85 });
const PITCH_LIMITS_APC = Object.freeze({ min: -0.30, max: 0.55 });
export const PITCH_LIMITS_CAR = Object.freeze({ min: -0.32, max: 1.05 }); // -18° to +60° real-world CROWS / OGPK Roof .50 Cal elevation!
export const PITCH_LIMITS_COMMANDER_RWS = Object.freeze({ min: -0.49, max: 1.36 }); // -28° to +78° Independent 360° Tank Commander Roof .50 Cal RWS!

const COLOR_FIRE_ORANGE = new THREE.Color(0xff7f11);
const COLOR_ERA_SPARK = new THREE.Color(0xff9f1a);
const COLOR_HORSE_DEBRIS = new THREE.Color(0x8b4513);
const COLOR_SMOKE_RED = new THREE.Color(0xff5252);
const COLOR_SMOKE_DARK = new THREE.Color(0x2f3640);
const COLOR_SMOKE_GREY = new THREE.Color(0x636e72);
const COLOR_2STROKE_SMOKE = new THREE.Color(0x95afc0);
const COLOR_BLOOD = new THREE.Color(0x8b1e1e);
const COLOR_VORTEX_WHITE = new THREE.Color(0xecf0f1);
const COLOR_B2_CYAN = new THREE.Color(0x00d2d3);
const COLOR_FLARE_GOLD = new THREE.Color(0xffd32a);
const COLOR_MUZZLE_GOLD = new THREE.Color(0xffaa00);
const COLOR_WRECK_SMOKE = new THREE.Color(0x2d3436);
const _wingtipOffsetScratch = new THREE.Vector3();
const _hitInvEuler = new THREE.Euler(0, 0, 0, 'YXZ');
const _hitInvQuat = new THREE.Quaternion();
const _hitLocalScratch = new THREE.Vector3();
const _vehTmpGrid = { gx: 0, gy: 0, gz: 0 };
const _bumperLong = new Float64Array(7);
const _bumperLat = new Float64Array(7);
const HELI_SKID_OFFSETS = Object.freeze([
  Object.freeze([1.5, 1.7]),
  Object.freeze([-1.5, 1.7]),
  Object.freeze([1.5, -1.7]),
  Object.freeze([-1.5, -1.7])
]);
const AIR_COLLISION_UNIT_OFFSETS = Object.freeze([
  Object.freeze([0, 0]),
  Object.freeze([1, 0]),
  Object.freeze([-1, 0]),
  Object.freeze([0, 1]),
  Object.freeze([0, -1])
]);

function disposeObject3D(root) {
  if (!root || typeof root.traverse !== 'function') return;
  root.traverse((obj) => {
    if (obj.geometry && !obj.geometry.userData?.shared) {
      obj.geometry.dispose();
    }
    const mat = obj.material;
    if (mat) {
      if (Array.isArray(mat)) {
        for (let i = 0; i < mat.length; i++) {
          const m = mat[i];
          if (m && !m.userData?.shared) m.dispose();
        }
      } else if (!mat.userData?.shared) {
        mat.dispose();
      }
    }
  });
}

export class VehicleManager {
  constructor(scene, world) {
    this.scene = scene;
    this.world = world;
    this.vehicles = [];
    this.hitMeshes = [];
    this.boardableGroundByTeam = { US: [], RU: [] };
    this.activeGroundTargetsByTeam = { US: [], RU: [] };
    this.activeAircraftByTeam = { US: [], RU: [] };
    this.teamKills = { US: 0, RU: 0 };
    this.teamFunds = {
      US: VEHICLE_STATS.INITIAL_FACTION_FUNDS || 5000,
      RU: VEHICLE_STATS.INITIAL_FACTION_FUNDS || 5000
    };
    this.b2UnlockedByTeam = { US: false, RU: false };
    this.onVehicleRespawn = makeEventBridge(
      'vehicle:respawn',
      (vehicle, cost, category, stage, moneyCost = 0) => ({
        vehicle,
        cost,
        category,
        stage,
        moneyCost
      })
    );

    this.initVehicles();
    this.refreshTeamVehicleLists();
  }

  refreshTeamVehicleLists() {
    this.boardableGroundByTeam.US.length = 0;
    this.boardableGroundByTeam.RU.length = 0;
    this.activeGroundTargetsByTeam.US.length = 0;
    this.activeGroundTargetsByTeam.RU.length = 0;
    this.activeAircraftByTeam.US.length = 0;
    this.activeAircraftByTeam.RU.length = 0;

    for (let i = 0; i < this.vehicles.length; i++) {
      const v = this.vehicles[i];
      if (!v) continue;
      v.fleetIndex = i;
      if (v.dead) continue;
      if (v.team !== 'US' && v.team !== 'RU') {
        // Neutral unoccupied FOB motorpool bikes/ATVs are boardable by either team,
        // while neutral unoccupied FOB emplacements are never treated as hostile targets!
        if (
          !v.isAircraft &&
          !v.isEmplacement &&
          !v.isWarehouseBike &&
          !v.driver &&
          !v.npcDriver &&
          !(v.claimedByPlayer && (v.claimedByPlayerTimer || 0) > 0)
        ) {
          this.boardableGroundByTeam.US.push(v);
          this.boardableGroundByTeam.RU.push(v);
        }
        continue;
      }
      const team = v.team;
      const enemyTeam = team === 'US' ? 'RU' : 'US';

      if (v.isAircraft) {
        this.activeAircraftByTeam[team].push(v);
      } else {
        if (
          !v.isEmplacement &&
          !v.isWarehouseBike &&
          !v.driver &&
          !v.npcDriver &&
          !(v.claimedByPlayer && (v.claimedByPlayerTimer || 0) > 0)
        ) {
          this.boardableGroundByTeam[team].push(v);
        }
        const isOccupied = Boolean(v.driver || v.npcDriver);
        if (isOccupied || (!v.isWarehouseBike && v.type !== 'bike' && v.type !== 'atv')) {
          this.activeGroundTargetsByTeam[enemyTeam].push(v);
        }
      }
    }
  }

  getTeamKills(team = 'US') {
    return this.teamKills?.[team] || 0;
  }

  getTeamFunds(team = 'US') {
    return this.teamFunds?.[team] ?? (VEHICLE_STATS.INITIAL_FACTION_FUNDS || 5000);
  }

  addTeamFunds(team = 'US', amount = 0) {
    if (!this.teamFunds) {
      this.teamFunds = { US: 5000, RU: 5000 };
    }
    this.teamFunds[team] = Math.max(0, Math.round((this.teamFunds[team] || 0) + amount));
    return this.teamFunds[team];
  }

  isB2UnlockedForTeam(team = 'US') {
    const reqKills = VEHICLE_STATS.B2_UNLOCK_KILLS || 25;
    return Boolean(this.b2UnlockedByTeam?.[team] || this.getTeamKills(team) >= reqKills);
  }

  findAvailableBaseVehicle(team = 'US', vehKey = 'foot') {
    if (!vehKey || vehKey === 'foot' || vehKey === 'wright_flyer') return null;
    if (vehKey === 'b2_spirit' && !this.isB2UnlockedForTeam(team)) return null;
    const bx =
      team === 'RU'
        ? (this.world?.spawns?.RU_BASE?.x ?? this.world?.ruBase?.x ?? 1520)
        : (this.world?.spawns?.US_BASE?.x ?? this.world?.usBase?.x ?? -1520);
    const bz =
      team === 'RU'
        ? (this.world?.spawns?.RU_BASE?.z ?? this.world?.ruBase?.z ?? 0)
        : (this.world?.spawns?.US_BASE?.z ?? this.world?.usBase?.z ?? 0);

    const matchesKey = (v) => {
      if (!v || v.dead || v.isShotDown || v.team !== team) return false;
      if (v.driver || v.remoteDriverId) return false; // Never take a human player's vehicle!
      if (String(v.id || '').startsWith('secret_')) return false;
      if (v.isAircraft) {
        return v.aircraftRole === vehKey && !v.b2LockedUntilKills;
      }
      if (v.isEmplacement) return false;
      if (vehKey === 'car') return v.type === 'humvee' || v.type === 'car';
      return v.type === vehKey;
    };

    // Pass 1: Prefer an unoccupied vehicle parked directly inside Main Base HQ (<= 340m) or on the HQ Flight Line
    for (const v of this.vehicles || []) {
      if (!matchesKey(v)) continue;
      if (v.npcDriver || v.aiPilotActive) continue;
      if (!v.isAircraft) {
        const distToBase = Math.hypot((v.pos?.x || 0) - bx, (v.pos?.z || 0) - bz);
        if (distToBase > 340) continue;
      }
      return v;
    }

    // Pass 2: Consistent Human Crew Priority at Main Base HQ (matches Combat Pilot <-> Armor Crewman <-> HQ Recon):
    // Even if AI bots boarded HQ Motor Pool Tanks/IFVs/SPAAG/Humvees (or launched an AI sortie) while the human
    // was on the Deploy Screen, any live non-destroyed fleet hull not used by another human is available for $0 HQ!
    let bestAiCandidate = null;
    let bestAiDist = Infinity;
    for (const v of this.vehicles || []) {
      if (!matchesKey(v)) continue;
      const d = Math.hypot((v.pos?.x || 0) - bx, (v.pos?.z || 0) - bz);
      if (d < bestAiDist) {
        bestAiDist = d;
        bestAiCandidate = v;
      }
    }
    return bestAiCandidate;
  }

  getHqVehicleRebuildSeconds(team = 'US', vehKey = 'foot') {
    if (!vehKey || vehKey === 'foot') return 0;
    let minRem = Infinity;
    for (const v of this.vehicles || []) {
      if (!v || !v.dead || v.team !== team || v.b2LockedUntilKills) continue;
      const isMatch = v.isAircraft
        ? v.aircraftRole === vehKey
        : vehKey === 'car'
        ? v.type === 'humvee' || v.type === 'car'
        : v.type === vehKey;
      if (isMatch && typeof v.respawnTimer === 'number' && v.respawnTimer > 0) {
        minRem = Math.min(minRem, v.respawnTimer);
      }
    }
    return Number.isFinite(minRem) ? Math.max(1, Math.ceil(minRem)) : 0;
  }

  claimBaseVehicleForPlayerDeploy(player, team = 'US', vehKey = 'foot') {
    const v = this.findAvailableBaseVehicle(team, vehKey);
    if (!v || !player) return null;

    const wasAiOccupied = Boolean(v.npcDriver || v.aiPilotActive);
    if (v.npcDriver) {
      const npc = v.npcDriver;
      v.npcDriver = null;
      npc.drivingVehicle = null;
      if (npc.mesh && !npc.dead) {
        npc.mesh.position.copy(npc.pos);
        npc.mesh.visible = true;
      }
    }
    if (Array.isArray(v.aiPassengers) && v.aiPassengers.length > 0) {
      for (const pax of v.aiPassengers) {
        if (pax) {
          pax.ridingVehicle = null;
          if (pax.mesh && !pax.dead) pax.mesh.visible = true;
        }
      }
      v.aiPassengers.length = 0;
    }
    v.aiPilotActive = false;

    const bx =
      team === 'RU'
        ? (this.world?.spawns?.RU_BASE?.x ?? this.world?.ruBase?.x ?? 1520)
        : (this.world?.spawns?.US_BASE?.x ?? this.world?.usBase?.x ?? -1520);
    const bz =
      team === 'RU'
        ? (this.world?.spawns?.RU_BASE?.z ?? this.world?.ruBase?.z ?? 0)
        : (this.world?.spawns?.US_BASE?.z ?? this.world?.usBase?.z ?? 0);
    const distFromHq = Math.hypot((v.pos?.x || 0) - bx, (v.pos?.z || 0) - bz);

    // Ensure any reclaimed HQ fleet vehicle starts cleanly at Main Base HQ at 100% HP & 100% Ordnance!
    v.hp = v.maxHp;
    v.hullIntegrityPct = 100;
    v.armorZones = { front: 100, left: 100, right: 100, rear: 100 };
    v.eraBlocksIntact = v.maxEraBlocks || 0;
    v.subsystems = { tracks: 'OK', turret: 'OK', mainGun: 'OK', engine: 'OK', optics: 'OK' };
    v.fuelPct = 100;
    v.isShotDown = false;
    v.isStalling = false;
    v.stallSinkVel = 0;
    v.coaxHeat = 0;
    v.coaxOverheated = false;
    v.fireCooldown = 0;
    v.coaxCooldown = 0;
    this.rearmVehicleOrdnance(v);

    if (wasAiOccupied || distFromHq > 240) {
      const originPos = v.spawnPos
        ? v.spawnPos.clone()
        : new THREE.Vector3(bx + (team === 'RU' ? -56 : 56), 0, bz);
      const targetYaw =
        typeof v.spawnYaw === 'number' ? v.spawnYaw : team === 'RU' ? Math.PI / 2 : -Math.PI / 2;
      if (v.isAircraft) {
        const gY = this.world ? this.world.getGroundHeightAt(originPos.x, originPos.z) : 0;
        v.pos.set(originPos.x, gY, originPos.z);
        v.yaw = targetYaw;
        v.pitch = 0;
        v.roll = 0;
        v.turretYaw = targetYaw;
        v.throttle = 0;
        v.forwardSpeed = 0;
        v._heliVelX = 0;
        v._heliVelY = 0;
        v._heliVelZ = 0;
        v.heliHoverHold = false;
        v.flightFSM?.send(AIRCRAFT_FLIGHT_EVENTS.RESPAWN_RUNWAY);
      } else {
        const safePt = this.world?.findSafeVehicleSpawnPoint
          ? this.world.findSafeVehicleSpawnPoint(
              originPos.x,
              originPos.z,
              targetYaw,
              v.hullHalfWidth || 1.95,
              v.hullHalfLength || 3.55,
              this.vehicles
            )
          : originPos;
        const safeYaw = typeof safePt.safeYaw === 'number' ? safePt.safeYaw : targetYaw;
        safePt.y = this.world ? this.world.getGroundHeightAt(safePt.x, safePt.z) : 0;
        v.pos.copy(safePt);
        v.yaw = safeYaw;
        v.pitch = 0;
        v.roll = 0;
        v.turretYaw = safeYaw;
        v.turretPitch = 0;
        v.forwardSpeed = 0;
      }
      if (v.mesh) {
        v.mesh.position.copy(v.pos);
        v.mesh.rotation.set(0, v.yaw, 0, 'YXZ');
        v.mesh.visible = true;
      }
    }
    return v;
  }

  /**
   * Embarks available nearby friendly AI crew/riders (gunners, co-pilots, observers) into a vehicle
   * so cars, tanks, APCs, helicopters, and multi-seat planes have active AI occupants.
   */
  populateVehicleAiCrew(v, botManager, player = null, maxSearchDist = 95) {
    if (!v || v.dead || v.isEmplacement || v.type === 'bike' || v.type === 'atv' || v.type === 'warhorse') {
      return 0;
    }
    const bots = botManager?.bots;
    if (!Array.isArray(bots) || bots.length === 0) return 0;
    if (!Array.isArray(v.aiPassengers)) v.aiPassengers = [];
    const targetCrew = v.isAircraft
      ? v.isHelicopter
        ? 3
        : v.aircraftRole === 'gunship'
        ? 2
        : 1
      : v.type === 'tank' || v.type === 'aa'
      ? 2
      : v.type === 'apc'
      ? 4
      : 3; // humvee / car / truck
    if (v.aiPassengers.length >= targetCrew) return 0;

    const maxDistSq = maxSearchDist * maxSearchDist;
    let added = 0;
    for (let i = 0; i < bots.length && v.aiPassengers.length < targetCrew; i++) {
      const b = bots[i];
      if (!b || b.dead || b.downed || b.team !== v.team || !b.pos) continue;
      if (b.drivingVehicle || b.ridingVehicle || b.parachuting) continue;
      if (b === v.npcDriver) continue;
      const dx = b.pos.x - v.pos.x;
      const dz = b.pos.z - v.pos.z;
      if (dx * dx + dz * dz > maxDistSq) continue;
      b.ridingVehicle = v;
      b.ridingSeatIndex = v.aiPassengers.length;
      if (b.mesh) b.mesh.visible = false;
      v.aiPassengers.push(b);
      added++;
    }
    return added;
  }

  /**
   * Periodic AI Vehicle Occupant Spotter & Secondary Gunner loop (~1 Hz):
   * - Auto-populates active friendly/enemy multi-seat vehicles with AI crew/observers.
   * - AI occupants scan & mark nearby enemy infantry/vehicles (`spottedTimer = 7.0`) and warn the player!
   */
  stepVehicleAiCrewAndSpotters(dt, botManager, player = null) {
    this._crewSpotterAccum = (this._crewSpotterAccum || 0) + (dt || 0);
    if (this._crewSpotterAccum < 0.9) return;
    this._crewSpotterAccum = 0;
    const bots = botManager?.bots;
    if (!Array.isArray(bots) || bots.length === 0) return;

    const nowMs = Date.now();
    for (let vi = 0; vi < this.vehicles.length; vi++) {
      const v = this.vehicles[vi];
      if (!v || v.dead || v.isEmplacement) continue;
      const isOccupied = Boolean(v.driver || v.npcDriver || v.aiPilotActive);
      if (!isOccupied) continue;

      // Clean out any dead passengers
      if (Array.isArray(v.aiPassengers) && v.aiPassengers.length > 0) {
        for (let pi = v.aiPassengers.length - 1; pi >= 0; pi--) {
          const pax = v.aiPassengers[pi];
          if (!pax || pax.dead || pax.downed || pax.ridingVehicle !== v) {
            v.aiPassengers.splice(pi, 1);
          }
        }
      }

      // Periodically ensure occupied tanks/cars/APCs/planes have AI crew/riders if nearby friendlies exist
      if ((!v.aiPassengers || v.aiPassengers.length === 0) && (!v._lastCrewCheckMs || nowMs - v._lastCrewCheckMs > 6000)) {
        v._lastCrewCheckMs = nowMs;
        this.populateVehicleAiCrew(v, botManager, player, 65);
      }

      if (!v.aiPassengers || v.aiPassengers.length === 0) continue;

      // AI Occupant Observer / Spotter: scans within 120m (240m for aircraft!) and marks hostile units!
      const spotRange = v.isAircraft ? 240 : 120;
      const spotRangeSq = spotRange * spotRange;
      let spottedEnemies = 0;
      let closestEnemyDist = Infinity;
      let closestEnemyType = 'INFANTRY';
      let closestEnemyBot = null;

      for (let bi = 0; bi < bots.length; bi++) {
        const eb = bots[bi];
        if (!eb || eb.dead || eb.downed || eb.team === v.team || !eb.pos) continue;
        const dx = eb.pos.x - v.pos.x;
        const dz = eb.pos.z - v.pos.z;
        const dSq = dx * dx + dz * dz;
        if (dSq > spotRangeSq) continue;
        eb.spottedTimer = Math.max(eb.spottedTimer || 0, 7.0);
        spottedEnemies++;
        const d = Math.sqrt(dSq);
        if (d < closestEnemyDist) {
          closestEnemyDist = d;
          closestEnemyBot = eb;
          closestEnemyType = eb.role === 'ENGINEER' ? 'AT INFANTRY' : 'INFANTRY';
        }
      }

      // Autonomous AI Crew Secondary Gunners:
      // 1) Tank Loader's Shielded 2nd Roof 7.62mm Pintle MG (requires 2+ AI crew aboard, engages swarming infantry <= 75m!)
      // 2) Humvee / Car / APC Roof Turret AI Gunner (fires equipped Mk19 40mm AGL, M134 Minigun, or .50 Cal HMG <= 88m!)
      if (
        !v.isAircraft &&
        closestEnemyBot &&
        !closestEnemyBot.dead &&
        typeof botManager.damageBot === 'function'
      ) {
        const isTankLoaderActive =
          v.type === 'tank' &&
          Boolean(v.hasLoaderPintleMg) &&
          v.aiPassengers.length >= 2 &&
          closestEnemyDist <= 75;
        const isLightGunnerActive =
          (v.type === 'humvee' || v.type === 'car' || v.type === 'apc') &&
          v.aiPassengers.length >= 1 &&
          closestEnemyDist <= 88;
        if (isTankLoaderActive || isLightGunnerActive) {
          const tMode = v.transportTurretId || 'hmg';
          const muzzleY = v.type === 'tank' ? 2.85 : 2.35;
          const startPos = new THREE.Vector3(v.pos.x, v.pos.y + muzzleY, v.pos.z);
          const targetPos = new THREE.Vector3(
            closestEnemyBot.pos.x,
            closestEnemyBot.pos.y + 1.25,
            closestEnemyBot.pos.z
          );
          const gunLabel = isTankLoaderActive
            ? v.team === 'RU'
              ? 'LOADER 7.62MM PKT PINTLE MG'
              : 'LOADER 7.62MM M240 PINTLE MG'
            : tMode === 'mk19_agl'
            ? 'AI MK19 40MM AGL'
            : tMode === 'm134_minigun'
            ? 'AI M134 7.62MM MINIGUN'
            : 'AI .50 CAL ROOF HMG';
          const gunDmg = isTankLoaderActive
            ? 34
            : tMode === 'mk19_agl'
            ? 68
            : tMode === 'm134_minigun'
            ? 44
            : 52;
          const gunnerBot = isTankLoaderActive ? v.aiPassengers[1] : v.aiPassengers[0];
          const gunnerName = gunnerBot?.name || (v.team === 'RU' ? 'RU CREW GUNNER' : 'US CREW GUNNER');

          // Visual tracer & gunshot audio
          if (this.world?.spawnTracer) {
            this.world.spawnTracer(startPos, targetPos, v.team === 'RU' ? 0xff5252 : 0xffe066);
          }
          if (tMode === 'mk19_agl' && !isTankLoaderActive && this.world?.spawnExplosionVisual) {
            this.world.spawnExplosionVisual(targetPos, 3.2);
          }
          if (player && v.driver === player) {
            sound.playGunshot?.(isTankLoaderActive ? 'lmg' : tMode === 'm134_minigun' ? 'smg' : 'hmg', 0);
          }
          botManager.damageBot(
            closestEnemyBot,
            gunDmg,
            gunnerName,
            v.team,
            gunLabel,
            false,
            player?.onKillEvent || null,
            null,
            startPos
          );
          v._aiSecondaryGunnerActive = true;
        } else {
          v._aiSecondaryGunnerActive = false;
        }
      }

      for (let ovi = 0; ovi < this.vehicles.length; ovi++) {
        const ev = this.vehicles[ovi];
        if (!ev || ev.dead || ev.team === v.team || !ev.pos) continue;
        const dx = ev.pos.x - v.pos.x;
        const dz = ev.pos.z - v.pos.z;
        const dSq = dx * dx + dz * dz;
        if (dSq > spotRangeSq) continue;
        ev.spottedTimer = Math.max(ev.spottedTimer || 0, 8.0);
        spottedEnemies++;
        const d = Math.sqrt(dSq);
        if (d < closestEnemyDist) {
          closestEnemyDist = d;
          closestEnemyType = ev.isAircraft ? 'AIRCRAFT' : ev.type === 'tank' ? 'ENEMY TANK' : 'VEHICLE';
        }
      }

      if (
        player &&
        v.driver === player &&
        spottedEnemies > 0 &&
        (!v._lastCrewSpotCalloutMs || nowMs - v._lastCrewSpotCalloutMs > 8500)
      ) {
        v._lastCrewSpotCalloutMs = nowMs;
        player.onAwardXp?.(
          0,
          `👁️ CREW SPOTTER (${v.aiPassengers.length} ABOARD): MARKED ${spottedEnemies} HOSTILE${spottedEnemies > 1 ? 'S' : ''} — NEAREST ${closestEnemyType} AT ${Math.round(closestEnemyDist)}M!`
        );
      }
    }
  }

  /**
   * Unloads all carried AI infantry passengers (`v.aiPassengers`) from a transport truck / APC / Humvee
   * into tactical combat formation behind/beside the vehicle and assigns them an immediate push if near an objective.
   */
  unloadVehiclePassengers(v, targetFlag = null) {
    if (!v || !Array.isArray(v.aiPassengers) || v.aiPassengers.length === 0) return 0;
    const gDrop = this.world ? this.world.getGroundHeightAt(v.pos.x, v.pos.z) : v.pos.y;
    let count = 0;
    for (let pi = 0; pi < v.aiPassengers.length; pi++) {
      const pax = v.aiPassengers[pi];
      if (!pax) continue;
      pax.ridingVehicle = null;
      if (pax.dead) continue;
      const sideSign = pi % 2 === 0 ? 1 : -1;
      const backDist = 3.6 + Math.floor(pi / 2) * 1.15;
      const dxDrop = Math.sin(v.yaw || 0) * backDist + Math.cos(v.yaw || 0) * sideSign * 2.15;
      const dzDrop = Math.cos(v.yaw || 0) * backDist - Math.sin(v.yaw || 0) * sideSign * 2.15;
      let dropX = v.pos.x + dxDrop;
      let dropZ = v.pos.z + dzDrop;
      if (this.world?.pushOutOfBuildingFootprint) {
        const safe = this.world.pushOutOfBuildingFootprint(dropX, dropZ, 1.4);
        dropX = safe.x;
        dropZ = safe.z;
      }
      if (this.world?.pushOutOfStaticStructures) {
        const safe2 = this.world.pushOutOfStaticStructures(dropX, dropZ, 1.2);
        dropX = safe2.x;
        dropZ = safe2.z;
      }
      pax.pos.set(
        dropX,
        this.world ? this.world.getGroundHeightAt(dropX, dropZ) : gDrop,
        dropZ
      );
      if (targetFlag && targetFlag.pos) {
        pax.targetFlag = targetFlag;
      }
      if (pax.mesh) {
        pax.mesh._culledOffFrustum = false;
        pax.mesh.position.copy(pax.pos);
        pax.mesh.visible = true;
      }
      count++;
    }
    v.aiPassengers.length = 0;
    v._convoyDropCooldown = 16.0;
    v._truckCarryTimer = 0;
    v._playerStopDropTimer = 0;
    return count;
  }

  recordTeamKillAndCheckB2(team = 'US') {
    if (team !== 'US' && team !== 'RU') return false;
    // Do NOT count background menu-preview AI skirmishes toward the 25-kill B-2 unlock before the player deploys!
    if (this._suppressPreDeployKills) return false;
    if (!this.teamKills) this.teamKills = { US: 0, RU: 0 };
    if (!this.b2UnlockedByTeam) this.b2UnlockedByTeam = { US: false, RU: false };
    this.teamKills[team] = (this.teamKills[team] || 0) + 1;
    this.addTeamFunds(team, VEHICLE_STATS.FACTION_KILL_REWARD || 120);

    const reqKills = VEHICLE_STATS.B2_UNLOCK_KILLS || 25;
    if (!this.b2UnlockedByTeam[team] && this.teamKills[team] >= reqKills) {
      this.b2UnlockedByTeam[team] = true;
      for (const v of this.vehicles) {
        if (v && v.team === team && v.aircraftRole === 'b2_spirit' && v.b2LockedUntilKills) {
          v.b2LockedUntilKills = false;
          v.respawnTimer = 0.05;
        }
      }
      events.emit('xp:awarded', {
        amount: 0,
        reason: `🦇 ${team} FORCES REACHED ${reqKills} KILLS — NORTHROP B-2A SPIRIT CARPET BOMBER UNLOCKED AT HQ RUNWAY!`
      });
      return true;
    }
    return false;
  }

  initVehicles() {
    // Pure Infantry-Only CQB Arena (Blocktown / Nuketown): zero tanks, jets, or helicopters!
    if (this.world?.mapDef?.isInfantryCqb) {
      return;
    }
    const era = this.world?.era || this.world?.mapDef?.era || 'modern';
    const defsToSpawn =
      era === 'medieval'
        ? MEDIEVAL_VEHICLE_DEFS
        : era === 'jurassic'
        ? JURASSIC_VEHICLE_DEFS
        : VEHICLE_DEFS;
    for (const def of defsToSpawn) {
      const [sx, sy, sz] = def.spawnPos;
      const isPlane = Boolean(def.type === 'plane' || def.isAircraft || def.isHelicopter);
      const isHeliDef = Boolean(
        def.isHelicopter ||
          def.aircraftRole === 'heli_transport' ||
          def.aircraftRole === 'heli_attack'
      );
      const isBikeOrAtv = Boolean(
        def.type === 'bike' ||
          def.type === 'atv' ||
          def.type === 'warhorse' ||
          def.type === 'trex_mount' ||
          def.type === 'raptor_mount' ||
          def.type === 'trebuchet' ||
          def.isWarehouseBike ||
          def.isHorseMount
      );
      const halfW = isPlane
        ? isHeliDef
          ? 3.8
          : 4.5
        : def.type === 'bike'
        ? 0.48
        : def.type === 'atv'
        ? 0.85
        : def.type === 'tank'
        ? 1.95
        : def.type === 'truck_transport'
        ? 1.55
        : def.type === 'apc'
        ? 1.65
        : 1.45;
      const halfL = isPlane
        ? isHeliDef
          ? 4.4
          : 4.8
        : def.type === 'bike'
        ? 1.02
        : def.type === 'atv'
        ? 1.22
        : def.type === 'tank'
        ? 3.55
        : def.type === 'truck_transport'
        ? 3.65
        : def.type === 'apc'
        ? 3.35
        : 2.65;
      let safeYaw = def.spawnYaw || 0;
      const safeSpawn = isPlane
        ? this.world.findSafeVehicleSpawnPoint
          ? (() => {
              const airSafe = this.world.findSafeVehicleSpawnPoint(
                sx,
                sz,
                safeYaw,
                7.2,
                6.2,
                this.vehicles,
                true
              );
              airSafe.y += sy || 0;
              return airSafe;
            })()
          : new THREE.Vector3(sx, this.world.getGroundHeightAt(sx, sz) + (sy || 0), sz)
        : this.world.findSafeVehicleSpawnPoint
        ? (() => {
            const gndSafe = this.world.findSafeVehicleSpawnPoint(
              sx,
              sz,
              safeYaw,
              halfW,
              halfL,
              this.vehicles,
              Boolean(def.isEmplacement || def.type === 'trebuchet')
            );
            if (typeof gndSafe.safeYaw === 'number') {
              safeYaw = gndSafe.safeYaw;
            }
            gndSafe.y += sy || 0;
            return gndSafe;
          })()
        : new THREE.Vector3(sx, this.world.getGroundHeightAt(sx, sz) + (sy || 0), sz);
      const safePatrolPoints = def.patrolPoints.map((p) => {
        if (isPlane) {
          return new THREE.Vector3(p[0], p[1] || 135, p[2]);
        }
        const pushed = this.world.pushOutOfBuildingFootprint
          ? this.world.pushOutOfBuildingFootprint(p[0], p[2], halfL + 5.5)
          : { x: p[0], z: p[2] };
        return new THREE.Vector3(pushed.x, this.world.getGroundHeightAt(pushed.x, pushed.z), pushed.z);
      });
      const cfg = {
        ...def,
        isAircraft: isPlane,
        spawnPos: safeSpawn,
        spawnYaw: safeYaw,
        patrolPoints: safePatrolPoints
      };
      this.spawnVehicle(cfg);
    }
  }

  spawnVehicle(cfg) {
    const { group, wheels, turretPivot, barrelGroup, dynamicNodes } = createVehicleMesh(cfg);
    group.position.copy(cfg.spawnPos);
    group.rotation.y = cfg.spawnYaw;
    this.scene.add(group);

    const isInitialReinforcement = false;
    const initialDelay = 0;

    const isHeli = Boolean(
      cfg.isHelicopter ||
        cfg.aircraftRole === 'heli_transport' ||
        cfg.aircraftRole === 'heli_attack'
    );
    const isPlane = Boolean(cfg.type === 'plane' || cfg.isAircraft || isHeli);
    const isRegularB2 = Boolean(
      isPlane && cfg.aircraftRole === 'b2_spirit' && !String(cfg.id || '').startsWith('secret_')
    );
    const b2Locked = isRegularB2 && !this.isB2UnlockedForTeam(cfg.team);
    if (isInitialReinforcement || b2Locked) {
      group.visible = false;
    }

    const isLightBikeOrMount = Boolean(
      cfg.isWarehouseBike ||
        cfg.type === 'bike' ||
        cfg.type === 'atv' ||
        cfg.type === 'warhorse' ||
        cfg.type === 'raptor_mount'
    );
    const isHeavyArmorType = Boolean(
      !isPlane && (cfg.type === 'tank' || cfg.type === 'apc' || cfg.type === 'aa' || cfg.type === 'trex_mount')
    );
    const ticketCost = isPlane
      ? cfg.aircraftRole === 'b2_spirit'
        ? VEHICLE_STATS.TICKET_COST_B2_SPIRIT || 45
        : cfg.aircraftRole === 'gunship'
        ? VEHICLE_STATS.TICKET_COST_GUNSHIP || 34
        : cfg.aircraftRole === 'heli_transport'
        ? VEHICLE_STATS.TICKET_COST_HELI_TRANSPORT || 18
        : cfg.aircraftRole === 'heli_attack'
        ? VEHICLE_STATS.TICKET_COST_HELI_ATTACK || 26
        : VEHICLE_STATS.TICKET_COST_PLANE || 30
      : cfg.type === 'tank' || cfg.type === 'trex_mount'
      ? VEHICLE_STATS.TICKET_COST_TANK || 24
      : cfg.type === 'apc' || cfg.type === 'aa'
      ? VEHICLE_STATS.TICKET_COST_APC || 16
      : cfg.type === 'truck_transport'
      ? VEHICLE_STATS.TICKET_COST_TRUCK || 6
      : isLightBikeOrMount
      ? 4
      : VEHICLE_STATS.TICKET_COST_HUMVEE || 8;
    const factionMoneyCost = isPlane
      ? cfg.aircraftRole === 'b2_spirit'
        ? VEHICLE_STATS.FACTION_COST_B2_SPIRIT || 2500
        : cfg.aircraftRole === 'heli_transport'
        ? VEHICLE_STATS.FACTION_COST_HELI_TRANSPORT || 700
        : cfg.aircraftRole === 'heli_attack'
        ? VEHICLE_STATS.FACTION_COST_HELI_ATTACK || 1150
        : VEHICLE_STATS.FACTION_COST_PLANE || 1500
      : cfg.type === 'tank'
      ? VEHICLE_STATS.FACTION_COST_TANK || 1300
      : cfg.type === 'apc'
      ? VEHICLE_STATS.FACTION_COST_APC || 800
      : cfg.type === 'aa'
      ? VEHICLE_STATS.FACTION_COST_AA || 850
      : cfg.type === 'truck_transport'
      ? VEHICLE_STATS.FACTION_COST_TRUCK || 250
      : cfg.type === 'humvee'
      ? VEHICLE_STATS.FACTION_COST_CAR || 350
      : 0;
    const ticketCategory = isPlane ? 'PLANE' : isHeavyArmorType ? 'TANK' : 'CAR';
    const statBlock = isPlane
      ? cfg.aircraftRole === 'heli_transport'
        ? cfg.team === 'RU' && VEHICLE_STATS.HELI_MI8
          ? VEHICLE_STATS.HELI_MI8
          : VEHICLE_STATS.HELI_TRANSPORT
        : cfg.aircraftRole === 'heli_attack'
        ? cfg.team === 'RU' && VEHICLE_STATS.HELI_KA52
          ? VEHICLE_STATS.HELI_KA52
          : VEHICLE_STATS.HELI_ATTACK
        : cfg.aircraftRole === 'wright_flyer'
        ? VEHICLE_STATS.PLANE_WRIGHT_FLYER
        : cfg.aircraftRole === 'b2_spirit'
        ? VEHICLE_STATS.PLANE_B2_SPIRIT
        : cfg.aircraftRole === 'fighter'
        ? VEHICLE_STATS.PLANE_FIGHTER
        : cfg.aircraftRole === 'gunship'
        ? VEHICLE_STATS.PLANE_GUNSHIP
        : cfg.aircraftRole === 'bomber'
        ? VEHICLE_STATS.PLANE_BOMBER
        : VEHICLE_STATS.PLANE_CAS
      : cfg.isEmplacement
      ? VEHICLE_STATS.EMPLACEMENT
      : cfg.type === 'tank'
      ? VEHICLE_STATS.TANK
      : cfg.type === 'aa'
      ? VEHICLE_STATS.AA_VEHICLE
      : cfg.type === 'apc'
      ? VEHICLE_STATS.APC
      : cfg.type === 'truck_transport'
      ? VEHICLE_STATS.TRUCK_TRANSPORT
      : cfg.type === 'atv'
      ? VEHICLE_STATS.ATV_QUAD
      : cfg.type === 'bike'
      ? VEHICLE_STATS.BIKE_250CC_2T
      : VEHICLE_STATS.HUMVEE;
    const turnRate =
      cfg.turnRate ?? statBlock.turnRate ?? (cfg.type === 'tank' ? 0.95 : cfg.type === 'apc' ? 1.22 : 1.45);
    const accelRate =
      cfg.accelRate ?? statBlock.accelRate ?? (cfg.type === 'tank' ? 1.35 : cfg.type === 'apc' ? 1.85 : 2.45);
    const brakeRate =
      cfg.brakeRate ?? statBlock.brakeRate ?? (cfg.type === 'tank' ? 2.2 : cfg.type === 'apc' ? 2.6 : 3.2);
    const hullHalfWidth = isPlane
      ? isHeli
        ? 3.8
        : cfg.aircraftRole === 'b2_spirit'
        ? 7.5
        : cfg.aircraftRole === 'wright_flyer'
        ? 6.2
        : 4.8
      : cfg.type === 'warhorse'
      ? 0.28
      : cfg.type === 'raptor_mount'
      ? 0.55
      : cfg.type === 'bike'
      ? 0.48
      : cfg.type === 'atv'
      ? 0.85
      : cfg.isEmplacement
      ? 1.15
      : cfg.type === 'tank'
      ? 1.95
      : cfg.type === 'truck_transport'
      ? 1.55
      : cfg.type === 'apc' || cfg.type === 'aa'
      ? 1.65
      : 1.45;
    const hullHalfLength = isPlane
      ? isHeli
        ? 4.4
        : 4.8
      : cfg.type === 'warhorse'
      ? 0.65
      : cfg.type === 'raptor_mount'
      ? 1.1
      : cfg.type === 'bike'
      ? 1.02
      : cfg.type === 'atv'
      ? 1.22
      : cfg.isEmplacement
      ? 1.15
      : cfg.type === 'tank'
      ? 3.55
      : cfg.type === 'truck_transport'
      ? 3.65
      : cfg.type === 'apc' || cfg.type === 'aa'
      ? 3.35
      : 2.65;
    const massTonnes =
      cfg.massTonnes ??
      statBlock.massTonnes ??
      (isPlane
        ? isHeli
          ? 10.2
          : 18
        : cfg.type === 'bike'
        ? 0.18
        : cfg.type === 'atv'
        ? 0.42
        : cfg.isEmplacement
        ? 2.5
        : cfg.type === 'tank'
        ? 65
        : cfg.type === 'truck_transport'
        ? 12.5
        : cfg.type === 'apc' || cfg.type === 'aa'
        ? 16
        : 5.5);

    const vehicle = {
      ...cfg,
      isAircraft: isPlane,
      isHelicopter: isHeli,
      turnRate,
      accelRate,
      brakeRate,
      minTurnRadiusM: cfg.minTurnRadiusM ?? statBlock.minTurnRadiusM ?? null,
      maxLatAccelMs2: cfg.maxLatAccelMs2 ?? statBlock.maxLatAccelMs2 ?? null,
      canNeutralPivot: Boolean(cfg.canNeutralPivot ?? statBlock.canNeutralPivot ?? false),
      maxTurnAccelMs2: cfg.maxTurnAccelMs2 ?? statBlock.maxTurnAccelMs2 ?? null,
      hullHalfWidth,
      hullHalfLength,
      massTonnes,
      ticketCost,
      factionMoneyCost,
      ticketCategory,
      b2LockedUntilKills: b2Locked,
      hp: cfg.maxHp,
      hullIntegrityPct: 100,
      armorZones: { front: 100, left: 100, right: 100, rear: 100 },
      maxEraBlocks: cfg.type === 'tank' ? 6 : cfg.type === 'apc' ? 2 : 0,
      eraBlocksIntact: cfg.type === 'tank' ? 6 : cfg.type === 'apc' ? 2 : 0,
      subsystems: { tracks: 'OK', turret: 'OK', mainGun: 'OK', engine: 'OK', optics: 'OK' },
      fuelPct: 100,
      airframeParts: isPlane
        ? { leftWing: 100, rightWing: 100, engines: 100, tail: 100, avionics: 100, cockpit: 100 }
        : null,
      lastAirframePart: null,
      lastHitZone: 'FRONT',
      lastHitDesc: '',
      climbOffsetY: 0,
      armor: cfg.type === 'warhorse' ? cfg.maxArmor || 120 : 0,
      maxArmor: cfg.type === 'warhorse' ? cfg.maxArmor || 120 : 0,
      dead: isInitialReinforcement || b2Locked,
      respawnTimer: b2Locked ? 999999 : initialDelay,
      replacementTicketPaid: false,
      _killCredited: false,
      pos: group.position,
      yaw: cfg.spawnYaw,
      pitch: 0,
      roll: 0,
      turretYaw: cfg.spawnYaw,
      turretPitch: 0,
      forwardSpeed: 0,
      flareCooldown: 0,
      flareActiveTimer: 0,
      aiPilotActive: false,
      aiSortieLaunchDelay: isPlane ? 2.5 + Math.random() * 2.5 : 0,
      driver: null,
      npcDriver: null,
      activeWeaponSlot: 0, // 0 = Main Cannon / Primary, 1 = Secondary / Rockets / A2A Missiles
      maxFireCooldown: 60 / (cfg.rpm || 18),
      fireCooldown: 0,
      coaxCooldown: 0,
      coaxHeat: 0,
      coaxOverheated: false,
      barrelRecoil: 0,
      patrolIndex: 0,
      aiFireTimer: cfg.isAirbaseDefenseBattery ? 0.12 : 1.5 + Math.random() * 2.5,
      setupState: cfg.type === 'trebuchet' ? 'UNSET' : 'READY_FIRING',
      setupProgress: cfg.type === 'trebuchet' ? 0 : 1.0,
      crewCalled: false,
      assignedCrewBots: [],
      armSwingTimer: 0,
      bouldersLaunched: 0,
      commandedTargetPos: null,
      mesh: group,
      turretPivot,
      barrelGroup,
      wheels,
      dynamicNodes: dynamicNodes || group.userData?.dynamicNodes || null,
      controlSurfaces: group.userData?.controlSurfaces || null,
      vortexTimer: 0
    };

    if (cfg.type === 'trebuchet') {
      if (group.userData?.boulderMesh) group.userData.boulderMesh.visible = false;
      if (group.userData?.fireAuraMesh) group.userData.fireAuraMesh.visible = false;
      if (barrelGroup) barrelGroup.rotation.x = 0.52;
    }

    if (isPlane) {
      createAircraftFlightFSM(vehicle);
    } else {
      createGroundVehicleFSM(vehicle);
    }
    createVehicleSubsystemsFSM(vehicle);
    const seatNames = getVehicleSeatLayout(vehicle);
    vehicle.seatNames = seatNames;
    vehicle.crewSeats = new Array(seatNames.length).fill(null);
    vehicle.aiPassengers = [];
    // Optional AI vehicle attachment rolls (modern ground armor & light tactical cars):
    // Players override these with their own purchased Vehicle Bay attachments when boarding!
    if (!isPlane && !cfg.isEmplacement && (!this.world?.era || this.world.era === 'modern')) {
      if (cfg.type === 'tank') {
        if (Math.random() < 0.25) {
          vehicle.hasMinePlow = true;
          vehicle.hasDozerBlade = true;
        }
        if (Math.random() < 0.30) {
          vehicle.hasLoaderPintleMg = true;
        }
      } else if (cfg.type === 'humvee' || cfg.type === 'car') {
        const roll = Math.random();
        if (roll < 0.15) {
          vehicle.transportTurretId = 'mk19_agl';
          vehicle.transportTurretLabel = 'MK19 40MM AGL';
        } else if (roll < 0.27) {
          vehicle.transportTurretId = 'm134_minigun';
          vehicle.transportTurretLabel = 'M134 MINIGUN';
        } else if (roll < 0.35) {
          vehicle.transportTurretId = 'tow_atgm';
          vehicle.transportTurretLabel = 'TOW / KORNET ATGM';
        } else {
          vehicle.transportTurretId = 'hmg';
          vehicle.transportTurretLabel = '.50 CAL HMG';
        }
      }
    }
    initVehicleOrdnance(vehicle);

    const vehHitMeshes = [];
    vehicle.hitMeshes = vehHitMeshes;
    vehicle.hitRadius = isPlane
      ? cfg.type === 'gunship' ||
        cfg.type === 'bomber' ||
        cfg.aircraftRole === 'gunship' ||
        cfg.aircraftRole === 'bomber' ||
        cfg.aircraftRole === 'b2_spirit'
        ? 24.0
        : 13.0
      : 6.5;
    vehicle.fleetIndex = this.vehicles.length;

    group.traverse((child) => {
      if (child.isMesh) {
        child.userData.vehicle = vehicle;
        if (!child.userData.skipHitbox) {
          vehHitMeshes.push(child);
          this.hitMeshes.push(child);
        }
      }
    });

    this.vehicles.push(vehicle);
    return vehicle;
  }

  /**
   * Spawns or repositions the player's personal Armored Warhorse (`warhorse`) when deploying
   * as `mounted_knight` ("Knight on Horse with Bow") in the Medieval Era!
   */
  spawnOrGetPersonalMount(team = 'US', worldPos, yaw = 0, mountType = 'warhorse') {
    const mountId = `player_personal_${mountType}_${team.toLowerCase()}`;
    let existing = this.vehicles.find((v) => v && v.id === mountId);
    const spawnPos = new THREE.Vector3(
      worldPos.x,
      this.world.getGroundHeightAt(worldPos.x, worldPos.z),
      worldPos.z
    );
    if (existing) {
      existing.dead = false;
      existing.hp = existing.maxHp || 340;
      existing.armor = existing.maxArmor || 120;
      existing.respawnTimer = 0;
      existing.driver = null;
      existing.npcDriver = null;
      existing.pos.copy(spawnPos);
      existing.yaw = yaw;
      existing.turretYaw = yaw;
      existing.forwardSpeed = 0;
      existing.mesh.visible = true;
      existing.mesh.position.copy(spawnPos);
      existing.mesh.rotation.set(0, yaw, 0);
      return existing;
    }

    const cfg = {
      id: mountId,
      name:
        team === 'RU'
          ? 'IMPERIAL ROYAL WARHORSE (KNIGHT LONGBOW)'
          : 'ROYAL BARDED DESTRIER WARHORSE (KNIGHT LONGBOW)',
      type: mountType,
      isHorseMount: true,
      team,
      spawnPos,
      spawnYaw: yaw,
      maxHp: 340,
      speed: 13.5,
      accelRate: 1.95,
      brakeRate: 4.5,
      turnRate: 1.85,
      weaponType: 'mounted_warbow',
      rpm: 95,
      patrolPoints: [spawnPos.clone()]
    };
    return this.spawnVehicle(cfg);
  }

  /**
   * Spawns a Squad-style Mountable Base-Building Emplacement (`emplace_hmg`, `emplace_aa`, `emplace_mortar`)
   * inside a constructed gun pit so the player or AI can mount it with [E] and operate it!
   */
  spawnEmplacement(emplaceType, team = 'US', worldPos, yaw = 0) {
    const isUS = team === 'US';
    const nameMap = {
      emplace_hmg: isUS ? '.50 CAL M2HB HMG EMPLACEMENT' : 'NSV 12.7MM HMG EMPLACEMENT',
      emplace_aa: isUS ? 'C-RAM / ZU-23-2 AA + STINGER EMPLACEMENT' : 'ZU-23-2 TWIN 23MM + IGLA AA EMPLACEMENT',
      emplace_mortar: isUS ? '81MM M252 INDIRECT-FIRE MORTAR PIT' : '82MM 2B14 PODNOS MORTAR PIT',
      trebuchet: isUS ? 'ROYAL COUNTERWEIGHT SIEGE TREBUCHET' : 'IMPERIAL COUNTERWEIGHT SIEGE TREBUCHET'
    };
    const rpmMap = {
      emplace_hmg: VEHICLE_STATS.RPM_EMPLACE_HMG || 750,
      emplace_aa: VEHICLE_STATS.RPM_EMPLACE_AA || 1100,
      emplace_mortar: VEHICLE_STATS.RPM_MORTAR || 24,
      trebuchet: 28
    };
    const weaponMap = {
      emplace_hmg: 'hmg',
      emplace_aa: 'aa_autocannon',
      emplace_mortar: 'mortar_tube',
      trebuchet: 'trebuchet_boulder'
    };
    const cfg = {
      id: `${team.toLowerCase()}_${emplaceType}_${Date.now()}_${Math.floor(Math.random() * 999)}`,
      name: nameMap[emplaceType] || '.50 CAL HMG EMPLACEMENT',
      type: emplaceType,
      isEmplacement: true,
      team,
      spawnPos: worldPos.clone(),
      spawnYaw: yaw,
      maxHp: VEHICLE_STATS.EMPLACEMENT.maxHp || 650,
      speed: 0,
      weaponType: weaponMap[emplaceType] || 'hmg',
      rpm: rpmMap[emplaceType] || 750,
      coaxRpm: 35,
      patrolPoints: []
    };
    return this.spawnVehicle(cfg);
  }

  /**
   * Finds the nearest friendly (or uncrewed) Siege Trebuchet within `maxDist` meters of `pos`.
   */
  findNearestTrebuchet(pos, maxDist = 85.0, team = null) {
    let best = null;
    let bestDist = maxDist;
    for (const v of this.vehicles) {
      if (!v || v.dead || v.type !== 'trebuchet') continue;
      if (team && v.team !== team) continue;
      const d = v.pos.distanceTo(pos);
      if (d <= bestDist) {
        bestDist = d;
        best = v;
      }
    }
    return best;
  }

  /**
   * Summons 3 nearby friendly soldiers to run over to a Siege Trebuchet (`treb`), wind the
   * counterweight winch wheels to set it up (`setupProgress: 0 -> 1.0`), load flaming boulders,
   * and continuously hurl boulders toward enemy concentrations & castles!
   * If no friendly trebuchet is within 55m, constructs a new Field Siege Trebuchet frame 9m ahead of the player!
   */
  callMenToSetupTrebuchet(player, botManager, preferredTrebuchet = null) {
    if (!player) return null;
    const team = player.team || 'US';
    let treb = preferredTrebuchet || this.findNearestTrebuchet(player.pos, 65.0, team);

    if (!treb) {
      const fwd = new THREE.Vector3(-Math.sin(player.yaw || 0), 0, -Math.cos(player.yaw || 0));
      const rawX = player.pos.x + fwd.x * 9.5;
      const rawZ = player.pos.z + fwd.z * 9.5;
      const safe = this.world?.pushOutOfBuildingFootprint
        ? this.world.pushOutOfBuildingFootprint(rawX, rawZ, 4.5)
        : { x: rawX, z: rawZ };
      const spawnPos = new THREE.Vector3(
        safe.x,
        this.world ? this.world.getGroundHeightAt(safe.x, safe.z) : player.pos.y,
        safe.z
      );
      treb = this.spawnEmplacement('trebuchet', team, spawnPos, player.yaw || 0);
    }

    // Designate target point along player's sightline (or towards enemy territory)
    const lookFwd = new THREE.Vector3(-Math.sin(player.yaw || 0), 0, -Math.cos(player.yaw || 0));
    const aimDist = 185;
    const tx = THREE.MathUtils.clamp(treb.pos.x + lookFwd.x * aimDist, -980, 980);
    const tz = THREE.MathUtils.clamp(treb.pos.z + lookFwd.z * aimDist, -580, 580);
    const ty = this.world ? this.world.getGroundHeightAt(tx, tz) : 0;
    treb.commandedTargetPos = new THREE.Vector3(tx, ty + 0.5, tz);

    // Summon up to 3 friendly infantry bots to crew & winch this trebuchet
    const crewBots = [];
    if (botManager && Array.isArray(botManager.bots)) {
      const candidates = botManager.bots
        .filter(
          (b) =>
            b &&
            !b.dead &&
            !b.downed &&
            !b.drivingVehicle &&
            b.team === team &&
            (!b.assignedTrebuchet || b.assignedTrebuchet === treb)
        )
        .sort((a, b) => a.pos.distanceToSquared(treb.pos) - b.pos.distanceToSquared(treb.pos));

      for (let i = 0; i < Math.min(3, candidates.length); i++) {
        const b = candidates[i];
        b.assignedTrebuchet = treb;
        b.trebuchetCrewSlot = i;
        // If the summoned soldier is far away (>22m), rally them close to the trebuchet so the player sees them run up!
        if (b.pos.distanceTo(treb.pos) > 22) {
          const angle = (player.yaw || 0) + Math.PI + (i - 1) * 0.65;
          const rx = treb.pos.x + Math.cos(angle) * 11.5;
          const rz = treb.pos.z + Math.sin(angle) * 11.5;
          b.pos.set(rx, this.world ? this.world.getGroundHeightAt(rx, rz) : treb.pos.y, rz);
          if (b.mesh) b.mesh.position.copy(b.pos);
        }
        crewBots.push(b);
      }
    }

    treb.assignedCrewBots = crewBots;
    treb.crewCalled = true;
    if ((treb.setupProgress || 0) < 1.0) {
      treb.setupState = 'SETTING_UP';
      treb.setupProgress = Math.max(treb.setupProgress || 0, 0.25);
    } else {
      treb.setupState = 'READY_FIRING';
      this.fireTrebuchetBoulder(treb, treb.commandedTargetPos, player, botManager);
    }

    sound.playRadioBeep?.(false);
    if (player.onAwardXp) {
      player.onAwardXp(
        35,
        treb.setupState === 'READY_FIRING'
          ? `☄️ SIEGE CREW (${crewBots.length} MEN) LAUNCHING BOULDER BARRAGE FROM ${treb.name}!`
          : `🏰 CALLED ${crewBots.length} MEN TO SET UP ${treb.name} & HURL BOULDERS AT THE ENEMY!`
      );
    }
    return treb;
  }

  /**
   * Launches a flaming counterweight stone boulder from a Siege Trebuchet (`v`) toward `targetPos`
   * with full throwing-arm whip animation!
   */
  fireTrebuchetBoulder(v, targetPos, player = null, botManager = null) {
    if (!v || v.dead || !targetPos) return false;
    v.armSwingTimer = 1.15;
    v.barrelRecoil = 1.45;
    v.bouldersLaunched = (v.bouldersLaunched || 0) + 1;
    v.aiFireTimer = 4.2 + Math.random() * 1.6;

    const distToPlayer = player ? v.pos.distanceTo(player.pos) : 999;
    if (distToPlayer < 220) {
      sound.playRocketLaunch?.(distToPlayer);
      if (player && distToPlayer < 35) {
        player.addShake?.(0.28);
      }
    }
    if (this.world?.spawnDebris) {
      this.world.spawnDebris(
        tmpVec3(v.pos.x, v.pos.y + 4.4, v.pos.z),
        COLOR_FIRE_ORANGE,
        7
      );
    }

    const g = PROJECTILES.MORTAR_SHELL?.gravity || 18.0;
    const dx = targetPos.x - v.pos.x;
    const dz = targetPos.z - v.pos.z;
    const dy = (targetPos.y || 0) - (v.pos.y + 4.8);
    const horizDist = Math.max(24, Math.hypot(dx, dz));
    const flightTime = THREE.MathUtils.clamp(2.1 + horizDist / 110, 2.1, 5.8);
    const vx = dx / flightTime;
    const vz = dz / flightTime;
    const vy = (dy + 0.5 * g * flightTime * flightTime) / flightTime;

    const mMesh = new THREE.Mesh(SHARED_TREB_BOULDER_GEO, SHARED_TREB_BOULDER_MAT);
    mMesh.position.set(v.pos.x, v.pos.y + 4.8, v.pos.z);
    this.scene.add(mMesh);

    const crewLead =
      (Array.isArray(v.assignedCrewBots) && v.assignedCrewBots.find((b) => b && !b.dead)) ||
      v.npcDriver ||
      (v.team === player?.team ? player : null) || {
        name: v.name,
        team: v.team,
        isAiVehicle: true,
        pos: v.pos.clone()
      };

    this.world.projectiles.push({
      type: 'mortar_shell',
      isTrebBoulder: true,
      weaponName: 'SIEGE TREBUCHET BOULDER',
      mesh: mMesh,
      vel: new THREE.Vector3(vx, vy, vz),
      gravity: g,
      life: flightTime + 2.5,
      blastRadius: 14.5,
      blastDamage: 380,
      owner: crewLead
    });
    return true;
  }

  findNearestEnterable(pos, maxDist = 7.5, playerTeam = null) {
    let best = null;
    let bestScore = Infinity;
    for (const v of this.vehicles) {
      if (v.dead) continue;
      const seatCount = v.seatNames ? v.seatNames.length : getVehicleSeatLayout(v).length;
      const hasRemoteDriver = Boolean(v.remoteDriverId);
      if (v.driver) continue;
      // Allow boarding a friendly human-driven multi-crew vehicle into an open Gunner/Passenger seat!
      if (hasRemoteDriver) {
        if (!playerTeam || v.team !== playerTeam || seatCount <= 1) continue;
        const remoteOccupied =
          1 + (v.remoteGunnerId ? 1 : 0) + (Array.isArray(v.remotePassengers) ? v.remotePassengers.length : 0);
        if (remoteOccupied >= seatCount) continue;
      }
      // Allow player to enter any unoccupied vehicle OR commandeer a friendly NPC-driven vehicle!
      if (v.npcDriver && playerTeam && v.team !== playerTeam) continue;
      if (v.isAircraft && v.aiPilotActive && playerTeam && v.team !== playerTeam) continue;
      const isActiveRidePickup = Boolean(
        v.rideTask && v.rideTask.active && v.rideTask.phase !== 'RTB_DEPART' && (!playerTeam || v.team === playerTeam)
      );
      const effMax = isActiveRidePickup && v.isHelicopter
        ? Math.max(maxDist, 14.5)
        : v.isAircraft
        ? Math.max(maxDist, 10.5)
        : isActiveRidePickup
        ? Math.max(maxDist, 9.5)
        : maxDist;
      const d = v.pos.distanceTo(pos);
      if (d >= effMax) continue;
      // Prioritize player's requested Ride vehicle symmetrically regardless of array order!
      const priorityBonus = isActiveRidePickup ? 12.0 : v.isAircraft ? 2.5 : 0;
      const score = d - priorityBonus;
      if (score < bestScore) {
        bestScore = score;
        best = v;
      }
    }
    return best;
  }

  /**
   * Replenishes 100% of finite vehicle ordnance pools + ERA blocks + countermeasures.
   */
  rearmVehicleOrdnance(v) {
    if (!v) return false;
    let rearmed = false;
    if (!v.maxOrdnancePools && !v.isSecretOmegaFlyer) {
      initVehicleOrdnance(v);
    }
    if (v.maxOrdnancePools && v.ordnancePools) {
      for (const k of Object.keys(v.maxOrdnancePools)) {
        if ((v.ordnancePools[k] ?? 0) < v.maxOrdnancePools[k]) {
          v.ordnancePools[k] = v.maxOrdnancePools[k];
          rearmed = true;
        }
      }
    }
    if ((v.eraBlocksIntact ?? 0) < (v.maxEraBlocks || 0)) {
      v.eraBlocksIntact = v.maxEraBlocks || 0;
      rearmed = true;
    }
    if ((v.flareCooldown || 0) > 0) {
      v.flareCooldown = 0;
      rearmed = true;
    }
    v.coaxHeat = 0;
    v.coaxOverheated = false;
    if (v.subsystems) {
      v.subsystems.tracks = 'OK';
      v.subsystems.turret = 'OK';
      v.subsystems.mainGun = 'OK';
      v.subsystems.engine = 'OK';
      v.subsystems.optics = 'OK';
    }
    v.fuelPct = 100;
    if (v.airframeParts) {
      v.airframeParts.leftWing = 100;
      v.airframeParts.rightWing = 100;
      v.airframeParts.engines = 100;
      v.airframeParts.tail = 100;
      v.airframeParts.avionics = 100;
      v.airframeParts.cockpit = 100;
    }
    v.opticsGlitchTimer = 0;
    v.sensorGlitchTimer = 0;
    return rearmed;
  }

  /**
   * Triggered when pressing `[R]` inside a ground vehicle:
   * Immediately rearms ordnance & patches hull if inside a Friendly FOB, HQ Motor Pool, or `[7]` Field Ammo Stash,
   * or displays clear tactical guidance if parked inside an uncaptured Neutral/Enemy FOB!
   */
  triggerManualVehicleRearm(v) {
    if (!v || v.dead || v.isAircraft) return false;
    const drv = v.driver;
    let inZone = Boolean(v.inRearmZone);
    if (!inZone) {
      const hqBase =
        v.team === 'RU'
          ? this.world?.spawns?.RU_BASE || { x: 1520, z: 0 }
          : this.world?.spawns?.US_BASE || { x: -1520, z: 0 };
      if (Math.hypot(v.pos.x - hqBase.x, v.pos.z - hqBase.z) <= 145) {
        inZone = true;
        v.activeSupplyLabel = 'HQ MOTOR POOL DEPOT';
      } else if (Array.isArray(this.world?.flags)) {
        for (let fi = 0; fi < this.world.flags.length; fi++) {
          const fl = this.world.flags[fi];
          if (
            fl &&
            fl.owner === v.team &&
            Math.hypot(v.pos.x - fl.pos.x, v.pos.z - fl.pos.z) <= (fl.radius || 34) + 10
          ) {
            inZone = true;
            v.activeSupplyLabel = `OBJ ${fl.id} FORWARD BASE DEPOT`;
            break;
          }
        }
      }
      if (!inZone && Array.isArray(this.world?.ammoCrates)) {
        for (let ci = 0; ci < this.world.ammoCrates.length; ci++) {
          const crate = this.world.ammoCrates[ci];
          if (
            crate &&
            (!crate.team || crate.team === v.team) &&
            crate.pos &&
            Math.hypot(v.pos.x - crate.pos.x, v.pos.z - crate.pos.z) <= 16.0
          ) {
            inZone = true;
            v.activeSupplyLabel = 'FIELD AMMO & VEHICLE LOGISTICS STASH [7]';
            break;
          }
        }
      }
      if (inZone) v.inRearmZone = true;
    }
    if (inZone) {
      const didRearm = this.rearmVehicleOrdnance(v);
      let didHeal = false;
      if (v.hp < v.maxHp) {
        v.hp = Math.min(v.maxHp, v.hp + 160);
        v.hullIntegrityPct = Math.round((v.hp / Math.max(1, v.maxHp)) * 100);
        didHeal = true;
      }
      sound.playReload?.();
      if (drv?.onAwardXp) {
        const lbl = v.activeSupplyLabel || 'VEHICLE LOGISTICS DEPOT';
        drv.onAwardXp(
          didRearm || didHeal ? 15 : 0,
          didRearm || didHeal
            ? `🛠️⛽ ${lbl}: ORDNANCE REARMED & HULL SERVICED!`
            : `✅ ${lbl}: ORDNANCE & HULL ALREADY AT 100%!`
        );
      }
      return true;
    }

    let uncapturedFob = null;
    if (Array.isArray(this.world?.flags)) {
      for (let fi = 0; fi < this.world.flags.length; fi++) {
        const fl = this.world.flags[fi];
        if (fl && Math.hypot(v.pos.x - fl.pos.x, v.pos.z - fl.pos.z) <= (fl.radius || 34) + 14) {
          uncapturedFob = fl;
          break;
        }
      }
    }
    sound.playEmptyClick?.();
    if (drv?.onAwardXp) {
      if (uncapturedFob && uncapturedFob.owner !== v.team) {
        const progPct = Math.round(Math.abs(uncapturedFob.captureProgress || 0));
        drv.onAwardXp(
          0,
          `⚠️ OBJ ${uncapturedFob.id} IS ${uncapturedFob.owner} (${progPct}%) — STAY IN CIRCLE TO CAPTURE FOB FIRST (OR DROP [7] AMMO STASH / RETURN TO HQ) TO RESUPPLY!`
        );
      } else {
        drv.onAwardXp(
          0,
          '⛽ NO VEHICLE DEPOT HERE — DRIVE TO CAPTURED FRIENDLY FOB, HQ MOTOR POOL, OR DEPLOY [7] AMMO STASH TO REARM!'
        );
      }
    }
    return false;
  }

  /**
   * Spawns a persistent 20-second burning 3D Vehicle Wreck at `vehicle.pos` providing real LOS/ballistic cover!
   */
  spawnVehicleWreck(vehicle) {
    if (
      !vehicle ||
      !this.scene ||
      vehicle.isWarehouseBike ||
      vehicle.type === 'bike' ||
      vehicle.type === 'atv' ||
      vehicle.type === 'warhorse' ||
      vehicle.type === 'raptor_mount' ||
      vehicle.type === 'trex_mount' ||
      vehicle.isSecretOmegaFlyer
    ) {
      return null;
    }
    if (!this.activeWrecks) this.activeWrecks = [];
    if (this.activeWrecks.length >= 14) {
      const oldest = this.activeWrecks.shift();
      if (oldest?.mesh) this.scene.remove(oldest.mesh);
    }
    const gY = this.world ? this.world.getGroundHeightAt(vehicle.pos.x, vehicle.pos.z) : vehicle.pos.y;
    const grp = new THREE.Group();
    const fireGlow = new THREE.Mesh(SHARED_WRECK_FIRE_GEO, SHARED_WRECK_FIRE_MAT);

    if (vehicle.isAircraft) {
      const aRole = vehicle.aircraftRole || 'fighter';
      grp.userData.wreckKind = 'aircraft';
      grp.userData.aircraftRole = aRole;

      // Ground crash scorch / skid crater disc
      const scorch = new THREE.Mesh(SHARED_AIR_SCORCH_GEO, SHARED_WRECK_SCORCH_MAT);
      scorch.position.set(0, 0.05, 0.4);
      scorch.scale.set(aRole === 'gunship' || aRole === 'b2_spirit' ? 1.45 : 1.05, 1, 1.35);
      grp.add(scorch);

      if (aRole === 'b2_spirit') {
        // Crashed Stealth Flying-Wing Wreck: nose-buried center body + sheared jagged delta wings (zero tail/turret!)
        const centerWing = new THREE.Mesh(SHARED_AIR_B2_CENTER_GEO, SHARED_WRECK_HULL_MAT);
        centerWing.name = 'aircraftWreckFuselage';
        centerWing.position.set(0, 0.58, -0.2);
        centerWing.rotation.set(-0.18, 0.08, 0.11);
        grp.add(centerWing);

        const leftWing = new THREE.Mesh(SHARED_AIR_B2_WING_GEO, SHARED_WRECK_CHAR_MAT);
        leftWing.name = 'aircraftWreckWingL';
        leftWing.position.set(-4.2, 0.85, 0.75);
        leftWing.rotation.set(-0.12, 0.42, 0.22);
        grp.add(leftWing);

        const rightWing = new THREE.Mesh(SHARED_AIR_B2_WING_GEO, SHARED_WRECK_CHAR_MAT);
        rightWing.name = 'aircraftWreckWingR';
        rightWing.position.set(4.1, 0.24, 1.35); // Sheared starboard wing lying flat on ground
        rightWing.rotation.set(0.05, -0.58, -0.08);
        grp.add(rightWing);

        fireGlow.position.set(-0.4, 0.95, 0.35);
        fireGlow.scale.set(1.45, 1.1, 1.35);
      } else if (aRole === 'gunship') {
        // Crashed AC-130J / Tu-95MS Heavy Gunship Wreck: broken pressurized cargo tube + high wing + tall vertical tail fin
        const cargoBody = new THREE.Mesh(SHARED_AIR_CARGO_FUSELAGE_GEO, SHARED_WRECK_HULL_MAT);
        cargoBody.name = 'aircraftWreckFuselage';
        cargoBody.position.set(0, 1.02, 0);
        cargoBody.rotation.set(Math.PI / 2 - 0.14, 0.06, 0.12);
        grp.add(cargoBody);

        const portWing = new THREE.Mesh(SHARED_AIR_CARGO_WING_GEO, SHARED_WRECK_CHAR_MAT);
        portWing.name = 'aircraftWreckWingL';
        portWing.position.set(-3.4, 1.35, -0.35);
        portWing.rotation.set(0.08, 0.12, 0.28);
        grp.add(portWing);

        const stbdWing = new THREE.Mesh(SHARED_AIR_CARGO_WING_GEO, SHARED_WRECK_CHAR_MAT);
        stbdWing.name = 'aircraftWreckWingR';
        stbdWing.position.set(3.8, 0.32, 0.65);
        stbdWing.rotation.set(-0.06, -0.34, -0.14);
        grp.add(stbdWing);

        const tallFin = new THREE.Mesh(SHARED_AIR_TAIL_FIN_GEO, SHARED_WRECK_CHAR_MAT);
        tallFin.name = 'aircraftWreckTailFin';
        tallFin.position.set(0.18, 2.25, 4.15);
        tallFin.scale.set(1.3, 1.45, 1.35);
        tallFin.rotation.set(-0.16, 0.08, 0.15);
        grp.add(tallFin);

        fireGlow.position.set(-0.65, 1.65, -0.45);
        fireGlow.scale.set(1.6, 1.35, 1.5);
      } else if (aRole === 'wright_flyer') {
        // Crashed 1903 Biplane Wreck: splintered upper/lower spruce-and-canvas wings + broken skids
        const lowerWing = new THREE.Mesh(SHARED_AIR_WING_GEO, SHARED_WRECK_WOOD_CHAR_MAT);
        lowerWing.name = 'aircraftWreckWingL';
        lowerWing.position.set(0, 0.32, 0);
        lowerWing.scale.set(1.55, 0.85, 0.9);
        lowerWing.rotation.set(0.08, 0.14, -0.09);
        grp.add(lowerWing);

        const upperWing = new THREE.Mesh(SHARED_AIR_WING_GEO, SHARED_WRECK_CHAR_MAT);
        upperWing.name = 'aircraftWreckFuselage';
        upperWing.position.set(0.25, 0.88, -0.35);
        upperWing.scale.set(1.48, 0.85, 0.9);
        upperWing.rotation.set(-0.24, -0.18, 0.26);
        grp.add(upperWing);

        fireGlow.position.set(0, 0.82, 0.1);
        fireGlow.scale.set(0.95, 0.9, 0.95);
      } else {
        // Crashed Jet Fighter / Bomber / A-10 CAS Wreck: nose-buried fuselage + swept wings + canted twin tail fins + jet nozzles!
        const fuselage = new THREE.Mesh(SHARED_AIR_FUSELAGE_GEO, SHARED_WRECK_HULL_MAT);
        fuselage.name = 'aircraftWreckFuselage';
        fuselage.position.set(0, 0.72, 0.1);
        fuselage.rotation.set(Math.PI / 2 - 0.22, 0.05, 0.14); // Nose buried at -12.6° into ground
        grp.add(fuselage);

        const leftWing = new THREE.Mesh(SHARED_AIR_WING_GEO, SHARED_WRECK_CHAR_MAT);
        leftWing.name = 'aircraftWreckWingL';
        leftWing.position.set(-2.35, 0.92, 0.35);
        leftWing.rotation.set(-0.08, aRole === 'cas' ? 0.06 : 0.34, 0.26); // Tilted skyward
        grp.add(leftWing);

        const rightWing = new THREE.Mesh(SHARED_AIR_WING_GEO, SHARED_WRECK_CHAR_MAT);
        rightWing.name = 'aircraftWreckWingR';
        rightWing.position.set(2.65, 0.22, 1.05); // Sheared wing slab torn off on ground
        rightWing.rotation.set(0.04, aRole === 'cas' ? -0.18 : -0.48, -0.11);
        grp.add(rightWing);

        for (const s of [-1, 1]) {
          const tailFin = new THREE.Mesh(SHARED_AIR_TAIL_FIN_GEO, SHARED_WRECK_HULL_MAT);
          tailFin.name = s < 0 ? 'aircraftWreckTailFinL' : 'aircraftWreckTailFinR';
          tailFin.position.set(s * (aRole === 'cas' ? 1.15 : 0.58), 1.48, 3.05);
          tailFin.rotation.set(-0.18, 0.05, s * -0.24 + 0.12);
          grp.add(tailFin);

          const nozzle = new THREE.Mesh(SHARED_AIR_NOZZLE_GEO, SHARED_WRECK_CHAR_MAT);
          nozzle.position.set(
            s * 0.42,
            aRole === 'cas' ? 1.38 : 0.96,
            aRole === 'cas' ? 1.85 : 3.65
          );
          nozzle.rotation.x = Math.PI / 2 - 0.2;
          grp.add(nozzle);
        }

        fireGlow.position.set(0.1, 1.15, -0.35);
        fireGlow.scale.set(1.25, 1.1, 1.25);
      }
      grp.add(fireGlow);
    } else if (vehicle.type === 'humvee' || vehicle.isEmplacement) {
      // Charred 4x4 Tactical Truck / Emplacement Wreck (NO tank turret!)
      grp.userData.wreckKind = 'truck';
      const chassis = new THREE.Mesh(SHARED_WRECK_HULL_GEO, SHARED_WRECK_HULL_MAT);
      chassis.position.set(0, 0.62, 0);
      chassis.scale.set(0.76, 0.72, 0.78);
      grp.add(chassis);

      const cab = new THREE.Mesh(SHARED_WRECK_CAB_GEO, SHARED_WRECK_CHAR_MAT);
      cab.name = 'truckWreckCab';
      cab.position.set(0, 1.24, 0.15);
      cab.rotation.set(-0.06, 0.04, 0.08);
      grp.add(cab);

      fireGlow.position.set(0, 1.18, -1.15); // Burning front V8 engine bay
      fireGlow.scale.set(0.92, 0.92, 0.92);
      grp.add(fireGlow);
    } else {
      // Heavy Armored Tank / IFV / SPAAG Wreck: charred hull + blown-off tilted turret + snapped cannon barrel
      grp.userData.wreckKind = 'armor';
      const hull = new THREE.Mesh(SHARED_WRECK_HULL_GEO, SHARED_WRECK_HULL_MAT);
      hull.position.set(0, 0.78, 0);
      const scaleX = vehicle.type === 'tank' ? 1.05 : 0.88;
      const scaleZ = vehicle.type === 'tank' ? 1.05 : 0.9;
      hull.scale.set(scaleX, 1.0, scaleZ);
      grp.add(hull);

      const turret = new THREE.Mesh(SHARED_WRECK_TURRET_GEO, SHARED_WRECK_CHAR_MAT);
      turret.name = 'tankWreckTurret';
      turret.position.set(0.15, 1.65, -0.2);
      turret.rotation.set(0.14, 0.38, -0.18);
      grp.add(turret);

      const barrel = new THREE.Mesh(SHARED_WRECK_BARREL_GEO, SHARED_WRECK_HULL_MAT);
      barrel.name = 'tankWreckBarrel';
      barrel.position.set(0.72, 1.48, -2.05);
      barrel.rotation.set(Math.PI / 2 + 0.18, 0, -0.36); // Drooping snapped main cannon barrel
      grp.add(barrel);

      fireGlow.position.set(0, 1.45, 0.35);
      grp.add(fireGlow);
    }

    grp.position.set(vehicle.pos.x, gY, vehicle.pos.z);
    grp.rotation.set(vehicle.isAircraft ? -0.04 : 0.05, vehicle.yaw || 0, -0.06);
    this.scene.add(grp);

    const wreck = {
      id: `wreck_${vehicle.id}_${Date.now()}`,
      wreckKind: grp.userData.wreckKind,
      mesh: grp,
      fireMesh: fireGlow,
      pos: new THREE.Vector3(vehicle.pos.x, gY, vehicle.pos.z),
      radius: vehicle.isAircraft ? 4.2 : vehicle.type === 'tank' ? 3.2 : 2.7,
      height: vehicle.isAircraft ? 2.15 : 2.35,
      life: 20.0,
      maxLife: 20.0,
      smokeTimer: 0
    };
    this.activeWrecks.push(wreck);
    return wreck;
  }

  clearAllWrecks() {
    if (!Array.isArray(this.activeWrecks)) return;
    for (const w of this.activeWrecks) {
      if (w?.mesh && this.scene) {
        this.scene.remove(w.mesh);
      }
    }
    this.activeWrecks.length = 0;
  }

  dispose() {
    this.clearAllWrecks();
    if (Array.isArray(this.vehicles)) {
      for (let i = 0; i < this.vehicles.length; i++) {
        const v = this.vehicles[i];
        if (!v) continue;
        if (v.npcDriver) {
          v.npcDriver.drivingVehicle = null;
          v.npcDriver = null;
        }
        if (Array.isArray(v.aiPassengers)) {
          for (let pi = 0; pi < v.aiPassengers.length; pi++) {
            if (v.aiPassengers[pi]) v.aiPassengers[pi].ridingVehicle = null;
          }
          v.aiPassengers.length = 0;
        }
        if (Array.isArray(v.crewSeats)) v.crewSeats.fill(null);
        v.driver = null;
        if (v.mesh) {
          if (this.scene) this.scene.remove(v.mesh);
          disposeObject3D(v.mesh);
        }
      }
      this.vehicles.length = 0;
    }
    this.pilotSupportRequests = { US: [], RU: [] };
    this.boardableGroundByTeam.US.length = 0;
    this.boardableGroundByTeam.RU.length = 0;
    this.activeGroundTargetsByTeam.US.length = 0;
    this.activeGroundTargetsByTeam.RU.length = 0;
    this.activeAircraftByTeam.US.length = 0;
    this.activeAircraftByTeam.RU.length = 0;
  }

  /**
   * 100% Complete Round Reset for VehicleManager:
   * Removes burning wrecks & temporary ride/secret/requisition/emplacement vehicles, clears pilot
   * taskings, and restores every base-fleet vehicle to its exact `spawnPos` (`THREE.Vector3` or array),
   * `spawnYaw`, 100% HP, 100% subsystems/airframe parts, and 100% rearmed ordnance!
   */
  resetForNewRound() {
    this.clearAllWrecks();
    this.pilotSupportRequests = { US: [], RU: [] };
    this._pilotReqScanAccum = 0;
    if (!Array.isArray(this.vehicles)) return;

    for (let i = this.vehicles.length - 1; i >= 0; i--) {
      const v = this.vehicles[i];
      if (!v) {
        this.vehicles.splice(i, 1);
        continue;
      }
      if (v.npcDriver) {
        v.npcDriver.drivingVehicle = null;
        v.npcDriver = null;
      }
      v.driver = null;
      v.remoteDriverId = null;
      v.remoteGunnerId = null;
      if (Array.isArray(v.crewSeats)) v.crewSeats.fill(null);
      if (Array.isArray(v.aiPassengers)) {
        for (const pBot of v.aiPassengers) {
          if (pBot) pBot.ridingVehicle = null;
        }
        v.aiPassengers.length = 0;
      }

      const idStr = String(v.id || '');
      const isTemporarySpawn = Boolean(
        v.isTemporaryRide ||
          v.isSecretOmegaFlyer ||
          v.isPlayerBuiltEmplacement ||
          idStr.startsWith('ride_') ||
          idStr.startsWith('secret_') ||
          idStr.startsWith('req_') ||
          idStr.startsWith('personal_') ||
          idStr.startsWith('emplace_')
      );
      if (isTemporarySpawn) {
        if (v.mesh) {
          if (this.scene) this.scene.remove(v.mesh);
          disposeObject3D(v.mesh);
        }
        this.vehicles.splice(i, 1);
        continue;
      }

      this.rearmVehicleOrdnance?.(v);
      v.paidByPlayer = null;
      v._paidAsStock = false;
      v.rideTask = null;
      v.jtacLaserTimer = 0;
      v.jtacPaintedBy = null;
      v.uavRevealed = false;
      v.hp = v.maxHp || 1200;
      v.hullIntegrityPct = 100;
      if (typeof v.maxEraBlocks === 'number') {
        v.eraBlocksIntact = v.maxEraBlocks;
      }
      if (v.subsystems) {
        for (const k of Object.keys(v.subsystems)) {
          v.subsystems[k] = 'OK';
        }
      }
      v.fuelPct = 100;
      if (v.armorZones) {
        for (const k of Object.keys(v.armorZones)) {
          v.armorZones[k] = 100;
        }
      }
      if (v.airframeParts) {
        for (const k of Object.keys(v.airframeParts)) {
          v.airframeParts[k] = 100;
        }
      }
      const isRegularB2 = Boolean(
        v.isAircraft && v.aircraftRole === 'b2_spirit' && !idStr.startsWith('secret_')
      );
      v.b2LockedUntilKills = isRegularB2 && !this.isB2UnlockedForTeam(v.team);
      v.dead = Boolean(v.b2LockedUntilKills);
      v.respawnTimer = 0;
      v._killCredited = false;
      v.shotDownAttacker = null;
      v.replacementTicketPaid = false;
      v.replacementFundsPaid = false;
      v.isShotDown = false;
      v.isStalling = false;
      v.aiPilotActive = false;
      v.autoFlightMode = null;
      v.levelAutopilot = false;
      v.heliHoverHold = false;
      v.spiTargetPos = null;
      v.forwardSpeed = 0;
      v._heliVelX = 0;
      v._heliVelY = 0;
      v._heliVelZ = 0;
      v._knockVelX = 0;
      v._knockVelZ = 0;
      v.fireCooldown = 0;
      v.coaxCooldown = 0;
      v.coaxHeat = 0;
      v.coaxOverheated = false;
      v.flareCooldown = 0;
      v.flareActiveTimer = 0;
      v.pitch = 0;
      v.roll = 0;
      v.yaw = v.spawnYaw || 0;
      v.turretYaw = v.spawnYaw || 0;
      v.turretPitch = 0;

      if (v.spawnPos) {
        if (v.spawnPos.isVector3 || typeof v.spawnPos.x === 'number') {
          const sx = v.spawnPos.x;
          const sz = v.spawnPos.z;
          const sy = v.isAircraft
            ? v.spawnPos.y
            : this.world
            ? this.world.getGroundHeightAt(sx, sz)
            : v.spawnPos.y || 1.25;
          v.pos.set(sx, sy, sz);
        } else if (Array.isArray(v.spawnPos)) {
          const sx = v.spawnPos[0];
          const sz = v.spawnPos[2];
          const sy = this.world ? this.world.getGroundHeightAt(sx, sz) : v.spawnPos[1] || 1.25;
          v.pos.set(sx, sy, sz);
        }
      }
      if (v.mesh) {
        v.mesh.position.copy(v.pos);
        v.mesh.rotation.set(0, v.yaw, 0, 'YXZ');
        v.mesh.visible = !v.dead;
      }
    }
  }

  /**
   * Returns the active role-matched Teammate Air Support / Airlift Request for `v` (or for `preferredRole`).
   */
  getActivePilotSupportRequestForVehicle(v, teamArg = null) {
    const team = teamArg || v?.team || this.lastPlayer?.team || 'US';
    const list = this.pilotSupportRequests?.[team];
    if (!Array.isArray(list) || list.length === 0) return null;
    const role = v ? v.aircraftRole || v.type : null;
    if (!role) return list[0] || null;
    const matchKey =
      role === 'heli_transport'
        ? 'AIRLIFT'
        : role === 'fighter'
        ? 'CAP_INTERCEPT'
        : role === 'b2_spirit' || role === 'bomber'
        ? 'CARPET_BOMB'
        : role === 'gunship'
        ? 'GUNSHIP_ORBIT'
        : role === 'cas' || role === 'heli_attack'
        ? 'CAS_STRIKE'
        : null;
    if (!matchKey) return null;
    return list.find((r) => r && r.active && r.kind === matchKey) || null;
  }

  _completePilotSupportRequest(req, player) {
    if (!req || !req.active) return;
    req.active = false;
    req.completedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (!player) return;
    const xp = req.xpReward || 275;
    const cash = req.cashReward || 400;
    player.score = (player.score || 0) + xp;
    player.pilotMissionsCompleted = (player.pilotMissionsCompleted || 0) + 1;
    player.addCash?.(cash, req.rewardReason || 'PILOT TEAM SUPPORT MISSION', false);
    sound.playRadioBeep?.(true);
    player.onAwardXp?.(xp, `${req.completeBanner || '✈️ PILOT SUPPORT COMPLETE!'} (+${xp} XP • +$${cash})`);
    events.emit('pilot:mission-complete', {
      kind: req.kind,
      xp,
      cash,
      label: req.title
    });
  }

  notifyPilotSupportVehicleDestroyed(vehicle, attackerName, attackerTeam) {
    if (!vehicle || !this.pilotSupportRequests) return;
    const player = this.lastPlayer;
    const team = attackerTeam || player?.team;
    if (!team || !Array.isArray(this.pilotSupportRequests[team])) return;
    const byPlayer = Boolean(player && attackerName === player.name);
    for (const req of this.pilotSupportRequests[team]) {
      if (!req || !req.active) continue;
      if (req.kind === 'CAP_INTERCEPT' && req.targetVehicle === vehicle) {
        if (byPlayer && player?.activeVehicle?.isAircraft) {
          this._completePilotSupportRequest(req, player);
        } else {
          req.active = false;
        }
      } else if (req.kind === 'CAS_STRIKE' && req.targetVehicle === vehicle) {
        if (byPlayer && player?.activeVehicle?.isAircraft) {
          this._completePilotSupportRequest(req, player);
        } else {
          req.active = false;
        }
      }
    }
  }

  notifyPlayerOrdnanceImpact(ev) {
    if (!ev || !ev.owner || !ev.pos || !this.pilotSupportRequests) return;
    const player = ev.owner;
    const activeVeh = player.activeVehicle;
    if (!activeVeh || !activeVeh.isAircraft || activeVeh.dead) return;
    const team = player.team || activeVeh.team || 'US';
    const list = this.pilotSupportRequests[team];
    if (!Array.isArray(list)) return;
    const aRole = activeVeh.aircraftRole || activeVeh.type;

    for (const req of list) {
      if (!req || !req.active || !req.pos) continue;
      const dH = Math.hypot(ev.pos.x - req.pos.x, ev.pos.z - req.pos.z);
      if (
        req.kind === 'CARPET_BOMB' &&
        (aRole === 'b2_spirit' || aRole === 'bomber' || ev.pType === 'airstrike_bomb' || ev.pType === 'jdam_bomb' || ev.pType === 'gbu28_bomb') &&
        dH <= 62
      ) {
        const hitWeight = ev.pType === 'jdam_bomb' || ev.pType === 'gbu28_bomb' ? 2 : 1;
        req.progress = (req.progress || 0) + hitWeight;
        if (req.progress >= (req.goal || 2)) {
          this._completePilotSupportRequest(req, player);
        }
      } else if (
        req.kind === 'CAS_STRIKE' &&
        (aRole === 'cas' || aRole === 'heli_attack' || aRole === 'bomber') &&
        dH <= 50
      ) {
        req.progress = (req.progress || 0) + Math.max(40, ev.damage || 120);
        if (req.progress >= (req.goal || 220)) {
          this._completePilotSupportRequest(req, player);
        }
      } else if (req.kind === 'GUNSHIP_ORBIT' && aRole === 'gunship' && dH <= 65) {
        req.progress = (req.progress || 0) + Math.max(45, ev.damage || 140);
        if (req.progress >= (req.goal || 260)) {
          this._completePilotSupportRequest(req, player);
        }
      }
    }
  }

  /**
   * Maintains live Role-Matched Teammate Radio Requests for Human Pilots + Autonomous AI Recon Sniper
   * `◆ LASER 1688` Buddy-Lasing on Enemy Armor!
   *  - `heli_transport`: Recon Sniper & Assault Squad pickup + Rooftop / FOB insertion (`+250 XP / +$350`)
   *  - `fighter`: Air Superiority CAP intercept against hostile aircraft (`+300 XP / +$450`)
   *  - `b2_spirit` / `bomber`: Carpet Bombing tasking over fortified enemy FOBs (`+320 XP / +$500`)
   *  - `cas` / `heli_attack`: Danger-Close CAS 9-Line strike on enemy armor / pinned squads (`+275 XP / +$400`)
   *  - `gunship`: AC-130 Pylon Orbit fire support over contested objectives (`+275 XP / +$400`)
   */
  updatePilotSupportRequests(dt, player, botManager, isDeployFlag = false) {
    if ((this.world?.era || 'modern') !== 'modern') return;
    if (!this.pilotSupportRequests) {
      this.pilotSupportRequests = { US: [], RU: [] };
    }
    if (!this._pilotImpactListenerBound) {
      this._pilotImpactListenerBound = true;
      events.on('pilot:ordnance-impact', (ev) => this.notifyPlayerOrdnanceImpact(ev));
    }
    if (!player || isDeployFlag) return;

    const team = player.team || 'US';
    const enemyTeam = team === 'US' ? 'RU' : 'US';
    const list = this.pilotSupportRequests[team] || (this.pilotSupportRequests[team] = []);
    const activeVeh = player.activeVehicle && !player.activeVehicle.dead ? player.activeVehicle : null;
    const inAircraft = Boolean(activeVeh && activeVeh.isAircraft && !activeVeh.isSecretOmegaFlyer);
    const activeAirRole = inAircraft ? activeVeh.aircraftRole || activeVeh.type : null;

    // 1. Autonomous AI Recon Sniper Buddy-Lasing (`◆ LASER 1688`) for Human Aircraft Pilots!
    this._aiReconLaserAccum = (this._aiReconLaserAccum || 0) + dt;
    if (this._aiReconLaserAccum >= (inAircraft ? 4.5 : 11.0)) {
      this._aiReconLaserAccum = 0;
      if (this.world) {
        if (!this.world.activeLaserDesignations) {
          this.world.activeLaserDesignations = { US: null, RU: null };
        }
        const curDesig = this.world.activeLaserDesignations[team];
        const hasValidDesig = Boolean(
          curDesig &&
            curDesig.timer > 1.5 &&
            (!curDesig.targetVehicle || !curDesig.targetVehicle.dead)
        );
        if (!hasValidDesig && botManager && Array.isArray(botManager.bots)) {
          let bestRecon = null;
          let bestArmor = null;
          let bestDistSq = 720 * 720;
          for (let bi = 0; bi < botManager.bots.length; bi++) {
            const b = botManager.bots[bi];
            if (!b || b.dead || b.downed || b.team !== team || b.role !== 'RECON' || b.ridingVehicle) {
              continue;
            }
            for (let vi = 0; vi < this.vehicles.length; vi++) {
              const ev = this.vehicles[vi];
              if (
                !ev ||
                ev.dead ||
                ev.team !== enemyTeam ||
                ev.isAircraft ||
                (ev.type !== 'tank' && ev.type !== 'apc' && ev.type !== 'aa')
              ) {
                continue;
              }
              const dSq = b.pos.distanceToSquared(ev.pos);
              if (dSq < bestDistSq) {
                bestDistSq = dSq;
                bestRecon = b;
                bestArmor = ev;
              }
            }
          }
          if (bestRecon && bestArmor) {
            bestArmor.jtacLaserTimer = 22.0;
            bestArmor.jtacLaserTeam = team;
            bestArmor.jtacLaserOwner = bestRecon;
            this.world.activeLaserDesignations[team] = {
              pos: bestArmor.pos.clone(),
              targetVehicle: bestArmor,
              owner: bestRecon,
              team,
              code: 1688,
              label: bestArmor.name ? bestArmor.name.split(' ')[0] : 'ENEMY ARMOR',
              timer: 22.0,
              maxTimer: 22.0
            };
            if (
              inAircraft &&
              (activeAirRole === 'cas' ||
                activeAirRole === 'heli_attack' ||
                activeAirRole === 'fighter' ||
                activeAirRole === 'bomber')
            ) {
              sound.playRadioBeep?.(true);
              player.onAwardXp?.(
                0,
                `🔶◆ RECON SNIPER (${bestRecon.name}): PAINTING ${
                  bestArmor.name ? bestArmor.name.split(' ')[0] : 'ENEMY ARMOR'
                } ON LASER 1688 — AGM CLEARED HOT!`
              );
            }
          }
        }
      }
    }

    // 2. Tick existing requests, live-sync moving targets & handle Transport Helicopter Sniper Boarding / Disembark!
    for (let i = list.length - 1; i >= 0; i--) {
      const req = list[i];
      if (!req || !req.active) {
        list.splice(i, 1);
        continue;
      }
      req.timer -= dt;
      if (req.timer <= 0) {
        list.splice(i, 1);
        continue;
      }

      if (req.kind === 'CAP_INTERCEPT') {
        if (!req.targetVehicle || req.targetVehicle.dead || req.targetVehicle.isShotDown) {
          list.splice(i, 1);
          continue;
        }
        req.pos.copy(req.targetVehicle.pos);
      } else if (req.kind === 'CAS_STRIKE' && req.targetVehicle) {
        if (req.targetVehicle.dead) {
          list.splice(i, 1);
          continue;
        }
        req.pos.copy(req.targetVehicle.pos);
      } else if (req.kind === 'AIRLIFT') {
        // Keep boarded AI snipers / squadmates inside the player's transport helicopter!
        if (inAircraft && activeAirRole === 'heli_transport') {
          if (!Array.isArray(activeVeh.aiPassengers)) activeVeh.aiPassengers = [];
          for (let pi = activeVeh.aiPassengers.length - 1; pi >= 0; pi--) {
            const pax = activeVeh.aiPassengers[pi];
            if (!pax || pax.dead || pax.downed || pax.ridingVehicle !== activeVeh) {
              if (pax && pax.ridingVehicle === activeVeh) pax.ridingVehicle = null;
              activeVeh.aiPassengers.splice(pi, 1);
            } else {
              pax.pos.copy(activeVeh.pos);
              if (pax.mesh) pax.mesh.visible = false;
            }
          }

          const gHere = this.getAircraftSupportHeightAt(
            activeVeh.pos.x,
            activeVeh.pos.z,
            activeVeh.pos.y + 5.0,
            true
          );
          const altAbovePad = Math.max(0, activeVeh.pos.y - gHere);
          const spd = Math.abs(activeVeh.forwardSpeed || 0);

          if (req.phase === 'AWAIT_PICKUP') {
            req.pos.copy(req.pickupPos);
            const dPickup = Math.hypot(activeVeh.pos.x - req.pickupPos.x, activeVeh.pos.z - req.pickupPos.z);
            if (dPickup <= 24.0 && altAbovePad <= 8.5 && spd <= 8.5) {
              // Board up to 6 friendly AI soldiers (prioritizing RECON snipers!) into `activeVeh.aiPassengers`
              let boarded = activeVeh.aiPassengers.length;
              if (botManager && Array.isArray(botManager.bots) && boarded < 6) {
                const candidates = botManager.bots
                  .filter(
                    (b) =>
                      b &&
                      !b.dead &&
                      !b.downed &&
                      b.team === team &&
                      !b.drivingVehicle &&
                      !b.ridingVehicle &&
                      !b.rescueTarget &&
                      b.role !== 'PILOT'
                  )
                  .sort((a, b) => {
                    const aRec = a.role === 'RECON' ? -150 : 0;
                    const bRec = b.role === 'RECON' ? -150 : 0;
                    return (
                      a.pos.distanceTo(req.pickupPos) +
                      aRec -
                      (b.pos.distanceTo(req.pickupPos) + bRec)
                    );
                  });
                for (let ci = 0; ci < candidates.length && boarded < 6; ci++) {
                  const cand = candidates[ci];
                  if (cand.pos.distanceTo(req.pickupPos) <= 220) {
                    cand.ridingVehicle = activeVeh;
                    if (cand.mesh) cand.mesh.visible = false;
                    activeVeh.aiPassengers.push(cand);
                    boarded++;
                  }
                }
              }
              req.boardedCount = Math.max(2, boarded);
              req.phase = 'DROP_AT_LZ';
              req.timer = Math.max(req.timer, 120.0);
              req.pos.copy(req.destPos);
              req.title = `🚁 INSERT ${req.requesterName} (${req.boardedCount} PAX) → ${req.destLabel}`;
              req.sub = `FLY TO ${req.destLabel} & HOVER/LAND (<8M) TO DISEMBARK SNIPER TEAM!`;
              sound.playRadioBeep?.(true);
              player.onAwardXp?.(
                25,
                `🚁🎯 ${req.requesterName} ABOARD (${req.boardedCount} PAX)! FLY TO ${req.destLabel} FOR ROOFTOP INSERTION!`
              );
            }
          } else if (req.phase === 'DROP_AT_LZ') {
            req.pos.copy(req.destPos);
            const dDropH = Math.hypot(activeVeh.pos.x - req.destPos.x, activeVeh.pos.z - req.destPos.z);
            const dDropV = Math.abs(activeVeh.pos.y - req.destPos.y);
            if (dDropH <= 20.0 && (dDropV <= 7.8 || altAbovePad <= 6.5) && spd <= 8.5) {
              // Disembark all boarded AI Snipers / Squadmates directly onto the rooftop / FOB pad!
              const dropRoofY = this.getAircraftSupportHeightAt(
                req.destPos.x,
                req.destPos.z,
                req.destPos.y + 6.0,
                true
              );
              for (let pi = 0; pi < activeVeh.aiPassengers.length; pi++) {
                const pax = activeVeh.aiPassengers[pi];
                if (!pax) continue;
                pax.ridingVehicle = null;
                const ang = (pi / Math.max(1, activeVeh.aiPassengers.length)) * Math.PI * 2;
                const px = req.destPos.x + Math.cos(ang) * 2.1;
                const pz = req.destPos.z + Math.sin(ang) * 2.1;
                const pSupY = this.getAircraftSupportHeightAt(px, pz, dropRoofY + 4.0, true);
                pax.pos.set(px, Math.abs(pSupY - dropRoofY) <= 2.2 ? pSupY : dropRoofY, pz);
                pax.velX = 0;
                pax.velZ = 0;
                pax.isGarrisonDefender = true;
                if (pax.mesh) {
                  pax.mesh._culledOffFrustum = false;
                  pax.mesh.position.copy(pax.pos);
                  pax.mesh.visible = true;
                }
              }
              activeVeh.aiPassengers.length = 0;
              this._completePilotSupportRequest(req, player);
              list.splice(i, 1);
            }
          }
        }
      }
    }

    // 3. Periodically generate missing role-matched requests so any aircraft the player flies has live missions!
    this._pilotReqSpawnTimer = (this._pilotReqSpawnTimer || 0) - dt;
    if (this._pilotReqSpawnTimer > 0) return;
    this._pilotReqSpawnTimer = 2.0;

    const hasKind = (k) => list.some((r) => r && r.active && r.kind === k);
    const flags = Array.isArray(this.world?.flags) ? this.world.flags : [];
    const flagC = flags.find((f) => f.id === 'C') || flags[2] || null;
    const isRU = team === 'RU';

    // 3A. `AIRLIFT` Request for Transport Helicopters (`heli_transport`)
    if (!hasKind('AIRLIFT')) {
      const hqPos = isRU
        ? this.world?.spawns?.RU_BASE || { x: 1504, z: 44 }
        : this.world?.spawns?.US_BASE || { x: -1504, z: -44 };
      // Pick pickup LZ: if player is near a friendly FOB, allow FOB pickup, else HQ Helipad / Recon Staging
      let pickupX = isRU ? 1504 : -1504;
      let pickupZ = isRU ? 44 : -44;
      let pickupLabel = `${team} HQ HELIPAD`;
      if (inAircraft && activeAirRole === 'heli_transport') {
        const nearOwnedFlag = flags.find(
          (fl) =>
            fl &&
            fl.owner === team &&
            fl.id !== 'C' &&
            Math.hypot(activeVeh.pos.x - fl.pos.x, activeVeh.pos.z - fl.pos.z) < 420
        );
        if (nearOwnedFlag && Math.hypot(activeVeh.pos.x - hqPos.x, activeVeh.pos.z - hqPos.z) > 480) {
          pickupX = nearOwnedFlag.pos.x + 10;
          pickupZ = nearOwnedFlag.pos.z + 10;
          pickupLabel = `FOB ${nearOwnedFlag.id} LZ`;
        }
      }
      const pickupY = this.world ? this.world.getGroundHeightAt(pickupX, pickupZ) : 0;

      // Pick high-value rooftop insertion destination (Downtown C Skyscraper Roof or Contested FOB Roof!)
      const roofC = flagC ? this.findTallestBuildingRoofNear(flagC.pos.x, flagC.pos.z, 175) : null;
      const destPos = roofC
        ? new THREE.Vector3(roofC.x, roofC.y, roofC.z)
        : new THREE.Vector3(flagC ? flagC.pos.x : 0, flagC ? flagC.pos.y + 18 : 24, flagC ? flagC.pos.z : 0);
      const destLabel = roofC
        ? `🏢 OBJ C SKYSCRAPER ROOF (+${Math.round(roofC.heightAboveGround)}M)`
        : '🏢 DOWNTOWN C OVERWATCH ROOF';

      const reconCaller =
        botManager?.bots?.find((b) => b && !b.dead && b.team === team && b.role === 'RECON') || null;
      const callerName = reconCaller ? `${reconCaller.name} (RECON SNIPER)` : 'GHOST-2 SNIPER TEAM';

      list.push({
        id: `req_airlift_${Date.now()}`,
        kind: 'AIRLIFT',
        active: true,
        phase: 'AWAIT_PICKUP',
        requesterName: callerName,
        pickupPos: new THREE.Vector3(pickupX, pickupY, pickupZ),
        pickupLabel,
        destPos,
        destLabel,
        pos: new THREE.Vector3(pickupX, pickupY, pickupZ),
        boardedCount: 0,
        timer: 135.0,
        xpReward: 250,
        cashReward: 350,
        rewardReason: 'HELI ROOFTOP SNIPER INSERTION',
        completeBanner: '🚁🎯 ROOFTOP SNIPER INSERTION COMPLETE!',
        title: `🚁 SNIPER LIFT REQUEST: ${callerName} AT ${pickupLabel}`,
        sub: `LAND/HOVER AT ${pickupLabel} (<8M) → INSERT ON ${destLabel}`
      });
    }

    // 3B. `CAP_INTERCEPT` Request for Fighter Jets (`fighter`)
    if (!hasKind('CAP_INTERCEPT')) {
      const refP = activeVeh ? activeVeh.pos : player.pos;
      let bestBandit = null;
      let bestScore = Infinity;
      for (let vi = 0; vi < this.vehicles.length; vi++) {
        const ev = this.vehicles[vi];
        if (!ev || ev.dead || ev.isShotDown || !ev.isAircraft || ev.team !== enemyTeam) continue;
        const gEv = this.world ? this.world.getGroundHeightAt(ev.pos.x, ev.pos.z) : 0;
        if (ev.pos.y - gEv < 10 && !ev.driver && !ev.aiPilotActive) continue;
        const d = refP.distanceTo(ev.pos);
        if (d < bestScore) {
          bestScore = d;
          bestBandit = ev;
        }
      }
      if (bestBandit) {
        const bModel = bestBandit.name ? bestBandit.name.split(' ')[0] : 'HOSTILE AIR';
        list.push({
          id: `req_cap_${Date.now()}`,
          kind: 'CAP_INTERCEPT',
          active: true,
          targetVehicle: bestBandit,
          pos: bestBandit.pos.clone(),
          timer: 95.0,
          xpReward: 300,
          cashReward: 450,
          rewardReason: 'FIGHTER CAP AIR CONTROL INTERCEPT',
          completeBanner: `✈️🎯 AIR CONTROL COMPLETE — ${bModel} SPLASHED!`,
          title: `✈️ CAP AIR CONTROL: SPLASH HOSTILE ${bModel}`,
          sub: 'GROUND TROOPS PINNED BY ENEMY AIR — ENGAGE & DESTROY BANDIT!'
        });
      }
    }

    // 3C. `CARPET_BOMB` Request for B-2 Spirit / Strike Bomber (`b2_spirit` / `bomber`)
    if (!hasKind('CARPET_BOMB')) {
      const targetFlag =
        flags.find((fl) => fl && fl.owner === enemyTeam) ||
        flags.find((fl) => fl && fl.contested) ||
        flagC;
      if (targetFlag) {
        list.push({
          id: `req_carpet_${Date.now()}`,
          kind: 'CARPET_BOMB',
          active: true,
          flagId: targetFlag.id,
          pos: targetFlag.pos.clone(),
          progress: 0,
          goal: 2,
          timer: 110.0,
          xpReward: 320,
          cashReward: 500,
          rewardReason: `CARPET BOMBING ON OBJ ${targetFlag.id}`,
          completeBanner: `💣🎯 CARPET BOMBING RUN COMPLETE OVER OBJ ${targetFlag.id}!`,
          title: `💣 CARPET BOMB REQUEST: FORTIFIED OBJECTIVE ${targetFlag.id}`,
          sub: `DROP CARPET BOMBS / JDAMS ACROSS ENEMY STRONGHOLD AT FOB ${targetFlag.id}!`
        });
      }
    }

    // 3D. `CAS_STRIKE` Request for A-10C / Attack Helicopters (`cas` / `heli_attack`)
    if (!hasKind('CAS_STRIKE')) {
      const desig = this.world?.activeLaserDesignations?.[team];
      let targetArmor =
        desig && desig.timer > 2 && desig.targetVehicle && !desig.targetVehicle.dead
          ? desig.targetVehicle
          : null;
      if (!targetArmor) {
        for (let vi = 0; vi < this.vehicles.length; vi++) {
          const ev = this.vehicles[vi];
          if (
            ev &&
            !ev.dead &&
            ev.team === enemyTeam &&
            !ev.isAircraft &&
            (ev.type === 'tank' || ev.type === 'apc' || ev.type === 'aa')
          ) {
            targetArmor = ev;
            break;
          }
        }
      }
      if (targetArmor) {
        const vShort = targetArmor.name ? targetArmor.name.split(' ')[0] : 'ENEMY ARMOR';
        const isLased = Boolean(targetArmor.jtacLaserTimer > 0 && targetArmor.jtacLaserTeam === team);
        list.push({
          id: `req_cas_${Date.now()}`,
          kind: 'CAS_STRIKE',
          active: true,
          targetVehicle: targetArmor,
          pos: targetArmor.pos.clone(),
          progress: 0,
          goal: 220,
          timer: 95.0,
          xpReward: 275,
          cashReward: 400,
          rewardReason: 'CAS 9-LINE ARMOR STRIKE',
          completeBanner: `🎯🔥 CAS 9-LINE COMPLETE ON ${vShort}!`,
          title: `🎯🔥 CAS 9-LINE: DESTROY ${vShort}${isLased ? ' [◆1688 LASED]' : ''}`,
          sub: isLased
            ? 'RECON SNIPER PAINTING TARGET ON ◆1688 — FIRE LASER AGM [2/SPACE] OR 30MM!'
            : 'FRIENDLY SQUAD PINNED BY ARMOR — STRAFE WITH 30MM GAU-8 / ROCKETS / AGM!'
        });
      } else if (flagC) {
        list.push({
          id: `req_cas_fob_${Date.now()}`,
          kind: 'CAS_STRIKE',
          active: true,
          flagId: flagC.id,
          pos: flagC.pos.clone(),
          progress: 0,
          goal: 220,
          timer: 95.0,
          xpReward: 275,
          cashReward: 400,
          rewardReason: 'CAS CLOSE AIR SUPPORT',
          completeBanner: `🎯🔥 CAS DANGER-CLOSE SUPPORT COMPLETE AT OBJ ${flagC.id}!`,
          title: `🎯🔥 CAS FIRE SUPPORT: SUPPRESS OBJECTIVE ${flagC.id}`,
          sub: `STRAFE OR ROCKET ENEMY GARRISON AT OBJECTIVE ${flagC.id}!`
        });
      }
    }

    // 3E. `GUNSHIP_ORBIT` Request for AC-130J / Tu-95MS Heavy Gunship (`gunship`)
    if (!hasKind('GUNSHIP_ORBIT')) {
      const gunFlag =
        flags.find((fl) => fl && fl.contested) ||
        flags.find((fl) => fl && fl.owner === enemyTeam) ||
        flagC;
      if (gunFlag) {
        list.push({
          id: `req_gunship_${Date.now()}`,
          kind: 'GUNSHIP_ORBIT',
          active: true,
          flagId: gunFlag.id,
          pos: gunFlag.pos.clone(),
          progress: 0,
          goal: 260,
          timer: 115.0,
          xpReward: 275,
          cashReward: 400,
          rewardReason: `AC-130 FIRE MISSION OVER OBJ ${gunFlag.id}`,
          completeBanner: `🛰️💥 AC-130 PYLON FIRE SUPPORT COMPLETE OVER OBJ ${gunFlag.id}!`,
          title: `🛰️💥 AC-130 FIRE SUPPORT: ORBIT & SHELL OBJ ${gunFlag.id}`,
          sub: `SHELL ENEMY POSITIONS AT FOB ${gunFlag.id} WITH 25MM / 40MM BOFORS / 105MM!`
        });
      }
    }
  }

  /**
   * Fast 3D Cylinder/AABB Raycast against active 20s Burning Vehicle Wrecks for infantry tactical cover!
   */
  raycastWreckCover(origin, dir, maxDist = 120) {
    if (!Array.isArray(this.activeWrecks) || this.activeWrecks.length === 0 || !origin || !dir) {
      return null;
    }
    let bestHit = null;
    let bestT = maxDist;
    for (let i = 0; i < this.activeWrecks.length; i++) {
      const w = this.activeWrecks[i];
      if (!w || w.life <= 0) continue;
      const wx = w.pos.x - origin.x;
      const wy = w.pos.y + w.height * 0.5 - origin.y;
      const wz = w.pos.z - origin.z;
      const proj = wx * dir.x + wy * dir.y + wz * dir.z;
      if (proj < 0.6 || proj > bestT) continue;
      const cx = origin.x + dir.x * proj - w.pos.x;
      const cy = origin.y + dir.y * proj - w.pos.y;
      const cz = origin.z + dir.z * proj - w.pos.z;
      if (cy >= -0.2 && cy <= w.height && cx * cx + cz * cz <= w.radius * w.radius) {
        bestT = proj;
        bestHit = w;
      }
    }
    return bestHit;
  }

  /**
   * Finds or launches a friendly Combat Aircraft ('cas' A-10C/Su-25, 'bomber' F-15E/Su-34, or 'fighter' F-22A/Su-57)
   * directly into an airborne sortie over the battlefield for the player!
   */
  findOrLaunchPlayerAircraft(player, preferredRole = 'cas', allowSecretBypass = false) {
    if (!player) return null;
    const team = player.team || 'US';
    if (preferredRole === 'b2_spirit' && !allowSecretBypass && !this.isB2UnlockedForTeam(team)) {
      return null;
    }

    let plane =
      this.vehicles.find(
        (v) =>
          v.isAircraft &&
          v.team === team &&
          v.aircraftRole === preferredRole &&
          !v.driver &&
          !v.remoteDriverId &&
          (allowSecretBypass || (!v.b2LockedUntilKills && (!v.dead || v.respawnTimer <= 0.5)))
      ) ||
      (preferredRole !== 'b2_spirit'
        ? this.vehicles.find(
            (v) =>
              v.isAircraft &&
              v.team === team &&
              !v.driver &&
              !v.b2LockedUntilKills &&
              (!v.dead || v.respawnTimer <= 0.5)
          )
        : null);

    // Dynamically spawn a B-2A Spirit or 1903 Wright Flyer I ONLY when `allowSecretBypass` is true
    if (!plane && preferredRole === 'b2_spirit' && allowSecretBypass) {
      plane = this.spawnVehicle({
        id: `secret_b2_spirit_${team.toLowerCase()}_${Date.now()}`,
        name:
          team === 'RU'
            ? 'PAK DA / B-2A SPIRIT STEALTH BOMBER'
            : 'NORTHROP B-2A SPIRIT STEALTH BOMBER',
        type: 'plane',
        aircraftRole: 'b2_spirit',
        isAircraft: true,
        isStealthAircraft: true,
        stealthFactor: 0.12,
        team,
        spawnPos: new THREE.Vector3(player.pos.x, 185, player.pos.z),
        spawnYaw: team === 'US' ? -Math.PI / 2 : Math.PI / 2,
        maxHp: 850,
        speed: 125.0,
        weaponType: 'b2_carpet_bomb',
        secondaryWeaponType: 'b2_precision_jdam',
        rpm: 380,
        coaxRpm: 95,
        patrolPoints: []
      });
    } else if (!plane && preferredRole === 'wright_flyer' && allowSecretBypass) {
      plane = this.spawnVehicle({
        id: `secret_wright_flyer_${team.toLowerCase()}_${Date.now()}`,
        name: '1903 WRIGHT FLYER I',
        type: 'plane',
        aircraftRole: 'wright_flyer',
        isAircraft: true,
        isSecretOmegaFlyer: true,
        isStealthAircraft: true,
        stealthFactor: 0.05,
        team,
        spawnPos: new THREE.Vector3(player.pos.x, 75, player.pos.z),
        spawnYaw: team === 'US' ? -Math.PI / 2 : Math.PI / 2,
        maxHp: 99999,
        speed: 235.0,
        weaponType: 'wright_gatling',
        secondaryWeaponType: 'wright_dynamite',
        rpm: 1200,
        coaxRpm: 180,
        patrolPoints: []
      });
    }
    if (plane && preferredRole === 'wright_flyer' && allowSecretBypass) {
      plane.isSecretOmegaFlyer = true;
      plane.speed = 145.0;
      plane.maxSpeed = 235.0;
      plane.maxHp = 99999;
      plane.hp = 99999;
    }

    if (!plane) return null;

    if (plane.npcDriver) {
      plane.npcDriver.drivingVehicle = null;
      plane.npcDriver = null;
    }

    plane.dead = false;
    plane.hp = plane.maxHp;
    plane.mesh.visible = true;
    plane.aiPilotActive = false;
    plane.coaxHeat = 0;
    plane.coaxOverheated = false;
    plane.fireCooldown = 0;
    plane.coaxCooldown = 0;

    // Position the aircraft airborne entering over the player's sector heading toward enemy lines
    const isHeliLaunch = Boolean(
      plane.isHelicopter ||
        plane.aircraftRole === 'heli_transport' ||
        plane.aircraftRole === 'heli_attack'
    );
    if (isHeliLaunch) plane.isHelicopter = true;
    const entryBackDist = isHeliLaunch ? 24 : 140;
    const headingYaw = team === 'US' ? -Math.PI / 2 : Math.PI / 2;
    const startX = THREE.MathUtils.clamp(
      player.pos.x + (team === 'US' ? -entryBackDist : entryBackDist),
      -2450,
      2450
    );
    const startZ = THREE.MathUtils.clamp(player.pos.z, -1650, 1650);
    const gStart = this.world ? this.world.getGroundHeightAt(startX, startZ) : 0;
    const alt = isHeliLaunch
      ? Math.max(gStart + 38, 44)
      : plane.aircraftRole === 'wright_flyer'
      ? 62
      : plane.aircraftRole === 'b2_spirit'
      ? 185
      : plane.aircraftRole === 'gunship'
      ? 165
      : plane.aircraftRole === 'fighter'
      ? 155
      : plane.aircraftRole === 'bomber'
      ? 145
      : 120;

    plane.pos.set(startX, alt, startZ);
    plane.yaw = headingYaw;
    plane.pitch = isHeliLaunch
      ? 0.0
      : plane.aircraftRole === 'wright_flyer'
      ? 0.0
      : plane.aircraftRole === 'gunship'
      ? -0.02
      : -0.04;
    plane.roll = plane.aircraftRole === 'gunship' ? 0.34 : 0;
    plane.orbitAssist = plane.aircraftRole === 'gunship';
    plane.turretYaw = headingYaw;
    plane.isShotDown = false;
    plane.isStalling = false;
    plane.stallSinkVel = 0;
    plane.heliHoverHold = false;
    plane.throttle = isHeliLaunch ? 0.48 : plane.aircraftRole === 'wright_flyer' ? 0.14 : 0.58;
    plane.forwardSpeed = isHeliLaunch
      ? 8.0
      : plane.aircraftRole === 'wright_flyer'
      ? 13.5
      : plane.speed ||
        (plane.aircraftRole === 'b2_spirit'
          ? 125
          : 62);
    if (isHeliLaunch) {
      plane._heliVelX = -Math.sin(headingYaw) * 8.0;
      plane._heliVelY = 0;
      plane._heliVelZ = -Math.cos(headingYaw) * 8.0;
    }
    plane.mesh.position.copy(plane.pos);
    plane.mesh.rotation.set(plane.pitch, plane.yaw, plane.roll, 'YXZ');

    return plane;
  }

  /**
   * Pilot Air Wing Requisition (`orderPlayerAircraft`):
   * Spends Faction Command Funds (`cas: $800`, `fighter: $900`, `gunship: $1200`, `b2_spirit: $2000`, `wright_flyer: $0`)
   * to either launch an immediate airborne sortie (`launchAirborne = true`) or park a fresh 100% HP aircraft
   * on the friendly HQ Side Flight-Line Parking Apron (`z = ∓86`, `launchAirborne = false`).
   */
  orderPlayerAircraft(player, aircraftRole = 'cas', launchAirborne = true) {
    if (!player) return { ok: false, reason: 'NO_PLAYER' };
    const era = this.world?.era || 'modern';
    if (era !== 'modern') {
      return { ok: false, reason: 'ERA_LOCKED' };
    }
    if (
      player.squadDoctrineEnabled !== false &&
      player.role !== 'pilot' &&
      aircraftRole !== 'heli_transport'
    ) {
      return { ok: false, reason: 'REQUIRES_PILOT_LICENSE' };
    }
    const team = player.team || 'US';
    const normRole = aircraftRole === 'bomber' ? 'b2_spirit' : aircraftRole || 'cas';
    const isHeliRole = normRole === 'heli_transport' || normRole === 'heli_attack';

    if (normRole === 'b2_spirit' && !this.isB2UnlockedForTeam(team)) {
      return {
        ok: false,
        reason: 'B2_LOCKED',
        kills: this.getTeamKills(team),
        reqKills: VEHICLE_STATS.B2_UNLOCK_KILLS || 25
      };
    }

    let cost = ECONOMY.VEHICLE_BASE_COST?.[normRole] ?? 1100;
    let paidAsStock = false;
    if (typeof player.payForVehicleRequisition === 'function') {
      const payRes = player.payForVehicleRequisition(normRole);
      if (!payRes.ok) {
        return payRes;
      }
      cost = payRes.cost;
      paidAsStock = Boolean(payRes.useStock);
    } else {
      const funds = this.getTeamFunds(team);
      if (cost > 0 && funds < cost) {
        return { ok: false, reason: 'INSUFFICIENT_FUNDS', cost, funds };
      }
      if (cost > 0) {
        this.addTeamFunds(team, -cost);
      }
    }

    let plane = this.vehicles.find(
      (v) =>
        v &&
        v.isAircraft &&
        v.team === team &&
        v.aircraftRole === normRole &&
        !v.driver &&
        !String(v.id || '').startsWith('secret_')
    );

    if (!plane) {
      const isRU = team === 'RU';
      const apronZ = isHeliRole
        ? normRole === 'heli_transport'
          ? isRU
            ? 44
            : -44
          : isRU
          ? -44
          : 44
        : isRU
        ? 138
        : -138;
      const apronX = isHeliRole
        ? isRU
          ? 1504
          : -1504
        : normRole === 'gunship'
        ? isRU
          ? 2876
          : -2876
        : normRole === 'b2_spirit'
        ? isRU
          ? 2828
          : -2828
        : normRole === 'cas'
        ? isRU
          ? 2780
          : -2780
        : isRU
        ? 2736
        : -2736;
      const gH = this.world ? this.world.getGroundHeightAt(apronX, apronZ) : 0;
      const nameByRole = {
        heli_transport: isRU
          ? 'MI-8AMTSH TERMINATOR TRANSPORT HELI (8 SEATS • PKT DOOR GUNS + S-8)'
          : 'UH-60M BLACK HAWK ASSAULT TRANSPORT (8 SEATS • TWIN M134 MINIGUNS)',
        heli_attack: isRU
          ? 'KA-52 ALLIGATOR COAXIAL ATTACK HELI (30MM 2A42 + S-8 + 8× VIKHR ATGM)'
          : 'AH-64E APACHE LONGBOW ATTACK HELI (30MM M230 + HYDRA + 8× HELLFIRE ATGM)',
        cas: isRU
          ? 'SU-25SM FROGFOOT (30MM + S-8 ROCKETS)'
          : 'A-10C WARTHOG (30MM GAU-8 + ROCKETS)',
        fighter: isRU
          ? 'SU-34 / SU-57 STRIKE FIGHTER (R-73 A2A + KAB-500 BOMBS)'
          : 'F-15EX / F-22A STRIKE FIGHTER (AIM-9X A2A + JDAM BOMBS)',
        gunship: isRU
          ? 'TU-95MS HEAVY GUNSHIP (25MM + 40MM + 105MM)'
          : 'AC-130J GHOSTRIDER GUNSHIP (25MM + 40MM BOFORS + 105MM)',
        b2_spirit: isRU
          ? 'PAK DA STEALTH CARPET BOMBER'
          : 'NORTHROP B-2A SPIRIT STEALTH BOMBER',
        wright_flyer: '1903 WRIGHT FLYER I'
      };
      const statByRole = {
        heli_transport: VEHICLE_STATS.HELI_TRANSPORT,
        heli_attack: VEHICLE_STATS.HELI_ATTACK,
        cas: VEHICLE_STATS.PLANE_CAS,
        fighter: VEHICLE_STATS.PLANE_FIGHTER,
        gunship: VEHICLE_STATS.PLANE_GUNSHIP,
        b2_spirit: VEHICLE_STATS.PLANE_B2_SPIRIT,
        wright_flyer: VEHICLE_STATS.PLANE_WRIGHT_FLYER
      };
      const sb = statByRole[normRole] || VEHICLE_STATS.PLANE_CAS;
      plane = this.spawnVehicle({
        id: `req_${normRole}_${team.toLowerCase()}_${Date.now()}`,
        name: nameByRole[normRole] || nameByRole.cas,
        type: 'plane',
        isAircraft: true,
        isHelicopter: isHeliRole,
        aircraftRole: normRole,
        isStealthAircraft: normRole === 'b2_spirit' || normRole === 'wright_flyer',
        stealthFactor: normRole === 'b2_spirit' ? 0.12 : normRole === 'wright_flyer' ? 0.25 : 1.0,
        team,
        spawnPos: new THREE.Vector3(apronX, gH, apronZ),
        spawnYaw: isHeliRole
          ? isRU
            ? Math.PI / 2
            : -Math.PI / 2
          : isRU
          ? Math.PI / 2 - 0.32
          : -Math.PI / 2 - 0.32,
        maxHp: sb.maxHp || 1550,
        speed: sb.speed || 62,
        minSpeed: sb.minSpeed ?? (isHeliRole ? 0 : 32),
        maxSpeed: sb.maxSpeed || 95,
        weaponType:
          normRole === 'heli_transport'
            ? 'heli_minigun'
            : normRole === 'heli_attack'
            ? 'heli_attack'
            : normRole === 'b2_spirit'
            ? 'b2_carpet_bomb'
            : normRole === 'wright_flyer'
            ? 'wright_gatling'
            : `plane_${normRole}`,
        secondaryWeaponType:
          normRole === 'b2_spirit'
            ? 'b2_precision_jdam'
            : normRole === 'wright_flyer'
            ? 'wright_dynamite'
            : undefined,
        rpm:
          normRole === 'heli_transport'
            ? VEHICLE_STATS.RPM_HELI_MINIGUN
            : normRole === 'heli_attack'
            ? VEHICLE_STATS.RPM_HELI_30MM
            : normRole === 'gunship'
            ? VEHICLE_STATS.RPM_AC130_25MM
            : normRole === 'fighter'
            ? VEHICLE_STATS.RPM_FIGHTER_VULCAN
            : normRole === 'b2_spirit'
            ? VEHICLE_STATS.RPM_B2_CARPET
            : VEHICLE_STATS.RPM_GAU8,
        coaxRpm: 120,
        patrolPoints: [
          new THREE.Vector3(-260, 155, -180),
          new THREE.Vector3(260, 160, -180),
          new THREE.Vector3(260, 155, 180),
          new THREE.Vector3(-260, 160, 180)
        ]
      });
    }

    if (plane.npcDriver) {
      plane.npcDriver.drivingVehicle = null;
      plane.npcDriver = null;
    }

    plane.b2LockedUntilKills = false;
    plane.paidByPlayer = player;
    plane._paidAsStock = paidAsStock;
    plane.dead = false;
    plane.respawnTimer = 0;
    plane.replacementTicketPaid = false;
    plane.replacementFundsPaid = false;
    plane._killCredited = false;
    plane.hp = plane.maxHp;
    plane.hullIntegrityPct = 100;
    plane.isShotDown = false;
    plane.isStalling = false;
    plane.stallSinkVel = 0;
    plane.coaxHeat = 0;
    plane.coaxOverheated = false;
    plane.fireCooldown = 0;
    plane.coaxCooldown = 0;
    plane.aiPilotActive = false;
    plane.mesh.visible = true;

    if (launchAirborne) {
      const entryBackDist = isHeliRole ? 28 : 140;
      const headingYaw = team === 'US' ? -Math.PI / 2 : Math.PI / 2;
      const startX = THREE.MathUtils.clamp(
        player.pos.x + (team === 'US' ? -entryBackDist : entryBackDist),
        -2450,
        2450
      );
      const startZ = THREE.MathUtils.clamp(player.pos.z, -1650, 1650);
      const gStart = this.world ? this.world.getGroundHeightAt(startX, startZ) : 0;
      const alt = isHeliRole
        ? Math.max(gStart + 46, 52)
        : normRole === 'wright_flyer'
        ? 62
        : normRole === 'b2_spirit'
        ? 185
        : normRole === 'gunship'
        ? 165
        : normRole === 'fighter'
        ? 155
        : 120;
      plane.pos.set(startX, alt, startZ);
      plane.yaw = headingYaw;
      plane.pitch = isHeliRole
        ? 0.0
        : normRole === 'wright_flyer'
        ? 0.0
        : normRole === 'gunship'
        ? -0.02
        : -0.04;
      plane.roll = 0;
      plane.isHelicopter = isHeliRole;
      plane.heliHoverHold = false;
      plane.gunshipManualFlight = normRole === 'gunship';
      plane.orbitAssist = false;
      plane.turretYaw = headingYaw;
      plane.throttle = isHeliRole ? 0.48 : normRole === 'wright_flyer' ? 0.14 : 0.58;
      plane.forwardSpeed = isHeliRole
        ? 8.0
        : normRole === 'wright_flyer'
        ? 13.5
        : plane.speed || (normRole === 'b2_spirit' ? 125 : 62);
      if (isHeliRole) {
        plane._heliVelX = -Math.sin(headingYaw) * 8.0;
        plane._heliVelY = 0;
        plane._heliVelZ = -Math.cos(headingYaw) * 8.0;
      }
      plane.mesh.position.copy(plane.pos);
      plane.mesh.rotation.set(plane.pitch, plane.yaw, plane.roll, 'YXZ');
      syncAircraftFlightFSM(plane, { onRunway: false });
    } else {
      const isRU = team === 'RU';
      const apronZ = isHeliRole
        ? plane.spawnPos
          ? plane.spawnPos.z
          : normRole === 'heli_transport'
          ? isRU
            ? 44
            : -44
          : isRU
          ? -44
          : 44
        : isRU
        ? 138
        : -138;
      const apronX = plane.spawnPos
        ? plane.spawnPos.x
        : isHeliRole
        ? isRU
          ? 1504
          : -1504
        : normRole === 'gunship'
        ? isRU
          ? 2876
          : -2876
        : normRole === 'b2_spirit'
        ? isRU
          ? 2828
          : -2828
        : normRole === 'cas'
        ? isRU
          ? 2780
          : -2780
        : isRU
        ? 2736
        : -2736;
      const groundY = this.world ? this.world.getGroundHeightAt(apronX, apronZ) : 0;
      plane.pos.set(apronX, groundY, apronZ);
      plane.yaw = plane.spawnYaw ?? (isHeliRole ? (isRU ? Math.PI / 2 : -Math.PI / 2) : isRU ? Math.PI / 2 - 0.32 : -Math.PI / 2 - 0.32);
      plane.pitch = 0;
      plane.roll = 0;
      plane.turretYaw = plane.yaw;
      plane.throttle = 0;
      plane.forwardSpeed = 0;
      plane._heliVelX = 0;
      plane._heliVelY = 0;
      plane._heliVelZ = 0;
      plane.heliHoverHold = false;
      plane.claimedByPlayer = true;
      plane.claimedByPlayerTimer = 45.0;
      plane.mesh.position.copy(plane.pos);
      plane.mesh.rotation.set(0, plane.yaw, 0, 'YXZ');
      if (plane.flightFSM) {
        plane.flightFSM.send(AIRCRAFT_FLIGHT_EVENTS.RESPAWN_RUNWAY);
      }
      if (this.world?.spawnDebris) {
        this.world.spawnDebris(tmpVec3(apronX, groundY + 2.2, apronZ), COLOR_B2_CYAN, 10);
      }
    }

    this.refreshTeamVehicleLists();
    return {
      ok: true,
      vehicle: plane,
      cost,
      fundsRemaining: this.getTeamFunds(team),
      launchAirborne
    };
  }

  /**
   * Any-Class Light Recon Motorcycle / 4x4 Tactical Quad ATV Delivery (`requestPlayerLightBike`):
   * Spends $150 (from Personal Cash or Faction Funds) to deliver a 100% HP Recon Enduro Bike or
   * Polaris MV850 4x4 Quad ATV 5.5m ahead on safe clear ground!
   */
  requestPlayerLightBike(player, subKind = 'bike') {
    if (!player) return { ok: false, reason: 'NO_PLAYER' };
    const era = this.world?.era || 'modern';
    if (era !== 'modern') {
      return { ok: false, reason: 'ERA_LOCKED' };
    }
    const isAtv = subKind === 'atv';
    const vehKey = isAtv ? 'atv' : 'bike';
    let cost = ECONOMY.VEHICLE_BASE_COST?.[vehKey] ?? (isAtv ? 350 : 250);
    const team = player.team || 'US';
    let paidSource = 'MATCH_CASH';
    if (typeof player.payForVehicleRequisition === 'function') {
      const payRes = player.payForVehicleRequisition(vehKey);
      if (!payRes.ok) {
        return payRes;
      }
      cost = payRes.cost;
    } else if (typeof player.spendCash === 'function' && player.spendCash(cost)) {
      paidSource = 'MATCH_CASH';
    } else {
      return { ok: false, reason: 'INSUFFICIENT_MATCH_CASH', cost, funds: player.matchCash || 0 };
    }

    const fwdX = -Math.sin(player.yaw || 0);
    const fwdZ = -Math.cos(player.yaw || 0);
    const rawX = THREE.MathUtils.clamp(player.pos.x + fwdX * 5.8, -2450, 2450);
    const rawZ = THREE.MathUtils.clamp(player.pos.z + fwdZ * 5.8, -1650, 1650);
    const halfW = isAtv ? 0.88 : 0.55;
    const halfL = isAtv ? 1.28 : 1.08;
    const dropPos = this.world?.findSafeVehicleSpawnPoint
      ? this.world.findSafeVehicleSpawnPoint(rawX, rawZ, player.yaw || 0, halfW, halfL, this.vehicles)
      : new THREE.Vector3(
          rawX,
          this.world ? this.world.getGroundHeightAt(rawX, rawZ) : player.pos.y,
          rawZ
        );
    const safeYaw = typeof dropPos.safeYaw === 'number' ? dropPos.safeYaw : player.yaw || 0;
    const stats = isAtv ? VEHICLE_STATS.ATV_QUAD : VEHICLE_STATS.BIKE_500CC_2T;

    const veh = this.spawnVehicle({
      id: `req_${isAtv ? 'atv' : 'bike'}_${team.toLowerCase()}_${Date.now()}`,
      name: isAtv
        ? 'POLARIS MV850 TACTICAL 4×4 QUAD ATV'
        : 'M1030M1 MILITARY RECON ENDURO MOTORCYCLE',
      shortBayLabel: isAtv ? 'MV850 4×4 ATV' : 'M1030M1 RECON',
      type: isAtv ? 'atv' : 'bike',
      bikeSubType: isAtv ? 'atv_quad' : 'twostroke_500cc',
      isBike: !isAtv,
      isAtv,
      isWarehouseBike: true,
      cc: isAtv ? 850 : 450,
      colorHex: 0x4b5320,
      accentHex: 0x1e2418,
      team,
      spawnPos: dropPos.clone(),
      spawnYaw: safeYaw,
      maxHp: stats.maxHp,
      speed: stats.speed,
      accelRate: stats.accelRate,
      brakeRate: stats.brakeRate,
      turnRate: stats.turnRate,
      weaponType: 'moto_pdw',
      rpm: 750,
      patrolPoints: [dropPos.clone()]
    });
    veh.claimedByBot = null;
    veh.paidByPlayer = player;
    veh._paidAsStock = true;
    veh.claimedByPlayer = true;
    veh.claimedByPlayerTimer = 45.0;
    veh.mesh.visible = true;
    this.refreshTeamVehicleLists();
    if (this.world?.spawnDebris) {
      this.world.spawnDebris(tmpVec3(dropPos.x, dropPos.y + 1.4, dropPos.z), COLOR_B2_CYAN, 8);
    }
    return { ok: true, vehicle: veh, cost, paidSource };
  }

  /**
   * Armor Crew Heavy Vehicle Requisition (`requestPlayerArmorVehicle`):
   * Spends Faction Command Funds (`tank: $1,100`, `apc: $650`, `aa: $750`) to deliver a 100% HP
   * Main Battle Tank, 8x8 IFV, or Mobile SPAAG AA `10.5m` ahead of the player with 30s anti-bot claim protection!
   */
  requestPlayerArmorVehicle(player, armorType = 'tank') {
    if (!player) return { ok: false, reason: 'NO_PLAYER' };
    const era = this.world?.era || 'modern';
    if (era !== 'modern') {
      return { ok: false, reason: 'ERA_LOCKED' };
    }
    if (
      player.squadDoctrineEnabled !== false &&
      player.role !== 'armor' &&
      armorType !== 'truck_transport'
    ) {
      return { ok: false, reason: 'REQUIRES_ARMOR_LICENSE' };
    }
    const team = player.team || 'US';
    const isRU = team === 'RU';
    const normType =
      armorType === 'truck_transport'
        ? 'truck_transport'
        : armorType === 'car' || armorType === 'humvee'
        ? 'car'
        : armorType === 'apc'
        ? 'apc'
        : armorType === 'aa'
        ? 'aa'
        : 'tank';
    let cost = ECONOMY.VEHICLE_BASE_COST?.[normType] ?? 1400;
    let paidAsStock = false;
    if (typeof player.payForVehicleRequisition === 'function') {
      const payRes = player.payForVehicleRequisition(normType);
      if (!payRes.ok) {
        return payRes;
      }
      cost = payRes.cost;
      paidAsStock = Boolean(payRes.useStock);
    } else {
      const funds = this.getTeamFunds(team);
      if (funds < cost) {
        return { ok: false, reason: 'INSUFFICIENT_FUNDS', cost, funds };
      }
      this.addTeamFunds(team, -cost);
    }

    const fwdX = -Math.sin(player.yaw || 0);
    const fwdZ = -Math.cos(player.yaw || 0);
    const rawX = THREE.MathUtils.clamp(player.pos.x + fwdX * 10.5, -2450, 2450);
    const rawZ = THREE.MathUtils.clamp(player.pos.z + fwdZ * 10.5, -1650, 1650);
    const halfW = normType === 'tank' ? 1.95 : 1.65;
    const halfL = normType === 'tank' ? 3.55 : 3.35;
    const pushed = this.world?.pushOutOfBuildingFootprint
      ? this.world.pushOutOfBuildingFootprint(rawX, rawZ, halfL + 1.8)
      : { x: rawX, z: rawZ };
    const dropPos = this.world?.findSafeVehicleSpawnPoint
      ? this.world.findSafeVehicleSpawnPoint(
          pushed.x,
          pushed.z,
          player.yaw || 0,
          halfW,
          halfL,
          this.vehicles
        )
      : new THREE.Vector3(
          pushed.x,
          this.world ? this.world.getGroundHeightAt(pushed.x, pushed.z) : player.pos.y,
          pushed.z
        );

    // Revive a destroyed friendly fleet slot of that armor type if one is waiting on cooldown; else spawn fresh!
    let veh = this.vehicles.find(
      (v) =>
        v &&
        v.dead &&
        !v.isAircraft &&
        !v.isEmplacement &&
        v.team === team &&
        v.type === normType &&
        !v.driver &&
        !v.npcDriver
    );

    if (veh) {
      veh.dead = false;
      veh.respawnTimer = 0;
      veh.replacementTicketPaid = false;
      veh.replacementFundsPaid = false;
      veh._killCredited = false;
      veh.hp = veh.maxHp;
      veh.hullIntegrityPct = 100;
      veh.armorZones = { front: 100, left: 100, right: 100, rear: 100 };
      veh.eraBlocksIntact = veh.maxEraBlocks || 0;
      veh.subsystems = { tracks: 'OK', turret: 'OK', engine: 'OK', optics: 'OK' };
      veh.driver = null;
      veh.npcDriver = null;
      veh.forwardSpeed = 0;
      veh.coaxHeat = 0;
      veh.coaxOverheated = false;
      veh.fireCooldown = 0;
      veh.coaxCooldown = 0;
      veh.pos.copy(dropPos);
      veh.yaw = player.yaw || 0;
      veh.pitch = 0;
      veh.roll = 0;
      veh.turretYaw = player.yaw || 0;
      veh.mesh.position.copy(dropPos);
      veh.mesh.rotation.set(0, veh.yaw, 0, 'YXZ');
      veh.mesh.visible = true;
      if (veh.occupancyFSM) {
        veh.occupancyFSM.send(GROUND_VEHICLE_EVENTS.RESPAWN_READY);
      }
      veh.cmFSM?.send(VEHICLE_CM_EVENTS.RESET);
      veh.thermalFSM?.send(VEHICLE_THERMAL_EVENTS.RESET);
    } else {
      const nameMap = {
        truck_transport: isRU
          ? 'KAMAZ-5350 MUSTANG 6×6 TROOP & LOGISTICS TRUCK (10 SEATS + RESUPPLY)'
          : 'M1083A1 MTV 6×6 TROOP & LOGISTICS TRUCK (10 SEATS + RESUPPLY)',
        car: isRU ? 'GAZ TIGR UP-ARMORED SCOUT (.50 HMG)' : 'M1151 UP-ARMORED HUMVEE (.50 HMG)',
        tank: isRU
          ? 'T-90M PRORYV MBT (125MM + COAX)'
          : 'M1A2 SEP v3 ABRAMS MBT (120MM + COAX)',
        apc: isRU ? 'BTR-82A 8x8 IFV (30MM HE)' : 'LAV-25A2 8x8 IFV (30MM HE)',
        aa: isRU
          ? '2K22 TUNGUSKA-M1 SPAAG (TWIN 30MM + 9M311 SAM)'
          : 'M163 PIVADS / LAV-AD SPAAG (25MM + STINGER SAM)'
      };
      const statBlock =
        normType === 'truck_transport'
          ? VEHICLE_STATS.TRUCK_TRANSPORT
          : normType === 'car'
          ? VEHICLE_STATS.HUMVEE || { maxHp: 750, speed: 24 }
          : normType === 'tank'
          ? VEHICLE_STATS.TANK
          : normType === 'apc'
          ? VEHICLE_STATS.APC
          : VEHICLE_STATS.AA_VEHICLE;
      veh = this.spawnVehicle({
        id: `req_${normType}_${team.toLowerCase()}_${Date.now()}`,
        name: nameMap[normType],
        type: normType,
        isLogisticsTruck: normType === 'truck_transport',
        team,
        spawnPos: dropPos.clone(),
        spawnYaw: player.yaw || 0,
        maxHp: statBlock.maxHp,
        speed: statBlock.speed,
        weaponType:
          normType === 'truck_transport' || normType === 'car'
            ? 'hmg'
            : normType === 'tank'
            ? 'tank_cannon'
            : normType === 'apc'
            ? 'autocannon'
            : 'aa_autocannon',
        rpm:
          normType === 'truck_transport'
            ? 650
            : normType === 'car'
            ? 750
            : normType === 'tank'
            ? isRU
              ? VEHICLE_STATS.RPM_TANK_RU
              : VEHICLE_STATS.RPM_TANK_US
            : normType === 'apc'
            ? VEHICLE_STATS.RPM_APC
            : VEHICLE_STATS.RPM_AA_AUTOCANNON,
        coaxRpm: normType === 'aa' ? 45 : VEHICLE_STATS.RPM_COAX,
        patrolPoints: [
          dropPos.clone(),
          new THREE.Vector3(0, this.world ? this.world.getGroundHeightAt(0, 0) : 0, 0)
        ]
      });
    }

    veh.claimedByBot = null;
    veh.paidByPlayer = player;
    veh._paidAsStock = paidAsStock;
    veh.claimedByPlayer = true;
    veh.claimedByPlayerTimer = 30.0;
    this.refreshTeamVehicleLists();

    if (this.world?.spawnDebris) {
      this.world.spawnDebris(
        tmpVec3(dropPos.x, dropPos.y + 1.8, dropPos.z),
        COLOR_FLARE_GOLD,
        14
      );
    }
    sound.playRadioBeep?.(false);
    const shortName = veh.name.split(' (')[0];
    if (player.onAwardXp) {
      player.onAwardXp(
        35,
        `🛡️ HEAVY ARMOR DELIVERED (-$${cost.toLocaleString()} FACTION FUNDS): ${shortName} READY TO BOARD [E]!`
      );
    }
    if (window.game?.botManager?.emitBotComms) {
      const bravoSl =
        window.game.botManager.bots.find(
          (b) => !b.dead && b.team === team && b.squad === 'BRAVO' && b.isSquadLeader
        ) || window.game.botManager.bots.find((b) => !b.dead && b.team === team);
      if (bravoSl) {
        window.game.botManager.emitBotComms(
          bravoSl,
          player,
          `Armor Logistics: ${shortName} dropped 10m ahead of your grid (-$${cost.toLocaleString()} Faction Funds, $${this.getTeamFunds(team).toLocaleString()} left) — locked to you for 30s!`,
          'COMMAND',
          true,
          'CMD NET'
        );
      }
    }
    events.emit('telemetry:event', {
      type: 'PLAYER_ARMOR_REQUISITIONED',
      payload: {
        team,
        armorType: normType,
        vehicleName: veh.name,
        cost,
        fundsRemaining: this.getTeamFunds(team),
        x: Math.round(dropPos.x),
        z: Math.round(dropPos.z)
      }
    });

    return {
      ok: true,
      vehicle: veh,
      cost,
      fundsRemaining: this.getTeamFunds(team)
    };
  }

  /**
   * Returns realistic physical turret gun depression/elevation limits (in radians):
   * - Main Battle Tank (M1A2 / T-90M): -10° depression (-0.18 rad) to +20° max elevation (+0.35 rad)
   * - Wheeled IFV / APC (LAV-25 / BTR-82A): -10° (-0.18 rad) to +30° (+0.52 rad)
   * - Tactical Armored Car / HMG (Humvee / Tigr): -12° (-0.21 rad) to +35° (+0.61 rad)
   * - Dedicated Anti-Air (LAV-AD / Tunguska / ZU-23-2): -8° (-0.14 rad) to +85° (+1.48 rad)
   */
  getVehiclePitchLimits(v) {
    if (!v) return PITCH_LIMITS_DEFAULT;
    if (v.type === 'aa' || v.type === 'emplace_aa' || v.weaponType === 'aa_autocannon') {
      return PITCH_LIMITS_AA;
    }
    if (v.type === 'emplace_mortar' || v.weaponType === 'mortar_tube') {
      return PITCH_LIMITS_MORTAR;
    }
    if (v.type === 'tank' || v.weaponType === 'tank_cannon') {
      return PITCH_LIMITS_DEFAULT;
    }
    if (v.type === 'apc' || v.weaponType === 'autocannon') {
      return PITCH_LIMITS_APC;
    }
    return PITCH_LIMITS_CAR;
  }

  classifyVehicleKillCategory(vehicle) {
    if (!vehicle) return 'CAR';
    if (vehicle.isAircraft || vehicle.type === 'plane') return 'PLANE';
    if (
      vehicle.type === 'tank' ||
      vehicle.type === 'apc' ||
      vehicle.type === 'aa' ||
      vehicle.type === 'trex_mount'
    ) {
      return 'TANK';
    }
    return 'CAR';
  }

  creditAttackerVehicleKill(vehicle, attackerName, attackerTeam, weaponName = '') {
    if (!vehicle || vehicle._killCredited) return;
    vehicle._killCredited = true;
    const category = this.classifyVehicleKillCategory(vehicle);
    events.emit('vehicle:credit-kill', {
      vehicle,
      category,
      attackerName,
      attackerTeam,
      weaponName
    });
  }

  _clearPlayerFromDestroyedVehicle(vehicle, driver) {
    if (!driver) return;
    if (Array.isArray(vehicle?.mesh?.userData?.cockpitCanopyParts)) {
      for (const p of vehicle.mesh.userData.cockpitCanopyParts) {
        if (p) p.visible = true;
      }
    }
    if (vehicle) vehicle.driver = null;
    driver.activeVehicle = null;
    driver.vehicleSeatIndex = 0;
    driver.sensorMode = 'OFF';
    driver.nvgActive = false;
    driver.aircraftLockTarget = null;
    driver.aircraftLockProgress = 0;
    driver.aircraftCcipPoint = null;
    driver.aircraftLeadData = null;
    driver.aircraftRadarGimbalExceeded = false;
    if (driver.ccipMarkerMesh) driver.ccipMarkerMesh.visible = false;
    if (driver._gunshipOrbitVisGroup) driver._gunshipOrbitVisGroup.visible = false;
    if (driver._runwayAssistVisGroup) driver._runwayAssistVisGroup.visible = false;
    if (driver.viewModelGroup) driver.viewModelGroup.visible = true;
  }

  /**
   * Finalizes ground impact explosion for an aircraft that was shot down (`isShotDown = true`)
   * and spiraled into the terrain. If the pilot did NOT press [E] to eject before ground impact,
   * the crash is fatal!
   */
  finalizeShotDownCrash(vehicle) {
    if (!vehicle || vehicle.dead) return;
    const att = vehicle.shotDownAttacker || {};
    const attackerName = att.attackerName || 'GROUND IMPACT';
    const attackerTeam = att.attackerTeam || (vehicle.team === 'US' ? 'RU' : 'US');
    const weaponName = att.weaponName || 'AIRCRAFT CRASH';
    const onKillFn = att.onKillFn || this.onKill || null;
    const onAwardXp = att.onAwardXp || null;

    this.creditAttackerVehicleKill(vehicle, attackerName, attackerTeam, weaponName);

    vehicle.isShotDown = false;
    vehicle.isStalling = false;
    vehicle.stallSinkVel = 0;
    vehicle.hp = 0;
    vehicle.dead = true;
    vehicle.respawnTimer =
      vehicle.aircraftRole === 'b2_spirit'
        ? VEHICLE_STATS.RESPAWN_DELAY_B2_SPIRIT || 95.0
        : VEHICLE_STATS.RESPAWN_DELAY_PLANE || 42.0;
    vehicle.replacementTicketPaid = false;
    vehicle.replacementFundsPaid = false;
    vehicle.mesh.visible = false;
    vehicle.aiPilotActive = false;
    if (vehicle.flightFSM) {
      if (!vehicle.flightFSM.send(AIRCRAFT_FLIGHT_EVENTS.CRASH_IMPACT)) {
        vehicle.flightFSM.send(AIRCRAFT_FLIGHT_EVENTS.DESTROY_GROUND);
      }
    }

    const respawnCost =
      vehicle.ticketCost ||
      (vehicle.aircraftRole === 'b2_spirit'
        ? VEHICLE_STATS.TICKET_COST_B2_SPIRIT || 45
        : VEHICLE_STATS.TICKET_COST_PLANE || 30);
    const moneyCost =
      vehicle.factionMoneyCost ??
      (vehicle.aircraftRole === 'b2_spirit'
        ? VEHICLE_STATS.FACTION_COST_B2_SPIRIT || 2500
        : VEHICLE_STATS.FACTION_COST_PLANE || 1500);
    const respawnCategory = 'PLANE';
    events.emit('vehicle:destroyed', {
      vehicle,
      attackerName,
      attackerTeam,
      weaponName,
      cost: respawnCost,
      moneyCost,
      category: respawnCategory
    });
    events.emit('vehicle:respawn', {
      vehicle,
      cost: respawnCost,
      moneyCost,
      category: respawnCategory,
      stage: 'VEHICLE_DESTROYED'
    });
    if (this.onVehicleRespawn && !this.onVehicleRespawn._isEventsBridge) {
      this.onVehicleRespawn(vehicle, respawnCost, respawnCategory, 'VEHICLE_DESTROYED', moneyCost);
    }
    vehicle.replacementTicketPaid = true;

    const listenerPos =
      (vehicle.driver && vehicle.driver.pos) ||
      (this.lastPlayer && this.lastPlayer.pos) ||
      null;
    const distToListener = listenerPos ? listenerPos.distanceTo(vehicle.pos) : 0;
    sound.playExplosion(distToListener, 0, 1.35);
    this.world.spawnExplosionVisual(
      tmpVec3(vehicle.pos.x, vehicle.pos.y + 1.8, vehicle.pos.z),
      10.5
    );
    this.spawnVehicleWreck(vehicle);

    // Clear crew seats, AI passengers, and any lingering NPC driver on crash impact
    if (Array.isArray(vehicle.aiPassengers) && vehicle.aiPassengers.length > 0) {
      for (const pax of vehicle.aiPassengers) {
        if (pax) pax.ridingVehicle = null;
      }
      vehicle.aiPassengers.length = 0;
    }
    if (Array.isArray(vehicle.crewSeats)) {
      vehicle.crewSeats.fill(null);
    }
    if (vehicle.npcDriver) {
      vehicle.npcDriver.drivingVehicle = null;
      vehicle.npcDriver = null;
    }

    // If the pilot stayed inside the burning plane and failed to press [E] to eject before hitting the ground, they die on impact!
    if (vehicle.driver) {
      const driver = vehicle.driver;
      this._clearPlayerFromDestroyedVehicle(vehicle, driver);
      events.emit('player:exited-vehicle', { vehicle, reason: 'crashed' });
      driver.pos.copy(vehicle.pos);
      driver.pos.y = this.world.getGroundHeightAt(driver.pos.x, driver.pos.z);
      driver.takeDamage(
        9999,
        attackerName,
        attackerTeam,
        `${weaponName} (CRASHED — FAILED TO EJECT [E])`,
        onKillFn,
        att?.attackerPos || vehicle.pos
      );
    }

    events.emit('kill:event', {
      killer: attackerName,
      kTeam: attackerTeam,
      victim: vehicle.name,
      vTeam: vehicle.team,
      weapon: weaponName,
      isHs: false
    });
    if (onKillFn && !onKillFn._isEventsBridge) {
      onKillFn(attackerName, attackerTeam, vehicle.name, vehicle.team, weaponName, false);
    }

    if (onAwardXp && !att._xpAlreadyAwarded) {
      const xpPts =
        vehicle.aircraftRole === 'b2_spirit'
          ? VEHICLE_STATS.DESTROY_XP_B2 || 900
          : VEHICLE_STATS.DESTROY_XP_PLANE || 650;
      const xpReason = `✈️ AIRCRAFT SHOT DOWN! (${vehicle.name} • -${respawnCost} ENEMY 🎟️)`;
      events.emit('xp:awarded', { amount: xpPts, reason: xpReason });
      if (!onAwardXp._isEventsBridge) {
        onAwardXp(xpPts, xpReason);
      }
    }
  }

  damageVehicle(
    vehicle,
    amount,
    attackerName,
    attackerTeam,
    weaponName,
    onKillFn,
    onAwardXp,
    attackerPos = null,
    hitPoint = null
  ) {
    vehicle.lastAppliedDamage = 0;
    vehicle.lastArmorRicochet = false;
    vehicle.lastSubsystemCrit = null;
    vehicle.lastAirframePart = null;
    if (vehicle.dead) return false;
    if (vehicle.isShotDown) {
      vehicle.hp = 1;
      return false;
    }

    const wepUp = String(weaponName || '').toUpperCase();
    const isAc13025mm = wepUp.includes('25MM GAU-12') || wepUp.includes('EQUALIZER');
    const isAc13040mm = wepUp.includes('40MM') && wepUp.includes('BOFORS');
    const isAc130105mm = wepUp.includes('105MM') && wepUp.includes('HOWITZER');
    const isAc130SideGun = isAc13025mm || isAc13040mm || isAc130105mm;
    const isA10Gau8 = wepUp.includes('30MM GAU-8') || wepUp.includes('AVENGER');
    const ballistics = classifyWeaponBallistics(weaponName);
    const critRng =
      typeof vehicle._forceCritRoll === 'number' ? vehicle._forceCritRoll : Math.random();
    const distToAttacker = attackerPos ? attackerPos.distanceTo(vehicle.pos) : 120;

    // =========================================================================
    // SQUAD-STYLE AIRCRAFT SKIN & TITANIUM BATHTUB PENETRATION + SENSOR CRITS
    // - AC-130 downward port cannons DO damage lower-flying aircraft that cross below its guns!
    // - A-10 / Su-25 (`cas`) 1,200-lb titanium bathtub shrugs off infantry rifles/LMGs (0 hull HP; rare 1.5% HUD sensor glitch).
    // - Fast Jets & Gunships (`fighter`, `b2_spirit`, `gunship`): immune to rifles/SMGs/pistols; close-range (<220m) 7.62mm LMG
    //   only scratches airframe (never below 25% HP — infantry MGs CANNOT shoot down a jet!) with 2.5% HUD/FLIR sensor glitch!
    // =========================================================================
    if (vehicle.isAircraft) {
      const aRole = vehicle.aircraftRole || vehicle.type;
      if (isAc130SideGun && critRng < 0.14) {
        vehicle.sensorGlitchTimer = Math.max(vehicle.sensorGlitchTimer || 0, 4.5);
        vehicle.lastSubsystemCrit = 'SENSORS';
      }

      if (aRole !== 'wright_flyer') {
        if (ballistics.isSmallArms) {
          const isTargetHeli = Boolean(
            vehicle.isHelicopter || aRole === 'heli_transport' || aRole === 'heli_attack'
          );
          if (aRole === 'cas') {
            // Titanium armored bathtub: 0 hull damage from small arms, rare 1.5% external targeting-pod/HUD glitch
            if (ballistics.isLmgOrSniper && distToAttacker <= 260 && critRng < 0.015) {
              vehicle.sensorGlitchTimer = Math.max(vehicle.sensorGlitchTimer || 0, 5.0);
              vehicle.lastSubsystemCrit = 'SENSORS';
              vehicle.lastHitDesc = '📡 EXTERNAL TGP / HUD SENSOR GLITCHED BY GROUND FIRE (0 HULL DMG)';
            } else {
              vehicle.lastHitDesc = '🛡️ TITANIUM ARMOR TUB DEFLECTED SMALL ARMS (0 DMG)';
            }
            vehicle.lastArmorRicochet = true;
      sound.playArmorRicochet?.(0);
            if (vehicle.driver && typeof vehicle.driver.notifyVehicleHit === 'function') {
              vehicle.driver.notifyVehicleHit(0, attackerName, vehicle.lastHitDesc, attackerPos);
            }
            return false;
          }

          if (isTargetHeli && ballistics.isRotaryMinigun) {
            // Helicopter-vs-Helicopter 7.62×51mm M134 / PKT Rotary Minigun Dogfight:
            // High-volume 1,500 RPM API stream penetrates aluminum tailbooms, turboshaft intakes, hydraulic lines & rotor links!
            if (distToAttacker > 620) {
              vehicle.lastArmorRicochet = true;
      sound.playArmorRicochet?.(0);
              vehicle.lastHitDesc = '🛡️ OUT OF 7.62MM MINIGUN EFFECTIVE RANGE (>620M)';
              return false;
            }
            const rangeFalloff = distToAttacker <= 280 ? 1.0 : Math.max(0.45, 1 - (distToAttacker - 280) / 420);
            const armorMultHeli = aRole === 'heli_attack' ? 0.78 : 1.0; // Attack helis have heavier cockpit/engine armor than utility transports
            amount = Math.max(6, Math.round(amount * 0.72 * rangeFalloff * armorMultHeli));
            if (critRng < 0.04) {
              vehicle.sensorGlitchTimer = Math.max(vehicle.sensorGlitchTimer || 0, 3.2);
              vehicle.lastSubsystemCrit = 'SENSORS';
            }
          } else {
            // Fast Fighter Jets, B-2 Stealth Bombers, AC-130 Gunships & Ground Infantry Rifles vs. Aircraft:
            if (!ballistics.isLmgOrSniper || distToAttacker > (isTargetHeli ? 260 : 220)) {
              if (distToAttacker <= 180 && critRng < 0.01) {
                vehicle.sensorGlitchTimer = Math.max(vehicle.sensorGlitchTimer || 0, 3.5);
                vehicle.lastSubsystemCrit = 'SENSORS';
                vehicle.lastHitDesc = '📡 AVIONICS RADOME SCRATCHED BY SMALL ARMS (0 HULL DMG)';
              } else {
                vehicle.lastHitDesc = '🛡️ AIRFRAME SKIN DEFLECTED SMALL ARMS (0 DMG)';
              }
              vehicle.lastArmorRicochet = true;
      sound.playArmorRicochet?.(0);
              return false;
            }

            // Close-range (<220–260m) Infantry 7.62mm LMG / Sniper harassment:
            // Helicopters can be chipped down slowly by heavy squad LMG/Sniper focus fire (3–5 DMG),
            // whereas fast fixed-wing jets cannot be reduced below 25% HP by infantry rifles!
            if (critRng < 0.025) {
              vehicle.sensorGlitchTimer = Math.max(vehicle.sensorGlitchTimer || 0, 4.5);
              vehicle.lastSubsystemCrit = 'SENSORS';
            }
            if (isTargetHeli) {
              amount = Math.min(4, Math.max(2, Math.round(amount * 0.14)));
            } else {
              const minHpFloor = Math.ceil((vehicle.maxHp || 600) * 0.25);
              if (vehicle.hp <= minHpFloor) {
                vehicle.lastArmorRicochet = true;
      sound.playArmorRicochet?.(0);
                vehicle.lastHitDesc = '🛡️ SMALL ARMS CANNOT DOWN JET AIRFRAME — USE .50 HMG / AA / STINGER!';
                return false;
              }
              amount = Math.min(2, Math.max(1, vehicle.hp - minHpFloor));
            }
          }
        } else if (ballistics.isAntiMaterielRifle) {
          // Real-Life Anti-Materiel Rifle (.50 BMG Mk 211 / 20×82mm NTW-20) vs Aircraft & Helicopters:
          // Doctrinally fielded to shred helicopter turboshafts, rotor swashplates, parked aircraft & TGP sensor pods out to 1,800m+!
          const isTargetHeli = Boolean(
            vehicle.isHelicopter || aRole === 'heli_transport' || aRole === 'heli_attack'
          );
          if (distToAttacker > 2200) {
            vehicle.lastArmorRicochet = true;
      sound.playArmorRicochet?.(0);
            return false;
          }
          if (critRng < (ballistics.is20mmAmr ? 0.55 : 0.38)) {
            vehicle.sensorGlitchTimer = Math.max(vehicle.sensorGlitchTimer || 0, 6.0);
            vehicle.lastSubsystemCrit = 'SENSORS';
          }
          if (isTargetHeli) {
            amount = Math.max(45, Math.round(amount * (ballistics.is20mmAmr ? 1.85 : 1.65)));
            vehicle.lastHitDesc = '🚁 AMR TURBOSHAFT / ROTOR HUB PENETRATION!';
          } else if (aRole === 'cas') {
            amount = Math.max(12, Math.round(amount * (ballistics.is20mmAmr ? 0.55 : 0.3)));
          } else {
            amount = Math.max(35, Math.round(amount * (ballistics.is20mmAmr ? 1.45 : 1.25)));
          }
        } else if (ballistics.isHeavyMg50) {
          if (distToAttacker > 680) {
            vehicle.lastArmorRicochet = true;
      sound.playArmorRicochet?.(0);
            return false;
          }
          if (critRng < 0.055) {
            vehicle.sensorGlitchTimer = Math.max(vehicle.sensorGlitchTimer || 0, 4.5);
            vehicle.lastSubsystemCrit = 'SENSORS';
          }
          if (aRole === 'cas') {
            amount = Math.max(1, Math.round(amount * 0.34));
          }
        }
      }

      // Realistic Subsonic CAS vs. Supersonic Fighter / High-Altitude Stealth Bomber Envelope:
      if (isA10Gau8 && (aRole === 'fighter' || aRole === 'b2_spirit') && distToAttacker > 160) {
        amount = Math.max(2, Math.round(amount * 0.22));
      }
    }

    // =========================================================================
    // SQUAD-STYLE ALL-OR-NOTHING ARMOR PENETRATION VS. TANKS, IFVs & SPAAG AA
    // - Infantry rifles, SMGs, pistols, LMGs & frag grenades deal ZERO hull HP damage to Tanks/IFVs/AA
    //   (a rifle can NEVER make a tank explode!), with a tiny 1.8% LMG/Sniper chance to crack external Optics!
    // - .50 BMG HMG deals 0 hull HP to MBTs (6% Optics crit chance) and only penetrates thin APC side/rear plates!
    // =========================================================================
    const isArmoredHull =
      vehicle.type === 'tank' || vehicle.type === 'apc' || vehicle.type === 'aa';

    // =========================================================================
    // REAL-LIFE ANTI-MATERIEL RIFLE (.50 BMG MK 211 / 12.7MM / 20MM NTW-20) DOCTRINE VS GROUND VEHICLES
    // - Soft / Light-Armored Vehicles (Cars, Humvees, 6×6 Trucks, Bikes, ATVs):
    //     * Punches cleanly through ballistic glass & engine hoods (1.45×–1.65× materiel damage).
    //     * Direct hits to the FRONT Engine Block crack cylinder blocks & ignite fuel/oil lines,
    //       catastrophically seizing the engine (`amrEngineSeizedTimer = 6.5s`, `subsystems.engine = 'CRITICAL'`)!
    // - Heavy MBTs (`tank`):
    //     * .50 BMG / 20mm CANNOT penetrate 600mm+ Chobham/Relikt hull armor (0 hull HP on front/sides;
    //       20mm NTW-20 only chips 24–34 HP into thin Rear Engine Louvers!).
    //     * Doctrinally used by Recon/Engineers to SHATTER Tank CITV / Gunner Thermal Periscopes (65% crit!)
    //       and snap external Track Links with 20mm SAPHEI!
    // =========================================================================
    if (!vehicle.isAircraft && ballistics.isAntiMaterielRifle) {
      if (!vehicle.subsystems) {
        vehicle.subsystems = { tracks: 'OK', turret: 'OK', engine: 'OK', optics: 'OK' };
      }
      let frontDotAmr = 0;
      const refAmrPt = hitPoint || attackerPos;
      if (refAmrPt && vehicle.pos) {
        const dxA = refAmrPt.x - vehicle.pos.x;
        const dzA = refAmrPt.z - vehicle.pos.z;
        const hLen = Math.hypot(dxA, dzA);
        if (hLen > 0.15) {
          const fwdX = -Math.sin(vehicle.yaw || 0);
          const fwdZ = -Math.cos(vehicle.yaw || 0);
          frontDotAmr = (dxA * fwdX + dzA * fwdZ) / hLen;
        }
      }
      if (!isArmoredHull && vehicle.type !== 'warhorse' && vehicle.type !== 'trex_mount' && vehicle.type !== 'raptor_mount') {
        amount = Math.max(40, Math.round(amount * (ballistics.is20mmAmr ? 1.65 : 1.45)));
        if (frontDotAmr >= 0.32 || (ballistics.is20mmAmr && critRng < 0.6)) {
          vehicle.subsystems.engine = 'CRITICAL';
          vehicle.amrEngineSeizedTimer = Math.max(vehicle.amrEngineSeizedTimer || 0, 6.5);
          vehicle.amrEngineFireTimer = Math.max(vehicle.amrEngineFireTimer || 0, 4.5);
          vehicle.lastSubsystemCrit = 'ENGINE_SEIZED';
          vehicle.lastHitDesc = '🔥 AMR CRACKED ENGINE BLOCK — ENGINE SEIZED & BURNING!';
          this.world?.spawnDebris?.(
            tmpVec3(vehicle.pos.x, vehicle.pos.y + 1.2, vehicle.pos.z),
            COLOR_FIRE_ORANGE,
            6
          );
          if (onAwardXp) {
            onAwardXp(
              35,
              `🔥 ANTI-MATERIEL ENGINE-BLOCK HIT! (${vehicle.name.split(' (')[0]} ENGINE SEIZED!)`
            );
          }
        }
      } else if (vehicle.type === 'tank') {
        const hitRearEngineDeck = frontDotAmr <= -0.45;
        const hitHeightRel = refAmrPt && vehicle.pos ? refAmrPt.y - vehicle.pos.y : 1.5;
        const isLowerTrackHit = Math.abs(frontDotAmr) < 0.58 && hitHeightRel < 1.35;
        const isHighTurretHit = hitHeightRel >= 1.35;
        let amrCritMsg = '';

        if (hitRearEngineDeck) {
          // Rear engine deck & external fuel cells: AMR punctures fuel lines / engine cooling!
          vehicle.subsystems.engine =
            vehicle.subsystems.engine === 'FUEL_LEAK' || (ballistics.is20mmAmr && critRng < 0.45)
              ? 'CRITICAL'
              : 'FUEL_LEAK';
          vehicle.lastSubsystemCrit = vehicle.subsystems.engine === 'FUEL_LEAK' ? 'FUEL_LEAK' : 'ENGINE';
          amrCritMsg =
            vehicle.subsystems.engine === 'FUEL_LEAK'
              ? '⛽ AMR PUNCTURED TANK FUEL LINES — FUEL LEAKING!'
              : '🔥 AMR CRIPPLED TANK ENGINE DECK (CRITICAL)!';
        } else if (isLowerTrackHit && (ballistics.is20mmAmr || critRng < 0.55)) {
          vehicle.subsystems.tracks =
            vehicle.subsystems.tracks === 'DAMAGED' || (ballistics.is20mmAmr && critRng < 0.35)
              ? 'BROKEN'
              : 'DAMAGED';
          vehicle.lastSubsystemCrit = 'TRACKS';
          amrCritMsg =
            vehicle.subsystems.tracks === 'BROKEN'
              ? '⛓️ AMR SNAPPED TANK TRACKS — IMMOBILIZED (HOLD [R] TO REPAIR)!'
              : '⚙️ AMR DAMAGED TANK TRACKS — MOVING SLOWLY!';
        } else if (isHighTurretHit) {
          if (critRng < 0.35) {
            vehicle.subsystems.optics = 'DAMAGED';
            vehicle.opticsGlitchTimer = 16.0;
            vehicle.lastSubsystemCrit = 'OPTICS';
            amrCritMsg = '🔭 AMR SHATTERED TANK CITV / THERMAL OPTIC (BLINDED 16S)!';
          } else if (critRng < 0.64) {
            vehicle.subsystems.turret =
              vehicle.subsystems.turret === 'DAMAGED' || (ballistics.is20mmAmr && critRng < 0.48)
                ? 'JAMMED'
                : 'DAMAGED';
            vehicle.lastSubsystemCrit = 'TURRET';
            amrCritMsg =
              vehicle.subsystems.turret === 'JAMMED'
                ? '🔧 AMR JAMMED TURRET RING — CANNOT TURN CANNON!'
                : '⚙️ AMR DAMAGED TURRET RING — SLOW TRAVERSE!';
          } else if (critRng < 0.90) {
            vehicle.subsystems.mainGun =
              vehicle.subsystems.mainGun === 'DAMAGED' || (ballistics.is20mmAmr && critRng < 0.76)
                ? 'BROKEN'
                : 'DAMAGED';
            vehicle.lastSubsystemCrit = 'MAIN_GUN';
            amrCritMsg =
              vehicle.subsystems.mainGun === 'BROKEN'
                ? '💥 AMR CRIPPLED MAIN GUN BARREL — CANNON BROKEN!'
                : '⚠️ AMR DAMAGED MAIN GUN BREECH — SLOW RELOAD!';
          }
        }

        if (ballistics.is20mmAmr && hitRearEngineDeck) {
          amount = Math.min(34, Math.max(22, Math.round(amount * 0.22)));
          vehicle.lastHitDesc = amrCritMsg || '🔥 20MM AMR PENETRATED MBT REAR ENGINE LOUVERS!';
          if (onAwardXp) onAwardXp(30, vehicle.lastHitDesc);
        } else {
          vehicle.lastArmorRicochet = true;
      sound.playArmorRicochet?.(0);
          vehicle.lastHitDesc =
            amrCritMsg || '🛡️ MBT COMPOSITE ARMOR STOPPED AMR ROUND (AIM AT TRACKS, TURRET, GUN OR REAR!)';
          if (amrCritMsg && onAwardXp) {
            onAwardXp(30, `🎯 AMR CRIT: ${amrCritMsg}`);
          }
          if (vehicle.driver && typeof vehicle.driver.notifyVehicleHit === 'function') {
            vehicle.driver.notifyVehicleHit(0, attackerName, vehicle.lastHitDesc, attackerPos);
          }
          return false;
        }
      } else if (vehicle.type === 'apc' || vehicle.type === 'aa') {
        if (critRng < 0.48) {
          vehicle.subsystems.optics = 'DAMAGED';
          vehicle.opticsGlitchTimer = 15.0;
          vehicle.lastSubsystemCrit = 'OPTICS';
        }
        if (frontDotAmr >= 0.55 && !ballistics.is20mmAmr) {
          vehicle.lastArmorRicochet = true;
      sound.playArmorRicochet?.(0);
          vehicle.lastHitDesc =
            vehicle.lastSubsystemCrit === 'OPTICS'
              ? '🔭 .50 AMR SHATTERED IFV FRONT OPTICS (0 HULL DMG)!'
              : '🛡️ .50 AMR DEFLECTED BY SLOPED IFV GLACIS — FLANK SIDE/REAR!';
          return false;
        }
        amount = Math.max(
          16,
          Math.round(amount * (ballistics.is20mmAmr ? (frontDotAmr >= 0.55 ? 0.25 : 0.62) : 0.38))
        );
        if (ballistics.is20mmAmr && Math.abs(frontDotAmr) < 0.55) {
          vehicle.subsystems.tracks = 'DAMAGED';
        }
      }
    }

    if (isArmoredHull && ballistics.isHeavyAntiArmor && vehicle.type === 'tank' && attackerPos) {
      const hFwdX = -Math.sin(vehicle.yaw || 0);
      const hFwdZ = -Math.cos(vehicle.yaw || 0);
      const toAttX = attackerPos.x - vehicle.pos.x;
      const toAttZ = attackerPos.z - vehicle.pos.z;
      const toAttLen = Math.hypot(toAttX, toAttZ) || 1;
      const frontDotHeavy = (toAttX * hFwdX + toAttZ * hFwdZ) / toAttLen;
      const wUpper = String(weaponName || '').toUpperCase();
      const isTopOrMine = wUpper.includes('MINE') || wUpper.includes('BOMB') || wUpper.includes('JDAM') || wUpper.includes('GBU') || wUpper.includes('MORTAR');
      if (!isTopOrMine && frontDotHeavy >= 0.72 && critRng < 0.28) {
        amount = Math.max(25, Math.round(amount * 0.24));
        vehicle.lastArmorRicochet = true;
        vehicle.lastHitDesc = '⚡ FRONTAL COMPOSITE GLACIS RICOCHET (-76% DMG)!';
        sound.playArmorRicochet?.(0);
        if (this.world?.spawnDebris) {
          this.world.spawnDebris(
            tmpVec3(vehicle.pos.x + hFwdX * 2.2, (vehicle.pos.y || 0) + 1.45, vehicle.pos.z + hFwdZ * 2.2),
            COLOR_ERA_SPARK,
            8
          );
        }
      } else if (!isTopOrMine && frontDotHeavy <= -0.55) {
        amount = Math.round(amount * 1.32);
        vehicle.lastHitDesc = '🔥 REAR ENGINE-DECK PENETRATION (+32% DMG)!';
      }
    }

    if (isArmoredHull && (ballistics.isSmallArms || (ballistics.isHeavyMg50 && vehicle.type === 'tank'))) {
      if (!vehicle.subsystems) {
        vehicle.subsystems = { tracks: 'OK', turret: 'OK', engine: 'OK', optics: 'OK' };
      }
      const opticsCritChance = ballistics.isHeavyMg50
        ? 0.06
        : ballistics.isLmgOrSniper
        ? 0.018
        : 0.005;
      if (critRng < opticsCritChance) {
        vehicle.subsystems.optics = 'DAMAGED';
        vehicle.opticsGlitchTimer = 14.0;
        vehicle.lastSubsystemCrit = 'OPTICS';
        vehicle.lastHitDesc =
          '🔭 PERISCOPE / CITV OPTIC CRACKED BY SMALL ARMS (0 HULL DMG — REPAIR [F]/[T])!';
      } else {
        vehicle.lastHitDesc = '🛡️ NON-PENETRATION: SMALL ARMS BOUNCED OFF HEAVY ARMOR (0 DMG)';
      }
      vehicle.lastArmorRicochet = true;
      sound.playArmorRicochet?.(0);
      if (vehicle.driver && typeof vehicle.driver.notifyVehicleHit === 'function') {
        vehicle.driver.notifyVehicleHit(
          0,
          attackerName,
          vehicle.lastSubsystemCrit === 'OPTICS' ? vehicle.lastHitDesc : 'SMALL ARMS DEFLECTED',
          attackerPos
        );
      }
      return false;
    }

    if (vehicle.type === 'warhorse' && (vehicle.armor || 0) > 0) {
      const absorbed = Math.min(vehicle.armor, Math.round(amount * 0.45));
      vehicle.armor -= absorbed;
      amount = Math.max(1, amount - absorbed);
    }

    // =========================================================================
    // DIRECTIONAL TANK / IFV ARMOR ZONES, COMPOSITE GLACIS, ERA & HULL INTEGRITY
    // =========================================================================
    let hitZone = 'FRONT';
    let armorNote = '';
    const isArmoredGround =
      vehicle.type === 'tank' || vehicle.type === 'apc' || vehicle.type === 'aa';
    if (isArmoredGround) {
      if (!vehicle.armorZones) {
        vehicle.armorZones = { front: 100, left: 100, right: 100, rear: 100 };
      }
      if (!vehicle.subsystems) {
        vehicle.subsystems = { tracks: 'OK', turret: 'OK', engine: 'OK', optics: 'OK' };
      }
      const wUpArmor = String(weaponName || '').toUpperCase();
      const isStandardRpg =
        /RPG/.test(wUpArmor) && !/TANDEM|MAVERICK|AGM|KH-29/.test(wUpArmor);
      let elevSinFromAttacker = 0;
      if (attackerPos) {
        const dyElev = attackerPos.y - vehicle.pos.y;
        const dist3DElev = Math.max(1, Math.hypot(attackerPos.x - vehicle.pos.x, dyElev, attackerPos.z - vehicle.pos.z));
        elevSinFromAttacker = dyElev / dist3DElev;
      }
      // Steep overhead top-attack (>=20° above horizon OR aerial howitzer/bomb/mortar) strikes thin 25-35mm turret roof
      // & rear engine louvers, completely bypassing horizontal Chobham frontal glacis & frontal ERA blocks!
      const isOverheadTopAttack =
        !isStandardRpg &&
        !isA10Gau8 &&
        !isAc13025mm &&
        (elevSinFromAttacker >= 0.34 ||
          isAc130105mm ||
          isAc13040mm ||
          /JDAM|GBU|MORTAR|CARPET|MK-82|FAB-250|MOP|FOAB|HELLFIRE|GRIFFIN|ANTI-TANK MINE|AT MINE/.test(wUpArmor));

      if (isOverheadTopAttack) {
        hitZone = 'TOP ROOF';
        armorNote = 'OVERHEAD TOP-ROOF / ENGINE-DECK STRIKE (BYPASSED FRONT GLACIS!)';
        vehicle.armorZones.rear = Math.max(
          0,
          Math.round((vehicle.armorZones.rear ?? 100) - (amount / Math.max(1, vehicle.maxHp)) * 145)
        );
      } else if (attackerPos) {
        const dx = attackerPos.x - vehicle.pos.x;
        const dz = attackerPos.z - vehicle.pos.z;
        const horiz = Math.hypot(dx, dz);
        if (horiz > 0.25) {
          const fwdX = -Math.sin(vehicle.yaw || 0);
          const fwdZ = -Math.cos(vehicle.yaw || 0);
          const rightX = Math.cos(vehicle.yaw || 0);
          const rightZ = -Math.sin(vehicle.yaw || 0);
          const frontDot = (dx * fwdX + dz * fwdZ) / horiz;
          const rightDot = (dx * rightX + dz * rightZ) / horiz;

          if (frontDot >= 0.55) {
            hitZone = 'FRONT';
            if (vehicle.type === 'tank') {
              if (isStandardRpg) {
                // Squad / Real-Life MBT Chobham & Relikt Frontal Composite Glacis:
                // Defeats single-stage PG-7V 85mm HEAT warhead (~86% defeated; requires Side/Rear flanking!)
                if ((vehicle.eraBlocksIntact || 0) > 0) {
                  vehicle.eraBlocksIntact--;
                  this.world?.spawnDebris?.(
                    tmpVec3(vehicle.pos.x + fwdX * 2.6, vehicle.pos.y + 1.5, vehicle.pos.z + fwdZ * 2.6),
                    COLOR_ERA_SPARK,
                    5
                  );
                }
                vehicle.lastArmorRicochet = true;
      sound.playArmorRicochet?.(0);
                amount = Math.max(8, Math.round(amount * 0.14));
                armorNote =
                  '🛡️ MBT FRONT COMPOSITE DEFEATED RPG-7 HEAT — FLANK SIDES OR REAR ENGINE DECK!';
              } else {
                // Heavy sloped Chobham / Composite Front Glacis deflects 35% of heavy APFSDS/ATGM fire
                let mult = 0.65;
                if ((vehicle.eraBlocksIntact || 0) > 0 && amount >= 65) {
                  vehicle.eraBlocksIntact--;
                  mult = 0.48;
                  armorNote = `FRONT ERA REACTIVE BLOCK DETONATED (-52% DMG • ${vehicle.eraBlocksIntact} ERA LEFT)`;
                  this.world?.spawnDebris?.(
                    tmpVec3(vehicle.pos.x + fwdX * 2.6, vehicle.pos.y + 1.5, vehicle.pos.z + fwdZ * 2.6),
                    COLOR_ERA_SPARK,
                    5
                  );
                } else {
                  armorNote = 'FRONT COMPOSITE GLACIS DEFLECTION (-35% DMG)';
                }
                amount = Math.max(1, Math.round(amount * mult));
              }
            } else {
              amount = Math.max(1, Math.round(amount * 0.82));
              armorNote = 'FRONTAL ARMOR PLATE (-18% DMG)';
            }
            vehicle.armorZones.front = Math.max(
              0,
              Math.round((vehicle.armorZones.front ?? 100) - (amount / Math.max(1, vehicle.maxHp)) * 135)
            );
          } else if (frontDot <= -0.55) {
            hitZone = 'REAR';
            // Vulnerable Rear Engine Louver Deck: 2.15× critical penetration vs RPG-7 HEAT (3–4 rear hits), 1.45× vs shells!
            const rearMult =
              vehicle.type === 'tank' ? (isStandardRpg ? 2.15 : 1.45) : isStandardRpg ? 1.55 : 1.3;
            amount = Math.max(1, Math.round(amount * rearMult));
            armorNote = isStandardRpg
              ? '🔥 CRITICAL REAR ENGINE DECK RPG PENETRATION (ENGINE HIT!)'
              : 'CRITICAL REAR ENGINE DECK PENETRATION (1.45× DMG!)';
            vehicle.armorZones.rear = Math.max(
              0,
              Math.round((vehicle.armorZones.rear ?? 100) - (amount / Math.max(1, vehicle.maxHp)) * 165)
            );
            if (amount >= 75 || vehicle.armorZones.rear < 55) {
              if (vehicle.hp - amount < vehicle.maxHp * 0.35) {
                vehicle.subsystems.engine = 'CRITICAL';
                armorNote += ' • ENGINE CRITICAL';
              } else {
                vehicle.subsystems.engine = 'FUEL_LEAK';
                armorNote += ' • ⛽ FUEL LEAK!';
              }
            }
          } else {
            hitZone = rightDot >= 0 ? 'RIGHT' : 'LEFT';
            const sideKey = rightDot >= 0 ? 'right' : 'left';
            if (vehicle.type === 'tank' && isStandardRpg) {
              // Squad-calibrated Side Hull / Track Skirt RPG-7 hit (~5–6 side hits + immediate track mobility damage)
              amount = Math.max(1, Math.round(amount * 1.45));
            }
            if ((vehicle.eraBlocksIntact || 0) > 0 && amount >= 95) {
              vehicle.eraBlocksIntact--;
              amount = Math.max(1, Math.round(amount * 0.78));
              armorNote = `${hitZone} SKIRT ERA BLOCK DETONATED (-22% DMG • ${vehicle.eraBlocksIntact} ERA LEFT)`;
            } else {
              armorNote = `${hitZone} HULL / TRACK SKIRT HIT`;
            }
            vehicle.armorZones[sideKey] = Math.max(
              0,
              Math.round((vehicle.armorZones[sideKey] ?? 100) - (amount / Math.max(1, vehicle.maxHp)) * 145)
            );
            if (amount >= 105 || vehicle.armorZones[sideKey] < 45) {
              vehicle.subsystems.tracks =
                vehicle.subsystems.tracks === 'DAMAGED' || amount >= 260 ? 'BROKEN' : 'DAMAGED';
              armorNote +=
                vehicle.subsystems.tracks === 'BROKEN'
                  ? ' • ⛓️ TRACKS BROKEN'
                  : ' • ⚙️ TRACKS DAMAGED';
            }
            if (amount >= 145 || vehicle.hp - amount < vehicle.maxHp * 0.42) {
              vehicle.subsystems.turret =
                vehicle.subsystems.turret === 'DAMAGED' || amount >= 280 ? 'JAMMED' : 'DAMAGED';
              armorNote +=
                vehicle.subsystems.turret === 'JAMMED'
                  ? ' • 🔧 TURRET JAMMED'
                  : ' • TURRET SLOW';
            }
            if (amount >= 190 && critRng < 0.35) {
              vehicle.subsystems.mainGun =
                vehicle.subsystems.mainGun === 'DAMAGED' || amount >= 310 ? 'BROKEN' : 'DAMAGED';
              armorNote +=
                vehicle.subsystems.mainGun === 'BROKEN'
                  ? ' • 💥 MAIN GUN BROKEN'
                  : ' • GUN BREECH DMG';
            }
          }
        }
      }
      vehicle.lastHitZone = hitZone;
      vehicle.lastHitDesc = armorNote;

      // .50 BMG HMG vs APC / SPAAG: bounces off frontal glacis (0 DMG + 6% Optics crit), light 0.28x penetration on thin Side/Rear plates
      if (ballistics.isHeavyMg50 && (vehicle.type === 'apc' || vehicle.type === 'aa')) {
        if (critRng < 0.06 && vehicle.subsystems) {
          vehicle.subsystems.optics = 'DAMAGED';
          vehicle.opticsGlitchTimer = 14.0;
          vehicle.lastSubsystemCrit = 'OPTICS';
        }
        if (hitZone === 'FRONT') {
          vehicle.lastArmorRicochet = true;
      sound.playArmorRicochet?.(0);
          vehicle.lastHitDesc =
            vehicle.lastSubsystemCrit === 'OPTICS'
              ? '🔭 .50 BMG CRACKED FRONT OPTIC (0 HULL DMG — REPAIR [F]/[T])!'
              : '🛡️ .50 BMG BOUNCED OFF APC FRONTAL ARMOR (0 DMG — FLANK SIDE/REAR!)';
          return false;
        }
        amount = Math.max(1, Math.round(amount * 0.28));
      }
    }

    // =========================================================================
    // REAL-WORLD AIRFRAME DOCTRINE: AC-130 (SOFT/LIGHT/INFANTRY CAS) VS. A-10C WARTHOG (TANK-BUSTER!)
    // - AC-130 is an infantry/truck/compound gunship (NOT a dedicated tank killer):
    //     * [1] 25mm GAU-12: Ricochets off MBT hull (0 pen), cracks external Optics.
    //     * [2] 40mm Bofors: Light HE concussion + Track damage vs MBTs (~30+ hits solo).
    //     * [3] 105mm M102 Howitzer (HE artillery shell): Inflicts Track Mobility Kill + ~485 HE roof concussion
    //           (~4–5 direct 105mm hits to destroy a 2,100 HP MBT; immobilizes it for friendly A-10s / Engineers!).
    // - A-10C Warthog / Su-25SM Frogfoot IS the dedicated Anti-Armor Tank-Buster:
    //     * [3] AGM-65G Maverick / Kh-29T Shaped-Charge ATGM: ~1,200 DMG top-attack -> 2 hits destroy any MBT!
    //     * [1] 30mm GAU-8 Depleted-Uranium "BRRRT!": Steep >=20° roof dive or rear pass shreds an MBT in ~1.0s!
    // =========================================================================
    if (vehicle.type === 'tank') {
      const isDedicatedAtgm = /MAVERICK|AGM-65|KH-29|HELLFIRE|VIKHR|ATAKA|GRIFFIN/.test(
        String(weaponName || '').toUpperCase()
      );
      if (isDedicatedAtgm) {
        amount = Math.round(amount * 1.12);
        if (vehicle.subsystems) {
          vehicle.subsystems.tracks = 'DAMAGED';
          vehicle.subsystems.engine = 'CRITICAL';
        }
        armorNote = '🎯 AGM-65 / KH-29 SHAPED-CHARGE TANK-BUSTER PENETRATION (CRITICAL!)';
        vehicle.lastHitDesc = armorNote;
      } else if (isAc13025mm) {
        amount = Math.max(1, Math.round(amount * 0.06));
        vehicle.lastArmorRicochet = true;
      sound.playArmorRicochet?.(0);
        if (critRng < 0.25 && vehicle.subsystems) {
          vehicle.subsystems.optics = 'DAMAGED';
          vehicle.opticsGlitchTimer = 12.0;
          vehicle.lastSubsystemCrit = 'OPTICS';
          armorNote = '🔭 25MM SHATTERED TANK OPTICS (RICOCHET — USE A-10 CAS / ATGM VS TANKS!)';
        } else {
          armorNote = 'RICOCHET: 25MM CANNOT PENETRATE MBT — USE [3] 105MM TO TRACK OR CALL A-10 TANK-BUSTER!';
        }
        vehicle.lastHitDesc = armorNote;
      } else if (isAc13040mm) {
        amount = Math.max(10, Math.round(amount * 0.62));
        if (vehicle.subsystems) {
          vehicle.subsystems.tracks = 'DAMAGED';
        }
        armorNote = '💥 40MM HE CONCUSSION (TRACK MOBILITY KILL — LOW HULL PEN VS HEAVY MBT)';
        vehicle.lastHitDesc = armorNote;
      } else if (isAc130105mm) {
        // Real 105mm M102 fires HE artillery shells (not APFSDS/HEAT): immobilizes tracks & deals ~485 roof concussion (4–5 direct hits!)
        amount = Math.max(40, Math.round(amount * 1.0));
        if (vehicle.subsystems) {
          if (amount >= 220) {
            vehicle.subsystems.tracks = 'DAMAGED';
          }
          if (vehicle.hp - amount < vehicle.maxHp * 0.45) {
            vehicle.subsystems.engine = 'CRITICAL';
          } else if (amount >= 350 && vehicle.subsystems.engine === 'OK') {
            vehicle.subsystems.engine = 'SMOKING';
          }
        }
        armorNote = '💥 105MM HE ROOF CONCUSSION (MOBILITY KILL — A-10 WARTHOG / AT RECOMMENDED VS MBT!)';
        vehicle.lastHitDesc = armorNote;
      } else if (isA10Gau8) {
        let elevSin = 0;
        if (attackerPos) {
          const dy = attackerPos.y - vehicle.pos.y;
          const dist3D = Math.max(1, attackerPos.distanceTo(vehicle.pos));
          elevSin = dy / dist3D;
        }
        const isSteepTopAttack = elevSin >= 0.34; // >= ~20° dive onto thin top roof/engine deck
        if (isSteepTopAttack || hitZone === 'REAR') {
          amount = Math.max(12, Math.round(amount * 1.05));
          if (vehicle.subsystems) {
            vehicle.subsystems.engine =
              vehicle.hp - amount < vehicle.maxHp * 0.5 ? 'CRITICAL' : 'SMOKING';
            vehicle.subsystems.tracks = 'DAMAGED';
          }
          armorNote = isSteepTopAttack
            ? '🔥 30MM DU GAU-8 TANK-BUSTER TOP-ROOF PENETRATION!'
            : '🔥 30MM DU GAU-8 REAR ENGINE DECK PENETRATION!';
        } else if (hitZone === 'FRONT') {
          amount = Math.max(1, Math.round(amount * 0.08));
          vehicle.lastArmorRicochet = true;
      sound.playArmorRicochet?.(0);
          armorNote = 'RICOCHET: 30MM BOUNCED OFF MBT FRONT GLACIS — DIVE >=20° ON TOP/REAR OR FIRE [3] AGM-65 MAVERICK!';
        } else {
          amount = Math.max(6, Math.round(amount * 0.38));
          if (vehicle.subsystems) vehicle.subsystems.tracks = 'DAMAGED';
          armorNote = '30MM GAU-8 SIDE SKIRT PENETRATION (TRACKS SHREDDED)';
        }
        vehicle.lastHitDesc = armorNote;
      } else if (/M242|BUSHMASTER|2A72|30MM AUTOCANNON/i.test(String(weaponName || ''))) {
        // Real-World LAV-25 (25mm M242 M791/M919 APDS-T) & BTR-82A (30mm 2A72 3UBR8 APDS-T) vs 65-ton MBT:
        // - Front Glacis (~650–800mm RHAe Chobham/Relikt): 0 hull HP pen (ricochet + 22% chance to shatter Tank Optics!).
        // - Side Skirts (~75mm): Light flanking chip damage + shreds Tank Tracks (Mobility Kill!).
        // - Rear Engine Louver Deck (~30–40mm): True armor-piercing penetration + Engine Smoking/Critical!
        if (hitZone === 'FRONT') {
          vehicle.lastArmorRicochet = true;
      sound.playArmorRicochet?.(0);
          if (critRng < 0.22 && vehicle.subsystems) {
            vehicle.subsystems.optics = 'DAMAGED';
            vehicle.opticsGlitchTimer = 10.0;
            vehicle.lastSubsystemCrit = 'OPTICS';
            armorNote =
              '🔭 25MM/30MM SHATTERED MBT FRONT OPTICS (0 HULL DMG — FLANK REAR ENGINE DECK OR FIRE [3] TOW ATGM!)';
          } else {
            armorNote =
              '🛡️ RICOCHET: 25MM/30MM CANNOT PENETRATE MBT FRONT GLACIS — FLANK REAR OR FIRE [3] TOW-2B / KORNET ATGM!';
          }
          vehicle.lastHitDesc = armorNote;
          vehicle.lastBdaHitmarker = armorNote;
          if (vehicle.driver && typeof vehicle.driver.recordIncomingFire === 'function') {
            vehicle.driver.recordIncomingFire(attackerName, armorNote, attackerPos);
          }
          return false;
        } else if (hitZone === 'REAR' || hitZone === 'TOP ROOF') {
          amount = Math.max(24, Math.round(amount * 0.88));
          if (vehicle.subsystems) {
            vehicle.subsystems.engine =
              vehicle.hp - amount < vehicle.maxHp * 0.45 ? 'CRITICAL' : 'SMOKING';
          }
          armorNote = '🔥 25MM/30MM APDS-T PENETRATED MBT REAR ENGINE LOUVERS (ENGINE HIT!)';
          vehicle.lastHitDesc = armorNote;
          vehicle.lastBdaHitmarker = armorNote;
        } else {
          amount = Math.max(10, Math.round(amount * 0.34));
          if (vehicle.subsystems) {
            vehicle.subsystems.tracks = 'DAMAGED';
          }
          armorNote = '⚙️ 25MM/30MM APDS-T FLANKED MBT SIDE SKIRT (TRACKS DAMAGED!)';
          vehicle.lastHitDesc = armorNote;
          vehicle.lastBdaHitmarker = armorNote;
        }
      }
    }

    // =========================================================================
    // MODULAR 6-ZONE AIRFRAME COMPONENT DAMAGE (WINGS, ENGINES, TAIL, AVIONICS, COCKPIT)
    // =========================================================================
    if (vehicle.isAircraft && amount > 0) {
      if (!vehicle.airframeParts) {
        vehicle.airframeParts = {
          leftWing: 100,
          rightWing: 100,
          engines: 100,
          tail: 100,
          avionics: 100,
          cockpit: 100
        };
      }
      // Hardened Rear Airbase Revetment & CIWS Spawn-Protection Shield:
      // Friendly aircraft parked on their own HQ Airbase or rolling for takeoff (< 18m AGL) take 85% less damage
      // so enemies can NEVER spawn-camp planes on the runway before they lift off!
      if (vehicle.pos && attackerTeam && attackerTeam !== vehicle.team) {
        const isUsAir = vehicle.team !== 'RU';
        const onOwnRearAirbase =
          (isUsAir ? vehicle.pos.x <= -2475 : vehicle.pos.x >= 2475) &&
          Math.abs(vehicle.pos.z) <= 300;
        if (onOwnRearAirbase) {
          const gY = this.world ? this.world.getGroundHeightAt(vehicle.pos.x, vehicle.pos.z) : 0;
          if (vehicle.pos.y - gY < 18.0) {
            amount = Math.max(1, Math.round(amount * 0.15));
          }
        }
      }
      const refPt = hitPoint || attackerPos;
      let partKey = 'engines';
      if (refPt && vehicle.pos) {
        _hitInvEuler.set(
          vehicle.pitch || 0,
          vehicle.yaw || 0,
          vehicle.roll || 0,
          'YXZ'
        );
        _hitInvQuat.setFromEuler(_hitInvEuler).invert();
        const localHit = _hitLocalScratch.set(
          refPt.x - vehicle.pos.x,
          refPt.y - vehicle.pos.y,
          refPt.z - vehicle.pos.z
        ).applyQuaternion(_hitInvQuat);

        if (!hitPoint) {
          // Directional aspect estimation when hit by splash/SAM without exact mesh ray point
          localHit.normalize().multiplyScalar(3.2);
        }

        if (localHit.x < -1.35) {
          partKey = 'leftWing';
        } else if (localHit.x > 1.35) {
          partKey = 'rightWing';
        } else if (localHit.z < -2.15 && localHit.y > 0.55) {
          partKey = 'cockpit';
        } else if (localHit.z < -1.65) {
          partKey = 'avionics';
        } else if (localHit.z > 1.95 && (Math.abs(localHit.x) > 1.05 || localHit.y > 0.95)) {
          partKey = 'tail';
        } else {
          partKey = 'engines';
        }
      }

      const basePartLoss = Math.max(
        4,
        Math.round((amount / Math.max(1, vehicle.maxHp || 1500)) * (hitPoint ? 215 : 155))
      );
      vehicle.airframeParts[partKey] = Math.max(
        0,
        Math.round((vehicle.airframeParts[partKey] ?? 100) - basePartLoss)
      );
      // Heavy missile / flak AoE splash also peppers adjacent control surfaces & engines
      if (!hitPoint && amount >= 180) {
        const splashLoss = Math.max(6, Math.round(basePartLoss * 0.38));
        for (const k of ['leftWing', 'rightWing', 'engines', 'tail']) {
          if (k !== partKey) {
            vehicle.airframeParts[k] = Math.max(
              0,
              Math.round((vehicle.airframeParts[k] ?? 100) - splashLoss)
            );
          }
        }
      }
      vehicle.lastAirframePart = partKey;
      const partLabelMap = {
        leftWing: 'LEFT WING / AILERON',
        rightWing: 'RIGHT WING / AILERON',
        engines: 'TURBOFAN ENGINE',
        tail: 'TAIL / ELEVATOR',
        avionics: 'RADAR / AVIONICS',
        cockpit: 'COCKPIT CANOPY'
      };
      const remPct = vehicle.airframeParts[partKey];
      armorNote = `✈️ ${partLabelMap[partKey]} HIT (${remPct}%)`;
      vehicle.lastHitZone = partKey.toUpperCase();
      vehicle.lastHitDesc = armorNote;

      if (partKey === 'avionics' && remPct < 45) {
        vehicle.sensorGlitchTimer = Math.max(vehicle.sensorGlitchTimer || 0, 3.8);
        vehicle.lastSubsystemCrit = 'SENSORS';
      } else if (
        partKey === 'cockpit' &&
        vehicle.aircraftRole !== 'cas' &&
        vehicle.driver &&
        !vehicle.driver.dead &&
        !vehicle.driver.downed &&
        amount >= 18
      ) {
        const shrapnelDmg = Math.min(28, Math.max(5, Math.round(amount * 0.12)));
        vehicle.driver.hp = Math.max(12, (vehicle.driver.hp || 100) - shrapnelDmg);
        vehicle.driver.bleeding = true;
        armorNote += ` • 🩸 PILOT GRAZED (-${shrapnelDmg} HP)`;
        vehicle.lastHitDesc = armorNote;
      }
    }

    const prevVehicleHp = vehicle.hp;
    if (prevVehicleHp >= (vehicle.maxHp || 1) * 0.98) {
      vehicle._bdaHitCount = 0;
      vehicle._bdaRicochetCount = 0;
    }
    vehicle.lastAppliedDamage = amount;
    vehicle.hp = Math.max(0, vehicle.hp - amount);
    vehicle.hullIntegrityPct = Math.max(
      0,
      Math.min(100, Math.round((vehicle.hp / Math.max(1, vehicle.maxHp)) * 100))
    );
    if (isArmoredGround && vehicle.subsystems) {
      if (vehicle.hullIntegrityPct < 35) {
        vehicle.subsystems.engine = 'CRITICAL';
      } else if (vehicle.hullIntegrityPct < 65 && vehicle.subsystems.engine === 'OK') {
        vehicle.subsystems.engine = 'SMOKING';
      }
      if (vehicle.hullIntegrityPct < 45 && amount >= 85) {
        vehicle.subsystems.tracks = 'DAMAGED';
      }
    }

    // =========================================================================
    // LIVE ARMOR BATTLE-DAMAGE ASSESSMENT (BDA) & "HITS TO GO" TELEMETRY LOGGING
    // Tracks penetrating hit count, exact HP remaining, and estimated hits left to destroy!
    // =========================================================================
    if (isArmoredGround) {
      const isRicochet = Boolean(vehicle.lastArmorRicochet || amount <= 6);
      if (isRicochet) {
        vehicle._bdaRicochetCount = (vehicle._bdaRicochetCount || 0) + 1;
      } else if (amount > 0) {
        vehicle._bdaHitCount = (vehicle._bdaHitCount || 0) + 1;
      }
      const hitNum = vehicle._bdaHitCount || 0;
      const hpLeft = Math.ceil(vehicle.hp);
      const maxHpVal = Math.round(vehicle.maxHp || 2100);
      const hitsToGo =
        vehicle.hp <= 0 ? 0 : isRicochet ? null : Math.ceil(vehicle.hp / Math.max(1, amount));
      const shortVehName = String(vehicle.name || vehicle.type || 'TANK').split(' (')[0];
      const shortWpn = String(weaponName || 'ANTI-ARMOR').trim();
      const mobKill = vehicle.subsystems?.tracks === 'DAMAGED';
      const engCrit = vehicle.subsystems?.engine === 'CRITICAL';
      const critBadge =
        mobKill && engCrit
          ? ' • MOBILITY+ENG CRIT'
          : mobKill
          ? ' • MOBILITY KILL'
          : engCrit
          ? ' • ENGINE CRIT'
          : '';

      vehicle.lastBdaSummary = {
        hitNum,
        ricochetCount: vehicle._bdaRicochetCount || 0,
        dmg: amount,
        hpLeft,
        maxHp: maxHpVal,
        hpPct: vehicle.hullIntegrityPct,
        hitsToGo,
        zone: hitZone,
        weapon: shortWpn,
        mobKill,
        engCrit,
        ricochet: isRicochet,
        destroyed: vehicle.hp <= 0
      };

      if (vehicle.hp <= 0) {
        vehicle.lastBdaHitmarker = `💥 ${
          vehicle.type === 'tank' ? 'TANK' : 'ARMOR'
        } DESTROYED IN ${Math.max(1, hitNum)} HIT${Math.max(1, hitNum) === 1 ? '' : 'S'}! (-${amount} HP)`;
      } else if (isRicochet) {
        vehicle.lastBdaHitmarker = `🛡️ RICOCHET (-${amount} HP) • USE [3] 105MM / AT!`;
      } else {
        const toGoTxt = `${hitsToGo} HIT${hitsToGo === 1 ? '' : 'S'} TO GO`;
        vehicle.lastBdaHitmarker = `🎯 HIT #${hitNum} (-${amount} HP) • ~${toGoTxt} [${vehicle.hullIntegrityPct}% HP${critBadge}]`;
      }

      // Emit live HUD combat-feed log & browser console telemetry when local player hits enemy armor!
      const isLocalPlayerAttacker = Boolean(
        onAwardXp || (this.lastPlayer && attackerName === this.lastPlayer.name)
      );
      if (isLocalPlayerAttacker) {
        const nowBdaMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
        const isRapidAutocannon = isAc13025mm || isA10Gau8 || /VULCAN|GATLING|COAX|MG/.test(shortWpn.toUpperCase());
        const hudCooldownMs = vehicle.hp <= 0 ? 0 : isRapidAutocannon ? 1150 : isAc13040mm ? 520 : 80;
        const consoleCooldownMs = vehicle.hp <= 0 ? 0 : isRapidAutocannon ? 400 : 0;

        if (this.lastPlayer?.ui?.showHitmarker) {
          this.lastPlayer.ui.showHitmarker(
            vehicle.hp <= 0 ? 'kill' : 'armor',
            vehicle.lastBdaHitmarker
          );
        }

        if (onAwardXp && nowBdaMs - (vehicle._lastBdaHudLogMs || 0) >= hudCooldownMs) {
          vehicle._lastBdaHudLogMs = nowBdaMs;
          const bdaFeedLine =
            vehicle.hp <= 0
              ? `💥 [TANK BDA] ${shortVehName} DESTROYED IN ${Math.max(1, hitNum)} HIT${
                  Math.max(1, hitNum) === 1 ? '' : 'S'
                } (${shortWpn} • FINAL -${amount} DMG)!`
              : isRicochet
              ? `🛡️ [TANK BDA] ${shortWpn} RICOCHETED OFF ${shortVehName} (${hitZone}: -${amount} DMG → ${hpLeft}/${maxHpVal} HP • USE [2] 40MM OR [3] 105MM)!`
              : `📊 [TANK BDA] HIT #${hitNum} (${shortWpn} • ${hitZone}): -${amount} DMG → ${hpLeft}/${maxHpVal} HP (${vehicle.hullIntegrityPct}%) • ~${hitsToGo} HIT${
                  hitsToGo === 1 ? '' : 'S'
                } TO GO!${critBadge ? ` [${critBadge.slice(3)}]` : ''}`;
          onAwardXp(0, bdaFeedLine);
        }

        const inNodeTest =
          typeof process !== 'undefined' && Boolean(process.env && process.env.NODE_TEST_CONTEXT);
        if (!inNodeTest && nowBdaMs - (vehicle._lastBdaConsoleMs || 0) >= consoleCooldownMs) {
          vehicle._lastBdaConsoleMs = nowBdaMs;
          const subTxt = vehicle.subsystems
            ? `TRACKS=${vehicle.subsystems.tracks}, ENG=${vehicle.subsystems.engine}, OPTICS=${vehicle.subsystems.optics}`
            : 'N/A';
          console.info(
            `[TANK BDA] ${shortVehName} | ${
              vehicle.hp <= 0
                ? `DESTROYED ON HIT #${Math.max(1, hitNum)}`
                : isRicochet
                ? `RICOCHET #${vehicle._bdaRicochetCount}`
                : `Hit #${hitNum}`
            } via ${shortWpn} [${hitZone}] | -${amount} DMG | HP: ${hpLeft}/${maxHpVal} (${
              vehicle.hullIntegrityPct
            }%) | Hits To Go: ${hitsToGo === null ? '∞ (RICOCHET)' : hitsToGo} | ${subTxt}`
          );
        }
      }
    }

    // Notify local player inside the vehicle with directional armor impact indicator!
    if (vehicle.driver && typeof vehicle.driver.notifyVehicleHit === 'function' && amount > 0) {
      const hitLabel = armorNote ? `${weaponName || 'ANTI-ARMOR'} • ${armorNote}` : weaponName || 'ANTI-ARMOR';
      vehicle.driver.notifyVehicleHit(amount, attackerName, hitLabel, attackerPos);
    }
    // Forward PvP vehicle hit to remote human pilot/driver over WebRTC / Cloud Relay!
    if (
      vehicle.remoteDriverId &&
      !vehicle._receivingRemoteDamage &&
      amount > 0 &&
      this.lastPlayer?.onBroadcast &&
      attackerName === this.lastPlayer.name
    ) {
      this.lastPlayer.onBroadcast({
        type: 'veh_hit',
        vehicleId: vehicle.id,
        targetDriverId: vehicle.remoteDriverId,
        damage: amount,
        attackerName,
        attackerTeam,
        weapon: weaponName || 'ANTI-ARMOR',
        attackerPos: attackerPos ? [attackerPos.x, attackerPos.y, attackerPos.z] : null
      });
    }

    if (vehicle.hp <= 0) {
      // Airborne planes do NOT immediately explode mid-air! Instead they enter a burning Mayday spiral
      // so the pilot must press [E] to eject their seat before crashing into the ground!
      const groundH = this.world ? this.world.getGroundHeightAt(vehicle.pos.x, vehicle.pos.z) : 0;
      if (vehicle.isAircraft && vehicle.pos.y > groundH + 4.0) {
        vehicle.hp = 1;
        if (!vehicle.flightFSM) createAircraftFlightFSM(vehicle);
        vehicle.flightFSM.send(AIRCRAFT_FLIGHT_EVENTS.SHOT_DOWN_AIRBORNE);
        vehicle.isShotDown = true;
        vehicle.isStalling = false;
        vehicle.stallSinkVel = 0;
        vehicle.aiPilotActive = false;
        vehicle.shotDownTimer = 14.0;
        vehicle.shotDownSpinDir = Math.random() < 0.5 ? -1 : 1;
        this.creditAttackerVehicleKill(
          vehicle,
          attackerName || 'ANTI-AIR SAM',
          attackerTeam || (vehicle.team === 'US' ? 'RU' : 'US'),
          weaponName || 'ANTI-AIR SAM'
        );
        let shotDownXpAwarded = false;
        if (onAwardXp) {
          shotDownXpAwarded = true;
          const xpPts =
            vehicle.aircraftRole === 'b2_spirit'
              ? VEHICLE_STATS.DESTROY_XP_B2 || 900
              : VEHICLE_STATS.DESTROY_XP_PLANE || 650;
          const tLoss =
            vehicle.ticketCost ||
            (vehicle.aircraftRole === 'b2_spirit'
              ? VEHICLE_STATS.TICKET_COST_B2_SPIRIT || 45
              : VEHICLE_STATS.TICKET_COST_PLANE || 30);
          const xpReason = `✈️ SPLASH ONE! AIRCRAFT SHOT DOWN (${vehicle.name} • -${tLoss} ENEMY 🎟️)`;
          events.emit('xp:awarded', { amount: xpPts, reason: xpReason });
          if (!onAwardXp._isEventsBridge) {
            onAwardXp(xpPts, xpReason);
          }
        }
        vehicle.shotDownAttacker = {
          attackerName: attackerName || 'ANTI-AIR SAM',
          attackerTeam: attackerTeam || (vehicle.team === 'US' ? 'RU' : 'US'),
          weaponName: weaponName || 'ANTI-AIR SAM',
          onKillFn,
          onAwardXp,
          _xpAlreadyAwarded: shotDownXpAwarded,
          attackerPos
        };

        const listenerPos =
          (vehicle.driver && vehicle.driver.pos) ||
          (this.lastPlayer && this.lastPlayer.pos) ||
          null;
        const distToListener = listenerPos ? listenerPos.distanceTo(vehicle.pos) : 0;
        sound.playExplosion(distToListener, 0, 1.15);
        this.world.spawnExplosionVisual(
          tmpVec3(vehicle.pos.x, vehicle.pos.y + 1.2, vehicle.pos.z),
          5.2
        );

        if (vehicle.driver) {
          if (typeof vehicle.driver.addShake === 'function') {
            vehicle.driver.addShake(0.65);
          }
          if (vehicle.driver.onAwardXp) {
            vehicle.driver.onAwardXp(
              0,
              '🚨 MAYDAY! AIRFRAME SHOT DOWN — PRESS [E] TO EJECT SEAT BEFORE GROUND CRASH!'
            );
          }
        } else if (typeof window !== 'undefined' && window.game?.botManager?.bots && vehicle.pos.y > groundH + 16) {
          // Eject an AI pilot with parachute while the burning plane spirals down!
          const pilotBot = window.game.botManager.bots.find(
            (b) => b.team === vehicle.team && !b.drivingVehicle && (b.dead || !b.downed)
          );
          if (pilotBot) {
            pilotBot.dead = false;
            pilotBot.downed = false;
            pilotBot.hp = 85;
            pilotBot.parachuting = true;
            pilotBot.pos.copy(vehicle.pos).add(new THREE.Vector3(0, 4.8, 0));
            pilotBot.mesh.position.copy(pilotBot.pos);
            pilotBot.mesh.visible = true;
          }
        }
        return true;
      }

      vehicle.hp = 0;
      vehicle.dead = true;
      vehicle.isShotDown = false;
      vehicle.isStalling = false;
      vehicle.stallSinkVel = 0;
      // Tiered vehicle replacement delay (B-2 Spirit 90s, Standard Plane 35s, MBT 28s, IFV/APC 22s, Car 15s)
      vehicle.respawnTimer = vehicle.isAircraft
        ? vehicle.aircraftRole === 'b2_spirit'
          ? VEHICLE_STATS.RESPAWN_DELAY_B2_SPIRIT || 90.0
          : VEHICLE_STATS.RESPAWN_DELAY_PLANE || 35.0
        : vehicle.type === 'tank'
        ? VEHICLE_STATS.RESPAWN_DELAY_TANK
        : vehicle.type === 'apc'
        ? VEHICLE_STATS.RESPAWN_DELAY_APC
        : VEHICLE_STATS.RESPAWN_DELAY_HUMVEE;
      vehicle.replacementTicketPaid = false;
      vehicle.replacementFundsPaid = false;
      vehicle.mesh.visible = false;
      vehicle.aiPilotActive = false;
      if (Array.isArray(vehicle.aiPassengers) && vehicle.aiPassengers.length > 0) {
        for (const pax of vehicle.aiPassengers) {
          if (pax) {
            pax.ridingVehicle = null;
            if (!pax.dead) {
              pax.pos.set(
                vehicle.pos.x + (Math.random() - 0.5) * 4.5,
                groundH,
                vehicle.pos.z + (Math.random() - 0.5) * 4.5
              );
              if (pax.mesh) {
                pax.mesh.position.copy(pax.pos);
                pax.mesh.visible = true;
              }
            }
          }
        }
        vehicle.aiPassengers.length = 0;
      }
      if (Array.isArray(vehicle.crewSeats)) {
        vehicle.crewSeats.fill(null);
      }
      this.spawnVehicleWreck(vehicle);
      if (vehicle.flightFSM) {
        vehicle.flightFSM.send(AIRCRAFT_FLIGHT_EVENTS.DESTROY_GROUND);
      }
      if (vehicle.occupancyFSM) {
        vehicle.occupancyFSM.send(GROUND_VEHICLE_EVENTS.DESTROY);
      }

      this.creditAttackerVehicleKill(
        vehicle,
        attackerName,
        attackerTeam,
        weaponName || 'RPG-7 HEAT'
      );
      this.notifyPilotSupportVehicleDestroyed?.(vehicle, attackerName, attackerTeam);
      const respawnCategory = this.classifyVehicleKillCategory(vehicle);
      const isUncrewedNeutralBike =
        Boolean(vehicle.isWarehouseBike || vehicle.type === 'bike' || vehicle.type === 'atv') &&
        !vehicle.driver &&
        !vehicle.npcDriver;
      const respawnCost = isUncrewedNeutralBike
        ? 0
        : vehicle.ticketCost ||
          (respawnCategory === 'PLANE'
            ? VEHICLE_STATS.TICKET_COST_PLANE || 30
            : vehicle.type === 'tank'
            ? VEHICLE_STATS.TICKET_COST_TANK || 24
            : respawnCategory === 'TANK'
            ? VEHICLE_STATS.TICKET_COST_APC || 16
            : VEHICLE_STATS.TICKET_COST_HUMVEE || 8);
      const moneyCost = isUncrewedNeutralBike ? 0 : vehicle.factionMoneyCost || 0;
      events.emit('vehicle:destroyed', {
        vehicle,
        attackerName,
        attackerTeam,
        weaponName: weaponName || 'RPG-7 HEAT',
        cost: respawnCost,
        moneyCost,
        category: respawnCategory
      });
      if (respawnCost > 0) {
        events.emit('vehicle:respawn', {
          vehicle,
          cost: respawnCost,
          moneyCost,
          category: respawnCategory,
          stage: 'VEHICLE_DESTROYED'
        });
        if (this.onVehicleRespawn && !this.onVehicleRespawn._isEventsBridge) {
          this.onVehicleRespawn(vehicle, respawnCost, respawnCategory, 'VEHICLE_DESTROYED', moneyCost);
        }
      }
      vehicle.replacementTicketPaid = true;

      const listenerPos =
        (vehicle.driver && vehicle.driver.pos) ||
        (this.lastPlayer && this.lastPlayer.pos) ||
        null;
      const distToListener = listenerPos ? listenerPos.distanceTo(vehicle.pos) : 0;
      if (vehicle.type === 'warhorse' || vehicle.type === 'raptor_mount' || vehicle.type === 'trex_mount') {
        sound.playMeleeSwing?.(distToListener, 0, true);
        this.world.spawnDebris(
          tmpVec3(vehicle.pos.x, vehicle.pos.y + 1.2, vehicle.pos.z),
          COLOR_HORSE_DEBRIS,
          6
        );
      } else {
        sound.playExplosion(distToListener, 0, vehicle.isAircraft ? 1.3 : vehicle.type === 'tank' ? 1.2 : 1.0);
        this.world.spawnExplosionVisual(
          tmpVec3(vehicle.pos.x, vehicle.pos.y + 1.6, vehicle.pos.z),
          vehicle.isAircraft ? 9.5 : vehicle.type === 'tank' ? 8.5 : 6.5
        );
        this.detonateDestroyedVehicleBlast(
          vehicle,
          attackerName,
          attackerTeam,
          weaponName,
          onKillFn,
          onAwardXp,
          attackerPos
        );
      }

      if (vehicle.driver) {
        const driver = vehicle.driver;
        this._clearPlayerFromDestroyedVehicle(vehicle, driver);
        events.emit('player:exited-vehicle', { vehicle, reason: 'destroyed' });
        if (vehicle.isAircraft && typeof driver.activateParachuteEject === 'function') {
          driver.activateParachuteEject(vehicle.pos);
        } else if (vehicle.type === 'warhorse') {
          driver.pos.copy(vehicle.pos);
          driver.pos.y = this.world.getGroundHeightAt(driver.pos.x, driver.pos.z);
        } else {
          driver.pos.x += 2.6;
          driver.pos.y = this.world.getGroundHeightAt(driver.pos.x, driver.pos.z);
        }
        const hasBailoutProtection =
          driver.role === 'armor' ||
          driver.role === 'pilot' ||
          vehicle.type === 'warhorse' ||
          vehicle.type === 'raptor_mount' ||
          vehicle.type === 'trex_mount';
        if (!hasBailoutProtection) {
          driver.takeDamage(
            VEHICLE_STATS.BAILOUT_DAMAGE,
            attackerName,
            attackerTeam,
            `${weaponName || 'RPG-7 HEAT'} (BAIL OUT)`,
            onKillFn,
            attackerPos || vehicle.pos
          );
        } else if (driver.onAwardXp) {
          driver.onAwardXp(
            25,
            vehicle.type === 'warhorse'
              ? `🐴 YOUR WARHORSE WAS SLAIN (${weaponName || 'ENEMY HIT'}) — YOU SURVIVED ON FOOT (${Math.ceil(driver.hp)} HP)!`
              : vehicle.isAircraft
              ? '🪂 ZERO-ZERO PILOT EJECTION SEAT — 0 BAILOUT DAMAGE!'
              : '🛡️ BLOWOUT AMMO RACK SURVIVAL — 0 BAILOUT DAMAGE!'
          );
        }
      }

      if (vehicle.npcDriver) {
        const npc = vehicle.npcDriver;
        vehicle.npcDriver = null;
        npc.drivingVehicle = null;
        const gY = this.world.getGroundHeightAt(vehicle.pos.x, vehicle.pos.z);
        if (vehicle.isAircraft && vehicle.pos.y > gY + 12) {
          // Eject AI Pilot with 3D Parachute Canopy in mid-air!
          npc.dead = false;
          npc.downed = false;
          npc.hp = 75;
          npc.parachuting = true;
          npc.pos.copy(vehicle.pos).add(new THREE.Vector3(0, 4.5, 0));
          npc.mesh.position.copy(npc.pos);
          npc.mesh.visible = true;
        } else if (vehicle.type === 'warhorse') {
          // Separate Horse & Rider Health: When an AI Knight's Warhorse is slain, the Knight survives on foot!
          npc.dead = false;
          npc.downed = false;
          npc.hp = Math.max(45, npc.hp || 100);
          npc.pos.set(vehicle.pos.x, gY, vehicle.pos.z);
          npc.mesh.position.copy(npc.pos);
          npc.mesh.visible = true;
        } else {
          npc.mesh.visible = true;
          npc.pos.copy(vehicle.pos);
          npc.hp = 0;
          npc.downed = false;
          npc.dead = true;
          npc.deaths = (npc.deaths || 0) + 1;
          npc.respawnTimer = 6.5;
          npc.mesh.visible = false;
        }
      } else if (
        vehicle.isAircraft &&
        !vehicle.driver &&
        typeof window !== 'undefined' &&
        window.game?.botManager?.bots
      ) {
        // If an autonomous AI aircraft was shot down in mid-air, eject a surviving AI Pilot with Parachute!
        const gY = this.world.getGroundHeightAt(vehicle.pos.x, vehicle.pos.z);
        if (vehicle.pos.y > gY + 12) {
          const pilotBot = window.game.botManager.bots.find(
            (b) => b.team === vehicle.team && !b.drivingVehicle && (b.dead || !b.downed)
          );
          if (pilotBot) {
            pilotBot.dead = false;
            pilotBot.downed = false;
            pilotBot.hp = 85;
            pilotBot.parachuting = true;
            pilotBot.pos.copy(vehicle.pos).add(new THREE.Vector3(0, 4.8, 0));
            pilotBot.mesh.position.copy(pilotBot.pos);
            pilotBot.mesh.visible = true;
          }
        }
      }

      events.emit('kill:event', {
        killer: attackerName,
        kTeam: attackerTeam,
        victim: vehicle.name,
        vTeam: vehicle.team,
        weapon: weaponName || 'RPG-7 HEAT',
        isHs: false
      });
      if (onKillFn && !onKillFn._isEventsBridge) {
        onKillFn(
          attackerName,
          attackerTeam,
          vehicle.name,
          vehicle.team,
          weaponName || 'RPG-7 HEAT',
          false
        );
      }

      if (onAwardXp) {
        const xpPts =
          respawnCategory === 'PLANE'
            ? vehicle.aircraftRole === 'b2_spirit'
              ? VEHICLE_STATS.DESTROY_XP_B2 || 900
              : VEHICLE_STATS.DESTROY_XP_PLANE || 650
            : vehicle.type === 'tank'
            ? VEHICLE_STATS.DESTROY_XP_TANK || 500
            : respawnCategory === 'TANK'
            ? VEHICLE_STATS.DESTROY_XP_APC || 380
            : VEHICLE_STATS.DESTROY_XP_CAR || 250;
        const xpReason =
          respawnCategory === 'PLANE'
            ? `✈️ AIRCRAFT DESTROYED! (${vehicle.name} • -${respawnCost} ENEMY 🎟️)`
            : respawnCategory === 'TANK'
            ? `🛡️ HEAVY ARMOR & CREW DESTROYED! (${vehicle.name} • -${respawnCost} ENEMY 🎟️)`
            : `🚙 TACTICAL VEHICLE DESTROYED! (${vehicle.name}${respawnCost > 0 ? ` • -${respawnCost} ENEMY 🎟️` : ''})`;
        events.emit('xp:awarded', { amount: xpPts, reason: xpReason });
        if (!onAwardXp._isEventsBridge) {
          onAwardXp(xpPts, xpReason);
        }
      }
      return true;
    }
    return false;
  }

  /**
   * Secondary Fuel-Tank & Ammunition Cook-Off Detonation when a motorized vehicle explodes:
   * Inflicts lethal overpressure + fragmentation shrapnel on nearby infantry & disembarking passengers
   * (e.g. when an Anti-Materiel Rifle, RPG, or Tank shell blows up an enemy Car/Humvee/Truck/APC/Tank).
   */
  detonateDestroyedVehicleBlast(
    vehicle,
    attackerName,
    attackerTeam,
    weaponName,
    onKillFn = null,
    onAwardXp = null,
    attackerPos = null
  ) {
    if (!vehicle || this._inSecondaryVehicleBlast) return 0;
    if (
      vehicle.type === 'warhorse' ||
      vehicle.type === 'raptor_mount' ||
      vehicle.type === 'trex_mount'
    ) {
      return 0;
    }

    const bm =
      this.botManager ||
      this.lastBotManager ||
      (typeof window !== 'undefined' ? window.game?.botManager : null);
    const pl =
      this.lastPlayer ||
      bm?.player ||
      (typeof window !== 'undefined' ? window.game?.player : null);
    if (!bm && !pl) return 0;

    const blastOrigin = new THREE.Vector3(vehicle.pos.x, vehicle.pos.y + 1.1, vehicle.pos.z);
    const isLightMoto = vehicle.type === 'bike' || vehicle.type === 'atv';
    const isHeavyTank = vehicle.type === 'tank';
    const isMediumArmor = vehicle.type === 'apc' || vehicle.type === 'aa';
    const blastRadius = vehicle.isAircraft
      ? 14.5
      : isHeavyTank
      ? 14.0
      : isMediumArmor
      ? 12.0
      : isLightMoto
      ? 6.8
      : 10.5; // Humvee / Tactical Car / 6x6 Truck
    const coreRadius = blastRadius * 0.44;
    const maxInfantryDist = blastRadius * 1.35;
    const maxDamage = vehicle.isAircraft
      ? 315
      : isHeavyTank
      ? 345
      : isMediumArmor
      ? 285
      : isLightMoto
      ? 155
      : 245;
    const blastWeaponLabel = `${weaponName || 'ANTI-MATERIEL'} [🚙 VEHICLE EXPLOSION]`;
    const isPlayerAttacker = Boolean(
      pl &&
        attackerTeam === pl.team &&
        (attackerName === pl.name ||
          attackerName === 'YOU (PLAYER)' ||
          String(attackerName || '').includes('PLAYER'))
    );

    this._inSecondaryVehicleBlast = true;
    let infantryKilled = 0;
    try {
      if (bm && Array.isArray(bm.bots) && typeof bm.damageBot === 'function') {
        const allowFriendlyBlast = Boolean(isPlayerAttacker && pl && pl.friendlyFireEnabled);
        for (let i = 0; i < bm.bots.length; i++) {
          const bot = bm.bots[i];
          if (
            !bot ||
            bot.dead ||
            bot.downed ||
            (typeof bot.hp === 'number' && bot.hp <= 0) ||
            bot.drivingVehicle ||
            bot.parachuting
          ) {
            continue;
          }
          if (attackerTeam && bot.team === attackerTeam && !allowFriendlyBlast) {
            continue;
          }
          const dx = bot.pos.x - blastOrigin.x;
          const dy = bot.pos.y + 0.9 - blastOrigin.y;
          const dz = bot.pos.z - blastOrigin.z;
          const dist = Math.hypot(dx, dy, dz);
          if (dist > maxInfantryDist) continue;

          const falloff =
            dist <= coreRadius
              ? 1.0
              : Math.max(0.22, 1 - (dist - coreRadius) / (maxInfantryDist - coreRadius + 1.0));
          const dmg = Math.max(18, Math.round(maxDamage * falloff));
          const res = bm.damageBot(
            bot,
            dmg,
            attackerName || 'VEHICLE COOK-OFF',
            attackerTeam || (bot.team === 'US' ? 'RU' : 'US'),
            blastWeaponLabel,
            false,
            onKillFn,
            null,
            { origin: blastOrigin, dist, radius: blastRadius }
          );
          if (res && res.killed && (!attackerTeam || bot.team !== attackerTeam)) {
            infantryKilled++;
            if (isPlayerAttacker && pl) {
              pl.kills = (pl.kills || 0) + 1;
              pl.registerKill?.(bot.name);
              const xpGain = 120;
              const xpText = `💥 VEHICLE EXPLOSION KILL (${bot.name})`;
              events.emit('xp:awarded', { amount: xpGain, reason: xpText });
              if (onAwardXp && !onAwardXp._isEventsBridge) {
                onAwardXp(xpGain, xpText);
              }
            }
          }
        }
      }

      if (
        pl &&
        !pl.dead &&
        !pl.downed &&
        !pl.activeVehicle &&
        attackerTeam &&
        pl.team !== attackerTeam &&
        typeof pl.takeDamage === 'function'
      ) {
        const distP = pl.pos.distanceTo(blastOrigin);
        if (distP <= blastRadius * 1.25) {
          const pFalloff =
            distP <= coreRadius
              ? 0.85
              : Math.max(0.18, 1 - (distP - coreRadius) / (blastRadius * 1.25 - coreRadius + 1.0));
          const pDmg = Math.round(maxDamage * 0.55 * pFalloff);
          if (pDmg > 0) {
            pl.takeDamage(
              pDmg,
              attackerName || 'VEHICLE COOK-OFF',
              attackerTeam,
              blastWeaponLabel,
              onKillFn,
              attackerPos || blastOrigin,
              false,
              { origin: blastOrigin, dist: distP, radius: blastRadius }
            );
          }
        }
      }
    } finally {
      this._inSecondaryVehicleBlast = false;
    }
    return infantryKilled;
  }

  update(dt, player = null, botManager = null, onDeployMenu = false, cameraArg = null) {
    if (player) this.lastPlayer = player;
    if (botManager) this.lastBotManager = botManager;
    const isDeployFlag = Boolean(onDeployMenu && !onDeployMenu.isCamera);
    const activeCam =
      (cameraArg && cameraArg.isCamera ? cameraArg : null) ||
      (onDeployMenu && onDeployMenu.isCamera ? onDeployMenu : null) ||
      player?.camera ||
      null;
    this._suppressPreDeployKills = Boolean(
      isDeployFlag && (!player || (player.dead && (player.deaths || 0) === 0))
    );
    this.refreshTeamVehicleLists();
    this.updatePilotSupportRequests(dt, player, botManager, isDeployFlag);
    this.stepVehicleAiCrewAndSpotters(dt, botManager, player);

    // Precompute 3D Camera Frustum & Fog-Safe Distance LOD once per frame to cull 600+ off-screen / 2.8km HQ apron draw calls!
    let hasVehFrustum = false;
    let camPosX = player ? player.pos.x : 0;
    let camPosY = player ? player.pos.y + 1.6 : 0;
    let camPosZ = player ? player.pos.z : 0;
    let opticZoomScale = 1.0;
    if (activeCam?.projectionMatrix && activeCam?.matrixWorld) {
      if (!this._vehProjScreenMat) this._vehProjScreenMat = new THREE.Matrix4();
      if (!this._vehFrustum) this._vehFrustum = new THREE.Frustum();
      if (!this._vehCullSphere) this._vehCullSphere = new THREE.Sphere(new THREE.Vector3(), 22);
      if (activeCam.matrixWorldInverse) {
        activeCam.matrixWorldInverse.copy(activeCam.matrixWorld).invert();
        this._vehProjScreenMat.multiplyMatrices(
          activeCam.projectionMatrix,
          activeCam.matrixWorldInverse
        );
        this._vehFrustum.setFromProjectionMatrix(this._vehProjScreenMat);
        hasVehFrustum = true;
      }
      const ce = activeCam.matrixWorld.elements;
      camPosX = ce[12];
      camPosY = ce[13];
      camPosZ = ce[14];
      opticZoomScale = THREE.MathUtils.clamp(75 / Math.max(10, activeCam.fov || 75), 1.0, 6.5);
    }
    const playerInAir = Boolean(player?.activeVehicle && player.activeVehicle.isAircraft);
    const maxGroundVehVisDist = Math.min(2600, (playerInAir ? 1350 : 720) * opticZoomScale);
    const maxGroundVehVisDistSq = maxGroundVehVisDist * maxGroundVehVisDist;
    const maxAirborneVisDistSq = 3200 * 3200;

    // Update persistent 20s Burning 3D Vehicle Wrecks (fire flicker + smoke column + clean expiry)
    if (Array.isArray(this.activeWrecks) && this.activeWrecks.length > 0) {
      for (let wi = this.activeWrecks.length - 1; wi >= 0; wi--) {
        const w = this.activeWrecks[wi];
        w.life -= dt;
        if (w.life <= 0) {
          if (w.mesh && this.scene) this.scene.remove(w.mesh);
          this.activeWrecks.splice(wi, 1);
          continue;
        }
        if (w.fireMesh) {
          const fade = Math.min(1, w.life / 4.0);
          w.fireMesh.visible = w.life > 2.5;
          const pulse = 0.85 + Math.sin(w.life * 14.0) * 0.22;
          w.fireMesh.scale.set(pulse, pulse * fade, pulse);
        }
        w.smokeTimer = (w.smokeTimer || 0) + dt;
        if (w.smokeTimer >= 0.42 && this.world?.spawnDebris) {
          w.smokeTimer = 0;
          this.world.spawnDebris(
            tmpVec3(w.pos.x, w.pos.y + 1.85, w.pos.z),
            w.life > 8 ? COLOR_FIRE_ORANGE : COLOR_WRECK_SMOKE,
            2
          );
        }
      }
    }

    for (const v of this.vehicles) {
      if (v.dead) {
        if (isDeployFlag) continue;
        // B-2 Spirit Stealth Bomber stays locked in hangar until its faction reaches 25 kills!
        if (v.b2LockedUntilKills) {
          if (this.isB2UnlockedForTeam(v.team)) {
            v.b2LockedUntilKills = false;
            v.respawnTimer = 0;
          } else {
            continue;
          }
        }
        v.respawnTimer -= dt;
        if (v.respawnTimer <= 0) {
          // Check if faction can afford the vehicle replacement ticket cost & equipment/crew treasury cost
          const category = this.classifyVehicleKillCategory(v);
          const cost =
            v.ticketCost ||
            (category === 'PLANE' ? 30 : v.type === 'tank' ? 24 : category === 'TANK' ? 16 : 8);
          const moneyCost =
            v.factionMoneyCost ??
            (category === 'PLANE'
              ? v.aircraftRole === 'b2_spirit'
                ? VEHICLE_STATS.FACTION_COST_B2_SPIRIT || 2500
                : VEHICLE_STATS.FACTION_COST_PLANE || 1500
              : v.type === 'tank'
              ? VEHICLE_STATS.FACTION_COST_TANK || 1300
              : category === 'TANK'
              ? VEHICLE_STATS.FACTION_COST_APC || 800
              : v.type === 'humvee'
              ? VEHICLE_STATS.FACTION_COST_CAR || 350
              : 0);
          if (!v.replacementTicketPaid && this.canTeamAffordRespawn && !this.canTeamAffordRespawn(v.team, cost)) {
            v.respawnTimer = 2.0;
            continue;
          }
          if (moneyCost > 0 && !v.replacementFundsPaid) {
            if (this.getTeamFunds(v.team) < moneyCost) {
              // Allow slow emergency war-chest trickle so depleted teams wait much longer (+12s) for expensive replacements
              this.addTeamFunds(v.team, 140);
              v.respawnTimer = 6.0;
              continue;
            }
            this.addTeamFunds(v.team, -moneyCost);
            v.replacementFundsPaid = true;
          }
          v._killCredited = false;
          if (!v.replacementTicketPaid) {
            events.emit('vehicle:respawn', {
              vehicle: v,
              cost,
              moneyCost,
              category,
              stage: 'VEHICLE_RESPAWN'
            });
            if (this.onVehicleRespawn && !this.onVehicleRespawn._isEventsBridge) {
              this.onVehicleRespawn(v, cost, category, 'VEHICLE_RESPAWN', moneyCost);
            }
          }
          // Respawn UNOCCUPIED at its faction's Main Base Motor Pool, FOB Bike Pool, or Airfield Outer Apron!
          const safeRespawn = v.isAircraft
            ? v.spawnPos.clone()
            : this.world.findSafeVehicleSpawnPoint
            ? this.world.findSafeVehicleSpawnPoint(
                v.spawnPos.x,
                v.spawnPos.z,
                v.spawnYaw,
                v.hullHalfWidth || (v.type === 'bike' ? 0.5 : v.type === 'atv' ? 0.85 : 1.95),
                v.hullHalfLength || (v.type === 'bike' ? 1.05 : v.type === 'atv' ? 1.25 : 3.55),
                this.vehicles
              )
            : v.spawnPos;
          const respawnYaw =
            typeof safeRespawn.safeYaw === 'number' ? safeRespawn.safeYaw : v.spawnYaw;
          v.dead = false;
          v.isShotDown = false;
          v.isStalling = false;
          v.stallSinkVel = 0;
          v.throttle = 0;
          v.replacementTicketPaid = false;
          v.replacementFundsPaid = false;
          v.hp = v.maxHp;
          v.hullIntegrityPct = 100;
          v.armorZones = { front: 100, left: 100, right: 100, rear: 100 };
          v.eraBlocksIntact = v.maxEraBlocks || 0;
          v.subsystems = { tracks: 'OK', turret: 'OK', mainGun: 'OK', engine: 'OK', optics: 'OK' };
    v.fuelPct = 100;
          v.lastHitZone = 'FRONT';
          v.lastHitDesc = '';
          v.climbOffsetY = 0;
          v.armor = v.maxArmor || 0;
          v.driver = null;
          v.npcDriver = null;
          v.aiPilotActive = false;
          v.aiSortieLaunchDelay = v.isAircraft ? 3.0 : 0;
          v.activeWeaponSlot = 0;
          v.coaxHeat = 0;
          v.coaxOverheated = false;
          v.patrolIndex = 0;
          v.pos.copy(safeRespawn);
          v.yaw = respawnYaw;
          v.pitch = 0;
          v.roll = 0;
          v.turretYaw = respawnYaw;
          v.forwardSpeed = 0;
          v.barrelRecoil = 0;
          this.rearmVehicleOrdnance(v);
          if (Array.isArray(v.crewSeats)) v.crewSeats.fill(null);
          if (Array.isArray(v.aiPassengers)) v.aiPassengers.length = 0;
          v.mesh.position.copy(safeRespawn);
          v.mesh.rotation.set(0, respawnYaw, 0, 'YXZ');
          v.mesh.visible = true;
          if (v.flightFSM) {
            v.flightFSM.send(AIRCRAFT_FLIGHT_EVENTS.RESPAWN_RUNWAY);
          }
          if (v.occupancyFSM) {
            v.occupancyFSM.send(GROUND_VEHICLE_EVENTS.RESPAWN_READY);
          }
          v.cmFSM?.send(VEHICLE_CM_EVENTS.RESET);
          v.thermalFSM?.send(VEHICLE_THERMAL_EVENTS.RESET);
        }
        continue;
      }

      const playerTriggerHeld = Boolean(
        player &&
          v.driver === player &&
          (player.isFiring || player.keys?.['Space'] || player.keys?.['KeyF'])
      );
      if (playerTriggerHeld) {
        // Preserve sub-frame negative cooldown debt while trigger is held so Humvee HMG, Coax, AA & Rotary Cannons
        // fire at 100% exact mathematical RPM regardless of whether FPS is 20, 60, or 240!
        v.fireCooldown = Math.max(-0.18, (v.fireCooldown || 0) - dt);
        v.coaxCooldown = Math.max(-0.18, (v.coaxCooldown || 0) - dt);
      } else {
        if ((v.fireCooldown || 0) !== 0) v.fireCooldown = Math.max(0, (v.fireCooldown || 0) - dt);
        if ((v.coaxCooldown || 0) !== 0) v.coaxCooldown = Math.max(0, (v.coaxCooldown || 0) - dt);
      }
      if (v.flareCooldown > 0) v.flareCooldown = Math.max(0, v.flareCooldown - dt);
      if (v.flareActiveTimer > 0) v.flareActiveTimer = Math.max(0, v.flareActiveTimer - dt);
      if ((v.claimedByPlayerTimer || 0) > 0) {
        v.claimedByPlayerTimer = Math.max(0, v.claimedByPlayerTimer - dt);
        if (v.claimedByPlayerTimer <= 0) {
          v.claimedByPlayer = false;
        }
      }
      if (v.coaxHeat > 0) {
        v.coaxHeat = Math.max(0, v.coaxHeat - dt * (v.coaxOverheated ? 0.34 : 0.42));
        if (v.coaxOverheated && v.coaxHeat <= 0.15) {
          v.coaxOverheated = false;
        }
      }
      if (
        !v.cmFSM ||
        !v.thermalFSM ||
        (v.flareActiveTimer || 0) > 0 ||
        (v.flareCooldown || 0) > 0 ||
        (v.coaxHeat || 0) > 0 ||
        v.coaxOverheated ||
        v.cmState !== 'CM_READY' ||
        v.thermalState !== 'THERMAL_NORMAL'
      ) {
        syncVehicleSubsystemsFSM(v);
      }
      if (v.barrelRecoil > 0) {
        v.barrelRecoil = Math.max(0, v.barrelRecoil - dt * 1.8);
      }
      if (v.barrelGroup && v.type === 'tank') {
        v.barrelGroup.position.z = 1.35 - v.barrelRecoil * 0.55;
      }

      // HQ Runway Parked Pit-Stop + Low-Pass (< 45m AGL) + HQ Motor Pool + Friendly FOB Supply Station Rearm & Subsystem Repair!
      const isParkedHqPlane =
        v.isAircraft &&
        !v.isShotDown &&
        ((v.team !== 'RU' ? v.pos.x <= -2475 : v.pos.x >= 2475) && Math.abs(v.pos.z) <= 300);
      if (v.driver || v.npcDriver || v.aiPilotActive || isParkedHqPlane) {
        const gHere = this.world ? this.world.getGroundHeightAt(v.pos.x, v.pos.z) : 0;
        let inSupplyZone = false;
        let isRunwayParkedPitStop = false;
        let supplyLabel = '';
        let repairMult = 1.0;
        if (v.isAircraft) {
          const isUsPlane = v.team !== 'RU';
          const overFriendlyAirfield =
            (isUsPlane ? v.pos.x <= -2475 : v.pos.x >= 2475) && Math.abs(v.pos.z) <= 300;
          const hqBaseAir =
            v.team === 'RU'
              ? this.world?.spawns?.RU_BASE || { x: 1520, z: 0 }
              : this.world?.spawns?.US_BASE || { x: -1520, z: 0 };
          const overHqHelipad =
            Boolean(v.isHelicopter) &&
            Math.hypot(v.pos.x - hqBaseAir.x, v.pos.z - hqBaseAir.z) <= 155;
          let overFobHelipad = false;
          let fobPadId = '';
          if (v.isHelicopter && Array.isArray(this.world?.flags)) {
            for (let fi = 0; fi < this.world.flags.length; fi++) {
              const fl = this.world.flags[fi];
              if (fl && fl.owner === v.team && Math.hypot(v.pos.x - fl.pos.x, v.pos.z - fl.pos.z) <= 44) {
                overFobHelipad = true;
                fobPadId = fl.id;
                break;
              }
            }
          }
          const altAglHere = v.pos.y - gHere;
          if (overFriendlyAirfield && altAglHere <= 45.0 && !v.isShotDown) {
            inSupplyZone = true;
            isRunwayParkedPitStop = altAglHere <= 5.5 && Math.abs(v.forwardSpeed || 0) < 26.0;
            supplyLabel = isRunwayParkedPitStop
              ? 'HQ RUNWAY GROUND CREW PIT-STOP'
              : 'HQ RUNWAY LOW-PASS (<45M)';
            repairMult = isRunwayParkedPitStop ? 2.2 : 1.35;
          } else if ((overHqHelipad || overFobHelipad) && altAglHere <= 28.0 && !v.isShotDown) {
            inSupplyZone = true;
            isRunwayParkedPitStop = altAglHere <= 4.5 && Math.abs(v.forwardSpeed || 0) < 12.0;
            supplyLabel = overHqHelipad
              ? 'MAIN BASE HQ HELIPAD FARP'
              : `OBJ ${fobPadId} FORWARD HELIPAD FARP`;
            repairMult = isRunwayParkedPitStop ? 2.1 : 1.25;
          }
        } else {
          const hqBase =
            v.team === 'RU'
              ? this.world?.spawns?.RU_BASE || { x: 1520, z: 0 }
              : this.world?.spawns?.US_BASE || { x: -1520, z: 0 };
          if (Math.hypot(v.pos.x - hqBase.x, v.pos.z - hqBase.z) <= 145) {
            inSupplyZone = true;
            supplyLabel = 'HQ MOTOR POOL DEPOT';
            repairMult = 1.4;
          } else if (Array.isArray(this.world?.flags)) {
            for (let fi = 0; fi < this.world.flags.length; fi++) {
              const fl = this.world.flags[fi];
              const fobRearmRad = (fl?.radius || 34) + 10;
              if (fl && fl.owner === v.team && Math.hypot(v.pos.x - fl.pos.x, v.pos.z - fl.pos.z) <= fobRearmRad) {
                inSupplyZone = true;
                const hasEngStation = (fl.defenseStage || 0) >= 1;
                supplyLabel = hasEngStation
                  ? `OBJ ${fl.id} ENGINEER VEHICLE SUPPLY STATION`
                  : `OBJ ${fl.id} FORWARD BASE DEPOT`;
                repairMult = hasEngStation ? 1.65 : 1.15;
                break;
              }
            }
          }
          if (!inSupplyZone && Array.isArray(this.world?.ammoCrates)) {
            for (let ci = 0; ci < this.world.ammoCrates.length; ci++) {
              const crate = this.world.ammoCrates[ci];
              if (
                crate &&
                (!crate.team || crate.team === v.team) &&
                crate.pos &&
                Math.hypot(v.pos.x - crate.pos.x, v.pos.z - crate.pos.z) <= 16.0
              ) {
                inSupplyZone = true;
                supplyLabel = 'FIELD AMMO & VEHICLE LOGISTICS STASH [7]';
                repairMult = 0.85;
                break;
              }
            }
          }
        }
        v.inRearmZone = inSupplyZone;
        v.activeSupplyLabel = inSupplyZone ? supplyLabel : '';
        if (inSupplyZone) {
          const prevHp = v.hp;
          if (v.hp < v.maxHp) {
            v.hp = Math.min(v.maxHp, v.hp + 110 * repairMult * dt);
            v.hullIntegrityPct = Math.round((v.hp / Math.max(1, v.maxHp)) * 100);
          }

          // Progressive Modular Airframe Subsystem Repair & Part Replacement on HQ Runway!
          // - Parked / Taxiing on Runway (`isRunwayParkedPitStop`): Full Ground Crew replaces damaged Wings, Engines,
          //   Tail, Avionics/Radar & Cockpit Canopy at +26%/sec (~3.8s from 0% -> 100%)!
          // - Airborne Low-Pass (<45m): Light field patch at +7.5%/sec.
          let completedAirframeOverhaul = false;
          if (v.isAircraft && v.airframeParts) {
            const partKeys = ['avionics', 'cockpit', 'leftWing', 'rightWing', 'engines', 'tail'];
            let hadDamagedPart = false;
            let allRestoredNow = true;
            const partRate = isRunwayParkedPitStop ? 26.0 : 7.5;
            for (let pkIdx = 0; pkIdx < partKeys.length; pkIdx++) {
              const pk = partKeys[pkIdx];
              const curPct = v.airframeParts[pk] ?? 100;
              if (curPct < 99.9) {
                if (curPct < 88) v._hadSignificantPartDmg = true;
                hadDamagedPart = true;
                const nextPct = Math.min(100, curPct + partRate * dt);
                v.airframeParts[pk] = nextPct;
                if (nextPct < 99.9) allRestoredNow = false;
              }
            }
            if (isRunwayParkedPitStop) {
              v.sensorGlitchTimer = 0;
              v.opticsGlitchTimer = 0;
            }
            if (hadDamagedPart && allRestoredNow && v._hadSignificantPartDmg) {
              v._hadSignificantPartDmg = false;
              completedAirframeOverhaul = true;
            }
          } else if (!v.isAircraft) {
            if (v.armorZones) {
              const zStep = 18.0 * repairMult * dt;
              v.armorZones.front = Math.min(100, (v.armorZones.front ?? 100) + zStep);
              v.armorZones.left = Math.min(100, (v.armorZones.left ?? 100) + zStep);
              v.armorZones.right = Math.min(100, (v.armorZones.right ?? 100) + zStep);
              v.armorZones.rear = Math.min(100, (v.armorZones.rear ?? 100) + zStep);
            }
            if (v.subsystems && v.hullIntegrityPct >= 75) {
              v.subsystems.tracks = 'OK';
              v.subsystems.turret = 'OK';
              v.subsystems.engine = 'OK';
              v.subsystems.optics = 'OK';
            }
          }

          v._rearmTick = (v._rearmTick || 0) + dt * repairMult;
          if (v._rearmTick >= 1.1 || completedAirframeOverhaul) {
            if (v._rearmTick >= 1.1) v._rearmTick = 0;
            const didRearm = this.rearmVehicleOrdnance(v);
            if (
              (completedAirframeOverhaul || didRearm || (prevHp < v.maxHp * 0.95 && v.hp >= v.maxHp)) &&
              v.driver?.onAwardXp
            ) {
              const nowMs = performance.now();
              if (completedAirframeOverhaul || nowMs - (v._lastRearmBannerMs || 0) > 6500) {
                v._lastRearmBannerMs = nowMs;
                v.driver.onAwardXp(
                  20,
                  completedAirframeOverhaul
                    ? `🛠️✈️ ${supplyLabel}: ALL DAMAGED AIRFRAME PARTS REPLACED & 100% ORDNANCE REARMED!`
                    : `🛠️⛽ ${supplyLabel}: 100% ORDNANCE REARMED & HULL REPAIRED!`
                );
              }
            }
          }
        } else {
          v._rearmTick = 0;
        }
      }

      // ─── 6×6 TROOP TRANSPORT & MOBILE LOGISTICS TRUCK CONVOY + RESUPPLY AURA ─────────
      // 1) Opening-Round AI Squad Convoy: friendly infantry bots board NPC-driven or human-driven 6×6 Troop Trucks
      //    at HQ/rear (`> 75m` from uncaptured objectives) and automatically disembark on foot when arriving within
      //    `48m` of a neutral/contested/enemy Objective Flag!
      // 2) Mobile Logistics Resupply Aura (`<= 14m`): refills nearby friendly soldiers' loose ammo & field dressings!
      if (v.type === 'truck_transport' && !v.dead) {
        if (!Array.isArray(v.aiPassengers)) v.aiPassengers = [];
        for (let pi = v.aiPassengers.length - 1; pi >= 0; pi--) {
          const pax = v.aiPassengers[pi];
          if (!pax || pax.dead || pax.downed || pax.ridingVehicle !== v) {
            if (pax && pax.ridingVehicle === v) pax.ridingVehicle = null;
            v.aiPassengers.splice(pi, 1);
          } else {
            pax.pos.copy(v.pos);
            if (pax.mesh) pax.mesh.visible = false;
          }
        }

        if ((v.npcDriver || v.driver) && botManager && Array.isArray(botManager.bots)) {
          const isPlayerDriven = Boolean(v.driver && !v.npcDriver);
          let nearAssaultFlag = null;
          if (Array.isArray(this.world?.flags)) {
            for (let fi = 0; fi < this.world.flags.length; fi++) {
              const fl = this.world.flags[fi];
              if (fl && (fl.owner !== v.team || fl.contested)) {
                const dFl = Math.hypot(v.pos.x - fl.pos.x, v.pos.z - fl.pos.z);
                if (dFl <= 68) {
                  nearAssaultFlag = fl;
                  break;
                }
              }
            }
          }

          // Track carry duration & check if hostile combatants are close enough that carried troops should dismount & fight
          if (v.aiPassengers.length > 0) {
            v._truckCarryTimer = (v._truckCarryTimer || 0) + dt;
            if (isPlayerDriven && nearAssaultFlag && Math.abs(v.forwardSpeed || 0) < 2.2) {
              v._playerStopDropTimer = (v._playerStopDropTimer || 0) + dt;
            } else {
              v._playerStopDropTimer = 0;
            }
          } else {
            v._truckCarryTimer = 0;
            v._playerStopDropTimer = 0;
          }

          let nearEnemyThreat = false;
          if (!isPlayerDriven && v.aiPassengers.length > 0) {
            if (player && !player.dead && !player.downed && player.team !== v.team) {
              if (player.pos.distanceToSquared(v.pos) <= 62 * 62) nearEnemyThreat = true;
            }
            if (!nearEnemyThreat) {
              for (let bi = 0; bi < botManager.bots.length; bi++) {
                const eb = botManager.bots[bi];
                if (!eb || eb.dead || eb.downed || eb.team === v.team || eb.ridingVehicle) continue;
                if (eb.pos.distanceToSquared(v.pos) <= 62 * 62) {
                  nearEnemyThreat = true;
                  break;
                }
              }
            }
          }

          const stalledWithSquad =
            !isPlayerDriven &&
            v.aiPassengers.length > 0 &&
            (v._truckCarryTimer || 0) > 18.0 &&
            Math.abs(v.forwardSpeed || 0) < 4.0 &&
            Math.abs(v.pos.x) < 1120;

          const shouldAutoUnload =
            v.aiPassengers.length > 0 &&
            (v.hp < v.maxHp * 0.45 ||
              (!isPlayerDriven && (nearAssaultFlag || nearEnemyThreat || stalledWithSquad)) ||
              (isPlayerDriven && nearAssaultFlag && (v._playerStopDropTimer || 0) >= 1.1));

          // Auto-disembark AI infantry squad when reaching the objective zone, encountering enemies, taking heavy damage, or player stops at objective!
          if (shouldAutoUnload) {
            const droppedCount = this.unloadVehiclePassengers(v, nearAssaultFlag);
            if (!isPlayerDriven) {
              v._aiGoalTimer = 0; // Immediately pick next logistics/reinforcement loop after dropping troops
            } else if (droppedCount > 0 && v.driver?.onAwardXp) {
              v.driver.onAwardXp(
                25,
                `🚚 ${droppedCount} SOLDIERS DISEMBARKED TO ASSAULT ${nearAssaultFlag ? `OBJ ${nearAssaultFlag.id}` : 'THE FRONT'}! ([G] MANUAL DEPLOY/BOARD)`
              );
            }
          } else {
            v._convoyDropCooldown = Math.max(0, (v._convoyDropCooldown || 0) - dt);
            const maxTruckPax = 9;
            if (
              v._convoyDropCooldown <= 0 &&
              !nearAssaultFlag &&
              v.aiPassengers.length < maxTruckPax &&
              Math.abs(v.forwardSpeed || 0) < 16.0
            ) {
              v._truckBoardTimer = (v._truckBoardTimer || 0) - dt;
              if (v._truckBoardTimer <= 0) {
                v._truckBoardTimer = 0.55;
                for (let bi = 0; bi < botManager.bots.length && v.aiPassengers.length < maxTruckPax; bi++) {
                  const b = botManager.bots[bi];
                  if (
                    !b ||
                    b.dead ||
                    b.downed ||
                    b.drivingVehicle ||
                    b.ridingVehicle ||
                    b.team !== v.team ||
                    b.rescueTarget ||
                    b.role === 'PILOT' ||
                    b.squad === 'BRAVO' ||
                    b.squad === 'FALCON'
                  ) {
                    continue;
                  }
                  if (b.pos.distanceToSquared(v.pos) <= 28 * 28) {
                    b.ridingVehicle = v;
                    if (b.mesh) b.mesh.visible = false;
                    v.aiPassengers.push(b);
                  }
                }
              }
            }
          }
        }

        // Mobile Squad Logistics Resupply Aura (`<= 14m` around any friendly 6×6 Troop & Supply Truck)
        v._logiSupplyTimer = (v._logiSupplyTimer || 0) + dt;
        if (v._logiSupplyTimer >= 3.5) {
          v._logiSupplyTimer = 0;
          if (
            player &&
            !player.dead &&
            !player.downed &&
            player.team === v.team &&
            !player.activeVehicle &&
            player.pos.distanceToSquared(v.pos) <= 14 * 14
          ) {
            let resuppliedPlayer = false;
            const prim = player.slots?.[0];
            if (prim && prim.def && prim.def.clipSize > 1) {
              const maxLoose = prim.maxLooseAmmo || 120;
              if ((prim.looseAmmo || 0) < maxLoose) {
                prim.looseAmmo = Math.min(maxLoose, (prim.looseAmmo || 0) + 30);
                resuppliedPlayer = true;
              }
            }
            const maxBand = player.role === 'medic' ? 9 : 3;
            if ((player.bandages || 0) < maxBand) {
              player.bandages = Math.min(maxBand, (player.bandages || 0) + 1);
              resuppliedPlayer = true;
            }
            if (resuppliedPlayer && player.onAwardXp) {
              const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
              if (nowMs - (v._lastLogiToastMs || 0) > 10000) {
                v._lastLogiToastMs = nowMs;
                player.onAwardXp(10, '🚚📦 6×6 LOGISTICS TRUCK RESUPPLIED AMMO & FIELD DRESSINGS!');
              }
            }
          }
        }
        syncVehicleOccupantMeshes(v, player);
      }

      // Multi-Crew AI Squadmate Passenger Boarding when Player drives a multi-seat ground vehicle
      if (
        !v.isAircraft &&
        !v.isEmplacement &&
        player &&
        v.driver === player &&
        botManager &&
        Array.isArray(botManager.bots)
      ) {
        if (!Array.isArray(v.aiPassengers)) v.aiPassengers = [];
        for (let pi = v.aiPassengers.length - 1; pi >= 0; pi--) {
          const pax = v.aiPassengers[pi];
          if (!pax || pax.dead || pax.downed || pax.ridingVehicle !== v) {
            if (pax && pax.ridingVehicle === v) pax.ridingVehicle = null;
            v.aiPassengers.splice(pi, 1);
          } else {
            pax.pos.copy(v.pos);
            if (pax.mesh) pax.mesh.visible = false;
          }
        }
        const maxAiPax = Math.max(0, (v.seatNames ? v.seatNames.length : 1) - 1);
        if (v.aiPassengers.length < maxAiPax && Math.abs(v.forwardSpeed || 0) < 11.0) {
          v._paxScanTimer = (v._paxScanTimer || 0) - dt;
          if (v._paxScanTimer <= 0) {
            v._paxScanTimer = 0.75;
            for (let bi = 0; bi < botManager.bots.length && v.aiPassengers.length < maxAiPax; bi++) {
              const b = botManager.bots[bi];
              if (
                !b ||
                b.dead ||
                b.downed ||
                b.drivingVehicle ||
                b.ridingVehicle ||
                b.team !== player.team ||
                (v.type !== 'tank' && b.squad !== player.squad) ||
                b.rescueTarget ||
                b.role === 'PILOT'
              ) {
                continue;
              }
              if (b.pos.distanceToSquared(v.pos) <= (v.type === 'tank' ? 14.0 * 14.0 : 10.5 * 10.5)) {
                b.ridingVehicle = v;
                if (b.mesh) b.mesh.visible = false;
                v.aiPassengers.push(b);
              }
            }
          }
        }

        // Independent AI Roof .50 Cal CROWS / 12.7mm Kord RWS Gunner on Player Tanks:
        // Whenever an AI teammate rides in the player's tank (and the player isn't personally in [F3] or manually
        // firing the Roof RWS), the AI gunner independently scans 360° × -28°..+78° and engages enemy infantry,
        // helicopters, and light vehicles in ANY direction simultaneously while the player fires the 120mm cannon!
        if (
          v.type === 'tank' &&
          v.aiPassengers.length > 0 &&
          player.vehicleSeatIndex !== 2 &&
          (player.activeVehicleSeatIdx ?? 0) !== 2 &&
          (v.activeWeaponSlot || 0) !== 2 &&
          !v._playerFiringRoofRws
        ) {
          v._aiRwsCooldown = Math.max(0, (v._aiRwsCooldown || 0) - dt);
          const gunnerBot = v.aiPassengers[0];
          const maxRwsRange = 165;
          const maxRwsRangeSq = maxRwsRange * maxRwsRange;
          let bestTargetPos = null;
          let bestTargetBot = null;
          let bestTargetVeh = null;
          let bestScore = -Infinity;

          // Scan hostile infantry bots (prioritize close flankers & AT threats)
          for (let bi = 0; bi < botManager.bots.length; bi++) {
            const eb = botManager.bots[bi];
            if (!eb || eb.dead || eb.downed || eb.team === v.team || eb.ridingVehicle) continue;
            const dSq = eb.pos.distanceToSquared(v.pos);
            if (dSq > maxRwsRangeSq || dSq < 4) continue;
            const d = Math.sqrt(dSq);
            const score = (maxRwsRange - d) + (eb.hasRpg ? 35 : 0);
            if (score > bestScore) {
              bestScore = score;
              bestTargetBot = eb;
              bestTargetVeh = null;
              bestTargetPos = eb.pos;
            }
          }

          // Also scan hostile low-altitude helicopters / light vehicles
          for (let vi2 = 0; vi2 < this.vehicles.length; vi2++) {
            const ev = this.vehicles[vi2];
            if (!ev || ev.dead || ev.team === v.team || ev.type === 'tank') continue;
            const dSq = ev.pos.distanceToSquared(v.pos);
            if (dSq > maxRwsRangeSq || dSq < 16) continue;
            const d = Math.sqrt(dSq);
            const score = (maxRwsRange - d) + (ev.isHelicopter ? 42 : 12);
            if (score > bestScore) {
              bestScore = score;
              bestTargetVeh = ev;
              bestTargetBot = null;
              bestTargetPos = ev.pos;
            }
          }

          if (bestTargetPos) {
            v._aiRoofGunnerActive = true;
            const rwsOriginY = v.pos.y + 2.95;
            const targetAimY = bestTargetPos.y + (bestTargetVeh ? 1.5 : 1.15);
            const dxT = bestTargetPos.x - v.pos.x;
            const dyT = targetAimY - rwsOriginY;
            const dzT = bestTargetPos.z - v.pos.z;
            const horizD = Math.max(0.5, Math.hypot(dxT, dzT));
            const desiredYaw = Math.atan2(-dxT, -dzT);
            const desiredPitch = THREE.MathUtils.clamp(
              Math.atan2(dyT, horizD),
              PITCH_LIMITS_TANK_ROOF_HMG.min,
              PITCH_LIMITS_TANK_ROOF_HMG.max
            );

            if (typeof v.roofRwsYaw !== 'number') v.roofRwsYaw = v.turretYaw || 0;
            let yawDiff = desiredYaw - v.roofRwsYaw;
            while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
            while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
            v.roofRwsYaw += THREE.MathUtils.clamp(yawDiff, -3.8 * dt, 3.8 * dt);
            v.roofRwsPitch = THREE.MathUtils.lerp(
              typeof v.roofRwsPitch === 'number' ? v.roofRwsPitch : 0,
              desiredPitch,
              Math.min(1, dt * 7.5)
            );

            if (Math.abs(yawDiff) < 0.22 && v._aiRwsCooldown <= 0) {
              v._aiRwsCooldown = 0.16;
              const rwsOrigin = tmpVec3(
                v.pos.x - Math.sin(v.roofRwsYaw) * 1.05,
                rwsOriginY,
                v.pos.z - Math.cos(v.roofRwsYaw) * 1.05
              ).clone();
              const hitPt = new THREE.Vector3(bestTargetPos.x, targetAimY, bestTargetPos.z);
              if (typeof botManager.spawnTracer === 'function') {
                botManager.spawnTracer(
                  rwsOrigin,
                  hitPt,
                  v.team === 'US' ? 0xffeaa7 : 0xff7675
                );
              }
              sound.playGunshot?.('hmg', 0.25);
              const rwsWeapon = v.team === 'RU' ? '12.7MM KORD ROOF RWS (AI)' : '.50 CAL CROWS RWS (AI)';
              const gunnerCallsign = gunnerBot?.name || 'ROOF GUNNER';
              if (bestTargetBot && typeof botManager.damageBot === 'function') {
                botManager.damageBot(
                  bestTargetBot,
                  46,
                  gunnerCallsign,
                  v.team,
                  rwsWeapon,
                  false,
                  player ? player.onKillEvent : null,
                  null
                );
              } else if (bestTargetVeh && typeof this.damageVehicle === 'function') {
                this.damageVehicle(bestTargetVeh, 26, gunnerCallsign, v.team, rwsWeapon, player);
              }
            }
          } else {
            v._aiRoofGunnerActive = false;
          }
        } else {
          v._aiRoofGunnerActive = false;
        }
      }

      // Dedicated 3D Flight & AI Dogfight / CAS Loop for Combat Aircraft
      if (v.isAircraft) {
        const prevX = v.pos.x;
        const prevY = v.pos.y;
        const prevZ = v.pos.z;
        const prevYaw = v.yaw || 0;
        if (Array.isArray(v.mesh?.userData?.cockpitCanopyParts)) {
          const hide1P = Boolean(
            player &&
              player.activeVehicle === v &&
              !player.dead &&
              (player.vehicleCameraMode === 'COCKPIT_1P' ||
                (!player.vehicleCameraMode && !player.thirdPersonVehicle))
          );
          const wantVis = !hide1P;
          for (let ci = 0; ci < v.mesh.userData.cockpitCanopyParts.length; ci++) {
            const part = v.mesh.userData.cockpitCanopyParts[ci];
            if (part && part.visible !== wantVis) {
              part.visible = wantVis;
            }
          }
        }
        this.updateAircraftAiAndPhysics(v, dt, player, botManager, onDeployMenu);
        if (v.isHelicopter) {
          // AI-piloted Transport Helicopters board up to 6 friendly AI soldiers near HQ/friendly zones
          // and insert them near contested/enemy objective flags so overhead choppers carry visible troops!
          if (
            v.aircraftRole === 'heli_transport' &&
            v.aiPilotActive &&
            !v.driver &&
            !v.remoteDriverId &&
            botManager &&
            Array.isArray(botManager.bots)
          ) {
            if (!Array.isArray(v.aiPassengers)) v.aiPassengers = [];
            for (let pi = v.aiPassengers.length - 1; pi >= 0; pi--) {
              const pax = v.aiPassengers[pi];
              if (!pax || pax.dead || pax.downed || pax.ridingVehicle !== v) {
                if (pax && pax.ridingVehicle === v) pax.ridingVehicle = null;
                v.aiPassengers.splice(pi, 1);
              } else {
                pax.pos.copy(v.pos);
                if (pax.mesh) pax.mesh.visible = false;
              }
            }
            v._aiHeliDropCooldown = Math.max(0, (v._aiHeliDropCooldown || 0) - dt);
            v._aiDoorGunCd = Math.max(0, (v._aiDoorGunCd || 0) - dt);
            let dropFlag = null;
            let approachFlag = null;
            if (v.aiPassengers.length > 0 && v._aiHeliDropCooldown <= 0 && Array.isArray(this.world?.flags)) {
              for (let fi = 0; fi < this.world.flags.length; fi++) {
                const fl = this.world.flags[fi];
                if (fl && (fl.owner !== v.team || fl.contested)) {
                  const dFl = Math.hypot(v.pos.x - fl.pos.x, v.pos.z - fl.pos.z);
                  if (dFl <= 115 && !approachFlag) approachFlag = fl;
                  if (dFl <= 78) {
                    dropFlag = fl;
                    break;
                  }
                }
              }
            }
            // Pillar 3.2 — Door-Gunner M134 Minigun Suppression during Hot-LZ Final Approach!
            if (approachFlag && v._aiDoorGunCd <= 0) {
              v._aiDoorGunCd = 0.28;
              let lzEnemy = null;
              let bestLzDistSq = 120 * 120;
              for (let bi = 0; bi < botManager.bots.length; bi++) {
                const eb = botManager.bots[bi];
                if (!eb || eb.dead || eb.downed || eb.team === v.team || eb.ridingVehicle) continue;
                const dSq = eb.pos.distanceToSquared(approachFlag.pos);
                if (dSq < bestLzDistSq) {
                  bestLzDistSq = dSq;
                  lzEnemy = eb;
                }
              }
              if (lzEnemy) {
                if (typeof botManager.spawnTracer === 'function') {
                  botManager.spawnTracer(
                    v.pos.clone().add(new THREE.Vector3(0, -1.0, 0)),
                    lzEnemy.pos.clone().add(new THREE.Vector3(0, 1.0, 0)),
                    0xffeaa7
                  );
                }
                if (typeof botManager.damageBot === 'function') {
                  botManager.damageBot(
                    lzEnemy,
                    22,
                    `VALKYRIE DOOR GUNNER`,
                    v.team,
                    'M134 DOOR MINIGUN',
                    false,
                    player ? player.onKillEvent : null,
                    null
                  );
                }
              }
            }
            if (dropFlag && v.aiPassengers.length > 0) {
              // Authentic visible airborne parachute insertion from the helicopter's actual altitude!
              // Troops NEVER magically teleport onto the ground around a captured FOB — players see them
              // descending under 3D canopies from the heli and can engage both the heli and paratroopers!
              const droppedCnt = v.aiPassengers.length;
              const dropBaseY = Math.max((this.world ? this.world.getGroundHeightAt(v.pos.x, v.pos.z) : 0) + 16, v.pos.y - 2.0);
              for (let pi = 0; pi < droppedCnt; pi++) {
                const pax = v.aiPassengers[pi];
                if (!pax) continue;
                pax.ridingVehicle = null;
                const ang = (pi / Math.max(1, droppedCnt)) * Math.PI * 2;
                const rawX = v.pos.x + Math.cos(ang) * 4.5;
                const rawZ = v.pos.z + Math.sin(ang) * 4.5;
                pax.pos.set(rawX, dropBaseY + (pi % 3) * 1.4, rawZ);
                pax.velX = Math.cos(ang) * 2.2;
                pax.velZ = Math.sin(ang) * 2.2;
                pax.velY = -4.2;
                pax.parachuting = true;
                pax.targetFlag = dropFlag;
                if (pax.mesh) {
                  pax.mesh._culledOffFrustum = false;
                  pax.mesh.position.copy(pax.pos);
                  pax.mesh.visible = true;
                }
              }
              if (this.world?.spawnDebris) {
                this.world.spawnDebris(tmpVec3(v.pos.x, v.pos.y - 1.5, v.pos.z), COLOR_SMOKE_WHITE, 8);
              }
              if (player && typeof window !== 'undefined' && window.game?.ui?.pushSquadRadio) {
                if (v.team === player.team) {
                  window.game.ui.pushSquadRadio(
                    'VALKYRIE-1',
                    `Airborne drop complete — ${droppedCnt} paratroopers descending onto Obj ${dropFlag.id}!`,
                    `heli_drop_${dropFlag.id}`,
                    false
                  );
                } else if (dropFlag.owner === player.team) {
                  window.game.ui.pushSquadRadio(
                    'AIR WATCH',
                    `⚠️ ENEMY TRANSPORT HELI DROPPING ${droppedCnt} PARATROOPERS OVER OBJ ${dropFlag.id} — WATCH THE SKIES!`,
                    `enemy_heli_drop_${dropFlag.id}`,
                    true
                  );
                }
              }
              v.aiPassengers.length = 0;
              v._aiHeliDropCooldown = 38.0;
            } else if (v.aiPassengers.length < 6 && v._aiHeliDropCooldown <= 0) {
              v._aiHeliBoardScan = (v._aiHeliBoardScan || 0) - dt;
              if (v._aiHeliBoardScan <= 0) {
                v._aiHeliBoardScan = 1.5;
                // Only embark fresh troops when near own Main Base or an uncontested friendly FOB at low altitude!
                const heliGroundY = this.world ? this.world.getGroundHeightAt(v.pos.x, v.pos.z) : 0;
                const heliAgl = (v.pos.y || 0) - heliGroundY;
                const ownBase =
                  v.team === 'RU'
                    ? this.world?.spawns?.RU_BASE || { x: 1520, z: 0 }
                    : this.world?.spawns?.US_BASE || { x: -1520, z: 0 };
                const nearOwnBase = Math.hypot(v.pos.x - ownBase.x, v.pos.z - ownBase.z) <= 260;
                const nearFriendlyFob = Boolean(
                  Array.isArray(this.world?.flags) &&
                    this.world.flags.some(
                      (fl) =>
                        fl &&
                        fl.owner === v.team &&
                        !fl.contested &&
                        Math.hypot(v.pos.x - fl.pos.x, v.pos.z - fl.pos.z) <= 75
                    )
                );
                if (heliAgl <= 42 && (nearOwnBase || nearFriendlyFob)) {
                  for (let bi = 0; bi < botManager.bots.length && v.aiPassengers.length < 6; bi++) {
                    const b = botManager.bots[bi];
                    if (
                      !b ||
                      b.dead ||
                      b.downed ||
                      b.drivingVehicle ||
                      b.ridingVehicle ||
                      b.parachuting ||
                      b.team !== v.team ||
                      b.rescueTarget ||
                      b.role === 'PILOT' ||
                      b.squad === 'FALCON'
                    ) {
                      continue;
                    }
                    const dxH = b.pos.x - v.pos.x;
                    const dzH = b.pos.z - v.pos.z;
                    if (dxH * dxH + dzH * dzH <= 42 * 42) {
                      b.ridingVehicle = v;
                      if (b.mesh) b.mesh.visible = false;
                      v.aiPassengers.push(b);
                    }
                  }
                }
              }
            }
          }
          syncVehicleOccupantMeshes(v, player);
        }
        // Track true 3D Doppler World Velocity + Curvilinear Turn-Rate / Acceleration (CTRA Kalman State)
        // so the Fire-Control Lead Computer accurately leads circling B-2s, orbiting AC-130s & banked turns!
        if (dt > 0.001) {
          const instVx = (v.pos.x - prevX) / dt;
          const instVy = (v.pos.y - prevY) / dt;
          const instVz = (v.pos.z - prevZ) / dt;
          const instSpdTotal = Math.hypot(instVx, instVy, instVz);
          let dYaw = (v.yaw || 0) - prevYaw;
          while (dYaw > Math.PI) dYaw -= Math.PI * 2;
          while (dYaw < -Math.PI) dYaw += Math.PI * 2;
          if (instSpdTotal < 420) {
            const instYawRate = THREE.MathUtils.clamp(dYaw / dt, -2.6, 2.6);
            v.trackedYawRate = THREE.MathUtils.lerp(
              v.trackedYawRate || 0,
              instYawRate,
              Math.min(1, dt * 9)
            );
            const curInstSpdH = Math.hypot(instVx, instVz);
            const instTangAccel = THREE.MathUtils.clamp(
              (curInstSpdH - (v._prevInstSpdH ?? curInstSpdH)) / dt,
              -24,
              24
            );
            const instVertAccel = THREE.MathUtils.clamp(
              (instVy - (v._prevInstVy ?? instVy)) / dt,
              -28,
              28
            );
            v._prevInstSpdH = curInstSpdH;
            v._prevInstVy = instVy;
            if (!v.trackedWorldVel) {
              v.trackedWorldVel = new THREE.Vector3(instVx, instVy, instVz);
              v.trackedTangentialAccel = 0;
              v.trackedVertAccel = 0;
            } else {
              const alpha = Math.min(1, dt * 14);
              v.trackedWorldVel.x += (instVx - v.trackedWorldVel.x) * alpha;
              v.trackedWorldVel.y += (instVy - v.trackedWorldVel.y) * alpha;
              v.trackedWorldVel.z += (instVz - v.trackedWorldVel.z) * alpha;
              const accAlpha = Math.min(1, dt * 6);
              v.trackedTangentialAccel = THREE.MathUtils.lerp(
                v.trackedTangentialAccel || 0,
                instTangAccel,
                accAlpha
              );
              v.trackedVertAccel = THREE.MathUtils.lerp(
                v.trackedVertAccel || 0,
                instVertAccel,
                accAlpha
              );
            }
          }
        }
        continue;
      }

      // Sync unoccupied FOB Motorpool Bikes/ATVs & FOB Emplacements to the FOB's current faction owner!
      if (!v.driver && !v.npcDriver && !v.isAircraft && this.world?.flags) {
        if (v.fobFlagId) {
          const flagsArr = this.world.flags;
          for (let fi = 0; fi < flagsArr.length; fi++) {
            if (flagsArr[fi].id === v.fobFlagId) {
              v.team = flagsArr[fi].owner || 'NEUTRAL';
              break;
            }
          }
        } else if (v.isEmplacement || v.isWarehouseBike || v.type === 'bike' || v.type === 'atv') {
          for (let fi = 0; fi < this.world.flags.length; fi++) {
            const fl = this.world.flags[fi];
            const dxF = v.pos.x - fl.pos.x;
            const dzF = v.pos.z - fl.pos.z;
            if (dxF * dxF + dzF * dzF <= 58 * 58) {
              v.team = fl.owner || 'NEUTRAL';
              break;
            }
          }
        }
      }

      // Distance-based 3D Render Culling for unoccupied Motorcycle Warehouse bikes (>220m away)
      if (v.isWarehouseBike && !v.driver && !v.npcDriver && Math.abs(v.forwardSpeed || 0) < 0.05) {
        if (player) {
          const withinWarehouseRender = player.pos.distanceToSquared(v.pos) <= 220 * 220;
          if (v.mesh.visible !== withinWarehouseRender) {
            v.mesh.visible = withinWarehouseRender;
          }
          if (!withinWarehouseRender) {
            continue;
          }
        }
      } else if (!v.dead && !v.mesh.visible) {
        v.mesh.visible = true;
      }

      // Self-healing building footprint guard: ONLY eject if trapped inside a multi-block tall solid wall (>1 block high)
      if (
        (v.driver || v.npcDriver || Math.abs(v.forwardSpeed || 0) > 0.05) &&
        !v.isWarehouseBike &&
        this.world.isInsideBuildingOrContainer &&
        this.world.isInsideBuildingOrContainer(v.pos.x, v.pos.z, 0.25)
      ) {
        const gCenter = this.world.worldToGrid(
          v.pos.x,
          this.world.getGroundHeightAt(v.pos.x, v.pos.z) + 0.5,
          v.pos.z,
          _vehTmpGrid
        );
        const vUp1 = this.world.voxels.get(this.world.key(gCenter.gx, gCenter.gy + 1, gCenter.gz));
        const vUp2 = this.world.voxels.get(this.world.key(gCenter.gx, gCenter.gy + 2, gCenter.gz));
        if ((vUp1 && !vUp1.isProp) || (vUp2 && !vUp2.isProp)) {
          const ejected = this.world.pushOutOfBuildingFootprint(
            v.pos.x,
            v.pos.z,
            (v.hullHalfWidth || 1.95) + 0.85
          );
          v.pos.x = ejected.x;
          v.pos.z = ejected.z;
          v.pos.y = this.world.getGroundHeightAt(v.pos.x, v.pos.z);
          v.mesh.position.copy(v.pos);
        }
      }

      // Sync Hull Integrity Percentage & Progressive Engine Smoke / Fire Embers at Low Hull Integrity
      v.hullIntegrityPct = Math.max(
        0,
        Math.min(100, Math.round((v.hp / Math.max(1, v.maxHp)) * 100))
      );
      if (
        (v.type === 'tank' || v.type === 'apc' || v.type === 'aa') &&
        v.hullIntegrityPct < 65 &&
        this.world?.spawnDebris
      ) {
        v._hullDamageSmokeTimer = (v._hullDamageSmokeTimer || 0) - dt;
        const isCriticalHull = v.hullIntegrityPct < 35;
        if (v._hullDamageSmokeTimer <= 0) {
          v._hullDamageSmokeTimer = isCriticalHull ? 0.14 : 0.28;
          const deckX = v.pos.x + Math.sin(v.yaw) * 2.1 + (Math.random() - 0.5) * 0.6;
          const deckZ = v.pos.z + Math.cos(v.yaw) * 2.1 + (Math.random() - 0.5) * 0.6;
          const smokeCol = isCriticalHull
            ? Math.random() < 0.45
              ? COLOR_SMOKE_RED
              : COLOR_SMOKE_DARK
            : COLOR_SMOKE_GREY;
          this.world.spawnDebris(
            tmpVec3(deckX, v.pos.y + 1.45, deckZ),
            smokeCol,
            isCriticalHull ? 3 : 1
          );
        }
      }

      // Clear invalid NPC driver if that NPC died or was downed
      if (v.npcDriver && (v.npcDriver.dead || v.npcDriver.downed || v.driver || v.remoteDriverId)) {
        v.npcDriver.drivingVehicle = null;
        v.npcDriver = null;
      }
      const curThirdPerson = Boolean(v.driver?.thirdPersonVehicle);
      if (
        !v.occupancyFSM ||
        v._lastSyncDead !== v.dead ||
        v._lastSyncDriver !== v.driver ||
        v._lastSyncNpcDriver !== v.npcDriver ||
        v._lastSyncThirdPerson !== curThirdPerson
      ) {
        syncGroundVehicleFSM(v);
        v._lastSyncDead = v.dead;
        v._lastSyncDriver = v.driver;
        v._lastSyncNpcDriver = v.npcDriver;
        v._lastSyncThirdPerson = curThirdPerson;
      }

      // =====================================================================
      // TACTICAL GROUND RIDE / CHAUFFEUR DISPATCH (UNBOARDED PICKUP & RTB)
      // =====================================================================
      if (!v.driver && !v.remoteDriverId && v.rideTask && v.rideTask.active && !v.isAircraft) {
        this.stepAiGroundRide(v, dt, player);
      } else if (!v.driver && !v.remoteDriverId && v.npcDriver && !v.isEmplacement) {
        const drv = v.npcDriver;
        const vIdx = v.fleetIndex ?? Math.max(0, this.vehicles.indexOf(v));
        const vAngle = vIdx * 1.38 + (v.team === 'US' ? 0.35 : -0.35);
        const spacingMode =
          drv.spacingMode ||
          (botManager && botManager.teamSpacingMode && botManager.teamSpacingMode[v.team]) ||
          'FAN_OUT';
        const isStayClose = spacingMode === 'STAY_CLOSE';
        const standoffRadius = isStayClose
          ? v.type === 'tank'
            ? VEHICLE_STATS.STANDOFF_CLOSE_TANK
            : v.type === 'apc'
            ? VEHICLE_STATS.STANDOFF_CLOSE_APC
            : VEHICLE_STATS.STANDOFF_CLOSE_HUMVEE
          : v.type === 'tank'
          ? VEHICLE_STATS.STANDOFF_FAN_TANK
          : v.type === 'apc'
          ? VEHICLE_STATS.STANDOFF_FAN_APC
          : VEHICLE_STATS.STANDOFF_FAN_HUMVEE;

        // Dynamic Multi-Objective Tactical Goal Selection (replaces 2-point ping-pong patrolling!)
        const pickDynamicTacticalGoal = () => {
          const flags = this.world && Array.isArray(this.world.flags) ? this.world.flags : [];
          let chosenX = 0;
          let chosenZ = 0;
          let foundFlag = false;

          if (flags.length > 0) {
            let bestScore = -Infinity;
            let bestFlag = null;
            for (let fi = 0; fi < flags.length; fi++) {
              const fl = flags[fi];
              if (!fl || !fl.pos) continue;
              const dToFlag = Math.hypot(fl.pos.x - v.pos.x, fl.pos.z - v.pos.z);
              const isEnemyOrNeutral = fl.owner !== v.team;
              const isContested = Boolean(fl.contested || (fl.captureProgress !== undefined && Math.abs(fl.captureProgress) < 0.85));
              // Diversify across fleet so vehicles spread out over A-E instead of clumping
              const fleetBias = ((vIdx + fi) % flags.length === 0 ? 18 : 0) + Math.random() * 24;
              const distPenalty = dToFlag * 0.045;
              const repeatPenalty = v._aiLastFlagId === fl.id ? 26 : 0;
              const score =
                (isEnemyOrNeutral ? 45 : 15) +
                (isContested ? 32 : 0) +
                fleetBias -
                distPenalty -
                repeatPenalty;
              if (score > bestScore) {
                bestScore = score;
                bestFlag = fl;
              }
            }
            if (bestFlag) {
              v._aiLastFlagId = bestFlag.id;
              const isLoadedTruck =
                v.type === 'truck_transport' && Array.isArray(v.aiPassengers) && v.aiPassengers.length > 0;
              const isFastCar = v.type === 'humvee' || v.type === 'truck_transport' || v.type === 'bike' || v.type === 'atv';
              const flankAngle = vAngle + (v._aiCycleCount || 0) * 1.15 + (Math.random() - 0.5) * 0.9;
              const flankDist = isLoadedTruck
                ? 18 + Math.random() * 18
                : isFastCar
                ? 26 + Math.random() * 26
                : Math.max(24, standoffRadius * (0.58 + Math.random() * 0.35));
              chosenX = bestFlag.pos.x + Math.cos(flankAngle) * flankDist;
              chosenZ = bestFlag.pos.z + Math.sin(flankAngle) * flankDist;
              foundFlag = true;
            }
          }

          if (!foundFlag && v.patrolPoints && v.patrolPoints.length > 0) {
            const fb = v.patrolPoints[v.patrolIndex % v.patrolPoints.length];
            chosenX = fb.x + (Math.random() - 0.5) * 32;
            chosenZ = fb.z + (Math.random() - 0.5) * 32;
            v.patrolIndex = (v.patrolIndex + 1) % v.patrolPoints.length;
          }

          if (this.world?.pushOutOfBuildingFootprint) {
            const p1 = this.world.pushOutOfBuildingFootprint(chosenX, chosenZ, 7.5);
            chosenX = p1.x;
            chosenZ = p1.z;
          }
          if (this.world?.pushOutOfStaticStructures) {
            const p2 = this.world.pushOutOfStaticStructures(chosenX, chosenZ, 5.5);
            chosenX = p2.x;
            chosenZ = p2.z;
          }
          chosenX = THREE.MathUtils.clamp(chosenX, -1450, 1450);
          chosenZ = THREE.MathUtils.clamp(chosenZ, -480, 480);
          const gy = this.world?.getGroundHeightAt ? this.world.getGroundHeightAt(chosenX, chosenZ) : 0;
          if (!v._aiGoalPos) v._aiGoalPos = new THREE.Vector3();
          v._aiGoalPos.set(chosenX, gy, chosenZ);
          v._aiGoalTimer = 14 + Math.random() * 12;
          v._aiCycleCount = (v._aiCycleCount || 0) + 1;
        };

        v._aiGoalTimer = (v._aiGoalTimer || 0) - dt;
        if (!v._aiGoalPos || v._aiGoalTimer <= 0) {
          pickDynamicTacticalGoal();
        }
        let wp = v._aiGoalPos;

        if (drv.playerOrderTimer > 0) {
          if (drv.playerOrderMode === 'OBJECTIVE' && drv.playerOrderFlagIndex >= 0 && this.world.flags[drv.playerOrderFlagIndex]) {
            const flagPos = this.world.flags[drv.playerOrderFlagIndex].pos;
            const rawX = flagPos.x + Math.cos(vAngle) * (standoffRadius * 0.75);
            const rawZ = flagPos.z + Math.sin(vAngle) * (standoffRadius * 0.75);
            const pushed = this.world.pushOutOfBuildingFootprint
              ? this.world.pushOutOfBuildingFootprint(rawX, rawZ, 6.5)
              : { x: rawX, z: rawZ };
            wp = tmpVec3(pushed.x, flagPos.y, pushed.z);
          } else if (drv.playerOrderMode === 'FOLLOW' && player && !player.dead) {
            const rawX = player.pos.x + Math.cos(vAngle) * standoffRadius;
            const rawZ = player.pos.z + Math.sin(vAngle) * standoffRadius;
            const pushed = this.world.pushOutOfBuildingFootprint
              ? this.world.pushOutOfBuildingFootprint(rawX, rawZ, 6.5)
              : { x: rawX, z: rawZ };
            wp = tmpVec3(pushed.x, player.pos.y, pushed.z);
          } else if (drv.playerOrderMode === 'HOLD') {
            wp = v.pos;
          }
        }

        // Smart 3-Bridge River Crossing: approach the nearest INTACT bridge entrance cleanly before crossing!
        let targetX = wp.x;
        let targetZ = wp.z;
        const isAmphibious = v.type === 'apc';
        const riverCxHere = this.world?.getRiverCenterX ? this.world.getRiverCenterX(v.pos.z) : 0;
        const riverCxGoal = this.world?.getRiverCenterX ? this.world.getRiverCenterX(targetZ) : 0;
        const sideHere = v.pos.x - riverCxHere;
        const sideGoal = targetX - riverCxGoal;
        if (!isAmphibious && Math.abs(targetX) <= 24 && this.world?.isBridgeDestroyedAtZ?.(targetZ)) {
          // Goal sits directly over a blown bridge gap (e.g. Obj C Central Plaza Bridge): hold overwatch on our side's intact abutment!
          const nearSign = Math.sign(sideHere) || (v.team === 'US' ? -1 : 1);
          targetX = nearSign * 28;
        } else if (sideHere * sideGoal < 0 && Math.abs(sideHere) > 12) {
          const bridgeZs = [-400, 0, 400];
          let bestBridgeZ = 0;
          let bestBridgeCost = Infinity;
          for (let bi = 0; bi < bridgeZs.length; bi++) {
            const bz = bridgeZs[bi];
            const isBlown = !isAmphibious && Boolean(this.world?.isBridgeDestroyedAtZ?.(bz));
            const cost = Math.abs(v.pos.z - bz) + Math.abs(targetZ - bz) * 0.55 + (isBlown ? 4000 : 0);
            if (cost < bestBridgeCost) {
              bestBridgeCost = cost;
              bestBridgeZ = bz;
            }
          }
          if (Math.abs(v.pos.z - bestBridgeZ) > 24 && Math.abs(v.pos.x) > 34) {
            // Line up with the bridge approach on our side of the river first
            targetX = Math.sign(sideHere) * 44;
            targetZ = bestBridgeZ;
          } else {
            // Drive straight across the bridge deck to the far side
            targetX = -Math.sign(sideHere) * 46;
            targetZ = bestBridgeZ;
          }
        }
        const dx = targetX - v.pos.x;
        const dz = targetZ - v.pos.z;
        const distToWp = Math.hypot(dx, dz);

        // Check distance to Commander/Player so friendly armor & cars stay clear in overwatch
        const distToCommander =
          player && !player.dead && v.team === player.team
            ? Math.hypot(player.pos.x - v.pos.x, player.pos.z - v.pos.z)
            : 999;
        const inFollowOverwatchRange =
          drv.playerOrderTimer > 0 &&
          drv.playerOrderMode === 'FOLLOW' &&
          distToCommander <= standoffRadius + 6;
        const tooCloseToFriendlyPlayer =
          !player?.activeVehicle && distToCommander < 25;

        // Tactical Overwatch Pause upon reaching a flanking/objective position (no instant 180° ping-pong!)
        if ((v._aiHoldTimer || 0) > 0 && drv.playerOrderTimer <= 0) {
          v._aiHoldTimer = Math.max(0, v._aiHoldTimer - dt);
          const decelStep = (v.brakeRate || 2.8) * 1.45 * dt;
          if (Math.abs(v.forwardSpeed) <= decelStep) v.forwardSpeed = 0;
          else v.forwardSpeed -= Math.sign(v.forwardSpeed) * decelStep;
          v.engineSpool = Math.max(0, (v.engineSpool || 0) - dt * 1.4);
          if (v._aiHoldTimer <= 0) {
            pickDynamicTacticalGoal();
          }
        } else if (distToWp < 15.0 || inFollowOverwatchRange || tooCloseToFriendlyPlayer) {
          if (drv.playerOrderTimer > 0 || tooCloseToFriendlyPlayer) {
            const decelStep = (v.brakeRate || 2.8) * 1.45 * dt;
            if (Math.abs(v.forwardSpeed) <= decelStep) {
              v.forwardSpeed = 0;
            } else {
              v.forwardSpeed -= Math.sign(v.forwardSpeed) * decelStep;
            }
            v.engineSpool = Math.max(0, (v.engineSpool || 0) - dt * 1.5);
          } else {
            // Hold tactical overwatch briefly (3.5-7s for fast cars, 6-10s for armor), then pick next objective!
            const isFastCar = v.type === 'humvee' || v.type === 'truck_transport' || v.type === 'bike' || v.type === 'atv';
            v._aiHoldTimer = isFastCar ? 3.5 + Math.random() * 3.5 : 5.5 + Math.random() * 4.5;
          }
        } else {
          // 3-Point Reverse Unstuck Maneuver when wedged against a building/cliff/pileup!
          if ((v._aiReverseTimer || 0) > 0) {
            v._aiReverseTimer = Math.max(0, v._aiReverseTimer - dt);
            v.yaw += (v._aiAvoidSign || 1) * 0.95 * dt;
            v.forwardSpeed = THREE.MathUtils.lerp(v.forwardSpeed || 0, -4.8, Math.min(1, dt * 3.5));
            if (v._aiReverseTimer <= 0) {
              pickDynamicTacticalGoal();
            }
          } else {
            // Vehicle forward vector is (-sin(yaw), -cos(yaw)); steer smoothly around buildings, static structures & other vehicles!
            let desiredYaw = Math.atan2(-dx, -dz);
            v._aiAvoidTimer = Math.max(0, (v._aiAvoidTimer || 0) - dt);
            if (this.world?.isVehicleBoxBlocked) {
              const lookDist = (v.hullHalfLength || 3.2) + 8.5;
              const testX = v.pos.x - Math.sin(desiredYaw) * lookDist;
              const testZ = v.pos.z - Math.cos(desiredYaw) * lookDist;
              if (this.world.isVehicleBoxBlocked(testX, testZ, desiredYaw, v.hullHalfWidth || 1.75, 2.2, 1.1)) {
                const prefSign = v._aiAvoidSign || (vIdx % 2 === 0 ? 1 : -1);
                const steerOrder = [0.48, 0.92, 1.38, -0.48, -0.92, -1.38];
                for (let si = 0; si < steerOrder.length; si++) {
                  const off = steerOrder[si] * prefSign;
                  const altYaw = desiredYaw + off;
                  const ax = v.pos.x - Math.sin(altYaw) * lookDist;
                  const az = v.pos.z - Math.cos(altYaw) * lookDist;
                  if (!this.world.isVehicleBoxBlocked(ax, az, altYaw, v.hullHalfWidth || 1.75, 2.2, 0.9)) {
                    desiredYaw = altYaw;
                    if (v._aiAvoidTimer <= 0) {
                      v._aiAvoidSign = Math.sign(off) || 1;
                      v._aiAvoidTimer = 2.0;
                    }
                    break;
                  }
                }
              }
            }

            // Vehicle-to-Vehicle Separation: steer around nearby ground vehicles ahead instead of ramming/piling up!
            let yieldSpeedScale = 1.0;
            const fwdXNow = -Math.sin(v.yaw || 0);
            const fwdZNow = -Math.cos(v.yaw || 0);
            for (let oi = 0; oi < this.vehicles.length; oi++) {
              const ov = this.vehicles[oi];
              if (!ov || ov === v || ov.dead || ov.isAircraft) continue;
              const odx = ov.pos.x - v.pos.x;
              const odz = ov.pos.z - v.pos.z;
              const oDistSq = odx * odx + odz * odz;
              if (oDistSq < 15 * 15 && oDistSq > 0.25) {
                const oDist = Math.sqrt(oDistSq);
                const fwdDot = (odx * fwdXNow + odz * fwdZNow) / oDist;
                if (fwdDot > 0.35) {
                  const sideCross = fwdXNow * odz - fwdZNow * odx;
                  desiredYaw += (sideCross >= 0 ? -1 : 1) * (1.0 - oDist / 15) * 0.75;
                  if (oDist < 8.5) yieldSpeedScale = Math.min(yieldSpeedScale, 0.35);
                }
              }
            }

            let yawDiff = desiredYaw - v.yaw;
            while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
            while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
            const tracksBroken = v.subsystems?.tracks === 'BROKEN';
            const tracksDmg = v.subsystems?.tracks === 'DAMAGED';
            const engState = v.subsystems?.engine || 'OK';
            const aiFuelEmpty = typeof v.fuelPct === 'number' && v.fuelPct <= 0.05;
            const aiMobMult = aiFuelEmpty
              ? 0.0
              : (tracksBroken ? 0.16 : tracksDmg ? 0.45 : 1.0) *
                (engState === 'CRITICAL' ? 0.35 : engState === 'FUEL_LEAK' ? 0.78 : engState === 'SMOKING' ? 0.85 : 1.0);
            const aiSpdAbs = Math.abs(v.forwardSpeed || 0);
            const minTurnR =
              v.minTurnRadiusM ||
              (v.type === 'apc' ? 8.8 : v.type === 'humvee' ? 7.5 : v.type === 'tank' ? 5.5 : 3.5);
            const maxLatAcc =
              v.maxLatAccelMs2 ||
              (v.type === 'tank' ? 8.6 : v.type === 'apc' || v.type === 'aa' ? 9.5 : 10.8);
            const canPivot = Boolean(
              v.canNeutralPivot || v.type === 'tank' || v.type === 'aa' || v.type === 'warhorse'
            );
            const geomRate = canPivot
              ? Math.max(v.turnRate || 0.75, aiSpdAbs / minTurnR)
              : Math.max(0.28, aiSpdAbs / minTurnR);
            const gripRate = aiSpdAbs > 3.0 ? maxLatAcc / aiSpdAbs : geomRate;
            const physAiTurnRate = Math.min(geomRate, gripRate);
            const aiTurnStep = physAiTurnRate * (tracksBroken ? 0.3 : tracksDmg ? 0.55 : 0.92) * dt;
            v.yaw += THREE.MathUtils.clamp(yawDiff, -aiTurnStep, aiTurnStep);
            const rawTargetSpeed =
              (Math.abs(yawDiff) < 0.65 ? v.speed * 0.76 : v.speed * 0.36) * yieldSpeedScale;
            const targetSpeed = rawTargetSpeed * aiMobMult;
            // Progressive mass-inertia drivetrain acceleration for AI vehicles (never jumps to top speed)
            v.engineSpool = Math.min(1.0, (v.engineSpool || 0) + dt * (v.type === 'tank' ? 0.48 : 0.68));
            const spdRatio = Math.min(1.1, Math.abs(v.forwardSpeed || 0) / Math.max(1, v.speed || 15));
            const baseMs2 =
              v.type === 'tank'
                ? 3.2
                : v.type === 'apc' || v.type === 'aa'
                ? 4.4
                : v.type === 'warhorse'
                ? 3.1
                : 5.8;
            const stepAccel = baseMs2 * (0.38 + 0.62 * v.engineSpool) * Math.max(0.15, 1 - 0.65 * spdRatio * spdRatio);
            if ((v.forwardSpeed || 0) < targetSpeed) {
              v.forwardSpeed = Math.min(targetSpeed, (v.forwardSpeed || 0) + stepAccel * dt);
            } else {
              v.forwardSpeed = Math.max(targetSpeed, (v.forwardSpeed || 0) - (v.brakeRate || 2.6) * 1.3 * dt);
            }

            // AI Vehicle Stuck Watchdog: triggers 3-point reverse maneuver if wedged for >1.8s
            if (!v._aiLastProgressPos) v._aiLastProgressPos = v.pos.clone();
            v._aiStuckTimer = (v._aiStuckTimer || 0) + dt;
            if (v._aiStuckTimer >= 1.8) {
              const movedM = Math.hypot(
                v.pos.x - v._aiLastProgressPos.x,
                v.pos.z - v._aiLastProgressPos.z
              );
              v._aiLastProgressPos.copy(v.pos);
              v._aiStuckTimer = 0;
              if (movedM < 1.1 && targetSpeed > 1.5) {
                v._aiAvoidSign = -(v._aiAvoidSign || 1);
                v._aiReverseTimer = 1.25;
              }
            }
          }
        }

        // Keep NPC driver's world coordinates synced with the vehicle they are piloting
        v.npcDriver.pos.copy(v.pos);

        // Throttled 5 Hz AI Tank/IFV/AA Target Acquisition Scan using spatial grids & pre-bucketed fleet lists
        let bestTargetPos = null;
        let bestAirTarget = null;
        const isAaUnit = v.type === 'aa' || v.type === 'emplace_aa' || v.weaponType === 'aa_autocannon';
        const pitchLimits = this.getVehiclePitchLimits(v);
        const turretOriginY = v.pos.y + (v.type === 'tank' ? 2.25 : v.isEmplacement ? 1.45 : 2.5);
        const enemyTeam = v.team === 'US' ? 'RU' : 'US';

        const isWithinElevationLimits = (tx, ty, tz) => {
          const horiz = Math.max(0.5, Math.hypot(tx - v.pos.x, tz - v.pos.z));
          const elevRad = Math.atan2(ty - turretOriginY, horiz);
          return elevRad >= pitchLimits.min && elevRad <= pitchLimits.max;
        };

        v._aiTargetScanTimer = (v._aiTargetScanTimer || 0) - dt;
        let usedCachedAiTarget = false;
        const hasVehicleLosTo = (targetKey, tx, ty, tz) => {
          if (!this.world || typeof this.world.raycastVoxel !== 'function') return true;
          const nowSec = typeof performance !== 'undefined' ? performance.now() * 0.001 : Date.now() * 0.001;
          if (!v._aiLosCache) v._aiLosCache = new Map();
          const cached = v._aiLosCache.get(targetKey);
          if (cached && nowSec < cached.expireAt) return cached.clear;
          const ox = v.pos.x;
          const oy = turretOriginY + 0.35;
          const oz = v.pos.z;
          const dxL = tx - ox;
          const dyL = ty - oy;
          const dzL = tz - oz;
          const dL = Math.hypot(dxL, dyL, dzL);
          let clear = true;
          if (dL > 1.8) {
            const hit = this.world.raycastVoxel(
              tmpVec3(ox, oy, oz),
              tmpVec3(dxL / dL, dyL / dL, dzL / dL),
              Math.max(0.5, dL - 0.95),
              0.12
            );
            clear = !hit;
          }
          if (v._aiLosCache.size > 48) v._aiLosCache.clear();
          v._aiLosCache.set(targetKey, { clear, expireAt: nowSec + 0.35 });
          return clear;
        };

        const isSilentElevatedPlayer = (plr) => {
          if (!plr || plr.activeVehicle) return false;
          const dyRoof = plr.pos.y - v.pos.y;
          if (dyRoof <= 13.5) return false;
          return (
            (plr.unsuppressedExposureTimer || 0) <= 0 &&
            (plr.spottedTimer || 0) <= 0 &&
            !plr.uavRevealed
          );
        };

        const isProtectedInsertionHeli = (airV) =>
          Boolean(
            airV?.rideTask?.active &&
              (airV.rideTask.phase === 'ARRIVED_AT_DEST' ||
                airV.rideTask.phase === 'HOLDING_FOR_PICKUP' ||
                (airV.rideTask.phase === 'RTB_DEPART' && (airV.rideTask.departDelay || 0) > 0))
          );

        if (v._aiTargetScanTimer > 0 && v._cachedAiTarget && v._cachedAiTarget.unit) {
          const ct = v._cachedAiTarget;
          const u = ct.unit;
          if (
            ct.kind === 'air' &&
            !u.dead &&
            !u.isShotDown &&
            !isProtectedInsertionHeli(u) &&
            (u.driver || u.aiPilotActive) &&
            !((u.aircraftRole === 'b2_spirit' || u.isStealthAircraft) && (u.flareActiveTimer || 0) > 0) &&
            isWithinElevationLimits(u.pos.x, u.pos.y, u.pos.z) &&
            hasVehicleLosTo('air_' + u.id, u.pos.x, u.pos.y, u.pos.z)
          ) {
            bestAirTarget = u;
            bestTargetPos = tmpVec3(u.pos.x, u.pos.y, u.pos.z);
            usedCachedAiTarget = true;
          } else if (
            ct.kind === 'groundVeh' &&
            !u.dead &&
            isWithinElevationLimits(u.pos.x, u.pos.y + 1.4, u.pos.z) &&
            hasVehicleLosTo('gv_' + u.id, u.pos.x, u.pos.y + 1.4, u.pos.z)
          ) {
            bestTargetPos = tmpVec3(u.pos.x, u.pos.y + 1.4, u.pos.z);
            usedCachedAiTarget = true;
          } else if (
            ct.kind === 'bot' &&
            !u.dead &&
            !u.downed &&
            !u.drivingVehicle &&
            isWithinElevationLimits(u.pos.x, u.pos.y + 1.1, u.pos.z) &&
            hasVehicleLosTo('bot_' + (u.id || u.name), u.pos.x, u.pos.y + 1.1, u.pos.z)
          ) {
            bestTargetPos = tmpVec3(u.pos.x, u.pos.y + 1.1, u.pos.z);
            usedCachedAiTarget = true;
          } else if (
            ct.kind === 'player' &&
            !u.dead &&
            !u.downed &&
            !isSilentElevatedPlayer(u) &&
            isWithinElevationLimits(u.pos.x, u.pos.y + 1.2, u.pos.z) &&
            hasVehicleLosTo('PLAYER', u.pos.x, u.pos.y + 1.2, u.pos.z)
          ) {
            bestTargetPos = tmpVec3(u.pos.x, u.pos.y + 1.2, u.pos.z);
            usedCachedAiTarget = true;
          } else {
            ct.unit = null;
          }
        }

        if (!usedCachedAiTarget && v._aiTargetScanTimer <= 0) {
          v._aiTargetScanTimer = 0.18 + Math.random() * 0.04;
          let selectedKind = null;
          let selectedUnit = null;
          let bestDistSq = isAaUnit
            ? VEHICLE_STATS.ENGAGE_RANGE_AIRCRAFT * VEHICLE_STATS.ENGAGE_RANGE_AIRCRAFT
            : VEHICLE_STATS.ENGAGE_RANGE_VEHICLE * VEHICLE_STATS.ENGAGE_RANGE_VEHICLE;

          if (isAaUnit) {
            const enemyPlanes = this.activeAircraftByTeam?.[enemyTeam] || this.vehicles;
            for (let ai = 0; ai < enemyPlanes.length; ai++) {
              const airV = enemyPlanes[ai];
              if (!airV.isAircraft || airV.dead || airV.team === v.team) continue;
              if (isProtectedInsertionHeli(airV)) continue;
              if (!airV.driver && !airV.aiPilotActive) continue;
              const airGroundY = this.world.getGroundHeightAt(airV.pos.x, airV.pos.z);
              const airAltAgl = Math.max(0, airV.pos.y - airGroundY);
              if (airAltAgl < 28.0 || (airV.airborneRadarTimer || 0) < 4.0 || airV.isLowAltRadarMasked) continue;
              const isStealthB2 = airV.aircraftRole === 'b2_spirit' || airV.isStealthAircraft;
              if (isStealthB2 && (airV.flareActiveTimer || 0) > 0) continue;
              const stealthMult = isStealthB2 ? airV.stealthFactor || 0.12 : 1.0;
              const maxAirDist = VEHICLE_STATS.ENGAGE_RANGE_AIRCRAFT * stealthMult;
              const dSq = v.pos.distanceToSquared(airV.pos);
              if (
                dSq < maxAirDist * maxAirDist &&
                dSq < bestDistSq &&
                isWithinElevationLimits(airV.pos.x, airV.pos.y, airV.pos.z) &&
                hasVehicleLosTo('air_' + airV.id, airV.pos.x, airV.pos.y, airV.pos.z)
              ) {
                bestDistSq = dSq;
                bestAirTarget = airV;
                selectedKind = 'air';
                selectedUnit = airV;
                bestTargetPos = tmpVec3(airV.pos.x, airV.pos.y, airV.pos.z);
              }
            }
          }

          if (!bestTargetPos) {
            bestDistSq = VEHICLE_STATS.ENGAGE_RANGE_VEHICLE * VEHICLE_STATS.ENGAGE_RANGE_VEHICLE;
            const groundTargets = this.activeGroundTargetsByTeam?.[v.team] || this.vehicles;
            for (let gi = 0; gi < groundTargets.length; gi++) {
              const otherV = groundTargets[gi];
              if (otherV.dead || otherV.team === v.team || otherV.isAircraft) continue;
              if (
                !otherV.driver &&
                !otherV.npcDriver &&
                (otherV.isWarehouseBike || otherV.type === 'bike' || otherV.type === 'atv')
              ) {
                continue;
              }
              const dSq = v.pos.distanceToSquared(otherV.pos);
              if (
                dSq < bestDistSq &&
                isWithinElevationLimits(otherV.pos.x, otherV.pos.y + 1.4, otherV.pos.z) &&
                hasVehicleLosTo('gv_' + otherV.id, otherV.pos.x, otherV.pos.y + 1.4, otherV.pos.z)
              ) {
                bestDistSq = dSq;
                selectedKind = 'groundVeh';
                selectedUnit = otherV;
                bestTargetPos = tmpVec3(otherV.pos.x, otherV.pos.y + 1.4, otherV.pos.z);
              }
            }
          }

          if (!bestTargetPos && botManager) {
            const infMaxR = VEHICLE_STATS.ENGAGE_RANGE_INFANTRY;
            const infMaxSq = infMaxR * infMaxR;
            const enemyGrid = botManager.teamGrid && botManager.teamGrid[enemyTeam];
            if (enemyGrid) {
              enemyGrid.forEachInRadius(v.pos.x, v.pos.z, infMaxR, (b, dSq2D) => {
                if (b.dead || b.downed || b.drivingVehicle || b.team === v.team) return;
                if (v.type === 'tank' && b.parachuting) return;
                const dy = b.pos.y - v.pos.y;
                const dSq = dSq2D + dy * dy;
                if (
                  dSq < infMaxSq &&
                  dSq < bestDistSq &&
                  isWithinElevationLimits(b.pos.x, b.pos.y + 1.1, b.pos.z) &&
                  hasVehicleLosTo('bot_' + (b.id || b.name), b.pos.x, b.pos.y + 1.1, b.pos.z)
                ) {
                  bestDistSq = dSq;
                  selectedKind = 'bot';
                  selectedUnit = b;
                }
              });
              if (selectedKind === 'bot' && selectedUnit) {
                bestTargetPos = tmpVec3(selectedUnit.pos.x, selectedUnit.pos.y + 1.1, selectedUnit.pos.z);
              }
            } else if (botManager.bots) {
              for (const b of botManager.bots) {
                if (b.dead || b.downed || b.drivingVehicle || b.team === v.team) continue;
                if (v.type === 'tank' && b.parachuting) continue;
                const dSq = v.pos.distanceToSquared(b.pos);
                if (
                  dSq < infMaxSq &&
                  dSq < bestDistSq &&
                  isWithinElevationLimits(b.pos.x, b.pos.y + 1.1, b.pos.z) &&
                  hasVehicleLosTo('bot_' + (b.id || b.name), b.pos.x, b.pos.y + 1.1, b.pos.z)
                ) {
                  bestDistSq = dSq;
                  selectedKind = 'bot';
                  selectedUnit = b;
                  bestTargetPos = tmpVec3(b.pos.x, b.pos.y + 1.1, b.pos.z);
                }
              }
            }
          }

          if (
            !bestTargetPos &&
            player &&
            !player.dead &&
            !player.downed &&
            player.team !== v.team &&
            !(v.type === 'tank' && player.parachuting) &&
            !isSilentElevatedPlayer(player)
          ) {
            const dSq = v.pos.distanceToSquared(player.pos);
            if (
              dSq < VEHICLE_STATS.ENGAGE_RANGE_INFANTRY * VEHICLE_STATS.ENGAGE_RANGE_INFANTRY &&
              isWithinElevationLimits(player.pos.x, player.pos.y + 1.2, player.pos.z) &&
              hasVehicleLosTo('PLAYER', player.pos.x, player.pos.y + 1.2, player.pos.z)
            ) {
              selectedKind = 'player';
              selectedUnit = player;
              bestTargetPos = tmpVec3(player.pos.x, player.pos.y + 1.2, player.pos.z);
            }
          }

          if (!v._cachedAiTarget) {
            v._cachedAiTarget = { kind: selectedKind, unit: selectedUnit };
          } else {
            v._cachedAiTarget.kind = selectedKind;
            v._cachedAiTarget.unit = selectedUnit;
          }
        }

        if (bestTargetPos) {
          const tdx = bestTargetPos.x - v.pos.x;
          const tdz = bestTargetPos.z - v.pos.z;
          const horiz = Math.max(0.5, Math.hypot(tdx, tdz));
          const desiredTurretPitch = THREE.MathUtils.clamp(
            Math.atan2(bestTargetPos.y - turretOriginY, horiz),
            pitchLimits.min,
            pitchLimits.max
          );
          v.turretPitch = THREE.MathUtils.lerp(v.turretPitch || 0, desiredTurretPitch, dt * 4.0);
          const desiredTurretYaw = Math.atan2(-tdx, -tdz);
          let tDiff = desiredTurretYaw - v.turretYaw;
          while (tDiff > Math.PI) tDiff -= Math.PI * 2;
          while (tDiff < -Math.PI) tDiff += Math.PI * 2;
          const slewDegraded =
            v.subsystems?.turret === 'DAMAGED' || v.subsystems?.optics === 'DAMAGED';
          const aiSlewRate = slewDegraded ? 0.78 : 1.8;
          v.turretYaw += THREE.MathUtils.clamp(tDiff, -aiSlewRate * dt, aiSlewRate * dt);

          v.aiFireTimer -= dt;
          if (v.aiFireTimer <= 0 && Math.abs(tDiff) < 0.35) {
            v.aiFireTimer =
              v.weaponType === 'tank_cannon'
                ? 3.8 + Math.random() * 2.2
                : v.weaponType === 'aa_autocannon'
                ? 1.35 + Math.random() * 0.75
                : v.weaponType === 'autocannon'
                ? 1.6 + Math.random() * 1.2
                : 1.1 + Math.random() * 0.9;
            this.fireAiVehicleWeapon(v, bestTargetPos, player, bestAirTarget);
          }
        } else {
          v.turretYaw = THREE.MathUtils.lerp(v.turretYaw, v.yaw, dt * 2.0);
          v.turretPitch = THREE.MathUtils.lerp(v.turretPitch || 0, 0, dt * 3.0);
        }
      } else if (!v.driver) {
        // Unoccupied vehicle sits stationary at the Motor Pool (or wherever parked)
        v.forwardSpeed *= Math.pow(0.05, dt);

        // Autonomous Base Air-Defense Sentry for constructed ZU-23-2 & Permanent HQ Airbase C-RAM Phalanx / Patriot-S400 Batteries!
        if (v.type === 'emplace_aa' && (v.team === 'US' || v.team === 'RU')) {
          const isAirbaseCiws = Boolean(v.isAirbaseDefenseBattery);
          if (isAirbaseCiws && v.hp < v.maxHp) {
            v.hp = Math.min(v.maxHp, v.hp + 120 * dt);
          }
          const engageRadius = isAirbaseCiws ? 860 : VEHICLE_STATS.ENGAGE_RANGE_AIRCRAFT;
          let airTarget = null;
          let groundIntruderPos = null;
          let bestAirSq = engageRadius * engageRadius;
          const enemyTeam = v.team === 'US' ? 'RU' : 'US';
          const enemyPlanes = isAirbaseCiws
            ? this.vehicles
            : this.activeAircraftByTeam?.[enemyTeam] || this.vehicles;
          for (let ai = 0; ai < enemyPlanes.length; ai++) {
            const airV = enemyPlanes[ai];
            if (!airV.isAircraft || airV.dead || airV.team === v.team) continue;
            // Airbase C-RAM engages ANY enemy aircraft inside the airbase zone — even at 0m on the runway tarmac!
            const onEnemyTarmac =
              isAirbaseCiws &&
              (v.team === 'US' ? airV.pos.x <= -2350 : airV.pos.x >= 2350);
            if (!airV.driver && !airV.aiPilotActive && !onEnemyTarmac) continue;
            const isStealthB2 = airV.aircraftRole === 'b2_spirit' || airV.isStealthAircraft;
            if (!isAirbaseCiws && isStealthB2 && (airV.flareActiveTimer || 0) > 0) continue;
            const stealthMult = isAirbaseCiws
              ? isStealthB2
                ? 0.55
                : 1.0
              : isStealthB2
              ? airV.stealthFactor || 0.12
              : 1.0;
            const maxR = engageRadius * stealthMult;
            const dSq = v.pos.distanceToSquared(airV.pos);
            if (dSq < maxR * maxR && dSq < bestAirSq) {
              bestAirSq = dSq;
              airTarget = airV;
            }
          }
          // If an enemy pilot/soldier or ground vehicle tries to camp the runway on foot/wheels within 360m, C-RAM engages them too!
          if (!airTarget && isAirbaseCiws && player && !player.dead && !player.downed && player.team !== v.team) {
            const pSq = v.pos.distanceToSquared(player.pos);
            if (pSq < 360 * 360) {
              groundIntruderPos = tmpVec3(player.pos.x, player.pos.y + 1.1, player.pos.z);
            }
          }

          const engagePos = airTarget ? airTarget.pos : groundIntruderPos;
          if (engagePos) {
            if (
              isAirbaseCiws &&
              airTarget &&
              airTarget.driver === player &&
              player?.onAwardXp
            ) {
              const nowWarn = performance.now();
              if (nowWarn - (airTarget._lastCiwsWarnMs || 0) > 5500) {
                airTarget._lastCiwsWarnMs = nowWarn;
                player.onAwardXp(
                  0,
                  `🚨 RESTRICTED ENEMY AIRBASE AIRSPACE — ${
                    v.team === 'US' ? 'C-RAM PHALANX & PATRIOT PAC-3' : 'PANTSIR-S1M & S-400 SAM'
                  } ENGAGING! TURN BACK!`
                );
              }
            }
            const tdx = engagePos.x - v.pos.x;
            const tdz = engagePos.z - v.pos.z;
            const desiredYaw = Math.atan2(-tdx, -tdz);
            let tDiff = desiredYaw - v.turretYaw;
            while (tDiff > Math.PI) tDiff -= Math.PI * 2;
            while (tDiff < -Math.PI) tDiff += Math.PI * 2;
            v.turretYaw += THREE.MathUtils.clamp(
              tDiff,
              (isAirbaseCiws ? -9.5 : -2.5) * dt,
              (isAirbaseCiws ? 9.5 : 2.5) * dt
            );
            v.aiFireTimer = (v.aiFireTimer || 0) - dt;
            if (v.aiFireTimer <= 0 && Math.abs(tDiff) < (isAirbaseCiws ? 0.85 : 0.4)) {
              v.aiFireTimer = isAirbaseCiws ? 0.22 : 0.65 + Math.random() * 0.55;
              this.fireAiVehicleWeapon(v, engagePos, player, airTarget);
            }
          }
        }
      }

      // ─── CREW-SERVED MEDIEVAL SIEGE TREBUCHET SETUP & BOULDER BARRAGE LOOP ─────────
      if (v.type === 'trebuchet') {
        let crewNearCount = 0;
        if (Array.isArray(v.assignedCrewBots)) {
          let writeIdx = 0;
          for (let ci = 0; ci < v.assignedCrewBots.length; ci++) {
            const b = v.assignedCrewBots[ci];
            if (b && !b.dead && !b.downed && b.assignedTrebuchet === v) {
              v.assignedCrewBots[writeIdx++] = b;
              if (b.pos.distanceToSquared(v.pos) <= 13.5 * 13.5) {
                crewNearCount++;
              }
            }
          }
          v.assignedCrewBots.length = writeIdx;
        } else {
          v.assignedCrewBots = [];
        }

        if (v.driver) {
          v.setupState = 'READY_FIRING';
          v.setupProgress = 1.0;
        } else if (v.crewCalled || crewNearCount > 0) {
          if ((v.setupProgress || 0) < 1.0) {
            v.setupState = 'SETTING_UP';
            const rate = 0.35 + crewNearCount * 0.22;
            v.setupProgress = Math.min(1.0, (v.setupProgress || 0) + dt * rate);
            if (v.setupProgress >= 1.0) {
              v.setupState = 'READY_FIRING';
              v.aiFireTimer = 0.35;
              if (player && v.team === player.team && player.onAwardXp) {
                player.onAwardXp(
                  50,
                  `🏰 ${v.name} SET UP BY SIEGE CREW (${Math.max(1, v.assignedCrewBots.length)} MEN) — HURLING BOULDERS AT ENEMY!`
                );
              }
            }
          } else {
            v.setupState = 'READY_FIRING';
          }
        }

        // Spin rear capstan winch wheels while crew is winching the arm down
        const winchWheels = v.mesh?.userData?.winchWheels;
        if (
          Array.isArray(winchWheels) &&
          (v.setupState === 'SETTING_UP' || (v.setupState === 'READY_FIRING' && (v.armSwingTimer || 0) <= 0 && (v.aiFireTimer || 0) > 1.2))
        ) {
          for (const ww of winchWheels) {
            ww.rotation.x += dt * 2.8;
          }
        }

        // Update throwing arm (`barrelGroup.rotation.x`) & loaded boulder visibility
        const bMesh = v.mesh?.userData?.boulderMesh;
        const fMesh = v.mesh?.userData?.fireAuraMesh;
        if ((v.armSwingTimer || 0) > 0) {
          v.armSwingTimer = Math.max(0, v.armSwingTimer - dt);
          const p = 1.0 - v.armSwingTimer / 1.15;
          if (v.barrelGroup) {
            if (p < 0.32) {
              // Counterweight drops & throwing arm whips rapidly upward (-0.42 -> +0.85)
              const whip = Math.sin(((p / 0.32) * Math.PI) * 0.5);
              v.barrelGroup.rotation.x = THREE.MathUtils.lerp(-0.42, 0.85, whip);
            } else {
              // Arm settles and begins winching back down (+0.85 -> -0.42)
              const rewind = (p - 0.32) / 0.68;
              v.barrelGroup.rotation.x = THREE.MathUtils.lerp(0.85, -0.42, rewind);
            }
          }
          if (bMesh) bMesh.visible = false;
          if (fMesh) fMesh.visible = false;
        } else {
          const prog = THREE.MathUtils.clamp(v.setupProgress || 0, 0, 1);
          if (v.barrelGroup) {
            v.barrelGroup.rotation.x = THREE.MathUtils.lerp(0.52, -0.42, prog);
          }
          const showBoulder = prog >= 0.78;
          if (bMesh) bMesh.visible = showBoulder;
          if (fMesh) fMesh.visible = showBoulder;
        }

        // Autonomous Siege Crew Target Acquisition & Boulder Launching towards the Enemy!
        if (!v.driver && v.setupState === 'READY_FIRING' && !isDeployFlag) {
          v.aiFireTimer = (v.aiFireTimer || 0) - dt;
          v._trebScanCooldown = Math.max(0, (v._trebScanCooldown || 0) - dt);

          // Only run full spatial target scan when aiFireTimer <= 0.25 (or no cached target yet)
          if ((v.aiFireTimer <= 0.25 && v._trebScanCooldown <= 0) || !v._cachedBoulderTargetPos) {
            v._trebScanCooldown = 0.2;
            let bestTargetSrc = null;
            let bestDistSq = 520 * 520;
            const minDistSq = 35 * 35;
            const enemyTeam = v.team === 'US' ? 'RU' : 'US';
            const enemyGrid = botManager?.teamGrid?.[enemyTeam];

            if (enemyGrid) {
              enemyGrid.forEachRingOrder(v.pos.x, v.pos.z, 520, (eb, dSq2D) => {
                if (!eb || eb.dead || eb.downed || eb.team === v.team) return;
                const dy = eb.pos.y - v.pos.y;
                const dSq = dSq2D + dy * dy;
                if (dSq >= minDistSq && dSq <= bestDistSq) {
                  bestDistSq = dSq;
                  bestTargetSrc = eb.pos;
                }
              });
            } else if (botManager && Array.isArray(botManager.bots)) {
              for (const eb of botManager.bots) {
                if (!eb || eb.dead || eb.downed || eb.team === v.team) continue;
                const dSq = v.pos.distanceToSquared(eb.pos);
                if (dSq >= minDistSq && dSq <= bestDistSq) {
                  bestDistSq = dSq;
                  bestTargetSrc = eb.pos;
                }
              }
            }
            if (!bestTargetSrc && v.commandedTargetPos) {
              bestTargetSrc = v.commandedTargetPos;
            }
            if (!bestTargetSrc && this.world && Array.isArray(this.world.flags)) {
              let enemyFlag = null;
              for (let fi = 0; fi < this.world.flags.length; fi++) {
                if (this.world.flags[fi].owner !== v.team) {
                  enemyFlag = this.world.flags[fi];
                  break;
                }
              }
              if (!enemyFlag) enemyFlag = this.world.flags[2];
              if (enemyFlag) bestTargetSrc = enemyFlag.pos;
            }
            if (bestTargetSrc) {
              if (!v._cachedBoulderTargetPos) v._cachedBoulderTargetPos = new THREE.Vector3();
              v._cachedBoulderTargetPos.copy(bestTargetSrc);
            }
          }

          const boulderTarget = v._cachedBoulderTargetPos;
          if (boulderTarget) {
            const tdx = boulderTarget.x - v.pos.x;
            const tdz = boulderTarget.z - v.pos.z;
            const desiredYaw = Math.atan2(-tdx, -tdz);
            let tDiff = desiredYaw - v.turretYaw;
            while (tDiff > Math.PI) tDiff -= Math.PI * 2;
            while (tDiff < -Math.PI) tDiff += Math.PI * 2;
            v.turretYaw += THREE.MathUtils.clamp(tDiff, -1.6 * dt, 1.6 * dt);

            if (v.aiFireTimer <= 0 && Math.abs(tDiff) < 0.45) {
              this.fireTrebuchetBoulder(v, boulderTarget, player, botManager);
              v._cachedBoulderTargetPos = null;
            }
          }
        }
      }

      if (Math.abs(v.forwardSpeed) > 0.05) {
        const stepDx = -Math.sin(v.yaw) * v.forwardSpeed * dt;
        const stepDz = -Math.cos(v.yaw) * v.forwardSpeed * dt;
        const nextX = v.pos.x + stepDx;
        const nextZ = v.pos.z + stepDz;
        const moveSign = Math.sign(v.forwardSpeed) || 1;
        const fwdX = -Math.sin(v.yaw) * moveSign;
        const fwdZ = -Math.cos(v.yaw) * moveSign;
        const rightX = Math.cos(v.yaw);
        const rightZ = -Math.sin(v.yaw);
        const halfW = v.hullHalfWidth || (v.type === 'tank' ? 1.95 : 1.55);
        const halfL = v.hullHalfLength || (v.type === 'tank' ? 3.55 : 2.95);

        // =====================================================================
        // TANK & VEHICLE 1-BLOCK HIGH OBSTACLE CLIMB / RUN-OVER & WALL SLIDING
        // - Any 1-block high obstacle (v0 at ground level with NO solid wall voxel stacked
        //   above it at gy+1 or gy+2) NEVER blocks a tank or armored vehicle!
        // - Destructible 1-block obstacles (sandbags, props, fortifications) are crushed.
        // - Indestructible 1-block obstacles (or when building destruction is OFF) are
        //   physically climbed and run right over by raising v.climbOffsetY & pitching hull!
        // - Multi-block walls (>= 2 blocks high) deflect/slide the vehicle smoothly along
        //   the wall axis when grazed at an angle instead of stopping dead.
        // =====================================================================
        const evaluateHullCandidate = (candX, candZ, allowCrush = true) => {
          const candGroundY = this.world.getGroundHeightAt(candX, candZ);
          if (this.isGroundStepBlockedByBridgeOrCliff(v, candX, candZ, v.pos.y)) {
            return { blocked: true, climbY: 0 };
          }
          if (v.type === 'warhorse') {
            let maxClimb = 0;
            for (let hi = 0; hi < 2; hi++) {
              const hx = hi === 0 ? candX : candX + fwdX * 0.55;
              const hz = hi === 0 ? candZ : candZ + fwdZ * 0.55;
              const hGroundY = this.world.getGroundHeightAt(hx, hz);
              const g = this.world.worldToGrid(hx, hGroundY + 0.65, hz, _vehTmpGrid);
              const v0 = this.world.voxels.get(this.world.key(g.gx, g.gy, g.gz));
              const v1 = this.world.voxels.get(this.world.key(g.gx, g.gy + 1, g.gz));
              const v2 = this.world.voxels.get(this.world.key(g.gx, g.gy + 2, g.gz));
              if ((v1 && !v1.isProp) || (v2 && !v2.isProp)) {
                return { blocked: true, climbY: 0 };
              }
              if (v0 && !v0.isProp) {
                const topH = Math.max(0, (v0.maxY ?? hGroundY + 1.25) - hGroundY);
                if (topH <= 1.45) {
                  maxClimb = Math.max(maxClimb, topH);
                } else {
                  return { blocked: true, climbY: 0 };
                }
              }
            }
            return { blocked: false, climbY: maxClimb };
          }

          _bumperLong[0] = 0; _bumperLat[0] = 0;
          _bumperLong[1] = halfL + 0.25; _bumperLat[1] = 0;
          _bumperLong[2] = halfL + 0.18; _bumperLat[2] = halfW * 0.88;
          _bumperLong[3] = halfL + 0.18; _bumperLat[3] = -halfW * 0.88;
          _bumperLong[4] = 0; _bumperLat[4] = halfW * 0.92;
          _bumperLong[5] = 0; _bumperLat[5] = -halfW * 0.92;
          _bumperLong[6] = -halfL * 0.65; _bumperLat[6] = 0;

          let maxClimb = 0;
          const canClimbOneBlock =
            v.type === 'tank' ||
            v.type === 'apc' ||
            v.type === 'aa' ||
            v.type === 'humvee' ||
            v.type === 'atv' ||
            v.type === 'bike' ||
            v.type === 'trex_mount' ||
            v.type === 'raptor_mount';

          for (let i = 0; i < 7; i++) {
            const longOff = _bumperLong[i];
            const latOff = _bumperLat[i];
            const checkX = candX + fwdX * longOff + rightX * latOff;
            const checkZ = candZ + fwdZ * longOff + rightZ * latOff;
            if (this.world.isInsideStaticStructure && this.world.isInsideStaticStructure(checkX, checkZ, 0.35)) {
              return { blocked: true, climbY: 0 };
            }
            if (this.isGroundStepBlockedByBridgeOrCliff(v, checkX, checkZ, v.pos.y)) {
              return { blocked: true, climbY: 0 };
            }
            const ptGroundY = this.world.getGroundHeightAt(checkX, checkZ);
            const g = this.world.worldToGrid(checkX, ptGroundY + 0.65, checkZ, _vehTmpGrid);
            const v0 = this.world.voxels.get(this.world.key(g.gx, g.gy, g.gz));
            const v1 = this.world.voxels.get(this.world.key(g.gx, g.gy + 1, g.gz));
            const v2 = this.world.voxels.get(this.world.key(g.gx, g.gy + 2, g.gz));

            // Check if there is a 2nd or 3rd block stacked above ground level (multi-block wall >= 2.5m)
            const upper1Solid = Boolean(
              v1 && !v1.isProp && v1.type !== 'sandbag' && !(v.type === 'tank' && v1.isFortification)
            );
            const upper2Solid = Boolean(
              v2 && !v2.isProp && v2.type !== 'sandbag' && !(v.type === 'tank' && v2.isFortification)
            );

            if (upper1Solid || upper2Solid) {
              return { blocked: true, climbY: 0 };
            }

            // Crush any destructible upper fortification / sandbag blocks in front of a tank
            if (allowCrush) {
              if (v1 && (v1.type === 'sandbag' || v1.isProp || (v.type === 'tank' && v1.isFortification))) {
                this.world.destroyVoxel(g.gx, g.gy + 1, g.gz, true);
              }
              if (v2 && (v2.type === 'sandbag' || v2.isProp || (v.type === 'tank' && v2.isFortification))) {
                this.world.destroyVoxel(g.gx, g.gy + 2, g.gz, true);
              }
            }

            // 1-Block High Obstacle at ground level (v0 exists, with NO solid upper wall at gy+1 or gy+2)
            if (v0) {
              const canDestroyV0 =
                v0.type === 'sandbag' ||
                v0.isProp ||
                (v.type === 'tank' &&
                  (v0.isFortification || this.world.buildingDestructionEnabled === true));
              if (allowCrush && canDestroyV0) {
                const destroyed = this.world.destroyVoxel(g.gx, g.gy, g.gz, true);
                if (!destroyed && canClimbOneBlock) {
                  // Could not be destroyed (e.g. indestructible 1-block obstacle): Tank climbs right over it!
                  const blockH = Math.min(1.35, Math.max(0.4, (v0.maxY ?? ptGroundY + 1.25) - ptGroundY));
                  maxClimb = Math.max(maxClimb, blockH);
                }
              } else if (canClimbOneBlock) {
                // Indestructible 1-block high obstacle: Tank / APC / Vehicle runs right over it!
                const blockH = Math.min(1.35, Math.max(0.4, (v0.maxY ?? ptGroundY + 1.25) - ptGroundY));
                maxClimb = Math.max(maxClimb, blockH);
              } else {
                return { blocked: true, climbY: 0 };
              }
            }
          }
          return { blocked: false, climbY: maxClimb, groundY: candGroundY };
        };

        let stepRes = evaluateHullCandidate(nextX, nextZ, true);
        let finalX = nextX;
        let finalZ = nextZ;

        // Smooth wall-sliding deflection when grazing a multi-block wall at an oblique angle
        if (stepRes.blocked) {
          const slideX = evaluateHullCandidate(nextX, v.pos.z, false);
          const slideZ = evaluateHullCandidate(v.pos.x, nextZ, false);
          if (!slideX.blocked && Math.abs(stepDx) > 0.001) {
            finalX = nextX;
            finalZ = v.pos.z;
            stepRes = slideX;
            v.forwardSpeed *= 0.92;
          } else if (!slideZ.blocked && Math.abs(stepDz) > 0.001) {
            finalX = v.pos.x;
            finalZ = nextZ;
            stepRes = slideZ;
            v.forwardSpeed *= 0.92;
          }
        }

        if (!stepRes.blocked) {
          const prevGroundY = v.pos.y;
          v.pos.x = Math.max(-2800, Math.min(2800, finalX));
          v.pos.z = Math.max(-1800, Math.min(1800, finalZ));
          const baseGroundY = this.world.getGroundHeightAt(v.pos.x, v.pos.z);
          const targetClimbY = stepRes.climbY || 0;
          const climbLerpRate = targetClimbY > (v.climbOffsetY || 0) ? 10.5 : 7.5;
          v.climbOffsetY = THREE.MathUtils.lerp(
            v.climbOffsetY || 0,
            targetClimbY,
            Math.min(1, dt * climbLerpRate)
          );
          if (v.climbOffsetY < 0.01) v.climbOffsetY = 0;
          const targetSurfaceY = baseGroundY + v.climbOffsetY;

          if (v.type === 'bike' || v.type === 'atv') {
            // True Newtonian vertical physics for bikes & ATVs:
            // Riding off a flat cliff lip OR cresting a hill at speed launches into a real parabolic arc!
            const safeDt = Math.max(0.004, Math.min(0.05, dt));
            const gravityMs2 = 16.5;
            const absBikeSpd = Math.abs(v.forwardSpeed || 0);
            const slopeVertVel = (targetSurfaceY - prevGroundY) / safeDt;
            if (typeof v._vertVel !== 'number') v._vertVel = 0;

            if (v._isAirborne) {
              v._vertVel -= gravityMs2 * safeDt;
              const nextY = v.pos.y + v._vertVel * safeDt;
              if (nextY <= targetSurfaceY) {
                const impactVy = Math.abs(v._vertVel);
                v.pos.y = targetSurfaceY;
                v._vertVel = 0;
                v._isAirborne = false;
                if (impactVy > 2.8) {
                  v._suspCompression = Math.min(0.32, impactVy * 0.028);
                  if (v.driver === player && player?.addShake) {
                    player.addShake(Math.min(0.36, impactVy * 0.024));
                  }
                }
              } else {
                v.pos.y = nextY;
              }
            } else {
              // Predict ballistic height if terrain drops away faster than gravity can pull the bike down
              const launchVy = THREE.MathUtils.clamp(v._vertVel, -0.8, 10.5);
              const nextBallisticVy = launchVy - gravityMs2 * safeDt;
              const predictedY = prevGroundY + nextBallisticVy * safeDt;
              const dropGap = predictedY - targetSurfaceY;
              if (absBikeSpd > 5.0 && dropGap > 0.03) {
                // Launched off a cliff lip or hill crest!
                v._vertVel = nextBallisticVy;
                v.pos.y = predictedY;
                v._isAirborne = true;
              } else {
                v.pos.y = targetSurfaceY;
                v._isAirborne = false;
                // Track terrain slope vertical velocity smoothly so hill crests carry true upward momentum
                const clampedSlopeVy = THREE.MathUtils.clamp(slopeVertVel, -2.5, 10.5);
                v._vertVel = THREE.MathUtils.lerp(v._vertVel, clampedSlopeVy, Math.min(1, safeDt * 18));
              }
            }
            if ((v._suspCompression || 0) > 0.002) {
              v._suspCompression = THREE.MathUtils.lerp(v._suspCompression, 0, Math.min(1, safeDt * 8.5));
            } else {
              v._suspCompression = 0;
            }
          } else {
            if (v.pos.y - targetSurfaceY > 0.45) {
              // Smooth gravity fall (e.g. if a bridge span collapses underneath a vehicle) instead of 1-frame teleport!
              const safeDt = Math.max(0.004, Math.min(0.05, dt));
              v._vertVel = (v._vertVel || 0) - 18.0 * safeDt;
              v.pos.y = Math.max(targetSurfaceY, v.pos.y + v._vertVel * safeDt);
              if (v.pos.y <= targetSurfaceY + 0.01) {
                v.pos.y = targetSurfaceY;
                v._vertVel = 0;
              }
            } else {
              v.pos.y = targetSurfaceY;
              v._vertVel = 0;
            }
          }
        } else {
          const prevSpd = v.forwardSpeed || 0;
          const impactSpd = Math.abs(prevSpd);
          if (impactSpd > 5.0 && v.type !== 'trebuchet' && !v.isEmplacement) {
            // Physical impact recoil & camera jolt instead of dead-brick freeze
            v.forwardSpeed = -Math.sign(prevSpd) * Math.min(3.0, impactSpd * 0.22);
            if (v.driver === player && player?.addShake) {
              player.addShake(Math.min(0.45, impactSpd * 0.025));
            }
          } else {
            v.forwardSpeed = 0;
          }
          if (!v.driver && v.npcDriver && v.patrolPoints) {
            v.patrolIndex = (v.patrolIndex + 1) % v.patrolPoints.length;
          }
        }

        if (v.type === 'warhorse' || v.type === 'trex_mount' || v.type === 'raptor_mount') {
          v._legPhase = (v._legPhase || 0) + v.forwardSpeed * dt * 1.45;
          const swingAmp = Math.min(0.68, Math.abs(v.forwardSpeed) * 0.065);
          for (let wi = 0; wi < v.wheels.length; wi++) {
            const phaseOffset = wi % 2 === 0 ? 0 : Math.PI;
            v.wheels[wi].rotation.x = Math.sin(v._legPhase + phaseOffset) * swingAmp;
          }
          if (v.mesh?.userData?.riderGroup) {
            v.mesh.userData.riderGroup.visible =
              v.driver === player ? Boolean(player.thirdPersonVehicle) : Boolean(v.driver || v.npcDriver);
          }
        } else {
          for (const w of v.wheels) {
            w.rotation.x -= v.forwardSpeed * dt * (v.type === 'bike' || v.type === 'atv' ? 2.6 : 1.4);
          }
        }

        // Authentic 2-Stroke Blue-Grey Expansion Chamber Exhaust Smoke Puffs (125cc YZ125, 250cc KTM SX, 500cc CR500R)
        if (v.isTwoStroke && Math.abs(v.forwardSpeed) > 2.2 && this.world?.spawnDebris) {
          v._twoStrokeSmokeTimer = (v._twoStrokeSmokeTimer || 0) - dt;
          if (v._twoStrokeSmokeTimer <= 0) {
            v._twoStrokeSmokeTimer = 0.09;
            const exhaustX = v.pos.x + Math.sin(v.yaw) * 0.85;
            const exhaustZ = v.pos.z + Math.cos(v.yaw) * 0.85;
            this.world.spawnDebris(
              tmpVec3(exhaustX, v.pos.y + 0.78, exhaustZ),
              COLOR_2STROKE_SMOKE,
              1
            );
          }
        }

        // Vehicular Roadkill & Cavalry Warhorse Trample Physics (Tanks, 8x8 APCs, Tactical Cars, Warhorses, Dino Mounts, Motorcycles & ATVs)
        const minRoadkillSpeed =
          v.type === 'tank'
            ? 2.6
            : v.type === 'warhorse' || v.type === 'trex_mount' || v.type === 'raptor_mount'
            ? 3.0
            : v.type === 'apc'
            ? 3.6
            : 4.0;
        if (Math.abs(v.forwardSpeed) >= minRoadkillSpeed && (botManager || player)) {
          this.checkVehicleRoadkills(v, player, botManager);
        }
      } else if (!v.isEmplacement && this.world?.getGroundHeightAt) {
        const idleTargetY = this.world.getGroundHeightAt(v.pos.x, v.pos.z) + (v.climbOffsetY || 0);
        if (v.pos.y - idleTargetY > 0.25) {
          const safeDt = Math.max(0.004, Math.min(0.05, dt));
          v._vertVel = (v._vertVel || 0) - 18.0 * safeDt;
          v.pos.y = Math.max(idleTargetY, v.pos.y + v._vertVel * safeDt);
          if (v.pos.y <= idleTargetY + 0.01) {
            v.pos.y = idleTargetY;
            v._vertVel = 0;
          }
        }
      }

      if (v.type === 'bike' || v.type === 'atv') {
        // Sample local terrain slope under bike/ATV wheels so bikes tilt naturally up/down hills & ridges!
        if (this.world && typeof this.world.getGroundHeightAt === 'function') {
          const fwdX = -Math.sin(v.yaw || 0);
          const fwdZ = -Math.cos(v.yaw || 0);
          const rightX = Math.cos(v.yaw || 0);
          const rightZ = -Math.sin(v.yaw || 0);
          const spanL = v.type === 'atv' ? 1.05 : 0.95;
          const spanW = v.type === 'atv' ? 0.68 : 0.42;
          const fY = this.world.getGroundHeightAt(v.pos.x + fwdX * spanL, v.pos.z + fwdZ * spanL);
          const rY = this.world.getGroundHeightAt(v.pos.x - fwdX * spanL, v.pos.z - fwdZ * spanL);
          const rtY = this.world.getGroundHeightAt(v.pos.x + rightX * spanW, v.pos.z + rightZ * spanW);
          const ltY = this.world.getGroundHeightAt(v.pos.x - rightX * spanW, v.pos.z - rightZ * spanW);
          const rawTPitch = v._isAirborne
            ? THREE.MathUtils.clamp((v._vertVel || 0) * 0.045, -0.32, 0.34)
            : THREE.MathUtils.clamp(Math.atan2(fY - rY, spanL * 2), -0.38, 0.38);
          const rawTRoll = v._isAirborne
            ? 0
            : THREE.MathUtils.clamp(Math.atan2(rtY - ltY, spanW * 2), -0.3, 0.3);
          v._terrainPitch = THREE.MathUtils.lerp(v._terrainPitch || 0, rawTPitch, Math.min(1, dt * 8.0));
          v._terrainRoll = THREE.MathUtils.lerp(v._terrainRoll || 0, rawTRoll, Math.min(1, dt * 8.0));
        }
        const isParkedBike =
          v.type === 'bike' && !v.driver && !v.npcDriver && Math.abs(v.forwardSpeed || 0) < 0.45;
        if (!v.driver) {
          v.pitch = THREE.MathUtils.lerp(v.pitch || 0, v._terrainPitch || 0, Math.min(1, dt * 6.0));
          // Parked motorcycles lean naturally onto their left kickstand (~12 deg)
          const parkedLeanRoll = isParkedBike ? 0.21 : 0;
          v.roll = THREE.MathUtils.lerp(
            v.roll || 0,
            parkedLeanRoll + (v._terrainRoll || 0) * (v.type === 'atv' ? 0.85 : 0.45),
            Math.min(1, dt * 5.2)
          );
        }
        // Steer handlebars, forks & front wheel smoothly with steer input / yaw rate (and turn into the lean when parked!)
        const frontSteerPivot = v.mesh?.userData?.frontSteerPivot;
        if (frontSteerPivot) {
          const absSpdB = Math.abs(v.forwardSpeed || 0);
          const spdSteerFade = THREE.MathUtils.clamp(1.0 - absSpdB / 46.0, 0.28, 1.0);
          const dirSignB = (v.forwardSpeed || 0) < -0.2 ? -1 : 1;
          const activeSteerCmd =
            v.driver && typeof v._steerInput === 'number'
              ? v._steerInput * 0.52 * spdSteerFade
              : THREE.MathUtils.clamp((v._yawRate || 0) * 0.32 * spdSteerFade * dirSignB, -0.52, 0.52);
          const targetSteerAngle = isParkedBike ? 0.34 : activeSteerCmd;
          v._frontSteerAngle = THREE.MathUtils.lerp(
            v._frontSteerAngle || 0,
            targetSteerAngle,
            Math.min(1, dt * 11.0)
          );
          frontSteerPivot.rotation.y = v._frontSteerAngle;
        }
        // Deploy kickstand when parked; fold smoothly along frame while riding
        const kickstandPivot = v.mesh?.userData?.kickstandPivot;
        if (kickstandPivot) {
          const targetKsX = isParkedBike ? 0.12 : 1.38;
          const targetKsZ = isParkedBike ? 0.56 : 0.0;
          kickstandPivot.rotation.x = THREE.MathUtils.lerp(
            kickstandPivot.rotation.x,
            targetKsX,
            Math.min(1, dt * 7.5)
          );
          kickstandPivot.rotation.z = THREE.MathUtils.lerp(
            kickstandPivot.rotation.z,
            targetKsZ,
            Math.min(1, dt * 7.5)
          );
        }
        syncMotoWheeliePose(v, this.world);
        if ((v._suspCompression || 0) > 0.002 && v.mesh) {
          v.mesh.position.y -= v._suspCompression;
        }

        // Show 3D Articulated Rider Model in 3rd-Person Chase View (or when driven by an AI bot)
        const riderGroup = v.mesh?.userData?.riderGroup;
        if (riderGroup) {
          const showRider = Boolean(
            (v.driver && (v.driver !== player || player.thirdPersonVehicle !== false)) ||
              v.npcDriver
          );
          riderGroup.visible = showRider;
          if (showRider) {
            const rollVal = v.roll || 0;
            riderGroup.rotation.z = rollVal * 0.28;
            riderGroup.position.x = -rollVal * (v.type === 'atv' ? 0.08 : 0.15);
            if (riderGroup.userData?.headPivot) {
              riderGroup.userData.headPivot.rotation.y = rollVal * 0.48;
            }
          }
        }
      } else if (!v.isEmplacement && v.type !== 'trebuchet') {
        // 3D Terrain & 1-Block Obstacle Pitch / Roll Alignment for Moving Tanks, APCs, AA & Tactical Cars
        if (Math.abs(v.forwardSpeed || 0) > 0.05 || (v.climbOffsetY || 0) > 0.01) {
          const fwdX = -Math.sin(v.yaw || 0);
          const fwdZ = -Math.cos(v.yaw || 0);
          const rightX = Math.cos(v.yaw || 0);
          const rightZ = -Math.sin(v.yaw || 0);
          const sampleSupportY = (sx, sz) => {
            const gy = this.world.getGroundHeightAt(sx, sz);
            const g = this.world.worldToGrid(sx, gy + 0.65, sz, _vehTmpGrid);
            const v0 = this.world.voxels.get(this.world.key(g.gx, g.gy, g.gz));
            const v1 = this.world.voxels.get(this.world.key(g.gx, g.gy + 1, g.gz));
            if (v0 && !v1 && !v0.isProp) {
              return Math.min(gy + 1.35, v0.maxY ?? gy + 1.25);
            }
            return gy;
          };
          const pSpanL = Math.max(1.2, (v.hullHalfLength || 2.8) * 0.75);
          const pSpanW = Math.max(0.8, (v.hullHalfWidth || 1.6) * 0.75);
          const frontY = sampleSupportY(v.pos.x + fwdX * pSpanL, v.pos.z + fwdZ * pSpanL);
          const rearY = sampleSupportY(v.pos.x - fwdX * pSpanL, v.pos.z - fwdZ * pSpanL);
          const rightY = sampleSupportY(v.pos.x + rightX * pSpanW, v.pos.z + rightZ * pSpanW);
          const leftY = sampleSupportY(v.pos.x - rightX * pSpanW, v.pos.z - rightZ * pSpanW);
          const targetPitch = THREE.MathUtils.clamp(
            Math.atan2(frontY - rearY, pSpanL * 2),
            -0.34,
            0.34
          );
          const targetRoll = THREE.MathUtils.clamp(
            Math.atan2(rightY - leftY, pSpanW * 2),
            -0.28,
            0.28
          );
          v.pitch = THREE.MathUtils.lerp(v.pitch || 0, targetPitch, Math.min(1, dt * 8.5));
          v.roll = THREE.MathUtils.lerp(v.roll || 0, targetRoll, Math.min(1, dt * 8.5));
        }
        // Damped 120mm cannon suspension recoil rocking (pitch/roll spring along turret firing axis)
        if (v._recoilPitch || v._recoilPitchVel || v._recoilRoll || v._recoilRollVel) {
          const rDt = Math.min(0.05, dt || 0.016);
          v._recoilPitchVel = (v._recoilPitchVel || 0) + (-34 * (v._recoilPitch || 0) - 6.4 * (v._recoilPitchVel || 0)) * rDt;
          v._recoilPitch = THREE.MathUtils.clamp((v._recoilPitch || 0) + v._recoilPitchVel * rDt, -0.18, 0.18);
          v._recoilRollVel = (v._recoilRollVel || 0) + (-34 * (v._recoilRoll || 0) - 6.4 * (v._recoilRollVel || 0)) * rDt;
          v._recoilRoll = THREE.MathUtils.clamp((v._recoilRoll || 0) + v._recoilRollVel * rDt, -0.18, 0.18);
          if (Math.abs(v._recoilPitch) < 0.0005 && Math.abs(v._recoilPitchVel) < 0.002) {
            v._recoilPitch = 0;
            v._recoilPitchVel = 0;
          }
          if (Math.abs(v._recoilRoll) < 0.0005 && Math.abs(v._recoilRollVel) < 0.002) {
            v._recoilRoll = 0;
            v._recoilRollVel = 0;
          }
        }
        v.mesh.position.copy(v.pos);
        v.mesh.rotation.set(
          (v.pitch || 0) + (v._recoilPitch || 0),
          v.yaw || 0,
          (v.roll || 0) + (v._recoilRoll || 0),
          'YXZ'
        );
      } else {
        v.mesh.position.copy(v.pos);
        v.mesh.rotation.y = v.yaw;
      }
      if (v.amrEngineSeizedTimer > 0) {
        v.amrEngineSeizedTimer = Math.max(0, v.amrEngineSeizedTimer - dt);
        v.forwardSpeed = (v.forwardSpeed || 0) * Math.max(0.2, 1 - dt * 4.5);
      }
      if (v.subsystems?.engine === 'FUEL_LEAK' && !v.dead) {
        if (typeof v.fuelPct !== 'number') v.fuelPct = 100;
        v.fuelPct = Math.max(0, v.fuelPct - 3.5 * dt);
        v._fuelLeakSmokeTimer = (v._fuelLeakSmokeTimer || 0) - dt;
        if (v._fuelLeakSmokeTimer <= 0 && this.world?.spawnDebris) {
          v._fuelLeakSmokeTimer = 0.28;
          const rearX = v.pos.x + Math.sin(v.yaw || 0) * 2.2;
          const rearZ = v.pos.z + Math.cos(v.yaw || 0) * 2.2;
          this.world.spawnDebris(tmpVec3(rearX, v.pos.y + 0.9, rearZ), COLOR_SMOKE_DARK, 2);
        }
      }
      if (v.amrEngineFireTimer > 0 && !v.dead) {
        const prevFire = v.amrEngineFireTimer;
        v.amrEngineFireTimer = Math.max(0, v.amrEngineFireTimer - dt);
        v.hp = Math.max(1, (v.hp || 100) - 24 * dt);
        if (Math.floor(prevFire * 2) !== Math.floor(v.amrEngineFireTimer * 2)) {
          this.world?.spawnDebris?.(
            tmpVec3(v.pos.x, v.pos.y + 1.25, v.pos.z),
            COLOR_SMOKE_DARK,
            2
          );
        }
      }
      v.turretPivot.rotation.y = v.turretYaw - v.yaw + Math.PI;
      if (v.barrelGroup && !v.isAircraft && v.type !== 'emplace_mortar' && v.type !== 'trebuchet') {
        const pLim = this.getVehiclePitchLimits(v);
        const clampedP = THREE.MathUtils.clamp(v.turretPitch || 0, pLim.min, pLim.max);
        v.barrelGroup.rotation.x = -clampedP;
      }
      const roofRwsPivot = v.mesh?.userData?.roofRwsPivot;
      if (roofRwsPivot && v.type === 'tank') {
        const rwsP = THREE.MathUtils.clamp(
          typeof v.roofRwsPitch === 'number' ? v.roofRwsPitch : v.turretPitch || 0,
          PITCH_LIMITS_TANK_ROOF_HMG.min,
          PITCH_LIMITS_TANK_ROOF_HMG.max
        );
        const rwsYaw = typeof v.roofRwsYaw === 'number' ? v.roofRwsYaw : v.turretYaw || 0;
        roofRwsPivot.rotation.order = 'YXZ';
        roofRwsPivot.rotation.y = rwsYaw - (v.turretYaw || 0);
        roofRwsPivot.rotation.x = -rwsP;
      }
    }

    // Solid Mass-Aware 2D OBB Vehicle-vs-Vehicle Collision & Ramming Solver (Zero Ghosting!)
    this.resolveGroundVehicleCollisions(dt, player);
    // Solid 3D Aircraft-vs-Aircraft Mid-Air & Runway Collision Solver (Planes & Helicopters!)
    this.resolveAircraftCollisions(dt, player);

    // Fast O(36) 3D Frustum & Fog-Horizon Visibility Culling across all multi-part vehicles & parked HQ aircraft!
    if (hasVehFrustum || player) {
      for (let vi = 0; vi < this.vehicles.length; vi++) {
        const v = this.vehicles[vi];
        if (!v || !v.mesh || v.dead || v.b2LockedUntilKills) continue;
        if (v === player?.activeVehicle || v.driver === player) {
          if (!v.mesh.visible) v.mesh.visible = true;
          continue;
        }
        const dxC = v.pos.x - camPosX;
        const dyC = v.pos.y - camPosY;
        const dzC = v.pos.z - camPosZ;
        const dSq = dxC * dxC + dyC * dyC + dzC * dzC;
        const isAirborneActive = Boolean(
          v.isAircraft && (v.driver || v.aiPilotActive || v.pos.y > 14.0)
        );
        const isParkedSmallMoto = Boolean(
          !v.driver &&
            !v.npcDriver &&
            (v.isWarehouseBike || v.type === 'bike' || v.type === 'atv')
        );
        const parkMotoDist = Math.min(1200, (playerInAir ? 360 : 165) * opticZoomScale);
        const maxSq = isAirborneActive
          ? maxAirborneVisDistSq
          : isParkedSmallMoto
          ? parkMotoDist * parkMotoDist
          : maxGroundVehVisDistSq;
        let showVeh = dSq <= maxSq;
        if (showVeh && hasVehFrustum && dSq > 52 * 52) {
          this._vehCullSphere.center.set(v.pos.x, v.pos.y + 2.2, v.pos.z);
          this._vehCullSphere.radius = v.isAircraft ? 24.0 : 12.5;
          showVeh = this._vehFrustum.intersectsSphere(this._vehCullSphere);
        }
        if (v.mesh.visible !== showVeh) {
          v.mesh.visible = showVeh;
        }
      }
    }

    // Update 3D spatial aircraft flyby engine audio & continuous ground/motorcycle engine audio
    if (player && (!player.activeVehicle || !player.activeVehicle.isAircraft)) {
      sound.updateAircraftEngineAudio?.(
        null,
        this.vehicles,
        player.pos,
        player.yaw || 0,
        false
      );
    }
    if (isDeployFlag || !player || player.dead) {
      sound.updateGroundVehicleEngineAudio?.(null, null, null, 0);
    } else {
      sound.updateGroundVehicleEngineAudio?.(
        player.activeVehicle && !player.activeVehicle.isAircraft ? player.activeVehicle : null,
        this.vehicles,
        player.pos,
        player.yaw || 0
      );
    }
  }

  getAircraftCollisionProfile(v) {
    const role = v.aircraftRole || '';
    if (role === 'b2_spirit' || role === 'gunship') {
      return { radiusXZ: 13.5, halfH: 3.4, mass: 75 };
    }
    if (v.isHelicopter || role === 'heli_transport' || role === 'heli_attack') {
      return { radiusXZ: 6.4, halfH: 2.8, mass: 11 };
    }
    if (v.isWrightFlyer || role === 'wright_flyer') {
      return { radiusXZ: 4.4, halfH: 2.0, mass: 2.5 };
    }
    // Fighters (F-15, F-22, Su-35) & CAS (A-10)
    return { radiusXZ: 6.2, halfH: 2.5, mass: 20 };
  }

  /**
   * Solid 3D Aircraft-vs-Aircraft Collision Solver (Planes & Helicopters — Mid-Air & Runway):
   * - Prevents aircraft from flying or taxiing through each other.
   * - Separates overlapping airframes inversely proportional to mass, applies roll/yaw knockback,
   *   metallic sparks, camera shake, and closing-speed-scaled collision damage (gentle runway bump
   *   at low speed; devastating mid-air impact at high jet closing speeds!).
   */
  resolveAircraftCollisions(dt, player) {
    const list = this.vehicles;
    if (!Array.isArray(list) || list.length < 2) return 0;
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    let collisionsResolved = 0;

    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      if (!a || a.dead || !a.isAircraft || a.b2LockedUntilKills) continue;
      const pA = this.getAircraftCollisionProfile(a);

      for (let j = i + 1; j < list.length; j++) {
        const b = list[j];
        if (!b || b.dead || !b.isAircraft || b.b2LockedUntilKills) continue;

        // Skip pairs of stationary unmanned HQ-parked aircraft
        const aSpd = Math.abs(a.forwardSpeed || 0);
        const bSpd = Math.abs(b.forwardSpeed || 0);
        if (!a.driver && !a.npcDriver && !b.driver && !b.npcDriver && aSpd < 0.6 && bSpd < 0.6) {
          continue;
        }

        const pB = this.getAircraftCollisionProfile(b);
        const dx = b.pos.x - a.pos.x;
        const dy = b.pos.y - a.pos.y;
        const dz = b.pos.z - a.pos.z;
        const sumH = pA.halfH + pB.halfH;
        const absDy = Math.abs(dy);
        if (absDy >= sumH) continue;

        const sumR = pA.radiusXZ + pB.radiusXZ;
        const distXZSq = dx * dx + dz * dz;
        if (distXZSq >= sumR * sumR) continue;

        const distXZ = Math.sqrt(distXZSq);
        const penXZ = sumR - distXZ;
        const penY = sumH - absDy;

        // Choose minimum separation axis (horizontal vs vertical)
        let nx = 0;
        let ny = 0;
        let nz = 0;
        let pen = 0;
        if (penY < penXZ * 0.72) {
          ny = dy >= 0 ? 1 : -1;
          pen = penY;
        } else if (distXZ > 0.001) {
          nx = dx / distXZ;
          nz = dz / distXZ;
          pen = penXZ;
        } else {
          nx = 1;
          pen = sumR;
        }

        // Mass-weighted push-out (heavier airframe budges less)
        const invA = 1 / pA.mass;
        const invB = 1 / pB.mass;
        const invSum = invA + invB;
        const sepA = (pen + 0.15) * (invA / invSum);
        const sepB = (pen + 0.15) * (invB / invSum);

        a.pos.x -= nx * sepA;
        a.pos.y -= ny * sepA;
        a.pos.z -= nz * sepA;
        b.pos.x += nx * sepB;
        b.pos.y += ny * sepB;
        b.pos.z += nz * sepB;

        // Keep aircraft above ground after vertical push-out
        if (this.world?.getGroundHeightAt) {
          const gA = this.world.getGroundHeightAt(a.pos.x, a.pos.z) + (a.isHelicopter ? 0.5 : 0.2);
          const gB = this.world.getGroundHeightAt(b.pos.x, b.pos.z) + (b.isHelicopter ? 0.5 : 0.2);
          if (a.pos.y < gA) a.pos.y = gA;
          if (b.pos.y < gB) b.pos.y = gB;
        }

        if (a.mesh) a.mesh.position.copy(a.pos);
        if (b.mesh) b.mesh.position.copy(b.pos);
        collisionsResolved++;

        // Compute 3D closing velocity
        const aPitch = a.pitch || 0;
        const bPitch = b.pitch || 0;
        const aCosP = Math.cos(aPitch);
        const bCosP = Math.cos(bPitch);
        const aVx = -Math.sin(a.yaw || 0) * aCosP * (a.forwardSpeed || 0);
        const aVy = Math.sin(aPitch) * (a.forwardSpeed || 0) + (a.vy || 0);
        const aVz = -Math.cos(a.yaw || 0) * aCosP * (a.forwardSpeed || 0);
        const bVx = -Math.sin(b.yaw || 0) * bCosP * (b.forwardSpeed || 0);
        const bVy = Math.sin(bPitch) * (b.forwardSpeed || 0) + (b.vy || 0);
        const bVz = -Math.cos(b.yaw || 0) * bCosP * (b.forwardSpeed || 0);

        const rvx = aVx - bVx;
        const rvy = aVy - bVy;
        const rvz = aVz - bVz;
        const closingSpd = Math.max(0, rvx * nx + rvy * ny + rvz * nz);
        const relSpd = Math.hypot(rvx, rvy, rvz);
        const impactSpd = Math.max(closingSpd, relSpd * 0.45);

        // Damp speed & apply physical roll/yaw knockback
        if (impactSpd > 3.5) {
          const damp = Math.max(0.55, 1.0 - Math.min(0.42, impactSpd * 0.008));
          a.forwardSpeed = (a.forwardSpeed || 0) * damp;
          b.forwardSpeed = (b.forwardSpeed || 0) * damp;
          const kick = Math.min(0.65, impactSpd * 0.012);
          a.roll = (a.roll || 0) + (nx >= 0 ? -kick : kick) * (invA / invSum) * 2;
          b.roll = (b.roll || 0) + (nx >= 0 ? kick : -kick) * (invB / invSum) * 2;
        }

        // Cooldown-gated impact effects & damage (0.45s per airframe)
        const canHitA = nowMs - (a._lastAirCollideMs || 0) > 450;
        const canHitB = nowMs - (b._lastAirCollideMs || 0) > 450;
        if (impactSpd > 6.5 && (canHitA || canHitB)) {
          a._lastAirCollideMs = nowMs;
          b._lastAirCollideMs = nowMs;

          const midPos = tmpVec3((a.pos.x + b.pos.x) * 0.5, (a.pos.y + b.pos.y) * 0.5, (a.pos.z + b.pos.z) * 0.5);
          if (this.world?.spawnDebris) {
            this.world.spawnDebris(midPos, COLOR_ERA_SPARK, impactSpd > 32 ? 12 : 5);
          }
          if (player && (a === player.activeVehicle || b === player.activeVehicle)) {
            player.addShake?.(Math.min(0.95, 0.2 + impactSpd * 0.018));
            sound.playExplosion?.(midPos, player.pos, 0.35 + Math.min(0.65, impactSpd * 0.012));
          }

          // Low-speed runway/apron bump (< 14 m/s): harmless scrape; Mid-air impact (>= 14 m/s): real collision damage!
          if (impactSpd >= 14.0) {
            const baseDmg = Math.round((impactSpd - 10) * 16.5);
            const dmgToA = Math.round(baseDmg * (pB.mass / (pA.mass + pB.mass)) * 2.0);
            const dmgToB = Math.round(baseDmg * (pA.mass / (pA.mass + pB.mass)) * 2.0);
            const aName = a.driver ? 'YOU' : a.npcDriver?.name || a.name || 'AIRCRAFT';
            const bName = b.driver ? 'YOU' : b.npcDriver?.name || b.name || 'AIRCRAFT';
            if (dmgToA > 0 && !a.dead) {
              this.damageVehicle(a, dmgToA, bName, b.team, null, false, 'MID-AIR COLLISION');
            }
            if (dmgToB > 0 && !b.dead) {
              this.damageVehicle(b, dmgToB, aName, a.team, null, false, 'MID-AIR COLLISION');
            }
          }
        }
      }
    }
    return collisionsResolved;
  }

  /**
   * Returns physical collision footprint (half-width, half-length, broad-phase radius) & mass (metric tons)
   * for solid 2D OBB Vehicle-vs-Vehicle collision & ramming physics.
   */
  getVehicleCollisionProfile(v) {
    const t = v.type;
    if (t === 'tank') return { mass: 65, hw: 2.05, hl: 3.95, rad: 4.55 };
    if (t === 'apc' || t === 'aa') return { mass: 20, hw: 1.65, hl: 3.55, rad: 4.0 };
    if (t === 'truck_transport') return { mass: 12, hw: 1.55, hl: 3.85, rad: 4.2 };
    if (t === 'humvee') return { mass: 3.8, hw: 1.35, hl: 2.65, rad: 3.05 };
    if (t === 'trex_mount') return { mass: 9.0, hw: 1.45, hl: 3.2, rad: 3.6 };
    if (t === 'atv') return { mass: 0.6, hw: 0.85, hl: 1.3, rad: 1.6 };
    if (t === 'bike') return { mass: 0.35, hw: 0.58, hl: 1.18, rad: 1.35 };
    if (t === 'warhorse' || t === 'raptor_mount') return { mass: 0.75, hw: 0.72, hl: 1.45, rad: 1.65 };
    return { mass: 3.0, hw: 1.25, hl: 2.35, rad: 2.75 };
  }

  /**
   * Solid Mass-Aware 2D OBB (Separating Axis Theorem) Vehicle-vs-Vehicle Collision & Ramming Solver:
   * - Prevents any ground vehicle (enemy jeep, truck, APC, tank, bike) from ever ghosting through another hull.
   * - Separates overlapping vehicles inversely proportional to mass (65t Tank barely budges while 3.8t Jeep is pushed cleanly aside).
   * - Applies realistic closing-velocity damping/bounce, metallic impact sparks, camera shake, and high-speed heavy-vs-light ram damage!
   */
  resolveGroundVehicleCollisions(dt, player) {
    const list = this.vehicles;
    if (!Array.isArray(list) || list.length < 2) return 0;
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    let collisionsResolved = 0;

    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      if (!a || a.dead || a.isAircraft || a.isEmplacement || a.type === 'trebuchet') continue;
      const pA = this.getVehicleCollisionProfile(a);
      const aYaw = a.yaw || 0;
      const aFwdX = -Math.sin(aYaw);
      const aFwdZ = -Math.cos(aYaw);
      const aRightX = Math.cos(aYaw);
      const aRightZ = -Math.sin(aYaw);

      for (let j = i + 1; j < list.length; j++) {
        const b = list[j];
        if (!b || b.dead || b.isAircraft || b.isEmplacement || b.type === 'trebuchet') continue;
        if (Math.abs((a.pos.y || 0) - (b.pos.y || 0)) > 3.2) continue;

        const pB = this.getVehicleCollisionProfile(b);
        const dx = b.pos.x - a.pos.x;
        const dz = b.pos.z - a.pos.z;
        const maxRad = pA.rad + pB.rad;
        if (dx * dx + dz * dz > maxRad * maxRad) continue;

        const bYaw = b.yaw || 0;
        const bFwdX = -Math.sin(bYaw);
        const bFwdZ = -Math.cos(bYaw);
        const bRightX = Math.cos(bYaw);
        const bRightZ = -Math.sin(bYaw);

        // 4-axis 2D OBB Separating Axis Theorem (zero allocations)
        let minOverlap = Infinity;
        let sepNx = 1;
        let sepNz = 0;
        let separated = false;

        for (let axisIdx = 0; axisIdx < 4; axisIdx++) {
          const ax = axisIdx === 0 ? aRightX : axisIdx === 1 ? aFwdX : axisIdx === 2 ? bRightX : bFwdX;
          const az = axisIdx === 0 ? aRightZ : axisIdx === 1 ? aFwdZ : axisIdx === 2 ? bRightZ : bFwdZ;
          const projCenter = dx * ax + dz * az;
          const extA =
            pA.hw * Math.abs(aRightX * ax + aRightZ * az) +
            pA.hl * Math.abs(aFwdX * ax + aFwdZ * az);
          const extB =
            pB.hw * Math.abs(bRightX * ax + bRightZ * az) +
            pB.hl * Math.abs(bFwdX * ax + bFwdZ * az);
          const overlap = extA + extB - Math.abs(projCenter);
          if (overlap <= 0) {
            separated = true;
            break;
          }
          if (overlap < minOverlap) {
            minOverlap = overlap;
            const sign = projCenter >= 0 ? 1 : -1;
            sepNx = ax * sign;
            sepNz = az * sign;
          }
        }
        if (separated || !Number.isFinite(minOverlap) || minOverlap <= 0.001) continue;

        collisionsResolved++;
        const invA = 1 / pA.mass;
        const invB = 1 / pB.mass;
        const invSum = invA + invB;
        const pushA = minOverlap * (invA / invSum);
        const pushB = minOverlap * (invB / invSum);

        a.pos.x -= sepNx * pushA;
        a.pos.z -= sepNz * pushA;
        b.pos.x += sepNx * pushB;
        b.pos.z += sepNz * pushB;

        if (this.world && typeof this.world.getGroundHeightAt === 'function') {
          if (!a._motoAirborne) a.pos.y = this.world.getGroundHeightAt(a.pos.x, a.pos.z);
          if (!b._motoAirborne) b.pos.y = this.world.getGroundHeightAt(b.pos.x, b.pos.z);
        }
        if (a.mesh) a.mesh.position.copy(a.pos);
        if (b.mesh) b.mesh.position.copy(b.pos);

        // Relative closing speed along separation normal (from A -> B)
        const vAx = aFwdX * (a.forwardSpeed || 0);
        const vAz = aFwdZ * (a.forwardSpeed || 0);
        const vBx = bFwdX * (b.forwardSpeed || 0);
        const vBz = bFwdZ * (b.forwardSpeed || 0);
        const relClosing = (vAx - vBx) * sepNx + (vAz - vBz) * sepNz;

        if (relClosing > 0.35) {
          const restitution = 0.18;
          const jImp = ((1 + restitution) * relClosing) / invSum;
          const dvA = jImp * invA;
          const dvB = jImp * invB;
          const dotAFwd = aFwdX * sepNx + aFwdZ * sepNz;
          const dotBFwd = bFwdX * sepNx + bFwdZ * sepNz;
          a.forwardSpeed = (a.forwardSpeed || 0) - dvA * dotAFwd;
          b.forwardSpeed = (b.forwardSpeed || 0) + dvB * dotBFwd;

          // AI unstuck reverse nudge when an AI car hits a heavier vehicle head-on
          if (a.npcDriver && !a.driver && pB.mass >= pA.mass) {
            a._aiStuckReverseTimer = Math.max(a._aiStuckReverseTimer || 0, 1.3);
          }
          if (b.npcDriver && !b.driver && pA.mass >= pB.mass) {
            b._aiStuckReverseTimer = Math.max(b._aiStuckReverseTimer || 0, 1.3);
          }

          // High-speed impact feedback (sparks, shake, and heavy-vs-light hostile ram/crush damage!)
          if (relClosing >= 5.0) {
            const pairCooldownOk =
              !a._lastVehImpactMs ||
              nowMs - a._lastVehImpactMs > 450 ||
              !b._lastVehImpactMs ||
              nowMs - b._lastVehImpactMs > 450;
            if (pairCooldownOk) {
              a._lastVehImpactMs = nowMs;
              b._lastVehImpactMs = nowMs;
              const midX = (a.pos.x + b.pos.x) * 0.5;
              const midY = Math.max(a.pos.y, b.pos.y) + 1.1;
              const midZ = (a.pos.z + b.pos.z) * 0.5;
              this.world?.spawnDebris?.(tmpVec3(midX, midY, midZ), COLOR_ERA_SPARK, 6);
              if (player && (a.driver === player || b.driver === player)) {
                player.addShake?.(Math.min(0.45, relClosing * 0.028));
                sound.playShieldBlock?.(0, 0);
              }

              // Hostile heavy armor crushing light vehicle (e.g., 65t Tank slamming a 3.8t enemy Jeep/Bike/Truck!)
              if (a.team !== b.team && relClosing >= 6.5) {
                const ratioAB = pA.mass / pB.mass;
                const ratioBA = pB.mass / pA.mass;
                if (ratioAB >= 2.8) {
                  const ramDmg = Math.min(480, Math.round(relClosing * 20));
                  const atkName = a.driver === player ? player.name || 'PLAYER' : a.npcDriver?.name || a.name;
                  this.damageVehicle(
                    b,
                    ramDmg,
                    atkName,
                    a.team,
                    'HEAVY ARMOR RAM CRUSH',
                    player?.onKillEvent || null,
                    a.driver === player ? player.onAwardXp : null,
                    a.pos
                  );
                } else if (ratioBA >= 2.8) {
                  const ramDmg = Math.min(480, Math.round(relClosing * 20));
                  const atkName = b.driver === player ? player.name || 'PLAYER' : b.npcDriver?.name || b.name;
                  this.damageVehicle(
                    a,
                    ramDmg,
                    atkName,
                    b.team,
                    'HEAVY ARMOR RAM CRUSH',
                    player?.onKillEvent || null,
                    b.driver === player ? player.onAwardXp : null,
                    b.pos
                  );
                }
              }
            }
          }
        }
      }
    }
    return collisionsResolved;
  }

  /**
   * Checks if a moving Tank (`M1A2 Abrams` / `T-90M`), 8x8 APC (`LAV-25` / `BTR-82A`),
   * Tactical Car (`M1151 Humvee` / `GAZ Tigr`), Motorcycle/ATV, or Cavalry Warhorse (`warhorse`)
   * runs over / tramples enemy soldiers in its oriented footprint.
   */
  checkVehicleRoadkills(v, player, botManager) {
    if (v.dead) return;
    const nowMs = performance.now();
    const fwdX = -Math.sin(v.yaw);
    const fwdZ = -Math.cos(v.yaw);
    const rightX = Math.cos(v.yaw);
    const rightZ = -Math.sin(v.yaw);
    const moveSign = Math.sign(v.forwardSpeed) || 1;
    const absSpd = Math.abs(v.forwardSpeed || 0);
    const isHorse = v.type === 'warhorse';
    const isDino = v.type === 'trex_mount' || v.type === 'raptor_mount';
    // Warhorse Cavalry Trample Hitbox covers the full barded war-steed chest, shoulders & front hooves (1.05m half-width x 1.65m half-length)
    const halfW = isHorse
      ? 1.05
      : isDino
      ? 1.35
      : (v.hullHalfWidth || 1.65) + 0.42;
    const halfL = isHorse
      ? 1.65
      : isDino
      ? 2.15
      : (v.hullHalfLength || 3.1) + 0.52;

    const attackerName =
      v.driver === player && player
        ? player.name
        : v.npcDriver
        ? `${v.npcDriver.name} [${v.type.toUpperCase()}]`
        : v.name;
    const attackerTeam = v.team;
    const roadkillWeapon = isHorse
      ? 'CAVALRY WARHORSE TRAMPLE'
      : isDino
      ? 'THEROPOD STAMPEDE TRAMPLE'
      : v.type === 'tank'
      ? 'ROADKILL (TANK TRACKS)'
      : v.type === 'apc'
      ? 'ROADKILL (8x8 ARMOR)'
      : v.type === 'bike' || v.type === 'atv'
      ? 'ROADKILL (MOTO/ATV)'
      : 'ROADKILL (HUMVEE/TIGR)';
    // Mount & Blade Cavalry Charge Trample Damage scales with Warhorse gait speed:
    // - Trot/Canter (3.0..7.2 m/s): 75..125 DMG + Heavy Hoof Knockback
    // - Full Gallop Charge (>= 7.2 m/s / 26+ km/h): 165 DMG lethal warhorse trample crush!
    const trampleDamage = isHorse
      ? Math.round(THREE.MathUtils.clamp(55 + absSpd * 14.5, 75, 175))
      : 160;
    const onKillCb =
      (player && (player.onKillEvent || player.onKill)) || this.onKill || null;

    // 1. Check enemy NPCs in the vehicle's path via SpatialGrid2D (or friendly NPCs if human driver has Friendly Fire ON)
    if (botManager && botManager.bots) {
      const allowFriendlyRoadkill = Boolean(
        v.driver === player && player && player.friendlyFireEnabled
      );
      const testBotRoadkill = (bot) => {
        if (
          bot.dead ||
          bot.drivingVehicle ||
          bot.ridingVehicle ||
          bot.parachuting ||
          (bot.team === v.team && !allowFriendlyRoadkill)
        ) {
          return;
        }
        if (bot._lastTrampleHitMs && nowMs - bot._lastTrampleHitMs < 480) {
          return;
        }
        const dy = Math.abs(bot.pos.y - v.pos.y);
        if (dy > 2.6) return;

        const dx = bot.pos.x - v.pos.x;
        const dz = bot.pos.z - v.pos.z;
        const longitudinal = dx * fwdX + dz * fwdZ;
        const lateral = dx * rightX + dz * rightZ;

        if (Math.abs(lateral) <= halfW && Math.abs(longitudinal) <= halfL) {
          // Ensure soldier is in front of or underneath the moving hull / hooves
          if (longitudinal * moveSign < -halfL * 0.65) return;
          bot._lastTrampleHitMs = nowMs;

          // Knock body forward & aside using smooth Newtonian velocity impulse (zero 1-frame position teleport!)
          const pushSide = lateral >= 0 ? 1 : -1;
          if (typeof bot.velX === 'number') {
            bot.velX = fwdX * moveSign * (isHorse ? 11.5 : 10.5) + rightX * pushSide * 6.2;
            bot.velZ = fwdZ * moveSign * (isHorse ? 11.5 : 10.5) + rightZ * pushSide * 6.2;
          }

          if (bot.downed) {
            // Running over / trampling an already downed enemy finishes them immediately under tracks/hooves
            bot.bleedOutTimer = Math.min(bot.bleedOutTimer || 0.1, 0.05);
            return;
          }

          this.world.spawnDebris(
            tmpVec3(bot.pos.x, bot.pos.y + 0.9, bot.pos.z),
            COLOR_BLOOD,
            5
          );
          if (isHorse) {
            const distToListener = player ? player.pos.distanceTo(v.pos) : 0;
            sound.playShieldBlock?.(distToListener, 0);
          }

          const isFriendlyVictim = bot.team === v.team;
          const prevDead = bot.dead || bot.downed;
          botManager.damageBot(
            bot,
            trampleDamage,
            attackerName,
            attackerTeam,
            roadkillWeapon,
            false,
            onKillCb,
            v.driver === player && player ? player.onAwardXp : null
          );
          const didEliminate = !prevDead && (bot.dead || bot.downed);

          if (v.driver === player && player) {
            player.addShake(isHorse ? 0.18 : 0.26);
            events.emit('hitmarker:show', {
              type: didEliminate ? 'kill' : 'hit',
              label: isFriendlyVictim
                ? '⚠️ TEAMKILL! (-$0.10 / -10¢)'
                : isHorse
                ? didEliminate
                  ? `🐎 CAVALRY TRAMPLE! (${trampleDamage} DMG)`
                  : `🐎 HOOF TRAMPLE! (+${trampleDamage} DMG)`
                : 'ROADKILL!'
            });
            if (player.onHitMarker && !player.onHitMarker._isEventsBridge) {
              player.onHitMarker(didEliminate ? 'kill' : 'hit');
            }
            if (!isFriendlyVictim && didEliminate) {
              player.kills = (player.kills || 0) + 1;
              player.score = (player.score || 0) + 150;
              const rkReason = isHorse
                ? `🐎 CAVALRY WARHORSE TRAMPLE! (${bot.name})`
                : `🛞 ROADKILL! (${bot.name})`;
              events.emit('xp:awarded', { amount: 150, reason: rkReason });
              if (player.onAwardXp && !player.onAwardXp._isEventsBridge) {
                player.onAwardXp(150, rkReason);
              }
            }
          } else if (v.npcDriver && !isFriendlyVictim && didEliminate) {
            v.npcDriver.kills = (v.npcDriver.kills || 0) + 1;
            v.npcDriver.score = (v.npcDriver.score || 0) + 150;
          }

          const roadkillPayload = {
            vehicleId: v.id,
            vehicleType: v.type,
            driver: attackerName,
            team: v.team,
            victim: bot.name,
            speedMs: Number(Math.abs(v.forwardSpeed).toFixed(1)),
            speedKmh: Math.round(Math.abs(v.forwardSpeed) * 3.6)
          };
          events.emit('telemetry:event', {
            type: 'VEHICLE_ROADKILL',
            payload: roadkillPayload
          });
          if (botManager.onTelemetryEvent && !botManager.onTelemetryEvent._isEventsBridge) {
            botManager.onTelemetryEvent('VEHICLE_ROADKILL', roadkillPayload);
          }
        }
      };

      const queryR = Math.hypot(halfW, halfL) + 0.5;
      if (botManager.spatialGrid && botManager.spatialGrid.count > 0) {
        if (!allowFriendlyRoadkill && botManager.teamGrid) {
          const enemyGrid = botManager.teamGrid[v.team === 'US' ? 'RU' : 'US'];
          if (enemyGrid) enemyGrid.forEachInRadius(v.pos.x, v.pos.z, queryR, testBotRoadkill);
        } else {
          botManager.spatialGrid.forEachInRadius(v.pos.x, v.pos.z, queryR, testBotRoadkill);
        }
      } else {
        for (const bot of botManager.bots) {
          testBotRoadkill(bot);
        }
      }
    }

    // 2. Check opposing human player on foot
    if (
      player &&
      !player.dead &&
      !player.downed &&
      !player.activeVehicle &&
      player.team !== v.team
    ) {
      const dy = Math.abs(player.pos.y - v.pos.y);
      const dx = player.pos.x - v.pos.x;
      const dz = player.pos.z - v.pos.z;
      const longitudinal = dx * fwdX + dz * fwdZ;
      const lateral = dx * rightX + dz * rightZ;
      if (dy <= 2.6 && Math.abs(lateral) <= halfW && Math.abs(longitudinal) <= halfL) {
        if (longitudinal * moveSign >= -halfL * 0.65) {
          const pushSide = lateral >= 0 ? 1 : -1;
          if (player.vel) {
            player.vel.x += fwdX * moveSign * 10.5 + rightX * pushSide * 6.0;
            player.vel.y = Math.max(player.vel.y || 0, 3.2);
            player.vel.z += fwdZ * moveSign * 10.5 + rightZ * pushSide * 6.0;
          }
          player.takeDamage(150, attackerName, attackerTeam, roadkillWeapon, onKillCb, v.pos);
        }
      }
    }
  }

  /**
   * Animates 3D aircraft control surfaces (ailerons, elevator, rudders) and spawns wingtip vortex
   * contrail puffs during high-G banked turns.
   */
  updateAircraftControlSurfacesAndVortices(v, dt, rollInput = 0, pitchInput = 0, yawRateInput = 0) {
    const cs = v.controlSurfaces || v.mesh?.userData?.controlSurfaces;
    if (cs) {
      const aileronDeflect = THREE.MathUtils.clamp(rollInput * 0.55, -0.45, 0.45);
      if (cs.leftAileron) cs.leftAileron.rotation.x = aileronDeflect;
      if (cs.rightAileron) cs.rightAileron.rotation.x = -aileronDeflect;
      if (cs.elevator) {
        cs.elevator.rotation.x = THREE.MathUtils.clamp(-pitchInput * 0.65, -0.48, 0.48);
      }
      if (Array.isArray(cs.rudders)) {
        const rudderDeflect = THREE.MathUtils.clamp(-yawRateInput * 0.5, -0.42, 0.42);
        for (const r of cs.rudders) {
          r.rotation.y = rudderDeflect;
        }
      }
    }

    // Spawn subtle white wingtip vapor vortex puffs when banking hard (> 26 deg) in flight
    const bankMag = Math.abs(v.roll || 0);
    if ((v.driver || v.aiPilotActive) && bankMag > 0.45 && (v.forwardSpeed || 0) > 38 && this.world?.spawnDebris) {
      v.vortexTimer = (v.vortexTimer || 0) - dt;
      if (v.vortexTimer <= 0) {
        v.vortexTimer = 0.065;
        const span = cs?.wingSpan || 5.5;
        const q = v.mesh.quaternion;
        for (const side of [-1, 1]) {
          _wingtipOffsetScratch.set(side * span, 1.35, 0.85).applyQuaternion(q);
          this.world.spawnDebris(
            tmpVec3(
              v.pos.x + _wingtipOffsetScratch.x,
              v.pos.y + _wingtipOffsetScratch.y,
              v.pos.z + _wingtipOffsetScratch.z
            ),
            COLOR_VORTEX_WHITE,
            1
          );
        }
      }
    }
  }

  /**
   * 3D Flight & AI Dogfight / CAS Loop for Combat Aircraft:
   * - Human-piloted aircraft are steered by `VehicleControl.js` and synced here.
   * - Enemy aircraft launch into 3D air combat patrols over the valley with a smooth runway takeoff roll & climb.
   * - ALL Friendly aircraft (A-10C CAS, F-15EX/F-22A Strike Fighter, AC-130J Gunship) remain parked on the
   *   friendly Airfield Runway for walk-up [E] takeoff (or instant [9] Mid-Air Sortie Call-In) so they never
   *   disappear while a player is running toward them!
   */
  updateAircraftAiAndPhysics(v, dt, player, botManager, onDeployMenu = false) {
    if (v.isHelicopter && v.mesh?.userData) {
      const isLiveHeli = Boolean(
        v.driver || v.remoteDriverId || v.aiPilotActive || Math.abs(v.forwardSpeed || 0) > 0.5
      );
      v._rotorSpinSpeed = THREE.MathUtils.lerp(
        v._rotorSpinSpeed || 0,
        isLiveHeli ? 28.0 : 3.2,
        Math.min(1, dt * (isLiveHeli ? 3.5 : 1.2))
      );
      const dRot = v._rotorSpinSpeed * dt;
      if (v.mesh.userData.mainRotorHub) {
        v.mesh.userData.mainRotorHub.rotation.y += dRot;
      }
      if (v.mesh.userData.coaxUpperRotorHub) {
        v.mesh.userData.coaxUpperRotorHub.rotation.y -= dRot;
      }
      if (v.mesh.userData.tailRotorHub) {
        v.mesh.userData.tailRotorHub.rotation.x += dRot * 1.85;
      }
    }
    if (v.aircraftRole === 'gunship' && v.wheels && (v.driver || v.remoteDriverId || v.aiPilotActive)) {
      for (const prop of v.wheels) {
        prop.rotation.z += dt * 22;
      }
    }
    if (
      v.aircraftRole === 'wright_flyer' &&
      v.mesh?.userData?.wrightProps &&
      (v.driver || v.remoteDriverId || v.aiPilotActive)
    ) {
      for (const prop of v.mesh.userData.wrightProps) {
        prop.rotation.z += dt * 20 * (prop.userData.spinDir || 1);
      }
    }

    // Automatic AN/AAQ-24 DIRCM / Stealth RAM Jammer for Heavy Gunship (AC-130J) & Northrop B-2A Spirit Stealth Bomber
    if (
      (v.aircraftRole === 'gunship' || v.aircraftRole === 'b2_spirit' || v.isStealthAircraft) &&
      (v.driver || v.aiPilotActive) &&
      (v.flareCooldown || 0) <= 0 &&
      this.world &&
      Array.isArray(this.world.projectiles)
    ) {
      for (const p of this.world.projectiles) {
        if (p.type === 'a2a_missile' && p.targetVehicle === v && p.mesh) {
          const dSq = p.mesh.position.distanceToSquared(v.pos);
          if (dSq < 320 * 320) {
            // Only trigger passive auto-spoof on player gunships if an explicit DIRCM/Stealth pod is equipped,
            // and use realistic 14s–18s AI flare reload windows so F-15 follow-up AIM-120D shots reliably splash targets!
            if (v.driver === player && v.aircraftRole === 'gunship' && !v.hasExplicitAutoDircmPod) {
              continue;
            }
            v.flareActiveTimer = 3.8;
            v.flareCooldown = v.driver
              ? v.aircraftRole === 'b2_spirit'
                ? 9.0
                : 12.0
              : v.aircraftRole === 'b2_spirit'
              ? 14.0
              : 18.0;
            p.targetVehicle = null;
            this.world.spawnDebris(
              tmpVec3(v.pos.x, v.pos.y - 1.5, v.pos.z),
              v.aircraftRole === 'b2_spirit' ? COLOR_B2_CYAN : COLOR_FLARE_GOLD,
              8
            );
            if (v.driver === player && player?.onAwardXp) {
              player.onAwardXp(
                0,
                v.aircraftRole === 'b2_spirit'
                  ? '🦇 B-2 SPIRIT PASSIVE RAM STEALTH SPOOFED INCOMING SAM LOCK!'
                  : '✨ AC-130J AUTO-DIRCM FLARES DEPLOYED — INCOMING SAM SPOOFED!'
              );
            }
            break;
          }
        }
      }
    }

    if (v.driver || v.remoteDriverId) {
      v.mesh.position.copy(v.pos);
      v.mesh.rotation.set(v.pitch || 0, v.yaw || 0, v.roll || 0, 'YXZ');
      return;
    }

    // Active Tactical Helicopter Ride / Airlift Dispatch (flying to player rooftop/ground pickup, holding at LZ, or departing RTB)
    if (v.isHelicopter && v.rideTask && v.rideTask.active) {
      this.stepAiHeliRide(v, dt, player);
      v.turretYaw = v.yaw;
      v.mesh.position.copy(v.pos);
      v.mesh.rotation.set(v.pitch || 0, v.yaw || 0, v.roll || 0, 'YXZ');
      return;
    }

    // If an unmanned aircraft was shot down (or the pilot ejected via [E]), continue its burning Mayday spiral until it crashes into the ground!
    if (v.isShotDown) {
      v.shotDownTimer = (v.shotDownTimer || 14.0) - dt;
      const spinDir = v.shotDownSpinDir || 1;
      v.pitch = THREE.MathUtils.lerp(v.pitch || 0, -0.78, dt * 2.4);
      v.roll = (v.roll || 0) + spinDir * 3.5 * dt;
      v.yaw = (v.yaw || 0) + spinDir * 1.45 * dt;
      v.forwardSpeed = THREE.MathUtils.lerp(v.forwardSpeed || 45, 52, dt * 1.2);

      v.shotDownSmokeTimer = (v.shotDownSmokeTimer || 0) - dt;
      if (v.shotDownSmokeTimer <= 0 && this.world?.spawnDebris) {
        v.shotDownSmokeTimer = 0.06;
        this.world.spawnDebris(
          tmpVec3(v.pos.x, v.pos.y, v.pos.z),
          Math.random() < 0.45 ? COLOR_SMOKE_RED : COLOR_SMOKE_DARK,
          3
        );
      }

      const cosP = Math.cos(v.pitch);
      const vx = -Math.sin(v.yaw) * cosP * v.forwardSpeed;
      const vy = Math.sin(v.pitch) * v.forwardSpeed - 18.0;
      const vz = -Math.cos(v.yaw) * cosP * v.forwardSpeed;
      const maxAiAirX = VEHICLE_STATS.AIRSPACE_MAX_X || 4600;
      const maxAiAirZ = VEHICLE_STATS.AIRSPACE_MAX_Z || 3400;
      v.pos.x = THREE.MathUtils.clamp(v.pos.x + vx * dt, -maxAiAirX, maxAiAirX);
      v.pos.z = THREE.MathUtils.clamp(v.pos.z + vz * dt, -maxAiAirZ, maxAiAirZ);
      v.pos.y += vy * dt;

      const groundH = this.world.getGroundHeightAt(v.pos.x, v.pos.z);
      const hitBuildingCrash =
        v.pos.y < 132.0 && this.checkAircraftBuildingCollisionAt(v.pos.x, v.pos.y, v.pos.z, 3.2, 2.4);
      if (v.pos.y <= groundH + 2.4 || hitBuildingCrash || v.shotDownTimer <= 0) {
        if (!hitBuildingCrash) v.pos.y = groundH;
        this.finalizeShotDownCrash(v);
        return;
      }
      v.mesh.position.copy(v.pos);
      v.mesh.rotation.set(v.pitch || 0, v.yaw || 0, v.roll || 0, 'YXZ');
      return;
    }

    const playerTeam = (player && player.team) || 'US';
    // Check active FALCON Air Wing Squad Order (or Team Commander Order) for this aircraft's faction!
    const falconOrder =
      (botManager?.squadOrders?.[v.team]?.FALCON &&
      botManager.squadOrders[v.team].FALCON.timer > 0
        ? botManager.squadOrders[v.team].FALCON
        : null) ||
      (botManager?.commanderOrders?.[v.team] && botManager.commanderOrders[v.team].timer > 0
        ? botManager.commanderOrders[v.team]
        : null);
    const hasActiveFalconOrder = Boolean(
      falconOrder && falconOrder.timer > 0 && falconOrder.action !== 'AUTO'
    );
    const playerNearRunwayPlane = Boolean(
      player &&
        !player.dead &&
        v.team === playerTeam &&
        !v.aiPilotActive &&
        player.pos.distanceToSquared(v.pos) <= 36 * 36
    );
    // Enemy aircraft auto-sortie; Friendly FALCON Air Wing jets/gunships ALSO scramble when ordered via FALCON / ALL Command!
    // NOTE: Never hijack Transport Helicopters (`heli_transport`), active Ride helicopters (`v.rideTask?.active`),
    // or helicopters parked by the player on a skyscraper rooftop (`v.parkedByPlayer`)!
    const shouldAutoSortie =
      !v.isSecretAircraft &&
      !v.parkedByPlayer &&
      !(v.rideTask && v.rideTask.active) &&
      (v.team !== playerTeam ||
        (hasActiveFalconOrder &&
          v.aircraftRole !== 'b2_spirit' &&
          v.aircraftRole !== 'heli_transport' &&
          !(v.claimedByPlayer && (v.claimedByPlayerTimer || 0) > 0) &&
          !playerNearRunwayPlane));

    if (!shouldAutoSortie && v.aiPilotActive) {
      // If player switched teams or Falcon order ended, return AI jets to friendly runway (never teleport player-parked rooftop helis!)
      v.aiPilotActive = false;
      if (v.flightFSM) {
        v.flightFSM.send(AIRCRAFT_FLIGHT_EVENTS.CANCEL_AI_SORTIE);
      }
      v.forwardSpeed = 0;
      v.pitch = 0;
      v.roll = 0;
      if (!v.parkedByPlayer) {
        v.yaw = v.spawnYaw;
        v.pos.copy(v.spawnPos);
        v.pos.y = this.world.getGroundHeightAt(v.pos.x, v.pos.z);
      }
    } else if (!v.aiPilotActive && shouldAutoSortie && !onDeployMenu) {
      if (v.flightFSM && v.flightFSM.is(AIRCRAFT_FLIGHT_STATES.PARKED_RUNWAY)) {
        v.flightFSM.send(AIRCRAFT_FLIGHT_EVENTS.START_AI_PREFLIGHT);
      }
      v.aiSortieLaunchDelay = Math.max(0, (v.aiSortieLaunchDelay || 0) - dt);
      if (v.aiSortieLaunchDelay <= 0) {
        v.aiPilotActive = true;
        if (v.flightFSM) {
          v.flightFSM.send(AIRCRAFT_FLIGHT_EVENTS.AI_LAUNCH_SORTIE);
        }
        v.aiTakeoffComplete = false;
        v.forwardSpeed = Math.max(v.forwardSpeed || 0, 8.0);
      }
    }

    if (v.aiPilotActive && v.patrolPoints && v.patrolPoints.length > 0) {
      const groundHNow = this.world.getGroundHeightAt(v.pos.x, v.pos.z);
      const altAgl = v.pos.y - groundHNow;
      if (altAgl < 6.5) {
        v.airborneRadarTimer = 0;
      } else {
        v.airborneRadarTimer = (v.airborneRadarTimer || 0) + dt;
      }
      v.isLowAltRadarMasked = altAgl < 28.0 || (v.airborneRadarTimer || 0) < 4.0;
      const inTakeoffRoll = altAgl < 20.0 && (v.aiTakeoffComplete !== true);
      if (altAgl >= 22.0) {
        v.aiTakeoffComplete = true;
      }

      const wpCount = v.patrolPoints.length;
      const curWp = v.patrolPoints[v.patrolIndex % wpCount];
      const nextWp = v.patrolPoints[(v.patrolIndex + 1) % wpCount];

      // Air-to-Air Dogfight Priority: Fighter / CAS AI tracks nearby enemy aircraft in the sky
      // (Pure bombers/gunships like Northrop B-2A Spirit & AC-130 have ZERO forward guns/A2A missiles and NEVER dogfight!)
      let dogfightTarget = null;
      let bestAirDist = 680;
      const canAiDogfight =
        v.aircraftRole !== 'b2_spirit' &&
        v.aircraftRole !== 'gunship' &&
        v.aircraftRole !== 'heli_transport';
      const enemyAirTeam = v.team === 'US' ? 'RU' : 'US';
      const enemyPlanes = canAiDogfight
        ? this.activeAircraftByTeam?.[enemyAirTeam] || this.vehicles
        : [];
      for (let ai = 0; ai < enemyPlanes.length; ai++) {
        const other = enemyPlanes[ai];
        if (!other.isAircraft || other.dead || other.team === v.team) continue;
        if (!other.driver && !other.aiPilotActive) continue;
        const otherGroundH = this.world.getGroundHeightAt(other.pos.x, other.pos.z);
        const otherAltAgl = Math.max(0, other.pos.y - otherGroundH);
        if (otherAltAgl < 28.0 || (other.airborneRadarTimer || 0) < 4.0 || other.isLowAltRadarMasked) continue;
        const isStealthB2 = other.aircraftRole === 'b2_spirit' || other.isStealthAircraft;
        if (isStealthB2 && (other.flareActiveTimer || 0) > 0) continue;
        const maxSpotDist = isStealthB2 ? 680 * (other.stealthFactor || 0.12) : 680;
        const d = v.pos.distanceTo(other.pos);
        if (d < maxSpotDist && d < bestAirDist) {
          bestAirDist = d;
          dogfightTarget = other;
        }
      }

      // Smooth Lookahead Orbit Guidance & Extend-and-Reattack Dogfight Passes
      v.dogfightExtendTimer = Math.max(0, (v.dogfightExtendTimer || 0) - dt);
      let targetX = curWp.x;
      let targetY = curWp.y || 145;
      let targetZ = curWp.z;
      let falconAnchorPos = null;

      if (hasActiveFalconOrder && !inTakeoffRoll) {
        const act = falconOrder.action;
        if (
          (act === 'OBJECTIVE' || act === 'CHARGE' || act === 'ATTACK' || act === 'RETREAT') &&
          falconOrder.flagIndex >= 0 &&
          this.world.flags[falconOrder.flagIndex]
        ) {
          falconAnchorPos = this.world.flags[falconOrder.flagIndex].pos;
        } else if (act === 'FOLLOW' && player && !player.dead && v.team === player.team) {
          falconAnchorPos = player.pos;
        } else if (falconOrder.pos) {
          falconAnchorPos = falconOrder.pos;
        }
      }

      const rawWpDist = Math.hypot(curWp.x - v.pos.x, curWp.z - v.pos.z);
      if (falconAnchorPos && !dogfightTarget) {
        // FALCON Air Wing Squad Order: Orbit & strike the ordered objective / sector!
        v._falconOrbitAngle = (v._falconOrbitAngle ?? (v.fleetIndex || 0) * 1.6) + dt * (v.aircraftRole === 'gunship' ? 0.34 : 0.48);
        const orbitR = v.aircraftRole === 'gunship' ? 145 : 195;
        targetX = THREE.MathUtils.clamp(falconAnchorPos.x + Math.cos(v._falconOrbitAngle) * orbitR, -1950, 1950);
        targetZ = THREE.MathUtils.clamp(falconAnchorPos.z + Math.sin(v._falconOrbitAngle) * orbitR, -1350, 1350);
        targetY = v.aircraftRole === 'gunship' ? 162 : v.aircraftRole === 'fighter' ? 152 : 118;
      } else if (!dogfightTarget) {
        const switchR = Math.max(115, (v.speed || 85) * 1.45);
        const blendStartR = switchR * 1.75;
        if (rawWpDist < blendStartR) {
          // Blend smoothly toward the next waypoint before switching so the aircraft flies wide, sweeping curves
          const blend = THREE.MathUtils.clamp(1.0 - (rawWpDist - switchR) / Math.max(40, blendStartR - switchR), 0, 1);
          targetX = THREE.MathUtils.lerp(curWp.x, nextWp.x, blend);
          targetY = THREE.MathUtils.lerp(curWp.y || 145, nextWp.y || 145, blend);
          targetZ = THREE.MathUtils.lerp(curWp.z, nextWp.z, blend);
          if (rawWpDist < switchR) {
            v.patrolIndex = (v.patrolIndex + 1) % wpCount;
          }
        }
      }

      if (dogfightTarget && v.aircraftRole === 'fighter' && !inTakeoffRoll) {
        if (bestAirDist < 135 && v.dogfightExtendTimer <= 0) {
          // Perform a realistic high-speed zoom-and-extend pass instead of jittering in tight circles
          v.dogfightExtendTimer = 3.6;
          v.dogfightExtendYaw = v.yaw + (Math.random() < 0.5 ? 0.45 : -0.45);
        }
        if (v.dogfightExtendTimer > 0) {
          const extYaw = v.dogfightExtendYaw ?? v.yaw;
          targetX = v.pos.x - Math.sin(extYaw) * 280;
          targetZ = v.pos.z - Math.cos(extYaw) * 280;
          targetY = Math.max(125, dogfightTarget.pos.y + 24);
        } else {
          // Lead the enemy aircraft slightly along its velocity vector
          const leadT = THREE.MathUtils.clamp(bestAirDist / 260, 0.2, 1.5);
          const tvx = dogfightTarget.velVector ? dogfightTarget.velVector.x : 0;
          const tvz = dogfightTarget.velVector ? dogfightTarget.velVector.z : 0;
          targetX = dogfightTarget.pos.x + tvx * leadT;
          targetZ = dogfightTarget.pos.z + tvz * leadT;
          targetY = Math.max(105, dogfightTarget.pos.y + 8);
        }
      }

      const dx = targetX - v.pos.x;
      const dy = targetY - v.pos.y;
      const dz = targetZ - v.pos.z;
      const horizDist = Math.max(1, Math.hypot(dx, dz));

      const cruiseSpeed = v.speed || 64;
      const targetAirSpd = inTakeoffRoll ? cruiseSpeed * 0.88 : cruiseSpeed;
      const curAirSpd = v.forwardSpeed || 8.0;
      // Progressive turbofan thrust spool & aerodynamic drag so AI planes accelerate gradually down the runway and in climbs/dives
      v.engineSpool = Math.min(1.0, (v.engineSpool || 0.25) + dt * 0.42);
      const gravPitchAccel = inTakeoffRoll ? 0 : -Math.sin(v.pitch || 0) * 14.0;
      const maxThrustAccel = (v.accelRate || 2.8) * 3.6 * v.engineSpool;
      const airSpdDiff = targetAirSpd - curAirSpd;
      const thrustStep = THREE.MathUtils.clamp(airSpdDiff, -6.5 * dt, maxThrustAccel * dt);
      v.forwardSpeed = THREE.MathUtils.clamp(
        curAirSpd + thrustStep + gravPitchAccel * dt,
        8.0,
        (v.maxSpeed || cruiseSpeed * 1.35)
      );

      let desiredYaw = inTakeoffRoll ? v.spawnYaw : Math.atan2(-dx, -dz);
      let yawDiff = desiredYaw - v.yaw;
      while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
      while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;

      // =====================================================================
      // TRUE COORDINATED BANK-TO-TURN AERODYNAMICS FOR AI AIRCRAFT:
      // 1. Aircraft rolls its wings smoothly into the turn (+yawDiff -> +roll left wing down).
      // 2. The aircraft's yaw turn rate d(v.yaw)/dt is physically driven by sin(v.roll),
      //    so the plane banks first and carves a smooth, natural circular arc through the sky!
      // =====================================================================
      const maxBank = v.aircraftRole === 'gunship' ? 0.42 : v.aircraftRole === 'b2_spirit' ? 0.55 : 0.78;
      const targetRoll = inTakeoffRoll
        ? 0
        : THREE.MathUtils.clamp(yawDiff * 1.25, -maxBank, maxBank);
      v.roll = THREE.MathUtils.lerp(v.roll || 0, targetRoll, Math.min(1, dt * 3.2));

      const fineRudder = THREE.MathUtils.clamp(yawDiff, -0.1, 0.1) * 0.22;
      const effAirSpd = Math.max(v.minSpeed || 32, Math.abs(v.forwardSpeed || 60));
      const maxTurnAcc =
        v.maxTurnAccelMs2 ||
        (v.aircraftRole === 'fighter'
          ? 64.0
          : v.aircraftRole === 'cas'
          ? 46.0
          : v.aircraftRole === 'b2_spirit'
          ? 19.5
          : v.aircraftRole === 'gunship'
          ? 15.5
          : 48.0);
      const bankNorm = THREE.MathUtils.clamp(Math.sin(v.roll) / Math.max(0.25, Math.sin(maxBank)), -1, 1);
      const bankedYawRate = inTakeoffRoll
        ? THREE.MathUtils.clamp(yawDiff * 1.5, -0.4, 0.4)
        : (bankNorm * maxTurnAcc) / effAirSpd + fineRudder;
      v.yaw += bankedYawRate * dt;

      // Smooth pitch control with Runway Rotation & Terrain + Downtown Skyscraper Avoidance Pull-Up
      const fwdAirX = -Math.sin(v.yaw || 0);
      const fwdAirZ = -Math.cos(v.yaw || 0);
      let obsCur = groundHNow;
      let obsAheadY = groundHNow;
      if (!inTakeoffRoll && v.pos.y < 175.0) {
        obsCur = this.getAircraftSupportHeightAt(v.pos.x, v.pos.z, 175, false);
        const obsNear = this.getAircraftSupportHeightAt(v.pos.x + fwdAirX * 48, v.pos.z + fwdAirZ * 48, 175, false);
        const obsMid = this.getAircraftSupportHeightAt(v.pos.x + fwdAirX * 110, v.pos.z + fwdAirZ * 110, 175, false);
        const obsFar = this.getAircraftSupportHeightAt(v.pos.x + fwdAirX * 175, v.pos.z + fwdAirZ * 175, 175, false);
        obsAheadY = Math.max(obsCur, obsNear, obsMid, obsFar);
      }
      const obsClearance = v.pos.y - obsAheadY;

      let desiredPitch;
      if (inTakeoffRoll) {
        desiredPitch = v.forwardSpeed >= 34 ? 0.22 : 0.02;
      } else {
        desiredPitch = THREE.MathUtils.clamp(
          Math.atan2(dy, Math.max(65, horizDist)) + Math.abs(Math.sin(v.roll)) * 0.055,
          -0.30,
          0.36
        );
        // Smooth Auto-Terrain & Skyscraper Pull-Up when below 72m AGL or within 42m of Downtown towers!
        if (altAgl < 72.0) {
          const pullUpFrac = THREE.MathUtils.clamp((72.0 - altAgl) / 38.0, 0, 1);
          desiredPitch = Math.max(desiredPitch, pullUpFrac * 0.28);
        }
        if (obsClearance < 44.0) {
          const towerPullFrac = THREE.MathUtils.clamp((44.0 - obsClearance) / 30.0, 0, 1);
          desiredPitch = Math.max(desiredPitch, 0.14 + towerPullFrac * 0.28);
        }
      }
      v.pitch = THREE.MathUtils.lerp(v.pitch || 0, desiredPitch, Math.min(1, dt * 3.0));
      this.updateAircraftControlSurfacesAndVortices(v, dt, targetRoll - v.roll, desiredPitch - v.pitch, yawDiff);

      const cosP = Math.cos(v.pitch);
      const noseDir = tmpVec3(
        -Math.sin(v.yaw) * cosP,
        Math.sin(v.pitch),
        -Math.cos(v.yaw) * cosP
      ).normalize();
      if (!v._aiAeroDir) {
        v._aiAeroDir = noseDir.clone();
      } else {
        v._aiAeroDir.lerp(noseDir, Math.min(1, dt * 5.5)).normalize();
      }
      const vx = v._aiAeroDir.x * v.forwardSpeed;
      const vy = v._aiAeroDir.y * v.forwardSpeed;
      const vz = v._aiAeroDir.z * v.forwardSpeed;
      if (!v.velVector) v.velVector = new THREE.Vector3();
      v.velVector.set(vx, vy, vz);

      const maxAiAirX = VEHICLE_STATS.AIRSPACE_MAX_X || 4600;
      const maxAiAirZ = VEHICLE_STATS.AIRSPACE_MAX_Z || 3400;
      const prevAiX = v.pos.x;
      const prevAiY = v.pos.y;
      const prevAiZ = v.pos.z;
      let candAiX = THREE.MathUtils.clamp(prevAiX + vx * dt, -maxAiAirX, maxAiAirX);
      let candAiZ = THREE.MathUtils.clamp(prevAiZ + vz * dt, -maxAiAirZ, maxAiAirZ);
      const groundH = this.world.getGroundHeightAt(candAiX, candAiZ);
      const nextY = prevAiY + vy * dt;
      // Smooth aerodynamic altitude floor (uses CURRENT-position obstacle height, NEVER teleporting 175m early!)
      const localSafeFloor = inTakeoffRoll ? groundH : Math.max(groundH + 14, obsCur + 6);
      const maxSmoothClimbStep = Math.max(16, (v.forwardSpeed || 45) * 0.42) * dt;
      let clampedY = nextY;
      if (clampedY < localSafeFloor) {
        clampedY = Math.min(localSafeFloor, Math.max(nextY, prevAiY + maxSmoothClimbStep));
      }
      clampedY = THREE.MathUtils.clamp(clampedY, groundH, VEHICLE_STATS.AIRSPACE_MAX_ALT || 3500);

      // Smooth Solid Building Wall Deflection for AI Aircraft: slide cleanly around facades with realistic climb rate (zero 1-frame pops!)
      if (
        !inTakeoffRoll &&
        clampedY < 132.0 &&
        this.checkAircraftBuildingCollisionAt(candAiX, clampedY, candAiZ, 3.8, 2.8)
      ) {
        const xSlideClear = !this.checkAircraftBuildingCollisionAt(candAiX, clampedY, prevAiZ, 3.8, 2.8);
        const zSlideClear = !this.checkAircraftBuildingCollisionAt(prevAiX, clampedY, candAiZ, 3.8, 2.8);
        if (xSlideClear) {
          candAiZ = prevAiZ;
        } else if (zSlideClear) {
          candAiX = prevAiX;
        } else {
          candAiX = prevAiX;
          candAiZ = prevAiZ;
        }
        const gentleWallClimb = Math.max(14, (v.forwardSpeed || 45) * 0.35) * dt;
        clampedY = Math.min(
          VEHICLE_STATS.AIRSPACE_MAX_ALT || 3500,
          Math.max(clampedY, prevAiY + gentleWallClimb)
        );
        v.pitch = THREE.MathUtils.lerp(v.pitch || 0, 0.28, Math.min(1, dt * 4.5));
        v.velVector.y = Math.max(6.0, v.velVector.y);
      } else if (clampedY > nextY + 0.01) {
        v.pitch = THREE.MathUtils.lerp(v.pitch || 0, 0.16, Math.min(1, dt * 3.5));
        v.velVector.y = Math.max(0, v.velVector.y);
      }
      v.pos.x = candAiX;
      v.pos.y = clampedY;
      v.pos.z = candAiZ;

      // AI Air-to-Air Dogfight & FALCON Air Wing Ground CAS / Gunship Orbit Strikes
      v.aiFireTimer -= dt;
      if (v.aiFireTimer <= 0 && dogfightTarget && bestAirDist < 460 && Math.abs(yawDiff) < 0.35) {
        v.aiFireTimer = 0.95 + Math.random() * 0.95;
        if (botManager && typeof botManager.spawnTracer === 'function') {
          botManager.spawnTracer(v.pos.clone(), dogfightTarget.pos.clone(), 0xff5252);
        }
        // Apply light AI dogfight chip damage to AI planes (or light warning chip to player plane)
        const dmg = dogfightTarget.driver ? 10 : 38;
        this.damageVehicle(
          dogfightTarget,
          dmg,
          `${v.name} [AI PILOT]`,
          v.team,
          '20MM AIR-TO-AIR CANNON',
          player ? player.onKillEvent : null,
          null,
          v.pos
        );
      } else if (v.aiFireTimer <= 0 && falconAnchorPos && botManager && !inTakeoffRoll) {
        const enemyTeam = v.team === 'US' ? 'RU' : 'US';
        let strikeBot = null;
        let bestGroundSq = 185 * 185;
        const enemyGrid = botManager.teamGrid?.[enemyTeam];
        if (enemyGrid) {
          enemyGrid.forEachInRadius(falconAnchorPos.x, falconAnchorPos.z, 185, (eb, dSq) => {
            if (!eb || eb.dead || eb.downed || eb.drivingVehicle || eb.team === v.team) return;
            if (dSq < bestGroundSq) {
              bestGroundSq = dSq;
              strikeBot = eb;
            }
          });
        }
        if (strikeBot && v.pos.distanceToSquared(strikeBot.pos) < 520 * 520) {
          v.aiFireTimer = v.aircraftRole === 'gunship' ? 0.85 : 1.15;
          if (typeof botManager.spawnTracer === 'function') {
            botManager.spawnTracer(
              v.pos.clone(),
              strikeBot.pos.clone().add(new THREE.Vector3(0, 1.0, 0)),
              v.team === 'US' ? 0x00d2d3 : 0xff9f1a
            );
          }
          if (this.world?.spawnDebris) {
            this.world.spawnDebris(
              tmpVec3(strikeBot.pos.x, strikeBot.pos.y + 0.8, strikeBot.pos.z),
              COLOR_FIRE_ORANGE,
              3
            );
          }
          botManager.damageBot(
            strikeBot,
            v.aircraftRole === 'gunship' ? 42 : 34,
            `FALCON WING [${v.name.split(' (')[0]}]`,
            v.team,
            v.aircraftRole === 'gunship' ? 'AC-130 ORBITAL CANNON' : 'FALCON CAS STRAFE',
            false,
            player ? player.onKillEvent : null,
            null
          );
        }
      }
    } else {
      // Parked on the Airfield Runway, Helipad, OR High-Rise Skyscraper Rooftop!
      // CRITICAL FIX: Helicopters must use 5-point rooftop/helipad support height (`getAircraftSupportHeightAt`)
      // instead of `getGroundHeightAt` so landing & exiting on a 60m–100m Downtown FOB C skyscraper roof
      // NEVER teleports the helicopter down into the ground floor!
      v.forwardSpeed *= Math.pow(0.05, dt);
      v.pitch = THREE.MathUtils.lerp(v.pitch || 0, 0, dt * 5);
      v.roll = THREE.MathUtils.lerp(v.roll || 0, 0, dt * 5);
      if (v.isHelicopter) {
        v._heliVelX = (v._heliVelX || 0) * Math.pow(0.05, dt);
        v._heliVelZ = (v._heliVelZ || 0) * Math.pow(0.05, dt);
        const supportY = this.getAircraftSupportHeightAt(v.pos.x, v.pos.z, v.pos.y + 3.8, true);
        if (v.heliHoverHold && v.pos.y > supportY + 0.35) {
          const targetH = Math.max(supportY, v.heliHoverAlt ?? v.pos.y);
          v.pos.y = THREE.MathUtils.lerp(v.pos.y, targetH, Math.min(1, dt * 3.0));
          v._heliVelY = 0;
        } else if (v.pos.y > supportY + 0.12) {
          v._heliVelY = Math.max(-7.5, (v._heliVelY || 0) - 9.81 * dt);
          v.pos.y = Math.max(supportY, v.pos.y + v._heliVelY * dt);
          if (v.pos.y <= supportY + 0.02) {
            v.pos.y = supportY;
            v._heliVelY = 0;
          }
        } else {
          v.pos.y = supportY;
          v._heliVelY = 0;
        }
      } else {
        v.pos.y = this.world.getGroundHeightAt(v.pos.x, v.pos.z);
      }
      this.updateAircraftControlSurfacesAndVortices(v, dt, 0, 0, 0);
    }

    v.turretYaw = v.yaw;
    v.mesh.position.copy(v.pos);
    v.mesh.rotation.set(v.pitch || 0, v.yaw || 0, v.roll || 0, 'YXZ');
  }

  fireAiVehicleWeapon(v, targetPos, player, airTarget = null) {
    const muzzleOrigin = tmpVec3(v.pos.x, v.pos.y + (v.type === 'tank' ? 2.25 : v.isEmplacement ? 1.45 : 2.5), v.pos.z);
    const rawVec = tmpVec3Copy(targetPos).sub(muzzleOrigin);
    const pitchLimits = this.getVehiclePitchLimits(v);
    const horizDist = Math.max(0.5, Math.hypot(rawVec.x, rawVec.z));
    const clampedElev = THREE.MathUtils.clamp(Math.atan2(rawVec.y, horizDist), pitchLimits.min, pitchLimits.max);
    rawVec.y = horizDist * Math.tan(clampedElev);
    const dir = rawVec.normalize();
    dir.x += (Math.random() - 0.5) * 0.04;
    dir.y += (Math.random() - 0.5) * 0.025;
    dir.z += (Math.random() - 0.5) * 0.04;
    dir.normalize();

    const distToPlayer = player ? v.pos.distanceTo(player.pos) : 999;
    let pan = 0;
    if (player && distToPlayer < 220) {
      const dx = v.pos.x - player.pos.x;
      const dz = v.pos.z - player.pos.z;
      const len = Math.hypot(dx, dz) || 1;
      const rightX = Math.cos(player.yaw || 0);
      const rightZ = -Math.sin(player.yaw || 0);
      pan = (dx * rightX + dz * rightZ) / len;
    }
    const ownerObj = v.npcDriver || {
      name: v.name,
      team: v.team,
      isAiVehicle: true,
      pos: v.pos.clone()
    };

    if (v.weaponType === 'aa_autocannon') {
      const isAirbaseCiws = Boolean(v.isAirbaseDefenseBattery);
      if (distToPlayer < (isAirbaseCiws ? 450 : 240)) sound.playGunshot('autocannon', distToPlayer, pan);
      // Launch Homing SAM periodically when tracking an enemy aircraft (Patriot PAC-3 / S-400 on Airbase CIWS!)
      if (airTarget && v.coaxCooldown <= 0) {
        v.coaxCooldown = isAirbaseCiws ? 4.2 : 15.5;
        const samMesh = new THREE.Mesh(SHARED_AI_SAM_GEO, SHARED_AI_SAM_MAT);
        samMesh.position.copy(muzzleOrigin).addScaledVector(dir, 2.8);
        samMesh.lookAt(targetPos);
        this.scene.add(samMesh);
        this.world.projectiles.push({
          type: 'a2a_missile',
          isPitbullActiveSeeker: isAirbaseCiws,
          mesh: samMesh,
          vel: dir.clone().multiplyScalar(isAirbaseCiws ? 340 : PROJECTILES.STINGER_SAM?.speed || 255),
          gravity: 0,
          life: isAirbaseCiws ? 7.5 : 6.5,
          turnRate: isAirbaseCiws ? 7.2 : 4.2,
          targetVehicle: airTarget,
          blastRadius: isAirbaseCiws ? 12.5 : 9.5,
          blastDamage: isAirbaseCiws ? 420 : airTarget.driver ? 145 : 280,
          weaponName: isAirbaseCiws
            ? v.team === 'US'
              ? 'PATRIOT PAC-3 AIRBASE SAM'
              : 'S-400 TRIUMF AIRBASE SAM'
            : v.team === 'US'
            ? 'FIM-92 STINGER SAM'
            : '9M311 / IGLA SAM',
          owner: ownerObj
        });
        return;
      }
      const shellMesh = new THREE.Mesh(SHARED_AI_AA_SHELL_GEO, SHARED_AI_AA_SHELL_MAT);
      shellMesh.position.copy(muzzleOrigin).addScaledVector(dir, 2.5);
      this.scene.add(shellMesh);
      this.world.projectiles.push({
        type: 'autocannon',
        isAaProximity: isAirbaseCiws,
        mesh: shellMesh,
        vel: dir.clone().multiplyScalar(isAirbaseCiws ? 310 : 155),
        gravity: isAirbaseCiws ? 0.25 : 0.65,
        life: 3.8,
        blastRadius: isAirbaseCiws ? 8.5 : 6.5,
        blastDamage: isAirbaseCiws ? 72 : airTarget?.driver ? 28 : 65,
        weaponName: isAirbaseCiws
          ? v.team === 'US'
            ? '20MM C-RAM PHALANX CIWS'
            : '30MM PANTSIR-S1M CIWS'
          : v.team === 'US'
          ? '25MM GAU-12 AA'
          : '30MM 2A38M AA',
        owner: ownerObj
      });
    } else if (v.weaponType === 'tank_cannon') {
      v.barrelRecoil = 1.0;
      if (distToPlayer < 220) sound.playTankCannon(distToPlayer, pan);
      this.world.spawnDebris(
        tmpVec3Copy(muzzleOrigin).addScaledVector(dir, 3.8),
        COLOR_MUZZLE_GOLD,
        4
      );
      const shellMesh = new THREE.Mesh(SHARED_AI_TANK_SHELL_GEO, SHARED_AI_TANK_SHELL_MAT);
      shellMesh.position.copy(muzzleOrigin).addScaledVector(dir, 4.0);
      shellMesh.lookAt(targetPos);
      this.scene.add(shellMesh);

      this.world.projectiles.push({
        type: 'tank_shell',
        mesh: shellMesh,
        vel: dir.clone().multiplyScalar(540),
        gravity: 1.85,
        life: 3.5,
        owner: ownerObj
      });
    } else if (v.weaponType === 'autocannon') {
      if (distToPlayer < 170) sound.playGunshot('autocannon', distToPlayer, pan);
      const shellMesh = new THREE.Mesh(SHARED_AI_AUTO_SHELL_GEO, SHARED_AI_AUTO_SHELL_MAT);
      shellMesh.position.copy(muzzleOrigin).addScaledVector(dir, 2.4);
      this.scene.add(shellMesh);
      const aiAcName =
        v.team === 'RU' ? '30MM 2A72 APDS-T AUTOCANNON' : '25MM M242 BUSHMASTER APDS-T';
      this.world.projectiles.push({
        type: 'autocannon',
        weaponName: aiAcName,
        weaponLabel: aiAcName,
        mesh: shellMesh,
        vel: dir.clone().multiplyScalar(340),
        gravity: 2.1,
        life: 3.0,
        owner: ownerObj
      });
    } else if (v.weaponType === 'hmg') {
      if (distToPlayer < 170) sound.playGunshot('hmg', distToPlayer, pan);
      const shellMesh = new THREE.Mesh(SHARED_AI_AUTO_SHELL_GEO, SHARED_AI_AUTO_SHELL_MAT);
      shellMesh.position.copy(muzzleOrigin).addScaledVector(dir, 2.2);
      this.scene.add(shellMesh);
      this.world.projectiles.push({
        type: 'autocannon',
        weaponName: '.50 CAL HMG',
        weaponLabel: '.50 CAL HMG',
        blastRadius: 1.8,
        blastDamage: 68,
        mesh: shellMesh,
        vel: dir.clone().multiplyScalar(420),
        gravity: 1.8,
        life: 2.4,
        owner: ownerObj
      });
    }
  }

  // ===========================================================================
  // ROOFTOP SUPPORT HEIGHT & MULTI-MODAL TACTICAL RIDE / EXTRACTION SYSTEM
  // Supports: 'heli' (UH-60M / Mi-8 Rooftop Airlift), 'apc' (LAV-25 / BTR-82A),
  //           'truck' (6x6 Troop & Ammo Truck), and 'humvee' (Up-Armored 4x4)
  // ===========================================================================

  getAircraftSupportHeightAt(wx, wz, refMaxY = 175, sampleSkids = false) {
    const rayGrid =
      this.world && typeof this.world._ensureRayObstacleGrid === 'function'
        ? this.world._ensureRayObstacleGrid()
        : null;
    const sampleColumn = (sx, sz) => {
      const terrY = this.world ? this.world.getGroundHeightAt(sx, sz) : 0;
      if (!this.world) return terrY;
      let maxY = terrY;
      if (rayGrid) {
        const cx = (sx + 2048) >> 5;
        const cz = (sz + 1280) >> 5;
        if (cx >= 0 && cx < 128 && cz >= 0 && cz < 80) {
          const cell = rayGrid[(cz << 7) + cx];
          if (cell) {
            const plats = cell.plats;
            if (plats) {
              for (let i = 0; i < plats.length; i++) {
                const p = plats[i];
                if (
                  sx >= p.minX &&
                  sx <= p.maxX &&
                  sz >= p.minZ &&
                  sz <= p.maxZ &&
                  p.topY > maxY &&
                  p.topY <= refMaxY
                ) {
                  maxY = p.topY;
                }
              }
            }
            const hulls = cell.hulls;
            if (hulls) {
              for (let i = 0; i < hulls.length; i++) {
                const hb = hulls[i];
                if (
                  hb &&
                  hb.active &&
                  sx >= hb.minX &&
                  sx <= hb.maxX &&
                  sz >= hb.minZ &&
                  sz <= hb.maxZ &&
                  hb.maxY > maxY &&
                  hb.maxY <= refMaxY
                ) {
                  maxY = hb.maxY;
                }
              }
            }
          }
        }
      } else {
        const platforms = this.world.elevatedPlatforms;
        if (Array.isArray(platforms)) {
          for (let i = 0; i < platforms.length; i++) {
            const p = platforms[i];
            if (
              sx >= p.minX &&
              sx <= p.maxX &&
              sz >= p.minZ &&
              sz <= p.maxZ &&
              p.topY > maxY &&
              p.topY <= refMaxY
            ) {
              maxY = p.topY;
            }
          }
        }
        const hulls = this.world.skyscraperHullBoxes;
        if (Array.isArray(hulls)) {
          for (let i = 0; i < hulls.length; i++) {
            const hb = hulls[i];
            if (
              hb &&
              hb.active &&
              sx >= hb.minX &&
              sx <= hb.maxX &&
              sz >= hb.minZ &&
              sz <= hb.maxZ &&
              hb.maxY > maxY &&
              hb.maxY <= refMaxY
            ) {
              maxY = hb.maxY;
            }
          }
        }
      }
      if (this.world.voxels && typeof this.world.worldToGrid === 'function') {
        const g = this.world.worldToGrid(sx, terrY + 0.5, sz, _vehTmpGrid);
        const maxDy = Math.min(126, Math.max(8, Math.ceil((refMaxY - terrY) / 1.25)));
        for (let dy = 0; dy <= maxDy; dy++) {
          const vox = this.world.getVoxel
            ? this.world.getVoxel(g.gx, g.gy + dy, g.gz)
            : this.world.voxels.get(this.world.key(g.gx, g.gy + dy, g.gz));
          if (vox && !vox.isProp) {
            const top = vox.maxY ?? terrY + (dy + 1) * 1.25;
            if (top > maxY && top <= refMaxY) {
              maxY = top;
            }
          }
        }
      }
      return maxY;
    };

    let bestY = sampleColumn(wx, wz);
    if (sampleSkids) {
      for (let i = 0; i < HELI_SKID_OFFSETS.length; i++) {
        const sy = sampleColumn(wx + HELI_SKID_OFFSETS[i][0], wz + HELI_SKID_OFFSETS[i][1]);
        if (sy > bestY) bestY = sy;
      }
    }
    return bestY;
  }

  /**
   * Solid 3D Aircraft-vs-Building/Skyscraper collision query used by both AI aircraft and helicopters.
   * Checks hybrid `skyscraperHullBoxes` (solid exterior AABB, no stairwell cutout), `elevatedPlatforms`,
   * and 5-point radial non-prop voxels so aircraft can never fly inside and out of buildings.
   */
  checkAircraftBuildingCollisionAt(wx, wy, wz, radius = 3.2, height = 2.6) {
    if (!this.world) return null;
    if (wy > 132.0 && Math.abs(wx) < 2000 && Math.abs(wz) < 1300) return null;

    if (
      typeof this.world.hasSolidSkyscraperHullAt === 'function' &&
      this.world.hasSolidSkyscraperHullAt(wx, wy, wz, radius, height, true)
    ) {
      return { isSkyscraper: true, point: new THREE.Vector3(wx, wy + height * 0.5, wz) };
    }

    if (this.world.voxels && typeof this.world.worldToGrid === 'function') {
      const yMid = wy + 1.0;
      const yTop = wy + Math.max(1.8, height * 0.8);
      for (let i = 0; i < AIR_COLLISION_UNIT_OFFSETS.length; i++) {
        const sx = wx + AIR_COLLISION_UNIT_OFFSETS[i][0] * radius;
        const sz = wz + AIR_COLLISION_UNIT_OFFSETS[i][1] * radius;
        const g1 = this.world.worldToGrid(sx, yMid, sz, _vehTmpGrid);
        const v1 = this.world.getVoxel
          ? this.world.getVoxel(g1.gx, g1.gy, g1.gz)
          : this.world.voxels.get(this.world.key(g1.gx, g1.gy, g1.gz));
        if (v1 && !v1.isProp && yMid < (v1.maxY ?? yMid + 1.25) - 0.15) {
          return { isSkyscraper: false, voxel: v1, point: new THREE.Vector3(sx, yMid, sz) };
        }
        const g2 = this.world.worldToGrid(sx, yTop, sz, _vehTmpGrid);
        const v2 = this.world.getVoxel
          ? this.world.getVoxel(g2.gx, g2.gy, g2.gz)
          : this.world.voxels.get(this.world.key(g2.gx, g2.gy, g2.gz));
        if (v2 && !v2.isProp && yTop < (v2.maxY ?? yTop + 1.25) - 0.15) {
          return { isSkyscraper: false, voxel: v2, point: new THREE.Vector3(sx, yTop, sz) };
        }
      }
    }
    return null;
  }

  /**
   * Finds the highest intact building rooftop near `(wx, wz)` within `searchRadius` meters
   * so Helicopter Airlifts can land snipers directly on top of Downtown FOB C skyscrapers!
   */
  findTallestBuildingRoofNear(wx, wz, searchRadius = 145) {
    if (!this.world) return null;
    let best = null;
    const rSq = searchRadius * searchRadius;
    if (Array.isArray(this.world.buildings)) {
      for (let i = 0; i < this.world.buildings.length; i++) {
        const b = this.world.buildings[i];
        if (!b || b.collapsed) continue;
        const cx = Number.isFinite(b.centerWx)
          ? b.centerWx
          : Number.isFinite(b.cx)
          ? b.cx
          : ((b.minWx ?? b.minX ?? 0) + (b.maxWx ?? b.maxX ?? 0)) * 0.5;
        const cz = Number.isFinite(b.centerWz)
          ? b.centerWz
          : Number.isFinite(b.cz)
          ? b.cz
          : ((b.minWz ?? b.minZ ?? 0) + (b.maxWz ?? b.maxZ ?? 0)) * 0.5;
        const padX =
          Number.isFinite(b.startGx) && Number.isFinite(b.width)
            ? (b.startGx + Math.floor(b.width * 0.5)) * 1.25
            : cx;
        const padZ =
          Number.isFinite(b.startGz) && Number.isFinite(b.depth)
            ? (b.startGz + Math.floor(b.depth * 0.5)) * 1.25
            : cz;
        const dSq = (padX - wx) * (padX - wx) + (padZ - wz) * (padZ - wz);
        if (dSq > rSq) continue;
        const groundY = this.world.getGroundHeightAt(padX, padZ);
        const roofY = this.getAircraftSupportHeightAt(padX, padZ, 185, true);
        const hAbove = roofY - groundY;
        if (hAbove < 6.5) continue;
        if (!best || roofY > best.y + 0.5 || (Math.abs(roofY - best.y) <= 0.5 && dSq < best.dSq)) {
          best = { x: padX, y: roofY, z: padZ, heightAboveGround: hAbove, dSq, building: b };
        }
      }
    }
    if (!best) {
      const groundY = this.world.getGroundHeightAt(wx, wz);
      const roofY = this.getAircraftSupportHeightAt(wx, wz, 185, true);
      if (roofY - groundY >= 6.5) {
        best = { x: wx, y: roofY, z: wz, heightAboveGround: roofY - groundY, dSq: 0, building: null };
      }
    }
    return best;
  }

  resolveRideDestination(player, opts = {}) {
    const team = player?.team || 'US';
    const isHeli = (opts.transportMode || 'heli') === 'heli';
    const destKey = String(opts.destKey || '').toUpperCase();

    if (destKey === 'OBJ_C_ROOF' || destKey === 'C_ROOF') {
      const flagC = this.world?.flags?.find((f) => f.id === 'C') || { pos: { x: 0, z: 0 } };
      const roof = this.findTallestBuildingRoofNear(flagC.pos.x, flagC.pos.z, 175);
      if (roof && isHeli) {
        return {
          pos: new THREE.Vector3(roof.x, roof.y, roof.z),
          label: `🏢 OBJ C SKYSCRAPER ROOF (+${Math.round(roof.heightAboveGround)}M)`,
          isRoof: true
        };
      }
      const gy = this.world ? this.world.getGroundHeightAt(flagC.pos.x, flagC.pos.z) : 0;
      return {
        pos: new THREE.Vector3(flagC.pos.x, gy, flagC.pos.z),
        label: '🚩 OBJECTIVE C (DOWNTOWN)',
        isRoof: false
      };
    }

    if (destKey === 'BASE' || destKey === 'HQ') {
      const baseSpawn =
        team === 'RU'
          ? this.world?.spawns?.RU_BASE || { x: 1520, z: 0 }
          : this.world?.spawns?.US_BASE || { x: -1520, z: 0 };
      const gy = this.world ? this.world.getGroundHeightAt(baseSpawn.x, baseSpawn.z) : 0;
      return {
        pos: new THREE.Vector3(baseSpawn.x + (team === 'RU' ? -18 : 18), gy, baseSpawn.z),
        label: `🏠 ${team} MAIN BASE HQ`,
        isRoof: false
      };
    }

    if (['A', 'B', 'C', 'D', 'E'].includes(destKey)) {
      const fl = this.world?.flags?.find((f) => f.id === destKey);
      if (fl) {
        if (isHeli && opts.preferRoof) {
          const roof = this.findTallestBuildingRoofNear(fl.pos.x, fl.pos.z, 125);
          if (roof) {
            return {
              pos: new THREE.Vector3(roof.x, roof.y, roof.z),
              label: `🏢 OBJ ${destKey} ROOFTOP (+${Math.round(roof.heightAboveGround)}M)`,
              isRoof: true
            };
          }
        }
        const safeGnd =
          !isHeli && this.world?.pushOutOfBuildingFootprint
            ? this.world.pushOutOfBuildingFootprint(fl.pos.x + 12, fl.pos.z, 4.5)
            : { x: fl.pos.x + (isHeli ? 0 : 12), z: fl.pos.z };
        const gy = isHeli
          ? this.getAircraftSupportHeightAt(safeGnd.x, safeGnd.z, 175, true)
          : this.world
          ? this.world.getGroundHeightAt(safeGnd.x, safeGnd.z)
          : 0;
        const gndBase = this.world ? this.world.getGroundHeightAt(safeGnd.x, safeGnd.z) : 0;
        return {
          pos: new THREE.Vector3(safeGnd.x, gy, safeGnd.z),
          label: gy - gndBase > 6.5 ? `🏢 OBJ ${destKey} ROOF` : `🚩 OBJECTIVE ${destKey}`,
          isRoof: gy - gndBase > 6.5
        };
      }
    }

    if (Number.isFinite(opts.destX) && Number.isFinite(opts.destZ)) {
      const cx = THREE.MathUtils.clamp(opts.destX, -2350, 2350);
      const cz = THREE.MathUtils.clamp(opts.destZ, -1550, 1550);
      if (isHeli && opts.preferRoof !== false) {
        const nearRoof = this.findTallestBuildingRoofNear(cx, cz, 32);
        if (nearRoof) {
          return {
            pos: new THREE.Vector3(nearRoof.x, nearRoof.y, nearRoof.z),
            label:
              opts.customLabel ||
              `🏢 ROOFTOP LZ (+${Math.round(nearRoof.heightAboveGround)}M)`,
            isRoof: true
          };
        }
        const supY = this.getAircraftSupportHeightAt(cx, cz, 175, true);
        const gY = this.world ? this.world.getGroundHeightAt(cx, cz) : 0;
        return {
          pos: new THREE.Vector3(cx, supY, cz),
          label:
            opts.customLabel ||
            (supY - gY > 6.5
              ? `🏢 ROOFTOP LZ (+${Math.round(supY - gY)}M)`
              : `📍 MAP LZ (${Math.round(cx)}, ${Math.round(cz)})`),
          isRoof: supY - gY > 6.5
        };
      }
      const pushed = this.world?.pushOutOfBuildingFootprint
        ? this.world.pushOutOfBuildingFootprint(cx, cz, 4.5)
        : { x: cx, z: cz };
      const gy = this.world ? this.world.getGroundHeightAt(pushed.x, pushed.z) : 0;
      return {
        pos: new THREE.Vector3(pushed.x, gy, pushed.z),
        label: opts.customLabel || `📍 GROUND LZ (${Math.round(pushed.x)}, ${Math.round(pushed.z)})`,
        isRoof: false
      };
    }

    // Smart Context-Aware Default Destination:
    // - If player is near Objective C (or on C's skyscraper roof!) -> fly to nearest uncaptured/contested objective!
    // - Otherwise (e.g., at Main Base as a Sniper!) -> fly straight to TOP OF OBJ C SKYSCRAPER ROOF (for Heli) or OBJ C!
    const flagC = this.world?.flags?.find((f) => f.id === 'C');
    const distToC = flagC && player ? Math.hypot(player.pos.x - flagC.pos.x, player.pos.z - flagC.pos.z) : 999;
    if (distToC > 135) {
      return this.resolveRideDestination(player, {
        transportMode: isHeli ? 'heli' : opts.transportMode,
        destKey: isHeli ? 'OBJ_C_ROOF' : 'C'
      });
    }
    let nextFlag =
      this.world?.flags?.find((f) => f.id !== 'C' && f.owner !== team) ||
      this.world?.flags?.find((f) => f.id === 'D') ||
      this.world?.flags?.[0];
    return this.resolveRideDestination(player, {
      transportMode: opts.transportMode,
      destKey: nextFlag ? nextFlag.id : 'BASE',
      preferRoof: isHeli
    });
  }

  cancelPlayerRide(player) {
    const v = player?.activeRideVehicle || this.vehicles.find((veh) => veh?.rideTask?.active);
    if (!v || !v.rideTask) return false;
    if (player && player.activeVehicle === v && (player.vehicleSeatIndex || 0) >= 1) {
      // Player is inside: hand control or start gentle hover/stop
      v.rideTask.active = false;
    } else {
      v.rideTask.phase = 'RTB_DEPART';
      v.rideTask.departDelay = 0.2;
    }
    if (player) player.activeRideVehicle = null;
    return true;
  }

  /**
   * Dispatches an AI-piloted / AI-driven Transport (`'heli'`, `'apc'`, `'truck'`, `'humvee'`)
   * to pick up `player` (from Main Base, open terrain, OR top of a tall skyscraper!) and carry
   * them to `dest` (including rooftop sniper insertions at Downtown FOB C!).
   */
  requestPlayerRide(player, opts = {}) {
    if (!player || player.dead || player.downed) return { ok: false, reason: 'PLAYER_DOWN' };
    if ((this.world?.era || 'modern') !== 'modern') {
      return { ok: false, reason: 'ERA_LOCKED' };
    }

    const team = player.team || 'US';
    const isRU = team === 'RU';
    const playerGndY = this.world ? this.world.getGroundHeightAt(player.pos.x, player.pos.z) : 0;
    const playerOnHighRoof = player.pos.y - playerGndY > 6.5;

    let mode = String(opts.transportMode || player.preferredRideMode || 'heli').toLowerCase();
    if (!['heli', 'apc', 'truck', 'humvee'].includes(mode)) mode = 'heli';
    player.preferredRideMode = mode;

    const rideHk = getRideShortcutLabel();
    const isPickupOnly = Boolean(opts.pickupOnly);
    const dest = isPickupOnly
      ? {
          pos: null,
          label: `⏳ AWAITING DROP-OFF [${rideHk}]`,
          isRoof: false,
          pending: true
        }
      : this.resolveRideDestination(player, { ...opts, transportMode: mode });

    // 1. If player is ALREADY onboard an active Ride vehicle (or piloting/riding a matching transport), lock/redirect drop-off live!
    if (player.activeVehicle && !player.activeVehicle.dead && !isPickupOnly) {
      const curV = player.activeVehicle;
      const curMatchesMode =
        (mode === 'heli' && curV.isHelicopter) ||
        (mode === 'apc' && curV.type === 'apc') ||
        (mode === 'truck' && curV.type === 'truck_transport') ||
        (mode === 'humvee' && (curV.type === 'humvee' || curV.type === 'car'));
      if (curV.rideTask?.active || curMatchesMode) {
        if ((player.vehicleSeatIndex || 0) === 0 && (curV.seatNames?.length || 2) > 1) {
          // Move player into Passenger / Door-Gunner Seat [F2] so AI Chauffeur takes the controls!
          if (Array.isArray(curV.crewSeats)) curV.crewSeats[0] = null;
          player.vehicleSeatIndex = 1;
          if (Array.isArray(curV.crewSeats)) curV.crewSeats[1] = player;
          player.vehicleCameraMode = 'CHASE_3P';
          player.thirdPersonVehicle = true;
        }
        curV.rideTask = {
          active: true,
          transportMode: mode,
          phase: 'EN_ROUTE_TO_DEST',
          pickupPos: curV.pos.clone(),
          destPos: dest.pos.clone(),
          destLabel: dest.label,
          destIsRoof: Boolean(dest.isRoof),
          destPending: false,
          _consumedPingRef: opts._consumedPingRef || curV.rideTask?._consumedPingRef || null,
          arrivedAnnounced: false,
          pickupAnnounced: true,
          departDelay: 0,
          liftoffClearY: curV.pos.y + (curV.isHelicopter ? 16 : 0)
        };
        player.activeRideVehicle = curV;
        sound.playRadioBeep?.(true);
        player.onAwardXp?.(
          0,
          `${curV.isHelicopter ? '🚁 AIRLIFT-1' : '🛡️ CONVOY-1'}: DROP-OFF LOCKED → ${dest.label}!`
        );
        return { ok: true, vehicle: curV, dest, redirected: true };
      }
    }

    // 1b. If an unboarded pickup vehicle of the SAME mode is ALREADY inbound/waiting, update its drop-off in-place without resetting approach!
    if (
      !isPickupOnly &&
      player.activeRideVehicle &&
      player.activeRideVehicle !== player.activeVehicle &&
      !player.activeRideVehicle.dead &&
      player.activeRideVehicle.rideTask?.active &&
      player.activeRideVehicle.rideTask.phase !== 'RTB_DEPART' &&
      player.activeRideVehicle.rideTask.transportMode === mode
    ) {
      const inboundV = player.activeRideVehicle;
      inboundV.rideTask.destPos = dest.pos.clone();
      inboundV.rideTask.destLabel = dest.label;
      inboundV.rideTask.destIsRoof = Boolean(dest.isRoof);
      inboundV.rideTask.destPending = false;
      inboundV.rideTask.arrivedAnnounced = false;
      if (opts._consumedPingRef) {
        inboundV.rideTask._consumedPingRef = opts._consumedPingRef;
      }
      sound.playRadioBeep?.(true);
      player.onAwardXp?.(
        0,
        `🎯 DROP-OFF DESIGNATED → ${dest.label}! (BOARD INBOUND RIDE WITH [E])`
      );
      return {
        ok: true,
        vehicle: inboundV,
        dest,
        pickupPos: inboundV.rideTask.pickupPos,
        transportMode: mode,
        updatedDropoff: true
      };
    }

    // Cancel any previous unboarded ride vehicle (e.g. if switching transport mode)
    if (player.activeRideVehicle && player.activeRideVehicle !== player.activeVehicle) {
      const prev = player.activeRideVehicle;
      if (prev.rideTask) prev.rideTask.active = false;
      player.activeRideVehicle = null;
    }

    // 2. Find an available unoccupied friendly transport of the requested mode, or spawn a dedicated shuttle
    let rideVeh = null;
    if (mode === 'heli') {
      rideVeh = this.vehicles.find(
        (v) =>
          v &&
          !v.dead &&
          v.team === team &&
          v.isHelicopter &&
          v.aircraftRole === 'heli_transport' &&
          !v.driver &&
          !v.remoteDriverId &&
          !v.parkedByPlayer
      );
      if (!rideVeh) {
        const sb = VEHICLE_STATS.HELI_TRANSPORT || { maxHp: 1750, speed: 68, maxSpeed: 82 };
        rideVeh = this.spawnVehicle({
          id: `ride_heli_${team.toLowerCase()}_${Date.now()}`,
          name: isRU
            ? 'MI-8AMTSH AIRLIFT-1 SHUTTLE (8 SEATS • DOOR GUNS)'
            : 'UH-60M BLACK HAWK AIRLIFT-1 (8 SEATS • TWIN M134)',
          type: 'plane',
          isAircraft: true,
          isHelicopter: true,
          aircraftRole: 'heli_transport',
          team,
          spawnPos: new THREE.Vector3(isRU ? 1504 : -1504, 4, isRU ? 44 : -44),
          spawnYaw: isRU ? Math.PI / 2 : -Math.PI / 2,
          maxHp: sb.maxHp || 1750,
          speed: sb.speed || 68,
          minSpeed: 0,
          maxSpeed: sb.maxSpeed || 82,
          weaponType: 'heli_minigun',
          rpm: VEHICLE_STATS.RPM_HELI_MINIGUN || 2000,
          coaxRpm: 120,
          patrolPoints: [new THREE.Vector3(0, 95, 0)]
        });
      }
    } else {
      const wantType = mode === 'apc' ? 'apc' : mode === 'truck' ? 'truck_transport' : 'humvee';
      rideVeh = this.vehicles.find(
        (v) =>
          v &&
          !v.dead &&
          !v.isAircraft &&
          !v.isEmplacement &&
          v.team === team &&
          (v.type === wantType || (wantType === 'humvee' && v.type === 'car')) &&
          !v.driver &&
          !v.remoteDriverId
      );
      if (rideVeh && rideVeh.npcDriver) {
        rideVeh.npcDriver.drivingVehicle = null;
        rideVeh.npcDriver = null;
      }
      if (!rideVeh) {
        const statBlock =
          wantType === 'apc'
            ? VEHICLE_STATS.APC || { maxHp: 1450, speed: 21 }
            : wantType === 'truck_transport'
            ? VEHICLE_STATS.TRUCK_TRANSPORT || { maxHp: 1050, speed: 22 }
            : VEHICLE_STATS.HUMVEE || { maxHp: 850, speed: 26 };
        const nameStr =
          wantType === 'apc'
            ? isRU
              ? 'BTR-82A ARMORED TRANSPORT (8 SEATS • 30MM)'
              : 'LAV-25A2 ARMORED TRANSPORT (8 SEATS • 25MM)'
            : wantType === 'truck_transport'
            ? isRU
              ? 'KAMAZ-5350 6×6 TROOP & AMMO SHUTTLE'
              : 'M1083A1 6×6 TROOP & AMMO SHUTTLE'
            : isRU
            ? 'GAZ TIGR SCOUT TRANSPORT (.50 HMG)'
            : 'M1151 HUMVEE SCOUT TRANSPORT (.50 HMG)';
        rideVeh = this.spawnVehicle({
          id: `ride_${mode}_${team.toLowerCase()}_${Date.now()}`,
          name: nameStr,
          type: wantType === 'humvee' ? 'humvee' : wantType,
          isLogisticsTruck: wantType === 'truck_transport',
          team,
          spawnPos: new THREE.Vector3(isRU ? 1480 : -1480, 4, 24),
          spawnYaw: isRU ? Math.PI / 2 : -Math.PI / 2,
          maxHp: statBlock.maxHp,
          speed: statBlock.speed,
          weaponType: wantType === 'apc' ? 'autocannon' : 'hmg',
          rpm: wantType === 'apc' ? 330 : 600,
          coaxRpm: 650,
          patrolPoints: [new THREE.Vector3(0, 0, 0)]
        });
      }
    }

    // 3. Compute safe Pickup LZ & position inbound shuttle ~55m–85m out if it was far away at HQ (~4–6s realistic arrival!)
    let pickupPos;
    const approachAngle = team === 'RU' ? 0.25 : Math.PI - 0.25;
    if (mode === 'heli') {
      const supY = this.getAircraftSupportHeightAt(player.pos.x, player.pos.z, player.pos.y + 8, true);
      // Offset 4.5m on flat ground, or hover directly over/beside player on narrow high-rise roofs!
      const offDist = playerOnHighRoof ? 3.2 : 5.5;
      const px = player.pos.x + Math.cos(approachAngle) * offDist;
      const pz = player.pos.z + Math.sin(approachAngle) * offDist;
      const padSupY = this.getAircraftSupportHeightAt(px, pz, supY + 6, true);
      const finalPx = Math.abs(padSupY - supY) <= 1.8 ? px : player.pos.x;
      const finalPz = Math.abs(padSupY - supY) <= 1.8 ? pz : player.pos.z;
      const finalPy = Math.abs(padSupY - supY) <= 1.8 ? padSupY : supY + 2.6;
      pickupPos = new THREE.Vector3(finalPx, finalPy, finalPz);

      if (rideVeh.pos.distanceTo(pickupPos) > 145) {
        const sx = THREE.MathUtils.clamp(pickupPos.x + (isRU ? 82 : -82), -2400, 2400);
        const sz = THREE.MathUtils.clamp(pickupPos.z + 28, -1600, 1600);
        const sgY = this.getAircraftSupportHeightAt(sx, sz, 175, false);
        rideVeh.pos.set(sx, Math.max(pickupPos.y + 26, sgY + 34), sz);
        rideVeh.yaw = Math.atan2(-(pickupPos.x - sx), -(pickupPos.z - sz));
        rideVeh.pitch = -0.14;
        rideVeh.roll = 0;
        rideVeh._heliVelX = -Math.sin(rideVeh.yaw) * 22;
        rideVeh._heliVelY = -2.0;
        rideVeh._heliVelZ = -Math.cos(rideVeh.yaw) * 22;
        rideVeh.forwardSpeed = 22;
        rideVeh.mesh.position.copy(rideVeh.pos);
      }
      rideVeh.heliHoverHold = false;
      rideVeh.aiPilotActive = false;
    } else {
      const rawPx = player.pos.x + Math.cos(approachAngle) * 6.5;
      const rawPz = player.pos.z + Math.sin(approachAngle) * 6.5;
      const safeP = this.world?.pushOutOfBuildingFootprint
        ? this.world.pushOutOfBuildingFootprint(rawPx, rawPz, 4.5)
        : { x: rawPx, z: rawPz };
      const pGy = this.world ? this.world.getGroundHeightAt(safeP.x, safeP.z) : 0;
      pickupPos = new THREE.Vector3(safeP.x, pGy, safeP.z);

      if (rideVeh.pos.distanceTo(pickupPos) > 110) {
        const rawSx = THREE.MathUtils.clamp(pickupPos.x + (isRU ? 48 : -48), -2400, 2400);
        const rawSz = THREE.MathUtils.clamp(pickupPos.z + 18, -1600, 1600);
        const safeS = this.world?.pushOutOfBuildingFootprint
          ? this.world.pushOutOfBuildingFootprint(rawSx, rawSz, 4.8)
          : { x: rawSx, z: rawSz };
        const sGy = this.world ? this.world.getGroundHeightAt(safeS.x, safeS.z) : 0;
        rideVeh.pos.set(safeS.x, sGy, safeS.z);
        rideVeh.yaw = Math.atan2(-(pickupPos.x - safeS.x), -(pickupPos.z - safeS.z));
        rideVeh.forwardSpeed = 12;
        rideVeh.mesh.position.copy(rideVeh.pos);
      }
    }

    rideVeh.hp = Math.max(rideVeh.hp || rideVeh.maxHp, rideVeh.maxHp * 0.85);
    rideVeh.dead = false;
    rideVeh.isShotDown = false;
    rideVeh.claimedByPlayer = true;
    rideVeh.claimedByPlayerTimer = 90.0;
    rideVeh.mesh.visible = true;
    rideVeh.rideTask = {
      active: true,
      transportMode: mode,
      phase: 'APPROACHING_PICKUP',
      pickupPos,
      destPos: dest.pos ? dest.pos.clone() : null,
      destLabel: dest.label,
      destIsRoof: Boolean(dest.isRoof),
      destPending: Boolean(dest.pending),
      _consumedPingRef: opts._consumedPingRef || player.activePing || null,
      playerOnRoofPickup: playerOnHighRoof,
      pickupAnnounced: false,
      arrivedAnnounced: false,
      departDelay: 0,
      liftoffClearY: pickupPos.y + 16
    };
    player.activeRideVehicle = rideVeh;

    sound.playRadioBeep?.(true);
    const modeTitle =
      mode === 'heli'
        ? '🚁 AIRLIFT-1 (BLACK HAWK / MI-8)'
        : mode === 'apc'
        ? '🛡️ ARMOR TAXI (8×8 APC)'
        : mode === 'truck'
        ? '🚚 LOGISTICS CONVOY (6×6 TRUCK)'
        : '🚙 RECON SHUTTLE (HUMVEE)';
    const roofNote =
      playerOnHighRoof && mode !== 'heli'
        ? ' — PICKUP AT STREET BASE BELOW YOUR BUILDING!'
        : '';
    player.onAwardXp?.(
      0,
      dest.pending
        ? `${modeTitle} INBOUND TO YOUR POSITION${roofNote}! (PRESS [E] TO BOARD • PRESS [${rideHk}] NOW OR LATER TO SET DROP-OFF!)`
        : `${modeTitle} INBOUND FOR PICKUP → DEST: ${dest.label}${roofNote} (PRESS [E] WHEN IT ARRIVES!)`
    );

    return { ok: true, vehicle: rideVeh, dest, pickupPos, transportMode: mode };
  }

  /**
   * Smooth Newtonian Rotorcraft AI Pilot for Player Airlift Requests (`APPROACHING_PICKUP` ->
   * `HOLDING_FOR_PICKUP` -> `EN_ROUTE_TO_DEST` -> `ARRIVED_AT_DEST` -> `RTB_DEPART`).
   */
  stepAiHeliRide(v, dt, player) {
    const task = v.rideTask;
    if (!task || !task.active) return;

    if (typeof v._heliVelX !== 'number') v._heliVelX = 0;
    if (typeof v._heliVelY !== 'number') v._heliVelY = 0;
    if (typeof v._heliVelZ !== 'number') v._heliVelZ = 0;

    // Keep pickup LZ gently tracking player if they shift slightly on the rooftop/pad while waiting
    if (
      (task.phase === 'APPROACHING_PICKUP' || task.phase === 'HOLDING_FOR_PICKUP') &&
      player &&
      !player.dead &&
      !player.activeVehicle
    ) {
      const pSupY = this.getAircraftSupportHeightAt(player.pos.x, player.pos.z, player.pos.y + 6, true);
      if (Math.hypot(player.pos.x - task.pickupPos.x, player.pos.z - task.pickupPos.z) < 26) {
        const dxKeep = task.pickupPos.x - player.pos.x;
        const dzKeep = task.pickupPos.z - player.pos.z;
        const dKeep = Math.hypot(dxKeep, dzKeep);
        if (dKeep > 6.5) {
          task.pickupPos.x = player.pos.x + (dxKeep / dKeep) * 4.5;
          task.pickupPos.z = player.pos.z + (dzKeep / dKeep) * 4.5;
          const candSup = this.getAircraftSupportHeightAt(task.pickupPos.x, task.pickupPos.z, pSupY + 5, true);
          task.pickupPos.y = Math.abs(candSup - pSupY) <= 1.8 ? candSup : pSupY + 2.4;
        }
      }
    }

    if (task.phase === 'RTB_DEPART') {
      task.departDelay = Math.max(0, (task.departDelay || 0) - dt);
      const curSupY = this.getAircraftSupportHeightAt(v.pos.x, v.pos.z, v.pos.y + 4, true);
      if (task.departDelay > 0) {
        v._heliVelX *= Math.pow(0.08, dt);
        v._heliVelZ *= Math.pow(0.08, dt);
        v._heliVelY = 0;
        v.pos.y = Math.max(curSupY, v.pos.y);
        v.pitch = THREE.MathUtils.lerp(v.pitch || 0, 0, Math.min(1, dt * 4));
        v.roll = THREE.MathUtils.lerp(v.roll || 0, 0, Math.min(1, dt * 4));
        return;
      }
      // Climb +45m clear of skyscrapers and return toward friendly HQ helipad
      const rtbX = v.team === 'RU' ? 1504 : -1504;
      const rtbZ = v.team === 'RU' ? 44 : -44;
      const dxR = rtbX - v.pos.x;
      const dzR = rtbZ - v.pos.z;
      const distR = Math.hypot(dxR, dzR);
      if (distR < 35) {
        task.active = false;
        v.pos.set(rtbX, this.world ? this.world.getGroundHeightAt(rtbX, rtbZ) : 0, rtbZ);
        v._heliVelX = 0;
        v._heliVelY = 0;
        v._heliVelZ = 0;
        v.forwardSpeed = 0;
        v.pitch = 0;
        v.roll = 0;
        if (player && player.activeRideVehicle === v) player.activeRideVehicle = null;
        return;
      }
      const desYaw = Math.atan2(-dxR, -dzR);
      let yErr = desYaw - (v.yaw || 0);
      while (yErr > Math.PI) yErr -= Math.PI * 2;
      while (yErr < -Math.PI) yErr += Math.PI * 2;
      v.yaw = (v.yaw || 0) + THREE.MathUtils.clamp(yErr * 1.5, -1.1, 1.1) * dt;
      v.pitch = THREE.MathUtils.lerp(v.pitch || 0, -0.22, Math.min(1, dt * 2.5));
      v.roll = THREE.MathUtils.lerp(v.roll || 0, THREE.MathUtils.clamp(yErr * 0.5, -0.35, 0.35), Math.min(1, dt * 3));
      const spd = 48;
      const rtbDirX = -Math.sin(v.yaw);
      const rtbDirZ = -Math.cos(v.yaw);
      const rtbObsY = Math.max(
        curSupY,
        this.getAircraftSupportHeightAt(v.pos.x + rtbDirX * 36, v.pos.z + rtbDirZ * 36, 175, false)
      );
      v._heliVelX = THREE.MathUtils.lerp(v._heliVelX, rtbDirX * spd, Math.min(1, dt * 1.8));
      v._heliVelZ = THREE.MathUtils.lerp(v._heliVelZ, rtbDirZ * spd, Math.min(1, dt * 1.8));
      v._heliVelY = THREE.MathUtils.clamp((Math.max(rtbObsY + 28, 95) - v.pos.y) * 1.6, -5, 10.5);
      let nextRtbX = v.pos.x + v._heliVelX * dt;
      let nextRtbZ = v.pos.z + v._heliVelZ * dt;
      let nextRtbY = v.pos.y + v._heliVelY * dt;
      if (
        nextRtbY < 132.0 &&
        this.checkAircraftBuildingCollisionAt(nextRtbX, nextRtbY, nextRtbZ, 3.0, 2.5)
      ) {
        nextRtbX = v.pos.x;
        nextRtbZ = v.pos.z;
        v._heliVelY = Math.max(v._heliVelY, 9.5);
        nextRtbY = v.pos.y + v._heliVelY * dt;
      }
      v.pos.x = nextRtbX;
      v.pos.y = nextRtbY;
      v.pos.z = nextRtbZ;
      v.forwardSpeed = Math.hypot(v._heliVelX, v._heliVelZ);
      return;
    }

    // Player boarded before designating a drop-off (`[Alt+R]`): hold a steady ready-hover right above the pad!
    if (task.phase === 'AWAITING_DEST' || ((task.phase === 'EN_ROUTE_TO_DEST' || task.phase === 'ARRIVED_AT_DEST') && !task.destPos)) {
      const holdSupY = this.getAircraftSupportHeightAt(v.pos.x, v.pos.z, v.pos.y + 6.0, true);
      const readyHoverY = holdSupY + 3.2;
      v._heliVelX *= Math.pow(0.06, dt);
      v._heliVelZ *= Math.pow(0.06, dt);
      v._heliVelY = THREE.MathUtils.lerp(
        v._heliVelY,
        THREE.MathUtils.clamp((readyHoverY - v.pos.y) * 2.0, -3.0, 5.5),
        Math.min(1, dt * 4.5)
      );
      v.pos.x += v._heliVelX * dt;
      v.pos.z += v._heliVelZ * dt;
      v.pos.y = Math.max(holdSupY, v.pos.y + v._heliVelY * dt);
      v.pitch = THREE.MathUtils.lerp(v.pitch || 0, 0, Math.min(1, dt * 4.0));
      v.roll = THREE.MathUtils.lerp(v.roll || 0, 0, Math.min(1, dt * 4.0));
      v.forwardSpeed = Math.hypot(v._heliVelX, v._heliVelZ);
      if (!v.velVector) v.velVector = new THREE.Vector3();
      v.velVector.set(v._heliVelX, v._heliVelY, v._heliVelZ);
      if (v.mesh?.userData) {
        v._rotorSpinSpeed = 29.0;
        const dRot = v._rotorSpinSpeed * dt;
        if (v.mesh.userData.mainRotorHub) v.mesh.userData.mainRotorHub.rotation.y += dRot;
        if (v.mesh.userData.coaxUpperRotorHub) v.mesh.userData.coaxUpperRotorHub.rotation.y -= dRot;
        if (v.mesh.userData.tailRotorHub) v.mesh.userData.tailRotorHub.rotation.x += dRot * 1.85;
      }
      return;
    }

    const isGoingToDest = task.phase === 'EN_ROUTE_TO_DEST' || task.phase === 'ARRIVED_AT_DEST';
    const targetLz = isGoingToDest ? task.destPos : task.pickupPos;
    const dx = targetLz.x - v.pos.x;
    const dz = targetLz.z - v.pos.z;
    const horizDist = Math.hypot(dx, dz);
    const lzSupportY = this.getAircraftSupportHeightAt(targetLz.x, targetLz.z, Math.max(targetLz.y, v.pos.y) + 8, true);
    const desiredTouchY = Math.max(targetLz.y, lzSupportY);

    // Check obstacle clearance at multiple points ahead so the helicopter climbs cleanly over Downtown skyscrapers!
    const lookNearDist = Math.min(horizDist, 24);
    const lookAheadDist = Math.min(horizDist, 56);
    const dirX = horizDist > 0.5 ? dx / horizDist : -Math.sin(v.yaw || 0);
    const dirZ = horizDist > 0.5 ? dz / horizDist : -Math.cos(v.yaw || 0);
    const midObsY =
      horizDist > 12
        ? Math.max(
            this.getAircraftSupportHeightAt(v.pos.x, v.pos.z, 175, true),
            this.getAircraftSupportHeightAt(
              v.pos.x + dirX * lookNearDist,
              v.pos.z + dirZ * lookNearDist,
              175,
              false
            ),
            this.getAircraftSupportHeightAt(
              v.pos.x + dirX * lookAheadDist,
              v.pos.z + dirZ * lookAheadDist,
              175,
              false
            )
          )
        : desiredTouchY;

    // Initial vertical liftoff clearance when departing from a rooftop or enclosed courtyard:
    // Latch `task.initialClimbDone = true` permanently once the helicopter reaches liftoffClearY OR clears 22m
    // horizontally from pickupPos so descending toward a lower destination (e.g. C Skyscraper Roof -> HQ Base)
    // NEVER re-triggers the 4.0 m/s liftoff speed clamp mid-flight!
    const distFromOriginH = task.pickupPos
      ? Math.hypot(v.pos.x - task.pickupPos.x, v.pos.z - task.pickupPos.z)
      : 999;
    if (
      isGoingToDest &&
      !task.initialClimbDone &&
      (v.pos.y >= (task.liftoffClearY || desiredTouchY) - 2.2 || distFromOriginH > 22)
    ) {
      task.initialClimbDone = true;
    }
    const needInitialClimb =
      isGoingToDest &&
      !task.initialClimbDone &&
      horizDist > 18 &&
      v.pos.y < (task.liftoffClearY || desiredTouchY) - 2.2;

    // Smooth Cruise -> Approach Flare -> Vertical Cushion Touchdown Speed Profile
    // Express long-haul cruise (`horizDist > 240m`, e.g., C Rooftop <-> Main Base ~1,500m) scales smoothly up to 102 m/s!
    const baseCruise = Math.max(v.speed || 68, 76);
    const expressCruise = Math.max(v.maxSpeed || 88, 102);
    const maxCruise =
      horizDist > 260
        ? expressCruise
        : horizDist > 140
        ? THREE.MathUtils.lerp(baseCruise, expressCruise, (horizDist - 140) / 120)
        : baseCruise;
    const desiredHorizSpd = needInitialClimb
      ? 4.5
      : horizDist > 125
      ? maxCruise
      : horizDist > 22
      ? THREE.MathUtils.lerp(8.5, baseCruise, (horizDist - 22) / 103)
      : horizDist > 0.35
      ? Math.max(0.85, horizDist * 0.55)
      : 0;

    if (horizDist > 2.0) {
      const desYaw = Math.atan2(-dx, -dz);
      let yErr = desYaw - (v.yaw || 0);
      while (yErr > Math.PI) yErr -= Math.PI * 2;
      while (yErr < -Math.PI) yErr += Math.PI * 2;
      v.yaw = (v.yaw || 0) + THREE.MathUtils.clamp(yErr * 2.1, -1.45, 1.45) * dt;
      v.roll = THREE.MathUtils.lerp(
        v.roll || 0,
        THREE.MathUtils.clamp(yErr * 0.55, -0.38, 0.38),
        Math.min(1, dt * 3.5)
      );
    } else {
      v.roll = THREE.MathUtils.lerp(v.roll || 0, 0, Math.min(1, dt * 5.0));
    }

    const curHorizSpd = Math.hypot(v._heliVelX, v._heliVelZ);
    const desVx = horizDist > 0.4 ? dirX * desiredHorizSpd : 0;
    const desVz = horizDist > 0.4 ? dirZ * desiredHorizSpd : 0;
    const maxHorizAccel =
      curHorizSpd > desiredHorizSpd + 3 ? 18.5 : horizDist > 180 ? 18.0 : 12.5;
    const dvx = desVx - v._heliVelX;
    const dvz = desVz - v._heliVelZ;
    const dvLen = Math.hypot(dvx, dvz);
    if (dvLen > maxHorizAccel * dt && dvLen > 0.001) {
      v._heliVelX += (dvx / dvLen) * maxHorizAccel * dt;
      v._heliVelZ += (dvz / dvLen) * maxHorizAccel * dt;
    } else {
      v._heliVelX = desVx;
      v._heliVelZ = desVz;
    }

    // Realistic visual cyclic nose pitch: tilts nose down when accelerating/cruising, flares nose UP when braking into LZ!
    const isFlareBraking = horizDist < 90 && curHorizSpd > desiredHorizSpd + 2.2;
    const targetPitch =
      horizDist <= 3.0 && curHorizSpd < 2.0
        ? 0
        : isFlareBraking
        ? THREE.MathUtils.clamp((curHorizSpd - desiredHorizSpd) * 0.032, 0.08, 0.34)
        : -THREE.MathUtils.clamp((desiredHorizSpd / Math.max(30, maxCruise)) * 0.32, 0, 0.34);
    v.pitch = THREE.MathUtils.lerp(v.pitch || 0, targetPitch, Math.min(1, dt * 3.6));

    // Altitude profile: clear obstacles en route, then descend smoothly onto rooftop / ground pad
    const safeCruiseY = Math.max(midObsY + 18, desiredTouchY + 22, 58);
    const targetAlt = needInitialClimb
      ? Math.max(task.liftoffClearY, midObsY + 14)
      : horizDist > 55
      ? safeCruiseY
      : horizDist > 10
      ? THREE.MathUtils.lerp(desiredTouchY + 3.2, safeCruiseY, (horizDist - 10) / 45)
      : desiredTouchY;

    const altErr = targetAlt - v.pos.y;
    const maxClimb = 11.2;
    const maxSink = horizDist < 12 && Math.abs(altErr) < 6 ? 2.4 : 7.5;
    const desVy = THREE.MathUtils.clamp(altErr * 1.85, -maxSink, maxClimb);
    v._heliVelY = THREE.MathUtils.lerp(v._heliVelY, desVy, Math.min(1, dt * 4.2));

    let candHeliX = THREE.MathUtils.clamp(v.pos.x + v._heliVelX * dt, -2400, 2400);
    let candHeliZ = THREE.MathUtils.clamp(v.pos.z + v._heliVelZ * dt, -1650, 1650);
    let candHeliY = v.pos.y + v._heliVelY * dt;
    if (
      candHeliY < 132.0 &&
      this.checkAircraftBuildingCollisionAt(candHeliX, candHeliY, candHeliZ, 2.8, 2.4)
    ) {
      const xSlideOk = !this.checkAircraftBuildingCollisionAt(candHeliX, candHeliY, v.pos.z, 2.8, 2.4);
      const zSlideOk = !this.checkAircraftBuildingCollisionAt(v.pos.x, candHeliY, candHeliZ, 2.8, 2.4);
      if (xSlideOk) {
        candHeliZ = v.pos.z;
        v._heliVelZ *= 0.2;
      } else if (zSlideOk) {
        candHeliX = v.pos.x;
        v._heliVelX *= 0.2;
      } else {
        candHeliX = v.pos.x;
        candHeliZ = v.pos.z;
        v._heliVelX *= 0.2;
        v._heliVelZ *= 0.2;
      }
      v._heliVelY = Math.max(v._heliVelY, 9.0);
      candHeliY = v.pos.y + v._heliVelY * dt;
    }
    v.pos.x = candHeliX;
    v.pos.z = candHeliZ;
    const curSupportY = this.getAircraftSupportHeightAt(v.pos.x, v.pos.z, Math.max(v.pos.y, candHeliY) + 4.0, true);
    v.pos.y = Math.max(curSupportY, candHeliY);
    if (v.pos.y <= curSupportY + 0.04 && targetAlt <= curSupportY + 0.25) {
      v.pos.y = curSupportY;
      v._heliVelY = 0;
    }
    v.forwardSpeed = Math.hypot(v._heliVelX, v._heliVelZ);
    if (!v.velVector) v.velVector = new THREE.Vector3();
    v.velVector.set(v._heliVelX, v._heliVelY, v._heliVelZ);

    // Spin 3D Main & Tail Rotors
    if (v.mesh?.userData) {
      v._rotorSpinSpeed = 29.0;
      const dRot = v._rotorSpinSpeed * dt;
      if (v.mesh.userData.mainRotorHub) v.mesh.userData.mainRotorHub.rotation.y += dRot;
      if (v.mesh.userData.coaxUpperRotorHub) v.mesh.userData.coaxUpperRotorHub.rotation.y -= dRot;
      if (v.mesh.userData.tailRotorHub) v.mesh.userData.tailRotorHub.rotation.x += dRot * 1.85;
    }

    // Phase Arrival Checks & Radio Callouts
    const vertDist = Math.abs(v.pos.y - desiredTouchY);
    if (!isGoingToDest && horizDist <= 5.5 && vertDist <= 4.5) {
      task.phase = 'HOLDING_FOR_PICKUP';
      if (!task.pickupAnnounced) {
        task.pickupAnnounced = true;
        sound.playRadioBeep?.(true);
        player?.onAwardXp?.(
          0,
          `🚁 AIRLIFT-1 ON STATION! WALK UP & PRESS [E] TO BOARD FOR ${task.destLabel}!`
        );
      }
    } else if (isGoingToDest && horizDist <= 3.2 && vertDist <= 1.8 && v.forwardSpeed < 2.5) {
      task.phase = 'ARRIVED_AT_DEST';
      v._heliVelX = 0;
      v._heliVelZ = 0;
      v.forwardSpeed = 0;
      v.pitch = 0;
      v.roll = 0;
      if (!task.arrivedAnnounced) {
        task.arrivedAnnounced = true;
        sound.playRadioBeep?.(true);
        player?.onAwardXp?.(
          25,
          `🚁🎯 AIRLIFT TOUCHDOWN AT ${task.destLabel}! PRESS [E] TO STEP OUT ON ROOF/LZ (OR [K] FOR NEXT LZ)!`
        );
      }
    }
  }

  /**
   * Bridge-aware & Building-avoiding AI Ground Chauffeur for Armored APC, 6x6 Supply Truck & Humvee Rides!
   */
  stepAiGroundRide(v, dt, player) {
    const task = v.rideTask;
    if (!task || !task.active) return;

    if (task.phase === 'RTB_DEPART') {
      task.departDelay = Math.max(0, (task.departDelay || 0) - dt);
      v.forwardSpeed = 0;
      if (task.departDelay <= 0) {
        task.active = false;
        if (player && player.activeRideVehicle === v) player.activeRideVehicle = null;
      }
      return;
    }

    if (task.phase === 'AWAITING_DEST' || ((task.phase === 'EN_ROUTE_TO_DEST' || task.phase === 'ARRIVED_AT_DEST') && !task.destPos)) {
      v.forwardSpeed = 0;
      const gY = this.world ? this.world.getGroundHeightAt(v.pos.x, v.pos.z) : v.pos.y;
      v.pos.y = gY;
      return;
    }

    const isGoingToDest = task.phase === 'EN_ROUTE_TO_DEST' || task.phase === 'ARRIVED_AT_DEST';
    const rawGoal = isGoingToDest ? task.destPos : task.pickupPos;
    if (!rawGoal) return;

    // Route cleanly across the nearest bridge if crossing the central river (`|x| < 34`)
    let targetX = rawGoal.x;
    let targetZ = rawGoal.z;
    if (Math.sign(v.pos.x) !== Math.sign(targetX) && Math.abs(v.pos.x) > 34) {
      const bridgeZ = Math.abs(v.pos.z) < 220 ? 0 : v.pos.z > 0 ? 400 : -400;
      if (Math.abs(v.pos.z - bridgeZ) > 26) {
        targetX = Math.sign(v.pos.x) * 42;
        targetZ = bridgeZ;
      }
    }

    const dx = targetX - v.pos.x;
    const dz = targetZ - v.pos.z;
    const dist = Math.hypot(dx, dz);
    const goalDist = Math.hypot(rawGoal.x - v.pos.x, rawGoal.z - v.pos.z);
    const stopRadius = isGoingToDest ? 7.5 : 6.5;

    if (goalDist <= stopRadius) {
      const brakeStep = 14.0 * dt;
      v.forwardSpeed =
        Math.abs(v.forwardSpeed || 0) <= brakeStep
          ? 0
          : v.forwardSpeed - Math.sign(v.forwardSpeed) * brakeStep;
      if (Math.abs(v.forwardSpeed) < 0.4) {
        v.forwardSpeed = 0;
        if (!isGoingToDest) {
          task.phase = 'HOLDING_FOR_PICKUP';
          if (!task.pickupAnnounced) {
            task.pickupAnnounced = true;
            sound.playRadioBeep?.(true);
            player?.onAwardXp?.(
              0,
              `🛡️ TRANSPORT READY FOR PICKUP! PRESS [E] TO BOARD FOR ${task.destLabel}!`
            );
          }
        } else {
          task.phase = 'ARRIVED_AT_DEST';
          if (!task.arrivedAnnounced) {
            task.arrivedAnnounced = true;
            sound.playRadioBeep?.(true);
            player?.onAwardXp?.(
              25,
              `🛡️🎯 ARRIVED AT ${task.destLabel}! PRESS [E] TO DISEMBARK (OR [K] TO PICK NEXT LZ)!`
            );
          }
        }
      }
    } else {
      let desiredYaw = Math.atan2(-dx, -dz);
      if (this.world?.isVehicleBoxBlocked) {
        const lookDist = (v.hullHalfLength || 3.2) + 7.0;
        const tx = v.pos.x - Math.sin(desiredYaw) * lookDist;
        const tz = v.pos.z - Math.cos(desiredYaw) * lookDist;
        if (this.world.isVehicleBoxBlocked(tx, tz, desiredYaw, v.hullHalfWidth || 1.75, 2.2, 1.0)) {
          for (const off of [0.55, -0.55, 1.05, -1.05, 1.5, -1.5]) {
            const ay = desiredYaw + off;
            const ax = v.pos.x - Math.sin(ay) * lookDist;
            const az = v.pos.z - Math.cos(ay) * lookDist;
            if (!this.world.isVehicleBoxBlocked(ax, az, ay, v.hullHalfWidth || 1.75, 2.2, 0.9)) {
              desiredYaw = ay;
              break;
            }
          }
        }
      }
      let yDiff = desiredYaw - (v.yaw || 0);
      while (yDiff > Math.PI) yDiff -= Math.PI * 2;
      while (yDiff < -Math.PI) yDiff += Math.PI * 2;
      const maxTurn = 1.65 * dt;
      v.yaw = (v.yaw || 0) + THREE.MathUtils.clamp(yDiff, -maxTurn, maxTurn);

      const topSpd = v.speed || 22;
      const desSpd =
        goalDist < 28
          ? THREE.MathUtils.lerp(5.5, topSpd, goalDist / 28)
          : Math.abs(yDiff) > 0.7
          ? topSpd * 0.52
          : topSpd;
      const curSpd = v.forwardSpeed || 0;
      const accelStep = (curSpd < desSpd ? 6.8 : 11.5) * dt;
      v.forwardSpeed =
        Math.abs(desSpd - curSpd) <= accelStep
          ? desSpd
          : curSpd + Math.sign(desSpd - curSpd) * accelStep;
    }

    // When unboarded (`!v.driver`), `VehicleManager.update` steps position below line 5209;
    // when player is onboard (`v.driver === player`), step hull position cleanly here!
    if (v.driver === player && Math.abs(v.forwardSpeed || 0) > 0.02) {
      const nextX = THREE.MathUtils.clamp(v.pos.x - Math.sin(v.yaw) * v.forwardSpeed * dt, -2550, 2550);
      const nextZ = THREE.MathUtils.clamp(v.pos.z - Math.cos(v.yaw) * v.forwardSpeed * dt, -1700, 1700);
      const safeNext = this.world?.pushOutOfBuildingFootprint
        ? this.world.pushOutOfBuildingFootprint(nextX, nextZ, (v.hullHalfWidth || 1.75) + 0.4)
        : { x: nextX, z: nextZ };
      if (!this.isGroundStepBlockedByBridgeOrCliff(v, safeNext.x, safeNext.z, v.pos.y)) {
        v.pos.x = safeNext.x;
        v.pos.z = safeNext.z;
        v.pos.y = this.world ? this.world.getGroundHeightAt(v.pos.x, v.pos.z) : v.pos.y;
      } else {
        v.forwardSpeed = 0;
      }
      v.mesh.position.copy(v.pos);
      v.mesh.rotation.set(v.pitch || 0, v.yaw || 0, v.roll || 0, 'YXZ');
    }
  }

  /**
   * Prevents ground vehicles from teleporting across destroyed river bridge spans or climbing
   * sheer vertical cliffs (e.g. jumping +5m straight out of the river back onto a broken bridge deck).
   */
  isGroundStepBlockedByBridgeOrCliff(v, candX, candZ, curY = v?.pos?.y ?? 0) {
    if (!this.world || typeof this.world.getGroundHeightAt !== 'function') return false;
    const candGroundY = this.world.getGroundHeightAt(candX, candZ);
    // 1. Sheer vertical climb guard: NO ground vehicle (even amphibious APC) can teleport +1.85m straight up a concrete abutment!
    if (candGroundY - curY > 1.85) {
      return true;
    }
    const isAmphibious = v?.type === 'apc';
    if (!isAmphibious) {
      // 2. Destroyed bridge gap edge barrier: non-amphibious vehicles on a bridge abutment stop at the broken span lip (|x| < 16.5)
      if (
        Math.abs(candX) < 16.5 &&
        typeof this.world.isBridgeDestroyedAtZ === 'function' &&
        this.world.isBridgeDestroyedAtZ(candZ)
      ) {
        if (curY >= -0.25 || Math.abs(v?.pos?.x ?? 0) >= 15.8) {
          return true;
        }
      }
      // 3. Bridge drop-off guard: prevent non-amphibious vehicles on a bridge deck from clipping sideways straight into deep river water
      if (
        curY >= 0.4 &&
        typeof this.world.isOnBridgeDeck === 'function' &&
        this.world.isOnBridgeDeck(v?.pos?.x ?? candX, v?.pos?.z ?? candZ) &&
        typeof this.world.isRiverWaterAt === 'function' &&
        this.world.isRiverWaterAt(candX, candZ) &&
        curY - candGroundY > 2.2
      ) {
        return true;
      }
    }
    return false;
  }
}
