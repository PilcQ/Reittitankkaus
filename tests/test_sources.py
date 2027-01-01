"""Litrahinta, reititys ja paikkahaku."""

from __future__ import annotations

from datetime import UTC, datetime
import json

import aiohttp
from homeassistant.core import HomeAssistant
import pytest

from custom_components.reittitankkaus.heigit import ROUTE_URL, HeigitClient, parse_places
from custom_components.reittitankkaus.litrahinta import FEED_URL, LitrahintaPriceProvider, parse_feed
from custom_components.reittitankkaus.models import (
    InvalidApiKeyError,
    Price,
    QuotaError,
    RouteNotFoundError,
    UpstreamError,
)

from .conftest import FEED, PLACES


def test_feed_units_and_missing_values() -> None:
    stations = parse_feed(FEED)
    assert [s.id for s in stations] == ["1", "2", "3", "4", "5"]
    at = datetime.fromtimestamp(1797900000, UTC)
    assert stations[1].prices == {"95E10": Price(1.849, at), "Diesel": Price(1.759, at)}
    assert stations[3].prices == {}


@pytest.mark.parametrize(
    "body",
    [b"<html>", b"[]", b'{"stations": []}', b'{"fields": ["id"], "stations": [[1]]}',
     json.dumps(json.loads(FEED) | {"stations": []}).encode()],
)  # fmt: skip
def test_changed_feed_is_an_error(body: bytes) -> None:
    with pytest.raises(UpstreamError):
        parse_feed(body)


@pytest.mark.parametrize("kwargs", [{"status": 503}, {"exc": aiohttp.ClientError()}, {"exc": TimeoutError()}])
async def test_feed_down(hass: HomeAssistant, aioclient_mock, kwargs) -> None:
    aioclient_mock.get(FEED_URL, **kwargs)
    with pytest.raises(UpstreamError):
        await LitrahintaPriceProvider(hass).async_fetch()


def test_bad_row_does_not_lose_the_others() -> None:
    feed = json.loads(FEED)
    time = feed["fields"].index("t95")
    feed["stations"][1][time] = 10**20
    feed["stations"].append(None)
    stations = parse_feed(json.dumps(feed))
    assert [s.id for s in stations] == ["1", "2", "3", "4", "5"]
    assert set(stations[1].prices) == {"Diesel"}


async def test_route(hass: HomeAssistant, sources) -> None:
    route = await HeigitClient(hass, "k").async_route((24.9, 60.2), (24.9, 60.8))
    # Suoralla oleva välipiste harventuu pois.
    assert route.line == [(24.9, 60.2), (24.9, 60.8)]
    assert (route.distance_m, route.duration_s) == (61234, 2700)
    _, _, body, headers = sources.mock_calls[0]
    assert body == {"coordinates": [[24.9, 60.2], [24.9, 60.8]], "instructions": False}
    assert headers["Authorization"] == "k"


@pytest.mark.parametrize(
    ("status", "body", "error", "reauth"),
    [
        (404, {"error": {"code": 2010}}, RouteNotFoundError, 0),
        (400, {"error": {"code": 2004}}, UpstreamError, 0),
        (401, {}, InvalidApiKeyError, 1),
        (403, {"error": "Access to this API has been disallowed"}, InvalidApiKeyError, 1),
        (403, {"error": "Quota exceeded"}, QuotaError, 0),
        (429, {"error": "Rate limit exceeded"}, QuotaError, 0),
        (502, {}, UpstreamError, 0),
        (200, {"features": []}, UpstreamError, 0),
    ],
)
async def test_route_errors(hass: HomeAssistant, aioclient_mock, status, body, error, reauth) -> None:
    rejected = []
    aioclient_mock.post(ROUTE_URL, status=status, json=body)
    with pytest.raises(error) as caught:
        await HeigitClient(hass, "salainen", lambda: rejected.append(1)).async_route((24, 60), (25, 61))
    assert len(rejected) == reauth
    assert "salainen" not in str(caught.value)


def test_places() -> None:
    def feature(coordinates, **properties):
        return {"geometry": {"coordinates": coordinates}, "properties": properties}

    at = [25.66, 60.98]
    places = parse_places(
        json.dumps(
            {
                "features": [
                    feature(at, name="Lahti", city="Lahti", county="Päijät-Häme"),
                    feature(at, name="Kahvila", street="Testitie", housenumber="1", city="Lahti"),
                    feature(at, street="Testitie", housenumber="2", district="Keskusta", city="Lahti"),
                    feature(at, name="Testitie", city="Lahti"),
                    feature([25.67, 60.99], name="Testitie", city="Lahti"),
                    feature(at, city="Lahti"),
                    feature(None, name="Rikki"),
                ]
            }
        ).encode()
    )
    assert [p.label for p in places] == [
        "Lahti",
        "Kahvila, Testitie 1, Lahti",
        "Testitie 2, Keskusta, Lahti",
        "Testitie, Lahti",
    ]


async def test_place_search_is_limited_to_finland(hass: HomeAssistant, sources) -> None:
    await HeigitClient(hass, "k").async_search_places("a & b")
    url = sources.mock_calls[0][1]
    assert (url.query["q"], url.query["countrycode"]) == ("a & b", "FI")
    sources.clear_requests()
    sources.get(PLACES, text="<html>")
    with pytest.raises(UpstreamError):
        await HeigitClient(hass, "k").async_search_places("x")
