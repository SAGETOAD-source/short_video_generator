import {cp,mkdir,rm} from 'node:fs/promises';
const base = new URL('./', import.meta.url);
const at = (path) => new URL(path,base);
await rm(at('dist/'),{recursive:true,force:true});
await mkdir(at('dist/'));
await cp(at('src/'),at('dist/'),{recursive:true});
await cp(at('node_modules/@ffmpeg/ffmpeg/dist/esm/'),at('dist/codec/ffmpeg/'),{recursive:true});
await mkdir(at('dist/codec/core/'),{recursive:true});
for (const file of ['ffmpeg-core.js','ffmpeg-core.wasm']) {
  await cp(at(`node_modules/@ffmpeg/core/dist/esm/${file}`),at(`dist/codec/core/${file}`));
}
for (const pkg of ['core','ffmpeg']) {
  await cp(at(`node_modules/@ffmpeg/${pkg}/package.json`),at(`dist/codec/${pkg}/package-info.json`));
  for (const name of ['LICENSE','LICENSE.md','LICENSE.txt','README.md']) {
    try { await cp(at(`node_modules/@ffmpeg/${pkg}/${name}`),at(`dist/codec/${pkg}/${name}`)); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
}
console.log('ShortsCraft: static build ready; encoder loaded only when requested.');
