import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js'
import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'

const home = process.env.REALIDE_HOME || path.join(homedir(), '.realide')
// Prefer a live desktop, then the separately running web IDE.
async function connect() {
  for (const dir of [path.join(home, 'desktop'), home]) {
    try {
      const endpoint = JSON.parse(await readFile(path.join(dir, 'bridge.json')))
      if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(endpoint.url)) continue
      const result = await fetch(endpoint.url + '/catalog', {
        method: 'POST',
        headers: { 'x-realide': endpoint.bridge },
        body: '{}',
        signal: AbortSignal.timeout(1200),
      })
      if (result.ok) return { ...endpoint, ...(await result.json()) }
    } catch {}
  }
  throw Error('请先打开 RealIDE')
}
const { url, bridge, tools, project } = await connect()
async function request(route, body) {
  const response = await fetch(url + route, {
    method: 'POST',
    headers: { 'x-realide': bridge },
    body: JSON.stringify(body),
  })
  if (!response.ok) throw Error(await response.text())
  return response.json()
}

const server = new Server({ name: 'realide', version: '1.0.0' }, { capabilities: { tools: {} } })
server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools }))
server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
  try {
    const data = await request('/call', {
      name: params.name,
      args: params.arguments || {},
      id: project,
    })
    return { content: [{ type: 'text', text: JSON.stringify(data) }] }
  } catch (error) {
    return { isError: true, content: [{ type: 'text', text: error.message }] }
  }
})
await server.connect(new StdioServerTransport())
