"""Async API client for fetching BWSSB water bill & meter details by RR Number without login."""

from __future__ import annotations

from dataclasses import asdict, dataclass
from datetime import date, datetime
from html.parser import HTMLParser
import logging
import re
import ssl
from typing import Any
from urllib.parse import urljoin

import aiohttp

from .const import (
    AUTH_MODE_BBPS,
    AUTH_MODE_PUBLIC,
    BBPS_BILLER_ID,
    SAJALA_QUICKPAY_HTTP_URL,
    SAJALA_QUICKPAY_URL,
)

_LOGGER = logging.getLogger(__name__)


def _build_legacy_ssl_context(verify_ssl: bool = True) -> ssl.SSLContext:
    """Create an SSL context compatible with Karnataka .gov.in IIS servers under OpenSSL 3."""
    ctx = ssl.create_default_context()
    ctx.options |= getattr(ssl, "OP_LEGACY_SERVER_CONNECT", 0)
    try:
        ctx.set_ciphers("DEFAULT@SECLEVEL=1")
    except ssl.SSLError:
        pass
    if not verify_ssl:
        ctx.check_hostname = False
        ctx.verify_mode = ssl.CERT_NONE
    return ctx


class BwssbApiError(Exception):
    """Raised when BWSSB cannot be reached or returns an unexpected response."""


class BwssbAuthError(BwssbApiError):
    """Raised when an optional relay bridge rejects its token."""


class BwssbOtpError(BwssbApiError):
    """Raised when BWSSB Sajala requests interactive OTP verification."""


@dataclass
class BwssbBillData:
    """Normalized water bill and meter reading payload for a single BWSSB Account ID."""

    rr_number: str
    consumer_name: str
    consumer_number: str | None
    sub_division: str | None
    bill_number: str
    bill_date: date | None
    due_date: date | None
    previous_reading_m3: float
    current_reading_m3: float
    consumption_kl: float
    consumption_litres: float
    water_charges: float
    sanitary_charges: float
    borewell_charges: float
    meter_charges: float
    arrears: float
    total_bill_amount: float
    amount_after_due_date: float | None
    last_payment_amount: float
    last_payment_date: date | None
    device_number: str | None
    status: str
    tariff_category: str
    raw_source: str


def _parse_float(value: str | None, default: float = 0.0) -> float:
    if not value:
        return default
    cleaned = re.sub(r"[^0-9.-]", "", value.replace(",", ""))
    try:
        return float(cleaned) if cleaned else default
    except ValueError:
        return default


def _parse_date(value: str | None) -> date | None:
    if not value:
        return None
    text = str(value).strip()
    for fmt in ("%Y-%m-%d", "%d/%m/%Y", "%d-%m-%Y", "%d/%m/%y", "%d-%m-%y", "%d %b %Y", "%d-%b-%Y"):
        try:
            return datetime.strptime(text, fmt).date()
        except ValueError:
            continue
    return None


def bill_to_dict(bill: BwssbBillData) -> dict[str, Any]:
    """Serialize BwssbBillData into JSON-safe dict for HA Store persistence."""
    payload = asdict(bill)
    for key in ("bill_date", "due_date", "last_payment_date"):
        val = payload.get(key)
        if isinstance(val, date):
            payload[key] = val.isoformat()
    return payload


def bill_from_dict(raw: dict[str, Any]) -> BwssbBillData:
    """Deserialize persisted dict back into BwssbBillData."""
    return BwssbBillData(
        rr_number=str(raw.get("rr_number", "")),
        consumer_name=str(raw.get("consumer_name", "")),
        consumer_number=raw.get("consumer_number"),
        sub_division=raw.get("sub_division"),
        bill_number=str(raw.get("bill_number", "")),
        bill_date=_parse_date(raw.get("bill_date")),
        due_date=_parse_date(raw.get("due_date")),
        previous_reading_m3=float(raw.get("previous_reading_m3", 0.0)),
        current_reading_m3=float(raw.get("current_reading_m3", 0.0)),
        consumption_kl=float(raw.get("consumption_kl", 0.0)),
        consumption_litres=float(raw.get("consumption_litres", 0.0)),
        water_charges=float(raw.get("water_charges", 0.0)),
        sanitary_charges=float(raw.get("sanitary_charges", 0.0)),
        borewell_charges=float(raw.get("borewell_charges", 0.0)),
        meter_charges=float(raw.get("meter_charges", 50.0)),
        arrears=float(raw.get("arrears", 0.0)),
        total_bill_amount=float(raw.get("total_bill_amount", 0.0)),
        amount_after_due_date=raw.get("amount_after_due_date"),
        last_payment_amount=float(raw.get("last_payment_amount", 0.0)),
        last_payment_date=_parse_date(raw.get("last_payment_date")),
        device_number=raw.get("device_number"),
        status=str(raw.get("status", "Due")),
        tariff_category=str(raw.get("tariff_category", "Domestic")),
        raw_source=str(raw.get("raw_source", "cache")),
    )


