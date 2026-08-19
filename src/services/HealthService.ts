import { supabase } from "../config/supabase";

const OCR_PROXY_URL = process.env.EXPO_PUBLIC_GROQ_OCR_URL || "https://admin.viegrand.site/api/ocr/health";

let recordsCache: { userId: string; loadedAt: number; records: any[] } | null = null;
const seededUsers = new Set<string>();

function normalizeRecords(data: any[]) {
  return (data || []).map((item: any) => ({
    ...item,
    sys: Number(item.systolic_bp ?? item.sys ?? 0),
    dia: Number(item.diastolic_bp ?? item.dia ?? 0),
    pulse: Number(item.heart_rate ?? item.pulse ?? 0),
  }));
}

export const HealthService = {
  ensureDemoRecords: async (days = 30) => {
    const { data: userData, error: authError } = await supabase.auth.getUser();
    if (authError || !userData.user) throw new Error("Phiên đăng nhập đã hết hạn.");

    const existing = await HealthService.getRecords(days);
    if (existing.length >= 10 || seededUsers.has(userData.user.id)) return existing;

    const samples = [
      [0, 128, 78, 74], [1, 134, 82, 78], [2, 121, 75, 70], [3, 142, 89, 84],
      [4, 130, 80, 76], [5, 126, 77, 72], [6, 148, 94, 88], [7, 137, 85, 81],
      [8, 119, 73, 68], [9, 132, 81, 77], [10, 125, 76, 71], [11, 145, 91, 86],
      [12, 129, 79, 75], [13, 139, 86, 82], [14, 123, 74, 69], [20, 136, 83, 79],
      [24, 131, 80, 76], [29, 127, 77, 73],
    ];
    const existingDates = new Set(existing.map((item: any) => new Date(item.measured_at || item.created_at || 0).toISOString().slice(0, 10)));
    const rows = samples
      .map(([daysAgo, sys, dia, pulse]) => {
        const measuredAt = new Date(Date.now() - Number(daysAgo) * 24 * 60 * 60 * 1000);
        return { measuredAt, sys, dia, pulse };
      })
      .filter(({ measuredAt }) => !existingDates.has(measuredAt.toISOString().slice(0, 10)))
      .map(({ measuredAt, sys, dia, pulse }) => ({
        user_id: userData.user!.id,
        systolic_bp: sys,
        diastolic_bp: dia,
        heart_rate: pulse,
        measured_at: measuredAt.toISOString(),
        source: "demo_seed",
        notes: "Dữ liệu mẫu để minh họa biểu đồ",
      }));

    if (rows.length) {
      const { data: inserted, error } = await supabase.from("health_measurement_sessions").insert(rows).select();
      if (error) throw error;
      seededUsers.add(userData.user.id);
      const combined = [...existing, ...normalizeRecords(inserted || [])];
      recordsCache = { userId: userData.user.id, loadedAt: Date.now(), records: combined };
      return combined.filter((item: any) => Date.parse(item.measured_at || item.created_at || "") >= Date.now() - days * 24 * 60 * 60 * 1000);
    }
    return HealthService.getRecords(days);
  },

  analyzeImage: async (base64Image: string) => {
    const { data: sessionData } = await supabase.auth.getSession();
    if (!sessionData.session?.access_token) throw new Error("Phiên đăng nhập đã hết hạn.");
    const response = await fetch(OCR_PROXY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${sessionData.session.access_token}` },
      body: JSON.stringify({ imageBase64: base64Image }),
    });
    const body = await response.json().catch(() => null);
    if (!response.ok) throw new Error(body?.message || body?.error || "Groq OCR không phản hồi.");
    const parsed = body;
    return {
      isValid: Boolean(parsed?.isValid) && Number(parsed?.sys) > 0 && Number(parsed?.dia) > 0,
      sys: Number(parsed?.sys) || 0,
      dia: Number(parsed?.dia) || 0,
      pulse: Number(parsed?.pulse) || 0,
      confidence: Number(parsed?.confidence) || 0,
      note: parsed?.note || "",
    };
  },

  evaluateHealth: (sys: number, dia: number) => {
    if (sys < 90 || dia < 60) return { status: "Huyết áp thấp", color: "#FFA500", advice: "Nên uống đủ nước và theo dõi thêm." };
    if (sys <= 120 && dia <= 80) return { status: "Bình thường", color: "#4CAF50", advice: "Sức khỏe tốt, hãy duy trì." };
    if (sys <= 129 && dia <= 80) return { status: "Bình thường cao", color: "#FFD700", advice: "Nên theo dõi thường xuyên." };
    if (sys <= 139 || dia <= 89) return { status: "Tăng huyết áp độ 1", color: "#FF8C00", advice: "Hạn chế ăn mặn và theo dõi thêm." };
    return { status: "Tăng huyết áp độ 2", color: "#FF0000", advice: "Nên liên hệ nhân viên y tế." };
  },

  saveRecord: async (data: any) => {
    const { data: userData, error: authError } = await supabase.auth.getUser();
    if (authError || !userData.user) throw new Error("Phiên đăng nhập đã hết hạn.");
    const { data: saved, error } = await supabase.from("health_measurement_sessions").insert({
      user_id: userData.user.id,
      systolic_bp: data.sys,
      diastolic_bp: data.dia,
      heart_rate: data.pulse,
      source: data.source || "groq_ocr",
      notes: data.note || null,
    }).select().single();
    if (error) throw error;
    return saved;
  },

  getRecords: async (days = 7) => {
    const { data: sessionData } = await supabase.auth.getSession();
    const userId = sessionData.session?.user?.id;
    const threshold = Date.now() - days * 24 * 60 * 60 * 1000;
    if (userId && recordsCache?.userId === userId && Date.now() - recordsCache.loadedAt < 30_000) {
      return recordsCache.records.filter((item: any) => Date.parse(item.measured_at || item.created_at || "") >= threshold);
    }
    const thresholdIso = new Date(threshold).toISOString();
    const { data, error } = await supabase.from("health_measurement_sessions").select("*").gte("measured_at", thresholdIso).order("measured_at", { ascending: false });
    if (error) throw error;
    const records = normalizeRecords(data || []);
    if (userId) recordsCache = { userId, loadedAt: Date.now(), records };
    return records;
  },
};
