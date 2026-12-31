// --- PERSISTENCIA OFFLINE DE TEMAS XML IMPORTADOS (INDEXEDDB) ---
// Guarda permanentemente los archivos MusicXML cargados por el usuario en el dispositivo/APK.

(function (global) {
    const DB_NAME = 'GuitarraVallenataDB';
    const DB_VERSION = 1;
    const STORE_NAME = 'customSongs';

    function openDb() {
        return new Promise((resolve, reject) => {
            if (typeof indexedDB === 'undefined') {
                reject(new Error('IndexedDB no disponible'));
                return;
            }
            const req = indexedDB.open(DB_NAME, DB_VERSION);
            req.onupgradeneeded = (e) => {
                const db = e.target.result;
                if (!db.objectStoreNames.contains(STORE_NAME)) {
                    db.createObjectStore(STORE_NAME, { keyPath: 'id' });
                }
            };
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error);
        });
    }

    async function saveCustomSong(song) {
        try {
            const db = await openDb();
            return await new Promise((resolve, reject) => {
                const tx = db.transaction(STORE_NAME, 'readwrite');
                tx.objectStore(STORE_NAME).put({ ...song, isCustomImport: true, savedAt: Date.now() });
                tx.oncomplete = () => resolve(true);
                tx.onerror = () => reject(tx.error);
            });
        } catch (_) {
            return false;
        }
    }

    async function loadCustomSongs() {
        try {
            const db = await openDb();
            return await new Promise((resolve, reject) => {
                const tx = db.transaction(STORE_NAME, 'readonly');
                const req = tx.objectStore(STORE_NAME).getAll();
                req.onsuccess = () => {
                    const list = Array.isArray(req.result) ? req.result : [];
                    list.sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));
                    resolve(list);
                };
                req.onerror = () => reject(req.error);
            });
        } catch (_) {
            return [];
        }
    }

    async function deleteCustomSong(songId) {
        try {
            const db = await openDb();
            return await new Promise((resolve, reject) => {
                const tx = db.transaction(STORE_NAME, 'readwrite');
                tx.objectStore(STORE_NAME).delete(songId);
                tx.oncomplete = () => resolve(true);
                tx.onerror = () => reject(tx.error);
            });
        } catch (_) {
            return false;
        }
    }

    global.gvSongStorage = { saveCustomSong, loadCustomSongs, deleteCustomSong };
})(window);
