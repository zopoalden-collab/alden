const JSON_HEADERS = { 'Content-Type': 'application/json' };

async function request(url, options = {}) {
  const res = await fetch(url, {
    credentials: 'same-origin',
    ...options,
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { ok: false, error: 'invalid_json', raw: text.slice(0, 200) };
  }
  if (!res.ok) {
    const err = new Error(data?.message || data?.error || `HTTP ${res.status}`);
    err.status = res.status;
    err.payload = data;
    throw err;
  }
  return data;
}

export const api = {
  health: () => request('/api/health'),
  home: () => request('/api/home'),
  newPopular: (page = 1) =>
    request(`/api/new-popular?page=${encodeURIComponent(page)}`),
  clips: (page = 1, media = '') => {
    const qs = new URLSearchParams({ page: String(page) });
    if (media) qs.set('media', media);
    return request(`/api/clips?${qs.toString()}`);
  },
  genres: (media = 'movie') => request(`/api/genres?media=${encodeURIComponent(media)}`),
  discover: ({
    media = 'movie',
    genre = '',
    year = '',
    sort = 'popularity.desc',
    page = 1,
    anime = false,
    originalLanguage = '',
    originCountry = '',
    withoutGenres = '',
  }) => {
    const qs = new URLSearchParams({
      media,
      genre,
      year,
      sort,
      page: String(page),
      anime: anime ? '1' : '0',
    });
    if (originalLanguage) qs.set('original_language', originalLanguage);
    if (originCountry) qs.set('origin_country', originCountry);
    if (withoutGenres) qs.set('without_genres', withoutGenres);
    return request(`/api/discover?${qs.toString()}`);
  },
  search: (q, page = 1) =>
    request(`/api/search?q=${encodeURIComponent(q)}&page=${encodeURIComponent(page)}`),
  title: (media, id) => request(`/api/title/${encodeURIComponent(media)}/${encodeURIComponent(id)}`),
  season: (tvId, season) =>
    request(`/api/tv/${encodeURIComponent(tvId)}/season/${encodeURIComponent(season)}`),
  languages: () => request('/api/languages'),
  providers: () => request('/api/providers'),
  stream: ({
    media,
    id,
    lang = 'es-MX',
    season = 1,
    episode = 1,
    imdbId = '',
    fresh = false,
    exclude = [],
  }) => {
    const qs = new URLSearchParams({
      media,
      id: String(id),
      lang,
      season: String(season ?? 1),
      episode: String(episode ?? 1),
    });
    if (imdbId) qs.set('imdb_id', imdbId);
    if (fresh) qs.set('fresh', '1');
    if (Array.isArray(exclude) && exclude.length) qs.set('exclude', exclude.join(','));
    return request(`/api/stream?${qs.toString()}`);
  },
  subs: ({ tmdbId, imdbId = '', media = 'movie', season, episode, langs = 'es,en' }) => {
    const qs = new URLSearchParams({ tmdb_id: String(tmdbId), media, langs });
    if (imdbId) qs.set('imdb_id', imdbId);
    if (season !== undefined && season !== null && season !== '') {
      qs.set('season', String(season));
    }
    if (episode !== undefined && episode !== null && episode !== '') {
      qs.set('episode', String(episode));
    }
    return request(`/api/subs?${qs.toString()}`);
  },
  tvChannels: (refresh = false) => request(`/api/tv/channels${refresh ? '?refresh=1' : ''}`),
  tvResolve: (source, id) =>
    request(`/api/tv/resolve?source=${encodeURIComponent(source)}&id=${encodeURIComponent(id)}`),
  library: () => request('/api/library'),
  toggleWatchlist: (item) =>
    request('/api/library/watchlist', {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify(item),
    }),
  toggleLike: (item) =>
    request('/api/library/likes', {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify(item),
    }),
  saveProgress: (item) =>
    request('/api/library/progress', {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify(item),
    }),
  clearHistory: (media = '', tmdbId = '') => {
    const qs = new URLSearchParams();
    if (media) qs.set('media', media);
    if (tmdbId !== '' && tmdbId !== null && tmdbId !== undefined) {
      qs.set('tmdb_id', String(tmdbId));
    }
    return request(`/api/library/history${qs.toString() ? `?${qs.toString()}` : ''}`, {
      method: 'DELETE',
    });
  },
};

