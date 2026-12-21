import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { readdir, mkdtemp, writeFile, readFile, mkdir, rm, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { chromium } from 'playwright'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'

test('Cordis + Chrome + MCP stdio', { timeout: 60000 }, async (t) => {
  const tmp = await mkdtemp(path.join(tmpdir(), 'realide-'))
  const root = path.join(tmp, 'one'),
    second = path.join(tmp, 'two')
  await mkdir(root)
  await mkdir(second)
  const content = 'const message = "hello"\n'.repeat(1200)
  await writeFile(path.join(root, 'one.js'), content)
  await writeFile(path.join(root, 'two.js'), 'two')
  await writeFile(path.join(root, 'large.txt'), '中'.repeat(3 * 1024 * 1024))
  await writeFile(path.join(second, 'another.txt'), 'another')
  await symlink(second, path.join(root, 'link'))
  const env = { ...process.env, REALIDE_HOME: path.join(tmp, 'config'), PORT: '0' }
  const child = spawn(process.execPath, [path.resolve('server.js')], {
    env,
    cwd: root,
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  t.after(async () => {
    child.kill()
    await rm(tmp, { recursive: true, force: true })
  })
  const url = String((await once(child.stdout, 'data'))[0]).trim()
  const client = new Client({ name: 'realide-test', version: '1' })
  await client.connect(
    new StdioClientTransport({ command: process.execPath, args: [path.resolve('mcp.js')], env }),
  )
  t.after(() => client.close())
  const raw = (name, args = {}) => client.callTool({ name, arguments: args })
  async function call(name, args) {
    const result = await raw(name, args)
    assert.ok(!result.isError, result.content[0].text.slice(0, 100))
    return JSON.parse(result.content[0].text)
  }
  console.log((await client.listTools()).tools.length, 'MCP tools')
  assert.equal((await call('tools_find', { query: 'layout' })).length, 3)
  for (const path of ['../two/another.txt', 'link/another.txt', '/etc/hosts']) {
    assert.ok((await raw('file_read', { path })).isError)
  }
  const browser = await chromium.launch({ channel: 'chrome' })
  t.after(() => browser.close())
  const p = await browser.newPage()
  const errors = []
  p.on('pageerror', (e) => {
    errors.push(e)
    console.error(e)
  })
  p.setDefaultTimeout(4000)
  const start = performance.now()
  await p.goto(url)
  await p.waitForSelector('#tree [data-path="one.js"]')
  if (process.env.REALIDE_BENCH) {
    console.log('navigation through file tree (incl. Playwright) ms', performance.now() - start)
    const run = async (name) =>
      p.evaluate(async (name) => {
        const start = performance.now()
        document.querySelector('#tree [data-path="' + name + '"]').click()
        const times = {}
        return new Promise((resolve) => {
          function frame() {
            const visible = document.querySelector('.document:not([hidden])')
            if (visible?.textContent && !times.frame) times.frame = performance.now() - start
            if (visible?.querySelector('.cm-content') || (name === 'large.txt' && times.frame)) {
              times.editor = name === 'large.txt' ? null : performance.now() - start
              resolve(times)
            } else requestAnimationFrame(frame)
          }
          requestAnimationFrame(frame)
        })
      }, name)
    console.log('first 28KiB', await run('one.js'))
    const samples = []
    for (let i = 0; i < 20; i++) {
      await call('editor_close', { path: 'one.js' })
      await p.waitForSelector('.document', { state: 'detached' })
      samples.push(await run('one.js'))
    }
    for (const key of ['frame', 'editor']) {
      const sorted = samples.map((a) => a[key]).sort((a, b) => a - b)
      console.log(key, 'ms p50/p95', sorted[9], sorted[18])
    }
    console.log('9MiB preview', await run('large.txt'))
    await call('editor_close', { path: 'large.txt' })
  }
  await call('editor_open', { path: 'one.js' })
  await p.waitForSelector('.cm-content')
  await call('skill_apply', { name: 'focus' })
  await p.waitForSelector('#left', { state: 'hidden' })
  await call('layout_preset', { preset: 'mirrored' })
  await p.waitForSelector('main.mirror #left')
  await p.click('[data-action=skills]')
  await p.click('[data-skill=develop]')
  const first = await call('file_read', { path: 'one.js' })
  assert.equal(first.text, content)
  await p.locator('.cm-content').press('Control+Home')
  await p.keyboard.type('hello')
  await p.waitForSelector('.close:text("●")')
  await p.waitForFunction(() => document.querySelector('.close').textContent === '●')
  assert.ok(
    (await raw('file_save', { path: 'one.js', text: 'conflict', version: first.version })).isError,
  )
  await p.keyboard.press('Control+s')
  await p.waitForSelector('output:text("已保存")')
  assert.ok(
    (await readFile(path.join(root, 'one.js'), 'utf8')).includes('hellohello') ||
      (await readFile(path.join(root, 'one.js'), 'utf8')).length === content.length + 5,
  )
  assert.ok(
    (await raw('file_save', { path: 'one.js', text: 'conflict', version: first.version })).isError,
  )
  const current = await call('file_read', { path: 'one.js' })
  await call('file_save', { path: 'one.js', text: 'from MCP', version: current.version })
  await p.waitForSelector('.cm-content:has-text("from MCP")')
  const created = await call('file_create', { path: 'new.txt', text: 'new' })
  assert.ok(created.version)
  assert.ok((await raw('file_create', { path: 'new.txt', text: 'oops' })).isError)
  await p.waitForSelector('.cm-content:has-text("new")')
  await call('editor_close', { path: 'new.txt' })
  await p.click('[data-action=more]')
  await p.click('#menu [data-action=folder]')
  await p.fill('[name=workspace]', 'second')
  await p.fill('#folderPath', second)
  if (process.env.REALIDE_BENCH) {
    await Promise.all(
      Array.from({ length: 1000 }, (_, i) =>
        writeFile(path.join(second, 'item' + i + '.txt'), 'test'),
      ),
    )
    console.log(
      'switch to 1001 files first tree frame ms',
      await p.evaluate(
        () =>
          new Promise((resolve) => {
            const start = performance.now()
            document.querySelector('.primary').click()
            function frame() {
              if (document.querySelector('[data-path="another.txt"]'))
                resolve(performance.now() - start)
              else requestAnimationFrame(frame)
            }
            requestAnimationFrame(frame)
          }),
      ),
    )
  } else await p.click('.primary')
  await p.waitForSelector('[data-path="another.txt"]')
  assert.ok((await raw('project_info')).isError)
  await p.click('#workspace')
  await p.click('[data-project]:not(.on)')
  await p.waitForSelector('main.mirror .cm-content:has-text("from MCP")')
  await p.click('[data-action=more]')
  await p.click('#menu [data-action=newProject]')
  await p.fill('#folderPath', tmp)
  await p.fill('[name=name]', '../outside')
  await p.click('.primary')
  await p.waitForSelector('#error:has-text("项目名称")')
  await p.fill('[name=name]', 'two')
  await p.click('.primary')
  await p.waitForSelector('#error:has-text("已存在")')
  assert.equal(await readFile(path.join(second, 'another.txt'), 'utf8'), 'another')
  await p.fill('[name=name]', '中文 项目')
  await p.fill('[name=workspace]', '新工作区')
  await p.click('.primary')
  await p.waitForSelector('#workspace:has-text("中文 项目")')
  assert.deepEqual(await readdir(path.join(tmp, '中文 项目')), [])
  await p.click('#create')
  await p.fill('[name=path]', 'hello.txt')
  await p.click('.primary')
  await p.waitForSelector('.cm-content')
  await p.locator('.cm-content').press('a')
  await p.waitForSelector('.close:text("●")')
  await p.keyboard.press('Control+Shift+n')
  await p.fill('[name=name]', 'dirty-project')
  await p.click('.primary')
  await p.waitForSelector('#error:has-text("请先保存")')
  assert.ok(!(await readdir(tmp)).includes('dirty-project'))
  await p.click('[data-action=cancel]')
  await p.keyboard.press('Control+s')
  await p.waitForSelector('.close:text("●")', { state: 'detached' })
  assert.equal(await readFile(path.join(tmp, '中文 项目', 'hello.txt'), 'utf8'), 'a')
  await p.click('#workspace')
  await p.waitForSelector('#tree .group:has-text("新工作区")')
  assert.deepEqual(errors, [])
})
