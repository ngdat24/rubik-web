import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { constants } from 'node:zlib';
import { PNG } from 'pngjs';

// pngjs does not retain ancillary chunks. Leave profiles, metadata, animation
// and non-8-bit formats untouched, including any future additions to the skins.
function plainTexture(bytes) {
  if (bytes[24] !== 8 || ![2, 6].includes(bytes[25]) || bytes[28] !== 0) return false;
  for (let pos = 8; pos + 12 <= bytes.length; pos += 12 + bytes.readUInt32BE(pos)) {
    const type = bytes.toString('latin1', pos + 4, pos + 8);
    if (type === 'IEND') return pos + 12 === bytes.length;
    if (type !== 'IHDR' && type !== 'IDAT') return false;
  }
  return false;
}

export function packTexture(bytes) {
  if (!plainTexture(bytes)) return bytes;
  const image = PNG.sync.read(bytes);
  let opaque = true;
  let gray = true;
  const { data } = image;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] !== 255) opaque = false;
    if (data[i] !== data[i + 1] || data[i] !== data[i + 2]) gray = false;
    if (!opaque && !gray) break;
  }
  const packed = PNG.sync.write(image, {
    colorType: (gray ? 0 : 2) + (opaque ? 0 : 4),
    filterType: 4, // Paeth predictor for adjacent texels
    // The large RGB face maps account for most of the deployment. Avoid the
    // much higher build cost of levels 8 and 9 or a second compression pass.
    deflateLevel: opaque && !gray && image.width * image.height >= 768 * 768 ? 7 : 6,
    deflateStrategy: constants.Z_FILTERED,
  });
  if (packed.length >= bytes.length) return bytes;
  const check = PNG.sync.read(packed);
  if (check.width !== image.width || check.height !== image.height || !check.data.equals(data)) {
    throw new Error('PNG round-trip changed texture pixels');
  }
  return packed;
}

// Run only on Vite's output. Keep original skin URLs used by the live catalog.
export function packDeployment(dist) {
  const skins = join(dist, 'assets', 'skins');
  if (!existsSync(join(dist, 'index.html')) || !existsSync(skins)) {
    throw new Error('Missing web build output');
  }
  if (!existsSync(join(dist, 'skin-preview.html'))) {
    for (const name of ['white-skin-demo.json', 'blue-skin-demo.json']) {
      rmSync(join(dist, 'assets', name), { force: true });
    }
  }
  let saved = 0;
  let count = 0;
  for (const name of readdirSync(skins, { recursive: true })) {
    if (!name.endsWith('.png')) continue;
    const file = join(skins, name);
    const original = readFileSync(file);
    const packed = packTexture(original);
    if (packed === original) continue;
    writeFileSync(file, packed);
    saved += original.length - packed.length;
    count++;
  }
  return { count, saved };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { count, saved } = packDeployment(fileURLToPath(new URL('../apps/web/dist/', import.meta.url)));
  console.log(`Packed ${count} skin textures, saved ${saved} bytes`);
}
