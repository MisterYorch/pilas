/**
 * Iconos del tablero: Phosphor (MIT, ADR 0011 enmienda 01:25), peso regular a 16 o 20 px, según el mapa
 * de docs/diseno/referencias/dex/ESPEC-TABLERO.md §3. Se importan por icono para no cargar el juego entero.
 */
import type { ComponentProps } from 'react';
import { ArrowLeftIcon } from '@phosphor-icons/react/ArrowLeft';
import { CaretDownIcon } from '@phosphor-icons/react/CaretDown';
import { CaretRightIcon } from '@phosphor-icons/react/CaretRight';
import { CaretUpIcon } from '@phosphor-icons/react/CaretUp';
import { CircleDashedIcon } from '@phosphor-icons/react/CircleDashed';
import { CircleHalfIcon } from '@phosphor-icons/react/CircleHalf';
import { FileArrowUpIcon } from '@phosphor-icons/react/FileArrowUp';
import { FunnelIcon } from '@phosphor-icons/react/Funnel';
import { HandPalmIcon } from '@phosphor-icons/react/HandPalm';
import { KanbanIcon } from '@phosphor-icons/react/Kanban';
import { ListBulletsIcon } from '@phosphor-icons/react/ListBullets';
import { MagnifyingGlassIcon } from '@phosphor-icons/react/MagnifyingGlass';
import { MoonIcon } from '@phosphor-icons/react/Moon';
import { PaperPlaneRightIcon } from '@phosphor-icons/react/PaperPlaneRight';
import { PlusIcon } from '@phosphor-icons/react/Plus';
import { RowsIcon } from '@phosphor-icons/react/Rows';
import { SidebarSimpleIcon } from '@phosphor-icons/react/SidebarSimple';
import { SlidersHorizontalIcon } from '@phosphor-icons/react/SlidersHorizontal';
import { StackIcon } from '@phosphor-icons/react/Stack';
import { TargetIcon } from '@phosphor-icons/react/Target';
import { TrayIcon } from '@phosphor-icons/react/Tray';
import { UserIcon } from '@phosphor-icons/react/User';
import { WarningOctagonIcon } from '@phosphor-icons/react/WarningOctagon';
import { XIcon } from '@phosphor-icons/react/X';
import type { Seccion, Vista } from './vista';

type Propiedades = Omit<ComponentProps<typeof MoonIcon>, 'ref'>;
const base = { 'aria-hidden': true, focusable: false, weight: 'regular' } as const;

const envolver = (Icono: typeof MoonIcon, tamano = 16) => function IconoTablero(propiedades: Propiedades) {
  return <Icono {...base} size={tamano} {...propiedades} className={['tb-ph', propiedades.className].filter(Boolean).join(' ')} />;
};

export const Icono = {
  volver: envolver(ArrowLeftIcon),
  agregar: envolver(PlusIcon),
  abrir: envolver(CaretRightIcon),
  anterior: envolver(CaretUpIcon),
  siguiente: envolver(CaretDownIcon),
  filtro: envolver(FunnelIcon),
  vista: envolver(SlidersHorizontalIcon),
  quitar: envolver(XIcon, 12),
  enviar: envolver(PaperPlaneRightIcon),
  critico: envolver(WarningOctagonIcon, 14),
  grupoVistas: envolver(StackIcon),
  buscar: envolver(MagnifyingGlassIcon),
  lateral: envolver(SidebarSimpleIcon, 18),
  importar: envolver(FileArrowUpIcon),
};

const DE_SECCION: Record<Seccion, typeof MoonIcon> = {
  avisos: TrayIcon,
  mios: UserIcon,
  accion: HandPalmIcon,
  noche: MoonIcon,
  activos: CircleHalfIcon,
  planificados: CircleDashedIcon,
  todos: TargetIcon,
};

export function IconoSeccion({ seccion }: { seccion: Seccion }) {
  const Componente = DE_SECCION[seccion];
  return <Componente {...base} size={18} className="tb-ph tb-icono" />;
}

const DE_VISTA: Record<Vista, typeof MoonIcon> = { tablero: KanbanIcon, lista: ListBulletsIcon, linea: RowsIcon };

export function IconoVista({ vista }: { vista: Vista }) {
  const Componente = DE_VISTA[vista];
  return <Componente {...base} size={16} className="tb-ph" />;
}
