// --- GUITARRA VALLENATA: MOTOR DE AUDIO REAL 100% OFFLINE ---
// - Guitarra Acústica Nylon, Acero y Eléctrica con SAMPLES REALES DE ESTUDIO (FluidR3_GM) y sustain natural completo
// - Percusión Vallenata con 15 SAMPLES REALES (6 Cajas + 9 Guacharacas) con variación humana Round-Robin
// - Guitarra Marcante real (rasgueo cuerda por cuerda + apagado) y Bajo Vallenato cálido

let gvAudioReady = false;
let gvAudioCtx = null;
let gvMasterGainNode = null;
let gvBodyEqNode = null;
let gvGuitarSound = 'nylon'; // 'nylon' | 'steel' | 'electric'
let gvGuitarBuffers = { nylon: new Map(), steel: new Map() }; // midi -> AudioBuffer
let gvGuitarFallbackCache = new Map();
let gvRealPerc = {}; // key -> AudioBuffer (15 real Caja & Guacharaca samples)
let gvPercBuffers = null; // fallback synthesized buffers
let gvRrCounter = 0;
let gvMetroVolDb = 0;

let gvMasterVolumePct = (() => {
    try {
        const v = parseInt(localStorage.getItem('gvMasterVol'), 10);
        if (!isNaN(v) && v >= 25 && v <= 200) return v;
    } catch (_) {}
    return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '') ? 135 : 100;
})();

let gvMetronomeRunning = false;
let gvMetronomeId = null;
let gvMetroBeatIdx = 0;
let gvMetroAccentEvery = 4;

let gvBackingRunning = false;
let gvBackingLoopId = null;
let gvBackingStep = 0;
let gvBackingAire = 'paseo';
let gvBackingChords = ['F', 'C7', 'C7', 'F'];
let gvBackingLayers = { chords: true, bass: true, caja: true, guacha: true };
let gvMixerVols = (() => {
    const def = { marcante: 100, bajo: 100, caja: 100, guacha: 100 };
    try {
        const saved = JSON.parse(localStorage.getItem('gvMixerVols') || 'null');
        if (saved && typeof saved === 'object') return { ...def, ...saved };
    } catch (_) {}
    return def;
})();

function setGvInstrumentVolume(inst, pct) {
    const clamped = Math.max(0, Math.min(150, Math.round(Number(pct) || 0)));
    gvMixerVols[inst] = clamped;
    try { localStorage.setItem('gvMixerVols', JSON.stringify(gvMixerVols)); } catch (_) {}
    const lbl = document.getElementById(`vol-lbl-${inst}`);
    if (lbl) lbl.textContent = `${clamped}%`;
    const sl = document.getElementById(`vol-slider-${inst}`);
    if (sl && String(sl.value) !== String(clamped)) sl.value = String(clamped);
    return clamped;
}

function getInstGain(inst) {
    return (gvMixerVols[inst] ?? 100) / 100;
}

let gvSongPlaying = false;
let gvSongTimerId = null;
let gvSongBpm = 135;
let gvBeatCounterVisible = true;
let gvActiveAudioNodes = [];

function registerActiveAudioNode(node) {
    if (!node) return;
    gvActiveAudioNodes.push(node);
    node.onended = () => {
        const idx = gvActiveAudioNodes.indexOf(node);
        if (idx !== -1) gvActiveAudioNodes.splice(idx, 1);
    };
}

function stopAllScheduledAudioNodes() {
    const nodes = gvActiveAudioNodes.splice(0);
    nodes.forEach(n => {
        try { n.stop(0); } catch (_) {}
        try { n.disconnect(); } catch (_) {}
    });
}

const gvMetroVol = {
    volume: {
        get value() { return gvMetroVolDb; },
        set value(v) { gvMetroVolDb = Number(v) || 0; }
    }
};

function isMobileDevice() {
    return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '') || window.innerWidth < 768;
}

function getRawAudioContext() {
    if (gvAudioCtx) return gvAudioCtx;
    if (typeof Tone !== 'undefined' && Tone.context) {
        gvAudioCtx = Tone.context.rawContext || Tone.context._context || Tone.context;
    } else {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        if (Ctx) gvAudioCtx = new Ctx();
    }
    return gvAudioCtx;
}

function base64ToArrayBuffer(b64) {
    const bin = atob(b64);
    const len = bin.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) bytes[i] = bin.charCodeAt(i);
    return bytes.buffer;
}

function setGvMasterVolume(pct) {
    const clamped = Math.max(25, Math.min(200, Math.round(Number(pct) || 100)));
    gvMasterVolumePct = clamped;
    try { localStorage.setItem('gvMasterVol', String(clamped)); } catch (_) {}
    if (gvMasterGainNode && gvAudioCtx) {
        const base = isMobileDevice() ? 0.95 : 0.84;
        const target = Math.max(0.15, Math.min(2.2, base * (clamped / 100)));
        try { gvMasterGainNode.gain.setTargetAtTime(target, gvAudioCtx.currentTime, 0.02); }
        catch (_) { gvMasterGainNode.gain.value = target; }
    }
    ['master-volume-slider', 'mobile-volume-slider'].forEach(id => {
        const el = document.getElementById(id);
        if (el && String(el.value) !== String(clamped)) el.value = String(clamped);
    });
    ['master-volume-label', 'mobile-volume-label'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.textContent = `${clamped}%`;
    });
    return clamped;
}

