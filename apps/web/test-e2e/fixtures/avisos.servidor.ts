import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { serve } from '@hono/node-server';
import type { EventoPropuestoV2 } from '../../../../packages/dominio/src/sincronizacion/contrato.js';
import { prepararAvisos } from '../../../api/test/avisos.fixture.js';
import { iniciarServidorVite } from './servidor-vite.js';

export async function servirAvisos() {
  const datos = prepararAvisos();

  async function publicarHallazgo(
    plan: { intervencionId: string; version: number },
    versionBase = plan.version,
    severidad: 'crítica' | 'mayor' = 'crítica',
  ) {
    const propuesta: EventoPropuestoV2 = {
      id: randomUUID(), intervencionId: plan.intervencionId, dispositivoId: randomUUID(), versionBase,
      capturadoEnDispositivo: new Date().toISOString(), tipo: 'hallazgo-registrado',
      datos: { hallazgoId: randomUUID(), clase: 'no_conformidad', severidad, descripcion: 'Hallazgo inventado.' },
    };
    const respuesta = await datos.app.request('/v2/eventos', {
      method: 'POST',
      headers: { ...datos.cabeceras('supervisor'), 'Content-Type': 'application/json' },
      body: JSON.stringify(propuesta),
    });
    if (respuesta.status !== 201) throw new Error(`Hallazgo: HTTP ${respuesta.status}. ${await respuesta.text()}`);
  }

  const api = serve({ fetch: datos.app.fetch, hostname: '127.0.0.1', port: 0 });
  async function cerrarApi() {
    await new Promise<void>((resolve) => api.close(() => resolve()));
    datos.db.close();
  }

  try {
    if (!api.listening) await once(api, 'listening');
    const target = `http://127.0.0.1:${(api.address() as AddressInfo).port}`;
    const servidor = await iniciarServidorVite([{
      name: 'avisos-api-en-memoria',
      config: () => ({ server: { proxy: { '/api': { target, rewrite: (ruta) => ruta.replace(/^\/api/, '') } } } }),
    }]);
    return {
      ...datos,
      publicarHallazgo,
      origen: servidor.origen,
      url: servidor.origen + '/test-e2e/fixtures/avisos.html',
      cerrar: async () => {
        try {
          await servidor.cerrar();
        } finally {
          await cerrarApi();
        }
      },
    };
  } catch (error) {
    await cerrarApi();
    throw error;
  }
}
