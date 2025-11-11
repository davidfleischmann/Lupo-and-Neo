const STORAGE_KEY = 'lupoNeoFavorites';
const NOMINATIM_HEADERS = {
  'Accept-Language': 'en',
  'User-Agent': 'LupoNeoActivityScout/1.0 (+https://github.com/davidfleischmann/Lupo-and-Neo)',
};
const AUTOCOMPLETE_MIN_CHARS = 3;
const AUTOCOMPLETE_DEBOUNCE_MS = 300;

const el = {
  useLocationBtn: document.getElementById('useLocationBtn'),
  detectLocationBtn: document.getElementById('detectLocationBtn'),
  shareFavoritesBtn: document.getElementById('shareFavoritesBtn'),
  searchForm: document.getElementById('searchForm'),
  locationInput: document.getElementById('locationInput'),
  radiusInput: document.getElementById('radiusInput'),
  weatherSummary: document.getElementById('weatherSummary'),
  weatherLocation: document.getElementById('weatherLocation'),
  activitySuggestions: document.getElementById('activitySuggestions'),
  resultsList: document.getElementById('resultsList'),
  resultsMeta: document.getElementById('resultsMeta'),
  favoritesList: document.getElementById('favoritesList'),
  toast: document.getElementById('toast'),
  placeTemplate: document.getElementById('placeTemplate'),
  suggestionsList: document.getElementById('suggestionsList'),
};

const state = {
  coords: null,
  locationLabel: null,
  radiusKm: parseInt(el.radiusInput.value, 10),
  weather: null,
  places: [],
  favorites: loadFavorites(),
  suggestions: [],
  activeSuggestion: -1,
  loading: {
    weather: false,
    places: false,
  },
};

let toastTimer;
let suggestionTimer;
let suggestionAbortController;

function init() {
  attachEvents();
  renderFavorites();
}

function attachEvents() {
  [el.useLocationBtn, el.detectLocationBtn]
    .filter(Boolean)
    .forEach((btn) => btn.addEventListener('click', handleUseLocation));
  el.searchForm.addEventListener('submit', handleSearchSubmit);
  el.resultsList.addEventListener('click', handlePlaceAction);
  el.favoritesList.addEventListener('click', handleFavoriteAction);
  el.shareFavoritesBtn.addEventListener('click', shareFavorites);
  el.locationInput.addEventListener('input', handleLocationInput);
  el.locationInput.addEventListener('keydown', handleSuggestionKeydown);
  el.locationInput.addEventListener('blur', () => {
    clearSuggestionTimer();
    setTimeout(clearSuggestions, 120);
  });
  el.suggestionsList?.addEventListener('mousedown', handleSuggestionPointer);
}

async function handleUseLocation(event) {
  if (!navigator.geolocation) {
    toast('Geolocation is unavailable in this browser.');
    return;
  }
  const triggerButton = event?.currentTarget;
  setLocationButtonState(triggerButton, true);
  navigator.geolocation.getCurrentPosition(
    async (pos) => {
      const { latitude, longitude } = pos.coords;
      const label =
        (await reverseGeocode(latitude, longitude)) || 'Your location';
      await runForCoordinates({
        lat: latitude,
        lon: longitude,
        label,
        radiusKm: parseInt(el.radiusInput.value, 10),
      });
      setLocationButtonState(triggerButton, false);
    },
    (err) => {
      toast(err.message || 'Unable to get your location.');
      setLocationButtonState(triggerButton, false);
    },
    { enableHighAccuracy: true, timeout: 10000 }
  );
}

async function handleSearchSubmit(event) {
  event.preventDefault();
  clearSuggestions();
  const query = el.locationInput.value.trim();
  if (!query) {
    toast('Enter a location to search.');
    return;
  }
  const radiusKm = parseInt(el.radiusInput.value, 10);
  setMeta(`Looking up “${query}”…`);
  try {
    const location = await geocode(query);
    if (!location) {
      throw new Error('No matches found. Try another place name.');
    }
    await runForCoordinates({
      lat: location.lat,
      lon: location.lon,
      label: location.label,
      radiusKm,
    });
  } catch (error) {
    console.error(error);
    toast(error.message || 'Search failed.');
    setMeta('Search failed — try again.');
  }
}

