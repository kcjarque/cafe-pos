import { Gowun_Batang, Inter } from 'next/font/google';
import './globals.css';
import './store.css';

const display = Gowun_Batang({
  subsets: ['latin'],
  weight: ['400', '700'],
  variable: '--font-display',
  display: 'swap',
});

const sans = Inter({
  subsets: ['latin'],
  variable: '--font-sans',
  display: 'swap',
});

export const metadata = {
  title: 'BossLabs Café',
  description: 'Order ahead from BossLabs Café, or run the counter with the staff POS',
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body className={`${display.variable} ${sans.variable}`}>{children}</body>
    </html>
  );
}
