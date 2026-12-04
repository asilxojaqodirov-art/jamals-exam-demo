import { cp, mkdir, readdir } from 'node:fs/promises';
for (const app of ['student','admin']) {
  await mkdir('dist/'+app, { recursive:true });
  for (const file of await readdir(app)) {
    await cp(app+'/'+file, 'dist/'+app+'/'+file);
  }
  for (const asset of ['ranking.js','ranking.css']) await cp('shared/'+asset,'dist/'+app+'/'+asset);
  await cp('node_modules/livekit-client/dist/livekit-client.esm.mjs','dist/'+app+'/livekit.mjs');
}
