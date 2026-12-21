import icons from './dist/icons.js'

const $ = (id) => document.getElementById(id)
const esc = (s) =>
  String(s)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
const icon = (key, size = 16, cls = '') =>
  '<svg class="' +
  cls +
  '" width="' +
  size +
  '" height="' +
  size +
  '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' +
  icons[key] +
  '</svg>'
const btn = (key, title, action, cls = '', size = 16) =>
  '<button type="button" class="' +
  cls +
  '" title="' +
  title +
  '" aria-label="' +
  title +
  '" data-action="' +
  action +
  '">' +
  icon(key, size) +
  '</button>'
const base = (path) => path.split('/').pop()
let state = JSON.parse($('initial').textContent)
const visibleCount = new Map(),
  docs = new Map(),
  expanded = new Set(['.']),
  directories = new Map()
let catalog,
  skillMode = false,
  lastPanel,
  lastActive,
  toastTimer,
  treeVersion = 0
const dialog = document.querySelector('dialog')
const clientId = crypto.randomUUID()
const token = $('initial').dataset.key
const output = document.querySelector('output')
function toast(message) {
  output.textContent = message
  output.hidden = false
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => (output.hidden = true), 3500)
}
window.onunhandledrejection = (e) => toast(e.reason.message)
async function post(route, args = {}, name = '', id = state.id) {
  const r = await fetch('/' + route, {
    method: 'POST',
    headers: { 'x-realide': token, 'x-client': clientId },
    body: JSON.stringify({ name, args, id }),
  })
  if (!r.ok) throw Error(await r.text())
  return r.json()
}
const call = (name, args, id) => post('call', args, name, id)
const setLayout = (args) => call('layout_set', args)
const titles = { files: '资源管理器', find: '搜索文件', projects: '工作区' }
const lang = {
  js: 'JavaScript',
  ts: 'TypeScript',
  md: 'Markdown',
  json: 'JSON',
  html: 'HTML',
  css: 'CSS',
  py: 'Python',
  rs: 'Rust',
  go: 'Go',
}
function fileIcon(path) {
  const ext = base(path).split('.').pop()
  const info = {
    js: ['JS', '#c09008'],
    ts: ['TS', '#2973cb'],
    css: ['#', '#8060cb'],
    md: ['M↓', '#357bbc'],
    py: ['Py', '#2583be'],
    json: ['{}', '#a07c23'],
    html: ['<>', '#d26139'],
    svg: ['◇', '#bc4c8d'],
  }
  if (info[ext])
    return '<span class="badge" style="color:' + info[ext][1] + '">' + info[ext][0] + '</span>'
  return icon('FileText', 15)
}
function renderFrame() {
  const l = state.layout
  document.documentElement.style.setProperty('--width', l.width + 'px')
  document.documentElement.style.setProperty('--font', l.fontSize + 'px')
  document.body.classList.toggle('mirrored', l.side === 'right')
  document.querySelector('main').classList.toggle('mirror', l.side === 'right')
  document.body.classList.toggle('collapsed', !l.left)
  $('left').hidden = !l.left || (mobile.matches && !mobileDrawer && !!state.active)
  $('right').hidden = !l.right
  if (l.right && !$('filter')) {
    renderTools()
    post('catalog').then((data) => {
      catalog = data
      groups()
    })
  }
  $('workspace').title = state.workspace + ' · ' + state.root
  $('workspace').innerHTML =
    '<span class="ellipsis">' +
    esc(state.single ? '单文件' : base(state.root)) +
    '</span>' +
    icon('ChevronDown', 13)
  $('toggle').innerHTML = icon(l.side === 'right' ? 'PanelRight' : 'PanelLeft', 17)
  $('toggle').setAttribute('aria-expanded', !$('left').hidden)
  $('create').innerHTML = icon('Plus', 16)
  $('create').hidden = !!state.single || !l.left
  $('headbuttons').innerHTML =
    btn('Search', '查找文件 ⌘P', 'quick', '', 17) +
    btn('Blocks', 'MCP 与 Skills', 'right', l.right ? 'on' : '', 17) +
    btn('Ellipsis', '更多', 'more', '', 18)
  $('headbuttons')
    .querySelector('[data-action=more]')
    .setAttribute('aria-expanded', !$('menu').hidden)
  $('menu').innerHTML = [
    ['FolderPlus', '新建项目', 'newProject'],
    ['FolderOpen', '打开项目', 'folder'],
    ['RefreshCw', '刷新文件树', 'refresh'],
    ['WrapText', '自动换行', 'wrap'],
    ['Settings2', '编辑器设置', 'settings'],
  ]
    .map(
      ([key, label, action]) =>
        '<button data-action="' +
        action +
        '">' +
        icon(key, 15) +
        label +
        (action === 'wrap' && l.wrap ? icon('Check', 14, 'push') : '') +
        '</button>',
    )
    .join('')
  $('leftHead').hidden = l.panel === 'files'
  $('leftHead').innerHTML = btn('ChevronLeft', '返回文件树', 'files') + titles[l.panel]
  if (lastPanel !== l.panel && l.left) renderPanel()
  if (l.left) lastPanel = l.panel
  for (const [key, tab] of docs) {
    if (!state.tabs.includes(key)) {
      tab.editor?.dispose()
      tab.node.remove()
      docs.delete(key)
    } else tab.node.hidden = key !== state.active
  }
  renderTabs()
  const path = state.active
  const tab = docs.get(path)
  if (path && !tab) {
    load(path, pending.get(path))
    pending.delete(path)
  } else if (tab) {
    if (tab.editor && tab.wrap !== l.wrap) {
      tab.wrap = l.wrap
      tab.editor.wrap(l.wrap)
    }
    tab.editor?.view.requestMeasure()
  } else
    $('stage').innerHTML =
      '<div class="empty"><button data-action="quick">查找文件 <kbd>⌘ P</kbd></button><button data-action="folder">打开项目</button></div>'
  if (path) $('stage').querySelector('.empty:not(.document)')?.remove()
  if (path !== lastActive) {
    const parts = path.split('/')
    parts.pop()
    let parent = ''
    for (const part of parts) {
      parent = parent ? parent + '/' + part : part
      expanded.add(parent)
    }
    if (
      l.panel === 'files' &&
      l.left &&
      !Array.from($('tree').querySelectorAll('[data-path]')).some((el) => el.dataset.path === path)
    )
      renderTree()
    $('tabs').querySelector('.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    lastActive = path
  }
  position()
  signalReady()
}
function position() {
  const tab = docs.get(state.active)
  $('position').textContent =
    tab?.message || (tab ? '行 ' + (tab.line || 1) + '，列 ' + (tab.col || 1) : '')
}
function renderTabs() {
  const path = state.active
  document.title = (path ? base(path) + ' — ' : '') + base(state.root) + ' · RealIDE'
  $('tabs').innerHTML = state.tabs
    .map(
      (t) =>
        '<button class="tab ' +
        (t === path ? 'active' : '') +
        '" data-path="' +
        esc(t) +
        '" title="' +
        esc(t) +
        '">' +
        fileIcon(t) +
        '<span class="ellipsis">' +
        esc(base(t)) +
        '</span><span class="close" title="关闭">' +
        (docs.get(t)?.dirty ? '●' : icon('X', 14)) +
        '</span></button>',
    )
    .join('')
  $('language').textContent = path ? lang[path.split('.').pop()] || '纯文本' : ''
  document
    .querySelectorAll('#tree [data-path]')
    .forEach((el) => el.classList.toggle('on', el.dataset.path === path))
}
const native = window.webkit?.messageHandlers?.workbench
function signalReady() {
  if (!native) return
  const tab = docs.get(state.active)
  if (
    state.active &&
    !tab?.editor &&
    !tab?.message?.startsWith('只读') &&
    tab?.message !== '读取失败'
  )
    return
  const file = state.active ? state.root + '/' + state.active : ''
  requestAnimationFrame(() => native.postMessage({ file, editable: !!tab?.editor }))
}
function dirty() {
  native?.postMessage({ dirty: [...docs.values()].some((t) => t.dirty) })
  renderTabs()
  return post('dirty', { paths: [...docs.values()].filter((t) => t.dirty).map((t) => t.path) })
}
window.onbeforeunload = (e) => {
  if ([...docs.values()].some((t) => t.dirty)) {
    e.preventDefault()
    e.returnValue = true
  }
}
async function load(path, preloaded) {
  const node = document.createElement('div')
  node.className = 'document'
  $('stage').append(node)
  const tab = { node, path, message: '读取中…' }
  docs.set(path, tab)
  const id = state.id,
    current = () => docs.get(path) === tab
  try {
    let data = await (preloaded || call('file_preview', { path }, id))
    if (!current()) return
    const pre = document.createElement('pre')
    pre.textContent = data.text.slice(0, 65536)
    node.append(pre)
    tab.message = data.size > 8388608 ? '只读 · 前 64 KiB' : '正在加载编辑器'
    position()
    if (data.size > 8388608) return signalReady()
    const ready = import('./dist/editor.js')
    if (data.partial) data = await call('file_read', { path }, id)
    if (data.size > 262144)
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    const { mount } = await ready
    if (!current()) return
    const top = pre.scrollTop
    Object.assign(tab, data, { message: '', wrap: state.layout.wrap })
    pre.remove()
    tab.editor = mount(
      node,
      tab,
      () => {
        if (!tab.dirty) {
          tab.dirty = true
          dirty()
        }
      },
      (line, col) => {
        tab.line = line
        tab.col = col
        position()
      },
    )
    tab.editor.wrap(tab.wrap)
    tab.editor.view.scrollDOM.scrollTop = top
    position()
  } catch (e) {
    if (!current()) return
    node.textContent = e.message
    node.classList.add('empty')
    tab.message = '读取失败'
    position()
  } finally {
    if (current()) signalReady()
  }
}
async function save() {
  const tab = docs.get(state.active)
  if (!tab?.editor || !tab.dirty) return
  const text = tab.editor.value()
  const { version } = await call('file_save', { path: tab.path, text, version: tab.version })
  tab.version = version
  tab.text = text
  tab.dirty = text !== tab.editor.value()
  await dirty()
  toast('已保存 ' + base(tab.path))
}
function openFile(path) {
  if (state.active === path) return docs.get(path)?.editor?.view.focus()
  const args = { path }
  if (!docs.has(path)) {
    const preview = call('file_preview', args)
    preview.catch(() => {})
    pending.set(path, preview)
  }
  return call('editor_open', args).catch((e) => {
    pending.delete(path)
    throw e
  })
}
const pending = new Map()
async function renderTree() {
  const id = state.id,
    version = ++treeVersion
  let html = ''
  function folder(path, title, depth) {
    const open = expanded.has(path)
    if (path !== '.')
      html +=
        '<button class="row ' +
        (depth ? '' : 'root') +
        '" style="--depth:' +
        depth +
        '" data-dir="' +
        esc(path) +
        '">' +
        icon(open ? 'ChevronDown' : 'ChevronRight', 13) +
        icon(open ? 'FolderOpen' : 'Folder', 15, 'folder') +
        '<span class="ellipsis">' +
        esc(title) +
        '</span></button>'
    if (!open) return
    if (!directories.has(path)) {
      directories.set(path, [])
      call('files_list', { path })
        .then((items) => {
          if (id !== state.id || !directories.has(path)) return
          directories.set(path, items)
          if (state.layout.panel === 'files') renderTree()
        })
        .catch((e) => toast(e.message))
    }
    const entries = directories.get(path)
    const count = visibleCount.get(path) || 120
    for (const item of entries.slice(0, count)) {
      const key = path === '.' ? item.name : path + '/' + item.name
      if (item.dir) folder(key, item.name, depth + 1)
      else
        html +=
          '<button class="row ' +
          (key === state.active ? 'on' : '') +
          '" data-path="' +
          esc(key) +
          '" style="--depth:' +
          (depth + 2.25) +
          '">' +
          fileIcon(key) +
          '<span class="ellipsis">' +
          esc(item.name) +
          '</span></button>'
    }
    if (entries.length > count)
      html +=
        '<button class="row" data-more="' +
        esc(path) +
        '">显示更多 · 剩余 ' +
        (entries.length - count) +
        '</button>'
  }
  folder('.', base(state.root), -1)
  if (version === treeVersion) $('tree').innerHTML = html
}
function renderPanel() {
  const tree = $('tree')
  tree.replaceChildren()
  if (state.layout.panel === 'files') return renderTree()
  if (state.layout.panel === 'find') return search(tree)
  for (const workspace of new Set(state.projects.map((p) => p.workspace))) {
    tree.insertAdjacentHTML(
      'beforeend',
      '<div class="group">' + icon('Layers') + esc(workspace) + '</div>',
    )
    for (const p of state.projects.filter((p) => p.workspace === workspace))
      tree.insertAdjacentHTML(
        'beforeend',
        '<button class="row ' +
          (p.id === state.id ? 'on' : '') +
          '" title="' +
          esc(p.root) +
          '" data-project="' +
          p.id +
          '">' +
          icon('Folder') +
          esc(p.title) +
          '</button>',
      )
  }
  tree.insertAdjacentHTML(
    'beforeend',
    '<button class="row" data-action="newProject">' +
      icon('FolderPlus') +
      '新建项目</button><button class="row" data-action="folder">' +
      icon('FolderOpen') +
      '打开项目</button>',
  )
}
function search(container) {
  container.innerHTML =
    '<input placeholder="按文件名搜索…" autocomplete="off"><div id="results"></div>'
  const [input, results] = container.children
  input.focus()
  let timer,
    seq = 0
  input.oninput = () => {
    clearTimeout(timer)
    const i = ++seq
    timer = setTimeout(async () => {
      const files = await call('files_find', { query: input.value })
      if (i !== seq) return
      results.innerHTML =
        files
          .map(
            (f) =>
              '<button type="button" class="row" data-path="' +
              esc(f) +
              '">' +
              fileIcon(f) +
              '<span class="ellipsis">' +
              esc(f) +
              '</span></button>',
          )
          .join('') || '未找到文件'
    }, 100)
  }
  input.onkeydown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      results.querySelector('button')?.click()
    }
  }
  input.oninput()
}
function show(title, html, apply, submit = '确定') {
  const form = $('modal')
  form.innerHTML =
    '<h3>' +
    esc(title) +
    '</h3>' +
    html +
    '<div class="actions"><button type="button" data-action="cancel">取消</button><button class="primary">' +
    submit +
    '</button></div><div id="error"></div>'
  form.onsubmit = async (e) => {
    e.preventDefault()
    const submitButton = form.querySelector('.primary')
    if (submitButton.disabled) return
    submitButton.disabled = true
    try {
      if ((await apply(Object.fromEntries(new FormData(form)))) !== false) dialog.close()
    } catch (err) {
      $('error').textContent = err.message
    } finally {
      submitButton.disabled = false
    }
  }
  dialog.showModal()
}
function quick() {
  dialog.showModal()
  $('modal').onsubmit = (e) => e.preventDefault()
  search($('modal'))
}
function projectDialog(create) {
  const parent =
    state.defaultParent ||
    (state.single ? state.root : state.root.slice(0, state.root.lastIndexOf('/')) || '/')
  const spaces = [...new Set(state.projects.map((p) => p.workspace))]
    .map((w) => '<option value="' + esc(w) + '">')
    .join('')
  show(
    create ? '新建项目' : '打开项目',
    (create
      ? '<label>项目名称<input name="name" required autocomplete="off" autofocus></label>'
      : '') +
      '<label for="folderPath">' +
      (create ? '存放目录' : '项目目录') +
      '</label>' +
      '<div class="location"><input id="folderPath" name="folder" required placeholder="/Users/…" value="' +
      esc(create ? parent : '') +
      '">' +
      btn('FolderOpen', '选择文件夹', 'pick') +
      '</div>' +
      '<label>工作区<input name="workspace" required list="spaces" value="' +
      esc(state.workspace) +
      '"></label><datalist id="spaces">' +
      spaces +
      '</datalist>',
    (data) => post(create ? 'projects/create' : 'select', data),
    create ? '创建并打开' : '打开',
  )
}
const folder = () => projectDialog(false)
const newProject = () => projectDialog(true)
function settings() {
  show(
    '编辑器设置',
    '<label>文件侧栏<select name="side"><option value="left">左侧</option><option value="right" ' +
      (state.layout.side === 'right' ? 'selected' : '') +
      '>右侧</option></select></label><label>字号<input type="number" name="fontSize" min="11" max="24" required value="' +
      state.layout.fontSize +
      '"></label><label>侧栏宽度<input name="width" type="number" min="170" max="480" required value="' +
      state.layout.width +
      '"></label>',
    (d) => setLayout({ fontSize: +d.fontSize, width: +d.width, side: d.side }),
    '保存',
  )
}
function renderTools() {
  $('rightHead').innerHTML = ''
  $('tools').innerHTML =
    '<div class="segment"><button data-action="tools" class="' +
    (!skillMode ? 'selected' : '') +
    '">MCP 工具</button><button data-action="skills" class="' +
    (skillMode ? 'selected' : '') +
    '">Skills</button></div><input placeholder="搜索工具…" id="filter"><div id="groups"></div>'
  $('rightHead').append($('tools').querySelector('.segment'))
  $('rightHead').insertAdjacentHTML('beforeend', btn('X', '关闭', 'right', 'push'))
  $('filter').hidden = skillMode
  $('filter').oninput = groups
  groups()
}
function groups() {
  if (!catalog) return
  if (skillMode) {
    $('groups').innerHTML = catalog.skills
      .map(
        (s) =>
          '<button class="row" data-skill="' +
          esc(s.name) +
          '">' +
          icon('Sparkles') +
          esc(s.title) +
          icon('ArrowRight', 14, 'push') +
          '</button>',
      )
      .join('')
    return
  }
  const tools = catalog.tools.filter((t) =>
    (t.name + t.description).includes($('filter').value.toLowerCase()),
  )
  const sections = [
    ['Files', '文件系统', /^file/],
    ['CodeXml', '编辑器', /^editor/],
    ['Columns2', '工作台', /^(layout|project)/],
    ['Puzzle', '技能与发现', /^(skill|tools)/],
  ]
  const other = tools.filter((t) => !sections.some((s) => s[2].test(t.name)))
  if (other.length)
    sections.push(['Box', '扩展', { test: (name) => other.some((t) => t.name === name) }])
  $('groups').innerHTML =
    sections
      .map(([key, title, pattern]) => {
        const list = tools.filter((t) => pattern.test(t.name))
        return !list.length
          ? ''
          : '<div class="group">' +
              icon(key, 15) +
              title +
              '<small>' +
              list.length +
              '</small></div>' +
              list
                .map(
                  (t) =>
                    '<button class="tool" title="' +
                    esc(t.description) +
                    '" data-tool="' +
                    esc(t.name) +
                    '">' +
                    icon('ChevronRight', 12) +
                    esc(t.name) +
                    '</button>',
                )
                .join('')
      })
      .join('') || '未找到工具'
}
function runTool(name) {
  const t = catalog.tools.find((t) => t.name === name)
  const sample = {
    preset: 'mirrored',
    path: name === 'file_create' ? '' : state.active,
    query: '',
    name: 'focus',
    text: '',
    version: '',
  }
  const args =
    name === 'layout_set'
      ? state.layout
      : Object.fromEntries(t.inputSchema.required.map((k) => [k, sample[k] ?? '']))
  if (name === 'files_list') args.path = '.'
  show(
    name + ' · ' + t.description,
    '<textarea name="args" rows="6" spellcheck="false">' +
      esc(JSON.stringify(args, null, 2)) +
      '</textarea><textarea hidden id="result" rows="8" readonly></textarea>',
    async (d) => {
      const args = JSON.parse(d.args)
      if (name === 'file_save' && docs.get(args.path)?.dirty) throw Error('请先保存编辑器内的改动')
      const result = await call(name, args)
      $('result').hidden = false
      $('result').value = JSON.stringify(result, null, 2)
      return false
    },
    '运行',
  )
}
function menu(open) {
  $('menu').hidden = !open
  $('headbuttons').querySelector('[data-action=more]').setAttribute('aria-expanded', open)
}
document.addEventListener('pointerdown', (e) => {
  if (!$('menu').hidden && !e.target.closest('#menu,[data-action=more]')) menu(false)
})
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !$('menu').hidden) {
    menu(false)
    $('headbuttons').querySelector('[data-action=more]').focus()
  }
})
const mobile = matchMedia('(max-width:620px)')
let mobileDrawer = false
mobile.addEventListener('change', () => {
  mobileDrawer = false
  renderFrame()
})
const actions = {
  more: () => menu($('menu').hidden),
  wrap: () => setLayout({ wrap: !state.layout.wrap }),
  left: () => {
    if (mobile.matches && state.active) {
      mobileDrawer = $('left').hidden
      if (state.layout.left) return renderFrame()
    }
    return setLayout({ left: !state.layout.left })
  },
  right: () => setLayout({ right: !state.layout.right }),
  create: () =>
    show(
      '新建文件',
      '<input name="path" required placeholder="相对项目路径">',
      (data) => call('file_create', { ...data, text: '' }),
      '创建',
    ),
  settings,
  newProject,
  folder,
  quick,
  cancel: () => dialog.close(),
  pick: async () => {
    try {
      if (native) return native.postMessage({ picker: true })
      $('folderPath').value = await post('pick')
    } catch {
      $('error').textContent = '未选择目录，可手动输入路径'
    }
  },
  refresh: () => {
    directories.clear()
    renderPanel()
  },
  tools: () => {
    skillMode = false
    renderTools()
  },
  skills: () => {
    skillMode = true
    renderTools()
  },
}
for (const k in titles)
  actions[k] = () => {
    mobileDrawer = true
    if (state.layout.left && state.layout.panel === k) return renderFrame()
    return setLayout({ left: true, panel: k })
  }
