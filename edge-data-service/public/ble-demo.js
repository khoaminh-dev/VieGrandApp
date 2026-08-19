const DEVICE_NAME = "VieGrand-Wearable";
const SERVICE_UUID = "d45a4af1-2760-4e80-a5e1-b03ddb40ce01";
const VITALS_UUID = "d45a4af1-2760-4e80-a5e1-b03ddb40ce02";
const MOTION_UUID = "d45a4af1-2760-4e80-a5e1-b03ddb40ce03";
const WAVEFORM_UUID = "d45a4af1-2760-4e80-a5e1-b03ddb40ce04";

const rawCanvas = document.querySelector("#rawScope");
const cleanCanvas = document.querySelector("#cleanScope");
const rawBpm = document.querySelector("#rawBpm");
const cleanBpm = document.querySelector("#cleanBpm");
const rawCount = document.querySelector("#rawCount");
const signalQuality = document.querySelector("#signalQuality");
const status = document.querySelector("#bleStatus");
const connectButton = document.querySelector("#connectButton");
const motionState = document.querySelector("#motionState");
const accelX = document.querySelector("#accelX");
const accelY = document.querySelector("#accelY");
const accelZ = document.querySelector("#accelZ");

let device = null;
let rawWave = [];
let cleanWave = [];
let latestBpm = null;
let samplesReceived = 0;
let fingerPresent = false;
let lastMotion = { moving: false, magnitude: 0, x: 0, y: 0, z: 0 };
let lastPacketAt = 0;
let readTimer = null;
let watchdogTimer = null;

function setStatus(text, connected = false) {
  status.textContent = text;
  status.classList.toggle("offline", !connected);
  status.classList.toggle("online", connected);
}

function setButton(text, disabled = false) {
  connectButton.textContent = text;
  connectButton.disabled = disabled;
}

function bytes(dataView) {
  return new Uint8Array(dataView.buffer, dataView.byteOffset, dataView.byteLength);
}

function signed16(data, offset) {
  const value = data[offset] | (data[offset + 1] << 8);
  return value > 0x7fff ? value - 0x10000 : value;
}

function unsigned32(data, offset) {
  return (data[offset] | (data[offset + 1] << 8) | (data[offset + 2] << 16) | (data[offset + 3] << 24)) >>> 0;
}

function pushLimited(target, value, limit = 180) {
  target.push(value);
  if (target.length > limit) target.splice(0, target.length - limit);
}

function sizeCanvas(canvas) {
  const bounds = canvas.getBoundingClientRect();
  const ratio = Math.max(1, window.devicePixelRatio || 1);
  const width = Math.max(1, Math.floor(bounds.width * ratio));
  const height = Math.max(1, Math.floor(bounds.height * ratio));
  if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
  return { width, height };
}

function drawScope(canvas, samples, color, waitingText, label) {
  const context = canvas.getContext("2d");
  const { width, height } = sizeCanvas(canvas);
  context.clearRect(0, 0, width, height);
  context.fillStyle = "#071a2a";
  context.fillRect(0, 0, width, height);
  context.strokeStyle = "rgba(122, 163, 194, .18)";
  context.lineWidth = 1;
  for (let x = 0; x <= width; x += width / 12) { context.beginPath(); context.moveTo(x, 0); context.lineTo(x, height); context.stroke(); }
  for (let y = 0; y <= height; y += height / 5) { context.beginPath(); context.moveTo(0, y); context.lineTo(width, y); context.stroke(); }
  if (samples.length < 2) {
    context.fillStyle = "rgba(215, 232, 245, .64)";
    context.font = `${Math.max(12, width / 36)}px system-ui`;
    context.fillText(waitingText, width * 0.06, height * 0.52);
    return;
  }
  const minimum = Math.min(...samples);
  const maximum = Math.max(...samples);
  const range = Math.max(1, maximum - minimum);
  const padding = Math.max(18, width * 0.025);
  context.beginPath();
  samples.forEach((sample, index) => {
    const x = padding + (index / (samples.length - 1)) * (width - padding * 2);
    const y = padding + (1 - (sample - minimum) / range) * (height - padding * 2);
    if (index === 0) context.moveTo(x, y); else context.lineTo(x, y);
  });
  context.strokeStyle = color;
  context.lineWidth = Math.max(2, width / 260);
  context.shadowColor = color;
  context.shadowBlur = 12;
  context.stroke();
  context.shadowBlur = 0;
  context.fillStyle = "rgba(215, 232, 245, .62)";
  context.font = `${Math.max(10, width / 48)}px system-ui`;
  context.fillText(label, padding, height - padding / 2);
}

function render() {
  rawCount.textContent = String(samplesReceived);
  rawBpm.textContent = latestBpm === null ? "—" : String(Math.round(latestBpm));
  cleanBpm.textContent = latestBpm === null ? "—" : String(Math.round(latestBpm));
  signalQuality.textContent = fingerPresent ? "Đang nhận" : "Chưa đặt tay";
  drawScope(rawCanvas, rawWave, "#ff7168", "Nhấn Kết nối thiết bị để bắt đầu", "LIVE PPG");
  drawScope(cleanCanvas, cleanWave, "#46e7d5", "Đang chờ tín hiệu từ thiết bị", "LIVE PPG");
  motionState.textContent = lastMotion.moving ? `Có chuyển động · ${lastMotion.magnitude.toFixed(2)}g` : `Đang yên · ${lastMotion.magnitude.toFixed(2)}g`;
  accelX.textContent = lastPacketAt ? lastMotion.x.toFixed(2) : "—";
  accelY.textContent = lastPacketAt ? lastMotion.y.toFixed(2) : "—";
  accelZ.textContent = lastPacketAt ? lastMotion.z.toFixed(2) : "—";
}

