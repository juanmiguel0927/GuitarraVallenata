// --- DIAPASÓN INTERACTIVO DE GUITARRA VALLENATA (LUTHIER ROSEWOOD SVG) ---
// Muestra posiciones exactas (cuerda + traste) sincronizadas con la partitura/tablatura,
// escalas de punteo en zonas 1-5 y diagramas de acordes vallenatos.

const GV_GUITAR_STRINGS = [
    { num: 1, name: 'E', openMidi: 64, gauge: 1.2 },
    { num: 2, name: 'B', openMidi: 59, gauge: 1.6 },
    { num: 3, name: 'G', openMidi: 55, gauge: 2.0 },
    { num: 4, name: 'D', openMidi: 50, gauge: 2.5 },
    { num: 5, name: 'A', openMidi: 45, gauge: 3.0 },
    { num: 6, name: 'E', openMidi: 40, gauge: 3.6 }
];

const GV_FRET_ZONES = {
    auto:  { label: 'Auto (Tema)', minFret: 0, maxFret: 15 },
    zone1: { label: 'Tr. 0–5', minFret: 0, maxFret: 5 },
    zone2: { label: 'Tr. 3–9', minFret: 3, maxFret: 9 },
    zone3: { label: 'Tr. 7–12', minFret: 7, maxFret: 12 },
    zone4: { label: 'Tr. 10–15', minFret: 10, maxFret: 15 },
    all:   { label: 'Todo (0–15)', minFret: 0, maxFret: 15 }
};

/**
 * Renderiza el diapasón interactivo de guitarra con notas activas (en vivo o escala).
 * @param {HTMLElement} container
 * @param {Object} opts
 *   - activePositions: Array<{ s: 1..6, f: 0..20, m?: number, label?: string, isPrimary?: boolean }>
 *   - ghostPositions: Array<{ s: 1..6, f: 0..20, label?: string }> (notas de referencia de la escala/compás)
 *   - minFret, maxFret, namingMode, preferFlat, title
 */
