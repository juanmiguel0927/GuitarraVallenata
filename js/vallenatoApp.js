// --- GUITARRA VALLENATA: CONTROLADOR PRINCIPAL, TEMA, NAVEGACIÓN Y PWA ---

function switchGvTab(tabId) {
    gvState.activeTab = tabId;
    stopScalePlayback();
    if (tabId !== 'repertoire') stopSongPlayback();

    const views = {
        'repertoire': 'repertoire-view',
        'rhythms': 'rhythms-view',
        'scales': 'scales-view',
        'ear-trainer': 'ear-trainer-view'
    };

    Object.entries(views).forEach(([key, domId]) => {
        const el = document.getElementById(domId);
        if (el) el.classList.toggle('hidden', key !== tabId);
    });

    document.querySelectorAll('#top-main-nav .tab').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.tab === tabId);
    });

    // Sync mobile bottom nav
    const mobTab = tabId === 'ear-trainer' ? 'ear' : tabId === 'rhythms' ? 'rhythms' : 'inicio';
    syncGvMobileNav(mobTab);

    if (tabId === 'repertoire') renderRepertoireView();
    else if (tabId === 'rhythms') renderRhythmsView();
    else if (tabId === 'scales') renderScalesView();
    else if (tabId === 'ear-trainer') renderEarTrainerView();

    updateStickyPlaybackBar();
}

function syncGvMobileNav(mobileTab) {
    document.body.dataset.mobileTab = mobileTab || 'inicio';
    document.querySelectorAll('#mobile-bottom-nav .mobile-nav-item').forEach(btn => {
        const active = btn.dataset.mobileNav === mobileTab;
        btn.classList.toggle('active', active);
        if (active) btn.setAttribute('aria-current', 'page');
        else btn.removeAttribute('aria-current');
    });
}

function applyGvTheme(theme) {
    const norm = theme === 'dark' ? 'dark' : 'light';
    document.documentElement.dataset.theme = norm;
    try { localStorage.setItem('gvTheme', norm); } catch (_) {}
    const btn = document.getElementById('theme-toggle-btn');
    if (btn) btn.textContent = norm === 'dark' ? '☀️ Claro' : '🌙 Oscuro';
    if (gvState.activeTab === 'repertoire') renderRepertoireView();
}

function openGvGlossaryModal() {
    const modal = document.getElementById('glossary-modal');
    if (!modal) return;
    const content = modal.querySelector('.modal-content');
    if (content) {
        content.innerHTML = `
            <button class="modal-close-btn">&times;</button>
            <h2 class="text-xl font-extrabold theme-heading mb-3">📚 Glosario de Guitarra Vallenata</h2>
            <div class="space-y-2.5 text-xs sm:text-sm">
                ${VALLENATO_GLOSSARY.map(g => `
                    <div class="p-2.5 rounded-lg border theme-border bg-slate-500/5">
                        <strong class="theme-heading">${g.term}:</strong>
                        <span class="theme-muted"> ${g.def}</span>
                    </div>
                `).join('')}
            </div>
        `;
        content.querySelector('.modal-close-btn')?.addEventListener('click', () => modal.classList.remove('active'));
    }
    modal.classList.add('active');
}

function openGvTutorialModal() {
    const modal = document.getElementById('glossary-modal');
    if (!modal) return;
    const content = modal.querySelector('.modal-content');
    if (content) {
        content.innerHTML = `
            <button class="modal-close-btn">&times;</button>
            <h2 class="text-xl font-extrabold theme-heading mb-3">📖 Guía Rápida — Guitarra Vallenata</h2>
            <ol class="space-y-2.5 text-xs sm:text-sm list-decimal pl-5 theme-muted">
                <li><strong>Repertorio y Partituras:</strong> Selecciona cualquier tema vallenato para ver la <strong>Partitura + Tablatura</strong> y el <strong>Diapasón Interactivo</strong> sincronizados.</li>
                <li><strong>Agregar Nuevos Temas:</strong> Exporta tus partituras desde Guitar Pro en formato <strong>MusicXML (.xml)</strong> y guárdalas en la carpeta <code>temas/</code>, o cárgalas al instante con el botón <strong>📂 Cargar XML</strong>.</li>
                <li><strong>Bucle A–B y Velocidad:</strong> Toca <em>Marcar A</em> y <em>Marcar B</em> y haz clic en dos compases para repetir en bucle esa frase al 65%, 80% o 100% BPM.</li>
                <li><strong>Multi-Pista:</strong> En temas con varias guitarras (puntera + acompañante), usa el mezclador de pistas para cambiar de vista o silenciar pistas.</li>
                <li><strong>Ritmos y Base Vallenata:</strong> Practica sobre la base offline de <em>Paseo, Merengue, Son y Puya</em> con Guitarra Marcante, Bajo, Caja y Guacharaca.</li>
                <li><strong>Atajos en PC:</strong> <code>Espacio</code> = Reproducir/Detener, <code>←</code> / <code>→</code> = Avanzar nota por nota.</li>
            </ol>
        `;
        content.querySelector('.modal-close-btn')?.addEventListener('click', () => modal.classList.remove('active'));
    }
    modal.classList.add('active');
}

