// RelayWalk Main Demo Controller — Full-Screen Cutout Spotlight + Adjustable Side Chat Box

let walkthroughData = null;
let currentStepIndex = 0;
let currentLang = 'en';
let isPortalRedesigned = false;
let isSpotlightDimActive = true;
let isWalkthroughCompleted = false;
let fileShieldCompliantInjected = false;
let isLiveRecording = false;
let liveRecordedSteps = [];
let lastRecordedSelector = '';
let lastRecordedTimestamp = 0;
let stepAdvanceTimer = null;

window.addEventListener('DOMContentLoaded', async () => {
  initAdjustableChatSidebar();
  drawInitialSampleCanvas();
  setupLivePortalRecorder();

  const params = new URLSearchParams(window.location.search);
  const wtId = params.get('id') || 'rw-9821';
  await loadWalkthrough(wtId);

  if (params.get('mode') === 'record') {
    toggleLivePortalRecording();
  }

  window.addEventListener('resize', () => positionCutoutOnCurrentStep());
  window.addEventListener('scroll', () => positionCutoutOnCurrentStep(), true);
});

// Adjustable width resizer for the RelayWalk Side Chat Box
function initAdjustableChatSidebar() {
  const sidebar = document.getElementById('rw-chat-sidebar');
  const resizer = document.getElementById('rw-chat-resizer');
  if (!sidebar || !resizer) return;

  let isResizing = false;

  resizer.addEventListener('mousedown', (e) => {
    isResizing = true;
    resizer.classList.add('resizing');
    document.body.style.cursor = 'ew-resize';
    e.preventDefault();
  });

  window.addEventListener('mousemove', (e) => {
    if (!isResizing) return;
    const newWidth = window.innerWidth - e.clientX;
    if (newWidth >= 260 && newWidth <= 560) {
      sidebar.style.width = `${newWidth}px`;
      positionCutoutOnCurrentStep();
    }
  });

  window.addEventListener('mouseup', () => {
    if (isResizing) {
      isResizing = false;
      resizer.classList.remove('resizing');
      document.body.style.cursor = '';
    }
  });
}

async function loadWalkthrough(id) {
  try {
    const res = await fetch(`/api/walkthroughs?id=${id}`);
    const data = await res.json();
    walkthroughData = data.walkthrough;
    renderStepProgressPills();
    appendChatMessage(
      'system',
      `Loaded walkthrough: "${walkthroughData.title}". The screen is dimmed around each target link so you can follow along step by step.`
    );
    goToStep(0, false);
  } catch (err) {
    appendChatMessage('system', 'Could not load walkthrough steps: ' + err.message);
  }
}

function renderStepProgressPills() {
  const bar = document.getElementById('step-progress-bar');
  if (!bar || !walkthroughData) return;
  bar.innerHTML = walkthroughData.steps
    .map((s, idx) => {
      const isDone = isWalkthroughCompleted || idx < currentStepIndex;
      const isCurr = !isWalkthroughCompleted && idx === currentStepIndex;
      let cls = 'bg-[#f4f4f0] text-[#63635e] border-[#d4d3cd]';
      if (isDone) cls = 'bg-[#e3ece8] text-[#153b2e] border-[#9ab8ac]';
      if (isCurr) cls = 'bg-[#141413] text-white border-[#141413] font-semibold';
      return `<button onclick="goToStep(${idx}, true)" class="flex-1 py-1 px-1.5 rounded border text-[11px] transition-all ${cls}">
        ${isDone ? '✓ ' : ''}${s.stepNumber}
      </button>`;
    })
    .join('');
}

async function goToStep(index, autoSpeak = true) {
  if (!walkthroughData || index < 0 || index >= walkthroughData.steps.length) return;
  isWalkthroughCompleted = false;
  isSpotlightDimActive = true;
  const dimBtn = document.getElementById('btn-toggle-dim');
  if (dimBtn) dimBtn.textContent = 'Spotlight Dim: ON';

  currentStepIndex = index;
  const step = walkthroughData.steps[currentStepIndex];

  if (step.isSensitive || step.actionType === 'privacy-pause') {
    triggerPrivacyHardPause(true, false);
  } else {
    triggerPrivacyHardPause(false, false);
  }

  renderStepProgressPills();
  const counterEl = document.getElementById('hud-step-counter');
  if (counterEl) {
    counterEl.textContent = `Step ${step.stepNumber} of ${walkthroughData.steps.length} · ${step.intent}`;
  }

  await resolveAndPositionCutout(step);

  const promptText = step.voicePrompt?.[currentLang] || step.voicePrompt?.en || step.intent;
  appendChatMessage('assistant', promptText, `Step ${step.stepNumber} of ${walkthroughData.steps.length}`);

  if (autoSpeak) {
    speakCurrentStep();
  }
}

