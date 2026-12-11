// ============================================================================
// 1-DRAW-CALL BAKED 3D SOLDIER CLASS GEAR, HATS, CAPES & FACE ACCESSORIES
// (src/models/soldier-accessories.js)
// Merges primitive specs into cached shared vertex-colored BufferGeometries
// so 500-player battles get rich class silhouettes, special characters, hats,
// and capes with near-zero draw-call overhead.
// ============================================================================

import * as THREE from '../../vendor/three.module.js';
import {
  SPECIAL_CHARACTERS,
  sanitizeSoldierAppearance
} from '../assets/soldier-cosmetics.js?v=216';

const _geoCache = new Map();
const _tmpMat = new THREE.Matrix4();
const _tmpQuat = new THREE.Quaternion();
const _tmpEuler = new THREE.Euler();
const _tmpPos = new THREE.Vector3();
const _tmpScale = new THREE.Vector3(1, 1, 1);
const _tmpColor = new THREE.Color();

function markShared(item) {
  item.userData.shared = true;
  return item;
}

export const SHARED_ACCESSORY_MAT = (() => {
  const m = markShared(
    new THREE.MeshStandardMaterial({
      color: 0xf4f6f8,
      vertexColors: true,
      roughness: 0.62,
      metalness: 0.22,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2
    })
  );
  m.userData.isCoolGear = true;
  return m;
})();

/**
 * Bakes an array of primitive specs (`box`, `cyl`, `cone`, `sphere`) into ONE
 * shared vertex-colored `THREE.BufferGeometry` with subtle top/bottom shading.
 */
function bakePrimitives(specs) {
  if (!Array.isArray(specs) || specs.length === 0) return null;
  const parts = [];
  let totalVerts = 0;

  for (let i = 0; i < specs.length; i++) {
    const s = specs[i];
    let raw;
    if (s.t === 'cyl') {
      raw = new THREE.CylinderGeometry(s.rt ?? s.r, s.rb ?? s.r, s.h, s.seg || 8);
    } else if (s.t === 'cone') {
      raw = new THREE.ConeGeometry(s.r, s.h, s.seg || 6);
    } else if (s.t === 'sphere') {
      raw = new THREE.SphereGeometry(s.r, s.seg || 8, s.seg || 6);
    } else {
      raw = new THREE.BoxGeometry(s.w, s.h, s.d);
    }
    const g = raw.index ? raw.toNonIndexed() : raw;
    if (raw.index) raw.dispose();

    _tmpPos.set(s.x || 0, s.y || 0, s.z || 0);
    _tmpEuler.set(s.rx || 0, s.ry || 0, s.rz || 0, 'XYZ');
    _tmpQuat.setFromEuler(_tmpEuler);
    _tmpScale.set(s.sx ?? 1, s.sy ?? 1, s.sz ?? 1);
    _tmpMat.compose(_tmpPos, _tmpQuat, _tmpScale);
    g.applyMatrix4(_tmpMat);
    if (!g.attributes.normal) g.computeVertexNormals();

    _tmpColor.setHex(s.c ?? 0x333b44);
    const vCount = g.attributes.position.count;
    parts.push({ geo: g, r: _tmpColor.r, g: _tmpColor.g, b: _tmpColor.b, vCount });
    totalVerts += vCount;
  }

  const posArr = new Float32Array(totalVerts * 3);
  const normArr = new Float32Array(totalVerts * 3);
  const colArr = new Float32Array(totalVerts * 3);
  let vOff = 0;

  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    const pAttr = p.geo.attributes.position;
    const nAttr = p.geo.attributes.normal;
    posArr.set(pAttr.array, vOff * 3);
    normArr.set(nAttr.array, vOff * 3);
    for (let v = 0; v < p.vCount; v++) {
      const ny = nAttr.getY(v);
      const shade = ny > 0.45 ? 1.06 : ny < -0.45 ? 0.82 : 0.96;
      const idx = (vOff + v) * 3;
      colArr[idx] = Math.min(1, p.r * shade);
      colArr[idx + 1] = Math.min(1, p.g * shade);
      colArr[idx + 2] = Math.min(1, p.b * shade);
    }
    vOff += p.vCount;
    p.geo.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normArr, 3));
  merged.setAttribute('color', new THREE.BufferAttribute(colArr, 3));
  merged.computeBoundingSphere();
  return markShared(merged);
}

function getTeamPalette(team) {
  const isRU = team === 'RU';
  // Authentic Military Faction Accessory Palette (US NATO Desert Tan/Coyote vs RU EMR Dark Pine-Green — zero arcade blue/red blocks!)
  return {
    primary: isRU ? 0x32422c : 0x8c7b5b,
    dark: isRU ? 0x1e261c : 0x4d4332,
    cloth: isRU ? 0x2b3826 : 0x7a6c50,
    accent: isRU ? 0x4c5c42 : 0xa89774,
    gold: 0xc2a34f,
    gunmetal: 0x22262b,
    olive: isRU ? 0x384730 : 0x5e6649,
    tan: 0xa6926c,
    white: 0xdce0e3,
    glow: isRU ? 0x7f9473 : 0x9ab094
  };
}

function resolveEffectiveAppearance(appearance) {
  const clean = sanitizeSoldierAppearance(appearance);
  const charDef = SPECIAL_CHARACTERS.find((c) => c.id === clean.character) || SPECIAL_CHARACTERS[0];
  return {
    variant: clean.variant,
    character: clean.character,
    hat: clean.hat !== 'default' ? clean.hat : charDef.defaultHat || 'default',
    cape: clean.cape !== 'default' ? clean.cape : charDef.defaultCape || 'default',
    face: clean.face !== 'default' ? clean.face : charDef.defaultFace || 'default'
  };
}

