/** Address → coordinates via Google Geocoding (Israel bias). null = not found; error text when the lookup itself failed. */
export async function geocode(address: string, f: typeof fetch = fetch): Promise<{ lat: string; lng: string; address: string; placeId: string } | null | string> {
  const key = process.env.GOOGLE_MAPS_SERVER_KEY ?? process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY ?? '';
  if (!key) return 'нет ключа Google Maps';
  const url = `https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(address)}&region=il&language=he&key=${key}`;
  try {
    const r = (await (await f(url)).json()) as { status: string; error_message?: string; results?: Array<{ formatted_address: string; place_id: string; geometry: { location: { lat: number; lng: number } } }> };
    if (r.status === 'ZERO_RESULTS') return null;
    if (r.status !== 'OK' || !r.results?.length) {
      const why = `поиск адреса не сработал (${r.status}${r.error_message ? `: ${r.error_message}` : ''})`;
      return r.status === 'REQUEST_DENIED' ? `${why}. Google не принял ключ сервера — админу нужен серверный ключ GOOGLE_MAPS_SERVER_KEY с включённым Geocoding API` : why;
    }
    const g = r.results[0];
    return { lat: String(g.geometry.location.lat), lng: String(g.geometry.location.lng), address: g.formatted_address, placeId: g.place_id };
  } catch (e) {
    return `поиск адреса не сработал (${(e as Error).message})`;
  }
}
