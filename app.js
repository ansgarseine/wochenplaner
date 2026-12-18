const STORAGE_KEY = 'kuechenplaner-v1';
const EQUIPMENT = [
  'Cosori Dual TwinFry (Airfryer)',
  'Herd & Pfanne',
  'Backofen',
  'Thermomix / Küchenmaschine',
  'Mikrowelle',
  'Grill'
];
const DEPARTMENTS = [
  'Obst & Gemüse',
  'Kühlregal & Milchprodukte',
  'Fleisch & Fisch',
  'Vorrat & Trockensortiment',
  'Gewürze/Sonstiges'
];
const PRESETS = {
  airfryer: { label: 'Schnelle & leckere Airfryer-Woche', equipment: ['Cosori Dual TwinFry (Airfryer)'], preferences: ['Schnelle Gerichte', 'Abwechslungsreich'] },
  family: { label: 'Alltag & Familienküche', preferences: ['Kinderfreundlich'] },
  quick: { label: 'Feierabend unter 25 Min.', preferences: ['Maximal 25 Minuten Zubereitungszeit'] },
  budget: { label: 'Günstig & Satt', budget: 50, preferences: ['Preiswert und sättigend'] }
};

function readSavedState() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    return {
      settings: {
        people: 2, days: 5, budget: 80, store: 'Discounter (Aldi/Lidl)', equipment: ['Herd & Pfanne'],
        preferences: [], customPreferences: '', pantry: '', preset: '', ...saved.settings
      },
      plan: Array.isArray(saved.plan) ? saved.plan : [],
      shoppingList: Array.isArray(saved.shoppingList) ? saved.shoppingList : [],
      pantryItems: Array.isArray(saved.pantryItems) ? saved.pantryItems : [],
      dislikedRecipes: Array.isArray(saved.dislikedRecipes) ? saved.dislikedRecipes : [],
      favorites: Array.isArray(saved.favorites) ? saved.favorites : [],
      checkedItems: Array.isArray(saved.checkedItems) ? saved.checkedItems : [],
      weekConsumed: Boolean(saved.weekConsumed),
      weekPantrySnapshot: Array.isArray(saved.weekPantrySnapshot) ? saved.weekPantrySnapshot : [],
      activeTab: 'plan'
    };
  } catch (error) {
    console.error('Gespeicherte Einstellungen konnten nicht gelesen werden.', error);
    return { settings: { people: 2, days: 5, budget: 80, store: 'Discounter (Aldi/Lidl)', equipment: ['Herd & Pfanne'], preferences: [], customPreferences: '', pantry: '', preset: '' }, plan: [], shoppingList: [], pantryItems: [], dislikedRecipes: [], favorites: [], checkedItems: [], weekConsumed: false, weekPantrySnapshot: [], activeTab: 'plan' };
  }
}

const state = readSavedState();
state.settings.equipment = [...new Set((Array.isArray(state.settings.equipment) ? state.settings.equipment : []).filter(item => EQUIPMENT.includes(item)))];
if (!state.settings.equipment.length) state.settings.equipment = ['Herd & Pfanne'];
function readStorageValue(key) {
  try {
    return localStorage.getItem(key) || '';
  } catch (error) {
    console.warn(`Der lokale Speicher konnte für "${key}" nicht gelesen werden.`, error);
    return '';
  }
}

let apiKey = readStorageValue('kuechenplaner-groq-key');
let githubToken = readStorageValue('kuechenplaner-github-token') || readStorageValue('kuechenplaner-gist-token');
let toastTimer;
let liveRecipeUrl = '';
let bringDeeplink = '';
const $ = selector => {
  const element = document.querySelector(selector);
  if (!element) throw new Error(`Benötigtes Seitenelement fehlt: ${selector}`);
  return element;
};
const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const money = value => new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format(Number(value) || 0);

// ---------- Zutaten-Normalisierung für die Einkaufsliste ----------
const transliterate = text => String(text ?? '')
  .toLocaleLowerCase('de-DE')
  .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '');

// Beschreibende Wörter, die nichts am Einkaufsartikel ändern (rote Paprika = Paprika, Rosmarin frisch = Rosmarin).
const INGREDIENT_QUALIFIER = /^(?:rot|gelb|gruen|orange|schwarz|weiss|frisch|getrocknet|gehackt|gemahlen|gerieben|geraspelt|geschaelt|gewuerfelt|geschnitten|tiefgekuehlt|tk|klein|gross|mittelgross|reif|jung|neu|bio|kernlos|ganz)(?:e|er|en|em|es)?$/;
const INGREDIENT_FILLER = new Set(['und', 'mit', 'ca', 'etwa', 'nach', 'geschmack', 'bedarf', 'zum', 'zur', 'stueck', 'stuecke']);
const INGREDIENT_IRREGULAR = { eier: 'ei', aepfel: 'apfel', nuesse: 'nuss', zucchinis: 'zucchini', kiwis: 'kiwi', gnocchis: 'gnocchi' };
const INGREDIENT_SYNONYMS = { moehr: 'karott', knoblauchzeh: 'knoblauch', fruehlingszwiebel: 'lauchzwiebel' };

function isQualifierWord(word) {
  const normalized = transliterate(word);
  return INGREDIENT_QUALIFIER.test(normalized) || INGREDIENT_FILLER.has(normalized);

function showStartupError(error) {
  console.error('Die Startseite konnte nicht vollständig initialisiert werden.', error);
  const panel = document.getElementById('startup-error');
  if (panel) {
    panel.textContent = `Die Startseite konnte nicht vollständig geladen werden. ${error?.message || String(error)}`;
    panel.hidden = false;
  }
}
}

// Einfache Wortstamm-Bildung, damit Einzahl und Mehrzahl gleich werden (Zwiebel/Zwiebeln, Tomate/Tomaten, Möhre/Möhren).
function stemGermanWord(word) {
  if (INGREDIENT_IRREGULAR[word]) return INGREDIENT_IRREGULAR[word];
  let stem = word;
  if (word.length >= 6 && /(?:ons|as|os|ns)$/.test(word)) stem = word.slice(0, -1);
  else if (word.length >= 5 && word.endsWith('en')) stem = word.slice(0, -2);
  else if (word.length >= 5 && /[lr]n$/.test(word)) stem = word.slice(0, -1);
  else if (word.length >= 4 && word.endsWith('e')) stem = word.slice(0, -1);
  if (stem.length < 3) stem = word;
  return INGREDIENT_SYNONYMS[stem] || stem;
}

function normalizeIngredientName(name) {
  const text = transliterate(String(name ?? '').replace(/\([^)]*\)/g, ' '))
    .replace(/(?<=\p{L})-(?=\p{L})/gu, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) return '';
  const words = text.split(' ');
  const core = words.filter(word => !INGREDIENT_QUALIFIER.test(word) && !INGREDIENT_FILLER.has(word));
  return (core.length ? core : words).map(stemGermanWord).join(' ');
}

// Anzeigename ohne Zusätze wie Farbe oder Klammern (z. B. „rote Paprika (groß)“ -> „Paprika“).
function getCoreIngredientName(name) {
  const words = String(name ?? '').replace(/\([^)]*\)/g, ' ').split(/\s+/).filter(Boolean);
  const core = words.filter(word => !isQualifierWord(word));
  return (core.length ? core : words).join(' ');
}

const UNIT_TABLE = (() => {
  const table = {};
  const add = (names, info) => names.forEach(name => { table[name] = info; });
  add(['g', 'gr', 'gramm', 'gram'], ['mass', 1, 'g']);
  add(['mg'], ['mass', 0.001, 'g']);
  add(['kg', 'kilo', 'kilogramm'], ['mass', 1000, 'g']);
  add(['ml', 'milliliter'], ['volume', 1, 'ml']);
  add(['cl'], ['volume', 10, 'ml']);
  add(['dl'], ['volume', 100, 'ml']);
  add(['l', 'liter'], ['volume', 1000, 'ml']);
  add(['', 'stueck', 'stuck', 'stücke', 'stuecke', 'stück', 'st', 'stk', 'ei', 'eier'], ['count', 1, 'Stück']);
  add(['packung', 'packungen', 'pack', 'pk'], ['packung', 1, 'Packung']);
  add(['paeckchen', 'päckchen', 'pck', 'pckg'], ['paeckchen', 1, 'Päckchen']);
  add(['dose', 'dosen'], ['dose', 1, 'Dose']);
  add(['el', 'essloeffel', 'esslöffel'], ['el', 1, 'EL']);
  add(['tl', 'teeloeffel', 'teelöffel'], ['tl', 1, 'TL']);
  add(['bund', 'bunde', 'buende', 'bünde'], ['bund', 1, 'Bund']);
  add(['stange', 'stangen'], ['stange', 1, 'Stange']);
  add(['zehe', 'zehen'], ['zehe', 1, 'Zehe']);
  add(['scheibe', 'scheiben'], ['scheibe', 1, 'Scheibe']);
  add(['prise', 'prisen'], ['prise', 1, 'Prise']);
  add(['zweig', 'zweige'], ['zweig', 1, 'Zweig']);
  add(['blatt', 'blaetter', 'blätter'], ['blatt', 1, 'Blatt']);
  add(['kopf', 'koepfe', 'köpfe'], ['kopf', 1, 'Kopf']);
  add(['becher'], ['becher', 1, 'Becher']);
  add(['glas', 'glaeser', 'gläser'], ['glas', 1, 'Glas']);
  add(['flasche', 'flaschen'], ['flasche', 1, 'Flasche']);
  add(['tuete', 'tüte', 'tueten', 'tüten'], ['tuete', 1, 'Tüte']);
  add(['wuerfel', 'würfel'], ['wuerfel', 1, 'Würfel']);
  add(['handvoll'], ['handvoll', 1, 'Handvoll']);
  return table;
})();
const UNIT_PLURALS = { Stange: 'Stangen', Zehe: 'Zehen', Packung: 'Packungen', Dose: 'Dosen', Scheibe: 'Scheiben', Prise: 'Prisen', Zweig: 'Zweige', Blatt: 'Blätter', Kopf: 'Köpfe', Glas: 'Gläser', Flasche: 'Flaschen', Tüte: 'Tüten' };

function getUnitInfo(unit) {
  const normalized = String(unit || '').trim().toLocaleLowerCase('de-DE').replace(/\./g, '');
  return UNIT_TABLE[normalized] || UNIT_TABLE[transliterate(normalized)] || [normalized, 1, normalized, true];
}

function parseQuantity(amount, unit = '') {
  const match = String(amount ?? '').trim().match(/^(\d+\s*\/\s*\d+|\d+(?:[.,]\d+)?)\s*(.*)$/);
  if (!match) return null;
  const value = match[1].includes('/')
    ? Number(match[1].split('/')[0]) / Number(match[1].split('/')[1])
    : Number(match[1].replace(',', '.'));
  if (!Number.isFinite(value)) return null;
  const parsedUnit = match[2].trim() || String(unit || '').trim();
  const [dimension, factor, displayUnit, unknown] = getUnitInfo(parsedUnit);
  return { value, dimension, factor, baseUnit: displayUnit, unit: unknown ? parsedUnit : displayUnit };
}

// Gibt eine Gesamtmenge sauber aus: 1700 g -> 1,7 kg, 1500 ml -> 1,5 l, 3 Zehe -> 3 Zehen.
function formatBaseAmount(base, dimension, unit) {
  const number = (value, digits) => new Intl.NumberFormat('de-DE', { maximumFractionDigits: digits }).format(value);
  if (dimension === 'mass' || dimension === 'volume') {
    const small = dimension === 'mass' ? 'g' : 'ml';
    const large = dimension === 'mass' ? 'kg' : 'l';
    return Math.round(base) >= 1000 ? `${number(base / 1000, 2)} ${large}` : `${number(base, base < 10 ? 1 : 0)} ${small}`;
  }
  const rounded = Math.round(base * 100) / 100;
  const label = rounded === 1 ? unit : (UNIT_PLURALS[unit] || unit);
  return [number(rounded, 2), label].filter(Boolean).join(' ');
}

function formatQuantity(value, unit, factor = getUnitInfo(unit)[1]) {
  const display = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 2 }).format(value / factor);
  return [display, unit].filter(Boolean).join(' ');
}

function getItemKey(name, department) {
  return `${normalizeIngredientName(name)}|${department}`;
}

function persist() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify({
    settings: state.settings,
    ...(state.plan.length ? { plan: state.plan } : {}),
    ...(state.shoppingList.length ? { shoppingList: state.shoppingList } : {}),
    ...(state.pantryItems.length ? { pantryItems: state.pantryItems } : {}),
    ...(state.dislikedRecipes.length ? { dislikedRecipes: state.dislikedRecipes } : {}),
    favorites: state.favorites,
    ...(state.checkedItems.length ? { checkedItems: state.checkedItems } : {}),
    ...(state.weekConsumed ? { weekConsumed: state.weekConsumed, weekPantrySnapshot: state.weekPantrySnapshot } : {})
  }));
}

function notify(message) {
  const toast = $('#toast');
  toast.textContent = message;
  toast.classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('visible'), 3200);
}