function getCachedGeo(key, buildSpecsFn) {
  if (_geoCache.has(key)) return _geoCache.get(key);
  const specs = buildSpecsFn();
  const geo = bakePrimitives(specs);
  _geoCache.set(key, geo);
  return geo;
}

/**
 * Class-specific & Special-Character torso armor, pauldrons, collars, ammo belts & tactical rigs.
 */
function buildClassTorsoSpecs(team, role, variant, character) {
  const P = getTeamPalette(team);
  const r = String(role || 'ASSAULT').toUpperCase();
  const specs = [];

  // Shared tactical shoulder pauldrons & chest rig detail by class + variant
  if (r === 'ASSAULT') {
    // Angled shoulder pads + comms PTT
    specs.push(
      { w: 0.14, h: 0.14, d: 0.24, x: -0.32, y: 0.54, z: 0, rz: 0.22, c: P.dark },
      { w: 0.14, h: 0.14, d: 0.24, x: 0.32, y: 0.54, z: 0, rz: -0.22, c: P.dark },
      { w: 0.06, h: 0.11, d: 0.05, x: -0.21, y: 0.49, z: 0.19, c: P.gunmetal }
    );
    if (variant === 1) {
      // CQB Breacher: flashbang canisters + reinforced chest plates + breaching tube on back
      specs.push(
        { t: 'cyl', r: 0.032, h: 0.14, x: -0.22, y: 0.32, z: 0.21, c: 0x8b959e },
        { t: 'cyl', r: 0.032, h: 0.14, x: 0.22, y: 0.32, z: 0.21, c: 0x8b959e },
        { w: 0.20, h: 0.18, d: 0.28, x: -0.34, y: 0.53, z: 0, rz: 0.18, c: P.primary },
        { w: 0.20, h: 0.18, d: 0.28, x: 0.34, y: 0.53, z: 0, rz: -0.18, c: P.primary },
        { t: 'cyl', r: 0.04, h: 0.56, x: 0.14, y: 0.42, z: -0.27, rz: -0.35, c: P.gunmetal }
      );
    } else if (variant === 2) {
      // Ranger Operator: chest admin tablet panel + hydration bladder + shoulder patches
      specs.push(
        { w: 0.26, h: 0.14, d: 0.05, x: 0, y: 0.46, z: 0.20, c: P.tan },
        { w: 0.22, h: 0.34, d: 0.10, x: 0, y: 0.38, z: -0.29, c: P.olive },
        { w: 0.04, h: 0.08, d: 0.10, x: -0.35, y: 0.54, z: 0.02, c: P.accent },
        { w: 0.04, h: 0.08, d: 0.10, x: 0.35, y: 0.54, z: 0.02, c: P.accent }
      );
    }
  } else if (r === 'MEDIC') {
    // High-vis white/red medical shoulder brassards & chest IFAK
    specs.push(
      { w: 0.16, h: 0.13, d: 0.23, x: -0.32, y: 0.52, z: 0, c: P.white },
      { w: 0.16, h: 0.13, d: 0.23, x: 0.32, y: 0.52, z: 0, c: P.white },
      { w: 0.03, h: 0.09, d: 0.03, x: -0.40, y: 0.52, z: 0, c: 0xd63031 },
      { w: 0.03, h: 0.03, d: 0.09, x: -0.40, y: 0.52, z: 0, c: 0xd63031 },
      { w: 0.03, h: 0.09, d: 0.03, x: 0.40, y: 0.52, z: 0, c: 0xd63031 },
      { w: 0.03, h: 0.03, d: 0.09, x: 0.40, y: 0.52, z: 0, c: 0xd63031 },
      { w: 0.24, h: 0.16, d: 0.07, x: 0, y: 0.45, z: 0.20, c: P.white },
      { w: 0.12, h: 0.035, d: 0.08, x: 0, y: 0.45, z: 0.205, c: 0xd63031 },
      { w: 0.035, h: 0.12, d: 0.08, x: 0, y: 0.45, z: 0.205, c: 0xd63031 }
    );
    if (variant === 1) {
      // Pararescue: rolled trauma bedroll on top of pack
      specs.push({ t: 'cyl', r: 0.075, h: 0.42, x: 0, y: 0.62, z: -0.24, rz: Math.PI / 2, c: 0xc0392b });
    } else if (variant === 2) {
      // Armored Combat Medic: heavy neck guard & shoulder armor
      specs.push({ w: 0.44, h: 0.11, d: 0.36, x: 0, y: 0.63, z: 0, c: P.dark });
    }
  } else if (r === 'ENGINEER') {
    // Utility chest harness + side demolition satchel
    specs.push(
      { w: 0.16, h: 0.16, d: 0.14, x: -0.31, y: 0.16, z: 0.04, c: P.tan },
      { w: 0.16, h: 0.15, d: 0.24, x: -0.32, y: 0.54, z: 0, c: P.olive },
      { w: 0.16, h: 0.15, d: 0.24, x: 0.32, y: 0.54, z: 0, c: P.olive }
    );
    if (variant === 1) {
      // EOD Heavy Sapper: thick blast gorget collar + heavy armored apron
      specs.push(
        { w: 0.48, h: 0.14, d: 0.40, x: 0, y: 0.64, z: 0.02, c: P.olive },
        { w: 0.44, h: 0.22, d: 0.08, x: 0, y: 0.12, z: 0.18, c: P.dark }
      );
    } else if (variant === 2) {
      // Combat Pioneer: spare rocket canister rack on back
      specs.push(
        { t: 'cyl', r: 0.055, h: 0.62, x: -0.14, y: 0.44, z: -0.28, c: P.olive },
        { t: 'cyl', r: 0.055, h: 0.62, x: -0.02, y: 0.44, z: -0.28, c: P.olive }
      );
    }
  } else if (r === 'RECON') {
    // Low-profile chest rig + rangefinder + tactical scarf
    specs.push(
      { w: 0.38, h: 0.09, d: 0.34, x: 0, y: 0.64, z: 0.02, c: P.tan },
      { w: 0.10, h: 0.12, d: 0.08, x: 0.20, y: 0.46, z: 0.19, c: P.gunmetal }
    );
    if (variant === 1) {
      // Ghillie Sniper: mossy foliage shoulder tufts
      specs.push(
        { w: 0.22, h: 0.14, d: 0.28, x: -0.30, y: 0.58, z: -0.02, c: 0x4b6534 },
        { w: 0.22, h: 0.14, d: 0.28, x: 0.30, y: 0.58, z: -0.02, c: 0x3d5429 },
        { w: 0.48, h: 0.12, d: 0.30, x: 0, y: 0.63, z: -0.08, c: 0x56733b }
      );
    }
  } else if (r === 'SUPPORT') {
    // Heavy gunner: oversized shoulder armor + draped brass ammo belt across chest!
    specs.push(
      { w: 0.21, h: 0.20, d: 0.30, x: -0.35, y: 0.53, z: 0, rz: 0.18, c: P.dark },
      { w: 0.21, h: 0.20, d: 0.30, x: 0.35, y: 0.53, z: 0, rz: -0.18, c: P.dark },
      { w: 0.52, h: 0.07, d: 0.07, x: 0, y: 0.40, z: 0.20, rz: -0.46, c: P.gold },
      { w: 0.18, h: 0.16, d: 0.12, x: -0.22, y: 0.20, z: 0.18, c: P.olive },
      { w: 0.18, h: 0.16, d: 0.12, x: 0.22, y: 0.20, z: 0.18, c: P.olive }
    );
    if (variant === 1) {
      // Juggernaut Breacher: massive armored collar + double pauldrons
      specs.push(
        { w: 0.52, h: 0.16, d: 0.42, x: 0, y: 0.65, z: 0.01, c: P.gunmetal },
        { w: 0.25, h: 0.16, d: 0.33, x: -0.38, y: 0.44, z: 0, rz: 0.1, c: P.primary },
        { w: 0.25, h: 0.16, d: 0.33, x: 0.38, y: 0.44, z: 0, rz: -0.1, c: P.primary }
      );
    }
  } else if (r === 'PILOT') {
    // Fighter/Heli flight survival vest + harness straps + O2 chest regulator
    specs.push(
      { w: 0.10, h: 0.52, d: 0.37, x: -0.16, y: 0.38, z: 0, c: 0xd4ac0d },
      { w: 0.10, h: 0.52, d: 0.37, x: 0.16, y: 0.38, z: 0, c: 0xd4ac0d },
      { w: 0.16, h: 0.16, d: 0.07, x: 0, y: 0.44, z: 0.20, c: P.gunmetal }
    );
  } else if (r === 'ARMOR') {
    // Tanker padded vest + shoulder pads + hip wrench holster
    specs.push(
      { w: 0.18, h: 0.16, d: 0.26, x: -0.33, y: 0.54, z: 0, c: P.gunmetal },
      { w: 0.18, h: 0.16, d: 0.26, x: 0.33, y: 0.54, z: 0, c: P.gunmetal },
      { w: 0.44, h: 0.10, d: 0.38, x: 0, y: 0.63, z: 0, c: P.dark }
    );
  }

  // Special Character signature torso overlays
  if (character === 'juggernaut_titan') {
    specs.push(
      { w: 0.54, h: 0.18, d: 0.44, x: 0, y: 0.66, z: 0.02, c: 0x2c3238 },
      { w: 0.26, h: 0.24, d: 0.34, x: -0.38, y: 0.52, z: 0, rz: 0.14, c: 0x2c3238 },
      { w: 0.26, h: 0.24, d: 0.34, x: 0.38, y: 0.52, z: 0, rz: -0.14, c: 0x2c3238 },
      { w: 0.28, h: 0.06, d: 0.36, x: -0.38, y: 0.58, z: 0, rz: 0.14, c: P.accent },
      { w: 0.28, h: 0.06, d: 0.36, x: 0.38, y: 0.58, z: 0, rz: -0.14, c: P.accent }
    );
  } else if (character === 'commander_valkyrie') {
    // Gilded officer epaulettes + medal bar + sash
    specs.push(
      { w: 0.18, h: 0.05, d: 0.12, x: -0.28, y: 0.65, z: 0, c: P.gold },
      { w: 0.18, h: 0.05, d: 0.12, x: 0.28, y: 0.65, z: 0, c: P.gold },
      { w: 0.14, h: 0.05, d: 0.04, x: 0.12, y: 0.50, z: 0.20, c: P.gold },
      { w: 0.50, h: 0.06, d: 0.05, x: 0, y: 0.42, z: 0.19, rz: 0.52, c: P.primary }
    );
  } else if (character === 'cyber_ronin') {
    // Layered lamellar shoulder plates + glowing neon spine strips
    specs.push(
      { w: 0.24, h: 0.07, d: 0.30, x: -0.36, y: 0.60, z: 0, rz: 0.28, c: 0x1a1e24 },
      { w: 0.24, h: 0.07, d: 0.30, x: -0.39, y: 0.51, z: 0, rz: 0.28, c: P.primary },
      { w: 0.24, h: 0.07, d: 0.30, x: 0.36, y: 0.60, z: 0, rz: -0.28, c: 0x1a1e24 },
      { w: 0.24, h: 0.07, d: 0.30, x: 0.39, y: 0.51, z: 0, rz: -0.28, c: P.primary },
      { w: 0.05, h: 0.34, d: 0.05, x: 0, y: 0.44, z: 0.20, c: P.glow }
    );
  } else if (character === 'royal_paladin') {
    // Gilded paladin pauldrons + golden chest crest
    specs.push(
      { w: 0.24, h: 0.20, d: 0.32, x: -0.37, y: 0.56, z: 0, rz: 0.2, c: P.gold },
      { w: 0.24, h: 0.20, d: 0.32, x: 0.37, y: 0.56, z: 0, rz: -0.2, c: P.gold },
      { w: 0.18, h: 0.22, d: 0.06, x: 0, y: 0.44, z: 0.20, c: P.gold }
    );
  } else if (character === 'ghost_reaper') {
    // Dark-ops stealth rig + matte black hood collar
    specs.push(
      { w: 0.44, h: 0.12, d: 0.42, x: 0, y: 0.64, z: -0.02, c: 0x15181c },
      { w: 0.16, h: 0.16, d: 0.24, x: -0.33, y: 0.54, z: 0, c: 0x1a1f24 },
      { w: 0.16, h: 0.16, d: 0.24, x: 0.33, y: 0.54, z: 0, c: 0x1a1f24 }
    );
  } else if (character === 'desert_nomad') {
    // Wrapped desert scarf + dual bandolier straps
    specs.push(
      { w: 0.46, h: 0.13, d: 0.40, x: 0, y: 0.64, z: 0.01, c: 0xc8a97e },
      { w: 0.50, h: 0.06, d: 0.06, x: 0, y: 0.39, z: 0.19, rz: 0.48, c: 0x7c5c3e },
      { w: 0.50, h: 0.06, d: 0.06, x: 0, y: 0.39, z: 0.19, rz: -0.48, c: 0x7c5c3e }
    );
  }

  return specs;
}

