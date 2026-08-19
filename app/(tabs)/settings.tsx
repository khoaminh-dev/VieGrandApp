import { Redirect } from "expo-router";

export default function LegacySettingsRedirect() {
  return <Redirect href={"/(elder-tabs)/settings" as any} />;
}
