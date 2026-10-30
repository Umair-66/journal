import { Suspense } from 'react';
import { AuthCard } from '@/components/AuthCard';
import { LoginForm } from './LoginForm';
export const metadata = { title: 'Sign in' };
export default function Page() {
  return <AuthCard title="Sign in" sub="Authors, reviewers, editors and administrators"><Suspense><LoginForm /></Suspense></AuthCard>;
}
