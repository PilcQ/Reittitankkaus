"""Tallennetut reitit. Jokainen reitti on integraation alimerkintä (config subentry)."""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
from types import MappingProxyType
from typing import Any

from homeassistant.config_entries import ConfigEntry, ConfigSubentry
from homeassistant.core import HomeAssistant, callback

from .const import (
    CONF_DEFAULT_ROUTE,
    CONF_DESTINATION_NAME,
    CONF_DISTANCE_M,
    CONF_DURATION_S,
    CONF_FUEL_TYPE,
    CONF_LINE,
    CONF_MAX_DETOUR_KM,
    CONF_ORIGIN_NAME,
    SUBENTRY_ROUTE,
)
from .geo import decode, encode
from .models import Position, RouteLine


@dataclass(frozen=True, slots=True)
class SavedRoute:
    """Tallennettu reitti ja sen purettu tieviiva."""

    id: str
    name: str
    origin_name: str | None
    destination_name: str | None
    line: list[Position]
    distance_m: int
    duration_s: int
    fuel_type: str
    max_detour_km: float

    @classmethod
    def from_subentry(cls, subentry: ConfigSubentry) -> SavedRoute:
        """Lue reitti alimerkinnästä."""
        data = subentry.data
        return cls(
            id=subentry.subentry_id,
            name=subentry.title,
            origin_name=data[CONF_ORIGIN_NAME],
            destination_name=data[CONF_DESTINATION_NAME],
            line=decode(data[CONF_LINE]),
            distance_m=data[CONF_DISTANCE_M],
            duration_s=data[CONF_DURATION_S],
            fuel_type=data[CONF_FUEL_TYPE],
            max_detour_km=data[CONF_MAX_DETOUR_KM],
        )

    def as_dict(self, default_id: str | None) -> dict[str, Any]:
        """Sama muoto kuin kortin SavedRoute."""
        return {
            "id": self.id,
            "name": self.name,
            "origin_name": self.origin_name,
            "destination_name": self.destination_name,
            "distance_m": self.distance_m,
            "duration_s": self.duration_s,
            "fuel_type": self.fuel_type,
            "max_detour_km": self.max_detour_km,
            "is_default": self.id == default_id,
        }


def route_data(
    route: RouteLine,
    *,
    origin_name: str | None,
    destination_name: str | None,
    fuel_type: str,
    max_detour_km: float,
) -> dict[str, Any]:
    """Alimerkintään tallennettavat tiedot."""
    return {
        CONF_ORIGIN_NAME: origin_name,
        CONF_DESTINATION_NAME: destination_name,
        CONF_LINE: encode(route.line),
        CONF_DISTANCE_M: route.distance_m,
        CONF_DURATION_S: route.duration_s,
        CONF_FUEL_TYPE: fuel_type,
        CONF_MAX_DETOUR_KM: max_detour_km,
    }


def load_routes(entry: ConfigEntry) -> dict[str, SavedRoute]:
    """Kaikki reitit lisäysjärjestyksessä."""
    return {
        subentry_id: SavedRoute.from_subentry(subentry)
        for subentry_id, subentry in entry.subentries.items()
        if subentry.subentry_type == SUBENTRY_ROUTE
    }


def default_route_id(entry: ConfigEntry, routes: Mapping[str, SavedRoute]) -> str | None:
    """Oletusreitti. Ensimmäinen reitti, kunnes käyttäjä valitsee toisin."""
    if CONF_DEFAULT_ROUTE not in entry.options:
        return next(iter(routes), None)
    route_id = entry.options[CONF_DEFAULT_ROUTE]
    return route_id if route_id in routes else None


@callback
def async_set_default_route(hass: HomeAssistant, entry: ConfigEntry, route_id: str | None) -> None:
    """Vaihda oletusreitti. None = ei oletusreittiä."""
    hass.config_entries.async_update_entry(entry, options={**entry.options, CONF_DEFAULT_ROUTE: route_id})


@callback
def async_add_route(hass: HomeAssistant, entry: ConfigEntry, name: str, data: dict[str, Any]) -> str:
    """Tallenna uusi reitti ja palauta sen tunnus."""
    subentry = ConfigSubentry(
        data=MappingProxyType(data), subentry_type=SUBENTRY_ROUTE, title=name, unique_id=None
    )
    hass.config_entries.async_add_subentry(entry, subentry)
    return subentry.subentry_id