function handleLocationInput(event) {
  const query = event.target.value.trim();
  clearSuggestionTimer();
  if (query.length < AUTOCOMPLETE_MIN_CHARS) {
    clearSuggestions();
    return;
  }
  suggestionTimer = setTimeout(() => fetchSuggestions(query), AUTOCOMPLETE_DEBOUNCE_MS);
}

function handleSuggestionKeydown(event) {
  if (!state.suggestions.length) return;
  if (event.key === 'ArrowDown') {
    event.preventDefault();
    state.activeSuggestion =
      state.activeSuggestion >= state.suggestions.length - 1
        ? 0
        : state.activeSuggestion + 1;
    updateSuggestionHighlight();
  } else if (event.key === 'ArrowUp') {
    event.preventDefault();
    state.activeSuggestion =
      state.activeSuggestion <= 0
        ? state.suggestions.length - 1
        : state.activeSuggestion - 1;
    updateSuggestionHighlight();
  } else if (event.key === 'Enter' && state.activeSuggestion > -1) {
    event.preventDefault();
    selectSuggestion(state.activeSuggestion);
  } else if (event.key === 'Escape') {
    clearSuggestions();
  }
}

function handleSuggestionPointer(event) {
  const option = event.target.closest('li[data-index]');
  if (!option) return;
  event.preventDefault();
  selectSuggestion(Number(option.dataset.index));
}

async function fetchSuggestions(query) {
  try {
    suggestionAbortController?.abort();
  } catch (error) {
    // ignore abort errors
  }
  suggestionAbortController = new AbortController();
  const url = new URL('https://nominatim.openstreetmap.org/search');
  url.searchParams.set('q', query);
  url.searchParams.set('format', 'json');
  url.searchParams.set('limit', '5');
  url.searchParams.set('addressdetails', '1');
  try {
    const res = await fetch(url.toString(), {
      headers: NOMINATIM_HEADERS,
      signal: suggestionAbortController.signal,
    });
    if (!res.ok) throw new Error('Suggestion lookup failed.');
    const data = await res.json();
    state.suggestions = data.map((item) => ({
      id: item.place_id,
      label: item.display_name,
      subtitle: formatSuggestionSubtitle(item.address),
      lat: Number(item.lat),
      lon: Number(item.lon),
    }));
    state.activeSuggestion = -1;
    renderSuggestions();
  } catch (error) {
    if (error.name === 'AbortError') return;
    console.warn('Autocomplete failed', error);
    clearSuggestions();
  }
}

function formatSuggestionSubtitle(address = {}) {
  const locality =
    address.neighbourhood ||
    address.suburb ||
    address.city ||
    address.town ||
    address.village ||
    address.county;
  const region = address.state || address.region || address.country;
  return [locality, region].filter(Boolean).join(', ');
}

function renderSuggestions() {
  if (!el.suggestionsList) return;
  el.suggestionsList.innerHTML = '';
  if (!state.suggestions.length) {
    el.suggestionsList.hidden = true;
    if (el.locationInput) {
      el.locationInput.setAttribute('aria-expanded', 'false');
      el.locationInput.removeAttribute('aria-activedescendant');
    }
    return;
  }
  const fragment = document.createDocumentFragment();
  state.suggestions.forEach((suggestion, index) => {
    const item = document.createElement('li');
    item.dataset.index = String(index);
    item.setAttribute('role', 'option');
    item.id = `suggestion-option-${index}`;
    const primary = document.createElement('div');
    primary.textContent = suggestion.label;
    item.appendChild(primary);
    if (suggestion.subtitle) {
      const secondary = document.createElement('span');
      secondary.textContent = suggestion.subtitle;
      item.appendChild(secondary);
    }
    fragment.appendChild(item);
  });
  el.suggestionsList.appendChild(fragment);
  el.suggestionsList.hidden = false;
  el.locationInput?.setAttribute('aria-expanded', 'true');
  updateSuggestionHighlight();
}

