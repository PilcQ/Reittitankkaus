"""Kortin rajapinta. HomeAssistantAdapter (packages/ha-card) kutsuu näitä.

Haut ovat kaikkien kirjautuneiden käytössä. Reittien tallennus, poisto ja oletuksen vaihto
muuttavat integraation asetuksia, joten ne vaativat ylläpitäjän.
"""

from __future__ import annotations

from collections.abc import Awaitable, Callable
from functools import wraps
from typing import Any

from homeassistant.components import websocket_api
from homeassistant.components.websocket_api import ActiveConnection
from homeassistant.core import HomeAssistant, callback
from homeassistant.exceptions import HomeAssistantError, Unauthorized
from homeassistant.helpers.dispatcher import async_dispatcher_connect
import voluptuous as vol

from .const import DOMAIN, FUEL_TYPES, MAX_DETOUR_KM, MAX_LINE_POINTS, SIGNAL_PRICES_UPDATED
from .coordinator import ReittitankkausCoordinator, async_get_coordinator
from .models import ReittitankkausError
from .routes import async_add_route, async_set_default_route, default_route_id, route_data

type Handler = Callable[
    [HomeAssistant, ActiveConnection, dict[str, Any], ReittitankkausCoordinator], Awaitable[Any]
]

_POSITION = vol.All(
    [vol.Coerce(float)],
    vol.ExactSequence([vol.Range(min=-180, max=180), vol.Range(min=-90, max=90)]),
)
_PLACE = {vol.Required("name"): vol.Any(None, str), vol.Required("position"): _POSITION}
_OPTIONS = {
    vol.Required("fuel_type"): vol.In(FUEL_TYPES),
    vol.Required("max_detour_km"): vol.All(vol.Coerce(float), vol.Range(min=0, max=MAX_DETOUR_KM)),
}


def _command(handler: Handler):
    """Hae integraatio, lähetä palautusarvo ja muuta odotettu virhe kortin virhekoodiksi."""

    @wraps(handler)
    async def wrapper(hass: HomeAssistant, connection: ActiveConnection, msg: dict[str, Any]) -> None:
        try:
            result = await handler(hass, connection, msg, await async_get_coordinator(hass))
        except ReittitankkausError as err:
            connection.send_error(msg["id"], err.code, str(err))
        except Unauthorized:
            raise
        except HomeAssistantError as err:
            connection.send_error(msg["id"], "unavailable", str(err))
        else:
            connection.send_result(msg["id"], result)

    return websocket_api.async_response(wrapper)


@websocket_api.websocket_command({vol.Required("type"): f"{DOMAIN}/routes"})
@_command
async def ws_routes(hass, connection, msg, coordinator) -> Any:
    """Tallennetut reitit."""
    default_id = default_route_id(coordinator.config_entry, coordinator.routes)
    return [route.as_dict(default_id) for route in coordinator.routes.values()]


