// --- GUITARRA VALLENATA: VISTAS PRINCIPALES Y REPRODUCTOR DE PARTITURAS ---

const gvState = {
    activeTab: 'repertoire', // 'repertoire' | 'rhythms' | 'scales' | 'guided' | 'ear-trainer'
    selectedSongId: null,
    selectedTrackIdx: 0,
    mutedTracks: new Set(),
    viewMode: 'both',        // 'both' | 'tab' | 'staff'
    transpose: 0,            // -6 .. +6 semitones
    capo: 0,                 // 0 .. 7 fret capo
    speedPct: 100,           // 50 .. 125 %
    scoreZoom: (() => { try { const z = parseInt(localStorage.getItem('gvScoreZoom'), 10); return (!isNaN(z) && z >= 70 && z <= 150) ? z : 100; } catch (_) { return 100; } })(),
    scoreLayout: (() => { try { return localStorage.getItem('gvScoreLayout') || 'page'; } catch (_) { return 'page'; } })(), // 'page' (sin scroll vertical) | 'list'
    showFretboard: (() => { try { const v = localStorage.getItem('gvShowFretboard'); return v === null ? true : v === 'true'; } catch (_) { return true; } })(),
    pinFretboard: (() => { try { return localStorage.getItem('gvPinFretboard') === 'true'; } catch (_) { return false; } })(),
    catalogOpen: false,      // Collapsed by default so the score & fretboard are IMMEDIATELY visible!
    songControlsOpen: false, // Collapsed by default on mobile so fretboard + score show immediately!
    muteGuide: false,        // true = silencia guitarra puntera (Modo Solo Pista)
    syncBajo: true,          // Bajo adaptado a la armonía del tema/XML
    syncMarcante: false,     // Guitarra marcante adaptada a la armonía
    syncCaja: false,         // Caja vallenata sincronizada
    syncGuacha: false,       // Guacharaca sincronizada
    loopAutoRamp: false,     // +5% speed every 2 loop passes
    loopPassCount: 0,
    atrilMode: false,        // Fullscreen stand mode for mobile/desktop
    filterAire: 'all',
    filterDiff: 'all',
    searchQuery: '',
    sectionRange: 'all',     // 'all' or index in song.sections
    loopA: null,
    loopB: null,
    settingLoopMode: null,   // null | 'A' | 'B'
    activeMeasureIdx: 0,
    stepColIdx: 0,
    countIn: true,

    // Rhythms view
    selectedAire: 'paseo',
    selectedProgIdx: 0,

    // Scales view
    selectedScaleId: 'thirds',
    selectedScaleKey: 'F',
    selectedScaleZone: 'zone1',
    scalePlaying: false,
    scaleTimer: null,

    // Guided mode
    guidedActive: false,
    guidedStage: 0,          // 0..3
    guidedMinutes: 15,
    guidedRemainingSec: 900,
    guidedClockId: null,

    // Ear trainer
    earCategory: 'all',
    earScore: 0,
    earAttempts: 0,
    earCurrentQ: null,
    earAnswered: false
};

window.gvNamingMode = 'american';
window.gvAllSongs = [];

function getActiveSong() {
    return window.gvAllSongs.find(s => s.id === gvState.selectedSongId) || window.gvAllSongs[0] || null;
}

function getEffectiveSongBpm(song) {
    const base = (song && song.tempo) || 120;
    return Math.max(40, Math.min(240, Math.round(base * (gvState.speedPct / 100))));
}

function getMeasuresPerPage() {
    if (window.innerWidth < 768) return gvState.scoreZoom >= 120 ? 1 : 2;
    return gvState.scoreZoom >= 120 ? 2 : 4;
}

function getVisibleBarRange(song) {
    if (!song || !song.tracks[0]) return { start: 0, end: 0 };
    const total = song.tracks[0].measures.length;
    let secStart = 0, secEnd = Math.max(0, total - 1);
    if (gvState.sectionRange !== 'all' && song.sections && song.sections.length) {
        const idx = parseInt(gvState.sectionRange, 10);
        const sec = song.sections[idx];
        if (sec) {
            const nextSec = song.sections[idx + 1];
            secStart = sec.barIndex;
            secEnd = nextSec ? Math.max(secStart, nextSec.barIndex - 1) : (total - 1);
        }
    }
    if (gvState.scoreLayout === 'page') {
        const perPage = getMeasuresPerPage();
        const clampedActive = Math.max(secStart, Math.min(secEnd, gvState.activeMeasureIdx));
        const pageIdx = Math.floor((clampedActive - secStart) / perPage);
        const pStart = secStart + pageIdx * perPage;
        const pEnd = Math.min(secEnd, pStart + perPage - 1);
        return { start: pStart, end: pEnd, secStart, secEnd, pageIdx, totalPages: Math.ceil((secEnd - secStart + 1) / perPage), perPage };
    }
    return { start: secStart, end: secEnd, secStart, secEnd, pageIdx: 0, totalPages: 1, perPage: secEnd - secStart + 1 };
}

function ensureMeasureVisibleOnPage(song, measureIdx) {
    if (gvState.scoreLayout !== 'page' || !song) return;
    const card = document.querySelector(`.gv-measure-card[data-measure-idx="${measureIdx}"]`);
    if (!card) {
        renderScoreOnly(song);
    }
}

function renderScoreOnly(song) {
    const scoreContainer = document.querySelector('#song-score-container');
    if (!scoreContainer || !song) return;
    const rng = getVisibleBarRange(song);
    const pagerEl = document.getElementById('song-pager-info');
    if (pagerEl && gvState.scoreLayout === 'page') {
        pagerEl.textContent = `Pág. ${rng.pageIdx + 1}/${rng.totalPages} (c.${rng.start + 1}–${rng.end + 1})`;
    }
    renderSongScoreGrid(scoreContainer, song, {
        trackIdx: gvState.selectedTrackIdx,
        startBar: rng.start,
        endBar: rng.end,
        viewMode: gvState.viewMode,
        transpose: gvState.transpose,
        capo: gvState.capo,
        scoreZoom: gvState.scoreZoom,
        noVerticalScroll: gvState.scoreLayout === 'page',
        loopA: gvState.loopA,
        loopB: gvState.loopB,
        activeMeasureIdx: gvState.activeMeasureIdx,
        onMeasureClick: (mIdx) => {
            if (gvState.settingLoopMode === 'A') {
                gvState.loopA = mIdx; gvState.settingLoopMode = 'B';
                renderRepertoireView(); updateStickyPlaybackBar(); return;
            }
            if (gvState.settingLoopMode === 'B') {
                gvState.loopB = mIdx; gvState.settingLoopMode = null;
                renderRepertoireView(); updateStickyPlaybackBar(); return;
            }
            gvState.activeMeasureIdx = mIdx;
            gvState.stepColIdx = 0;
            highlightActiveMeasureCard(mIdx, 0, gvState.scoreLayout !== 'page');
            updateFretboardForColumn(song, mIdx, 0);
            updateStickyPlaybackBar();
        },
        onNoteClick: (mIdx, cIdx) => {
            gvState.activeMeasureIdx = mIdx;
            gvState.stepColIdx = cIdx;
            highlightActiveMeasureCard(mIdx, cIdx, gvState.scoreLayout !== 'page');
            updateFretboardForColumn(song, mIdx, cIdx);
            updateStickyPlaybackBar();
            const tr = song.tracks[gvState.selectedTrackIdx] || song.tracks[0];
            const cols = tr && tr.measures[mIdx] ? groupMeasureColumns(tr.measures[mIdx]) : [];
            const col = cols[cIdx];
            if (col) {
                const midis = col.notes.filter(n => !n.r && typeof n.m === 'number').map(n => n.m + gvState.transpose);
                if (midis.length) playGuitarChordMidis(midis, 1.0, 0.014);
            }
        }
    });
    highlightScoreNote(gvState.activeMeasureIdx, gvState.stepColIdx);
}

// --- SONG PLAYBACK ENGINE (HARDWARE AUDIO CLOCK LOOKAHEAD — ZERO DRIFT, ZERO STUTTER) ---
let gvSchedulerInterval = null;
let gvVisualRafId = null;
let gvVisualQueue = [];
let gvBeatQueue = [];

let gvWakeLockSentinel = null;

async function requestGvWakeLock() {
    try {
        if (navigator.wakeLock && typeof navigator.wakeLock.request === 'function') {
            gvWakeLockSentinel = await navigator.wakeLock.request('screen');
        }
    } catch (_) {}
}

function releaseGvWakeLock() {
    try {
        if (gvWakeLockSentinel) {
            gvWakeLockSentinel.release().catch(() => {});
            gvWakeLockSentinel = null;
        }
    } catch (_) {}
}

function setScoreLayoutMode(mode) {
    gvState.scoreLayout = mode === 'list' ? 'list' : 'page';
    document.body.classList.toggle('gv-layout-page', gvState.scoreLayout === 'page');
    try { localStorage.setItem('gvScoreLayout', gvState.scoreLayout); } catch (_) {}
    const sel = document.getElementById('score-layout-selector');
    if (sel && sel.value !== gvState.scoreLayout) sel.value = gvState.scoreLayout;
    if (gvState.activeTab === 'repertoire') renderRepertoireView();
}

function setMobilePlayFullscreen(active) {
    const isSmall = typeof window !== 'undefined' && window.innerWidth < 1024;
    const on = Boolean(active && isSmall);
    document.body.classList.toggle('gv-mobile-playing', on);
    document.body.classList.toggle('gv-layout-page', gvState.scoreLayout === 'page');
    if (on) {
        window.scrollTo({ top: 0, behavior: 'instant' in window ? 'instant' : 'auto' });
    }
}

function stopSongPlayback() {
    gvSongPlaying = false;
    setMobilePlayFullscreen(false);
    releaseGvWakeLock();
    if (gvSongTimerId) { clearTimeout(gvSongTimerId); gvSongTimerId = null; }
    if (gvSchedulerInterval) { clearInterval(gvSchedulerInterval); gvSchedulerInterval = null; }
    if (gvVisualRafId) { cancelAnimationFrame(gvVisualRafId); gvVisualRafId = null; }
    gvVisualQueue = [];
    gvBeatQueue = [];
    if (typeof stopAllScheduledAudioNodes === 'function') stopAllScheduledAudioNodes();
    const cbEl = document.getElementById('fb-bar-chord-beat');
    if (cbEl) cbEl.classList.add('hidden');
    updatePlaybackButtonsUI();
    updateVisualBeatCounter(0, 4);
}

