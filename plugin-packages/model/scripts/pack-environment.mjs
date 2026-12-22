import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const [input, output, name = 'environment'] = process.argv.slice(2);
const data = await readFile(input);
const magic = Buffer.from([0x86, 0x16, 0x87, 0x96, 0xf6, 0xd6, 0x96, 0x36]);

if (!data.subarray(0, 8).equals(magic)) { throw new Error('Invalid environment archive.'); }
const headerEnd = data.indexOf(0, 8);
const header = JSON.parse(data.toString('utf8', 8, headerEnd));

if (header.version > 2 || (header.imageType && header.imageType !== 'image/png')) {
  throw new Error('Expected a version 1 or 2 PNG environment archive.');
}
await mkdir(output, { recursive: true });
const id = value => createHash('sha256').update(`${name}/${value}`).digest('hex').slice(0, 32);
const mipmaps = [];

for (const [index, mip] of header.specular.mipmaps.entries()) {
  const level = Math.floor(index / 6);
  (mipmaps[level] ??= []).push([20, [0, mip.position, mip.length]]);
}

const sphericalPolynomial = Object.fromEntries(['x', 'y', 'z', 'xx', 'yy', 'zz', 'yz', 'zx', 'xy'].map(key => [key, header.irradiance[key]]));
const textures = [{
  id: id('texture'), name, dataType: 'Texture', target: 34067,
  isRGBD: true, flipY: true, premultiplyAlpha: false, generateMipmap: false,
  minFilter: 9987, magFilter: 9729, wrapS: 33071, wrapT: 33071,
  mipmaps,
  environment: {
    lodGenerationScale: header.specular.lodGenerationScale,
    lodGenerationOffset: 0,
    sphericalPolynomial,
  },
}];

const bins = [{ id: id('bin'), dataType: 'BinaryAsset', url: `${name}.bin` }];

await writeFile(join(output, `${name}.bin`), data.subarray(headerEnd + 1));
await writeFile(join(output, `${name}.json`), JSON.stringify({ bins, textures }, null, 2) + '\n');
