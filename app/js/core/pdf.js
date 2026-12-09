// Minimal PDF 1.4 writer: one page per image, each page exactly the size of
// its image. Images are embedded as JPEG (DCTDecode), so the PDF needs no
// compression code of its own. No document information dictionary is written,
// so the PDF carries no author, producer or date.
import { concat, textEncoder } from './bytes.js';

/** Points per pixel: images are placed at 96 dpi (1 px = 0.75 pt). */
export const PT_PER_PX = 72 / 96;

const enc = (s) => textEncoder.encode(s);
const num = (n) => (Math.round(n * 100) / 100).toString();

/**
 * @param {{jpeg: Uint8Array, width: number, height: number}[]} pages
 * @returns {Uint8Array}
 */
export function createPdf(pages) {
  if (!pages.length) throw new Error('A PDF needs at least one page');
  const chunks = [];
  const offsets = [];
  let length = 0;
  const push = (bytes) => {
    chunks.push(bytes);
    length += bytes.length;
  };
  const object = (id, ...parts) => {
    offsets[id] = length;
    push(enc(`${id} 0 obj\n`));
    for (const p of parts) push(typeof p === 'string' ? enc(p) : p);
    push(enc('\nendobj\n'));
  };

  // Binary comment marks the file as binary for transfer tools.
  push(concat([enc('%PDF-1.4\n%'), new Uint8Array([0xe2, 0xe3, 0xcf, 0xd3]), enc('\n')]));

  // Object numbering: 1 catalog, 2 page tree, then 3 objects per page.
  const pageIds = pages.map((_, i) => 3 + i * 3);
  object(1, '<< /Type /Catalog /Pages 2 0 R >>');
  object(2, `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pages.length} >>`);

  pages.forEach((page, i) => {
    const pageId = pageIds[i];
    const contentId = pageId + 1;
    const imageId = pageId + 2;
    const w = page.width * PT_PER_PX;
    const h = page.height * PT_PER_PX;
    const content = enc(`q ${num(w)} 0 0 ${num(h)} 0 0 cm /Im0 Do Q`);
    object(pageId,
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(w)} ${num(h)}] ` +
      `/Resources << /XObject << /Im0 ${imageId} 0 R >> >> /Contents ${contentId} 0 R >>`);
    object(contentId, `<< /Length ${content.length} >>\nstream\n`, content, '\nendstream');
    object(imageId,
      `<< /Type /XObject /Subtype /Image /Width ${page.width} /Height ${page.height} ` +
      `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${page.jpeg.length} >>\nstream\n`,
      page.jpeg, '\nendstream');
  });

  const count = 3 + pages.length * 3;
  const xrefStart = length;
  let xref = `xref\n0 ${count}\n0000000000 65535 f \n`;
  for (let id = 1; id < count; id++) xref += `${String(offsets[id]).padStart(10, '0')} 00000 n \n`;
  push(enc(xref));
  push(enc(`trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`));
  return concat(chunks);
}
