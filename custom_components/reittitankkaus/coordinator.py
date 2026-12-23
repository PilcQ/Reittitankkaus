"""Hintojen haku tunnin välein ja asemat jokaisen tallennetun reitin varrelta."""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass, field
from datetime import datetime, timedelta
import logging

from homeassistant.config_entries import ConfigEntry, ConfigEntryState
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers.dispatcher import async_dispatcher_send
from homeassistant.helpers.update_coordinator import DataUpdateCoordinator, UpdateFailed
from homeassistant.util import dt as dt_util
from homeassistant.util.hass_dict import HassKey

from .const import DOMAIN, KEEP_PRICES, SIGNAL_PRICES_UPDATED, UPDATE_INTERVAL
from .geo import find_stations
from .heigit import HeigitClient
from .models import Position, PriceProvider, ReittitankkausError, Station, StationMatch
from .routes import SavedRoute

_LOGGER = logging.getLogger(__name__)


@dataclass(slots=True)
class PriceCache:
    """Haetut hinnat. Säilyy, kun integraatio ladataan uudelleen esim. uuden reitin takia."""

    stations: list[Station] = field(default_factory=list)
    fetched_at: datetime | None = None


DATA_CACHE: HassKey[PriceCache] = HassKey(f"{DOMAIN}_price_cache")

type ReittitankkausConfigEntry = ConfigEntry[ReittitankkausCoordinator]


def _find_all(
    stations: list[Station], routes: list[SavedRoute], now: datetime
) -> dict[str, list[StationMatch]]:
    return {r.id: find_stations(stations, r.line, r.fuel_type, r.max_detour_km, now) for r in routes}


class ReittitankkausCoordinator(DataUpdateCoordinator[dict[str, list[StationMatch]]]):
    """data: reitin tunnus -> asemat halvimmasta alkaen."""

    config_entry: ReittitankkausConfigEntry

    def __init__(
        self,
        hass: HomeAssistant,
        entry: ReittitankkausConfigEntry,
        provider: PriceProvider,
        client: HeigitClient,
        routes: dict[str, SavedRoute],
    ) -> None:
        super().__init__(hass, _LOGGER, config_entry=entry, name=DOMAIN, update_interval=UPDATE_INTERVAL)
        self.provider = provider
        self.client = client
        self.routes = routes
        self.cache = hass.data.setdefault(DATA_CACHE, PriceCache())
        self.last_error: str | None = None
        self._use_cache = False

    def _cache_age_ok(self, limit: timedelta) -> bool:
        fetched = self.cache.fetched_at
        return fetched is not None and dt_util.utcnow() - fetched < limit

    async def _async_setup(self) -> None:
        """Uudelleenlataus ei hae hintoja uudestaan, jos ne ovat alle tunnin vanhoja."""
        self._use_cache = self._cache_age_ok(UPDATE_INTERVAL)

    async def _async_update_data(self) -> dict[str, list[StationMatch]]:
        use_cache, self._use_cache = self._use_cache, False
        if not use_cache:
            await self._async_fetch()
        result = await self.hass.async_add_executor_job(
            _find_all, self.cache.stations, list(self.routes.values()), dt_util.utcnow()
        )
        async_dispatcher_send(self.hass, SIGNAL_PRICES_UPDATED)
        return result

    async def _async_fetch(self) -> None:
        try:
            stations = await self.provider.async_fetch_stations()
        except ReittitankkausError as err:
            self.last_error = str(err)
            if not self._cache_age_ok(KEEP_PRICES):
                raise UpdateFailed(
                    translation_domain=DOMAIN,
                    translation_key="prices_unavailable",
                    translation_placeholders={"source": self.provider.label},
                ) from err
            _LOGGER.debug("Using earlier prices: %s", err)
            return
        self.last_error = None
        self.cache.stations = stations
        self.cache.fetched_at = dt_util.utcnow()

    async def async_find_stations(
        self, line: Sequence[Position], fuel_type: str, max_detour_km: float
    ) -> list[StationMatch]:
        """Asemat minkä tahansa viivan varrelta jo haetuista hinnoista, ilman verkkokutsuja."""
        return await self.hass.async_add_executor_job(
            find_stations, self.cache.stations, line, fuel_type, max_detour_km, dt_util.utcnow()
        )


async def async_get_coordinator(hass: HomeAssistant) -> ReittitankkausCoordinator:
    """Käytössä oleva integraatio. Odottaa, jos sitä ladataan juuri uudelleen."""
    for entry in hass.config_entries.async_entries(DOMAIN):
        async with entry.setup_lock:
            pass
        if entry.state is ConfigEntryState.LOADED:
            return entry.runtime_data
    raise HomeAssistantError(translation_domain=DOMAIN, translation_key="not_loaded")