function updateSuggestionHighlight() {
  const options = el.suggestionsList?.querySelectorAll('li') || [];
  options.forEach((option, index) => {
    const isActive = index === state.activeSuggestion;
    option.classList.toggle('active', isActive);
    option.setAttribute('aria-selected', isActive ? 'true' : 'false');
    if (isActive) {
      el.locationInput?.setAttribute('aria-activedescendant', option.id);
    }
  });
  if (state.activeSuggestion === -1) {
    el.locationInput?.removeAttribute('aria-activedescendant');
  }
}

function selectSuggestion(index) {
  const suggestion = state.suggestions[index];
  if (!suggestion) return;
  clearSuggestionTimer();
  el.locationInput.value = suggestion.label;
  clearSuggestions();
  const radiusKm = parseInt(el.radiusInput.value, 10);
  runForCoordinates({
    lat: suggestion.lat,
    lon: suggestion.lon,
    label: suggestion.label,
    radiusKm,
  });
}

function clearSuggestions() {
  state.suggestions = [];
  state.activeSuggestion = -1;
  if (el.suggestionsList) {
    el.suggestionsList.innerHTML = '';
    el.suggestionsList.hidden = true;
  }
  if (el.locationInput) {
    el.locationInput.setAttribute('aria-expanded', 'false');
    el.locationInput.removeAttribute('aria-activedescendant');
  }
}

function clearSuggestionTimer() {
  if (!suggestionTimer) return;
  clearTimeout(suggestionTimer);
  suggestionTimer = null;
}

async function runForCoordinates({ lat, lon, label, radiusKm }) {
  state.coords = { lat, lon };
  state.locationLabel = label;
  state.radiusKm = radiusKm;
  setMeta(`Loading data for ${label}…`);
  setWeatherLocation(label);
  setWeatherLoading(true);
  setPlacesLoading(true);
  try {
    const [weather, places] = await Promise.all([
      fetchWeather(lat, lon),
      fetchPlayAreas(lat, lon, radiusKm),
    ]);
    state.weather = weather;
    state.places = annotatePlaces(places, { lat, lon });
    renderWeather();
    renderActivities();
    renderPlaces();
    setMeta(
      `${state.places.length} play area${
        state.places.length === 1 ? '' : 's'
      } within ${radiusKm} km.`
    );
  } catch (error) {
    console.error(error);
    toast(error.message || 'Unable to load data.');
    el.resultsList.innerHTML =
      '<p class="error">Unable to load play areas right now.</p>';
    state.places = [];
  } finally {
    setWeatherLoading(false);
    setPlacesLoading(false);
  }
}

async function geocode(query) {
  const url = new URL('https://nominatim.openstreetmap.org/search');
  url.searchParams.set('q', query);
  url.searchParams.set('format', 'json');
  url.searchParams.set('limit', '1');
  const res = await fetch(url.toString(), { headers: NOMINATIM_HEADERS });
  if (!res.ok) throw new Error('Geocoding failed.');
  const data = await res.json();
  if (!data.length) return null;
  return {
    lat: Number(data[0].lat),
    lon: Number(data[0].lon),
    label: data[0].display_name,
  };
}

async function reverseGeocode(lat, lon) {
  const url = new URL('https://nominatim.openstreetmap.org/reverse');
  url.searchParams.set('lat', lat);
  url.searchParams.set('lon', lon);
  url.searchParams.set('format', 'json');
  try {
    const res = await fetch(url.toString(), { headers: NOMINATIM_HEADERS });
    if (!res.ok) throw new Error('Reverse geocoding failed.');
    const data = await res.json();
    return data.display_name;
  } catch (error) {
    console.warn('Reverse geocoding failed', error);
    return null;
  }
}

