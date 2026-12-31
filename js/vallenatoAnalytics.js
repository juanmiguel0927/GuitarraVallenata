// --- GAMIFICACIÓN, ANALÍTICA VISUAL (DONUT + BARRAS) Y MATRIZ DOFA VALLENATA ---

let gvGamification = {
    xp: 0,
    streakDays: 1,
    lastDate: '',
    songsPracticed: [],
    airesPracticed: [],
    scalesPracticed: [],
    guidedStepsDone: 0,
    earCorrect: 0,
    earTotal: 0
};

const VALLENATO_RANKS = [
    { minXp: 0, title: 'Aprendiz Parrandero', icon: '🎵' },
    { minXp: 200, title: 'Guitarrista Marcante', icon: '🎸' },
    { minXp: 550, title: 'Puntero en Formación', icon: '🌴' },
    { minXp: 1100, title: 'Puntero Mayor', icon: '🔥' },
    { minXp: 2000, title: 'Maestro de Guitarra Vallenata', icon: '🏆' }
];

function loadGvGamification() {
    try {
        const saved = localStorage.getItem('gvGamification');
        if (saved) gvGamification = { ...gvGamification, ...JSON.parse(saved) };
    } catch (_) {}
    const today = new Date().toISOString().slice(0, 10);
    if (!gvGamification.lastDate) {
        gvGamification.lastDate = today;
        gvGamification.streakDays = 1;
    } else if (gvGamification.lastDate !== today) {
        const diff = Math.round((new Date(today) - new Date(gvGamification.lastDate)) / 86400000);
        gvGamification.streakDays = diff === 1 ? gvGamification.streakDays + 1 : 1;
        gvGamification.lastDate = today;
    }
    saveGvGamification();
}

function saveGvGamification() {
    try { localStorage.setItem('gvGamification', JSON.stringify(gvGamification)); } catch (_) {}
}

function gvAwardXP(amount, category, itemId) {
    gvGamification.xp += amount;
    if (category === 'song' && itemId && !gvGamification.songsPracticed.includes(itemId)) {
        gvGamification.songsPracticed.push(itemId);
    }
    if (category === 'aire' && itemId && !gvGamification.airesPracticed.includes(itemId)) {
        gvGamification.airesPracticed.push(itemId);
    }
    if (category === 'scale' && itemId && !gvGamification.scalesPracticed.includes(itemId)) {
        gvGamification.scalesPracticed.push(itemId);
    }
    if (category === 'guided') gvGamification.guidedStepsDone += 1;
    saveGvGamification();
}

function gvRecordEarResult(correct) {
    gvGamification.earTotal += 1;
    if (correct) {
        gvGamification.earCorrect += 1;
        gvAwardXP(15, 'ear');
    } else {
        saveGvGamification();
    }
}

function getGvRank(xp = gvGamification.xp) {
    let cur = VALLENATO_RANKS[0];
    for (const r of VALLENATO_RANKS) {
        if (xp >= r.minXp) cur = r;
    }
    return cur;
}

