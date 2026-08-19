import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";
import React, { useCallback, useState } from "react";
import { ActivityIndicator, Alert, FlatList, StyleSheet, Switch, Text, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { VpsAppService } from "../src/services/VpsAppService";
import { supabase } from "../src/config/supabase";

export default function RemindersScreen() {
  const router = useRouter();
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [isElder, setIsElder] = useState(false);
  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await supabase.auth.getSession();
      setIsElder(data.session?.user?.user_metadata?.app_mode === "elder");
      setItems(await VpsAppService.reminders.ensureDemo());
    }
    catch (error: any) { Alert.alert("Không thể tải", error?.message || "Vui lòng thử lại."); }
    finally { setLoading(false); }
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  const toggle = async (item: any) => {
    try { await VpsAppService.reminders.setActive(item.id, !item.is_active); load(); }
    catch (error: any) { Alert.alert("Không thể cập nhật", error?.message || "Vui lòng thử lại."); }
  };
  const remove = async (id: string) => {
    try { await VpsAppService.reminders.remove(id); load(); }
    catch (error: any) { Alert.alert("Không thể xóa", error?.message || "Vui lòng thử lại."); }
  };
  return <SafeAreaView style={styles.container}>
    <View style={styles.header}>
      <TouchableOpacity onPress={() => router.back()}><Ionicons name="chevron-back" size={26} color="#007AFF" /></TouchableOpacity>
      <Text style={styles.title}>Nhắc nhở</Text>
      {!isElder ? <TouchableOpacity onPress={() => router.push("/create-reminder")}><Ionicons name="add-circle" size={28} color="#007AFF" /></TouchableOpacity> : <View style={{ width: 28 }} />}
    </View>
    <Text style={styles.info}>Nhắc nhở chỉ được lưu và hiển thị khi bạn mở app. Không có thông báo nền.</Text>
    {loading ? <ActivityIndicator style={{ marginTop: 40 }} /> : <FlatList
      data={items}
      contentContainerStyle={items.length ? styles.list : styles.empty}
      keyExtractor={(item) => item.id}
      renderItem={({ item }) => <View style={styles.card}>
        <View style={styles.body}><Text style={styles.itemTitle}>{item.title}</Text><Text style={styles.itemMeta}>{new Date(item.remind_at).toLocaleString()}</Text>{item.note ? <Text style={styles.note}>{item.note}</Text> : null}</View>
        {!isElder ? <><Switch value={item.is_active} onValueChange={() => toggle(item)} /><TouchableOpacity onPress={() => remove(item.id)}><Ionicons name="trash-outline" size={22} color="#ef4444" /></TouchableOpacity></> : <Text style={styles.viewOnly}>Chỉ xem</Text>}
      </View>}
      ListEmptyComponent={<View><Ionicons name="alarm-outline" size={64} color="#cbd5e1" /><Text style={styles.emptyText}>Chưa có nhắc nhở</Text></View>}
    />}
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#F8F9FA" }, header: { padding: 16, flexDirection: "row", justifyContent: "space-between", alignItems: "center", backgroundColor: "white" }, title: { fontSize: 22, fontWeight: "700" }, info: { margin: 16, marginBottom: 0, padding: 12, borderRadius: 10, backgroundColor: "#e0f2fe", color: "#075985", lineHeight: 19 }, list: { padding: 16 }, empty: { flexGrow: 1, justifyContent: "center", alignItems: "center" }, emptyText: { color: "#64748b", marginTop: 12 }, card: { backgroundColor: "white", borderRadius: 14, padding: 16, marginBottom: 12, flexDirection: "row", alignItems: "center", gap: 12 }, body: { flex: 1 }, itemTitle: { fontSize: 17, fontWeight: "700", color: "#1e293b" }, itemMeta: { marginTop: 5, color: "#64748b" }, note: { marginTop: 4, color: "#94a3b8" }, viewOnly: { color: "#64748b", fontSize: 12 },
});
