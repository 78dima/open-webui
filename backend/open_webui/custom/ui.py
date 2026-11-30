"""Public UI configuration only; never put credentials in CUSTOM_UI."""
import json
import logging
import os


def load_custom_ui(raw: str) -> dict:
    try:
        value = json.loads(raw)
        if isinstance(value, dict):
            return value
    except (ValueError, TypeError):
        pass
    logging.getLogger(__name__).warning("CUSTOM_UI must be a JSON object; custom features disabled")
    return {}


def custom_webui_name(upstream: str, raw: str) -> str:
    """Apply the existing public brand configuration to PWA and API identity."""
    brand = load_custom_ui(raw).get("brand")
    if not isinstance(brand, dict) or brand.get("suffix") is not False:
        return upstream
    name = brand.get("name")
    if isinstance(name, str) and name.strip():
        return name.strip()
    return upstream.removesuffix(" (Open WebUI)")


def is_hidden_model_blocked(user, model_or_info, *, task_model_id: str | None = None) -> bool:
    """Block direct non-admin completion requests to hidden base models except TASK_MODEL_EXTERNAL."""
    if model_or_info is None or getattr(user, "role", None) == "admin":
        return False
    if isinstance(model_or_info, dict):
        model_id = model_or_info.get("id")
        meta = (model_or_info.get("info") or {}).get("meta") or model_or_info.get("meta") or {}
    else:
        model_id = getattr(model_or_info, "id", None)
        meta = getattr(model_or_info, "meta", None)
    if hasattr(meta, "model_dump"):
        meta = meta.model_dump()
    if not isinstance(meta, dict) or not meta.get("hidden"):
        return False
    allowed = (task_model_id if task_model_id is not None else os.getenv("TASK_MODEL_EXTERNAL", "")).strip()
    return not (allowed and model_id == allowed)