function updatePlaybackButtonsUI() {
    const icon = gvSongPlaying ? '⏹️' : '▶️';
    const fbBtn = document.getElementById('free-bar-play-btn');
    if (fbBtn) {
        fbBtn.textContent = icon;
        fbBtn.classList.toggle('active-toggle', gvSongPlaying);
    }
}

function updatePlaybackBarPositionFast(song, measureIdx) {
    if (!song) return;
    const posEl = document.getElementById('fb-bar-pos');
    const slider = document.getElementById('song-timeline-slider');
    const isLoop = gvState.loopA !== null && gvState.loopB !== null;
    if (posEl && !isLoop) {
        posEl.textContent = `c.${measureIdx + 1}/${song.totalMeasures}`;
    }
    if (slider && String(slider.value) !== String(measureIdx)) {
        slider.value = String(measureIdx);
    }
}

function updateFretboardForColumn(song, measureIdx, colIdx) {
    const fbEl = document.getElementById('song-live-fretboard');
    if (!fbEl || !song) return;
    fbEl.classList.toggle('hidden', !gvState.showFretboard);
    // Only pin sticky in 'list' mode; in 'page' (Sin Scroll) mode normal flow prevents ANY overlap over measure 1!
    const shouldPin = gvState.showFretboard && gvState.pinFretboard && gvState.scoreLayout === 'list';
    fbEl.classList.toggle('gv-fretboard-pinned', shouldPin);
    if (!gvState.showFretboard) return;
    const track = song.tracks[gvState.selectedTrackIdx] || song.tracks[0];
    const measure = track && track.measures[measureIdx];
    if (!measure) return;

    const cols = groupMeasureColumns(measure);
    const col = cols[colIdx] || cols[0];
    const activePos = [];
    const ghostPos = [];

    // All notes in this measure as soft reference
    cols.forEach(c => {
        c.notes.filter(n => !n.r).forEach(n => {
            const sf = transposeStringFret(n.s || 1, n.f || 0, gvState.transpose, track.tuning);
            ghostPos.push({ s: sf.s, f: sf.f });
        });
    });

    if (col) {
        col.notes.filter(n => !n.r).forEach(n => {
            const sf = transposeStringFret(n.s || 1, n.f || 0, gvState.transpose, track.tuning);
            const midi = typeof n.m === 'number' ? (n.m + gvState.transpose) : (track.tuning[sf.s - 1] + sf.f);
            activePos.push({ s: sf.s, f: sf.f, m: midi, isPrimary: true });
        });
    }

    renderGuitarFretboard(fbEl, {
        activePositions: activePos,
        ghostPositions: ghostPos,
        capo: gvState.capo,
        namingMode: window.gvNamingMode,
        preferFlat: (measure.k || 0) < 0,
        title: `Diapasón en vivo · ${song.title} (Compás ${measure.n}${gvState.capo ? ` · Capo ${gvState.capo}` : ''})`
    });
}

/**
 * Expands measure playback sequence honoring Guitar Pro repeat barlines (||: ... :||) and 1st/2nd endings!
 */
function buildSongPlaybackSequence(measures, startIdx, endIdx) {
    const seq = [];
    let i = startIdx;
    let repStart = startIdx;
    const repeated = new Set();
    let safety = 0;

    while (i <= endIdx && safety < 1200) {
        safety++;
        const m = measures[i];
        if (!m) break;
        if (m.rs) repStart = i;
        if (m.end === '1' && repeated.has(repStart)) {
            while (i <= endIdx && measures[i] && measures[i].end === '1') i++;
            continue;
        }
        seq.push(i);
        if (m.re && !repeated.has(repStart)) {
            repeated.add(repStart);
            i = Math.max(startIdx, repStart);
            continue;
        }
        i++;
    }
    return seq.length ? seq : [startIdx];
}

function playSongFromMeasure(startBarIdx = gvState.activeMeasureIdx) {
    const song = getActiveSong();
    if (!song || !song.tracks.length) return;

    ensureGvAudioReady().then(ok => {
        if (!ok || !gvAudioCtx) return;
        stopGvBackingTrack();
        stopSongPlayback();

        gvSongPlaying = true;
        setMobilePlayFullscreen(true);
        requestGvWakeLock();
        updatePlaybackButtonsUI();
        gvAwardXP(10, 'song', song.id);

        const mainTrack = song.tracks[gvState.selectedTrackIdx] || song.tracks[0];
        const range = getVisibleBarRange(song);
        const isLoop = gvState.loopA !== null && gvState.loopB !== null;
        const loopStart = isLoop ? Math.min(gvState.loopA, gvState.loopB) : (range.secStart ?? 0);
        const loopEnd = isLoop ? Math.max(gvState.loopA, gvState.loopB) : (range.secEnd ?? (mainTrack.measures.length - 1));

        const playSeq = isLoop
            ? Array.from({ length: loopEnd - loopStart + 1 }, (_, k) => loopStart + k)
            : buildSongPlaybackSequence(mainTrack.measures, loopStart, loopEnd);

        let seqPos = Math.max(0, playSeq.indexOf(Math.max(loopStart, Math.min(loopEnd, startBarIdx))));
        let lastChordSym = song.key || 'C';
        let playbackFinishedAt = null;

        // Anchor timeline to hardware AudioContext clock (+60ms initial buffer)
        let nextBarAudioTime = gvAudioCtx.currentTime + 0.06;

        // Optional count-in scheduled directly on hardware audio clock
        if (gvState.countIn) {
            const m0 = mainTrack.measures[playSeq[seqPos]] || { b: 4 };
            const countBeats = m0.b || 4;
            const beatSec = 60 / getEffectiveSongBpm(song);
            for (let i = 0; i < countBeats; i++) {
                const bt = nextBarAudioTime + i * beatSec;
                playMetroClick(i === 0, bt);
                gvBeatQueue.push({ t: bt, beat: i + 1, total: countBeats, label: 'Conteo' });
            }
            nextBarAudioTime += countBeats * beatSec;
        }

        const scheduleNextBar = () => {
            if (!gvSongPlaying || playbackFinishedAt !== null) return;
            const curBar = playSeq[seqPos];
            const m = mainTrack.measures[curBar];
            if (!m) {
                playbackFinishedAt = nextBarAudioTime;
                return;
            }

            const liveBpm = getEffectiveSongBpm(song);
            const secPerBeat = 60 / liveBpm;
            const beatsInBar = (m.b || 4) * (4 / (m.bt || 4));
            const barSec = beatsInBar * secPerBeat;
            const barStartT = nextBarAudioTime;

            // Harmonic chord inference + sample-accurate accompaniment scheduling
            const chordSym = typeof inferMeasureChordSymbol === 'function'
                ? inferMeasureChordSymbol(m, song.key, lastChordSym, gvState.transpose)
                : (song.key || 'C');
            lastChordSym = chordSym;

            if (typeof scheduleSyncedSongAccompanimentAt === 'function') {
                scheduleSyncedSongAccompanimentAt(song.aire || 'paseo', barStartT, barSec, chordSym, {
                    useMarcante: gvState.syncMarcante,
                    useBajo: gvState.syncBajo,
                    useCaja: gvState.syncCaja,
                    useGuacha: gvState.syncGuacha
                });
            }

            // Visual beat cues (includes chord symbol for compact fullscreen badge)
            const numBeats = m.b || 4;
            const chordDisp = formatChordDisplay(chordSym, window.gvNamingMode);
            for (let b = 0; b < numBeats; b++) {
                gvBeatQueue.push({
                    t: barStartT + b * (barSec / numBeats),
                    beat: b + 1,
                    total: numBeats,
                    chord: chordDisp,
                    label: `${song.title} · c.${m.n} (${chordDisp})`
                });
            }

            // Schedule all unmuted guitar tracks directly on hardware audio clock!
            song.tracks.forEach((tr, tIdx) => {
                if (gvState.mutedTracks.has(tIdx)) return;
                const tm = tr.measures[curBar];
                if (!tm || !tm.ev) return;
                const isMain = tIdx === gvState.selectedTrackIdx;
                const cols = groupMeasureColumns(tm);

                if (isMain && !cols.length) {
                    gvVisualQueue.push({ t: barStartT, mIdx: curBar, cIdx: 0 });
                }

                cols.forEach((col, cIdx) => {
                    const noteT = barStartT + col.t * secPerBeat;
                    // Respect Modo Sin Guía (silences lead guitar so user can play over backing!)
                    if (!(isMain && gvState.muteGuide)) {
                        col.notes.forEach(n => {
                            if (n.r || n.te) return;
                            if (typeof n.m === 'number') {
                                const tieBonus = n.ts ? (n.d || 1) : 0;
                                const durSec = Math.max(0.28, ((n.d || 0.5) + tieBonus) * secPerBeat * 1.15);
                                playGuitarMidiNote(n.m + gvState.transpose, durSec, isMain ? 0.88 : 0.55, 0, null, noteT);
                            }
                        });
                    }
                    if (isMain) {
                        gvVisualQueue.push({ t: noteT, mIdx: curBar, cIdx });
                    }
                });
            });

            // Advance pointer to next bar
            nextBarAudioTime += barSec;
            if (seqPos >= playSeq.length - 1) {
                if (isLoop) {
                    seqPos = 0;
                    gvState.loopPassCount++;
                    if (gvState.loopAutoRamp && gvState.loopPassCount % 2 === 0 && gvState.speedPct < 125) {
                        gvState.speedPct = Math.min(125, gvState.speedPct + 5);
                        syncTempoSliderWithSong();
                    }
                } else {
                    playbackFinishedAt = nextBarAudioTime;
                }
            } else {
                seqPos++;
            }
        };

        // Lookahead scheduler: always keep 0.45s of audio pre-scheduled on hardware audio clock!
        const pumpScheduler = () => {
            if (!gvSongPlaying || !gvAudioCtx) return;
            while (playbackFinishedAt === null && nextBarAudioTime < gvAudioCtx.currentTime + 0.45) {
                scheduleNextBar();
            }
            if (playbackFinishedAt !== null && gvAudioCtx.currentTime >= playbackFinishedAt + 0.15) {
                stopSongPlayback();
            }
        };

        pumpScheduler();
        gvSchedulerInterval = setInterval(pumpScheduler, 60);

        // 60fps requestAnimationFrame visual playhead sync (ZERO audio blocking!)
        let lastVisM = -1, lastVisC = -1;
        const visualLoop = () => {
            if (!gvSongPlaying || !gvAudioCtx) return;
            const now = gvAudioCtx.currentTime;

            let latestCue = null;
            while (gvVisualQueue.length && gvVisualQueue[0].t <= now + 0.015) {
                latestCue = gvVisualQueue.shift();
            }
            if (latestCue && (latestCue.mIdx !== lastVisM || latestCue.cIdx !== lastVisC)) {
                const measureChanged = latestCue.mIdx !== lastVisM;
                lastVisM = latestCue.mIdx;
                lastVisC = latestCue.cIdx;
                gvState.activeMeasureIdx = latestCue.mIdx;
                gvState.stepColIdx = latestCue.cIdx;

                if (measureChanged) {
                    ensureMeasureVisibleOnPage(song, latestCue.mIdx);
                    highlightActiveMeasureCard(latestCue.mIdx, latestCue.cIdx, gvState.scoreLayout !== 'page');
                    updatePlaybackBarPositionFast(song, latestCue.mIdx);
                } else {
                    highlightScoreNote(latestCue.mIdx, latestCue.cIdx);
                }
                updateFretboardForColumn(song, latestCue.mIdx, latestCue.cIdx);
            }

            let latestBeat = null;
            while (gvBeatQueue.length && gvBeatQueue[0].t <= now + 0.015) {
                latestBeat = gvBeatQueue.shift();
            }
            if (latestBeat) {
                updateVisualBeatCounter(latestBeat.beat, latestBeat.total, latestBeat.label);
                const cbEl = document.getElementById('fb-bar-chord-beat');
                if (cbEl) {
                    cbEl.classList.remove('hidden');
                    cbEl.textContent = latestBeat.chord ? `${latestBeat.chord} · ${latestBeat.beat}` : `● ${latestBeat.beat}`;
                }
            }

            gvVisualRafId = requestAnimationFrame(visualLoop);
        };
        gvVisualRafId = requestAnimationFrame(visualLoop);
    });
}

