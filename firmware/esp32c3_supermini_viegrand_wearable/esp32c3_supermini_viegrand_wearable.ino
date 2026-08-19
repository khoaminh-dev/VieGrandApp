/*
  VieGrand wearable: ESP32-C3 Super Mini + MAX30102 + MPU6050 + BLE

  No third-party sensor libraries are used. This prevents Arduino Library Manager
  conflicts and makes the sketch portable between computers.

  Wiring (both sensors share I2C):
    ESP32-C3 3V3 -> MPU6050 VCC, MAX30102 VCC
    ESP32-C3 GND -> MPU6050 GND, MAX30102 GND
    GPIO7 -> MPU6050 SDA, MAX30102 SDA
    GPIO6 -> MPU6050 SCL, MAX30102 SCL

  BLE name: VieGrand-Wearable
*/

#include <Wire.h>
#include <BLEDevice.h>
#include <BLEUtils.h>
#include <BLEServer.h>
#include <BLE2902.h>

constexpr uint8_t I2C_SDA_PIN = 7;  // ESP32-C3 GPIO7 (confirmed by pin finder)
constexpr uint8_t I2C_SCL_PIN = 6;  // ESP32-C3 GPIO6 (confirmed by pin finder)

// MPU6050 registers.
constexpr uint8_t MPU_ADDR_68 = 0x68;
constexpr uint8_t MPU_ADDR_69 = 0x69;
constexpr uint8_t MPU_REG_SMPLRT_DIV = 0x19;
constexpr uint8_t MPU_REG_CONFIG = 0x1A;
constexpr uint8_t MPU_REG_GYRO_CONFIG = 0x1B;
constexpr uint8_t MPU_REG_ACCEL_CONFIG = 0x1C;
constexpr uint8_t MPU_REG_PWR_MGMT_1 = 0x6B;
constexpr uint8_t MPU_REG_ACCEL_XOUT_H = 0x3B;

// MAX30102 registers.
constexpr uint8_t MAX30102_ADDR = 0x57;
constexpr uint8_t MAX_REG_FIFO_WR_PTR = 0x04;
constexpr uint8_t MAX_REG_OVF_COUNTER = 0x05;
constexpr uint8_t MAX_REG_FIFO_RD_PTR = 0x06;
constexpr uint8_t MAX_REG_FIFO_DATA = 0x07;
constexpr uint8_t MAX_REG_FIFO_CONFIG = 0x08;
constexpr uint8_t MAX_REG_MODE_CONFIG = 0x09;
constexpr uint8_t MAX_REG_SPO2_CONFIG = 0x0A;
constexpr uint8_t MAX_REG_LED1_PA = 0x0C;  // Red LED
constexpr uint8_t MAX_REG_LED2_PA = 0x0D;  // IR LED
constexpr uint8_t MAX_REG_PART_ID = 0xFF;

constexpr uint32_t BLE_INTERVAL_MS = 100;  // One complete telemetry packet at 10 Hz
constexpr uint32_t BEAT_REFRACTORY_MS = 300;
constexpr uint32_t FINGER_IR_THRESHOLD = 5000;
constexpr uint8_t MAX_LED_CURRENT = 0x3F;  // 12.6 mA: suitable starting value for a wearable test
constexpr float MOTION_DELTA_THRESHOLD_G = 0.12f;

// VieGrand private BLE UUIDs. The phone subscribes to exactly one characteristic,
// just like enabling Notify in nRF Connect. The packet stays at 20 bytes so it
// works with the default BLE MTU without negotiation.
constexpr char SERVICE_UUID[] = "d45a4af1-2760-4e80-a5e1-b03ddb40ce01";
constexpr char TELEMETRY_UUID[] = "d45a4af1-2760-4e80-a5e1-b03ddb40ce10";

BLECharacteristic* telemetryCharacteristic = nullptr;

bool bleConnected = false;
bool maxReady = false;
bool mpuReady = false;
bool fingerPresent = false;
bool bpmValid = false;
bool pulseFilterReady = false;

