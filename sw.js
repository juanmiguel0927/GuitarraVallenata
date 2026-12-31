const CACHE_NAME = 'guitarra-vallenata-v7';
const LOCAL_ASSETS = [
    './',
    './index.html',
    './manifest.json',
    './ICO.gif',
    './icon-192.png',
    './icon-512.png',
    './css/styles.css',
    './lib/tailwind.min.js',
    './lib/Tone.js',
    './lib/vexflow.js',
    './lib/jspdf.umd.min.js',
    './js/temasData.js',
    './js/songStorage.js',
    './js/xmlParser.js',
    './js/vallenatoData.js',
    './js/guitarSamples.js',
    './js/percussionSamples.js',
    './js/vallenatoAudio.js',
    './js/tuner.js',
    './js/guitarFretboard.js',
    './js/scoreRenderer.js',
    './js/vallenatoAnalytics.js',
    './js/vallenatoViews.js',
    './js/vallenatoApp.js'
];

self.addEventListener('install', event => {
    event.waitUntil(
        caches.open(CACHE_NAME).then(cache => cache.addAll(LOCAL_ASSETS))
    );
    self.skipWaiting();
});

self.addEventListener('activate', event => {
    event.waitUntil(
        caches.keys().then(keys =>
            Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k)))
        )
    );
    self.clients.claim();
});

// Cache-First with Network Fallback for 100% offline reliability on APK/PWA
self.addEventListener('fetch', event => {
    if (event.request.method !== 'GET') return;
    event.respondWith(
        caches.match(event.request).then(cached => {
            if (cached) return cached;
            return fetch(event.request).then(response => {
                if (response && response.status === 200 && response.type === 'basic') {
                    const clone = response.clone();
                    caches.open(CACHE_NAME).then(cache => cache.put(event.request, clone));
                }
                return response;
            });
        })
    );
});
