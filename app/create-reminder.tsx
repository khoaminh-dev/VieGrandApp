import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React, { useState } from "react";
import { Alert, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { VpsAppService } from "../src/services/VpsAppService";
import { supabase } from "../src/config/supabase";

export default function CreateReminderScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [title, setTitle] = useState("");
  const [note, setNote] = useState("");
  const [remindAt, setRemindAt] = useState(new Date(Date.now() + 60 * 60 * 1000).toISOString().slice(0, 16));
  const [saving, setSaving] = useState(false);

  React.useEffect(() => {
    void (async () => {
      const { data } = await supabase.auth.getSession();
      if (data.session?.user?.user_metadata?.app_mode === "elder") {
        Alert.alert("Chế độ xem", "Người cao tuổi chỉ xem nhắc nhở, không tạo nhắc nhở.", [{ text: "Đã hiểu", onPress: () => router.back() }]);
      }
    })();
  }, [router]);

  const save = async () => {
    if (!title.trim()) return Alert.alert("Thiếu thông tin", "Vui lòng nhập nội dung nhắc nhở.");
    setSaving(true);
    try {
      await VpsAppService.reminders.add({ title, note, remindAt: new Date(remindAt).toISOString() });
      Alert.alert("Đã lưu", "Nhắc nhở đã được lưu.", [{ text: "OK", onPress: () => router.replace("/reminders") }]);
    } catch (error: any) {
      Alert.alert("Không thể lưu", error?.message || "Vui lòng thử lại.");
    } finally {
      setSaving(false);
    }
  };

  return <SafeAreaView style={styles.container} edges={["bottom"]}>
    <View style={[styles.header, { paddingTop: insets.top + 8 }]}><TouchableOpacity onPress={() => router.back()} hitSlop={10}><Ionicons name="chevron-back" size={28} color="#007AFF" /></TouchableOpacity><Text style={styles.headerTitle}>Tạo nhắc nhở</Text><View style={styles.headerSpacer} /></View>
    <View style={styles.content}><Text style={styles.info}>Nhắc nhở chỉ hiển thị trong app khi bạn mở màn hình này, không gửi thông báo nền.</Text>
      <Text style={styles.label}>Nội dung</Text><TextInput style={styles.input} value={title} onChangeText={setTitle} placeholder="Ví dụ: Uống thuốc" />
      <Text style={styles.label}>Thời gian (YYYY-MM-DDTHH:mm)</Text><TextInput style={styles.input} value={remindAt} onChangeText={setRemindAt} />
      <Text style={styles.label}>Ghi chú</Text><TextInput style={[styles.input, styles.multiline]} value={note} onChangeText={setNote} multiline placeholder="Ghi chú thêm" />
      <TouchableOpacity style={[styles.button, saving && styles.disabled]} onPress={() => void save()} disabled={saving}><Text style={styles.buttonText}>{saving ? "Đang lưu..." : "Lưu nhắc nhở"}</Text></TouchableOpacity>
    </View>
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#F8F9FA" }, header: { minHeight: 58, paddingHorizontal: 16, paddingBottom: 10, flexDirection: "row", alignItems: "center", justifyContent: "space-between", backgroundColor: "white" }, headerTitle: { fontSize: 20, fontWeight: "700", color: "#0f172a" }, headerSpacer: { width: 28 }, content: { padding: 24 }, info: { backgroundColor: "#e0f2fe", color: "#075985", padding: 12, borderRadius: 10, lineHeight: 19 }, label: { color: "#334155", fontWeight: "600", marginTop: 14, marginBottom: 6 }, input: { backgroundColor: "white", borderWidth: 1, borderColor: "#dbe3ef", borderRadius: 10, padding: 14, fontSize: 16 }, multiline: { minHeight: 90, textAlignVertical: "top" }, button: { backgroundColor: "#007AFF", padding: 16, borderRadius: 12, alignItems: "center", marginTop: 26 }, disabled: { opacity: 0.6 }, buttonText: { color: "white", fontWeight: "700" },
});
