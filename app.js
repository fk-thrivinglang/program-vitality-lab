const STATE = {
  archetypes: [],
  events: [],
  lenses: [],
  levers: [],
  activeLensId: 'access',
  selectedArchetype: null,
  semester: 1,
  maxSemesters: 10,
  budget: 0,
  capacity: 0,
  stats: { enrollment: 50, faculty: 50, relevance: 50, belonging: 50 },
  history: [],
  pendingDelayed: [],
  currentEvent: null,
  selectedLevers: new Set(),
  leverCounts: { multiple_entry_points: 0, social_media_publishing: 0 },
  log: [],
  lastTurnSummary: null
};

const clamp = (v) => Math.max(0, Math.min(100, Math.round(v)));

async function init() {
  try {
    const [archRes, evRes, lensRes, leverRes] = await Promise.all([
      fetch('./data/archetypes.json'),
      fetch('./data/events.json'),
      fetch('./data/lenses.json'),
      fetch('./data/levers.json')
    ]);
    STATE.archetypes = await archRes.json();
    STATE.events = await evRes.json();
    STATE.lenses = await lensRes.json();
    STATE.levers = await leverRes.json();
    STATE.activeLensId = STATE.lenses[0]?.id || 'access';
    renderSetup();
  } catch (err) {
    document.getElementById('app').innerHTML = `
      <div class="bg-red-50 border border-red-200 text-red-800 p-6 rounded-xl">
        <h2 class="font-bold text-lg mb-2">Could not load JSON data</h2>
        <p class="text-sm">Make sure <code>data/archetypes.json</code>, <code>data/events.json</code>, <code>data/lenses.json</code>, and <code>data/levers.json</code> are inside your <code>data/</code> folder and run this via GitHub Pages or a local server.</p>
      </div>`;
  }
}

function renderSetup() {
  document.getElementById('turn-badge').classList.add('hidden');
  const cards = STATE.archetypes.map(a => `
    <button onclick="startGame('${a.id}')" class="text-left bg-white border border-slate-200 hover:border-indigo-400 hover:shadow-md transition p-5 rounded-xl flex flex-col gap-3">
      <div>
        <h3 class="font-bold text-slate-900">${a.name}</h3>
        <p class="text-sm text-slate-600 mt-1">${a.tagline}</p>
      </div>
      <div class="grid grid-cols-2 gap-2 text-xs text-slate-700 bg-slate-50 p-3 rounded-lg">
        <div>Budget: <strong>$${a.budget.toLocaleString()}</strong></div>
        <div>Capacity: <strong>${a.capacity} pts</strong></div>
        <div>Enrollment: <strong>${a.stats.enrollment}</strong></div>
        <div>Faculty: <strong>${a.stats.faculty}</strong></div>
        <div>Relevance: <strong>${a.stats.relevance}</strong></div>
        <div>Belonging: <strong>${a.stats.belonging}</strong></div>
      </div>
      <span class="text-xs font-semibold text-indigo-600">Select archetype →</span>
    </button>
  `).join('');

  const colClass = STATE.archetypes.length === 4 ? 'md:grid-cols-2' : 'md:grid-cols-3';

  document.getElementById('app').innerHTML = `
    <div class="max-w-3xl mx-auto text-center mb-8">
      <h2 class="text-2xl font-bold text-slate-900">Choose Your Starting Program</h2>
      <p class="text-slate-600 mt-2">Steer your program across 5 years (10 semesters) using the <strong>Access</strong> and <strong>Proficiency</strong> lenses to weigh curricular levers and their consequences.</p>
    </div>
    <div class="grid ${colClass} gap-5">${cards}</div>
  `;
}

function startGame(archId) {
  const arch = STATE.archetypes.find(a => a.id === archId);
  STATE.selectedArchetype = arch;
  STATE.semester = 1;
  STATE.budget = arch.budget;
  STATE.capacity = arch.capacity;
  STATE.stats = { ...arch.stats };
  STATE.history = [{ sem: 0, ...arch.stats }];
  STATE.pendingDelayed = [];
  STATE.selectedLevers.clear();
  STATE.leverCounts = {};
  STATE.levers.forEach(l => { STATE.leverCounts[l.id] = 0; });
  STATE.log = [];
  STATE.lastTurnSummary = null;
  drawEvent();
  renderTurn();
}

function drawEvent() {
  const idx = Math.floor(Math.random() * STATE.events.length);
  STATE.currentEvent = STATE.events[idx];
}

