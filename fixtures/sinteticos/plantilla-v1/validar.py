"""Comprueba los tres libros escritos en disco contra la plantilla v1."""

import argparse
from collections import Counter
from datetime import date, datetime, time, timedelta
from itertools import combinations
from pathlib import Path

from openpyxl import load_workbook

CABECERAS = {
    "zonas": "codigo nombre tipo orden_lineal estacion_padre adyacentes".split(),
    "actividades": (
        "codigo empresa sistema descripcion periodicidad_texto periodicidad_dias "
        "perfiles duracion_min turno riesgo requisitos_seguridad criterio_aceptacion "
        "fuente_documento fuente_pagina"
    ).split(),
    "checklist": "codigo_actividad orden item tipo_respuesta unidad rango_aceptable critico".split(),
    "intervenciones": (
        "numero_orden numero_iot empresa sistema responsable cuadrilla tipo codigo_actividad "
        "fecha_inicio hora_inicio fecha_fin hora_fin zona via zonas_estacion categoria_riesgo "
        "requiere_corte_traccion requiere_energia descripcion fuente_documento fuente_pagina confianza"
    ).split(),
}
BASE = "ventana-segura-sintetico.xlsx"
ERRORES = "ventana-segura-sintetico-errores.xlsx"
CORREGIDA = "ventana-segura-fila-corregida.xlsx"
MARCA = "Datos inventados"
EMPRESAS_V1 = {"CAF", "Alstom", "Siemens", "CFMQ", "EOMMT"}
EMPRESAS_FICTICIAS = {"Empresa Energía", "Empresa Vía", "Empresa Señales", "Empresa Trenes", "Empresa Operador"}
VOCABULARIOS = {
    "tipo": {"mantenimiento", "inspeccion", "prueba"},
    "via": {"1", "2", "ambas"},
    "categoria_riesgo": {"alta", "media", "baja"},
    "requiere_corte_traccion": {"si", "no"},
    "requiere_energia": {"si", "no"},
    "confianza": {"alta", "media", "baja"},
}
CIERRE, APERTURA = time(22), time(5)
CLASE_EMERGENCIA = {"Bombas pluviales A": "bombeo", "Bombas pluviales B": "bombeo"}
AVISOS_BASE = {
    (6, "hora_fin", "horario de servicio"),
    (38, "hora_inicio/hora_fin", "hora no consta"),
    (39, "confianza", "confianza baja"),
    (40, "requiere_corte_traccion", "corte de tracción no consta"),
}
AVISOS_EXTRA = {
    (54, "descripcion", "obligatoria vacía"),
    (55, "zona", "zona inexistente"),
    (56, "fecha_inicio", "fecha inválida"),
    (57, "hora_fin", "fin antes que inicio"),
    (58, "codigo_actividad", "código de actividad inexistente"),
    (59, "numero_orden/numero_iot", "id duplicado"),
    (60, "via", "valor fuera de vocabulario"),
    (1, "nota_demo", "columna desconocida"),
}


def comprobar(condicion, mensaje):
    if not condicion:
        raise ValueError(mensaje)


def leer(ruta, hojas, columna_extra=False):
    libro = load_workbook(ruta)
    try:
        comprobar(libro.sheetnames == hojas, f"{ruta.name}: hojas {libro.sheetnames}")
        tablas = {}
        for nombre in hojas:
            hoja = libro[nombre]
            comprobar(hoja.oddHeader.center.text == MARCA, f"{ruta.name}/{nombre}: falta marca")
            comentario = hoja["A1"].comment
            comprobar(comentario is not None and comentario.text == MARCA, f"{ruta.name}/{nombre}: falta nota")
            filas = list(hoja.values)
            cabecera = CABECERAS[nombre]
            if nombre == "intervenciones" and columna_extra:
                cabecera = [*cabecera, "nota_demo"]
            comprobar(list(filas[0]) == cabecera, f"{ruta.name}/{nombre}: encabezados incorrectos")
            comprobar(
                all(celda.data_type != "f" for fila in hoja.iter_rows() for celda in fila),
                f"{ruta.name}/{nombre}: fórmula inesperada",
            )
            tablas[nombre] = [dict(zip(cabecera, fila, strict=True)) for fila in filas[1:]]
        return tablas
    finally:
        libro.close()


def indexar(filas, campo, hoja):
    indice = {}
    for fila in filas:
        clave = fila[campo]
        comprobar(isinstance(clave, str) and clave.strip() and clave not in indice, f"{hoja}: clave {clave}")
        indice[clave] = fila
    return indice