document.onclick = async (e) => {
  const el = e.target.closest('button')
  if (!el) return
  const { path, action, dir, project, tool, skill } = el.dataset
  if (el.closest('#menu')) menu(false)
  if (action) return actions[action]()
  if (el.dataset.more) {
    const dir = el.dataset.more
    visibleCount.set(dir, (visibleCount.get(dir) || 120) + 120)
    return renderTree()
  }
  if (dir) {
    if (!expanded.delete(dir)) expanded.add(dir)
    renderTree()
  }
  if (path) {
    if (e.target.closest('.close')) {
      if (docs.get(path)?.dirty) {
        if (!confirm('放弃 ' + path + ' 的未保存更改？')) return
        const tab = docs.get(path)
        tab.dirty = false
        await dirty()
      }
      return call('editor_close', { path })
    }
    if (dialog.open) dialog.close()
    openFile(path)
    if (mobile.matches) {
      mobileDrawer = false
      renderFrame()
    }
  }
  if (project) {
    if (project === state.id) return actions.files()
    await post('select', { id: project })
  }
  if (tool) runTool(tool)
  if (skill) call('skill_apply', { name: skill })
}
$('workspace').onclick = () =>
  state.layout.left && state.layout.panel === 'projects' ? actions.files() : actions.projects()
