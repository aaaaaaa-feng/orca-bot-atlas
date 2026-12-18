import { randomUUID } from 'node:crypto'

// Only group labels, local bot IDs, pin order and assignments go into plugin storage.
export function layout(saved) {
  return saved?.version === 1
    ? structuredClone(saved)
    : { version: 1, groups: [], members: [], pins: [] }
}

export function change(saved, op, label) {
  const next = layout(saved)
  const { groups, pins } = next
  const group = groups.find((g) => g.id === op.id)
  const parent = groups.find((g) => g.id === op.parent)
  if (op.parent && !parent) throw Error('missing group')
  if (op.action === 'add' || op.action === 'rename') {
    const name = label?.trim().slice(0, 48)
    if (!name) return saved
    if (op.action === 'rename') group.name = name
    else if (!parent?.parent) groups.push({ id: randomUUID(), name, parent: op.parent })
  } else if (op.action === 'remove') {
    const removed = new Set(
      groups.filter((g) => g.id === op.id || g.parent === op.id).map((g) => g.id)
    )
    next.groups = groups.filter((g) => !removed.has(g.id))
    next.members = next.members.filter((m) => !removed.has(m.parent))
  } else if (op.action === 'move' && group?.parent && parent && !parent.parent) {
    group.parent = parent.id
  } else if (op.action === 'assign') {
    next.members = next.members.filter((m) => m.id !== op.id)
    if (parent) next.members.push({ id: op.id, parent: parent.id })
  } else if (op.action === 'pin') {
    next.pins = pins.includes(op.id) ? pins.filter((id) => id !== op.id) : [...pins, op.id]
  } else if (op.action === 'pinGroup' && group) {
    group.pinned = !group.pinned
  }
  return next
}

export const validId = (id) =>
  typeof id === 'string' && /^[A-Za-z0-9_][A-Za-z0-9_-]{0,127}$/.test(id)
export const clean = (title) =>
  String(title ?? '')
    .replace(/[\p{Cc}\p{Cf}]/gu, ' ')
    .trim()
    .slice(0, 74)

export function localBots(rows) {
  const map = new Map()
  for (const row of rows) {
    if (row.server || !validId(row.id) || map.has(row.id)) continue
    map.set(row.id, { id: row.id, name: clean(row.name) || row.id, chats: [] })
  }
  return [...map.values()]
}

export function indexChats(bots, results, previous) {
  const past = new Map(previous.flatMap((b) => b.chats.map((c) => [c.id, c])))
  const owners = new Map()
  for (const [i, bot] of bots.entries()) {
    for (const chat of results[i] ?? []) {
      if (chat.closed || !validId(chat.id)) continue
      if (owners.has(chat.id) && owners.get(chat.id) !== bot.id) {
        owners.set(chat.id, null)
        continue
      }
      if (owners.has(chat.id)) continue
      owners.set(chat.id, bot.id)
      const old = past.get(chat.id)
      bot.chats.push({
        ...(old?.bot === bot.id ? old : {}),
        bot: bot.id,
        id: chat.id,
        title: clean(chat.title) || (chat.home ? '主会话' : '无标题'),
        activity: chat.lastActivityAt
      })
    }
    bot.failed = !results[i]
  }
  for (const bot of bots) bot.chats = bot.chats.filter((c) => owners.get(c.id) === bot.id)
  return bots
}

const rank = { blocked: 3, waiting: 3, working: 2, done: 1 }
export function observe(bots, agents) {
  const active = new Map()
  for (const r of agents) {
    if (r.kind !== 'chat' || (r.hostId && r.hostId !== 'local') || !rank[r.state]) continue
    const id = r.orcaSessionId?.replace(/^orca_session_id:/, '')
    const prev = active.get(id)
    if (!prev || rank[r.state] > rank[prev.state]) active.set(id, r)
  }
  for (const chat of bots.flatMap((b) => b.chats)) {
    const r = active.get(chat.id)
    if (!r) continue // Absence (including a truncated list) is not a resolution.
    const at = r.updatedAt || chat.activity || 0
    const waiting = rank[r.state] === 3
    if (waiting) {
      if (chat.type !== 'wait') chat.since = at
      chat.type = 'wait'
    } else {
      if (chat.type === 'wait') delete chat.type
      if (r.state === 'done' && chat.state && chat.state !== 'done') {
        chat.type = 'update'
        chat.since = at
      }
    }
    chat.state = r.state
  }
}