// --- DECODE REAL RECORDED GUITAR & PERCUSSION SAMPLES (100% OFFLINE BASE64) ---
async function decodeAllRealSamples(ctx) {
    const jobs = [];

    // 1. Decode 15 real Vallenato percussion WAVs
    if (window.GV_PERCUSSION_SAMPLES_B64) {
        for (const [key, b64] of Object.entries(window.GV_PERCUSSION_SAMPLES_B64)) {
            if (gvRealPerc[key]) continue;
            jobs.push(
                ctx.decodeAudioData(base64ToArrayBuffer(b64))
                    .then(buf => { gvRealPerc[key] = buf; })
                    .catch(() => {})
            );
        }
    }

    // 2. Decode real Nylon & Steel guitar MP3 anchor samples
    if (window.GV_GUITAR_SAMPLES_B64) {
        for (const preset of ['nylon', 'steel']) {
            const entries = window.GV_GUITAR_SAMPLES_B64[preset] || {};
            for (const [midiStr, b64] of Object.entries(entries)) {
                const midi = parseInt(midiStr, 10);
                if (gvGuitarBuffers[preset].has(midi)) continue;
                jobs.push(
                    ctx.decodeAudioData(base64ToArrayBuffer(b64))
                        .then(buf => { gvGuitarBuffers[preset].set(midi, buf); })
                        .catch(() => {})
                );
            }
        }
    }

    await Promise.all(jobs);
}

// Frequency-compensated Karplus-Strong fallback (full 3.8s sustain even on high strings!)
function buildKarplusFallback(ctx, midi, preset = 'nylon') {
    const sr = ctx.sampleRate || 44100;
    const freq = 440 * Math.pow(2, (midi - 69) / 12);
    const durSec = 3.5;
    const totalSamples = Math.floor(sr * durSec);
    const buf = ctx.createBuffer(1, totalSamples, sr);
    const out = buf.getChannelData(0);
    const period = Math.max(2, Math.round(sr / freq));
    const ring = new Float32Array(period);
    const sustainTime = preset === 'electric' ? 4.8 : preset === 'steel' ? 4.2 : 3.6;
    const decay = Math.min(0.9994, Math.pow(0.015, 1 / (freq * sustainTime)));
    const brightness = preset === 'nylon' ? 0.45 : 0.62;
    let lp = 0;
    for (let i = 0; i < period; i++) {
        lp = lp + 0.45 * ((Math.random() * 2 - 1) - lp);
        ring[i] = lp;
    }
    let idx = 0;
    for (let i = 0; i < totalSamples; i++) {
        const cur = ring[idx];
        const nxt = ring[(idx + 1) % period];
        ring[idx] = (brightness * cur + (1 - brightness) * nxt) * decay;
        idx = (idx + 1) % period;
        const atk = i < 100 ? i / 100 : 1;
        out[i] = cur * atk * 0.6;
    }
    return buf;
}

function buildFallbackChancleteo(ctx) {
    if (gvPercBuffers) return gvPercBuffers;
    const sr = ctx.sampleRate || 44100;
    const chLen = Math.floor(sr * 0.048);
    const chancleteo = ctx.createBuffer(1, chLen, sr);
    const dCh = chancleteo.getChannelData(0);
    let prevCh = 0;
    for (let i = 0; i < chLen; i++) {
        const t = i / chLen;
        const w = Math.random() * 2 - 1;
        const mid = w - 0.4 * prevCh;
        prevCh = w;
        const env = Math.min(1, i / (sr * 0.002)) * Math.pow(1 - t, 3.2);
        dCh[i] = mid * env * 0.30;
    }
    gvPercBuffers = { chancleteo };
    return gvPercBuffers;
}

function triggerAudioBuffer(buf, when, gain = 0.65, rate = 1.0, dest = null) {
    if (!buf || !gvAudioCtx || !gvMasterGainNode) return;
    try {
        const src = gvAudioCtx.createBufferSource();
        src.buffer = buf;
        if (rate !== 1.0) src.playbackRate.value = rate;
        const g = gvAudioCtx.createGain();
        g.gain.value = Math.max(0.02, Math.min(1.2, gain));
        src.connect(g);
        g.connect(dest || gvMasterGainNode);
        const safeT = Math.max(gvAudioCtx.currentTime + 0.004, when || gvAudioCtx.currentTime);
        registerActiveAudioNode(src);
        src.start(safeT);
    } catch (_) {}
}

let gvDecodePromise = null;

