"""Käyttöönotto, sensorit, päivitys, kortin jakelu ja vianmääritys."""

from __future__ import annotations

import asyncio
from datetime import timedelta
import json
from pathlib import Path
from unittest.mock import AsyncMock, MagicMock, patch

from homeassistant.components.frontend import DATA_EXTRA_MODULE_URL
from homeassistant.config_entries import ConfigEntryState
from homeassistant.const import CONF_API_KEY
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers import device_registry as dr, entity_registry as er
import pytest
from pytest_homeassistant_custom_component.common import MockConfigEntry, async_fire_time_changed

from custom_components.reittitankkaus import frontend
from custom_components.reittitankkaus.const import DOMAIN
from custom_components.reittitankkaus.coordinator import DATA_CACHE
from custom_components.reittitankkaus.diagnostics import async_get_config_entry_diagnostics
from custom_components.reittitankkaus.litrahinta import FEED_URL

from .conftest import FEED, NOW, calls, route_subentry

PRICE = "sensor.tyomatka_cheapest_price"
COUNT = "sensor.tyomatka_stations_with_a_price"
STORE = "reittitankkaus.prices"


async def tick(hass: HomeAssistant, freezer, delta: timedelta) -> None:
    freezer.tick(delta)
    async_fire_time_changed(hass)
    await hass.async_block_till_done(wait_background_tasks=True)


async def test_sensors(hass: HomeAssistant, loaded) -> None:
    price = hass.states.get(PRICE)
    assert price.state == "1.849"
    assert price.attributes["unit_of_measurement"] == "€/L"
    assert price.attributes["station"] == "Testi Keski"
    assert price.attributes["navigation_url"].endswith("destination=60.63,24.91")
    assert price.attributes["report_url"] == "https://litrahinta.net/asema/2"
    assert price.attributes["attribution"].endswith("Litrahinta.net")
    assert hass.states.get("sensor.tyomatka_cheapest_station").state == "Testi Keski"
    assert hass.states.get("sensor.tyomatka_price_reported").state == "2026-12-22T00:40:00+00:00"
    count = hass.states.get("sensor.tyomatka_stations_with_a_price")
    assert (count.state, count.attributes["stations"]) == ("2", 4)


async def test_no_price_is_unknown(hass: HomeAssistant, entry, sources) -> None:
    hass.config_entries.async_add_subentry(
        entry, route_subentry("Tyhjä", max_detour_km=0.0, fuel_type="98E5")
    )
    await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done(wait_background_tasks=True)
    assert hass.states.get("sensor.tyhja_cheapest_price").state == "unknown"
    assert hass.states.get("sensor.tyhja_cheapest_station").state == "unknown"


async def test_new_route_reloads_without_fetching_prices(hass: HomeAssistant, loaded, sources) -> None:
    before = er.async_get(hass).async_get(PRICE).unique_id
    second = route_subentry("Mökki", fuel_type="Diesel")
    hass.config_entries.async_add_subentry(loaded, second)
    await hass.async_block_till_done()
    assert hass.states.get("sensor.mokki_cheapest_price").state == "1.759"
    assert er.async_get(hass).async_get(PRICE).unique_id == before
    assert calls(sources, FEED_URL) == 1

    hass.config_entries.async_remove_subentry(loaded, second.subentry_id)
    await hass.async_block_till_done()
    assert hass.states.get("sensor.mokki_cheapest_price") is None
    [device] = dr.async_entries_for_config_entry(dr.async_get(hass), loaded.entry_id)
    assert device.name == "Työmatka"


async def test_outage_keeps_last_prices(hass: HomeAssistant, loaded, sources, freezer) -> None:
    sources.clear_requests()
    sources.get(FEED_URL, status=503)
    await tick(hass, freezer, timedelta(hours=1, minutes=1))
    assert calls(sources, FEED_URL) == 1
    # Uusintayritykset harvenevat: 5, 10, 20, 40 ja 60 minuuttia.
    for minutes in (5, 10, 20, 40, 60, 60):
        before = calls(sources, FEED_URL)
        await tick(hass, freezer, timedelta(minutes=minutes - 1))
        assert calls(sources, FEED_URL) == before
        await tick(hass, freezer, timedelta(minutes=1, seconds=2))
        assert calls(sources, FEED_URL) == before + 1
    await tick(hass, freezer, timedelta(days=3))
    assert hass.states.get(PRICE).state == "1.849"
    assert loaded.runtime_data.last_error == "Litrahinta: HTTP 503"


async def test_first_fetch_fails_and_recovers(hass: HomeAssistant, entry, aioclient_mock, freezer) -> None:
    aioclient_mock.get(FEED_URL, status=503)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done(wait_background_tasks=True)
    assert entry.state is ConfigEntryState.LOADED
    assert hass.states.get(PRICE).state == "unavailable"
    assert hass.states.get(COUNT).state == "unavailable"
    with pytest.raises(HomeAssistantError):
        await entry.runtime_data.async_find_stations([(24.9, 60.2), (24.9, 60.8)], "95E10", 2)
    aioclient_mock.clear_requests()
    aioclient_mock.get(FEED_URL, content=FEED)
    await tick(hass, freezer, timedelta(minutes=5, seconds=2))
    assert hass.states.get(PRICE).state == "1.849"


def hanging_feed(mock) -> asyncio.Event:
    """Litrahinta, joka ottaa pyynnön vastaan mutta ei vastaa."""
    started = asyncio.Event()

    async def never(method, url, data):
        started.set()
        await asyncio.Event().wait()

    mock.get(FEED_URL, side_effect=never)
    return started


