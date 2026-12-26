/* Removes from a variable woff2 every outline variation that follows ONE axis,
 * and nothing else: glyphs, spacing, names and the axis list stay as they were.
 * At that axis's default those variations are multiplied by zero, so the font
 * draws the same outlines there from fewer bytes. Away from the default the
 * outlines no longer change, so a file is cut only on an axis nothing sets.
 * ATTRIBUTION.md records the file made with it and how to make it again.
 *
 *   node scripts/drop-font-axis.mjs original.woff2 smaller.woff2 wdth */
import { readFileSync, writeFileSync } from 'node:fs';
import { brotliCompressSync, brotliDecompressSync, constants } from 'node:zlib';
import { pathToFileURL } from 'node:url';

/* The woff2 numbers for the tables this reads; any other tag is carried through. */
const tags = { 10: 'glyf', 11: 'loca', 47: 'fvar', 48: 'gvar' };

const readBase128 = (bytes, at) => {
  let value = 0;
  for (;;) {
    const byte = bytes[at++];
    value = value * 128 + (byte & 127);
    if (!(byte & 128)) return [value, at];
  }
};
const writeBase128 = (value) => {
  const out = [value & 127];
  for (let rest = value >>> 7; rest; rest >>>= 7) out.unshift((rest & 127) | 128);
  return Buffer.from(out);
};

/* The length of the packed point numbers a glyph's variations share. */
const sharedPointsLength = (data, start) => {
  let at = start;
  let count = data[at++];
  if (count & 128) count = ((count & 127) << 8) | data[at++];
  for (let seen = 0; seen < count; ) {
    const control = data[at++];
    const run = (control & 127) + 1;
    at += run * (control & 128 ? 2 : 1);
    seen += run;
  }
  return at - start;
};

const dropFromGvar = (gvar, axis, axisCount) => {
  const sharedCount = gvar.readUInt16BE(6);
  const sharedStart = gvar.readUInt32BE(8);
  const glyphs = gvar.readUInt16BE(12);
  const flags = gvar.readUInt16BE(14);
  const dataStart = gvar.readUInt32BE(16);
  const offset = (glyph) =>
    dataStart + (flags & 1 ? gvar.readUInt32BE(20 + glyph * 4) : gvar.readUInt16BE(20 + glyph * 2) * 2);
  let kept = 0;
  let dropped = 0;
  const out = [];
  for (let glyph = 0; glyph < glyphs; glyph += 1) {
    const data = gvar.subarray(offset(glyph), offset(glyph + 1));
    const headers = [];
    const deltas = [];
    if (data.length > 0) {
      const packed = data.readUInt16BE(0);
      const deltasStart = data.readUInt16BE(2);
      const shared = packed & 0x8000 ? sharedPointsLength(data, deltasStart) : 0;
      let header = 4;
      let delta = deltasStart + shared;
      for (let tuple = 0; tuple < (packed & 0xfff); tuple += 1) {
        const size = data.readUInt16BE(header);
        const index = data.readUInt16BE(header + 2);
        const ownPeak = index & 0x8000 ? axisCount * 2 : 0;
        const peak = ownPeak
          ? data.readInt16BE(header + 4 + axis * 2)
          : gvar.readInt16BE(sharedStart + ((index & 0xfff) * axisCount + axis) * 2);
        /* An intermediate region can reach across the default, where it would
           not be zero: refused rather than reasoned about. */
        if (peak !== 0 && index & 0x4000) throw new Error(`glyph ${glyph} has an intermediate region on this axis`);
        const length = 4 + ownPeak + (index & 0x4000 ? axisCount * 4 : 0);
        if (peak === 0) {
          headers.push(data.subarray(header, header + length));
          deltas.push(data.subarray(delta, delta + size));
          kept += 1;
        } else {
          dropped += 1;
        }
        header += length;
        delta += size;
      }
      if (headers.length > 0) {
        const head = Buffer.alloc(4);
        head.writeUInt16BE((packed & 0x8000) | headers.length, 0);
        head.writeUInt16BE(4 + headers.reduce((sum, part) => sum + part.length, 0), 2);
        const body = Buffer.concat([head, ...headers, data.subarray(deltasStart, deltasStart + shared), ...deltas]);
        out.push(body.length % 2 ? Buffer.concat([body, Buffer.alloc(1)]) : body);
        continue;
      }
    }
    out.push(Buffer.alloc(0));
  }
  const offsets = Buffer.alloc((glyphs + 1) * 4);
  let at = 0;
  out.forEach((part, glyph) => {
    at += part.length;
    offsets.writeUInt32BE(at, (glyph + 1) * 4);
  });
  const sharedTuples = gvar.subarray(sharedStart, sharedStart + sharedCount * axisCount * 2);
  const head = Buffer.from(gvar.subarray(0, 20));
  head.writeUInt16BE(flags | 1, 14);
  head.writeUInt32BE(20 + offsets.length, 8);
  head.writeUInt32BE(20 + offsets.length + sharedTuples.length, 16);
  return { gvar: Buffer.concat([head, offsets, sharedTuples, ...out]), kept, dropped };
};

