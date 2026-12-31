// --- GUITARRA VALLENATA: TEORÍA, AIRES, ACORDES, ESCALAS Y GLOSARIO ---

const SHARP_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const FLAT_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
const LATIN_MAP = {
    'C': 'Do', 'C#': 'Do♯', 'Db': 'Re♭', 'D': 'Re', 'D#': 'Re♯', 'Eb': 'Mi♭',
    'E': 'Mi', 'F': 'Fa', 'F#': 'Fa♯', 'Gb': 'Sol♭', 'G': 'Sol', 'G#': 'Sol♯',
    'Ab': 'La♭', 'A': 'La', 'A#': 'La♯', 'Bb': 'Si♭', 'B': 'Si'
};

const ALL_KEYS = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];

const FIFTHS_TO_KEY_SIGN = {
    '-7': 'Cb', '-6': 'Gb', '-5': 'Db', '-4': 'Ab', '-3': 'Eb', '-2': 'Bb', '-1': 'F',
    '0': 'C', '1': 'G', '2': 'D', '3': 'A', '4': 'E', '5': 'B', '6': 'F#', '7': 'C#'
};

function midiToNote(midi, preferFlat = false, includeOctave = true) {
    const names = preferFlat ? FLAT_NAMES : SHARP_NAMES;
    const pc = ((midi % 12) + 12) % 12;
    const oct = Math.floor(midi / 12) - 1;
    return includeOctave ? `${names[pc]}${oct}` : names[pc];
}