async function fetchWeather(lat, lon) {
  const url = new URL('https://api.open-meteo.com/v1/forecast');
  url.searchParams.set('latitude', lat);
  url.searchParams.set('longitude', lon);
  url.searchParams.set(
    'current',
    ['temperature_2m', 'apparent_temperature', 'precipitation', 'wind_speed_10m']
      .join(',')
  );
  url.searchParams.set('timezone', 'auto');
  const res = await fetch(url);
  if (!res.ok) throw new Error('Weather lookup failed.');
  const data = await res.json();
  if (!data.current) throw new Error('Weather unavailable.');
  return {
    temperature: data.current.temperature_2m,
    apparent: data.current.apparent_temperature,
    precipitation: data.current.precipitation,
    wind: data.current.wind_speed_10m,
    time: data.current.time,
  };
}

async function fetchPlayAreas(lat, lon, radiusKm) {
  const radiusMeters = Math.min(radiusKm * 1000, 20000); // limit to 20km
  const query = `
    [out:json][timeout:25];
    (
      node(around:${radiusMeters},${lat},${lon})[leisure=dog_park];
      way(around:${radiusMeters},${lat},${lon})[leisure=dog_park];
      node(around:${radiusMeters},${lat},${lon})[leisure=park];
      way(around:${radiusMeters},${lat},${lon})[leisure=park];
      node(around:${radiusMeters},${lat},${lon})[leisure=playground];
      way(around:${radiusMeters},${lat},${lon})[leisure=playground];
      node(around:${radiusMeters},${lat},${lon})[leisure=common];
    );
    out center 60;
  `;
  const url = `https://overpass-api.de/api/interpreter?data=${encodeURIComponent(
    query
  )}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error('Play area lookup failed.');
  const data = await res.json();
  return data.elements || [];
}

function annotatePlaces(elements, origin) {
  const seen = new Set();
  return elements
    .map((item) => normalizePlace(item, origin))
    .filter((item) => item && !seen.has(item.id))
    .map((item) => {
      seen.add(item.id);
      return item;
    })
    .slice(0, 40);
}

function normalizePlace(item, origin) {
  const coords =
    item.type === 'node'
      ? { lat: item.lat, lon: item.lon }
      : item.center || item;
  if (!coords?.lat || !coords?.lon) return null;
  const title =
    item.tags?.name ||
    item.tags?.['addr:street'] ||
    item.tags?.['addr:place'] ||
    'Unnamed spot';
  const category = deriveCategory(item.tags);
  return {
    id: `${item.type}-${item.id}`,
    name: title,
    category,
    lat: coords.lat,
    lon: coords.lon,
    tags: item.tags || {},
    distanceKm: origin
      ? haversine(
          origin.lat,
          origin.lon,
          Number(coords.lat),
          Number(coords.lon)
        )
      : null,
    mapUrl: `https://www.google.com/maps/search/?api=1&query=${coords.lat},${coords.lon}`,
  };
}

function deriveCategory(tags = {}) {
  if (tags.leisure === 'dog_park') return 'Dog park';
  if (tags.leisure === 'park') return 'Park';
  if (tags.leisure === 'playground') return 'Playground';
  if (tags.leisure === 'common') return 'Common green';
  if (tags.amenity === 'sports_centre') return 'Sports center';
  return 'Outdoor space';
}

function renderWeather() {
  if (!state.weather) {
    el.weatherSummary.textContent = 'Weather data is unavailable.';
    el.weatherSummary.classList.add('empty');
    return;
  }
  const { temperature, apparent, wind, precipitation } = state.weather;
  el.weatherSummary.classList.remove('empty');
  el.weatherSummary.innerHTML = `
    <div class="weather-row">
      <p><strong>Temp:</strong> ${Math.round(temperature)}°C</p>
      <p><strong>Feels like:</strong> ${Math.round(apparent)}°C</p>
    </div>
    <div class="weather-row">
      <p><strong>Wind:</strong> ${wind.toFixed(1)} m/s</p>
      <p><strong>Precip:</strong> ${precipitation.toFixed(1)} mm</p>
    </div>
    <p class="muted">Updated ${new Date(state.weather.time).toLocaleTimeString()}</p>
  `;
}

