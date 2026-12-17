import { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Eye, EyeOff, ArrowRight } from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import Brand, { BRAND_NAME } from '../components/Brand.jsx';

export default function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const from = location.state?.from?.pathname || '/';

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await login(email.trim(), password);
      navigate(from, { replace: true });
    } catch (err) {
      setError(err.message || 'Unable to sign in. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-100 lg:grid lg:grid-cols-2">
      {/* Left branding panel */}
      <div className="relative hidden overflow-hidden bg-[#0b1f4d] lg:flex lg:flex-col lg:justify-between">
        <div className="absolute inset-0">
          <div className="absolute -top-24 -right-24 h-96 w-96 rounded-full bg-blue-500/10 blur-3xl" />
          <div className="absolute bottom-0 left-0 h-80 w-80 rounded-full bg-sky-400/10 blur-3xl" />
          <div className="absolute inset-y-0 right-0 w-px bg-white/10" />
        </div>
        <div className="relative p-10">
          <Brand light />
        </div>

        <div className="relative px-10 py-8">
          <p className="text-sm font-semibold uppercase tracking-[0.25em] text-blue-200/70">ICSE / ISC</p>
          <h1 className="mt-4 max-w-lg text-4xl font-bold leading-tight text-white xl:text-5xl">
            A smarter way to run your school.
          </h1>
          <p className="mt-5 max-w-md text-base leading-relaxed text-blue-100/75">
            Manage academics, attendance, homework, observations, transport, and reports from one secure,
            role-aware platform built for your school community.
          </p>

          <div className="mt-10 grid grid-cols-2 gap-4 max-w-md">
            {[
              { label: 'Role-based access', value: 'Admin, Teacher, Student, Parent' },
              { label: 'Academic insights', value: 'Marks, grades & analytics' },
              { label: 'Daily operations', value: 'Attendance & homework tracking' },
              { label: 'Reporting', value: 'PDF & Excel exports' },
            ].map((item) => (
              <div key={item.label} className="rounded-xl border border-white/10 bg-white/5 p-4">
                <p className="text-sm font-semibold text-white">{item.label}</p>
                <p className="mt-1 text-xs leading-relaxed text-blue-100/70">{item.value}</p>
              </div>
            ))}
          </div>
        </div>

        <div className="relative px-10 py-8 text-sm text-blue-200/60">
          © {new Date().getFullYear()} {BRAND_NAME}. Secure access for authorized users.
        </div>
      </div>

      {/* Right form panel */}
      <div className="flex min-h-screen items-center justify-center px-4 py-10 sm:px-6">
        <div className="w-full max-w-md">
          <div className="mb-8 lg:hidden">
            <Brand />
          </div>

          <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-sm sm:p-8">
            <div>
              <p className="text-sm font-semibold text-blue-700">Welcome back</p>
              <h2 className="mt-2 text-2xl font-bold tracking-tight text-slate-900">Sign in to your account</h2>
              <p className="mt-2 text-sm text-slate-500">
                Use your school credentials to access your dashboard.
              </p>
            </div>

            {error && (
              <div className="mt-6 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit} className="mt-6 space-y-5">
              <label className="block">
                <span className="mb-1.5 block text-sm font-medium text-slate-700">Email address</span>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  autoComplete="email"
                  placeholder="you@wisdomwealthconnect.com"
                  className="block w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 shadow-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                />
              </label>

              <label className="block">
                <span className="mb-1.5 block text-sm font-medium text-slate-700">Password</span>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                    autoComplete="current-password"
                    placeholder="Enter your password"
                    className="block w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 pr-10 text-sm text-slate-900 placeholder:text-slate-400 shadow-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </label>

              <button
                type="submit"
                disabled={loading}
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#0b1f4d] px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-[#16356f] focus:outline-none focus:ring-2 focus:ring-blue-500/40 disabled:cursor-not-allowed disabled:opacity-70"
              >
                {loading ? 'Signing in...' : 'Sign in'}
                {!loading && <ArrowRight className="h-4 w-4" />}
              </button>
            </form>

            <div className="mt-8 border-t border-slate-100 pt-6">
              <p className="text-xs leading-relaxed text-slate-500">
                This installation has no demo accounts or sample students. Sign in with the administrator
                account created during setup, then add teachers, students and parents from the Admin Console.
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
