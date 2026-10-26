import { redirect } from 'next/navigation';

// Role administration moved into the user pages.
export default function RolesPage() {
  redirect('/admin/users');
}
