import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Button } from '@ui-sdk/react/button';
import { CameraIcon } from '@phosphor-icons/react/Camera';
import { anclaHallazgo } from './custodia';

/**
 * «Subir evidencia» donde la evidencia está pendiente (OF-FICHA, TMP-121): el botón vive en el hueco «Después» del
 * hallazgo y abre, justo debajo de las fotos, la corrección con su foto (cámara o archivo) y lo que se hizo.
 * Sustituye al desplegable «Registrar corrección del hallazgo»: un solo camino para la misma acción.
 */
export const idFormularioEvidencia = (hallazgoId: string) => `evidencia-${hallazgoId}`;
export const idBotonEvidencia = (hallazgoId: string) => `subir-${idFormularioEvidencia(hallazgoId)}`;

/** El nombre accesible es el texto visible; el hallazgo al que pertenece va como descripción (su encabezado). */
export function BotonSubirEvidencia({ hallazgoId, abierta, alPulsar, texto = 'Subir evidencia' }: {
  hallazgoId: string;
  abierta: boolean;
  alPulsar: () => void;
  texto?: string;
}) {
  return (
    <Button
      className="entrega-boton entrega-subir"
      id={idBotonEvidencia(hallazgoId)}
      aria-expanded={abierta}
      aria-controls={idFormularioEvidencia(hallazgoId)}
      aria-describedby={anclaHallazgo(hallazgoId)}
      onClick={alPulsar}
    >
      <CameraIcon aria-hidden focusable={false} size={18} />
      {texto}
    </Button>
  );
}

export function FormularioEvidencia({ hallazgoId, enviando, error, alGuardar, alCancelar }: {
  hallazgoId: string;
  enviando: boolean;
  error: string;
  alGuardar: (entrada: { archivo: File; descripcion: string }) => void;
  alCancelar: () => void;
}) {
  const foto = useRef<HTMLInputElement>(null);
  const [archivo, setArchivo] = useState<File>();
  const [aviso, setAviso] = useState('');
  const id = idFormularioEvidencia(hallazgoId);

  // Al abrirse, el foco va a la foto: es lo que se pidió.
  useEffect(() => { foto.current?.focus(); }, []);

  const enviar = (evento: FormEvent<HTMLFormElement>) => {
    evento.preventDefault();
    if (enviando) return;
    const descripcion = new FormData(evento.currentTarget).get('descripcion');
    if (!archivo) {
      setAviso('Elige o toma la foto de la corrección.');
      foto.current?.focus();
      return;
    }
    if (typeof descripcion !== 'string' || !descripcion.trim()) {
      setAviso('Escribe qué se corrigió.');
      (evento.currentTarget.elements.namedItem('descripcion') as HTMLTextAreaElement | null)?.focus();
      return;
    }
    setAviso('');
    alGuardar({ archivo, descripcion: descripcion.trim() });
  };

  const mensaje = aviso || error;
  return (
    <form id={id} className="entrega-etapa-accion entrega-form-evidencia" onSubmit={enviar} noValidate aria-describedby={`${id}-aviso`}>
      <label className="entrega-campo">
        <span>Foto de la corrección <span className="entrega-secundario">(cámara o archivo; se comprime en el teléfono)</span></span>
        <span className="entrega-boton entrega-archivo">
          <input ref={foto} name="foto" type="file" accept="image/*" required onChange={(evento) => {
            setArchivo(evento.target.files?.[0]);
            setAviso('');
          }} />
          <CameraIcon aria-hidden focusable={false} size={18} />
          <span>{archivo ? 'Cambiar foto' : 'Tomar o elegir foto'}</span>
        </span>
        {archivo && <span className="entrega-secundario entrega-archivo-nombre" aria-hidden="true">{archivo.name}</span>}
      </label>
      <label className="entrega-campo">Corrección realizada
        <textarea name="descripcion" required maxLength={2000} rows={3} />
      </label>
      <p id={`${id}-aviso`} className="entrega-aviso-campo" role="alert">{mensaje}</p>
      <div className="entrega-form-acciones">
        <Button type="submit" className="entrega-boton entrega-boton-principal" aria-disabled={enviando || undefined}>
          Guardar corrección
        </Button>
        <Button className="entrega-boton" onClick={alCancelar}>Cancelar</Button>
      </div>
    </form>
  );
}
