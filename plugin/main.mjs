import { change, layout, menu, observe, queue } from './model.mjs'
import { cli, scan, openChat } from './cli.mjs'
import { pick, prompt } from './macos.mjs'

const key = 'atlas-layout'
export function createAtlas(orca, ports = { run: cli, pick, prompt }) {
  const { run } = ports
  let bots = [],
    saved,
    active = false,
    partial = false,
    busy = false,
    pending = false
  let timer,
    last = 0,
    task
  const lifetime = new AbortController()
  const { signal } = lifetime
  const host = (method, args) => orca.host.call(method, args)
  const status = (id, args) => host('statusBar.update', { id, ...args })
  const bar = (text, tooltip, tone = 'neutral') => status('atlas', { text, tooltip, tone })
  const failed = () =>
    bar('操作失败', 'Bot Atlas · 操作未完成，请刷新或检查本机 Orca CLI', 'warning').catch(() => {})
  async function paint() {
    for (const type of ['wait', 'update']) {
      const n = queue(bots, type).length
      const label = type === 'wait' ? '待答' : '有更新'
      await status(type, {
        visible: n > 0,
        text: label + ' ' + n,
        tooltip: '打开最早的' + label + '会话'
      })
    }
    await bar(
      partial ? 'Bots · 部分' : 'Bots',
      active ? '按业务和账号打开会话 · 通过菜单刷新新增会话' : '点击读取本机 Bot 并打开菜单'
    )
  }
  async function refresh() {
    last = Date.now()
    const { agents, truncated } = await run(['agent', 'list'], signal)
    observe(bots, agents)
    partial = !!truncated || bots.some((b) => b.failed)
    await paint()
  }
  async function sync() {
    await bar('同步中…', '正在读取本机 Bot 和会话')
    bots = await scan(run, bots, signal)
    active = true
    await refresh()
  }
  function pause() {
    clearTimeout(timer)
    timer = undefined
    active = pending = partial = false
    bots = []
    return paint()
  }
  async function dispatch(action) {
    if (process.platform !== 'darwin' && run === cli)
      return bar('仅支持 macOS', '需要 macOS 与默认安装位置的 Orca', 'warning')
    if (action === 'pause') return pause()
    if (action === 'sync') return sync()
    if (!active) await sync()
    else if (action !== 'menu' || Date.now() - last > 10000) await refresh()
    if (action !== 'menu') {
      const chat = queue(bots, action)[0]
      if (chat) await openChat(run, chat, signal)
      return
    }
    if (!saved) saved = layout((await host('storage.get', { key }))?.value)
    const op = await ports.pick(menu(bots, saved, partial), signal)
    if (!op || signal.aborted) return
    if (op.action === 'sync') return sync()
    if (op.action === 'pause') return pause()
    if (op.action === 'open') return openChat(run, op.chat, signal)
    if (op.action === 'seen') {
      if (op.chat.type === 'update' && op.chat.since === op.since) delete op.chat.type
      return paint()
    }
    let value
    if (['remove', 'add', 'rename'].includes(op.action)) {
      value = await ports.prompt(op, signal)
      if (!value || signal.aborted) return
    }
    const next = change(saved, op, value)
    await host('storage.set', { key, value: next })
    saved = next
  }
  // A user can spend more than the worker command deadline in a native menu.
  // Keep one operation alive in the resident status-bar worker, and coalesce events.
  function start(fn) {
    if (busy || signal.aborted) return false
    busy = true
    task = Promise.resolve()
      .then(fn)
      .catch(() => (signal.aborted ? undefined : failed()))
      .finally(() => {
        busy = false
        if (pending) schedule()
      })
    return true
  }
  function schedule() {
    if (!active || signal.aborted) return
    pending = true
    if (busy || timer) return
    timer = setTimeout(
      () => {
        timer = undefined
        if (!busy && active) {
          pending = false
          start(refresh)
        }
      },
      Math.max(800, last + 8000 - Date.now())
    )
  }
  for (const name of ['menu', 'sync', 'wait', 'update', 'pause']) {
    orca.commands.register('atlas-' + name, () => {
      if (busy) return 'Bot Atlas 正在处理上一项操作。'
      start(() => dispatch(name))
    })
  }
  orca.events.on('agent.status.changed', schedule)
  return {
    ready: paint(),
    idle: () => task,
    close() {
      clearTimeout(timer)
      lifetime.abort()
    }
  }
}

let instance
export default async function activate(orca) {
  instance = createAtlas(orca)
  await instance.ready
}
export function deactivate() {
  instance?.close()
}
