import { Context } from '@deepseek-ai/cordis'
import { mkdirSync, readdirSync, readFileSync, existsSync } from 'node:fs'
import { stat, realpath, writeFile, rename } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import path from 'node:path'
import { homedir } from 'node:os'
import Ajv from 'ajv'

const validate = new Ajv()
const schema = (properties) => ({
  type: 'object',
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
})
const fields = {
  side: { type: 'string', enum: ['left', 'right'] },
  left: { type: 'boolean' },
  right: { type: 'boolean' },
  wrap: { type: 'boolean' },
  panel: { type: 'string', enum: ['files', 'find', 'projects'] },
  fontSize: { type: 'integer', minimum: 11, maximum: 24 },
  width: { type: 'integer', minimum: 170, maximum: 480 },
}
const validLayout = validate.compile({ ...schema(fields), required: [] })

export async function createRuntime(home, root, notify, first = '') {
  const ctx = new Context()
  const db = path.join(home, 'workspaces.json')
  const fresh = (root, workspace, active = '') => ({
    id: randomUUID(),
    compactUI: true,
    root,
    workspace,
    active,
    tabs: active ? [active] : [],
    dirty: [],
    layout: {
      side: 'left',
      left: true,
      right: false,
      panel: 'files',
      wrap: false,
      width: 235,
      fontSize: 14,
    },
  })
  const projects = existsSync(db) ? JSON.parse(readFileSync(db)) : []
  for (const p of projects) {
    p.dirty = []
    if (!p.compactUI) {
      p.layout.right = false
      if (p.layout.panel === 'projects') p.layout.panel = 'files'
      p.compactUI = true
    }
  }
  if (!projects.length) projects.push(fresh(root, '默认工作区', first))
  const project = () => projects[0]
  let writes = Promise.resolve()
  function persist() {
    const data = JSON.stringify(projects)
    writes = writes.catch(console.error).then(async () => {
      await writeFile(db + '.tmp', data, { mode: 0o600 })
      await rename(db + '.tmp', db)
    })
    return writes
  }
  await persist()
  const snapshot = () => ({
    ...project(),
    defaultParent: project().root === path.join(home, '未命名项目') ? homedir() : undefined,
    projects: projects.map(({ id, root, workspace, single }) => ({
      id,
      root,
      workspace,
      single,
      title: single || path.basename(root),
    })),
  })
  function update(changes) {
    Object.assign(project(), changes)
    notify('state', snapshot())
    if (!('dirty' in changes)) persist().catch(console.error)
    return { id: project().id, active: project().active, layout: project().layout }
  }
  async function select(id, folder, workspace, single) {
    let next = projects.find((p) => p.id === id)
    if (!next && folder) {
      const dir = await realpath(folder)
      if (!(await stat(dir)).isDirectory() || dir === '/') throw Error('无效项目')
      next = projects.find(
        (p) => p.root === dir && p.workspace === workspace && p.single === single,
      ) || { ...fresh(dir, workspace), single }
    }
    if (!next) throw Error('项目不存在')
    if (project().dirty.length) throw Error('请先保存编辑内容')
    if (projects.includes(next)) projects.splice(projects.indexOf(next), 1)
    projects.unshift(next)
    return update({})
  }
  async function createProject(id, { name, folder, workspace }) {
    name = name.trim()
    workspace = workspace.trim()
    if (!name || name === '.' || name === '..' || /[\\/:\x00-\x1f]/.test(name))
      throw Error('请输入有效的项目名称')
    if (!workspace) throw Error('请输入工作区名称')
    if (!path.isAbsolute(folder)) throw Error('请选择存放目录')
    const parent = await realpath(folder).catch(() => null)
    if (!parent) throw Error('存放目录不存在或无法访问')
    const dir = path.join(parent, name)
    if (project().id !== id) throw Error('项目已切换，请重试')
    if (project().dirty.length) throw Error('请先保存编辑内容')
    // Keep the final draft check, exclusive creation and activation in one turn.
    try {
      mkdirSync(dir)
    } catch (e) {
      if (e.code === 'EEXIST') throw Error('已存在同名文件或目录，请换一个名称')
      throw Error('无法创建项目，请检查存放目录和写入权限')
    }
    const next = fresh(dir, workspace)
    const stale = projects.findIndex(
      (p) => p.root === dir && p.workspace === workspace && !p.single,
    )
    if (stale >= 0) projects.splice(stale, 1)
    projects.unshift(next)
    const result = update({})
    await writes
    return result
  }
  const drafts = new Map()
  function mark(source, paths) {
    if (paths.length) drafts.set(source, paths)
    else drafts.delete(source)
    return update({ dirty: [...new Set([...drafts.values()].flat())] })
  }
  function blocked(file, source) {
    return [...drafts].some(([owner, paths]) => source !== owner && paths.includes(file))
  }
  const entries = new Map()
  const skills = readdirSync(new URL('./skills/', import.meta.url)).map((name) => {
    const raw = readFileSync(new URL('./skills/' + name + '/SKILL.md', import.meta.url), 'utf8')
    const layout = JSON.parse(raw.split('```json')[1].split('```')[0])
    if (!validLayout(layout)) throw Error(name)
    return { name, title: raw.match(/^description: (.+)$/m)[1], layout }
  })
  function tool(owner, name, description, properties, run) {
    const inputSchema = schema(properties)
    if (name === 'layout_set') inputSchema.required = []
    const check = validate.compile(inputSchema)
    owner.effect(() => {
      if (entries.has(name)) throw Error('重复工具 ' + name)
      entries.set(name, { name, description, inputSchema, check, run })
      return () => entries.delete(name)
    })
  }
  const catalog = () =>
    Array.from(entries.values(), ({ name, description, inputSchema }) => ({
      name,
      description,
      inputSchema,
    }))
  ctx.provide('ide', {
    tool,
    project,
    update,
    notify,
    skills,
    blocked,
    layout: {
      schema: fields,
      merge: (options) => ({ ...project().layout, ...options }),
    },
  })
  for (const filename of readdirSync(new URL('./plugins/', import.meta.url))) {
    if (filename.endsWith('.js'))
      await ctx.plugin(await import(new URL('./plugins/' + filename, import.meta.url)))
  }
  tool(ctx, 'tools_find', '按关键词发现工具', { query: { type: 'string' } }, ({ query }) =>
    catalog().filter((t) => (t.name + t.description).includes(query)),
  )
  tool(ctx, 'project_info', '读取当前项目与工作区', {}, () => {
    const { root, workspace, id } = project()
    return { root, workspace, id, single: project().single }
  })
  return {
    flush: () => writes,
    snapshot,
    update,
    mark,
    select,
    createProject,
    catalog,
    skills,
    async call(name, args, source, id) {
      if (id !== project().id) throw Error('当前项目已变化，请重新连接')
      const entry = entries.get(name)
      if (!entry || !entry.check(args)) throw Error('工具或参数无效')
      const { single } = project()
      if (single) {
        if (name === 'files_list') return [{ name: single, dir: false }]
        if (name === 'files_find')
          return single.toLowerCase().includes(args.query.toLowerCase()) ? [single] : []
        if (name === 'file_create' || ('path' in args && args.path !== single))
          throw Error('仅允许访问单独打开的文件')
      }
      return entry.run(args, source)
    },
  }
}
