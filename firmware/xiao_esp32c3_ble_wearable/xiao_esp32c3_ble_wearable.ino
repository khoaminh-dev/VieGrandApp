/*
  VieGrand wearable: ESP32-C3 Mini / XIAO ESP32-C3 + MAX30102 + MPU6050 + BLE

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

constexpr uint32_t BLE_INTERVAL_MS = 250;  // 4 packets/second for each characteristic
constexpr uint32_t BEAT_REFRACTORY_MS = 300;
constexpr uint32_t FINGER_IR_THRESHOLD = 20000;

// VieGrand private BLE UUIDs. Keep these stable for the mobile receiver.
constexpr char SERVICE_UUID[] = "d45a4af1-2760-4e80-a5e1-b03ddb40ce01";
constexpr char VITALS_UUID[]  = "d45a4af1-2760-4e80-a5e1-b03ddb40ce02";
constexpr char MOTION_UUID[]  = "d45a4af1-2760-4e80-a5e1-b03ddb40ce03";

BLECharacteristic* vitalsCharacteristic = nullptr;
BLECharacteristic* motionCharacteristic = nullptr;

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
  writeRegister(MAX30102_ADDR, MAX_REG_FIFO_WR_PTR, 0x00);
  writeRegister(MAX30102_ADDR, MAX_REG_OVF_COUNTER, 0x00);
  writeRegister(MAX30102_ADDR, MAX_REG_FIFO_RD_PTR, 0x00);
  writeRegister(MAX30102_ADDR, MAX_REG_FIFO_CONFIG, 0x50);  // average 4 samples, rollover on
  writeRegister(MAX30102_ADDR, MAX_REG_MODE_CONFIG, 0x03);   // red + IR mode
  writeRegister(MAX30102_ADDR, MAX_REG_SPO2_CONFIG, 0x27);   // 4096 nA, 100 Hz, 411 µs
  writeRegister(MAX30102_ADDR, MAX_REG_LED1_PA, 0x24);       // red LED current
  writeRegister(MAX30102_ADDR, MAX_REG_LED2_PA, 0x24);       // IR LED current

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
  const float beatThreshold = irAmplitude * 0.60f > 500.0f ? irAmplitude * 0.60f : 500.0f;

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

void notifyVitals() {
  // 16 bytes; works even before the phone negotiates a larger BLE MTU.
  // [magic, version, flags, sequence, bpm_x10_i16, avg_x10_i16, ir_u32, red_u32]
  uint8_t packet[16] = {};
  size_t index = 0;
  packet[index++] = 0x56;  // 'V' for VieGrand
  packet[index++] = 0x01;  // protocol version
  uint8_t flags = 0;
  if (maxReady) flags |= 1 << 0;
  if (fingerPresent) flags |= 1 << 1;
  if (bpmValid) flags |= 1 << 2;
  if (mpuReady) flags |= 1 << 3;
  packet[index++] = flags;
  packet[index++] = packetSequence;
  putI16LE(packet, index, clampToInt16(currentBpm * 10.0f));
  putI16LE(packet, index, clampToInt16(averageBpm * 10.0f));
  putU32LE(packet, index, irValue);
  putU32LE(packet, index, redValue);

  vitalsCharacteristic->setValue(packet, sizeof(packet));
  vitalsCharacteristic->notify();
}

void notifyMotion() {
  // 20 bytes: [magic, version, flags, sequence, ax, ay, az, gx, gy, gz, temp, magnitude]
  uint8_t packet[20] = {};
  size_t index = 0;
  packet[index++] = 0x56;
  packet[index++] = 0x01;
  packet[index++] = mpuReady ? 1 : 0;
  packet[index++] = packetSequence;
  putI16LE(packet, index, clampToInt16(accelXg * 1000.0f));
  putI16LE(packet, index, clampToInt16(accelYg * 1000.0f));
  putI16LE(packet, index, clampToInt16(accelZg * 1000.0f));
  putI16LE(packet, index, clampToInt16(gyroXdps * 10.0f));
  putI16LE(packet, index, clampToInt16(gyroYdps * 10.0f));
  putI16LE(packet, index, clampToInt16(gyroZdps * 10.0f));
  putI16LE(packet, index, clampToInt16(mpuTemperatureC * 100.0f));
  const float magnitude = sqrtf(accelXg * accelXg + accelYg * accelYg + accelZg * accelZg);
  putI16LE(packet, index, clampToInt16(magnitude * 1000.0f));

  motionCharacteristic->setValue(packet, sizeof(packet));
  motionCharacteristic->notify();
}

void setupBle() {
  BLEDevice::init("VieGrand-Wearable");
  BLEDevice::setMTU(185);

  BLEServer* server = BLEDevice::createServer();
  server->setCallbacks(new WearableServerCallbacks());
  BLEService* service = server->createService(SERVICE_UUID);
  vitalsCharacteristic = service->createCharacteristic(
    VITALS_UUID, BLECharacteristic::PROPERTY_READ | BLECharacteristic::PROPERTY_NOTIFY
  );
  motionCharacteristic = service->createCharacteristic(
    MOTION_UUID, BLECharacteristic::PROPERTY_READ | BLECharacteristic::PROPERTY_NOTIFY
  );
  vitalsCharacteristic->addDescriptor(new BLE2902());
  motionCharacteristic->addDescriptor(new BLE2902());

  const uint8_t emptyVitals[16] = {};
  const uint8_t emptyMotion[20] = {};
  vitalsCharacteristic->setValue(emptyVitals, sizeof(emptyVitals));
  motionCharacteristic->setValue(emptyMotion, sizeof(emptyMotion));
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

  Serial.println("Place a finger on MAX30102. BLE notifications start after the phone subscribes.");
}

void loop() {
  updateHeartRate();
  updateMotion();

  const uint32_t now = millis();
  if (bleConnected && now - lastBleMillis >= BLE_INTERVAL_MS) {
    lastBleMillis = now;
    ++packetSequence;
    notifyVitals();
    notifyMotion();
  }

  // Keep the Serial Monitor useful even before a phone connects over BLE.
  if (now - lastSerialMillis >= 1000) {
    lastSerialMillis = now;
    Serial.print("BLE=");
    Serial.print(bleConnected ? "connected" : "advertising");
    Serial.print(" | MAX30102=");
    Serial.print(maxReady ? "ready" : "missing");
    Serial.print(" | ");
    Serial.print("BPM=");
    Serial.print(currentBpm, 1);
    Serial.print(" IR=");
    Serial.print(irValue);
    Serial.print(" A=");
    Serial.print(accelXg, 2);
    Serial.print(",");
    Serial.print(accelYg, 2);
    Serial.print(",");
    Serial.println(accelZg, 2);
  }

  delay(5);
}
