import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";
import React, { useCallback, useState } from "react";
import { ActivityIndicator, Alert, FlatList, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import AddMedicineModal from "../src/components/AddMedicineModal";
import { VpsAppService } from "../src/services/VpsAppService";

type MedicineStatus = "taken" | "missed";

const todayBounds = () => {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setDate(end.getDate() + 1);
  return { start, end };
};

const scheduledTime = (time: string) => {
  const [hours, minutes] = String(time).slice(0, 5).split(":").map(Number);
  const date = new Date();
  date.setHours(Number.isFinite(hours) ? hours : 8, Number.isFinite(minutes) ? minutes : 0, 0, 0);
  return date.toISOString();
};

export default function MedicineManagementScreen() {
  const router = useRouter();
  const [items, setItems] = useState<any[]>([]);
  const [logs, setLogs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [pending, setPending] = useState<Record<string, boolean>>({});
  const [showAdd, setShowAdd] = useState(false);

  const load = useCallback(async (background = false) => {
    if (background) setRefreshing(true); else setLoading(true);
    try {
      const [medicines, medicineLogs] = await Promise.all([VpsAppService.medicines.list(), VpsAppService.medicines.logs()]);
      setItems(medicines);
      setLogs(medicineLogs);
    } catch (error: any) {
      if (!background) Alert.alert("Không thể tải thuốc", error?.message || "Vui lòng thử lại.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(useCallback(() => { void load(true); }, [load]));

  const add = async (data: any) => {
    try {
      await VpsAppService.medicines.add({ name: data.name, dosage: data.dosage, instructions: data.note, times: data.times });
      setShowAdd(false);
      void load(true);
    } catch (error: any) {
      Alert.alert("Không thể lưu thuốc", error?.message || "Vui lòng thử lại.");
    }
  };

  const mark = async (schedule: any, medicine: any, status: MedicineStatus) => {
    const actionKey = `${schedule.id}:${status}`;
    if (pending[actionKey]) return;
    setPending((current) => ({ ...current, [actionKey]: true }));
    try {
      const saved = await VpsAppService.medicines.log(schedule.id, medicine.id, status, undefined, scheduledTime(schedule.time_of_day));
      const { start, end } = todayBounds();
      setLogs((current) => [saved, ...current.filter((item) => {
        if (item.schedule_id !== schedule.id) return true;
        const at = new Date(item.scheduled_for).getTime();
        return at < start.getTime() || at >= end.getTime();
      })]);
    } catch (error: any) {
      Alert.alert("Không thể cập nhật", error?.message || "Vui lòng thử lại.");
    } finally {
      setPending((current) => ({ ...current, [actionKey]: false }));
    }
  };

  const remove = (medicine: any) => {
    Alert.alert("Xóa thuốc?", `Ẩn ${medicine.name} khỏi danh sách quản lý?`, [
      { text: "Hủy", style: "cancel" },
      { text: "Xóa", style: "destructive", onPress: async () => {
        setItems((current) => current.filter((item) => item.id !== medicine.id));
        try { await VpsAppService.medicines.deactivate(medicine.id); }
        catch (error: any) { Alert.alert("Không thể xóa", error?.message || "Vui lòng thử lại."); void load(true); }
      } },
    ]);
  };

  const latestStatus = (scheduleId: string) => {
    const { start, end } = todayBounds();
    return logs.filter((item) => item.schedule_id === scheduleId).filter((item) => {
      const at = new Date(item.scheduled_for).getTime();
      return at >= start.getTime() && at < end.getTime();
    }).sort((a, b) => new Date(b.scheduled_for).getTime() - new Date(a.scheduled_for).getTime())[0]?.status;
  };

  return (
    <SafeAreaView style={styles.container} edges={["top"]}>
      <View style={styles.header}><TouchableOpacity onPress={() => router.back()}><Ionicons name="chevron-back" size={26} color="#007AFF" /></TouchableOpacity><Text style={styles.title}>Quản lý thuốc</Text><TouchableOpacity onPress={() => setShowAdd(true)}><Ionicons name="add-circle" size={28} color="#007AFF" /></TouchableOpacity></View>
      <View style={styles.info}><Ionicons name="calendar-outline" size={18} color="#0369a1" /><Text style={styles.infoText}>Lịch uống hôm nay · Chạm để đánh dấu đã uống hoặc quên uống</Text></View>
      {loading ? <ActivityIndicator style={{ marginTop: 40 }} /> : <FlatList
        data={items}
        refreshing={refreshing}
        onRefresh={() => void load(true)}
        contentContainerStyle={items.length ? styles.list : styles.empty}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => <View style={styles.card}>
          <View style={styles.icon}><Ionicons name="medkit" size={24} color="#007AFF" /></View>
          <View style={styles.body}>
            <View style={styles.nameRow}><Text style={styles.name}>{item.name}</Text><TouchableOpacity onPress={() => remove(item)}><Ionicons name="trash-outline" size={20} color="#ef4444" /></TouchableOpacity></View>
            <Text style={styles.meta}>{item.dosage || "Chưa có liều dùng"}</Text>
            {(item.schedules || []).map((schedule: any) => {
              const status = latestStatus(schedule.id);
              const busy = pending[`${schedule.id}:taken`] || pending[`${schedule.id}:missed`];
              return <View key={schedule.id} style={styles.scheduleRow}>
                <Text style={styles.scheduleTime}>{String(schedule.time_of_day).slice(0, 5)}</Text>
                <TouchableOpacity disabled={busy} style={[styles.statusButton, status === "taken" && styles.taken, busy && styles.disabled]} onPress={() => void mark(schedule, item, "taken")}><Text style={styles.statusButtonText}>{busy ? "Đang lưu..." : "Đã uống"}</Text></TouchableOpacity>
                <TouchableOpacity disabled={busy} style={[styles.statusButton, status === "missed" && styles.missed, busy && styles.disabled]} onPress={() => void mark(schedule, item, "missed")}><Text style={styles.statusButtonText}>Quên uống</Text></TouchableOpacity>
              </View>;
            })}
            {!(item.schedules || []).length && <Text style={styles.meta}>Chưa có giờ uống</Text>}
          </View>
        </View>}
        ListEmptyComponent={<View><Ionicons name="medkit-outline" size={64} color="#cbd5e1" /><Text style={styles.emptyText}>Chưa có thuốc</Text></View>}
      />}
      <AddMedicineModal visible={showAdd} onClose={() => setShowAdd(false)} onSave={add} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#F8F9FA" }, header: { padding: 16, flexDirection: "row", justifyContent: "space-between", alignItems: "center", backgroundColor: "white" }, title: { fontSize: 22, fontWeight: "700" },
  info: { flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: "#e0f2fe", paddingHorizontal: 16, paddingVertical: 10 }, infoText: { flex: 1, color: "#075985", fontSize: 12 }, list: { padding: 16 }, empty: { flexGrow: 1, justifyContent: "center", alignItems: "center" }, emptyText: { color: "#64748b", marginTop: 12 }, card: { backgroundColor: "white", borderRadius: 14, padding: 16, marginBottom: 12, flexDirection: "row", gap: 12 }, icon: { width: 46, height: 46, borderRadius: 23, backgroundColor: "#e0f2fe", alignItems: "center", justifyContent: "center" }, body: { flex: 1 }, nameRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" }, name: { fontSize: 17, fontWeight: "700", color: "#1e293b" }, meta: { marginTop: 4, color: "#64748b" }, scheduleRow: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 10 }, scheduleTime: { width: 45, color: "#334155", fontWeight: "700" }, statusButton: { backgroundColor: "#94a3b8", borderRadius: 8, paddingHorizontal: 8, paddingVertical: 6 }, taken: { backgroundColor: "#16a34a" }, missed: { backgroundColor: "#dc2626" }, disabled: { opacity: 0.55 }, statusButtonText: { color: "white", fontSize: 11, fontWeight: "700" },
});
