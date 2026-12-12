#!/usr/bin/env bash
set -euo pipefail
if (( $# > 1 )); then
  printf 'Uso: %s ["nombre del perfil"]\n' "$0" >&2
  exit 2
fi
seleccion=()
if (( $# == 1 )); then
  seleccion=("--project=$1")
fi
umask 077
cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.."

carpeta=/var/tmp/COMPUFEST/MOBILE-TESTERS
mkdir -p -- "$carpeta"
PILAS_RONDA=$(mktemp -d -- "$carpeta/pasada.XXXXXXXX")
export PILAS_RONDA
printf 'Resultados de la pasada: %s\n' "$PILAS_RONDA"

node scripts/demo-sintetica.mjs --salida "$PILAS_RONDA" > "$PILAS_RONDA/manifiesto"
npm run build -w apps/web
node node_modules/@playwright/test/cli.js test --config scripts/testers-moviles/playwright.config.mjs "${seleccion[@]}"
