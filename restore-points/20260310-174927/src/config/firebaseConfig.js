/**
 * 🔥 FIREBASE CONFIGURATION
 * src/config/firebaseConfig.js
 * 
 * Este archivo se actualiza automáticamente con las variables de .env.local
 */

// Los valores vienen de .env.local (Variables de entorno de React)
const firebaseConfig = {
  apiKey: process.env.REACT_APP_FIREBASE_API_KEY,
  authDomain: process.env.REACT_APP_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.REACT_APP_FIREBASE_PROJECT_ID,
  storageBucket: process.env.REACT_APP_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.REACT_APP_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.REACT_APP_FIREBASE_APP_ID,
  databaseURL: process.env.REACT_APP_FIREBASE_DATABASE_URL,
};

// Validar que tengamos todas las credenciales
if (!firebaseConfig.apiKey || firebaseConfig.apiKey.includes('xxxxxxx')) {
  console.warn('⚠️ Firebase credentials not properly configured in .env.local');
  console.warn('📝 Please update .env.local with your Firebase project credentials');
}

export default firebaseConfig;
