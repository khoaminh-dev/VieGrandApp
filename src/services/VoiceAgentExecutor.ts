import * as Linking from "expo-linking";
import { supabase } from "../config/supabase";
import { HealthService } from "./HealthService";
import { VpsAppService } from "./VpsAppService";
import type { VoiceAction } from "./VoiceService";

const HIDDEN_LEGACY_PROFILE_IDS = new Set([
  "5ebce002-4989-4072-af2b-143136c6138f", "dbe6f297-c58e-4014-a606-d01b08ab3ce4", "58522377-b65e-46f7-928a-8a36d76589a6",
  "51605795-9db5-4b46-ab97-f4e26d8ee52f", "e14080d3-d0db-47e9-acae-8abe5d765229", "a8cf2a47-4152-4516-b502-516f345bafd2",
  "10356cf0-ecb1-421f-93ce-9a63d094b46a", "4ca58e64-118a-4ca5-8d0f-b22d3930943e", "7539ca8e-15b5-463f-a255-c8a6d4413d91",
]);

type AppRouter = {
  push: (href: any) => void;
  replace: (href: any) => void;
  back: () => void;
};

export interface VoiceActionExecution {
  message: string;
  closeVoice?: boolean;
}

function compactName(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/đ/g, "d").trim();
}

function scheduledFor(time: string) {
  const [hours, minutes] = String(time).slice(0, 5).split(":").map(Number);
  const at = new Date();
  at.setHours(Number.isFinite(hours) ? hours : 8, Number.isFinite(minutes) ? minutes : 0, 0, 0);
  return at.toISOString();
}

function roundedAverage(records: any[], field: "sys" | "dia" | "pulse") {
  return Math.round(records.reduce((total, record) => total + Number(record[field] || 0), 0) / records.length);
}

function describeTrend(records: any[], field: "sys" | "pulse", unit: string) {
  if (records.length < 4) return "chưa đủ lần đo để kết luận xu hướng rõ ràng";
  const midpoint = Math.ceil(records.length / 2);
  const earlier = roundedAverage(records.slice(0, midpoint), field);
  const later = roundedAverage(records.slice(midpoint), field);
  const difference = later - earlier;
  const threshold = field === "sys" ? 4 : 3;
  if (difference >= threshold) return `có xu hướng tăng khoảng ${difference} ${unit}`;
  if (difference <= -threshold) return `có xu hướng giảm khoảng ${Math.abs(difference)} ${unit}`;
  return "khá ổn định";
}

function assessRestingPulse(pulse: number) {
  if (pulse >= 60 && pulse <= 100) return "nằm trong khoảng thường gặp ở người lớn khi đang nghỉ";
  if (pulse >= 50 && pulse < 60) return "hơi chậm so với khoảng thường gặp khi nghỉ; điều này có thể bình thường ở một số người, nhưng nên theo dõi nếu bác chóng mặt, mệt hoặc ngất";
  if (pulse > 100) return "nhanh hơn khoảng thường gặp khi đang nghỉ; bác nên nghỉ yên 5 phút rồi đo lại, và liên hệ nhân viên y tế nếu kéo dài hoặc kèm khó chịu";
  return "thấp hơn khoảng thường gặp khi đang nghỉ; bác nên đo lại và trao đổi với nhân viên y tế nếu có triệu chứng bất thường";
}

function assessBloodPressure(sys: number, dia: number) {
  const status = HealthService.evaluateHealth(sys, dia).status.toLowerCase();
  return `được phân loại là ${status}. Bác nên đo lại khi nghỉ yên nếu đây là số đo bất thường`;
}

