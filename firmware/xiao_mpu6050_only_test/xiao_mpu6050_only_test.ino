/*
  XIAO ESP32-C3 + MPU6050
  Bản test không dùng thư viện MPU6050 bên ngoài.

  XIAO ESP32-C3:
    SDA = D4 = GPIO6
    SCL = D5 = GPIO7

  MPU6050:
    VCC -> 3V3
    GND -> GND
    SDA -> D4
    SCL -> D5
    AD0 để hở/nối GND -> địa chỉ 0x68
    AD0 nối 3V3 -> địa chỉ 0x69
*/

#include <Wire.h>

constexpr uint8_t SDA_PIN = 6;  // XIAO D4 / GPIO6
constexpr uint8_t SCL_PIN = 7;  // XIAO D5 / GPIO7

constexpr uint8_t MPU_ADDR_68 = 0x68;
constexpr uint8_t MPU_ADDR_69 = 0x69;

constexpr uint8_t REG_SMPLRT_DIV   = 0x19;
constexpr uint8_t REG_CONFIG       = 0x1A;
constexpr uint8_t REG_GYRO_CONFIG  = 0x1B;
constexpr uint8_t REG_ACCEL_CONFIG = 0x1C;
constexpr uint8_t REG_PWR_MGMT_1   = 0x6B;
constexpr uint8_t REG_WHO_AM_I     = 0x75;
constexpr uint8_t REG_ACCEL_XOUT_H = 0x3B;

uint8_t mpuAddress = MPU_ADDR_68;

bool writeRegister(uint8_t reg, uint8_t value) {
  Wire.beginTransmission(mpuAddress);
  Wire.write(reg);
  Wire.write(value);
  return Wire.endTransmission() == 0;
}

bool readRegisters(uint8_t reg, uint8_t* buffer, size_t length) {
  Wire.beginTransmission(mpuAddress);
  Wire.write(reg);
  if (Wire.endTransmission(false) != 0) {
    return false;
  }

  const uint8_t received = Wire.requestFrom(mpuAddress, static_cast<uint8_t>(length));
  if (received != length) {
    return false;
  }

  for (size_t i = 0; i < length; ++i) {
    if (!Wire.available()) {
      return false;
    }
    buffer[i] = Wire.read();
  }
  return true;
}

bool deviceResponds(uint8_t address) {
  Wire.beginTransmission(address);
  return Wire.endTransmission() == 0;
}

bool initializeMpu() {
  if (deviceResponds(MPU_ADDR_68)) {
    mpuAddress = MPU_ADDR_68;
  } else if (deviceResponds(MPU_ADDR_69)) {
    mpuAddress = MPU_ADDR_69;
  } else {
    return false;
  }

  uint8_t whoAmI = 0;
  if (!readRegisters(REG_WHO_AM_I, &whoAmI, 1)) {
    return false;
  }

  // MPU6050 thường trả về 0x68; một số module clone có thể trả giá trị khác.
  Serial.print("I2C address: 0x");
  Serial.println(mpuAddress, HEX);
  Serial.print("WHO_AM_I: 0x");
  Serial.println(whoAmI, HEX);

  // Wake up, sample 100 Hz, DLPF 21 Hz, accelerometer +/-2g, gyro +/-250 dps.
  if (!writeRegister(REG_PWR_MGMT_1, 0x00)) return false;
  delay(100);
  if (!writeRegister(REG_SMPLRT_DIV, 9)) return false;
  if (!writeRegister(REG_CONFIG, 0x04)) return false;
  if (!writeRegister(REG_GYRO_CONFIG, 0x00)) return false;
  if (!writeRegister(REG_ACCEL_CONFIG, 0x00)) return false;

  return true;
}

void setup() {
  Serial.begin(115200);
  delay(500);

  Serial.println();
  Serial.println("=== XIAO ESP32-C3 + MPU6050 ===");
  Serial.println("SDA=D4/GPIO6, SCL=D5/GPIO7");

  Wire.begin(SDA_PIN, SCL_PIN, 400000);
  delay(100);

  if (!initializeMpu()) {
    Serial.println("MPU6050 NOT FOUND");
    Serial.println("Kiem tra VCC=3V3, GND, SDA=D4, SCL=D5.");
    Serial.println("Neu AD0 len 3V3 thi dia chi la 0x69.");
    while (true) {
      delay(1000);
    }
  }

  Serial.println("MPU6050 READY");
  Serial.println("AX(g),AY(g),AZ(g) | GX(dps),GY(dps),GZ(dps) | TEMP(C)");
}

void loop() {
  uint8_t data[14] = {};
  if (!readRegisters(REG_ACCEL_XOUT_H, data, sizeof(data))) {
    Serial.println("Read error - kiem tra day I2C/nguon.");
    delay(500);
    return;
  }

  const int16_t axRaw = static_cast<int16_t>((data[0] << 8) | data[1]);
  const int16_t ayRaw = static_cast<int16_t>((data[2] << 8) | data[3]);
  const int16_t azRaw = static_cast<int16_t>((data[4] << 8) | data[5]);
  const int16_t tempRaw = static_cast<int16_t>((data[6] << 8) | data[7]);
  const int16_t gxRaw = static_cast<int16_t>((data[8] << 8) | data[9]);
  const int16_t gyRaw = static_cast<int16_t>((data[10] << 8) | data[11]);
  const int16_t gzRaw = static_cast<int16_t>((data[12] << 8) | data[13]);

  const float ax = axRaw / 16384.0f;
  const float ay = ayRaw / 16384.0f;
  const float az = azRaw / 16384.0f;
  const float gx = gxRaw / 131.0f;
  const float gy = gyRaw / 131.0f;
  const float gz = gzRaw / 131.0f;
  const float temperature = (tempRaw / 340.0f) + 36.53f;

  Serial.print(ax, 3);
  Serial.print(",");
  Serial.print(ay, 3);
  Serial.print(",");
  Serial.print(az, 3);
  Serial.print(" | ");
  Serial.print(gx, 2);
  Serial.print(",");
  Serial.print(gy, 2);
  Serial.print(",");
  Serial.print(gz, 2);
  Serial.print(" | ");
  Serial.print(temperature, 2);
  Serial.println();

  delay(500);
}
