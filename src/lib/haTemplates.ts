import { slugifyRrForEntity } from './bwssb';

export interface IntegrationConfigOptions {
  rrNumber: string;
  accountIds?: string[];
  authMode: 'owc_portal' | 'sajala_otp' | 'bbps_bridge';
  scanIntervalHours: number;
  highUsageThresholdKl: number;
  entityPrefix: string;
  dueReminderDays: number;
  notifyService: string;
}

export interface IntegrationFile {
  path: string;
  name: string;
  language: 'python' | 'json' | 'yaml' | 'markdown';
  description: string;
  content: string;
}

export function resolveAccountIds(opts: IntegrationConfigOptions): string[] {
  const list = (opts.accountIds && opts.accountIds.length > 0
    ? opts.accountIds
    : opts.rrNumber
    ? [opts.rrNumber]
    : ['N-353449']
  )
    .map((id) => id.trim().toUpperCase())
    .filter(Boolean);
  return Array.from(new Set(list));
}

export function generateIntegrationFiles(opts: IntegrationConfigOptions): IntegrationFile[] {
  const scanHours = Math.max(1, Math.min(24, opts.scanIntervalHours || 6));
  const thresholdKl = Math.max(5, opts.highUsageThresholdKl || 35);
  const previewAccounts = resolveAccountIds(opts);

  const manifestJson = `{
  "domain": "bwssb",
  "name": "BWSSB Water Billing & Usage",
  "codeowners": ["@bwssb-ha"],
  "config_flow": true,
  "dependencies": [],
  "documentation": "https://github.com/bwssb-ha/ha-bwssb-water",
  "iot_class": "cloud_polling",
  "issue_tracker": "https://github.com/bwssb-ha/ha-bwssb-water/issues",
  "requirements": ["aiohttp>=3.9.0", "beautifulsoup4>=4.12.0"],
  "version": "1.1.0"
}
`;

  const constPy = `"""Constants for the BWSSB Water Billing & Usage integration."""

from datetime import timedelta

DOMAIN = "bwssb"
ATTRIBUTION = "Data provided by Bangalore Water Supply and Sewerage Board (BWSSB)"

# Account IDs (RR Numbers) are configured post-install via Add Integration / Options Flow.
CONF_RR_NUMBERS = "rr_numbers"
CONF_RR_NUMBER = "rr_number"
CONF_ACCOUNT_LABEL = "account_label"
CONF_AUTH_MODE = "auth_mode"
CONF_USERNAME = "username"
CONF_PASSWORD = "password"
CONF_BRIDGE_URL = "bridge_url"
CONF_BRIDGE_TOKEN = "bridge_token"
CONF_SCAN_INTERVAL = "scan_interval_hours"
CONF_HIGH_USAGE_THRESHOLD = "high_usage_threshold_kl"

AUTH_MODE_OWC = "owc_portal"
AUTH_MODE_SAJALA = "sajala_otp"
AUTH_MODE_BBPS = "bbps_bridge"

DEFAULT_AUTH_MODE = "${opts.authMode}"
DEFAULT_SCAN_INTERVAL_HOURS = ${scanHours}
DEFAULT_HIGH_USAGE_THRESHOLD_KL = ${thresholdKl}.0

OWC_BASE_URL = "https://owc.bwssb.gov.in"
OWC_LOGIN_URL = f"{OWC_BASE_URL}/"
SAJALA_QUICKPAY_URL = "https://bwsajala.karnataka.gov.in/bwssb_onlinepg/quickpay.aspx"

MIN_TIME_BETWEEN_UPDATES = timedelta(hours=DEFAULT_SCAN_INTERVAL_HOURS)
`;

  const apiPy = `"""Async API client for connecting to BWSSB and fetching water bill & meter details."""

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
`;

  const coordinatorPy = `"""DataUpdateCoordinator for multi-account BWSSB Water Billing & Usage."""

from __future__ import annotations

from datetime import timedelta
import logging

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import ConfigEntryAuthFailed
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.update_coordinator import DataUpdateCoordinator, UpdateFailed

from .api import BwssbApiClient, BwssbApiError, BwssbAuthError, BwssbBillData
from .const import (
    CONF_AUTH_MODE,
    CONF_BRIDGE_TOKEN,
    CONF_BRIDGE_URL,
    CONF_PASSWORD,
    CONF_RR_NUMBER,
    CONF_RR_NUMBERS,
    CONF_SCAN_INTERVAL,
    CONF_USERNAME,
    DEFAULT_AUTH_MODE,
    DEFAULT_SCAN_INTERVAL_HOURS,
    DOMAIN,
)

_LOGGER = logging.getLogger(__name__)


def _extract_rr_numbers(entry: ConfigEntry) -> list[str]:
    configured = entry.options.get(CONF_RR_NUMBERS) or entry.data.get(CONF_RR_NUMBERS)
    if isinstance(configured, list) and configured:
        return [str(rr).strip().upper() for rr in configured if str(rr).strip()]
    if isinstance(configured, str) and configured.strip():
        return [part.strip().upper() for part in configured.replace(";", ",").split(",") if part.strip()]
    single = entry.data.get(CONF_RR_NUMBER, "")
    return [str(single).strip().upper()] if str(single).strip() else []


class BwssbDataUpdateCoordinator(DataUpdateCoordinator[dict[str, BwssbBillData]]):
    """Coordinator to poll BWSSB bills and meter readings across configured Account IDs."""

    config_entry: ConfigEntry

    def __init__(self, hass: HomeAssistant, entry: ConfigEntry) -> None:
        self.config_entry = entry
        self.rr_numbers = _extract_rr_numbers(entry)

        scan_hours = entry.options.get(
            CONF_SCAN_INTERVAL,
            entry.data.get(CONF_SCAN_INTERVAL, DEFAULT_SCAN_INTERVAL_HOURS),
        )
        auth_mode = entry.options.get(
            CONF_AUTH_MODE,
            entry.data.get(CONF_AUTH_MODE, DEFAULT_AUTH_MODE),
        )
        username = entry.options.get(CONF_USERNAME, entry.data.get(CONF_USERNAME))
        password = entry.options.get(CONF_PASSWORD, entry.data.get(CONF_PASSWORD))
        bridge_url = entry.options.get(CONF_BRIDGE_URL, entry.data.get(CONF_BRIDGE_URL))
        bridge_token = entry.options.get(CONF_BRIDGE_TOKEN, entry.data.get(CONF_BRIDGE_TOKEN))

        session = async_get_clientsession(hass)
        self.client = BwssbApiClient(
            session=session,
            auth_mode=auth_mode,
            username=username,
            password=password,
            bridge_url=bridge_url,
            bridge_token=bridge_token,
        )
        super().__init__(
            hass,
            _LOGGER,
            name=f"{DOMAIN}_{'_'.join(self.rr_numbers) or entry.entry_id}",
            update_interval=timedelta(hours=int(scan_hours)),
        )

    async def _async_update_data(self) -> dict[str, BwssbBillData]:
        if not self.rr_numbers:
            raise UpdateFailed("No BWSSB Account IDs configured")
        try:
            return await self.client.async_fetch_accounts(self.rr_numbers)
        except BwssbAuthError as err:
            raise ConfigEntryAuthFailed(str(err)) from err
        except BwssbApiError as err:
            raise UpdateFailed(f"Error fetching BWSSB bill data: {err}") from err
`;

  const initPy = `"""The BWSSB Water Billing & Usage integration."""

from __future__ import annotations

from homeassistant.config_entries import ConfigEntry
from homeassistant.const import Platform
from homeassistant.core import HomeAssistant, ServiceCall

from .const import CONF_RR_NUMBER, DOMAIN
from .coordinator import BwssbDataUpdateCoordinator

PLATFORMS: list[Platform] = [Platform.SENSOR, Platform.BINARY_SENSOR]


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Set up BWSSB Water Billing & Meter sensors from a config entry."""
    coordinator = BwssbDataUpdateCoordinator(hass, entry)
    await coordinator.async_config_entry_first_refresh()

    hass.data.setdefault(DOMAIN, {})[entry.entry_id] = coordinator
    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)

    async def handle_refresh_bill(call: ServiceCall) -> None:
        target_rr = str(call.data.get(CONF_RR_NUMBER, "")).strip().upper()
        for coord in hass.data.get(DOMAIN, {}).values():
            if not target_rr or target_rr in coord.rr_numbers:
                await coord.async_request_refresh()

    if not hass.services.has_service(DOMAIN, "refresh_bill"):
        hass.services.async_register(DOMAIN, "refresh_bill", handle_refresh_bill)

    entry.async_on_unload(entry.add_update_listener(_async_reload_entry))
    return True


async def _async_reload_entry(hass: HomeAssistant, entry: ConfigEntry) -> None:
    await hass.config_entries.async_reload(entry.entry_id)


async def async_unload_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Unload a config entry."""
    unload_ok = await hass.config_entries.async_unload_platforms(entry, PLATFORMS)
    if unload_ok:
        hass.data[DOMAIN].pop(entry.entry_id, None)
    return unload_ok
`;

  const configFlowPy = `"""Config flow for post-install multi-account BWSSB Water Billing & Usage setup."""

from __future__ import annotations

import re
from typing import Any

import voluptuous as vol

from homeassistant import config_entries
from homeassistant.core import callback
from homeassistant.data_entry_flow import FlowResult
from homeassistant.helpers.aiohttp_client import async_get_clientsession

from .api import BwssbApiClient, BwssbApiError, BwssbAuthError, BwssbOtpError
from .const import (
    AUTH_MODE_BBPS,
    AUTH_MODE_OWC,
    AUTH_MODE_SAJALA,
    CONF_ACCOUNT_LABEL,
    CONF_AUTH_MODE,
    CONF_BRIDGE_TOKEN,
    CONF_BRIDGE_URL,
    CONF_HIGH_USAGE_THRESHOLD,
    CONF_PASSWORD,
    CONF_RR_NUMBER,
    CONF_RR_NUMBERS,
    CONF_SCAN_INTERVAL,
    CONF_USERNAME,
    DEFAULT_AUTH_MODE,
    DEFAULT_HIGH_USAGE_THRESHOLD_KL,
    DEFAULT_SCAN_INTERVAL_HOURS,
    DOMAIN,
)


def _is_valid_rr(rr_number: str) -> bool:
    normalized = rr_number.strip().upper()
    return bool(re.match(r"^[A-Z0-9-]{5,14}$", normalized) and re.search(r"\\d{4,}", normalized))


def _parse_rr_numbers(raw: str) -> tuple[list[str], list[str]]:
    """Split comma/whitespace/semicolon separated Account IDs and validate each RR Number."""
    tokens = [part.strip().upper() for part in re.split(r"[\\s,;]+", raw) if part.strip()]
    valid: list[str] = []
    invalid: list[str] = []
    seen: set[str] = set()
    for token in tokens:
        if not _is_valid_rr(token):
            invalid.append(token)
            continue
        if token not in seen:
            seen.add(token)
            valid.append(token)
    return valid, invalid


class BwssbConfigFlow(config_entries.ConfigFlow, domain=DOMAIN):
    """Handle post-install Add Integration setup for one or multiple BWSSB Account IDs."""

    VERSION = 1

    def __init__(self) -> None:
        self._reauth_entry: config_entries.ConfigEntry | None = None

    async def _async_validate_connection(self, data: dict[str, Any], rr_numbers: list[str]) -> dict[str, str]:
        """Connect to the chosen BWSSB source and confirm bill & meter reading retrieval."""
        errors: dict[str, str] = {}
        session = async_get_clientsession(self.hass)
        client = BwssbApiClient(
            session=session,
            auth_mode=data[CONF_AUTH_MODE],
            username=data.get(CONF_USERNAME),
            password=data.get(CONF_PASSWORD),
            bridge_url=data.get(CONF_BRIDGE_URL),
            bridge_token=data.get(CONF_BRIDGE_TOKEN),
        )
        try:
            await client.async_fetch_accounts(rr_numbers)
        except BwssbOtpError:
            errors["base"] = "otp_required"
        except BwssbAuthError:
            errors["base"] = "invalid_auth"
        except BwssbApiError:
            errors["base"] = "cannot_connect"
        return errors

    async def async_step_user(self, user_input: dict[str, Any] | None = None) -> FlowResult:
        errors: dict[str, str] = {}

        if user_input is not None:
            valid_rrs, invalid_rrs = _parse_rr_numbers(user_input.get(CONF_RR_NUMBERS, ""))
            if not valid_rrs or invalid_rrs:
                errors[CONF_RR_NUMBERS] = "invalid_rr_number"
            else:
                unique_key = f"bwssb_{'_'.join(sorted(valid_rrs))}"
                await self.async_set_unique_id(unique_key)
                self._abort_if_unique_id_configured()

                errors = await self._async_validate_connection(user_input, valid_rrs)
                if not errors:
                    label = (user_input.get(CONF_ACCOUNT_LABEL) or "").strip()
                    title = label or (
                        f"BWSSB {valid_rrs[0]}"
                        if len(valid_rrs) == 1
                        else f"BWSSB ({len(valid_rrs)} Accounts: {', '.join(valid_rrs[:2])})"
                    )
                    entry_data = {
                        **user_input,
                        CONF_RR_NUMBERS: valid_rrs,
                        CONF_RR_NUMBER: valid_rrs[0],
                    }
                    return self.async_create_entry(title=title, data=entry_data)

        schema = vol.Schema(
            {
                vol.Required(CONF_RR_NUMBERS, default=""): str,
                vol.Optional(CONF_ACCOUNT_LABEL, default=""): str,
                vol.Required(CONF_AUTH_MODE, default=DEFAULT_AUTH_MODE): vol.In(
                    {
                        AUTH_MODE_OWC: "OWC Consumer Portal (owc.bwssb.gov.in)",
                        AUTH_MODE_SAJALA: "Sajala Quick Pay (bwsajala.karnataka.gov.in)",
                        AUTH_MODE_BBPS: "BBPS / Self-Hosted JSON Bridge",
                    }
                ),
                vol.Optional(CONF_USERNAME): str,
                vol.Optional(CONF_PASSWORD): str,
                vol.Optional(CONF_BRIDGE_URL): str,
                vol.Optional(CONF_BRIDGE_TOKEN): str,
                vol.Optional(CONF_SCAN_INTERVAL, default=DEFAULT_SCAN_INTERVAL_HOURS): vol.All(
                    vol.Coerce(int), vol.Range(min=1, max=24)
                ),
                vol.Optional(
                    CONF_HIGH_USAGE_THRESHOLD, default=DEFAULT_HIGH_USAGE_THRESHOLD_KL
                ): vol.All(vol.Coerce(float), vol.Range(min=5.0, max=5000.0)),
            }
        )
        return self.async_show_form(step_id="user", data_schema=schema, errors=errors)

    async def async_step_reauth(self, entry_data: dict[str, Any]) -> FlowResult:
        """Handle re-authentication when portal credentials or bridge token expire."""
        self._reauth_entry = self.hass.config_entries.async_get_entry(self.context["entry_id"])
        return await self.async_step_reauth_confirm()

    async def async_step_reauth_confirm(self, user_input: dict[str, Any] | None = None) -> FlowResult:
        errors: dict[str, str] = {}
        assert self._reauth_entry is not None
        existing = self._reauth_entry.data
        rr_numbers = existing.get(CONF_RR_NUMBERS, [existing.get(CONF_RR_NUMBER, "")])

        if user_input is not None:
            merged = {**existing, **user_input}
            errors = await self._async_validate_connection(merged, rr_numbers)
            if not errors:
                self.hass.config_entries.async_update_entry(self._reauth_entry, data=merged)
                await self.hass.config_entries.async_reload(self._reauth_entry.entry_id)
                return self.async_abort(reason="reauth_successful")

        schema = vol.Schema(
            {
                vol.Optional(CONF_USERNAME, default=existing.get(CONF_USERNAME, "")): str,
                vol.Optional(CONF_PASSWORD, default=""): str,
                vol.Optional(CONF_BRIDGE_URL, default=existing.get(CONF_BRIDGE_URL, "")): str,
                vol.Optional(CONF_BRIDGE_TOKEN, default=""): str,
            }
        )
        return self.async_show_form(step_id="reauth_confirm", data_schema=schema, errors=errors)

    @staticmethod
    @callback
    def async_get_options_flow(config_entry: config_entries.ConfigEntry) -> config_entries.OptionsFlow:
        return BwssbOptionsFlowHandler(config_entry)


class BwssbOptionsFlowHandler(config_entries.OptionsFlow):
    """Manage Account IDs (add/remove RR Numbers), polling cadence, and alert thresholds post-setup."""

    def __init__(self, config_entry: config_entries.ConfigEntry) -> None:
        self._entry = config_entry

    async def async_step_init(self, user_input: dict[str, Any] | None = None) -> FlowResult:
        errors: dict[str, str] = {}
        current_rrs = self._entry.options.get(
            CONF_RR_NUMBERS,
            self._entry.data.get(CONF_RR_NUMBERS, [self._entry.data.get(CONF_RR_NUMBER, "")]),
        )
        current_rr_str = ", ".join(current_rrs) if isinstance(current_rrs, list) else str(current_rrs)

        if user_input is not None:
            valid_rrs, invalid_rrs = _parse_rr_numbers(user_input.get(CONF_RR_NUMBERS, ""))
            if not valid_rrs or invalid_rrs:
                errors[CONF_RR_NUMBERS] = "invalid_rr_number"
            else:
                options_payload = {
                    **user_input,
                    CONF_RR_NUMBERS: valid_rrs,
                }
                return self.async_create_entry(title="", data=options_payload)

        current_scan = self._entry.options.get(
            CONF_SCAN_INTERVAL,
            self._entry.data.get(CONF_SCAN_INTERVAL, DEFAULT_SCAN_INTERVAL_HOURS),
        )
        current_threshold = self._entry.options.get(
            CONF_HIGH_USAGE_THRESHOLD,
            self._entry.data.get(CONF_HIGH_USAGE_THRESHOLD, DEFAULT_HIGH_USAGE_THRESHOLD_KL),
        )
        current_mode = self._entry.options.get(
            CONF_AUTH_MODE,
            self._entry.data.get(CONF_AUTH_MODE, DEFAULT_AUTH_MODE),
        )

        schema = vol.Schema(
            {
                vol.Required(CONF_RR_NUMBERS, default=current_rr_str): str,
                vol.Required(CONF_AUTH_MODE, default=current_mode): vol.In(
                    {
                        AUTH_MODE_OWC: "OWC Consumer Portal (owc.bwssb.gov.in)",
                        AUTH_MODE_SAJALA: "Sajala Quick Pay (bwsajala.karnataka.gov.in)",
                        AUTH_MODE_BBPS: "BBPS / Self-Hosted JSON Bridge",
                    }
                ),
                vol.Required(CONF_SCAN_INTERVAL, default=current_scan): vol.All(
                    vol.Coerce(int), vol.Range(min=1, max=24)
                ),
                vol.Required(CONF_HIGH_USAGE_THRESHOLD, default=current_threshold): vol.All(
                    vol.Coerce(float), vol.Range(min=5.0, max=5000.0)
                ),
            }
        )
        return self.async_show_form(step_id="init", data_schema=schema, errors=errors)
`;

  const sensorPy = `"""Sensor platform exposing BWSSB water bill & meter reading entities per Account ID."""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass
from datetime import date
from typing import Any

from homeassistant.components.sensor import (
    SensorDeviceClass,
    SensorEntity,
    SensorEntityDescription,
    SensorStateClass,
)
from homeassistant.config_entries import ConfigEntry
from homeassistant.const import UnitOfVolume
from homeassistant.core import HomeAssistant
from homeassistant.helpers.device_registry import DeviceEntryType, DeviceInfo
from homeassistant.helpers.entity_platform import AddEntitiesCallback
from homeassistant.helpers.update_coordinator import CoordinatorEntity

from .api import BwssbBillData
from .const import ATTRIBUTION, DOMAIN
from .coordinator import BwssbDataUpdateCoordinator


@dataclass(frozen=True, kw_only=True)
class BwssbSensorDescription(SensorEntityDescription):
    """Describe a BWSSB water bill or meter reading sensor."""

    value_fn: Callable[[BwssbBillData], float | date | str | None]
    attr_fn: Callable[[BwssbBillData], dict[str, Any]] | None = None


SENSORS: tuple[BwssbSensorDescription, ...] = (
    BwssbSensorDescription(
        key="current_bill",
        name="Current Bill",
        device_class=SensorDeviceClass.MONETARY,
        native_unit_of_measurement="INR",
        state_class=SensorStateClass.TOTAL,
        icon="mdi:receipt-text-outline",
        value_fn=lambda d: d.total_bill_amount,
        attr_fn=lambda d: {
            "rr_number": d.rr_number,
            "consumer_name": d.consumer_name,
            "consumer_number": d.consumer_number,
            "sub_division": d.sub_division,
            "bill_number": d.bill_number,
            "bill_date": d.bill_date.isoformat() if d.bill_date else None,
            "bill_status": d.status,
            "tariff_category": d.tariff_category,
            "amount_after_due_date": d.amount_after_due_date,
        },
    ),
    BwssbSensorDescription(
        key="water_consumption",
        name="Water Consumption",
        device_class=SensorDeviceClass.WATER,
        native_unit_of_measurement=UnitOfVolume.LITERS,
        state_class=SensorStateClass.MEASUREMENT,
        icon="mdi:water",
        value_fn=lambda d: d.consumption_litres,
        attr_fn=lambda d: {
            "consumption_kl": d.consumption_kl,
            "previous_reading_m3": d.previous_reading_m3,
            "current_reading_m3": d.current_reading_m3,
            "meter_device_number": d.device_number,
        },
    ),
    BwssbSensorDescription(
        key="meter_reading",
        name="Meter Reading",
        device_class=SensorDeviceClass.WATER,
        native_unit_of_measurement=UnitOfVolume.CUBIC_METERS,
        state_class=SensorStateClass.TOTAL_INCREASING,
        icon="mdi:gauge",
        value_fn=lambda d: d.current_reading_m3,
        attr_fn=lambda d: {
            "rr_number": d.rr_number,
            "previous_reading_m3": d.previous_reading_m3,
            "device_number": d.device_number,
            "energy_dashboard_compatible": True,
        },
    ),
    BwssbSensorDescription(
        key="due_date",
        name="Due Date",
        device_class=SensorDeviceClass.DATE,
        icon="mdi:calendar-clock",
        value_fn=lambda d: d.due_date,
        attr_fn=lambda d: {"bill_date": d.bill_date.isoformat() if d.bill_date else None},
    ),
    BwssbSensorDescription(
        key="water_charges",
        name="Water Charges",
        device_class=SensorDeviceClass.MONETARY,
        native_unit_of_measurement="INR",
        icon="mdi:water-pump",
        value_fn=lambda d: d.water_charges,
    ),
    BwssbSensorDescription(
        key="sanitary_charges",
        name="Sanitary Charges",
        device_class=SensorDeviceClass.MONETARY,
        native_unit_of_measurement="INR",
        icon="mdi:pipe",
        value_fn=lambda d: d.sanitary_charges,
        attr_fn=lambda d: {
            "borewell_charges": d.borewell_charges,
            "meter_charges": d.meter_charges,
        },
    ),
    BwssbSensorDescription(
        key="arrears",
        name="Arrears",
        device_class=SensorDeviceClass.MONETARY,
        native_unit_of_measurement="INR",
        icon="mdi:alert-circle-outline",
        value_fn=lambda d: d.arrears,
    ),
    BwssbSensorDescription(
        key="last_payment",
        name="Last Payment",
        device_class=SensorDeviceClass.MONETARY,
        native_unit_of_measurement="INR",
        icon="mdi:check-decagram-outline",
        value_fn=lambda d: d.last_payment_amount,
        attr_fn=lambda d: {
            "last_payment_date": d.last_payment_date.isoformat() if d.last_payment_date else None
        },
    ),
)


async def async_setup_entry(
    hass: HomeAssistant,
    entry: ConfigEntry,
    async_add_entities: AddEntitiesCallback,
) -> None:
    """Set up BWSSB sensor entities for every configured Account ID."""
    coordinator: BwssbDataUpdateCoordinator = hass.data[DOMAIN][entry.entry_id]
    entities = [
        BwssbSensorEntity(coordinator, rr_number, desc)
        for rr_number in coordinator.rr_numbers
        for desc in SENSORS
    ]
    async_add_entities(entities)


class BwssbSensorEntity(CoordinatorEntity[BwssbDataUpdateCoordinator], SensorEntity):
    """Representation of a BWSSB water bill or meter reading sensor for one RR Account."""

    entity_description: BwssbSensorDescription
    _attr_has_entity_name = True
    _attr_attribution = ATTRIBUTION

    def __init__(
        self,
        coordinator: BwssbDataUpdateCoordinator,
        rr_number: str,
        description: BwssbSensorDescription,
    ) -> None:
        super().__init__(coordinator)
        self._rr_number = rr_number
        self.entity_description = description
        self._attr_unique_id = f"{rr_number}_{description.key}"
        self._attr_device_info = DeviceInfo(
            identifiers={(DOMAIN, rr_number)},
            name=f"BWSSB {rr_number}",
            manufacturer="BWSSB Bengaluru",
            model="Municipal Water Meter",
            entry_type=DeviceEntryType.SERVICE,
        )

    @property
    def native_value(self) -> float | date | str | None:
        if not self.coordinator.data:
            return None
        bill = self.coordinator.data.get(self._rr_number)
        if not bill:
            return None
        return self.entity_description.value_fn(bill)

    @property
    def extra_state_attributes(self) -> dict[str, Any] | None:
        if not self.coordinator.data or not self.entity_description.attr_fn:
            return None
        bill = self.coordinator.data.get(self._rr_number)
        if not bill:
            return None
        return self.entity_description.attr_fn(bill)
`;

  const binarySensorPy = `"""Binary sensor platform for BWSSB bill overdue and high-usage alerts per Account ID."""

from __future__ import annotations

from datetime import date

from homeassistant.components.binary_sensor import (
    BinarySensorDeviceClass,
    BinarySensorEntity,
)
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.helpers.device_registry import DeviceEntryType, DeviceInfo
from homeassistant.helpers.entity_platform import AddEntitiesCallback
from homeassistant.helpers.update_coordinator import CoordinatorEntity

from .const import (
    ATTRIBUTION,
    CONF_HIGH_USAGE_THRESHOLD,
    DEFAULT_HIGH_USAGE_THRESHOLD_KL,
    DOMAIN,
)
from .coordinator import BwssbDataUpdateCoordinator


async def async_setup_entry(
    hass: HomeAssistant,
    entry: ConfigEntry,
    async_add_entities: AddEntitiesCallback,
) -> None:
    """Set up BWSSB binary sensors for every configured Account ID."""
    coordinator: BwssbDataUpdateCoordinator = hass.data[DOMAIN][entry.entry_id]
    entities: list[BinarySensorEntity] = []
    for rr_number in coordinator.rr_numbers:
        entities.append(BwssbBillOverdueSensor(coordinator, rr_number))
        entities.append(BwssbHighUsageSensor(coordinator, entry, rr_number))
    async_add_entities(entities)


class BwssbBillOverdueSensor(CoordinatorEntity[BwssbDataUpdateCoordinator], BinarySensorEntity):
    """Indicates whether the current BWSSB water bill is past due."""

    _attr_has_entity_name = True
    _attr_name = "Bill Overdue"
    _attr_device_class = BinarySensorDeviceClass.PROBLEM
    _attr_attribution = ATTRIBUTION

    def __init__(self, coordinator: BwssbDataUpdateCoordinator, rr_number: str) -> None:
        super().__init__(coordinator)
        self._rr_number = rr_number
        self._attr_unique_id = f"{rr_number}_bill_overdue"
        self._attr_device_info = DeviceInfo(
            identifiers={(DOMAIN, rr_number)},
            name=f"BWSSB {rr_number}",
            manufacturer="BWSSB Bengaluru",
            entry_type=DeviceEntryType.SERVICE,
        )

    @property
    def is_on(self) -> bool | None:
        bill = self.coordinator.data.get(self._rr_number) if self.coordinator.data else None
        if not bill:
            return None
        if bill.status == "Overdue":
            return True
        if bill.status == "Paid" or bill.total_bill_amount <= 0 or not bill.due_date:
            return False
        return bill.due_date < date.today()


class BwssbHighUsageSensor(CoordinatorEntity[BwssbDataUpdateCoordinator], BinarySensorEntity):
    """Indicates whether monthly consumption exceeds the configured kL threshold."""

    _attr_has_entity_name = True
    _attr_name = "High Usage Alert"
    _attr_device_class = BinarySensorDeviceClass.PROBLEM
    _attr_attribution = ATTRIBUTION

    def __init__(
        self,
        coordinator: BwssbDataUpdateCoordinator,
        entry: ConfigEntry,
        rr_number: str,
    ) -> None:
        super().__init__(coordinator)
        self._entry = entry
        self._rr_number = rr_number
        self._attr_unique_id = f"{rr_number}_high_usage_alert"
        self._attr_device_info = DeviceInfo(
            identifiers={(DOMAIN, rr_number)},
            name=f"BWSSB {rr_number}",
            manufacturer="BWSSB Bengaluru",
            entry_type=DeviceEntryType.SERVICE,
        )

    @property
    def is_on(self) -> bool | None:
        bill = self.coordinator.data.get(self._rr_number) if self.coordinator.data else None
        if not bill:
            return None
        threshold = float(
            self._entry.options.get(
                CONF_HIGH_USAGE_THRESHOLD,
                self._entry.data.get(CONF_HIGH_USAGE_THRESHOLD, DEFAULT_HIGH_USAGE_THRESHOLD_KL),
            )
        )
        return bill.consumption_kl > threshold
`;

  const stringsJson = `{
  "config": {
    "step": {
      "user": {
        "title": "Add BWSSB Water Account(s)",
        "description": "Enter one or multiple comma-separated BWSSB Account IDs (RR Numbers, e.g. N-353449, E448219). Home Assistant connects right away to verify water bill and meter reading access. Repeat Add Integration anytime to link accounts with separate logins.",
        "data": {
          "rr_numbers": "BWSSB Account ID / RR Number(s)",
          "account_label": "Account Group Label (optional)",
          "auth_mode": "Connection Mode",
          "username": "OWC Portal Username / Mobile",
          "password": "OWC Portal Password",
          "bridge_url": "BBPS / Self-Hosted Bridge URL",
          "bridge_token": "Bridge Bearer Token (optional)",
          "scan_interval_hours": "Polling Interval (Hours)",
          "high_usage_threshold_kl": "High Usage Alert Threshold (kL)"
        }
      },
      "reauth_confirm": {
        "title": "Re-authenticate BWSSB Connection",
        "description": "Update your BWSSB OWC portal credentials or BBPS bridge token to resume bill and meter reading updates.",
        "data": {
          "username": "OWC Portal Username / Mobile",
          "password": "OWC Portal Password",
          "bridge_url": "BBPS / Self-Hosted Bridge URL",
          "bridge_token": "Bridge Bearer Token (optional)"
        }
      }
    },
    "error": {
      "invalid_rr_number": "Enter one or more valid BWSSB RR Numbers (5–14 alphanumeric characters with at least 4 digits, separated by commas).",
      "invalid_auth": "BWSSB portal rejected the username/password or bridge token.",
      "otp_required": "BWSSB Sajala requested an interactive OTP; use OWC Consumer Portal credentials or a BBPS bridge for unattended polling.",
      "cannot_connect": "Could not connect to BWSSB to fetch bill and meter reading details."
    },
    "abort": {
      "already_configured": "These BWSSB Account IDs are already configured.",
      "reauth_successful": "BWSSB credentials updated successfully."
    }
  },
  "options": {
    "step": {
      "init": {
        "title": "Manage BWSSB Account IDs & Polling",
        "description": "Add or remove comma-separated RR Numbers or adjust polling and usage alert settings.",
        "data": {
          "rr_numbers": "BWSSB Account ID / RR Number(s)",
          "auth_mode": "Connection Mode",
          "scan_interval_hours": "Polling Interval (Hours)",
          "high_usage_threshold_kl": "High Usage Alert Threshold (kL)"
        }
      }
    },
    "error": {
      "invalid_rr_number": "Enter one or more valid comma-separated BWSSB RR Numbers."
    }
  }
}
`;

  const servicesYaml = `refresh_bill:
  name: Refresh BWSSB Bill & Meter Readings
  description: Force an immediate poll of BWSSB for a specific Account ID or all configured meters.
  fields:
    rr_number:
      name: RR Number (Optional)
      description: Specific BWSSB Account ID to refresh. Leave blank to refresh every configured account.
      example: "N-353449"
      selector:
        text:
`;

  const hacsJson = `{
  "name": "BWSSB Water Billing & Usage",
  "content_in_root": false,
  "render_readme": true,
  "homeassistant": "2024.1.0"
}
`;

  const readmeMd = `# BWSSB Water Billing & Usage for Home Assistant

Custom Home Assistant integration for **Bangalore Water Supply and Sewerage Board (BWSSB)** water bills, cumulative meter readings, and multi-account consumption tracking.

## Features
- **Zero Hardcoded Accounts — Post-Install Setup via Add Integration**: Install cleanly first, then add one or multiple BWSSB Account IDs (**RR Numbers**) from **Settings → Devices & Services → Add Integration**.
- **Multi-Account Support**:
  - Enter comma-separated RR Numbers in a single setup (e.g. \`${previewAccounts.join(', ')}\`), **or**
  - Run **Add Integration** multiple times for separate properties/credentials, **or**
  - Click **Configure** on the installed integration anytime to add or remove Account IDs.
- **Water Bill & Meter Reading Details**: Creates a dedicated Home Assistant Device per Account ID exposing Current Bill (\`INR\`), Due Date, Previous & Present Meter Readings (\`m³\`), Monthly Consumption (\`L\` & \`kL\`), Water/Sanitary/Meter charges, Arrears, Last Payment, and Overdue / High-Usage alerts.
- **Energy Dashboard Ready**: \`sensor.bwssb_<rr>_meter_reading\` sets \`device_class: water\`, \`state_class: total_increasing\`, and unit \`m³\`.

## Installation & Post-Install Setup
1. Copy the \`custom_components/bwssb/\` folder into your Home Assistant \`/config/custom_components/\` directory (or install via HACS Custom Repository).
2. Restart Home Assistant.
3. Open **Settings → Devices & Services → Add Integration** and search for **BWSSB Water Billing & Usage**.
4. Enter your BWSSB Account ID(s) (RR Number such as \`N-353449\` or comma-separated \`N-353449, E448219\`), pick your connection mode (OWC Consumer Portal, Sajala Quick Pay, or BBPS Bridge), and submit — Home Assistant connects immediately to verify bill and meter reading access.
`;

  return [
    {
      path: 'custom_components/bwssb/manifest.json',
      name: 'manifest.json',
      language: 'json',
      description: 'Home Assistant integration metadata and Python dependencies',
      content: manifestJson,
    },
    {
      path: 'custom_components/bwssb/__init__.py',
      name: '__init__.py',
      language: 'python',
      description: 'Integration entry point, platform forwarding, reload listener, and refresh service',
      content: initPy,
    },
    {
      path: 'custom_components/bwssb/api.py',
      name: 'api.py',
      language: 'python',
      description: 'Multi-account aiohttp client and BeautifulSoup parser for bill & meter reading data',
      content: apiPy,
    },
    {
      path: 'custom_components/bwssb/coordinator.py',
      name: 'coordinator.py',
      language: 'python',
      description: 'Multi-account DataUpdateCoordinator polling all configured RR Account IDs',
      content: coordinatorPy,
    },
    {
      path: 'custom_components/bwssb/config_flow.py',
      name: 'config_flow.py',
      language: 'python',
      description: 'Post-install Add Integration ConfigFlow, connection validation, Reauth, and OptionsFlow',
      content: configFlowPy,
    },
    {
      path: 'custom_components/bwssb/const.py',
      name: 'const.py',
      language: 'python',
      description: 'BWSSB endpoints, config keys, and default polling/threshold settings (no hardcoded RR IDs)',
      content: constPy,
    },
    {
      path: 'custom_components/bwssb/sensor.py',
      name: 'sensor.py',
      language: 'python',
      description: 'Per-account Home Assistant devices with 8 water bill and meter reading sensors',
      content: sensorPy,
    },
    {
      path: 'custom_components/bwssb/binary_sensor.py',
      name: 'binary_sensor.py',
      language: 'python',
      description: 'Per-account overdue bill and high water usage binary sensors',
      content: binarySensorPy,
    },
    {
      path: 'custom_components/bwssb/strings.json',
      name: 'strings.json',
      language: 'json',
      description: 'Add Integration, Reauth, and Manage Accounts form labels and error messages',
      content: stringsJson,
    },
    {
      path: 'custom_components/bwssb/translations/en.json',
      name: 'translations/en.json',
      language: 'json',
      description: 'English UI translations matching strings.json',
      content: stringsJson,
    },
    {
      path: 'custom_components/bwssb/services.yaml',
      name: 'services.yaml',
      language: 'yaml',
      description: 'Home Assistant service definition for bwssb.refresh_bill (single or all RR accounts)',
      content: servicesYaml,
    },
    {
      path: 'hacs.json',
      name: 'hacs.json',
      language: 'json',
      description: 'HACS custom repository manifest',
      content: hacsJson,
    },
    {
      path: 'README.md',
      name: 'README.md',
      language: 'markdown',
      description: 'Post-install Add Integration, multi-account setup, and Energy Dashboard guide',
      content: readmeMd,
    },
  ];
}

