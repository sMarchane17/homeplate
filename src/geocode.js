// Adresse -> position, avec OpenStreetMap (gratuit, sans clé, usage modéré : 1 requête par seconde au maximum).
export async function geocode(address, city) {
  const url = new URL('https://nominatim.openstreetmap.org/search');
  url.search = new URLSearchParams({ q: `${address}, ${city}, Canada`, format: 'json', limit: '1', countrycodes: 'ca' });
  const r = await fetch(url, { headers: { 'User-Agent': 'homeplate (github.com/sMarchane17/homeplate)' }, signal: AbortSignal.timeout(6000) });
  if (!r.ok) throw new Error(`Géocodage ${r.status}`);
  const [found] = await r.json();
  return found ? [Number(found.lat), Number(found.lon)] : null;
}
