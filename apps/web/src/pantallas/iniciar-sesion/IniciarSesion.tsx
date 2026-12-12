import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from 'react';
import { SesionV2Schema, type SesionV2 } from '../../../../../packages/dominio/src/sincronizacion/contrato.js';
import { LogoPilas, Mascota, TrenToggle } from '../../carcasa/marca';
import { MARCA } from '../../marca/paleta';
import { pedirSesion } from './sesion-web';
import './iniciar-sesion.css';

function suscribirRed(avisar: () => void) {
  window.addEventListener('online', avisar);
  window.addEventListener('offline', avisar);
  return () => {
    window.removeEventListener('online', avisar);
    window.removeEventListener('offline', avisar);
  };
}

export function IniciarSesion({ alEntrar, tunel, cambiarTunel, salida }: {
  alEntrar: (sesion: SesionV2) => void;
  tunel: boolean;
  cambiarTunel: (activo: boolean) => void;
  /** Lo que dejó la salida anterior: «Cerrar sesión» sugiere el mismo usuario; «Cambiar de cuenta», ninguno. */
  salida?: { usuario?: string; aviso: string };
}) {
  const titulo = useRef<HTMLHeadingElement>(null);
  const ocupada = useRef(false);
  const [enviando, setEnviando] = useState(false);
  const [claveVisible, setClaveVisible] = useState(false);
  const [error, setError] = useState('');
  const enLinea = useSyncExternalStore(suscribirRed, () => navigator.onLine);

  useEffect(() => {
    document.title = `Iniciar sesión · ${MARCA.descriptor}`;
    titulo.current?.focus();
  }, []);

  async function entrar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (ocupada.current || !enLinea) return;
    const datos = new FormData(evento.currentTarget);
    ocupada.current = true;
    setEnviando(true);
    setError('');
    try {
      const respuesta = await pedirSesion('/entrar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          usuario: String(datos.get('usuario') ?? '').trim().toLowerCase(),
          contrasena: datos.get('contrasena'),
        }),
      });
      if (respuesta.ok) {
        const sesion = SesionV2Schema.parse(await respuesta.json());
        if (!sesion.cuenta) throw new Error();
        alEntrar(sesion);
        return;
      }
      if (respuesta.status === 429) {
        const segundos = Number(respuesta.headers.get('Retry-After'));
        setError(segundos > 0 ? `Demasiados intentos. Reintenta en ${segundos} s.` : 'Demasiados intentos. Espera un momento y reintenta.');
      } else if (respuesta.status === 400 || respuesta.status === 401) {
        setError('Revisa el usuario y la contraseña.');
      } else {
        setError('No pudimos abrir la sesión. Intenta de nuevo en unos minutos.');
      }
    } catch {
      setError(navigator.onLine ? 'Pilas no responde. Revisa la conexión y vuelve a intentarlo.' : 'Conéctate para iniciar sesión.');
    } finally {
      ocupada.current = false;
      setEnviando(false);
    }
  }

  return (
    <div className="entrada-pilas">
      <header className="entrada-pilas-marca">
        <LogoPilas variante="completo" />
        <TrenToggle activo={tunel} onCambio={cambiarTunel} conEtiqueta />
      </header>
      <main className="entrada-pilas-tarjeta" aria-labelledby="titulo-entrada">
        <div className="entrada-pilas-titulo">
          <h1 id="titulo-entrada" ref={titulo} tabIndex={-1}>Iniciar sesión</h1>
          <Mascota estado="reposo" tamano={40} decorativa movimiento="quieto" />
        </div>
        <form onSubmit={(evento) => void entrar(evento)} aria-busy={enviando}>
          <label htmlFor="cuenta-usuario">Usuario</label>
          <input id="cuenta-usuario" name="usuario" autoComplete="username" autoCapitalize="none" spellCheck={false}
            required maxLength={64} defaultValue={salida?.usuario} />
          <label htmlFor="cuenta-clave">Contraseña</label>
          <input id="cuenta-clave" name="contrasena" type={claveVisible ? 'text' : 'password'} autoComplete="current-password"
            autoCapitalize="none" autoCorrect="off" spellCheck={false} required maxLength={256} />
          <button type="button" className="ui-boton entrada-pilas-ver-clave" data-variante="fantasma"
            aria-controls="cuenta-clave" aria-pressed={claveVisible} onClick={() => setClaveVisible((visible) => !visible)}>
            Mostrar contraseña
          </button>
          <button type="submit" className="ui-boton" data-variante="principal" data-tamano="lg" disabled={!enLinea || enviando}>
            {enviando ? 'Entrando…' : 'Entrar'}
          </button>
        </form>
        <div role="status">
          {!enLinea ? <p>Conéctate para iniciar sesión.</p> : salida && !error && <p>{salida.aviso}</p>}
        </div>
        <div role="alert">{error && <p className="entrada-pilas-error">{error}</p>}</div>
      </main>
    </div>
  );
}