uint8_t mpuAddress = MPU_ADDR_68;
uint8_t packetSequence = 0;
uint32_t lastBleMillis = 0;
uint32_t lastSerialMillis = 0;
uint32_t lastBeatMillis = 0;
uint32_t irValue = 0;
uint32_t redValue = 0;
float currentBpm = 0;
float averageBpm = 0;

// Pulse filter state. Raw IR is still sent over BLE for future improved processing.
float irBaseline = 0;
float irAmplitude = 0;
float previousAc = 0;
float previousPreviousAc = 0;

float accelXg = 0;
float accelYg = 0;
float accelZg = 0;
float gyroXdps = 0;
float gyroYdps = 0;
float gyroZdps = 0;
float mpuTemperatureC = 0;
float accelerationMagnitudeG = 0;
bool motionDetected = false;

class WearableServerCallbacks final : public BLEServerCallbacks {
  void onConnect(BLEServer* server) override {
    bleConnected = true;
    Serial.println("BLE: phone connected");
  }

  void onDisconnect(BLEServer* server) override {
    bleConnected = false;
    Serial.println("BLE: phone disconnected; advertising restarted");
    server->startAdvertising();
  }
};

bool writeRegister(uint8_t address, uint8_t reg, uint8_t value) {
  Wire.beginTransmission(address);
  Wire.write(reg);
  Wire.write(value);
  return Wire.endTransmission() == 0;
}

bool readRegisters(uint8_t address, uint8_t reg, uint8_t* output, size_t length) {
  Wire.beginTransmission(address);
  Wire.write(reg);
  if (Wire.endTransmission(false) != 0) return false;

  const size_t received = Wire.requestFrom(address, static_cast<uint8_t>(length));
  if (received != length) return false;

  for (size_t i = 0; i < length; ++i) {
    if (!Wire.available()) return false;
    output[i] = Wire.read();
  }
  return true;
}

bool i2cResponds(uint8_t address) {
  Wire.beginTransmission(address);
  return Wire.endTransmission() == 0;
}

void setupMpu6050() {
  if (i2cResponds(MPU_ADDR_68)) mpuAddress = MPU_ADDR_68;
  else if (i2cResponds(MPU_ADDR_69)) mpuAddress = MPU_ADDR_69;
  else {
    Serial.println("MPU6050: NOT FOUND");
    return;
  }

  // Wake up; configure ±2g and ±250 dps to match the conversion factors below.
  if (!writeRegister(mpuAddress, MPU_REG_PWR_MGMT_1, 0x00)) return;
  delay(100);
  if (!writeRegister(mpuAddress, MPU_REG_SMPLRT_DIV, 9)) return;      // 100 Hz
  if (!writeRegister(mpuAddress, MPU_REG_CONFIG, 0x04)) return;        // 21 Hz DLPF
  if (!writeRegister(mpuAddress, MPU_REG_GYRO_CONFIG, 0x00)) return;   // ±250 deg/s
  if (!writeRegister(mpuAddress, MPU_REG_ACCEL_CONFIG, 0x00)) return;  // ±2 g

  mpuReady = true;
  Serial.print("MPU6050: READY at 0x");
  Serial.println(mpuAddress, HEX);
}

void setupMax30102() {
  if (!i2cResponds(MAX30102_ADDR)) {
    Serial.println("MAX30102: NOT FOUND");
    return;
  }

  uint8_t partId = 0;
  readRegisters(MAX30102_ADDR, MAX_REG_PART_ID, &partId, 1);
  Serial.print("MAX30102: part ID 0x");
  Serial.println(partId, HEX);

  // Reset, clear FIFO, then enable red + IR SpO2 mode.
  writeRegister(MAX30102_ADDR, MAX_REG_MODE_CONFIG, 0x40);
  delay(100);
  const bool configured =
    writeRegister(MAX30102_ADDR, MAX_REG_FIFO_WR_PTR, 0x00) &&
    writeRegister(MAX30102_ADDR, MAX_REG_OVF_COUNTER, 0x00) &&
    writeRegister(MAX30102_ADDR, MAX_REG_FIFO_RD_PTR, 0x00) &&
    writeRegister(MAX30102_ADDR, MAX_REG_FIFO_CONFIG, 0x50) &&  // average 4 samples, rollover on
    writeRegister(MAX30102_ADDR, MAX_REG_MODE_CONFIG, 0x03) &&   // red + IR mode
    writeRegister(MAX30102_ADDR, MAX_REG_SPO2_CONFIG, 0x27) &&   // 4096 nA, 100 Hz, 411 µs
    writeRegister(MAX30102_ADDR, MAX_REG_LED1_PA, MAX_LED_CURRENT) &&
    writeRegister(MAX30102_ADDR, MAX_REG_LED2_PA, MAX_LED_CURRENT);

  if (!configured) {
    Serial.println("MAX30102: configuration failed");
    return;
  }

  maxReady = true;
  Serial.println("MAX30102: READY");
}