function stepSongNote(delta) {
    const song = getActiveSong();
    if (!song) return;
    stopSongPlayback();
    const track = song.tracks[gvState.selectedTrackIdx] || song.tracks[0];
    if (!track) return;

    let mIdx = gvState.activeMeasureIdx;
    let cols = groupMeasureColumns(track.measures[mIdx]);
    let cIdx = gvState.stepColIdx + delta;

    while (cIdx < 0 && mIdx > 0) {
        mIdx--;
        cols = groupMeasureColumns(track.measures[mIdx]);
        cIdx = Math.max(0, cols.length - 1);
    }
    while (cIdx >= cols.length && mIdx < track.measures.length - 1) {
        mIdx++;
        cols = groupMeasureColumns(track.measures[mIdx]);
        cIdx = 0;
    }
    cIdx = Math.max(0, Math.min(Math.max(0, cols.length - 1), cIdx));
    gvState.activeMeasureIdx = mIdx;
    gvState.stepColIdx = cIdx;

    ensureMeasureVisibleOnPage(song, mIdx);
    highlightActiveMeasureCard(mIdx, cIdx, gvState.scoreLayout !== 'page');
    updateFretboardForColumn(song, mIdx, cIdx);
    updateStickyPlaybackBar();

    const col = cols[cIdx];
    if (col) {
        const midis = col.notes.filter(n => !n.r && typeof n.m === 'number').map(n => n.m + gvState.transpose);
        if (midis.length) playGuitarChordMidis(midis, 0.75, 0.015);
    }
}

function setScoreZoom(nextZoom) {
    const clamped = Math.max(70, Math.min(150, Math.round(nextZoom / 10) * 10));
    gvState.scoreZoom = clamped;
    try { localStorage.setItem('gvScoreZoom', String(clamped)); } catch (_) {}
    renderRepertoireView();
}

function toggleShowFretboard() {
    gvState.showFretboard = !gvState.showFretboard;
    if (!gvState.showFretboard) gvState.pinFretboard = false;
    try {
        localStorage.setItem('gvShowFretboard', String(gvState.showFretboard));
        localStorage.setItem('gvPinFretboard', String(gvState.pinFretboard));
    } catch (_) {}
    const song = getActiveSong();
    if (song) updateFretboardForColumn(song, gvState.activeMeasureIdx, gvState.stepColIdx);
    updateStickyPlaybackBar();
}

function togglePinFretboard() {
    if (!gvState.showFretboard) gvState.showFretboard = true;
    gvState.pinFretboard = !gvState.pinFretboard;
    try {
        localStorage.setItem('gvShowFretboard', String(gvState.showFretboard));
        localStorage.setItem('gvPinFretboard', String(gvState.pinFretboard));
    } catch (_) {}
    const song = getActiveSong();
    if (song) updateFretboardForColumn(song, gvState.activeMeasureIdx, gvState.stepColIdx);
    updateStickyPlaybackBar();
}

function updateStickyPlaybackBar() {
    const bar = document.getElementById('free-playback-bar');
    if (!bar) return;
    const song = getActiveSong();
    if (gvState.activeTab !== 'repertoire' || !song) {
        bar.classList.add('hidden');
        return;
    }
    bar.classList.remove('hidden');
    const effBpm = getEffectiveSongBpm(song);
    const loopLabel = (gvState.loopA !== null && gvState.loopB !== null)
        ? `Bucle c.${Math.min(gvState.loopA, gvState.loopB) + 1}–${Math.max(gvState.loopA, gvState.loopB) + 1}`
        : `c.${gvState.activeMeasureIdx + 1}/${song.totalMeasures}`;

    const showPinBtn = gvState.showFretboard && gvState.scoreLayout === 'list';
    bar.innerHTML = `
        <div class="flex items-center justify-between gap-1">
            <div class="flex items-center gap-1 min-w-0">
                <button id="free-bar-play-btn" type="button" class="btn btn-primary btn-compact px-2 py-1 text-xs shrink-0">${gvSongPlaying ? '⏹️' : '▶️'}</button>
                <button id="free-bar-prev-btn" type="button" class="btn btn-secondary btn-compact px-1.5 py-1 text-xs shrink-0" title="Nota anterior (←)">←</button>
                <button id="free-bar-next-btn" type="button" class="btn btn-secondary btn-compact px-1.5 py-1 text-xs shrink-0" title="Nota siguiente (→)">→</button>
                <span id="fb-bar-pos" class="text-[11px] font-bold theme-heading whitespace-nowrap">${loopLabel}</span>
                <span id="fb-bar-chord-beat" class="hidden px-1.5 py-0.5 rounded-full text-[10px] font-extrabold bg-amber-500/20 text-amber-700 dark:text-amber-300 whitespace-nowrap"></span>
            </div>

            <div class="flex items-center gap-1 shrink-0">
                <button id="toggle-guide-btn" type="button" class="pill-toggle-btn text-[11px] px-1.5 py-0.5 ${gvState.muteGuide ? '' : 'active'}" title="${gvState.muteGuide ? 'Activar guitarra guía' : 'Silenciar guitarra guía (Modo Solo Pista)'}">${gvState.muteGuide ? '🔇' : '🔊'}</button>
                <button id="toggle-layout-bar-btn" type="button" class="pill-toggle-btn text-[11px] px-1.5 py-0.5 ${gvState.scoreLayout === 'page' ? 'active' : ''}" title="Cambiar entre Sin Scroll y Lista Completa">${gvState.scoreLayout === 'page' ? '📄' : '📜'}</button>
                <button id="toggle-fb-btn" type="button" class="pill-toggle-btn text-[11px] px-1.5 py-0.5 ${gvState.showFretboard ? 'active' : ''}" title="Mostrar u ocultar diapasón">🎸</button>
                ${showPinBtn ? `<button id="pin-fb-btn" type="button" class="pill-toggle-btn text-[11px] px-1.5 py-0.5 ${gvState.pinFretboard ? 'active' : ''}" title="Fijar diapasón al bajar">📌</button>` : ''}
            </div>
        </div>
        <!-- Fila 2 compacta: velocidad rápida + línea de tiempo + Zoom sin scroll horizontal -->
        <div class="flex items-center gap-1 mt-1 pt-1 border-t theme-border">
            <div class="flex items-center gap-0.5 shrink-0">
                ${[65, 80, 100].map(sp => `<button type="button" data-speed="${sp}" class="pill-toggle-btn text-[10px] px-1.5 py-0.5 ${gvState.speedPct === sp ? 'active' : ''}">${sp}%</button>`).join('')}
            </div>
            <input id="song-timeline-slider" type="range" min="0" max="${Math.max(0, song.totalMeasures - 1)}" value="${gvState.activeMeasureIdx}" class="flex-1 min-w-[44px] h-1.5 accent-amber-500 cursor-pointer" aria-label="Progreso del tema por compás">
            <span class="font-mono text-[10px] font-bold theme-subtle shrink-0">${effBpm}</span>
            <div class="flex items-center gap-0.5 shrink-0 pl-0.5">
                <button id="score-zoom-out" type="button" class="btn btn-secondary btn-compact px-1.5 py-0.5 text-[10px]" title="Alejar partitura">−</button>
                <span class="font-mono text-[10px] font-bold theme-heading w-7 text-center">${gvState.scoreZoom}%</span>
                <button id="score-zoom-in" type="button" class="btn btn-secondary btn-compact px-1.5 py-0.5 text-[10px]" title="Acercar partitura">+</button>
            </div>
        </div>
    `;
    // Dynamically sync pinned fretboard top offset to EXACT bar height (zero overlap on any phone!)
    requestAnimationFrame(() => {
        if (bar.offsetHeight > 0) {
            document.documentElement.style.setProperty('--gv-bar-h', `${bar.offsetHeight}px`);
        }
    });
    bar.querySelector('#song-timeline-slider')?.addEventListener('input', e => {
        const targetIdx = parseInt(e.target.value, 10) || 0;
        gvState.activeMeasureIdx = targetIdx;
        gvState.stepColIdx = 0;
        ensureMeasureVisibleOnPage(song, targetIdx);
        highlightActiveMeasureCard(targetIdx, 0, gvState.scoreLayout !== 'page');
        updateFretboardForColumn(song, targetIdx, 0);
        if (gvSongPlaying) playSongFromMeasure(targetIdx);
    });
    bar.querySelector('#free-bar-play-btn')?.addEventListener('click', () => {
        if (gvSongPlaying) stopSongPlayback();
        else playSongFromMeasure(gvState.activeMeasureIdx);
    });
    bar.querySelector('#free-bar-prev-btn')?.addEventListener('click', () => stepSongNote(-1));
    bar.querySelector('#free-bar-next-btn')?.addEventListener('click', () => stepSongNote(1));
    bar.querySelector('#score-zoom-out')?.addEventListener('click', () => setScoreZoom(gvState.scoreZoom - 10));
    bar.querySelector('#score-zoom-in')?.addEventListener('click', () => setScoreZoom(gvState.scoreZoom + 10));
    bar.querySelector('#toggle-guide-btn')?.addEventListener('click', () => {
        gvState.muteGuide = !gvState.muteGuide;
        updateStickyPlaybackBar();
    });
    bar.querySelector('#toggle-layout-bar-btn')?.addEventListener('click', () => {
        setScoreLayoutMode(gvState.scoreLayout === 'page' ? 'list' : 'page');
    });
    bar.querySelector('#toggle-fb-btn')?.addEventListener('click', toggleShowFretboard);
    bar.querySelector('#pin-fb-btn')?.addEventListener('click', togglePinFretboard);
    bar.querySelectorAll('[data-speed]').forEach(btn => {
        btn.addEventListener('click', () => {
            gvState.speedPct = parseInt(btn.dataset.speed, 10);
            syncTempoSliderWithSong();
            updateStickyPlaybackBar();
            const spDisp = document.getElementById('song-speed-label');
            if (spDisp) spDisp.textContent = `${gvState.speedPct}% (${getEffectiveSongBpm(song)} BPM)`;
        });
    });
}