function setActiveLens(lensId) {
  STATE.activeLensId = lensId;
  renderTurn();
}

function toggleLever(id) {
  const item = STATE.levers.find(l => l.id === id);
  if (STATE.selectedLevers.has(id)) {
    STATE.selectedLevers.delete(id);
  } else {
    const usedCost = [...STATE.selectedLevers].reduce((s, k) => s + STATE.levers.find(l => l.id === k).cost, 0);
    const usedEnergy = [...STATE.selectedLevers].reduce((s, k) => s + STATE.levers.find(l => l.id === k).energy, 0);
    if (usedCost + item.cost <= STATE.budget && usedEnergy + item.energy <= STATE.capacity) {
      STATE.selectedLevers.add(id);
    }
  }
  renderTurn();
}

function applyEffects(effects) {
  if (!effects) return;
  ['enrollment', 'faculty', 'relevance', 'belonging'].forEach(k => {
    if (effects[k]) STATE.stats[k] = clamp(STATE.stats[k] + effects[k]);
  });
  if (effects.budget) STATE.budget = Math.max(0, STATE.budget + effects.budget);
  if (effects.capacity) STATE.capacity = Math.max(20, STATE.capacity + effects.capacity);
}

function advanceSemester() {
  const notes = [];
  const summary = { sem: STATE.semester, event: null, immediate: [], delayedDue: [], tension: null };

  if (STATE.currentEvent) {
    applyEffects(STATE.currentEvent.effects);
    notes.push(`Event: ${STATE.currentEvent.title}`);
    summary.event = STATE.currentEvent.title;
  }

  let spentBudget = 0;
  STATE.selectedLevers.forEach(id => {
    const lever = STATE.levers.find(l => l.id === id);
    spentBudget += lever.cost;
    STATE.leverCounts[id] = (STATE.leverCounts[id] || 0) + 1;
    applyEffects(lever.immediate);
    if (lever.delayed) {
      STATE.pendingDelayed.push({
        dueSemester: STATE.semester + lever.delayed.turns,
        name: lever.name,
        effects: lever.delayed.effects
      });
    }
    notes.push(`Pulled lever: ${lever.name}`);
    summary.immediate.push({
      name: lever.name,
      note: lever.consequenceNote,
      due: lever.delayed ? STATE.semester + lever.delayed.turns : null
    });
  });
  STATE.budget = Math.max(0, STATE.budget - spentBudget);

  const due = STATE.pendingDelayed.filter(d => d.dueSemester === STATE.semester);
  STATE.pendingDelayed = STATE.pendingDelayed.filter(d => d.dueSemester > STATE.semester);
  due.forEach(d => {
    applyEffects(d.effects);
    notes.push(`Delayed payoff: ${d.name}`);
    summary.delayedDue.push(d.name);
  });

  // Proof-of-concept lens tension check
  const mktCount = STATE.leverCounts.social_media_publishing || 0;
  const entryCount = STATE.leverCounts.multiple_entry_points || 0;
  if (mktCount >= 2 && entryCount === 0) {
    summary.tension = 'Lens Tension: Visibility (social media) is outpacing pathway access. Without multiple entry points, outreach brings awareness without removing structural barriers.';
    notes.push(summary.tension);
  } else if (STATE.stats.enrollment > 70 && STATE.stats.belonging < 45) {
    STATE.stats.enrollment = clamp(STATE.stats.enrollment - 4);
    summary.tension = 'High enrollment without belonging led to student attrition (-4 Enrollment).';
    notes.push(summary.tension);
  }

  STATE.history.push({ sem: STATE.semester, ...STATE.stats });
  STATE.log.unshift({ sem: STATE.semester, notes });
  STATE.lastTurnSummary = summary;
  STATE.selectedLevers.clear();

  STATE.budget += Math.round(STATE.selectedArchetype.budget * 0.25);
  STATE.capacity = STATE.selectedArchetype.capacity;

  if (STATE.semester >= STATE.maxSemesters) {
    renderReport();
  } else {
    STATE.semester += 1;
    drawEvent();
    renderTurn();
  }
}

