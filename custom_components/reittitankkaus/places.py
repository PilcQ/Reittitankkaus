"""Paikan tulkinta ja virheiden kääntäminen."""

from __future__ import annotations

from typing import NoReturn

from homeassistant.const import ATTR_LATITUDE, ATTR_LONGITUDE
from homeassistant.core import HomeAssistant, State
from homeassistant.exceptions import HomeAssistantError, ServiceValidationError

from .const import DOMAIN
from .heigit import HeigitClient
from .models import (
    Place,
    PlaceNotFoundError,
    ReittitankkausError,
    RouteNotFoundError,
)

PLACE_DOMAINS = ("zone", "person", "device_tracker")


def place_from_state(state: State | None) -> Place | None:
    """Alueen, henkilön tai laitteen sijainti."""
    if state is None or state.domain not in PLACE_DOMAINS:
        return None
    lat, lon = state.attributes.get(ATTR_LATITUDE), state.attributes.get(ATTR_LONGITUDE)
    if lat is None or lon is None:
        return None
    return Place(state.name, (float(lon), float(lat)))


async def async_resolve_place(hass: HomeAssistant, client: HeigitClient, text: str) -> Place:
    """Tulkitse entiteetti tai hae paikka nimellä."""
    text = text.strip()
    if text.split(".")[0] in PLACE_DOMAINS and (state := hass.states.get(text)):
        if place := place_from_state(state):
            return place
        raise PlaceNotFoundError("Entity has no location")
    places = await client.async_search_places(text)
    if not places:
        raise PlaceNotFoundError("Place not found")
    return places[0]


def raise_translated(err: ReittitankkausError, place: str = "") -> NoReturn:
    """Muuta virhe Home Assistantin kääntämäksi virheeksi."""
    user_error = isinstance(err, RouteNotFoundError | PlaceNotFoundError)
    raise (ServiceValidationError if user_error else HomeAssistantError)(
        translation_domain=DOMAIN,
        translation_key=err.code,
        translation_placeholders={"place": place} if err.code == "place_not_found" else None,
    ) from err
