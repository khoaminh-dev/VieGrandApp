import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React from "react";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

export default function PremiumInfoScreen() {
  const router = useRouter();

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()}>
          <Ionicons name="arrow-back" size={24} color="#0055aa" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Premium bản demo</Text>
        <View style={{ width: 24 }} />
      </View>
      <View style={styles.content}>
        <View style={styles.iconCircle}>
          <Ionicons name="star-outline" size={42} color="#c58b00" />
        </View>
        <Text style={styles.title}>Premium đang ở chế độ mock</Text>
        <Text style={styles.description}>
          Màn hình này chỉ giữ lại để hoàn thiện giao diện. Chưa có thanh toán,
          gia hạn hoặc quyền Premium thật trên backend VPS.
        </Text>
        <View style={styles.notice}>
          <Ionicons name="information-circle-outline" size={22} color="#0055aa" />
          <Text style={styles.noticeText}>Tính năng sẽ được nối sau khi có API chính thức.</Text>
        </View>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: "#F8F9FA" },
  header: { height: 60, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 18, backgroundColor: "white", borderBottomWidth: 1, borderBottomColor: "#E5E5EA" },
  headerTitle: { fontSize: 18, fontWeight: "bold", color: "#1C1C1E" },
  content: { margin: 20, padding: 24, backgroundColor: "white", borderRadius: 20, alignItems: "center", elevation: 3 },
  iconCircle: { width: 82, height: 82, borderRadius: 41, backgroundColor: "#FFF4CC", justifyContent: "center", alignItems: "center", marginBottom: 18 },
  title: { fontSize: 21, fontWeight: "bold", color: "#1C1C1E", textAlign: "center" },
  description: { color: "#666", fontSize: 15, lineHeight: 23, textAlign: "center", marginTop: 12 },
  notice: { flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: "#EEF6FF", padding: 14, borderRadius: 12, marginTop: 20 },
  noticeText: { flex: 1, color: "#27547A", fontSize: 13, lineHeight: 19 },
});
