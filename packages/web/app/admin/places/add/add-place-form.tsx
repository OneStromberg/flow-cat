'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { EMPTY_EXTRA, FieldError, INPUT_CLASS, PlaceExtraFields, type PlaceExtra } from '../place-fields';
import { NightField, RestFields } from '../rest-fields';
import { EMPTY_REST, formToRest, type RestForm } from '../../../../lib/rest-form';

const KEY = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY ?? '';

declare global {
  interface Window { google?: any }
}

// Loads the Maps JS API and resolves only once `importLibrary` is actually
// callable. We poll for readiness instead of trusting script.onload, which with
// loading=async can fire before importLibrary exists. We use ONLY importLibrary
// (no legacy `libraries=` param) — mixing the two loading paths breaks.
function loadMaps(key: string): Promise<void> {
  if (!document.getElementById('gmaps-js')) {
    const s = document.createElement('script');
    s.id = 'gmaps-js';
    s.async = true;
    s.src = `https://maps.googleapis.com/maps/api/js?key=${key}&v=weekly&loading=async`;
    document.head.appendChild(s);
  }
  return new Promise((res, rej) => {
    let n = 0;
    const t = setInterval(() => {
      if (window.google?.maps?.importLibrary) {
        clearInterval(t);
        res();
      } else if (++n > 150) {
        clearInterval(t);
        rej(new Error('Google Maps did not initialize (timeout)'));
      }
    }, 100);
  });
}

const ISRAEL_CENTER = { lat: 31.5, lng: 34.8 };

/**
 * One form for adding a place: search an address, or click the map / drag the pin, or type the
 * coordinates — all of them fill the same name, address and coordinates, which stay editable.
 */
