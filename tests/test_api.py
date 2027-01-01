"""Kortin rajapinta ja toiminnot."""

from __future__ import annotations

from homeassistant.core import HomeAssistant
from homeassistant.exceptions import HomeAssistantError, ServiceValidationError
from homeassistant.helpers import device_registry as dr
import pytest

from custom_components.reittitankkaus.const import DOMAIN
from custom_components.reittitankkaus.heigit import PLACES_URL, ROUTE_URL

from .conftest import calls

OPTIONS = {"fuel_type": "95E10", "max_detour_km": 2}
HERE = {"name": None, "position": [24.9, 60.2]}
THERE = {"name": "Riihimäki", "position": [24.9, 60.8]}


@pytest.fixture
async def ws(hass: HomeAssistant, loaded, hass_ws_client):
    client = await hass_ws_client(hass)

    async def send(command: str, **data):
        await client.send_json_auto_id({"type": f"{DOMAIN}/{command}", **data})
        return await client.receive_json()

    send.client = client
    return send


async def test_routes_and_stations(ws, loaded, sources) -> None:
    [route] = (await ws("routes"))["result"]
    assert route["name"] == "Työmatka"
    # Ensimmäinen reitti on oletus, kunnes käyttäjä valitsee toisin.
    assert route["is_default"] is True
    assert "line" not in route
    assert (await ws("route_line", route_id=route["id"]))["result"] == [[24.9, 60.2], [24.9, 60.8]]

    stations = (await ws("stations", route_id=route["id"], **OPTIONS))["result"]
    assert [s["provider_station_id"] for s in stations] == ["2", "1", "3", "4"]
    assert stations[0]["price_eur"] == 1.849
    assert stations[0]["reported_at"] == "2026-12-22T00:40:00+00:00"
    assert stations[2]["price_eur"] is None
    line = (await ws("stations", line=[[24.9, 60.2], [24.9, 60.8]], **OPTIONS))["result"]
    assert line == stations
    assert (await ws("stations", route_id="poistettu", **OPTIONS))["result"] == []
    assert calls(sources, ROUTE_URL) == 0


async def test_default_route(hass: HomeAssistant, ws, loaded, sources) -> None:
    [route_id] = loaded.subentries
    coordinator = loaded.runtime_data
    await ws("set_default", route_id=None)
    assert (await ws("routes"))["result"][0]["is_default"] is False
    await ws("set_default", route_id=route_id)
    assert (await ws("routes"))["result"][0]["is_default"] is True
    assert loaded.runtime_data is coordinator


async def test_plan_without_saving(ws, loaded, sources) -> None:
    result = (await ws("plan", origin=HERE, destination=THERE, save=None, **OPTIONS))["result"]
    assert result["saved_route_id"] is None
    assert result["route"]["distance_m"] == 61234
    assert result["stations"][0]["name"] == "Testi Keski"
    assert len(loaded.subentries) == 1
    assert calls(sources, ROUTE_URL) == 1


async def test_plan_without_prices_spends_no_route_call(hass: HomeAssistant, ws, loaded, sources) -> None:
    loaded.runtime_data.cache.fetched_at = None
    answer = await ws("plan", origin=HERE, destination=THERE, save=None, **OPTIONS)
    assert answer["error"]["code"] == "unavailable"
    with pytest.raises(HomeAssistantError) as err:
        await call(hass, "search", origin="Riihimäki", destination="Riihimäki")
    assert err.value.translation_key == "prices_unavailable"
    assert (calls(sources, ROUTE_URL), calls(sources, PLACES_URL)) == (0, 0)


@pytest.mark.parametrize("is_default", [True, False])
async def test_plan_save_and_delete(hass: HomeAssistant, ws, loaded, is_default: bool) -> None:
    save = {"name": " Kotiin ", "is_default": is_default}
    result = (await ws("plan", origin=HERE, destination=THERE, save=save, **OPTIONS))["result"]
    route_id = result["saved_route_id"]
    # Reitti on heti käytettävissä, vaikka integraatio latautuu uudelleen.
    routes = (await ws("routes"))["result"]
    assert [(r["name"], r["is_default"]) for r in routes] == [
        ("Työmatka", not is_default),
        ("Kotiin", is_default),
    ]
    assert routes[1]["origin_name"] is None
    await hass.async_block_till_done()
    assert hass.states.get("sensor.kotiin_cheapest_price").state == "1.849"
    assert (await ws("delete_route", route_id=route_id))["success"]
    assert [r["name"] for r in (await ws("routes"))["result"]] == ["Työmatka"]


