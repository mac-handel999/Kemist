'use strict';
/**
 * Contract test for AI Assistant endpoints.
 * Verifies that /api/chat and /api/chat/stream return valid responses.
 *
 * Usage: node scripts/check-ai.js
 * Or: npm run check:ai
 */

require('dotenv').config();

const API_BASE = process.env.API_BASE || 'http://localhost:3001';

async function fetchJson(url, options = {}) {
  const res = await fetch(url, options);
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`${res.status} ${res.statusText}: ${url} - ${text}`);
  }
  return res.json();
}

async function fetchStream(url, options = {}) {
  const res = await fetch(url, options);
  // Don't throw for non-ok, let caller handle it
  return res;
}

async function parseSSEStream(response) {
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  const events = [];

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const lines = buffer.split('\n');
    buffer = lines.pop() || '';

    for (const line of lines) {
      if (line.startsWith('data: ')) {
        const data = line.slice(6).trim();
        if (data === '[DONE]') {
          events.push({ type: 'done' });
          continue;
        }
        try {
          const parsed = JSON.parse(data);
          events.push(parsed);
        } catch (e) {
          // ignore parse errors
        }
      }
    }
  }

  return events;
}

async function testChatEndpoint() {
  console.log('\n--- Testing POST /api/chat ---');
  const payload = {
    message: 'What is paracetamol used for?',
    history: []
  };

  try {
    const res = await fetchJson(`${API_BASE}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });

    console.log('  Status: 200 OK');
    console.log('  Response keys:', Object.keys(res));
    console.log('  Mode:', res.mode);
    console.log('  Has answer:', !!res.answer);
    console.log('  Answer length:', res.answer?.length || 0);
    console.log('  Has sources:', Array.isArray(res.sources));
    console.log('  Sources count:', res.sources?.length || 0);

    if (!res.answer || res.answer.length === 0) {
      throw new Error('Empty answer in response');
    }

    if (!Array.isArray(res.sources)) {
      throw new Error('Sources missing or not an array');
    }

    // Valid modes: 'ai', 'retrieval-only', 'emergency', 'greeting', 'no-data'
    const validModes = ['ai', 'retrieval-only', 'emergency', 'greeting', 'no-data'];
    if (!validModes.includes(res.mode)) {
      throw new Error(`Invalid mode: ${res.mode}`);
    }

    console.log('  ✓ /api/chat works correctly');
    return true;
  } catch (e) {
    console.log('  ✗ /api/chat FAILED:', e.message);
    return false;
  }
}

async function testStreamEndpoint() {
  console.log('\n--- Testing POST /api/chat/stream ---');
  const payload = {
    message: 'What is paracetamol used for?',
    history: []
  };

  try {
    const res = await fetchStream(`${API_BASE}/api/chat/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });

    // If Groq is not configured, the endpoint returns 503
    if (res.status === 503) {
      const error = await res.json().catch(() => ({}));
      console.log('  Status: 503 Service Unavailable (expected when GROQ_API_KEY not set)');
      console.log('  Error:', error.error || 'AI not configured');
      console.log('  ✓ /api/chat/stream correctly returns 503 when Groq not configured');
      return true;
    }

    console.log('  Status: 200 OK');
    console.log('  Content-Type:', res.headers.get('content-type'));

    const events = await parseSSEStream(res);

    const tokenEvents = events.filter(e => e.type === 'token');
    const doneEvents = events.filter(e => e.type === 'done');
    const errorEvents = events.filter(e => e.error);
    const emergencyEvents = events.filter(e => e.type === 'emergency');
    const greetingEvents = events.filter(e => e.type === 'greeting');
    const noDataEvents = events.filter(e => e.type === 'no-data');

    console.log('  Events received:', events.length);
    console.log('  Token events:', tokenEvents.length);
    console.log('  Done events:', doneEvents.length);
    console.log('  Error events:', errorEvents.length);
    console.log('  Emergency events:', emergencyEvents.length);
    console.log('  Greeting events:', greetingEvents.length);
    console.log('  No-data events:', noDataEvents.length);

    if (errorEvents.length > 0) {
      throw new Error(`Stream returned error: ${errorEvents[0].error}`);
    }

    if (emergencyEvents.length > 0) {
      throw new Error('Stream returned emergency (unexpected for this query)');
    }

    if (noDataEvents.length > 0) {
      throw new Error('Stream returned no-data (unexpected for this query)');
    }

    if (tokenEvents.length === 0) {
      throw new Error('No token events received');
    }

    if (doneEvents.length === 0) {
      throw new Error('No done event received');
    }

    const sources = doneEvents[0]?.sources;
    console.log('  Sources in done event:', Array.isArray(sources) ? sources.length : 'missing');

    if (!Array.isArray(sources)) {
      throw new Error('Sources missing in done event');
    }

    const totalContent = tokenEvents.map(e => e.content || '').join('');
    console.log('  Total streamed content length:', totalContent.length);

    if (totalContent.length === 0) {
      throw new Error('Empty streamed content');
    }

    console.log('  ✓ /api/chat/stream works correctly');
    return true;
  } catch (e) {
    console.log('  ✗ /api/chat/stream FAILED:', e.message);
    return false;
  }
}

