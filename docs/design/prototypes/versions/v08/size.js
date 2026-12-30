// Keep the mounted chat and draft editor intact when changing layouts.
const splitter = $("splitter"), dock = $("dock"), layout = dock.parentElement;
let dragStart = null;
function sizeDock() {
  if (!document.body.classList.contains("assisted")) return;
  const min = 340;
  const max = Math.max(min, layout.clientWidth - $("nav").offsetWidth - 48 - 395);
  const width = Math.round(Math.max(min, Math.min(max, preferredWidth ?? layout.clientWidth * .385)));
  layout.style.setProperty("--chat-width", width + "px");
  splitter.setAttribute("aria-valuemin", min);
  splitter.setAttribute("aria-valuemax", max);
  splitter.setAttribute("aria-valuenow", width);
  splitter.setAttribute("aria-valuetext", width + " pixels");
}
function resizeToWidth(px) {
  preferredWidth = px == null ? null : Math.max(+splitter.getAttribute("aria-valuemin"),
    Math.min(+splitter.getAttribute("aria-valuemax"), Math.round(px)));
  preferFull = false;
  sizeDock();
  if (!dragStart) saveChatPreferences();
}
splitter.onpointerdown = e => {
  if (e.button || dragStart) return;
  splitter.setPointerCapture(e.pointerId);
  dragStart = {id:e.pointerId, x:e.clientX, width:dock.offsetWidth};
  document.body.classList.add("resizing");
};
splitter.onpointermove = e => {
  if (dragStart?.id === e.pointerId) resizeToWidth(dragStart.width + dragStart.x - e.clientX);
};
splitter.onlostpointercapture = () => {
  if (dragStart && dragStart.width !== dock.offsetWidth) saveChatPreferences();
  dragStart = null;
  document.body.classList.remove("resizing");
};
splitter.ondblclick = () => resizeToWidth(null);
splitter.onkeydown = e => {
  const w = dock.offsetWidth;
  const widths = { ArrowLeft:w+24, ArrowRight:w-24, Home:0, End:Infinity, Enter:null };
  if (!Object.hasOwn(widths,e.key)) return;
  e.preventDefault();
  resizeToWidth(widths[e.key]);
};
new ResizeObserver(sizeDock).observe(layout);
function moveChat(destination) {
  const log = aid.querySelector(".pkLog > div:first-child") || $("aBody");
  const y = log?.scrollTop || 0;
  const atEnd = log && log.scrollHeight-log.clientHeight-y < 6 && y>0;
  if(destination===dock) {
    sheet.close();
    dock.append(aid);
    sizeDock();
  } else {
    sheet.append(aid);
    sheet.showModal();
  }
  if(log) log.scrollTop = atEnd ? log.scrollHeight : y;
}
function toggleFullChat(remember = true) {
  const full = sheet.classList.toggle("expanded");
  if (remember === true) {
    preferFull = full;
    saveChatPreferences();
  }
  if(wide.matches) moveChat(full ? sheet : dock);
  $("expandChat").focus({ preventScroll:true });
}
sheet.addEventListener("cancel", e => {
  e.preventDefault();
  if(sheet.classList.contains("expanded")) toggleFullChat();
  else closeAid();
});
wide.onchange = () => {
  if(aid.hidden) return;
  const active = document.activeElement;
  docked = wide.matches;
  document.body.classList.toggle("assisted", docked);
  if(!sheet.classList.contains("expanded")) moveChat(docked ? dock : sheet);
  if(aid.contains(active)) active.focus({preventScroll:true});
};
matchMedia("(max-width:600px)").onchange = e => {
  if(e.matches) sheet.classList.remove("expanded");
};
