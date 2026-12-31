# 🎸 Guitarra Vallenata

Aplicación web progresiva (PWA) y lista para compilar como **APK 100% offline** dedicada al estudio de la **guitarra vallenata** (puntera y marcante).

**Creado por:** Juan Miguel Ríos Redondo y Adrian Caro Herrera.

---

## ✨ Características Principales

- **Repertorio Vallenato con Partitura + Tablatura (VexFlow 4):** Visualización sincronizada de pentagrama, tablatura de 6 cuerdas con traste exacto e **iluminación en tiempo real** de cada nota que suena.
- **Diapasón Interactivo Sincronizado:** Muestra cuerda y traste exactos de cada nota o acorde del tema y permite tocar directamente sobre los trastes.
- **Soporte Multi-Pista:** Mezclador para temas con una o varias guitarras (selección de pista visual y silenciar/activar pistas).
- **Herramientas de Práctica:** Control de velocidad (BPM y porcentaje), Bucle A–B con **aceleración progresiva (+5% c/2 vueltas)**, salto por secciones (`INTRO`, `ESTROFA`, `INTERMEDIO`, etc.), transposición en semitonos, **selector de Capotraste (trastes 1–7)**, **Modo Atril (pantalla completa)**, **Caja y Guacharaca sincronizadas** con el tema, técnicas en tablatura (`H`, `P`, `/`, `b`), conteo visual, metrónomo y exportación a PDF.
- **Afinador Cromático de Guitarra (100% Offline):** Detección en tiempo real por micrófono (aguja en cents) + 6 cuerdas de referencia de oído (E–A–D–G–B–E).
- **Guardado Permanente de XML (IndexedDB):** Los temas `.xml` / `.musicxml` cargados desde el celular o PC quedan guardados localmente sin internet.
- **Los 4 Aires del Vallenato:** *Paseo (4/4), Merengue (6/8), Son (2/4) y Puya (4/4)* con patrones de mano derecha, progresiones típicas, diccionario de acordes y **Base Vallenata realista 100% offline** (Guitarra Karplus-Strong, Marcante con rasgueo y apagado, Bajo, Caja con fondeao/cantao/quemao y Guacharaca con raspeo largo/corto; además admite samples `.wav` opcionales en `assets/samples/`).
- **Escalas y Punteos:** Escala Mayor, Terceras y Sextas paralelas, Menor Armónica, Menor Natural, Pentatónica y arpegios por zonas del diapasón.
- **Práctica Guiada, Entrenamiento Auditivo y Progreso (Matriz DOFA).**

---

## 📂 Cómo agregar nuevos temas desde Guitar Pro

1. En **Guitar Pro**, exporta tu partitura en formato **MusicXML sin comprimir (`.xml` o `.musicxml`)** y guárdala en la carpeta `temas/` (puedes guardar también el `.gp` como respaldo).
2. *(Opcional)* Agrega los metadatos del tema (aire, dificultad, descripción) en `temas/metadata.json`.
3. Ejecuta en la raíz del proyecto:
   ```bash
   node scripts/build-temas.js
   ```
   Esto actualiza `js/temasData.js` para que el tema funcione **100% sin internet**.

> También puedes abrir archivos `.xml` / `.musicxml` al instante desde la app usando el botón **📂 Cargar XML**.

---

## 🚀 Publicación en GitHub Pages / APK

- **GitHub Pages:** Sube el repositorio y activa *Settings → Pages → Branch `main` / root*.
- **APK Offline:** Todas las librerías (`lib/tailwind.min.js`, `lib/Tone.js`, `lib/vexflow.js`, `lib/jspdf.umd.min.js`) están empaquetadas localmente, listas para Capacitor, Cordova o WebView offline.