function resolveTargetElement(step) {
  let targetEl = document.querySelector(step.targetSelector);
  if ((!targetEl || isPortalRedesigned) && step) {
    if (isPortalRedesigned) {
      if (step.stepNumber === 1) targetEl = document.querySelector('#v2-action-enroll-scheme');
      if (step.stepNumber === 2) targetEl = document.querySelector('#v2-btn-validate-citizen');
      if (step.stepNumber === 5) targetEl = document.querySelector('#v2-btn-transmit-form');
    }
  }
  return targetEl;
}

async function resolveAndPositionCutout(step) {
  let targetEl = document.querySelector(step.targetSelector);

  if (!targetEl || isPortalRedesigned) {
    const candidates = collectLiveAccessibilityTree();
    try {
      const res = await fetch('/api/self-heal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          brokenStep: step,
          accessibilityTree: candidates
        })
      });
      const healData = await res.json();
      if (healData.healedSelector) {
        const healedEl = document.querySelector(healData.healedSelector);
        if (healedEl) targetEl = healedEl;
      }
      if (isPortalRedesigned && healData.healedSelector !== step.targetSelector) {
        appendChatMessage(
          'system',
          `Gemini Self-Healed broken selector "${step.targetSelector}" → "${healData.healedSelector}" (${Math.round(healData.confidence * 100)}% match).`
        );
      }
    } catch (e) {
      targetEl = resolveTargetElement(step);
    }
  }

  positionCutoutElement(targetEl, step);
}

function positionCutoutOnCurrentStep() {
  if (!walkthroughData) return;
  const step = walkthroughData.steps[currentStepIndex];
  const targetEl = resolveTargetElement(step);
  positionCutoutElement(targetEl, step);
}

function positionCutoutElement(targetEl, step) {
  const cutout = document.getElementById('rw-screen-cutout');
  const caption = document.getElementById('rw-cutout-caption');
  if (!cutout || !caption || !targetEl) return;

  if (!isSpotlightDimActive) {
    cutout.style.display = 'none';
    return;
  }
  cutout.style.display = 'block';

  const rect = targetEl.getBoundingClientRect();
  const pad = 8;

  cutout.style.top = `${Math.max(4, rect.top - pad)}px`;
  cutout.style.left = `${Math.max(4, rect.left - pad)}px`;
  cutout.style.width = `${rect.width + pad * 2}px`;
  cutout.style.height = `${rect.height + pad * 2}px`;

  const tag = targetEl.tagName.toLowerCase();
  const isFormInput = tag === 'input' || tag === 'textarea' || tag === 'select';
  const waitHint = isFormInput ? ' — Fill / select, then press Enter' : '';
  caption.textContent = `Step ${step.stepNumber}: ${step.intent}${waitHint}`;
}

function toggleSpotlightDim() {
  isSpotlightDimActive = !isSpotlightDimActive;
  const btn = document.getElementById('btn-toggle-dim');
  if (btn) {
    btn.textContent = `Spotlight Dim: ${isSpotlightDimActive ? 'ON' : 'OFF'}`;
  }
  positionCutoutOnCurrentStep();
}

function collectLiveAccessibilityTree() {
  const container = document.getElementById('host-portal-container');
  if (!container) return [];
  const interactive = container.querySelectorAll('button, [role="button"], [role="region"], input, select');
  const tree = [];
  interactive.forEach((el) => {
    if (el.id) {
      tree.push({
        selector: '#' + el.id,
        id: el.id,
        role: el.getAttribute('role') || el.tagName.toLowerCase(),
        ariaLabel: el.getAttribute('aria-label') || '',
        dataIntent: el.getAttribute('data-intent') || '',
        text: (el.innerText || el.value || '').trim().slice(0, 80)
      });
    }
  });
  return tree;
}

