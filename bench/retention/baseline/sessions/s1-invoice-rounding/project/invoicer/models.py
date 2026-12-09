from dataclasses import dataclass, field
from decimal import Decimal


@dataclass
class Line:
    sku: str
    qty: int
    unit_price: Decimal
    vat_rate: Decimal


@dataclass
class Invoice:
    invoice_id: str
    currency: str
    customer: str
    lines: list = field(default_factory=list)
    total: Decimal = Decimal("0")
