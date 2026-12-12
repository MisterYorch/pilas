import { Rieles } from '../../marca';
import { pasoDeCadena, PASOS_CADENA } from './ficha-cadena';
import { NOMBRE_ESTADO, type TrabajoTablero } from './modelo';

/** Cadena de entrega de la ficha sobre los rieles de la marca (OF-FICHA, TMP-121): el paso lo decide ficha-cadena.ts. */
export function CadenaRieles({ trabajo }: { trabajo: TrabajoTablero }) {
  const paso = pasoDeCadena(trabajo);
  return (
    <div className="fm-cadena">
      <Rieles
        pasos={PASOS_CADENA.map((estado) => NOMBRE_ESTADO[estado])}
        actual={paso.actual}
        etiqueta="Cadena de entrega"
        estadoMascota={paso.mascota}
      />
      {paso.nota ? <p className={paso.tono === 'peligro' ? 'tb-alerta' : 'tb-nota'} data-tono={paso.tono}>{paso.nota}</p> : null}
    </div>
  );
}
