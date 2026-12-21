import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'

const home = await mkdtemp(tmpdir() + '/realide-bench-')
try {
  for (const filename of ['first', 'second'])
    await writeFile(
      home + '/' + filename + '.txt',
      ('RealIDE desktop ' + filename + '\n').repeat(1500),
    )
  const env = {
    ...process.env,
    REALIDE_AUTOQUIT: '1',
    REALIDE_TRACE: '1',
    REALIDE_TEST_HOME: home + '/state',
    REALIDE_TEST_FILE: home + '/first.txt',
    REALIDE_TEST_SECOND: home + '/second.txt',
  }
  const start = performance.now()
  const app = spawn('out/RealIDE.app/Contents/MacOS/RealIDE', [], {
    env,
    stdio: ['ignore', 'pipe', 'inherit'],
    timeout: 10000,
  })
  const done = new Promise((resolve) => app.once('exit', resolve))
  const log = []
  for await (const line of createInterface({ input: app.stdout })) {
    const now = performance.now() - start
    log.push(line)
    console.log(now.toFixed(1).padStart(7) + ' ms from spawn | ' + line)
  }
  assert.equal(await done, 0)
  assert.ok(log.filter((line) => line.includes('native text drawn')).length >= 2)
  assert.equal(log.filter((line) => line.includes('workbench ready')).length, 2)
  assert.ok(log.some((line) => line.includes('web editor 1')))
  assert.ok(!log.some((line) => line.includes('JS error')))
} finally {
  await rm(home, { recursive: true, force: true })
}
