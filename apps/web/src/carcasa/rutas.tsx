import { lazy, useState, type ComponentType } from 'react';
import { matchPath, Navigate, Outlet, Route, Routes, useNavigate, type Location } from 'react-router';
import { Boton, Volver } from '../ui/Boton';
import { IconoFlechaIzquierda } from '../ui/iconos';

// «aparte»: páginas internas (marca, relevo, sistema) que no salen en el menú Más y no se precargan.
type Lugar = 'principal' | 'mas' | 'detalle' | 'aparte';
// Icono de la barra inferior (v4): nombre de un archivo de docs/diseno/iconos, pintado con máscara en style.css.
type IconoRuta = 'checklist' | 'interestacion' | 'aprobado';
export type EstadoDesdeTurno = { volverATurno?: { clave: string; trabajo: string } };

function ruta({ nombre, patron, cargar, lugar, descripcion, icono }: {
  nombre: string;
  patron: string;
  cargar: () => Promise<{ default: ComponentType }>;
  lugar: Lugar;
  descripcion?: string;
  icono?: IconoRuta;
}) {
  // lazy() suspende una vez aunque el módulo ya esté descargado; con la pantalla precargada se pinta
  // directamente y el cambio de sección nunca muestra «Abriendo pantalla…» a mitad de la transición.
  let cargada: ComponentType | undefined;
  const precargar = () => cargar().then((modulo) => {
    cargada = modulo.default;
    return modulo;
  });
  const Diferida = lazy(precargar);
  function Pantalla() {
    const [Componente] = useState<ComponentType>(() => cargada ?? Diferida);
    return <Componente />;
  }
  return { nombre, patron, lugar, descripcion, icono, cargar: precargar, Pantalla };
}

export const rutaInicial = '/trabajos';
export const rutaSistema = '/sistema';

// ADR 0011: el inicio es el tablero de trabajos. Noche pasa a ser su vista Línea y Mi turno, su sección «Míos».
export const rutas = [
  ruta({ nombre: 'Trabajos', patron: rutaInicial, lugar: 'principal', icono: 'checklist', cargar: () => import('../pantallas/trabajos/Tablero') }),
  ruta({ nombre: 'Cumplimiento', patron: '/cumplimiento', lugar: 'principal', icono: 'aprobado', cargar: () => import('../pantallas/cumplimiento') }),
  ruta({ nombre: 'Importar', patron: '/importar', lugar: 'mas',
    descripcion: 'Cargar el Excel de la noche y revisar sus avisos', cargar: () => import('../pantallas/importar') }),
  ruta({ nombre: 'Plan preventivo', patron: '/preventivo', lugar: 'mas', descripcion: 'Próximas fechas del plan según sus recurrencias', cargar: () => import('../pantallas/preventivo') }),
  ruta({ nombre: 'Qué revisar primero', patron: '/auditar', lugar: 'mas',
    descripcion: 'Prioridad por riesgo, decidida antes de bajar', cargar: () => import('../pantallas/auditar') }),
  ruta({ nombre: 'Nuevo trabajo', patron: '/trabajo/nuevo', lugar: 'detalle', descripcion: 'Registrar una intervención imprevista', cargar: () => import('../pantallas/alta') }),
  ruta({ nombre: 'Trabajo', patron: '/trabajo/:id', lugar: 'detalle', cargar: () => import('../pantallas/trabajos/Ficha') }),
  // TMP-96: los enlaces directos de campo abren la ficha del trabajo en su sección (Inspección y Entrega viven dentro).
  ruta({ nombre: 'Inspección', patron: '/inspeccion/:id', lugar: 'detalle',
    cargar: () => import('../pantallas/trabajos/ficha-rutas').then(({ FichaEnInspeccion }) => ({ default: FichaEnInspeccion })) }),
  ruta({ nombre: 'Entrega de vía', patron: '/entrega/:id?', lugar: 'detalle',
    cargar: () => import('../pantallas/trabajos/ficha-rutas').then(({ FichaEnEntrega }) => ({ default: FichaEnEntrega })) }),
  ruta({ nombre: 'Avisos', patron: '/avisos', lugar: 'detalle',
    cargar: () => import('../avisos/PaginaAvisos') }),
  ruta({ nombre: 'Marca Pilas', patron: '/marca', lugar: 'aparte', cargar: () => import('../marca/GaleriaMarca') }),
  ruta({ nombre: 'Relevo QR', patron: '/relevo/:modo?', lugar: 'aparte', cargar: () => import('../pantallas/relevo') }),
  ruta({ nombre: 'Sistema de diseño v4', patron: rutaSistema, lugar: 'aparte', cargar: () => import('../sistema') }),
  ruta({ nombre: 'API', patron: '/conectar-ia', lugar: 'mas', cargar: () => import('../pantallas/conectar-ia') }),
];

/** Alias: conservan los parámetros de la dirección vieja y añaden los del encuadre equivalente del tablero. */
function Alias({ ubicacion, anadir }: { ubicacion: Location; anadir: Record<string, string> }) {
  const parametros = new URLSearchParams(ubicacion.search);
  for (const [clave, valor] of Object.entries(anadir)) if (!parametros.has(clave)) parametros.set(clave, valor);
  return <Navigate to={{ pathname: rutaInicial, search: `?${parametros}` }} replace />;
}

export type Ruta = typeof rutas[number];

export const buscarRuta = (path: string) => rutas.find(({ patron }) => matchPath(patron, path));

/* Recibe la ubicación para que la pantalla saliente siga mostrando su ruta mientras se desvanece. */
export function Pantallas({ ubicacion, focoTurno }: { ubicacion: Location; focoTurno?: string }) {
  const navegar = useNavigate();
  const desdeTurno = (ubicacion.state as EstadoDesdeTurno | null)?.volverATurno;
  return (
    <>
      {desdeTurno && buscarRuta(ubicacion.pathname)?.lugar === 'detalle' && (
        <div className="pantalla pantalla-volver">
          <Boton variante="fantasma" forma="pastilla" className="ui-volver" icono={<IconoFlechaIzquierda tamano={16} />} onClick={() => navegar(-1)}>
            Volver a Mis trabajos
          </Boton>
        </div>
      )}
      <Routes location={ubicacion}>
        <Route path="/" element={<Navigate to={{ pathname: rutaInicial, search: ubicacion.search }} replace />} />
        <Route path="/noche" element={<Alias ubicacion={ubicacion} anadir={{ vista: 'linea' }} />} />
        <Route path="/turno" element={<Alias ubicacion={ubicacion} anadir={{ seccion: 'mios' }} />} />
        <Route path="/inspeccion" element={<Navigate to={{ pathname: rutaInicial, search: ubicacion.search }} replace />} />
        <Route element={<Outlet context={focoTurno} />}>
          {rutas.map(({ patron, Pantalla }) => <Route key={patron} path={patron} element={<Pantalla />} />)}
        </Route>
        <Route path="*" element={<NoDisponible />} />
      </Routes>
    </>
  );
}

function NoDisponible() {
  return (
    <section className="pantalla">
      <h1>Pantalla no disponible</h1>
      <p className="pantalla-vacia">Esta dirección no existe en Pilas.</p>
      <Volver to={rutaInicial}>Volver a Trabajos</Volver>
    </section>
  );
}
