import * as THREE from '../../vendor/three.module.js';
import { events } from '../events.js?v=200';

function markShared(asset) {
  if (asset) {
    if (!asset.userData) asset.userData = {};
    asset.userData.shared = true;
  }
  return asset;
}

const _flagPoleGeo = markShared(new THREE.CylinderGeometry(0.14, 0.14, 10.5, 8));
const _flagPoleMat = markShared(new THREE.MeshStandardMaterial({ color: 0xdcdde1, metalness: 0.5 }));
const _flagBannerGeo = markShared(new THREE.BoxGeometry(2.6, 1.5, 0.14));
const _flagRingGeos = new Map();

const _colUS = new THREE.Color(0x3498db);
const _colRU = new THREE.Color(0xe74c3c);
const _colNeutral = new THREE.Color(0x95a5a6);

function resolveUnitCapturePos(world, u) {
  if (!u || u.dead) return null;
  const veh =
    (u.activeVehicle && !u.activeVehicle.dead ? u.activeVehicle : null) ||
    (u.drivingVehicle && !u.drivingVehicle.dead ? u.drivingVehicle : null) ||
    (u.ridingVehicle && !u.ridingVehicle.dead ? u.ridingVehicle : null);
  if (veh) {
    if (veh.isAircraft) {
      const gY = typeof world.getGroundHeightAt === 'function'
        ? world.getGroundHeightAt(veh.pos.x, veh.pos.z)
        : 0;
      if (veh.pos.y - gY > 22.0) return null;
    }
    return veh.pos;
  }
  return u.pos || null;
}

const _flagTally = {
  world: null,
  flag: null,
  playerUnit: null,
  fx: 0,
  fz: 0,
  radSq: 0,
  defenderWeightMult: 1.35,
  usSoldiers: 0,
  ruSoldiers: 0,
  usWeight: 0,
  ruWeight: 0,
  usDownedExcluded: 0,
  ruDownedExcluded: 0
};

function tallyCaptureUnit(u, distSq) {
  if (!u || u.dead) return;
  const st = _flagTally;
  // CRITICAL: Downed / incapacitated / bleeding-out bodies MUST be 100% excluded
  // from forward base taking points & capture progress calculations!
  const isDownedBody =
    Boolean(u.downed) ||
    (typeof u.hp === 'number' && u.hp <= 0) ||
    (typeof u.bleedOutTimer === 'number' && u.bleedOutTimer > 0) ||
    (typeof u.downedTimer === 'number' && u.downedTimer > 0) ||
    (typeof u.postReviveTimer === 'number' && u.postReviveTimer > 1.05);

  if (isDownedBody) {
    if (u.team === 'US') st.usDownedExcluded++;
    else if (u.team === 'RU') st.ruDownedExcluded++;
    return;
  }

  // Active standing/fighting units & ground armor crews:
  // Give the human player 5x capture weight (6x when right on the flagpole <=16m)
  const isInnerCore = distSq <= 256;
  const baseWeight = u === st.playerUnit ? (isInnerCore ? 6 : 5) : 1;
  const isDefenderOfBase = st.flag.owner !== 'NEUTRAL' && u.team === st.flag.owner;
  const weight = isDefenderOfBase ? baseWeight * st.defenderWeightMult : baseWeight;
  if (u.team === 'US') {
    st.usSoldiers++;
    st.usWeight += weight;
  } else if (u.team === 'RU') {
    st.ruSoldiers++;
    st.ruWeight += weight;
  }
}

function _flagGridVisitor(bot, dSq) {
  const st = _flagTally;
  if (bot === st.playerUnit) return;
  const bPos = resolveUnitCapturePos(st.world, bot);
  if (!bPos) return;
  let effDSq = dSq;
  if (bPos !== bot.pos) {
    const bdx = bPos.x - st.fx;
    const bdz = bPos.z - st.fz;
    effDSq = bdx * bdx + bdz * bdz;
  }
  if (effDSq <= st.radSq) {
    tallyCaptureUnit(bot, effDSq);
  }
}

function getSharedFlagRingGeo(radius) {
  const key = Math.round(radius * 100);
  let geo = _flagRingGeos.get(key);
  if (!geo) {
    geo = new THREE.RingGeometry(radius - 0.4, radius, 36);
    geo.rotateX(-Math.PI / 2);
    markShared(geo);
    _flagRingGeos.set(key, geo);
  }
  return geo;
}

