export const MAX_DELIVERY_RADIUS_KM = 20;

import type { City } from "./schemas";

export const CITY_DEFAULT_COORDS: Record<City, { lat: number; lng: number }> = {
  Bengaluru: { lat: 12.9716, lng: 77.5946 },
  Chennai: { lat: 13.0827, lng: 80.2707 },
  Delhi: { lat: 28.6139, lng: 77.209 },
  Hyderabad: { lat: 17.385, lng: 78.4867 },
  Mumbai: { lat: 19.076, lng: 72.8777 },
  Pune: { lat: 18.5204, lng: 73.8567 },
};

const EARTH_RADIUS_KM = 6371;
const AVG_SPEED_KM_PER_MIN = 0.4; // ~24 km/h city delivery speed
const DISPATCH_BUFFER_MIN = 3;

export function haversineDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(EARTH_RADIUS_KM * c * 100) / 100;
}

export function calculateEta(params: {
  prepMinutes: number;
  restaurantLat: number;
  restaurantLng: number;
  userLat: number;
  userLng: number;
}) {
  const distanceKm = haversineDistanceKm(
    params.restaurantLat,
    params.restaurantLng,
    params.userLat,
    params.userLng
  );
  const travelMinutes = Math.max(
    5,
    Math.round(distanceKm / AVG_SPEED_KM_PER_MIN + DISPATCH_BUFFER_MIN)
  );
  return {
    distance_km: distanceKm,
    prep_minutes: params.prepMinutes,
    travel_minutes: travelMinutes,
    total_eta_minutes: params.prepMinutes + travelMinutes,
  };
}
