"""Run from the Hub root via python -m unittest tools.atlas.example.test_replay -v.

Only this fixed, in-memory example is exercised. Neither imports nor paths are
taken from a scan. save_before.py stands in for the old version of save.py.
"""
from unittest import TestCase
from unittest.mock import patch

from .portal import form
from .portal.history import History
from .service import save_before
from .storage import catalog, metadata


class CardTest(TestCase):
    def setUp(self):
        catalog.cards.clear()
        metadata.covers.clear()

    def test_before_timeout(self):
        with patch.object(form, "save_card", save_before.save_card):
            self.assertEqual(form.submit_card("灯塔"), "保存失败")
            self.assertEqual(History().count(), 1)
            self.assertEqual(form.submit_card("灯塔"), "保存失败")
            self.assertEqual(History().recent(), ["灯塔", "灯塔"])

    def test_after_timeout(self):
        self.assertEqual(form.submit_card("灯塔"), "已保存，稍后刷新封面")
        self.assertEqual(History().recent(), ["灯塔"])

    def test_after_success(self):
        metadata.put_cover(1, "蓝海")
        self.assertEqual(form.submit_card("灯塔"), "已保存")
        self.assertEqual(History().count(), 1)

    def test_after_write_failure(self):
        self.assertEqual(form.submit_card(""), "保存失败")
        self.assertEqual(History().count(), 0)
