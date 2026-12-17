import { Link } from 'react-router-dom';
import { Home } from 'lucide-react';

export default function NotFoundPage() {
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center px-6 py-16 text-center">
      <p className="text-sm font-semibold uppercase tracking-[0.2em] text-blue-700">404</p>
      <h1 className="mt-3 text-3xl font-bold tracking-tight text-slate-900">Page not found</h1>
      <p className="mt-3 max-w-md text-sm text-slate-500">
        The page you’re looking for doesn’t exist or may have been moved.
      </p>
      <Link
        to="/"
        className="mt-6 inline-flex items-center gap-2 rounded-lg bg-[#0b1f4d] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#16356f]"
      >
        <Home className="h-4 w-4" />
        Go to dashboard
      </Link>
    </div>
  );
}
