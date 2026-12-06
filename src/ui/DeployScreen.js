import * as THREE from '../../vendor/three.module.js';
import { SQUAD_DEFS } from '../bots.js?v=173';
import {
  createSoldierMesh,
  updateSoldierEquippedWeapon
} from '../models/soldier-model.js?v=173';
import {
  getClassVariationsForRole,
  SPECIAL_CHARACTERS,
  SOLDIER_HATS,
  SOLDIER_CAPES,
  SOLDIER_FACE_GEAR,
  sanitizeSoldierAppearance
} from '../assets/soldier-cosmetics.js?v=173';
import {
  CLASS_TRAITS,
  VEHICLE_STATS,
  SQUAD_KIT_CAPS,
  getAllowedRoleIds,
  getFactionLabel
} from '../config.js?v=173';
import { events } from '../events.js?v=173';
import {
  WEAPON_DEFS,
  CLASS_LOADOUTS,
  PRIMARY_WEAPON_CATEGORIES,
  SECONDARY_WEAPON_CATEGORIES,
  SHOTGUN_SHELL_TYPES,
  getWeaponCategory
} from '../weapons.js?v=173';
import { buildWeaponSvg } from '../assets/gunsmith-svg.js?v=173';
import { sound } from '../audio.js?v=173';
import {
  DEPLOYABLE_EVENTS,
  syncSquadDeployablesFSM,
  syncBaseProtectionFSM
} from '../core/StateMachines.js?v=173';
import {
  isMacPlatform,
  hasAnyModifier,
  resolveGlobalCommandShortcut
} from '../utils/KeyboardShortcuts.js?v=173';

const escHtml = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

