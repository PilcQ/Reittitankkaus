"""Avaimen ja reittien lisäys ja muokkaus."""

from __future__ import annotations

from homeassistant.config_entries import SOURCE_RECONFIGURE, SOURCE_USER
from homeassistant.core import HomeAssistant
from homeassistant.data_entry_flow import FlowResultType
import pytest

from custom_components.reittitankkaus.const import DOMAIN
from custom_components.reittitankkaus.heigit import PLACES_URL, ROUTE_URL

from .conftest import PLACES, calls, photon_response

ROUTE = {
    "name": "Mökki",
    "origin": "koti",
    "destination": "Riihimäki",
    "fuel_type": "Diesel",
    "max_detour_km": 3,
}


async def test_add_integration(hass: HomeAssistant, sources) -> None:
    result = await hass.config_entries.flow.async_init(DOMAIN, context={"source": SOURCE_USER})
    assert result["type"] is FlowResultType.FORM
    result = await hass.config_entries.flow.async_configure(result["flow_id"], {"api_key": " avain "})
    assert result["type"] is FlowResultType.CREATE_ENTRY
    assert result["data"] == {"api_key": "avain"}
    await hass.async_block_till_done()
    again = await hass.config_entries.flow.async_init(DOMAIN, context={"source": SOURCE_USER})
    assert again["reason"] == "single_instance_allowed"


@pytest.mark.parametrize(("status", "error"), [(401, "api_key"), (503, "unavailable")])
async def test_key_errors(hass: HomeAssistant, sources, aioclient_mock, status: int, error: str) -> None:
    flow = await hass.config_entries.flow.async_init(DOMAIN, context={"source": SOURCE_USER})
    aioclient_mock.clear_requests()
    aioclient_mock.get(PLACES, status=status)
    result = await hass.config_entries.flow.async_configure(flow["flow_id"], {"api_key": "x"})
    assert result["errors"] == {"base": error}


async def test_quota_does_not_block_setup(hass: HomeAssistant, sources) -> None:
    flow = await hass.config_entries.flow.async_init(DOMAIN, context={"source": SOURCE_USER})
    feed = sources._mocks[0]
    sources.clear_requests()
    sources._mocks.append(feed)
    sources.get(PLACES, status=429)
    result = await hass.config_entries.flow.async_configure(flow["flow_id"], {"api_key": "x"})
    assert result["type"] is FlowResultType.CREATE_ENTRY


@pytest.mark.parametrize("kind", ["reconfigure", "reauth"])
async def test_change_key(hass: HomeAssistant, loaded, kind: str) -> None:
    result = await getattr(loaded, f"start_{kind}_flow")(hass)
    result = await hass.config_entries.flow.async_configure(result["flow_id"], {"api_key": "uusi"})
    assert result["reason"] == f"{kind}_successful"
    assert loaded.data == {"api_key": "uusi"}
    await hass.async_block_till_done()
    assert loaded.runtime_data.client._headers == {"Authorization": "uusi"}


async def add_route(hass: HomeAssistant, entry, data: dict):
    result = await hass.config_entries.subentries.async_init(
        (entry.entry_id, "route"), context={"source": SOURCE_USER}
    )
    assert result["type"] is FlowResultType.FORM
    return await hass.config_entries.subentries.async_configure(result["flow_id"], data)


async def test_add_route_from_zone(hass: HomeAssistant, loaded, sources) -> None:
    hass.states.async_set("zone.home", "0", {"latitude": 60.2, "longitude": 24.9, "friendly_name": "Koti"})
    result = await add_route(hass, loaded, ROUTE)
    assert result["type"] is FlowResultType.CREATE_ENTRY
    await hass.async_block_till_done()
    subentry = list(loaded.subentries.values())[-1]
    assert subentry.title == "Mökki"
    assert (subentry.data["origin_name"], subentry.data["destination_name"]) == ("Koti", "Riihimäki")
    # Aluetta ei haeta nimellä, ja reititys tehdään kerran.
    assert calls(sources, PLACES_URL) == 1
    assert calls(sources, ROUTE_URL) == 1
    assert hass.states.get("sensor.mokki_cheapest_price").state == "1.759"


