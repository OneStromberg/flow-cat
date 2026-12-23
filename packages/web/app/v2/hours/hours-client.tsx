'use client';

import { useState } from 'react';
import { ManagerShell, type Me } from '../manager-shell';
import { Seg, useToast } from '../parts';
import { Icon } from '../ui';
import { AddHours } from './add-hours';
import { Approve } from './approve';
import { Records } from './records';
import { Report } from './report';

type View = 'approve' | 'records' | 'report';

export function HoursClient({ me, today }: { me: Me; today: string }) {
  const admin = me.role === 'Admin';
  const [view, setView] = useState<View>('approve');
  const [add, setAdd] = useState<{ phone?: string; name?: string; site?: string; date?: string; in?: string; out?: string } | null>(null);
  const [toast, setToast] = useToast();
  const [version, setVersion] = useState(0); // bumped after a change, so whichever view is open reads again
  const views: Array<[View, string]> = [['approve', 'Approve'], ['records', 'Records'], ...(admin ? [['report', 'Report'] as [View, string]] : [])];
  const props = { me, admin, today, version, toast: setToast };

  return (
    <ManagerShell me={me} tab="hours" actions={<button type="button" className="btn pri" onClick={() => setAdd({})}><Icon name="plus" /><span>Add hours</span></button>}>
      <Seg label="Hours" options={views} value={view} onChange={setView} />
      {view === 'approve' && <Approve {...props} />}
      {view === 'records' && <Records {...props} onAdd={setAdd} />}
      {view === 'report' && <Report {...props} />}
      {add && <AddHours today={today} start={add} onClose={() => setAdd(null)} onSaved={(text) => { setAdd(null); setToast(text); setVersion((v) => v + 1); }} />}
      {toast}
    </ManagerShell>
  );
}
