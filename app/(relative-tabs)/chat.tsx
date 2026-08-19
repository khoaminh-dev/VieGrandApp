import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React, { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, FlatList, RefreshControl, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { ChatService } from "../../src/services/ChatService";

export default function ChatRoomsScreen() {
  const router = useRouter();
  const [rooms, setRooms] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const loadRooms = useCallback(async () => { setError(""); try { setRooms(await ChatService.getRooms()); } catch (e: any) { setError(e.message || "Không thể tải phòng chat."); } finally { setLoading(false); setRefreshing(false); } }, []);
  useEffect(() => {
    loadRooms();
    const channel = ChatService.subscribeRooms(loadRooms);
    return () => { channel.unsubscribe(); };
  }, [loadRooms]);
  return <SafeAreaView style={styles.safeArea}><View style={styles.header}><View><Text style={styles.title}>Phòng chat</Text><Text style={styles.subtitle}>Dữ liệu realtime từ VPS</Text></View><TouchableOpacity onPress={() => router.push("/chat-new")}><Ionicons name="add-circle" size={30} color="#0088cc" /></TouchableOpacity></View>{loading ? <ActivityIndicator style={styles.loading} size="large" color="#0088cc" /> : <FlatList data={rooms} keyExtractor={(item) => String(item.id)} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); loadRooms(); }} />} contentContainerStyle={rooms.length ? styles.list : styles.emptyList} renderItem={({ item }) => <TouchableOpacity style={styles.card} onPress={() => router.push({ pathname: "/chat-detail", params: { chatId: item.id, name: item.name || "Phòng chat" } })}><View style={styles.iconCircle}><Ionicons name="chatbubble-outline" size={24} color="#0088cc" /></View><View style={styles.cardBody}><Text style={styles.roomName} numberOfLines={1}>{item.name || "Phòng chat"}</Text><Text style={styles.preview} numberOfLines={2}>{item.last_message_text || "Chưa có tin nhắn"}</Text><Text style={styles.meta}>{item.last_message_time ? new Date(item.last_message_time).toLocaleString() : ""}</Text></View><Ionicons name="chevron-forward" size={20} color="#94a3b8" /></TouchableOpacity>} ListEmptyComponent={<View style={styles.empty}><Ionicons name="chatbubbles-outline" size={64} color="#cbd5e1" /><Text style={styles.emptyTitle}>{error || "Chưa có phòng chat"}</Text><Text style={styles.emptyText}>Bấm dấu cộng để tạo phòng với một người dùng.</Text></View>} />}</SafeAreaView>;
}

const styles = StyleSheet.create({ safeArea: { flex: 1, backgroundColor: "#f8fafc" }, header: { paddingHorizontal: 20, paddingVertical: 18, backgroundColor: "white", flexDirection: "row", justifyContent: "space-between", alignItems: "center", borderBottomWidth: 1, borderBottomColor: "#e2e8f0" }, title: { fontSize: 24, fontWeight: "700", color: "#0f172a" }, subtitle: { marginTop: 4, color: "#64748b" }, loading: { flex: 1 }, list: { padding: 16 }, emptyList: { flexGrow: 1, justifyContent: "center", padding: 24 }, card: { backgroundColor: "white", borderRadius: 16, padding: 16, marginBottom: 12, flexDirection: "row", alignItems: "center", shadowColor: "#0f172a", shadowOpacity: 0.06, shadowRadius: 8, elevation: 2 }, iconCircle: { width: 48, height: 48, borderRadius: 24, backgroundColor: "#e0f2fe", alignItems: "center", justifyContent: "center", marginRight: 12 }, cardBody: { flex: 1 }, roomName: { fontSize: 16, fontWeight: "700", color: "#0f172a" }, preview: { marginTop: 4, color: "#475569" }, meta: { marginTop: 8, color: "#94a3b8", fontSize: 12 }, empty: { alignItems: "center" }, emptyTitle: { marginTop: 16, fontSize: 17, fontWeight: "700", color: "#334155", textAlign: "center" }, emptyText: { marginTop: 8, color: "#64748b", textAlign: "center", lineHeight: 21 } });
