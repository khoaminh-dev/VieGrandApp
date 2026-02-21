// src/services/HealthAlertService.ts
import { collection, getDocs, query, orderBy, limit, where, addDoc, serverTimestamp, getDoc, doc } from "firebase/firestore";
import { db } from "../config/firebase";

export const HealthAlertService = {
  // Phân tích xu hướng và gửi thông báo
  analyzeAndNotify: async (elderId: string, latestData: any) => {
    try {
      // Lấy 7 bản ghi gần nhất
      const q = query(
        collection(db, "users", elderId, "health_records"),
        orderBy("createdAt", "desc"),
        limit(7)
      );
      const snapshot = await getDocs(q);
      const records = snapshot.docs.map(doc => doc.data());

      if (records.length < 2) {
        // Chưa đủ dữ liệu, chỉ gửi thông báo cơ bản
        await HealthAlertService.sendBasicNotification(elderId, latestData);
        return;
      }

      // Tính trung bình 6 ngày trước
      const previous = records.slice(1);
      const avgSys = previous.reduce((sum, r) => sum + (r.sys || 0), 0) / previous.length;
      const avgDia = previous.reduce((sum, r) => sum + (r.dia || 0), 0) / previous.length;
      const avgRisk = previous.reduce((sum, r) => sum + (r.risk_score || 0), 0) / previous.length;

      // So sánh
      const sysDiff = latestData.sys - avgSys;
      const diaDiff = latestData.dia - avgDia;
      const riskDiff = (latestData.risk_score || 0) - avgRisk;

      let message = "";
      let alertType = "info";

      // Xác định loại cảnh báo
      if (sysDiff > 20 || diaDiff > 15) {
        alertType = "warning";
        message = `⚠️ Huyết áp tăng đột ngột: ${latestData.sys}/${latestData.dia} (TB 7 ngày: ${Math.round(avgSys)}/${Math.round(avgDia)})`;
      } else if (sysDiff < -20 || diaDiff < -15) {
        alertType = "info";
        message = `📉 Huyết áp giảm: ${latestData.sys}/${latestData.dia} (TB 7 ngày: ${Math.round(avgSys)}/${Math.round(avgDia)})`;
      } else if (riskDiff > 15) {
        alertType = "danger";
        message = `🚨 Nguy cơ đột quỵ tăng: ${latestData.risk_score}% (TB 7 ngày: ${Math.round(avgRisk)}%)`;
      } else if (riskDiff < -10) {
        alertType = "success";
        message = `✅ Sức khỏe cải thiện: Nguy cơ giảm từ ${Math.round(avgRisk)}% xuống ${latestData.risk_score}%`;
      } else {
        // Không có thay đổi đáng kể, gửi thông báo cơ bản
        message = `📊 Chỉ số sức khỏe: ${latestData.sys}/${latestData.dia} mmHg, Nguy cơ: ${latestData.risk_score}%`;
      }

      // Gửi thông báo cho người thân
      await HealthAlertService.sendToRelatives(elderId, message, alertType, latestData);

    } catch (e) {
      console.error("Lỗi phân tích:", e);
    }
  },

  // Gửi thông báo cơ bản khi chưa đủ dữ liệu
  sendBasicNotification: async (elderId: string, data: any) => {
    const message = `📊 Chỉ số sức khỏe mới: ${data.sys}/${data.dia} mmHg, Nguy cơ: ${data.risk_score || 0}%`;
    await HealthAlertService.sendToRelatives(elderId, message, "info", data);
  },

  // Gửi thông báo cho tất cả người thân
  sendToRelatives: async (elderId: string, message: string, alertType: string, data: any) => {
    try {
      // Lấy thông tin elderly
      const elderDoc = await getDoc(doc(db, "users", elderId));
      const elderName = elderDoc.data()?.displayName || "Người thân";

      // Tìm tất cả relatives có elderId trong familyMembers
      const usersSnapshot = await getDocs(collection(db, "users"));
      
      const promises = usersSnapshot.docs.map(async (userDoc) => {
        const userData = userDoc.data();
        
        // Kiểm tra nếu là relative và có elderId trong familyMembers
        if (userData.role === "relative" && userData.familyMembers) {
          const hasMember = userData.familyMembers.some(
            (member: any) => member.uid === elderId
          );
          
          if (hasMember) {
            await addDoc(collection(db, "users", userDoc.id, "notifications"), {
              type: "health_alert",
              elderId: elderId,
              elderName: elderName,
              alertType: alertType,
              message: message,
              data: data,
              isRead: false,
              createdAt: serverTimestamp()
            });
          }
        }
      });

      await Promise.all(promises);
      console.log("✓ Đã gửi thông báo cho người thân");
    } catch (e) {
      console.error("Lỗi gửi thông báo:", e);
    }
  }
};
