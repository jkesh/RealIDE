import { createInterface } from 'node:readline'
import { realpath, stat } from 'node:fs/promises'
import path from 'node:path'

// Only the native host can request new filesystem scopes.
export async function openTarget(ide, filename) {
  const target = await realpath(filename)
  const meta = await stat(target)
  const { projects, workspace, id } = ide.snapshot()
  if (meta.isDirectory()) {
    const known = projects.find((p) => p.root === target && !p.single)
    return ide.select(known?.id, target, workspace)
  }
  if (!meta.isFile()) throw Error('请选择文件或文件夹')
  const known = projects.find((p) =>
    p.single ? path.join(p.root, p.single) === target : target.startsWith(p.root + path.sep),
  )
  if (known?.id !== id)
    await ide.select(known?.id, path.dirname(target), workspace, path.basename(target))
  const current = ide.snapshot()
  return ide.call(
    'editor_open',
    { path: path.relative(current.root, target) },
    'desktop',
    current.id,
  )
}

export async function serveDesktop(ide, url) {
  const reply = (value) => process.stdout.write(JSON.stringify(value) + '\n')
  let launch = true
  for await (const line of createInterface({ input: process.stdin })) {
    const { target, seq } = JSON.parse(line)
    let error
    try {
      if (target) await openTarget(ide, target)
    } catch (e) {
      error = e.message
    }
    const { root, active } = ide.snapshot()
    reply({
      seq,
      url: launch ? url : undefined,
      file: active ? path.join(root, active) : '',
      error,
    })
    launch = false
  }
  await ide.flush()
  process.exit()
}
