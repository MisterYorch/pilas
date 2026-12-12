import { useId, useRef, useState } from 'react';
import { Menu, MenuContent, MenuItem, MenuItemIndicator, MenuRadioGroup, MenuRadioItem, MenuSeparator, MenuTrigger } from '@ui-sdk/react/menu';
import { alternarPausaAnimaciones } from '../marca/pausa-animaciones';
import { IconoChevronAbajo, IconoVisto } from '../ui/iconos';
import { usarRotuloPausaAnimaciones } from './herramientas';
import { roles, useSesionSimulada, type RolSimulado } from './rol-simulado';
import type { SesionV2 } from '../../../../packages/dominio/src/sincronizacion/contrato.js';
import './selector-rol.css';

const nombresCompactos = { supervisor: 'Sup.', mantenedor: 'Mant.', operador: 'Oper.' } satisfies Record<RolSimulado, string>;
const formatoCorto = new Intl.DateTimeFormat('es-EC', { day: '2-digit', month: '2-digit', timeZone: 'UTC' });
const formatoNoche = new Intl.DateTimeFormat('es-EC', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

/** «cambiar» abre la entrada vacía para otra cuenta; «cerrar» la deja con el mismo usuario sugerido. */
export type ModoSalida = 'cambiar' | 'cerrar';

export function SelectorRol({ rol, alCambiar, cuenta, alSalir }: {
  rol: RolSimulado;
  alCambiar: (rol: RolSimulado) => void;
  cuenta?: SesionV2['cuenta'];
  alSalir?: (modo: ModoSalida) => Promise<void>;
}) {
  const descripcion = useId();
  const rotuloPausa = usarRotuloPausaAnimaciones();
  const [error, setError] = useState('');
  const saliendo = useRef(false);
  async function salir(modo: ModoSalida) {
    if (!alSalir || saliendo.current) return;
    saliendo.current = true;
    setError('');
    try {
      await alSalir(modo);
    } catch (fallo) {
      setError(fallo instanceof Error && fallo.name === 'Error'
        ? fallo.message : 'No se pudo cerrar la sesión. Revisa la conexión y vuelve a intentarlo.');
    } finally {
      saliendo.current = false;
    }
  }
  const sesion = useSesionSimulada();
  const noche = sesion?.nocheDemo;
  const empresa = rol === 'mantenedor' && sesion?.actor.id === rol ? sesion.empresaMantenedor : undefined;
  const fecha = noche ? new Date(noche) : undefined;
  const hayDemo = Boolean(noche || empresa);
  const nombre = roles.find(({ id }) => id === rol)?.nombre ?? rol;

  return (
    <Menu>
      {/* Con cuenta, el nombre accesible repite el texto visible: rol y usuario. */}
      <MenuTrigger className="chip-rol" data-contexto-demo={hayDemo || cuenta ? true : undefined}
        aria-label={cuenta ? `Cuenta: ${nombre} · ${cuenta.usuario}` : undefined}>
        <span className="chip-rol-rotulo">
          <span className="chip-rol-nombre">{nombre}</span>
          <span className="chip-rol-nombre-corto">{nombresCompactos[rol]}</span>
          {cuenta ? <span className="chip-rol-demo chip-rol-usuario">{cuenta.usuario}</span> : hayDemo && (
            <span className="chip-rol-demo">
              Demo{fecha && <>
                <span className="chip-rol-separador">{' · '}</span>
                <time dateTime={noche}>{formatoNoche.format(fecha)}</time>
                <time className="chip-rol-fecha-corta" dateTime={noche}>{formatoCorto.format(fecha)}</time>
              </>}
            </span>
          )}
        </span>
        <IconoChevronAbajo tamano={14} />
      </MenuTrigger>
      <MenuContent className="ui-popover rol-menu" aria-label={cuenta ? 'Cuenta' : 'Rol simulado'} aria-describedby={descripcion} align="end" sideOffset={8} collisionPadding={8}>
        <div className="selector-rol-demo-detalle" id={descripcion}>
          {fecha && <p>Noche de demostración: <time dateTime={noche}>{formatoNoche.format(fecha)}</time></p>}
          {cuenta ? <>
            <p>{cuenta.usuario} · {nombre}</p>
            <p>{cuenta.empresa ?? 'Todas las empresas'}</p>
          </> : <>
            {empresa && <p>Mantenedor simulado · {empresa}</p>}
            <p>Roles simulados: cambia lo que ves, no los permisos</p>
          </>}
        </div>
        {cuenta ? <>
          {cuenta.demo && <MenuItem closeOnSelect={false} className="rol-opcion cuenta-opcion" onClick={() => void salir('cambiar')}>
            <span>Cambiar de cuenta</span>
            <span className="cuenta-opcion-detalle">Entrar con otro usuario</span>
          </MenuItem>}
          <MenuItem closeOnSelect={false} className="rol-opcion cuenta-opcion" onClick={() => void salir('cerrar')}>
            <span>Cerrar sesión</span>
            <span className="cuenta-opcion-detalle">Salir de {cuenta.usuario} en este dispositivo</span>
          </MenuItem>
          <div role="alert">{error && <p className="selector-rol-demo-detalle selector-rol-error">{error}</p>}</div>
        </> : <MenuRadioGroup value={rol} onValueChange={(valor) => {
          const opcion = roles.find(({ id }) => id === valor);
          if (opcion) alCambiar(opcion.id);
        }}>
          {roles.map(({ id, nombre }) => (
            <MenuRadioItem className="rol-opcion" key={id} value={id} closeOnSelect>
              <MenuItemIndicator><IconoVisto tamano={16} /></MenuItemIndicator>
              <span>{nombre}</span>
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>}
        <MenuSeparator className="rol-separador" />
        <MenuItem className="rol-opcion rol-pausa" onSelect={alternarPausaAnimaciones}>
          <span>{rotuloPausa}</span>
        </MenuItem>
      </MenuContent>
    </Menu>
  );
}