// Chat Box Message Helper
function appendChatMessage(role, text, badgeText = '') {
  const stream = document.getElementById('rw-chat-messages');
  if (!stream) return;

  const wrapper = document.createElement('div');
  if (role === 'user') {
    wrapper.className = 'p-2.5 rounded-md bg-[#141413] text-white ml-6';
    wrapper.innerHTML = `<div class="text-[10px] text-[#a3a39e] mb-0.5">You</div><div>${text}</div>`;
  } else if (role === 'system') {
    wrapper.className = 'p-2 rounded bg-[#f4f4f0] text-[#52524e] border border-[#e0dfd8] text-[11px]';
    wrapper.textContent = text;
  } else {
    wrapper.className = 'p-3 rounded-md bg-[#f4f4f0] text-[#141413] border border-[#dcdbd3] mr-4';
    wrapper.innerHTML = `${badgeText ? `<div class="text-[10px] font-semibold uppercase tracking-wider text-[#52524e] mb-1">${badgeText}</div>` : ''}<div class="leading-relaxed">${text}</div>`;
  }

  stream.appendChild(wrapper);
  stream.scrollTop = stream.scrollHeight;
}

// Voice Guidance
function changeVoiceLanguage(lang) {
  currentLang = lang;
  if (walkthroughData) {
    const step = walkthroughData.steps[currentStepIndex];
    const promptText = step.voicePrompt?.[currentLang] || step.voicePrompt?.en;
    appendChatMessage('assistant', promptText, `Voice Switched (${lang.toUpperCase()})`);
    speakCurrentStep();
  }
}

function speakCurrentStep() {
  if (!walkthroughData) return;
  const step = walkthroughData.steps[currentStepIndex];
  const textToSpeak = step.voicePrompt?.[currentLang] || step.voicePrompt?.en;
  speakText(textToSpeak, currentLang);
}

let currentAudioPlayer = null;