void resetPulseState() {
  fingerPresent = false;
  bpmValid = false;
  pulseFilterReady = false;
  currentBpm = 0;
  averageBpm = 0;
  lastBeatMillis = 0;
  irBaseline = 0;
  irAmplitude = 0;
  previousAc = 0;
  previousPreviousAc = 0;
}

void processMaxSample(uint32_t red, uint32_t infrared) {
  redValue = red;
  irValue = infrared;

  if (infrared < FINGER_IR_THRESHOLD) {
    if (fingerPresent) Serial.println("MAX30102: finger removed");
    resetPulseState();
    return;
  }

  if (!fingerPresent) {
    Serial.println("MAX30102: finger detected");
    fingerPresent = true;
  }

  if (!pulseFilterReady) {
    irBaseline = static_cast<float>(infrared);
    pulseFilterReady = true;
    return;
  }

  // Remove the slow DC component and find local maxima of the pulse waveform.
  irBaseline += (static_cast<float>(infrared) - irBaseline) * 0.01f;
  const float ac = static_cast<float>(infrared) - irBaseline;
  const float absoluteAc = fabsf(ac);
  irAmplitude += (absoluteAc - irAmplitude) * 0.05f;
  // Use an adaptive threshold. The previous fixed floor of 500 was too high for
  // this MAX30102 board and could leave BPM at zero even with a valid finger.
  const float beatThreshold = irAmplitude * 0.55f > 25.0f ? irAmplitude * 0.55f : 25.0f;

  const uint32_t now = millis();
  const bool localPeak = previousAc > previousPreviousAc && previousAc >= ac;
  if (localPeak && previousAc > beatThreshold && now - lastBeatMillis >= BEAT_REFRACTORY_MS) {
    if (lastBeatMillis != 0) {
      const uint32_t beatInterval = now - lastBeatMillis;
      const float bpm = 60000.0f / static_cast<float>(beatInterval);
      if (bpm >= 35.0f && bpm <= 220.0f) {
        currentBpm = bpm;
        averageBpm = averageBpm == 0 ? bpm : averageBpm * 0.75f + bpm * 0.25f;
        bpmValid = true;
      }
    }
    lastBeatMillis = now;
  }

  previousPreviousAc = previousAc;
  previousAc = ac;
}

void updateHeartRate() {
  if (!maxReady) return;

  uint8_t pointers[2] = {};
  if (!readRegisters(MAX30102_ADDR, MAX_REG_FIFO_WR_PTR, pointers, sizeof(pointers))) {
    maxReady = false;
    Serial.println("MAX30102: read failed");
    return;
  }

  // Register 0x04 is write pointer and 0x05 is overflow counter; read pointer is 0x06.
  const uint8_t writePointer = pointers[0] & 0x1F;
  uint8_t readPointer = 0;
  if (!readRegisters(MAX30102_ADDR, MAX_REG_FIFO_RD_PTR, &readPointer, 1)) return;
  readPointer &= 0x1F;
  uint8_t samples = (writePointer - readPointer) & 0x1F;

  // Catch up while retaining loop time for BLE and MPU. FIFO holds at most 32 samples.
  if (samples > 8) samples = 8;
  while (samples--) {
    uint8_t raw[6] = {};
    if (!readRegisters(MAX30102_ADDR, MAX_REG_FIFO_DATA, raw, sizeof(raw))) return;
    const uint32_t red = ((static_cast<uint32_t>(raw[0]) << 16) |
                          (static_cast<uint32_t>(raw[1]) << 8) |
                           static_cast<uint32_t>(raw[2])) & 0x3FFFF;
    const uint32_t infrared = ((static_cast<uint32_t>(raw[3]) << 16) |
                               (static_cast<uint32_t>(raw[4]) << 8) |
                                static_cast<uint32_t>(raw[5])) & 0x3FFFF;
    processMaxSample(red, infrared);
  }
}

