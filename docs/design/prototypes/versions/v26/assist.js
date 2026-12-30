// Simulated responses only. No model, chart, message or network integration.
const wide = matchMedia("(min-width:1160px)"),
  aid = $("aid"),
  sheet = $("sheet"),
  ask = $("ask");
// These are display choices for the offline UI. Never use this list for provider routing.
const demoModels=[
 {name:"Claude Haiku 4.5",provider:"Anthropic"},
 {name:"GPT-5",provider:"OpenAI"},
 {name:"Gemini 2.5 Pro",provider:"Google"}
];
/*PREFERENCES*/
const draftOrigins=new Map();
let reviewedNotes = [],
  noteBuffers = new Map();
let docked = wide.matches,
  aidMode = "start",
  target = null;
const canDraft = () =>
  role === "Clinician" &&
  opened &&
  item(chosen, indication).ref != null &&
  !!saved();
const openTasks = () =>
  tasks.filter((t) => t.due).sort((a, b) => a.due.localeCompare(b.due));
const subject = () =>
  meds[chosen] + (chosen === 0 ? " — " + uses[indication] : "");
const listNames = (ids) =>
  new Intl.ListFormat("en").format(ids.map((i) => meds[i]));
const aidButton = (mode, label, icon = "ChevronRight") =>
  '<button class="aLink" data-action="' +
  mode +
  '">' +
  label +
  ico(icon) +
  "</button>";
const showSource = (name, text) =>
  '<details class="aSource"><summary>' +
  ico("BookOpen") +
  esc(name) +
  ico("ChevronDown") +
  "</summary><div>" +
  text +
  "</div></details>";
