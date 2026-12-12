import type { z } from 'zod';

type EstadoError = 400 | 401 | 403 | 404 | 409 | 413 | 415 | 422 | 503;

export class ErrorRegistro extends Error {
  peticionId?: string;

  constructor(
    readonly status: EstadoError,
    readonly codigo: string,
    mensaje: string,
    readonly detalles?: z.infer<ReturnType<typeof z.json>>,
  ) {
    super(mensaje);
  }
}