@pytest.mark.timeout(20)  # Testikello on pysäytetty, joten asyncio.timeout ei laukeaisi.
async def test_hanging_source_does_not_block_setup(hass: HomeAssistant, entry, aioclient_mock) -> None:
    started = hanging_feed(aioclient_mock)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await started.wait()
    await hass.async_block_till_done()
    assert entry.state is ConfigEntryState.LOADED
    assert hass.states.get(PRICE).state == "unavailable"
    # Haku peruuntuu, eikä sen odottaminen estä sulkemista.
    assert await hass.config_entries.async_unload(entry.entry_id)


@pytest.mark.timeout(20)  # Testikello on pysäytetty, joten asyncio.timeout ei laukeaisi.
async def test_restart_shows_saved_prices_at_once(
    hass: HomeAssistant, loaded, aioclient_mock, hass_storage, freezer
) -> None:
    assert hass_storage[STORE]["data"]["fetched_at"] == "2026-12-23T09:00:00+00:00"
    assert await hass.config_entries.async_unload(loaded.entry_id)
    hass.data.pop(DATA_CACHE)
    freezer.tick(timedelta(hours=5))
    aioclient_mock.clear_requests()
    started = hanging_feed(aioclient_mock)
    assert await hass.config_entries.async_setup(loaded.entry_id)
    await started.wait()
    await hass.async_block_till_done()
    assert hass.states.get(PRICE).state == "1.849"
    assert await hass.config_entries.async_unload(loaded.entry_id)


async def test_restart_within_the_hour_does_not_fetch(hass: HomeAssistant, loaded, sources, freezer) -> None:
    assert await hass.config_entries.async_unload(loaded.entry_id)
    hass.data.pop(DATA_CACHE)
    freezer.tick(timedelta(minutes=50))
    assert await hass.config_entries.async_setup(loaded.entry_id)
    await hass.async_block_till_done(wait_background_tasks=True)
    assert hass.states.get(PRICE).state == "1.849"
    assert calls(sources, FEED_URL) == 1
    await tick(hass, freezer, timedelta(minutes=10, seconds=2))
    assert calls(sources, FEED_URL) == 2


@pytest.mark.parametrize(
    "data", [{}, [], {"fetched_at": "eilen", "body": "{}"}, {"fetched_at": NOW.isoformat(), "body": "<"}]
)
async def test_broken_saved_prices_are_ignored(
    hass: HomeAssistant, entry, sources, hass_storage, data
) -> None:
    hass_storage[STORE] = {"version": 1, "minor_version": 1, "key": STORE, "data": data}
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done(wait_background_tasks=True)
    assert hass.states.get(PRICE).state == "1.849"


async def test_requested_updates_do_not_flood_the_source(
    hass: HomeAssistant, loaded, sources, freezer
) -> None:
    for _ in range(5):
        await loaded.runtime_data.async_refresh()
    assert calls(sources, FEED_URL) == 1
    freezer.tick(timedelta(minutes=3))
    await loaded.runtime_data.async_refresh()
    assert calls(sources, FEED_URL) == 2


async def test_prices_update_without_saved_routes(hass: HomeAssistant, sources, freezer) -> None:
    entry = MockConfigEntry(domain=DOMAIN, data={CONF_API_KEY: "salainen"})
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done(wait_background_tasks=True)
    assert calls(sources, FEED_URL) == 1
    await tick(hass, freezer, timedelta(hours=1, seconds=2))
    assert calls(sources, FEED_URL) == 2


async def test_unload_and_remove(hass: HomeAssistant, loaded, hass_storage) -> None:
    assert STORE in hass_storage
    assert await hass.config_entries.async_remove(loaded.entry_id)
    await hass.async_block_till_done()
    assert hass.states.get(PRICE) is None
    assert STORE not in hass_storage


async def test_diagnostics_reveals_no_places(hass: HomeAssistant, loaded) -> None:
    data = await async_get_config_entry_diagnostics(hass, loaded)
    assert data["stations"] == 5
    assert data["routes"][0]["stations_with_price"] == 2
    text = json.dumps(data, ensure_ascii=False)
    for private in ("salainen", "Työmatka", "Etelä", "Pohjoinen", "60.", "24.9", "Testi"):
        assert private not in text


async def test_card_is_registered_once(hass: HomeAssistant, tmp_path: Path) -> None:
    card = tmp_path / "card.js"
    hass.http = MagicMock(async_register_static_paths=AsyncMock())
    hass.data[DATA_EXTRA_MODULE_URL] = MagicMock()
    with patch.object(frontend, "CARD_PATH", card), patch.object(frontend, "add_extra_js_url") as add:
        await frontend.async_register_card(hass)
        add.assert_not_called()
        card.write_text("//")
        await frontend.async_register_card(hass)
        await frontend.async_register_card(hass)
    version = json.loads(Path("custom_components/reittitankkaus/manifest.json").read_text())["version"]
    add.assert_called_once_with(hass, f"/reittitankkaus/reittitankkaus-card.js?v={version}")


def test_translations_have_the_same_keys() -> None:
    def keys(value, path=""):
        if isinstance(value, dict):
            return {k for key, v in value.items() for k in keys(v, f"{path}.{key}")}
        return {path}

    folder = Path("custom_components/reittitankkaus/translations")
    fi, en = (json.loads((folder / f"{x}.json").read_text()) for x in ("fi", "en"))
    assert keys(fi) == keys(en)
