import { build } from 'esbuild'
import { mkdir, cp, writeFile } from 'node:fs/promises'
const dir = process.argv[2]
await mkdir(dir, { recursive: true })
for (const item of ['public', 'skills', 'plugins'])
  await cp(item, dir + '/' + item, { recursive: true })
await writeFile(dir + '/package.json', '{"type":"module"}')
await writeFile(
  dir + '/paths.json',
  JSON.stringify({ node: process.execPath, root: process.cwd() }),
)
await build({
  entryPoints: ['server.js'],
  outfile: dir + '/host.mjs',
  platform: 'node',
  format: 'esm',
  target: 'node24',
  bundle: true,
  minify: true,
  banner: {
    js: "import{createRequire as __createRequire}from 'node:module';const require=__createRequire(import.meta.url);",
  },
})
