import { decode } from "base-64";
import { BleManager, Device, State, Subscription } from "react-native-ble-plx";
import { PermissionsAndroid, Platform } from "react-native";

const DEVICE_NAME = "VieGrand-Wearable";
const SERVICE_UUID = "d45a4af1-2760-4e80-a5e1-b03ddb40ce01";
const TELEMETRY_UUID = "d45a4af1-2760-4e80-a5e1-b03ddb40ce10";
const SCAN_TIMEOUT_MS = 15_000;
const PACKET_TIMEOUT_MS = 3_000;

export type DirectBleState = "idle" | "scanning" | "connecting" | "connected" | "error";

export type DirectBleReading = {
  state: DirectBleState;
  message: string;
  bpm: number | null;
  bpmValid: boolean;
  sensorReady: boolean;
  fingerPresent: boolean;
  infrared: number;
  red: number;
  motion: number;
  moving: boolean;
  samplesReceived: number;
  acceleration: { x: number; y: number; z: number };
};

type StartOptions = {
  deviceId: string;
  onUpdate: (reading: DirectBleReading) => void;
};

const manager = new BleManager();

const emptyReading = (): DirectBleReading => ({
  state: "idle",
  message: "Chưa kết nối",
  bpm: null,
  bpmValid: false,
  sensorReady: false,
  fingerPresent: false,
  infrared: 0,
  red: 0,
  motion: 0,
  moving: false,
  samplesReceived: 0,
  acceleration: { x: 0, y: 0, z: 0 },
});

function decodeBytes(value: string | null | undefined) {
  if (!value) return [];
  const decoded = String(decode(value));
  return Array.from(decoded, (character) => character.charCodeAt(0) & 0xff);
}

function unsigned16(buffer: number[], offset: number) {
  return (buffer[offset] || 0) | ((buffer[offset + 1] || 0) << 8);
}

function signed16(buffer: number[], offset: number) {
  const value = unsigned16(buffer, offset);
  return value > 0x7fff ? value - 0x10000 : value;
}

function unsigned32(buffer: number[], offset: number) {
  return (
    (buffer[offset] || 0) |
    ((buffer[offset + 1] || 0) << 8) |
    ((buffer[offset + 2] || 0) << 16) |
    ((buffer[offset + 3] || 0) << 24)
  ) >>> 0;
}

async function requestAndroidBluetoothPermission() {
  if (Platform.OS !== "android") return;
  if (Number(Platform.Version) >= 31) {
    const result = await PermissionsAndroid.requestMultiple([
      PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN,
      PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT,
    ]);
    const allowed = Object.values(result).every((status) => status === PermissionsAndroid.RESULTS.GRANTED);
    if (!allowed) throw new Error("Cần cho phép kết nối thiết bị để tiếp tục.");
    return;
  }

  const result = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION);
  if (result !== PermissionsAndroid.RESULTS.GRANTED) {
    throw new Error("Cần cho phép tìm thiết bị ở gần để tiếp tục.");
  }
}

async function waitForBluetooth() {
  if (await manager.state() === State.PoweredOn) return;
  await new Promise<void>((resolve, reject) => {
    let subscription: Subscription | null = null;
    const timeout = setTimeout(() => {
      subscription?.remove();
      reject(new Error("Hãy bật Bluetooth trên điện thoại rồi thử lại."));
    }, 8_000);
    subscription = manager.onStateChange((state) => {
      if (state !== State.PoweredOn) return;
      clearTimeout(timeout);
      subscription?.remove();
      resolve();
    }, true);
  });
}

class DirectWearableBleServiceImpl {
  private device: Device | null = null;
  private subscriptions: Subscription[] = [];
  private watchdogTimer: ReturnType<typeof setInterval> | null = null;
  private latest = emptyReading();
  private options: StartOptions | null = null;
  private lastPacketAt = 0;

