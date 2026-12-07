export interface IntegrationConfigOptions {
  rrNumber: string;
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

export function generateIntegrationFiles(opts: IntegrationConfigOptions): IntegrationFile[] {
  const rr = (opts.rrNumber || 'N-353449').trim().toUpperCase();
  const scanHours = Math.max(1, Math.min(24, opts.scanIntervalHours || 6));
  const thresholdKl = Math.max(5, opts.highUsageThresholdKl || 35);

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
  "version": "1.0.0"
}
`;

  const constPy = `"""Constants for the BWSSB Water Billing & Usage integration."""

from datetime import timedelta

DOMAIN = "bwssb"
ATTRIBUTION = "Data provided by Bangalore Water Supply and Sewerage Board (BWSSB)"

CONF_RR_NUMBER = "rr_number"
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

DEFAULT_RR_NUMBER = "${rr}"
DEFAULT_AUTH_MODE = "${opts.authMode}"
DEFAULT_SCAN_INTERVAL_HOURS = ${scanHours}
DEFAULT_HIGH_USAGE_THRESHOLD_KL = ${thresholdKl}.0

OWC_BASE_URL = "https://owc.bwssb.gov.in"
OWC_LOGIN_URL = f"{OWC_BASE_URL}/"
SAJALA_QUICKPAY_URL = "https://bwsajala.karnataka.gov.in/bwssb_onlinepg/quickpay.aspx"

MIN_TIME_BETWEEN_UPDATES = timedelta(hours=DEFAULT_SCAN_INTERVAL_HOURS)
`;

  const apiPy = `"""Async API client for fetching BWSSB bills and water consumption."""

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
    """Raised when portal credentials or OTP session expired."""


@dataclass
class BwssbBillData:
    """Normalized bill and meter usage payload for a single RR Number."""

    rr_number: str
    consumer_name: str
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
    last_payment_amount: float
    last_payment_date: date | None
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
    """Parse BWSSB Sajala ASP.NET or OWC HTML tables into structured bill data."""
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
    last_payment = _parse_float(pick("last payment", "paid amount"))

    if total_bill == 0.0 and water_charges == 0.0 and not pick("rr no", "rr number", "rrno", "lblrrno"):
        raise BwssbApiError("Unable to locate BWSSB bill fields in portal HTML response")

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
        last_payment_amount=last_payment,
        last_payment_date=_parse_date(pick("last payment date", "receipt date")),
        status=status,
        tariff_category=pick("category", "tariff") or "Domestic",
        raw_source=source,
    )


