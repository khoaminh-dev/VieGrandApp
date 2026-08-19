# XIAO ESP32-C3 + MPU6050 + MAX30102 test

## Arduino IDE board

Select the Seeed board package and choose:

```text
XIAO_ESP32C3
```

If this board is not listed, install the ESP32 board package from Espressif
and choose `XIAO_ESP32C3` after adding the Seeed board package URL.

## Libraries

- `Adafruit MPU6050`
- `Adafruit Unified Sensor`
- `Adafruit BusIO`
- `SparkFun MAX3010x Pulse and Proximity Sensor Library`

## Wiring

Both sensors share the I2C bus:

```text
MPU6050 VCC   -> 3V3
MPU6050 GND   -> GND
MPU6050 SDA   -> D4 / SDA
MPU6050 SCL   -> D5 / SCL

MAX30102 VCC  -> 3V3
MAX30102 GND  -> GND
MAX30102 SDA  -> D4 / SDA
MAX30102 SCL  -> D5 / SCL
```

The sketch does not use either sensor's `INT` pin yet.

Open Serial Monitor at `115200` baud. The sketch continues with whichever
sensor is detected, so it can help isolate a wiring problem.
