"""Genera los tres libros de TMP-30 a partir de datos inventados."""

import argparse
from datetime import date, datetime, timedelta
from io import BytesIO
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

from openpyxl import Workbook
from openpyxl.comments import Comment
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter
from openpyxl.writer.excel import ExcelWriter

from validar import BASE, CABECERAS, CORREGIDA, ERRORES, MARCA

ESTACIONES = (
    ("N", "Norte"), ("R", "Río"), ("A", "Álamo"), ("L", "Lago"),
    ("F", "Faro"), ("PR", "Prado"), ("B", "Brisa"), ("RO", "Roble"),
    ("C", "Cauce"), ("NU", "Nube"), ("LM", "Loma"), ("S", "Sur"),
)
POZOS_POR_TRAMO = {0: (1, "N"), 2: (2, "L"), 4: (3, "B"), 6: (4, "RO"), 8: (5, "NU"), 10: (6, "S")}
ADYACENCIAS = {"EST-B": "PZ-03", "PZ-03": "EST-B"}

# Código, empresa, sistema, actividad, periodo en días, duración en minutos.
PLANES = (
    ("BOM-A", "Vía", "Bombas pluviales A", "Prueba de bombeo A", 14, 40),
    ("BOM-B", "Vía", "Bombas pluviales B", "Prueba de bombeo B", 14, 35),
    ("VIA", "Vía", "Vía", "Inspección de fijaciones", 7, 35),
    ("ENE", "Energía", "Tracción", "Inspección de equipo de tracción", 14, 45),
    ("SEN", "Señales", "Señalización", "Prueba de indicación de señal", 14, 40),
    ("TRE", "Trenes", "Trenes", "Inspección de puertas", 7, 35),
    ("OPE", "Operador", "Estación", "Recorrido de inspección de estación", 7, 35),
    ("ILU", "Energía", "Iluminación", "Inspección de luminarias auxiliares", 30, 35),
)

# Código de actividad, texto, tipo de respuesta, unidad, rango, criticidad.
ITEMS = (
    ("BOM-A", "Registrar el nivel en la escala del simulador", "medida", "cm", "30-50", "si"),
    ("BOM-A", "Registrar el resultado de la prueba", "texto", None, None, "no"),
    ("BOM-A", "Confirmar que se recibió la indicación de prueba", "si_no", None, None, "no"),
    ("BOM-B", "Confirmar que la indicación de prueba corresponde a la bomba B", "si_no", None, None, "si"),
    ("BOM-B", "Registrar observaciones de la prueba", "texto", None, None, "no"),
    ("VIA", "Indicar si hay piezas sueltas en la muestra", "si_no", None, None, "no"),
    ("VIA", "Registrar la referencia de la muestra", "texto", None, None, "no"),
    ("ENE", "Registrar el estado indicado en el simulador", "texto", None, None, "no"),
    ("ENE", "Confirmar que se completó la inspección visual", "si_no", None, None, "no"),
    ("SEN", "Confirmar que la indicación coincide con la consigna de prueba", "si_no", None, None, "si"),
    ("SEN", "Anotar el código de la señal de prueba", "texto", None, None, "no"),
    ("TRE", "Confirmar que la indicación de puerta cambia en la prueba", "si_no", None, None, "no"),
    ("TRE", "Anotar el código del equipo de prueba", "texto", None, None, "no"),
    ("OPE", "Confirmar que el recorrido quedó registrado", "si_no", None, None, "no"),
    ("ILU", "Anotar las luminarias observadas", "texto", None, None, "no"),
)

ZONAS_REGULARES = ("EST-N", "EST-A", "EST-F", "EST-B", "EST-C", "EST-LM", "PAT-01")
PLANES_REGULARES = ("VIA", "ENE", "SEN", "TRE", "OPE", "ILU")
FRANJAS_REGULARES = (("22:05", "22:40"), ("02:00", "02:35"))