function showPlanNotice(message) {
  $('#api-hint').hidden = true;
  $('#plan-error').textContent = message;
  $('#plan-error').hidden = false;
  $('#plan-notice').hidden = false;
}

function clearPlanNotice() {
  $('#plan-error').textContent = '';
  $('#plan-error').hidden = true;
  $('#api-hint').hidden = Boolean(apiKey);
  $('#plan-notice').hidden = Boolean(apiKey);
}

function initializeSettings() {
  const { people, days, budget, store, equipment, preferences, customPreferences, preset } = state.settings;
  $('#people').value = Math.max(1, Math.min(8, Number(people) || 2));
  $('#days').value = Number(days) === 7 ? '7' : '5';
  $('#budget').value = Math.max(30, Math.min(200, Number(budget) || 80));
  $('#budget-range').value = $('#budget').value;
  $('#store').value = store;
  $('#preferences').value = customPreferences;
  EQUIPMENT.forEach(item => document.querySelector(`[data-equipment="${CSS.escape(item)}"]`)?.classList.toggle('selected', equipment.includes(item)));
  document.querySelectorAll('[data-preference]').forEach(button => button.classList.toggle('selected', preferences.includes(button.dataset.preference)));
  document.querySelectorAll('[data-preset]').forEach(button => button.classList.toggle('selected', button.dataset.preset === preset));
  renderPantryItems();
  renderDislikedRecipes();
  clearPlanNotice();
}

function saveSettingsFromForm() {
  state.settings.people = Math.max(1, Math.min(8, Number($('#people').value) || 2));
  state.settings.days = Number($('#days').value) === 7 ? 7 : 5;
  state.settings.budget = Math.max(30, Math.min(200, Number($('#budget').value) || 80));
  state.settings.store = $('#store').value;
  state.settings.customPreferences = $('#preferences').value.trim();
  state.settings.equipment = [...document.querySelectorAll('.equipment.selected')].map(button => button.dataset.equipment);
  state.settings.preferences = [...document.querySelectorAll('.chip.selected')].map(button => button.dataset.preference);
  persist();
}

function selectTab(tab) {
  document.querySelectorAll('.tab').forEach(button => button.classList.toggle('active', button.dataset.tab === tab));
  document.querySelectorAll('.tab-panel').forEach(panel => { panel.hidden = panel.id !== `panel-${tab}`; });
  if (tab === 'shopping') renderShoppingList();
  if (tab === 'favorites') renderFavorites();
}

function renderPlan() {
  const section = $('#plan-section');
  section.hidden = state.plan.length === 0;
  $('#clear-plan-setup').hidden = state.plan.length === 0;
  if (!state.plan.length) {
    $('#budget-summary').textContent = '';
    $('#meal-list').replaceChildren();
    return;
  }
  const total = state.plan.reduce((sum, meal) => sum + (Number(meal.cost) || 0), 0);
  const budget = Number(state.settings.budget) || 0;
  $('#budget-summary').classList.toggle('over-budget', total > budget);
  $('#budget-summary').textContent = `Geschätzter Einkauf: ${money(total)} von ${money(budget)} Essensbudget${total > budget ? ' · Das Budget wird überschritten – tausche ein Gericht oder plane neu.' : ''}`;
  $('#meal-list').innerHTML = state.plan.map((meal, index) => {
    const favorite = state.favorites.some(item => item.id === meal.id);
    return `<article class="meal-card" data-meal-card="${escapeHTML(meal.id)}" tabindex="0" aria-label="Rezept ansehen: ${escapeHTML(meal.title)}">
      <div class="meal-top"><div><p class="meal-day">${escapeHTML(meal.day || `TAG ${index + 1}`)}</p><h3>${escapeHTML(meal.title)}</h3><p class="meal-desc">${escapeHTML(meal.description || '')}</p></div>
      <button class="heart-button" data-favorite="${escapeHTML(meal.id)}" type="button" aria-label="${favorite ? 'Favorit entfernen' : 'Als Favorit speichern'}">${favorite ? '❤️' : '♡'}</button></div>
      <div class="meal-meta"><span class="meta-pill">⏱ ${escapeHTML(meal.prepMinutes || '?')} Min.</span><span class="meta-pill">🍳 ${escapeHTML(meal.device || 'Küche')}</span><span class="meta-pill cost">${money(meal.cost)}</span></div>
      ${usesAirfryer(meal) && meal.airfryer ? `<div class="airfryer-box">${escapeHTML(formatAirfryer(meal.airfryer))}</div>` : ''}
      <div class="meal-actions"><button class="meal-action" data-recipe="${escapeHTML(meal.id)}" type="button">Rezept ansehen →</button><button class="meal-action swap" data-swap="${escapeHTML(meal.id)}" type="button">Gericht tauschen 🔄</button><button class="meal-action dislike" data-dislike="${escapeHTML(meal.id)}" type="button">👎 Nie wieder</button></div>
    </article>`;
  }).join('');
}

function clearPlan() {
  if (!window.confirm('Möchtest du den aktuellen Wochenplan und die Einkaufsliste wirklich komplett löschen?')) return;
  state.plan = [];
  state.shoppingList = [];
  state.checkedItems = [];
  state.weekConsumed = false;
  state.weekPantrySnapshot = [];
  persist();
  renderPlan();
  renderShoppingList();
  clearPlanNotice();
  notify('Wochenplan und Einkaufsliste wurden gelöscht.');
}

function renderPantryItems() {
  const list = $('#pantry-items');
  if (!state.pantryItems.length) {
    list.innerHTML = '<p class="helper">Noch keine Vorräte eingetragen.</p>';
    return;
  }
  list.innerHTML = state.pantryItems.map(item => `<div class="managed-item"><span>${escapeHTML(new Intl.NumberFormat('de-DE', { maximumFractionDigits: 2 }).format(Number(item.quantity)))} ${escapeHTML(item.unit)} ${escapeHTML(item.name)}</span><button class="text-button" data-remove-pantry="${escapeHTML(item.id)}" type="button" aria-label="${escapeHTML(item.name)} aus dem Vorrat entfernen">Entfernen</button></div>`).join('');
}

function renderDislikedRecipes() {
  const list = $('#disliked-recipes');
  if (!state.dislikedRecipes.length) {
    list.innerHTML = '<p class="helper">Noch keine Gerichte gesperrt.</p>';
    return;
  }
  list.innerHTML = state.dislikedRecipes.map((name, index) => `<div class="managed-item"><span>${escapeHTML(name)}</span><button class="text-button" data-remove-disliked="${index}" type="button">Freigeben</button></div>`).join('');
}

function addPreferenceText(text) {
  const field = $('#preferences');
  const entries = field.value.split(/[,;\n]/).map(entry => entry.trim()).filter(Boolean);
  if (!entries.some(entry => entry.toLocaleLowerCase('de-DE') === text.toLocaleLowerCase('de-DE'))) {
    entries.push(text);
  }
  field.value = entries.join(', ');
}

function removePreferenceText(text) {
  const field = $('#preferences');
  field.value = field.value
    .split(/[,;\n]/)
    .map(entry => entry.trim())
    .filter(entry => entry && entry.toLocaleLowerCase('de-DE') !== text.toLocaleLowerCase('de-DE'))
    .join(', ');
}

function toggleDevice(button) {
  if (button.classList.contains('selected') && document.querySelectorAll('.equipment.selected').length === 1) {
    notify('Mindestens ein Küchengerät muss ausgewählt bleiben.');
    return;
  }
  button.classList.toggle('selected');
  saveSettingsFromForm();
}

function togglePreference(button) {
  const preference = button.dataset.preference;
  const selected = button.classList.toggle('selected');
  if (selected) addPreferenceText(preference);
  else removePreferenceText(preference);
  saveSettingsFromForm();
}

function addPantryItem() {
  const name = $('#pantry-item-name').value.trim();
  const quantity = Number($('#pantry-item-quantity').value);
  const unit = $('#pantry-item-unit').value.trim();
  if (!name || !Number.isFinite(quantity) || quantity <= 0 || !unit) {
    showPlanNotice('Bitte trage Vorrat, eine Menge größer als 0 und eine Einheit ein.');
    return;
  }
  state.pantryItems.push({ id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, name, quantity, unit });
  persist();
  renderPantryItems();
  $('#pantry-item-name').value = '';
  $('#pantry-item-quantity').value = '';
  $('#pantry-item-unit').value = '';
  $('#pantry-item-name').focus();
  if (state.plan.length) renderShoppingList();
}

function readAsDataURL(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') {
        reject(new Error('Das Foto konnte nicht gelesen werden.'));
        return;
      }
      resolve(reader.result);
    };
    reader.onerror = () => reject(reader.error || new Error('Das Foto konnte nicht gelesen werden.'));
    reader.readAsDataURL(blob);
  });
}

async function compressPhoto(file) {
  const image = await createImageBitmap(file);
  try {
    const scale = Math.min(1, 1024 / Math.max(image.width, image.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Die Bildkomprimierung ist in diesem Browser nicht verfügbar.');
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const jpeg = await new Promise((resolve, reject) => {
      canvas.toBlob(blob => blob
        ? resolve(blob)
        : reject(new Error('Das Foto konnte nicht als JPEG komprimiert werden.')), 'image/jpeg', 0.8);
    });
    return await readAsDataURL(jpeg);
  } finally {
    image.close();
  }
}

async function readPantryPhoto(imageData) {
  const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: 'meta-llama/llama-4-scout-17b-16e-instruct',
      temperature: 0.1,
      max_tokens: 2048,
      response_format: { type: 'json_object' },
      messages: [
        {
          role: 'system',
          content: 'Du liest ein Foto als Küchenvorrat aus. Antworte ausschließlich als valides JSON nach diesem Schema: {"type":"receipt","items":[{"name":"Milch","quantity":1,"unit":"Liter","taxCode":"B","lineTotal":1.23}]}. type ist entweder der String receipt oder fridge. Erkenne bei einem Kassenbon ausschließlich Lebensmittelpositionen mit ausgewiesenem Steuercode B (7 %). Ignoriere ausnahmslos alle Positionen mit A (19 %), Non-Food, Zigaretten/Tabak und Pfand. Gib quantity als Zahl und unit separat aus. Bei Bons ist lineTotal der Positionsgesamtpreis in EUR (nicht der Stückpreis); gib nur Bonpositionen mit Code B aus. Bei Kühlschrankfotos liste nur klar erkennbare Lebensmittel mit sinnvoll geschätzter Menge und Einheit; lineTotal und taxCode entfallen. Erfinde keine Waren, Preise oder Steuercodes.'
        },
        {
          role: 'user',
          content: [
            { type: 'text', text: 'Lies diesen Kassenbon oder dieses Kühlschrank-Foto aus und gib nur das geforderte JSON zurück.' },
            { type: 'image_url', image_url: { url: imageData } }
          ]
        }
      ]
    })
  });
  const responseText = await response.text();
  let payload;
  try {
    payload = JSON.parse(responseText);
  } catch (error) {
    if (!response.ok) throw new Error(`Groq-Vision-Anfrage fehlgeschlagen (HTTP ${response.status}): ${responseText || error.message}`);
    throw new Error(`Groq-Vision-Antwort ist kein gültiges JSON: ${error.message}`);
  }
  if (!response.ok) throw new Error(payload.error?.message || `Groq-Vision-Anfrage fehlgeschlagen (HTTP ${response.status}).`);
  const content = payload.choices?.[0]?.message?.content;
  if (typeof content !== 'string' || !content.trim()) {
    throw new Error('Groq-Vision hat keine auswertbare Antwort geliefert.');
  }
  try {
    return JSON.parse(content.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, ''));
  } catch (error) {
    throw new Error(`Groq-Vision-Antwort konnte nicht als JSON ausgewertet werden: ${error.message}`);
  }
}

function parseVisionNumber(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const normalized = String(value ?? '').trim().replace(/[^\d,.-]/g, '');
  if (!normalized) return null;
  const decimal = normalized.includes(',')
    ? normalized.replace(/\./g, '').replace(',', '.')
    : normalized;
  const number = Number(decimal);
  return Number.isFinite(number) ? number : null;
}

