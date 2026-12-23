"""Asetukset käyttöliittymässä: avain ja vakioreitit."""

from __future__ import annotations

from collections.abc import Mapping
import logging
from typing import Any

from homeassistant.config_entries import (
    ConfigEntry,
    ConfigFlow,
    ConfigFlowResult,
    ConfigSubentryFlow,
    SubentryFlowResult,
)
from homeassistant.const import CONF_API_KEY, CONF_NAME
from homeassistant.core import callback
from homeassistant.helpers.selector import (
    NumberSelector,
    NumberSelectorConfig,
    NumberSelectorMode,
    SelectOptionDict,
    SelectSelector,
    SelectSelectorConfig,
    SelectSelectorMode,
    TextSelector,
    TextSelectorConfig,
    TextSelectorType,
)
import voluptuous as vol

from .const import (
    CONF_DESTINATION,
    CONF_DESTINATION_NAME,
    CONF_FUEL_TYPE,
    CONF_LINE,
    CONF_MAX_DETOUR_KM,
    CONF_ORIGIN,
    CONF_ORIGIN_NAME,
    DEFAULT_DETOUR_KM,
    DEFAULT_FUEL_TYPE,
    DOMAIN,
    FUEL_TYPES,
    MAX_DETOUR_KM,
    MIN_DETOUR_KM,
    SUBENTRY_ROUTE,
)
from .geo import decode
from .heigit import HeigitClient
from .models import Place, PlaceNotFoundError, QuotaError, ReittitankkausError, RouteNotFoundError
from .places import place_from_state
from .routes import route_data

_LOGGER = logging.getLogger(__name__)

SIGN_UP_URL = "https://account.heigit.org/"
_ENDS = {CONF_ORIGIN: CONF_ORIGIN_NAME, CONF_DESTINATION: CONF_DESTINATION_NAME}

KEY_SCHEMA = vol.Schema(
    {vol.Required(CONF_API_KEY): TextSelector(TextSelectorConfig(type=TextSelectorType.PASSWORD))}
)


