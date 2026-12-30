import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { PackageSearch } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { Input } from '@/components/ui/Input';
import { ItemImage } from '@/features/catalog/ui';
import { listItemStock } from '@/features/inventory/api';
import type { ItemStock, SizeStock, StockStatus } from '@/features/inventory/api';
import { StockItemDialog } from '@/features/inventory/StockItemDialog';
import { Pagination, QueryError } from '@/features/inventory/ui';
import { useWorkspace } from '@/features/settings/useWorkspace';
import { formatQty } from '@/lib/quantity';
import { useDebounced } from '@/lib/useDebounced';
import { cn } from '@/lib/utils';

const MAX_SIZE_CHIPS = 6;

interface StockItemGridProps {
  canAdjust: boolean;
  /** Fires after a stock change is saved. */
  onPosted: () => void;
}

/** Stock as catalog-style photo cards, one per garment, shortest stock first. */
export function StockItemGrid({ canAdjust, onPosted }: StockItemGridProps) {
  const { t } = useTranslation();
  const workspace = useWorkspace();
  const [search, setSearch] = useState('');
  const term = useDebounced(search);
  const [status, setStatus] = useState<StockStatus | undefined>(undefined);
  const [page, setPage] = useState(1);
  const [openId, setOpenId] = useState<string | null>(null);

  const branch = workspace.branchId ?? undefined;
  const query = useQuery({
    queryKey: ['inventory', 'levels', 'items', branch, status, term, page],
    queryFn: () => listItemStock({ branch, status, search: term || undefined, page }),
    enabled: !workspace.isLoading,
    placeholderData: keepPreviousData,
  });
  const items = query.data?.data ?? [];
  const openItem = items.find((item) => item.id === openId);
  const branchName = workspace.branches.find((b) => b.id === branch)?.name;
  const filters: { value: StockStatus | undefined; label: string }[] = [
    { value: undefined, label: t('inventory.stock.all') },
    { value: 'out', label: t('inventory.stock.outOfStock') },
    { value: 'low', label: t('inventory.stock.lowOnly') },
  ];

  return (
    <>
      <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center">
        <Input
          aria-label={t('inventory.stock.searchAria')}
          value={search}
          onChange={(event) => {
            setSearch(event.target.value);
            setPage(1);
          }}
          placeholder={t('inventory.stock.searchPlaceholder')}
          className="sm:max-w-sm"
        />
        <div role="group" aria-label={t('inventory.stock.filterLabel')} className="flex gap-2">
          {filters.map(({ value, label }) => (
            <Button
              key={label}
              size="sm"
              variant={status === value ? 'primary' : 'secondary'}
              aria-pressed={status === value}
              onClick={() => {
                setStatus(value);
                setPage(1);
              }}
            >
              {label}
            </Button>
          ))}
        </div>
      </div>
      {workspace.branches.length > 1 && branchName ? (
        <p className="mb-3 text-sm text-muted-foreground">
          {t('inventory.stock.branchNote', { branch: branchName })}
        </p>
      ) : null}

      {query.isError ? (
        <QueryError error={query.error} fallback={t('inventory.stock.levelsError')} />
      ) : query.isPending ? (
        <p className="py-4 text-sm text-muted-foreground">{t('common.loading')}</p>
      ) : items.length === 0 ? (
        <EmptyState
          icon={PackageSearch}
          title={
            term || status ? t('inventory.stock.emptyFiltered') : t('inventory.stock.emptyLevels')
          }
        />
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {items.map((item) => (
            <li key={item.id}>
              <StockItemCard item={item} onOpen={() => setOpenId(item.id)} />
            </li>
          ))}
        </ul>
      )}
      <Pagination meta={query.data?.meta} page={page} setPage={setPage} />

      {openItem ? (
        <StockItemDialog
          item={openItem}
          branchId={workspace.branchId}
          canAdjust={canAdjust}
          onClose={() => setOpenId(null)}
          onPosted={onPosted}
        />
      ) : null}
    </>
  );
}

function StockItemCard({ item, onOpen }: { item: ItemStock; onOpen: () => void }) {
  const { t } = useTranslation();
  const sizes = bySize(item.sizes);
  const hidden = sizes.length - MAX_SIZE_CHIPS;
  const isOut = item.stock_status === 'out';
  return (
    <button
      type="button"
      onClick={onOpen}
      className={cn(
        'group flex h-full w-full flex-col overflow-hidden rounded-xl border bg-card text-left shadow-card transition-shadow',
        'hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        isOut && 'border-destructive/60',
        item.stock_status === 'low' && 'border-warning/60',
      )}
    >
      <span className="relative block w-full overflow-hidden">
        <ItemImage
          imageUrl={item.image_url}
          alt=""
          className={cn(
            'aspect-square h-auto w-full rounded-none border-0 transition-transform duration-300 group-hover:scale-105',
            isOut && 'opacity-60',
          )}
        />
        {item.stock_status !== 'ok' ? (
          <Badge
            variant={isOut ? 'destructive' : 'warning'}
            className="absolute left-2 top-2 shadow-sm"
          >
            {isOut ? t('inventory.stock.outOfStock') : t('inventory.stock.someLow')}
          </Badge>
        ) : null}
      </span>
      <span className="flex w-full flex-1 flex-col gap-1 p-3">
        <span className="line-clamp-2 text-sm font-medium">{item.name}</span>
        <span className="flex items-baseline gap-1.5">
          <span className={cn('text-2xl font-bold tabular-nums', isOut && 'text-destructive')}>
            {formatQty(item.qty_on_hand)}
          </span>
          <span className="text-xs text-muted-foreground">{t('inventory.stock.pieces')}</span>
        </span>
        <span className="flex flex-wrap gap-1 pt-1">
          {sizes.slice(0, MAX_SIZE_CHIPS).map(({ size, qty, isLow }) => (
            <span
              key={size}
              className={cn(
                'rounded border px-1.5 py-0.5 text-xs tabular-nums',
                qty <= 0
                  ? 'border-destructive/40 bg-destructive/10 text-destructive'
                  : isLow
                    ? 'border-warning/50 bg-warning/10'
                    : 'bg-muted/50',
              )}
            >
              {size} <span className="font-semibold">{formatQty(String(qty))}</span>
            </span>
          ))}
          {hidden > 0 ? (
            <span className="px-1 py-0.5 text-xs text-muted-foreground">
              {t('inventory.stock.moreSizes', { count: hidden })}
            </span>
          ) : null}
        </span>
      </span>
    </button>
  );
}

/** Colours of the same size share one chip; the dialog splits them out. */
function bySize(sizes: SizeStock[]): { size: string; qty: number; isLow: boolean }[] {
  const totals = new Map<string, { qty: number; isLow: boolean }>();
  for (const row of sizes) {
    const seen = totals.get(row.size);
    totals.set(row.size, {
      qty: (seen?.qty ?? 0) + Number(row.qty_on_hand),
      isLow: (seen?.isLow ?? false) || row.is_low,
    });
  }
  return [...totals].map(([size, total]) => ({ size, ...total }));
}