export function queue(bots, type) {
  return bots
    .flatMap((b) => b.chats)
    .filter((c) => c.type === type)
    .sort((a, b) => a.since - b.since || a.id.localeCompare(b.id))
}

const flag = (c) => (c.type === 'wait' ? '🟠 待答 · ' : c.type === 'update' ? '● 有更新 · ' : '')
const pin = (pinned) => (pinned ? '★ ' : '')
const byPin = (a, b) => Number(!!b.pinned) - Number(!!a.pinned)
const item = (text, action, fields) => ({ text, action, ...fields })

export function menu(bots, saved, limited) {
  const groups = saved.groups.slice().sort(byPin)
  const children = (parent) => groups.filter((g) => g.parent === parent)
  const labels = new Map(saved.members.map((m) => [m.id, m.parent]))
  const parentOf = new Map(groups.map((g) => [g.id, g.parent]))
  const owns = (id, g) => labels.get(id) === g.id || parentOf.get(labels.get(id)) === g.id
  const marked = (text, members) => {
    const n = queue(members, 'wait').length,
      u = queue(members, 'update').length
    return text + (n ? '　🟠 ' + n : '') + (u ? '　● ' + u : '')
  }
  const destinations = children(null).flatMap((g) => [
    g,
    ...children(g.id).map((a) => ({ ...a, name: g.name + ' / ' + a.name }))
  ])
  function botRow(bot) {
    const id = bot.id,
      pinned = saved.pins.includes(id)
    const name = bot.name + (bots.some((b) => b !== bot && b.name === bot.name) ? ' · ' + id : '')
    const chats = bot.chats.map((c) =>
      item(flag(c) + c.title + ' · ' + c.id.slice(-8), 'open', { chat: c })
    )
    const updates = bot.chats.filter((c) => c.type === 'update')
    const rows = chats.length
      ? chats
      : [{ text: bot.failed ? '读取失败，请刷新' : '暂无可访问的会话' }]
    if (updates.length)
      rows.push({
        text: '手动标为已看',
        children: updates.map((c) =>
          item(c.title + ' · ' + c.id.slice(-8), 'seen', { chat: c, since: c.since })
        )
      })
    rows.push(null, item(pinned ? '取消置顶' : '置顶', 'pin', { id }), {
      text: '移动到',
      children: [...destinations, { name: '未分组', id: null }].map((g) =>
        item(g.name, 'assign', { id, parent: g.id, checked: (labels.get(id) ?? null) === g.id })
      )
    })
    return { text: marked(pin(pinned) + name, [bot]), children: rows }
  }
  const rows = (id) =>
    bots
      .filter((b) => (labels.get(b.id) ?? null) === id)
      .sort((a, b) => Number(saved.pins.includes(b.id)) - Number(saved.pins.includes(a.id)))
      .map(botRow)
  function groupRow(g) {
    const id = g.id
    const sub = [...children(id).map(groupRow), ...rows(id)]
    if (sub.length) sub.push(null)
    if (!g.parent) sub.push(item('新建账号…', 'add', { parent: id }))
    else if (children(null).length > 1)
      sub.push({
        text: '移动到业务',
        children: children(null).map((p) =>
          item(p.name, 'move', { id, parent: p.id, checked: g.parent === p.id })
        )
      })
    sub.push(
      item(g.pinned ? '取消置顶' : '置顶', 'pinGroup', { id }),
      item('重命名…', 'rename', { id, name: g.name }),
      item('删除分组…', 'remove', { id, name: g.name })
    )
    return {
      text: marked(
        pin(g.pinned) + g.name,
        bots.filter((b) => owns(b.id, g))
      ),
      children: sub
    }
  }
  const other = rows(null)
  return [
    ...(limited ? [{ text: '仅显示部分本机会话，请刷新' }] : []),
    ...children(null).map(groupRow),
    ...(other.length
      ? [
          {
            text: marked(
              '未分组',
              bots.filter((b) => !labels.has(b.id))
            ),
            children: other
          }
        ]
      : []),
    ...(!bots.length ? [{ text: '没有可用的本机 Bot' }] : []),
    null,
    item('新建业务…', 'add', { parent: null }),
    item('刷新 Bot 和会话', 'sync'),
    item('暂停跟踪', 'pause')
  ]
}
