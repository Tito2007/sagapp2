@echo off
REM 🔥 FIREBASE SETUP HELPER (Windows)
REM Este script te ayuda a configurar Firebase fácilmente

echo.
echo ========================================================
echo  🔥 SETUP FIREBASE - SIGE
echo ========================================================
echo.
echo IMPORTANTE: Ve a https://console.firebase.google.com
echo Abre tu proyecto → ⚙️ Configuración → Tu aplicación web
echo Copia los 6 valores que te pediremos
echo.
echo ========================================================
echo.

set /p API_KEY="Pega tu apiKey (AIzaSy...): "
set /p AUTH_DOMAIN="Pega tu authDomain: "
set /p PROJECT_ID="Pega tu projectId: "
set /p STORAGE_BUCKET="Pega tu storageBucket: "
set /p MESSAGING_SENDER_ID="Pega tu messagingSenderId: "
set /p APP_ID="Pega tu appId: "

REM Crear .env.local
(
  echo # 🔥 Firebase Configuration (Development)
  echo REACT_APP_FIREBASE_API_KEY=%API_KEY%
  echo REACT_APP_FIREBASE_AUTH_DOMAIN=%AUTH_DOMAIN%
  echo REACT_APP_FIREBASE_PROJECT_ID=%PROJECT_ID%
  echo REACT_APP_FIREBASE_STORAGE_BUCKET=%STORAGE_BUCKET%
  echo REACT_APP_FIREBASE_MESSAGING_SENDER_ID=%MESSAGING_SENDER_ID%
  echo REACT_APP_FIREBASE_APP_ID=%APP_ID%
  echo REACT_APP_FIREBASE_DATABASE_URL=https://%PROJECT_ID%.firebaseio.com
  echo.
  echo # 🌐 Environment
  echo REACT_APP_ENV=development
) > .env.local

REM Crear .firebaserc
(
  echo {
  echo   "projects": {
  echo     "default": "%PROJECT_ID%"
  echo   },
  echo   "targets": {},
  echo   "codebase": "default"
  echo }
) > .firebaserc

echo.
echo ========================================================
echo  ✅ ARCHIVOS ACTUALIZADOS:
echo ========================================================
echo  ✓ .env.local
echo  ✓ .firebaserc
echo.
echo  🚀 PRÓXIMOS PASOS EN TERMINAL (CMD):
echo.
echo  1. firebase init firestore --project=%PROJECT_ID%
echo  2. firebase firestore:indexes:create
echo  3. firebase firestore:rules:publish firestore.rules
echo  4. npm start
echo.
echo  ✨ ¡Listo! Tu Firebase estará conectado.
echo.
pause