function initGvIntroAndWelcome() {
    const intro = document.getElementById('intro-screen');
    const modal = document.getElementById('welcome-mode-modal');
    const openWelcome = () => { if (modal) modal.classList.add('active'); };

    if (!intro) { openWelcome(); return; }
    setTimeout(() => {
        intro.classList.add('intro-fade-out');
        setTimeout(() => { intro.remove(); openWelcome(); }, 700);
    }, 3600);
}

async function initGvApp() {
    // Load pre-compiled offline songs + user-imported songs from IndexedDB
    const builtInSongs = (typeof VALLENATO_SONGS !== 'undefined' && Array.isArray(VALLENATO_SONGS))
        ? VALLENATO_SONGS
        : (Array.isArray(window.VALLENATO_SONGS) ? window.VALLENATO_SONGS : []);
    window.gvAllSongs = [...builtInSongs];
    if (window.gvSongStorage) {
        try {
            const custom = await window.gvSongStorage.loadCustomSongs();
            if (custom && custom.length) {
                window.gvAllSongs = [...custom, ...window.gvAllSongs];
            }
        } catch (_) {}
    }
    if (window.gvAllSongs.length) {
        gvState.selectedSongId = window.gvAllSongs[0].id;
    }

    loadGvGamification();

    // Theme
    let savedTheme = 'light';
    try { savedTheme = localStorage.getItem('gvTheme') || 'light'; } catch (_) {}
    applyGvTheme(savedTheme);
    document.getElementById('theme-toggle-btn')?.addEventListener('click', () => {
        applyGvTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
    });

    // Copyright year
    const yr = document.getElementById('copyright-year');
    if (yr) yr.textContent = String(new Date().getFullYear());

    // Header actions
    document.getElementById('guided-mode-header-btn')?.addEventListener('click', () => {
        if (gvState.guidedActive) stopGuidedPractice();
        else startGuidedPractice();
    });
    document.getElementById('tuner-btn')?.addEventListener('click', () => {
        if (typeof openGvTunerModal === 'function') openGvTunerModal();
    });
    document.getElementById('header-analytics-btn')?.addEventListener('click', openGvAnalyticsModal);
    document.getElementById('glossary-btn')?.addEventListener('click', openGvGlossaryModal);
    document.getElementById('tutorial-btn')?.addEventListener('click', openGvTutorialModal);
    document.getElementById('desktop-fullscreen-btn')?.addEventListener('click', () => {
        if (!document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {});
        else document.exitFullscreen?.().catch(() => {});
    });
    document.getElementById('beat-counter-toggle-btn')?.addEventListener('click', e => {
        gvBeatCounterVisible = !gvBeatCounterVisible;
        e.currentTarget.classList.toggle('active-toggle', gvBeatCounterVisible);
        updateVisualBeatCounter(0, 4);
    });

    // Master Volume controls (Desktop + Mobile)
    setGvMasterVolume(gvMasterVolumePct);
    ['master-volume-slider', 'mobile-volume-slider'].forEach(id => {
        document.getElementById(id)?.addEventListener('input', e => setGvMasterVolume(e.target.value));
    });
    ['master-vol-minus', 'mobile-vol-minus'].forEach(id => {
        document.getElementById(id)?.addEventListener('click', () => setGvMasterVolume(gvMasterVolumePct - 10));
    });
    ['master-vol-plus', 'mobile-vol-plus'].forEach(id => {
        document.getElementById(id)?.addEventListener('click', () => setGvMasterVolume(gvMasterVolumePct + 10));
    });

    // Top nav tabs
    document.querySelectorAll('#top-main-nav .tab').forEach(btn => {
        btn.addEventListener('click', () => switchGvTab(btn.dataset.tab));
    });

    // Mobile bottom nav
    document.querySelectorAll('#mobile-bottom-nav .mobile-nav-item').forEach(btn => {
        btn.addEventListener('click', () => {
            const m = btn.dataset.mobileNav;
            syncGvMobileNav(m);
            if (m === 'inicio') switchGvTab('repertoire');
            else if (m === 'rhythms') switchGvTab('rhythms');
            else if (m === 'ear') switchGvTab('ear-trainer');
            window.scrollTo({ top: 0, behavior: 'smooth' });
        });
    });

    // Mobile proxy buttons in "Más"
    document.querySelectorAll('#mobile-more-tools [data-proxy-click]').forEach(btn => {
        btn.addEventListener('click', () => document.getElementById(btn.dataset.proxyClick)?.click());
    });

    // Sidebar shared controls
    document.getElementById('note-naming-selector')?.addEventListener('change', e => {
        window.gvNamingMode = e.target.value;
        if (gvState.activeTab === 'repertoire') renderRepertoireView();
        else if (gvState.activeTab === 'rhythms') renderRhythmsView();
        else if (gvState.activeTab === 'scales') renderScalesView();
    });

    document.getElementById('synth-sound')?.addEventListener('change', e => setGvGuitarPreset(e.target.value));

    const layoutSel = document.getElementById('score-layout-selector');
    if (layoutSel) {
        layoutSel.value = gvState.scoreLayout || 'page';
        document.body.classList.toggle('gv-layout-page', gvState.scoreLayout === 'page');
        layoutSel.addEventListener('change', e => {
            if (typeof setScoreLayoutMode === 'function') setScoreLayoutMode(e.target.value);
        });
    }

    const tempoSlider = document.getElementById('tempo-slider');
    const tempoDisp = document.getElementById('tempo-display');
    tempoSlider?.addEventListener('input', e => {
        const val = parseInt(e.target.value, 10);
        if (tempoDisp) tempoDisp.textContent = String(val);
        const song = getActiveSong();
        if (song && song.tempo) {
            gvState.speedPct = Math.max(40, Math.min(160, Math.round((val / song.tempo) * 100)));
            const spDisp = document.getElementById('song-speed-label');
            if (spDisp) spDisp.textContent = `${gvState.speedPct}% (${val} BPM)`;
            updateStickyPlaybackBar();
        }
    });

    document.getElementById('metronome-volume')?.addEventListener('input', e => {
        const v = Number(e.target.value);
        const disp = document.getElementById('metro-vol-display');
        if (disp) disp.textContent = String(v);
        if (gvMetroVol) gvMetroVol.volume.value = v;
    });
    document.getElementById('metronome-accent')?.addEventListener('change', e => {
        gvMetroAccentEvery = parseInt(e.target.value, 10);
    });
    document.getElementById('metronome-toggle')?.addEventListener('click', toggleGvMetronome);

    // Backing track sidebar controls
    document.getElementById('shared-backing-play-btn')?.addEventListener('click', () => {
        const styleSel = document.getElementById('shared-backing-style');
        toggleGvBackingTrack(styleSel ? styleSel.value : 'paseo');
    });
    document.getElementById('shared-backing-style')?.addEventListener('change', e => {
        gvBackingAire = e.target.value;
        if (gvBackingRunning) startGvBackingTrack(gvBackingAire);
    });
    document.querySelectorAll('[data-backing-layer]').forEach(btn => {
        btn.addEventListener('click', () => {
            const layer = btn.dataset.backingLayer;
            gvBackingLayers[layer] = !gvBackingLayers[layer];
            btn.classList.toggle('active', gvBackingLayers[layer]);
        });
    });

    // Individual Instrument Volume Faders (Marcante, Bajo, Caja, Guacharaca)
    ['marcante', 'bajo', 'caja', 'guacha'].forEach(inst => {
        if (typeof gvMixerVols !== 'undefined' && typeof setGvInstrumentVolume === 'function') {
            setGvInstrumentVolume(inst, gvMixerVols[inst] ?? 100);
        }
        document.getElementById(`vol-slider-${inst}`)?.addEventListener('input', e => {
            if (typeof setGvInstrumentVolume === 'function') setGvInstrumentVolume(inst, e.target.value);
        });
    });

    // Config accordion on mobile
    const accBtn = document.getElementById('config-accordion-btn');
    const accBody = document.getElementById('config-panel-body');
    const accIcon = document.getElementById('config-accordion-icon');
    accBtn?.addEventListener('click', () => {
        if (window.innerWidth >= 640) return;
        const hidden = accBody.classList.toggle('hidden');
        if (accIcon) accIcon.textContent = hidden ? 'Mostrar ▼' : 'Ocultar ▲';
    });

    // Ear trainer buttons
    document.querySelectorAll('#ear-category-strip [data-ear-cat]').forEach(btn => {
        btn.addEventListener('click', () => {
            gvState.earCategory = btn.dataset.earCat;
            renderEarTrainerView();
        });
    });
    document.getElementById('ear-trainer-listen-btn')?.addEventListener('click', () => {
        gvState.earCurrentQ = generateEarQuestion();
        gvState.earAnswered = false;
        const fb = document.getElementById('ear-trainer-feedback');
        if (fb) fb.textContent = '';
        renderEarTrainerView();
        gvState.earCurrentQ.play();
    });
    document.getElementById('ear-trainer-replay-btn')?.addEventListener('click', () => {
        if (gvState.earCurrentQ) gvState.earCurrentQ.play();
    });

    // Welcome modal actions
    document.getElementById('welcome-start-guided-btn')?.addEventListener('click', () => {
        document.getElementById('welcome-mode-modal')?.classList.remove('active');
        ensureGvAudioReady();
        startGuidedPractice();
    });
    document.getElementById('welcome-start-free-btn')?.addEventListener('click', () => {
        document.getElementById('welcome-mode-modal')?.classList.remove('active');
        ensureGvAudioReady();
    });

    // Modal backdrop close
    document.querySelectorAll('.modal-overlay').forEach(modal => {
        const closeModal = () => {
            modal.classList.remove('active');
            if (modal.id === 'tuner-modal' && typeof stopMicrophoneTuner === 'function') {
                stopMicrophoneTuner();
            }
        };
        modal.addEventListener('click', e => {
            if (e.target === modal) closeModal();
        });
        modal.querySelector('.modal-close-btn')?.addEventListener('click', closeModal);
    });

    // Keyboard shortcuts
    document.addEventListener('keydown', e => {
        if (['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target?.tagName)) return;
        if (e.code === 'Space' && gvState.activeTab === 'repertoire') {
            e.preventDefault();
            if (gvSongPlaying) stopSongPlayback();
            else playSongFromMeasure(gvState.activeMeasureIdx);
        } else if (e.code === 'ArrowRight' && gvState.activeTab === 'repertoire') {
            stepSongNote(1);
        } else if (e.code === 'ArrowLeft' && gvState.activeTab === 'repertoire') {
            stepSongNote(-1);
        }
    });

    // Re-acquire Wake Lock if returning to tab during playback & re-layout score on phone rotation
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' && gvSongPlaying && typeof requestGvWakeLock === 'function') {
            requestGvWakeLock();
        }
    });
    let resizeTimer = null;
    window.addEventListener('resize', () => {
        if (gvState.activeTab !== 'repertoire') return;
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(() => {
            const s = getActiveSong();
            if (s && typeof renderScoreOnly === 'function') renderScoreOnly(s);
        }, 180);
    });

    // Register offline Service Worker
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.protocol === 'http:')) {
        navigator.serviceWorker.register('./sw.js').catch(() => {});
    }

    syncTempoSliderWithSong();
    switchGvTab('repertoire');
    initGvIntroAndWelcome();
}

document.addEventListener('DOMContentLoaded', initGvApp);
