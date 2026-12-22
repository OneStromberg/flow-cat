'use client';

import { useRef, useState } from 'react';
import { compressImage } from '../../../../../lib/image-compress';

interface Photo { name: string; caption: string; url: string }
interface Initial { howToGetIn: string; qrPoints: string; patrol: string; other: string; videoUrl: string; photos: Photo[] }

const AREA = 'mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm placeholder-gray-400';
const FIELDS = [
  ['howToGetIn', 'How to get in and where to go', 'Which gate or door, who to ask for, where to leave the car…'],
  ['qrPoints', 'Where to scan the QR codes', 'List the points in the order of the round…'],
  ['patrol', 'Patrol route and points', 'The route, how often, the points to check…'],
  ['other', 'Good to know', 'Anything else the worker must know on this site…'],
] as const;

function readFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new Error('read failed'));
    r.readAsDataURL(file);
  });
}

export function BriefingForm({ place, initial, maxPhotos }: { place: string; initial: Initial; maxPhotos: number }) {
  const [v, setV] = useState({ howToGetIn: initial.howToGetIn, qrPoints: initial.qrPoints, patrol: initial.patrol, other: initial.other, videoUrl: initial.videoUrl });
  const [photos, setPhotos] = useState<Photo[]>(initial.photos);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  async function addFiles(files: FileList | null) {
    if (!files || files.length === 0) return;
    setUploading(true);
    setMsg(null);
    const added: Photo[] = [];
    for (const file of Array.from(files)) {
      if (photos.length + added.length >= maxPhotos) { setMsg({ ok: false, text: `At most ${maxPhotos} photos per site.` }); break; }
      try {
        const dataUrl = await compressImage(await readFile(file), { maxEdge: 1600, quality: 0.75 });
        const res = await fetch('/api/admin/places/briefing/photo', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dataUrl }) });
        const data = await res.json();
        if (!res.ok || !data.ok) { setMsg({ ok: false, text: (data.error as string | undefined) ?? 'Could not upload the photo.' }); break; }
        added.push({ name: data.name as string, url: data.url as string, caption: '' });
      } catch {
        setMsg({ ok: false, text: 'Could not read or upload the photo.' });
        break;
      }
    }
    if (added.length) setPhotos((prev) => [...prev, ...added]);
    if (fileRef.current) fileRef.current.value = '';
    setUploading(false);
  }

  async function save() {
    setBusy(true);
    setErrors({});
    setMsg(null);
    try {
      const res = await fetch('/api/admin/places/briefing', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ place, briefing: { ...v, photos: photos.map((p) => ({ name: p.name, caption: p.caption })) } }),
      });
      const data = await res.json();
      if (res.ok && data.ok) setMsg({ ok: true, text: 'Saved ✓ Workers see it on the site page of their shifts.' });
      else if (res.status === 400 && data.errors) { setErrors(data.errors as Record<string, string>); setMsg({ ok: false, text: 'Please fix the highlighted fields.' }); }
      else setMsg({ ok: false, text: (data.error as string | undefined) ?? 'Could not save. Please try again.' });
    } catch {
      setMsg({ ok: false, text: 'Network error. Please try again.' });
    }
    setBusy(false);
  }

  return (
    <div className="mt-6 space-y-5">
      {FIELDS.map(([k, label, placeholder]) => (
        <div key={k}>
          <label className="block text-sm font-medium text-gray-700">{label}</label>
          <textarea rows={4} value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} placeholder={placeholder} className={AREA} />
          {errors[k] && <p className="mt-1 text-sm text-red-600">{errors[k]}</p>}
        </div>
      ))}

      <div>
        <label className="block text-sm font-medium text-gray-700">Photos ({photos.length}/{maxPhotos})</label>
        {photos.length > 0 && (
          <ul className="mt-2 space-y-3">
            {photos.map((p, i) => (
              <li key={p.name} className="flex gap-3 rounded-lg border border-gray-200 p-2">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {p.url ? <img src={p.url} alt="" className="h-20 w-20 shrink-0 rounded object-cover" /> : <div className="h-20 w-20 shrink-0 rounded bg-gray-100" />}
                <div className="min-w-0 flex-1">
                  <input
                    type="text" value={p.caption} placeholder="Caption (optional)" maxLength={200}
                    onChange={(e) => setPhotos((prev) => prev.map((x, j) => (j === i ? { ...x, caption: e.target.value } : x)))}
                    className="w-full rounded border border-gray-300 px-2 py-1 text-sm"
                  />
                  <button type="button" onClick={() => setPhotos((prev) => prev.filter((_, j) => j !== i))} className="mt-2 text-sm text-red-700 underline">Remove</button>
                </div>
              </li>
            ))}
          </ul>
        )}
        <input ref={fileRef} type="file" accept="image/*" multiple className="hidden" onChange={(e) => void addFiles(e.target.files)} />
        <button
          type="button" disabled={uploading || photos.length >= maxPhotos} onClick={() => fileRef.current?.click()}
          className="mt-2 rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-800 disabled:opacity-50"
        >
          {uploading ? 'Uploading…' : '+ Add photos'}
        </button>
        {errors.photos && <p className="mt-1 text-sm text-red-600">{errors.photos}</p>}
      </div>

      <div>
        <label className="block text-sm font-medium text-gray-700">Video link</label>
        <input type="url" value={v.videoUrl} onChange={(e) => setV({ ...v, videoUrl: e.target.value })} placeholder="https://…" className={AREA} />
        <p className="mt-1 text-xs text-gray-500">Paste a shared link (Drive, YouTube…). Video files cannot be uploaded here yet.</p>
        {errors.videoUrl && <p className="mt-1 text-sm text-red-600">{errors.videoUrl}</p>}
      </div>

      {msg && <p className={`text-sm ${msg.ok ? 'text-green-700' : 'text-red-600'}`}>{msg.text}</p>}
      <button onClick={save} disabled={busy || uploading} className="w-full rounded-lg bg-gray-900 px-4 py-3 text-base font-medium text-white disabled:opacity-50">
        {busy ? 'Saving…' : 'Save briefing'}
      </button>
    </div>
  );
}
