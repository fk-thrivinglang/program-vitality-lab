const STATE = {
  archetypes: [],
  events: [],
  initiatives: [],
  selectedArchetype: null,
  semester: 1,
  maxSemesters: 10,
  budget: 0,
  capacity: 0,
  stats: { enrollment: 50, faculty: 50, relevance: 50, belonging: 50 },
  history: [],
  pendingDelayed: [],
  currentEvent: null,
  selectedInitiatives: new Set(),
  log: []
};

const clamp = (v) => Math.max(0, Math.min(100, Math.round(v)));

async function init() {
  try {
    const [archRes, evRes, initRes] = await Promise.all([
      fetch('./data/archetypes.json'),
      fetch('./data/events.json'),
      fetch('./data/initiatives.json')
    ]);
    STATE.archetypes = await archRes.json();
    STATE.events = await evRes.json();
    STATE.initiatives = await initRes.json();
    renderSetup();
  } catch (err) {
    document.getElementById('app').innerHTML = `
      <div class="bg-red-50 border border-red-200 text-red-800 p-6 rounded-xl">
        <h2 class="font-bold text-lg mb-2">Could not load JSON data</h2>
        <p class="text-sm">Make sure the <code>data/</code> folder is alongside <code>index.html</code> and run this via GitHub Pages or a local server (e.g. VS Code Live Server).</p>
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

  document.getElementById('app').innerHTML = `
    <div class="max-w-3xl mx-auto text-center mb-8">
      <h2 class="text-2xl font-bold text-slate-900">Choose Your Starting Program</h2>
      <p class="text-slate-600 mt-2">Steer your program across 5 years (10 semesters). Balance enrollment with faculty sustainability, institutional relevance, and student belonging.</p>
    </div>
    <div class="grid md:grid-cols-3 gap-5">${cards}</div>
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
  STATE.log = [];
  drawEvent();
  renderTurn();
}

function drawEvent() {
  const idx = Math.floor(Math.random() * STATE.events.length);
  STATE.currentEvent = STATE.events[idx];
}

function toggleInitiative(id) {
  const item = STATE.initiatives.find(i => i.id === id);
  if (STATE.selectedInitiatives.has(id)) {
    STATE.selectedInitiatives.delete(id);
  } else {
    const usedCost = [...STATE.selectedInitiatives].reduce((s, k) => s + STATE.initiatives.find(i => i.id === k).cost, 0);
    const usedEnergy = [...STATE.selectedInitiatives].reduce((s, k) => s + STATE.initiatives.find(i => i.id === k).energy, 0);
    if (usedCost + item.cost <= STATE.budget && usedEnergy + item.energy <= STATE.capacity) {
      STATE.selectedInitiatives.add(id);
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

  if (STATE.currentEvent) {
    applyEffects(STATE.currentEvent.effects);
    notes.push(`Event: ${STATE.currentEvent.title}`);
  }

  let spentBudget = 0;
  let spentEnergy = 0;
  STATE.selectedInitiatives.forEach(id => {
    const init = STATE.initiatives.find(i => i.id === id);
    spentBudget += init.cost;
    spentEnergy += init.energy;
    applyEffects(init.immediate);
    if (init.delayed) {
      STATE.pendingDelayed.push({
        dueSemester: STATE.semester + init.delayed.turns,
        title: init.title,
        effects: init.delayed.effects
      });
    }
    notes.push(`Launched: ${init.title}`);
  });
  STATE.budget = Math.max(0, STATE.budget - spentBudget);

  const due = STATE.pendingDelayed.filter(d => d.dueSemester === STATE.semester);
  STATE.pendingDelayed = STATE.pendingDelayed.filter(d => d.dueSemester > STATE.semester);
  due.forEach(d => {
    applyEffects(d.effects);
    notes.push(`Delayed payoff: ${d.title}`);
  });

  if (STATE.stats.enrollment > 70 && STATE.stats.belonging < 45) {
    STATE.stats.enrollment = clamp(STATE.stats.enrollment - 4);
    notes.push('Dynamic: High enrollment without belonging led to student attrition (-4 Enrollment).');
  }

  STATE.history.push({ sem: STATE.semester, ...STATE.stats });
  STATE.log.unshift({ sem: STATE.semester, notes });
  STATE.selectedInitiatives.clear();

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

  const usedCost = [...STATE.selectedInitiatives].reduce((s, k) => s + STATE.initiatives.find(i => i.id === k).cost, 0);
  const usedEnergy = [...STATE.selectedInitiatives].reduce((s, k) => s + STATE.initiatives.find(i => i.id === k).energy, 0);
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

  const initCards = STATE.initiatives.map(i => {
    const active = STATE.selectedInitiatives.has(i.id);
    const canAfford = active || (i.cost <= remCost && i.energy <= remEnergy);
    return `
      <button onclick="toggleInitiative('${i.id}')" ${!canAfford ? 'disabled' : ''}
        class="text-left p-4 rounded-xl border transition ${active ? 'bg-indigo-50 border-indigo-500 ring-1 ring-indigo-500' : canAfford ? 'bg-white border-slate-200 hover:border-indigo-300' : 'bg-slate-100 border-slate-200 opacity-50 cursor-not-allowed'}">
        <div class="flex justify-between items-start gap-2">
          <h4 class="font-semibold text-sm text-slate-900">${i.title}</h4>
          <span class="text-[11px] font-medium px-2 py-0.5 rounded bg-slate-100 text-slate-600">${i.tag}</span>
        </div>
        <p class="text-xs text-slate-600 mt-1.5">${i.summary}</p>
        <div class="flex gap-3 text-xs font-medium mt-3 text-slate-700">
          <span>$${i.cost.toLocaleString()}</span>
          <span>${i.energy} energy</span>
          ${i.delayed ? `<span class="text-indigo-600">+${i.delayed.turns}-sem payoff</span>` : ''}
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

    <div class="bg-amber-50 border border-amber-200 rounded-xl p-5 mb-6">
      <div class="text-xs font-bold uppercase tracking-wide text-amber-800">${STATE.currentEvent.category} Event</div>
      <h3 class="text-lg font-bold text-slate-900 mt-0.5">${STATE.currentEvent.title}</h3>
      <p class="text-sm text-slate-700 mt-1">${STATE.currentEvent.description}</p>
      <p class="text-xs italic text-amber-900 mt-2">${STATE.currentEvent.prompt}</p>
    </div>

    <div class="flex flex-wrap items-center justify-between gap-3 mb-4">
      <h3 class="font-bold text-slate-900">Select Strategic Initiatives</h3>
      <div class="flex gap-4 text-sm">
        <span>Remaining Budget: <strong>$${remCost.toLocaleString()}</strong></span>
        <span>Remaining Energy: <strong>${remEnergy} pts</strong></span>
      </div>
    </div>

    <div class="grid md:grid-cols-2 gap-4 mb-6">${initCards}</div>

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
  const logHtml = STATE.log.slice(0, 6).map(l => `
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
      <h3 class="font-semibold text-sm text-slate-900 mb-2">Recent Semester Log</h3>
      <ul class="space-y-2 mb-6">${logHtml}</ul>
      <button onclick="renderSetup()" class="bg-indigo-600 hover:bg-indigo-700 text-white font-semibold px-5 py-2 rounded-xl text-sm">Run Another Simulation</button>
    </div>
  `;
}

init();