async function ensureGvAudioReady() {
    try {
        if (typeof Tone !== 'undefined' && typeof Tone.start === 'function') {
            await Tone.start();
        }
        const ctx = getRawAudioContext();
        if (!ctx) return false;
        if (ctx.state !== 'running' && typeof ctx.resume === 'function') {
            await ctx.resume();
        }

        if (!gvAudioReady) {
            const base = isMobileDevice() ? 0.95 : 0.84;
            const initGain = Math.max(0.15, Math.min(2.2, base * (gvMasterVolumePct / 100)));

            gvMasterGainNode = ctx.createGain();
            gvMasterGainNode.gain.value = initGain;

            const warmLow = ctx.createBiquadFilter();
            warmLow.type = 'lowshelf';
            warmLow.frequency.value = 190;
            warmLow.gain.value = 2.0;

            const presence = ctx.createBiquadFilter();
            presence.type = 'peaking';
            presence.frequency.value = 2800;
            presence.Q.value = 0.9;
            presence.gain.value = 1.5;

            const comp = ctx.createDynamicsCompressor();
            comp.threshold.value = -9;
            comp.knee.value = 12;
            comp.ratio.value = 2.6;
            comp.attack.value = 0.004;
            comp.release.value = 0.14;

            gvBodyEqNode = warmLow;
            warmLow.connect(presence);
            presence.connect(gvMasterGainNode);
            gvMasterGainNode.connect(comp);
            comp.connect(ctx.destination);

            buildFallbackChancleteo(ctx);
            gvAudioReady = true;
            gvDecodePromise = decodeAllRealSamples(ctx);
        }
        if (gvDecodePromise) await gvDecodePromise;
        return true;
    } catch (_) {
        return false;
    }
}

function setGvGuitarPreset(preset) {
    gvGuitarSound = preset || 'nylon';
}

/**
 * Plays a REAL studio-recorded Acoustic Nylon / Steel / Electric guitar note with FULL NATURAL SUSTAIN!
 * Accepts either relative timeOffset (seconds from now) OR exact AudioContext time via `exactWhen`.
 */
function playGuitarMidiNote(midi, durationSec = 0.9, velocity = 0.88, timeOffset = 0, presetOverride = null, exactWhen = null) {
    if (!gvAudioReady || !gvAudioCtx || typeof midi !== 'number') return;
    try {
        const ctx = gvAudioCtx;
        const preset = presetOverride || gvGuitarSound;
        const bankKey = preset === 'nylon' ? 'nylon' : 'steel';
        const bank = gvGuitarBuffers[bankKey];

        let buf = null;
        let playbackRate = 1.0;

        if (bank && bank.size > 0) {
            let bestMidi = 64, bestDist = 999;
            for (const anchorMidi of bank.keys()) {
                const d = Math.abs(midi - anchorMidi);
                if (d < bestDist) { bestDist = d; bestMidi = anchorMidi; }
            }
            buf = bank.get(bestMidi);
            playbackRate = Math.pow(2, (midi - bestMidi) / 12);
        } else {
            const k = `${preset}:${Math.round(midi)}`;
            if (!gvGuitarFallbackCache.has(k)) {
                gvGuitarFallbackCache.set(k, buildKarplusFallback(ctx, midi, preset));
            }
            buf = gvGuitarFallbackCache.get(k);
        }

        if (!buf) return;
        const src = ctx.createBufferSource();
        src.buffer = buf;
        src.playbackRate.value = playbackRate;

        const g = ctx.createGain();
        const startT = typeof exactWhen === 'number'
            ? Math.max(ctx.currentTime + 0.004, exactWhen)
            : (ctx.currentTime + Math.max(0.004, timeOffset));
        const holdDur = Math.max(0.28, Math.min(3.4, durationSec));
        const releaseTail = preset === 'nylon' ? 0.55 : 0.70;
        const vel = Math.min(1.15, Math.max(0.15, velocity * 1.05));

        g.gain.setValueAtTime(0.001, startT);
        g.gain.linearRampToValueAtTime(vel, startT + 0.004);
        g.gain.setValueAtTime(vel, startT + holdDur);
        g.gain.exponentialRampToValueAtTime(0.001, startT + holdDur + releaseTail);

        src.connect(g);
        g.connect(gvBodyEqNode || gvMasterGainNode);
        registerActiveAudioNode(src);
        src.start(startT);
        src.stop(startT + holdDur + releaseTail + 0.05);
    } catch (_) {}
}

function playGuitarChordMidisAt(midis, exactWhen, durationSec = 1.0, strumDelay = 0.016, direction = 'down', velocity = 0.74) {
    if (!Array.isArray(midis) || !midis.length || !gvAudioReady) return;
    const sorted = [...midis].sort((a, b) => (direction === 'up' ? b - a : a - b));
    sorted.forEach((m, i) => {
        playGuitarMidiNote(m, durationSec, velocity, 0, null, exactWhen + i * strumDelay);
    });
}

