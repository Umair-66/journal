import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { EDITORIAL_ROLES, type MeResponse, type RoleName } from '@agriome/shared';
import { LogoutButton } from '@/components/logout-button';
import { getMe } from '@/lib/server-api';
import './globals.css';

export const metadata: Metadata = {
  title: 'AGRIOME — Journal of Agricultural Biosciences',
};

function holds(me: MeResponse, ...roles: readonly RoleName[]) {
  return me.roles.some((r) => roles.includes(r.role));
}

export default async function RootLayout({ children }: { children: ReactNode }) {
  const me = await getMe();
  return (
    <html lang="en">
      <body className="min-h-screen">
        <header className="border-b border-stone bg-ink text-sheet">
          <nav className="mx-auto flex max-w-4xl flex-wrap items-center gap-4 px-4 py-3 text-sm [&_a]:text-sheet [&_a]:no-underline">
            <Link href="/" className="font-semibold">
              AGRIOME
            </Link>
            {me && (
              <>
                {holds(me, 'author') && <Link href="/submissions">My submissions</Link>}
                {holds(me, 'reviewer') && <Link href="/reviews">My reviews</Link>}
                {holds(me, ...EDITORIAL_ROLES) && <Link href="/editorial">Editorial</Link>}
                {holds(me, 'journal_manager', 'site_admin') && <Link href="/admin/roles">Roles</Link>}
                <span className="ml-auto" />
                <Link href="/account">
                  {me.given_name} {me.family_name}
                </Link>
                <LogoutButton />
              </>
            )}
            {!me && (
              <>
                <span className="ml-auto" />
                <Link href="/login">Sign in</Link>
                <Link href="/register">Register</Link>
              </>
            )}
          </nav>
        </header>
        <main>{children}</main>
      </body>
    </html>
  );
}
