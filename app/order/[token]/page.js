import OrderStatus from '../../../components/OrderStatus';

export const metadata = {
  title: 'Order status',
  robots: { index: false, follow: false },
};

export default function Page({ params }) {
  return <OrderStatus token={params.token} />;
}
