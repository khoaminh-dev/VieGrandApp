import { supabase } from "../config/supabase";

const API_BASE_URL =
  process.env.EXPO_PUBLIC_VPS_API_URL || "https://admin.viegrand.site";

type RequestOptions = RequestInit & { allowUnauthorized?: boolean };

export async function vpsRequest<T>(path: string, options: RequestOptions = {}) {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    headers: {
      Accept: "application/json",
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {}),
    },
  });

  const body = await response.json().catch(() => null);
  if (!response.ok && !options.allowUnauthorized) {
    const message =
      body?.message || body?.error || `VPS API lỗi HTTP ${response.status}`;
    throw new Error(message);
  }
  return { response, body: body as T };
}

export const VpsAdminService = {
  getMe: async () => (await vpsRequest<VpsMe>("/api/admin/me")).body,
  getOverview: async () => (await vpsRequest<VpsOverview>("/api/admin/overview")).body,
  getHealth: async () => (await vpsRequest<VpsHealth>("/api/admin/health")).body,
  getUsers: async (params: Record<string, string | number> = {}) =>
    (await vpsRequest<VpsListResponse>(`/api/admin/users${toQuery(params)}`)).body,
  getHealthMeasurements: async (params: Record<string, string | number> = {}) =>
    (
      await vpsRequest<VpsListResponse>(
        `/api/admin/health-measurements${toQuery(params)}`,
      )
    ).body,
  getChatRooms: async (params: Record<string, string | number> = {}) =>
    (await vpsRequest<VpsListResponse>(`/api/admin/chat/rooms${toQuery(params)}`)).body,
  getChatRoom: async (roomId: string) =>
    (await vpsRequest<VpsChatRoom>(`/api/admin/chat/rooms/${encodeURIComponent(roomId)}`)).body,
  deleteChatMessage: async (messageId: string) =>
    (await vpsRequest<{ ok: boolean; item: any }>(`/api/admin/chat/messages/${encodeURIComponent(messageId)}`, { method: "DELETE" })).body,
  getConversations: async (params: Record<string, string | number> = {}) =>
    (
      await vpsRequest<VpsListResponse>(
        `/api/admin/conversations${toQuery(params)}`,
      )
    ).body,
  getVoiceSessions: async (params: Record<string, string | number> = {}) =>
    (
      await vpsRequest<VpsListResponse>(
        `/api/admin/voice/sessions${toQuery(params)}`,
      )
    ).body,
  getAuditLogs: async (params: Record<string, string | number> = {}) =>
    (await vpsRequest<VpsListResponse>(`/api/admin/audit-logs${toQuery(params)}`)).body,
};

export class VpsFeatureUnavailableError extends Error {
  constructor(feature: string) {
    super(`Backend VPS chưa có API cho chức năng: ${feature}.`);
    this.name = "VpsFeatureUnavailableError";
  }
}

function toQuery(params: Record<string, string | number>) {
  const query = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => query.set(key, String(value)));
  const value = query.toString();
  return value ? `?${value}` : "";
}

export type VpsListResponse = {
  items: any[];
  meta?: { limit?: number; offset?: number; count?: number };
};

export type VpsMe = {
  userId: string;
  role: string;
  authMode: string;
  profile: any;
};

export type VpsOverview = {
  users?: { totalSample?: number; activeSample?: number };
  voice?: {
    activeSessions?: number;
    sessionsSample?: number;
    completedTurns?: number;
    errorTurns?: number;
    averageTotalMs?: number | null;
  };
  audit?: { recentCount?: number };
  moderation?: {
    restrictedUsers?: number;
    suspendedUsers?: number;
    pendingReviews?: number;
    flaggedReviews?: number;
  };
};

export type VpsHealth = {
  ok: boolean;
  dependencies?: { voiceBackend?: { ok: boolean; status: number } };
};

export type VpsChatRoom = {
  id: string;
  type?: string;
  name?: string | null;
  last_message_text?: string | null;
  last_message_time?: string | null;
  created_at?: string;
  participant_count?: number;
  message_count?: number;
  participants?: any[];
  messages?: any[];
};