function formatNoteDisplay(noteOrMidi, namingMode = 'american', includeOctave = false, preferFlat = false) {
    let raw = typeof noteOrMidi === 'number' ? midiToNote(noteOrMidi, preferFlat, true) : String(noteOrMidi || 'C4');
    const m = /^([A-G][#b]?)(-?\d+)?/.exec(raw);
    if (!m) return raw;
    const base = m[1];
    const oct = m[2] || '';
    const formatted = namingMode === 'latin' ? (LATIN_MAP[base] || base) : base.replace('#', '♯').replace('b', '♭');
    return includeOctave && oct ? `${formatted}${oct}` : formatted;
}

function formatChordDisplay(symbol, namingMode = 'american') {
    if (!symbol) return '';
    if (namingMode !== 'latin') return symbol.replace(/#/g, '♯').replace(/b/g, '♭');
    return symbol.replace(/^([A-G][#b]?)/, (_, root) => LATIN_MAP[root] || root)
        .replace(/\/([A-G][#b]?)/, (_, bass) => '/' + (LATIN_MAP[bass] || bass));
}

function transposeChordSymbol(symbol, semitones, preferFlat = false) {
    if (!symbol || !semitones) return symbol;
    const shiftRoot = (r) => {
        const idx = SHARP_NAMES.indexOf(r) !== -1 ? SHARP_NAMES.indexOf(r) : FLAT_NAMES.indexOf(r);
        if (idx === -1) return r;
        const next = ((idx + semitones) % 12 + 12) % 12;
        return (preferFlat ? FLAT_NAMES : SHARP_NAMES)[next];
    };
    return symbol.replace(/^([A-G][#b]?)/, (_, r) => shiftRoot(r))
        .replace(/\/([A-G][#b]?)/, (_, b) => '/' + shiftRoot(b));
}

function keyToSemitone(keyStr) {
    const clean = String(keyStr || 'C').replace(/m$/, '');
    const i1 = SHARP_NAMES.indexOf(clean);
    if (i1 !== -1) return i1;
    const i2 = FLAT_NAMES.indexOf(clean);
    return i2 !== -1 ? i2 : 0;
}

// --- LOS 4 AIRES DEL VALLENATO ---
const VALLENATO_AIRES = {
    paseo: {
        id: 'paseo',
        name: 'Paseo Vallenato',
        short: 'Paseo',
        icon: '🌴',
        badgeClass: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/40',
        timeSignature: '4/4',
        defaultBpm: 132,
        bpmRange: '110 – 145 BPM',
        feel: 'Narrativo, romántico y cadencioso. Es el aire más popular del vallenato moderno y clásico.',
        guitarRole: 'La guitarra marcante alterna bajos en tiempos 1 y 3 con rasgueo sincopado y apagado (chancleteo); la guitarra puntera canta melodías en terceras y sextas paralelas.',
        strumPattern: [
            { beat: '1', sym: 'B', label: 'Bajo 1 (Tónica)' },
            { beat: '&', sym: '↑', label: 'Rasgueo arriba' },
            { beat: '2', sym: 'X', label: 'Apagado / Golpe' },
            { beat: '&', sym: '↑', label: 'Síncopa arriba' },
            { beat: '3', sym: 'B', label: 'Bajo 2 (5.ª)' },
            { beat: '&', sym: '↓', label: 'Rasgueo abajo' },
            { beat: '4', sym: 'X', label: 'Apagado' },
            { beat: '&', sym: '↑', label: 'Arrastre' }
        ],
        progressions: [
            { name: 'Clásico Mayor (I – V7 – V7 – I)', chords: ['F', 'C7', 'C7', 'F'] },
            { name: 'Paseo Romántico (I – IV – V7 – I)', chords: ['G', 'C', 'D7', 'G'] },
            { name: 'Vallenato Moderno (I – vi – IV – V7)', chords: ['F', 'Dm', 'Bb', 'C7'] },
            { name: 'Paseo Menor (i – iv – V7 – i)', chords: ['Dm', 'Gm', 'A7', 'Dm'] }
        ],
        examples: 'Dime Que Me Quieres, La Gota Fría, Matilde Lina, Jaime Molina'
    },
    merengue: {
        id: 'merengue',
        name: 'Merengue Vallenato',
        short: 'Merengue',
        icon: '🔥',
        badgeClass: 'bg-orange-500/15 text-orange-700 dark:text-orange-300 border-orange-500/40',
        timeSignature: '6/8',
        defaultBpm: 150,
        bpmRange: '135 – 170 BPM',
        feel: 'Alegre, bailable y en compás ternario (6/8). Muy exigente en la mano derecha.',
        guitarRole: 'Acompañamiento ágil en subdivisión de 6 corcheas (1-2-3, 4-5-6) con bajo marcado en el pulso 1 y acento seco en el 4. Punteos con tresillos rápidos.',
        strumPattern: [
            { beat: '1', sym: 'B', label: 'Bajo tónica' },
            { beat: '2', sym: '↓', label: 'Rasgueo corto' },
            { beat: '3', sym: '↑', label: 'Subida ligera' },
            { beat: '4', sym: 'X', label: 'Apagado fuerte' },
            { beat: '5', sym: 'B', label: 'Bajo 5.ª' },
            { beat: '6', sym: '↑', label: 'Impulso' }
        ],
        progressions: [
            { name: 'Merengue Tradicional (I – V7 – I – V7)', chords: ['A', 'E7', 'A', 'E7'] },
            { name: 'Cadencia Festiva (I – IV – V7 – I)', chords: ['D', 'G', 'A7', 'D'] },
            { name: 'Merengue Menor (i – V7 – i – iv)', chords: ['Am', 'E7', 'Am', 'Dm'] }
        ],
        examples: 'La Brasilera, El Mejoral, Mi Hermano y Yo, Compae Chipuco'
    },
    son: {
        id: 'son',
        name: 'Son Vallenato',
        short: 'Son',
        icon: '🌙',
        badgeClass: 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 border-cyan-500/40',
        timeSignature: '2/4',
        defaultBpm: 88,
        bpmRange: '76 – 102 BPM',
        feel: 'Lento, nostálgico y profundo. El bajo tiene protagonismo absoluto con respuesta expresiva.',
        guitarRole: 'Bajos profundos y sostenidos en 6.ª y 5.ª cuerda con contratiempos pausados; el punteo usa vibrato amplio, arpegios y notas largas cantábiles.',
        strumPattern: [
            { beat: '1', sym: 'B', label: 'Bajo profundo' },
            { beat: '&', sym: '↓', label: 'Acorde suave' },
            { beat: '2', sym: 'X', label: 'Apagado seco' },
            { beat: '&', sym: 'B', label: 'Bajo anticipado' }
        ],
        progressions: [
            { name: 'Son Nostálgico (I – IV – V7 – I)', chords: ['E', 'A', 'B7', 'E'] },
            { name: 'Son en Menor (i – iv – V7 – i)', chords: ['Em', 'Am', 'B7', 'Em'] },
            { name: 'Son Clásico (I – I7 – IV – V7)', chords: ['C', 'C7', 'F', 'G7'] }
        ],
        examples: 'Yo Soy el Son, Alicia Adorada, Fidelina, Amor Sensible'
    },
    puya: {
        id: 'puya',
        name: 'Puya Vallenata',
        short: 'Puya',
        icon: '⚡',
        badgeClass: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/40',
        timeSignature: '4/4',
        defaultBpm: 175,
        bpmRange: '160 – 205 BPM',
        feel: 'El aire más veloz y virtuoso del vallenato. Ideal para exhibir precisión en púa alterna y mano derecha.',
        guitarRole: 'Rasgueo muy seco, veloz y percusivo imitando la caja vallenata; el punteo emplea escalas rápidas, arpegios en semicorcheas y ligados.',
        strumPattern: [
            { beat: '1', sym: 'B', label: 'Bajo rápido' },
            { beat: '&', sym: 'X', label: 'Corte seco' },
            { beat: '2', sym: '↑', label: 'Acento agudo' },
            { beat: '&', sym: '↓', label: 'Empuje' },
            { beat: '3', sym: 'B', label: 'Bajo 5.ª' },
            { beat: '&', sym: 'X', label: 'Corte seco' },
            { beat: '4', sym: '↑', label: 'Acento' },
            { beat: '&', sym: '↓', label: 'Cierre' }
        ],
        progressions: [
            { name: 'Puya de Festival (I – V7 – I – V7)', chords: ['G', 'D7', 'G', 'D7'] },
            { name: 'Puya Menor Virtuosa (i – V7 – i – V7)', chords: ['Am', 'E7', 'Am', 'E7'] },
            { name: 'Remate Rápido (I – IV – V7 – I)', chords: ['A', 'D', 'E7', 'A'] }
        ],
        examples: 'La Puya Loca, Pedazo de Acordeón, Déjala Vení'
    }
};

// --- ACORDES ESENCIALES DE GUITARRA VALLENATA ---
// frets: [str6, str5, str4, str3, str2, str1] (-1 = mute, 0 = open)
const VALLENATO_CHORDS = [
    { symbol: 'F', name: 'Fa Mayor', frets: [1, 3, 3, 2, 1, 1], fingers: ['1', '3', '4', '2', '1', '1'], baseFret: 1, midi: [41, 48, 53, 57, 60, 65] },
    { symbol: 'C7', name: 'Do Séptima', frets: [-1, 3, 2, 3, 1, 0], fingers: ['', '3', '2', '4', '1', '0'], baseFret: 1, midi: [48, 52, 58, 60, 64] },
    { symbol: 'Bb', name: 'Si♭ Mayor', frets: [-1, 1, 3, 3, 3, 1], fingers: ['', '1', '2', '3', '4', '1'], baseFret: 1, midi: [46, 53, 58, 62, 65] },
    { symbol: 'Dm', name: 'Re Menor', frets: [-1, -1, 0, 2, 3, 1], fingers: ['', '', '0', '2', '3', '1'], baseFret: 1, midi: [50, 57, 62, 65] },
    { symbol: 'Gm', name: 'Sol Menor', frets: [3, 5, 5, 3, 3, 3], fingers: ['1', '3', '4', '1', '1', '1'], baseFret: 3, midi: [43, 50, 55, 58, 62, 67] },
    { symbol: 'A7', name: 'La Séptima', frets: [-1, 0, 2, 0, 2, 0], fingers: ['', '0', '2', '0', '3', '0'], baseFret: 1, midi: [45, 52, 55, 61, 64] },
    { symbol: 'C', name: 'Do Mayor', frets: [-1, 3, 2, 0, 1, 0], fingers: ['', '3', '2', '0', '1', '0'], baseFret: 1, midi: [48, 52, 55, 60, 64] },
    { symbol: 'G', name: 'Sol Mayor', frets: [3, 2, 0, 0, 0, 3], fingers: ['2', '1', '0', '0', '0', '3'], baseFret: 1, midi: [43, 47, 50, 55, 59, 67] },
    { symbol: 'D7', name: 'Re Séptima', frets: [-1, -1, 0, 2, 1, 2], fingers: ['', '', '0', '2', '1', '3'], baseFret: 1, midi: [50, 57, 60, 66] },
    { symbol: 'D', name: 'Re Mayor', frets: [-1, -1, 0, 2, 3, 2], fingers: ['', '', '0', '1', '3', '2'], baseFret: 1, midi: [50, 57, 62, 66] },
    { symbol: 'A', name: 'La Mayor', frets: [-1, 0, 2, 2, 2, 0], fingers: ['', '0', '1', '2', '3', '0'], baseFret: 1, midi: [45, 52, 57, 61, 64] },
    { symbol: 'E7', name: 'Mi Séptima', frets: [0, 2, 0, 1, 0, 0], fingers: ['0', '2', '0', '1', '0', '0'], baseFret: 1, midi: [40, 47, 50, 56, 59, 64] },
    { symbol: 'E', name: 'Mi Mayor', frets: [0, 2, 2, 1, 0, 0], fingers: ['0', '2', '3', '1', '0', '0'], baseFret: 1, midi: [40, 47, 52, 56, 59, 64] },
    { symbol: 'Am', name: 'La Menor', frets: [-1, 0, 2, 2, 1, 0], fingers: ['', '0', '2', '3', '1', '0'], baseFret: 1, midi: [45, 52, 57, 60, 64] },
    { symbol: 'Em', name: 'Mi Menor', frets: [0, 2, 2, 0, 0, 0], fingers: ['0', '2', '3', '0', '0', '0'], baseFret: 1, midi: [40, 47, 52, 55, 59, 64] },
    { symbol: 'B7', name: 'Si Séptima', frets: [-1, 2, 1, 2, 0, 2], fingers: ['', '2', '1', '3', '0', '4'], baseFret: 1, midi: [47, 51, 57, 59, 66] }
];

// --- ESCALAS Y RECURSOS DE PUNTEO VALLENATO ---
const VALLENATO_SCALES = [
    {
        id: 'major',
        name: 'Escala Mayor (Jónica)',
        intervals: [0, 2, 4, 5, 7, 9, 11, 12],
        degrees: ['1', '2', '3', '4', '5', '6', '7', '8'],
        desc: 'Base fundamental de los paseos y merengues vallenatos en tonalidad mayor. Úsala para construir melodías claras y cierres sobre tónica y dominante.'
    },
    {
        id: 'thirds',
        name: 'Punteo en Terceras Paralelas',
        intervals: [0, 2, 4, 5, 7, 9, 11, 12],
        harmonyInterval: 3, // diatonic 3rd above
        isDoubleStop: true,
        degrees: ['1+3', '2+4', '3+5', '4+6', '5+7', '6+8', '7+9', '8+10'],
        desc: 'El sonido más emblemático del punteo vallenato (imitando las dos voces del acordeón). Se toca principalmente en cuerdas 1–2 y 2–3.'
    },
    {
        id: 'sixths',
        name: 'Punteo en Sextas Paralelas',
        intervals: [0, 2, 4, 5, 7, 9, 11, 12],
        harmonyInterval: 6, // diatonic 6th above
        isDoubleStop: true,
        degrees: ['1+6', '2+7', '3+8', '4+9', '5+10', '6+11', '7+12', '8+13'],
        desc: 'Intervalo abierto muy usado en intros románticas y respuestas de paseo y son vallenato (cuerdas 1–3 y 2–4).'
    },
    {
        id: 'harmonic-minor',
        name: 'Escala Menor Armónica',
        intervals: [0, 2, 3, 5, 7, 8, 11, 12],
        degrees: ['1', '2', '♭3', '4', '5', '♭6', '7', '8'],
        desc: 'Indispensable en paseos y sones menores (ej. Dm – Gm – A7). La sensible (7 mayor) genera la tensión característica sobre el acorde V7.'
    },
    {
        id: 'natural-minor',
        name: 'Escala Menor Natural (Eólica)',
        intervals: [0, 2, 3, 5, 7, 8, 10, 12],
        degrees: ['1', '2', '♭3', '4', '5', '♭6', '♭7', '8'],
        desc: 'Sonoridad nostálgica y profunda ideal para versos y puentes en tonalidades menores.'
    },
    {
        id: 'major-pent',
        name: 'Pentatónica Mayor Vallenata',
        intervals: [0, 2, 4, 7, 9, 12],
        degrees: ['1', '2', '3', '5', '6', '8'],
        desc: 'Excelente para fraseos veloces en puya y merengue sin notas de choque.'
    },
    {
        id: 'triad-arpeggio',
        name: 'Arpegio de Tríada Mayor + 6.ª',
        intervals: [0, 4, 7, 9, 12, 16, 12, 7],
        degrees: ['1', '3', '5', '6', '8', '10', '8', '5'],
        desc: 'Recurso clásico para adornar los finales de frase y bordoneos de respuesta.'
    }
];

// --- GLOSARIO VALLENATO ---
const VALLENATO_GLOSSARY = [
    { term: 'Paseo Vallenato', def: 'Aire en 4/4 de tempo moderado (110–145 BPM), base del repertorio romántico y narrativo. Combina bajo alternado y apagado sincopado.' },
    { term: 'Merengue Vallenato', def: 'Aire alegre en compás de 6/8 (135–170 BPM) con acento bailable ternario.' },
    { term: 'Son Vallenato', def: 'Aire lento en 2/4 (76–102 BPM) con protagonismo de los bajos profundos y fraseo nostálgico.' },
    { term: 'Puya Vallenata', def: 'Aire veloz en 4/4 (160–205 BPM) usado en finales de fiesta y competencias de virtuosismo.' },
    { term: 'Guitarra Puntera', def: 'Guitarra líder encargada de la introducción, los intermedios y los adornos melódicos (punteos), frecuentemente en terceras y sextas.' },
    { term: 'Guitarra Marcante', def: 'Guitarra acompañante que lleva el pulso armónico y rítmico alternando bajos y rasgueos con apagado.' },
    { term: 'Terceras y Sextas Paralelas', def: 'Dos notas tocadas simultáneamente a distancia diatónica de 3.ª o 6.ª; replican la armonización tradicional del acordeón vallenato.' },
    { term: 'Apagado (Chancleteo)', def: 'Golpe percusivo con la palma o dedos de la mano derecha que silencia brevemente las cuerdas para dar sabor rítmico.' },
    { term: 'Bucle A–B', def: 'Herramienta para repetir automáticamente un rango de compases (por ejemplo, del compás 1 al 12 de la Intro) hasta dominarlo.' },
    { term: 'Tablatura (TAB)', def: 'Sistema de 6 líneas que representa las 6 cuerdas de la guitarra (arriba la 1.ª cuerda Mi agudo, abajo la 6.ª cuerda Mi grave) con el número de traste exacto.' }
];
