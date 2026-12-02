/**
 * Baca teks dari file .docx di browser tanpa library tambahan:
 * buka arsip ZIP, ambil word/document.xml, lalu ubah tiap paragraf menjadi baris.
 * Paragraf Heading → "# judul", item daftar bertingkat → menjorok (dianggap pertanyaan lanjutan).
 */

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  const ds = new DecompressionStream("deflate-raw");
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(ds);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function readZipEntry(buf: ArrayBuffer, name: string): Promise<Uint8Array | null> {
  const u8 = new Uint8Array(buf);
  const dv = new DataView(buf);
  // Cari End Of Central Directory dari belakang.
  let eocd = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) return null;
  const entries = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const dec = new TextDecoder();
  for (let e = 0; e < entries; e++) {
    if (dv.getUint32(p, true) !== 0x02014b50) return null;
    const method = dv.getUint16(p + 10, true);
    const compSize = dv.getUint32(p + 20, true);
    const nameLen = dv.getUint16(p + 28, true);
    const extraLen = dv.getUint16(p + 30, true);
    const commentLen = dv.getUint16(p + 32, true);
    const localOff = dv.getUint32(p + 42, true);
    const entryName = dec.decode(u8.subarray(p + 46, p + 46 + nameLen));
    if (entryName === name) {
      const lNameLen = dv.getUint16(localOff + 26, true);
      const lExtraLen = dv.getUint16(localOff + 28, true);
      const start = localOff + 30 + lNameLen + lExtraLen;
      const raw = u8.subarray(start, start + compSize);
      if (method === 0) return raw;
      if (method === 8) return inflateRaw(raw);
      return null;
    }
    p += 46 + nameLen + extraLen + commentLen;
  }
  return null;
}

const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";

export async function docxToText(file: File): Promise<string> {
  const xmlBytes = await readZipEntry(await file.arrayBuffer(), "word/document.xml");
  if (!xmlBytes) throw new Error("File .docx tidak bisa dibaca.");
  const xml = new TextDecoder().decode(xmlBytes);
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  const lines: string[] = [];
  const paras = doc.getElementsByTagNameNS(W, "p");
  for (const p of Array.from(paras)) {
    let text = "";
    const walk = (n: Element) => {
      for (const c of Array.from(n.children)) {
        if (c.namespaceURI === W && c.localName === "t") text += c.textContent ?? "";
        else if (c.namespaceURI === W && c.localName === "tab") text += " ";
        else if (c.namespaceURI === W && (c.localName === "br" || c.localName === "cr")) text += " ";
        else if (!(c.namespaceURI === W && c.localName === "pPr")) walk(c);
      }
    };
    walk(p);
    if (!text.trim()) continue;
    const pPr = Array.from(p.children).find((c) => c.localName === "pPr");
    const style = pPr?.getElementsByTagNameNS(W, "pStyle")[0]?.getAttributeNS(W, "val") ?? pPr?.getElementsByTagNameNS(W, "pStyle")[0]?.getAttribute("w:val") ?? "";
    const ilvlEl = pPr?.getElementsByTagNameNS(W, "ilvl")[0];
    const ilvl = Number(ilvlEl?.getAttributeNS(W, "val") ?? ilvlEl?.getAttribute("w:val") ?? 0) || 0;
    if (/^(heading|judul|title)/i.test(style)) lines.push(`# ${text.trim()}`);
    else lines.push(`${"  ".repeat(ilvl)}${text.trim()}`);
  }
  return lines.join("\n");
}
