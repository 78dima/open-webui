"""Rule tests for custom/job_delivery.py (ai-dvokat, Packet 5 corrective pass)."""

from __future__ import annotations

import asyncio
import hashlib
import importlib.util
import sys
import types
import unittest
from contextlib import asynccontextmanager
from pathlib import Path
from types import SimpleNamespace

ROOT = Path(__file__).parents[2]
JOB_1 = '11111111-1111-4111-8111-111111111111'
JOB_2 = '22222222-2222-4222-8222-222222222222'
REQUEST = SimpleNamespace(app=SimpleNamespace(state=SimpleNamespace(redis=None)))


class _FakeExc(Exception):
    def __init__(self, status_code: int, detail: str):
        super().__init__(detail)
        self.status_code = status_code
        self.detail = detail


class _FakeExpr:
    def __eq__(self, _other):
        return self


class _FakeCol:
    def __eq__(self, _other):
        return _FakeExpr()


class _FakeResult:
    def __init__(self, has_children: bool):
        self._has_children = has_children

    def first(self):
        return ('child-id',) if self._has_children else None


class _FakeSession:
    def __init__(self, state: dict):
        self.state = state

    async def get(self, _model, key):
        return self.state['rows'].get(key)

    async def execute(self, _stmt):
        return _FakeResult(self.state.get('has_children', False))


def _load_module(state: dict, emitted: list):
    fastapi_mod = types.ModuleType('fastapi')
    fastapi_mod.APIRouter = lambda: SimpleNamespace(post=lambda _p: (lambda fn: fn))
    fastapi_mod.Depends = lambda x: x
    fastapi_mod.HTTPException = _FakeExc
    fastapi_mod.Request = object

    pydantic_mod = types.ModuleType('pydantic')

    class _BaseModel:
        def __init__(self, **kw):
            self.job_id = kw.get('job_id', JOB_1)
            self.job_kind = kw.get('job_kind', 'draft_document')
            self.stage = kw.get('stage', 'final')
            self.content = kw.get('content', '')
            self.files = kw.get('files')
            self.sources = kw.get('sources')
            self.status_description = kw.get('status_description')

    pydantic_mod.BaseModel = _BaseModel
    pydantic_mod.Field = lambda default=None, **kw: default
    pydantic_mod.field_validator = lambda *a, **kw: (lambda fn: fn)

    sa_mod = types.ModuleType('sqlalchemy')
    sa_mod.select = lambda col: SimpleNamespace(where=lambda *a: SimpleNamespace(limit=lambda _n: ('select', col)))

    owui_mod = types.ModuleType('open_webui')
    models_mod = types.ModuleType('open_webui.models')
    cm_mod = types.ModuleType('open_webui.models.chat_messages')
    cm_mod.ChatMessage = SimpleNamespace(id=_FakeCol(), chat_id=_FakeCol(), parent_id=_FakeCol())
    chats_mod = types.ModuleType('open_webui.models.chats')

    class _Chats:
        @staticmethod
        @asynccontextmanager
        async def _chat_transaction(chat_id: str):
            yield _FakeSession(state), state['chats'].get(chat_id)
            state['tx_committed'] += 1

        @staticmethod
        async def has_chat_access(_chat_id, user, db=None, permission='read', chat=None):
            return user.id in state.get('writers', set()) and permission == 'write'

        @staticmethod
        def _clean_null_bytes(obj):
            return obj

    chats_mod.Chats = _Chats
    runs_mod = types.ModuleType('open_webui.runs')

    async def _has_active_runs(_redis, chat_id):
        return chat_id in state.get('active_chats', set())

    runs_mod.has_active_runs = _has_active_runs
    sock_mod = types.ModuleType('open_webui.socket')
    sock_main_mod = types.ModuleType('open_webui.socket.main')

    async def _get_emitter(info, update_db=False):
        if state.get('emitter_error'):
            raise RuntimeError('socket unavailable')

        async def emit(ev):
            emitted.append((info, ev, update_db, state['tx_committed']))

        return emit

    sock_main_mod.get_event_emitter = _get_emitter
    utils_mod = types.ModuleType('open_webui.utils')
    auth_mod = types.ModuleType('open_webui.utils.auth')
    auth_mod.get_verified_user = lambda: None

    stubs = {
        'fastapi': fastapi_mod, 'pydantic': pydantic_mod, 'sqlalchemy': sa_mod,
        'open_webui': owui_mod, 'open_webui.models': models_mod,
        'open_webui.models.chat_messages': cm_mod, 'open_webui.models.chats': chats_mod,
        'open_webui.runs': runs_mod,
        'open_webui.socket': sock_mod, 'open_webui.socket.main': sock_main_mod,
        'open_webui.utils': utils_mod, 'open_webui.utils.auth': auth_mod,
    }
    saved = {k: sys.modules.get(k) for k in stubs}
    sys.modules.update(stubs)
    try:
        spec = importlib.util.spec_from_file_location(
            'custom_job_delivery', ROOT / 'backend/open_webui/custom/job_delivery.py'
        )
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        return mod
    finally:
        for k, prev in saved.items():
            if prev is None:
                sys.modules.pop(k, None)
            else:
                sys.modules[k] = prev


