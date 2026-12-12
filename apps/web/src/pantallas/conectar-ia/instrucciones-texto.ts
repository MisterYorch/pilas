export type RolInstrucciones = 'supervisor' | 'operador' | 'mantenedor';

export interface DatosInstrucciones {
  mcp: string;
  clave: string;
  permiteSugerir: boolean;
  rol: RolInstrucciones;
}

/** Texto listo para pegar en un agente (Deska, Claude, Codex): cómo conectarse a Pilas y qué puede hacer según el rol. */
export function textoInstrucciones({ mcp, clave, permiteSugerir, rol }: DatosInstrucciones): string {
  const origen = new URL(mcp).origin;
  const veChoques = rol === 'supervisor' || rol === 'operador';
  const herramientas = [
    '- listar_trabajos: los trabajos de una noche o de un período (hasta 31 días).',
    '- ver_trabajo: la ficha de un trabajo, con su plan, hallazgos y cadena de custodia.',
    '- que_revisar_primero: qué trabajo inspeccionar antes y por qué.',
    ...(veChoques ? ['- listar_choques: los choques entre trabajos, con la regla y su explicación.'] : []),
    ...(veChoques ? ['- fallas_repetidas: fallas documentadas por zona o sistema en las últimas semanas.'] : []),
    ...(rol === 'supervisor' ? ['- cumplimiento: cuántos trabajos programados se aprobaron en un período, con filtro de empresa.'] : []),
    ...(permiteSugerir
      ? [veChoques
        ? '- proponer_prioridad y proponer_nota: dejan una sugerencia que una persona acepta o descarta en Pilas.'
        : '- proponer_nota: deja una nota sugerida que una persona acepta o descarta en Pilas.']
      : ['- Esta clave es de solo lectura: no puede dejar sugerencias.']),
  ];
  const tarea = veChoques
    ? 'Primera tarea: dime qué choques hay esta noche y qué trabajo conviene revisar primero, con el porqué.'
      + (permiteSugerir ? ' Después propone la prioridad para el choque principal.' : '')
    : 'Primera tarea: lista mis trabajos de esta noche y dime cuál conviene revisar primero, con el porqué.'
      + (permiteSugerir ? ' Si hay un trabajo visible y un motivo documentado, propón una nota sobre ese trabajo.' : '');
  return [
    'Conéctate a Pilas, la herramienta de supervisión del mantenimiento nocturno del Metro de Quito.',
    '',
    'Conexión:',
    `- MCP (Streamable HTTP): ${mcp}. Si llamas desde un cliente HTTP, usa POST con JSON-RPC en esa misma URL.`,
    `- En las peticiones a MCP envía Authorization: Bearer ${clave}.`,
    `- Consulta el contrato OpenAPI sin cabecera Authorization en ${origen}/api/v2/ia/openapi.json.`,
    '',
    'Herramientas:',
    ...herramientas,
    '',
    'Reglas: consulta antes de afirmar, cita el código del trabajo y la regla, y no inventes datos. Pilas no aplica nada por su cuenta: una persona decide.',
    '',
    tarea,
  ].join('\n');
}
