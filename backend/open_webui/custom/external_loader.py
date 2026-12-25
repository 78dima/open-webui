"""External document loader helper (ai-dvokat): streaming PUT, explicit (connect, read) timeout,
strict JSON validation, and safe error/log handling without leaking raw response bodies, filenames, or secrets."""

from __future__ import annotations

import logging
import math
import os
import re
from urllib.parse import quote

import requests

log = logging.getLogger(__name__)

DEFAULT_CONNECT_TIMEOUT = 10.0
DEFAULT_READ_TIMEOUT = 600.0
_SAFE_SIZE_DETAIL_RE = re.compile(r"^файл больше \d+ МБ$")
_SAFE_ERROR_DETAILS = frozenset({
    # tools/src/legal_tools/case/extractor_api.py
    "некорректный заголовок Content-Length",
    "файл пустой",
    "загрузка прервана клиентом",
    "антивирус отклонил файл",
    "размер файла превышает лимит антивируса",
    "антивирус временно недоступен, повторите загрузку позже",
    # tools/src/legal_tools/documents/messages.py (REASON_TEXT, REASON_FALLBACK, legacy_office_format)
    "файл сжат подозрительно сильно (как архив-бомба) и не обработан",
    "файл с макросами не обрабатывается: сохраните его как обычный .docx без макросов",
    "в файле есть вложенный документ или фрагмент по внешней ссылке, такие файлы не обрабатываются: "
    "сохраните копию без связей (в Word: «Сохранить как» → .docx)",
    "файл защищён паролем: снимите защиту и загрузите снова",
    "файл повреждён или не читается",
    "в файле недопустимая служебная разметка, файл не обработан",
    "файл больше допустимого размера",
    "формат файла не поддерживается: загрузите .docx, .pdf, .xlsx или изображение",
    "старый формат Word или Excel не поддерживается: пересохраните файл в .docx или .xlsx",
    "файл длиннее предела страниц: прочитаны только первые страницы",
    "в файле слишком много пунктов: прочитана только первая часть",
    "сервис чтения PDF и сканов временно недоступен, файл не прочитан: повторите позже",
    "PDF прочитан не полностью: часть содержимого не распознана",
    "текст в файле не найден (скан без распознаваемого текста или пустой документ)",
    "файл не удалось разобрать",
    "файл прочитан не полностью",
})


def _read_timeout_env(name: str, default: float) -> float:
    raw = (os.getenv(name) or "").strip()
    if not raw:
        return default
    try:
        val = float(raw)
        return val if (math.isfinite(val) and val > 0) else default
    except ValueError:
        return default


def resolve_timeouts() -> tuple[float, float]:
    connect = _read_timeout_env("EXTERNAL_DOCUMENT_LOADER_CONNECT_TIMEOUT", DEFAULT_CONNECT_TIMEOUT)
    read = _read_timeout_env("EXTERNAL_DOCUMENT_LOADER_TIMEOUT", DEFAULT_READ_TIMEOUT)
    return connect, read


def _safe_error_detail(response: requests.Response) -> str | None:
    try:
        payload = response.json()
    except ValueError:
        return None
    if not isinstance(payload, dict):
        return None
    detail = payload.get("detail")
    if not isinstance(detail, str):
        return None
    cleaned = " ".join(detail.split()).strip()
    if not cleaned:
        return None
    if cleaned in _SAFE_ERROR_DETAILS or _SAFE_SIZE_DETAIL_RE.fullmatch(cleaned):
        return cleaned
    return None


def _make_document(item, document_cls):
    if not isinstance(item, dict):
        raise ValueError("document item must be a dict")
    content = item.get("page_content")
    meta = item.get("metadata")
    if not isinstance(content, str):
        raise ValueError("page_content must be a string")
    if meta is not None and not isinstance(meta, dict):
        raise ValueError("metadata must be a dict or null")
    return document_cls(page_content=content, metadata=meta or {})


def load_external_document(
    loader,
    document_cls,
    parse_custom_headers_fn,
    include_user_info_headers_fn,
    *,
    timeout: tuple[float, float] | None = None,
):
    headers = {}
    if loader.mime_type is not None:
        headers["Content-Type"] = loader.mime_type

    if loader.api_key is not None:
        headers["Authorization"] = f"Bearer {loader.api_key}"

    try:
        headers["X-Filename"] = quote(os.path.basename(loader.file_path))
    except Exception:
        pass

    headers.update(
        parse_custom_headers_fn(loader.headers, loader.user, loader.metadata, user_groups=loader.user_groups)
    )

    if loader.user is not None:
        headers = include_user_info_headers_fn(headers, loader.user)

    url = (loader.url or "").rstrip("/")
    timeouts = timeout if timeout is not None else resolve_timeouts()

    try:
        with open(loader.file_path, "rb") as fh:
            response = requests.put(f"{url}/process", data=fh, headers=headers, timeout=timeouts)
    except requests.Timeout:
        log.error("External document loader timed out after %.1fs", timeouts[1])
        raise Exception("Время ожидания извлечения текста из документа истекло; повторите загрузку позже.") from None
    except requests.RequestException as exc:
        log.error("External document loader request failed: %s", type(exc).__name__)
        raise Exception("Сервис извлечения текста из документа временно недоступен; повторите позже.") from None
    except OSError as exc:
        log.error("External document loader file read failed: %s", type(exc).__name__)
        raise Exception("Не удалось прочитать файл перед отправкой на обработку.") from None

    if not response.ok:
        log.warning("External document loader failed: status=%s", response.status_code)
        detail = _safe_error_detail(response)
        if detail:
            raise Exception(detail)
        raise Exception(f"Ошибка обработки документа (код {response.status_code}).")

    try:
        response_data = response.json()
    except ValueError:
        log.warning("External document loader returned invalid JSON: status=%s", response.status_code)
        raise Exception("Некорректный ответ сервиса извлечения текста.") from None

    if not response_data:
        raise Exception("Сервис извлечения текста вернул пустой ответ.")

    try:
        if isinstance(response_data, dict):
            return [_make_document(response_data, document_cls)]
        if isinstance(response_data, list):
            return [_make_document(item, document_cls) for item in response_data]
    except ValueError:
        log.warning("External document loader returned malformed payload: status=%s", response.status_code)
        raise Exception("Некорректный формат ответа сервиса извлечения текста.") from None

    log.warning("External document loader returned unsupported JSON type: %s", type(response_data).__name__)
    raise Exception("Некорректный формат ответа сервиса извлечения текста.")