function renderGuitarFretboard(container, opts = {}) {
    if (!container) return;
    const {
        activePositions = [],
        ghostPositions = [],
        minFret: reqMin,
        maxFret: reqMax,
        namingMode = (window.gvNamingMode || 'american'),
        preferFlat = false,
        capo = 0,
        title = 'Diapasón de Guitarra (toca cualquier traste para escuchar)'
    } = opts;

    // Auto-calculate visible fret range so active notes are always centered and clearly visible
    let minFret = typeof reqMin === 'number' ? reqMin : 0;
    let maxFret = typeof reqMax === 'number' ? reqMax : 15;
    if (reqMin === undefined && reqMax === undefined && activePositions.length) {
        const frets = activePositions.map(p => p.f).filter(f => typeof f === 'number');
        const hi = Math.max(...frets, 5);
        const lo = Math.min(...frets, 0);
        minFret = lo <= 2 ? 0 : Math.max(0, lo - 2);
        maxFret = Math.max(minFret + 12, Math.min(20, hi + 3));
    }

    const showNut = minFret === 0;
    const startFret = showNut ? 1 : minFret;
    const fretCount = Math.max(5, maxFret - startFret + 1);

    const padLeft = 44;
    const padRight = 18;
    const padTop = 26;
    const padBottom = 26;
    const fretW = fretCount > 12 ? 46 : fretCount > 8 ? 58 : 74;
    const strH = 26;
    const boardW = fretCount * fretW;
    const boardH = 5 * strH;
    const svgW = padLeft + boardW + padRight;
    const svgH = padTop + boardH + padBottom;

    const inlays = [3, 5, 7, 9, 12, 15, 17, 19];

    // Build lookup maps
    const activeMap = new Map();
    activePositions.forEach(p => {
        if (p && p.s >= 1 && p.s <= 6 && p.f >= 0) {
            activeMap.set(`${p.s}-${p.f}`, p);
        }
    });
    const ghostMap = new Map();
    ghostPositions.forEach(p => {
        if (p && p.s >= 1 && p.s <= 6 && p.f >= 0 && !activeMap.has(`${p.s}-${p.f}`)) {
            ghostMap.set(`${p.s}-${p.f}`, p);
        }
    });

    let svg = `<svg viewBox="0 0 ${svgW} ${svgH}" class="w-full h-auto select-none" style="max-height:210px;" role="img" aria-label="${title}">
      <defs>
        <linearGradient id="gvWoodGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#3B2314"/>
          <stop offset="50%" stop-color="#2B180D"/>
          <stop offset="100%" stop-color="#1E1008"/>
        </linearGradient>
      </defs>
      <!-- Rosewood fretboard body -->
      <rect x="${padLeft}" y="${padTop - 8}" width="${boardW}" height="${boardH + 16}" rx="6" fill="url(#gvWoodGrad)" stroke="#5C3A21" stroke-width="1.5"/>`;

    // Ivory Nut if fret 0 is visible
    if (showNut) {
        svg += `<rect x="${padLeft - 4}" y="${padTop - 8}" width="7" height="${boardH + 16}" rx="2" fill="#F8FAFC" stroke="#CBD5E1" stroke-width="1"/>`;
    }

    // Capo metallic golden bar when capo > 0
    if (capo > 0 && capo >= startFret && capo <= maxFret) {
        const capoX = padLeft + (capo - startFret) * fretW + fretW / 2 - 4;
        svg += `<rect x="${capoX}" y="${padTop - 12}" width="8" height="${boardH + 24}" rx="4" fill="#F59E0B" stroke="#FEF3C7" stroke-width="1.5" opacity="0.92"/>`;
        svg += `<text x="${capoX + 4}" y="${padTop - 15}" text-anchor="middle" font-size="9" font-weight="800" fill="#F59E0B">CAPO ${capo}</text>`;
    }

    // Frets & Pearl Inlays & Fret Numbers
    for (let i = 0; i <= fretCount; i++) {
        const x = padLeft + i * fretW;
        if (i > 0) {
            svg += `<line x1="${x}" y1="${padTop - 7}" x2="${x}" y2="${padTop + boardH + 7}" stroke="#CBD5E1" stroke-width="2" opacity="0.72"/>`;
            const fNum = startFret + i - 1;
            const cx = x - fretW / 2;
            // Inlay dots
            if (inlays.includes(fNum)) {
                if (fNum === 12) {
                    svg += `<circle cx="${cx}" cy="${padTop + strH * 1.5}" r="4.5" fill="#E2E8F0" opacity="0.32"/>`;
                    svg += `<circle cx="${cx}" cy="${padTop + strH * 3.5}" r="4.5" fill="#E2E8F0" opacity="0.32"/>`;
                } else {
                    svg += `<circle cx="${cx}" cy="${padTop + strH * 2.5}" r="4.8" fill="#E2E8F0" opacity="0.32"/>`;
                }
            }
            // Fret number label
            svg += `<text x="${cx}" y="${padTop + boardH + 22}" text-anchor="middle" font-size="11" font-weight="700" fill="currentColor" opacity="0.65">${fNum}</text>`;
        }
    }

    // Strings & Open String Labels
    GV_GUITAR_STRINGS.forEach((st, idx) => {
        const y = padTop + idx * strH;
        const color = idx >= 3 ? '#D9A05B' : '#E2E8F0';
        svg += `<line x1="${padLeft}" y1="${y}" x2="${padLeft + boardW}" y2="${y}" stroke="${color}" stroke-width="${st.gauge}" opacity="0.88"/>`;
        const openLbl = formatNoteDisplay(st.openMidi, namingMode, false, preferFlat);
        svg += `<text x="${padLeft - 24}" y="${y + 4}" text-anchor="middle" font-size="11" font-weight="800" fill="currentColor" opacity="0.75">${st.num}·${openLbl}</text>`;

        // Interactive invisible hit zones for open string (fret 0) and fretted notes
        if (showNut) {
            svg += `<circle class="gv-fret-hit cursor-pointer" data-midi="${st.openMidi}" data-str="${st.num}" data-fret="0" cx="${padLeft - 10}" cy="${y}" r="11" fill="transparent"/>`;
        }
        for (let i = 0; i < fretCount; i++) {
            const fNum = startFret + i;
            const cx = padLeft + i * fretW + fretW / 2;
            const midi = st.openMidi + fNum;
            svg += `<rect class="gv-fret-hit cursor-pointer" data-midi="${midi}" data-str="${st.num}" data-fret="${fNum}" x="${padLeft + i * fretW + 2}" y="${y - 11}" width="${fretW - 4}" height="22" fill="transparent"/>`;
        }
    });

    // Ghost (reference) notes
    ghostMap.forEach(p => {
        const y = padTop + (p.s - 1) * strH;
        const cx = p.f === 0 ? (padLeft - 10) : (padLeft + (p.f - startFret) * fretW + fretW / 2);
        if (p.f > 0 && (p.f < startFret || p.f > maxFret)) return;
        const midi = GV_GUITAR_STRINGS[p.s - 1].openMidi + p.f;
        const lbl = p.label || formatNoteDisplay(midi, namingMode, false, preferFlat);
        svg += `<g class="gv-fret-hit cursor-pointer" data-midi="${midi}" data-str="${p.s}" data-fret="${p.f}" opacity="0.45">
            <circle cx="${cx}" cy="${y}" r="10" fill="#0891B2" stroke="#E0F2FE" stroke-width="1.2"/>
            <text x="${cx}" y="${y + 3.5}" text-anchor="middle" font-size="9.5" font-weight="700" fill="#FFFFFF">${lbl}</text>
        </g>`;
    });

    // Active (currently played / primary) notes
    activeMap.forEach(p => {
        const y = padTop + (p.s - 1) * strH;
        const cx = p.f === 0 ? (padLeft - 10) : (padLeft + (p.f - startFret) * fretW + fretW / 2);
        if (p.f > 0 && (p.f < startFret || p.f > maxFret)) return;
        const midi = typeof p.m === 'number' ? p.m : (GV_GUITAR_STRINGS[p.s - 1].openMidi + p.f);
        const lbl = p.label || formatNoteDisplay(midi, namingMode, false, preferFlat);
        const fill = p.isPrimary === false ? '#0891B2' : '#F59E0B';
        svg += `<g class="gv-fret-hit cursor-pointer" data-midi="${midi}" data-str="${p.s}" data-fret="${p.f}">
            <circle cx="${cx}" cy="${y}" r="12.5" fill="${fill}" stroke="#FFFFFF" stroke-width="2"/>
            <text x="${cx}" y="${y + 4}" text-anchor="middle" font-size="10.5" font-weight="800" fill="#0F172A">${lbl}</text>
        </g>`;
    });

    svg += `</svg>`;
    container.innerHTML = `
        <div class="flex items-center justify-between gap-2 mb-1.5 px-1">
            <span class="text-xs font-bold theme-heading">🎸 ${title}</span>
            <span class="text-[11px] theme-muted">Trastes ${minFret}–${maxFret}</span>
        </div>
        <div class="overflow-x-auto pb-1">${svg}</div>
    `;

    // Wire tap-to-play on every fret
    container.querySelectorAll('.gv-fret-hit').forEach(el => {
        el.addEventListener('click', () => {
            const midi = parseInt(el.dataset.midi, 10);
            if (!isNaN(midi)) {
                ensureGvAudioReady().then(ok => {
                    if (ok) playGuitarMidiNote(midi, 0.75, 0.85);
                });
            }
        });
    });
}

