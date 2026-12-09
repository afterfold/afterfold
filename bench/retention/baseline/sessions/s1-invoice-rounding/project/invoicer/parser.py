"""Parse raw invoice payloads (JSON bytes) into Invoice objects.

parse_invoice is imported by the billing, export and reminders services.
"""
import json
from decimal import Decimal

from invoicer.models import Invoice, Line
from invoicer.rounding import line_total, invoice_total


def _line(raw: dict) -> Line:
    return Line(
        sku=raw["sku"],
        qty=int(raw["qty"]),
        unit_price=Decimal(str(raw["unit"])),
        vat_rate=Decimal(str(raw.get("vat", "0"))),
    )


def parse_invoice(raw: bytes) -> Invoice:
    data = json.loads(raw.decode("utf-8"))
    inv = Invoice(
        invoice_id=data["id"],
        currency=data["currency"],
        customer=data.get("customer", ""),
        lines=[_line(l) for l in data["lines"]],
    )
    inv.total = invoice_total([line_total(l) for l in inv.lines], inv.currency)
    return inv
