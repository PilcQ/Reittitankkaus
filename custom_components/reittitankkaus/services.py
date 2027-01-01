"""Toiminnot: search (uusi matka) ja get_stations (tallennettu reitti)."""

from __future__ import annotations

from typing import Any

from homeassistant.const import ATTR_DEVICE_ID
from homeassistant.core import HomeAssistant, ServiceCall, ServiceResponse, SupportsResponse, callback
from homeassistant.exceptions import ServiceValidationError
from homeassistant.helpers import config_validation as cv, device_registry as dr
import voluptuous as vol

from .const import (
    CONF_DESTINATION,
    CONF_FUEL_TYPE,
    CONF_MAX_DETOUR_KM,
    CONF_ORIGIN,
    DEFAULT_DETOUR_KM,
    DEFAULT_FUEL_TYPE,
    DOMAIN,
    FUEL_TYPES,
    MAX_DETOUR_KM,
    MIN_DETOUR_KM,
)
from .coordinator import async_get_coordinator
from .models import ReittitankkausError, StationMatch
from .places import async_resolve_place, raise_translated
from .sensor import navigation_url

SERVICE_SEARCH = "search"
SERVICE_GET_STATIONS = "get_stations"

_FUEL = vol.In(FUEL_TYPES)
_DETOUR = vol.All(vol.Coerce(float), vol.Range(min=MIN_DETOUR_KM, max=MAX_DETOUR_KM))

SEARCH_SCHEMA = vol.Schema(
    {
        vol.Required(CONF_ORIGIN): cv.string,
        vol.Required(CONF_DESTINATION): cv.string,
        vol.Optional(CONF_FUEL_TYPE, default=DEFAULT_FUEL_TYPE): _FUEL,
        vol.Optional(CONF_MAX_DETOUR_KM, default=DEFAULT_DETOUR_KM): _DETOUR,
    }
)
GET_STATIONS_SCHEMA = vol.Schema(
    {
        vol.Required(ATTR_DEVICE_ID): cv.string,
        vol.Optional(CONF_FUEL_TYPE): _FUEL,
        vol.Optional(CONF_MAX_DETOUR_KM): _DETOUR,
    }
)


def _stations(matches: list[StationMatch]) -> list[dict[str, Any]]:
    return [
        {
            "name": m.station.name,
            "city": m.station.city,
            "price_eur": m.price.eur if m.price else None,
            "reported_at": m.price.reported_at.isoformat() if m.price else None,
            "distance_from_route_m": m.distance_m,
            "route_fraction": round(m.fraction, 3),
            "navigation_url": navigation_url(m),
        }
        for m in matches
    ]


async def _async_search(call: ServiceCall) -> ServiceResponse:
    coordinator = await async_get_coordinator(call.hass)
    coordinator.require_prices()
    ends = []
    text = ""
    try:
        for key in (CONF_ORIGIN, CONF_DESTINATION):
            text = call.data[key]
            ends.append(await async_resolve_place(call.hass, coordinator.client, text))
        route = await coordinator.client.async_route(ends[0].position, ends[1].position)
    except ReittitankkausError as err:
        raise_translated(err, text)
    matches = await coordinator.async_find_stations(
        route.line, call.data[CONF_FUEL_TYPE], call.data[CONF_MAX_DETOUR_KM]
    )
    return {
        "origin": ends[0].label,
        "destination": ends[1].label,
        "distance_m": route.distance_m,
        "duration_s": route.duration_s,
        "stations": _stations(matches),
    }


async def _async_get_stations(call: ServiceCall) -> ServiceResponse:
    coordinator = await async_get_coordinator(call.hass)
    device = dr.async_get(call.hass).async_get(call.data[ATTR_DEVICE_ID])
    ids = {value for domain, value in device.identifiers if domain == DOMAIN} if device else set()
    route = next((r for r in coordinator.routes.values() if r.id in ids), None)
    if route is None:
        raise ServiceValidationError(translation_domain=DOMAIN, translation_key="unknown_route")
    matches = await coordinator.async_find_stations(
        route.line,
        call.data.get(CONF_FUEL_TYPE, route.fuel_type),
        call.data.get(CONF_MAX_DETOUR_KM, route.max_detour_km),
    )
    return {"route": route.name, "stations": _stations(matches)}


@callback
def async_register_services(hass: HomeAssistant) -> None:
    """Rekisteröi toiminnot kerran."""
    hass.services.async_register(DOMAIN, SERVICE_SEARCH, _async_search, SEARCH_SCHEMA, SupportsResponse.ONLY)
    hass.services.async_register(
        DOMAIN, SERVICE_GET_STATIONS, _async_get_stations, GET_STATIONS_SCHEMA, SupportsResponse.ONLY
    )
