# Idiomas

App web muy sencilla para practicar vocabulario con repaso espaciado. El inicio muestra una bandera
por cada idioma que estudias y un botón **Añadir idioma**. Al entrar en un idioma ves sus mazos,
tu nivel (que puedes cambiar sin perder el progreso) y **Mis palabras**: la lista de palabras
aprendidas y en aprendizaje, con un repaso de lo ya aprendido.

| Idioma | Nivel | Mazos |
|---|---|---|
| Inglés | B1 | Vocabulario B1 · Phrasal verbs |
| Inglés | B2 | Vocabulario B2 · Phrasal verbs |
| Inglés | C1 | Vocabulario C1 (incluye expresiones idiomáticas) · Phrasal verbs |
| Italiano | A1 | Vocabolario A1 |
| Italiano | A2 | Vocabolario A2 |
| Italiano | B1 | Vocabolario B1 |
| Italiano | B2 | Vocabolario B2 (incluye expresiones idiomáticas) |
| Español (nativos) | N1 · Culto | Vocabulario culto · Usos que confunden |
| Español (nativos) | N2 · Erudito | Vocabulario erudito · Usos que confunden |

El español está pensado para hablantes nativos: en vez de traducción, cada palabra tiene sinónimos
(`es`) y una definición (`def`). En “Palabra → Significado” se pregunta qué significa la palabra; en
“Significado → Palabra” se muestra la definición y hay que dar la palabra (ideal con el modo Escribir).
Usa niveles propios (`levels` en `LANGS.es`) en lugar de los del MCER.

Solo se pueden elegir los niveles que tienen al menos un mazo.

Sin Node.js ni build: HTML + CSS + JavaScript (módulos ES). Firebase se carga desde su CDN.
Login con Google (Firebase Auth) y progreso en Firestore. Publicada con GitHub Pages.

## Cómo se practica

- **Tarjetas**: ves la palabra, muestras la respuesta y dices si la sabías (teclas 1/2).
- **Opción múltiple**: 4 opciones (teclas 1–4).
- **Escribir**: escribes la respuesta. Perdona tildes, artículos y una errata pequeña; si tu respuesta
  era válida pero no estaba en la lista, pulsa “Tenía razón”.
- **Frase propia con IA** (modo Escribir, en cualquier mazo): después de cada palabra escribes una frase
  tuya con ella (o la omites). **Gemini la revisa**:
  - si usaste bien la palabra (en cualquier forma: conjugada, en plural, con el objeto en medio…);
  - si hay errores gramaticales claros. Es permisivo: lo que solo podría sonar más natural no cuenta
    como error, sino que va como consejo 💡;
  - te da una versión corregida con los cambios mínimos, que siempre usa la palabra practicada;
  - explica en el idioma que aprendes desde el nivel B2 (antes, en español), adaptado a tu nivel.

  Después ves el ejemplo del mazo, y tu frase (o la corregida) se guarda en Mis palabras. No cambia el
  repaso espaciado. Se activa o desactiva por idioma con **✍️ Frase propia en Escribir**, en la
  página del idioma. Si la revisión no está disponible, la frase se guarda igual sin corregir.
- **Dirección**: Palabra → Significado (reconocer), Significado → Palabra (producir) o Mezclado.
- 🎉 Cada acierto lanza confeti (y una lluvia grande si la ronda sale perfecta). No aparece si el
  sistema tiene activado “reducir movimiento”.
- 🔊 lee la palabra y el ejemplo con la voz del navegador. Debajo de cada palabra en inglés o italiano
  aparece su pronunciación escrita en AFI, por ejemplo /əˈtʃiːv/ o /la ˈmakkina/.

Cada ronda tiene hasta 15 preguntas: primero lo pendiente de repaso y luego hasta 7 palabras nuevas.
Un acierto sube la palabra de caja (próximo repaso en 1, 3, 7, 14, 30, 60 días); un fallo la baja dos cajas
y la repite al final de la ronda. Una palabra nueva acertada a la primera salta directamente a la caja 2.
Desde la caja 3 cuenta como “aprendida”: hacen falta aciertos en días distintos, así que en el primer
día de práctica todavía no habrá ninguna.

En **Mis palabras** puedes repasar las aprendidas (las que llevas más tiempo sin ver). Ese repaso no
adelanta su calendario, pero un fallo sí las baja de caja.

## En el celular

La app se adapta a pantallas pequeñas. Abre la URL de GitHub Pages en el celular y:

- **Android (Chrome)**: menú ⋮ → **Instalar app** (o “Agregar a pantalla principal”).
- **iPhone (Safari)**: botón Compartir → **Agregar a pantalla de inicio**.

Se abre a pantalla completa, con su propio ícono. El progreso es el mismo que en el computador
si entras con la misma cuenta de Google. En iPhone, la app instalada guarda su sesión aparte de Safari,
así que tendrás que iniciar sesión una vez dentro de ella.

## Estructura

```
index.html
css/styles.css
js/app.js              interfaz, navegación (#/it, #/it/palabras…) y flujo de práctica
js/flags.js            banderas en SVG
js/confetti.js         confeti al acertar
js/ai.js               revisión de frases con Gemini (Firebase AI Logic)
js/srs.js              repaso espaciado y racha
js/grading.js          corrección de respuestas escritas
js/store.js            guardado: Firestore o localStorage
js/firebase-config.js  tu configuración de Firebase
js/decks/              mazos de palabras (index.js los registra; pron.js tiene la pronunciación)
firestore.rules        reglas de seguridad de Firestore
```

