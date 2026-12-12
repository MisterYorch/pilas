import type { Forma } from './empresas';

// Iconos de docs/diseno/iconos (Streamline Core Line, CC BY 4.0, y propios de Ventana Segura; ver LICENCIA.md).
const iconos = {
  conflicto: (
    <>
      <path d="M7.89003 1.0499C7.80611 0.886097 7.67861 0.748632 7.52158 0.652642 7.36455 0.556651 7.18407 0.505859 7.00003 0.505859c-0.18405 0 -0.36453 0.050792 -0.52156 0.146783 -0.15703 0.09599 -0.28453 0.233455 -0.36844 0.397258l-5.500004 11c-0.07671 0.1522 -0.113232 0.3215 -0.106098 0.4919 0.007134 0.1703 0.057688 0.3359 0.146861 0.4812 0.089172 0.1453 0.214003 0.2654 0.362641 0.3488 0.14863 0.0835 0.31613 0.1276 0.4866 0.1281H12.5c0.1705 -0.0005 0.338 -0.0446 0.4866 -0.1281 0.1487 -0.0834 0.2735 -0.2035 0.3627 -0.3488 0.0891 -0.1453 0.1397 -0.3109 0.1468 -0.4812 0.0072 -0.1704 -0.0294 -0.3397 -0.1061 -0.4919l-5.49997 -11Z" />
      <path d="M7 5v3.25" />
      <path d="M7 11c-0.13807 0 -0.25 -0.1119 -0.25 -0.25s0.11193 -0.25 0.25 -0.25" />
      <path d="M7 11c0.13807 0 0.25 -0.1119 0.25 -0.25s-0.11193 -0.25 -0.25 -0.25" />
    </>
  ),
  pendiente: (
    <>
      <circle cx="7" cy="7" r="6.5" pathLength={40} strokeDasharray="2.5 1.5" />
      <path d="M7 3.75V7l2.25 1.5" />
    </>
  ),
  mas: <path d="M2.5 7h9M7 2.5v9" />,
  menos: <path d="M2.5 7h9" />,
  encajar: <path d="M1.5 5V1.5H5M9 1.5h3.5V5M12.5 9v3.5H9M5 12.5H1.5V9" />,
  siguiente: <path d="M1 7h11.5M7.5 2l5 5-5 5" />,
  atras: <path d="M13 7H1.5M6.5 2 1.5 7l5 5" />,
};

export function Icono({ nombre }: { nombre: keyof typeof iconos }) {
  return (
    <svg className="noche-icono" viewBox="0 0 14 14" aria-hidden="true" focusable="false">
      {iconos[nombre]}
    </svg>
  );
}

const figuras: Record<Forma, string> = {
  cuadrado: 'M2 2h8v8H2Z',
  rombo: 'M6 1l5 5-5 5-5-5Z',
  barras: 'M2 1h3v10H2Z M7 1h3v10H7Z',
  cruz: 'M4.5 1h3v3.5H11v3H7.5V11h-3V7.5H1v-3h3.5Z',
  te: 'M1 1h10v3H7.5v7h-3V4H1Z',
  escalon: 'M1 11V6h5V1h5v10Z',
};

export function FormaEmpresa({ forma }: { forma: Forma }) {
  return (
    <svg className="noche-forma" viewBox="0 0 12 12" aria-hidden="true" focusable="false">
      <path d={figuras[forma]} />
    </svg>
  );
}
