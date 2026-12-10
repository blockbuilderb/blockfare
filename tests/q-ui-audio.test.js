import test from 'node:test';
import assert from 'node:assert/strict';

import { SoundManager, MidiSynthEngine } from '../src/audio/index.js?v=206';
import { AUDIO } from '../src/config.js?v=206';
import { HudRenderer } from '../src/ui/HudRenderer.js?v=206';
import { DamageIndicators } from '../src/ui/DamageIndicators.js?v=206';
import { CommandPanel } from '../src/ui/CommandPanel.js?v=206';

function makeStrictParam(initial = 0) {
  const scheduled = [];
  const assertFinite = (v, label) => {
    if (!Number.isFinite(v)) {
      throw new TypeError(`Non-finite ${label}: ${v}`);
    }
  };
  return {
    value: initial,
    scheduled,
    setValueAtTime(v, t) {
      assertFinite(v, 'value');
      assertFinite(t, 'time');
      this.value = v;
      scheduled.push({ op: 'set', v, t });
    },
    linearRampToValueAtTime(v, t) {
      assertFinite(v, 'value');
      assertFinite(t, 'time');
      this.value = v;
      scheduled.push({ op: 'lin', v, t });
    },
    exponentialRampToValueAtTime(v, t) {
      assertFinite(v, 'value');
      assertFinite(t, 'time');
      if (v <= 0) throw new RangeError(`Non-positive exp ramp target: ${v}`);
      this.value = v;
      scheduled.push({ op: 'exp', v, t });
    },
    setTargetAtTime(v, t, tc) {
      assertFinite(v, 'value');
      assertFinite(t, 'time');
      assertFinite(tc, 'timeConstant');
      this.value = v;
      scheduled.push({ op: 'target', v, t, tc });
    },
    cancelScheduledValues(t) {
      assertFinite(t, 'time');
    }
  };
}

function createStrictMockAudioContext({ throwOnBufferStart = false } = {}) {
  const created = {
    oscillators: [],
    bufferSources: [],
    filters: [],
    gains: [],
    convolvers: [],
    panners: []
  };
  const ctx = {
    state: 'running',
    currentTime: 5.0,
    sampleRate: 44100,
    destination: { kind: 'destination' },
    created,
    resume: () => Promise.resolve(),
    createDynamicsCompressor() {
      return {
        threshold: makeStrictParam(-4),
        knee: makeStrictParam(6),
        ratio: makeStrictParam(4),
        attack: makeStrictParam(0.003),
        release: makeStrictParam(0.08),
        connect() {},
        disconnect() {}
      };
    },
    createGain() {
      const g = {
        gain: makeStrictParam(1),
        connectedTo: [],
        disconnected: 0,
        connect(dest) {
          this.connectedTo.push(dest);
        },
        disconnect() {
          this.disconnected++;
        }
      };
      created.gains.push(g);
      return g;
    },
    createBiquadFilter() {
      const f = {
        type: 'lowpass',
        frequency: makeStrictParam(1000),
        Q: makeStrictParam(1),
        connectedTo: [],
        disconnected: 0,
        connect(dest) {
          this.connectedTo.push(dest);
        },
        disconnect() {
          this.disconnected++;
        }
      };
      created.filters.push(f);
      return f;
    },
    createConvolver() {
      const c = {
        buffer: null,
        connectedTo: [],
        connect(dest) {
          this.connectedTo.push(dest);
        },
        disconnect() {}
      };
      created.convolvers.push(c);
      return c;
    },
    createStereoPanner() {
      const p = {
        pan: makeStrictParam(0),
        connectedTo: [],
        disconnected: 0,
        connect(dest) {
          this.connectedTo.push(dest);
        },
        disconnect() {
          this.disconnected++;
        }
      };
      created.panners.push(p);
      return p;
    },
    createOscillator() {
      const o = {
        type: 'sine',
        frequency: makeStrictParam(440),
        onended: null,
        startedAt: null,
        stoppedAt: null,
        disconnected: 0,
        connect() {},
        disconnect() {
          this.disconnected++;
        },
        start(t = 0) {
          this.startedAt = t;
        },
        stop(t = 0) {
          this.stoppedAt = t;
        }
      };
      created.oscillators.push(o);
      return o;
    },
    createBufferSource() {
      const s = {
        buffer: null,
        loop: false,
        playbackRate: makeStrictParam(1),
        onended: null,
        disconnected: 0,
        connect() {},
        disconnect() {
          this.disconnected++;
        },
        start() {
          if (throwOnBufferStart) {
            throw new Error('simulated start failure');
          }
        },
        stop() {}
      };
      created.bufferSources.push(s);
      return s;
    },
    createBuffer(channels, length, sampleRate) {
      const data = Array.from({ length: channels }, () => new Float32Array(length));
      return {
        numberOfChannels: channels,
        length,
        sampleRate,
        duration: length / sampleRate,
        getChannelData(i) {
          return data[i];
        }
      };
    }
  };
  return ctx;
}