/**
 * Class-default helmet attachments OR custom sculpted 3D Hats / Helmets.
 */
function buildHeadgearSpecs(team, role, variant, hatId, character) {
  const P = getTeamPalette(team);
  const r = String(role || 'ASSAULT').toUpperCase();
  const specs = [];

  if (hatId === 'fast_nvg') {
    // Quad-tube GPNVG-18 panoramic NVG array + side Peltor tactical ear-pro + battery pack
    specs.push(
      { w: 0.26, h: 0.06, d: 0.08, x: 0, y: 0.15, z: 0.24, c: P.gunmetal },
      { t: 'cyl', r: 0.026, h: 0.13, x: -0.10, y: 0.12, z: 0.29, rx: Math.PI / 2, c: 0x111518 },
      { t: 'cyl', r: 0.026, h: 0.13, x: -0.035, y: 0.13, z: 0.30, rx: Math.PI / 2, c: 0x111518 },
      { t: 'cyl', r: 0.026, h: 0.13, x: 0.035, y: 0.13, z: 0.30, rx: Math.PI / 2, c: 0x111518 },
      { t: 'cyl', r: 0.026, h: 0.13, x: 0.10, y: 0.12, z: 0.29, rx: Math.PI / 2, c: 0x111518 },
      { t: 'cyl', r: 0.020, h: 0.02, x: -0.10, y: 0.12, z: 0.355, rx: Math.PI / 2, c: P.glow },
      { t: 'cyl', r: 0.020, h: 0.02, x: -0.035, y: 0.13, z: 0.365, rx: Math.PI / 2, c: P.glow },
      { t: 'cyl', r: 0.020, h: 0.02, x: 0.035, y: 0.13, z: 0.365, rx: Math.PI / 2, c: P.glow },
      { t: 'cyl', r: 0.020, h: 0.02, x: 0.10, y: 0.12, z: 0.355, rx: Math.PI / 2, c: P.glow },
      { w: 0.07, h: 0.14, d: 0.12, x: -0.22, y: 0.03, z: 0.0, c: P.tan },
      { w: 0.07, h: 0.14, d: 0.12, x: 0.22, y: 0.03, z: 0.0, c: P.tan },
      { w: 0.14, h: 0.08, d: 0.07, x: 0, y: 0.11, z: -0.22, c: P.gunmetal }
    );
    return specs;
  }

  if (hatId === 'beret') {
    // Classic tilted Special Forces / Command Beret with golden regimental flash
    specs.push(
      { w: 0.42, h: 0.11, d: 0.42, x: 0.04, y: 0.22, z: 0.0, rz: -0.20, c: P.primary },
      { w: 0.44, h: 0.05, d: 0.44, x: 0.02, y: 0.16, z: 0.0, rz: -0.10, c: P.dark },
      { w: 0.07, h: 0.07, d: 0.03, x: -0.08, y: 0.21, z: 0.21, c: P.gold }
    );
    return specs;
  }

  if (hatId === 'boonie') {
    // Wide-brim Recon Boonie Hat with foliage loops
    specs.push(
      { t: 'cyl', rt: 0.21, rb: 0.23, h: 0.16, x: 0, y: 0.23, z: 0, seg: 10, c: P.olive },
      { t: 'cyl', rt: 0.34, rb: 0.36, h: 0.035, x: 0, y: 0.16, z: 0, seg: 12, c: P.olive },
      { t: 'cyl', rt: 0.235, rb: 0.235, h: 0.04, x: 0, y: 0.19, z: 0, seg: 10, c: P.tan }
    );
    return specs;
  }

  if (hatId === 'cowboy') {
    // Cavalry Stetson Hat with upturned side brims & gold cord
    specs.push(
      { t: 'cyl', rt: 0.18, rb: 0.22, h: 0.22, x: 0, y: 0.26, z: 0, seg: 10, c: 0x6b4423 },
      { w: 0.62, h: 0.035, d: 0.56, x: 0, y: 0.16, z: 0, c: 0x5c3a1e },
      { w: 0.12, h: 0.08, d: 0.54, x: -0.30, y: 0.19, z: 0, rz: 0.45, c: 0x5c3a1e },
      { w: 0.12, h: 0.08, d: 0.54, x: 0.30, y: 0.19, z: 0, rz: -0.45, c: 0x5c3a1e },
      { t: 'cyl', rt: 0.225, rb: 0.225, h: 0.035, x: 0, y: 0.19, z: 0, seg: 10, c: P.gold }
    );
    return specs;
  }

  if (hatId === 'ushanka') {
    // Plush Winter Fur Ushanka with earflaps & front emblem
    specs.push(
      { w: 0.44, h: 0.24, d: 0.44, x: 0, y: 0.22, z: 0, c: 0x3b3c40 },
      { w: 0.46, h: 0.14, d: 0.09, x: 0, y: 0.23, z: 0.21, c: 0x565960 },
      { w: 0.10, h: 0.26, d: 0.18, x: -0.24, y: 0.08, z: 0.0, rz: 0.12, c: 0x565960 },
      { w: 0.10, h: 0.26, d: 0.18, x: 0.24, y: 0.08, z: 0.0, rz: -0.12, c: 0x565960 },
      { w: 0.08, h: 0.08, d: 0.03, x: 0, y: 0.24, z: 0.26, c: team === 'RU' ? 0xe74c3c : P.gold }
    );
    return specs;
  }

  if (hatId === 'officer_cap') {
    // Peaked Military Officer Garrison Cap with glossy visor & gold braid
    specs.push(
      { t: 'cyl', rt: 0.27, rb: 0.21, h: 0.14, x: 0, y: 0.25, z: -0.01, seg: 10, c: P.cloth },
      { t: 'cyl', rt: 0.215, rb: 0.215, h: 0.07, x: 0, y: 0.17, z: 0, seg: 10, c: P.dark },
      { w: 0.34, h: 0.03, d: 0.22, x: 0, y: 0.14, z: 0.21, rx: 0.16, c: 0x121519 },
      { w: 0.30, h: 0.025, d: 0.04, x: 0, y: 0.17, z: 0.21, c: P.gold },
      { w: 0.08, h: 0.08, d: 0.03, x: 0, y: 0.24, z: 0.24, c: P.gold }
    );
    return specs;
  }

  if (hatId === 'top_hat') {
    // Tall Gentleman's Top Hat with faction satin ribbon!
    specs.push(
      { t: 'cyl', rt: 0.22, rb: 0.19, h: 0.42, x: 0, y: 0.37, z: 0, seg: 12, c: 0x16181c },
      { t: 'cyl', rt: 0.34, rb: 0.34, h: 0.035, x: 0, y: 0.17, z: 0, seg: 12, c: 0x16181c },
      { t: 'cyl', rt: 0.20, rb: 0.20, h: 0.06, x: 0, y: 0.21, z: 0, seg: 12, c: P.accent }
    );
    return specs;
  }

  if (hatId === 'crown') {
    // Ornate Golden Battle Crown with crimson velvet liner & 6 spires
    specs.push(
      { t: 'cyl', rt: 0.23, rb: 0.22, h: 0.11, x: 0, y: 0.22, z: 0, seg: 10, c: P.gold },
      { t: 'cyl', rt: 0.19, rb: 0.19, h: 0.09, x: 0, y: 0.23, z: 0, seg: 10, c: P.primary }
    );
    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2;
      specs.push({
        t: 'cone',
        r: 0.045,
        h: 0.13,
        x: Math.sin(ang) * 0.21,
        y: 0.32,
        z: Math.cos(ang) * 0.21,
        seg: 4,
        c: P.gold
      });
    }
    specs.push({ w: 0.06, h: 0.06, d: 0.04, x: 0, y: 0.22, z: 0.23, c: P.accent });
    return specs;
  }

  if (hatId === 'viking_helm') {
    // Forged Iron War Helm with nasal guard & twin sweeping ivory horns
    specs.push(
      { t: 'sphere', r: 0.24, x: 0, y: 0.16, z: 0, seg: 10, c: 0x6b747e },
      { t: 'cyl', rt: 0.245, rb: 0.245, h: 0.055, x: 0, y: 0.15, z: 0, seg: 10, c: P.gold },
      { w: 0.05, h: 0.14, d: 0.04, x: 0, y: 0.08, z: 0.22, c: 0x6b747e },
      { t: 'cone', r: 0.055, h: 0.34, x: -0.28, y: 0.28, z: 0, rz: 0.85, seg: 6, c: 0xf1ebd8 },
      { t: 'cone', r: 0.055, h: 0.34, x: 0.28, y: 0.28, z: 0, rz: -0.85, seg: 6, c: 0xf1ebd8 }
    );
    return specs;
  }

  if (hatId === 'samurai_kabuto') {
    // Layered Samurai Kabuto with shikoro neck-guard & golden crescent maedate crest
    specs.push(
      { t: 'sphere', r: 0.23, x: 0, y: 0.18, z: 0, seg: 10, c: 0x1b2028 },
      { w: 0.50, h: 0.06, d: 0.44, x: 0, y: 0.11, z: -0.04, c: P.primary },
      { w: 0.54, h: 0.06, d: 0.46, x: 0, y: 0.04, z: -0.06, c: 0x1b2028 },
      { w: 0.05, h: 0.28, d: 0.03, x: -0.10, y: 0.34, z: 0.21, rz: 0.42, c: P.gold },
      { w: 0.05, h: 0.28, d: 0.03, x: 0.10, y: 0.34, z: 0.21, rz: -0.42, c: P.gold },
      { w: 0.12, h: 0.06, d: 0.04, x: 0, y: 0.24, z: 0.22, c: P.gold }
    );
    return specs;
  }

  // Class-default tactical helmet upgrades (when hatId === 'default')
  if (character === 'juggernaut_titan' || (r === 'SUPPORT' && (variant === 0 || variant === 1))) {
    // Welded Altyn / K6-3 Titanium Ballistic Visor Shield
    specs.push(
      { w: 0.40, h: 0.24, d: 0.06, x: 0, y: 0.03, z: 0.22, c: 0x454d55 },
      { w: 0.28, h: 0.045, d: 0.07, x: 0, y: 0.05, z: 0.225, c: 0x111518 }
    );
  } else if (r === 'ASSAULT' && variant === 1) {
    // CQB Breacher ballistic mandible guard
    specs.push(
      { w: 0.38, h: 0.13, d: 0.12, x: 0, y: -0.07, z: 0.18, c: P.gunmetal },
      { w: 0.07, h: 0.12, d: 0.10, x: -0.22, y: 0.04, z: 0, c: P.gunmetal },
      { w: 0.07, h: 0.12, d: 0.10, x: 0.22, y: 0.04, z: 0, c: P.gunmetal }
    );
  } else if (r === 'ENGINEER' && variant === 1) {
    // EOD blast visor shield
    specs.push(
      { w: 0.42, h: 0.22, d: 0.05, x: 0, y: 0.02, z: 0.22, c: 0x2c3e50 },
      { w: 0.36, h: 0.09, d: 0.06, x: 0, y: 0.04, z: 0.225, c: 0x74b9ff }
    );
  } else if (r === 'MEDIC') {
    // Helmet medic cross patch
    specs.push(
      { w: 0.13, h: 0.13, d: 0.03, x: 0, y: 0.16, z: 0.22, c: P.white },
      { w: 0.09, h: 0.03, d: 0.04, x: 0, y: 0.16, z: 0.225, c: 0xd63031 },
      { w: 0.03, h: 0.09, d: 0.04, x: 0, y: 0.16, z: 0.225, c: 0xd63031 }
    );
  } else if (r === 'PILOT') {
    // Gold/tinted flight helmet visor + oxygen mask
    specs.push(
      { w: 0.40, h: 0.14, d: 0.08, x: 0, y: 0.04, z: 0.20, c: 0xf1c40f },
      { w: 0.16, h: 0.14, d: 0.12, x: 0, y: -0.08, z: 0.21, c: P.gunmetal }
    );
  } else if (r === 'ARMOR') {
    // Ribbed CVC tanker helmet earcups
    specs.push(
      { w: 0.10, h: 0.18, d: 0.16, x: -0.23, y: 0.03, z: 0, c: P.gunmetal },
      { w: 0.10, h: 0.18, d: 0.16, x: 0.23, y: 0.03, z: 0, c: P.gunmetal }
    );
  } else if (r === 'RECON' && variant === 1) {
    // Ghillie hood foliage crown
    specs.push(
      { w: 0.46, h: 0.18, d: 0.46, x: 0, y: 0.18, z: -0.02, c: 0x4b6534 },
      { w: 0.48, h: 0.08, d: 0.48, x: 0, y: 0.24, z: -0.03, c: 0x3b5228 }
    );
  }

  return specs;
}

