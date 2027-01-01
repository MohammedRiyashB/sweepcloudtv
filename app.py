import asyncio
import os
import random
import time
from dataclasses import dataclass, field
from typing import Optional, Set

from fastapi import FastAPI, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

BASE = os.path.dirname(os.path.abspath(__file__))
PUBLIC = os.path.join(BASE, "public")
app = FastAPI(title="SWEEP Cloud TV", version="1.0.0")

@dataclass
class PairRoom:
    code: str
    expires_at: float
    tv: Optional[WebSocket] = None
    remotes: Set[WebSocket] = field(default_factory=set)

rooms: dict[str, PairRoom] = {}
LOCK = asyncio.Lock()
ROOM_TTL = 8 * 60 * 60

def cleanup_rooms():
    now = time.time()
    expired = [code for code, room in rooms.items() if room.expires_at < now]
    for code in expired:
        rooms.pop(code, None)

@app.get("/api/health")
async def health():
    return {"status": "ok", "app": "SWEEP Cloud TV", "version": "1.0.0"}

@app.post("/api/pair")
async def create_pair():
    async with LOCK:
        cleanup_rooms()
        for _ in range(20):
            code = f"{random.SystemRandom().randint(0, 999999):06d}"
            if code not in rooms:
                rooms[code] = PairRoom(code=code, expires_at=time.time() + ROOM_TTL)
                return {"code": code, "expires_in": ROOM_TTL, "remote_path": f"/remote?code={code}"}
    raise HTTPException(status_code=503, detail="Could not create a pairing code. Try again.")

@app.get("/api/pair/{code}")
async def pair_status(code: str):
    cleanup_rooms()
    room = rooms.get(code)
    if not room:
        raise HTTPException(status_code=404, detail="Pairing code expired or not found")
    return {"valid": True, "tv_connected": room.tv is not None, "remote_count": len(room.remotes)}

@app.websocket("/ws/tv/{code}")
async def tv_socket(ws: WebSocket, code: str):
    await ws.accept()
    cleanup_rooms()
    room = rooms.get(code)
    if not room:
        await ws.close(code=4404, reason="Pairing code not found")
        return
    room.tv = ws
    try:
        await ws.send_json({"type": "connected", "role": "tv"})
        while True:
            message = await ws.receive_text()
            # TV status messages are forwarded to connected remotes.
            dead = []
            for remote in list(room.remotes):
                try:
                    await remote.send_text(message)
                except Exception:
                    dead.append(remote)
            for remote in dead:
                room.remotes.discard(remote)
    except WebSocketDisconnect:
        pass
    finally:
        if room.tv is ws:
            room.tv = None

@app.websocket("/ws/remote/{code}")
async def remote_socket(ws: WebSocket, code: str):
    await ws.accept()
    cleanup_rooms()
    room = rooms.get(code)
    if not room:
        await ws.close(code=4404, reason="Pairing code not found")
        return
    room.remotes.add(ws)
    try:
        await ws.send_json({"type": "connected", "role": "remote", "tv_connected": room.tv is not None})
        if room.tv is not None:
            try:
                await room.tv.send_json({"type": "remote_connected", "remote_count": len(room.remotes)})
            except Exception:
                room.tv = None
        while True:
            message = await ws.receive_text()
            if room.tv is not None:
                try:
                    await room.tv.send_text(message)
                except Exception:
                    room.tv = None
            else:
                await ws.send_json({"type": "status", "tv_connected": False})
    except WebSocketDisconnect:
        pass
    finally:
        room.remotes.discard(ws)

@app.get("/")
async def tv_home():
    return FileResponse(os.path.join(PUBLIC, "index.html"))

@app.get("/remote")
async def remote_home():
    return FileResponse(os.path.join(PUBLIC, "remote.html"))

app.mount("/assets", StaticFiles(directory=PUBLIC), name="assets")
