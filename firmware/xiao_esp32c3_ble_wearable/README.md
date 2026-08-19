# VieGrand wearable BLE firmware

Firmware for **ESP32-C3 Mini or Seeed XIAO ESP32-C3**, **MAX30102**, and **MPU6050**. It advertises as `VieGrand-Wearable` and exposes one BLE service with two notification characteristics.

## Required Arduino setup

- ESP32-C3 Mini: select `ESP32C3 Dev Module`
- Seeed XIAO ESP32-C3: select `XIAO_ESP32C3`

No sensor library is required. The sketch talks to both MAX30102 and MPU6050 through the built-in `Wire` I2C library, preventing the existing `DevLab_MAX30102` / SparkFun library conflict.

## Wiring

Both sensors use the same I2C bus.

```text
ESP32-C3 3V3      -> MPU6050 VCC, MAX30102 VCC
ESP32-C3 GND      -> MPU6050 GND, MAX30102 GND
ESP32-C3 GPIO7    -> MPU6050 SDA, MAX30102 SDA
ESP32-C3 GPIO6    -> MPU6050 SCL, MAX30102 SCL
```

Do not power either sensor from 5V when it is connected directly to the XIAO I2C bus.

## BLE contract for the app

Device name: `VieGrand-Wearable`

```text
Service: d45a4af1-2760-4e80-a5e1-b03ddb40ce01
Vitals:  d45a4af1-2760-4e80-a5e1-b03ddb40ce02  (notify, read)
Motion:  d45a4af1-2760-4e80-a5e1-b03ddb40ce03  (notify, read)
```

All packet fields are **little-endian**. The firmware emits one Vitals and one Motion notification every 250 ms while a phone is connected and has enabled notifications.

### Vitals packet: 16 bytes

```text
0      u8   magic = 0x56
1      u8   protocol version = 1
2      u8   flags: bit0 MAX30102 ready; bit1 finger present; bit2 BPM valid; bit3 MPU6050 ready
3      u8   sequence
4..5   i16  BPM × 10
6..7   i16  moving-average BPM × 10
8..11  u32  MAX30102 infrared raw value
12..15 u32  MAX30102 red raw value
```

### Motion packet: 20 bytes

```text
0      u8   magic = 0x56
1      u8   protocol version = 1
2      u8   flags: bit0 MPU6050 ready
3      u8   sequence (matches Vitals packet)
4..5   i16  acceleration X in milli-g
6..7   i16  acceleration Y in milli-g
8..9   i16  acceleration Z in milli-g
10..11 i16  gyro X in 0.1 degree/second
12..13 i16  gyro Y in 0.1 degree/second
14..15 i16  gyro Z in 0.1 degree/second
16..17 i16  MPU temperature in 0.01 °C
18..19 i16  acceleration magnitude in milli-g
```

The packets are intentionally at most 20 bytes, so they work even before an Android client negotiates a larger BLE MTU.