async def test_choose_between_places(hass: HomeAssistant, loaded, sources) -> None:
    sources.clear_requests()
    sources.get(PLACES, json=photon_response(("Asema", "Turku", 22.2, 60.4), ("Asema", "Lahti", 25.6, 60.9)))
    sources.post(ROUTE_URL, json={"error": {"code": 2010}}, status=404)
    hass.states.async_set("zone.home", "0", {"latitude": 60.2, "longitude": 24.9, "friendly_name": "Koti"})
    result = await add_route(hass, loaded, ROUTE | {"destination": "Asema"})
    assert result["step_id"] == "places"
    options = result["data_schema"].schema["destination"].config["options"]
    assert [o["label"] for o in options] == ["Asema, Turku", "Asema, Lahti"]
    result = await hass.config_entries.subentries.async_configure(result["flow_id"], {"destination": "1"})
    assert sources.mock_calls[-1][2]["coordinates"][1] == [25.6, 60.9]
    assert result["step_id"] == "user"
    assert result["errors"] == {"base": "route_not_found"}


async def test_route_form_errors(hass: HomeAssistant, loaded, sources) -> None:
    sources.clear_requests()
    sources.get(PLACES, json={"features": []})
    result = await add_route(hass, loaded, ROUTE | {"name": " ", "origin": "Eiole", "destination": "Eiole"})
    assert result["errors"] == {
        "name": "name_required",
        "origin": "place_not_found",
        "destination": "place_not_found",
    }


async def edit_route(hass: HomeAssistant, entry, changes: dict):
    [subentry_id] = entry.subentries
    result = await hass.config_entries.subentries.async_init(
        (entry.entry_id, "route"), context={"source": SOURCE_RECONFIGURE, "subentry_id": subentry_id}
    )
    assert result["step_id"] == "reconfigure"
    data = {
        "name": "Työ",
        "origin": "Etelä",
        "destination": "Pohjoinen",
        "fuel_type": "Diesel",
        "max_detour_km": 1,
    }
    result = await hass.config_entries.subentries.async_configure(result["flow_id"], data | changes)
    await hass.async_block_till_done()
    return result


async def test_edit_route_without_routing(hass: HomeAssistant, loaded, sources) -> None:
    line = next(iter(loaded.subentries.values())).data["line"]
    result = await edit_route(hass, loaded, {})
    assert result["reason"] == "reconfigure_successful"
    [subentry] = loaded.subentries.values()
    assert (subentry.title, subentry.data["fuel_type"], subentry.data["line"]) == ("Työ", "Diesel", line)
    assert calls(sources, ROUTE_URL) == 0
    # Entiteetin tunnus säilyy, vaikka nimi vaihtuu.
    assert hass.states.get("sensor.tyomatka_cheapest_price").state == "1.759"


async def test_edit_route_destination(hass: HomeAssistant, loaded, sources) -> None:
    result = await edit_route(hass, loaded, {"destination": "Riihimäki"})
    assert result["reason"] == "reconfigure_successful"
    [subentry] = loaded.subentries.values()
    assert (subentry.data["origin_name"], subentry.data["destination_name"]) == ("Etelä", "Riihimäki")
    assert calls(sources, ROUTE_URL) == 1


async def test_same_place_twice_and_empty_place(hass: HomeAssistant, loaded, sources) -> None:
    hass.states.async_set("zone.home", "0", {"latitude": 60.2, "longitude": 24.9, "friendly_name": "Koti"})
    result = await add_route(hass, loaded, ROUTE | {"destination": "Koti"})
    assert result["errors"] == {"base": "route_not_found"}
    incomplete = {key: value for key, value in ROUTE.items() if key != "destination"}
    result = await hass.config_entries.subentries.async_configure(result["flow_id"], incomplete)
    assert result["errors"] == {"destination": "place_not_found"}
    assert sources.mock_calls[1:] == []
