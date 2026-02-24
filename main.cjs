const { app, BrowserWindow, desktopCapturer, ipcMain } = require('electron');
const path = require('path');

// 💡 必须：关闭硬件加速，否则在透明窗口下容易出现黑屏或截图失效
app.disableHardwareAcceleration();

function createWindow() {
  const win = new BrowserWindow({
    width: 1920,
    height: 1080,
    frame: false,
    transparent: true,
    hasShadow: false,
    // 💡 关键：确保底色完全透明，否则会显示黑灰色背景
    backgroundColor: '#00000000', 
    webPreferences: {
      nodeIntegration: true,
      contextIsolation: false,
      webSecurity: false,
    },
  });

  // 💡 初始状态：居中显示，且绝对不能忽略鼠标，否则菜单点不动
  win.center();
  win.setIgnoreMouseEvents(false);

  // 💡 强制适配你的开发环境地址
  // 如果窗口 A 显示的是 5173，请把下面的 3000 改成 5173
  const devUrl = 'http://localhost:3000'; 
  
  // 自动判断加载远程开发服务器还是本地打包文件
  const isDev = process.env.NODE_ENV === 'development' || !app.isPackaged;
  
  if (isDev) {
    win.loadURL(devUrl).catch(() => {
      console.error("无法连接到 Vite 服务器，请确保窗口 A 已运行并显示端口 3000");
    });
  } else {
    win.loadFile(path.join(__dirname, 'dist/index.html'));
  }

  // 处理屏幕捕获请求
  win.webContents.session.setDisplayMediaRequestHandler((request, callback) => {
    desktopCapturer.getSources({ types: ['screen'] }).then((sources) => {
      // 默认选择第一个屏幕
      callback({ video: sources[0], audio: 'loopback' });
    });
  });

  // 窗口控制核心 IPC
  ipcMain.on('window-control', (event, action, data) => {
    switch (action) {
      case 'close':
        app.quit();
        break;
      case 'minimize':
        win.minimize();
        break;
      case 'set-always-on-top':
        // 'screen-saver' 级别可以确保它钉在最前面，不会被浏览器盖住
        win.setAlwaysOnTop(true, 'screen-saver');
        break;
      case 'unset-always-on-top':
        win.setAlwaysOnTop(false);
        break;
      case 'hide':
        win.hide();
        break;
      case 'show':
        win.show();
        win.focus();
        break;
      case 'enter-selection':
        // 框选时必须可以点击
        win.setIgnoreMouseEvents(false);
        break;
      case 'exit-selection':
        // 这里根据需要调整，建议先保持 false 以便操作菜单
        win.setIgnoreMouseEvents(false);
        break;
    }
  });

  // 响应 App.tsx 传来的鼠标穿透请求
  ipcMain.on('set-ignore-mouse-events', (event, ignore) => {
    // forward: true 允许点击事件穿透到下层窗口
    win.setIgnoreMouseEvents(ignore, { forward: true });
  });

  ipcMain.on('set-window-opacity', (event, opacity) => {
    win.setOpacity(opacity);
  });
}

app.whenReady().then(() => {
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});