import { useParams } from 'react-router';
import { useRolSimulado } from '../../carcasa/rol-simulado';
import { ListaEntrega } from '../entrega/lista';
import { FichaTrabajo } from './Ficha';

/**
 * Enlaces directos de campo (ADR 0011, TMP-96): `/inspeccion/:id` y `/entrega/:id` abren la ficha del trabajo con el
 * foco en esa sección, en vez de una pantalla aparte. `/entrega` sin id sigue siendo la lista de entregas.
 */
export function FichaEnInspeccion() {
  return <FichaTrabajo seccion="inspeccion" />;
}

export function FichaEnEntrega() {
  const { id } = useParams();
  const rol = useRolSimulado();
  return id ? <FichaTrabajo seccion="entrega" /> : <ListaEntrega key={rol} rol={rol} />;
}
