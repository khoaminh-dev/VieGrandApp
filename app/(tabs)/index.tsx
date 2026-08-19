import { Redirect } from "expo-router";
import React from "react";

export default function LegacyHomeRedirect() {
  return <Redirect href={"/(elder-tabs)" as any} />;
}
