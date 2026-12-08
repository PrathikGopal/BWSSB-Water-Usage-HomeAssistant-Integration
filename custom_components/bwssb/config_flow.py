"""Config flow for post-install multi-account BWSSB Water Billing & Usage setup."""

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
    return bool(re.match(r"^[A-Z0-9-]{5,14}$", normalized) and re.search(r"\d{4,}", normalized))


def _parse_rr_numbers(raw: str) -> tuple[list[str], list[str]]:
    """Split comma/whitespace/semicolon separated Account IDs and validate each RR Number."""
    tokens = [part.strip().upper() for part in re.split(r"[\s,;]+", raw) if part.strip()]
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