def hacer_zonas():
    zonas = []

    def agregar(codigo, nombre, tipo, padre=None):
        zonas.append((codigo, nombre, tipo, len(zonas) + 1, padre, ADYACENCIAS.get(codigo)))

    for posicion, (codigo, nombre) in enumerate(ESTACIONES):
        agregar(f"EST-{codigo}", f"Estación {nombre}", "estacion")
        if posicion + 1 < len(ESTACIONES):
            siguiente, _ = ESTACIONES[posicion + 1]
            agregar(f"INT-{codigo}-{siguiente}", f"Interestación {codigo}-{siguiente}", "interestacion")
        if posicion in POZOS_POR_TRAMO:
            numero, padre = POZOS_POR_TRAMO[posicion]
            agregar(f"PZ-{numero:02}", f"Pozo P-{numero:02}", "pozo", f"EST-{padre}")
    agregar("PAT-01", "Patio de Pruebas · Datos inventados", "patio")
    return zonas


def hacer_actividades():
    return {
        codigo: (
            codigo, f"Empresa {empresa}", sistema, descripcion, f"Cada {periodo} días",
            periodo, "Técnico de prueba;Observador de prueba", duracion, "nocturno",
            "media", "Delimitar zona de prueba;Registrar comprobación inicial",
            "Comprobar los ítems del checklist", f"{MARCA} · Procedimiento {codigo}", pagina,
        )
        for pagina, (codigo, empresa, sistema, descripcion, periodo, duracion) in enumerate(PLANES, start=1)
    }


def hacer_checklist():
    ordenes = {}
    filas = []
    for codigo, item, tipo, unidad, rango, critico in ITEMS:
        ordenes[codigo] = ordenes.get(codigo, 0) + 1
        filas.append((codigo, ordenes[codigo], item, tipo, unidad, rango, critico))
    return filas