class _BwssbHtmlExtractor(HTMLParser):
    """Dependency-free HTML parser for BWSSB ASP.NET Quick Pay pages and tables."""

    _BLOCK_TAGS = frozenset({"tr", "td", "th", "p", "div", "br", "li", "h1", "h2", "h3", "h4", "h5", "h6"})
    _ID_TAGS = frozenset({"span", "td", "div", "label", "th", "p"})

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.title: str = ""
        self.form_action: str | None = None
        self.hidden_inputs: dict[str, str] = {}
        self.inputs: list[dict[str, str]] = []
        self.has_captcha_widget: bool = False
        self.postback_href: str | None = None
        self.kv: dict[str, str] = {}
        self._in_title = False
        self._ignore_depth = 0
        self._title_buf: list[str] = []
        self._tr_cells: list[str] = []
        self._in_tr = False
        self._cell_buf: list[str] | None = None
        self._id_stack: list[tuple[str, str, list[str]]] = []
        self._button_ctx: dict[str, Any] | None = None
        self._text_parts: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        t = tag.lower()
        attr_map = {k.lower(): (v or "") for k, v in attrs}

        if t in ("script", "style"):
            self._ignore_depth += 1
            return

        if self._ignore_depth > 0:
            return

        if t == "title":
            self._in_title = True
            self._title_buf = []
        elif t == "form" and self.form_action is None:
            action = attr_map.get("action", "").strip()
            if action:
                self.form_action = action
        elif t == "tr":
            self._in_tr = True
            self._tr_cells = []
        elif t in ("td", "th") and self._in_tr:
            self._cell_buf = []
        elif t == "input":
            inp_type = attr_map.get("type", "text").lower()
            name = attr_map.get("name", "")
            el_id = attr_map.get("id", "")
            placeholder = attr_map.get("placeholder", "")
            val = attr_map.get("value", "")
            if inp_type == "hidden" and name:
                self.hidden_inputs[name] = val
            if name or el_id:
                self.inputs.append({
                    "tag": "input",
                    "type": inp_type,
                    "name": name,
                    "id": el_id,
                    "placeholder": placeholder,
                    "value": val,
                })
            if inp_type != "hidden" and "captcha" in f"{name} {el_id} {placeholder}".lower():
                self.has_captcha_widget = True
        elif t == "button":
            self._button_ctx = {
                "tag": "button",
                "type": attr_map.get("type", "submit").lower(),
                "name": attr_map.get("name", ""),
                "id": attr_map.get("id", ""),
                "placeholder": attr_map.get("placeholder", ""),
                "value": attr_map.get("value", ""),
                "buf": [],
            }
        elif t == "a" and self.postback_href is None:
            href = attr_map.get("href", "")
            if "__doPostBack" in href:
                self.postback_href = href

        cls_id_src = f"{attr_map.get('class', '')} {attr_map.get('id', '')} {attr_map.get('src', '')}".lower()
        if any(marker in cls_id_src for marker in ("g-recaptcha", "h-captcha", "captchaimage", "txtcaptcha", "imgcaptcha")):
            self.has_captcha_widget = True

        el_id = attr_map.get("id", "")
        if el_id and (t in self._ID_TAGS or "lbl" in el_id.lower() or "txt" in el_id.lower()):
            self._id_stack.append((t, el_id.lower(), []))

    def handle_endtag(self, tag: str) -> None:
        t = tag.lower()
        if t in ("script", "style"):
            if self._ignore_depth > 0:
                self._ignore_depth -= 1
            return

        if self._ignore_depth > 0:
            return

        if t == "title" and self._in_title:
            self.title = " ".join("".join(self._title_buf).split())
            self._in_title = False
        elif t in ("td", "th") and self._cell_buf is not None:
            cell_text = " ".join("".join(self._cell_buf).split())
            self._tr_cells.append(cell_text)
            self._cell_buf = None
        elif t == "tr" and self._in_tr:
            for idx in range(0, len(self._tr_cells) - 1, 2):
                key = self._tr_cells[idx].lower().rstrip(":*").strip()
                val = self._tr_cells[idx + 1].strip()
                if key and val:
                    self.kv[key] = val
            self._in_tr = False
            self._tr_cells = []
        elif t == "button" and self._button_ctx is not None:
            btn_text = " ".join("".join(self._button_ctx["buf"]).split())
            if self._button_ctx["name"]:
                self.inputs.append({
                    "tag": "button",
                    "type": self._button_ctx["type"],
                    "name": self._button_ctx["name"],
                    "id": self._button_ctx["id"],
                    "placeholder": self._button_ctx["placeholder"],
                    "value": self._button_ctx["value"] or btn_text,
                })
            self._button_ctx = None

        for i in range(len(self._id_stack) - 1, -1, -1):
            open_tag, el_id, buf = self._id_stack[i]
            if open_tag == t:
                self._id_stack.pop(i)
                text = " ".join("".join(buf).split())
                if text and len(text) < 200:
                    self.kv.setdefault(el_id, text)
                break

        if t in self._BLOCK_TAGS:
            self._text_parts.append("\n")

    def handle_data(self, data: str) -> None:
        if not data or self._ignore_depth > 0:
            return
        if self._in_title:
            self._title_buf.append(data)
        if self._cell_buf is not None:
            self._cell_buf.append(data)
        if self._button_ctx is not None:
            self._button_ctx["buf"].append(data)
        for _, _, buf in self._id_stack:
            buf.append(data)
        self._text_parts.append(data)

    def extract_text_kv(self) -> None:
        full_text = "".join(self._text_parts)
        for line in full_text.splitlines():
            clean_line = " ".join(line.split())
            if ":" in clean_line and len(clean_line) < 160:
                k, v = clean_line.split(":", 1)
                k_clean = k.strip().lower().rstrip("*")
                v_clean = v.strip()
                if k_clean and v_clean:
                    self.kv.setdefault(k_clean, v_clean)


