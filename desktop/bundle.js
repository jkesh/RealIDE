import { build } from 'esbuild'
import { mkdir, cp, writeFile, readFile, readdir, copyFile } from 'node:fs/promises'
import path from 'node:path'

const dir = process.argv[2]
const helpers = path.join(dir, '../Helpers')
const text = (file) => readFile(file, 'utf8')
if (process.platform !== 'darwin' || process.versions.node.split('.')[0] !== '24')
  throw Error('使用 macOS 版 Node.js 24 构建')
await mkdir(helpers, { recursive: true })
await mkdir(dir, { recursive: true })
for (const item of ['public', 'skills', 'plugins'])
  await cp(item, dir + '/' + item, { recursive: true })
await writeFile(dir + '/package.json', '{"type":"module"}')
await copyFile(process.execPath, path.join(helpers, 'node'))
await copyFile('LICENSE', dir + '/LICENSE.txt')
const nodeLicense = path.resolve(process.execPath, '../../LICENSE')
const notices = ['Node.js ' + process.version + '\n' + (await text(nodeLicense))]
const { packages } = JSON.parse(await text('package-lock.json'))
for (const [folder, info] of Object.entries(packages)) {
  if (!folder || info.dev) continue
  const files = (await readdir(folder)).filter((f) => /^(licen[cs]e|notice|copying)(\.|$)/i.test(f))
  if (!files.length) throw Error('未找到第三方许可 ' + folder)
  notices.push(
    [
      folder.split('node_modules/').at(-1) + ' ' + info.version,
      ...(await Promise.all(files.map((f) => text(path.join(folder, f))))),
    ].join('\n'),
  )
}
await writeFile(dir + '/ThirdPartyNotices.txt', notices.join('\n\n' + '─'.repeat(64) + '\n\n'))
await build({
  entryPoints: { host: 'server.js', mcp: 'mcp.js' },
  outdir: dir,
  outExtension: { '.js': '.mjs' },
  platform: 'node',
  format: 'esm',
  target: 'node24',
  bundle: true,
  minify: true,
  banner: {
    js: "import{createRequire as __createRequire}from 'node:module';const require=__createRequire(import.meta.url);",
  },
})