def hacer_intervenciones(actividades):
    filas = []
    dia = date(2026, 12, 10)

    def agregar(
        actividad, zona, inicio, fin, *, via="1", tipo="inspeccion", riesgo="media",
        corte="no", energia="no", confianza="alta", descripcion=None,
    ):
        codigo, empresa, sistema, tarea, *_, fuente, pagina = actividades[actividad]
        numero = len(filas) + 1
        fecha_inicio = dia + timedelta(days=bool(inicio and inicio < "05:00"))
        fecha_fin = dia + timedelta(days=bool(fin and fin < "22:00"))
        filas.append(dict(zip(CABECERAS["intervenciones"], (
            f"ORD-S-{numero:03}", f"IOT-S-{numero:03}", empresa, sistema,
            f"Responsable {empresa.removeprefix('Empresa ')}", "Técnico de prueba;Observador de prueba",
            tipo, codigo, fecha_inicio.isoformat(), inicio,
            fecha_fin.isoformat() if fin else None, fin, zona, via,
            "Área de prueba" if zona.startswith("EST-") else None,
            riesgo, corte, energia, descripcion or tarea, fuente, pagina, confianza,
        ), strict=True)))

    def completar(total, desplazamiento):
        faltantes = total - len(filas)
        for indice in range(faltantes):
            franja = FRANJAS_REGULARES[indice // 4]
            actividad = PLANES_REGULARES[(indice + desplazamiento) % len(PLANES_REGULARES)]
            zona = ZONAS_REGULARES[(indice + desplazamiento) % len(ZONAS_REGULARES)]
            agregar(actividad, zona, *franja)

    # Noche del 10: casos principales para planificación e inspección.
    agregar("ENE", "INT-N-R", "23:10", "23:55", corte="si", riesgo="alta", tipo="mantenimiento")
    agregar("SEN", "INT-N-R", "23:30", "00:10", energia="si", riesgo="alta", tipo="prueba")
    agregar("BOM-A", "EST-R", "00:30", "01:10", via="ambas", tipo="prueba", riesgo="alta",
            descripcion="Sacar de servicio la bomba de emergencia A durante la prueba")
    agregar("BOM-B", "EST-R", "00:45", "01:20", via="ambas", tipo="prueba", riesgo="alta",
            descripcion="Sacar de servicio la bomba de emergencia B durante la prueba")
    agregar("OPE", "EST-L", "04:35", "05:10", riesgo="alta")
    completar(12, 0)

    dia += timedelta(days=1)
    agregar("VIA", "EST-F", "23:05", "23:45", via="2", tipo="mantenimiento")
    agregar("ILU", "EST-F", "23:30", "23:55", via="2")
    agregar("SEN", "EST-F", "23:55", "00:15", via="2", tipo="prueba")
    completar(20, 1)

    dia += timedelta(days=1)
    agregar("OPE", "EST-F", "23:10", "23:40")
    agregar("VIA", "INT-F-PR", "23:25", "00:00", via="ambas")
    completar(28, 2)

    dia += timedelta(days=1)
    agregar("OPE", "EST-B", "00:10", "00:45")
    agregar("VIA", "PZ-03", "00:30", "01:05", tipo="mantenimiento")
    completar(36, 3)

    dia += timedelta(days=1)
    agregar("VIA", "PZ-06", None, None, riesgo="baja")
    agregar("TRE", "EST-A", "01:15", "01:50", confianza="baja")
    agregar("SEN", "INT-A-L", "23:20", "23:50", corte=None)
    completar(44, 4)

    dia += timedelta(days=1)
    completar(52, 5)

    dia += timedelta(days=1)
    completar(60, 6)
    # La reimportación de IOT-S-056 solo necesita la zona ya cargada.
    filas[55]["codigo_actividad"] = None
    return filas


def hacer_copia_con_errores(base):
    filas = [{**fila, "nota_demo": None} for fila in base]
    filas[52]["descripcion"] = None
    filas[53]["zona"] = "ZONA-S-INEXISTENTE"
    filas[54]["fecha_inicio"] = "2026-02-30"
    filas[55]["hora_fin"] = "02:45"
    filas[56]["codigo_actividad"] = "ACT-S-INEXISTENTE"
    for campo in ("numero_orden", "numero_iot"):
        filas[57][campo] = base[51][campo]
    filas[58]["via"] = "lateral"
    filas[59]["nota_demo"] = "Columna de prueba"
    return filas


def escribir(ruta, tablas, columna_extra=False):
    libro = Workbook()
    libro.remove(libro.active)
    libro.properties.title = f"Ventana Segura · {MARCA}"
    libro.properties.creator = "CompuFest"
    libro.properties.created = libro.properties.modified = datetime(2026, 12, 9)
    for nombre, filas in tablas.items():
        hoja = libro.create_sheet(nombre)
        cabecera = CABECERAS[nombre]
        if nombre == "intervenciones" and columna_extra:
            cabecera = [*cabecera, "nota_demo"]
        hoja.append(cabecera)
        for fila in filas:
            hoja.append(fila if not isinstance(fila, dict) else [fila[campo] for campo in cabecera])
        hoja.oddHeader.center.text = MARCA
        hoja["A1"].comment = Comment(MARCA, "CompuFest")
        hoja.freeze_panes = "A2"
        hoja.auto_filter.ref = hoja.dimensions
        hoja.print_title_rows = "1:1"
        hoja.row_dimensions[1].height = 22
        for celda in hoja[1]:
            celda.fill = PatternFill("solid", fgColor="1B1E20")
            celda.font = Font(bold=True, color="FFFFFF")
            celda.alignment = Alignment(vertical="center")
        for indice, columna in enumerate(hoja.columns, start=1):
            ancho = max(len(str(celda.value)) for celda in columna if celda.value is not None)
            hoja.column_dimensions[get_column_letter(indice)].width = max(13, min(ancho + 3, 70))

    # Se fijan las fechas documentales arriba y las marcas de tiempo ZIP aquí.
    contenido = BytesIO()
    ExcelWriter(libro, ZipFile(contenido, "w", ZIP_DEFLATED)).save()
    with ZipFile(contenido) as original, ZipFile(ruta, "w", ZIP_DEFLATED) as destino:
        for nombre in sorted(original.namelist()):
            destino.writestr(ZipInfo(nombre), original.read(nombre), compress_type=ZIP_DEFLATED)


def generar(directorio):
    actividades = hacer_actividades()
    intervenciones = hacer_intervenciones(actividades)
    catalogos = {
        "zonas": hacer_zonas(),
        "actividades": list(actividades.values()),
        "checklist": hacer_checklist(),
    }
    directorio.mkdir(parents=True, exist_ok=True)
    escribir(directorio / BASE, {**catalogos, "intervenciones": intervenciones})
    escribir(
        directorio / ERRORES, {**catalogos, "intervenciones": hacer_copia_con_errores(intervenciones)},
        columna_extra=True,
    )
    escribir(directorio / CORREGIDA, {"intervenciones": [intervenciones[55]]})
    print(f"Generados los tres libros en {directorio}.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directorio", nargs="?", type=Path, default=Path(__file__).resolve().parent)
    generar(parser.parse_args().directorio)
