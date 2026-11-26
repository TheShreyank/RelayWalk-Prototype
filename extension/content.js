// RelayWalk Chrome MV3 Content Script
// Dims the whole screen (grayish-black) with a clean spotlight cutout around the next target link

(function initRelayWalkShadowAgent() {
  if (window.__RELAYWALK_SHADOW_MOUNTED__) return;
  window.__RELAYWALK_SHADOW_MOUNTED__ = true;

  let isRecording = false;
  let isPlaying = false;
  let recordedSteps = [];
  let playIndex = 0;

  const hostEl = document.createElement('div');
  hostEl.id = 'relaywalk-mv3-shadow-host';
  hostEl.style.cssText = 'position:fixed;top:0;left:0;width:0;height:0;z-index:2147483647;pointer-events:none;';
  document.documentElement.appendChild(hostEl);

  const shadowRoot = hostEl.attachShadow({ mode: 'open' });

  const styleEl = document.createElement('style');
  styleEl.textContent = `
    .rw-spotlight {
      position: fixed;
      border: 2px solid rgba(255, 255, 255, 0.95);
      border-radius: 8px;
      background: transparent;
      box-shadow: 0 0 0 9999px rgba(18, 19, 22, 0.76);
      transition: all 0.28s cubic-bezier(0.16, 1, 0.3, 1);
      pointer-events: none;
      display: none;
    }
    .rw-badge {
      position: absolute;
      top: -34px;
      left: 0;
      background: #141413;
      color: #fff;
      font-family: 'Google Sans', system-ui, sans-serif;
      font-size: 12px;
      font-weight: 600;
      padding: 5px 10px;
      border-radius: 6px;
      white-space: nowrap;
      border: 1px solid #3f3f3c;
    }
  `;
  shadowRoot.appendChild(styleEl);

  const spotlightBox = document.createElement('div');
  spotlightBox.className = 'rw-spotlight';
  const badgeEl = document.createElement('div');
  badgeEl.className = 'rw-badge';
  badgeEl.textContent = 'Step 1';
  spotlightBox.appendChild(badgeEl);
  shadowRoot.appendChild(spotlightBox);

  function isSensitiveElement(el) {
    if (!el) return false;
    const type = (el.getAttribute('type') || '').toLowerCase();
    const ac = (el.getAttribute('autocomplete') || '').toLowerCase();
    const idName = `${el.id || ''} ${el.name || ''} ${el.placeholder || ''}`.toLowerCase();
    return (
      type === 'password' ||
      ac === 'one-time-code' ||
      idName.includes('otp') ||
      idName.includes('password') ||
      idName.includes('pin') ||
      idName.includes('upi')
    );
  }

  function scrubPII(text) {
    return (text || '')
      .replace(/\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/g, '[AADHAAR_SCRUBBED]')
      .replace(/\b\d{6}\b/g, '[OTP_SCRUBBED]')
      .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[EMAIL_SCRUBBED]')
      .trim()
      .slice(0, 70);
  }

  function buildSelector(el) {
    if (el.id) return `#${el.id}`;
    const role = el.getAttribute('role');
    const ariaLabel = el.getAttribute('aria-label');
    if (ariaLabel) return `${el.tagName.toLowerCase()}[aria-label="${ariaLabel.replace(/"/g, '\\"')}"]`;
    if (role) return `${el.tagName.toLowerCase()}[role="${role}"]`;
    return el.tagName.toLowerCase();
  }

  document.addEventListener(
    'click',
    (e) => {
      if (!isRecording) return;
      const target = e.target.closest('button, a, input, select, [role="button"]');
      if (!target) return;

      const sensitive = isSensitiveElement(target);
      const label = sensitive
        ? 'Hard-Paused Sensitive Field (OTP/Password)'
        : scrubPII(target.getAttribute('aria-label') || target.innerText || target.placeholder || target.id || 'Page Element');

      const step = {
        stepNumber: recordedSteps.length + 1,
        intent: sensitive ? 'Enter OTP / Password Safely (Hard-Paused)' : `Click ${label}`,
        targetSelector: buildSelector(target),
        ariaRole: target.getAttribute('role') || target.tagName.toLowerCase(),
        ariaLabel: label,
        semanticKeywords: label.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 6),
        isSensitive: sensitive
      };
      recordedSteps.push(step);
      chrome.storage.local.set({ recordedSteps });
    },
    true
  );

  function showStepSpotlight(step) {
    if (!step) {
      spotlightBox.style.display = 'none';
      return;
    }
    const el = document.querySelector(step.targetSelector);
    if (!el) return;
    const rect = el.getBoundingClientRect();
    spotlightBox.style.display = 'block';
    spotlightBox.style.top = `${Math.max(4, rect.top - 8)}px`;
    spotlightBox.style.left = `${Math.max(4, rect.left - 8)}px`;
    spotlightBox.style.width = `${rect.width + 16}px`;
    spotlightBox.style.height = `${rect.height + 16}px`;
    badgeEl.textContent = `Step ${step.stepNumber}: ${step.intent}`;

    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(`Step ${step.stepNumber}. ${step.intent}`);
      window.speechSynthesis.speak(u);
    }
  }

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg.command === 'START_RECORD') {
      isRecording = true;
      isPlaying = false;
      recordedSteps = [];
      spotlightBox.style.display = 'none';
      sendResponse({ status: 'recording' });
    } else if (msg.command === 'STOP_RECORD') {
      isRecording = false;
      sendResponse({ status: 'stopped', steps: recordedSteps });
    } else if (msg.command === 'PLAY_WALKTHROUGH') {
      isRecording = false;
      isPlaying = true;
      playIndex = 0;
      chrome.storage.local.get(['recordedSteps'], (res) => {
        const steps = res.recordedSteps || [];
        if (steps.length > 0) showStepSpotlight(steps[0]);
      });
      sendResponse({ status: 'playing' });
    } else if (msg.command === 'NEXT_STEP') {
      chrome.storage.local.get(['recordedSteps'], (res) => {
        const steps = res.recordedSteps || [];
        if (playIndex < steps.length - 1) {
          playIndex++;
          showStepSpotlight(steps[playIndex]);
        }
      });
      sendResponse({ status: 'next' });
    }
  });
})();
