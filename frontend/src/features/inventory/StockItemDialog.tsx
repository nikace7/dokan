import { useState } from 'react';
import type { FormEvent } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/ui/Button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/Input';
import { postAdjustment, postOpeningStock } from '@/features/inventory/api';
import type { ItemStock, SizeStock } from '@/features/inventory/api';
import { ApiError } from '@/lib/api/client';
import { formatQty } from '@/lib/quantity';
import { cn } from '@/lib/utils';

interface StockItemDialogProps {
  item: ItemStock;
  branchId: string | null;
  canAdjust: boolean;
  onClose: () => void;
  onPosted: () => void;
}

/** Every size of one garment as a bar, each with its own quick update. */
export function StockItemDialog({
  item,
  branchId,
  canAdjust,
  onClose,
  onPosted,
}: StockItemDialogProps) {
  const { t } = useTranslation();
  const [editing, setEditing] = useState<string | null>(null);
  const most = Math.max(1, ...item.sizes.map((size) => Number(size.qty_on_hand)));

  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent
        className="max-h-[90dvh] max-w-md overflow-y-auto"
        aria-describedby={undefined}
      >
        <DialogHeader>
          <DialogTitle>{item.name}</DialogTitle>
        </DialogHeader>
        <ul className="divide-y">
          {item.sizes.map((size) => {
            const qty = Number(size.qty_on_hand);
            const label = sizeLabel(size);
            return (
              <li key={size.variant} className="py-3">
                <div className="flex items-center gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex justify-between gap-2 text-sm">
                      <span className="truncate font-medium">{label}</span>
                      <span
                        className={cn('font-semibold tabular-nums', qty <= 0 && 'text-destructive')}
                      >
                        {formatQty(size.qty_on_hand)}
                      </span>
                    </div>
                    <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-muted" aria-hidden>
                      <div
                        className={cn(
                          'h-full rounded-full',
                          size.is_low ? 'bg-warning' : 'bg-success',
                        )}
                        style={{ width: `${(qty / most) * 100}%` }}
                      />
                    </div>
                  </div>
                  {canAdjust && editing !== size.variant ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      aria-label={t('inventory.stock.updateSize', { size: label })}
                      onClick={() => setEditing(size.variant)}
                    >
                      {t('inventory.stock.update')}
                    </Button>
                  ) : null}
                </div>
                {editing === size.variant ? (
                  <StockUpdateForm
                    size={size}
                    branchId={branchId}
                    onCancel={() => setEditing(null)}
                    onSaved={() => {
                      setEditing(null);
                      onPosted();
                    }}
                  />
                ) : null}
              </li>
            );
          })}
        </ul>
      </DialogContent>
    </Dialog>
  );
}

function sizeLabel(size: SizeStock): string {
  return [size.size, size.color].filter(Boolean).join(' / ');
}

interface StockUpdateFormProps {
  size: SizeStock;
  branchId: string | null;
  onCancel: () => void;
  onSaved: () => void;
}

/**
 * New stock carries its cost price so the average cost stays right; a
 * correction asks for the real count and posts only the difference.
 */
function StockUpdateForm({ size, branchId, onCancel, onSaved }: StockUpdateFormProps) {
  const { t } = useTranslation();
  const [isArrival, setIsArrival] = useState(true);
  const [qty, setQty] = useState('');
  const [cost, setCost] = useState('');
  const [reason, setReason] = useState(t('inventory.stock.correctedReason'));
  const [error, setError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: (branch: string) => {
      const target = { branch, variant: size.variant };
      return isArrival
        ? postOpeningStock({ ...target, qty: qty.trim(), unit_cost: cost.trim() })
        : postAdjustment({
            ...target,
            qty_delta: (Number(qty) - Number(size.qty_on_hand)).toFixed(3),
            reason: reason.trim(),
          });
    },
    onSuccess: onSaved,
    onError: (err) =>
      setError(err instanceof ApiError ? err.message : t('inventory.operation.postError')),
  });

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    const amount = Number(qty);
    if (!branchId) return setError(t('inventory.operation.selectBranch'));
    if (!qty.trim() || !Number.isFinite(amount) || amount < 0) {
      return setError(t('inventory.stock.badNumber'));
    }
    if (isArrival && amount === 0) return setError(t('inventory.operation.qtyPositive'));
    if (!isArrival && amount === Number(size.qty_on_hand)) {
      return setError(t('inventory.stock.countSame'));
    }
    mutation.mutate(branchId);
  };

  const choose = (arrival: boolean) => {
    setIsArrival(arrival);
    setQty('');
    setError(null);
  };

  return (
    <form onSubmit={onSubmit} className="mt-3 flex flex-col gap-3 rounded-lg bg-muted/40 p-3">
      <div className="grid grid-cols-2 gap-2">
        {[true, false].map((arrival) => (
          <Button
            key={String(arrival)}
            type="button"
            size="sm"
            variant={isArrival === arrival ? 'primary' : 'secondary'}
            aria-pressed={isArrival === arrival}
            onClick={() => choose(arrival)}
          >
            {arrival ? t('inventory.stock.newArrived') : t('inventory.stock.fixCount')}
          </Button>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">
        {t('inventory.stock.nowInStock', { qty: formatQty(size.qty_on_hand) })}
      </p>
      <Input
        label={isArrival ? t('inventory.stock.howMany') : t('inventory.stock.actualCount')}
        value={qty}
        onChange={(event) => setQty(event.target.value)}
        inputMode="decimal"
        required
        autoFocus
      />
      {isArrival ? (
        <Input
          label={t('inventory.stock.costEach')}
          value={cost}
          onChange={(event) => setCost(event.target.value)}
          inputMode="decimal"
          required
        />
      ) : (
        <Input
          label={t('inventory.operation.reason')}
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          maxLength={500}
          required
        />
      )}
      {error ? (
        <p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <div className="flex justify-end gap-2">
        <Button type="button" size="sm" variant="secondary" onClick={onCancel}>
          {t('common.cancel')}
        </Button>
        <Button type="submit" size="sm" disabled={mutation.isPending}>
          {mutation.isPending ? t('inventory.posting') : t('inventory.stock.save')}
        </Button>
      </div>
    </form>
  );
}
