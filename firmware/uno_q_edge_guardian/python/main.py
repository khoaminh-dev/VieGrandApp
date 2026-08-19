"""VieGrand Edge Guardian for Arduino UNO Q.

ESP32-C3 -> BLE -> UNO Q (this program) -> filtered telemetry -> data.viegrand.site

Raw MAX30102 values stay in RAM and are exposed only on UNO Q's local dashboard.
They are never written to disk or included in the VPS request.
"""

import asyncio
import json
import os
import socket
import secrets
import statistics
import struct
import threading
import time
import urllib.error
import urllib.request
from collections import deque
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from bleak import BleakClient, BleakScanner


# Must match the ESP32-C3 firmware exactly.
DEVICE_NAME = "VieGrand-Wearable"
# The UNO Q already discovered this physical wearable. An address pin avoids an
# unnecessary discovery scan on every reconnect. Override it via environment
# variable if this firmware is installed on another wearable.
BLE_DEVICE_ADDRESS = os.getenv("VIEGRAND_BLE_ADDRESS", "D4:05:92:E6:AE:86")
SERVICE_UUID = "d45a4af1-2760-4e80-a5e1-b03ddb40ce01"
VITALS_UUID = "d45a4af1-2760-4e80-a5e1-b03ddb40ce02"
MOTION_UUID = "d45a4af1-2760-4e80-a5e1-b03ddb40ce03"
WAVEFORM_UUID = "d45a4af1-2760-4e80-a5e1-b03ddb40ce04"

# Non-secret settings can stay here. The ingest token must be injected as an
# environment variable on UNO Q, never pasted into this project or Git.
EDGE_URL = os.getenv("VIEGRAND_EDGE_URL", "https://data.viegrand.site").rstrip("/")
DEVICE_ID = os.getenv("VIEGRAND_DEVICE_ID", "elder-demo-01")
EDGE_TOKEN = os.getenv("VIEGRAND_EDGE_INGEST_TOKEN", "")
UPLOAD_INTERVAL_SECONDS = 5
WAVEFORM_RELAY_INTERVAL_SECONDS = 0.5
CONNECTION_CONTROL_INTERVAL_SECONDS = 2
LOCAL_DASHBOARD_PORT = 8765
BLE_PACKET_TIMEOUT_SECONDS = 12
FALL_IMPACT_THRESHOLD_G = 2.8
FALL_DELTA_THRESHOLD_G = 2.2
FALL_SETTLE_SECONDS = 3.5
FALL_ALERT_HOLD_SECONDS = 90
MIN_CLEAN_HEART_RATE = 45.0
MAX_CLEAN_HEART_RATE = 155.0
HEART_RATE_JUMP_LIMIT = 18.0
PENDING_QUEUE_LIMIT = 17_280  # One day at one clean summary every five seconds.
STATE_DIR = Path(os.getenv("VIEGRAND_STATE_DIR", str(Path.home() / ".local" / "state" / "viegrand-edge-guardian")))
PENDING_QUEUE_FILE = STATE_DIR / "pending-clean-telemetry.json"
TOKEN_FILE = STATE_DIR / "ingest-token.json"
CLAIM_FILE = STATE_DIR / "pairing-claim.json"
PENDING_FLUSH_BATCH_SIZE = 8


def load_saved_token():
    try:
        value = json.loads(TOKEN_FILE.read_text(encoding="utf-8")).get("ingestToken", "")
        return value if isinstance(value, str) and len(value) >= 24 else ""
    except (OSError, json.JSONDecodeError):
        return ""


def save_ingest_token(token):
    STATE_DIR.mkdir(parents=True, exist_ok=True)
    temporary = TOKEN_FILE.with_suffix(".tmp")
    temporary.write_text(json.dumps({"ingestToken": token}), encoding="utf-8")
    temporary.chmod(0o600)
    temporary.replace(TOKEN_FILE)


if not EDGE_TOKEN:
    EDGE_TOKEN = load_saved_token()


