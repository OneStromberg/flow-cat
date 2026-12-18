'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

const TABS = [
  { href: '/admin', label: 'Workers', icon: '👥', exact: true },
  { href: '/admin/shifts', label: 'Shifts', icon: '🗓' },
  { href: '/admin/places', label: 'Places', icon: '📍' },
  { href: '/admin/attendance', label: 'Attendance', icon: '✅' },
  { href: '/admin/payroll', label: 'Payroll', icon: '💰' },
  { href: '/admin/conflicts', label: 'Conflicts', icon: '⚠️' },
  { href: '/admin/leave', label: 'Leave', icon: '🏖' },
  { href: '/admin/calls', label: 'Calls', icon: '📞' },
  { href: '/admin/whatsapp', label: 'WhatsApp', icon: '💬' },
  { href: '/admin/sms', label: 'SMS', icon: '✉️' },
  { href: '/admin/broadcast', label: 'Broadcast', icon: '📣' },
  { href: '/admin/reports', label: 'Reports', icon: '📊' },
  { href: '/app/checkin', label: 'My shifts', icon: '🙋' },
];

export function AdminNav({ role }: { role: string }) {
  const path = usePathname();
  const isAdmin = role === 'admin';
  const tabs = TABS.filter((t) => isAdmin || (t.href !== '/admin/payroll' && t.href !== '/admin/reports' && t.href !== '/admin/whatsapp' && t.href !== '/admin/sms'));
  return (
    <nav className="fixed inset-x-0 bottom-0 z-10 flex overflow-x-auto border-t border-gray-200 bg-white pb-[env(safe-area-inset-bottom)]">
      {tabs.map((t) => {
        const active = t.exact ? path === t.href : path.startsWith(t.href);
        return (
          <Link key={t.href} href={t.href} aria-current={active ? 'page' : undefined}
            className={`flex min-w-16 flex-1 shrink-0 flex-col items-center gap-0.5 whitespace-nowrap px-1 py-2 text-[11px] ${active ? 'bg-emerald-700 font-semibold text-white' : 'text-gray-400'}`}>
            <span className="text-lg leading-none">{t.icon}</span>
            <span>{t.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