function playGuitarChordMidis(midis, durationSec = 1.0, strumDelay = 0.022, direction = 'down', velocity = 0.74) {
    if (!Array.isArray(midis) || !midis.length) return;
    ensureGvAudioReady().then(ok => {
        if (!ok || !gvAudioCtx) return;
        playGuitarChordMidisAt(midis, gvAudioCtx.currentTime + 0.005, durationSec, strumDelay, direction, velocity);
    });
}

function playWarmBassNote(midi, durationSec = 0.52, velocity = 0.80, exactWhen = null) {
    if (!gvAudioReady || !gvAudioCtx || typeof midi !== 'number') return;
    try {
        const ctx = gvAudioCtx;
        const freq = 440 * Math.pow(2, (midi - 69) / 12);
        const startT = typeof exactWhen === 'number'
            ? Math.max(ctx.currentTime + 0.004, exactWhen)
            : ctx.currentTime + 0.004;

        const osc1 = ctx.createOscillator();
        const osc2 = ctx.createOscillator();
        osc1.type = 'triangle';
        osc2.type = 'sine';
        osc1.frequency.setValueAtTime(freq, startT);
        osc2.frequency.setValueAtTime(freq * 2, startT);

        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(520, startT);
        lp.frequency.exponentialRampToValueAtTime(210, startT + durationSec);

        const g = ctx.createGain();
        g.gain.setValueAtTime(0.001, startT);
        g.gain.linearRampToValueAtTime(velocity * 0.55, startT + 0.012);
        g.gain.exponentialRampToValueAtTime(0.001, startT + durationSec);

        const g2 = ctx.createGain();
        g2.gain.value = 0.18;

        osc1.connect(lp);
        osc2.connect(g2);
        g2.connect(lp);
        lp.connect(g);
        g.connect(gvMasterGainNode);

        registerActiveAudioNode(osc1);
        registerActiveAudioNode(osc2);
        osc1.start(startT);
        osc2.start(startT);
        osc1.stop(startT + durationSec + 0.04);
        osc2.stop(startT + durationSec + 0.04);
    } catch (_) {}
}

function playMetroClick(isAccent, exactWhen = null) {
    if (!gvAudioReady || !gvAudioCtx) return;
    try {
        const ctx = gvAudioCtx;
        const startT = typeof exactWhen === 'number'
            ? Math.max(ctx.currentTime + 0.004, exactWhen)
            : ctx.currentTime + 0.004;
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        const volLin = Math.pow(10, (gvMetroVolDb || 0) / 20) * 0.45;
        osc.type = 'sine';
        osc.frequency.setValueAtTime(isAccent ? 1280 : 880, startT);
        osc.frequency.exponentialRampToValueAtTime(isAccent ? 640 : 440, startT + 0.035);
        g.gain.setValueAtTime(Math.min(0.9, volLin), startT);
        g.gain.exponentialRampToValueAtTime(0.001, startT + 0.045);
        osc.connect(g);
        g.connect(gvMasterGainNode);
        registerActiveAudioNode(osc);
        osc.start(startT);
        osc.stop(startT + 0.05);
    } catch (_) {}
}

// --- REAL 15-SAMPLE VALLENATO PERCUSSION ENGINE (ROUND-ROBIN HUMAN FEEL) ---
function pickRealSample(keys) {
    const avail = keys.map(k => gvRealPerc[k]).filter(Boolean);
    if (!avail.length) return null;
    gvRrCounter = (gvRrCounter + 1) % 9999;
    return avail[gvRrCounter % avail.length];
}

function playPercussionPad(padType) {
    ensureGvAudioReady().then(ok => {
        if (!ok || !gvAudioCtx) return;
        const now = gvAudioCtx.currentTime;
        const map = {
            fondeao: ['cajaLow1', 'cajaLow2'],
            cantao: ['cajaMid1', 'cajaMid2'],
            quemao: ['cajaSlap1', 'cajaSlap2'],
            guaLargo: ['guaLong'],
            guaMedio: ['guaMed1', 'guaMed2', 'guaMed3'],
            guaTaca: ['guaTaca1', 'guaTaca2', 'guaTaca3', 'guaShort1', 'guaShort2']
        };
        const buf = pickRealSample(map[padType] || ['cajaLow1']);
        if (buf) triggerAudioBuffer(buf, now, 0.85);
    });
}

