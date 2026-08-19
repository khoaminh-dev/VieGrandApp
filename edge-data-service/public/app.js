const host = window.location.hostname;
const serviceUrl = host === "data.viegrand.site" ? window.location.origin : "https://data.viegrand.site";
const rawValues = [];
const cleanValues = [];
let refreshTimer;

function setText(id, value) { document.getElementById(id).textContent = value; }
function connection(connected, text) {
  const node = document.getElementById("connection");
  node.textContent = text;
  node.className = `connection ${connected ? "online" : "offline"}`;
}
function draw(canvasId, points, color) {
  const canvas = document.getElementById(canvasId);
  const ctx = canvas.getContext("2d");
  const width = canvas.width, height = canvas.height;
  ctx.clearRect(0, 0, width, height);
  ctx.strokeStyle = "#d8e1eb"; ctx.lineWidth = 1;
  for (let y = 30; y < height; y += 45) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(width, y); ctx.stroke(); }
  if (points.length < 2) return;
  const min = Math.min(...points) - 4, max = Math.max(...points) + 4, span = Math.max(max - min, 1);
  ctx.strokeStyle = color; ctx.lineWidth = 4; ctx.lineJoin = "round"; ctx.beginPath();
  points.forEach((value, index) => {
    const x = (index / Math.max(points.length - 1, 1)) * width;
    const y = height - ((value - min) / span) * (height - 24) - 12;
    index ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
  });
  ctx.stroke();
}
function addPoint(values, value, canvasId, color) {
  values.push(value); if (values.length > 48) values.shift(); draw(canvasId, values, color);
}
function renderClean(item) {
  setText("cleanBpm", Number(item.heartRate).toFixed(0));
  setText("quality", `${item.quality}%`);
  setText("activity", { resting: "Đang nghỉ", walking: "Đang đi", active: "Đang hoạt động", fall_alert: "Cần kiểm tra" }[item.activity] || item.activity);
  setText("updatedAt", new Date(item.receivedAt || item.measuredAt).toLocaleTimeString("vi-VN"));
  addPoint(cleanValues, Number(item.heartRate), "cleanChart", "#1769e0");
  connection(true, "Đang nhận bản đã lọc");
}
async function loadFiltered() {
  const deviceId = document.getElementById("deviceId").value.trim();
  const key = document.getElementById("viewerKey").value.trim();
  if (!deviceId || !key) { connection(false, "Cần device ID và viewer key"); return; }
  const response = await fetch(`${serviceUrl}/v1/devices/${encodeURIComponent(deviceId)}/latest`, { headers: { "X-VieGrand-Viewer-Key": key } });
  if (!response.ok) throw new Error((await response.json().catch(() => ({}))).error || "Không nhận được dữ liệu");
  renderClean((await response.json()).telemetry);
}
function start() {
  clearInterval(refreshTimer);
  loadFiltered().catch((error) => connection(false, error.message));
  refreshTimer = setInterval(() => loadFiltered().catch((error) => connection(false, error.message)), 2000);
}

document.getElementById("connect").addEventListener("click", start);

function renderRaw(raw) {
  if (!raw) return;
  setText("rawBpm", Number(raw.heartRate || 0).toFixed(0));
  setText("rawSamples", raw.sampleCount ?? "—");
  setText("rawRejected", raw.rejectedCount ?? "—");
  setText("rawStatus", "Đang nhận trực tiếp từ UNO Q");
  addPoint(rawValues, Number(raw.heartRate || 0), "rawChart", "#ed6a5e");
}

// Khi cùng các file này được UNO Q phục vụ từ http://<uno-q>:8765,
// bridge mở WebSocket cục bộ /ws/raw. Cloud dashboard không mở raw channel.
if (host !== "data.viegrand.site") {
  const protocol = window.location.protocol === "https:" ? "wss" : "ws";
  const socket = new WebSocket(`${protocol}://${window.location.host}/ws/raw`);
  socket.addEventListener("message", (event) => {
    try { renderRaw(JSON.parse(event.data)); } catch { /* Ignore malformed local samples. */ }
  });
  socket.addEventListener("close", () => setText("rawStatus", "UNO Q chưa mở luồng raw cục bộ"));
}
