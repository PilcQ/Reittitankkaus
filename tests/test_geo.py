"""Etäisyydet, järjestys ja viivan pakkaus."""

from __future__ import annotations

from datetime import timedelta
from math import cos, radians, sin

import pytest

from custom_components.reittitankkaus.geo import M_PER_DEGREE, decode, encode, find_stations, simplify
from custom_components.reittitankkaus.models import Price, Station

from .conftest import NOW

NORTH = [(24.9, 60.2), (24.9, 60.8)]


def station(id_: str, lon: float, lat: float, eur: float | None = 1.8, age_days: float = 0) -> Station:
    prices = {} if eur is None else {"95E10": Price(eur, NOW - timedelta(days=age_days))}
    return Station(id_, id_, None, lat, lon, prices)


def test_distance_and_fraction() -> None:
    [match] = find_stations([station("a", 24.92, 60.5)], NORTH, "95E10", 2, NOW)
    assert match.distance_m == pytest.approx(0.02 * M_PER_DEGREE * cos(radians(60.5)), abs=3)
    assert match.fraction == pytest.approx(0.5, abs=1e-3)


def test_limit_is_the_nearest_point_also_past_the_ends() -> None:
    beyond = station("a", 24.9, 60.8 + 1500 / M_PER_DEGREE)
    assert find_stations([beyond], NORTH, "95E10", 1, NOW) == []
    [match] = find_stations([beyond], NORTH, "95E10", 2, NOW)
    assert (match.distance_m, match.fraction) == (1500, 1)


def test_long_east_west_segment() -> None:
    [match] = find_stations([station("a", 27, 65.01)], [(24, 65), (30, 65)], "95E10", 2, NOW)
    assert match.distance_m == pytest.approx(0.01 * M_PER_DEGREE, abs=5)
    assert match.fraction == pytest.approx(0.5, abs=0.01)


def test_order_and_old_prices() -> None:
    stations = [
        station("ilman", 24.9, 60.3, None),
        station("vanha", 24.91, 60.4, 1.2, age_days=31),
        station("kallis", 24.9, 60.5, 1.9),
        station("sama-kaukana", 24.91, 60.6, 1.7),
        station("sama-lähellä", 24.9, 60.6, 1.7, age_days=29),
    ]
    matches = find_stations(stations, NORTH, "95E10", 2, NOW)
    assert [m.station.id for m in matches] == ["sama-lähellä", "sama-kaukana", "kallis", "ilman", "vanha"]
    assert matches[-1].price is None
    assert all(m.price is None for m in find_stations(stations, NORTH, "Diesel", 2, NOW))


def test_encode_known_value_and_round_trip() -> None:
    # Esimerkki Googlen Encoded Polyline -kuvauksesta.
    line = [(-120.2, 38.5), (-120.95, 40.7), (-126.453, 43.252)]
    assert encode(line) == "_p~iF~ps|U_ulLnnqC_mqNvxq`@"
    assert decode(encode(line)) == line
    assert decode("") == []


def test_simplify_keeps_shape() -> None:
    line = [(24 + i / 5000, 60 + sin(i / 60) / 50) for i in range(5000)]
    short = simplify(line)
    assert len(short) < 600
    assert (short[0], short[-1]) == (line[0], line[-1])
    sample = [station(str(i), *line[i]) for i in range(0, 5000, 97)]
    matches = find_stations(sample, short, "95E10", 1, NOW)
    assert len(matches) == len(sample)
    assert max(m.distance_m for m in matches) <= 11
