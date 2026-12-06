#!/bin/bash
# Script de mise à jour du prix SOL
ENV_FILE="/home/kilpi/sol-bot-dev/.env"
HELIUS_API_KEY=$(grep HELIUS_API_KEY "$ENV_FILE" | cut -d= -f2)

# Récupération alternative si Helius limite (utilise CoinGecko)
SOL_PRICE_USD=$(curl -s "https://api.coingecko.com/api/v3/simple/price?ids=solana&vs_currencies=usd" | jq -r '.solana.usd')

if [ -n "$SOL_PRICE_USD" ] && [ "$SOL_PRICE_USD" != "null" ]; then
    grep -v '^SOL_PRICE_USD=' "$ENV_FILE" > "$ENV_FILE.tmp"
    echo "SOL_PRICE_USD=$SOL_PRICE_USD" >> "$ENV_FILE.tmp"
    mv "$ENV_FILE.tmp" "$ENV_FILE"
    echo "Prix SOL mis à jour (CoinGecko) : $SOL_PRICE_USD USD"
else
    echo "Échec de la récupération du prix SOL"
fi
