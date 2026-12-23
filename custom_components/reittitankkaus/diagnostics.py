"""Vianmääritystiedot ilman avainta, nimiä, paikkoja tai muuta, mikä kertoo missä käyttäjä liikkuu."""

from __future__ import annotations

from typing import Any

from homeassistant.core import HomeAssistant

from .coordinator import ReittitankkausConfigEntry


async def async_get_config_entry_diagnostics(
    hass: HomeAssistant, entry: ReittitankkausConfigEntry
) -> dict[str, Any]:
    """Vain määriä ja asetuksia."""
    coordinator = entry.runtime_data
    cache = coordinator.cache
    return {
        "price_source": coordinator.provider.label,
        "last_update_success": coordinator.last_update_success,
        "last_error": coordinator.last_error,
        "prices_fetched_at": cache.fetched_at.isoformat() if cache.fetched_at else None,
        "stations": len(cache.stations),
        "stations_with_price": sum(bool(s.prices) for s in cache.stations),
        "routes": [
            {
                "line_points": len(route.line),
                "fuel_type": route.fuel_type,
                "max_detour_km": route.max_detour_km,
                "stations": len(matches := (coordinator.data or {}).get(route.id, [])),
                "stations_with_price": sum(m.price is not None for m in matches),
            }
            for route in coordinator.routes.values()
        ],
    }
