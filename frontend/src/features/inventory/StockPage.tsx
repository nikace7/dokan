import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { HeaderActions } from '@/components/ui/HeaderActions';
import { TableCell } from '@/components/ui/table';
import { useAuth } from '@/features/auth/useAuth';
import { listMovements } from '@/features/inventory/api';
import { OpeningStockDialog } from '@/features/inventory/OpeningStockDialog';
import { StockItemGrid } from '@/features/inventory/StockItemGrid';
import { StockOperationDialog } from '@/features/inventory/StockOperationDialog';
import { StockSummary } from '@/features/inventory/StockSummary';
import { Pagination, QueryError } from '@/features/inventory/ui';
import { ReportTable } from '@/features/reports/ui';
import type { ReportColumn } from '@/features/reports/ui';
import { hasPermission } from '@/lib/permissions';
import { hasPlanFeature } from '@/lib/plans';
import { formatQty } from '@/lib/quantity';
import { cn } from '@/lib/utils';

type Dialog = 'opening' | 'adjustment' | 'write-off' | null;

export function StockPage() {
  const { t } = useTranslation();
  const { user, isRestoring } = useAuth();
  const queryClient = useQueryClient();
  const [movementPage, setMovementPage] = useState(1);
  const [dialog, setDialog] = useState<Dialog>(null);
  const canView = hasPermission(user, 'stock.view');
  const canAdjust = hasPermission(user, 'stock.adjust');
  const canTransfer = hasPlanFeature(user, 'multi_branch');
  const movementsQuery = useQuery({
    queryKey: ['inventory', 'movements', movementPage],
    queryFn: () => listMovements({ page: movementPage }),
    enabled: canView,
  });

  if (isRestoring || !user) {
    return (
      <main className="mx-auto max-w-6xl p-4 text-sm text-muted-foreground">
        {t('common.loading')}
      </main>
    );
  }
  if (!canView) {
    return (
      <main className="mx-auto max-w-6xl p-4">
        <p role="alert">{t('inventory.noPermission')}</p>
      </main>
    );
  }

  const movements = movementsQuery.data?.data ?? [];
  const movementColumns: readonly ReportColumn[] = [
    { header: t('inventory.movements.columns.bsDate') },
    { header: t('inventory.movements.columns.type') },
    { header: t('inventory.movements.columns.sku') },
    { header: t('inventory.movements.columns.branch') },
    { header: t('inventory.movements.columns.change'), className: 'text-right' },
    { header: t('inventory.movements.columns.balance'), className: 'text-right' },
    { header: t('inventory.movements.columns.reasonNote') },
    { header: t('inventory.movements.columns.by') },
  ];
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['inventory', 'summary'] });
    void queryClient.invalidateQueries({ queryKey: ['inventory', 'levels'] });
    void queryClient.invalidateQueries({ queryKey: ['inventory', 'movements'] });
  };
  const posted = () => {
    setDialog(null);
    refresh();
  };

  return (
    <main className="mx-auto max-w-6xl space-y-4 p-4">
      <Card
        titleAs="h1"
        title={t('inventory.stock.title')}
        actions={
          <HeaderActions
            actions={[
              ...(canTransfer ? [{ label: t('nav.transfers'), to: '/stock/transfers' }] : []),
              { label: t('inventory.stock.physicalCounts'), to: '/stock/counts' },
              ...(canAdjust
                ? [
                    { label: t('inventory.stock.adjust'), onSelect: () => setDialog('adjustment') },
                    {
                      label: t('inventory.stock.writeOff'),
                      onSelect: () => setDialog('write-off'),
                    },
                  ]
                : []),
            ]}
          >
            {canAdjust ? (
              <Button size="sm" onClick={() => setDialog('opening')}>
                {t('inventory.stock.addOpening')}
              </Button>
            ) : null}
          </HeaderActions>
        }
      >
        <StockSummary />
        <StockItemGrid canAdjust={canAdjust} onPosted={refresh} />
      </Card>

      <Card title={t('inventory.movements.title')}>
        <p className="mb-3 text-sm text-muted-foreground">{t('inventory.movements.subtitle')}</p>
        {movementsQuery.isFetching ? (
          <p className="py-4 text-sm text-muted-foreground">{t('common.loading')}</p>
        ) : null}
        {movementsQuery.isError ? (
          <QueryError error={movementsQuery.error} fallback={t('inventory.stock.movementsError')} />
        ) : null}
        {movementsQuery.data ? (
          <ReportTable
            columns={movementColumns}
            rows={movements}
            rowKey={(movement) => movement.id}
            empty={t('inventory.movements.empty')}
            renderCells={(movement) => (
              <>
                <TableCell>{movement.business_date_bs}</TableCell>
                <TableCell className="font-medium">
                  {t(`inventory.movements.types.${movement.type}`, { defaultValue: movement.type })}
                </TableCell>
                <TableCell className="text-muted-foreground">{movement.variant_sku}</TableCell>
                <TableCell className="text-muted-foreground">{movement.branch_code}</TableCell>
                <TableCell
                  className={cn(
                    'text-right tabular-nums',
                    Number(movement.qty_delta) < 0 ? 'text-destructive' : 'text-success',
                  )}
                >
                  {formatQty(movement.qty_delta)}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {formatQty(movement.balance_after)}
                </TableCell>
                <TableCell>{movement.note || '—'}</TableCell>
                <TableCell>{movement.created_by_name || t('inventory.system')}</TableCell>
              </>
            )}
            renderCard={(movement) => (
              <div className="text-sm">
                <div className="flex items-start justify-between gap-3">
                  <p className="font-medium">
                    {t(`inventory.movements.types.${movement.type}`, {
                      defaultValue: movement.type,
                    })}
                  </p>
                  <p
                    className={cn(
                      'shrink-0 font-medium tabular-nums',
                      Number(movement.qty_delta) < 0 ? 'text-destructive' : 'text-success',
                    )}
                  >
                    {formatQty(movement.qty_delta)}
                  </p>
                </div>
                <p className="text-muted-foreground">
                  {movement.business_date_bs} · {movement.variant_sku} · {movement.branch_code}
                </p>
                <p className="text-muted-foreground">
                  {t('inventory.movements.balance', { qty: formatQty(movement.balance_after) })} ·{' '}
                  {movement.note || '—'} · {movement.created_by_name || t('inventory.system')}
                </p>
              </div>
            )}
          />
        ) : null}
        <Pagination
          meta={movementsQuery.data?.meta}
          page={movementPage}
          setPage={setMovementPage}
        />
      </Card>

      {dialog === 'opening' ? (
        <OpeningStockDialog onClose={() => setDialog(null)} onPosted={posted} />
      ) : null}
      {dialog === 'adjustment' || dialog === 'write-off' ? (
        <StockOperationDialog kind={dialog} onClose={() => setDialog(null)} onPosted={posted} />
      ) : null}
    </main>
  );
}
