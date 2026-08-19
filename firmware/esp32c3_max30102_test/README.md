# ESP32-C3 + MAX30102 test

## Arduino IDE libraries

- `esp32 by Espressif Systems`
- `SparkFun MAX3010x Pulse and Proximity Sensor Library`

`Wire.h` and the ESP32 BLE libraries are included with the board package.

## Wiring

```text
MAX30102 VCC -> ESP32-C3 3V3
MAX30102 GND -> ESP32-C3 GND
MAX30102 SDA -> ESP32-C3 GPIO8
MAX30102 SCL -> ESP32-C3 GPIO9
```

Open `esp32c3_max30102_test.ino`, select `ESP32C3 Dev Module`, upload it, and
open Serial Monitor at `115200` baud. Place one finger gently on the sensor and
keep it still for several seconds.

If the sensor is not found, check the pin labels on the exact ESP32-C3 board
and change `I2C_SDA_PIN`/`I2C_SCL_PIN` in the sketch before uploading again.
