#!/usr/bin/env node
/**
 * Normalizes and packs the 15 real Vallenato percussion WAV samples into js/percussionSamples.js
 * for 100% offline playback (works on GitHub Pages, PWA, and Android APK file:// WebView).
 */
const fs = require('fs');
const path = require('path');

const SRC_DIR = path.join(__dirname, '..', 'assets', 'samples', 'Percusión Vallenata Samples', 'SAMPLES - MÚSICA VALLENATA SAMPLES--mp3-320', 'wave');
const OUT_FILE = path.join(__dirname, '..', 'js', 'percussionSamples.js');

const MAP = {
    cajaLow1: '03 Caja 03.wav',
    cajaLow2: '06 Caja 06.wav',
    cajaMid1: '05 Caja 05.wav',
    cajaMid2: '01 Caja 01.wav',
    cajaSlap1: '04 Caja 04.wav',
    cajaSlap2: '02 Caja 02.wav',
    guaLong: '11 guacharaca 05.wav',
    guaMed1: '07 guacharaca 01.wav',
    guaMed2: '09 guacharaca 03.wav',
    guaMed3: '15 guacharaca 09.wav',
    guaShort1: '13 guacharaca 07.wav',
    guaShort2: '14 guacharaca 08.wav',
    guaTaca1: '08 guacharaca 02.wav',
    guaTaca2: '10 guacharaca 04.wav',
    guaTaca3: '12 guacharaca 06.wav'
};

/**
 * Normalizes a 16-bit PCM WAV buffer to targetPeak (e.g. 0.88) and converts to mono
 * to cut file size in HALF with zero loss of punch!
 */
function normalizeWavToMono(buf, targetPeak = 0.88) {
    const ch = buf.readUInt16LE(22);
    const sr = buf.readUInt32LE(24);
    const bits = buf.readUInt16LE(34);
    const dataIdx = buf.indexOf('data');
    if (dataIdx === -1 || bits !== 16) return buf;
    const dataLen = buf.readUInt32LE(dataIdx + 4);
    const frames = Math.floor(dataLen / (ch * 2));

    const mono = new Float32Array(frames);
    let peak = 0.001;
    for (let i = 0; i < frames; i++) {
        let sum = 0;
        for (let c = 0; c < ch; c++) {
            const off = dataIdx + 8 + (i * ch + c) * 2;
            if (off + 2 <= buf.length) sum += buf.readInt16LE(off) / 32768;
        }
        const v = sum / ch;
        mono[i] = v;
        if (Math.abs(v) > peak) peak = Math.abs(v);
    }

    const gain = Math.min(3.5, targetPeak / peak);
    const outDataLen = frames * 2;
    const out = Buffer.alloc(44 + outDataLen);
    out.write('RIFF', 0);
    out.writeUInt32LE(36 + outDataLen, 4);
    out.write('WAVE', 8);
    out.write('fmt ', 12);
    out.writeUInt32LE(16, 16);
    out.writeUInt16LE(1, 20);       // PCM
    out.writeUInt16LE(1, 22);       // Mono
    out.writeUInt32LE(sr, 24);
    out.writeUInt32LE(sr * 2, 28);
    out.writeUInt16LE(2, 32);
    out.writeUInt16LE(16, 34);
    out.write('data', 36);
    out.writeUInt32LE(outDataLen, 40);

    for (let i = 0; i < frames; i++) {
        const s = Math.max(-1, Math.min(1, mono[i] * gain));
        out.writeInt16LE(Math.round(s * 32767), 44 + i * 2);
    }
    return out;
}

const packed = {};
let totalBytes = 0;
for (const [key, filename] of Object.entries(MAP)) {
    const fp = path.join(SRC_DIR, filename);
    if (!fs.existsSync(fp)) {
        console.warn('Missing:', fp);
        continue;
    }
    const raw = fs.readFileSync(fp);
    const norm = normalizeWavToMono(raw, 0.88);
    totalBytes += norm.length;
    packed[key] = norm.toString('base64');
}

const outJs = `// SAMPLES REALES DE PERCUSIÓN VALLENATA (6 CAJAS + 9 GUACHARACAS, 100% OFFLINE)
window.GV_PERCUSSION_SAMPLES_B64 = ${JSON.stringify(packed)};
`;
fs.writeFileSync(OUT_FILE, outJs, 'utf8');
console.log(`Packed ${Object.keys(packed).length} real percussion samples -> ${OUT_FILE} (${(Buffer.byteLength(outJs) / 1024).toFixed(1)} KB)`);
