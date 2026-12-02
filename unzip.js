// Minimal ZIP reader for the browser. Extracts .txt files from a WhatsApp export zip.
// Uses the built-in DecompressionStream, so no external library is needed.
(function (global) {
  async function inflate(bytes) {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  async function readZip(buffer) {
    const view = new DataView(buffer);
    const bytes = new Uint8Array(buffer);
    const dec = new TextDecoder('utf-8');

    // Find the End Of Central Directory record
    let eocd = -1;
    for (let i = buffer.byteLength - 22; i >= Math.max(0, buffer.byteLength - 65557); i--) {
      if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('Not a zip file');

    const count = view.getUint16(eocd + 10, true);
    let p = view.getUint32(eocd + 16, true);
    const out = [];

    for (let n = 0; n < count; n++) {
      if (view.getUint32(p, true) !== 0x02014b50) break;
      const method = view.getUint16(p + 10, true);
      const csize = view.getUint32(p + 20, true);
      const nlen = view.getUint16(p + 28, true);
      const xlen = view.getUint16(p + 30, true);
      const clen = view.getUint16(p + 32, true);
      const lho = view.getUint32(p + 42, true);
      const name = dec.decode(bytes.subarray(p + 46, p + 46 + nlen));
      p += 46 + nlen + xlen + clen;

      if (name.endsWith('/') || name.includes('__MACOSX') || !/\.(txt|js|json)$/i.test(name)) continue;

      // Local file header has its own name/extra lengths
      const lnlen = view.getUint16(lho + 26, true);
      const lxlen = view.getUint16(lho + 28, true);
      const start = lho + 30 + lnlen + lxlen;
      const data = bytes.subarray(start, start + csize);

      let content = null;
      if (method === 0) content = data;
      else if (method === 8) content = await inflate(data);
      if (!content) continue;

      out.push({ name: name.split('/').pop(), text: dec.decode(content) });
    }
    return out;
  }

  global.Unzip = { readZip };
})(window);
