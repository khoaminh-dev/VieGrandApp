import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React, { useEffect, useState } from "react";
import { ActivityIndicator, Alert, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { VpsAppService } from "../src/services/VpsAppService";

export default function SafetyCheckInScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [loading, setLoading] = useState(false);
  const [lastCheckIn, setLastCheckIn] = useState<any>(null);
  const [overdue, setOverdue] = useState(false);
  const [overdueTime, setOverdueTime] = useState("");

  useEffect(() => {
    const load = async () => {
      try {
        const [history, settings] = await Promise.all([VpsAppService.safety.history(20), VpsAppService.safety.getSettings()]);
        setLastCheckIn(history[0] || null);
        if (!(settings as any).enabled) return;
        const times = [(settings as any).morning_time, (settings as any).evening_time, ...((settings as any).custom_times || [])].filter(Boolean).map((value: string) => String(value).slice(0, 5));
        const now = new Date();
        const dueTimes = times.map((value: string) => {
          const [hours, minutes] = value.split(":").map(Number);
          const due = new Date(now);
          due.setHours(hours || 0, minutes || 0, 0, 0);
          return due;
        }).filter((due) => due <= now).sort((a, b) => b.getTime() - a.getTime());
        const last = history[0] ? new Date(history[0].checked_at) : null;
        const missed = dueTimes.find((due) => !last || last < due);
        if (missed) {
          const formatted = missed.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
          setOverdue(true);
          setOverdueTime(formatted);
          Alert.alert("Chưa điểm danh", `Bạn đã quá giờ điểm danh ${formatted}. Hãy xác nhận trạng thái an toàn.`);
        }
      } catch {
        // Cho phép điểm danh ngay cả khi người dùng chưa có lịch cấu hình.
      }
    };
    void load();
  }, []);

  const checkIn = async () => {
    setLoading(true);
    try {
      const item = await VpsAppService.safety.checkIn("safe", "Tôi vẫn an toàn");
      setLastCheckIn(item);
      setOverdue(false);
      Alert.alert("Đã điểm danh", "Trạng thái an toàn đã được cập nhật.");
    } catch (error: any) {
      Alert.alert("Không thể điểm danh", error?.message || "Vui lòng thử lại.");
    } finally {
      setLoading(false);
    }
  };

  return <SafeAreaView style={styles.container} edges={["bottom"]}>
    <View style={[styles.header, { paddingTop: insets.top + 8 }]}><TouchableOpacity onPress={() => router.back()} hitSlop={10}><Ionicons name="chevron-back" size={28} color="#007AFF" /></TouchableOpacity><Text style={styles.headerTitle}>Điểm danh an toàn</Text><View style={styles.headerSpacer} /></View>
    <View style={styles.content}>
      <Ionicons name="shield-checkmark-outline" size={70} color="#007AFF" />
      <Text style={styles.title}>Bạn vẫn an toàn chứ?</Text>
      <Text style={styles.text}>Bấm nút để cập nhật trạng thái an toàn của bạn.</Text>
      <TouchableOpacity style={styles.button} onPress={() => void checkIn()} disabled={loading}>{loading ? <ActivityIndicator color="white" /> : <Text style={styles.buttonText}>Tôi vẫn an toàn</Text>}</TouchableOpacity>
      {overdue && <View style={styles.warning}><Ionicons name="warning-outline" size={22} color="#b45309" /><Text style={styles.warningText}>Bạn chưa điểm danh sau mốc {overdueTime}. Cảnh báo này chỉ hiển thị khi mở app.</Text></View>}
      {lastCheckIn && <Text style={styles.last}>Lần gần nhất: {new Date(lastCheckIn.checked_at).toLocaleString()}</Text>}
    </View>
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#F8F9FA" }, header: { minHeight: 58, paddingHorizontal: 16, paddingBottom: 10, flexDirection: "row", alignItems: "center", justifyContent: "space-between", backgroundColor: "white" }, headerTitle: { fontSize: 20, fontWeight: "700", color: "#0f172a" }, headerSpacer: { width: 28 }, content: { flex: 1, alignItems: "center", justifyContent: "center", padding: 32 }, title: { fontSize: 24, fontWeight: "700", marginTop: 18, color: "#0f172a" }, text: { textAlign: "center", color: "#666", lineHeight: 22, marginTop: 12 }, button: { backgroundColor: "#007AFF", paddingHorizontal: 28, paddingVertical: 16, borderRadius: 14, marginTop: 24, minWidth: 190, alignItems: "center" }, buttonText: { color: "white", fontWeight: "700", fontSize: 16 }, warning: { flexDirection: "row", gap: 8, backgroundColor: "#fef3c7", padding: 12, borderRadius: 12, marginTop: 20 }, warningText: { flex: 1, color: "#92400e", fontSize: 13, lineHeight: 19 }, last: { marginTop: 20, color: "#64748b", fontSize: 13 },
});
