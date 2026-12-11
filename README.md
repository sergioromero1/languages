# Idiomas

App web muy sencilla para practicar vocabulario con repaso espaciado. Cada cuenta elige su nivel
en cada idioma (o “No lo estudio”) la primera vez que entra, y puede cambiarlo cuando quiera
sin perder el progreso de ningún mazo.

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
Usa niveles propios (`levels` en `LANGS.es`) en lugar de los del MCER. A las cuentas que ya habían
elegido nivel les aparece un aviso para activar el idioma nuevo.

Solo se pueden elegir los niveles que tienen al menos un mazo.

Sin Node.js ni build: HTML + CSS + JavaScript (módulos ES). Firebase se carga desde su CDN.
Login con Google (Firebase Auth) y progreso en Firestore. Publicada con GitHub Pages.

## Cómo se practica

- **Tarjetas**: ves la palabra, muestras la respuesta y dices si la sabías (teclas 1/2).
- **Opción múltiple**: 4 opciones (teclas 1–4).
- **Escribir**: escribes la respuesta. Perdona tildes, artículos y una errata pequeña; si tu respuesta
  era válida pero no estaba en la lista, pulsa “Tenía razón”.
- **Dirección**: Palabra → Significado (reconocer), Significado → Palabra (producir) o Mezclado.
- 🔊 lee la palabra y el ejemplo con la voz del navegador.

Cada ronda tiene hasta 15 preguntas: primero lo pendiente de repaso y luego hasta 7 palabras nuevas.
Un acierto sube la palabra de caja (próximo repaso en 1, 3, 7, 14, 30, 60 días); un fallo la baja dos cajas
y la repite al final de la ronda. Desde la caja 3 cuenta como “aprendida”.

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
js/app.js              interfaz y flujo de práctica
js/srs.js              repaso espaciado y racha
js/grading.js          corrección de respuestas escritas
js/store.js            guardado: Firestore o localStorage
js/firebase-config.js  tu configuración de Firebase
js/decks/              mazos de palabras (index.js los registra)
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

Datos que se guardan:

```
users/{uid}                    nombre, email, niveles { en, it }, estadísticas (racha, aciertos…)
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
- `def` (opcional, usado en español): definición. Si existe, es la pregunta en “Significado → Palabra”,
  así que no debe contener la palabra.
- El progreso se guarda por término: si cambias el texto de `t`, añade `id: 'texto-anterior'` para no perderlo.

Para un idioma o mazo nuevo, crea el archivo y regístralo en `js/decks/index.js` (`LANGS` y `DECKS`).
Cada mazo indica en `levels` los niveles en los que aparece, por ejemplo `levels: ['A2']`. Al añadir
un mazo con un nivel nuevo, ese nivel pasa a poder elegirse.
