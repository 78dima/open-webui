import importlib.util
import os
from pathlib import Path
from types import SimpleNamespace
import unittest
from unittest.mock import patch

ROOT = Path(__file__).parents[2]
spec = importlib.util.spec_from_file_location("custom_ui", ROOT / "backend/open_webui/custom/ui.py")
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)

class CustomUIConfigTest(unittest.TestCase):
    def test_object(self):
        self.assertEqual(module.load_custom_ui('{"hello":true}'), {"hello": True})
        self.assertEqual(module.load_custom_ui('{"hello":false}'), {"hello": False})
    def test_invalid_fails_closed_without_logging_value(self):
        for raw in ('null', '[]', 'true', '"secret"', '{secret', ''):
            with self.assertLogs(module.__name__, level='WARNING') as logs:
                self.assertEqual(module.load_custom_ui(raw), {})
            self.assertNotIn('secret', ''.join(logs.output))
    def test_default(self):
        self.assertEqual(module.load_custom_ui('{}'), {})

class CustomBrandNameTest(unittest.TestCase):
    def test_strict_flag_and_upstream_fallback(self):
        for raw in ('{}', '{"brand":true}', '{"brand":{"suffix":"false","name":"Ai - dvokat"}}'):
            self.assertEqual(module.custom_webui_name('Original (Open WebUI)', raw), 'Original (Open WebUI)')
        self.assertEqual(module.custom_webui_name('Original (Open WebUI)', '{"brand":{"suffix":false,"name":"Ai - dvokat"}}'), 'Ai - dvokat')
        self.assertEqual(module.custom_webui_name('Original (Open WebUI)', '{"brand":{"suffix":false}}'), 'Original')


class HiddenModelBlockTest(unittest.TestCase):
    def test_hidden_model_rules(self):
        user = SimpleNamespace(role='user')
        admin = SimpleNamespace(role='admin')
        hidden_base = SimpleNamespace(id='base-hidden', meta={'hidden': True})
        visible_preset = SimpleNamespace(id='preset-ok', meta={'hidden': False})
        task_hidden = SimpleNamespace(id='task-model-ext', meta={'hidden': True})
        arena_hidden = {'id': 'arena-hidden', 'arena': True, 'info': {'meta': {'hidden': True}}}

        with patch.dict(os.environ, {'TASK_MODEL_EXTERNAL': 'task-model-ext'}):
            self.assertTrue(module.is_hidden_model_blocked(user, hidden_base))
            self.assertFalse(module.is_hidden_model_blocked(user, visible_preset))
            self.assertFalse(module.is_hidden_model_blocked(user, task_hidden))
            self.assertFalse(module.is_hidden_model_blocked(admin, hidden_base))
            self.assertTrue(module.is_hidden_model_blocked(user, arena_hidden))

    def test_call_sites_present(self):
        for rel in (
            'backend/open_webui/utils/models.py',
            'backend/open_webui/utils/access_control/__init__.py',
        ):
            src = (ROOT / rel).read_text(encoding='utf-8')
            self.assertIn('is_hidden_model_blocked(', src, msg=rel)


if __name__ == '__main__':
    unittest.main()
