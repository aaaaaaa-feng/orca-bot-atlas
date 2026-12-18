import { execFile } from 'node:child_process'

// JXA uses AppKit in its own process. It never scripts Orca, Finder or System Events.
// User strings travel over stdin, never as executable source, argv or files.
const script = String.raw`
ObjC.import('AppKit')
function run() {
  const bytes = $.NSFileHandle.fileHandleWithStandardInput.readDataToEndOfFile
  const input = JSON.parse(ObjC.unwrap($.NSString.alloc.initWithDataEncoding(bytes, $.NSUTF8StringEncoding)))
  const app = $.NSApplication.sharedApplication
  app.setActivationPolicy($.NSApplicationActivationPolicyAccessory)
  if (!input.test) app.activateIgnoringOtherApps(true)
  if (input.prompt) {
    const alert = $.NSAlert.alloc.init
    alert.messageText = input.prompt
    alert.informativeText = input.remove ? '下级分组也会删除。所有 Bot 和会话都将保留。' : '输入分组名称（最多 48 个字符）'
    alert.addButtonWithTitle(input.remove ? '删除' : '保存')
    alert.addButtonWithTitle('取消').keyEquivalent = '\u001b'
    const field = $.NSTextField.alloc.initWithFrame($.NSMakeRect(0,0,284,25))
    if (!input.remove) {
      field.stringValue = input.value || ''
      alert.accessoryView = field
      alert.window.initialFirstResponder = field
    }
    if (input.test) return JSON.stringify(ObjC.unwrap(field.stringValue))
    if (Number(alert.runModal) !== Number($.NSAlertFirstButtonReturn)) return 'null'
    return JSON.stringify(input.remove ? true : ObjC.unwrap(field.stringValue))
  }
  let selected = null
  ObjC.registerSubclass({
    name:'AtlasMenuTarget', superclass:'NSObject',
    methods:{'choose:':{types:['void',['id']], implementation:function(sender){selected = Number(sender.tag)}}}
  })
  const target = $.AtlasMenuTarget.alloc.init
  function build(rows) {
    const menu = $.NSMenu.alloc.initWithTitle('Bot Atlas')
    menu.autoenablesItems = false
    for (const row of rows) {
      if (row === null) {menu.addItem($.NSMenuItem.separatorItem); continue}
      const item = $.NSMenuItem.alloc.initWithTitleActionKeyEquivalent(row.text, 'choose:', '')
      item.target = target
      if (row.children) item.submenu = build(row.children)
      else if (typeof row.key === 'number') item.tag = row.key
      else item.enabled = false
      if (row.checked) item.state = $.NSControlStateValueOn
      menu.addItem(item)
    }
    return menu
  }
  const menu = build(input.rows)
  if (input.test) {
    let branch = menu
    for (const index of input.test.slice(0,-1)) branch = branch.itemAtIndex(index).submenu
    branch.performActionForItemAtIndex(input.test[input.test.length - 1])
  } else {
    menu.popUpMenuPositioningItemAtLocationInView(null, $.NSEvent.mouseLocation, null)
  }
  return JSON.stringify(selected)
}
`

function run(input, signal) {
  return new Promise((resolve, reject) => {
    const child = execFile(
      '/usr/bin/osascript',
      ['-l', 'JavaScript', '-e', script],
      {
        timeout: 120000,
        signal,
        maxBuffer: 4096,
        env: { PATH: '/usr/bin:/bin' }
      },
      (error, output) => {
        if (error) return reject(error)
        try {
          resolve(JSON.parse(output))
        } catch (e) {
          reject(e)
        }
      }
    )
    child.stdin.on('error', reject)
    child.stdin.end(JSON.stringify(input))
  })
}

export async function pick(rows, signal, test) {
  const actions = []
  const flatten = (list) =>
    list.map((row) => {
      if (!row) return null
      const node = { text: row.text, checked: row.checked }
      if (row.children) node.children = flatten(row.children)
      else if (row.action) node.key = actions.push(row) - 1
      return node
    })
  const key = await run({ rows: flatten(rows), test }, signal)
  return Number.isInteger(key) ? actions[key] : null
}

export function prompt(op, signal, test) {
  const remove = op.action === 'remove'
  const title = remove
    ? '删除「' + op.name + '」？'
    : op.action === 'rename'
      ? '重命名分组'
      : op.parent
        ? '新建账号'
        : '新建业务'
  return run({ prompt: title, value: op.name, remove, test }, signal)
}