export const dropAxis = (font, axisTag) => {
  const count = font.readUInt16BE(12);
  const tables = [];
  let at = 48;
  for (let index = 0; index < count; index += 1) {
    const start = at;
    const flags = font[at++];
    if ((flags & 63) === 63) at += 4;
    const tag = tags[flags & 63];
    const name = font.subarray(start, at);
    let original;
    [original, at] = readBase128(font, at);
    let length = original;
    /* glyf and loca are transformed unless they say 3, every other table only if it says so. */
    const transformed = tag === 'glyf' || tag === 'loca' ? flags >> 6 !== 3 : flags >> 6 !== 0;
    if (transformed) [length, at] = readBase128(font, at);
    tables.push({ name, tag, original, length, transformed });
  }
  const data = brotliDecompressSync(font.subarray(at, at + font.readUInt32BE(20)));
  let from = 0;
  for (const table of tables) {
    table.data = data.subarray(from, from + table.length);
    from += table.length;
  }
  const fvar = tables.find((table) => table.tag === 'fvar').data;
  const axisCount = fvar.readUInt16BE(8);
  const axes = Array.from({ length: axisCount }, (_, index) => {
    const record = fvar.readUInt16BE(4) + index * fvar.readUInt16BE(10);
    return fvar.toString('latin1', record, record + 4);
  });
  if (!axes.includes(axisTag)) throw new Error(`the font has no ${axisTag} axis, only ${axes}`);
  const table = tables.find((entry) => entry.tag === 'gvar');
  const { gvar, kept, dropped } = dropFromGvar(table.data, axes.indexOf(axisTag), axisCount);
  Object.assign(table, { data: gvar, original: gvar.length, length: gvar.length });

  const directory = Buffer.concat(
    tables.flatMap((entry) => [
      entry.name,
      writeBase128(entry.original),
      ...(entry.transformed ? [writeBase128(entry.length)] : []),
    ])
  );
  const packed = brotliCompressSync(Buffer.concat(tables.map((entry) => entry.data)), {
    params: {
      [constants.BROTLI_PARAM_QUALITY]: 11,
      [constants.BROTLI_PARAM_MODE]: constants.BROTLI_MODE_FONT,
      [constants.BROTLI_PARAM_LGWIN]: 24,
    },
  });
  const unpadded = 48 + directory.length + packed.length;
  const padding = Buffer.alloc((4 - (unpadded % 4)) % 4);
  const head = Buffer.from(font.subarray(0, 48));
  head.writeUInt32BE(unpadded + padding.length, 8);
  head.writeUInt32BE(12 + 16 * count + tables.reduce((sum, entry) => sum + Math.ceil(entry.original / 4) * 4, 0), 16);
  head.writeUInt32BE(packed.length, 20);
  head.fill(0, 28, 48);
  return { font: Buffer.concat([head, directory, packed, padding]), kept, dropped };
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [, , input, output, axis] = process.argv;
  const result = dropAxis(readFileSync(input), axis);
  writeFileSync(output, result.font);
  console.log(`${result.kept} variations kept, ${result.dropped} dropped, ${result.font.length} bytes`);
}
