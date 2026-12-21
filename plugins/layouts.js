// 新布局只需注册一次，UI 和 MCP 都能发现这个命令。
export const name = 'layouts'
export const inject = ['ide']
export function apply(ctx) {
  const { tool, layout, update } = ctx.ide
  const presets = {
    standard: { left: true, right: false, side: 'left', width: 235 },
    mirrored: { left: true, right: true, side: 'right', width: 260 },
    reading: { left: false, right: false, wrap: true },
  }
  tool(
    ctx,
    'layout_preset',
    '切换工作台布局',
    {
      preset: { type: 'string', enum: Object.keys(presets) },
    },
    ({ preset }) => update({ layout: layout.merge(presets[preset]) }),
  )
}