async function scanPantryPhotos(event) {
  const input = event.currentTarget;
  const files = [...input.files];
  if (!files.length) return;
  const button = $('#pantry-photo-scan');
  const status = $('#pantry-scan-status');
  const pantryItems = [];
  let receiptFoodTotal = 0;
  let receiptCount = 0;
  button.disabled = true;
  button.textContent = 'Fotos werden analysiert …';
  status.hidden = false;
  status.textContent = `${files.length} Foto(s) werden komprimiert und analysiert …`;
  try {
    for (const [index, file] of files.entries()) {
      if (!file.type.startsWith('image/')) throw new Error(`Datei ${index + 1} ist kein Bild.`);
      status.textContent = `Foto ${index + 1} von ${files.length} wird analysiert …`;
      const result = await readPantryPhoto(await compressPhoto(file));
      const photoType = String(getField(result, ['type', 'kind', 'art']) || '').toLocaleLowerCase('de-DE');
      const isReceipt = ['receipt', 'bon', 'kassenbon'].includes(photoType);
      if (isReceipt) receiptCount += 1;
      const items = getArrayField(result, ['items', 'foods', 'lebensmittel']) || [];
      items.forEach(item => {
        const name = String(getField(item, ['name', 'item', 'produkt', 'lebensmittel']) || '').trim();
        const quantity = parseVisionNumber(getField(item, ['quantity', 'amount', 'menge']));
        const unit = String(getField(item, ['unit', 'einheit']) || '').trim();
        const taxCode = String(getField(item, ['taxCode', 'tax_code', 'vatCode', 'steuercode']) || '').trim().toUpperCase();
        if (isReceipt && taxCode === 'B') {
          const lineTotal = parseVisionNumber(getField(item, ['lineTotal', 'line_total', 'total', 'positionspreis']));
          if (lineTotal !== null && lineTotal >= 0) receiptFoodTotal += lineTotal;
        }
        if (!name || !quantity || quantity <= 0 || !unit) return;
        if (isReceipt && taxCode !== 'B') return;
        if (/\b(pfand|zigaretten|zigarette|tabak|non[- ]?food)\b/i.test(name)) return;
        pantryItems.push({
          id: `${Date.now()}-${index}-${Math.random().toString(36).slice(2, 8)}`,
          name,
          quantity,
          unit
        });
      });
    }
    if (pantryItems.length) {
      state.pantryItems.unshift(...pantryItems);
      persist();
      renderPantryItems();
      if (state.plan.length) renderShoppingList();
    }
    const total = money(receiptFoodTotal);
    status.textContent = receiptCount
      ? `7-%-Lebensmittel laut Bon: ${total}. ${pantryItems.length} Lebensmittel zum Vorrat hinzugefügt.`
      : `${pantryItems.length} Lebensmittel aus Kühlschrank-Foto(s) zum Vorrat hinzugefügt.`;
    notify(receiptCount
      ? `7-%-Lebensmittel laut Bon: ${total}. ${pantryItems.length} Vorräte ergänzt.`
      : `${pantryItems.length} Vorräte aus den Fotos ergänzt.`);
  } catch (error) {
    console.error('Die Vorratsfotos konnten nicht ausgewertet werden.', error);
    status.textContent = `Foto-Scan fehlgeschlagen: ${error.message || String(error)}`;
    notify('Foto-Scan fehlgeschlagen. Details stehen beim Scan-Button.');
  } finally {
    button.disabled = false;
    button.textContent = '🧾 Kassenbon / Kühlschrank-Foto scannen';
    input.value = '';
  }
}

function removePantryItem(id) {
  state.pantryItems = state.pantryItems.filter(item => item.id !== id);
  persist();
  renderPantryItems();
  if (state.plan.length) renderShoppingList();
}

function removeDislikedRecipe(index) {
  state.dislikedRecipes.splice(index, 1);
  persist();
  renderDislikedRecipes();
}

function dislikeRecipe(id) {
  const meal = state.plan.find(item => item.id === id);
  if (!meal) return;
  const normalizedTitle = meal.title.trim().toLocaleLowerCase('de-DE');
  if (!state.dislikedRecipes.some(title => title.trim().toLocaleLowerCase('de-DE') === normalizedTitle)) {
    state.dislikedRecipes.push(meal.title);
  }
  persist();
  renderDislikedRecipes();
  notify(state.weekConsumed
    ? `„${meal.title}“ ist für künftige Planungen gesperrt. Die bereits verbuchte Woche bleibt unverändert.`
    : `„${meal.title}“ wurde dauerhaft gesperrt.`);
  if (state.weekConsumed) return;
  if (window.confirm(`„${meal.title}“ wurde gesperrt. Möchtest du es jetzt durch ein neues Gericht ersetzen?`)) {
    requestPlan({ swapId: meal.id });
  }
}

function recordWeekConsumption() {
  if (state.weekConsumed || !state.plan.length) return;
  const usages = new Map();
  getShoppingData().groups.flatMap(group => group.items).forEach(item => {
    item.stockUsage.forEach(usage => {
      const key = `${usage.name}|${usage.dimension}`;
      usages.set(key, (usages.get(key) || 0) + usage.amountBase);
    });
  });
  state.weekPantrySnapshot = state.pantryItems.map(item => ({ ...item }));
  state.pantryItems.forEach(item => {
    const quantity = parseQuantity(item.quantity, item.unit);
    if (!quantity) return;
    const key = `${normalizeIngredientName(item.name)}|${quantity.dimension}`;
    const used = Math.min(quantity.value * quantity.factor, usages.get(key) || 0);
    if (!used) return;
    item.quantity = Math.max(0, Math.round((quantity.value - used / quantity.factor) * 100) / 100);
    usages.set(key, Math.max(0, (usages.get(key) || 0) - used));
  });
  state.pantryItems = state.pantryItems.filter(item => item.quantity > 0);
  state.weekConsumed = true;
  persist();
  renderPantryItems();
  renderShoppingList();
  notify('Woche verbucht. Dein Vorrat ist für die nächste Woche aktualisiert.');
}

function getShoppingData() {
  const items = new Map();
  state.plan.flatMap(meal => meal.ingredients || []).forEach(ingredient => {
    const name = String(ingredient.name || '').trim();
    if (!name) return;
    const department = DEPARTMENTS.includes(ingredient.department) ? ingredient.department : 'Vorrat & Trockensortiment';
    const key = normalizeIngredientName(name);
    if (!items.has(key)) items.set(key, { name, names: new Set(), department, buckets: new Map(), unknownAmounts: [] });
    const item = items.get(key);
    item.names.add(name);
    const quantity = parseQuantity(ingredient.amount, ingredient.unit);
    // Knoblauch wird mal in Stück, mal in Zehen angegeben: beides als Zehen zusammenzählen.
    if (quantity && key === 'knoblauch' && quantity.dimension === 'count') Object.assign(quantity, { dimension: 'zehe', baseUnit: 'Zehe', unit: 'Zehe' });
    if (!quantity) {
      const label = [ingredient.amount, ingredient.unit].filter(Boolean).join(' ').trim();
      if (label && !item.unknownAmounts.includes(label)) item.unknownAmounts.push(label);
      return;
    }
    const bucket = item.buckets.get(quantity.dimension) || {
      requiredBase: 0,
      unit: quantity.unit,
      factor: quantity.factor,
      baseUnit: quantity.baseUnit
    };
    bucket.requiredBase += quantity.value * quantity.factor;
    item.buckets.set(quantity.dimension, bucket);
  });

  const pantryItems = state.weekConsumed ? state.weekPantrySnapshot : state.pantryItems;
  const stockByNameAndDimension = new Map();
  pantryItems.forEach(stock => {
    const quantity = parseQuantity(stock.quantity, stock.unit);
    if (!quantity) return;
    const key = `${normalizeIngredientName(stock.name)}|${quantity.dimension}`;
    stockByNameAndDimension.set(key, (stockByNameAndDimension.get(key) || 0) + quantity.value * quantity.factor);
  });

  const preparedItems = [...items.values()].map(item => {
    if (item.names.size > 1) {
      // Gleiche Zutat unter verschiedenen Schreibweisen: neutralen Namen anzeigen (Paprika statt „Paprika rot“).
      const cores = [...new Set([...item.names].map(getCoreIngredientName))].filter(Boolean);
      const needsPlural = [...item.buckets.values()].some(bucket => bucket.requiredBase > 1);
      const chosen = cores.sort((a, b) => needsPlural ? b.length - a.length : a.length - b.length)[0] || item.name;
      item.name = chosen.charAt(0).toLocaleUpperCase('de-DE') + chosen.slice(1);
    }
    const requirements = [...item.buckets.entries()].map(([dimension, bucket]) => {
      const stockKey = `${normalizeIngredientName(item.name)}|${dimension}`;
      const availableBase = stockByNameAndDimension.get(stockKey) || 0;
      const usedBase = Math.min(availableBase, bucket.requiredBase);
      stockByNameAndDimension.set(stockKey, availableBase - usedBase);
      return { dimension, ...bucket, availableBase, usedBase, missingBase: bucket.requiredBase - usedBase };
    });
    const amounts = requirements
      .filter(requirement => requirement.missingBase > 0.000001)
      .map(requirement => formatBaseAmount(requirement.missingBase, requirement.dimension, requirement.unit));
    amounts.push(...item.unknownAmounts);
    const fullyInStock = requirements.length > 0 && !item.unknownAmounts.length && requirements.every(requirement => requirement.missingBase <= 0.000001);
    const stockNotes = requirements.filter(requirement => requirement.usedBase > 0).map(requirement => {
      const remaining = requirement.availableBase - requirement.usedBase;
      return remaining > 0.000001
        ? `${formatBaseAmount(requirement.usedBase, requirement.dimension, requirement.unit)} vorrätig · Rest danach: ${formatBaseAmount(remaining, requirement.dimension, requirement.unit)}`
        : `${formatBaseAmount(requirement.usedBase, requirement.dimension, requirement.unit)} vorrätig · wird aufgebraucht`;
    });
    return {
      ...item,
      key: getItemKey(item.name, item.department),
      amounts,
      fullyInStock,
      stockNote: stockNotes.join(' · '),
      stockUsage: requirements.filter(requirement => requirement.usedBase > 0).map(requirement => ({
        name: normalizeIngredientName(item.name),
        dimension: requirement.dimension,
        amountBase: requirement.usedBase
      }))
    };
  });
  return {
    groups: DEPARTMENTS.map(department => ({ department, items: preparedItems.filter(item => item.department === department) })).filter(group => group.items.length),
    pantryUsed: []
  };
}

function getField(source, names) {
  if (!source || typeof source !== 'object' || Array.isArray(source)) return undefined;
  const keys = new Map(Object.keys(source).map(key => [key.toLocaleLowerCase('de-DE'), key]));
  for (const name of names) {
    const key = keys.get(name.toLocaleLowerCase('de-DE'));
    if (key !== undefined && source[key] !== null && source[key] !== '') return source[key];
  }
  return undefined;
}

function getArrayField(source, names) {
  for (const name of names) {
    const value = getField(source, [name]);
    if (Array.isArray(value)) return value;
  }
  return undefined;
}

function normalizeShoppingList(value) {
  let items = value;
  if (!Array.isArray(items) && items && typeof items === 'object') {
    items = getArrayField(items, ['items', 'products', 'groceries', 'einkaufsliste']);
  }
  if (!Array.isArray(items)) return [];
  return items.map(item => {
    if (typeof item === 'string') return { name: item.trim(), amount: '', unit: '', department: '' };
    if (!item || typeof item !== 'object') return null;
    return {
      name: String(getField(item, ['name', 'item', 'ingredient', 'produkt', 'artikel', 'zutat', 'title']) || '').trim(),
      amount: String(getField(item, ['amount', 'quantity', 'menge', 'qty']) ?? ''),
      unit: String(getField(item, ['unit', 'einheit']) ?? ''),
      department: String(getField(item, ['department', 'category', 'abteilung', 'kategorie']) || '')
    };
  }).filter(item => item?.name);
}

function normalizePlanResponse(payload) {
  const dayFieldNames = ['days', 'plan', 'wochenplan', 'meals', 'rezepte', 'gerichte', 'recipes', 'tage'];
  let days = Array.isArray(payload) ? payload : getArrayField(payload, dayFieldNames);
  if (!days && payload && typeof payload === 'object') {
    const nestedPlan = dayFieldNames.map(name => getField(payload, [name])).find(value => value && typeof value === 'object' && !Array.isArray(value));
    days = getArrayField(nestedPlan, dayFieldNames);
  }
  if (!Array.isArray(days)) {
    throw new Error(`Fehlendes Wochenplan-Feld. Erwartet wurde eines von: ${dayFieldNames.join(', ')}.`);
  }
  const shoppingFieldNames = ['shoppingList', 'shopping_list', 'einkaufsliste', 'groceries', 'shopping', 'einkauf'];
  const shoppingList = getArrayField(payload, shoppingFieldNames);
  return { days, shoppingList: normalizeShoppingList(shoppingList) };
}

function renderShoppingList() {
  const { groups } = getShoppingData();
  const list = $('#shopping-list');
  $('#record-week').hidden = state.plan.length === 0;
  $('#record-week').disabled = state.weekConsumed;
  $('#record-week').textContent = state.weekConsumed ? 'Woche bereits verbucht' : 'Woche als eingekauft/verbraucht verbuchen';
  if (!state.plan.length) {
    list.innerHTML = '<div class="empty-state"><span>🥕</span>Deine Liste wartet auf deinen Wochenplan.<br>Erstelle zuerst einen Plan – den Rest erledigen wir.</div>';
    return;
  }
  const ordinary = groups.map(group => `<section class="shopping-group"><h3>${escapeHTML(group.department)}</h3>${group.items.map(item => {
    const checked = item.fullyInStock || state.checkedItems.includes(item.key);
    const remaining = item.stockNote.match(/Rest danach: (.+)$/)?.[1];
    const note = item.fullyInStock
      ? remaining ? `Noch vorrätig (Rest danach: ${remaining})` : 'Noch vorrätig (wird aufgebraucht)'
      : item.stockNote;
    return `<label class="shopping-item ${checked ? 'checked' : ''} ${item.fullyInStock ? 'in-stock' : ''}"><input class="check-touch" type="checkbox" data-shopping-check="${escapeHTML(item.key)}" ${checked ? 'checked' : ''} ${item.fullyInStock ? 'disabled' : ''}><span>${escapeHTML(item.name)}${item.amounts.length ? ` <small>(${escapeHTML(item.amounts.join(' + '))})</small>` : ''}${note ? `<small class="stock-note"> · ${escapeHTML(note)}</small>` : ''}</span></label>`;
  }).join('')}</section>`).join('');
  list.innerHTML = ordinary || '<div class="empty-state">Für deinen Plan sind keine Einkaufszutaten eingetragen.</div>';
}

