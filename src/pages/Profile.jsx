import { useState } from 'react';
import { UserCircle, Mail, Phone, Shield, KeyRound, Save } from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../components/Toast.jsx';
import api from '../lib/api.js';
import { PageHeader, Card, CardBody, CardHeader, FormField, Input, Button, Badge } from '../components/ui.jsx';

export default function ProfilePage() {
  const { user, role } = useAuth();
  const toast = useToast();
  const [form, setForm] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' });
  const [saving, setSaving] = useState(false);

  const onChange = (e) => setForm((f) => ({ ...f, [e.target.name]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    if (form.newPassword.length < 8) {
      toast.error('New password must be at least 8 characters.');
      return;
    }
    if (form.newPassword !== form.confirmPassword) {
      toast.error('New password and confirmation do not match.');
      return;
    }
    setSaving(true);
    try {
      await api.post('/auth/change-password', {
        currentPassword: form.currentPassword,
        newPassword: form.newPassword,
      });
      toast.success('Password updated successfully.');
      setForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  const roleLabels = { admin: 'Administrator', teacher: 'Teacher', student: 'Student', parent: 'Parent' };

  return (
    <div>
      <PageHeader title="My Profile" description="View your account details and update your password." />

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <Card className="xl:col-span-1">
          <CardBody>
            <div className="flex flex-col items-center text-center">
              <div className="flex h-20 w-20 items-center justify-center rounded-2xl bg-[#0b1f4d] text-2xl font-bold text-white">
                {(user?.fullName || 'U').charAt(0).toUpperCase()}
              </div>
              <h2 className="mt-4 text-xl font-semibold text-slate-900">{user?.fullName || '—'}</h2>
              <p className="mt-1 text-sm text-slate-500">{user?.email || '—'}</p>
              <div className="mt-3">
                <Badge tone="blue" className="capitalize">{roleLabels[role] || role || 'User'}</Badge>
              </div>
            </div>

            <div className="mt-8 space-y-4 border-t border-slate-100 pt-6">
              <InfoRow icon={UserCircle} label="Full name" value={user?.fullName} />
              <InfoRow icon={Mail} label="Email" value={user?.email} />
              <InfoRow icon={Phone} label="Phone" value={user?.phone} />
              <InfoRow icon={Shield} label="Role" value={roleLabels[role] || role} />
            </div>
          </CardBody>
        </Card>

        <Card className="xl:col-span-2">
          <CardHeader>
            <div className="flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-[#0b1f4d]" />
              <h2 className="text-base font-semibold text-slate-900">Change password</h2>
            </div>
            <p className="mt-0.5 text-sm text-slate-500">Use a strong password to keep your account secure.</p>
          </CardHeader>
          <CardBody>
            <form onSubmit={submit} className="max-w-lg space-y-4">
              <FormField label="Current password" required>
                <Input name="currentPassword" type="password" required value={form.currentPassword} onChange={onChange} autoComplete="current-password" />
              </FormField>
              <FormField label="New password" required hint="Minimum 8 characters.">
                <Input name="newPassword" type="password" required value={form.newPassword} onChange={onChange} autoComplete="new-password" />
              </FormField>
              <FormField label="Confirm new password" required>
                <Input name="confirmPassword" type="password" required value={form.confirmPassword} onChange={onChange} autoComplete="new-password" />
              </FormField>
              <div className="pt-2">
                <Button type="submit" loading={saving} icon={Save}>Update password</Button>
              </div>
            </form>
          </CardBody>
        </Card>
      </div>
    </div>
  );
}

function InfoRow({ icon: Icon, label, value }) {
  return (
    <div className="flex items-start gap-3">
      <div className="mt-0.5 flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 text-slate-500">
        <Icon className="h-4 w-4" />
      </div>
      <div className="min-w-0">
        <p className="text-xs text-slate-500">{label}</p>
        <p className="text-sm font-medium text-slate-900 break-words">{value || '—'}</p>
      </div>
    </div>
  );
}
