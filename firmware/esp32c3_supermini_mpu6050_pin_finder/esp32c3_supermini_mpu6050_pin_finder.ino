/*
  ESP32-C3 Super Mini - MPU6050 I2C pin finder

  Temporary diagnostic sketch. Keep ONLY the MPU6050 connected.
  It tests every normally exposed GPIO pair on the ESP32-C3 Super Mini
  and reports the pair that sees an MPU6050 at address 0x68 or 0x69.

  Arduino IDE:
    Board: ESP32C3 Dev Module
    Tools > USB CDC On Boot: Enabled

  The sensor must still receive:
    VCC -> 3V3
    GND -> GND
*/

#include <Wire.h>

// GPIOs normally exposed on ESP32-C3 Super Mini. GPIO18/19 are USB and are excluded.
const uint8_t GPIO_PINS[] = {0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 20, 21};
constexpr size_t PIN_COUNT = sizeof(GPIO_PINS) / sizeof(GPIO_PINS[0]);

bool probeAddress(uint8_t address) {
  Wire.beginTransmission(address);
  return Wire.endTransmission() == 0;
}

bool readWhoAmI(uint8_t address, uint8_t& whoAmI) {
  Wire.beginTransmission(address);
  Wire.write(0x75);  // MPU6050 WHO_AM_I register
  if (Wire.endTransmission(false) != 0) return false;
  if (Wire.requestFrom(address, static_cast<uint8_t>(1)) != 1) return false;
  whoAmI = Wire.read();
  return true;
}

bool tryPair(uint8_t sda, uint8_t scl) {
  Wire.end();
  delay(5);
  Wire.begin(sda, scl, 100000);
  delay(5);

  for (const uint8_t address : {static_cast<uint8_t>(0x68), static_cast<uint8_t>(0x69)}) {
    if (!probeAddress(address)) continue;

    uint8_t whoAmI = 0;
    const bool readOk = readWhoAmI(address, whoAmI);
    Serial.print("FOUND: SDA=GPIO");
    Serial.print(sda);
    Serial.print(", SCL=GPIO");
    Serial.print(scl);
    Serial.print(", address=0x");
    Serial.print(address, HEX);
    Serial.print(", WHO_AM_I=");
    if (readOk) {
      Serial.print("0x");
      Serial.println(whoAmI, HEX);
    } else {
      Serial.println("could not read");
    }
    return true;
  }
  return false;
}

void setup() {
  Serial.begin(115200);
  delay(2000);

  Serial.println();
  Serial.println("ESP32-C3 Super Mini MPU6050 pin finder");
  Serial.println("Scanning all exposed GPIO pairs at I2C 100kHz...");

  uint8_t matches = 0;
  for (size_t sdaIndex = 0; sdaIndex < PIN_COUNT; ++sdaIndex) {
    for (size_t sclIndex = 0; sclIndex < PIN_COUNT; ++sclIndex) {
      const uint8_t sda = GPIO_PINS[sdaIndex];
      const uint8_t scl = GPIO_PINS[sclIndex];
      if (sda == scl) continue;
      if (tryPair(sda, scl)) ++matches;
    }
  }

  if (matches == 0) {
    Serial.println("NO MPU6050 FOUND ON ANY EXPOSED GPIO PAIR.");
    Serial.println("Check 3V3/GND at the MPU6050 with a multimeter.");
  } else {
    Serial.println("Use the FOUND SDA/SCL pair in the VieGrand BLE firmware.");
  }
  Serial.println("Scan finished. Press RST to scan again.");
}

void loop() {
  delay(1000);
}
