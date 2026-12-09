"""Sensor platform exposing BWSSB water bill & meter reading entities per Account ID."""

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
from homeassistant.const import EntityCategory, UnitOfVolume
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
        translation_key="current_bill",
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
        translation_key="water_consumption",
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
        translation_key="meter_reading",
        name="Meter Reading",
        device_class=SensorDeviceClass.WATER,
        native_unit_of_measurement=UnitOfVolume.CUBIC_METERS,
        state_class=SensorStateClass.TOTAL_INCREASING,
        icon="mdi:counter",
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
        translation_key="due_date",
        name="Due Date",
        device_class=SensorDeviceClass.DATE,
        icon="mdi:calendar-clock",
        value_fn=lambda d: d.due_date,
        attr_fn=lambda d: {"bill_date": d.bill_date.isoformat() if d.bill_date else None},
    ),
    BwssbSensorDescription(
        key="water_charges",
        translation_key="water_charges",
        name="Water Charges",
        device_class=SensorDeviceClass.MONETARY,
        native_unit_of_measurement="INR",
        icon="mdi:water-pump",
        value_fn=lambda d: d.water_charges,
    ),
    BwssbSensorDescription(
        key="sanitary_charges",
        translation_key="sanitary_charges",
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
        translation_key="arrears",
        name="Arrears",
        device_class=SensorDeviceClass.MONETARY,
        native_unit_of_measurement="INR",
        icon="mdi:alert-circle-outline",
        value_fn=lambda d: d.arrears,
    ),
    BwssbSensorDescription(
        key="last_payment",
        translation_key="last_payment",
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
    entities: list[SensorEntity] = [
        BwssbSensorEntity(coordinator, rr_number, desc)
        for rr_number in coordinator.rr_numbers
        for desc in SENSORS
    ]
    for rr_number in coordinator.rr_numbers:
        entities.append(BwssbSyncStatusSensor(coordinator, rr_number))
    async_add_entities(entities)


class BwssbSyncStatusSensor(CoordinatorEntity[BwssbDataUpdateCoordinator], SensorEntity):
    """Diagnostic sensor showing exact BWSSB Quick Pay / Relay / Import status for an Account ID."""

    _attr_has_entity_name = True
    _attr_translation_key = "sync_status"
    _attr_name = "Sync Status"
    _attr_entity_category = EntityCategory.DIAGNOSTIC
    _attr_icon = "mdi:cloud-sync-outline"
    _attr_attribution = ATTRIBUTION

    def __init__(self, coordinator: BwssbDataUpdateCoordinator, rr_number: str) -> None:
        super().__init__(coordinator)
        self._rr_number = rr_number
        self._attr_unique_id = f"{rr_number}_sync_status"
        self._attr_device_info = DeviceInfo(
            identifiers={(DOMAIN, rr_number)},
            name=f"BWSSB {rr_number}",
            manufacturer="BWSSB Bengaluru",
            model="Municipal Water Meter",
            entry_type=DeviceEntryType.SERVICE,
        )

    @property
    def native_value(self) -> str:
        err = self.coordinator.last_sync_error
        bill = self.coordinator.data.get(self._rr_number) if self.coordinator.data else None
        if err:
            if "otp" in err.lower() or "captcha" in err.lower():
                return "OTP / CAPTCHA required by Quick Pay"
            return err[:250]
        if bill:
            return f"Synced ({bill.raw_source})"
        return "Awaiting first sync"

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        bill = self.coordinator.data.get(self._rr_number) if self.coordinator.data else None
        webhook_path = f"/api/webhook/{self.coordinator.webhook_id}"
        return {
            "rr_number": self._rr_number,
            "last_sync_error": self.coordinator.last_sync_error,
            "data_source": bill.raw_source if bill else None,
            "webhook_id": self.coordinator.webhook_id,
            "webhook_path": webhook_path,
            "hint": (
                "No-login sync methods: (1) POST SMS/email/JSON to webhook_path, "
                "(2) call service bwssb.import_bill with raw_text or fields, or "
                "(3) configure an NPCI BBPS (BWSSB0000KAR01) / JSON Relay URL in Integration Options."
            ),
        }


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
        bill = self.coordinator.data.get(self._rr_number) if self.coordinator.data else None
        if not bill:
            if self.entity_description.key == "current_bill" and self.coordinator.last_sync_error:
                return {
                    "rr_number": self._rr_number,
                    "sync_status": "pending",
                    "last_sync_error": self.coordinator.last_sync_error,
                }
            return None
        if not self.entity_description.attr_fn:
            return None
        attrs = dict(self.entity_description.attr_fn(bill))
        if self.entity_description.key == "current_bill" and self.coordinator.last_sync_error:
            attrs["last_sync_error"] = self.coordinator.last_sync_error
        return attrs