function renderTurn() {
  const badge = document.getElementById('turn-badge');
  badge.classList.remove('hidden');
  badge.textContent = `Year ${Math.ceil(STATE.semester / 2)} · Semester ${STATE.semester} of ${STATE.maxSemesters}`;

  const activeLens = STATE.lenses.find(l => l.id === STATE.activeLensId) || STATE.lenses[0];
  const usedCost = [...STATE.selectedLevers].reduce((s, k) => s + STATE.levers.find(l => l.id === k).cost, 0);
  const usedEnergy = [...STATE.selectedLevers].reduce((s, k) => s + STATE.levers.find(l => l.id === k).energy, 0);
  const remCost = STATE.budget - usedCost;
  const remEnergy = STATE.capacity - usedEnergy;

  const statPill = (label, val, color) => `
    <div class="bg-white border border-slate-200 rounded-xl p-4">
      <div class="flex justify-between items-center text-xs text-slate-500 mb-1">
        <span>${label}</span><strong class="text-slate-900 text-sm">${val}</strong>
      </div>
      <div class="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
        <div class="h-full ${color}" style="width:${val}%"></div>
      </div>
    </div>`;

  const lensTabs = STATE.lenses.map(l => {
    const isActive = l.id === activeLens.id;
    return `
      <button onclick="setActiveLens('${l.id}')"
        class="px-3.5 py-1.5 rounded-lg text-xs font-semibold transition border ${isActive ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white text-slate-700 border-slate-200 hover:border-indigo-300'}">
        ${l.name}
      </button>`;
  }).join('');

  const lastSummaryHtml = STATE.lastTurnSummary ? `
    <div class="bg-indigo-50/70 border border-indigo-200 rounded-xl p-4 mb-6">
      <div class="text-xs font-bold uppercase tracking-wide text-indigo-800 mb-1">Last Semester Consequences (Sem ${STATE.lastTurnSummary.sem})</div>
      <ul class="space-y-1.5 text-xs text-slate-800">
        ${STATE.lastTurnSummary.immediate.map(i => `<li><strong>${i.name}:</strong> ${i.note}${i.due ? ` <span class="text-indigo-700">(Delayed payoff due Sem ${i.due})</span>` : ''}</li>`).join('')}
        ${STATE.lastTurnSummary.delayedDue.map(d => `<li class="text-emerald-800"><strong>Delayed payoff triggered:</strong> ${d}</li>`).join('')}
        ${STATE.lastTurnSummary.tension ? `<li class="text-amber-900"><strong>⚠ ${STATE.lastTurnSummary.tension}</strong></li>` : ''}
      </ul>
    </div>` : '';

  const leverCards = STATE.levers.map(l => {
    const active = STATE.selectedLevers.has(l.id);
    const canAfford = active || (l.cost <= remCost && l.energy <= remEnergy);
    const alignmentText = l.lensAlignment?.[activeLens.id] || '';
    return `
      <button onclick="toggleLever('${l.id}')" ${!canAfford ? 'disabled' : ''}
        class="text-left p-5 rounded-xl border transition flex flex-col justify-between ${active ? 'bg-indigo-50 border-indigo-500 ring-1 ring-indigo-500' : canAfford ? 'bg-white border-slate-200 hover:border-indigo-300' : 'bg-slate-100 border-slate-200 opacity-50 cursor-not-allowed'}">
        <div>
          <div class="flex justify-between items-start gap-2">
            <h4 class="font-semibold text-sm text-slate-900">${l.name}</h4>
            <span class="text-[11px] font-medium px-2 py-0.5 rounded bg-slate-100 text-slate-600 shrink-0">${l.category}</span>
          </div>
          <p class="text-xs text-slate-600 mt-1.5">${l.summary}</p>
          <div class="mt-3 p-2.5 rounded-lg bg-white/80 border border-slate-200 text-xs text-slate-700">
            <strong class="text-indigo-700">${activeLens.name}:</strong> ${alignmentText}
          </div>
        </div>
        <div class="flex flex-wrap gap-3 text-xs font-medium mt-3 pt-2 border-t border-slate-100 text-slate-700">
          <span>$${l.cost.toLocaleString()}</span>
          <span>${l.energy} energy</span>
          ${l.delayed ? `<span class="text-indigo-600">+${l.delayed.turns}-sem payoff</span>` : ''}
        </div>
      </button>`;
  }).join('');

  document.getElementById('app').innerHTML = `
    <div class="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
      ${statPill('Enrollment Index', STATE.stats.enrollment, 'bg-blue-500')}
      ${statPill('Faculty Sustainability', STATE.stats.faculty, 'bg-emerald-500')}
      ${statPill('Institutional Relevance', STATE.stats.relevance, 'bg-indigo-500')}
      ${statPill('Student Belonging', STATE.stats.belonging, 'bg-amber-500')}
    </div>

    ${lastSummaryHtml}

    <div class="bg-amber-50 border border-amber-200 rounded-xl p-5 mb-6">
      <div class="text-xs font-bold uppercase tracking-wide text-amber-800">${STATE.currentEvent.category} Event</div>
      <h3 class="text-lg font-bold text-slate-900 mt-0.5">${STATE.currentEvent.title}</h3>
      <p class="text-sm text-slate-700 mt-1">${STATE.currentEvent.description}</p>
      <p class="text-xs italic text-amber-900 mt-2">${STATE.currentEvent.prompt}</p>
    </div>

    <div class="bg-white border border-slate-200 rounded-xl p-4 mb-5">
      <div class="flex flex-wrap items-center justify-between gap-2 mb-2">
        <span class="text-xs font-bold uppercase tracking-wide text-slate-500">View Levers Through Lens</span>
        <div class="flex flex-wrap gap-2">${lensTabs}</div>
      </div>
      <p class="text-xs text-slate-600"><strong>Focus:</strong> ${activeLens.description}</p>
      <p class="text-xs text-indigo-700 mt-1"><strong>Watch for:</strong> ${activeLens.watchFor}</p>
    </div>

    <div class="flex flex-wrap items-center justify-between gap-3 mb-4">
      <h3 class="font-bold text-slate-900">Select Curricular Levers</h3>
      <div class="flex gap-4 text-sm">
        <span>Remaining Budget: <strong>$${remCost.toLocaleString()}</strong></span>
        <span>Remaining Energy: <strong>${remEnergy} pts</strong></span>
      </div>
    </div>

    <div class="grid md:grid-cols-2 gap-4 mb-6">${leverCards}</div>

    <div class="flex justify-end">
      <button onclick="advanceSemester()" class="bg-indigo-600 hover:bg-indigo-700 text-white font-semibold px-6 py-2.5 rounded-xl transition">
        End Semester ${STATE.semester} →
      </button>
    </div>
  `;
}