function syncTempoSliderWithSong() {
    const song = getActiveSong();
    if (!song) return;
    const eff = getEffectiveSongBpm(song);
    const slider = document.getElementById('tempo-slider');
    const disp = document.getElementById('tempo-display');
    if (slider) slider.value = String(eff);
    if (disp) disp.textContent = String(eff);
}

// --- 1. VISTA REPERTORIO Y VISOR DE PARTITURA/TABLATURA ---
function renderRepertoireView() {
    const root = document.getElementById('repertoire-view');
    if (!root) return;

    const filtered = window.gvAllSongs.filter(s => {
        if (gvState.filterAire !== 'all' && s.aire !== gvState.filterAire) return false;
        if (gvState.filterDiff !== 'all' && s.difficulty !== gvState.filterDiff) return false;
        if (gvState.searchQuery) {
            const q = gvState.searchQuery.toLowerCase();
            const hay = `${s.title} ${s.composer} ${s.key} ${s.aire}`.toLowerCase();
            if (!hay.includes(q)) return false;
        }
        return true;
    });

    const song = getActiveSong();
    const aire = song ? (VALLENATO_AIRES[song.aire] || VALLENATO_AIRES.paseo) : VALLENATO_AIRES.paseo;
    const effBpm = song ? getEffectiveSongBpm(song) : 120;
    const dispKey = song ? formatChordDisplay(transposeChordSymbol(song.key, gvState.transpose, song.fifths < 0), window.gvNamingMode) : 'C';

    root.innerHTML = `
        <!-- Catálogo de Temas Vallenatos (plegable para que la partitura sea visible inmediatamente sin scroll!) -->
        <section class="theme-panel rounded-xl p-2.5 sm:p-3.5 space-y-2.5">
            <div class="flex flex-wrap items-center justify-between gap-2">
                <button id="toggle-catalog-btn" type="button" class="flex items-center gap-1.5 text-left min-w-0">
                    <span class="text-sm sm:text-base font-extrabold theme-heading">🎸 Repertorio (${window.gvAllSongs.length})</span>
                    <span class="text-xs font-bold theme-muted">${gvState.catalogOpen ? '▲ Ocultar' : '▼ Cambiar tema'}</span>
                </button>
                <label class="btn btn-primary btn-compact cursor-pointer inline-flex items-center gap-1 text-xs">
                    <span>📂 Cargar XML</span>
                    <input type="file" id="xml-file-input" accept=".xml,.musicxml" class="hidden">
                </label>
            </div>

            <div class="${gvState.catalogOpen || !song ? 'space-y-2.5' : 'hidden'}">
            <div class="flex flex-wrap items-center gap-2">
                <input id="rep-search-input" type="search" value="${gvState.searchQuery}" placeholder="Buscar tema, artista o tono..." class="flex-1 min-w-[160px] p-2 text-xs sm:text-sm rounded-lg border theme-border">
                <div class="flex flex-wrap gap-1">
                    ${['all', 'paseo', 'merengue', 'son', 'puya'].map(a => {
                        const lbl = a === 'all' ? 'Todos' : `${VALLENATO_AIRES[a].icon} ${VALLENATO_AIRES[a].short}`;
                        return `<button type="button" data-filter-aire="${a}" class="pill-toggle-btn ${gvState.filterAire === a ? 'active' : ''}">${lbl}</button>`;
                    }).join('')}
                </div>
            </div>

            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                ${filtered.length ? filtered.map(s => {
                    const sa = VALLENATO_AIRES[s.aire] || VALLENATO_AIRES.paseo;
                    const active = song && s.id === song.id;
                    return `
                        <div class="relative rounded-xl border transition-all ${active ? 'border-amber-500 bg-amber-500/10 ring-1 ring-amber-500/40' : 'theme-border hover:border-amber-500/50'}">
                            <button type="button" data-select-song="${s.id}" class="w-full text-left p-3">
                                <div class="flex items-start justify-between gap-2">
                                    <div class="min-w-0">
                                        <div class="font-extrabold text-sm theme-heading truncate">${s.title} ${s.isCustomImport ? '<span class="text-[10px] font-semibold text-cyan-600 dark:text-cyan-400">· Guardado</span>' : ''}</div>
                                        <div class="text-xs theme-muted truncate">${s.composer}</div>
                                    </div>
                                    <span class="px-2 py-0.5 rounded-full text-[10px] font-bold border ${sa.badgeClass} whitespace-nowrap">${sa.icon} ${sa.short}</span>
                                </div>
                                <div class="flex flex-wrap items-center gap-2 mt-2 text-[11px] theme-subtle">
                                    <span>🎼 Tono: <strong>${formatChordDisplay(s.key, window.gvNamingMode)}</strong></span>
                                    <span>⏱️ ${s.tempo} BPM</span>
                                    <span>📏 ${s.totalMeasures} c.</span>
                                    <span>🎸 ${s.tracks.length} ${s.tracks.length === 1 ? 'pista' : 'pistas'}</span>
                                </div>
                            </button>
                            ${s.isCustomImport ? `<button type="button" data-delete-song="${s.id}" class="absolute bottom-2 right-2 text-xs px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-600 hover:bg-rose-500/30" title="Eliminar tema importado">🗑️</button>` : ''}
                        </div>
                    `;
                }).join('') : `<p class="text-xs theme-muted col-span-full py-4 text-center">No hay temas que coincidan con el filtro.</p>`}
            </div>
            </div>
        </section>

        ${song ? `
        <!-- Estudio Interactivo del Tema Seleccionado -->
        <section id="song-studio-section" class="theme-panel rounded-xl p-2.5 sm:p-4 space-y-2.5 sm:space-y-3 mt-3">
            <div class="flex flex-wrap items-center justify-between gap-2 border-b theme-border pb-2">
                <div class="min-w-0">
                    <div class="flex flex-wrap items-center gap-1.5">
                        <h3 class="text-base sm:text-2xl font-extrabold theme-heading truncate">${song.title}</h3>
                        <span class="px-2 py-0.5 rounded-full text-[10px] sm:text-xs font-bold border ${aire.badgeClass}">${aire.icon} ${aire.short}</span>
                    </div>
                    <p class="text-[11px] sm:text-sm theme-muted truncate">${song.composer} · Tono: <strong>${dispKey}</strong> · <span id="song-speed-label">${gvState.speedPct}% (${effBpm} BPM)</span></p>
                </div>
                <div class="flex items-center gap-1.5 shrink-0">
                    <button id="toggle-song-controls-btn" type="button" class="btn btn-secondary btn-compact text-xs ${gvState.songControlsOpen ? 'active-toggle' : ''}">⚙️ Opciones ${gvState.songControlsOpen ? '▲' : '▼'}</button>
                    <button id="song-atril-btn" type="button" class="btn btn-secondary btn-compact text-xs ${gvState.atrilMode ? 'active-toggle' : ''}" title="Modo Atril pantalla completa">${gvState.atrilMode ? '✕ Atril' : '⛶ Atril'}</button>
                </div>
            </div>

            <!-- Panel Plegable de Opciones del Tema (oculto por defecto en celular y Modo Atril para ver la partitura de inmediato!) -->
            <div id="song-controls-drawer" class="space-y-2.5 text-xs ${gvState.songControlsOpen && !gvState.atrilMode ? '' : 'hidden'}">
            <div class="flex flex-wrap items-center justify-between gap-2">
                <div class="flex flex-wrap items-center gap-1.5">
                    ${[['both', '🎼 Partitura + TAB'], ['tab', '🎸 Solo TAB'], ['staff', '🎵 Solo Partitura']].map(([m, lbl]) => `
                        <button type="button" data-view-mode="${m}" class="pill-toggle-btn ${gvState.viewMode === m ? 'active' : ''}">${lbl}</button>
                    `).join('')}
                </div>

                <div class="flex flex-wrap items-center gap-1.5">
                    <span class="font-semibold theme-muted">Acompañar:</span>
                    <button id="song-sync-bajo" type="button" class="pill-toggle-btn ${gvState.syncBajo ? 'active' : ''}" title="Bajo vallenato adaptado automáticamente a la armonía del tema/XML">🎸 Bajo</button>
                    <button id="song-sync-marcante" type="button" class="pill-toggle-btn ${gvState.syncMarcante ? 'active' : ''}" title="Guitarra marcante adaptada a la armonía del tema/XML">🎸 Marcante</button>
                    <button id="song-sync-caja" type="button" class="pill-toggle-btn ${gvState.syncCaja ? 'active' : ''}" title="Caja vallenata real sincronizada">🥁 Caja</button>
                    <button id="song-sync-guacha" type="button" class="pill-toggle-btn ${gvState.syncGuacha ? 'active' : ''}" title="Guacharaca real sincronizada">🪵 Guach.</button>
                </div>

                <div class="flex flex-wrap items-center gap-1.5">
                    <span class="font-semibold theme-muted">Tonalidad:</span>
                    <button id="tr-minus" type="button" class="btn btn-secondary btn-compact px-2" title="Bajar 1 semitono">−</button>
                    <select id="song-key-select" class="p-1 text-xs font-bold rounded-lg border theme-border" title="Cambiar tonalidad del tema">
                        ${ALL_KEYS.map(k => {
                            const origSemi = keyToSemitone(song.key);
                            const targetSemi = keyToSemitone(k);
                            let diff = (targetSemi - origSemi + 12) % 12;
                            if (diff > 6) diff -= 12;
                            const isMinor = /m$/.test(song.key || '');
                            const labelKey = formatChordDisplay(k + (isMinor ? 'm' : ''), window.gvNamingMode);
                            const isCur = diff === gvState.transpose;
                            const isOrig = diff === 0;
                            return `<option value="${diff}" ${isCur ? 'selected' : ''}>${labelKey}${isOrig ? ' (Original)' : ` (${diff > 0 ? '+' : ''}${diff} st)`}</option>`;
                        }).join('')}
                    </select>
                    <button id="tr-plus" type="button" class="btn btn-secondary btn-compact px-2" title="Subir 1 semitono">+</button>
                    ${gvState.transpose !== 0 ? `<button id="tr-reset" type="button" class="pill-toggle-btn" title="Volver al tono original">Original</button>` : ''}
                    <select id="song-capo-select" class="p-1 text-xs rounded-lg border theme-border ml-1" title="Capotraste (Ceja)">
                        ${[0, 1, 2, 3, 4, 5, 6, 7].map(c => `<option value="${c}" ${gvState.capo === c ? 'selected' : ''}>${c === 0 ? 'Sin Capo' : `Capo Tr.${c}`}</option>`).join('')}
                    </select>
                </div>

                <div class="flex flex-wrap items-center gap-1.5">
                    <button id="loop-set-a" type="button" class="pill-toggle-btn ${gvState.settingLoopMode === 'A' ? 'active' : ''}">🔁 Marcar A ${gvState.loopA !== null ? `(c.${gvState.loopA + 1})` : ''}</button>
                    <button id="loop-set-b" type="button" class="pill-toggle-btn ${gvState.settingLoopMode === 'B' ? 'active' : ''}">🔁 Marcar B ${gvState.loopB !== null ? `(c.${gvState.loopB + 1})` : ''}</button>
                    ${(gvState.loopA !== null || gvState.loopB !== null) ? `<button id="loop-clear" type="button" class="pill-toggle-btn">✕ Quitar</button>` : ''}
                    <label class="inline-flex items-center gap-1 cursor-pointer select-none theme-muted" title="Aumenta +5% velocidad cada 2 vueltas del bucle A-B">
                        <input type="checkbox" id="song-ramp-chk" ${gvState.loopAutoRamp ? 'checked' : ''}>
                        <span>📈 +5% Bucle</span>
                    </label>
                    <label class="inline-flex items-center gap-1 cursor-pointer select-none theme-muted ml-1">
                        <input type="checkbox" id="song-countin-chk" ${gvState.countIn ? 'checked' : ''}>
                        <span>Conteo</span>
                    </label>
                </div>
            </div>

            <!-- Mezclador Multi-Pista (ideal para temas con 1 o varias guitarras) -->
            ${song.tracks.length > 1 ? `
            <div class="p-2 rounded-lg bg-amber-500/5 border theme-border flex flex-wrap items-center gap-2 text-xs">
                <span class="font-bold theme-heading">🎚️ Pistas (${song.tracks.length}):</span>
                ${song.tracks.map((tr, idx) => `
                    <div class="inline-flex items-center gap-1 px-2 py-1 rounded-lg border ${gvState.selectedTrackIdx === idx ? 'border-amber-500 bg-amber-500/15' : 'theme-border'}">
                        <button type="button" data-select-track="${idx}" class="font-bold theme-heading">${tr.name}</button>
                        <button type="button" data-mute-track="${idx}" class="ml-1 text-[11px] px-1 rounded ${gvState.mutedTracks.has(idx) ? 'bg-rose-500/20 text-rose-600' : 'bg-emerald-500/15 text-emerald-700'}" title="Silenciar/Activar pista">${gvState.mutedTracks.has(idx) ? '🔇' : '🔊'}</button>
                    </div>
                `).join('')}
            </div>` : ''}

            <!-- Navegación rápida por Secciones del MusicXML -->
            ${song.sections && song.sections.length ? `
            <div class="flex flex-wrap items-center gap-1.5 text-xs">
                <span class="font-bold theme-muted">📍 Secciones:</span>
                <button type="button" data-section-idx="all" class="pill-toggle-btn ${gvState.sectionRange === 'all' ? 'active' : ''}">Todo (${song.totalMeasures} c.)</button>
                ${song.sections.map((sec, idx) => `
                    <button type="button" data-section-idx="${idx}" class="pill-toggle-btn ${String(gvState.sectionRange) === String(idx) ? 'active' : ''}">${sec.name} <span class="opacity-70">(c.${sec.measure})</span></button>
                `).join('')}
            </div>` : ''}
            </div>

            <!-- Diapasón Interactivo Sincronizado (sin solapar la partitura!) -->
            <div id="song-live-fretboard" class="p-1.5 sm:p-2 rounded-xl border theme-border bg-slate-500/5 ${gvState.showFretboard ? '' : 'hidden'} ${gvState.showFretboard && gvState.pinFretboard && gvState.scoreLayout === 'list' ? 'gv-fretboard-pinned' : ''}"></div>

            <!-- Barra de Paginación Sin Scroll Vertical (Predeterminada) / Toggle Lista Completa -->
            <div id="song-layout-toolbar" class="flex flex-wrap items-center justify-between gap-2 text-xs pt-1">
                <div class="flex items-center gap-1.5">
                    <button id="layout-page-btn" type="button" class="pill-toggle-btn ${gvState.scoreLayout === 'page' ? 'active' : ''}">📄 Sin Scroll</button>
                    <button id="layout-list-btn" type="button" class="pill-toggle-btn ${gvState.scoreLayout === 'list' ? 'active' : ''}">📜 Lista Completa</button>
                </div>
                ${gvState.scoreLayout === 'page' ? `
                <div class="flex items-center gap-1.5">
                    <button id="pager-prev-btn" type="button" class="btn btn-secondary btn-compact px-2.5">◀ Ant.</button>
                    <span id="song-pager-info" class="font-mono font-bold theme-heading px-1"></span>
                    <button id="pager-next-btn" type="button" class="btn btn-secondary btn-compact px-2.5">Sig. ▶</button>
                </div>` : ''}
            </div>

            <!-- Visor VexFlow Partitura + Tablatura -->
            <div id="song-score-container" class="pt-1"></div>
        </section>
        ` : ''}
    `;

    // Wire events
    root.querySelector('#toggle-catalog-btn')?.addEventListener('click', () => {
        gvState.catalogOpen = !gvState.catalogOpen;
        renderRepertoireView();
    });
    root.querySelector('#rep-search-input')?.addEventListener('input', e => {
        gvState.searchQuery = e.target.value;
        renderRepertoireView();
    });
    root.querySelectorAll('[data-filter-aire]').forEach(btn => {
        btn.addEventListener('click', () => {
            gvState.filterAire = btn.dataset.filterAire;
            renderRepertoireView();
        });
    });
    root.querySelectorAll('[data-select-song]').forEach(btn => {
        btn.addEventListener('click', () => {
            stopSongPlayback();
            gvState.selectedSongId = btn.dataset.selectSong;
            gvState.catalogOpen = false;
            gvState.selectedTrackIdx = 0;
            gvState.mutedTracks.clear();
            gvState.transpose = 0;
            gvState.speedPct = 100;
            gvState.sectionRange = 'all';
            gvState.loopA = null;
            gvState.loopB = null;
            gvState.activeMeasureIdx = 0;
            gvState.stepColIdx = 0;
            syncTempoSliderWithSong();
            renderRepertoireView();
            updateStickyPlaybackBar();
        });
    });

    root.querySelector('#xml-file-input')?.addEventListener('change', e => {
        const file = e.target.files && e.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = async () => {
            try {
                const parsed = parseMusicXmlInBrowser(String(reader.result || ''), file.name);
                if (window.gvSongStorage) await window.gvSongStorage.saveCustomSong(parsed);
                window.gvAllSongs.unshift(parsed);
                gvState.selectedSongId = parsed.id;
                gvState.selectedTrackIdx = 0;
                gvState.sectionRange = 'all';
                gvState.loopA = null;
                gvState.loopB = null;
                gvState.activeMeasureIdx = 0;
                gvState.stepColIdx = 0;
                syncTempoSliderWithSong();
                renderRepertoireView();
                updateStickyPlaybackBar();
            } catch (err) {
                alert('Error al leer MusicXML: ' + err.message);
            }
        };
        reader.readAsText(file);
    });

    root.querySelectorAll('[data-delete-song]').forEach(btn => {
        btn.addEventListener('click', async e => {
            e.stopPropagation();
            const id = btn.dataset.deleteSong;
            if (!confirm('¿Eliminar este tema importado del dispositivo?')) return;
            if (window.gvSongStorage) await window.gvSongStorage.deleteCustomSong(id);
            window.gvAllSongs = window.gvAllSongs.filter(s => s.id !== id);
            if (gvState.selectedSongId === id) {
                gvState.selectedSongId = window.gvAllSongs[0] ? window.gvAllSongs[0].id : null;
            }
            renderRepertoireView();
        });
    });

    if (!song) return;

    root.querySelector('#toggle-song-controls-btn')?.addEventListener('click', () => {
        gvState.songControlsOpen = !gvState.songControlsOpen;
        renderRepertoireView();
    });
    root.querySelector('#song-atril-btn')?.addEventListener('click', () => {
        gvState.atrilMode = !gvState.atrilMode;
        if (gvState.atrilMode) gvState.songControlsOpen = false;
        document.body.classList.toggle('gv-atril-mode', gvState.atrilMode);
        document.body.classList.toggle('gv-layout-page', gvState.scoreLayout === 'page');
        renderRepertoireView();
    });
    root.querySelector('#song-sync-bajo')?.addEventListener('click', () => { gvState.syncBajo = !gvState.syncBajo; renderRepertoireView(); });
    root.querySelector('#song-sync-marcante')?.addEventListener('click', () => { gvState.syncMarcante = !gvState.syncMarcante; renderRepertoireView(); });
    root.querySelector('#song-sync-caja')?.addEventListener('click', () => { gvState.syncCaja = !gvState.syncCaja; renderRepertoireView(); });
    root.querySelector('#song-sync-guacha')?.addEventListener('click', () => { gvState.syncGuacha = !gvState.syncGuacha; renderRepertoireView(); });
    root.querySelector('#song-capo-select')?.addEventListener('change', e => {
        gvState.capo = parseInt(e.target.value, 10) || 0;
        renderRepertoireView();
    });
    root.querySelector('#song-ramp-chk')?.addEventListener('change', e => {
        gvState.loopAutoRamp = e.target.checked;
        gvState.loopPassCount = 0;
    });

    root.querySelectorAll('[data-view-mode]').forEach(btn => {
        btn.addEventListener('click', () => {
            gvState.viewMode = btn.dataset.viewMode;
            renderRepertoireView();
        });
    });

    root.querySelector('#tr-minus')?.addEventListener('click', () => { gvState.transpose = Math.max(-6, gvState.transpose - 1); renderRepertoireView(); });
    root.querySelector('#tr-plus')?.addEventListener('click', () => { gvState.transpose = Math.min(6, gvState.transpose + 1); renderRepertoireView(); });
    root.querySelector('#tr-reset')?.addEventListener('click', () => { gvState.transpose = 0; renderRepertoireView(); });
    root.querySelector('#song-key-select')?.addEventListener('change', e => {
        gvState.transpose = parseInt(e.target.value, 10) || 0;
        renderRepertoireView();
    });

    root.querySelector('#loop-set-a')?.addEventListener('click', () => {
        gvState.settingLoopMode = gvState.settingLoopMode === 'A' ? null : 'A';
        renderRepertoireView();
    });
    root.querySelector('#loop-set-b')?.addEventListener('click', () => {
        gvState.settingLoopMode = gvState.settingLoopMode === 'B' ? null : 'B';
        renderRepertoireView();
    });
    root.querySelector('#loop-clear')?.addEventListener('click', () => {
        gvState.loopA = null; gvState.loopB = null; gvState.settingLoopMode = null;
        renderRepertoireView();
        updateStickyPlaybackBar();
    });
    root.querySelector('#song-countin-chk')?.addEventListener('change', e => { gvState.countIn = e.target.checked; });

    root.querySelectorAll('[data-select-track]').forEach(btn => {
        btn.addEventListener('click', () => {
            gvState.selectedTrackIdx = parseInt(btn.dataset.selectTrack, 10);
            renderRepertoireView();
        });
    });
    root.querySelectorAll('[data-mute-track]').forEach(btn => {
        btn.addEventListener('click', () => {
            const idx = parseInt(btn.dataset.muteTrack, 10);
            if (gvState.mutedTracks.has(idx)) gvState.mutedTracks.delete(idx);
            else gvState.mutedTracks.add(idx);
            renderRepertoireView();
        });
    });

    root.querySelectorAll('[data-section-idx]').forEach(btn => {
        btn.addEventListener('click', () => {
            gvState.sectionRange = btn.dataset.sectionIdx;
            const rng = getVisibleBarRange(song);
            gvState.activeMeasureIdx = rng.start;
            gvState.stepColIdx = 0;
            renderRepertoireView();
            updateStickyPlaybackBar();
        });
    });

    root.querySelector('#layout-page-btn')?.addEventListener('click', () => setScoreLayoutMode('page'));
    root.querySelector('#layout-list-btn')?.addEventListener('click', () => setScoreLayoutMode('list'));
    root.querySelector('#pager-prev-btn')?.addEventListener('click', () => {
        const rng = getVisibleBarRange(song);
        gvState.activeMeasureIdx = Math.max(rng.secStart, rng.start - rng.perPage);
        gvState.stepColIdx = 0;
        renderScoreOnly(song);
        updateFretboardForColumn(song, gvState.activeMeasureIdx, 0);
        updateStickyPlaybackBar();
    });
    root.querySelector('#pager-next-btn')?.addEventListener('click', () => {
        const rng = getVisibleBarRange(song);
        gvState.activeMeasureIdx = Math.min(rng.secEnd, rng.start + rng.perPage);
        gvState.stepColIdx = 0;
        renderScoreOnly(song);
        updateFretboardForColumn(song, gvState.activeMeasureIdx, 0);
        updateStickyPlaybackBar();
    });

    // Render score grid & fretboard
    renderScoreOnly(song);
    updateFretboardForColumn(song, gvState.activeMeasureIdx, gvState.stepColIdx);
    updateStickyPlaybackBar();

    // Swipe Left / Right touch gestures on the score container for effortless page turning on phone/tablet!
    const scoreBox = root.querySelector('#song-score-container');
    if (scoreBox && !scoreBox.dataset.swipeBound) {
        scoreBox.dataset.swipeBound = '1';
        let touchStartX = 0, touchStartY = 0;
        scoreBox.addEventListener('touchstart', e => {
            if (!e.touches || !e.touches[0]) return;
            touchStartX = e.touches[0].clientX;
            touchStartY = e.touches[0].clientY;
        }, { passive: true });
        scoreBox.addEventListener('touchend', e => {
            if (gvState.scoreLayout !== 'page' || !e.changedTouches || !e.changedTouches[0]) return;
            const dx = e.changedTouches[0].clientX - touchStartX;
            const dy = e.changedTouches[0].clientY - touchStartY;
            if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.4) {
                const curSong = getActiveSong();
                if (!curSong) return;
                const rng = getVisibleBarRange(curSong);
                gvState.activeMeasureIdx = dx < 0
                    ? Math.min(rng.secEnd, rng.start + rng.perPage)
                    : Math.max(rng.secStart, rng.start - rng.perPage);
                gvState.stepColIdx = 0;
                renderScoreOnly(curSong);
                updateFretboardForColumn(curSong, gvState.activeMeasureIdx, 0);
                updateStickyPlaybackBar();
            }
        }, { passive: true });
    }
}

