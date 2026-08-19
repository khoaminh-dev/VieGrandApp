import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT || 8092);
const ingestToken = process.env.EDGE_INGEST_TOKEN;
const viewerKey = process.env.EDGE_VIEWER_KEY;
const jwtSecret = process.env.SUPABASE_JWT_SECRET;
const storageDir = process.env.DATA_DIR || "/data";
const storageFile = path.join(storageDir, "filtered-telemetry.json");
const maxHistoryPerDevice = 5_000;
const maxBodyBytes = 32 * 1024;
const sseClients = new Map();
const waveformClients = new Map();
// Live PPG waves are intentionally memory-only. They are never included in
// `store`, the JSON persistence file, history, or application logs.
const liveWaveforms = new Map();
const claimLifetimeMs = 15 * 60 * 1000;
// This state deliberately contains only derived values. Raw optical samples sent
// by the phone in fallback mode are processed within the request and discarded.
const directFilterState = new Map();

fs.mkdirSync(storageDir, { recursive: true });

function loadStore() {
  try {
    const parsed = JSON.parse(fs.readFileSync(storageFile, "utf8"));
    return parsed && typeof parsed === "object" && parsed.devices ? { devices: parsed.devices, claims: parsed.claims || {} } : { devices: {}, claims: {} };
  } catch {
    return { devices: {}, claims: {} };
  }
}

let store = loadStore();
let writeTimer = null;

function persistSoon() {
  clearTimeout(writeTimer);
  writeTimer = setTimeout(() => {
    const temporaryFile = `${storageFile}.tmp`;
    fs.writeFileSync(temporaryFile, JSON.stringify(store));
    fs.renameSync(temporaryFile, storageFile);
  }, 250);
}

function sendJson(res, status, payload) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Authorization, Content-Type, X-VieGrand-Viewer-Key",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Cache-Control": "no-store",
  });
  res.end(JSON.stringify(payload));
}

function base64Url(value) {
  return Buffer.from(value).toString("base64url");
}

function verifiedSupabaseIdentity(token) {
  if (!jwtSecret) return null;
  const parts = String(token || "").split(".");
  if (parts.length !== 3) return null;
  try {
    const [encodedHeader, encodedPayload, signature] = parts;
    const header = JSON.parse(Buffer.from(encodedHeader, "base64url").toString("utf8"));
    const payload = JSON.parse(Buffer.from(encodedPayload, "base64url").toString("utf8"));
    if (header.alg !== "HS256" || !payload.sub || (payload.exp && payload.exp < Math.floor(Date.now() / 1000))) return null;
    const expected = base64Url(crypto.createHmac("sha256", jwtSecret).update(`${encodedHeader}.${encodedPayload}`).digest());
    return signature.length === expected.length && crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected)) ? { userId: payload.sub } : null;
  } catch {
    return null;
  }
}

function bearerToken(req) {
  const value = String(req.headers.authorization || "");
  return value.startsWith("Bearer ") ? value.slice(7) : "";
}

function isIngestAuthorized(req) {
  const token = bearerToken(req);
  return Boolean(ingestToken && token && token.length === ingestToken.length && crypto.timingSafeEqual(Buffer.from(token), Buffer.from(ingestToken)));
}

function viewerIdentity(req, url) {
  const suppliedKey = String(req.headers["x-viegrand-viewer-key"] || url.searchParams.get("viewer_key") || "");
  if (viewerKey && suppliedKey && suppliedKey.length === viewerKey.length && crypto.timingSafeEqual(Buffer.from(suppliedKey), Buffer.from(viewerKey))) return { admin: true, userId: null };
  return verifiedSupabaseIdentity(bearerToken(req));
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > maxBodyBytes) {
        reject(new Error("Payload is too large."));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        reject(new Error("Invalid JSON payload."));
      }
    });
    req.on("error", reject);
  });
}

function finite(value, minimum, maximum, fallback = null) {
  const number = Number(value);
  return Number.isFinite(number) && number >= minimum && number <= maximum ? number : fallback;
}

function normalizeAcceleration(value) {
  if (!value || typeof value !== "object") return null;
  const x = finite(value.x, -16, 16);
  const y = finite(value.y, -16, 16);
  const z = finite(value.z, -16, 16);
  if (x === null || y === null || z === null) return null;
  return {
    x: Math.round(x * 1000) / 1000,
    y: Math.round(y * 1000) / 1000,
    z: Math.round(z * 1000) / 1000,
  };
}