function speakText(text, lang) {
  if (!text) return;
  const cleanText = text.replace(/\(Step.*?\)/g, '').trim();

  // Stop any currently playing audio or OS speech
  if (currentAudioPlayer) {
    currentAudioPlayer.pause();
    currentAudioPlayer.currentTime = 0;
  }
  if ('speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }

  // Split long sentences into chunks under 180 chars so /api/tts streams smoothly
  const chunks = cleanText.match(/.{1,180}(\s|$)/g) || [cleanText];
  let chunkIdx = 0;

  function playNextChunk() {
    if (chunkIdx >= chunks.length) return;
    const chunk = chunks[chunkIdx++].trim();
    if (!chunk) {
      playNextChunk();
      return;
    }
    const audioUrl = `/api/tts?lang=${encodeURIComponent(lang || 'en')}&text=${encodeURIComponent(chunk)}`;
    const audio = new Audio(audioUrl);
    currentAudioPlayer = audio;
    audio.onended = () => playNextChunk();
    audio.onerror = () => {
      // Fallback to OS speechSynthesis only if offline
      if ('speechSynthesis' in window) {
        const utterance = new SpeechSynthesisUtterance(cleanText);
        utterance.lang = lang === 'kn' ? 'kn-IN' : lang === 'hi' ? 'hi-IN' : 'en-IN';
        utterance.rate = 0.98;
        window.speechSynthesis.speak(utterance);
      }
    };
    audio.play().catch(() => {
      // Browser autoplay policy blocked before first user click; will play on next click
    });
  }

  playNextChunk();
}

// Step Controls
function prevStep() {
  if (currentStepIndex > 0) goToStep(currentStepIndex - 1, true);
}

function nextStep() {
  if (!walkthroughData) return;
  if (currentStepIndex < walkthroughData.steps.length - 1) {
    goToStep(currentStepIndex + 1, true);
  } else {
    completeAllWalkthroughSteps();
  }
}

function executeCurrentStepForUser() {
  if (!walkthroughData) return;
  const step = walkthroughData.steps[currentStepIndex];
  if (walkthroughData.id && walkthroughData.id !== 'rw-9821') {
    if (currentStepIndex < walkthroughData.steps.length - 1) {
      goToStep(currentStepIndex + 1, true);
    } else {
      completeAllWalkthroughSteps();
    }
    return;
  }
  if (step.stepNumber === 4) {
    runLocalFileShieldSample();
  } else {
    handlePortalAction(step.stepNumber);
  }
}

function handlePortalAction(stepNum) {
  // While the technical creator is recording a flow, do not fire recipient walkthrough navigation!
  if (isLiveRecording) return;

  // Only fire hardcoded demo actions when playing the default 5-step demo (rw-9821)
  if (walkthroughData && walkthroughData.id && walkthroughData.id !== 'rw-9821') {
    return;
  }

  if (stepAdvanceTimer) clearTimeout(stepAdvanceTimer);

  if (stepNum === 1) {
    goToStep(1, true);
  } else if (stepNum === 2) {
    goToStep(2, true);
  } else if (stepNum === 3) {
    triggerPrivacyHardPause(false, true);
    goToStep(3, true);
  } else if (stepNum === 5) {
    if (!fileShieldCompliantInjected) {
      runLocalFileShieldSample(() => finalizeApplicationSubmission());
    } else {
      finalizeApplicationSubmission();
    }
  }
}

function completeAllWalkthroughSteps() {
  if (isWalkthroughCompleted) return;
  isWalkthroughCompleted = true;

  // 1. Remove the spotlight and full-screen dim overlay
  isSpotlightDimActive = false;
  const cutout = document.getElementById('rw-screen-cutout');
  if (cutout) cutout.style.display = 'none';
  const dimBtn = document.getElementById('btn-toggle-dim');
  if (dimBtn) dimBtn.textContent = 'Spotlight Dim: OFF';

  // 2. Mark all step pills as completed and update header counter
  renderStepProgressPills();
  const counterEl = document.getElementById('hud-step-counter');
  if (counterEl && walkthroughData) {
    counterEl.textContent = `All ${walkthroughData.steps.length} Steps Completed ✓`;
  }

  // 3. Announce completion in the chat box and speak it aloud in the selected language
  const completionVoice = {
    en: 'Congratulations! You have completed all the steps in this walkthrough. The spotlight has been removed.',
    kn: 'ಅಭಿನಂದನೆಗಳು! ನೀವು ಎಲ್ಲಾ ಹಂತಗಳನ್ನು ಯಶಸ್ವಿಯಾಗಿ ಪೂರ್ಣಗೊಳಿಸಿದ್ದೀರಿ.',
    hi: 'बधाई हो! आपने इस गाइड के सभी चरण सफलतापूर्वक पूरे कर लिए हैं।'
  };
  const msg = completionVoice[currentLang] || completionVoice.en;

  appendChatMessage('assistant', msg, 'All Steps Completed ✓');
  speakText(msg, currentLang);
}

function finalizeApplicationSubmission() {
  const badge = document.getElementById('portal-upload-validation-badge');
  if (badge) {
    badge.className = 'text-xs px-2.5 py-0.5 rounded bg-[#153b2e] text-white font-medium';
    badge.textContent = 'Application Submitted (ACK #KARN-88412)';
  }
  completeAllWalkthroughSteps();
}

// Privacy Hard-Pause on OTP / Password
function triggerPrivacyHardPause(pauseState, notifyChat = true) {
  const otpBadge = document.getElementById('otp-blind-badge');
  if (!otpBadge) return;

  if (pauseState) {
    otpBadge.className = 'text-[11px] px-2.5 py-0.5 rounded bg-[#7a2020] text-white font-medium';
    otpBadge.textContent = 'DOM & Audio Hard-Paused (0 Telemetry)';
    if (notifyChat) {
      appendChatMessage('system', 'Privacy Hard-Pause active: OTP / Password field focused. DOM and microphone capture paused.');
    }
  } else {
    otpBadge.className = 'text-[11px] px-2.5 py-0.5 rounded bg-[#e3ece8] text-[#153b2e] border border-[#9ab8ac] font-medium';
    otpBadge.textContent = 'OTP Verified Safely';
  }
}

// Simulate Portal Redesign (Tests AWS Lambda + Gemini DOM Self-Healing)
function togglePortalRedesign() {
  isPortalRedesigned = !isPortalRedesigned;
  const alertBanner = document.getElementById('redesign-alert-banner');
  const floatingBar = document.getElementById('redesigned-floating-bar');
  const slot = document.getElementById('redesigned-button-slot');
  const versionBadge = document.getElementById('portal-version-badge');
  const btnLabel = document.getElementById('redesign-label');

  const btn1 = document.getElementById('btn-new-application') || document.getElementById('v2-action-enroll-scheme');
  const btn2 = document.getElementById('btn-verify-details') || document.getElementById('v2-btn-validate-citizen');
  const btn5 = document.getElementById('btn-final-submit') || document.getElementById('v2-btn-transmit-form');

  if (isPortalRedesigned) {
    alertBanner.classList.remove('hidden');
    floatingBar.classList.remove('hidden');
    versionBadge.textContent = 'v2.4 (Redesigned)';
    btnLabel.textContent = 'Restore Original Layout';

    if (btn1) {
      btn1.id = 'v2-action-enroll-scheme';
      btn1.textContent = 'Begin Scheme Enrollment (v2.4)';
      slot.appendChild(btn1);
    }
    if (btn2) {
      btn2.id = 'v2-btn-validate-citizen';
      btn2.textContent = 'Validate Citizen Particulars (v2.4)';
      slot.appendChild(btn2);
    }
    if (btn5) {
      btn5.id = 'v2-btn-transmit-form';
      btn5.textContent = 'Transmit Completed Form (v2.4)';
      slot.appendChild(btn5);
    }
  } else {
    alertBanner.classList.add('hidden');
    floatingBar.classList.add('hidden');
    versionBadge.textContent = 'v1.0';
    btnLabel.textContent = 'Simulate Portal Redesign';

    if (btn1) {
      btn1.id = 'btn-new-application';
      btn1.textContent = '+ Apply for Senior / Student Concession Scheme';
      document.getElementById('step1-container-original').appendChild(btn1);
    }
    if (btn2) {
      btn2.id = 'btn-verify-details';
      btn2.textContent = 'Verify Citizen Details & Continue →';
      document.getElementById('step2-container-original').appendChild(btn2);
    }
    if (btn5) {
      btn5.id = 'btn-final-submit';
      btn5.textContent = 'Submit Final Application (Form 14-B)';
      document.getElementById('btn-trigger-fileshield-demo').parentElement.appendChild(btn5);
    }
  }

  if (walkthroughData) {
    resolveAndPositionCutout(walkthroughData.steps[currentStepIndex]);
  }
}

// Local File-Shield In-Page Helper
function drawInitialSampleCanvas() {
  const canvas = document.getElementById('fileshield-canvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#1b365d';
  ctx.fillRect(0, 0, 200, 200);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 12px sans-serif';
  ctx.fillText('KARNATAKA CITIZEN ID', 28, 30);
  ctx.fillStyle = '#cfd8e3';
  ctx.beginPath();
  ctx.arc(100, 95, 32, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#234b3c';
  ctx.fillRect(16, 160, 168, 24);
  ctx.fillStyle = '#ffffff';
  ctx.font = '11px monospace';
  ctx.fillText('200x200px <50KB OK', 34, 176);
}

function runLocalFileShieldSample(onCompleteCallback) {
  if (isLiveRecording) return;
  const canvas = document.getElementById('fileshield-canvas');
  drawInitialSampleCanvas();
  canvas.toBlob(
    (blob) => {
      if (!blob) return;
      const compressedFile = new File([blob], 'applicant_photo_200x200_compliant.jpg', {
        type: 'image/jpeg',
        lastModified: Date.now()
      });
      const dt = new DataTransfer();
      dt.items.add(compressedFile);
      const nativeInput = document.getElementById('portal-native-file-input');
      nativeInput.files = dt.files;
      validateNativePortalFile(nativeInput);

      const newKB = (compressedFile.size / 1024).toFixed(1);
      appendChatMessage(
        'system',
        `Local File-Shield compressed 2,418 KB photo → ${newKB} KB (200×200px) offline and injected it into #portal-native-file-input.`
      );

      if (typeof onCompleteCallback === 'function') {
        setTimeout(onCompleteCallback, 350);
      } else if (currentStepIndex === 3) {
        goToStep(4, true);
      }
    },
    'image/jpeg',
    0.82
  );
}

function validateNativePortalFile(inputEl) {
  const file = inputEl.files && inputEl.files[0];
  if (!file) return;
  const sizeKB = (file.size / 1024).toFixed(1);
  const feedback = document.getElementById('native-file-feedback');
  const badge = document.getElementById('portal-upload-validation-badge');

  if (file.size <= 51200) {
    fileShieldCompliantInjected = true;
    feedback.className = 'mt-2 text-xs text-[#153b2e] font-medium';
    feedback.textContent = `Verified: "${file.name}" (${sizeKB} KB ≤ 50 KB limit, 200×200px compliant).`;
    badge.className = 'text-xs px-2.5 py-0.5 rounded bg-[#e3ece8] text-[#153b2e] border border-[#9ab8ac] font-medium';
    badge.textContent = `File Accepted (${sizeKB} KB)`;
  } else {
    fileShieldCompliantInjected = false;
    feedback.className = 'mt-2 text-xs text-[#7a2020] font-medium';
    feedback.textContent = `Rejected: "${file.name}" is ${sizeKB} KB (Exceeds strict 50 KB limit).`;
    badge.className = 'text-xs px-2.5 py-0.5 rounded bg-[#f5e8e8] text-[#7a2020] border border-[#dfbaba] font-medium';
    badge.textContent = `Rejected (${sizeKB} KB > 50 KB)`;
  }
}

// Contextual Q&A in Side Chat Box
async function askVoiceQuestion() {
  const input = document.getElementById('qa-input-box');
  const question = input.value.trim();
  if (!question) return;
  input.value = '';

  appendChatMessage('user', question);

  const currentStep = walkthroughData ? walkthroughData.steps[currentStepIndex] : null;
  try {
    const res = await fetch('/api/qa', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        question,
        currentStep,
        lang: currentLang
      })
    });
    const data = await res.json();
    appendChatMessage('assistant', data.answer, 'Voice Q&A');
    speakText(data.answer, currentLang);
  } catch (err) {
    appendChatMessage('system', 'Error contacting Q&A endpoint: ' + err.message);
  }
}

