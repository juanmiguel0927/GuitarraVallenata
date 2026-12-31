// --- GUITARRA VALLENATA: MOTOR DE AUDIO REALISTA 100% OFFLINE ---
// - Guitarra Acústica Nylon / Acero / Eléctrica por Modelado Físico Karplus-Strong (cuerda real + resonancia de caja)
// - Caja Vallenata (Fondeao, Cantao, Quemao) y Guacharaca (Raspeo largo y corto) con modelado acústico + carga opcional de samples WAV en assets/samples/
// - Guitarra Marcante con rasgueo cuerda por cuerda y apagado (chancleteo) + Bajo Vallenato cálido

let gvAudioReady = false;
let gvAudioCtx = null;
let gvMasterGainNode = null;
let gvBodyEqNode = null;
let gvGuitarSound = 'nylon'; // 'nylon' | 'steel' | 'electric'
let gvGuitarCache = new Map(); // `${preset}:${midi}` -> AudioBuffer
let gvPercBuffers = null;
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

// Song Playback State
let gvSongPlaying = false;
let gvSongTimerId = null;
let gvSongBpm = 135;
let gvBeatCounterVisible = true;

// Compatibility shim for sliders referencing gvMetroVol.volume.value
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

function setGvMasterVolume(pct) {
    const clamped = Math.max(25, Math.min(200, Math.round(Number(pct) || 100)));
    gvMasterVolumePct = clamped;
    try { localStorage.setItem('gvMasterVol', String(clamped)); } catch (_) {}
    if (gvMasterGainNode && gvAudioCtx) {
        const base = isMobileDevice() ? 0.92 : 0.80;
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

/**
 * Generates a realistic plucked guitar string AudioBuffer using Extended Karplus-Strong
 * physical modeling (pluck position comb filter + string stiffness damping + body warmth).
 */
function buildKarplusStrongBuffer(ctx, midi, preset = 'nylon') {
    const sr = ctx.sampleRate || 44100;
    const freq = 440 * Math.pow(2, (midi - 69) / 12);
    const durSec = preset === 'steel' ? 2.4 : preset === 'electric' ? 2.2 : 2.0;
    const totalSamples = Math.floor(sr * durSec);
    const buf = ctx.createBuffer(1, totalSamples, sr);
    const out = buf.getChannelData(0);

    const period = Math.max(2, Math.round(sr / freq));
    const ring = new Float32Array(period);

    // Preset acoustic parameters
    const pluckPos = preset === 'steel' ? 0.19 : preset === 'electric' ? 0.25 : 0.32;
    const decay = preset === 'electric' ? 0.9968 : preset === 'steel' ? 0.9958 : 0.9942;
    const brightness = preset === 'steel' ? 0.68 : preset === 'electric' ? 0.62 : 0.44;
    const pickShift = Math.max(1, Math.round(period * pluckPos));

    // Initial noise burst shaped by finger/pick warmth
    const rawNoise = new Float32Array(period);
    let lpPrev = 0;
    const noiseLp = preset === 'nylon' ? 0.32 : preset === 'steel' ? 0.68 : 0.52;
    for (let i = 0; i < period; i++) {
        const w = Math.random() * 2 - 1;
        lpPrev = lpPrev + noiseLp * (w - lpPrev);
        rawNoise[i] = lpPrev;
    }

    // Pluck-position comb filter (eliminates harmonics at pluck node, giving true guitar timbre!)
    let dcSum = 0;
    for (let i = 0; i < period; i++) {
        const delayed = rawNoise[(i - pickShift + period) % period];
        ring[i] = rawNoise[i] - 0.55 * delayed;
        dcSum += ring[i];
    }
    const dcAvg = dcSum / period;
    for (let i = 0; i < period; i++) ring[i] -= dcAvg;

    // Normalize excitation
    let maxExc = 0.001;
    for (let i = 0; i < period; i++) if (Math.abs(ring[i]) > maxExc) maxExc = Math.abs(ring[i]);
    for (let i = 0; i < period; i++) ring[i] /= maxExc;

    // Waveguide feedback loop with frequency-dependent damping & subtle body resonance
    let idx = 0;
    let bodyState1 = 0, bodyState2 = 0;
    const bodyFreq = preset === 'nylon' ? 195 : 230;
    const bodyOmega = (2 * Math.PI * bodyFreq) / sr;
    const bodyR = 0.985;

    for (let i = 0; i < totalSamples; i++) {
        const cur = ring[idx];
        const next = ring[(idx + 1) % period];
        const filtered = (brightness * cur + (1 - brightness) * next) * decay;
        ring[idx] = filtered;
        idx = (idx + 1) % period;

        // Subtle acoustic wooden body resonance (2-pole resonator around ~200Hz)
        const res = 2 * bodyR * Math.cos(bodyOmega) * bodyState1 - (bodyR * bodyR) * bodyState2 + cur * 0.06;
        bodyState2 = bodyState1;
        bodyState1 = res;

        // Smooth attack (3ms) and tail fade
        const atk = i < 120 ? (i / 120) : 1;
        const rel = i > totalSamples - 2200 ? ((totalSamples - i) / 2200) : 1;
        out[i] = (cur * 0.88 + res * 0.22) * atk * rel * 0.62;
    }

    return buf;
}

function getGuitarBuffer(ctx, midi, preset = gvGuitarSound) {
    const clampedMidi = Math.max(36, Math.min(96, Math.round(midi)));
    const key = `${preset}:${clampedMidi}`;
    if (!gvGuitarCache.has(key)) {
        // Keep cache bounded (~120 buffers max)
        if (gvGuitarCache.size > 140) gvGuitarCache.clear();
        gvGuitarCache.set(key, buildKarplusStrongBuffer(ctx, clampedMidi, preset));
    }
    return gvGuitarCache.get(key);
}

/**
 * Builds high-realism acoustic Vallenato percussion buffers (Caja Fondeao, Cantao, Quemao,
 * Guacharaca Raspeo Largo & Corto, plus Muted Guitar Chancleteo).
 */
function buildVallenatoPercussionBuffers() {
    if (gvPercBuffers) return gvPercBuffers;
    const ctx = getRawAudioContext();
    if (!ctx || typeof ctx.createBuffer !== 'function') return null;
    const sr = ctx.sampleRate || 44100;

    // 1. Caja Vallenata — Fondeao (open deep membrane thump: 158 Hz -> 78 Hz + wooden shell)
    const fLen = Math.floor(sr * 0.16);
    const cajaFondeao = ctx.createBuffer(1, fLen, sr);
    const dF = cajaFondeao.getChannelData(0);
    let phF = 0, phF2 = 0;
    for (let i = 0; i < fLen; i++) {
        const t = i / fLen;
        const freq = 158 * Math.pow(0.49, Math.pow(t, 0.72));
        phF += (2 * Math.PI * freq) / sr;
        phF2 += (2 * Math.PI * freq * 1.58) / sr; // drum overtone mode
        const skinHit = i < sr * 0.012 ? (Math.random() * 2 - 1) * (1 - i / (sr * 0.012)) * 0.25 : 0;
        const env = Math.min(1, i / (sr * 0.003)) * Math.pow(1 - t, 1.85);
        dF[i] = (Math.sin(phF) * 0.78 + Math.sin(phF2) * 0.22 + skinHit) * env * 0.65;
    }

    // 2. Caja Vallenata — Cantao (mid-high open ring ~235 Hz)
    const cLen = Math.floor(sr * 0.11);
    const cajaCantao = ctx.createBuffer(1, cLen, sr);
    const dC = cajaCantao.getChannelData(0);
    let phC = 0;
    for (let i = 0; i < cLen; i++) {
        const t = i / cLen;
        const freq = 248 * Math.pow(0.84, t);
        phC += (2 * Math.PI * freq) / sr;
        const env = Math.min(1, i / (sr * 0.0025)) * Math.pow(1 - t, 2.3);
        dC[i] = Math.sin(phC) * env * 0.55;
    }

    // 3. Caja Vallenata — Quemao / Slap (crisp percussive hand-on-rim pop)
    const qLen = Math.floor(sr * 0.075);
    const cajaQuemao = ctx.createBuffer(1, qLen, sr);
    const dQ = cajaQuemao.getChannelData(0);
    let prevQ = 0, phQ = 0;
    for (let i = 0; i < qLen; i++) {
        const t = i / qLen;
        const w = Math.random() * 2 - 1;
        const bp = w - 0.68 * prevQ;
        prevQ = w;
        phQ += (2 * Math.PI * 390 * (1 - 0.28 * t)) / sr;
        const env = Math.min(1, i / (sr * 0.0018)) * Math.pow(1 - t, 2.9);
        dQ[i] = (bp * 0.62 + Math.sin(phQ) * 0.38) * env * 0.58;
    }

    // 4. Guacharaca — Raspeo Largo (authentic notched cane + metallic trinche scrape ~135ms)
    const glLen = Math.floor(sr * 0.135);
    const guaLargo = ctx.createBuffer(1, glLen, sr);
    const dGL = guaLargo.getChannelData(0);
    let prevGL = 0, prevGL2 = 0;
    for (let i = 0; i < glLen; i++) {
        const t = i / glLen;
        const w = Math.random() * 2 - 1;
        // High-pass metallic wire scrape
        const hp = w - 0.90 * prevGL;
        const hp2 = hp - 0.70 * prevGL2;
        prevGL = w;
        prevGL2 = hp;
        // 16 distinct cane notches modulated along the stroke
        const notches = 0.35 + 0.65 * Math.pow(Math.max(0, Math.sin(t * Math.PI * 16)), 1.6);
        const env = Math.min(1, i / (sr * 0.012)) * Math.pow(1 - t, 1.15);
        dGL[i] = hp2 * notches * env * 0.34;
    }

    // 5. Guacharaca — Raspeo Corto / Taca (~52ms snappy upbeat stroke)
    const gcLen = Math.floor(sr * 0.052);
    const guaCorto = ctx.createBuffer(1, gcLen, sr);
    const dGC = guaCorto.getChannelData(0);
    let prevGC = 0;
    for (let i = 0; i < gcLen; i++) {
        const t = i / gcLen;
        const w = Math.random() * 2 - 1;
        const hp = w - 0.92 * prevGC;
        prevGC = w;
        const notches = 0.45 + 0.55 * Math.sin(t * Math.PI * 9);
        const env = Math.min(1, i / (sr * 0.004)) * Math.pow(1 - t, 2.0);
        dGC[i] = hp * notches * env * 0.30;
    }

    // 6. Apagado / Chancleteo de Guitarra Marcante (percussive muted strings slap)
    const chLen = Math.floor(sr * 0.048);
    const chancleteo = ctx.createBuffer(1, chLen, sr);
    const dCh = chancleteo.getChannelData(0);
    let prevCh = 0;
    for (let i = 0; i < chLen; i++) {
        const t = i / chLen;
        const w = Math.random() * 2 - 1;
        const mid = (w - 0.4 * prevCh);
        prevCh = w;
        const env = Math.min(1, i / (sr * 0.002)) * Math.pow(1 - t, 3.2);
        dCh[i] = mid * env * 0.28;
    }

    gvPercBuffers = {
        ctx,
        cajaLow: cajaFondeao,
        cajaMid: cajaCantao,
        cajaSlap: cajaQuemao,
        guacharaca: guaLargo,
        guaCorto,
        chancleteo
    };

    // Opportunistically load custom real WAV/MP3 samples if user placed them in assets/samples/
    tryLoadOptionalLocalSamples(ctx);
    return gvPercBuffers;
}

function tryLoadOptionalLocalSamples(ctx) {
    if (typeof fetch !== 'function' || location.protocol === 'file:') return;
    const map = [
        ['cajaLow', 'assets/samples/caja-fondeao.wav'],
        ['cajaSlap', 'assets/samples/caja-quemao.wav'],
        ['guacharaca', 'assets/samples/guacharaca-largo.wav'],
        ['guaCorto', 'assets/samples/guacharaca-corto.wav']
    ];
    map.forEach(([key, url]) => {
        fetch(url)
            .then(r => (r.ok ? r.arrayBuffer() : null))
            .then(ab => (ab ? ctx.decodeAudioData(ab) : null))
            .then(decoded => { if (decoded && gvPercBuffers) gvPercBuffers[key] = decoded; })
            .catch(() => {});
    });
}

function triggerPercBuffer(buf, when, gain = 0.55) {
    if (!buf || !gvAudioCtx || !gvMasterGainNode) return;
    try {
        const src = gvAudioCtx.createBufferSource();
        src.buffer = buf;
        const g = gvAudioCtx.createGain();
        g.gain.value = Math.max(0.02, Math.min(0.95, gain));
        src.connect(g);
        g.connect(gvMasterGainNode);
        const safeT = Math.max(gvAudioCtx.currentTime + 0.004, when || gvAudioCtx.currentTime);
        src.start(safeT);
    } catch (_) {}
}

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
            const base = isMobileDevice() ? 0.92 : 0.80;
            const initGain = Math.max(0.15, Math.min(2.2, base * (gvMasterVolumePct / 100)));

            gvMasterGainNode = ctx.createGain();
            gvMasterGainNode.gain.value = initGain;

            // Warm acoustic guitar body EQ + gentle compressor to prevent clipping on chords
            const warmLow = ctx.createBiquadFilter();
            warmLow.type = 'lowshelf';
            warmLow.frequency.value = 180;
            warmLow.gain.value = 2.5;

            const presence = ctx.createBiquadFilter();
            presence.type = 'peaking';
            presence.frequency.value = 2600;
            presence.Q.value = 1.0;
            presence.gain.value = 2.0;

            const comp = ctx.createDynamicsCompressor();
            comp.threshold.value = -10;
            comp.knee.value = 12;
            comp.ratio.value = 3;
            comp.attack.value = 0.005;
            comp.release.value = 0.12;

            gvBodyEqNode = warmLow;
            warmLow.connect(presence);
            presence.connect(gvMasterGainNode);
            gvMasterGainNode.connect(comp);
            comp.connect(ctx.destination);

            buildVallenatoPercussionBuffers();
            gvAudioReady = true;
        }
        return true;
    } catch (_) {
        return false;
    }
}

