import * as THREE from '../../vendor/three.module.js';

/**
 * Dynamic Mid-Match Side Missions (Pillar 2.2):
 * Periodically spawns high-value combined-arms side objectives during Conquest matches:
 * 1. DOWNED_PILOT (CSAR Rescue): Pulsing flare beacon in contested territory — extract on foot, by vehicle, or by helicopter!
 * 2. SUPPLY_CONVOY (Ambush / Escort): Intercept an enemy supply truck or escort a friendly convoy to a frontline FOB!
 */
export class SideMissionSystem {
  constructor(scene, world) {
    this.scene = scene || null;
    this.world = world || null;
    this.activeMission = null;
    this.nextMissionTimer = 38.0; // First side mission triggers ~38s into live combat
    this._missionCycle = 0;
    this._beaconGroup = null;
    this._beaconRing = null;
    this._beaconBeam = null;
    this._pulseT = 0;
  }

  _ensureBeaconVisual(colorHex = 0x00d2d3) {
    if (!this.scene) return;
    this._removeBeaconVisual();
    const grp = new THREE.Group();
    const beamGeo = new THREE.CylinderGeometry(0.45, 0.9, 44, 10, 1, true);
    const beamMat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.28,
      side: THREE.DoubleSide,
      depthWrite: false
    });
    const beam = new THREE.Mesh(beamGeo, beamMat);
    beam.position.y = 22;
    grp.add(beam);

    const ringGeo = new THREE.RingGeometry(2.6, 3.6, 24);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
      depthWrite: false
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.y = 0.25;
    grp.add(ring);

    this.scene.add(grp);
    this._beaconGroup = grp;
    this._beaconBeam = beam;
    this._beaconRing = ring;
  }

  _removeBeaconVisual() {
    if (!this._beaconGroup) return;
    if (this.scene) this.scene.remove(this._beaconGroup);
    this._beaconGroup.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) obj.material.dispose();
    });
    this._beaconGroup = null;
    this._beaconBeam = null;
    this._beaconRing = null;
  }

  reset() {
    this.activeMission = null;
    this.nextMissionTimer = 38.0;
    this._removeBeaconVisual();
  }

  dispose() {
    this.reset();
  }

  /**
   * Spawns a new side mission (`DOWNED_PILOT` or `SUPPLY_CONVOY`).
   */
  spawnMission(player, vehicleManager, ui, forceType = null) {
    const team = player?.team || 'US';
    const type = forceType || (this._missionCycle % 2 === 0 ? 'DOWNED_PILOT' : 'SUPPLY_CONVOY');
    this._missionCycle++;

    const flags = Array.isArray(this.world?.flags) ? this.world.flags : [];
    let anchorPos = new THREE.Vector3(0, 1.25, 0);

    if (type === 'SUPPLY_CONVOY' && vehicleManager && Array.isArray(vehicleManager.vehicles)) {
      // Look for a live enemy supply truck to ambush first; fallback to friendly supply truck escort
      let targetTruck = null;
      let mode = 'AMBUSH';
      for (const v of vehicleManager.vehicles) {
        if (v && !v.dead && v.type === 'truck_transport' && v.team !== team) {
          targetTruck = v;
          mode = 'AMBUSH';
          break;
        }
      }
      if (!targetTruck) {
        for (const v of vehicleManager.vehicles) {
          if (v && !v.dead && v.type === 'truck_transport' && v.team === team) {
            targetTruck = v;
            mode = 'ESCORT';
            break;
          }
        }
      }
      if (targetTruck) {
        this.activeMission = {
          type: 'SUPPLY_CONVOY',
          mode,
          title: mode === 'AMBUSH' ? 'AMBUSH ENEMY SUPPLY CONVOY' : 'ESCORT FRIENDLY SUPPLY CONVOY',
          subtitle:
            mode === 'AMBUSH'
              ? 'Destroy the marked enemy 6×6 Supply Truck (+400 XP • +$500)'
              : 'Stay within 32m of the friendly 6×6 Supply Truck for 12s (+350 XP • +$450)',
          targetVehicle: targetTruck,
          pos: targetTruck.pos.clone(),
          timeLeft: 120,
          maxTime: 120,
          progress: 0,
          requiredProgress: mode === 'ESCORT' ? 12.0 : 1.0,
          xpReward: mode === 'AMBUSH' ? 400 : 350,
          cashReward: mode === 'AMBUSH' ? 500 : 450,
          ticketReward: mode === 'AMBUSH' ? 40 : 35
        };
        this._ensureBeaconVisual(mode === 'AMBUSH' ? 0xff5252 : 0x2ecc71);
        if (this._beaconGroup) this._beaconGroup.position.copy(targetTruck.pos);
        ui?.pushSquadRadio?.(
          'OVERLORD',
          mode === 'AMBUSH'
            ? 'Enemy armored supply convoy spotted — intercept and destroy for bonus tickets!'
            : 'Friendly logistics convoy rolling out — escort them to the frontline!',
          'side_mission',
          true
        );
        return this.activeMission;
      }
    }

    // Default / DOWNED_PILOT (CSAR Rescue)
    const contestedOrMid = flags.filter((f) => f && f.pos && (f.owner !== team || f.contested));
    const pickPool = contestedOrMid.length > 0 ? contestedOrMid : flags;
    if (pickPool.length > 0) {
      const fl = pickPool[Math.floor(Math.random() * pickPool.length)];
      const ang = Math.random() * Math.PI * 2;
      const rad = 28 + Math.random() * 34;
      let tx = fl.pos.x + Math.cos(ang) * rad;
      let tz = fl.pos.z + Math.sin(ang) * rad;
      if (this.world?.pushOutOfBuildingFootprint) {
        const p = this.world.pushOutOfBuildingFootprint(tx, tz, 4.5);
        tx = p.x;
        tz = p.z;
      }
      const ty = this.world?.getGroundHeightAt ? this.world.getGroundHeightAt(tx, tz) : 1.0;
      anchorPos.set(tx, ty, tz);
    }

    this.activeMission = {
      type: 'DOWNED_PILOT',
      mode: 'RESCUE',
      title: 'RESCUE DOWNED PILOT (CSAR)',
      subtitle: 'Approach beacon (<12m foot/vehicle, <22m heli) to extract (+350 XP • +$450)',
      targetVehicle: null,
      pos: anchorPos,
      timeLeft: 110,
      maxTime: 110,
      progress: 0,
      requiredProgress: 1.8,
      xpReward: 350,
      cashReward: 450,
      ticketReward: 35
    };
    this._ensureBeaconVisual(0x00d2d3);
    if (this._beaconGroup) this._beaconGroup.position.copy(anchorPos);
    ui?.pushSquadRadio?.(
      'CSAR-1',
      'Friendly pilot downed! Cyan flare popped in contested territory — extract on foot, vehicle, or heli!',
      'side_mission',
      true
    );
    return this.activeMission;
  }

  /**
   * Advances active side mission timers, checks completion/failure, and awards XP/Cash/Tickets.
   */
  update(dt, player, vehicleManager, ui, onTicketBonus = null) {
    if (!player || player.dead) return null;
    const safeDt = Math.min(0.2, Math.max(0, dt || 0));

    if (!this.activeMission) {
      this.nextMissionTimer -= safeDt;
      if (this.nextMissionTimer <= 0) {
        this.spawnMission(player, vehicleManager, ui);
      }
      return null;
    }

    const m = this.activeMission;
    m.timeLeft -= safeDt;
    this._pulseT += safeDt;

    if (m.type === 'SUPPLY_CONVOY' && m.targetVehicle) {
      m.pos.copy(m.targetVehicle.pos);
    }

    if (this._beaconGroup) {
      this._beaconGroup.position.copy(m.pos);
      if (this._beaconRing) {
        const s = 1.0 + Math.sin(this._pulseT * 4.5) * 0.16;
        this._beaconRing.scale.set(s, s, 1);
      }
      if (this._beaconBeam) {
        this._beaconBeam.material.opacity = 0.2 + Math.sin(this._pulseT * 3.2) * 0.08;
      }
    }

    let completed = false;
    let failed = false;

    if (m.type === 'DOWNED_PILOT') {
      const inHeli = Boolean(player.activeVehicle && player.activeVehicle.isHelicopter);
      const extractRad = inHeli ? 24 : 12;
      const d = Math.hypot(player.pos.x - m.pos.x, player.pos.z - m.pos.z);
      const altDiff = Math.abs(player.pos.y - m.pos.y);
      if (d <= extractRad && altDiff <= (inHeli ? 22 : 6)) {
        m.progress = Math.min(m.requiredProgress, m.progress + safeDt);
        if (m.progress >= m.requiredProgress) completed = true;
      } else {
        m.progress = Math.max(0, m.progress - safeDt * 0.5);
      }
    } else if (m.type === 'SUPPLY_CONVOY') {
      const tv = m.targetVehicle;
      if (m.mode === 'AMBUSH') {
        if (!tv || tv.dead) completed = true;
      } else {
        if (!tv || tv.dead) {
          failed = true;
        } else {
          const d = Math.hypot(player.pos.x - tv.pos.x, player.pos.z - tv.pos.z);
          if (d <= 34) {
            m.progress = Math.min(m.requiredProgress, m.progress + safeDt);
            if (m.progress >= m.requiredProgress) completed = true;
          }
        }
      }
    }

    if (completed) {
      player.score = (player.score || 0) + m.xpReward;
      player.addCash?.(m.cashReward, `SIDE MISSION: ${m.title}`, false);
      if (typeof player.onAwardXp === 'function') {
        player.onAwardXp(
          m.xpReward,
          `🏆 SIDE MISSION COMPLETE: ${m.title} (+${m.xpReward} XP • +$${m.cashReward} • +${m.ticketReward} TICKETS!)`
        );
      }
      if (typeof onTicketBonus === 'function') {
        onTicketBonus(player.team || 'US', m.ticketReward);
      }
      ui?.pushSquadRadio?.(
        'OVERLORD',
        `Outstanding work! ${m.title} complete — +${m.ticketReward} reinforcement tickets secured!`,
        'side_mission_done',
        true
      );
      this.activeMission = null;
      this.nextMissionTimer = 80 + Math.random() * 35;
      this._removeBeaconVisual();
      return { status: 'COMPLETED', mission: m };
    }

    if (failed || m.timeLeft <= 0) {
      ui?.pushSquadRadio?.(
        'OVERLORD',
        `Side mission expired: ${m.title}. Regroup on primary objectives!`,
        'side_mission_fail',
        false
      );
      this.activeMission = null;
      this.nextMissionTimer = 70 + Math.random() * 30;
      this._removeBeaconVisual();
      return { status: 'EXPIRED', mission: m };
    }

    return { status: 'ACTIVE', mission: m };
  }

  getHudSnapshot(playerPos) {
    if (!this.activeMission || !playerPos) return null;
    const m = this.activeMission;
    const dx = m.pos.x - playerPos.x;
    const dz = m.pos.z - playerPos.z;
    const distM = Math.round(Math.hypot(dx, dz));
    const deg = ((Math.atan2(dx, -dz) * 180) / Math.PI + 360) % 360;
    const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
    const bearing = dirs[Math.round(deg / 45) % 8];
    return {
      active: true,
      type: m.type,
      mode: m.mode,
      title: m.title,
      subtitle: m.subtitle,
      distM,
      bearing,
      timeLeftSec: Math.max(0, Math.ceil(m.timeLeft)),
      progressPct: Math.min(100, Math.round((m.progress / Math.max(0.01, m.requiredProgress)) * 100))
    };
  }
}