class ReittitankkausConfigFlow(ConfigFlow, domain=DOMAIN):
    """Integraation lisäys ja avaimen vaihto."""

    VERSION = 1

    @classmethod
    @callback
    def async_get_supported_subentry_types(
        cls, config_entry: ConfigEntry
    ) -> dict[str, type[ConfigSubentryFlow]]:
        """Vakioreitit ovat alimerkintöjä."""
        return {SUBENTRY_ROUTE: RouteFlow}

    async def _async_check_key(self, api_key: str) -> dict[str, str]:
        """Kokeile avainta yhdellä paikkahaulla."""
        try:
            await HeigitClient(self.hass, api_key).async_search_places("Helsinki")
        except QuotaError:
            # Avain on oikea, vaikka päivän raja olisi täynnä.
            return {}
        except ReittitankkausError as err:
            _LOGGER.debug("API key check failed: %s", err)
            return {"base": err.code}
        return {}

    async def _async_key_step(
        self, step_id: str, user_input: dict[str, Any] | None, entry: ConfigEntry | None
    ) -> ConfigFlowResult:
        errors: dict[str, str] = {}
        if user_input is not None:
            data = {CONF_API_KEY: user_input[CONF_API_KEY].strip()}
            errors = await self._async_check_key(data[CONF_API_KEY])
            if not errors:
                if entry is None:
                    return self.async_create_entry(title="Reittitankkaus", data=data)
                # Muutoksen kuuntelija lataa integraation uudelleen.
                self.hass.config_entries.async_update_entry(entry, data=data)
                return self.async_abort(reason=f"{step_id.removesuffix('_confirm')}_successful")
        return self.async_show_form(
            step_id=step_id,
            data_schema=KEY_SCHEMA,
            errors=errors,
            description_placeholders={"sign_up_url": SIGN_UP_URL},
        )

    async def async_step_user(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        """Lisää integraatio."""
        return await self._async_key_step("user", user_input, None)

    async def async_step_reconfigure(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        """Vaihda avain."""
        return await self._async_key_step("reconfigure", user_input, self._get_reconfigure_entry())

    async def async_step_reauth(self, entry_data: Mapping[str, Any]) -> ConfigFlowResult:
        """Avain ei enää kelpaa."""
        return await self.async_step_reauth_confirm()

    async def async_step_reauth_confirm(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        """Pyydä uusi avain."""
        return await self._async_key_step("reauth_confirm", user_input, self._get_reauth_entry())


class RouteFlow(ConfigSubentryFlow):
    """Vakioreitin lisäys ja muokkaus.

    Tieviiva haetaan kerran, kun reitti tallennetaan. Muokkaus hakee sen uudelleen vain,
    jos lähtöpaikka tai määränpää vaihtuu.
    """

    def __init__(self) -> None:
        self._input: dict[str, Any] = {}
        self._step = "user"
        self._current: dict[str, Place] = {}
        self._found: dict[str, list[Place]] = {}

    async def async_step_user(self, user_input: dict[str, Any] | None = None) -> SubentryFlowResult:
        """Uusi reitti."""
        return await self._async_route_step(user_input)

    async def async_step_reconfigure(self, user_input: dict[str, Any] | None = None) -> SubentryFlowResult:
        """Muokkaa reittiä."""
        if not self._current:
            self._step = "reconfigure"
            subentry = self._get_reconfigure_subentry()
            line = decode(subentry.data[CONF_LINE])
            for end, position in ((CONF_ORIGIN, line[0]), (CONF_DESTINATION, line[-1])):
                name = subentry.data[_ENDS[end]] or f"{position[1]:.4f}, {position[0]:.4f}"
                self._current[end] = Place(name, position)
            self._input = {
                CONF_NAME: subentry.title,
                CONF_ORIGIN: self._current[CONF_ORIGIN].name,
                CONF_DESTINATION: self._current[CONF_DESTINATION].name,
                CONF_FUEL_TYPE: subentry.data[CONF_FUEL_TYPE],
                CONF_MAX_DETOUR_KM: subentry.data[CONF_MAX_DETOUR_KM],
            }
        return await self._async_route_step(user_input)

    def _client(self) -> HeigitClient:
        entry = self._get_entry()
        return HeigitClient(self.hass, entry.data[CONF_API_KEY], lambda: entry.async_start_reauth(self.hass))

    def _show_form(self, errors: dict[str, str] | None = None) -> SubentryFlowResult:
        def place_field(end: str) -> SelectSelector:
            # Kenttä näyttää valitun arvon sellaisenaan, joten arvo on nimi eikä entiteetin tunnus.
            names = [self._current[end].name] if self._current else []
            names += sorted(self._zones(), key=str.casefold)
            return SelectSelector(
                SelectSelectorConfig(
                    options=list(dict.fromkeys(names)),
                    custom_value=True,
                    mode=SelectSelectorMode.DROPDOWN,
                )
            )

        schema = vol.Schema(
            {
                vol.Required(CONF_NAME): TextSelector(),
                # Pakolliseen kenttään Home Assistant valitsisi itse listan ensimmäisen paikan.
                vol.Optional(CONF_ORIGIN): place_field(CONF_ORIGIN),
                vol.Optional(CONF_DESTINATION): place_field(CONF_DESTINATION),
                vol.Required(CONF_FUEL_TYPE, default=DEFAULT_FUEL_TYPE): SelectSelector(
                    SelectSelectorConfig(options=list(FUEL_TYPES), mode=SelectSelectorMode.LIST)
                ),
                vol.Required(CONF_MAX_DETOUR_KM, default=DEFAULT_DETOUR_KM): NumberSelector(
                    NumberSelectorConfig(
                        min=MIN_DETOUR_KM,
                        max=MAX_DETOUR_KM,
                        step=0.5,
                        unit_of_measurement="km",
                        mode=NumberSelectorMode.BOX,
                    )
                ),
            }
        )
        return self.async_show_form(
            step_id=self._step,
            data_schema=self.add_suggested_values_to_schema(schema, self._input),
            errors=errors or {},
        )

    def _zones(self) -> dict[str, Place]:
        places = map(place_from_state, self.hass.states.async_all("zone"))
        return {place.name: place for place in places if place}

    async def _async_find(self, end: str) -> list[Place]:
        value = str(self._input.get(end, "")).strip()
        if self._current and value == self._current[end].name:
            return [self._current[end]]
        zones = {name.casefold(): place for name, place in self._zones().items()}
        if place := zones.get(value.casefold()):
            return [place]
        if value and (places := await self._client().async_search_places(value)):
            return places
        raise PlaceNotFoundError("Place not found")

    async def _async_route_step(self, user_input: dict[str, Any] | None) -> SubentryFlowResult:
        if user_input is None:
            return self._show_form()
        self._input = {**user_input, CONF_NAME: user_input[CONF_NAME].strip()}
        errors: dict[str, str] = {}
        if not self._input[CONF_NAME]:
            errors[CONF_NAME] = "name_required"
        for end in _ENDS:
            try:
                self._found[end] = await self._async_find(end)
            except PlaceNotFoundError as err:
                errors[end] = err.code
            except ReittitankkausError as err:
                errors["base"] = err.code
                break
        if errors:
            return self._show_form(errors)
        if any(len(places) > 1 for places in self._found.values()):
            return await self.async_step_places()
        return await self._async_save()

    async def async_step_places(self, user_input: dict[str, Any] | None = None) -> SubentryFlowResult:
        """Valitse oikea paikka, kun nimellä löytyi useita."""
        unclear = {end: places for end, places in self._found.items() if len(places) > 1}
        if user_input is not None:
            for end, places in unclear.items():
                self._found[end] = [places[int(user_input[end])]]
            return await self._async_save()
        return self.async_show_form(
            step_id="places",
            data_schema=vol.Schema(
                {
                    vol.Required(end, default="0"): SelectSelector(
                        SelectSelectorConfig(
                            options=[
                                SelectOptionDict(value=str(i), label=place.label)
                                for i, place in enumerate(places)
                            ],
                            mode=SelectSelectorMode.LIST,
                        )
                    )
                    for end, places in unclear.items()
                }
            ),
        )

    async def _async_save(self) -> SubentryFlowResult:
        origin, destination = (self._found[end][0] for end in _ENDS)
        settings = {
            CONF_FUEL_TYPE: self._input[CONF_FUEL_TYPE],
            CONF_MAX_DETOUR_KM: float(self._input[CONF_MAX_DETOUR_KM]),
        }
        name = self._input[CONF_NAME]
        if self._current and [origin, destination] == [self._current[end] for end in _ENDS]:
            return self.async_update_and_abort(
                self._get_entry(), self._get_reconfigure_subentry(), title=name, data_updates=settings
            )
        if origin.position == destination.position:
            return self._show_form({"base": RouteNotFoundError.code})
        try:
            route = await self._client().async_route(origin.position, destination.position)
        except ReittitankkausError as err:
            return self._show_form({"base": err.code})
        data = route_data(route, origin_name=origin.name, destination_name=destination.name, **settings)
        if self._current:
            return self.async_update_and_abort(
                self._get_entry(), self._get_reconfigure_subentry(), title=name, data=data
            )
        return self.async_create_entry(title=name, data=data)