function attachMockCtx(sm, opts) {
  const ctx = createStrictMockAudioContext(opts);
  sm.ctx = ctx;
  sm.setupCleanMasterBus();
  sm.setupReverbSystem();
  return ctx;
}

test('playDelayedA10Brrrt disconnects both oscLow and oscHarm plus reverb send on ended', () => {
  const sm = new SoundManager();
  const ctx = attachMockCtx(sm);

  sm.playDelayedA10Brrrt(120, 0.35);
  assert.equal(ctx.created.oscillators.length, 2);
  const [oscLow, oscHarm] = ctx.created.oscillators;
  assert.equal(typeof oscLow.onended, 'function', 'oscLow should have onended bound');
  assert.equal(typeof oscHarm.onended, 'function', 'oscHarm should have onended bound');

  const revSend = ctx.created.gains[ctx.created.gains.length - 1];
  assert.equal(revSend.disconnected, 0);

  oscLow.onended();
  assert.equal(oscLow.disconnected, 1);
  assert.equal(revSend.disconnected, 0, 'reverb send waits until all sources finish');

  oscHarm.onended();
  assert.equal(oscHarm.disconnected, 1);
  assert.equal(revSend.disconnected, 1, 'reverb send disconnected once both oscillators end');
});

test('playMedievalWarHorn disconnects reverb send via onended and cleans up re-triggered timers', () => {
  const sm = new SoundManager();
  const ctx = attachMockCtx(sm);

  sm.playMedievalWarHorn('charge');
  assert.equal(ctx.created.oscillators.length, 2);
  assert.equal(sm._warHornTimers.size, 3);

  const [osc1, osc2] = ctx.created.oscillators;
  const revSend = ctx.created.gains[ctx.created.gains.length - 1];
  osc1.onended();
  osc2.onended();
  assert.equal(osc1.disconnected, 1);
  assert.equal(osc2.disconnected, 1);
  assert.equal(revSend.disconnected, 1);

  // Re-triggering replaces pending timers rather than accumulating unbounded timers
  sm.playMedievalWarHorn('defend');
  assert.equal(sm._warHornTimers.size, 3);
  for (const id of sm._warHornTimers) clearTimeout(id);
  sm._warHornTimers.clear();
});

test('voice counter does not drift when source.start throws or multi-shot has null entries', () => {
  const sm = new SoundManager();
  const ctx = attachMockCtx(sm, { throwOnBufferStart: true });
  sm.buffers.set('rifle', ctx.createBuffer(1, 22050, 44100));

  const played = sm.playProfile('rifle', 0, 0, 0, 1.0, 1.0, true, false);
  assert.equal(played, false);
  assert.equal(sm._activeVoices, 0, 'voice counter must not leak when start() throws');

  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  sm._bindMultiShotCleanup([null, osc, undefined], g, true);
  assert.equal(sm._activeVoices, 1);
  osc.onended();
  assert.equal(sm._activeVoices, 0);
  assert.equal(g.disconnected, 1);
});

test('non-finite arguments never throw on strict WebAudio AudioParams', () => {
  const sm = new SoundManager();
  const ctx = attachMockCtx(sm);
  sm.buffers.set('rifle', ctx.createBuffer(1, 22050, 44100));

  assert.doesNotThrow(() => {
    assert.equal(sm.playProfile('rifle', NaN, NaN, NaN, NaN, NaN, true), false);
    assert.equal(sm.connectToReverbSend(ctx.createGain(), NaN, NaN), null);
    sm.playGunshot('rifle', NaN, NaN);
    sm.playExplosion(NaN, NaN, NaN);
    sm.playBulletWhiz(NaN, NaN);
    sm.playTankCannon(NaN, NaN);
    sm.playBowTwang(NaN, NaN);
    sm.playMeleeSwing(NaN, NaN);
    sm.playShieldBlock(false, NaN, NaN);
    sm.playCasePinTick(NaN, false);
    sm.playCasePinTick(99, false);
    sm.playFallbackDryShot(NaN, 0);

    sm._ensureAircraftEngineGraph();
    sm._setAirParam(sm._airEngineNodes.coreOsc.frequency, 'coreFreq', NaN, ctx.currentTime, 0.06);
    sm._ensureGroundEngineGraph();
    sm._setGroundParam(sm._groundEngineNodes.selfCoreOsc.frequency, 'sCoreHz', Infinity, ctx.currentTime, 0.05);

    const midi = new MidiSynthEngine(sm);
    midi.triggerMidiNote(0, 38, NaN, NaN, NaN, NaN);
    midi.triggerMidiNote(0, 38, 60, NaN, NaN, NaN);
  });
  assert.equal(sm._activeVoices, 0);
});