function normalizeTelemetry(input) {
  const deviceId = String(input?.deviceId || "").trim();
  const heartRate = finite(input?.heartRate, 30, 220);
  const quality = finite(input?.quality, 0, 100);
  const motion = finite(input?.motion, 0, 20, 0);
  const sampleCount = finite(input?.sampleCount, 1, 1_000_000, 1);
  const rejectedCount = finite(input?.rejectedCount, 0, 1_000_000, 0);
  const activity = String(input?.activity || "resting").toLowerCase();
  const source = input?.source === "direct_ble" ? "direct_ble" : "uno_q";
  const acceleration = normalizeAcceleration(input?.acceleration);
  const measuredAt = new Date(input?.measuredAt || Date.now());
  const fallDetectedAt = activity === "fall_alert" ? new Date(input?.fallDetectedAt || measuredAt) : null;

  if (!/^[a-zA-Z0-9_-]{3,80}$/.test(deviceId)) throw new Error("Invalid device id.");
  if (heartRate === null || quality === null || Number.isNaN(measuredAt.getTime())) throw new Error("Telemetry must be pre-filtered and valid.");
  if (fallDetectedAt && Number.isNaN(fallDetectedAt.getTime())) throw new Error("Invalid fall alert timestamp.");
  if (!['resting', 'walking', 'active', 'fall_alert'].includes(activity)) throw new Error("Invalid activity.");

  return {
    deviceId,
    heartRate: Math.round(heartRate * 10) / 10,
    quality: Math.round(quality),
    motion: Math.round(motion * 1000) / 1000,
    activity,
    sampleCount: Math.round(sampleCount),
    rejectedCount: Math.min(Math.round(rejectedCount), Math.round(sampleCount)),
    measuredAt: measuredAt.toISOString(),
    receivedAt: new Date().toISOString(),
    source,
    ...(acceleration ? { acceleration } : {}),
    ...(fallDetectedAt ? { fallDetectedAt: fallDetectedAt.toISOString() } : {}),
  };
}

function median(values) {
  if (!values.length) return 0;
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function cleanDirectBleTelemetry(input) {
  const deviceId = String(input?.deviceId || "").trim();
  const bpm = finite(input?.bpm, 1, 220);
  const motion = finite(input?.motion, 0, 20, 0);
  const moving = Boolean(input?.moving);
  const acceleration = normalizeAcceleration(input?.acceleration);
  const samples = Array.isArray(input?.ppgSamples) ? input.ppgSamples.slice(0, 120).map((value) => finite(value, 0, 0xffffffff)).filter((value) => value !== null) : [];

  if (!/^[a-zA-Z0-9_-]{3,80}$/.test(deviceId) || bpm === null || samples.length < 4) {
    throw new Error("Direct Bluetooth telemetry is incomplete.");
  }

  // PPG is assessed only to describe quality. The direct reading itself is
  // intentionally retained unchanged for the live demo.
  const sampleMedian = median(samples);
  const deviations = samples.map((value) => Math.abs(value - sampleMedian));
  const mad = median(deviations) || 1;
  const rejectedCount = samples.filter((value) => Math.abs(value - sampleMedian) > mad * 5).length;
  const variation = Math.min(70, Math.round((mad / Math.max(sampleMedian, 1)) * 2400));
  const quality = Math.max(20, Math.min(100, 100 - variation - (moving ? 15 : 0) - Math.round((rejectedCount / samples.length) * 35)));
  const activity = motion >= 2.4 ? "active" : moving || motion >= 1.25 ? "walking" : "resting";

  return normalizeTelemetry({
    deviceId,
    heartRate: bpm,
    quality,
    motion,
    activity,
    sampleCount: samples.length,
    rejectedCount,
    measuredAt: new Date().toISOString(),
    source: "direct_ble",
    ...(acceleration ? { acceleration } : {}),
  });
}

function hashSecret(secret) {
  return crypto.createHash("sha256").update(String(secret)).digest("hex");
}

function createClaimCode(secret) {
  return String(crypto.createHmac("sha256", "viegrand-edge-claim-code").update(secret).digest().readUInt32BE(0) % 1_000_000).padStart(6, "0");
}

function validClaimInput(input) {
  const deviceId = String(input?.deviceId || "").trim();
  const claimId = String(input?.claimId || "").trim();
  const secret = String(input?.secret || "").trim();
  if (!/^[a-zA-Z0-9_-]{3,80}$/.test(deviceId) || !/^[a-zA-Z0-9_-]{16,120}$/.test(claimId) || !/^[a-zA-Z0-9_-]{24,200}$/.test(secret)) throw new Error("Invalid pairing request.");
  return { deviceId, claimId, secret };
}

function publicDevice(deviceId) {
  const item = store.devices[deviceId];
  if (!item) return null;
  // Keep ownership available for the authorization check below. It is not
  // returned to API clients, only used while constructing the response.
  return { deviceId, ownerUserId: item.ownerUserId || null, latest: item.latest, history: item.history };
}

function broadcast(deviceId, payload) {
  const clients = sseClients.get(deviceId) || new Set();
  const message = `event: telemetry\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const client of clients) client.write(message);
}

function broadcastWaveform(deviceId, payload) {
  const clients = waveformClients.get(deviceId) || new Set();
  const message = `event: waveform\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const client of clients) client.write(message);
}

