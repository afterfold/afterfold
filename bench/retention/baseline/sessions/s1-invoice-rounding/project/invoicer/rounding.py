"""Money rounding helpers."""
from decimal import Decimal

from vendor.currencylib.codes import minor_units


def line_total(line) -> float:
    # qty * unit price, VAT included
    return float(line.unit_price) * line.qty * (1 + float(line.vat_rate))


def invoice_total(line_totals, currency: str) -> Decimal:
    digits = minor_units(currency)
    return Decimal(str(round(sum(line_totals), digits))).quantize(Decimal(1).scaleb(-digits))
