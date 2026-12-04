// ============================================================================
// SOLDIER CLASS VARIATIONS, SPECIAL CHARACTERS & ACCESSORIES CATALOG
// (src/assets/soldier-cosmetics.js)
// Shared data definitions + localStorage persistence + sanitization for
// 3D soldier models (AI teammates, local player preview & multiplayer peers).
// ============================================================================

export const SOLDIER_APPEARANCE_STORAGE_KEY = 'bb_soldier_appearance_v1';

export const CLASS_VARIATIONS = {
  ASSAULT: [
    { id: 0, name: 'Line Rifleman', desc: 'FAST ops helmet, triple mag rig & patrol pack' },
    { id: 1, name: 'CQB Breacher', desc: 'Ballistic mandible helm, flashbangs & breaching scabbard' },
    { id: 2, name: 'Ranger Operator', desc: 'Quad-tube GPNVG-18, Peltor ear-pro & hydration rig' }
  ],
  MEDIC: [
    { id: 0, name: 'Field Corpsman', desc: 'High-vis medic cross brassards & trauma pack' },
    { id: 1, name: 'Pararescue PJ', desc: 'IR strobe helmet, ear-pro & rapid trauma sling' },
    { id: 2, name: 'Armored Medic', desc: 'Visored ballistic helm & reinforced shoulder guards' }
  ],
  ENGINEER: [
    { id: 0, name: 'Anti-Armor Sapper', desc: 'Goggled helm, back rocket tube & demo satchel' },
    { id: 1, name: 'EOD Heavy Sapper', desc: 'Blast gorget collar, EOD shield visor & mine pack' },
    { id: 2, name: 'Combat Pioneer', desc: 'Headlamp utility helm, tool rig & spare rocket rack' }
  ],
  RECON: [
    { id: 0, name: 'Designated Marksman', desc: 'Scrim-net helmet, rangefinder & whip antenna' },
    { id: 1, name: 'Ghillie Sniper', desc: '3D layered camo ghillie hood & foliage shoulder mantle' },
    { id: 2, name: 'Night Stalker', desc: 'Dual-tube glowing NVGs, stealth scarf & sleek rig' }
  ],
  SUPPORT: [
    { id: 0, name: 'Heavy Gunner', desc: 'Altyn titanium visor helm & draped brass ammo belt' },
    { id: 1, name: 'Juggernaut Breacher', desc: 'Oversized layered pauldrons, blast collar & face shield' },
    { id: 2, name: 'Squad Auto-Rifleman', desc: 'Ammo-band helmet, twin hip drums & spare barrel bag' }
  ],
  PILOT: [
    { id: 0, name: 'Fighter Flight Suit', desc: 'Gold-visor HGU-55 flight helm, O2 hose & G-suit vest' },
    { id: 1, name: 'Rotary Wing Crew', desc: 'ANVIS twin-tube NVG flight helm & survival harness' }
  ],
  ARMOR: [
    { id: 0, name: 'Tank Commander', desc: 'Ribbed CVC tanker helmet, oversized earcups & radio' },
    { id: 1, name: 'Heavy Mechanized', desc: 'Armored tanker helm, shoulder pads & chest tool rig' }
  ]
};