function compactWave(values) {
  if (!Array.isArray(values)) return [];
  return values.slice(-180).map((value) => finite(value, 0, 5_000_000)).filter((value) => value !== null).map((value) => Math.round(value));
}

function normalizeLiveWaveform(input) {
  const deviceId = String(input?.deviceId || "").trim();
  const rawWave = compactWave(input?.raw?.wave);
  const filteredWave = compactWave(input?.filtered?.wave);
  if (!/^[a-zA-Z0-9_-]{3,80}$/.test(deviceId) || rawWave.length < 2 || filteredWave.length < 2) throw new Error("Live waveform is incomplete.");
  return {
    deviceId,
    observedAt: new Date().toISOString(),
    raw: {
      wave: rawWave,
      bpm: finite(input?.raw?.bpm, 0, 220, 0),
      fingerPresent: Boolean(input?.raw?.fingerPresent),
      bpmValid: Boolean(input?.raw?.bpmValid),
      sampleCount: finite(input?.raw?.sampleCount, 0, 10_000_000, 0),
      rejectedCount: finite(input?.raw?.rejectedCount, 0, 10_000_000, 0),
    },
    filtered: {
      wave: filteredWave,
      heartRate: finite(input?.filtered?.heartRate, 0, 220, 0),
      quality: finite(input?.filtered?.quality, 0, 100, 0),
      motion: finite(input?.filtered?.motion, 0, 20, 0),
      activity: ["resting", "walking", "active", "fall_alert"].includes(input?.filtered?.activity) ? input.filtered.activity : "resting",
      fingerPresent: Boolean(input?.filtered?.fingerPresent),
      bpmValid: Boolean(input?.filtered?.bpmValid),
    },
  };
}

function recordTelemetry(telemetry) {
  const device = store.devices[telemetry.deviceId] || { latest: null, history: [] };
  if (!device.ownerUserId) throw new Error("Device must be paired before telemetry is accepted.");
  // Offline summaries can arrive after a newer live measurement. Preserve that
  // history, but never let it make the family app jump backwards.
  const isNewerThanLatest = !device.latest || Date.parse(telemetry.measuredAt) >= Date.parse(device.latest.measuredAt);
  if (isNewerThanLatest) device.latest = telemetry;
  device.history.push(telemetry);
  if (device.history.length > maxHistoryPerDevice) device.history.splice(0, device.history.length - maxHistoryPerDevice);
  store.devices[telemetry.deviceId] = device;
  persistSoon();
  if (isNewerThanLatest) broadcast(telemetry.deviceId, telemetry);
  return telemetry;
}

function presentationTelemetry(telemetry) {
  if (!telemetry) return null;
  return {
    heartRate: telemetry.heartRate,
    quality: telemetry.quality,
    motion: telemetry.motion,
    activity: telemetry.activity,
    acceleration: telemetry.acceleration || null,
    measuredAt: telemetry.measuredAt,
    receivedAt: telemetry.receivedAt,
    ...(telemetry.fallDetectedAt ? { fallDetectedAt: telemetry.fallDetectedAt } : {}),
  };
}

