# VieGrand camera stream

This service turns uploaded video files into camera-like HLS streams. Each
file is played in real time and loops forever. The app consumes the HLS URL;
it does not connect to RTMP directly.

## VPS setup

1. Copy the `camera-stream` folder to `C:/sankit/apps/viegrand-camera-stream`.
2. Put the prepared video at `videos/camera-01.mp4`.
3. Create the shared Docker network if it does not already exist:

   ```powershell
   docker network create proxy
   ```

4. Start the VieGrand-only service:

   ```powershell
   docker compose -f docker-compose.yml up -d
   ```

The first stream is available at:

```text
https://camera.viegrand.site/home/index.m3u8
```

The public hostname is routed to the HLS port by the existing VieGrand
Traefik proxy. The video file stays on the VPS and is never committed to Git.

## Adding another camera

Add another `camera-file-player` service in the compose file with a different
video file and RTSP path, for example `/living-room`. Then insert its HLS URL
into `security_cameras` and grant the intended viewer in
`security_camera_viewers`.