export const SPECIAL_CHARACTERS = [
  {
    id: 'none',
    name: 'Class Standard',
    icon: '🪖',
    desc: 'Use your selected class variation',
    defaultHat: 'default',
    defaultCape: 'default',
    defaultFace: 'default'
  },
  {
    id: 'ghost_reaper',
    name: 'Ghost Reaper',
    icon: '☠️',
    desc: 'Skull balaclava, quad-NVG ops hood & shadow half-cape',
    defaultHat: 'fast_nvg',
    defaultCape: 'tactical_cloak',
    defaultFace: 'skull_mask'
  },
  {
    id: 'commander_valkyrie',
    name: 'Cmdr. Valkyrie',
    icon: '🎖️',
    desc: 'Gold-braid officer cap, aviators & ceremonial gold-trim cape',
    defaultHat: 'officer_cap',
    defaultCape: 'commander_cape',
    defaultFace: 'aviators'
  },
  {
    id: 'juggernaut_titan',
    name: 'Titan Juggernaut',
    icon: '🛡️',
    desc: 'Welded Altyn titanium helm, blast collar & heavy armor plates',
    defaultHat: 'default',
    defaultCape: 'default',
    defaultFace: 'default'
  },
  {
    id: 'desert_nomad',
    name: 'Desert Nomad',
    icon: '🏜️',
    desc: 'Wrapped tactical shemagh, bronze goggles & desert poncho cloak',
    defaultHat: 'boonie',
    defaultCape: 'tactical_cloak',
    defaultFace: 'bandana'
  },
  {
    id: 'cyber_ronin',
    name: 'Cyber Ronin',
    icon: '⚡',
    desc: 'Crescent kabuto helm, glowing holo-visor & twin-tail combat cape',
    defaultHat: 'samurai_kabuto',
    defaultCape: 'commander_cape',
    defaultFace: 'nvg_glow'
  },
  {
    id: 'royal_paladin',
    name: 'Iron Paladin',
    icon: '👑',
    desc: 'Golden battle crown, gilded pauldrons & fur-collared royal cape',
    defaultHat: 'crown',
    defaultCape: 'royal_cape',
    defaultFace: 'default'
  }
];

export const SOLDIER_HATS = [
  { id: 'default', name: 'Class Default', icon: '🪖' },
  { id: 'fast_nvg', name: 'Quad-NVG Helm', icon: '🥽' },
  { id: 'beret', name: 'Command Beret', icon: '🎖️' },
  { id: 'boonie', name: 'Recon Boonie', icon: '👒' },
  { id: 'cowboy', name: 'Cavalry Stetson', icon: '🤠' },
  { id: 'ushanka', name: 'Winter Ushanka', icon: '🧢' },
  { id: 'officer_cap', name: 'Officer Cap', icon: '👮' },
  { id: 'top_hat', name: 'Dapper Top Hat', icon: '🎩' },
  { id: 'crown', name: 'Battle Crown', icon: '👑' },
  { id: 'viking_helm', name: 'Viking Helm', icon: '⚔️' },
  { id: 'samurai_kabuto', name: 'Samurai Kabuto', icon: '👹' }
];

export const SOLDIER_CAPES = [
  { id: 'default', name: 'Class Default', icon: '🎒' },
  { id: 'tactical_cloak', name: 'Tactical Cloak', icon: '🧥' },
  { id: 'commander_cape', name: 'Commander Cape', icon: '🦸' },
  { id: 'royal_cape', name: 'Royal Fur Cape', icon: '👑' },
  { id: 'ghillie_mantle', name: 'Ghillie Mantle', icon: '🌿' },
  { id: 'jetpack_pack', name: 'Jump Thruster', icon: '🚀' },
  { id: 'banner_flag', name: 'War Banner', icon: '🚩' }
];

export const SOLDIER_FACE_GEAR = [
  { id: 'default', name: 'Class Default', icon: '😎' },
  { id: 'skull_mask', name: 'Skull Mask', icon: '💀' },
  { id: 'aviators', name: 'Aviator Shades', icon: '🕶️' },
  { id: 'gas_mask', name: 'Tactical Gas Mask', icon: '😷' },
  { id: 'nvg_glow', name: 'Holo Visor Strip', icon: '⚡' },
  { id: 'bandana', name: 'Combat Bandana', icon: '🧣' }
];

const _VALID_CHAR_IDS = new Set(SPECIAL_CHARACTERS.map((c) => c.id));
const _VALID_HAT_IDS = new Set(SOLDIER_HATS.map((h) => h.id));
const _VALID_CAPE_IDS = new Set(SOLDIER_CAPES.map((c) => c.id));
const _VALID_FACE_IDS = new Set(SOLDIER_FACE_GEAR.map((f) => f.id));

export function getClassVariationsForRole(role = 'ASSAULT') {
  const key = String(role || 'ASSAULT').toUpperCase();
  return CLASS_VARIATIONS[key] || CLASS_VARIATIONS.ASSAULT;
}

