# XIAO ESP32-C3 + MPU6050 only

This sketch intentionally tests only the MPU6050 before MAX30102 is added.

## Required libraries

- [Adafruit MPU6050](https://github.com/adafruit/Adafruit_MPU6050)
- [Adafruit Unified Sensor](https://github.com/adafruit/Adafruit_Sensor)
- [Adafruit BusIO](https://github.com/adafruit/Adafruit_BusIO)

## Wiring

```text
MPU6050 VCC -> XIAO 3V3
MPU6050 GND -> XIAO GND
MPU6050 SDA -> XIAO D4 / SDA
MPU6050 SCL -> XIAO D5 / SCL
```
