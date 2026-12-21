// RealIDE · 工作台
// 界面与 Agent 共用同一套工作区命令。
export const name = 'workbench'
export const inject = ['ide']

export function apply(ctx) {
  const { tool, project, update, layout } = ctx.ide

  tool(ctx, 'layout_set', '调整工作区布局', layout.schema, (options) =>
    update({ layout: layout.merge(options) }),
  )

  tool(ctx, 'layout_get', '读取当前布局', {}, () => project().layout)

  tool(ctx, 'skill_list', '查看可用技能', {}, () => ctx.ide.skills)

  tool(
    ctx,
    'skill_apply',
    '应用技能中的布局',
    {
      name: { type: 'string', enum: ctx.ide.skills.map((s) => s.name) },
    },
    ({ name }) => {
      const skill = ctx.ide.skills.find((item) => item.name === name)
      return update({ layout: layout.merge(skill.layout) })
    },
  )

  tool(ctx, 'editor_state', '查看标签与当前文件', {}, () => {
    const { tabs, active, dirty } = project()
    return { tabs, active, dirty }
  })
}