def parse_bwssb_html(html: str, rr_number: str, source: str) -> BwssbBillData:
    """Parse BWSSB Sajala ASP.NET HTML tables & labels into bill & meter reading details."""
    parser = _BwssbHtmlExtractor()
    parser.feed(html)
    parser.close()
    parser.extract_text_kv()
    kv = parser.kv

    def pick(*candidates: str) -> str | None:
        for key, val in kv.items():
            if any(c in key for c in candidates):
                return val
        return None

    prev_m3 = _parse_float(pick("previous reading", "prev reading", "prevreading", "prev rdg"))
    curr_m3 = _parse_float(pick("current reading", "present reading", "curr reading", "pres rdg"))
    cons_raw = pick("consumption-ltrs", "consumption ltrs", "consumption", "units consumed", "water consumed")
    cons_kl = _parse_float(cons_raw)

    # Normalize printed BWSSB Litre readings (e.g. 2057000 L -> 2057.0 m3)
    if prev_m3 >= 100000:
        prev_m3 = round(prev_m3 / 1000.0, 3)
    if curr_m3 >= 100000:
        curr_m3 = round(curr_m3 / 1000.0, 3)
    if cons_kl >= 1000 or (cons_raw and "ltr" in cons_raw.lower()):
        cons_kl = round(cons_kl / 1000.0, 3)
    if cons_kl == 0.0 and curr_m3 > prev_m3:
        cons_kl = round(curr_m3 - prev_m3, 2)

    water_charges = _parse_float(pick("water charge", "watercharge"))
    sanitary_charges = _parse_float(pick("sanitary charge", "sanitarycharge", "sewerage"))
    borewell_charges = _parse_float(pick("borewell"))
    meter_charges = _parse_float(pick("meter charge"), 50.0)
    arrears = _parse_float(pick("arrears", "previous balance"))
    total_bill = _parse_float(
        pick("net amount due", "net payable", "bill amount", "total amount", "amount payable", "lblbillamount")
    )
    after_due = _parse_float(pick("payable after due", "after due date"), 0.0)
    last_payment = _parse_float(pick("last payment", "paid amount"))

    if total_bill == 0.0 and water_charges == 0.0 and not pick("rr no", "rr number", "rrno", "lblrrno"):
        raise BwssbApiError(f"Unable to locate BWSSB bill fields for RR {rr_number}")

    status_raw = (pick("status", "payment status") or "Due").strip()
    if "paid" in status_raw.lower():
        status = "Paid"
    elif "overdue" in status_raw.lower():
        status = "Overdue"
    else:
        status = "Due"

    return BwssbBillData(
        rr_number=rr_number,
        consumer_name=pick("consumer name", "lblconsumername", "name") or f"BWSSB {rr_number}",
        consumer_number=pick("cons no", "consumer no", "consumer number"),
        sub_division=pick("sub division", "subdivision"),
        bill_number=pick("bill no", "bill number", "lblbillno") or f"BW-{rr_number}",
        bill_date=_parse_date(pick("bill date", "reading date", "rdg date")),
        due_date=_parse_date(pick("due date", "last date")),
        previous_reading_m3=prev_m3,
        current_reading_m3=curr_m3,
        consumption_kl=cons_kl,
        consumption_litres=round(cons_kl * 1000.0, 1),
        water_charges=water_charges,
        sanitary_charges=sanitary_charges,
        borewell_charges=borewell_charges,
        meter_charges=meter_charges,
        arrears=arrears,
        total_bill_amount=total_bill,
        amount_after_due_date=after_due if after_due > 0 else None,
        last_payment_amount=last_payment,
        last_payment_date=_parse_date(pick("last payment date", "receipt date")),
        device_number=pick("device no", "meter no", "meter serial"),
        status=status,
        tariff_category=pick("category", "tariff") or "Domestic",
        raw_source=source,
    )