// --- 2. VISTA RITMOS Y ACORDES VALLENATOS ---
function renderRhythmsView() {
    const root = document.getElementById('rhythms-view');
    if (!root) return;
    const aire = VALLENATO_AIRES[gvState.selectedAire] || VALLENATO_AIRES.paseo;
    const prog = aire.progressions[gvState.selectedProgIdx] || aire.progressions[0];

    root.innerHTML = `
        <section class="theme-panel rounded-xl p-4 space-y-4">
            <div class="flex flex-wrap items-center justify-between gap-2">
                <div>
                    <h2 class="text-xl font-extrabold theme-heading">🥁 Los 4 Aires del Vallenato</h2>
                    <p class="text-xs theme-muted">Estudia el golpe de mano derecha, el bajo marcante y practica sobre la base vallenata.</p>
                </div>
                <button id="rhythm-play-btn" type="button" class="btn btn-primary btn-compact backing-play-btn">${gvBackingRunning ? '⏹️ Detener Base' : '🥁 Tocar Base'}</button>
            </div>

            <div class="grid grid-cols-2 sm:grid-cols-4 gap-2">
                ${Object.values(VALLENATO_AIRES).map(a => `
                    <button type="button" data-pick-aire="${a.id}" class="p-2.5 rounded-xl border text-left transition-all ${a.id === aire.id ? 'border-amber-500 bg-amber-500/15' : 'theme-border hover:border-amber-500/50'}">
                        <div class="text-base font-extrabold theme-heading">${a.icon} ${a.short}</div>
                        <div class="text-[11px] theme-muted">${a.timeSignature} · ${a.bpmRange}</div>
                    </button>
                `).join('')}
            </div>

            <div class="p-3.5 rounded-xl border theme-border bg-slate-500/5 space-y-3">
                <div class="flex flex-wrap items-center justify-between gap-2">
                    <h3 class="text-base font-extrabold theme-heading">${aire.icon} ${aire.name} (${aire.timeSignature} · ${aire.defaultBpm} BPM)</h3>
                    <span class="text-xs theme-muted">Ejemplos: <em>${aire.examples}</em></span>
                </div>
                <p class="text-xs theme-muted leading-relaxed">${aire.feel} ${aire.guitarRole}</p>

                <div>
                    <div class="text-xs font-bold theme-heading mb-1.5">Patrón de Guitarra Marcante (Mano Derecha):</div>
                    <div class="grid grid-cols-4 sm:grid-cols-8 gap-1.5">
                        ${aire.strumPattern.map(st => `
                            <div class="strum-step-pill p-2 rounded-lg border theme-border text-center transition-all">
                                <div class="text-[10px] font-mono theme-subtle">${st.beat}</div>
                                <div class="text-lg font-extrabold theme-heading">${st.sym}</div>
                                <div class="text-[9px] theme-muted leading-tight">${st.label}</div>
                            </div>
                        `).join('')}
                    </div>
                </div>

                <div>
                    <div class="text-xs font-bold theme-heading mb-1.5">Progresiones Típicas (toca para activar en la base):</div>
                    <div class="flex flex-wrap gap-2">
                        ${aire.progressions.map((p, idx) => `
                            <button type="button" data-pick-prog="${idx}" class="pill-toggle-btn ${idx === gvState.selectedProgIdx ? 'active' : ''}">
                                ${p.name}: <strong>${p.chords.map(c => formatChordDisplay(c, window.gvNamingMode)).join(' – ')}</strong>
                            </button>
                        `).join('')}
                    </div>
                </div>
            </div>
        </section>

        <section class="theme-panel rounded-xl p-4 space-y-3 mt-4">
            <div>
                <h3 class="text-lg font-extrabold theme-heading">🥁 Pads de Percusión Vallenata Real</h3>
                <p class="text-xs theme-muted">Toca cada pad para probar los samples reales de Caja Vallenata y Guacharaca.</p>
            </div>
            <div class="grid grid-cols-3 sm:grid-cols-6 gap-2">
                ${[
                    ['fondeao', '🥁 Fondeao', 'Caja grave'],
                    ['cantao', '🥁 Cantao', 'Caja media'],
                    ['quemao', '💥 Quemao', 'Caja slap'],
                    ['guaLargo', '🪵 Raspeo', 'Guach. larga'],
                    ['guaMedio', '🪵 Medio', 'Guach. pulso'],
                    ['guaTaca', '✨ Taca', 'Guach. corta']
                ].map(([id, title, sub]) => `
                    <button type="button" data-perc-pad="${id}" class="btn btn-secondary btn-compact flex flex-col items-center py-2.5">
                        <span class="text-xs font-extrabold">${title}</span>
                        <span class="text-[10px] theme-muted">${sub}</span>
                    </button>
                `).join('')}
            </div>
        </section>

        <section class="theme-panel rounded-xl p-4 space-y-3 mt-4">
            <div>
                <h3 class="text-lg font-extrabold theme-heading">🎸 Diccionario de Acordes Vallenatos</h3>
                <p class="text-xs theme-muted">Toca cualquier acorde para escucharlo en guitarra.</p>
            </div>
            <div class="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                ${VALLENATO_CHORDS.map((ch, idx) => `
                    <button type="button" data-play-chord="${idx}" class="p-2.5 rounded-xl border theme-border hover:border-amber-500 transition-all text-center bg-slate-500/5">
                        ${renderChordDiagramSVG(ch, window.gvNamingMode)}
                        <div class="text-[11px] font-semibold theme-muted mt-0.5">${ch.name}</div>
                    </button>
                `).join('')}
            </div>
        </section>
    `;

    root.querySelector('#rhythm-play-btn')?.addEventListener('click', () => {
        gvAwardXP(10, 'aire', aire.id);
        toggleGvBackingTrack(aire.id, prog.chords);
    });
    root.querySelectorAll('[data-pick-aire]').forEach(btn => {
        btn.addEventListener('click', () => {
            gvState.selectedAire = btn.dataset.pickAire;
            gvState.selectedProgIdx = 0;
            const nextAire = VALLENATO_AIRES[gvState.selectedAire];
            const slider = document.getElementById('tempo-slider');
            const disp = document.getElementById('tempo-display');
            if (slider && nextAire) slider.value = String(nextAire.defaultBpm);
            if (disp && nextAire) disp.textContent = String(nextAire.defaultBpm);
            if (gvBackingRunning) startGvBackingTrack(gvState.selectedAire, nextAire.progressions[0].chords);
            renderRhythmsView();
        });
    });
    root.querySelectorAll('[data-pick-prog]').forEach(btn => {
        btn.addEventListener('click', () => {
            gvState.selectedProgIdx = parseInt(btn.dataset.pickProg, 10);
            const p = aire.progressions[gvState.selectedProgIdx];
            gvAwardXP(5, 'aire', aire.id);
            startGvBackingTrack(aire.id, p.chords);
            renderRhythmsView();
        });
    });
    root.querySelectorAll('[data-perc-pad]').forEach(btn => {
        btn.addEventListener('click', () => {
            if (typeof playPercussionPad === 'function') playPercussionPad(btn.dataset.percPad);
        });
    });
    root.querySelectorAll('[data-play-chord]').forEach(btn => {
        btn.addEventListener('click', () => {
            const ch = VALLENATO_CHORDS[parseInt(btn.dataset.playChord, 10)];
            if (ch) playGuitarChordMidis(ch.midi, 1.1, 0.03);
        });
    });
}