class BwssbApiClient:
    """Client that fetches BWSSB water bills via OWC, Sajala QuickPay, or BBPS Bridge."""

    def __init__(
        self,
        session: aiohttp.ClientSession,
        rr_number: str,
        auth_mode: str,
        username: str | None = None,
        password: str | None = None,
        bridge_url: str | None = None,
        bridge_token: str | None = None,
    ) -> None:
        self._session = session
        self._rr_number = rr_number.strip().upper()
        self._auth_mode = auth_mode
        self._username = username
        self._password = password
        self._bridge_url = bridge_url
        self._bridge_token = bridge_token

    async def async_fetch_bill(self) -> BwssbBillData:
        """Fetch latest BWSSB bill & consumption details."""
        if self._auth_mode == AUTH_MODE_BBPS:
            return await self._fetch_via_bbps_bridge()
        if self._auth_mode == AUTH_MODE_SAJALA:
            return await self._fetch_via_sajala_quickpay()
        return await self._fetch_via_owc_portal()

    async def _fetch_via_sajala_quickpay(self) -> BwssbBillData:
        """Load Sajala ASP.NET ViewState and submit RR number lookup."""
        headers = {
            "User-Agent": "HomeAssistant-BWSSB/1.0",
            "Accept": "text/html,application/xhtml+xml",
        }
        async with self._session.get(SAJALA_QUICKPAY_URL, headers=headers, timeout=20) as resp:
            if resp.status >= 400:
                raise BwssbApiError(f"Sajala portal returned HTTP {resp.status}")
            landing_html = await resp.text()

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
            "ctl00$ContentPlaceHolder1$txtRRNo": self._rr_number,
            "ctl00$ContentPlaceHolder1$btnSubmit": "Submit",
        }

        async with self._session.post(
            SAJALA_QUICKPAY_URL, data=payload, headers=headers, timeout=25
        ) as post_resp:
            if post_resp.status >= 400:
                raise BwssbApiError(f"Sajala lookup returned HTTP {post_resp.status}")
            result_html = await post_resp.text()

        if "enter otp" in result_html.lower() and "lblbillamount" not in result_html.lower():
            raise BwssbAuthError(
                "BWSSB Sajala requested OTP verification; use OWC portal login or BBPS bridge for unattended polling"
            )

        return parse_bwssb_html(result_html, self._rr_number, "sajala_quickpay")

    async def _fetch_via_owc_portal(self) -> BwssbBillData:
        """Authenticate against owc.bwssb.gov.in consumer portal and fetch bill table."""
        if not self._username or not self._password:
            raise BwssbAuthError("OWC portal username and password are required")

        headers = {"User-Agent": "HomeAssistant-BWSSB/1.0"}
        async with self._session.get(OWC_LOGIN_URL, headers=headers, timeout=20) as resp:
            if resp.status >= 400:
                raise BwssbApiError(f"OWC portal returned HTTP {resp.status}")
            login_page = await resp.text()

        soup = BeautifulSoup(login_page, "html.parser")
        csrf_input = soup.find("input", {"name": re.compile(r"csrf|token|__RequestVerificationToken", re.I)})
        form_data: dict[str, Any] = {
            "username": self._username,
            "password": self._password,
            "rr_number": self._rr_number,
        }
        if csrf_input and csrf_input.get("name"):
            form_data[csrf_input["name"]] = csrf_input.get("value", "")

        async with self._session.post(OWC_LOGIN_URL, data=form_data, headers=headers, timeout=25) as auth_resp:
            html = await auth_resp.text()
            if auth_resp.status in (401, 403) or "invalid credentials" in html.lower():
                raise BwssbAuthError("Invalid BWSSB OWC portal credentials")

        return parse_bwssb_html(html, self._rr_number, "owc_portal")

    async def _fetch_via_bbps_bridge(self) -> BwssbBillData:
        """Fetch normalized bill payload from an authorized BBPS / self-hosted bridge endpoint."""
        if not self._bridge_url:
            raise BwssbApiError("BBPS bridge URL is not configured")

        headers = {"Accept": "application/json"}
        if self._bridge_token:
            headers["Authorization"] = f"Bearer {self._bridge_token}"

        async with self._session.get(
            self._bridge_url,
            params={"rr_number": self._rr_number},
            headers=headers,
            timeout=20,
        ) as resp:
            if resp.status in (401, 403):
                raise BwssbAuthError("BBPS bridge rejected authentication token")
            if resp.status >= 400:
                raise BwssbApiError(f"BBPS bridge returned HTTP {resp.status}")
            data = await resp.json()

        cons_kl = float(data.get("consumptionKl", data.get("consumption_kl", 0)))
        return BwssbBillData(
            rr_number=data.get("rrNumber", self._rr_number),
            consumer_name=data.get("consumerName", f"BWSSB {self._rr_number}"),
            bill_number=data.get("billNumber", f"BW-{self._rr_number}"),
            bill_date=_parse_date(data.get("billDate")),
            due_date=_parse_date(data.get("dueDate")),
            previous_reading_m3=float(data.get("previousReadingM3", 0)),
            current_reading_m3=float(data.get("currentReadingM3", 0)),
            consumption_kl=cons_kl,
            consumption_litres=float(data.get("consumptionLitres", cons_kl * 1000)),
            water_charges=float(data.get("waterCharges", 0)),
            sanitary_charges=float(data.get("sanitaryCharges", 0)),
            borewell_charges=float(data.get("borewellCharges", 0)),
            meter_charges=float(data.get("meterCharges", 30)),
            arrears=float(data.get("arrears", 0)),
            total_bill_amount=float(data.get("totalBillAmount", 0)),
            last_payment_amount=float(data.get("lastPaymentAmount", 0)),
            last_payment_date=_parse_date(data.get("lastPaymentDate")),
            status=data.get("status", "Due"),
            tariff_category=data.get("category", "Domestic"),
            raw_source="bbps_bridge",
        )
