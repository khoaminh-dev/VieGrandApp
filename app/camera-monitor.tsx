import { Ionicons } from "@expo/vector-icons";
import { ResizeMode, Video } from "expo-av";
import { useRouter } from "expo-router";
import React, { useEffect, useState } from "react";
import { ActivityIndicator, FlatList, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { VpsAppService } from "../src/services/VpsAppService";

type SecurityCamera = {
  id: string;
  name: string;
  description?: string | null;
  hls_url: string;
  thumbnail_url?: string | null;
};

export default function CameraMonitorScreen() {
  const router = useRouter();
  const [cameras, setCameras] = useState<SecurityCamera[]>([]);
  const [selectedCamera, setSelectedCamera] = useState<SecurityCamera | null>(null);
  const [loading, setLoading] = useState(true);
  const [streamLoading, setStreamLoading] = useState(false);
  const [error, setError] = useState("");
  const [streamError, setStreamError] = useState("");

  useEffect(() => {
    let active = true;
    const loadCameras = async () => {
      try {
        const items = (await VpsAppService.securityCameras.list()) as SecurityCamera[];
        if (!active) return;
        setCameras(items);
        setSelectedCamera(items[0] || null);
      } catch (loadError: any) {
        if (active) setError(loadError?.message || "Không thể tải danh sách camera.");
      } finally {
        if (active) setLoading(false);
      }
    };

    void loadCameras();
    return () => {
      active = false;
    };
  }, []);

  const selectCamera = (camera: SecurityCamera) => {
    setStreamError("");
    setStreamLoading(true);
    setSelectedCamera(camera);
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={["top", "bottom"]}>
      <View style={styles.header}>
        <TouchableOpacity style={styles.backButton} onPress={() => router.back()} accessibilityLabel="Quay lại">
          <Ionicons name="chevron-back" size={25} color="#10253B" />
        </TouchableOpacity>
        <View style={styles.headerCopy}>
          <Text style={styles.title}>Camera an ninh</Text>
          <Text style={styles.subtitle}>Theo dõi camera trong nhà</Text>
        </View>
        <View style={styles.liveBadge}>
          <View style={styles.liveDot} />
          <Text style={styles.liveText}>LIVE</Text>
        </View>
      </View>

      {loading ? (
        <View style={styles.centerState}>
          <ActivityIndicator size="large" color="#147FEA" />
          <Text style={styles.stateText}>Đang tải camera...</Text>
        </View>
      ) : error ? (
        <View style={styles.centerState}>
          <Ionicons name="cloud-offline-outline" size={58} color="#A8B6C5" />
          <Text style={styles.stateTitle}>Chưa kết nối được</Text>
          <Text style={styles.stateText}>{error}</Text>
        </View>
      ) : cameras.length === 0 ? (
        <View style={styles.centerState}>
          <View style={styles.emptyIcon}>
            <Ionicons name="videocam-outline" size={42} color="#147FEA" />
          </View>
          <Text style={styles.stateTitle}>Chưa có camera</Text>
          <Text style={styles.stateText}>Camera sẽ xuất hiện sau khi được cấu hình trên VPS.</Text>
        </View>
      ) : (
        <View style={styles.body}>
          {selectedCamera ? (
            <View style={styles.playerCard}>
              <Video
                key={selectedCamera.id}
                style={styles.video}
                source={{ uri: selectedCamera.hls_url }}
                useNativeControls
                resizeMode={ResizeMode.CONTAIN}
                shouldPlay
                isMuted
                onLoadStart={() => {
                  setStreamLoading(true);
                  setStreamError("");
                }}
                onLoad={() => setStreamLoading(false)}
                onError={(message) => {
                  setStreamLoading(false);
                  setStreamError(String(message || "Không thể phát stream camera."));
                }}
              />
              {streamLoading ? (
                <View style={styles.playerOverlay}>
                  <ActivityIndicator size="large" color="#FFFFFF" />
                  <Text style={styles.overlayText}>Đang kết nối camera...</Text>
                </View>
              ) : null}
              {streamError ? (
                <View style={styles.playerOverlay}>
                  <Ionicons name="warning-outline" size={38} color="#FFD166" />
                  <Text style={styles.overlayText}>Stream tạm thời không khả dụng</Text>
                  <Text style={styles.overlayHint}>Kiểm tra server camera trên VPS</Text>
                </View>
              ) : null}
              <View style={styles.playerFooter}>
                <View style={styles.statusDot} />
                <Text style={styles.playerName}>{selectedCamera.name}</Text>
                <Text style={styles.playerMeta}>Đang phát trực tiếp</Text>
              </View>
            </View>
          ) : null}

          <Text style={styles.sectionTitle}>Các camera</Text>
          <FlatList
            data={cameras}
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.cameraList}
            keyExtractor={(item) => item.id}
            renderItem={({ item }) => {
              const selected = selectedCamera?.id === item.id;
              return (
                <TouchableOpacity
                  style={[styles.cameraItem, selected && styles.cameraItemSelected]}
                  onPress={() => selectCamera(item)}
                  accessibilityLabel={`Xem ${item.name}`}
                >
                  <View style={[styles.cameraIcon, selected && styles.cameraIconSelected]}>
                    <Ionicons name="videocam" size={22} color={selected ? "#FFFFFF" : "#147FEA"} />
                  </View>
                  <Text style={[styles.cameraName, selected && styles.cameraNameSelected]} numberOfLines={1}>
                    {item.name}
                  </Text>
                </TouchableOpacity>
              );
            }}
          />
        </View>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: "#F5F8FC" },
  header: { minHeight: 76, paddingHorizontal: 18, flexDirection: "row", alignItems: "center", backgroundColor: "#FFFFFF", borderBottomWidth: 1, borderBottomColor: "#E5EDF5" },
  backButton: { width: 42, height: 42, borderRadius: 21, alignItems: "center", justifyContent: "center", backgroundColor: "#EEF5FC" },
  headerCopy: { flex: 1, marginLeft: 12 },
  title: { color: "#10253B", fontSize: 21, fontWeight: "800" },
  subtitle: { color: "#71859A", fontSize: 13, marginTop: 3 },
  liveBadge: { flexDirection: "row", alignItems: "center", paddingHorizontal: 9, paddingVertical: 6, borderRadius: 12, backgroundColor: "#FFF1F2" },
  liveDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: "#E05272", marginRight: 5 },
  liveText: { color: "#C63D5D", fontSize: 11, fontWeight: "800" },
  body: { flex: 1, paddingTop: 18 },
  playerCard: { marginHorizontal: 16, overflow: "hidden", borderRadius: 22, backgroundColor: "#0B1828", shadowColor: "#193B5C", shadowOpacity: 0.18, shadowRadius: 14, shadowOffset: { width: 0, height: 7 }, elevation: 6 },
  video: { width: "100%", aspectRatio: 16 / 9, backgroundColor: "#0B1828" },
  playerOverlay: { ...StyleSheet.absoluteFillObject, bottom: 45, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(5,14,25,0.72)" },
  overlayText: { color: "#FFFFFF", fontSize: 15, fontWeight: "700", marginTop: 10 },
  overlayHint: { color: "#B8C9D9", fontSize: 12, marginTop: 5 },
  playerFooter: { height: 45, paddingHorizontal: 14, flexDirection: "row", alignItems: "center", backgroundColor: "#0B1828" },
  statusDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: "#40D39C", marginRight: 8 },
  playerName: { color: "#FFFFFF", fontSize: 14, fontWeight: "800" },
  playerMeta: { color: "#AFC2D5", fontSize: 12, marginLeft: 8 },
  sectionTitle: { color: "#10253B", fontSize: 18, fontWeight: "800", marginTop: 25, marginLeft: 18 },
  cameraList: { paddingHorizontal: 18, paddingVertical: 14, gap: 10 },
  cameraItem: { width: 118, minHeight: 98, padding: 10, borderRadius: 17, alignItems: "center", justifyContent: "center", backgroundColor: "#FFFFFF", borderWidth: 1, borderColor: "#E5EDF5" },
  cameraItemSelected: { backgroundColor: "#147FEA", borderColor: "#147FEA" },
  cameraIcon: { width: 45, height: 45, borderRadius: 15, alignItems: "center", justifyContent: "center", backgroundColor: "#EAF4FF" },
  cameraIconSelected: { backgroundColor: "rgba(255,255,255,0.22)" },
  cameraName: { color: "#324A62", fontSize: 13, fontWeight: "700", marginTop: 8, maxWidth: 96 },
  cameraNameSelected: { color: "#FFFFFF" },
  centerState: { flex: 1, paddingHorizontal: 35, alignItems: "center", justifyContent: "center" },
  emptyIcon: { width: 86, height: 86, borderRadius: 30, alignItems: "center", justifyContent: "center", backgroundColor: "#EAF4FF", marginBottom: 18 },
  stateTitle: { color: "#16304A", fontSize: 20, fontWeight: "800", textAlign: "center", marginTop: 16 },
  stateText: { color: "#71859A", fontSize: 15, lineHeight: 23, textAlign: "center", marginTop: 8 },
});
