#!/bin/bash

# 🛡️ SIGE - Script de Inicio Rápido
# Ejecuta este script para empezar el desarrollo

echo "╔════════════════════════════════════════════════════════════════╗"
echo "║  🛡️ SIGE - Sistema Integral de Gestión de Equipos v1.0.0      ║"
echo "║  Inicializando entorno de desarrollo...                       ║"
echo "╚════════════════════════════════════════════════════════════════╝"
echo ""

# Verificar Node.js
if ! command -v node &> /dev/null; then
    echo "❌ Node.js no está instalado"
    echo "Instálalo desde: https://nodejs.org/"
    exit 1
fi

NODE_VERSION=$(node -v)
echo "✅ Node.js encontrado: $NODE_VERSION"
echo ""

# Verificar package.json
if [ ! -f "package.json" ]; then
    echo "❌ package.json no encontrado"
    echo "Asegúrate de estar en la carpeta raíz del proyecto"
    exit 1
fi

echo "📦 Instalando dependencias..."
npm install

echo ""
echo "╔════════════════════════════════════════════════════════════════╗"
echo "║  ✅ Instalación completada                                    ║"
echo "║                                                                ║"
echo "║  📝 PRÓXIMOS PASOS:                                           ║"
echo "║                                                                ║"
echo "║  1. Crear proyecto en Firebase Console:                       ║"
echo "║     https://console.firebase.google.com/                      ║"
echo "║                                                                ║"
echo "║  2. Copiar credenciales a .env.local:                         ║"
echo "║     cp .env.example .env.local                                ║"
echo "║                                                                ║"
echo "║  3. Editar .env.local con tus credenciales Firebase           ║"
echo "║                                                                ║"
echo "║  4. Iniciar desarrollo:                                       ║"
echo "║     npm run dev                                               ║"
echo "║                                                                ║"
echo "║  📚 Documentación completa en SETUP.md                        ║"
echo "╚════════════════════════════════════════════════════════════════╝"
echo ""
