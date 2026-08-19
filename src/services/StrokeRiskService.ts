import { VpsAppService } from "./VpsAppService";
import { HealthService } from "./HealthService";

export const StrokeRiskService = {
  calculateRiskScore: (profile: any, recentData: any[]) => {
    let score = 0;
    if (profile.age > 65) score += 25; else if (profile.age > 55) score += 15; else if (profile.age > 45) score += 5;
    if (profile.hasHypertension) score += 20;
    if (profile.hasHeartDisease) score += 10;
    if (profile.smokingStatus === "current") score += 15; else if (profile.smokingStatus === "former") score += 5;
    if (profile.bmi > 30) score += 10; else if (profile.bmi > 25) score += 5;
    if (recentData.length) {
      const avgSys = recentData.reduce((sum, item) => sum + (item.sys || 0), 0) / recentData.length;
      const avgDia = recentData.reduce((sum, item) => sum + (item.dia || 0), 0) / recentData.length;
      if (avgSys > 140 || avgDia > 90) score += 20; else if (avgSys > 130 || avgDia > 85) score += 10;
    }
    return Math.min(score, 100);
  },
  getRiskLevel: (score: number) => score < 30 ? { level: "low", color: "#4CAF50", label: "Thấp" } : score < 60 ? { level: "medium", color: "#FFC107", label: "Trung bình" } : { level: "high", color: "#FF0000", label: "Cao" },
  getRecommendations: (score: number, profile: any) => {
    const recommendations = score >= 60 ? ["Nên gặp bác sĩ trong tuần này", "Theo dõi huyết áp 2 lần/ngày"] : score >= 30 ? ["Theo dõi huyết áp hằng ngày", "Vận động nhẹ 30 phút/ngày"] : ["Duy trì lối sống lành mạnh", "Kiểm tra sức khỏe định kỳ"];
    if (profile.hasHypertension) recommendations.push("Hạn chế muối dưới 5g/ngày");
    if (profile.smokingStatus === "current") recommendations.push("Nên bỏ thuốc lá");
    return recommendations;
  },
  getAnalysis: async () => {
    const recentData = await HealthService.ensureDemoRecords(30);
    let profileData = await VpsAppService.profile.get();
    const profileRecord: any = profileData || {};
    const profileLooksEmpty = !profileData || (!profileRecord.age && !profileRecord.hypertension && !profileRecord.heart_disease && !profileRecord.bmi);
    if (profileLooksEmpty && profileData) {
      profileData = { ...profileRecord, age: 72, gender: "Nữ", chronic_disease: "Tăng huyết áp", hypertension: "Có", heart_disease: "Không", bmi: 27.4, smoking: "former" };
      void VpsAppService.profile.update({
        age: 72,
        gender: "Nữ",
        chronic_disease: "Tăng huyết áp",
        hypertension: "Có",
        heart_disease: "Không",
        bmi: 27.4,
        smoking: "former",
      }).catch(() => undefined);
    }
    const profile: any = profileData || {};
    const normalized = { age: Number(profile.age || 0), hasHypertension: profile.hypertension === true || profile.hypertension === "Có", hasHeartDisease: profile.heart_disease === true || profile.heartDisease === "Có", smokingStatus: profile.smoking_status || "never", bmi: Number(profile.bmi || 0) };
    const score = StrokeRiskService.calculateRiskScore(normalized, recentData);
    void VpsAppService.stroke.save({ score, riskLevel: StrokeRiskService.getRiskLevel(score).level, profile: normalized }).catch(() => undefined);
    return { score, risk: StrokeRiskService.getRiskLevel(score), recommendations: StrokeRiskService.getRecommendations(score, normalized), profile: normalized, recentData };
  },
  saveProfile: async (profile: any) => {
    const analysis = await StrokeRiskService.getAnalysis();
    return VpsAppService.stroke.save({ score: analysis.score, riskLevel: analysis.risk.level, profile });
  },
};
