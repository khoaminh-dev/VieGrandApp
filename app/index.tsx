import AsyncStorage from "@react-native-async-storage/async-storage";
import { useRouter } from "expo-router";
import React, { useEffect } from "react";
import { ActivityIndicator, View } from "react-native";
import { supabase } from "../src/config/supabase";

export default function Index() {
  const router = useRouter();

  useEffect(() => {
    const checkLogin = async () => {
      const { data } = await supabase.auth.getSession();
      if (!data.session) {
        router.replace("/(auth)/login");
        return;
      }

      const user = data.session.user;
      const name = user.user_metadata?.full_name || user.email?.split("@")[0] || "Người dùng";
      void supabase.from("profiles").upsert({ id: user.id, full_name: name, email: user.email });
      void AsyncStorage.multiSet([
        ["isLoggedIn", "true"],
        ["userRole", user.user_metadata?.role || "user"],
        ["userName", name],
        ["userEmail", user.email || ""],
      ]);
      const activeMode = user.user_metadata?.app_mode || await AsyncStorage.getItem("activeAppMode");
      router.replace((activeMode === "elder" ? "/(elder-tabs)" : "/(relative-tabs)") as any);
    };

    checkLogin();
  }, [router]);

  return (
    <View style={{ flex: 1, justifyContent: "center", alignItems: "center" }}>
      <ActivityIndicator size="large" color="#0088cc" />
    </View>
  );
}