function deviceConnectionMode(device) {
  const command = device?.connectionCommand;
  if (!command || command.mode !== "phone") return "edge";
  if (!command.expiresAt || Date.parse(command.expiresAt) <= Date.now()) {
    delete device.connectionCommand;
    persistSoon();
    return "edge";
  }
  return "phone";
}

function contentType(file) {
  if (file.endsWith(".css")) return "text/css; charset=utf-8";
  if (file.endsWith(".js")) return "application/javascript; charset=utf-8";
  if (file.endsWith(".py")) return "text/plain; charset=utf-8";
  return "text/html; charset=utf-8";
}

function servePublic(res, file) {
  const normalized = path.normalize(file).replace(/^([.][.][\\/])+/, "");
  const absolutePath = path.join(__dirname, "public", normalized || "index.html");
  if (!absolutePath.startsWith(path.join(__dirname, "public"))) return sendJson(res, 403, { error: "Forbidden" });
  fs.readFile(absolutePath, (error, content) => {
    if (error) return sendJson(res, 404, { error: "Not found" });
    res.writeHead(200, { "Content-Type": contentType(absolutePath), "Cache-Control": "no-store" });
    res.end(content);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
  if (req.method === "OPTIONS") return sendJson(res, 204, {});
  if (req.method === "GET" && url.pathname === "/health") return sendJson(res, 200, { ok: true, service: "viegrand-edge-data", devices: Object.keys(store.devices).length });
  // Presentation view deliberately exposes the current derived demo values
  // only: no account identity, device ID, history, raw PPG, or camera data.
  if (req.method === "GET" && url.pathname === "/v1/presentation/telemetry") {
    const telemetry = presentationTelemetry(store.devices["elder-demo-01"]?.latest);
    return telemetry ? sendJson(res, 200, telemetry) : sendJson(res, 404, { error: "No live demo telemetry yet." });
  }
  // Deliberately narrow public presentation feed. It exposes only the current
  // in-memory waves from the physical demo unit: no history, account identity,
  // stored records, or access to other device IDs.
  if (req.method === "GET" && url.pathname === "/v1/presentation/waveform") {
    const waveform = liveWaveforms.get("elder-demo-01");
    return waveform ? sendJson(res, 200, waveform) : sendJson(res, 404, { error: "UNO Q has not relayed a live waveform yet." });
  }

  if (req.method === "POST" && url.pathname === "/v1/devices/claim/request") {
    try {
      const { deviceId, claimId, secret } = validClaimInput(await readJson(req));
      const existingDevice = store.devices[deviceId];
      if (existingDevice?.ownerUserId) return sendJson(res, 409, { error: "This device is already paired." });
      store.claims[claimId] = { deviceId, secretHash: hashSecret(secret), code: createClaimCode(secret), expiresAt: new Date(Date.now() + claimLifetimeMs).toISOString(), ownerUserId: null };
      persistSoon();
      return sendJson(res, 201, { claimId, code: store.claims[claimId].code, expiresAt: store.claims[claimId].expiresAt });
    } catch (error) {
      return sendJson(res, 400, { error: error?.message || "Invalid pairing request." });
    }
  }

  if (req.method === "POST" && url.pathname === "/v1/devices/claim/approve") {
    const identity = verifiedSupabaseIdentity(bearerToken(req));
    if (!identity) return sendJson(res, 401, { error: "Authentication required." });
    try {
      const body = await readJson(req);
      const deviceId = String(body?.deviceId || "").trim();
      if (!/^[a-zA-Z0-9_-]{3,80}$/.test(deviceId)) throw new Error("Invalid device id.");
      const claim = Object.values(store.claims).find((item) => item.deviceId === deviceId && item.code === String(body?.code || "") && Date.parse(item.expiresAt) > Date.now());
      if (!claim) return sendJson(res, 404, { error: "Pairing code is invalid or expired." });
      const device = store.devices[deviceId] || { latest: null, history: [] };
      if (device.ownerUserId && device.ownerUserId !== identity.userId) return sendJson(res, 403, { error: "This device belongs to another account." });
      device.ownerUserId = identity.userId;
      store.devices[deviceId] = device;
      claim.ownerUserId = identity.userId;
      persistSoon();
      return sendJson(res, 200, { paired: true, deviceId });
    } catch (error) {
      return sendJson(res, 400, { error: error?.message || "Invalid pairing approval." });
    }
  }

  if (req.method === "POST" && url.pathname === "/v1/devices/claim/poll") {
    try {
      const body = await readJson(req);
      const claimId = String(body?.claimId || "").trim();
      const secret = String(body?.secret || "").trim();
      if (!/^[a-zA-Z0-9_-]{16,120}$/.test(claimId) || !/^[a-zA-Z0-9_-]{24,200}$/.test(secret)) throw new Error("Invalid pairing request.");
      const claim = store.claims[claimId];
      if (!claim || claim.secretHash !== hashSecret(secret) || Date.parse(claim.expiresAt) <= Date.now()) return sendJson(res, 404, { error: "Pairing request is invalid or expired." });
      if (!claim.ownerUserId) return sendJson(res, 200, { status: "pending" });
      delete store.claims[claimId];
      persistSoon();
      return sendJson(res, 200, { status: "approved", deviceId: claim.deviceId, ingestToken });
    } catch (error) {
      return sendJson(res, 400, { error: error?.message || "Invalid pairing poll." });
    }
  }

  if (req.method === "POST" && url.pathname === "/v1/telemetry/ingest") {
    if (!isIngestAuthorized(req)) return sendJson(res, 401, { error: "Unauthorized" });
    try {
      const telemetry = normalizeTelemetry(await readJson(req));
      recordTelemetry(telemetry);
      return sendJson(res, 202, { accepted: true, deviceId: telemetry.deviceId, receivedAt: telemetry.receivedAt });
    } catch (error) {
      return sendJson(res, error?.message === "Device must be paired before telemetry is accepted." ? 409 : 400, { error: error?.message || "Invalid telemetry." });
    }
  }

  // Emergency fallback: the authenticated owner can relay short PPG batches
  // directly from their phone. Raw PPG is never added to store/history/logs;
  // only the derived, filtered summary below is retained and broadcast.
  if (req.method === "POST" && url.pathname === "/v1/telemetry/direct-ingest") {
    const identity = verifiedSupabaseIdentity(bearerToken(req));
    if (!identity) return sendJson(res, 401, { error: "Authentication required." });
    try {
      const body = await readJson(req);
      const deviceId = String(body?.deviceId || "").trim();
      const device = store.devices[deviceId];
      if (!device?.ownerUserId) return sendJson(res, 409, { error: "Device must be paired before direct Bluetooth fallback is used." });
      if (device.ownerUserId !== identity.userId) return sendJson(res, 403, { error: "You do not have access to this device." });
      const telemetry = cleanDirectBleTelemetry(body);
      recordTelemetry(telemetry);
      return sendJson(res, 202, { accepted: true, deviceId: telemetry.deviceId, receivedAt: telemetry.receivedAt, source: telemetry.source });
    } catch (error) {
      return sendJson(res, 400, { error: error?.message || "Invalid direct Bluetooth telemetry." });
    }
  }

  // The phone owner may temporarily request the wearable connection. UNO Q
  // polls this short-lived command and releases BLE; it automatically resumes
  // edge processing when the phone stops renewing the lease.
  const connectionModeMatch = url.pathname.match(/^\/v1\/devices\/([a-zA-Z0-9_-]{3,80})\/connection-mode$/);
  if (connectionModeMatch && req.method === "POST") {
    const identity = verifiedSupabaseIdentity(bearerToken(req));
    if (!identity) return sendJson(res, 401, { error: "Authentication required." });
    try {
      const [, deviceId] = connectionModeMatch;
      const device = store.devices[deviceId];
      if (!device?.ownerUserId) return sendJson(res, 404, { error: "Device has not been paired." });
      if (device.ownerUserId !== identity.userId) return sendJson(res, 403, { error: "You do not have access to this device." });
      const mode = String((await readJson(req))?.mode || "").toLowerCase();
      if (!['edge', 'phone'].includes(mode)) throw new Error("Invalid connection mode.");
      if (mode === "phone") {
        device.connectionCommand = { mode, expiresAt: new Date(Date.now() + 75_000).toISOString() };
      } else {
        delete device.connectionCommand;
      }
      store.devices[deviceId] = device;
      persistSoon();
      return sendJson(res, 200, { deviceId, mode: deviceConnectionMode(device), expiresAt: device.connectionCommand?.expiresAt || null });
    } catch (error) {
      return sendJson(res, 400, { error: error?.message || "Could not change connection mode." });
    }
  }

  const edgeControlMatch = url.pathname.match(/^\/v1\/edge\/devices\/([a-zA-Z0-9_-]{3,80})\/connection-mode$/);
  if (edgeControlMatch && req.method === "GET") {
    if (!isIngestAuthorized(req)) return sendJson(res, 401, { error: "Unauthorized" });
    const [, deviceId] = edgeControlMatch;
    const device = store.devices[deviceId];
    if (!device?.ownerUserId) return sendJson(res, 404, { error: "Device has not been paired." });
    return sendJson(res, 200, { deviceId, mode: deviceConnectionMode(device), expiresAt: device.connectionCommand?.expiresAt || null });
  }

  // Presentation relay: raw PPG is accepted only from the paired UNO Q,
  // retained in RAM for the currently connected viewer, and never persisted.
  if (req.method === "POST" && url.pathname === "/v1/telemetry/live-waveform") {
    if (!isIngestAuthorized(req)) return sendJson(res, 401, { error: "Unauthorized" });
    try {
      const waveform = normalizeLiveWaveform(await readJson(req));
      const device = store.devices[waveform.deviceId];
      if (!device?.ownerUserId) return sendJson(res, 409, { error: "Device must be paired before live relay is accepted." });
      liveWaveforms.set(waveform.deviceId, waveform);
      broadcastWaveform(waveform.deviceId, waveform);
      return sendJson(res, 202, { accepted: true, deviceId: waveform.deviceId, observedAt: waveform.observedAt });
    } catch (error) {
      return sendJson(res, 400, { error: error?.message || "Invalid live waveform." });
    }
  }

  const deviceMatch = url.pathname.match(/^\/v1\/devices\/([a-zA-Z0-9_-]{3,80})\/(latest|history|stream|waveform|waveform-stream)$/);
  if (deviceMatch) {
    const viewer = viewerIdentity(req, url);
    if (!viewer) return sendJson(res, 401, { error: "Unauthorized" });
    const [, deviceId, operation] = deviceMatch;
    const device = publicDevice(deviceId);
    if (device && !viewer.admin && device.ownerUserId !== viewer.userId) return sendJson(res, 403, { error: "You do not have access to this device." });
    if (operation === "latest") return device ? sendJson(res, 200, { deviceId, telemetry: device.latest }) : sendJson(res, 404, { error: "Device has not sent filtered telemetry yet." });
    if (operation === "history") {
      const limit = Math.max(1, Math.min(500, Number(url.searchParams.get("limit")) || 120));
      return device ? sendJson(res, 200, { deviceId, telemetry: device.history.slice(-limit) }) : sendJson(res, 404, { error: "Device has not sent filtered telemetry yet." });
    }
    if (operation === "waveform") {
      const waveform = liveWaveforms.get(deviceId);
      return waveform ? sendJson(res, 200, waveform) : sendJson(res, 404, { error: "UNO Q has not relayed a live waveform yet." });
    }
    if (operation === "waveform-stream") {
      res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive", "Access-Control-Allow-Origin": "*" });
      res.write("retry: 3000\n\n");
      const clients = waveformClients.get(deviceId) || new Set();
      clients.add(res);
      waveformClients.set(deviceId, clients);
      const current = liveWaveforms.get(deviceId);
      if (current) res.write(`event: waveform\ndata: ${JSON.stringify(current)}\n\n`);
      req.on("close", () => clients.delete(res));
      return;
    }
    res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive", "Access-Control-Allow-Origin": "*" });
    res.write("retry: 3000\n\n");
    const clients = sseClients.get(deviceId) || new Set();
    clients.add(res);
    sseClients.set(deviceId, clients);
    if (device?.latest) res.write(`event: telemetry\ndata: ${JSON.stringify(device.latest)}\n\n`);
    req.on("close", () => clients.delete(res));
    return;
  }

  if (req.method === "GET" && (url.pathname === "/" || url.pathname === "/index.html" || url.pathname === "/app.js" || url.pathname === "/styles.css" || url.pathname === "/ble-demo.css" || url.pathname === "/ble-demo.html" || url.pathname === "/ble-demo.js" || url.pathname === "/uno-q-main.py")) {
    return servePublic(res, url.pathname === "/" ? "index.html" : url.pathname.slice(1));
  }
  return sendJson(res, 404, { error: "Not found" });
});

server.listen(port, "0.0.0.0", () => console.log(`viegrand-edge-data listening on ${port}`));
