#!/usr/bin/env bash
set -euo pipefail
umask 077

repo=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd -P)
raiz=/var/tmp/COMPUFEST/DEMO-RESERVADA
datos=$raiz/datos
base=$datos/pilas.db
evidencias=$datos/evidencias
instantanea=$raiz/instantanea
api_puerto=8791
web_puerto=4181
api_url="http://127.0.0.1:$api_puerto"
web_url="http://127.0.0.1:$web_puerto"

fallar() {
  printf '%s\n' "$*" >&2
  exit 1
}

directorio_privado() {
  [[ $(realpath -m -- "$1") == "$1" ]] || fallar 'La ruta privada contiene un enlace.'
  mkdir -p -- "$1"
  [[ $(stat -c '%u:%a' -- "$1") == "$UID:700" ]] ||
    fallar 'El directorio privado debe pertenecer al usuario y tener permisos 700.'
}

bloquear() {
  directorio_privado "$raiz"
  exec 9>"$raiz/operacion.lock"
  flock -n 9 || fallar 'Ya se está ejecutando una operación de la reservada.'
}

validar_archivos() {
  local objeto
  objeto=$(find "$1" ! -type d \( ! -type f -o -links +1 \) -print -quit)
  [[ -z $objeto ]] || fallar 'Se detectó un enlace o archivo especial en los datos de la reservada.'
}

nacimiento() {
  local estado
  local -a campos
  { read -r estado < "/proc/$1/stat"; } 2>/dev/null || return 1
  # El nombre del proceso puede contener espacios o paréntesis.
  read -ra campos <<< "${estado##*) }"
  [[ ${campos[0]} != Z ]] || return 1
  printf '%s\n' "${campos[19]}"
}

pid_activo() {
  local pid inicio
  [[ -f $raiz/$1.pid ]] || return 1
  read -r pid inicio < "$raiz/$1.pid" || return 1
  [[ $pid =~ ^[0-9]+$ && -n $inicio && $(nacimiento "$pid") == "$inicio" ]] || return 1
  printf '%s\n' "$pid"
}

detener() {
  local servicio pid intento filtro='' escuchas
  if [[ $# == 0 ]]; then
    set -- hotspot web api
  fi
  for servicio in "$@"; do
    if pid=$(pid_activo "$servicio"); then
      case "$servicio" in
        api) filtro="${filtro:+$filtro or }sport = :$api_puerto" ;;
        web|hotspot)
          if [[ $filtro != *":$web_puerto"* ]]; then
            filtro="${filtro:+$filtro or }sport = :$web_puerto"
          fi
          ;;
      esac
      kill -TERM "$pid" 2>/dev/null || true
      for ((intento = 0; intento < 20; intento++)); do
        pid_activo "$servicio" >/dev/null || break
        sleep 0.025
      done
      if pid=$(pid_activo "$servicio"); then
        kill -KILL "$pid" 2>/dev/null || true
        for ((intento = 0; intento < 20; intento++)); do
          pid_activo "$servicio" >/dev/null || break
          sleep 0.025
        done
      fi
      if pid_activo "$servicio" >/dev/null; then
        printf 'No se pudo detener %s.\n' "$servicio" >&2
        return 1
      fi
    fi
    rm -f -- "$raiz/$servicio.pid" || return 1
  done
  if [[ -n $filtro ]]; then
    # El proceso puede haber cerrado sus descriptores antes de que Linux retire la escucha.
    for ((intento = 0; intento < 20; intento++)); do
      escuchas=$(ss -H -ltn "( $filtro )") || return 1
      [[ -n $escuchas ]] || return 0
      sleep 0.025
    done
    printf 'Quedó una escucha en uno de los puertos que se debían liberar.\n' >&2
    return 1
  fi
}

proceso() {
  local servicio=$1 carpeta=$2 pid inicio
  shift 2
  (cd -- "$carpeta" && exec nohup env -i PATH="$PATH" HOME="$raiz" TMPDIR="$raiz/tmp" \
    "$@") </dev/null >"$raiz/$servicio.log" 2>&1 9>&- &
  pid=$!
  inicio=$(nacimiento "$pid") || return 1
  printf '%s %s\n' "$pid" "$inicio" > "$raiz/$servicio.pid"
}

