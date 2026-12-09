"""Config flow for post-install RR-only multi-account BWSSB Water Billing & Usage setup."""

from __future__ import annotations

import logging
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
    AUTH_MODE_PUBLIC,
    CONF_ACCOUNT_LABEL,
    CONF_ALLOW_OFFLINE_SETUP,
    CONF_AUTH_MODE,
    CONF_BRIDGE_TOKEN,
    CONF_BRIDGE_URL,
    CONF_HIGH_USAGE_THRESHOLD,
    CONF_RR_NUMBER,
    CONF_RR_NUMBERS,
    CONF_SCAN_INTERVAL,
    CONF_VERIFY_SSL,
    DEFAULT_HIGH_USAGE_THRESHOLD_KL,
    DEFAULT_SCAN_INTERVAL_HOURS,
    DOMAIN,
)

_LOGGER = logging.getLogger(__name__)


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
    """Handle post-install RR-only Add Integration setup without user account login."""

    VERSION = 1

    def __init__(self) -> None:
        self._pending_data: dict[str, Any] = {}
        self._last_error_detail: str = ""

    async def _async_validate_connection(
        self, data: dict[str, Any], rr_numbers: list[str]
    ) -> tuple[dict[str, str], str]:
        """Connect automatically by RR Number and verify bill & meter reading retrieval."""
        errors: dict[str, str] = {}
        detail = ""
        session = async_get_clientsession(self.hass)
        bridge_url = (data.get(CONF_BRIDGE_URL) or "").strip() or None
        auth_mode = AUTH_MODE_BBPS if bridge_url else AUTH_MODE_PUBLIC
        verify_ssl = bool(data.get(CONF_VERIFY_SSL, True))

        client = BwssbApiClient(
            session=session,
            auth_mode=auth_mode,
            bridge_url=bridge_url,
            bridge_token=data.get(CONF_BRIDGE_TOKEN),
            verify_ssl=verify_ssl,
        )
        try:
            await client.async_fetch_accounts(rr_numbers)
        except BwssbOtpError as err:
            _LOGGER.warning("BWSSB setup blocked by OTP/CAPTCHA verification: %s", err)
            errors["base"] = "otp_required"
            detail = str(err)
        except BwssbAuthError as err:
            _LOGGER.warning("BWSSB bridge auth failed: %s", err)
            errors["base"] = "invalid_auth"
            detail = str(err)
        except BwssbApiError as err:
            _LOGGER.warning("BWSSB setup connection failed: %s", err)
            errors["base"] = "cannot_connect"
            detail = str(err)
        return errors, detail

    def _create_bwssb_entry(self, data: dict[str, Any], valid_rrs: list[str]) -> FlowResult:
        label = (data.get(CONF_ACCOUNT_LABEL) or "").strip()
        title = label or (
            f"BWSSB {valid_rrs[0]}"
            if len(valid_rrs) == 1
            else f"BWSSB ({len(valid_rrs)} Accounts: {', '.join(valid_rrs[:2])})"
        )
        bridge_url = (data.get(CONF_BRIDGE_URL) or "").strip()
        entry_data = {
            **data,
            CONF_AUTH_MODE: AUTH_MODE_BBPS if bridge_url else AUTH_MODE_PUBLIC,
            CONF_RR_NUMBERS: valid_rrs,
            CONF_RR_NUMBER: valid_rrs[0],
        }
        return self.async_create_entry(title=title, data=entry_data)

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

                conn_errors, detail = await self._async_validate_connection(user_input, valid_rrs)
                if not conn_errors:
                    return self._create_bwssb_entry(
                        {**user_input, CONF_ALLOW_OFFLINE_SETUP: False, CONF_VERIFY_SSL: True},
                        valid_rrs,
                    )

                self._pending_data = {
                    **user_input,
                    CONF_RR_NUMBERS: valid_rrs,
                }
                self._last_error_detail = detail
                return await self.async_step_fallback()

        schema = vol.Schema(
            {
                vol.Required(
                    CONF_RR_NUMBERS,
                    default=(user_input or {}).get(CONF_RR_NUMBERS, ""),
                ): str,
                vol.Optional(
                    CONF_ACCOUNT_LABEL,
                    default=(user_input or {}).get(CONF_ACCOUNT_LABEL, ""),
                ): str,
                vol.Optional(
                    CONF_SCAN_INTERVAL,
                    default=(user_input or {}).get(CONF_SCAN_INTERVAL, DEFAULT_SCAN_INTERVAL_HOURS),
                ): vol.All(vol.Coerce(int), vol.Range(min=1, max=24)),
                vol.Optional(
                    CONF_HIGH_USAGE_THRESHOLD,
                    default=(user_input or {}).get(
                        CONF_HIGH_USAGE_THRESHOLD, DEFAULT_HIGH_USAGE_THRESHOLD_KL
                    ),
                ): vol.All(vol.Coerce(float), vol.Range(min=5.0, max=5000.0)),
            }
        )
        return self.async_show_form(step_id="user", data_schema=schema, errors=errors)

    async def async_step_fallback(self, user_input: dict[str, Any] | None = None) -> FlowResult:
        """Show exact Quick Pay diagnostic and offer SSL toggle, Relay URL, or background sync."""
        errors: dict[str, str] = {}
        valid_rrs: list[str] = self._pending_data.get(CONF_RR_NUMBERS, [])

        if user_input is not None:
            merged = {**self._pending_data, **user_input}
            if user_input.get(CONF_ALLOW_OFFLINE_SETUP, True):
                return self._create_bwssb_entry(merged, valid_rrs)

            conn_errors, detail = await self._async_validate_connection(merged, valid_rrs)
            if not conn_errors:
                return self._create_bwssb_entry(merged, valid_rrs)
            errors = conn_errors
            self._last_error_detail = detail

        schema = vol.Schema(
            {
                vol.Required(
                    CONF_ALLOW_OFFLINE_SETUP,
                    default=(user_input or {}).get(CONF_ALLOW_OFFLINE_SETUP, True),
                ): bool,
                vol.Optional(
                    CONF_VERIFY_SSL,
                    default=(user_input or {}).get(CONF_VERIFY_SSL, True),
                ): bool,
                vol.Optional(
                    CONF_BRIDGE_URL,
                    default=(user_input or {}).get(CONF_BRIDGE_URL, ""),
                ): str,
                vol.Optional(
                    CONF_BRIDGE_TOKEN,
                    default=(user_input or {}).get(CONF_BRIDGE_TOKEN, ""),
                ): str,
            }
        )
        return self.async_show_form(
            step_id="fallback",
            data_schema=schema,
            errors=errors,
            description_placeholders={
                "rr_numbers": ", ".join(valid_rrs),
                "error_detail": self._last_error_detail or "Connection timed out.",
            },
        )

    @staticmethod
    @callback
    def async_get_options_flow(config_entry: config_entries.ConfigEntry) -> config_entries.OptionsFlow:
        return BwssbOptionsFlowHandler(config_entry)