export function generateLovelaceYaml(opts: IntegrationConfigOptions): string {
  const basePrefix = (opts.entityPrefix || 'bwssb').toLowerCase().replace(/[^a-z0-9_]/g, '_') || 'bwssb';
  const accounts = resolveAccountIds(opts);

  const accountCards = accounts
    .map((rr) => {
      const prefix = `${basePrefix}_${slugifyRrForEntity(rr)}`;
      return `      - type: conditional
        conditions:
          - entity: binary_sensor.${prefix}_bill_overdue
            state: "on"
        card:
          type: markdown
          content: >
            **BWSSB Bill Overdue (${rr})** — ₹{{ states('sensor.${prefix}_current_bill') }}
            was due on {{ states('sensor.${prefix}_due_date') }}. Pay via Sajala Quick Pay.

      - type: entities
        title: BWSSB Account · ${rr}
        show_header_toggle: false
        entities:
          - entity: sensor.${prefix}_current_bill
            name: Current Bill Payable
          - entity: sensor.${prefix}_due_date
            name: Due Date
          - entity: sensor.${prefix}_water_consumption
            name: Monthly Consumption (Litres)
          - entity: sensor.${prefix}_meter_reading
            name: Cumulative Meter Reading (m³)
          - entity: sensor.${prefix}_water_charges
            name: Water Charges
          - entity: sensor.${prefix}_sanitary_charges
            name: Sanitary & Borewell Charges
          - entity: sensor.${prefix}_arrears
            name: Arrears
          - entity: binary_sensor.${prefix}_high_usage_alert
            name: High Usage Alert (>${opts.highUsageThresholdKl} kL)`;
    })
    .join('\n\n');

  const meterEntities = accounts
    .map((rr) => `          - sensor.${basePrefix}_${slugifyRrForEntity(rr)}_meter_reading`)
    .join('\n');

  return `title: BWSSB Water & Billing (${accounts.join(', ')})
views:
  - title: Water Overview
    path: bwssb-water
    cards:
${accountCards}

      - type: statistics-graph
        title: Water Consumption History (All Accounts)
        entities:
${meterEntities}
        chart_type: bar
        period: month
        stat_types:
          - change
        days_to_show: 365
`;
}