function openGvAnalyticsModal() {
    const modal = document.getElementById('analytics-modal');
    const body = document.getElementById('analytics-modal-body');
    if (!modal || !body) return;

    const rank = getGvRank();
    const totalSongs = (window.gvAllSongs && window.gvAllSongs.length) || 1;
    const earAcc = gvGamification.earTotal > 0 ? Math.round((gvGamification.earCorrect / gvGamification.earTotal) * 100) : 0;

    const pillars = [
        { label: 'Repertorio', cur: gvGamification.songsPracticed.length, total: totalSongs, pct: Math.min(100, Math.round((gvGamification.songsPracticed.length / totalSongs) * 100)), color: '#D97706' },
        { label: '4 Aires Vallenatos', cur: gvGamification.airesPracticed.length, total: 4, pct: Math.min(100, Math.round((gvGamification.airesPracticed.length / 4) * 100)), color: '#EA580C' },
        { label: 'Escalas y Punteos', cur: gvGamification.scalesPracticed.length, total: VALLENATO_SCALES.length, pct: Math.min(100, Math.round((gvGamification.scalesPracticed.length / VALLENATO_SCALES.length) * 100)), color: '#0284C7' },
        { label: 'Práctica Guiada', cur: gvGamification.guidedStepsDone, total: 12, pct: Math.min(100, Math.round((gvGamification.guidedStepsDone / 12) * 100)), color: '#8B5CF6' },
        { label: 'Entrenamiento Auditivo', cur: gvGamification.earCorrect, total: Math.max(1, gvGamification.earTotal), pct: earAcc, color: '#10B981', custom: `${earAcc}% (${gvGamification.earCorrect}/${gvGamification.earTotal})` }
    ];

    const avgPct = Math.round(pillars.reduce((s, p) => s + p.pct, 0) / pillars.length);
    const radius = 44, circ = 2 * Math.PI * radius;
    const dashOffset = circ - (avgPct / 100) * circ;

    const strengths = pillars.filter(p => p.pct >= 50).map(p => `${p.label} (${p.pct}%)`);
    const weaknesses = pillars.filter(p => p.pct < 50).map(p => `${p.label} (${p.pct}%)`);

    body.innerHTML = `
        <div class="space-y-5">
            <div class="flex flex-wrap items-center justify-between gap-3 border-b theme-border pb-3">
                <div>
                    <h2 class="text-xl sm:text-2xl font-extrabold theme-heading">📊 Progreso y Matriz DOFA</h2>
                    <p class="text-xs theme-muted">Guitarra Vallenata · Seguimiento local 100% offline</p>
                </div>
                <div class="flex items-center gap-2">
                    <span class="px-3 py-1 rounded-full text-xs font-extrabold bg-amber-500/15 border border-amber-500/40 theme-heading">${rank.icon} ${rank.title}</span>
                    <span class="px-3 py-1 rounded-full text-xs font-bold bg-cyan-500/15 border border-cyan-500/40 theme-heading">🔥 Racha: ${gvGamification.streakDays}d · ${gvGamification.xp} XP</span>
                </div>
            </div>

            <div class="grid grid-cols-1 md:grid-cols-3 gap-4 items-center">
                <div class="flex flex-col items-center justify-center p-4 rounded-xl border theme-border">
                    <svg width="112" height="112" viewBox="0 0 112 112">
                        <circle cx="56" cy="56" r="${radius}" fill="none" stroke="currentColor" opacity="0.12" stroke-width="11"/>
                        <circle cx="56" cy="56" r="${radius}" fill="none" stroke="#D97706" stroke-width="11" stroke-linecap="round"
                            stroke-dasharray="${circ}" stroke-dashoffset="${dashOffset}" transform="rotate(-90 56 56)"/>
                        <text x="56" y="61" text-anchor="middle" font-size="20" font-weight="800" fill="currentColor">${avgPct}%</text>
                    </svg>
                    <span class="text-xs font-bold theme-muted mt-1">Dominio Global</span>
                </div>
                <div class="md:col-span-2 space-y-2.5">
                    ${pillars.map(p => `
                        <div>
                            <div class="flex justify-between text-xs font-semibold mb-1">
                                <span class="theme-heading">${p.label}</span>
                                <span class="theme-muted">${p.custom || `${p.cur}/${p.total} (${p.pct}%)`}</span>
                            </div>
                            <div class="w-full h-2.5 rounded-full bg-slate-500/15 overflow-hidden">
                                <div class="h-full rounded-full transition-all" style="width:${p.pct}%;background:${p.color};"></div>
                            </div>
                        </div>
                    `).join('')}
                </div>
            </div>

            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div class="p-3 rounded-xl border border-emerald-500/35 bg-emerald-500/5">
                    <h3 class="font-extrabold text-emerald-700 dark:text-emerald-300 mb-1">💪 Fortalezas (F)</h3>
                    <p class="theme-muted">${strengths.length ? strengths.join(', ') : 'Aún construyendo tu base: practica tu primer tema con bucle A–B.'}</p>
                </div>
                <div class="p-3 rounded-xl border border-amber-500/35 bg-amber-500/5">
                    <h3 class="font-extrabold text-amber-700 dark:text-amber-300 mb-1">🎯 Debilidades (D)</h3>
                    <p class="theme-muted">${weaknesses.length ? weaknesses.join(', ') : 'Excelente equilibrio en todos los pilares vallenatos.'}</p>
                </div>
                <div class="p-3 rounded-xl border border-cyan-500/35 bg-cyan-500/5">
                    <h3 class="font-extrabold text-cyan-700 dark:text-cyan-300 mb-1">🌟 Oportunidades (O)</h3>
                    <p class="theme-muted">Practica terceras y sextas paralelas a 75% BPM y luego sube progresivamente en Práctica Guiada.</p>
                </div>
                <div class="p-3 rounded-xl border border-rose-500/35 bg-rose-500/5">
                    <h3 class="font-extrabold text-rose-700 dark:text-rose-300 mb-1">⚠️ Amenazas (A)</h3>
                    <p class="theme-muted">Tocar demasiado rápido sin metrónomo antes de afianzar la mano derecha y las digitaciones exactas de la tablatura.</p>
                </div>
            </div>
        </div>
    `;
    modal.classList.add('active');
}
