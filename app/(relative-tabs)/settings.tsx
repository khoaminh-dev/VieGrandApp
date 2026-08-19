import { Ionicons } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useRouter } from "expo-router";
import React, { useEffect, useState } from "react";
import {
  Alert,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { supabase } from "../../src/config/supabase";
import { VpsAppService } from "../../src/services/VpsAppService";

export default function RelativeSettingsScreen() {
  const router = useRouter();
  const [userName, setUserName] = useState("Người dùng");
  const [userEmail, setUserEmail] = useState("");

  useEffect(() => {
    const loadData = async () => {
      const [name, email] = await Promise.all([
        AsyncStorage.getItem("userName"),
        AsyncStorage.getItem("userEmail"),
      ]);
      if (name) setUserName(name);
      if (email) setUserEmail(email);
    };
    loadData();
  }, []);

  const handleLogout = async () => {
    const performLogout = async () => {
      await supabase.auth.signOut();
      await AsyncStorage.clear();
      router.replace("/(auth)/login");
    };

    if (Platform.OS === "web") {
      if (window.confirm("Bạn có chắc chắn muốn đăng xuất?")) performLogout();
    } else {
      Alert.alert("Xác nhận", "Bạn có chắc chắn muốn đăng xuất?", [
        { text: "Hủy", style: "cancel" },
        { text: "Đăng xuất", style: "destructive", onPress: performLogout },
      ]);
    }
  };

  const switchToElderMode = async () => {
    try {
      await VpsAppService.profile.setAppMode("elder");
      await AsyncStorage.setItem("activeAppMode", "elder");
      router.replace("/(elder-tabs)" as any);
    } catch (error: any) {
      Alert.alert("Không thể chuyển giao diện", error?.message || "Vui lòng thử lại.");
    }
  };

  const switchToRelativeMode = async () => {
    try {
      await VpsAppService.profile.setAppMode("relative");
      await AsyncStorage.setItem("activeAppMode", "relative");
    } catch (error: any) {
      Alert.alert("Không thể đổi vai trò", error?.message || "Vui lòng thử lại.");
    }
  };

  const chooseRole = () => Alert.alert("Đổi vai trò", "Chọn giao diện bạn muốn sử dụng", [
    { text: "Người thân", onPress: () => void switchToRelativeMode() },
    { text: "Người cao tuổi", onPress: () => void switchToElderMode() },
    { text: "Hủy", style: "cancel" },
  ]);

  return (
    <SafeAreaView style={styles.safeArea} edges={["top"]}>
      <ScrollView contentContainerStyle={styles.scrollContent}>
        <View style={styles.header}>
          <Text style={styles.headerTitle}>Cài đặt</Text>
          <Text style={styles.headerSub}>Quản lý tài khoản và ứng dụng</Text>
        </View>

        <TouchableOpacity style={styles.profileCard} onPress={() => router.push("/profile")}>
          <View style={styles.avatarCircle}>
            <Ionicons name="person" size={24} color="white" />
          </View>
          <View style={styles.cardInfo}>
            <Text style={styles.userName}>{userName}</Text>
            <Text style={styles.userEmail}>{userEmail}</Text>
          </View>
          <Ionicons name="chevron-forward" size={20} color="#CCC" />
        </TouchableOpacity>

        <SectionTitle title="CHUNG" />
        <View style={styles.menuGroup}>
          <MenuItem icon="globe" title="Ngôn ngữ" rightText="Tiếng Việt" />
          <MenuItem icon="heart" title="Đo huyết áp bằng ảnh" onPress={() => router.push("/health")} />
          <MenuItem icon="lock-closed" title="Bảo mật" onPress={() => router.push("/security")} />
          <MenuItem icon="chatbubbles" title="Chat Realtime" onPress={() => router.push("/(relative-tabs)/chat")} />
          <MenuItem icon="call" title="Liên hệ khẩn cấp" onPress={() => router.push("/emergency-settings")} />
          <MenuItem icon="shield-checkmark" title="Điểm danh an toàn" onPress={() => router.push("/safety-checkin")} />
          <MenuItem icon="time" title="Lịch điểm danh" onPress={() => router.push("/safety-checkin-schedule")} />
          <MenuItem icon="information-circle" title="Về ứng dụng" isLast />
        </View>

        <SectionTitle title="CHUYỂN GIAO DIỆN" />
        <View style={styles.menuGroup}>
          <MenuItem icon="accessibility" title="Giao diện người cao tuổi" rightText="Dễ nhìn hơn" isLast onPress={switchToElderMode} />
        </View>

        <SectionTitle title="ĐỔI VAI TRÒ" />
        <View style={styles.menuGroup}>
          <MenuItem icon="swap-horizontal" title="Đổi vai trò" rightText="Người thân / Người cao tuổi" isLast onPress={chooseRole} />
        </View>

        <SectionTitle title="PREMIUM (MOCK)" />
        <View style={styles.menuGroup}>
          <MenuItem
            icon="star"
            title="Premium bản demo"
            rightText="Chưa kết nối"
            isLast
            onPress={() => router.push("/premium-info")}
          />
        </View>

        <SectionTitle title="HỖ TRỢ" />
        <View style={styles.menuGroup}>
          <MenuItem icon="mic" title="Lệnh thoại" onPress={() => router.push("/voice-commands")} />
          <MenuItem icon="help-circle" title="Trung tâm hỗ trợ" onPress={() => router.push("/help-center")} />
          <MenuItem icon="document-text" title="Điều khoản dịch vụ" onPress={() => router.push("/terms-of-service")} />
          <MenuItem icon="shield-checkmark" title="Chính sách bảo mật" onPress={() => router.push("/privacy-policy")} isLast />
        </View>

        <TouchableOpacity style={styles.logoutBtn} onPress={handleLogout}>
          <Ionicons name="log-out" size={20} color="white" />
          <Text style={styles.logoutText}>Đăng xuất</Text>
        </TouchableOpacity>
      </ScrollView>
    </SafeAreaView>
  );
}

const SectionTitle = ({ title }: { title: string }) => <Text style={styles.sectionLabel}>{title}</Text>;

const MenuItem = ({ icon, title, rightText, isLast, onPress }: any) => (
  <TouchableOpacity style={[styles.menuItem, isLast && styles.lastItem]} onPress={onPress} activeOpacity={0.7}>
    <View style={styles.menuIconBox}>
      <Ionicons name={icon} size={19} color="white" />
    </View>
    <Text style={styles.menuItemText}>{title}</Text>
    {rightText && <Text style={styles.rightText}>{rightText}</Text>}
    {onPress && <Ionicons name="chevron-forward" size={18} color="#CCC" />}
  </TouchableOpacity>
);

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: "#F8F9FA" },
  scrollContent: { padding: 20, paddingBottom: 120 },
  header: { marginBottom: 25 },
  headerTitle: { fontSize: 32, fontWeight: "bold", color: "#2c3e50" },
  headerSub: { fontSize: 16, color: "#7f8c8d", marginTop: 5 },
  profileCard: { flexDirection: "row", alignItems: "center", backgroundColor: "white", borderRadius: 20, padding: 18, marginBottom: 25, elevation: 3 },
  avatarCircle: { width: 52, height: 52, borderRadius: 26, backgroundColor: "#4a90e2", justifyContent: "center", alignItems: "center" },
  cardInfo: { flex: 1, marginLeft: 15 },
  userName: { fontSize: 18, fontWeight: "bold", color: "#2c3e50" },
  userEmail: { fontSize: 13, color: "#7f8c8d", marginTop: 3 },
  sectionLabel: { fontSize: 14, fontWeight: "bold", color: "#95a5a6", marginBottom: 10, marginTop: 8 },
  menuGroup: { backgroundColor: "white", borderRadius: 18, paddingHorizontal: 18, marginBottom: 22, elevation: 2 },
  menuItem: { flexDirection: "row", alignItems: "center", paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: "#F0F0F0" },
  lastItem: { borderBottomWidth: 0 },
  menuIconBox: { width: 34, height: 34, borderRadius: 9, backgroundColor: "#4a90e2", justifyContent: "center", alignItems: "center", marginRight: 14 },
  menuItemText: { flex: 1, fontSize: 15, color: "#2c3e50", fontWeight: "500" },
  rightText: { color: "#7f8c8d", marginRight: 10, fontSize: 12 },
  logoutBtn: { backgroundColor: "#e74c3c", flexDirection: "row", padding: 17, borderRadius: 17, justifyContent: "center", alignItems: "center", gap: 10, marginTop: 8 },
  logoutText: { color: "white", fontSize: 17, fontWeight: "bold" },
});