`;

  const coordinatorPy = `"""DataUpdateCoordinator for BWSSB Water Billing & Usage."""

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
    CONF_SCAN_INTERVAL,
    CONF_USERNAME,
    DEFAULT_SCAN_INTERVAL_HOURS,
    DOMAIN,
)

_LOGGER = logging.getLogger(__name__)


class BwssbDataUpdateCoordinator(DataUpdateCoordinator[BwssbBillData]):
    """Coordinator to poll BWSSB bill and water meter consumption."""

    config_entry: ConfigEntry

    def __init__(self, hass: HomeAssistant, entry: ConfigEntry) -> None:
        self.config_entry = entry
        scan_hours = entry.options.get(
            CONF_SCAN_INTERVAL,
            entry.data.get(CONF_SCAN_INTERVAL, DEFAULT_SCAN_INTERVAL_HOURS),
        )
        session = async_get_clientsession(hass)
        self.client = BwssbApiClient(
            session=session,
            rr_number=entry.data[CONF_RR_NUMBER],
            auth_mode=entry.data[CONF_AUTH_MODE],
            username=entry.data.get(CONF_USERNAME),
            password=entry.data.get(CONF_PASSWORD),
            bridge_url=entry.data.get(CONF_BRIDGE_URL),
            bridge_token=entry.data.get(CONF_BRIDGE_TOKEN),
        )
        super().__init__(
            hass,
            _LOGGER,
            name=f"{DOMAIN}_{entry.data[CONF_RR_NUMBER]}",
            update_interval=timedelta(hours=int(scan_hours)),
        )

    async def _async_update_data(self) -> BwssbBillData:
        try:
            return await self.client.async_fetch_bill()
        except BwssbAuthError as err:
            raise ConfigEntryAuthFailed(str(err)) from err
        except BwssbApiError as err:
            raise UpdateFailed(f"Error fetching BWSSB bill: {err}") from err
`;

  const initPy = `"""The BWSSB Water Billing & Usage integration."""

from __future__ import annotations

from homeassistant.config_entries import ConfigEntry
from homeassistant.const import Platform
from homeassistant.core import HomeAssistant, ServiceCall

from .const import DOMAIN
from .coordinator import BwssbDataUpdateCoordinator

