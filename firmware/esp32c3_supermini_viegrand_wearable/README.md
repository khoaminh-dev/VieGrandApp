# ESP32-C3 Super Mini VieGrand wearable

This is the canonical wearable firmware for the current board. It reads an MPU6050 and MAX30102, prints full state to Serial Monitor, and sends BLE notifications for the mobile app.

## Arduino IDE setup

```text
Board: ESP32C3 Dev Module
Tools > USB CDC On Boot: Enabled
Serial Monitor: 115200 baud
```

No external sensor libraries are required.

## Confirmed wiring

```text
ESP32-C3 Super Mini 3V3  -> MPU6050 VCC, MAX30102 VCC
ESP32-C3 Super Mini GND  -> MPU6050 GND, MAX30102 GND
ESP32-C3 Super Mini GPIO7 -> MPU6050 SDA, MAX30102 SDA
ESP32-C3 Super Mini GPIO6 -> MPU6050 SCL, MAX30102 SCL
```

## Runtime state on Serial Monitor

The firmware reports once per second:

```text
BLE=advertising|connected/sending
MPU=ready|missing
MAX=ready|missing
HR=waiting-finger|acquiring|measuring
BPM, average BPM, IR and red raw optical values
accelerometer XYZ (g), gyro XYZ (degrees/second), acceleration magnitude,
motion state and MPU6050 die temperature
```

`HR=measuring` appears after a finger is held steadily over the MAX30102 long enough to detect valid beats. This is a prototype signal, not a medical measurement.

## Bluetooth Low Energy

Device name: `VieGrand-Wearable`

```text
Service: d45a4af1-2760-4e80-a5e1-b03ddb40ce01
Vitals:  d45a4af1-2760-4e80-a5e1-b03ddb40ce02 (read + notify)
Motion:  d45a4af1-2760-4e80-a5e1-b03ddb40ce03 (read + notify)
```

Once the app connects and subscribes to both characteristics, the board sends both packets every 250 ms.

### Vitals packet (16 bytes, little-endian)

```text
0      u8   magic = 0x56
1      u8   protocol version = 1
2      u8   flags: bit0 MAX ready; bit1 finger; bit2 BPM valid; bit3 MPU ready;
                 bit4 motion detected; bit5 BLE connected
3      u8   sequence
4..5   i16  BPM x 10
6..7   i16  average BPM x 10
8..11  u32  raw infrared value
12..15 u32  raw red value
```

### Motion packet (20 bytes, little-endian)

```text
0      u8   magic = 0x56
1      u8   protocol version = 1
2      u8   flags: bit0 MPU ready; bit1 motion detected
3      u8   sequence (same as Vitals)
4..5   i16  acceleration X in milli-g
6..7   i16  acceleration Y in milli-g
8..9   i16  acceleration Z in milli-g
10..11 i16  gyro X in 0.1 degree/second
12..13 i16  gyro Y in 0.1 degree/second
14..15 i16  gyro Z in 0.1 degree/second
16..17 i16  MPU temperature in 0.01 C
18..19 i16  acceleration magnitude in milli-g
```
