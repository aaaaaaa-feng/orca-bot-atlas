import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { indexChats, localBots, validId } from './model.mjs'

const execute = promisify(execFile)
const binary = '/Applications/Orca.app/Contents/Resources/bin/orca'

export async function cli(args, signal) {
  const env = {
    PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
    HOME: process.env.HOME,
    ORCA_USER_DATA_PATH: process.env.ORCA_USER_DATA_PATH
  }
  const { stdout } = await execute(binary, [...args, '--environment', 'local', '--json'], {
    signal,
    env,
    timeout: 12000,
    maxBuffer: 16 * 1024 * 1024
  })
  const envelope = JSON.parse(stdout)
  if (!envelope.ok || !envelope.result) throw Error('CLI failed')
  return envelope.result
}

export async function scan(run, previous, signal) {
  const { bots: raw } = await run(['bot', 'list'], signal)
  const bots = localBots(raw)
  const results = []
  let next = 0
  async function consume() {
    while (next < bots.length) {
      signal.throwIfAborted()
      const i = next++
      try {
        const { chats } = await run(['bot', 'chats', '--bot', bots[i].id], signal)
        // Drop prompt/reply excerpts before the next request.
        results[i] = chats.map(({ id, title, home, closed, lastActivityAt }) => ({
          id,
          title,
          home,
          closed,
          lastActivityAt
        }))
      } catch {
        results[i] = null
      }
    }
  }
  await Promise.all([consume(), consume()])
  signal.throwIfAborted()
  return indexChats(bots, results, previous)
}

export async function openChat(run, chat, signal) {
  if (!validId(chat.id) || !validId(chat.bot)) throw Error('Invalid identity')
  const result = await run(['bot', 'chats', 'open', chat.id, '--bot', chat.bot, '--focus'], signal)
  if (!result.focused || result.chatId !== chat.id) throw Error('Focus not confirmed')
}
