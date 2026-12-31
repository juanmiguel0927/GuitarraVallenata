// --- RENDERIZADOR PROFESIONAL DE PARTITURA + TABLATURA (VEXFLOW 4) Y EXPORTACIÓN PDF ---

function getScoreThemeColors() {
    const isDark = document.documentElement.dataset.theme === 'dark';
    return isDark
        ? { staff: '#94A3B8', text: '#F8FAFC', muted: '#94A3B8', accent: '#FBBF24', tabNum: '#FDE047', chord: '#38BDF8', section: '#FBBF24', bgActive: 'rgba(251, 191, 36, 0.14)', borderActive: '#FBBF24' }
        : { staff: '#475569', text: '#0F172A', muted: '#64748B', accent: '#D97706', tabNum: '#0F172A', chord: '#0369A1', section: '#B45309', bgActive: 'rgba(245, 158, 11, 0.12)', borderActive: '#D97706' };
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
    // Recalculate best string/fret for transposed pitch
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
 * Groups measure events (primary voice) into chronological beat columns (chords/single notes/rests).
 */
function groupMeasureColumns(measure) {
    const evs = (measure && measure.ev) ? measure.ev : [];
    if (!evs.length) return [];
    // Choose primary voice (usually 1, or lowest voice number present)
    const minVoice = Math.min(...evs.map(e => e.v || 1));
    const voiceEvs = evs.filter(e => (e.v || 1) === minVoice && !e.gr);
    const map = new Map();
    voiceEvs.forEach(ev => {
        const key = String(ev.t);
        if (!map.has(key)) map.set(key, []);
        map.get(key).push(ev);
    });
    return Array.from(map.entries())
        .sort((a, b) => parseFloat(a[0]) - parseFloat(b[0]))
        .map(([tStr, notes]) => ({ t: parseFloat(tStr), notes }));
}

/**
 * Renders a single measure (Stave + TabStave) inside a dedicated card container.
 * Rendering per-measure cards gives 100% responsive wrapping on mobile & desktop,
 * crisp click-to-jump / Loop A-B selection, and zero horizontal overflow!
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
        onMeasureClick = null
    } = opts;

    const colors = getScoreThemeColors();
    const isInLoop = loopA !== null && loopB !== null && measureIdx >= Math.min(loopA, loopB) && measureIdx <= Math.max(loopA, loopB);
    const isActive = measureIdx === activeMeasureIdx;

    const card = document.createElement('div');
    card.className = `gv-measure-card rounded-lg border transition-all cursor-pointer relative ${isActive ? 'gv-measure-active' : 'theme-border'} ${isInLoop ? 'gv-measure-loop' : ''}`;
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
    if (measure.ch && measure.ch.length) {
        const chHtml = measure.ch.map(c => {
            const tr = transposeChordSymbol(c.symbol, transpose, measure.k < 0);
            return `<span class="font-extrabold text-cyan-700 dark:text-cyan-300">${formatChordDisplay(tr, namingMode)}</span>`;
        }).join(' · ');
        leftMeta.innerHTML += `<span class="ml-1">${chHtml}</span>`;
    }
    const rightMeta = document.createElement('div');
    rightMeta.className = 'flex items-center gap-1';
    if (loopA === measureIdx) rightMeta.innerHTML += `<span class="px-1 rounded text-[10px] font-bold bg-amber-500 text-white">A</span>`;
    if (loopB === measureIdx) rightMeta.innerHTML += `<span class="px-1 rounded text-[10px] font-bold bg-cyan-600 text-white">B</span>`;
    if (measure.rs) rightMeta.innerHTML += `<span class="font-extrabold theme-heading" title="Inicio repetición">||:</span>`;
    if (measure.re) rightMeta.innerHTML += `<span class="font-extrabold theme-heading" title="Fin repetición">:||</span>`;
    header.appendChild(leftMeta);
    header.appendChild(rightMeta);
    card.appendChild(header);

    const svgWrap = document.createElement('div');
    svgWrap.className = 'gv-measure-svg px-1 pb-1 overflow-x-auto';
    card.appendChild(svgWrap);

    if (typeof onMeasureClick === 'function') {
        card.addEventListener('click', () => onMeasureClick(measureIdx));
    }

    // Render with VexFlow 4
    const VF = (typeof window !== 'undefined' && window.Vex && window.Vex.Flow) ? window.Vex.Flow : null;
    const cols = groupMeasureColumns(measure);
    const preferFlat = (measure.k || 0) < 0;

    if (!VF) {
        svgWrap.innerHTML = renderFallbackMeasureText(cols, transpose, tuning, namingMode, preferFlat);
        return card;
    }

    try {
        const showStaff = viewMode === 'both' || viewMode === 'staff';
        const showTab = viewMode === 'both' || viewMode === 'tab';
        const width = Math.max(220, Math.min(360, 75 + cols.length * 32));
        const height = (showStaff && showTab) ? 215 : showTab ? 120 : 108;

        const renderer = new VF.Renderer(svgWrap, VF.Renderer.Backends.SVG);
        renderer.resize(width, height);
        const ctx = renderer.getContext();
        ctx.setFillStyle(colors.text);
        ctx.setStrokeStyle(colors.staff);

        let stave = null;
        let tabStave = null;
        const staveX = 6;
        const staveW = width - 12;

        if (showStaff) {
            stave = new VF.Stave(staveX, 6, staveW);
            stave.setStyle({ strokeStyle: colors.staff, fillStyle: colors.staff });
            if (isFirstInRow) {
                stave.addClef('treble');
                if (measureIdx === 0) {
                    const keyName = FIFTHS_TO_KEY_SIGN[String(measure.k || 0)] || 'C';
                    try { stave.addKeySignature(keyName); } catch (_) {}
                    stave.addTimeSignature(`${measure.b || 4}/${measure.bt || 4}`);
                }
            }
            stave.setContext(ctx).draw();
        }

        if (showTab) {
            const tabY = showStaff ? 102 : 12;
            tabStave = new VF.TabStave(staveX, tabY, staveW);
            tabStave.setStyle({ strokeStyle: colors.staff, fillStyle: colors.staff });
            if (isFirstInRow) tabStave.addTabGlyph();
            tabStave.setContext(ctx).draw();
        }

        if (showStaff && showTab && isFirstInRow) {
            const conn = new VF.StaveConnector(stave, tabStave);
            conn.setType(VF.StaveConnector.type.SINGLE_LEFT);
            conn.setContext(ctx).draw();
        }

        // Build StaveNotes & TabNotes (tracking colIdx so every note can light up in real time!)
        const vfStaveNotes = [];
        const vfStaveColMap = [];
        const vfTabNotes = [];
        const vfTabColMap = [];

        if (!cols.length) {
            if (showStaff) {
                const rest = new VF.StaveNote({ keys: ['b/4'], duration: 'wr' });
                rest.setStyle({ fillStyle: colors.muted, strokeStyle: colors.muted });
                vfStaveNotes.push(rest);
                vfStaveColMap.push(0);
            }
        } else {
            cols.forEach((col, cIdx) => {
                const first = col.notes[0];
                const isRest = col.notes.every(n => n.r);
                const dur = first.ty ? durationToVex(first.ty, first.dt || 0, isRest) : (inferVexDurationFromBeats(first.d) + (isRest ? 'r' : ''));

                if (showStaff) {
                    if (isRest) {
                        const rn = new VF.StaveNote({ keys: ['b/4'], duration: dur });
                        rn.setStyle({ fillStyle: colors.muted, strokeStyle: colors.muted });
                        vfStaveNotes.push(rn);
                        vfStaveColMap.push(cIdx);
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
                        if (first.dt) {
                            for (let d = 0; d < first.dt; d++) {
                                try { VF.Dot.buildAndAttach([sn]); } catch (_) {}
                            }
                        }
                        sn.setStyle({ fillStyle: colors.text, strokeStyle: colors.text });
                        vfStaveNotes.push(sn);
                        vfStaveColMap.push(cIdx);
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
                        // Render Guitar Pro techniques (Hammer-on H, Pull-off P, Slide /, Bend b)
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
        const formatWidth = Math.max(110, staveW - (isFirstInRow ? 68 : 22));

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

        // Make SVG responsive & ensure fallback tagging if VexFlow didn't expose attrs.el
        const svgEl = svgWrap.querySelector('svg');
        if (svgEl) {
            svgEl.setAttribute('viewBox', `0 0 ${width} ${height}`);
            svgEl.style.width = '100%';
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
 * Renders an entire Vallenato song (or selected section range) cleanly in a responsive grid.
 */
function renderSongScoreGrid(container, song, state = {}) {
    if (!container || !song) return;
    const trackIdx = Math.max(0, Math.min((song.tracks.length || 1) - 1, state.trackIdx || 0));
    const track = song.tracks[trackIdx];
    if (!track) return;

    const total = track.measures.length;
    const startBar = Math.max(0, state.startBar || 0);
    const endBar = Math.min(total - 1, state.endBar !== undefined ? state.endBar : total - 1);
    const colsPerRow = window.innerWidth >= 1024 ? 3 : window.innerWidth >= 640 ? 2 : 1;

    container.innerHTML = '';
    const grid = document.createElement('div');
    grid.className = 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5';

    for (let i = startBar; i <= endBar; i++) {
        const isFirstInRow = ((i - startBar) % colsPerRow) === 0;
        const card = renderMeasureCard(track.measures[i], i, {
            viewMode: state.viewMode || 'both',
            transpose: state.transpose || 0,
            capo: state.capo || 0,
            tuning: track.tuning,
            namingMode: window.gvNamingMode || 'american',
            isFirstInRow,
            loopA: state.loopA,
            loopB: state.loopB,
            activeMeasureIdx: state.activeMeasureIdx,
            onMeasureClick: state.onMeasureClick
        });
        grid.appendChild(card);
    }
    container.appendChild(grid);
}

/**
 * Updates active measure highlight and lights up the exact playing note/tab column!
 */
function highlightActiveMeasureCard(measureIdx, colIdx = null) {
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
        if (window.gvAutoScrollScore !== false) {
            target.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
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

    // Draw a subtle vertical golden playhead glow behind the active note column
    const svg = cardEl.querySelector('svg');
    const firstMatch = matches[0];
    if (svg && firstMatch && typeof firstMatch.getBBox === 'function') {
        try {
            const box = firstMatch.getBBox();
            const vb = (svg.getAttribute('viewBox') || '0 0 260 215').split(/\s+/).map(Number);
            const svgH = vb[3] || 215;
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

/**
 * Exporta la partitura / tablatura actual a PDF 100% offline usando jsPDF.
 */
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

    track.measures.forEach((m, idx) => {
        if (y > pageH - 22) {
            doc.addPage();
            y = 18;
        }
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
                return `${sf.s}:${sf.f}`;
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