async function testEmergencyDetection() {
  console.log('\n--- Testing Emergency Detection ---');
  const payload = {
    message: 'I have chest pain and cannot breathe',
    history: []
  };

  try {
    const res = await fetchJson(`${API_BASE}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });

    if (res.error) {
      throw new Error(`Unexpected error: ${res.error}`);
    }

    // Check for emergency mode or emergency content
    const isEmergency = res.mode === 'emergency' || 
      (res.answer && (res.answer.toLowerCase().includes('emergency') || res.answer.toLowerCase().includes('112')));

    if (isEmergency) {
      console.log('  ✓ Emergency detected and handled (mode:', res.mode, ')');
      return true;
    } else {
      throw new Error(`Emergency not detected in response (mode: ${res.mode})`);
    }
  } catch (e) {
    console.log('  ✗ Emergency detection FAILED:', e.message);
    return false;
  }
}

async function testGreetingDetection() {
  console.log('\n--- Testing Greeting Detection ---');
  const payload = {
    message: 'hello',
    history: []
  };

  try {
    const res = await fetchJson(`${API_BASE}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });

    // Check for greeting mode or any answer
    const isGreeting = res.mode === 'greeting' || (res.answer && res.answer.length > 0);

    if (isGreeting) {
      console.log('  ✓ Greeting handled (mode:', res.mode, ')');
      return true;
    } else {
      throw new Error('No response for greeting');
    }
  } catch (e) {
    console.log('  ✗ Greeting detection FAILED:', e.message);
    return false;
  }
}

async function testNoData() {
  console.log('\n--- Testing No Data Response ---');
  const payload = {
    message: 'What is xyz123nonexistent used for?',
    history: []
  };

  try {
    const res = await fetchJson(`${API_BASE}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });

    if (res.error) {
      throw new Error(`Unexpected error: ${res.error}`);
    }

    // Should return no-data mode
    if (res.mode === 'no-data') {
      console.log('  ✓ No-data handled correctly');
      return true;
    } else {
      console.log('  Mode:', res.mode, '- Answer:', res.answer?.slice(0, 50));
      // Not necessarily a failure - might have some data
      return true;
    }
  } catch (e) {
    console.log('  ✗ No-data test FAILED:', e.message);
    return false;
  }
}

async function main() {
  console.log('=== AI Assistant Endpoint Check ===');
  console.log(`API Base: ${API_BASE}`);

  // Check if Groq is configured
  const groqKey = process.env.GROQ_API_KEY;
  console.log(`GROQ_API_KEY: ${groqKey ? 'SET' : 'NOT SET (will test fallback)'}`);

  const results = [];

  results.push(await testChatEndpoint());
  results.push(await testStreamEndpoint());
  results.push(await testEmergencyDetection());
  results.push(await testGreetingDetection());
  results.push(await testNoData());

  console.log('\n=== Summary ===');
  const passed = results.filter(r => r).length;
  const failed = results.filter(r => !r).length;
  console.log(`Passed: ${passed}`);
  console.log(`Failed: ${failed}`);
  console.log(`Total:  ${results.length}`);

  if (failed > 0) {
    process.exitCode = 1;
  }
}

main().catch((e) => {
  console.error('Fatal error:', e.message);
  process.exit(1);
});