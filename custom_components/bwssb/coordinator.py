"""DataUpdateCoordinator for multi-account BWSSB Water Billing & Usage."""

from __future__ import annotations

from datetime import timedelta
import logging

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import ConfigEntryAuthFailed
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.storage import Store
from homeassistant.helpers.update_coordinator import DataUpdateCoordinator, UpdateFailed

from .api import (
    BwssbApiClient,
    BwssbApiError,
    BwssbAuthError,
    BwssbBillData,
    bill_from_dict,
    bill_to_dict,
)
from .const import (
    CONF_ALLOW_OFFLINE_SETUP,
    CONF_AUTH_MODE,
    CONF_BRIDGE_TOKEN,
    CONF_BRIDGE_URL,
    CONF_PASSWORD,
    CONF_RR_NUMBER,
    CONF_RR_NUMBERS,
    CONF_SCAN_INTERVAL,
    CONF_USERNAME,
    CONF_VERIFY_SSL,
    DEFAULT_AUTH_MODE,
    DEFAULT_SCAN_INTERVAL_HOURS,
    DOMAIN,
)

_LOGGER = logging.getLogger(__name__)
STORAGE_VERSION = 1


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
        self.webhook_id = f"{DOMAIN}_{entry.entry_id[:16]}"
        self.last_sync_error: str | None = None
        self.allow_offline_setup = bool(
            entry.options.get(
                CONF_ALLOW_OFFLINE_SETUP,
                entry.data.get(CONF_ALLOW_OFFLINE_SETUP, True),
            )
        )
        self._store: Store[dict[str, dict[str, object]]] = Store(
            hass, STORAGE_VERSION, f"{DOMAIN}_{entry.entry_id}"
        )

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
        verify_ssl = bool(
            entry.options.get(CONF_VERIFY_SSL, entry.data.get(CONF_VERIFY_SSL, True))
        )

        session = async_get_clientsession(hass)
        self.client = BwssbApiClient(
            session=session,
            auth_mode=auth_mode,
            username=username,
            password=password,
            bridge_url=bridge_url,
            bridge_token=bridge_token,
            verify_ssl=verify_ssl,
        )
        super().__init__(
            hass,
            _LOGGER,
            name=f"{DOMAIN}_{'_'.join(self.rr_numbers) or entry.entry_id}",
            update_interval=timedelta(hours=int(scan_hours)),
        )

    async def async_load_cache(self) -> None:
        """Restore last fetched or imported bill snapshot from HA storage."""
        stored = await self._store.async_load()
        if isinstance(stored, dict) and stored:
            restored: dict[str, BwssbBillData] = {}
            for rr, payload in stored.items():
                if isinstance(payload, dict):
                    restored[rr.strip().upper()] = bill_from_dict(payload)
            if restored:
                self.async_set_updated_data(restored)

    async def async_save_data(self, bills: dict[str, BwssbBillData]) -> None:
        """Persist latest bill snapshot per RR Account ID across HA reloads/restarts."""
        serialized = {rr: bill_to_dict(bill) for rr, bill in bills.items()}
        await self._store.async_save(serialized)

    def resolve_rr(self, rr_number: str) -> str | None:
        """Match an RR Number against this coordinator's configured accounts (hyphen-insensitive)."""
        norm = rr_number.strip().upper().replace("-", "")
        for configured in self.rr_numbers:
            if configured.replace("-", "") == norm:
                return configured
        return None

    async def async_apply_bill(self, bill: BwssbBillData) -> None:
        """Apply an imported, webhook, or fetched bill and persist it immediately."""
        target_key = self.resolve_rr(bill.rr_number) or bill.rr_number
        bill.rr_number = target_key
        updated = dict(self.data or {})
        updated[target_key] = bill
        self.last_sync_error = None
        await self.async_save_data(updated)
        self.async_set_updated_data(updated)

    async def _async_update_data(self) -> dict[str, BwssbBillData]:
        if not self.rr_numbers:
            raise UpdateFailed("No BWSSB Account IDs configured")
        try:
            fetched = await self.client.async_fetch_accounts(self.rr_numbers)
            merged = dict(self.data or {})
            merged.update(fetched)
            self.last_sync_error = None
            await self.async_save_data(merged)
            return merged
        except BwssbAuthError as err:
            self.last_sync_error = str(err)
            raise ConfigEntryAuthFailed(str(err)) from err
        except BwssbApiError as err:
            self.last_sync_error = str(err)
            if self.allow_offline_setup:
                _LOGGER.warning(
                    "BWSSB poll deferred (%s); preserving cached data for %s",
                    err,
                    ", ".join(self.rr_numbers),
                )
                return dict(self.data or {})
            raise UpdateFailed(f"Error fetching BWSSB bill data: {err}") from err