def catalogos(tablas):
    zonas = indexar(tablas["zonas"], "codigo", "zonas")
    actividades = indexar(tablas["actividades"], "codigo", "actividades")
    cantidades = Counter(zona["tipo"] for zona in zonas.values())
    comprobar(cantidades == {"estacion": 12, "interestacion": 11, "pozo": 6, "patio": 1}, "Tipos de zona")
    comprobar(
        sorted(zona["orden_lineal"] for zona in zonas.values()) == list(range(1, 31)),
        "orden_lineal debe ser consecutivo y único",
    )
    for codigo, zona in zonas.items():
        comprobar(zona["nombre"], f"Nombre ausente en {codigo}")
        padre = zona["estacion_padre"]
        if zona["tipo"] == "pozo" or padre:
            comprobar(padre in zonas and zonas[padre]["tipo"] == "estacion", f"Estación padre de {codigo}")
        for adyacente in vecinos(zona):
            comprobar(
                adyacente != codigo and adyacente in zonas and codigo in vecinos(zonas[adyacente]),
                f"Adyacencia explícita de {codigo} a {adyacente}",
            )
    comprobar(len(actividades) == 8, "Se esperaban ocho actividades")
    for codigo, actividad in actividades.items():
        comprobar(actividad["empresa"] in EMPRESAS_FICTICIAS, f"Empresa de {codigo}")
        comprobar(actividad["turno"] in {"diurno", "nocturno", None}, f"Turno de {codigo}")
        comprobar(actividad["sistema"] and actividad["descripcion"], f"Campos obligatorios de {codigo}")
        for campo in ("periodicidad_dias", "duracion_min", "fuente_pagina"):
            valor = actividad[campo]
            comprobar(type(valor) is int and valor > 0, f"{campo} de {codigo}")
    checklist = tablas["checklist"]
    tipos = {"si_no", "medida", "texto"}
    comprobar({fila["tipo_respuesta"] for fila in checklist} == tipos, "Tipos de respuesta")
    comprobar(sum(fila["critico"] == "si" for fila in checklist) == 3, "Se esperaban tres ítems críticos")
    ordenes = set()
    for fila in checklist:
        codigo, orden = fila["codigo_actividad"], fila["orden"]
        comprobar(codigo in actividades and fila["item"], f"Ítem sin actividad o texto: {fila}")
        comprobar(type(orden) is int and orden > 0 and (codigo, orden) not in ordenes, f"Orden de {codigo}")
        comprobar(fila["critico"] in {"si", "no"}, f"Criticidad de {codigo}/{orden}")
        if fila["tipo_respuesta"] == "medida":
            comprobar(fila["unidad"] and fila["rango_aceptable"], f"Unidad y rango de {codigo}/{orden}")
        ordenes.add((codigo, orden))
    comprobar({codigo for codigo, _ in ordenes} == actividades.keys(), "Actividades sin checklist")
    return zonas, actividades


def vecinos(zona):
    return zona["adyacentes"].split(";") if zona["adyacentes"] else []


def fecha_iso(valor):
    fecha = date.fromisoformat(valor)
    if fecha.isoformat() != valor:
        raise ValueError(valor)
    return fecha


def hora_iso(valor):
    hora = time.fromisoformat(valor)
    if hora.isoformat(timespec="minutes") != valor:
        raise ValueError(valor)
    return hora


def noche(fila):
    fecha = fecha_iso(fila["fecha_inicio"])
    if fila["hora_inicio"] and hora_iso(fila["hora_inicio"]) < APERTURA:
        return fecha - timedelta(days=1)
    return fecha


def intervalo(fila):
    if not fila["hora_inicio"] or not fila["hora_fin"]:
        dia = noche(fila)
        return datetime.combine(dia, CIERRE), datetime.combine(dia + timedelta(days=1), APERTURA)
    inicio = fecha_iso(fila["fecha_inicio"])
    fin = fecha_iso(fila["fecha_fin"]) if fila["fecha_fin"] else inicio
    return (
        datetime.combine(inicio, hora_iso(fila["hora_inicio"])),
        datetime.combine(fin, hora_iso(fila["hora_fin"])),
    )


