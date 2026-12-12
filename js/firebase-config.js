// Configuración de la app web de Firebase (proyecto idiomas-7bde7).
// Estos valores NO son secretos: la seguridad la dan las reglas de Firestore y los dominios autorizados.
// Si apiKey empieza por "TU_", la app funciona solo en modo local (sin cuenta).

export const firebaseConfig = {
  apiKey: 'AIzaSyB0MAucp9V_S-MkR6W_hStf67RjyYp2prI',
  authDomain: 'idiomas-7bde7.firebaseapp.com',
  projectId: 'idiomas-7bde7',
  storageBucket: 'idiomas-7bde7.firebasestorage.app',
  messagingSenderId: '855772073156',
  appId: '1:855772073156:web:c0bc7b99a3767534250d91',
};

// App Check (lo exige AI Logic para revisar frases con Gemini). La clave del sitio es pública.
// appCheckProvider: 'enterprise' para Fraud Defense (antes reCAPTCHA Enterprise, el recomendado)
// o 'v3' para reCAPTCHA clásico (obsoleto). Ver README → "App Check".
export const appCheckProvider = 'enterprise';
export const appCheckSiteKey = '6LciMkYuAAAAAOh4FqHiswcWE-malQCoe8HLMS3z';
