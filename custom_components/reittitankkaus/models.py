"""Yhteiset tietotyypit ja hintalähteen rajapinta."""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime
from typing import Any, Protocol

# GeoJSON-järjestys: (lon, lat).
type Position = tuple[float, float]


class ReittitankkausError(Exception):
    """Odotettu virhe. code on sama kuin kortin AdapterErrorCode."""

    code = "unavailable"


class UpstreamError(ReittitankkausError):
    """Palvelu ei vastannut tai vastaus oli virheellinen."""


class InvalidApiKeyError(ReittitankkausError):
    """OpenRouteService ei hyväksynyt avainta."""

    code = "api_key"


class QuotaError(ReittitankkausError):
    """Avaimen hakuraja on täynnä."""

    code = "quota"


class RouteNotFoundError(ReittitankkausError):
    """Paikkojen välille ei löytynyt reittiä."""

    code = "route_not_found"


class PlaceNotFoundError(ReittitankkausError):
    """Paikkaa ei löytynyt."""

    code = "place_not_found"


@dataclass(frozen=True, slots=True)
class Price:
    """Yhden polttoaineen viimeisin hinta."""

    eur: float
    reported_at: datetime


@dataclass(frozen=True, slots=True)
class Station:
    """Asema ja sen hinnat polttoaineittain."""

    id: str
    name: str
    city: str | None
    lat: float
    lon: float
    prices: dict[str, Price] = field(default_factory=dict)


class PriceProvider(Protocol):
    """Hintalähde. Uusi lähde toteuttaa tämän ja vaihdetaan __init__.py-tiedostossa."""

    label: str

    async def async_fetch(self) -> str:
        """Hae kaikki asemat lähteen omassa muodossa. Virhe on ReittitankkausError."""

    def parse(self, body: str) -> list[Station]:
        """Muunna haettu tai levylle tallennettu vastaus asemiksi. Aja executorissa."""

    def report_url(self, station_id: str) -> str | None:
        """Sivu, jolla hinnan voi ilmoittaa."""


@dataclass(frozen=True, slots=True)
class StationMatch:
    """Asema reitin varrella."""

    station: Station
    price: Price | None
    distance_m: int
    fraction: float

    def as_dict(self) -> dict[str, Any]:
        """Sama muoto kuin kortin StationResult."""
        return {
            "station_id": self.station.id,
            "provider_station_id": self.station.id,
            "name": self.station.name,
            "brand": None,
            "address": None,
            "city": self.station.city,
            "lat": self.station.lat,
            "lon": self.station.lon,
            "price_eur": self.price.eur if self.price else None,
            "reported_at": self.price.reported_at.isoformat() if self.price else None,
            "distance_from_route_m": self.distance_m,
            "route_fraction": self.fraction,
        }


@dataclass(frozen=True, slots=True)
class Place:
    """Haun löytämä paikka."""

    name: str
    position: Position
    detail: str | None = None

    @property
    def label(self) -> str:
        """Nimi ja tarkenne samassa tekstissä."""
        return f"{self.name}, {self.detail}" if self.detail else self.name

    def as_dict(self) -> dict[str, Any]:
        """Sama muoto kuin kortin Place."""
        result: dict[str, Any] = {"name": self.name, "position": list(self.position)}
        if self.detail:
            result["detail"] = self.detail
        return result


@dataclass(frozen=True, slots=True)
class RouteLine:
    """Reitityksen tulos."""

    line: list[Position]
    distance_m: int
    duration_s: int
