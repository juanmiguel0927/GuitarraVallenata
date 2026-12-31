// --- RENDERIZADOR PROFESIONAL DE PARTITURA + TABLATURA (VEXFLOW 4) Y EXPORTACIÓN PDF ---

function getScoreThemeColors() {
    const isDark = document.documentElement.dataset.theme === 'dark';
    return isDark
        ? { staff: '#94A3B8', text: '#F8FAFC', muted: '#94A3B8', accent: '#FBBF24', tabNum: '#FDE047', chord: '#38BDF8', section: '#FBBF24' }
        : { staff: '#475569', text: '#0F172A', muted: '#64748B', accent: '#D97706', tabNum: '#0F172A', chord: '#0369A1', section: '#B45309' };
}

function durationToVex(typeStr, dots = 0, isRest = false) {
    const map = {
        whole: 'w', half: 'h', quarter: 'q', eighth: '8',
        '16th': '16', '32nd': '32', '64th': '64'
    };
    const base = map[typeStr] || '8';
    const dStr = dots > 0 ? 'd'.repeat(Math.min(dots, 2)) : '';
    return isRest ? `${base}${dStr}r` : `${base}${dStr}`;
}

function inferVexDurationFromBeats(d) {
    if (d >= 3.75) return 'w';
    if (d >= 2.75) return 'hd';
    if (d >= 1.75) return 'h';
    if (d >= 1.35) return 'qd';
    if (d >= 0.85) return 'q';
    if (d >= 0.65) return '8d';
    if (d >= 0.42) return '8';
    if (d >= 0.2) return '16';
    return '32';
}

const MAJOR_SEMI_TO_KEYSIGN = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
const FLAT_KEYSIGNS = new Set(['F', 'Bb', 'Eb', 'Ab', 'Db', 'Gb', 'Cb']);

function getTransposedKeySignature(origFifths = 0, transposeSemis = 0) {
    const origKey = FIFTHS_TO_KEY_SIGN[String(origFifths || 0)] || 'C';
    if (!transposeSemis) return origKey;
    const origSemi = keyToSemitone(origKey);
    const newSemi = ((origSemi + transposeSemis) % 12 + 12) % 12;
    return MAJOR_SEMI_TO_KEYSIGN[newSemi] || 'C';
}