// --- 3. VISTA ESCALAS Y PUNTEOS VALLENATOS ---
function buildScaleGuitarSteps(scale, rootKey, zoneKey) {
    const zone = GV_FRET_ZONES[zoneKey] || GV_FRET_ZONES.zone1;
    const rootSemi = keyToSemitone(rootKey);
    const baseMidi = 52 + ((rootSemi - 4 + 12) % 12); // around E3-Eb4

    const pickPos = (midi, preferStr = null) => {
        let best = { s: 1, f: 0, m: midi }, bestScore = 999;
        GV_GUITAR_STRINGS.forEach(st => {
            const f = midi - st.openMidi;
            if (f >= zone.minFret && f <= zone.maxFret) {
                const strPen = preferStr ? Math.abs(st.num - preferStr) * 3 : 0;
                const score = Math.abs(f - (zone.minFret + zone.maxFret) / 2) + strPen;
                if (score < bestScore) { bestScore = score; best = { s: st.num, f, m: midi }; }
            }
        });
        // Fallback across whole neck if out of zone
        if (bestScore === 999) {
            GV_GUITAR_STRINGS.forEach(st => {
                const f = midi - st.openMidi;
                if (f >= 0 && f <= 17) {
                    const score = Math.abs(f - zone.minFret);
                    if (score < bestScore) { bestScore = score; best = { s: st.num, f, m: midi }; }
                }
            });
        }
        return best;
    };

    const majorScale = [0, 2, 4, 5, 7, 9, 11, 12, 14, 16, 17, 19, 21, 23, 24];
    return scale.intervals.map((iv, idx) => {
        const m1 = baseMidi + iv;
        if (scale.isDoubleStop) {
            const shiftDeg = scale.harmonyInterval === 6 ? 5 : 2;
            const m2 = baseMidi + (majorScale[idx + shiftDeg] ?? (iv + 4));
            const pHi = pickPos(m2, 1);
            const pLo = pickPos(m1, pHi.s + (scale.harmonyInterval === 6 ? 2 : 1));
            return { notes: [pLo, pHi], degree: scale.degrees[idx] || String(idx + 1) };
        }
        return { notes: [pickPos(m1)], degree: scale.degrees[idx] || String(idx + 1) };
    });
}

