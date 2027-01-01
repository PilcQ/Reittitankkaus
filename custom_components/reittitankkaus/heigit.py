"""HeiGIT: reititys (OpenRouteService) ja paikkahaku (Photon) käyttäjän omalla avaimella.

Virheteksteissä ei ole avainta eikä paikkoja, joten ne voi kirjoittaa lokiin.
"""

from __future__ import annotations

import asyncio
from collections.abc import Callable
import json
from typing import Any

import aiohttp
from homeassistant.core import HomeAssistant
from homeassistant.helpers.aiohttp_client import async_get_clientsession

from .geo import simplify
from .models import (
    InvalidApiKeyError,
    Place,
    Position,
    QuotaError,
    RouteLine,
    RouteNotFoundError,
    UpstreamError,
)

ROUTE_URL = "https://api.heigit.org/openrouteservice/v2/directions/driving-car/geojson"
PLACES_URL = "https://api.heigit.org/photon/v1/api"

_PLACE_LIMIT = 6
# Reittiä ei ole, tai pisteen lähellä ei ole tietä.
_NO_ROUTE = {2009, 2010}


def _load(body: bytes) -> dict[str, Any]:
    try:
        value = json.loads(body)
    except ValueError:
        return {}
    return value if isinstance(value, dict) else {}


def parse_route(body: bytes) -> RouteLine:
    """Muunna reittivastaus harvennetuksi viivaksi. Aja executorissa."""
    try:
        feature = _load(body)["features"][0]
        line: list[Position] = [(float(c[0]), float(c[1])) for c in feature["geometry"]["coordinates"]]
        summary = feature["properties"].get("summary") or {}
        distance, duration = summary.get("distance", 0), summary.get("duration", 0)
    except (KeyError, IndexError, TypeError, ValueError, AttributeError) as err:
        raise UpstreamError("OpenRouteService: response is not the expected GeoJSON") from err
    if len(line) < 2:
        raise RouteNotFoundError("No route")
    return RouteLine(simplify(line), round(distance), round(duration))


def parse_places(body: bytes) -> list[Place]:
    """Muunna hakuvastaus paikoiksi. Aja executorissa."""
    features = _load(body).get("features")
    if not isinstance(features, list):
        raise UpstreamError("Photon: response is not the expected GeoJSON")
    # Sama tie tai paikka voi olla OpenStreetMapissa monena osana.
    places: dict[str, Place] = {}
    for feature in features:
        try:
            lon, lat = (float(c) for c in feature["geometry"]["coordinates"][:2])
        except (KeyError, TypeError, ValueError):
            continue
        p = feature.get("properties") or {}
        address = " ".join(x for x in (p.get("street"), p.get("housenumber")) if x)
        name = p.get("name") or address
        if not name:
            continue
        town = p.get("city") or p.get("county") or p.get("state")
        parts = dict.fromkeys((address if p.get("name") else None, p.get("district"), town))
        detail = ", ".join(x for x in parts if x and x != name)
        place = Place(name, (lon, lat), detail or None)
        places.setdefault(place.label, place)
    return list(places.values())


class HeigitClient:
    """Kutsut, jotka kuluttavat käyttäjän avaimen hakurajaa."""

    def __init__(
        self,
        hass: HomeAssistant,
        api_key: str,
        on_invalid_key: Callable[[], None] | None = None,
    ) -> None:
        self._hass = hass
        self._on_invalid_key = on_invalid_key
        self._headers = {"Authorization": api_key}

    async def _request(self, service: str, method: str, url: str, **kwargs: Any) -> bytes:
        try:
            async with (
                asyncio.timeout(20),
                async_get_clientsession(self._hass).request(
                    method, url, headers=self._headers, **kwargs
                ) as response,
            ):
                body = await response.read()
        except (aiohttp.ClientError, TimeoutError) as err:
            raise UpstreamError(f"{service}: {type(err).__name__}") from err
        if response.status == 200:
            return body
        # Hakurajan ylitys voi tulla myös koodilla 403, joten se erotetaan väärästä avaimesta.
        if response.status == 429 or (response.status == 403 and b"quota" in body.lower()):
            raise QuotaError(f"{service}: quota exceeded")
        if response.status in (401, 403):
            if self._on_invalid_key:
                self._on_invalid_key()
            raise InvalidApiKeyError(f"{service}: API key was not accepted")
        error = (await self._hass.async_add_executor_job(_load, body)).get("error")
        if isinstance(error, dict) and error.get("code") in _NO_ROUTE:
            raise RouteNotFoundError("No route")
        raise UpstreamError(f"{service}: HTTP {response.status}")

    async def async_route(self, origin: Position, destination: Position) -> RouteLine:
        """Hae tieviiva yhdellä reitityskutsulla."""
        body = await self._request(
            "OpenRouteService",
            "POST",
            ROUTE_URL,
            json={"coordinates": [list(origin), list(destination)], "instructions": False},
        )
        return await self._hass.async_add_executor_job(parse_route, body)

    async def async_search_places(self, query: str) -> list[Place]:
        """Hae paikkoja Suomesta."""
        body = await self._request(
            "Photon",
            "GET",
            PLACES_URL,
            params={"q": query, "countrycode": "FI", "limit": str(_PLACE_LIMIT), "lang": "default"},
        )
        return await self._hass.async_add_executor_job(parse_places, body)
