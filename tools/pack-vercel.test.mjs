import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { PNG } from 'pngjs';
import { packDeployment, packTexture } from './pack-vercel.mjs';

function texture(gray, opaque, gamma = 0) {
  const data = Buffer.alloc(64 * 64 * 4);
  for (let i = 0; i < data.length; i += 4) {
    const x = (i / 4) % 64, y = Math.floor(i / 256);
    data.set([x, gray ? x : y, gray ? x : 255, opaque ? 255 : y], i);
  }
  return PNG.sync.write({ width: 64, height: 64, data, gamma }, { filterType: 0 });
}

test('texture packing preserves every channel including RGB under transparency', () => {
  for (const gray of [true, false]) for (const opaque of [true, false]) {
    const original = texture(gray, opaque);
    const packed = packTexture(original);
    assert.ok(packed.length < original.length);
    assert.deepEqual(PNG.sync.read(packed).data, PNG.sync.read(original).data);
    assert.ok(packTexture(packed).length <= packed.length);
  }
  const withGamma = texture(false, true, 0.45455);
  assert.equal(packTexture(withGamma), withGamma);
});

test('keeps skin URLs and includes demo catalogs only with their preview page', t => {
  const dist = mkdtempSync(join(tmpdir(), 'rubik-pack-'));
  t.after(() => rmSync(dist, { recursive: true, force: true }));
  const folder = join(dist, 'assets', 'skins', 'sample');
  mkdirSync(folder, { recursive: true });
  const file = join(folder, 'map_u.png');
  const source = texture(false, true);
  writeFileSync(file, source);
  assert.throws(() => packDeployment(dist), /Missing web build/);
  writeFileSync(join(dist, 'index.html'), '');
  const preview = join(dist, 'skin-preview.html');
  writeFileSync(preview, '');
  const demo = join(dist, 'assets', 'blue-skin-demo.json');
  writeFileSync(demo, '{}');
  const { count, saved } = packDeployment(dist);
  assert.equal(count, 1);
  assert.equal(saved, source.length - readFileSync(file).length);
  assert.ok(existsSync(demo));
  rmSync(preview);
  packDeployment(dist);
  assert.ok(!existsSync(demo));
  assert.deepEqual(PNG.sync.read(readFileSync(file)).data, PNG.sync.read(source).data);
});