function stopScalePlayback() {
    gvState.scalePlaying = false;
    if (gvState.scaleTimer) { clearTimeout(gvState.scaleTimer); gvState.scaleTimer = null; }
}

function renderScalesView() {
    const root = document.getElementById('scales-view');
    if (!root) return;
    const scale = VALLENATO_SCALES.find(s => s.id === gvState.selectedScaleId) || VALLENATO_SCALES[0];
    const zone = GV_FRET_ZONES[gvState.selectedScaleZone] || GV_FRET_ZONES.zone1;
    const steps = buildScaleGuitarSteps(scale, gvState.selectedScaleKey, gvState.selectedScaleZone);
    const preferFlat = ['F', 'Bb', 'Eb', 'Ab', 'Db'].includes(gvState.selectedScaleKey);

    root.innerHTML = `
        <section class="theme-panel rounded-xl p-4 space-y-4">
            <div class="flex flex-wrap items-center justify-between gap-2">
                <div>
                    <h2 class="text-xl font-extrabold theme-heading">🎼 Escalas y Punteos Vallenatos</h2>
                    <p class="text-xs theme-muted">${scale.desc}</p>
                </div>
                <button id="scale-play-btn" type="button" class="btn btn-primary btn-compact">${gvState.scalePlaying ? '⏹️ Detener' : '▶️ Escuchar Escala'}</button>
            </div>

            <div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                    <label class="text-xs font-semibold theme-muted block mb-1">Recurso / Escala</label>
                    <select id="scale-select" class="w-full p-2 text-sm">
                        ${VALLENATO_SCALES.map(s => `<option value="${s.id}" ${s.id === scale.id ? 'selected' : ''}>${s.name}</option>`).join('')}
                    </select>
                </div>
                <div>
                    <label class="text-xs font-semibold theme-muted block mb-1">Tonalidad</label>
                    <select id="scale-key-select" class="w-full p-2 text-sm">
                        ${ALL_KEYS.map(k => `<option value="${k}" ${k === gvState.selectedScaleKey ? 'selected' : ''}>${formatChordDisplay(k, window.gvNamingMode)}</option>`).join('')}
                    </select>
                </div>
                <div>
                    <label class="text-xs font-semibold theme-muted block mb-1">Zona del Diapasón</label>
                    <select id="scale-zone-select" class="w-full p-2 text-sm">
                        ${['zone1', 'zone2', 'zone3', 'zone4', 'all'].map(zk => `<option value="${zk}" ${zk === gvState.selectedScaleZone ? 'selected' : ''}>${GV_FRET_ZONES[zk].label}</option>`).join('')}
                    </select>
                </div>
            </div>

            <div id="scale-fretboard-box" class="p-3 rounded-xl border theme-border bg-slate-500/5"></div>

            <div class="flex flex-wrap gap-2">
                ${steps.map((st, idx) => {
                    const noteNames = st.notes.map(n => formatNoteDisplay(n.m, window.gvNamingMode, false, preferFlat)).join(' + ');
                    const tabTxt = st.notes.map(n => `C${n.s}·T${n.f}`).join(' / ');
                    return `
                        <button type="button" data-play-step="${idx}" class="scale-step-chip px-3 py-2 rounded-xl border theme-border hover:border-amber-500 text-center transition-all">
                            <div class="text-[10px] font-bold text-amber-600 dark:text-amber-400">${st.degree}</div>
                            <div class="text-sm font-extrabold theme-heading">${noteNames}</div>
                            <div class="text-[10px] font-mono theme-muted">${tabTxt}</div>
                        </button>
                    `;
                }).join('')}
            </div>
        </section>
    `;

    const allPositions = steps.flatMap(st => st.notes.map((n, ni) => ({ s: n.s, f: n.f, m: n.m, isPrimary: ni === 0 })));
    const fbBox = root.querySelector('#scale-fretboard-box');
    renderGuitarFretboard(fbBox, {
        activePositions: allPositions,
        minFret: zone.minFret,
        maxFret: zone.maxFret,
        namingMode: window.gvNamingMode,
        preferFlat,
        title: `${scale.name} en ${formatChordDisplay(gvState.selectedScaleKey, window.gvNamingMode)}`
    });

    root.querySelector('#scale-select')?.addEventListener('change', e => { stopScalePlayback(); gvState.selectedScaleId = e.target.value; renderScalesView(); });
    root.querySelector('#scale-key-select')?.addEventListener('change', e => { stopScalePlayback(); gvState.selectedScaleKey = e.target.value; renderScalesView(); });
    root.querySelector('#scale-zone-select')?.addEventListener('change', e => { stopScalePlayback(); gvState.selectedScaleZone = e.target.value; renderScalesView(); });

    root.querySelectorAll('[data-play-step]').forEach(btn => {
        btn.addEventListener('click', () => {
            const st = steps[parseInt(btn.dataset.playStep, 10)];
            if (st) {
                playGuitarChordMidis(st.notes.map(n => n.m), 0.7, 0.012);
                renderGuitarFretboard(fbBox, {
                    activePositions: st.notes.map(n => ({ s: n.s, f: n.f, m: n.m, isPrimary: true })),
                    ghostPositions: allPositions,
                    minFret: zone.minFret,
                    maxFret: zone.maxFret,
                    namingMode: window.gvNamingMode,
                    preferFlat,
                    title: `Grado ${st.degree} · ${scale.name}`
                });
            }
        });
    });

    root.querySelector('#scale-play-btn')?.addEventListener('click', () => {
        if (gvState.scalePlaying) {
            stopScalePlayback();
            renderScalesView();
            return;
        }
        ensureGvAudioReady().then(ok => {
            if (!ok) return;
            gvState.scalePlaying = true;
            gvAwardXP(10, 'scale', scale.id);
            const btn = root.querySelector('#scale-play-btn');
            if (btn) btn.textContent = '⏹️ Detener';
            let i = 0;
            const playNext = () => {
                if (!gvState.scalePlaying || i >= steps.length) {
                    stopScalePlayback();
                    if (btn) btn.textContent = '▶️ Escuchar Escala';
                    return;
                }
                const st = steps[i];
                playGuitarChordMidis(st.notes.map(n => n.m), 0.5, 0.01);
                renderGuitarFretboard(fbBox, {
                    activePositions: st.notes.map(n => ({ s: n.s, f: n.f, m: n.m, isPrimary: true })),
                    ghostPositions: allPositions,
                    minFret: zone.minFret,
                    maxFret: zone.maxFret,
                    namingMode: window.gvNamingMode,
                    preferFlat,
                    title: `Grado ${st.degree} · ${scale.name}`
                });
                const bpm = Number(document.getElementById('tempo-slider')?.value || 110);
                i++;
                gvState.scaleTimer = setTimeout(playNext, (60 / bpm) * 1000);
            };
            playNext();
        });
    });
}

