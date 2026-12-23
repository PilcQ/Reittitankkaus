"""Blueprintit latautuvat, ilmoittavat oikeasta muutoksesta ja ovat muuten hiljaa."""

from __future__ import annotations

from datetime import timedelta
from pathlib import Path
from typing import Any
from urllib.parse import quote

from homeassistant.components.automation.config import AUTOMATION_BLUEPRINT_SCHEMA
from homeassistant.components.blueprint.models import Blueprint
from homeassistant.core import HomeAssistant
from homeassistant.setup import async_setup_component
from homeassistant.util.yaml import load_yaml_dict, substitute
import pytest
from pytest_homeassistant_custom_component.common import async_capture_events

from .conftest import NOW

ROOT = Path(__file__).parents[1]
FOLDER = ROOT / "blueprints/automation/reittitankkaus"
FILES = sorted(FOLDER.glob("*.yaml"))
PRICE = "sensor.kotiin_halvin_hinta"
PERSON = "person.matkaaja"


@pytest.mark.parametrize("path", FILES, ids=lambda p: p.stem)
def test_blueprint_is_valid_and_in_readme(path: Path) -> None:
    blueprint = Blueprint(
        load_yaml_dict(path), expected_domain="automation", schema=AUTOMATION_BLUEPRINT_SCHEMA
    )
    url = blueprint.metadata["source_url"]
    assert url.endswith(str(path.relative_to(ROOT)))
    readme = (ROOT / "README.md").read_text(encoding="utf-8")
    assert f"blueprint_import/?blueprint_url={quote(url, safe='')}" in readme
    assert f"]({path.relative_to(ROOT)})" in readme


def set_price(hass: HomeAssistant, price: float | str, age: timedelta = timedelta(days=2)) -> None:
    attributes = {}
    if not isinstance(price, str):
        attributes = {
            "station": "Testi Keski",
            "city": "Hyvinkää",
            "fuel_type": "95E10",
            "reported_at": (NOW - age).isoformat(),
            "navigation_url": "https://example.com/ajo",
        }
    hass.states.async_set(PRICE, str(price), attributes)


async def start(hass: HomeAssistant, name: str, **inputs: Any) -> list:
    """Aja blueprint niin, että puhelimen tilalla on tapahtuma."""
    raw = load_yaml_dict(FOLDER / name)
    defaults = {k: v["default"] for k, v in raw.pop("blueprint")["input"].items() if "default" in v}
    config = substitute(raw, {**defaults, "price_sensor": PRICE, "notify_device": "phone", **inputs})
    notify = config["actions"][-1]
    assert notify["device_id"] == "phone"
    config["actions"][-1] = {
        "event": "notified",
        "event_data": {"message": notify["message"], **notify["data"]},
    }
    assert await async_setup_component(hass, "automation", {"automation": config})
    await hass.async_block_till_done()
    assert hass.states.async_entity_ids("automation")
    return async_capture_events(hass, "notified")


async def test_price_alert(hass: HomeAssistant) -> None:
    set_price(hass, 1.85)
    events = await start(hass, "price_alert.yaml", limit=1.8)
    set_price(hass, 1.799)
    await hass.async_block_till_done()
    set_price(hass, 1.789)
    await hass.async_block_till_done()
    assert len(events) == 1
    assert events[0].data["message"] == "Testi Keski, Hyvinkää: 95E10 1,799 €/l, ilmoitettu 2 pv sitten."
    assert events[0].data["url"] == "https://example.com/ajo"


@pytest.mark.parametrize("before", ["unavailable", "unknown", None])
async def test_price_alert_quiet_when_old_price_returns(hass: HomeAssistant, before: str | None) -> None:
    if before:
        set_price(hass, before)
    events = await start(hass, "price_alert.yaml", limit=1.8)
    set_price(hass, 1.7)
    await hass.async_block_till_done()
    set_price(hass, "unavailable")
    await hass.async_block_till_done()
    assert events == []


async def test_price_alert_first_price_of_the_route(hass: HomeAssistant) -> None:
    """Useimmilla reiteillä ei ole aluksi hintaa: uusi hinta ilmoitetaan, mutta vain kerran."""
    set_price(hass, "unknown")
    events = await start(hass, "price_alert.yaml", limit=1.8)
    for state in (1.7, "unavailable", 1.7):
        set_price(hass, state, timedelta(minutes=30))
        await hass.async_block_till_done()
    assert len(events) == 1
    assert "ilmoitettu tänään" in events[0].data["message"]


async def leave(hass: HomeAssistant, *positions: tuple[float, float] | str) -> None:
    for position in positions:
        if isinstance(position, str):
            hass.states.async_set(PERSON, position)
        else:
            at = {"latitude": position[0], "longitude": position[1], "gps_accuracy": 10}
            hass.states.async_set(PERSON, "x", at)
        await hass.async_block_till_done()


@pytest.fixture
def work(hass: HomeAssistant) -> dict[str, str]:
    hass.states.async_set(
        "zone.tyo", "0", {"friendly_name": "Työ", "latitude": 61.0, "longitude": 25.0, "radius": 100}
    )
    return {"person": PERSON, "zone": "zone.tyo"}


AT_WORK, AWAY = (61.0, 25.0), (61.1, 25.0)


async def test_departure(hass: HomeAssistant, work) -> None:
    set_price(hass, 1.85)
    await leave(hass, AT_WORK)
    events = await start(hass, "departure.yaml", **work)
    await leave(hass, AWAY)
    assert len(events) == 1
    assert events[0].data["message"].startswith("Testi Keski, Hyvinkää: 95E10 1,850 €/l")


@pytest.mark.parametrize(
    ("price", "age", "inputs", "path"),
    [
        ("unknown", 0, {}, [AT_WORK, AWAY]),
        ("unavailable", 0, {}, [AT_WORK, AWAY]),
        (1.85, 8, {}, [AT_WORK, AWAY]),
        (1.85, 1, {"weekdays": ["sun"]}, [AT_WORK, AWAY]),
        (1.85, 1, {"after": "23:00:00"}, [AT_WORK, AWAY]),
        (1.85, 1, {}, [AWAY, AT_WORK]),
        (1.85, 1, {}, ["unavailable", AWAY]),
        (1.85, 1, {}, [AT_WORK, "unavailable"]),
    ],
)
async def test_departure_quiet(hass: HomeAssistant, work, price, age, inputs, path) -> None:
    set_price(hass, price, timedelta(days=age))
    await leave(hass, path[0])
    events = await start(hass, "departure.yaml", **work, **inputs)
    await leave(hass, *path[1:])
    assert events == []
