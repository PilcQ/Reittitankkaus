"""Tallennetun reitin sensorit: halvin hinta, asema, hinnan aika ja hinnallisten asemien määrä."""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime
from typing import Any

from homeassistant.components.sensor import (
    SensorDeviceClass,
    SensorEntity,
    SensorEntityDescription,
    SensorStateClass,
)
from homeassistant.const import CURRENCY_EURO, EntityCategory, UnitOfVolume
from homeassistant.core import HomeAssistant
from homeassistant.helpers.device_registry import DeviceEntryType, DeviceInfo
from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback
from homeassistant.helpers.update_coordinator import CoordinatorEntity

from .const import DOMAIN
from .coordinator import ReittitankkausConfigEntry, ReittitankkausCoordinator
from .models import StationMatch
from .routes import SavedRoute

PARALLEL_UPDATES = 0


def _cheapest(matches: list[StationMatch]) -> StationMatch | None:
    # Hinnalliset asemat ovat aina ensin.
    return matches[0] if matches and matches[0].price else None


def navigation_url(match: StationMatch) -> str:
    """Ajo-ohje asemalle."""
    return f"https://www.google.com/maps/dir/?api=1&destination={match.station.lat},{match.station.lon}"


@dataclass(frozen=True, kw_only=True)
class RouteSensorDescription(SensorEntityDescription):
    """Sensorin arvo reitin asemista."""

    value_fn: Callable[[list[StationMatch]], str | float | datetime | None]


SENSORS = (
    RouteSensorDescription(
        key="cheapest_price",
        translation_key="cheapest_price",
        native_unit_of_measurement=f"{CURRENCY_EURO}/{UnitOfVolume.LITERS}",
        state_class=SensorStateClass.MEASUREMENT,
        suggested_display_precision=3,
        value_fn=lambda matches: best.price.eur if (best := _cheapest(matches)) else None,
    ),
    RouteSensorDescription(
        key="cheapest_station",
        translation_key="cheapest_station",
        value_fn=lambda matches: best.station.name if (best := _cheapest(matches)) else None,
    ),
    RouteSensorDescription(
        key="price_reported",
        translation_key="price_reported",
        device_class=SensorDeviceClass.TIMESTAMP,
        value_fn=lambda matches: best.price.reported_at if (best := _cheapest(matches)) else None,
    ),
    RouteSensorDescription(
        key="priced_stations",
        translation_key="priced_stations",
        entity_category=EntityCategory.DIAGNOSTIC,
        state_class=SensorStateClass.MEASUREMENT,
        value_fn=lambda matches: sum(m.price is not None for m in matches),
    ),
)


async def async_setup_entry(
    hass: HomeAssistant,
    entry: ReittitankkausConfigEntry,
    async_add_entities: AddConfigEntryEntitiesCallback,
) -> None:
    """Luo sensorit jokaiselle reitille."""
    coordinator = entry.runtime_data
    for route in coordinator.routes.values():
        async_add_entities(
            (RouteSensor(coordinator, route, description) for description in SENSORS),
            config_subentry_id=route.id,
        )


class RouteSensor(CoordinatorEntity[ReittitankkausCoordinator], SensorEntity):
    """Yksi tieto reitin varrelta."""

    entity_description: RouteSensorDescription
    _attr_has_entity_name = True

    def __init__(
        self,
        coordinator: ReittitankkausCoordinator,
        route: SavedRoute,
        description: RouteSensorDescription,
    ) -> None:
        super().__init__(coordinator)
        self.entity_description = description
        self._route = route
        self._attr_unique_id = f"{route.id}_{description.key}"
        self._attr_attribution = f"Hinnat / prices: {coordinator.provider.label}"
        self._attr_device_info = DeviceInfo(
            identifiers={(DOMAIN, route.id)},
            name=route.name,
            manufacturer="Reittitankkaus",
            entry_type=DeviceEntryType.SERVICE,
        )

    @property
    def available(self) -> bool:
        """Ennen ensimmäistä onnistunutta hakua hinnoista ei tiedetä mitään."""
        return super().available and self.coordinator.has_prices

    @property
    def _matches(self) -> list[StationMatch]:
        return self.coordinator.data.get(self._route.id, [])

    @property
    def native_value(self) -> str | float | datetime | None:
        """Sensorin arvo. None, kun reitin varrella ei ole hintaa."""
        return self.entity_description.value_fn(self._matches)

    @property
    def extra_state_attributes(self) -> dict[str, Any] | None:
        """Hintasensori kertoo myös, mikä asema on kyseessä."""
        if self.entity_description.key == "priced_stations":
            return {"stations": len(self._matches)}
        if self.entity_description.key != "cheapest_price" or not (best := _cheapest(self._matches)):
            return None
        return {
            "station": best.station.name,
            "city": best.station.city,
            "fuel_type": self._route.fuel_type,
            "distance_from_route_m": best.distance_m,
            "reported_at": best.price.reported_at.isoformat(),
            "navigation_url": navigation_url(best),
            "report_url": self.coordinator.provider.report_url(best.station.id),
        }
