// A minimal ZIP writer: files are stored without compression, which every unzip tool reads.
const TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});

function crc32(bytes) {
  let c = 0xffffffff;
  for (const b of bytes) c = TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// entries: [{ name, bytes: Uint8Array }]. Returns a Blob.
export function zip(entries) {
  const text = new TextEncoder();
  const parts = [], directory = [];
  let offset = 0;
  for (const { name, bytes } of entries) {
    const file = text.encode(name);
    // Shared by the local header and the directory: version, UTF-8 names, stored, no date, CRC, sizes.
    const common = new DataView(new ArrayBuffer(26));
    common.setUint16(0, 20, true);
    common.setUint16(2, 0x0800, true);
    common.setUint16(8, 0x21, true); // 1980-01-01
    common.setUint32(10, crc32(bytes), true);
    common.setUint32(14, bytes.length, true);
    common.setUint32(18, bytes.length, true);
    common.setUint16(22, file.length, true);
    const local = new DataView(new ArrayBuffer(4));
    local.setUint32(0, 0x04034b50, true);
    parts.push(local, common, file, bytes);
    const central = new DataView(new ArrayBuffer(6)), tail = new DataView(new ArrayBuffer(14));
    central.setUint32(0, 0x02014b50, true);
    central.setUint16(4, 20, true);
    tail.setUint32(10, offset, true);
    directory.push(central, common, tail, file);
    offset += 30 + file.length + bytes.length;
  }
  const size = directory.reduce((sum, p) => sum + p.byteLength, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, entries.length, true);
  end.setUint16(10, entries.length, true);
  end.setUint32(12, size, true);
  end.setUint32(16, offset, true);
  return new Blob([...parts, ...directory, end], { type: "application/zip" });
}