$('resize').onpointerdown = (e) => {
  const handle = e.currentTarget
  handle.setPointerCapture(e.pointerId)
  let width = state.layout.width
  handle.onpointermove = (e) => {
    width = Math.round(
      Math.max(
        170,
        Math.min(480, state.layout.side === 'right' ? innerWidth - e.clientX : e.clientX),
      ),
    )
    document.documentElement.style.setProperty('--width', width + 'px')
  }
  handle.onlostpointercapture = () => {
    handle.onpointermove = null
    setLayout({ width })
  }
}
window.addEventListener(
  'keydown',
  (e) => {
    if (dialog.open || !(e.metaKey || e.ctrlKey)) return
    const handler =
      e.shiftKey && e.key.toLowerCase() === 'n'
        ? newProject
        : { s: save, p: quick, o: folder, b: actions.left, ',': settings }[e.key.toLowerCase()]
    if (handler) {
      e.preventDefault()
      handler()
    }
  },
  true,
)
function accept(next) {
  if (
    next.id === state.id &&
    next.active === state.active &&
    next.tabs.join('\0') === state.tabs.join('\0') &&
    JSON.stringify(next.layout) === JSON.stringify(state.layout)
  ) {
    state = next
    signalReady()
    return
  }
  if (next.id !== state.id) {
    for (const t of docs.values()) {
      t.editor?.dispose()
      t.node.remove()
    }
    docs.clear()
    visibleCount.clear()
    pending.clear()
    directories.clear()
    expanded.clear()
    expanded.add('.')
    lastPanel = lastActive = null
    dialog.close()
  }
  state = next
  renderFrame()
}
renderFrame()
const events = new EventSource('/events?' + clientId)
events.onopen = () => {
  if ([...docs.values()].some((t) => t.dirty)) dirty()
  $('status').textContent = ''
}
events.onerror = () => {
  $('status').textContent = '正在重连…'
}
events.addEventListener('state', (e) => accept(JSON.parse(e.data)))
events.addEventListener('created', (e) => {
  if (JSON.parse(e.data).id !== state.id) return
  directories.clear()
  if (state.layout.panel === 'files') renderTree()
})
events.addEventListener('saved', (e) => {
  const { path, version, id, source } = JSON.parse(e.data)
  const tab = docs.get(path)
  if (id !== state.id || !tab || tab.dirty || tab.version === version) return
  tab.editor?.dispose()
  tab.node.remove()
  docs.delete(path)
  if (state.active === path) load(path)
})

if (native) {
  window.realIDECommand = (action) => {
    if (action === 'save') return void save()
    if (action === 'focus') return docs.get(state.active)?.editor?.view.focus()
    if (dialog.open) return
    actions[action]?.()
  }
  window.addEventListener('error', (e) => native.postMessage({ error: e.message }))
}
