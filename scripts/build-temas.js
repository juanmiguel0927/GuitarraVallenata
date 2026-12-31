#!/usr/bin/env node
/**
 * Guitarra Vallenata — Compilador de Partituras MusicXML -> js/temasData.js
 *
 * Uso:
 *   1. Coloca tus archivos .xml / .musicxml (exportados desde Guitar Pro) en la carpeta `temas/`
 *   2. Ejecuta: node scripts/build-temas.js
 *   3. Se genera automáticamente `js/temasData.js` para funcionamiento 100% offline (Web + APK).
 */

const fs = require('fs');
const path = require('path');

const ROOT_DIR = path.resolve(__dirname, '..');
const TEMAS_DIR = path.join(ROOT_DIR, 'temas');
const METADATA_PATH = path.join(TEMAS_DIR, 'metadata.json');
const OUTPUT_PATH = path.join(ROOT_DIR, 'js', 'temasData.js');

const STEP_TO_SEMI = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const FIFTHS_TO_MAJOR = {
    '-7': 'Cb', '-6': 'Gb', '-5': 'Db', '-4': 'Ab', '-3': 'Eb', '-2': 'Bb', '-1': 'F',
    '0': 'C', '1': 'G', '2': 'D', '3': 'A', '4': 'E', '5': 'B', '6': 'F#', '7': 'C#'
};
const FIFTHS_TO_MINOR = {
    '-7': 'Abm', '-6': 'Ebm', '-5': 'Bbm', '-4': 'Fm', '-3': 'Cm', '-2': 'Gm', '-1': 'Dm',
    '0': 'Am', '1': 'Em', '2': 'Bm', '3': 'F#m', '4': 'C#m', '5': 'G#m', '6': 'D#m', '7': 'A#m'
};

// Standard guitar tuning (string 1 = high E4 -> string 6 = low E2)
const DEFAULT_GUITAR_TUNING = [64, 59, 55, 50, 45, 40];

function slugify(str) {
    return String(str || 'tema')
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '') || 'tema';
}

function decodeXmlEntities(str) {
    return String(str || '')
        .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'")
        .trim();
}

function getTagText(xml, tag) {
    const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'i');
    const m = re.exec(xml);
    return m ? decodeXmlEntities(m[1]) : '';
}

function getAttr(tagOpen, attrName) {
    const re = new RegExp(`${attrName}\\s*=\\s*["']([^"']*)["']`, 'i');
    const m = re.exec(tagOpen);
    return m ? m[1] : '';
}

function extractBlocks(xml, tag) {
    const results = [];
    const openRe = new RegExp(`<${tag}(\\s[^>]*)?>`, 'gi');
    let match;
    while ((match = openRe.exec(xml)) !== null) {
        const startIdx = match.index;
        const attrs = match[1] || '';
        const closeTag = `</${tag}>`;
        const closeIdx = xml.indexOf(closeTag, openRe.lastIndex);
        if (closeIdx === -1) break;
        const inner = xml.slice(openRe.lastIndex, closeIdx);
        results.push({ attrs, inner, full: xml.slice(startIdx, closeIdx + closeTag.length) });
        openRe.lastIndex = closeIdx + closeTag.length;
    }
    return results;
}

function pitchToMidi(step, alter, octave) {
    const semi = STEP_TO_SEMI[step] ?? 0;
    return (octave + 1) * 12 + semi + (alter || 0);
}

function midiToNoteName(midi, preferFlat = false) {
    const sharps = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
    const flats = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
    const names = preferFlat ? flats : sharps;
    const oct = Math.floor(midi / 12) - 1;
    return names[((midi % 12) + 12) % 12] + oct;
}

