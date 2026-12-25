"""External document loader tests (ai-dvokat): streaming PUT, (connect, read) timeout,
strict JSON parsing, and safe error/log handling without leaking raw response bodies, filenames, or secrets.

Run: python3 -m unittest discover -s tests/custom -p 'test_*.py'
"""

from __future__ import annotations

import importlib.util
import json
import logging
import os
import tempfile
import threading
import time
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

ROOT = Path(__file__).parents[2]
spec = importlib.util.spec_from_file_location("custom_external_loader", ROOT / "backend/open_webui/custom/external_loader.py")
ext = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ext)


class _Doc:
    def __init__(self, page_content, metadata=None):
        self.page_content = page_content
        self.metadata = metadata


def _parse_headers(custom_headers, user, metadata, user_groups=None):
    return dict(custom_headers) if isinstance(custom_headers, dict) else {}


def _include_user(headers, user):
    return dict(headers)


def _make_loader(url: str, file_path: str, *, api_key: str = "secret-key-999", mime_type: str = "text/plain"):
    return SimpleNamespace(
        url=url,
        api_key=api_key,
        file_path=file_path,
        mime_type=mime_type,
        user=None,
        user_groups=None,
        headers=None,
        metadata={},
    )


class _StubServer:
    def __init__(self, handler_fn=None):
        self.requests: list[dict] = []
        self._handler_fn = handler_fn or (lambda _p, _h, _b: (200, "application/json", b"{}"))
        parent = self

        class Handler(BaseHTTPRequestHandler):
            def do_PUT(self):
                length = int(self.headers.get("Content-Length") or "0")
                body = self.rfile.read(length) if length > 0 else b""
                parent.requests.append({
                    "path": self.path,
                    "headers": dict(self.headers.items()),
                    "body": body,
                })
                status, content_type, payload = parent._handler_fn(self.path, self.headers, body)
                self.send_response(status)
                if content_type:
                    self.send_header("Content-Type", content_type)
                self.send_header("Content-Length", str(len(payload)))
                self.end_headers()
                try:
                    self.wfile.write(payload)
                except BrokenPipeError:
                    pass

            def log_message(self, format, *args):
                pass

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.url = f"http://127.0.0.1:{self.server.server_port}"
        self.thread = threading.Thread(target=self.server.serve_forever, kwargs={"poll_interval": 0.01}, daemon=True)
        self.thread.start()

    def set_handler(self, handler_fn):
        self.requests.clear()
        self._handler_fn = handler_fn

    def close(self):
        self.server.shutdown()
        self.server.server_close()


class ExternalLoaderTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.srv = _StubServer()

    @classmethod
    def tearDownClass(cls):
        cls.srv.close()
    def test_upstream_hook_is_minimal_and_marked(self):
        src = (ROOT / "backend/open_webui/retrieval/loaders/external_document.py").read_text(encoding="utf-8")
        self.assertIn("from open_webui.custom.external_loader import load_external_document  # ai-dvokat:", src)
        self.assertIn("return load_external_document(self, Document, parse_custom_headers, include_user_info_headers)  # ai-dvokat:", src)

    def test_resolve_timeouts_defaults_and_env_override(self):
        with mock.patch.dict(os.environ, {}, clear=False):
            os.environ.pop("EXTERNAL_DOCUMENT_LOADER_CONNECT_TIMEOUT", None)
            os.environ.pop("EXTERNAL_DOCUMENT_LOADER_TIMEOUT", None)
            self.assertEqual(ext.resolve_timeouts(), (10.0, 600.0))
        with mock.patch.dict(
            os.environ,
            {"EXTERNAL_DOCUMENT_LOADER_CONNECT_TIMEOUT": "5", "EXTERNAL_DOCUMENT_LOADER_TIMEOUT": "120"},
        ):
            self.assertEqual(ext.resolve_timeouts(), (5.0, 120.0))
        with mock.patch.dict(
            os.environ,
            {"EXTERNAL_DOCUMENT_LOADER_CONNECT_TIMEOUT": "bad", "EXTERNAL_DOCUMENT_LOADER_TIMEOUT": "-1"},
        ):
            self.assertEqual(ext.resolve_timeouts(), (10.0, 600.0))
        with mock.patch.dict(
            os.environ,
            {"EXTERNAL_DOCUMENT_LOADER_CONNECT_TIMEOUT": "nan", "EXTERNAL_DOCUMENT_LOADER_TIMEOUT": "inf"},
        ):
            self.assertEqual(ext.resolve_timeouts(), (10.0, 600.0))

    def test_streaming_put_passes_file_object_not_bytes(self):
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp) / "contract.txt"
            p.write_bytes(b"hello streaming")
            captured = {}

            def fake_put(url, *, data, headers, timeout):
                captured["is_bytes"] = isinstance(data, (bytes, bytearray))
                captured["has_read"] = hasattr(data, "read")
                captured["body"] = data.read()
                captured["timeout"] = timeout
                captured["auth"] = headers.get("Authorization")
                resp = mock.Mock(ok=True, status_code=200)
                resp.json.return_value = {"page_content": "ok", "metadata": {"pages": 1}}
                return resp

            with mock.patch.object(ext.requests, "put", side_effect=fake_put):
                docs = ext.load_external_document(
                    _make_loader("http://tools.local/api/extract/", str(p)),
                    _Doc,
                    _parse_headers,
                    _include_user,
                    timeout=(7.0, 45.0),
                )
            self.assertFalse(captured["is_bytes"])
            self.assertTrue(captured["has_read"])
            self.assertEqual(captured["body"], b"hello streaming")
            self.assertEqual(captured["timeout"], (7.0, 45.0))
            self.assertEqual(captured["auth"], "Bearer secret-key-999")
            self.assertEqual(len(docs), 1)
            self.assertEqual(docs[0].page_content, "ok")

    def test_http_dict_and_list_responses_over_real_http(self):
        def handle_dict(path, headers, body):
            payload = json.dumps({"page_content": body.decode("utf-8"), "metadata": {"ocr_used": False}}).encode()
            return 200, "application/json", payload

        def handle_list(path, headers, body):
            payload = json.dumps([
                {"page_content": "page 1", "metadata": {"page": 1}},
                {"page_content": "page 2", "metadata": {"page": 2}},
            ]).encode()
            return 200, "application/json", payload

        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp) / "sample.txt"
            p.write_bytes("Договор № 1".encode("utf-8"))

            self.srv.set_handler(handle_dict)
            docs = ext.load_external_document(_make_loader(self.srv.url, str(p)), _Doc, _parse_headers, _include_user)
            self.assertEqual([(d.page_content, d.metadata) for d in docs], [("Договор № 1", {"ocr_used": False})])
            self.assertEqual(self.srv.requests[0]["path"], "/process")
            self.assertEqual(int(self.srv.requests[0]["headers"]["Content-Length"]), len("Договор № 1".encode("utf-8")))

            self.srv.set_handler(handle_list)
            docs = ext.load_external_document(_make_loader(self.srv.url, str(p)), _Doc, _parse_headers, _include_user)
            self.assertEqual([d.page_content for d in docs], ["page 1", "page 2"])

    def test_http_error_codes_extract_safe_detail_and_hide_raw_html_and_secrets(self):
        secret_tok = "SUPER_SECRET_EXTRACT_TOKEN_777"
        canary_name = "ООО_Секрет_Клиента.pdf"
        raw_html = b"<html><body>INTERNAL_TRACEBACK_CANARY_BODY</body></html>"

        cases = [
            (401, "application/json", json.dumps({"detail": "unauthorized"}).encode(), "код 401"),
            (400, "application/json", json.dumps({"detail": "файл пустой"}).encode(), "файл пустой"),
            (413, "application/json", json.dumps({"detail": "файл больше 100 МБ"}).encode(), "файл больше 100 МБ"),
            (422, "application/json", json.dumps({"detail": "антивирус отклонил файл"}).encode(), "антивирус отклонил файл"),
            (422, "application/json", json.dumps({"detail": "размер файла превышает лимит антивируса"}).encode(), "размер файла превышает лимит антивируса"),
            (422, "application/json", json.dumps({"detail": "файл повреждён или не читается"}).encode(), "файл повреждён или не читается"),
            (422, "application/json", json.dumps({"detail": "файл защищён паролем: снимите защиту и загрузите снова"}).encode(), "файл защищён паролем"),
            (422, "application/json", json.dumps({"detail": "файл с макросами не обрабатывается: сохраните его как обычный .docx без макросов"}).encode(), "макросами"),
            (422, "application/json", json.dumps({"detail": "файл сжат подозрительно сильно (как архив-бомба) и не обработан"}).encode(), "архив-бомба"),
            (422, "application/json", json.dumps({"detail": "формат файла не поддерживается: загрузите .docx, .pdf, .xlsx или изображение"}).encode(), "формат файла не поддерживается"),
            (422, "application/json", json.dumps({"detail": "старый формат Word или Excel не поддерживается: пересохраните файл в .docx или .xlsx"}).encode(), "старый формат Word или Excel"),
            (422, "application/json", json.dumps({"detail": "текст в файле не найден (скан без распознаваемого текста или пустой документ)"}).encode(), "текст в файле не найден"),
            (503, "application/json", json.dumps({"detail": "антивирус временно недоступен, повторите загрузку позже"}).encode(), "антивирус временно недоступен"),
            (503, "application/json", json.dumps({"detail": "сервис чтения PDF и сканов временно недоступен, файл не прочитан: повторите позже"}).encode(), "сервис чтения PDF и сканов временно недоступен"),
            (502, "text/html", raw_html, "код 502"),
        ]
        seen_messages = set()
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp) / canary_name
            p.write_bytes(b"payload")
            for status, ctype, body, expected in cases:
                self.srv.set_handler(lambda _p, _h, _b, s=status, c=ctype, d=body: (s, c, d))
                with self.assertLogs(ext.log, level=logging.WARNING) as logs:
                    with self.assertRaises(Exception) as ctx:
                        ext.load_external_document(
                            _make_loader(self.srv.url, str(p), api_key=secret_tok),
                            _Doc,
                            _parse_headers,
                            _include_user,
                        )
                msg = str(ctx.exception)
                seen_messages.add(msg)
                log_text = "\n".join(logs.output)
                self.assertIn(expected, msg)
                self.assertNotIn("INTERNAL_TRACEBACK_CANARY_BODY", msg)
                self.assertNotIn("INTERNAL_TRACEBACK_CANARY_BODY", log_text)
                self.assertNotIn(secret_tok, msg)
                self.assertNotIn(secret_tok, log_text)
                self.assertNotIn(canary_name, msg)
                self.assertNotIn(canary_name, log_text)
        self.assertEqual(len(seen_messages), len(cases), "all allowed reasons must remain distinct")

    def test_unknown_json_detail_with_canary_is_replaced_by_neutral_status_error(self):
        canary_marker = "CANARY_SECRET_DETAIL_9911"
        canary_file = "Договор_ООО_Ромашка_ИНН7707083893.docx"
        secret_tok = "SECRET_BEARER_888"
        payloads = [
            (422, f"ошибка разбора {canary_file}: {canary_marker}"),
            (413, f"файл больше 100 МБ ({canary_marker})"),
            (500, f"Traceback: {canary_marker}"),
        ]
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp) / canary_file
            p.write_bytes(b"data")
            for status, detail in payloads:
                body = json.dumps({"detail": detail}).encode("utf-8")
                self.srv.set_handler(lambda _p, _h, _b, s=status, d=body: (s, "application/json", d))
                with self.assertLogs(ext.log, level=logging.WARNING) as logs:
                    with self.assertRaises(Exception) as ctx:
                        ext.load_external_document(
                            _make_loader(self.srv.url, str(p), api_key=secret_tok),
                            _Doc,
                            _parse_headers,
                            _include_user,
                        )
                msg = str(ctx.exception)
                log_text = "\n".join(logs.output)
                self.assertEqual(msg, f"Ошибка обработки документа (код {status}).")
                for leaked in (canary_marker, canary_file, "Ромашка", secret_tok):
                    self.assertNotIn(leaked, msg)
                    self.assertNotIn(leaked, log_text)

    def test_invalid_json_and_malformed_payloads_do_not_leak_body(self):
        bad_bodies = [
            b"<html>NOT_JSON_CANARY</html>",
            b"{}",
            b"[]",
            b'["not-a-dict"]',
            b'{"page_content": null, "metadata": {}}',
            b'{"page_content": "ok", "metadata": "not-a-dict"}',
            b"12345",
        ]
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp) / "doc.txt"
            p.write_bytes(b"abc")
            for payload in bad_bodies:
                self.srv.set_handler(lambda _p, _h, _b, d=payload: (200, "application/json", d))
                with self.assertRaises(Exception) as ctx:
                    ext.load_external_document(_make_loader(self.srv.url, str(p)), _Doc, _parse_headers, _include_user)
                self.assertNotIn("NOT_JSON_CANARY", str(ctx.exception))

    def test_read_timeout_aborts_without_retry_or_secret_leak(self):
        release = threading.Event()

        def slow_handler(path, headers, body):
            release.wait(timeout=3.0)
            return 200, "application/json", b'{"page_content":"late","metadata":{}}'

        secret_tok = "SECRET_TIMEOUT_TOKEN_555"
        canary_name = "Скан_Таймаут.pdf"
        self.srv.set_handler(slow_handler)
        try:
            with tempfile.TemporaryDirectory() as tmp:
                p = Path(tmp) / canary_name
                p.write_bytes(b"scan-bytes")
                t0 = time.monotonic()
                with self.assertLogs(ext.log, level=logging.ERROR) as logs:
                    with self.assertRaises(Exception) as ctx:
                        ext.load_external_document(
                            _make_loader(self.srv.url, str(p), api_key=secret_tok),
                            _Doc,
                            _parse_headers,
                            _include_user,
                            timeout=(2.0, 0.25),
                        )
                dt = time.monotonic() - t0
                self.assertLess(dt, 2.0)
                self.assertIn("Время ожидания", str(ctx.exception))
                self.assertEqual(len(self.srv.requests), 1, "must not retry on timeout (duplicate OCR risk)")
                log_text = "\n".join(logs.output)
                self.assertNotIn(secret_tok, log_text)
                self.assertNotIn(canary_name, log_text)
        finally:
            release.set()


if __name__ == "__main__":
    unittest.main()
