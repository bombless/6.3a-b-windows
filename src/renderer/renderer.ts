type Session = { id: string; url: string; title: string };
type ServerEvent = { type: string; data?: string; width?: number; height?: number; url?: string; title?: string; message?: string; html?: string; css?: string; reason?: string; skipped?: Record<string, number> };

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const serverInput = $("server") as HTMLInputElement;
const tokenInput = $("token") as HTMLInputElement;
const profileInput = $("profile") as HTMLInputElement;
const addressInput = $("address") as HTMLInputElement;
const settings = $("settings");
const canvas = $("viewport") as HTMLCanvasElement;
const htmlView = $("html-view");
const renderMode = $("render") as HTMLSelectElement;
const frameInfo = $("frame-info");
const imeInput = $("ime-input") as HTMLTextAreaElement;
const ctx = canvas.getContext("2d")!;
const statusEl = $("status");
const pageTitle = $("page-title");
const empty = $("empty");
let socket: WebSocket | undefined;
let streamUrl = "";
let fallback = "";
let session: Session | undefined;
let remoteWidth = 1366;
let remoteHeight = 768;
let frameSeq = 0;
let latestDrawnSeq = 0;
let composing = false;
let lastMouseMoveAt = 0;

serverInput.value = localStorage.getItem("b-server") ?? serverInput.value;
tokenInput.value = localStorage.getItem("b-token") ?? "";
profileInput.value = localStorage.getItem("b-profile") ?? profileInput.value;
renderMode.value = localStorage.getItem("b-render") === "html" ? "html" : "jpeg";
const setStatus = (message: string) => { statusEl.textContent = message; };
const apiUrl = (path: string) => `${serverInput.value.replace(/\/$/, "")}${path}`;

