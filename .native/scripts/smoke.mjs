import { createRequire } from 'node:module'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import path from 'node:path'
import fs from 'node:fs'
import assert from 'node:assert/strict'
process.chdir(path.join(import.meta.dirname, '../.lab/orca'))
const require = createRequire(path.resolve('package.json'))
const { _electron } = require('playwright-core')
const { preview } = require('vite')
const platform = process.platform + '-' + process.arch
assert.equal(platform, 'darwin-arm64', 'This smoke test targets Apple silicon')
const version = require('./node_modules/electron/package.json').version
const file = 'electron-v' + version + '-' + platform + '.zip'
const zip = path.resolve('../electron.zip')
if (!fs.existsSync(zip))
  execFileSync('curl', [
    '-fLSs',
    '--retry',
    '2',
    'https://github.com/electron/electron/releases/download/v' + version + '/' + file,
    '-o',
    zip
  ])
assert.equal(
  createHash('sha256').update(fs.readFileSync(zip)).digest('hex'),
  require('./node_modules/electron/checksums.json')[file]
)
let app, server
async function close() {
  await app?.close().catch(() => {})
  await server?.close()
}
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'])
  process.once(signal, async () => {
    await close()
    process.exit(1)
  })
const dir = fs.mkdtempSync(path.resolve('../profile-'))
const runtime = path.join(dir, 'runtime')
execFileSync('ditto', ['-x', '-k', zip, runtime])
try {
  server = await preview({
    configFile: false,
    build: { outDir: path.resolve('.cache/fixtures/build') },
    preview: { host: '127.0.0.1', port: 0 }
  })
  const url = server.resolvedUrls.local[0] + 'fixtures.html?id=bots/BotSidebarEntry:normal'
  app = await _electron.launch({
    executablePath: path.join(runtime, 'Electron.app/Contents/MacOS/Electron'),
    args: ['--user-data-dir=' + dir, path.join(import.meta.dirname, 'window.cjs')],
    env: {
      ORCA_BACKGROUND_LAUNCH: '1',
      HOME: dir,
      PATH: process.env.PATH,
      ATLAS_URL: url,
      TMPDIR: process.env.TMPDIR
    }
  })
  const page = await app.firstWindow()
  page.setDefaultTimeout(6000)
  page.on('console', (m) => {
    if (m.type() === 'error') console.log(m.text().slice(0, 240))
  })
  page.on('pageerror', (e) => console.log(e.message))
  const click = (s) => page.getByRole('button', { name: s, exact: true }).first().click()
  const shot = async (label) => {
    if (process.env.ATLAS_QA) {
      await page.waitForTimeout(350)
      await page.screenshot({ path: path.join(dir, label + '.png') })
    }
  }
  const fill = async (text) => {
    await page.locator('input[name=name]').fill(text)
    await click('保存')
  }
  try {
    await click('开启 Bot Atlas 分组')
    await page.getByLabel('待答 1').first().waitFor()
    await shot('enabled')
    await click('新建业务')
    await fill('设计')
    await click('管理分组')
    await click('新建账号')
    await fill('春季')
    await click('移动或置顶')
    await shot('menu')
    await page.getByRole('button', { name: /↳.*春季/ }).click()
    await shot('nested')
    assert(
      await page
        .locator('[data-sidebar-section-title=bots]')
        .evaluate((el) => el.scrollWidth <= el.clientWidth)
    )
    await page.getByText('春季', { exact: true }).first().click()
    await shot('folded')
    assert.equal(await page.getByLabel('待答 1').count(), 1)
    await page.getByText('设计', { exact: true }).first().click()
    await page.reload()
    await page.getByLabel('待答 1').first().waitFor()
    assert.equal(await page.getByText('春季', { exact: true }).count(), 0)
    await page.getByText('设计', { exact: true }).first().click()
    await page.getByRole('button', { name: '管理分组' }).nth(1).click()
    await click('重命名')
    await fill('夏季')
    await page.getByText('夏季', { exact: true }).first().click()
    await click('移动或置顶')
    await click('置顶')
    await click('管理分组')
    await click('删除分组')
    await click('确认移除分组及下级，保留所有 Bot')
    await click('关闭 Bot Atlas 分组')
    await shot('off')
    assert.equal(await page.getByText('未分组', { exact: true }).count(), 0)
    console.log('Electron fixture passed')
  } catch (e) {
    await shot('failed')
    console.log((await page.locator('body').innerText()).slice(0, 550))
    throw e
  }
} finally {
  await close()
  if (!process.env.ATLAS_QA) fs.rmSync(dir, { recursive: true, force: true })
}