/**
 * Renderiza un diagrama compacto vertical de acorde de guitarra (para la pestaña Ritmos y Acordes).
 */
function renderChordDiagramSVG(chord, namingMode = 'american') {
    const w = 112, h = 128;
    const padL = 20, padT = 26, strSp = 14, fretSp = 19;
    const startFret = chord.baseFret || 1;

    let svg = `<svg viewBox="0 0 ${w} ${h}" class="w-28 h-32 mx-auto select-none">`;
    // Chord title
    svg += `<text x="${w / 2}" y="14" text-anchor="middle" font-size="13" font-weight="800" fill="currentColor">${formatChordDisplay(chord.symbol, namingMode)}</text>`;

    // Nut or baseFret label
    if (startFret === 1) {
        svg += `<line x1="${padL}" y1="${padT}" x2="${padL + 5 * strSp}" y2="${padT}" stroke="currentColor" stroke-width="3.5"/>`;
    } else {
        svg += `<text x="${padL - 12}" y="${padT + fretSp * 0.75}" text-anchor="middle" font-size="10" font-weight="700" fill="currentColor">${startFret}tr</text>`;
        svg += `<line x1="${padL}" y1="${padT}" x2="${padL + 5 * strSp}" y2="${padT}" stroke="currentColor" stroke-width="1.2" opacity="0.5"/>`;
    }

    // 4 fret lines
    for (let f = 1; f <= 4; f++) {
        const y = padT + f * fretSp;
        svg += `<line x1="${padL}" y1="${y}" x2="${padL + 5 * strSp}" y2="${y}" stroke="currentColor" stroke-width="1" opacity="0.35"/>`;
    }
    // 6 strings
    for (let s = 0; s < 6; s++) {
        const x = padL + s * strSp;
        svg += `<line x1="${x}" y1="${padT}" x2="${x}" y2="${padT + 4 * fretSp}" stroke="currentColor" stroke-width="${1.8 - s * 0.16}" opacity="0.65"/>`;
    }

    // Dots, X and O
    chord.frets.forEach((fVal, sIdx) => {
        const x = padL + sIdx * strSp;
        if (fVal === -1) {
            svg += `<text x="${x}" y="${padT - 5}" text-anchor="middle" font-size="10" font-weight="700" fill="#EF4444">×</text>`;
        } else if (fVal === 0) {
            svg += `<circle cx="${x}" cy="${padT - 8}" r="3.2" fill="none" stroke="currentColor" stroke-width="1.3"/>`;
        } else {
            const relFret = fVal - startFret + 1;
            if (relFret >= 1 && relFret <= 4) {
                const y = padT + (relFret - 0.5) * fretSp;
                svg += `<circle cx="${x}" cy="${y}" r="5.5" fill="#D97706"/>`;
                const fing = chord.fingers && chord.fingers[sIdx];
                if (fing) {
                    svg += `<text x="${x}" y="${y + 3}" text-anchor="middle" font-size="8.5" font-weight="800" fill="#FFFFFF">${fing}</text>`;
                }
            }
        }
    });

    svg += `</svg>`;
    return svg;
}