function getPurchasableGroups(groups = getShoppingData().groups) {
  return groups
    .map(group => ({
      ...group,
      items: group.items.filter(item => !item.fullyInStock && !state.checkedItems.includes(item.key))
    }))
    .filter(group => group.items.length);
}

function renderFavorites() {
  $('#favorite-count').textContent = String(state.favorites.length);
  const list = $('#favorites-list');
  if (!state.favorites.length) {
    list.innerHTML = '<div class="empty-state"><span>💚</span>Hier kommen deine Lieblingsgerichte hin.<br>Tippe auf das Herz bei einem Gericht, um es zu merken.</div>';
    return;
  }
  list.innerHTML = state.favorites.map(meal => `<article class="meal-card" data-meal-card="${escapeHTML(meal.id)}" tabindex="0" aria-label="Rezept ansehen: ${escapeHTML(meal.title)}"><div class="meal-top"><div><p class="meal-day">DEIN LIEBLINGSREZEPT</p><h3>${escapeHTML(meal.title)}</h3><p class="meal-desc">${escapeHTML(meal.description || '')}</p></div><button class="heart-button" data-favorite="${escapeHTML(meal.id)}" type="button" aria-label="Favorit entfernen">❤️</button></div><div class="meal-meta"><span class="meta-pill">⏱ ${escapeHTML(meal.prepMinutes || '?')} Min.</span><span class="meta-pill">🍳 ${escapeHTML(meal.device || 'Küche')}</span><span class="meta-pill cost">${money(meal.cost)}</span></div><div class="meal-actions"><button class="meal-action" data-recipe="${escapeHTML(meal.id)}" type="button">Rezept ansehen →</button><button class="meal-action" data-add-favorite="${escapeHTML(meal.id)}" type="button">In Wochenplan übernehmen +</button></div></article>`).join('');
}

function findMeal(id) {
  return state.plan.find(meal => meal.id === id) || state.favorites.find(meal => meal.id === id);
}

function toggleFavorite(id) {
  const meal = findMeal(id);
  if (!meal) return;
  const existing = state.favorites.findIndex(item => item.id === id);
  if (existing === -1) {
    state.favorites.push(JSON.parse(JSON.stringify(meal)));
    notify('Rezept in deinen Favoriten gespeichert ❤️');
  } else {
    state.favorites.splice(existing, 1);
    notify('Aus deinen Favoriten entfernt.');
  }
  persist();
  renderPlan();
  renderFavorites();
}

function openRecipe(meal) {
  if (!meal) return;
  $('#recipe-title').textContent = meal.title;
  const ingredients = (meal.ingredients || []).map(item => `<li>${escapeHTML([item.amount, item.unit, item.name].filter(Boolean).join(' '))}</li>`).join('');
  const steps = (meal.steps || []).map(step => `<li>${escapeHTML(step)}</li>`).join('');
  const air = usesAirfryer(meal) && state.settings.equipment.includes(COSORI) && meal.airfryer
    ? `<section class="recipe-section"><h3>🍟 Cosori Dual TwinFry</h3><div class="airfryer-box">${escapeHTML(formatAirfryer(meal.airfryer))}</div></section>`
    : '';
  const pantry = meal.pantryUsed?.length ? `<section class="recipe-section"><h3>Schon vorhanden</h3><p>${meal.pantryUsed.map(escapeHTML).join(', ')}</p></section>` : '';
  $('#recipe-body').innerHTML = `<p class="meal-desc">${escapeHTML(meal.description || '')}</p><div class="meal-meta"><span class="meta-pill">⏱ ${escapeHTML(meal.prepMinutes || '?')} Min.</span><span class="meta-pill">${escapeHTML(meal.device || '')}</span><span class="meta-pill cost">${money(meal.cost)}</span></div>${air}<section class="recipe-section"><h3>Zutaten für ${escapeHTML(state.settings.people)} Personen</h3><ul class="ingredient-list">${ingredients || '<li>Keine Zutaten hinterlegt.</li>'}</ul></section><section class="recipe-section"><h3>So geht's</h3><ol class="steps-list">${steps || '<li>Keine Zubereitungsschritte hinterlegt.</li>'}</ol></section>${pantry}<button class="primary-button full-button" data-favorite="${escapeHTML(meal.id)}" type="button">${state.favorites.some(item => item.id === meal.id) ? '❤️ In Favoriten gespeichert' : 'Als Favorit speichern ❤️'}</button>`;
  $('#recipe-dialog').showModal();
}

// ---------- Geräte (auch kombiniert, z. B. „Backofen (2 Bleche) + Cosori 10 L (MegaZone)“) ----------
const COSORI = 'Cosori Dual TwinFry (Airfryer)';
const EQUIPMENT_KEYWORDS = [
  [COSORI, /cosori|airfry|hei(?:ss|ß)luft|twinfry|megazone/i],
  ['Backofen', /backofen|\bofen\b|umluft|blech/i],
  ['Herd & Pfanne', /herd|pfanne|kochfeld|kochplatte|topf|töpfe|toepfe/i],
  ['Thermomix / Küchenmaschine', /thermomix|küchenmaschine|kuechenmaschine/i],
  ['Mikrowelle', /mikrowelle/i],
  ['Grill', /grill/i]
];
const matchEquipment = text => EQUIPMENT_KEYWORDS.filter(([, pattern]) => pattern.test(String(text ?? ''))).map(([name]) => name);

// Macht aus der KI-Angabe die Anzeige („A + B“) und die Liste der tatsächlich genutzten, ausgewählten Geräte.
function resolveMealDevices(requested, selected) {
  const fallback = selected[0] || 'Herd & Pfanne';
  if (selected.length <= 1) return { device: fallback, devices: [fallback] };
  const text = Array.isArray(requested) ? requested.join(' + ') : String(requested ?? '');
  const parts = [];
  const devices = [];
  text.split(/\s*[+;]\s*/).forEach(part => {
    const matched = matchEquipment(part).filter(name => selected.includes(name));
    if (!matched.length) return;
    parts.push(part.replace(/\s+/g, ' ').trim().slice(0, 60));
    matched.forEach(name => { if (!devices.includes(name)) devices.push(name); });
  });
  if (!devices.length) return { device: fallback, devices: [fallback] };
  return { device: parts.join(' + ').slice(0, 110), devices };
}
const mealDevices = meal => (Array.isArray(meal?.devices) && meal.devices.length ? meal.devices : matchEquipment(meal?.device));
const usesAirfryer = meal => mealDevices(meal).includes(COSORI);

function buildDeviceRules(settings) {
  const selected = settings.equipment.length ? settings.equipment : ['Herd & Pfanne'];
  const airfryerFormat = selected.includes(COSORI)
    ? ' Wenn ein Gericht den Cosori Dual TwinFry nutzt, gib zwingend das Feld airfryer an: entweder {"fullChamber":true,"temperatureC":Zahl,"minutes":Zahl,"shake":"Schüttel-/Wendehinweis"} für die 10L-MegaZone ohne Trennwand oder {"zone1":{"temperatureC":Zahl,"minutes":Zahl,"items":"Inhalt"},"zone2":{"temperatureC":Zahl,"minutes":Zahl,"items":"Inhalt"},"syncFinish":true,"shake":"Schüttel-/Wendehinweis"} für beide Körbe im Match-/Sync-Modus.'
    : '';
  if (selected.length === 1) {
    return `Erlaubtes Gerät: ${selected[0]}. Verwende ausschließlich dieses Gerät, nenne es im Feld device und beschreibe in den Schritten nur dessen Zubereitung. Keine Alternativ-Zubereitungen oder Hinweise für andere Geräte.${airfryerFormat}`;
  }
  const description = {
    'Backofen': 'Backofen mit Umluftfunktion und 2 Backblechen (2 Bleche gleichzeitig nutzbar)',
    'Herd & Pfanne': 'Kochfeld / Herdplatten (Töpfe & Pfannen)',
    [COSORI]: 'Cosori Dual TwinFry Heißluftfritteuse (10 Liter Gesamtvolumen, 2 × 5-L-Zonen oder 1 × 10-L-MegaZone ohne Trennwand)'
  };
  const rules = ['KEIN „Alles-in-einem-Gerät“-Zwang: Kombiniere aktiv die verfügbaren Geräte in einem Rezept, sofern sinnvoll.'];
  if (selected.includes(COSORI)) rules.push('Protein in den Airfryer (volle Fläche): Fleisch (z. B. 800–900 g Hähnchen, Pute, Schweinefilet) oder Fisch (z. B. 700 g Fischstäbchen) nicht in nur eine 5-L-Zone quetschen. Nutze immer die volle 10-L-MegaZone (ohne Trennwand) oder beide Körbe parallel im Match-Modus, damit alles einlagig liegt und knusprig wird.');
  if (selected.includes('Backofen')) rules.push(`Große Kartoffel- & Gemüsemengen in den Backofen (2 Bleche): Beilagenmengen ab ca. 1 kg (z. B. 2,1 kg Kartoffeln, 1,4 kg Süßkartoffeln, 1,4 kg Brokkoli) gehören in den Backofen mit Umluft. Verteile sie auf bis zu 2 Backbleche gleichzeitig (z. B. Blech 1 Kartoffeln, Blech 2 Gemüse)${selected.includes(COSORI) ? ', statt sie in den Airfryer zu zwängen' : ''}.`);
  if (selected.includes('Herd & Pfanne')) rules.push('Herd für Saucen, Eintöpfe & Sättigungsbeilagen: Reis, Nudeln, Polenta, Pfannensaucen und Eintöpfe parallel auf den Kochplatten zubereiten.');
  rules.push('Geräte-Übersicht & Schritte: Nenne im Feld device alle genutzten Geräte, verbunden mit „ + “ (z. B. „Backofen (2 Bleche) + Cosori 10 L (MegaZone)“), und beschreibe die Arbeitsschritte so, dass alle Komponenten gleichzeitig fertig werden.');
  return `KÜCHENGERÄTE- & KAPAZITÄTSLOGIK: Plane alle Rezepte so, dass vorhandene Geräte parallel genutzt werden, um Kochzeit zu sparen und Überladung zu vermeiden. Verfügbare Ausstattung (nur diese Geräte verwenden): ${selected.map(name => description[name] || name).join('; ')}. Verbindliche Aufteilungsregeln für große Mengen (${Number(settings.people) === 7 ? 'Mengenangaben für 7 Personen' : `die Beispielmengen gelten für 7 Personen; skaliere bei ${settings.people} Personen entsprechend`}): ${rules.map(rule => `- ${rule}`).join(' ')}${airfryerFormat}`;
}

function formatAirfryer(air) {
  if (!air) return '';
  if (air.fullChamber) return `10L-Vollkammer ohne Trenner · ${air.temperatureC} °C · ${air.minutes} Min.${air.shake ? ` · ${air.shake}` : ''}`;
  const zone = (value, label) => value ? `${label}: ${value.temperatureC} °C · ${value.minutes} Min. · ${value.items || ''}` : '';
  return [zone(air.zone1, 'Zone 1'), zone(air.zone2, 'Zone 2'), air.syncFinish ? 'Sync-Finish: beide Zonen gleichzeitig fertig.' : '', air.shake ? `Schütteln/Wenden: ${air.shake}` : ''].filter(Boolean).join(' · ');
}

