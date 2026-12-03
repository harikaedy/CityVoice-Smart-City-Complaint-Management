"""Share links: owner-only create/revoke, and a public view that returns
exactly the allowed fields."""

from tests.helpers import ADMIN_EMAIL, API, DESCRIPTION, file_complaint, sign_in

PUBLIC_FIELDS = {
    "ticketId",
    "category",
    "department",
    "urgency",
    "status",
    "statusHistory",
    "areaName",
    "createdAt",
}


async def _owner_with_complaint(make_client):
    owner = make_client()
    await sign_in(owner, "owner@example.com")
    complaint = await file_complaint(
        owner,
        photoUrl="https://example.com/photo.jpg",
        coordinates={"lat": 13.0213, "lng": 80.2231},
        locationSource="gps",
    )
    return owner, complaint


async def test_owner_creates_link_and_gets_the_same_one_again(make_client, ai) -> None:
    owner, complaint = await _owner_with_complaint(make_client)
    url = f"{API}/complaints/{complaint['ticketId']}/share"
    first = await owner.post(url)
    assert first.status_code == 200, first.text
    assert set(first.json()) == {"token", "createdAt"}
    assert len(first.json()["token"]) == 22  # 128 random bits, URL-safe

    again = await owner.post(url)
    assert again.json() == first.json()
    # Lower-case ticket IDs are accepted, like everywhere else.
    lower = await owner.post(f"{API}/complaints/{complaint['ticketId'].lower()}/share")
    assert lower.json()["token"] == first.json()["token"]


async def test_public_view_returns_only_allowed_fields(make_client, ai) -> None:
    owner, complaint = await _owner_with_complaint(make_client)
    token = (await owner.post(f"{API}/complaints/{complaint['ticketId']}/share")).json()["token"]

    stranger = make_client()  # not signed in
    response = await stranger.get(f"{API}/share/{token}")
    assert response.status_code == 200, response.text
    body = response.json()
    assert set(body) == PUBLIC_FIELDS
    assert body["ticketId"] == complaint["ticketId"]
    assert body["areaName"] == "Saidapet, Chennai"
    assert body["statusHistory"] == complaint["statusHistory"]

    raw = response.text
    for secret in (
        DESCRIPTION,
        complaint["aiSummary"],
        "owner@example.com",
        "photo.jpg",
        "13.0213",
        "80.2231",
        "Jones Road",  # the free-text location
    ):
        assert secret not in raw


async def test_only_the_owner_can_create_or_revoke(make_client, ai) -> None:
    owner, complaint = await _owner_with_complaint(make_client)
    url = f"{API}/complaints/{complaint['ticketId']}/share"

    other = make_client()
    await sign_in(other, "other@example.com")
    admin = make_client()
    await sign_in(admin, ADMIN_EMAIL)
    for caller in (other, admin):
        assert (await caller.post(url)).status_code == 404
        assert (await caller.delete(url)).status_code == 404

    anonymous = make_client()
    assert (await anonymous.post(url)).status_code == 401
    assert (await owner.post(f"{API}/complaints/CV-9999/share")).status_code == 404


async def test_revoke_kills_the_link_and_a_new_one_differs(make_client, ai) -> None:
    owner, complaint = await _owner_with_complaint(make_client)
    url = f"{API}/complaints/{complaint['ticketId']}/share"
    token = (await owner.post(url)).json()["token"]

    revoked = await owner.delete(url)
    assert revoked.status_code == 204
    public = make_client()
    gone = await public.get(f"{API}/share/{token}")
    assert gone.status_code == 404
    assert gone.json()["code"] == "NOT_FOUND"

    # Revoking twice is harmless; a new link gets a new token.
    assert (await owner.delete(url)).status_code == 204
    fresh = (await owner.post(url)).json()["token"]
    assert fresh != token
    assert (await public.get(f"{API}/share/{fresh}")).status_code == 200
    assert (await public.get(f"{API}/share/{token}")).status_code == 404


async def test_unknown_token_is_404(client) -> None:
    response = await client.get(f"{API}/share/does-not-exist")
    assert response.status_code == 404
