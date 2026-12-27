# b-windows

这是 B Browser 的 Windows 客户端，使用 Electron + TypeScript。窗口显示服务端返回的 JPEG 页面帧，鼠标、滚轮和键盘事件通过 WebSocket 回传给服务端 Chromium。应用本身不会把知乎、小红书等目标网页加载到本机，因此登录 Cookie 保留在服务端。

## 开发

```powershell
npm install
npm run dev
```

打开“连接设置”，填写 `b-server` 的 HTTPS 地址、`BROWSER_API_TOKEN` 和 Profile。两个设备使用相同 Profile 名称时会连接到同一服务端状态。

## 打包

```powershell
npm run dist
```

`release` 目录会生成 NSIS 安装程序和 zip。创建 `v*` tag 后 GitHub Actions 会把它们上传到 GitHub Release。