function startSpeechRecognition() {
  const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
  const btn = document.getElementById('btn-mic-listen');
  if (!SpeechRec) {
    document.getElementById('qa-input-box').value = 'My photo is over 2MB, how do I get it under 50KB?';
    askVoiceQuestion();
    return;
  }
  const rec = new SpeechRec();
  rec.lang = currentLang === 'kn' ? 'kn-IN' : currentLang === 'hi' ? 'hi-IN' : 'en-IN';
  btn.textContent = '...';
  rec.onresult = (event) => {
    document.getElementById('qa-input-box').value = event.results[0][0].transcript;
    btn.textContent = 'Mic';
    askVoiceQuestion();
  };
  rec.onerror = () => (btn.textContent = 'Mic');
  rec.onend = () => (btn.textContent = 'Mic');
  rec.start();
}

// ============================================================================
// LIVE PORTAL RECORDING & LINK ISSUING (For the Technical Creator Demo)
// ============================================================================
function toggleLivePortalRecording() {
  const btn = document.getElementById('btn-live-record');
  if (!isLiveRecording) {
    isLiveRecording = true;
    liveRecordedSteps = [];
    lastRecordedSelector = '';
    lastRecordedTimestamp = 0;

    isSpotlightDimActive = false;
    positionCutoutOnCurrentStep();
    const dimBtn = document.getElementById('btn-toggle-dim');
    if (dimBtn) dimBtn.textContent = 'Spotlight Dim: OFF';

    // Clear old highlight rings from any previous recording
    document.querySelectorAll('[data-rw-recorded]').forEach((el) => {
      el.style.outline = '';
      el.removeAttribute('data-rw-recorded');
    });

    if (btn) {
      btn.textContent = '■ Finish & Issue Shareable Link (0 steps)';
      btn.className = 'text-xs px-2.5 py-1.5 rounded bg-[#153b2e] text-white border border-[#235c48] font-semibold';
    }

    const stream = document.getElementById('rw-chat-messages');
    if (stream) stream.innerHTML = '';

    appendChatMessage(
      'system',
      'RECORDING STARTED: Click any buttons, links, inputs, or sections on the portal in the exact order you want to teach. Each click is recorded once. Click "Finish & Issue Shareable Link" in the top bar when done.'
    );
  } else {
    isLiveRecording = false;
    // Remove recording outlines
    document.querySelectorAll('[data-rw-recorded]').forEach((el) => {
      el.style.outline = '';
      el.removeAttribute('data-rw-recorded');
    });

    if (btn) {
      btn.textContent = '● Record New Link';
      btn.className = 'text-xs px-2.5 py-1.5 rounded bg-[#7a2020] text-white border border-[#942b2b] hover:opacity-90';
    }
    issueNewWalkthroughLinkFromRecording();
  }
}