class EdgeState:
    def __init__(self):
        self.lock = threading.RLock()
        self.raw = {
            "ir": 0,
            "red": 0,
            "bpm": 0.0,
            "averageBpm": 0.0,
            "fingerPresent": False,
            "bpmValid": False,
            "sequence": 0,
            "receivedAt": "",
        }
        self.motion = {"x": 0.0, "y": 0.0, "z": 1.0, "magnitude": 1.0, "moving": False}
        self.filtered_acceleration = {"x": 0.0, "y": 0.0, "z": 1.0}
        self.connection_mode = "edge"
        self.previous_acceleration = None
        self.fall_candidate = None
        self.fall_alert_until = 0.0
        self.fall_detected_at = ""
        self.accepted = 0
        self.rejected = 0
        self.bpm_window = deque(maxlen=9)
        self.ema_bpm = None
        self.clean = None
        # These traces never leave UNO Q. They make the privacy boundary
        # visible: raw PPG versus the locally de-noised signal.
        self.raw_wave = deque(maxlen=120)
        self.filtered_wave = deque(maxlen=120)
        self.optical_window = deque(maxlen=5)
        self.optical_ema = None
        self.last_wave_monotonic = 0.0
        self.last_packet_monotonic = 0.0

    def _record_optical_wave(self, infrared):
        """Keep raw and de-noised PPG samples in UNO Q memory only."""
        self.optical_window.append(float(infrared))
        median_optical = statistics.median(self.optical_window)
        self.optical_ema = median_optical if self.optical_ema is None else (
            self.optical_ema * 0.72 + median_optical * 0.28
        )
        self.raw_wave.append(int(infrared))
        self.filtered_wave.append(round(self.optical_ema, 1))

    def update_vitals(self, packet):
        # ESP packet (16 bytes): magic, version, flags, sequence,
        # bpm_x10, avg_x10, raw_ir, raw_red. Raw optical values never leave state.
        if len(packet) != 16:
            return
        magic, version, flags, sequence, bpm_x10, avg_x10, ir, red = struct.unpack("<BBBBhhII", packet)
        if magic != 0x56 or version != 1:
            return

        finger_present = bool(flags & (1 << 1))
        bpm_valid = bool(flags & (1 << 2))
        bpm = bpm_x10 / 10.0
        average_bpm = avg_x10 / 10.0
        now = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())

        with self.lock:
            self.last_packet_monotonic = time.monotonic()
            self.raw = {
                "ir": int(ir),
                "red": int(red),
                "bpm": bpm,
                "averageBpm": average_bpm,
                "fingerPresent": finger_present,
                "bpmValid": bpm_valid,
                "sequence": int(sequence),
                "receivedAt": now,
            }
            # Old ESP firmware only sends optical values with the Vitals
            # packet. Keep a low-rate fallback until the waveform stream is
            # available, then use the higher-rate stream below.
            if time.monotonic() - self.last_wave_monotonic > 0.8:
                self._record_optical_wave(ir)

            # Edge filter: no finger, missing measurement, implausible BPM and
            # large deviations from the short median window are rejected locally.
            candidate = average_bpm if bpm_valid else 0.0
            if not finger_present or not bpm_valid or not MIN_CLEAN_HEART_RATE <= candidate <= MAX_CLEAN_HEART_RATE:
                self.rejected += 1
                return

            if len(self.bpm_window) >= 3:
                median = statistics.median(self.bpm_window)
                if abs(candidate - median) > HEART_RATE_JUMP_LIMIT:
                    self.rejected += 1
                    return

            self.bpm_window.append(candidate)
            median = statistics.median(self.bpm_window)
            self.ema_bpm = median if self.ema_bpm is None else self.ema_bpm * 0.70 + median * 0.30
            self.accepted += 1

    def update_waveform(self, packet):
        # High-rate PPG packet: magic, version, sequence, flags, IR uint32.
        if len(packet) != 8:
            return
        magic, version, _sequence, _flags, infrared = struct.unpack("<BBBBI", packet)
        if magic != 0x56 or version != 1:
            return
        with self.lock:
            self.last_packet_monotonic = time.monotonic()
            self.last_wave_monotonic = time.monotonic()
            self._record_optical_wave(infrared)

    def update_motion(self, packet):
        # ESP packet (20 bytes): magic, version, flags, sequence, then 8 int16s.
        if len(packet) != 20:
            return
        magic, version, flags, _sequence, ax, ay, az, _gx, _gy, _gz, _temp, magnitude = struct.unpack("<BBBB8h", packet)
        if magic != 0x56 or version != 1:
            return
        with self.lock:
            self.last_packet_monotonic = time.monotonic()
            acceleration = {"x": ax / 1000.0, "y": ay / 1000.0, "z": az / 1000.0}
            # Smooth each axis on UNO Q before it leaves the home. This keeps
            # the app readable while preserving real movement direction.
            self.filtered_acceleration = {
                axis: round(self.filtered_acceleration[axis] * 0.72 + acceleration[axis] * 0.28, 3)
                for axis in ("x", "y", "z")
            }
            self.motion = {
                **acceleration,
                "magnitude": magnitude / 1000.0,
                "moving": bool(flags & (1 << 1)),
            }
            self._detect_fall(acceleration, self.motion["magnitude"], self.motion["moving"])

    def _detect_fall(self, acceleration, magnitude, moving):
        """Detect high impact followed by inactivity on UNO Q.

        It intentionally requires both phases. A sudden arm movement or the
        device being placed on a table should not create an emergency event.
        """
        now = time.monotonic()
        if now >= self.fall_alert_until:
            self.fall_detected_at = ""
        delta = 0.0
        if self.previous_acceleration:
            delta = sum((acceleration[axis] - self.previous_acceleration[axis]) ** 2 for axis in ("x", "y", "z")) ** 0.5
        self.previous_acceleration = dict(acceleration)

        if now < self.fall_alert_until:
            return
        if self.fall_candidate is None and (magnitude >= FALL_IMPACT_THRESHOLD_G or delta >= FALL_DELTA_THRESHOLD_G):
            self.fall_candidate = {"at": now, "peak": magnitude, "delta": delta}
            print(f"Sudden motion candidate: impact={magnitude:.2f}g delta={delta:.2f}g", flush=True)
            return
        if self.fall_candidate is None:
            return
        if now - self.fall_candidate["at"] > 9.0:
            self.fall_candidate = None
            return
        settled = not moving and abs(magnitude - 1.0) <= 0.35
        if now - self.fall_candidate["at"] >= FALL_SETTLE_SECONDS and settled:
            self.fall_alert_until = now + FALL_ALERT_HOLD_SECONDS
            self.fall_detected_at = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
            self.fall_candidate = None
            print("FALL ALERT: impact followed by inactivity.", flush=True)

    def fall_alert_active(self):
        return time.monotonic() < self.fall_alert_until

    def activity(self):
        if self.fall_alert_active():
            return "fall_alert"
        if self.motion["moving"] and self.motion["magnitude"] > 1.8:
            return "active"
        return "walking" if self.motion["moving"] else "resting"

    def set_connection_mode(self, mode):
        with self.lock:
            self.connection_mode = "phone" if mode == "phone" else "edge"

    def get_connection_mode(self):
        with self.lock:
            return self.connection_mode

    def raw_snapshot(self):
        with self.lock:
            # This is for the local UNO Q dashboard only. Do not upload it.
            return {
                **self.raw,
                "sampleCount": self.accepted + self.rejected,
                "rejectedCount": self.rejected,
                "wave": list(self.raw_wave),
            }

    def filtered_snapshot(self):
        with self.lock:
            # This is calculated entirely on UNO Q. The VPS never receives
            # this waveform, only the clean aggregate payload below.
            return {
                "heartRate": self.ema_bpm,
                "quality": None if self.ema_bpm is None else max(
                    55, min(100, round((1.0 - self.rejected / max(self.accepted + self.rejected, 1)) * 100))
                ),
                "motion": round(abs(self.motion["magnitude"] - 1.0), 3),
                "acceleration": dict(self.filtered_acceleration),
                "activity": self.activity(),
                "fingerPresent": self.raw["fingerPresent"],
                "bpmValid": self.raw["bpmValid"],
                "wave": list(self.filtered_wave),
            }

    def packet_age_seconds(self):
        with self.lock:
            return float("inf") if self.last_packet_monotonic == 0 else time.monotonic() - self.last_packet_monotonic

    def begin_ble_connection(self):
        with self.lock:
            self.last_packet_monotonic = time.monotonic()

    def build_clean_payload(self):
        with self.lock:
            if self.ema_bpm is None or not self.raw["bpmValid"]:
                return None
            total = max(self.accepted + self.rejected, 1)
            rejection_rate = self.rejected / total
            quality = max(55, min(100, round((1.0 - rejection_rate) * 100)))
            magnitude = self.motion["magnitude"]
            activity = self.activity()
            return {
                "deviceId": DEVICE_ID,
                "heartRate": round(self.ema_bpm, 1),
                "quality": quality,
                "motion": round(abs(magnitude - 1.0), 3),
                "acceleration": dict(self.filtered_acceleration),
                "activity": activity,
                "sampleCount": total,
                "rejectedCount": self.rejected,
                "measuredAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
                **({"fallDetectedAt": self.fall_detected_at} if activity == "fall_alert" and self.fall_detected_at else {}),
            }

    def publish_clean(self, payload):
        with self.lock:
            self.clean = {**payload, "receivedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())}
            # Counters describe the current upload window, then restart.
            self.accepted = 0
            self.rejected = 0

    def clean_snapshot(self):
        with self.lock:
            return self.clean

    def build_live_waveform_payload(self):
        """Build a presentation-only relay packet from memory.

        Raw PPG remains in RAM on UNO Q. The caller sends this packet to the
        VPS live relay, which keeps it in RAM for connected viewers only and
        never writes it to disk or telemetry history.
        """
        with self.lock:
            if len(self.raw_wave) < 2 or len(self.filtered_wave) < 2:
                return None
            filtered = self.filtered_snapshot()
            return {
                "deviceId": DEVICE_ID,
                "raw": {
                    "wave": list(self.raw_wave),
                    "bpm": self.raw["averageBpm"],
                    "fingerPresent": self.raw["fingerPresent"],
                    "bpmValid": self.raw["bpmValid"],
                    "sampleCount": self.accepted + self.rejected,
                    "rejectedCount": self.rejected,
                },
                "filtered": {
                    "wave": list(self.filtered_wave),
                    "heartRate": filtered["heartRate"] or 0.0,
                    "quality": filtered["quality"] or 0,
                    "motion": filtered["motion"],
                    "activity": filtered["activity"],
                    "fingerPresent": filtered["fingerPresent"],
                    "bpmValid": filtered["bpmValid"],
                },
            }


STATE = EdgeState()
queue_lock = threading.Lock()


def read_pending_queue():
    with queue_lock:
        try:
            data = json.loads(PENDING_QUEUE_FILE.read_text(encoding="utf-8"))
            return data if isinstance(data, list) else []
        except (OSError, json.JSONDecodeError):
            return []


def write_pending_queue(items):
    with queue_lock:
        STATE_DIR.mkdir(parents=True, exist_ok=True)
        temporary = PENDING_QUEUE_FILE.with_suffix(".tmp")
        temporary.write_text(json.dumps(items[-PENDING_QUEUE_LIMIT:]), encoding="utf-8")
        temporary.replace(PENDING_QUEUE_FILE)


def queue_clean_payload(payload):
    items = read_pending_queue()
    items.append(payload)
    write_pending_queue(items)
    return min(len(items), PENDING_QUEUE_LIMIT)


def flush_pending_queue(limit=PENDING_FLUSH_BATCH_SIZE):
    """Retry a bounded batch of old clean summaries after 4G returns."""
    if not EDGE_TOKEN:
        return 0
    items = read_pending_queue()
    sent = 0
    while items and sent < limit:
        if not post_filtered_telemetry(items[0]):
            break
        items.pop(0)
        sent += 1
    if sent:
        write_pending_queue(items)
    return sent


def post_filtered_telemetry(payload):
    """Send only cleaned fields to VPS. No raw IR/Red/acceleration axes are in payload."""
    if not EDGE_TOKEN:
        print("VPS upload disabled: VIEGRAND_EDGE_INGEST_TOKEN has not been configured.", flush=True)
        return False
    body = json.dumps(payload).encode("utf-8")
    request = urllib.request.Request(
        f"{EDGE_URL}/v1/telemetry/ingest",
        data=body,
        headers={
            "Content-Type": "application/json",
            "Authorization": f"Bearer {EDGE_TOKEN}",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=12) as response:
            if response.status not in (200, 201, 202):
                raise RuntimeError(f"VPS returned HTTP {response.status}")
        return True
    except (urllib.error.URLError, TimeoutError, RuntimeError) as error:
        print(f"VPS upload failed: {error}", flush=True)
        return False


def post_live_waveform(payload):
    """Relay raw + edge-filtered wave in memory only for the live web view."""
    if not EDGE_TOKEN:
        return False
    body = json.dumps(payload, separators=(",", ":")).encode("utf-8")
    request = urllib.request.Request(
        f"{EDGE_URL}/v1/telemetry/live-waveform",
        data=body,
        headers={
            "Content-Type": "application/json",
            "Authorization": f"Bearer {EDGE_TOKEN}",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=6) as response:
            return response.status in (200, 201, 202)
    except (urllib.error.URLError, TimeoutError):
        return False


def fetch_connection_mode():
    """Read the owner's short-lived connection request from the VPS."""
    if not EDGE_TOKEN:
        return "edge"
    request = urllib.request.Request(
        f"{EDGE_URL}/v1/edge/devices/{DEVICE_ID}/connection-mode",
        headers={"Authorization": f"Bearer {EDGE_TOKEN}"},
        method="GET",
    )
    with urllib.request.urlopen(request, timeout=6) as response:
        body = json.loads(response.read().decode("utf-8"))
    return "phone" if body.get("mode") == "phone" else "edge"


def post_edge_json(path, payload):
    body = json.dumps(payload).encode("utf-8")
    request = urllib.request.Request(
        f"{EDGE_URL}{path}",
        data=body,
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(request, timeout=12) as response:
        return json.loads(response.read().decode("utf-8"))


def load_or_create_claim():
    try:
        claim = json.loads(CLAIM_FILE.read_text(encoding="utf-8"))
        if isinstance(claim.get("claimId"), str) and isinstance(claim.get("secret"), str):
            return claim
    except (OSError, json.JSONDecodeError):
        pass
    STATE_DIR.mkdir(parents=True, exist_ok=True)
    claim = {"claimId": secrets.token_urlsafe(18), "secret": secrets.token_urlsafe(24), "code": ""}
    temporary = CLAIM_FILE.with_suffix(".tmp")
    temporary.write_text(json.dumps(claim), encoding="utf-8")
    temporary.chmod(0o600)
    temporary.replace(CLAIM_FILE)
    return claim


def request_claim_code(claim):
    response = post_edge_json("/v1/devices/claim/request", {"deviceId": DEVICE_ID, "claimId": claim["claimId"], "secret": claim["secret"]})
    claim["code"] = str(response["code"])
    CLAIM_FILE.write_text(json.dumps(claim), encoding="utf-8")
    CLAIM_FILE.chmod(0o600)
    return claim["code"]


def poll_claim(claim):
    return post_edge_json("/v1/devices/claim/poll", {"claimId": claim["claimId"], "secret": claim["secret"]})


LOCAL_PAGE = """<!doctype html>
<html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>VieGrand Edge Guardian</title><style>
:root{--ink:#16324a;--muted:#698095;--raw:#ef6b62;--clean:#1769e0;--paper:#f1f6f9}
*{box-sizing:border-box}body{margin:0;background:var(--paper);color:var(--ink);font-family:system-ui,-apple-system,sans-serif}
main{max-width:1180px;margin:auto;padding:30px 20px}.eyebrow,.tag{font-size:12px;font-weight:800;letter-spacing:.04em}.eyebrow{color:#52708a}.sub{color:var(--muted);margin:7px 0 0}
h1{font-size:clamp(28px,5vw,42px);margin:5px 0}.grid{display:grid;grid-template-columns:1fr 1fr;gap:18px;margin-top:25px}
.card{background:#fff;border-radius:22px;padding:21px;box-shadow:0 10px 26px #18324a1a;overflow:hidden}.raw{border-top:6px solid var(--raw)}.clean{border-top:6px solid var(--clean)}
.raw .tag{color:#c94b43}.clean .tag{color:var(--clean)}h2{font-size:22px;margin:9px 0 14px}.wave{display:block;width:100%;height:205px;border-radius:14px;background:#f7fafc;border:1px solid #dce7ef}
.wave-caption{color:var(--muted);font-size:12px;margin:9px 0 14px}.number{font-size:42px;line-height:1;font-weight:850;margin:10px 0 2px}.unit{font-size:13px;color:var(--muted)}
dl{display:grid;grid-template-columns:1fr 1fr;gap:14px;margin:18px 0 0}dt{color:var(--muted);font-size:12px}dd{margin:3px 0;font-weight:800}
.pill{display:inline-flex;align-items:center;gap:6px;border-radius:999px;padding:6px 9px;font-size:12px;font-weight:750}.raw .pill{background:#fff0ef;color:#bc4741}.clean .pill{background:#eaf3ff;color:#1769e0}
footer{text-align:center;color:var(--muted);margin:22px 0 4px;font-size:13px}@media(max-width:720px){main{padding:22px 14px}.grid{grid-template-columns:1fr}.wave{height:180px}}
</style></head><body><main>
<div class="eyebrow">VIEGRAND EDGE GUARDIAN · UNO Q LOCAL DASHBOARD</div><h1>Raw vs. filtered PPG</h1>
<p class="sub">UNO Q xử lý nhiễu tại chỗ. VPS chỉ nhận BPM, chất lượng và trạng thái đã sạch.</p><div class="grid">
<section class="card raw"><div class="tag">RAW · KHÔNG UPLOAD</div><h2>Tín hiệu quang từ ESP32</h2><canvas id="rawWave" class="wave"></canvas>
<p class="wave-caption"><span class="pill">PPG raw · nhiều dao động</span></p><div class="number" id="rawBpm">—</div><div class="unit">bpm trước edge filter</div>
<dl><div><dt>IR thô</dt><dd id="ir">—</dd></div><div><dt>Red thô</dt><dd id="red">—</dd></div><div><dt>Đã nhận</dt><dd id="samples">—</dd></div><div><dt>Bị loại</dt><dd id="rejected">—</dd></div></dl></section>
<section class="card clean"><div class="tag">FILTERED · GỬI VPS</div><h2>Tín hiệu sau lọc tại UNO Q</h2><canvas id="cleanWave" class="wave"></canvas>
<p class="wave-caption"><span class="pill">median 5 mẫu + EMA</span></p><div class="number" id="cleanBpm">—</div><div class="unit">bpm sau edge filter</div>
<dl><div><dt>Chất lượng</dt><dd id="quality">—</dd></div><div><dt>Hoạt động</dt><dd id="activity">—</dd></div><div><dt>Vận động</dt><dd id="motion">—</dd></div><div><dt>Trạng thái</dt><dd id="status">Đang chờ ngón tay</dd></div></dl></section>
</div><footer>Không gửi PPG raw, waveform, ảnh camera hoặc trục gia tốc thô lên cloud.</footer></main><script>
function text(id,value){document.getElementById(id).textContent=value}
function drawWave(id,values,color,fill){const c=document.getElementById(id),ctx=c.getContext('2d'),w=c.clientWidth,h=c.clientHeight,dpr=devicePixelRatio||1;c.width=w*dpr;c.height=h*dpr;ctx.scale(dpr,dpr);ctx.clearRect(0,0,w,h);ctx.strokeStyle='#dce7ef';ctx.lineWidth=1;for(let gy=35;gy<h;gy+=35){ctx.beginPath();ctx.moveTo(0,gy);ctx.lineTo(w,gy);ctx.stroke()}if(!values||values.length<2)return;const lo=Math.min(...values),hi=Math.max(...values),pad=Math.max((hi-lo)*.15,1),min=lo-pad,max=hi+pad,span=max-min,x=i=>i*w/(values.length-1),y=v=>h-12-(v-min)*(h-24)/span;ctx.beginPath();values.forEach((v,i)=>i?ctx.lineTo(x(i),y(v)):ctx.moveTo(x(i),y(v)));ctx.lineTo(w,h);ctx.lineTo(0,h);ctx.closePath();ctx.fillStyle=fill;ctx.fill();ctx.beginPath();values.forEach((v,i)=>i?ctx.lineTo(x(i),y(v)):ctx.moveTo(x(i),y(v)));ctx.strokeStyle=color;ctx.lineWidth=2.5;ctx.lineJoin='round';ctx.stroke()}
function stream(path,fn){const s=new EventSource(path);s.onmessage=e=>fn(JSON.parse(e.data));s.onerror=()=>text('status','Dang ket noi lai')}
stream('/events/raw',d=>{text('rawBpm',d.bpmValid?Math.round(d.averageBpm):'—');text('ir',d.ir);text('red',d.red);text('samples',d.sampleCount);text('rejected',d.rejectedCount);drawWave('rawWave',d.wave,'#ef6b62','#ef6b6224')});
stream('/events/filtered',d=>{text('cleanBpm',d.heartRate===null?'—':Math.round(d.heartRate));text('quality',d.quality===null?'—':d.quality+'%');text('activity',d.activity);text('motion',d.motion);text('status',!d.fingerPresent?'Dang cho ngon tay':(!d.bpmValid?'Dang doc nhip':'Da loc tai UNO Q'));drawWave('cleanWave',d.wave,'#1769e0','#1769e024')});
</script></body></html>"""


class DashboardHandler(BaseHTTPRequestHandler):
    def log_message(self, _format, *_args):
        return

    def do_GET(self):
        if self.path == "/":
            data = LOCAL_PAGE.encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)
            return
        if self.path in ("/events/raw", "/events/filtered"):
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream")
            self.send_header("Cache-Control", "no-cache")
            self.send_header("Connection", "keep-alive")
            self.end_headers()
            snapshot = STATE.raw_snapshot if self.path.endswith("raw") else STATE.filtered_snapshot
            try:
                while True:
                    # SSE messages must end in an actual blank line. A literal
                    # "\\n" is not a separator and leaves EventSource waiting.
                    self.wfile.write(f"data: {json.dumps(snapshot())}\n\n".encode("utf-8"))
                    self.wfile.flush()
                    time.sleep(0.5)
            except (BrokenPipeError, ConnectionResetError):
                return
            return
        self.send_error(404)


def local_ip():
    probe = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        probe.connect(("1.1.1.1", 80))
        return probe.getsockname()[0]
    except OSError:
        return "UNO-Q-IP"
    finally:
        probe.close()


def start_local_dashboard():
    server = ThreadingHTTPServer(("0.0.0.0", LOCAL_DASHBOARD_PORT), DashboardHandler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    print(f"Local Edge dashboard: http://{local_ip()}:{LOCAL_DASHBOARD_PORT}", flush=True)


async def find_wearable():
    if BLE_DEVICE_ADDRESS:
        print(f"Using configured wearable address: {BLE_DEVICE_ADDRESS}", flush=True)
        known_device = await BleakScanner.find_device_by_address(BLE_DEVICE_ADDRESS, timeout=12.0)
        if known_device is not None:
            return known_device
        # ESP32 boards normally keep their BLE MAC, but a different firmware
        # or a board replacement can make the saved address stale. Fall back
        # to the advertised name/service instead of staying offline forever.
        print("Configured address unavailable; scanning by VieGrand service...", flush=True)

    def match(device, advertisement):
        name = device.name or advertisement.local_name or ""
        return name == DEVICE_NAME or SERVICE_UUID.lower() in {item.lower() for item in (advertisement.service_uuids or [])}

    print(f"Scanning BLE for {DEVICE_NAME}...", flush=True)
    return await BleakScanner.find_device_by_filter(match, timeout=20.0)


async def upload_loop():
    while True:
        await asyncio.sleep(UPLOAD_INTERVAL_SECONDS)
        payload = STATE.build_clean_payload()
        # The local filtered view must work offline. Upload authorization is
        # independent from the edge calculation itself.
        if payload:
            STATE.publish_clean(payload)
            if EDGE_TOKEN:
                if await asyncio.to_thread(post_filtered_telemetry, payload):
                    print(f"VPS accepted filtered BPM={payload['heartRate']} quality={payload['quality']}%", flush=True)
                    # Live data reaches the family app first. Historical clean
                    # summaries follow below without delaying it.
                else:
                    queued = await asyncio.to_thread(queue_clean_payload, payload)
                    print(f"Clean telemetry queued locally ({queued} pending).", flush=True)
            else:
                queued = await asyncio.to_thread(queue_clean_payload, payload)
                print(f"Clean telemetry queued locally ({queued} pending).", flush=True)

        # The offline backlog must keep draining even while there is no finger
        # on MAX30102 and therefore no new valid BPM to publish.
        if EDGE_TOKEN:
            retried = await asyncio.to_thread(flush_pending_queue)
            if retried:
                print(f"VPS received {retried} queued clean summaries in background.", flush=True)


async def waveform_relay_loop():
    """Push a short in-memory raw/filtered view for the remote presentation."""
    relaying = False
    while True:
        await asyncio.sleep(WAVEFORM_RELAY_INTERVAL_SECONDS)
        payload = STATE.build_live_waveform_payload()
        if payload and EDGE_TOKEN:
            accepted = await asyncio.to_thread(post_live_waveform, payload)
            if accepted and not relaying:
                relaying = True
                print("VPS live waveform relay active (raw + filtered, memory only).", flush=True)
            elif not accepted and relaying:
                relaying = False
                print("VPS live waveform relay paused; retrying.", flush=True)


async def connection_control_loop():
    """Let the owner use the wearable from the phone without BLE contention.

    A phone command is a renewable lease on the VPS. If the phone or network
    disappears, that lease expires and the UNO Q safely returns to edge mode.
    """
    last_mode = None
    while True:
        try:
            mode = await asyncio.to_thread(fetch_connection_mode)
            STATE.set_connection_mode(mode)
            if mode != last_mode:
                print(f"Connection mode: {mode}", flush=True)
                last_mode = mode
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError, OSError) as error:
            # Keep the last safe mode during a brief 4G interruption. The
            # server-side lease itself expires, so a later poll self-recovers.
            print(f"Connection control retrying: {error}", flush=True)
        await asyncio.sleep(CONNECTION_CONTROL_INTERVAL_SECONDS)


async def enrollment_loop():
    """Pair through a one-time code; the server token is never pasted or committed."""
    global EDGE_TOKEN
    if EDGE_TOKEN:
        return
    claim = await asyncio.to_thread(load_or_create_claim)
    claim_requested_at = 0.0
    while not EDGE_TOKEN:
        try:
            # The server deliberately expires pairing attempts. Refresh before
            # expiry so the unit recovers after a temporary 4G/VPS outage.
            if not claim.get("code") or time.monotonic() - claim_requested_at >= 12 * 60:
                code = await asyncio.to_thread(request_claim_code, claim)
                claim_requested_at = time.monotonic()
                print(f"PAIRING CODE for {DEVICE_ID}: {code} (open VieGrand app to approve)", flush=True)
            result = await asyncio.to_thread(poll_claim, claim)
            if result.get("status") == "approved" and isinstance(result.get("ingestToken"), str):
                EDGE_TOKEN = result["ingestToken"]
                await asyncio.to_thread(save_ingest_token, EDGE_TOKEN)
                try:
                    CLAIM_FILE.unlink()
                except OSError:
                    pass
                print("UNO Q paired securely; clean VPS upload is enabled.", flush=True)
                return
        except (urllib.error.URLError, TimeoutError, KeyError, json.JSONDecodeError, OSError) as error:
            # A 404 means the server-side pairing request expired. The next
            # pass asks for a fresh short-lived code without exposing a token.
            if isinstance(error, urllib.error.HTTPError) and error.code == 404:
                claim["code"] = ""
                try:
                    CLAIM_FILE.write_text(json.dumps(claim), encoding="utf-8")
                    CLAIM_FILE.chmod(0o600)
                except OSError:
                    pass
            print(f"Pairing waiting for 4G/VPS: {error}", flush=True)
        await asyncio.sleep(5)


async def ble_loop():
    while True:
        try:
            if STATE.get_connection_mode() == "phone":
                await asyncio.sleep(1)
                continue
            device = await find_wearable()
            if device is None:
                print("Wearable not found; retrying in 3 seconds.", flush=True)
                await asyncio.sleep(3)
                continue
            print(f"Connecting to {device.address}...", flush=True)
            async with BleakClient(device, timeout=15.0) as client:
                STATE.begin_ble_connection()
                print("BLE connected. Subscribing to Vitals + Motion...", flush=True)
                await client.start_notify(VITALS_UUID, lambda _sender, data: STATE.update_vitals(bytes(data)))
                await client.start_notify(MOTION_UUID, lambda _sender, data: STATE.update_motion(bytes(data)))
                try:
                    await client.start_notify(WAVEFORM_UUID, lambda _sender, data: STATE.update_waveform(bytes(data)))
                    print("High-rate PPG waveform subscription active.", flush=True)
                except Exception:
                    print("High-rate PPG unavailable; using Vitals fallback waveform.", flush=True)
                while client.is_connected:
                    if STATE.get_connection_mode() == "phone":
                        print("Wearable connection released for phone use.", flush=True)
                        break
                    if STATE.packet_age_seconds() > BLE_PACKET_TIMEOUT_SECONDS:
                        raise TimeoutError("No BLE packets received; reconnecting wearable.")
                    await asyncio.sleep(1)
        except Exception as error:
            print(f"BLE connection error: {error}", flush=True)
        await asyncio.sleep(3)


async def main():
    print("=== VieGrand Edge Guardian / UNO Q ===", flush=True)
    print(f"Target device: {DEVICE_NAME} ({BLE_DEVICE_ADDRESS}); VPS: {EDGE_URL}; device id: {DEVICE_ID}", flush=True)
    if not EDGE_TOKEN:
        print("Waiting for secure pairing. BLE/local dashboard can still run.", flush=True)
    start_local_dashboard()
    await asyncio.gather(ble_loop(), upload_loop(), waveform_relay_loop(), enrollment_loop(), connection_control_loop())


if __name__ == "__main__":
    asyncio.run(main())
