/*
  ESP32-C3 Super Mini I2C diagnostic

  Wiring assumed:
    GPIO6 -> SDA of MPU6050 + MAX30102
    GPIO7 -> SCL of MPU6050 + MAX30102
    3V3   -> VCC of both sensors
    GND   -> GND of both sensors

  Board in Arduino IDE: ESP32C3 Dev Module
  Tools > USB CDC On Boot: Enabled
*/

#include <Wire.h>

constexpr uint8_t SDA_PIN = 6;
constexpr uint8_t SCL_PIN = 7;

void scanI2c() {
  uint8_t count = 0;
  Serial.println("Scanning I2C...");

  for (uint8_t address = 0x03; address <= 0x77; ++address) {
    Wire.beginTransmission(address);
    const uint8_t error = Wire.endTransmission();
    if (error == 0) {
      Serial.print("Found device: 0x");
      if (address < 16) Serial.print('0');
      Serial.println(address, HEX);
      ++count;
    }
  }

  if (count == 0) {
    Serial.println("NO I2C DEVICE FOUND");
    Serial.println("Check sensor power, common GND, SDA=GPIO6 and SCL=GPIO7.");
  } else {
    Serial.println("Expected: MPU6050=0x68 or 0x69, MAX30102=0x57.");
  }
  Serial.println();
}

void setup() {
  Serial.begin(115200);
  delay(2000);
  Serial.println();
  Serial.println("ESP32-C3 Super Mini I2C scan");
  Serial.println("SDA=GPIO6, SCL=GPIO7, speed=100kHz");
  Wire.begin(SDA_PIN, SCL_PIN, 100000);
}

void loop() {
  scanI2c();
  delay(3000);
}
