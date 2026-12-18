const { BrowserWindow, app } = require('electron')
app.dock?.hide()
app.whenReady().then(async () => {
  const win = new BrowserWindow({
    show: false,
    width: 430,
    height: 880,
    webPreferences: { backgroundThrottling: false, sandbox: true }
  })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  await win.loadURL(process.env.ATLAS_URL)
})
