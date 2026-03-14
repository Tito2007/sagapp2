#!/bin/bash

# 🔥 FIREBASE SETUP HELPER
# Este script te ayuda a configurar Firebase fácilmente

echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo "🔥 SETUP FIREBASE - SIGE"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo ""
echo "IMPORTANTE: Ve a https://console.firebase.google.com"
echo "Abre tu proyecto → ⚙️ Configuración → Tu aplicación web"
echo "Copia los 6 valores que te mostraremos"
echo ""
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo ""

read -p "📌 Pega tu apiKey (AIzaSy...): " API_KEY
read -p "📌 Pega tu authDomain: " AUTH_DOMAIN
read -p "📌 Pega tu projectId: " PROJECT_ID
read -p "📌 Pega tu storageBucket: " STORAGE_BUCKET
read -p "📌 Pega tu messagingSenderId: " MESSAGING_SENDER_ID
read -p "📌 Pega tu appId: " APP_ID

# Archivo .env.local
cat > ".env.local" << EOF
# 🔥 Firebase Configuration (Development)
REACT_APP_FIREBASE_API_KEY=$API_KEY
REACT_APP_FIREBASE_AUTH_DOMAIN=$AUTH_DOMAIN
REACT_APP_FIREBASE_PROJECT_ID=$PROJECT_ID
REACT_APP_FIREBASE_STORAGE_BUCKET=$STORAGE_BUCKET
REACT_APP_FIREBASE_MESSAGING_SENDER_ID=$MESSAGING_SENDER_ID
REACT_APP_FIREBASE_APP_ID=$APP_ID
REACT_APP_FIREBASE_DATABASE_URL=https://$PROJECT_ID.firebaseio.com

# 🌐 Environment
REACT_APP_ENV=development
EOF

# Archivo .firebaserc
cat > ".firebaserc" << EOF
{
  "projects": {
    "default": "$PROJECT_ID"
  },
  "targets": {},
  "codebase": "default"
}
EOF

echo ""
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo "✅ ARCHIVOS ACTUALIZADOS:"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo "✓ .env.local"
echo "✓ .firebaserc"
echo ""
echo "🚀 PRÓXIMOS PASOS EN TERMINAL:"
echo ""
echo "1. firebase init firestore --project=$PROJECT_ID"
echo "2. firebase firestore:indexes:create"
echo "3. firebase firestore:rules:publish firestore.rules"
echo "4. npm start"
echo ""
echo "✨ ¡Listo! Tu Firebase estará conectado."
echo ""
