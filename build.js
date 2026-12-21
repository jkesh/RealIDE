import { build } from 'esbuild'
import * as icons from 'lucide'
import { mkdir, writeFile } from 'node:fs/promises'
await mkdir('public/dist', { recursive: true })
const names =
  'Files Search Settings2 Columns2 PanelLeft PanelRight Folder FolderOpen FolderPlus ChevronDown ChevronRight ChevronLeft X Plus File FileText FileJson CodeXml Braces Package GitBranch CircleCheck Check RefreshCw Puzzle Blocks Sparkles Maximize2 LayoutPanelLeft Keyboard Command Type Link2 Copy FolderGit2 SquareTerminal Workflow SlidersHorizontal ArrowRight FileCode2 Ellipsis CheckCheck BookOpen Minus Sun Moon WrapText Box Layers Terminal Bolt PanelTop'.split(
    ' ',
  )
const map = Object.fromEntries(
  names.map((key) => [
    key,
    icons[key]
      .map(
        ([tag, props]) =>
          '<' +
          tag +
          ' ' +
          Object.entries(props)
            .map(([k, v]) => k + '="' + v + '"')
            .join(' ') +
          '/>',
      )
      .join(''),
  ]),
)
await writeFile('public/dist/icons.js', 'export default ' + JSON.stringify(map))
await build({
  entryPoints: ['editor.js'],
  bundle: true,
  format: 'esm',
  splitting: true,
  outdir: 'public/dist',
  minify: true,
  target: 'es2022',
})
