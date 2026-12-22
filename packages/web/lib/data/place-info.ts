import { googleMapsUrl, wazeUrl, type Place } from '@scourage/worklog-core';

/** What a worker sees about a place: how to get there and who to contact. The admin's internal notes stay out. */
export interface PlaceInfo {
  address: string;
  contactName: string;
  contactPhone: string;
  /** Minutes before the start the worker should be at the place (0 = no requirement). */
  arriveEarlyMins: number;
  /** '' when the place has no coordinates. */
  wazeUrl: string;
  mapsUrl: string;
}

export function placeInfo(place: Place | undefined): PlaceInfo {
  const located = Boolean(place?.lat && place.lng);
  return {
    address: place?.address ?? '',
    contactName: place?.contactName ?? '',
    contactPhone: place?.contactPhone ?? '',
    arriveEarlyMins: Number(place?.arriveEarlyMins) > 0 ? Number(place?.arriveEarlyMins) : 0,
    wazeUrl: located ? wazeUrl(place!.lat, place!.lng) : '',
    mapsUrl: located ? googleMapsUrl(place!.lat, place!.lng, place!.placeId) : '',
  };
}
