# VieGrand Edge Guardian — Arduino UNO Q

This program must run in the UNO Q **Linux host terminal**, not inside the
Arduino App Lab Python container. App Lab containers do not receive access to
the host Bluetooth D-Bus socket. The host Bluetooth adapter has already found
the wearable at `D4:05:92:E6:AE:86`.

Create a host Python virtual environment and install the supplied
`requirements.txt`; its `main.py` then connects to the wearable directly.

The UNO Q program receives two BLE notifications from `VieGrand-Wearable`:

- Vitals: 16 byte packet with BPM and raw MAX30102 Red/IR values.
- Motion: 20 byte packet with MPU6050 motion.

Only the local dashboard sees raw Red/IR values. The POST to the VPS contains
the filtered BPM, quality, motion score, activity, and aggregate accepted/rejected
sample counts.

Set these on the UNO Q runtime, not in this repository:

- `VIEGRAND_EDGE_INGEST_TOKEN`
- `VIEGRAND_EDGE_URL` (defaults to `https://data.viegrand.site`)
- `VIEGRAND_DEVICE_ID` (defaults to `elder-demo-01`)
- `VIEGRAND_BLE_ADDRESS` (defaults to the discovered wearable address above)
