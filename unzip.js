// Browser ZIP reader for text data in WhatsApp, X, and YouTube Music exports.
// Supports stored/deflated ZIP entries and ZIP64 central directories.
(function (global) {
  async function inflate(bytes) {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  async function readZip(buffer) {
    if (buffer.byteLength < 22) throw new Error('Not a zip file');
    const view = new DataView(buffer);
    const bytes = new Uint8Array(buffer);
    const dec = new TextDecoder('utf-8');

    // Find the End Of Central Directory record
    let eocd = -1;
    for (let i = buffer.byteLength - 22; i >= Math.max(0, buffer.byteLength - 65557); i--) {
      if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('Not a zip file');

    let count = view.getUint16(eocd + 10, true);
    let p = view.getUint32(eocd + 16, true);
    // ZIP64 stores the full entry count and central directory offset in its
    // locator and end record when the classic fields overflow.
    if (count === 0xffff || p === 0xffffffff) {
      const locator = eocd - 20;
      if (locator < 0 || view.getUint32(locator, true) !== 0x07064b50) {
        throw new Error('Invalid ZIP64 archive');
      }
      const zip64Offset = Number(view.getBigUint64(locator + 8, true));
      if (zip64Offset + 56 > buffer.byteLength || view.getUint32(zip64Offset, true) !== 0x06064b50) {
        throw new Error('Invalid ZIP64 archive');
      }
      count = Number(view.getBigUint64(zip64Offset + 32, true));
      p = Number(view.getBigUint64(zip64Offset + 48, true));
    }
    const out = [];

    for (let n = 0; n < count; n++) {
      if (p + 46 > buffer.byteLength) throw new Error('Invalid ZIP directory');
      if (view.getUint32(p, true) !== 0x02014b50) break;
      const method = view.getUint16(p + 10, true);
      let csize = view.getUint32(p + 20, true);
      const usize = view.getUint32(p + 24, true);
      const nlen = view.getUint16(p + 28, true);
      const xlen = view.getUint16(p + 30, true);
      const clen = view.getUint16(p + 32, true);
      let lho = view.getUint32(p + 42, true);
      const extraStart = p + 46 + nlen;
      const extraEnd = extraStart + xlen;
      if (extraEnd + clen > buffer.byteLength) throw new Error('Invalid ZIP directory');
      const name = dec.decode(bytes.subarray(p + 46, p + 46 + nlen));
      if (usize === 0xffffffff || csize === 0xffffffff || lho === 0xffffffff) {
        for (let x = extraStart; x + 4 <= extraEnd;) {
          const id = view.getUint16(x, true), size = view.getUint16(x + 2, true);
          const end = x + 4 + size;
          if (end > extraEnd) throw new Error('Invalid ZIP entry');
          if (id === 0x0001) {
            let q = x + 4;
            if (usize === 0xffffffff) q += 8;
            if (csize === 0xffffffff) { csize = Number(view.getBigUint64(q, true)); q += 8; }
            if (lho === 0xffffffff) lho = Number(view.getBigUint64(q, true));
            break;
          }
          x = end;
        }
      }
      p += 46 + nlen + xlen + clen;

      if (name.endsWith('/') || name.includes('__MACOSX') || !/\.(txt|js|json|csv|xml)$/i.test(name)) continue;

      // Local file header has its own name/extra lengths
      if (lho + 30 > buffer.byteLength || view.getUint32(lho, true) !== 0x04034b50) continue;
      const lnlen = view.getUint16(lho + 26, true);
      const lxlen = view.getUint16(lho + 28, true);
      const start = lho + 30 + lnlen + lxlen;
      if (start + csize > buffer.byteLength) throw new Error('Invalid ZIP entry');
      const data = bytes.subarray(start, start + csize);

      let content = null;
      if (method === 0) content = data;
      else if (method === 8) content = await inflate(data);
      else throw new Error(`ZIP compression method ${method} is not supported`);

      out.push({ name: name.split('/').pop(), text: dec.decode(content) });
    }
    return out;
  }

  global.Unzip = { readZip };
})(window);