class BwssbOptionsFlowHandler(config_entries.OptionsFlow):
    """Manage Account IDs, polling cadence, SSL verification, and BBPS/relay bridge post-setup."""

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
                bridge_url = (user_input.get(CONF_BRIDGE_URL) or "").strip()
                options_payload = {
                    **user_input,
                    CONF_AUTH_MODE: AUTH_MODE_BBPS if bridge_url else AUTH_MODE_PUBLIC,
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
        current_bridge = self._entry.options.get(
            CONF_BRIDGE_URL,
            self._entry.data.get(CONF_BRIDGE_URL, ""),
        )
        current_bridge_token = self._entry.options.get(
            CONF_BRIDGE_TOKEN,
            self._entry.data.get(CONF_BRIDGE_TOKEN, ""),
        )
        current_verify_ssl = bool(
            self._entry.options.get(CONF_VERIFY_SSL, self._entry.data.get(CONF_VERIFY_SSL, True))
        )

        schema = vol.Schema(
            {
                vol.Required(CONF_RR_NUMBERS, default=current_rr_str): str,
                vol.Required(CONF_SCAN_INTERVAL, default=current_scan): vol.All(
                    vol.Coerce(int), vol.Range(min=1, max=24)
                ),
                vol.Required(CONF_HIGH_USAGE_THRESHOLD, default=current_threshold): vol.All(
                    vol.Coerce(float), vol.Range(min=5.0, max=5000.0)
                ),
                vol.Optional(CONF_VERIFY_SSL, default=current_verify_ssl): bool,
                vol.Optional(CONF_BRIDGE_URL, default=current_bridge or ""): str,
                vol.Optional(CONF_BRIDGE_TOKEN, default=current_bridge_token or ""): str,
            }
        )
        return self.async_show_form(step_id="init", data_schema=schema, errors=errors)
