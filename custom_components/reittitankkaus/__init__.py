"""Reittitankkaus: halvin polttoaine matkan varrelta."""

from __future__ import annotations

from homeassistant.const import CONF_API_KEY, Platform
from homeassistant.core import HomeAssistant
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers.typing import ConfigType

from .const import DOMAIN
from .coordinator import DATA_CACHE, ReittitankkausConfigEntry, ReittitankkausCoordinator, price_store
from .frontend import async_register_card
from .heigit import HeigitClient
from .litrahinta import LitrahintaPriceProvider
from .routes import load_routes
from .services import async_register_services
from .websocket import async_register_websocket

CONFIG_SCHEMA = cv.config_entry_only_config_schema(DOMAIN)
PLATFORMS = [Platform.SENSOR]


async def async_setup(hass: HomeAssistant, config: ConfigType) -> bool:
    """Rekisteröi toiminnot ja kortin rajapinta."""
    async_register_services(hass)
    async_register_websocket(hass)
    return True


async def async_setup_entry(hass: HomeAssistant, entry: ReittitankkausConfigEntry) -> bool:
    """Ota integraatio käyttöön."""
    await async_register_card(hass)
    coordinator = ReittitankkausCoordinator(
        hass,
        entry,
        LitrahintaPriceProvider(hass),
        # Hylätty avain avaa pyynnön vaihtaa se. Hinnat toimivat silti.
        HeigitClient(hass, entry.data[CONF_API_KEY], lambda: entry.async_start_reauth(hass)),
        await hass.async_add_executor_job(load_routes, entry),
    )
    # Ei verkkokutsuja: sensorit saavat heti levylle tallennetut hinnat.
    await coordinator.async_load_cache()
    await coordinator.async_config_entry_first_refresh()
    entry.runtime_data = coordinator

    # Oletusreitin vaihto muuttaa vain asetuksia, joten se ei vaadi uudelleenlatausta.
    # Home Assistant muokkaa alimerkintää paikallaan, joten sisältö kopioidaan vertailuun.
    def content() -> tuple:
        return dict(entry.data), [subentry.as_dict() for subentry in entry.subentries.values()]

    loaded = content()

    async def reload_if_changed(hass: HomeAssistant, entry: ReittitankkausConfigEntry) -> None:
        if loaded != content():
            await hass.config_entries.async_reload(entry.entry_id)

    entry.async_on_unload(entry.add_update_listener(reload_if_changed))
    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)
    # Hinnat haetaan tunnin välein myös silloin, kun tallennettuja reittejä eli sensoreita ei ole.
    entry.async_on_unload(coordinator.async_add_listener(lambda: None))
    coordinator.async_start_fetching()
    return True


async def async_unload_entry(hass: HomeAssistant, entry: ReittitankkausConfigEntry) -> bool:
    """Poista integraatio käytöstä."""
    return await hass.config_entries.async_unload_platforms(entry, PLATFORMS)


async def async_remove_entry(hass: HomeAssistant, entry: ReittitankkausConfigEntry) -> None:
    """Poista haetut hinnat muistista ja levyltä."""
    hass.data.pop(DATA_CACHE, None)
    await price_store(hass).async_remove()
