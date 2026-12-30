"""Integration test for custom/job_delivery.py against real FastAPI, Pydantic, and SQLAlchemy.

Skipped on bare hosts without open_webui/fastapi; executed inside the Open WebUI container.
"""

from __future__ import annotations

import asyncio
import importlib.util
import unittest
from contextlib import asynccontextmanager
from types import SimpleNamespace

HAS_REAL_DEPS = all(
    importlib.util.find_spec(m) is not None
    for m in ('fastapi', 'pydantic', 'sqlalchemy', 'aiosqlite', 'open_webui.custom.job_delivery')
)

JOB_1 = '11111111-1111-4111-8111-111111111111'
JOB_2 = '22222222-2222-4222-8222-222222222222'


@unittest.skipUnless(HAS_REAL_DEPS, 'requires open_webui container dependencies (fastapi, sqlalchemy, aiosqlite)')
class JobDeliveryIntegrationTest(unittest.TestCase):
    def test_real_fastapi_and_sqlalchemy_delivery_matrix(self):
        asyncio.run(self._run_matrix())

    async def _run_matrix(self):
        from fastapi import FastAPI
        from fastapi.testclient import TestClient
        from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
        from unittest.mock import patch

        from open_webui.custom import job_delivery
        from open_webui.internal.db import Base
        from open_webui.models.chat_messages import ChatMessage
        from open_webui.models.chats import Chat, Chats
        from open_webui.utils.auth import get_verified_user

        engine = create_async_engine('sqlite+aiosqlite:///:memory:')
        async with engine.begin() as conn:
            await conn.run_sync(
                lambda sync_conn: Base.metadata.create_all(sync_conn, tables=[Chat.__table__, ChatMessage.__table__])
            )
        maker = async_sessionmaker(engine, expire_on_commit=False)

        async with maker() as s:
            s.add(Chat(id='c1', user_id='owner', title='Shared', chat='{}', created_at=1, updated_at=1))
            s.add(
                ChatMessage(
                    id='c1-m-owner', chat_id='c1', user_id='owner', role='assistant',
                    model_id='legal_workflows.draft_document', content='', done=False, created_at=1, updated_at=1,
                )
            )
            s.add(
                ChatMessage(
                    id='c1-m-collab', chat_id='c1', user_id='collab', role='assistant',
                    model_id='legal_workflows.contract_review', content='', done=False, created_at=1, updated_at=1,
                )
            )
            s.add(
                ChatMessage(
                    id='c1-m-other-chat', chat_id='other', user_id='owner', role='assistant',
                    model_id='legal_workflows.echo', content='', done=False, created_at=1, updated_at=1,
                )
            )
            await s.commit()

        @asynccontextmanager
        async def fake_tx(chat_id: str):
            async with maker() as session:
                chat = await session.get(Chat, chat_id)
                yield session, chat
                await session.commit()

        writers = {'collab'}
        current_user = {'u': SimpleNamespace(id='owner', role='user')}
        emitted = []

        async def fake_access(_chat_id, user, db=None, permission='read', chat=None):
            return user.id in writers and permission == 'write'

        async def fake_emitter(info, update_db=False):
            async def emit(ev):
                emitted.append((info, ev))
            return emit

        app = FastAPI()
        app.state.redis = None
        app.include_router(job_delivery.router, prefix='/api/v1/custom')
        app.dependency_overrides[get_verified_user] = lambda: current_user['u']

        with (
            patch.object(Chats, '_chat_transaction', fake_tx),
            patch.object(Chats, 'has_chat_access', fake_access),
            patch.object(job_delivery, 'get_event_emitter', fake_emitter),
        ):
            client = TestClient(app)

            # Invalid UUID rejected by real Pydantic validator
            r_bad = client.post(
                '/api/v1/custom/chats/c1/messages/m-owner/deliver',
                json={'job_id': 'not-a-uuid', 'job_kind': 'draft_document', 'content': 'x'},
            )
            self.assertEqual(r_bad.status_code, 422)

            # Owner cannot write collaborator turn
            r_owner_collab = client.post(
                '/api/v1/custom/chats/c1/messages/m-collab/deliver',
                json={'job_id': JOB_1, 'job_kind': 'contract_review', 'content': 'nope'},
            )
            self.assertEqual(r_owner_collab.status_code, 403)

            # chat_id mismatch rejected as 404
            r_mismatch = client.post(
                '/api/v1/custom/chats/c1/messages/m-other-chat/deliver',
                json={'job_id': JOB_1, 'job_kind': 'echo', 'content': 'nope'},
            )
            self.assertEqual(r_mismatch.status_code, 404)

            # Wrong model kind rejected as 409
            r_kind = client.post(
                '/api/v1/custom/chats/c1/messages/m-owner/deliver',
                json={'job_id': JOB_1, 'job_kind': 'contract_review', 'content': 'nope'},
            )
            self.assertEqual(r_kind.status_code, 409)

            # waiting_input -> final replacement succeeds for same job, rejects different job
            r_wait = client.post(
                '/api/v1/custom/chats/c1/messages/m-owner/deliver',
                json={'job_id': JOB_1, 'job_kind': 'draft_document', 'stage': 'waiting_input', 'content': 'Выберите тип'},
            )
            self.assertEqual(r_wait.status_code, 200)
            self.assertEqual(r_wait.json(), {'updated': True})

            r_other_job = client.post(
                '/api/v1/custom/chats/c1/messages/m-owner/deliver',
                json={'job_id': JOB_2, 'job_kind': 'draft_document', 'stage': 'final', 'content': 'wrong'},
            )
            self.assertEqual(r_other_job.json(), {'updated': False, 'reason': 'already_populated'})

            r_final = client.post(
                '/api/v1/custom/chats/c1/messages/m-owner/deliver',
                json={'job_id': JOB_1, 'job_kind': 'draft_document', 'stage': 'final', 'content': 'Готовый документ'},
            )
            self.assertEqual(r_final.json(), {'updated': True})

            # Collaborator with write access succeeds on own turn
            current_user['u'] = SimpleNamespace(id='collab', role='user')
            r_collab = client.post(
                '/api/v1/custom/chats/c1/messages/m-collab/deliver',
                json={'job_id': JOB_2, 'job_kind': 'contract_review', 'stage': 'final', 'content': 'Разбор готов'},
            )
            self.assertEqual(r_collab.json(), {'updated': True})
            self.assertTrue(any(info['user_id'] == 'collab' for info, _ in emitted))

        await engine.dispose()


if __name__ == '__main__':
    unittest.main()
