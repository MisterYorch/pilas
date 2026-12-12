#!/usr/bin/env bash
set -euo pipefail
umask 077

# Certificados y CA fuera del repo (nunca se versionan).
piece_dir=${DEMO_DIR:-$HOME/.ventana-segura-demo}
mkdir -p "$piece_dir"
piece_dir=$(cd -- "$piece_dir" && pwd)
mkcert=${MKCERT_BIN:-$(command -v mkcert || echo "$piece_dir/mkcert")}
api_pid=''
web_pid=''

fail() {
  printf '%s\n' "$*" >&2
  exit 1
}

cleanup() {
  local pid
  for pid in "$web_pid" "$api_pid"; do
    [[ -n "$pid" ]] || continue
    kill "$pid" 2>/dev/null || true
  done
  for pid in "$web_pid" "$api_pid"; do
    [[ -n "$pid" ]] || continue
    wait "$pid" 2>/dev/null || true
  done
}

wait_ready() {
  local pid=$1 url=$2 respuesta
  shift 2
  local attempt
  for ((attempt = 0; attempt < 100; attempt++)); do
    kill -0 "$pid" 2>/dev/null || fail "El proceso $pid terminó antes de servir $url."
    if respuesta=$(curl --noproxy '*' --fail --silent --max-time 1 "$@" "$url") &&
      [[ "$respuesta" == "$salud_esperada" ]]; then
      return
    fi
    sleep 0.15
  done
  fail "La API iniciada por este lanzador no respondió en $url."
}

report_ready() {
  local name=$1 pid=$2 start=$3
  printf '%s lista en %s ms; ' "$name" "$(( $(date +%s%3N) - start ))"
  awk '/^VmRSS:/ { rss=$2 } /^VmHWM:/ { peak=$2 }
       END { printf "RSS actual %s KiB, pico %s KiB\n", rss, peak }' "/proc/$pid/status"
}

certificados() {
  local ip=$1
  local names=(localhost 127.0.0.1)
  [[ -x "$mkcert" ]] || fail "Falta mkcert en $mkcert. Consulta la guía."
  export CAROOT="$piece_dir/caroot"
  mkdir -p "$CAROOT" "$piece_dir/tls"
  export TLS_CERT="$piece_dir/tls/lan.pem" TLS_KEY="$piece_dir/tls/lan-key.pem"
  if [[ $ip != 127.0.0.1 ]]; then
    names+=("$ip")
  fi
  "$mkcert" -cert-file "$TLS_CERT" -key-file "$TLS_KEY" "${names[@]}"
  openssl x509 -in "$CAROOT/rootCA.pem" -outform DER -out "$piece_dir/tls/demo-ca.cer"
}

if [[ ${1:-} == --certificados ]]; then
  [[ $# == 2 ]] || fail 'Uso: demo-https.sh --certificados <IPv4>.'
  certificados "$2"
  exit
fi

for variable in API_PORT PILAS_DEMO_ORIGEN PILAS_DEMO_RED DATABASE_PATH EVIDENCIAS_DIR; do
  [[ ! -v "$variable" ]] || fail "Quita $variable del entorno antes de iniciar la demo sintética."
done

repo=$(cd -- "${1:-$(dirname -- "${BASH_SOURCE[0]}")/..}" && pwd)
[[ -f "$repo/apps/web/vite.config.ts" && -f "$repo/fixtures/sinteticos/intervenciones.json" ]] ||
  fail "Usa un worktree del repo Ventana Segura."
[[ ${DEMO_HTTP:-0} == 0 || ${DEMO_HTTP:-0} == 1 ]] || fail 'DEMO_HTTP admite 0 o 1.'
if [[ -n ${DEMO_IP:-} ]]; then
  demo_ip=$DEMO_IP
else
  demo_ip=$(ip -4 route get 1.1.1.1 | awk '$1 != "cache" { for (i=1; i<NF; i++) if ($i == "src") print $(i+1) }') ||
    fail 'Indica DEMO_IP con la IPv4 del hotspot o de la LAN (ip -4 -brief addr).'
fi
web_host=0.0.0.0
if [[ $demo_ip == 127.0.0.1 ]]; then
  web_host=127.0.0.1
elif ! ip -4 -o addr show scope global | awk '{ split($4, ip, "/"); print ip[1] }' | grep -Fx "$demo_ip" >/dev/null; then
  fail 'DEMO_IP debe ser una IPv4 local (ip -4 -brief addr) o 127.0.0.1 para la laptop.'
fi

exec 9>"$piece_dir/.demo.lock"
flock -n 9 || fail 'Ya hay otra demo iniciada desde esta carpeta.'
api_port=8787
web_port=4173
if [[ -n $(ss -H -ltn "( sport = :$web_port or sport = :$api_port )") ]]; then
  fail "Los puertos $web_port y $api_port deben estar libres."
fi

scheme=https
curl_tls=()
unset TLS_CERT TLS_KEY
export API_PORT="$api_port"
if [[ ${DEMO_HTTP:-0} == 1 ]]; then
  scheme=http
else
  certificados "$demo_ip"
  curl_tls=(--cacert "$CAROOT/rootCA.pem")
fi

cd -- "$repo"
if [[ ! -x node_modules/.bin/vite ]]; then
  /usr/bin/time -f 'npm ci: %e s, RSS máximo %M KiB' npm ci --prefer-offline
fi
/usr/bin/time -f 'Build web: %e s, RSS máximo %M KiB' npm run build -w apps/web

trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

manifiesto=$(node scripts/demo-sintetica.mjs --solo-sesion --salida "$piece_dir")
entorno_sesion="$(dirname -- "$manifiesto")/sesion.env"
printf 'Credenciales de demo en el manifiesto privado %s\n' "$manifiesto"
api_start=$(date +%s%3N)
read -r instancia < /proc/sys/kernel/random/uuid
salud_esperada='{"estado":"ok","instancia":"'"$instancia"'"}'
(cd apps/api && exec env -i PATH="$PATH" HOME="$HOME" DATABASE_PATH=:memory: API_SEMILLA_SINTETICA=1 \
  API_TASA_LEGADO_INSTALACION=120 PORT="$api_port" PILAS_API_INSTANCIA="$instancia" node --env-file="$entorno_sesion" --import tsx src/server.ts) 9>&- &
api_pid=$!
wait_ready "$api_pid" "http://127.0.0.1:$api_port/salud"
[[ $(ss -H -ltnp "sport = :$api_port") == *"pid=$api_pid,"* ]] ||
  fail "El puerto $api_port no pertenece al proceso API iniciado por este lanzador."
report_ready API "$api_pid" "$api_start"

web_start=$(date +%s%3N)
(cd apps/web && exec env -i PATH="$PATH" HOME="$HOME" API_PORT="$api_port" TLS_CERT="${TLS_CERT:-}" TLS_KEY="${TLS_KEY:-}" \
  node ../../node_modules/vite/bin/vite.js preview --host "$web_host" --port "$web_port" --strictPort) 9>&- &
web_pid=$!
origin="$scheme://$demo_ip:$web_port"
wait_ready "$web_pid" "$origin/api/salud" "${curl_tls[@]}"
report_ready Web "$web_pid" "$web_start"
printf 'Demo sintética lista en %s/\n' "$origin"
if [[ $scheme == https ]]; then
  printf 'CA para el teléfono: %s/tls/demo-ca.cer\n' "$piece_dir"
  openssl x509 -in "$CAROOT/rootCA.pem" -noout -sha256 -fingerprint
fi
printf 'Pulsa Ctrl+C para apagar los dos servicios.\n'
wait -n "$api_pid" "$web_pid"
