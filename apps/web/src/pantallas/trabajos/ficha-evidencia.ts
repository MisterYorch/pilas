/**
 * ¿Pide evidencia este comentario? (OF-FICHA, TMP-121; fila 9 de idea-feedback-ui-v5). Si la pide, la ficha le pone el
 * atajo «Subir evidencia» (ficha-atajo.tsx).
 *
 * Un pedido es un imperativo o una falta («suban evidencias», «falta la foto», «evidencia pendiente»), una pregunta que
 * ruega («¿Pueden subir la foto?») o un infinitivo con señal de pedido («Hay que subir la foto», «Por favor, subir la
 * foto»). No piden las negaciones antes o después del verbo («No pueden subir la foto hasta…», «Subir la foto no es
 * necesario»), los hechos («Dejé la foto…») ni las menciones («El manual explica cómo subir la foto»).
 */
const LETRA = String.raw`\p{L}`;
/** Una palabra entera, también con tildes (`\b` de JavaScript no reconoce «í» ni «ó» como letras). */
const palabra = (patron: string) => `(?<!${LETRA})(?:${patron})(?!${LETRA})`;

const COSA = palabra('evidencias?|fotos?|fotograf[ií]as?|im[aá]gen(?:es)?');
const VERBO = palabra([
  's[uú]b[ae]n?(?:l[ao]s?)?', 'subir(?:l[ao]s?)?', 'mand[ae]n?', 'mandar', 'env[ií][ae]n?', 'enviar', 'adjunt[ae]n?',
  'adjuntar', 'faltan?', 'necesit(?:o|a|an|amos)', 'pid[oe]', 'pedimos', 'tom[ae]n?', 'tomar', 'requieren?', 'hacen? falta',
].join('|'));
const PEDIDO = new RegExp([
  `${VERBO}.{0,40}?${COSA}`,
  `${COSA}\\s+${palabra('pendientes?|faltantes?')}`,
  `${palabra('sin')}\\s+${COSA}`,
].join('|'), 'giu');
const NEGADORES = 'ni|nunca|tampoco|ya|nadie|ninguno|ninguna';
/** Negación antes del pedido. «No olviden subir…» sigue pidiendo; en una pregunta, también «¿No pueden subir…?». */
const NIEGA = new RegExp(`${palabra('no')}(?!\\s+olvid)|${palabra(NEGADORES)}|${palabra('sin')}\\s+${palabra('necesidad')}`, 'iu');
const NIEGA_EN_PREGUNTA = new RegExp(`${palabra('no')}(?!\\s+(?:olvid|pued|podr))|${palabra(NEGADORES)}`, 'iu');
/** Negación entre el verbo y la foto: «Les pido que no suban fotos todavía». */
const NIEGA_DENTRO = new RegExp(palabra('no|ni|nunca|tampoco|nadie'), 'iu');
/** Negación tras un infinitivo sujeto: «Subir la foto no es necesario», «… no hace falta», «… es opcional». */
const NIEGA_DESPUES = new RegExp([
  `${palabra('no')}\\s+${palabra('es|son|hace|hacen|hay|se|ser[aá]|est[aá]')}`, palabra(`innecesari${LETRA}*|sobra|sobran|opcional(?:es)?`),
].join('|'), 'iu');
/** Lo ya hecho informa: «subí», «se subió», «enviamos», «dejé», «ya está», «ya consta». */
const HECHO = new RegExp([
  palabra('sub[ií]|subi[oó]|subimos|subieron|envi[eé]|envi[oó]|enviamos|enviaron|adjunt[eé]|adjunt[oó]|adjuntamos|adjuntaron|dej[eé]|dej[oó]|dejamos|dejaron'),
  `${palabra('ya')}\\s+(?:se\\s+)?${palabra('est[aá]n?|consta[n]?|qued[oó]|quedaron')}`,
].join('|'), 'iu');
/** Un infinitivo («subir la foto») solo pide con una señal de pedido; si no, es una mención («cómo subir la foto»). */
const INFINITIVOS = ['subir', 'mandar', 'enviar', 'adjuntar', 'tomar'];
const INFINITIVO = new RegExp(`^(?:${INFINITIVOS.join('|')})`, 'iu');
/** Formas con que se le pide algo a alguien («pueden», «podrías»); «Solo Supervisión puede subir…» no pide. */
const RUEGOS = 'pueden|puedes|podr[ií]an|podr[ií]as|podemos';
const SENAL = new RegExp(palabra([
  'hay\\s+que', 'tienen?\\s+que', 'tenemos\\s+que', 'deben?', 'debemos', `necesit${LETRA}*`, 'recuerd[ae]n?', `olvid${LETRA}*`,
  RUEGOS, 'toca', 'urge', 'pido', 'pedimos', `solicit${LETRA}*`, `requier${LETRA}*`,
].join('|')), 'iu');
/** Lo que cuenta un manual o un procedimiento informa: «El manual dice que hay que subir la foto…». */
const INFORMA = new RegExp(palabra(`manual|instructivo|procedimiento|gu[ií]a|explica${LETRA}*|seg[uú]n`), 'iu');
const POR_FAVOR = new RegExp(palabra('favor'), 'iu');
const SOLO_POR_FAVOR = /^\s*(?:por\s+)?favor\s*[.!]*\s*$/iu;
/** Lo que queda de `delante` tras la última cortesía; sin ella, todo `delante`. */
const TRAS_CORTESIA = new RegExp(`^(?:.*${palabra('favor')})?(.*)$`, 'isu');
/** Una pregunta solo pide si ruega («¿Pueden subir…?»); «¿Hace falta…?» y «¿Se puede subir…?» consultan. */
const RUEGO = new RegExp(palabra(`${RUEGOS}|puede|podr[ií]a`), 'iu');
const SE_PUEDE = new RegExp(`${palabra('se')}\\s+(?:pued|podr)`, 'iu');
/** Una consulta sobre la posibilidad o el horario de la subida. */
const INDIRECTA = new RegExp(palabra(`si|sab${LETRA}*|pregunt${LETRA}*|cuándo|a\\s+qué\\s+hora|en\\s+qué\\s+momento`), 'iu');
const AL_TERMINAR = /^\s*al\s+(?:terminar|finalizar|acabar)\s+(?:el\s+turno|la\s+jornada|la\s+inspección|el\s+trabajo)\s*$/iu;