  // This fallback derives BPM from the IR values already present in the same
  // notification. It never issues another BLE read.
  private irBaseline = 0;
  private irAmplitude = 0;
  private previousAc = 0;
  private previousPreviousAc = 0;
  private lastBeatAt = 0;
  private localBpm: number | null = null;

  private publish(update: Partial<DirectBleReading>) {
    this.latest = { ...this.latest, ...update };
    this.options?.onUpdate(this.latest);
  }

  private resetPulseFilter() {
    this.irBaseline = 0;
    this.irAmplitude = 0;
    this.previousAc = 0;
    this.previousPreviousAc = 0;
    this.lastBeatAt = 0;
    this.localBpm = null;
  }

  private updateLocalBpm(infrared: number, fingerPresent: boolean) {
    if (!fingerPresent || infrared < 5_000) {
      this.resetPulseFilter();
      return null;
    }
    if (this.irBaseline === 0) {
      this.irBaseline = infrared;
      return null;
    }

    this.irBaseline += (infrared - this.irBaseline) * 0.05;
    const ac = infrared - this.irBaseline;
    this.irAmplitude += (Math.abs(ac) - this.irAmplitude) * 0.1;
    const threshold = Math.max(20, this.irAmplitude * 0.55);
    const localPeak = this.previousAc > this.previousPreviousAc && this.previousAc >= ac;
    const now = Date.now();
    if (localPeak && this.previousAc > threshold && now - this.lastBeatAt >= 300) {
      if (this.lastBeatAt > 0) {
        const candidate = 60_000 / (now - this.lastBeatAt);
        if (candidate >= 40 && candidate <= 200) {
          this.localBpm = this.localBpm === null ? candidate : this.localBpm * 0.75 + candidate * 0.25;
        }
      }
      this.lastBeatAt = now;
    }
    this.previousPreviousAc = this.previousAc;
    this.previousAc = ac;
    return this.localBpm;
  }

  async start(options: StartOptions) {
    await this.stop();
    this.options = options;
    this.latest = { ...emptyReading(), state: "scanning", message: "Đang tìm thiết bị…" };
    this.lastPacketAt = 0;
    this.resetPulseFilter();
    options.onUpdate(this.latest);

    try {
      await requestAndroidBluetoothPermission();
      await waitForBluetooth();
      const scannedDevice = await this.scanForWearable();
      this.publish({ state: "connecting", message: "Đang kết nối thiết bị…" });
      console.log(`[VieGrandBLE] connecting ${scannedDevice.id}`);
      const connected = await scannedDevice.connect({ timeout: 12_000, autoConnect: false });
      this.device = await connected.discoverAllServicesAndCharacteristics();

      const characteristics = await this.device.characteristicsForService(SERVICE_UUID);
      const telemetry = characteristics.find((item) => item.uuid.toLowerCase() === TELEMETRY_UUID);
      if (!telemetry?.isNotifiable) {
        throw new Error("Firmware thiết bị chưa đúng phiên bản telemetry mới.");
      }

      this.subscribe();
      console.log(`[VieGrandBLE] notify enabled ${TELEMETRY_UUID}`);
      this.publish({ state: "connected", message: "Đã kết nối. Đang chờ mẫu đầu tiên…" });
    } catch (error: any) {
      const message = error?.message || "Không thể kết nối thiết bị.";
      console.warn(`[VieGrandBLE] connection failed: ${message}`);
      this.publish({ state: "error", message });
      await this.disconnectOnly();
      throw new Error(message);
    }
  }

  private scanForWearable() {
    return new Promise<Device>((resolve, reject) => {
      let settled = false;
      const timeout = setTimeout(() => {
        if (settled) return;
        settled = true;
        manager.stopDeviceScan();
        reject(new Error("Không tìm thấy thiết bị. Hãy bật hoặc reset thiết bị rồi thử lại."));
      }, SCAN_TIMEOUT_MS);

      manager.startDeviceScan(null, { allowDuplicates: false }, (error, device) => {
        if (settled) return;
        if (error) {
          settled = true;
          clearTimeout(timeout);
          manager.stopDeviceScan();
          reject(error);
          return;
        }
        if (!device || (device.name !== DEVICE_NAME && device.localName !== DEVICE_NAME)) return;
        settled = true;
        clearTimeout(timeout);
        manager.stopDeviceScan();
        resolve(device);
      });
    });
  }

