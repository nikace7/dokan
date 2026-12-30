"""GET /inventory/items — the stock screen's cards: one row per item."""

from decimal import Decimal
from typing import Any

import pytest

from apps.inventory.tests.test_inventory_api import auth_client, grant, host
from tests.factories import (
    BranchFactory,
    ItemFactory,
    ItemVariantFactory,
    StockLevelFactory,
    TenantFactory,
    UserFactory,
)

pytestmark = pytest.mark.django_db

URL = "/api/v1/inventory/items"


@pytest.fixture
def tenant() -> Any:
    return TenantFactory(slug="shreeganesh")


@pytest.fixture
def branch(tenant: Any) -> Any:
    return BranchFactory(tenant=tenant)


@pytest.fixture
def client(tenant: Any) -> Any:
    user = UserFactory(tenant=tenant)
    grant(tenant, user, "stock.view")
    return auth_client(user)


def stock(tenant: Any, branch: Any, name: str, sizes: dict[str, Any], **item: Any) -> Any:
    """An item with one variant per size; ``None`` means never stocked."""
    row = ItemFactory(tenant=tenant, name=name, **item)
    for size, qty in sizes.items():
        variant = ItemVariantFactory(tenant=tenant, item=row, size=size)
        if qty is not None:
            StockLevelFactory(
                tenant=tenant, branch=branch, variant=variant, qty_on_hand=Decimal(qty)
            )
    return row


def rows(client: Any, **params: str) -> list[dict[str, Any]]:
    response = client.get(URL, params, **host())
    assert response.status_code == 200, response.json()
    data: list[dict[str, Any]] = response.json()["data"]
    return data


def test_requires_stock_view(tenant: Any) -> None:
    user = UserFactory(tenant=tenant)
    grant(tenant, user, "sale.create")
    assert auth_client(user).get(URL, **host()).status_code == 403


def test_one_row_per_item_shortest_first(tenant: Any, branch: Any, client: Any) -> None:
    stock(tenant, branch, "Plenty", {"M": "9", "L": "8"})
    stock(tenant, branch, "Size gone", {"M": "20", "L": "0"})
    stock(tenant, branch, "At reorder", {"M": "3", "L": "9"}, reorder_level=Decimal("3"))
    stock(tenant, branch, "Never stocked", {"M": None})
    stock(tenant, branch, "Unbought size", {"M": "5", "XXL": None})

    data = rows(client)

    assert [(r["name"], r["qty_on_hand"], r["stock_status"]) for r in data] == [
        ("Never stocked", "0.000", "out"),
        ("At reorder", "12.000", "low"),
        ("Size gone", "20.000", "low"),
        ("Unbought size", "5.000", "ok"),
        ("Plenty", "17.000", "ok"),
    ]
    at_reorder = {s["size"]: (s["qty_on_hand"], s["is_low"]) for s in data[1]["sizes"]}
    assert at_reorder == {"M": ("3.000", True), "L": ("9.000", False)}


def test_filters_by_status_search_and_branch(tenant: Any, branch: Any, client: Any) -> None:
    jacket = stock(tenant, branch, "Down Jacket", {"M": "0"})
    stock(tenant, branch, "Oxford Shirt", {"M": "4"})
    other = BranchFactory(tenant=tenant)
    StockLevelFactory(
        tenant=tenant, branch=other, variant=jacket.variants.get(), qty_on_hand=Decimal("7")
    )

    assert [r["name"] for r in rows(client, status="out", branch=str(branch.pk))] == ["Down Jacket"]
    assert rows(client, status="out") == []
    assert [r["qty_on_hand"] for r in rows(client, search="jacket")] == ["7.000"]
    sku = jacket.variants.get().sku
    assert "Down Jacket" in [r["name"] for r in rows(client, search=sku)]


def test_inactive_hidden_unless_it_holds_stock_and_tenants_isolated(
    tenant: Any, branch: Any, client: Any
) -> None:
    stock(tenant, branch, "Retired", {"M": "0"}, is_active=False)
    stock(tenant, branch, "Retired with stock", {"M": "2"}, is_active=False)
    other = TenantFactory(slug="othershop")
    stock(other, BranchFactory(tenant=other), "Not ours", {"M": "2"})

    assert [r["name"] for r in rows(client)] == ["Retired with stock"]


def test_query_count_does_not_grow_with_items(
    tenant: Any, branch: Any, client: Any, django_assert_max_num_queries: Any
) -> None:
    for n in range(8):
        stock(tenant, branch, f"Item {n}", {"M": "1", "L": "2"})
    with django_assert_max_num_queries(12):
        assert len(rows(client)) == 8
