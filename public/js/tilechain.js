/**
 * TileChain - OpenStreetMap tile layer with error handling
 * Uses OpenStreetMap as the primary tile provider (no API key required).
 * Does not automatically fall back to other providers.
 * Shows a useful error overlay when tiles fail to load.
 */

(function (global) {
  'use strict';

  const DEFAULT_PROVIDER = {
    name: 'osm',
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    subdomains: 'abc',
    darkUrl: null,
    darkAttribution: null
  };

  const MAX_ERRORS_BEFORE_ERROR = 6;
  const MAX_TIME_BEFORE_ERROR = 10000; // 10 seconds

  class TileChain {
    constructor(map, options = {}) {
      this.map = map;
      this.options = {
        provider: options.provider || DEFAULT_PROVIDER,
        onError: options.onError || (() => {}),
        getTheme: options.getTheme || (() => document.documentElement.getAttribute('data-theme') || 'light'),
        ...options
      };

      this.tileLayer = null;
      this.errorCount = 0;
      this.loadCount = 0;
      this.errorTimer = null;
      this.isDestroyed = false;

      // Listen for theme changes
      this._themeObserver = null;
      this._setupThemeListener();
    }

    /**
     * Initialize the tile layer with the provider
     */
    async init() {
      // Fetch configured provider from /api/meta if not already set
      if (!this.options.provider.url) {
        await this._fetchConfiguredProvider();
      }
      this._createTileLayer();
      return this;
    }

    /**
     * Fetch the configured tile provider from /api/meta
     */
    async _fetchConfiguredProvider() {
      try {
        const res = await fetch('/api/meta', { credentials: 'same-origin' });
        if (res.ok) {
          const data = await res.json();
          if (data.tile_url) {
            this.options.provider.url = data.tile_url;
            this.options.provider.attribution = data.tile_attribution || '&copy; OpenStreetMap contributors';
            
            // If it's a Geoapify URL, add dark variant
            if (data.tile_url.includes('geoapify.com')) {
              this.options.provider.darkUrl = data.tile_url.replace('osm-bright', 'osm-bright-dark');
              this.options.provider.darkAttribution = data.tile_attribution;
            }
          }
        }
      } catch (e) {
        console.warn('[TileChain] Failed to fetch configured provider:', e.message);
      }
    }

    /**
     * Set up theme change listener
     */
    _setupThemeListener() {
      const observer = new MutationObserver((mutations) => {
        for (const mutation of mutations) {
          if (mutation.type === 'attributes' && mutation.attributeName === 'data-theme') {
            this._updateTileUrlsForTheme();
            break;
          }
        }
      });
      
      observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
      this._themeObserver = observer;
    }

    /**
     * Update tile URLs when theme changes
     */
    _updateTileUrlsForTheme() {
      if (!this.tileLayer || this.isDestroyed) return;
      
      const provider = this.options.provider;
      const theme = this.options.getTheme();
      const isDark = theme === 'dark';
      
      let newUrl = provider.url;
      let newAttribution = provider.attribution;
      
      if (isDark && provider.darkUrl) {
        newUrl = provider.darkUrl;
        newAttribution = provider.darkAttribution || provider.attribution;
      }
      
      // Only update if URL actually changed
      if (this.tileLayer._url !== newUrl) {
        this.tileLayer.setUrl(newUrl);
        this.tileLayer.options.attribution = newAttribution;
        this.tileLayer.redraw();
      }
    }

    /**
     * Create and add tile layer
     */
    _createTileLayer() {
      if (this.isDestroyed) return;
      
      const provider = this.options.provider;
      if (!provider || !provider.url) {
        this._handleError(new Error('No tile provider configured'));
        return;
      }

      const theme = this.options.getTheme();
      const isDark = theme === 'dark';
      const url = (isDark && provider.darkUrl) ? provider.darkUrl : provider.url;
      const attribution = (isDark && provider.darkAttribution) ? provider.darkAttribution : provider.attribution;

      // Remove existing tile layer
      if (this.tileLayer) {
        this.map.removeLayer(this.tileLayer);
        this.tileLayer.off('tileload');
        this.tileLayer.off('tileerror');
        this.tileLayer = null;
      }

      // Reset counters
      this.errorCount = 0;
      this.loadCount = 0;

      // Create new tile layer
      this.tileLayer = L.tileLayer(url, {
        maxZoom: 19,
        attribution: attribution,
        subdomains: provider.subdomains || 'abc',
        crossOrigin: true
      }).addTo(this.map);

      // Set up event handlers
      this.tileLayer.on('tileload', () => {
        if (this.isDestroyed) return;
        this.loadCount++;
        this.errorCount = 0; // Reset error count on successful load
        this._clearErrorTimer();
      });

      this.tileLayer.on('tileerror', (e) => {
        if (this.isDestroyed) return;
        this.errorCount++;
        console.warn('[TileChain] Tile load error:', e.tile ? e.tile.src : 'unknown tile');
        this._scheduleErrorCheck();
      });

      // Set up error check timer
      this._scheduleErrorCheck();
    }

    /**
     * Schedule an error check if errors persist
     */
    _scheduleErrorCheck() {
      this._clearErrorTimer();
      
      this.errorTimer = setTimeout(() => {
        if (this.errorCount >= MAX_ERRORS_BEFORE_ERROR && this.loadCount === 0) {
          this._handleError(new Error(`Failed to load map tiles after ${this.errorCount} attempts`));
        }
      }, MAX_TIME_BEFORE_ERROR);
    }

    /**
     * Clear the error timer
     */
    _clearErrorTimer() {
      if (this.errorTimer) {
        clearTimeout(this.errorTimer);
        this.errorTimer = null;
      }
    }

    /**
     * Handle complete failure of tile loading
     */
    _handleError(error) {
      console.error('[TileChain] Tile provider failed:', error.message);
      this.options.onError(error);
      this._showFailureOverlay(error);
    }

    /**
     * Show failure overlay on the map
     */
    _showFailureOverlay(error) {
      const container = this.map.getContainer();
      if (!container) return;

      // Remove existing overlay if any
      const existing = container.querySelector('.tilechain-failure-overlay');
      if (existing) existing.remove();

      const overlay = document.createElement('div');
      overlay.className = 'tilechain-failure-overlay';
      overlay.style.cssText = `
        position: absolute;
        inset: 0;
        background: var(--card, #fff);
        color: var(--ink, #000);
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        padding: 24px;
        text-align: center;
        z-index: 1000;
        border-radius: var(--radius, 8px);
        border: 2px solid var(--line, #ccc);
      `;
      overlay.innerHTML = `
        <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" style="margin-bottom: 16px; color: var(--muted, #666);">
          <rect x="2" y="3" width="20" height="14" rx="2"/>
          <path d="M8 21h8M12 17v-4"/>
          <path d="M2 3h20M2 7h20M2 11h20"/>
        </svg>
        <p style="margin: 0 0 8px; font-weight: 600; font-size: 1rem;">Map pictures cannot load on this connection</p>
        <p style="margin: 0 0 16px; color: var(--muted, #666); font-size: 0.9rem;">Places are still listed below. Try another network or turn off VPN/ad blocker.</p>
        <button class="btn primary" style="padding: 10px 20px;" onclick="this.closest('.tilechain-failure-overlay').remove(); window.Kemist?.Nearby?.retryMap?.();">Retry</button>
      `;
      
      container.appendChild(overlay);
    }

    /**
     * Retry loading tiles (called from overlay button)
     */
    retry() {
      if (this.isDestroyed) return;
      this._clearErrorTimer();
      this._createTileLayer();
    }

    /**
     * Get the current provider info
     */
    getCurrentProvider() {
      return this.options.provider;
    }

    /**
     * Clean up
     */
    destroy() {
      this.isDestroyed = true;
      this._clearErrorTimer();
      
      if (this.tileLayer) {
        this.map.removeLayer(this.tileLayer);
        this.tileLayer.off('tileload');
        this.tileLayer.off('tileerror');
        this.tileLayer = null;
      }
      
      if (this._themeObserver) {
        this._themeObserver.disconnect();
        this._themeObserver = null;
      }
      
      // Remove failure overlay
      const container = this.map.getContainer();
      if (container) {
        const overlay = container.querySelector('.tilechain-failure-overlay');
        if (overlay) overlay.remove();
      }
    }
  }

  // Export
  global.TileChain = TileChain;
  global.DEFAULT_TILE_PROVIDER = DEFAULT_PROVIDER;

})(window);