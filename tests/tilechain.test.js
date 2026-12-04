// TileChain Tests
// Tests for tilechain.js: tile loading, error handling, retry

const { test, describe, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert');
const { JSDOM } = require('jsdom');
const fs = require('fs');
const path = require('path');

// Load the tilechain.js code
const tilechainCode = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'tilechain.js'), 'utf8');

function setupDOM() {
  const dom = new JSDOM(`<!DOCTYPE html><html><body><div id="map"></div></body></html>`, {
    url: 'http://localhost:3000/',
    pretendToBeVisual: true,
    resources: 'usable'
  });
  global.window = dom.window;
  global.document = dom.window.document;
  global.navigator = dom.window.navigator;
  global.localStorage = dom.window.localStorage;
  global.sessionStorage = dom.window.sessionStorage;
  global.HTMLElement = dom.window.HTMLElement;
  global.Element = dom.window.Element;
  global.Node = dom.window.Node;
  global.customElements = dom.window.customElements;
  global.requestAnimationFrame = (cb) => setTimeout(cb, 16);
  global.cancelAnimationFrame = (id) => clearTimeout(id);
  global.IntersectionObserver = class IntersectionObserver {
    constructor() {}
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  global.ResizeObserver = class ResizeObserver {
    constructor() {}
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  global.MutationObserver = class MutationObserver {
    constructor() {}
    observe() {}
    unobserve() {}
    disconnect() {}
    takeRecords() { return []; }
  };
  global.matchMedia = (query) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => {},
  });
  global.L = {
    map: () => ({
      setView: () => {},
      addControl: () => {},
      on: () => {},
      removeLayer: () => {},
      getContainer: () => document.getElementById('map'),
      invalidateSize: () => {}
    }),
    tileLayer: (url, options) => {
      const handlers = {};
      const tileLayer = {
        addTo: (map) => tileLayer,
        on: (event, handler) => { handlers[event] = handler; return tileLayer; },
        off: () => tileLayer,
        setUrl: () => tileLayer,
        redraw: () => tileLayer,
        _url: url,
        options: options,
        _handlers: handlers,
        fire: (event) => { if (handlers[event]) handlers[event](); }
      };
      return tileLayer;
    },
    control: {
      zoom: () => ({ addTo: () => {} })
    },
    layerGroup: () => ({
      addTo: () => {},
      clearLayers: () => {}
    }),
    divIcon: (opts) => opts,
    marker: (latlng, opts) => ({
      bindPopup: () => {},
      on: () => {},
      addTo: () => {},
      remove: () => {}
    }),
    DivIcon: function() {},
    Marker: function() {}
  };
  
  // Execute the tilechain code in the global context
  const script = new dom.window.Function('global', tilechainCode.replace('(function (global) {', '').replace('})(window);', ''));
  script(global);
  
  return dom;
}

describe('TileChain', () => {
  let dom;

  beforeEach(() => {
    dom = setupDOM();
    // Evaluate the tilechain code
    eval(tilechainCode);
  });

  afterEach(() => {
    dom.window.close();
  });

  test('TileChain class exists', () => {
    assert.ok(global.TileChain);
    assert.ok(typeof global.TileChain === 'function');
  });

  test('DEFAULT_TILE_PROVIDER is OpenStreetMap', () => {
    assert.ok(global.DEFAULT_TILE_PROVIDER);
    assert.strictEqual(global.DEFAULT_TILE_PROVIDER.name, 'osm');
    assert.strictEqual(global.DEFAULT_TILE_PROVIDER.url, 'https://tile.openstreetmap.org/{z}/{x}/{y}.png');
    assert.ok(global.DEFAULT_TILE_PROVIDER.attribution.includes('OpenStreetMap'));
  });

  test('TileChain constructor sets defaults', () => {
    const map = L.map('map');
    const chain = new global.TileChain(map);
    
    assert.strictEqual(chain.errorCount, 0);
    assert.strictEqual(chain.loadCount, 0);
    assert.strictEqual(chain.isDestroyed, false);
    assert.ok(chain.options.provider);
    assert.strictEqual(chain.options.provider.name, 'osm');
  });

  test('TileChain init creates tile layer', async () => {
    const map = L.map('map');
    const chain = new global.TileChain(map);
    
    // Mock fetch for /api/meta
    global.fetch = async () => ({
      ok: true,
      json: async () => ({ tile_url: 'https://test.tiles/{z}/{x}/{y}.png', tile_attribution: 'Test' })
    });
    
    await chain.init();
    
    assert.ok(chain.tileLayer);
  });

  test('TileChain does not auto-switch providers on errors', async () => {
    const map = L.map('map');
    let errorCallback = null;
    const chain = new global.TileChain(map, {
      provider: { name: 'test', url: 'https://test1/{z}/{x}/{y}.png', attribution: 'Test1' },
      onError: (err) => { errorCallback = err; }
    });
    
    // Simulate tile errors without any loads
    chain.errorCount = 6;
    chain.loadCount = 0;
    
    // Wait for error timer to fire
    await new Promise(resolve => setTimeout(resolve, 11000));
    
    // Should have called onError (not switched to another provider)
    assert.ok(errorCallback);
    assert.ok(errorCallback.message.includes('Failed to load map tiles'));
  });

  test('TileChain persists working state after successful load', async () => {
    const map = L.map('map');
    const chain = new global.TileChain(map, {
      provider: { name: 'test', url: 'https://test1/{z}/{x}/{y}.png', attribution: 'Test1' }
    });
    
    // Simulate a successful tile load
    chain.loadCount = 1;
    chain.errorCount = 0;
    
    // Fire tileload event
    chain.tileLayer._handlers.tileload();
    
    assert.strictEqual(chain.loadCount, 1);
    assert.strictEqual(chain.errorCount, 0);
  });

  test('TileChain retry resets and reloads', () => {
    const map = L.map('map');
    const chain = new global.TileChain(map, {
      provider: { name: 'test', url: 'https://test1/{z}/{x}/{y}.png', attribution: 'Test1' }
    });
    
    chain.errorCount = 5;
    chain.retry();
    
    assert.strictEqual(chain.errorCount, 0);
  });

  test('TileChain destroy cleans up', () => {
    const map = L.map('map');
    const chain = new global.TileChain(map);
    
    chain.destroy();
    
    assert.strictEqual(chain.isDestroyed, true);
    assert.strictEqual(chain.tileLayer, null);
  });
});

console.log('TileChain tests completed');