function triggerAirePercussionStep(aireId, step, now, scale = 1.0, useCaja = true, useGuacha = true) {
    const cLow = pickRealSample(['cajaLow1', 'cajaLow2']);
    const cMid = pickRealSample(['cajaMid1', 'cajaMid2']);
    const cSlap = pickRealSample(['cajaSlap1', 'cajaSlap2']);
    const gLong = pickRealSample(['guaLong']);
    const gMed = pickRealSample(['guaMed1', 'guaMed2', 'guaMed3']);
    const gShort = pickRealSample(['guaShort1', 'guaShort2']);
    const gTaca = pickRealSample(['guaTaca1', 'guaTaca2', 'guaTaca3']);

    const cGain = useCaja ? scale * getInstGain('caja') : 0;
    const gGain = useGuacha ? scale * getInstGain('guacha') : 0;

    if (aireId === 'merengue') {
        if (step === 0) { if (cGain > 0) triggerAudioBuffer(cLow, now, 0.85 * cGain); if (gGain > 0) triggerAudioBuffer(gMed, now, 0.56 * gGain); }
        if (step === 1) { if (gGain > 0) triggerAudioBuffer(gTaca, now, 0.36 * gGain); }
        if (step === 2) { if (cGain > 0) triggerAudioBuffer(cMid, now, 0.62 * cGain); if (gGain > 0) triggerAudioBuffer(gShort, now, 0.44 * gGain); }
        if (step === 3) { if (cGain > 0) triggerAudioBuffer(cSlap, now, 0.82 * cGain); if (gGain > 0) triggerAudioBuffer(gMed, now, 0.55 * gGain); }
        if (step === 4) { if (cGain > 0) triggerAudioBuffer(cLow, now, 0.55 * cGain); if (gGain > 0) triggerAudioBuffer(gTaca, now, 0.36 * gGain); }
        if (step === 5) { if (gGain > 0) triggerAudioBuffer(gShort, now, 0.48 * gGain); }
    } else if (aireId === 'son') {
        if (step === 0) { if (cGain > 0) triggerAudioBuffer(cLow, now, 0.90 * cGain); if (gGain > 0) triggerAudioBuffer(gLong || gMed, now, 0.52 * gGain); }
        if (step === 1) { if (gGain > 0) triggerAudioBuffer(gTaca, now, 0.35 * gGain); }
        if (step === 2) { if (cGain > 0) triggerAudioBuffer(cSlap, now, 0.78 * cGain); if (gGain > 0) triggerAudioBuffer(gMed, now, 0.52 * gGain); }
        if (step === 3) { if (cGain > 0) triggerAudioBuffer(cMid, now, 0.65 * cGain); if (gGain > 0) triggerAudioBuffer(gShort, now, 0.42 * gGain); }
    } else if (aireId === 'puya') {
        if (step === 0 || step === 4) { if (cGain > 0) triggerAudioBuffer(cLow, now, 0.85 * cGain); if (gGain > 0) triggerAudioBuffer(gMed, now, 0.52 * gGain); }
        if (step === 1 || step === 5) { if (gGain > 0) triggerAudioBuffer(gTaca, now, 0.40 * gGain); }
        if (step === 2 || step === 6) { if (cGain > 0) triggerAudioBuffer(cSlap, now, 0.86 * cGain); if (gGain > 0) triggerAudioBuffer(gShort, now, 0.48 * gGain); }
        if (step === 3 || step === 7) { if (cGain > 0) triggerAudioBuffer(cMid, now, 0.65 * cGain); if (gGain > 0) triggerAudioBuffer(gTaca, now, 0.42 * gGain); }
    } else {
        // Paseo 4/4
        if (step === 0) { if (cGain > 0) triggerAudioBuffer(cLow, now, 0.86 * cGain); if (gGain > 0) triggerAudioBuffer(gLong || gMed, now, 0.52 * gGain); }
        if (step === 1) { if (gGain > 0) triggerAudioBuffer(gTaca, now, 0.35 * gGain); }
        if (step === 2) { if (cGain > 0) triggerAudioBuffer(cSlap, now, 0.78 * cGain); if (gGain > 0) triggerAudioBuffer(gMed, now, 0.48 * gGain); }
        if (step === 3) { if (cGain > 0) triggerAudioBuffer(cLow, now, 0.64 * cGain); if (gGain > 0) triggerAudioBuffer(gTaca, now, 0.34 * gGain); }
        if (step === 4) { if (cGain > 0) triggerAudioBuffer(cMid, now, 0.72 * cGain); if (gGain > 0) triggerAudioBuffer(gMed, now, 0.52 * gGain); }
        if (step === 5) { if (gGain > 0) triggerAudioBuffer(gTaca, now, 0.36 * gGain); }
        if (step === 6) { if (cGain > 0) triggerAudioBuffer(cSlap, now, 0.82 * cGain); if (gGain > 0) triggerAudioBuffer(gShort, now, 0.48 * gGain); }
        if (step === 7) { if (cGain > 0) triggerAudioBuffer(cMid, now, 0.46 * cGain); if (gGain > 0) triggerAudioBuffer(gTaca, now, 0.38 * gGain); }
    }
}

/**
 * Infers the best Vallenato chord symbol for a measure (uses explicit XML <harmony> if present,
 * or analyzes the measure's notes against diatonic & secondary-dominant chords of the song's key!).
 */
