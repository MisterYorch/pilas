import { Link } from 'react-router';
import { ESTADO_NAVEGACION } from '../../carcasa/movimiento';
import { Icono, IconoSeccion } from './iconos';
import { escribirVista, NOMBRE_SECCION, rangoDe, SECCIONES, type EstadoVista, type Seccion } from './vista';

export function LateralFicha({ vista, parametros, hoy, cuentas }: {
  vista: EstadoVista;
  parametros: URLSearchParams;
  hoy: string;
  cuentas: Record<Seccion, number> | null;
}) {
  const grupos = [SECCIONES.slice(0, 4), SECCIONES.slice(4)];

  return (
    <aside className="tb-aside fm-lateral">
      <nav className="tb-lateral" aria-label="Secciones del tablero">
        {grupos.map((secciones, indice) => (
          <div key={secciones[0]} className="tb-lateral-grupo">
            {indice === 1 && <p className="tb-lateral-rotulo"><Icono.grupoVistas />Vistas guardadas</p>}
            <ul>
              {secciones.map((seccion) => {
                const filtros = seccion === 'noche' ? { ...vista.filtros, ...rangoDe('noche', hoy) } : vista.filtros;
                const cantidad = seccion === 'avisos' ? undefined : cuentas?.[seccion];
                const consulta = escribirVista({ ...vista, seccion, filtros }, parametros);
                return (
                  <li key={seccion}>
                    <Link to={`/trabajos?${consulta}`} state={ESTADO_NAVEGACION} className="tb-lateral-enlace" data-seccion={seccion}>
                      <IconoSeccion seccion={seccion} />
                      <span className="tb-lateral-texto">{NOMBRE_SECCION[seccion]}</span>
                      {cantidad !== undefined && (
                        <>
                          <span className="visualmente-oculto">, {cantidad} {cantidad === 1 ? 'trabajo' : 'trabajos'}</span>
                          <span className="tb-lateral-cuenta" aria-hidden="true">{cantidad}</span>
                        </>
                      )}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>
    </aside>
  );
}
