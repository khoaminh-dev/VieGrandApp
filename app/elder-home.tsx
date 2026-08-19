import { Redirect } from "expo-router";

export default function ElderHomeRoute() {
  return <Redirect href={"/(elder-tabs)" as any} />;
}
