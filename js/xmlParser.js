// --- BROWSER-SIDE MUSICXML PARSER (100% OFFLINE) ---
// Allows users to load any Guitar Pro MusicXML (.xml / .musicxml) directly inside the app!

(function (global) {
    const STEP_TO_SEMI = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
    const FIFTHS_TO_MAJOR = {
        '-7': 'Cb', '-6': 'Gb', '-5': 'Db', '-4': 'Ab', '-3': 'Eb', '-2': 'Bb', '-1': 'F',
        '0': 'C', '1': 'G', '2': 'D', '3': 'A', '4': 'E', '5': 'B', '6': 'F#', '7': 'C#'
    };
    const FIFTHS_TO_MINOR = {
        '-7': 'Abm', '-6': 'Ebm', '-5': 'Bbm', '-4': 'Fm', '-3': 'Cm', '-2': 'Gm', '-1': 'Dm',
        '0': 'Am', '1': 'Em', '2': 'Bm', '3': 'F#m', '4': 'C#m', '5': 'G#m', '6': 'D#m', '7': 'A#m'
    };
    const DEFAULT_TUNING = [64, 59, 55, 50, 45, 40];

    function slugify(str) {
        return String(str || 'tema')
            .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '') || 'tema';
    }

    function textOf(parent, selector) {
        const el = parent ? parent.querySelector(selector) : null;
        return el && el.textContent ? el.textContent.trim() : '';
    }

    function pitchToMidi(step, alter, octave) {
        return (octave + 1) * 12 + (STEP_TO_SEMI[step] ?? 0) + (alter || 0);
    }

    function inferAire(tempo, beats, beatType) {
        if (beats === 6 && beatType === 8) return 'merengue';
        if (beats === 2 && beatType === 4 && tempo <= 95) return 'son';
        if (tempo >= 160) return 'puya';
        if (tempo <= 105) return 'son';
        return 'paseo';
    }

    function extractGpPiStringFret(noteEl) {
        // Check standard <technical><string> and <fret>
        const sEl = noteEl.querySelector('technical > string');
        const fEl = noteEl.querySelector('technical > fret');
        if (sEl && fEl) {
            return { s: parseInt(sEl.textContent, 10), f: parseInt(fEl.textContent, 10) };
        }
        // Check Guitar Pro <?GP <root><string>..</string><fret>..</fret></root> ?> processing instruction
        const tech = noteEl.querySelector('technical');
        if (tech) {
            for (let i = 0; i < tech.childNodes.length; i++) {
                const node = tech.childNodes[i];
                if (node.nodeType === 7 && node.target === 'GP') {
                    const sm = /<string>(\d+)<\/string>/i.exec(node.data);
                    const fm = /<fret>(\d+)<\/fret>/i.exec(node.data);
                    if (sm && fm) return { s: parseInt(sm[1], 10), f: parseInt(fm[1], 10) };
                }
            }
        }
        return null;
    }

    function formatHarmonyEl(hEl) {
        const rootStep = textOf(hEl, 'root > root-step');
        if (!rootStep) return '';
        const rootAlter = parseInt(textOf(hEl, 'root > root-alter') || '0', 10);
        const acc = rootAlter === 1 ? '#' : rootAlter === -1 ? 'b' : '';
        const kindRaw = textOf(hEl, 'kind');
        const kindMap = {
            'major': '', 'minor': 'm', 'dominant': '7', 'major-seventh': 'maj7',
            'minor-seventh': 'm7', 'diminished': 'dim', 'diminished-seventh': 'dim7',
            'half-diminished': 'm7b5', 'augmented': 'aug', 'suspended-fourth': 'sus4',
            'suspended-second': 'sus2', 'major-sixth': '6', 'minor-sixth': 'm6',
            'dominant-ninth': '9', 'major-ninth': 'maj9', 'minor-ninth': 'm9', 'power': '5'
        };
        const suffix = kindMap[kindRaw] ?? '';
        const bassStep = textOf(hEl, 'bass > bass-step');
        let bass = '';
        if (bassStep) {
            const ba = parseInt(textOf(hEl, 'bass > bass-alter') || '0', 10);
            bass = '/' + bassStep + (ba === 1 ? '#' : ba === -1 ? 'b' : '');
        }
        return `${rootStep}${acc}${suffix}${bass}`;
    }

    function parseMusicXmlInBrowser(xmlText, filename = 'tema.xml') {
        const parser = new DOMParser();
        const doc = parser.parseFromString(xmlText, 'application/xml');
        if (doc.querySelector('parsererror')) {
            throw new Error('El archivo no es un MusicXML válido.');
        }

        const baseName = filename.replace(/\.(xml|musicxml)$/i, '');
        const title = textOf(doc, 'work > work-title') || textOf(doc, 'movement-title') || baseName;
        let composer = '';
        doc.querySelectorAll('identification > creator').forEach(el => {
            const txt = (el.textContent || '').trim();
            if (txt && (!composer || el.getAttribute('type') === 'composer')) composer = txt;
        });

        const partMeta = new Map();
        doc.querySelectorAll('part-list > score-part').forEach((sp, idx) => {
            const id = sp.getAttribute('id') || `P${idx + 1}`;
            const name = textOf(sp, 'part-name') || `Guitarra ${idx + 1}`;
            const midiProgram = parseInt(textOf(sp, 'midi-instrument > midi-program') || '25', 10);
            partMeta.set(id, { id, name, midiProgram });
        });

        const tracks = [];
        let globalTempo = 120;
        let globalTimeSig = '4/4';
        let globalKey = 'C';
        let globalFifths = 0;
        let globalMode = 'major';
        const globalSections = [];

        const partEls = Array.from(doc.querySelectorAll('score-partwise > part'));
        partEls.forEach((partEl, pIdx) => {
            const partId = partEl.getAttribute('id') || `P${pIdx + 1}`;
            const pInfo = partMeta.get(partId) || { id: partId, name: `Guitarra ${pIdx + 1}`, midiProgram: 25 };

            let divisions = 2;
            let currentBeats = 4;
            let currentBeatType = 4;
            let currentFifths = 0;
            let currentMode = 'major';
            let octaveChange = 0;
            let stavesCount = 1;
            let tuning = [...DEFAULT_TUNING];
            let currentTempo = 120;

            const measures = [];
            const measureEls = Array.from(partEl.querySelectorAll(':scope > measure'));

            measureEls.forEach((mEl, mIdx) => {
                const mNum = parseInt(mEl.getAttribute('number') || String(mIdx + 1), 10);

                // Attributes
                mEl.querySelectorAll(':scope > attributes').forEach(ab => {
                    const divStr = textOf(ab, 'divisions');
                    if (divStr) divisions = Math.max(1, parseInt(divStr, 10));

                    const fStr = textOf(ab, 'key > fifths');
                    if (fStr !== '') currentFifths = parseInt(fStr, 10);
                    const modeStr = textOf(ab, 'key > mode');
                    if (modeStr) currentMode = modeStr;

                    const bStr = textOf(ab, 'time > beats');
                    const btStr = textOf(ab, 'time > beat-type');
                    if (bStr) currentBeats = parseInt(bStr, 10);
                    if (btStr) currentBeatType = parseInt(btStr, 10);

                    const stStr = textOf(ab, 'staves');
                    if (stStr) stavesCount = parseInt(stStr, 10);

                    const oc = textOf(ab, 'transpose > octave-change');
                    if (oc !== '') octaveChange = parseInt(oc, 10);

                    const tunings = ab.querySelectorAll('staff-tuning');
                    if (tunings.length >= 6) {
                        const parsed = new Array(6);
                        tunings.forEach(tb => {
                            const line = parseInt(tb.getAttribute('line') || '0', 10);
                            const step = textOf(tb, 'tuning-step');
                            const alter = parseInt(textOf(tb, 'tuning-alter') || '0', 10);
                            const oct = parseInt(textOf(tb, 'tuning-octave') || '2', 10);
                            if (line >= 1 && line <= 6 && step) {
                                parsed[6 - line] = pitchToMidi(step, alter, oct);
                            }
                        });
                        if (parsed.every(v => typeof v === 'number')) tuning = parsed;
                    }
                });

                // Direction: Tempo & Sections
                let sectionLabel = '';
                mEl.querySelectorAll(':scope > direction').forEach(db => {
                    const soundEl = db.querySelector('sound[tempo]');
                    if (soundEl) {
                        currentTempo = Math.round(parseFloat(soundEl.getAttribute('tempo')));
                        if (pIdx === 0 && mIdx === 0) globalTempo = currentTempo;
                    } else {
                        const pm = textOf(db, 'metronome > per-minute');
                        if (pm) {
                            const parsedBpm = Math.round(parseFloat(pm));
                            if (parsedBpm >= 30 && parsedBpm <= 300) {
                                currentTempo = parsedBpm;
                                if (pIdx === 0 && mIdx === 0) globalTempo = currentTempo;
                            }
                        }
                    }
                    const words = textOf(db, 'direction-type > words');
                    if (words && /[a-zA-Z0-9áéíóúÁÉÍÓÚñÑ]{2,}/.test(words) && !/^(let ring|P\.M\.|palm mute|sim\.|cresc|dim|rit|accel|B\s*X[-]*)$/i.test(words) && words.length <= 40) {
                        if (!sectionLabel) sectionLabel = words;
                    }
                    const reh = textOf(db, 'direction-type > rehearsal');
                    if (reh && !sectionLabel) sectionLabel = reh;
                });

                if (pIdx === 0 && mIdx === 0) {
                    globalTimeSig = `${currentBeats}/${currentBeatType}`;
                    globalFifths = currentFifths;
                    globalMode = currentMode;
                    globalKey = (currentMode === 'minor' ? FIFTHS_TO_MINOR : FIFTHS_TO_MAJOR)[String(currentFifths)] || 'C';
                }
                if (pIdx === 0 && sectionLabel) {
                    globalSections.push({ name: sectionLabel, measure: mNum, barIndex: mIdx });
                }

                // Barlines
                let repeatStart = false, repeatEnd = false, ending = '';
                mEl.querySelectorAll(':scope > barline').forEach(bl => {
                    if (bl.querySelector('repeat[direction="forward"]')) repeatStart = true;
                    if (bl.querySelector('repeat[direction="backward"]')) repeatEnd = true;
                    const endEl = bl.querySelector('ending[number]');
                    if (endEl) ending = endEl.getAttribute('number') || '';
                });

                // Walk child elements sequentially
                let cursorTick = 0;
                let lastNoteStartTick = 0;
                const chordsInMeasure = [];
                const staff1Notes = [];
                const staff2TabLookup = new Map();

                Array.from(mEl.children).forEach(child => {
                    const tag = child.tagName.toLowerCase();
                    if (tag === 'backup') {
                        const d = parseInt(textOf(child, 'duration') || '0', 10);
                        cursorTick = Math.max(0, cursorTick - d);
                        return;
                    }
                    if (tag === 'forward') {
                        const d = parseInt(textOf(child, 'duration') || '0', 10);
                        cursorTick += d;
                        return;
                    }
                    if (tag === 'harmony') {
                        const ch = formatHarmonyEl(child);
                        if (ch) chordsInMeasure.push({ beat: +(cursorTick / divisions).toFixed(3), symbol: ch });
                        return;
                    }
                    if (tag !== 'note') return;

                    const isGrace = Boolean(child.querySelector('grace'));
                    const isChord = Boolean(child.querySelector('chord'));
                    const isRest = Boolean(child.querySelector('rest'));
                    const staff = parseInt(textOf(child, 'staff') || '1', 10);
                    const voice = parseInt(textOf(child, 'voice') || '1', 10);
                    const durTicks = isGrace ? 0 : parseInt(textOf(child, 'duration') || '0', 10);
                    const typeStr = textOf(child, 'type');
                    const dots = child.querySelectorAll('dot').length;

                    const startTick = isChord ? lastNoteStartTick : cursorTick;
                    if (!isChord) {
                        lastNoteStartTick = cursorTick;
                        cursorTick += durTicks;
                    }

                    const sf = extractGpPiStringFret(child);
                    let writtenMidi = null, concertMidi = null, step = '', alter = 0, octave = 4;
                    if (!isRest) {
                        step = textOf(child, 'pitch > step');
                        alter = parseInt(textOf(child, 'pitch > alter') || '0', 10);
                        octave = parseInt(textOf(child, 'pitch > octave') || '4', 10);
                        if (step) {
                            writtenMidi = pitchToMidi(step, alter, octave);
                            concertMidi = writtenMidi + (octaveChange * 12);
                        }
                    }

                    if (stavesCount >= 2 && staff === 2) {
                        if (sf && !isRest) {
                            staff2TabLookup.set(`${voice}:${startTick}:${writtenMidi}`, sf);
                            staff2TabLookup.set(`${startTick}:${writtenMidi}`, sf);
                        }
                        return;
                    }

                    const noteObj = {
                        t: +(startTick / divisions).toFixed(4),
                        d: +(durTicks / divisions).toFixed(4),
                        v: voice,
                        r: isRest ? 1 : 0
                    };
                    if (typeStr) noteObj.ty = typeStr;
                    if (dots) noteObj.dt = dots;
                    if (isGrace) noteObj.gr = 1;
                    if (child.querySelector('tie[type="start"]')) noteObj.ts = 1;
                    if (child.querySelector('tie[type="stop"]')) noteObj.te = 1;

                    const tmEl = child.querySelector('time-modification');
                    if (tmEl) {
                        const a = parseInt(textOf(tmEl, 'actual-notes') || '0', 10);
                        const n = parseInt(textOf(tmEl, 'normal-notes') || '0', 10);
                        if (a && n) noteObj.tu = [a, n];
                    }

                    const tech = [];
                    if (child.querySelector('hammer-on[type="start"]')) tech.push('H');
                    if (child.querySelector('pull-off[type="start"]')) tech.push('P');
                    if (child.querySelector('slide[type="start"]')) tech.push('/');
                    if (child.querySelector('bend')) tech.push('b');
                    if (tech.length) noteObj.tx = tech.join('');
                    const lyrTxt = textOf(child, 'lyric > text');
                    if (lyrTxt) noteObj.ly = lyrTxt;

                    if (!isRest && writtenMidi !== null) {
                        const acc = alter === 1 ? '#' : alter === -1 ? 'b' : '';
                        noteObj.w = `${step}${acc}/${octave}`;
                        noteObj.m = concertMidi;
                        noteObj._wm = writtenMidi;
                        if (sf) { noteObj.s = sf.s; noteObj.f = sf.f; }
                    }
                    staff1Notes.push(noteObj);
                });

                staff1Notes.forEach(n => {
                    if (!n.r && (n.s === undefined || n.f === undefined)) {
                        const hit = staff2TabLookup.get(`${n.v}:${Math.round(n.t * divisions)}:${n._wm}`)
                            || staff2TabLookup.get(`${Math.round(n.t * divisions)}:${n._wm}`);
                        if (hit) {
                            n.s = hit.s; n.f = hit.f;
                        } else if (typeof n.m === 'number') {
                            let bestS = 1, bestF = 0, bestScore = 999;
                            for (let si = 0; si < 6; si++) {
                                const fret = n.m - tuning[si];
                                if (fret >= 0 && fret <= 19) {
                                    const score = Math.abs(fret - 5) + si * 0.5;
                                    if (score < bestScore) { bestScore = score; bestS = si + 1; bestF = fret; }
                                }
                            }
                            n.s = bestS; n.f = bestF;
                        }
                    }
                    delete n._wm;
                });

                staff1Notes.sort((a, b) => a.t - b.t || a.v - b.v);

                const mObj = { n: mNum, b: currentBeats, bt: currentBeatType, k: currentFifths, ev: staff1Notes };
                if (sectionLabel) mObj.sec = sectionLabel;
                if (currentTempo && mIdx === 0) mObj.bpm = currentTempo;
                if (chordsInMeasure.length) mObj.ch = chordsInMeasure;
                if (repeatStart) mObj.rs = 1;
                if (repeatEnd) mObj.re = 1;
                if (ending) mObj.end = ending;
                measures.push(mObj);
            });

            tracks.push({ id: pInfo.id, name: pInfo.name, midiProgram: pInfo.midiProgram, tuning, measures });
        });

        const totalMeasures = tracks[0] ? tracks[0].measures.length : 0;
        const [bTop, bBot] = globalTimeSig.split('/').map(Number);

        return {
            id: `${slugify(title)}-${Date.now().toString(36)}`,
            title,
            composer: composer || 'Importado desde Guitar Pro',
            aire: inferAire(globalTempo, bTop || 4, bBot || 4),
            key: globalKey,
            fifths: globalFifths,
            mode: globalMode,
            timeSignature: globalTimeSig,
            tempo: globalTempo,
            difficulty: totalMeasures > 80 ? 'Avanzado' : totalMeasures > 40 ? 'Intermedio' : 'Básico',
            description: `Partitura importada (${tracks.length} ${tracks.length === 1 ? 'pista' : 'pistas'}, ${totalMeasures} compases).`,
            sourceFile: filename,
            isCustomImport: true,
            totalMeasures,
            sections: globalSections,
            tracks
        };
    }

    global.parseMusicXmlInBrowser = parseMusicXmlInBrowser;
})(window);
