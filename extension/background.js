// RelayWalk Chrome MV3 Background Service Worker
// Bridges Content Script Shadow DOM Agent with AWS Lambda + Gemini Self-Healing API

const API_BASE = 'http://localhost:3000';

chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.local.set({
    relaywalkMode: 'idle',
    voiceLang: 'en',
    recordedSteps: []
  });
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === 'SELF_HEAL_STEP') {
    fetch(`${API_BASE}/api/self-heal`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(message.payload)
    })
      .then((r) => r.json())
      .then((data) => sendResponse({ ok: true, data }))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true; // Async response
  }

  if (message.type === 'SAVE_WALKTHROUGH') {
    fetch(`${API_BASE}/api/walkthroughs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(message.payload)
    })
      .then((r) => r.json())
      .then((data) => sendResponse({ ok: true, data }))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }
});