async function findChatProfile(person: string) {
  const { data: sessionData } = await supabase.auth.getSession();
  const currentUserId = sessionData.session?.user?.id;
  if (!currentUserId) throw new Error("Phiên đăng nhập đã hết hạn.");
  const { data, error } = await supabase.from("profiles").select("id,full_name,email").neq("id", currentUserId).ilike("full_name", `%${person}%`).limit(8);
  if (error) throw error;
  const matches = (data || []).filter((item: any) => !HIDDEN_LEGACY_PROFILE_IDS.has(item.id));
  if (!matches.length) throw new Error(`Chưa tìm thấy người dùng tên ${person}.`);
  const expected = compactName(person);
  return matches.find((item: any) => compactName(item.full_name || "") === expected) || matches[0];
}

function navigation(router: AppRouter, destination?: string): VoiceActionExecution {
  const route: Record<string, { href: any; message: string; replace?: boolean }> = {
    home: { href: "/(elder-tabs)", message: "Dạ, cháu đã về trang chủ." , replace: true },
    health: { href: "/health", message: "Dạ, cháu đã mở phần sức khỏe." },
    health_chart: { href: "/health/chart", message: "Dạ, cháu đã mở biểu đồ sức khỏe." },
    health_capture: { href: { pathname: "/health", params: { voiceCapture: "camera" } }, message: "Dạ, cháu đang mở camera để chụp máy đo." },
    chat: { href: "/(elder-tabs)/chat", message: "Dạ, cháu đã mở tin nhắn.", replace: true },
    reminders: { href: "/reminders", message: "Dạ, cháu đã mở nhắc nhở." },
    safety_checkin: { href: "/safety-checkin", message: "Dạ, cháu đã mở điểm danh an toàn." },
    stroke_risk: { href: "/stroke-risk", message: "Dạ, cháu đã mở phần nguy cơ đột quỵ." },
    medicines: { href: "/medicine-management", message: "Dạ, cháu đã mở quản lý thuốc." },
    contacts: { href: "/emergency-settings", message: "Dạ, cháu đã mở liên hệ khẩn cấp." },
    settings: { href: "/(elder-tabs)/settings", message: "Dạ, cháu đã mở cài đặt." },
    profile: { href: "/profile", message: "Dạ, cháu đã mở hồ sơ cá nhân." },
    security: { href: "/security", message: "Dạ, cháu đã mở phần bảo mật." },
  };
  const target = route[destination || ""];
  if (!target) throw new Error("Chức năng này chưa có trên ứng dụng.");
  if (target.replace) router.replace(target.href); else router.push(target.href);
  return { message: target.message };
}

