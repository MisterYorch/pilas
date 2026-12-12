import { deflateSync } from 'node:zlib';

export const encabezadosPdf = ['Nº orden', 'Empresa', 'Tipo', 'Fecha inicio', 'Hora inicio', 'Hora fin', 'Zona', 'Descripción'];
export const filaPdf = ['ORD-PDF-01', 'CAF', 'prueba', '2026-12-10', '', '23:20', 'Z-PDF', 'Prueba sintética'];

function literal(texto: string) {
  return texto.replace(/[\\()]/g, '\\$&');
}

export function tablaPdf(filas: string[][], origenY = 700, columnas = filas[0]?.map((_, i) => 36 + 120 * i) ?? []) {
  return filas.flatMap((fila, indice) => fila.flatMap((texto, i) => texto
    ? [`BT /F1 10 Tf 1 0 0 1 ${columnas[i]} ${origenY - 20 * indice} Tm (${literal(texto)}) Tj ET`] : [],
  )).join('\n');
}

export function pdfSintetico(paginas: string[], imagen = false) {
  const objetos = ['<< /Type /Catalog /Pages 2 0 R >>', '', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'];
  const referencias = [];
  for (const contenido of paginas) {
    const pagina = objetos.length + 1;
    referencias.push(`${pagina} 0 R`);
    const recursos = imagen ? ` /XObject << /Im0 ${pagina + 2} 0 R >>` : '';
    objetos.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 1200 800] /Resources << /Font << /F1 3 0 R >>${recursos} >> /Contents ${pagina + 1} 0 R >>`);
    const comprimido = deflateSync(Buffer.from(contenido, 'latin1'));
    objetos.push(`<< /Length ${comprimido.length} /Filter /FlateDecode >>\nstream\n${comprimido.toString('latin1')}\nendstream`);
    if (imagen) objetos.push('<< /Type /XObject /Subtype /Image /Width 1 /Height 1 /ColorSpace /DeviceGray /BitsPerComponent 8 /Length 1 >>\nstream\n\xff\nendstream');
  }
  objetos[1] = `<< /Type /Pages /Kids [${referencias.join(' ')}] /Count ${paginas.length} >>`;
  let pdf = '%PDF-1.4\n';
  const offsets = objetos.map((objeto, i) => {
    const offset = pdf.length;
    pdf += `${i + 1} 0 obj\n${objeto}\nendobj\n`;
    return offset;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objetos.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) pdf += `${String(offset).padStart(10, '0')} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objetos.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf, 'latin1');
}

export function reportePdf(orden = filaPdf[0]!, conPaginaOmitida = false) {
  const zonas = tablaPdf([['Código', 'Nombre', 'Tipo', 'Orden lineal'], ['Z-PDF', 'Estación de prueba', 'estacion', '1']]);
  const trabajos = tablaPdf([encabezadosPdf, [orden, ...filaPdf.slice(1)], ['ORD-PDF-02', 'CAF', 'prueba', '2026-02-30', '22:00', '23:00', 'Z-PDF', 'Otra prueba']], 630);
  const segunda = tablaPdf([encabezadosPdf, ['OT-PIE', ...filaPdf.slice(1)]], 630);
  const pie = tablaPdf([['Pagina 2 de 2']], 40);
  return pdfSintetico([`${zonas}\n${trabajos}`, ...(conPaginaOmitida ? [`${segunda}\n${pie}`] : [])]);
}
