// Pega aquí la configuración de tu app web de Firebase
// (Consola de Firebase → Configuración del proyecto → Tus apps → SDK setup and configuration → Config).
// Estos valores NO son secretos: la seguridad la dan las reglas de Firestore y los dominios autorizados.
// Mientras apiKey empiece por "TU_", la app funciona solo en modo local (sin cuenta).

export const firebaseConfig = {
  apiKey: 'TU_API_KEY',
  authDomain: 'TU_PROYECTO.firebaseapp.com',
  projectId: 'TU_PROYECTO',
  storageBucket: 'TU_PROYECTO.appspot.com',
  messagingSenderId: '000000000000',
  appId: 'TU_APP_ID',
};
