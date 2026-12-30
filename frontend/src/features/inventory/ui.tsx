import { useTranslation } from 'react-i18next';

import { Button } from '@/components/ui/Button';

/**
 * Native `<select>` styling on the design-system tokens — mirrors the Input
 * primitive so form rows line up. Kept as a plain class string because the
 * Radix select would change the option/keyboard semantics these screens
 * (and their tests) rely on. Local copy: features do not share files.
 */
export const selectClasses = [
  'h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm',
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
  'disabled:cursor-not-allowed disabled:opacity-50',
].join(' ');

/** Compact inline input for table/card cells (quantities, notes). */
export const cellInputClasses = [
  'h-9 rounded-md border border-input bg-background px-2 py-1 text-sm shadow-sm',
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
].join(' ');

export function QueryError({ error, fallback }: { error: unknown; fallback: string }) {
  return (
    <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
      {error instanceof Error ? error.message : fallback}
    </p>
  );
}

interface PaginationProps {
  meta: { count: number; page: number; total_pages: number } | null | undefined;
  page: number;
  setPage: (page: number | ((current: number) => number)) => void;
}

export function Pagination({ meta, page, setPage }: PaginationProps) {
  const { t } = useTranslation();
  if (!meta || meta.total_pages <= 1) return null;
  return (
    <div className="mt-4 flex items-center justify-between text-sm">
      <span className="text-muted-foreground">
        {t('reports.pageInfo', { page: meta.page, pages: meta.total_pages, count: meta.count })}
      </span>
      <div className="flex gap-2">
        <Button
          variant="secondary"
          size="sm"
          disabled={page <= 1}
          onClick={() => setPage((current) => current - 1)}
        >
          {t('common.previous')}
        </Button>
        <Button
          variant="secondary"
          size="sm"
          disabled={meta.page >= meta.total_pages}
          onClick={() => setPage((current) => current + 1)}
        >
          {t('common.next')}
        </Button>
      </div>
    </div>
  );
}
