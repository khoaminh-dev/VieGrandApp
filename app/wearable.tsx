import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Alert, Modal, RefreshControl, ScrollView, StyleSheet, Switch, Text, TouchableOpacity, View } from "react-native";
import { LineChart } from "react-native-gifted-charts";
import { SafeAreaView } from "react-native-safe-area-context";
import { DirectBleReading, DirectWearableBleService } from "../src/services/DirectWearableBleService";
import { EdgeTelemetry, EdgeTelemetryService } from "../src/services/EdgeTelemetryService";
import { FallCandidate } from "../src/services/FallDetectionService";
import { VpsAppService } from "../src/services/VpsAppService";

const activityLabel = {
  resting: "Đang nghỉ ngơi",
  walking: "Đang di chuyển",
  active: "Đang hoạt động",
  fall_alert: "Cần kiểm tra ngay",
};

const idleDirectReading: DirectBleReading = { state: "idle", message: "Chưa kết nối thiết bị", bpm: null, bpmValid: false, sensorReady: false, fingerPresent: false, infrared: 0, red: 0, motion: 0, moving: false, samplesReceived: 0, acceleration: { x: 0, y: 0, z: 0 } };
type AccelerationPoint = { x: number; y: number; z: number; observedAt: number };
type HeartPoint = { value: number; observedAt: number };
type PendingEmergency = FallCandidate & { remainingSeconds: number };