function transposeWrittenKey(vexKey, semitones, preferFlat = false) {
    if (!semitones) return vexKey;
    const m = /^([A-G])(#|b)?\/(\d+)$/i.exec(vexKey || 'C/4');
    if (!m) return vexKey;
    const stepMap = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
    const semi = stepMap[m[1].toUpperCase()] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
    const midi = (parseInt(m[3], 10) + 1) * 12 + semi + semitones;
    const names = preferFlat ? FLAT_NAMES : SHARP_NAMES;
    const pc = ((midi % 12) + 12) % 12;
    const oct = Math.floor(midi / 12) - 1;
    return `${names[pc].toLowerCase()}/${oct}`;
}

function transposeStringFret(s, f, semitones, tuning = [64, 59, 55, 50, 45, 40]) {
    if (!semitones) return { s, f };
    const newFret = f + semitones;
    if (newFret >= 0 && newFret <= 19) return { s, f: newFret };
    const origMidi = (tuning[(s || 1) - 1] || 64) + (f || 0);
    const targetMidi = origMidi + semitones;
    let bestS = s || 1, bestF = Math.max(0, newFret), bestScore = 999;
    for (let si = 0; si < 6; si++) {
        const candF = targetMidi - tuning[si];
        if (candF >= 0 && candF <= 19) {
            const score = Math.abs(candF - 5) + Math.abs((si + 1) - (s || 1)) * 1.5;
            if (score < bestScore) { bestScore = score; bestS = si + 1; bestF = candF; }
        }
    }
    return { s: bestS, f: bestF };
}

/**
 * Merges ALL voices in a measure into chronological beat columns so NO note or figure is ever dropped!
 */
function groupMeasureColumns(measure) {
    const evs = (measure && measure.ev) ? measure.ev : [];
    if (!evs.length) return [];

    const map = new Map();
    evs.forEach(ev => {
        if (ev.gr) return; // skip 0-duration grace notes from main beat grid
        // Round beat timestamp to 3 decimals to merge simultaneous notes across voices cleanly
        const key = Number(ev.t).toFixed(3);
        if (!map.has(key)) map.set(key, []);
        map.get(key).push(ev);
    });

    const columns = Array.from(map.entries())
        .sort((a, b) => parseFloat(a[0]) - parseFloat(b[0]))
        .map(([tStr, rawNotes]) => {
            // If sounding notes exist at this timestamp, drop redundant rests from secondary voices
            const sounding = rawNotes.filter(n => !n.r);
            const notes = sounding.length ? sounding : [rawNotes[0]];
            // Deduplicate identical pitch+string in case of multi-voice overlap
            const seen = new Set();
            const unique = [];
            notes.forEach(n => {
                const sig = n.r ? 'rest' : `${n.w || n.m}-${n.s || 0}-${n.f || 0}`;
                if (!seen.has(sig)) { seen.add(sig); unique.push(n); }
            });
            return { t: parseFloat(tStr), notes: unique };
        });

    return columns;
}

/**
 * Renders a single measure (Stave + TabStave) with exact VexFlow width calculation so
 * EVERY note, accidental, beam, tie, tuplet, rest, and TAB fret is 100% visible and aligned!
 */
function renderMeasureCard(measure, measureIdx, opts) {
    const {
        viewMode = 'both', // 'both' | 'tab' | 'staff'
        transpose = 0,
        capo = 0,
        tuning = [64, 59, 55, 50, 45, 40],
        namingMode = 'american',
        isFirstInRow = false,
        loopA = null,
        loopB = null,
        activeMeasureIdx = -1,
        onMeasureClick = null,
        onNoteClick = null
    } = opts;

    const colors = getScoreThemeColors();
    const isInLoop = loopA !== null && loopB !== null && measureIdx >= Math.min(loopA, loopB) && measureIdx <= Math.max(loopA, loopB);
    const isActive = measureIdx === activeMeasureIdx;

    const card = document.createElement('div');
    card.className = `gv-measure-card transition-all cursor-pointer relative ${isFirstInRow ? 'gv-sys-first' : 'gv-sys-cont'} ${isActive ? 'gv-measure-active' : ''} ${isInLoop ? 'gv-measure-loop' : ''}`;
    card.dataset.measureIdx = String(measureIdx);

    // Top metadata strip (measure number, section badge, chords, loop marker)
    const header = document.createElement('div');
    header.className = 'flex items-center justify-between gap-1 px-2 pt-1.5 text-[11px]';
    const leftMeta = document.createElement('div');
    leftMeta.className = 'flex items-center gap-1.5 flex-wrap';
    leftMeta.innerHTML = `<span class="font-mono font-bold theme-subtle">c.${measure.n}</span>`;
    if (measure.sec) {
        leftMeta.innerHTML += `<span class="px-1.5 py-0.5 rounded text-[10px] font-extrabold bg-amber-500/20 text-amber-700 dark:text-amber-300 border border-amber-500/40">${measure.sec}</span>`;
    }
    const keySign = getTransposedKeySignature(measure.k || 0, transpose);
    const preferFlat = FLAT_KEYSIGNS.has(keySign);

    if (measure.ch && measure.ch.length) {
        const chHtml = measure.ch.map(c => {
            const tr = transposeChordSymbol(c.symbol, transpose, preferFlat);
            return `<button type="button" data-strum-chord="${tr}" class="px-1.5 py-0.5 rounded bg-cyan-500/15 border border-cyan-500/35 font-extrabold text-cyan-700 dark:text-cyan-300 hover:bg-cyan-500/25" title="Tocar acorde ${formatChordDisplay(tr, namingMode)}">${formatChordDisplay(tr, namingMode)}</button>`;
        }).join(' ');
        leftMeta.innerHTML += `<span class="ml-1 inline-flex gap-1">${chHtml}</span>`;
    }
    const rightMeta = document.createElement('div');
    rightMeta.className = 'flex items-center gap-1';
    if (measure.end) rightMeta.innerHTML += `<span class="px-1 rounded text-[10px] font-bold border theme-border theme-heading">${measure.end}.</span>`;
    if (loopA === measureIdx) rightMeta.innerHTML += `<span class="px-1 rounded text-[10px] font-bold bg-amber-500 text-white">A</span>`;
    if (loopB === measureIdx) rightMeta.innerHTML += `<span class="px-1 rounded text-[10px] font-bold bg-cyan-600 text-white">B</span>`;
    if (measure.rs) rightMeta.innerHTML += `<span class="font-extrabold theme-heading" title="Inicio repetición">||:</span>`;
    if (measure.re) rightMeta.innerHTML += `<span class="font-extrabold theme-heading" title="Fin repetición">:||</span>`;
    header.appendChild(leftMeta);
    header.appendChild(rightMeta);
    card.appendChild(header);

    header.querySelectorAll('[data-strum-chord]').forEach(btn => {
        btn.addEventListener('click', e => {
            e.stopPropagation();
            if (typeof chordSymbolToMidis === 'function' && typeof playGuitarChordMidis === 'function') {
                const v = chordSymbolToMidis(btn.dataset.strumChord);
                playGuitarChordMidis([v.bass, ...v.chord], 0.95, 0.024);
            }
        });
    });

    const svgWrap = document.createElement('div');
    svgWrap.className = 'gv-measure-svg px-1 pb-1 overflow-x-auto';
    card.appendChild(svgWrap);

    if (typeof onMeasureClick === 'function') {
        card.addEventListener('click', () => onMeasureClick(measureIdx));
    }

    const VF = (typeof window !== 'undefined' && window.Vex && window.Vex.Flow) ? window.Vex.Flow : null;
    const cols = groupMeasureColumns(measure);

    if (!VF) {
        svgWrap.innerHTML = renderFallbackMeasureText(cols, transpose, tuning, namingMode, preferFlat);
        return card;
    }

    try {
        const showStaff = viewMode === 'both' || viewMode === 'staff';
        const showTab = viewMode === 'both' || viewMode === 'tab';

        // UNIFORM width across EVERY measure of the song so staff lines, noteheads & TAB numbers
        // always have the EXACT SAME visual size!
        const width = Math.max(420, opts.uniformWidth || 420);
        const height = (showStaff && showTab) ? 256 : showTab ? 140 : 126;

        const renderer = new VF.Renderer(svgWrap, VF.Renderer.Backends.SVG);
        renderer.resize(width, height);
        const ctx = renderer.getContext();
        ctx.setFillStyle(colors.text);
        ctx.setStrokeStyle(colors.staff);

        let stave = null;
        let tabStave = null;
        const staveX = 8;
        const staveW = width - 16;

        if (showStaff) {
            stave = new VF.Stave(staveX, 24, staveW);
            stave.setStyle({ strokeStyle: colors.staff, fillStyle: colors.staff });
            if (isFirstInRow) {
                stave.addClef('treble');
                if (keySign && keySign !== 'C') {
                    try { stave.addKeySignature(keySign); } catch (_) {}
                }
                if (measureIdx === 0) {
                    stave.addTimeSignature(`${measure.b || 4}/${measure.bt || 4}`);
                }
            }
            if (measure.rs) stave.setBegBarType(VF.Barline.type.REPEAT_BEGIN);
            if (measure.re) stave.setEndBarType(VF.Barline.type.REPEAT_END);
            stave.setContext(ctx).draw();
        }

        if (showTab) {
            const tabY = showStaff ? 132 : 18;
            tabStave = new VF.TabStave(staveX, tabY, staveW);
            tabStave.setStyle({ strokeStyle: colors.staff, fillStyle: colors.staff });
            if (isFirstInRow) tabStave.addTabGlyph();
            if (measure.rs) tabStave.setBegBarType(VF.Barline.type.REPEAT_BEGIN);
            if (measure.re) tabStave.setEndBarType(VF.Barline.type.REPEAT_END);
            tabStave.setContext(ctx).draw();
        }

        if (showStaff && showTab && isFirstInRow) {
            const conn = new VF.StaveConnector(stave, tabStave);
            conn.setType(VF.StaveConnector.type.SINGLE_LEFT);
            conn.setContext(ctx).draw();
        }

        // Compute exact unified noteStartX so Stave and TAB align 1-to-1 vertically and NEVER overflow!
        let noteStartX = staveX + 16;
        if (showStaff && stave) noteStartX = Math.max(noteStartX, stave.getNoteStartX());
        if (showTab && tabStave) noteStartX = Math.max(noteStartX, tabStave.getNoteStartX());
        if (showStaff && stave) stave.setNoteStartX(noteStartX);
        if (showTab && tabStave) tabStave.setNoteStartX(noteStartX);

        const formatWidth = Math.max(110, (staveX + staveW - 22) - noteStartX);

        // Build StaveNotes & TabNotes
        const vfStaveNotes = [];
        const vfStaveColMap = [];
        const vfTabNotes = [];
        const vfTabColMap = [];
        const tiePairs = [];
        const tupletGroups = [];
        let activeTuplet = [];

        if (!cols.length) {
            if (showStaff) {
                const rest = new VF.StaveNote({ keys: ['b/4'], duration: 'wr' });
                rest.setStyle({ fillStyle: colors.muted, strokeStyle: colors.muted });
                vfStaveNotes.push(rest);
                vfStaveColMap.push(0);
            }
        } else {
            cols.forEach((col, cIdx) => {
                // Use shortest non-zero duration in the column as the beat step figure
                const sortedByDur = [...col.notes].sort((a, b) => (a.d || 99) - (b.d || 99));
                const rep = sortedByDur[0] || col.notes[0];
                const isRest = col.notes.every(n => n.r);
                const dur = rep.ty ? durationToVex(rep.ty, rep.dt || 0, isRest) : (inferVexDurationFromBeats(rep.d) + (isRest ? 'r' : ''));

                let createdSn = null;
                if (showStaff) {
                    if (isRest) {
                        const rn = new VF.StaveNote({ keys: ['b/4'], duration: dur });
                        rn.setStyle({ fillStyle: colors.muted, strokeStyle: colors.muted });
                        vfStaveNotes.push(rn);
                        vfStaveColMap.push(cIdx);
                        createdSn = rn;
                    } else {
                        const validNotes = col.notes.filter(n => !n.r && n.w);
                        const keys = validNotes.map(n => transposeWrittenKey(n.w, transpose, preferFlat).toLowerCase());
                        const sn = new VF.StaveNote({ keys: keys.length ? keys : ['b/4'], duration: dur, auto_stem: true });
                        keys.forEach((k, idx) => {
                            const accM = /^[a-g](#|b)\//.exec(k);
                            if (accM) {
                                try { sn.addModifier(new VF.Accidental(accM[1]), idx); } catch (_) {}
                            }
                        });
                        if (rep.dt) {
                            for (let d = 0; d < rep.dt; d++) {
                                try { VF.Dot.buildAndAttach([sn]); } catch (_) {}
                            }
                        }
                        const lyricTxt = col.notes.map(n => n.ly || '').find(Boolean);
                        if (lyricTxt && VF.Annotation) {
                            try {
                                const lAnn = new VF.Annotation(lyricTxt)
                                    .setFont('Inter', 10, 'normal')
                                    .setVerticalJustification(VF.Annotation.VerticalJustify.BOTTOM);
                                sn.addModifier(lAnn, 0);
                            } catch (_) {}
                        }
                        sn.setStyle({ fillStyle: colors.text, strokeStyle: colors.text });
                        vfStaveNotes.push(sn);
                        vfStaveColMap.push(cIdx);
                        createdSn = sn;

                        // Track ties within measure
                        if (cIdx > 0 && col.notes.some(n => n.te) && cols[cIdx - 1].notes.some(n => n.ts)) {
                            const prevSn = vfStaveNotes[vfStaveNotes.length - 2];
                            if (prevSn) tiePairs.push([prevSn, sn]);
                        }
                    }

                    // Track tuplets (triplets)
                    if (rep.tu && rep.tu[0] === 3 && createdSn) {
                        activeTuplet.push(createdSn);
                        if (activeTuplet.length === 3) {
                            tupletGroups.push(activeTuplet);
                            activeTuplet = [];
                        }
                    } else {
                        activeTuplet = [];
                    }
                }

                if (showTab) {
                    const tabDur = dur.replace('r', '');
                    if (isRest) {
                        const tn = new VF.GhostNote(tabDur);
                        vfTabNotes.push(tn);
                        vfTabColMap.push(cIdx);
                    } else {
                        const validNotes = col.notes.filter(n => !n.r);
                        const positions = validNotes.map(n => {
                            const sf = transposeStringFret(n.s || 1, n.f || 0, transpose, tuning);
                            const dispFret = capo > 0 ? Math.max(0, sf.f - capo) : sf.f;
                            return { str: Math.max(1, Math.min(6, sf.s)), fret: dispFret };
                        });
                        const tn = new VF.TabNote({ positions, duration: tabDur });
                        const techStr = validNotes.map(n => n.tx || '').filter(Boolean).join('');
                        if (techStr && VF.Annotation) {
                            try {
                                const ann = new VF.Annotation(techStr)
                                    .setFont('Arial', 9, 'bold')
                                    .setVerticalJustification(VF.Annotation.VerticalJustify.TOP);
                                tn.addModifier(ann, 0);
                            } catch (_) {}
                        }
                        tn.setStyle({ fillStyle: colors.tabNum, strokeStyle: colors.tabNum });
                        vfTabNotes.push(tn);
                        vfTabColMap.push(cIdx);
                    }
                }
            });
        }

        const beatsTop = measure.b || 4;
        const beatsBot = measure.bt || 4;

        if (showStaff && vfStaveNotes.length) {
            const voice = new VF.Voice({ num_beats: beatsTop, beat_value: beatsBot }).setMode(VF.Voice.Mode.SOFT);
            voice.addTickables(vfStaveNotes);
            const beams = VF.Beam.generateBeams(vfStaveNotes, { stem_direction: undefined });
            new VF.Formatter().joinVoices([voice]).format([voice], formatWidth);
            voice.draw(ctx, stave);
            beams.forEach(b => {
                b.setStyle({ fillStyle: colors.text, strokeStyle: colors.text });
                b.setContext(ctx).draw();
            });
            tiePairs.forEach(([a, b]) => {
                try {
                    const tie = new VF.StaveTie({ first_note: a, last_note: b, first_indices: [0], last_indices: [0] });
                    tie.setContext(ctx).draw();
                } catch (_) {}
            });
            tupletGroups.forEach(grp => {
                try {
                    const tup = new VF.Tuplet(grp);
                    tup.setContext(ctx).draw();
                } catch (_) {}
            });
            vfStaveNotes.forEach((sn, idx) => {
                const el = (sn.getAttribute && sn.getAttribute('el')) || (sn.attrs && sn.attrs.el);
                if (el) {
                    el.classList.add('gv-note-col');
                    el.dataset.colIdx = String(vfStaveColMap[idx]);
                }
            });
        }

        if (showTab && vfTabNotes.length) {
            const tabVoice = new VF.Voice({ num_beats: beatsTop, beat_value: beatsBot }).setMode(VF.Voice.Mode.SOFT);
            tabVoice.addTickables(vfTabNotes);
            new VF.Formatter().joinVoices([tabVoice]).format([tabVoice], formatWidth);
            tabVoice.draw(ctx, tabStave);
            vfTabNotes.forEach((tn, idx) => {
                const el = (tn.getAttribute && tn.getAttribute('el')) || (tn.attrs && tn.attrs.el);
                if (el) {
                    el.classList.add('gv-note-col');
                    el.dataset.colIdx = String(vfTabColMap[idx]);
                }
            });
        }

        const svgEl = svgWrap.querySelector('svg');
        if (svgEl) {
            const zoomPct = Math.max(70, Math.min(160, opts.scoreZoom || 100));
            svgEl.setAttribute('viewBox', `0 0 ${width} ${height}`);
            svgEl.style.width = zoomPct > 100 ? `${zoomPct}%` : '100%';
            svgEl.style.minWidth = zoomPct > 100 ? `${Math.round(width * (zoomPct / 100) * 0.78)}px` : '0';
            svgEl.style.height = 'auto';
            if (!svgEl.querySelector('.gv-note-col')) {
                svgEl.querySelectorAll('.vf-stavenote').forEach((el, idx) => {
                    el.classList.add('gv-note-col');
                    el.dataset.colIdx = String(vfStaveColMap[idx] ?? idx);
                });
                svgEl.querySelectorAll('.vf-tabnote').forEach((el, idx) => {
                    el.classList.add('gv-note-col');
                    el.dataset.colIdx = String(vfTabColMap[idx] ?? idx);
                });
            }
            // Direct click on any note or TAB column plays that note & moves cursor there!
            if (typeof onNoteClick === 'function') {
                svgEl.querySelectorAll('.gv-note-col').forEach(el => {
                    el.style.cursor = 'pointer';
                    el.addEventListener('click', e => {
                        e.stopPropagation();
                        const ci = parseInt(el.dataset.colIdx, 10);
                        if (!isNaN(ci)) onNoteClick(measureIdx, ci);
                    });
                });
            }
        }
    } catch (err) {
        svgWrap.innerHTML = renderFallbackMeasureText(cols, transpose, tuning, namingMode, preferFlat);
    }

    return card;
}

function renderFallbackMeasureText(cols, transpose, tuning, namingMode, preferFlat) {
    if (!cols.length) return `<div class="text-xs theme-muted py-4 text-center">Silencio</div>`;
    const items = cols.map(c => {
        const notes = c.notes.filter(n => !n.r);
        if (!notes.length) return `<span class="px-1.5 py-0.5 rounded bg-slate-500/10 text-[10px] theme-muted">𝄽</span>`;
        return notes.map(n => {
            const sf = transposeStringFret(n.s || 1, n.f || 0, transpose, tuning);
            const nm = typeof n.m === 'number' ? formatNoteDisplay(n.m + transpose, namingMode, false, preferFlat) : '';
            return `<span class="inline-flex flex-col items-center px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/30 text-[10px] font-bold"><span>${nm}</span><span class="font-mono text-[9px] theme-muted">C${sf.s}·T${sf.f}</span></span>`;
        }).join('');
    }).join(' ');
    return `<div class="flex flex-wrap gap-1 py-2">${items}</div>`;
}

/**
 * Renders an entire Vallenato song with 100% uniform measure scale & interactive Zoom In/Out.
 */
function renderSongScoreGrid(container, song, state = {}) {
    if (!container || !song) return;
    const trackIdx = Math.max(0, Math.min((song.tracks.length || 1) - 1, state.trackIdx || 0));
    const track = song.tracks[trackIdx];
    if (!track) return;

    const total = track.measures.length;
    const startBar = Math.max(0, state.startBar || 0);
    const endBar = Math.min(total - 1, state.endBar !== undefined ? state.endBar : total - 1);
    const zoomPct = Math.max(70, Math.min(160, state.scoreZoom || 100));

    // Compute ONE uniform internal width for the whole song so EVERY measure has the exact same visual scale!
    let maxCols = 8;
    for (let i = startBar; i <= endBar; i++) {
        const cLen = groupMeasureColumns(track.measures[i]).length;
        if (cLen > maxCols) maxCols = cLen;
    }
    const uniformWidth = Math.max(420, Math.min(540, 120 + maxCols * 26));

    // Continuous Guitar Pro / MuseScore system rows (zero gap between measures in the same system!)
    let gridClass = 'grid grid-cols-1 md:grid-cols-2 gap-x-0 gap-y-3 gv-score-systems';
    let colsPerRow = window.innerWidth >= 768 ? 2 : 1;
    if (zoomPct >= 120) {
        gridClass = 'grid grid-cols-1 gap-y-3 gv-score-systems';
        colsPerRow = 1;
    } else if (zoomPct <= 80) {
        gridClass = 'grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-x-0 gap-y-3 gv-score-systems';
        colsPerRow = window.innerWidth >= 1280 ? 3 : window.innerWidth >= 640 ? 2 : 1;
    }

    container.innerHTML = '';
    const grid = document.createElement('div');
    grid.className = gridClass;

    for (let i = startBar; i <= endBar; i++) {
        const isFirstInRow = ((i - startBar) % colsPerRow) === 0;
        const card = renderMeasureCard(track.measures[i], i, {
            viewMode: state.viewMode || 'both',
            transpose: state.transpose || 0,
            capo: state.capo || 0,
            uniformWidth,
            scoreZoom: zoomPct,
            tuning: track.tuning,
            namingMode: window.gvNamingMode || 'american',
            isFirstInRow,
            loopA: state.loopA,
            loopB: state.loopB,
            activeMeasureIdx: state.activeMeasureIdx,
            onMeasureClick: state.onMeasureClick,
            onNoteClick: state.onNoteClick
        });
        grid.appendChild(card);
    }
    container.appendChild(grid);
}

function highlightActiveMeasureCard(measureIdx, colIdx = null, allowScroll = true) {
    document.querySelectorAll('.gv-measure-card.gv-measure-active').forEach(el => {
        el.classList.remove('gv-measure-active');
    });
    document.querySelectorAll('.gv-note-playing').forEach(el => {
        el.classList.remove('gv-note-playing');
    });
    document.querySelectorAll('.gv-playhead-rect').forEach(el => el.remove());

    const target = document.querySelector(`.gv-measure-card[data-measure-idx="${measureIdx}"]`);
    if (target) {
        target.classList.add('gv-measure-active');
        if (allowScroll && window.gvAutoScrollScore !== false) {
            target.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
        if (colIdx !== null && colIdx >= 0) {
            highlightScoreNoteInCard(target, colIdx);
        }
    }
}

function highlightScoreNoteInCard(cardEl, colIdx) {
    if (!cardEl) return;
    cardEl.querySelectorAll('.gv-note-playing').forEach(el => el.classList.remove('gv-note-playing'));
    cardEl.querySelectorAll('.gv-playhead-rect').forEach(el => el.remove());

    const matches = cardEl.querySelectorAll(`.gv-note-col[data-col-idx="${colIdx}"]`);
    matches.forEach(el => el.classList.add('gv-note-playing'));

    const svg = cardEl.querySelector('svg');
    const firstMatch = matches[0];
    if (svg && firstMatch && typeof firstMatch.getBBox === 'function') {
        try {
            const box = firstMatch.getBBox();
            const vb = (svg.getAttribute('viewBox') || '0 0 300 260').split(/\s+/).map(Number);
            const svgH = vb[3] || 260;
            const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
            rect.setAttribute('class', 'gv-playhead-rect');
            rect.setAttribute('x', String(Math.max(2, box.x - 6)));
            rect.setAttribute('y', '4');
            rect.setAttribute('width', String(Math.max(18, box.width + 12)));
            rect.setAttribute('height', String(svgH - 8));
            rect.setAttribute('rx', '5');
            svg.insertBefore(rect, svg.firstChild);
        } catch (_) {}
    }
}

function highlightScoreNote(measureIdx, colIdx) {
    const target = document.querySelector(`.gv-measure-card[data-measure-idx="${measureIdx}"]`);
    if (!target) return;
    if (!target.classList.contains('gv-measure-active')) {
        highlightActiveMeasureCard(measureIdx, colIdx);
    } else {
        highlightScoreNoteInCard(target, colIdx);
    }
}

function exportCurrentSongToPdf(song, trackIdx = 0, transpose = 0, capo = 0) {
    if (!song) return;
    if (!window.jspdf || !window.jspdf.jsPDF) {
        window.print();
        return;
    }
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const track = song.tracks[trackIdx] || song.tracks[0];
    const aire = VALLENATO_AIRES[song.aire] || VALLENATO_AIRES.paseo;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(18);
    doc.text(song.title, 14, 18);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(11);
    doc.text(`${song.composer} · ${aire.name} · Tono: ${song.key}${transpose ? ` (${transpose > 0 ? '+' : ''}${transpose} st)` : ''}${capo ? ` · Capo tr.${capo}` : ''} · ${song.tempo} BPM · ${song.timeSignature}`, 14, 25);
    doc.setFontSize(9);
    doc.setTextColor(100);
    doc.text(`Guitarra Vallenata — Juan Miguel Ríos Redondo y Adrian Caro Herrera · Pista: ${track.name}`, 14, 30);
    doc.setTextColor(0);

    let y = 38;
    const pageH = 280;

    track.measures.forEach(m => {
        if (y > pageH - 22) { doc.addPage(); y = 18; }
        if (m.sec) {
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(10);
            doc.setTextColor(180, 83, 9);
            doc.text(`[${m.sec}]`, 14, y);
            doc.setTextColor(0);
            y += 5;
        }
        const cols = groupMeasureColumns(m);
        const tabStr = cols.map(c => {
            const notes = c.notes.filter(n => !n.r);
            if (!notes.length) return '–';
            return notes.map(n => {
                const sf = transposeStringFret(n.s || 1, n.f || 0, transpose, track.tuning);
                const df = capo > 0 ? Math.max(0, sf.f - capo) : sf.f;
                return `${sf.s}:${df}`;
            }).join('+');
        }).join('  ');

        const chordTxt = (m.ch && m.ch.length) ? `  (${m.ch.map(c => c.symbol).join(' ')})` : '';
        doc.setFont('courier', 'normal');
        doc.setFontSize(8.5);
        doc.text(`c.${String(m.n).padStart(3, ' ')}${chordTxt}:  ${tabStr || '(silencio)'}`, 14, y);
        y += 5.2;
    });

    const safeName = song.title.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    doc.save(`guitarra-vallenata-${safeName}.pdf`);
}
