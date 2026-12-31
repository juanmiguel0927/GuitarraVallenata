// --- AFINADOR CROMÁTICO DE GUITARRA 100% OFFLINE (MICRÓFONO + REFERENCIA DE OÍDO) ---

(function (global) {
    let tunerCtx = null;
    let tunerStream = null;
    let tunerAnalyser = null;
    let tunerRafId = null;
    let tunerActive = false;
    let tunerBuf = null;

    const GUITAR_REF_STRINGS = [
        { num: 6, note: 'E2', label: '6.ª Mi', midi: 40, freq: 82.41 },
        { num: 5, note: 'A2', label: '5.ª La', midi: 45, freq: 110.00 },
        { num: 4, note: 'D3', label: '4.ª Re', midi: 50, freq: 146.83 },
        { num: 3, note: 'G3', label: '3.ª Sol', midi: 55, freq: 196.00 },
        { num: 2, note: 'B3', label: '2.ª Si', midi: 59, freq: 246.94 },
        { num: 1, note: 'E4', label: '1.ª Mi', midi: 64, freq: 329.63 }
    ];

    function autoCorrelate(buf, sampleRate) {
        const size = buf.length;
        let rms = 0;
        for (let i = 0; i < size; i++) rms += buf[i] * buf[i];
        rms = Math.sqrt(rms / size);
        if (rms < 0.012) return -1; // Too quiet

        let r1 = 0, r2 = size - 1;
        const thresh = 0.2;
        for (let i = 0; i < size / 2; i++) {
            if (Math.abs(buf[i]) < thresh) { r1 = i; break; }
        }
        for (let i = 1; i < size / 2; i++) {
            if (Math.abs(buf[size - i]) < thresh) { r2 = size - i; break; }
        }

        const sliced = buf.slice(r1, r2);
        const len = sliced.length;
        if (len < 32) return -1;

        const c = new Float32Array(len);
        for (let i = 0; i < len; i++) {
            let sum = 0;
            for (let j = 0; j < len - i; j++) sum += sliced[j] * sliced[j + i];
            c[i] = sum;
        }

        let d = 0;
        while (d < len - 1 && c[d] > c[d + 1]) d++;
        let maxVal = -1, maxPos = -1;
        for (let i = d; i < len; i++) {
            if (c[i] > maxVal) { maxVal = c[i]; maxPos = i; }
        }
        if (maxPos <= 0) return -1;

        // Parabolic interpolation for sub-sample precision
        let T0 = maxPos;
        if (maxPos > 0 && maxPos < len - 1) {
            const x1 = c[maxPos - 1], x2 = c[maxPos], x3 = c[maxPos + 1];
            const a = (x1 + x3 - 2 * x2) / 2;
            const b = (x3 - x1) / 2;
            if (a) T0 = maxPos - b / (2 * a);
        }
        const freq = sampleRate / T0;
        return (freq >= 60 && freq <= 1200) ? freq : -1;
    }

    function freqToNoteInfo(freq) {
        const midiFloat = 69 + 12 * Math.log2(freq / 440);
        const nearestMidi = Math.round(midiFloat);
        const cents = Math.round((midiFloat - nearestMidi) * 100);
        const noteName = typeof formatNoteDisplay === 'function'
            ? formatNoteDisplay(nearestMidi, window.gvNamingMode || 'american', true, false)
            : String(nearestMidi);

        // Closest standard guitar string
        let closestStr = GUITAR_REF_STRINGS[0];
        let minDiff = 9999;
        GUITAR_REF_STRINGS.forEach(s => {
            const diff = Math.abs(freq - s.freq);
            if (diff < minDiff) { minDiff = diff; closestStr = s; }
        });

        return { freq, nearestMidi, cents, noteName, closestStr };
    }

    function updateTunerUI(info) {
        const noteEl = document.getElementById('tuner-note-display');
        const freqEl = document.getElementById('tuner-freq-display');
        const statusEl = document.getElementById('tuner-status-display');
        const needleEl = document.getElementById('tuner-needle');
        const strEl = document.getElementById('tuner-string-hint');
        if (!noteEl) return;

        if (!info) {
            noteEl.textContent = '—';
            if (freqEl) freqEl.textContent = 'Toca una cuerda...';
            if (statusEl) { statusEl.textContent = 'Escuchando'; statusEl.className = 'text-xs font-bold theme-muted'; }
            if (needleEl) needleEl.style.left = '50%';
            return;
        }

        noteEl.textContent = info.noteName;
        if (freqEl) freqEl.textContent = `${info.freq.toFixed(1)} Hz (${info.cents >= 0 ? '+' : ''}${info.cents} cents)`;
        if (strEl) strEl.textContent = `Cuerda más cercana: ${info.closestStr.label} (${info.closestStr.freq} Hz)`;

        const clampedCents = Math.max(-50, Math.min(50, info.cents));
        const pct = 50 + clampedCents;
        if (needleEl) needleEl.style.left = `${pct}%`;

        if (statusEl) {
            if (Math.abs(info.cents) <= 5) {
                statusEl.textContent = '✅ ¡AFINADA!';
                statusEl.className = 'text-sm font-extrabold text-emerald-600 dark:text-emerald-400';
            } else if (info.cents < -5) {
                statusEl.textContent = '⬆️ Sube un poco (Baja / Bemol)';
                statusEl.className = 'text-xs font-bold text-amber-600 dark:text-amber-400';
            } else {
                statusEl.textContent = '⬇️ Baja un poco (Alta / Sostenida)';
                statusEl.className = 'text-xs font-bold text-rose-600 dark:text-rose-400';
            }
        }
    }

    async function startMicrophoneTuner() {
        const btn = document.getElementById('tuner-mic-btn');
        const errEl = document.getElementById('tuner-error');
        if (errEl) errEl.textContent = '';

        if (tunerActive) {
            stopMicrophoneTuner();
            return;
        }

        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
            if (errEl) errEl.textContent = 'Tu navegador no soporta acceso al micrófono. Usa los botones de referencia de oído abajo.';
            return;
        }

        try {
            tunerStream = await navigator.mediaDevices.getUserMedia({
                audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false }
            });
            const AudioCtx = window.AudioContext || window.webkitAudioContext;
            tunerCtx = new AudioCtx();
            const src = tunerCtx.createMediaStreamSource(tunerStream);
            tunerAnalyser = tunerCtx.createAnalyser();
            tunerAnalyser.fftSize = 2048;
            src.connect(tunerAnalyser);
            tunerBuf = new Float32Array(tunerAnalyser.fftSize);
            tunerActive = true;

            if (btn) { btn.textContent = '⏹️ Detener Micrófono'; btn.classList.add('active-toggle'); }

            const loop = () => {
                if (!tunerActive) return;
                tunerAnalyser.getFloatTimeDomainData(tunerBuf);
                const freq = autoCorrelate(tunerBuf, tunerCtx.sampleRate);
                if (freq > 0) updateTunerUI(freqToNoteInfo(freq));
                tunerRafId = requestAnimationFrame(loop);
            };
            loop();
        } catch (err) {
            if (errEl) errEl.textContent = 'No se pudo acceder al micrófono (verifica permisos). Puedes afinar de oído con las 6 cuerdas abajo.';
            stopMicrophoneTuner();
        }
    }

    function stopMicrophoneTuner() {
        tunerActive = false;
        if (tunerRafId) { cancelAnimationFrame(tunerRafId); tunerRafId = null; }
        if (tunerStream) { tunerStream.getTracks().forEach(t => t.stop()); tunerStream = null; }
        if (tunerCtx) { try { tunerCtx.close(); } catch (_) {} tunerCtx = null; }
        const btn = document.getElementById('tuner-mic-btn');
        if (btn) { btn.textContent = '🎙️ Activar Micrófono'; btn.classList.remove('active-toggle'); }
        updateTunerUI(null);
    }

    function openGvTunerModal() {
        const modal = document.getElementById('tuner-modal');
        const body = document.getElementById('tuner-modal-body');
        if (!modal || !body) return;

        body.innerHTML = `
            <div class="space-y-4 text-center">
                <div>
                    <h2 class="text-xl sm:text-2xl font-extrabold theme-heading">🎚️ Afinador de Guitarra</h2>
                    <p class="text-xs theme-muted">Afinación estándar (E–A–D–G–B–E · 440 Hz) · 100% Offline</p>
                </div>

                <div class="p-4 rounded-xl border theme-border bg-slate-500/5 space-y-2">
                    <div id="tuner-note-display" class="text-4xl sm:text-5xl font-extrabold theme-heading tracking-tight">—</div>
                    <div id="tuner-freq-display" class="text-xs font-mono theme-muted">Pulsa "Activar Micrófono" o toca una cuerda de referencia</div>
                    <div id="tuner-status-display" class="text-xs font-bold theme-muted">Listo</div>

                    <!-- Barra de precisión en cents -->
                    <div class="relative h-4 rounded-full bg-slate-500/20 overflow-hidden mt-3 max-w-sm mx-auto">
                        <div class="absolute inset-y-0 left-[45%] right-[45%] bg-emerald-500/40"></div>
                        <div class="absolute inset-y-0 left-1/2 w-0.5 bg-emerald-500"></div>
                        <div id="tuner-needle" class="absolute top-0 bottom-0 w-2 -ml-1 rounded-full bg-amber-500 transition-all duration-75" style="left:50%;"></div>
                    </div>
                    <div class="flex justify-between text-[10px] theme-subtle max-w-sm mx-auto px-1">
                        <span>♭ -50</span><span>Afinada (0)</span><span>+50 ♯</span>
                    </div>
                    <div id="tuner-string-hint" class="text-[11px] theme-subtle pt-1"></div>
                </div>

                <div>
                    <button id="tuner-mic-btn" type="button" class="btn btn-primary py-2.5 px-5 text-sm">🎙️ Activar Micrófono</button>
                    <p id="tuner-error" class="text-xs text-rose-500 mt-1.5"></p>
                </div>

                <div class="border-t theme-border pt-3">
                    <div class="text-xs font-bold theme-heading mb-2">🔊 Referencia de Oído (Toca para escuchar cada cuerda):</div>
                    <div class="grid grid-cols-3 sm:grid-cols-6 gap-2">
                        ${GUITAR_REF_STRINGS.map(s => `
                            <button type="button" data-ref-midi="${s.midi}" class="btn btn-secondary btn-compact flex flex-col items-center py-2">
                                <span class="text-sm font-extrabold">${s.note}</span>
                                <span class="text-[10px] theme-muted">${s.label}</span>
                            </button>
                        `).join('')}
                    </div>
                </div>
            </div>
        `;

        body.querySelector('#tuner-mic-btn')?.addEventListener('click', startMicrophoneTuner);
        body.querySelectorAll('[data-ref-midi]').forEach(btn => {
            btn.addEventListener('click', () => {
                const m = parseInt(btn.dataset.refMidi, 10);
                ensureGvAudioReady().then(ok => { if (ok) playGuitarMidiNote(m, 2.2, 0.9); });
            });
        });

        modal.classList.add('active');
    }

    global.openGvTunerModal = openGvTunerModal;
    global.stopMicrophoneTuner = stopMicrophoneTuner;
})(window);
