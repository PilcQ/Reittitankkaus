"""Vakiot."""

from __future__ import annotations

from datetime import timedelta

DOMAIN = "reittitankkaus"

SUBENTRY_ROUTE = "route"

CONF_DEFAULT_ROUTE = "default_route"
CONF_DESTINATION = "destination"
CONF_DESTINATION_NAME = "destination_name"
CONF_DISTANCE_M = "distance_m"
CONF_DURATION_S = "duration_s"
CONF_FUEL_TYPE = "fuel_type"
CONF_LINE = "line"
CONF_MAX_DETOUR_KM = "max_detour_km"
CONF_ORIGIN = "origin"
CONF_ORIGIN_NAME = "origin_name"

FUEL_TYPES = ("95E10", "98E5", "Diesel")
DEFAULT_FUEL_TYPE = "95E10"
DEFAULT_DETOUR_KM = 2.0
MIN_DETOUR_KM = 0.5
MAX_DETOUR_KM = 20.0

# Samat rajat kuin web-sovelluksen tietokantahaussa.
MAX_PRICE_AGE = timedelta(days=30)
MAX_STATIONS = 100
MAX_LINE_POINTS = 50_000

UPDATE_INTERVAL = timedelta(hours=1)
# Epäonnistunut haku uusitaan ensin nopeasti ja sitten harvemmin, enintään tunnin välein.
RETRY_INTERVAL = timedelta(minutes=5)
# Käsin pyydetty päivitys ei hae hintoja tätä useammin.
MIN_FETCH_INTERVAL = timedelta(minutes=2)

SIGNAL_PRICES_UPDATED = f"{DOMAIN}_prices_updated"
