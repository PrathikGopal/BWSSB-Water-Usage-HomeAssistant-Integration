"""The BWSSB Water Billing & Usage integration."""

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
