"""Paikallinen geometria: etäisyys tieviivasta, viivan harvennus ja pakkaus.

Tason mittakaava lasketaan jokaiselle asemalle erikseen, joten virhe pysyy muutaman
kilometrin etäisyyksillä selvästi alle prosentissa.
"""

from __future__ import annotations

from collections.abc import Iterable, Sequence
from datetime import datetime
from itertools import pairwise
from math import cos, hypot, radians

from .const import MAX_PRICE_AGE, MAX_STATIONS
from .models import Position, Station, StationMatch

M_PER_DEGREE = 111_195.0
SIMPLIFY_M = 10.0
_PRECISION = 100_000


def _to_segment(px: float, py: float, ax: float, ay: float, bx: float, by: float) -> tuple[float, float]:
    """Palauta (etäisyys, kohta 0–1) janalla a–b."""
    dx, dy = bx - ax, by - ay
    length_sq = dx * dx + dy * dy
    t = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / length_sq)) if length_sq else 0.0
    return hypot(px - ax - t * dx, py - ay - t * dy), t


def find_stations(
    stations: Iterable[Station],
    line: Sequence[Position],
    fuel_type: str,
    max_detour_km: float,
    now: datetime,
) -> list[StationMatch]:
    """Asemat viivan varrelta: halvin ensin ja lopuksi asemat ilman tuoretta hintaa.

    Hidas pitkällä viivalla, joten aja executorissa.
    """
    if len(line) < 2:
        return []
    limit = max_detour_km * 1000
    lat_margin = limit / M_PER_DEGREE * 1.01
    lons = [p[0] for p in line]
    lats = [p[1] for p in line]
    south, north = min(lats) - lat_margin, max(lats) + lat_margin
    lon_margin = lat_margin / max(0.01, cos(radians(max(abs(south), abs(north)))))
    west, east = min(lons) - lon_margin, max(lons) + lon_margin

    # Matka viivan alusta jokaiseen pisteeseen.
    travelled = [0.0]
    for (lon1, lat1), (lon2, lat2) in pairwise(line):
        kx = cos(radians((lat1 + lat2) / 2))
        travelled.append(travelled[-1] + hypot((lon2 - lon1) * kx, lat2 - lat1))
    total = travelled[-1]

    matches: list[StationMatch] = []
    for station in stations:
        lon, lat = station.lon, station.lat
        if not (south <= lat <= north and west <= lon <= east):
            continue
        kx = cos(radians(lat)) * M_PER_DEGREE
        best, best_at = float("inf"), 0.0
        for i in range(len(line) - 1):
            lon1, lat1 = line[i]
            lon2, lat2 = line[i + 1]
            # Koko jana on liian kaukana pohjoisessa tai etelässä.
            if min(lat1, lat2) - lat > lat_margin or lat - max(lat1, lat2) > lat_margin:
                continue
            distance, t = _to_segment(
                0,
                0,
                (lon1 - lon) * kx,
                (lat1 - lat) * M_PER_DEGREE,
                (lon2 - lon) * kx,
                (lat2 - lat) * M_PER_DEGREE,
            )
            if distance < best:
                best, best_at = distance, travelled[i] + t * (travelled[i + 1] - travelled[i])
        if best > limit:
            continue
        price = station.prices.get(fuel_type)
        if price and now - price.reported_at > MAX_PRICE_AGE:
            price = None
        matches.append(StationMatch(station, price, round(best), best_at / total if total else 0.0))
    matches.sort(key=lambda m: (m.price is None, m.price.eur if m.price else 0, m.distance_m, m.station.id))
    return matches[:MAX_STATIONS]


def simplify(line: Sequence[Position], tolerance_m: float = SIMPLIFY_M) -> list[Position]:
    """Harvenna viiva (Douglas–Peucker). Viiva poikkeaa alkuperäisestä enintään tolerance_m."""
    if len(line) < 3:
        return list(line)
    kx = cos(radians(sum(p[1] for p in line) / len(line))) * M_PER_DEGREE
    points = [(lon * kx, lat * M_PER_DEGREE) for lon, lat in line]
    keep = {0, len(points) - 1}
    stack = [(0, len(points) - 1)]
    while stack:
        first, last = stack.pop()
        worst, index = tolerance_m, -1
        a, b = points[first], points[last]
        for i in range(first + 1, last):
            distance, _ = _to_segment(*points[i], *a, *b)
            if distance > worst:
                worst, index = distance, i
        if index >= 0:
            keep.add(index)
            stack += [(first, index), (index, last)]
    return [line[i] for i in sorted(keep)]


def encode(line: Iterable[Position]) -> str:
    """Pakkaa viiva tekstiksi (Encoded Polyline, 5 desimaalia)."""
    result: list[str] = []
    previous = (0, 0)
    for lon, lat in line:
        current = (round(lat * _PRECISION), round(lon * _PRECISION))
        for value, before in zip(current, previous, strict=True):
            delta = value - before
            number = ~(delta << 1) if delta < 0 else delta << 1
            while number >= 0x20:
                result.append(chr((0x20 | (number & 0x1F)) + 63))
                number >>= 5
            result.append(chr(number + 63))
        previous = current
    return "".join(result)


def decode(text: str) -> list[Position]:
    """Pura encode-funktion teksti."""
    values: list[int] = []
    number = shift = 0
    for char in text:
        bits = ord(char) - 63
        number |= (bits & 0x1F) << shift
        shift += 5
        if bits < 0x20:
            values.append(~(number >> 1) if number & 1 else number >> 1)
            number = shift = 0
    line: list[Position] = []
    lat = lon = 0
    for dlat, dlon in zip(values[::2], values[1::2], strict=False):
        lat += dlat
        lon += dlon
        line.append((lon / _PRECISION, lat / _PRECISION))
    return line