async function connect() {
  localStorage.setItem("b-server", serverInput.value); localStorage.setItem("b-token", tokenInput.value); localStorage.setItem("b-profile", profileInput.value);
  setStatus("正在连接…");
  const response = await fetch(apiUrl("/v1/sessions"), { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${tokenInput.value}` }, body: JSON.stringify({ userId: profileInput.value, sessionId: `${profileInput.value}-main`.replace(/[^a-zA-Z0-9_-]/g, "-") }) });
  if (!response.ok) throw new Error(`连接失败（${response.status}）`);
  session = await response.json() as Session; addressInput.value = session.url;
  streamUrl = apiUrl("/ws").replace(/^http/, "ws") + `?sessionId=${encodeURIComponent(session.id)}&token=${encodeURIComponent(tokenInput.value)}`;
  settings.classList.add("hidden");
  empty.classList.add("hidden");
  openStream();
}

function openStream() {
  socket?.close();
  latestDrawnSeq = ++frameSeq;
  htmlView.replaceChildren();
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  frameInfo.textContent = "";
  fallback = "";
  setStatus("正在连接…");
  const current = new WebSocket(streamUrl + "&render=" + renderMode.value);
  socket = current;
  current.onopen = () => { if (current === socket) setStatus("已连接"); };
  current.onclose = () => { if (current === socket) setStatus("连接已断开"); };
  current.onerror = () => { if (current === socket) setStatus("WebSocket 连接失败"); };
  current.onmessage = (event) => {
    if (current !== socket) return;
    const message = JSON.parse(event.data) as ServerEvent;
    // JPEG frames contain only ASCII metadata and base64.
    handleEvent(message, message.type === "html" ? new TextEncoder().encode(event.data).byteLength : event.data.length);
  };
}

renderMode.addEventListener("change", () => {
  localStorage.setItem("b-render", renderMode.value);
  if (streamUrl) openStream();
});

function fitHtml() {
  if (!htmlView.childElementCount) return;
  const rect = canvas.getBoundingClientRect();
  htmlView.style.width = remoteWidth + "px";
  htmlView.style.height = remoteHeight + "px";
  htmlView.style.transform = `translate(-50%, -50%) scale(${rect.width / remoteWidth}, ${rect.height / remoteHeight})`;
}
new ResizeObserver(fitHtml).observe(canvas);

function drawHtml(html: string, css: string, width: number, height: number) {
  const seq = ++frameSeq;
  const frame = document.createElement("iframe");
  frame.setAttribute("sandbox", "");
  frame.tabIndex = -1;
  frame.referrerPolicy = "no-referrer";
  frame.style.visibility = "hidden";
  frame.onload = () => {
    if (seq <= latestDrawnSeq) { frame.remove(); return; }
    latestDrawnSeq = seq;
    remoteWidth = width;
    remoteHeight = height;
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    if (frame === htmlView.firstElementChild) ctx.clearRect(0, 0, width, height);
    // The transparent canvas stays above the sandbox as the sole input surface.
    fitHtml();
    frame.style.visibility = "visible";
    while (frame.previousElementSibling) frame.previousElementSibling.remove();
  };
  frame.srcdoc = `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy"
    content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'">
    <style>${css}</style><body>${html}</body>`;
  htmlView.append(frame);
}

const skipLabels: Record<string, string> = { media: "媒体或嵌入", control: "特殊控件", image: "图片", layout: "复杂排版", style: "样式", size: "超限" };

function formatSkipped(skipped?: Record<string, number>) {
  if (!skipped) return "";
  const entries = Object.entries(skipped).filter(([, count]) => count > 0);
  if (!entries.length) return "";
  const total = entries.reduce((sum, [, count]) => sum + count, 0);
  return " · 跳过 " + total + " 项（" + entries.map(([key, count]) => (skipLabels[key] ?? key) + " " + count).join("、") + "）";
}

function handleEvent(event: ServerEvent, bytes: number) {
  const size = (bytes / 1024).toFixed(1) + " KiB";
  if (event.type === "fallback") {
    const reasons: Record<string, string> = { media: "媒体或嵌入内容", control: "特殊控件", image: "图片资源", layout: "复杂排版", style: "特殊样式", size: "页面过大", capture: "快照失败" };
    fallback = reasons[event.reason ?? ""] ?? "页面不支持";
  }
  if (event.type === "html" && renderMode.value === "html" && typeof event.html === "string" && typeof event.css === "string") {
    fallback = "";
    frameInfo.textContent = "HTML + CSS · " + size + formatSkipped(event.skipped);
    drawHtml(event.html, event.css, event.width ?? remoteWidth, event.height ?? remoteHeight);
  }
  if (event.type === "frame" && event.data) {
    const seq = ++frameSeq;
    const width = event.width ?? remoteWidth;
    const height = event.height ?? remoteHeight;
    const image = new Image();
    image.onload = () => {
      if (seq <= latestDrawnSeq) return;
      latestDrawnSeq = seq;
      htmlView.replaceChildren();
      const reason = renderMode.value === "html" ? "（" + (fallback ? "旧服务端回退：" + fallback : "服务端返回 JPEG") + "）" : "";
      frameInfo.textContent = "JPEG" + reason + " · " + size;
      remoteWidth = width;
      remoteHeight = height;
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;
      ctx.drawImage(image, 0, 0, width, height);
    };
    image.src = `data:image/jpeg;base64,${event.data}`;
  }
  if (event.type === "page") { if (event.url) addressInput.value = event.url; if (event.title !== undefined) { pageTitle.textContent = event.title; document.title = event.title ? `${event.title} · B Browser` : "B Browser"; } }
  if (event.type === "error") setStatus(event.message ?? "远程浏览器错误");
}

function send(message: unknown) { if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message)); }
function point(event: MouseEvent) { const rect = canvas.getBoundingClientRect(); return { x: Math.round((event.clientX - rect.left) * remoteWidth / rect.width), y: Math.round((event.clientY - rect.top) * remoteHeight / rect.height) }; }
function focusRemoteInput() { imeInput.focus({ preventScroll: true }); }
imeInput.addEventListener("focus", () => canvas.classList.add("canvas-focus"));
imeInput.addEventListener("blur", () => { composing = false; imeInput.value = ""; canvas.classList.remove("canvas-focus"); });
canvas.addEventListener("mousemove", (event) => {
  const now = performance.now();
  if (now - lastMouseMoveAt < 35) return;
  lastMouseMoveAt = now;
  const p = point(event);
  send({ type: "input", input: { type: "mouseMove", ...p } });
});
canvas.addEventListener("mousedown", (event) => {
  event.preventDefault();
  focusRemoteInput();
  const p = point(event);
  send({ type: "input", input: { type: "mouseDown", ...p, button: event.button === 2 ? "right" : event.button === 1 ? "middle" : "left", clickCount: event.detail } });
});
canvas.addEventListener("mouseup", (event) => {
  const p = point(event);
  send({ type: "input", input: { type: "mouseUp", ...p, button: event.button === 2 ? "right" : event.button === 1 ? "middle" : "left" } });
});
canvas.addEventListener("wheel", (event) => { event.preventDefault(); send({ type: "input", input: { type: "wheel", deltaX: event.deltaX, deltaY: event.deltaY } }); }, { passive: false });
canvas.addEventListener("contextmenu", (event) => event.preventDefault());

const MODIFIER_KEYS = new Set(["Control", "Shift", "Alt", "Meta", "CapsLock", "NumLock", "ScrollLock"]);
const IGNORED_KEYS = new Set(["Process", "Unidentified", "Dead"]);

function handleKeyDown(event: KeyboardEvent) {
  if (composing || event.isComposing || IGNORED_KEYS.has(event.key)) return;
  if (MODIFIER_KEYS.has(event.key)) return;
  const hasModifier = event.ctrlKey || event.altKey || event.metaKey;
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "v") return;
  event.preventDefault();
  if (hasModifier) {
    const parts: string[] = [];
    if (event.ctrlKey) parts.push("Control");
    if (event.altKey) parts.push("Alt");
    if (event.shiftKey) parts.push("Shift");
    if (event.metaKey) parts.push("Meta");
    parts.push(event.key === " " ? "Space" : event.key.length === 1 ? event.key.toLowerCase() : event.key);
    send({ type: "input", input: { type: "press", key: parts.join("+") } });
    return;
  }
  if (event.key.length === 1) {
    send({ type: "input", input: { type: "type", text: event.key } });
  } else {
    send({ type: "input", input: { type: "press", key: event.key } });
  }
}

imeInput.addEventListener("compositionstart", () => { composing = true; });
imeInput.addEventListener("compositionend", (event) => {
  composing = false;
  const text = event.data || imeInput.value;
  imeInput.value = "";
  if (text) send({ type: "input", input: { type: "type", text } });
});
imeInput.addEventListener("input", () => {
  if (composing) return;
  const text = imeInput.value;
  imeInput.value = "";
  if (text) send({ type: "input", input: { type: "type", text } });
});
imeInput.addEventListener("paste", (event) => {
  event.preventDefault();
  const text = event.clipboardData?.getData("text");
  if (text) send({ type: "input", input: { type: "type", text } });
});
imeInput.addEventListener("keydown", handleKeyDown);
canvas.addEventListener("keydown", handleKeyDown);

$("connect").addEventListener("click", () => void connect().catch((error) => setStatus(error instanceof Error ? error.message : "连接失败")));
$("settings-button").addEventListener("click", () => settings.classList.toggle("hidden"));
$("navigate-form").addEventListener("submit", (event) => { event.preventDefault(); let value = addressInput.value.trim(); if (!/^https?:\/\//i.test(value)) value = `https://${value}`; send({ type: "navigate", url: value }); });
$("reload").addEventListener("click", () => send({ type: "reload" }));
$("back").addEventListener("click", () => send({ type: "back" }));
$("forward").addEventListener("click", () => send({ type: "forward" }));
