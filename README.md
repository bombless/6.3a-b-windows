# b-windows

这是 B Browser 的 Windows 客户端，使用 Electron + TypeScript。窗口默认显示服务端返回的 JPEG 页面帧，鼠标、滚轮和键盘事件通过 WebSocket 回传给服务端 Chromium。登录 Cookie 保留在服务端。

工具栏可以在 JPEG 和「HTML + CSS（实验）」间切换。切换时重新连接同一个会话，保留当前页面。底栏显示实际格式和最近一条画面消息的 UTF-8 大小，包含 JSON 和内嵌图片。HTML 在禁用脚本和外部资源的沙箱 iframe 中绘制，透明画布负责转发操作。遇到不支持的内容会显示 JPEG 和回退原因。旧服务端仍可显示 JPEG。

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
