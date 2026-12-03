import { useState } from 'react';
import { ChevronLeftIcon, ChevronRightIcon } from '@/components/icons';
import { Button } from './components/ui/button';

/** Lines of a list on one page of Transactions, so nobody scrolls through a year of videos. */
export const PAGE_SIZE = 7;

/** The `page` of `list` on screen (newest first, as the list comes), and how many pages there are. */
export function usePages<T>(list: readonly T[] | null | undefined, size = PAGE_SIZE) {
  const [wanted, setPage] = useState(0);
  const pages = Math.max(1, Math.ceil((list?.length ?? 0) / size));
  // A list that got shorter (an invoice gone) never leaves the page past its end.
  const page = Math.min(wanted, pages - 1);
  return { shown: list?.slice(page * size, page * size + size) ?? [], page, pages, setPage };
}

export function Pager({ page, pages, onPage }: { page: number; pages: number; onPage: (page: number) => void }) {
  if (pages < 2) return null;
  return <nav aria-label="Pages" className="flex items-center justify-between gap-3 pt-2">
    <Button variant="secondary" size="sm" disabled={page === 0} onClick={() => onPage(page - 1)}>
      <ChevronLeftIcon aria-hidden="true" className="size-4" /> Previous
    </Button>
    <span className="text-sm text-muted-foreground tabular-nums" aria-live="polite">Page {page + 1} of {pages}</span>
    <Button variant="secondary" size="sm" disabled={page >= pages - 1} onClick={() => onPage(page + 1)}>
      Next <ChevronRightIcon aria-hidden="true" className="size-4" />
    </Button>
  </nav>;
}