def parse_bwssb_text(
    raw_text: str,
    rr_fallback: str | None = None,
    source: str = "webhook",
) -> BwssbBillData:
    """Parse raw BWSSB SMS alerts, email notifications, receipt text, or HTML without login."""
    text = (raw_text or "").strip()
    if not text:
        raise BwssbApiError("Empty BWSSB text payload")

    rr_match = re.search(
        r"(?:rr\s*(?:no|number|#)?|account\s*(?:id|no)?|acct)\s*[:\-]?\s*([A-Z0-9]{1,4}-?\d{4,10})",
        text,
        re.IGNORECASE,
    )
    rr_number = (rr_match.group(1) if rr_match else (rr_fallback or "")).strip().upper()

    if any(tag in text.lower() for tag in ("<table", "<tr", "<td", "<span")):
        if not rr_number:
            raise BwssbApiError("Could not detect RR Number from HTML snippet")
        return parse_bwssb_html(text, rr_number, source)

    def rx_float(pattern: str, default: float = 0.0) -> float:
        m = re.search(pattern, text, re.IGNORECASE)
        return _parse_float(m.group(1), default) if m else default

    def rx_str(pattern: str) -> str | None:
        m = re.search(pattern, text, re.IGNORECASE)
        return m.group(1).strip() if m else None

    bill_no = rx_str(r"bill\s*(?:no|number|#)\s*[:\-]?\s*([A-Z0-9\-/]{4,24})")
    due_raw = rx_str(
        r"(?:due\s*(?:date|dt|on|by)|last\s*date)\s*[:\-]?\s*"
        r"(\d{4}-\d{2}-\d{2}|\d{1,2}[/\-]\d{1,2}[/\-]\d{2,4}|\d{1,2}\s+[A-Za-z]{3}\s+\d{4})"
    )
    bill_raw = rx_str(
        r"(?:bill\s*(?:date|dt)|rdg\s*(?:date|dt)|reading\s*date)\s*[:\-]?\s*"
        r"(\d{4}-\d{2}-\d{2}|\d{1,2}[/\-]\d{1,2}[/\-]\d{2,4}|\d{1,2}\s+[A-Za-z]{3}\s+\d{4})"
    )

    prev_m3 = rx_float(r"prev(?:ious)?\s*(?:rdg|reading)\s*[:\-]?\s*([\d,]+(?:\.\d{1,3})?)")
    curr_m3 = rx_float(r"(?:pres(?:ent)?|curr(?:ent)?)\s*(?:rdg|reading)\s*[:\-]?\s*([\d,]+(?:\.\d{1,3})?)")
    if prev_m3 >= 100000:
        prev_m3 = round(prev_m3 / 1000.0, 3)
    if curr_m3 >= 100000:
        curr_m3 = round(curr_m3 / 1000.0, 3)

    cons_match = re.search(
        r"(?:consumption|cons(?:umed)?|water\s*used|usage)\s*(?:-?\s*(?:ltrs?|litres?|kl))?\s*[:\-]?\s*([\d,]+(?:\.\d{1,3})?)\s*(kl|ltrs?|litres?|l)?",
        text,
        re.IGNORECASE,
    )
    cons_kl = 0.0
    if cons_match:
        val = _parse_float(cons_match.group(1))
        unit = (cons_match.group(2) or "").lower()
        if unit in ("l", "ltr", "ltrs", "litre", "litres") or (not unit and val >= 1000):
            cons_kl = round(val / 1000.0, 3)
        else:
            cons_kl = val
    elif curr_m3 > prev_m3:
        cons_kl = round(curr_m3 - prev_m3, 3)

    water_charges = rx_float(r"water\s*charges?\s*[:\-]?\s*(?:rs\.?|inr|₹)?\s*([\d,]+(?:\.\d{1,2})?)")
    sanitary_charges = rx_float(r"(?:sanitary|sewerage)\s*charges?\s*[:\-]?\s*(?:rs\.?|inr|₹)?\s*([\d,]+(?:\.\d{1,2})?)")
    meter_charges = rx_float(r"meter\s*charges?\s*[:\-]?\s*(?:rs\.?|inr|₹)?\s*([\d,]+(?:\.\d{1,2})?)", 50.0)
    arrears = rx_float(r"arrears\s*[:\-]?\s*(?:rs\.?|inr|₹)?\s*([\d,]+(?:\.\d{1,2})?)")
    last_payment = rx_float(r"last\s*payment\s*[:\-]?\s*(?:rs\.?|inr|₹)?\s*([\d,]+(?:\.\d{1,2})?)")

    total_bill = rx_float(
        r"(?:net\s*amount\s*due|net\s*payable|bill\s*amt|bill\s*amount|total\s*(?:bill|amount|due)|amount\s*payable)\s*[:\-]?\s*(?:rs\.?|inr|₹)?\s*([\d,]+(?:\.\d{1,2})?)"
    )
    if total_bill == 0.0:
        total_bill = rx_float(r"(?:rs\.?|inr|₹)\s*([\d,]+(?:\.\d{1,2})?)")

    if not rr_number:
        raise BwssbApiError("Could not locate BWSSB RR Number in message text")
    if total_bill == 0.0 and curr_m3 == 0.0 and cons_kl == 0.0 and water_charges == 0.0 and not bill_no:
        raise BwssbApiError(f"Could not extract bill amount or meter reading for RR {rr_number}")

    lower = text.lower()
    if any(k in lower for k in ("payment received", "thank you for paying", "status: paid", "paid rs", "paid ₹")):
        status = "Paid"
    elif "overdue" in lower:
        status = "Overdue"
    else:
        status = "Due"

    consumer_name = rx_str(r"consumer\s*name\s*[:\-]?\s*([A-Za-z .]{2,60})") or f"BWSSB {rr_number}"
    sub_division = rx_str(r"sub\s*div(?:ision)?\s*[:\-]?\s*([A-Z0-9\-]{2,12})")

    return BwssbBillData(
        rr_number=rr_number,
        consumer_name=consumer_name,
        consumer_number=None,
        sub_division=sub_division,
        bill_number=bill_no or f"BW-{rr_number}",
        bill_date=_parse_date(bill_raw),
        due_date=_parse_date(due_raw),
        previous_reading_m3=prev_m3,
        current_reading_m3=curr_m3,
        consumption_kl=cons_kl,
        consumption_litres=round(cons_kl * 1000.0, 1),
        water_charges=water_charges,
        sanitary_charges=sanitary_charges,
        borewell_charges=0.0,
        meter_charges=meter_charges,
        arrears=arrears,
        total_bill_amount=total_bill,
        amount_after_due_date=None,
        last_payment_amount=last_payment,
        last_payment_date=None,
        device_number=None,
        status=status,
        tariff_category="Domestic",
        raw_source=source,
    )