function formatHarmony(harmXml) {
    const rootStep = getTagText(harmXml, 'root-step');
    if (!rootStep) return '';
    const rootAlter = parseInt(getTagText(harmXml, 'root-alter') || '0', 10);
    const acc = rootAlter === 1 ? '#' : rootAlter === -1 ? 'b' : '';
    const kindRaw = getTagText(harmXml, 'kind');
    const kindMap = {
        'major': '', 'minor': 'm', 'dominant': '7', 'major-seventh': 'maj7',
        'minor-seventh': 'm7', 'diminished': 'dim', 'diminished-seventh': 'dim7',
        'half-diminished': 'm7b5', 'augmented': 'aug', 'suspended-fourth': 'sus4',
        'suspended-second': 'sus2', 'major-sixth': '6', 'minor-sixth': 'm6',
        'dominant-ninth': '9', 'major-ninth': 'maj9', 'minor-ninth': 'm9', 'power': '5'
    };
    const suffix = kindMap[kindRaw] ?? '';
    const bassStep = getTagText(harmXml, 'bass-step');
    let bass = '';
    if (bassStep) {
        const bassAlter = parseInt(getTagText(harmXml, 'bass-alter') || '0', 10);
        bass = '/' + bassStep + (bassAlter === 1 ? '#' : bassAlter === -1 ? 'b' : '');
    }
    return `${rootStep}${acc}${suffix}${bass}`;
}

function inferAire(tempo, beats, beatType) {
    if (beats === 6 && beatType === 8) return 'merengue';
    if (beats === 2 && beatType === 4 && tempo <= 95) return 'son';
    if (tempo >= 160) return 'puya';
    if (tempo <= 105) return 'son';
    return 'paseo';
}