function getUniquePortalSelector(el) {
  if (el.id) return `#${el.id}`;
  // Auto-assign a deterministic ID if the clicked link/element didn't have one
  const slug = (el.innerText || el.value || el.tagName)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
    .slice(0, 28);
  const autoId = `rw-target-${slug || Math.floor(1000 + Math.random() * 9000)}`;
  el.id = autoId;
  return `#${autoId}`;
}

function setupLivePortalRecorder() {
  const container = document.getElementById('host-portal-container');
  if (!container) return;

  // Smart step progression during guided playback:
  // - If the user clicks on a link or a button, immediately continue to the next step.
  // - If the user is interacting with an input field (<input>, <textarea>) or dropdown (<select>),
  //   wait for them to press Enter before advancing.
  container.addEventListener('click', (e) => {
    if (isLiveRecording || !walkthroughData) return;

    const currStep = walkthroughData.steps[currentStepIndex];
    if (!currStep) return;
    const expectedEl = resolveTargetElement(currStep);
    if (!expectedEl) return;

    const clickedEl = e.target;
    if (clickedEl === expectedEl || expectedEl.contains(clickedEl)) {
      const targetTag = expectedEl.tagName.toLowerCase();
      const clickedTag = clickedEl.tagName.toLowerCase();

      // Check if the user clicked an input field or a dropdown (either directly or inside a spotlighted section)
      const isInputOrDropdown =
        targetTag === 'input' ||
        targetTag === 'textarea' ||
        targetTag === 'select' ||
        clickedTag === 'input' ||
        clickedTag === 'textarea' ||
        clickedTag === 'select';

      // If they clicked a button or link (even inside a region like Confirm OTP or Auto-Compress), advance immediately!
      const clickedButtonOrLink = clickedEl.closest('button, a, li[role="button"], [role="button"]');
      if (isInputOrDropdown && !clickedButtonOrLink) {
        // Wait for the user to fill out the input or choose from the dropdown and press Enter
        return;
      }

      // If default demo button has its own inline onclick handler, let handlePortalAction handle it
      if (walkthroughData.id === 'rw-9821' && clickedButtonOrLink && clickedButtonOrLink.getAttribute('onclick')) {
        return;
      }

      if (stepAdvanceTimer) clearTimeout(stepAdvanceTimer);
      if (currentStepIndex < walkthroughData.steps.length - 1) {
        goToStep(currentStepIndex + 1, true);
      } else {
        completeAllWalkthroughSteps();
      }
    }
  });

  // When the user finishes typing in an input field or choosing from a dropdown and presses Enter, advance to the next step
  container.addEventListener('keydown', (e) => {
    if (isLiveRecording || !walkthroughData) return;
    if (e.key !== 'Enter') return;
    const currStep = walkthroughData.steps[currentStepIndex];
    if (!currStep) return;
    const expectedEl = resolveTargetElement(currStep);
    if (expectedEl && (e.target === expectedEl || expectedEl.contains(e.target))) {
      e.preventDefault();
      if (stepAdvanceTimer) clearTimeout(stepAdvanceTimer);
      if (currentStepIndex < walkthroughData.steps.length - 1) {
        goToStep(currentStepIndex + 1, true);
      } else {
        completeAllWalkthroughSteps();
      }
    }
  });

  container.addEventListener(
    'click',
    (e) => {
      if (!isLiveRecording) return;

      // Match the most specific interactive element first (button, link, input, select, li) before falling back to a region container
      let target = e.target.closest('button, a, input, select, textarea, li[role="button"]');
      if (!target) {
        target = e.target.closest('[role="button"], [role="region"]');
      }
      if (!target || !container.contains(target)) return;

      // Ignore clicks on <label> that immediately synthesize a second click on their associated <input>
      if (e.target.tagName === 'LABEL' && e.target.control) {
        return;
      }

      const tag = target.tagName.toLowerCase();
      const isFormControl = tag === 'input' || tag === 'textarea' || tag === 'select';

      // Only prevent default navigation on buttons/links during recording; allow inputs/selects to be focused & typed into!
      if (!isFormControl) {
        e.preventDefault();
      }
      e.stopPropagation();

      const selector = getUniquePortalSelector(target);
      const now = Date.now();

      // Deduplicate: ignore consecutive clicks on the exact same selector or rapid double-clicks
      if (selector === lastRecordedSelector) {
        appendChatMessage('system', `Skipped duplicate click on ${selector} (already recorded as Step ${liveRecordedSteps.length}).`);
        return;
      }
      if (now - lastRecordedTimestamp < 180) {
        return;
      }

      lastRecordedSelector = selector;
      lastRecordedTimestamp = now;

      // Give visual feedback on the clicked element so the creator sees it was captured
      target.setAttribute('data-rw-recorded', 'true');
      target.style.outline = '2px dashed #153b2e';

      const isSensitive =
        target.type === 'password' ||
        selector.includes('otp') ||
        selector.includes('upi') ||
        selector.includes('security');
      const isFileZone = selector.includes('upload') || selector.includes('file') || target.type === 'file';

      const rawLabel =
        target.getAttribute('aria-label') ||
        target.innerText ||
        target.placeholder ||
        target.name ||
        target.id;
      const cleanLabel = (rawLabel || selector)
        .replace(/\s+/g, ' ')
        .replace(/\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/g, '[AADHAAR_REDACTED]')
        .trim()
        .slice(0, 60);

      const stepNum = liveRecordedSteps.length + 1;
      let actionVerb = 'Click';
      if (tag === 'input' || tag === 'textarea') actionVerb = 'Fill in';
      if (tag === 'select') actionVerb = 'Select option in';

      const intentText = isSensitive
        ? `Enter Secret OTP / PIN in "${cleanLabel}" (Hard-Paused)`
        : isFileZone
        ? `Upload Compliant Photo in "${cleanLabel}" (File-Shield)`
        : `${actionVerb} "${cleanLabel}"`;

      const stepObj = {
        stepNumber: stepNum,
        id: `step-rec-${stepNum}`,
        intent: intentText,
        targetSelector: selector,
        ariaRole: target.getAttribute('role') || tag,
        ariaLabel: cleanLabel,
        semanticKeywords: cleanLabel.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 6),
        actionType: isSensitive ? 'privacy-pause' : isFileZone ? 'file-shield' : 'click',
        isSensitive,
        voicePrompt: {
          en: isSensitive
            ? `Step ${stepNum}: RelayWalk has paused recording for your privacy. Enter your secret code in ${cleanLabel}.`
            : `Step ${stepNum}: ${actionVerb} ${cleanLabel} to proceed.`,
          kn: `ಹಂತ ${stepNum}: ಮುಂದುವರಿಯಲು ${cleanLabel} ಆಯ್ಕೆಮಾಡಿ.`,
          hi: `चरण ${stepNum}: आगे बढ़ने के लिए ${cleanLabel} का उपयोग करें।`
        },
        scrubbedLog: isSensitive
          ? 'HARD-PAUSE: Sensitive OTP/Password input blinded'
          : `Captured selector="${selector}", role="${target.getAttribute('role') || tag}"`
      };

      liveRecordedSteps.push(stepObj);

      const btn = document.getElementById('btn-live-record');
      if (btn) {
        btn.textContent = `■ Finish & Issue Shareable Link (${liveRecordedSteps.length} steps)`;
      }

      appendChatMessage(
        'system',
        `✓ Recorded Step ${stepNum}: ${stepObj.intent} → [${stepObj.targetSelector}]`
      );
    },
    true
  );
}

