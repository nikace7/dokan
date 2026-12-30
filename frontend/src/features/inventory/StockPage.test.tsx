import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { StockPage } from '@/features/inventory/StockPage';
import { clearTokens, setTokens } from '@/lib/auth/tokens';

const fetchMock = vi.fn<typeof fetch>();

function envelope(data: unknown): Response {
  return new Response(
    JSON.stringify({
      data,
      meta: Array.isArray(data)
        ? { count: data.length, page: 1, page_size: 50, total_pages: 1 }
        : null,
      error: null,
    }),
    { status: 200, headers: { 'Content-Type': 'application/json' } },
  );
}

function me(permissions: string[]) {
  return {
    id: 'user-1',
    phone: '9800000000',
    full_name: 'Stock User',
    email: null,
    must_change_password: false,
    is_owner: false,
    permissions,
    plan: { code: 'pro', name: 'Pro', features: {} },
  };
}

const size = (variant: string, name: string, qty: string, isLow = false) => ({
  variant,
  sku: `SHIRT-${name}`,
  size: name,
  color: 'Blue',
  qty_on_hand: qty,
  is_low: isLow,
});

const shirt = {
  id: 'item-1',
  name: 'Oxford Shirt',
  name_np: null,
  image_url: null as string | null,
  qty_on_hand: '8.000',
  stock_status: 'ok',
  sizes: [size('variant-1', 'M', '8.000')],
};

const movement = {
  id: 'movement-1',
  branch: 'branch-1',
  branch_code: 'MAIN',
  variant: 'variant-1',
  variant_sku: 'SHIRT-M',
  type: 'OPENING',
  qty_delta: '10.000',
  balance_after: '10.000',
  note: 'Opening stock',
  business_date_bs: '2083-04-20',
  fiscal_year_bs: '2083-84',
  created_by_name: 'Owner',
  created_at: '2026-08-05T00:00:00Z',
};

function renderPage() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <StockPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function mockBase(permissions: string[], items: (typeof shirt)[] = [shirt]) {
  fetchMock.mockImplementation(async (input, init) => {
    const url = String(input);
    if (url.includes('/v1/auth/me')) return envelope(me(permissions));
    if (url.includes('/v1/inventory/summary')) {
      return envelope({
        total_qty_on_hand: '13.500',
        total_qty_reserved: '3.000',
        total_qty_available: '10.500',
        ...(permissions.includes('pricing.view_cost') ? { stock_value: '1900.00' } : {}),
      });
    }
    if (url.includes('/v1/inventory/items')) return envelope(items);
    if (url.includes('/v1/inventory/levels')) return envelope([]);
    if (url.includes('/v1/inventory/movements')) return envelope([movement]);
    if (url.includes('/v1/branches')) {
      return envelope([{ id: 'branch-1', code: 'MAIN', name: 'Main', is_default: true }]);
    }
    if (url.includes('/v1/pricing/rate-types')) {
      return envelope([{ id: 'retail-1', name: 'Retail', is_default: true, is_active: true }]);
    }
    if (url.includes('/v1/catalog/items')) {
      return envelope([{ id: 'item-1', code: 'SHIRT', name: 'Oxford Shirt', is_active: true }]);
    }
    if (url.includes('/v1/catalog/variants')) {
      return envelope([
        {
          id: 'variant-1',
          item: 'item-1',
          size: 'M',
          color: 'Blue',
          sku: 'SHIRT-M',
          mrp: '1200.00',
          is_active: true,
        },
      ]);
    }
    if (/inventory\/(adjustments|write-offs|opening)/.test(url) && init?.method === 'POST') {
      return envelope({
        ...movement,
        id: 'movement-new',
        ...(JSON.parse(String(init.body)) as object),
      });
    }
    return Promise.reject(new Error(`Unexpected request: ${url}`));
  });
}

async function pickVariant() {
  // Scope to the operation dialog: stock cards are buttons whose names also
  // match the item name, so an unscoped findByRole would see both.
  const dialog = await screen.findByRole('dialog');
  fireEvent.change(within(dialog).getByLabelText('Search items'), { target: { value: 'shirt' } });
  fireEvent.click(await within(dialog).findByRole('button', { name: /Oxford Shirt/ }));
  // The mocked item has exactly one variant, so the picker auto-picks it and
  // the picked chip (name — size / colour) replaces the picker.
  await within(dialog).findByText(/M \/ Blue/);
}

