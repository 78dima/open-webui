"""Conditional fallback delivery for legal-tools jobs (ai-dvokat, Stage 5.6 / F16).

Writes into an EXISTING assistant message row under Chats._chat_transaction:
- 404 when chat or message does not exist or message belongs to another chat;
- 403 unless caller authored the message row AND (owns the chat or has write access);
- 409 when row role is not 'assistant' or model_id does not match WORKFLOW_MODEL_BY_KIND[job_kind];
- no-op {"updated": False, "reason": "already_populated"} when content, output, files,
  sources, or done=True is already present, EXCEPT replacing an unchanged waiting_input
  placeholder written by the same job, kind, and author with no child turns;
- no-op {"updated": False, "reason": "generation_active"} for waiting_input while the Pipe is still
  running: it is showing the choice dialog in this message and will write the answer itself.

Socket events are emitted strictly after the DB transaction commits, only to the verified author.
"""

from __future__ import annotations

import hashlib
import logging
import time
import uuid
from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import select

from open_webui.models.chat_messages import ChatMessage
from open_webui.models.chats import Chats
from open_webui.runs import has_active_runs
from open_webui.socket.main import get_event_emitter
from open_webui.utils.auth import get_verified_user

log = logging.getLogger(__name__)
router = APIRouter()

WORKFLOW_MODEL_BY_KIND = {
    'contract_review': 'legal_workflows.contract_review',
    'compare_versions': 'legal_workflows.compare_versions',
    'legal_opinion': 'legal_workflows.legal_opinion',
    'draft_document': 'legal_workflows.draft_document',
    'clean_copy': 'legal_workflows.clean_copy',
    'echo': 'legal_workflows.echo',
}
DELIVERY_META_KEY = 'legal_tools_delivery'


class JobDeliverForm(BaseModel):
    job_id: str = Field(min_length=1, max_length=64)
    job_kind: Literal[
        'contract_review', 'compare_versions', 'legal_opinion', 'draft_document', 'clean_copy', 'echo'
    ]
    stage: Literal['waiting_input', 'final'] = 'final'
    content: str = Field(min_length=1, max_length=500_000)
    files: list[dict[str, Any]] | None = None
    sources: list[dict[str, Any]] | None = None
    status_description: str | None = Field(default=None, max_length=240)

    @field_validator('job_id')
    @classmethod
    def _check_job_id(cls, value: str) -> str:
        return str(uuid.UUID(value))


def _sha256_text(value: str) -> str:
    return hashlib.sha256(value.encode('utf-8')).hexdigest()


def _has_text(value: Any) -> bool:
    if isinstance(value, str):
        return bool(value.strip())
    if isinstance(value, list):
        for item in value:
            if isinstance(item, str) and item.strip():
                return True
            if isinstance(item, dict) and str(item.get('text') or '').strip():
                return True
    return False


def _is_populated(row: Any) -> bool:
    if row.done is True:
        return True
    if _has_text(row.content):
        return True
    if row.output:
        if isinstance(row.output, list):
            if any(bool(it) for it in row.output):
                return True
        else:
            return True
    if row.files:
        return True
    if row.sources:
        return True
    return False


def _can_replace_waiting_input(row: Any, form: JobDeliverForm, user_id: str, *, has_children: bool) -> bool:
    if form.stage != 'final' or has_children:
        return False
    if row.output or row.files or row.sources:
        return False
    if not isinstance(row.content, str):
        return False
    meta = row.meta if isinstance(row.meta, dict) else {}
    rec = meta.get(DELIVERY_META_KEY)
    if not isinstance(rec, dict):
        return False
    return (
        rec.get('stage') == 'waiting_input'
        and rec.get('job_id') == form.job_id
        and rec.get('kind') == form.job_kind
        and rec.get('author_id') == user_id
        and rec.get('content_sha256') == _sha256_text(row.content)
    )


