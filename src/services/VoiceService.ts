import { supabase } from "../config/supabase";

const VOICE_WS_URL = (process.env.EXPO_PUBLIC_VPS_VOICE_WS_URL || "wss://chat.viegrand.site/voice").replace(/\/$/, "");

export type VoiceActionName = "navigate" | "go_back" | "health_summary" | "stroke_summary" | "safety_checkin" | "reminders_list" | "medicines_list" | "medicine_log" | "chat_contacts_list" | "chat_open" | "chat_send" | "emergency_trigger" | "emergency_call" | "profile_update";
export type VoiceDestination = "home" | "health" | "health_chart" | "health_capture" | "chat" | "reminders" | "safety_checkin" | "stroke_risk" | "medicines" | "contacts" | "settings" | "profile" | "security";

export interface VoiceAction {
  id: string;
  name: VoiceActionName;
  destination?: VoiceDestination;
  parameters: Record<string, unknown>;
  requiresConfirmation: boolean;
}

export type VoiceAgentResponse =
  | { type: "ACTION"; action: VoiceAction; message: string }
  | { type: "CHAT"; content: string };

const AVAILABLE_ACTIONS = [
  "navigate_home", "navigate_health", "navigate_health_chart", "navigate_health_capture", "navigate_chat",
  "navigate_reminders", "navigate_safety_checkin", "navigate_stroke_risk", "navigate_medicines",
  "navigate_contacts", "navigate_settings", "navigate_profile", "navigate_security",
  "go_back", "health_summary", "stroke_summary", "safety_checkin", "reminders_list", "medicines_list",
  "medicine_log", "chat_contacts_list", "chat_open", "chat_send", "emergency_trigger", "emergency_call", "profile_update",
];

function makeSessionId() {
  return `app-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function localFallback(text: string): VoiceAction | null {
  const normalized = text.toLowerCase();
  const destination: VoiceDestination | null = normalized.includes("biểu đồ") ? "health_chart"
    : normalized.includes("sức khỏe") || normalized.includes("huyết áp") || normalized.includes("nhịp tim") ? "health"
      : normalized.includes("tin nhắn") || normalized.includes("chat") ? "chat"
        : normalized.includes("nhắc nhở") ? "reminders"
          : normalized.includes("điểm danh") ? "safety_checkin"
            : normalized.includes("nguy cơ") ? "stroke_risk"
              : normalized.includes("thuốc") ? "medicines"
                : normalized.includes("cài đặt") ? "settings"
                  : normalized.includes("hồ sơ") ? "profile"
                    : normalized.includes("khẩn cấp") || normalized.includes("liên hệ") ? "contacts"
                      : normalized.includes("trang chủ") || normalized === "home" ? "home" : null;
  return destination ? { id: `local-${Date.now()}`, name: "navigate", destination, parameters: {}, requiresConfirmation: false } : null;
}

function isVoiceAction(value: any): value is VoiceAction {
  return Boolean(value && typeof value.id === "string" && typeof value.name === "string" && typeof value.parameters === "object");
}

export const VoiceService = {
  availableActions: AVAILABLE_ACTIONS,
  processUserRequest: async (text: string): Promise<VoiceAgentResponse> => {
    const { data } = await supabase.auth.getSession();
    const sessionId = makeSessionId();
    const token = data.session?.access_token;

    return new Promise<VoiceAgentResponse>((resolve) => {
      const socket = new WebSocket(VOICE_WS_URL);
      let settled = false;
      let proposedAction: VoiceAction | null = null;
      let sessionStarted = false;
      let userTextSent = false;
      const fallbackAction = localFallback(text);
      const timeout = setTimeout(() => finish(new Error("Voice backend timeout.")), 30_000);

      const finish = (error?: Error, response?: VoiceAgentResponse) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        try {
          socket.send(JSON.stringify({ type: "session.end", sessionId }));
          socket.close();
        } catch {
          // Socket may already be closed.
        }
        if (error && fallbackAction) resolve({ type: "ACTION", action: fallbackAction, message: "Dạ, cháu đã mở chức năng bác vừa yêu cầu." });
        else if (error) resolve({ type: "CHAT", content: "Dạ, hiện máy chủ AI đang bận. Bác thử nói lại sau một chút nhé." });
        else resolve(response!);
      };

      const sendUserText = () => {
        if (userTextSent) return;
        userTextSent = true;
        socket.send(JSON.stringify({ type: "user.text", sessionId, text, context: { availableActions: AVAILABLE_ACTIONS, locale: "vi-VN", accessibilityMode: "elder" } }));
      };

      socket.onopen = () => {
        socket.send(JSON.stringify({ type: "session.start", sessionId, language: "vi", ...(token ? { authToken: token } : {}), context: { availableActions: AVAILABLE_ACTIONS } }));
      };

      socket.onmessage = (event) => {
        try {
          const message = JSON.parse(String(event.data));
          if (message.type === "session.started" || (message.type === "state" && (message.state === "idle" || message.state === "started") && !sessionStarted)) {
            sessionStarted = true;
            sendUserText();
          }
          if (message.type === "assistant.action.proposed" && isVoiceAction(message.action)) proposedAction = message.action;
          if (message.type === "assistant.text.done") {
            const content = String(message.text || "").trim();
            if (!content) return finish(new Error("Voice backend returned an empty response."));
            if (proposedAction) finish(undefined, { type: "ACTION", action: proposedAction, message: content });
            else finish(undefined, { type: "CHAT", content });
          }
          if (message.type === "state" && message.state === "error") finish(new Error(message.message || "Voice backend error."));
          if (message.type === "error") finish(new Error(message.message || "Voice backend error."));
        } catch {
          finish(new Error("Invalid response from voice backend."));
        }
      };
      socket.onerror = () => finish(new Error("Không thể kết nối voice backend VPS."));
      socket.onclose = () => { if (!settled) finish(new Error("Voice backend đã đóng kết nối.")); };
    });
  },
};
