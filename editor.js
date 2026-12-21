import {
  EditorView,
  lineNumbers,
  highlightActiveLine,
  keymap,
  highlightActiveLineGutter,
} from '@codemirror/view'
import { EditorState, Compartment } from '@codemirror/state'
import { history, defaultKeymap, historyKeymap, indentWithTab } from '@codemirror/commands'
import { searchKeymap, highlightSelectionMatches } from '@codemirror/search'
import {
  bracketMatching,
  syntaxHighlighting,
  HighlightStyle,
  indentOnInput,
} from '@codemirror/language'
import { tags as t } from '@lezer/highlight'

const colors = HighlightStyle.define([
  { tag: [t.keyword, t.modifier, t.operatorKeyword], color: '#9940ba' },
  { tag: [t.string, t.regexp], color: '#117753' },
  { tag: [t.comment], color: '#819098', fontStyle: 'italic' },
  { tag: [t.number, t.bool, t.null], color: '#bd581f' },
  { tag: [t.function(t.variableName), t.function(t.propertyName)], color: '#225bc1' },
  { tag: [t.className, t.typeName, t.tagName], color: '#0b798a' },
  { tag: [t.propertyName, t.attributeName], color: '#96502a' },
  { tag: [t.definition(t.variableName)], color: '#1957ae' },
])
async function syntax(ext) {
  if (/^(js|mjs|jsx|ts|tsx|cjs)$/.test(ext))
    return (await import('@codemirror/lang-javascript')).javascript({
      typescript: ext.includes('ts'),
      jsx: ext.endsWith('x'),
    })
  if (ext === 'json') return (await import('@codemirror/lang-json')).json()
  if (ext === 'md') return (await import('@codemirror/lang-markdown')).markdown()
  if (ext === 'html') return (await import('@codemirror/lang-html')).html()
  if (ext === 'css') return (await import('@codemirror/lang-css')).css()
  if (ext === 'py') return (await import('@codemirror/lang-python')).python()
  return []
}
export function mount(parent, tab, changed, cursor) {
  const wrap = new Compartment(),
    lang = new Compartment()
  const eol = tab.text.includes('\r\n') ? '\r\n' : '\n'
  const view = new EditorView({
    parent,
    state: EditorState.create({
      doc: tab.text,
      extensions: [
        EditorState.lineSeparator.of(eol),
        lineNumbers(),
        history(),
        wrap.of([]),
        lang.of([]),
        highlightActiveLine(),
        highlightActiveLineGutter(),
        bracketMatching(),
        indentOnInput(),
        highlightSelectionMatches(),
        syntaxHighlighting(colors),
        keymap.of([indentWithTab, ...defaultKeymap, ...historyKeymap, ...searchKeymap]),
        EditorView.updateListener.of((u) => {
          if (u.docChanged) changed()
          if (u.selectionSet || u.docChanged) {
            const pos = u.state.selection.main.head,
              line = u.state.doc.lineAt(pos)
            cursor(line.number, pos - line.from + 1)
          }
        }),
      ],
    }),
  })
  let alive = true
  if (tab.text.length < 750000)
    syntax(tab.path.split('.').pop()).then((s) => {
      if (alive) view.dispatch({ effects: lang.reconfigure(s) })
    })
  return {
    view,
    value: () => view.state.sliceDoc(),
    wrap: (on) => view.dispatch({ effects: wrap.reconfigure(on ? EditorView.lineWrapping : []) }),
    dispose() {
      alive = false
      view.destroy()
    },
  }
}
