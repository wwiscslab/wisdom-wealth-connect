import { useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard, Users, BookOpen, ClipboardList, GraduationCap, CalendarCheck,
  Bus, BarChart3, FileDown, Settings, LogOut, Menu, X, UserCircle, ChevronDown,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import Brand, { BRAND_NAME } from './Brand.jsx';

const NAV_ITEMS = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, roles: ['admin', 'teacher', 'student', 'parent'] },
  { to: '/students', label: 'Students', icon: Users, roles: ['admin', 'teacher'] },
  { to: '/homework', label: 'Homework', icon: BookOpen, roles: ['admin', 'teacher', 'student', 'parent'] },
  { to: '/observations', label: 'Observations', icon: ClipboardList, roles: ['admin', 'teacher'] },
  { to: '/marks', label: 'Marks & Report Cards', icon: GraduationCap, roles: ['admin', 'teacher', 'student', 'parent'] },
  { to: '/attendance', label: 'Attendance', icon: CalendarCheck, roles: ['admin', 'teacher', 'student', 'parent'] },
  { to: '/transport', label: 'Transport', icon: Bus, roles: ['admin', 'student', 'parent'] },
  { to: '/analytics', label: 'Analytics', icon: BarChart3, roles: ['admin', 'teacher', 'student', 'parent'] },
  { to: '/reports', label: 'Reports', icon: FileDown, roles: ['admin', 'teacher', 'student', 'parent'] },
  { to: '/admin', label: 'Admin Console', icon: Settings, roles: ['admin'] },
];

function roleLabel(role) {
  const map = { admin: 'Administrator', teacher: 'Teacher', student: 'Student', parent: 'Parent' };
  return map[role] || role;
}

export default function Layout() {
  const { user, role, logout } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();

  const navItems = NAV_ITEMS.filter((item) => item.roles.includes(role));

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const pageTitle = navItems.find((n) => n.to === location.pathname)?.label || BRAND_NAME;

  const SidebarContent = ({ onNavigate }) => (
    <div className="flex h-full flex-col">
      <div className="flex h-16 items-center border-b border-white/10 px-5">
        <Brand light compact />
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4">
        <p className="mb-2 px-3 text-[11px] font-semibold uppercase tracking-[0.18em] text-blue-200/60">Menu</p>
        <div className="space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/'}
                onClick={() => onNavigate?.()}
                className={({ isActive }) =>
                  `flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors ${
                    isActive
                      ? 'bg-white/12 text-white shadow-sm ring-1 ring-white/10'
                      : 'text-blue-100/80 hover:bg-white/5 hover:text-white'
                  }`
                }
              >
                <Icon className="h-4.5 w-4.5 h-[18px] w-[18px] flex-shrink-0" />
                <span>{item.label}</span>
              </NavLink>
            );
          })}
        </div>
      </nav>

      <div className="border-t border-white/10 p-4">
        <div className="rounded-xl bg-white/5 px-3 py-3">
          <p className="truncate text-sm font-medium text-white">{user?.fullName || 'User'}</p>
          <p className="truncate text-xs text-blue-200/70">{roleLabel(role)}</p>
        </div>
        <button
          onClick={handleLogout}
          className="mt-3 flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-blue-100/80 transition-colors hover:bg-white/5 hover:text-white"
        >
          <LogOut className="h-4 w-4" />
          Sign out
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-72 bg-[#0b1f4d] lg:block">
        <SidebarContent />
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-slate-900/40" onClick={() => setMobileOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-72 max-w-[85vw] bg-[#0b1f4d] shadow-2xl">
            <button
              onClick={() => setMobileOpen(false)}
              className="absolute right-3 top-4 rounded-lg p-2 text-blue-100 hover:bg-white/10"
              aria-label="Close menu"
            >
              <X className="h-5 w-5" />
            </button>
            <SidebarContent onNavigate={() => setMobileOpen(false)} />
          </aside>
        </div>
      )}

      {/* Main */}
      <div className="lg:pl-72">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-slate-200/80 bg-white/90 px-4 backdrop-blur sm:px-6 lg:px-8">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setMobileOpen(true)}
              className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 lg:hidden"
              aria-label="Open menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="hidden sm:block">
              <p className="text-sm font-semibold text-slate-900">{pageTitle}</p>
              <p className="text-xs text-slate-500">Welcome back, {user?.fullName?.split(' ')[0] || 'User'}</p>
            </div>
            <div className="sm:hidden">
              <p className="text-sm font-semibold text-slate-900">{BRAND_NAME}</p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="hidden text-right md:block">
              <p className="text-sm font-medium text-slate-900">{user?.fullName}</p>
              <p className="text-xs text-slate-500">{roleLabel(role)}</p>
            </div>
            <div className="relative">
              <button
                onClick={() => setUserMenuOpen((v) => !v)}
                className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-2 py-1.5 hover:bg-slate-50"
              >
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#0b1f4d] text-sm font-semibold text-white">
                  {(user?.fullName || 'U').charAt(0).toUpperCase()}
                </div>
                <ChevronDown className="h-4 w-4 text-slate-400" />
              </button>
              {userMenuOpen && (
                <>
                  <div className="fixed inset-0 z-10" onClick={() => setUserMenuOpen(false)} />
                  <div className="absolute right-0 z-20 mt-2 w-56 rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg">
                    <div className="px-3 py-2 border-b border-slate-100 mb-1">
                      <p className="text-sm font-medium text-slate-900 truncate">{user?.fullName}</p>
                      <p className="text-xs text-slate-500 truncate">{user?.email}</p>
                    </div>
                    <button
                      onClick={() => { setUserMenuOpen(false); navigate('/profile'); }}
                      className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-slate-700 hover:bg-slate-50"
                    >
                      <UserCircle className="h-4 w-4" /> Profile
                    </button>
                    <button
                      onClick={() => { setUserMenuOpen(false); handleLogout(); }}
                      className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-rose-600 hover:bg-rose-50"
                    >
                      <LogOut className="h-4 w-4" /> Sign out
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </header>

        <main className="p-4 sm:p-6 lg:p-8">
          {user?.mustChangePassword && (
            <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
              <span>For security, please change your temporary password before continuing.</span>
              <button
                onClick={() => navigate('/profile')}
                className="rounded-lg bg-amber-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-amber-700"
              >
                Change password
              </button>
            </div>
          )}
          <Outlet />
        </main>
      </div>
    </div>
  );
}