export function generateAutomationYaml(opts: IntegrationConfigOptions): string {
  const basePrefix = (opts.entityPrefix || 'bwssb').toLowerCase().replace(/[^a-z0-9_]/g, '_') || 'bwssb';
  const accounts = resolveAccountIds(opts);
  const notify = opts.notifyService.trim() || 'notify.mobile_app_phone';
  const days = Math.max(1, Math.min(14, opts.dueReminderDays || 3));

  const billEntitiesList = accounts
    .map((rr) => `'sensor.${basePrefix}_${slugifyRrForEntity(rr)}_current_bill'`)
    .join(', ');
  const highUsageTriggers = accounts
    .map((rr) => `    - binary_sensor.${basePrefix}_${slugifyRrForEntity(rr)}_high_usage_alert`)
    .join('\n');
  const dueDateCheckBlocks = accounts
    .map((rr) => {
      const prefix = `${basePrefix}_${slugifyRrForEntity(rr)}`;
      return `      - conditions:
          - condition: trigger
            id: daily_bill_check
          - condition: template
            value_template: >
              {% set due = strptime(states('sensor.${prefix}_due_date'), '%Y-%m-%d', none) %}
              {% if due is not none and states('sensor.${prefix}_current_bill') | float(0) > 0 %}
                {{ (due.date() - now().date()).days in [0, ${days}] }}
              {% else %}
                false
              {% endif %}
        sequence:
          - service: ${notify}
            data:
              title: "BWSSB Water Bill Due Soon (${rr})"
              message: >
                Bill of ₹{{ states('sensor.${prefix}_current_bill') }} for RR ${rr}
                is due on {{ states('sensor.${prefix}_due_date') }}.`;
    })
    .join('\n');

  return `alias: BWSSB Multi-Account Bill Due & High Water Usage Alerts
description: Notify ${days} days before BWSSB due dates or when usage exceeds ${opts.highUsageThresholdKl} kL across ${accounts.join(', ')}
mode: parallel
# Monitored bill sensors: [${billEntitiesList}]
trigger:
  - platform: time
    at: "09:00:00"
    id: daily_bill_check
  - platform: state
    entity_id:
${highUsageTriggers}
    to: "on"
    id: usage_spike

action:
  - choose:
${dueDateCheckBlocks}
      - conditions:
          - condition: trigger
            id: usage_spike
        sequence:
          - service: ${notify}
            data:
              title: "High Water Consumption Detected"
              message: >
                {{ trigger.to_state.attributes.friendly_name | default(trigger.entity_id) }}
                triggered (threshold: ${opts.highUsageThresholdKl} kL). Check sump/overhead float valves.
`;
}