@websocket_api.websocket_command(
    {vol.Required("type"): f"{DOMAIN}/route_line", vol.Required("route_id"): str}
)
@_command
async def ws_route_line(hass, connection, msg, coordinator) -> Any:
    """Reitin tieviiva kartalle."""
    route = coordinator.routes.get(msg["route_id"])
    return route.line if route else []


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{DOMAIN}/stations",
        vol.Exclusive("route_id", "target"): str,
        vol.Exclusive("line", "target"): vol.All([_POSITION], vol.Length(min=2, max=MAX_LINE_POINTS)),
        **_OPTIONS,
    }
)
@_command
async def ws_stations(hass, connection, msg, coordinator) -> Any:
    """Asemat tallennetun reitin tai annetun viivan varrelta ilman verkkokutsuja."""
    if "line" in msg:
        line = [tuple(p) for p in msg["line"]]
    else:
        route = coordinator.routes.get(msg.get("route_id", ""))
        line = route.line if route else []
    matches = await coordinator.async_find_stations(line, msg["fuel_type"], msg["max_detour_km"])
    return [m.as_dict() for m in matches]


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{DOMAIN}/plan",
        vol.Required("origin"): _PLACE,
        vol.Required("destination"): _PLACE,
        vol.Required("save"): vol.Any(
            None,
            {
                vol.Required("name"): vol.All(str, vol.Strip, vol.Length(min=1, max=100)),
                vol.Required("is_default"): bool,
            },
        ),
        **_OPTIONS,
    }
)
@_command
async def ws_plan(hass, connection, msg, coordinator) -> Any:
    """Uusi matka: yksi reitityskutsu ja halutessa reitin tallennus."""
    save = msg["save"]
    if save and not connection.user.is_admin:
        raise Unauthorized
    # Tarkistetaan ennen reitityskutsua, jotta se ei kulu turhaan.
    coordinator.require_prices()
    origin, destination = msg["origin"], msg["destination"]
    route = await coordinator.client.async_route(tuple(origin["position"]), tuple(destination["position"]))
    options = {"fuel_type": msg["fuel_type"], "max_detour_km": msg["max_detour_km"]}
    matches = await coordinator.async_find_stations(route.line, **options)
    route_id = None
    if save:
        entry = coordinator.config_entry
        data = route_data(route, origin_name=origin["name"], destination_name=destination["name"], **options)
        if not save["is_default"]:
            # Ensimmäinen reitti ei saa muuttua oletukseksi, kun käyttäjä jätti sen valitsematta.
            async_set_default_route(hass, entry, default_route_id(entry, coordinator.routes))
        route_id = async_add_route(hass, entry, save["name"], data)
        if save["is_default"]:
            async_set_default_route(hass, entry, route_id)
    return {
        "route": {
            "line": route.line,
            "distance_m": route.distance_m,
            "duration_s": route.duration_s,
        },
        "saved_route_id": route_id,
        "stations": [m.as_dict() for m in matches],
    }


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{DOMAIN}/places",
        vol.Required("query"): vol.All(str, vol.Strip, vol.Length(min=2, max=200)),
    }
)
@_command
async def ws_places(hass, connection, msg, coordinator) -> Any:
    """Paikkahaku."""
    return [place.as_dict() for place in await coordinator.client.async_search_places(msg["query"])]


@websocket_api.require_admin
@websocket_api.websocket_command(
    {vol.Required("type"): f"{DOMAIN}/set_default", vol.Required("route_id"): vol.Any(None, str)}
)
@_command
async def ws_set_default(hass, connection, msg, coordinator) -> Any:
    """Vaihda tai poista oletusreitti."""
    async_set_default_route(hass, coordinator.config_entry, msg["route_id"])


@websocket_api.require_admin
@websocket_api.websocket_command(
    {vol.Required("type"): f"{DOMAIN}/delete_route", vol.Required("route_id"): str}
)
@_command
async def ws_delete_route(hass, connection, msg, coordinator) -> Any:
    """Poista reitti ja sen sensorit."""
    if msg["route_id"] in coordinator.routes:
        hass.config_entries.async_remove_subentry(coordinator.config_entry, msg["route_id"])


@websocket_api.websocket_command({vol.Required("type"): f"{DOMAIN}/subscribe"})
@callback
def ws_subscribe(hass: HomeAssistant, connection: ActiveConnection, msg: dict[str, Any]) -> None:
    """Kerro kortille, kun hinnat on haettu uudelleen."""

    @callback
    def forward() -> None:
        connection.send_message(websocket_api.event_message(msg["id"], {"type": "prices"}))

    connection.subscriptions[msg["id"]] = async_dispatcher_connect(hass, SIGNAL_PRICES_UPDATED, forward)
    connection.send_result(msg["id"])


@callback
def async_register_websocket(hass: HomeAssistant) -> None:
    """Rekisteröi komennot kerran."""
    for command in (
        ws_routes,
        ws_route_line,
        ws_stations,
        ws_plan,
        ws_places,
        ws_set_default,
        ws_delete_route,
        ws_subscribe,
    ):
        websocket_api.async_register_command(hass, command)
