import { cp, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
for (const app of ['student','admin']) {
  await mkdir('dist/'+app, { recursive:true });
  for (const file of await readdir(app)) {
    await cp(app+'/'+file, 'dist/'+app+'/'+file,{recursive:true});
  }
  for (const asset of ['ranking.js','ranking.css','monitoring.js']) await cp('shared/'+asset,'dist/'+app+'/'+asset);
  await cp('node_modules/livekit-client/dist/livekit-client.esm.mjs','dist/'+app+'/livekit.mjs');
}

const studentFiles=(await readdir('student')).filter(file=>file.endsWith('.js')||file.endsWith('.css')||file.endsWith('.html')).sort();
const versionHash=createHash('sha256');
for(const file of studentFiles)versionHash.update(await readFile('student/'+file));
await writeFile('dist/student/version.json',JSON.stringify({version:versionHash.digest('hex')}));

await cp('node_modules/@mediapipe/tasks-vision/vision_bundle.mjs','dist/student/vision.mjs');
await cp('node_modules/@mediapipe/tasks-vision/wasm','dist/student/vision-wasm',{recursive:true});