export function AddPlaceForm({ isAdmin, restSources = [] }: { isAdmin: boolean; restSources?: Array<{ name: string; form: RestForm }> }) {
  const router = useRouter();
  const searchRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<HTMLDivElement>(null);
  const markerRef = useRef<any>(null);
  const mapInstanceRef = useRef<any>(null);
  const nameTouched = useRef(false);
  const [mapsReady, setMapsReady] = useState(false);
  const [mapsError, setMapsError] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [placeId, setPlaceId] = useState('');
  const [lat, setLat] = useState('');
  const [lng, setLng] = useState('');
  const [extra, setExtra] = useState<PlaceExtra>(EMPTY_EXTRA);
  const [restForm, setRestForm] = useState<RestForm>(EMPTY_REST);
  const [countNight, setCountNight] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const coordsRef = useRef({ lat: '', lng: '' });
  coordsRef.current = { lat, lng };

  // Moves the pin (and optionally the map) to a coordinate; does nothing before the map exists.
  function movePin(la: number, ln: number, zoom?: number) {
    const marker = markerRef.current;
    const map = mapInstanceRef.current;
    if (!marker || !map) return;
    marker.setPosition({ lat: la, lng: ln });
    marker.setVisible(true);
    map.panTo({ lat: la, lng: ln });
    if (zoom) map.setZoom(zoom);
  }

  // A pin placed by hand no longer belongs to the searched Google place.
  function setCoordsByHand(la: number, ln: number) {
    setLat(String(la));
    setLng(String(ln));
    setPlaceId('');
  }

  useEffect(() => {
    if (!KEY) return;
    loadMaps(KEY)
      .then(() => setMapsReady(true))
      .catch((e: any) => {
        console.error('Maps init failed:', e);
        setMapsError('Could not load Google Maps: ' + (e?.message ?? String(e)));
      });
  }, []);

  // Address search box.
  useEffect(() => {
    if (!mapsReady || !searchRef.current) return;
    let cancelled = false;
    (async () => {
      const { PlaceAutocompleteElement } = await window.google.maps.importLibrary('places');
      if (cancelled || !searchRef.current) return;
      const el = new PlaceAutocompleteElement();
      el.style.width = '100%';
      searchRef.current.innerHTML = '';
      searchRef.current.appendChild(el);
      el.addEventListener('gmp-select', async (e: any) => {
        const place = e.placePrediction.toPlace();
        await place.fetchFields({ fields: ['displayName', 'formattedAddress', 'location', 'id'] });
        if (!nameTouched.current) setName(place.displayName ?? '');
        setAddress(place.formattedAddress ?? '');
        setPlaceId(place.id ?? '');
        if (place.location) {
          const la = place.location.lat();
          const ln = place.location.lng();
          setLat(String(la));
          setLng(String(ln));
          movePin(la, ln, 17);
        }
      });
    })();
    return () => { cancelled = true; };
  }, [mapsReady]);

  // Map with a draggable pin.
  useEffect(() => {
    if (!mapsReady || !mapRef.current) return;
    let cancelled = false;
    (async () => {
      try {
        const { Map } = await window.google.maps.importLibrary('maps');
        if (cancelled || !mapRef.current) return;

        let center = ISRAEL_CENTER;
        if (navigator.geolocation) {
          await new Promise<void>((res) => {
            navigator.geolocation.getCurrentPosition(
              (pos) => { center = { lat: pos.coords.latitude, lng: pos.coords.longitude }; res(); },
              () => res(),
              { timeout: 2000 },
            );
          });
        }
        if (cancelled || !mapRef.current) return;

        const map = new Map(mapRef.current, { center, zoom: 7, disableDefaultUI: false });
        mapInstanceRef.current = map;
        const marker = new window.google.maps.Marker({ map, draggable: true, visible: false });
        markerRef.current = marker;

        // Coordinates typed or searched before the map finished loading still get their pin.
        const la0 = parseFloat(coordsRef.current.lat);
        const ln0 = parseFloat(coordsRef.current.lng);
        if (!Number.isNaN(la0) && !Number.isNaN(ln0)) {
          marker.setPosition({ lat: la0, lng: ln0 });
          marker.setVisible(true);
          map.setCenter({ lat: la0, lng: ln0 });
          map.setZoom(15);
        }

        map.addListener('click', (e: any) => {
          const la = e.latLng.lat();
          const ln = e.latLng.lng();
          marker.setPosition({ lat: la, lng: ln });
          marker.setVisible(true);
          setCoordsByHand(la, ln);
        });
        marker.addListener('dragend', (e: any) => setCoordsByHand(e.latLng.lat(), e.latLng.lng()));
      } catch (e) {
        console.error('Map init failed:', e);
      }
    })();
    return () => {
      cancelled = true;
      if (markerRef.current) { markerRef.current.setMap(null); markerRef.current = null; }
      mapInstanceRef.current = null;
    };
  }, [mapsReady]);

  function onCoordInput(nextLat: string, nextLng: string) {
    setLat(nextLat);
    setLng(nextLng);
    setPlaceId('');
    const la = parseFloat(nextLat);
    const ln = parseFloat(nextLng);
    if (!Number.isNaN(la) && !Number.isNaN(ln)) movePin(la, ln);
  }

  async function save() {
    setBusy(true);
    setErr(null);
    setErrors({});
    try {
      const { baseRate, ...rest } = extra;
      const res = await fetch('/api/admin/places', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: name.trim(), lat, lng, placeId, address, ...rest, ...(isAdmin ? { baseRate, rest: formToRest(restForm), countNight } : {}) }),
      });
      const data = await res.json();
      if (res.ok && data.ok) {
        router.replace('/admin/places');
        router.refresh();
      } else if (res.status === 400 && data.errors) {
        setErrors(data.errors as Record<string, string>);
        setErr('Please fix the highlighted fields.');
        setBusy(false);
      } else {
        setErr('Could not save. Please try again.');
        setBusy(false);
      }
    } catch {
      setErr('Network error. Please try again.');
      setBusy(false);
    }
  }

  const saveDisabled = busy || !name.trim() || !lat.trim() || !lng.trim();

  return (
    <div className="mt-6 space-y-4">
      {KEY ? (
        <div>
          <label className="block text-sm font-medium text-gray-700">Search address or place</label>
          <div ref={searchRef} className="mt-1" />
          {mapsError && <p className="mt-1 text-sm text-red-600">{mapsError}</p>}
        </div>
      ) : (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
          Address search and the map need a Google Maps key (NEXT_PUBLIC_GOOGLE_MAPS_API_KEY). You can still type the place name and coordinates below.
        </p>
      )}

      {KEY && (
        <div>
          <div ref={mapRef} className="w-full overflow-hidden rounded-lg border border-gray-300" style={{ height: 300 }} />
          {mapsReady && <p className="mt-1 text-xs text-gray-500">Tap the map or drag the pin to set the exact spot.</p>}
        </div>
      )}

      <div>
        <label className="block text-sm font-medium text-gray-700">Place name *</label>
        <input
          type="text"
          value={name}
          onChange={(e) => { nameTouched.current = true; setName(e.target.value); }}
          className={INPUT_CLASS}
          placeholder="Name this place"
        />
        <FieldError message={errors.name} />
      </div>

      <div>
        <label className="block text-sm font-medium text-gray-700">Address</label>
        <input type="text" value={address} onChange={(e) => setAddress(e.target.value)} className={INPUT_CLASS} placeholder="Address" />
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="block text-sm font-medium text-gray-700">Latitude *</label>
          <input type="number" value={lat} onChange={(e) => onCoordInput(e.target.value, lng)} className={INPUT_CLASS} placeholder="31.5" step="any" />
          <FieldError message={errors.lat} />
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700">Longitude *</label>
          <input type="number" value={lng} onChange={(e) => onCoordInput(lat, e.target.value)} className={INPUT_CLASS} placeholder="34.8" step="any" />
          <FieldError message={errors.lng} />
        </div>
      </div>

      <PlaceExtraFields extra={extra} setExtra={setExtra} isAdmin={isAdmin} errors={errors} />

      {/* Shabbat and holiday hours change what is paid, so like the rate and rounding they are an admin setting. */}
      {isAdmin && restSources.length > 0 && (
        <div>
          <label className="block text-sm font-medium text-gray-700" htmlFor="copy-rest-from">Copy the Shabbat &amp; holiday setting from an existing place</label>
          <select
            id="copy-rest-from"
            defaultValue=""
            onChange={(e) => {
              const src = restSources.find((s) => s.name === e.target.value);
              if (src) setRestForm({ ...src.form, days: src.form.days.map((d) => ({ ...d })) });
            }}
            className={INPUT_CLASS}
          >
            <option value="">— set it by hand —</option>
            {restSources.map((s) => <option key={s.name} value={s.name}>{s.name}</option>)}
          </select>
        </div>
      )}
      {isAdmin && <RestFields rest={restForm} setRest={setRestForm} errors={errors} />}
      {isAdmin && <NightField checked={countNight} setChecked={setCountNight} />}

      {err && <p className="text-sm text-red-600">{err}</p>}
      <button
        onClick={save}
        disabled={saveDisabled}
        className="w-full rounded-lg bg-gray-900 px-4 py-3 text-base font-medium text-white disabled:opacity-50"
      >
        {busy ? 'Saving…' : 'Save place'}
      </button>
    </div>
  );
}
