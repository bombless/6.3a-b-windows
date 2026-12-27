type Session = { id: string; url: string; title: string };
type ServerEvent = { type: string; data?: string; width?: number; height?: number; url?: string; title?: string; message?: string };

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const serverInput = $("server") as HTMLInputElement;
const tokenInput = $("token") as HTMLInputElement;
const profileInput = $("profile") as HTMLInputElement;
const addressInput = $("address") as HTMLInputElement;
const settings = $("settings");
const canvas = $("viewport") as HTMLCanvasElement;
const imeInput = $("ime-input") as HTMLTextAreaElement;
const ctx = canvas.getContext("2d")!;
const statusEl = $("status");
const pageTitle = $("page-title");
const empty = $("empty");
let socket: WebSocket | undefined;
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
const setStatus = (message: string) => { statusEl.textContent = message; };
const apiUrl = (path: string) => `${serverInput.value.replace(/\/$/, "")}${path}`;

async function connect() {
  localStorage.setItem("b-server", serverInput.value); localStorage.setItem("b-token", tokenInput.value); localStorage.setItem("b-profile", profileInput.value);
  setStatus("正在连接…");
  const response = await fetch(apiUrl("/v1/sessions"), { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${tokenInput.value}` }, body: JSON.stringify({ userId: profileInput.value, sessionId: `${profileInput.value}-main`.replace(/[^a-zA-Z0-9_-]/g, "-") }) });
  if (!response.ok) throw new Error(`连接失败（${response.status}）`);
  session = await response.json() as Session; addressInput.value = session.url;
  socket?.close();
  const wsUrl = apiUrl("/ws").replace(/^http/, "ws") + `?sessionId=${encodeURIComponent(session.id)}&token=${encodeURIComponent(tokenInput.value)}`;
  socket = new WebSocket(wsUrl);
  socket.onopen = () => setStatus("已连接");
  socket.onclose = () => setStatus("连接已断开");
  socket.onerror = () => setStatus("WebSocket 连接失败");
  socket.onmessage = (event) => handleEvent(JSON.parse(event.data) as ServerEvent);
  empty.classList.add("hidden");
}

function handleEvent(event: ServerEvent) {
  if (event.type === "frame" && event.data) {
    const seq = ++frameSeq;
    const width = event.width ?? remoteWidth;
    const height = event.height ?? remoteHeight;
    const image = new Image();
    image.onload = () => {
      if (seq <= latestDrawnSeq) return;
      latestDrawnSeq = seq;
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