/**
 * Sculpted 3D Face / Visor Accessories.
 */
function buildFaceGearSpecs(team, faceId) {
  const P = getTeamPalette(team);
  if (faceId === 'skull_mask') {
    return [
      { w: 0.37, h: 0.18, d: 0.05, x: 0, y: -0.09, z: 0.175, c: 0x16191d },
      { w: 0.24, h: 0.13, d: 0.06, x: 0, y: -0.09, z: 0.18, c: 0xf2f4f7 },
      { w: 0.04, h: 0.06, d: 0.07, x: -0.06, y: -0.11, z: 0.185, c: 0x16191d },
      { w: 0.04, h: 0.06, d: 0.07, x: 0.0, y: -0.11, z: 0.185, c: 0x16191d },
      { w: 0.04, h: 0.06, d: 0.07, x: 0.06, y: -0.11, z: 0.185, c: 0x16191d }
    ];
  }
  if (faceId === 'aviators') {
    return [
      { w: 0.14, h: 0.09, d: 0.04, x: -0.09, y: 0.02, z: 0.19, c: 0x161b22 },
      { w: 0.14, h: 0.09, d: 0.04, x: 0.09, y: 0.02, z: 0.19, c: 0x161b22 },
      { w: 0.34, h: 0.022, d: 0.045, x: 0, y: 0.06, z: 0.195, c: P.gold }
    ];
  }
  if (faceId === 'gas_mask') {
    return [
      { w: 0.30, h: 0.22, d: 0.10, x: 0, y: -0.04, z: 0.18, c: 0x1e2226 },
      { t: 'cyl', r: 0.065, h: 0.10, x: -0.11, y: -0.10, z: 0.24, rx: Math.PI / 2, c: 0x2c333a },
      { t: 'cyl', r: 0.065, h: 0.10, x: 0.11, y: -0.10, z: 0.24, rx: Math.PI / 2, c: 0x2c333a },
      { w: 0.10, h: 0.08, d: 0.03, x: -0.08, y: 0.02, z: 0.23, c: 0x636e72 },
      { w: 0.10, h: 0.08, d: 0.03, x: 0.08, y: 0.02, z: 0.23, c: 0x636e72 }
    ];
  }
  if (faceId === 'nvg_glow') {
    return [
      { w: 0.36, h: 0.08, d: 0.06, x: 0, y: 0.03, z: 0.19, c: 0x14181e },
      { w: 0.32, h: 0.04, d: 0.07, x: 0, y: 0.03, z: 0.195, c: P.glow }
    ];
  }
  if (faceId === 'bandana') {
    return [
      { w: 0.38, h: 0.14, d: 0.38, x: 0, y: -0.09, z: 0.01, c: P.primary },
      { w: 0.22, h: 0.09, d: 0.04, x: 0, y: -0.15, z: 0.19, c: P.primary }
    ];
  }
  return [];
}