export const DeployScreen = {
  bindDeployEvents() {
    const classBtns = document.querySelectorAll('.class-btn');
    classBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        classBtns.forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.selectedClass = btn.dataset.class;
        if ((this.world?.era || 'modern') === 'modern') {
          if (this.player?.squadDoctrineEnabled !== false) {
            const curSqDef = SQUAD_DEFS.find((s) => s.id === this.selectedSquad);
            let autoSquad = null;
            if (this.selectedClass === 'pilot' && !curSqDef?.isAirSquad) {
              autoSquad = 'FALCON';
            } else if (this.selectedClass === 'armor' && !curSqDef?.isArmorSquad) {
              autoSquad = 'BRAVO';
            } else if (
              this.selectedClass !== 'pilot' &&
              this.selectedClass !== 'armor' &&
              (curSqDef?.isAirSquad || curSqDef?.isArmorSquad)
            ) {
              autoSquad = this.selectedClass === 'recon' ? 'ECHO' : 'ALPHA';
            }
            if (autoSquad) {
              this.selectedSquad = autoSquad;
              document.querySelectorAll('.squad-btn').forEach((sb) => {
                sb.classList.toggle('active', sb.dataset.squad === autoSquad);
              });
              const sqSel = document.getElementById('deploy-squad-select');
              if (sqSel) sqSel.value = autoSquad;
            }
          }
          // Consistent HQ Vehicle Crew Auto-Selection:
          // Selecting Armor Crewman or Combat Pilot at Main Base HQ automatically pre-selects an available $0 HQ Tank or Jet!
          const atMainBase = !this.selectedSpawn || this.selectedSpawn === 'BASE';
          const tm = this.selectedTeam || 'US';
          if (atMainBase && this.vehicleManager?.findAvailableBaseVehicle) {
            if (this.selectedClass === 'armor') {
              const prefArmor = ['tank', 'apc', 'aa', 'car'].find((k) =>
                this.vehicleManager.findAvailableBaseVehicle(tm, k)
              );
              if (prefArmor) {
                this.selectedDeployVehicle = prefArmor;
                this._deployVehDrawerOpen = true;
              }
            } else if (this.selectedClass === 'pilot') {
              const prefAir = ['fighter', 'cas', 'heli_attack', 'heli_transport', 'gunship'].find((k) =>
                this.vehicleManager.findAvailableBaseVehicle(tm, k)
              );
              if (prefAir) {
                this.selectedDeployVehicle = prefAir;
                this._deployVehDrawerOpen = true;
              }
            } else {
              this.selectedDeployVehicle = 'foot';
            }
          }
        }
        this.updateDeployClassTraitsCard?.();
        this.renderDeployLoadoutCards?.();
        this.renderDeployB2CustomizerBar?.();
      });
    });

    const teamBtns = document.querySelectorAll('.team-btn');
    teamBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        teamBtns.forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.selectedTeam = btn.dataset.team;
        this.selectedSubFaction = btn.dataset.subfaction || btn.dataset.team;
        if (this.player && this.player.dead) {
          this.player.team = this.selectedTeam;
          this.player.subFaction = this.selectedSubFaction;
        }
        this.botManager?.syncPlayerTeamSlot?.(this.selectedTeam);
        this.network?.syncDynamicHumanSlots?.(this.selectedTeam);
        this.network?.broadcastImmediateState?.();
        this.syncEraUI?.();
      });
    });

    // Main Menu & Era Switcher Controls (Merged: Card & Button both open that Era's Configure/Deploy screen)
    const openMainMenuBtn = document.getElementById('open-main-menu-btn');
    if (openMainMenuBtn) {
      openMainMenuBtn.addEventListener('click', () => {
        if (this.network?.isMultiplayer?.() && !this.network.isLocalAdmin?.()) {
          const adminName = this.network.getRoomAdminName?.() || 'HOST ADMIN';
          this.addXpNotification?.(
            0,
            `🔒 ONLY SERVER ADMIN (${adminName}) CAN CHANGE COMBAT ERA!`
          );
          return;
        }
        this.openMainMenu();
      });
    }
    const enterEraConfig = (era) => {
      if (this.network?.isMultiplayer?.() && !this.network.isLocalAdmin?.()) {
        const adminName = this.network.getRoomAdminName?.() || 'HOST ADMIN';
        this.addXpNotification?.(
          0,
          `🔒 ONLY SERVER ADMIN (${adminName}) CAN CHANGE COMBAT ERA!`
        );
        this.closeMainMenu();
        return;
      }
      const targetEra = era || 'modern';
      if (window.game && typeof window.game.switchEra === 'function') {
        window.game.switchEra(targetEra, true);
      } else {
        this.syncEraUI(targetEra);
        this.closeMainMenu();
      }
    };
    document.querySelectorAll('.main-menu-era-card').forEach((card) => {
      card.addEventListener('click', (e) => {
        if (e.target && e.target.closest('button')) return;
        enterEraConfig(card.dataset.eraCard || 'modern');
      });
    });
    document.querySelectorAll('.era-select-btn').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        enterEraConfig(btn.dataset.era || 'modern');
      });
    });

    this.syncEraUI?.();

    const rankBtns = document.querySelectorAll('.rank-btn');
    rankBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        rankBtns.forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.selectedRank = btn.dataset.rank || 'MEMBER';
      });
    });

    const bindSquadButton = (btn) => {
      if (!btn || btn._boundSquadClick) return;
      btn._boundSquadClick = true;
      btn.addEventListener('click', () => {
        document.querySelectorAll('.squad-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.selectedSquad = btn.dataset.squad;
        const sqSel = document.getElementById('deploy-squad-select');
        if (sqSel && sqSel.value !== this.selectedSquad) {
          sqSel.value = this.selectedSquad;
        }
        const sqDef = SQUAD_DEFS.find((s) => s.id === this.selectedSquad);
        if (
          sqDef &&
          (this.world?.era || 'modern') === 'modern' &&
          this.player?.squadDoctrineEnabled !== false
        ) {
          if (sqDef.isAirSquad && this.selectedClass !== 'pilot') {
            document.querySelector('.class-btn[data-class="pilot"]')?.click();
          } else if (sqDef.isArmorSquad && this.selectedClass !== 'armor' && this.selectedClass !== 'engineer') {
            document.querySelector('.class-btn[data-class="armor"]')?.click();
          }
        }
        this.updateDeployClassTraitsCard?.();
      });
    };
    document.querySelectorAll('.squad-btn').forEach(bindSquadButton);

    const deploySquadSelect = document.getElementById('deploy-squad-select');
    if (deploySquadSelect) {
      deploySquadSelect.addEventListener('change', () => {
        const targetSq = deploySquadSelect.value;
        const matchingBtn = document.querySelector(`.squad-btn[data-squad="${targetSq}"]`);
        if (matchingBtn) {
          matchingBtn.click();
        } else {
          this.selectedSquad = targetSq;
          this.updateDeployClassTraitsCard?.();
        }
      });
    }

    const lobbyToggleBtn = document.getElementById('deploy-lobby-toggle-btn');
    const lobbyDrawer = document.getElementById('deploy-lobby-drawer');
    if (lobbyToggleBtn && lobbyDrawer) {
      lobbyToggleBtn.addEventListener('click', () => {
        const openNow = lobbyDrawer.classList.contains('hidden');
        lobbyDrawer.classList.toggle('hidden', !openNow);
        lobbyDrawer.style.display = openNow ? 'flex' : 'none';
        lobbyToggleBtn.textContent = openNow ? '🌐 Lobby ▴' : '🌐 Lobby ▾';
      });
    }

    // Custom Specialized Squad Creator (`➕ Create Squad` on Deploy Screen)
    const openCreateSqBtn = document.getElementById('open-create-squad-btn');
    const createSqDrawer = document.getElementById('create-squad-drawer');
    const confirmCreateSqBtn = document.getElementById('confirm-create-squad-btn');
    const sqNameInput = document.getElementById('custom-squad-name-input');
    const sqTypeSelect = document.getElementById('custom-squad-type-select');
    const sqLockedChk = document.getElementById('custom-squad-locked-chk');
    if (openCreateSqBtn && createSqDrawer) {
      openCreateSqBtn.addEventListener('click', () => {
        const isHidden = createSqDrawer.classList.contains('hidden');
        createSqDrawer.classList.toggle('hidden', !isHidden);
        createSqDrawer.style.display = isHidden ? 'flex' : 'none';
        if (isHidden && sqTypeSelect) {
          sqTypeSelect.value =
            this.selectedClass === 'pilot'
              ? 'AIR'
              : this.selectedClass === 'armor'
              ? 'ARMOR'
              : this.selectedClass === 'recon'
              ? 'RECON'
              : 'INFANTRY';
          sqNameInput?.focus();
        }
      });
    }
    if (confirmCreateSqBtn && this.botManager?.createCustomSquad) {
      confirmCreateSqBtn.addEventListener('click', () => {
        const sType = sqTypeSelect?.value || 'INFANTRY';
        const rawName = sqNameInput?.value || '';
        const locked = Boolean(sqLockedChk?.checked);
        const res = this.botManager.createCustomSquad({
          callsign: rawName,
          squadType: sType,
          locked,
          team: this.selectedTeam || 'US'
        });
        if (!res || !res.squad) return;
        const sq = res.squad;
        const squadRow = document.getElementById('squad-select-row');
        if (squadRow) {
          document.querySelectorAll('.squad-btn').forEach((b) => b.classList.remove('active'));
          const tagCol =
            sq.squadType === 'AIR'
              ? '#00d2d3'
              : sq.squadType === 'ARMOR'
              ? '#f1c40f'
              : '#7bed9f';
          const shortType =
            sq.squadType === 'AIR'
              ? 'AIR'
              : sq.squadType === 'ARMOR'
              ? 'ARM'
              : sq.squadType === 'RECON'
              ? 'REC'
              : 'INF';
          const newBtn = document.createElement('button');
          newBtn.className = 'squad-btn active';
          newBtn.dataset.squad = sq.id;
          newBtn.title = sq.specialty;
          newBtn.innerHTML = `${sq.icon} ${sq.id} <small style="color:${tagCol};">${
            sq.locked ? '🔒' : ''
          }${shortType}</small>`;
          squadRow.prepend(newBtn);
          bindSquadButton(newBtn);
        }
        const sqSelectEl = document.getElementById('deploy-squad-select');
        if (sqSelectEl) {
          const opt = document.createElement('option');
          opt.value = sq.id;
          opt.textContent = `${sq.icon} ${sq.id} (${sq.squadType})`;
          sqSelectEl.prepend(opt);
          sqSelectEl.value = sq.id;
        }
        this.selectedSquad = sq.id;
        this.selectedRank = 'SQUAD_LEADER';
        document.querySelectorAll('.rank-btn').forEach((rb) => {
          rb.classList.toggle('active', rb.dataset.rank === 'SQUAD_LEADER');
        });
        if (sqNameInput) sqNameInput.value = '';
        if (createSqDrawer) {
          createSqDrawer.classList.add('hidden');
          createSqDrawer.style.display = 'none';
        }
        if ((this.world?.era || 'modern') === 'modern' && this.player?.squadDoctrineEnabled !== false) {
          if (sq.isAirSquad && this.selectedClass !== 'pilot') {
            document.querySelector('.class-btn[data-class="pilot"]')?.click();
          } else if (sq.isArmorSquad && this.selectedClass !== 'armor') {
            document.querySelector('.class-btn[data-class="armor"]')?.click();
          }
        }
        this.updateDeployClassTraitsCard?.();
        this.addXpNotification?.(
          0,
          `🎖️ CREATED ${sq.icon} ${sq.id} (${sq.squadType} • ${sq.maxSize}P${
            sq.locked ? ' LOCKED' : ` • ${res.recruitedAi} AI ASSIGNED`
          }) — YOU ARE SQUAD LEADER!`
        );
      });
    }

    const nextRoundBtn = this.el('next-round-btn');
    if (nextRoundBtn) {
      nextRoundBtn.addEventListener('click', () => {
        if (this.network?.isMultiplayer?.() && !this.network.isLocalAdmin?.()) {
          const adminName = this.network.getRoomAdminName?.() || 'HOST ADMIN';
          this.addXpNotification?.(
            0,
            `🔒 ONLY SERVER ADMIN (${adminName}) CAN START A NEW ROUND!`
          );
          return;
        }
        if (this.onPlayNextRound) this.onPlayNextRound();
      });
    }

    const atmosBtns = document.querySelectorAll('.atmos-btn');
    atmosBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        atmosBtns.forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.selectedAtmos = btn.dataset.atmos;
        if (this.onAtmosphereChange) {
          this.onAtmosphereChange(this.selectedAtmos);
        }
      });
    });

    const spawnBtns = document.querySelectorAll('.spawn-btn');
    spawnBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        if (btn.classList.contains('locked-spawn')) return;
        const sp = btn.dataset.spawn;
        if (
          sp !== 'BASE' &&
          sp !== 'B2_LANE' &&
          sp !== 'WRIGHT_CAVE' &&
          sp !== 'SQUAD' &&
          sp !== 'RALLY' &&
          sp !== 'BEACON'
        ) {
          const flag = this.world.flags.find((f) => f.id === sp);
          if (flag && flag.owner !== this.selectedTeam) {
            return; // Cannot select unowned forward base
          }
        }
        spawnBtns.forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.selectedSpawn = sp;
        this.renderDeployB2CustomizerBar?.();
      });
      btn.addEventListener('dblclick', () => {
        this.triggerDeploy();
      });
    });

    this.deployMapCanvas.addEventListener('click', (e) => {
      const rect = this.deployMapCanvas.getBoundingClientRect();
      const cx = e.clientX - rect.left;
      const cy = e.clientY - rect.top;
      const wx = (cx / this.deployMapCanvas.width - 0.5) * 3480;
      const wz = (cy / this.deployMapCanvas.height - 0.5) * 2120;

      let bestKey = 'BASE';
      const basePos =
        this.selectedTeam === 'US' ? this.world.spawns.US_BASE : this.world.spawns.RU_BASE;
      let bestDist = Math.hypot(wx - basePos.x, wz - basePos.z);

      for (const f of this.world.flags) {
        if (f.owner !== this.selectedTeam) continue;
        const d = Math.hypot(wx - f.pos.x, wz - f.pos.z);
        if (d < bestDist) {
          bestDist = d;
          bestKey = f.id;
        }
      }

      this.selectedSpawn = bestKey;
      spawnBtns.forEach((b) => {
        b.classList.toggle('active', b.dataset.spawn === bestKey);
      });
      this.drawDeployMap?.(true);
    });

    this.deployMapCanvas.addEventListener('dblclick', () => {
      this.triggerDeploy();
    });

    const deployBtn = this.el('deploy-btn');
    if (deployBtn) {
      deployBtn.addEventListener('click', (e) => {
        e.preventDefault();
        this.triggerDeploy();
      });
    }
    const deployTopBtn = this.el('deploy-top-btn');
    if (deployTopBtn) {
      deployTopBtn.addEventListener('click', (e) => {
        e.preventDefault();
        this.triggerDeploy();
      });
    }
    const bindResumeBtn = (btn) => {
      if (!btn) return;
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        this.resumeActiveBattle();
      });
    };
    bindResumeBtn(this.el('deploy-resume-btn'));
    bindResumeBtn(this.el('deploy-header-resume-btn'));
    const deployNewRoundBtn = this.el('deploy-new-round-btn');
    if (deployNewRoundBtn) {
      deployNewRoundBtn.addEventListener('click', (e) => {
        e.preventDefault();
        if (this.network?.isMultiplayer?.() && !this.network.isLocalAdmin?.()) {
          const adminName = this.network.getRoomAdminName?.() || 'HOST ADMIN';
          this.addXpNotification?.(
            0,
            `🔒 ONLY SERVER ADMIN (${adminName}) CAN START A NEW ROUND!`
          );
          return;
        }
        if (this.onPlayNextRound) {
          this.onPlayNextRound();
        }
        this.triggerDeploy();
      });
    }

    // Game Mode Selector (Singleplayer vs. Multiplayer) & Lobby Controls
    const modeSpBtn = this.el('mode-btn-sp');
    const modeMpBtn = this.el('mode-btn-mp');
    const spBotSelect = this.el('sp-bot-mode-select');
    const botScaleBtns = document.querySelectorAll('.bot-scale-btn[data-bots]');
    const mpBotSelect = this.el('mp-bot-mode-select');
    const mpOpenCoopBtn = this.el('mp-open-coop-btn');
    const callsignInput = this.el('mp-callsign-input');
    const roomInput = this.el('mp-room-input');
    const mpJoinBtn = this.el('mp-join-btn');
    const mpCopyBtn = this.el('mp-copy-invite-btn');
    const netIndBtn = this.el('net-indicator-btn');

    if (modeSpBtn && this.network) {
      modeSpBtn.addEventListener('click', () => {
        this.network.setGameMode('SINGLEPLAYER');
        this.updateMultiplayerLobbyUI();
        this.addXpNotification(0, '🎮 MODE: SINGLEPLAYER CAMPAIGN (OFFLINE SOLO + AI)');
      });
    }
    if (modeMpBtn && this.network) {
      modeMpBtn.addEventListener('click', () => {
        this.network.setGameMode('MULTIPLAYER');
        this.updateMultiplayerLobbyUI();
        this.addXpNotification(0, `🌐 MODE: MULTIPLAYER SERVER (ROOM ${this.network.roomCode})`);
      });
    }
    if (spBotSelect && this.network) {
      spBotSelect.value = this.network.botPopulateMode;
      spBotSelect.addEventListener('change', () => {
        this.network.setBotPopulateMode(spBotSelect.value);
        this.updateMultiplayerLobbyUI();
      });
    }
    botScaleBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const bMode = btn.dataset.bots || 'FULL_AI';
        if (this.network) {
          this.network.setBotPopulateMode(bMode);
        }
        this.updateMultiplayerLobbyUI();
      });
    });
    if (mpBotSelect && this.network) {
      mpBotSelect.value = this.network.botPopulateMode;
      mpBotSelect.addEventListener('change', () => {
        this.network.setBotPopulateMode(mpBotSelect.value);
        this.updateMultiplayerLobbyUI();
      });
    }
    if (mpOpenCoopBtn && this.network) {
      mpOpenCoopBtn.addEventListener('click', () => {
        this.network.openCoopTestWindow();
        this.updateMultiplayerLobbyUI();
      });
    }

    if (callsignInput && this.network) {
      callsignInput.value = this.network.callsign;
      callsignInput.addEventListener('change', () => {
        this.network.setCallsign(callsignInput.value);
        this.updateMultiplayerLobbyUI();
      });
    }
    if (roomInput && this.network) {
      roomInput.value = this.network.roomCode;
    }
    if (mpJoinBtn && this.network) {
      mpJoinBtn.addEventListener('click', () => {
        this.network.setGameMode('MULTIPLAYER');
        if (callsignInput) this.network.setCallsign(callsignInput.value);
        if (roomInput) this.network.setRoom(roomInput.value);
        if (mpBotSelect) this.network.setBotPopulateMode(mpBotSelect.value);
        this.updateMultiplayerLobbyUI();
        this.addXpNotification(0, `🌐 JOINED MULTIPLAYER ROOM: ${this.network.roomCode}`);
      });
    }
    if (mpCopyBtn && this.network) {
      mpCopyBtn.addEventListener('click', () => {
        this.network.setGameMode('MULTIPLAYER');
        if (callsignInput) this.network.setCallsign(callsignInput.value);
        if (roomInput) this.network.setRoom(roomInput.value);
        const inviteUrl = this.network.getShareUrl(true);
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(inviteUrl).catch(() => {});
        }
        mpCopyBtn.textContent = '✅ LINK COPIED!';
        setTimeout(() => {
          mpCopyBtn.textContent = '📋 COPY INVITE LINK';
        }, 2000);
        this.updateMultiplayerLobbyUI();
      });
    }
    if (netIndBtn) {
      netIndBtn.addEventListener('click', () => {
        this.toggleMultiplayerModal();
      });
    }

    const destrToggleBtn = this.el('deploy-destruction-toggle-btn');
    const doctrineToggleBtn = this.el('deploy-doctrine-toggle-btn');
    if (doctrineToggleBtn && this.player && typeof this.player.toggleSquadDoctrineEnabled === 'function') {
      this.updateSquadDoctrineUI?.();
      doctrineToggleBtn.addEventListener('click', () => {
        const nextVal = this.player.toggleSquadDoctrineEnabled();
        this.updateSquadDoctrineUI?.();
        this.addXpNotification(
          0,
          nextVal
            ? '🎖️ SQUAD DOCTRINE: ON (PILOT/ARMOR LICENSES, ENGINEER WALLS & BASE/FOB GUNSMITH)'
            : '🔓 SQUAD DOCTRINE: OFF (ALL CLASSES CAN FLY PLANES, DRIVE TANKS, BUILD & USE GUNSMITH ANYWHERE)'
        );
      });
    }
    const deathCamToggleBtn = this.el('deploy-deathcam-toggle-btn');
    if (deathCamToggleBtn && this.player && typeof this.player.toggleDeathCamEnabled === 'function') {
      this.updateDeathCamUI?.();
      deathCamToggleBtn.addEventListener('click', () => {
        this.player.toggleDeathCamEnabled();
        this.updateDeathCamUI?.();
      });
    }
    if (destrToggleBtn && this.world) {
      this.updateBuildingDestructionUI();
      destrToggleBtn.addEventListener('click', () => {
        const nextVal = !this.world.buildingDestructionEnabled;
        this.world.setBuildingDestruction(nextVal);
        this.updateBuildingDestructionUI();
        this.addXpNotification(
          0,
          nextVal
            ? '💥 BUILDING DESTRUCTION: ENABLED (DEFAULT YES • REPAIR WITH [F]/[T])'
            : '🛡️ BUILDING DESTRUCTION: DISABLED (BUILDINGS CANNOT BE DESTROYED)'
        );
      });
    }

    const ffToggleBtn = this.el('deploy-friendly-fire-toggle-btn');
    if (ffToggleBtn && this.player && typeof this.player.toggleFriendlyFire === 'function') {
      this.updateFriendlyFireUI?.();
      ffToggleBtn.addEventListener('click', () => {
        const nextVal = this.player.toggleFriendlyFire();
        this.updateFriendlyFireUI?.();
        this.addXpNotification(
          0,
          nextVal
            ? '⚠️ FRIENDLY FIRE: ON — KILLING TEAMMATES DEDUCTS $0.10 (10 CENTS) PER TEAMKILL!'
            : '🛡️ FRIENDLY FIRE: OFF — TEAMMATES ARE PROTECTED FROM FRIENDLY DAMAGE'
        );
      });
    }

    const hudFfBtn = this.el('hud-friendly-fire-btn');
    if (hudFfBtn && this.player && typeof this.player.toggleFriendlyFire === 'function') {
      hudFfBtn.addEventListener('click', () => {
        const nextVal = this.player.toggleFriendlyFire();
        this.updateFriendlyFireUI?.();
        this.addXpNotification(
          0,
          nextVal
            ? '⚠️ FRIENDLY FIRE: ON — KILLING TEAMMATES DEDUCTS $0.10 (10 CENTS) PER TEAMKILL!'
            : '🛡️ FRIENDLY FIRE: OFF — TEAMMATES ARE PROTECTED FROM FRIENDLY DAMAGE'
        );
      });
    }

    // Squad & Force Commander HUD Order Panel Controls
    const scopeAllBtn = this.el('cmd-scope-all');
    const scopeSquadBtn = this.el('cmd-scope-squad');
    const openCmdModalBtn = this.el('cmd-open-modal-btn');
    const cmdOpenWheelBtn = this.el('cmd-open-wheel-btn');
    const cmdPanelMapBtn = this.el('cmd-panel-map-btn');
    const cmdOrderBtns = document.querySelectorAll('.cmd-order-btn');
    const topFlagBadges = document.querySelectorAll('#flags-hud .flag-badge');

    if (scopeAllBtn) {
      scopeAllBtn.addEventListener('click', () => {
        this.setCommandScope('ALL');
      });
    }
    if (scopeSquadBtn) {
      scopeSquadBtn.addEventListener('click', () => {
        this.setCommandScope('SQUAD');
      });
    }
    if (openCmdModalBtn) {
      openCmdModalBtn.addEventListener('click', () => {
        this.toggleCommandModal();
      });
    }
    if (cmdPanelMapBtn) {
      cmdPanelMapBtn.addEventListener('click', () => {
        this.toggleCommandModal();
      });
    }
    if (cmdOpenWheelBtn) {
      cmdOpenWheelBtn.addEventListener('click', () => {
        const existing = this.el('commo-rose');
        if (existing) this.closeCommoRose();
        else this.openCommoRose();
      });
    }
    if (this.hudMapCmdBarEl) {
      this.hudMapCmdBarEl.addEventListener('click', () => {
        this.toggleCommandModal();
      });
    }
    cmdOrderBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const action = btn.dataset.action || 'OBJECTIVE';
        const flagId = btn.dataset.flag || null;
        this.pendingDeployOrder = { action, flagId };
        this.issueHudStrategicOrder({ action, flagId });
      });
    });
    const cmdSpacingBtns = document.querySelectorAll('.cmd-spacing-btn');
    cmdSpacingBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const spacingMode = btn.dataset.spacing || 'FAN_OUT';
        this.issueHudFormationSpacing(spacingMode);
      });
    });
    const hudUavBtn = this.el('hud-uav-btn');
    if (hudUavBtn) {
      hudUavBtn.addEventListener('click', () => {
        this.player.activateUAV();
        this.updateCommandOrderHud();
      });
    }
    const hudAirstrikeBtn = this.el('hud-airstrike-btn');
    if (hudAirstrikeBtn) {
      hudAirstrikeBtn.addEventListener('click', () => {
        this.player.callAirstrike();
        this.updateCommandOrderHud();
      });
    }
    const hudStrikePatternBtn = this.el('hud-strike-pattern-btn');
    if (hudStrikePatternBtn) {
      hudStrikePatternBtn.addEventListener('click', () => {
        this.player.cycleAirstrikePattern();
        this.updateCommandOrderHud();
      });
    }
    const hudBuildBunkerBtn = this.el('hud-build-bunker-btn');
    if (hudBuildBunkerBtn) {
      hudBuildBunkerBtn.addEventListener('click', () => {
        if (this.player && typeof this.player.buildPaidHouseOrBunker === 'function') {
          this.player.buildPaidHouseOrBunker('AUTO');
          this.updateCashAndGunsmithHud?.();
        }
      });
    }
    const hudLaunchPlaneBtn = this.el('hud-launch-plane-btn');
    if (hudLaunchPlaneBtn) {
      hudLaunchPlaneBtn.addEventListener('click', (ev) => {
        if (!this.player) return;
        if (this.player.role === 'armor' && !(this.player.activeVehicle && this.player.activeVehicle.isAircraft)) {
          if (ev.shiftKey && typeof this.player.cycleArmorOrderType === 'function') {
            this.player.cycleArmorOrderType();
          } else if (typeof this.player.requestArmorDelivery === 'function') {
            this.player.requestArmorDelivery();
          }
        } else if (ev.shiftKey && typeof this.player.cycleAircraftRole === 'function') {
          this.player.cycleAircraftRole();
        } else if (typeof this.player.launchAircraftSortie === 'function') {
          this.player.launchAircraftSortie();
        }
        this.updateCommandOrderHud?.();
      });
      hudLaunchPlaneBtn.addEventListener('contextmenu', (ev) => {
        ev.preventDefault();
        if (!this.player) return;
        if (this.player.role === 'armor' && !(this.player.activeVehicle && this.player.activeVehicle.isAircraft)) {
          this.player.cycleArmorOrderType?.();
        } else if (typeof this.player.cycleAircraftRole === 'function') {
          this.player.cycleAircraftRole();
        }
        this.updateCommandOrderHud?.();
      });
    }
    topFlagBadges.forEach((badge) => {
      badge.addEventListener('click', () => {
        const flagId = badge.dataset.flag;
        if (flagId) {
          this.issueHudStrategicOrder({ action: 'OBJECTIVE', flagId });
        }
      });
    });
    if (this.hudFpsToggleEl) {
      this.hudFpsToggleEl.addEventListener('click', () => {
        this.toggleFpsCounter();
      });
    }
    if (this.deployFpsToggleBtn) {
      this.deployFpsToggleBtn.addEventListener('click', () => {
        this.toggleFpsCounter();
      });
    }
    if (this.fpsPillEl) {
      this.fpsPillEl.addEventListener('click', () => {
        this.toggleFpsCounter();
      });
    }
    if (this.hudCashBtnEl) {
      this.hudCashBtnEl.addEventListener('click', () => {
        this.toggleGunsmithModal();
      });
    }
    if (this.ammoGunsmithBtnEl) {
      this.ammoGunsmithBtnEl.addEventListener('click', () => {
        this.toggleGunsmithModal();
      });
    }
    if (this.deployGunsmithBtnEl) {
      this.deployGunsmithBtnEl.addEventListener('click', () => {
        this.toggleGunsmithModal();
      });
    }
    const openCasesTabDirectly = () => {
      this._gunsmithActiveTab = 'cases';
      this.toggleGunsmithModal(true);
    };
    const hudRollCaseBtn = this.el('hud-roll-case-btn');
    if (hudRollCaseBtn) {
      hudRollCaseBtn.addEventListener('click', openCasesTabDirectly);
    }
    const ammoRollCaseBtn = this.el('ammo-roll-case-btn');
    if (ammoRollCaseBtn) {
      ammoRollCaseBtn.addEventListener('click', openCasesTabDirectly);
    }
    const deployRollCaseBtn = this.el('deploy-roll-case-btn');
    if (deployRollCaseBtn) {
      deployRollCaseBtn.addEventListener('click', openCasesTabDirectly);
    }
    const bottomCenterRollCaseBtn = this.el('bottom-center-roll-case-btn');
    if (bottomCenterRollCaseBtn) {
      bottomCenterRollCaseBtn.addEventListener('click', openCasesTabDirectly);
    }
    const deployBottomCenterRollBtn = this.el('deploy-bottom-center-roll-btn');
    if (deployBottomCenterRollBtn) {
      deployBottomCenterRollBtn.addEventListener('click', openCasesTabDirectly);
    }
    for (let i = 0; i < 4; i++) {
      const slotEl = this.el(`slot-${i + 1}`);
      if (slotEl) {
        slotEl.addEventListener('click', () => {
          if (this.player && typeof this.player.switchSlot === 'function') {
            this.player.switchSlot(i);
          }
        });
      }
    }
    const hudBackpackBtnEl = this.el('hud-backpack-btn');
    if (hudBackpackBtnEl) {
      hudBackpackBtnEl.addEventListener('click', () => {
        this.toggleBackpackModal();
      });
    }
    const backpackHudBadgeEl = this.el('backpack-hud-badge');
    if (backpackHudBadgeEl) {
      backpackHudBadgeEl.addEventListener('click', () => {
        this.toggleBackpackModal();
      });
    }
    const ammoBackpackBtnEl = this.el('ammo-backpack-btn');
    if (ammoBackpackBtnEl) {
      ammoBackpackBtnEl.addEventListener('click', () => {
        this.toggleBackpackModal();
      });
    }
    const deployBackpackBtnEl = this.el('deploy-backpack-btn');
    if (deployBackpackBtnEl) {
      deployBackpackBtnEl.addEventListener('click', () => {
        this.toggleBackpackModal();
      });
    }
    this.updateCashAndGunsmithHud();

    if (this.network) {
      this.network.onLobbyUpdated = () => {
        this.updateMultiplayerLobbyUI();
      };
      setTimeout(() => this.updateMultiplayerLobbyUI(), 200);
    }

    window.addEventListener(
      'keydown',
      (e) => {
        const tag = document.activeElement ? document.activeElement.tagName : '';
        if (tag === 'INPUT' || tag === 'TEXTAREA') {
          if (e.code === 'Escape') {
            document.activeElement.blur();
          }
          return;
        }

        if (e.code === 'Escape') {
          const ctrlOverlay = this.el('controls-overlay') || document.getElementById('controls-overlay');
          if (ctrlOverlay) {
            e.preventDefault();
            ctrlOverlay.remove();
            if (this._domCache) this._domCache.delete('controls-overlay');
            return;
          }
          const cmdModal = this.el('command-modal') || document.getElementById('command-modal');
          if (cmdModal && !cmdModal.classList.contains('hidden') && cmdModal.style.display !== 'none') {
            e.preventDefault();
            this._destroyCommandModal?.(cmdModal);
            return;
          }
          const deployVisibleEsc =
            this.deployScreenEl && !this.deployScreenEl.classList.contains('hidden');
          if (deployVisibleEsc && this.canResumeActiveBattle?.()) {
            e.preventDefault();
            this.resumeActiveBattle();
            return;
          }
        }

        // If [Y] Commander Radial Wheel (#commo-rose) is open, allow pressing bare 1-8 or -/+ to execute order immediately
        const activeWheel = this.el('commo-rose');
        if (activeWheel && !hasAnyModifier(e) && !e.shiftKey) {
          const wheelMap = {
            Digit1: { action: 'OBJECTIVE', flagId: 'A' },
            Numpad1: { action: 'OBJECTIVE', flagId: 'A' },
            Digit2: { action: 'OBJECTIVE', flagId: 'B' },
            Numpad2: { action: 'OBJECTIVE', flagId: 'B' },
            Digit3: { action: 'OBJECTIVE', flagId: 'C' },
            Numpad3: { action: 'OBJECTIVE', flagId: 'C' },
            Digit4: { action: 'OBJECTIVE', flagId: 'D' },
            Numpad4: { action: 'OBJECTIVE', flagId: 'D' },
            Digit5: { action: 'OBJECTIVE', flagId: 'E' },
            Numpad5: { action: 'OBJECTIVE', flagId: 'E' },
            Digit6: { action: 'FOLLOW' },
            Numpad6: { action: 'FOLLOW' },
            Digit7: { action: 'HOLD' },
            Numpad7: { action: 'HOLD' },
            Digit8: { action: 'TOGGLE_SCOPE' },
            Numpad8: { action: 'TOGGLE_SCOPE' },
            NumpadSubtract: { action: 'SPACING', spacingMode: 'STAY_CLOSE' },
            Minus: { action: 'SPACING', spacingMode: 'STAY_CLOSE' },
            NumpadAdd: { action: 'SPACING', spacingMode: 'FAN_OUT' },
            Equal: { action: 'SPACING', spacingMode: 'FAN_OUT' }
          };
          if (wheelMap[e.code]) {
            e.preventDefault();
            if (!e.repeat) {
              const ord = wheelMap[e.code];
              if (ord.action === 'TOGGLE_SCOPE') {
                this.setCommandScope(this.player.commandScope === 'ALL' ? 'SQUAD' : 'ALL');
                this.openCommoRose();
              } else if (ord.action === 'SPACING') {
                this.issueHudFormationSpacing(ord.spacingMode);
                this.closeCommoRose();
              } else {
                this.issueHudStrategicOrder(ord);
                this.closeCommoRose();
              }
            }
            return;
          }
        }

        // Protect active Mac matches from accidental `⌘+R` page reload even when the Ride Drop-Off Map (#command-modal)
        // or HUD modal temporarily released pointer lock (`⌘+Shift+R` or Deploy Screen `⌘+R` still refreshes normally!)
        if (
          isMacPlatform() &&
          e.metaKey &&
          !e.altKey &&
          !e.ctrlKey &&
          !e.shiftKey &&
          e.code === 'KeyR' &&
          this.player &&
          !(this.deployScreenEl && !this.deployScreenEl.classList.contains('hidden')) &&
          !(this.victoryScreenEl && !this.victoryScreenEl.classList.contains('hidden'))
        ) {
          e.preventDefault();
          if (!e.repeat && !this.player.dead) {
            if (typeof this.handleRideShortcut === 'function') {
              this.handleRideShortcut();
            } else {
              this.player.handleAltRRideAction?.(this);
            }
          }
          return;
        }

        // Cross-Platform Global Utility & Commander/Squad Order Shortcuts (Mac ⌥/⌃/⌘+G/R & Windows/Linux Alt+...)
        const globalShortcut = resolveGlobalCommandShortcut(e, {
          isPointerLocked: Boolean(document.pointerLockElement),
          inGunship: Boolean(this.player?.activeVehicle?.aircraftRole === 'gunship'),
          inAircraft: Boolean(this.player?.activeVehicle?.isAircraft && !this.player.dead),
          inVehicle: Boolean(this.player?.activeVehicle && !this.player.dead),
          commandRank: this.player?.commandRank
        });
        if (globalShortcut) {
          e.preventDefault();
          if (!e.repeat) {
            switch (globalShortcut.type) {
              case 'SWITCH_VEHICLE_SEAT':
                this.player?.switchVehicleSeat?.(globalShortcut.seatIndex);
                break;
              case 'TOGGLE_MANUAL':
                this.toggleControlsOverlay();
                break;
              case 'TOGGLE_FPS':
                this.toggleFpsCounter();
                break;
              case 'TOGGLE_TELEMETRY':
                if (this.telemetryPanelEl) {
                  this.telemetryPanelEl.classList.toggle('hidden');
                  this.updateTelemetryPanel(true);
                }
                break;
              case 'CYCLE_ATMOS': {
                const modes = ['DAY', 'SUNSET', 'NIGHT'];
                const nextIdx = (modes.indexOf(this.selectedAtmos) + 1) % modes.length;
                this.selectedAtmos = modes[nextIdx];
                atmosBtns.forEach((b) => {
                  b.classList.toggle('active', b.dataset.atmos === this.selectedAtmos);
                });
                if (this.onAtmosphereChange) {
                  this.onAtmosphereChange(this.selectedAtmos);
                }
                this.addXpNotification(0, `TIME OF DAY: ${this.selectedAtmos}`);
                break;
              }
              case 'STRATEGIC_ORDER':
                this.issueHudStrategicOrder({
                  action: globalShortcut.action,
                  flagId: globalShortcut.flagId || null
                });
                break;
              case 'TOGGLE_SCOPE': {
                this.setCommandScope(this.player.commandScope === 'ALL' ? 'SQUAD' : 'ALL');
                const perTeam = (this.botManager && this.botManager.currentBotsPerTeam) || 125;
                const sqTotal = SQUAD_DEFS.length || 6;
                const perSquad = Math.round(perTeam / sqTotal);
                const nextScopeLabel =
                  this.player.commandScope === 'ALL'
                    ? `★ ALL ${sqTotal} SQUADS (${perTeam} NPCs)`
                    : `▲ ${this.player.squad || 'ALPHA'} SQUAD (${perSquad} NPCs)`;
                this.addXpNotification(0, `COMMAND SCOPE: ${nextScopeLabel}`);
                break;
              }
              case 'SPACING':
                this.issueHudFormationSpacing(globalShortcut.spacingMode);
                break;
              case 'REQUEST_RIDE':
                if (typeof this.handleRideShortcut === 'function') {
                  this.handleRideShortcut();
                } else {
                  this.player?.handleAltRRideAction?.(this);
                }
                break;
            }
          }
          return;
        }

        if (!hasAnyModifier(e) && (e.code === 'KeyI' || (e.code === 'KeyB' && e.shiftKey))) {
          e.preventDefault();
          if (!e.repeat && !e._backpackHandled) {
            e._backpackHandled = true;
            const gsModal = this.el('gunsmith-modal');
            const gsOpen = Boolean(gsModal && !gsModal.classList.contains('hidden'));
            if (
              e.code === 'KeyI' &&
              !gsOpen &&
              this.player &&
              !this.player.dead &&
              this.player.activeVehicle
            ) {
              this._gunsmithActiveTab = 'vehicles';
              this.toggleGunsmithModal(true);
            } else {
              this.toggleBackpackModal();
            }
          }
          return;
        }
        if (!hasAnyModifier(e) && e.code === 'KeyO') {
          const deployOpen =
            this.deployScreenEl && !this.deployScreenEl.classList.contains('hidden');
          const mpEl = this.el('multiplayer-modal');
          const mpOpen = Boolean(mpEl && !mpEl.classList.contains('hidden'));
          if (deployOpen || mpOpen || e.shiftKey || !this.player || this.player.dead) {
            e.preventDefault();
            if (!e.repeat) {
              this.toggleMultiplayerModal();
            }
            return;
          }
        }
        if (
          !hasAnyModifier(e) &&
          ((e.code === 'KeyM' && !e.shiftKey) ||
            e.code === 'KeyK' ||
            (!isMacPlatform() && e.code === 'CapsLock'))
        ) {
          const deployOpenNow =
            this.deployScreenEl && !this.deployScreenEl.classList.contains('hidden');
          const victoryOpenNow =
            this.victoryScreenEl && !this.victoryScreenEl.classList.contains('hidden');
          if (!deployOpenNow && !victoryOpenNow) {
            e.preventDefault();
            if (!e.repeat) {
              if (e.code === 'KeyM') {
                this.mapClickMode = 'ORDER';
              }
              this.toggleCommandModal();
            }
            return;
          }
        }

        if (!hasAnyModifier(e) && e.code === 'KeyM' && e.shiftKey && !e.repeat) {
          const deployOpenNow =
            this.deployScreenEl && !this.deployScreenEl.classList.contains('hidden');
          if (deployOpenNow && this.canResumeActiveBattle?.()) {
            e.preventDefault();
            this.resumeActiveBattle();
            return;
          }
          if (this.player && !this.player.dead) {
            e.preventDefault();
            this.openDeployScreenNonDestructive();
            return;
          }
        }

        if (
          !hasAnyModifier(e) &&
          (e.code === 'Enter' || e.code === 'NumpadEnter' || e.code === 'Space')
        ) {
          const deployVisible =
            this.deployScreenEl && !this.deployScreenEl.classList.contains('hidden');
          const victoryVisible =
            this.victoryScreenEl && !this.victoryScreenEl.classList.contains('hidden');
          if (victoryVisible && this.onPlayNextRound) {
            e.preventDefault();
            if (this.network?.isMultiplayer?.() && !this.network.isLocalAdmin?.()) {
              const adminName = this.network.getRoomAdminName?.() || 'HOST ADMIN';
              this.addXpNotification?.(
                0,
                `🔒 ONLY SERVER ADMIN (${adminName}) CAN START A NEW ROUND!`
              );
              return;
            }
            this.onPlayNextRound();
            return;
          }
          if (deployVisible) {
            e.preventDefault();
            this.triggerDeploy();
            return;
          }
        }
        if (!hasAnyModifier(e) && e.code === 'Tab') {
          e.preventDefault();
          if (!e.repeat && this.scoreboardEl && this.scoreboardEl.classList.contains('hidden')) {
            this.scoreboardEl.classList.remove('hidden');
            this._scoreboardTimer = 0.25;
            this.renderScoreboard(true);
          }
        }
      },
      true
    );

    window.addEventListener('keyup', (e) => {
      if (e.code === 'Tab') {
        this.scoreboardEl.classList.add('hidden');
        this._scoreboardTimer = 0;
        this._lastScoreboardRenderAt = 0;
      }
    });
  },

  updateMultiplayerLobbyUI() {
    if (!this.network) return;
    const isMp = this.network.isMultiplayer();
    const modeSpBtn = this.el('mode-btn-sp');
    const modeMpBtn = this.el('mode-btn-mp');
    const spBanner = this.el('sp-mode-banner');
    const spAiWrap = this.el('sp-ai-scale-wrap');
    const spBotSelect = this.el('sp-bot-mode-select');
    const mpBar = this.el('mp-lobby-bar');
    const mpBotSelect = this.el('mp-bot-mode-select');
    const botScaleBtns = document.querySelectorAll('.bot-scale-btn[data-bots]');

    if (modeSpBtn) modeSpBtn.classList.toggle('active', !isMp);
    if (modeMpBtn) modeMpBtn.classList.toggle('active', isMp);
    if (spBanner) spBanner.classList.toggle('hidden', isMp);
    if (spAiWrap) spAiWrap.style.display = isMp ? 'none' : '';
    if (mpBar) mpBar.classList.toggle('hidden', !isMp);
    if (spBotSelect && this.network.botPopulateMode !== 'NO_AI') {
      spBotSelect.value = this.network.botPopulateMode;
    }
    if (mpBotSelect) mpBotSelect.value = this.network.botPopulateMode;
    botScaleBtns.forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.bots === this.network.botPopulateMode);
    });

    const statusEl = this.el('mp-live-status');
    const callsignInput = this.el('mp-callsign-input');
    const roomInput = this.el('mp-room-input');
    if (callsignInput && document.activeElement !== callsignInput) {
      callsignInput.value = this.network.callsign;
    }
    if (roomInput && document.activeElement !== roomInput) {
      roomInput.value = this.network.roomCode;
    }
    const peers = Array.from(this.network.remotePlayers.values());
    const lanUrl = this.network.getShareUrl(true);
    const localUrl = this.network.getShareUrl(false);
    const transportInfo = this.network.getTransportSummary?.() || {
      label: '🌐 MULTIPLAYER',
      isCloudRelay: false,
      isWebRtc: true
    };
    const activeEra = (this.world && this.world.era) || 'modern';
    const isAdmin = this.network.isLocalAdmin ? this.network.isLocalAdmin() : true;
    const adminName = this.network.getRoomAdminName ? this.network.getRoomAdminName() : 'YOU';
    if (statusEl) {
      const adminPill = isAdmin
        ? ` &bull; <span style="color:#ffd32a;font-weight:900;">👑 YOU ARE SERVER ADMIN</span>`
        : ` &bull; <span style="color:#ffd32a;font-weight:900;">👑 ADMIN: ${escHtml(adminName)}</span>`;
      const peerNames =
        peers.length > 0
          ? ` &bull; <span style="color:#2ecc71">ONLINE (${peers.length + 1}): YOU${
              isAdmin ? ' 👑' : ''
            }, ${peers
              .map(
                (p) =>
                  `${escHtml(p.name)}${this.network.isPeerAdmin?.(p.id) ? ' 👑' : ''} [${getFactionLabel(
                    p.team,
                    activeEra,
                    'short'
                  )}]`
              )
              .join(', ')}</span>`
          : ' &bull; <span style="color:#95a5a6">SHARE INVITE LINK WITH FRIENDS ANYWHERE!</span>';
      statusEl.innerHTML = `<span style="color:#7bed9f;font-weight:900;">${escHtml(transportInfo.label)}</span> &bull; ROOM <strong style="color:#f1c40f">${escHtml(this.network.roomCode)}</strong>${adminPill} &bull; INVITE: <code style="color:#74b9ff;background:rgba(0,0,0,0.45);padding:2px 5px;border-radius:2px;">${escHtml(lanUrl)}</code>${peerNames}`;
    }
    this.syncAdminControlsUI?.();

    // 1-Click Live Active Rooms Pill Strip on Deploy Screen (`/api/mp/rooms` live discovery!)
    const roomsPillWrap = this.el('mp-active-rooms-pills');
    if (roomsPillWrap) {
      const liveRooms = (this.network.availableRooms || []).filter(
        (rm) => rm && rm.room && (rm.players || rm.count || 0) > 0
      );
      if (liveRooms.length === 0) {
        roomsPillWrap.innerHTML = `<span style="font-size:9.5px;color:#7f8c8d;padding:1px 6px;border:1px dashed rgba(255,255,255,0.16);border-radius:10px;">📡 Live Rooms: ${escHtml(this.network.roomCode)} (1P)</span>`;
      } else {
        roomsPillWrap.innerHTML = liveRooms
          .slice(0, 5)
          .map((rm) => {
            const code = escHtml(String(rm.room).toUpperCase());
            const cnt = rm.players || rm.count || 1;
            const isCur = String(rm.room).toUpperCase() === String(this.network.roomCode || '').toUpperCase();
            return `<button type="button" class="mp-quick-room-pill" data-room="${code}" style="background:${
              isCur ? 'rgba(46,204,113,0.28)' : 'rgba(241,196,15,0.2)'
            };color:${isCur ? '#7bed9f' : '#ffeaa7'};border:1px solid ${
              isCur ? '#2ecc71' : '#f1c40f'
            };border-radius:10px;padding:2px 8px;font-size:9.5px;font-weight:900;cursor:pointer;" title="1-Click Join Live Room ${code}">${
              isCur ? '🟢' : '⚡'
            } ${code} (${cnt}P)${isCur ? '' : ' • JOIN'}</button>`;
          })
          .join('');
        roomsPillWrap.querySelectorAll('.mp-quick-room-pill').forEach((pill) => {
          pill.addEventListener('click', () => {
            const targetRoom = pill.dataset.room;
            if (!targetRoom) return;
            this.network.setGameMode('MULTIPLAYER');
            this.network.setRoom(targetRoom);
            this.updateMultiplayerLobbyUI();
            this.addXpNotification(0, `🌐 SWITCHED TO LIVE ROOM: ${this.network.roomCode}`);
          });
        });
      }
    }

    const modalBody = this.el('mp-modal-dynamic-body');
    if (modalBody) {
      this.renderMultiplayerModalBody(modalBody, lanUrl, localUrl, peers);
    }
  },

  toggleMultiplayerModal() {
    let modal = this.el('mp-invite-modal');
    if (modal) {
      modal.remove();
      if (this._domCache) this._domCache.delete('mp-invite-modal');
      return;
    }
    if (document.pointerLockElement === document.body) {
      document.exitPointerLock();
    }

    modal = document.createElement('div');
    modal.id = 'mp-invite-modal';
    modal.style.cssText = `
      position: fixed; top: 50%; left: 50%; transform: translate(-50%, -50%);
      width: 650px; max-width: 95vw; background: rgba(10, 18, 26, 0.96);
      border: 2px solid #2ecc71; border-radius: 8px; padding: 20px 24px;
      z-index: 10001; color: #ecf0f1; font-family: 'Rajdhani', 'Segoe UI', sans-serif;
      box-shadow: 0 12px 40px rgba(0,0,0,0.85); pointer-events: auto;
    `;
    modal.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid rgba(255,255,255,0.12);padding-bottom:10px;margin-bottom:12px;">
        <div>
          <div style="font-size:18px;font-weight:900;color:#2ecc71;letter-spacing:1.5px;">🎮 / 🌐 GAME MODE &amp; MULTIPLAYER SERVER LOBBY [O]</div>
          <div style="font-size:11px;color:#95a5a6;">Switch between Offline Singleplayer and Online/LAN Multiplayer (Co-Op with AI or Pure PvP)!</div>
        </div>
        <button id="mp-modal-close-btn" style="background:#c0392b;color:#fff;border:none;border-radius:4px;padding:4px 10px;font-weight:900;cursor:pointer;">CLOSE [ESC]</button>
      </div>

      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:12px;">
        <button id="mp-modal-mode-sp" style="padding:8px 10px;border-radius:5px;border:1.5px solid #3498db;background:rgba(41,128,185,0.22);color:#fff;font-weight:900;cursor:pointer;font-size:12px;">🎮 SINGLEPLAYER MODE (OFFLINE SOLO + AI)</button>
        <button id="mp-modal-mode-mp" style="padding:8px 10px;border-radius:5px;border:1.5px solid #2ecc71;background:rgba(39,174,96,0.22);color:#fff;font-weight:900;cursor:pointer;font-size:12px;">🌐 MULTIPLAYER MODE (LAN / CO-OP / PVP)</button>
      </div>

      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:12px;">
        <label style="font-size:12px;font-weight:700;">CALLSIGN:
          <input id="mp-modal-callsign" type="text" maxlength="18" value="${escHtml(this.network.callsign)}" style="background:#0d161e;color:#fff;border:1px solid rgba(255,255,255,0.25);padding:5px 8px;border-radius:4px;font-weight:800;width:115px;margin-left:4px;" />
        </label>
        <label style="font-size:12px;font-weight:700;">ROOM:
          <input id="mp-modal-room" type="text" maxlength="20" value="${escHtml(this.network.roomCode)}" style="background:#0d161e;color:#f1c40f;border:1px solid rgba(241,196,15,0.45);padding:5px 8px;border-radius:4px;font-weight:900;width:95px;margin-left:4px;text-transform:uppercase;" />
        </label>
        <label style="font-size:12px;font-weight:700;">AI BOTS:
          <select id="mp-modal-bots" style="background:#0d161e;color:#7bed9f;border:1px solid rgba(46,204,113,0.45);padding:5px 6px;border-radius:4px;font-weight:800;margin-left:4px;">
            <option value="ULTRA_AI" ${this.network.botPopulateMode === 'ULTRA_AI' ? 'selected' : ''}>500P (499 AI ULTRA)</option>
            <option value="FULL_AI" ${this.network.botPopulateMode === 'FULL_AI' || this.network.botPopulateMode === 'MASSIVE_AI' ? 'selected' : ''}>250P (125v125 MASSIVE)</option>
            <option value="LARGE_AI" ${this.network.botPopulateMode === 'LARGE_AI' ? 'selected' : ''}>160P (80v80 LARGE)</option>
            <option value="TACTICAL_AI" ${this.network.botPopulateMode === 'TACTICAL_AI' ? 'selected' : ''}>80P (40v40 TACTICAL)</option>
            <option value="SQUAD_AI" ${this.network.botPopulateMode === 'SQUAD_AI' ? 'selected' : ''}>32P (16v16 SQUAD)</option>
            <option value="NO_AI" ${this.network.botPopulateMode === 'NO_AI' ? 'selected' : ''}>0 AI (PURE PVP)</option>
          </select>
        </label>
        <button id="mp-modal-apply-btn" style="background:#27ae60;color:#fff;border:none;border-radius:4px;padding:6px 12px;font-weight:900;cursor:pointer;">JOIN / APPLY</button>
        <button id="mp-modal-open-2nd-btn" style="background:#f39c12;color:#111;border:none;border-radius:4px;padding:6px 10px;font-weight:900;cursor:pointer;">🪟 OPEN 2ND PLAYER</button>
      </div>
      <div id="mp-modal-dynamic-body"></div>
    `;
    document.body.appendChild(modal);
    if (this._domCache) this._domCache.set('mp-invite-modal', modal);

    modal.querySelector('#mp-modal-close-btn').addEventListener('click', () => {
      modal.remove();
      if (this._domCache) this._domCache.delete('mp-invite-modal');
    });
    modal.querySelector('#mp-modal-mode-sp').addEventListener('click', () => {
      this.network.setGameMode('SINGLEPLAYER');
      this.updateMultiplayerLobbyUI();
      this.addXpNotification(0, '🎮 SWITCHED TO SINGLEPLAYER MODE (OFFLINE)');
    });
    modal.querySelector('#mp-modal-mode-mp').addEventListener('click', () => {
      this.network.setGameMode('MULTIPLAYER');
      this.updateMultiplayerLobbyUI();
      this.addXpNotification(0, `🌐 SWITCHED TO MULTIPLAYER MODE (ROOM ${this.network.roomCode})`);
    });
    modal.querySelector('#mp-modal-open-2nd-btn').addEventListener('click', () => {
      this.network.openCoopTestWindow();
      this.updateMultiplayerLobbyUI();
    });
    modal.querySelector('#mp-modal-apply-btn').addEventListener('click', () => {
      const cVal = modal.querySelector('#mp-modal-callsign').value;
      const rVal = modal.querySelector('#mp-modal-room').value;
      const bVal = modal.querySelector('#mp-modal-bots').value;
      this.network.setGameMode('MULTIPLAYER', bVal);
      this.network.setCallsign(cVal);
      this.network.setRoom(rVal);
      this.updateMultiplayerLobbyUI();
      this.addXpNotification(
        0,
        `🌐 ACTIVE ROOM: ${this.network.roomCode} (${this.network.callsign})`
      );
    });

    this.updateMultiplayerLobbyUI();
  },

  renderMultiplayerModalBody(container, lanUrl, localUrl, peers) {
    const rooms = this.network.availableRooms || [];
    const roomPillsHtml = rooms
      .map(
        (r) =>
          `<button class="mp-quick-room-btn" data-room="${escHtml(r.code)}" style="background:${
            r.code === this.network.roomCode ? '#2980b9' : 'rgba(255,255,255,0.08)'
          };color:#fff;border:1px solid rgba(255,255,255,0.2);border-radius:3px;padding:3px 9px;font-size:11px;font-weight:800;cursor:pointer;">${
            escHtml(r.code)
          } (${r.playerCount} ONLINE)</button>`
      )
      .join(' ');

    const activeEra = (this.world && this.world.era) || 'modern';
    const peersRowsHtml =
      peers.length === 0
        ? `<div style="padding:10px;background:rgba(0,0,0,0.35);border-radius:4px;color:#95a5a6;font-size:12px;">No other human players in room <strong>${escHtml(this.network.roomCode)}</strong> yet. You are the <strong style="color:#ffd32a;">👑 Default Server Admin</strong> — open the Invite URL below in another browser tab, window, or computer to join!</div>`
        : peers
            .map(
              (p) => `
          <div style="display:flex;justify-content:space-between;align-items:center;background:rgba(255,255,255,0.06);padding:6px 10px;border-radius:4px;margin-bottom:4px;font-size:12px;">
            <div>
              <strong style="color:${p.team === 'US' ? '#5dade2' : '#ec7063'}">[${getFactionLabel(
                p.team,
                activeEra,
                'short'
              )}] ${escHtml(p.name)}</strong>${
                this.network.isPeerAdmin?.(p.id)
                  ? ' <span style="background:rgba(241,196,15,0.22);border:1px solid #f1c40f;color:#ffd32a;font-size:9.5px;font-weight:900;padding:1px 5px;border-radius:3px;">👑 ADMIN</span>'
                  : ''
              }
              <span style="color:#95a5a6;margin-left:6px;">${escHtml(p.role || 'SOLDIER')} &bull; ${
                escHtml(p.squad || 'ALPHA')
              } SQUAD &bull; ${Math.round(this.player.pos.distanceTo(p.pos))}m away</span>
            </div>
            <button class="mp-teleport-peer-btn" data-peer="${
              escHtml(p.id)
            }" style="background:#f39c12;color:#000;border:none;border-radius:3px;padding:3px 9px;font-size:11px;font-weight:900;cursor:pointer;">⚡ TELEPORT TO PLAYER</button>
          </div>`
            )
            .join('');

    const transportInfo = this.network.getTransportSummary?.() || {
      label: '🌐 MULTIPLAYER',
      isCloudRelay: false,
      isWebRtc: true
    };
    const curRelay = this.network.relayWsUrl || '';
    const githubInternetUrl = `https://blockbuilderb.github.io/blockfare/?mode=multiplayer&room=${encodeURIComponent(
      this.network.roomCode
    )}${
      this.network.botPopulateMode !== 'FULL_AI'
        ? `&bots=${encodeURIComponent(this.network.botPopulateMode)}`
        : ''
    }${curRelay ? `&relay=${encodeURIComponent(curRelay)}` : ''}`;

    container.innerHTML = `
      <div style="background:rgba(0,0,0,0.48);border:1px solid rgba(46,204,113,0.45);border-radius:5px;padding:10px 12px;margin-bottom:10px;font-size:12px;">
        <div style="margin-bottom:6px;display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
          <span><strong>ACTIVE TRANSPORT:</strong> <span style="color:#2ecc71;font-weight:900;">${transportInfo.label}</span></span>
          <span style="color:#95a5a6;font-size:11px;">Option 1: Zero-Server WebRTC P2P &bull; Option 2: Cloud WSS Relay</span>
        </div>
        <div style="margin-bottom:6px;display:flex;justify-content:space-between;align-items:center;gap:8px;">
          <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;"><strong>🌍 INTERNET INVITE LINK:</strong> <code style="color:#2ecc71;font-size:11.5px;">${
            escHtml(this.network.isStaticHost ? lanUrl : githubInternetUrl)
          }</code></span>
          <button id="mp-modal-copy-lan" style="background:#27ae60;color:#fff;border:none;border-radius:3px;padding:3px 9px;font-size:11px;font-weight:900;cursor:pointer;flex-shrink:0;">📋 COPY INTERNET LINK</button>
        </div>
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
          <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;"><strong>📡 LOCAL / LAN LINK:</strong> <code style="color:#74b9ff;font-size:11.5px;">${escHtml(lanUrl)}</code></span>
          <button id="mp-modal-copy-local" style="background:#2980b9;color:#fff;border:none;border-radius:3px;padding:3px 9px;font-size:11px;font-weight:800;cursor:pointer;flex-shrink:0;">📋 COPY LAN LINK</button>
        </div>
      </div>

      <div style="background:rgba(12,22,34,0.85);border:1px solid rgba(0,210,211,0.4);border-radius:5px;padding:8px 12px;margin-bottom:10px;font-size:11.5px;">
        <div style="font-weight:900;color:#00d2d3;margin-bottom:4px;">☁️ OPTION 2 — CLOUDFLARE EDGE RELAY (DEFAULT • 32–64+ PLAYERS) OR OPTION 1 WEBRTC P2P:</div>
        <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
          <input id="mp-modal-relay-input" type="text" placeholder="wss://blockfare-relay.blockbuilderb.workers.dev/ws" value="${escHtml(curRelay)}" style="flex:1;min-width:240px;background:#091118;color:#81ecec;border:1px solid rgba(0,210,211,0.45);padding:4px 8px;border-radius:4px;font-family:Consolas,monospace;font-size:11px;" />
          <button id="mp-modal-relay-save" type="button" style="background:#00b894;color:#fff;border:none;border-radius:4px;padding:4px 10px;font-size:11px;font-weight:900;cursor:pointer;">☁️ USE CLOUD RELAY</button>
          <button id="mp-modal-relay-clear" type="button" style="background:rgba(255,255,255,0.12);color:#dfe6e9;border:none;border-radius:4px;padding:4px 8px;font-size:11px;font-weight:800;cursor:pointer;">🌐 USE P2P WEBRTC</button>
        </div>
      </div>

      <div style="margin-bottom:10px;">
        <div style="font-size:11px;font-weight:800;color:#bdc3c7;margin-bottom:4px;">QUICK ROOM CHANNELS (CLICK TO SWITCH):</div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;">${
          roomPillsHtml ||
          ['FRUGIS-1', 'ALPHA-SQUAD', 'AIR-COMBAT']
            .map(
              (c) =>
                `<button class="mp-quick-room-btn" data-room="${c}" style="background:${
                  c === this.network.roomCode ? '#2980b9' : 'rgba(255,255,255,0.08)'
                };color:#fff;border:1px solid rgba(255,255,255,0.2);border-radius:3px;padding:3px 9px;font-size:11px;font-weight:800;cursor:pointer;">${c}</button>`
            )
            .join(' ')
        }</div>
      </div>
      <div>
        <div style="font-size:11px;font-weight:800;color:#2ecc71;margin-bottom:5px;">CONNECTED HUMAN PLAYERS IN ROOM (${
          peers.length + 1
        }):</div>
        ${peersRowsHtml}
      </div>
    `;

    const internetShareTarget = this.network.isStaticHost ? lanUrl : githubInternetUrl;
    const copyLanBtn = container.querySelector('#mp-modal-copy-lan');
    if (copyLanBtn) {
      copyLanBtn.addEventListener('click', () => {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(internetShareTarget).catch(() => {});
        }
        copyLanBtn.textContent = '✅ COPIED!';
      });
    }
    const copyLocalBtn = container.querySelector('#mp-modal-copy-local');
    if (copyLocalBtn) {
      copyLocalBtn.addEventListener('click', () => {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(lanUrl).catch(() => {});
        }
        copyLocalBtn.textContent = '✅ COPIED!';
      });
    }
    const relayInput = container.querySelector('#mp-modal-relay-input');
    const relaySaveBtn = container.querySelector('#mp-modal-relay-save');
    const relayClearBtn = container.querySelector('#mp-modal-relay-clear');
    if (relaySaveBtn && relayInput) {
      relaySaveBtn.addEventListener('click', () => {
        this.network.setGameMode('MULTIPLAYER');
        const urlToUse =
          relayInput.value.trim() || 'wss://blockfare-relay.blockbuilderb.workers.dev/ws';
        relayInput.value = urlToUse;
        const saved = this.network.setRelayUrl(urlToUse);
        this.updateMultiplayerLobbyUI();
        this.addXpNotification(
          0,
          saved ? `☁️ CLOUD RELAY ACTIVE: ${saved}` : '🌐 USING WEBRTC P2P TRANSPORT'
        );
      });
    }
    if (relayClearBtn) {
      relayClearBtn.addEventListener('click', () => {
        this.network.setRelayUrl('');
        this.updateMultiplayerLobbyUI();
        this.addXpNotification(0, '🌐 SWITCHED TO FREE ZERO-SERVER WEBRTC P2P');
      });
    }

    container.querySelectorAll('.mp-quick-room-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const code = btn.dataset.room;
        const rIn = this.el('mp-modal-room');
        if (rIn) rIn.value = code;
        this.network.setRoom(code);
        this.updateMultiplayerLobbyUI();
      });
    });

    container.querySelectorAll('.mp-teleport-peer-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const peer = this.network.remotePlayers.get(btn.dataset.peer);
        if (!peer) return;
        const safe = this.world.findSafeSpawnPoint(peer.pos.x + 2.2, peer.pos.z + 2.2);
        if (this.player.dead) {
          this.selectedTeam = peer.team || this.selectedTeam;
          this.selectedSpawn = 'FRIEND';
          this.triggerDeploy();
        } else {
          this.player.pos.copy(safe);
          this.player.syncCameraTransform();
        }
        this.addXpNotification(0, `⚡ DEPLOYED TO PLAYER: ${peer.name}`);
        const modal = this.el('mp-invite-modal');
        if (modal) modal.remove();
      });
    });
  },

  syncAdminControlsUI() {
    if (typeof document === 'undefined') return;
    const isMp = Boolean(this.network?.isMultiplayer?.());
    const isAdmin = !isMp || Boolean(this.network?.isLocalAdmin?.());
    const adminName = this.network?.getRoomAdminName?.() || 'HOST ADMIN';

    const openMainMenuBtn = document.getElementById('open-main-menu-btn');
    if (openMainMenuBtn) {
      openMainMenuBtn.textContent = !isAdmin ? '🔒 Era (Admin)' : '🌍 Era';
      openMainMenuBtn.style.opacity = !isAdmin ? '0.58' : '1';
      openMainMenuBtn.style.cursor = !isAdmin ? 'not-allowed' : 'pointer';
      openMainMenuBtn.title = !isAdmin
        ? `Only Server Admin (${adminName}) can switch Combat Era`
        : 'Switch Combat Era (Modern / Medieval / Jurassic)';
    }

    const nextRoundBtn = this.el('next-round-btn') || document.getElementById('next-round-btn');
    if (nextRoundBtn) {
      if (!isAdmin) {
        nextRoundBtn.textContent = `⏳ WAITING FOR SERVER ADMIN (${adminName}) TO START NEXT ROUND`;
        nextRoundBtn.style.opacity = '0.62';
        nextRoundBtn.style.cursor = 'not-allowed';
      } else {
        nextRoundBtn.textContent = isMp
          ? '👑 DEPLOY NEXT CONQUEST ROUND (HOST ADMIN)'
          : 'DEPLOY NEXT CONQUEST ROUND';
        nextRoundBtn.style.opacity = '1';
        nextRoundBtn.style.cursor = 'pointer';
      }
    }

    const deployNewRoundBtn =
      this.el('deploy-new-round-btn') || document.getElementById('deploy-new-round-btn');
    if (deployNewRoundBtn) {
      const inExistingRound = Boolean(this.player?._hasDeployedInRound);
      if (!isAdmin) {
        deployNewRoundBtn.classList.add('hidden');
        deployNewRoundBtn.style.display = 'none';
      } else {
        deployNewRoundBtn.classList.toggle('hidden', !inExistingRound);
        deployNewRoundBtn.style.display = inExistingRound ? 'inline-flex' : 'none';
      }
    }
  },

  openMainMenu() {
    if (this.network?.isMultiplayer?.() && !this.network.isLocalAdmin?.()) {
      const adminName = this.network.getRoomAdminName?.() || 'HOST ADMIN';
      this.addXpNotification?.(
        0,
        `🔒 ONLY SERVER ADMIN (${adminName}) CAN CHANGE COMBAT ERA!`
      );
      return;
    }
    if (document.pointerLockElement === document.body) {
      document.exitPointerLock();
    }
    const mm = document.getElementById('main-menu-screen');
    if (mm) {
      mm.classList.remove('hidden');
      mm.style.display = 'flex';
    }
    this.syncEraUI?.();
  },

  closeMainMenu() {
    const mm = document.getElementById('main-menu-screen');
    if (mm) {
      mm.classList.add('hidden');
      mm.style.display = 'none';
    }
  },

  syncEraUI(eraOverride) {
    const era = eraOverride || (this.world && this.world.era) || 'modern';
    this.selectedEra = era;

    // 1. Update Main Menu Era Cards
    document.querySelectorAll('.main-menu-era-card').forEach((card) => {
      const isCardEra = card.dataset.eraCard === era;
      card.classList.toggle('active', isCardEra);
      card.style.boxShadow = isCardEra ? '0 0 24px rgba(241,196,15,0.45)' : 'none';
      const pill = card.querySelector('.era-card-status-pill');
      if (pill) {
        pill.textContent = isCardEra ? '✓ ACTIVE' : 'SELECT';
        pill.style.color = isCardEra ? '#7bed9f' : '#95a5a6';
      }
    });

    // 2. Update Deploy Screen Header Title & Faction Labels
    const eraTagEl = document.getElementById('deploy-era-tag');
    const mapTitleEl = document.getElementById('deploy-map-title');
    const betaPillEl = document.getElementById('deploy-beta-pill');
    const usTeamBtn = document.getElementById('us-team-btn') || document.querySelector('.team-btn[data-subfaction="US"]');
    const ruTeamBtn = document.getElementById('ru-team-btn') || document.querySelector('.team-btn[data-subfaction="RU"]');
    const dinoTeamBtn = document.getElementById('dino-team-btn');
    const hudUsLbl = document.querySelector('#top-bar .us-team .team-label');
    const hudRuLbl = document.querySelector('#top-bar .ru-team .team-label');

    if (era === 'medieval') {
      if (eraTagEl) eraTagEl.textContent = '🏰 MEDIEVAL';
      if (mapTitleEl) mapTitleEl.textContent = 'IRONKEEP CITADEL';
      if (betaPillEl) {
        betaPillEl.classList.remove('hidden');
        betaPillEl.style.display = 'inline-flex';
      }
      if (typeof document !== 'undefined') {
        document.title = 'MEDIEVAL BLOCKFARE — Ironkeep Citadel (Beta)';
      }
      if (usTeamBtn) {
        usTeamBtn.dataset.team = 'US';
        usTeamBtn.dataset.subfaction = 'US';
        usTeamBtn.textContent = '🏰 WEST';
      }
      if (ruTeamBtn) {
        ruTeamBtn.dataset.team = 'RU';
        ruTeamBtn.dataset.subfaction = 'RU';
        ruTeamBtn.textContent = '⚔️ EAST';
      }
      if (dinoTeamBtn) {
        dinoTeamBtn.classList.add('hidden');
        dinoTeamBtn.style.display = 'none';
      }
      if (hudUsLbl) hudUsLbl.textContent = 'WEST KINGDOM';
      if (hudRuLbl) hudRuLbl.textContent = 'EAST EMPIRE';
    } else if (era === 'jurassic') {
      if (eraTagEl) eraTagEl.textContent = '🦖 JURASSIC';
      if (mapTitleEl) mapTitleEl.textContent = 'ISLA CARNIVORA';
      if (betaPillEl) {
        betaPillEl.classList.remove('hidden');
        betaPillEl.style.display = 'inline-flex';
      }
      if (typeof document !== 'undefined') {
        document.title = 'JURASSIC BLOCKFARE — Isla Carnivora (Beta)';
      }
      if (usTeamBtn) {
        usTeamBtn.dataset.team = 'US';
        usTeamBtn.dataset.subfaction = 'US';
        usTeamBtn.textContent = '🇺🇸 US';
      }
      if (ruTeamBtn) {
        ruTeamBtn.dataset.team = 'US';
        ruTeamBtn.dataset.subfaction = 'RU';
        ruTeamBtn.textContent = '🇷🇺 RU';
      }
      if (dinoTeamBtn) {
        dinoTeamBtn.classList.remove('hidden');
        dinoTeamBtn.style.display = '';
        dinoTeamBtn.dataset.team = 'RU';
        dinoTeamBtn.dataset.subfaction = 'DINO';
        dinoTeamBtn.textContent = '🦖 DINO';
      }
      const activeBtn = document.querySelector('.team-btn.active');
      if (activeBtn) {
        this.selectedTeam = activeBtn.dataset.team || 'US';
        this.selectedSubFaction = activeBtn.dataset.subfaction || 'US';
      }
      if (hudUsLbl) hudUsLbl.textContent = 'USA + RUSSIA';
      if (hudRuLbl) hudRuLbl.textContent = 'DINOSAURS';
    } else {
      if (eraTagEl) eraTagEl.textContent = '✈️ MODERN';
      if (mapTitleEl) mapTitleEl.textContent = 'FRUGIS RIVER VALLEY';
      if (betaPillEl) {
        betaPillEl.classList.add('hidden');
        betaPillEl.style.display = 'none';
      }
      if (typeof document !== 'undefined') {
        document.title = 'MODERN BLOCKFARE — Frugis River Valley';
      }
      if (usTeamBtn) {
        usTeamBtn.dataset.team = 'US';
        usTeamBtn.dataset.subfaction = 'US';
        usTeamBtn.textContent = '🇺🇸 US';
      }
      if (ruTeamBtn) {
        ruTeamBtn.dataset.team = 'RU';
        ruTeamBtn.dataset.subfaction = 'RU';
        ruTeamBtn.textContent = '🇷🇺 RU';
      }
      if (dinoTeamBtn) {
        dinoTeamBtn.classList.add('hidden');
        dinoTeamBtn.style.display = 'none';
      }
      const activeBtn = document.querySelector('.team-btn.active');
      if (activeBtn && activeBtn === dinoTeamBtn && usTeamBtn) {
        dinoTeamBtn.classList.remove('active');
        usTeamBtn.classList.add('active');
        this.selectedTeam = 'US';
        this.selectedSubFaction = 'US';
      } else if (activeBtn) {
        this.selectedTeam = activeBtn.dataset.team || 'US';
        this.selectedSubFaction = activeBtn.dataset.subfaction || this.selectedTeam;
      }
      if (hudUsLbl) hudUsLbl.textContent = 'US FORCES';
      if (hudRuLbl) hudRuLbl.textContent = 'RU FORCES';
    }

    // 3. Filter Selectable Classes by Era (Isolated in src/config.js — Medieval & Jurassic Eras have ZERO guns!)
    const classBtns = Array.from(document.querySelectorAll('.class-btn'));
    const allowedClasses = getAllowedRoleIds(era, this.selectedTeam);

    classBtns.forEach((btn) => {
      const cls = btn.dataset.class;
      const isAllowed = allowedClasses.includes(cls);
      btn.classList.toggle('hidden', !isAllowed);
      btn.style.display = isAllowed ? '' : 'none';
    });

    if (!allowedClasses.includes(this.selectedClass)) {
      this.selectedClass = allowedClasses[0];
    }
    classBtns.forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.class === this.selectedClass);
    });

    // 4. Filter Modern-Only Spawn Buttons (B2_LANE, WRIGHT_CAVE) & Update Objective Tooltips
    const flagTitles =
      era === 'medieval'
        ? {
            A: 'Objective A — West Keep',
            B: 'Objective B — Trebuchet Ridge',
            C: 'Objective C — River Citadel',
            D: 'Objective D — Watchtower',
            E: 'Objective E — East Fortress'
          }
        : era === 'jurassic'
        ? {
            A: 'Objective A — Raptor Paddock',
            B: 'Objective B — Skeleton Canyon',
            C: 'Objective C — Lagoon Crossing',
            D: 'Objective D — Volcanic Ridge',
            E: 'Objective E — T-Rex Nest'
          }
        : {
            A: 'Objective A — West Town',
            B: 'Objective B — Containers',
            C: 'Objective C — Downtown',
            D: 'Objective D — Radar Hill',
            E: 'Objective E — Industrial'
          };

    document.querySelectorAll('.spawn-btn').forEach((btn) => {
      const sp = btn.dataset.spawn;
      if (sp === 'B2_LANE' || sp === 'WRIGHT_CAVE') {
        const showModernSpawns = era === 'modern';
        btn.classList.toggle('hidden', !showModernSpawns);
        btn.style.display = showModernSpawns ? '' : 'none';
        if (!showModernSpawns && this.selectedSpawn === sp) {
          this.selectedSpawn = 'BASE';
        }
      } else if (flagTitles[sp]) {
        btn.textContent = `Obj ${sp}`;
        btn.title = flagTitles[sp];
      }
    });

    this.updateCommandOrderHud?.(era);
    this.renderDeployLoadoutCards?.();
    this.renderDeployB2CustomizerBar?.();
    this.updateDeployClassTraitsCard?.();
    this.syncAdminControlsUI?.();
    this.drawDeployMap?.(true);
  },

  /**
   * Renders the Call of Duty Create-a-Class Primary & Secondary Weapon Cards
   * directly inside `#deploy-cod-loadout` on the Deploy Screen, including:
   * - 1-click inline CoD Weapon Category Picker (`Assault Rifles`, `SMGs`, `Shotguns`, `LMGs`, `Marksman`, `Snipers` / `Handguns`)
   * - Inline 12G Shotgun Shell Pills (`00 Buck`, `Flechette`, `AP-20`, `FRAG-12`) when a Shotgun is equipped
   * - Direct `[🔧]` button to jump straight to Gunsmith attachments for that weapon
   */
  renderDeployLoadoutCards() {
    if (typeof document === 'undefined') return;
    const box = document.getElementById('deploy-cod-loadout');
    if (!box || !this.player) return;

    const era = (this.world && this.world.era) || 'modern';
    if (era === 'jurassic' && this.selectedTeam === 'RU') {
      box.innerHTML = '';
      return;
    }

    const role = this.selectedClass || 'engineer';
    const isPrimitive = era === 'medieval' || era === 'jurassic';
    const baseLoadout = CLASS_LOADOUTS[role] || CLASS_LOADOUTS.engineer;
    const primaryId = this.player.getSelectedWeaponIdForClass
      ? this.player.getSelectedWeaponIdForClass(role, 'primary')
      : baseLoadout[0];
    const secondaryId = this.player.getSelectedWeaponIdForClass
      ? this.player.getSelectedWeaponIdForClass(role, 'secondary')
      : baseLoadout[1];

    const basePrim = WEAPON_DEFS[primaryId] || WEAPON_DEFS[baseLoadout[0]] || WEAPON_DEFS.m4a1;
    const baseSec = WEAPON_DEFS[secondaryId] || WEAPON_DEFS[baseLoadout[1]] || WEAPON_DEFS.mp443;
    const custPrim = this.player.buildCustomizedWeaponDef
      ? this.player.buildCustomizedWeaponDef(basePrim, true, basePrim.id)
      : basePrim;
    const custSec = this.player.buildCustomizedWeaponDef
      ? this.player.buildCustomizedWeaponDef(baseSec, false, baseSec.id)
      : baseSec;

    const primAtts = this.player.getWeaponAttachmentMap
      ? this.player.getWeaponAttachmentMap(basePrim.id)
      : {};
    const secAtts = this.player.getWeaponAttachmentMap
      ? this.player.getWeaponAttachmentMap(baseSec.id)
      : {};

    const primCatId = getWeaponCategory(basePrim);
    const primCatObj =
      PRIMARY_WEAPON_CATEGORIES.find((c) => c.id === primCatId) || PRIMARY_WEAPON_CATEGORIES[0];
    const openSlot = this._deployPickerSlot || null; // 'primary' | 'secondary' | null

    const isShotgunEquipped = Boolean(
      !isPrimitive && (basePrim.isShotgun || primCatId === 'shotgun')
    );
    const activeShellId = custPrim.activeShellId || this.player.activeShotgunShellId || 'buckshot_00';

    const shellBarHtml = isShotgunEquipped
      ? `<div class="dep-shell-bar">
          <span style="font-size:8.5px;font-weight:900;color:#f39c12;margin-right:2px;">12G SHELL [B]:</span>
          ${SHOTGUN_SHELL_TYPES.map(
            (sh) =>
              `<button type="button" class="dep-shell-pill ${
                activeShellId === sh.id ? 'active' : ''
              }" data-shell-id="${sh.id}" title="${sh.name}: ${sh.desc}">${sh.badge}</button>`
          ).join('')}
        </div>`
      : '';

    let pickerHtml = '';
    if (openSlot && !isPrimitive) {
      const isSecSlot = openSlot === 'secondary';
      const cats = isSecSlot ? SECONDARY_WEAPON_CATEGORIES : PRIMARY_WEAPON_CATEGORIES;
      if (!this._deployPickerCat || !cats.some((c) => c.id === this._deployPickerCat)) {
        this._deployPickerCat = isSecSlot ? 'pistol' : primCatId;
      }
      const activeCat = this._deployPickerCat;
      const ownedSet = this.player.ownedWeapons || new Set();
      const totalFunds = (this.player.warehouseCash || 0) + (this.player.matchCash || 0);

      const candidateGuns = Object.values(WEAPON_DEFS).filter((w) => {
        if (w.type !== 'gun' || w.isPrimitiveOnly || w.isDinoWeapon) return false;
        if (isSecSlot) return w.slot === 'secondary';
        return w.slot !== 'secondary' && getWeaponCategory(w) === activeCat;
      });

      const catTabsHtml = cats
        .map(
          (c) =>
            `<button type="button" class="dep-cat-tab ${
              activeCat === c.id ? 'active' : ''
            }" data-pick-cat="${c.id}">${c.icon} ${c.short}</button>`
        )
        .join('');

      const gunCardsHtml = candidateGuns
        .map((w) => {
          const eqId = isSecSlot ? baseSec.id : basePrim.id;
          const isEq = w.id === eqId;
          const price = w.warehousePrice || 0;
          const isOwn = ownedSet.has(w.id) || price === 0;
          const canBuy = totalFunds >= price;
          const badgeTxt = isEq ? '✓ EQUIPPED' : isOwn ? 'OWNED' : `$${price.toLocaleString()}`;
          const badgeCol = isEq ? '#2ecc71' : isOwn ? '#74b9ff' : canBuy ? '#f1c40f' : '#ff7675';
          const dmgStr = w.pellets > 1 ? `${w.damage}×${w.pellets}` : `${w.damage}`;
          return `
            <button type="button" class="dep-pick-gun-btn ${isEq ? 'equipped' : ''}" data-pick-slot="${openSlot}" data-pick-wep="${w.id}" title="${w.name} (${w.caliber})">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:3px;">
                <span style="font-size:9.5px;font-weight:900;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${w.shortName || w.name}</span>
                <span style="font-size:8px;font-weight:900;color:${badgeCol};flex-shrink:0;">${badgeTxt}</span>
              </div>
              <div style="height:26px;display:flex;align-items:center;justify-content:center;">
                ${buildWeaponSvg(w.id, {}, { height: 24 })}
              </div>
              <div style="font-size:8px;color:#94a3b8;font-weight:700;">DMG ${dmgStr} &bull; ${w.rpm} RPM</div>
            </button>
          `;
        })
        .join('');

      pickerHtml = `
        <div class="dep-picker-drawer" id="deploy-weapon-picker-drawer">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:4px;">
            <span style="font-size:9.5px;font-weight:900;color:#f1c40f;">
              ${isSecSlot ? 'CHOOSE SECONDARY SIDEARM' : 'CHOOSE PRIMARY WEAPON (ALL CLASSES)'}
            </span>
            <button type="button" id="dep-close-picker-btn" style="background:transparent;border:none;color:#94a3b8;font-size:11px;font-weight:900;cursor:pointer;">✕</button>
          </div>
          <div class="dep-cat-tabs">${catTabsHtml}</div>
          <div class="dep-picker-grid">${gunCardsHtml}</div>
        </div>
      `;
    }

    const primDmgLbl =
      custPrim.pellets > 1 ? `${custPrim.damage}×${custPrim.pellets}` : `${custPrim.damage}`;

    box.innerHTML = `
      <div class="dep-wep-row">
        <div class="dep-wep-card primary ${openSlot === 'primary' ? 'picker-open' : ''}">
          <div class="dep-wep-top">
            <span class="dep-slot-lbl">[1] PRIMARY</span>
            <span class="dep-cat-badge">${isPrimitive ? 'MELEE / BOW' : primCatObj.short.toUpperCase()}</span>
          </div>
          <div class="dep-wep-mid">
            <div style="min-width:0;flex:1;">
              <div class="dep-wep-name">${custPrim.shortName || custPrim.name}</div>
              <div class="dep-wep-sub">DMG ${primDmgLbl} &bull; ${custPrim.clipSize}R</div>
            </div>
            <div style="width:92px;flex-shrink:0;display:flex;justify-content:center;">
              ${buildWeaponSvg(basePrim.id, primAtts, { height: 32 })}
            </div>
          </div>
          ${
            !isPrimitive
              ? `<div class="dep-wep-actions">
                  <button type="button" class="dep-swap-btn" data-open-slot="primary">${
                    openSlot === 'primary' ? '▴ Close' : '⇄ Swap Primary ▾'
                  }</button>
                  <button type="button" class="dep-mods-btn" data-mod-slot="primary" title="Customize Optics &amp; Attachments">🔧</button>
                </div>`
              : ''
          }
        </div>

        <div class="dep-wep-card secondary ${openSlot === 'secondary' ? 'picker-open' : ''}">
          <div class="dep-wep-top">
            <span class="dep-slot-lbl">[2] SECONDARY</span>
            <span class="dep-cat-badge" style="color:#74b9ff;border-color:rgba(52,152,219,0.5);background:rgba(52,152,219,0.16);">${
              isPrimitive ? 'BACKUP' : 'PISTOL'
            }</span>
          </div>
          <div class="dep-wep-mid">
            <div style="min-width:0;flex:1;">
              <div class="dep-wep-name">${custSec.shortName || custSec.name}</div>
              <div class="dep-wep-sub">DMG ${custSec.damage} &bull; ${custSec.clipSize}R</div>
            </div>
            <div style="width:68px;flex-shrink:0;display:flex;justify-content:center;">
              ${buildWeaponSvg(baseSec.id, secAtts, { height: 28 })}
            </div>
          </div>
          ${
            !isPrimitive
              ? `<div class="dep-wep-actions">
                  <button type="button" class="dep-swap-btn" data-open-slot="secondary">${
                    openSlot === 'secondary' ? '▴ Close' : '⇄ Swap'
                  }</button>
                  <button type="button" class="dep-mods-btn" data-mod-slot="secondary" title="Customize Sidearm">🔧</button>
                </div>`
              : ''
          }
        </div>
      </div>
      ${shellBarHtml}
      ${pickerHtml}
    `;

    box.querySelectorAll('.dep-swap-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const s = btn.dataset.openSlot;
        if (this._deployPickerSlot === s) {
          this._deployPickerSlot = null;
        } else {
          this._deployPickerSlot = s;
          this._deployPickerCat = s === 'secondary' ? 'pistol' : primCatId;
        }
        this.renderDeployLoadoutCards();
      });
    });

    box.querySelector('#dep-close-picker-btn')?.addEventListener('click', () => {
      this._deployPickerSlot = null;
      this.renderDeployLoadoutCards();
    });

    box.querySelectorAll('.dep-cat-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        this._deployPickerCat = btn.dataset.pickCat;
        this.renderDeployLoadoutCards();
      });
    });

    box.querySelectorAll('.dep-pick-gun-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const slot = btn.dataset.pickSlot || 'primary';
        const wepId = btn.dataset.pickWep;
        const res = this.player.buyOrSelectWeapon?.(role, slot, wepId);
        if (res && res.ok) {
          this._deployPickerSlot = null;
          this.updateCashAndGunsmithHud?.();
          this.renderDeployLoadoutCards();
        } else if (res && res.reason === 'INSUFFICIENT_FUNDS') {
          sound.playEmptyClick?.();
          this.addXpNotification?.(
            0,
            `⚠️ Need $${(res.shortBy || res.weapon?.warehousePrice || 0).toLocaleString()} more to unlock ${res.weapon?.shortName || wepId}!`
          );
        }
      });
    });

    box.querySelectorAll('.dep-mods-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this._gunsmithRole = role;
        this._gunsmithWeaponSlot = btn.dataset.modSlot || 'primary';
        this._gunsmithActiveTab = 'attachments';
        this.toggleGunsmithModal?.(true);
      });
    });

    box.querySelectorAll('.dep-shell-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        const shId = btn.dataset.shellId;
        if (shId && typeof this.player.cycleShotgunShellType === 'function') {
          this.player.cycleShotgunShellType(shId);
          this.renderDeployLoadoutCards();
        }
      });
    });

    this.renderDeployOperatorCustomizer?.();
  },

  /**
   * Renders the collapsible 3D Operator, Class Variation, Special Character & Accessories Customizer
   * (Hats, Capes & Face Gear) right below the Deploy Loadout cards, with a live spinning 3D preview!
   */
  renderDeployOperatorCustomizer() {
    if (typeof document === 'undefined' || !this.player) return;
    const anchor = document.getElementById('deploy-cod-loadout');
    if (!anchor || !anchor.parentNode) return;

    let wrap = document.getElementById('deploy-operator-customizer');
    if (!wrap) {
      wrap = document.createElement('div');
      wrap.id = 'deploy-operator-customizer';
      wrap.style.cssText =
        'margin-top:6px;background:rgba(13,20,30,0.88);border:1px solid rgba(52,152,219,0.34);border-radius:8px;padding:6px 8px;';
      anchor.parentNode.insertBefore(wrap, anchor.nextSibling);
    }

    const era = (this.world && this.world.era) || 'modern';
    const team = this.selectedTeam || 'US';
    if (era === 'jurassic' && team === 'RU') {
      wrap.style.display = 'none';
      this._stopOperatorPreviewLoop?.();
      return;
    }
    wrap.style.display = 'block';

    const roleKey = String(this.selectedClass || 'engineer').toUpperCase();
    const app =
      typeof this.player.getSoldierAppearance === 'function'
        ? this.player.getSoldierAppearance()
        : sanitizeSoldierAppearance(this.player.soldierAppearance);
    const variations = getClassVariationsForRole(roleKey);
    const curVar = variations[app.variant % variations.length] || variations[0];
    const curChar = SPECIAL_CHARACTERS.find((c) => c.id === app.character) || SPECIAL_CHARACTERS[0];
    const curHat = SOLDIER_HATS.find((h) => h.id === app.hat) || SOLDIER_HATS[0];
    const curCape = SOLDIER_CAPES.find((c) => c.id === app.cape) || SOLDIER_CAPES[0];
    const curFace = SOLDIER_FACE_GEAR.find((f) => f.id === app.face) || SOLDIER_FACE_GEAR[0];
    const isOpen = Boolean(this._operatorCustomizerOpen);

    const pillStyle = (active) =>
      `padding:3px 7px;border-radius:5px;font-size:10px;font-weight:800;cursor:pointer;border:1px solid ${
        active ? '#f1c40f' : 'rgba(148,163,184,0.28)'
      };background:${
        active ? 'rgba(241,196,15,0.22)' : 'rgba(15,23,42,0.75)'
      };color:${active ? '#fff5cc' : '#cbd5e1'};white-space:nowrap;`;

    const summaryText =
      curChar.id !== 'none'
        ? `${curChar.icon} ${curChar.name}`
        : `${curVar.name}`;
    const accBadges = [
      curHat.id !== 'default' ? `${curHat.icon} ${curHat.name}` : null,
      curCape.id !== 'default' ? `${curCape.icon} ${curCape.name}` : null,
      curFace.id !== 'default' ? `${curFace.icon} ${curFace.name}` : null
    ]
      .filter(Boolean)
      .join(' • ');

    wrap.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;">
        <button type="button" id="dep-op-toggle-btn" style="background:none;border:none;color:#74b9ff;font-size:11px;font-weight:900;letter-spacing:0.6px;cursor:pointer;padding:2px 0;text-align:left;flex:1;">
          🎭 OPERATOR & ACCESSORIES: <span style="color:#f8fafc;">${escHtml(summaryText)}</span>${
      accBadges ? ` <span style="color:#f1c40f;font-size:10px;">(${escHtml(accBadges)})</span>` : ''
    } ${isOpen ? '▴' : '▾'}
        </button>
        ${
          isOpen
            ? `<div style="display:flex;gap:4px;">
                <button type="button" id="dep-op-rand-btn" style="${pillStyle(false)}">🎲 Random</button>
                <button type="button" id="dep-op-reset-btn" style="${pillStyle(false)}">↺ Reset</button>
              </div>`
            : ''
        }
      </div>
      ${
        isOpen
          ? `<div style="display:flex;gap:8px;margin-top:7px;align-items:flex-start;flex-wrap:wrap;">
              <div style="flex:0 0 138px;display:flex;flex-direction:column;align-items:center;background:radial-gradient(circle at 50% 38%, rgba(41,128,185,0.28), rgba(10,15,24,0.92));border:1px solid rgba(116,185,255,0.28);border-radius:7px;padding:4px;">
                <canvas id="dep-op-preview-canvas" width="130" height="168" style="width:130px;height:168px;display:block;border-radius:4px;"></canvas>
                <div style="font-size:9px;color:#94a3b8;font-weight:700;margin-top:2px;">3D LIVE PREVIEW</div>
              </div>
              <div style="flex:1;min-width:210px;display:flex;flex-direction:column;gap:6px;">
                <div>
                  <div style="font-size:9px;font-weight:900;color:#94a3b8;letter-spacing:0.6px;margin-bottom:3px;">CLASS VARIATION (${escHtml(roleKey)})</div>
                  <div style="display:flex;gap:4px;flex-wrap:wrap;">
                    ${variations
                      .map(
                        (v) =>
                          `<button type="button" class="dep-op-pill" data-op-key="variant" data-op-val="${v.id}" title="${escHtml(
                            v.desc
                          )}" style="${pillStyle(app.variant % variations.length === v.id)}">${escHtml(
                            v.name
                          )}</button>`
                      )
                      .join('')}
                  </div>
                </div>
                <div>
                  <div style="font-size:9px;font-weight:900;color:#f1c40f;letter-spacing:0.6px;margin-bottom:3px;">SPECIAL CHARACTERS</div>
                  <div style="display:flex;gap:4px;flex-wrap:wrap;">
                    ${SPECIAL_CHARACTERS.map(
                      (c) =>
                        `<button type="button" class="dep-op-pill" data-op-key="character" data-op-val="${c.id}" title="${escHtml(
                          c.desc
                        )}" style="${pillStyle(app.character === c.id)}">${c.icon} ${escHtml(
                          c.name
                        )}</button>`
                    ).join('')}
                  </div>
                </div>
                <div>
                  <div style="font-size:9px;font-weight:900;color:#74b9ff;letter-spacing:0.6px;margin-bottom:3px;">HATS & HEADGEAR</div>
                  <div style="display:flex;gap:4px;flex-wrap:wrap;">
                    ${SOLDIER_HATS.map(
                      (h) =>
                        `<button type="button" class="dep-op-pill" data-op-key="hat" data-op-val="${h.id}" style="${pillStyle(
                          app.hat === h.id
                        )}">${h.icon} ${escHtml(h.name)}</button>`
                    ).join('')}
                  </div>
                </div>
                <div>
                  <div style="font-size:9px;font-weight:900;color:#a29bfe;letter-spacing:0.6px;margin-bottom:3px;">CAPES & BACK GEAR</div>
                  <div style="display:flex;gap:4px;flex-wrap:wrap;">
                    ${SOLDIER_CAPES.map(
                      (c) =>
                        `<button type="button" class="dep-op-pill" data-op-key="cape" data-op-val="${c.id}" style="${pillStyle(
                          app.cape === c.id
                        )}">${c.icon} ${escHtml(c.name)}</button>`
                    ).join('')}
                  </div>
                </div>
                <div>
                  <div style="font-size:9px;font-weight:900;color:#55efc4;letter-spacing:0.6px;margin-bottom:3px;">FACE & VISOR</div>
                  <div style="display:flex;gap:4px;flex-wrap:wrap;">
                    ${SOLDIER_FACE_GEAR.map(
                      (f) =>
                        `<button type="button" class="dep-op-pill" data-op-key="face" data-op-val="${f.id}" style="${pillStyle(
                          app.face === f.id
                        )}">${f.icon} ${escHtml(f.name)}</button>`
                    ).join('')}
                  </div>
                </div>
              </div>
            </div>`
          : ''
      }
    `;

    const toggleBtn = wrap.querySelector('#dep-op-toggle-btn');
    if (toggleBtn) {
      toggleBtn.addEventListener('click', () => {
        this._operatorCustomizerOpen = !this._operatorCustomizerOpen;
        if (!this._operatorCustomizerOpen) {
          this._stopOperatorPreviewLoop?.();
        }
        this.renderDeployOperatorCustomizer();
      });
    }

    const applyPatch = (patch) => {
      if (typeof this.player.setSoldierAppearance === 'function') {
        this.player.setSoldierAppearance(patch);
      } else {
        this.player.soldierAppearance = sanitizeSoldierAppearance({
          ...(this.player.soldierAppearance || {}),
          ...patch
        });
      }
      sound.playWeaponSwitch?.();
      this.network?.broadcastImmediateState?.();
      this.renderDeployOperatorCustomizer();
    };

    wrap.querySelectorAll('.dep-op-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.opKey;
        const val = key === 'variant' ? Number(btn.dataset.opVal) : btn.dataset.opVal;
        if (key === 'character') {
          applyPatch({ character: val, hat: 'default', cape: 'default', face: 'default' });
        } else {
          applyPatch({ [key]: val });
        }
      });
    });

    const randBtn = wrap.querySelector('#dep-op-rand-btn');
    if (randBtn) {
      randBtn.addEventListener('click', () => {
        const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
        applyPatch({
          variant: Math.floor(Math.random() * variations.length),
          character: pick(SPECIAL_CHARACTERS).id,
          hat: pick(SOLDIER_HATS).id,
          cape: pick(SOLDIER_CAPES).id,
          face: pick(SOLDIER_FACE_GEAR).id
        });
      });
    }

    const resetBtn = wrap.querySelector('#dep-op-reset-btn');
    if (resetBtn) {
      resetBtn.addEventListener('click', () => {
        applyPatch({ variant: 0, character: 'none', hat: 'default', cape: 'default', face: 'default' });
      });
    }

    if (isOpen) {
      this._mountOperatorPreview3D?.(team, roleKey, era, app);
    } else {
      this._stopOperatorPreviewLoop?.();
    }
  },

  _stopOperatorPreviewLoop() {
    if (this._opPreviewRaf && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this._opPreviewRaf);
    }
    this._opPreviewRaf = 0;
  },

  _mountOperatorPreview3D(team, roleKey, era, appearance) {
    if (typeof document === 'undefined' || typeof window === 'undefined') return;
    const canvas = document.getElementById('dep-op-preview-canvas');
    if (!canvas) return;

    this._stopOperatorPreviewLoop();

    try {
      if (!this._opPreviewRenderer) {
        const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        renderer.setSize(130, 168, false);
        const scene = new THREE.Scene();
        const hemi = new THREE.HemisphereLight(0xdceeff, 0x263240, 1.35);
        scene.add(hemi);
        const dir = new THREE.DirectionalLight(0xffffff, 1.35);
        dir.position.set(2.2, 3.6, 2.8);
        scene.add(dir);
        const rim = new THREE.DirectionalLight(0x74b9ff, 0.65);
        rim.position.set(-2.4, 2.0, -2.5);
        scene.add(rim);
        const cam = new THREE.PerspectiveCamera(34, 130 / 168, 0.1, 20);
        cam.position.set(0, 1.25, 3.35);
        cam.lookAt(0, 1.05, 0);
        this._opPreviewRenderer = renderer;
        this._opPreviewScene = scene;
        this._opPreviewCamera = cam;
      } else if (this._opPreviewRenderer.domElement !== canvas) {
        this._opPreviewRenderer.dispose?.();
        const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        renderer.setSize(130, 168, false);
        this._opPreviewRenderer = renderer;
      }

      const scene = this._opPreviewScene;
      if (this._opPreviewSoldier) {
        scene.remove(this._opPreviewSoldier);
        this._opPreviewSoldier = null;
      }

      const rank = this.selectedRank || 'COMMANDER';
      const soldier = createSoldierMesh(team, roleKey, rank, era, team, appearance);
      const roleLow = roleKey.toLowerCase();
      const primId = this.player?.getSelectedWeaponIdForClass
        ? this.player.getSelectedWeaponIdForClass(roleLow, 'primary')
        : null;
      if (era === 'modern' && primId) {
        updateSoldierEquippedWeapon(soldier, primId, team, { role: roleKey });
      }
      soldier.position.set(0, 0, 0);
      scene.add(soldier);
      this._opPreviewSoldier = soldier;

      let yaw = 0.35;
      const renderTick = () => {
        if (
          !this._operatorCustomizerOpen ||
          (this.deployScreenEl && this.deployScreenEl.classList.contains('hidden'))
        ) {
          this._stopOperatorPreviewLoop();
          return;
        }
        yaw += 0.015;
        if (this._opPreviewSoldier) {
          this._opPreviewSoldier.rotation.y = yaw;
        }
        this._opPreviewRenderer.render(this._opPreviewScene, this._opPreviewCamera);
        this._opPreviewRaf = requestAnimationFrame(renderTick);
      };
      renderTick();
    } catch (_) {
      // Headless / WebGL-less environments safely skip 3D preview
    }
  },

    updateDeployClassTraitsCard() {
    if (typeof document === 'undefined') return;
    const roleSummaryEl = document.getElementById('deploy-role-summary');
    if (roleSummaryEl) {
      const activeBtn = document.querySelector(`.class-btn[data-class="${this.selectedClass}"]`);
      if (activeBtn && activeBtn.dataset.trait) {
        roleSummaryEl.textContent = activeBtn.dataset.trait;
      }
    }
    const airEcoEl = document.getElementById('deploy-air-economy-bar');
    if (airEcoEl) {
      const era = (this.world && this.world.era) || 'modern';
      if (era !== 'modern') {
        airEcoEl.style.display = 'none';
      } else {
        airEcoEl.style.display = 'flex';
        const team = this.selectedTeam || 'US';
        const mCash = Math.floor(this.player?.matchCash ?? 50);
        const kills = this.vehicleManager?.getTeamKills ? this.vehicleManager.getTeamKills(team) : 0;
        const reqKills = VEHICLE_STATS.B2_UNLOCK_KILLS || 25;
        const b2Unlocked = this.vehicleManager?.isB2UnlockedForTeam
          ? this.vehicleManager.isB2UnlockedForTeam(team)
          : kills >= reqKills;
        airEcoEl.innerHTML =
          `<span style="color:#f1c40f;" title="In-Match Requisition Cash (Starts at $50 • Earned via Captures, Revives, Repairs & Kills)">⚡ MATCH: $${mCash.toLocaleString()}</span>` +
          `<span style="color:${b2Unlocked ? '#00d2d3' : '#ff9f43'};" title="B-2 Spirit Bomber costs ⚡$3,200 Match Cash + ${reqKills} Team Kills">${
            b2Unlocked ? `🦇 B-2 READY` : `🔒 B-2: ${kills}/${reqKills}K`
          }</span>`;
      }
    }

    // Render Squad-style 9-Man Kit Slot Cap Badges on Modern Combat Role Buttons
    if (typeof document !== 'undefined') {
      const era = (this.world && this.world.era) || 'modern';
      const doctrineOn = this.player?.squadDoctrineEnabled !== false;
      document.querySelectorAll('.class-btn[data-class]').forEach((btn) => {
        const cls = btn.dataset.class;
        const titleEl = btn.querySelector('.class-title');
        if (!titleEl) return;
        let badgeEl = titleEl.querySelector('.squad-kit-cap-pill');
        if (era !== 'modern' || !SQUAD_KIT_CAPS?.BADGE_LABELS?.[cls]) {
          if (badgeEl) badgeEl.style.display = 'none';
          return;
        }
        if (!badgeEl) {
          badgeEl = document.createElement('span');
          badgeEl.className = 'squad-kit-cap-pill';
          badgeEl.style.cssText =
            'float:right;font-size:9px;font-weight:900;padding:1px 6px;border-radius:3px;letter-spacing:0.6px;';
          titleEl.appendChild(badgeEl);
        }
        badgeEl.style.display = 'inline-block';
        const curSqDef = SQUAD_DEFS.find((s) => s.id === this.selectedSquad);
        const sqTypeKey = curSqDef?.squadType || 'INFANTRY';
        const sqTypeSpec = SQUAD_KIT_CAPS?.SQUAD_TYPES?.[sqTypeKey];
        const capInThisSquad = sqTypeSpec?.roleCaps?.[cls];
        const isUnlimited = cls === 'assault' && sqTypeKey === 'INFANTRY';
        const isRestrictedInSquad = doctrineOn && typeof capInThisSquad === 'number' && capInThisSquad === 0;
        badgeEl.textContent = !doctrineOn
          ? 'DOCTRINE OFF'
          : isRestrictedInSquad
          ? `SWITCH SQUAD (${cls === 'pilot' ? 'AIR' : cls === 'armor' ? 'ARMOR' : 'INF'})`
          : typeof capInThisSquad === 'number' && capInThisSquad < (sqTypeSpec?.maxSize || 9)
          ? `MAX ${capInThisSquad} / ${sqTypeSpec?.shortTag || 'SQD'}`
          : SQUAD_KIT_CAPS.BADGE_LABELS[cls];
        badgeEl.style.background = isRestrictedInSquad
          ? 'rgba(231, 76, 60, 0.22)'
          : isUnlimited
          ? 'rgba(46, 204, 113, 0.2)'
          : 'rgba(241, 196, 15, 0.18)';
        badgeEl.style.border = isRestrictedInSquad
          ? '1px solid rgba(231, 76, 60, 0.6)'
          : isUnlimited
          ? '1px solid rgba(46, 204, 113, 0.55)'
          : '1px solid rgba(241, 196, 15, 0.55)';
        badgeEl.style.color = isRestrictedInSquad ? '#ff7675' : isUnlimited ? '#7bed9f' : '#ffeaa7';
      });
    }
  },

  triggerDeploy() {
    this.closeMainMenu();
    if (this._lastDeployTime && performance.now() - this._lastDeployTime < 250) {
      return;
    }
    // Block deploy while respawn timer is active
    if (this.player.respawnTimer > 0) {
      return;
    }
    this._lastDeployTime = performance.now();
    const activeClassBtn = document.querySelector('.class-btn.active');
    if (activeClassBtn && activeClassBtn.dataset.class) {
      this.selectedClass = activeClassBtn.dataset.class;
    }
    const activeTeamBtn = document.querySelector('.team-btn.active');
    if (activeTeamBtn && activeTeamBtn.dataset.team) {
      this.selectedTeam = activeTeamBtn.dataset.team;
      this.selectedSubFaction = activeTeamBtn.dataset.subfaction || this.selectedTeam;
    }
    const eraNow = (this.world && this.world.era) || 'modern';
    const isJurassicRussianCoalition =
      eraNow === 'jurassic' && this.selectedTeam === 'US' && this.selectedSubFaction === 'RU';
    const isJurassicDino = eraNow === 'jurassic' && this.selectedTeam === 'RU';
    const activeRankBtn = document.querySelector('.rank-btn.active');
    if (activeRankBtn && activeRankBtn.dataset.rank) {
      this.selectedRank = activeRankBtn.dataset.rank;
    }
    const activeSquadBtn = document.querySelector('.squad-btn.active');
    if (activeSquadBtn && activeSquadBtn.dataset.squad) {
      this.selectedSquad = activeSquadBtn.dataset.squad;
    }
    const activeSpawnBtn = document.querySelector('.spawn-btn.active');
    if (activeSpawnBtn && activeSpawnBtn.dataset.spawn) {
      this.selectedSpawn = activeSpawnBtn.dataset.spawn;
    }
    if (this.onBeforeDeploy) {
      this.onBeforeDeploy();
    }
    this.botManager?.rebalanceAiSquadForPlayerRole?.({
      team: this.selectedTeam,
      squad: this.selectedSquad,
      role: this.selectedClass,
      squadDoctrineEnabled: this.player?.squadDoctrineEnabled
    });
    let spawnVec = isJurassicDino
      ? this.world.spawns.US_BASE.clone().set(0, 0, -330)
      : isJurassicRussianCoalition || this.selectedTeam === 'RU'
      ? this.world.spawns.RU_BASE.clone()
      : this.world.spawns.US_BASE.clone();
    let spawnSource = isJurassicDino
      ? 'NORTH_VOLCANIC_CALDERA'
      : isJurassicRussianCoalition
      ? 'RU_COALITION_EAST_BASE'
      : 'MAIN_BASE';

    if (this.selectedSpawn === 'FRIEND') {
      const peers = Array.from(this.network.remotePlayers.values());
      const sameTeamPeer = peers.find((p) => !p.dead && p.team === this.selectedTeam) || peers[0];
      if (sameTeamPeer) {
        spawnVec.set(sameTeamPeer.pos.x + 2.4, 0, sameTeamPeer.pos.z + 2.4);
        spawnSource = `COOP_PLAYER_${sameTeamPeer.name}`;
      }
    } else if (this.selectedSpawn === 'SQUAD') {
      const friendlies = this.botManager.bots.filter(
        (b) => !b.dead && b.team === this.selectedTeam && b.squad === this.selectedSquad
      );
      if (friendlies.length > 0) {
        const mate = friendlies[Math.floor(Math.random() * friendlies.length)];
        spawnVec.copy(mate.pos).addScalar(2.2);
        spawnSource = mate.lastSpawnSource || 'MAIN_BASE';
      }
    } else if (this.selectedSpawn === 'RALLY') {
      // Rally Point spawn (Squad Leader deployed beacon)
      if (this.player.rallyPoint && this.player.rallyPoint.timer > 0) {
        const offsetAngle = Math.random() * Math.PI * 2;
        const dist = 2 + Math.random() * 3;
        spawnVec.set(
          this.player.rallyPoint.pos.x + Math.cos(offsetAngle) * dist,
          0,
          this.player.rallyPoint.pos.z + Math.sin(offsetAngle) * dist
        );
        spawnSource = 'RALLY_POINT';
      }
    } else if (this.selectedSpawn === 'BEACON') {
      // Recon Insertion Beacon spawn (consumes 1 of 2 charges)
      if (this.player.insertionBeacon && this.player.insertionBeacon.spawnsLeft > 0) {
        const offsetAngle = Math.random() * Math.PI * 2;
        const dist = 1.5 + Math.random() * 2;
        spawnVec.set(
          this.player.insertionBeacon.pos.x + Math.cos(offsetAngle) * dist,
          0,
          this.player.insertionBeacon.pos.z + Math.sin(offsetAngle) * dist
        );
        this.player.insertionBeacon.spawnsLeft--;
        if (this.player.insertionBeacon.spawnsLeft <= 0) {
          if (this.player.insertionBeacon.mesh) {
            this.player.scene.remove(this.player.insertionBeacon.mesh);
          }
          this.player.insertionBeacon = null;
          this.player.beaconDeployableFSM?.send(DEPLOYABLE_EVENTS.DEPLETE_SPAWNS);
          if ((this.player.beaconCooldown || 0) <= 0) {
            this.player.beaconDeployableFSM?.send(DEPLOYABLE_EVENTS.COOLDOWN_DONE);
          }
        }
        syncSquadDeployablesFSM(this.player);
        spawnSource = 'INSERTION_BEACON';
      }
    } else if (this.selectedSpawn === 'B2_LANE') {
      // Dedicated Northrop B-2A Spirit Stealth Bomber HQ Runway Lane 2 (US: [-925, -92], RU: [925, 92])
      // Requires 25 Faction Kills to unlock & Pilot class to fly!
      const b2Unlocked = this.vehicleManager?.isB2UnlockedForTeam
        ? this.vehicleManager.isB2UnlockedForTeam(this.selectedTeam)
        : false;
      const curKills = this.vehicleManager?.getTeamKills
        ? this.vehicleManager.getTeamKills(this.selectedTeam)
        : 0;
      if (eraNow === 'modern' && this.selectedClass !== 'pilot' && this.player?.squadDoctrineEnabled === false) {
        this.selectedClass = 'pilot';
        document.querySelectorAll('.class-btn').forEach((b) => {
          b.classList.toggle('active', b.dataset.class === 'pilot');
        });
      } else if (eraNow === 'modern' && this.selectedClass !== 'pilot') {
        setTimeout(() => {
          this.addXpNotification?.(
            0,
            '🔒 B-2 SPIRIT REQUIRES [COMBAT PILOT] LICENSE — PRESS [L] AT HQ HANGAR TO SWITCH TO PILOT OR TOGGLE DOCTRINE OFF!'
          );
        }, 420);
      }
      if (!b2Unlocked) {
        const isRu = this.selectedTeam === 'RU';
        spawnVec.set(isRu ? 2792 : -2792, 0, isRu ? 60 : -60);
        spawnSource = 'MAIN_BASE';
        setTimeout(() => {
          this.addXpNotification?.(
            0,
            `🔒 B-2 SPIRIT REQUIRES 25 FACTION KILLS (${curKills}/25) — DEPLOYED AS [PILOT] AT STRATEGIC REAR AIRBASE!`
          );
        }, 350);
      } else {
        const isRu = this.selectedTeam === 'RU';
        spawnVec.set(isRu ? 2828 : -2828, 0, isRu ? 124 : -124);
        spawnSource = 'HQ_B2_SPIRIT_LANE';
      }
    } else if (this.selectedSpawn === 'WRIGHT_CAVE') {
      // Secret Cliffside Rock Cave at the Very Back of the HQ Base (US: [-1594, -34], RU: [1594, 34])
      const isRu = this.selectedTeam === 'RU';
      spawnVec.set(isRu ? 1594 : -1594, 0, isRu ? 32 : -32);
      spawnSource = 'SECRET_HQ_WRIGHT_CAVE';
    } else if (
      this.selectedSpawn === 'BASE' &&
      eraNow === 'modern' &&
      this.selectedClass === 'pilot' &&
      !isJurassicDino
    ) {
      const isRu = this.selectedTeam === 'RU';
      spawnVec.set(isRu ? 2760 : -2760, 0, isRu ? 124 : -124);
      spawnSource = 'STRATEGIC_REAR_AIRBASE';
    } else if (this.selectedSpawn !== 'BASE') {
      let flag = this.world.flags.find(
        (f) => f.id === this.selectedSpawn && f.owner === this.selectedTeam
      );
      if (!flag) {
        flag =
          this.world.flags.find((f) => f.owner === this.selectedTeam && !f.contested) ||
          this.world.flags.find((f) => f.owner === this.selectedTeam) ||
          null;
      }
      if (flag) {
        const teamDirX = this.selectedTeam === 'US' ? -1 : 1;
        if (flag.id === 'C') {
          // Objective C sits beside the central river (x = -2, z = 12); spawn on the dry bank at C
          spawnVec.set(
            flag.pos.x + teamDirX * (21 + Math.random() * 5),
            0,
            flag.pos.z + (Math.random() - 0.5) * 12
          );
        } else if (flag.contested) {
          spawnVec.set(
            flag.pos.x + teamDirX * (16 + Math.random() * 6),
            0,
            flag.pos.z + (Math.random() - 0.5) * 12
          );
        } else {
          const offsetAngle = Math.random() * Math.PI * 2;
          const dist = 7 + Math.random() * 8;
          spawnVec.set(
            flag.pos.x + Math.cos(offsetAngle) * dist,
            0,
            flag.pos.z + Math.sin(offsetAngle) * dist
          );
        }
        spawnSource = `FORWARD_FLAG_${flag.id}`;
      } else {
        const baseOriginX = this.selectedTeam === 'US'
          ? (this.world?.spawns?.US_BASE?.x ?? -1520) + 28
          : (this.world?.spawns?.RU_BASE?.x ?? 1520) - 28;
        spawnVec.set(
          baseOriginX + (Math.random() - 0.5) * 10,
          0,
          (Math.random() - 0.5) * 16
        );
        spawnSource = 'MAIN_BASE';
      }
    } else {
      const mainContested = Boolean(
        this.botManager.baseState &&
          this.botManager.baseState[this.selectedTeam] &&
          this.botManager.baseState[this.selectedTeam].contested
      );
      const fallbackFlag = mainContested
        ? this.world.flags.find((f) => f.owner === this.selectedTeam && !f.contested)
        : null;
      if (fallbackFlag) {
        spawnVec.set(fallbackFlag.pos.x + 8, 0, fallbackFlag.pos.z + 8);
        spawnSource = `FORWARD_FLAG_${fallbackFlag.id}`;
      } else if (isJurassicDino) {
        spawnVec.set((Math.random() - 0.5) * 18, 0, -330 + (Math.random() - 0.5) * 18);
        spawnSource = 'NORTH_VOLCANIC_CALDERA';
      } else {
        const isRuSide = isJurassicRussianCoalition || this.selectedTeam === 'RU';
        const baseX = isRuSide
          ? (this.world?.spawns?.RU_BASE?.x ?? 1520) - 28
          : (this.world?.spawns?.US_BASE?.x ?? -1520) + 28;
        if (eraNow === 'modern' && this.selectedClass === 'pilot') {
          // Spawn Combat Pilots right at the HQ Airfield Flight-Line Gate facing the 4-bay Aircraft Apron!
          spawnVec.set(
            (isRuSide ? 1495 : -1495) + (Math.random() - 0.5) * 6,
            0,
            isRuSide ? 62 : -62
          );
        } else {
          spawnVec.set(
            baseX + (Math.random() - 0.5) * 6,
            0,
            (Math.random() - 0.5) * 10
          );
        }
        spawnSource = isJurassicRussianCoalition ? 'RU_COALITION_EAST_BASE' : 'MAIN_BASE';
      }
    }
    spawnVec.y = this.world.getGroundHeightAt(spawnVec.x, spawnVec.z);

    const sqDef = SQUAD_DEFS.find((s) => s.id === this.selectedSquad) || SQUAD_DEFS[0];
    this.player.squad = sqDef.id;
    this.player.squadShort = sqDef.short;
    this.player.subFaction = this.selectedSubFaction || this.selectedTeam;
    this.player.commandRank = this.selectedRank || 'MEMBER';
    this.player.commandScope = this.player.commandRank === 'COMMANDER' ? 'ALL' : 'SQUAD';
    this.setCommandScope(this.player.commandScope);
    if (!this.network || !this.network.isMultiplayer()) {
      this.botManager?.syncPlayerTeamSlot?.(this.selectedTeam);
    }
    // If redeploying mid-life from non-destructive Class Menu ([Shift+M]), cleanly release current vehicle before respawning
    if (this.player && !this.player.dead && this.player.activeVehicle) {
      if (typeof this.player.clearActiveVehicleOnReset === 'function') {
        this.player.clearActiveVehicleOnReset('redeploy-menu');
      } else {
        if (this.player.activeVehicle.driver === this.player) {
          this.player.activeVehicle.driver = null;
        }
        this.player.activeVehicle = null;
      }
    }
    this.player.deploy(this.selectedTeam, this.selectedClass, spawnVec);
    this.player._hasDeployedInRound = true;
    this.network?.broadcastImmediateState?.();

    // Fulfill 1-Click Deploy Vehicle Selection:
    // - If spawning at MAIN BASE and an unclaimed HQ Pool vehicle of that type is parked there -> $0 FREE!
    // - Otherwise (frontline FOB/Squad spawn or all HQ hulls taken/on cooldown) -> Paid ⚡ Match Cash Drop/Sortie!
    const reqVehKey = eraNow === 'modern' ? this.selectedDeployVehicle || 'foot' : 'foot';
    const spawnedAtMainBase = !this.selectedSpawn || this.selectedSpawn === 'BASE';
    this.selectedDeployVehicle = 'foot';
    this._deployVehDrawerOpen = false;
    if (reqVehKey !== 'foot' && this.vehicleManager) {
      const freeHqVeh = spawnedAtMainBase
        ? this.vehicleManager.claimBaseVehicleForPlayerDeploy
          ? this.vehicleManager.claimBaseVehicleForPlayerDeploy(
              this.player,
              this.selectedTeam,
              reqVehKey
            )
          : this.vehicleManager.findAvailableBaseVehicle?.(this.selectedTeam, reqVehKey)
        : null;
      if (freeHqVeh) {
        this.player.pos.copy(freeHqVeh.pos);
        this.player.enterVehicle?.(freeHqVeh, true);
      } else if (
        reqVehKey === 'wright_flyer' ||
        reqVehKey === 'heli_transport' ||
        reqVehKey === 'heli_attack' ||
        reqVehKey === 'cas' ||
        reqVehKey === 'fighter' ||
        reqVehKey === 'gunship' ||
        reqVehKey === 'b2_spirit'
      ) {
        this.player.launchAircraftSortie?.(reqVehKey, true);
      } else if (reqVehKey === 'bike' || reqVehKey === 'atv') {
        const res = this.vehicleManager.requestPlayerLightBike?.(this.player, reqVehKey);
        if (res && res.ok && res.vehicle) {
          this.player.enterVehicle?.(res.vehicle, true);
        }
      } else if (
        reqVehKey === 'truck_transport' ||
        reqVehKey === 'car' ||
        reqVehKey === 'apc' ||
        reqVehKey === 'aa' ||
        reqVehKey === 'tank'
      ) {
        const res = this.vehicleManager.requestPlayerArmorVehicle?.(this.player, reqVehKey);
        if (res && res.ok && res.vehicle) {
          this.player.enterVehicle?.(res.vehicle, true);
        }
      }
    }
    if (
      this.pendingDeployOrder &&
      this.pendingDeployOrder.action &&
      this.pendingDeployOrder.action !== 'AUTO'
    ) {
      this.issueHudStrategicOrder(this.pendingDeployOrder);
    } else {
      this.updateCommandOrderHud();
    }
    if (this.onPlayerRespawn) {
      this.onPlayerRespawn(this.selectedTeam, this.selectedClass, spawnSource);
    }
    this.deployScreenEl.classList.add('hidden');
    if (this.victoryScreenEl) this.victoryScreenEl.classList.add('hidden');
    if (this.scoreboardEl) this.scoreboardEl.classList.add('hidden');
    this.hudEl.classList.remove('hidden');

    const spawnPayload = {
      team: this.selectedTeam,
      squad: this.selectedSquad,
      role: this.selectedClass,
      source: spawnSource,
      x: Math.round(spawnVec.x),
      z: Math.round(spawnVec.z)
    };
    events.emit('telemetry:event', {
      type: 'PLAYER_SPAWN',
      payload: spawnPayload
    });
    if (this.telemetry && !this.telemetry._unsubscribeTelemetryEvent) {
      this.telemetry.logEvent('PLAYER_SPAWN', spawnPayload);
    }

    this.player.slots.forEach((s, idx) => {
      const el = this.el(`slot-${idx + 1}-name`);
      if (el) el.textContent = s.def.shortName;
    });

    // Squadmate / Command Net greeting over Proximity/Squad Comms upon deployment
    setTimeout(() => {
      if (this.player.dead) return;
      const mate =
        this.botManager.bots.find(
          (b) =>
            !b.dead &&
            b.team === this.player.team &&
            b.squad === this.player.squad &&
            b.isSquadLeader
        ) ||
        this.botManager.bots.find(
          (b) => !b.dead && b.team === this.player.team && b.squad === this.player.squad
        );
      if (mate) {
        const greetFaction = getFactionLabel(this.player.team, eraNow, 'short');
        const greetMsg =
          this.player.commandRank === 'COMMANDER'
            ? `Force Commander on the ground! All 6 Squads (${greetFaction} ALPHA–FALCON) standing by on Command Net — click [A]–[E] or press [K]!`
            : this.player.commandRank === 'SQUAD_LEADER'
            ? `${this.player.squad} Squad formed up on you, Squad Lead! Click [A]–[E], [K], or hold [Y] to issue squad orders!`
            : `Welcome to ${this.player.squad} Squad! Follow Squad Leader ${mate.name} or take command anytime on the HUD!`;
        this.botManager.emitBotComms(
          mate,
          this.player,
          greetMsg,
          this.player.commandRank === 'COMMANDER' ? 'COMMAND' : 'SQUAD',
          true,
          this.player.commandRank === 'COMMANDER' ? 'CMD NET' : 'SQUAD'
        );
      }
    }, 550);
  },

  canResumeActiveBattle() {
    const victoryOpen =
      this.victoryScreenEl && !this.victoryScreenEl.classList.contains('hidden');
    return Boolean(
      this.player &&
        !this.player.dead &&
        !this.player.downed &&
        this.player._hasDeployedInRound &&
        !victoryOpen
    );
  },

  openDeployScreenNonDestructive() {
    if (typeof document !== 'undefined' && document.pointerLockElement === document.body) {
      document.exitPointerLock();
    }
    const cmdModal = this.el('command-modal');
    if (cmdModal) {
      this._destroyCommandModal?.(cmdModal);
    }
    this.showDeployScreen();
  },

  resumeActiveBattle() {
    if (!this.canResumeActiveBattle()) return false;
    this.closeMainMenu();
    if (this.deployScreenEl) this.deployScreenEl.classList.add('hidden');
    if (this.victoryScreenEl) this.victoryScreenEl.classList.add('hidden');
    if (this.scoreboardEl) this.scoreboardEl.classList.add('hidden');
    if (this.hudEl) this.hudEl.classList.remove('hidden');
    if (this.player?.activeVehicle && this.vehicleOverlayEl) {
      this.vehicleOverlayEl.classList.remove('hidden');
    }
    this.syncDeployActionButtons();
    return true;
  },

  syncDeployActionButtons() {
    const inExistingRound = Boolean(this.player?._hasDeployedInRound);
    const canResume = this.canResumeActiveBattle();
    const ctaText = !inExistingRound
      ? '▶ DEPLOY TO NEW ROUND [ENTER / SPACE]'
      : canResume
      ? '🔁 RESPAWN INTO EXISTING ROUND [ENTER]'
      : '⚡ RESPAWN INTO EXISTING ROUND [ENTER / SPACE]';

    const topBtn = this.el('deploy-top-btn');
    const botBtn = this.el('deploy-btn');
    if (topBtn) {
      if (this._setText) this._setText(topBtn, ctaText);
      else topBtn.textContent = ctaText;
    }
    if (botBtn) {
      if (this._setText) this._setText(botBtn, ctaText);
      else botBtn.textContent = ctaText;
    }

    for (const rId of ['deploy-resume-btn', 'deploy-header-resume-btn']) {
      const rBtn = this.el(rId) || (typeof document !== 'undefined' ? document.getElementById(rId) : null);
      if (rBtn) {
        rBtn.classList.toggle('hidden', !canResume);
        rBtn.style.display = canResume ? 'inline-flex' : 'none';
      }
    }

    const newRoundBtn =
      this.el('deploy-new-round-btn') ||
      (typeof document !== 'undefined' ? document.getElementById('deploy-new-round-btn') : null);
    if (newRoundBtn) {
      newRoundBtn.classList.toggle('hidden', !inExistingRound);
      newRoundBtn.style.display = inExistingRound ? 'inline-flex' : 'none';
    }

    const statusPill =
      this.el('deploy-round-status-pill') ||
      (typeof document !== 'undefined' ? document.getElementById('deploy-round-status-pill') : null);
    if (statusPill) {
      if (!inExistingRound) {
        statusPill.textContent = '🟢 NEW ROUND READY';
        statusPill.style.color = '#7bed9f';
      } else {
        const rem = Math.max(0, Math.floor(this.lastMatchTime ?? 900));
        const mm = String(Math.floor(rem / 60)).padStart(2, '0');
        const ss = String(rem % 60).padStart(2, '0');
        const tUS = Math.ceil(this.lastTicketsUS ?? 800);
        const tRU = Math.ceil(this.lastTicketsRU ?? 800);
        const activeEra = (this.world && this.world.era) || 'modern';
        const usLbl = getFactionLabel('US', activeEra, 'short');
        const ruLbl = getFactionLabel('RU', activeEra, 'short');
        statusPill.textContent = `🟢 EXISTING ROUND LIVE (${mm}:${ss} • ${usLbl} ${tUS} : ${tRU} ${ruLbl})`;
        statusPill.style.color = '#f1c40f';
      }
    }
    this.syncAdminControlsUI?.();
  },

  showDeployScreen() {
    this.deployScreenEl.classList.remove('hidden');
    this.hudEl.classList.add('hidden');
    this.scopeOverlayEl.classList.add('hidden');
    this.vehicleOverlayEl.classList.add('hidden');
    if (this.downedOverlayEl) {
      this.downedOverlayEl.classList.add('hidden');
      this.downedOverlayEl.classList.remove('deathcam-active');
    }
    const dcHudEl = this.el('death-cam-hud');
    if (dcHudEl) dcHudEl.classList.add('hidden');
    const dcMarkersEl = this.el('death-cam-markers');
    if (dcMarkersEl) dcMarkersEl.classList.add('hidden');
    if (this.player) {
      this.player.deathCamPostTimer = 0;
      this.player.clearDeathCamVisuals?.();
      this.player.resetDeathCamFov?.();
    }
    this.updateDeathCamUI?.();
    if (typeof document !== 'undefined' && document.body) {
      document.body.classList.remove(
        'nvg-green-mode',
        'flir-whot-mode',
        'flir-bhot-mode',
        'flir-scope-mode'
      );
    }
    const nvgOv = this.el('nvg-overlay');
    if (nvgOv) {
      nvgOv.classList.add('hidden');
      nvgOv.classList.remove('sensor-whot', 'sensor-bhot');
    }
    const flirFs = this.el('flir-fullscreen-canvas');
    if (flirFs) flirFs.classList.add('hidden');
    this.syncDeployActionButtons();
    if (typeof this.renderDeployLoadoutCards === 'function') {
      this.renderDeployLoadoutCards();
    }
    if (typeof this.renderDeployExtractedLootBar === 'function') {
      this.renderDeployExtractedLootBar();
    }
    if (typeof this.renderDeployB2CustomizerBar === 'function') {
      this.renderDeployB2CustomizerBar();
    }
    this.drawDeployMap(true);
  },

  drawDeployMap(force = false) {
    if (this.deployScreenEl && this.deployScreenEl.classList.contains('hidden')) {
      return;
    }
    const now = performance.now();
    if (!force && this._lastDeployMapDrawAt && now - this._lastDeployMapDrawAt < 83) {
      return;
    }
    this._lastDeployMapDrawAt = now;

    this.updateDeployClassTraitsCard?.();
    // Update spawn buttons so only Main Base, Squad, and Occupied Forward Flags are selectable
    const spawnBtns = document.querySelectorAll('.spawn-btn');
    spawnBtns.forEach((btn) => {
      const sp = btn.dataset.spawn;
      if (sp === 'FRIEND') {
        const peers = Array.from(this.network.remotePlayers.values());
        const hasPeer = peers.length > 0;
        btn.classList.toggle('locked-spawn', !hasPeer);
        btn.textContent = hasPeer ? `🟢 ${peers[0].name}` : '🟢 Co-op';
        if (!hasPeer && this.selectedSpawn === 'FRIEND') {
          this.selectedSpawn = 'BASE';
          spawnBtns.forEach((b) => b.classList.toggle('active', b.dataset.spawn === 'BASE'));
        }
      } else if (sp === 'RALLY') {
        // Rally Point: available only if player has placed one
        const hasRally = Boolean(this.player.rallyPoint && this.player.rallyPoint.timer > 0);
        btn.classList.toggle('locked-spawn', !hasRally);
        btn.textContent = hasRally
          ? `🟢 Rally (${Math.ceil(this.player.rallyPoint.timer)}s)`
          : '🟢 Rally';
        if (!hasRally && this.selectedSpawn === 'RALLY') {
          this.selectedSpawn = 'BASE';
          spawnBtns.forEach((b) => b.classList.toggle('active', b.dataset.spawn === 'BASE'));
        }
      } else if (sp === 'BEACON') {
        const hasBeacon = Boolean(
          this.player.insertionBeacon && this.player.insertionBeacon.spawnsLeft > 0
        );
        btn.classList.toggle('locked-spawn', !hasBeacon);
        btn.textContent = hasBeacon
          ? `🔵 Beacon (${this.player.insertionBeacon.spawnsLeft}×)`
          : '🔵 Beacon';
        if (!hasBeacon && this.selectedSpawn === 'BEACON') {
          this.selectedSpawn = 'BASE';
          spawnBtns.forEach((b) => b.classList.toggle('active', b.dataset.spawn === 'BASE'));
        }
      } else if (sp === 'B2_LANE') {
        const kills = this.vehicleManager?.getTeamKills
          ? this.vehicleManager.getTeamKills(this.selectedTeam)
          : 0;
        const reqKills = VEHICLE_STATS.B2_UNLOCK_KILLS || 25;
        const b2Unlocked = this.vehicleManager?.isB2UnlockedForTeam
          ? this.vehicleManager.isB2UnlockedForTeam(this.selectedTeam)
          : kills >= reqKills;
        btn.classList.toggle('locked-spawn', !b2Unlocked);
        btn.textContent = b2Unlocked
          ? '🦇 B-2 Ready'
          : `🔒 B-2 (${kills}/${reqKills})`;
        if (!b2Unlocked && this.selectedSpawn === 'B2_LANE') {
          this.selectedSpawn = 'BASE';
          spawnBtns.forEach((b) => b.classList.toggle('active', b.dataset.spawn === 'BASE'));
        }
      } else if (sp === 'BASE') {
        const baseEntry = this.botManager?.baseState?.[this.selectedTeam];
        if (baseEntry) {
          syncBaseProtectionFSM(baseEntry, this.selectedTeam);
        }
        const mainContested = Boolean(baseEntry && baseEntry.contested);
        const fallbackFlag = mainContested
          ? this.world.flags.find((f) => f.owner === this.selectedTeam && !f.contested)
          : null;
        btn.classList.toggle('locked-spawn', Boolean(mainContested && fallbackFlag));
        if (mainContested && fallbackFlag && this.selectedSpawn === 'BASE') {
          this.selectedSpawn = fallbackFlag.id;
          spawnBtns.forEach((b) =>
            b.classList.toggle('active', b.dataset.spawn === fallbackFlag.id)
          );
        }
      } else if (sp !== 'BASE' && sp !== 'B2_LANE' && sp !== 'WRIGHT_CAVE' && sp !== 'SQUAD') {
        const flag = this.world.flags.find((f) => f.id === sp);
        const owned = Boolean(flag && flag.owner === this.selectedTeam);
        btn.classList.toggle('locked-spawn', !owned);
        if (!owned && this.selectedSpawn === sp) {
          this.selectedSpawn = 'BASE';
          spawnBtns.forEach((b) => b.classList.toggle('active', b.dataset.spawn === 'BASE'));
        }
      }
    });
    const ctx = this._getCachedContext2D
      ? this._getCachedContext2D(this.deployMapCanvas, 'deployMapCtx')
      : this.deployMapCtx;
    if (!ctx) return;
    const w = this.deployMapCanvas.width;
    const h = this.deployMapCanvas.height;

    ctx.fillStyle = '#1b281c';
    ctx.fillRect(0, 0, w, h);

    const toMapX = (wx) => (wx / 3480 + 0.5) * w;
    const toMapY = (wz) => (wz / 2120 + 0.5) * h;

    // North-South River
    ctx.fillStyle = '#1f536e';
    ctx.fillRect(toMapX(-24), 0, 12, h);

    // 3 Grand Bridges & Main Road Network
    ctx.fillStyle = '#2f363d';
    ctx.fillRect(0, toMapY(-8), w, 6);
    ctx.fillRect(toMapX(-28), toMapY(-406), 22, 5);
    ctx.fillRect(toMapX(-28), toMapY(394), 22, 5);

    // Base HQs (Medieval: West Keep vs East Citadel; Jurassic: Allied Human Coalition; Modern: US HQ vs RU HQ)
    const isJur = this.world && this.world.era === 'jurassic';
    const isMed = this.world && this.world.era === 'medieval';
    const usX = toMapX(this.world.spawns.US_BASE.x);
    const usY = toMapY(this.world.spawns.US_BASE.z);
    ctx.fillStyle = '#3498db';
    ctx.fillRect(usX - 8, usY - 8, 16, 16);
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 9px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(isMed ? 'WEST KEEP' : isJur ? 'USA HQ' : 'US HQ', usX, usY - 11);

    const ruX = toMapX(this.world.spawns.RU_BASE.x);
    const ruY = toMapY(this.world.spawns.RU_BASE.z);
    ctx.fillStyle = isJur ? '#00d2d3' : '#e74c3c';
    ctx.fillRect(ruX - 8, ruY - 8, 16, 16);
    ctx.fillStyle = '#fff';
    ctx.fillText(isMed ? 'EAST CITADEL' : isJur ? 'RUS HQ' : 'RU HQ', ruX, ruY - 11);

    if (isJur) {
      // Draw Dinosaur Jungle Nests across the island
      const nests = [
        [-390, -295],
        [0, -340],
        [-135, 315],
        [390, 295]
      ];
      for (const [nx, nz] of nests) {
        const mx = toMapX(nx);
        const my = toMapY(nz);
        ctx.fillStyle = 'rgba(231, 76, 60, 0.78)';
        ctx.beginPath();
        ctx.arc(mx, my, 7, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ff7675';
        ctx.font = 'bold 8px sans-serif';
        ctx.fillText('DINO NEST', mx, my - 9);
      }
    }

    // 5 Capture Flags
    for (const f of this.world.flags) {
      const fx = toMapX(f.pos.x);
      const fy = toMapY(f.pos.z);

      ctx.fillStyle =
        f.owner === 'US'
          ? 'rgba(52, 152, 219, 0.35)'
          : f.owner === 'RU'
          ? 'rgba(231, 76, 60, 0.35)'
          : 'rgba(149, 165, 166, 0.3)';
      ctx.beginPath();
      ctx.arc(fx, fy, 17, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = this.selectedSpawn === f.id ? '#2ecc71' : '#ffffff';
      ctx.lineWidth = this.selectedSpawn === f.id ? 2.5 : 1.2;
      ctx.stroke();

      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 12px sans-serif';
      ctx.fillText(f.id, fx, fy + 4);
    }

    // Active Vehicles on Deploy Map
    for (const v of this.vehicleManager.vehicles) {
      if (v.dead) continue;
      ctx.fillStyle = '#f1c40f';
      ctx.fillRect(toMapX(v.pos.x) - 3, toMapY(v.pos.z) - 3, 6, 6);
    }

    // 60 Active Bots dots
    for (const bot of this.botManager.bots) {
      if (bot.dead) continue;
      ctx.fillStyle = bot.team === 'US' ? '#5dade2' : '#ec7063';
      ctx.fillRect(toMapX(bot.pos.x) - 1.5, toMapY(bot.pos.z) - 1.5, 3, 3);
    }
  }
};

export default DeployScreen;
