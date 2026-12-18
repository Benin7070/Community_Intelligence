from typing import Dict, List, Optional
import json
from fastapi import APIRouter, WebSocket, WebSocketDisconnect, status
from jose import JWTError, jwt
from database import get_db
from models.user import User
from security import SECRET_KEY, ALGORITHM

router = APIRouter()


class ConnectionManager:
    def __init__(self):
        self.user_connections: Dict[str, List[WebSocket]] = {}

    @property
    def active_connections(self) -> List[WebSocket]:
        return [ws for conns in self.user_connections.values() for ws in conns]

    async def connect(self, websocket: WebSocket, user_email: str):
        await websocket.accept()
        key = user_email.lower().strip()
        self.user_connections.setdefault(key, []).append(websocket)

    def disconnect(self, websocket: WebSocket, user_email: Optional[str] = None):
        keys = [user_email.lower().strip()] if user_email else list(self.user_connections.keys())
        for key in keys:
            conns = self.user_connections.get(key)
            if not conns:
                continue
            if websocket in conns:
                conns.remove(websocket)
            if not conns:
                self.user_connections.pop(key, None)

    async def send_message(self, message: dict, websocket: WebSocket):
        await websocket.send_text(json.dumps(message))

    async def send_to_user(self, user_email: Optional[str], message: dict):
        if not user_email:
            return
        key = user_email.lower().strip()
        payload = json.dumps(message)
        for connection in list(self.user_connections.get(key, [])):
            try:
                await connection.send_text(payload)
            except Exception:
                self.disconnect(connection, key)

    async def disconnect_user(self, user_email: Optional[str], code: int = status.WS_1008_POLICY_VIOLATION):
        if not user_email:
            return
        key = user_email.lower().strip()
        for connection in list(self.user_connections.pop(key, [])):
            try:
                await connection.close(code=code)
            except Exception:
                pass


manager = ConnectionManager()


def _extract_ws_token(websocket: WebSocket) -> Optional[str]:
    token = websocket.query_params.get("token")
    if token:
        return token.strip()
    auth_header = websocket.headers.get("authorization") or ""
    if auth_header.lower().startswith("bearer "):
        return auth_header[7:].strip()
    return None


def _authenticate_ws_user(websocket: WebSocket, token: Optional[str]) -> Optional[str]:
    if not token:
        return None
    try:
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
        email = payload.get("sub")
        if not email:
            return None
    except JWTError:
        return None

    db_dep = websocket.app.dependency_overrides.get(get_db, get_db)
    db_or_gen = db_dep()
    if hasattr(db_or_gen, "__next__"):
        db = next(db_or_gen)
        try:
            user = db.query(User).filter(User.email == email.lower().strip()).first()
            if not user or user.is_suspended:
                return None
            return user.email
        finally:
            try:
                db_or_gen.close()
            except Exception:
                pass
    else:
        db = db_or_gen
        try:
            user = db.query(User).filter(User.email == email.lower().strip()).first()
            if not user or user.is_suspended:
                return None
            return user.email
        finally:
            try:
                db.close()
            except Exception:
                pass


@router.websocket("/ws/pipeline")
async def websocket_endpoint(websocket: WebSocket):
    token = _extract_ws_token(websocket)
    user_email = _authenticate_ws_user(websocket, token)
    if not user_email:
        await websocket.close(code=status.WS_1008_POLICY_VIOLATION)
        return

    await manager.connect(websocket, user_email)
    try:
        while True:
            data = await websocket.receive_text()
            if data in ("ping", '{"type":"ping"}', '{"type": "ping"}'):
                await websocket.send_text(json.dumps({"type": "pong"}))
    except WebSocketDisconnect:
        manager.disconnect(websocket, user_email)
    except Exception:
        manager.disconnect(websocket, user_email)