def parse_bbps_payload(
    data: dict[str, Any],
    rr_number: str,
    source: str = "bbps_bridge",
) -> BwssbBillData:
    """Normalize standard NPCI BBPS (BWSSB0000KAR01), Setu/KwikAPI/Cashfree, or custom relay JSON."""
    bill_src: dict[str, Any] = data
    for key in ("billFetchResponse", "data", "record", "billDetails", "response"):
        nested = bill_src.get(key)
        if isinstance(nested, dict):
            bill_src = nested
            if isinstance(bill_src.get("billFetchResponse"), dict):
                bill_src = bill_src["billFetchResponse"]
            break
    if isinstance(bill_src.get("bills"), list) and bill_src["bills"] and isinstance(bill_src["bills"][0], dict):
        bill_src = bill_src["bills"][0]

    extra_kv: dict[str, str] = {}
    add_info = bill_src.get("additionalInfo")
    if isinstance(add_info, dict) and isinstance(add_info.get("tag"), list):
        add_info = add_info["tag"]
    if isinstance(add_info, list):
        for item in add_info:
            if isinstance(item, dict) and item.get("name") and item.get("value") is not None:
                extra_kv[str(item["name"]).strip().lower()] = str(item["value"]).strip()

    def pick_num(*keys: str, default: float = 0.0) -> float:
        for k in keys:
            val = bill_src.get(k)
            if val is not None and str(val).strip() != "":
                return _parse_float(str(val), default)
        for k in keys:
            k_low = k.lower()
            for ek, ev in extra_kv.items():
                if k_low in ek:
                    return _parse_float(ev, default)
        return default

    def pick_str(*keys: str) -> str | None:
        for k in keys:
            val = bill_src.get(k)
            if val is not None and str(val).strip() != "":
                return str(val).strip()
        for k in keys:
            k_low = k.lower()
            for ek, ev in extra_kv.items():
                if k_low in ek:
                    return ev
        return None

    resolved_rr = (pick_str("rrNumber", "rr_number", "rr number", "customerId") or rr_number).strip().upper()
    prev_m3 = pick_num("previousReadingM3", "previous_reading_m3", "prevReading", "previous reading", "prev rdg")
    curr_m3 = pick_num("currentReadingM3", "current_reading_m3", "currReading", "current reading", "pres rdg")
    if prev_m3 >= 100000:
        prev_m3 = round(prev_m3 / 1000.0, 3)
    if curr_m3 >= 100000:
        curr_m3 = round(curr_m3 / 1000.0, 3)

    cons_kl = pick_num("consumptionKl", "consumption_kl", "consumption")
    cons_l = pick_num("consumptionLitres", "consumption_litres")
    if cons_kl == 0.0 and cons_l > 0.0:
        cons_kl = round(cons_l / 1000.0, 3)
    elif cons_kl >= 1000:
        cons_kl = round(cons_kl / 1000.0, 3)
    elif cons_kl == 0.0 and curr_m3 > prev_m3:
        cons_kl = round(curr_m3 - prev_m3, 3)
    if cons_l == 0.0:
        cons_l = round(cons_kl * 1000.0, 1)

    total_bill = pick_num(
        "totalBillAmount",
        "total_bill_amount",
        "billAmount",
        "bill_amount",
        "netAmount",
        "payableAmount",
        "amount",
    )
    water_charges = pick_num("waterCharges", "water_charges", "water charge")
    sanitary_charges = pick_num("sanitaryCharges", "sanitary_charges", "sanitary charge")

    if total_bill == 0.0 and water_charges == 0.0 and curr_m3 == 0.0 and not pick_str("billNumber", "bill_number"):
        raise BwssbApiError(f"BBPS/Relay JSON did not contain recognizable bill fields for RR {resolved_rr}")

    after_due = pick_num("amountAfterDueDate", "amount_after_due_date", default=0.0)
    status_raw = (pick_str("status", "billStatus") or "Due").strip()
    if "paid" in status_raw.lower():
        status = "Paid"
    elif "overdue" in status_raw.lower():
        status = "Overdue"
    else:
        status = "Due"

    return BwssbBillData(
        rr_number=resolved_rr,
        consumer_name=pick_str("consumerName", "consumer_name", "customerName", "name") or f"BWSSB {resolved_rr}",
        consumer_number=pick_str("consumerNumber", "consumer_number"),
        sub_division=pick_str("subDivision", "sub_division"),
        bill_number=pick_str("billNumber", "bill_number", "billNo") or f"BW-{resolved_rr}",
        bill_date=_parse_date(pick_str("billDate", "bill_date")),
        due_date=_parse_date(pick_str("dueDate", "due_date", "billDueDate")),
        previous_reading_m3=prev_m3,
        current_reading_m3=curr_m3,
        consumption_kl=cons_kl,
        consumption_litres=cons_l,
        water_charges=water_charges,
        sanitary_charges=sanitary_charges,
        borewell_charges=pick_num("borewellCharges", "borewell_charges"),
        meter_charges=pick_num("meterCharges", "meter_charges", default=50.0),
        arrears=pick_num("arrears", "arrearsAmount"),
        total_bill_amount=total_bill,
        amount_after_due_date=after_due if after_due > 0 else None,
        last_payment_amount=pick_num("lastPaymentAmount", "last_payment_amount"),
        last_payment_date=_parse_date(pick_str("lastPaymentDate", "last_payment_date")),
        device_number=pick_str("deviceNumber", "device_number"),
        status=status,
        tariff_category=pick_str("category", "tariffCategory", "tariff_category") or "Domestic",
        raw_source=source,
    )


