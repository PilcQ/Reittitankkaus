"""Hintojen haku taustalla tunnin välein ja asemat jokaisen tallennetun reitin varrelta."""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass, field
from datetime import datetime, timedelta
import logging
from typing import Any

from homeassistant.config_entries import ConfigEntry, ConfigEntryState
from homeassistant.core import HomeAssistant, callback
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers.dispatcher import async_dispatcher_send
from homeassistant.helpers.storage import Store
from homeassistant.helpers.update_coordinator import DataUpdateCoordinator, UpdateFailed
from homeassistant.util import dt as dt_util
from homeassistant.util.hass_dict import HassKey

from .const import DOMAIN, MIN_FETCH_INTERVAL, RETRY_INTERVAL, SIGNAL_PRICES_UPDATED, UPDATE_INTERVAL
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
    # Viimeisin valmistunut haku, onnistunut tai epäonnistunut.
    attempted_at: datetime | None = None
    failures: int = 0


DATA_CACHE: HassKey[PriceCache] = HassKey(f"{DOMAIN}_price_cache")


def price_store(hass: HomeAssistant) -> Store[dict[str, Any]]:
    """Viimeisin onnistunut vastaus levyllä: fetched_at ja body lähteen omassa muodossa."""
    return Store(hass, 1, f"{DOMAIN}.prices")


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
        self._store = price_store(hass)
        self._may_fetch = False

    @property
    def has_prices(self) -> bool:
        """Onko hintoja saatu koskaan, verkosta tai levyltä."""
        return self.cache.fetched_at is not None

    def require_prices(self) -> None:
        """Kerro puuttuvista hinnoista virheenä. Tyhjä lista näyttäisi siltä, ettei asemia ole."""
        if not self.has_prices:
            raise HomeAssistantError(
                translation_domain=DOMAIN,
                translation_key="prices_unavailable",
                translation_placeholders={"source": self.provider.label},
            )

    def _fresh_for(self) -> timedelta:
        """Kuinka kauan hinnat ovat vielä alle tunnin vanhoja."""
        if (fetched := self.cache.fetched_at) is None:
            return timedelta(0)
        age = dt_util.utcnow() - fetched
        # Kello voi olla käynnistyksessä väärässä, jolloin ikä on negatiivinen.
        return UPDATE_INTERVAL - age if timedelta(0) <= age < UPDATE_INTERVAL else timedelta(0)

    def _next_interval(self) -> timedelta:
        if failures := self.cache.failures:
            return min(RETRY_INTERVAL * 2 ** min(failures - 1, 10), UPDATE_INTERVAL)
        return max(self._fresh_for(), MIN_FETCH_INTERVAL)

    async def async_load_cache(self) -> None:
        """Lue viimeksi haetut hinnat levyltä, jos niitä ei ole muistissa."""
        if self.has_prices:
            return
        try:
            if not (saved := await self._store.async_load()):
                return
            fetched_at = dt_util.as_utc(datetime.fromisoformat(saved["fetched_at"]))
            stations = await self.hass.async_add_executor_job(self.provider.parse, saved["body"])
        except (HomeAssistantError, ReittitankkausError, KeyError, TypeError, ValueError) as err:
            # Hinnat haetaan joka tapauksessa uudelleen.
            _LOGGER.warning("Saved prices could not be read: %s", type(err).__name__)
            return
        self.cache.stations = stations
        self.cache.fetched_at = fetched_at

    @callback
    def async_start_fetching(self) -> None:
        """Salli verkkohaut. Vanhat hinnat päivitetään taustalla, eikä mikään odota niitä."""
        self._may_fetch = True
        if not self._fresh_for():
            self.config_entry.async_create_background_task(
                self.hass, self.async_refresh(), f"{DOMAIN} first fetch"
            )

    async def _async_update_data(self) -> dict[str, list[StationMatch]]:
        attempted = self.cache.attempted_at
        recent = attempted is not None and abs(dt_util.utcnow() - attempted) < MIN_FETCH_INTERVAL
        if self._may_fetch and not recent:
            await self._async_fetch()
        self.update_interval = self._next_interval()
        result = await self.hass.async_add_executor_job(
            _find_all, self.cache.stations, list(self.routes.values()), dt_util.utcnow()
        )
        async_dispatcher_send(self.hass, SIGNAL_PRICES_UPDATED)
        return result

    async def _async_fetch(self) -> None:
        """Hae hinnat. Katkon aikana viimeksi haetut hinnat jäävät käyttöön."""
        try:
            body = await self.provider.async_fetch()
            stations = await self.hass.async_add_executor_job(self.provider.parse, body)
        except ReittitankkausError as err:
            self.last_error = str(err)
            self.cache.failures += 1
            self.cache.attempted_at = dt_util.utcnow()
            self.update_interval = self._next_interval()
            if not self.has_prices:
                raise UpdateFailed(
                    translation_domain=DOMAIN,
                    translation_key="prices_unavailable",
                    translation_placeholders={"source": self.provider.label},
                ) from err
            _LOGGER.debug("Using earlier prices: %s", err)
            return
        self.last_error = None
        self.cache.stations = stations
        self.cache.fetched_at = self.cache.attempted_at = dt_util.utcnow()
        self.cache.failures = 0
        await self._store.async_save({"fetched_at": self.cache.fetched_at.isoformat(), "body": body})

    async def async_find_stations(
        self, line: Sequence[Position], fuel_type: str, max_detour_km: float
    ) -> list[StationMatch]:
        """Asemat minkä tahansa viivan varrelta jo haetuista hinnoista, ilman verkkokutsuja."""
        self.require_prices()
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
