"""Yhteiset testitiedot. Asemat, hinnat ja reitit ovat keksittyjä."""

from __future__ import annotations

import asyncio
from collections.abc import Callable
from datetime import UTC, datetime
import functools
import importlib
from pathlib import Path
import re
from types import MappingProxyType

from homeassistant.config_entries import ConfigSubentry
from homeassistant.const import CONF_API_KEY
from homeassistant.core import HomeAssistant
import pytest
from pytest_homeassistant_custom_component.common import MockConfigEntry
from pytest_homeassistant_custom_component.test_util.aiohttp import AiohttpClientMocker

from custom_components.reittitankkaus.const import DOMAIN
from custom_components.reittitankkaus.heigit import PLACES_URL, ROUTE_URL
from custom_components.reittitankkaus.litrahinta import FEED_URL
from custom_components.reittitankkaus.models import RouteLine
from custom_components.reittitankkaus.routes import route_data

FEED = (Path(__file__).parent / "fixtures/kartta.json").read_bytes()
NOW = datetime(2026, 12, 23, 9, 0, tzinfo=UTC)
PLACES = re.compile(re.escape(PLACES_URL) + ".*")

# Hidas käsittely, joka ei saa ajaa Home Assistantin tapahtumasilmukassa.
PARSERS = [
    "custom_components.reittitankkaus.litrahinta.parse_feed",
    "custom_components.reittitankkaus.heigit._load",
    "custom_components.reittitankkaus.heigit.parse_route",
    "custom_components.reittitankkaus.heigit.parse_places",
    "custom_components.reittitankkaus.coordinator.find_stations",
    "custom_components.reittitankkaus.load_routes",
]


def _only_outside_event_loop(func: Callable, name: str) -> Callable:
    @functools.wraps(func)
    def wrapper(*args, **kwargs):
        try:
            asyncio.get_running_loop()
        except RuntimeError:
            return func(*args, **kwargs)
        raise AssertionError(f"{name} ran in the event loop; use an executor job")

    return wrapper


@pytest.fixture(autouse=True)
def no_parsing_in_event_loop(monkeypatch: pytest.MonkeyPatch) -> None:
    """Kaada testi, jos hidas käsittely tukkii tapahtumasilmukan."""
    for name in PARSERS:
        module, _, attribute = name.rpartition(".")
        owner = importlib.import_module(module)
        monkeypatch.setattr(owner, attribute, _only_outside_event_loop(getattr(owner, attribute), name))


@pytest.fixture(autouse=True)
def auto_enable_custom_integrations(enable_custom_integrations: None) -> None:
    """Lataa integraatio testeissä."""


@pytest.fixture(autouse=True)
def at_time(freezer):
    """Hintojen ikä riippuu kellosta."""
    freezer.move_to(NOW)
    return freezer


def ors_response(*points: list[float]) -> dict:
    """OpenRouteServicen GeoJSON-vastaus."""
    return {
        "features": [
            {
                "geometry": {"coordinates": list(points)},
                "properties": {"summary": {"distance": 61234.4, "duration": 2700.2}},
            }
        ]
    }


def photon_response(*places: tuple[str, str, float, float]) -> dict:
    """Photonin GeoJSON-vastaus."""
    return {
        "features": [
            {"geometry": {"coordinates": [lon, lat]}, "properties": {"name": name, "city": city}}
            for name, city, lon, lat in places
        ]
    }


@pytest.fixture
def sources(aioclient_mock: AiohttpClientMocker) -> AiohttpClientMocker:
    """Palvelut vastaavat normaalisti."""
    aioclient_mock.get(FEED_URL, content=FEED)
    aioclient_mock.post(ROUTE_URL, json=ors_response([24.9, 60.2, 5], [24.9, 60.5, 6], [24.9, 60.8, 7]))
    aioclient_mock.get(PLACES, json=photon_response(("Riihimäki", "Riihimäki", 24.9, 60.8)))
    return aioclient_mock


def calls(mock: AiohttpClientMocker, url: str) -> int:
    """Kutsujen määrä yhteen osoitteeseen."""
    return sum(str(call[1]).startswith(url) for call in mock.mock_calls)


def route_subentry(name: str = "Työmatka", **changes) -> ConfigSubentry:
    """Tallennettu reitti suoraan pohjoiseen."""
    settings = {
        "origin_name": "Etelä",
        "destination_name": "Pohjoinen",
        "fuel_type": "95E10",
        "max_detour_km": 2.0,
    } | changes
    line = RouteLine([(24.9, 60.2), (24.9, 60.8)], 66700, 2700)
    return ConfigSubentry(
        data=MappingProxyType(route_data(line, **settings)),
        subentry_type="route",
        title=name,
        unique_id=None,
    )


@pytest.fixture
def entry(hass: HomeAssistant) -> MockConfigEntry:
    """Integraatio, jossa on yksi reitti."""
    config_entry = MockConfigEntry(domain=DOMAIN, title="Reittitankkaus", data={CONF_API_KEY: "salainen"})
    config_entry.add_to_hass(hass)
    hass.config_entries.async_add_subentry(config_entry, route_subentry())
    return config_entry


@pytest.fixture
async def loaded(hass: HomeAssistant, entry: MockConfigEntry, sources) -> MockConfigEntry:
    """Integraatio käytössä."""
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done(wait_background_tasks=True)
    return entry