function buildPrompt({ swapId } = {}) {
  const settings = state.settings;
  const targetMeal = swapId ? state.plan.find(meal => meal.id === swapId) : null;
  const otherMeals = targetMeal ? state.plan.filter(meal => meal.id !== targetMeal.id) : [];
  const customPreferences = String(settings.customPreferences || '')
    .split(/[,;\n]/)
    .map(preference => preference.trim())
    .filter(preference => preference && !settings.preferences.some(selected =>
      selected.toLocaleLowerCase('de-DE') === preference.toLocaleLowerCase('de-DE')
    ));
  const prefs = [...new Set([...settings.preferences, ...customPreferences])].filter(Boolean).join('; ') || 'Keine besonderen Vorlieben';
  const blacklistGuidance = state.dislikedRecipes.length
    ? `Diese Gerichte sind dauerhaft gesperrt und dürfen niemals vorgeschlagen werden: ${state.dislikedRecipes.join('; ')}.`
    : 'Es gibt keine gesperrten Gerichte.';
  const storeGuidance = settings.store === 'Kaufland (Preis-Leistung & Vollsortiment)'
    ? 'Kalkuliere mit realistischen Kaufland-Preisen als Mix aus günstigen K-Classic-Eigenmarken und Frischetheke sowie Obst- und Gemüseabteilung. Gliedere die Einkaufsliste passend zu den typischen Kaufland-Abteilungen: Obst & Gemüse, Kühlregal & Milchprodukte, Fleisch & Fisch, Vorrat & Trockensortiment sowie Gewürze/Sonstiges; ordne jede Zutat der passendsten Abteilung zu.'
    : '';
  const mealRules = `WICHTIG – VOLLWERTIGE MAHLZEITEN: Jedes Gericht ist ein vollständiges, sättigendes Familienessen aus drei Bestandteilen: (1) Hauptkomponente (Fleisch, Fisch, Ei, Käse oder Hülsenfrüchte), (2) Sättigungsbeilage (z. B. Reis, Nudeln, Kartoffeln in beliebiger Form, Brot, Couscous, Bulgur, Knödel, Polenta) und (3) Gemüse oder Salat. Ein Gericht nur aus Fleisch und Gemüse ist NICHT erlaubt. Auch One-Pot-Gerichte, Aufläufe, Eintöpfe, Pasta und Pizza müssen Kohlenhydrate, Eiweiß und Gemüse enthalten. Alle drei Bestandteile stehen als eigene Zutaten mit Mengen in der Zutatenliste und werden in der Zubereitung beschrieben. Der Titel nennt das komplette Gericht inklusive Beilage (z. B. „Hähnchen-Paprika-Pfanne mit Reis“). Richtwerte pro Person: 120–150 g Fleisch oder Fisch (alternativ 2–3 Eier bzw. 80–100 g Hülsenfrüchte oder Käse), 70–90 g Reis oder Nudeln (ungekocht) bzw. 200–300 g Kartoffeln, mindestens 150–200 g Gemüse. Variiere Beilagen und Gemüse über die Woche und wiederhole dieselbe Beilage nicht an aufeinanderfolgenden Tagen. Wähle Beilagen, die sich mit dem gewählten Gerät gut zubereiten lassen (z. B. Reis oder Nudeln im Topf auf dem Herd, Ofenkartoffeln im Backofen, Kartoffelspalten im Airfryer). Das Budget darf nicht überschritten werden; nutze dafür günstige, sättigende Beilagen (Reis, Nudeln, Kartoffeln) und saisonales Gemüse.
REZEPTSTIL: Schreibe jedes Rezept wie in einem guten Kochbuch, sodass auch Kochanfänger es ohne Vorkenntnisse nachkochen können. description: 1–2 appetitliche Sätze über das komplette Gericht inklusive Beilage. ingredients: ALLE Zutaten inklusive Öl, Butter, Salz, Pfeffer, Gewürze und Brühe mit konkreter Menge und Einheit (g, kg, ml, l, EL, TL, Stück, Bund, Dose, Päckchen) für ${settings.people} Personen; der Name enthält keine Mengen- oder Zubereitungsangaben. steps: 6 bis 10 Schritte als ganze, gut verständliche Sätze (je Schritt 1–3 Sätze), ohne Nummerierung, ohne Stichpunkte und ohne Abkürzungen. Beginne mit der Vorbereitung (waschen, schälen, schneiden mit Größenangabe), nenne konkrete Temperaturen, Herdstufen und Garzeiten und woran man erkennt, dass etwas fertig ist (z. B. „bis das Fleisch goldbraun ist“). Erkläre Reihenfolge und Timing so, dass Hauptkomponente, Beilage und Gemüse gleichzeitig fertig werden, und beende das Rezept mit Abschmecken und Anrichten. prepMinutes ist die gesamte Zeit vom Start bis zum fertigen Essen.`;
  const prompt = `Plane deutsche Alltagsgerichte, die abwechslungsreich, gut nachkochbar und exakt für ${settings.people} Personen portioniert sind. ${mealRules} ${buildDeviceRules(settings)}
Vorlieben/Ausschlüsse: ${prefs}. ${blacklistGuidance} Preisniveau: ${settings.store}. ${storeGuidance} Geschätzter Lebensmitteleinkauf für den gesamten Plan muss innerhalb des reinen Essensbudgets von ${settings.budget} EUR bleiben; rechne realistisch mit Zutatenmengen und summiere die geschätzten Einkaufskosten. Ausgabe ausschließlich als valides JSON-Objekt mit {"days":[...]}. Jeder Tag enthält day, title, description, prepMinutes (Zahl), device, cost (geschätzter zusätzlicher Einkaufswert in EUR), ingredients (Array aus name, amount, unit, department), steps (Array von Strings), pantryUsed (Array leer). department muss eine von ${DEPARTMENTS.join(', ')} sein. Mengen exakt für ${settings.people} Personen.`;
  if (targetMeal) {
    return `${prompt}\n\nErsetze ausschließlich dieses Gericht: Tag ${targetMeal.day}, bisher ${targetMeal.title}. Plane ein neues Gericht für diesen Tag. Die übrigen Gerichte und deren geschätzte Kosten bleiben unverändert: ${JSON.stringify(otherMeals.map(meal => ({ day: meal.day, title: meal.title, cost: meal.cost })))}. Verbleibendes Budget für das Ersatzgericht: höchstens ${Math.max(0, settings.budget - otherMeals.reduce((sum, meal) => sum + (Number(meal.cost) || 0), 0)).toFixed(2)} EUR. Antworte mit {"days":[{...genau ein neues Gericht...}]} .`;
  }
  return `${prompt}\n\nPlane genau ${settings.days} unterschiedliche Tage.`;
}

function normalizeMeal(raw, index, dayFallback) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const day = String(getField(source, ['day', 'tag', 'wochentag']) || dayFallback || `Tag ${index + 1}`);
  const rawIngredients = getField(source, ['ingredients', 'zutaten', 'ingredientList']) || [];
  const ingredients = Array.isArray(rawIngredients) ? rawIngredients.map(item => {
    if (typeof item === 'string') return { name: item, amount: '', unit: '', department: 'Vorrat & Trockensortiment' };
    return {
      name: String(getField(item, ['name', 'ingredient', 'zutat', 'produkt']) || ''),
      amount: String(getField(item, ['amount', 'quantity', 'menge', 'qty']) ?? ''),
      unit: String(getField(item, ['unit', 'einheit']) ?? ''),
      department: DEPARTMENTS.includes(getField(item, ['department', 'category', 'abteilung', 'kategorie']))
        ? getField(item, ['department', 'category', 'abteilung', 'kategorie'])
        : 'Vorrat & Trockensortiment'
    };
  }).filter(item => item.name) : [];
  const rawSteps = getField(source, ['steps', 'instructions', 'zubereitung', 'schritte']) || [];
  const rawAirfryer = getField(source, ['airfryer', 'airFryer', 'airfryerSettings', 'fryer']);
  const rawZones = getField(source, ['zones', 'zonen']);
  const requestedDevice = getField(source, ['device', 'devices', 'equipment', 'geraet', 'gerät', 'geräte']);
  const selectedEquipment = state.settings.equipment;
  const { device, devices } = resolveMealDevices(requestedDevice, selectedEquipment);
  const meal = {
    id: `${Date.now()}-${index}-${Math.random().toString(36).slice(2, 8)}`,
    day, title: String(getField(source, ['title', 'name', 'gericht', 'rezept']) || 'Leckeres Alltagsgericht'),
    description: String(getField(source, ['description', 'beschreibung']) || ''),
    prepMinutes: Math.max(1, Number(getField(source, ['prepMinutes', 'minutes', 'time', 'dauer', 'zubereitungszeit'])) || 30),
    device,
    devices,
    cost: Math.max(0, Number(getField(source, ['cost', 'price', 'kosten', 'preis'])) || 0),
    ingredients,
    steps: Array.isArray(rawSteps) ? rawSteps.map(String) : typeof rawSteps === 'string' ? [rawSteps] : [],
    pantryUsed: []
  };
  if (devices.includes(COSORI) && selectedEquipment.includes(COSORI)) {
    const air = rawAirfryer && typeof rawAirfryer === 'object' ? rawAirfryer : {};
    const zones = Array.isArray(rawZones) ? rawZones : [];
    const zone1 = getField(air, ['zone1', 'zone_1', 'zone 1']) || getField(rawZones, ['zone1', 'zone_1', 'zone 1']) || zones[0];
    const zone2 = getField(air, ['zone2', 'zone_2', 'zone 2']) || getField(rawZones, ['zone2', 'zone_2', 'zone 2']) || zones[1];
    const fullChamber = Boolean(getField(air, ['fullChamber', 'wholeChamber', 'vollkammer']));
    const syncFinish = getField(air, ['syncFinish', 'sync_finish', 'synchronesEnde']);
    const normalizeZone = (zone, itemsFallback) => {
      const value = typeof zone === 'string' ? { items: zone } : zone || {};
      return {
        temperatureC: Number(getField(value, ['temperatureC', 'temperature', 'temperatur'])) || 180,
        minutes: Number(getField(value, ['minutes', 'duration', 'dauer'])) || meal.prepMinutes,
        items: String(getField(value, ['items', 'food', 'inhalt', 'gericht']) || itemsFallback)
      };
    };
    meal.airfryer = fullChamber ? {
      fullChamber: true,
      temperatureC: Number(getField(air, ['temperatureC', 'temperature', 'temperatur'])) || 180,
      minutes: Number(getField(air, ['minutes', 'duration', 'dauer'])) || meal.prepMinutes,
      shake: String(getField(air, ['shake', 'turning', 'wenden']) || '')
    } : {
      zone1: normalizeZone(zone1, 'Hauptkomponente'),
      zone2: normalizeZone(zone2, 'Beilage'),
      syncFinish: syncFinish === undefined ? true : Boolean(syncFinish),
      shake: String(getField(air, ['shake', 'turning', 'wenden']) || '')
    };
  }
  return meal;
}

function validatePlanResponse(days, swapId) {
  const wantedCount = swapId ? 1 : Number(state.settings.days);
  if (days.length !== wantedCount) {
    throw new Error(`Die KI lieferte ${days.length} statt ${wantedCount} Gerichte. Bitte versuche es erneut.`);
  }
  const incomplete = days.find(meal => (meal.ingredients || []).length < 5 || (meal.steps || []).length < 5);
  if (incomplete) {
    throw new Error(`Das Rezept „${incomplete.title}“ ist zu knapp (Zutaten oder Zubereitungsschritte fehlen). Bitte versuche es erneut.`);
  }
  const disliked = new Set(state.dislikedRecipes.map(title => title.trim().toLocaleLowerCase('de-DE')));
  const blockedMeal = days.find(meal => disliked.has(meal.title.trim().toLocaleLowerCase('de-DE')));
  if (blockedMeal) {
    throw new Error(`Die KI hat das gesperrte Gericht „${blockedMeal.title}“ erneut vorgeschlagen.`);
  }
  if (state.settings.equipment.includes('Cosori Dual TwinFry (Airfryer)')) {
    const missingSettings = days.findIndex(meal => usesAirfryer(meal) && (!meal?.airfryer || (!meal.airfryer.fullChamber && (!meal.airfryer.zone1 || !meal.airfryer.zone2))));
    if (missingSettings !== -1) {
      throw new Error('Mindestens ein Rezept enthält keine vollständigen TwinFry-Einstellungen für beide Zonen oder die 10L-Vollkammer. Bitte versuche es erneut.');
    }
  }
  const existingCost = swapId
    ? state.plan.filter(meal => meal.id !== swapId).reduce((sum, meal) => sum + (Number(meal.cost) || 0), 0)
    : 0;
  const plannedCost = days.reduce((sum, meal) => sum + (Number(meal?.cost) || 0), 0);
  if (existingCost + plannedCost > Number(state.settings.budget)) {
    throw new Error(`Die Kostenschätzung von ${money(existingCost + plannedCost)} liegt über deinem Essensbudget von ${money(state.settings.budget)}. Bitte plane mit höherem Budget oder versuche es erneut.`);
  }
}

async function requestPlan({ swapId } = {}) {
  if (!apiKey) {
    $('#settings-dialog').showModal();
    $('#settings-status').textContent = 'Bitte hinterlege zuerst deinen Groq-API-Key.';
    return;
  }
  if (!state.settings.equipment.length) {
    showPlanNotice('Bitte wähle mindestens ein Küchengerät aus.');
    return;
  }
  if (swapId && state.weekConsumed) {
    showPlanNotice('Diese Woche wurde bereits verbucht. Erstelle einen neuen Wochenplan, bevor du ein Gericht tauschst.');
    return;
  }
  const submitButton = $('#generate');
  const swapButton = swapId ? document.querySelector(`[data-swap="${CSS.escape(swapId)}"]`) : null;
  if (swapButton) { swapButton.disabled = true; swapButton.textContent = 'Wird geplant …'; }
  else { submitButton.disabled = true; submitButton.innerHTML = '<span>⏳</span> Dein Plan wird zusammengestellt …'; }
  try {
    let meals;
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      const result = await callGroq({ swapId });
      const days = result.days;
      if (!days.length) throw new Error('Das Wochenplan-Feld ist vorhanden, enthält aber keine Gerichte.');
      meals = days.map((meal, index) => normalizeMeal(meal, index, `Tag ${index + 1}`));
      try {
        validatePlanResponse(meals, swapId);
        break;
      } catch (validationError) {
        if (attempt === 2) throw validationError;
      }
    }
    if (swapId) {
      const index = state.plan.findIndex(meal => meal.id === swapId);
      if (index >= 0) {
        meals[0].day = state.plan[index].day;
        state.plan[index] = meals[0];
      }
      state.shoppingList = [];
    } else {
      state.plan = meals;
      state.shoppingList = [];
      state.weekConsumed = false;
      state.weekPantrySnapshot = [];
    }
    state.checkedItems = [];
    persist();
    renderPlan();
    renderShoppingList();
    notify(swapId ? 'Das Gericht wurde getauscht und die Liste aktualisiert.' : 'Dein Wochenplan ist fertig! Guten Appetit 💚');
    if (!swapId) $('#plan-section').scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (error) {
    console.error('Der Wochenplan konnte nicht erstellt werden.', error);
    showPlanNotice(error.message || String(error));
  } finally {
    if (swapButton) { swapButton.disabled = false; swapButton.textContent = 'Gericht tauschen 🔄'; }
    else { submitButton.disabled = false; submitButton.innerHTML = '<span>✨</span> Meinen Wochenplan erstellen'; }
  }
}

