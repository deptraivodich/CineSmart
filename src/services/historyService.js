/**
 * 210LoliPhim Watch History Service
 * Stores and manages user watch history in localStorage DB
 * Format: { username, movieId, title, originalTitle, poster, banner, imdb, year, quality, ageRating, season, episodesStatus, genres, episode, server, currentTime, duration, progressText, timestamp, watchedAt }
 */

import { generateSlug } from '../utils/slugUtils.js';

const HISTORY_STORAGE_KEY = '210loliphim_watch_history_db';

export function getResumeWatchUrl(item) {
  const movieSlug = generateSlug(item.title) || item.movieId;
  const params = new URLSearchParams({ resume: '1' });
  if (item.server) params.set('server', item.server);
  return `/movie/${movieSlug}/tap-${item.episode || '1'}?${params}`;
}

// Helper: Format current time as "giờ:phút - ngày/tháng/năm" (e.g. 16:05 - 15/08/2026)
export function formatWatchTime(date = new Date()) {
  const d = new Date(date);
  const hours = String(d.getHours()).padStart(2, '0');
  const minutes = String(d.getMinutes()).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const year = d.getFullYear();
  return `${hours}:${minutes} - ${day}/${month}/${year}`;
}

// Helper: Format seconds to "X phút Y giây" (e.g. 310s -> "5 phút 10 giây")
export function formatDurationToMinutesSeconds(seconds) {
  if (!seconds || isNaN(seconds) || seconds <= 0) return '0 giây';
  const totalSecs = Math.floor(seconds);
  const mins = Math.floor(totalSecs / 60);
  const secs = totalSecs % 60;
  if (mins === 0) return `${secs} giây`;
  if (secs === 0) return `${mins} phút`;
  return `${mins} phút ${secs} giây`;
}

// Helper: Read all history from localStorage
function getAllHistoryFromStorage() {
  try {
    const raw = localStorage.getItem(HISTORY_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch (e) {
    console.warn('[HistoryService] Failed to read history DB:', e);
  }
  return [];
}

// Helper: Save all history to localStorage
function saveAllHistoryToStorage(historyList) {
  try {
    localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(historyList));
    // Trigger custom event so other components can react immediately
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('210loliphim_history_updated'));
    }
  } catch (e) {
    console.error('[HistoryService] Failed to save history DB:', e);
  }
}

/**
 * Record or update watch history for a user
 * @param {string|null} username - User identifier or null for this browser's guest history
 * @param {object} movie - Movie object
 * @param {string|number} episode - Current episode watched
 * @param {string} server - Current playback version
 */
export function recordWatchHistory(username, movie, episode = '1', server = '') {
  if (username === undefined || !movie?.id) return;

  const historyList = getAllHistoryFromStorage();
  const movieIdStr = String(movie.id);
  const now = new Date();
  const timestamp = formatWatchTime(now);
  const watchedAt = now.getTime();

  // Find existing record for this user and movie
  const existingIndex = historyList.findIndex(
    item => item.username === username && String(item.movieId) === movieIdStr
  );

  const existing = existingIndex >= 0 ? historyList[existingIndex] : null;

  const sameStream = existing && String(existing.episode) === String(episode)
    && (!existing.server || existing.server === server);
  const finalCurrentTime = sameStream ? existing.currentTime || 0 : 0;
  const finalDuration = sameStream ? existing.duration || 0 : 0;

  const progressText = finalCurrentTime > 0 ? formatDurationToMinutesSeconds(finalCurrentTime) : '0 giây';

  const historyEntry = {
    id: `${username ?? ''}_${movieIdStr}`,
    username: username,
    movieId: movieIdStr,
    title: movie.title || 'Phim mới',
    originalTitle: movie.originalTitle || '',
    poster: movie.poster || 'https://images.unsplash.com/photo-1534447677768-be436bb09401?w=600',
    banner: movie.banner || movie.poster || '',
    imdb: movie.imdb || '8.0',
    year: movie.year || '2024',
    quality: movie.quality || '4K UltraHD',
    ageRating: movie.ageRating || 'T16',
    season: movie.season || 'Phần 1',
    episodesStatus: movie.episodesStatus || 'Tập hoàn tất',
    genres: Array.isArray(movie.genres) ? movie.genres : (movie.genres ? [movie.genres] : ['Phim bộ']),
    episode: String(episode),
    server,
    currentTime: Math.floor(finalCurrentTime),
    duration: Math.floor(finalDuration),
    progressText: progressText,
    timestamp: (sameStream && existing.timestamp) || timestamp,
    watchedAt: (sameStream && existing.watchedAt) || watchedAt
  };

  if (existingIndex >= 0) {
    historyList[existingIndex] = historyEntry;
  } else {
    historyList.push(historyEntry);
  }

  saveAllHistoryToStorage(historyList);
}

/**
 * Update playback position in history for current movie & episode
 */
export function updateWatchPlaybackPosition(username, movieId, episode, server, currentTime, duration = 0) {
  if (username === undefined || !movieId || !Number.isFinite(currentTime) || currentTime < 0) return;
  const historyList = getAllHistoryFromStorage();
  const movieIdStr = String(movieId);
  const item = historyList.find(
    entry => entry.username === username && String(entry.movieId) === movieIdStr
      && String(entry.episode) === String(episode) && entry.server === server
  );

  if (item) {
    const now = new Date();
    item.currentTime = Math.floor(currentTime);
    if (Number.isFinite(duration) && duration > 0) item.duration = Math.floor(duration);
    item.progressText = formatDurationToMinutesSeconds(currentTime);
    item.timestamp = formatWatchTime(now);
    item.watchedAt = now.getTime();
    saveAllHistoryToStorage(historyList);
  }
}

/**
 * Get history record for a specific user, movie and episode
 */
export function getMovieHistory(username, movieId) {
  if (username === undefined || !movieId) return null;
  const historyList = getAllHistoryFromStorage();
  return historyList.find(
    item => item.username === username && String(item.movieId) === String(movieId)
  ) || null;
}

/**
 * Get watch history for a specific user, sorted from newest to oldest
 * @param {string|null} username
 * @returns {Array} List of watch history items
 */
export function getUserWatchHistory(username) {
  if (username === undefined) return [];
  const historyList = getAllHistoryFromStorage();
  return historyList
    .filter(item => item.username === username)
    .sort((a, b) => (b.watchedAt || 0) - (a.watchedAt || 0));
}

/**
 * Delete a single history item for a user
 * @param {string|null} username
 * @param {string} movieId 
 */
export function deleteHistoryItem(username, movieId) {
  if (username === undefined || !movieId) return;
  const historyList = getAllHistoryFromStorage();
  const updated = historyList.filter(
    item => !(item.username === username && String(item.movieId) === String(movieId))
  );
  saveAllHistoryToStorage(updated);
}

/**
 * Clear entire watch history for a user
 * @param {string|null} username
 */
export function clearUserWatchHistory(username) {
  if (username === undefined) return;
  const historyList = getAllHistoryFromStorage();
  const updated = historyList.filter(item => item.username !== username);
  saveAllHistoryToStorage(updated);
}
