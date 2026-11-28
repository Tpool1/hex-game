import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const output = new URL('dist/', root);
const paths = ['index.html', 'postgame-ad.html', 'src', 'assets', 'server', 'server.js'];

await mkdir(output, {recursive:true});
for (const name of paths) {
  await cp(new URL(name, root), new URL(name, output), {recursive:true});
}
const {name, version, type, engines} = JSON.parse(await readFile(new URL('package.json', root), 'utf8'));
await writeFile(new URL('package.json', output), JSON.stringify({
  name, version, type, engines, private:true, scripts:{start:'node server.js'}
}, null, 2) + '\n');
console.log('Built Brinewick into dist/. Start the deployable server with node dist/server.js.');
