// --- GUITARRA VALLENATA: MOTOR DE AUDIO 100% OFFLINE (GUITARRA + BASE VALLENATA + METRÓNOMO) ---

let gvAudioReady = false;
let gvMasterGain = null;
let gvGuitarBus = null;
let gvBackingBus = null;
let gvGuitarSynth = null;
let gvGuitarSound = 'nylon'; // 'nylon' | 'steel' | 'electric'
let gvBackingGuitar = null;
let gvBassSynth = null;
let gvMetroAccent = null;
let gvMetroClick = null;
let gvMetroVol = null;
let gvDrumBuffers = null;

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
let gvSongEventIndex = 0;
let gvSongBpm = 135;
let gvBeatCounterVisible = true;

function isMobileDevice() {
    return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '') || window.innerWidth < 768;
}

function setGvMasterVolume(pct) {
    const clamped = Math.max(25, Math.min(200, Math.round(Number(pct) || 100)));
    gvMasterVolumePct = clamped;
    try { localStorage.setItem('gvMasterVol', String(clamped)); } catch (_) {}
    if (gvMasterGain && gvMasterGain.gain) {
        const base = isMobileDevice() ? 0.85 : 0.72;
        const target = Math.max(0.15, Math.min(2.2, base * (clamped / 100)));
        try { gvMasterGain.gain.rampTo(target, 0.04); } catch (_) { gvMasterGain.gain.value = target; }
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

function buildVallenatoPercussionBuffers() {
    if (gvDrumBuffers) return gvDrumBuffers;
    try {
        const ctx = Tone.context && (Tone.context.rawContext || Tone.context._context || Tone.context);
        if (!ctx || typeof ctx.createBuffer !== 'function') return null;
        const sr = ctx.sampleRate || 44100;

        // 1. Caja Vallenata (Open low-mid membrane thump: 155 Hz -> 82 Hz)
        const cajaLowLen = Math.floor(sr * 0.11);
        const cajaLow = ctx.createBuffer(1, cajaLowLen, sr);
        const dLow = cajaLow.getChannelData(0);
        let ph1 = 0;
        for (let i = 0; i < cajaLowLen; i++) {
            const t = i / cajaLowLen;
            const freq = 155 * Math.pow(0.52, t * 1.3);
            ph1 += (2 * Math.PI * freq) / sr;
            const env = Math.min(1, i / (sr * 0.004)) * Math.pow(1 - t, 2.0);
            dLow[i] = Math.sin(ph1) * env * 0.48;
        }

        // 2. Caja Vallenata (Quemao / Slap crisp pop)
        const cajaSlapLen = Math.floor(sr * 0.055);
        const cajaSlap = ctx.createBuffer(1, cajaSlapLen, sr);
        const dSlap = cajaSlap.getChannelData(0);
        let prevS = 0, ph2 = 0;
        for (let i = 0; i < cajaSlapLen; i++) {
            const t = i / cajaSlapLen;
            const white = Math.random() * 2 - 1;
            const hp = white - 0.72 * prevS;
            prevS = white;
            ph2 += (2 * Math.PI * 340 * (1 - 0.35 * t)) / sr;
            const env = Math.min(1, i / (sr * 0.002)) * Math.pow(1 - t, 3.2);
            dSlap[i] = (hp * 0.55 + Math.sin(ph2) * 0.45) * env * 0.42;
        }

        // 3. Guacharaca (Raspado metálico característico del vallenato!)
        const guaLen = Math.floor(sr * 0.068);
        const guacharaca = ctx.createBuffer(1, guaLen, sr);
        const dGua = guacharaca.getChannelData(0);
        let prevG = 0;
        for (let i = 0; i < guaLen; i++) {
            const t = i / guaLen;
            const white = Math.random() * 2 - 1;
            const hp = white - 0.91 * prevG;
            prevG = white;
            // Ribbed scrape modulation (simulates comb scraping ribs of guacharaca)
            const ribs = 0.55 + 0.45 * Math.sin(t * Math.PI * 14);
            const env = Math.min(1, i / (sr * 0.006)) * Math.pow(1 - t, 1.5);
            dGua[i] = hp * ribs * env * 0.24;
        }

        gvDrumBuffers = { ctx, cajaLow, cajaSlap, guacharaca };
        return gvDrumBuffers;
    } catch (_) {
        return null;
    }
}

function triggerPercBuffer(buf, when, gain = 0.55) {
    if (!buf || !gvDrumBuffers || !gvDrumBuffers.ctx) return;
    try {
        const ctx = gvDrumBuffers.ctx;
        const src = ctx.createBufferSource();
        src.buffer = buf;
        const g = ctx.createGain();
        g.gain.value = Math.max(0.02, Math.min(0.85, gain * (gvMasterVolumePct / 100)));
        src.connect(g);
        g.connect(ctx.destination);
        const safeT = Math.max(ctx.currentTime + 0.005, when || ctx.currentTime);
        src.start(safeT);
    } catch (_) {}
}

function createGuitarSynth(preset = 'nylon') {
    if (gvGuitarSynth) {
        try { gvGuitarSynth.dispose(); } catch (_) {}
    }
    const presets = {
        nylon: {
            oscillator: { type: 'triangle' },
            envelope: { attack: 0.006, decay: 0.55, sustain: 0.14, release: 0.9 },
            filter: { Q: 1.2, type: 'lowpass', rolloff: -12 },
            filterEnvelope: { attack: 0.005, decay: 0.28, sustain: 0.22, release: 0.7, baseFrequency: 320, octaves: 3.1 }
        },
        steel: {
            oscillator: { type: 'sawtooth' },
            envelope: { attack: 0.004, decay: 0.45, sustain: 0.16, release: 0.85 },
            filter: { Q: 1.8, type: 'lowpass', rolloff: -12 },
            filterEnvelope: { attack: 0.003, decay: 0.24, sustain: 0.28, release: 0.65, baseFrequency: 420, octaves: 3.8 }
        },
        electric: {
            oscillator: { type: 'fmsine', modulationIndex: 2.2, harmonicity: 2 },
            envelope: { attack: 0.005, decay: 0.42, sustain: 0.24, release: 0.75 },
            filter: { Q: 1.4, type: 'lowpass', rolloff: -12 },
            filterEnvelope: { attack: 0.004, decay: 0.22, sustain: 0.35, release: 0.55, baseFrequency: 520, octaves: 3.3 }
        }
    };
    const cfg = presets[preset] || presets.nylon;
    gvGuitarSynth = new Tone.PolySynth(Tone.MonoSynth, cfg).connect(gvGuitarBus);
    gvGuitarSynth.maxPolyphony = 12;
    gvGuitarSynth.volume.value = preset === 'steel' ? -5 : -2;
}

async function ensureGvAudioReady() {
    if (typeof Tone === 'undefined') return false;
    try {
        await Tone.start();
        if (Tone.context && Tone.context.state !== 'running') {
            await Tone.context.resume();
        }
    } catch (_) {}

    if (!gvAudioReady) {
        const base = isMobileDevice() ? 0.85 : 0.72;
        const initGain = Math.max(0.15, Math.min(2.2, base * (gvMasterVolumePct / 100)));
        if (isMobileDevice()) {
            gvMasterGain = new Tone.Gain(initGain).toDestination();
            gvGuitarBus = gvMasterGain;
            gvBackingBus = gvMasterGain;
        } else {
            const limiter = new Tone.Limiter(-1.5).toDestination();
            gvMasterGain = new Tone.Gain(initGain).connect(limiter);
            const eq = new Tone.EQ3({ low: 1, mid: 0.5, high: 1.5, lowFrequency: 180, highFrequency: 4200 }).connect(gvMasterGain);
            gvGuitarBus = eq;
            gvBackingBus = gvMasterGain;
        }

        createGuitarSynth(gvGuitarSound);

        gvBackingGuitar = new Tone.PolySynth(Tone.Synth, {
            oscillator: { type: 'triangle' },
            envelope: { attack: 0.008, decay: 0.22, sustain: 0.08, release: 0.28 }
        }).connect(gvBackingBus);
        gvBackingGuitar.volume.value = -9;

        gvBassSynth = new Tone.MonoSynth({
            oscillator: { type: 'triangle' },
            envelope: { attack: 0.01, decay: 0.35, sustain: 0.3, release: 0.3 },
            filter: { type: 'lowpass', frequency: 420 }
        }).connect(gvBackingBus);
        gvBassSynth.volume.value = -5;

        gvMetroVol = new Tone.Volume(0).connect(gvMasterGain);
        gvMetroAccent = new Tone.MembraneSynth({ pitchDecay: 0.01, octaves: 3, envelope: { attack: 0.001, decay: 0.06, sustain: 0 } }).connect(gvMetroVol);
        gvMetroClick = new Tone.MembraneSynth({ pitchDecay: 0.01, octaves: 2, envelope: { attack: 0.001, decay: 0.045, sustain: 0 } }).connect(gvMetroVol);

        buildVallenatoPercussionBuffers();
        gvAudioReady = true;
    }
    return true;
}

function setGvGuitarPreset(preset) {
    gvGuitarSound = preset || 'nylon';
    if (gvAudioReady) createGuitarSynth(gvGuitarSound);
}

function playGuitarMidiNote(midi, durationSec = 0.55, velocity = 0.82, timeOffset = 0) {
    if (!gvAudioReady || !gvGuitarSynth || typeof midi !== 'number') return;
    const noteName = midiToNote(midi, false, true);
    const t = Tone.now() + Math.max(0, timeOffset);
    try {
        gvGuitarSynth.triggerAttackRelease(noteName, Math.max(0.08, durationSec), t, Math.min(1, Math.max(0.15, velocity)));
    } catch (_) {}
}

function playGuitarChordMidis(midis, durationSec = 0.9, strumDelay = 0.028) {
    if (!Array.isArray(midis) || !midis.length) return;
    ensureGvAudioReady().then(ok => {
        if (!ok) return;
        const sorted = [...midis].sort((a, b) => a - b);
        sorted.forEach((m, i) => {
            playGuitarMidiNote(m, durationSec, 0.78, i * strumDelay);
        });
    });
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
                const isAcc = gvMetroAccentEvery > 0 && beatNum === 1;
                try {
                    if (isAcc) gvMetroAccent.triggerAttackRelease('C5', '32n');
                    else gvMetroClick.triggerAttackRelease('G4', '32n');
                } catch (_) {}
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

// --- BASE VALLENATA (PASEO, MERENGUE, SON, PUYA) ---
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
            const now = Tone.context.rawContext ? Tone.context.rawContext.currentTime : Tone.now();

            // Percussion (Caja + Guacharaca)
            if (gvBackingLayers.drums && gvDrumBuffers) {
                if (gvBackingAire === 'merengue') {
                    // 6/8 Merengue
                    if (stepInBar === 0) triggerPercBuffer(gvDrumBuffers.cajaLow, now, 0.72);
                    if (stepInBar === 3) triggerPercBuffer(gvDrumBuffers.cajaSlap, now, 0.65);
                    if (stepInBar === 0 || stepInBar === 2 || stepInBar === 3 || stepInBar === 5) {
                        triggerPercBuffer(gvDrumBuffers.guacharaca, now, stepInBar === 0 || stepInBar === 3 ? 0.52 : 0.3);
                    }
                } else if (gvBackingAire === 'son') {
                    // 2/4 Son
                    if (stepInBar === 0) triggerPercBuffer(gvDrumBuffers.cajaLow, now, 0.75);
                    if (stepInBar === 2) triggerPercBuffer(gvDrumBuffers.cajaSlap, now, 0.60);
                    if (stepInBar % 2 === 0) triggerPercBuffer(gvDrumBuffers.guacharaca, now, 0.42);
                } else if (gvBackingAire === 'puya') {
                    // 4/4 Puya (fast & punchy)
                    if (stepInBar === 0 || stepInBar === 4) triggerPercBuffer(gvDrumBuffers.cajaLow, now, 0.75);
                    if (stepInBar === 2 || stepInBar === 6) triggerPercBuffer(gvDrumBuffers.cajaSlap, now, 0.72);
                    triggerPercBuffer(gvDrumBuffers.guacharaca, now, stepInBar % 2 === 0 ? 0.48 : 0.28);
                } else {
                    // 4/4 Paseo Vallenato
                    if (stepInBar === 0 || stepInBar === 3 || stepInBar === 4) triggerPercBuffer(gvDrumBuffers.cajaLow, now, stepInBar === 3 ? 0.48 : 0.70);
                    if (stepInBar === 2 || stepInBar === 6) triggerPercBuffer(gvDrumBuffers.cajaSlap, now, 0.62);
                    if (stepInBar % 2 === 0 || stepInBar === 7) triggerPercBuffer(gvDrumBuffers.guacharaca, now, stepInBar % 2 === 0 ? 0.48 : 0.26);
                }
            }

            // Bass (Bajo Vallenato: tónica en 1, 5.ª en 3 o anticipada)
            if (gvBackingLayers.bass && gvBassSynth) {
                try {
                    if (stepInBar === 0) {
                        gvBassSynth.triggerAttackRelease(midiToNote(voicing.bass, false, true), '4n');
                    } else if ((stepsPerBar === 8 && stepInBar === 4) || (stepsPerBar === 6 && stepInBar === 4) || (stepsPerBar === 4 && stepInBar === 3)) {
                        gvBassSynth.triggerAttackRelease(midiToNote(voicing.fifth, false, true), '8n');
                    }
                } catch (_) {}
            }

            // Guitarra Marcante (Acordes en contratiempo / apagado)
            if (gvBackingLayers.chords && gvBackingGuitar) {
                const playChordStep = (stepsPerBar === 8 && (stepInBar === 1 || stepInBar === 3 || stepInBar === 5 || stepInBar === 7))
                    || (stepsPerBar === 6 && (stepInBar === 1 || stepInBar === 2 || stepInBar === 5))
                    || (stepsPerBar === 4 && (stepInBar === 1 || stepInBar === 2));
                if (playChordStep) {
                    const notes = voicing.chord.map(m => midiToNote(m, false, true));
                    try { gvBackingGuitar.triggerAttackRelease(notes, '16n'); } catch (_) {}
                }
            }

            // Visual Beat Counter
            const beatDisplay = gvBackingAire === 'merengue' ? (stepInBar + 1) : Math.floor(stepInBar / 2) + 1;
            updateVisualBeatCounter(beatDisplay, beatsPerBar, `${aire.short} · ${formatChordDisplay(chordSym, window.gvNamingMode || 'american')}`);

            // Highlight active rhythm step if on Rhythms tab
            document.querySelectorAll('.strum-step-pill').forEach((el, idx) => {
                el.classList.toggle('strum-step-active', idx === stepInBar);
            });

            gvBackingStep++;
            const stepMs = gvBackingAire === 'merengue'
                ? (60 / curBpm) * 1000 / 2
                : (60 / curBpm) * 1000 / 2;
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

// --- GLOBAL CAPTURE UNLOCK ON FIRST USER GESTURE ---
if (typeof document !== 'undefined') {
    const unlockOnce = () => {
        if (!gvAudioReady) ensureGvAudioReady();
    };
    ['pointerdown', 'touchstart', 'click'].forEach(ev => {
        document.addEventListener(ev, unlockOnce, { capture: true, passive: true, once: true });
    });
}


// --- CAJA Y GUACHARACA SINCRONIZADAS CON UN COMPÁS DE PARTITURA ---
function scheduleSyncedVallenatoPercussion(aireId, barMs, numBeats = 4) {
    if (!gvDrumBuffers || !gvDrumBuffers.ctx) buildVallenatoPercussionBuffers();
    if (!gvDrumBuffers || !gvDrumBuffers.ctx) return;

    const steps = aireId === 'merengue' ? 6 : aireId === 'son' ? 4 : 8;
    const stepMs = barMs / steps;
    for (let s = 0; s < steps; s++) {
        setTimeout(() => {
            if (!gvSongPlaying) return;
            const now = gvDrumBuffers.ctx.currentTime;
            if (aireId === 'merengue') {
                if (s === 0) triggerPercBuffer(gvDrumBuffers.cajaLow, now, 0.52);
                if (s === 3) triggerPercBuffer(gvDrumBuffers.cajaSlap, now, 0.46);
                if (s === 0 || s === 2 || s === 3 || s === 5) triggerPercBuffer(gvDrumBuffers.guacharaca, now, 0.34);
            } else if (aireId === 'son') {
                if (s === 0) triggerPercBuffer(gvDrumBuffers.cajaLow, now, 0.55);
                if (s === 2) triggerPercBuffer(gvDrumBuffers.cajaSlap, now, 0.45);
                if (s % 2 === 0) triggerPercBuffer(gvDrumBuffers.guacharaca, now, 0.32);
            } else if (aireId === 'puya') {
                if (s === 0 || s === 4) triggerPercBuffer(gvDrumBuffers.cajaLow, now, 0.55);
                if (s === 2 || s === 6) triggerPercBuffer(gvDrumBuffers.cajaSlap, now, 0.52);
                triggerPercBuffer(gvDrumBuffers.guacharaca, now, s % 2 === 0 ? 0.36 : 0.22);
            } else {
                // Paseo 4/4
                if (s === 0 || s === 3 || s === 4) triggerPercBuffer(gvDrumBuffers.cajaLow, now, s === 3 ? 0.36 : 0.50);
                if (s === 2 || s === 6) triggerPercBuffer(gvDrumBuffers.cajaSlap, now, 0.45);
                if (s % 2 === 0 || s === 7) triggerPercBuffer(gvDrumBuffers.guacharaca, now, s % 2 === 0 ? 0.35 : 0.20);
            }
        }, s * stepMs);
    }
}