void updateMotion() {
  if (!mpuReady) return;

  uint8_t data[14] = {};
  if (!readRegisters(mpuAddress, MPU_REG_ACCEL_XOUT_H, data, sizeof(data))) {
    mpuReady = false;
    Serial.println("MPU6050: read failed");
    return;
  }

  const int16_t axRaw = static_cast<int16_t>((data[0] << 8) | data[1]);
  const int16_t ayRaw = static_cast<int16_t>((data[2] << 8) | data[3]);
  const int16_t azRaw = static_cast<int16_t>((data[4] << 8) | data[5]);
  const int16_t tempRaw = static_cast<int16_t>((data[6] << 8) | data[7]);
  const int16_t gxRaw = static_cast<int16_t>((data[8] << 8) | data[9]);
  const int16_t gyRaw = static_cast<int16_t>((data[10] << 8) | data[11]);
  const int16_t gzRaw = static_cast<int16_t>((data[12] << 8) | data[13]);

  accelXg = axRaw / 16384.0f;
  accelYg = ayRaw / 16384.0f;
  accelZg = azRaw / 16384.0f;
  gyroXdps = gxRaw / 131.0f;
  gyroYdps = gyRaw / 131.0f;
  gyroZdps = gzRaw / 131.0f;
  mpuTemperatureC = tempRaw / 340.0f + 36.53f;
  accelerationMagnitudeG = sqrtf(accelXg * accelXg + accelYg * accelYg + accelZg * accelZg);
  motionDetected = fabsf(accelerationMagnitudeG - 1.0f) >= MOTION_DELTA_THRESHOLD_G;
}

const char* heartRateState() {
  if (!maxReady) return "sensor-missing";
  if (!fingerPresent) return "waiting-finger";
  if (!bpmValid) return "acquiring";
  return "measuring";
}

const char* motionState() {
  if (!mpuReady) return "sensor-missing";
  return motionDetected ? "moving" : "still";
}

int16_t clampToInt16(float value) {
  if (value > 32767.0f) return 32767;
  if (value < -32768.0f) return -32768;
  return static_cast<int16_t>(value);
}

void putU16LE(uint8_t* packet, size_t& index, uint16_t value) {
  packet[index++] = value & 0xFF;
  packet[index++] = (value >> 8) & 0xFF;
}

void putI16LE(uint8_t* packet, size_t& index, int16_t value) {
  putU16LE(packet, index, static_cast<uint16_t>(value));
}

void putU32LE(uint8_t* packet, size_t& index, uint32_t value) {
  packet[index++] = value & 0xFF;
  packet[index++] = (value >> 8) & 0xFF;
  packet[index++] = (value >> 16) & 0xFF;
  packet[index++] = (value >> 24) & 0xFF;
}

void notifyTelemetry() {
  // Exactly 20 bytes:
  // [magic, version, sequence, flags, bpm_x10_i16, ir_u32,
  //  ax_x1000_i16, ay_x1000_i16, az_x1000_i16, red_u32]
  uint8_t packet[20] = {};
  size_t index = 0;
  packet[index++] = 0x56;  // 'V' for VieGrand
  packet[index++] = 0x02;  // single-characteristic protocol version
  packet[index++] = packetSequence++;
  uint8_t flags = 0;
  if (maxReady) flags |= 1 << 0;
  if (fingerPresent) flags |= 1 << 1;
  if (bpmValid) flags |= 1 << 2;
  if (mpuReady) flags |= 1 << 3;
  if (motionDetected) flags |= 1 << 4;
  packet[index++] = flags;
  putI16LE(packet, index, clampToInt16(averageBpm * 10.0f));
  putU32LE(packet, index, irValue);
  putI16LE(packet, index, clampToInt16(accelXg * 1000.0f));
  putI16LE(packet, index, clampToInt16(accelYg * 1000.0f));
  putI16LE(packet, index, clampToInt16(accelZg * 1000.0f));
  putU32LE(packet, index, redValue);

  telemetryCharacteristic->setValue(packet, sizeof(packet));
  telemetryCharacteristic->notify();
}

