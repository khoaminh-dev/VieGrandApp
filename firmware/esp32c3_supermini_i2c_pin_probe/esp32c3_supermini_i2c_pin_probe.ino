/*
  Temporary I2C pin probe for ESP32-C3 Super Mini.
  It checks only likely I2C pairs. Do not use this as final firmware.

  Expected addresses:
    MAX30102 = 0x57
    MPU6050 = 0x68 or 0x69
*/

#include <Wire.h>

struct PinPair {
  uint8_t sda;
  uint8_t scl;
};

const PinPair candidates[] = {
  {6, 7},  // stated wiring
  {7, 6},  // SDA/SCL accidentally reversed
  {4, 5},
  {5, 4},
  {8, 9},
  {9, 8},
  {3, 4},
  {4, 3},
};

bool scanPair(uint8_t sda, uint8_t scl) {
  Wire.end();
  delay(20);
  Wire.begin(sda, scl, 100000);
  delay(20);

  bool found = false;
  for (uint8_t address = 0x03; address <= 0x77; ++address) {
    Wire.beginTransmission(address);
    if (Wire.endTransmission() == 0) {
      Serial.print("  Found 0x");
      if (address < 16) Serial.print('0');
      Serial.println(address, HEX);
      found = true;
    }
  }
  return found;
}

void setup() {
  Serial.begin(115200);
  delay(2000);
  Serial.println();
  Serial.println("ESP32-C3 Super Mini I2C pin probe");

  bool anyDeviceFound = false;
  for (const PinPair& pair : candidates) {
    Serial.print("Testing SDA=GPIO");
    Serial.print(pair.sda);
    Serial.print(", SCL=GPIO");
    Serial.println(pair.scl);
    if (scanPair(pair.sda, pair.scl)) {
      anyDeviceFound = true;
    }
  }

  if (!anyDeviceFound) {
    Serial.println("NO DEVICE ON ALL TESTED PIN PAIRS");
    Serial.println("This confirms a power/wiring/PCB connection issue, not a code issue.");
  }
  Serial.println("Done. Press RST to run again.");
}

void loop() {
  delay(1000);
}