def diagnosticar(filas, zonas, actividades, empresas, columna_extra=False):
    avisos = {(1, "nota_demo", "columna desconocida")} if columna_extra else set()
    vistos = set()
    for numero, fila in enumerate(filas, start=2):
        identidades = {fila["numero_orden"], fila["numero_iot"]} - {None}
        requeridos = ["empresa", "tipo", "descripcion", "zona", "fecha_inicio"]
        for campo in requeridos:
            if not fila[campo]:
                avisos.add((numero, campo, "obligatoria vacía"))
        if not identidades:
            avisos.add((numero, "numero_orden/numero_iot", "obligatoria vacía"))
        if identidades & vistos:
            avisos.add((numero, "numero_orden/numero_iot", "id duplicado"))
        vistos.update(identidades)
        if fila["zona"] and fila["zona"] not in zonas:
            avisos.add((numero, "zona", "zona inexistente"))
        if fila["codigo_actividad"] and fila["codigo_actividad"] not in actividades:
            avisos.add((numero, "codigo_actividad", "código de actividad inexistente"))
        for campo, valores in {**VOCABULARIOS, "empresa": empresas}.items():
            if fila[campo] and fila[campo] not in valores:
                avisos.add((numero, campo, "valor fuera de vocabulario"))
        fechas_validas = True
        for campo in ("fecha_inicio", "fecha_fin"):
            if fila[campo]:
                try:
                    fecha_iso(fila[campo])
                except (TypeError, ValueError):
                    avisos.add((numero, campo, "fecha inválida"))
                    fechas_validas = False
        horas_validas = True
        for campo in ("hora_inicio", "hora_fin"):
            if fila[campo]:
                try:
                    hora = hora_iso(fila[campo])
                except (TypeError, ValueError):
                    avisos.add((numero, campo, "valor fuera de vocabulario"))
                    horas_validas = False
                    continue
                if APERTURA <= hora < CIERRE:
                    avisos.add((numero, campo, "horario de servicio"))
        if not fila["hora_inicio"] or not fila["hora_fin"]:
            avisos.add((numero, "hora_inicio/hora_fin", "hora no consta"))
        if fechas_validas and horas_validas and fila["fecha_inicio"]:
            inicio, fin = intervalo(fila)
            if fin < inicio:
                avisos.add((numero, "hora_fin", "fin antes que inicio"))
        if zonas.get(fila["zona"], {}).get("tipo") == "interestacion" and not fila["requiere_corte_traccion"]:
            avisos.add((numero, "requiere_corte_traccion", "corte de tracción no consta"))
        if fila["confianza"] == "baja":
            avisos.add((numero, "confianza", "confianza baja"))
    return avisos


def comparar_avisos(reales, esperados, nombre):
    comprobar(reales == esperados, f"{nombre}: faltan {sorted(esperados - reales)}, sobran {sorted(reales - esperados)}")


def casos_programacion(filas, zonas):
    ventanas = [(fila, *intervalo(fila)) for fila in filas]
    misma_zona, adyacente, traccion, emergencia = set(), set(), set(), set()
    for (a, inicio_a, fin_a), (b, inicio_b, fin_b) in combinations(ventanas, 2):
        if not (inicio_a < fin_b and inicio_b < fin_a):
            continue
        par = tuple(sorted((a["numero_iot"], b["numero_iot"])))
        zona_a, zona_b = zonas[a["zona"]], zonas[b["zona"]]
        clase = CLASE_EMERGENCIA.get(a["sistema"])
        if clase and clase == CLASE_EMERGENCIA.get(b["sistema"]) and a["zona"] == b["zona"]:
            emergencia.add(par)
        if a["via"] != b["via"] and "ambas" not in (a["via"], b["via"]):
            continue
        misma = a["zona"] == b["zona"]
        if zona_a["adyacentes"] or zona_b["adyacentes"]:
            vecina = b["zona"] in vecinos(zona_a) or a["zona"] in vecinos(zona_b)
        else:
            vecina = abs(zona_a["orden_lineal"] - zona_b["orden_lineal"]) == 1
        if misma:
            misma_zona.add(par)
        elif vecina:
            adyacente.add(par)
        if (misma or vecina) and any(
            corte["requiere_corte_traccion"] == "si" and energia["requiere_energia"] == "si"
            for corte, energia in ((a, b), (b, a))
        ):
            traccion.add(par)
    invasiones = {
        fila["numero_iot"]
        for fila, _, fin in ventanas
        if fin > datetime.combine(noche(fila) + timedelta(days=1), APERTURA)
    }
    esperados = [
        (misma_zona, {(1, 2), (3, 4), (13, 14)}, "R01 misma zona"),
        (adyacente, {(21, 22), (29, 30)}, "R01 zona adyacente"),
        (traccion, {(1, 2)}, "R02"),
        (emergencia, {(3, 4)}, "R03"),
    ]
    for pares, ids, regla in esperados:
        comprobar(pares == {(f"IOT-S-{a:03}", f"IOT-S-{b:03}") for a, b in ids}, f"{regla}: {sorted(pares)}")
    comprobar(invasiones == {"IOT-S-005"}, f"R04: {invasiones}")