def _row(**kw):
    defaults = dict(
        id='c1-m1', chat_id='c1', user_id='owner', role='assistant',
        model_id='legal_workflows.draft_document', content='', output=None,
        files=None, sources=None, done=False, status_history=[], meta={}, updated_at=0,
    )
    defaults.update(kw)
    return SimpleNamespace(**defaults)


class JobDeliveryTest(unittest.TestCase):
    def _setup(self, row=None, writers=None, has_children=False):
        emitted = []
        state = {
            'chats': {'c1': SimpleNamespace(id='c1', user_id='owner', updated_at=0)},
            'rows': {'c1-m1': row} if row is not None else {},
            'writers': writers or set(),
            'has_children': has_children,
            'tx_committed': 0,
        }
        return _load_module(state, emitted), state, emitted

    def test_author_and_chat_binding_checks(self):
        # Owner cannot write into collaborator's turn
        mod, _st, em = self._setup(row=_row(user_id='collab'), writers={'collab'})
        with self.assertRaises(_FakeExc) as ctx:
            asyncio.run(mod.deliver_job_message(REQUEST, 'c1', 'm1', mod.JobDeliverForm(content='x'), SimpleNamespace(id='owner')))
        self.assertEqual(ctx.exception.status_code, 403)
        self.assertEqual(em, [])

        # Collaborator without write access gets 403
        mod, _st, _em = self._setup(row=_row(user_id='collab'), writers=set())
        with self.assertRaises(_FakeExc) as ctx:
            asyncio.run(mod.deliver_job_message(REQUEST, 'c1', 'm1', mod.JobDeliverForm(content='x'), SimpleNamespace(id='collab')))
        self.assertEqual(ctx.exception.status_code, 403)

        # Collaborator with write access succeeds and emitter targets collaborator
        mod, _st, em = self._setup(row=_row(user_id='collab'), writers={'collab'})
        res = asyncio.run(mod.deliver_job_message(REQUEST, 'c1', 'm1', mod.JobDeliverForm(content='ok'), SimpleNamespace(id='collab')))
        self.assertEqual(res, {'updated': True})
        self.assertTrue(all(info['user_id'] == 'collab' and tx == 1 for info, _e, _u, tx in em))

        # Row belonging to another chat returns 404
        mod, _st, _em = self._setup(row=_row(chat_id='other-chat'))
        with self.assertRaises(_FakeExc) as ctx:
            asyncio.run(mod.deliver_job_message(REQUEST, 'c1', 'm1', mod.JobDeliverForm(content='x'), SimpleNamespace(id='owner')))
        self.assertEqual(ctx.exception.status_code, 404)

    def test_exact_model_kind_and_emitter_failure(self):
        mod, _st, _em = self._setup(row=_row(model_id='legal_workflows.contract_review'))
        with self.assertRaises(_FakeExc) as ctx:
            asyncio.run(mod.deliver_job_message(REQUEST, 'c1', 'm1', mod.JobDeliverForm(job_kind='draft_document', content='x'), SimpleNamespace(id='owner')))
        self.assertEqual(ctx.exception.status_code, 409)

        mod, st, _em = self._setup(row=_row())
        st['emitter_error'] = True
        res = asyncio.run(mod.deliver_job_message(REQUEST, 'c1', 'm1', mod.JobDeliverForm(content='ok'), SimpleNamespace(id='owner')))
        self.assertEqual(res, {'updated': True})
        self.assertEqual(st['tx_committed'], 1)

    def test_waiting_input_to_final_replacement_rules(self):
        question = 'Выберите тип документа: иск.'
        q_sha = hashlib.sha256(question.encode('utf-8')).hexdigest()
        meta_wait = {'legal_tools_delivery': {'job_id': JOB_1, 'kind': 'draft_document', 'stage': 'waiting_input', 'author_id': 'owner', 'content_sha256': q_sha}}

        # Same job, unchanged question, no children -> replaced with final report
        row = _row(content=question, done=True, meta=dict(meta_wait))
        mod, _st, _em = self._setup(row=row)
        res = asyncio.run(mod.deliver_job_message(REQUEST, 'c1', 'm1', mod.JobDeliverForm(job_id=JOB_1, job_kind='draft_document', stage='final', content='Готовый иск'), SimpleNamespace(id='owner')))
        self.assertEqual(res, {'updated': True})
        self.assertEqual(row.content, 'Готовый иск')
        self.assertEqual(row.meta['legal_tools_delivery']['stage'], 'final')

        # Blocked cases: edited content, different job, child turn, Pipe answer, non-empty output
        blocked = [
            (_row(content='Edited', done=True, meta=dict(meta_wait)), JOB_1, False),
            (_row(content=question, done=True, meta=dict(meta_wait)), JOB_2, False),
            (_row(content=question, done=True, meta=dict(meta_wait)), JOB_1, True),
            (_row(content='Настоящий ответ Pipe', done=True, meta={}), JOB_1, False),
            (_row(content=question, done=True, output=[{'type': 'reasoning'}], meta=dict(meta_wait)), JOB_1, False),
        ]
        for b_row, jid, has_ch in blocked:
            mod, _st, em = self._setup(row=b_row, has_children=has_ch)
            res = asyncio.run(mod.deliver_job_message(REQUEST, 'c1', 'm1', mod.JobDeliverForm(job_id=jid, job_kind='draft_document', stage='final', content='Late'), SimpleNamespace(id='owner')))
            self.assertEqual(res, {'updated': False, 'reason': 'already_populated'})
            self.assertEqual(em, [])

    def test_waiting_input_does_not_close_message_while_pipe_shows_dialog(self):
        form = {'job_kind': 'draft_document', 'stage': 'waiting_input', 'content': 'Выберите тип документа: иск.'}
        row = _row()
        mod, st, em = self._setup(row=row)
        st['active_chats'] = {'c1'}
        res = asyncio.run(mod.deliver_job_message(REQUEST, 'c1', 'm1', mod.JobDeliverForm(**form), SimpleNamespace(id='owner')))
        self.assertEqual(res, {'updated': False, 'reason': 'generation_active'})
        self.assertEqual((row.content, row.done, em), ('', False, []))

        # No Pipe in the chat: the question is delivered
        st['active_chats'] = set()
        res = asyncio.run(mod.deliver_job_message(REQUEST, 'c1', 'm1', mod.JobDeliverForm(**form), SimpleNamespace(id='owner')))
        self.assertEqual(res, {'updated': True})
        self.assertTrue(row.done)

        # A finished job is delivered as before, whatever else runs in the chat
        st['active_chats'] = {'c1'}
        res = asyncio.run(mod.deliver_job_message(REQUEST, 'c1', 'm1', mod.JobDeliverForm(job_kind='draft_document', stage='final', content='Готовый иск'), SimpleNamespace(id='owner')))
        self.assertEqual(res, {'updated': True})


if __name__ == '__main__':
    unittest.main()
