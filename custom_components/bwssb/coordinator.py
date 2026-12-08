"""DataUpdateCoordinator for multi-account BWSSB Water Billing & Usage."""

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
