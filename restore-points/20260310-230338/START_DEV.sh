#!/bin/bash

# Script para ejecutar SIGE en modo desarrollo
export PATH="/tmp/node-v20.11.0-darwin-arm64/bin:$PATH"

echo "╔════════════════════════════════════════════════════════════════╗"
echo "║  🛡️ SIGE - Iniciando en modo desarrollo...                    ║"
echo "╚════════════════════════════════════════════════════════════════╝"
echo ""
echo "⏳ Iniciando React Dev Server y Electron..."
echo "   React estará disponible en: http://localhost:3000"
echo "   Electron App se abrirá en una ventana"
echo ""
echo "➡️  PRIMERA VEZ: Puede tardar 1-2 minutos en compilar"
echo ""

cd "/Users/magdiel/Desktop/Proyecto salon"
npm run dev