async def test_places(ws) -> None:
    result = (await ws("places", query="riihi"))["result"]
    assert result == [{"name": "Riihimäki", "position": [24.9, 60.8]}]


async def test_invalid_key_starts_reauth(hass: HomeAssistant, ws, sources) -> None:
    sources.clear_requests()
    sources.post(ROUTE_URL, status=403, json={"error": "disallowed"})
    answer = await ws("plan", origin=HERE, destination=THERE, save=None, **OPTIONS)
    assert answer["error"]["code"] == "api_key"
    await hass.async_block_till_done()
    [flow] = hass.config_entries.flow.async_progress()
    assert flow["context"]["source"] == "reauth"


async def test_not_loaded(hass: HomeAssistant, ws, loaded) -> None:
    await hass.config_entries.async_unload(loaded.entry_id)
    assert (await ws("routes"))["error"]["code"] == "unavailable"


async def test_other_users_can_search_but_not_change(ws, hass_admin_user, loaded, sources) -> None:
    hass_admin_user.groups = []
    [route_id] = loaded.subentries
    assert (await ws("stations", route_id=route_id, **OPTIONS))["success"]
    assert (await ws("plan", origin=HERE, destination=THERE, save=None, **OPTIONS))["success"]
    before = calls(sources, ROUTE_URL)
    save = {"name": "x", "is_default": True}
    for command in (
        {"command": "set_default", "route_id": None},
        {"command": "delete_route", "route_id": route_id},
        {
            "command": "plan",
            "origin": HERE,
            "destination": THERE,
            "save": save,
            **OPTIONS,
        },
    ):
        assert (await ws(**command))["error"]["code"] == "unauthorized"
    assert calls(sources, ROUTE_URL) == before
    assert list(loaded.subentries) == [route_id]


async def test_subscribe(hass: HomeAssistant, ws, loaded) -> None:
    assert (await ws("subscribe"))["success"]
    await loaded.runtime_data.async_refresh()
    assert (await ws.client.receive_json())["event"] == {"type": "prices"}


async def call(hass: HomeAssistant, service: str, **data):
    return await hass.services.async_call(DOMAIN, service, data, blocking=True, return_response=True)


async def test_search_action(hass: HomeAssistant, loaded, sources) -> None:
    hass.states.async_set(
        "person.testi", "home", {"latitude": 60.2, "longitude": 24.9, "friendly_name": "Testi"}
    )
    result = await call(hass, "search", origin="person.testi", destination="Riihimäki", fuel_type="Diesel")
    assert (result["origin"], result["destination"], result["distance_m"]) == ("Testi", "Riihimäki", 61234)
    assert [s["price_eur"] for s in result["stations"]] == [1.759, 1.799, None, None]
    assert (calls(sources, PLACES_URL), calls(sources, ROUTE_URL)) == (1, 1)


async def test_search_action_without_location(hass: HomeAssistant, loaded) -> None:
    hass.states.async_set("person.testi", "unknown")
    with pytest.raises(ServiceValidationError) as err:
        await call(hass, "search", origin="person.testi", destination="Riihimäki")
    assert err.value.translation_key == "place_not_found"
    assert err.value.translation_placeholders == {"place": "person.testi"}


async def test_get_stations_action(hass: HomeAssistant, loaded, sources) -> None:
    [device] = dr.async_entries_for_config_entry(dr.async_get(hass), loaded.entry_id)
    result = await call(hass, "get_stations", device_id=device.id)
    assert result["route"] == "Työmatka"
    assert result["stations"][0]["price_eur"] == 1.849
    result = await call(hass, "get_stations", device_id=device.id, fuel_type="98E5")
    assert [s["price_eur"] for s in result["stations"]] == [1.999, None, None, None]
    assert calls(sources, ROUTE_URL) == 0
    with pytest.raises(ServiceValidationError):
        await call(hass, "get_stations", device_id="muu")
    await hass.config_entries.async_unload(loaded.entry_id)
    with pytest.raises(HomeAssistantError):
        await call(hass, "get_stations", device_id=device.id)
