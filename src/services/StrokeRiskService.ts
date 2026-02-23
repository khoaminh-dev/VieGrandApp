// src/services/StrokeRiskService.ts
import { doc, getDoc, updateDoc, collection, query, orderBy, limit, getDocs } from "firebase/firestore";
import { auth, db } from "../config/firebase";

export const StrokeRiskService = {
  // Tính điểm nguy cơ đột quỵ (0-100)
  calculateRiskScore: (profile: any, recentData: any[]) => {
    let score = 0;

    // Yếu tố tuổi (0-25 điểm)
    if (profile.age > 65) score += 25;
    else if (profile.age > 55) score += 15;
    else if (profile.age > 45) score += 5;

    // Tiền sử bệnh (0-30 điểm)
    if (profile.hasHypertension) score += 20;
    if (profile.hasHeartDisease) score += 10;

    // Hút thuốc (0-15 điểm)
    if (profile.smokingStatus === "current") score += 15;
    else if (profile.smokingStatus === "former") score += 5;

    // BMI (0-10 điểm)
    if (profile.bmi > 30) score += 10;
    else if (profile.bmi > 25) score += 5;

    // Dữ liệu hằng ngày - trung bình 5 ngày gần nhất (0-20 điểm)
    if (recentData.length > 0) {
      const avgSys =
        recentData.reduce((sum, d) => sum + (d.sys || 0), 0) / recentData.length;
      const avgDia =
        recentData.reduce((sum, d) => sum + (d.dia || 0), 0) / recentData.length;

      if (avgSys > 140 || avgDia > 90) score += 20;
      else if (avgSys > 130 || avgDia > 85) score += 10;
    }

    return Math.min(score, 100);
  },

  // Phân tầng nguy cơ
  getRiskLevel: (score: number) => {
    if (score < 30) return { level: "low", color: "#4CAF50", label: "Thấp" };
    if (score < 60)
      return { level: "medium", color: "#FFC107", label: "Trung bình" };
    return { level: "high", color: "#FF0000", label: "Cao" };
  },

  // Gợi ý hành động
  getRecommendations: (score: number, profile: any) => {
    const recommendations = [];

    if (score >= 60) {
      recommendations.push("🚨 Khuyến nghị gặp bác sĩ tim mạch trong tuần này");
      recommendations.push("📊 Theo dõi huyết áp 2 lần/ngày");
    } else if (score >= 30) {
      recommendations.push("⚠️ Theo dõi huyết áp hằng ngày");
      recommendations.push("🏃 Tăng cường vận động nhẹ 30 phút/ngày");
    } else {
      recommendations.push("✅ Duy trì lối sống lành mạnh");
      recommendations.push("📅 Kiểm tra sức khỏe định kỳ 6 tháng/lần");
    }

    if (profile.hasHypertension) {
      recommendations.push("🧂 Hạn chế muối < 5g/ngày");
    }
    if (profile.smokingStatus === "current") {
      recommendations.push("🚭 Cần bỏ thuốc lá ngay");
    }

    return recommendations;
  },

  // Lấy dữ liệu phân tích từ VPS (tính trung bình 7 ngày)
  getAnalysis: async () => {
    const user = auth.currentUser;
    if (!user) throw new Error("Chưa đăng nhập");

    // Lấy 7 bản ghi gần nhất từ health_records
    const q = query(
      collection(db, "users", user.uid, "health_records"),
      orderBy("createdAt", "desc"),
      limit(7)
    );
    const snapshot = await getDocs(q);
    const recentData = snapshot.docs.map(doc => doc.data());

    if (recentData.length === 0) {
      return {
        score: 0,
        risk: { level: "low", color: "#4CAF50", label: "Chưa có dữ liệu" },
        recommendations: ["Hãy bắt đầu ghi nhận chỉ số huyết áp hàng ngày"],
        profile: {},
        recentData: []
      };
    }

    // Lấy thông tin profile từ user document
    const docSnap = await getDoc(doc(db, "users", user.uid));
    const userData = docSnap.exists() ? docSnap.data() : {};
    
    // Tạo profile từ data có sẵn
    const profile = {
      age: userData.age || 0,
      gender: userData.gender || "male",
      hasHypertension: userData.hypertension === "Có" || userData.hypertension === true,
      hasHeartDisease: userData.heartDisease === "Có" || userData.heartDisease === true,
      smokingStatus: userData.smoking === "Có" || userData.smoking === "Đang hút" ? "current" : userData.smoking === "Đã bỏ" ? "former" : "never",
      bmi: parseFloat(userData.bmi) || 0
    };

    // Tính trung bình stroke_risk của 7 ngày (VPS tính từng ngày)
    const avgRisk = recentData.reduce((sum, r) => sum + (r.stroke_risk || 0), 0) / recentData.length;
    const score = Math.round(avgRisk);
    const risk = StrokeRiskService.getRiskLevel(score);
    const recommendations = StrokeRiskService.getRecommendations(score, profile);

    return { score, risk, recommendations, profile, recentData };
  },

  // Lưu thông tin profile
  saveProfile: async (profile: any) => {
    const user = auth.currentUser;
    if (!user) throw new Error("Chưa đăng nhập");

    await updateDoc(doc(db, "users", user.uid), {
      strokeProfile: profile,
    });
  },
};