void setupBle() {
  BLEDevice::init("VieGrand-Wearable");

  BLEServer* server = BLEDevice::createServer();
  server->setCallbacks(new WearableServerCallbacks());
  BLEService* service = server->createService(SERVICE_UUID);
  telemetryCharacteristic = service->createCharacteristic(
    TELEMETRY_UUID, BLECharacteristic::PROPERTY_READ | BLECharacteristic::PROPERTY_NOTIFY
  );
  telemetryCharacteristic->addDescriptor(new BLE2902());

  const uint8_t emptyTelemetry[20] = {};
  telemetryCharacteristic->setValue(emptyTelemetry, sizeof(emptyTelemetry));
  service->start();

  BLEAdvertising* advertising = BLEDevice::getAdvertising();
  advertising->addServiceUUID(SERVICE_UUID);
  advertising->setScanResponse(true);
  advertising->setMinPreferred(0x06);
  advertising->setMinPreferred(0x12);
  BLEDevice::startAdvertising();
  Serial.println("BLE: advertising as VieGrand-Wearable");
}

void setup() {
  Serial.begin(115200);
  delay(500);
  Serial.println();
  Serial.println("VieGrand wearable: MAX30102 + MPU6050 + BLE");

  // 100 kHz is more tolerant of the longer traces/wiring used on ESP32-C3 Super Mini boards.
  Wire.begin(I2C_SDA_PIN, I2C_SCL_PIN, 100000);
  setupMpu6050();
  setupMax30102();
  setupBle();

  Serial.println("BLE notifications: one complete 20-byte telemetry packet at 10 Hz.");
  Serial.println("Place a finger firmly on MAX30102 and keep still for 5-10 seconds.");
}

void loop() {
  updateHeartRate();
  updateMotion();

  const uint32_t now = millis();
  if (bleConnected && now - lastBleMillis >= BLE_INTERVAL_MS) {
    lastBleMillis = now;
    notifyTelemetry();
  }

  // Keep the Serial Monitor useful even before a phone connects over BLE.
  if (now - lastSerialMillis >= 1000) {
    lastSerialMillis = now;
    Serial.print("BLE=");
    Serial.print(bleConnected ? "connected/sending" : "advertising");
    Serial.print(" | MPU=");
    Serial.print(mpuReady ? "ready" : "missing");
    Serial.print(" | MAX=");
    Serial.print(maxReady ? "ready" : "missing");
    Serial.print(" | HR=");
    Serial.print(heartRateState());
    Serial.print(" | BPM=");
    if (bpmValid) Serial.print(currentBpm, 1); else Serial.print("--");
    Serial.print(" AVG=");
    if (bpmValid) Serial.print(averageBpm, 1); else Serial.print("--");
    Serial.print(" | IR=");
    Serial.print(irValue);
    Serial.print(" RED=");
    Serial.print(redValue);
    Serial.print(" | ACC(g)=");
    Serial.print(accelXg, 2);
    Serial.print(",");
    Serial.print(accelYg, 2);
    Serial.print(",");
    Serial.print(accelZg, 2);
    Serial.print(" | GYRO(dps)=");
    Serial.print(gyroXdps, 1);
    Serial.print(",");
    Serial.print(gyroYdps, 1);
    Serial.print(",");
    Serial.print(gyroZdps, 1);
    Serial.print(" | MAG(g)=");
    Serial.print(accelerationMagnitudeG, 2);
    Serial.print(" | MOTION=");
    Serial.print(motionState());
    Serial.print(" | TEMP(C)=");
    Serial.println(mpuTemperatureC, 1);
  }

  delay(5);
}
