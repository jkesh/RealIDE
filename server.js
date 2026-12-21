import http from 'node:http'
import { readFile, mkdir, writeFile, realpath } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { createRuntime } from './runtime.js'

const root = await realpath(process.cwd())
const here = fileURLToPath(new URL('.', import.meta.url))
const home = process.env.REALIDE_HOME || path.join(homedir(), '.realide')
await mkdir(home, { recursive: true, mode: 0o700 })
const token = randomUUID(),
  bridge = randomUUID()
const clients = new Set()
function notify(event, data) {
  for (const client of clients)
    client.write('event: ' + event + '\ndata: ' + JSON.stringify(data) + '\n\n')
}
const ide = await createRuntime(
  home,
  root,
  notify,
  root === path.resolve(here) ? 'plugins/workbench.js' : '',
)
const assets = {
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.html': 'text/html',
  '.svg': 'image/svg+xml',
}
const server = http.createServer(async (req, res) => {
  try {
    if (req.headers.host !== address || (req.headers.origin && req.headers.origin !== url))
      throw Error('来源无效')
    const route = req.url
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; object-src 'none'",
    )
    if (req.method === 'GET' && route.startsWith('/events?')) {
      const clientId = route.slice(8)
      if (!/^[a-f0-9-]{36}$/.test(clientId)) throw Error('无效连接')
      res.writeHead(200, { 'Content-Type': 'text/event-stream' })
      clients.add(res)
      res.write('event: state\ndata: ' + JSON.stringify(ide.snapshot()) + '\n\n')
      req.on('close', () => {
        clients.delete(res)
        ide.mark(clientId, [])
      })
      return
    }
    if (req.method === 'GET') {
      const file = route === '/' ? '/index.html' : route
      if (!/^\/(?:dist\/)?[\w.-]+$/.test(file) || !assets[path.extname(file)]) throw Error('404')
      let data = await readFile(path.join(here, 'public', file), 'utf8')
      if (file === '/index.html')
        data = data
          .replace('TOKEN', token)
          .replace('INITIAL', () => JSON.stringify(ide.snapshot()).replaceAll('<', '\\u003c'))
      res.setHeader('Content-Type', assets[path.extname(file)] + '; charset=utf-8')
      return res.end(data)
    }
    const key = req.headers['x-realide']
    const mcp = key === bridge
    if (req.method !== 'POST' || (!mcp && key !== token)) throw Error('无权访问')
    const chunks = []
    let size = 0
    for await (const chunk of req) {
      if ((size += chunk.length) > 52 * 1024 * 1024) throw Error('请求过大')
      chunks.push(chunk)
    }
    const { name, args, id } = JSON.parse(Buffer.concat(chunks))
    const owner = req.headers['x-client']
    let result
    if (route === '/catalog')
      result = { tools: ide.catalog(), skills: ide.skills, project: ide.snapshot().id }
    else if (route === '/call') result = await ide.call(name, args, mcp ? 'mcp' : owner, id)
    else if (mcp) throw Error('仅限界面操作')
    else if (route === '/projects/create') result = await ide.createProject(id, args)
    else if (route === '/select') result = await ide.select(args.id, args.folder, args.workspace)
    else if (route === '/dirty' && id === ide.snapshot().id) result = ide.mark(owner, args.paths)
    else if (route === '/pick' && process.platform === 'darwin')
      result = (
        await promisify(execFile)('osascript', ['-e', 'POSIX path of (choose folder)'])
      ).stdout.trim()
    else throw Error('操作不可用')
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify(result))
  } catch (e) {
    res.writeHead(400)
    res.end(e.message)
  }
})
server.listen(Number(process.env.PORT ?? 4317), '127.0.0.1')
await new Promise((resolve) => server.once('listening', resolve))
const address = '127.0.0.1:' + server.address().port
const url = 'http://' + address
await writeFile(path.join(home, 'bridge.json'), JSON.stringify({ url, bridge }), { mode: 0o600 })
if (process.env.REALIDE_DESKTOP) {
  const { serveDesktop } = await import('./desktop/host.js')
  await serveDesktop(ide, url)
} else console.log(url)
