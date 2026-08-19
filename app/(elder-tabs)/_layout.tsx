import { Ionicons } from "@expo/vector-icons";
import { Tabs } from "expo-router";
import React from "react";
import { StyleSheet, TouchableOpacity, View } from "react-native";
import { useVoiceAssistant } from "../../src/contexts/VoiceAssistantContext";

function TabIcon({ name, focused }: { name: any; focused: boolean }) {
  return (
    <View style={[styles.tabIconWrapper, focused && styles.activeTabBox]}>
      <Ionicons name={focused ? name.replace("-outline", "") : name} size={24} color={focused ? "white" : "#999"} />
    </View>
  );
}

function FloatingVoiceButton({ onPress }: { onPress: () => void }) {
  return <TouchableOpacity activeOpacity={0.8} style={styles.micButtonContainer} onPress={onPress}>
    <View style={styles.micButton}><Ionicons name="mic" size={28} color="white" /></View>
  </TouchableOpacity>;
}

export default function ElderTabsLayout() {
  const { openVoice } = useVoiceAssistant();
  return <>
    <Tabs screenOptions={{ headerShown: false, tabBarShowLabel: false, tabBarStyle: styles.tabBar, tabBarItemStyle: styles.tabBarItem }}>
      <Tabs.Screen name="index" options={{ tabBarIcon: (p) => <TabIcon name="home-outline" focused={p.focused} /> }} />
      <Tabs.Screen name="chat" options={{ tabBarIcon: (p) => <TabIcon name="chatbubble-outline" focused={p.focused} /> }} />
      <Tabs.Screen name="voice" options={{ tabBarButton: () => <FloatingVoiceButton onPress={openVoice} /> }} />
      <Tabs.Screen name="favorites" options={{ tabBarIcon: (p) => <TabIcon name="heart-outline" focused={p.focused} /> }} />
      <Tabs.Screen name="settings" options={{ tabBarIcon: (p) => <TabIcon name="settings-outline" focused={p.focused} /> }} />
    </Tabs>
  </>;
}

const styles = StyleSheet.create({
  tabBar: { position: "absolute", bottom: 25, left: 20, right: 20, height: 70, backgroundColor: "white", borderRadius: 35, borderTopWidth: 0, elevation: 10, shadowColor: "#000", shadowOpacity: 0.1, shadowRadius: 10, paddingBottom: 0 },
  tabBarItem: { height: 70, justifyContent: "center", alignItems: "center" },
  tabIconWrapper: { width: 48, height: 48, justifyContent: "center", alignItems: "center", borderRadius: 14, marginTop: 30 },
  activeTabBox: { backgroundColor: "#0088cc" },
  micButtonContainer: { flex: 1, justifyContent: "center", alignItems: "center" },
  micButton: { width: 62, height: 62, backgroundColor: "#0088cc", borderRadius: 18, justifyContent: "center", alignItems: "center", borderWidth: 3, borderColor: "white", position: "absolute", top: -18, elevation: 10, shadowColor: "#000", shadowOpacity: 0.3, shadowRadius: 8, marginTop: 5 },
});