// --- 4. PRÁCTICA GUIADA ---
const GUIDED_STAGES = [
    { title: '1. Lectura Lenta y Digitación', speed: 65, desc: 'Escucha y lee la tablatura al 65% del tempo original. Enfócate en colocar exactamente las cuerdas y trastes.' },
    { title: '2. Bucle por Secciones (A–B)', speed: 80, desc: 'Activa el bucle en la sección actual (ej. INTRO) al 80% BPM hasta lograr fluidez sin pausas.' },
    { title: '3. Velocidad Real del Tema', speed: 100, desc: 'Sube al 100% del tempo original manteniendo la claridad en terceras, sextas y ligados.' },
    { title: '4. Ensamble con Base Vallenata', speed: 100, desc: 'Activa la Base Vallenata (Caja, Guacharaca, Bajo y Marcante) y toca el punteo encima.' }
];

function startGuidedPractice() {
    gvState.guidedActive = true;
    gvState.guidedStage = 0;
    gvState.guidedRemainingSec = gvState.guidedMinutes * 60;
    if (gvState.guidedClockId) clearInterval(gvState.guidedClockId);
    gvState.guidedClockId = setInterval(() => {
        if (!gvState.guidedActive) return;
        gvState.guidedRemainingSec = Math.max(0, gvState.guidedRemainingSec - 1);
        const timerEl = document.getElementById('guided-timer-disp');
        if (timerEl) {
            const m = Math.floor(gvState.guidedRemainingSec / 60);
            const s = String(gvState.guidedRemainingSec % 60).padStart(2, '0');
            timerEl.textContent = `${m}:${s}`;
        }
    }, 1000);
    applyGuidedStage(0);
    switchGvTab('repertoire');
}

function stopGuidedPractice() {
    gvState.guidedActive = false;
    if (gvState.guidedClockId) { clearInterval(gvState.guidedClockId); gvState.guidedClockId = null; }
    const bar = document.getElementById('guided-session-bar');
    if (bar) bar.classList.add('hidden');
}

function applyGuidedStage(stageIdx) {
    gvState.guidedStage = Math.max(0, Math.min(GUIDED_STAGES.length - 1, stageIdx));
    const st = GUIDED_STAGES[gvState.guidedStage];
    gvState.speedPct = st.speed;
    const song = getActiveSong();
    if (song && gvState.guidedStage === 1 && song.sections && song.sections.length) {
        gvState.sectionRange = '0';
        const rng = getVisibleBarRange(song);
        gvState.loopA = rng.start;
        gvState.loopB = rng.end;
    }
    syncTempoSliderWithSong();
    renderGuidedBar();
    renderRepertoireView();
}

function renderGuidedBar() {
    const bar = document.getElementById('guided-session-bar');
    if (!bar) return;
    if (!gvState.guidedActive) { bar.classList.add('hidden'); return; }
    bar.classList.remove('hidden');
    const st = GUIDED_STAGES[gvState.guidedStage];
    const song = getActiveSong();
    const m = Math.floor(gvState.guidedRemainingSec / 60);
    const s = String(gvState.guidedRemainingSec % 60).padStart(2, '0');

    bar.innerHTML = `
        <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="min-w-0">
                <div class="flex items-center gap-2 flex-wrap">
                    <span class="px-2 py-0.5 rounded-full text-[11px] font-extrabold bg-amber-500 text-white">🎓 Práctica Guiada</span>
                    <span class="text-xs sm:text-sm font-extrabold theme-heading">${st.title}</span>
                    <span id="guided-timer-disp" class="font-mono text-xs font-bold px-2 py-0.5 rounded bg-slate-500/15 theme-heading">${m}:${s}</span>
                </div>
                <p class="text-xs theme-muted mt-1">${song ? `<strong>${song.title}</strong> · ` : ''}${st.desc}</p>
            </div>
            <div class="flex items-center gap-1.5">
                <button id="guided-prev-btn" type="button" class="btn btn-secondary btn-compact" ${gvState.guidedStage === 0 ? 'disabled' : ''}>← Ant.</button>
                <button id="guided-next-btn" type="button" class="btn btn-primary btn-compact">${gvState.guidedStage < GUIDED_STAGES.length - 1 ? 'Siguiente Paso →' : '✅ Completar (+50 XP)'}</button>
                <button id="guided-exit-btn" type="button" class="btn btn-secondary btn-compact">✕</button>
            </div>
        </div>
    `;
    bar.querySelector('#guided-prev-btn')?.addEventListener('click', () => applyGuidedStage(gvState.guidedStage - 1));
    bar.querySelector('#guided-next-btn')?.addEventListener('click', () => {
        gvAwardXP(25, 'guided');
        if (gvState.guidedStage < GUIDED_STAGES.length - 1) applyGuidedStage(gvState.guidedStage + 1);
        else { gvAwardXP(50, 'guided'); stopGuidedPractice(); openGvAnalyticsModal(); }
    });
    bar.querySelector('#guided-exit-btn')?.addEventListener('click', stopGuidedPractice);
}

// --- 5. ENTRENAMIENTO AUDITIVO VALLENATO ---
const EAR_INTERVALS = [
    { name: '3.ª Menor (Punteo Menor)', semis: 3 },
    { name: '3.ª Mayor (Punteo Mayor)', semis: 4 },
    { name: '4.ª Justa', semis: 5 },
    { name: '5.ª Justa (Bajo Vallenato)', semis: 7 },
    { name: '6.ª Mayor (Punteo Romántico)', semis: 9 },
    { name: '8.ª Justa (Octava)', semis: 12 }
];

function generateEarQuestion() {
    const cat = gvState.earCategory === 'all'
        ? ['aires', 'intervals'][Math.floor(Math.random() * 2)]
        : gvState.earCategory;

    if (cat === 'aires') {
        const list = Object.values(VALLENATO_AIRES);
        const answer = list[Math.floor(Math.random() * list.length)];
        return {
            type: 'aires',
            prompt: 'Escucha el ritmo y reconoce cuál de los 4 Aires Vallenatos está sonando:',
            answerId: answer.id,
            options: list.map(a => ({ id: a.id, label: `${a.icon} ${a.name} (${a.timeSignature})` })),
            play: () => {
                startGvBackingTrack(answer.id, answer.progressions[0].chords, answer.defaultBpm);
                setTimeout(() => stopGvBackingTrack(), 3800);
            }
        };
    }

    // Intervals on guitar
    const answer = EAR_INTERVALS[Math.floor(Math.random() * EAR_INTERVALS.length)];
    const rootMidi = 52 + Math.floor(Math.random() * 10);
    const shuffled = [...EAR_INTERVALS].sort(() => Math.random() - 0.5).slice(0, 4);
    if (!shuffled.some(o => o.name === answer.name)) shuffled[0] = answer;
    shuffled.sort(() => Math.random() - 0.5);

    return {
        type: 'intervals',
        prompt: 'Escucha el intervalo melódico y armónico en guitarra:',
        answerId: answer.name,
        options: shuffled.map(o => ({ id: o.name, label: o.name })),
        play: () => {
            ensureGvAudioReady().then(ok => {
                if (!ok) return;
                playGuitarMidiNote(rootMidi, 0.55, 0.85, 0);
                playGuitarMidiNote(rootMidi + answer.semis, 0.65, 0.85, 0.45);
                playGuitarChordMidis([rootMidi, rootMidi + answer.semis], 0.9, 0.015);
            });
        }
    };
}

function renderEarTrainerView() {
    const scoreEl = document.getElementById('ear-trainer-score');
    const attEl = document.getElementById('ear-trainer-attempts');
    const optsEl = document.getElementById('ear-trainer-options');
    const fbEl = document.getElementById('ear-trainer-feedback');
    const replayBtn = document.getElementById('ear-trainer-replay-btn');
    const badge = document.getElementById('ear-trainer-context-badge');

    if (scoreEl) scoreEl.textContent = String(gvState.earScore);
    if (attEl) attEl.textContent = String(gvState.earAttempts);
    if (badge) badge.textContent = gvState.earCurrentQ ? gvState.earCurrentQ.prompt : 'Toca "Escuchar y Jugar" para iniciar';

    document.querySelectorAll('#ear-category-strip [data-ear-cat]').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.earCat === gvState.earCategory);
    });

    if (!optsEl) return;
    if (!gvState.earCurrentQ) {
        optsEl.innerHTML = '';
        if (replayBtn) replayBtn.classList.add('hidden');
        return;
    }

    if (replayBtn) replayBtn.classList.remove('hidden');
    optsEl.innerHTML = gvState.earCurrentQ.options.map(opt => `
        <button type="button" data-ear-opt="${opt.id}" class="btn btn-secondary py-3 text-sm font-bold">${opt.label}</button>
    `).join('');

    optsEl.querySelectorAll('[data-ear-opt]').forEach(btn => {
        btn.addEventListener('click', () => {
            if (gvState.earAnswered) return;
            gvState.earAnswered = true;
            gvState.earAttempts++;
            const chosen = btn.dataset.earOpt;
            const ok = chosen === gvState.earCurrentQ.answerId;
            if (ok) gvState.earScore++;
            gvRecordEarResult(ok);

            if (fbEl) {
                fbEl.textContent = ok ? '✅ ¡Correcto! +15 XP' : `❌ Era: ${gvState.earCurrentQ.options.find(o => o.id === gvState.earCurrentQ.answerId)?.label || gvState.earCurrentQ.answerId}`;
                fbEl.className = `min-h-6 font-bold text-sm sm:text-base ${ok ? 'text-emerald-600' : 'text-rose-600'}`;
            }
            if (scoreEl) scoreEl.textContent = String(gvState.earScore);
            if (attEl) attEl.textContent = String(gvState.earAttempts);
        });
    });
}