function clearAidState() {
  aidMode = "start";
  target = null;
  noteBuffers.clear();
  draftOrigins.clear();
  conversations.clear();
  kitRender(null);
}
function syncAid() {
  aidMode = "start";
  target = null;
  ask.hidden = !canFollow() || atDesk;
  ask.innerHTML = ico("MessagesSquare") + "Ask Telesphoros";
  const visible = !atDesk && canFollow() && (wide.matches ? docked : sheet.open);
  ask.setAttribute("aria-expanded", String(visible));
  aid.hidden = !visible;
  document.body.classList.toggle("assisted", visible && wide.matches);
  if (visible) { sizeDock(); renderAid(); }
  else kitRender(null);
}
function closeAid(focus = true) {
  if (wide.matches) docked = false;
  sheet.classList.remove("expanded");
  if (sheet.open) sheet.close();
  $("dock").append(aid);
  syncAid();
  if (focus) ask.focus({ preventScroll: true });
}
function requestAid(mode = "start", task = null) {
  if (atDesk || !canFollow()) return;
  if (wide.matches) docked = true;
  else if (!sheet.open) {
    sheet.append(aid);
    sheet.showModal();
  }
  syncAid();
  if (mode !== "start") {
    target = task;
    aidMode = mode;
    if (!["note", "counsel"].includes(mode)) {
      const chat = conversations.get(scopeForChat());
      chat.mode = mode;
      chat.target = target;

      chat.turns.push({
        model: selectedModel,
        question: task
          ? "Prepare questions for " + followName(task)
          : mode === "explain"
            ? "Explain this result"
            : mode,
        answer: "",
      });
    }
    renderAid();
  }
  restoreChatLayout();
  $("aidTitle").focus({ preventScroll: true });
  if (wide.matches && aid.getBoundingClientRect().top < 0)
    aid.scrollIntoView({ block: "start" });
}
function leaveAid(action) {
  if (sheet.open && wide.matches) toggleFullChat(false);
  else if (sheet.open) closeAid(false);
  action();
}
/*SIZE*/
ask.onclick = () => (aid.hidden ? requestAid() : closeAid());
function briefing() {
  const g = groups(),
    over = openTasks().filter((t) => t.due < today),
    due = openTasks().filter((t) => t.due === today);
  const waiting = unscheduled();
  return (
    '<h3>Patient briefing</h3><p class="aLead">Based on 20 medicines and the follow-up list.</p>' +
    '<div class="aBlock"><b>Decisions</b><p>' +
    (g.pending.length
      ? listNames(g.pending) +
        (g.pending.length === 1 ? " needs" : " need") +
        " review."
      : "No more decisions are available for the selected uses.") +
    "</p></div>" +
    '<div class="aBlock"><b>Follow-ups</b><p>' +
    (over.length+due.length ? (over.length+due.length) + (over.length+due.length===1?" follow-up is":" follow-ups are") + " due or overdue. " : "") +
    [
      over.length ? over.map((t) => followName(t)).join(", ") + " overdue." : "",
      due.length ? due.map((t) => followName(t)).join(", ") + " due today." : "",
      waiting.length
        ? waiting.length +
          (waiting.length === 1
            ? " still needs a date."
            : " still need a date.")
        : "",
    ]
      .filter(Boolean)
      .join(" ")
      .concat(
        !over.length && !due.length && !waiting.length
          ? "None due today or overdue."
          : "",
      ) +
    "</p></div>" +
    '<div class="aBlock"><b>On hold</b><p>' +
    g.held
      .map(
        (i) =>
          meds[i] +
          (i === 2
            ? " needs a test."
            : i === 0
              ? " lacks guidance for this use."
              : " needs verification."),
      )
      .join(" ") +
    "</p></div>" +
    '<p class="aMeta">No guideline loaded for ' +
    g.other.length +
    " medicines. This does not mean it is safe.</p>" +
    (g.pending.length
      ? aidButton(
          "review",
          "Review " + meds[g.pending[0]].toLowerCase(),
          "ArrowRight",
        )
      : "") +
    aidButton("follow", "See follow-ups", "ArrowRight")
  );
}
function medicineHelp(mode) {
  const r = item(chosen, indication),
    ev = evidence[r.ref];
  const held = r.ref == null;
  if (held)
    return (
      "<h3>" +
      r.title +
      "</h3><p>" +
      esc(r.why) +
      '</p><div class="aBlock"><b>What happens next</b><p>' +
      esc(r.next) +
      '</p></div><p class="aMeta">Clinical drafts are unavailable for this result.</p>' +
      (chosen === 2 ? aidButton("coverage", "See test coverage") : "") +
      aidButton("all", "View all medicines")
    );
  const citation = ev.table + " — " + ev.row + " — " + ev.version;
  const basis =
    "<blockquote>" +
    esc(ev.text) +
    '</blockquote><p class="aMeta">' +
    esc(citation) +
    " — " +
    esc(ev.strength) +
    " recommendation. Synthetic example only.</p>";
  if (mode === "evidence")
    return (
      "<h3>Supporting evidence</h3><p>" +
      ev.gene +
      " — " +
      ev.row +
      "</p><p>Original synthetic wording</p>" +
      basis +
      aidButton("explain", "Explain this result")
    );
  if (mode === "note" || mode === "counsel") {
    if (!canDraft())
      return (
        "<h3>Decision needed</h3><p>Record a clinician decision for this use before starting a draft.</p>" +
        aidButton("explain", "Explain this result")
      );
    const d = saved(),
      note = mode === "note",
      key = selectedKey() + mode;
    const example = note
      ? "Reviewed " +
        subject() +
        ". " +
        r.why +
        " Decision recorded: " +
        labels[d.pick] +
        "."
      : (chosen === 0
          ? "Your test suggests your body may not activate enough clopidogrel for it to work as expected."
          : "Your test suggests simvastatin may build up in your body, which can increase the risk of muscle injury.") +
        " Ask your care team what this result means for you.";
    const prior = reviewedNotes.find((x) => x.key === key);
    if (prior)
      return (
        "<h3>Reviewed draft</h3><p>" +
        esc(prior.text) +
        "</p>" +
        aidButton("history", "View in history")
      );
    if(!draftOrigins.has(key))draftOrigins.set(key,selectedModel);
    return (
      "<h3>" +
      (note ? "Clinical note" : "Patient explanation") +
      '</h3><span class="modelCredit">'+esc(draftOrigins.get(key))+' — Simulated</span><p class="aMeta">AI-assisted draft — review before saving. Not approved for clinical use.</p><div class="aBlock"><b>Recorded decision</b><p>' +
      labels[d.pick] +
      (d.note ? " — " + esc(d.note) : "") +
      "</p></div>" +
      showSource("Check source wording", basis) +
      '<label class="aDraft">Edit draft<textarea id="draftBody" maxlength="1500" rows="5">' +
      esc(noteBuffers.get(key) ?? example) +
      "</textarea></label>" +
      '<label class="aConfirm"><input type="checkbox" id="reviewed">I checked this draft against the record.</label><button class="primary" id="saveDraft" disabled>Save to demo history</button><p class="aMeta">No message will be sent.</p>'
    );
  }
  const explanation =
    chosen === 0
      ? "Clopidogrel needs to be activated by the body to work. This test suggests the patient may make very little of the active form."
      : "The test suggests this patient may clear less simvastatin from the blood. Higher levels can increase the risk of muscle injury.";
  const context =
    chosen === 0
      ? "The selected use is " +
        uses[indication].toLowerCase() +
        ". It determines which guideline table applies. The table for another use may give different guidance."
      : "The test result points to increased exposure. It does not tell us whether the patient has muscle symptoms.";
  const answer =
    mode === "explain"
      ? "<h3>Why this result?</h3><p>" +
        esc(explanation) +
        '</p><div class="aBlock"><b>' +
        (chosen === 0 ? "Why the use matters" : "What the test tells us") +
        "</b><p>" +
        esc(context) +
        "</p></div>"
      : "<h3>Reviewing " +
        meds[chosen].toLowerCase() +
        "</h3><p>" +
        (saved()
          ? "A decision is recorded for this use."
          : "Check the result and its source before recording a decision.") +
        "</p>" +
        aidButton("explain", "Explain this result");
  return (
    answer +
    aidButton("evidence", "Show supporting evidence") +
    (canDraft()
      ? aidButton("note", "Draft clinical note", "NotebookPen") +
        aidButton("counsel", "Draft patient explanation", "FileText")
      : role === "Clinician"
        ? '<p class="aMeta">After you record a decision, you can draft a note or patient explanation here.</p>'
        : '<p class="aMeta">Read-only review.</p>')
  );
}
function followHelp() {
  if (target && target.due) {
    const prompts = new Map([
      [tasks[0], "How have you been feeling since taking this medicine?"],
      [tasks[1], "Were you able to keep a home blood pressure log?"],
      [tasks[2], "Has the next lab appointment been confirmed?"],
    ]);
    return (
      "<h3>Prepare for follow-up</h3><p><b>" +
      followName(target) +
      "</b> — " +
      fmt(target.due) +
      '</p><div class="aBlock"><b>Recorded goal</b><p>' +
      esc(target.goal) +
      "</p></div><h4>Questions to consider</h4><ol><li>" +
      (prompts.get(target) || "What has changed since your last visit?") +
      '</li><li>Have you had any difficulty taking this medicine?</li><li>What would you like to discuss with your care team?</li></ol><p class="aMeta">Example questions only. No response has been recorded.</p>' +
      aidButton("entry", "Open follow-up", "ArrowRight")
    );
  }
  const items = openTasks();
  return (
    "<h3>Prepare a follow-up</h3><p>Choose a scheduled review to see its goal and suggested questions.</p>" +
    items
      .map((t) =>
        aidButton("task" + tasks.indexOf(t), followName(t) + " — " + fmt(t.due)),
      )
      .join("") +
    (!items.length ? "<p>No open reminders.</p>" : "") +
    (unscheduled().length
      ? aidButton("follow", "Find decisions without a date")
      : "")
  );
}
function contentForAid() {
  if (aidMode === "unsupported")
    return (
      "<h3>Outside this preview</h3><p>This demo can explain a displayed result or help you find a section. It cannot choose a treatment, suggest a dose or change a decision.</p>" +
      aidButton("start", "Show available help")
    );
  if (opened && item(chosen, indication).ref == null && aidMode !== "prepare")
    return medicineHelp("start");
  if (aidMode === "prepare") return followHelp();
  if (opened) return medicineHelp(aidMode);
  if (aidMode === "brief" || (active === "Overview" && aidMode === "start"))
    return briefing();
  if (active === "Followups") return followHelp();
  if (active === "History")
    return (
      "<h3>What changed?</h3><p>Decisions recorded: " +
      decisions.length +
      "<br>Follow-up updates: " +
      activity.length +
      "<br>Reviewed drafts: " +
      reviewedNotes.length +
      "</p>" +
      (decisions.length
        ? '<div class="aBlock"><b>Latest decision</b><p>' +
          esc(decisions[0].subject) +
          " — " +
          labels[decisions[0].pick] +
          "</p></div>"
        : "") +
      decisions
        .filter((d) => d.key === keyFor(Number(d.key.split("-")[0])))
        .map((d) =>
          aidButton("revisit" + d.key.split("-")[0], "Open " + d.subject),
        )
        .join("") +
      aidButton("brief", "Show patient briefing")
    );
  if (active === "Lab" || active === "Genes")
    return (
      "<h3>What’s missing?</h3><p>The lab report has no test result for celecoxib. Omeprazole has a result, but the guidance still needs verification.</p><p>Both decisions remain on hold.</p>" +
      aidButton("test", "View celecoxib hold") +
      aidButton("verification", "View omeprazole hold")
    );
  return (
    "<h3>Find a medication</h3><p>Search the list by name. Open a medicine to see its guidance and ask about the result.</p>" +
    aidButton("brief", "Show patient briefing") +
    aidButton("coverage", "See test coverage")
  );
}
const conversations = new Map();
const scopeForChat = () =>
  [
    patient.id,role,
    opened ? "medicine-" + selectedKey() : active,
    indication,
    decisions.length,
    activity.length,
    reviewedNotes.length,
  ].join("|");
