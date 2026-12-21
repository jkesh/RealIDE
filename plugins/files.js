import { writeFile, open, readdir, realpath, rename, unlink, stat, lstat } from 'node:fs/promises'
import { randomUUID, createHash } from 'node:crypto'
import path from 'node:path'

export const name = 'files'
export const inject = ['ide']
const file = { path: { type: 'string', minLength: 1 } }
const limit = 8 * 1024 * 1024
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex')

export async function resolveInside(root, relative) {
  const target = await realpath(path.resolve(root, relative))
  const back = path.relative(root, target)
  if (back === '..' || back.startsWith('../') || path.isAbsolute(relative))
    throw Error('路径超出项目范围')
  return target
}

async function read(root, relative, preview) {
  const target = await resolveInside(root, relative)
  if (!(await stat(target)).isFile()) throw Error('请选择普通文件')
  const handle = await open(target, 'r')
  try {
    const { size } = await handle.stat()
    if (!preview && size > limit) throw Error('超过 8 MiB，仅支持首屏预览')
    const bytes = Buffer.alloc(Math.min(size, preview ? 65536 : limit))
    let offset = 0
    while (offset < bytes.length) {
      const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset)
      if (!bytesRead) throw Error('读取期间文件发生了改变')
      offset += bytesRead
    }
    if (bytes.includes(0)) throw Error('不支持二进制文件')
    const partial = size > bytes.length
    const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes, {
      stream: partial,
    })
    return { text, partial, size, version: partial ? null : digest(bytes) }
  } finally {
    await handle.close()
  }
}

async function list(root, relative) {
  const entries = await readdir(await resolveInside(root, relative), { withFileTypes: true })
  return entries
    .filter((e) => (e.isFile() || e.isDirectory()) && e.name !== '.git')
    .map((e) => ({ name: e.name, dir: e.isDirectory() }))
    .sort((a, b) => b.dir - a.dir || a.name.localeCompare(b.name))
}

export function apply(ctx) {
  const { tool, project, update, notify } = ctx.ide
  tool(ctx, 'files_list', '浏览项目目录', file, (args) => list(project().root, args.path))
  tool(ctx, 'file_read', '读取 UTF-8 文本与版本', file, (args) =>
    read(project().root, args.path, false),
  )
  tool(ctx, 'file_preview', '读取前 64 KiB', file, (args) => read(project().root, args.path, true))

  tool(ctx, 'files_find', '按文件名搜索', { query: { type: 'string' } }, async ({ query }) => {
    const { root } = project()
    const queue = ['.'],
      results = []
    for (let i = 0; i < queue.length && i < 1500; i++) {
      for (const item of await list(root, queue[i]).catch(() => [])) {
        const key = path.join(queue[i], item.name)
        if (item.dir) {
          if (!['node_modules', 'dist', 'build', '.venv', 'target'].includes(item.name))
            queue.push(key)
        } else if (key.toLowerCase().includes(query.toLowerCase())) results.push(key)
        if (results.length === 100) return results
      }
    }
    return results
  })

  tool(ctx, 'editor_open', '在编辑器中打开文件', file, async (args) => {
    const p = project()
    const target = await resolveInside(p.root, args.path)
    if (!(await stat(target)).isFile()) throw Error('请选择普通文件')
    const active = path.relative(p.root, target)
    if (p !== project()) throw Error('项目已切换')
    return update({ active, tabs: [...new Set([...p.tabs, active])] })
  })
  tool(ctx, 'editor_close', '关闭已保存的标签', file, (args) => {
    const p = project()
    if (p.dirty.includes(args.path)) throw Error('存在未保存更改')
    const tabs = p.tabs.filter((t) => t !== args.path)
    return update({ tabs, active: p.active === args.path ? tabs.at(-1) || '' : p.active })
  })

  tool(
    ctx,
    'file_create',
    '在已有目录内新建 UTF-8 文件，不覆盖已有文件',
    {
      ...file,
      text: { type: 'string' },
    },
    async ({ path: relative, text }) => {
      const p = project()
      if (Buffer.byteLength(text) > limit || text.includes('\0')) throw Error('无效文本或文件过大')
      const parent = await resolveInside(p.root, path.dirname(relative))
      const target = path.join(parent, path.basename(relative))
      if (p !== project() || ['.', '..'].includes(path.basename(relative))) throw Error('路径无效')
      await writeFile(target, text, { flag: 'wx' })
      const active = path.relative(p.root, target)
      notify('created', { id: p.id, path: active })
      if (p === project()) update({ active, tabs: [...new Set([...p.tabs, active])] })
      return { path: active, version: digest(text) }
    },
  )

  const locks = new Set()
  tool(
    ctx,
    'file_save',
    '按版本保存已有文件，version 取自 file_read',
    {
      ...file,
      text: { type: 'string' },
      version: { type: 'string' },
    },
    async (args, source) => {
      const p = project()
      const target = await resolveInside(p.root, args.path)
      if (locks.has(target)) throw Error('正在保存')
      locks.add(target)
      const temp = target + '.' + randomUUID()
      try {
        const meta = await lstat(target)
        if (!meta.isFile() || meta.nlink !== 1 || !(meta.mode & 0o200))
          throw Error('不支持保存此文件')
        if (Buffer.byteLength(args.text) > limit || args.text.includes('\0'))
          throw Error('无效文本或文件过大')
        const out = await open(temp, 'wx', meta.mode & 0o777)
        try {
          await out.writeFile(args.text)
        } finally {
          await out.close()
        }
        const current = await read(p.root, args.path, false)
        if (current.version !== args.version) throw Error('磁盘文件已变化，拒绝覆盖')
        if (p !== project() || ctx.ide.blocked(path.relative(p.root, target), source))
          throw Error('项目已切换或编辑器存在未保存内容')
        await rename(temp, target)
        const version = digest(args.text)
        notify('saved', { id: p.id, path: path.relative(p.root, target), version, source })
        return { version }
      } finally {
        locks.delete(target)
        await unlink(temp).catch(() => {})
      }
    },
  )
}
