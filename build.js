import { cp, mkdir, readdir } from 'node:fs/promises';
for (const app of ['student','admin']) {
  await mkdir('dist/'+app, { recursive:true });
  for (const file of await readdir(app)) {
    await cp(app+'/'+file, 'dist/'+app+'/'+file);
  }
}