function routeMessage(value) {
  const q = value.toLowerCase().replace(/\s+/g, " ");
  if (
    opened &&
    candidates.some((m, i) => i !== chosen && q.includes(m.toLowerCase()))
  )
    return "otherMedicine";
  if (
    /dose|dosage|prescri|switch|recommend|should|safe|diagnos|treat|stop|ignore|override|substitute| mg\b|how much|clear a hold/.test(
      q,
    )
  )
    return "unsupported";
  if (/overdue|due today|what.*due|which.*due|follow.*due/.test(q))
    return "due";
  if (/follow|reminder/.test(q)) return "prepare";
  if (/history|past decision|what changed/.test(q)) return "historyHelp";
  if (/lab|coverage|test.*miss|missing test/.test(q)) return "labHelp";
  if (opened && /patient explanation|counsel|handout/.test(q)) return "counsel";
  if (opened && /note|draft|document/.test(q)) return "note";
  if (opened && /evidence|source|guideline|citation/.test(q)) return "evidence";
  if (opened && /why|explain|hold|result|mean/.test(q)) return "explain";
  if (!opened && /hold|blocked|waiting/.test(q)) return "holds";
  if (!opened && /brief|summary|summar|overview|attention|start/.test(q))
    return "brief";
  if (/help|options|can you do/.test(q)) return "start";
  return "unsupported";
}
function extraReply() {
  if (aidMode === "otherMedicine")
    return (
      "<h3>Check the medicine</h3><p>This chat is about " +
      esc(subject()) +
      ". Open the other medicine to review its own evidence.</p>" +
      aidButton("all", "View all medicines")
    );
  if (aidMode === "due") {
    const due = openTasks().filter((t) => t.due <= today);
    return (
      "<h3>Due or overdue</h3>" +
      (due
        .map(
          (t) =>
            '<div class="aBlock"><b>' +
            followName(t) +
            " — " +
            dueState(t) +
            "</b><p>" +
            esc(t.goal) +
            "</p></div>",
        )
        .join("") || "<p>No follow-ups are due today or overdue.</p>") +
      aidButton("follow", "Open follow-ups")
    );
  }
  if (aidMode === "holds")
    return (
      "<h3>Why are these on hold?</h3>" +
      groups()
        .held.map(
          (i) =>
            "<p><b>" +
            meds[i] +
            "</b> — " +
            esc(item(i, indication).why) +
            "</p>",
        )
        .join("") +
      aidButton("coverage", "See test coverage")
    );
  if (aidMode === "labHelp")
    return (
      "<h3>Test coverage</h3><p>Celecoxib needs a missing result. Omeprazole has a result, but the guidance needs verification. Both decisions stay on hold.</p>" +
      aidButton("coverage", "Open test coverage")
    );
  if (aidMode === "historyHelp")
    return (
      "<h3>Session history</h3><p>Decisions recorded: " +
      decisions.length +
      "<br>Follow-up updates: " +
      activity.length +
      "<br>Reviewed drafts: " +
      reviewedNotes.length +
      "</p>" +
      aidButton("history", "View history")
    );
  return contentForAid();
}
function renderAid() {
  if (!canFollow() || aid.hidden) return;
  const scope = scopeForChat();
  const chat = conversations.get(scope) || newThread();
  conversations.set(scope, chat);
  if (aidMode === "start" && chat.mode !== "start") {
    aidMode = chat.mode;
    target = chat.target;
  }
  const drafting =
    ["note", "counsel"].includes(aidMode) &&
    canDraft() &&
    !reviewedNotes.some((x) => x.key === selectedKey() + aidMode);
  const context = target
    ? followName(target) + " — Follow-up"
    : aidMode === "prepare"
      ? "Follow-ups"
      : opened
        ? subject()
        : sections[active][1];
  const template = document.createElement("template");
  const resumed = aidMode === "resume";
  template.innerHTML = resumed ? "" : extraReply();
  const suggestions = Array.from(
    template.content.querySelectorAll("button[data-action]"),
    (btn) => {
      const s = { action: btn.dataset.action, label: btn.textContent.trim() };
      btn.remove();
      return s;
    },
  );
  if (!opened && active === "Overview" && aidMode === "start") {
    template.innerHTML='<h3 class="quickHeading">Shortcuts</h3>';
    suggestions.splice(
      0,
      suggestions.length,
      { action: "brief", label: "Summarize this patient" },
      { action: "holds", label: "Why are medicines on hold?" },
      { action: "due", label: "Which follow-ups are due?" },
    );
    if (groups().pending.length)
      suggestions.push({
        action: "review",
        label: "Review " + meds[groups().pending[0]].toLowerCase(),
      });
  }
  if (opened && item(chosen, indication).ref == null && aidMode === "start")
    suggestions.unshift({
      action: "explain",
      label: "Explain the missing evidence",
    });
  const summary = template.content.cloneNode(true);
  summary
    .querySelectorAll(".aBlock,p,h3,h4,li,br,blockquote")
    .forEach((n) => n.before("\n"));
  const answer = summary.textContent.trim().replace(/\n{2,}/g, "\n");
  if (!drafting && !resumed && chat.turns.length && chat.mode === aidMode && !chat.turns.at(-1).answer) {
    chat.turns.at(-1).answer = answer;
    storeTurn(chat);
  }
  const send = (action, question) => {
    if (!canFollow() || scopeForChat() !== scope) return;
    if (
      [
        "review",
        "history",
        "coverage",
        "all",
        "entry",
        "follow",
        "test",
        "verification",
      ].includes(action) ||
      action.startsWith("revisit")
    ) {
      actAid(action);
      return;
    }
    if (action === "start") {
      chat.mode = "start";
      chat.target = null;
    }
    target = action.startsWith("task") ? tasks[Number(action.slice(4))] : null;
    aidMode = target ? "prepare" : action;
    const editor =
      ["note", "counsel"].includes(aidMode) &&
      canDraft() &&
      !reviewedNotes.some((x) => x.key === selectedKey() + aidMode);
    const priorDraft = ["note", "counsel"].includes(aidMode) && canDraft();
    if (!editor && !priorDraft) {
      chat.turns.push({ question, answer: "", model: selectedModel });

      chat.mode = aidMode;
      chat.target = target;
    }
    renderAid();
    if (editor) $("aidTitle").focus({ preventScroll: true });
    else $("askInput")?.focus({ preventScroll: true });
  };
  const act = (action, label) => {
    if (drafting && action === "start") {
      aidMode = chat.mode;
      target = chat.target;
      renderAid();
      return;
    }
    send(action, label);
  };
  kitRender({
    quick:!!template.content.querySelector(".quickHeading"),
    scope:scope+"|"+chat.id,
    resumed,
    temporary:sessionOnly || historyUnavailable,
    history:openChatHistory,
    start:startChat,
    picker: {
      models:demoModels, selected:selectedModel,
      choose:(name)=>{
        if(!canFollow()||scopeForChat()!==scope||!demoModels.some(m=>m.name===name)||name===selectedModel)return;
        selectedModel=name;
        saveChatPreferences();
        renderAid();
        $("announce").textContent=name+" selected for the next simulated reply.";
      }
    },
    body: template.innerHTML,
    context,
    patient: demoPatientName,
    draft: drafting,
    turns: chat.turns.map((m) => ({ ...m })),
    suggestions,
    send: (q) => send(routeMessage(q), q),
    act,
    close: () => closeAid(),
    expand: () => toggleFullChat(),
    clear: () => {
      if(!eraseThread(chat.id))openChatHistory();
    },
  });
  if ($("saveDraft")) {
    const key = selectedKey() + aidMode,
      body = $("draftBody"),
      confirm = $("reviewed"),
      save = $("saveDraft");
    const validate = () => {
      save.disabled = !confirm.checked || !body.value.trim();
    };
    body.oninput = () => {
      noteBuffers.set(key, body.value);
      confirm.checked = false;
      validate();
    };
    confirm.onchange = validate;
    save.onclick = () => {
      if (
        !canDraft() ||
        key !== selectedKey() + aidMode ||
        !confirm.checked ||
        !body.value.trim() ||
        reviewedNotes.some((x) => x.key === key)
      )
        return;
      const ev = evidence[item(chosen, indication).ref];
      reviewedNotes.unshift({
        key,
        subject:
          subject() +
          " — " +
          (aidMode === "note" ? "Clinical note" : "Patient explanation") +
          " — Reviewed AI draft — "+draftOrigins.get(key)+" (simulated)",
        text:
          body.value.trim() +
          " — Source: " +
          ev.table +
          ", " +
          ev.row +
          " — " +
          ev.version,
      });
      noteBuffers.delete(key);
      draftOrigins.delete(key);
      renderAid();
      $("announce").textContent = "Reviewed draft saved to demo history.";
      $("aidTitle").focus({ preventScroll: true });
    };
  }
}
function actAid(action) {
  if (atDesk || !canFollow()) return;
  const tabs = {
    history: "History",
    follow: "Followups",
    coverage: "Genes",
    all: "Medications",
  };
  if (Object.hasOwn(tabs, action)) return leaveAid(() => go(tabs[action]));
  if (action === "entry" && target) {
    const t = target;
    return leaveAid(() => showEntry(t));
  }
  if (["test", "verification", "review"].includes(action)) {
    const i =
      action === "test"
        ? 2
        : action === "verification"
          ? 3
          : groups().pending[0];
    if (i != null) leaveAid(() => openMed(i));
    return;
  }
  if (action.startsWith("revisit"))
    return leaveAid(() => openMed(Number(action.slice(7))));
  if (action.startsWith("task"))
    return requestAid("prepare", tasks[Number(action.slice(4))]);
  requestAid(action);
}
const entryTab=Object.keys(sections).find(k=>'#'+k.toLowerCase()===location.hash)
if(entryTab)active=entryTab
if(['#visit','#patient-form','#statin','#invite','#invite-es'].includes(location.hash))active='Followups'
if(['#statin','#invite','#invite-es'].includes(location.hash))tasks.push({i:1,due:today,goal:'Review muscle symptoms since the last visit.',owner:'You',baseline:4,baselineDay:datePlus(-30)})
const entryPage=location.hash.slice(1)
if(entryPage==='analysis'){role='Admin';adminPage='cohorts'}
if(entryPage==='admin'||adminLinks.some(([key])=>key===entryPage)){
 role='Admin'
 adminPage=entryPage==='admin'?'dashboard':entryPage
}
draw();
if(canFollow())restoreChatLayout();

if(location.hash==='#visit')showEntry(tasks[0])
if(location.hash==='#patient-form')patientCheck(tasks[0],false)
if(['#invite','#invite-es'].includes(location.hash))patientCheck(tasks.at(-1),true,location.hash==='#invite-es'?'es':'en')
if(location.hash==='#statin')showEntry(tasks.at(-1))
