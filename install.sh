#!/usr/bin/env bash
set -euo pipefail

echo "=================================================="
echo " TrenchDesk Quant Terminal — Linux / macOS Setup"
echo "=================================================="

if ! command -v node >/dev/null 2>&1; then
  echo "Erreur : Node.js 22+ requis. Installez-le d'abord (https://nodejs.org/)."
  exit 1
fi

NODE_MAJOR=$(node -p "process.versions.node.split('.')[0]")
if [ "$NODE_MAJOR" -lt 20 ]; then
  echo "Erreur : Node.js >= 20 requis (détecté: $(node -v)). Recommandé: Node 22+."
  exit 1
fi

echo "[1/4] Installation des dépendances npm..."
if [ -f package-lock.json ]; then
  npm ci
else
  npm install
fi

echo "[2/4] Compilation frontend & TypeScript..."
npm run build

if [ ! -f .env ]; then
  cp .env.example .env
  chmod 600 .env || true
  echo "[3/4] Fichier .env initialisé depuis .env.example."
else
  echo "[3/4] Fichier .env existant conservé."
fi

echo "[4/4] Vérification des tests unitaires..."
npm test

echo ""
echo "Installation terminée !"
echo "Option A — Configuration terminal (SSH)   : npm run setup"
echo "Option B — Assistant graphique navigateur : npm start -> http://127.0.0.1:3000/?setup=1"
echo "Option C — Production 24/7 avec PM2       : pm2 start ecosystem.config.cjs"
