"""Binary sensor platform for BWSSB bill overdue and high-usage alerts per Account ID."""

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
    _attr_translation_key = "bill_overdue"
    _attr_name = "Bill Overdue"
    _attr_device_class = BinarySensorDeviceClass.PROBLEM
    _attr_icon = "mdi:calendar-check-outline"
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
    _attr_translation_key = "high_usage_alert"
    _attr_name = "High Usage Alert"
    _attr_device_class = BinarySensorDeviceClass.PROBLEM
    _attr_icon = "mdi:water-check-outline"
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
