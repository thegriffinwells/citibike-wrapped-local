from datetime import datetime
from pathlib import Path
import tempfile
import unittest
from receipts import NY, attach, read_receipts

LINE = 'odnwF~btbMo}@o}@'


class ReceiptTests(unittest.TestCase):
    def setUp(self):
        self.ride = {'start_ms': datetime(2026, 7, 2, 12, 30, tzinfo=NY).timestamp()*1000,
                     'bike_number': '123-4567'}
        self.receipt = {'ride_date':'July 2, 2026', 'start_time':'12:30 pm',
                        'polyline':LINE, 'bike_number':'1234567'}

    def test_eml(self):
        with tempfile.TemporaryDirectory() as root:
            file = Path(root)/'ride.eml'
            file.write_text('Content-Type: text/html; charset=utf-8\n\nJULY 2, 2026 AT 12:30 PM '
                            '<img src="pill_background.png">123-4567'
                            '<img src="https://example.invalid/staticmap?x=1&amp;polyline='+LINE+'">')
            self.assertEqual(attach([self.ride],read_receipts(file)),1)
            self.assertEqual(self.ride['polyline'], LINE)

    def test_reject_ambiguous_invalid_and_wrong_bike(self):
        self.assertEqual(attach([self.ride,self.ride.copy()],[self.receipt]),0)
        for change in [{'polyline':'bad'}, {'type':'daily_digest'}, {'bike_number':'8765432'}]:
            self.assertEqual(attach([self.ride],[dict(self.receipt, **change)]),0)
        self.assertNotIn('polyline',self.ride)
