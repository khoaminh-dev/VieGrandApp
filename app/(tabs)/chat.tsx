import { Redirect } from "expo-router";
import React from "react";

export default function LegacyChatRedirect() {
  return <Redirect href={"/(elder-tabs)/chat" as any} />;
}
