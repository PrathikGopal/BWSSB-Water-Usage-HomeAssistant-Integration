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
    text = value.strip()
    for fmt in ("%Y-%m-%d", "%d/%m/%Y", "%d-%m-%Y", "%d %b %Y"):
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
        self.postback_href: str | None = None
        self.kv: dict[str, str] = {}
        self._in_title = False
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
            val = attr_map.get("value", "")
            if inp_type == "hidden" and name:
                self.hidden_inputs[name] = val
            if name:
                self.inputs.append({
                    "tag": "input",
                    "type": inp_type,
                    "name": name,
                    "id": attr_map.get("id", ""),
                    "placeholder": attr_map.get("placeholder", ""),
                    "value": val,
                })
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

        el_id = attr_map.get("id", "")
        if el_id and (t in self._ID_TAGS or "lbl" in el_id.lower() or "txt" in el_id.lower()):
            self._id_stack.append((t, el_id.lower(), []))

    def handle_endtag(self, tag: str) -> None:
        t = tag.lower()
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
        if not data:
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


class BwssbApiClient:
    """RR-only client connecting directly to BWSSB Quick Pay without a user account."""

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

            landing_lower = landing_html.lower()
            if ("captcha" in landing_lower or "recaptcha" in landing_lower) and "txt" in landing_lower:
                last_err = BwssbOtpError("BWSSB Sajala Quick Pay requires CAPTCHA verification")
                break

            form_parser = _BwssbHtmlExtractor()
            form_parser.feed(landing_html)
            form_parser.close()
            base_payload: dict[str, str] = dict(form_parser.hidden_inputs)

            if "__VIEWSTATE" not in base_payload:
                last_err = BwssbApiError(
                    f"{resolved_url} did not return ASP.NET __VIEWSTATE (page title: "
                    f"{form_parser.title or 'unknown'})"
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

                lower = result_html.lower()
                if (
                    any(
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
                    )
                    and "lblbillamount" not in lower
                ):
                    raise BwssbOtpError(
                        "BWSSB Sajala Quick Pay requested OTP verification before displaying bill details."
                    )

                try:
                    return parse_bwssb_html(result_html, rr_number, "sajala_quickpay")
                except BwssbApiError as parse_err:
                    last_err = parse_err

        raise last_err or BwssbApiError("Unable to reach BWSSB Sajala Quick Pay")

    async def _fetch_via_bbps_bridge(self, rr_number: str) -> BwssbBillData:
        """Fetch normalized water bill and meter reading JSON for rr_number from optional bridge URL."""
        if not self._bridge_url:
            raise BwssbApiError("Optional Relay / BBPS bridge URL is not configured")

        headers = {"Accept": "application/json"}
        if self._bridge_token:
            headers["Authorization"] = f"Bearer {self._bridge_token}"

        try:
            async with self._session.get(
                self._bridge_url,
                params={"rr_number": rr_number},
                headers=headers,
                timeout=aiohttp.ClientTimeout(total=20),
            ) as resp:
                if resp.status in (401, 403):
                    raise BwssbAuthError("Relay / BBPS bridge rejected authentication token")
                if resp.status >= 400:
                    raise BwssbApiError(f"Relay / BBPS bridge returned HTTP {resp.status}")
                data = await resp.json()
        except (aiohttp.ClientError, TimeoutError) as err:
            raise BwssbApiError(f"Unable to reach Relay / BBPS bridge: {err}") from err

        bill_src = data.get("record") if isinstance(data.get("record"), dict) else data
        cons_kl = float(bill_src.get("consumptionKl", bill_src.get("consumption_kl", 0)))
        prev_m3 = float(bill_src.get("previousReadingM3", bill_src.get("previous_reading_m3", 0)))
        curr_m3 = float(bill_src.get("currentReadingM3", bill_src.get("current_reading_m3", 0)))
        if prev_m3 >= 100000:
            prev_m3 = round(prev_m3 / 1000.0, 3)
        if curr_m3 >= 100000:
            curr_m3 = round(curr_m3 / 1000.0, 3)

        return BwssbBillData(
            rr_number=bill_src.get("rrNumber", rr_number),
            consumer_name=bill_src.get("consumerName", f"BWSSB {rr_number}"),
            consumer_number=bill_src.get("consumerNumber"),
            sub_division=bill_src.get("subDivision"),
            bill_number=bill_src.get("billNumber", f"BW-{rr_number}"),
            bill_date=_parse_date(bill_src.get("billDate")),
            due_date=_parse_date(bill_src.get("dueDate")),
            previous_reading_m3=prev_m3,
            current_reading_m3=curr_m3,
            consumption_kl=cons_kl,
            consumption_litres=float(bill_src.get("consumptionLitres", cons_kl * 1000)),
            water_charges=float(bill_src.get("waterCharges", 0)),
            sanitary_charges=float(bill_src.get("sanitaryCharges", 0)),
            borewell_charges=float(bill_src.get("borewellCharges", 0)),
            meter_charges=float(bill_src.get("meterCharges", 50)),
            arrears=float(bill_src.get("arrears", 0)),
            total_bill_amount=float(bill_src.get("totalBillAmount", 0)),
            amount_after_due_date=bill_src.get("amountAfterDueDate"),
            last_payment_amount=float(bill_src.get("lastPaymentAmount", 0)),
            last_payment_date=_parse_date(bill_src.get("lastPaymentDate")),
            device_number=bill_src.get("deviceNumber"),
            status=bill_src.get("status", "Due"),
            tariff_category=bill_src.get("category", "Domestic"),
            raw_source="bbps_bridge",
        )
