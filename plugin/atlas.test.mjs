import test from 'node:test'
import assert from 'node:assert/strict'
import { mockHost, mountWorker } from 'orca/testing'
import * as plugin from './main.mjs'
import { scan, openChat } from './cli.mjs'
import { layout, change, menu, observe, queue, indexChats, localBots } from './model.mjs'
import { pick, prompt } from './macos.mjs'

function fixture() {
  const bots = Array.from({ length: 40 }, (_, i) => ({
    id: 'bot-' + i,
    name: i < 2 ? 'Echo' : 'Studio ' + i
  }))
  const agents = Array.from({ length: 200 }, (_, i) => ({
    kind: 'chat',
    orcaSessionId: 'session-' + i,
    state: 'done',
    updatedAt: 500 - i
  }))
  const calls = []
  async function run(args) {
    calls.push(args)
    const cmd = args.slice(0, 2).join(' ')
    if (cmd === 'bot list')
      return { bots: [...bots, bots[0], { ...bots[1], server: { on: 'other' } }, { id: '--bad' }] }
    if (cmd === 'agent list') return { agents }
    if (args[2] === 'open') return { focused: true, chatId: args[3] }
    assert.equal(cmd, 'bot chats')
    const index = bots.findIndex((b) => b.id === args[3])
    assert.ok(index >= 0)
    return {
      chats: agents.slice(index * 5, index * 5 + 5).map((a, i) => ({
        title: 'Chat ' + i,
        id: a.orcaSessionId,
        lastActivityAt: 10,
        lastSaid: 'private text?',
        lastAsked: 'private text'
      }))
    }
  }
  return { agents, run, calls }
}

test('official Orca worker starts with hidden counters, no CLI or layout write', async () => {
  const host = mockHost({ capabilities: ['storage:own', 'agent:read'] })
  const worker = await mountWorker(plugin, { host })
  assert.equal(host.callsOf('statusBar.update').length, 3)
  assert.equal(host.callsOf('storage.set').length, 0)
  assert.deepEqual(worker.refusals, [])
  await worker.deactivate()
})

test('local IDs isolate repeated names and hosts, exclude conflicts, closed chats and unsafe arguments', async () => {
  const f = fixture()
  const bots = await scan(f.run, [], new AbortController().signal)
  assert.equal(bots.length, 40)
  assert.equal(bots.flatMap((b) => b.chats).length, 200)
  assert.equal(f.calls.length, 41)
  assert.ok(!JSON.stringify(bots).includes('private text'))
  const rows = menu(bots, layout(), false)[0].children
  assert.match(rows[0].text, /bot-0/)
  assert.match(rows[1].text, /bot-1/)
  const shared = { id: 'shared-id' }
  const ambiguous = indexChats(
    localBots([{ id: 'one' }, { id: 'two' }]),
    [[shared, shared, { id: 'closed-id', closed: true }], [shared]],
    []
  )
  assert.equal(ambiguous.flatMap((b) => b.chats).length, 0)
  await assert.rejects(openChat(f.run, { bot: '--force', id: 'a' }))
  await assert.rejects(openChat(async () => ({ focused: false }), bots[0].chats[0]))
})

test('explicit attention wins, history silent, oldest first, no terminal or other-host bleed', async () => {
  const { agents, run, calls } = fixture()
  const bots = await scan(run, [], new AbortController().signal)
  observe(bots, agents)
  assert.equal(queue(bots, 'update').length, 0)
  agents[0].state = 'working'
  agents[1].state = 'blocked'
  agents[9].state = 'waiting'
  observe(bots, [
    ...agents,
    { ...agents[0], state: 'waiting', kind: 'terminal' },
    { ...agents[0], state: 'waiting', hostId: 'ssh:other' }
  ])
  assert.equal(queue(bots, 'wait').length, 2)
  agents[0].state = 'done'
  observe(bots, [...agents, { ...agents[1], state: 'done' }])
  assert.equal(queue(bots, 'update').length, 1)
  const first = queue(bots, 'wait')[0]
  await openChat(run, first)
  assert.deepEqual(calls.at(-1), ['bot', 'chats', 'open', 'session-9', '--bot', 'bot-1', '--focus'])
  observe(bots, [])
  assert.equal(queue(bots, 'wait').length, 2)
  agents[0].state = 'waiting'
  agents[9].state = 'working'
  observe(bots, agents)
  assert.equal(queue(bots, 'update').length, 0)
  assert.equal(queue(bots, 'wait').length, 2)
})

