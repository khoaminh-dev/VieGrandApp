#include <Wire.h>
#include "MAX30105.h"
#include "heartRate.h"

// ESP32-C3 Super Mini pin mapping from the wearable schematic.
// Change these two values if your board labels SDA/SCL differently.
constexpr int I2C_SDA_PIN = 8;
constexpr int I2C_SCL_PIN = 9;

// Below this IR value the sensor is treated as having no finger on it.
// If your Serial Monitor shows a higher resting IR value without a finger,
// increase this threshold slightly.
constexpr long FINGER_IR_THRESHOLD = 20000;

MAX30105 max30102;

byte ledBrightness = 60;      // 0..255
byte sampleAverage = 4;       // 1, 2, 4, 8, 16, 32
byte ledMode = 2;              // Red + IR for heart rate
int sampleRate = 100;          // samples per second
int pulseWidth = 411;          // 69, 118, 215, 411 microseconds
int adcRange = 4096;           // 2048, 4096, 8192, 16384

long lastIrValue = 0;
long lastBeatMillis = 0;
float currentBpm = 0;
float averageBpm = 0;
unsigned long lastReportMillis = 0;
bool fingerWasPresent = false;

void setup() {
  Serial.begin(115200);
  const unsigned long serialWaitStarted = millis();
  while (!Serial && millis() - serialWaitStarted < 3000) {
    delay(10);
  }

  Serial.println();
  Serial.println("VieGrand wearable - MAX30102 heart-rate test");
  Serial.println("Starting I2C...");

  Wire.begin(I2C_SDA_PIN, I2C_SCL_PIN, 400000);

  // SparkFun's MAX3010x library supports MAX30102 and exposes MAX30105.h.
  if (!max30102.begin(Wire, I2C_SPEED_FAST)) {
    Serial.println("ERROR: MAX30102 not found.");
    Serial.println("Check VCC=3.3V, GND, SDA, SCL and the selected GPIO pins.");
    while (true) {
      delay(1000);
      Serial.println("Waiting for MAX30102...");
    }
  }

  max30102.setup(ledBrightness, sampleAverage, ledMode, sampleRate, pulseWidth, adcRange);
  max30102.setPulseAmplitudeRed(0x0A);
  max30102.setPulseAmplitudeIR(0x0A);
  max30102.setPulseAmplitudeGreen(0);

  Serial.println("MAX30102 found.");
  Serial.println("Place one finger gently over the sensor and keep still.");
  Serial.println("Columns: IR, BPM, average BPM");
}

void resetReading() {
  currentBpm = 0;
  averageBpm = 0;
  lastBeatMillis = 0;
  lastIrValue = 0;
}

void loop() {
  const long irValue = max30102.getIR();
  const bool fingerPresent = irValue > FINGER_IR_THRESHOLD;

  if (!fingerPresent) {
    if (fingerWasPresent) {
      Serial.println("Finger removed. Waiting...");
      resetReading();
    }
    fingerWasPresent = false;
  } else {
    fingerWasPresent = true;

    if (checkForBeat(irValue)) {
      const long now = millis();
      const long beatInterval = now - lastBeatMillis;
      lastBeatMillis = now;

      if (beatInterval > 0) {
        const float bpm = 60000.0f / static_cast<float>(beatInterval);
        if (bpm >= 30.0f && bpm <= 220.0f) {
          currentBpm = bpm;
          averageBpm = averageBpm == 0 ? bpm : (averageBpm * 0.75f + bpm * 0.25f);
        }
      }
    }
  }

  if (millis() - lastReportMillis >= 1000) {
    lastReportMillis = millis();
    Serial.print("IR: ");
    Serial.print(irValue);
    Serial.print(" | BPM: ");
    if (fingerPresent && currentBpm > 0) Serial.print(currentBpm, 1);
    else Serial.print("--");
    Serial.print(" | AVG: ");
    if (fingerPresent && averageBpm > 0) Serial.println(averageBpm, 1);
    else Serial.println("--");
  }

  lastIrValue = irValue;
}