/**
 * Sculpted 3D Capes & Back Accessories (anchored at `capePivot` `(0, 0.62, -0.18)` so capes sway!).
 */
function buildCapeSpecs(team, capeId) {
  const P = getTeamPalette(team);
  if (capeId === 'tactical_cloak') {
    return [
      { w: 0.56, h: 0.09, d: 0.24, x: 0, y: 0.02, z: 0.06, c: P.dark },
      { w: 0.54, h: 0.64, d: 0.04, x: 0, y: -0.32, z: -0.08, rx: 0.12, c: P.cloth },
      { w: 0.24, h: 0.36, d: 0.045, x: -0.16, y: -0.58, z: -0.12, rx: 0.16, c: P.dark }
    ];
  }
  if (capeId === 'commander_cape') {
    return [
      { w: 0.62, h: 0.10, d: 0.26, x: 0, y: 0.02, z: 0.06, c: P.primary },
      { w: 0.08, h: 0.08, d: 0.05, x: -0.24, y: 0.03, z: 0.18, c: P.gold },
      { w: 0.08, h: 0.08, d: 0.05, x: 0.24, y: 0.03, z: 0.18, c: P.gold },
      { w: 0.62, h: 1.06, d: 0.04, x: 0, y: -0.52, z: -0.11, rx: 0.10, c: P.primary },
      { w: 0.64, h: 0.08, d: 0.05, x: 0, y: -1.03, z: -0.16, rx: 0.10, c: P.gold }
    ];
  }
  if (capeId === 'royal_cape') {
    return [
      // Plush white ermine fur collar + wide regal mantle
      { w: 0.66, h: 0.15, d: 0.32, x: 0, y: 0.05, z: 0.05, c: P.white },
      { w: 0.68, h: 1.12, d: 0.045, x: 0, y: -0.54, z: -0.12, rx: 0.11, c: P.primary },
      { w: 0.70, h: 0.10, d: 0.05, x: 0, y: -1.07, z: -0.18, rx: 0.11, c: P.gold }
    ];
  }
  if (capeId === 'ghillie_mantle') {
    return [
      { w: 0.60, h: 0.14, d: 0.28, x: 0, y: 0.03, z: 0.04, c: 0x4b6534 },
      { w: 0.56, h: 0.72, d: 0.08, x: 0, y: -0.35, z: -0.09, rx: 0.12, c: 0x3d5429 },
      { w: 0.18, h: 0.44, d: 0.09, x: -0.20, y: -0.52, z: -0.12, rx: 0.14, c: 0x5c7a3e },
      { w: 0.18, h: 0.48, d: 0.09, x: 0.20, y: -0.56, z: -0.12, rx: 0.14, c: 0x4b6534 }
    ];
  }
  if (capeId === 'jetpack_pack') {
    return [
      { w: 0.42, h: 0.44, d: 0.18, x: 0, y: -0.22, z: -0.08, c: 0x2d3436 },
      { t: 'cyl', r: 0.08, h: 0.48, x: -0.15, y: -0.24, z: -0.14, c: 0x636e72 },
      { t: 'cyl', r: 0.08, h: 0.48, x: 0.15, y: -0.24, z: -0.14, c: 0x636e72 },
      { t: 'cone', r: 0.095, h: 0.14, x: -0.15, y: -0.52, z: -0.14, c: P.glow },
      { t: 'cone', r: 0.095, h: 0.14, x: 0.15, y: -0.52, z: -0.14, c: P.glow },
      { w: 0.34, h: 0.06, d: 0.05, x: 0, y: -0.10, z: -0.18, c: P.accent }
    ];
  }
  if (capeId === 'banner_flag') {
    return [
      { t: 'cyl', r: 0.022, h: 1.55, x: 0, y: 0.25, z: -0.12, c: 0x6b4423 },
      { t: 'cyl', r: 0.018, h: 0.56, x: 0, y: 0.96, z: -0.12, rz: Math.PI / 2, c: P.gold },
      { w: 0.46, h: 0.72, d: 0.025, x: 0, y: 0.58, z: -0.13, c: P.primary },
      { w: 0.16, h: 0.16, d: 0.032, x: 0, y: 0.62, z: -0.13, c: P.gold }
    ];
  }
  return [];
}

