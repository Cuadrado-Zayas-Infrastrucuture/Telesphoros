// This offline sketch has one browser profile, no signed-in identity.
// Preference storage is separate from the synthetic thread archive.
const chatPreferenceKey = "telesphoros.sketch.chat.v1";
let sessionOnly = false;
function readChatPreferences() {
  let raw;
  try { raw = localStorage.getItem(chatPreferenceKey); }
  catch { sessionOnly = true; }
  let saved;
  try { saved = JSON.parse(raw || "null"); }
  catch { saved = null; }
  return {
    width: Number.isInteger(saved?.width) && saved.width >= 340 && saved.width <= 1460 ? saved.width : null,
    full: saved?.full === true,
    model: demoModels.find(m => m.name === saved?.model)?.name ?? demoModels[0].name
  };
}
let {width:preferredWidth, full:preferFull, model:selectedModel} = readChatPreferences();
function saveChatPreferences() {
  try {
    if (preferredWidth === null && !preferFull && selectedModel === demoModels[0].name)
      localStorage.removeItem(chatPreferenceKey);
    else
      localStorage.setItem(chatPreferenceKey, JSON.stringify({
        width: preferredWidth, full: preferFull, model: selectedModel
      }));
    sessionOnly = false;
  } catch {
    sessionOnly = true;
  }
}
function restoreChatLayout() {
  if (preferFull && !aid.hidden && !sheet.classList.contains("expanded") &&
      !matchMedia("(max-width:600px)").matches) toggleFullChat(false);
}
function chatPreferenceInfo() {
  return sessionOnly
    ? "Browser storage is unavailable. Chat preferences apply only to this session."
    : "This browser remembers your chat size and model. Manage saved conversations in Chat history. Drafts stay in this session.";
}
function resetChatPreferences() {
  preferredWidth = null;
  preferFull = false;
  selectedModel = demoModels[0].name;
  saveChatPreferences();
  sizeDock();
  if (!aid.hidden && !$("draftBody")) renderAid();
  $("chatPrefInfo").textContent = sessionOnly
    ? "Reset for this session. The browser could not clear saved preferences."
    : "Chat preferences reset to the default size and " + selectedModel + ".";
}