/**
 * La cortesía valida un infinitivo solo si acompaña al propio pedido («Por favor, subir la foto», «Subir la foto, por
 * favor»). Un plazo como «Al terminar el turno» puede preceder el infinitivo. «Por favor, esperen antes de subir
 * la foto» pide esperar.
 */
function cortesiaDelPedido(delante: string, tramo: string, siguiente: string | undefined) {
  if (!POR_FAVOR.test(delante + tramo) && !SOLO_POR_FAVOR.test(siguiente ?? '')) return false;
  const prefijo = TRAS_CORTESIA.exec(delante)?.[1] ?? delante;
  return !new RegExp(LETRA, 'u').test(prefijo) || AL_TERMINAR.test(prefijo);
}
const FRASES = /[^.!?\n]+[.!?]*/gu;
const TRAMOS = new RegExp(`[,;:]+|${palabra('pero')}`, 'iu');

/** ¿Este pedido, en su tramo, pide de verdad? `previo`: los tramos anteriores de la frase; `siguiente`: el próximo. */
function pedidoValido(pedido: RegExpMatchArray, tramo: string, previo: string, siguiente: string | undefined, pregunta: boolean) {
  const inicio = pedido.index ?? 0;
  const antes = tramo.slice(0, inicio);
  if ((pregunta ? NIEGA_EN_PREGUNTA : NIEGA).test(antes) || NIEGA_DENTRO.test(pedido[0])) return false;
  if (pregunta) return RUEGO.test(antes) && !SE_PUEDE.test(antes) && !INDIRECTA.test(antes);
  if (!INFINITIVO.test(pedido[0])) return true;
  if (NIEGA_DESPUES.test(tramo.slice(inicio + pedido[0].length)) || INFORMA.test(previo + antes)) return false;
  return SENAL.test(previo + antes) || cortesiaDelPedido(previo + antes, tramo, siguiente);
}

/**
 * Lee el comentario por frases (para saber si es una pregunta) y cada frase por tramos (comas, «pero»). Un tramo que
 * cuenta algo hecho no pide. FICHA-ADJ r3 (P2-2 de REV-OF-FICHA-r2 y su revisión de encargo) y r4 (P2-1 de
 * REV-FICHA-ADJ-r3: cortesía de otro verbo y preguntas indirectas).
 */
export function pideEvidencia(texto: string | null | undefined): boolean {
  if (!texto) return false;
  for (const [frase] of texto.matchAll(FRASES)) {
    const pregunta = /[¿?]/u.test(frase);
    const tramos = frase.split(TRAMOS);
    let previo = '';
    for (const [i, tramo] of tramos.entries()) {
      if (!HECHO.test(tramo)
        && [...tramo.matchAll(PEDIDO)].some((pedido) => pedidoValido(pedido, tramo, previo, tramos[i + 1], pregunta))) return true;
      previo += `${tramo} `;
    }
  }
  return false;
}