/**
 * Applies baked 3D class variations, special-character overlays, hats, capes, and face gear
 * onto an existing soldier mesh (`root` from `createSoldierMesh`).
 * Zero extra draw calls beyond 1-3 cached shared meshes, all tagged `skipHitbox = true`.
 */
export function applySoldierAccessories(root, team = 'US', role = 'ASSAULT', appearance = null) {
  if (!root || !root.userData || !root.userData.parts) return null;
  if (root.userData.isDinoMorph) return null;

  const parts = root.userData.parts;
  const eff = resolveEffectiveAppearance(appearance);
  const roleKey = String(role || 'ASSAULT').toUpperCase();
  const teamKey = team === 'RU' ? 'RU' : 'US';

  // Remove any previously attached accessory meshes (safe for live re-customization!)
  if (Array.isArray(root.userData._accessoryNodes)) {
    for (let i = 0; i < root.userData._accessoryNodes.length; i++) {
      const n = root.userData._accessoryNodes[i];
      if (n && n.parent) n.parent.remove(n);
    }
  }
  const addedNodes = [];
  const lodAdd = [];

  // 1. Class + Special Character Torso Armor / Gear Overlay
  const torsoKey = `torso|${teamKey}|${roleKey}|${eff.variant}|${eff.character}`;
  const torsoGeo = getCachedGeo(torsoKey, () =>
    buildClassTorsoSpecs(teamKey, roleKey, eff.variant, eff.character)
  );
  if (torsoGeo && parts.upperBody) {
    const torsoGear = new THREE.Mesh(torsoGeo, SHARED_ACCESSORY_MAT);
    torsoGear.name = 'classTorsoGearMesh';
    torsoGear.userData.skipHitbox = true;
    torsoGear.updateMatrix();
    torsoGear.matrixAutoUpdate = false;
    parts.upperBody.add(torsoGear);
    addedNodes.push(torsoGear);
    lodAdd.push(torsoGear);
  }

  // 2. Headgear / Custom Hat
  const replacesDefaultHelmet = eff.hat !== 'default' && eff.hat !== 'fast_nvg';
  if (parts.helmet) {
    parts.helmet.visible = !replacesDefaultHelmet;
  }
  const headKey = `hat|${teamKey}|${roleKey}|${eff.variant}|${eff.hat}|${eff.character}`;
  const headGeo = getCachedGeo(headKey, () =>
    buildHeadgearSpecs(teamKey, roleKey, eff.variant, eff.hat, eff.character)
  );
  if (headGeo && parts.headGroup) {
    const hatMesh = new THREE.Mesh(headGeo, SHARED_ACCESSORY_MAT);
    hatMesh.name = 'soldierHatMesh';
    hatMesh.userData.skipHitbox = true;
    hatMesh.updateMatrix();
    hatMesh.matrixAutoUpdate = false;
    parts.headGroup.add(hatMesh);
    addedNodes.push(hatMesh);
    // Keep custom hats visible even at mid-range (only cull default small helmet add-ons at far LOD)
    if (!replacesDefaultHelmet) {
      lodAdd.push(hatMesh);
    }
  }

  // 3. Face / Visor Gear
  if (eff.face !== 'default' && parts.headGroup) {
    const faceKey = `face|${teamKey}|${eff.face}`;
    const faceGeo = getCachedGeo(faceKey, () => buildFaceGearSpecs(teamKey, eff.face));
    if (faceGeo) {
      const faceMesh = new THREE.Mesh(faceGeo, SHARED_ACCESSORY_MAT);
      faceMesh.name = 'soldierFaceGearMesh';
      faceMesh.userData.skipHitbox = true;
      faceMesh.updateMatrix();
      faceMesh.matrixAutoUpdate = false;
      parts.headGroup.add(faceMesh);
      addedNodes.push(faceMesh);
      lodAdd.push(faceMesh);
    }
  }

  // 4. Cape / Back Accessory (mounted on dynamic `capePivot` for sprint sway!)
  parts.capePivot = null;
  if (eff.cape !== 'default' && parts.upperBody) {
    const capeKey = `cape|${teamKey}|${eff.cape}`;
    const capeGeo = getCachedGeo(capeKey, () => buildCapeSpecs(teamKey, eff.cape));
    if (capeGeo) {
      const capePivot = new THREE.Group();
      capePivot.name = 'soldierCapePivot';
      capePivot.position.set(0, 0.62, -0.17);
      const capeMesh = new THREE.Mesh(capeGeo, SHARED_ACCESSORY_MAT);
      capeMesh.name = 'soldierCapeMesh';
      capeMesh.userData.skipHitbox = true;
      capeMesh.updateMatrix();
      capeMesh.matrixAutoUpdate = false;
      capePivot.add(capeMesh);
      parts.upperBody.add(capePivot);
      parts.capePivot = capePivot;
      parts.capeIsRigid = eff.cape === 'jetpack_pack' || eff.cape === 'banner_flag';
      addedNodes.push(capePivot);
    }
  }

  root.userData._accessoryNodes = addedNodes;
  root.userData.appearance = eff;
  if (Array.isArray(root.userData.lodDetailMeshes) && lodAdd.length > 0) {
    for (let i = 0; i < lodAdd.length; i++) {
      root.userData.lodDetailMeshes.push(lodAdd[i]);
    }
  }
  return eff;
}
