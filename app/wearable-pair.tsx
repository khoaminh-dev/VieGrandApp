import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Alert, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { EdgeTelemetryService } from "../src/services/EdgeTelemetryService";

export default function WearablePairScreen() {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [loading, setLoading] = useState(false);

  const pair = async () => {
    if (!/^\d{6}$/.test(code.trim())) {
      Alert.alert("Mã chưa đúng", "Nhập mã 6 số đang hiện trong log hoặc dashboard của UNO Q.");
      return;
    }
    setLoading(true);
    try {
      await EdgeTelemetryService.approvePairing(EdgeTelemetryService.deviceId, code);
      Alert.alert("Đã ghép UNO Q", "UNO Q sẽ tự nhận quyền gửi dữ liệu sạch lên VPS trong vài giây.", [{ text: "Xong", onPress: () => router.back() }]);
    } catch (error: any) {
      Alert.alert("Không thể ghép", error?.message || "Vui lòng thử lại.");
    } finally {
      setLoading(false);
    }
  };

  return <SafeAreaView style={styles.safe}><View style={styles.content}>
    <TouchableOpacity style={styles.back} onPress={() => router.back()}><Ionicons name="chevron-back" size={24} color="#1769E0" /></TouchableOpacity>
    <View style={styles.icon}><Ionicons name="shield-checkmark" size={38} color="#1769E0" /></View>
    <Text style={styles.title}>Ghép Edge Guardian</Text>
    <Text style={styles.description}>Mở log UNO Q, lấy mã ghép 6 số rồi nhập tại đây. Mã hết hạn sau 15 phút và không phải token VPS.</Text>
    <TextInput value={code} onChangeText={(value) => setCode(value.replace(/\D/g, "").slice(0, 6))} keyboardType="number-pad" placeholder="000000" placeholderTextColor="#A5B3C1" maxLength={6} style={styles.input} />
    <TouchableOpacity disabled={loading} onPress={pair} style={[styles.button, loading && styles.disabled]}>{loading ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>Xác nhận ghép</Text>}</TouchableOpacity>
    <Text style={styles.note}>Sau khi ghép, chỉ tài khoản này mới xem được thiết bị qua VPS. Raw signal vẫn ở UNO Q.</Text>
  </View></SafeAreaView>;
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: "#F5F8FB" }, content: { flex: 1, padding: 24, alignItems: "center" }, back: { alignSelf: "flex-start", width: 42, height: 42, borderRadius: 21, backgroundColor: "#E9F2FF", alignItems: "center", justifyContent: "center" }, icon: { width: 82, height: 82, borderRadius: 41, backgroundColor: "#E9F2FF", alignItems: "center", justifyContent: "center", marginTop: 56 }, title: { fontSize: 27, fontWeight: "800", color: "#18324A", marginTop: 18 }, description: { color: "#627489", textAlign: "center", lineHeight: 21, marginTop: 10 }, input: { marginTop: 30, width: "100%", backgroundColor: "#fff", borderRadius: 16, paddingVertical: 17, textAlign: "center", fontSize: 30, fontWeight: "800", letterSpacing: 10, color: "#18324A" }, button: { marginTop: 16, width: "100%", paddingVertical: 17, borderRadius: 16, backgroundColor: "#1769E0", alignItems: "center" }, disabled: { opacity: .7 }, buttonText: { color: "#fff", fontWeight: "800", fontSize: 16 }, note: { marginTop: 24, color: "#718195", lineHeight: 19, textAlign: "center", fontSize: 13 },
});