## Probar en local

Los módulos ES no funcionan abriendo el archivo con doble clic; hace falta un servidor. Con Python:

```powershell
python -m http.server 8000
```

y abre http://localhost:8000. Sin configurar Firebase puedes usar **Probar sin cuenta**
(el progreso queda en el navegador).

## Configurar Firebase (una vez)

1. Entra a https://console.firebase.google.com y crea un proyecto (Analytics no hace falta).
2. **Agregar app → Web** (`</>`), ponle un nombre y copia el objeto `firebaseConfig` en `js/firebase-config.js`.
   Estos valores son públicos por diseño; lo que protege los datos son las reglas y los dominios autorizados.
3. **Authentication → Sign-in method → Google → Habilitar**.
4. **Authentication → Settings → Authorized domains**: agrega `TU_USUARIO.github.io`
   (`localhost` ya viene autorizado).
5. **Firestore Database → Crear base de datos** en modo producción (elige una ubicación cercana, p. ej. `southamerica-east1`).
6. **Firestore → Reglas**: pega el contenido de `firestore.rules` y publica.
7. Para la revisión de frases: **AI Logic → Comenzar** (en el menú “Compilación”/“Build”, o en
   “Todos los productos”), elige **Gemini Developer API** y pulsa **Habilitar API**. Con el plan
   gratuito (Spark) basta. Esto activa App Check obligatorio para AI Logic: sigue con el paso 8.
8. **App Check con Fraud Defense** (antes reCAPTCHA Enterprise; sin App Check, Gemini puede rechazar
   las peticiones):
   1. Firebase → **Seguridad → App Check → Apps** → tu app web → **Fraud Defense**. Crea la clave en
      Google Cloud (tipo **Sitio web**, con los dominios `TU_USUARIO.github.io` y `localhost`, sin
      casilla de verificación) y pega la **clave del sitio** en Firebase. Guarda.
   2. Pon esa clave en `appCheckSiteKey` y `appCheckProvider = 'enterprise'` en `js/firebase-config.js`.
   Como `localhost` está entre los dominios de la clave, también funciona al probar en local.
   (reCAPTCHA clásico v3 también funciona con `appCheckProvider = 'v3'`, pero Google lo marca como obsoleto.)
   No actives la verificación obligatoria de App Check para Firestore o Authentication: no hace falta.

### Revisión de frases con Gemini

- Modelo: `gemini-3.1-flash-lite` (se cambia en `js/ai.js`, constante `SENTENCE_MODEL`). Es de los más
  baratos (unas 5.000 revisiones por 1 USD) y tiene capa gratuita, que alcanza para uso personal.
- En la capa gratuita, Google puede usar lo que se envía (la expresión y tu frase) para mejorar sus
  productos. En la de pago, no.
- La app llama a Gemini desde el navegador; App Check (paso 8) impide que otras páginas usen tu cuota.
- Si ves “Firebase AI Logic no está activado en tu proyecto”, falta el paso 7; si ves “Falta configurar
  App Check”, el paso 8.

Datos que se guardan:

```
users/{uid}                    nombre, email, niveles { en, it, es }, estadísticas (racha, aciertos…)
users/{uid}/progress/{mazo}    estado de cada palabra { b: caja, d: próximo repaso, c: aciertos, w: fallos }
users/{uid}/sessions/{id}      historial de rondas
```

## Publicar en GitHub Pages

1. Crea un repositorio en GitHub (por ejemplo `idiomas`) y sube el código:
   ```powershell
   git remote add origin https://github.com/TU_USUARIO/idiomas.git
   git push -u origin main
   ```
2. En el repositorio: **Settings → Pages → Build and deployment → Deploy from a branch → `main` / `(root)`**.
3. En un par de minutos queda en `https://TU_USUARIO.github.io/idiomas/`.

## Añadir vocabulario

Edita los archivos de `js/decks/`. Cada palabra es una línea:

```js
{ t: 'give up', es: 'rendirse; dejar (un hábito)', ex: 'He gave up smoking.', cat: 'Hábitos', note: 'Separable.' },
```

- `t`: término en el idioma que aprendes. `es`: traducción; separa alternativas con `/`, `,` o `;`.
  Lo que va entre paréntesis es opcional al escribir.
- `ex`: ejemplo. `exEs`: traducción del ejemplo (opcional). `cat`: categoría. `note`: nota (opcional).
- En el mazo (`DECKS`), `sentence: true` pide una frase propia en el modo Escribir.
- `def` (opcional, usado en español): definición. Si existe, es la pregunta en “Significado → Palabra”,
  así que no debe contener la palabra.
- `p` (opcional): pronunciación en AFI. Si no está en la palabra, se toma de `js/decks/pron.js`
  (por idioma y término).
- El progreso se guarda por término: si cambias el texto de `t`, añade `id: 'texto-anterior'` para no perderlo.

Para un idioma o mazo nuevo, crea el archivo y regístralo en `js/decks/index.js` (`LANGS` y `DECKS`).
Para un idioma nuevo, añade también su bandera en `js/flags.js` y su color (`--xx`) en `css/styles.css`.
Cada mazo indica en `levels` los niveles en los que aparece, por ejemplo `levels: ['A2']`. Al añadir
un mazo con un nivel nuevo, ese nivel pasa a poder elegirse.