hotspot_red() {
  local interfaz=$1
  # Una sola dirección privada permite identificar la red aprobada inequívocamente.
  ip -o -4 addr show dev "$interfaz" scope global up | python3 -c '
import ipaddress, sys
try:
    (fila,) = sys.stdin.readlines()
    red = ipaddress.IPv4Interface(fila.split()[3])
    privadas = ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16")
    if not any(red.network.subnet_of(ipaddress.IPv4Network(rango)) for rango in privadas):
        raise ValueError()
except (ValueError, IndexError):
    sys.exit("El hotspot debe tener una única IPv4 privada activa.")
print(red)
'
}

preparar_tls() {
  local interfaz=$1 red
  red=$(hotspot_red "$interfaz") || return 1
  directorio_privado "$raiz/tls"
  directorio_privado "$raiz/caroot"
  if [[ ! -f $raiz/tls/lan-key.pem || ! -f $raiz/caroot/rootCA.pem || ! -f $raiz/tls/demo-ca.cer ]] ||
    ! openssl x509 -in "$raiz/tls/lan.pem" -noout -checkend 86400 >/dev/null 2>&1 ||
    ! LC_ALL=C openssl x509 -in "$raiz/tls/lan.pem" -noout -checkip "${red%/*}" 2>/dev/null |
      grep -Fq ' does match certificate'; then
    DEMO_DIR="$raiz" bash "$repo/scripts/demo-https.sh" --certificados "${red%/*}" || return 1
  fi
}

esperar_web() {
  local servicio=$1 url=$2 intento
  shift 2
  for ((intento = 0; intento < 60; intento++)); do
    pid_activo "$servicio" >/dev/null && pid_activo api >/dev/null || return 1
    if curl --noproxy '*' -fsS --max-time 0.2 "$@" "$url/api/salud" >/dev/null 2>&1; then
      return 0
    fi
    sleep 0.04
  done
  printf 'No respondió %s a tiempo.\n' "$servicio" >&2
  curl --noproxy '*' -fsS --max-time 1 "$@" "$url/api/salud" >/dev/null || true
  return 1
}

arrancar_api() {
  proceso api "$repo/apps/api" PORT="$api_puerto" DATABASE_PATH="$base" EVIDENCIAS_DIR="$evidencias" \
    API_SEMILLA_SINTETICA=0 PILAS_SESION_SIMULADA=1 IMPORTACION_CONFIG_JSON="$1" \
    PILAS_EMPRESA_MANTENEDOR="${PILAS_EMPRESA_MANTENEDOR:-}" PILAS_NOCHE_DEMO="${PILAS_NOCHE_DEMO:-}" \
    env -u PILAS_IA_ENSAYO node --import tsx src/server.ts
}

leer_configuracion_demo() {
  PILAS_EMPRESA_MANTENEDOR=''
  PILAS_NOCHE_DEMO=''
  [[ -f $raiz/config-demo ]] || return 0
  {
    IFS= read -r -d '' PILAS_EMPRESA_MANTENEDOR &&
      IFS= read -r -d '' PILAS_NOCHE_DEMO
  } < "$raiz/config-demo"
}