@router.post('/chats/{chat_id}/messages/{message_id}/deliver')
async def deliver_job_message(
    request: Request,
    chat_id: str,
    message_id: str,
    form: JobDeliverForm,
    user=Depends(get_verified_user),
):
    composite_id = f'{chat_id}-{message_id}'
    now = int(time.time())
    expected_model = WORKFLOW_MODEL_BY_KIND[form.job_kind]
    async with Chats._chat_transaction(chat_id) as (session, chat):
        if chat is None:
            raise HTTPException(status_code=404, detail='chat_not_found')
        row = await session.get(ChatMessage, composite_id)
        if row is None or row.chat_id != chat_id:
            raise HTTPException(status_code=404, detail='message_not_found')
        row_author_id = row.user_id or chat.user_id
        if row_author_id != user.id:
            raise HTTPException(status_code=403, detail='forbidden')
        if chat.user_id != user.id:
            can_write = await Chats.has_chat_access(chat_id, user, db=session, permission='write', chat=chat)
            if not can_write:
                raise HTTPException(status_code=403, detail='forbidden')
        if row.role != 'assistant':
            raise HTTPException(status_code=409, detail='not_assistant_message')
        if row.model_id != expected_model:
            raise HTTPException(status_code=409, detail='model_mismatch')
        if _is_populated(row):
            child_stmt = (
                select(ChatMessage.id)
                .where(ChatMessage.chat_id == chat_id, ChatMessage.parent_id == message_id)
                .limit(1)
            )
            has_children = (await session.execute(child_stmt)).first() is not None
            if not _can_replace_waiting_input(row, form, user.id, has_children=has_children):
                return {'updated': False, 'reason': 'already_populated'}
        # shortcut: the worker does not ask again, so an Open WebUI restart while the dialog is open (up to 180 s)
        # leaves the message empty; add a deferred delivery in the worker if that shows up in practice
        if form.stage == 'waiting_input' and await has_active_runs(request.app.state.redis, chat_id):
            return {'updated': False, 'reason': 'generation_active'}

        clean_content = Chats._clean_null_bytes(form.content)
        row.content = clean_content
        row.done = True
        if form.files is not None:
            row.files = Chats._clean_null_bytes(form.files)
        if form.sources is not None:
            row.sources = Chats._clean_null_bytes(form.sources)
        if form.status_description:
            hist = list(row.status_history) if isinstance(row.status_history, list) else []
            hist.append({'description': form.status_description, 'done': True})
            row.status_history = Chats._clean_null_bytes(hist)
        meta = dict(row.meta) if isinstance(row.meta, dict) else {}
        meta['response_ended_at'] = now
        delivery_rec: dict[str, Any] = {
            'job_id': form.job_id,
            'kind': form.job_kind,
            'stage': form.stage,
            'author_id': user.id,
        }
        if form.stage == 'waiting_input':
            delivery_rec['content_sha256'] = _sha256_text(clean_content)
        meta[DELIVERY_META_KEY] = delivery_rec
        row.meta = meta
        row.updated_at = now
        chat.updated_at = now

    try:
        emitter = await get_event_emitter(
            {'user_id': user.id, 'chat_id': chat_id, 'message_id': message_id},
            update_db=False,
        )
        if emitter is not None:
            if form.sources:
                for src in form.sources:
                    await emitter({'type': 'source', 'data': src})
            if form.files:
                await emitter({'type': 'files', 'data': {'files': form.files}})
            if form.status_description:
                await emitter({'type': 'status', 'data': {'description': form.status_description, 'done': True}})
            await emitter({'type': 'chat:completion', 'data': {'done': True, 'content': clean_content}})
            await emitter({'type': 'chat:active', 'data': {'active': False}})
    except Exception as exc:  # noqa: BLE001 — DB commit already succeeded; avoid retryable 500
        log.warning('job_delivery post-commit emit failed chat=%s msg=%s err=%s', chat_id, message_id, type(exc).__name__)
    return {'updated': True}
