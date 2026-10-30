import Link from 'next/link';
export default function NotFound() {
  return <div className="wrap page-pad" style={{ display: 'grid', gap: 14 }}><h1>Page not found</h1><p className="muted">The page you requested does not exist or has been moved.</p><div><Link className="btn btn-p" href="/">Back to the journal home</Link></div></div>;
}