test('voice cap prevents runaway node churn for distant melee/shield/CQB gunfire while keeping player shots', () => {
  const sm = new SoundManager();
  const ctx = attachMockCtx(sm);
  sm.buffers.set('rifle', ctx.createBuffer(1, 22050, 44100));

  sm._activeVoices = AUDIO.MAX_ACTIVE_VOICES * 2 + 5;
  const before = ctx.created.bufferSources.length + ctx.created.oscillators.length;

  sm.playMeleeSwing(20, 0, false);
  sm.playShieldBlock(true, 20, 0);
  sm.playGunshot('rifle', 10, 0);
  const afterCulled = ctx.created.bufferSources.length + ctx.created.oscillators.length;
  assert.equal(afterCulled, before, 'distant/NPC calls should be culled when voice budget is exceeded');

  // Player's own shot (distance === 0) must still play
  sm.playGunshot('rifle', 0, 0);
  const afterPlayer = ctx.created.bufferSources.length + ctx.created.oscillators.length;
  assert.ok(afterPlayer > before, 'player shot at distance 0 must never be culled');
});

test('UI innerHTML sinks escape untrusted callsigns/messages and guard missing DOM nodes', () => {
  const prevDoc = globalThis.document;
  const makeEl = () => ({
    className: '',
    innerHTML: '',
    textContent: '',
    style: {},
    children: [],
    parentNode: null,
    prepend(child) {
      child.parentNode = this;
      this.children.unshift(child);
    },
    appendChild(child) {
      child.parentNode = this;
      this.children.push(child);
    },
    removeChild(child) {
      const idx = this.children.indexOf(child);
      if (idx >= 0) this.children.splice(idx, 1);
      child.parentNode = null;
    }
  });
  globalThis.document = {
    createElement: () => makeEl(),
    body: makeEl(),
    getElementById: () => null
  };
  try {
    const xss = '<img src=x onerror=alert(1)>';
    const ctx = {
      ...HudRenderer,
      ...DamageIndicators,
      ...CommandPanel,
      _domCache: new Map(),
      el(id) {
        return this._domCache.get(id) || null;
      },
      killfeedEl: makeEl(),
      xpFeedEl: makeEl(),
      squadListBodyEl: makeEl(),
      squadHeaderTitleEl: makeEl(),
      damageVignetteEl: null,
      player: { team: 'US', squad: 'ALPHA', squadShort: 'ALP', role: 'engineer', hp: 100, bleeding: false, suppressionLevel: 0 },
      botManager: {
        bots: [{ team: 'US', squad: 'ALPHA', name: xss, role: 'medic', hp: 100, dead: false, downed: false }]
      }
    };

    ctx.addKillfeed(xss, 'US', '<b>VIC</b>', 'RU', '<svg>', false);
    assert.ok(!ctx.killfeedEl.children[0].innerHTML.includes('<img'), 'killfeed killer must be escaped');
    assert.ok(!ctx.killfeedEl.children[0].innerHTML.includes('<b>VIC</b>'), 'killfeed victim must be escaped');
    assert.ok(ctx.killfeedEl.children[0].innerHTML.includes('&lt;img'), 'escaped entity present');

    ctx.addXpNotification(50, `DEPLOYED TO ${xss}`);
    assert.ok(!ctx.xpFeedEl.children[0].innerHTML.includes('<img'), 'xp notification must be escaped');

    ctx.addTacticalCommsMessage(xss, 'ENG', 'SQUAD', 0, '<script>x</script>', false);
    const feed = ctx._domCache.get('tactical-comms-feed');
    assert.ok(!feed.children[0].innerHTML.includes('<img'), 'comms speaker must be escaped');
    assert.ok(!feed.children[0].innerHTML.includes('<script>'), 'comms text must be escaped');

    ctx.updateSquadRoster();
    assert.ok(!ctx.squadListBodyEl.innerHTML.includes('<img'), 'squad roster must be escaped');

    // Null DOM guards must not throw
    ctx.killfeedEl = null;
    ctx.xpFeedEl = null;
    assert.doesNotThrow(() => {
      ctx.addKillfeed('A', 'US', 'B', 'RU', 'M4', false);
      ctx.addXpNotification(10, 'TEST');
      ctx.flashDamage(false);
    });
  } finally {
    globalThis.document = prevDoc;
  }
});

test('CommandPanel._destroyCommandModal removes leaked window mouseup listener', () => {
  const prevWin = globalThis.window;
  let removed = 0;
  const fn = () => {};
  globalThis.window = {
    removeEventListener(type, cb) {
      if (type === 'mouseup' && cb === fn) removed++;
    }
  };
  try {
    const ctx = {
      ...CommandPanel,
      _cmdMapWindowMouseUp: fn,
      _domCache: new Map()
    };
    ctx._destroyCommandModal({ remove() {} }, false);
    assert.equal(removed, 1);
    assert.equal(ctx._cmdMapWindowMouseUp, null);
  } finally {
    globalThis.window = prevWin;
  }
});