test('nested menus restore by ID, rename, pin, move and delete without removing bots', async () => {
  const f = fixture()
  const bots = await scan(f.run, [], new AbortController().signal)
  let s = change(layout(), { action: 'add', parent: null }, 'Retail')
  const org = s.groups[0].id
  s = change(s, { action: 'add', parent: org }, 'Account')
  const account = s.groups[1].id
  s = change(s, { action: 'add', parent: null }, 'Studio')
  const studio = s.groups[2].id
  for (const id of ['bot-0', 'bot-1']) s = change(s, { action: 'assign', id, parent: account })
  s = change(s, { action: 'pin', id: 'bot-1' })
  s = change(s, { action: 'move', id: account, parent: studio })
  s = change(s, { action: 'pinGroup', id: studio })
  s = change(s, { action: 'rename', id: studio }, 'Bookshop')
  const restored = layout(JSON.parse(JSON.stringify(s)))
  const tree = menu(bots, restored, false)
  assert.equal(tree[0].text, '★ Bookshop')
  assert.equal(tree[0].children[0].text, 'Account')
  assert.equal(tree[0].children[0].children[0].children[0].chat.bot, 'bot-1')
  s = change(s, { action: 'remove', id: studio })
  assert.equal(s.members.length, 0)
  assert.equal(s.groups.length, 1)
  assert.equal(menu(bots, s, false)[1].children.length, 40)
})

test('registered commands wire storage, status, jump, explicit mark, pause and event coalescing', async () => {
  const f = fixture(),
    handlers = {},
    status = {},
    storage = {}
  f.agents[8].state = 'blocked'
  f.agents[2].state = 'working'
  let choose = (rows) => rows.find((r) => r?.action === 'add')
  const register = (id, fn) => {
    handlers[id] = fn
  }
  const orca = {
    commands: { register },
    events: { on: register },
    host: {
      async call(method, p) {
        if (method === 'storage.get') return { value: storage[p.key] }
        if (method === 'storage.set') storage[p.key] = p.value
        if (method === 'statusBar.update') status[p.id] = p
      }
    }
  }
  const atlas = plugin.createAtlas(orca, {
    run: f.run,
    pick: (rows) => choose(rows),
    prompt: () => 'Test'
  })
  const invoke = async (cmd) => {
    handlers['atlas-' + cmd]()
    await atlas.idle()
  }
  try {
    await atlas.ready
    handlers['agent.status.changed']({})
    assert.equal(f.calls.length, 0)
    await invoke('menu')
    assert.equal(storage['atlas-layout'].groups[0].name, 'Test')
    assert.equal(status.wait.text, '待答 1')
    f.agents[2].state = 'done'
    await invoke('wait')
    assert.equal(status.wait.visible, true)
    assert.equal(status.update.text, '有更新 1')
    assert.equal(f.calls.at(-1)[3], 'session-8')
    await invoke('update')
    assert.equal(f.calls.at(-1)[3], 'session-2')
    assert.equal(status.update.visible, true)
    choose = (rows) =>
      rows[1].children[0].children.find((x) => x?.text === '手动标为已看').children[0]
    await invoke('menu')
    assert.equal(status.update.visible, false)
    const count = f.calls.length
    for (let i = 0; i < 60; i++) handlers['agent.status.changed']({})
    assert.equal(f.calls.length, count)
    await invoke('pause')
    assert.equal(status.wait.visible, false)
    assert.equal(f.calls.length, count)
    assert.ok(!JSON.stringify(storage).includes('session-'))
  } finally {
    atlas.close()
  }
})

test(
  'macOS builds actual nested NSMenu and dispatches selection without opening a window',
  { skip: process.platform !== 'darwin' },
  async () => {
    const f = fixture()
    const bots = await scan(f.run, [], new AbortController().signal)
    const row = await pick(menu(bots, layout(), false), undefined, [0, 39, 4])
    assert.equal(row.chat.id, 'session-199')
    const value = 'Example " / ` $() 中文'
    assert.equal(await prompt({ action: 'rename', name: value }, undefined, true), value)
  }
)