function renderReport() {
  document.getElementById('turn-badge').textContent = '5-Year Report Complete';
  const avg = Math.round((STATE.stats.enrollment + STATE.stats.faculty + STATE.stats.relevance + STATE.stats.belonging) / 4);
  const logHtml = STATE.log.slice(0, 8).map(l => `
    <li class="text-xs text-slate-700 border-b border-slate-100 pb-2">
      <strong class="text-slate-900">Sem ${l.sem}:</strong> ${l.notes.join(' · ')}
    </li>`).join('');

  document.getElementById('app').innerHTML = `
    <div class="bg-white border border-slate-200 rounded-2xl p-8 max-w-3xl mx-auto">
      <h2 class="text-2xl font-bold text-slate-900">5-Year Program Vitality Report</h2>
      <p class="text-sm text-slate-600 mt-1">${STATE.selectedArchetype.name} · Overall Vitality Score: <strong class="text-indigo-600 text-lg">${avg}/100</strong></p>
      <div class="grid grid-cols-2 sm:grid-cols-4 gap-4 my-6">
        <div class="bg-slate-50 p-4 rounded-xl text-center"><div class="text-xs text-slate-500">Enrollment</div><div class="text-2xl font-bold">${STATE.stats.enrollment}</div></div>
        <div class="bg-slate-50 p-4 rounded-xl text-center"><div class="text-xs text-slate-500">Faculty</div><div class="text-2xl font-bold">${STATE.stats.faculty}</div></div>
        <div class="bg-slate-50 p-4 rounded-xl text-center"><div class="text-xs text-slate-500">Relevance</div><div class="text-2xl font-bold">${STATE.stats.relevance}</div></div>
        <div class="bg-slate-50 p-4 rounded-xl text-center"><div class="text-xs text-slate-500">Belonging</div><div class="text-2xl font-bold">${STATE.stats.belonging}</div></div>
      </div>
      <h3 class="font-semibold text-sm text-slate-900 mb-2">Consequence & Decision Log</h3>
      <ul class="space-y-2 mb-6">${logHtml}</ul>
      <button onclick="renderSetup()" class="bg-indigo-600 hover:bg-indigo-700 text-white font-semibold px-5 py-2 rounded-xl text-sm">Run Another Simulation</button>
    </div>
  `;
}

init();
