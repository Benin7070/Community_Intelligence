from datetime import datetime
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import or_
from sqlalchemy.orm import Session
from database import get_db
from models.user import User
from models.chat import Chat, ChatMessage
from models.preference import ModelPreference
from services.warehouse import sync_chat_deleted
from api.deps import get_current_user
from storage.r2 import get_text_from_r2
from fastapi.responses import Response

router = APIRouter()


def _is_admin(user: User) -> bool:
    role_val = user.role.value if hasattr(user.role, "value") else user.role
    return role_val == "admin"


@router.get("/chats")
def get_user_chats(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """
    Returns active (non-deleted) chat sessions for the current user.
    Only fetches metadata to keep it fast for the sidebar.
    """
    chats = (
        db.query(Chat)
        .filter(
            Chat.user_email == current_user.email,
            or_(Chat.is_deleted == False, Chat.is_deleted.is_(None)),
        )
        .order_by(Chat.updated_at.desc())
        .all()
    )

    return [
        {
            "id": c.id,
            "title": c.title,
            "updated_at": c.updated_at.isoformat(),
            "created_at": c.created_at.isoformat(),
            "is_deleted": bool(c.is_deleted),
        }
        for c in chats
    ]


@router.delete("/chats/{chat_id}")
def delete_user_chat(
    chat_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """
    Soft-deletes a user's chat session while retaining records in Postgres/R2
    for admin Chat Records visibility with deleted-by-user attribution.
    """
    chat = (
        db.query(Chat)
        .filter(Chat.id == chat_id, Chat.user_email == current_user.email)
        .first()
    )
    if not chat:
        raise HTTPException(status_code=404, detail="Chat not found")

    now = datetime.utcnow()
    deleted_at = chat.deleted_at or now
    deleted_by = chat.deleted_by or current_user.email

    try:
        if not chat.is_deleted:
            chat.is_deleted = True
            chat.deleted_at = deleted_at
            chat.deleted_by = deleted_by

        db.query(ModelPreference).filter(
            ModelPreference.chat_id == chat_id,
            ModelPreference.user_email == current_user.email,
        ).update(
            {
                ModelPreference.session_deleted: True,
                ModelPreference.session_deleted_at: deleted_at,
            },
            synchronize_session=False,
        )
        sync_chat_deleted(
            db,
            chat_id=chat_id,
            deleted_at=deleted_at,
            deleted_by=deleted_by,
            commit=False,
        )
        db.commit()
    except Exception as exc:
        db.rollback()
        raise HTTPException(
            status_code=500,
            detail=f"Failed to delete session transactionally: {exc}",
        )

    return {
        "status": "deleted",
        "chat_id": chat_id,
        "deleted_at": deleted_at.isoformat(),
        "deleted_by": deleted_by,
        "transaction": "committed",
    }


@router.get("/chats/{chat_id}/messages")
def get_chat_messages(
    chat_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """
    Returns the messages for a specific chat.
    Normal users cannot open soft-deleted sessions; admins can inspect all sessions.
    """
    query = db.query(Chat).filter(Chat.id == chat_id)
    if not _is_admin(current_user):
        query = query.filter(
            Chat.user_email == current_user.email,
            or_(Chat.is_deleted == False, Chat.is_deleted.is_(None)),
        )
    chat = query.first()
    if not chat:
        raise HTTPException(status_code=404, detail="Chat not found")

    messages = db.query(ChatMessage).filter(ChatMessage.chat_id == chat_id).order_by(ChatMessage.created_at.asc()).all()

    # Pre-fetch preferences to enrich the assistant messages
    preferences = db.query(ModelPreference).filter(ModelPreference.chat_id == chat_id).all()
    pref_map = {p.message_id: p for p in preferences}

    result = []
    for m in messages:
        base_msg_id = m.id.replace("_u", "").replace("_a", "")
        pref = pref_map.get(base_msg_id)

        msg_dict = {
            "id": m.id,
            "role": m.role,
            "preview_text": m.preview_text,
            "created_at": m.created_at.isoformat(),
            "competitor_model": m.competitor_model,
            "is_locked": pref.is_locked if pref else False,
            "voted_preference": pref.preferred_model if pref else None,
            "r2_url": f"/api/v1/chats/{chat_id}/messages/{m.id}/payload" if m.r2_url else None
        }
        result.append(msg_dict)

    return result


@router.get("/chats/{chat_id}/messages/{message_id}/payload")
def get_message_payload(
    chat_id: str,
    message_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """
    Bypasses Cloudflare R2 CORS by fetching the JSON payload server-side and returning it.
    Admins can inspect payloads for any session (including user-deleted sessions).
    """
    query = db.query(Chat).filter(Chat.id == chat_id)
    if not _is_admin(current_user):
        query = query.filter(Chat.user_email == current_user.email)
    chat = query.first()
    if not chat:
        raise HTTPException(status_code=404, detail="Chat not found")

    msg = db.query(ChatMessage).filter(ChatMessage.id == message_id, ChatMessage.chat_id == chat_id).first()
    if not msg:
        msg = db.query(ChatMessage).filter(ChatMessage.id == f"{message_id}_a", ChatMessage.chat_id == chat_id).first()

    if not msg or not msg.r2_url:
        raise HTTPException(status_code=404, detail=f"Payload not found for message_id: {message_id}")

    text_content = get_text_from_r2(msg.r2_url)
    if not text_content:
        raise HTTPException(status_code=404, detail="Failed to fetch payload from R2")

    return Response(content=text_content, media_type="application/json")
