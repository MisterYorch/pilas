import { z } from 'zod';
import { CrearCredencialSchema, RevisarSugerenciaSchema } from '../../../../../packages/dominio/src/ia/contrato.js';
import { herramientasMcp } from './mcp.js';

const sesion = ['X-Actor-Id', 'X-Servidor-Id', 'X-Revision-Permisos'].map((name) => ({
  name, in: 'header', required: true, schema: { type: 'string' },
}));
const id = { name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } };
const json = (schema: object) => ({ 'application/json': { schema } });
const cuerpo = (schema: z.ZodObject) => ({ required: true, content: json(z.toJSONSchema(schema)) });
const erroresSesion = {
  401: { description: 'Sesión requerida' },
  403: { description: 'Acción reservada a una persona con permiso' },
  409: { description: 'La sesión o el estado del registro cambió' },
};

export const openapi = {
  openapi: '3.1.0',
  info: { title: 'Pilas · Conectar su IA', version: '1.0.0' },
  servers: [{ url: '/' }, { url: '/api', description: 'Proxy web de Pilas' }],
  paths: {
    '/mcp': {
      post: {
        summary: 'Streamable HTTP sin sesión de transporte',
        security: [{ ClavePilas: [] }],
        'x-mcp-tools': herramientasMcp,
        requestBody: { required: true, content: json({
          type: 'object', required: ['jsonrpc', 'method'], properties: {
            jsonrpc: { const: '2.0' }, method: { type: 'string' },
            id: { type: ['string', 'number'] }, params: { type: 'object' },
          },
        }) },
        responses: {
          200: { description: 'Resultado JSON-RPC, incluidos errores de herramienta' },
          202: { description: 'Notificación recibida' },
          401: { description: 'Clave inválida o revocada' },
          403: { description: 'Origen de navegador rechazado' },
        },
      },
    },
    '/v2/ia': {
      parameters: sesion,
      get: { summary: 'Consulta las claves, herramientas, llamadas y sugerencias', responses: {
        200: { description: 'Estado de la conexión' }, ...erroresSesion,
      } },
    },
    '/v2/ia/trabajos-con-sugerencias': {
      parameters: sesion,
      get: { summary: 'Identifica los trabajos con una sugerencia pendiente visible', responses: {
        200: { description: 'Identificadores de trabajos' }, ...erroresSesion,
      } },
    },
    '/v2/ia/credenciales': {
      parameters: sesion,
      post: { summary: 'Crea una clave y la devuelve una sola vez', requestBody: cuerpo(CrearCredencialSchema), responses: {
        201: { description: 'Clave creada' }, ...erroresSesion,
      } },
    },
    '/v2/ia/credenciales/{id}': {
      parameters: [...sesion, id],
      delete: { summary: 'Revoca una clave de la sesión', responses: {
        204: { description: 'Clave revocada' }, 404: { description: 'Clave inexistente en este alcance' }, ...erroresSesion,
      } },
    },
    '/v2/ia/sugerencias/{id}/revision': {
      parameters: [...sesion, id],
      post: { summary: 'Registra la decisión humana sobre una sugerencia', requestBody: cuerpo(RevisarSugerenciaSchema), responses: {
        200: { description: 'Decisión registrada' }, 404: { description: 'Sugerencia inexistente en este alcance' }, ...erroresSesion,
      } },
    },
  },
  components: { securitySchemes: { ClavePilas: { type: 'http', scheme: 'bearer' } } },
};