function setGvGuitarPreset(preset) {
    gvGuitarSound = preset || 'nylon';
}

function playGuitarMidiNote(midi, durationSec = 0.75, velocity = 0.82, timeOffset = 0, presetOverride = null) {
    if (!gvAudioReady || !gvAudioCtx || typeof midi !== 'number') return;
    try {
        const ctx = gvAudioCtx;
        const buf = getGuitarBuffer(ctx, midi, presetOverride || gvGuitarSound);
        const src = ctx.createBufferSource();
        src.buffer = buf;

        const g = ctx.createGain();
        const startT = ctx.currentTime + Math.max(0, timeOffset);
        const dur = Math.max(0.12, Math.min(2.1, durationSec));
        const vel = Math.min(1, Math.max(0.12, velocity));

        g.gain.setValueAtTime(vel, startT);
        g.gain.setValueAtTime(vel, startT + dur * 0.72);
        g.gain.exponentialRampToValueAtTime(0.001, startT + dur + 0.22);

        src.connect(g);
        g.connect(gvBodyEqNode || gvMasterGainNode);
        src.start(startT);
        src.stop(startT + dur + 0.26);
    } catch (_) {}
}

function playGuitarChordMidis(midis, durationSec = 0.95, strumDelay = 0.024, direction = 'down', velocity = 0.75) {
    if (!Array.isArray(midis) || !midis.length) return;
    ensureGvAudioReady().then(ok => {
        if (!ok) return;
        const sorted = [...midis].sort((a, b) => (direction === 'up' ? b - a : a - b));
        sorted.forEach((m, i) => {
            playGuitarMidiNote(m, durationSec, velocity, i * strumDelay);
        });
    });
}