export const ConquestSystem = {
  buildConquestFlags() {
    for (const flag of this.flags) {
      const group = new THREE.Group();
      group.position.copy(flag.pos);

      const pole = new THREE.Mesh(_flagPoleGeo, _flagPoleMat);
      pole.position.y = 5.25;
      pole.castShadow = true;
      group.add(pole);

      const initHex = this.getTeamHex(flag.owner);
      const bannerMat = new THREE.MeshStandardMaterial({
        color: initHex,
        roughness: 0.5
      });
      const banner = new THREE.Mesh(_flagBannerGeo, bannerMat);
      banner.position.set(1.35, 9.0, 0);
      group.add(banner);

      const ringGeo = getSharedFlagRingGeo(flag.radius);
      const ringMat = new THREE.MeshBasicMaterial({
        color: initHex,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.55
      });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.position.y = 0.25;
      group.add(ring);

      this.scene.add(group);
      flag.groupMesh = group;
      flag.bannerMesh = banner;
      flag.zoneMesh = ring;
      flag._lastColorHex = initHex;
      flag.defenseStage = flag.defenseStage || 0;
    }
  },

  getTeamHex(team) {
    if (team === 'US') return 0x3498db;
    if (team === 'RU') return 0xe74c3c;
    return 0x95a5a6;
  },

  /**
   * Clears all Forward Operating Base (FOB A–E) occupation statuses back to 100% fair NEUTRAL (0%)
   * between rounds so neither faction starts the next round holding leftover territory!
   */
  resetFlagsForNewRound() {
    if (!Array.isArray(this.flags)) return;
    for (let i = 0; i < this.flags.length; i++) {
      const flag = this.flags[i];
      flag.owner = 'NEUTRAL';
      flag.lastTeamOwner = 'NEUTRAL';
      flag.captureProgress = 0;
      flag.contested = false;
      flag.zoneClashing = false;
      flag.defenseStage = 0;
      flag.usPresent = 0;
      flag.ruPresent = 0;
      flag.usWeight = 0;
      flag.ruWeight = 0;
      flag.usDownedPresent = 0;
      flag.ruDownedPresent = 0;
      flag._lastColorHex = 0x95a5a6;
      if (flag.bannerMesh) {
        flag.bannerMesh.position.y = 2.4;
        if (flag.bannerMesh.material?.color) {
          flag.bannerMesh.material.color.copy(_colNeutral);
        }
      }
      if (flag.zoneMesh?.material?.color) {
        flag.zoneMesh.material.color.copy(_colNeutral);
      }
    }
  },

  updateFlags(dt, units, onFlagCaptured = null) {
    const unitList = Array.isArray(units)
      ? units
      : units && Array.isArray(onFlagCaptured)
      ? [units, ...onFlagCaptured]
      : units
      ? [units]
      : [];
    const effCallback = typeof onFlagCaptured === 'function' ? onFlagCaptured : null;
    const playerUnit = unitList.length > 0 ? unitList[0] : null;
    const bm =
      this.botManager ||
      (typeof window !== 'undefined' && window.game ? window.game.botManager : null);
    const grid = bm && bm.spatialGrid && bm.spatialGrid.count > 0 ? bm.spatialGrid : null;
    const remotePlayers =
      typeof window !== 'undefined' && window.game?.network?.remotePlayers
        ? window.game.network.remotePlayers
        : null;

    for (let fIdx = 0; fIdx < this.flags.length; fIdx++) {
      const flag = this.flags[fIdx];
      // Real-life & Tactical Shooter Entrenched Defender Advantage (3:1 attacker-to-defender rule):
      // Standing defenders inside their own Friendly Forward Base (plus built Point Defenses) contribute
      // 1.35x to 1.65x hold weight so attackers must bring numerical superiority or clear the garrison!
      const defStageBonus = Math.min(4, flag.defenseStage || 0) * 0.075;
      const defenderWeightMult = 1.35 + defStageBonus;
      const radSq = flag.radius * flag.radius;
      const fx = flag.pos.x;
      const fz = flag.pos.z;

      _flagTally.world = this;
      _flagTally.flag = flag;
      _flagTally.playerUnit = playerUnit;
      _flagTally.fx = fx;
      _flagTally.fz = fz;
      _flagTally.radSq = radSq;
      _flagTally.defenderWeightMult = defenderWeightMult;
      _flagTally.usSoldiers = 0;
      _flagTally.ruSoldiers = 0;
      _flagTally.usWeight = 0;
      _flagTally.ruWeight = 0;
      _flagTally.usDownedExcluded = 0;
      _flagTally.ruDownedExcluded = 0;

      if (grid && units) {
        if (playerUnit && !playerUnit.dead) {
          const pPos = resolveUnitCapturePos(this, playerUnit);
          if (pPos) {
            const pdx = pPos.x - fx;
            const pdz = pPos.z - fz;
            const pDistSq = pdx * pdx + pdz * pdz;
            if (pDistSq <= radSq) {
              tallyCaptureUnit(playerUnit, pDistSq);
            }
          }
        }
        grid.forEachInRadius(fx, fz, flag.radius, _flagGridVisitor);
        if (remotePlayers && remotePlayers.size > 0) {
          for (const rp of remotePlayers.values()) {
            if (!rp || rp.dead) continue;
            const rPos = resolveUnitCapturePos(this, rp);
            if (!rPos) continue;
            const rdx = rPos.x - fx;
            const rdz = rPos.z - fz;
            const rDistSq = rdx * rdx + rdz * rdz;
            if (rDistSq <= radSq) {
              tallyCaptureUnit(rp, rDistSq);
            }
          }
        }
      } else if (unitList.length > 0) {
        for (let i = 0; i < unitList.length; i++) {
          const u = unitList[i];
          if (!u || u.dead) continue;
          const uPos = resolveUnitCapturePos(this, u);
          if (!uPos) continue;
          const dx = uPos.x - fx;
          if (dx > flag.radius || dx < -flag.radius) continue;
          const dz = uPos.z - fz;
          if (dz > flag.radius || dz < -flag.radius) continue;
          const distSq = dx * dx + dz * dz;
          if (distSq <= radSq) {
            tallyCaptureUnit(u, distSq);
          }
        }
      }

      const usSoldiers = _flagTally.usSoldiers;
      const ruSoldiers = _flagTally.ruSoldiers;
      const usWeight = _flagTally.usWeight;
      const ruWeight = _flagTally.ruWeight;
      const usDownedExcluded = _flagTally.usDownedExcluded;
      const ruDownedExcluded = _flagTally.ruDownedExcluded;
      _flagTally.world = null;
      _flagTally.flag = null;
      _flagTally.playerUnit = null;

      flag.usPresent = usSoldiers;
      flag.ruPresent = ruSoldiers;
      flag.usWeight = Math.round(usWeight * 100) / 100;
      flag.ruWeight = Math.round(ruWeight * 100) / 100;
      flag.defenderWeightMult = Math.round(defenderWeightMult * 100) / 100;
      flag.usDownedPresent = usDownedExcluded;
      flag.ruDownedPresent = ruDownedExcluded;
      flag.zoneClashing = usSoldiers > 0 && ruSoldiers > 0;

      if (typeof flag.captureProgress !== 'number') {
        flag.captureProgress = typeof flag.progress === 'number' ? flag.progress : 0;
      }
      const prevOwner = flag.owner;
      const prevContested = Boolean(flag.contested);

      // A forward base is contested / spawn-locked whenever attackers are present in the zone
      // OR the flag's capture progress has been pulled below 85%
      const attackersInZone =
        flag.owner === 'US' ? ruSoldiers : flag.owner === 'RU' ? usSoldiers : 0;
      flag.contested =
        flag.owner !== 'NEUTRAL' &&
        (attackersInZone > 0 || Math.abs(flag.captureProgress) < 85);

      if (!prevContested && flag.contested) {
        events.emit('flag:contested', { flag, usCount: usSoldiers, ruCount: ruSoldiers });
      }

      const netWeight = usWeight - ruWeight;
      if (netWeight !== 0) {
        const speed = Math.min(Math.abs(netWeight), 5) * 16 * dt * Math.sign(netWeight);
        const prevProg = flag.captureProgress;
        flag.captureProgress = Math.max(-100, Math.min(100, flag.captureProgress + speed));

        // If the flag crosses 0 (pulled all the way down from US + or RU -), it immediately becomes NEUTRAL!
        if ((prevProg > 0 && flag.captureProgress <= 0) || (prevProg < 0 && flag.captureProgress >= 0)) {
          flag.owner = 'NEUTRAL';
        }
      }

      if (flag.captureProgress >= 99) {
        flag.captureProgress = 100;
        flag.owner = 'US';
      } else if (flag.captureProgress <= -99) {
        flag.captureProgress = -100;
        flag.owner = 'RU';
      } else if (Math.abs(flag.captureProgress) <= 10) {
        flag.owner = 'NEUTRAL';
      }

      if (prevOwner !== flag.owner && (flag.owner === 'US' || flag.owner === 'RU')) {
        const prevTeamOwner = flag.lastTeamOwner || 'NEUTRAL';
        if (prevTeamOwner !== flag.owner) {
          flag.lastTeamOwner = flag.owner;
          flag.defenseStage = 0;
          events.emit('flag:captured', {
            flag,
            newOwner: flag.owner,
            prevOwner: prevTeamOwner
          });
          if (effCallback && !effCallback._isEventsBridge) {
            effCallback(flag, flag.owner, prevTeamOwner);
          }
        }
      }

      const absProg = Math.abs(flag.captureProgress) * 0.01;
      if (flag.bannerMesh) {
        flag.bannerMesh.position.y = 2.4 + absProg * 6.6;
      }
      const colorHex =
        flag.captureProgress > 10
          ? 0x3498db
          : flag.captureProgress < -10
          ? 0xe74c3c
          : 0x95a5a6;
      if (flag._lastColorHex !== colorHex) {
        flag._lastColorHex = colorHex;
        const targetCol =
          colorHex === 0x3498db ? _colUS : colorHex === 0xe74c3c ? _colRU : _colNeutral;
        if (flag.bannerMesh?.material) flag.bannerMesh.material.color.copy(targetCol);
        if (flag.zoneMesh?.material) flag.zoneMesh.material.color.copy(targetCol);
      }
    }
  }
};