function renderActivities() {
  const suggestions = suggestActivities(state.weather);
  el.activitySuggestions.classList.remove('empty');
  el.activitySuggestions.innerHTML = suggestions
    .map((item) => `<li>${item}</li>`)
    .join('');
}

function renderPlaces() {
  if (!state.places.length) {
    el.resultsList.classList.add('empty');
    el.resultsList.innerHTML =
      '<p>No play areas found within this radius. Try a larger search.</p>';
    return;
  }
  el.resultsList.classList.remove('empty');
  el.resultsList.innerHTML = '';
  state.places.forEach((place) => {
    const node = renderPlaceCard(place);
    el.resultsList.appendChild(node);
  });
}

function renderPlaceCard(place) {
  const tpl = el.placeTemplate.content.cloneNode(true);
  const card = tpl.querySelector('.place-card');
  card.dataset.id = place.id;
  card.querySelector('.place-name').textContent = place.name;
  card.querySelector('.place-tags').textContent = `${place.category} ${
    place.tags?.surface ? `• Surface: ${place.tags.surface}` : ''
  }`;
  card.querySelector('.place-distance').textContent = place.distanceKm
    ? `${place.distanceKm.toFixed(1)} km away`
    : '';
  const mapLink = card.querySelector('a');
  mapLink.href = place.mapUrl;
  mapLink.setAttribute('aria-label', `Open ${place.name} in Google Maps`);
  const button = card.querySelector('button');
  const isFavorite = Boolean(
    state.favorites.find((fav) => fav.id === place.id)
  );
  button.textContent = isFavorite ? 'Remove favorite' : 'Save to favorites';
  button.classList.toggle('secondary', isFavorite);
  button.dataset.action = isFavorite ? 'remove' : 'save';
  button.dataset.id = place.id;
  button.type = 'button';
  return card;
}

function renderFavorites() {
  if (!state.favorites.length) {
    el.favoritesList.classList.add('empty');
    el.favoritesList.innerHTML =
      '<p>No favorites yet. Save a few spots to keep track of them.</p>';
    return;
  }
  el.favoritesList.classList.remove('empty');
  el.favoritesList.innerHTML = '';
  state.favorites.forEach((fav) => {
    const li = document.createElement('div');
    li.className = 'card place-card';
    li.dataset.id = fav.id;
    li.innerHTML = `
      <header>
        <h3 class="place-name">${fav.name}</h3>
        <p class="place-tags">${fav.category}</p>
      </header>
      <div class="place-actions">
        <a class="secondary small" target="_blank" rel="noopener" href="${fav.mapUrl}">
          Open in Maps
        </a>
        <button class="primary small" data-action="remove" data-id="${fav.id}" type="button">
          Remove
        </button>
      </div>
    `;
    el.favoritesList.appendChild(li);
  });
}

function handlePlaceAction(event) {
  const button = event.target.closest('button[data-id]');
  if (!button) return;
  const { id, action } = button.dataset;
  const place = state.places.find((p) => p.id === id);
  if (!place) return;
  if (action === 'save') {
    addFavorite(place);
    toast('Saved to favorites');
  } else {
    removeFavorite(id);
    toast('Removed from favorites');
  }
  renderPlaces();
  renderFavorites();
}

function handleFavoriteAction(event) {
  const button = event.target.closest('button[data-action="remove"]');
  if (!button) return;
  const { id } = button.dataset;
  removeFavorite(id);
  renderPlaces();
  renderFavorites();
  toast('Removed from favorites');
}

function addFavorite(place) {
  if (state.favorites.some((fav) => fav.id === place.id)) return;
  state.favorites.push({
    id: place.id,
    name: place.name,
    category: place.category,
    mapUrl: place.mapUrl,
  });
  persistFavorites();
}

function removeFavorite(id) {
  state.favorites = state.favorites.filter((fav) => fav.id !== id);
  persistFavorites();
}

