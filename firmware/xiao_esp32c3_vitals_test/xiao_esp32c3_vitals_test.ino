#include <Wire.h>
#include <Adafruit_MPU6050.h>
#include <Adafruit_Sensor.h>
#include "MAX30105.h"
#include "heartRate.h"

// Seeed XIAO ESP32-C3 hardware I2C pins.
constexpr int I2C_SDA_PIN = D4;
constexpr int I2C_SCL_PIN = D5;
constexpr long FINGER_IR_THRESHOLD = 20000;

Adafruit_MPU6050 mpu;
MAX30105 particleSensor;

bool mpuReady = false;
bool maxReady = false;

float currentBpm = 0;
float averageBpm = 0;
long lastBeatMillis = 0;
bool fingerWasPresent = false;
unsigned long lastReportMillis = 0;

void setupMax30102() {
  if (!particleSensor.begin(Wire, I2C_SPEED_FAST)) {
    Serial.println("MAX30102: NOT FOUND");
    Serial.println("Check VCC=3.3V, GND, SDA=D4 and SCL=D5.");
    return;
  }

  // Red + IR mode is enough for heart-rate testing.
  particleSensor.setup(60, 4, 2, 100, 411, 4096);
  particleSensor.setPulseAmplitudeRed(0x0A);
  particleSensor.setPulseAmplitudeIR(0x0A);
  particleSensor.setPulseAmplitudeGreen(0);
  maxReady = true;
  Serial.println("MAX30102: READY");
}

void setupMpu6050() {
  if (!mpu.begin(0x68, &Wire)) {
    Serial.println("MPU6050: NOT FOUND");
    Serial.println("Check VCC=3.3V, GND, SDA=D4 and SCL=D5.");
    return;
  }

  mpu.setAccelerometerRange(MPU6050_RANGE_8_G);
  mpu.setGyroRange(MPU6050_RANGE_500_DEG);
  mpu.setFilterBandwidth(MPU6050_BAND_21_HZ);
  mpuReady = true;
  Serial.println("MPU6050: READY");
}

void resetHeartRate() {
  currentBpm = 0;
  averageBpm = 0;
  lastBeatMillis = 0;
}

void setup() {
  Serial.begin(115200);
  const unsigned long serialWaitStarted = millis();
  while (!Serial && millis() - serialWaitStarted < 3000) {
    delay(10);
  }

  Serial.println();
  Serial.println("VieGrand wearable - XIAO ESP32-C3 vitals test");
  Serial.println("I2C: SDA=D4, SCL=D5");

  Wire.begin(I2C_SDA_PIN, I2C_SCL_PIN, 400000);
  setupMpu6050();
  setupMax30102();

  if (!mpuReady && !maxReady) {
    Serial.println("ERROR: no sensor detected. Check wiring and power.");
  }

  Serial.println("Place a finger gently on MAX30102 and keep still.");
  Serial.println("Columns: IR | BPM | AVG | ACCEL(m/s2) | GYRO(rad/s) | TEMP(C)");
}

void updateHeartRate(long &irValue) {
  if (!maxReady) {
    irValue = 0;
    return;
  }

  irValue = particleSensor.getIR();
  const bool fingerPresent = irValue > FINGER_IR_THRESHOLD;

  if (!fingerPresent) {
    if (fingerWasPresent) {
      Serial.println("MAX30102: finger removed");
      resetHeartRate();
    }
    fingerWasPresent = false;
    return;
  }

  fingerWasPresent = true;
  if (!checkForBeat(irValue)) return;

  const long now = millis();
  const long beatInterval = now - lastBeatMillis;
  lastBeatMillis = now;
  if (beatInterval <= 0) return;

  const float bpm = 60000.0f / static_cast<float>(beatInterval);
  if (bpm >= 30.0f && bpm <= 220.0f) {
    currentBpm = bpm;
    averageBpm = averageBpm == 0 ? bpm : averageBpm * 0.75f + bpm * 0.25f;
  }
}

void loop() {
  long irValue = 0;
  updateHeartRate(irValue);

  sensors_event_t acceleration;
  sensors_event_t gyro;
  sensors_event_t temperature;
  if (mpuReady) {
    mpu.getEvent(&acceleration, &gyro, &temperature);
  }

  if (millis() - lastReportMillis >= 1000) {
    lastReportMillis = millis();
    Serial.print("IR: ");
    Serial.print(irValue);
    Serial.print(" | BPM: ");
    if (fingerWasPresent && currentBpm > 0) Serial.print(currentBpm, 1);
    else Serial.print("--");
    Serial.print(" | AVG: ");
    if (fingerWasPresent && averageBpm > 0) Serial.print(averageBpm, 1);
    else Serial.print("--");

    if (mpuReady) {
      Serial.print(" | ACCEL: ");
      Serial.print(acceleration.acceleration.x, 2);
      Serial.print(",");
      Serial.print(acceleration.acceleration.y, 2);
      Serial.print(",");
      Serial.print(acceleration.acceleration.z, 2);
      Serial.print(" | GYRO: ");
      Serial.print(gyro.gyro.x, 2);
      Serial.print(",");
      Serial.print(gyro.gyro.y, 2);
      Serial.print(",");
      Serial.print(gyro.gyro.z, 2);
      Serial.print(" | TEMP: ");
      Serial.print(temperature.temperature, 1);
      Serial.println(" C");
    } else {
      Serial.println(" | MPU6050: --");
    }
  }

  delay(10);
}
