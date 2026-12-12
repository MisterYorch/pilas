import { useEffect, useState, type Ref } from 'react';
import { Link } from 'react-router';
import { Popover, PopoverClose, PopoverContent, PopoverTitle, PopoverTrigger } from '@ui-sdk/react/popover';
import { ContenidoAvisos, type DatosAvisos } from './ContenidoAvisos';
import { usarBandejaAvisos } from './ProveedorAvisos';
import { IconoCampana, IconoFlechaDerecha } from '../ui/iconos';

export function CampanaAvisos({ referencia, mostrarEtiqueta, alCambiar, ...datos }: DatosAvisos & {
  referencia?: Ref<HTMLButtonElement>;
  mostrarEtiqueta?: boolean;
  alCambiar?: (abierto: boolean) => void;
}) {
  const [abierto, setAbierto] = useState(false);
  const cantidad = datos.avisos.filter(({ id }) => !datos.leidos.has(id)).length;
  const criticos = datos.avisos.filter(({ id, severidad }) => severidad === 'critica' && !datos.leidos.has(id)).length;

  function cambiar(abierta: boolean) {
    setAbierto(abierta);
    alCambiar?.(abierta);
  }

  const cuentaAccesible = cantidad > 99 ? '99+' : cantidad;
  const destacados = criticos || cantidad;
  const cuentaVisible = destacados > 99 ? '99+' : destacados;
  const descripcion = [
    cantidad > 99 ? `${cantidad} avisos sin leer.` : '',
    criticos > 0 ? `${criticos} ${criticos === 1 ? 'crítico' : 'críticos'}.` : '',
  ].filter(Boolean).join(' ');

  return (
    <Popover open={abierto} onOpenChange={cambiar}>
      <PopoverTrigger className={mostrarEtiqueta ? 'control avisos-campana' : 'control barra-herramienta avisos-campana'}
        ref={referencia} aria-label={`Avisos, ${cuentaAccesible} sin leer`} aria-description={descripcion || undefined}>
        <IconoCampana tamano={18} />
        {cantidad > 0 && <span className="avisos-contador" data-criticos={criticos > 0 || undefined} aria-hidden="true">{cuentaVisible}</span>}
        {mostrarEtiqueta && <span>Avisos</span>}
      </PopoverTrigger>
      <PopoverContent className="avisos-panel" align="end" collisionPadding={8}>
        <div className="avisos-panel-cabecera">
          <PopoverTitle className="avisos-panel-titulo">Avisos</PopoverTitle>
          <PopoverClose className="avisos-boton">Cerrar</PopoverClose>
        </div>
        <ContenidoAvisos {...datos} tamanoMascota={48} tituloGrupo="h3" alAbrir={() => cambiar(false)} />
        <Link className="avisos-enlace avisos-ver-todos" to="/avisos" onClick={() => cambiar(false)}>
          Ver todos los avisos <IconoFlechaDerecha tamano={16} />
        </Link>
      </PopoverContent>
    </Popover>
  );
}

export function PanelAvisos({ mostrarEtiqueta }: { mostrarEtiqueta?: boolean }) {
  const { setBandejaAbierta, ...datos } = usarBandejaAvisos();
  useEffect(() => () => setBandejaAbierta(false), [setBandejaAbierta]);
  return (
    <>
      <div className="en-curso-cabecera" />
      <CampanaAvisos {...datos} mostrarEtiqueta={mostrarEtiqueta} alCambiar={setBandejaAbierta} />
    </>
  );
}
