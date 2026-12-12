#!/usr/bin/env bash
set -euo pipefail
source "$(dirname -- "${BASH_SOURCE[0]}")/demo-reservada.sh"

reloj_ms() {
  python3 -c 'import time; print(time.monotonic_ns() // 1_000_000)'
}

accion=${1:-restaurar}
[[ $# -le 1 && ($accion == guardar || $accion == restaurar) ]] ||
  fallar 'Uso: demo-restaurar.sh [guardar|restaurar].'
inicio=$(reloj_ms)
bloquear
validar_sesion
"$repo/scripts/demo-comprobar.sh" >/dev/null
config=$(tail -n +4 "$raiz/sesion")
leer_configuracion_demo || fallar 'La configuración de demo de la sesión está incompleta.'
validar_archivos "$datos"
[[ -f $base ]] || fallar 'Falta la base de la reservada.'
if [[ $accion == restaurar ]]; then
  [[ -f $instantanea/pilas.db && -d $instantanea/evidencias ]] || fallar 'Falta guardar la instantánea.'
  validar_archivos "$instantanea"
fi
if [[ $accion == restaurar || -e $instantanea ]]; then
  [[ $(mv --help) == *--exchange* ]] || fallar 'Para el intercambio atómico se necesita GNU mv con --exchange.'
fi

temporal=$(mktemp -d "$raiz/.ronda.XXXXXXXX")
trap 'rm -rf -- "$temporal"' EXIT
trap 'detener; exit 130' INT
trap 'detener; exit 143' TERM

if [[ $accion == restaurar ]]; then
  # Preparar la copia antes de interrumpir la API. La instantánea queda intacta.
  cp -a --reflink=auto -- "$instantanea/." "$temporal/"
fi
detener api || fallar 'No se pudo detener la API de forma segura.'

if [[ $accion == guardar ]]; then
  if ! python3 - "$base" "$temporal/pilas.db" <<'PY'
from contextlib import closing
from pathlib import Path
import sqlite3
import sys

origen, destino = sys.argv[1:]
with closing(sqlite3.connect(Path(origen).as_uri() + "?mode=ro")) as base:
    with closing(sqlite3.connect(destino)) as copia:
        base.backup(copia)
        copia.execute("PRAGMA journal_mode = DELETE")
        if copia.execute("PRAGMA quick_check").fetchone() != ("ok",):
            sys.exit("La copia de SQLite no pasó quick_check.")
PY
  then
    fallar 'No se pudo guardar una base íntegra. La API quedó parada.'
  fi
  cp -a --reflink=auto -- "$evidencias" "$temporal/evidencias"
  if [[ -e $instantanea ]]; then
    mv -T --exchange --no-copy -- "$temporal" "$instantanea"
  else
    mv -T --no-copy -- "$temporal" "$instantanea"
  fi
else
  mv -T --exchange --no-copy -- "$temporal" "$datos"
fi

if ! arrancar_api "$config" || ! esperar_web web "$web_url" || ! "$repo/scripts/demo-comprobar.sh"; then
  detener || fallar 'No se pudo detener la reservada tras fallar el arranque.'
  if [[ $accion == restaurar ]]; then
    mv -T --exchange --no-copy -- "$temporal" "$datos"
  fi
  fallar 'Falló el reinicio. La reservada quedó parada. Revisa los logs privados.'
fi
duracion=$(( $(reloj_ms) - inicio ))
if [[ $accion == guardar ]]; then
  printf 'Instantánea guardada en %s ms.\n' "$duracion"
else
  printf 'Ronda restaurada en %s ms.\n' "$duracion"
  (( duracion < 5000 )) || fallar 'La restauración superó 5 s.'
fi