function inferMeasureChordSymbol(measure, songKey = 'C', prevChord = null, transpose = 0) {
    const preferFlat = ['F', 'Bb', 'Eb', 'Ab', 'Db', 'Dm', 'Gm', 'Cm'].includes(songKey);
    if (measure && measure.ch && measure.ch.length) {
        return transposeChordSymbol(measure.ch[0].symbol, transpose, preferFlat);
    }
    const notes = (measure && measure.ev) ? measure.ev.filter(n => !n.r && typeof n.m === 'number') : [];
    const baseRoot = keyToSemitone(songKey);
    const isMinorKey = /m$/.test(songKey || '');
    const names = preferFlat ? FLAT_NAMES : SHARP_NAMES;

    if (!notes.length) {
        return prevChord || transposeChordSymbol(songKey || 'C', transpose, preferFlat);
    }

    // Candidate chords in Vallenato harmony (I, ii, iii, IV, V7, vi + secondary dominants V7/vi, V7/IV, V7/ii)
    const templates = isMinorKey
        ? [
            { off: 0, q: 'm', pcs: [0, 3, 7], w: 1.2 },
            { off: 5, q: 'm', pcs: [0, 3, 7], w: 1.1 },
            { off: 7, q: '7', pcs: [0, 4, 7, 10], w: 1.2 },
            { off: 3, q: '', pcs: [0, 4, 7], w: 1.0 },
            { off: 8, q: '', pcs: [0, 4, 7], w: 1.0 },
            { off: 10, q: '', pcs: [0, 4, 7], w: 0.95 }
        ]
        : [
            { off: 0, q: '', pcs: [0, 4, 7], w: 1.25 },
            { off: 5, q: '', pcs: [0, 4, 7], w: 1.15 },
            { off: 7, q: '7', pcs: [0, 4, 7, 10], w: 1.20 },
            { off: 9, q: 'm', pcs: [0, 3, 7], w: 1.10 },
            { off: 2, q: 'm', pcs: [0, 3, 7], w: 1.05 },
            { off: 4, q: '7', pcs: [0, 4, 7, 10], w: 1.02 }, // V7/vi (e.g. A7 in F)
            { off: 2, q: '7', pcs: [0, 4, 7, 10], w: 0.98 }, // V7/V
            { off: 4, q: 'm', pcs: [0, 3, 7], w: 0.95 }
        ];

    const pitchWeights = new Map();
    notes.forEach(n => {
        const pc = ((n.m % 12) + 12) % 12;
        const durW = Math.max(0.25, n.d || 0.5) * (n.t === 0 ? 1.4 : 1.0);
        pitchWeights.set(pc, (pitchWeights.get(pc) || 0) + durW);
    });

    let bestSym = songKey || 'C';
    let bestScore = -1;
    templates.forEach(tpl => {
        const rootPc = (baseRoot + tpl.off) % 12;
        const chordPcs = new Set(tpl.pcs.map(iv => (rootPc + iv) % 12));
        let score = 0;
        pitchWeights.forEach((wt, pc) => {
            if (pc === rootPc) score += wt * 1.5;
            else if (chordPcs.has(pc)) score += wt * 1.0;
            else score -= wt * 0.35;
        });
        score *= tpl.w;
        if (score > bestScore) {
            bestScore = score;
            bestSym = `${names[rootPc]}${tpl.q}`;
        }
    });

    return transposeChordSymbol(bestSym, transpose, preferFlat);
}

function triggerAireAccompanimentStep(aireId, step, stepsPerBar, voicing, now, opts = {}) {
    const { useMarcante = true, useBajo = true, useCaja = true, useGuacha = true, scale = 1.0 } = opts;

    if (useCaja || useGuacha) {
        triggerAirePercussionStep(aireId, step, now, scale, useCaja, useGuacha);
    }

    const bGain = useBajo ? scale * getInstGain('bajo') : 0;
    if (bGain > 0) {
        if (step === 0) {
            playWarmBassNote(voicing.bass, 0.50, 0.85 * bGain, now);
        } else if ((stepsPerBar === 8 && (step === 3 || step === 4))
            || (stepsPerBar === 6 && step === 4)
            || (stepsPerBar === 4 && step === 3)) {
            playWarmBassNote(step === 3 && stepsPerBar === 8 ? voicing.bass : voicing.fifth, 0.34, 0.72 * bGain, now);
        }
    }

    const mGain = useMarcante ? scale * getInstGain('marcante') : 0;
    if (mGain > 0) {
        if (stepsPerBar === 8) {
            if (step === 1 || step === 3 || step === 7) {
                playGuitarChordMidisAt(voicing.chord, now, 0.28, 0.012, 'up', 0.44 * mGain);
            } else if (step === 5) {
                playGuitarChordMidisAt(voicing.chord, now, 0.32, 0.014, 'down', 0.46 * mGain);
            } else if ((step === 2 || step === 6) && gvPercBuffers) {
                triggerAudioBuffer(gvPercBuffers.chancleteo, now, 0.46 * mGain);
            }
        } else if (stepsPerBar === 6) {
            if (step === 1) playGuitarChordMidisAt(voicing.chord, now, 0.26, 0.012, 'down', 0.44 * mGain);
            if (step === 2 || step === 5) playGuitarChordMidisAt(voicing.chord, now, 0.22, 0.011, 'up', 0.38 * mGain);
            if (step === 3 && gvPercBuffers) triggerAudioBuffer(gvPercBuffers.chancleteo, now, 0.48 * mGain);
        } else {
            if (step === 1) playGuitarChordMidisAt(voicing.chord, now, 0.34, 0.016, 'down', 0.46 * mGain);
            if (step === 2 && gvPercBuffers) triggerAudioBuffer(gvPercBuffers.chancleteo, now, 0.44 * mGain);
        }
    }
}

