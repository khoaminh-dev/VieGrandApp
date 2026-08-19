let latestCapture: { imageUri: string; base64: string } | null = null;

export function setLatestHealthCapture(capture: { imageUri: string; base64: string }) {
  latestCapture = capture;
}

export function consumeLatestHealthCapture() {
  const capture = latestCapture;
  latestCapture = null;
  return capture;
}
