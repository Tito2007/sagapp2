#!/bin/bash

# Script para ejecutar SIGE SOLO REACT (sin Electron)
# Más rápido para desarrollo y debugging
export PATH="/tmp/node-v20.11.0-darwin-arm64/bin:$PATH"

echo "╔════════════════════════════════════════════════════════════════╗"
echo "║  🛡️ SIGE - Iniciando SOLO React (Web Browser)...              ║"
echo "╚════════════════════════════════════════════════════════════════╝"
echo ""
echo "✅ React Dev Server se abrirá automáticamente en:"
echo "   http://localhost:3000"
echo ""
echo "📝 Uso: Perfecto para editar y ver cambios en tiempo real"
echo "⏱️  Tiempo de compilación: ~30-60 segundos"
echo ""

cd "/Users/magdiel/Desktop/Proyecto salon"
npm run react-start