// --- VISUAL BEAT COUNTER ---
function updateVisualBeatCounter(currentBeat, totalBeats = 4, label = '') {
    const bar = document.getElementById('visual-beat-counter-bar');
    if (!bar) return;
    if (!gvBeatCounterVisible || (!gvMetronomeRunning && !gvBackingRunning && !gvSongPlaying)) {
        bar.classList.add('hidden');
        return;
    }
    bar.classList.remove('hidden');
    let html = '';
    if (label) html += `<span class="text-xs font-bold theme-muted mr-2">${label}</span>`;
    for (let i = 1; i <= totalBeats; i++) {
        const active = i === currentBeat;
        const isFirst = i === 1;
        html += `<span class="beat-dot ${active ? (isFirst ? 'beat-dot-accent' : 'beat-dot-active') : ''}">${i}</span>`;
    }
    bar.innerHTML = html;
}

// --- METRONOME ---
function startGvMetronome(bpm = gvSongBpm) {
    ensureGvAudioReady().then(ok => {
        if (!ok) return;
        stopGvMetronome();
        gvMetronomeRunning = true;
        gvMetroBeatIdx = 0;
        const btn = document.getElementById('metronome-toggle');
        if (btn) btn.classList.add('active-toggle');

        const tick = () => {
            if (!gvMetronomeRunning) return;
            const total = gvMetroAccentEvery > 0 ? gvMetroAccentEvery : 4;
            const beatNum = (gvMetroBeatIdx % total) + 1;
            if (gvMetroAccentEvery >= 0) playMetroClick(gvMetroAccentEvery > 0 && beatNum === 1);
            updateVisualBeatCounter(beatNum, total, 'Metrónomo');
            gvMetroBeatIdx++;
            const curBpm = Math.max(40, Math.min(240, Number(document.getElementById('tempo-slider')?.value || bpm)));
            gvMetronomeId = setTimeout(tick, (60 / curBpm) * 1000);
        };
        tick();
    });
}

function stopGvMetronome() {
    gvMetronomeRunning = false;
    if (gvMetronomeId) { clearTimeout(gvMetronomeId); gvMetronomeId = null; }
    const btn = document.getElementById('metronome-toggle');
    if (btn) btn.classList.remove('active-toggle');
    updateVisualBeatCounter(0, 4);
}

function toggleGvMetronome() {
    if (gvMetronomeRunning) stopGvMetronome();
    else startGvMetronome();
}