async function callGroq({ swapId } = {}) {
  const model = 'openai/gpt-oss-120b';
  try {
      const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model, temperature: 0.65, max_tokens: 12000,
          ...(model === 'openai/gpt-oss-120b' ? { reasoning_effort: 'low' } : {}),
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: `Du bist eine präzise deutschsprachige Küchenplanungs-KI. ${state.settings.equipment.length > 1 ? `Das Feld device nennt alle für das Gericht genutzten Geräte aus dieser vom Nutzer ausgewählten Liste: ${state.settings.equipment.map(device => JSON.stringify(device)).join(', ')}. Mehrere Geräte werden mit „ + “ verbunden und dürfen kurz mit Zusatz in Klammern beschrieben werden (z. B. „Backofen (2 Bleche) + Cosori 10 L (MegaZone)“). Verwende ausschließlich Geräte aus der Liste und erfinde keine weiteren. Kombiniere die Geräte aktiv und parallel, sodass alle Komponenten gleichzeitig fertig werden, und beschreibe in den Zubereitungsschritten, was in welchem Gerät passiert.` : `Das Feld device MUSS für jedes Gericht exakt ${JSON.stringify(state.settings.equipment[0])} lauten. Kopiere den Gerätenamen zeichengetreu und beschreibe in den Zubereitungsschritten ausschließlich die Zubereitung mit diesem einen Gerät; hänge keine alternativen Zubereitungshinweise für andere Geräte an.`} Antworte ausschließlich mit einem validen JSON-Objekt und halte alle Budget-, Mengen- und Geräteanforderungen ein. Formuliere die Zubereitung ausführlich, verständlich und Schritt für Schritt wie in einem guten Kochbuch, sodass auch Kochanfänger das Gericht nachkochen können. Jedes Gericht ist eine vollständige, sättigende Mahlzeit aus Hauptkomponente, Sättigungsbeilage und Gemüse oder Salat.` },
            { role: 'user', content: buildPrompt({ swapId }) }
          ]
        })
      });
      const responseText = await response.text();
      let payload;
      try {
        payload = JSON.parse(responseText);
      } catch (error) {
        if (!response.ok) {
          throw new Error(`Groq-Anfrage fehlgeschlagen (HTTP ${response.status}): ${responseText || error.message}`);
        }
        throw new Error(`Groq-Antwort ist kein gültiges JSON: ${error.message}`);
      }
      if (!response.ok) throw new Error(payload.error?.message || `Groq-Anfrage fehlgeschlagen (HTTP ${response.status}).`);
      const choice = payload.choices?.[0];
      if (choice?.finish_reason === 'length') {
        throw new Error(`Groq-Antwort abgeschnitten (finish_reason: ${choice.finish_reason}).`);
      }
      const text = choice?.message?.content;
      if (typeof text !== 'string' || !text.trim()) {
        const reason = choice?.finish_reason ? ` finish_reason: ${choice.finish_reason}.` : '';
        throw new Error(`Groq-Antwort enthält kein Feld choices[0].message.content.${reason}`);
      }
      let parsed;
      try {
        parsed = JSON.parse(text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, ''));
      } catch (error) {
        throw new Error(`Groq-Antwort konnte nicht als JSON ausgewertet werden: ${error.message}`);
      }
      return normalizePlanResponse(parsed);
  } catch (error) {
    throw error;
  }
}

function toggleKey() {
  const input = $('#api-key');
  const visible = input.type === 'password';
  input.type = visible ? 'text' : 'password';
  $('#toggle-key').textContent = visible ? 'Verbergen' : 'Anzeigen';
}

async function copyText(text) {
  if (navigator.clipboard?.writeText) return navigator.clipboard.writeText(text);
  const field = document.createElement('textarea');
  field.value = text;
  field.style.position = 'fixed';
  field.style.opacity = '0';
  document.body.append(field);
  field.select();
  const copied = document.execCommand('copy');
  field.remove();
  if (!copied) throw new Error('Kopieren ist in diesem Browser nicht verfügbar.');
}

function getWhatsAppText() {
  const groups = getPurchasableGroups();
  const lines = ['🛒 *Meine Einkaufsliste*'];
  groups.forEach(group => {
    lines.push('', `*${group.department}*`);
    group.items.forEach(item => {
      const amount = item.amounts.length ? ` (${item.amounts.join(' + ')})` : '';
      lines.push(`☐ ${item.name}${amount}`);
    });
  });
  return lines.join('\n');
}

function exportPDF({ shoppingOnly = false } = {}) {
  if (!window.jspdf?.jsPDF) {
    showPlanNotice('PDF-Export ist offline nicht geladen. Verbinde dich kurz mit dem Internet und versuche es erneut.');
    return;
  }
  if (!shoppingOnly && !state.plan.length) {
    showPlanNotice('Erstelle zuerst einen Wochenplan, damit ein PDF erzeugt werden kann.');
    return;
  }
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  // Linker Rand etwas breiter, damit die Seiten gelocht und abgeheftet werden können.
  const M = { left: 22, right: 15, top: 18, bottom: 20 };
  const W = pageW - M.left - M.right;
  const maxY = pageH - M.bottom;
  const GREEN = [46, 111, 64], DARK = [38, 53, 42], GRAY = [102, 112, 104], SOFT = [234, 242, 230], LINE = [200, 212, 198], BOX = [246, 246, 242];
  const PT = 0.3528;
  doc.setLineHeightFactor(1.4);
  const lh = size => size * PT * 1.4;

  // Standard-Schrift kann keine Sonderzeichen (z. B. schmale Leerzeichen, Emojis) darstellen – diese würden Zeilen zerreißen.
  const clean = value => String(value ?? '')
    .replace(/[\u200B-\u200D\u2060\uFEFF]/g, '')
    .replace(/[\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000]/g, ' ')
    .replace(/[\u2010-\u2012\u2212]/g, '-')
    .replace(/[^\u0020-\u007E\u00A1-\u00FF\u2013\u2014\u2018\u2019\u201C\u201D\u2022\u2026\u20AC]/g, '')
    .replace(/\s+/g, ' ')
    .replace(/\s+([.,;:!?])/g, '$1')
    .trim();
  const decimalComma = value => String(value ?? '').replace(/^(\d+)\.(\d+)$/, '$1,$2');
  const wrap = (text, width, size, style = 'normal') => {
    doc.setFont('helvetica', style);
    doc.setFontSize(size);
    return doc.splitTextToSize(clean(text), width);
  };
  const write = (lines, x, top, size, { style = 'normal', color = DARK, align = 'left' } = {}) => {
    doc.setFont('helvetica', style);
    doc.setFontSize(size);
    doc.setTextColor(...color);
    doc.text(lines, x, top + size * PT * 1.05, { align });
  };

  let y = M.top;
  const newPage = () => { doc.addPage(); y = M.top; };
  const need = height => { if (y + height > maxY) newPage(); };

  const drawTitle = (title, subLines) => {
    write(title, M.left, y, 22, { style: 'bold', color: GREEN });
    y += 11;
    doc.setDrawColor(...GREEN);
    doc.setLineWidth(0.6);
    doc.line(M.left, y, M.left + W, y);
    y += 4;
    subLines.forEach(line => {
      write(line, M.left, y, 10, { color: GRAY });
      y += lh(10);
    });
    y += 4;
  };
  const today = new Date().toLocaleDateString('de-DE');
  const people = Math.max(1, Number(state.settings.people) || 1);

  if (!shoppingOnly) {
    // ---------- Übersichtsseite ----------
    const total = state.plan.reduce((sum, meal) => sum + Number(meal.cost || 0), 0);
    drawTitle('Mein Wochenplan', [
      `Erstellt am ${today}  ·  ${people} ${people === 1 ? 'Person' : 'Personen'}  ·  ${state.plan.length} ${state.plan.length === 1 ? 'Gericht' : 'Gerichte'}`,
      `Geschätzter Einkauf: ${money(total)} von ${money(state.settings.budget)} Essensbudget`
    ]);
    write('Übersicht', M.left, y, 13, { style: 'bold' });
    y += 8;
    const pad = 2;
    const cols = [
      { label: 'Tag', w: 20 },
      { label: 'Gericht', w: 66 },
      { label: 'Geräte', w: 52 },
      { label: 'Zeit', w: 16, align: 'right' },
      { label: 'Kosten', w: 19, align: 'right' }
    ];
    const colX = [];
    cols.reduce((x, col, index) => { colX[index] = x; return x + col.w; }, M.left);
    const drawCell = (text, index, top, size, opts = {}) => {
      const col = cols[index];
      const lines = Array.isArray(text) ? text : [text];
      const x = col.align === 'right' ? colX[index] + col.w - pad : colX[index] + pad;
      write(lines, x, top, size, { ...opts, align: col.align || 'left' });
    };
    const drawTableHead = () => {
      doc.setFillColor(...GREEN);
      doc.rect(M.left, y, W, 7, 'F');
      cols.forEach((col, index) => drawCell(col.label, index, y + 1.8, 9, { style: 'bold', color: [255, 255, 255] }));
      y += 7;
    };
    drawTableHead();
    state.plan.forEach((meal, index) => {
      const cells = [
        wrap(meal.day, cols[0].w - 2 * pad, 9, 'bold'),
        wrap(meal.title, cols[1].w - 2 * pad, 9),
        wrap(meal.device || '', cols[2].w - 2 * pad, 9),
        [meal.prepMinutes ? `${meal.prepMinutes} Min.` : '–'],
        [money(meal.cost)]
      ];
      const rowH = Math.max(...cells.map(lines => lines.length)) * lh(9) + 3.4;
      if (y + rowH > maxY) { newPage(); drawTableHead(); }
      if (index % 2 === 0) { doc.setFillColor(...SOFT); doc.rect(M.left, y, W, rowH, 'F'); }
      cells.forEach((lines, col) => drawCell(lines, col, y + 1.7, 9, { style: col === 0 ? 'bold' : 'normal', color: col === 0 ? GREEN : DARK }));
      y += rowH;
    });
    need(9);
    doc.setDrawColor(...GREEN);
    doc.setLineWidth(0.4);
    doc.line(M.left, y, M.left + W, y);
    drawCell('Gesamt', 1, y + 2, 10, { style: 'bold' });
    drawCell(money(total), 4, y + 2, 10, { style: 'bold' });
    y += 9;

    // ---------- Rezepte ----------
    const airfryerLines = air => {
      if (!air) return [];
      const zone = (value, label) => value ? `${label}: ${value.temperatureC} °C  ·  ${value.minutes} Min.${value.items ? `  ·  ${value.items}` : ''}` : '';
      if (air.fullChamber) return [`10L-Vollkammer ohne Trenner: ${air.temperatureC} °C  ·  ${air.minutes} Min.`, air.shake ? `Schütteln/Wenden: ${air.shake}` : ''].filter(Boolean);
      return [zone(air.zone1, 'Zone 1'), zone(air.zone2, 'Zone 2'), air.syncFinish ? 'Sync-Finish: beide Zonen gleichzeitig fertig' : '', air.shake ? `Schütteln/Wenden: ${air.shake}` : ''].filter(Boolean);
    };
    const sectionHead = (label, top, dry) => {
      if (!dry) {
        write(label, M.left, top, 9, { style: 'bold', color: GREEN });
        doc.setDrawColor(...LINE);
        doc.setLineWidth(0.25);
        doc.line(M.left, top + 5, M.left + W, top + 5);
      }
      return top + 7;
    };
    const drawMeal = (meal, top, dry) => {
      let cy = top;
      const dayW = 25;
      const titleLines = wrap(meal.title, W - dayW - 6, 12.5, 'bold');
      const barH = Math.max(10, titleLines.length * lh(12.5) + 5);
      if (!dry) {
        doc.setFillColor(...SOFT);
        doc.rect(M.left, cy, W, barH, 'F');
        doc.setFillColor(...GREEN);
        doc.rect(M.left, cy, 1.6, barH, 'F');
        write(clean(meal.day).toUpperCase(), M.left + 4.5, cy + (barH - lh(9)) / 2, 9, { style: 'bold', color: GREEN });
        write(titleLines, M.left + dayW + 3, cy + (barH - titleLines.length * lh(12.5)) / 2, 12.5, { style: 'bold' });
      }
      cy += barH + 3;

      const metaLines = wrap(`Zeit: ${meal.prepMinutes ? `${meal.prepMinutes} Min.` : '–'}    |    Kosten: ${money(meal.cost)}`, W, 9);
      const deviceLines = wrap(`Geräte: ${meal.device || 'Küche'}`, W, 9, 'bold');
      if (!dry) {
        write(metaLines, M.left, cy, 9, { color: GRAY });
        write(deviceLines, M.left, cy + metaLines.length * lh(9), 9, { style: 'bold', color: GRAY });
      }
      cy += (metaLines.length + deviceLines.length) * lh(9) + 2.5;

      const air = usesAirfryer(meal) ? airfryerLines(meal.airfryer) : [];
      if (air.length) {
        const rows = air.flatMap(line => wrap(line, W - 7, 9));
        const boxH = rows.length * lh(9) + 4;
        if (!dry) {
          doc.setFillColor(...BOX);
          doc.setDrawColor(...LINE);
          doc.setLineWidth(0.25);
          doc.rect(M.left, cy, W, boxH, 'FD');
          write(rows, M.left + 3.5, cy + 2, 9);
        }
        cy += boxH + 3;
      }

      cy = sectionHead('ZUTATEN', cy, dry);
      const items = (meal.ingredients || []).map(item => clean([decimalComma(item.amount), item.unit, item.name].filter(part => part !== '' && part != null).join(' '))).filter(Boolean);
      const colW = (W - 8) / 2;
      const half = Math.ceil(items.length / 2);
      let colHeights = [0, 0];
      [items.slice(0, half), items.slice(half)].forEach((column, colIndex) => {
        let colY = cy;
        const x = M.left + colIndex * (colW + 8);
        column.forEach(text => {
          const lines = wrap(text, colW - 4.5, 9.5);
          if (!dry) {
            doc.setFillColor(...GREEN);
            doc.circle(x + 1.2, colY + 2.1, 0.55, 'F');
            write(lines, x + 4.5, colY, 9.5);
          }
          colY += lines.length * lh(9.5) + 0.9;
        });
        colHeights[colIndex] = colY - cy;
      });
      cy += Math.max(...colHeights, 0) + 3;

      const steps = (meal.steps || []).map(step => clean(step).replace(/^\d+[.)]\s*/, '')).filter(Boolean);
      if (steps.length) {
        cy = sectionHead('ZUBEREITUNG', cy, dry);
        steps.forEach((step, index) => {
          const lines = wrap(step, W - 7, 9.5);
          if (!dry) {
            write(`${index + 1}.`, M.left, cy, 9.5, { style: 'bold', color: GREEN });
            write(lines, M.left + 7, cy, 9.5);
          }
          cy += lines.length * lh(9.5) + 1.6;
        });
      }
      return cy;
    };
    newPage();
    state.plan.forEach(meal => {
      const height = drawMeal(meal, y, true) - y;
      need(height);
      y = drawMeal(meal, y, false) + 10;
    });
  } else {
    // ---------- Einkaufsliste ----------
    const groups = getPurchasableGroups();
    const count = groups.reduce((sum, group) => sum + group.items.length, 0);
    drawTitle('Einkaufsliste', [`Erstellt am ${today}  ·  ${count} ${count === 1 ? 'Artikel' : 'Artikel'} in ${groups.length} ${groups.length === 1 ? 'Bereich' : 'Bereichen'}`]);
    if (!groups.length) {
      write('Alles ist vorrätig oder bereits abgehakt – es sind keine Einkäufe nötig.', M.left, y, 10);
    }
    groups.forEach(group => {
      need(7 + 7);
      write(clean(group.department), M.left, y, 11.5, { style: 'bold', color: GREEN });
      doc.setDrawColor(...GREEN);
      doc.setLineWidth(0.4);
      doc.line(M.left, y + 6, M.left + W, y + 6);
      y += 8.5;
      group.items.forEach(item => {
        const amountLines = wrap(item.amounts.join(' + '), 55, 10);
        const amountW = item.amounts.length ? Math.max(...amountLines.map(line => doc.getTextWidth(line))) : 0;
        const nameLines = wrap(item.name, W - 8 - (amountW ? amountW + 5 : 0), 10);
        const rowH = Math.max(nameLines.length, item.amounts.length ? amountLines.length : 1) * lh(10) + 2.2;
        need(rowH);
        doc.setDrawColor(...DARK);
        doc.setLineWidth(0.3);
        doc.rect(M.left, y + (rowH - 3.8) / 2, 3.8, 3.8);
        write(nameLines, M.left + 8, y + 1.1, 10);
        if (item.amounts.length) write(amountLines, M.left + W, y + 1.1, 10, { color: GRAY, align: 'right' });
        doc.setDrawColor(...LINE);
        doc.setLineWidth(0.15);
        doc.line(M.left + 8, y + rowH, M.left + W, y + rowH);
        y += rowH;
      });
      y += 5;
    });
  }

  // Fußzeile mit Seitenzahl auf jeder Seite
  const pages = doc.getNumberOfPages();
  const footerTitle = shoppingOnly ? 'Einkaufsliste' : 'Mein Wochenplan';
  for (let page = 1; page <= pages; page += 1) {
    doc.setPage(page);
    doc.setDrawColor(...LINE);
    doc.setLineWidth(0.2);
    doc.line(M.left, pageH - 14, pageW - M.right, pageH - 14);
    write(`${footerTitle}  ·  Mein Küchenplaner`, M.left, pageH - 12, 8, { color: GRAY });
    write(`Seite ${page} von ${pages}`, pageW - M.right, pageH - 12, 8, { color: GRAY, align: 'right' });
  }
  doc.setProperties({ title: footerTitle, creator: 'Mein Küchenplaner' });
  doc.save(shoppingOnly ? 'einkaufsliste.pdf' : 'mein-wochenplan.pdf');
}