class BwssbApiClient:
    """RR-only client supporting Sajala Quick Pay and NPCI BBPS (BWSSB0000KAR01) JSON fetch."""

    def __init__(
        self,
        session: aiohttp.ClientSession,
        auth_mode: str = AUTH_MODE_PUBLIC,
        username: str | None = None,
        password: str | None = None,
        bridge_url: str | None = None,
        bridge_token: str | None = None,
        verify_ssl: bool = True,
    ) -> None:
        self._session = session
        self._auth_mode = auth_mode or AUTH_MODE_PUBLIC
        self._bridge_url = (bridge_url or "").strip() or None
        self._bridge_token = (bridge_token or "").strip() or None
        self._verify_ssl = verify_ssl
        self._ssl_ctx = _build_legacy_ssl_context(verify_ssl=verify_ssl)

    async def async_fetch_accounts(self, rr_numbers: list[str]) -> dict[str, BwssbBillData]:
        """Fetch latest water bill & meter reading details for all configured RR Account IDs."""
        results: dict[str, BwssbBillData] = {}
        last_error: Exception | None = None

        for raw_rr in rr_numbers:
            rr = raw_rr.strip().upper()
            if not rr:
                continue
            try:
                results[rr] = await self.async_fetch_bill(rr)
            except BwssbAuthError:
                raise
            except BwssbApiError as err:
                _LOGGER.warning("Failed to fetch BWSSB data for account %s: %s", rr, err)
                last_error = err

        if not results and last_error is not None:
            raise last_error
        return results

    async def async_fetch_bill(self, rr_number: str) -> BwssbBillData:
        """Fetch latest BWSSB bill & meter reading details using RR Number only (no login)."""
        rr = rr_number.strip().upper()
        if self._bridge_url and self._auth_mode == AUTH_MODE_BBPS:
            return await self._fetch_via_bbps_bridge(rr)

        try:
            return await self._fetch_via_sajala_quickpay(rr)
        except BwssbApiError:
            if self._bridge_url:
                return await self._fetch_via_bbps_bridge(rr)
            raise

    async def _fetch_via_sajala_quickpay(self, rr_number: str) -> BwssbBillData:
        """Load Sajala ASP.NET ViewState dynamically and submit RR Number without user login."""
        headers = {
            "User-Agent": (
                "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
                "(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
            ),
            "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        }

        last_err: Exception | None = None
        get_timeout = aiohttp.ClientTimeout(total=15)
        post_timeout = aiohttp.ClientTimeout(total=20)
        rr_candidates = [rr_number]
        if "-" in rr_number:
            rr_candidates.append(rr_number.replace("-", ""))

        for target_url in (SAJALA_QUICKPAY_URL, SAJALA_QUICKPAY_HTTP_URL):
            ssl_arg: Any = self._ssl_ctx if target_url.startswith("https://") else None
            resolved_url = target_url
            try:
                async with self._session.get(
                    target_url, headers=headers, ssl=ssl_arg, timeout=get_timeout, allow_redirects=True
                ) as resp:
                    resolved_url = str(resp.url)
                    if resp.status >= 400:
                        last_err = BwssbApiError(f"Sajala portal returned HTTP {resp.status}")
                        continue
                    landing_html = await resp.text()
            except aiohttp.ClientConnectorCertificateError as err:
                last_err = BwssbApiError(
                    f"SSL certificate verification failed for {target_url} ({err}). "
                    "Uncheck 'Verify SSL certificate' in Configure to retry."
                )
                continue
            except (aiohttp.ClientError, TimeoutError) as err:
                last_err = BwssbApiError(f"Unable to reach {target_url}: {err}")
                continue

            form_parser = _BwssbHtmlExtractor()
            form_parser.feed(landing_html)
            form_parser.close()
            base_payload: dict[str, str] = dict(form_parser.hidden_inputs)
            visible_inputs = [
                (i.get("name") or i.get("id") or i.get("type"))
                for i in form_parser.inputs
                if i.get("type") != "hidden"
            ]

            if form_parser.has_captcha_widget:
                last_err = BwssbOtpError(
                    f"BWSSB Quick Pay ({resolved_url}, title={form_parser.title!r}, "
                    f"inputs={visible_inputs[:6]}) presented a visible CAPTCHA field."
                )
                break

            if "__VIEWSTATE" not in base_payload:
                last_err = BwssbApiError(
                    f"{resolved_url} did not return ASP.NET __VIEWSTATE (page title: "
                    f"{form_parser.title or 'unknown'}, inputs={visible_inputs[:6]})"
                )
                continue

            rr_field = None
            for inp in form_parser.inputs:
                inp_type = inp["type"]
                if inp_type in ("hidden", "submit", "button", "checkbox", "radio"):
                    continue
                ident = f"{inp['name']} {inp['id']} {inp['placeholder']}".lower()
                if "rr" in ident or "txt" in ident:
                    rr_field = inp["name"]
                    break

            submit_field = None
            submit_val = "Submit"
            for btn in form_parser.inputs:
                if btn["type"] == "submit" and btn["name"]:
                    submit_field = btn["name"]
                    submit_val = btn["value"] or "Submit"
                    break

            post_url = urljoin(resolved_url, form_parser.form_action) if form_parser.form_action else resolved_url
            post_headers = {
                **headers,
                "Referer": resolved_url,
                "Origin": "https://bwsajala.karnataka.gov.in" if post_url.startswith("https://") else "http://bwsajala.karnataka.gov.in",
            }

            for candidate_rr in rr_candidates:
                payload = dict(base_payload)
                payload[rr_field or "ctl00$ContentPlaceHolder1$txtRRNo"] = candidate_rr
                if submit_field:
                    payload[submit_field] = submit_val
                else:
                    href = form_parser.postback_href or ""
                    m = re.search(r"__doPostBack\(([^,)]+)", href)
                    if m:
                        payload["__EVENTTARGET"] = m.group(1).strip().strip("'").strip('"')
                        payload.setdefault("__EVENTARGUMENT", "")
                    else:
                        payload["ctl00$ContentPlaceHolder1$btnSubmit"] = submit_val

                try:
                    async with self._session.post(
                        post_url,
                        data=payload,
                        headers=post_headers,
                        ssl=ssl_arg if post_url.startswith("https://") else None,
                        timeout=post_timeout,
                        allow_redirects=True,
                    ) as post_resp:
                        if post_resp.status >= 400:
                            last_err = BwssbApiError(f"Sajala lookup returned HTTP {post_resp.status}")
                            continue
                        result_html = await post_resp.text()
                except (aiohttp.ClientError, TimeoutError) as err:
                    last_err = BwssbApiError(f"Sajala POST lookup failed on {post_url}: {err}")
                    continue

                try:
                    return parse_bwssb_html(result_html, rr_number, "sajala_quickpay")
                except BwssbApiError as parse_err:
                    post_parser = _BwssbHtmlExtractor()
                    post_parser.feed(result_html)
                    post_parser.close()
                    post_inputs = [
                        (i.get("name") or i.get("id") or i.get("type"))
                        for i in post_parser.inputs
                        if i.get("type") != "hidden"
                    ]
                    lower = result_html.lower()
                    if post_parser.has_captcha_widget:
                        raise BwssbOtpError(
                            f"BWSSB Quick Pay requested CAPTCHA on submit (title={post_parser.title!r}, "
                            f"inputs={post_inputs[:6]})."
                        ) from parse_err
                    if any(
                        kw in lower
                        for kw in (
                            "enter otp",
                            "verify otp",
                            "send otp",
                            "get otp",
                            "generate otp",
                            "one time password",
                            "otp has been sent",
                        )
                    ):
                        raise BwssbOtpError(
                            f"BWSSB Sajala Quick Pay requested OTP verification before displaying bill details "
                            f"(title={post_parser.title!r}, inputs={post_inputs[:6]})."
                        ) from parse_err
                    last_err = BwssbApiError(
                        f"{parse_err} (title={post_parser.title!r}, inputs={post_inputs[:6]})"
                    )

        raise last_err or BwssbApiError("Unable to reach BWSSB Sajala Quick Pay")

    async def _fetch_via_bbps_bridge(self, rr_number: str) -> BwssbBillData:
        """Fetch live BWSSB bill via NPCI BBPS (billerId BWSSB0000KAR01) POST or custom GET JSON bridge."""
        if not self._bridge_url:
            raise BwssbApiError("Optional BBPS / Relay URL is not configured")

        headers = {"Accept": "application/json", "Content-Type": "application/json"}
        if self._bridge_token:
            headers["Authorization"] = f"Bearer {self._bridge_token}"
            headers["x-api-key"] = self._bridge_token

        bbps_body = {
            "billerId": BBPS_BILLER_ID,
            "customerParams": {"tag": [{"name": "RR Number", "value": rr_number}]},
            "rrNumber": rr_number,
            "rr_number": rr_number,
        }

        data: dict[str, Any] | None = None
        last_err: Exception | None = None
        timeout = aiohttp.ClientTimeout(total=20)

        try:
            async with self._session.post(
                self._bridge_url, json=bbps_body, headers=headers, timeout=timeout
            ) as resp:
                if resp.status in (401, 403):
                    raise BwssbAuthError("BBPS / Relay endpoint rejected authentication token")
                if resp.status < 400:
                    parsed = await resp.json(content_type=None)
                    if isinstance(parsed, dict):
                        data = parsed
                elif resp.status not in (404, 405, 501):
                    last_err = BwssbApiError(f"BBPS / Relay POST returned HTTP {resp.status}")
        except BwssbAuthError:
            raise
        except (aiohttp.ClientError, TimeoutError, ValueError) as err:
            last_err = BwssbApiError(f"BBPS / Relay POST failed: {err}")

        if data is None:
            try:
                async with self._session.get(
                    self._bridge_url,
                    params={"rr_number": rr_number, "billerId": BBPS_BILLER_ID},
                    headers=headers,
                    timeout=timeout,
                ) as resp:
                    if resp.status in (401, 403):
                        raise BwssbAuthError("BBPS / Relay endpoint rejected authentication token")
                    if resp.status >= 400:
                        raise BwssbApiError(f"BBPS / Relay GET returned HTTP {resp.status}")
                    parsed = await resp.json(content_type=None)
                    if not isinstance(parsed, dict):
                        raise BwssbApiError("BBPS / Relay response was not a JSON object")
                    data = parsed
            except (aiohttp.ClientError, TimeoutError, ValueError) as err:
                raise BwssbApiError(f"Unable to reach BBPS / Relay URL: {last_err or err}") from err

        return parse_bbps_payload(data, rr_number, source="bbps_bridge")
