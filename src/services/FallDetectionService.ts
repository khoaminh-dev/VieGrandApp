export type MotionSample = {
  x: number;
  y: number;
  z: number;
  magnitude: number;
  moving: boolean;
  observedAt?: number;
};

export type FallCandidate = {
  id: string;
  peakG: number;
  deltaG: number;
  detectedAt: number;
};

// Conservative three-stage detector for a demo wearable. The thresholds are
// intentionally not a medical diagnosis: a high impact is only actionable
// after a short period of inactivity, and the user gets a cancellation window.
export class FallDetectionService {
  private previous: MotionSample | null = null;
  private candidate: FallCandidate | null = null;
  private cooldownUntil = 0;

  reset() {
    this.previous = null;
    this.candidate = null;
  }

  push(sample: MotionSample): FallCandidate | null {
    const now = sample.observedAt || Date.now();
    const delta = this.previous
      ? Math.sqrt((sample.x - this.previous.x) ** 2 + (sample.y - this.previous.y) ** 2 + (sample.z - this.previous.z) ** 2)
      : 0;
    this.previous = { ...sample, observedAt: now };

    if (now < this.cooldownUntil) return null;
    if (!this.candidate && (sample.magnitude >= 2.8 || delta >= 2.2)) {
      this.candidate = { id: `${now}-${Math.round(sample.magnitude * 100)}`, peakG: sample.magnitude, deltaG: delta, detectedAt: now };
      return null;
    }

    if (!this.candidate) return null;
    if (now - this.candidate.detectedAt > 9_000) {
      this.candidate = null;
      return null;
    }

    const settled = !sample.moving && Math.abs(sample.magnitude - 1) <= 0.35;
    if (now - this.candidate.detectedAt >= 3_500 && settled) {
      const event = this.candidate;
      this.candidate = null;
      this.cooldownUntil = now + 90_000;
      return event;
    }
    return null;
  }
}
