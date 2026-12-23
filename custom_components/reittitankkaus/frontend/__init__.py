"""Mukana tulevan kortin jakelu ja lisäys kojelautoihin."""

from __future__ import annotations

import logging
from pathlib import Path

from homeassistant.components.frontend import DATA_EXTRA_MODULE_URL, add_extra_js_url
from homeassistant.components.http import StaticPathConfig
from homeassistant.core import HomeAssistant
from homeassistant.loader import async_get_integration
from homeassistant.util.hass_dict import HassKey

from ..const import DOMAIN

_LOGGER = logging.getLogger(__name__)

CARD_FILE = "reittitankkaus-card.js"
CARD_PATH = Path(__file__).parent / CARD_FILE
CARD_URL = f"/{DOMAIN}/{CARD_FILE}"
DATA_REGISTERED: HassKey[bool] = HassKey(f"{DOMAIN}_card_registered")


async def async_register_card(hass: HomeAssistant) -> None:
    """Jaa kortti ja lisää se kojelautoihin kerran Home Assistantin käynnistystä kohti."""
    if hass.data.get(DATA_REGISTERED) or hass.http is None or DATA_EXTRA_MODULE_URL not in hass.data:
        return
    if not await hass.async_add_executor_job(CARD_PATH.is_file):
        # Kortti kootaan julkaisuun, eikä se ole mukana lähdekoodissa.
        _LOGGER.error("The dashboard card is missing. Install the integration from a release")
        return
    hass.data[DATA_REGISTERED] = True
    await hass.http.async_register_static_paths([StaticPathConfig(CARD_URL, str(CARD_PATH), False)])
    # Versio osoitteessa saa selaimen hakemaan uuden kortin päivityksen jälkeen.
    version = (await async_get_integration(hass, DOMAIN)).version
    add_extra_js_url(hass, f"{CARD_URL}?v={version}")