export default function WearableScreen() {
  const router = useRouter();
  const [telemetry, setTelemetry] = useState<EdgeTelemetry | null>(null);
  const [history, setHistory] = useState<EdgeTelemetry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [directMode, setDirectMode] = useState(false);
  const [directReading, setDirectReading] = useState<DirectBleReading>(idleDirectReading);
  const [directAccelerationHistory, setDirectAccelerationHistory] = useState<AccelerationPoint[]>([]);
  const [directHeartHistory, setDirectHeartHistory] = useState<HeartPoint[]>([]);
  const [pendingEmergency, setPendingEmergency] = useState<PendingEmergency | null>(null);
  const emergencyTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const handledEmergencyIds = useRef(new Set<string>());

  useEffect(() => () => {
    DirectWearableBleService.stop();
    if (emergencyTimer.current) clearInterval(emergencyTimer.current);
  }, []);

  const submitEmergency = useCallback(async (event: FallCandidate) => {
    setPendingEmergency(null);
    try {
      await VpsAppService.emergency.trigger(`Cảnh báo chuyển động bất thường lúc ${new Date(event.detectedAt).toLocaleTimeString("vi-VN")}. Hãy kiểm tra người dùng sớm nhất có thể.`);
      Alert.alert("Đã gửi cảnh báo", "Sự kiện khẩn cấp đã được ghi nhận trên VPS.");
    } catch (submitError: any) {
      Alert.alert("Không thể gửi cảnh báo", submitError?.message || "Vui lòng kiểm tra kết nối mạng.");
    }
  }, []);

  const cancelEmergency = useCallback(() => {
    if (emergencyTimer.current) clearInterval(emergencyTimer.current);
    emergencyTimer.current = null;
    setPendingEmergency(null);
  }, []);

  const beginEmergencyCountdown = useCallback((event: FallCandidate) => {
    if (handledEmergencyIds.current.has(event.id) || emergencyTimer.current) return;
    handledEmergencyIds.current.add(event.id);
    let remainingSeconds = 12;
    setPendingEmergency({ ...event, remainingSeconds });
    emergencyTimer.current = setInterval(() => {
      remainingSeconds -= 1;
      if (remainingSeconds <= 0) {
        if (emergencyTimer.current) clearInterval(emergencyTimer.current);
        emergencyTimer.current = null;
        void submitEmergency(event);
      } else {
        setPendingEmergency({ ...event, remainingSeconds });
      }
    }, 1_000);
  }, [submitEmergency]);

  const stopDirectMode = useCallback(async () => {
    await DirectWearableBleService.stop();
    setDirectMode(false);
    setDirectReading(idleDirectReading);
    setDirectAccelerationHistory([]);
    setDirectHeartHistory([]);
    setLoading(false);
  }, []);

  const startDirectMode = useCallback(async () => {
    setError(null);
    setLoading(true);
    let lastChartSampleAt = 0;
    try {
      setDirectMode(true);
      setDirectAccelerationHistory([]);
      setDirectHeartHistory([]);
      await DirectWearableBleService.start({
        deviceId: EdgeTelemetryService.deviceId,
        onUpdate: (reading) => {
          setDirectReading(reading);
          const now = Date.now();
          if (reading.samplesReceived > 0 && now - lastChartSampleAt >= 400) {
            lastChartSampleAt = now;
            setDirectAccelerationHistory((current) => [
              ...current,
              { ...reading.acceleration, observedAt: now },
            ].slice(-60));
            if (reading.bpm !== null) {
              setDirectHeartHistory((current) => [
                ...current,
                { value: reading.bpm!, observedAt: now },
              ].slice(-60));
            }
          }
        },
      });
    } catch (directError: any) {
      setError(directError?.message || "Không thể kết nối thiết bị.");
      setDirectMode(false);
      setDirectReading({ ...idleDirectReading, state: "error", message: directError?.message || "Không thể kết nối" });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (directMode || telemetry?.activity !== "fall_alert") return;
    const detectedAt = telemetry.fallDetectedAt || telemetry.measuredAt;
    beginEmergencyCountdown({ id: `edge-${detectedAt}`, peakG: telemetry.motion, deltaG: 0, detectedAt: new Date(detectedAt).getTime() });
  }, [beginEmergencyCountdown, directMode, telemetry]);

  const changeMode = (enabled: boolean) => {
    if (!enabled) {
      stopDirectMode();
      return;
    }
    Alert.alert(
      "Kết nối thiết bị",
      "Ứng dụng sẽ kết nối với thiết bị đeo để nhận dữ liệu thời gian thực. Hãy đặt thiết bị ở gần điện thoại và cấp nguồn cho thiết bị.",
      [
        { text: "Hủy", style: "cancel" },
        { text: "Kết nối", onPress: startDirectMode },
      ],
    );
  };

  const secondsAgo = telemetry ? Math.max(0, Math.floor((Date.now() - new Date(telemetry.receivedAt).getTime()) / 1000)) : null;
  const online = directMode ? directReading.state === "connected" && directReading.samplesReceived > 0 : secondsAgo !== null && secondsAgo < 30;
  const reduction = telemetry ? Math.round((telemetry.rejectedCount / Math.max(telemetry.sampleCount, 1)) * 100) : 0;
  const shownHeartRate = directMode && directReading.bpm !== null ? Math.round(directReading.bpm) : telemetry ? Math.round(telemetry.heartRate) : "—";
  const shownQuality = directMode
    ? !directReading.sensorReady
      ? "Chưa nhận thấy cảm biến nhịp tim"
      : !directReading.fingerPresent
        ? "Đặt ngón tay lên cảm biến"
        : directReading.bpm === null
          ? "Đang đo nhịp tim…"
          : "Dữ liệu đang cập nhật"
    : telemetry ? `${telemetry.quality}% chất lượng tín hiệu` : "Chưa có dữ liệu hợp lệ";
  const shownMotion = directMode ? directReading.motion.toFixed(2) : telemetry ? telemetry.motion.toFixed(2) : "—";
  const shownActivity = directMode ? directReading.moving ? "Đang di chuyển" : "Đang nghỉ ngơi" : telemetry ? activityLabel[telemetry.activity] : "Chưa xác định";
  const acceleration = directMode ? directReading.acceleration : telemetry?.acceleration;
  const chartData = directMode
    ? directHeartHistory.slice(-18).map((item, index, list) => ({ value: Math.round(item.value), label: index === 0 || index === list.length - 1 ? new Date(item.observedAt).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" }) : "" }))
    : history.slice(-18).map((item, index, list) => ({
      value: Math.round(item.heartRate),
      label: index === 0 || index === list.length - 1 || index % Math.max(1, Math.floor(list.length / 3)) === 0 ? new Date(item.measuredAt).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" }) : "",
    }));
  const remoteAccelerationHistory: AccelerationPoint[] = history.flatMap((item) => item.acceleration ? [{ ...item.acceleration, observedAt: new Date(item.measuredAt).getTime() }] : []);
  const accelerationTimeline = (directMode ? directAccelerationHistory : remoteAccelerationHistory).slice(-36);
  const accelerationLine = (axis: "x" | "y" | "z") => accelerationTimeline.map((point, index, list) => ({
    value: point[axis],
    label: index === 0 || index === list.length - 1 ? new Date(point.observedAt).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" }) : "",
  }));
  const accelerationX = accelerationLine("x");
  const accelerationY = accelerationLine("y");
  const accelerationZ = accelerationLine("z");
  const accelerationValues = accelerationTimeline.flatMap((point) => [point.x, point.y, point.z]);
  const accelerationMin = Math.min(-0.2, ...accelerationValues);
  const accelerationMax = Math.max(1.2, ...accelerationValues);
  const checkMovement = () => Alert.alert("Trạng thái chuyển động", `${shownActivity}. Mức vận động hiện tại: ${shownMotion}.`);

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <ScrollView contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={loading} onRefresh={directMode ? startDirectMode : () => setLoading(false)} />}>
        <View style={styles.header}>
          <TouchableOpacity onPress={() => router.back()} style={styles.back}><Ionicons name="chevron-back" size={24} color="#1769E0" /></TouchableOpacity>
          <View><Text style={styles.title}>Thiết bị đeo</Text><Text style={styles.subtitle}>VieGrand Edge Guardian</Text></View>
          <View style={{ width: 40 }} />
        </View>

        <View style={[styles.modeCard, directMode && styles.modeCardActive]}>
          <View style={styles.modeIcon}><Ionicons name="hardware-chip-outline" size={23} color="#1769E0" /></View>
          <View style={{ flex: 1 }}>
            <Text style={styles.modeTitle}>Kết nối với điện thoại</Text>
            <Text style={styles.modeText}>{directMode ? "Đang nhận dữ liệu thời gian thực" : "Bật khi muốn dùng thiết bị cùng điện thoại"}</Text>
          </View>
          <Switch value={directMode} onValueChange={changeMode} trackColor={{ false: "#C9D6E5", true: "#91BAF7" }} thumbColor={directMode ? "#1769E0" : "#FFFFFF"} />
        </View>

        <View style={[styles.statusCard, online ? styles.onlineCard : styles.offlineCard]}>
          <Ionicons name={online ? "radio" : "radio-outline"} size={28} color={online ? "#118550" : "#9A6700"} />
          <View style={{ flex: 1 }}>
            <Text style={styles.statusTitle}>{online ? "Đang nhận dữ liệu" : directMode ? "Đang kết nối thiết bị" : "Chưa có dữ liệu mới"}</Text>
            <Text style={styles.statusDetail}>{directMode ? directReading.message : telemetry ? `Cập nhật ${secondsAgo}s trước` : "Hãy bật thiết bị và thử kết nối."}</Text>
          </View>
          {loading && <ActivityIndicator color="#1769E0" />}
        </View>

        {error && <View style={styles.error}><Ionicons name="cloud-offline-outline" size={20} color="#B42318" /><Text style={styles.errorText}>{error}</Text></View>}

        <View style={styles.heartCard}>
          <View style={styles.heartIcon}><Ionicons name="heart" size={34} color="#F04438" /></View>
          <Text style={styles.cardLabel}>Nhịp tim</Text>
          <View style={styles.heartRow}><Text style={styles.heartValue}>{shownHeartRate}</Text><Text style={styles.bpm}>bpm</Text></View>
          <Text style={styles.heartDetail}>{shownQuality}</Text>
        </View>

        <View style={styles.row}>
          <InfoCard icon="walk-outline" title="Trạng thái" value={shownActivity} color="#6C47FF" />
          <InfoCard icon="pulse-outline" title="Mức vận động" value={shownMotion} color="#0A8F7C" />
        </View>

        <View style={styles.accelerationCard}>
          <View style={styles.accelerationHeader}><View><Text style={styles.accelerationTitle}>Cảm biến gia tốc</Text><Text style={styles.accelerationSubtitle}>Hướng và cường độ chuyển động</Text></View><Ionicons name="move-outline" size={24} color="#0A8F7C" /></View>
          <View style={styles.accelerationValues}>
            {(["x", "y", "z"] as const).map((axis) => <View key={axis} style={styles.axisValue}><Text style={styles.axisLabel}>{axis.toUpperCase()}</Text><Text style={styles.axisNumber}>{acceleration ? acceleration[axis].toFixed(2) : "—"}</Text><Text style={styles.axisUnit}>g</Text></View>)}
          </View>
          <TouchableOpacity style={[styles.movementButton, directMode && directReading.moving && styles.movementButtonActive]} onPress={checkMovement}>
            <Ionicons name={directMode ? directReading.moving ? "walk" : "body-outline" : telemetry?.activity === "resting" ? "body-outline" : "walk"} size={19} color={directMode && directReading.moving ? "#FFFFFF" : "#0A8F7C"} />
            <Text style={[styles.movementButtonText, directMode && directReading.moving && styles.movementButtonTextActive]}>Kiểm tra: {shownActivity}</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.chartCard}>
          <View style={styles.chartHeader}><View><Text style={styles.chartTitle}>Biểu đồ gia tốc</Text><Text style={styles.chartSubtitle}>X, Y, Z theo thời gian thực</Text></View><View style={styles.legend}><Text style={[styles.legendItem, { color: "#F04438" }]}>● X</Text><Text style={[styles.legendItem, { color: "#1769E0" }]}>● Y</Text><Text style={[styles.legendItem, { color: "#0A8F7C" }]}>● Z</Text></View></View>
          {accelerationTimeline.length > 1 ? <LineChart data={accelerationX} data2={accelerationY} data3={accelerationZ} height={178} spacing={Math.max(9, Math.min(22, 278 / Math.max(accelerationTimeline.length - 1, 1)))} initialSpacing={8} color1="#F04438" color2="#1769E0" color3="#0A8F7C" thickness1={2.5} thickness2={2.5} thickness3={2.5} curved hideDataPoints yAxisColor="#E8EEF5" xAxisColor="#E8EEF5" rulesColor="#EDF2F7" mostNegativeValue={accelerationMin} maxValue={accelerationMax} noOfSections={4} yAxisTextStyle={{ color: "#8291A1", fontSize: 10 }} xAxisLabelTextStyle={{ color: "#8291A1", fontSize: 9 }} /> : <View style={styles.emptyChart}><Ionicons name="move-outline" size={30} color="#9AB5D9" /><Text style={styles.emptyChartText}>Di chuyển nhẹ thiết bị để tạo biểu đồ gia tốc.</Text></View>}
        </View>

        <View style={styles.chartCard}>
          <View style={styles.chartHeader}><View><Text style={styles.chartTitle}>Nhịp tim theo thời gian</Text><Text style={styles.chartSubtitle}>Các lần ghi nhận gần đây</Text></View><Ionicons name="analytics-outline" size={24} color="#1769E0" /></View>
          {chartData.length > 1 ? <LineChart data={chartData} height={158} spacing={Math.max(16, Math.min(34, 278 / Math.max(chartData.length - 1, 1)))} initialSpacing={8} color1="#F04438" thickness={3} curved areaChart startFillColor="#F04438" endFillColor="#FDE7E6" startOpacity={0.24} endOpacity={0.02} hideDataPoints={false} dataPointsColor="#F04438" dataPointsRadius={3} yAxisColor="#E8EEF5" xAxisColor="#E8EEF5" yAxisTextStyle={{ color: "#8291A1", fontSize: 10 }} xAxisLabelTextStyle={{ color: "#8291A1", fontSize: 9 }} noOfSections={4} /> : <View style={styles.emptyChart}><Ionicons name="pulse-outline" size={30} color="#9AB5D9" /><Text style={styles.emptyChartText}>Biểu đồ sẽ xuất hiện sau các lần ghi nhận mới.</Text></View>}
        </View>

        <View style={styles.privacyCard}>
          <Ionicons name="shield-checkmark-outline" size={26} color="#1769E0" />
          <View style={{ flex: 1 }}>
            <Text style={styles.privacyTitle}>Dữ liệu được bảo vệ</Text>
            <Text style={styles.privacyText}>{telemetry ? `Chất lượng tín hiệu được kiểm tra trước khi hiển thị. ${reduction}% mẫu không phù hợp đã được loại.` : "Chỉ các chỉ số sức khỏe cần thiết mới được hiển thị trong ứng dụng."}</Text>
          </View>
        </View>

        {!telemetry && !directMode && <TouchableOpacity style={styles.pairCard} onPress={() => router.push("/wearable-pair")}><Ionicons name="link-outline" size={24} color="#1769E0" /><View style={{ flex: 1 }}><Text style={styles.pairTitle}>Ghép thiết bị với tài khoản</Text><Text style={styles.pairText}>Nhập mã 6 số hiển thị trên thiết bị để bắt đầu theo dõi.</Text></View><Ionicons name="chevron-forward" size={20} color="#1769E0" /></TouchableOpacity>}

        <Text style={styles.note}>Đây là dữ liệu theo dõi hỗ trợ, không thay thế thiết bị y tế hay tư vấn của bác sĩ.</Text>
      </ScrollView>
      <Modal transparent visible={Boolean(pendingEmergency)} animationType="fade" onRequestClose={cancelEmergency}>
        <View style={styles.emergencyOverlay}>
          <View style={styles.emergencyModal}>
            <View style={styles.emergencyIcon}><Ionicons name="warning" size={32} color="#D92D20" /></View>
            <Text style={styles.emergencyTitle}>Phát hiện chuyển động bất thường</Text>
            <Text style={styles.emergencyText}>Nếu bạn vẫn ổn, hãy hủy cảnh báo. Nếu không, sự kiện khẩn cấp sẽ được gửi sau {pendingEmergency?.remainingSeconds ?? 0} giây.</Text>
            <TouchableOpacity style={styles.emergencyCancel} onPress={cancelEmergency}><Text style={styles.emergencyCancelText}>Tôi vẫn ổn — Hủy cảnh báo</Text></TouchableOpacity>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

function InfoCard({ icon, title, value, color }: { icon: any; title: string; value: string; color: string }) {
  return <View style={styles.infoCard}><View style={[styles.infoIcon, { backgroundColor: `${color}16` }]}><Ionicons name={icon} size={22} color={color} /></View><Text style={styles.infoLabel}>{title}</Text><Text style={styles.infoValue}>{value}</Text></View>;
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: "#F5F8FB" }, content: { padding: 20, paddingBottom: 42, gap: 16 },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 4 }, back: { width: 40, height: 40, borderRadius: 20, backgroundColor: "#E9F2FF", alignItems: "center", justifyContent: "center" }, title: { fontSize: 20, fontWeight: "800", textAlign: "center", color: "#13263A" }, subtitle: { fontSize: 12, color: "#718195", textAlign: "center", marginTop: 2 },
  modeCard: { flexDirection: "row", gap: 12, alignItems: "center", padding: 15, borderRadius: 17, backgroundColor: "#FFFFFF", borderWidth: 1, borderColor: "#DCE7F3" }, modeCardActive: { borderColor: "#1769E0", backgroundColor: "#F1F7FF" }, modeIcon: { width: 40, height: 40, borderRadius: 20, backgroundColor: "#E9F2FF", alignItems: "center", justifyContent: "center" }, modeTitle: { color: "#18324A", fontWeight: "800", fontSize: 14 }, modeText: { color: "#627489", fontSize: 12, marginTop: 3, lineHeight: 17 },
  statusCard: { flexDirection: "row", gap: 12, padding: 15, borderRadius: 16, alignItems: "center" }, onlineCard: { backgroundColor: "#E7F9EF" }, offlineCard: { backgroundColor: "#FFF4DF" }, statusTitle: { fontWeight: "800", color: "#18324A" }, statusDetail: { marginTop: 3, color: "#627489", fontSize: 13 },
  error: { flexDirection: "row", gap: 8, padding: 13, backgroundColor: "#FFE9E7", borderRadius: 14, alignItems: "center" }, errorText: { color: "#8E1F18", flex: 1, fontSize: 13 },
  heartCard: { backgroundColor: "#FFF", alignItems: "center", borderRadius: 24, padding: 26, shadowColor: "#0D2A45", shadowOpacity: .08, shadowRadius: 14, elevation: 3 }, heartIcon: { width: 64, height: 64, borderRadius: 32, backgroundColor: "#FFF0EF", alignItems: "center", justifyContent: "center", marginBottom: 12 }, cardLabel: { color: "#718195", fontWeight: "700" }, heartRow: { flexDirection: "row", alignItems: "baseline", gap: 7, marginTop: 2 }, heartValue: { fontSize: 62, fontWeight: "800", color: "#18324A", letterSpacing: -2 }, bpm: { color: "#718195", fontWeight: "700" }, heartDetail: { marginTop: 5, color: "#118550", fontWeight: "700", textAlign: "center" },
  row: { flexDirection: "row", gap: 12 }, infoCard: { flex: 1, backgroundColor: "#FFF", borderRadius: 18, padding: 16, minHeight: 132 }, infoIcon: { width: 38, height: 38, borderRadius: 19, alignItems: "center", justifyContent: "center", marginBottom: 13 }, infoLabel: { color: "#718195", fontSize: 12, fontWeight: "700" }, infoValue: { color: "#18324A", fontWeight: "800", fontSize: 15, marginTop: 5 },
  accelerationCard: { backgroundColor: "#FFF", borderRadius: 20, padding: 18 }, accelerationHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 15 }, accelerationTitle: { color: "#18324A", fontWeight: "800", fontSize: 16 }, accelerationSubtitle: { color: "#8291A1", fontSize: 12, marginTop: 3 }, accelerationValues: { flexDirection: "row", gap: 10 }, axisValue: { flex: 1, backgroundColor: "#F2FBF8", borderRadius: 14, padding: 12, alignItems: "center" }, axisLabel: { color: "#0A8F7C", fontWeight: "800", fontSize: 12 }, axisNumber: { color: "#18324A", fontWeight: "800", fontSize: 20, marginTop: 3 }, axisUnit: { color: "#8291A1", fontSize: 11, marginTop: 2 }, movementButton: { marginTop: 14, minHeight: 44, borderRadius: 13, backgroundColor: "#EAF8F4", flexDirection: "row", justifyContent: "center", alignItems: "center", gap: 8 }, movementButtonActive: { backgroundColor: "#0A8F7C" }, movementButtonText: { color: "#0A8F7C", fontWeight: "800", fontSize: 13 }, movementButtonTextActive: { color: "#FFFFFF" },
  chartCard: { backgroundColor: "#FFF", borderRadius: 20, padding: 18, overflow: "hidden" }, chartHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 10 }, chartTitle: { color: "#18324A", fontWeight: "800", fontSize: 16 }, chartSubtitle: { color: "#8291A1", fontSize: 12, marginTop: 3 }, legend: { flexDirection: "row", gap: 7 }, legendItem: { fontSize: 11, fontWeight: "800" }, emptyChart: { height: 158, alignItems: "center", justifyContent: "center", gap: 8 }, emptyChartText: { color: "#8291A1", fontSize: 12, textAlign: "center" },
  privacyCard: { flexDirection: "row", gap: 13, padding: 18, borderRadius: 18, backgroundColor: "#E9F2FF", alignItems: "flex-start" }, privacyTitle: { color: "#1753A6", fontWeight: "800" }, privacyText: { color: "#38679E", fontSize: 13, lineHeight: 19, marginTop: 4 }, note: { textAlign: "center", color: "#8291A1", fontSize: 12, lineHeight: 17, marginTop: 4 },
  emergencyOverlay: { flex: 1, backgroundColor: "#13263ACC", alignItems: "center", justifyContent: "center", padding: 24 }, emergencyModal: { width: "100%", maxWidth: 360, backgroundColor: "#FFFFFF", borderRadius: 24, padding: 24, alignItems: "center" }, emergencyIcon: { width: 64, height: 64, borderRadius: 32, backgroundColor: "#FFF0EF", alignItems: "center", justifyContent: "center", marginBottom: 14 }, emergencyTitle: { color: "#18324A", fontSize: 20, fontWeight: "800", textAlign: "center" }, emergencyText: { color: "#627489", fontSize: 14, lineHeight: 21, textAlign: "center", marginTop: 10 }, emergencyCancel: { alignSelf: "stretch", backgroundColor: "#1769E0", minHeight: 50, borderRadius: 14, alignItems: "center", justifyContent: "center", marginTop: 22 }, emergencyCancelText: { color: "#FFFFFF", fontWeight: "800", fontSize: 14 },
  pairCard: { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: "#FFF", borderRadius: 18, padding: 17 }, pairTitle: { color: "#18324A", fontWeight: "800" }, pairText: { color: "#718195", fontSize: 12, marginTop: 3 },
});
