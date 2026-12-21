import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, writeFile, rm, realpath } from 'node:fs/promises'
import path from 'node:path'
import { tmpdir } from 'node:os'
import { createRuntime } from '../runtime.js'
import { openTarget } from '../desktop/host.js'

test('Finder files have narrow scope, projects preserve tabs and block dirty switches', async (t) => {
  const tmp = await realpath(await mkdtemp(path.join(tmpdir(), 'realide-scope-')))
  t.after(() => rm(tmp, { recursive: true, force: true }))
  const folder = path.join(tmp, 'folder'),
    single = path.join(tmp, 'note.txt')
  await mkdir(folder)
  await writeFile(single, 'note')
  await writeFile(path.join(tmp, 'other.txt'), 'other')
  await writeFile(path.join(folder, 'a.txt'), 'text')
  const ide = await createRuntime(tmp, folder, () => {})
  await openTarget(ide, single)
  const id = ide.snapshot().id
  const call = (name, args) => ide.call(name, args, 'mcp', id)
  assert.deepEqual(await call('files_list', { path: '.' }), [{ name: 'note.txt', dir: false }])
  assert.equal((await call('file_preview', { path: 'note.txt' })).text, 'note')
  await assert.rejects(call('file_read', { path: 'other.txt' }))
  await assert.rejects(call('file_create', { path: 'foo', text: 'a' }))
  ide.mark('ui', ['note.txt'])
  await assert.rejects(openTarget(ide, folder))
  ide.mark('ui', [])
  await openTarget(ide, folder)
  await assert.rejects(call('project_info', {}))
  await openTarget(ide, path.join(folder, 'a.txt'))
  assert.equal(ide.snapshot().active, 'a.txt')
  await openTarget(ide, single)
  assert.equal(ide.snapshot().id, id)
  await ide.flush()
})
