"""The BWSSB Water Billing & Usage integration."""

from __future__ import annotations

from datetime import date

from homeassistant.config_entries import ConfigEntry
from homeassistant.const import Platform
from homeassistant.core import HomeAssistant, ServiceCall

from .api import BwssbBillData
from .const import CONF_RR_NUMBER, DOMAIN
from .coordinator import BwssbDataUpdateCoordinator

PLATFORMS: list[Platform] = [Platform.SENSOR, Platform.BINARY_SENSOR]


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Set up BWSSB Water Billing & Meter sensors from a config entry."""
    coordinator = BwssbDataUpdateCoordinator(hass, entry)
    await coordinator.async_load_cache()
    if coordinator.allow_offline_setup:
        await coordinator.async_refresh()
    else:
        await coordinator.async_config_entry_first_refresh()

    hass.data.setdefault(DOMAIN, {})[entry.entry_id] = coordinator
    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)

    async def handle_refresh_bill(call: ServiceCall) -> None:
        target_rr = str(call.data.get(CONF_RR_NUMBER, "")).strip().upper()
        for coord in hass.data.get(DOMAIN, {}).values():
            if not target_rr or target_rr in coord.rr_numbers:
                await coord.async_request_refresh()

    async def handle_import_bill(call: ServiceCall) -> None:
        target_rr = str(call.data.get(CONF_RR_NUMBER, "")).strip().upper()
        if not target_rr:
            return
        prev_m3 = float(call.data.get("previous_reading_m3", 0.0))
        curr_m3 = float(call.data.get("current_reading_m3", 0.0))
        cons_l = float(call.data.get("consumption_litres", max(0.0, (curr_m3 - prev_m3) * 1000.0)))
        cons_kl = round(cons_l / 1000.0, 3)

        def parse_iso(val: str | None) -> date | None:
            if not val:
                return None
            try:
                return date.fromisoformat(str(val).strip())
            except ValueError:
                return None

        bill = BwssbBillData(
            rr_number=target_rr,
            consumer_name=str(call.data.get("consumer_name") or f"BWSSB {target_rr}"),
            consumer_number=call.data.get("consumer_number"),
            sub_division=call.data.get("sub_division"),
            bill_number=str(call.data.get("bill_number") or f"BW-{target_rr}"),
            bill_date=parse_iso(call.data.get("bill_date")),
            due_date=parse_iso(call.data.get("due_date")),
            previous_reading_m3=prev_m3,
            current_reading_m3=curr_m3,
            consumption_kl=cons_kl,
            consumption_litres=cons_l,
            water_charges=float(call.data.get("water_charges", 0.0)),
            sanitary_charges=float(call.data.get("sanitary_charges", 0.0)),
            borewell_charges=float(call.data.get("borewell_charges", 0.0)),
            meter_charges=float(call.data.get("meter_charges", 50.0)),
            arrears=float(call.data.get("arrears", 0.0)),
            total_bill_amount=float(call.data.get("total_bill_amount", 0.0)),
            amount_after_due_date=call.data.get("amount_after_due_date"),
            last_payment_amount=float(call.data.get("last_payment_amount", 0.0)),
            last_payment_date=parse_iso(call.data.get("last_payment_date")),
            device_number=call.data.get("device_number"),
            status=str(call.data.get("status") or "Due"),
            tariff_category=str(call.data.get("tariff_category") or "Domestic"),
            raw_source="service_import",
        )
        for coord in hass.data.get(DOMAIN, {}).values():
            if target_rr in coord.rr_numbers:
                updated = dict(coord.data or {})
                updated[target_rr] = bill
                coord.last_sync_error = None
                await coord.async_save_data(updated)
                coord.async_set_updated_data(updated)

    if not hass.services.has_service(DOMAIN, "refresh_bill"):
        hass.services.async_register(DOMAIN, "refresh_bill", handle_refresh_bill)
    if not hass.services.has_service(DOMAIN, "import_bill"):
        hass.services.async_register(DOMAIN, "import_bill", handle_import_bill)

    entry.async_on_unload(entry.add_update_listener(_async_reload_entry))
    return True


async def _async_reload_entry(hass: HomeAssistant, entry: ConfigEntry) -> None:
    await hass.config_entries.async_reload(entry.entry_id)


async def async_unload_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Unload a config entry and clean up services when the last entry is removed."""
    unload_ok = await hass.config_entries.async_unload_platforms(entry, PLATFORMS)
    if unload_ok:
        domain_entries = hass.data.get(DOMAIN, {})
        domain_entries.pop(entry.entry_id, None)
        if not domain_entries:
            hass.services.async_remove(DOMAIN, "refresh_bill")
            hass.services.async_remove(DOMAIN, "import_bill")
    return unload_ok