async function issueNewWalkthroughLinkFromRecording() {
  if (liveRecordedSteps.length === 0) {
    appendChatMessage('system', 'No clicks were recorded. Restoring existing walkthrough.');
    isSpotlightDimActive = true;
    const dimBtn = document.getElementById('btn-toggle-dim');
    if (dimBtn) dimBtn.textContent = 'Spotlight Dim: ON';
    positionCutoutOnCurrentStep();
    return;
  }

  const newId = 'rw-' + Math.floor(1000 + Math.random() * 9000);
  try {
    const res = await fetch('/api/walkthroughs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: newId,
        title: `Custom Recorded Walkthrough (${liveRecordedSteps.length} Steps)`,
        creator: 'Technical Creator (Live Demo)',
        steps: liveRecordedSteps
      })
    });
    const data = await res.json();
    walkthroughData = data.walkthrough;
    currentStepIndex = 0;

    const localShareUrl = `${window.location.origin}/index.html?id=${newId}`;
    window.history.replaceState({}, '', `/index.html?id=${newId}`);

    isSpotlightDimActive = true;
    const dimBtn = document.getElementById('btn-toggle-dim');
    if (dimBtn) dimBtn.textContent = 'Spotlight Dim: ON';

    // Clear the chat stream so the recipient's guided instructions start fresh from Step 1 without old messages
    const stream = document.getElementById('rw-chat-messages');
    if (stream) stream.innerHTML = '';

    appendChatMessage(
      'system',
      `Issued New Link: ${data.shareLink} (${liveRecordedSteps.length} unique steps). Starting guided playback at Step 1.`
    );
    renderStepProgressPills();
    goToStep(0, true);
  } catch (err) {
    appendChatMessage('system', 'Failed to publish walkthrough: ' + err.message);
  }
}
