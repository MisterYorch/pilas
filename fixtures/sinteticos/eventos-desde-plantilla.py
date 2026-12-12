"""Convierte el libro base sintético (plantilla-v1/generar.py, TMP-30) en eventos de planificación.

Escribe `intervenciones.json` (los dos eventos heredados del esqueleto primero, porque otros cortes
leen `eventos[0]`, y después las 60 intervenciones del libro base) y `zonas.json` (las 30 zonas).
Todo son datos inventados. Uso: python -I -B fixtures/sinteticos/eventos-desde-plantilla.py (sin bytecode en el repo)
"""

import json
import sys
from pathlib import Path

AQUI = Path(__file__).resolve().parent
sys.path.insert(0, str(AQUI / "plantilla-v1"))
import generar  # noqa: E402

HEREDADOS = [
    {"id": "evt-IOT-S-001", "tipo": "intervencion-programada", "creadoEn": "2026-12-09T22:00:00.000Z", "payload": {"numeroIot": "IOT-S-001", "empresa": "Empresa Energía", "tipo": "mantenimiento", "inicio": {"fecha": "2026-12-09", "hora": "22:00"}, "fin": {"fecha": "2026-12-09", "hora": "23:30"}, "zona": {"codigo": "INT-A-B", "nombre": "Interestación A-B", "tipo": "interestacion", "ordenLineal": 2}, "requiereEnergia": True, "descripcion": "Inspección de alimentación auxiliar sintética", "confianza": "alta"}},
    {"id": "evt-IOT-S-002", "tipo": "intervencion-programada", "creadoEn": "2026-12-09T22:00:00.000Z", "payload": {"numeroIot": "IOT-S-002", "empresa": "Empresa Vía", "tipo": "mantenimiento", "inicio": {"fecha": "2026-12-09", "hora": "22:15"}, "fin": {"fecha": "2026-12-09", "hora": "23:00"}, "zona": {"codigo": "INT-A-B", "nombre": "Interestación A-B", "tipo": "interestacion", "ordenLineal": 2}, "requiereCorteTraccion": True, "descripcion": "Ajuste de fijaciones sintético", "confianza": "alta"}},
]


def zona(fila):
    codigo, nombre, tipo, orden, padre, adyacente = fila
    salida = {"codigo": codigo, "nombre": nombre, "tipo": tipo, "ordenLineal": orden}
    if padre:
        salida["estacionPadre"] = padre
    if adyacente:
        salida["adyacentes"] = [adyacente]
    return salida


def si_no(valor):
    return {"si": True, "no": False}.get(valor)


def evento(fila, zonas):
    plan = {
        "numeroOrden": fila["numero_orden"], "numeroIot": fila["numero_iot"], "empresa": fila["empresa"],
        "sistema": fila["sistema"], "responsable": fila["responsable"],
        "cuadrilla": [miembro for miembro in (fila["cuadrilla"] or "").split(";") if miembro], "tipo": fila["tipo"],
    }
    if fila["codigo_actividad"]:
        plan["codigoActividad"] = fila["codigo_actividad"]
    plan["inicio"] = {"fecha": fila["fecha_inicio"], **({"hora": fila["hora_inicio"]} if fila["hora_inicio"] else {})}
    fin = {**({"fecha": fila["fecha_fin"]} if fila["fecha_fin"] else {}), **({"hora": fila["hora_fin"]} if fila["hora_fin"] else {})}
    if fin:
        plan["fin"] = fin
    plan["zona"] = zonas[fila["zona"]]
    for origen, destino in (("via", "via"), ("zonas_estacion", "zonasEstacion"), ("categoria_riesgo", "categoriaRiesgo")):
        if fila[origen]:
            plan[destino] = fila[origen]
    plan["requiereCorteTraccion"] = si_no(fila["requiere_corte_traccion"])
    plan["requiereEnergia"] = si_no(fila["requiere_energia"])
    plan["descripcion"] = fila["descripcion"]
    fuente = {**({"documento": fila["fuente_documento"]} if fila["fuente_documento"] else {}), **({"pagina": int(fila["fuente_pagina"])} if fila["fuente_pagina"] else {})}
    if fuente:
        plan["fuente"] = fuente
    if fila["confianza"]:
        plan["confianza"] = fila["confianza"]
    return {"id": f"evt-plan-{fila['numero_iot']}", "tipo": "intervencion-programada", "creadoEn": "2026-12-09T20:00:00.000Z", "payload": plan}


def escribir(ruta, cabecera, clave, elementos):
    lineas = ["{" + ",".join(f"{json.dumps(k)}:{json.dumps(v, ensure_ascii=False)}" for k, v in cabecera.items()) + ",", f'"{clave}":[']
    cuerpo = [json.dumps(elemento, ensure_ascii=False, separators=(",", ":")) for elemento in elementos]
    lineas += [linea + ("," if posicion < len(cuerpo) - 1 else "") for posicion, linea in enumerate(cuerpo)]
    ruta.write_text("\n".join(lineas + ["]}"]) + "\n", encoding="utf-8")


def main():
    zonas = {fila[0]: zona(fila) for fila in generar.hacer_zonas()}
    filas = generar.hacer_intervenciones(generar.hacer_actividades())
    origen = "fixtures/sinteticos/eventos-desde-plantilla.py a partir de plantilla-v1/generar.py (TMP-30)"
    escribir(AQUI / "intervenciones.json", {"sintetico": True, "marca": generar.MARCA, "origen": origen}, "eventos", HEREDADOS + [evento(fila, zonas) for fila in filas])
    escribir(AQUI / "zonas.json", {"sintetico": True, "marca": generar.MARCA, "origen": origen}, "zonas", list(zonas.values()))


if __name__ == "__main__":
    main()
