// src/services/HealthAlertService.ts
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
} from "firebase/firestore";
import { db } from "../config/firebase";
import { NotificationService } from "./NotificationService"; // Import để gọi VPS

export const HealthAlertService = {
  // 1. Phân tích xu hướng và gửi thông báo
  analyzeAndNotify: async (elderId: string, latestData: any) => {
    try {
      console.log("👉 [AI Phân tích] Bắt đầu cho UID:", elderId);

      // Lấy 8 bản ghi gần nhất (bỏ qua bản ghi vừa lưu)
      const q = query(
        collection(db, "users", elderId, "health_records"),
        orderBy("createdAt", "desc"),
        limit(8),
      );
      const snapshot = await getDocs(q);
      const records = snapshot.docs.map((doc) => doc.data());

      // Nếu chỉ có 1 bản ghi (mới đo lần đầu) -> Gửi thông báo cơ bản
      if (records.length <= 1) {
        await HealthAlertService.sendBasicNotification(elderId, latestData);
        return;
      }

      // Tính trung bình các ngày trước (bỏ qua bản ghi mới nhất vừa lưu)
      const previous = records.slice(1);
      const avgSys =
        previous.reduce((sum, r) => sum + (r.sys || 0), 0) / previous.length;
      const avgDia =
        previous.reduce((sum, r) => sum + (r.dia || 0), 0) / previous.length;
      const avgRisk =
        previous.reduce((sum, r) => sum + (r.stroke_risk || 0), 0) /
        previous.length;

      // Tính toán chênh lệch
      const sysDiff = latestData.sys - avgSys;
      const riskDiff = (latestData.stroke_risk || latestData.risk_score || 0) - avgRisk;

      let message = "";
      let alertType = "info";

      // LOGIC CẢNH BÁO THÔNG MINH
      const currentRisk = latestData.stroke_risk || latestData.risk_score || 0;
      if (sysDiff > 25) {
        alertType = "warning";
        message = `⚠️ Cảnh báo: Huyết áp tâm thu tăng đột ngột lên ${latestData.sys} mmHg (Tăng ${Math.round(sysDiff)} đơn vị so với TB).`;
      } else if (riskDiff > 15) {
        alertType = "danger";
        message = `🚨 Nguy cơ đột quỵ tăng cao: hiện ở mức ${currentRisk}% (Tăng ${Math.round(riskDiff)}% so với tuần trước).`;
      } else if (currentRisk > 50) {
        alertType = "danger";
        message = `🆘 Nguy hiểm: Nguy cơ đột quỵ ở mức báo động (${currentRisk}%). Cần chú ý theo dõi!`;
      } else {
        message = `📊 Chỉ số đo mới: ${latestData.sys}/${latestData.dia} mmHg. Nguy cơ đột quỵ: ${currentRisk}% (Ổn định).`;
      }

      // Gửi thông báo cho người thân qua VPS
      await HealthAlertService.sendToRelatives(elderId, message, alertType);
    } catch (e) {
      console.error("❌ [analyzeAndNotify] Lỗi:", e);
    }
  },

  // 2. Gửi thông báo cơ bản khi chưa đủ lịch sử dữ liệu
  sendBasicNotification: async (elderId: string, data: any) => {
    const riskValue = data.stroke_risk || data.risk_score || 0;
    const message = `🩺 Chỉ số đo mới: ${data.sys}/${data.dia} mmHg. Nguy cơ đột quỵ: ${riskValue}%`;
    await HealthAlertService.sendToRelatives(elderId, message, "info");
  },

  // 3. Gửi thông báo cho tất cả người thân (TÍCH HỢP VPS)
  sendToRelatives: async (
    elderId: string,
    message: string,
    alertType: string,
  ) => {
    try {
      // A. Lấy thông tin elderly và mảng familyMembers
      const elderSnap = await getDoc(doc(db, "users", elderId));
      if (!elderSnap.exists()) return;

      const elderData = elderSnap.data();
      const elderName = elderData?.name || "Người thân"; // Đã sửa displayName thành name
      const familyMembers = elderData?.familyMembers || [];

      if (familyMembers.length === 0) {
        console.log("⚠️ Người này chưa kết nối với con cháu nào.");
        return;
      }

      console.log(
        `🚀 Đang gửi cảnh báo sức khỏe của ${elderName} tới ${familyMembers.length} người thân...`,
      );

      // B. Duyệt qua từng người thân và gửi qua VPS
      const promises = familyMembers.map(async (relativeId: string) => {
        if (!relativeId || typeof relativeId !== "string") return;

        // Dùng NotificationService đã có (hàm này vừa lưu Firestore vừa gọi VPS bắn Push Noti)
        return NotificationService.sendInAppNotification(
          relativeId,
          `Cảnh báo sức khỏe: ${elderName}`,
          message,
          "reminder", // Dùng type reminder để nó hiện icon đồng hồ/cảnh báo
        );
      });

      await Promise.all(promises);
      console.log(`✅ Đã gửi cảnh báo thành công qua VPS!`);
    } catch (e) {
      console.error("❌ Lỗi sendToRelatives:", e);
    }
  },
};
