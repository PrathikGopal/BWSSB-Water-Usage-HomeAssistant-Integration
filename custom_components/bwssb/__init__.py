"""The BWSSB Water Billing & Usage integration."""

from __future__ import annotations

from datetime import date
import json
import logging
from typing import Any

from aiohttp import web

from homeassistant.config_entries import ConfigEntry
from homeassistant.const import Platform
from homeassistant.core import HomeAssistant, ServiceCall

from .api import (
    BwssbApiError,
    BwssbBillData,
    parse_bbps_payload,
    parse_bwssb_text,
)
from .const import CONF_RR_NUMBER, DOMAIN
from .coordinator import BwssbDataUpdateCoordinator

_LOGGER = logging.getLogger(__name__)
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
            if not target_rr or coord.resolve_rr(target_rr) is not None:
                await coord.async_request_refresh()

    async def handle_import_bill(call: ServiceCall) -> None:
        target_rr = str(call.data.get(CONF_RR_NUMBER, "")).strip().upper()
        raw_text = str(call.data.get("raw_text") or "").strip()

        if raw_text:
            bill = parse_bwssb_text(raw_text, rr_fallback=target_rr or None, source="service_import")
            target_rr = bill.rr_number
        else:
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
            if coord.resolve_rr(target_rr) is not None:
                await coord.async_apply_bill(bill)

    async def handle_webhook(hass: HomeAssistant, webhook_id: str, request: web.Request) -> web.Response:
        raw_body = await request.text()
        fallback_rr = coordinator.rr_numbers[0] if coordinator.rr_numbers else None
        content_type = (request.content_type or "").lower()
        try:
            if "json" in content_type or raw_body.lstrip().startswith("{"):
                payload = json.loads(raw_body)
                if not isinstance(payload, dict):
                    return web.json_response({"ok": False, "error": "JSON body must be an object"}, status=400)
                text_val = payload.get("raw_text") or payload.get("message") or payload.get("sms") or payload.get("text")
                rr_hint = str(payload.get("rr_number") or payload.get("rrNumber") or fallback_rr or "").strip().upper() or None
                if text_val:
                    bill = parse_bwssb_text(str(text_val), rr_fallback=rr_hint, source="webhook")
                else:
                    bill = parse_bbps_payload(payload, rr_hint or "", source="webhook")
            else:
                bill = parse_bwssb_text(raw_body, rr_fallback=fallback_rr, source="webhook")
        except (ValueError, BwssbApiError) as err:
            return web.json_response({"ok": False, "error": str(err)}, status=400)

        await coordinator.async_apply_bill(bill)
        return web.json_response(
            {
                "ok": True,
                "rr_number": bill.rr_number,
                "total_bill_amount": bill.total_bill_amount,
                "current_reading_m3": bill.current_reading_m3,
            }
        )

    try:
        from homeassistant.components import webhook

        webhook.async_register(
            hass,
            DOMAIN,
            f"BWSSB {entry.title}",
            coordinator.webhook_id,
            handle_webhook,
        )
    except Exception as err:
        _LOGGER.debug("BWSSB webhook registration skipped: %s", err)

    if not hass.services.has_service(DOMAIN, "refresh_bill"):
        hass.services.async_register(DOMAIN, "refresh_bill", handle_refresh_bill)
    if not hass.services.has_service(DOMAIN, "import_bill"):
        hass.services.async_register(DOMAIN, "import_bill", handle_import_bill)

    entry.async_on_unload(entry.add_update_listener(_async_reload_entry))
    return True


async def _async_reload_entry(hass: HomeAssistant, entry: ConfigEntry) -> None:
    await hass.config_entries.async_reload(entry.entry_id)


async def async_unload_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Unload a config entry and clean up webhook/services when removed."""
    domain_entries = hass.data.get(DOMAIN, {})
    coord = domain_entries.get(entry.entry_id)
    if coord is not None:
        try:
            from homeassistant.components import webhook

            webhook.async_unregister(hass, coord.webhook_id)
        except Exception:
            pass

    unload_ok = await hass.config_entries.async_unload_platforms(entry, PLATFORMS)
    if unload_ok:
        domain_entries.pop(entry.entry_id, None)
        if not domain_entries:
            hass.services.async_remove(DOMAIN, "refresh_bill")
            hass.services.async_remove(DOMAIN, "import_bill")
    return unload_ok
