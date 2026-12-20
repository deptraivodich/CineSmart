import React, { useEffect, useRef, useImperativeHandle, forwardRef } from 'react';
import Artplayer from 'artplayer';
import Hls from 'hls.js';

const streamType = (url) => url?.toLowerCase().includes('.m3u8') ? 'm3u8' : 'auto';
const QUALITY_SWITCH_TIMEOUT = 15000;

/**
 * Phase 2: VideoPlayer Component (Artplayer + Hls.js)
 * High-performance .m3u8 stream player for KKPhim streaming sources.
 * Features:
 * - Hls.js stream decoding & binding to Artplayer
 * - Auto Quality selector menu (720p, 1080p, Auto) from Hls levels
 * - Custom controls: Seek -10s and Seek +10s (SVG icons)
 * - Neon Red theme (#e50914)
 * - Exposes play(), pause(), seek() via useImperativeHandle
 */
const VideoPlayer = forwardRef(({ 
  url, 
  upscaledUrl,
  poster, 
  title = "KKPhim Stream", 
  autoPlay = false,
  onTimeUpdate,
  onPlay,
  onPause,
  hasPrevEpisode = false,
  hasNextEpisode = false,
  onPrevEpisode,
  onNextEpisode,
  className = "" 
}, ref) => {
  const artRef = useRef(null);
  const artInstanceRef = useRef(null);
  const hlsInstanceRef = useRef(null);
  const pendingStartRef = useRef(null);
  const applyPendingStartRef = useRef(null);
  const epActionsRef = useRef({ hasPrevEpisode, hasNextEpisode, onPrevEpisode, onNextEpisode });

  const syncEpisodeControlState = (controlName, enabled) => {
    const controlEl = artInstanceRef.current?.controls?.[controlName];
    const btn = controlEl?.querySelector('button');
    if (!btn) return;
    btn.classList.toggle('text-white', enabled);
    btn.classList.toggle('hover:text-[#e50914]', enabled);
    btn.classList.toggle('cursor-pointer', enabled);
    btn.classList.toggle('text-white/35', !enabled);
    btn.classList.toggle('cursor-not-allowed', !enabled);
    btn.setAttribute('aria-disabled', String(!enabled));
  };

  useEffect(() => {
    epActionsRef.current = { hasPrevEpisode, hasNextEpisode, onPrevEpisode, onNextEpisode };
    syncEpisodeControlState('prev-episode', hasPrevEpisode);
    syncEpisodeControlState('next-episode', hasNextEpisode);
  }, [hasPrevEpisode, hasNextEpisode, onPrevEpisode, onNextEpisode]);

  // Expose imperative handle methods for parent components
  useImperativeHandle(ref, () => ({
    playFrom: (seconds) => {
      pendingStartRef.current = seconds;
      applyPendingStartRef.current?.();
    },
    play: () => {
      if (artInstanceRef.current) artInstanceRef.current.play();
    },
    pause: () => {
      if (artInstanceRef.current) artInstanceRef.current.pause();
    },
    seek: (seconds) => {
      if (artInstanceRef.current) {
        const currentTime = artInstanceRef.current.currentTime;
        artInstanceRef.current.currentTime = Math.max(0, currentTime + seconds);
      }
    },
    seekTo: (timeInSeconds) => {
      if (artInstanceRef.current) {
        artInstanceRef.current.currentTime = Math.max(0, timeInSeconds);
      }
    },
    getCurrentTime: () => {
      return artInstanceRef.current ? artInstanceRef.current.currentTime : 0;
    },
    getDuration: () => {
      return artInstanceRef.current ? artInstanceRef.current.duration : 0;
    },
    getInstance: () => artInstanceRef.current,
  }));

  useEffect(() => {
    if (!artRef.current) return;

    // Clean up previous instances if re-rendering
    if (artInstanceRef.current) {
      artInstanceRef.current.destroy(true);
    }
    if (hlsInstanceRef.current) {
      hlsInstanceRef.current.destroy();
    }

    let activeUrl = url;
    let pendingSwitch = null;
    let switchTimer;
    let originalLevel = -1;
    let browserJob = null;
    let browserReady = false;
    let browserTimer;
    let browserAfterSwitch = false;
    const allowOriginalCors = /^https:\/\/upload\.wikimedia\.org\//i.test(url);
    const qualityMenu = document.createElement('details');
    qualityMenu.className = 'relative';
    qualityMenu.innerHTML = `
        <summary aria-label="Chất lượng: Gốc" class="art-icon !w-auto list-none px-1.5 text-xs font-bold text-white hover:text-red-500 [&::-webkit-details-marker]:hidden">Gốc</summary>
        <div class="absolute bottom-full right-0 z-10 mb-1 min-w-max rounded bg-black/90 p-1 text-xs text-white shadow-lg">
          <button type="button" data-source="original" aria-pressed="true" class="block w-full rounded px-3 py-2 text-left hover:bg-white/15 aria-pressed:text-red-400 disabled:opacity-50">Gốc (mặc định)</button>
          <button type="button" data-source="browser" aria-pressed="false" class="block w-full rounded px-3 py-2 text-left hover:bg-white/15 aria-pressed:text-red-400 disabled:opacity-50">1080p Lanczos</button>
          ${upscaledUrl ? '<button type="button" data-source="file" aria-pressed="false" class="block w-full rounded px-3 py-2 text-left hover:bg-white/15 aria-pressed:text-red-400 disabled:opacity-50">1080p (bản có sẵn)</button>' : ''}
        </div>
    `;
    qualityMenu.addEventListener('click', event => {
      event.stopPropagation();
      const choice = event.target.closest('button[data-source]');
      if (!choice || pendingSwitch) return;
      closeQualityMenu();
      const mode = choice.dataset.source;
      const nextUrl = mode === 'file' ? upscaledUrl : url;
      if (nextUrl !== activeUrl) {
        browserAfterSwitch = mode === 'browser';
        switchSource(nextUrl);
      } else if (mode === 'browser') {
        enableBrowserLanczos();
      } else {
        stopBrowserLanczos();
        syncQualityMenu();
      }
    });
    qualityMenu.addEventListener('focusout', event => {
      if (!qualityMenu.contains(event.relatedTarget)) qualityMenu.open = false;
    });
    qualityMenu.addEventListener('keydown', event => {
      if (event.key === 'Escape' && qualityMenu.open) {
        event.stopPropagation();
        closeQualityMenu();
      }
    });

    // Initialize Artplayer with Neon Red Theme and Custom Controls
    const art = new Artplayer({
      container: artRef.current,
      url: url,
      poster: poster || '',
      title: title,
      type: streamType(url),
      moreVideoAttr: allowOriginalCors ? { crossOrigin: 'anonymous' } : {},
      volume: 0.8,
      isLive: false,
      muted: false,
      autoplay: autoPlay,
      pip: true,
      autoSize: false,
      autoMini: false,
      screenshot: true,
      setting: true,
      loop: false,
      flip: true,
      playbackRate: true,
      aspectRatio: true,
      fullscreen: true,
      fullscreenWeb: true,
      subtitleOffset: true,
      miniProgressBar: true,
      mutex: true,
      backdrop: true,
      playsInline: true,
      theme: '#e50914', // Neon red theme accent
      
      // Custom Controls for -10s and +10s
      controls: [
        {
          name: 'upscaled-quality',
          position: 'right',
          index: 3,
          html: qualityMenu,
        },
        {
          name: 'rewind-10',
          position: 'left',
          index: 10,
          html: `
            <button class="art-icon !w-auto px-1.5 gap-0.5 whitespace-nowrap flex items-center justify-center text-white hover:text-[#e50914] transition-colors" title="Lùi 10 giây">
              <svg class="w-5 h-5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12.066 11.2a1 1 0 000 1.6l5.334 4A1 1 0 0019 16V8a1 1 0 00-1.6-.8l-5.334 4zM4.066 11.2a1 1 0 000 1.6l5.334 4A1 1 0 0011 16V8a1 1 0 00-1.6-.8l-5.334 4z"/>
              </svg>
              <span class="text-[11px] font-bold leading-none">-10s</span>
            </button>
          `,
          click: function () {
            art.currentTime = Math.max(0, art.currentTime - 10);
          },
        },
        {
          name: 'forward-90',
          position: 'left',
          index: 11,
          html: `
            <button class="art-icon !w-auto px-1.5 gap-0.5 whitespace-nowrap flex items-center justify-center text-white hover:text-[#e50914] transition-colors" title="Tua 1 phút 30 giây (Skip Intro)">
              <svg class="w-5 h-5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M11.934 12.8a1 1 0 000-1.6l-5.334-4A1 1 0 005 8v8a1 1 0 001.6.8l5.334-4zM19.934 12.8a1 1 0 000-1.6l-5.334-4A1 1 0 0013 8v8a1 1 0 001.6.8l5.334-4z"/>
              </svg>
              <span class="text-[11px] font-bold leading-none">+1'30s</span>
            </button>
          `,
          click: function () {
            art.currentTime = art.currentTime + 90;
          },
        },
        ...(onPrevEpisode ? [{
          name: 'prev-episode',
          position: 'right',
          index: 1,
          html: `
            <button type="button" aria-disabled="${!hasPrevEpisode}" class="art-icon flex items-center justify-center transition-colors ${hasPrevEpisode ? 'text-white hover:text-[#e50914] cursor-pointer' : 'text-white/35 cursor-not-allowed'}" title="Lùi lại tập trước">
              <svg class="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
                <path d="M6 6h2v12H6zm3.5 6l8.5 6V6z"/>
              </svg>
            </button>
          `,
          click: function (_controls, event) {
            event?.stopPropagation?.();
            if (epActionsRef.current.hasPrevEpisode && epActionsRef.current.onPrevEpisode) {
              epActionsRef.current.onPrevEpisode();
            }
          },
        }] : []),
        ...(onNextEpisode ? [{
          name: 'next-episode',
          position: 'right',
          index: 2,
          html: `
            <button type="button" aria-disabled="${!hasNextEpisode}" class="art-icon flex items-center justify-center transition-colors ${hasNextEpisode ? 'text-white hover:text-[#e50914] cursor-pointer' : 'text-white/35 cursor-not-allowed'}" title="Qua tập tiếp theo">
              <svg class="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
                <path d="M6 18l8.5-6L6 6v12zM16 6v12h2V6h-2z"/>
              </svg>
            </button>
          `,
          click: function (_controls, event) {
            event?.stopPropagation?.();
            if (epActionsRef.current.hasNextEpisode && epActionsRef.current.onNextEpisode) {
              epActionsRef.current.onNextEpisode();
            }
          },
        }] : []),
      ],

      // Custom Hls.js loader integration
      customType: {
        m3u8: function (video, videoUrl) {
          if (videoUrl !== activeUrl) return;
          if (Hls.isSupported()) {
            if (hlsInstanceRef.current) {
              hlsInstanceRef.current.destroy();
            }

            const hls = new Hls({
              enableWorker: true,
              lowLatencyMode: true,
              backBufferLength: 90,
            });

            hls.loadSource(videoUrl);
            hls.attachMedia(video);
            hlsInstanceRef.current = hls;

            // Extract Quality Levels dynamically from m3u8 manifest
            hls.on(Hls.Events.MANIFEST_PARSED, function (event, data) {
              if (hlsInstanceRef.current !== hls) return;
              const levels = data.levels;
              if (levels && levels.length > 0) {
                const selectedLevel = videoUrl === url && originalLevel < levels.length ? originalLevel : -1;
                if (selectedLevel >= 0) hls.currentLevel = selectedLevel;
                const qualityList = levels.map((level, index) => {
                  const height = level.height || 'Unknown';
                  return {
                    default: index === selectedLevel,
                    html: `${height}p`,
                    level: index,
                  };
                });

                // Add 'Auto' quality option
                qualityList.unshift({
                  default: selectedLevel === -1,
                  html: 'Tự động (Auto)',
                  level: -1,
                });

                // Update Artplayer Quality Setting menu
                if (art.setting.find('quality')) art.setting.remove('quality');
                art.setting.add({
                  name: 'quality',
                  html: 'Chất lượng',
                  tooltip: qualityList.find(item => item.default).html,
                  selector: qualityList.map((q) => ({
                    default: q.default,
                    html: q.html,
                    level: q.level,
                  })),
                  onSelect: function (item) {
                    if (videoUrl === url) originalLevel = item.level;
                    hls.currentLevel = item.level;
                    return item.html;
                  },
                });
              }
            });

            // Error Recovery logic
            hls.on(Hls.Events.ERROR, function (event, data) {
              if (hlsInstanceRef.current !== hls) return;
              if (data.fatal) {
                if (videoUrl !== url) {
                  fallbackToOriginal();
                  return;
                }
                switch (data.type) {
                  case Hls.ErrorTypes.NETWORK_ERROR:
                    console.warn('Hls Network error, attempting recovery...');
                    hls.startLoad();
                    break;
                  case Hls.ErrorTypes.MEDIA_ERROR:
                    console.warn('Hls Media error, attempting recovery...');
                    hls.recoverMediaError();
                    break;
                  default:
                    hls.destroy();
                    break;
                }
              }
            });
          } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
            // Safari native HLS playback
            video.src = videoUrl;
          } else {
            art.notice.show = 'Trình duyệt không hỗ trợ phát HLS .m3u8';
          }
        },
      },
    });

    const video = art.video;
    const playbackState = () => ({
      time: video.currentTime,
      playing: !video.paused && !video.ended,
      rate: video.playbackRate,
    });
    const closeQualityMenu = () => {
      qualityMenu.open = false;
      qualityMenu.querySelector('summary').focus();
    };
    const syncQualityMenu = () => {
      const selected = browserJob ? 'browser' : activeUrl === url ? 'original' : 'file';
      const loading = Boolean(pendingSwitch || (browserJob && !browserReady));
      const summary = qualityMenu.querySelector('summary');
      const label = loading ? 'Đang tải' : selected === 'original' ? 'Gốc' : '1080p';
      summary.textContent = label;
      summary.setAttribute('aria-label', `Chất lượng: ${label}`);
      qualityMenu.setAttribute('aria-busy', String(loading));
      for (const button of qualityMenu.querySelectorAll('button')) {
        button.disabled = Boolean(pendingSwitch || (loading && button.dataset.source === 'browser'));
        button.setAttribute('aria-pressed', String(selected === button.dataset.source));
      }
    };
    const stopBrowserLanczos = () => {
      clearTimeout(browserTimer);
      browserJob?.abort();
      browserJob = null;
      browserReady = false;
    };
    const enableBrowserLanczos = async () => {
      if (browserJob) return;
      if (document.pictureInPictureElement === video || video.webkitDisplayingFullscreen) {
        art.notice.show = 'Lanczos dùng được trong khung phát trên trang.';
        return;
      }
      const job = new AbortController();
      browserJob = job;
      syncQualityMenu();
      const fallBack = error => {
        if (browserJob !== job) return;
        stopBrowserLanczos();
        syncQualityMenu();
        art.notice.show = error?.code === 'SOURCE_FULL_HD'
          ? 'Nguồn hiện tại đã phù hợp khung 1080p.'
          : 'Không bật được Lanczos trên trình duyệt. Đang dùng nguồn gốc.';
      };
      browserTimer = setTimeout(fallBack, QUALITY_SWITCH_TIMEOUT);
      try {
        const { startLanczos } = await import('./lanczosVideo.js');
        if (job.signal.aborted) return;
        startLanczos(video, {
          signal: job.signal,
          onReady: () => {
            clearTimeout(browserTimer);
            browserReady = true;
            syncQualityMenu();
          },
          onError: fallBack,
        });
      } catch (error) {
        fallBack(error);
      }
    };
    const handleNativeVideoMode = () => {
      if (!browserJob) return;
      stopBrowserLanczos();
      syncQualityMenu();
    };
    const switchSource = (nextUrl, position = playbackState()) => {
      stopBrowserLanczos();
      if (!pendingSwitch) flushProgress();
      clearTimeout(switchTimer);
      pendingSwitch = position;
      activeUrl = nextUrl;
      syncQualityMenu();
      video.pause();
      if (hlsInstanceRef.current) {
        const previousHls = hlsInstanceRef.current;
        hlsInstanceRef.current = null;
        previousHls.destroy();
      }
      if (art.setting.find('quality')) art.setting.remove('quality');
      if (allowOriginalCors && nextUrl === url) video.crossOrigin = 'anonymous';
      else video.removeAttribute('crossorigin');
      art.type = streamType(nextUrl);
      art.url = nextUrl;
      switchTimer = setTimeout(() => {
        if (activeUrl === upscaledUrl) {
          fallbackToOriginal();
        } else {
          pendingSwitch = null;
          browserAfterSwitch = false;
          syncQualityMenu();
          art.notice.show = 'Nguồn gốc đang tải chậm. Vui lòng thử lại.';
        }
      }, QUALITY_SWITCH_TIMEOUT);
    };
    const fallbackToOriginal = () => {
      switchSource(url, pendingSwitch || playbackState());
      art.notice.show = 'Không tải được 1080p Lanczos. Đã chuyển về nguồn gốc.';
    };
    const handleSourceError = (event) => {
      if (activeUrl !== upscaledUrl) return;
      // Artplayer would otherwise retry the failed source after the fallback.
      event.stopImmediatePropagation();
      fallbackToOriginal();
    };
    const restoreQualityPosition = () => {
      if (!pendingSwitch) return;
      const { time, rate } = pendingSwitch;
      video.currentTime = Number.isFinite(video.duration) ? Math.min(time, video.duration) : time;
      video.playbackRate = rate;
    };
    const finishQualitySwitch = () => {
      if (!pendingSwitch) return;
      const { playing } = pendingSwitch;
      clearTimeout(switchTimer);
      pendingSwitch = null;
      syncQualityMenu();
      if (pendingStartRef.current !== null) applyPendingStart();
      else if (playing) video.play().catch(() => {});
      if (browserAfterSwitch) {
        browserAfterSwitch = false;
        enableBrowserLanczos();
      }
    };
    const applyPendingStart = () => {
      const seconds = pendingStartRef.current;
      if (seconds === null || pendingSwitch || video.readyState === 0) return;
      pendingStartRef.current = null;
      video.currentTime = Number.isFinite(video.duration) ? Math.min(seconds, video.duration) : seconds;
      // The browser may require a manual Play click. Keep the restored position in that case.
      video.play().catch(() => {});
    };
    applyPendingStartRef.current = applyPendingStart;
    video.addEventListener('loadedmetadata', applyPendingStart);
    applyPendingStart();
    video.addEventListener('loadedmetadata', restoreQualityPosition);
    video.addEventListener('canplay', finishQualitySwitch);
    video.addEventListener('error', handleSourceError, true);
    video.addEventListener('enterpictureinpicture', handleNativeVideoMode);
    video.addEventListener('webkitbeginfullscreen', handleNativeVideoMode);

    let hasPlayed = false;
    const flushProgress = () => {
      if (hasPlayed && !pendingSwitch) onTimeUpdate?.(video.currentTime, video.duration, true);
    };
    window.addEventListener('pagehide', flushProgress);

    art.on('video:play', () => {
      hasPlayed = true;
      if (onPlay) {
        onPlay();
      }
    });

    art.on('video:timeupdate', () => {
      if (hasPlayed && !pendingSwitch && onTimeUpdate && typeof art.currentTime === 'number') {
        onTimeUpdate(art.currentTime, art.duration || 0);
      }
    });

    art.on('video:pause', () => {
      if (!pendingSwitch && onPause && typeof art.currentTime === 'number') {
        onPause(art.currentTime);
      }
      flushProgress();
    });

    art.on('video:ended', flushProgress);

    artInstanceRef.current = art;

    // Keyboard '>' or ArrowRight always seeks forward +10s
    const handleKeyDown = (e) => {
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || document.activeElement?.isContentEditable) return;
      if (e.key === '>' || e.key === 'ArrowRight') {
        e.preventDefault();
        e.stopPropagation();
        art.currentTime = art.currentTime + 10;
      }
    };
    window.addEventListener('keydown', handleKeyDown, { capture: true });

    return () => {
      flushProgress();
      clearTimeout(switchTimer);
      stopBrowserLanczos();
      video.removeEventListener('loadedmetadata', applyPendingStart);
      video.removeEventListener('loadedmetadata', restoreQualityPosition);
      video.removeEventListener('canplay', finishQualitySwitch);
      video.removeEventListener('error', handleSourceError, true);
      video.removeEventListener('enterpictureinpicture', handleNativeVideoMode);
      video.removeEventListener('webkitbeginfullscreen', handleNativeVideoMode);
      window.removeEventListener('pagehide', flushProgress);
      window.removeEventListener('keydown', handleKeyDown, { capture: true });
      const previousHls = hlsInstanceRef.current;
      hlsInstanceRef.current = null;
      previousHls?.destroy();
      art.destroy(true);
      artInstanceRef.current = null;
      applyPendingStartRef.current = null;
    };
  }, [url, upscaledUrl, poster, autoPlay]);

  return (
    <div className={`relative w-full aspect-video rounded-2xl overflow-hidden shadow-2xl bg-black border border-glass-border ${className}`}>
      {/* Player Container */}
      <div ref={artRef} className="w-full h-full"></div>
    </div>
  );
});

VideoPlayer.displayName = 'VideoPlayer';

export default VideoPlayer;
