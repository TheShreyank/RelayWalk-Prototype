function sendToActiveTab(command) {
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    if (!tabs[0]) return;
    chrome.tabs.sendMessage(tabs[0].id, { command }, (res) => {
      const st = document.getElementById('status');
      if (chrome.runtime.lastError) {
        st.textContent = 'Refresh tab to activate Shadow DOM agent.';
        return;
      }
      if (res && res.status) {
        st.textContent = `Status: ${res.status.toUpperCase()}`;
      }
    });
  });
}

document.getElementById('btn-start-rec').addEventListener('click', () => sendToActiveTab('START_RECORD'));
document.getElementById('btn-stop-rec').addEventListener('click', () => sendToActiveTab('STOP_RECORD'));
document.getElementById('btn-play').addEventListener('click', () => sendToActiveTab('PLAY_WALKTHROUGH'));
document.getElementById('btn-next').addEventListener('click', () => sendToActiveTab('NEXT_STEP'));
document.getElementById('btn-open-portal').addEventListener('click', () => {
  chrome.tabs.create({ url: 'http://localhost:3000' });
});
