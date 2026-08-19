import { supabase } from "../config/supabase";

async function currentUserId() {
  // Đọc session cục bộ trước, tránh gọi mạng lặp lại cho mọi thao tác.
  const { data: sessionData } = await supabase.auth.getSession();
  if (sessionData.session?.user?.id) return sessionData.session.user.id;
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) throw new Error("Phiên đăng nhập đã hết hạn.");
  return data.user.id;
}

let remindersCache: { userId: string; loadedAt: number; items: any[] } | null = null;
let profileCache: { userId: string; loadedAt: number; item: any } | null = null;
const medicinesCache = new Map<string, { loadedAt: number; items: any[] }>();
const medicineLogsCache = new Map<string, { loadedAt: number; items: any[] }>();
let safetySettingsCache: { userId: string; loadedAt: number; item: any } | null = null;
let safetyHistoryCache: { userId: string; loadedAt: number; limit: number; items: any[] } | null = null;
let emergencyCache: { userId: string; loadedAt: number; items: any[] } | null = null;
let securityCamerasCache: { userId: string; loadedAt: number; items: any[] } | null = null;
const CACHE_TTL = 30_000;

async function requireData<T>(result: { data: T | null; error: any }) {
  if (result.error) throw result.error;
  return result.data as T;
}

export const VpsAppService = {
  profile: {
    get: async () => {
      const userId = await currentUserId();
      if (profileCache?.userId === userId && Date.now() - profileCache.loadedAt < CACHE_TTL) return profileCache.item;
      const item = requireData(
        await supabase.from("profiles").select("*").eq("id", userId).maybeSingle(),
      );
      const profile = await item;
      profileCache = { userId, loadedAt: Date.now(), item: profile };
      return profile;
    },
    update: async (fields: Record<string, unknown>) => {
      const userId = await currentUserId();
      const profile = await requireData(
        await supabase
          .from("profiles")
          .update({ ...fields, updated_at: new Date().toISOString() })
          .eq("id", userId)
          .select()
          .single(),
      );
      profileCache = { userId, loadedAt: Date.now(), item: profile };
      return profile;
    },
    setAppMode: async (mode: "relative" | "elder") => {
      const { data, error } = await supabase.auth.updateUser({ data: { app_mode: mode } });
      if (error || !data.user) throw error || new Error("Không thể lưu giao diện tài khoản.");
      return data.user;
    },
  },

  chat: {
    currentUserId,
    availableRecipients: async (limit = 12) => {
      const userId = await currentUserId();
      const [roomsResult, profilesResult] = await Promise.all([
        supabase
          .from("chat_rooms")
          .select("name,last_message_time")
          .order("last_message_time", { ascending: false })
          .limit(50),
        supabase
          .from("profiles")
          .select("id,full_name,email")
          .neq("id", userId)
          .limit(50),
      ]);
      const rooms = (await requireData(roomsResult)) || [];
      const profiles = (await requireData(profilesResult)) || [];
      const recentNames = new Set(
        rooms
          .map((room: any) => String(room.name || "").trim().toLocaleLowerCase("vi-VN"))
          .filter(Boolean),
      );
      return (profiles as any[])
        .sort(
          (a, b) =>
            Number(recentNames.has(String(b.full_name || "").trim().toLocaleLowerCase("vi-VN"))) -
            Number(recentNames.has(String(a.full_name || "").trim().toLocaleLowerCase("vi-VN"))),
        )
        .slice(0, limit);
    },
    rooms: async () => {
      const result = await supabase
        .from("chat_rooms")
        .select("id,type,name,last_message_text,last_message_time,created_at")
        .order("last_message_time", { ascending: false });
      return (await requireData(result)) || [];
    },
    room: async (roomId: string) => {
      const [room, messages, participants] = await Promise.all([
        supabase.from("chat_rooms").select("*").eq("id", roomId).single(),
        supabase
          .from("chat_messages")
          .select("*")
          .eq("room_id", roomId)
          .order("created_at", { ascending: true }),
        supabase
          .from("chat_participants")
          .select("room_id,profile_id,last_read_at")
          .eq("room_id", roomId),
      ]);
      const roomData: any = await requireData<any>(room);
      return {
        ...(roomData || {}),
        messages: (await requireData<any>(messages)) || [],
        // Read receipts are optional. A legacy RLS policy on VPS can reject
        // this query while the room/messages themselves remain readable.
        participants: participants.error ? [] : (participants.data || []),
      };
    },
    markRead: async (roomId: string) => {
      const userId = await currentUserId();
      return requireData(
        await supabase
          .from("chat_participants")
          .update({ last_read_at: new Date().toISOString() })
          .eq("room_id", roomId)
          .eq("profile_id", userId)
          .select()
          .single(),
      );
    },
    subscribe: (roomId: string, handlers: {
      onMessage?: (message: any) => void;
      onRead?: (participant: any) => void;
      onTyping?: (payload: any) => void;
    }) => {
      const channel = supabase
        .channel(`viegrand-chat-${roomId}`)
        .on("postgres_changes", { event: "INSERT", schema: "public", table: "chat_messages", filter: `room_id=eq.${roomId}` }, (payload) => handlers.onMessage?.(payload.new))
        .on("postgres_changes", { event: "UPDATE", schema: "public", table: "chat_participants", filter: `room_id=eq.${roomId}` }, (payload) => handlers.onRead?.(payload.new))
        .on("broadcast", { event: "typing" }, (event) => handlers.onTyping?.(event.payload));
      channel.subscribe();
      return channel;
    },
    subscribeRooms: (onChange: () => void) => {
      const channel = supabase
        .channel("viegrand-chat-rooms")
        .on("postgres_changes", { event: "*", schema: "public", table: "chat_rooms" }, onChange);
      channel.subscribe();
      return channel;
    },
    createRoom: async (otherUserId: string, name?: string) => {
      // Production RLS tạo phòng qua RPC SECURITY DEFINER, không cho insert participant trực tiếp từ app.
      const roomId = await requireData<string>(
        await supabase.rpc("create_or_get_direct_chat", { other_user_id: otherUserId }),
      );
      if (name) {
        await requireData(
          await supabase.from("chat_rooms").update({ name }).eq("id", roomId),
        );
      }
      return requireData<any>(
        await supabase.from("chat_rooms").select("*").eq("id", roomId).single(),
      );
      /* Legacy direct insert path kept below for reference; it is unreachable under production RLS.
      const userId = await currentUserId();
      const room: any = await requireData<any>(
        await supabase
          .from("chat_rooms")
          .insert({ type: "direct", name: name || "Phòng chat", last_message_text: null })
          .select()
          .single(),
      );
      await requireData(
        await supabase.from("chat_participants").insert([
          { room_id: room.id, profile_id: userId },
          { room_id: room.id, profile_id: otherUserId },
        ]),
      );
      return room; */
    },
    send: async (roomId: string, content: string, type = "text") => {
      const userId = await currentUserId();
      const message = await requireData(
        await supabase
          .from("chat_messages")
          .insert({ room_id: roomId, sender_id: userId, content, type })
          .select()
          .single(),
      );
      await requireData(
        await supabase
          .from("chat_rooms")
          .update({ last_message_text: content, last_message_time: new Date().toISOString() })
          .eq("id", roomId),
      );
      return message;
    },
    deleteMessage: async (messageId: string) => {
      const userId = await currentUserId();
      return requireData(
        await supabase
          .from("chat_messages")
          .update({ is_deleted: true, content: "Tin nhắn đã bị xóa", is_edited: true })
          .eq("id", messageId)
          .eq("sender_id", userId)
          .select()
          .single(),
      );
    },
  },

  medicines: {
    list: async (elderId?: string) => {
      const id = elderId || (await currentUserId());
      const cached = medicinesCache.get(id);
      if (cached && Date.now() - cached.loadedAt < CACHE_TTL) return cached.items;
      const medicines = await requireData(
        await supabase.from("medications").select("*").eq("elder_id", id).eq("is_active", true).order("created_at", { ascending: false }),
      );
      const ids = (medicines || []).map((item: any) => item.id);
      const schedules = ids.length
        ? await requireData(await supabase.from("medication_schedules").select("*").in("medication_id", ids).eq("is_active", true))
        : [];
      const items = (medicines || []).map((medicine: any) => ({
        ...medicine,
        schedules: (schedules || []).filter((item: any) => item.medication_id === medicine.id),
      }));
      medicinesCache.set(id, { loadedAt: Date.now(), items });
      return items;
    },
    add: async (data: { name: string; dosage?: string; instructions?: string; times?: string; daysOfWeek?: number[] }) => {
      const userId = await currentUserId();
      const medicine: any = await requireData<any>(
        await supabase
          .from("medications")
          .insert({ elder_id: userId, created_by: userId, name: data.name.trim(), dosage: data.dosage || null, instructions: data.instructions || null })
          .select()
          .single(),
      );
      const times = (data.times || "08:00").split(",").map((value) => value.trim()).filter(Boolean);
      if (times.length) {
        await requireData(
          await supabase.from("medication_schedules").insert(
            times.map((time_of_day) => ({
              medication_id: medicine.id,
              elder_id: userId,
              created_by: userId,
              time_of_day,
              days_of_week: data.daysOfWeek || [1, 2, 3, 4, 5, 6, 7],
              reminder_label: data.instructions || data.name,
            })),
          ),
        );
      }
      medicinesCache.delete(userId);
      return medicine;
    },
    deactivate: async (medicineId: string) => {
      const userId = await currentUserId();
      medicinesCache.delete(userId);
      return requireData(await supabase.from("medications").update({ is_active: false }).eq("id", medicineId).eq("elder_id", userId).select().single());
    },
    log: async (scheduleId: string, medicationId: string, status: "taken" | "missed" | "skipped", note?: string, scheduledFor?: string) => {
      const userId = await currentUserId();
      const saved = await requireData(await supabase.from("medication_logs").insert({ schedule_id: scheduleId, medication_id: medicationId, elder_id: userId, scheduled_for: scheduledFor || new Date().toISOString(), status, confirmed_by: userId, confirmed_at: new Date().toISOString(), note: note || null }).select().single());
      medicineLogsCache.delete(userId);
      return saved;
    },
    logs: async (elderId?: string) => {
      const id = elderId || (await currentUserId());
      const cached = medicineLogsCache.get(id);
      if (cached && Date.now() - cached.loadedAt < CACHE_TTL) return cached.items;
      const items = (await requireData(await supabase.from("medication_logs").select("*").eq("elder_id", id).order("scheduled_for", { ascending: false }).limit(200))) || [];
      medicineLogsCache.set(id, { loadedAt: Date.now(), items });
      return items;
    },
  },

  reminders: {
    list: async () => {
      const userId = await currentUserId();
      if (remindersCache?.userId === userId && Date.now() - remindersCache.loadedAt < 30_000) return remindersCache.items;
      const items = (await requireData(await supabase.from("reminders").select("*").eq("user_id", userId).order("remind_at", { ascending: true }))) || [];
      remindersCache = { userId, loadedAt: Date.now(), items };
      return items;
    },
    ensureDemo: async () => {
      const userId = await currentUserId();
      if (remindersCache?.userId === userId && Date.now() - remindersCache.loadedAt < 30_000) return remindersCache.items;
      const current = (await requireData(await supabase.from("reminders").select("*").eq("user_id", userId).order("remind_at", { ascending: true }))) || [];
      if (current.length) { remindersCache = { userId, loadedAt: Date.now(), items: current }; return current; }
      const now = Date.now();
      const rows = [
        { title: "Uống thuốc huyết áp", note: "Sau bữa sáng", remind_at: new Date(now + 60 * 60 * 1000).toISOString(), repeat_rule: "daily", is_active: true },
        { title: "Đo huyết áp", note: "Ngồi nghỉ 5 phút trước khi đo", remind_at: new Date(now + 4 * 60 * 60 * 1000).toISOString(), repeat_rule: "daily", is_active: true },
        { title: "Đi bộ nhẹ", note: "Khoảng 15–20 phút", remind_at: new Date(now + 24 * 60 * 60 * 1000).toISOString(), repeat_rule: "daily", is_active: true },
        { title: "Tái khám định kỳ", note: "Mang theo sổ theo dõi sức khỏe", remind_at: new Date(now + 3 * 24 * 60 * 60 * 1000).toISOString(), repeat_rule: "once", is_active: true },
        { title: "Kiểm tra nhịp tim", note: "Ghi nhận sau khi nghỉ ngơi", remind_at: new Date(now - 24 * 60 * 60 * 1000).toISOString(), repeat_rule: "once", is_active: false },
      ].map((item) => ({ ...item, user_id: userId }));
      const inserted = (await requireData(await supabase.from("reminders").insert(rows).select())) || [];
      remindersCache = { userId, loadedAt: Date.now(), items: inserted };
      return inserted;
    },
    add: async (data: { title: string; note?: string; remindAt: string; repeatRule?: string }) => {
      const userId = await currentUserId();
      remindersCache = null;
      return requireData(await supabase.from("reminders").insert({ user_id: userId, title: data.title.trim(), note: data.note || null, remind_at: data.remindAt, repeat_rule: data.repeatRule || "once", is_active: true }).select().single());
    },
    setActive: async (id: string, isActive: boolean) => {
      const userId = await currentUserId();
      remindersCache = null;
      return requireData(await supabase.from("reminders").update({ is_active: isActive, updated_at: new Date().toISOString() }).eq("id", id).eq("user_id", userId).select().single());
    },
    remove: async (id: string) => {
      const userId = await currentUserId();
      remindersCache = null;
      return requireData(await supabase.from("reminders").delete().eq("id", id).eq("user_id", userId));
    },
  },

  safety: {
    getSettings: async () => {
      const userId = await currentUserId();
      if (safetySettingsCache?.userId === userId && Date.now() - safetySettingsCache.loadedAt < CACHE_TTL) return safetySettingsCache.item;
      const item = (await requireData(await supabase.from("safety_checkin_settings").select("*").eq("user_id", userId).maybeSingle())) || { user_id: userId, enabled: false, custom_times: [] };
      safetySettingsCache = { userId, loadedAt: Date.now(), item };
      return item;
    },
    updateSettings: async (settings: any) => {
      const userId = await currentUserId();
      const item = await requireData(await supabase.from("safety_checkin_settings").upsert({ user_id: userId, ...settings, updated_at: new Date().toISOString() }).select().single());
      safetySettingsCache = { userId, loadedAt: Date.now(), item };
      return item;
    },
    checkIn: async (response = "safe", note?: string) => {
      const userId = await currentUserId();
      const item = await requireData(await supabase.from("safety_checkins").insert({ user_id: userId, status: "checked_in", response, note: note || null }).select().single());
      safetyHistoryCache = null;
      return item;
    },
    history: async (limit = 20) => {
      const userId = await currentUserId();
      if (safetyHistoryCache?.userId === userId && safetyHistoryCache.limit >= limit && Date.now() - safetyHistoryCache.loadedAt < CACHE_TTL) return safetyHistoryCache.items.slice(0, limit);
      const items = (await requireData(await supabase.from("safety_checkins").select("*").eq("user_id", userId).order("checked_at", { ascending: false }).limit(limit))) || [];
      safetyHistoryCache = { userId, loadedAt: Date.now(), limit, items };
      return items;
    },
  },

  emergency: {
    list: async () => {
      const userId = await currentUserId();
      if (emergencyCache?.userId === userId && Date.now() - emergencyCache.loadedAt < CACHE_TTL) return emergencyCache.items;
      const items = (await requireData(await supabase.from("emergency_contacts").select("*").eq("user_id", userId).order("priority", { ascending: true }))) || [];
      emergencyCache = { userId, loadedAt: Date.now(), items };
      return items;
    },
    save: async (contact: { id?: string; name: string; phone: string; relation?: string; priority?: number }) => {
      const userId = await currentUserId();
      const saved = await requireData(await supabase.from("emergency_contacts").upsert({ ...contact, user_id: userId, priority: contact.priority || 1, updated_at: new Date().toISOString() }).select().single());
      emergencyCache = null;
      return saved;
    },
    remove: async (id: string) => {
      const userId = await currentUserId();
      const result = await requireData(await supabase.from("emergency_contacts").delete().eq("id", id).eq("user_id", userId));
      emergencyCache = null;
      return result;
    },
    trigger: async (message?: string, latitude?: number, longitude?: number) => {
      const userId = await currentUserId();
      return requireData(await supabase.from("emergency_events").insert({ elder_id: userId, message: message || "Yêu cầu hỗ trợ khẩn cấp", latitude, longitude }).select().single());
    },
  },

  camera: {
    list: async () => {
      const userId = await currentUserId();
      return (await requireData(await supabase.from("camera_snapshots").select("*").eq("user_id", userId).order("captured_at", { ascending: false }).limit(20))) || [];
    },
    addSnapshot: async (imageUrl?: string, note?: string) => {
      const userId = await currentUserId();
      return requireData(await supabase.from("camera_snapshots").insert({ user_id: userId, image_url: imageUrl || null, note: note || null }).select().single());
    },
  },

  securityCameras: {
    list: async () => {
      const userId = await currentUserId();
      if (securityCamerasCache?.userId === userId && Date.now() - securityCamerasCache.loadedAt < CACHE_TTL) {
        return securityCamerasCache.items;
      }

      // RLS returns cameras owned by this account and cameras granted to it.
      const items = (await requireData(
        await supabase
          .from("security_cameras")
          .select("id, name, description, hls_url, thumbnail_url, is_active")
          .eq("is_active", true)
          .order("created_at", { ascending: true }),
      )) || [];
      securityCamerasCache = { userId, loadedAt: Date.now(), items };
      return items;
    },
    clearCache: () => {
      securityCamerasCache = null;
    },
  },

  stroke: {
    get: async () => {
      const userId = await currentUserId();
      return (await requireData(await supabase.from("stroke_risk_profiles").select("*").eq("user_id", userId).maybeSingle())) || null;
    },
    save: async (data: { score: number; riskLevel: string; profile: any }) => {
      const userId = await currentUserId();
      return requireData(await supabase.from("stroke_risk_profiles").upsert({ user_id: userId, score: data.score, risk_level: data.riskLevel, profile: data.profile, updated_at: new Date().toISOString() }).select().single());
    },
  },
};
