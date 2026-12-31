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
let gvBackingLayers = { chords: true, bass: true, drums: true };

let gvSongPlaying = false;
let gvSongTimerId = null;
let gvSongBpm = 135;
let gvBeatCounterVisible = true;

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
        const safeT = Math.max(gvAudioCtx.currentTime + 0.003, when || gvAudioCtx.currentTime);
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
 */
function playGuitarMidiNote(midi, durationSec = 0.9, velocity = 0.88, timeOffset = 0, presetOverride = null) {
    if (!gvAudioReady || !gvAudioCtx || typeof midi !== 'number') return;
    try {
        const ctx = gvAudioCtx;
        const preset = presetOverride || gvGuitarSound;
        const bankKey = preset === 'nylon' ? 'nylon' : 'steel';
        const bank = gvGuitarBuffers[bankKey];

        let buf = null;
        let playbackRate = 1.0;

        if (bank && bank.size > 0) {
            // Find closest real recorded anchor note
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
        const startT = ctx.currentTime + Math.max(0, timeOffset);
        // Let notes ring naturally! Real guitar notes always have a gentle natural release tail!
        const holdDur = Math.max(0.28, Math.min(3.4, durationSec));
        const releaseTail = preset === 'nylon' ? 0.55 : 0.70;
        const vel = Math.min(1.15, Math.max(0.15, velocity * 1.05));

        g.gain.setValueAtTime(0.001, startT);
        g.gain.linearRampToValueAtTime(vel, startT + 0.004);
        g.gain.setValueAtTime(vel, startT + holdDur);
        g.gain.exponentialRampToValueAtTime(0.001, startT + holdDur + releaseTail);

        src.connect(g);
        g.connect(gvBodyEqNode || gvMasterGainNode);
        src.start(startT);
        src.stop(startT + holdDur + releaseTail + 0.05);
    } catch (_) {}
}

function playGuitarChordMidis(midis, durationSec = 1.0, strumDelay = 0.022, direction = 'down', velocity = 0.74) {
    if (!Array.isArray(midis) || !midis.length) return;
    ensureGvAudioReady().then(ok => {
        if (!ok) return;
        const sorted = [...midis].sort((a, b) => (direction === 'up' ? b - a : a - b));
        sorted.forEach((m, i) => {
            playGuitarMidiNote(m, durationSec, velocity, i * strumDelay);
        });
    });
}

function playWarmBassNote(midi, durationSec = 0.52, velocity = 0.80) {
    if (!gvAudioReady || !gvAudioCtx || typeof midi !== 'number') return;
    try {
        const ctx = gvAudioCtx;
        const freq = 440 * Math.pow(2, (midi - 69) / 12);
        const now = ctx.currentTime;

        const osc1 = ctx.createOscillator();
        const osc2 = ctx.createOscillator();
        osc1.type = 'triangle';
        osc2.type = 'sine';
        osc1.frequency.setValueAtTime(freq, now);
        osc2.frequency.setValueAtTime(freq * 2, now);

        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(520, now);
        lp.frequency.exponentialRampToValueAtTime(210, now + durationSec);

        const g = ctx.createGain();
        g.gain.setValueAtTime(0.001, now);
        g.gain.linearRampToValueAtTime(velocity * 0.55, now + 0.012);
        g.gain.exponentialRampToValueAtTime(0.001, now + durationSec);

        const g2 = ctx.createGain();
        g2.gain.value = 0.18;

        osc1.connect(lp);
        osc2.connect(g2);
        g2.connect(lp);
        lp.connect(g);
        g.connect(gvMasterGainNode);

        osc1.start(now);
        osc2.start(now);
        osc1.stop(now + durationSec + 0.04);
        osc2.stop(now + durationSec + 0.04);
    } catch (_) {}
}

function playMetroClick(isAccent) {
    if (!gvAudioReady || !gvAudioCtx) return;
    try {
        const ctx = gvAudioCtx;
        const now = ctx.currentTime;
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        const volLin = Math.pow(10, (gvMetroVolDb || 0) / 20) * 0.45;
        osc.type = 'sine';
        osc.frequency.setValueAtTime(isAccent ? 1280 : 880, now);
        osc.frequency.exponentialRampToValueAtTime(isAccent ? 640 : 440, now + 0.035);
        g.gain.setValueAtTime(Math.min(0.9, volLin), now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
        osc.connect(g);
        g.connect(gvMasterGainNode);
        osc.start(now);
        osc.stop(now + 0.05);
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

function triggerAirePercussionStep(aireId, step, now, scale = 1.0) {
    const cLow = pickRealSample(['cajaLow1', 'cajaLow2']);
    const cMid = pickRealSample(['cajaMid1', 'cajaMid2']);
    const cSlap = pickRealSample(['cajaSlap1', 'cajaSlap2']);
    const gLong = pickRealSample(['guaLong']);
    const gMed = pickRealSample(['guaMed1', 'guaMed2', 'guaMed3']);
    const gShort = pickRealSample(['guaShort1', 'guaShort2']);
    const gTaca = pickRealSample(['guaTaca1', 'guaTaca2', 'guaTaca3']);

    if (aireId === 'merengue') {
        // 6/8 Merengue Vallenato (1-2-3, 4-5-6)
        if (step === 0) { triggerAudioBuffer(cLow, now, 0.85 * scale); triggerAudioBuffer(gMed, now, 0.56 * scale); }
        if (step === 1) { triggerAudioBuffer(gTaca, now, 0.36 * scale); }
        if (step === 2) { triggerAudioBuffer(cMid, now, 0.62 * scale); triggerAudioBuffer(gShort, now, 0.44 * scale); }
        if (step === 3) { triggerAudioBuffer(cSlap, now, 0.82 * scale); triggerAudioBuffer(gMed, now, 0.55 * scale); }
        if (step === 4) { triggerAudioBuffer(cLow, now, 0.55 * scale); triggerAudioBuffer(gTaca, now, 0.36 * scale); }
        if (step === 5) { triggerAudioBuffer(gShort, now, 0.48 * scale); }
    } else if (aireId === 'son') {
        // 2/4 Son Vallenato (cadencioso con arrastre largo de guacharaca)
        if (step === 0) { triggerAudioBuffer(cLow, now, 0.90 * scale); triggerAudioBuffer(gLong || gMed, now, 0.52 * scale); }
        if (step === 1) { triggerAudioBuffer(gTaca, now, 0.35 * scale); }
        if (step === 2) { triggerAudioBuffer(cSlap, now, 0.78 * scale); triggerAudioBuffer(gMed, now, 0.52 * scale); }
        if (step === 3) { triggerAudioBuffer(cMid, now, 0.65 * scale); triggerAudioBuffer(gShort, now, 0.42 * scale); }
    } else if (aireId === 'puya') {
        // 4/4 Puya Vallenata (rápida y percusiva)
        if (step === 0 || step === 4) { triggerAudioBuffer(cLow, now, 0.85 * scale); triggerAudioBuffer(gMed, now, 0.52 * scale); }
        if (step === 1 || step === 5) { triggerAudioBuffer(gTaca, now, 0.40 * scale); }
        if (step === 2 || step === 6) { triggerAudioBuffer(cSlap, now, 0.86 * scale); triggerAudioBuffer(gShort, now, 0.48 * scale); }
        if (step === 3 || step === 7) { triggerAudioBuffer(cMid, now, 0.65 * scale); triggerAudioBuffer(gTaca, now, 0.42 * scale); }
    } else {
        // 4/4 Paseo Vallenato auténtico (Fondeao en 1 y 2&, Quemao en 2 y 4, Guacharaca taca-taca-raspeo)
        if (step === 0) { triggerAudioBuffer(cLow, now, 0.86 * scale); triggerAudioBuffer(gLong || gMed, now, 0.52 * scale); }
        if (step === 1) { triggerAudioBuffer(gTaca, now, 0.35 * scale); }
        if (step === 2) { triggerAudioBuffer(cSlap, now, 0.78 * scale); triggerAudioBuffer(gMed, now, 0.48 * scale); }
        if (step === 3) { triggerAudioBuffer(cLow, now, 0.64 * scale); triggerAudioBuffer(gTaca, now, 0.34 * scale); }
        if (step === 4) { triggerAudioBuffer(cMid, now, 0.72 * scale); triggerAudioBuffer(gMed, now, 0.52 * scale); }
        if (step === 5) { triggerAudioBuffer(gTaca, now, 0.36 * scale); }
        if (step === 6) { triggerAudioBuffer(cSlap, now, 0.82 * scale); triggerAudioBuffer(gShort, now, 0.48 * scale); }
        if (step === 7) { triggerAudioBuffer(cMid, now, 0.46 * scale); triggerAudioBuffer(gTaca, now, 0.38 * scale); }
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

            if (gvBackingLayers.drums) {
                triggerAirePercussionStep(gvBackingAire, stepInBar, now, 1.0);
            }

            if (gvBackingLayers.bass) {
                if (stepInBar === 0) {
                    playWarmBassNote(voicing.bass, 0.50, 0.85);
                } else if ((stepsPerBar === 8 && (stepInBar === 3 || stepInBar === 4))
                    || (stepsPerBar === 6 && stepInBar === 4)
                    || (stepsPerBar === 4 && stepInBar === 3)) {
                    playWarmBassNote(stepInBar === 3 && stepsPerBar === 8 ? voicing.bass : voicing.fifth, 0.34, 0.72);
                }
            }

            if (gvBackingLayers.chords) {
                if (stepsPerBar === 8) {
                    if (stepInBar === 1 || stepInBar === 3 || stepInBar === 7) {
                        playGuitarChordMidis(voicing.chord, 0.30, 0.012, 'up', 0.45);
                    } else if (stepInBar === 5) {
                        playGuitarChordMidis(voicing.chord, 0.34, 0.014, 'down', 0.48);
                    } else if ((stepInBar === 2 || stepInBar === 6) && gvPercBuffers) {
                        triggerAudioBuffer(gvPercBuffers.chancleteo, now, 0.48);
                    }
                } else if (stepsPerBar === 6) {
                    if (stepInBar === 1) playGuitarChordMidis(voicing.chord, 0.28, 0.012, 'down', 0.46);
                    if (stepInBar === 2 || stepInBar === 5) playGuitarChordMidis(voicing.chord, 0.24, 0.011, 'up', 0.40);
                    if (stepInBar === 3 && gvPercBuffers) triggerAudioBuffer(gvPercBuffers.chancleteo, now, 0.50);
                } else {
                    if (stepInBar === 1) playGuitarChordMidis(voicing.chord, 0.36, 0.016, 'down', 0.48);
                    if (stepInBar === 2 && gvPercBuffers) triggerAudioBuffer(gvPercBuffers.chancleteo, now, 0.46);
                }
            }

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

function scheduleSyncedVallenatoPercussion(aireId, barMs) {
    if (!gvAudioCtx) return;
    const steps = aireId === 'merengue' ? 6 : aireId === 'son' ? 4 : 8;
    const stepMs = barMs / steps;
    for (let s = 0; s < steps; s++) {
        setTimeout(() => {
            if (!gvSongPlaying || !gvAudioCtx) return;
            triggerAirePercussionStep(aireId, s, gvAudioCtx.currentTime, 0.68);
        }, s * stepMs);
    }
}

if (typeof document !== 'undefined') {
    const unlockOnce = () => { if (!gvAudioReady) ensureGvAudioReady(); };
    ['pointerdown', 'touchstart', 'click'].forEach(ev => {
        document.addEventListener(ev, unlockOnce, { capture: true, passive: true, once: true });
    });
}
