import { GiftIcon, HistoryIcon, Link2Icon, PlusIcon, ReceiptTextIcon, SettingsIcon, WalletIcon, type Icon } from '@/components/icons';

/**
 * Everything the person can be looking at: making creatives, making a smart link (open signed out too) or their smart links, or one
 * page of their account.
 */
export type AccountPage = 'create' | 'links' | 'my-links' | 'history' | 'transactions' | 'settings';

/** Every page but Create has its own address, so a refresh or a shared link comes back to it; Create is at the root. */
export const PAGE_PATHS: Partial<Record<AccountPage, string>> = {
  links: '/smart-links', 'my-links': '/my-smart-links', history: '/media', transactions: '/transactions', settings: '/settings',
};
/** What the browser tab (and a search result) calls each page. */
export const PAGE_TITLES: Record<AccountPage, string> = {
  create: 'mumoo — Music Videos', links: 'Free Music Smart Links for Spotify, Apple Music & YouTube | mumoo', 'my-links': 'My Smart Links · mumoo',
  history: 'Media · mumoo', transactions: 'Transactions · mumoo', settings: 'Settings · mumoo',
};
/** Media's second tab, Your uploads. */
export const UPLOADS_PATH = '/media/uploads';
/** Transactions' second tab, Invoices. `/invoices`, the address our receipts link to, opens it too. */
export const INVOICES_PATH = '/transactions/invoices';
const OLD_INVOICES_PATH = '/invoices';
const clean = (path: string) => path.replace(/\/+$/, '');
export const pageAt = (path: string): AccountPage => clean(path) === UPLOADS_PATH ? 'history'
  : invoicesAt(path) ? 'transactions'
  : (Object.entries(PAGE_PATHS).find(([, at]) => at === clean(path))?.[0] as AccountPage | undefined) ?? 'create';
export const uploadsAt = (path: string) => clean(path) === UPLOADS_PATH;
export const invoicesAt = (path: string) => clean(path) === INVOICES_PATH || clean(path) === OLD_INVOICES_PATH;

/** A line of the account menu: a page to go to, or a popup (the credit, shown on its line, and Invite friends). */
export type MenuLine = AccountPage | 'credit' | 'invite';

type Entry = { line: MenuLine; label: string; icon: Icon };

/** The account menu: the way back to the main page, what they have, their credit, inviting friends and what they paid and spent, then their settings. Sign out is separate. */
export const ACCOUNT_MENU: readonly (readonly Entry[])[] = [
  [
    { line: 'create', label: 'Create', icon: PlusIcon },
    { line: 'history', label: 'Media', icon: HistoryIcon },
    { line: 'links', label: 'Free Smart Links', icon: Link2Icon },
  ],
  [
    { line: 'credit', label: 'Credits', icon: WalletIcon },
    { line: 'invite', label: 'Invite friends', icon: GiftIcon },
    { line: 'transactions', label: 'Transactions', icon: ReceiptTextIcon },
  ],
  [{ line: 'settings', label: 'Settings', icon: SettingsIcon }],
];