export function sanitizeSoldierAppearance(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const variant = Number.isInteger(src.variant) && src.variant >= 0 && src.variant <= 5 ? src.variant : 0;
  const character = typeof src.character === 'string' && _VALID_CHAR_IDS.has(src.character) ? src.character : 'none';
  const hat = typeof src.hat === 'string' && _VALID_HAT_IDS.has(src.hat) ? src.hat : 'default';
  const cape = typeof src.cape === 'string' && _VALID_CAPE_IDS.has(src.cape) ? src.cape : 'default';
  const face = typeof src.face === 'string' && _VALID_FACE_IDS.has(src.face) ? src.face : 'default';
  return { variant, character, hat, cape, face };
}

export function getAppearanceSignature(raw) {
  const a = sanitizeSoldierAppearance(raw);
  return `${a.variant}|${a.character}|${a.hat}|${a.cape}|${a.face}`;
}

export function loadSavedSoldierAppearance() {
  try {
    if (typeof localStorage === 'undefined') return sanitizeSoldierAppearance(null);
    const raw = localStorage.getItem(SOLDIER_APPEARANCE_STORAGE_KEY);
    if (!raw) return sanitizeSoldierAppearance(null);
    return sanitizeSoldierAppearance(JSON.parse(raw));
  } catch (_) {
    return sanitizeSoldierAppearance(null);
  }
}

export function saveSoldierAppearance(appearance) {
  const clean = sanitizeSoldierAppearance(appearance);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(SOLDIER_APPEARANCE_STORAGE_KEY, JSON.stringify(clean));
    }
  } catch (_) {}
  return clean;
}

/**
 * Deterministically assigns varied class gear, occasional hats/capes/visors, and rare elite
 * special characters (Commanders / Squad Leaders) across AI teammates & enemies so squads look
 * like rich, distinct individuals instead of identical clones!
 */
export function pickAiSoldierAppearance(team = 'US', role = 'ASSAULT', commandRank = 'MEMBER', index = 0) {
  const roleKey = String(role || 'ASSAULT').toUpperCase();
  const vars = getClassVariationsForRole(roleKey);
  const idx = Math.abs(Math.floor(Number(index) || 0));
  const variant = idx % vars.length;

  // Commanders & select Squad Leaders get iconic hero operator gear!
  if (commandRank === 'COMMANDER') {
    return {
      variant,
      character: team === 'RU' ? 'juggernaut_titan' : 'commander_valkyrie',
      hat: team === 'RU' ? 'ushanka' : 'officer_cap',
      cape: 'commander_cape',
      face: team === 'RU' ? 'default' : 'aviators'
    };
  }
  if (commandRank === 'SQUAD_LEADER') {
    const slHats = team === 'RU' ? ['beret', 'ushanka', 'fast_nvg'] : ['beret', 'fast_nvg', 'cowboy'];
    return {
      variant,
      character: idx % 5 === 0 ? 'ghost_reaper' : 'none',
      hat: slHats[idx % slHats.length],
      cape: idx % 2 === 0 ? 'tactical_cloak' : 'default',
      face: idx % 3 === 0 ? 'aviators' : 'default'
    };
  }

  // Regular squadmates get natural class-authentic variety without clutter
  let hat = 'default';
  let cape = 'default';
  let face = 'default';
  let character = 'none';

  if (roleKey === 'RECON') {
    if (variant === 0 && idx % 2 === 0) hat = 'boonie';
    if (variant === 1) cape = 'ghillie_mantle';
    if (variant === 2) {
      hat = 'fast_nvg';
      face = 'bandana';
    }
  } else if (roleKey === 'ASSAULT') {
    if (variant === 2) hat = 'fast_nvg';
    if (idx % 7 === 0) face = 'skull_mask';
    else if (idx % 5 === 0) face = 'bandana';
  } else if (roleKey === 'SUPPORT') {
    if (variant === 1 && idx % 6 === 0) character = 'juggernaut_titan';
    if (idx % 4 === 0) face = 'gas_mask';
  } else if (roleKey === 'ENGINEER') {
    if (idx % 4 === 0) face = 'gas_mask';
  } else if (roleKey === 'MEDIC') {
    if (idx % 5 === 0) hat = 'beret';
  }

  return { variant, character, hat, cape, face };
}