// --- BASE VALLENATA AUTÉNTICA (PASEO, MERENGUE, SON, PUYA) ---
function chordSymbolToMidis(sym) {
    const found = VALLENATO_CHORDS.find(c => c.symbol === sym);
    if (found) return { bass: found.midi[0], fifth: found.midi[0] + 7, chord: found.midi.slice(-4) };
    const m = /^([A-G][#b]?)(m|7|m7|maj7)?/.exec(sym || 'C');
    const rootSemi = keyToSemitone(m ? m[1] : 'C');
    const qual = m ? (m[2] || '') : '';
    const bass = 40 + ((rootSemi - 4 + 12) % 12);
    const intervals = qual === 'm' ? [0, 3, 7] : qual === '7' ? [0, 4, 7, 10] : [0, 4, 7];
    return { bass, fifth: bass + 7, chord: intervals.map(iv => 48 + rootSemi + iv) };
}

function startGvBackingTrack(aireId = gvBackingAire, chords = null, bpmOverride = null) {
    ensureGvAudioReady().then(ok => {
        if (!ok) return;
        stopGvBackingTrack();
        gvBackingAire = aireId || 'paseo';
        const aire = VALLENATO_AIRES[gvBackingAire] || VALLENATO_AIRES.paseo;
        if (chords && chords.length) gvBackingChords = chords;
        else gvBackingChords = aire.progressions[0].chords;

        gvBackingRunning = true;
        gvBackingStep = 0;
        document.querySelectorAll('.backing-play-btn').forEach(b => {
            b.textContent = '⏹️ Detener Base';
            b.classList.add('active-toggle');
        });

        const stepsPerBar = gvBackingAire === 'merengue' ? 6 : gvBackingAire === 'son' ? 4 : 8;
        const beatsPerBar = gvBackingAire === 'merengue' ? 6 : gvBackingAire === 'son' ? 2 : 4;

        const stepLoop = () => {
            if (!gvBackingRunning) return;
            const curBpm = bpmOverride || Number(document.getElementById('tempo-slider')?.value || aire.defaultBpm);
            const barIdx = Math.floor(gvBackingStep / stepsPerBar) % gvBackingChords.length;
            const stepInBar = gvBackingStep % stepsPerBar;
            const chordSym = gvBackingChords[barIdx];
            const voicing = chordSymbolToMidis(chordSym);
            const now = gvAudioCtx ? gvAudioCtx.currentTime : 0;

            triggerAireAccompanimentStep(gvBackingAire, stepInBar, stepsPerBar, voicing, now, {
                useMarcante: gvBackingLayers.chords,
                useBajo: gvBackingLayers.bass,
                useCaja: gvBackingLayers.caja,
                useGuacha: gvBackingLayers.guacha,
                scale: 1.0
            });

            const beatDisplay = gvBackingAire === 'merengue' ? (stepInBar + 1) : Math.floor(stepInBar / 2) + 1;
            updateVisualBeatCounter(beatDisplay, beatsPerBar, `${aire.short} · ${formatChordDisplay(chordSym, window.gvNamingMode || 'american')}`);

            document.querySelectorAll('.strum-step-pill').forEach((el, idx) => {
                el.classList.toggle('strum-step-active', idx === stepInBar);
            });

            gvBackingStep++;
            const stepMs = (60 / curBpm) * 1000 / 2;
            gvBackingLoopId = setTimeout(stepLoop, stepMs);
        };
        stepLoop();
    });
}

function stopGvBackingTrack() {
    gvBackingRunning = false;
    if (gvBackingLoopId) { clearTimeout(gvBackingLoopId); gvBackingLoopId = null; }
    document.querySelectorAll('.backing-play-btn').forEach(b => {
        b.textContent = '🥁 Base Vallenata';
        b.classList.remove('active-toggle');
    });
    document.querySelectorAll('.strum-step-pill.strum-step-active').forEach(el => el.classList.remove('strum-step-active'));
    updateVisualBeatCounter(0, 4);
}

function toggleGvBackingTrack(aireId, chords) {
    if (gvBackingRunning) stopGvBackingTrack();
    else startGvBackingTrack(aireId || gvBackingAire, chords);
}

/**
 * Sample-accurate Web Audio scheduling for one full measure of accompaniment (ZERO setTimeout drift!).
 */
function scheduleSyncedSongAccompanimentAt(aireId, barStartAudioTime, barDurationSec, chordSymbol, layers = {}) {
    if (!gvAudioCtx) return;
    const { useMarcante = false, useBajo = false, useCaja = false, useGuacha = false } = layers;
    if (!useMarcante && !useBajo && !useCaja && !useGuacha) return;

    const steps = aireId === 'merengue' ? 6 : aireId === 'son' ? 4 : 8;
    const stepSec = barDurationSec / steps;
    const voicing = chordSymbolToMidis(chordSymbol || 'C');
    for (let s = 0; s < steps; s++) {
        triggerAireAccompanimentStep(aireId, s, steps, voicing, barStartAudioTime + s * stepSec, {
            useMarcante,
            useBajo,
            useCaja,
            useGuacha,
            scale: 0.78
        });
    }
}

// Bulletproof iPhone / iOS Safari + Android audio unlock (even with physical mute switch ON!)
let gvIosSilentEl = null;
function unlockIosAudioSync() {
    try {
        if (typeof navigator !== 'undefined' && navigator.audioSession && navigator.audioSession.type !== 'playback') {
            navigator.audioSession.type = 'playback';
        }
    } catch (_) {}
    try {
        if (!gvIosSilentEl && typeof document !== 'undefined') {
            const a = document.createElement('audio');
            a.setAttribute('playsinline', '');
            a.setAttribute('webkit-playsinline', '');
            a.volume = 0.01;
            a.src = 'data:audio/wav;base64,UklGRjIAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhDgAAAAAAAAAAAAAAAAAAAAAA';
            gvIosSilentEl = a;
        }
        if (gvIosSilentEl && gvIosSilentEl.paused) {
            const p = gvIosSilentEl.play();
            if (p && typeof p.catch === 'function') p.catch(() => {});
        }
    } catch (_) {}
    try {
        const ctx = getRawAudioContext();
        if (ctx && ctx.state !== 'running' && typeof ctx.resume === 'function') {
            ctx.resume().catch(() => {});
        }
    } catch (_) {}
}

if (typeof document !== 'undefined') {
    const unlockOnce = () => {
        unlockIosAudioSync();
        if (!gvAudioReady) ensureGvAudioReady();
    };
    ['touchstart', 'touchend', 'pointerdown', 'click'].forEach(ev => {
        document.addEventListener(ev, unlockOnce, { capture: true, passive: true });
    });
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') unlockIosAudioSync();
    });
}