PLATFORMS: list[Platform] = [Platform.SENSOR, Platform.BINARY_SENSOR]


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Set up BWSSB Water Billing from a config entry."""
    coordinator = BwssbDataUpdateCoordinator(hass, entry)
    await coordinator.async_config_entry_first_refresh()

    hass.data.setdefault(DOMAIN, {})[entry.entry_id] = coordinator
    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)

    async def handle_refresh_bill(_call: ServiceCall) -> None:
        for coord in hass.data.get(DOMAIN, {}).values():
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

  const configFlowPy = `"""Config flow for BWSSB Water Billing & Usage integration."""

from __future__ import annotations

import re
from typing import Any

import voluptuous as vol

from homeassistant import config_entries
from homeassistant.core import callback
from homeassistant.data_entry_flow import FlowResult

from .const import (
    AUTH_MODE_BBPS,
    AUTH_MODE_OWC,
    AUTH_MODE_SAJALA,
    CONF_AUTH_MODE,
    CONF_BRIDGE_TOKEN,
    CONF_BRIDGE_URL,
    CONF_HIGH_USAGE_THRESHOLD,
    CONF_PASSWORD,
    CONF_RR_NUMBER,
    CONF_SCAN_INTERVAL,
    CONF_USERNAME,
    DEFAULT_AUTH_MODE,
    DEFAULT_HIGH_USAGE_THRESHOLD_KL,
    DEFAULT_RR_NUMBER,
    DEFAULT_SCAN_INTERVAL_HOURS,
    DOMAIN,
)


def _is_valid_rr(rr_number: str) -> bool:
    normalized = rr_number.strip().upper()
    return bool(re.match(r"^[A-Z0-9-]{5,14}$", normalized) and re.search(r"\\d{4,}", normalized))


class BwssbConfigFlow(config_entries.ConfigFlow, domain=DOMAIN):
    """Handle a config flow for BWSSB Water Billing."""

    VERSION = 1

    async def async_step_user(self, user_input: dict[str, Any] | None = None) -> FlowResult:
        errors: dict[str, str] = {}

        if user_input is not None:
            rr = user_input[CONF_RR_NUMBER].strip().upper()
            if not _is_valid_rr(rr):
                errors[CONF_RR_NUMBER] = "invalid_rr_number"
            else:
                await self.async_set_unique_id(f"bwssb_{rr}")
                self._abort_if_unique_id_configured()
                user_input[CONF_RR_NUMBER] = rr
                return self.async_create_entry(title=f"BWSSB {rr}", data=user_input)

        schema = vol.Schema(
            {
                vol.Required(CONF_RR_NUMBER, default=DEFAULT_RR_NUMBER): str,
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

    @staticmethod
    @callback
    def async_get_options_flow(config_entry: config_entries.ConfigEntry) -> config_entries.OptionsFlow:
        return BwssbOptionsFlowHandler(config_entry)


class BwssbOptionsFlowHandler(config_entries.OptionsFlow):
    """Handle options flow to adjust polling and usage alert threshold."""

    def __init__(self, config_entry: config_entries.ConfigEntry) -> None:
        self._entry = config_entry

    async def async_step_init(self, user_input: dict[str, Any] | None = None) -> FlowResult:
        if user_input is not None:
            return self.async_create_entry(title="", data=user_input)

        current_scan = self._entry.options.get(
            CONF_SCAN_INTERVAL,
            self._entry.data.get(CONF_SCAN_INTERVAL, DEFAULT_SCAN_INTERVAL_HOURS),
        )
        current_threshold = self._entry.options.get(
            CONF_HIGH_USAGE_THRESHOLD,
            self._entry.data.get(CONF_HIGH_USAGE_THRESHOLD, DEFAULT_HIGH_USAGE_THRESHOLD_KL),
        )

        schema = vol.Schema(
            {
                vol.Required(CONF_SCAN_INTERVAL, default=current_scan): vol.All(
                    vol.Coerce(int), vol.Range(min=1, max=24)
                ),
                vol.Required(CONF_HIGH_USAGE_THRESHOLD, default=current_threshold): vol.All(
                    vol.Coerce(float), vol.Range(min=5.0, max=5000.0)
                ),
            }
        )
        return self.async_show_form(step_id="init", data_schema=schema)
`;

  const sensorPy = `"""Sensor platform for BWSSB Water Billing & Usage."""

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
from .const import ATTRIBUTION, CONF_RR_NUMBER, DOMAIN
from .coordinator import BwssbDataUpdateCoordinator


@dataclass(frozen=True, kw_only=True)
class BwssbSensorDescription(SensorEntityDescription):
    """Describe a BWSSB sensor entity."""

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
            "bill_number": d.bill_number,
            "bill_status": d.status,
            "tariff_category": d.tariff_category,
        },
    ),
    BwssbSensorDescription(
        key="water_consumption",
        name="Monthly Water Consumption",
        device_class=SensorDeviceClass.WATER,
        native_unit_of_measurement=UnitOfVolume.LITERS,
        state_class=SensorStateClass.MEASUREMENT,
        icon="mdi:water",
        value_fn=lambda d: d.consumption_litres,
        attr_fn=lambda d: {
            "consumption_kl": d.consumption_kl,
            "previous_reading_m3": d.previous_reading_m3,
            "current_reading_m3": d.current_reading_m3,
        },
    ),
    BwssbSensorDescription(
        key="meter_reading",
        name="Cumulative Meter Reading",
        device_class=SensorDeviceClass.WATER,
        native_unit_of_measurement=UnitOfVolume.CUBIC_METERS,
        state_class=SensorStateClass.TOTAL_INCREASING,
        icon="mdi:gauge",
        value_fn=lambda d: d.current_reading_m3,
        attr_fn=lambda d: {"energy_dashboard_compatible": True},
    ),
    BwssbSensorDescription(
        key="due_date",
        name="Bill Due Date",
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
        name="Last Payment Amount",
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
    """Set up BWSSB sensor entities."""
    coordinator: BwssbDataUpdateCoordinator = hass.data[DOMAIN][entry.entry_id]
    async_add_entities(BwssbSensorEntity(coordinator, entry, desc) for desc in SENSORS)


class BwssbSensorEntity(CoordinatorEntity[BwssbDataUpdateCoordinator], SensorEntity):
    """Representation of a BWSSB water billing sensor."""

    entity_description: BwssbSensorDescription
    _attr_has_entity_name = True
    _attr_attribution = ATTRIBUTION

    def __init__(
        self,
        coordinator: BwssbDataUpdateCoordinator,
        entry: ConfigEntry,
        description: BwssbSensorDescription,
    ) -> None:
        super().__init__(coordinator)
        self.entity_description = description
        rr = entry.data[CONF_RR_NUMBER]
        self._attr_unique_id = f"{rr}_{description.key}"
        self._attr_device_info = DeviceInfo(
            identifiers={(DOMAIN, rr)},
            name=f"BWSSB Meter {rr}",
            manufacturer="BWSSB Bengaluru",
            model="Municipal Water Meter",
            entry_type=DeviceEntryType.SERVICE,
        )

    @property
    def native_value(self) -> float | date | str | None:
        if not self.coordinator.data:
            return None
        return self.entity_description.value_fn(self.coordinator.data)

    @property
    def extra_state_attributes(self) -> dict[str, Any] | None:
        if not self.coordinator.data or not self.entity_description.attr_fn:
            return None
        return self.entity_description.attr_fn(self.coordinator.data)
`;

  const binarySensorPy = `"""Binary sensor platform for BWSSB bill overdue and high-usage alerts."""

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
    CONF_RR_NUMBER,
    DEFAULT_HIGH_USAGE_THRESHOLD_KL,
    DOMAIN,
)
from .coordinator import BwssbDataUpdateCoordinator


async def async_setup_entry(
    hass: HomeAssistant,
    entry: ConfigEntry,
    async_add_entities: AddEntitiesCallback,
) -> None:
    """Set up BWSSB binary sensors."""
    coordinator: BwssbDataUpdateCoordinator = hass.data[DOMAIN][entry.entry_id]
    async_add_entities(
        [
            BwssbBillOverdueSensor(coordinator, entry),
            BwssbHighUsageSensor(coordinator, entry),
        ]
    )


class BwssbBillOverdueSensor(CoordinatorEntity[BwssbDataUpdateCoordinator], BinarySensorEntity):
    """Indicates whether the current BWSSB water bill is past due."""

    _attr_has_entity_name = True
    _attr_name = "Bill Overdue"
    _attr_device_class = BinarySensorDeviceClass.PROBLEM
    _attr_attribution = ATTRIBUTION

    def __init__(self, coordinator: BwssbDataUpdateCoordinator, entry: ConfigEntry) -> None:
        super().__init__(coordinator)
        rr = entry.data[CONF_RR_NUMBER]
        self._attr_unique_id = f"{rr}_bill_overdue"
        self._attr_device_info = DeviceInfo(
            identifiers={(DOMAIN, rr)},
            name=f"BWSSB Meter {rr}",
            manufacturer="BWSSB Bengaluru",
            entry_type=DeviceEntryType.SERVICE,
        )

    @property
    def is_on(self) -> bool | None:
        data = self.coordinator.data
        if not data:
            return None
        if data.status == "Overdue":
            return True
        if data.status == "Paid" or data.total_bill_amount <= 0 or not data.due_date:
            return False
        return data.due_date < date.today()


class BwssbHighUsageSensor(CoordinatorEntity[BwssbDataUpdateCoordinator], BinarySensorEntity):
    """Indicates whether monthly consumption exceeds the configured kL threshold."""

    _attr_has_entity_name = True
    _attr_name = "High Usage Alert"
    _attr_device_class = BinarySensorDeviceClass.PROBLEM
    _attr_attribution = ATTRIBUTION

    def __init__(self, coordinator: BwssbDataUpdateCoordinator, entry: ConfigEntry) -> None:
        super().__init__(coordinator)
        self._entry = entry
        rr = entry.data[CONF_RR_NUMBER]
        self._attr_unique_id = f"{rr}_high_usage_alert"
        self._attr_device_info = DeviceInfo(
            identifiers={(DOMAIN, rr)},
            name=f"BWSSB Meter {rr}",
            manufacturer="BWSSB Bengaluru",
            entry_type=DeviceEntryType.SERVICE,
        )

    @property
    def is_on(self) -> bool | None:
        data = self.coordinator.data
        if not data:
            return None
        threshold = float(
            self._entry.options.get(
                CONF_HIGH_USAGE_THRESHOLD,
                self._entry.data.get(CONF_HIGH_USAGE_THRESHOLD, DEFAULT_HIGH_USAGE_THRESHOLD_KL),
            )
        )
        return data.consumption_kl > threshold
`;

  const stringsJson = `{
  "config": {
    "step": {
      "user": {
        "title": "Connect BWSSB Water Account",
        "description": "Configure your BWSSB Revenue Register (RR) Number and polling method.",
        "data": {
          "rr_number": "RR Number (e.g. E448219)",
          "auth_mode": "Connection Mode",
          "username": "OWC Portal Username / Mobile (optional)",
          "password": "OWC Portal Password (optional)",
          "bridge_url": "BBPS / Self-Hosted Bridge URL (optional)",
          "bridge_token": "Bridge Bearer Token (optional)",
          "scan_interval_hours": "Polling Interval (Hours)",
          "high_usage_threshold_kl": "High Usage Alert Threshold (kL)"
        }
      }
    },
    "error": {
      "invalid_rr_number": "Invalid BWSSB RR Number format. Expected 5–14 alphanumeric characters."
    },
    "abort": {
      "already_configured": "This BWSSB RR Number is already configured."
    }
  },
  "options": {
    "step": {
      "init": {
        "title": "BWSSB Polling & Alert Options",
        "data": {
          "scan_interval_hours": "Polling Interval (Hours)",
          "high_usage_threshold_kl": "High Usage Alert Threshold (kL)"
        }
      }
    }
  }
}
`;

  const servicesYaml = `refresh_bill:
  name: Refresh BWSSB Bill
  description: Force an immediate poll of the BWSSB portal for all configured RR meters.
`;

  const hacsJson = `{
  "name": "BWSSB Water Billing & Usage",
  "content_in_root": false,
  "render_readme": true,
  "homeassistant": "2024.1.0"
}
`;

  const readmeMd = `# BWSSB Water Billing & Usage for Home Assistant

Custom Home Assistant integration for **Bangalore Water Supply and Sewerage Board (BWSSB)** water bills, meter readings, and monthly consumption tracking.

## Features
- **UI Config Flow**: Add your BWSSB **RR Number** directly in Settings -> Devices & Services -> Add Integration.
- **Energy Dashboard Ready**: \`sensor.bwssb_cumulative_meter_reading\` uses \`device_class: water\` and \`state_class: total_increasing\` in \`m³\`, ready to add under *Settings -> Dashboards -> Energy -> Water Consumption*.
- **Billing & Tariff Sensors**: Current Bill Due (\`INR\`), Due Date, Water Charges, Sanitary Charges, Arrears, and Last Payment.
- **Proactive Binary Alerts**: \`binary_sensor.bwssb_bill_overdue\` and \`binary_sensor.bwssb_high_usage_alert\` (configurable threshold: \`${thresholdKl} kL\`).

## Installation
1. Copy the \`custom_components/bwssb/\` folder into your Home Assistant \`/config/custom_components/\` directory.
2. Restart Home Assistant.
3. Go to **Settings -> Devices & Services -> Add Integration** and search for **BWSSB Water Billing & Usage**.
4. Enter RR Number **\`${rr}\`** and choose your polling source (OWC Consumer Portal, Sajala Quick Pay, or a BBPS/JSON bridge).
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
      description: 'Integration entry point, platform forwarding, and manual refresh service',
      content: initPy,
    },
    {
      path: 'custom_components/bwssb/api.py',
      name: 'api.py',
      language: 'python',
      description: 'Async aiohttp client and BeautifulSoup parser for BWSSB OWC, Sajala, and BBPS',
      content: apiPy,
    },
    {
      path: 'custom_components/bwssb/coordinator.py',
      name: 'coordinator.py',
      language: 'python',
      description: 'DataUpdateCoordinator handling polling cadence and auth failures',
      content: coordinatorPy,
    },
    {
      path: 'custom_components/bwssb/config_flow.py',
      name: 'config_flow.py',
      language: 'python',
      description: 'UI ConfigFlow and OptionsFlow with RR Number validation',
      content: configFlowPy,
    },
    {
      path: 'custom_components/bwssb/const.py',
      name: 'const.py',
      language: 'python',
      description: 'BWSSB portal URLs, config keys, and default thresholds',
      content: constPy,
    },
    {
      path: 'custom_components/bwssb/sensor.py',
      name: 'sensor.py',
      language: 'python',
      description: '8 monetary, water consumption, due date, and Energy Dashboard meter sensors',
      content: sensorPy,
    },
    {
      path: 'custom_components/bwssb/binary_sensor.py',
      name: 'binary_sensor.py',
      language: 'python',
      description: 'Overdue bill and high water usage alert binary sensors',
      content: binarySensorPy,
    },
    {
      path: 'custom_components/bwssb/strings.json',
      name: 'strings.json',
      language: 'json',
      description: 'Config flow UI labels and validation error messages',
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
      description: 'Home Assistant service definition for bwssb.refresh_bill',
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
      description: 'Setup, Energy Dashboard, and HACS instructions',
      content: readmeMd,
    },
  ];
}

export function generateLovelaceYaml(opts: IntegrationConfigOptions): string {
  const prefix = (opts.entityPrefix || 'bwssb').toLowerCase().replace(/[^a-z0-9_]/g, '_') || 'bwssb';
  const rr = (opts.rrNumber || 'E448219').trim().toUpperCase();

  return `title: BWSSB Water & Billing (${rr})
views:
  - title: Water Overview
    path: bwssb-water
    cards:
      - type: conditional
        conditions:
          - entity: binary_sensor.${prefix}_bill_overdue
            state: "on"
        card:
          type: markdown
          content: >
            **BWSSB Bill Overdue** — ₹{{ states('sensor.${prefix}_current_bill') }}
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
            name: Cumulative Meter Reading
          - entity: sensor.${prefix}_water_charges
            name: Water Charges
          - entity: sensor.${prefix}_sanitary_charges
            name: Sanitary & Borewell Charges
          - entity: sensor.${prefix}_arrears
            name: Arrears
          - entity: binary_sensor.${prefix}_high_usage_alert
            name: High Usage Alert (>${opts.highUsageThresholdKl} kL)

      - type: statistics-graph
        title: Water Consumption History
        entities:
          - sensor.${prefix}_meter_reading
        chart_type: bar
        period: month
        stat_types:
          - change
        days_to_show: 365
`;
}

export function generateAutomationYaml(opts: IntegrationConfigOptions): string {
  const prefix = (opts.entityPrefix || 'bwssb').toLowerCase().replace(/[^a-z0-9_]/g, '_') || 'bwssb';
  const notify = opts.notifyService.trim() || 'notify.mobile_app_phone';
  const days = Math.max(1, Math.min(14, opts.dueReminderDays || 3));

  return `alias: BWSSB Bill Due & High Water Usage Alerts
description: Notify ${days} days before BWSSB bill due date or when usage exceeds ${opts.highUsageThresholdKl} kL
mode: single
trigger:
  - platform: time
    at: "09:00:00"
    id: daily_bill_check
  - platform: state
    entity_id: binary_sensor.${prefix}_high_usage_alert
    to: "on"
    id: usage_spike

action:
  - choose:
      - conditions:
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
              title: "BWSSB Water Bill Due Soon"
              message: >
                Bill of ₹{{ states('sensor.${prefix}_current_bill') }} for RR ${opts.rrNumber}
                is due on {{ states('sensor.${prefix}_due_date') }}.
      - conditions:
          - condition: trigger
            id: usage_spike
        sequence:
          - service: ${notify}
            data:
              title: "High Water Consumption Detected"
              message: >
                BWSSB usage reached {{ states('sensor.${prefix}_water_consumption') }} L
                (threshold: ${opts.highUsageThresholdKl} kL). Check sump/overhead float valves.
`;
}
