"""Litrahinta.net: käyttäjien ilmoittamat hinnat avoimesta rajapinnasta ilman avainta.

Lähde pitää mainita: "Litrahinta.net". Asematiedot © OpenStreetMapin tekijät (ODbL).
https://litrahinta.net/tietoa
"""

from __future__ import annotations

import asyncio
from contextlib import suppress
from datetime import UTC, datetime
import json
from typing import Any
from urllib.parse import quote

import aiohttp
from homeassistant.core import HomeAssistant
from homeassistant.helpers.aiohttp_client import async_get_clientsession

from .models import Price, Station, UpstreamError

BASE_URL = "https://litrahinta.net"
FEED_URL = f"{BASE_URL}/api/kartta.json"

_COLUMNS = {"95E10": ("p95", "t95"), "98E5": ("p98", "t98"), "Diesel": ("pdiesel", "tdiesel")}
_EXPECTED = {"id", "name", "city", "lat", "lon"}.union(*_COLUMNS.values())


def _is_number(value: Any) -> bool:
    return isinstance(value, int | float) and not isinstance(value, bool)


def parse_feed(body: str | bytes) -> list[Station]:
    """Muunna vastaus asemiksi. Aja executorissa."""
    try:
        feed = json.loads(body)
        fields, rows = feed["fields"], feed["stations"]
        valid = isinstance(rows, list) and bool(rows) and set(fields) >= _EXPECTED
    except (ValueError, KeyError, TypeError) as err:
        raise UpstreamError("Litrahinta: response is not the expected JSON") from err
    if not valid:
        raise UpstreamError("Litrahinta: response format has changed")

    stations: list[Station] = []
    for row in rows:
        if not isinstance(row, list):
            continue
        values = dict(zip(fields, row, strict=False))
        lat, lon = values.get("lat"), values.get("lon")
        if not _is_number(lat) or not _is_number(lon):
            continue
        prices = {}
        for fuel_type, (price_key, time_key) in _COLUMNS.items():
            price, time = values.get(price_key), values.get(time_key)
            # Hinta on tuhannesosaeuroina ja aika Unix-sekunteina.
            if _is_number(price) and price > 0 and _is_number(time):
                # Yksi mahdoton aika ei saa hylätä kaikkien asemien hintoja.
                with suppress(ValueError, OverflowError, OSError):
                    prices[fuel_type] = Price(price / 1000, datetime.fromtimestamp(time, UTC))
        name, city = values.get("name"), values.get("city")
        stations.append(
            Station(
                id=str(values.get("id")),
                name=name if isinstance(name, str) and name else "Huoltoasema",
                city=city if isinstance(city, str) and city else None,
                lat=lat,
                lon=lon,
                prices=prices,
            )
        )
    return stations


class LitrahintaPriceProvider:
    """PriceProvider Litrahinta.net-palvelulle."""

    label = "Litrahinta.net"

    def __init__(self, hass: HomeAssistant) -> None:
        self._hass = hass

    async def async_fetch(self) -> str:
        """Hae kaikki asemat yhdellä kutsulla."""
        try:
            async with (
                asyncio.timeout(30),
                async_get_clientsession(self._hass).get(FEED_URL) as response,
            ):
                if response.status != 200:
                    raise UpstreamError(f"Litrahinta: HTTP {response.status}")
                body = await response.read()
        except (aiohttp.ClientError, TimeoutError) as err:
            raise UpstreamError(f"Litrahinta: {type(err).__name__}") from err
        try:
            return await self._hass.async_add_executor_job(body.decode)
        except UnicodeDecodeError as err:
            raise UpstreamError("Litrahinta: response is not UTF-8") from err

    def parse(self, body: str) -> list[Station]:
        """Muunna vastaus asemiksi. Aja executorissa."""
        return parse_feed(body)

    def report_url(self, station_id: str) -> str:
        """Aseman sivu, jolla on lomake hinnan ilmoittamiseen."""
        return f"{BASE_URL}/asema/{quote(station_id, safe='')}"
