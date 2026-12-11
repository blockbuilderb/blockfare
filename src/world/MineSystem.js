import * as THREE from '../../vendor/three.module.js';
import { sound } from '../audio.js?v=213';

function markShared(asset) {
  if (asset) {
    if (!asset.userData) asset.userData = {};
    asset.userData.shared = true;
  }
  return asset;
}

const _atMineBodyGeo = markShared(new THREE.CylinderGeometry(0.42, 0.46, 0.14, 8));
const _atMineBodyMat = markShared(
  new THREE.MeshStandardMaterial({ color: 0x4b533b, roughness: 0.78, metalness: 0.25 })
);
const _atMinePlateGeo = markShared(new THREE.CylinderGeometry(0.22, 0.24, 0.05, 8));
const _atMinePlateMat = markShared(
  new THREE.MeshStandardMaterial({ color: 0x2f3640, roughness: 0.65, metalness: 0.45 })
);
const _apMineBodyGeo = markShared(new THREE.BoxGeometry(0.32, 0.18, 0.14));
const _apMineBodyMat = markShared(
  new THREE.MeshStandardMaterial({ color: 0x3b4d36, roughness: 0.82, metalness: 0.15 })
);
const _mineLedGeo = markShared(new THREE.BoxGeometry(0.08, 0.05, 0.08));
const _mineLedUsMat = markShared(new THREE.MeshBasicMaterial({ color: 0x00d2d3 }));
const _mineLedRuMat = markShared(new THREE.MeshBasicMaterial({ color: 0xff5252 }));
const _mineSparkColor = new THREE.Color(0xff9f1a);

const MAX_AT_MINES_PER_TEAM = 28;
const MAX_AP_MINES_PER_TEAM = 28;

/**
 * Deployable Landmine System:
 * - `AT_MINE` (M15 / TM-62 Anti-Tank Mine): Triggered by hostile ground vehicles (3.4m radius).
 *   Deals 680 underbelly DMG, snaps tank tracks (`BROKEN`), and damages engine (`FUEL_LEAK`/`CRITICAL`).
 * - `AP_MINE` (M18A1 / PMN Anti-Personnel Mine): Triggered by hostile infantry (2.15m radius).
 *   Deals 145 directional shrapnel DMG in 4.2m blast radius.
 * - Counterplay: Explosions (`detonateMinesInRadius`) clear/chain-detonate enemy mines!
 */
export class MineSystem {
  constructor(scene, world) {
    this.scene = scene || null;
    this.world = world || null;
    this.mines = [];
    this._nextId = 1;
  }

  _buildMineMesh(type, team) {
    const grp = new THREE.Group();
    const isAt = type === 'AT_MINE';
    const body = new THREE.Mesh(
      isAt ? _atMineBodyGeo : _apMineBodyGeo,
      isAt ? _atMineBodyMat : _apMineBodyMat
    );
    body.position.y = isAt ? 0.07 : 0.09;
    grp.add(body);
    if (isAt) {
      const plate = new THREE.Mesh(_atMinePlateGeo, _atMinePlateMat);
      plate.position.y = 0.15;
      grp.add(plate);
    }
    const led = new THREE.Mesh(_mineLedGeo, team === 'RU' ? _mineLedRuMat : _mineLedUsMat);
    led.position.y = isAt ? 0.19 : 0.20;
    grp.add(led);
    return grp;
  }

  _removeMineAt(idx) {
    const m = this.mines[idx];
    if (!m) return;
    if (m.mesh && this.scene) {
      this.scene.remove(m.mesh);
    }
    this.mines.splice(idx, 1);
  }

  placeMine(type = 'AT_MINE', pos, team = 'US', owner = null, flagId = null) {
    if (!pos) return null;
    const normType = type === 'AP_MINE' ? 'AP_MINE' : 'AT_MINE';
    const cap = normType === 'AT_MINE' ? MAX_AT_MINES_PER_TEAM : MAX_AP_MINES_PER_TEAM;

    // Enforce per-team cap by evicting oldest mine of same team & type
    let teamTypeCount = 0;
    let oldestIdx = -1;
    for (let i = 0; i < this.mines.length; i++) {
      const m = this.mines[i];
      if (m.team === team && m.type === normType) {
        teamTypeCount++;
        if (oldestIdx < 0) oldestIdx = i;
      }
    }
    if (teamTypeCount >= cap && oldestIdx >= 0) {
      this._removeMineAt(oldestIdx);
    }

    const gy = this.world && typeof this.world.getGroundHeightAt === 'function'
      ? this.world.getGroundHeightAt(pos.x, pos.z)
      : pos.y || 0;
    const minePos = new THREE.Vector3(pos.x, gy, pos.z);
    const mesh = this.scene ? this._buildMineMesh(normType, team) : null;
    if (mesh) {
      mesh.position.copy(minePos);
      this.scene.add(mesh);
    }

    const mine = {
      id: this._nextId++,
      type: normType,
      team,
      owner,
      flagId,
      pos: minePos,
      mesh,
      armTimer: 1.0, // 1s safety arming delay
      detonated: false
    };
    this.mines.push(mine);
    return mine;
  }