export async function executeVoiceAction(router: AppRouter, action: VoiceAction): Promise<VoiceActionExecution> {
  switch (action.name) {
    case "navigate": return navigation(router, action.destination);
    case "go_back": router.back(); return { message: "Dạ, cháu đã quay lại." };
    case "health_summary": {
      const focus = String(action.parameters.focus || "");
      const records = (await HealthService.getRecords(focus ? 30 : 7))
        .filter((record: any) => Number(record.sys) > 0 && Number(record.dia) > 0)
        .sort((a: any, b: any) => +new Date(a.measured_at || a.created_at) - +new Date(b.measured_at || b.created_at));
      if (!records.length) return { message: `Cháu chưa thấy số đo nào trong ${focus ? "30" : "7"} ngày gần đây. Bác có thể chụp thêm số đo mới để cháu nhận xét chính xác hơn.` };

      const latest = records[records.length - 1];
      if (focus === "pulse") {
        const pulse = Number(latest.pulse);
        if (!pulse) return { message: "Lần đo gần nhất chưa có nhịp tim nên cháu chưa thể nhận xét chỉ số này." };
        return { message: `Nhịp tim bác vừa hỏi là ${pulse} lần mỗi phút. Chỉ số này ${assessRestingPulse(pulse)}.` };
      }
      if (focus === "blood_pressure") {
        return { message: `Huyết áp bác vừa hỏi là ${latest.sys} trên ${latest.dia}. Chỉ số này ${assessBloodPressure(Number(latest.sys), Number(latest.dia))}.` };
      }

      router.push("/health/chart");
      const averageSys = roundedAverage(records, "sys");
      const averageDia = roundedAverage(records, "dia");
      const elevatedReadings = records.filter((record: any) => Number(record.sys) >= 140 || Number(record.dia) >= 90).length;
      const pulseRecords = records.filter((record: any) => Number(record.pulse) > 0);
      const averagePulse = pulseRecords.length ? roundedAverage(pulseRecords, "pulse") : 0;
      const bloodPressureTrend = describeTrend(records, "sys", "mi-li-mét thủy ngân");
      const pulseTrend = pulseRecords.length ? describeTrend(pulseRecords, "pulse", "nhịp mỗi phút") : "chưa có đủ dữ liệu nhịp tim";
      const latestDate = new Date(latest.measured_at || latest.created_at).toLocaleDateString("vi-VN");
      const latestStatus = HealthService.evaluateHealth(Number(latest.sys), Number(latest.dia)).status.toLowerCase();
      const warning = elevatedReadings
        ? ` Có ${elevatedReadings} trên ${records.length} lần đo từ 140 trên 90 trở lên; bác nên đo lại khi nghỉ yên và trao đổi với nhân viên y tế nếu tình trạng lặp lại hoặc có triệu chứng khó chịu.`
        : " Các chỉ số này chỉ để theo dõi, không thay thế tư vấn y tế.";
      return {
        message: `Trong 7 ngày gần đây, bác có ${records.length} lần đo. Huyết áp trung bình là ${averageSys} trên ${averageDia}; ${averagePulse ? `nhịp tim trung bình ${averagePulse} lần mỗi phút. ` : ""}Lần gần nhất ngày ${latestDate} là ${latest.sys} trên ${latest.dia}, nhịp tim ${latest.pulse}, mức ${latestStatus}. Trên biểu đồ, huyết áp ${bloodPressureTrend}; nhịp tim ${pulseTrend}.${warning} Cháu đã mở biểu đồ sức khỏe.`,
      };
    }
    case "stroke_summary": {
      const saved: any = await VpsAppService.stroke.get();
      if (!saved) { router.push("/stroke-risk"); return { message: "Cháu chưa có kết quả nguy cơ đã lưu. Cháu đã mở phần phân tích để bác xem." }; }
      return { message: `Điểm nguy cơ đột quỵ đã lưu là ${saved.score} trên 100, mức ${saved.risk_level || "chưa phân loại"}.` };
    }
    case "safety_checkin":
      await VpsAppService.safety.checkIn("safe", "Xác nhận bằng giọng nói");
      return { message: "Dạ, cháu đã ghi nhận bác vẫn an toàn." };
    case "reminders_list": {
      const reminders: any[] = await VpsAppService.reminders.list();
      router.push("/reminders");
      if (!reminders.length) return { message: "Bác chưa có nhắc nhở nào. Cháu đã mở màn hình nhắc nhở." };
      const next = reminders.filter((item) => item.is_active).sort((a, b) => +new Date(a.remind_at) - +new Date(b.remind_at))[0];
      return { message: next ? `Bác có ${reminders.length} nhắc nhở. Gần nhất là ${next.title}, lúc ${new Date(next.remind_at).toLocaleString("vi-VN")}.` : `Bác có ${reminders.length} nhắc nhở nhưng hiện đều đang tắt.` };
    }
    case "medicines_list": {
      const medicines: any[] = await VpsAppService.medicines.list();
      router.push("/medicine-management");
      if (!medicines.length) return { message: "Bác chưa có thuốc nào trong danh sách." };
      return { message: `Bác đang có ${medicines.length} loại thuốc: ${medicines.slice(0, 3).map((item) => item.name).join(", ")}${medicines.length > 3 ? " và các thuốc khác" : ""}.` };
    }
    case "medicine_log": {
      const medicationName = String(action.parameters.medicationName || "");
      const status = action.parameters.status === "missed" ? "missed" : "taken";
      const medicines: any[] = await VpsAppService.medicines.list();
      const expected = compactName(medicationName);
      const medicine = medicines.find((item) => compactName(item.name || "").includes(expected) || expected.includes(compactName(item.name || "")));
      if (!medicine) throw new Error(`Cháu chưa tìm thấy thuốc ${medicationName}.`);
      const schedule = medicine.schedules?.[0];
      if (!schedule) throw new Error(`${medicine.name} chưa có giờ uống để ghi nhận.`);
      await VpsAppService.medicines.log(schedule.id, medicine.id, status, "Xác nhận bằng giọng nói", scheduledFor(schedule.time_of_day));
      return { message: status === "taken" ? `Dạ, cháu đã ghi nhận bác đã uống ${medicine.name}.` : `Dạ, cháu đã ghi nhận bác quên uống ${medicine.name}.` };
    }
    case "chat_contacts_list": {
      const recipients: any[] = (await VpsAppService.chat.availableRecipients(16)).filter((item) => !HIDDEN_LEGACY_PROFILE_IDS.has(item.id)).slice(0, 8);
      router.replace("/(elder-tabs)/chat");
      if (!recipients.length) return { message: "Cháu chưa thấy tài khoản VieGrand nào khác để nhắn tin. Cháu đã mở phần tin nhắn." };
      const names = recipients.map((item) => item.full_name || item.email || "Người dùng").join(", ");
      return { message: `Bác có thể nhắn cho: ${names}. Cháu đã mở phần tin nhắn để bác xem danh sách.` };
    }
    case "chat_open": {
      const profile = await findChatProfile(String(action.parameters.person || ""));
      const room: any = await VpsAppService.chat.createRoom(profile.id, profile.full_name || profile.email || "Phòng chat");
      router.push({ pathname: "/chat-detail", params: { chatId: room.id, name: profile.full_name || profile.email || "Người dùng" } });
      return { message: `Dạ, cháu đã mở cuộc trò chuyện với ${profile.full_name || profile.email}.` };
    }
    case "chat_send": {
      const profile = await findChatProfile(String(action.parameters.person || ""));
      const room: any = await VpsAppService.chat.createRoom(profile.id, profile.full_name || profile.email || "Phòng chat");
      await VpsAppService.chat.send(room.id, String(action.parameters.message || "").trim());
      router.push({ pathname: "/chat-detail", params: { chatId: room.id, name: profile.full_name || profile.email || "Người dùng" } });
      return { message: `Dạ, cháu đã gửi tin nhắn cho ${profile.full_name || profile.email}.` };
    }
    case "emergency_trigger":
      await VpsAppService.emergency.trigger("Yêu cầu hỗ trợ khẩn cấp được xác nhận bằng giọng nói");
      return { message: "Dạ, cháu đã gửi cảnh báo khẩn cấp lên hệ thống. Bác hãy gọi 115 nếu đang có nguy hiểm tức thời." };
    case "emergency_call": {
      const contact = (await VpsAppService.emergency.list())[0];
      if (!contact?.phone) throw new Error("Bác chưa lưu số liên hệ khẩn cấp.");
      const phoneUrl = `tel:${contact.phone}`;
      if (!await Linking.canOpenURL(phoneUrl)) throw new Error("Thiết bị không hỗ trợ gọi điện.");
      await Linking.openURL(phoneUrl);
      return { message: `Dạ, cháu đã mở cuộc gọi tới ${contact.name || "liên hệ khẩn cấp"}.` };
    }
    case "profile_update": {
      const allowedFields = ["full_name", "phone"];
      const patch = Object.fromEntries(Object.entries(action.parameters).filter(([key, value]) => allowedFields.includes(key) && typeof value === "string" && value.trim()));
      if (!Object.keys(patch).length) throw new Error("Cháu chưa nhận được thông tin cần cập nhật.");
      await VpsAppService.profile.update(patch);
      return { message: "Dạ, cháu đã cập nhật hồ sơ của bác." };
    }
    default:
      throw new Error("Chức năng giọng nói này chưa được hỗ trợ.");
  }
}
