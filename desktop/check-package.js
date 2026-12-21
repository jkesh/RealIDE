import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, readFile, rm, realpath } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import assert from 'node:assert/strict'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { setTimeout as delay } from 'node:timers/promises'

const exe = await realpath(
  path.join(process.argv[2] || 'out/RealIDE.app', 'Contents/MacOS/RealIDE'),
)
const home = await realpath(await mkdtemp(path.join(tmpdir(), 'RealIDE smoke ')))
const state = path.join(home, 'desktop')
const env = {
  HOME: home,
  PATH: '/usr/bin:/bin',
  REALIDE_TEST_HOME: state,
  REALIDE_HOME: home,
  REALIDE_TRACE: '1',
}
const app = spawn(exe, [], { cwd: home, env, stdio: ['ignore', 'pipe', 'inherit'] })
let trace = ''
app.stdout.on('data', (data) => (trace += data))
const client = new Client({ name: 'packaged-app-test', version: '1' })
async function waitFor(text) {
  for (let i = 0; i < 160; i++) {
    if (trace.includes(text)) return
    if (app.exitCode !== null) break
    await delay(100)
  }
  throw Error(trace + ' missing ' + text)
}
try {
  await waitFor('workbench ready')
  await client.connect(new StdioClientTransport({ command: exe, args: ['--mcp'], cwd: home, env }))
  const tools = await client.listTools()
  assert.ok(tools.tools.length >= 16)
  async function call(name, args = {}) {
    const response = await client.callTool({ name, arguments: args })
    assert.ok(!response.isError, response.content[0].text)
    return JSON.parse(response.content[0].text)
  }
  const project = await call('project_info')
  assert.ok(project.root.startsWith(state + '/'))
  await call('file_create', { path: '独立运行.js', text: 'const test=1' })
  await waitFor('web editor 1')
  const { version } = await call('file_read', { path: '独立运行.js' })
  await call('file_save', { path: '独立运行.js', text: 'const test=2', version })
  assert.equal(await readFile(path.join(project.root, '独立运行.js'), 'utf8'), 'const test=2')
  await call('skill_apply', { name: 'focus' })
  assert.equal((await call('layout_get')).left, false)
  assert.ok(!trace.includes('JS error'))
  console.log('Standalone launch, ' + tools.tools.length + ' MCP tools, file edit and skill OK')
} finally {
  await client.close()
  if (app.exitCode === null && app.signalCode === null) {
    const end = once(app, 'exit')
    app.kill()
    await end
  }
  await rm(home, { recursive: true, force: true })
}
