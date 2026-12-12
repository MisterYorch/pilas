#!/usr/bin/env bash
set -euo pipefail
source "$(dirname -- "${BASH_SOURCE[0]}")/demo-reservada.sh"

modo=${1:-activa}
[[ $# == 0 || ($# == 1 && $modo == --previa) ]] ||
  fallar 'Uso: demo-comprobar.sh [--previa].'
api_pid='' web_pid='' hotspot_pid='' hotspot_ip='' red=''
if [[ $modo == activa ]]; then
  validar_sesion
  api_pid=$(pid_activo api) || fallar 'La API reservada está parada.'
  web_pid=$(pid_activo web) || fallar 'La web reservada está parada.'
  validar_archivos "$datos"
  interfaz=$(sed -n '3p' "$raiz/sesion")
  if [[ -n $interfaz ]]; then
    red=$(hotspot_red "$interfaz")
    hotspot_ip=${red%/*}
    hotspot_pid=$(pid_activo hotspot) || fallar 'El HTTPS del hotspot está parado.'
  fi
fi

python3 - "$modo" "$raiz" "$base" "$evidencias" "$api_puerto" "$web_puerto" \
  "$api_pid" "$web_pid" "$hotspot_pid" "$red" <<'PY'
from pathlib import Path
import re
import subprocess
import sys
from urllib.parse import urlsplit

modo, raiz, base, evidencias, api, web, api_pid, web_pid, hotspot_pid, red = sys.argv[1:]
reservada = Path(raiz)


def fallo(mensaje):
    sys.exit(mensaje)


def entorno(pid):
    try:
        variables = Path(f"/proc/{pid}/environ").read_bytes().split(b"\0")
    except OSError:
        fallo(f"No se pudo verificar la configuración local del proceso {pid}.")
    return dict(
        parte.decode(errors="surrogateescape").split("=", 1)
        for parte in variables if b"=" in parte
    )


def escucha(puerto):
    filas = subprocess.check_output(
        ["ss", "-H", "-ltnp", f"( sport = :{puerto} )"], text=True
    )
    return [(partes[3], re.findall(r"pid=(\d+)", partes[-1]))
            for linea in filas.splitlines() if (partes := linea.split(maxsplit=5))]


def proceso_publico(escuchas):
    (_, pids), = escuchas
    pid, = pids
    return pid


def recurso_publico(ruta, privado):
    if not ruta:
        return
    origen = Path(ruta)
    if not origen.is_absolute():
        fallo("La instancia pública tiene una ruta de datos relativa sin verificar.")
    origen = origen.resolve()
    if (origen.is_relative_to(reservada) or reservada.is_relative_to(origen)
            or (origen.exists() and privado.exists() and origen.samefile(privado))):
        fallo("La instancia pública y la reservada comparten almacenamiento.")


def comprobar_publica():
    publica_api = escucha("8790")
    publica_web = escucha("4180")
    if not publica_api and not publica_web:
        return
    try:
        env_api = entorno(proceso_publico(publica_api))
        env_web = entorno(proceso_publico(publica_web))
    except ValueError:
        fallo("No se identificaron por separado la API y la web públicas.")
    if env_api.get("PORT") != "8790" or env_web.get("API_PORT") != "8790":
        fallo("La web pública debe usar exclusivamente la API pública en 8790.")
    if not env_api.get("DATABASE_PATH"):
        fallo("No se pudo confirmar una base separada para la instancia pública.")
    recurso_publico(env_api["DATABASE_PATH"], Path(base))
    recurso_publico(env_api.get("EVIDENCIAS_DIR"), Path(evidencias))


def destino_quick(argumentos):
    # Solo se pueden acreditar orígenes directos de Quick Tunnels locales.
    if argumentos[:1] != ["tunnel"]:
        return None
    argumentos = iter(argumentos[1:])
    destino = None
    for argumento in argumentos:
        opcion, igual, valor = argumento.partition("=")
        if argumento == "--no-autoupdate":
            continue
        if opcion not in {"--url", "--http-host-header"}:
            return None
        valor = valor if igual else next(argumentos, "")
        if not valor or valor.startswith("--"):
            return None
        if opcion == "--url":
            if destino is not None:
                return None
            destino = urlsplit(valor)
    return destino


def comprobar_tuneles():
    for proceso in Path("/proc").glob("[0-9]*"):
        try:
            if (proceso / "comm").read_text().strip() != "cloudflared":
                continue
            argv = (proceso / "cmdline").read_bytes().split(b"\0")
            args = [campo.decode(errors="surrogateescape") for campo in argv[:-1]]
            destino = destino_quick(args[1:])
            if destino is None or destino.scheme not in {"http", "https"}:
                fallo("Hay un cloudflared con destino opaco. Usa un equipo sin ese túnel.")
            if destino.port in {int(api), int(web)}:
                fallo("Un cloudflared apunta a un puerto de la demo reservada.")
            if destino.hostname not in {"localhost", "127.0.0.1", "::1"} or not destino.port:
                fallo("Hay un cloudflared cuyo origen local no se puede verificar.")
            casa = entorno(proceso.name).get("HOME")
            if not casa or not Path(casa).is_absolute():
                fallo("No se pudo descartar configuración adicional de cloudflared.")
            rutas = [Path(casa) / sub for sub in (".cloudflared", ".cloudflare-warp", "cloudflare-warp")]
            rutas += [Path("/etc/cloudflared"), Path("/usr/local/etc/cloudflared")]
            if any((ruta / nombre).exists() for ruta in rutas for nombre in ("config.yml", "config.yaml")):
                fallo("Hay configuración adicional de cloudflared sin verificar.")
        except (FileNotFoundError, ProcessLookupError):
            continue
        except (OSError, ValueError):
            fallo("No se pudo verificar un proceso cloudflared local.")


if {api, web} & {"8790", "4180"} or api == web:
    fallo("Los entornos comparten puerto.")

api_real, web_real = escucha(api), escucha(web)
if modo == "--previa":
    if api_real or web_real:
        fallo(f"Los puertos reservados {api} y {web} deben estar libres.")
else:
    api_prevista = [(f"127.0.0.1:{api}", [api_pid])]
    web_prevista = [(f"127.0.0.1:{web}", [web_pid])]
    if hotspot_pid:
        hotspot_ip, _ = red.split("/")
        web_prevista.append((f"{hotspot_ip}:{web}", [hotspot_pid]))
    if api_real != api_prevista or sorted(web_real) != sorted(web_prevista):
        fallo("Las escuchas reservadas deben pertenecer a sus procesos y limitarse a loopback y al hotspot.")
    env_api = entorno(api_pid)
    if env_api.get("DATABASE_PATH") != base or env_api.get("EVIDENCIAS_DIR") != evidencias:
        fallo("La API reservada no usa sus propios datos.")
    for pid in filter(None, (web_pid, hotspot_pid)):
        if entorno(pid).get("API_PORT") != api:
            fallo("La web reservada no usa su propia API.")
    if hotspot_pid and entorno(hotspot_pid).get("PILAS_DEMO_RED") != red:
        fallo("Cambió la subred del hotspot. Reinicia la reservada.")

comprobar_tuneles()
comprobar_publica()
PY

if [[ $modo == activa ]]; then
  curl --noproxy '*' -fsS --max-time 1 "$web_url/api/salud" >/dev/null ||
    fallar 'La API reservada no responde a través de su web local.'
  if [[ -n $hotspot_ip ]]; then
    curl --noproxy '*' -fsS --max-time 1 --cacert "$raiz/caroot/rootCA.pem" \
      "https://$hotspot_ip:$web_puerto/api/salud" >/dev/null ||
      fallar 'La web HTTPS no responde con la CA reservada.'
  fi
fi
printf 'Comprobación de separación correcta.\n'