def validar(directorio):
    hojas = list(CABECERAS)
    base = leer(directorio / BASE, hojas)
    errores = leer(directorio / ERRORES, hojas, columna_extra=True)
    corregida = leer(directorio / CORREGIDA, ["intervenciones"])["intervenciones"]
    zonas, actividades = catalogos(base)
    filas = base["intervenciones"]
    noches = Counter(noche(fila) for fila in filas)
    comprobar(
        [noches[date(2026, 12, dia)] for dia in range(10, 17)] == [12, 8, 8, 8, 8, 8, 8]
        and len(filas) == 60,
        f"Distribución de las noches: {noches}",
    )
    comprobar({fila["empresa"] for fila in filas} == EMPRESAS_FICTICIAS, "Cinco empresas ficticias")
    comprobar({fila["codigo_actividad"] for fila in filas} - {None} == actividades.keys(), "Uso de las ocho actividades")
    for fila in filas:
        comprobar(MARCA in fila["fuente_documento"], f"Fuente sintética de {fila['numero_iot']}")
        codigo = fila["codigo_actividad"]
        if codigo:
            comprobar(
                all(fila[campo] == actividades[codigo][campo] for campo in ("empresa", "sistema")),
                f"Actividad incompatible con {fila['numero_iot']}",
            )
    comparar_avisos(diagnosticar(filas, zonas, actividades, EMPRESAS_FICTICIAS), AVISOS_BASE, BASE)
    avisos_empresa = {(numero, "empresa", "valor fuera de vocabulario") for numero in range(2, 62)}
    comparar_avisos(
        diagnosticar(filas, zonas, actividades, EMPRESAS_V1), AVISOS_BASE | avisos_empresa, "Vocabulario v1"
    )
    casos_programacion(filas, zonas)

    for hoja in ("zonas", "actividades", "checklist"):
        comprobar(errores[hoja] == base[hoja], f"La copia de errores alteró {hoja}")
    filas_erroneas = errores["intervenciones"]
    comprobar(len(filas_erroneas) == len(filas), "La copia de errores perdió filas")
    cambios = {
        (numero, campo)
        for numero, (original, modificada) in enumerate(zip(filas, filas_erroneas, strict=True), start=2)
        for campo, valor in modificada.items()
        if valor != original.get(campo)
    }
    esperados = {(n, c) for n, c, _ in AVISOS_EXTRA if n != 1 and n != 59}
    esperados.update({(59, "numero_orden"), (59, "numero_iot"), (61, "nota_demo")})
    comprobar(cambios == esperados, f"Ediciones de la copia de errores: {sorted(cambios)}")
    comparar_avisos(
        diagnosticar(filas_erroneas, zonas, actividades, EMPRESAS_FICTICIAS, columna_extra=True),
        AVISOS_BASE | AVISOS_EXTRA,
        ERRORES,
    )
    comprobar(corregida == [filas[55]], "Se esperaba únicamente la fila 57 (IOT-S-056) reparada")
    comparar_avisos(diagnosticar(corregida, zonas, actividades, EMPRESAS_FICTICIAS), set(), CORREGIDA)

    print("BASE OK · 4 hojas, 30 zonas, 8 actividades, 3 ítems críticos, 60 intervenciones, 7 noches y 5 empresas.")
    print("REGLAS OK · R01: 3 pares en misma zona y 2 adyacentes; R02: 1 par; R03: 1 par; R04: 1 invasión.")
    print("AVISOS OK · 4 advertencias base y 8 casos adicionales; cubiertas las 12 categorías de v1.")
    print("VOCABULARIO OK · v1 estricto advierte las 60 empresas ficticias; perfil sintético valida los 5 alias.")
    print("CORREGIDA OK · 1 fila (IOT-S-056), idéntica a la fila válida del libro base.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directorio", nargs="?", type=Path, default=Path(__file__).resolve().parent)
    args = parser.parse_args()
    try:
        validar(args.directorio)
    except (OSError, ValueError) as error:
        parser.exit(1, f"Validación fallida: {error}\n")