function addFavoriteToPlan(id) {
  if (state.weekConsumed) {
    showPlanNotice('Diese Woche wurde bereits verbucht. Lösche den Plan oder erstelle eine neue Woche, bevor du ein Lieblingsgericht ergänzt.');
    return;
  }
  const meal = state.favorites.find(item => item.id === id);
  if (!meal) return;
  if (state.plan.length >= state.settings.days) {
    const day = window.prompt(`Welcher Tag soll ersetzt werden?\n${state.plan.map((item, index) => `${index + 1}: ${item.day} — ${item.title}`).join('\n')}`, '1');
    const index = Number(day) - 1;
    if (!Number.isInteger(index) || index < 0 || index >= state.plan.length) return;
    state.plan[index] = { ...JSON.parse(JSON.stringify(meal)), id: `${Date.now()}-favorite`, day: state.plan[index].day };
  } else {
    state.plan.push({ ...JSON.parse(JSON.stringify(meal)), id: `${Date.now()}-favorite`, day: `Tag ${state.plan.length + 1}` });
  }
  state.shoppingList = [];
  persist();
  renderPlan();
  renderShoppingList();
  selectTab('plan');
  notify('Lieblingsgericht in deinen Wochenplan übernommen.');
}

function exportRecipeText() {
  const groups = getPurchasableGroups();
  if (!state.plan.length) {
    showPlanNotice('Erstelle zuerst einen Wochenplan, damit deine Einkaufsliste gefüllt wird.');
    return;
  }
  if (!groups.length) {
    showPlanNotice('Alles ist vorrätig oder bereits abgehakt – es gibt nichts zu kaufen.');
    return;
  }
  copyText(getWhatsAppText()).then(() => notify('Einkaufsliste wurde kopiert – füge sie in WhatsApp ein.')).catch(error => showPlanNotice(error.message));
}

function createBringRecipeHtml(items, peopleCount, buildId) {
  const recipe = {
    '@context': 'https://schema.org',
    '@type': 'Recipe',
    name: 'Kaufland-Wochenplan',
    author: { '@type': 'Organization', name: 'Mein Küchenplaner' },
    recipeYield: `${peopleCount} Portionen`,
    recipeIngredient: items,
    recipeInstructions: [{ '@type': 'HowToStep', text: 'Übernimm die aufgeführten Zutaten in deine Bring!-Einkaufsliste.' }]
  };
  const jsonLd = JSON.stringify(recipe).replace(/</g, '\\u003c');
  const ingredients = items.map(item => `<li>${escapeHTML(item)}</li>`).join('');
  return `<!DOCTYPE html>
<html lang="de">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="build-id" content="${buildId}">
  <title>Kaufland-Wochenplan</title>
  <script type="application/ld+json">${jsonLd}</script>
</head>
<body>
  <h1>Kaufland-Wochenplan</h1>
  <p>Für ${peopleCount} Personen</p>
  <ul>${ingredients}</ul>
</body>
</html>`;
}

function encodeBase64UTF8(value) {
  const bytes = new TextEncoder().encode(value);
  let binary = '';
  bytes.forEach(byte => { binary += String.fromCharCode(byte); });
  return btoa(binary);
}

async function waitForRecipeOnPages(buildId) {
  const recipePath = 'https://ansgarseine.github.io/wochenplaner/rezept.html';
  const deadline = Date.now() + 35000;
  const marker = `<meta name="build-id" content="${buildId}">`;
  while (Date.now() < deadline) {
    const controller = new AbortController();
    const requestTimeout = setTimeout(() => controller.abort(), Math.min(2500, deadline - Date.now()));
    try {
      const response = await fetch(`${recipePath}?v=${Date.now()}`, { cache: 'no-store', signal: controller.signal });
      if (response.ok && (await response.text()).includes(marker)) return `${recipePath}?v=${buildId}`;
    } catch (error) {
      if (error.name !== 'AbortError') console.warn('GitHub Pages ist für den Rezept-Check noch nicht erreichbar.', error);
    } finally {
      clearTimeout(requestTimeout);
    }
    const remaining = deadline - Date.now();
    if (remaining > 0) await new Promise(resolve => setTimeout(resolve, Math.min(3000, remaining)));
  }
  throw new Error('Das Rezept wurde nach 35 Sekunden noch nicht auf GitHub Pages veröffentlicht. Bitte versuche es erneut.');
}

