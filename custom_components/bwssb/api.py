"""Async API client for connecting to BWSSB and fetching water bill & meter details."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime
import logging
import re
from typing import Any

import aiohttp
from bs4 import BeautifulSoup

from .const import (
    AUTH_MODE_BBPS,
    AUTH_MODE_OWC,
    AUTH_MODE_SAJALA,
    OWC_LOGIN_URL,
    SAJALA_QUICKPAY_URL,
)

_LOGGER = logging.getLogger(__name__)


class BwssbApiError(Exception):
    """Raised when the BWSSB portal returns an unexpected error."""


class BwssbAuthError(BwssbApiError):
    """Raised when portal credentials or authorization failed."""


class BwssbOtpError(BwssbAuthError):
    """Raised when BWSSB Sajala requires interactive OTP verification."""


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


def parse_bwssb_html(html: str, rr_number: str, source: str) -> BwssbBillData:
    """Parse BWSSB Sajala ASP.NET or OWC HTML tables into bill & meter reading details."""
    soup = BeautifulSoup(html, "html.parser")
    kv: dict[str, str] = {}

    for row in soup.find_all("tr"):
        cells = [c.get_text(" ", strip=True) for c in row.find_all(["th", "td"])]
        for idx in range(0, len(cells) - 1, 2):
            key = cells[idx].lower().rstrip(":*").strip()
            val = cells[idx + 1].strip()
            if key and val:
                kv[key] = val

    for el in soup.select("[id*='lbl'], [id*='txt']"):
        el_id = (el.get("id") or "").lower()
        text = el.get_text(" ", strip=True)
        if el_id and text:
            kv.setdefault(el_id, text)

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
    """Client that connects to BWSSB portals for one or multiple RR Account IDs."""

    def __init__(
        self,
        session: aiohttp.ClientSession,
        auth_mode: str,
        username: str | None = None,
        password: str | None = None,
        bridge_url: str | None = None,
        bridge_token: str | None = None,
    ) -> None:
        self._session = session
        self._auth_mode = auth_mode
        self._username = username
        self._password = password
        self._bridge_url = bridge_url
        self._bridge_token = bridge_token
        self._owc_authenticated = False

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
        """Fetch latest BWSSB bill & meter reading details for a specific RR Account ID."""
        rr = rr_number.strip().upper()
        if self._auth_mode == AUTH_MODE_BBPS:
            return await self._fetch_via_bbps_bridge(rr)
        if self._auth_mode == AUTH_MODE_SAJALA:
            return await self._fetch_via_sajala_quickpay(rr)
        return await self._fetch_via_owc_portal(rr)

    async def _fetch_via_sajala_quickpay(self, rr_number: str) -> BwssbBillData:
        """Load Sajala ASP.NET ViewState and submit RR Number lookup."""
        headers = {
            "User-Agent": "HomeAssistant-BWSSB/1.1",
            "Accept": "text/html,application/xhtml+xml",
        }
        try:
            async with self._session.get(SAJALA_QUICKPAY_URL, headers=headers, timeout=20) as resp:
                if resp.status >= 400:
                    raise BwssbApiError(f"Sajala portal returned HTTP {resp.status}")
                landing_html = await resp.text()
        except aiohttp.ClientError as err:
            raise BwssbApiError(f"Unable to reach BWSSB Sajala portal: {err}") from err

        soup = BeautifulSoup(landing_html, "html.parser")
        viewstate = soup.find("input", {"name": "__VIEWSTATE"})
        eventvalidation = soup.find("input", {"name": "__EVENTVALIDATION"})
        viewstategen = soup.find("input", {"name": "__VIEWSTATEGENERATOR"})

        if not viewstate:
            raise BwssbApiError("Sajala portal did not return ASP.NET __VIEWSTATE token")

        payload: dict[str, str] = {
            "__VIEWSTATE": viewstate.get("value", ""),
            "__EVENTVALIDATION": eventvalidation.get("value", "") if eventvalidation else "",
            "__VIEWSTATEGENERATOR": viewstategen.get("value", "") if viewstategen else "",
            "ctl00$ContentPlaceHolder1$txtRRNo": rr_number,
            "ctl00$ContentPlaceHolder1$btnSubmit": "Submit",
        }

        async with self._session.post(
            SAJALA_QUICKPAY_URL, data=payload, headers=headers, timeout=25
        ) as post_resp:
            if post_resp.status >= 400:
                raise BwssbApiError(f"Sajala lookup returned HTTP {post_resp.status}")
            result_html = await post_resp.text()

        if "enter otp" in result_html.lower() and "lblbillamount" not in result_html.lower():
            raise BwssbOtpError(
                "BWSSB Sajala requested OTP verification; use OWC portal login or BBPS bridge for unattended polling"
            )

        return parse_bwssb_html(result_html, rr_number, "sajala_quickpay")

    async def _fetch_via_owc_portal(self, rr_number: str) -> BwssbBillData:
        """Authenticate against owc.bwssb.gov.in consumer portal and fetch account bill & meter readings."""
        if not self._username or not self._password:
            raise BwssbAuthError("OWC portal username and password are required")

        headers = {"User-Agent": "HomeAssistant-BWSSB/1.1"}
        try:
            async with self._session.get(OWC_LOGIN_URL, headers=headers, timeout=20) as resp:
                if resp.status >= 400:
                    raise BwssbApiError(f"OWC portal returned HTTP {resp.status}")
                login_page = await resp.text()
        except aiohttp.ClientError as err:
            raise BwssbApiError(f"Unable to reach BWSSB OWC portal: {err}") from err

        soup = BeautifulSoup(login_page, "html.parser")
        csrf_input = soup.find("input", {"name": re.compile(r"csrf|token|__RequestVerificationToken", re.I)})
        form_data: dict[str, Any] = {
            "username": self._username,
            "password": self._password,
            "rr_number": rr_number,
        }
        if csrf_input and csrf_input.get("name"):
            form_data[csrf_input["name"]] = csrf_input.get("value", "")

        async with self._session.post(OWC_LOGIN_URL, data=form_data, headers=headers, timeout=25) as auth_resp:
            html = await auth_resp.text()
            if auth_resp.status in (401, 403) or "invalid credentials" in html.lower():
                raise BwssbAuthError("Invalid BWSSB OWC portal credentials")

        self._owc_authenticated = True
        return parse_bwssb_html(html, rr_number, "owc_portal")

    async def _fetch_via_bbps_bridge(self, rr_number: str) -> BwssbBillData:
        """Fetch normalized water bill and meter reading JSON for rr_number from bridge endpoint."""
        if not self._bridge_url:
            raise BwssbApiError("BBPS bridge URL is not configured")

        headers = {"Accept": "application/json"}
        if self._bridge_token:
            headers["Authorization"] = f"Bearer {self._bridge_token}"

        try:
            async with self._session.get(
                self._bridge_url,
                params={"rr_number": rr_number},
                headers=headers,
                timeout=20,
            ) as resp:
                if resp.status in (401, 403):
                    raise BwssbAuthError("BBPS bridge rejected authentication token")
                if resp.status >= 400:
                    raise BwssbApiError(f"BBPS bridge returned HTTP {resp.status}")
                data = await resp.json()
        except aiohttp.ClientError as err:
            raise BwssbApiError(f"Unable to reach BBPS bridge: {err}") from err

        cons_kl = float(data.get("consumptionKl", data.get("consumption_kl", 0)))
        prev_m3 = float(data.get("previousReadingM3", data.get("previous_reading_m3", 0)))
        curr_m3 = float(data.get("currentReadingM3", data.get("current_reading_m3", 0)))
        if prev_m3 >= 100000:
            prev_m3 = round(prev_m3 / 1000.0, 3)
        if curr_m3 >= 100000:
            curr_m3 = round(curr_m3 / 1000.0, 3)

        return BwssbBillData(
            rr_number=data.get("rrNumber", rr_number),
            consumer_name=data.get("consumerName", f"BWSSB {rr_number}"),
            consumer_number=data.get("consumerNumber"),
            sub_division=data.get("subDivision"),
            bill_number=data.get("billNumber", f"BW-{rr_number}"),
            bill_date=_parse_date(data.get("billDate")),
            due_date=_parse_date(data.get("dueDate")),
            previous_reading_m3=prev_m3,
            current_reading_m3=curr_m3,
            consumption_kl=cons_kl,
            consumption_litres=float(data.get("consumptionLitres", cons_kl * 1000)),
            water_charges=float(data.get("waterCharges", 0)),
            sanitary_charges=float(data.get("sanitaryCharges", 0)),
            borewell_charges=float(data.get("borewellCharges", 0)),
            meter_charges=float(data.get("meterCharges", 50)),
            arrears=float(data.get("arrears", 0)),
            total_bill_amount=float(data.get("totalBillAmount", 0)),
            amount_after_due_date=data.get("amountAfterDueDate"),
            last_payment_amount=float(data.get("lastPaymentAmount", 0)),
            last_payment_date=_parse_date(data.get("lastPaymentDate")),
            device_number=data.get("deviceNumber"),
            status=data.get("status", "Due"),
            tariff_category=data.get("category", "Domestic"),
            raw_source="bbps_bridge",
        )