arrancar_procesos() {
  local interfaz=$1 config=$2 red ip
  [[ -f $repo/apps/web/dist/index.html && -x $repo/node_modules/.bin/vite ]] || {
    printf 'Instala las dependencias y compila la web primero.\n' >&2
    return 1
  }
  arrancar_api "$config" || return 1
  proceso web "$repo/apps/web" API_PORT="$api_puerto" PILAS_DEMO_ORIGEN="$web_url" \
    node ../../node_modules/vite/bin/vite.js preview \
    --host 127.0.0.1 --port "$web_puerto" --strictPort || return 1
  if [[ -n $interfaz ]]; then
    red=$(hotspot_red "$interfaz") || return 1
    ip=${red%/*}
    proceso hotspot "$repo/apps/web" API_PORT="$api_puerto" PILAS_DEMO_ORIGEN="https://$ip:$web_puerto" \
      PILAS_DEMO_RED="$red" TLS_CERT="$raiz/tls/lan.pem" TLS_KEY="$raiz/tls/lan-key.pem" \
      node ../../node_modules/vite/bin/vite.js preview --bypass-lock \
      --host "$ip" --port "$web_puerto" --strictPort || return 1
  fi
  esperar_web web "$web_url" || return 1
  if [[ -n $interfaz ]]; then
    esperar_web hotspot "https://$ip:$web_puerto" --cacert "$raiz/caroot/rootCA.pem" || return 1
  fi
  "$repo/scripts/demo-comprobar.sh"
}

validar_sesion() {
  local carpeta espacio
  [[ -f $raiz/sesion ]] || return 0
  { read -r carpeta; read -r espacio; } < "$raiz/sesion"
  if [[ -f $raiz/api.pid || -f $raiz/web.pid || -f $raiz/hotspot.pid ]]; then
    [[ $espacio == "$(espacio_actual)" && $carpeta == "$repo" ]] ||
      fallar 'Gestiona la reservada desde el worktree y el espacio de procesos que la arrancaron.'
  fi
}

espacio_actual() {
  printf '%s %s\n' "$(readlink /proc/self/ns/pid)" "$(readlink /proc/self/ns/net)"
}

main_reservada() {
  local accion=${1:-} interfaz=''
  case "$accion" in
    iniciar)
      if [[ $# == 3 && $2 == --hotspot ]]; then
        interfaz=$3
      elif [[ $# != 1 ]]; then
        fallar 'Uso: demo-reservada.sh iniciar [--hotspot interfaz].'
      fi
      bloquear
      validar_sesion
      "$repo/scripts/demo-comprobar.sh" --previa
      directorio_privado "$datos"
      directorio_privado "$evidencias"
      directorio_privado "$raiz/perfil"
      directorio_privado "$raiz/tmp"
      validar_archivos "$datos"
      if [[ -n $interfaz ]]; then
        preparar_tls "$interfaz"
      fi
      printf '%s\n' "$repo" "$(espacio_actual)" "$interfaz" \
        "${IMPORTACION_CONFIG_JSON:-}" > "$raiz/sesion"
      printf '%s\0%s\0' "${PILAS_EMPRESA_MANTENEDOR:-}" "${PILAS_NOCHE_DEMO:-}" > "$raiz/config-demo"
      trap 'detener; exit 130' INT
      trap 'detener; exit 143' TERM
      if ! arrancar_procesos "$interfaz" "${IMPORTACION_CONFIG_JSON:-}"; then
        detener
        fallar 'El arranque falló. Revisa los logs privados de la reservada.'
      fi
      printf 'Reservada lista en %s/\n' "$web_url"
      if [[ -n $interfaz ]]; then
        printf 'Teléfono: https://%s:%s/ · CA: %s/tls/demo-ca.cer\n' \
          "$(hotspot_red "$interfaz" | cut -d/ -f1)" "$web_puerto" "$raiz"
      fi
      ;;
    cargar)
      [[ $# == 2 ]] || fallar 'Uso: demo-reservada.sh cargar <libro.xlsx>.'
      bloquear
      validar_sesion
      "$repo/scripts/demo-comprobar.sh"
      env -i PATH="$PATH" HOME="$raiz" TMPDIR="$raiz/tmp" PORT="$api_puerto" \
        node "$repo/scripts/cargar.mjs" "$2" > "$raiz/carga.log" 2>&1 ||
        fallar 'Falló la importación. Revisa carga.log en la raíz privada.'
      printf 'Importación aplicada. Recibo disponible en el log privado.\n'
      ;;
    parar)
      [[ $# == 1 ]] || fallar 'Uso: demo-reservada.sh parar.'
      bloquear
      validar_sesion
      detener
      ;;
    *) fallar 'Uso: demo-reservada.sh {iniciar [--hotspot interfaz]|cargar <libro.xlsx>|parar}.' ;;
  esac
}

if [[ ${BASH_SOURCE[0]} == "$0" ]]; then
  main_reservada "$@"
fi