function resetMeasurement() {
  rawWave = []; cleanWave = []; latestBpm = null;
  samplesReceived = 0; fingerPresent = false; lastMotion = { moving: false, magnitude: 0, x: 0, y: 0, z: 0 };
  render();
}

function characteristicHandler(event) {
  handleCharacteristic(event.target);
}

function handleCharacteristic(characteristic, value = characteristic.value) {
  const data = bytes(value);
  if (data[0] !== 0x56) return;
  lastPacketAt = Date.now();
  if (characteristic.uuid.toLowerCase() === VITALS_UUID) {
    if (data.length < 16) return;
    const flags = data[2];
    fingerPresent = Boolean(flags & 0x02);
    const bpm = signed16(data, 4) / 10;
    latestBpm = Number.isFinite(bpm) && bpm > 0 ? bpm : null;
    render();
  }
  if (characteristic.uuid.toLowerCase() === MOTION_UUID) {
    if (data.length < 12) return;
    const ax = signed16(data, 4) / 1000;
    const ay = signed16(data, 6) / 1000;
    const az = signed16(data, 8) / 1000;
    lastMotion = { moving: Boolean(data[2] & 0x02), magnitude: Math.sqrt(ax * ax + ay * ay + az * az), x: ax, y: ay, z: az };
    render();
  }
  if (characteristic.uuid.toLowerCase() === WAVEFORM_UUID) {
    if (data.length < 8) return;
    pushLimited(rawWave, unsigned32(data, 4));
    cleanWave = [...rawWave];
    samplesReceived += 1;
    render();
  }
}

async function disconnect() {
  clearInterval(readTimer);
  clearInterval(watchdogTimer);
  readTimer = null;
  watchdogTimer = null;
  if (device?.gatt?.connected) device.gatt.disconnect();
}

async function connect() {
  if (!navigator.bluetooth) {
    setStatus("Trình duyệt này chưa hỗ trợ Bluetooth", false);
    return;
  }
  try {
    setButton("Đang tìm thiết bị…", true);
    setStatus("Chọn VieGrand-Wearable trong cửa sổ kết nối", false);
    device = await navigator.bluetooth.requestDevice({ filters: [{ name: DEVICE_NAME }], optionalServices: [SERVICE_UUID] });
    device.addEventListener("gattserverdisconnected", () => {
      clearInterval(readTimer);
      clearInterval(watchdogTimer);
      readTimer = null;
      watchdogTimer = null;
      setStatus("Kết nối đã ngắt", false);
      setButton("Kết nối lại");
    });
    setStatus("Đang kết nối…", false);
    const server = await device.gatt.connect();
    const service = await server.getPrimaryService(SERVICE_UUID);
    resetMeasurement();
    const [vitals, motion, waveform] = await Promise.all([
      service.getCharacteristic(VITALS_UUID), service.getCharacteristic(MOTION_UUID), service.getCharacteristic(WAVEFORM_UUID),
    ]);
    const characteristics = [vitals, motion, waveform];
    characteristics.forEach((characteristic) => characteristic.addEventListener("characteristicvaluechanged", characteristicHandler));
    // Some desktop Bluetooth stacks acknowledge notification subscriptions but
    // drop the first callback. Read the current values too, so the demo never
    // looks connected while blank and it recovers from that stack quirk.
    await Promise.all(characteristics.map((characteristic) => characteristic.startNotifications()));
    const readCurrentValues = async () => {
      if (!device?.gatt?.connected) return;
      await Promise.all(characteristics.map(async (characteristic) => {
        try {
          handleCharacteristic(characteristic, await characteristic.readValue());
        } catch { /* notifications remain the primary transport */ }
      }));
    };
    await readCurrentValues();
    readTimer = setInterval(readCurrentValues, 700);
    watchdogTimer = setInterval(() => {
      if (device?.gatt?.connected && Date.now() - lastPacketAt > 4_000) {
        setStatus("Đã kết nối nhưng chưa nhận packet", false);
      }
    }, 1_000);
    setStatus("Đang nhận dữ liệu trực tiếp", true);
    setButton("Ngắt kết nối");
  } catch (error) {
    const rawMessage = error?.message || "";
    const message = error?.name === "NotFoundError" ? "Bạn chưa chọn thiết bị" : rawMessage.includes("GATT Server is disconnected") ? "Kết nối vừa bị ngắt. Hãy thử lại." : (rawMessage || "Không thể kết nối thiết bị");
    setStatus(message, false);
    setButton("Kết nối thiết bị");
  }
}

connectButton.addEventListener("click", () => { if (device?.gatt?.connected) disconnect(); else connect(); });
window.addEventListener("resize", render);
render();
