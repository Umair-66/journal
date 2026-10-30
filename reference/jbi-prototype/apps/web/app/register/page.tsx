import { AuthCard } from '@/components/AuthCard';
import { RegisterForm } from './RegisterForm';
export const metadata = { title: 'Create an account' };
export default function Page() {
  return <AuthCard title="Create an account" sub="One account for submitting, reviewing and following the journal" wide><RegisterForm /></AuthCard>;
}