async function sendToBring() {
  if (!state.plan.length) {
    showPlanNotice('Erstelle zuerst einen Wochenplan, damit deine Einkaufsliste gefüllt wird.');
    return;
  }
  const items = getPurchasableGroups().flatMap(group => group.items).map(item => {
    const amounts = item.amounts.map(amount => amount.replace(/^(\d{1,3})\.(\d{3})(?=\s*(?:g|ml)\b)/i, '$1$2').replace(/^(\d+(?:[.,]\d+)?)\s+(g|kg|mg|ml|l)\b/i, '$1$2'));
    return amounts.length > 1 ? `${item.name} (${amounts.join(' + ')})` : [amounts[0], item.name].filter(Boolean).join(' ');
  });
  if (!items.length) {
    showPlanNotice('Alles ist vorrätig oder bereits abgehakt – es gibt nichts zu kaufen.');
    return;
  }
  if (!githubToken) {
    $('#settings-dialog').showModal();
    $('#settings-status').textContent = 'Hinterlege einen GitHub-Token mit public_repo-Schreibberechtigung, um das Rezept auf GitHub Pages zu veröffentlichen.';
    $('#github-token').focus();
    return;
  }
  const button = $('#bring-export');
  button.disabled = true;
  button.textContent = 'Rezept wird veröffentlicht …';
  $('#bring-share').disabled = true;
  $('#bring-whatsapp').disabled = true;
  $('#bring-link-status').textContent = 'Rezept wird auf GitHub Pages veröffentlicht …';
  try {
    const personenAnzahl = Math.max(1, Number(state.settings.people) || 1);
    const apiUrl = 'https://api.github.com/repos/ansgarseine/wochenplaner/contents/rezept.html';
    const headers = {
      Authorization: `Bearer ${githubToken}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'Content-Type': 'application/json'
    };
    const currentResponse = await fetch(`${apiUrl}?ref=main`, { headers });
    let sha = '';
    if (currentResponse.ok) {
      sha = (await currentResponse.json()).sha || '';
    } else if (currentResponse.status !== 404) {
      const currentError = await currentResponse.json().catch(() => ({}));
      throw new Error(currentError.message || `rezept.html konnte nicht geprüft werden (HTTP ${currentResponse.status}).`);
    }
    const buildId = String(Date.now());
    const response = await fetch(apiUrl, {
      method: 'PUT',
      headers,
      body: JSON.stringify({
        message: 'Aktualisiere Bring!-Rezept aus dem Küchenplaner',
        content: encodeBase64UTF8(createBringRecipeHtml(items, personenAnzahl, buildId)),
        branch: 'main',
        ...(sha ? { sha } : {})
      })
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.message || `rezept.html konnte nicht aktualisiert werden (HTTP ${response.status}). Prüfe den public_repo-Schreibzugriff des Tokens.`);
    $('#bring-link-status').textContent = 'Veröffentliche Einkaufsliste für Bring! (ca. 20 Sek.)…';
    $('#bring-dialog').showModal();
    liveRecipeUrl = await waitForRecipeOnPages(buildId);
    bringDeeplink = 'https://api.getbring.com/rest/bringrecipes/deeplink?url=' + encodeURIComponent(liveRecipeUrl) + '&source=web&baseQuantity=' + personenAnzahl + '&requestedQuantity=' + personenAnzahl;
    $('#bring-share').disabled = false;
    $('#bring-whatsapp').disabled = false;
    const openLink = $('#bring-open');
    openLink.href = bringDeeplink;
    openLink.removeAttribute('aria-disabled');
    $('#bring-link-status').textContent = 'Die Einkaufsliste ist live und bereit für Bring!. Du kannst sie teilen oder direkt öffnen.';
  } catch (error) {
    console.error('Das GitHub-Pages-Rezept konnte nicht veröffentlicht werden.', error);
    $('#bring-link-status').textContent = error.message || 'Die Veröffentlichung ist fehlgeschlagen.';
    showPlanNotice(`Bring!-Import konnte nicht vorbereitet werden: ${error.message || String(error)}`);
  } finally {
    button.disabled = false;
    button.textContent = '🛒 An Bring! senden';
  }
}

async function shareLiveRecipe() {
  if (!liveRecipeUrl || !navigator.share) {
    $('#bring-link-status').textContent = 'Das System-Teilen ist auf diesem Gerät nicht verfügbar.';
    return;
  }
  try {
    await navigator.share({ title: 'Kaufland-Wochenplan', url: liveRecipeUrl });
  } catch (error) {
    if (error.name !== 'AbortError') $('#bring-link-status').textContent = 'Der Teilen-Dialog konnte nicht geöffnet werden.';
  }
}

function shareBringOnWhatsApp() {
  if (!bringDeeplink) return;
  const text = `Kaufland-Einkaufsliste für Bring!: ${bringDeeplink}`;
  window.location.href = `whatsapp://send?text=${encodeURIComponent(text)}`;
}

function setupEvents() {
  $('#plan-notice-close').addEventListener('click', () => { $('#plan-notice').hidden = true; });
  $('#settings-open').addEventListener('click', () => {
    $('#api-key').value = apiKey;
    $('#github-token').value = githubToken;
    $('#settings-dialog').showModal();
  });
  $('#toggle-key').addEventListener('click', toggleKey);
  $('#save-key').addEventListener('click', () => {
    const value = $('#api-key').value.trim();
    if (value && !value.startsWith('gsk_')) {
      const message = 'Der Key sollte mit gsk_ beginnen. Prüfe, ob du den vollständigen API-Key eingefügt hast.';
      $('#settings-status').textContent = message;
      showPlanNotice(message);
      return;
    }
    apiKey = value;
    if (apiKey) localStorage.setItem('kuechenplaner-groq-key', apiKey);
    else localStorage.removeItem('kuechenplaner-groq-key');
    clearPlanNotice();
    $('#settings-status').textContent = apiKey ? 'Dein API-Key wurde auf diesem Gerät gespeichert.' : 'Kein API-Key gespeichert.';
    notify(apiKey ? 'Groq-Key gespeichert.' : 'Groq-Key entfernt.');
  });
  $('#remove-key').addEventListener('click', () => {
    apiKey = '';
    localStorage.removeItem('kuechenplaner-groq-key');
    $('#api-key').value = '';
    clearPlanNotice();
    $('#settings-status').textContent = 'Der gespeicherte Key wurde entfernt.';
  });
  $('#save-github-token').addEventListener('click', () => {
    githubToken = $('#github-token').value.trim();
    if (githubToken) localStorage.setItem('kuechenplaner-github-token', githubToken);
    else localStorage.removeItem('kuechenplaner-github-token');
    localStorage.removeItem('kuechenplaner-gist-token');
    $('#settings-status').textContent = githubToken
      ? 'GitHub-Token wurde auf diesem Gerät gespeichert.'
      : 'Kein GitHub-Token gespeichert.';
  });
  $('#remove-github-token').addEventListener('click', () => {
    githubToken = '';
    localStorage.removeItem('kuechenplaner-github-token');
    localStorage.removeItem('kuechenplaner-gist-token');
    $('#github-token').value = '';
    $('#settings-status').textContent = 'Der gespeicherte GitHub-Token wurde entfernt.';
  });
  $('#copy-family-link').addEventListener('click', () => {
    if (!apiKey && !githubToken) { $('#settings-status').textContent = 'Speichere zuerst einen Groq- oder GitHub-Token.'; return; }
    const url = new URL(location.href);
    const sharedKeys = new URLSearchParams();
    if (apiKey) sharedKeys.set('key', apiKey);
    if (githubToken) sharedKeys.set('gist', githubToken);
    url.hash = sharedKeys.toString();
    copyText(url.href).then(() => { $('#settings-status').textContent = 'Familien-Link kopiert. Achtung: Der Link enthält eingerichtete Schlüssel.'; }).catch(error => { $('#settings-status').textContent = error.message; });
  });
  $('#recipe-close').addEventListener('click', () => $('#recipe-dialog').close());
  $('#bring-close').addEventListener('click', () => $('#bring-dialog').close());
  $('#bring-share').addEventListener('click', shareLiveRecipe);
  $('#bring-whatsapp').addEventListener('click', shareBringOnWhatsApp);

  document.querySelectorAll('[data-preset]').forEach(button => button.addEventListener('click', () => {
    const preset = PRESETS[button.dataset.preset];
    const wasSelected = button.classList.contains('selected');
    const previousPreset = PRESETS[state.settings.preset];
    if (previousPreset) {
      previousPreset.preferences.forEach(preference => {
        removePreferenceText(preference);
        const chip = [...document.querySelectorAll('[data-preference]')].find(item => item.dataset.preference === preference);
        if (chip) chip.classList.remove('selected');
      });
    }
    document.querySelectorAll('[data-preset]').forEach(item => item.classList.toggle('selected', item === button && !wasSelected));
    state.settings.preset = wasSelected ? '' : button.dataset.preset;
    if (wasSelected) {
      saveSettingsFromForm();
      notify(`${preset.label} abgewählt.`);
      return;
    }
    if (preset.equipment) {
      document.querySelectorAll('.equipment').forEach(item => item.classList.toggle('selected', preset.equipment.includes(item.dataset.equipment)));
    }
    preset.preferences.forEach(preference => {
      const chip = [...document.querySelectorAll('[data-preference]')].find(item => item.dataset.preference === preference);
      if (chip) chip.classList.add('selected');
      addPreferenceText(preference);
    });
    if (preset.budget) { $('#budget').value = preset.budget; $('#budget-range').value = preset.budget; }
    saveSettingsFromForm();
    state.settings.preset = button.dataset.preset;
    persist();
    notify(`${preset.label} ausgewählt.`);
  }));
  document.querySelectorAll('.equipment').forEach(button => button.addEventListener('click', () => toggleDevice(button)));
  document.querySelectorAll('.chip').forEach(button => button.addEventListener('click', () => togglePreference(button)));
  document.querySelectorAll('[data-step]').forEach(button => button.addEventListener('click', () => {
    const input = $(`#${button.dataset.step}`);
    input.value = Math.max(Number(input.min), Math.min(Number(input.max), Number(input.value) + Number(button.dataset.delta)));
    saveSettingsFromForm();
  }));
  ['people', 'days', 'store', 'preferences'].forEach(id => $(`#${id}`).addEventListener('change', saveSettingsFromForm));
  $('#add-pantry-item').addEventListener('click', addPantryItem);
  $('#pantry-photo-scan').addEventListener('click', () => {
    if (!apiKey) {
      $('#settings-dialog').showModal();
      $('#settings-status').textContent = 'Bitte hinterlege zuerst deinen Groq-API-Key, um Fotos zu scannen.';
      return;
    }
    $('#pantry-photo-input').click();
  });
  $('#pantry-photo-input').addEventListener('change', scanPantryPhotos);
  document.querySelectorAll('.pantry-entry input').forEach(input => input.addEventListener('keydown', event => {
    if (event.key === 'Enter') {
      event.preventDefault();
      addPantryItem();
    }
  }));
  $('#record-week').addEventListener('click', recordWeekConsumption);
  $('#budget').addEventListener('input', () => {
    $('#budget').value = Math.max(30, Math.min(200, Number($('#budget').value) || 30));
    $('#budget-range').value = $('#budget').value;
    saveSettingsFromForm();
  });
  $('#budget-range').addEventListener('input', () => {
    $('#budget').value = $('#budget-range').value;
    saveSettingsFromForm();
  });

  $('#planner-form').addEventListener('submit', event => {
    event.preventDefault();
    saveSettingsFromForm();
    requestPlan();
  });
  $('#regenerate').addEventListener('click', () => requestPlan());
  document.querySelectorAll('.tab').forEach(button => button.addEventListener('click', () => selectTab(button.dataset.tab)));

  document.body.addEventListener('click', event => {
    if (event.target.closest('[data-clear-plan]')) { clearPlan(); return; }
    const removePantry = event.target.closest('[data-remove-pantry]');
    if (removePantry) { removePantryItem(removePantry.dataset.removePantry); return; }
    const removeDisliked = event.target.closest('[data-remove-disliked]');
    if (removeDisliked) { removeDislikedRecipe(Number(removeDisliked.dataset.removeDisliked)); return; }
    const dislike = event.target.closest('[data-dislike]');
    if (dislike) { dislikeRecipe(dislike.dataset.dislike); return; }
    if (event.target.closest('#pdf-export')) { exportPDF(); return; }
    if (event.target.closest('#shopping-pdf')) { exportPDF({ shoppingOnly: true }); return; }
    if (event.target.closest('#whatsapp-export')) { exportRecipeText(); return; }
    if (event.target.closest('#bring-export')) { sendToBring(); return; }
    const card = event.target.closest('[data-meal-card]');
    if (card && !event.target.closest('button')) { openRecipe(findMeal(card.dataset.mealCard)); return; }
    const favorite = event.target.closest('[data-favorite]');
    if (favorite) { toggleFavorite(favorite.dataset.favorite); return; }
    const recipe = event.target.closest('[data-recipe]');
    if (recipe) { openRecipe(findMeal(recipe.dataset.recipe)); return; }
    const swap = event.target.closest('[data-swap]');
    if (swap) { requestPlan({ swapId: swap.dataset.swap }); return; }
    const add = event.target.closest('[data-add-favorite]');
    if (add) { addFavoriteToPlan(add.dataset.addFavorite); return; }
  });
  document.body.addEventListener('keydown', event => {
    const card = event.target.closest('[data-meal-card]');
    if (card && event.target === card && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault();
      openRecipe(findMeal(card.dataset.mealCard));
    }
  });
  $('#shopping-list').addEventListener('change', event => {
    const checkbox = event.target.closest('[data-shopping-check]');
    if (!checkbox) return;
    const key = checkbox.dataset.shoppingCheck;
    state.checkedItems = checkbox.checked
      ? [...new Set([...state.checkedItems, key])]
      : state.checkedItems.filter(item => item !== key);
    persist();
    renderShoppingList();
  });
  $('#recipe-body').addEventListener('click', event => {
    const button = event.target.closest('[data-favorite]');
    if (button) {
      toggleFavorite(button.dataset.favorite);
      button.textContent = state.favorites.some(meal => meal.id === button.dataset.favorite) ? '❤️ In Favoriten gespeichert' : 'Als Favorit speichern ❤️';
    }
  });
}

function captureSharedKey() {
  if (!location.hash) return;
  try {
    const sharedKeys = new URLSearchParams(location.hash.slice(1));
    const sharedKey = sharedKeys.get('key') || '';
    const sharedGitHubToken = sharedKeys.get('gist') || sharedKeys.get('github') || '';
    let imported = false;
    if (sharedKey) {
      apiKey = sharedKey;
      localStorage.setItem('kuechenplaner-groq-key', sharedKey);
      clearPlanNotice();
      imported = true;
    }
    if (sharedGitHubToken) {
      githubToken = sharedGitHubToken;
      localStorage.setItem('kuechenplaner-github-token', sharedGitHubToken);
      localStorage.removeItem('kuechenplaner-gist-token');
      $('#github-token').value = sharedGitHubToken;
      imported = true;
    }
    if (!imported) return;
    notify(sharedKey && sharedGitHubToken
      ? 'Groq- und GitHub-Token aus dem Familien-Link gespeichert.'
      : sharedKey ? 'Groq-Key aus dem Familien-Link gespeichert.' : 'GitHub-Token aus dem Familien-Link gespeichert.');
  } catch (error) {
    console.error('Die Schlüssel im Link konnten nicht verarbeitet werden.', error);
    showPlanNotice('Die Schlüssel im Familien-Link konnten nicht gelesen werden.');
  } finally {
    if (location.hash.includes('key=') || location.hash.includes('gist=')) {
      history.replaceState(null, '', `${location.pathname}${location.search}`);
    }
  }
}

try {
  initializeSettings();
  setupEvents();
  renderFavorites();
  renderPlan();
  captureSharedKey();
  selectTab('plan');
} catch (error) {
  showStartupError(error);
}

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(error => console.error('Der Offline-Modus konnte nicht aktiviert werden.', error)));
}
