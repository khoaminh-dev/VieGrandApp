import { supabase } from "../config/supabase";

const EDGE_DATA_URL = (process.env.EXPO_PUBLIC_EDGE_DATA_URL || "https://data.viegrand.site").replace(/\/$/, "");
const DEFAULT_DEVICE_ID = process.env.EXPO_PUBLIC_WEARABLE_DEVICE_ID || "elder-demo-01";

export type EdgeTelemetry = {
  deviceId: string;
  heartRate: number;
  quality: number;
  motion: number;
  activity: "resting" | "walking" | "active" | "fall_alert";
  sampleCount: number;
  rejectedCount: number;
  measuredAt: string;
  receivedAt: string;
  source?: "uno_q" | "direct_ble";
  acceleration?: { x: number; y: number; z: number };
  fallDetectedAt?: string;
};

export type DirectBlePayload = {
  deviceId: string;
  bpm: number;
  motion: number;
  moving: boolean;
  acceleration: { x: number; y: number; z: number };
  ppgSamples: number[];
};

async function authHeader() {
  const { data } = await supabase.auth.getSession();
  if (!data.session?.access_token) throw new Error("Phiên đăng nhập đã hết hạn.");
  return { Authorization: `Bearer ${data.session.access_token}` };
}

export const EdgeTelemetryService = {
  deviceId: DEFAULT_DEVICE_ID,

  async latest(deviceId = DEFAULT_DEVICE_ID): Promise<EdgeTelemetry | null> {
    const response = await fetch(`${EDGE_DATA_URL}/v1/devices/${encodeURIComponent(deviceId)}/latest`, {
      headers: await authHeader(),
    });
    if (response.status === 404) return null;
    const body = await response.json().catch(() => null);
    if (!response.ok) throw new Error(body?.error || "Không thể tải dữ liệu thiết bị đeo.");
    return body?.telemetry || null;
  },

  async history(deviceId = DEFAULT_DEVICE_ID, limit = 60): Promise<EdgeTelemetry[]> {
    const response = await fetch(`${EDGE_DATA_URL}/v1/devices/${encodeURIComponent(deviceId)}/history?limit=${limit}`, {
      headers: await authHeader(),
    });
    if (response.status === 404) return [];
    const body = await response.json().catch(() => null);
    if (!response.ok) throw new Error(body?.error || "Không thể tải lịch sử thiết bị đeo.");
    return body?.telemetry || [];
  },

  async approvePairing(deviceId: string, code: string): Promise<void> {
    const response = await fetch(`${EDGE_DATA_URL}/v1/devices/claim/approve`, {
      method: "POST",
      headers: { ...(await authHeader()), "Content-Type": "application/json" },
      body: JSON.stringify({ deviceId, code: code.trim() }),
    });
    const body = await response.json().catch(() => null);
    if (!response.ok) throw new Error(body?.error || "Không thể ghép UNO Q.");
  },

  async ingestDirectBluetooth(payload: DirectBlePayload): Promise<EdgeTelemetry> {
    const response = await fetch(`${EDGE_DATA_URL}/v1/telemetry/direct-ingest`, {
      method: "POST",
      headers: { ...(await authHeader()), "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const body = await response.json().catch(() => null);
    if (!response.ok) throw new Error(body?.error || "Không thể gửi dữ liệu thiết bị.");
    const latest = await this.latest(payload.deviceId);
    if (!latest) throw new Error("VPS chưa trả về dữ liệu đã lọc.");
    return latest;
  },

  async setPhoneConnection(deviceId: string, enabled: boolean): Promise<void> {
    const response = await fetch(`${EDGE_DATA_URL}/v1/devices/${encodeURIComponent(deviceId)}/connection-mode`, {
      method: "POST",
      headers: { ...(await authHeader()), "Content-Type": "application/json" },
      body: JSON.stringify({ mode: enabled ? "phone" : "edge" }),
    });
    const body = await response.json().catch(() => null);
    if (!response.ok) throw new Error(body?.error || "Không thể cập nhật kết nối thiết bị.");
  },
};