function parseMusicXml(xmlContent, filename, metaOverride = {}) {
    const workTitle = getTagText(xmlContent, 'work-title')
        || getTagText(xmlContent, 'movement-title')
        || path.basename(filename, path.extname(filename));

    // Extract composer / artist
    let composer = '';
    const creatorRe = /<creator(?:\s+type=["']([^"']*)["'])?[^>]*>([\s\S]*?)<\/creator>/gi;
    let cm;
    while ((cm = creatorRe.exec(xmlContent)) !== null) {
        const val = decodeXmlEntities(cm[2]);
        if (val && (!composer || cm[1] === 'composer')) composer = val;
    }

    // Parse part-list
    const partListBlock = extractBlocks(xmlContent, 'part-list')[0];
    const scoreParts = partListBlock ? extractBlocks(partListBlock.inner, 'score-part') : [];
    const partMetaMap = new Map();
    scoreParts.forEach((sp, idx) => {
        const id = getAttr(sp.attrs, 'id') || `P${idx + 1}`;
        const name = getTagText(sp.inner, 'part-name') || `Guitarra ${idx + 1}`;
        const midiProgram = parseInt(getTagText(sp.inner, 'midi-program') || '25', 10);
        partMetaMap.set(id, { id, name, midiProgram });
    });

    // Parse each <part>
    const partBlocks = extractBlocks(xmlContent, 'part');
    const tracks = [];
    let globalTempo = 120;
    let globalTimeSig = '4/4';
    let globalKey = 'C';
    let globalFifths = 0;
    let globalMode = 'major';
    const globalSections = [];

    partBlocks.forEach((pb, pIdx) => {
        const partId = getAttr(pb.attrs, 'id') || `P${pIdx + 1}`;
        const pMeta = partMetaMap.get(partId) || { id: partId, name: `Guitarra ${pIdx + 1}`, midiProgram: 25 };

        let divisions = 2;
        let currentBeats = 4;
        let currentBeatType = 4;
        let currentFifths = 0;
        let currentMode = 'major';
        let octaveChange = 0;
        let stavesCount = 1;
        let tuning = [...DEFAULT_GUITAR_TUNING]; // string 1 (high) .. string 6 (low)
        let currentTempo = 120;

        const measureBlocks = extractBlocks(pb.inner, 'measure');
        const measures = [];

        measureBlocks.forEach((mb, mIdx) => {
            const mNum = parseInt(getAttr(mb.attrs, 'number') || String(mIdx + 1), 10);
            const mXml = mb.inner;

            // Attributes
            const attrBlocks = extractBlocks(mXml, 'attributes');
            attrBlocks.forEach(ab => {
                const divStr = getTagText(ab.inner, 'divisions');
                if (divStr) divisions = Math.max(1, parseInt(divStr, 10));

                const keyBlock = extractBlocks(ab.inner, 'key')[0];
                if (keyBlock) {
                    const fStr = getTagText(keyBlock.inner, 'fifths');
                    if (fStr !== '') currentFifths = parseInt(fStr, 10);
                    const modeStr = getTagText(keyBlock.inner, 'mode');
                    if (modeStr) currentMode = modeStr;
                }

                const timeBlock = extractBlocks(ab.inner, 'time')[0];
                if (timeBlock) {
                    const bStr = getTagText(timeBlock.inner, 'beats');
                    const btStr = getTagText(timeBlock.inner, 'beat-type');
                    if (bStr) currentBeats = parseInt(bStr, 10);
                    if (btStr) currentBeatType = parseInt(btStr, 10);
                }

                const stStr = getTagText(ab.inner, 'staves');
                if (stStr) stavesCount = parseInt(stStr, 10);

                const trBlock = extractBlocks(ab.inner, 'transpose')[0];
                if (trBlock) {
                    const oc = getTagText(trBlock.inner, 'octave-change');
                    if (oc !== '') octaveChange = parseInt(oc, 10);
                }

                // Extract tuning from staff-details
                const tuningBlocks = extractBlocks(ab.inner, 'staff-tuning');
                if (tuningBlocks.length >= 6) {
                    const parsedTuning = new Array(6);
                    tuningBlocks.forEach(tb => {
                        const line = parseInt(getAttr(tb.attrs, 'line') || '0', 10);
                        const step = getTagText(tb.inner, 'tuning-step');
                        const alter = parseInt(getTagText(tb.inner, 'tuning-alter') || '0', 10);
                        const oct = parseInt(getTagText(tb.inner, 'tuning-octave') || '2', 10);
                        if (line >= 1 && line <= 6 && step) {
                            // MusicXML line 1 = lowest string (string 6 in guitar), line 6 = highest string (string 1)
                            const strIdx = 6 - line;
                            parsedTuning[strIdx] = pitchToMidi(step, alter, oct);
                        }
                    });
                    if (parsedTuning.every(v => typeof v === 'number')) {
                        tuning = parsedTuning;
                    }
                }
            });

            // Tempo & Section labels from <direction>
            let sectionLabel = '';
            const dirBlocks = extractBlocks(mXml, 'direction');
            dirBlocks.forEach(db => {
                const soundRe = /<sound\s+[^>]*tempo=["']([0-9.]+)["']/i;
                const sm = soundRe.exec(db.inner);
                if (sm) {
                    currentTempo = Math.round(parseFloat(sm[1]));
                    if (pIdx === 0 && mIdx === 0) globalTempo = currentTempo;
                }
                const pm = getTagText(db.inner, 'per-minute');
                if (pm && !sm) {
                    const parsedBpm = Math.round(parseFloat(pm));
                    if (parsedBpm >= 30 && parsedBpm <= 300) {
                        currentTempo = parsedBpm;
                        if (pIdx === 0 && mIdx === 0) globalTempo = currentTempo;
                    }
                }
                const words = getTagText(db.inner, 'words');
                if (words && /[a-zA-Z0-9áéíóúÁÉÍÓÚñÑ]{2,}/.test(words) && !/^(let ring|P\.M\.|palm mute|sim\.|cresc|dim|rit|accel|B\s*X[-]*)$/i.test(words) && words.length <= 40) {
                    if (!sectionLabel) sectionLabel = words;
                }
                const rehearsal = getTagText(db.inner, 'rehearsal');
                if (rehearsal && !sectionLabel) sectionLabel = rehearsal;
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

            // Repeats & Endings
            let repeatStart = false;
            let repeatEnd = false;
            let ending = '';
            const barlineBlocks = extractBlocks(mXml, 'barline');
            barlineBlocks.forEach(bl => {
                if (/direction=["']forward["']/i.test(bl.inner)) repeatStart = true;
                if (/direction=["']backward["']/i.test(bl.inner)) repeatEnd = true;
                const endRe = /<ending\s+([^>]*)/i;
                const em = endRe.exec(bl.inner);
                if (em) {
                    const num = getAttr(em[1], 'number');
                    if (num) ending = num;
                }
            });

            // Walk sequential events (<note>, <backup>, <forward>, <harmony>) in document order!
            const tokenRe = /<(note|backup|forward|harmony)(\s[^>]*)?>([\s\S]*?)<\/\1>/gi;
            let cursorTick = 0;
            let lastNoteStartTick = 0;
            let lastNoteDuration = 0;

            const chordsInMeasure = [];
            const staff1Notes = [];
            const staff2TabLookup = new Map(); // `${voice}:${tick}:${midi}` -> { string, fret }

            let tm;
            while ((tm = tokenRe.exec(mXml)) !== null) {
                const tag = tm[1].toLowerCase();
                const body = tm[3];

                if (tag === 'backup') {
                    const d = parseInt(getTagText(body, 'duration') || '0', 10);
                    cursorTick = Math.max(0, cursorTick - d);
                    continue;
                }
                if (tag === 'forward') {
                    const d = parseInt(getTagText(body, 'duration') || '0', 10);
                    cursorTick += d;
                    continue;
                }
                if (tag === 'harmony') {
                    const ch = formatHarmony(body);
                    if (ch) {
                        chordsInMeasure.push({
                            beat: +(cursorTick / divisions).toFixed(3),
                            symbol: ch
                        });
                    }
                    continue;
                }

                // <note>
                const isGrace = /<grace[\s/>]/i.test(body);
                const isChord = /<chord[\s/>]/i.test(body);
                const isRest = /<rest[\s/>]/i.test(body);
                const staff = parseInt(getTagText(body, 'staff') || '1', 10);
                const voice = parseInt(getTagText(body, 'voice') || '1', 10);
                const durTicks = isGrace ? 0 : parseInt(getTagText(body, 'duration') || '0', 10);
                const typeStr = getTagText(body, 'type') || '';
                const dots = (body.match(/<dot[\s/>]/gi) || []).length;

                const startTick = isChord ? lastNoteStartTick : cursorTick;
                if (!isChord) {
                    lastNoteStartTick = cursorTick;
                    lastNoteDuration = durTicks;
                    cursorTick += durTicks;
                }

                // Extract string & fret (standard <technical> OR Guitar Pro <?GP ... ?> PI)
                const strMatch = /<string>(\d+)<\/string>/i.exec(body);
                const fretMatch = /<fret>(\d+)<\/fret>/i.exec(body);
                const strNum = strMatch ? parseInt(strMatch[1], 10) : null;
                const fretNum = fretMatch ? parseInt(fretMatch[1], 10) : null;

                // Pitch
                let writtenMidi = null;
                let concertMidi = null;
                let step = '';
                let alter = 0;
                let octave = 4;
                if (!isRest) {
                    step = getTagText(body, 'step');
                    alter = parseInt(getTagText(body, 'alter') || '0', 10);
                    octave = parseInt(getTagText(body, 'octave') || '4', 10);
                    if (step) {
                        writtenMidi = pitchToMidi(step, alter, octave);
                        concertMidi = writtenMidi + (octaveChange * 12);
                    }
                }

                // If this is Staff 2 (TAB), record string/fret lookup and skip duplicating into Staff 1
                if (stavesCount >= 2 && staff === 2) {
                    if (strNum !== null && fretNum !== null && !isRest) {
                        const key = `${voice}:${startTick}:${writtenMidi}`;
                        staff2TabLookup.set(key, { s: strNum, f: fretNum });
                        staff2TabLookup.set(`${startTick}:${writtenMidi}`, { s: strNum, f: fretNum });
                    }
                    continue;
                }

                // Ties & techniques
                const tieStart = /<tie[^>]*type=["']start["']/i.test(body);
                const tieStop = /<tie[^>]*type=["']stop["']/i.test(body);
                const tech = [];
                if (/<hammer-on[^>]*type=["']start["']/i.test(body)) tech.push('H');
                if (/<pull-off[^>]*type=["']start["']/i.test(body)) tech.push('P');
                if (/<slide[^>]*type=["']start["']/i.test(body)) tech.push('/');
                if (/<bend[\s>]/i.test(body)) tech.push('b');

                // Tuplet
                let tuplet = null;
                const tmBlock = extractBlocks(body, 'time-modification')[0];
                if (tmBlock) {
                    const actual = parseInt(getTagText(tmBlock.inner, 'actual-notes') || '0', 10);
                    const normal = parseInt(getTagText(tmBlock.inner, 'normal-notes') || '0', 10);
                    if (actual && normal) tuplet = [actual, normal];
                }

                // Keep only primary melodic/chordal voice (skip invisible backup/ghost voices if empty)
                const noteObj = {
                    t: +(startTick / divisions).toFixed(4),       // beat offset within measure (0-based, in quarters)
                    d: +(durTicks / divisions).toFixed(4),        // duration in quarter notes
                    v: voice,
                    r: isRest ? 1 : 0
                };
                if (typeStr) noteObj.ty = typeStr;
                if (dots) noteObj.dt = dots;
                if (isGrace) noteObj.gr = 1;
                if (tieStart) noteObj.ts = 1;
                if (tieStop) noteObj.te = 1;
                if (tuplet) noteObj.tu = tuplet;
                if (tech.length) noteObj.tx = tech.join('');
                const lyricBlock = extractBlocks(body, 'lyric')[0];
                if (lyricBlock) {
                    const lText = getTagText(lyricBlock.inner, 'text');
                    if (lText) noteObj.ly = lText;
                }

                if (!isRest && writtenMidi !== null) {
                    const accStr = alter === 1 ? '#' : alter === -1 ? 'b' : '';
                    noteObj.w = `${step}${accStr}/${octave}`;     // VexFlow key (written treble clef)
                    noteObj.m = concertMidi;                      // Concert MIDI pitch for audio & fretboard
                    noteObj._wm = writtenMidi;                    // temp for staff 2 lookup
                    if (strNum !== null && fretNum !== null) {
                        noteObj.s = strNum;
                        noteObj.f = fretNum;
                    }
                }

                staff1Notes.push(noteObj);
            }

            // Fill missing string/fret from Staff 2 lookup or derive ergonomically from tuning
            staff1Notes.forEach(n => {
                if (!n.r && (n.s === undefined || n.f === undefined)) {
                    const hit = staff2TabLookup.get(`${n.v}:${Math.round(n.t * divisions)}:${n._wm}`)
                        || staff2TabLookup.get(`${Math.round(n.t * divisions)}:${n._wm}`);
                    if (hit) {
                        n.s = hit.s;
                        n.f = hit.f;
                    } else if (typeof n.m === 'number') {
                        // Fallback: find best string/fret for concert MIDI
                        let bestS = 1, bestF = 0, bestScore = 999;
                        for (let si = 0; si < 6; si++) {
                            const fret = n.m - tuning[si];
                            if (fret >= 0 && fret <= 19) {
                                const score = Math.abs(fret - 5) + si * 0.5;
                                if (score < bestScore) { bestScore = score; bestS = si + 1; bestF = fret; }
                            }
                        }
                        n.s = bestS;
                        n.f = bestF;
                    }
                }
                delete n._wm;
            });

            // Group simultaneous notes (chords/double-stops) at same (voice, t) into compact events!
            // Keep events sorted by time t, voice v
            staff1Notes.sort((a, b) => a.t - b.t || a.v - b.v);

            const measureObj = {
                n: mNum,
                b: currentBeats,
                bt: currentBeatType,
                k: currentFifths,
                ev: staff1Notes
            };
            if (sectionLabel) measureObj.sec = sectionLabel;
            if (currentTempo && (mIdx === 0 || (measures[mIdx - 1] && measures[mIdx - 1]._tempo !== currentTempo))) {
                measureObj.bpm = currentTempo;
            }
            measureObj._tempo = currentTempo;
            if (chordsInMeasure.length) measureObj.ch = chordsInMeasure;
            if (repeatStart) measureObj.rs = 1;
            if (repeatEnd) measureObj.re = 1;
            if (ending) measureObj.end = ending;

            measures.push(measureObj);
        });

        // Strip internal _tempo
        measures.forEach(m => delete m._tempo);

        tracks.push({
            id: pMeta.id,
            name: pMeta.name,
            midiProgram: pMeta.midiProgram,
            tuning,
            measures
        });
    });

    const totalMeasures = tracks[0] ? tracks[0].measures.length : 0;
    const [bTop, bBot] = globalTimeSig.split('/').map(Number);
    const id = metaOverride.id || slugify(workTitle);

    return {
        id,
        title: metaOverride.title || workTitle,
        composer: metaOverride.composer || composer || 'Tradicional Vallenato',
        aire: metaOverride.aire || inferAire(globalTempo, bTop || 4, bBot || 4),
        key: metaOverride.key || globalKey,
        fifths: globalFifths,
        mode: globalMode,
        timeSignature: globalTimeSig,
        tempo: metaOverride.tempo || globalTempo,
        difficulty: metaOverride.difficulty || (totalMeasures > 80 ? 'Avanzado' : totalMeasures > 40 ? 'Intermedio' : 'Básico'),
        description: metaOverride.description || `Arreglo para guitarra vallenata (${tracks.length} ${tracks.length === 1 ? 'pista' : 'pistas'}, ${totalMeasures} compases).`,
        sourceFile: filename,
        totalMeasures,
        sections: globalSections,
        tracks
    };
}

function main() {
    if (!fs.existsSync(TEMAS_DIR)) {
        fs.mkdirSync(TEMAS_DIR, { recursive: true });
    }

    let metadata = {};
    if (fs.existsSync(METADATA_PATH)) {
        try {
            metadata = JSON.parse(fs.readFileSync(METADATA_PATH, 'utf8'));
        } catch (e) {
            console.warn('Advertencia leyendo temas/metadata.json:', e.message);
        }
    }

    const xmlFiles = fs.readdirSync(TEMAS_DIR)
        .filter(f => /\.(xml|musicxml)$/i.test(f))
        .sort((a, b) => a.localeCompare(b, 'es'));

    const songs = [];
    for (const file of xmlFiles) {
        const fullPath = path.join(TEMAS_DIR, file);
        const xml = fs.readFileSync(fullPath, 'utf8');
        const override = metadata[file] || metadata[slugify(path.basename(file, path.extname(file)))] || {};
        const song = parseMusicXml(xml, file, override);
        songs.push(song);
        console.log(`✓ ${song.title} — ${song.composer} | Aire: ${song.aire} | Tono: ${song.key} | ${song.tempo} BPM | ${song.timeSignature} | ${song.tracks.length} pista(s) | ${song.totalMeasures} compases | Secciones: ${song.sections.map(s => `${s.name}(c.${s.measure})`).join(', ') || 'ninguna'}`);
    }

    const outJs = `// ARCHIVO GENERADO AUTOMATICAMENTE POR scripts/build-temas.js
// Para agregar nuevos temas: coloca tus archivos .xml / .musicxml en la carpeta temas/
// y ejecuta: node scripts/build-temas.js
// También puedes cargar archivos .xml / .musicxml directamente desde la app.

window.VALLENATO_SONGS = ${JSON.stringify(songs)};
const VALLENATO_SONGS = window.VALLENATO_SONGS;
`;

    fs.writeFileSync(OUTPUT_PATH, outJs, 'utf8');
    console.log(`\nGenerado ${OUTPUT_PATH} (${(Buffer.byteLength(outJs, 'utf8') / 1024).toFixed(1)} KB) con ${songs.length} tema(s).`);
}

if (require.main === module) {
    main();
}

module.exports = { parseMusicXml };