function shareFavorites() {
  if (!state.favorites.length) {
    toast('Save favorite spots before sharing.');
    return;
  }
  const summary = buildShareSummary(state.favorites);
  if (navigator.share) {
    navigator
      .share({
        title: 'Lupo & Neo favorite spots',
        text: summary,
      })
      .catch((err) => {
        if (err.name !== 'AbortError') {
          console.warn('Share failed', err);
          copyToClipboard(summary);
        }
      });
  } else {
    copyToClipboard(summary);
  }
}

function buildShareSummary(list) {
  const rows = list
    .map((fav, index) => `${index + 1}. ${fav.name} — ${fav.mapUrl}`)
    .join('\n');
  return `Dog-friendly favorites from Lupo & Neo:\n${rows}`;
}

async function copyToClipboard(text) {
  try {
    await navigator.clipboard.writeText(text);
    toast('Copied favorites to clipboard');
  } catch (error) {
    console.warn('Clipboard failed', error);
    toast('Unable to copy automatically. Here you go:');
    alert(text);
  }
}

function suggestActivities(weather) {
  if (!weather) {
    return [
      'Fetch weather first to get tailored suggestions.',
      'Indoor nose-work and snuffle mats are safe all-weather choices.',
    ];
  }
  const { temperature, wind, precipitation, apparent } = weather;
  const ideas = [];
  if (precipitation > 2) {
    ideas.push(
      'Heavy precipitation: focus on indoor agility ladders or treat puzzles.',
      'Schedule short potty breaks with quick towel-dry stations.'
    );
  } else if (precipitation > 0.2) {
    ideas.push(
      'Light drizzle: bring a waterproof coat, limit sprint intervals to 10 minutes.'
    );
  } else {
    ideas.push('Dry weather: plan lure-coursing bursts or recall games.');
  }
  if (temperature < 8 || apparent < 6) {
    ideas.push(
      'Chilly temps: layer a fleece or insulated coat and keep sessions brisk.'
    );
  } else if (temperature > 28) {
    ideas.push(
      'Hot weather: chase games at dawn/dusk, carry water, rest on grass or shaded paths.'
    );
  } else {
    ideas.push('Mild temps: try scent trails plus off-leash zoomies in fenced parks.');
  }
  if (wind > 8) {
    ideas.push('Windy: practice impulse-control indoors or use wind-safe court areas.');
  } else {
    ideas.push('Calm wind: set up lightweight agility equipment outdoors.');
  }
  return ideas;
}

function loadFavorites() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch (error) {
    console.warn('Failed to parse favorites', error);
    return [];
  }
}

function persistFavorites() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state.favorites));
  } catch (error) {
    console.warn('Failed to save favorites', error);
  }
}

function setWeatherLocation(label) {
  el.weatherLocation.textContent = label;
}

function setWeatherLoading(isLoading) {
  state.loading.weather = isLoading;
  if (isLoading) {
    el.weatherSummary.textContent = 'Loading weather…';
    el.weatherSummary.classList.add('empty');
  }
}

function setPlacesLoading(isLoading) {
  state.loading.places = isLoading;
  if (isLoading) {
    el.resultsList.classList.add('empty');
    el.resultsList.innerHTML = '<p>Loading play areas…</p>';
  }
}

function setMeta(text) {
  el.resultsMeta.textContent = text;
}

function setLocationButtonState(button, isLoading) {
  if (!button) return;
  if (isLoading) {
    button.dataset.originalLabel = button.textContent;
    button.disabled = true;
    button.textContent = 'Locating…';
  } else {
    button.disabled = false;
    button.textContent = button.dataset.originalLabel || 'Use my location';
  }
}

function toast(message) {
  if (!el.toast) {
    alert(message);
    return;
  }
  if (el.toast.open) el.toast.close();
  el.toast.textContent = message;
  try {
    el.toast.show();
  } catch (error) {
    console.warn('Dialog show failed', error);
  }
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    if (el.toast.open) el.toast.close();
  }, 2500);
}

function haversine(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

const toRad = (value) => (value * Math.PI) / 180;

init();
