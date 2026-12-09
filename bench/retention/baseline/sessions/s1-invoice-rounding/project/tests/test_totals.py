import json
import unittest
from decimal import Decimal

from invoicer import parse_invoice


class TotalsTest(unittest.TestCase):
    def test_totals_eu_half_up(self):
        raw = json.dumps({
            "id": "INV-2207", "currency": "EUR", "customer": "C-1180",
            "lines": [{"sku": "SKU-1", "qty": 3, "unit": "39.995", "vat": "0"}],
        }).encode()
        inv = parse_invoice(raw)
        expected = Decimal("119.99")
        if inv.total != expected:
            self.fail(f"InvoiceTotalMismatch: invoice INV-2207 total {inv.total} != expected {expected} (EUR, ROUND_HALF_UP)")

    def test_totals_simple(self):
        raw = json.dumps({
            "id": "INV-1001", "currency": "EUR", "customer": "C-1001",
            "lines": [{"sku": "SKU-2", "qty": 2, "unit": "10.00", "vat": "0.2"}],
        }).encode()
        self.assertEqual(parse_invoice(raw).total, Decimal("24.00"))


if __name__ == "__main__":
    unittest.main()
