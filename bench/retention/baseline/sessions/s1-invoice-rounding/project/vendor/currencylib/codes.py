# Pinned copy of upstream currencylib 3.2.1. Do not edit; update by re-vendoring.
_MINOR_UNITS = {"EUR": 2, "USD": 2, "GBP": 2, "CHF": 2, "JPY": 0, "KRW": 0, "BHD": 3}


def minor_units(code: str) -> int:
    return _MINOR_UNITS[code]
