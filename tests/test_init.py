"""Käyttöönotto, sensorit, päivitys, kortin jakelu ja vianmääritys."""

from __future__ import annotations

from datetime import timedelta
import json
from pathlib import Path
from unittest.mock import AsyncMock, MagicMock, patch

from homeassistant.components.frontend import DATA_EXTRA_MODULE_URL
from homeassistant.config_entries import ConfigEntryState
from homeassistant.core import HomeAssistant
from homeassistant.helpers import device_registry as dr, entity_registry as er
from pytest_homeassistant_custom_component.common import async_fire_time_changed

from custom_components.reittitankkaus import frontend
from custom_components.reittitankkaus.diagnostics import async_get_config_entry_diagnostics
from custom_components.reittitankkaus.litrahinta import FEED_URL

from .conftest import FEED, calls, route_subentry

PRICE = "sensor.tyomatka_cheapest_price"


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
    await hass.async_block_till_done()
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


async def test_outage_keeps_prices_for_a_day(hass: HomeAssistant, loaded, sources, freezer) -> None:
    sources.clear_requests()
    sources.get(FEED_URL, status=503)
    await tick(hass, freezer, timedelta(hours=1, minutes=1))
    assert calls(sources, FEED_URL) == 1
    assert hass.states.get(PRICE).state == "1.849"
    await tick(hass, freezer, timedelta(hours=24))
    assert hass.states.get(PRICE).state == "unavailable"
    sources.clear_requests()
    sources.get(FEED_URL, content=FEED)
    await tick(hass, freezer, timedelta(hours=1, minutes=1))
    assert hass.states.get(PRICE).state == "1.849"


async def test_first_fetch_fails(hass: HomeAssistant, entry, aioclient_mock) -> None:
    aioclient_mock.get(FEED_URL, status=503)
    assert not await hass.config_entries.async_setup(entry.entry_id)
    assert entry.state is ConfigEntryState.SETUP_RETRY


async def test_unload_and_remove(hass: HomeAssistant, loaded) -> None:
    assert await hass.config_entries.async_remove(loaded.entry_id)
    await hass.async_block_till_done()
    assert hass.states.get(PRICE) is None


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
