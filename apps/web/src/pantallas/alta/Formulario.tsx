import { useRef, useState, type ChangeEvent, type FormEvent, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { useLocation, useNavigate } from 'react-router';
import { CaretDownIcon } from '@phosphor-icons/react/CaretDown';
import { WarningIcon } from '@phosphor-icons/react/Warning';
import { WarningOctagonIcon } from '@phosphor-icons/react/WarningOctagon';
import { Field, FieldLabel } from '@ui-sdk/react/field';
import { Input } from '@ui-sdk/react/input';
import { Textarea } from '@ui-sdk/react/textarea';
import type { AvisoImportacion } from '@compufest/dominio/importacion/protocolo';
import { esFecha, esHora, nocheActual, sumarDias } from '../../../../../packages/dominio/src/conflictos/tiempo';
import { Boton, Tarjeta } from '../../ui';
import { guardarPlan, nocheDelPlan, type obtenerCatalogo } from './cliente';
import { claveCatalogo } from '../../../../../packages/dominio/src/importacion/catalogo-actividades';
import { CampoFecha, CampoHora } from '../cumplimiento/CamposFechaHora';
import { validarAlta } from './validacion';

type Atributos = {
  id: string;
  name: string;
  required: boolean;
  'aria-invalid'?: true;
  'aria-describedby'?: string;
};

type Ventana = {
  fecha_inicio: string | null;
  fecha_fin: string | null;
  hora_inicio: string;
  hora_fin: string;
};

function fechasCiviles(noche: string, ventana: Ventana) {
  const { hora_inicio: inicio, hora_fin: fin } = ventana;
  const fechaInicio = ventana.fecha_inicio ?? (esHora(inicio) && inicio < '12:00' ? sumarDias(noche, 1) : noche);
  const cruzaMedianoche = esHora(inicio)
    ? esHora(fin) && fin < inicio
    : ventana.fecha_inicio === null && esHora(fin) && fin < '12:00';
  const fechaFin = ventana.fecha_fin ?? (esFecha(fechaInicio) && cruzaMedianoche ? sumarDias(fechaInicio, 1) : fechaInicio);
  return { fecha_inicio: fechaInicio, fecha_fin: fechaFin };
}

const formatoNoche = new Intl.DateTimeFormat('es-EC', { weekday: 'short', day: 'numeric', timeZone: 'UTC' });

function Campo({ nombre, etiqueta, avisos, opcional = false, ayuda, segmentado = false, children }: {
  nombre: string;
  etiqueta: string;
  avisos: readonly AvisoImportacion[];
  opcional?: boolean;
  ayuda?: string;
  segmentado?: boolean;
  children: (atributos: Atributos) => ReactNode;
}) {
  const id = `alta-${nombre}`;
  const propios = avisos.filter(({ columna }) => columna === nombre);
  const invalido = propios.some(({ gravedad }) => gravedad === 'error');
  const Contenedor = segmentado ? Field : 'div';
  return (
    <Contenedor className="alta-campo">
      {segmentado ? <FieldLabel>{etiqueta}</FieldLabel> : <label htmlFor={id}>{etiqueta}</label>}
      {children({
        id, name: nombre, required: !opcional, 'aria-invalid': invalido || undefined,
        'aria-describedby': propios.length || ayuda ? `${id}-detalle` : undefined,
      })}
      {propios.length || ayuda ? (
        <div id={`${id}-detalle`} className="alta-detalle">
          {ayuda && !invalido && <p>{ayuda}</p>}
          {propios.map(({ codigo, mensaje, sugerencia, gravedad }) => {
            const Icono = gravedad === 'error' ? WarningOctagonIcon : WarningIcon;
            return (
              <p key={codigo} data-gravedad={gravedad}>
                <Icono className="alta-icono" aria-hidden="true" focusable="false" />
                <strong>{gravedad === 'error' ? 'Error' : 'Advertencia'}</strong>{' '}{mensaje} {sugerencia}
              </p>
            );
          })}
        </div>
      ) : null}
    </Contenedor>
  );
}

export function Formulario({ datos: { alcance, catalogo } }: { datos: Awaited<ReturnType<typeof obtenerCatalogo>> }) {
  const navegar = useNavigate();
  const { state } = useLocation();
  const [id] = useState(() => crypto.randomUUID());
  // La noche de la sala (PILAS_NOCHE_DEMO) manda sobre el reloj, como en el tablero y Cumplimiento. Viaja con el
  // alcance guardado en el dispositivo, así que se conserva al recargar sin conexión (TMP-168 r2).
  const [nocheReloj] = useState(() => nocheActual(new Date()));
  const nocheInicial = esFecha(alcance.nocheDemo) ? alcance.nocheDemo : nocheReloj;
  const [empresa, setEmpresa] = useState('');
  const [avisos, setAvisos] = useState<AvisoImportacion[]>();
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  const [resumen, setResumen] = useState('');
  const [ventana, setVentana] = useState<Ventana>({ fecha_inicio: null, fecha_fin: null, hora_inicio: '', hora_fin: '' });
  const enCurso = useRef(false);
  const revisado = useRef(false);
  const referencia = `MAN-${id.slice(0, 8).toUpperCase()}`;
  const actividades = catalogo.actividades.filter((actividad) => claveCatalogo(actividad.empresa) === claveCatalogo(empresa));
  const campo = { avisos: avisos ?? [] };
  const fechas = fechasCiviles(nocheInicial, ventana);
  const noche = esFecha(fechas.fecha_inicio) ? nocheDelPlan({
    fecha: fechas.fecha_inicio, hora: esHora(ventana.hora_inicio) ? ventana.hora_inicio : undefined,
  }) : undefined;

  function cambiarVentana(nombre: keyof Ventana, valor: string | null) {
    setVentana((anterior) => ({ ...anterior, [nombre]: valor ?? '' }));
    setResumen('');
  }

  function alCambiar(evento: ChangeEvent<HTMLFormElement>) {
    if (!evento.target.name) return;
    if (revisado.current) setAvisos(validarAlta(evento.currentTarget, referencia, fechas).avisos);
    setResumen('');
  }

  async function guardar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (enCurso.current) return;
    revisado.current = true;
    const formulario = evento.currentTarget;
    const validacion = validarAlta(formulario, referencia, fechas);
    setError('');
    if (!validacion.plan) {
      flushSync(() => setAvisos(validacion.avisos));
      const cantidad = formulario.querySelectorAll('.alta-campo:has([aria-invalid="true"])').length;
      setResumen(cantidad === 1 ? 'Revisa un campo.' : cantidad > 1 ? `Revisa ${cantidad} campos.` : '');
      const primero = formulario.querySelector<HTMLElement>('[aria-invalid="true"]');
      if (primero) (primero.querySelector<HTMLElement>('[role="spinbutton"]') ?? primero).focus();
      else setError('Revisa los datos del trabajo antes de guardar.');
      return;
    }
    enCurso.current = true;
    setGuardando(true);
    try {
      await guardarPlan(alcance, id, validacion.plan);
      navegar(`/trabajo/nuevo?pendiente=${id}`, { replace: true, state });
    } catch {
      setError('No se pudo guardar en este dispositivo. Vuelve a intentarlo.');
    } finally {
      enCurso.current = false;
      setGuardando(false);
    }
  }

  return (
    <Tarjeta como="div" className="alta-tarjeta">
      <form aria-labelledby="alta-titulo" className="alta-formulario" noValidate onSubmit={guardar}
        onBlur={(evento) => {
          const actuales = validarAlta(evento.currentTarget, referencia, fechas).avisos;
          setAvisos(revisado.current ? actuales : actuales.filter(({ gravedad }) => gravedad === 'advertencia'));
        }}
        onChange={alCambiar}>
        <p className={resumen ? 'alta-detalle' : 'visualmente-oculto'} role="alert">{resumen}</p>
        <div className="alta-rejilla">
          <Campo {...campo} nombre="empresa" etiqueta="Empresa">
            {(atributos) => <Input {...atributos} maxLength={128} list="alta-empresas" value={empresa}
              onChange={(evento) => setEmpresa(evento.currentTarget.value)} />}
          </Campo>
          <datalist id="alta-empresas">
            {[...new Set(catalogo.actividades.map(({ empresa }) => empresa))].map((empresa) => <option key={empresa} value={empresa} />)}
          </datalist>
          <Campo {...campo} nombre="sistema" etiqueta="Sistema">
            {(atributos) => <Input {...atributos} maxLength={2000} list="alta-sistemas" />}
          </Campo>
          <datalist id="alta-sistemas">
            {[...new Set(actividades.flatMap(({ sistema }) => sistema ? [sistema] : []))].map((sistema) => <option key={sistema} value={sistema} />)}
          </datalist>
          <Campo {...campo} nombre="zona" etiqueta="Zona o estación">
            {(atributos) => (
              <select {...atributos} defaultValue="">
                <option value="">Selecciona una zona</option>
                {catalogo.zonas.map(({ codigo, nombre }) => <option key={codigo} value={codigo}>{nombre} · {codigo}</option>)}
              </select>
            )}
          </Campo>
          <Campo {...campo} nombre="via" etiqueta="Vía">
            {(atributos) => (
              <select {...atributos} defaultValue="">
                <option value="">Selecciona una vía</option>
                <option value="1">Vía 1</option>
                <option value="2">Vía 2</option>
                <option value="ambas">Ambas vías</option>
              </select>
            )}
          </Campo>
        </div>
        <fieldset className="alta-ventana">
          <legend>Ventana de trabajo</legend>
          <p className="alta-noche" role="status">
            {noche ? `Noche del ${formatoNoche.format(new Date(noche))} al ${formatoNoche.format(new Date(sumarDias(noche, 1)))}` : ''}
          </p>
          <p className="alta-detalle">Hora de Ecuador continental, en formato de 24 horas. Las fechas se ajustan con las horas hasta que las edites. Deja la hora vacía si no consta.</p>
          <div className="alta-rejilla">
            <Campo {...campo} nombre="fecha_inicio" segmentado etiqueta="Fecha de inicio">
              {(atributos) => <CampoFecha {...atributos} value={fechas.fecha_inicio || null} onValueChange={(valor) => cambiarVentana('fecha_inicio', valor)} />}
            </Campo>
            <Campo {...campo} nombre="hora_inicio" segmentado etiqueta="Hora de inicio" opcional ayuda={ventana.hora_inicio ? undefined : 'Hora no consta.'}>
              {(atributos) => <CampoHora {...atributos} value={ventana.hora_inicio || null} onValueChange={(valor) => cambiarVentana('hora_inicio', valor)} />}
            </Campo>
            <Campo {...campo} nombre="fecha_fin" segmentado etiqueta="Fecha de fin">
              {(atributos) => <CampoFecha {...atributos} value={fechas.fecha_fin || null} onValueChange={(valor) => cambiarVentana('fecha_fin', valor)} />}
            </Campo>
            <Campo {...campo} nombre="hora_fin" segmentado etiqueta="Hora de fin" opcional ayuda={ventana.hora_fin ? undefined : 'Hora no consta.'}>
              {(atributos) => <CampoHora {...atributos} value={ventana.hora_fin || null} onValueChange={(valor) => cambiarVentana('hora_fin', valor)} />}
            </Campo>
          </div>
        </fieldset>

        <Campo {...campo} nombre="descripcion" etiqueta="Actividad del plan">
          {(atributos) => <Textarea {...atributos} rows={2} maxLength={2000} />}
        </Campo>
        {actividades.length > 0 && (
          <Campo {...campo} nombre="codigo_actividad" etiqueta="Actividad del catálogo (opcional)" opcional
            ayuda="Vincula su lista de chequeo al trabajo.">
            {(atributos) => (
              <select key={claveCatalogo(empresa)} {...atributos} defaultValue="">
                <option value="">Sin actividad vinculada</option>
                {actividades.map(({ codigo, descripcion }) => <option key={codigo} value={codigo}>{codigo}{descripcion ? ` · ${descripcion}` : ''}</option>)}
              </select>
            )}
          </Campo>
        )}
        <div className="alta-rejilla">
          <Campo {...campo} nombre="categoria_riesgo" etiqueta="Riesgo del plan" ayuda="El tablero calcula la prioridad con el riesgo y los cruces.">
            {(atributos) => (
              <select {...atributos} defaultValue="">
                <option value="">Selecciona un nivel de riesgo</option>
                <option value="alta">Alta</option>
                <option value="media">Media</option>
                <option value="baja">Baja</option>
              </select>
            )}
          </Campo>
          <Campo {...campo} nombre="responsable" etiqueta="Responsable">
            {(atributos) => <Input {...atributos} maxLength={2000} />}
          </Campo>
        </div>

        <details className="alta-traccion">
          <summary><CaretDownIcon className="alta-icono" aria-hidden="true" focusable="false" /> Tracción y energía (opcional)</summary>
          <div className="alta-rejilla">
            <Campo {...campo} nombre="requiere_corte_traccion" etiqueta="¿Requiere corte de tracción?" opcional>
              {(atributos) => <SiNo {...atributos} />}
            </Campo>
            <Campo {...campo} nombre="requiere_energia" etiqueta="¿Requiere energía?" opcional>
              {(atributos) => <SiNo {...atributos} />}
            </Campo>
          </div>
        </details>
        {error && <p className="alta-detalle" data-gravedad="error" role="alert">{error}</p>}
        <div className="alta-acciones">
          <Boton variante="principal" tamano="lg" cargando={guardando} type="submit">Guardar trabajo</Boton>
        </div>
      </form>
    </Tarjeta>
  );
}

function SiNo(atributos: Atributos) {
  return (
    <select {...atributos} defaultValue="">
      <option value="">No consta</option>
      <option value="si">Sí</option>
      <option value="no">No</option>
    </select>
  );
}
