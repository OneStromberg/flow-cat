'use client';

import { useState } from 'react';
import type { ShiftTemplate } from '@scourage/worklog-core';
import type { SiteOption } from '../../../lib/v2/schedule';
import { isTime } from '../../../lib/v2/time';
import { Chip, Confirm, Group, PickField, PickSheet, plural, post, Problem, TextField, TimeField, useOpen, useServer } from '../parts';
import { Icon, Sheet } from '../ui';

const WEEK = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
type Row = ShiftTemplate & { guards: Array<{ phone: string; name: string }> };
interface Team { people: Array<{ phone: string; name: string }> }

/** "Sun–Thu", "Fri, Sat", "Every day" */
function daysText(list: string[]): string {
  const on = WEEK.map((d) => list.includes(d));
  if (on.every(Boolean)) return 'Every day';
  const runs: string[] = [];
  for (let i = 0; i < 7; i++) {
    if (!on[i]) continue;
    let j = i;
    while (on[j + 1]) j++;
    runs.push(j - i > 1 ? `${WEEK[i]}–${WEEK[j]}` : WEEK.slice(i, j + 1).join(', '));
    i = j;
  }
  return runs.join(', ');
}
const hoursText = (t: Row) => [...new Set(t.dayTimes.map((d) => `${d.start}–${d.end}`))].join(', ');

export function Templates({ sites, onClose, onChanged, toast }: { sites: SiteOption[]; onClose: () => void; onChanged: () => void; toast: (s: string) => void }) {
  const { data, error, mutate } = useServer<{ templates: Row[] }>('/api/v2/template');
  const [open, setOpen, close] = useOpen<Row | 'new'>();
  return (
    <Sheet title="Weekly templates" onClose={onClose}>
      <p>They fill the schedule by themselves, week after week.</p>
      {!data && <p role="status">{error ? 'The list could not load. Check the connection.' : 'Loading…'}</p>}
      {data?.templates.length === 0 && <p>No templates yet.</p>}
      {!!data?.templates.length && (
        <div className="list tall">
          {data.templates.map((t) => (
            <button key={t.id} type="button" className="row" onClick={() => setOpen(t)}>
              <span className="t"><b><bdi>{t.location}</bdi></b><small>{hoursText(t)}, {daysText(t.days)}{t.label && <>. <bdi>{t.label}</bdi></>}</small></span>
              <span className="pill">{plural(t.headcount, 'guard')}</span><Icon name="chev" />
            </button>
          ))}
        </div>
      )}
      <button type="button" className="btn pri stick" onClick={() => setOpen('new')}><Icon name="plus" /><span>New template</span></button>
      {open && <TemplateForm key={open === 'new' ? 'new' : open.id} t={open === 'new' ? null : data?.templates.find((x) => x.id === open.id) ?? open} sites={sites} onClose={close}
        onSaved={(text) => { close(); toast(text); void mutate(); onChanged(); }} onGuards={() => { void mutate(); onChanged(); }} />}
    </Sheet>
  );
}

