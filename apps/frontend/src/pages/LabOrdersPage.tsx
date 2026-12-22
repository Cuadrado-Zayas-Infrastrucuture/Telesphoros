import { BackToHomeLink } from '@/components/layout/BackToHomeLink';
import { OpenLabOrders } from '@/components/lab-orders/OpenLabOrders';
import { usePageTitle } from '@/hooks/usePageTitle';
import { LAB_ORDERS_WORDS } from '@/lib/labOrdersWords';

/** The organization's open lab orders as a page (spec 066 S1), for the roles that read them. */
export default function LabOrdersPage() {
  usePageTitle('Lab orders');
  return (
    <div className="flex max-w-5xl flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-x-4">
        <h1 className="text-2xl font-semibold">Lab orders</h1>
        <BackToHomeLink />
      </div>
      <p className="text-sm text-muted-foreground">{LAB_ORDERS_WORDS.syntheticBanner}</p>
      <OpenLabOrders />
    </div>
  );
}
