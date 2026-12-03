import type { AccountPage } from './account-pages';
import CreditUsagePage from './credit-usage-page';
import HistoryPage from './history-page';
import InvoicesPage from './invoices-page';
import LinksPage from './links-page';
import MyLinksPage from './my-links-page';
import type { ProfileTab, TransactionsTab } from './profile-nav';
import SettingsPage from './settings-page';

/** The pages of the person's account, shown in the same layer as the main screen. */
export default function ProfilePage({ page, tab, transactionsTab, delivered, onNavigate }: {
  page: Exclude<AccountPage, 'create'>; tab: ProfileTab; transactionsTab: TransactionsTab; delivered: number; onNavigate: (page: AccountPage) => void;
}) {
  switch (page) {
    case 'history': return <HistoryPage tab={tab} delivered={delivered} />;
    case 'links': return <LinksPage onNavigate={onNavigate} />;
    case 'my-links': return <MyLinksPage onNavigate={onNavigate} />;
    case 'transactions': return transactionsTab === 'invoices' ? <InvoicesPage /> : <CreditUsagePage />;
    case 'settings': return <SettingsPage />;
  }
}
