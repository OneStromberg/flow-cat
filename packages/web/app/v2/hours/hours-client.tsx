'use client';

import { useState } from 'react';
import { COUNT_DEFAULT } from '../../../lib/v2/count-options';
import { ManagerShell, type Me } from '../manager-shell';
import { Seg, useToast } from '../parts';
import { Icon } from '../ui';
import { AddHours, type AddStart } from './add-hours';
import { Approve } from './approve';
import { Records } from './records';
import { Report } from './report';

type View = 'approve' | 'records' | 'report';

export function HoursClient({ me, today }: { me: Me; today: string }) {
  const admin = me.role === 'Admin';
  const [view, setView] = useState<View>('approve');
  const [add, setAdd] = useState<AddStart | null>(null);
  const [count, setCount] = useState(COUNT_DEFAULT); // one choice for Approve and Report, so both always show the same amounts
  const [toast, setToast] = useToast();
  const [version, setVersion] = useState(0); // bumped after a change, so whichever view is open reads again
  const views: Array<[View, string]> = [['approve', 'Approve'], ['records', 'Records'], ...(admin ? [['report', 'Report'] as [View, string]] : [])];
  const props = { me, admin, today, version, toast: setToast, count, setCount, onAdd: setAdd };

  return (
    <ManagerShell me={me} tab="hours" actions={<button type="button" className="btn pri" onClick={() => setAdd({})}><Icon name="plus" /><span>Add hours</span></button>}>
      <Seg label="Hours" options={views} value={view} onChange={setView} />
      {view === 'approve' && <Approve {...props} />}
      {view === 'records' && <Records {...props} />}
      {view === 'report' && <Report {...props} />}
      {add && <AddHours today={today} start={add} onClose={() => setAdd(null)} onSaved={(text) => { setAdd(null); setToast(text); setVersion((v) => v + 1); }} />}
      {toast}
    </ManagerShell>
  );
}
