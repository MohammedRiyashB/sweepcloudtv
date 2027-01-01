# SWEEP Cloud TV

A browser-based smart-TV interface with IPTV playlist playback and a separate phone remote.

## Run locally

```bash
python -m venv .venv
. .venv/bin/activate
pip install -r requirements.txt
uvicorn app:app --host 0.0.0.0 --port 8000
```

Open `http://localhost:8000` for the TV interface and `http://localhost:8000/remote` on a phone for the remote control.

## Render deployment

Create a Python Web Service from this repository:

- Build: `pip install -r requirements.txt`
- Start: `uvicorn app:app --host 0.0.0.0 --port $PORT`
- Health check: `/api/health`

The remote uses an in-memory six-digit pairing room and WebSocket messages. A Render free instance can spin down after inactivity; a sleeping/restarted service loses active pairings. For persistent always-on remote control, use an always-on service or an external realtime provider.

## IPTV

In TV Settings, paste an M3U/M3U8 playlist URL, paste playlist text, or upload an M3U file. The browser must be allowed to fetch a remote playlist (CORS). HLS streams play using native HLS where available, otherwise Hls.js when supported.

Only use IPTV playlists and streams you are authorised to access.

## Apps

App shortcuts open the provider website in a new tab. External websites may block embedding and may impose browser, sign-in, DRM, or device restrictions.
