import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React, { useEffect, useState } from "react";
import { ActivityIndicator, Alert, FlatList, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { supabase } from "../src/config/supabase";
import { ChatService } from "../src/services/ChatService";

// These legacy profiles were created during early app testing. They remain
// in Auth until an administrator removes them, but must not be offered as
// production chat targets.
const HIDDEN_LEGACY_PROFILE_IDS = new Set([
  "5ebce002-4989-4072-af2b-143136c6138f",
  "dbe6f297-c58e-4014-a606-d01b08ab3ce4",
  "58522377-b65e-46f7-928a-8a36d76589a6",
  "51605795-9db5-4b46-ab97-f4e26d8ee52f",
  "e14080d3-d0db-47e9-acae-8abe5d765229",
  "a8cf2a47-4152-4516-b502-516f345bafd2",
  "10356cf0-ecb1-421f-93ce-9a63d094b46a",
  "40d7abfa-e121-4743-ac1e-9c080d751c1e",
  "4ca58e64-118a-4ca5-8d0f-b22d3930943e",
  "7539ca8e-15b5-463f-a255-c8a6d4413d91",
]);

export default function NewChatScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [profiles, setProfiles] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [creatingId, setCreatingId] = useState<string | null>(null);

  useEffect(() => {
    const loadProfiles = async () => {
      try {
        const { data: sessionData } = await supabase.auth.getSession();
        const currentUserId = sessionData.session?.user?.id;
        if (!currentUserId) throw new Error("Phiên đăng nhập đã hết hạn.");
        const result = await supabase.from("profiles").select("id,full_name,email").neq("id", currentUserId).limit(50);
        if (result.error) throw result.error;
        setProfiles((result.data || []).filter((profile: any) => !HIDDEN_LEGACY_PROFILE_IDS.has(profile.id)));
      } catch (error: any) {
        Alert.alert("Không thể tải danh sách", error?.message || "Vui lòng thử lại.");
      } finally {
        setLoading(false);
      }
    };
    void loadProfiles();
  }, []);

  const create = async (profile: any) => {
    if (creatingId) return;
    setCreatingId(profile.id);
    try {
      const displayName = profile.full_name || profile.email || "Phòng chat";
      const room: any = await ChatService.getOrCreateChatRoom(profile.id, displayName);
      router.replace({ pathname: "/chat-detail", params: { chatId: room.id, name: displayName } });
    } catch (error: any) {
      Alert.alert("Không thể tạo phòng", error?.message || "Vui lòng thử lại.");
    } finally {
      setCreatingId(null);
    }
  };

  return <SafeAreaView style={styles.container} edges={["bottom"]}>
    <View style={[styles.header, { paddingTop: insets.top + 8 }]}><TouchableOpacity onPress={() => router.back()} hitSlop={10}><Ionicons name="chevron-back" size={28} color="#007AFF" /></TouchableOpacity><Text style={styles.title}>Tạo phòng chat</Text><View style={styles.headerSpacer} /></View>
    {loading ? <ActivityIndicator style={styles.loading} size="large" color="#007AFF" /> : <FlatList data={profiles} keyExtractor={(item) => item.id} contentContainerStyle={profiles.length ? styles.list : styles.emptyList} renderItem={({ item }) => <TouchableOpacity disabled={Boolean(creatingId)} style={[styles.card, creatingId === item.id && styles.cardDisabled]} onPress={() => void create(item)}><View style={styles.avatar}><Text style={styles.avatarText}>{(item.full_name || item.email || "?").charAt(0).toUpperCase()}</Text></View><View style={styles.cardBody}><Text style={styles.name}>{item.full_name || "Người dùng"}</Text><Text style={styles.email}>{creatingId === item.id ? "Đang tạo phòng..." : item.email || ""}</Text></View><Ionicons name={creatingId === item.id ? "hourglass-outline" : "chevron-forward"} size={20} color="#94a3b8" /></TouchableOpacity>} ListEmptyComponent={<View><Text style={styles.empty}>Chưa có người dùng khác để tạo phòng.</Text><Text style={styles.emptyHint}>Phòng chat sẽ được tạo khi bạn chọn một người dùng.</Text></View>} />}
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#F8F9FA" }, header: { minHeight: 58, paddingHorizontal: 16, paddingBottom: 10, backgroundColor: "white", flexDirection: "row", justifyContent: "space-between", alignItems: "center" }, headerSpacer: { width: 28 }, title: { fontSize: 20, fontWeight: "700", color: "#0f172a" }, loading: { marginTop: 40 }, list: { padding: 16 }, emptyList: { flexGrow: 1, justifyContent: "center", alignItems: "center", padding: 24 }, card: { backgroundColor: "white", borderRadius: 14, padding: 16, marginBottom: 12, flexDirection: "row", alignItems: "center", gap: 12 }, cardDisabled: { opacity: 0.65 }, avatar: { width: 44, height: 44, borderRadius: 22, backgroundColor: "#dbeafe", alignItems: "center", justifyContent: "center" }, avatarText: { color: "#1d4ed8", fontWeight: "700", fontSize: 18 }, cardBody: { flex: 1 }, name: { fontWeight: "700", color: "#1e293b" }, email: { color: "#64748b", marginTop: 3 }, empty: { textAlign: "center", color: "#64748b", margin: 8 }, emptyHint: { textAlign: "center", color: "#94a3b8", margin: 8 },
});