describe('StockPage', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock);
    setTokens({ access: 'access', refresh: 'refresh' });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
    clearTokens();
    localStorage.clear();
  });

  it('shows levels and immutable movements without write controls to a viewer', async () => {
    mockBase(['stock.view']);
    renderPage();

    expect(await screen.findByText('Oxford Shirt')).toBeInTheDocument();
    expect(screen.getAllByText('Opening stock').length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'Adjust stock' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Write off damage' })).not.toBeInTheDocument();
  });

  it('shows tenant-wide on-hand, reserved, and available stock totals', async () => {
    mockBase(['stock.view']);
    renderPage();

    expect(await screen.findByText('Total stock')).toBeInTheDocument();
    expect(screen.getByText('13.5')).toBeInTheDocument();
    expect(screen.getByText('Reserved stock')).toBeInTheDocument();
    expect(screen.getByText('3')).toBeInTheDocument();
    expect(screen.getByText('Available stock')).toBeInTheDocument();
    expect(screen.getByText('10.5')).toBeInTheDocument();
    expect(screen.queryByText('Stock value')).not.toBeInTheDocument();
  });

  it('shows tenant-wide stock value only with cost visibility', async () => {
    mockBase(['stock.view', 'pricing.view_cost']);
    renderPage();

    expect(await screen.findByText('Stock value')).toBeInTheDocument();
    expect(screen.getByText('रू 1,900.00')).toBeInTheDocument();
  });

  it('posts a signed adjustment with a reason', async () => {
    mockBase(['stock.view', 'stock.adjust']);
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Adjust stock' }));
    await pickVariant();
    fireEvent.change(screen.getByLabelText('Quantity change'), { target: { value: '-2' } });
    fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'Corrected recount' } });
    fireEvent.click(screen.getByRole('button', { name: 'Post adjustment' }));

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining('/v1/inventory/adjustments'),
        expect.objectContaining({
          method: 'POST',
          body: expect.stringContaining('Corrected recount'),
        }),
      ),
    );
  });

  it('posts a positive damage write-off', async () => {
    mockBase(['stock.view', 'stock.adjust']);
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Write off damage' }));
    await pickVariant();
    fireEvent.change(screen.getByLabelText('Quantity damaged'), { target: { value: '1' } });
    fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'Water damage' } });
    fireEvent.click(screen.getByRole('button', { name: 'Post write-off' }));

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining('/v1/inventory/write-offs'),
        expect.objectContaining({ method: 'POST', body: expect.stringContaining('Water damage') }),
      ),
    );
  });

  it('shows one card per item with its total, sizes and stock state', async () => {
    mockBase(
      ['stock.view'],
      [
        {
          ...shirt,
          id: 'item-2',
          name: 'Worn Belt',
          qty_on_hand: '0.000',
          stock_status: 'out',
          sizes: [size('variant-2', 'S', '0.000', true)],
        },
        {
          ...shirt,
          qty_on_hand: '14.000',
          stock_status: 'low',
          sizes: [
            size('variant-3', 'M', '12.000'),
            { ...size('variant-4', 'M', '1.000'), color: 'Red' },
            size('variant-5', 'L', '1.000', true),
          ],
        },
      ],
    );
    renderPage();

    const belt = await screen.findByRole('button', { name: /Worn Belt/ });
    expect(belt).toHaveTextContent('Out of stock');
    const card = screen.getByRole('button', { name: /Oxford Shirt/ });
    expect(card).toHaveTextContent('Some sizes low');
    expect(card).toHaveTextContent('14pieces left');
    // Both colours of M share one chip.
    expect(card).toHaveTextContent('M 13L 1');
    expect(card).not.toHaveTextContent('SHIRT-');
  });

  it('asks the server for only the items that ran out', async () => {
    mockBase(['stock.view']);
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Out of stock' }));

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringMatching(/inventory\/items\?.*branch=branch-1&status=out/),
        expect.anything(),
      ),
    );
  });

  async function openUpdate() {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: /Oxford Shirt/ }));
    const dialog = within(await screen.findByRole('dialog'));
    fireEvent.click(dialog.getByRole('button', { name: 'Update M / Blue' }));
    return dialog;
  }

  function postedTo(path: string): unknown {
    const call = fetchMock.mock.calls.find(
      ([url, init]) => String(url).includes(path) && init?.method === 'POST',
    );
    return call ? JSON.parse(String(call[1]?.body)) : undefined;
  }

  it('adds newly arrived stock with its cost from a card', async () => {
    mockBase(['stock.view', 'stock.adjust']);
    const dialog = await openUpdate();

    fireEvent.change(dialog.getByLabelText('How many pieces arrived'), { target: { value: '5' } });
    fireEvent.change(dialog.getByLabelText('Cost price of one (रू)'), { target: { value: '450' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Save' }));

    await waitFor(() =>
      expect(postedTo('/v1/inventory/opening')).toEqual({
        branch: 'branch-1',
        variant: 'variant-1',
        qty: '5',
        unit_cost: '450',
      }),
    );
  });

  it('corrects a count by posting only the difference', async () => {
    mockBase(['stock.view', 'stock.adjust']);
    const dialog = await openUpdate();

    fireEvent.click(dialog.getByRole('button', { name: 'Correct the count' }));
    const count = dialog.getByLabelText('How many are really there');
    fireEvent.change(count, { target: { value: '8' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Save' }));
    expect(dialog.getByRole('alert')).toHaveTextContent('already the count');
    expect(postedTo('/v1/inventory/adjustments')).toBeUndefined();

    fireEvent.change(count, { target: { value: '6' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(postedTo('/v1/inventory/adjustments')).toEqual({
        branch: 'branch-1',
        variant: 'variant-1',
        qty_delta: '-2.000',
        reason: 'Stock count corrected',
      }),
    );
  });

  it('lets a viewer see the sizes but not change them', async () => {
    mockBase(['stock.view']);
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: /Oxford Shirt/ }));
    const dialog = within(await screen.findByRole('dialog'));
    expect(dialog.getByText('M / Blue')).toBeInTheDocument();
    expect(dialog.queryByRole('button', { name: /Update/ })).not.toBeInTheDocument();
  });
});
