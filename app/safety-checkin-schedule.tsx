import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React, { useEffect, useState } from "react";
import { Alert, StyleSheet, Switch, Text, TextInput, TouchableOpacity, View } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { VpsAppService } from "../src/services/VpsAppService";

export default function SafetyCheckInScheduleScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [enabled, setEnabled] = useState(false);
  const [morning, setMorning] = useState("08:00");
  const [evening, setEvening] = useState("20:00");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    VpsAppService.safety.getSettings().then((data: any) => {
      setEnabled(Boolean(data.enabled));
      if (data.morning_time) setMorning(String(data.morning_time).slice(0, 5));
      if (data.evening_time) setEvening(String(data.evening_time).slice(0, 5));
    }).catch(() => undefined);
  }, []);

  const save = async () => {
    setSaving(true);
    try {
      await VpsAppService.safety.updateSettings({ enabled, morning_time: morning, evening_time: evening });
      Alert.alert("Đã lưu", "Lịch điểm danh đã được cập nhật.");
    } catch (error: any) {
      Alert.alert("Không thể lưu", error?.message || "Vui lòng thử lại.");
    } finally {
      setSaving(false);
    }
  };

  return <SafeAreaView style={styles.container} edges={["bottom"]}>
    <View style={[styles.header, { paddingTop: insets.top + 8 }]}><TouchableOpacity onPress={() => router.back()} hitSlop={10}><Ionicons name="chevron-back" size={28} color="#007AFF" /></TouchableOpacity><Text style={styles.headerTitle}>Lịch điểm danh</Text><View style={styles.headerSpacer} /></View>
    <View style={styles.content}>
      <Ionicons name="time-outline" size={60} color="#007AFF" />
      <Text style={styles.title}>Lịch điểm danh</Text>
      <View style={styles.row}><Text style={styles.label}>Bật lịch điểm danh</Text><Switch value={enabled} onValueChange={setEnabled} /></View>
      <Text style={styles.label}>Buổi sáng</Text><TextInput style={styles.input} value={morning} onChangeText={setMorning} placeholder="08:00" keyboardType="numbers-and-punctuation" />
      <Text style={styles.label}>Buổi tối</Text><TextInput style={styles.input} value={evening} onChangeText={setEvening} placeholder="20:00" keyboardType="numbers-and-punctuation" />
      <TouchableOpacity style={[styles.button, saving && styles.disabled]} onPress={() => void save()} disabled={saving}><Text style={styles.buttonText}>{saving ? "Đang lưu..." : "Lưu lịch"}</Text></TouchableOpacity>
    </View>
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#F8F9FA" }, header: { minHeight: 58, paddingHorizontal: 16, paddingBottom: 10, flexDirection: "row", alignItems: "center", justifyContent: "space-between", backgroundColor: "white" }, headerTitle: { fontSize: 20, fontWeight: "700", color: "#0f172a" }, headerSpacer: { width: 28 }, content: { padding: 28 }, title: { fontSize: 24, fontWeight: "700", marginVertical: 18, color: "#0f172a" }, row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 20 }, label: { color: "#334155", fontWeight: "600", marginTop: 12, marginBottom: 6 }, input: { backgroundColor: "white", borderWidth: 1, borderColor: "#dbe3ef", borderRadius: 10, padding: 14, fontSize: 16 }, button: { backgroundColor: "#007AFF", padding: 16, borderRadius: 12, alignItems: "center", marginTop: 26 }, disabled: { opacity: 0.6 }, buttonText: { color: "white", fontWeight: "700" },
});
