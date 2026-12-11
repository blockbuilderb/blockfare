import * as THREE from '../../vendor/three.module.js';
import { UI, getEraRoles, getFactionLabel } from '../config.js?v=219';
import { isMacPlatform, getShortOrderModifierLabel } from '../utils/KeyboardShortcuts.js?v=219';
import { sound } from '../audio.js?v=219';

// HTML-escape untrusted text (player/bot callsigns, chat) before innerHTML interpolation.
const escHtml = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

export const HudRenderer = {
  _setText(el, str) {
    if (!el) return;
    const s = String(str);
    if (el._lastText !== s) {
      el._lastText = s;
      el.textContent = s;
    }
  },

  _setDisplay(el, val) {
    if (!el) return;
    if (el._lastDisplay !== val) {
      el._lastDisplay = val;
      el.style.display = val;
    }
  },

  _setWidth(el, widthStr) {
    if (!el) return;
    if (el._lastWidth !== widthStr) {
      el._lastWidth = widthStr;
      el.style.width = widthStr;
    }
  },

  toggleFpsCounter(forceState) {
    this.showFps = typeof forceState === 'boolean' ? forceState : !this.showFps;
    if (this.fpsPillEl) {
      this.fpsPillEl.classList.toggle('hidden', !this.showFps);
    }
    if (this.hudFpsToggleEl) {
      this.hudFpsToggleEl.textContent = `[F2] Show FPS: ${this.showFps ? 'ON' : 'OFF'}`;
      this.hudFpsToggleEl.style.color = this.showFps ? '#2ecc71' : '#7bed9f';
    }
    if (this.deployFpsToggleBtn) {
      this.deployFpsToggleBtn.textContent = `⏱ [F2] SHOW FPS: ${this.showFps ? 'ON' : 'OFF'}`;
      this.deployFpsToggleBtn.classList.toggle('active', this.showFps);
    }
    if (!this.player.dead) {
      this.addXpNotification(0, `⏱ FPS COUNTER: ${this.showFps ? 'ON' : 'OFF'}`);
    }
    return this.showFps;
  },

  updateFpsMetrics(rawDt) {
    // Uncapped Benchmark FPS Measurement (no 1,000 FPS / 1.0ms artificial clamp!):
    // Counts exact rendered frames across a 0.20s wall-clock window for rock-steady readings from 15 FPS up to 5,000+ FPS.
    const safeDt = Math.max(0.00002, Math.min(0.25, rawDt || 0.0167));
    this._fpsWinFrames = (this._fpsWinFrames || 0) + 1;
    this._fpsWinTime = (this._fpsWinTime || 0) + safeDt;

    if (this._fpsWinTime < 0.2) return;

    const windowFps = this._fpsWinFrames / this._fpsWinTime;
    const windowMs = (this._fpsWinTime / this._fpsWinFrames) * 1000;
    this._fpsWinFrames = 0;
    this._fpsWinTime = 0;

    this.fpsSmoothed = this.fpsSmoothed * 0.55 + windowFps * 0.45;
    this.frameMsSmoothed = this.frameMsSmoothed * 0.55 + windowMs * 0.45;
    this.frameHistory.push(windowFps);
    if (this.frameHistory.length > 30) {
      this.frameHistory.shift();
    }

    if (!this.showFps || !this.fpsPillEl) return;

    const avgFps = Math.round(this.fpsSmoothed);
    const msStr =
      this.frameMsSmoothed < 10
        ? `${this.frameMsSmoothed.toFixed(2)} ms`
        : `${this.frameMsSmoothed.toFixed(1)} ms`;
    const sorted = [...this.frameHistory].sort((a, b) => a - b);
    const lowFps = Math.round(sorted[Math.max(0, Math.floor(sorted.length * 0.1))] || avgFps);
    const wd = typeof window !== 'undefined' ? window.game?.watchdog : null;
    const isUncapped = typeof window !== 'undefined' && window.game ? window.game.uncappedFps !== false : true;
    const nowWall = typeof performance !== 'undefined' ? performance.now() : 0;

    if (this.fpsValEl) this.fpsValEl.textContent = String(avgFps);
    if (this.fpsMsValEl) this.fpsMsValEl.textContent = msStr;
    if (this.fpsLowValEl) {
      const recentSpike = wd?.lastSpike && nowWall - wd.lastSpike.atMs < 6000 ? wd.lastSpike : null;
      const stageTag = recentSpike
        ? ` • ⚠️${recentSpike.totalMs}ms[${recentSpike.stage}]`
        : wd && wd.slowestMs >= 1.0
        ? ` • ${wd.slowestStage.toUpperCase()}:${wd.slowestMs.toFixed(1)}ms`
        : '';
      this.fpsLowValEl.textContent = `LOW: ${lowFps} • ${isUncapped ? 'MAX' : 'VSYNC'}${stageTag}`;
    }
    if (wd && this.fpsPillEl) {
      const s = wd.stageMs;
      this.fpsPillEl.title = `Watchdog Timer [F2] — CPU ${s.total}ms (World ${s.world}ms | Bots ${s.bots}ms | Veh ${s.vehicles}ms | Plr ${s.player}ms | Aud ${s.audio}ms | UI ${s.ui}ms | Rnd ${s.render}ms) • Max Spike: ${wd.maxSpikeMs}ms • Recovered Errs: ${wd.recoveredErrors}`;
    }

    this.fpsPillEl.classList.toggle('fps-warn', avgFps >= 30 && avgFps < 50);
    this.fpsPillEl.classList.toggle('fps-low', avgFps < 30);
  },

  toggleControlsHelp(initialTab = null) {
    return this.toggleControlsOverlay(initialTab);
  },

  // Comprehensive Searchable 6-Tab Field & Flight Operations Manual [? / F1]
  toggleControlsOverlay(initialTab = null) {
    let el = this.el('controls-overlay');
    if (el) {
      el.remove();
      if (this._domCache) this._domCache.delete('controls-overlay');
      if (!initialTab) return;
    }
    if (typeof document !== 'undefined' && document.pointerLockElement && document.exitPointerLock) {
      try {
        document.exitPointerLock();
      } catch (_) {}
    }

    const defaultTab =
      initialTab ||
      (this.player?.activeVehicle?.isHelicopter || this.player?.activeVehicle?.type === 'truck_transport'
        ? 'heli'
        : this.player?.activeVehicle?.aircraftRole === 'gunship'
        ? 'ac130'
        : this.player?.activeVehicle?.isAircraft
        ? 'jets'
        : this.player?.activeVehicle
        ? 'armor'
        : 'infantry');

    el = document.createElement('div');
    el.id = 'controls-overlay';
    el.style.cssText = `
      position: fixed; top: 50%; left: 50%; transform: translate(-50%, -50%);
      background: linear-gradient(180deg, rgba(9,15,23,0.985), rgba(5,9,14,0.995));
      border: 1.5px solid rgba(0,210,211,0.7); border-top: 3px solid #00d2d3;
      border-radius: 10px; padding: 16px 20px; z-index: 10020;
      font-family: 'Rajdhani', 'Segoe UI', sans-serif; color: #ecf0f1;
      width: min(880px, 95vw); max-height: 89vh; overflow-y: auto;
      font-size: 12.8px; line-height: 1.5; pointer-events: auto;
      box-shadow: 0 22px 64px rgba(0,0,0,0.94), 0 0 28px rgba(0,210,211,0.16);
    `;

    const isMac = isMacPlatform();
    const modShort = getShortOrderModifierLabel(isMac);
    const macOrdersLabel = isMac
      ? '[⌥ / ⌃ + 1..5, F, H, C, G, R]'
      : `[${modShort} + 1..5, F, H, C, G, R] (Mac: ⌥/⌃)`;

    const manualCatalog = [
      {
        id: 'quickstart',
        lbl: '⚡ HUD & BASICS',
        bannerColor: '#00d2d3',
        bannerBg: 'rgba(0,210,211,0.1)',
        bannerHtml:
          '<b style="color:#00d2d3;">⚡ HUD SYMBOLS, 3-PILLAR ECONOMY &amp; DAMAGE GUIDE:</b> Everything on your screen explained at a glance — from Aircraft HUD circles to Main Base spawns and localized trauma.',
        groups: [
          {
            title: '🎯 AIRCRAFT & TANK HUD SYMBOLS',
            items: [
              ['Cyan + Circle (Jets)', 'Aircraft Nose / Seeker Aim Cursor — steers flight path & locks A2A missiles'],
              ['Green ⊕ IMPACT Circle', 'Gravity-compensated ground impact pipper (GUN / ROCKET / BOMB CCIP) — put green ⊕ on target!'],
              ['3D Ground Ring (Bombs)', 'Appears on terrain ONLY in Bomb mode ([3]) when bomb arc intersects ground'],
              ['Lead Circle (Dogfight)', 'Computed lead pipper ahead of moving enemy aircraft — aim rotary cannon here'],
              ['Tank Hull vs. View Dial', 'Bottom-right gauge shows Hull armor facing vs. 360° independent Turret aim']
            ]
          },
          {
            title: '💰 ECONOMY & ANATOMY PAPER-DOLLS',
            items: [
              ['$0 FREE HQ Pool', 'Main Base Jets (Pilot), Tanks/IFVs (Armor Crew) & HQ Bikes deploy FREE ($0)'],
              ['⚡ Match Cash', 'Earned via kills, captures, revives & resupplies — buys frontline vehicle/CAS drops'],
              ['🏦 Armory Bank', 'Persistent career bank — unlocks permanent Gunsmith optics, weapons & Hangar mods [L]'],
              ['6-Zone Soldier Doll', 'Head, Thorax, L/R Arms (+sway/reload penalty) & L/R Legs (limp) — Hold [H] to splint!'],
              ['6-Zone Airframe Doll', 'Avionics, Cockpit, L/R Wings, Engines & Tail — repair via [X] ECM (+22%) or <45m HQ pass']
            ]
          }
        ]
      },
      {
        id: 'infantry',
        lbl: '🪖 INFANTRY & MED',
        bannerColor: '#7bed9f',
        bannerBg: 'rgba(46,204,113,0.1)',
        bannerHtml:
          '<b style="color:#7bed9f;">🪖 INFANTRY COMBAT, OPTICS, MEDICAL TRAUMA &amp; LOOT:</b> Customize scopes across multiple rifles in <b>[L] Armory</b> (at Base, Friendly FOBs, or <b>[7]</b> Stashes) and splint limb fractures with <b>Hold [H]</b>.',
        groups: [
          {
            title: '🏃 MOVEMENT, GUNPLAY & OPTICS',
            items: [
              ['WASD + Shift', 'Move & Tactical Sprint'],
              ['Space / C / Z', 'Jump & Ledge Vault / Toggle Crouch / Toggle Prone'],
              ['Tap Q / RMB + E', '3D Tactical Ping (Tap Q) • Lean Left (Hold Q) / Lean Right (RMB + E)'],
              ['LMB / RMB / Shift', 'Fire Weapon / Hold RMB Scope (MacBook Trackpad: 2-Finger Tap, ⌃+Click, or [O] Key toggles Scope!) / Hold Breath'],
              ['[O] / [V] Keys', '[O] Toggle Scope On/Off (Laptop/Trackpad friendly!) • [V] Variable Zoom (1x ⇄ 4x/12x) or Inspect'],
              ['[V] / [C] (When Downed)', '[V] Toggle Optional Death Cam • [C] Switch Battlefield Zoom ⇄ Killer\'s Eyes POV'],
              ['[⌥+R / Alt+R] (2-Step Ride)', 'Mac: Option(⌥)+R, Control(⌃)+R, or ⌘+R in-game (PC: Alt+R) — 1st press: Pickup Here • 2nd press: Set Drop-Off!'],
              ['[3] / [\\] / [F] (Sniper LRF)', 'Recon [3] swaps LRF Binoculars ⇄ C4 ([\\] Quick-Binos) • [F] while Scoped fires Laser Rangefinder & Auto-Zeros Rifle!'],
              ['[X] / [N] Keys', 'Cycle Scope Zeroing (100m–400m) / Toggle NVG or Thermal Scope Polarity (WHOT/BHOT)'],
              ['[R] / 2× [R] / [P]', 'Tactical Mag Swap / Emergency Speed-Drop Reload / Tarkov Bullet-by-Bullet Mag Pack']
            ]
          },
          {
            title: '🩺 MEDICAL, LOOTING & CLASS GADGETS',
            items: [
              ['Hold [H]', 'Bandage Heavy Bleed & Splint Arm/Leg Fractures (restores aim & sprint)'],
              ['Hold [F] / [E]', 'Revive Downed Teammate (Medic 2× speed) / Drag Downed Ally to Cover or Board Vehicle'],
              ['Tap [F] / Hold [F]', 'Quick Auto-Loot Body or Resupply / Open Side-by-Side Loot Grid'],
              ['[I] / [L] Keys', '2D Tactical Backpack Grid / Open Gunsmith & Hangar (+ ⚡ ALL GUNS scope buy)'],
              ['[1–4] / [G]', 'Primary, Sidearm, Launcher ([3] toggles RPG-7 ⇄ Stinger AA on Engineer!), C4/Hammer / Frag'],
              ['[5] / [6] / [7] / [8]', 'SL Rally [5] • Recon Beacon [6] • Ammo & Kit Stash [7] • Build Bunker/Emplacement [8]'],
              ['[F] / [T] / [B]', 'Engineer Quick Chest Wall [F] • Cycle Fortification Blueprint [T] • Build Menu [B]'],
              ['[0] / [Shift+0]', 'Deliver Recon Dirt Bike ($250) / 4×4 Quad ATV ($350) 5m ahead (Free at Main Base)'],
              ['[Shift+1..7] / [F5–F11]', 'Instant Field Role Swap at Base, Friendly FOB, or [7] Stash ([Shift+7] = Pilot)']
            ]
          }
        ]
      },
      {
        id: 'armor',
        lbl: '🛡️ TANKS & BIKES',
        bannerColor: '#f1c40f',
        bannerBg: 'rgba(241,196,15,0.1)',
        bannerHtml:
          '<b style="color:#f1c40f;">🛡️ MAIN BATTLE TANKS, 8×8 IFVs, SPAAG AA &amp; BIKES:</b> Slot <b>[1]</b> fires hyper-velocity <b>780 m/s APFSDS Sabot</b> darts, while Slot <b>[3]</b> launches crosshair-guided <b>TOW-2B / Kornet / Refleks ATGMs</b>!',
        groups: [
          {
            title: '💥 3-SLOT ARMOR WEAPONS & OPTICS',
            items: [
              ['[W / A / S / D] + Mouse', 'Drive & Angle Hull Armor independently of 360° Stabilized Turret Aim'],
              ['[1] + LMB', 'Hyper-Velocity 120mm/125mm APFSDS Sabot (780 m/s flat) or 30mm Autocannon (460 m/s)'],
              ['[2] or [Space]', '7.62mm Coaxial MG (Infantry suppression) • Homing Stinger/9M311 SAM on SPAAG AA'],
              ['[3] + LMB', 'SACLOS Guided ATGM (TOW-2B / Kornet / 9M119M Refleks) — keep crosshair on target to steer!'],
              ['[Q] or Mouse Wheel', 'Quick-cycle Vehicle Weapon Slots ([1] ⇄ [2] ⇄ [3])'],
              ['[RMB] / [C] Key', 'Magnified FCS Gunner Zoom / Cycle 3P Chase ⇄ 1P Hatch ⇄ Bore-Sight Optic'],
              ['[N] / [X] Keys', 'Cycle Crew NVG & CITV WHOT/BHOT Thermal / Pop 360° IR Smoke & Trophy APS Shield']
            ]
          },
          {
            title: '👥 MULTI-CREW SEATS, REARM & BIKES',
            items: [
              ['[F1] / [F2] / [F3] / [F4]', 'Switch Seat: [F1] Driver • [F2] Gunner • [F3] +60° Roof .50 CROWS/Kord RWS • [F4] Pax'],
              ['[R] Key (In Vehicle)', 'Check Rearm Status • Auto-rearms & repairs at HQ Motor Pool, Friendly FOBs & [7] Stashes'],
              ['[L] / [E] Keys', 'Open Armor Upgrade Bay (CITV FLIR, ERA, Trophy APS, Dozer) / Enter & Exit Vehicle'],
              ['[Space] / [X] (Bikes)', 'Motorcycle & 4×4 ATV Wheelie / Overdrive Torque Boost (6-Speed & 2-Stroke Powerband)']
            ]
          }
        ]
      },
      {
        id: 'heli',
        lbl: '🚁 HELIS & TRUCKS',
        bannerColor: '#2ecc71',
        bannerBg: 'rgba(46,204,113,0.12)',
        bannerHtml:
          '<b style="color:#2ecc71;">🚁 TRANSPORT &amp; ATTACK HELICOPTERS + 6×6 TROOP TRUCKS:</b> <b>ALL classes</b> (including <b>Recon Snipers</b>!) can fly <b>UH-60M / Mi-8 Transport Helicopters</b> to land or fast-rope onto <b>Downtown FOB C Skyscraper Helipads</b>, and drive <b>10-Seat 6×6 Troop &amp; Supply Trucks</b>!',
        groups: [
          {
            title: '🚁 HELICOPTER COLLECTIVE, CYCLIC & ROOFTOP LANDING',
            items: [
              ['[W] / [S] Keys', 'Collective Pitch Up (Vertical Climb) / Collective Down (Descend & Land on Roofs)'],
              ['Mouse Aim', 'Cyclic Pitch Forward/Back & Roll Strafe — nose down accelerates, pull back flares to 0 km/h hover!'],
              ['[A] / [D] Keys', 'Tail-Rotor Pedal Yaw (360° Hover Pirouette) + Lateral Banking Strafe'],
              ['[R] Key (Auto-Hover)', 'Engage / Release Precision Auto-Hover Station-Keeping (holds 0 m/s vertical & horizontal!)'],
              ['[E] Key (<=22m Roof/Ground)', 'Safe Rooftop Step-Out or Low-Hover Fast-Rope Insertion onto Downtown Skyscrapers (0 fall dmg!)'],
              ['[F1–F8] Seat Switch', '[F1] Pilot • [F2/F3] Door Miniguns / Apache FLIR Gunner (auto-holds hover!) • [F4–F8] Troops'],
              ['[1 / 2 / 3] + LMB / [X]', 'AH-64E / Ka-52: [1] 30mm HEDP • [2] Hydra/S-8 Rockets • [3] Hellfire/Vikhr ATGM • [X] IR Flares']
            ]
          },
          {
            title: '🚚 6×6 TROOP CONVOY TRUCK & DOWNTOWN OVERWATCH',
            items: [
              ['10-Seat 6×6 Troop Truck', '$0 FREE at Main Base HQ (All Classes) — carries 2 Cab + 8 Rear Bench Soldiers to the front'],
              ['AI Squad Convoy Boarding', 'Friendly AI squads automatically board HQ/player 6×6 trucks and disembark near contested flags'],
              ['Mobile Supply Aura (<=14m)', 'Parked/nearby 6×6 Logistics Trucks automatically resupply friendly squad magazines & gadgets'],
              ['Downtown FOB C ("H" Pads)', '5–7 story skyscrapers (25m–35m tall) feature flat rooftop "H" helipads + walkable interior stairs']
            ]
          }
        ]
      },
      {
        id: 'jets',
        lbl: '✈️ JETS & B-2',
        bannerColor: '#48dbfb',
        bannerBg: 'rgba(72,219,251,0.1)',
        bannerHtml:
          '<b style="color:#48dbfb;">✈️ TWO-TIER FLIGHT ENVELOPE ([G] KEY):</b> Default <b>[G] AUTO ON</b> gives beginners smooth upright banked turns &amp; terrain pull-up (cannot flip upside-down). Toggle <b>[G] OFF</b> to unlock full <b>360° Barrel Rolls, Vertical Loops &amp; Upside-Down Flight</b>!',
        groups: [
          {
            title: '🕹️ FLIGHT CONTROLS & TWO-TIER ENVELOPE',
            items: [
              ['[W] / [S] Keys', '≤35% Throttle = Runway Taxi Mode • >38% = Takeoff/Afterburner • Hold [S] at 0 km/h = Tug Pushback / C-130 Reverse'],
              ['Mouse + [A / D] ([G] ON)', 'Easy Mode (Default): Smooth upright coordinated banked turns (capped at 58°, auto-levels)'],
              ['[G] Key Toggle', 'Switch Easy Upright Assist (AUTO ON) ⇄ Advanced 360° Aerobatics & Realistic Crash (OFF)'],
              ['[A / D] & [↑ / ↓] ([G] OFF)', 'Advanced Mode: Full 360° Aileron Rolls, Loops & Sustained Upside-Down Flight (release >117°)!'],
              ['Hold [ALT]', 'Decoupled Free-Look Around / Straight Down while plane auto-levels at current altitude'],
              ['[R] Key (Universal AP)', 'On Runway: Auto-Takeoff • Low Approach: ILS Auto-Land • Mid-Air: LAAP Level-Hold Autopilot!'],
              ['[F] Key', 'Toggle Sight Stabilization (◆ TGP SPI) locking camera & Mavericks onto ground target']
            ]
          },
          {
            title: '🚀 AIR WEAPONS, SENSORS & SURVIVABILITY',
            items: [
              ['[1] + LMB', '20mm M61 Vulcan / 30mm GAU-8 Avenger Rotary Cannon (aim at Dogfight Lead or Green ⊕)'],
              ['[2] or [Space] (Fighter)', 'AIM-120D / R-77M FOX-3 Shoot-and-Forget A2A Missile (~1.1s cone lock or 10° boresight)'],
              ['[2] (A-10C / B-2A)', 'Hydra-70 / S-8 Rocket Pod Salvo (A-10C) • Precision 2,000lb GBU-31 JDAM (B-2A)'],
              ['[3] + LMB / [Space]', 'Drop JDAM / GBU-28 onto 3D Bomb Ring, fire AGM-65 Maverick, or B-2 GBU-57 MOP'],
              ['[C] / [RMB] / [N]', 'Cycle 3P Chase ⇄ 1P Bubble Canopy ⇄ Nose TGP / Telephoto Zoom / NVG & WHOT/BHOT FLIR'],
              ['[X] / [E] Keys', 'Deploy IR Flares + +22% ECM Patch (or B-2 RAM Cloak) / Zero-Zero Eject + Parachute'],
              ['HQ Runway Pit-Stop', 'Land & park on HQ Runway (~4s) to replace damaged Wings/Engines/Radar & 100% Rearm (or <45m low-pass)']
            ]
          }
        ]
      },
      {
        id: 'ac130',
        lbl: '🛸 AC-130 GUNSHIP',
        bannerColor: '#a29bfe',
        bannerBg: 'rgba(162,155,254,0.12)',
        bannerHtml:
          '<b style="color:#a29bfe;">🛸 AC-130 GUNSHIP (1968 VIETNAM ➔ 2024 GHOSTRIDER):</b> All 3 heavy cannons fire strictly out the <b>LEFT (PORT)</b> fuselage! Press <b>[R]</b> to switch between straight <b>Transit Flight</b> and banking in a left-hand <b>Pylon Orbit</b>.',
        groups: [
          {
            title: '🔄 PYLON ORBIT, ALTITUDE & NAVIGATION',
            items: [
              ['[R] Key (Universal AP)', 'Runway: Auto-Takeoff • Low Approach: ILS Auto-Land • Airspace: Curved Tangent Entry ⇄ Pylon Orbit!'],
              ['[F] Key (Orbit)', 'Snap & Lock GPS Pylon Orbit Anchor anywhere on the map (zero geo-fence)'],
              ['[W / A / S / D] (Orbit)', 'Slide GPS Pylon Orbit Circle across the battlefield (Manual Bank in 1968 Era)'],
              ['[Q / Z] or [↑ / ↓] / [- / +]', 'Climb / Descend Loiter Altitude (180m – 1,800m AGL; scales orbit circle & slant range)'],
              ['[ [ ] / [ ] ] Brackets', 'Tighten or Widen Pylon Orbit Radius manually']
            ]
          },
          {
            title: '💥 PORT CANNONS, ZOOM & HANGAR TECH',
            items: [
              ['[1] + LMB', '25mm GAU-12 Equalizer Gatling Cannon (High-ROF anti-infantry & light vehicles)'],
              ['[2] + LMB', '40mm L/60 Bofors HE-Frag Autocannon (Precision splash & structure destruction)'],
              ['[3] or [Space]', '105mm M102 Heavy Howitzer (Massive blast radius vs. armor & bunkers)'],
              ['Mouse Wheel / [RMB]', 'Continuous 1.1×–8.0× Optical Zoom / Quick Zoom Toggle'],
              ['[C] / [N] / [L] Keys', 'Left-Window HUD ⇄ Belly FLIR ⇄ 3P / Day-WHOT-BHOT-NVG / [L] Hangar Era Upgrades'],
              ['[X] / [E] Keys', 'Angel-Wing Flare Salvo & ECM Repair / Parachute Eject']
            ]
          }
        ]
      },
      {
        id: 'command',
        lbl: '★ COMMAND & ERAS',
        bannerColor: '#ff9f43',
        bannerBg: 'rgba(255,159,67,0.1)',
        bannerHtml:
          '<b style="color:#ff9f43;">★ 12+ SPECIALIZED SQUADS, CUSTOM SQUAD CREATOR, MEDIEVAL &amp; JURASSIC ERAS:</b> Join Specialized Infantry (9P), Armor (4P), Air Wing (4P), or Recon (6P) squads — or click <b>➕ Create Squad</b> on Deploy!',
        groups: [
          {
            title: '📡 TACTICAL MAP, CAS & SQUAD ORDERS',
            items: [
              ['[K] or [CapsLock]', 'Open Interactive Tactical Map, Squad Roster & Right-Click Precision Airstrike'],
              ['Hold [Y] (+ 1..8)', 'Open Radial Command Wheel (Attack A–E, Follow, Defend, Scope, Spacing)'],
              [macOrdersLabel, 'Direct Orders: [1–5] Obj A–E • [F] Follow • [H] Defend • [C] Charge • [G] Garrison • [B] Retreat'],
              ['[- / =] (Minus / Plus)', 'Squad Spacing: Stay Close [- ] vs. Fan Out Wide [=]'],
              ['[U] / [J] / [Shift+J]', 'Launch MQ-9 UAV Scan [U] • Call CAS/Artillery at Crosshair [J] • Cycle Strike Type [Shift+J]'],
              ['[9] / [Shift+9]', 'Request Combat Aircraft / Heavy Armor Drop [9] • Cycle Requested Vehicle [Shift+9]']
            ]
          },
          {
            title: '⚔️ MEDIEVAL, 🦖 JURASSIC & ⚙️ SYSTEM KEYS',
            items: [
              ['Mouse Dir + RMB / LMB', 'Medieval 4-Directional Mount & Blade Sword/Shield Parry (RMB) & Riposte/Shield Bash (LMB)'],
              ['[V] (Bows) / [G] (Siege)', 'Toggle Lit Fire Arrows [V] • Call Men to Crew Counterweight Trebuchet [G]'],
              ['Warhorse & Dino Mounts', '[E] Mount Warhorse ([1] Bow, [2] Couched Lance), Alpha T-Rex (Jaw Crush) or Raptor'],
              ['[O] / [M] / [Tab]', 'Multiplayer Room Lobby [O] • Redeploy / Change Class [M] • Live Scoreboard [Tab]'],
              ['[? / F1] / [F2] / [F3]', 'Open/Close This Manual [? / F1] • FPS Counter [F2] • Live Battle Telemetry [F3]'],
              ['Mac Vehicle Seats', 'No-Fn Mac Seat Chords: [⌥/Alt+P] Seat 2 • [⌥/Alt+`] Seat 3 • [Shift+L] Cycle']
            ]
          }
        ]
      }
    ];

    let activeTab = manualCatalog.some((s) => s.id === defaultTab) ? defaultTab : 'infantry';
    let searchQuery = '';

    const escapeHtml = escHtml;

    const renderSectionCard = (sec, qLower) => {
      const filteredGroups = [];
      for (const grp of sec.groups) {
        const matchedItems = qLower
          ? grp.items.filter(
              ([k, d]) =>
                k.toLowerCase().includes(qLower) ||
                d.toLowerCase().includes(qLower) ||
                grp.title.toLowerCase().includes(qLower) ||
                sec.lbl.toLowerCase().includes(qLower)
            )
          : grp.items;
        if (matchedItems.length > 0) {
          filteredGroups.push({ title: grp.title, items: matchedItems });
        }
      }
      if (filteredGroups.length === 0) return '';

      return `
        <div class="manual-sec-block" style="margin-bottom:12px;">
          ${
            !qLower
              ? `<div style="background:${sec.bannerBg};border:1px solid ${sec.bannerColor}66;border-left:4px solid ${sec.bannerColor};border-radius:6px;padding:8px 12px;margin-bottom:10px;font-size:12.2px;">${sec.bannerHtml}</div>`
              : `<div style="font-size:12px;font-weight:900;color:${sec.bannerColor};letter-spacing:1px;margin:8px 0 6px 0;border-bottom:1px solid rgba(255,255,255,0.1);padding-bottom:3px;">${sec.lbl}</div>`
          }
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(360px,1fr));gap:10px;">
            ${filteredGroups
              .map(
                (grp) => `
              <div style="background:rgba(14,23,34,0.88);border:1px solid rgba(255,255,255,0.1);border-radius:7px;padding:9px 12px;">
                <div style="font-size:11.5px;font-weight:900;color:${sec.bannerColor};letter-spacing:0.8px;margin-bottom:6px;border-bottom:1px solid rgba(255,255,255,0.08);padding-bottom:4px;">${grp.title}</div>
                <div style="display:flex;flex-direction:column;gap:5px;">
                  ${grp.items
                    .map(
                      ([keyLbl, desc]) => `
                    <div style="display:flex;align-items:baseline;gap:8px;font-size:12px;line-height:1.38;">
                      <kbd style="background:rgba(0,210,211,0.13);border:1px solid rgba(0,210,211,0.42);color:#81ecec;border-radius:4px;padding:1px 6px;font-family:Consolas,monospace;font-size:11px;font-weight:900;white-space:nowrap;flex-shrink:0;">${escapeHtml(keyLbl)}</kbd>
                      <span style="color:#dfe6e9;">${escapeHtml(desc)}</span>
                    </div>`
                    )
                    .join('')}
                </div>
              </div>`
              )
              .join('')}
          </div>
        </div>
      `;
    };

    el.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;gap:10px;flex-wrap:wrap;border-bottom:1px solid rgba(0,210,211,0.28);padding-bottom:9px;">
        <div>
          <div style="font-size:18px;font-weight:900;color:#00d2d3;letter-spacing:1.3px;">📖 BLOCKFARE FIELD &amp; FLIGHT OPERATIONS MANUAL</div>
          <div style="font-size:11px;color:#94a3b8;font-weight:700;">Press <b>[?]</b> or <b>[F1]</b> anytime in-game or on the Deploy Screen &bull; Press <b>[ESC]</b> to close</div>
        </div>
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          <input id="manual-search-input" type="text" placeholder="🔍 Filter keys, weapons, vehicles..." style="background:#070d14;color:#fff;border:1px solid rgba(0,210,211,0.5);border-radius:5px;padding:5px 10px;font-size:12px;font-weight:700;width:230px;outline:none;" />
          <button type="button" id="manual-close-btn" style="background:#e74c3c;color:#fff;border:none;border-radius:5px;padding:6px 12px;font-size:11.5px;font-weight:900;cursor:pointer;">✕ CLOSE [ESC]</button>
        </div>
      </div>
      <div id="manual-tabs-row" style="display:flex;gap:5px;margin-bottom:11px;flex-wrap:wrap;"></div>
      <div id="manual-body-content"></div>
      <div style="margin-top:10px;padding-top:8px;border-top:1px solid rgba(255,255,255,0.09);color:#94a3b8;font-size:11px;text-align:center;">
        Tip: In Aircraft, press <b>[G]</b> to switch between <b>Easy Upright Flight (AUTO ON)</b> and <b>Advanced 360° Aerobatics &amp; Upside-Down Flight (OFF)</b>!
      </div>
    `;

    const tabsRowEl = el.querySelector('#manual-tabs-row');
    const bodyEl = el.querySelector('#manual-body-content');
    const searchInputEl = el.querySelector('#manual-search-input');

    const updateManualView = () => {
      const q = searchQuery.trim().toLowerCase();
      const allTabs = [...manualCatalog, { id: 'all', lbl: '📋 ALL CONTROLS' }];
      if (tabsRowEl) {
        tabsRowEl.innerHTML = allTabs
          .map((t) => {
            const isSel = !q && activeTab === t.id;
            return `<button type="button" class="manual-tab-btn" data-mtab="${t.id}" style="flex:1;min-width:112px;padding:5px 7px;border-radius:5px;border:1.5px solid ${
              isSel ? '#00d2d3' : 'rgba(255,255,255,0.15)'
            };background:${
              isSel ? 'rgba(0,210,211,0.22)' : 'rgba(15,24,34,0.92)'
            };color:${
              isSel ? '#81ecec' : '#cbd5e1'
            };font-size:11px;font-weight:900;cursor:pointer;">${t.lbl}</button>`;
          })
          .join('');
        tabsRowEl.querySelectorAll('.manual-tab-btn').forEach((btn) => {
          btn.addEventListener('click', (ev) => {
            ev.stopPropagation();
            activeTab = btn.dataset.mtab;
            if (searchInputEl && searchQuery) {
              searchQuery = '';
              searchInputEl.value = '';
            }
            updateManualView();
          });
        });
      }

      if (!bodyEl) return;
      if (q) {
        const htmlBlocks = manualCatalog.map((sec) => renderSectionCard(sec, q)).filter(Boolean);
        bodyEl.innerHTML =
          htmlBlocks.length > 0
            ? htmlBlocks.join('')
            : `<div style="padding:24px;text-align:center;color:#94a3b8;font-size:13px;">No controls matched "<b>${escapeHtml(
                searchQuery
              )}</b>". Click any tab above or clear the search box.</div>`;
      } else if (activeTab === 'all') {
        bodyEl.innerHTML = manualCatalog.map((sec) => renderSectionCard(sec, '')).join('');
      } else {
        const sec = manualCatalog.find((s) => s.id === activeTab) || manualCatalog[1];
        bodyEl.innerHTML = renderSectionCard(sec, '');
      }
    };

    if (searchInputEl) {
      searchInputEl.addEventListener('input', (ev) => {
        ev.stopPropagation();
        searchQuery = searchInputEl.value || '';
        updateManualView();
      });
      searchInputEl.addEventListener('keydown', (ev) => {
        ev.stopPropagation();
        if (ev.code === 'Escape') {
          if (searchInputEl.value) {
            searchInputEl.value = '';
            searchQuery = '';
            updateManualView();
          } else {
            el.remove();
            if (this._domCache) this._domCache.delete('controls-overlay');
          }
        }
      });
    }

    el.querySelector('#manual-close-btn')?.addEventListener('click', (ev) => {
      ev.stopPropagation();
      el.remove();
      if (this._domCache) this._domCache.delete('controls-overlay');
    });

    updateManualView();
    document.body.appendChild(el);
    if (this._domCache) this._domCache.set('controls-overlay', el);
  },

  showHitmarker(type = 'normal', label = 'HIT', durationSec = null) {
    this.hitmarkerEl.classList.remove('hidden', 'headshot', 'armor', 'kill');
    if (type === 'headshot') this.hitmarkerEl.classList.add('headshot');
    else if (type === 'armor') this.hitmarkerEl.classList.add('armor');
    else if (type === 'kill') this.hitmarkerEl.classList.add('kill');
    if (this.hitConfirmTagEl) {
      this.hitConfirmTagEl.textContent = label;
    }
    const isBdaTag =
      typeof label === 'string' &&
      (label.includes('TO GO') || label.includes('DESTROYED') || label.includes('RICOCHET'));
    this.hitmarkerTimer =
      typeof durationSec === 'number'
        ? durationSec
        : isBdaTag
        ? 0.95
        : type === 'kill'
        ? 0.38
        : 0.22;
  },

  addTicketEvent(team, delta, category, label) {
    if (!this.ticketEventFeedEl) return;
    const pill = document.createElement('div');
    pill.className = 'ticket-event-pill';
    const isGain = delta > 0;
    const sign = isGain ? '+' : '';
    const borderCol = isGain
      ? '#2ecc71'
      : category === 'PLANE'
      ? '#00d2d3'
      : category === 'TANK' || category === 'ARMOR'
      ? '#e67e22'
      : category === 'CAR'
      ? '#f1c40f'
      : team === 'US'
      ? '#5dade2'
      : '#ec7063';
    const teamCol = team === 'US' ? '#70bdff' : '#ff7878';
    const deltaCol = isGain ? '#2ecc71' : '#ff9f43';
    pill.style.borderLeftColor = borderCol;
    pill.innerHTML = `<span style="color:${teamCol}">${escHtml(team)}</span> <strong style="color:${deltaCol}">${sign}${delta} 🎟️</strong> <span style="color:#dfe6e9">&bull; ${escHtml(label)}</span>`;
    if (!this.ticketEventFeedEl) return;
    this.ticketEventFeedEl.prepend(pill);

    while (this.ticketEventFeedEl.children.length > 3) {
      this.ticketEventFeedEl.removeChild(this.ticketEventFeedEl.lastChild);
    }

    setTimeout(() => {
      if (pill.parentNode) pill.parentNode.removeChild(pill);
    }, 3400);
  },

  addXpNotification(points, reason, badgeText = '', badgeColor = '#f1c40f') {
    if (!this.xpFeedEl) return;
    const item = document.createElement('div');
    item.className = 'xp-item';
    const ptsHtml = points > 0 ? `<span class="xp-pts">+${points} XP</span>` : '';
    const safeColor = /^#[0-9a-fA-F]{3,8}$/.test(String(badgeColor || '')) ? badgeColor : '#f1c40f';
    const badgeHtml = badgeText
      ? ` <span style="color:${safeColor};font-weight:900;">${escHtml(badgeText)}</span>`
      : '';
    item.innerHTML = `${ptsHtml}<span>${escHtml(reason)}${badgeHtml}</span>`;
    this.xpFeedEl.prepend(item);

    while (this.xpFeedEl.children.length > 5) {
      this.xpFeedEl.removeChild(this.xpFeedEl.lastChild);
    }

    setTimeout(() => {
      if (item.parentNode) item.parentNode.removeChild(item);
    }, 3200);
  },

  // Kill Streak / Multi-Kill Announcement (Battlefield-style center screen text)
  showKillStreakAnnouncement(text) {
    let el = this.el('kill-streak-announcement');
    if (!el) {
      el = document.createElement('div');
      el.id = 'kill-streak-announcement';
      el.style.cssText = `
        position: fixed; top: 28%; left: 50%; transform: translateX(-50%);
        font-size: 32px; font-weight: 900; color: #f39c12;
        text-shadow: 0 0 20px rgba(243,156,18,0.8), 0 2px 8px rgba(0,0,0,0.9);
        letter-spacing: 4px; font-family: 'Rajdhani', sans-serif;
        pointer-events: none; z-index: 9999; opacity: 0;
        transition: opacity 0.15s ease-out, transform 0.3s ease-out;
      `;
      document.body.appendChild(el);
      if (this._domCache) this._domCache.set('kill-streak-announcement', el);
    }
    el.textContent = text;
    el.style.opacity = '1';
    el.style.transform = 'translateX(-50%) scale(1.15)';
    setTimeout(() => {
      el.style.transform = 'translateX(-50%) scale(1.0)';
    }, 150);
    setTimeout(() => {
      el.style.opacity = '0';
    }, 2200);
  },

  updateTelemetryPanel(force = false) {
    if (
      !this.telemetryPanelEl ||
      this.telemetryPanelEl.classList.contains('hidden') ||
      this.telemetryPanelEl.style.display === 'none' ||
      !this.telemetry
    ) {
      return;
    }
    const now = performance.now();
    if (!force && this._lastTelemUiAt && now - this._lastTelemUiAt < 250) {
      return;
    }
    this._lastTelemUiAt = now;
    const snap = this.telemetry.buildSnapshot();
    if (!snap) return;

    const d = snap.diagnostics;
    const usContested = snap.mainBases && snap.mainBases.US && snap.mainBases.US.contested;
    const ruContested = snap.mainBases && snap.mainBases.RU && snap.mainBases.RU.contested;
    const contestedFlags = snap.flags.filter((f) => f.contested).map((f) => f.id);
    const contestedList = [
      ...(usContested ? ['US_BASE'] : []),
      ...(ruContested ? ['RU_BASE'] : []),
      ...contestedFlags.map((id) => `OBJ_${id}`)
    ];
    const contestedLabel =
      contestedList.length > 0
        ? `LOCKED: ${contestedList.join(', ')} (${d.blockedContestedSpawns} BLOCKED)`
        : `ALL CLEAR (${d.blockedContestedSpawns} BLOCKED SPAWNS)`;

    if (this.telemSummaryGridEl) {
      const fsmSnap = snap.stateMachines || (window.game?.stateMachines ? window.game.stateMachines.getSnapshot() : null);
      const fsmSummary = fsmSnap
        ? `${fsmSnap.match.state} • UI:${fsmSnap.uiModal.state} • PLR:${fsmSnap.player.vitality.state}/${fsmSnap.player.stance.state}/${fsmSnap.player.weapon.state}`
        : 'ACTIVE';
      const invOk = !fsmSnap || fsmSnap.invariants.valid;
      const activeEraTelem = (this.world && this.world.era) || 'modern';
      const telemUs = getFactionLabel('US', activeEraTelem, 'short');
      const telemRu = getFactionLabel('RU', activeEraTelem, 'short');
      this.telemSummaryGridEl.innerHTML = `
        <div class="telem-stat-box">
          <div class="telem-stat-label">SPAWN RULE AUDIT (BASE / FLAG)</div>
          <div class="telem-stat-val ok">${telemUs} ${d.usBaseSpawns}B/${d.usFlagSpawns}F • ${telemRu} ${d.ruBaseSpawns}B/${d.ruFlagSpawns}F (0 ILLEGAL)</div>
        </div>
        <div class="telem-stat-box">
          <div class="telem-stat-label">CONTESTED BASE SPAWN LOCKOUT</div>
          <div class="telem-stat-val ${contestedList.length > 0 ? 'warn' : 'ok'}">${contestedLabel}</div>
        </div>
        <div class="telem-stat-box">
          <div class="telem-stat-label">MEDIC SITUATION ASSESSMENT</div>
          <div class="telem-stat-val ok">${d.medicThreatAssessments} THREAT / ${d.medicSmokeScreens} SMOKE / ${d.medicClearAssessments} CLEAR</div>
        </div>
        <div class="telem-stat-box">
          <div class="telem-stat-label">ARMOR &amp; CREW / BOARDINGS</div>
          <div class="telem-stat-val">${d.npcVehicleBoardings} BOARDED • ${d.playerArmorProtectedHits} HULL HITS</div>
        </div>
        <div class="telem-stat-box" style="grid-column: 1 / -1;">
          <div class="telem-stat-label">FINITE STATE MACHINES &amp; INVARIANTS (${invOk ? '100% VALID' : 'VIOLATION'})</div>
          <div class="telem-stat-val ${invOk ? 'ok' : 'warn'}">${fsmSummary}</div>
        </div>
      `;
    }

    if (this.telemVehiclesListEl) {
      this.telemVehiclesListEl.innerHTML = snap.vehicles
        .slice(0, 8)
        .map(
          (v) => `
          <div class="telem-veh-item">
            <span><strong>[${v.team}]</strong> ${v.name.split(' (')[0]} (${v.hp}/${v.maxHp})</span>
            <span style="color: ${
              v.status.startsWith('NPC_DRIVEN') || v.status.startsWith('PLAYER')
                ? '#2ecc71'
                : '#f1c40f'
            }">${v.status}</span>
          </div>
        `
        )
        .join('');
    }

    if (this.telemEventsListEl) {
      this.telemEventsListEl.innerHTML = snap.recentEvents
        .slice(0, 7)
        .map(
          (ev) => `
          <div class="telem-ev-item">
            <span style="color: #70bdff">[${ev.type}]</span>
            <span>${
              ev.medic ||
              ev.base ||
              ev.blockedBase ||
              ev.npc ||
              ev.attacker ||
              ev.source ||
              ev.message ||
              ''
            } ${ev.action || ev.redirectedTo || ev.vehicleName || ev.weapon || ''}</span>
          </div>
        `
        )
        .join('');
    }
  },

  addKillfeed(killer, killerTeam, victim, victimTeam, weapon, isHeadshot) {
    if (!this.killfeedEl) return;
    const item = document.createElement('div');
    item.className = 'kill-item';
    const kClass = killerTeam === 'US' ? 'kill-us' : 'kill-ru';
    const vClass = victimTeam === 'US' ? 'kill-us' : 'kill-ru';
    const hsTag = isHeadshot ? ' [HEADSHOT]' : '';
    item.innerHTML = `<span class="${kClass}">${escHtml(killer)}</span> <span class="kill-weapon">[${escHtml(weapon)}${hsTag}]</span> <span class="${vClass}">${escHtml(victim)}</span>`;
    this.killfeedEl.prepend(item);

    while (this.killfeedEl.children.length > 6) {
      this.killfeedEl.removeChild(this.killfeedEl.lastChild);
    }

    setTimeout(() => {
      if (item.parentNode) item.parentNode.removeChild(item);
    }, 6500);
  },

  update(dt, ticketsUS, ticketsRU, matchTimeRemaining = 900, rawDt = dt) {
    this.updateFpsMetrics(rawDt || dt);
    this.lastTicketsUS = ticketsUS;
    this.lastTicketsRU = ticketsRU;
    this.lastMatchTime = matchTimeRemaining;

    const onDeployOrVictory = Boolean(
      (this.deployScreenEl && !this.deployScreenEl.classList.contains('hidden')) ||
        (this.victoryScreenEl && !this.victoryScreenEl.classList.contains('hidden'))
    );

    if (this.player.dead || onDeployOrVictory) {
      if (document.body && this._lastBodySensorSig !== 'OFF|0|0') {
        this._lastBodySensorSig = 'OFF|0|0';
        document.body.classList.toggle('nvg-green-mode', false);
        document.body.classList.toggle('flir-whot-mode', false);
        document.body.classList.toggle('flir-bhot-mode', false);
        document.body.classList.toggle('flir-scope-mode', false);
        document.body.classList.toggle('flir-scope-bhot-mode', false);
      }
      if (this.nvgOverlayEl && !this.nvgOverlayEl.classList.contains('hidden')) {
        this.nvgOverlayEl.classList.add('hidden');
        this.nvgOverlayEl.classList.remove('sensor-whot', 'sensor-bhot');
      }
      const flirDeadCanvas = this.el('flir-fullscreen-canvas');
      if (flirDeadCanvas && !flirDeadCanvas.classList.contains('hidden')) {
        flirDeadCanvas.classList.add('hidden');
      }
    }

    if (this.player.dead) {
      this.updateDeathCamHud?.(dt);
      // During Post-Death Over-The-Shoulder Killer Replay (`deathCamPostTimer > 0`),
      // hide live infantry panels while keeping `#hud` open for `#death-cam-hud`!
      const inPostDeathReplay = Boolean(
        this.player.deathCamEnabled &&
          this.player.deathCamPostTimer > 0 &&
          this.player.lastDeathReport?.hasKillerOrigin
      );
      if (inPostDeathReplay && this.downedOverlayEl && !this.downedOverlayEl.classList.contains('hidden')) {
        this.downedOverlayEl.classList.add('hidden');
      }
      // Respawn timer countdown
      if (this.player.respawnTimer > 0) {
        this.player.respawnTimer -= dt;
        const topBtn = this.el('deploy-top-btn');
        const botBtn = this.el('deploy-btn');
        const remaining = Math.ceil(this.player.respawnTimer);
        const waitText = `RESPAWNING IN ${remaining}s...`;
        this._setText(topBtn, waitText);
        this._setText(botBtn, waitText);
      } else {
        const topBtn = this.el('deploy-top-btn');
        const botBtn = this.el('deploy-btn');
        if (topBtn && topBtn.textContent.includes('RESPAWNING')) {
          this._setText(topBtn, 'DEPLOY [ENTER / SPACE]');
        }
        if (botBtn && botBtn.textContent.includes('RESPAWNING')) {
          this._setText(botBtn, 'DEPLOY [ENTER / SPACE]');
        }
      }
      this.drawDeployMap();
      return;
    }

    const activeSensorMode = this.player.nvgActive
      ? this.player.sensorMode && this.player.sensorMode !== 'OFF'
        ? this.player.sensorMode
        : 'NVG'
      : 'OFF';
    const curInfWep = !this.player.activeVehicle ? this.player.currentWeapon?.() : null;
    const activeScopeOptic =
      !this.player.activeVehicle && typeof this.player.getActiveOpticType === 'function'
        ? this.player.getActiveOpticType()
        : curInfWep?.def?.opticType;
    const isScopeFlir = Boolean(
      !this.player.activeVehicle &&
        this.player.isAds &&
        (this.player.adsAmount || 0) > 0.42 &&
        !this.player.useCantedSight &&
        (activeScopeOptic === 'flir' || activeScopeOptic === 'sniperFlir' || curInfWep?.def?.isThermal)
    );
    const scopeBhot = isScopeFlir && this.player.scopeThermalPolarity === 'BHOT';
    const isFlirMode = activeSensorMode === 'WHOT' || activeSensorMode === 'BHOT';
    const bodySensorSig = `${activeSensorMode}|${isScopeFlir ? 1 : 0}|${scopeBhot ? 1 : 0}`;
    if (document.body && this._lastBodySensorSig !== bodySensorSig) {
      this._lastBodySensorSig = bodySensorSig;
      document.body.classList.toggle('nvg-green-mode', activeSensorMode === 'NVG');
      document.body.classList.toggle('flir-whot-mode', activeSensorMode === 'WHOT');
      document.body.classList.toggle('flir-bhot-mode', activeSensorMode === 'BHOT');
      document.body.classList.toggle('flir-scope-mode', isScopeFlir && !scopeBhot && !isFlirMode);
      document.body.classList.toggle('flir-scope-bhot-mode', scopeBhot && !isFlirMode);
    }
    if (this.nvgOverlayEl) {
      const hideNvg = activeSensorMode === 'OFF';
      if (this.nvgOverlayEl.classList.contains('hidden') !== hideNvg) {
        this.nvgOverlayEl.classList.toggle('hidden', hideNvg);
      }
      if (!hideNvg) {
        this.nvgOverlayEl.classList.toggle('sensor-whot', activeSensorMode === 'WHOT');
        this.nvgOverlayEl.classList.toggle('sensor-bhot', activeSensorMode === 'BHOT');
        const tagEl = this.el('nvg-mode-tag');
        if (tagEl) {
          this._setText(
            tagEl,
            activeSensorMode === 'WHOT'
              ? 'FLIR // WHITE-HOT INFRARED (WHOT IR) ACTIVE [N]'
              : activeSensorMode === 'BHOT'
              ? 'FLIR // BLACK-HOT INFRARED (BHOT IR) ACTIVE [N]'
              : this.player.activeVehicle?.isAircraft
              ? 'AN/AVS-9 AVIATOR NIGHT VISION ACTIVE [N]'
              : 'AN/PVS-14 GEN-3 NIGHT VISION ACTIVE [N]'
          );
        }
      }
    }
    const flirFsCanvas = this.el('flir-fullscreen-canvas');
    if (flirFsCanvas) {
      if (flirFsCanvas.classList.contains('hidden') === isFlirMode) {
        flirFsCanvas.classList.toggle('hidden', !isFlirMode);
      }
      if (isFlirMode) {
        this._flirCanvasAccum = (this._flirCanvasAccum || 0) + dt;
        if (this._flirCanvasAccum >= 0.022 || this._lastFlirCanvasMode !== activeSensorMode) {
          this._flirCanvasAccum = 0;
          this._lastFlirCanvasMode = activeSensorMode;
          this.renderFullScreenFlirThermal(activeSensorMode);
        }
      }
    }

    // Downed State Overlay & Optional Forensic Death Cam HUD
    this.updateDeathCamHud?.(dt);
    this.updateRideStatusHud?.(dt);
    this.updateMarksmanHud?.(dt);
    if (this.player.downed) {
      const dcActive = Boolean(
        this.player.deathCamEnabled && this.player.lastDeathReport?.hasKillerOrigin
      );
      if (this.downedOverlayEl.classList.contains('hidden')) {
        this.downedOverlayEl.classList.remove('hidden');
      }
      this.downedOverlayEl.classList.toggle('deathcam-active', dcActive);
      const downedDcBtn = this.el('downed-deathcam-toggle-btn');
      if (downedDcBtn) {
        if (!downedDcBtn._deathCamBound) {
          downedDcBtn._deathCamBound = true;
          downedDcBtn.addEventListener('click', (ev) => {
            ev.stopPropagation();
            this.player?.toggleDeathCamEnabled?.();
            this.updateDeathCamHud?.(0);
          });
        }
        downedDcBtn.classList.toggle('active', Boolean(this.player.deathCamEnabled));
        this._setText(
          downedDcBtn,
          this.player.deathCamEnabled
            ? '🎥 [V] OPTIONAL DEATH CAM: ON — SHOWING KILLER & 3D SHOT TRACE'
            : '🎥 [V] OPTIONAL DEATH CAM: OFF (REALISTIC — PRESS [V] TO REVEAL HOW YOU DIED)'
        );
      }
      if (!this.scopeOverlayEl.classList.contains('hidden')) {
        this.scopeOverlayEl.classList.add('hidden');
      }
      if (this.crosshairEl._lastOpacity !== '0') {
        this.crosshairEl._lastOpacity = '0';
        this.crosshairEl.style.opacity = '0';
      }
      this._setText(
        this.downedKillerEl,
        this.player.beyondRescue
          ? `☠️ CATASTROPHIC HIT BY ${this.player.downedKiller} (${this.player.downedWeapon || 'HEAVY ORDNANCE'})`
          : `HIT BY ${this.player.downedKiller}`
      );
      this._setText(this.downedTimerValEl, Math.max(0, Math.ceil(this.player.downedTimer)));
      this._setWidth(this.giveupBarFillEl, `${Math.min(100, this.player.giveUpProgress * 100).toFixed(1)}%`);
      if (this.player.beyondRescue) {
        this._setText(
          this.downedMedicDistEl,
          '☠️ FATAL TRAUMA (BEYOND MEDIC RESCUE) — HEADSHOT / EXPLOSIVE KIA (RETURNING TO DEPLOY...)'
        );
      } else {
        // Find nearest friendly Medic or Squadmate distance who still has Field Dressings (> 0) to revive!
        let bestMedicDist = Infinity;
        let bestMedicName = null;
        let bestMedicDressings = 0;
        let bestMedicMaxDressings = 9;
        for (const b of this.botManager.bots) {
          if (b.dead || b.downed || b.team !== this.player.team || (b.fieldDressings ?? 1) <= 0) continue;
          if (b.role === 'MEDIC' || b.inPlayerSquad) {
            const d = b.pos.distanceTo(this.player.pos);
            if (d < bestMedicDist) {
              bestMedicDist = d;
              bestMedicName = b.name;
              bestMedicDressings = b.fieldDressings ?? 9;
              bestMedicMaxDressings = b.maxFieldDressings || (b.role === 'MEDIC' ? 9 : 2);
            }
          }
        }
        this._setText(
          this.downedMedicDistEl,
          bestMedicName
            ? `NEAREST MEDIC: ${bestMedicName} (${Math.round(bestMedicDist)}m • ${bestMedicDressings}/${bestMedicMaxDressings} DRESSINGS) — EN ROUTE`
            : 'NEAREST MEDIC: NONE WITH FIELD DRESSINGS IN RANGE'
        );
      }
    } else if (this.downedOverlayEl && !this.downedOverlayEl.classList.contains('hidden')) {
      this.downedOverlayEl.classList.add('hidden');
      this.downedOverlayEl.classList.remove('deathcam-active');
    }

    const tUS = Math.max(0, Math.floor(ticketsUS));
    const tRU = Math.max(0, Math.floor(ticketsRU));
    this._setText(this.ticketsUsEl, tUS);
    this._setText(this.ticketsRuEl, tRU);

    // Update Top Match Clock, Lead Status & Momentum Tug-of-War Bar
    const mins = Math.floor(matchTimeRemaining / 60);
    const secs = Math.floor(matchTimeRemaining % 60);
    const clockStr = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    this._setText(this.matchClockEl, clockStr);

    let usFlagsHeld = 0;
    let ruFlagsHeld = 0;
    for (let i = 0; i < this.world.flags.length; i++) {
      const owner = this.world.flags[i].owner;
      if (owner === 'US') usFlagsHeld++;
      else if (owner === 'RU') ruFlagsHeld++;
    }

    // Squad AAS Territory Bleed & Mercy Bleed Calculation for Top Conquest Bar
    const usBleedPerMin =
      ruFlagsHeld >= 5 ? 60 : ruFlagsHeld === 4 ? 15 : ruFlagsHeld === 3 && ruFlagsHeld > usFlagsHeld ? 6 : 0;
    const ruBleedPerMin =
      usFlagsHeld >= 5 ? 60 : usFlagsHeld === 4 ? 15 : usFlagsHeld === 3 && usFlagsHeld > ruFlagsHeld ? 6 : 0;

    if (this.ticketRateUsEl) {
      let rateTxt;
      let rateCol;
      if (usBleedPerMin >= 60) {
        rateTxt = `⚠️ -60/m MERCY (${usFlagsHeld}F)`;
        rateCol = '#ff3838';
      } else if (usBleedPerMin > 0) {
        rateTxt = `-${usBleedPerMin}/m BLEED (${usFlagsHeld}F)`;
        rateCol = '#ff9f43';
      } else {
        rateTxt = `HOLD ${usFlagsHeld}/5F`;
        rateCol = usFlagsHeld >= 3 ? '#2ecc71' : '#74b9ff';
      }
      this._setText(this.ticketRateUsEl, rateTxt);
      if (this.ticketRateUsEl._lastCol !== rateCol) {
        this.ticketRateUsEl._lastCol = rateCol;
        this.ticketRateUsEl.style.color = rateCol;
      }
    }
    if (this.ticketRateRuEl) {
      let rateTxt;
      let rateCol;
      if (ruBleedPerMin >= 60) {
        rateTxt = `⚠️ -60/m MERCY (${ruFlagsHeld}F)`;
        rateCol = '#ff3838';
      } else if (ruBleedPerMin > 0) {
        rateTxt = `-${ruBleedPerMin}/m BLEED (${ruFlagsHeld}F)`;
        rateCol = '#ff9f43';
      } else {
        rateTxt = `HOLD ${ruFlagsHeld}/5F`;
        rateCol = ruFlagsHeld >= 3 ? '#2ecc71' : '#ec7063';
      }
      this._setText(this.ticketRateRuEl, rateTxt);
      if (this.ticketRateRuEl._lastCol !== rateCol) {
        this.ticketRateRuEl._lastCol = rateCol;
        this.ticketRateRuEl.style.color = rateCol;
      }
    }

    const activeEraHud = (this.world && this.world.era) || 'modern';
    const usHudShort = getFactionLabel('US', activeEraHud, 'short');
    const ruHudShort = getFactionLabel('RU', activeEraHud, 'short');

    const diff = tUS - tRU;
    const bleedText =
      ruBleedPerMin >= 60
        ? ` • ⚠️ ${ruHudShort} MERCY BLEED (-60/m • 5-0 FLAGS)`
        : usBleedPerMin >= 60
        ? ` • ⚠️ ${usHudShort} MERCY BLEED (-60/m • 0-5 FLAGS)`
        : ruBleedPerMin > 0
        ? ` • ${ruHudShort} BLEEDING -${ruBleedPerMin}/m (${usFlagsHeld}-${ruFlagsHeld} FLAGS)`
        : usBleedPerMin > 0
        ? ` • ${usHudShort} BLEEDING -${usBleedPerMin}/m (${usFlagsHeld}-${ruFlagsHeld} FLAGS)`
        : ` • FLAGS ${usFlagsHeld}-${ruFlagsHeld} (NO BLEED)`;

    if (this.matchLeadTextEl) {
      let leadTxt;
      let leadCol;
      if (diff > 5) {
        leadTxt = `${usHudShort} LEADING +${diff}${bleedText}`;
        leadCol = '#70bdff';
      } else if (diff < -5) {
        leadTxt = `${ruHudShort} LEADING +${Math.abs(diff)}${bleedText}`;
        leadCol = '#ff7878';
      } else {
        leadTxt = `CONTESTED MATCH (${tUS}-${tRU})${bleedText}`;
        leadCol = '#f1c40f';
      }
      this._setText(this.matchLeadTextEl, leadTxt);
      if (this.matchLeadTextEl._lastCol !== leadCol) {
        this.matchLeadTextEl._lastCol = leadCol;
        this.matchLeadTextEl.style.color = leadCol;
      }
    }

    if (this.momentumBarUsEl) {
      const totalT = Math.max(1, tUS + tRU);
      const usPct = Math.max(8, Math.min(92, (tUS / totalT) * 100));
      this._setWidth(this.momentumBarUsEl, `${usPct.toFixed(1)}%`);
    }

    if (!this.scoreboardEl.classList.contains('hidden')) {
      this._scoreboardTimer = (this._scoreboardTimer || 0) - dt;
      if (this._scoreboardTimer <= 0) {
        this._scoreboardTimer = 0.25; // 4 Hz while [Tab] is held
        this.renderScoreboard(true);
      }
    }

    // Update 5 Flag Badges (using cached DOM lookups & dirty checks)
    let activeCaptureFlag = null;
    for (const flag of this.world.flags) {
      const badge = this.el(`flag-ui-${flag.id}`);
      const fill = this.el(`flag-fill-${flag.id}`);
      if (badge && fill) {
        const pctStr = `${Math.round(Math.abs(flag.captureProgress))}%`;
        if (fill._lastHeight !== pctStr) {
          fill._lastHeight = pctStr;
          fill.style.height = pctStr;
        }
        const col =
          flag.captureProgress > 15
            ? '#3498db'
            : flag.captureProgress < -15
            ? '#e74c3c'
            : '#7f8c8d';
        if (fill._lastBg !== col) {
          fill._lastBg = col;
          fill.style.backgroundColor = col;
          badge.style.borderColor = col;
        }
      }

      const d = Math.hypot(this.player.pos.x - flag.pos.x, this.player.pos.z - flag.pos.z);
      if (d <= flag.radius) {
        activeCaptureFlag = flag;
      }
    }

    // Check if the player is inside an Enemy Main Base Perimeter (58m radius)
    const enemyTeam = this.player.team === 'US' ? 'RU' : 'US';
    const enemyBasePos =
      enemyTeam === 'US' ? this.world.spawns.US_BASE : this.world.spawns.RU_BASE;
    const distToEnemyBase = Math.hypot(
      this.player.pos.x - enemyBasePos.x,
      this.player.pos.z - enemyBasePos.z
    );
    const enemyBaseInfo =
      this.botManager.baseState && this.botManager.baseState[enemyTeam]
        ? this.botManager.baseState[enemyTeam]
        : null;

    if (distToEnemyBase <= 58 && enemyBaseInfo) {
      if (this.captureStatusEl.classList.contains('hidden')) {
        this.captureStatusEl.classList.remove('hidden');
      }
      const enemyHqLbl =
        activeEraHud === 'medieval'
          ? getFactionLabel(enemyTeam, activeEraHud, 'hq')
          : `${getFactionLabel(enemyTeam, activeEraHud, 'short')} MAIN BASE`;
      if (enemyBaseInfo.contested) {
        this._setText(
          this.captureTitleEl,
          `⚠️ ${enemyHqLbl} CONTESTED — ALL DEFENDERS ELIMINATED (SPAWNS LOCKED!)`
        );
        this._setWidth(this.captureBarEl, '100%');
        if (this.captureBarEl._lastBg !== '#f39c12') {
          this.captureBarEl._lastBg = '#f39c12';
          this.captureBarEl.style.backgroundColor = '#f39c12';
        }
      } else {
        this._setText(
          this.captureTitleEl,
          `${enemyHqLbl} PERIMETER — ELIMINATE ${enemyBaseInfo.defenders} DEFENDERS TO LOCK SPAWNS`
        );
        const clearPct = Math.max(15, 100 - enemyBaseInfo.defenders * 18);
        this._setWidth(this.captureBarEl, `${clearPct}%`);
        if (this.captureBarEl._lastBg !== '#e74c3c') {
          this.captureBarEl._lastBg = '#e74c3c';
          this.captureBarEl.style.backgroundColor = '#e74c3c';
        }
      }
    } else if (activeCaptureFlag) {
      if (this.captureStatusEl.classList.contains('hidden')) {
        this.captureStatusEl.classList.remove('hidden');
      }
      const isFriendlyHeld = activeCaptureFlag.owner === this.player.team;
      const defStage = activeCaptureFlag.defenseStage || 0;
      const absPct = Math.round(Math.abs(activeCaptureFlag.captureProgress));
      const usInZone = activeCaptureFlag.usPresent ?? 0;
      const ruInZone = activeCaptureFlag.ruPresent ?? 0;
      const downedExcluded =
        (activeCaptureFlag.usDownedPresent || 0) + (activeCaptureFlag.ruDownedPresent || 0);
      const downedNote = downedExcluded > 0 ? ` • ${downedExcluded} DOWNED EXCLUDED` : '';
      const myCount = this.player.team === 'US' ? usInZone : ruInZone;
      const enemyCount = this.player.team === 'US' ? ruInZone : usInZone;

      let statusLabel = '';
      const garSquad =
        activeCaptureFlag.garrisonSquad && activeCaptureFlag.garrisonSquad[this.player.team]
          ? ` • 🏰 GARRISON: ${activeCaptureFlag.garrisonSquad[this.player.team]}`
          : '';
      const defDmgPct = Math.min(42, 25 + defStage * 4);
      const holdMult = activeCaptureFlag.defenderWeightMult || (1.35 + defStage * 0.075).toFixed(2);
      const ownerShort =
        activeCaptureFlag.owner === 'NEUTRAL'
          ? 'NEUTRAL'
          : getFactionLabel(activeCaptureFlag.owner, activeEraHud, 'short');
      const myShort = getFactionLabel(this.player.team, activeEraHud, 'short');
      if (enemyCount > 0 && myCount > 0) {
        statusLabel = ` • ⚔️ CONTESTED (${usHudShort} ${usInZone} vs ${ruHudShort} ${ruInZone} ACTIVE${downedNote}${garSquad} • DEFENDER BUFF: -${defDmgPct}% DMG, -30% RECOIL, ${holdMult}× HOLD)`;
      } else if (!isFriendlyHeld && activeCaptureFlag.owner !== 'NEUTRAL') {
        statusLabel = ` • 🔻 LOWERING ${ownerShort} FLAG (${absPct}% -> 0%${downedNote} • SPAWN LOCKED!)`;
      } else if (!isFriendlyHeld && activeCaptureFlag.owner === 'NEUTRAL') {
        statusLabel = ` • 🔺 RAISING ${myShort} FLAG (${absPct}% -> 100%${downedNote})`;
      } else {
        statusLabel = ` (${ownerShort} HELD ${absPct}%${downedNote}${garSquad} • 🛡️ DEFENDER ADVANTAGE: -${defDmgPct}% DMG, -30% RECOIL, +HP/ARMOR TRIAGE, ${holdMult}× HOLD • FORT ${defStage}/4 [F])`;
      }
      this._setText(this.captureTitleEl, `${activeCaptureFlag.name}${statusLabel}`);
      this._setWidth(this.captureBarEl, `${absPct}%`);
      const capCol =
        enemyCount > 0 && myCount > 0
          ? '#f39c12'
          : activeCaptureFlag.captureProgress > 5
          ? '#3498db'
          : activeCaptureFlag.captureProgress < -5
          ? '#e74c3c'
          : '#95a5a6';
      if (this.captureBarEl._lastBg !== capCol) {
        this.captureBarEl._lastBg = capCol;
        this.captureBarEl.style.backgroundColor = capCol;
      }
    } else if (!this.captureStatusEl.classList.contains('hidden')) {
      this.captureStatusEl.classList.add('hidden');
    }

    // Compass Heading (Hidden while piloting aircraft since #aircraft-cockpit-hud displays live HDG + G-load)
    const compassBarEl = this.el('compass-bar');
    const inAircraftCompass = Boolean(
      this.player.activeVehicle &&
        this.player.activeVehicle.isAircraft &&
        !this.player.activeVehicle.isSecretOmegaFlyer
    );
    if (compassBarEl) {
      if (compassBarEl.classList.contains('hidden') !== inAircraftCompass) {
        compassBarEl.classList.toggle('hidden', inAircraftCompass);
      }
      if (this.ticketEventFeedEl) {
        const feedMargin = inAircraftCompass ? '8px' : '52px';
        if (this.ticketEventFeedEl._lastMarginTop !== feedMargin) {
          this.ticketEventFeedEl._lastMarginTop = feedMargin;
          this.ticketEventFeedEl.style.marginTop = feedMargin;
        }
      }
    }
    if (!inAircraftCompass) {
      let deg = Math.round(((-this.player.yaw * 180) / Math.PI) % 360);
      if (deg < 0) deg += 360;
      const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
      const dirStr = dirs[Math.round(deg / 45) % 8];
      this._setText(this.compassHeadingEl, `${String(deg).padStart(3, '0')}° ${dirStr}`);
    }

    // Dynamic Weather Status (Battlefield 2042 inspired)
    const weatherStatus = this.world.getWeatherStatus ? this.world.getWeatherStatus() : null;
    let weatherEl = this.el('weather-status');
    if (weatherStatus) {
      if (!weatherEl) {
        weatherEl = document.createElement('div');
        weatherEl.id = 'weather-status';
        weatherEl.style.cssText = `
          position: fixed; top: 68px; left: 50%; transform: translateX(-50%);
          font-size: 13px; font-weight: 700; color: #f39c12;
          text-shadow: 0 1px 6px rgba(0,0,0,0.8);
          font-family: 'Rajdhani', sans-serif; letter-spacing: 2px;
          pointer-events: none; z-index: 200;
        `;
        document.body.appendChild(weatherEl);
        if (this._domCache) this._domCache.set('weather-status', weatherEl);
      }
      this._setText(weatherEl, weatherStatus);
      this._setDisplay(weatherEl, 'block');
    } else if (weatherEl) {
      this._setDisplay(weatherEl, 'none');
    }

    // Hitmarker decay
    if (this.hitmarkerTimer > 0) {
      this.hitmarkerTimer -= dt;
      if (this.hitmarkerTimer <= 0) {
        this.hitmarkerEl.classList.add('hidden');
      }
    }

    // Vehicle Overlay vs Infantry Scope/Crosshair
    const cur = this.player.currentWeapon ? this.player.currentWeapon() : null;
    const activeVeh = this.player.activeVehicle;
    const ammoPanelEl = this.el('ammo-panel');
    const airCockpitHudEl = this.el('aircraft-cockpit-hud');
    const cockpitFrameEl = this.el('vehicle-cockpit-frame');
    const camModePillEl = this.el('veh-cam-mode-pill');
    if (camModePillEl && !this._vehCamPillBound) {
      this._vehCamPillBound = true;
      camModePillEl.addEventListener('click', (ev) => {
        ev.stopPropagation();
        this.player?.cycleVehicleCameraMode?.();
      });
    }
    const vehOrientPanelEl = this.el('veh-orientation-panel');
    const reticleHullRingEl = this.el('reticle-hull-ring');
    const slotListEl = this.el('slot-list');
    const selWepIndEl = this.el('selected-weapon-indicator');

    // Always sync/hide the 3D-projected NOSE GUN / GUN BORE pipper on every HUD frame (including on-foot after exiting!)
    this.updateAircraftNoseBoresightPipper?.(
      activeVeh && !activeVeh.isSecretOmegaFlyer ? activeVeh : null
    );

    if (activeVeh && activeVeh.isSecretOmegaFlyer) {
      this.vehicleOverlayEl.classList.add('hidden');
      this.scopeOverlayEl.classList.add('hidden');
      if (airCockpitHudEl) airCockpitHudEl.classList.add('hidden');
      if (vehOrientPanelEl) vehOrientPanelEl.classList.add('hidden');
      if (this.vehicleVitalsRowEl) this.vehicleVitalsRowEl.classList.add('hidden');
      this.updateAircraftNoseBoresightPipper?.(null);
      this.crosshairEl.style.opacity = '1';
    } else if (activeVeh) {
      this.vehicleOverlayEl.classList.remove('hidden');
      this.scopeOverlayEl.classList.add('hidden');
      this.crosshairEl.style.opacity = '0';

      const vehTheme = activeVeh.isAircraft
        ? 'veh-theme-aircraft'
        : activeVeh.type === 'bike' || activeVeh.type === 'atv'
        ? 'veh-theme-moto'
        : activeVeh.type === 'apc'
        ? 'veh-theme-apc'
        : activeVeh.type === 'aa' || activeVeh.type === 'emplace_aa'
        ? 'veh-theme-aa'
        : activeVeh.type === 'humvee' || activeVeh.type === 'emplace_hmg'
        ? 'veh-theme-humvee'
        : activeVeh.type === 'warhorse'
        ? 'veh-theme-warhorse'
        : activeVeh.type === 'trebuchet'
        ? 'veh-theme-trebuchet'
        : activeVeh.type === 'emplace_mortar'
        ? 'veh-theme-mortar'
        : activeVeh.type === 'trex_mount' || activeVeh.type === 'raptor_mount'
        ? 'veh-theme-dino'
        : 'veh-theme-tank';

      if (this._lastVehOverlayTheme !== vehTheme) {
        this._lastVehOverlayTheme = vehTheme;
        this.vehicleOverlayEl.className = vehTheme;
      }

      // Ground Turreted Vehicles ONLY: 2D Rotating Hull vs. Turret Compass Ring (`#reticle-hull-ring`).
      // Aircraft NEVER show this 2D dotted tank ring (planes use 3D projected `⊹ NOSE` boresight & `#air-bvv-svg` dial instead)!
      const showHullRing =
        !activeVeh.isAircraft &&
        (activeVeh.type === 'tank' ||
          activeVeh.type === 'apc' ||
          activeVeh.type === 'aa' ||
          activeVeh.type === 'humvee');
      if (reticleHullRingEl) {
        let hideRing = !showHullRing;
        if (showHullRing) {
          let hullDegR = Math.round(((-(activeVeh.yaw || 0) * 180) / Math.PI) % 360);
          if (hullDegR < 0) hullDegR += 360;
          let viewDegR = Math.round(((-(this.player.yaw || 0) * 180) / Math.PI) % 360);
          if (viewDegR < 0) viewDegR += 360;
          const relHullDeg = ((hullDegR - viewDegR + 540) % 360) - 180;
          reticleHullRingEl.style.transform = `translate(-50%, -50%) rotate(${relHullDeg.toFixed(1)}deg)`;
          const chevEl = this.el('reticle-hull-chevron');
          if (chevEl) {
            this._setText(chevEl, '▲ HULL');
          }
        }
        reticleHullRingEl.classList.toggle('hidden', hideRing);
      }

      this.updateVehicleCenterReticle(activeVeh);
      this.updateAircraftNoseBoresightPipper(activeVeh);

      const vCamMode =
        this.player.vehicleCameraMode || (this.player.thirdPersonVehicle ? 'CHASE_3P' : 'COCKPIT_1P');
      if (cockpitFrameEl) {
        const showCkp = vCamMode === 'COCKPIT_1P' && activeVeh.type !== 'warhorse';
        cockpitFrameEl.classList.toggle('hidden', !showCkp);
        if (showCkp) {
          const isHeavyTank =
            !activeVeh.isAircraft &&
            (activeVeh.type === 'tank' || activeVeh.type === 'apc' || activeVeh.type === 'aa');
          const isGunshipOrbitWindow =
            activeVeh.isAircraft &&
            activeVeh.aircraftRole === 'gunship' &&
            !activeVeh.gunshipManualFlight;
          const isJetBubbleCockpit =
            activeVeh.isAircraft && !isGunshipOrbitWindow;
          cockpitFrameEl.classList.toggle('ckp-tank', isHeavyTank);
          cockpitFrameEl.classList.toggle('ckp-jet', isJetBubbleCockpit || isGunshipOrbitWindow);

          // Tilt the tank/ground-vehicle green armored visor rectangle (`#vehicle-cockpit-frame`) with
          // the hull's live terrain roll & pitch projected into the gunner's turret azimuth!
          if (!activeVeh.isAircraft) {
            const hullRoll = activeVeh._terrainRoll ?? activeVeh.roll ?? 0;
            const hullPitch = activeVeh._terrainPitch ?? activeVeh.pitch ?? 0;
            const relTurYaw = (this.player?.yaw || 0) - (activeVeh.yaw || 0);
            const effTiltRad = hullRoll * Math.cos(relTurYaw) + hullPitch * Math.sin(relTurYaw);
            const effTiltDeg = Math.max(-28, Math.min(28, (effTiltRad * 180) / Math.PI));
            cockpitFrameEl.style.transform =
              Math.abs(effTiltDeg) > 0.15
                ? `rotate(${(-effTiltDeg).toFixed(2)}deg) scale(1.16)`
                : '';
          } else if (cockpitFrameEl.style.transform) {
            cockpitFrameEl.style.transform = '';
          }

          const jetCanopySvg = this.el('jet-cockpit-canopy-svg');
          if (jetCanopySvg) {
            jetCanopySvg.classList.toggle('hidden', !isJetBubbleCockpit);
          }
          // 1P Cockpit Mouse-Aim Flight Director Ring: shows where your mouse commands the nose to pull
          // while the physical cockpit canopy & HUD turn smoothly 1:1 with the airplane body!
          let dirRingEl = this.el('ckp-mouse-director-ring');
          if (isJetBubbleCockpit && !dirRingEl) {
            dirRingEl = document.createElement('div');
            dirRingEl.id = 'ckp-mouse-director-ring';
            dirRingEl.style.cssText =
              'position:fixed;top:50%;left:50%;width:28px;height:28px;border:2px dashed rgba(0,255,170,0.82);border-radius:50%;transform:translate(-50%,-50%);pointer-events:none;z-index:18;box-shadow:0 0 8px rgba(0,255,170,0.3);display:flex;align-items:center;justify-content:center;font-size:9px;color:#00ffaa;font-weight:900;';
            dirRingEl.textContent = '•';
            cockpitFrameEl.appendChild(dirRingEl);
            if (this._domCache) this._domCache.set('ckp-mouse-director-ring', dirRingEl);
          }
          if (dirRingEl) {
            const showAirCursor1P = isJetBubbleCockpit && Boolean(this.getShowAircraftMouseCursor?.());
            dirRingEl.style.display = showAirCursor1P ? 'flex' : 'none';
            if (showAirCursor1P) {
              let dyaw = (this.player.yaw || 0) - (activeVeh.yaw || 0);
              while (dyaw > Math.PI) dyaw -= Math.PI * 2;
              while (dyaw < -Math.PI) dyaw += Math.PI * 2;
              let dpitch = (this.player.pitch || 0) - (activeVeh.pitch || 0);
              while (dpitch > Math.PI) dpitch -= Math.PI * 2;
              while (dpitch < -Math.PI) dpitch += Math.PI * 2;
              const cosR = Math.cos(-(activeVeh.roll || 0));
              const sinR = Math.sin(-(activeVeh.roll || 0));
              const rawX = -dyaw * 420;
              const rawY = -dpitch * 420;
              const scrX = Math.max(-280, Math.min(280, rawX * cosR - rawY * sinR));
              const scrY = Math.max(-190, Math.min(190, rawX * sinR + rawY * cosR));
              dirRingEl.style.transform = `translate(calc(-50% + ${scrX.toFixed(1)}px), calc(-50% + ${scrY.toFixed(1)}px))`;
              dirRingEl.style.opacity = Math.hypot(scrX, scrY) < 6 ? '0.28' : '0.9';
            }
          }
          const leftWinSightEl = this.el('ac130-left-window-sight');
          if (leftWinSightEl) {
            leftWinSightEl.classList.toggle('hidden', !isGunshipOrbitWindow);
            if (isGunshipOrbitWindow) {
              const useEotech = Boolean(activeVeh.ac130HasEotechSight);
              this.el('ac130-sideways-hud-svg')?.classList.toggle('hidden', useEotech);
              this.el('ac130-eotech-sight-svg')?.classList.toggle('hidden', !useEotech);
              const bDeg = Math.round(((activeVeh.roll || 0) * 180) / Math.PI);
              const sideHudTel = this.el('ac130-side-hud-telemetry');
              const eoTel = this.el('ac130-eotech-telemetry');
              const telStr = activeVeh.ac130HasCoupledAutopilot
                ? `COUPLED ORBIT (${activeVeh.orbitAnchorLabel || 'FOB'}) • BANK ${bDeg}° L • [R] TRANSIT`
                : `MANUAL PYLON • BANK ${bDeg}° L ([A/D] BANK) • [R] TRANSIT`;
              if (sideHudTel) this._setText(sideHudTel, telStr);
              if (eoTel) this._setText(eoTel, telStr);
            }
          }

          const ckpTagEl = this.el('ckp-mode-tag');
          if (ckpTagEl) {
            this._setText(
              ckpTagEl,
              isGunshipOrbitWindow
                ? activeVeh.ac130HasEotechSight
                  ? `🎯 PILOT LEFT-WINDOW AFSOC EOTECH EXPS3 • ${activeVeh.ac130EraLabel || 'AC-130'} • [R] TRANSIT/ORBIT • [C] CAM`
                  : `🪟 PILOT SIDEWAYS LEFT-WINDOW PYLON HUD • ${activeVeh.ac130EraLabel || '1968 AC-130A'} • [R] TRANSIT/ORBIT • [C] CAM`
                : activeVeh.isAircraft
                ? `🛩️ 1P BUBBLE COCKPIT & HUD • ${activeVeh.name.split(' (')[0]} • [C] SWITCH CAM`
                : isHeavyTank
                ? `🛡️ 1P COMMANDER VISION BLOCK • ${activeVeh.name.split(' (')[0]} • [C] SWITCH CAM`
                : activeVeh.type === 'bike' || activeVeh.type === 'atv'
                ? `🏍️ 1P RIDER HELMET VISOR • [C] SWITCH CAM`
                : `🚙 1P DRIVER CABIN WINDSHIELD • [C] SWITCH CAM`
            );
          }
        }
      }
      const ac130FcoEl = this.el('ac130-fco-overlay');
      if (ac130FcoEl) {
        const showFco =
          activeVeh.isAircraft &&
          activeVeh.aircraftRole === 'gunship' &&
          !activeVeh.gunshipManualFlight &&
          vCamMode === 'OPTIC_NOSE';
        ac130FcoEl.classList.toggle('hidden', !showFco);
        if (showFco) {
          const portCenterYaw = (activeVeh.yaw || 0) + Math.PI * 0.5;
          let pOff = (this.player.yaw || 0) - portCenterYaw;
          while (pOff > Math.PI) pOff -= Math.PI * 2;
          while (pOff < -Math.PI) pOff += Math.PI * 2;
          const pDeg = Math.round((-pOff * 180) / Math.PI);
          const maxArcDeg = Math.max(9, Math.round(((activeVeh.ac130MaxMountArc || 0.62) * 180) / Math.PI));
          const pipPct = Math.max(4, Math.min(96, 50 + (pDeg / maxArcDeg) * 46));
          const pipEl = this.el('ac130-fco-gimbal-pip');
          const lblEl = this.el('ac130-fco-gimbal-lbl');
          if (pipEl) pipEl.style.left = `${pipPct.toFixed(1)}%`;
          if (lblEl) {
            const elevDeg = Math.round(((this.player.pitch || 0) * 180) / Math.PI);
            this._setText(
              lblEl,
              `TRAINABLE GUN MOUNT (±${maxArcDeg}°): ${pDeg >= 0 ? `+${pDeg}° AFT` : `${pDeg}° FWD`} • ELEV ${elevDeg}° • [RMB] ZOOM`
            );
          }
        }
      }
      if (camModePillEl) {
        const camShort =
          vCamMode === 'COCKPIT_1P'
            ? activeVeh.aircraftRole === 'gunship' && !activeVeh.gunshipManualFlight
              ? 'BAY 1P'
              : '1P CKP'
            : vCamMode === 'OPTIC_NOSE'
            ? activeVeh.aircraftRole === 'gunship'
              ? 'FCO POD'
              : 'OPTIC'
            : '3P CAM';
        this._setText(camModePillEl, `🎥 ${camShort} [C]`);
      }
      const sensorPillEl = this.el('veh-sensor-mode-pill');
      if (sensorPillEl) {
        if (!this._vehSensorPillBound) {
          this._vehSensorPillBound = true;
          sensorPillEl.addEventListener('click', (ev) => {
            ev.stopPropagation();
            window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyN' }));
          });
        }
        const sMode = this.player.nvgActive ? this.player.sensorMode || 'NVG' : 'OFF';
        const sLabel =
          sMode === 'WHOT'
            ? '🌡️ WHOT [N]'
            : sMode === 'BHOT'
            ? '🌡️ BHOT [N]'
            : sMode === 'NVG'
            ? '🥽 NVG [N]'
            : '☀️ TV [N]';
        this._setText(sensorPillEl, sLabel);
      }
      const avoidPillEl = this.el('veh-avoid-mode-pill');
      if (avoidPillEl) {
        if (!this._vehAvoidPillBound) {
          this._vehAvoidPillBound = true;
          avoidPillEl.addEventListener('click', (ev) => {
            ev.stopPropagation();
            if (typeof this.player?.toggleAircraftCollisionAvoidance === 'function') {
              this.player.toggleAircraftCollisionAvoidance();
            } else {
              window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyG' }));
            }
          });
        }
        const avoidAuto = this.player ? this.player.aircraftCollisionAvoidance !== false : true;
        avoidPillEl.classList.toggle('avoid-off', !avoidAuto);
        this._setText(avoidPillEl, avoidAuto ? '🛡️ AUTO [G]' : '💥 CRASH [G]');
      }

      const isHorseMount = activeVeh.type === 'warhorse';
      const gunTagsEl = this.ammoPanelEl ? this.ammoPanelEl.querySelector('.tactical-gun-tags') : null;
      if (gunTagsEl) gunTagsEl.style.display = isHorseMount ? '' : 'none';

      const isAirPassengerRide = Boolean(
        activeVeh.isAircraft &&
          activeVeh.rideTask &&
          activeVeh.rideTask.active &&
          activeVeh.rideTask.phase !== 'RTB_DEPART'
      );
      if (activeVeh.isAircraft) {
        if (ammoPanelEl) ammoPanelEl.classList.add('hidden');
        if (vehOrientPanelEl) vehOrientPanelEl.classList.add('hidden');
        if (slotListEl) slotListEl.classList.add('hidden');
        if (selWepIndEl) selWepIndEl.classList.add('hidden');
        if (isAirPassengerRide) {
          if (airCockpitHudEl) airCockpitHudEl.classList.add('hidden');
        } else {
          if (airCockpitHudEl) airCockpitHudEl.classList.remove('hidden');
          this.updateAircraftCockpitHud(activeVeh, dt);
        }
      } else if (isHorseMount) {
        // Mounted Warhorse Archer: Clean Archery & Mount HUD (NO Tank Turret/FCS Orientation Box!)
        if (ammoPanelEl) ammoPanelEl.classList.remove('hidden');
        if (vehOrientPanelEl) vehOrientPanelEl.classList.add('hidden');
        if (slotListEl) slotListEl.classList.remove('hidden');
        if (selWepIndEl) selWepIndEl.classList.remove('hidden');
        if (airCockpitHudEl) airCockpitHudEl.classList.add('hidden');
      } else {
        if (ammoPanelEl) ammoPanelEl.classList.remove('hidden');
        if (vehOrientPanelEl) vehOrientPanelEl.classList.remove('hidden');
        if (slotListEl) slotListEl.classList.add('hidden');
        if (selWepIndEl) selWepIndEl.classList.remove('hidden');
        if (airCockpitHudEl) airCockpitHudEl.classList.add('hidden');
        this.vehNameLabel.textContent = activeVeh.name;
        const hpPrefix =
          activeVeh.type === 'warhorse'
            ? 'MOUNT HP'
            : activeVeh.type === 'trex_mount' || activeVeh.type === 'raptor_mount'
            ? 'PREDATOR HP'
            : activeVeh.type === 'trebuchet'
            ? 'SIEGE ENGINE HP'
            : activeVeh.type === 'bike' || activeVeh.type === 'atv'
            ? 'CHASSIS HP'
            : 'VEHICLE HP';
        this.vehHpLabel.textContent =
          activeVeh.type === 'tank' || activeVeh.type === 'apc'
            ? `HULL INTEGRITY: ${Math.round(
                activeVeh.hullIntegrityPct ?? (activeVeh.hp / Math.max(1, activeVeh.maxHp)) * 100
              )}% (${Math.ceil(activeVeh.hp)}/${activeVeh.maxHp} HP${
                activeVeh.maxEraBlocks ? ` • ERA ${activeVeh.eraBlocksIntact ?? activeVeh.maxEraBlocks}/${activeVeh.maxEraBlocks}` : ''
              })`
            : `${hpPrefix}: ${Math.ceil(activeVeh.hp)} / ${activeVeh.maxHp}`;
        if (this.vehSpeedLabelEl) {
          const curKmh = Math.round(Math.abs(activeVeh.forwardSpeed || 0) * 3.6);
          const maxKmh = Math.round((activeVeh.speed || 0) * 3.6);
          this.vehSpeedLabelEl.textContent =
            activeVeh.type === 'trebuchet' || activeVeh.isStaticEmplacement
              ? `RANGE: ${Math.round(this.player?.mortarRangeM || 200)}M (MAX 0 KM/H)`
              : `SPEED: ${curKmh} KM/H (MAX ${maxKmh} KM/H)`;
        }
        this.updateVehicleOrientationHud(activeVeh);
      }
      if (activeVeh.isAircraft && activeVeh.isShotDown) {
        this.interactPromptEl.textContent =
          '🚨 MAYDAY! AIRFRAME SHOT DOWN — PRESS [E] TO EJECT SEAT BEFORE GROUND CRASH!';
        this.interactPromptEl.classList.remove('hidden');
      } else if (activeVeh.isAircraft && activeVeh.isStalling) {
        this.interactPromptEl.textContent =
          '⚠️ AERODYNAMIC STALL (LOW AIRSPEED) — HOLD [W] THROTTLE UP & LOWER NOSE TO RECOVER!';
        this.interactPromptEl.classList.remove('hidden');
      } else {
        this.interactPromptEl.classList.add('hidden');
      }
    } else if (!this.player.downed) {
      this._lastVehOverlayTheme = null;
      this.vehicleOverlayEl.className = 'hidden';
      if (cockpitFrameEl) {
        cockpitFrameEl.classList.add('hidden');
        cockpitFrameEl.style.transform = '';
      }
      const ac130FcoOff = this.el('ac130-fco-overlay');
      if (ac130FcoOff) ac130FcoOff.classList.add('hidden');
      const gunTagsEl = this.ammoPanelEl ? this.ammoPanelEl.querySelector('.tactical-gun-tags') : null;
      if (gunTagsEl) gunTagsEl.style.display = '';
      if (ammoPanelEl) ammoPanelEl.classList.remove('hidden');
      if (slotListEl) slotListEl.classList.remove('hidden');
      if (selWepIndEl) selWepIndEl.classList.remove('hidden');
      if (airCockpitHudEl) airCockpitHudEl.classList.add('hidden');
      const opticType = this.player.getActiveOpticType();
      const inAdsOptic = Boolean(opticType && this.player.adsAmount > 0.45);

      if (inAdsOptic && this.opticFrameEl) {
        this.scopeOverlayEl.classList.remove('hidden');
        const curWepDef = cur && cur.def ? cur.def : null;
        const zLevels = Array.isArray(curWepDef?.zoomLevels) ? curWepDef.zoomLevels : null;
        const zIdx = Math.min(
          zLevels ? zLevels.length - 1 : 0,
          Math.max(0, this.player.opticZoomIndex || 0)
        );
        const activeZoom =
          this.player.useCantedSight
            ? '1.0X'
            : zLevels && zLevels[zIdx]
            ? `${zLevels[zIdx]}X`
            : null;
        const isBlackout =
          !this.player.useCantedSight &&
          (opticType === 'sniper8x' ||
            opticType === 'sniper12x' ||
            opticType === 'raptor13x' ||
            opticType === 'sniper16x' ||
            opticType === 'sniper27x' ||
            opticType === 'sniper40x' ||
            opticType === 'sniperFlir' ||
            opticType === 'binos' ||
            opticType === 'lpvo36' ||
            opticType === 'flir' ||
            ((opticType === 'elcan4x' || opticType === 'valday6x' || opticType === 'holo3x') &&
              zIdx > 0));
        this.scopeOverlayEl.classList.toggle('full-blackout', isBlackout);
        this.scopeOverlayEl.classList.toggle('reflex-vignette', !isBlackout);

        // CoD4 / MW2019 physical scope-tube recoil kick, 3D rail-bolted reflex & parallax-stabilized center dot (ALL maps)
        const cqbVibActive = Boolean(!isBlackout);
        const isCqb3dReflex = Boolean(
          cqbVibActive &&
            !this.player.useCantedSight &&
            (opticType === 'reddot' ||
              opticType === 'holo' ||
              opticType === 'uh1' ||
              opticType === 'kobra' ||
              opticType === 'okp7' ||
              opticType === 'rmr')
        );
        this.opticFrameEl.className = isCqb3dReflex ? `optic-${opticType} cqb-3d-reflex` : `optic-${opticType}`;

        const cqbZoomSpring = cqbVibActive ? (this.player._cqbOpticZoom || 0) : 0;
        const cqbVibAmp = cqbVibActive ? (this.player._cqbVibAmp || 0) : 0;
        const cqbVibPhase = this.player._cqbVibPhase || 0;
        const vibPxX = cqbVibAmp > 0 ? Math.sin(cqbVibPhase) * cqbVibAmp * 4.2 : 0;
        const vibPxY = cqbVibAmp > 0 ? Math.cos(cqbVibPhase * 1.37) * cqbVibAmp * 3.4 : 0;
        const vibRotDeg = cqbVibActive
          ? ((this.player._cqbGunRoll || 0) * 180) / Math.PI * 1.35 + Math.sin(cqbVibPhase * 0.85) * cqbVibAmp * 1.15
          : 0;

        const recKickPxY = -Math.min(26, ((this.player.recoilVisualPitch || 0) * 260 + (this.player.recoilKickZ || 0) * 110));
        const recKickPxX = THREE.MathUtils.clamp((this.player.recoilOffsetYaw || 0) * 420, -18, 18);
        const swayPxX = THREE.MathUtils.clamp((this.player.scopeSwayYaw || 0) * 1150, -14, 14);
        const swayPxY = THREE.MathUtils.clamp(-(this.player.scopeSwayPitch || 0) * 1150, -14, 14);
        const recScale = isCqb3dReflex
          ? 1.0
          : cqbVibActive
          ? THREE.MathUtils.clamp(1.0 + cqbZoomSpring + Math.sin(cqbVibPhase * 1.15) * cqbVibAmp * 0.018, 0.94, 1.22)
          : 1.0 + Math.min(0.055, (this.player.recoilKickZ || 0) * 0.45);
        const recRotDeg = isCqb3dReflex
          ? THREE.MathUtils.clamp(vibRotDeg * 0.22, -1.6, 1.6)
          : THREE.MathUtils.clamp(
              ((this.player.recoilScopeRoll || 0) * 180) / Math.PI * 0.85 + vibRotDeg,
              cqbVibActive ? -5.2 : -3.2,
              cqbVibActive ? 5.2 : 3.2
            );
        const totalTx = isCqb3dReflex ? (recKickPxX + vibPxX) * 0.22 : recKickPxX + swayPxX + vibPxX;
        const totalTy = isCqb3dReflex ? (recKickPxY + vibPxY) * 0.22 : recKickPxY + swayPxY + vibPxY;
        const tx = totalTx.toFixed(1);
        const ty = totalTy.toFixed(1);
        const scTransform = `translate3d(${tx}px, ${ty}px, 0) scale(${recScale.toFixed(4)}) rotate(${recRotDeg.toFixed(2)}deg)`;
        if (this._lastOpticTransform !== scTransform) {
          this._lastOpticTransform = scTransform;
          this.opticFrameEl.style.transform = scTransform;
        }
        // CoD Parallax Reticle Trick (CQB non-3D magnified optics): stabilize reticle inside vibrating 2D frame
        if (!this._opticReticleEls && this.opticFrameEl.querySelectorAll) {
          this._opticReticleEls = Array.from(this.opticFrameEl.querySelectorAll('.reticle'));
        }
        if (this._opticReticleEls && this._opticReticleEls.length > 0) {
          const retTransform =
            cqbVibActive && !isCqb3dReflex
              ? `translate3d(${(-totalTx * 0.62).toFixed(1)}px, ${(-totalTy * 0.62).toFixed(1)}px, 0) scale(${(1 / Math.max(0.88, 1 + (recScale - 1) * 0.78)).toFixed(4)})`
              : '';
          if (this._lastReticleTransform !== retTransform) {
            this._lastReticleTransform = retTransform;
            for (let ri = 0; ri < this._opticReticleEls.length; ri++) {
              this._opticReticleEls[ri].style.transform = retTransform;
            }
          }
        }

        const zHint = zLevels && zLevels.length > 1 ? ` [SCROLL/V: ${activeZoom}]` : '';
        const polStr = this.player.scopeThermalPolarity === 'BHOT' ? 'BHOT' : 'WHOT';
        const breathSec = Math.max(0, this.player.breathStamina ?? 4.5).toFixed(1);
        const liveRngM = this.player._liveScopeRangeM || 0;
        const liveMil = this.player._liveScopeHoldMil || 0;
        const rangeMilTag =
          isBlackout && liveRngM > 0
            ? Math.abs(liveMil) < 0.12
              ? ` • ${liveRngM}m ZEROED`
              : ` • ${liveRngM}m (${liveMil > 0 ? '+' : ''}${liveMil.toFixed(1)} MIL)`
            : '';
        const breathHint = this.player.isHoldingBreath
          ? ` • 🎯 STEADY (${breathSec}s)${rangeMilTag}`
          : isBlackout
          ? `${rangeMilTag} • [SHIFT] BREATH`
          : '';
        const opticLabels = {
          rmr: 'TRIJICON RMR TYPE 2 • 1.0X MICRO DOT',
          reddot: this.player.useCantedSight
            ? 'CANTED 45° AIMPOINT • 1.0X RED DOT'
            : 'AIMPOINT MICRO T-2 • 1.0X RED DOT',
          kobra: 'KOBRA EKP-8-18 • 1.0X REFLEX',
          okp7: 'OKP-7 DOVETAIL • 1.0X GREEN CHEVRON',
          holo: 'EOTECH EXPS3 • 1.0X HOLOGRAPHIC',
          uh1: 'VORTEX AMG UH-1 GEN II • 1.0X HOLO',
          prism2x: `PRIMARY ARMS GLX • 2.0X PRISM (ZERO ${this.player.zeroDistance}M)`,
          holo3x: `EOTECH HHS-II + G33 • ${activeZoom || '3.0X'}${zHint}`,
          acog: `TRIJICON ACOG • 3.4X (ZERO ${this.player.zeroDistance}M)`,
          elcan4x: `ELCAN SPECTER DR • ${activeZoom || '4.0X'}${zHint}`,
          valday6x: `VALDAY PS-320 • ${activeZoom || '6.0X'} LPVO${zHint}${breathHint}`,
          lpvo36: `EOTECH VUDU • ${activeZoom || '3.0X-6.0X'} DUAL-ZOOM${zHint}${breathHint}`,
          flir: `FLIR RS-32 ${polStr} THERMAL • ${activeZoom || '2.5X'}${zHint} • [N] POLARITY${breathHint}`,
          sniperFlir: `AN/PAS-13G ${polStr} THERMAL SNIPER • ${activeZoom || '6.0X'}${zHint} • [N] POLARITY${breathHint}`,
          sniper8x: `RAZOR HD • 8.0X MIL-DOT (ZERO ${this.player.zeroDistance}M)${breathHint} • [F] LRF ZERO`,
          sniper12x: `NIGHTFORCE ATACR • ${activeZoom || '12.0X'} BALLISTIC${zHint}${breathHint} • [F] LRF ZERO`,
          raptor13x: `RAPTOR-FVM40 • 13.0X SMART-LRF BALLISTIC PIPPER${breathHint} • [F] ◆1688 LASER PAINT`,
          sniper16x: `LEUPOLD MARK 5HD • ${activeZoom || '16.0X'} TREMOR3${zHint}${breathHint} • [F] LRF ZERO`,
          sniper27x: `HENSOLDT ZF ELR • ${activeZoom || '27.0X'} HORUS${zHint}${breathHint} • [F] LRF ZERO`,
          sniper40x: `MARCH GENESIS ELR • ${activeZoom || '20.0X'} LASER DROP PIPPER${zHint}${breathHint} • [F] LRF ZERO`,
          binos: `AN/PEQ-1 SOFLAM 4X–64X PANORAMIC BINOS • ${activeZoom || '4.0X'}${zHint} • [LMB] ◆1688 LASER PAINT & [J] LASER GBU`,
          rpgSight: 'PGO-7V • ROCKET OPTICAL GRID'
        };
        if (this.opticLabelEl) {
          this._setText(this.opticLabelEl, opticLabels[opticType] || 'OPTIC SIGHT');
        }
        const lrfEl = this.el('scope-lrf-readout');
        const pipperEl = this.el('scope-ballistic-pipper');
        const pipperTagEl = this.el('scope-ballistic-pipper-tag');
        const dropStemEl = this.el('scope-ballistic-drop-stem');
        const showPipper = Boolean(
          !this.player.useCantedSight &&
            (opticType === 'sniper40x' ||
              opticType === 'raptor13x' ||
              curWepDef?.hasSmartPipper ||
              curWepDef?.hasRaptarLrf)
        );
        const showLiveLrf =
          !this.player.useCantedSight &&
          (showPipper ||
            opticType === 'binos' ||
            opticType === 'sniper8x' ||
            opticType === 'sniper12x' ||
            opticType === 'sniper16x' ||
            opticType === 'sniper27x' ||
            opticType === 'sniperFlir' ||
            opticType === 'valday6x' ||
            opticType === 'lpvo36');
        if (lrfEl) {
          if (showLiveLrf && typeof this.player.sampleLaserRangefinder === 'function') {
            this._lrfSampleAccum = (this._lrfSampleAccum || 0) + (dt || 0.016);
            // Sample every frame when smart laser drop dot is active so 20x–40x aiming has zero lag!
            if (!this._cachedScopeLrf || showPipper || this._lrfSampleAccum >= 0.08) {
              this._lrfSampleAccum = 0;
              this._cachedScopeLrf = this.player.sampleLaserRangefinder(4500);
            }
            const lrf = this._cachedScopeLrf;
            if (lrf) {
              lrfEl.classList.remove('hidden');
              lrfEl.classList.toggle('enemy-lock', Boolean(lrf.isEnemy));
              const holdSign = lrf.solution.holdoverM >= 0 ? '+' : '';
              const leadTxt =
                lrf.targetSpeedMps >= 1.6 ? ` • LEAD ${lrf.solution.leadMeters.toFixed(1)}M` : '';
              const actKey = opticType === 'binos' ? 'LMB' : 'F';
              const activeDesig = this.world?.activeLaserDesignations?.[this.player.team || 'US'];
              const desigTxt =
                activeDesig && activeDesig.timer > 0
                  ? ` • ◆1688 ACTIVE (${Math.ceil(activeDesig.timer)}S — [J] STRIKE)`
                  : '';
              this._setText(
                lrfEl,
                `📡 LRF ${Math.round(lrf.distM)}M (${lrf.targetLabel}) • DROP ${lrf.solution.rawGravityDropM.toFixed(
                  2
                )}M (HOLD ${holdSign}${lrf.solution.holdoverM.toFixed(2)}M)${leadTxt} • [${actKey}] ZERO ${
                  lrf.solution.recommendedZeroM
                }M${desigTxt}`
              );
              if (pipperEl) {
                pipperEl.classList.toggle('hidden', !showPipper);
                if (dropStemEl) dropStemEl.classList.toggle('hidden', !showPipper);
                if (showPipper) {
                  // Exact perspective lens projection:
                  // Screen half-height (50vh) corresponds to tan(fovRad / 2); sniper lens height is 58vh (56vh on sniperFlir, 48vh on LPVO).
                  // Placing `#scope-ballistic-pipper` directly on an enemy's head at 1,500m (with 800m or any zero) lands a dead-on headshot!
                  const fovRad = ((this.player.camera?.fov || 10) * Math.PI) / 180;
                  const halfFovTan = Math.tan(Math.max(0.006, fovRad * 0.5));
                  const dropTan =
                    typeof lrf.solution.dropTan === 'number'
                      ? lrf.solution.dropTan
                      : lrf.solution.holdoverM / Math.max(10, lrf.distM);
                  const lensHeightVh =
                    opticType === 'sniperFlir'
                      ? 56
                      : opticType === 'valday6x' || opticType === 'lpvo36'
                      ? 48
                      : 58;
                  const rawPctOffset = (50 / lensHeightVh) * (dropTan / halfFovTan);
                  const pctOffset = THREE.MathUtils.clamp(rawPctOffset, -46, 46);
                  pipperEl.style.top = `${(50 + pctOffset).toFixed(2)}%`;
                  if (dropStemEl) {
                    if (pctOffset >= 0) {
                      dropStemEl.style.top = '50%';
                      dropStemEl.style.height = `${pctOffset.toFixed(2)}%`;
                    } else {
                      dropStemEl.style.top = `${(50 + pctOffset).toFixed(2)}%`;
                      dropStemEl.style.height = `${(-pctOffset).toFixed(2)}%`;
                    }
                  }
                  if (pipperTagEl) {
                    const arrow = lrf.solution.holdoverM >= 0.04 ? '▼' : lrf.solution.holdoverM <= -0.04 ? '▲' : '●';
                    const clampedWarn = Math.abs(rawPctOffset) > 46 ? ' [PRESS F ZERO]' : '';
                    this._setText(
                      pipperTagEl,
                      `${Math.round(lrf.distM)}M ${arrow}${Math.abs(lrf.solution.holdoverM).toFixed(1)}M${clampedWarn}`
                    );
                  }
                }
              }
            }
          } else {
            if (!lrfEl.classList.contains('hidden')) lrfEl.classList.add('hidden');
            if (pipperEl && !pipperEl.classList.contains('hidden')) pipperEl.classList.add('hidden');
            if (dropStemEl && !dropStemEl.classList.contains('hidden')) dropStemEl.classList.add('hidden');
          }
        }
        if (opticType === 'flir' || opticType === 'sniperFlir') {
          this.renderFlirThermalLens?.(opticType);
        }
        this.opticFrameEl.style.transform = `scale(${1 + this.player.recoilKickZ * 0.28})`;
      } else {
        this.scopeOverlayEl.classList.add('hidden');
      }

      const activeWepDef = cur && cur.def ? cur.def : null;
      const isFootBowOrXbow = Boolean(
        activeWepDef && (activeWepDef.isBow || activeWepDef.isCrossbow)
      );
      if (isFootBowOrXbow && this.player.adsAmount > 0.35) {
        // Show dedicated Medieval Bow / Crossbow Arbor Sight when aiming (ADS) on foot!
        this.vehicleOverlayEl.className = 'veh-theme-warhorse';
        if (vehOrientPanelEl) vehOrientPanelEl.classList.add('hidden');
        if (reticleHullRingEl) reticleHullRingEl.classList.add('hidden');
        this.updateVehicleCenterReticle({
          type: 'warhorse',
          isFootArcherySight: true,
          isCrossbowSight: Boolean(activeWepDef.isCrossbow)
        });
        this.crosshairEl.style.opacity = '0';
      } else {
        const keepCrosshairInAds = Boolean(
          !inAdsOptic &&
            activeWepDef &&
            (activeWepDef.isBow ||
              activeWepDef.isCrossbow ||
              activeWepDef.isThrowingBlade ||
              activeWepDef.isVenomSpit ||
              activeWepDef.type === 'melee_sword')
        );
        this.crosshairEl.style.opacity =
          this.player.adsAmount > 0.45 && !keepCrosshairInAds ? '0' : '1';
        this.crosshairEl.style.transform =
          keepCrosshairInAds && this.player.adsAmount > 0.2
            ? `translate(-50%, -50%) scale(${(1 - this.player.adsAmount * 0.34).toFixed(2)})`
            : '';
      }

      // Rotate ONLY nearby visible building keys smoothly at 60Hz
      if (this.world && Array.isArray(this.world.buildingKeys)) {
        for (let i = 0; i < this.world.buildingKeys.length; i++) {
          const kObj = this.world.buildingKeys[i];
          if (!kObj.collected && kObj.mesh && kObj.mesh.visible) {
            kObj.mesh.rotation.y += dt * 1.8;
          }
        }
      }

      // Throttle #interact-prompt proximity scan to ~10 Hz (0.10s) instead of scanning all vehicles, bots, crates & loot at 60 Hz
      this._interactScanTimer = (this._interactScanTimer || 0) - dt;
      if (this._interactScanTimer <= 0) {
        this._interactScanTimer = 0.10;
        const downedMate = this.botManager.findNearestDownedFriendly(
          this.player.pos,
          this.player.team,
          4.5
        );
        const injuredMate =
          typeof this.player.findNearestInjuredFriendly === 'function'
            ? this.player.findNearestInjuredFriendly(4.5)
            : null;
        const nearFriendlyMedic =
          (this.player.hp < 100 || this.player.bleeding) &&
          typeof this.player.findNearestFriendlyMedic === 'function'
            ? this.player.findNearestFriendlyMedic(6.5)
            : null;
        const nearVeh = this.vehicleManager.findNearestEnterable(
          this.player.pos,
          6.5,
          this.player.team
        );
        let nearCrate = false;
        for (const crate of this.world.ammoCrates) {
          if (crate.pos.distanceTo(this.player.pos) <= 4.5) {
            nearCrate = true;
            break;
          }
        }
        const nearEnemyLoot =
          typeof this.player.findNearestEnemyLoot === 'function'
            ? this.player.findNearestEnemyLoot(4.8)
            : null;
        const nearBuildingKey =
          typeof this.player.findNearestBuildingKey === 'function'
            ? this.player.findNearestBuildingKey(5.2)
            : null;
        const nearFlag =
          typeof this.player.findNearbyFlag === 'function'
            ? this.player.findNearbyFlag(18)
            : activeCaptureFlag;
        const damagedBld =
          typeof this.world.findNearestDamagedBuilding === 'function'
            ? this.world.findNearestDamagedBuilding(this.player.pos, 14.0)
            : null;
        const bpName =
          typeof this.player.getBlueprintName === 'function'
            ? this.player.getBlueprintName()
            : 'CHEST WALL';

        const maxDressings =
          this.player.maxBandages || (this.player.role === 'medic' ? 9 : 2);
        let promptTxt = null;
        if (this.player.parachuting) {
          promptTxt =
            '🪂 PARACHUTE ACTIVE — STEER [WASD] • PRESS [C] OR [X] TO CUT PARACHUTE (FAST DROP)';
        } else if (this.player.parachuteCut && !this.player.grounded) {
          promptTxt =
            '⚡ PARACHUTE CUT (FREEFALL) — PRESS [SPACE] BEFORE GROUND IMPACT TO PULL RESERVE CHUTE!';
        } else if (this.player.draggedBot) {
          promptTxt =
            (this.player.bandages || 0) > 0
              ? `DRAGGING ${this.player.draggedBot.name} TO COVER • HOLD [F] TO REVIVE (-1 DRESSING • ${this.player.bandages}/${maxDressings}) • [E] DROP`
              : `DRAGGING ${this.player.draggedBot.name} • ⚠️ 0/${maxDressings} DRESSINGS LEFT (RESUPPLY AT STASH TO REVIVE!) • [E] DROP`;
        } else if (downedMate) {
          promptTxt =
            (this.player.bandages || 0) > 0
              ? `🩹 HOLD [F] TO REVIVE ${downedMate.name} (-1 DRESSING • ${this.player.bandages}/${maxDressings} LEFT) • PRESS [E] TO DRAG TO COVER`
              : `⚠️ 0/${maxDressings} FIELD DRESSINGS LEFT — RESUPPLY AT AMMO STASH [7] TO REVIVE ${downedMate.name} • [E] DRAG`;
        } else if (nearVeh) {
          const isModernEra = (this.world?.era || 'modern') === 'modern';
          const strictDoc = this.player.squadDoctrineEnabled !== false;
          const isRidePickup = Boolean(nearVeh.rideTask && nearVeh.rideTask.active);
          const needsPilot = Boolean(
            nearVeh.isAircraft &&
              nearVeh.aircraftRole !== 'heli_transport' &&
              !isRidePickup &&
              isModernEra &&
              strictDoc &&
              this.player.role !== 'pilot'
          );
          const needsArmor = Boolean(
            !nearVeh.isAircraft &&
              !isRidePickup &&
              (nearVeh.type === 'tank' || nearVeh.type === 'apc' || nearVeh.type === 'aa') &&
              isModernEra &&
              strictDoc &&
              this.player.role !== 'armor'
          );
          const rideKeyLbl = isMacPlatform() ? '⌥+R' : 'ALT+R';
          const vehPrompt = isRidePickup
            ? nearVeh.rideTask.destPending || !nearVeh.rideTask.destPos
              ? `🚁 PRESS [E] TO BOARD RIDE (${nearVeh.name.split(' (')[0]}) • PRESS [${rideKeyLbl}] TO SET DROP-OFF`
              : `🚁 PRESS [E] TO BOARD RIDE (${nearVeh.name.split(' (')[0]}) → ${
                  nearVeh.rideTask.destLabel || 'LZ'
                }`
            : needsPilot
            ? `🔒 ${nearVeh.name} — REQUIRES [COMBAT PILOT] LICENSE! (SWITCH AT BASE/FOB [L] OR TOGGLE DOCTRINE OFF)`
            : needsArmor
            ? `🔒 ${nearVeh.name} — REQUIRES [ARMOR CREWMAN] LICENSE! (SWITCH AT BASE/FOB [L] OR TOGGLE DOCTRINE OFF)`
            : nearVeh.npcDriver
            ? `PRESS [E] TO COMMANDEER ${nearVeh.name} FROM ${nearVeh.npcDriver.name}`
            : `PRESS [E] TO ENTER ${nearVeh.name}`;
          const canBuildHere = !isModernEra || !strictDoc || this.player.role === 'engineer';
          const fSuffix = nearCrate
            ? ' • [F] RESUPPLY ALL • [L] GUNSMITH WORKBENCH'
            : damagedBld && canBuildHere
            ? ` • [F] REPAIR BUILDING (${damagedBld.info.integrityPct}%)`
            : nearFlag && nearFlag.owner === this.player.team
            ? canBuildHere
              ? ` • [F] BUILD ${bpName} • [L] FOB GUNSMITH`
              : ' • [L] FOB GUNSMITH WORKBENCH'
            : '';
          promptTxt = `${vehPrompt}${fSuffix}`;
        } else if (nearFriendlyMedic) {
          promptTxt = `🏥 MEDIC ${nearFriendlyMedic.name} TREATING YOUR INJURIES (${Math.ceil(
            this.player.hp
          )}/100 HP) • PRESS [F] FOR INSTANT MAX HEAL`;
        } else if (injuredMate) {
          promptTxt = `PRESS [F] TO HEAL ${injuredMate.name} (${Math.ceil(
            injuredMate.hp
          )}/100 HP)`;
        } else if (nearCrate) {
          promptTxt =
            '📦 AMMO & KIT STASH — PRESS [F] TO RESUPPLY ALL • PRESS [L] FOR ROLE, WEAPON & GUNSMITH WORKBENCH';
        } else if (nearBuildingKey) {
          promptTxt =
            '🔑 ARMORY CASE KEY FOUND IN BUILDING ROOM — PRESS [F] OR WALK OVER TO COLLECT (+1 🔑 KEY & +50 XP)!';
        } else if (nearEnemyLoot) {
          let remItems = 0;
          const lItems = nearEnemyLoot.items || [];
          for (let i = 0; i < lItems.length; i++) {
            if (!lItems[i].looted) remItems++;
          }
          const cashTag = nearEnemyLoot.cashAutoLooted
            ? `💵 +$${nearEnemyLoot.halfLootCash || 140} (50% CASH LOOTED)`
            : `💵 +$${nearEnemyLoot.halfLootCash || 140} (50% OF $${nearEnemyLoot.ownerMatchCash || 280} CASH)`;
          promptTxt = `🎒 ENEMY LOOT: ${nearEnemyLoot.ownerRank} ${nearEnemyLoot.ownerName} • ${cashTag} • TAP [F] AUTO-LOOT GEAR & 50% CASH • HOLD [F] / [I] MANUAL LOOT (${remItems} ITEMS)`;
        } else if (
          damagedBld &&
          ((this.world?.era || 'modern') !== 'modern' ||
            this.player.squadDoctrineEnabled === false ||
            this.player.role === 'engineer')
        ) {
          promptTxt = `🔨 BUILDING COVER DAMAGED (${damagedBld.info.integrityPct}% INTACT) — PRESS [F] OR [T] TO REPAIR BUILDING (+75 XP)`;
        } else if (nearFlag && nearFlag.owner === this.player.team) {
          const defSt = nearFlag.defenseStage || 0;
          const canEngBuild =
            (this.world?.era || 'modern') !== 'modern' ||
            this.player.squadDoctrineEnabled === false ||
            this.player.role === 'engineer';
          promptTxt = canEngBuild
            ? defSt < 4
              ? `🛠️ PRESS [F] TO BUILD ${bpName} & FORTIFY OBJ ${nearFlag.id} (${defSt}/4) • [L] FOB GUNSMITH WORKBENCH`
              : `🛠️ PRESS [F] TO BUILD ${bpName} AT OBJ ${nearFlag.id} • [L] FOB GUNSMITH WORKBENCH`
            : `📍 FRIENDLY FOB ${nearFlag.id} — PRESS [L] FOR GUNSMITH WORKBENCH • PRESS [J] FOR INFANTRY A-10 CAS`;
        }

        if (promptTxt && !this.player.reloading && !this.player.slowReloading) {
          this._setText(this.interactPromptEl, promptTxt);
          if (this.interactPromptEl.classList.contains('hidden')) {
            this.interactPromptEl.classList.remove('hidden');
          }
        } else if (!this.interactPromptEl.classList.contains('hidden')) {
          this.interactPromptEl.classList.add('hidden');
        }

        // Render Squad-style Field Role & Kit Switcher Bar whenever standing near an Ammo & Kit Stash
        this._cachedNearCrate = nearCrate;
      }
      this.updateFieldKitBar(Boolean(this._cachedNearCrate));
    } else {
      this._interactScanTimer = 0;
      this._cachedNearCrate = false;
      this.updateFieldKitBar(false);
    }

    // Update 360° Directional Incoming Fire & Armor Impact Indicators + Telemetry Panel
    this.updateDamageIndicators(dt);
    this.updateTelemetryPanel();

    // Vehicle Hull Armor Integrity Row + Crew Health, Armor, Bleeding, Grenades & Stance
    const inAircraftVitals = Boolean(
      activeVeh && activeVeh.isAircraft && !activeVeh.isSecretOmegaFlyer
    );
    const backpackBadgeEl = this.el('backpack-hud-badge');
    if (this._lastInAircraftVitals !== inAircraftVitals) {
      this._lastInAircraftVitals = inAircraftVitals;
      if (this.armorBadgeEl) this.armorBadgeEl.classList.toggle('hidden', inAircraftVitals);
      if (this.bandageBadgeEl) this.bandageBadgeEl.classList.toggle('hidden', inAircraftVitals);
      if (this.grenadeBadgeEl) this.grenadeBadgeEl.classList.toggle('hidden', inAircraftVitals);
      if (backpackBadgeEl) backpackBadgeEl.classList.toggle('hidden', inAircraftVitals);
      const hudBuildBtn = this.el('hud-build-bunker-btn');
      const hudBikeBtn = this.el('hud-request-bike-btn');
      if (hudBuildBtn) hudBuildBtn.style.display = inAircraftVitals ? 'none' : '';
      if (hudBikeBtn) {
        const isModern = (this.world?.era || 'modern') === 'modern';
        hudBikeBtn.style.display = isModern && !inAircraftVitals ? '' : 'none';
      }
    }

    if (activeVeh && !activeVeh.isAircraft && !activeVeh.isSecretOmegaFlyer && this.vehicleVitalsRowEl) {
      this.vehicleVitalsRowEl.classList.remove('hidden');
      const hullPct = Math.max(0, Math.min(100, (activeVeh.hp / activeVeh.maxHp) * 100));
      if (this.vehHullTagEl) {
        this.vehHullTagEl.textContent =
          activeVeh.type === 'tank'
            ? 'TANK'
            : activeVeh.type === 'apc'
            ? '8×8 IFV'
            : activeVeh.type === 'aa' || activeVeh.type === 'emplace_aa'
            ? 'SPAAG'
            : activeVeh.type === 'humvee'
            ? 'MRAP'
            : activeVeh.type === 'bike'
            ? 'MOTO'
            : activeVeh.type === 'atv'
            ? 'QUAD'
            : activeVeh.type === 'warhorse'
            ? 'STEED'
            : activeVeh.type === 'trebuchet'
            ? 'SIEGE'
            : activeVeh.type === 'trex_mount' || activeVeh.type === 'raptor_mount'
            ? 'DINO'
            : 'MOUNT';
      }
      if (this.vehHullFillEl) {
        this.vehHullFillEl.style.width = `${hullPct}%`;
        this.vehHullFillEl.style.background =
          hullPct < 35 ? '#e74c3c' : hullPct < 65 ? '#f39c12' : '#2ecc71';
      }
      if (this.vehHullValEl) {
        if (activeVeh.type === 'warhorse') {
          const horseBarding = Math.ceil(activeVeh.armor || 0);
          this.vehHullValEl.textContent = `${Math.ceil(activeVeh.hp)} HP • ${horseBarding} BARDING`;
        } else if (activeVeh.type === 'tank' || activeVeh.type === 'apc') {
          this.vehHullValEl.textContent = `${Math.round(hullPct)}% (${Math.ceil(activeVeh.hp)})`;
        } else {
          this.vehHullValEl.textContent = Math.ceil(activeVeh.hp);
        }
      }
      if (this.crewHpLabelEl) {
        this.crewHpLabelEl.textContent =
          activeVeh.type === 'bike' || activeVeh.type === 'atv' || activeVeh.type === 'warhorse'
            ? 'RIDER HP'
            : activeVeh.type === 'trex_mount' || activeVeh.type === 'raptor_mount'
            ? 'HUNTER'
            : 'CREW';
      }
      if (activeVeh.type === 'warhorse') {
        const horseBarding = Math.ceil(activeVeh.armor || 0);
        const horseMaxBarding = activeVeh.maxArmor || 120;
        this.armorBadgeEl.textContent = `RIDER ARMOR: ${Math.ceil(this.player.armor)}/${
          this.player.maxArmor || 45
        } • STEED BARDING: ${horseBarding}/${horseMaxBarding}`;
      } else if (activeVeh.type === 'tank' || activeVeh.type === 'apc' || activeVeh.type === 'aa') {
        const az = activeVeh.armorZones || { front: 100, left: 100, right: 100, rear: 100 };
        const sidePct = Math.round(Math.min(az.left ?? 100, az.right ?? 100));
        const sub = activeVeh.subsystems || {};
        const fuelVal = Math.round(activeVeh.fuelPct ?? 100);
        const faults = [];
        if (sub.mainGun === 'BROKEN') faults.push('💥 GUN BROKEN');
        else if (sub.mainGun === 'DAMAGED') faults.push('⚠️ GUN DMG');
        if (sub.turret === 'JAMMED') faults.push('🔧 TURRET JAMMED');
        else if (sub.turret === 'DAMAGED') faults.push('⚙️ TURRET SLOW');
        if (fuelVal <= 0) faults.push('⛽ NO FUEL');
        else if (sub.engine === 'FUEL_LEAK') faults.push(`⛽ FUEL LEAK ${fuelVal}%`);
        else if (sub.engine === 'CRITICAL') faults.push('🔥 ENG CRIT');
        else if (sub.engine === 'SMOKING') faults.push('💨 ENG SMOKE');
        if (sub.tracks === 'BROKEN') faults.push('⛓️ TRACKS BROKEN');
        else if (sub.tracks === 'DAMAGED') faults.push('⚙️ TRACKS SLOW');
        if (sub.optics && sub.optics !== 'OK') faults.push('🔭 OPTICS');
        const subStatus = activeVeh._crewRepairActive
          ? `🔧 FIXING ${activeVeh._crewRepairTarget || 'SYS'} ${Math.round((activeVeh._crewRepairProgress || 0) * 100)}%`
          : faults.length > 0
          ? `${faults.slice(0, 2).join(' • ')} [HOLD R]`
          : `SYS OK • FUEL ${fuelVal}%`;
        this.armorBadgeEl.textContent = `HULL ${Math.round(hullPct)}% • F:${Math.round(
          az.front ?? 100
        )}% S:${sidePct}% R:${Math.round(az.rear ?? 100)}% • ${subStatus}`;
      } else {
        const armorPrefix =
          activeVeh.type === 'bike' || activeVeh.type === 'atv'
            ? 'CHASSIS'
            : activeVeh.type === 'trebuchet'
            ? 'TIMBER FRAME'
            : activeVeh.type === 'trex_mount' || activeVeh.type === 'raptor_mount'
            ? 'SCALED HIDE'
            : 'HULL ARMOR';
        this.armorBadgeEl.textContent = `${armorPrefix}: ${Math.ceil(activeVeh.hp)}/${activeVeh.maxHp}`;
      }
    } else {
      if (this.vehicleVitalsRowEl && !this.vehicleVitalsRowEl.classList.contains('hidden')) {
        this.vehicleVitalsRowEl.classList.add('hidden');
      }
      this._setText(this.crewHpLabelEl, inAircraftVitals ? 'PILOT' : 'HP');
      if (!inAircraftVitals) {
        this._setText(this.armorBadgeEl, `ARMOR: ${Math.ceil(this.player.armor)}/${this.player.maxArmor || 50}`);
      }
    }

    // Update Tactical Soldier Limb & Modular Airframe / Rotorcraft Paper-Doll SVGs + Fracture Badge (dirty-checked!)
    const soldierSvgEl = this.el('soldier-limb-svg');
    const airSvgEl = this.el('aircraft-dmg-svg');
    const heliSvgEl = this.el('heli-dmg-svg');
    const fracBadgeEl = this.el('fracture-badge');
    const zoneHex = (pct) =>
      pct <= 0 ? '#2f3542' : pct <= 30 ? '#ff4757' : pct <= 65 ? '#ffa502' : pct <= 88 ? '#eccc68' : '#2ecc71';
    if (soldierSvgEl && airSvgEl) {
      const showAirDoll = Boolean(inAircraftVitals && activeVeh && activeVeh.airframeParts);
      const isHeliDoll = Boolean(
        showAirDoll &&
          (activeVeh.isHelicopter ||
            activeVeh.aircraftRole === 'heli_transport' ||
            activeVeh.aircraftRole === 'heli_attack')
      );
      const showPlaneSvg = showAirDoll && !isHeliDoll;
      const showHeliSvg = showAirDoll && isHeliDoll;
      if (soldierSvgEl.classList.contains('hidden') !== showAirDoll) {
        soldierSvgEl.classList.toggle('hidden', showAirDoll);
      }
      if (airSvgEl.classList.contains('hidden') === showPlaneSvg) {
        airSvgEl.classList.toggle('hidden', !showPlaneSvg);
      }
      if (heliSvgEl && heliSvgEl.classList.contains('hidden') === showHeliSvg) {
        heliSvgEl.classList.toggle('hidden', !showHeliSvg);
      }
      if (showAirDoll) {
        // Reset infantry pose cache so exiting aircraft/heli always restores STAND/AIRBORNE label immediately
        soldierSvgEl._lastPoseSig = '';
        const ap = activeVeh.airframeParts;
        const airRoleKey = isHeliDoll ? 'heli' : activeVeh.aircraftRole || 'fighter';
        const airSig = `${airRoleKey}|${ap.avionics}|${ap.cockpit}|${ap.leftWing}|${ap.rightWing}|${ap.engines}|${ap.tail}`;
        if (isHeliDoll && heliSvgEl) {
          if (heliSvgEl._lastSig !== airSig) {
            heliSvgEl._lastSig = airSig;
            this.el('heli-svg-avionics')?.setAttribute('fill', zoneHex(ap.avionics ?? 100));
            this.el('heli-svg-cockpit')?.setAttribute('fill', zoneHex(ap.cockpit ?? 100));
            this.el('heli-svg-engines')?.setAttribute('fill', zoneHex(ap.engines ?? 100));
            this.el('heli-svg-tail')?.setAttribute('fill', zoneHex(ap.tail ?? 100));
            const lRotHex = zoneHex(ap.leftWing ?? 100);
            const rRotHex = zoneHex(ap.rightWing ?? 100);
            this.el('heli-svg-lrotor')?.setAttribute('stroke', lRotHex);
            this.el('heli-svg-rrotor')?.setAttribute('stroke', rRotHex);
            const hubPct = Math.min(ap.engines ?? 100, ap.leftWing ?? 100, ap.rightWing ?? 100);
            this.el('heli-svg-hub')?.setAttribute('fill', zoneHex(hubPct));
          }
        } else {
          if (airSvgEl._lastRole !== airRoleKey) {
            airSvgEl._lastRole = airRoleKey;
            airSvgEl._lastSig = '';
            if (airRoleKey === 'b2_spirit') {
              airSvgEl.innerHTML = `
                <polygon id="air-svg-avionics" points="28,9 21,17 35,17" fill="#2ecc71" stroke="#0c1218" stroke-width="1"/>
                <polygon id="air-svg-cockpit" points="21,17 35,17 33,24 23,24" fill="#2ecc71" stroke="#0c1218" stroke-width="1"/>
                <polygon id="air-svg-lwing" points="21,17 3,34 8,40 23,31" fill="#2ecc71" stroke="#0c1218" stroke-width="1"/>
                <polygon id="air-svg-rwing" points="35,17 53,34 48,40 33,31" fill="#2ecc71" stroke="#0c1218" stroke-width="1"/>
                <polygon id="air-svg-engines" points="23,24 33,24 34,35 22,35" fill="#2ecc71" stroke="#0c1218" stroke-width="1"/>
                <polygon id="air-svg-tail" points="16,35 22,35 28,31 34,35 40,35 35,41 28,37 21,41" fill="#2ecc71" stroke="#0c1218" stroke-width="1"/>
              `;
            } else if (airRoleKey === 'gunship') {
              airSvgEl.innerHTML = `
                <polygon id="air-svg-avionics" points="28,4 23,11 33,11" fill="#2ecc71" stroke="#0c1218" stroke-width="1"/>
                <rect id="air-svg-cockpit" x="23" y="11" width="10" height="8" rx="2" fill="#2ecc71" stroke="#0c1218" stroke-width="1"/>
                <rect id="air-svg-lwing" x="4" y="21" width="19" height="6.5" rx="1.5" fill="#2ecc71" stroke="#0c1218" stroke-width="1"/>
                <rect id="air-svg-rwing" x="33" y="21" width="19" height="6.5" rx="1.5" fill="#2ecc71" stroke="#0c1218" stroke-width="1"/>
                <rect id="air-svg-engines" x="23" y="19" width="10" height="23" rx="2" fill="#2ecc71" stroke="#0c1218" stroke-width="1"/>
                <polygon id="air-svg-tail" points="24,42 14,47 14,51 28,49 42,51 42,47 32,42" fill="#2ecc71" stroke="#0c1218" stroke-width="1"/>
              `;
            } else if (airRoleKey === 'wright_flyer') {
              airSvgEl.innerHTML = `
                <rect id="air-svg-avionics" x="18" y="8" width="20" height="4" rx="1.5" fill="#2ecc71" stroke="#0c1218" stroke-width="1"/>
                <rect id="air-svg-cockpit" x="25" y="12" width="6" height="9" rx="1.5" fill="#2ecc71" stroke="#0c1218" stroke-width="1"/>
                <rect id="air-svg-lwing" x="4" y="21" width="21" height="8" rx="1.5" fill="#2ecc71" stroke="#0c1218" stroke-width="1"/>
                <rect id="air-svg-rwing" x="31" y="21" width="21" height="8" rx="1.5" fill="#2ecc71" stroke="#0c1218" stroke-width="1"/>
                <rect id="air-svg-engines" x="24.5" y="21" width="7" height="14" rx="1.5" fill="#2ecc71" stroke="#0c1218" stroke-width="1"/>
                <polygon id="air-svg-tail" points="24,35 21,49 35,49 32,35" fill="#2ecc71" stroke="#0c1218" stroke-width="1"/>
              `;
            } else {
              airSvgEl.innerHTML = `
                <polygon id="air-svg-avionics" points="28,3 24,13 32,13" fill="#2ecc71" stroke="#0c1218" stroke-width="1"/>
                <rect id="air-svg-cockpit" x="24.5" y="13" width="7" height="9" rx="2" fill="#2ecc71" stroke="#0c1218" stroke-width="1"/>
                <polygon id="air-svg-lwing" points="24,20 4,31 4,36 24,31" fill="#2ecc71" stroke="#0c1218" stroke-width="1"/>
                <polygon id="air-svg-rwing" points="32,20 52,31 52,36 32,31" fill="#2ecc71" stroke="#0c1218" stroke-width="1"/>
                <rect id="air-svg-engines" x="23.5" y="22" width="9" height="17" rx="2" fill="#2ecc71" stroke="#0c1218" stroke-width="1"/>
                <polygon id="air-svg-tail" points="24,39 15,49 15,52 28,48 41,52 41,49 32,39" fill="#2ecc71" stroke="#0c1218" stroke-width="1"/>
              `;
            }
            // Clear cached child refs since innerHTML replaced those SVG nodes
            if (this._elCache) {
              this._elCache.delete('air-svg-avionics');
              this._elCache.delete('air-svg-cockpit');
              this._elCache.delete('air-svg-lwing');
              this._elCache.delete('air-svg-rwing');
              this._elCache.delete('air-svg-engines');
              this._elCache.delete('air-svg-tail');
            }
          }
          if (airSvgEl._lastSig !== airSig) {
            airSvgEl._lastSig = airSig;
            this.el('air-svg-avionics')?.setAttribute('fill', zoneHex(ap.avionics ?? 100));
            this.el('air-svg-cockpit')?.setAttribute('fill', zoneHex(ap.cockpit ?? 100));
            this.el('air-svg-lwing')?.setAttribute('fill', zoneHex(ap.leftWing ?? 100));
            this.el('air-svg-rwing')?.setAttribute('fill', zoneHex(ap.rightWing ?? 100));
            this.el('air-svg-engines')?.setAttribute('fill', zoneHex(ap.engines ?? 100));
            this.el('air-svg-tail')?.setAttribute('fill', zoneHex(ap.tail ?? 100));
          }
        }
        const poseLblEl = this.el('vitals-pose-label');
        if (poseLblEl) {
          this._setText(poseLblEl, isHeliDoll ? 'ROTOR' : 'FLIGHT');
          poseLblEl.style.color = isHeliDoll ? '#7bed9f' : '#48dbfb';
        }
      } else {
        const lh = this.player.limbHealth || {
          head: 100,
          thorax: 100,
          leftArm: 100,
          rightArm: 100,
          leftLeg: 100,
          rightLeg: 100
        };
        const headEl = this.el('limb-svg-head');
        const thoraxEl = this.el('limb-svg-thorax');
        const larmEl = this.el('limb-svg-larm');
        const rarmEl = this.el('limb-svg-rarm');
        const llegEl = this.el('limb-svg-lleg');
        const rlegEl = this.el('limb-svg-rleg');
        const groundEl = this.el('limb-svg-ground');
        const motionEl = this.el('limb-svg-motion');
        const poseLblEl = this.el('vitals-pose-label');

        const setAttr = (el, k, v) => {
          if (el && typeof el.setAttribute === 'function') el.setAttribute(k, String(v));
        };
        const remAttr = (el, k) => {
          if (el && typeof el.removeAttribute === 'function') el.removeAttribute(k);
        };

        const limbSig = `${lh.head}|${lh.thorax}|${lh.leftArm}|${lh.rightArm}|${lh.leftLeg}|${lh.rightLeg}`;
        if (soldierSvgEl._lastSig !== limbSig) {
          soldierSvgEl._lastSig = limbSig;
          setAttr(headEl, 'fill', zoneHex(lh.head ?? 100));
          setAttr(thoraxEl, 'fill', zoneHex(lh.thorax ?? 100));
          setAttr(larmEl, 'fill', zoneHex(lh.leftArm ?? 100));
          setAttr(rarmEl, 'fill', zoneHex(lh.rightArm ?? 100));
          setAttr(llegEl, 'fill', zoneHex(lh.leftLeg ?? 100));
          setAttr(rlegEl, 'fill', zoneHex(lh.rightLeg ?? 100));
        }

        // Live Stance & Movement Pose Visualizer on the 2nd Left HUD Card:
        // Clearly distinguishes STANDING, MOVING / SPRINTING, CROUCHING [C], ON THE GROUND / PRONE [Z], DOWNED & AIRBORNE!
        const moveSpd = this.player.horizSpeed || Math.hypot(this.player.vel?.x || 0, this.player.vel?.z || 0);
        const isOnGround = this.player.isGrounded !== false;
        const isMovingNow = !activeVeh && !this.player.downed && moveSpd >= 0.75;
        const isSprintingNow = isMovingNow && moveSpd >= 6.4;
        const strideBucket = isMovingNow ? Math.round(Math.sin(this.player.walkBobPhase || 0) * 4) : 0;
        const poseMode = activeVeh
          ? 'SEATED'
          : this.player.downed
          ? 'DOWN'
          : this.player.parachuting || (!isOnGround && !this.player.prone)
          ? 'AIR'
          : this.player.prone
          ? 'PRONE'
          : this.player.crouching
          ? 'CROUCH'
          : isSprintingNow
          ? 'SPRINT'
          : isMovingNow
          ? 'MOVING'
          : 'STAND';
        const poseSig = `${poseMode}|${strideBucket}`;

        if (soldierSvgEl._lastPoseSig !== poseSig) {
          soldierSvgEl._lastPoseSig = poseSig;
          const setRect = (el, x, y, w, h, tr = '') => {
            if (!el || typeof el.setAttribute !== 'function') return;
            el.setAttribute('x', String(x));
            el.setAttribute('y', String(y));
            el.setAttribute('width', String(w));
            el.setAttribute('height', String(h));
            if (tr) el.setAttribute('transform', tr);
            else if (typeof el.removeAttribute === 'function') el.removeAttribute('transform');
          };
          if (poseMode === 'PRONE' || poseMode === 'DOWN') {
            // Horizontal soldier lying flat ON THE GROUND (y = 54 ground line)!
            const crawlShift = strideBucket * 0.5;
            setAttr(headEl, 'cx', poseMode === 'DOWN' ? '45' : '46');
            setAttr(headEl, 'cy', poseMode === 'DOWN' ? '49' : '43');
            remAttr(headEl, 'transform');
            setRect(thoraxEl, 23, poseMode === 'DOWN' ? 46 : 42, 17, 9);
            setRect(larmEl, 36 + crawlShift, 48, 12, 4.5);
            setRect(rarmEl, 34 - crawlShift, 37, 11, 4.5);
            setRect(llegEl, 5 - crawlShift * 0.6, 42.5, 17, 5);
            setRect(rlegEl, 6 + crawlShift * 0.6, 48.5, 16, 5);
            setAttr(groundEl, 'y1', '55');
            setAttr(groundEl, 'y2', '55');
            setAttr(groundEl, 'stroke', poseMode === 'DOWN' ? '#ff4757' : '#00ffcc');
          } else if (poseMode === 'CROUCH' || poseMode === 'SEATED') {
            // Compact lowered knee-bent tactical crouch silhouette
            const step = strideBucket * 0.7;
            setAttr(headEl, 'cx', '29');
            setAttr(headEl, 'cy', '18');
            remAttr(headEl, 'transform');
            setRect(thoraxEl, 21.5, 24.5, 14, 15.5, 'rotate(7 28 32)');
            setRect(larmEl, 15, 25.5, 5.2, 13.5, `rotate(${-14 + step * 3} 17.5 26)`);
            setRect(rarmEl, 36.5, 24.5, 5.2, 13.5, `rotate(${-24 - step * 3} 39 25)`);
            setRect(llegEl, 18.5, 40.5, 6.2, 14.5, `rotate(${18 + step * 4} 21.5 41)`);
            setRect(rlegEl, 30.5, 40.5, 6.2, 14.5, `rotate(${-16 - step * 4} 33.5 41)`);
            setAttr(groundEl, 'y1', '56');
            setAttr(groundEl, 'y2', '56');
            setAttr(groundEl, 'stroke', 'rgba(123,237,159,0.55)');
          } else if (poseMode === 'SPRINT' || poseMode === 'MOVING' || poseMode === 'AIR') {
            // Dynamic striding / sprinting / airborne pose with swinging arms & legs
            const swingDeg = poseMode === 'AIR' ? 22 : strideBucket * (poseMode === 'SPRINT' ? 8.5 : 5.5);
            const leanDeg = poseMode === 'SPRINT' ? 12 : poseMode === 'MOVING' ? 5 : -4;
            const liftY = poseMode === 'AIR' ? -4 : 0;
            setAttr(headEl, 'cx', poseMode === 'SPRINT' ? '31' : '29');
            setAttr(headEl, 'cy', 9.5 + liftY);
            remAttr(headEl, 'transform');
            setRect(thoraxEl, 21.5, 16 + liftY, 13.5, 17.5, `rotate(${leanDeg} 28 ${24 + liftY})`);
            setRect(larmEl, 15, 17 + liftY, 5.2, 15.5, `rotate(${-swingDeg * 0.9} 17.6 ${18 + liftY})`);
            setRect(rarmEl, 36, 17 + liftY, 5.2, 15.5, `rotate(${swingDeg * 0.9 - 14} 38.6 ${18 + liftY})`);
            setRect(llegEl, 21, 34.5 + liftY, 5.8, 19.5, `rotate(${swingDeg} 24 ${35 + liftY})`);
            setRect(rlegEl, 29, 34.5 + liftY, 5.8, 19.5, `rotate(${-swingDeg} 32 ${35 + liftY})`);
            setAttr(groundEl, 'y1', poseMode === 'AIR' ? '59' : '56');
            setAttr(groundEl, 'y2', poseMode === 'AIR' ? '59' : '56');
            setAttr(groundEl, 'stroke', poseMode === 'AIR' ? 'rgba(116,185,255,0.22)' : 'rgba(0,255,204,0.55)');
          } else {
            // Upright stationary STANDING pose on ground line
            setAttr(headEl, 'cx', '28');
            setAttr(headEl, 'cy', '9');
            remAttr(headEl, 'transform');
            setRect(thoraxEl, 21, 16, 14, 18);
            setRect(larmEl, 14, 17, 5.5, 16);
            setRect(rarmEl, 36.5, 17, 5.5, 16);
            setRect(llegEl, 21, 35.5, 6, 19.5);
            setRect(rlegEl, 29, 35.5, 6, 19.5);
            setAttr(groundEl, 'y1', '56');
            setAttr(groundEl, 'y2', '56');
            setAttr(groundEl, 'stroke', 'rgba(123,237,159,0.34)');
          }

          if (motionEl) {
            motionEl.classList.toggle('hidden', !isMovingNow);
          }
          if (poseLblEl) {
            const poseLblMap = {
              STAND: 'STAND',
              MOVING: 'MOVING',
              SPRINT: 'SPRINT',
              CROUCH: 'CROUCH',
              PRONE: 'GROUND',
              DOWN: 'DOWNED',
              AIR: 'AIRBORNE',
              SEATED: 'MOUNTED'
            };
            const poseColMap = {
              STAND: '#dfe6e9',
              MOVING: '#7bed9f',
              SPRINT: '#00ffcc',
              CROUCH: '#ffd32a',
              PRONE: '#00ffcc',
              DOWN: '#ff4757',
              AIR: '#74b9ff',
              SEATED: '#f1c40f'
            };
            this._setText(poseLblEl, poseLblMap[poseMode] || 'STAND');
            poseLblEl.style.color = poseColMap[poseMode] || '#dfe6e9';
          }
        }
      }
    }
    if (fracBadgeEl) {
      const hasFrac = Boolean(!inAircraftVitals && (this.player.armFractured || this.player.legFractured));
      if (fracBadgeEl.classList.contains('hidden') === hasFrac) {
        fracBadgeEl.classList.toggle('hidden', !hasFrac);
      }
      if (hasFrac) {
        const fracLbl =
          this.player.armFractured && this.player.legFractured
            ? '🦴 ARM+LEG FRACTURE [HOLD H]'
            : this.player.legFractured
            ? '🦴 LEG FRACTURE (-35% SPD) [HOLD H]'
            : '🦴 ARM FRACTURE (+SWAY) [HOLD H]';
        this._setText(fracBadgeEl, fracLbl);
      }
    }

    this._setText(this.hpValEl, Math.ceil(this.player.hp));
    this._setWidth(this.hpFillEl, `${Math.max(0, Math.round(this.player.hp))}%`);
    const isMedicTreating = Boolean(
      !this.player.bleeding && this.player.medicHealTimer > 0 && this.player.beingHealedByMedic
    );
    const hideBleed = !this.player.bleeding && !isMedicTreating;
    if (this.bleedBadgeEl.classList.contains('hidden') !== hideBleed) {
      this.bleedBadgeEl.classList.toggle('hidden', hideBleed);
    }
    if (this.player.bleeding) {
      const approxBleedSecs = Math.ceil((Math.max(1, this.player.hp) / 2) * 2.5);
      this._setText(this.bleedBadgeEl, `BLEEDING [HOLD H] (~${approxBleedSecs}s)`);
      if (this.bleedBadgeEl._lastMode !== 'bleed') {
        this.bleedBadgeEl._lastMode = 'bleed';
        this.bleedBadgeEl.style.background = '';
        this.bleedBadgeEl.style.color = '';
      }
    } else if (isMedicTreating) {
      this._setText(
        this.bleedBadgeEl,
        `🏥 MEDIC ${this.player.beingHealedByMedic} HEALING (${Math.ceil(this.player.hp)}/100 HP)`
      );
      if (this.bleedBadgeEl._lastMode !== 'medic') {
        this.bleedBadgeEl._lastMode = 'medic';
        this.bleedBadgeEl.style.background = 'rgba(46, 204, 113, 0.28)';
        this.bleedBadgeEl.style.color = '#7bed9f';
      }
    }
    const curSpeedMps = this.player.horizSpeed || Math.hypot(this.player.vel?.x || 0, this.player.vel?.z || 0);
    const isBhopping = !activeVeh && !this.player.parachuting && !this.player.downed && curSpeedMps > 10.3;
    const isLedgeRest =
      !activeVeh &&
      !this.player.parachuting &&
      !this.player.downed &&
      typeof this.player.isRestingOnCoverLedge === 'function' &&
      this.player.isRestingOnCoverLedge();
    const isBipodRest = Boolean(
      cur?.def?.hasBipod && (this.player.prone || this.player.crouching || isLedgeRest)
    );
    const stanceStr = activeVeh
      ? activeVeh.isAircraft
        ? '✈️ PILOT [E EJECT]'
        : activeVeh.type === 'bike' || activeVeh.type === 'atv'
        ? '🏍️ RIDER [SPACE WHEELIE]'
        : activeVeh.type === 'warhorse'
        ? '🐎 MOUNTED CAVALRY'
        : activeVeh.type === 'trebuchet'
        ? '🪨 SIEGE CREW [T/G]'
        : activeVeh.type === 'trex_mount' || activeVeh.type === 'raptor_mount'
        ? '🦖 APEX PREDATOR'
        : activeVeh.type === 'humvee'
        ? '🚙 MRAP GUNNER'
        : activeVeh.type === 'apc'
        ? '🛡️ 8×8 IFV CREW'
        : activeVeh.type === 'aa' || activeVeh.type === 'emplace_aa'
        ? '📡 SPAAG RADAR CREW'
        : '🛡️ ARMOR CREW PROTECTED'
      : this.player.parachuting
      ? '🪂 PARACHUTE [WASD]'
      : this.player.downed
      ? 'INCAPACITATED'
      : isBhopping
      ? `⚡ BHOP ${curSpeedMps.toFixed(1)} M/S`
      : this.player.prone
      ? isBipodRest
        ? '🐍 PRONE + BIPOD [Z] (-75% REC • -72% PROFILE)'
        : '🐍 PRONE [Z] (-55% REC • -72% PROFILE)'
      : this.player.crouching
      ? isBipodRest
        ? '🧎 ONE-KNEE + BIPOD [C] (-60% REC • -35% PROFILE)'
        : '🧎 ONE-KNEE [C] (-32% REC • -35% PROFILE)'
      : isLedgeRest
      ? '🧍 STAND + LEDGE REST (-22% REC)'
      : '🧍 STAND [C:KNEEL • Z:PRONE]';
    this._setText(this.stanceBadgeEl, stanceStr);
    if (this.stanceBadgeEl) {
      const stanceCol =
        !activeVeh && this.player.prone
          ? '#00ffcc'
          : !activeVeh && (this.player.crouching || isLedgeRest)
          ? '#7bed9f'
          : '';
      if (this.stanceBadgeEl._lastStanceCol !== stanceCol) {
        this.stanceBadgeEl._lastStanceCol = stanceCol;
        this.stanceBadgeEl.style.color = stanceCol;
        this.stanceBadgeEl.style.borderColor = stanceCol ? `${stanceCol}88` : '';
      }
    }
    if (!inAircraftVitals) {
      const maxPlayerDressings =
        this.player.maxBandages || (this.player.role === 'medic' ? 9 : 2);
      if (this.player.role === 'medic') {
        const bagPct = Math.round(
          ((this.player.medicBagSupply ?? 600) / (this.player.maxMedicBagSupply || 600)) * 100
        );
        this._setText(this.bandageBadgeEl, `DRESSINGS: ${this.player.bandages}/${maxPlayerDressings} • BAG: ${bagPct}%`);
      } else {
        this._setText(this.bandageBadgeEl, `DRESSINGS: ${this.player.bandages}/${maxPlayerDressings}`);
      }
      this._setText(this.grenadeBadgeEl, `FRAGS [G]: ${this.player.grenades}`);
      if (backpackBadgeEl) {
        const curWep = this.player.currentWeapon ? this.player.currentWeapon() : null;
        const looseRds = curWep && typeof curWep.looseAmmo === 'number' ? curWep.looseAmmo : 0;
        const rdGrams = curWep?.def?.roundMassGrams || 12.3;
        const ammoKg = ((looseRds * rdGrams) / 1000).toFixed(1);
        const kgSuffix = looseRds > 0 && rdGrams >= 30 ? ` (${ammoKg}KG)` : '';
        const lootCount = Array.isArray(this.player.backpackItems)
          ? this.player.backpackItems.length
          : 0;
        this._setText(
          backpackBadgeEl,
          lootCount > 0
            ? `🎒 PACK [I]: +${looseRds}R${kgSuffix} • ${lootCount} LOOT`
            : `🎒 PACK [I]: +${looseRds} RDS${kgSuffix}`
        );
      }
    }

    if ((this.player.reloading || this.player.slowReloading) && !this.interactPromptEl.classList.contains('hidden')) {
      this.interactPromptEl.classList.add('hidden');
    }
    this.updateReloadAnimationHud(cur);

    if (this.player.reviveProgress > 0 && this.player.reviveTargetBot) {
      if (this.actionProgressEl.classList.contains('hidden')) {
        this.actionProgressEl.classList.remove('hidden');
      }
      this._setText(
        this.actionLabelEl,
        this.player.isDraggingAlly
          ? `DRAGGING ${this.player.reviveTargetBot.name} TO SAFE COVER (STOP TO REVIVE)...`
          : `WRAPPING BANDAGE — REVIVING ${this.player.reviveTargetBot.name}...`
      );
      this._setWidth(this.actionFillEl, `${Math.min(100, this.player.reviveProgress * 100).toFixed(1)}%`);
    } else if (this.player.bandageProgress > 0) {
      if (this.actionProgressEl.classList.contains('hidden')) {
        this.actionProgressEl.classList.remove('hidden');
      }
      this._setText(this.actionLabelEl, 'WRAPPING BANDAGE...');
      this._setWidth(this.actionFillEl, `${Math.min(100, this.player.bandageProgress * 100).toFixed(1)}%`);
    } else if (!this.actionProgressEl.classList.contains('hidden')) {
      // Reloading & slow bullet-packing now display the animated cutaway visualizer (#reload-anim-hud)
      this.actionProgressEl.classList.add('hidden');
    }

    // Always sync/hide the 3D-projected NOSE GUN / GUN BORE pipper on every HUD frame (including on-foot after exiting!)
    this.updateAircraftNoseBoresightPipper?.(
      activeVeh && !activeVeh.isSecretOmegaFlyer ? activeVeh : null
    );

    if (activeVeh && activeVeh.isSecretOmegaFlyer) {
      this.vehicleOverlayEl.classList.add('hidden');
      this.scopeOverlayEl.classList.add('hidden');
      if (airCockpitHudEl) airCockpitHudEl.classList.add('hidden');
      if (vehOrientPanelEl) vehOrientPanelEl.classList.add('hidden');
      if (this.vehicleVitalsRowEl) this.vehicleVitalsRowEl.classList.add('hidden');
      this.updateAircraftNoseBoresightPipper?.(null);
      this.crosshairEl.style.opacity = '1';
    } else if (activeVeh) {
      const activeSlot = activeVeh.activeWeaponSlot || 0;
      this._setText(this.weaponNameEl, activeVeh.name);
      if (activeVeh.isAircraft) {
        const aRole = activeVeh.aircraftRole || activeVeh.type;
        if (aRole === 'cas') {
          this._setText(this.ammoClipEl, activeSlot === 1 ? 'POD' : 'BRRT');
          this._setText(this.ammoReserveEl, activeSlot === 1 ? '70MM' : '30MM');
          this._setText(
            this.fireModeEl,
            '[1] 30MM GAU-8 AVENGER [LMB] • [2] HYDRA-70 ROCKETS [SPACE] • [9] SWITCH JET • [E] EJECT PARACHUTE'
          );
        } else if (aRole === 'gunship') {
          this._setText(this.ammoClipEl, activeSlot === 2 ? '105' : activeSlot === 1 ? '40MM' : '25MM');
          this._setText(this.ammoReserveEl, activeSlot === 2 ? 'HOWZ' : activeSlot === 1 ? 'BOFR' : 'GATL');
          const tgtAlt = Math.round(activeVeh.targetGunshipAlt || 200);
          const orbR = Math.round(activeVeh.orbitRadius || 220);
          const slantR = Math.round(activeVeh.slantRangeM || Math.hypot(tgtAlt, orbR));
          const bnkDeg = Math.round(((activeVeh.idealBankRad || 0.5) * 180) / Math.PI);
          this._setText(
            this.fireModeEl,
            activeVeh.gunshipManualFlight
              ? `✈️ ALT SET: ${tgtAlt}M [Q / Z OR ↑↓ = HEIGHT & RING] • [SCROLL] ZOOM • CYAN RING: ${orbR}M • [R] CIRCLE ${activeVeh.previewOrbitLabel || 'TARGET'}`
              : `🔄 ORBIT ${activeVeh.orbitAnchorLabel || 'TARGET'} • ALT ${tgtAlt}M [Q / Z OR ↑↓] • [SCROLL] ZOOM • CIRCLE ${orbR}M • SLANT ${slantR}M • [WASD] MOVE`
          );
        } else {
          // Combined Strike Fighter + Precision Ground Bomber
          const lockReady = this.player.aircraftLockTarget && this.player.aircraftLockProgress >= 1;
          this._setText(
            this.ammoClipEl,
            activeSlot === 2 ? 'JDAM' : activeSlot === 1 ? (lockReady ? 'LOCK' : 'SEEK') : '20MM'
          );
          this._setText(
            this.ammoReserveEl,
            activeSlot === 2 ? 'GBU' : activeSlot === 1 ? 'A2A' : 'VULC'
          );
          this._setText(
            this.fireModeEl,
            '[1] 20MM VULCAN • [2] AIM-120D A2A [SPACE] • [3] JDAM/GBU-28 BOMBS (CCIP) • [9] SWITCH JET • [E] EJECT'
          );
        }
      } else if (activeVeh.type === 'aa' || activeVeh.type === 'emplace_aa') {
        const lockReady = this.player.aircraftLockTarget && this.player.aircraftLockProgress >= 1;
        this._setText(this.ammoClipEl, activeSlot === 1 ? (lockReady ? 'LOCK' : 'SAM') : '1050');
        this._setText(this.ammoReserveEl, activeSlot === 1 ? 'POD' : 'PROX');
        this._setText(
          this.fireModeEl,
          '[1] TWIN 25/30MM PROXIMITY AA [LMB] • [2] STINGER/9M311 SAM [SPACE] • [E] EXIT'
        );
      } else if (activeVeh.type === 'emplace_mortar') {
        const mRange = Math.round(this.player.mortarRangeM || 200);
        this._setText(this.ammoClipEl, activeSlot === 1 ? '3xHE' : '81MM');
        this._setText(this.ammoReserveEl, `${mRange}M`);
        this._setText(
          this.fireModeEl,
          `[1] 81MM INDIRECT HE (${mRange}M) [LMB] • [2] 3-ROUND BARRAGE [SPACE] • PITCH TO AIM RANGE`
        );
      } else if (activeVeh.type === 'trebuchet') {
        const mRange = Math.round(this.player.mortarRangeM || 200);
        this._setText(
          this.ammoClipEl,
          activeVeh.fireCooldown > 0 ? `${activeVeh.fireCooldown.toFixed(1)}s` : '90KG'
        );
        this._setText(this.ammoReserveEl, `${mRange}M`);
        this._setText(
          this.fireModeEl,
          `FLAMING SIEGE BOULDER (${mRange}M ARC) [LMB] • [W/S] RANGE • [T] CREW / [G] WINCH`
        );
      } else if (activeVeh.type === 'warhorse') {
        const spdKmh = Math.round(Math.abs(activeVeh.forwardSpeed || 0) * 3.6);
        this._setText(
          this.ammoClipEl,
          activeVeh.fireCooldown > 0 ? `${activeVeh.fireCooldown.toFixed(1)}s` : 'YEW'
        );
        this._setText(this.ammoReserveEl, `${spdKmh}KMH`);
        this._setText(
          this.fireModeEl,
          'MOUNTED YEW WARBOW (BODKIN ARROWS [LMB]) • CAVALRY GALLOP & TRAMPLE [WASD + SPACE]'
        );
      } else if (activeVeh.type === 'trex_mount' || activeVeh.type === 'raptor_mount') {
        const isTrex = activeVeh.type === 'trex_mount';
        const spdKmh = Math.round(Math.abs(activeVeh.forwardSpeed || 0) * 3.6);
        this._setText(this.ammoClipEl, isTrex ? 'JAWS' : 'CLAW');
        this._setText(this.ammoReserveEl, `${spdKmh}KMH`);
        this._setText(
          this.fireModeEl,
          isTrex
            ? 'CRUSHING THEROPOD JAWS & STOMP [LMB] • APEX ROAR & CHARGE [SPACE]'
            : 'SICKLE TALONS & VENOM SPIT [LMB] • PREDATOR POUNCE LEAP [SPACE]'
        );
      } else if (activeVeh.type === 'bike' || activeVeh.type === 'atv') {
        const spdKmh = Math.round(Math.abs(activeVeh.forwardSpeed || 0) * 3.6);
        const gearStr = activeVeh.isElectric ? 'EV' : `G${activeVeh.currentGear || 'N'}`;
        this._setText(this.ammoClipEl, `${spdKmh}`);
        this._setText(this.ammoReserveEl, `KM/H (${gearStr})`);
        this._setText(
          this.fireModeEl,
          activeVeh.type === 'atv'
            ? 'TWIN 9MM QUAD PDW [LMB] • [SPACE] OVERDRIVE BOOST • [WASD] STEER'
            : '9MM HANDLEBAR SMG [LMB] • [SPACE] WHEELIE / BOOST • [A/D] LEAN'
        );
      } else if (activeVeh.weaponType === 'tank_cannon') {
        const tankShells =
          activeVeh.ordnancePools && typeof activeVeh.ordnancePools.slot0 === 'number'
            ? activeVeh.ordnancePools.slot0
            : null;
        const maxTankShells = activeVeh.maxOrdnancePools?.slot0 || 24;
        const elevDegNow = Math.round(((this.player.pitch || 0) * 180) / Math.PI);
        const aimingHighRws = (this.player.pitch || 0) > 0.36;
        if (this.player.vehicleSeatIndex === 2 || activeSlot === 2) {
          const rwsRds =
            activeVeh.ordnancePools?.roofHmg ?? activeVeh.ordnancePools?.slot1 ?? 1200;
          this._setText(this.ammoClipEl, activeVeh.roofHmgOverheated ? 'HOT' : `${rwsRds}`);
          this._setText(this.ammoReserveEl, '.50 AA');
          this._setText(
            this.fireModeEl,
            `🔼 [3] ROOF .50 CROWS / 12.7MM KORD AA HMG (ELEV ${elevDegNow >= 0 ? `+${elevDegNow}` : elevDegNow}° / +62° MAX [LMB/SPACE]) • [1] 120MM • [2] COAX • [4] ATGM`
          );
        } else if (activeSlot === 3) {
          const atgmLeft = activeVeh.ordnancePools?.slot2 ?? 4;
          const maxAtgm = activeVeh.maxOrdnancePools?.slot2 || 4;
          this._setText(
            this.ammoClipEl,
            activeVeh.fireCooldown > 0 ? `${activeVeh.fireCooldown.toFixed(1)}s` : `${atgmLeft}`
          );
          this._setText(this.ammoReserveEl, `/${maxAtgm} ATGM`);
          this._setText(
            this.fireModeEl,
            '[4] LASER-GUIDED GUN-ATGM (+20° LIMIT [LMB]) • [1] 120MM • [2] COAX • [3] +62° ROOF .50 HMG'
          );
        } else if (activeSlot === 1) {
          const coaxRds = activeVeh.ordnancePools?.slot1 ?? 1200;
          this._setText(this.ammoClipEl, activeVeh.coaxOverheated ? 'HOT' : `${coaxRds}`);
          this._setText(this.ammoReserveEl, '7.62 MG');
          this._setText(
            this.fireModeEl,
            aimingHighRws
              ? `🔼 ELEV +${elevDegNow}° (> +20° MANTLET) — HOLD [SPACE] OR PRESS [3] FOR +62° ROOF .50 AA HMG!`
              : '[2] 950 RPM 7.62MM COAX MG (-10°..+20° [LMB/SPACE]) • [1] 120MM • [3] +62° ROOF .50 HMG • [4] ATGM'
          );
        } else {
          this._setText(
            this.ammoClipEl,
            activeVeh.fireCooldown > 0
              ? `${activeVeh.fireCooldown.toFixed(1)}s`
              : tankShells !== null
              ? `${tankShells}`
              : 'RDY'
          );
          this._setText(
            this.ammoReserveEl,
            tankShells !== null ? `/${maxTankShells} SABOT` : 'SABOT'
          );
          this._setText(
            this.fireModeEl,
            aimingHighRws
              ? `🔼 ELEV +${elevDegNow}° (> +20° CANNON STOP) — HOLD [SPACE] OR PRESS [3] TO FIRE +62° ROOF .50 AA HMG!`
              : '[1] 120MM SABOT (+20° MAX [LMB]) • [2/SPACE] 7.62 COAX • [3] +62° ROOF .50 AA HMG • [4] ATGM'
          );
        }
      } else if (activeVeh.weaponType === 'autocannon') {
        const acShells =
          activeVeh.ordnancePools && typeof activeVeh.ordnancePools.slot0 === 'number'
            ? activeVeh.ordnancePools.slot0
            : null;
        if (activeSlot === 2) {
          const towLeft = activeVeh.ordnancePools?.slot2 ?? 6;
          const maxTow = activeVeh.maxOrdnancePools?.slot2 || 6;
          this._setText(
            this.ammoClipEl,
            activeVeh.fireCooldown > 0 ? `${activeVeh.fireCooldown.toFixed(1)}s` : `${towLeft}`
          );
          this._setText(this.ammoReserveEl, `/${maxTow} TOW`);
          this._setText(
            this.fireModeEl,
            '[3] WIRE-GUIDED TOW-2B / KORNET ATGM (STEERS TO CROSSHAIR [LMB]) • [1] 30MM'
          );
        } else {
          this._setText(
            this.ammoClipEl,
            activeSlot === 1 ? 'COAX' : acShells !== null ? `${acShells}` : '30MM'
          );
          this._setText(this.ammoReserveEl, activeSlot === 1 ? 'BELT' : '30MM HE');
          this._setText(
            this.fireModeEl,
            activeSlot === 1
              ? '[2] 950 RPM 7.62MM AP COAX [LMB / SPACE] • [1] 30MM • [3] TOW ATGM'
              : '[1] 460 M/S 30MM HE [LMB] • [2/SPACE] COAX MG • [3] WIRE-GUIDED TOW ATGM'
          );
        }
      } else {
        const hmgRds = activeVeh.ordnancePools?.slot0 ?? 400;
        const tMode = !activeVeh.isEmplacement ? activeVeh.transportTurretId || 'hmg' : 'hmg';
        if (tMode === 'mk19_agl') {
          this._setText(this.ammoClipEl, `${Math.floor(hmgRds / 2)}`);
          this._setText(this.ammoReserveEl, '40MM HE');
          this._setText(
            this.fireModeEl,
            activeVeh.team === 'RU'
              ? '💥 ROOF AGS-17 30MM AUTOMATIC GRENADE LAUNCHER [LMB]'
              : '💥 ROOF MK19 40MM AUTOMATIC GRENADE LAUNCHER [LMB]'
          );
        } else if (tMode === 'tow_atgm') {
          this._setText(this.ammoClipEl, `${Math.floor(hmgRds / 12)}`);
          this._setText(this.ammoReserveEl, 'ATGM');
          this._setText(
            this.fireModeEl,
            activeVeh.team === 'RU'
              ? '🚀 ROOF 9M133 KORNET ANTI-TANK MISSILE LAUNCHER [LMB]'
              : '🚀 ROOF BGM-71 TOW-2B ANTI-TANK MISSILE LAUNCHER [LMB]'
          );
        } else if (tMode === 'm134_minigun') {
          this._setText(this.ammoClipEl, `${hmgRds}`);
          this._setText(this.ammoReserveEl, '7.62 MINI');
          this._setText(this.fireModeEl, '🔥 ROOF M134 7.62MM ROTARY MINIGUN (1,450 RPM) [LMB]');
        } else {
          this._setText(this.ammoClipEl, `${hmgRds}`);
          this._setText(this.ammoReserveEl, '.50 AP-I');
          this._setText(this.fireModeEl, 'ROOF .50 CAL M2HB RWS (550 RPM AP-I • +60° ELEVATION)');
        }
      }
      if (this.magBarsRowEl) this.magBarsRowEl.innerHTML = '';
    } else if (cur) {
      this._setText(this.weaponNameEl, cur.def.shortName || cur.def.name);
      this._setText(this.ammoClipEl, cur.clip);
      this._setText(this.ammoReserveEl, cur.reserve);
      let fireModeStr;
      if (cur.def.type === 'stinger') {
        const sTgt = this.player.stingerLockedTarget || this.player.stingerTrackingTarget;
        const sPct = Math.round((this.player.stingerLockProgress || 0) * 100);
        fireModeStr = sTgt
          ? this.player.stingerLockedTarget
            ? `🔒 LOCKED — FIRE! • [3] RPG-7`
            : `📡 SEEKING (${sPct}%) • [3] RPG-7`
          : 'IR SAM • [3] RPG-7';
      } else if (cur.def.type === 'rpg') {
        fireModeStr = '85MM HEAT • [3] STINGER';
      } else if (cur.def.type === 'binoculars') {
        fireModeStr = '8X–24X • [LMB] PAINT • [J] CAS';
      } else if (cur.def.type === 'c4') {
        fireModeStr = '[LMB] THROW • [RMB] DETONATE';
      } else if (cur.def.type === 'medkit') {
        fireModeStr = 'HOLD [LMB] HEAL & BANDAGE';
      } else if (cur.def.type === 'ammocrate') {
        fireModeStr = '[LMB] DROP AMMO CRATE';
      } else if (cur.def.type === 'hammer') {
        fireModeStr = '[LMB] BUILD • [RMB] BREACH';
      } else if (cur.def.type === 'melee_sword') {
        const gDir = this.player.meleeGuardDir || 'RIGHT';
        fireModeStr = cur.def.isTwoHandedShield
          ? '🛡️ [RMB] WALL • [LMB] BASH'
          : `⚔️ ${gDir} • [RMB] BLOCK`;
      } else if (cur.def.isShotgun || (cur.def.pellets && cur.def.pellets > 1) || cur.def.activeShellBadge) {
        const shellBadge = cur.def.activeShellBadge || '🐚 00 BUCK';
        fireModeStr = `${shellBadge} • [B] SHELL`;
        if (this.fireModeEl && !this.fireModeEl._shotgunClickBound) {
          this.fireModeEl._shotgunClickBound = true;
          this.fireModeEl.style.cursor = 'pointer';
          this.fireModeEl.style.pointerEvents = 'auto';
          this.fireModeEl.addEventListener('click', (ev) => {
            ev.stopPropagation();
            const c = this.player?.currentWeapon?.();
            if (c?.def && (c.def.isShotgun || c.def.activeShellBadge)) {
              this.player?.cycleShotgunShellType?.();
            }
          });
        }
      } else {
        const modeTag = cur.def.auto ? 'AUTO' : cur.def.isBoltSniper ? 'BOLT' : 'SEMI';
        const calPart = (cur.def.caliber || '').split('•')[1]?.trim() || '';
        fireModeStr = calPart ? `${modeTag} • ${calPart}` : modeTag;
      }
      this._setText(this.fireModeEl, fireModeStr);
      this.updateMagBars(cur);
    }

    // Update Zeroing, Arrow/Optic Type, and Fortification Blueprint Badges (Compact & Context-Filtered)
    const isBowOrXbowActive = Boolean(
      (activeVeh && activeVeh.type === 'warhorse') ||
        (cur && cur.def && (cur.def.isBow || cur.def.isCrossbow))
    );
    const isNonRangedGadget = Boolean(
      !activeVeh &&
        cur?.def &&
        (cur.def.type === 'hammer' ||
          cur.def.type === 'medkit' ||
          cur.def.type === 'c4' ||
          cur.def.type === 'ammocrate' ||
          cur.def.type === 'melee_sword')
    );
    if (this.zeroBadgeEl) {
      this._setDisplay(this.zeroBadgeEl, isNonRangedGadget ? 'none' : '');
      if (!isNonRangedGadget) {
        const lrfTag = this.player.isExactLrfZero ? ' 🎯' : '';
        this._setText(
          this.zeroBadgeEl,
          isBowOrXbowActive
            ? `${this.player.zeroDistance || 50}m [X]`
            : `${this.player.zeroDistance}m${lrfTag} [X]`
        );
      }
    }
    if (this.cantedBadgeEl && (cur || (activeVeh && activeVeh.type === 'warhorse'))) {
      this._setDisplay(this.cantedBadgeEl, isNonRangedGadget ? 'none' : '');
      if (!isNonRangedGadget) {
        let cantedTxt;
        let cantedCol = '';
        if (isBowOrXbowActive) {
          const isFire = Boolean(this.player.fireArrowsActive);
          cantedTxt = isFire ? '🔥 Fire [V]' : '🏹 Bodkin [V]';
          cantedCol = isFire ? '#ff7f50' : '#7bed9f';
        } else if (!cur.def.opticType) {
          cantedTxt = '1× Iron';
        } else if (Array.isArray(cur.def.zoomLevels) && cur.def.zoomLevels.length > 1) {
          const zIdx = Math.min(cur.def.zoomLevels.length - 1, Math.max(0, this.player.opticZoomIndex || 0));
          cantedTxt = this.player.useCantedSight
            ? '1× Canted [V]'
            : `${cur.def.zoomLevels[zIdx]}× [V]`;
          cantedCol = '#00d2d3';
        } else if (cur.def.hasCantedSight) {
          cantedTxt = this.player.useCantedSight
            ? '1× Canted [V]'
            : `${cur.def.opticType.toUpperCase()} [V]`;
        } else {
          cantedTxt = cur.def.opticType.toUpperCase();
        }
        this._setText(this.cantedBadgeEl, cantedTxt);
        if (this.cantedBadgeEl._lastCol !== cantedCol) {
          this.cantedBadgeEl._lastCol = cantedCol;
          this.cantedBadgeEl.style.color = cantedCol;
        }
      }
    }
    if (this.blueprintBadgeEl) {
      const showBp = Boolean(!activeVeh && cur?.def?.type === 'hammer');
      this._setDisplay(this.blueprintBadgeEl, showBp ? '' : 'none');
      if (showBp) {
        const bpName =
          typeof this.player.getBlueprintName === 'function'
            ? this.player.getBlueprintName()
            : 'CHEST WALL';
        this._setText(this.blueprintBadgeEl, `🔨 ${bpName} [T]`);
      }
    }

    const selWepIndNameEl = this.el('selected-weapon-indicator-name');
    if (selWepIndNameEl) {
      // Always sync/hide the 3D-projected NOSE GUN / GUN BORE pipper on every HUD frame (including on-foot after exiting!)
    this.updateAircraftNoseBoresightPipper?.(
      activeVeh && !activeVeh.isSecretOmegaFlyer ? activeVeh : null
    );

    if (activeVeh && activeVeh.isSecretOmegaFlyer) {
        this.vehicleOverlayEl.classList.add('hidden');
        this.scopeOverlayEl.classList.add('hidden');
        if (airCockpitHudEl) airCockpitHudEl.classList.add('hidden');
        if (vehOrientPanelEl) vehOrientPanelEl.classList.add('hidden');
        if (this.vehicleVitalsRowEl) this.vehicleVitalsRowEl.classList.add('hidden');
        this.crosshairEl.style.opacity = '1';
      } else if (activeVeh && activeVeh.type === 'warhorse') {
        const wSlot = activeVeh.activeWeaponSlot || 0;
        const arrTag = this.player.fireArrowsActive ? '🔥 FIRE ARROWS' : 'BODKIN ARROWS';
        this._setText(
          selWepIndNameEl,
          wSlot === 1
            ? '[2] COUCHED CAVALRY LANCE (PRESS [1] FOR LONGBOW)'
            : `[1] ROYAL YEW LONGBOW (${arrTag} • [V] TOGGLE FIRE • [2] LANCE)`
        );
      } else if (activeVeh) {
        const vSlot = (activeVeh.activeWeaponSlot || 0) + 1;
        this._setText(selWepIndNameEl, `[VEHICLE SLOT ${vSlot}] ${activeVeh.name}`);
      } else if (cur && cur.def) {
        const sIdx = (this.player.currentSlotIndex || 0) + 1;
        const wId = cur.def.id;
        const eqSkin =
          wId === 'hammer'
            ? this.player.equippedHammerSkin
            : this.player.equippedWeaponSkins?.[wId];
        const skinSuffix =
          eqSkin === 'pure_gold'
            ? ' • ★ 24K GOLD'
            : eqSkin === 'pure_blue'
            ? ' • ★ SAPPHIRE BLUE'
            : eqSkin === 'karambit'
            ? ' • ★ KARAMBIT GOLD'
            : eqSkin === 'butterfly'
            ? ' • ★ BUTTERFLY SAPPHIRE'
            : '';
        this._setText(selWepIndNameEl, `[SLOT ${sIdx}] ${cur.def.name}${skinSuffix}`);
      }
    }

    for (let i = 0; i < 4; i++) {
      const slotEl = this.el(`slot-${i + 1}`);
      if (slotEl) {
        const isActiveSlot = i === this.player.currentSlotIndex && !activeVeh;
        if (slotEl.classList.contains('active') !== isActiveSlot) {
          slotEl.classList.toggle('active', isActiveSlot);
        }
        const sDef = this.player.slots[i]?.def;
        if (sDef) {
          const isEngSlot3 = i === 2 && this.player.role === 'engineer';
          const isRecSlot3 = i === 2 && this.player.role === 'recon' && (sDef.id === 'rangefinder_binos' || sDef.id === 'c4');
          const shortLbl = isEngSlot3
            ? `${sDef.shortName || sDef.name} [AT/AA]`
            : isRecSlot3
            ? `${sDef.shortName || sDef.name} [3:SWAP]`
            : sDef.shortName || sDef.name;
          const expectedText = `${i + 1}:${shortLbl}`;
          if (slotEl.dataset.label !== expectedText) {
            slotEl.dataset.label = expectedText;
            slotEl.innerHTML = `<span class="slot-key">${i + 1}</span><span class="slot-title">${shortLbl}</span><span class="slot-active-pill">▲ SELECTED</span>`;
          }
        }
      }
    }

    // Throttled HUD updates to eliminate 60Hz DOM layout thrashing & boost FPS
    this._rosterTimer -= dt;
    if (this._rosterTimer <= 0) {
      this._rosterTimer = UI.ROSTER_UPDATE_INTERVAL; // 4 Hz
      const remoteCount = this.network.remotePlayers.size;
      const activeAiCnt =
        typeof this.botManager.getActiveBotCount === 'function'
          ? this.botManager.getActiveBotCount()
          : this.botManager.bots.length;
      if (this.network && this.network.isMultiplayer()) {
        const netSum = this.network.getTransportSummary?.() || { label: 'MULTIPLAYER' };
        this.netLabelEl.textContent = `${netSum.label} [${this.network.roomCode}] • ${
          1 + remoteCount
        }P + ${activeAiCnt} AI`;
      } else {
        this.netLabelEl.textContent = `🎮 OFFLINE SOLO • ${1 + activeAiCnt} PLAYERS (1 YOU + ${activeAiCnt} AI)`;
      }
      this.updateCommandOrderHud();
      this.updateSquadRoster();
    }

    this._markerTimer -= dt;
    if (this._markerTimer <= 0) {
      this._markerTimer = UI.MARKER_UPDATE_INTERVAL; // 20 Hz
      this.updateWorldSpaceMarkers();
    }

    this._minimapTimer -= dt;
    if (this._minimapTimer <= 0) {
      this._minimapTimer = UI.MINIMAP_UPDATE_INTERVAL; // 15 Hz
      this.drawMinimap();
      const cmdModalVisible =
        typeof this.isCommandModalVisible === 'function'
          ? this.isCommandModalVisible()
          : Boolean(
              this.el('command-modal') &&
                !this.el('command-modal').classList.contains('hidden') &&
                this.el('command-modal').style.display !== 'none'
            );
      if (cmdModalVisible) {
        const cmdMapCanvas = this.el('cmd-tactical-map-canvas');
        if (cmdMapCanvas && cmdMapCanvas.offsetParent !== null) {
          this.drawCommandTacticalMap(cmdMapCanvas);
        }
      }
    }

    // Suppression visual overlay (Squad-style screen darkening when suppressed)
    this.updateSuppressionOverlay();

    // Enemy 4x Quad-Rail "Portable Sun" Flashlight Blinding Glare Overlay
    this.updateEnemyFlashlightGlareOverlay();

    // Compact Tactical Gear Status Pills (Spare Armor Plates, 40mm UGL, Laser/Flashlight, Tank Tow)
    this.updateTacticalGearStrip();

    // Kill streak HUD badge + War Crimes (Medics Killed) HUD badge + Forward Base Defender Buff badge
    this.updateKillStreakBadge();
    this.updateWarCrimeBadge();
    this.updateForwardBaseDefenseBadge();

    // Commander UAV HUD indicator
    this.updateUAVOverlay();

    // Commo Rose chat callout decay
    this.updateCommoCallout(dt);

    // Airstrike inbound countdown + Pilot Role-Matched Teammate Tasking Radio Card
    this.updateAirstrikeHUD();
    this.updatePilotSupportHud();
  },

  updateEnemyFlashlightGlareOverlay() {
    if (typeof document === 'undefined') return;
    const glare = Math.max(0, Math.min(1, this.player?.enemyFlashlightGlare || 0));
    if (!this._enemyFlashlightGlareEl) {
      if (glare < 0.02) return;
      const el = document.createElement('div');
      el.id = 'enemy-flashlight-glare';
      el.style.cssText =
        'position:fixed;inset:0;pointer-events:none;z-index:42;opacity:0;mix-blend-mode:screen;will-change:opacity,background;';
      document.body.appendChild(el);
      this._enemyFlashlightGlareEl = el;
    }
    if (glare < 0.02) {
      this._enemyFlashlightGlareEl.style.opacity = '0';
      return;
    }
    const sx = this.player?.enemyFlashlightGlareX ?? 50;
    const sy = this.player?.enemyFlashlightGlareY ?? 50;
    const coreRad = Math.round(10 + glare * 26);
    const haloRad = Math.round(32 + glare * 58);
    const washAlpha = (glare * 0.55).toFixed(3);
    this._enemyFlashlightGlareEl.style.opacity = Math.min(1, glare * 1.15).toFixed(3);
    this._enemyFlashlightGlareEl.style.background = `radial-gradient(circle at ${sx.toFixed(1)}% ${sy.toFixed(1)}%, rgba(255,255,255,1) 0%, rgba(255,252,232,0.96) ${coreRad}%, rgba(255,244,205,0.62) ${haloRad}%, rgba(255,250,235,${washAlpha}) 100%)`;
  },

  updateTacticalGearStrip() {
    if (typeof document === 'undefined' || !this.hudEl) return;
    let stripEl = this.el('tactical-gear-strip');
    if (!stripEl) {
      stripEl = document.createElement('div');
      stripEl.id = 'tactical-gear-strip';
      stripEl.style.cssText =
        "position:fixed;right:18px;bottom:146px;z-index:45;display:flex;gap:6px;pointer-events:none;font-family:'Rajdhani','Segoe UI',sans-serif;";
      this.hudEl.appendChild(stripEl);
      if (this._domCache) this._domCache.set('tactical-gear-strip', stripEl);
    }
    const p = this.player;
    if (!p || p.dead) {
      this._setDisplay(stripEl, 'none');
      return;
    }
    const pills = [];
    const activeVeh = p.activeVehicle;
    if (activeVeh && !activeVeh.isAircraft && !activeVeh.isEmplacement) {
      if (activeVeh.type === 'humvee' || activeVeh.type === 'car') {
        const tMode = activeVeh.transportTurretId || 'hmg';
        const tBadge =
          tMode === 'mk19_agl'
            ? '💥 MK19 40MM AGL'
            : tMode === 'tow_atgm'
            ? '🚀 TOW ATGM'
            : tMode === 'm134_minigun'
            ? '🔥 M134 MINIGUN'
            : '🔫 .50 CAL HMG';
        pills.push(
          `<span style="background:rgba(15,23,34,0.85);border:1px solid #ff9f43;color:#ff9f43;padding:2px 7px;border-radius:4px;font-size:11px;font-weight:800;">${tBadge}</span>`
        );
      }
      if (activeVeh._towedVehicle) {
        pills.push(`<span style="background:rgba(15,23,34,0.85);border:1px solid #ffd32a;color:#ffd32a;padding:2px 7px;border-radius:4px;font-size:11px;font-weight:800;">🔗 TOWING [T] RELEASE</span>`);
      } else {
        pills.push(`<span style="background:rgba(15,23,34,0.72);border:1px solid rgba(255,255,255,0.22);color:#cbd5e1;padding:2px 7px;border-radius:4px;font-size:11px;font-weight:700;">🔗 TOW [T] • 🔧 REPAIR [R]</span>`);
      }
    } else if (!activeVeh) {
      const sparePlates = p.spareArmorPlates || 0;
      pills.push(
        `<span style="background:rgba(15,23,34,0.82);border:1px solid ${sparePlates > 0 ? '#48dbfb' : 'rgba(255,255,255,0.18)'};color:${sparePlates > 0 ? '#48dbfb' : '#94a3b8'};padding:2px 7px;border-radius:4px;font-size:11px;font-weight:800;">🛡️ PLATES ${sparePlates}/3 [⇧F]</span>`
      );
      const cur = p.currentWeapon?.();
      const def = cur?.def;
      if (def?.hasUgLauncher) {
        const maxU = def.uglMaxRounds || 3;
        const leftU = cur.uglRounds !== undefined ? cur.uglRounds : maxU;
        pills.push(
          `<span style="background:rgba(15,23,34,0.82);border:1px solid #ff9f43;color:#ff9f43;padding:2px 7px;border-radius:4px;font-size:11px;font-weight:800;">💥 40MM ${leftU}/${maxU} [⇧G]</span>`
        );
      }
      if (def?.hasLaser || def?.hasFlashlight) {
        const on = p.tacticalRailEnabled !== false;
        const icon = def.hasFlashlight ? ((def.flashlightCount || 1) >= 4 ? '☀️ 4×SUN' : '🔦 LIGHT') : '🔴 LASER';
        pills.push(
          `<span style="background:rgba(15,23,34,0.82);border:1px solid ${on ? '#39ff88' : 'rgba(255,255,255,0.2)'};color:${on ? '#39ff88' : '#94a3b8'};padding:2px 7px;border-radius:4px;font-size:11px;font-weight:800;">${icon} ${on ? 'ON' : 'OFF'} [⇧L]</span>`
        );
      }
    }
    const html = pills.join('');
    if (this._lastTacticalStripHtml !== html) {
      this._lastTacticalStripHtml = html;
      stripEl.innerHTML = html;
    }
    this._setDisplay(stripEl, pills.length ? 'flex' : 'none');
  },

  /**
   * Dedicated Visual Aircraft Cockpit Flight Instrument Cluster (`#aircraft-cockpit-hud`):
   * - Analog + Digital Airspeed Indicator (Speedometer Dial + Rotating Needle + Cruise Bug + Throttle Bar)
   * - Turn Coordinator (Banking Miniature Aircraft Silhouette + Standard-Rate Turn Marks)
   * - Slip / Skid Inclinometer ("Ball-in-Curved-Tube" that shifts left/right with slip & skid forces)
   * - Artificial Horizon (ADI Pitch/Roll Sphere) + Vertical Altimeter & VSI Bars
   * - Visual Ordnance Pylon & Countermeasure Strip ([1], [2], [3], [X])
   */
  updateAircraftCockpitHud(v, dt = 0.016) {
    if (!v || !v.isAircraft) return;
    // Throttle SVG transform & MFD 2D canvas redraws to ~30 Hz so uncapped 200+ FPS never thrashes browser SVG layout!
    this._airCockpitHudAccum = (this._airCockpitHudAccum || 0) + dt;
    if (this._airCockpitHudAccum < 0.032 && this._lastAirCockpitVeh === v) {
      return;
    }
    const hudDt = Math.min(0.1, this._airCockpitHudAccum || dt);
    this._airCockpitHudAccum = 0;
    this._lastAirCockpitVeh = v;
    dt = hudDt;

    // Bind interactive pylon click handlers once
    if (!this._airCockpitPylonsBound) {
      this._airCockpitPylonsBound = true;
      [0, 1, 2].forEach((slotIdx) => {
        const pEl = this.el(`air-pylon-${slotIdx + 1}`);
        if (pEl) {
          pEl.style.cursor = 'pointer';
          pEl.addEventListener('click', (ev) => {
            ev.stopPropagation();
            if (this.player?.activeVehicle?.isAircraft) {
              this.player.activeVehicle.activeWeaponSlot = slotIdx;
            }
          });
        }
      });
      const cmEl = this.el('air-pylon-cm');
      if (cmEl) {
        cmEl.style.cursor = 'pointer';
        cmEl.addEventListener('click', (ev) => {
          ev.stopPropagation();
          this.player?.activateVehicleCountermeasure?.();
        });
      }
    }

    const aRole = v.aircraftRole || v.type || 'fighter';
    const isWright = aRole === 'wright_flyer';
    const isB2 = aRole === 'b2_spirit';
    const isCas = aRole === 'cas';
    const isGunship = aRole === 'gunship';
    const isHeliTransport = aRole === 'heli_transport';
    const isHeliAttack = aRole === 'heli_attack';
    const isHeli = Boolean(v.isHelicopter || isHeliTransport || isHeliAttack);

    // 1. Header Bar: Aircraft Tail Badge, Airframe Integrity Bar & Heading / G-Load Pill
    const iconEl = this.el('air-hud-icon');
    const modelEl = this.el('air-hud-model');
    if (iconEl) {
      iconEl.textContent = isHeli ? '🚁' : isWright ? '🪁' : isB2 ? '🦇' : isGunship ? '🛸' : '✈️';
    }
    if (modelEl) {
      modelEl.textContent = isHeliAttack
        ? v.team === 'RU'
          ? 'KA-52 ALLIGATOR'
          : 'AH-64E APACHE'
        : isHeliTransport
        ? v.team === 'RU'
          ? 'MI-8AMTSH TERMINATOR'
          : 'UH-60M BLACK HAWK'
        : isWright
        ? v.team === 'RU'
          ? '1913 ILYA MUROMETS'
          : '1903 WRIGHT FLYER I'
        : isB2
        ? v.team === 'RU'
          ? 'TUPOLEV PAK DA'
          : 'B-2A SPIRIT STEALTH'
        : isCas
        ? v.team === 'RU'
          ? 'SU-25SM FROGFOOT'
          : 'A-10C WARTHOG'
        : isGunship
        ? v.team === 'RU'
          ? 'TU-95MS GUNSHIP'
          : 'AC-130J GHOSTRIDER'
        : v.team === 'RU'
        ? 'SU-57 FELON'
        : 'F-15EX EAGLE';
    }

    const rawHpPct = v.isShotDown
      ? 0
      : Math.max(0, Math.min(100, Math.round(((v.hp || 0) / (v.maxHp || 1500)) * 100)));
    let airframePct = rawHpPct;
    let worstPartTag = '';
    let worstPartPct = 100;
    if (!v.isShotDown && v.airframeParts) {
      const ap = v.airframeParts;
      const partEntries = [
        ['ENG', ap.engines ?? 100],
        ['L.WING', ap.leftWing ?? 100],
        ['R.WING', ap.rightWing ?? 100],
        ['TAIL', ap.tail ?? 100],
        ['RADAR', ap.avionics ?? 100],
        ['CANOPY', ap.cockpit ?? 100]
      ];
      let sumPct = 0;
      for (let pi = 0; pi < partEntries.length; pi++) {
        const [lbl, val] = partEntries[pi];
        sumPct += val;
        if (val < worstPartPct) {
          worstPartPct = val;
          worstPartTag = lbl;
        }
      }
      const avgPartPct = sumPct / partEntries.length;
      const structuralPct = Math.round(avgPartPct * 0.62 + worstPartPct * 0.38);
      airframePct = Math.min(rawHpPct, structuralPct);
    }
    const barSeverityPct = Math.min(
      airframePct,
      worstPartPct <= 30 ? 24 : worstPartPct <= 65 ? 52 : airframePct
    );
    const hpFillEl = this.el('air-hud-hp-fill');
    const hpValEl = this.el('air-hud-hp-val');
    if (hpFillEl) {
      hpFillEl.style.width = `${airframePct}%`;
      hpFillEl.style.background =
        barSeverityPct > 65
          ? 'linear-gradient(90deg, #27ae60, #2ecc71)'
          : barSeverityPct > 30
          ? 'linear-gradient(90deg, #e67e22, #f1c40f)'
          : 'linear-gradient(90deg, #c0392b, #ff4757)';
      if (hpFillEl.parentElement) {
        hpFillEl.parentElement.style.borderColor =
          barSeverityPct > 65
            ? 'rgba(46, 204, 113, 0.45)'
            : barSeverityPct > 30
            ? 'rgba(241, 196, 15, 0.55)'
            : 'rgba(255, 71, 87, 0.72)';
      }
    }
    if (hpValEl) {
      const dmgSuffix =
        !v.isShotDown && worstPartPct < 75 && worstPartTag
          ? ` • ${worstPartPct <= 30 ? '⚠️' : ''}${worstPartTag} ${Math.round(worstPartPct)}%`
          : '';
      hpValEl.textContent = v.isShotDown ? 'MAYDAY' : `${airframePct}%${dmgSuffix}`;
      hpValEl.style.color =
        barSeverityPct > 65 ? '#7bed9f' : barSeverityPct > 30 ? '#f1c40f' : '#ff6b6b';
    }

    const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
    let hdgDeg = Math.round(((-(v.yaw || 0) * 180) / Math.PI) % 360);
    if (hdgDeg < 0) hdgDeg += 360;
    const hdgDirStr = dirs[Math.round(hdgDeg / 45) % 8];

    // Load factor G-force from bank angle (1 / cos(roll)) + pitch rate
    const rollRad = v.roll || 0;
    const pitchRad = v.pitch || 0;
    const gLoad = Math.min(
      9.0,
      Math.max(0.5, 1.0 / Math.max(0.22, Math.cos(Math.min(1.25, Math.abs(rollRad)))) + Math.max(0, pitchRad * 1.4))
    );
    const hdgPillEl = this.el('air-hud-hdg-pill');
    if (hdgPillEl) {
      hdgPillEl.textContent = v.isShotDown
        ? '🚨 SHOT DOWN — PRESS [E] EJECT!'
        : !isHeli && v.isStalling
        ? '⚠️ STALL — HOLD [W] & NOSE DOWN!'
        : isHeli && v.heliHoverHold
        ? `🚁 HOVER HOLD [R] • HDG ${String(hdgDeg).padStart(3, '0')}° ${hdgDirStr}`
        : `HDG ${String(hdgDeg).padStart(3, '0')}° ${hdgDirStr} • ${gLoad.toFixed(1)}G`;
      hdgPillEl.style.color = v.isShotDown || (!isHeli && v.isStalling) ? '#ff6b6b' : isHeli && v.heliHoverHold ? '#00ffcc' : '';
    }

    // 2. Per-Aircraft Realistic Speedometer Envelope & Dynamic SVG Arcs
    const spdMs = Math.max(0, v.forwardSpeed || 0);
    const kmh = Math.round(spdMs * 3.6);
    const kts = Math.round(spdMs * 1.94384);
    const mach = (spdMs / 340.3).toFixed(2);
    const scaleMaxKmh = isHeli
      ? 360
      : isWright
      ? kmh <= 115
        ? 120
        : 900
      : isGunship
      ? 300
      : isCas
      ? 420
      : isB2 || aRole === 'bomber'
      ? 600
      : 720;

    const minKmh = isHeli ? 0 : (v.minSpeed || 30) * 3.6;
    const cruiseKmh = (v.speed || 62) * 3.6;
    const maxKmh = (v.maxSpeed || 96) * 3.6;
    const asiArcSig = `${aRole}_${scaleMaxKmh}_${Math.round(minKmh)}_${Math.round(maxKmh)}`;

    if (this._lastAsiScaleSig !== asiArcSig) {
      this._lastAsiScaleSig = asiArcSig;
      const step = scaleMaxKmh / 6;
      for (let i = 0; i <= 6; i++) {
        const lblEl = this.el(`asi-lbl-${i}`);
        if (lblEl) lblEl.textContent = String(Math.round(i * step));
      }
      const makeArc = (deg0, deg1) => {
        const a0 = Math.max(-120, Math.min(120, deg0));
        const a1 = Math.max(a0 + 1, Math.min(120, deg1));
        const r0 = ((a0 - 90) * Math.PI) / 180;
        const r1 = ((a1 - 90) * Math.PI) / 180;
        const x0 = (65 + 48 * Math.cos(r0)).toFixed(1);
        const y0 = (65 + 48 * Math.sin(r0)).toFixed(1);
        const x1 = (65 + 48 * Math.cos(r1)).toFixed(1);
        const y1 = (65 + 48 * Math.sin(r1)).toFixed(1);
        const largeArc = a1 - a0 > 180 ? 1 : 0;
        return `M ${x0} ${y0} A 48 48 0 ${largeArc} 1 ${x1} ${y1}`;
      };
      const stallDeg = -120 + Math.min(0.45, Math.max(0.05, minKmh / scaleMaxKmh)) * 240;
      const greenEndDeg = -120 + Math.min(0.85, Math.max(0.32, (cruiseKmh * 1.18) / scaleMaxKmh)) * 240;
      const yellowEndDeg = -120 + Math.min(0.95, Math.max(0.55, (maxKmh * 0.9) / scaleMaxKmh)) * 240;
      const maxArcDeg = -120 + Math.min(1.0, Math.max(0.68, maxKmh / scaleMaxKmh)) * 240;
      this.el('asi-arc-stall')?.setAttribute('d', makeArc(-120, stallDeg));
      this.el('asi-arc-green')?.setAttribute('d', makeArc(stallDeg, greenEndDeg));
      this.el('asi-arc-yellow')?.setAttribute('d', makeArc(greenEndDeg, yellowEndDeg));
      this.el('asi-arc-ab')?.setAttribute('d', makeArc(yellowEndDeg, Math.max(yellowEndDeg + 6, maxArcDeg)));
    }

    // Rotate Speedometer Needle (-120° at 0 km/h to +120° at scaleMaxKmh)
    const asiNeedleEl = this.el('air-asi-needle');
    if (asiNeedleEl) {
      const needleFrac = Math.max(0, Math.min(1.04, kmh / scaleMaxKmh));
      const needleDeg = -120 + needleFrac * 240;
      asiNeedleEl.setAttribute('transform', `rotate(${needleDeg.toFixed(1)} 65 65)`);
    }

    // Rotate Cruise Speed Bug on outer dial rim
    const cruiseBugEl = this.el('air-asi-cruise-bug');
    if (cruiseBugEl) {
      const cruiseDeg = -120 + Math.max(0, Math.min(1, cruiseKmh / scaleMaxKmh)) * 240;
      cruiseBugEl.setAttribute('transform', `rotate(${cruiseDeg.toFixed(1)} 65 65)`);
    }

    const wHeld = Boolean(this.player?.keys?.['KeyW']);
    const sHeld = Boolean(this.player?.keys?.['KeyS']);
    const heliEasyMode = Boolean(isHeli && this.player?.aircraftCollisionAvoidance !== false);
    const heliClimbHeld = Boolean(
      isHeli &&
        (this.player?.keys?.['Space'] ||
          this.player?.keys?.['KeyQ'] ||
          this.player?.keys?.['ArrowUp'] ||
          (!heliEasyMode && wHeld))
    );
    const heliDescHeld = Boolean(
      isHeli &&
        (this.player?.keys?.['ControlLeft'] ||
          this.player?.keys?.['ControlRight'] ||
          this.player?.keys?.['KeyZ'] ||
          this.player?.keys?.['ArrowDown'] ||
          (!heliEasyMode && sHeld))
    );

    const asiKmhEl = this.el('air-asi-kmh');
    const asiKtsEl = this.el('air-asi-kts');
    const asiMachEl = this.el('air-asi-mach');
    if (asiKmhEl) {
      asiKmhEl.textContent = String(kmh).padStart(3, '0');
      asiKmhEl.setAttribute(
        'fill',
        v.isShotDown || (!isHeli && (v.isStalling || kmh <= minKmh * 1.06))
          ? '#ff4757'
          : wHeld || kmh >= maxKmh * 0.92
          ? '#00d2d3'
          : '#7bed9f'
      );
    }
    if (asiKtsEl) {
      asiKtsEl.textContent = `${kts}KT`;
    }
    if (asiMachEl) {
      const stateTag = v.isShotDown
        ? '🚨 EJECT [E]'
        : isHeli
        ? v.heliHoverHold
          ? '🚁 HOVER LOCK [R]'
          : heliClimbHeld
          ? `▲ CLIMB (${heliEasyMode ? 'EASY' : 'SIM'})`
          : heliDescHeld
          ? `▼ LAND (${heliEasyMode ? 'EASY' : 'SIM'})`
          : kmh < 18
          ? `🚁 HOVER (${heliEasyMode ? 'EASY [G]' : 'SIM [G]'})`
          : `CRUISE (${heliEasyMode ? 'EASY [G]' : 'SIM [G]'})`
        : v.isStalling || kmh <= minKmh * 1.06
        ? '⚠️ STALL'
        : wHeld || kmh >= maxKmh * 0.92
        ? isWright
          ? '⚡ MAX SPOOL'
          : '⚡ AB/WEP'
        : sHeld
        ? '🛑 BRAKE'
        : 'CRUISE';
      asiMachEl.textContent = isHeli ? stateTag : `M ${mach} • ${stateTag}`;
      asiMachEl.setAttribute(
        'fill',
        v.isShotDown || (!isHeli && (v.isStalling || kmh <= minKmh * 1.06))
          ? '#ff6b6b'
          : wHeld || (isHeli && v.heliHoverHold)
          ? '#00d2d3'
          : sHeld
          ? '#f39c12'
          : '#f1c40f'
      );
    }

    // Vertical Throttle Bar (0% to 100%)
    const spdSpan = Math.max(1, maxKmh - minKmh * 0.6);
    const rawThrPct =
      typeof v.throttle === 'number'
        ? Math.round(v.throttle * 100)
        : Math.round(((kmh - minKmh * 0.6) / spdSpan) * 100);
    const thrPct = Math.max(4, Math.min(100, rawThrPct));
    const thrFillEl = this.el('air-thr-fill');
    const thrValEl = this.el('air-thr-val');
    if (thrFillEl) {
      thrFillEl.style.height = `${thrPct}%`;
      thrFillEl.style.background = wHeld
        ? 'linear-gradient(180deg, #00d2d3 0%, #48dbfb 50%, #2ecc71 100%)'
        : sHeld
        ? 'linear-gradient(180deg, #f39c12 0%, #e67e22 100%)'
        : 'linear-gradient(180deg, #2ecc71 0%, #27ae60 100%)';
    }
    if (thrValEl) {
      thrValEl.textContent = wHeld ? 'AB' : `${thrPct}%`;
      thrValEl.style.color = wHeld ? '#00d2d3' : sHeld ? '#f39c12' : '#7bed9f';
    }

    // 2B. Analog Engine RPM / %N1 Tachometer Meter (`#air-rpm-svg` right beside Speedometer!)
    const targetRpmPct = v.isShotDown
      ? 0
      : wHeld
      ? isWright || isGunship
        ? 102
        : 108
      : sHeld
      ? 32
      : Math.max(46, Math.min(98, 44 + (spdMs / Math.max(1, v.maxSpeed || 95)) * 54));
    this._smoothedAirRpmPct =
      typeof this._smoothedAirRpmPct === 'number' && this._lastRpmVeh === v
        ? this._smoothedAirRpmPct + (targetRpmPct - this._smoothedAirRpmPct) * Math.min(1, dt * 6.5)
        : targetRpmPct;
    this._lastRpmVeh = v;

    const rpmPctRound = Math.max(0, Math.round(this._smoothedAirRpmPct));
    const rpmNeedleEl = this.el('air-rpm-needle');
    if (rpmNeedleEl) {
      const rpmNeedleDeg = -120 + Math.max(0, Math.min(1.0, this._smoothedAirRpmPct / 110)) * 240;
      rpmNeedleEl.setAttribute('transform', `rotate(${rpmNeedleDeg.toFixed(1)} 65 65)`);
    }
    const rpmUnitLblEl = this.el('air-rpm-unit-lbl');
    if (rpmUnitLblEl) {
      this._setText(rpmUnitLblEl, isHeli ? 'ROTOR %' : isWright ? 'PROP RPM' : isGunship ? 'TRBPRP %' : 'N1 ×10%');
    }
    const rpmPctEl = this.el('air-rpm-pct');
    if (rpmPctEl) {
      const rpmModeSuffix = v.isShotDown
        ? 'FAIL'
        : isHeli
        ? 'NR'
        : rpmPctRound > 100
        ? 'WEP/AB'
        : isGunship || isWright
        ? 'PROP'
        : 'N1';
      this._setText(rpmPctEl, v.isShotDown ? '0% FAIL' : `${rpmPctRound}% ${rpmModeSuffix}`);
      rpmPctEl.setAttribute(
        'fill',
        v.isShotDown ? '#ff4757' : rpmPctRound > 100 ? '#ff6b81' : rpmPctRound >= 90 ? '#f1c40f' : '#ff9f43'
      );
    }
    const rpmNumEl = this.el('air-rpm-num');
    if (rpmNumEl) {
      const maxNominalRpm = isHeli ? 275 : isWright ? 1450 : isGunship ? 2200 : isCas ? 7600 : 8800;
      const actualRpm = Math.round((this._smoothedAirRpmPct / 100) * maxNominalRpm);
      this._setText(rpmNumEl, `${actualRpm.toLocaleString()} RPM`);
      rpmNumEl.setAttribute('fill', v.isShotDown ? '#ff6b6b' : wHeld ? '#00d2d3' : '#7bed9f');
    }

    // 3. Turn Coordinator & Slip/Skid Inclinometer ("Step on the Ball")
    let rawYawRate = 0;
    if (this._lastAirHudVeh === v && typeof this._lastAirHudYaw === 'number' && dt > 0.0005) {
      let dYaw = (v.yaw || 0) - this._lastAirHudYaw;
      while (dYaw > Math.PI) dYaw -= Math.PI * 2;
      while (dYaw < -Math.PI) dYaw += Math.PI * 2;
      rawYawRate = dYaw / Math.max(0.004, Math.min(0.1, dt));
    }
    this._lastAirHudVeh = v;
    this._lastAirHudYaw = v.yaw || 0;
    this._smoothedYawRate =
      (this._smoothedYawRate || 0) + (rawYawRate - (this._smoothedYawRate || 0)) * Math.min(1, dt * 8.5);

    // Bank angle in degrees (negative = left wing down on cockpit dial, positive = right wing down)
    const bankDeg = Math.round(((-rollRad * 180) / Math.PI));
    const turnRateDegPerSec = Math.round(((-this._smoothedYawRate * 180) / Math.PI));
    const tcPlaneAngle = Math.max(-38, Math.min(38, bankDeg * 0.65 + turnRateDegPerSec * 0.28));

    const tcPlaneEl = this.el('air-tc-plane');
    if (tcPlaneEl) {
      const tcKind = isHeli ? 'heli' : isB2 ? 'b2' : isWright ? 'wright' : 'plane';
      if (this._lastAirTcKind !== tcKind) {
        this._lastAirTcKind = tcKind;
        if (isHeli) {
          tcPlaneEl.innerHTML = `
            <line x1="25" y1="42" x2="105" y2="42" stroke="#ffffff" stroke-width="2.8" stroke-linecap="round" />
            <line x1="65" y1="42" x2="65" y2="48" stroke="#dfe6e9" stroke-width="2.4" stroke-linecap="round" />
            <rect x="56" y="48" width="18" height="12" rx="5.5" fill="#f1c40f" stroke="#111" stroke-width="1.3" />
            <rect x="59" y="50" width="12" height="5" rx="2" fill="#48dbfb" opacity="0.88" />
            <path d="M 52 65 L 78 65 M 58 60 L 56 65 M 72 60 L 74 65" fill="none" stroke="#dfe6e9" stroke-width="1.9" stroke-linecap="round" />
          `;
        } else if (isB2) {
          tcPlaneEl.innerHTML = `
            <path d="M 22 57 L 54 51 L 65 48 L 76 51 L 108 57 L 76 56 L 65 58 L 54 56 Z" fill="rgba(0, 210, 211, 0.35)" stroke="#00d2d3" stroke-width="2.2" stroke-linejoin="round" />
            <circle cx="65" cy="53" r="3.2" fill="#f1c40f" stroke="#111" stroke-width="1" />
          `;
        } else if (isWright) {
          tcPlaneEl.innerHTML = `
            <line x1="26" y1="46" x2="104" y2="46" stroke="#ffeaa7" stroke-width="2.6" stroke-linecap="round" />
            <line x1="26" y1="58" x2="104" y2="58" stroke="#ffeaa7" stroke-width="2.6" stroke-linecap="round" />
            <line x1="38" y1="46" x2="38" y2="58" stroke="#f39c12" stroke-width="1.4" />
            <line x1="54" y1="46" x2="54" y2="58" stroke="#f39c12" stroke-width="1.4" />
            <line x1="76" y1="46" x2="76" y2="58" stroke="#f39c12" stroke-width="1.4" />
            <line x1="92" y1="46" x2="92" y2="58" stroke="#f39c12" stroke-width="1.4" />
            <circle cx="65" cy="54" r="4" fill="#f1c40f" stroke="#111" stroke-width="1.2" />
          `;
        } else {
          tcPlaneEl.innerHTML = `
            <path d="M 25 50 L 29 54 L 101 54 L 105 50" fill="none" stroke="#ffffff" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" />
            <line x1="52" y1="45" x2="78" y2="45" stroke="#dfe6e9" stroke-width="1.8" stroke-linecap="round" />
            <line x1="65" y1="37" x2="65" y2="54" stroke="#ffffff" stroke-width="2.8" stroke-linecap="round" />
            <circle cx="65" cy="54" r="5.2" fill="#f1c40f" stroke="#111" stroke-width="1.4" />
            <circle cx="65" cy="54" r="1.8" fill="#111" />
          `;
        }
      }
      tcPlaneEl.setAttribute('transform', `rotate(${tcPlaneAngle.toFixed(1)} 65 54)`);
    }
    const tcRateValEl = this.el('air-tc-rate-val');
    if (tcRateValEl) {
      const bankSide = bankDeg < -2 ? 'L' : bankDeg > 2 ? 'R' : 'LVL';
      tcRateValEl.textContent = `${Math.abs(bankDeg)}° ${bankSide} • ${Math.abs(turnRateDegPerSec)}°/S`;
    }

    // Slip / Skid Ball Physics inside the Curved Inclinometer Glass Tube:
    // - Coordinated turn rate for current bank angle: sin(roll) * turnRate * 1.15
    // - Uncoordinated yaw demand (yawDiff or A/D rudder input) creates centrifugal SKID toward outside of turn
    // - Banking without matching turn rate creates gravitational SLIP toward inside (low wing) of turn
    let yawDiff = (this.player?.yaw || 0) - (v.yaw || 0);
    while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
    while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
    const bankKey = (this.player?.keys?.['KeyA'] ? 1 : 0) - (this.player?.keys?.['KeyD'] ? 1 : 0);
    const coordYawRate = Math.sin(rollRad) * (v.turnRate || 1.35) * 1.15;

    const rawSlipBall = Math.max(
      -1,
      Math.min(
        1,
        (this._smoothedYawRate - coordYawRate * 0.82) * 0.95 +
          yawDiff * 1.35 +
          bankKey * 0.35 -
          Math.sin(rollRad) * 0.32
      )
    );
    this._smoothedSlipBall =
      (this._smoothedSlipBall || 0) + (rawSlipBall - (this._smoothedSlipBall || 0)) * Math.min(1, dt * 7.5);

    const slipBallEl = this.el('air-slip-ball');
    if (slipBallEl) {
      const ballDx = this._smoothedSlipBall * 24;
      const ballDy = -(this._smoothedSlipBall * this._smoothedSlipBall) * 5.2;
      slipBallEl.setAttribute('transform', `translate(${ballDx.toFixed(1)}, ${ballDy.toFixed(1)})`);
    }

    const slipStatusEl = this.el('air-slip-status');
    if (slipStatusEl) {
      const absBall = Math.abs(this._smoothedSlipBall);
      if (absBall <= 0.16) {
        slipStatusEl.textContent = '● COORDINATED';
        slipStatusEl.setAttribute('fill', '#2ecc71');
      } else {
        const isSlip =
          (rollRad > 0.06 && this._smoothedSlipBall < -0.16) ||
          (rollRad < -0.06 && this._smoothedSlipBall > 0.16);
        const dirArrow = this._smoothedSlipBall < 0 ? '◄ ' : ' ►';
        const label = isSlip ? 'SLIP' : 'SKID';
        slipStatusEl.textContent =
          this._smoothedSlipBall < 0 ? `${dirArrow}${label} (STEP L)` : `${label} (STEP R)${dirArrow}`;
        slipStatusEl.setAttribute('fill', isSlip ? '#f1c40f' : '#ff6b6b');
      }
    }

    // 4. Artificial Horizon (ADI Sphere) + Altimeter & Vertical Speed (VSI)
    const adiRollGroup = this.el('air-adi-roll-group');
    const adiPitchGroup = this.el('air-adi-pitch-group');
    if (adiRollGroup) {
      adiRollGroup.setAttribute('transform', `rotate(${(-bankDeg).toFixed(1)} 56 58)`);
    }
    if (adiPitchGroup) {
      const pitchDeg = (pitchRad * 180) / Math.PI;
      const pitchPx = Math.max(-30, Math.min(30, pitchDeg * 0.65));
      adiPitchGroup.setAttribute('transform', `translate(0, ${pitchPx.toFixed(1)})`);
    }

    const groundY = this.world ? this.world.getGroundHeightAt(v.pos.x, v.pos.z) : 0;
    const altAgl = Math.max(0, Math.round(v.pos.y - groundY));
    const vsiMs = Math.round(v.velVector ? v.velVector.y : Math.sin(pitchRad) * spdMs);
    const vsiStr = `${vsiMs >= 0 ? '+' : ''}${vsiMs}M/S`;

    const adiFooterEl = this.el('air-adi-footer');
    const ceilM = v.serviceCeilingM || 15000;
    if (adiFooterEl) {
      adiFooterEl.textContent =
        altAgl >= 2500
          ? `ALT ${(altAgl / 1000).toFixed(2)}KM / CEIL ${(ceilM / 1000).toFixed(1)}KM • ${vsiStr}`
          : `ALT ${altAgl}M • VSI ${vsiStr}`;
    }
    const altFillEl = this.el('air-alt-fill');
    if (altFillEl) {
      const barRefM = altAgl > 1000 ? ceilM : 1000;
      const altPct = Math.max(4, Math.min(100, Math.round((altAgl / Math.max(350, barRefM)) * 100)));
      altFillEl.style.height = `${altPct}%`;
    }
    const altValEl = this.el('air-alt-val');
    if (altValEl) {
      altValEl.textContent = altAgl >= 10000 ? `${(altAgl / 1000).toFixed(1)}KM` : `${altAgl}M`;
    }
    const vsiValEl = this.el('air-vsi-val');
    if (vsiValEl) {
      vsiValEl.textContent = altAgl < 28 ? '🦇 MASK' : vsiStr;
      vsiValEl.style.color = altAgl < 28 ? '#00ffcc' : vsiMs > 2 ? '#7bed9f' : vsiMs < -8 ? '#ff7675' : '#bdc3c7';
    }

    // 4A-2. Side-Elevation Climb / Dive Aircraft Profile (`#air-pitch-profile-svg` vs. Horizontal 0° Line!)
    const profGroupEl = this.el('air-profile-plane-group');
    const profShapeEl = this.el('air-profile-shape');
    const profFooterEl = this.el('air-profile-footer');
    if (profShapeEl && this._lastAirProfileRole !== aRole) {
      this._lastAirProfileRole = aRole;
      if (isB2) {
        profShapeEl.innerHTML = `
          <polygon points="24,57 34,53 56,50 74,53 85,56 72,58 46,59" fill="rgba(0,210,211,0.36)" stroke="#00d2d3" stroke-width="1.6" stroke-linejoin="round"/>
          <path d="M 58 50 Q 65 47 71 52 Z" fill="#81ecec" opacity="0.85"/>
        `;
      } else if (isGunship) {
        profShapeEl.innerHTML = `
          <polygon points="24,58 22,42 32,43 37,52 72,52 83,56 80,60 34,60" fill="rgba(241,196,15,0.36)" stroke="#f1c40f" stroke-width="1.5" stroke-linejoin="round"/>
          <line x1="48" y1="51" x2="66" y2="51" stroke="#ffeaa7" stroke-width="2.4"/>
          <rect x="74" y="53" width="6" height="3" fill="#81ecec" opacity="0.85"/>
        `;
      } else if (isHeli) {
        profShapeEl.innerHTML = `
          <line x1="30" y1="42" x2="86" y2="42" stroke="#7bed9f" stroke-width="2.2" stroke-linecap="round"/>
          <line x1="58" y1="42" x2="58" y2="49" stroke="#dfe6e9" stroke-width="2"/>
          <polygon points="22,52 24,45 28,46 30,52 46,52 51,48 68,48 80,55 76,61 48,61 44,56 26,56" fill="rgba(46,204,113,0.34)" stroke="#7bed9f" stroke-width="1.5" stroke-linejoin="round"/>
          <path d="M 64 50 L 76 55 L 64 56 Z" fill="#48dbfb" opacity="0.88"/>
          <circle cx="24" cy="49" r="3.6" fill="none" stroke="#f1c40f" stroke-width="1.2"/>
          <path d="M 48 65 L 75 65 M 54 61 L 52 65 M 69 61 L 71 65" fill="none" stroke="#dfe6e9" stroke-width="1.4" stroke-linecap="round"/>
        `;
      } else if (isWright) {
        profShapeEl.innerHTML = `
          <line x1="26" y1="56" x2="80" y2="56" stroke="#f39c12" stroke-width="2"/>
          <line x1="44" y1="49" x2="72" y2="49" stroke="#ffeaa7" stroke-width="2.2"/>
          <line x1="44" y1="59" x2="72" y2="59" stroke="#ffeaa7" stroke-width="2.2"/>
          <line x1="50" y1="49" x2="50" y2="59" stroke="#d35400" stroke-width="1.3"/>
          <line x1="66" y1="49" x2="66" y2="59" stroke="#d35400" stroke-width="1.3"/>
        `;
      } else {
        profShapeEl.innerHTML = `
          <polygon points="26,57 22,45 31,45 36,53 56,52 67,49 75,53 84,56 74,59 54,60 32,59" fill="rgba(241,196,15,0.38)" stroke="#f1c40f" stroke-width="1.6" stroke-linejoin="round"/>
          <path d="M 55 52 Q 63 47 70 52 Z" fill="#48dbfb" opacity="0.85"/>
          <polygon id="air-profile-ab-flame" points="25,54 14,56 25,58" fill="#00d2d3" opacity="0.7"/>
        `;
      }
    }
    const flightPathPitchDeg = (Math.atan2(vsiMs, Math.max(8, spdMs)) * 180) / Math.PI;
    const rawBodyPitchDeg = (pitchRad * 180) / Math.PI;
    const effPitchDeg = Math.round(
      Math.abs(rawBodyPitchDeg) >= Math.abs(flightPathPitchDeg)
        ? rawBodyPitchDeg
        : rawBodyPitchDeg * 0.45 + flightPathPitchDeg * 0.55
    );
    if (profGroupEl) {
      const clampedVisualPitch = Math.max(-42, Math.min(42, effPitchDeg));
      // Nose points right (+X), so negative SVG rotation pitches nose UP above the horizontal y=56 line
      profGroupEl.setAttribute('transform', `rotate(${(-clampedVisualPitch).toFixed(1)} 54 56)`);
      const abFlameEl = this.el('air-profile-ab-flame');
      if (abFlameEl) {
        abFlameEl.setAttribute('opacity', wHeld ? '0.95' : sHeld ? '0.15' : '0.45');
      }
    }
    if (profFooterEl) {
      const pSign = effPitchDeg > 0 ? `+${effPitchDeg}°` : `${effPitchDeg}°`;
      if (vsiMs >= 2 || effPitchDeg >= 3) {
        this._setText(profFooterEl, `▲ CLIMB ${pSign} • ${vsiStr}`);
        profFooterEl.setAttribute('fill', '#7bed9f');
      } else if (vsiMs <= -2 || effPitchDeg <= -3) {
        this._setText(profFooterEl, `▼ DIVE ${pSign} • ${vsiStr}`);
        profFooterEl.setAttribute('fill', vsiMs <= -14 ? '#ff6b6b' : '#ff9f43');
      } else {
        this._setText(profFooterEl, `● LVL ${pSign} • ${vsiStr}`);
        profFooterEl.setAttribute('fill', '#81ecec');
      }
    }

    // 4A-3. Dedicated Rotating 360° Magnetic Compass (`#air-compass-svg`) + Mission Waypoint Bearing Bug!
    const compassRingEl = this.el('air-compass-ring');
    if (compassRingEl) {
      compassRingEl.setAttribute('transform', `rotate(${(-hdgDeg).toFixed(1)} 56 56)`);
    }
    const compassShapeEl = this.el('air-compass-shape');
    if (compassShapeEl) {
      const compassKind = isHeli ? 'heli' : isB2 ? 'b2' : isGunship ? 'gunship' : isWright ? 'wright' : 'plane';
      if (this._lastAirCompassKind !== compassKind) {
        this._lastAirCompassKind = compassKind;
        if (isHeli) {
          compassShapeEl.innerHTML = `
            <rect x="52.5" y="45" width="7" height="14" rx="3" fill="rgba(123, 237, 159, 0.38)" stroke="#7bed9f" stroke-width="1.2"/>
            <path d="M 55 59 L 57 59 L 56.5 72 L 60 71 L 60 72.8 L 52 72.8 L 52 71 L 55.5 72 Z" fill="rgba(123, 237, 159, 0.45)" stroke="#7bed9f" stroke-width="1"/>
            <line x1="44" y1="43" x2="68" y2="63" stroke="#f1c40f" stroke-width="1.8" stroke-linecap="round"/>
            <line x1="68" y1="43" x2="44" y2="63" stroke="#f1c40f" stroke-width="1.8" stroke-linecap="round"/>
            <circle cx="56" cy="53" r="2.2" fill="#f1c40f"/>
          `;
        } else if (isB2) {
          compassShapeEl.innerHTML = `
            <polygon points="56,45 71,61 67,65 60,59 56,63 52,59 45,65 41,61" fill="rgba(0, 210, 211, 0.36)" stroke="#00d2d3" stroke-width="1.3"/>
          `;
        } else if (isGunship) {
          compassShapeEl.innerHTML = `
            <rect x="41" y="53" width="30" height="4" rx="1" fill="rgba(241, 196, 15, 0.38)" stroke="#f1c40f" stroke-width="1.1"/>
            <rect x="53.5" y="44" width="5" height="25" rx="2" fill="rgba(241, 196, 15, 0.44)" stroke="#f1c40f" stroke-width="1.2"/>
            <rect x="49" y="66" width="14" height="2.8" rx="0.8" fill="rgba(241, 196, 15, 0.38)" stroke="#f1c40f" stroke-width="1"/>
          `;
        } else if (isWright) {
          compassShapeEl.innerHTML = `
            <rect x="42" y="52" width="28" height="6" rx="1.2" fill="rgba(255, 234, 167, 0.36)" stroke="#f39c12" stroke-width="1.2"/>
            <rect x="50" y="44" width="12" height="2.6" rx="0.8" fill="#ffeaa7"/>
            <line x1="56" y1="46" x2="56" y2="69" stroke="#f39c12" stroke-width="1.6"/>
            <rect x="52" y="67" width="8" height="3" rx="0.8" fill="#ffeaa7"/>
          `;
        } else {
          compassShapeEl.innerHTML = `
            <path d="M 56 43 L 58.5 53 L 70 59 L 70 62 L 58.5 59 L 58 67 L 63 70 L 63 72 L 56 70.5 L 49 72 L 49 70 L 54 67 L 53.5 59 L 42 62 L 42 59 L 53.5 53 Z" fill="rgba(241, 196, 15, 0.38)" stroke="#f1c40f" stroke-width="1.3" />
          `;
        }
      }
    }
    const compassBugEl = this.el('air-compass-tgt-bug');
    const compassFooterEl = this.el('air-compass-footer');
    let navTargetX = null;
    let navTargetZ = null;
    let navTag = '';
    if (this.player?.activePing && this.player.activePing.timer > 0 && this.player.activePing.pos) {
      navTargetX = this.player.activePing.pos.x;
      navTargetZ = this.player.activePing.pos.z;
      navTag = 'WP';
    } else if (this.world?.activeCasRequest && this.world.activeCasRequest.timer > 0 && this.world.activeCasRequest.team === v.team) {
      navTargetX = this.world.activeCasRequest.pos.x;
      navTargetZ = this.world.activeCasRequest.pos.z;
      navTag = 'CAS';
    } else if (Array.isArray(this._latestRoleMissions) && this._latestRoleMissions.length > 0) {
      navTargetX = this._latestRoleMissions[0].targetX;
      navTargetZ = this._latestRoleMissions[0].targetZ;
      navTag = this._latestRoleMissions[0].targetFlagId || 'TGT';
    }
    if (compassBugEl) {
      if (navTargetX !== null && navTargetZ !== null) {
        const dx = navTargetX - v.pos.x;
        const dz = navTargetZ - v.pos.z;
        let tgtBrg = (Math.atan2(dx, -dz) * 180) / Math.PI;
        if (tgtBrg < 0) tgtBrg += 360;
        const relBrg = ((tgtBrg - hdgDeg + 540) % 360) - 180;
        compassBugEl.setAttribute('opacity', '1');
        compassBugEl.setAttribute('transform', `rotate(${relBrg.toFixed(1)} 56 56)`);
      } else {
        compassBugEl.setAttribute('opacity', '0');
      }
    }
    if (compassFooterEl) {
      const hdgPad = String(hdgDeg).padStart(3, '0');
      this._setText(
        compassFooterEl,
        navTag ? `${hdgPad}° ${hdgDirStr} • ▶${navTag}` : `HDG ${hdgPad}° ${hdgDirStr}`
      );
    }

    // 5. Visual Weapon Bay Pylon & Countermeasure Strip ([1], [2], [3], [X])
    const activeSlot = v.activeWeaponSlot || 0;
    const pylonDefs = isHeliAttack
      ? [
          { icon: '🔥', lbl: v.team === 'RU' ? '30MM 2A42' : '30MM M230' },
          { icon: '🚀', lbl: v.team === 'RU' ? 'S-8 RKT' : 'HYDRA-70' },
          { icon: '🎯', lbl: v.team === 'RU' ? 'VIKHR ATGM' : 'HELLFIRE' }
        ]
      : isHeliTransport
      ? [
          { icon: '🔥', lbl: v.team === 'RU' ? 'TWIN PKT' : 'TWIN M134' },
          { icon: '🚀', lbl: 'DOOR/RKT' },
          { icon: '🪢', lbl: 'ROOF [E]' }
        ]
      : isWright
      ? [
          { icon: '⚙️', lbl: 'GATLING' },
          { icon: '🧨', lbl: 'DYNAMITE' },
          { icon: '🧨', lbl: '3× SALVO' }
        ]
      : isB2
      ? [
          { icon: '💣', lbl: '80× MK82' },
          { icon: '☢️', lbl: 'GBU-57 MOP' },
          { icon: '🎯', lbl: '4× GBU-31' }
        ]
      : isCas
      ? [
          { icon: '🔥', lbl: '30MM GAU8' },
          { icon: '🚀', lbl: 'HYDRA-70' },
          { icon: '💣', lbl: 'AGM/BOMB' }
        ]
      : isGunship
      ? [
          { icon: '🔥', lbl: '25MM GATL' },
          { icon: '💥', lbl: '40MM BOFR' },
          { icon: '🎯', lbl: '105 HOWZ' }
        ]
      : [
          { icon: '🔥', lbl: '20MM VULC' },
          { icon: '🚀', lbl: 'AIM120 FOX3' },
          { icon: '💣', lbl: 'JDAM/GBU' }
        ];

    // 4B. Update Aircraft Body vs. Viewpoint Dial (`#air-bvv-svg` — Tank-style Airframe Heading vs. Pilot/Gunner View!)
    const bvvBodyGroup = this.el('air-bvv-body-group');
    const bvvShapeEl = this.el('air-bvv-shape');
    const bvvFooterEl = this.el('air-bvv-footer');
    if (bvvShapeEl && this._lastAirBvvRole !== aRole) {
      this._lastAirBvvRole = aRole;
      if (isB2) {
        bvvShapeEl.innerHTML = `<polygon points="56,24 92,62 84,69 68,58 60,67 56,62 52,67 44,58 28,69 20,62" fill="rgba(0,210,211,0.3)" stroke="#00d2d3" stroke-width="1.6"/>`;
      } else if (isGunship) {
        // AC-130J Silhouette + Port (-X / Left) 25mm/40mm/105mm Barrels!
        bvvShapeEl.innerHTML = `
          <rect x="20" y="47" width="72" height="7" rx="1.5" fill="rgba(241,196,15,0.32)" stroke="#f1c40f" stroke-width="1.4"/>
          <rect x="51" y="26" width="10" height="54" rx="3" fill="rgba(241,196,15,0.42)" stroke="#f1c40f" stroke-width="1.5"/>
          <rect x="42" y="76" width="28" height="5" rx="1" fill="rgba(241,196,15,0.35)" stroke="#f1c40f" stroke-width="1.2"/>
          <line x1="51" y1="42" x2="36" y2="42" stroke="#ff6b6b" stroke-width="2"/>
          <line x1="51" y1="56" x2="34" y2="56" stroke="#ff9f43" stroke-width="2.3"/>
          <line x1="51" y1="67" x2="32" y2="67" stroke="#ffd32a" stroke-width="2.8"/>
        `;
      } else if (isHeli) {
        // Top-Down Helicopter Silhouette (Fuselage Pod + Tail Boom + 4-Blade Main Rotor X + Attack Stub Wings)
        const stubWings = isHeliAttack
          ? `<rect x="38" y="45" width="36" height="5" rx="1.5" fill="rgba(123,237,159,0.34)" stroke="#7bed9f" stroke-width="1.2"/>`
          : '';
        bvvShapeEl.innerHTML = `
          ${stubWings}
          <rect x="49.5" y="30" width="13" height="27" rx="5.5" fill="rgba(123,237,159,0.34)" stroke="#7bed9f" stroke-width="1.5"/>
          <path d="M 54 57 L 58 57 L 57.3 83 L 65 81 L 65 84.5 L 47 84.5 L 47 81 L 54.7 83 Z" fill="rgba(123,237,159,0.38)" stroke="#7bed9f" stroke-width="1.2" stroke-linejoin="round"/>
          <line x1="30" y1="24" x2="82" y2="66" stroke="#f1c40f" stroke-width="2.4" stroke-linecap="round"/>
          <line x1="82" y1="24" x2="30" y2="66" stroke="#f1c40f" stroke-width="2.4" stroke-linecap="round"/>
          <circle cx="56" cy="45" r="3.4" fill="#f1c40f" stroke="#111" stroke-width="1.1"/>
        `;
      } else if (isWright) {
        bvvShapeEl.innerHTML = `
          <rect x="22" y="46" width="68" height="12" rx="2" fill="rgba(255,234,167,0.30)" stroke="#f39c12" stroke-width="1.5"/>
          <rect x="42" y="29" width="28" height="5" rx="1.5" fill="rgba(255,234,167,0.45)" stroke="#f39c12" stroke-width="1.2"/>
          <line x1="50" y1="34" x2="50" y2="79" stroke="#f39c12" stroke-width="1.4"/>
          <line x1="62" y1="34" x2="62" y2="79" stroke="#f39c12" stroke-width="1.4"/>
          <rect x="48" y="76" width="16" height="6" rx="1.2" fill="rgba(255,234,167,0.4)" stroke="#f39c12" stroke-width="1.2"/>
        `;
      } else {
        bvvShapeEl.innerHTML = `<polygon points="56,22 61,44 88,58 88,64 61,58 59,76 68,83 68,87 56,84 44,87 44,83 53,76 51,58 24,64 24,58 51,44" fill="rgba(241,196,15,0.32)" stroke="#f1c40f" stroke-width="1.5"/>`;
      }
    }
    if (bvvBodyGroup) {
      let planeHdg = Math.round(((-(v.yaw || 0) * 180) / Math.PI) % 360);
      if (planeHdg < 0) planeHdg += 360;
      let lookHdg = Math.round(((-((this.player?.yaw ?? v.yaw) || 0) * 180) / Math.PI) % 360);
      if (lookHdg < 0) lookHdg += 360;
      const bodyRelDeg = ((planeHdg - lookHdg + 540) % 360) - 180;
      const viewOffDeg = ((lookHdg - planeHdg + 540) % 360) - 180;
      bvvBodyGroup.setAttribute('transform', `rotate(${bodyRelDeg.toFixed(1)} 56 56)`);
      if (bvvFooterEl) {
        const lookPitchDeg = Math.round((((this.player?.pitch ?? v.pitch) || 0) * 180) / Math.PI);
        const pitchTag = lookPitchDeg >= 0 ? `+${lookPitchDeg}°` : `${lookPitchDeg}°`;
        const azTag =
          Math.abs(viewOffDeg) <= 3
            ? 'NOSE 0°'
            : viewOffDeg < 0
            ? `VIEW ${Math.abs(viewOffDeg)}° L`
            : `VIEW ${viewOffDeg}° R`;
        this._setText(bvvFooterEl, `${azTag} • P ${pitchTag}`);
      }
    }

    // 4C. AC-130 Cockpit Dashboard FLIR Video Repeater MFD (Active when FLIR MFD or Coupled Autopilot is installed!)
    const mfdCardEl = this.el('ac130-flir-mfd-card');
    if (mfdCardEl) {
      const showMfd = Boolean(isGunship && v.ac130HasFlirRepeater);
      mfdCardEl.classList.toggle('hidden', !showMfd);
      if (showMfd) {
        this.renderAc130CockpitFlirMfd(v);
      }
    }

    const secCd = v.secondaryCooldown || 0;
    const maxSecCd = isGunship ? 3.2 : aRole === 'fighter' ? 1.8 : 0.6;
    const secReadyPct = secCd > 0.04 ? Math.max(8, Math.min(100, ((maxSecCd - secCd) / maxSecCd) * 100)) : 100;

    for (let i = 0; i < 3; i++) {
      const slotCard = this.el(`air-pylon-${i + 1}`);
      const iconNode = this.el(`air-pylon-${i + 1}-icon`);
      const lblNode = this.el(`air-pylon-${i + 1}-lbl`);
      const barNode = this.el(`air-pylon-${i + 1}-bar`);
      const slotKey = `slot${i}`;
      const ammoCur = v.ordnancePools && typeof v.ordnancePools[slotKey] === 'number' ? v.ordnancePools[slotKey] : null;
      const ammoMax = v.maxOrdnancePools && typeof v.maxOrdnancePools[slotKey] === 'number' ? v.maxOrdnancePools[slotKey] : null;
      const ammoTag = ammoCur !== null ? ` (${ammoCur})` : '';
      if (slotCard) slotCard.classList.toggle('active', activeSlot === i);
      if (iconNode) iconNode.textContent = pylonDefs[i].icon;
      if (lblNode) lblNode.textContent = `${pylonDefs[i].lbl}${ammoTag}`;
      if (barNode) {
        if (ammoCur !== null && ammoCur <= 0) {
          barNode.style.width = '100%';
          barNode.style.background = '#e74c3c';
          if (lblNode) lblNode.textContent = `${pylonDefs[i].lbl} (REARM)`;
        } else if (i === 0) {
          const priCd = v.fireCooldown || 0;
          const ammoPct = ammoCur !== null && ammoMax ? (ammoCur / ammoMax) * 100 : 100;
          const priPct = priCd > 0.12 ? Math.max(15, Math.min(100, (1 - priCd / 0.85) * 100)) : ammoPct;
          barNode.style.width = `${Math.max(8, priPct)}%`;
          barNode.style.background = priCd > 0.12 ? '#f39c12' : '#2ecc71';
        } else if (
          ((i === 1 && aRole === 'fighter') || (i === 2 && isHeliAttack)) &&
          this.player?.aircraftLockTarget
        ) {
          const lockPct = Math.round((this.player.aircraftLockProgress || 0) * 100);
          barNode.style.width = `${Math.max(25, lockPct)}%`;
          barNode.style.background = lockPct >= 100 ? '#ff4757' : '#f1c40f';
          if (lblNode) lblNode.textContent = lockPct >= 100 ? `🔒 LOCKED${ammoTag}` : `SEEK ${lockPct}%`;
        } else {
          const ammoPct = ammoCur !== null && ammoMax ? (ammoCur / ammoMax) * 100 : secReadyPct;
          barNode.style.width = `${secCd > 0.04 ? secReadyPct : Math.max(8, ammoPct)}%`;
          barNode.style.background = secCd > 0.04 ? '#f39c12' : '#2ecc71';
        }
      }
    }

    // Countermeasure Slot [X] (Flares / RAM Cloak / Kitty Hawk Tailwind)
    const cmIconEl = this.el('air-pylon-cm-icon');
    const cmLblEl = this.el('air-pylon-cm-lbl');
    const cmBarEl = this.el('air-pylon-cm-bar');
    const flareAct = v.flareActiveTimer || 0;
    const flareCd = v.flareCooldown || 0;
    const maxFlareCd = isWright ? 6.0 : isB2 ? 7.5 : 9.0;

    if (cmIconEl) {
      cmIconEl.textContent = isWright ? '🌬️' : isB2 ? '🦇' : '✨';
    }
    if (cmLblEl) {
      cmLblEl.textContent =
        flareAct > 0
          ? isB2
            ? `CLOAK ${flareAct.toFixed(0)}S`
            : `ACTIVE ${flareAct.toFixed(0)}S`
          : flareCd > 0
          ? `WAIT ${flareCd.toFixed(0)}S`
          : isWright
          ? 'TAILWIND'
          : isB2
          ? 'RAM CLOAK'
          : 'ECM/FLARE';
    }
    if (cmBarEl) {
      if (flareAct > 0) {
        cmBarEl.style.width = '100%';
        cmBarEl.style.background = isB2 ? '#a29bfe' : '#ffd32a';
      } else if (flareCd > 0) {
        const cdPct = Math.max(5, Math.min(100, ((maxFlareCd - flareCd) / maxFlareCd) * 100));
        cmBarEl.style.width = `${cdPct}%`;
        cmBarEl.style.background = '#f39c12';
      } else {
        cmBarEl.style.width = '100%';
        cmBarEl.style.background = '#00d2d3';
      }
    }
  },

  /**
   * Renders the AC-130 Cockpit Dashboard FLIR Video Repeater MFD (`#ac130-mfd-canvas`),
   * giving the pilot a live White-Hot thermal top-down feed of targets inside the left-wing firing zone!
   */
  renderAc130CockpitFlirMfd(v) {
    const canvas = this.el('ac130-mfd-canvas');
    if (!canvas || !v) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const cw = canvas.width;
    const ch = canvas.height;

    ctx.fillStyle = '#071114';
    ctx.fillRect(0, 0, cw, ch);
    ctx.fillStyle = 'rgba(46, 213, 115, 0.05)';
    for (let y = 0; y < ch; y += 3) ctx.fillRect(0, y, cw, 1);

    // Center of MFD represents the Port-Side Ground Target Area (~185m off left wing, or v.orbitCenter)
    const portX = -Math.cos(v.yaw || 0);
    const portZ = Math.sin(v.yaw || 0);
    const focusX =
      v.ac130HasCoupledAutopilot && v.orbitCenter
        ? v.orbitCenter.x
        : v.pos.x + portX * 185;
    const focusZ =
      v.ac130HasCoupledAutopilot && v.orbitCenter
        ? v.orbitCenter.z
        : v.pos.z + portZ * 185;
    const scale = 0.24; // ~330m wide thermal sector window

    const toMfd = (wx, wz) => {
      const dx = wx - focusX;
      const dz = wz - focusZ;
      // Orient MFD so Port Firing Direction is UP on the screen!
      const rightX = -portZ;
      const rightZ = portX;
      const sx = cw * 0.5 + (dx * rightX + dz * rightZ) * scale;
      const sy = ch * 0.5 - (dx * portX + dz * portZ) * scale;
      return { sx, sy };
    };

    // Draw Objective Flags inside MFD
    if (this.world?.flags) {
      ctx.font = 'bold 8px Consolas, monospace';
      for (const f of this.world.flags) {
        const { sx, sy } = toMfd(f.pos.x, f.pos.z);
        if (sx < 4 || sx > cw - 4 || sy < 4 || sy > ch - 4) continue;
        ctx.strokeStyle = '#2ed573';
        ctx.strokeRect(sx - 5, sy - 5, 10, 10);
        ctx.fillStyle = '#7bed9f';
        ctx.fillText(f.id, sx + 7, sy + 3);
      }
    }

    // Draw White-Hot Enemy & Cyan Friendly Thermal Signatures on MFD (crewed/active vehicles & foot soldiers only)!
    if (this.botManager?.bots) {
      for (const b of this.botManager.bots) {
        if (!b || b.dead || b.drivingVehicle) continue;
        const { sx, sy } = toMfd(b.pos.x, b.pos.z);
        if (sx < 0 || sx > cw || sy < 0 || sy > ch) continue;
        ctx.fillStyle = b.team !== this.player.team ? '#ffffff' : 'rgba(0, 210, 211, 0.75)';
        ctx.fillRect(sx - 1.3, sy - 1.3, 2.6, 2.6);
      }
    }
    if (this.vehicleManager?.vehicles) {
      for (const ov of this.vehicleManager.vehicles) {
        if (!ov || ov.dead || ov === v) continue;
        const isCrewed = Boolean(ov.driver || ov.npcDriver || ov.aiPilotActive);
        if (!isCrewed) continue;
        const { sx, sy } = toMfd(ov.pos.x, ov.pos.z);
        if (sx < 0 || sx > cw || sy < 0 || sy > ch) continue;
        ctx.fillStyle = ov.team !== this.player.team ? '#fff200' : '#00d2d3';
        ctx.fillRect(sx - 2.6, sy - 2.6, 5.2, 5.2);
      }
    }

    // Draw Live Aim Impact Point Crosshair (`+`) on MFD
    if (this.player?._ccipPoint) {
      const aimMfd = toMfd(this.player._ccipPoint.x, this.player._ccipPoint.z);
      const ax = Math.max(6, Math.min(cw - 6, aimMfd.sx));
      const ay = Math.max(6, Math.min(ch - 6, aimMfd.sy));
      ctx.strokeStyle = '#00d2d3';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(ax - 7, ay);
      ctx.lineTo(ax + 7, ay);
      ctx.moveTo(ax, ay - 7);
      ctx.lineTo(ax, ay + 7);
      ctx.stroke();
    }

    const apBadge = this.el('ac130-mfd-ap-badge');
    const eraEl = this.el('ac130-mfd-era');
    const tgtEl = this.el('ac130-mfd-tgt');
    const slewEl = this.el('ac130-mfd-slew');
    if (apBadge) {
      const apTxt = v.gunshipManualFlight
        ? 'TRANSIT [R]'
        : v.ac130HasCoupledAutopilot
        ? '🔄 COUPLED AP [R]'
        : '🕹️ MANUAL PYLON [R]';
      this._setText(apBadge, apTxt);
      apBadge.style.color = v.ac130HasCoupledAutopilot && !v.gunshipManualFlight ? '#00d2d3' : '#f1c40f';
    }
    if (eraEl) this._setText(eraEl, `AIRFRAME: ${v.ac130EraLabel || '1968 AC-130A'}`);
    if (tgtEl) {
      this._setText(
        tgtEl,
        v.gunshipManualFlight
          ? 'MODE: FORWARD TRANSIT'
          : `TARGET: ${v.orbitAnchorLabel || 'PORT SECTOR'}`
      );
    }
    if (slewEl) {
      const arcDeg = Math.round(((v.ac130MaxMountArc || 0.16) * 180) / Math.PI);
      this._setText(slewEl, `GUN MOUNT: ±${arcDeg}° ${arcDeg <= 12 ? 'RIGID' : 'SERVO TGM'}`);
    }
  },

  /**
   * Call of Duty ("Death From Above" / MW2 AC-130) Full-Screen FLIR HUD & Friendly IFF Strobe Renderer:
   * - ZERO fake 2D radial dots (3D soldiers, limbs, helmets, treads & engines now glow natively in WebGL!)
   * - Renders crisp 3.6 Hz blinking IR Glint Strobes ONLY on Friendly Soldiers & Friendly Vehicles
   *   ("Crew, do NOT fire on strobes — those are friendlies!") + crisp target-track brackets on enemy armor!
   */
  renderFullScreenFlirThermal(mode = 'WHOT') {
    const canvas = this.el('flir-fullscreen-canvas');
    if (!canvas || !this.player?.camera) return;
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 720;
    const targetW = Math.min(1280, vw);
    const targetH = Math.min(720, vh);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const cw = canvas.width;
    const ch = canvas.height;
    ctx.clearRect(0, 0, cw, ch);

    const isBhot = mode === 'BHOT';
    const cam = this.player.camera;
    const scaleX = cw / Math.max(1, vw);
    const scaleY = ch / Math.max(1, vh);
    const refPos = this.player.activeVehicle ? this.player.activeVehicle.pos : this.player.pos;
    const maxSoldierDist = this.player.activeVehicle?.isAircraft ? 2200 : 850;
    const maxVehDist = this.player.activeVehicle?.isAircraft ? 3200 : 1400;

    // Subtle rolling FLIR interlace refresh bar (authentic AN/AAQ-33 / CoD4 CRT sensor feel)
    const scanY = ((performance.now() * 0.085) % (ch + 40)) - 20;
    ctx.fillStyle = isBhot ? 'rgba(0, 0, 0, 0.035)' : 'rgba(255, 255, 255, 0.035)';
    ctx.fillRect(0, scanY, cw, 5);

    // 3.6 Hz Call of Duty Friendly IR Helmet/Hull Glint Strobe ("Do NOT fire on targets marked by a strobe!")
    const strobeWave = Math.sin(performance.now() * 0.0226);
    const strobeBright = strobeWave > -0.15;
    const strobeAlpha = strobeBright ? 0.96 : 0.28;

    const drawFriendlyIrStrobe = (worldPos, yOff, sz, isVeh = false) => {
      const scr = this.projectWorldToScreen(worldPos, yOff, cam, vw, vh);
      if (!scr || scr.behind) return;
      const lx = scr.x * scaleX;
      const ly = scr.y * scaleY;
      if (lx < -24 || lx > cw + 24 || ly < -24 || ly > ch + 24) return;

      ctx.save();
      ctx.strokeStyle = isBhot
        ? `rgba(10, 14, 18, ${strobeAlpha})`
        : `rgba(255, 255, 255, ${strobeAlpha})`;
      ctx.fillStyle = isBhot
        ? `rgba(10, 14, 18, ${strobeAlpha})`
        : `rgba(255, 255, 255, ${strobeAlpha})`;
      ctx.lineWidth = isVeh ? 1.5 : 1.2;

      // Crisp diamond IFF beacon + 4-point blinking IR glint spikes when strobe flashes ON
      ctx.beginPath();
      ctx.moveTo(lx, ly - sz);
      ctx.lineTo(lx + sz, ly);
      ctx.lineTo(lx, ly + sz);
      ctx.lineTo(lx - sz, ly);
      ctx.closePath();
      ctx.stroke();

      if (strobeBright) {
        const ray = sz * 1.9;
        ctx.beginPath();
        ctx.moveTo(lx - ray, ly);
        ctx.lineTo(lx + ray, ly);
        ctx.moveTo(lx, ly - ray);
        ctx.lineTo(lx, ly + ray);
        ctx.stroke();
        ctx.fillRect(lx - 1.2, ly - 1.2, 2.4, 2.4);
      }
      ctx.restore();
    };

    const drawEnemyVehicleTrackBox = (worldPos, yOff, halfSz) => {
      const scr = this.projectWorldToScreen(worldPos, yOff, cam, vw, vh);
      if (!scr || scr.behind) return;
      const lx = scr.x * scaleX;
      const ly = scr.y * scaleY;
      if (lx < -28 || lx > cw + 28 || ly < -28 || ly > ch + 28) return;

      const s = Math.max(6, halfSz);
      const tick = Math.max(3, s * 0.42);
      ctx.strokeStyle = isBhot ? 'rgba(12, 16, 20, 0.88)' : 'rgba(255, 255, 255, 0.86)';
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      // 4 crisp corner L-brackets around enemy armor/aircraft (no solid box cluttering the 3D thermal hull!)
      ctx.moveTo(lx - s, ly - s + tick); ctx.lineTo(lx - s, ly - s); ctx.lineTo(lx - s + tick, ly - s);
      ctx.moveTo(lx + s - tick, ly - s); ctx.lineTo(lx + s, ly - s); ctx.lineTo(lx + s, ly - s + tick);
      ctx.moveTo(lx - s, ly + s - tick); ctx.lineTo(lx - s, ly + s); ctx.lineTo(lx - s + tick, ly + s);
      ctx.moveTo(lx + s - tick, ly + s); ctx.lineTo(lx + s, ly + s); ctx.lineTo(lx + s, ly + s - tick);
      ctx.stroke();
    };

    if (this.botManager?.bots) {
      for (const b of this.botManager.bots) {
        if (!b || b.dead || b.drivingVehicle) continue;
        if (b.team !== this.player.team) continue; // Enemy 3D soldiers glow pure unmarked white-hot / black-hot!
        const d = refPos.distanceTo(b.pos);
        if (d > maxSoldierDist) continue;
        drawFriendlyIrStrobe(b.pos, 1.85, 3.8, false);
      }
    }
    if (this.vehicleManager?.vehicles) {
      for (const v of this.vehicleManager.vehicles) {
        if (!v || v.dead || v === this.player.activeVehicle) continue;
        const isCrewed = Boolean(v.driver || v.npcDriver || v.aiPilotActive);
        if (!isCrewed) continue; // Unoccupied FOB bikes / empty emplacements NEVER emit active IFF strobes or radar boxes!
        const d = refPos.distanceTo(v.pos);
        if (d > maxVehDist) continue;
        if (v.team === this.player.team) {
          drawFriendlyIrStrobe(v.pos, 2.8, 5.6, true);
        } else if (this.player.activeVehicle?.hasThermalFlir && v.team && v.team !== 'NEUTRAL') {
          const boxHalf = Math.max(7, Math.min(20, 820 / Math.max(28, d)));
          drawEnemyVehicleTrackBox(v.pos, 1.6, boxHalf);
        }
      }
    }
  },

  /**
   * Renders crisp FLIR RS-32 Rifle Scope scanlines & Friendly IFF IR Strobes
   * (3D soldiers & vehicles already glow White-Hot in the live WebGL viewport inside the scope!).
   */
  renderFlirThermalLens(opticType = 'flir') {
    const canvas = this.el('flir-thermal-canvas');
    if (!canvas || !this.player?.camera) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const cw = canvas.width;
    const ch = canvas.height;
    ctx.clearRect(0, 0, cw, ch);

    const isBhot = this.player.scopeThermalPolarity === 'BHOT';
    const isSniperIr = opticType === 'sniperFlir';
    const sniperReadoutEl = this.el('sniper-flir-readout');
    if (isSniperIr && sniperReadoutEl) {
      const steadyTxt = this.player.isHoldingBreath ? ' • STEADY LOCK' : '';
      this._setText(
        sniperReadoutEl,
        `AN/PAS-13G • ${isBhot ? 'BHOT' : 'WHOT'} IR [N]${steadyTxt}`
      );
    }

    ctx.fillStyle = isBhot ? 'rgba(0, 0, 0, 0.04)' : 'rgba(255, 255, 255, 0.03)';
    for (let y = 0; y < ch; y += 4) {
      ctx.fillRect(0, y, cw, 1);
    }

    const strobeBright = Math.sin(performance.now() * 0.0226) > -0.15;
    if (!strobeBright || !this.botManager?.bots) return;
    const cam = this.player.camera;
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 720;
    const lensW = isSniperIr ? vh * 0.56 : vw * 0.34;
    const lensH = isSniperIr ? vh * 0.56 : vh * 0.42;
    const lensScaleX = cw / Math.max(1, lensW);
    const lensScaleY = ch / Math.max(1, lensH);
    const maxIffDist = isSniperIr ? 1150 : 560;
    ctx.strokeStyle = isBhot ? 'rgba(12, 16, 20, 0.92)' : 'rgba(255, 255, 255, 0.92)';
    ctx.lineWidth = 1.15;
    for (const b of this.botManager.bots) {
      if (!b || b.dead || b.team !== this.player.team) continue;
      if (this.player.pos.distanceTo(b.pos) > maxIffDist) continue;
      const scr = this.projectWorldToScreen(b.pos, 1.85, cam, vw, vh);
      if (!scr || scr.behind) continue;
      const lx = cw * 0.5 + (scr.x - vw * 0.5) * lensScaleX;
      const ly = ch * 0.5 + (scr.y - vh * 0.5) * lensScaleY;
      if (lx < 4 || lx > cw - 4 || ly < 4 || ly > ch - 4) continue;
      ctx.strokeRect(lx - 2.5, ly - 2.5, 5, 5);
    }
  },

  /**
   * Vehicle-Specific Center-Screen Reticle (`#turret-reticle-box`):
   * Every vehicle class renders its own distinct sight geometry, color palette, and telemetry tags
   * so non-tank vehicles never display a generic tank gunner box.
   */
  updateVehicleCenterReticle(v) {
    if (!v) return;
    const boxEl = this.el('turret-reticle-box');
    const dynLayer = this.el('tr-dynamic-layer');
    const topTagEl = this.el('tr-top-tag');
    const botTagEl = this.el('tr-bottom-tag');
    const ladderEl = this.el('tr-range-ladder');
    const centerEl = this.el('tr-center-mark');
    if (!boxEl || !dynLayer) return;

    if (v.rideTask && v.rideTask.active && v.rideTask.phase !== 'RTB_DEPART') {
      if (this._lastCenterReticleType !== 'passenger_ride_clean') {
        this._lastCenterReticleType = 'passenger_ride_clean';
        boxEl.querySelectorAll('.tr-corner').forEach((c) => {
          c.style.display = 'none';
        });
        if (ladderEl) ladderEl.style.display = 'none';
        if (centerEl) centerEl.textContent = '';
        dynLayer.innerHTML = '';
      }
      this._setText(topTagEl, '');
      this._setText(botTagEl, '');
      topTagEl?.classList.add('hidden');
      botTagEl?.classList.add('hidden');
      return;
    }

    const hideFixedWingCursor = Boolean(
      v.isAircraft &&
        !v.isHelicopter &&
        v.aircraftRole !== 'gunship' &&
        this.player?.vehicleCameraMode !== 'OPTIC_NOSE' &&
        !this.getShowAircraftMouseCursor?.()
    );
    if (hideFixedWingCursor) {
      if (this._lastCenterReticleType !== 'air_nose_only') {
        this._lastCenterReticleType = 'air_nose_only';
        boxEl.querySelectorAll('.tr-corner').forEach((c) => {
          c.style.display = 'none';
        });
        if (ladderEl) ladderEl.style.display = 'none';
        if (centerEl) centerEl.textContent = '';
        dynLayer.innerHTML = '';
      }
      this._setText(topTagEl, '');
      this._setText(botTagEl, '');
      topTagEl?.classList.add('hidden');
      botTagEl?.classList.add('hidden');
      return;
    }

    const isGunshipSight = Boolean(
      v.isAircraft &&
        v.aircraftRole === 'gunship' &&
        (!v.gunshipManualFlight || this.player?.vehicleCameraMode === 'OPTIC_NOSE')
    );
    const activeSlot = v.activeWeaponSlot || 0;
    const isFlirHud = Boolean(
      this.player?.nvgActive && (this.player?.sensorMode === 'WHOT' || this.player?.sensorMode === 'BHOT')
    );
    const rKey = isGunshipSight
      ? `ac130_slot_${activeSlot}_${isFlirHud ? this.player.sensorMode : 'tv'}`
      : v.isAircraft
      ? `air_${v.aircraftRole || v.type}`
      : v.type;
    if (this._lastCenterReticleType !== rKey) {
      this._lastCenterReticleType = rKey;
      const corners = boxEl.querySelectorAll('.tr-corner');
      const setCorners = (show, color = '#2ecc71', w = 24, h = 24) => {
        corners.forEach((c) => {
          c.style.display = show ? 'block' : 'none';
          c.style.borderColor = color;
          c.style.width = `${w}px`;
          c.style.height = `${h}px`;
        });
      };

      if (isGunshipSight) {
        // Call of Duty ("Death From Above" / MW2) Authentic AC-130 105mm / 40mm / 25mm FLIR Reticles!
        const retCol = isFlirHud
          ? this.player.sensorMode === 'BHOT'
            ? '#101418'
            : '#f5f7fa'
          : '#00d2d3';
        const shadowCss = isFlirHud
          ? this.player.sensorMode === 'BHOT'
            ? 'drop-shadow(0 0 2px rgba(255,255,255,0.85))'
            : 'drop-shadow(0 0 2px rgba(0,0,0,0.95))'
          : 'drop-shadow(0 0 3px rgba(0,210,211,0.55))';
        setCorners(false);
        if (ladderEl) ladderEl.style.display = 'none';
        if (centerEl) {
          centerEl.textContent = activeSlot === 2 ? '' : '•';
          centerEl.style.color = retCol;
          centerEl.style.textShadow = isFlirHud ? '0 0 3px #000' : `0 0 6px ${retCol}`;
        }

        if (activeSlot === 2) {
          // [3] 105MM M102 HOWITZER (CoD Wide FOV Overwatch — Outer L-Corners + Inner Blast-Radius Box + Broken Cross)
          dynLayer.innerHTML = `
            <svg viewBox="0 0 320 240" width="320" height="240" style="filter:${shadowCss}">
              <path d="M 52 54 L 52 34 L 76 34 M 244 34 L 268 34 L 268 54 M 52 186 L 52 206 L 76 206 M 244 206 L 268 206 L 268 186" fill="none" stroke="${retCol}" stroke-width="2.2"/>
              <rect x="116" y="86" width="88" height="68" fill="none" stroke="${retCol}" stroke-width="1.6"/>
              <line x1="78" y1="120" x2="116" y2="120" stroke="${retCol}" stroke-width="1.8"/>
              <line x1="204" y1="120" x2="242" y2="120" stroke="${retCol}" stroke-width="1.8"/>
              <line x1="160" y1="54" x2="160" y2="86" stroke="${retCol}" stroke-width="1.8"/>
              <line x1="160" y1="154" x2="160" y2="186" stroke="${retCol}" stroke-width="1.8"/>
              <line x1="153" y1="120" x2="167" y2="120" stroke="${retCol}" stroke-width="1.4"/>
              <line x1="160" y1="113" x2="160" y2="127" stroke="${retCol}" stroke-width="1.4"/>
            </svg>
          `;
        } else if (activeSlot === 1) {
          // [2] 40MM L/60 BOFORS (CoD Medium FOV — 4-Way Graduated Mil-Hash Lead Stadia Crosshair)
          dynLayer.innerHTML = `
            <svg viewBox="0 0 320 240" width="320" height="240" style="filter:${shadowCss}">
              <line x1="56" y1="120" x2="146" y2="120" stroke="${retCol}" stroke-width="1.7"/>
              <line x1="174" y1="120" x2="264" y2="120" stroke="${retCol}" stroke-width="1.7"/>
              <line x1="160" y1="32" x2="160" y2="106" stroke="${retCol}" stroke-width="1.7"/>
              <line x1="160" y1="134" x2="160" y2="208" stroke="${retCol}" stroke-width="1.7"/>
              <g stroke="${retCol}" stroke-width="1.5">
                <line x1="128" y1="115" x2="128" y2="125"/><line x1="104" y1="113" x2="104" y2="127"/><line x1="80" y1="115" x2="80" y2="125"/>
                <line x1="192" y1="115" x2="192" y2="125"/><line x1="216" y1="113" x2="216" y2="127"/><line x1="240" y1="115" x2="240" y2="125"/>
                <line x1="155" y1="88" x2="165" y2="88"/><line x1="153" y1="64" x2="167" y2="64"/>
                <line x1="155" y1="152" x2="165" y2="152"/><line x1="153" y1="176" x2="167" y2="176"/>
              </g>
            </svg>
          `;
        } else {
          // [1] 25MM GAU-12 GATLING (CoD Narrow High-Zoom FOV — Tight Corner-Bracket Tracking Box + Fine Cross)
          dynLayer.innerHTML = `
            <svg viewBox="0 0 320 240" width="320" height="240" style="filter:${shadowCss}">
              <path d="M 136 106 L 136 96 L 146 96 M 174 96 L 184 96 L 184 106 M 136 134 L 136 144 L 146 144 M 174 144 L 184 144 L 184 134" fill="none" stroke="${retCol}" stroke-width="2"/>
              <line x1="112" y1="120" x2="132" y2="120" stroke="${retCol}" stroke-width="1.5"/>
              <line x1="188" y1="120" x2="208" y2="120" stroke="${retCol}" stroke-width="1.5"/>
              <line x1="160" y1="74" x2="160" y2="92" stroke="${retCol}" stroke-width="1.5"/>
              <line x1="160" y1="148" x2="160" y2="166" stroke="${retCol}" stroke-width="1.5"/>
            </svg>
          `;
        }
      } else if (v.isAircraft) {
        setCorners(false);
        if (ladderEl) ladderEl.style.display = 'none';
        if (centerEl) {
          centerEl.textContent = '+';
          centerEl.style.color = '#00d2d3';
          centerEl.style.textShadow = '0 0 8px #00d2d3';
        }
        dynLayer.innerHTML = `
          <svg viewBox="0 0 320 240" width="320" height="240">
            <!-- Aviation Velocity Vector & Pitch Ladder Bars (Pure SVG, zero font encoding issues!) -->
            <line x1="95" y1="85" x2="132" y2="85" stroke="#00d2d3" stroke-width="1.8"/>
            <line x1="95" y1="85" x2="95" y2="93" stroke="#00d2d3" stroke-width="1.8"/>
            <line x1="188" y1="85" x2="225" y2="85" stroke="#00d2d3" stroke-width="1.8"/>
            <line x1="225" y1="85" x2="225" y2="93" stroke="#00d2d3" stroke-width="1.8"/>
            <line x1="115" y1="120" x2="142" y2="120" stroke="#2ecc71" stroke-width="2"/>
            <line x1="178" y1="120" x2="205" y2="120" stroke="#2ecc71" stroke-width="2"/>
            <line x1="95" y1="155" x2="132" y2="155" stroke="#00d2d3" stroke-width="1.8" stroke-dasharray="4 3"/>
            <line x1="188" y1="155" x2="225" y2="155" stroke="#00d2d3" stroke-width="1.8" stroke-dasharray="4 3"/>
            <circle cx="160" cy="120" r="10" fill="none" stroke="#00d2d3" stroke-width="1.6"/>
            <circle cx="160" cy="120" r="36" fill="none" stroke="rgba(0, 210, 211, 0.35)" stroke-width="1.4" stroke-dasharray="6 4"/>
          </svg>
        `;
      } else if (v.type === 'bike' || v.type === 'atv') {
        setCorners(false);
        if (ladderEl) ladderEl.style.display = 'none';
        if (centerEl) {
          centerEl.textContent = '•';
          centerEl.style.color = '#00d2d3';
          centerEl.style.textShadow = '0 0 8px #00d2d3';
        }
        dynLayer.innerHTML = `
          <svg viewBox="0 0 320 240" width="320" height="240">
            <!-- Sleek Open Handlebar Rider Reflex Arc (No Tank Box!) -->
            <path d="M 108 102 A 56 56 0 0 1 212 102" fill="none" stroke="rgba(0, 210, 211, 0.65)" stroke-width="2" stroke-linecap="round"/>
            <path d="M 122 142 A 44 44 0 0 0 198 142" fill="none" stroke="rgba(46, 204, 113, 0.5)" stroke-width="1.8" stroke-dasharray="4 3"/>
            <circle cx="160" cy="120" r="14" fill="none" stroke="#00d2d3" stroke-width="1.5"/>
          </svg>
        `;
      } else if (v.type === 'humvee' || v.type === 'emplace_hmg') {
        setCorners(false);
        if (ladderEl) ladderEl.style.display = 'none';
        if (centerEl) {
          centerEl.textContent = '+';
          centerEl.style.color = '#c4e538';
          centerEl.style.textShadow = '0 0 6px #a3cb38';
        }
        dynLayer.innerHTML = `
          <svg viewBox="0 0 320 240" width="320" height="240">
            <!-- Open .50 Cal M2HB Reflex Ring Sight -->
            <circle cx="160" cy="120" r="34" fill="none" stroke="rgba(196, 229, 56, 0.78)" stroke-width="2"/>
            <line x1="104" y1="120" x2="122" y2="120" stroke="#c4e538" stroke-width="2.2"/>
            <line x1="198" y1="120" x2="216" y2="120" stroke="#c4e538" stroke-width="2.2"/>
            <line x1="160" y1="68" x2="160" y2="82" stroke="#c4e538" stroke-width="2"/>
            <line x1="160" y1="158" x2="160" y2="172" stroke="#c4e538" stroke-width="2"/>
          </svg>
        `;
      } else if (v.type === 'aa' || v.type === 'emplace_aa') {
        setCorners(false);
        if (ladderEl) ladderEl.style.display = 'none';
        if (centerEl) {
          centerEl.textContent = '⊹';
          centerEl.style.color = '#f1c40f';
          centerEl.style.textShadow = '0 0 8px #f1c40f';
        }
        dynLayer.innerHTML = `
          <svg viewBox="0 0 320 240" width="320" height="240">
            <!-- 360° SPAAG Radar Lead-Computing Optical Sight (LCOS) -->
            <circle cx="160" cy="120" r="68" fill="none" stroke="rgba(241, 196, 15, 0.55)" stroke-width="1.8" stroke-dasharray="8 4"/>
            <circle cx="160" cy="120" r="32" fill="none" stroke="rgba(0, 210, 211, 0.72)" stroke-width="1.6"/>
            <line x1="82" y1="120" x2="122" y2="120" stroke="#f1c40f" stroke-width="1.6"/>
            <line x1="198" y1="120" x2="238" y2="120" stroke="#f1c40f" stroke-width="1.6"/>
            <line x1="160" y1="42" x2="160" y2="82" stroke="#f1c40f" stroke-width="1.6"/>
            <line x1="160" y1="158" x2="160" y2="198" stroke="#f1c40f" stroke-width="1.6"/>
          </svg>
        `;
      } else if (v.type === 'apc') {
        setCorners(true, '#00d2d3', 28, 20);
        if (ladderEl) {
          ladderEl.style.display = 'flex';
          ladderEl.style.color = '#00d2d3';
          ladderEl.innerHTML = '<span>150</span><span>300</span><span>450</span>';
        }
        if (centerEl) {
          centerEl.textContent = '✛';
          centerEl.style.color = '#00d2d3';
          centerEl.style.textShadow = '0 0 7px #00d2d3';
        }
        dynLayer.innerHTML = `
          <svg viewBox="0 0 320 240" width="320" height="240">
            <!-- 8×8 IFV 30mm Autocannon Mil-Hash Crossbars -->
            <line x1="92" y1="120" x2="138" y2="120" stroke="rgba(0, 210, 211, 0.65)" stroke-width="1.6"/>
            <line x1="182" y1="120" x2="228" y2="120" stroke="rgba(0, 210, 211, 0.65)" stroke-width="1.6"/>
            <rect x="136" y="98" width="48" height="44" rx="4" fill="none" stroke="rgba(0, 210, 211, 0.35)" stroke-width="1.2"/>
          </svg>
        `;
      } else if (v.type === 'warhorse') {
        setCorners(false);
        const isXbow = Boolean(
          v.isCrossbowSight || (this.player?.currentWeapon?.()?.def?.isCrossbow && v.isFootArcherySight)
        );
        const isFire = Boolean(this.player?.fireArrowsActive);
        const sightCol = isFire ? '#ff7f50' : isXbow ? '#81ecec' : '#f1c40f';
        if (ladderEl) {
          ladderEl.style.display = 'flex';
          ladderEl.style.color = sightCol;
          ladderEl.innerHTML = isXbow
            ? '<span>40M</span><span>80M</span>'
            : '<span>25M</span><span>50M</span><span>75M</span>';
        }
        if (centerEl) {
          centerEl.textContent = isXbow ? '✛' : '▴';
          centerEl.style.color = sightCol;
          centerEl.style.textShadow = `0 0 6px ${sightCol}`;
        }
        dynLayer.innerHTML = isXbow
          ? `
            <svg viewBox="0 0 320 240" width="320" height="240">
              <!-- Arbalest Crossbow Horizontal Iron-Arbor Windage Bar & Bolt Drop Post -->
              <line x1="116" y1="120" x2="148" y2="120" stroke="${sightCol}" stroke-width="2" stroke-linecap="round"/>
              <line x1="172" y1="120" x2="204" y2="120" stroke="${sightCol}" stroke-width="2" stroke-linecap="round"/>
              <line x1="160" y1="130" x2="160" y2="164" stroke="${sightCol}" stroke-width="1.6" stroke-dasharray="4 4"/>
            </svg>
          `
          : `
            <svg viewBox="0 0 320 240" width="320" height="240">
              <!-- Clean Medieval Longbow Draw Brackets & Drop Pins (Never blocks center target) -->
              <path d="M 132 86 Q 114 120 132 154" fill="none" stroke="${sightCol}" stroke-width="2" stroke-linecap="round" opacity="0.82"/>
              <path d="M 188 86 Q 206 120 188 154" fill="none" stroke="${sightCol}" stroke-width="2" stroke-linecap="round" opacity="0.82"/>
            </svg>
          `;
      } else if (v.type === 'trebuchet' || v.type === 'emplace_mortar') {
        setCorners(false);
        if (ladderEl) {
          ladderEl.style.display = 'flex';
          ladderEl.style.color = '#ff9f43';
          ladderEl.innerHTML = '<span>100M</span><span>200M</span><span>300M</span>';
        }
        if (centerEl) {
          centerEl.textContent = '⊕';
          centerEl.style.color = '#ff9f43';
          centerEl.style.textShadow = '0 0 8px #e67e22';
        }
        dynLayer.innerHTML = `
          <svg viewBox="0 0 320 240" width="320" height="240">
            <!-- Siege / Indirect Artillery Elevation Quadrant -->
            <path d="M 105 162 A 64 64 0 0 1 215 162" fill="none" stroke="rgba(230, 126, 34, 0.75)" stroke-width="2" stroke-dasharray="6 3"/>
            <line x1="160" y1="62" x2="160" y2="182" stroke="rgba(241, 196, 15, 0.55)" stroke-width="1.6"/>
          </svg>
        `;
      } else if (v.type === 'trex_mount' || v.type === 'raptor_mount') {
        setCorners(false);
        if (ladderEl) ladderEl.style.display = 'none';
        if (centerEl) {
          centerEl.textContent = '❖';
          centerEl.style.color = '#ff5252';
          centerEl.style.textShadow = '0 0 8px #ff5252';
        }
        dynLayer.innerHTML = `
          <svg viewBox="0 0 320 240" width="320" height="240">
            <!-- Primal Theropod Fang & Claw Strike Arcs -->
            <path d="M 118 84 Q 96 120 124 156" fill="none" stroke="#ff5252" stroke-width="2.6" stroke-linecap="round"/>
            <path d="M 202 84 Q 224 120 196 156" fill="none" stroke="#ff5252" stroke-width="2.6" stroke-linecap="round"/>
          </svg>
        `;
      } else {
        // Main Battle Tank ('tank')
        setCorners(true, '#2ecc71', 24, 24);
        if (ladderEl) {
          ladderEl.style.display = 'flex';
          ladderEl.style.color = 'rgba(46, 204, 113, 0.78)';
          ladderEl.innerHTML = '<span>200</span><span>400</span><span>600</span>';
        }
        if (centerEl) {
          centerEl.textContent = '+';
          centerEl.style.color = '#2ecc71';
          centerEl.style.textShadow = '0 0 6px #2ecc71';
        }
        dynLayer.innerHTML = '';
      }
    }

    // Center Reticle Tags: Keep center crosshair clean (no duplicated name/speed/altitude/keybind walls!).
    // Show ONLY active transient tactical alerts (missile lock, stall, mayday, flares/cloak, cannon reload, mortar arc).
    if (topTagEl && botTagEl) {
      let topTxt = '';
      let botTxt = '';

      if (v.isAircraft) {
        const lockTgt = this.player?.aircraftLockTarget;
        const lockPct = Math.round((this.player?.aircraftLockProgress || 0) * 100);
        if (v.aircraftRole === 'gunship') {
          const curFov = Math.round(this.player?.camera?.fov || 60);
          if (!v.gunshipManualFlight && curFov < 52) {
            const gY = this.world ? this.world.getGroundHeightAt(v.pos.x, v.pos.z) : 0;
            const alt = Math.max(0, Math.round(v.pos.y - gY));
            const mag = (75 / Math.max(12, curFov)).toFixed(1);
            const slant = Math.round(v.slantRangeM || Math.hypot(alt, v.orbitRadius || 240));
            topTxt = `🔍 ${mag}X • SLANT ${slant}M`;
          }
        } else if (lockTgt) {
          const tgtShort = (lockTgt.name || 'BANDIT').split(' ')[0];
          topTxt =
            lockPct >= 100
              ? `🎯 LOCKED ${tgtShort} — [SPACE]`
              : `📡 SEEKING ${tgtShort} (${lockPct}%)`;
        }

        if (v.isShotDown) {
          botTxt = '🚨 MAYDAY — PRESS [E] TO EJECT!';
        } else if (v.isStalling) {
          botTxt = '⚠️ STALL WARNING — HOLD [W] & LOWER NOSE';
        } else if ((v.flareActiveTimer || 0) > 0) {
          botTxt =
            v.aircraftRole === 'b2_spirit'
              ? `🦇 RAM CLOAK ACTIVE (${v.flareActiveTimer.toFixed(1)}S)`
              : `✨ FLARES & ECM ACTIVE (${v.flareActiveTimer.toFixed(1)}S)`;
        }
      } else if (v.type === 'aa' || v.type === 'emplace_aa') {
        const lockTgt = this.player?.aircraftLockTarget;
        const lockPct = Math.round((this.player?.aircraftLockProgress || 0) * 100);
        if (lockTgt) {
          const tgtShort = (lockTgt.name || 'AIRCRAFT').split(' ')[0];
          botTxt =
            lockPct >= 100
              ? `🔒 SAM LOCKED ON ${tgtShort} — PRESS [SPACE]!`
              : `📡 TRACKING ${tgtShort} (${lockPct}%)`;
        }
      } else if (v.type === 'trebuchet' || v.type === 'emplace_mortar') {
        const rng = Math.round(this.player?.mortarRangeM || 200);
        topTxt = `🎯 IMPACT ARC ${rng}M`;
      } else if (v.type === 'tank' || v.type === 'apc' || v.type === 'aa') {
        const sub = v.subsystems || {};
        const fuelVal = Math.round(v.fuelPct ?? 100);
        if (v._crewRepairActive) {
          botTxt = `🔧 CREW REPAIRING ${v._crewRepairTarget || 'SUBSYSTEM'} (${Math.round((v._crewRepairProgress || 0) * 100)}%) — HOLD [R]`;
        } else if (sub.mainGun === 'BROKEN') {
          botTxt = '💥 MAIN GUN BROKEN — HOLD [R] TO REPAIR (COAX [SPACE] OK)';
        } else if (sub.turret === 'JAMMED') {
          botTxt = '🔧 TURRET RING JAMMED — CANNOT TURN CANNON (HOLD [R] REPAIR)';
        } else if (fuelVal <= 0) {
          botTxt = '⛽ OUT OF FUEL — ENGINE STALLED (HOLD [R] TO PATCH & REFUEL)';
        } else if (sub.engine === 'FUEL_LEAK') {
          botTxt = `⛽ FUEL LEAK (${fuelVal}% LEFT) — HOLD [R] TO PATCH`;
        } else if (sub.tracks === 'BROKEN') {
          botTxt = '⛓️ TRACKS BROKEN — LIMP MODE (HOLD [R] TO REPAIR)';
        } else if (sub.optics && sub.optics !== 'OK') {
          botTxt = '🔭 OPTICS CRACKED — HOLD [R] OR [F] WRENCH TO REPAIR';
        } else if (v.fireCooldown > 0.05 && v.weaponType === 'tank_cannon') {
          botTxt = `⏳ RELOADING (${v.fireCooldown.toFixed(1)}S)`;
        } else if (v.coaxOverheated) {
          botTxt = '🔥 COAX OVERHEATED';
        }
      }
      if (v.isAircraft && (v.sensorGlitchTimer || 0) > 0) {
        botTxt = `📡 HUD / TGP SENSOR GLITCH (${v.sensorGlitchTimer.toFixed(1)}S)`;
      }

      this._setText(topTagEl, topTxt);
      this._setText(botTagEl, botTxt);
      topTagEl.classList.toggle('hidden', !topTxt);
      botTagEl.classList.toggle('hidden', !botTxt);
    }
  },

  // Vehicle Orientation & Telemetry Panel (Bottom-Right, Custom SVG & Gauges per Vehicle)
  updateVehicleOrientationHud(v) {
    if (!v) return;
    const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

    let hullDeg = Math.round(((-v.yaw * 180) / Math.PI) % 360);
    if (hullDeg < 0) hullDeg += 360;
    const hullDirStr = dirs[Math.round(hullDeg / 45) % 8];

    const rawTurretYaw = v.turretYaw !== undefined ? v.turretYaw : this.player.yaw;
    let turretDeg = Math.round(((-rawTurretYaw * 180) / Math.PI) % 360);
    if (turretDeg < 0) turretDeg += 360;
    const turretDirStr = dirs[Math.round(turretDeg / 45) % 8];

    // Relative angle of Hull compared to our Turret/Camera Viewpoint (12 o'clock = 0 deg)
    const hullRelDeg = ((hullDeg - turretDeg + 540) % 360) - 180;
    // Relative angle of Turret compared to Hull nose (+Right / -Left)
    const turretOffsetDeg = ((turretDeg - hullDeg + 540) % 360) - 180;

    // 1. Rotate SVG World Compass Ring (-turretDeg) & Vehicle Hull Silhouette (hullRelDeg)
    const isMotoDash = v.type === 'bike' || v.type === 'atv';
    const compassGroup = this.el('veh-svg-compass');
    if (compassGroup) {
      compassGroup.style.display = isMotoDash ? 'none' : '';
      if (!isMotoDash) {
        compassGroup.setAttribute('transform', `rotate(${-turretDeg} 60 60)`);
      }
    }
    const hullGroup = this.el('veh-svg-hull');
    const turretGroup = this.el('veh-svg-turret');
    if (hullGroup) {
      if (isMotoDash) {
        const leanDeg = Math.max(-38, Math.min(38, Math.round(((v.roll || 0) * 180) / Math.PI)));
        hullGroup.setAttribute('transform', `rotate(${leanDeg} 60 60)`);
      } else {
        hullGroup.setAttribute('transform', `rotate(${hullRelDeg} 60 60)`);
      }
    }

    // 1B. Dynamically Adapt Vehicle SVG Silhouette, Panel Title & Telemetry Labels per Vehicle Type
    if (hullGroup && turretGroup && this._lastHudVehSvgType !== v.type) {
      this._lastHudVehSvgType = v.type;
      const titleEl = this.el('veh-orient-title');
      const legTurEl = this.el('veh-leg-turret');
      const legHulEl = this.el('veh-leg-hull');
      const lbl1El = this.el('vor-lbl-1');
      const lbl2El = this.el('vor-lbl-2');
      const lbl3El = this.el('vor-lbl-3');
      const lbl4El = this.el('vor-lbl-4');
      const bannerCtrlEl = this.el('veh-banner-controls');

      let hullSvg = '';
      let turretSvg = '';
      let pTitle = 'MBT FIRE CONTROL & ARMOR';
      let legTur = '▲ TURRET AIM';
      let legHul = '▬ HULL FRONT';
      let l1 = 'TURRET HDG';
      let l2 = 'HULL HDG';
      let l3 = 'SLEW OFFSET';
      let l4 = 'DRIVE GEAR';
      let ctrlText = 'WASD Drive • Mouse Aim Turret • [1/2] Weapons • [E] Exit';

      if (v.type === 'bike' || v.type === 'atv') {
        const isAtv = v.type === 'atv';
        pTitle = isAtv ? 'QUAD ATV DIGITAL TACH & LEAN' : 'MOTO TACHOMETER & LEAN GAUGE';
        legTur = '▲ RPM / SPEED';
        legHul = '▬ LEAN ANGLE';
        l1 = 'RIDER AIM';
        l2 = isAtv ? 'QUAD HDG' : 'BIKE HDG';
        l3 = 'LEAN / LOOK';
        l4 = 'GEAR & RPM';
        ctrlText = isAtv
          ? 'W/S Throttle/Reverse • A/D Steer Quad • [SPACE] Overdrive Boost • LMB Fire Dual PDW • [E] Dismount'
          : 'W/S Throttle/Brake • A/D Lean & Steer • [SPACE] Wheelie/Boost • LMB Fire SMG • [E] Dismount';
        // Tilting Bike/Quad Lean Horizon inside hullGroup
        hullSvg = `
          <line x1="22" y1="60" x2="98" y2="60" stroke="rgba(46, 204, 113, 0.45)" stroke-width="1.6" stroke-dasharray="3 2"/>
          <line x1="34" y1="48" x2="86" y2="48" stroke="#2ecc71" stroke-width="2.8" stroke-linecap="round"/>
          <circle cx="60" cy="60" r="5" fill="#2ecc71"/>
          <line x1="60" y1="36" x2="60" y2="84" stroke="#2ecc71" stroke-width="2.4" stroke-linecap="round"/>
        `;
        // Motorsport Analog Tachometer Arc + Rotating Needle + Digital Speedo Readout inside turretGroup
        turretSvg = `
          <path d="M 24 84 A 44 44 0 1 1 96 84" fill="none" stroke="rgba(0, 210, 211, 0.35)" stroke-width="5" stroke-linecap="round"/>
          <path d="M 84 26 A 44 44 0 0 1 96 84" fill="none" stroke="rgba(255, 82, 82, 0.75)" stroke-width="5" stroke-linecap="round"/>
          <g id="moto-tach-needle" transform="rotate(-120 60 60)">
            <line x1="60" y1="60" x2="60" y2="18" stroke="#ff5252" stroke-width="2.6" stroke-linecap="round"/>
          </g>
          <rect x="34" y="68" width="52" height="30" rx="4" fill="rgba(6, 12, 18, 0.94)" stroke="rgba(0, 210, 211, 0.6)" stroke-width="1.2"/>
          <text id="moto-dial-kmh" x="60" y="83" fill="#00d2d3" font-size="12" font-weight="900" font-family="Consolas, monospace" text-anchor="middle">000</text>
          <text id="moto-dial-gear" x="60" y="94" fill="#f1c40f" font-size="7.5" font-weight="900" text-anchor="middle">KM/H • N</text>
        `;
      } else if (v.type === 'truck_transport') {
        pTitle = '6×6 TROOP & LOGISTICS CONVOY';
        legTur = '▲ CAB VIEW';
        legHul = '▬ 6×6 CHASSIS';
        l1 = 'VIEW HDG';
        l2 = 'CHASSIS HDG';
        l3 = 'LOOK OFFSET';
        l4 = 'DRIVETRAIN';
        ctrlText =
          'WASD Drive 6×6 Convoy • 10 Seats + <=14m Squad Resupply Aura • [F1–F8] Seats • [E] Exit';
        hullSvg = `
          <rect x="35" y="25" width="6" height="14" rx="2" fill="rgba(25, 32, 38, 0.95)" stroke="#2ecc71" stroke-width="1.3"/>
          <rect x="79" y="25" width="6" height="14" rx="2" fill="rgba(25, 32, 38, 0.95)" stroke="#2ecc71" stroke-width="1.3"/>
          <rect x="35" y="58" width="6" height="13" rx="2" fill="rgba(25, 32, 38, 0.95)" stroke="#2ecc71" stroke-width="1.3"/>
          <rect x="79" y="58" width="6" height="13" rx="2" fill="rgba(25, 32, 38, 0.95)" stroke="#2ecc71" stroke-width="1.3"/>
          <rect x="35" y="75" width="6" height="13" rx="2" fill="rgba(25, 32, 38, 0.95)" stroke="#2ecc71" stroke-width="1.3"/>
          <rect x="79" y="75" width="6" height="13" rx="2" fill="rgba(25, 32, 38, 0.95)" stroke="#2ecc71" stroke-width="1.3"/>
          <rect x="41" y="22" width="38" height="23" rx="4" fill="rgba(46, 204, 113, 0.28)" stroke="#2ecc71" stroke-width="2"/>
          <rect x="45" y="29" width="30" height="9" rx="2" fill="rgba(0, 210, 211, 0.22)" stroke="#2ecc71" stroke-width="1.2"/>
          <rect x="41" y="47" width="38" height="45" rx="3" fill="rgba(46, 204, 113, 0.16)" stroke="#2ecc71" stroke-width="1.9"/>
          <line x1="47" y1="51" x2="47" y2="87" stroke="rgba(123, 237, 159, 0.55)" stroke-width="2.4" stroke-linecap="round"/>
          <line x1="73" y1="51" x2="73" y2="87" stroke="rgba(123, 237, 159, 0.55)" stroke-width="2.4" stroke-linecap="round"/>
          <polygon points="60,15 53,22 67,22" fill="#2ecc71"/>
          <text x="60" y="74" fill="#2ecc71" font-size="7.5" font-weight="900" text-anchor="middle">6×6</text>
        `;
        turretSvg = `
          <polygon points="60,42 36,10 84,10" fill="rgba(0, 210, 211, 0.13)"/>
          <line x1="60" y1="42" x2="60" y2="14" stroke="#00d2d3" stroke-width="1.8" stroke-dasharray="3 2"/>
          <polygon points="60,10 56,18 64,18" fill="#00d2d3"/>
          <circle cx="60" cy="42" r="4.5" fill="rgba(12, 22, 32, 0.95)" stroke="#00d2d3" stroke-width="1.8"/>
        `;
      } else if (v.type === 'humvee') {
        pTitle = '4×4 TACTICAL MRAP & RWS';
        legTur = '▲ .50 CAL RWS';
        legHul = '▬ 4×4 CHASSIS';
        l1 = 'RWS HDG';
        l2 = 'CHASSIS HDG';
        l3 = 'MOUNT OFFSET';
        l4 = 'DRIVETRAIN';
        ctrlText = 'WASD Drive 4×4 • Mouse Aim Roof .50 Cal HMG • LMB Fire • [E] Exit Vehicle';
        hullSvg = `
          <rect x="35" y="32" width="6" height="16" rx="2" fill="rgba(25, 32, 38, 0.95)" stroke="#2ecc71" stroke-width="1.3"/>
          <rect x="79" y="32" width="6" height="16" rx="2" fill="rgba(25, 32, 38, 0.95)" stroke="#2ecc71" stroke-width="1.3"/>
          <rect x="35" y="72" width="6" height="16" rx="2" fill="rgba(25, 32, 38, 0.95)" stroke="#2ecc71" stroke-width="1.3"/>
          <rect x="79" y="72" width="6" height="16" rx="2" fill="rgba(25, 32, 38, 0.95)" stroke="#2ecc71" stroke-width="1.3"/>
          <rect x="41" y="27" width="38" height="66" rx="5" fill="rgba(46, 204, 113, 0.22)" stroke="#2ecc71" stroke-width="2"/>
          <rect x="45" y="42" width="30" height="12" rx="2" fill="rgba(0, 210, 211, 0.18)" stroke="#2ecc71" stroke-width="1.2"/>
          <polygon points="60,21 53,27 67,27" fill="#2ecc71"/>
          <text x="60" y="84" fill="#2ecc71" font-size="7.5" font-weight="900" text-anchor="middle">4×4</text>
        `;
        turretSvg = `
          <polygon points="60,60 40,12 80,12" fill="rgba(0, 210, 211, 0.10)"/>
          <line x1="60" y1="52" x2="60" y2="16" stroke="#00d2d3" stroke-width="3.2" stroke-linecap="round"/>
          <circle cx="60" cy="60" r="9" fill="rgba(12, 22, 32, 0.95)" stroke="#00d2d3" stroke-width="2"/>
          <polygon points="60,11 56,19 64,19" fill="#00d2d3"/>
        `;
      } else if (v.type === 'apc') {
        pTitle = '8×8 AMPHIBIOUS IFV / APC';
        legTur = '▲ 30MM TURRET';
        legHul = '▬ 8×8 HULL';
        l1 = 'TURRET HDG';
        l2 = '8×8 HULL HDG';
        l3 = 'TURRET OFFSET';
        l4 = '8×8 DRIVE';
        ctrlText = 'WASD Drive 8×8 IFV • Mouse Aim 30mm Autocannon • [1] 30mm HE / [2/SPACE] Coax MG • [E] Exit';
        hullSvg = `
          <rect x="35" y="28" width="5" height="11" rx="1.5" fill="rgba(25, 32, 38, 0.95)" stroke="#2ecc71" stroke-width="1.1"/>
          <rect x="35" y="43" width="5" height="11" rx="1.5" fill="rgba(25, 32, 38, 0.95)" stroke="#2ecc71" stroke-width="1.1"/>
          <rect x="35" y="64" width="5" height="11" rx="1.5" fill="rgba(25, 32, 38, 0.95)" stroke="#2ecc71" stroke-width="1.1"/>
          <rect x="35" y="79" width="5" height="11" rx="1.5" fill="rgba(25, 32, 38, 0.95)" stroke="#2ecc71" stroke-width="1.1"/>
          <rect x="80" y="28" width="5" height="11" rx="1.5" fill="rgba(25, 32, 38, 0.95)" stroke="#2ecc71" stroke-width="1.1"/>
          <rect x="80" y="43" width="5" height="11" rx="1.5" fill="rgba(25, 32, 38, 0.95)" stroke="#2ecc71" stroke-width="1.1"/>
          <rect x="80" y="64" width="5" height="11" rx="1.5" fill="rgba(25, 32, 38, 0.95)" stroke="#2ecc71" stroke-width="1.1"/>
          <rect x="80" y="79" width="5" height="11" rx="1.5" fill="rgba(25, 32, 38, 0.95)" stroke="#2ecc71" stroke-width="1.1"/>
          <polygon points="48,23 72,23 80,35 80,92 40,92 40,35" fill="rgba(46, 204, 113, 0.22)" stroke="#2ecc71" stroke-width="2"/>
          <polygon points="60,17 53,23 67,23" fill="#2ecc71"/>
          <text x="60" y="85" fill="#2ecc71" font-size="7.5" font-weight="900" text-anchor="middle">8×8 IFV</text>
        `;
        turretSvg = `
          <polygon points="60,60 38,12 82,12" fill="rgba(0, 210, 211, 0.11)"/>
          <line x1="60" y1="50" x2="60" y2="14" stroke="#00d2d3" stroke-width="3.6" stroke-linecap="round"/>
          <polygon points="52,47 68,47 72,68 48,68" fill="rgba(12, 22, 32, 0.95)" stroke="#00d2d3" stroke-width="2"/>
          <polygon points="60,9 55,17 65,17" fill="#00d2d3"/>
        `;
      } else if (v.type === 'aa' || v.type === 'emplace_aa') {
        const isStaticAa = v.type === 'emplace_aa';
        pTitle = isStaticAa ? 'STATIC AA FLAK & SAM PIT' : 'SPAAG AIR-DEFENSE RADAR & FLAK';
        legTur = '▲ TWIN AA + SAM';
        legHul = isStaticAa ? '▬ SANDBAG PIT' : '▬ SPAAG HULL';
        l1 = 'RADAR HDG';
        l2 = isStaticAa ? 'PIT BEARING' : 'CHASSIS HDG';
        l3 = 'TURRET OFFSET';
        l4 = isStaticAa ? 'EMPLACEMENT' : 'CHASSIS DRIVE';
        ctrlText = isStaticAa
          ? 'Mouse Aim Twin AA Flak & SAM Radar • LMB Twin AA • [SPACE] Fire Locked SAM • [E] Exit'
          : 'WASD Drive • Mouse Aim Flak & SAM Radar • LMB Twin AA • [SPACE] Fire Locked SAM • [E] Exit';
        hullSvg = isStaticAa
          ? `
          <circle cx="60" cy="60" r="30" fill="rgba(46, 204, 113, 0.14)" stroke="#2ecc71" stroke-width="2.2" stroke-dasharray="6 3"/>
          <circle cx="60" cy="60" r="20" fill="none" stroke="rgba(46, 204, 113, 0.4)" stroke-width="1.2"/>
          <polygon points="60,24 53,32 67,32" fill="#2ecc71"/>
          <text x="60" y="86" fill="#2ecc71" font-size="6.8" font-weight="900" text-anchor="middle">AA PIT</text>
        `
          : `
          <rect x="36" y="28" width="7" height="64" rx="2" fill="rgba(39, 174, 96, 0.25)" stroke="#2ecc71" stroke-width="1.5"/>
          <rect x="77" y="28" width="7" height="64" rx="2" fill="rgba(39, 174, 96, 0.25)" stroke="#2ecc71" stroke-width="1.5"/>
          <rect x="43" y="30" width="34" height="60" rx="4" fill="rgba(46, 204, 113, 0.2)" stroke="#2ecc71" stroke-width="2"/>
          <polygon points="60,21 52,30 68,30" fill="#2ecc71"/>
          <text x="60" y="83" fill="#2ecc71" font-size="7.5" font-weight="900" text-anchor="middle">SPAAG</text>
        `;
        turretSvg = `
          <polygon points="60,60 34,12 86,12" fill="rgba(0, 210, 211, 0.12)"/>
          <line x1="55" y1="50" x2="55" y2="15" stroke="#00d2d3" stroke-width="2.8" stroke-linecap="round"/>
          <line x1="65" y1="50" x2="65" y2="15" stroke="#00d2d3" stroke-width="2.8" stroke-linecap="round"/>
          <rect x="44" y="52" width="5" height="14" rx="1" fill="#f39c12" stroke="#00d2d3" stroke-width="1.2"/>
          <rect x="71" y="52" width="5" height="14" rx="1" fill="#f39c12" stroke="#00d2d3" stroke-width="1.2"/>
          <circle cx="60" cy="60" r="12" fill="rgba(12, 22, 32, 0.95)" stroke="#00d2d3" stroke-width="2.2"/>
          <path d="M 51 69 Q 60 76 69 69" fill="none" stroke="#f1c40f" stroke-width="2.2"/>
        `;
      } else if (v.type === 'warhorse') {
        pTitle = 'CAVALRY DESTRIER MOUNT';
        legTur = '▲ ARCHER AIM';
        legHul = '▬ STEED BODY';
        l1 = 'BOW AIM HDG';
        l2 = 'STEED HDG';
        l3 = 'SADDLE ANGLE';
        l4 = 'GAIT SPEED';
        ctrlText = 'W/S Gallop/Trot • A/D Turn Steed • [SPACE] Rear / Jump • LMB Loose Warbow Arrow • [E] Dismount';
        hullSvg = `
          <ellipse cx="60" cy="64" rx="11" ry="22" fill="rgba(212, 172, 13, 0.25)" stroke="#f1c40f" stroke-width="2"/>
          <ellipse cx="60" cy="36" rx="6" ry="11" fill="rgba(212, 172, 13, 0.35)" stroke="#f1c40f" stroke-width="1.8"/>
          <polygon points="55,27 53,21 58,25" fill="#f1c40f"/>
          <polygon points="65,27 67,21 62,25" fill="#f1c40f"/>
          <path d="M 60 86 Q 57 95 62 98" fill="none" stroke="#f1c40f" stroke-width="2.5" stroke-linecap="round"/>
          <text x="60" y="68" fill="#f1c40f" font-size="6.5" font-weight="900" text-anchor="middle">STEED</text>
        `;
        turretSvg = `
          <polygon points="60,60 38,12 82,12" fill="rgba(0, 210, 211, 0.10)"/>
          <path d="M 46 34 Q 60 22 74 34" fill="none" stroke="#00d2d3" stroke-width="2.4"/>
          <line x1="46" y1="34" x2="74" y2="34" stroke="rgba(0, 210, 211, 0.55)" stroke-width="1.2"/>
          <line x1="60" y1="56" x2="60" y2="15" stroke="#00d2d3" stroke-width="2.4" stroke-linecap="round"/>
          <polygon points="60,10 56,18 64,18" fill="#00d2d3"/>
          <circle cx="60" cy="56" r="6" fill="rgba(12, 22, 32, 0.95)" stroke="#00d2d3" stroke-width="2"/>
        `;
      } else if (v.type === 'trebuchet') {
        pTitle = 'SIEGE TREBUCHET BALLISTICS';
        legTur = '▲ SLING ARC';
        legHul = '▬ OAK A-FRAME';
        l1 = 'FIRING AZIMUTH';
        l2 = 'FRAME BEARING';
        l3 = 'TRAVERSE';
        l4 = 'IMPACT RANGE';
        ctrlText = 'A/D Traverse Timber Frame • W/S Adjust Boulder Range • LMB Loose Flaming Boulder • [T/G] Crew • [E] Leave';
        hullSvg = `
          <rect x="38" y="28" width="6" height="64" rx="1.5" fill="rgba(211, 84, 0, 0.30)" stroke="#e67e22" stroke-width="1.8"/>
          <rect x="76" y="28" width="6" height="64" rx="1.5" fill="rgba(211, 84, 0, 0.30)" stroke="#e67e22" stroke-width="1.8"/>
          <line x1="38" y1="36" x2="82" y2="36" stroke="#e67e22" stroke-width="2.2"/>
          <line x1="38" y1="54" x2="82" y2="54" stroke="#e67e22" stroke-width="2.5"/>
          <line x1="38" y1="84" x2="82" y2="84" stroke="#e67e22" stroke-width="2.2"/>
          <polygon points="60,20 53,28 67,28" fill="#e67e22"/>
          <text x="60" y="74" fill="#f39c12" font-size="6.5" font-weight="900" text-anchor="middle">SIEGE</text>
        `;
        turretSvg = `
          <polygon points="60,60 42,10 78,10" fill="rgba(243, 156, 18, 0.14)"/>
          <line x1="60" y1="82" x2="60" y2="16" stroke="#f1c40f" stroke-width="4" stroke-linecap="round"/>
          <rect x="52" y="38" width="16" height="10" rx="2" fill="rgba(44, 62, 80, 0.95)" stroke="#f39c12" stroke-width="1.8"/>
          <circle cx="60" cy="82" r="5" fill="#e74c3c" stroke="#f1c40f" stroke-width="1.5"/>
          <polygon points="60,9 55,18 65,18" fill="#f1c40f"/>
        `;
      } else if (v.type === 'trex_mount' || v.type === 'raptor_mount') {
        const isTrex = v.type === 'trex_mount';
        pTitle = isTrex ? 'APEX T-REX PREDATOR' : 'VELOCIRAPTOR PACK HUNTER';
        legTur = '▲ JAW / TALON AIM';
        legHul = '▬ THEROPOD BODY';
        l1 = 'GAZE HDG';
        l2 = 'BODY HDG';
        l3 = 'NECK ANGLE';
        l4 = 'STRIDE SPEED';
        ctrlText = 'WASD Sprint/Stalk • Mouse Aim Jaws • LMB Savage Bite / Claws • [SPACE] Leap / Roar • [E] Release';
        hullSvg = `
          <ellipse cx="60" cy="60" rx="${isTrex ? 14 : 10}" ry="22" fill="rgba(231, 76, 60, 0.25)" stroke="#ff5252" stroke-width="2"/>
          <polygon points="52,40 60,20 68,40" fill="rgba(231, 76, 60, 0.35)" stroke="#ff5252" stroke-width="1.8"/>
          <path d="M 60 82 Q 55 95 63 102" fill="none" stroke="#ff5252" stroke-width="3.2" stroke-linecap="round"/>
          <text x="60" y="64" fill="#ff5252" font-size="6.5" font-weight="900" text-anchor="middle">${isTrex ? 'T-REX' : 'RAPTOR'}</text>
        `;
        turretSvg = `
          <polygon points="60,60 36,12 84,12" fill="rgba(255, 82, 82, 0.14)"/>
          <line x1="60" y1="54" x2="60" y2="16" stroke="#ff5252" stroke-width="3" stroke-linecap="round"/>
          <polygon points="60,10 54,19 66,19" fill="#ff5252"/>
          <circle cx="60" cy="56" r="7" fill="rgba(28, 14, 14, 0.95)" stroke="#ff5252" stroke-width="2"/>
        `;
      } else if (v.type === 'emplace_mortar' || v.type === 'emplace_hmg') {
        const isMortar = v.type === 'emplace_mortar';
        pTitle = isMortar ? '81MM INDIRECT MORTAR PIT' : 'HEAVY MG BUNKER EMPLACEMENT';
        legTur = isMortar ? '▲ TUBE AZIMUTH' : '▲ HMG BARREL';
        legHul = '▬ SANDBAG PIT';
        l1 = 'BARREL HDG';
        l2 = 'MOUNT HDG';
        l3 = 'TRAVERSE ARC';
        l4 = isMortar ? 'IMPACT RANGE' : 'MOUNT STATUS';
        ctrlText = isMortar
          ? 'A/D Traverse Tube • W/S Elevation Range • LMB Fire 81mm HE • [SPACE] 3-Round Barrage • [E] Exit'
          : 'Mouse Aim HMG • LMB Sustained .50 Cal Fire • [E] Dismount Emplacement';
        hullSvg = `
          <circle cx="60" cy="60" r="28" fill="rgba(46, 204, 113, 0.15)" stroke="#2ecc71" stroke-width="2" stroke-dasharray="6 3"/>
          <line x1="60" y1="60" x2="40" y2="82" stroke="#2ecc71" stroke-width="2.2"/>
          <line x1="60" y1="60" x2="80" y2="82" stroke="#2ecc71" stroke-width="2.2"/>
          <polygon points="60,26 53,34 67,34" fill="#2ecc71"/>
        `;
        turretSvg = `
          <polygon points="60,60 40,12 80,12" fill="rgba(0, 210, 211, 0.12)"/>
          <line x1="60" y1="58" x2="60" y2="16" stroke="#00d2d3" stroke-width="4.2" stroke-linecap="round"/>
          <circle cx="60" cy="60" r="9" fill="rgba(12, 22, 32, 0.95)" stroke="#00d2d3" stroke-width="2"/>
          <polygon points="60,10 55,18 65,18" fill="#00d2d3"/>
        `;
      } else {
        // Default: Main Battle Tank ('tank') with Live Directional Armor Zone Bars (Front Glacis, Left/Right Skirts, Rear Engine Deck)
        hullSvg = `
          <rect id="tank-svg-armor-front" x="42" y="22" width="36" height="5" rx="2" fill="#2ecc71"/>
          <rect id="tank-svg-armor-left" x="35" y="28" width="7" height="64" rx="2" fill="rgba(39, 174, 96, 0.35)" stroke="#2ecc71" stroke-width="1.6"/>
          <rect id="tank-svg-armor-right" x="78" y="28" width="7" height="64" rx="2" fill="rgba(39, 174, 96, 0.35)" stroke="#2ecc71" stroke-width="1.6"/>
          <rect id="tank-svg-armor-rear" x="42" y="92" width="36" height="5" rx="2" fill="#2ecc71"/>
          <rect id="tank-svg-hull-body" x="43" y="30" width="34" height="60" rx="4" fill="rgba(46, 204, 113, 0.22)" stroke="#2ecc71" stroke-width="2"/>
          <polygon points="60,16 53,22 67,22" fill="#2ecc71"/>
          <text id="tank-svg-hull-pct" x="60" y="83" fill="#2ecc71" font-size="8" font-weight="900" text-anchor="middle">100%</text>
        `;
        turretSvg = `
          <polygon points="60,60 36,12 84,12" fill="rgba(0, 210, 211, 0.11)"/>
          <line x1="60" y1="60" x2="36" y2="12" stroke="rgba(0, 210, 211, 0.35)" stroke-width="1" stroke-dasharray="3 3"/>
          <line x1="60" y1="60" x2="84" y2="12" stroke="rgba(0, 210, 211, 0.35)" stroke-width="1" stroke-dasharray="3 3"/>
          <line x1="60" y1="48" x2="60" y2="14" stroke="#00d2d3" stroke-width="4.5" stroke-linecap="round"/>
          <line x1="65" y1="48" x2="65" y2="28" stroke="#f39c12" stroke-width="2" stroke-linecap="round"/>
          <polygon points="60,9 55,17 65,17" fill="#00d2d3"/>
          <circle cx="60" cy="60" r="13" fill="rgba(12, 22, 32, 0.95)" stroke="#00d2d3" stroke-width="2.2"/>
          <circle cx="60" cy="60" r="3" fill="#00d2d3"/>
        `;
      }

      hullGroup.innerHTML = hullSvg;
      turretGroup.innerHTML = turretSvg;
      hullGroup._tankSvgRefs = null;
      hullGroup._lastTankArmorSig = '';
      turretGroup._motoSvgRefs = null;
      if (titleEl) titleEl.textContent = pTitle;
      if (legTurEl) legTurEl.textContent = legTur;
      if (legHulEl) legHulEl.textContent = legHul;
      if (lbl1El) lbl1El.textContent = l1;
      if (lbl2El) lbl2El.textContent = l2;
      if (lbl3El) lbl3El.textContent = l3;
      if (lbl4El) lbl4El.textContent = l4;
      if (bannerCtrlEl) bannerCtrlEl.textContent = ctrlText;
    }

    if (v.type === 'tank' && hullGroup) {
      const hullPct = Math.max(
        0,
        Math.min(100, Math.round(v.hullIntegrityPct ?? (v.hp / Math.max(1, v.maxHp)) * 100))
      );
      const az = v.armorZones || { front: 100, left: 100, right: 100, rear: 100 };
      const zoneColor = (pct) => (pct < 38 ? '#ff5252' : pct < 70 ? '#f39c12' : '#2ecc71');
      const fCol = zoneColor(az.front ?? 100);
      const lCol = zoneColor(az.left ?? 100);
      const rCol = zoneColor(az.right ?? 100);
      const bCol = zoneColor(az.rear ?? 100);
      const hCol = zoneColor(hullPct);
      const armorSig = `${hullPct}|${fCol}|${lCol}|${rCol}|${bCol}`;
      if (hullGroup._lastTankArmorSig !== armorSig) {
        hullGroup._lastTankArmorSig = armorSig;
        let refs = hullGroup._tankSvgRefs;
        if (!refs) {
          refs = {
            fEl: hullGroup.querySelector('#tank-svg-armor-front'),
            lEl: hullGroup.querySelector('#tank-svg-armor-left'),
            rEl: hullGroup.querySelector('#tank-svg-armor-right'),
            bEl: hullGroup.querySelector('#tank-svg-armor-rear'),
            bodyEl: hullGroup.querySelector('#tank-svg-hull-body'),
            pctEl: hullGroup.querySelector('#tank-svg-hull-pct')
          };
          hullGroup._tankSvgRefs = refs;
        }
        if (refs.fEl) refs.fEl.setAttribute('fill', fCol);
        if (refs.lEl) refs.lEl.setAttribute('stroke', lCol);
        if (refs.rEl) refs.rEl.setAttribute('stroke', rCol);
        if (refs.bEl) refs.bEl.setAttribute('fill', bCol);
        if (refs.bodyEl) refs.bodyEl.setAttribute('stroke', hCol);
        if (refs.pctEl) {
          refs.pctEl.textContent = `${hullPct}%`;
          refs.pctEl.setAttribute('fill', hCol);
        }
      }
    }

    if (isMotoDash && turretGroup) {
      const kmh = Math.round(Math.abs(v.forwardSpeed || 0) * 3.6);
      const maxKmh = Math.max(80, Math.round((v.speed || 32) * 3.6));
      const rpmFrac = v.engineRpm
        ? Math.min(1, Math.max(0, (v.engineRpm - 1200) / 10800))
        : Math.min(1, kmh / maxKmh);
      const needleDeg = -120 + rpmFrac * 240;
      let mRefs = turretGroup._motoSvgRefs;
      if (!mRefs) {
        mRefs = {
          needleEl: turretGroup.querySelector('#moto-tach-needle'),
          dialKmhEl: turretGroup.querySelector('#moto-dial-kmh'),
          dialGearEl: turretGroup.querySelector('#moto-dial-gear')
        };
        turretGroup._motoSvgRefs = mRefs;
      }
      if (mRefs.needleEl) {
        const rotStr = `rotate(${needleDeg.toFixed(1)} 60 60)`;
        if (mRefs.needleEl._lastRot !== rotStr) {
          mRefs.needleEl._lastRot = rotStr;
          mRefs.needleEl.setAttribute('transform', rotStr);
        }
      }
      if (mRefs.dialKmhEl) this._setText(mRefs.dialKmhEl, String(kmh).padStart(3, '0'));
      if (mRefs.dialGearEl) {
        const gStr = v.isElectric ? 'EV' : `G${v.currentGear || 'N'}`;
        this._setText(mRefs.dialGearEl, `KM/H • ${gStr}`);
      }
    }

    // 2. Rotate Peripheral Hull Ring around Center Gunner Reticle
    const reticleHullRing = this.el('reticle-hull-ring');
    if (reticleHullRing) {
      const ringTr = `rotate(${hullRelDeg}deg)`;
      if (reticleHullRing._lastTransform !== ringTr) {
        reticleHullRing._lastTransform = ringTr;
        reticleHullRing.style.transform = ringTr;
      }
    }
    const reticleHullChevron = this.el('reticle-hull-chevron');
    if (reticleHullChevron) {
      const hullWord =
        v.type === 'bike' || v.type === 'atv'
          ? 'FRAME'
          : v.type === 'warhorse'
          ? 'STEED'
          : v.type === 'trebuchet'
          ? 'A-FRAME'
          : 'HULL';
      this._setText(
        reticleHullChevron,
        Math.abs(hullRelDeg) <= 6
          ? `▲ ${hullWord} ALIGNED`
          : `▲ ${hullWord} (${hullRelDeg > 0 ? '+' : ''}${Math.round(hullRelDeg)}°)`
      );
    }

    // 3. Update Digital Heading Readouts
    const turretHdgEl = this.el('veh-turret-hdg-val');
    if (turretHdgEl) {
      turretHdgEl.textContent = `${String(turretDeg).padStart(3, '0')}° ${turretDirStr}`;
    }
    const hullHdgEl = this.el('veh-hull-hdg-val');
    if (hullHdgEl) {
      hullHdgEl.textContent = `${String(hullDeg).padStart(3, '0')}° ${hullDirStr}`;
    }
    const offsetEl = this.el('veh-offset-val');
    if (offsetEl) {
      const absOff = Math.abs(Math.round(turretOffsetDeg));
      if (absOff <= 5) {
        offsetEl.textContent = `ALIGNED (${absOff}°)`;
        offsetEl.className = 'vor-val aligned';
      } else {
        const side = turretOffsetDeg > 0 ? 'RIGHT' : 'LEFT';
        offsetEl.textContent = `${turretOffsetDeg > 0 ? '+' : '-'}${absOff}° ${side}`;
        offsetEl.className = 'vor-val offset';
      }
    }
    const gearEl = this.el('veh-gear-val');
    if (gearEl) {
      const spd = v.forwardSpeed || 0;
      const kmh = Math.round(Math.abs(spd) * 3.6);
      const maxKmh = Math.round((v.speed || 0) * 3.6);
      if (v.isAircraft) {
        const gY = this.world ? this.world.getGroundHeightAt(v.pos.x, v.pos.z) : 0;
        const alt = Math.max(0, Math.round(v.pos.y - gY));
        gearEl.textContent = `ALT ${alt}M • ${kmh} KM/H`;
      } else if (v.type === 'trebuchet' || v.type === 'emplace_mortar') {
        const rng = Math.round(this.player?.mortarRangeM || 200);
        gearEl.textContent = `ARC ${rng}M • STATIC`;
      } else if (v.type === 'warhorse' || v.type === 'trex_mount' || v.type === 'raptor_mount') {
        const gait =
          kmh > maxKmh * 0.72 ? 'GALLOP' : kmh > maxKmh * 0.3 ? 'CANTER' : kmh > 2 ? 'TROT' : 'HALT';
        gearEl.textContent = `${gait} • ${kmh}/${maxKmh} KM/H`;
      } else if (v.type === 'bike' || v.type === 'atv') {
        const gearLabel = v.isElectric
          ? spd > 0.3
            ? 'DIRECT EV'
            : spd < -0.3
            ? 'REV EV'
            : 'READY EV'
          : typeof v.currentGear === 'number'
          ? `GEAR ${v.currentGear}`
          : `GEAR ${v.currentGear || 'N'}`;
        const rpmVal = v.engineRpm || (v.isElectric ? 0 : 1400);
        gearEl.textContent = `${gearLabel} • ${rpmVal} RPM • ${kmh} KM/H`;
      } else {
        const gearStr = spd > 0.4 ? 'FWD [W]' : spd < -0.4 ? 'REV [S]' : 'NEUTRAL';
        gearEl.textContent = `${gearStr} • ${kmh}/${maxKmh} KM/H`;
      }
    }

    // 4. Update Dual Weapon Fire-Control Cards (Specific to each vehicle class)
    const activeSlot = v.activeWeaponSlot || 0;
    const cardPrimary = this.el('veh-wpn-card-primary');
    const cardCoax = this.el('veh-wpn-card-coax');
    const hasCoax = Boolean(
      v.type === 'tank' ||
        v.type === 'apc' ||
        v.type === 'aa' ||
        v.type === 'emplace_aa' ||
        v.type === 'emplace_mortar' ||
        v.type === 'trebuchet' ||
        v.type === 'warhorse' ||
        v.type === 'trex_mount' ||
        v.type === 'raptor_mount' ||
        v.type === 'bike' ||
        v.type === 'atv' ||
        v.isAircraft
    );

    if (cardPrimary) {
      cardPrimary.classList.toggle('active', activeSlot === 0);
    }
    if (cardCoax) {
      cardCoax.style.display = hasCoax ? 'block' : 'none';
      cardCoax.classList.toggle('active', activeSlot >= 1);
    }

    const wpn1NameEl = this.el('veh-wpn1-name');
    const wpn1KeyEl = this.el('veh-wpn1-key');
    const wpn1BarEl = this.el('veh-wpn1-bar');
    const wpn1StatusEl = this.el('veh-wpn1-status');
    const wpn2NameEl = this.el('veh-wpn2-name');

    if (v.isAircraft) {
      const aRole = v.aircraftRole || v.type;
      if (wpn1NameEl) {
        wpn1NameEl.textContent =
          aRole === 'wright_flyer'
            ? '[1] 1903 BRASS GATLING MG (840 RPM)'
            : aRole === 'b2_spirit'
            ? '[1] 80× MK-82 CARPET BOMB BAY'
            : aRole === 'cas'
            ? '[1] 30MM GAU-8 BRRRT'
            : aRole === 'gunship'
            ? '[1] 25MM GATLING + [2] 40MM BOFORS'
            : '[1] 20MM VULCAN + [3] JDAM BOMBS';
      }
      if (wpn1KeyEl) {
        wpn1KeyEl.textContent = activeSlot === 0 ? 'LMB ACTIVE' : 'LMB / [1/2/3]';
      }
      if (wpn1BarEl && wpn1StatusEl) {
        if (v.fireCooldown > 0.08 && aRole === 'fighter' && activeSlot === 2) {
          const maxCd = v.maxFireCooldown || 0.85;
          const pct = Math.max(0, Math.min(100, ((maxCd - v.fireCooldown) / maxCd) * 100));
          wpn1BarEl.style.width = `${pct}%`;
          wpn1BarEl.style.background = '#f39c12';
          wpn1StatusEl.textContent = `BOMB BAY CYCLING... ${v.fireCooldown.toFixed(1)}s`;
          wpn1StatusEl.style.color = '#f39c12';
        } else {
          wpn1BarEl.style.width = '100%';
          wpn1BarEl.style.background = '#2ecc71';
          wpn1StatusEl.textContent =
            aRole === 'wright_flyer'
              ? 'READY • 1903 GATLING [LMB] + 3× DYNAMITE [SPACE]'
              : aRole === 'b2_spirit'
              ? activeSlot === 1
                ? 'READY • TWIN 30,000LB GBU-57 MOP [LMB/SPACE]'
                : activeSlot === 2
                ? 'READY • 20MM STEALTH CANNON [LMB] + AIM-9X [SPACE]'
                : 'READY • 5-BOMB ROLLING CARPET SALVO (HOLD LMB/SPACE)'
              : aRole === 'cas'
              ? 'READY • 1,320 RPM AP-HEI STRAFE'
              : aRole === 'gunship'
              ? activeSlot === 1
                ? 'READY • 40MM BOFORS AIRBURST [LMB]'
                : 'READY • 1,600 RPM 25MM GATLING [LMB]'
              : activeSlot === 2
              ? 'READY • ⊕ 500LB JDAM [LMB] / GBU-28 [SPACE]'
              : 'READY • 1,080 RPM A2A CANNON + [3] BOMBS';
          wpn1StatusEl.style.color = '#2ecc71';
        }
      }

      if (wpn2NameEl) {
        wpn2NameEl.textContent =
          aRole === 'wright_flyer'
            ? '[2/SPACE] 3× DYNAMITE CRATES + [X] TAILWIND'
            : aRole === 'b2_spirit'
            ? '[2] 2× GBU-57 MOP + [X] RAM STEALTH'
            : aRole === 'cas'
            ? '[2] HYDRA-70 ROCKETS'
            : aRole === 'gunship'
            ? '[3/SPACE] 105MM M102 HOWITZER'
            : activeSlot === 2
            ? '[SPACE] 2,000LB GBU-28'
            : '[2/SPACE] AIM-9X / R-73 A2A';
      }
      const wpn2KeyEl = this.el('veh-wpn2-key');
      const wpn2BarEl = this.el('veh-wpn2-bar');
      const wpn2StatusEl = this.el('veh-wpn2-status');
      if (wpn2KeyEl) {
        wpn2KeyEl.textContent =
          aRole === 'b2_spirit' ? 'SPACE / [2] / [X]' : aRole === 'gunship' ? 'SPACE / [3]' : 'SPACE / [2]';
      }
      if (wpn2BarEl && wpn2StatusEl) {
        const secCd = v.secondaryCooldown || 0;
        if (secCd > 0.05) {
          const maxSec = aRole === 'gunship' ? 3.2 : aRole === 'fighter' ? 1.8 : 0.45;
          const pct = Math.max(0, Math.min(100, ((maxSec - secCd) / maxSec) * 100));
          wpn2BarEl.style.width = `${pct}%`;
          wpn2BarEl.style.background = '#f39c12';
          wpn2StatusEl.textContent = `RELOADING ORDNANCE... ${secCd.toFixed(1)}s`;
          wpn2StatusEl.style.color = '#f39c12';
        } else if (aRole === 'b2_spirit') {
          const cloakActive = (v.flareActiveTimer || 0) > 0;
          wpn2BarEl.style.width = '100%';
          wpn2BarEl.style.background = cloakActive ? '#a29bfe' : '#00d2d3';
          wpn2StatusEl.textContent = cloakActive
            ? `🦇 ACTIVE RAM CLOAK: ${v.flareActiveTimer.toFixed(1)}S (0% RADAR SIGNATURE)`
            : '🦇 88% LOW-OBSERVABLE STEALTH • [X] ACTIVE CLOAK';
          wpn2StatusEl.style.color = cloakActive ? '#dcdde1' : '#7bed9f';
        } else if (aRole === 'fighter' && activeSlot !== 2) {
          const lockTgt = this.player.aircraftLockTarget;
          const lockPct = Math.round((this.player.aircraftLockProgress || 0) * 100);
          wpn2BarEl.style.width = lockTgt ? `${Math.max(25, lockPct)}%` : '100%';
          wpn2BarEl.style.background = lockTgt && lockPct >= 100 ? '#ff3838' : '#00d2d3';
          wpn2StatusEl.textContent = lockTgt
            ? lockPct >= 100
              ? `🎯 LOCKED ON ${lockTgt.name.split(' ')[0]} — PRESS [SPACE]!`
              : `📡 SEEKING ${lockTgt.name.split(' ')[0]} (${lockPct}%)`
            : 'READY • AIM AT JET FOR LOCK OR [3] FOR BOMBS';
          wpn2StatusEl.style.color = lockTgt && lockPct >= 100 ? '#ff5252' : '#7bed9f';
        } else {
          wpn2BarEl.style.width = '100%';
          wpn2BarEl.style.background = '#00d2d3';
          wpn2StatusEl.textContent =
            aRole === 'cas'
              ? 'READY • 70MM HE-AT ROCKET SALVO [SPACE]'
              : aRole === 'gunship'
              ? 'READY • 105MM AERIAL ARTILLERY SHELL [SPACE]'
              : 'READY • 2,000LB BUNKER BUSTER [SPACE]';
          wpn2StatusEl.style.color = '#7bed9f';
        }
      }
      return;
    }

    if (v.type === 'aa' || v.type === 'emplace_aa') {
      if (wpn1NameEl) wpn1NameEl.textContent = '[1] TWIN 25/30MM PROXIMITY AA';
      if (wpn1KeyEl) wpn1KeyEl.textContent = activeSlot === 0 ? 'LMB ACTIVE' : 'PRESS [1]';
      if (wpn1BarEl && wpn1StatusEl) {
        wpn1BarEl.style.width = '100%';
        wpn1BarEl.style.background = '#2ecc71';
        wpn1StatusEl.textContent = 'READY • 1,050 RPM PROXIMITY AIRBURST FLAK';
        wpn1StatusEl.style.color = '#2ecc71';
      }
      if (wpn2NameEl) wpn2NameEl.textContent = '[2] STINGER / 9M311 SAM POD';
      const wpn2KeyEl = this.el('veh-wpn2-key');
      const wpn2BarEl = this.el('veh-wpn2-bar');
      const wpn2StatusEl = this.el('veh-wpn2-status');
      if (wpn2KeyEl) wpn2KeyEl.textContent = 'SPACE / [2]';
      if (wpn2BarEl && wpn2StatusEl) {
        const lockTgt = this.player.aircraftLockTarget;
        const lockPct = Math.round((this.player.aircraftLockProgress || 0) * 100);
        wpn2BarEl.style.width = lockTgt ? `${Math.max(25, lockPct)}%` : '100%';
        wpn2BarEl.style.background = lockTgt && lockPct >= 100 ? '#ff3838' : '#00d2d3';
        wpn2StatusEl.textContent = lockTgt
          ? lockPct >= 100
            ? `🔒 SAM LOCKED ON ${lockTgt.name.split(' ')[0]} — PRESS [SPACE]!`
            : `📡 RADAR TRACKING ${lockTgt.name.split(' ')[0]} (${lockPct}%)`
          : 'READY • TRACK ENEMY AIRCRAFT FOR SAM LOCK';
        wpn2StatusEl.style.color = lockTgt && lockPct >= 100 ? '#ff5252' : '#7bed9f';
      }
      return;
    }

    if (v.type === 'emplace_mortar') {
      const mRange = Math.round(this.player.mortarRangeM || 200);
      if (wpn1NameEl) wpn1NameEl.textContent = `[1] 81MM INDIRECT HE (${mRange}M)`;
      if (wpn1KeyEl) wpn1KeyEl.textContent = 'LMB FIRE';
      if (wpn1BarEl && wpn1StatusEl) {
        wpn1BarEl.style.width = '100%';
        wpn1BarEl.style.background = '#f1c40f';
        wpn1StatusEl.textContent = `ELEVATED INDIRECT ARC • IMPACT AT ${mRange}M (⊕ RING)`;
        wpn1StatusEl.style.color = '#f1c40f';
      }
      if (wpn2NameEl) wpn2NameEl.textContent = '[2] 3-ROUND RAPID BARRAGE';
      const wpn2KeyEl = this.el('veh-wpn2-key');
      const wpn2BarEl = this.el('veh-wpn2-bar');
      const wpn2StatusEl = this.el('veh-wpn2-status');
      if (wpn2KeyEl) wpn2KeyEl.textContent = 'SPACE / [2]';
      if (wpn2BarEl && wpn2StatusEl) {
        wpn2BarEl.style.width = '100%';
        wpn2BarEl.style.background = '#e67e22';
        wpn2StatusEl.textContent = 'READY • 3× 81MM HE SALVO [SPACE]';
        wpn2StatusEl.style.color = '#7bed9f';
      }
      return;
    }

    if (v.type === 'bike' || v.type === 'atv') {
      const spdKmh = Math.round(Math.abs(v.forwardSpeed || 0) * 3.6);
      const maxKmh = Math.round((v.speed || 30) * 3.6);
      const leanDeg = Math.round(((v.roll || 0) * 180) / Math.PI);
      const isWheelie = Boolean(this.player?.keys?.['Space'] || (v.flareActiveTimer || 0) > 0);
      if (wpn1NameEl) {
        wpn1NameEl.textContent =
          v.type === 'atv' ? '[LMB] TWIN 9MM QUAD RACK PDW' : '[LMB] 9MM HANDLEBAR DRIVE-BY SMG';
      }
      if (wpn1KeyEl) wpn1KeyEl.textContent = 'LMB FIRE';
      if (wpn1BarEl && wpn1StatusEl) {
        wpn1BarEl.style.width = '100%';
        wpn1BarEl.style.background = '#2ecc71';
        wpn1StatusEl.textContent = `READY • ${v.rpm || 850} RPM DRIVE-BY AUTO • LEAN ${leanDeg >= 0 ? '+' : ''}${leanDeg}°`;
        wpn1StatusEl.style.color = '#2ecc71';
      }
      if (wpn2NameEl) {
        wpn2NameEl.textContent = v.isElectric
          ? '[SPACE/X] 80HP ELECTRIC OVERDRIVE'
          : v.isTwoStroke
          ? '[SPACE/X] 2-STROKE POWERBAND BOOST'
          : '[SPACE/X] WHEELIE / NITRO BOOST';
      }
      const wpn2KeyEl = this.el('veh-wpn2-key');
      const wpn2BarEl = this.el('veh-wpn2-bar');
      const wpn2StatusEl = this.el('veh-wpn2-status');
      if (wpn2KeyEl) wpn2KeyEl.textContent = 'HOLD SPACE / [X]';
      if (wpn2BarEl && wpn2StatusEl) {
        const pct = Math.min(100, Math.round((spdKmh / Math.max(1, maxKmh)) * 100));
        const gearTag = v.isElectric ? 'EV DRIVE' : `GEAR ${v.currentGear || 'N'}`;
        const rpmTag = `${v.engineRpm || 0} RPM`;
        wpn2BarEl.style.width = `${Math.max(12, pct)}%`;
        wpn2BarEl.style.background = isWheelie ? '#f1c40f' : '#00d2d3';
        wpn2StatusEl.textContent = isWheelie
          ? `🔥 WHEELIE / BOOST • ${spdKmh} KM/H (${gearTag} • ${rpmTag})`
          : `${spdKmh} / ${maxKmh} KM/H (${gearTag} • ${rpmTag}) • [SPACE] WHEELIE`;
        wpn2StatusEl.style.color = isWheelie ? '#f1c40f' : '#7bed9f';
      }
      return;
    }

    if (v.type === 'trebuchet') {
      const mRange = Math.round(this.player.mortarRangeM || 200);
      const crewCnt = v.setupCrewIds ? v.setupCrewIds.length : 0;
      const isReady = v.isTrebuchetReady !== false || crewCnt >= 2;
      if (wpn1NameEl) wpn1NameEl.textContent = `[LMB] FLAMING SIEGE BOULDER (${mRange}M)`;
      if (wpn1KeyEl) wpn1KeyEl.textContent = 'LMB LOOSE';
      if (wpn1BarEl && wpn1StatusEl) {
        if (v.fireCooldown > 0.05) {
          const maxCd = v.maxFireCooldown || 3.3;
          const pct = Math.max(0, Math.min(100, ((maxCd - v.fireCooldown) / maxCd) * 100));
          wpn1BarEl.style.width = `${pct}%`;
          wpn1BarEl.style.background = '#f39c12';
          wpn1StatusEl.textContent = `WINCHING COUNTERWEIGHT... ${v.fireCooldown.toFixed(1)}s`;
          wpn1StatusEl.style.color = '#f39c12';
        } else {
          wpn1BarEl.style.width = '100%';
          wpn1BarEl.style.background = isReady ? '#2ecc71' : '#e67e22';
          wpn1StatusEl.textContent = isReady
            ? `READY • 90KG PITCH BOULDER ARC (${mRange}M IMPACT)`
            : 'HOLD [G] OR CALL CREW [T] TO COCK COUNTERWEIGHT';
          wpn1StatusEl.style.color = isReady ? '#2ecc71' : '#f39c12';
        }
      }
      if (wpn2NameEl) wpn2NameEl.textContent = '[T / G] SIEGE CREW & WINCH';
      const wpn2KeyEl = this.el('veh-wpn2-key');
      const wpn2BarEl = this.el('veh-wpn2-bar');
      const wpn2StatusEl = this.el('veh-wpn2-status');
      if (wpn2KeyEl) wpn2KeyEl.textContent = '[T] CREW / [G] WINCH';
      if (wpn2BarEl && wpn2StatusEl) {
        wpn2BarEl.style.width = `${Math.min(100, Math.max(25, crewCnt * 50))}%`;
        wpn2BarEl.style.background = crewCnt >= 2 ? '#2ecc71' : '#00d2d3';
        wpn2StatusEl.textContent = `CREW ASSIGNED: ${crewCnt}/2 ENGINEERS • [W/S] ELEVATION`;
        wpn2StatusEl.style.color = '#7bed9f';
      }
      return;
    }

    if (v.type === 'warhorse') {
      const spdKmh = Math.round(Math.abs(v.forwardSpeed || 0) * 3.6);
      const maxKmh = Math.round((v.speed || 12.5) * 3.6);
      if (wpn1NameEl) wpn1NameEl.textContent = '[LMB] MOUNTED ROYAL YEW LONGBOW';
      if (wpn1KeyEl) wpn1KeyEl.textContent = 'LMB LOOSE';
      if (wpn1BarEl && wpn1StatusEl) {
        if (v.fireCooldown > 0.05) {
          const maxCd = v.maxFireCooldown || 0.7;
          const pct = Math.max(0, Math.min(100, ((maxCd - v.fireCooldown) / maxCd) * 100));
          wpn1BarEl.style.width = `${pct}%`;
          wpn1BarEl.style.background = '#f39c12';
          wpn1StatusEl.textContent = `NOCKING BODKIN ARROW... ${v.fireCooldown.toFixed(1)}s`;
          wpn1StatusEl.style.color = '#f39c12';
        } else {
          wpn1BarEl.style.width = '100%';
          wpn1BarEl.style.background = '#2ecc71';
          wpn1StatusEl.textContent = 'READY • 110LB DRAW BODKIN ARROW + TRAMPLE CHARGE';
          wpn1StatusEl.style.color = '#2ecc71';
        }
      }
      if (wpn2NameEl) wpn2NameEl.textContent = '[SPACE] CAVALRY GALLOP & REAR JUMP';
      const wpn2KeyEl = this.el('veh-wpn2-key');
      const wpn2BarEl = this.el('veh-wpn2-bar');
      const wpn2StatusEl = this.el('veh-wpn2-status');
      if (wpn2KeyEl) wpn2KeyEl.textContent = 'W/S + [SPACE]';
      if (wpn2BarEl && wpn2StatusEl) {
        const pct = Math.min(100, Math.round((spdKmh / Math.max(1, maxKmh)) * 100));
        wpn2BarEl.style.width = `${Math.max(15, pct)}%`;
        wpn2BarEl.style.background = '#f1c40f';
        wpn2StatusEl.textContent = `DESTRIER PACE: ${spdKmh} / ${maxKmh} KM/H • TRAMPLE ACTIVE > 28 KM/H`;
        wpn2StatusEl.style.color = '#f1c40f';
      }
      return;
    }

    if (v.type === 'trex_mount' || v.type === 'raptor_mount') {
      const isTrex = v.type === 'trex_mount';
      const spdKmh = Math.round(Math.abs(v.forwardSpeed || 0) * 3.6);
      const maxKmh = Math.round((v.speed || 20.5) * 3.6);
      if (wpn1NameEl) {
        wpn1NameEl.textContent = isTrex
          ? '[LMB] CRUSHING JAWS & SEISMIC STOMP'
          : '[LMB] SICKLE TALONS & VENOM SPIT';
      }
      if (wpn1KeyEl) wpn1KeyEl.textContent = 'LMB SAVAGE';
      if (wpn1BarEl && wpn1StatusEl) {
        wpn1BarEl.style.width = '100%';
        wpn1BarEl.style.background = '#ff5252';
        wpn1StatusEl.textContent = isTrex
          ? 'READY • 160 DMG APEX JAW CRUSH + SHOCKWAVE'
          : 'READY • 78 DMG TALON SLASH / ACID SPIT';
        wpn1StatusEl.style.color = '#ff5252';
      }
      if (wpn2NameEl) {
        wpn2NameEl.textContent = isTrex ? '[SPACE] APEX ROAR & CHARGE' : '[SPACE] PREDATOR POUNCE LEAP';
      }
      const wpn2KeyEl = this.el('veh-wpn2-key');
      const wpn2BarEl = this.el('veh-wpn2-bar');
      const wpn2StatusEl = this.el('veh-wpn2-status');
      if (wpn2KeyEl) wpn2KeyEl.textContent = 'SPACE';
      if (wpn2BarEl && wpn2StatusEl) {
        const pct = Math.min(100, Math.round((spdKmh / Math.max(1, maxKmh)) * 100));
        wpn2BarEl.style.width = `${Math.max(18, pct)}%`;
        wpn2BarEl.style.background = '#e74c3c';
        wpn2StatusEl.textContent = `STRIDE SPEED: ${spdKmh} / ${maxKmh} KM/H`;
        wpn2StatusEl.style.color = '#ff7979';
      }
      return;
    }

    if (v.type === 'truck_transport') {
      const paxCount = (v.aiPassengers ? v.aiPassengers.length : 0) + (v.driver ? 1 : 0);
      if (wpn1NameEl) wpn1NameEl.textContent = `[CONVOY] 10-SEAT BED (${paxCount}/10 ABOARD)`;
      if (wpn1KeyEl) wpn1KeyEl.textContent = '<=14M SUPPLY';
      if (wpn1BarEl && wpn1StatusEl) {
        wpn1BarEl.style.width = '100%';
        wpn1BarEl.style.background = '#2ecc71';
        wpn1StatusEl.textContent = 'LOGISTICS AURA ACTIVE • RESUPPLIES NEARBY SQUADS';
        wpn1StatusEl.style.color = '#2ecc71';
      }
      return;
    }

    if (wpn2NameEl) {
      wpn2NameEl.textContent = '[2] 7.62MM COAX MG';
    }

    if (wpn1NameEl) {
      wpn1NameEl.textContent =
        v.weaponType === 'tank_cannon'
          ? v.team === 'RU'
            ? '[1] 125MM CANNON'
            : '[1] 120MM CANNON'
          : v.weaponType === 'autocannon'
          ? '[1] 30MM HE CANNON'
          : '[1] .50 CAL HMG';
    }
    if (wpn1KeyEl) {
      wpn1KeyEl.textContent = activeSlot === 0 ? 'LMB ACTIVE' : 'PRESS [1]';
    }
    if (wpn1BarEl && wpn1StatusEl) {
      const maxCd = v.maxFireCooldown || 60 / (v.rpm || 18);
      if (v.fireCooldown > 0.05 && v.weaponType === 'tank_cannon') {
        const pct = Math.max(0, Math.min(100, ((maxCd - v.fireCooldown) / maxCd) * 100));
        wpn1BarEl.style.width = `${pct}%`;
        wpn1BarEl.style.background = '#f39c12';
        wpn1StatusEl.textContent = `RELOADING SHELL... ${v.fireCooldown.toFixed(1)}s`;
        wpn1StatusEl.style.color = '#f39c12';
      } else {
        wpn1BarEl.style.width = '100%';
        wpn1BarEl.style.background = '#2ecc71';
        wpn1StatusEl.textContent =
          v.weaponType === 'tank_cannon'
            ? 'READY • APFSDS/HE (135M ZERO • 200-600 ARC)'
            : v.weaponType === 'autocannon'
            ? 'READY • 330 RPM HE-FRAG (145M ZERO)'
            : 'READY • 720 RPM .50 BMG AP-I (FLAT AT +)';
        wpn1StatusEl.style.color = '#2ecc71';
      }
    }

    if (hasCoax) {
      const wpn2KeyEl = this.el('veh-wpn2-key');
      const wpn2BarEl = this.el('veh-wpn2-bar');
      const wpn2StatusEl = this.el('veh-wpn2-status');
      const heatPct = Math.round(Math.min(100, (v.coaxHeat || 0) * 100));

      if (wpn2KeyEl) {
        wpn2KeyEl.textContent = activeSlot === 1 ? 'LMB / SPACE' : 'HOLD SPACE / [2]';
      }
      if (wpn2BarEl) {
        wpn2BarEl.style.width = `${heatPct}%`;
      }
      if (wpn2StatusEl) {
        if (v.coaxOverheated) {
          wpn2StatusEl.textContent = `⚠️ OVERHEATED (${heatPct}%) — COOLING`;
          wpn2StatusEl.style.color = '#ff5252';
        } else {
          wpn2StatusEl.textContent = `READY • 950 RPM AP (FLAT AT + • HEAT ${heatPct}%)`;
          wpn2StatusEl.style.color = '#bdc3c7';
        }
      }
    }
  },
  updateKillStreakBadge() {
    let el = this.el('kill-streak-badge');
    const sbOpen = this.scoreboardEl && !this.scoreboardEl.classList.contains('hidden');
    if (this.player.killStreak >= 3 && !sbOpen) {
      if (!el) {
        el = document.createElement('div');
        el.id = 'kill-streak-badge';
        el.style.cssText = `
          position: fixed; bottom: 165px; right: 18px;
          font-size: 14px; font-weight: 700; color: #f39c12;
          text-shadow: 0 1px 6px rgba(0,0,0,0.8);
          font-family: 'Rajdhani', sans-serif; letter-spacing: 2px;
          pointer-events: none; z-index: 200;
        `;
        document.body.appendChild(el);
        if (this._domCache) this._domCache.set('kill-streak-badge', el);
      }
      const inAircraft = Boolean(this.player.activeVehicle && this.player.activeVehicle.isAircraft);
      const mfdEl = inAircraft ? this.el('ac130-flir-mfd-card') : null;
      const mfdOpen = Boolean(mfdEl && !mfdEl.classList.contains('hidden'));
      const bottomStr = inAircraft ? (mfdOpen ? '374px' : '252px') : '165px';
      if (el._lastBottom !== bottomStr) {
        el._lastBottom = bottomStr;
        el.style.bottom = bottomStr;
      }
      this._setText(el, `🔥 STREAK: ${this.player.killStreak}`);
      this._setDisplay(el, 'block');
    } else if (el) {
      this._setDisplay(el, 'none');
    }
  },

  // Forward Base Entrenched Defender Advantage Badge (dirty-checked so innerHTML updates ONLY when state changes)
  updateForwardBaseDefenseBadge() {
    let el = this.el('fob-defense-badge');
    const sbOpen = this.scoreboardEl && !this.scoreboardEl.classList.contains('hidden');
    if (
      this.player.inFriendlyForwardBase &&
      !this.player.activeVehicle?.isAircraft &&
      !this.player.dead &&
      !this.player.downed &&
      !sbOpen
    ) {
      if (!el) {
        el = document.createElement('div');
        el.id = 'fob-defense-badge';
        el.style.cssText = `
          position: fixed; bottom: 215px; right: 18px;
          font-size: 11.5px; font-weight: 900; color: #7bed9f;
          background: rgba(16, 42, 32, 0.88);
          border: 1.5px solid rgba(46, 204, 113, 0.75);
          padding: 5px 10px; border-radius: 5px;
          text-shadow: 0 1px 4px rgba(0,0,0,0.9);
          font-family: 'Rajdhani', sans-serif; letter-spacing: 0.9px;
          pointer-events: none; z-index: 200;
          box-shadow: 0 4px 14px rgba(0,0,0,0.65);
        `;
        document.body.appendChild(el);
        if (this._domCache) this._domCache.set('fob-defense-badge', el);
      }
      const flagId = this.player.defendedFlagId || 'BASE';
      const stg = this.player.defendedFlagStage || 0;
      const garSqVal = this.player.defendedFlagGarrisonSquad || '';
      const sig = `${flagId}|${stg}|${garSqVal}`;
      if (el._lastSig !== sig) {
        el._lastSig = sig;
        const dmgRed = Math.min(42, 25 + stg * 4);
        const holdMult = (1.35 + stg * 0.075).toFixed(2);
        const garSq = garSqVal ? ` • GARRISON: ${garSqVal}` : '';
        el.innerHTML = `
          <div style="color:#2ecc71;font-size:12px;">🏰 OBJ ${flagId} ENTRENCHED DEFENSE (STAGE ${stg}/4${garSq})</div>
          <div style="color:#dfe6e9;font-size:10.5px;font-weight:800;">🛡️ -${dmgRed}% DMG TAKEN • 🎯 -30% RECOIL • ⚖️ ${holdMult}× HOLD • 🏥 +HP/ARMOR/AMMO</div>
        `;
      }
      this._setDisplay(el, 'block');
    } else if (el) {
      this._setDisplay(el, 'none');
    }
  },

  // War Crimes HUD Badge (dirty-checked so text/display update ONLY when count/state changes)
  updateWarCrimeBadge() {
    let el = this.el('war-crime-badge');
    const crimes = this.player.medicKills || 0;
    const sbOpen = this.scoreboardEl && !this.scoreboardEl.classList.contains('hidden');
    if (crimes > 0 && !sbOpen) {
      if (!el) {
        el = document.createElement('div');
        el.id = 'war-crime-badge';
        el.style.cssText = `
          position: fixed; bottom: 188px; right: 18px;
          font-size: 13px; font-weight: 800; color: #ff6b6b;
          background: rgba(192, 57, 43, 0.22);
          border: 1px solid rgba(231, 76, 60, 0.55);
          padding: 3px 10px; border-radius: 4px;
          text-shadow: 0 1px 6px rgba(0,0,0,0.9);
          font-family: 'Rajdhani', sans-serif; letter-spacing: 1.5px;
          pointer-events: none; z-index: 200;
        `;
        document.body.appendChild(el);
        if (this._domCache) this._domCache.set('war-crime-badge', el);
      }
      const inAircraft = Boolean(this.player.activeVehicle && this.player.activeVehicle.isAircraft);
      const mfdEl = inAircraft ? this.el('ac130-flir-mfd-card') : null;
      const mfdOpen = Boolean(mfdEl && !mfdEl.classList.contains('hidden'));
      const bottomStr = inAircraft ? (mfdOpen ? '398px' : '275px') : '188px';
      if (el._lastBottom !== bottomStr) {
        el._lastBottom = bottomStr;
        el.style.bottom = bottomStr;
      }
      this._setText(el, `⚠️ WAR CRIMES (MEDICS KILLED): ${crimes}`);
      this._setDisplay(el, 'block');
    } else if (el) {
      this._setDisplay(el, 'none');
    }
  },

  // ─── PROXIMITY & SQUAD TACTICAL COMMS FEED (COMPACT & NON-OBSTRUCTIVE) ──
  addTacticalCommsMessage(speakerName, role, channel, distM, text, isSelf = false) {
    let feed = this.el('tactical-comms-feed');
    if (!feed) {
      feed = document.createElement('div');
      feed.id = 'tactical-comms-feed';
      feed.style.cssText = `
        position: fixed; bottom: 512px; left: 14px; width: 256px;
        display: flex; flex-direction: column; gap: 3px;
        pointer-events: none; z-index: 150;
        font-family: 'Rajdhani', 'Segoe UI', sans-serif;
      `;
      document.body.appendChild(feed);
      if (this._domCache) this._domCache.set('tactical-comms-feed', feed);
    }

    const item = document.createElement('div');
    const isLocal = channel === 'LOCAL';
    const isCmdNet = channel === 'CMD NET';
    const isCommand = channel === 'COMMAND' || isCmdNet || isSelf;
    const badgeColor = isCommand ? '#f1c40f' : isLocal ? '#2ecc71' : '#5dade2';
    const channelLabel = isCmdNet
      ? '★CMD'
      : isCommand
      ? 'RADIO'
      : isLocal
      ? `${distM}m`
      : `${this.player.squadShort || 'ALP'}`;

    item.style.cssText = `
      background: rgba(10, 16, 22, 0.56);
      border-left: 2px solid ${badgeColor};
      border-radius: 3px;
      padding: 2.5px 6px;
      font-size: 10.5px;
      color: #ecf0f1;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      transition: opacity 0.25s ease-out;
    `;
    item.innerHTML = `<span style="font-size:9px;font-weight:900;color:${badgeColor};margin-right:4px;">[${channelLabel}]</span><strong style="color:${
      isSelf ? '#f1c40f' : '#fff'
    };margin-right:4px;">${escHtml(speakerName)}:</strong><span style="color:#dfe6e9;">${escHtml(text)}</span>`;

    feed.appendChild(item);
    while (feed.children.length > 2) {
      feed.removeChild(feed.firstChild);
    }

    setTimeout(() => {
      item.style.opacity = '0';
      setTimeout(() => {
        if (item.parentNode) item.parentNode.removeChild(item);
      }, 280);
    }, 3400);
  },

  /**
   * Throttled Contextual Squad Radio Chatter (Pillar 1.3):
   * Routes authentic battlefield callouts (armor contact, bridge blown, CAS inbound, weather squall,
   * troop deployment) into the compact tactical comms feed with PRC-152 radio squelch audio.
   */
  pushSquadRadio(callsign, text, category = 'general', urgent = false) {
    if (!text) return false;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (!this._squadRadioCooldowns) this._squadRadioCooldowns = Object.create(null);
    const minIntervalMs = urgent ? 4500 : 9000;
    const prevAt = this._squadRadioCooldowns[category];
    if (typeof prevAt === 'number' && now - prevAt < minIntervalMs) return false;
    this._squadRadioCooldowns[category] = now;
    if (typeof document !== 'undefined') {
      this.addTacticalCommsMessage(
        callsign || 'OVERLORD',
        'RADIO',
        urgent ? 'CMD NET' : 'COMMAND',
        0,
        text,
        false
      );
    }
    sound.playRadioSquelch?.(urgent);
    return true;
  },

  /**
   * Compact HUD Banner for Dynamic Mid-Match Side Missions (Pillar 2.2: Downed Pilot CSAR / Supply Convoy).
   */
  updateSideMissionBanner(snap) {
    if (typeof document === 'undefined') return;
    let el = this.el('side-mission-banner');
    if (!snap || !snap.active) {
      if (el) this._setDisplay(el, 'none');
      return;
    }
    if (!el) {
      el = document.createElement('div');
      el.id = 'side-mission-banner';
      el.style.cssText = `
        position: fixed; top: 96px; left: 50%; transform: translateX(-50%);
        background: rgba(10, 18, 28, 0.82);
        border: 1px solid rgba(0, 210, 211, 0.72);
        border-radius: 6px; padding: 5px 12px;
        color: #ecf0f1; font-family: 'Rajdhani', 'Segoe UI', sans-serif;
        font-size: 12px; font-weight: 700; letter-spacing: 0.4px;
        pointer-events: none; z-index: 145; text-align: center;
        box-shadow: 0 2px 10px rgba(0, 0, 0, 0.35);
      `;
      document.body.appendChild(el);
      if (this._domCache) this._domCache.set('side-mission-banner', el);
    }
    const mins = Math.floor(snap.timeLeftSec / 60);
    const secs = String(snap.timeLeftSec % 60).padStart(2, '0');
    const progStr = snap.progressPct > 0 ? ` • ${snap.progressPct}%` : '';
    const icon = snap.type === 'DOWNED_PILOT' ? '🚁' : snap.mode === 'AMBUSH' ? '🎯' : '🛡️';
    const accent = snap.mode === 'AMBUSH' ? '#ff6b6b' : snap.mode === 'ESCORT' ? '#2ecc71' : '#00d2d3';
    el.style.borderColor = accent;
    this._setText(
      el,
      `${icon} ${snap.title} — ${snap.distM}m ${snap.bearing} • ${mins}:${secs}${progStr}`
    );
    this._setDisplay(el, 'block');
  },

  // ─── COMMANDER UAV HUD OVERLAY ──────────────────────────────────────
  updateUAVOverlay() {
    let el = this.el('uav-hud');
    if (this.player.uavActive) {
      if (!el) {
        el = document.createElement('div');
        el.id = 'uav-hud';
        el.style.cssText = `
          position: fixed; top: 8px; left: 50%; transform: translateX(-50%);
          font-size: 13px; font-weight: 800; color: #00d2d3;
          background: rgba(8, 16, 24, 0.85); padding: 4px 16px;
          border: 1.5px solid rgba(0, 210, 211, 0.65); border-radius: 4px;
          font-family: 'Rajdhani', sans-serif; letter-spacing: 1.5px;
          pointer-events: none; z-index: 9990;
          text-shadow: 0 0 8px rgba(0, 210, 211, 0.55);
          white-space: nowrap;
        `;
        document.body.appendChild(el);
        if (this._domCache) this._domCache.set('uav-hud', el);
      }
      let infCount = 0;
      const revBots = this.player.uavRevealedBots || [];
      for (let i = 0; i < revBots.length; i++) {
        if (!revBots[i].dead) infCount++;
      }
      let vehCount = 0;
      const revVehs = this.player.uavRevealedVehicles || [];
      for (let i = 0; i < revVehs.length; i++) {
        if (!revVehs[i].dead) vehCount++;
      }
      const hotspot = this.player.uavHotspotFlag ? ` • HOTSPOT: OBJ ${this.player.uavHotspotFlag}` : '';
      const assists = this.player.uavAssists ? ` • ASSISTS: ${this.player.uavAssists}` : '';
      this._setText(
        el,
        `📡 MQ-9 UAV DATALINK ACTIVE — ${Math.ceil(
          this.player.uavTimer
        )}s • ${infCount} INF / ${vehCount} ARMOR PAINTED${hotspot}${assists}`
      );
      this._setDisplay(el, 'block');
    } else if (el) {
      this._setDisplay(el, 'none');
    }
  },

  // ─── AIRSTRIKE INBOUND HUD ─────────────────────────────────────────
  updateAirstrikeHUD() {
    let el = this.el('airstrike-hud');
    if (this.player.airstrikeTarget) {
      if (!el) {
        el = document.createElement('div');
        el.id = 'airstrike-hud';
        el.style.cssText = `
          position: fixed; top: 36px; left: 50%; transform: translateX(-50%);
          font-size: 15px; font-weight: 900; color: #ff6b6b;
          background: rgba(20, 8, 8, 0.85); padding: 4px 16px;
          border: 1.5px solid rgba(231, 76, 60, 0.75); border-radius: 4px;
          font-family: 'Rajdhani', sans-serif; letter-spacing: 2px;
          pointer-events: none; z-index: 9990;
          animation: airstrikeFlash 0.5s infinite alternate;
          white-space: nowrap;
        `;
        document.body.appendChild(el);
        if (this._domCache) this._domCache.set('airstrike-hud', el);
      }
      const pat = this.player.airstrikeTarget.pattern || 'CARPET';
      const patLabel =
        pat === 'BUNKER_BUSTER'
          ? '🎯 GBU-28 BUNKER BUSTER'
          : pat === 'ARTILLERY'
          ? '🌧️ 155MM ARTILLERY BARRAGE'
          : '✈️ F-15E JDAM CARPET RUN';
      const secs = Math.max(0, this.player.airstrikeTarget.timer).toFixed(1);
      this._setText(el, `💥 ${patLabel} INBOUND — ${secs}s`);
      this._setDisplay(el, 'block');
    } else if (el) {
      this._setDisplay(el, 'none');
    }
  },

  // ─── SQUAD FIELD AMMO & KIT-SWAP BAR (WHEN NEAR ANY AMMO STASH) ─────
  updateFieldKitBar(nearCrate) {
    let el = this.el('field-kit-bar');
    if (!nearCrate || this.player.dead || this.player.downed || this.player.activeVehicle) {
      if (el) this._setDisplay(el, 'none');
      return;
    }

    if (!el) {
      el = document.createElement('div');
      el.id = 'field-kit-bar';
      el.style.cssText = `
        position: fixed; bottom: 138px; left: 50%; transform: translateX(-50%);
        display: flex; align-items: center; gap: 6px; padding: 6px 12px;
        background: rgba(11, 18, 26, 0.92); border: 1.5px solid rgba(0, 210, 211, 0.75);
        border-radius: 6px; font-family: 'Rajdhani', sans-serif; z-index: 950;
        box-shadow: 0 8px 24px rgba(0, 0, 0, 0.75); pointer-events: auto;
      `;
      document.body.appendChild(el);
      if (this._domCache) this._domCache.set('field-kit-bar', el);
    }

    const era = this.world?.era || 'modern';
    const activeRole = (this.player.role || 'engineer').toLowerCase();
    const curWepName = this.player.slots?.[0]?.def?.shortName || 'RIFLE';
    const isMac = isMacPlatform();
    const sig = `${era}:${this.player.team}:${activeRole}:${curWepName}:${isMac ? 'mac' : 'pc'}`;
    if (el.dataset.sig !== sig) {
      el.dataset.sig = sig;
      const roles = getEraRoles(era, this.player.team);
      el.innerHTML =
        `<button id="fkb-resupply-btn" style="background:#00b894;border:1.5px solid #55efc4;color:#fff;border-radius:4px;padding:4px 9px;cursor:pointer;font-family:'Rajdhani',sans-serif;font-weight:900;font-size:11.5px;white-space:nowrap;">📦 [F] RESUPPLY 100%</button>` +
        `<button id="fkb-loadout-modal-btn" style="background:rgba(241,196,15,0.22);border:1.5px solid #f1c40f;color:#f1c40f;border-radius:4px;padding:4px 10px;cursor:pointer;font-family:'Rajdhani',sans-serif;font-weight:900;font-size:11.5px;white-space:nowrap;">🎒 [L] ROLE, GUN (${curWepName}) &amp; GUNSMITH</button>` +
        roles
          .map((r, idx) => {
            const isAct = r.id === activeRole;
            const bg = isAct ? 'rgba(46, 204, 113, 0.28)' : 'rgba(30, 42, 56, 0.85)';
            const border = isAct ? '#2ecc71' : 'rgba(255,255,255,0.2)';
            const col = isAct ? '#2ecc71' : '#ecf0f1';
            const keyHint = isMac ? `Shift+${idx + 1}` : r.key;
            return `<button class="field-kit-role-btn" data-role="${r.id}" style="
              background:${bg}; border:1.5px solid ${border}; color:${col};
              border-radius:4px; padding:3px 8px; cursor:pointer;
              font-family:'Rajdhani',sans-serif; font-weight:800; font-size:12px;
              display:flex; flex-direction:column; align-items:center; line-height:1.1;
            ">
              <span>[${keyHint}] ${r.icon} ${r.label}</span>
              <span style="font-size:9px;color:#95a5a6;font-weight:700;">${r.sub}</span>
            </button>`;
          })
          .join('');

      const resBtn = el.querySelector('#fkb-resupply-btn');
      if (resBtn) {
        resBtn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          if (typeof this.player.resupplyAll === 'function') {
            this.player.resupplyAll(false);
          }
        });
      }
      const openMenuBtn = el.querySelector('#fkb-loadout-modal-btn');
      if (openMenuBtn) {
        openMenuBtn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          if (typeof this.openLoadoutAndGunsmithModal === 'function') {
            this.openLoadoutAndGunsmithModal();
          }
        });
      }
      el.querySelectorAll('.field-kit-role-btn').forEach((btn) => {
        btn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          const role = btn.dataset.role;
          if (role && typeof this.player.changeRoleInField === 'function') {
            this.player.changeRoleInField(role, true);
            el.dataset.sig = '';
          }
        });
      });
    }
    this._setDisplay(el, 'flex');
  },

  // ─── ANIMATED HUD RELOAD & BULLET-PACKING CUTAWAY VISUALIZER (CACHED SVG DOM) ────────
  _ensureReloadSvgStructure(el, mode) {
    if (el._reloadMode === mode && el._refs) {
      return el._refs;
    }
    el._reloadMode = mode;

    if (mode === 'mag_swap') {
      el.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">
          <span data-ref="title" style="font-size:11.5px;font-weight:900;color:#f1c40f;letter-spacing:0.6px;">
            🔄 FAST MAG-SWAP RELOAD [R]
          </span>
          <span data-ref="pct" style="font-size:10.5px;font-weight:900;color:#7bed9f;">0%</span>
        </div>
        <svg viewBox="0 0 280 76" style="width:100%;height:72px;display:block;background:rgba(6,10,16,0.75);border-radius:4px;border:1px solid rgba(255,255,255,0.08);">
          <!-- Receiver & Barrel Cutaway Silhouette -->
          <rect x="65" y="14" width="125" height="18" rx="2" fill="#2c3e50" stroke="#74b9ff" stroke-width="1.2"/>
          <rect x="190" y="19" width="62" height="7" rx="1" fill="#34495e" stroke="#74b9ff" stroke-width="1"/>
          <rect x="34" y="16" width="31" height="14" rx="2" fill="#1e272e" stroke="#576574" stroke-width="1"/>
          <!-- Magwell Housing -->
          <path d="M118 32 L144 32 L141 44 L116 44 Z" fill="#1e272e" stroke="#74b9ff" stroke-width="1"/>

          <!-- Animated Bolt Carrier & Chambering Brass Round -->
          <g data-ref="boltGroup" transform="translate(0, 0)">
            <rect data-ref="boltRect" x="108" y="16" width="34" height="8" rx="1.5" fill="#95a5a6" stroke="#111" stroke-width="1"/>
            <line x1="108" y1="12" x2="116" y2="16" stroke="#f1c40f" stroke-width="2"/>
          </g>
          <g data-ref="chamberGroup" transform="translate(-14, 0)" style="display:none;">
            <rect x="132" y="20" width="11" height="4" rx="1" fill="#f1c40f"/>
            <polygon points="143,20 149,22 143,24" fill="#e67e22"/>
          </g>

          <!-- Stage 1: Ejecting Old Magazine (Slides Down & Out) -->
          <g data-ref="oldMagGroup" transform="translate(88, 28) rotate(0)" opacity="1">
            <rect x="0" y="0" width="16" height="28" rx="2" fill="#3d3d3d" stroke="#e74c3c" stroke-width="1.2"/>
            <text x="2" y="18" fill="#ff7675" font-size="7.5" font-weight="900">OLD</text>
          </g>

          <!-- Stage 2: Fresh Brass-Topped Magazine Rising into Magwell -->
          <g data-ref="newMagGroup" transform="translate(121, 62)">
            <rect x="0" y="0" width="18" height="30" rx="2" fill="#22313f" stroke="#2ecc71" stroke-width="1.5"/>
            <rect x="3" y="2" width="12" height="3.5" rx="1" fill="#f1c40f"/>
            <rect x="3" y="7" width="12" height="3.5" rx="1" fill="#f1c40f"/>
            <rect x="3" y="12" width="12" height="3.5" rx="1" fill="#f1c40f"/>
            <rect x="3" y="17" width="12" height="3.5" rx="1" fill="#f1c40f"/>
          </g>

          <!-- Stage Callout Text & Progress Stroke -->
          <text data-ref="stageText" x="10" y="67" fill="#f1c40f" font-size="9.5" font-weight="900" font-family="Rajdhani, sans-serif">1. UNLATCH &amp; EJECT MAGAZINE</text>
          <line x1="10" y1="73" x2="270" y2="73" stroke="rgba(255,255,255,0.12)" stroke-width="2" stroke-linecap="round"/>
          <line data-ref="progStroke" x1="10" y1="73" x2="270" y2="73" stroke="#2ecc71" stroke-width="2" stroke-linecap="round" stroke-dasharray="260" stroke-dashoffset="260"/>
        </svg>
      `;
      el._refs = {
        titleEl: el.querySelector('[data-ref="title"]'),
        pctEl: el.querySelector('[data-ref="pct"]'),
        boltGroup: el.querySelector('[data-ref="boltGroup"]'),
        boltRect: el.querySelector('[data-ref="boltRect"]'),
        chamberGroup: el.querySelector('[data-ref="chamberGroup"]'),
        oldMagGroup: el.querySelector('[data-ref="oldMagGroup"]'),
        newMagGroup: el.querySelector('[data-ref="newMagGroup"]'),
        stageText: el.querySelector('[data-ref="stageText"]'),
        progStroke: el.querySelector('[data-ref="progStroke"]')
      };
    } else {
      let stackSlotsHtml = '';
      for (let i = 0; i < 6; i++) {
        stackSlotsHtml += `
          <g data-stack="${i}" transform="translate(202, ${56 - i * 6})">
            <rect x="0" y="0" width="22" height="4.5" rx="1.5" fill="#f1c40f" stroke="#b7950b" stroke-width="0.6"/>
            <polygon points="22,0 28,2.25 22,4.5" fill="#e67e22"/>
          </g>
        `;
      }
      el.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">
          <span style="font-size:11.5px;font-weight:900;color:#7bed9f;letter-spacing:0.6px;">
            🎒 TARKOV SLOW RELOAD — PRESSING BULLETS [P]
          </span>
          <span data-ref="packed" style="font-size:10.5px;font-weight:900;color:#f1c40f;">+0 RDS PACKED</span>
        </div>
        <svg viewBox="0 0 280 76" style="width:100%;height:72px;display:block;background:rgba(6,10,16,0.75);border-radius:4px;border:1px solid rgba(255,255,255,0.08);">
          <!-- Cutaway Magazine Body -->
          <rect x="196" y="22" width="38" height="48" rx="3" fill="#18222c" stroke="#2ecc71" stroke-width="1.6"/>
          <!-- Magazine Follower Spring at Bottom -->
          <polyline points="202,67 228,64 202,61 228,58" fill="none" stroke="#95a5a6" stroke-width="1.4"/>

          <!-- Pre-allocated Stacked Brass Cartridges Inside Magazine -->
          ${stackSlotsHtml}

          <!-- Animated Thumb + Loose Brass Cartridge Pressing Down into Feed Lips -->
          <g data-ref="thumbGroup" transform="translate(200, 4)">
            <rect x="-14" y="-6" width="24" height="9" rx="4" fill="#2ecc71" opacity="0.85"/>
            <rect x="2" y="4" width="22" height="5" rx="1.5" fill="#ffeaa7" stroke="#f1c40f" stroke-width="1"/>
            <polygon points="24,4 31,6.5 24,9" fill="#e67e22"/>
          </g>

          <!-- Live Telemetry Callouts & Pack Progress Stroke -->
          <text data-ref="fillText" x="12" y="30" fill="#7bed9f" font-size="10.5" font-weight="900" font-family="Rajdhani, sans-serif">MAG FILL: 0 / 30 RDS</text>
          <text data-ref="looseText" x="12" y="47" fill="#f1c40f" font-size="10" font-weight="900" font-family="Rajdhani, sans-serif">🎒 LOOSE POOL: 0 RDS</text>
          <text x="12" y="64" fill="#95a5a6" font-size="8.5" font-weight="800" font-family="Rajdhani, sans-serif">[LMB] FIRE NOW • [R] FAST SWAP</text>
          <line x1="12" y1="72" x2="184" y2="72" stroke="rgba(255,255,255,0.12)" stroke-width="2" stroke-linecap="round"/>
          <line data-ref="packStroke" x1="12" y1="72" x2="184" y2="72" stroke="#2ecc71" stroke-width="2" stroke-linecap="round" stroke-dasharray="172" stroke-dashoffset="172"/>
        </svg>
      `;
      const stackGroups = [];
      for (let i = 0; i < 6; i++) {
        stackGroups.push(el.querySelector(`[data-stack="${i}"]`));
      }
      el._refs = {
        packedEl: el.querySelector('[data-ref="packed"]'),
        stackGroups,
        thumbGroup: el.querySelector('[data-ref="thumbGroup"]'),
        fillText: el.querySelector('[data-ref="fillText"]'),
        looseText: el.querySelector('[data-ref="looseText"]'),
        packStroke: el.querySelector('[data-ref="packStroke"]')
      };
    }
    return el._refs;
  },

  updateReloadAnimationHud(cur) {
    let el = this.el('reload-anim-hud');
    const isReloading = Boolean(
      cur &&
        !this.player.dead &&
        !this.player.downed &&
        !this.player.activeVehicle &&
        (this.player.reloading || this.player.slowReloading)
    );
    if (!isReloading) {
      if (el) this._setDisplay(el, 'none');
      return;
    }

    if (!el) {
      el = document.createElement('div');
      el.id = 'reload-anim-hud';
      el.style.cssText = `
        position: fixed; bottom: 196px; left: 50%; transform: translateX(-50%);
        width: 325px; background: rgba(10, 16, 24, 0.94);
        border: 1.5px solid rgba(241, 196, 15, 0.78); border-radius: 7px;
        padding: 8px 12px; z-index: 960; pointer-events: none;
        font-family: 'Rajdhani', 'Segoe UI', sans-serif; color: #ecf0f1;
        box-shadow: 0 10px 28px rgba(0, 0, 0, 0.85);
      `;
      document.body.appendChild(el);
      if (this._domCache) this._domCache.set('reload-anim-hud', el);
    }
    this._setDisplay(el, 'block');

    if (this.player.reloading) {
      const refs = this._ensureReloadSvgStructure(el, 'mag_swap');
      const totalTime =
        (this.player.reloadTotalTime || cur.def.reloadTime) * (this.player.fastReload ? 0.62 : 1.0);
      const pct = Math.max(0, Math.min(1, 1 - this.player.reloadTimer / Math.max(0.2, totalTime)));
      const stage = pct < 0.36 ? 1 : pct < 0.74 ? 2 : 3;
      const s1 = stage === 1 ? pct / 0.36 : 1;
      const s2 = stage === 2 ? (pct - 0.36) / 0.38 : stage > 2 ? 1 : 0;
      const s3 = stage === 3 ? (pct - 0.74) / 0.26 : 0;

      const oldMagY = Math.round(28 + s1 * 32);
      const oldMagRot = Math.round(s1 * 16);
      const oldMagOp = stage === 1 ? (1 - s1 * 0.65).toFixed(2) : '0.15';
      const newMagY = stage === 1 ? 62 : Math.round(62 - s2 * 34);
      const boltX = stage === 3 ? Math.round(Math.sin(s3 * Math.PI) * 18) : 0;
      const chamberRoundX = stage === 3 ? Math.round((1 - s3) * 14) : 14;
      const stageTitle =
        stage === 1
          ? '1. UNLATCH & EJECT MAGAZINE'
          : stage === 2
          ? '2. INSERT FRESH MAG FROM RIG'
          : '3. RELEASE BOLT & CHAMBER ROUND';

      const borderCol = this.player.fastReload ? '#e67e22' : '#f1c40f';
      if (el._lastBorderCol !== borderCol) {
        el._lastBorderCol = borderCol;
        el.style.borderColor = borderCol;
      }
      const titleCol = this.player.fastReload ? '#ff9f43' : '#f1c40f';
      if (refs.titleEl && refs.titleEl._lastCol !== titleCol) {
        refs.titleEl._lastCol = titleCol;
        refs.titleEl.style.color = titleCol;
      }
      this._setText(
        refs.titleEl,
        this.player.fastReload ? '⚡ EMERGENCY DROP RELOAD' : '🔄 FAST MAG-SWAP RELOAD [R]'
      );
      this._setText(refs.pctEl, `${Math.round(pct * 100)}%`);
      this._setText(refs.stageText, stageTitle);

      const boltTr = `translate(${-boltX}, 0)`;
      if (refs.boltGroup._lastTr !== boltTr) {
        refs.boltGroup._lastTr = boltTr;
        refs.boltGroup.setAttribute('transform', boltTr);
      }
      const boltFill = stage === 3 ? '#2ecc71' : '#95a5a6';
      if (refs.boltRect._lastFill !== boltFill) {
        refs.boltRect._lastFill = boltFill;
        refs.boltRect.setAttribute('fill', boltFill);
      }
      this._setDisplay(refs.chamberGroup, stage >= 2 ? '' : 'none');
      if (stage >= 2) {
        const chTr = `translate(${-chamberRoundX}, 0)`;
        if (refs.chamberGroup._lastTr !== chTr) {
          refs.chamberGroup._lastTr = chTr;
          refs.chamberGroup.setAttribute('transform', chTr);
        }
      }
      const oldTr = `translate(88, ${oldMagY}) rotate(${oldMagRot})`;
      if (refs.oldMagGroup._lastTr !== oldTr) {
        refs.oldMagGroup._lastTr = oldTr;
        refs.oldMagGroup.setAttribute('transform', oldTr);
      }
      if (refs.oldMagGroup._lastOp !== oldMagOp) {
        refs.oldMagGroup._lastOp = oldMagOp;
        refs.oldMagGroup.setAttribute('opacity', oldMagOp);
      }
      const newTr = `translate(121, ${newMagY})`;
      if (refs.newMagGroup._lastTr !== newTr) {
        refs.newMagGroup._lastTr = newTr;
        refs.newMagGroup.setAttribute('transform', newTr);
      }
      const dashOff = String(Math.round(260 * (1 - pct)));
      if (refs.progStroke._lastOff !== dashOff) {
        refs.progStroke._lastOff = dashOff;
        refs.progStroke.setAttribute('stroke-dashoffset', dashOff);
      }
    } else if (this.player.slowReloading) {
      const refs = this._ensureReloadSvgStructure(el, 'slow_pack');
      const bp = Math.max(0, Math.min(1, this.player.magPackProgress || 0));
      const pressY = Math.round(bp * 16);
      const bestRigMag = cur.mags && cur.mags.length > 0 ? cur.mags[0] : 0;
      const targetRounds = cur.clip < cur.def.clipSize ? cur.clip : bestRigMag;
      const targetMax = cur.def.clipSize || 30;
      const fillRatio = Math.max(0, Math.min(1, targetRounds / targetMax));
      const visibleStackCount = Math.max(1, Math.min(6, Math.ceil(fillRatio * 6)));
      const stackShift = Math.round(bp * 3);

      if (el._lastBorderCol !== '#2ecc71') {
        el._lastBorderCol = '#2ecc71';
        el.style.borderColor = '#2ecc71';
      }
      this._setText(refs.packedEl, `+${this.player.slowReloadRoundsPacked || 0} RDS PACKED`);
      this._setText(refs.fillText, `MAG FILL: ${targetRounds} / ${targetMax} RDS`);
      this._setText(refs.looseText, `🎒 LOOSE POOL: ${cur.looseAmmo || 0} RDS`);

      for (let i = 0; i < 6; i++) {
        const sg = refs.stackGroups[i];
        if (!sg) continue;
        if (i < visibleStackCount) {
          this._setDisplay(sg, '');
          const ry = 56 - i * 6 + stackShift;
          const sTr = `translate(202, ${ry})`;
          if (sg._lastTr !== sTr) {
            sg._lastTr = sTr;
            sg.setAttribute('transform', sTr);
          }
        } else {
          this._setDisplay(sg, 'none');
        }
      }

      const thumbTr = `translate(200, ${4 + pressY})`;
      if (refs.thumbGroup._lastTr !== thumbTr) {
        refs.thumbGroup._lastTr = thumbTr;
        refs.thumbGroup.setAttribute('transform', thumbTr);
      }
      const packOff = String(Math.round(172 * (1 - fillRatio)));
      if (refs.packStroke._lastOff !== packOff) {
        refs.packStroke._lastOff = packOff;
        refs.packStroke.setAttribute('stroke-dashoffset', packOff);
      }
    }
  },

  updateMagBars(cur) {
    if (!this.magBarsRowEl) return;
    if (!cur.mags || cur.def.clipSize <= 1) {
      if (this._lastMagSignature !== 'EMPTY') {
        this._lastMagSignature = 'EMPTY';
        this.magBarsRowEl.innerHTML = '';
      }
      return;
    }
    const looseCount = cur.looseAmmo || 0;
    const sig = `${cur.def.name}:${cur.clip}:${cur.reserve}:${looseCount}:${cur.mags.join(',')}`;
    if (sig === this._lastMagSignature) return;
    this._lastMagSignature = sig;
    // Render active clip + Chest Rig reserve magazines (including 0-round empty mags!) + Backpack Loose Bullets badge
    const allMags = [
      { count: cur.clip, active: true },
      ...cur.mags.map((m) => ({ count: m, active: false }))
    ];
    const magPillsHtml = allMags
      .map((m) => {
        const pct = Math.max(0, Math.min(100, Math.round((m.count / cur.def.clipSize) * 100)));
        const isEmpty = m.count <= 0;
        const fillCol = pct < 35 ? '#e74c3c' : m.active ? '#2ecc71' : '#f1c40f';
        const borderCol = m.active
          ? '#2ecc71'
          : isEmpty
          ? 'rgba(231, 76, 60, 0.75)'
          : 'rgba(255,255,255,0.28)';
        return `<div class="mag-pill" title="${m.active ? 'Active Mag' : 'Chest Rig Mag'}: ${m.count}/${cur.def.clipSize} Rds" style="border-color:${borderCol};${isEmpty ? 'border-style:dashed;' : ''}"><div class="mag-pill-fill" style="height:${pct}%;background:${fillCol}"></div></div>`;
      })
      .join('');

    const looseBadgeHtml = `
      <div onclick="window.game && window.game.ui && window.game.ui.toggleBackpackModal && window.game.ui.toggleBackpackModal()" style="margin-left:5px;padding:1px 5px;background:rgba(16,26,36,0.9);border:1px solid ${
        looseCount > 0 ? 'rgba(46,204,113,0.65)' : 'rgba(231,76,60,0.55)'
      };border-radius:3px;font-size:9.5px;font-weight:900;color:${
        looseCount > 0 ? '#7bed9f' : '#ff7675'
      };display:flex;align-items:center;gap:3px;white-space:nowrap;cursor:pointer;pointer-events:auto;" title="Click or press [I] to open Visualized 2D Backpack • Press [P] or Hold [R] for Tarkov Slow Reload">
        🎒 +${looseCount} LOOSE [P / I]
      </div>
    `;
    this.magBarsRowEl.innerHTML = magPillsHtml + looseBadgeHtml;
  },

  updateSquadRoster() {
    if (!this.squadListBodyEl) return;
    const playerSquadId = this.player.squad || 'ALPHA';
    const squadBots = this.botManager.bots.filter(
      (b) => b.team === this.player.team && b.squad === playerSquadId
    );
    const totalSqScore =
      (this.player.score || 0) + squadBots.reduce((acc, b) => acc + (b.score || 0), 0);
    if (this.squadHeaderTitleEl) {
      this.squadHeaderTitleEl.textContent = `★ ${playerSquadId} SQUAD • ${totalSqScore} PTS`;
    }
    const selfRankLabel =
      this.player.commandRank === 'COMMANDER'
        ? 'CMD'
        : this.player.commandRank === 'SQUAD_LEADER'
        ? 'SL'
        : 'MBR';
    const rows = [
      {
        name: `YOU (${selfRankLabel})`,
        role: this.player.role.toUpperCase().slice(0, 3),
        hp: Math.ceil(this.player.hp),
        downed: this.player.downed,
        dead: this.player.dead
      },
      ...squadBots.slice(0, 4).map((b) => ({
        name: `${b.isCommander ? '★' : b.isSquadLeader ? '▲' : ''}${b.name}`,
        role: b.isSquadLeader ? 'SL' : b.role.slice(0, 3),
        hp: Math.ceil(b.hp),
        downed: b.downed,
        dead: b.dead
      }))
    ];

    const rosterHtml = rows
      .map((r) => {
        const isDown = r.dead || r.downed;
        const statusText = r.dead ? 'KIA' : r.downed ? 'BLEEDING' : `${r.hp} HP`;
        return `<div class="squad-member-row">
          <div><span class="sq-role">[${r.role}]</span> <span class="sq-name">${escHtml(r.name)}</span></div>
          <span class="sq-status ${isDown ? 'down' : 'ok'}">${statusText}</span>
        </div>`;
      })
      .join('');
    // Skip the DOM re-parse when nothing changed since the last roster tick.
    if (this._lastSquadRosterHtml !== rosterHtml || this.squadListBodyEl.innerHTML === '') {
      this._lastSquadRosterHtml = rosterHtml;
      this.squadListBodyEl.innerHTML = rosterHtml;
    }
  },

  updateDeathCamHud(dt = 0) {
    const dcEl = this.el('death-cam-hud');
    if (!dcEl || !this.player) return;

    let markersEl = this.el('death-cam-markers');
    const report = this.player.lastDeathReport;
    const isDownedDc = Boolean(this.player.downed && this.player.deathCamEnabled && report);
    const isPostReplayDc = Boolean(
      this.player.dead &&
        this.player.deathCamEnabled &&
        this.player.deathCamPostTimer > 0 &&
        report?.hasKillerOrigin
    );

    if (!isDownedDc && !isPostReplayDc) {
      if (!dcEl.classList.contains('hidden')) {
        dcEl.classList.add('hidden');
      }
      if (markersEl && !markersEl.classList.contains('hidden')) {
        markersEl.classList.add('hidden');
      }
      this._lastDeathCamSig = '';
      return;
    }

    if (dcEl.classList.contains('hidden')) {
      dcEl.classList.remove('hidden');
    }
    if (!markersEl && typeof document !== 'undefined' && dcEl.parentElement) {
      markersEl = document.createElement('div');
      markersEl.id = 'death-cam-markers';
      markersEl.innerHTML = `
        <div id="dc-float-killer" class="dc-float-killer hidden"></div>
        <div id="dc-float-you" class="dc-float-you hidden"></div>
        <div id="dc-pov-reticle" class="dc-pov-reticle hidden"></div>
      `;
      dcEl.parentElement.appendChild(markersEl);
      if (this._domCache) this._domCache.set('death-cam-markers', markersEl);
    }
    if (markersEl && markersEl.classList.contains('hidden')) {
      markersEl.classList.remove('hidden');
    }

    const esc = escHtml;

    const inKillerPov = this.player.deathCamMode === 'KILLER_POV';
    const liveHp = Math.max(0, Math.round(report.killerLiveHp ?? report.killerHp ?? 0));
    const liveMaxHp = Math.max(1, Math.round(report.killerLiveMaxHp ?? report.killerMaxHp ?? 100));
    const hpPct = Math.min(100, Math.max(0, Math.round((liveHp / liveMaxHp) * 100)));
    const postSec = isPostReplayDc ? Math.max(0, this.player.deathCamPostTimer).toFixed(1) : '';
    const distRounded = Math.max(1, Math.round(report.distanceM || 0));

    const hitPlainMap = {
      head: 'Headshot',
      thorax: 'Hit in the Chest',
      leftArm: 'Hit in the Left Arm',
      rightArm: 'Hit in the Right Arm',
      leftLeg: 'Hit in the Left Leg',
      rightLeg: 'Hit in the Right Leg'
    };
    const hitPlain = hitPlainMap[report.hitZone] || 'Hit';

    // Update 2D Floating Screen-Space Callout Tags ("🎯 KILLER" & "📍 YOU") every frame!
    if (markersEl && this.player.camera && report.hasKillerOrigin) {
      const killerFloatEl = markersEl.querySelector('#dc-float-killer');
      const youFloatEl = markersEl.querySelector('#dc-float-you');
      const povRetEl = markersEl.querySelector('#dc-pov-reticle');
      const vw = (typeof window !== 'undefined' && window.innerWidth) || 1280;
      const vh = (typeof window !== 'undefined' && window.innerHeight) || 720;

      if (!this._dcProjVecA) {
        this._dcProjVecA = report.victimSnapshotPos.clone();
        this._dcProjVecB = report.victimSnapshotPos.clone();
      }

      if (povRetEl) {
        povRetEl.classList.toggle('hidden', !inKillerPov);
      }

      // 1) Floating "🎯 KILLER" card pinned directly over the glowing orange-red Killer!
      if (killerFloatEl) {
        if (inKillerPov) {
          killerFloatEl.classList.add('hidden');
        } else {
          const kPos = this.player.getLiveKillerFocusPos(this._dcProjVecA);
          this._dcProjVecB.set(kPos.x, kPos.y + 0.72, kPos.z).project(this.player.camera);
          let sx = (this._dcProjVecB.x * 0.5 + 0.5) * vw;
          let sy = (-this._dcProjVecB.y * 0.5 + 0.5) * vh;
          if (this._dcProjVecB.z > 1) {
            sx = vw - sx;
            sy = vh * 0.52;
          }
          sx = Math.min(vw - 110, Math.max(110, sx));
          sy = Math.min(vh - 140, Math.max(168, sy));
          killerFloatEl.style.left = `${sx.toFixed(1)}px`;
          killerFloatEl.style.top = `${sy.toFixed(1)}px`;
          killerFloatEl.classList.remove('hidden');
          const kCardSig = `${report.timestamp}|${liveHp}|${distRounded}`;
          if (killerFloatEl._lastSig !== kCardSig) {
            killerFloatEl._lastSig = kCardSig;
            killerFloatEl.innerHTML = `
              <div class="dc-fk-tag">🎯 KILLED YOU • ${distRounded}m AWAY</div>
              <div class="dc-fk-name">${esc(report.killerName)}</div>
              <div class="dc-fk-sub">${esc(report.killerRoleLabel)} • ${esc(report.weaponName)}</div>
              <div class="dc-fk-hp-bg"><div class="dc-fk-hp-fill" style="width:${hpPct}%"></div></div>
            `;
          }
        }
      }

      // 2) Floating "📍 YOU" card pinned over your 3D cyan silhouette when visible on screen!
      if (youFloatEl && report.victimSnapshotPos) {
        const vTopY = (report.victimFeetPos ? report.victimFeetPos.y : report.victimSnapshotPos.y) + 1.92;
        this._dcProjVecB
          .set(report.victimSnapshotPos.x, vTopY, report.victimSnapshotPos.z)
          .project(this.player.camera);
        const onScreen =
          this._dcProjVecB.z > 0 &&
          this._dcProjVecB.z < 1 &&
          Math.abs(this._dcProjVecB.x) <= 0.94 &&
          Math.abs(this._dcProjVecB.y) <= 0.9;
        if (onScreen) {
          const vx = (this._dcProjVecB.x * 0.5 + 0.5) * vw;
          const vy = Math.max(155, (-this._dcProjVecB.y * 0.5 + 0.5) * vh);
          youFloatEl.style.left = `${vx.toFixed(1)}px`;
          youFloatEl.style.top = `${vy.toFixed(1)}px`;
          youFloatEl.classList.remove('hidden');
          const ySig = `${report.timestamp}|${inKillerPov ? 1 : 0}`;
          if (youFloatEl._lastSig !== ySig) {
            youFloatEl._lastSig = ySig;
            youFloatEl.innerHTML = `<div class="dc-fy-title">📍 ${
              inKillerPov ? 'YOU WERE HERE' : 'YOU'
            } (${report.isHeadshot ? '💀 HEADSHOT' : esc(hitPlain.toUpperCase())})</div>`;
          }
        } else {
          youFloatEl.classList.add('hidden');
        }
      }
    }

    const sig = `${isPostReplayDc ? 'POST' : 'DOWN'}|${inKillerPov ? 'POV' : 'ZOOM'}|${report.timestamp}|${liveHp}|${postSec}`;
    if (this._lastDeathCamSig === sig) return;
    this._lastDeathCamSig = sig;

    const elevVal = report.elevDeltaM || 0;
    const vantagePhrase = !report.hasKillerOrigin
      ? 'at close range'
      : elevVal >= 8
      ? `from high ground (+${elevVal}m above you, e.g. rooftop/ridge)`
      : elevVal <= -8
      ? `from lower ground (${elevVal}m below you)`
      : `from ${distRounded}m ${esc(report.bearingCompass)}`;

    const storyHtml = !report.hasKillerOrigin
      ? `💥 <b class="dc-hl-hit">You died</b> from <b class="dc-hl-wep">${esc(report.weaponName)}</b>.`
      : `${report.isHeadshot ? '💀' : '💥'} <b class="dc-hl-hit">${esc(
          hitPlain
        )} from ${distRounded}m away</b> — <b class="dc-hl-killer">${esc(
          report.killerName
        )}</b> (${esc(report.killerRoleLabel)}) shot you ${vantagePhrase} using <b class="dc-hl-wep">${esc(
          report.weaponName
        )}</b>.`;

    dcEl.innerHTML = `
      <div class="dc-story-line">${storyHtml}</div>
      <div class="dc-legend-row">
        <span class="dc-legend-pill">🟧 <b>Orange Glow</b> = Killer (${liveHp}/${liveMaxHp} HP)</span>
        <span class="dc-legend-pill">🟦 <b>Cyan Figure</b> = Where You Got Hit</span>
        <span class="dc-legend-pill">🟡 <b>Moving Tracer</b> = Bullet Flight Path</span>
      </div>
      <div class="dc-actions-row">
        <div style="display:flex;gap:6px;flex-wrap:wrap;">
          <button type="button" id="dc-mode-btn" class="dc-action-btn ${
            inKillerPov ? 'pov-active' : ''
          }">
            📷 [C] View: ${
              inKillerPov
                ? "Killer's Sights (Switch to Battlefield Zoom)"
                : "Battlefield Zoom (Switch to Killer's Sights)"
            }
          </button>
          <button type="button" id="dc-off-btn" class="dc-action-btn">
            🪖 [V] Turn Off Death Cam
          </button>
        </div>
        ${
          isPostReplayDc
            ? `<button type="button" id="dc-skip-btn" class="dc-action-btn" style="border-color:#f1c40f;color:#ffeaa7;">⏭️ [SPACE] Skip (${postSec}s)</button>`
            : `<span style="font-size:11px;font-weight:800;color:#95a5a6;">Awaiting Medic or Hold [SPACE] to Give Up</span>`
        }
      </div>
    `;

    const modeBtn = dcEl.querySelector('#dc-mode-btn');
    if (modeBtn) {
      modeBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        this.player?.toggleDeathCamMode?.();
      });
    }
    const offBtn = dcEl.querySelector('#dc-off-btn');
    if (offBtn) {
      offBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        this.player?.toggleDeathCamEnabled?.();
      });
    }
    const skipBtn = dcEl.querySelector('#dc-skip-btn');
    if (skipBtn) {
      skipBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        this.player?.finishPostDeathCam?.();
      });
    }
  },

  updatePilotSupportHud() {
    if (!this.player || !this.hudEl || !this.vehicleManager) return;
    let el = this.el('pilot-tasking-hud');
    const activeVeh =
      this.player.activeVehicle && !this.player.activeVehicle.dead ? this.player.activeVehicle : null;
    const show = Boolean(
      !this.player.dead &&
        !this.player.downed &&
        activeVeh &&
        activeVeh.isAircraft &&
        !activeVeh.isSecretOmegaFlyer &&
        typeof this.vehicleManager.getActivePilotSupportRequestForVehicle === 'function'
    );
    const req = show
      ? this.vehicleManager.getActivePilotSupportRequestForVehicle(activeVeh, this.player.team)
      : null;
    const desig = show ? this.world?.activeLaserDesignations?.[this.player.team] : null;
    const hasLiveDesig = Boolean(desig && desig.timer > 0);
    this.updateJtacPilotDiamond(show ? activeVeh : null, hasLiveDesig ? desig : null);

    if (!show || (!req && !hasLiveDesig)) {
      if (el && !el.classList.contains('hidden')) {
        el.classList.add('hidden');
      }
      this._lastPilotTaskSig = '';
      return;
    }

    if (!el && typeof document !== 'undefined') {
      el = document.createElement('div');
      el.id = 'pilot-tasking-hud';
      el.style.cssText = `
        position: fixed; top: 96px; right: 16px; width: 320px;
        background: rgba(8, 16, 26, 0.88); border: 1.5px solid #00d2d3;
        border-left: 4px solid #00ffcc; border-radius: 6px; padding: 7px 10px;
        font-family: 'Rajdhani', 'Segoe UI', sans-serif; color: #ecf0f1;
        z-index: 910; pointer-events: auto; box-shadow: 0 6px 20px rgba(0,0,0,0.65);
      `;
      this.hudEl.appendChild(el);
      if (this._domCache) this._domCache.set('pilot-tasking-hud', el);
    }
    if (!el) return;
    if (el.classList.contains('hidden')) el.classList.remove('hidden');

    const distM = req && req.pos ? Math.round(activeVeh.pos.distanceTo(req.pos)) : 0;
    const paxCnt = Array.isArray(activeVeh.aiPassengers) ? activeVeh.aiPassengers.length : 0;
    const progBucket = req ? Math.floor((req.progress || 0) / 20) : 0;
    const desigSec = hasLiveDesig ? Math.ceil(desig.timer) : 0;
    const sig = `${req?.id || 'NONE'}|${req?.phase || ''}|${Math.floor(distM / 8)}|${paxCnt}|${progBucket}|${desigSec}`;
    if (this._lastPilotTaskSig === sig) return;
    this._lastPilotTaskSig = sig;

    const accentCol =
      req?.kind === 'AIRLIFT'
        ? '#00ffcc'
        : req?.kind === 'CAP_INTERCEPT'
        ? '#ff6b81'
        : req?.kind === 'CARPET_BOMB'
        ? '#ffd32a'
        : req?.kind === 'GUNSHIP_ORBIT'
        ? '#a29bfe'
        : '#ff9f43';
    el.style.borderLeftColor = accentCol;
    el.style.borderColor = `${accentCol}88`;

    const progressHtml =
      req?.kind === 'AIRLIFT'
        ? `<span style="color:#00ffcc;font-weight:900;">PAX ABOARD: ${
            req.phase === 'DROP_AT_LZ' ? Math.max(paxCnt, req.boardedCount || 2) : paxCnt
          }/4</span>`
        : req?.goal
        ? `<span style="color:${accentCol};font-weight:900;">EFFECT: ${Math.min(
            100,
            Math.round(((req.progress || 0) / req.goal) * 100)
          )}%</span>`
        : `<span style="color:${accentCol};font-weight:900;">ACTIVE</span>`;

    const orbitBtnHtml =
      req?.kind === 'GUNSHIP_ORBIT' && activeVeh.aircraftRole === 'gunship'
        ? `<button type="button" id="pilot-snap-orbit-btn" style="margin-top:5px;padding:2px 8px;background:rgba(162,155,254,0.2);border:1px solid #a29bfe;border-radius:4px;color:#dfe6e9;font-size:10.5px;font-weight:900;cursor:pointer;">🛰️ SNAP PYLON ORBIT TO TARGET</button>`
        : '';

    const laserHtml = hasLiveDesig
      ? `<div style="margin-top:4px;padding:3px 6px;background:rgba(0,255,204,0.12);border:1px solid rgba(0,255,204,0.55);border-radius:4px;font-size:10.5px;font-weight:900;color:#00ffcc;">🔶◆ BUDDY LASER 1688 ACTIVE: ${
          desig.label || 'TARGET'
        } (${desigSec}S) — FIRE AGM!</div>`
      : '';

    el.innerHTML = req
      ? `
        <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;font-size:12px;font-weight:900;color:${accentCol};">
          <span>${req.title}</span>
          <span style="color:#7ef9ff;white-space:nowrap;">${distM}m</span>
        </div>
        <div style="font-size:10.5px;color:#dfe6e9;margin-top:2px;line-height:1.25;">${req.sub}</div>
        <div style="display:flex;justify-content:space-between;align-items:center;margin-top:4px;font-size:10px;color:#b2bec3;">
          ${progressHtml}
          <span style="color:#ffeaa7;font-weight:800;">REWARD: +${req.xpReward} XP • +$${req.cashReward}</span>
        </div>
        ${orbitBtnHtml}
        ${laserHtml}
      `
      : laserHtml;

    const snapBtn = el.querySelector('#pilot-snap-orbit-btn');
    if (snapBtn && req && req.pos) {
      snapBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        activeVeh.orbitCenterX = req.pos.x;
        activeVeh.orbitCenterZ = req.pos.z;
        activeVeh.gunshipManualFlight = false;
        this.player?.onAwardXp?.(0, `🛰️ AC-130 PYLON ORBIT LOCKED OVER OBJECTIVE ${req.flagId || 'TARGET'}!`);
      });
    }
  },

  /**
   * Pillar 2.3 — Live JTAC Laser-to-Pilot 3D HUD Lock Diamond (`◆ 1688 LASER`):
   * Projects the active friendly laser designation (moving tank or ground target) into 2D cockpit screen space
   * so CAS Jets, Attack Helicopters, and Gunships see a live pulsing lock diamond directly over the lased target!
   */
  updateJtacPilotDiamond(activeVeh, desig) {
    if (typeof document === 'undefined' || !this.hudEl) return;
    let dEl = this.el('jtac-pilot-diamond');
    if (!activeVeh || !desig || !this.player?.camera) {
      if (dEl) this._setDisplay(dEl, 'none');
      return;
    }
    const targetPos = desig.targetVehicle && !desig.targetVehicle.dead ? desig.targetVehicle.pos : desig.pos;
    if (!targetPos) {
      if (dEl) this._setDisplay(dEl, 'none');
      return;
    }
    if (!dEl) {
      dEl = document.createElement('div');
      dEl.id = 'jtac-pilot-diamond';
      dEl.style.cssText = `
        position: fixed; left: 0; top: 0; transform: translate(-50%, -50%);
        pointer-events: none; z-index: 905; text-align: center;
        font-family: 'Rajdhani', 'Segoe UI', sans-serif; font-weight: 900;
        color: #00ffcc; text-shadow: 0 0 8px rgba(0,255,204,0.85);
      `;
      this.hudEl.appendChild(dEl);
      if (this._domCache) this._domCache.set('jtac-pilot-diamond', dEl);
    }
    if (!this._jtacProjVec) this._jtacProjVec = new THREE.Vector3();
    this._jtacProjVec.set(targetPos.x, (targetPos.y || 0) + 1.8, targetPos.z).project(this.player.camera);
    const inFront = this._jtacProjVec.z < 1.0;
    const w = window.innerWidth || 1280;
    const h = window.innerHeight || 720;
    let sx = (this._jtacProjVec.x * 0.5 + 0.5) * w;
    let sy = (-this._jtacProjVec.y * 0.5 + 0.5) * h;
    if (!inFront) {
      sx = w - sx;
      sy = h - 42;
    }
    sx = Math.max(36, Math.min(w - 36, sx));
    sy = Math.max(48, Math.min(h - 48, sy));
    const distM = Math.round(activeVeh.pos.distanceTo(targetPos));
    dEl.style.left = `${Math.round(sx)}px`;
    dEl.style.top = `${Math.round(sy)}px`;
    this._setText(dEl, `◈ 1688 LASER • ${distM}m`);
    this._setDisplay(dEl, 'block');
  },

  /**
   * Preference for showing/hiding the fixed-wing Aircraft Mouse-Aim Cursor (defaults to OFF = Nose Gun Only!).
   */
  getShowAircraftMouseCursor() {
    if (typeof this._showAircraftMouseCursor === 'boolean') return this._showAircraftMouseCursor;
    try {
      if (typeof localStorage !== 'undefined') {
        this._showAircraftMouseCursor = localStorage.getItem('blockfare_air_mouse_cursor') === '1';
        return this._showAircraftMouseCursor;
      }
    } catch (_) {}
    this._showAircraftMouseCursor = false;
    return false;
  },

  toggleAircraftMouseCursor(forceVal = null) {
    const next = typeof forceVal === 'boolean' ? forceVal : !this.getShowAircraftMouseCursor();
    this._showAircraftMouseCursor = next;
    this._lastCenterReticleType = '';
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem('blockfare_air_mouse_cursor', next ? '1' : '0');
      }
    } catch (_) {}
    return next;
  },

  /**
   * Separate 3D-Projected Physical Aircraft Nose Gun Boresight Pipper (`⊕ NOSE`):
   * Visually separates the Mouse-Aim Turn Cursor from where the physical nose & fixed guns
   * (A-10C GAU-8, F-15/F-22 Vulcan, Hydra-70 Rockets) are actually pointing as the airframe lags behind turns!
   */
  updateAircraftNoseBoresightPipper(activeVeh) {
    if (typeof document === 'undefined' || !this.hudEl) return;
    let pEl = this.el('aircraft-nose-boresight-pipper');
    const isFixedWingNose = Boolean(
      activeVeh &&
        activeVeh.isAircraft &&
        !activeVeh.isHelicopter &&
        activeVeh.aircraftRole !== 'gunship'
    );
    const isTankRoofRwsActive = Boolean(
      activeVeh &&
        activeVeh.type === 'tank' &&
        ((this.player?.activeVehicleSeatIdx ?? 0) === 2 || (activeVeh.activeWeaponSlot || 0) === 2)
    );
    const isTurretedArmor = Boolean(
      activeVeh &&
        (activeVeh.type === 'tank' || activeVeh.type === 'apc' || activeVeh.type === 'aa')
    );
    const show = Boolean(
      (isFixedWingNose || isTurretedArmor) &&
        !this.player?.dead &&
        this.player?.camera
    );
    if (!show) {
      if (pEl) this._setDisplay(pEl, 'none');
      this._nosePipperVehRef = null;
      this._nosePipperEnteredAtMs = 0;
      return;
    }

    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (this._nosePipperVehRef !== activeVeh) {
      this._nosePipperVehRef = activeVeh;
      this._nosePipperEnteredAtMs = nowMs;
    }

    if (!pEl) {
      pEl = document.createElement('div');
      pEl.id = 'aircraft-nose-boresight-pipper';
      pEl.style.cssText = `
        position: fixed; left: 50%; top: 50%; transform: translate(-50%, -50%);
        pointer-events: none; z-index: 895;
        display: flex; flex-direction: column; align-items: center; justify-content: center;
        font-family: 'Rajdhani', 'Segoe UI', sans-serif;
      `;
      pEl.innerHTML = `
        <svg width="42" height="42" viewBox="0 0 42 42" style="overflow:visible;filter:drop-shadow(0 0 2px rgba(0,0,0,0.92));">
          <circle cx="21" cy="21" r="10.5" fill="none" stroke="#39ff88" stroke-width="1.7" stroke-dasharray="4 3" opacity="0.92"/>
          <line x1="21" y1="5" x2="21" y2="14" stroke="#39ff88" stroke-width="1.8"/>
          <line x1="21" y1="28" x2="21" y2="37" stroke="#39ff88" stroke-width="1.8"/>
          <line x1="5" y1="21" x2="14" y2="21" stroke="#39ff88" stroke-width="1.8"/>
          <line x1="28" y1="21" x2="37" y2="21" stroke="#39ff88" stroke-width="1.8"/>
          <circle cx="21" cy="21" r="2.0" fill="#eafff3" stroke="#0b2416" stroke-width="0.8"/>
        </svg>
        <div class="nose-gun-label" style="font-size:9px;font-weight:900;color:#39ff88;letter-spacing:0.6px;margin-top:-3px;text-shadow:0 0 5px rgba(0,0,0,0.95);transition:opacity 0.45s ease;">NOSE GUN</div>
      `;
      this.hudEl.appendChild(pEl);
      if (this._domCache) this._domCache.set('aircraft-nose-boresight-pipper', pEl);
    }

    const lblEl = pEl.querySelector('.nose-gun-label');
    if (lblEl) {
      const wantTxt = isTankRoofRwsActive ? 'RWS .50 MG' : isTurretedArmor ? 'GUN BORE' : 'NOSE GUN';
      if (lblEl.textContent !== wantTxt) {
        lblEl.textContent = wantTxt;
        this._nosePipperEnteredAtMs = nowMs;
      }
      const showLbl = nowMs - (this._nosePipperEnteredAtMs || 0) < 5000;
      const targetOp = showLbl ? '0.92' : '0';
      if (lblEl.style.opacity !== targetOp) lblEl.style.opacity = targetOp;
    }

    if (!this._noseProjVec) this._noseProjVec = new THREE.Vector3();
    if (!this._noseDirTmp) this._noseDirTmp = new THREE.Vector3();
    if (isTankRoofRwsActive) {
      if (activeVeh._rwsBoreDir) {
        this._noseDirTmp.copy(activeVeh._rwsBoreDir).normalize();
      } else {
        const ry = activeVeh.roofRwsYaw ?? activeVeh.turretYaw ?? activeVeh.yaw ?? 0;
        const rp = activeVeh.roofRwsPitch ?? 0;
        this._noseDirTmp
          .set(-Math.sin(ry) * Math.cos(rp), Math.sin(rp), -Math.cos(ry) * Math.cos(rp))
          .normalize();
      }
      this._noseProjVec
        .set(activeVeh.pos.x, activeVeh.pos.y + 2.95, activeVeh.pos.z)
        .addScaledVector(this._noseDirTmp, 220)
        .project(this.player.camera);
    } else if (isTurretedArmor) {
      if (activeVeh._gunBoreDir) {
        this._noseDirTmp.copy(activeVeh._gunBoreDir).normalize();
      } else {
        const ty = activeVeh.turretYaw ?? activeVeh.yaw ?? 0;
        const tp = activeVeh.turretPitch ?? 0;
        this._noseDirTmp
          .set(-Math.sin(ty) * Math.cos(tp), Math.sin(tp), -Math.cos(ty) * Math.cos(tp))
          .normalize();
      }
      this._noseProjVec
        .set(
          activeVeh.pos.x,
          activeVeh.pos.y + (activeVeh.type === 'tank' ? 2.25 : 2.65),
          activeVeh.pos.z
        )
        .addScaledVector(this._noseDirTmp, 220)
        .project(this.player.camera);
    } else {
      if (activeVeh._noseDir) {
        this._noseDirTmp.copy(activeVeh._noseDir).normalize();
      } else {
        const e = new THREE.Euler(activeVeh.pitch || 0, activeVeh.yaw || 0, activeVeh.roll || 0, 'YXZ');
        this._noseDirTmp.set(0, 0, -1).applyEuler(e).normalize();
      }
      this._noseProjVec
        .copy(activeVeh.pos)
        .addScaledVector(this._noseDirTmp, 420)
        .project(this.player.camera);
    }

    if (this._noseProjVec.z >= 1.0) {
      this._setDisplay(pEl, 'none');
      return;
    }
    const w = window.innerWidth || 1280;
    const h = window.innerHeight || 720;
    const sx = Math.max(28, Math.min(w - 28, (this._noseProjVec.x * 0.5 + 0.5) * w));
    const sy = Math.max(28, Math.min(h - 28, (-this._noseProjVec.y * 0.5 + 0.5) * h));
    pEl.style.left = `${sx.toFixed(1)}px`;
    pEl.style.top = `${sy.toFixed(1)}px`;
    this._setDisplay(pEl, 'flex');
  },

  updateRideStatusHud() {
    if (!this.player || !this.hudEl) return;
    let el = this.el('ride-status-hud');
    const v = this.player.activeRideVehicle;
    const task = v && !v.dead && v.rideTask && v.rideTask.active ? v.rideTask : null;
    const show = Boolean(
      !this.player.dead &&
        !this.player.downed &&
        task &&
        task.phase !== 'RTB_DEPART'
    );

    if (!show) {
      if (el && !el.classList.contains('hidden')) {
        el.classList.add('hidden');
      }
      this._lastRideHudSig = '';
      return;
    }

    if (!el && typeof document !== 'undefined') {
      el = document.createElement('div');
      el.id = 'ride-status-hud';
      this.hudEl.appendChild(el);
      if (this._domCache) this._domCache.set('ride-status-hud', el);
    }
    if (!el) return;
    if (el.classList.contains('hidden')) {
      el.classList.remove('hidden');
    }

    const onboard = this.player.activeVehicle === v;
    const isDestPending = Boolean(task.destPending || !task.destPos);
    const refTarget =
      (task.phase === 'EN_ROUTE_TO_DEST' || task.phase === 'ARRIVED_AT_DEST') && task.destPos
        ? task.destPos
        : this.player.pos;
    const distM = Math.max(0, Math.round(v.pos.distanceTo(refTarget)));
    const sig = `${task.phase}|${task.transportMode}|${task.destLabel}|${isDestPending ? 1 : 0}|${onboard ? 1 : 0}|${Math.floor(distM / 3)}`;
    if (this._lastRideHudSig === sig) return;
    this._lastRideHudSig = sig;

    const rideKey = isMacPlatform() ? '⌥+R' : 'Alt+R';
    const rideKeyUpper = isMacPlatform() ? '⌥+R' : 'ALT+R';
    const icon = v.isHelicopter ? '🚁' : v.type === 'apc' ? '🛡️' : v.type === 'truck_transport' ? '🚚' : '🚙';
    let titleTxt = '';
    let subTxt = '';
    if (task.phase === 'APPROACHING_PICKUP') {
      titleTxt = `${icon} PICKUP INBOUND TO YOU (${distM}m)`;
      subTxt = isDestPending
        ? `WAIT FOR [E] BOARDING • PRESS [${rideKeyUpper}] NOW OR AFTER BOARDING TO SET DROP-OFF!`
        : `DROP-OFF: ${task.destLabel} • PRESS [E] WHEN IT ARRIVES ([${rideKeyUpper}] CHANGE)`;
    } else if (task.phase === 'HOLDING_FOR_PICKUP') {
      titleTxt = `🟢 ${icon} RIDE AT YOUR POSITION (${distM}m)`;
      subTxt = isDestPending
        ? `WALK UP & PRESS [E] TO HOP IN — THEN PRESS [${rideKeyUpper}] TO PICK DROP-OFF!`
        : `WALK UP & PRESS [E] TO BOARD → ${task.destLabel}`;
    } else if (task.phase === 'AWAITING_DEST') {
      titleTxt = `🟢 ${icon} ONBOARD — AWAITING DROP-OFF!`;
      subTxt = `PRESS [${rideKeyUpper}] TO OPEN DROP-OFF MAP (OR [Q] PING ROOF + [${rideKeyUpper}] / CLICK BELOW):`;
    } else if (task.phase === 'EN_ROUTE_TO_DEST') {
      titleTxt = `${icon} EN ROUTE → ${task.destLabel} (${distM}m)`;
      subTxt = onboard
        ? `AI CHAUFFEUR ACTIVE • [${rideKeyUpper}] CHANGE DROP-OFF • [F1] TAKE MANUAL • [E] EXIT`
        : 'AI TRANSPORT EN ROUTE';
    } else {
      titleTxt = `🎯 ARRIVED AT ${task.destLabel}!`;
      subTxt = `PRESS [E] TO STEP OUT ON ROOF/LZ — OR PRESS [${rideKeyUpper}] FOR NEXT DROP-OFF:`;
    }

    const modeSwitchHtml = !onboard
      ? `<button type="button" class="ride-lz-pill" data-switch-mode="heli" style="${task.transportMode === 'heli' ? 'border-color:#fff;' : ''}" title="Switch Pickup to Helicopter Airlift">🚁</button>
         <button type="button" class="ride-lz-pill" data-switch-mode="apc" style="${task.transportMode === 'apc' ? 'border-color:#fff;' : ''}" title="Switch Pickup to Armored APC">🛡️</button>
         <button type="button" class="ride-lz-pill" data-switch-mode="truck" style="${task.transportMode === 'truck' ? 'border-color:#fff;' : ''}" title="Switch Pickup to 6×6 Supply Truck">🚚</button>
         <button type="button" class="ride-lz-pill" data-switch-mode="humvee" style="${task.transportMode === 'humvee' ? 'border-color:#fff;' : ''}" title="Switch Pickup to Fast Humvee">🚙</button>`
      : '';

    el.innerHTML = `
      <div class="ride-hud-title">${titleTxt}</div>
      <div class="ride-hud-sub">${subTxt}</div>
      <div class="ride-hud-btns">
        ${modeSwitchHtml}
        <button type="button" class="ride-lz-pill" data-open-map="1" title="Open Tactical Map to Click Any Drop-Off LZ [${rideKey}]">🗺️ [${rideKey}] MAP</button>
        <button type="button" class="ride-lz-pill" data-dest="OBJ_C_ROOF" title="Fly to Top of Downtown Objective C Skyscraper">🏢 C ROOF</button>
        <button type="button" class="ride-lz-pill" data-dest="A">🚩 A</button>
        <button type="button" class="ride-lz-pill" data-dest="B">🚩 B</button>
        <button type="button" class="ride-lz-pill" data-dest="C">🚩 C</button>
        <button type="button" class="ride-lz-pill" data-dest="D">🚩 D</button>
        <button type="button" class="ride-lz-pill" data-dest="E">🚩 E</button>
        <button type="button" class="ride-lz-pill" data-dest="BASE">🏠 BASE</button>
        <button type="button" class="ride-lz-pill cancel" data-cancel="1" title="Cancel Ride">✕</button>
      </div>
    `;

    el.querySelectorAll('.ride-lz-pill').forEach((btn) => {
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        if (btn.dataset.cancel) {
          this.vehicleManager?.cancelPlayerRide?.(this.player);
          this._lastRideHudSig = '';
          this.updateRideStatusHud();
          return;
        }
        if (btn.dataset.openMap) {
          this.openRideMapModal?.();
          return;
        }
        if (btn.dataset.switchMode) {
          const nextMode = btn.dataset.switchMode;
          this.vehicleManager?.requestPlayerRide?.(
            this.player,
            isDestPending
              ? { transportMode: nextMode, pickupOnly: true }
              : {
                  transportMode: nextMode,
                  destX: task.destPos.x,
                  destZ: task.destPos.z,
                  preferRoof: nextMode === 'heli',
                  customLabel: task.destLabel
                }
          );
          this._lastRideHudSig = '';
          this.updateRideStatusHud();
          return;
        }
        const dKey = btn.dataset.dest || 'OBJ_C_ROOF';
        const mode = dKey === 'OBJ_C_ROOF' ? 'heli' : task.transportMode || 'heli';
        this.vehicleManager?.requestPlayerRide?.(this.player, {
          transportMode: mode,
          destKey: dKey,
          preferRoof: mode === 'heli'
        });
        this._lastRideHudSig = '';
        this.updateRideStatusHud();
      });
    });
  },

  /**
   * Renders the Top-Right Sniper Marksman Shot-Difficulty Badge Card (`#marksman-shot-card`)
   * with:
   *  - Metallic Tier Emblem + Difficulty Grade (`C` / `B` / `A` / `S` / `S+` / `★`)
   *  - Exact Distance (`m`), Damage Dealt (`DMG`), and Anatomical Hit Zone
   *  - Animated 2D Parabolic Bullet Trajectory Replay Canvas (elevation profile + gravity drop + target lead)
   *  - 6-Zone Anatomical Body-Part Impact SVG Diagram with pulsing bullseye at the exact impact spot!
   */
  updateMarksmanHud() {
    if (!this.player || !this.hudEl) return;
    const shot = this.player.lastMarksmanShot;
    let cardEl = this.el('marksman-shot-card');
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const ageSec = shot && shot.timestamp ? (nowMs - shot.timestamp) / 1000 : 999;
    // Strictly kill-only card! If any stale non-kill object is present, ignore it.
    if (!shot || !shot.isKill || shot.isFriendly || this.player.dead || ageSec > 5.6) {
      if (cardEl && !cardEl.classList.contains('hidden')) {
        cardEl.classList.add('hidden');
      }
      return;
    }
    const cardDuration = 5.6;

    if (!cardEl && typeof document !== 'undefined') {
      cardEl = document.createElement('div');
      cardEl.id = 'marksman-shot-card';
      this.hudEl.appendChild(cardEl);
      if (this._domCache) this._domCache.set('marksman-shot-card', cardEl);
    }
    if (!cardEl) return;
    if (cardEl.classList.contains('hidden')) {
      cardEl.classList.remove('hidden');
    }

    // Build visual DOM skeleton once per unique shot timestamp; animate ballistic replay canvas smoothly each frame!
    if (this._lastMarksmanRenderedTs !== shot.timestamp) {
      this._lastMarksmanRenderedTs = shot.timestamp;
      const b = shot.badge || { icon: '🎯', badgeName: 'MARKSMAN KILL', color: '#ffd32a', accent: '#f39c12' };
      const variant = shot.cardVariant || 'standard';
      cardEl.style.borderColor = b.color;
      cardEl.style.borderLeftColor = b.color;
      cardEl.style.background =
        variant === 'smoke_piercer'
          ? 'linear-gradient(135deg, rgba(10, 28, 34, 0.96), rgba(14, 22, 30, 0.95))'
          : variant === 'medic_sniped'
          ? 'linear-gradient(135deg, rgba(38, 12, 20, 0.96), rgba(14, 18, 28, 0.95))'
          : variant === 'double_shot'
          ? 'linear-gradient(135deg, rgba(42, 24, 10, 0.96), rgba(14, 18, 28, 0.95))'
          : 'rgba(10, 16, 26, 0.95)';

      const victims =
        Array.isArray(shot.victims) && shot.victims.length > 0
          ? shot.victims
          : [
              {
                name: shot.victimName || 'ENEMY',
                role: 'SOLDIER',
                anatomy: shot.anatomy,
                isHeadshot: shot.isHeadshot,
                distanceM: shot.distanceM,
                entryAspect: shot.entryAspect || 'FRONT',
                entryBearingDeg: shot.entryBearingDeg || 0,
                motionState: shot.motionState || (shot.targetSpeedMps >= 0.85 ? 'MOVING' : 'STILL'),
                speedMps: shot.targetSpeedMps || 0
              }
            ];
      const mkCount = Math.max(victims.length, shot.multiKillCount || 1);
      const mkPill =
        mkCount >= 2
          ? `<span style="background:#ff9f43;color:#08121a;font-size:9.5px;padding:1px 6px;border-radius:3px;font-weight:900;">⚡ ${mkCount}× MULTI-KILL</span>`
          : '';
      const recPill = shot.isNewRecord
        ? `<span style="background:#ff4757;color:#fff;font-size:9px;padding:1px 5px;border-radius:3px;font-weight:900;">★ NEW PB!</span>`
        : '';
      const activeTitle = this.player.marksmanProfile?.activeTitle;
      const titleTag = activeTitle ? ` • 🏅 ${activeTitle}` : '';
      const subMetaTxt = `${shot.weaponLabel} • ${mkCount}× ELIMINATED${
        shot.bonusXp > 0 ? ` • +${shot.bonusXp} XP` : ''
      }${titleTag}`;
      const ribbonsHtml = (shot.ribbons || [])
        .map(
          (r) =>
            `<span class="mm-ribbon-pill" style="color:${r.color};border-color:${r.color}66;">${r.label}</span>`
        )
        .join('');

      // 1) Bullet Angle Telemetry (Launch Elevation + Terminal Impact Descent Angle)
      const launchDeg = typeof shot.launchAngleDeg === 'number' ? shot.launchAngleDeg : 0;
      const impDeg = typeof shot.impactAngleDeg === 'number' ? shot.impactAngleDeg : 2.5;
      const elevArrow = launchDeg < -1.5 ? '↘' : launchDeg > 1.5 ? '↗' : '→';
      const angleValStr = `${elevArrow} ${Math.abs(launchDeg).toFixed(1)}°`;
      const angleSubStr = `IMPACT ${Math.abs(impDeg).toFixed(1)}°`;

      // 2) Entry Aspect (`FRONT` / `BACK` / `LEFT SIDE` / `RIGHT SIDE`) + Top-Down Angle Compass SVG
      const aspect = shot.entryAspect || 'FRONT';
      const bearingDeg = typeof shot.entryBearingDeg === 'number' ? shot.entryBearingDeg : 0;
      const bearingRad = (bearingDeg * Math.PI) / 180;
      // Top-down compass: victim at center (61, 41) facing UP (0, -1); incoming bullet comes FROM `(61 + sin*R, 41 - cos*R)`!
      const cx = 61;
      const cy = 41;
      const rOuter = 31;
      const rHit = 12;
      const bx0 = (cx + Math.sin(bearingRad) * rOuter).toFixed(1);
      const by0 = (cy - Math.cos(bearingRad) * rOuter).toFixed(1);
      const bx1 = (cx + Math.sin(bearingRad) * rHit).toFixed(1);
      const by1 = (cy - Math.cos(bearingRad) * rHit).toFixed(1);
      const aspectColor =
        aspect === 'BACK'
          ? '#a29bfe'
          : aspect === 'LEFT SIDE' || aspect === 'RIGHT SIDE'
          ? '#74b9ff'
          : '#ff6b81';
      const shortAspect =
        aspect === 'LEFT SIDE' ? 'L.SIDE' : aspect === 'RIGHT SIDE' ? 'R.SIDE' : aspect;

      // 3) Target Motion State (`STILL` vs `MOVING` vs `SPRINTING`)
      const motionState =
        shot.motionState ||
        (shot.targetSpeedMps >= 4.2 ? 'SPRINTING' : shot.targetSpeedMps >= 0.85 ? 'MOVING' : 'STILL');
      const isMoving = motionState !== 'STILL';
      const motionCol =
        motionState === 'SPRINTING' ? '#00ffcc' : motionState === 'MOVING' ? '#7bed9f' : '#dfe6e9';
      const motionSub = isMoving
        ? `${shot.targetSpeedMps} m/s • +${shot.leadMeters}m`
        : '0.0 m/s • LOCKED';
      const motionVecSvg = isMoving
        ? `<line x1="${cx}" y1="${cy - 10}" x2="${cx}" y2="${cy - 27}" stroke="${motionCol}" stroke-width="2" stroke-dasharray="2.5 1.5"/>
           <polygon points="${cx},${cy - 31} ${cx - 3.5},${cy - 24} ${cx + 3.5},${cy - 24}" fill="${motionCol}"/>`
        : `<circle cx="${cx}" cy="${cy}" r="14.5" fill="none" stroke="rgba(223,230,233,0.32)" stroke-dasharray="2 2" stroke-width="1"/>`;

      // 4) Visual Eliminated Soldiers Lineup (1 figure for single kill; 2..5 figures side-by-side on Multi-Kills!)
      const isMulti = victims.length >= 2;
      const svgW = isMulti ? (victims.length >= 4 ? 26 : 32) : 38;
      const svgH = isMulti ? (victims.length >= 4 ? 35 : 42) : 50;
      const victimsHtml = victims
        .map((v, idx) => {
          const vzKey = v.anatomy?.zoneKey || (v.isHeadshot ? 'head' : 'thorax');
          const vFill = (k) => (vzKey === k ? '#ff4757' : '#223344');
          const vbx = v.anatomy?.svgX ?? 22;
          const vby = v.anatomy?.svgY ?? (v.isHeadshot ? 8 : 21);
          const vAsp =
            v.entryAspect === 'LEFT SIDE'
              ? 'L.SIDE'
              : v.entryAspect === 'RIGHT SIDE'
              ? 'R.SIDE'
              : v.entryAspect || 'FRONT';
          const vMov =
            v.motionState === 'SPRINTING'
              ? '🏃 SPRINT'
              : v.motionState === 'MOVING'
              ? '🚶 MOVE'
              : '🧍 STILL';
          return `
            <div class="mm-victim-card">
              <svg viewBox="0 0 44 58" width="${svgW}" height="${svgH}">
                <circle cx="22" cy="8" r="5.2" fill="${vFill('head')}" stroke="#637d96" stroke-width="1"/>
                <rect x="15" y="15" width="14" height="18" rx="2.5" fill="${vFill('thorax')}" stroke="#637d96" stroke-width="1"/>
                <rect x="8" y="16" width="5.5" height="17" rx="2" fill="${vFill('leftArm')}" stroke="#637d96" stroke-width="1"/>
                <rect x="30.5" y="16" width="5.5" height="17" rx="2" fill="${vFill('rightArm')}" stroke="#637d96" stroke-width="1"/>
                <rect x="15" y="35" width="6" height="20" rx="2" fill="${vFill('leftLeg')}" stroke="#637d96" stroke-width="1"/>
                <rect x="23" y="35" width="6" height="20" rx="2" fill="${vFill('rightLeg')}" stroke="#637d96" stroke-width="1"/>
                <line x1="19.5" y1="5.8" x2="24.5" y2="10.2" stroke="#ffffff" stroke-width="1.4"/>
                <line x1="24.5" y1="5.8" x2="19.5" y2="10.2" stroke="#ffffff" stroke-width="1.4"/>
                <circle cx="${vbx}" cy="${vby}" r="4.8" fill="none" stroke="#ffd32a" stroke-width="1.4"/>
                <circle cx="${vbx}" cy="${vby}" r="1.9" fill="#ffffff"/>
              </svg>
              <div class="mm-victim-meta">
                <div class="mm-victim-name">${isMulti ? `#${idx + 1} ` : '💀 '}${escHtml(v.name || 'KIA')}</div>
                <div class="mm-victim-tags">${v.anatomy?.shortPart || 'THORAX'} • <span style="color:${aspectColor};">${vAsp}</span></div>
                <div class="mm-victim-tags" style="color:${v.motionState === 'STILL' ? '#b2bec3' : '#00ffcc'};">${vMov}${
            isMulti ? '' : ` (${v.speedMps ?? 0} m/s)`
          }</div>
              </div>
            </div>
          `;
        })
        .join('');

      cardEl.innerHTML = `
        <div class="mm-card-header">
          <div class="mm-grade-stamp" style="background:linear-gradient(135deg,${b.color},${b.accent});">${shot.grade}</div>
          <div class="mm-title-col">
            <div class="mm-badge-title" style="color:${b.color};">
              <span>${b.icon} ${b.badgeName}</span>
              ${mkPill}
              ${recPill}
            </div>
            <div class="mm-sub-meta">${subMetaTxt}</div>
          </div>
        </div>
        <div class="mm-metrics-row">
          <div class="mm-metric-box">
            <div class="mm-metric-val" style="color:#7ef9ff;">${shot.distanceM}m</div>
            <div class="mm-metric-lbl">FLIGHT ${shot.flightTimeS}s</div>
          </div>
          <div class="mm-metric-box">
            <div class="mm-metric-val" style="color:#ffd32a;">${angleValStr}</div>
            <div class="mm-metric-lbl">${angleSubStr}</div>
          </div>
          <div class="mm-metric-box">
            <div class="mm-metric-val" style="color:${aspectColor};">${shortAspect}</div>
            <div class="mm-metric-lbl">SHOT (${Math.abs(bearingDeg)}°)</div>
          </div>
          <div class="mm-metric-box">
            <div class="mm-metric-val" style="color:${motionCol};">${motionState}</div>
            <div class="mm-metric-lbl">${motionSub}</div>
          </div>
        </div>
        <div class="mm-replay-split">
          <div class="mm-traj-wrap">
            <canvas id="mm-traj-canvas" width="236" height="80" style="width:100%;height:80px;display:block;"></canvas>
          </div>
          <div class="mm-aspect-wrap" title="Top-Down Bullet Entry Aspect (${aspect}) &amp; Target Motion (${motionState})">
            <svg viewBox="0 0 122 80" width="118" height="78">
              <circle cx="${cx}" cy="${cy}" r="30" fill="rgba(12,22,34,0.85)" stroke="rgba(116,185,255,0.25)" stroke-width="1"/>
              <line x1="${cx}" y1="11" x2="${cx}" y2="71" stroke="rgba(255,255,255,0.08)" stroke-width="1"/>
              <line x1="31" y1="${cy}" x2="91" y2="${cy}" stroke="rgba(255,255,255,0.08)" stroke-width="1"/>
              <text x="${cx}" y="9" text-anchor="middle" fill="#7bed9f" font-size="7.5" font-weight="900">FRONT</text>
              <text x="${cx}" y="78" text-anchor="middle" fill="#95a5a6" font-size="7" font-weight="800">BACK</text>
              <text x="16" y="43.5" text-anchor="middle" fill="#95a5a6" font-size="7" font-weight="800">L</text>
              <text x="106" y="43.5" text-anchor="middle" fill="#95a5a6" font-size="7" font-weight="800">R</text>
              ${motionVecSvg}
              <!-- Top-Down Target Shoulders & Helmet Facing UP (FRONT) -->
              <rect x="${cx - 9}" y="${cy - 4}" width="18" height="8" rx="3" fill="#2c3e50" stroke="#74b9ff" stroke-width="1"/>
              <circle cx="${cx}" cy="${cy}" r="5" fill="#dfe6e9" stroke="#0c1218" stroke-width="1"/>
              <polygon points="${cx},${cy - 8} ${cx - 3},${cy - 3} ${cx + 3},${cy - 3}" fill="#7bed9f"/>
              <!-- Incoming Bullet Angle Vector -->
              <line x1="${bx0}" y1="${by0}" x2="${bx1}" y2="${by1}" stroke="#ffd32a" stroke-width="2.2"/>
              <circle cx="${bx1}" cy="${by1}" r="2.8" fill="#ff4757" stroke="#fff" stroke-width="0.8"/>
            </svg>
          </div>
        </div>
        <div class="mm-victims-strip${isMulti ? ' is-multikill' : ''}">${victimsHtml}</div>
        ${ribbonsHtml ? `<div class="mm-ribbons-row">${ribbonsHtml}</div>` : ''}
      `;
      this._mmTrajCanvas = cardEl.querySelector('#mm-traj-canvas');
      this._mmTrajCtx =
        this._mmTrajCanvas && typeof this._mmTrajCanvas.getContext === 'function'
          ? this._mmTrajCanvas.getContext('2d')
          : null;
    }

    const fadeOpacity = ageSec > cardDuration - 0.5 ? Math.max(0, (cardDuration - ageSec) / 0.5) : 1;
    const fadeStr = fadeOpacity.toFixed(2);
    if (cardEl._lastOpacity !== fadeStr) {
      cardEl._lastOpacity = fadeStr;
      cardEl.style.opacity = fadeStr;
    }

    // Animate the 2D Side-Profile Parabolic Bullet & Angle Replay Canvas!
    const canvas = this._mmTrajCanvas || cardEl.querySelector('#mm-traj-canvas');
    if (canvas) {
      const ctx = this._mmTrajCtx || (typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null);
      if (ctx) {
        const W = canvas.width;
        const H = canvas.height;
        ctx.clearRect(0, 0, W, H);

        ctx.strokeStyle = 'rgba(116, 185, 255, 0.1)';
        ctx.lineWidth = 1;
        for (let gx = 42; gx < W; gx += 46) {
          ctx.beginPath();
          ctx.moveTo(gx, 4);
          ctx.lineTo(gx, H - 4);
          ctx.stroke();
        }

        const elev = shot.elevDeltaM || 0;
        const elevShift = Math.max(-18, Math.min(20, elev * 0.24));
        const sx = 20;
        const sy = 42 - elevShift;
        const tx = W - 24;
        const ty = 42 + elevShift * 0.65;
        const archPx = Math.min(23, Math.max(6, shot.gravityDropM * 18 + shot.distanceM * 0.024));

        // Ground / rooftop blocks under shooter & target
        ctx.fillStyle = 'rgba(46, 204, 113, 0.22)';
        ctx.fillRect(sx - 6, sy + 2, 12, H - sy);
        ctx.fillStyle = 'rgba(255, 71, 87, 0.26)';
        ctx.fillRect(tx - 5, ty + 2, 10, H - ty);

        // Horizontal reference & visual Elevation Angle Wedge at Shooter
        ctx.save();
        ctx.setLineDash([2, 2]);
        ctx.strokeStyle = 'rgba(126, 249, 255, 0.28)';
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(sx + 34, sy);
        ctx.stroke();
        const losAng = Math.atan2(ty - sy, tx - sx);
        ctx.setLineDash([]);
        ctx.strokeStyle = 'rgba(255, 211, 42, 0.72)';
        ctx.beginPath();
        ctx.arc(sx, sy, 22, Math.min(0, losAng), Math.max(0, losAng));
        ctx.stroke();
        ctx.restore();

        // Billowing Smoke Cloud Puffs on Replay Canvas when shot pierced smoke!
        if (shot.throughSmoke || shot.targetInSmoke) {
          const sU = shot.targetInSmoke && !shot.throughSmoke ? 0.92 : shot.smokeNormPos || 0.65;
          const smX = sx + (tx - sx) * sU;
          const smY = sy + (ty - sy) * sU - 4 * sU * (1 - sU) * archPx * 0.6;
          const drift = Math.sin(ageSec * 2.4) * 2.2;
          ctx.save();
          ctx.fillStyle = 'rgba(186, 214, 224, 0.34)';
          for (const [ox, oy, rr] of [
            [-9 + drift, 2, 11],
            [0 - drift * 0.5, -4, 13.5],
            [9 + drift * 0.7, 3, 10.5],
            [2, 6, 9.5]
          ]) {
            ctx.beginPath();
            ctx.arc(smX + ox, smY + oy, rr, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.fillStyle = '#81ecec';
          ctx.font = 'bold 8px Consolas, monospace';
          ctx.fillText('SMOKE', smX - 13, Math.max(19, smY - 14));
          ctx.restore();
        }

        // Dashed straight line-of-sight reference
        ctx.save();
        ctx.setLineDash([3, 3]);
        ctx.strokeStyle = 'rgba(236, 240, 241, 0.25)';
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(tx, ty);
        ctx.stroke();
        ctx.restore();

        const cyclePos = (ageSec % 1.7) / 1.35;
        const prog = Math.min(1, Math.max(0.04, cyclePos));

        // Curved parabolic bullet trajectory
        ctx.strokeStyle = shot.badge?.color || '#ffd32a';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        let headX = sx;
        let headY = sy;
        const steps = 24;
        const maxStep = Math.max(1, Math.round(steps * prog));
        for (let i = 0; i <= maxStep; i++) {
          const u = (i / maxStep) * prog;
          const px = sx + (tx - sx) * u;
          const py = sy + (ty - sy) * u - 4 * u * (1 - u) * archPx;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
          headX = px;
          headY = py;
        }
        ctx.stroke();

        // Shooter dot + Multi-Kill victim dots along impact zone!
        ctx.fillStyle = '#00ffcc';
        ctx.beginPath();
        ctx.arc(sx, sy, 3.2, 0, Math.PI * 2);
        ctx.fill();

        const vCount = Math.min(5, Math.max(1, shot.multiKillCount || 1));
        for (let vi = 0; vi < vCount - 1; vi++) {
          ctx.fillStyle = '#ff9f43';
          ctx.beginPath();
          ctx.arc(tx - (vCount - 1 - vi) * 10, ty - (vi % 2) * 3, 3.1, 0, Math.PI * 2);
          ctx.fill();
        }

        ctx.fillStyle = prog >= 0.99 ? '#ffd32a' : '#ff4757';
        ctx.beginPath();
        ctx.arc(tx, ty, prog >= 0.99 ? 4.8 : 3.5, 0, Math.PI * 2);
        ctx.fill();

        if (prog < 0.99) {
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(headX, headY, 2.7, 0, Math.PI * 2);
          ctx.fill();
        } else {
          const ringR = 5 + ((ageSec % 1.7) - 1.35) * 26;
          ctx.strokeStyle = 'rgba(255, 211, 42, 0.88)';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.arc(tx, ty, Math.max(4, ringR), 0, Math.PI * 2);
          ctx.stroke();
        }

        const lDeg = typeof shot.launchAngleDeg === 'number' ? shot.launchAngleDeg : 0;
        const iDeg = typeof shot.impactAngleDeg === 'number' ? shot.impactAngleDeg : 2.5;
        ctx.fillStyle = '#dfe6e9';
        ctx.font = 'bold 9px Consolas, monospace';
        ctx.fillText(
          `ARC: ${lDeg >= 0 ? '+' : ''}${lDeg.toFixed(1)}° LOS • ▼${shot.gravityDropM}m DROP`,
          6,
          11
        );
        ctx.fillStyle = '#ffd32a';
        ctx.fillText(
          `↘ ${Math.abs(iDeg).toFixed(1)}° IMPACT • ${shot.entryAspect || 'FRONT'} • ${shot.motionState || 'STILL'}`,
          6,
          H - 5
        );
      }
    }
  }
};

export default HudRenderer;