function playWarmBassNote(midi, durationSec = 0.48, velocity = 0.78) {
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
        lp.frequency.exponentialRampToValueAtTime(220, now + durationSec);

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
            if (gvMetroAccentEvery >= 0) {
                playMetroClick(gvMetroAccentEvery > 0 && beatNum === 1);
            }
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

function triggerAirePercussionStep(aireId, step, now, scale = 1.0) {
    if (!gvPercBuffers) return;
    if (aireId === 'merengue') {
        // 6/8 Merengue Vallenato (1-2-3, 4-5-6)
        if (step === 0) { triggerPercBuffer(gvPercBuffers.cajaLow, now, 0.72 * scale); triggerPercBuffer(gvPercBuffers.guacharaca, now, 0.50 * scale); }
        if (step === 2) { triggerPercBuffer(gvPercBuffers.cajaMid, now, 0.45 * scale); triggerPercBuffer(gvPercBuffers.guaCorto, now, 0.36 * scale); }
        if (step === 3) { triggerPercBuffer(gvPercBuffers.cajaSlap, now, 0.68 * scale); triggerPercBuffer(gvPercBuffers.guacharaca, now, 0.48 * scale); }
        if (step === 5) { triggerPercBuffer(gvPercBuffers.guaCorto, now, 0.38 * scale); }
    } else if (aireId === 'son') {
        // 2/4 Son Vallenato (profundo y cadencioso)
        if (step === 0) { triggerPercBuffer(gvPercBuffers.cajaLow, now, 0.76 * scale); triggerPercBuffer(gvPercBuffers.guacharaca, now, 0.44 * scale); }
        if (step === 1) { triggerPercBuffer(gvPercBuffers.guaCorto, now, 0.28 * scale); }
        if (step === 2) { triggerPercBuffer(gvPercBuffers.cajaSlap, now, 0.62 * scale); triggerPercBuffer(gvPercBuffers.guacharaca, now, 0.42 * scale); }
        if (step === 3) { triggerPercBuffer(gvPercBuffers.cajaMid, now, 0.46 * scale); }
    } else if (aireId === 'puya') {
        // 4/4 Puya Vallenata (rápida, seca y virtuosa)
        if (step === 0 || step === 4) triggerPercBuffer(gvPercBuffers.cajaLow, now, 0.74 * scale);
        if (step === 2 || step === 6) triggerPercBuffer(gvPercBuffers.cajaSlap, now, 0.72 * scale);
        if (step === 3 || step === 7) triggerPercBuffer(gvPercBuffers.cajaMid, now, 0.48 * scale);
        triggerPercBuffer(step % 2 === 0 ? gvPercBuffers.guacharaca : gvPercBuffers.guaCorto, now, (step % 2 === 0 ? 0.48 : 0.32) * scale);
    } else {
        // 4/4 Paseo Vallenato (típico: fondeao en 1, contratiempo en 2&, quemao en 2 y 4)
        if (step === 0) { triggerPercBuffer(gvPercBuffers.cajaLow, now, 0.72 * scale); triggerPercBuffer(gvPercBuffers.guacharaca, now, 0.48 * scale); }
        if (step === 2) { triggerPercBuffer(gvPercBuffers.cajaSlap, now, 0.62 * scale); triggerPercBuffer(gvPercBuffers.guaCorto, now, 0.34 * scale); }
        if (step === 3) { triggerPercBuffer(gvPercBuffers.cajaLow, now, 0.50 * scale); }
        if (step === 4) { triggerPercBuffer(gvPercBuffers.cajaMid, now, 0.56 * scale); triggerPercBuffer(gvPercBuffers.guacharaca, now, 0.46 * scale); }
        if (step === 6) { triggerPercBuffer(gvPercBuffers.cajaSlap, now, 0.64 * scale); triggerPercBuffer(gvPercBuffers.guaCorto, now, 0.36 * scale); }
        if (step === 7) { triggerPercBuffer(gvPercBuffers.guaCorto, now, 0.28 * scale); }
    }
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

            // 1. Caja Vallenata + Guacharaca
            if (gvBackingLayers.drums) {
                triggerAirePercussionStep(gvBackingAire, stepInBar, now, 1.0);
            }

            // 2. Bajo Vallenato (cálido y redondo)
            if (gvBackingLayers.bass) {
                if (stepInBar === 0) {
                    playWarmBassNote(voicing.bass, 0.48, 0.85);
                } else if ((stepsPerBar === 8 && (stepInBar === 3 || stepInBar === 4))
                    || (stepsPerBar === 6 && stepInBar === 4)
                    || (stepsPerBar === 4 && stepInBar === 3)) {
                    playWarmBassNote(stepInBar === 3 && stepsPerBar === 8 ? voicing.bass : voicing.fifth, 0.32, 0.72);
                }
            }

            // 3. Guitarra Marcante Realista (rasgueo cuerda por cuerda + apagado/chancleteo)
            if (gvBackingLayers.chords) {
                if (stepsPerBar === 8) {
                    if (stepInBar === 1 || stepInBar === 3 || stepInBar === 7) {
                        playGuitarChordMidis(voicing.chord, 0.24, 0.012, 'up', 0.44);
                    } else if (stepInBar === 5) {
                        playGuitarChordMidis(voicing.chord, 0.26, 0.014, 'down', 0.48);
                    } else if (stepInBar === 2 || stepInBar === 6) {
                        if (gvPercBuffers) triggerPercBuffer(gvPercBuffers.chancleteo, now, 0.55);
                    }
                } else if (stepsPerBar === 6) {
                    if (stepInBar === 1) playGuitarChordMidis(voicing.chord, 0.22, 0.012, 'down', 0.46);
                    if (stepInBar === 2 || stepInBar === 5) playGuitarChordMidis(voicing.chord, 0.20, 0.011, 'up', 0.40);
                    if (stepInBar === 3 && gvPercBuffers) triggerPercBuffer(gvPercBuffers.chancleteo, now, 0.58);
                } else {
                    if (stepInBar === 1) playGuitarChordMidis(voicing.chord, 0.32, 0.016, 'down', 0.48);
                    if (stepInBar === 2 && gvPercBuffers) triggerPercBuffer(gvPercBuffers.chancleteo, now, 0.52);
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

// --- CAJA Y GUACHARACA SINCRONIZADAS CON UN COMPÁS DE PARTITURA ---
function scheduleSyncedVallenatoPercussion(aireId, barMs) {
    if (!gvPercBuffers) buildVallenatoPercussionBuffers();
    if (!gvPercBuffers || !gvAudioCtx) return;

    const steps = aireId === 'merengue' ? 6 : aireId === 'son' ? 4 : 8;
    const stepMs = barMs / steps;
    for (let s = 0; s < steps; s++) {
        setTimeout(() => {
            if (!gvSongPlaying || !gvAudioCtx) return;
            triggerAirePercussionStep(aireId, s, gvAudioCtx.currentTime, 0.72);
        }, s * stepMs);
    }
}

// --- GLOBAL CAPTURE UNLOCK ON FIRST USER GESTURE ---
if (typeof document !== 'undefined') {
    const unlockOnce = () => { if (!gvAudioReady) ensureGvAudioReady(); };
    ['pointerdown', 'touchstart', 'click'].forEach(ev => {
        document.addEventListener(ev, unlockOnce, { capture: true, passive: true, once: true });
    });
}