  countMinesForFlag(flagId, team, type) {
    let n = 0;
    for (let i = 0; i < this.mines.length; i++) {
      const m = this.mines[i];
      if (m.flagId === flagId && m.team === team && m.type === type) n++;
    }
    return n;
  }

  /**
   * Engineer counterplay: safely defuses/disarms the closest landmine within `radius` meters
   * (prioritizing enemy mines, or disarming friendly mines if right on top of them).
   */
  defuseNearestMine(pos, radius = 4.2, defuserTeam = null) {
    if (!pos || this.mines.length === 0) return null;
    const radSq = radius * radius;
    let bestIdx = -1;
    let bestScore = Infinity;
    for (let i = 0; i < this.mines.length; i++) {
      const m = this.mines[i];
      const dx = m.pos.x - pos.x;
      const dz = m.pos.z - pos.z;
      const dy = (m.pos.y || 0) - (pos.y || 0);
      const dSq = dx * dx + dz * dz;
      if (dSq > radSq || Math.abs(dy) > 2.6) continue;
      // Prioritize hostile mines over friendly mines
      const score = dSq + (defuserTeam && m.team === defuserTeam ? 100 : 0);
      if (score < bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }
    if (bestIdx < 0) return null;
    const mine = this.mines[bestIdx];
    this._removeMineAt(bestIdx);
    return mine;
  }

  /**
   * Counterplay: Explosions (tank shells, grenades, artillery) clear/chain-detonate mines within radius.
   */
  detonateMinesInRadius(blastPos, radius = 5.0) {
    if (!blastPos || this.mines.length === 0) return 0;
    const clearRadSq = (radius + 2.8) * (radius + 2.8);
    let cleared = 0;
    for (let i = this.mines.length - 1; i >= 0; i--) {
      const m = this.mines[i];
      if (m.pos.distanceToSquared(blastPos) <= clearRadSq) {
        this.world?.spawnDebris?.(m.pos.clone().add(new THREE.Vector3(0, 0.3, 0)), _mineSparkColor, 4);
        this._removeMineAt(i);
        cleared++;
      }
    }
    return cleared;
  }

  update(dt, vehicleManager, botManager, player, onExplosionDamage = null) {
    if (this.mines.length === 0) return 0;
    const safeDt = Math.min(0.2, Math.max(0, dt || 0));
    const vehicles = vehicleManager && Array.isArray(vehicleManager.vehicles) ? vehicleManager.vehicles : [];
    const bots = botManager && Array.isArray(botManager.bots) ? botManager.bots : [];
    let detonations = 0;

    for (let i = this.mines.length - 1; i >= 0; i--) {
      const m = this.mines[i];
      if (m.armTimer > 0) {
        m.armTimer -= safeDt;
        continue;
      }

      // Autonomous AI Engineer Mine-Sweeping: alive Engineers spot & safely disarm hostile mines within 5.5m!
      let disarmedByAiEng = false;
      for (let bi = 0; bi < bots.length; bi++) {
        const b = bots[bi];
        if (!b || b.dead || b.downed || b.ridingVehicle || b.drivingVehicle) continue;
        if (b.role !== 'ENGINEER' || b.team === m.team || !b.pos) continue;
        const edx = b.pos.x - m.pos.x;
        const edz = b.pos.z - m.pos.z;
        if (edx * edx + edz * edz <= 5.5 * 5.5 && Math.abs((b.pos.y || 0) - m.pos.y) <= 2.4) {
          this._removeMineAt(i);
          disarmedByAiEng = true;
          if (player && b.team === player.team && player.pos.distanceTo(b.pos) <= 65) {
            player.onAwardXp?.(0, `🔧 ALLIED ENGINEER DISARMED ENEMY ${m.type === 'AT_MINE' ? 'AT' : 'AP'} MINE!`);
          }
          break;
        }
      }
      if (disarmedByAiEng) continue;

      if (m.type === 'AT_MINE') {
        let triggeredVeh = null;
        for (let vi = 0; vi < vehicles.length; vi++) {
          const v = vehicles[vi];
          if (!v || v.dead || v.isAircraft || v.isEmplacement || v.team === m.team) continue;
          const trigRad = v.type === 'bike' || v.type === 'atv' ? 2.5 : 3.5;
          const dx = v.pos.x - m.pos.x;
          const dz = v.pos.z - m.pos.z;
          if (dx * dx + dz * dz <= trigRad * trigRad && Math.abs((v.pos.y || 0) - m.pos.y) <= 2.4) {
            triggeredVeh = v;
            break;
          }
        }
        if (triggeredVeh) {
          // TWMP Mine Plow / Mine Rollers / Assault Dozer Blade sweeps hostile AT mines harmlessly ahead of tracks!
          if (triggeredVeh.hasMinePlow || triggeredVeh.hasDozerBlade) {
            const sweepPos = m.pos.clone();
            this._removeMineAt(i);
            this.world?.spawnDebris?.(sweepPos, _mineSparkColor, 5);
            sound.playBuildHammer?.();
            if (triggeredVeh.driver === player && player) {
              player.onAwardXp?.(25, '🚜 MINE PLOW SWEPT ENEMY AT MINE HARMLESSLY (+25 XP)!');
            }
            continue;
          }

          detonations++;
          const blastPos = m.pos.clone();
          const owner = m.owner;
          const team = m.team;
          this._removeMineAt(i);

          this.world?.spawnExplosionVisual?.(blastPos, 6.5);
          this.world?.spawnDebris?.(blastPos, _mineSparkColor, 12);
          sound.playExplosion?.(
            player ? player.pos.distanceTo(blastPos) : 0,
            0,
            1.15
          );

          // Devastating underbelly AT blast: snaps tank tracks immediately + damages engine!
          if (triggeredVeh.subsystems) {
            triggeredVeh.subsystems.tracks = 'BROKEN';
            triggeredVeh.subsystems.engine =
              triggeredVeh.hp < (triggeredVeh.maxHp || 1600) * 0.65 ? 'CRITICAL' : 'FUEL_LEAK';
          }
          triggeredVeh.forwardSpeed = (triggeredVeh.forwardSpeed || 0) * 0.1;

          const ownerName = owner?.name || (team === 'RU' ? 'RU ENGINEER' : 'US ENGINEER');
          const wepLabel = team === 'RU' ? 'TM-62 ANTI-TANK MINE' : 'M15 ANTI-TANK MINE';
          const isPlayerOwner = Boolean(player && owner === player);
          if (vehicleManager && typeof vehicleManager.damageVehicle === 'function') {
            vehicleManager.damageVehicle(
              triggeredVeh,
              680,
              ownerName,
              team,
              wepLabel,
              player?.onKillEvent || null,
              isPlayerOwner ? player.onAwardXp : null,
              blastPos
            );
          }
          if (triggeredVeh.driver === player && player) {
            player.addShake?.(0.55);
            player.onAwardXp?.(0, '💥 HIT ANTI-TANK MINE! TRACKS SNAPPED & ENGINE DAMAGED — HOLD [R] TO REPAIR!');
          } else if (isPlayerOwner && player?.onAwardXp) {
            player.score = (player.score || 0) + 120;
            player.onAwardXp(120, `💣 ANTI-TANK MINE HIT ${triggeredVeh.name.split(' (')[0]} (+120 XP • TRACKS SNAPPED!)`);
          }
        }
      } else {
        // AP_MINE (Anti-Personnel Landmine)
        let triggered = false;
        const trigRadSq = 2.15 * 2.15;
        if (
          player &&
          !player.dead &&
          !player.downed &&
          !player.activeVehicle &&
          player.team !== m.team &&
          player.pos.distanceToSquared(m.pos) <= trigRadSq
        ) {
          triggered = true;
        }
        if (!triggered) {
          for (let bi = 0; bi < bots.length; bi++) {
            const b = bots[bi];
            if (!b || b.dead || b.downed || b.drivingVehicle || b.ridingVehicle || b.team === m.team) continue;
            if (b.pos.distanceToSquared(m.pos) <= trigRadSq) {
              triggered = true;
              break;
            }
          }
        }
        if (triggered) {
          detonations++;
          const blastPos = m.pos.clone();
          const owner = m.owner;
          const team = m.team;
          this._removeMineAt(i);

          this.world?.spawnExplosionVisual?.(blastPos, 4.2);
          this.world?.spawnDebris?.(blastPos, _mineSparkColor, 8);
          sound.playExplosion?.(player ? player.pos.distanceTo(blastPos) : 0, 0, 0.82);

          const wepLabel = team === 'RU' ? 'PMN ANTI-PERSONNEL MINE' : 'M18A1 CLAYMORE AP MINE';
          if (typeof onExplosionDamage === 'function') {
            onExplosionDamage(blastPos, 4.5, 145, owner || { team, name: `${team} MINE` }, 0, wepLabel);
          } else {
            // Direct fallback for headless unit tests
            for (let bi = 0; bi < bots.length; bi++) {
              const b = bots[bi];
              if (!b || b.dead || b.downed || b.team === team) continue;
              if (b.pos.distanceToSquared(blastPos) <= 4.5 * 4.5 && typeof botManager?.damageBot === 'function') {
                botManager.damageBot(b, 145, owner?.name || `${team} MINE`, team, wepLabel, false, null, null);
              }
            }
          }
        }
      }
    }
    return detonations;
  }

  reset() {
    for (let i = this.mines.length - 1; i >= 0; i--) {
      this._removeMineAt(i);
    }
  }

  dispose() {
    this.reset();
  }
}