function TemplateForm({ t, sites, onClose, onSaved, onGuards }: { t: Row | null; sites: SiteOption[]; onClose: () => void; onSaved: (text: string) => void; onGuards: () => void }) {
  const [site, setSite] = useState(t?.location ?? ''), [label, setLabel] = useState(t?.label ?? '');
  const [hours, setHours] = useState<Record<string, { start: string; end: string }>>(Object.fromEntries((t?.dayTimes ?? []).map((d) => [d.day, { start: d.start, end: d.end }])));
  const first = t?.dayTimes[0] ?? { start: '', end: '' };
  const [all, setAll] = useState({ start: first.start, end: first.end });
  const [each, setEach] = useState(new Set(t?.dayTimes.map((d) => `${d.start}-${d.end}`)).size > 1);
  const [need, setNeed] = useState(t?.headcount ?? 1);
  const [from, setFrom] = useState(t?.validFrom ?? ''), [to, setTo] = useState(t?.validTo ?? '');
  const [note, setNote] = useState(t?.instructions ?? ''), [rate, setRate] = useState(t?.rate ?? '');
  const [selfie, setSelfie] = useState({ start: t?.selfieStart ?? false, end: t?.selfieEnd ?? false });
  const [guard, setGuard] = useState<{ id: string; name: string } | null>(null);
  const [pick, setPick, closePick] = useOpen<'site' | 'guard'>();
  const team = useServer<Team>(pick === 'guard' ? '/api/v2/team' : null);
  const [ask, setAsk] = useState(''), [busy, setBusy] = useState(false), [problem, setProblem] = useState('');
  // Two shifts on one day are kept, not edited here: this form has one line per day.
  const twice = new Set(t?.days).size !== (t?.days.length ?? 0);
  const on = WEEK.filter((d) => hours[d]);
  const at = (d: string) => (each ? hours[d] : all);
  const ready = !!site && on.length > 0 && on.every((d) => isTime(at(d).start) && isTime(at(d).end) && at(d).start !== at(d).end);

  async function send(body: Record<string, unknown>, text: string, stay = false) {
    setBusy(true); setProblem('');
    const r = await post('/api/v2/template', { id: t?.id ?? '', ...body });
    setBusy(false); setAsk('');
    if (!r.ok) return setProblem(r.error);
    if (!stay) return onSaved(text);
    onGuards();
    const kept = r.keptConfirmed as string[] | undefined;
    if (kept?.length) setProblem(`Still on ${plural(kept.length, 'shift')} they already confirmed. Take them off in the schedule.`);
  }
  const toggle = (d: string) => setHours((h) => { const n = { ...h }; if (n[d]) delete n[d]; else n[d] = { ...all }; return n; });

  return (
    <Sheet title={t ? <bdi>{t.location}</bdi> : 'New template'} onClose={onClose}>
      {twice ? <><p>This template has two shifts on one day. Change it on the current page.</p><a className="btn pri" href={`/admin/shifts/templates/${encodeURIComponent(t!.id)}`} target="_blank" rel="noreferrer">Open the current page</a></> : (
        <>
          <PickField label="Site" value={site} onClick={() => setPick('site')} />
          <Group title="Days"><div className="opts seven">{WEEK.map((d) => <Chip key={d} on={!!hours[d]} onClick={() => toggle(d)}>{d}</Chip>)}</div></Group>
          {!each && <div className="pair"><TimeField label="Starts" value={all.start} onChange={(start) => setAll({ ...all, start })} /><TimeField label="Ends" value={all.end} onChange={(end) => setAll({ ...all, end })} /></div>}
          {each && on.map((d) => <div key={d} className="dayrow"><b>{d}</b><TimeField label="Starts" value={hours[d].start} onChange={(start) => setHours({ ...hours, [d]: { ...hours[d], start } })} /><TimeField label="Ends" value={hours[d].end} onChange={(end) => setHours({ ...hours, [d]: { ...hours[d], end } })} /></div>)}
          {on.length > 1 && <button type="button" className="row plainrow" aria-pressed={each} onClick={() => { if (!each) setHours(Object.fromEntries(on.map((d) => [d, isTime(hours[d].start) && each ? hours[d] : { ...all }]))); setEach(!each); }}><span className="ck"><Icon name="check" /></span><span className="t">Different hours on some days</span></button>}
          <div className="step"><span>Guards needed</span><button type="button" aria-label="Fewer" disabled={need < 2} onClick={() => setNeed(need - 1)}>−</button><b aria-live="polite">{need}</b><button type="button" aria-label="More" onClick={() => setNeed(need + 1)}>+</button></div>
          {!t && <PickField label="Guard" value={guard?.name ?? ''} onClick={() => setPick('guard')} />}
          {t && (
            <Group title="Regular guards">
              <div className="list">
                {t.guards.map((g) => <div key={g.phone} className="row"><span className="t"><b><bdi>{g.name}</bdi></b></span><button type="button" className="lk" onClick={() => setAsk(g.phone)}>Take off</button></div>)}
                <button type="button" className="row" onClick={() => setPick('guard')}><span className="ic"><Icon name="plus" /></span><span className="t"><b>Add a guard</b></span></button>
              </div>
              {t.guards.filter((g) => g.phone === ask).map((g) => <Confirm key={g.phone} busy={busy} ask={<><bdi>{g.name}</bdi> comes off this template and its coming shifts. Shifts they confirmed stay.</>} yes="Yes, take off" onYes={() => void send({ action: 'removeGuard', phone: g.phone }, '', true)} onNo={() => setAsk('')} />)}
            </Group>
          )}
          <details className="more"><summary>More options</summary>
            <TextField label="Role or post" value={label} onChange={setLabel} />
            <TextField label="Instructions for the guard" value={note} onChange={setNote} />
            <TextField label="Hourly rate (empty: the site’s)" value={rate} onChange={setRate} inputMode="decimal" />
            <div className="pair"><TextField label="From" type="date" value={from} onChange={setFrom} /><TextField label="Until" type="date" value={to} onChange={setTo} /></div>
            <button type="button" className="row plainrow" aria-pressed={selfie.start} onClick={() => setSelfie({ ...selfie, start: !selfie.start })}><span className="ck"><Icon name="check" /></span><span className="t">Selfie when starting</span></button>
            <button type="button" className="row plainrow" aria-pressed={selfie.end} onClick={() => setSelfie({ ...selfie, end: !selfie.end })}><span className="ck"><Icon name="check" /></span><span className="t">Selfie when ending</span></button>
          </details>
          <Problem text={problem} />
          <button type="button" className="btn pri" disabled={!ready || busy} onClick={() => void send({
            location: site, label, headcount: String(need), instructions: note, rate, validFrom: from, validTo: to, selfieStart: selfie.start, selfieEnd: selfie.end,
            days: on, dayTimes: on.map((d) => ({ day: d, ...at(d) })), assignPhone: guard?.id ?? '',
          }, t ? 'Template saved. Coming shifts follow it.' : 'Template created. The schedule is filled for six weeks.')}><Icon name="check" /><span>{busy ? 'Saving…' : t ? 'Save' : 'Create template'}</span></button>
          {t && (ask === 'delete'
            ? <Confirm busy={busy} ask="All its coming shifts are cancelled, also those with a guard. FlowCat doesn’t tell them." yes="Yes, delete the template" onYes={() => void send({ action: 'delete' }, 'Template deleted.')} onNo={() => setAsk('')} />
            : <button type="button" className="btn out" onClick={() => setAsk('delete')}><Icon name="trash" /><span>Delete template</span></button>)}
        </>
      )}
      {pick === 'site' && <PickSheet title="Choose a site" options={sites.map((s) => ({ id: s.name, name: s.name }))} onPick={(o) => { setSite(o.id); closePick(); }} onClose={closePick} />}
      {pick === 'guard' && <PickSheet title="Choose a guard" options={team.data?.people.map((p) => ({ id: p.phone, name: p.name })) ?? null} onClose={closePick}
        onPick={(o) => { closePick(); if (t) void send({ action: 'addGuard', phone: o.id }, '', true); else setGuard(o); }} />}
    </Sheet>
  );
}