  private parseTelemetry(encodedValue: string | null | undefined) {
    const value = decodeBytes(encodedValue);
    if (value.length !== 20 || value[0] !== 0x56 || value[1] !== 0x02) {
      console.warn(`[VieGrandBLE] ignored packet length=${value.length} version=${value[1] ?? "?"}`);
      return;
    }

    const flags = value[3];
    const sensorReady = Boolean(flags & 0x01);
    const fingerPresent = Boolean(flags & 0x02);
    const firmwareBpmValid = Boolean(flags & 0x04);
    const firmwareBpm = signed16(value, 4) / 10;
    const infrared = unsigned32(value, 6);
    const acceleration = {
      x: signed16(value, 10) / 1_000,
      y: signed16(value, 12) / 1_000,
      z: signed16(value, 14) / 1_000,
    };
    const red = unsigned32(value, 16);
    const localBpm = this.updateLocalBpm(infrared, fingerPresent);
    const validFirmwareBpm = firmwareBpmValid && firmwareBpm >= 35 && firmwareBpm <= 220;
    const bpm = validFirmwareBpm ? firmwareBpm : localBpm;
    const motion = Math.sqrt(
      acceleration.x * acceleration.x +
      acceleration.y * acceleration.y +
      acceleration.z * acceleration.z,
    );

    this.lastPacketAt = Date.now();
    this.publish({
      state: "connected",
      message: "Dữ liệu đang cập nhật",
      bpm,
      bpmValid: bpm !== null,
      sensorReady,
      fingerPresent,
      infrared,
      red,
      motion,
      moving: Boolean(flags & 0x10),
      samplesReceived: this.latest.samplesReceived + 1,
      acceleration,
    });
  }

  private subscribe() {
    if (!this.device) return;
    const device = this.device;
    this.subscriptions.push(device.monitorCharacteristicForService(
      SERVICE_UUID,
      TELEMETRY_UUID,
      (error, characteristic) => {
        if (error) {
          console.warn(`[VieGrandBLE] notify failed: ${error.message}`);
          if (device.id === this.device?.id) {
            this.publish({ state: "error", message: "Kết nối thiết bị vừa bị ngắt." });
          }
          return;
        }
        this.parseTelemetry(characteristic?.value);
      },
      "viegrand-telemetry-notify",
    ));
    this.subscriptions.push(device.onDisconnected(() => {
      if (device.id !== this.device?.id) return;
      this.publish({ state: "error", message: "Kết nối thiết bị vừa bị ngắt." });
    }));

    this.watchdogTimer = setInterval(() => {
      if (this.lastPacketAt === 0) {
        this.publish({ state: "connected", message: "Đã kết nối. Đang chờ mẫu đầu tiên…" });
      } else if (Date.now() - this.lastPacketAt > PACKET_TIMEOUT_MS) {
        this.publish({ state: "error", message: "Dữ liệu vừa dừng. Hãy reset thiết bị và kết nối lại." });
      }
    }, 1_000);
  }

  private async disconnectOnly() {
    this.watchdogTimer && clearInterval(this.watchdogTimer);
    this.watchdogTimer = null;
    this.subscriptions.forEach((subscription) => subscription.remove());
    this.subscriptions = [];
    manager.stopDeviceScan();
    const device = this.device;
    this.device = null;
    if (device) {
      try { await manager.cancelDeviceConnection(device.id); } catch { /* already disconnected */ }
    }
  }

  async stop() {
    await this.disconnectOnly();
    this.lastPacketAt = 0;
    this.resetPulseFilter();
    this.options = null;
    this.latest = emptyReading();
  }
}

export const DirectWearableBleService = new DirectWearableBleServiceImpl();
