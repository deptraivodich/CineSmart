import React, { useState } from 'react';
import { validStream } from '../../utils/movieImport.js';

export default function EpisodeQualityEditor({ movie, onChange }) {
  const [selectedSource, setSelectedSource] = useState('');
  const sources = new Map();
  const servers = Array.isArray(movie.servers) ? movie.servers : [];
  for (const server of [...servers, { episodes: movie.episodes }]) {
    const episodes = Array.isArray(server?.episodes) ? server.episodes : [];
    for (const [index, episode] of episodes.entries()) {
      const sourceUrl = String(episode?.url || episode?.m3u8Url || '').trim();
      if (!validStream(sourceUrl) || sources.has(sourceUrl)) continue;
      const name = String(episode.name || episode.number || index + 1);
      sources.set(sourceUrl, server.name ? `${server.name} · ${name}` : name);
    }
  }

  if (!sources.size) return null;

  const sourceUrl = sources.has(selectedSource) ? selectedSource : sources.keys().next().value;
  const variants = Array.isArray(movie.upscaledSources) ? movie.upscaledSources : [];
  const variantUrl = variants.find(variant => variant?.sourceUrl === sourceUrl)?.url || '';
  const fieldClass = 'w-full p-2 rounded-lg bg-surface border border-glass-border text-white text-xs';

  return (
    <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
      <label className="text-xs text-gray-300 space-y-1">
        <span>Nguồn phát</span>
        <select className={fieldClass} value={sourceUrl} onChange={event => setSelectedSource(event.target.value)}>
          {[...sources].map(([url, label]) => <option key={url} value={url}>{label}</option>)}
        </select>
      </label>
      <label className="text-xs text-gray-300 space-y-1">
        <span>Link 1080p Lanczos (tùy chọn)</span>
        <input
          className={fieldClass}
          type="url"
          value={variantUrl}
          placeholder="https://…/tap-1080p.mp4"
          onChange={event => {
            const url = event.target.value;
            const remaining = variants.filter(variant => variant?.sourceUrl !== sourceUrl);
            onChange(url ? [...remaining, { sourceUrl, url }] : remaining);
          }}
        />
      </label>
    </div>
  );
}
