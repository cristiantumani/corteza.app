/**
 * Fake data for preview.js: what each page's API calls return, in the shapes the real routes send.
 * Everything here is invented (no real meetings, people or companies). Edit freely to preview a state:
 * an empty workspace, a long title, an overdue item, an admin vs a member.
 */

const now = Date.now();
const iso = msAgo => new Date(now - msAgo).toISOString();
const day = 24 * 3600 * 1000;
const date = daysFromNow => new Date(now + daysFromNow * day).toISOString().slice(0, 10);

const user = {
  user_id: 'U1', user_name: 'Ana Rojas', email: 'ana@acme.example', workspace_id: 'W1', workspace_name: 'Acme',
  is_admin: true, onboarding_seen: true, timezone: 'America/Santiago'
};

const spaces = [
  { space_id: 'sp1', name: 'Personal', settings: { icon: '👤' }, is_default: true, visibility: 'private', decision_count: 6, can_create: true, can_modify: true, role: 'owner' }
];

const people = [
  { user_id: 'U1', name: 'Ana Rojas', email: 'ana@acme.example' },
  { user_id: 'U2', name: 'Bruno Díaz', email: 'bruno@acme.example' },
  { user_id: 'U3', name: 'Carla Méndez', email: 'carla@acme.example' }
];

const meet = title => ({ type: 'google_meet', title, url: 'https://meet.google.com/abc-defg-hij', external_id: `conferenceRecords/${title.length}` });

const decisions = [
  { id: 101, type: 'decision', text: 'Lanzar el plan anual con 20% de descuento a partir del 1 de noviembre', rationale: 'El 60% de los clientes pidió pago anual en las entrevistas', evidence_quote: 'Si lo dejamos en 20% seguimos sobre el margen objetivo', owner_name: 'Bruno Díaz', owner_user_id: 'U2', capture: 'ai', review_status: null, creator: 'Ana Rojas', user_id: 'U1', space_id: 'sp1', space_name: 'Personal', tags: ['pricing'], timestamp: iso(2 * 3600 * 1000), source_details: meet('Planificación comercial Q4'), topic_id: 'top_9c1a2b7e', topic: 'Plan anual' },
  { id: 102, type: 'open_question', text: '¿Quién aprueba descuentos mayores al 30% para clientes enterprise?', capture: 'ai', review_status: null, creator: 'Ana Rojas', user_id: 'U1', space_id: 'sp1', space_name: 'Personal', tags: ['pricing'], timestamp: iso(2 * 3600 * 1000), source_details: meet('Planificación comercial Q4'), topic_id: 'top_9c1a2b7e', topic: 'Plan anual' },
  { id: 103, type: 'risk', text: 'El proveedor de pagos podría no soportar cobro anual antes de noviembre', raised_by: 'Carla Méndez', capture: 'ai', review_status: 'confirmed', creator: 'Ana Rojas', user_id: 'U1', space_id: 'sp1', space_name: 'Personal', tags: ['pagos'], timestamp: iso(2 * 3600 * 1000), source_details: meet('Planificación comercial Q4'), topic_id: 'top_9c1a2b7e', topic: 'Plan anual' },
  { id: 104, type: 'decision', text: 'Mover la reunión semanal de operaciones a los martes 9:30', capture: 'ai', review_status: 'confirmed', creator: 'Ana Rojas', user_id: 'U1', space_id: 'sp1', space_name: 'Personal', tags: [], timestamp: iso(26 * 3600 * 1000), source_details: meet('Weekly Ops') },
  { id: 105, type: 'decision', text: 'Usar Linear como única herramienta de seguimiento del equipo de producto y dejar de usar la planilla compartida', rationale: 'Hoy hay tareas duplicadas en dos lugares', capture: 'manual', creator: 'Ana Rojas', user_id: 'U1', space_id: 'sp1', space_name: 'Personal', tags: ['producto', 'herramientas'], timestamp: iso(3 * day) },
  { id: 106, type: 'risk', text: 'La migración de datos de clientes antiguos puede tomar más de dos semanas', capture: 'ai', review_status: 'confirmed', creator: 'Ana Rojas', user_id: 'U1', space_id: 'sp1', space_name: 'Personal', tags: [], timestamp: iso(5 * day), source_details: meet('Revisión técnica') }
];

const actionItems = [
  { item_id: 'a1', text: 'Preparar la página de precios con el plan anual', status: 'open', due_date: date(5), owners: [{ user_id: 'U1', name: 'Ana Rojas' }], owner_ids: ['U1'], decision_id: 101, rationale: 'Necesaria antes del lanzamiento', evidence_quote: 'Ana, ¿te encargas de la página?', source: meet('Planificación comercial Q4'), created_by: { user_id: 'U1', name: 'Ana Rojas' }, thread: { topic_id: 'top_9c1a2b7e', topic: 'Plan anual', open_question: '¿Quién aprueba descuentos mayores al 30% para clientes enterprise?' } },
  { item_id: 'a2', text: 'Confirmar con el proveedor de pagos si soporta cobro anual', status: 'open', due_date: date(-2), owners: [{ user_id: 'U2', name: 'Bruno Díaz' }, { user_id: 'U1', name: 'Ana Rojas' }], owner_ids: ['U2', 'U1'], source: meet('Planificación comercial Q4'), created_by: { user_id: 'U2', name: 'Bruno Díaz' }, unseen: true },
  // Sensitive (core/privacy/sensitive): only Ana sees it; Bruno keeps his name on it, not access
  { item_id: 'a5', text: 'Citar a Rocha para conversar sobre su desempeño y continuidad', status: 'open', due_date: date(2), owners: [{ user_id: 'U1', name: 'Ana Rojas' }], owner_ids: ['U1'], sensitive: true, private_to: 'U1', source: meet('1:1 Ana / Bruno'), created_by: { user_id: 'U1', name: 'Ana Rojas' } },
  { item_id: 'a3', text: 'Enviar el resumen de la revisión técnica al equipo', status: 'open', due_date: null, owners: [], owner_ids: [], source: meet('Revisión técnica'), created_by: { user_id: 'U1', name: 'Ana Rojas' } },
  { item_id: 'a4', text: 'Actualizar el calendario de la reunión semanal', status: 'done', due_date: date(-1), completed_at: iso(day), owners: [{ user_id: 'U1', name: 'Ana Rojas' }], owner_ids: ['U1'], source: meet('Weekly Ops'), created_by: { user_id: 'U1', name: 'Ana Rojas' } }
];

// Questions & risks (GET /api/questions-risks): each with its thread (`linked`) and status line (`status`)
const linkedAction = item => ({ item_id: item.item_id, text: item.text, owners: item.owners.map(o => ({ name: o.name })), mine: item.owner_ids.includes('U1'), due_date: item.due_date, status: item.status, can_edit: true });
const linkedOutcome = id => { const d = decisions.find(x => x.id === id); return { id, type: d.type, text: d.text, resolution_status: 'open', timestamp: d.timestamp, can_edit: true }; };
const nextStep = (item, overdue) => ({ item_id: item.item_id, text: item.text, owner: item.owners[0].name, mine: item.owner_ids[0] === 'U1', due_date: item.due_date, overdue });
const THREAD_EXTRAS = {
  102: { timestamp: iso(12 * day), status: { age_days: 12, in_thread: true, next_step: nextStep(actionItems[0], false), may_answer: 1 },
    linked: { outcomes: [linkedOutcome(101), linkedOutcome(103)], actions: [linkedAction(actionItems[0])] } },
  103: { timestamp: iso(12 * day), status: { age_days: 12, in_thread: true, next_step: nextStep(actionItems[1], true), may_answer: 1 },
    linked: { outcomes: [linkedOutcome(101), linkedOutcome(102)], actions: [linkedAction(actionItems[0])] } },
  106: { topic_id: 'top_4d5e6f70', topic: 'Migración de clientes', status: { age_days: 5, in_thread: true, next_step: null, may_answer: 0 },
    linked: { outcomes: [], actions: [{ ...linkedAction(actionItems[4]), text: 'Estimar el volumen de datos a migrar' }] } }
};
const questionsRisks = decisions
  .filter(d => d.type === 'open_question' || d.type === 'risk')
  .map(d => ({ ...d, resolution_status: 'open', can_edit: true, linked: { outcomes: [], actions: [] }, ...(THREAD_EXTRAS[d.id] || {}) }));

// The thread view (GET /api/threads/top_9c1a2b7e): the "Plan anual" story across three meetings
const pricingThread = {
  success: true, topic_id: 'top_9c1a2b7e', topic: 'Plan anual',
  summary: { open_questions: 1, risks: 1, next_steps: 2, overdue: 1, last_activity: iso(2 * 3600 * 1000) },
  meetings: [
    { title: 'Revisión de precios', date: iso(21 * day), items: [
      { kind: 'decision', id: 72, type: 'open_question', text: '¿Ofrecemos un plan anual con descuento este trimestre?', resolution_status: 'resolved', resolution_note: 'Answered by the decision: Lanzar el plan anual con 20% de descuento a partir del 1 de noviembre (Planificación comercial Q4)', answered_by: 101, resolved_by: { name: 'Ana Rojas' }, owner_name: null, date: iso(21 * day), can_edit: true },
      { kind: 'action_item', id: 'ai_old_1', item_id: 'ai_old_1', type: 'action_item', text: 'Proponer el precio del plan anual', owners: [{ name: 'Bruno Díaz' }], due_date: date(-7), status: 'done', date: iso(21 * day), can_edit: true }
    ] },
    { title: 'Planificación comercial Q4', date: iso(12 * day), items: [
      { kind: 'decision', id: 102, type: 'open_question', text: '¿Quién aprueba descuentos mayores al 30% para clientes enterprise?', resolution_status: 'open', owner_name: 'Carla Méndez', date: iso(12 * day), can_edit: true,
        status: { age_days: 12, in_thread: true, next_step: nextStep(actionItems[1], true), may_answer: 1 } },
      { kind: 'decision', id: 103, type: 'risk', text: 'El proveedor de pagos podría no soportar cobro anual antes de noviembre', resolution_status: 'open', date: iso(12 * day), can_edit: true,
        status: { age_days: 12, in_thread: true, next_step: nextStep(actionItems[1], true), may_answer: 1 } },
      { kind: 'action_item', id: 'a2', item_id: 'a2', type: 'action_item', text: 'Confirmar con el proveedor de pagos si soporta cobro anual', owners: [{ name: 'Bruno Díaz' }, { name: 'Ana Rojas' }], due_date: date(-2), status: 'open', date: iso(12 * day), can_edit: true }
    ] },
    { title: 'Weekly Product Led Growth', date: iso(2 * 3600 * 1000), items: [
      { kind: 'decision', id: 101, type: 'decision', text: 'Lanzar el plan anual con 20% de descuento a partir del 1 de noviembre', owner_name: 'Bruno Díaz', date: iso(2 * 3600 * 1000), can_edit: true },
      { kind: 'action_item', id: 'a1', item_id: 'a1', type: 'action_item', text: 'Preparar la página de precios con el plan anual', owners: [{ name: 'Ana Rojas' }], due_date: date(5), status: 'open', date: iso(2 * 3600 * 1000), can_edit: true }
    ] }
  ]
};

const google = {
  success: true, configured: true, connected: true, active_import: null, import_max_days: 90, status: 'active',
  needs_reconsent: false, calendar_connected: false, google_email: user.email, connected_at: iso(20 * day),
  last_polled_at: iso(4 * 60 * 1000), last_error: null, meetings_processed: 12, decisions_captured: 43,
  outcomes_by_type: { decision: 31, open_question: 7, risk: 5 },
  settings: { auto_capture: true, space_id: 'sp1', output_language: 'auto', skip_one_on_ones: true },
  health: { last_read_at: iso(2 * 3600 * 1000), failed_today: 0 },
  recent_meetings: [
    { title: 'Planificación comercial Q4', status: 'completed', decisions_created: 3, outcomes_by_type: { decision: 1, open_question: 1, risk: 1 }, action_items_created: 2, updated_at: iso(2 * 3600 * 1000) },
    { title: 'Ana / Bruno', status: 'skipped', skip_reason: 'one_on_one', updated_at: iso(5 * 3600 * 1000) },
    { title: 'Weekly Ops', status: 'completed', decisions_created: 1, outcomes_by_type: { decision: 1 }, action_items_created: 1, updated_at: iso(26 * 3600 * 1000) }
  ]
};

/**
 * GET responses by path (no query string). A function receives the request.
 * Paths not listed here answer { success: true } and are reported as "unmocked" by preview.js.
 */
// Earlier items the first outcome to review may close (GET /api/home review[0].may_close, GET /api/decisions/101/links)
const mayClose = [
  // Decisions revisited: an earlier decision this one changes, and one it repeats
  { kind: 'decision', id: 64, relation: 'changes', type: 'decision', text: 'El plan anual sale con 10% de descuento', meeting: 'Revisión de precios', date: date(-35), owners: [], due_date: null, reason: 'El descuento pasa de 10% a 20%.' },
  { kind: 'decision', id: 58, relation: 'repeats', type: 'decision', text: 'Mantenemos el plan mensual sin cambios', meeting: 'Weekly Ops', date: date(-28), owners: [], due_date: null, reason: 'Se vuelve a decidir lo mismo.' },
  { kind: 'decision', id: 72, relation: 'answers', type: 'open_question', text: '¿Ofrecemos un plan anual con descuento este trimestre?', meeting: 'Revisión de precios', date: date(-21), owners: [], due_date: null, reason: 'La decisión fija el plan anual con 20% de descuento.' },
  { kind: 'action_item', id: 'ai_old_1', relation: 'completes', type: 'action_item', text: 'Proponer el precio del plan anual', meeting: 'Revisión de precios', date: date(-21), owners: ['Bruno Díaz'], due_date: date(-7), reason: 'El precio quedó decidido: 20% de descuento.' }
];

const routes = {
  'GET /auth/me': { authenticated: true, user },
  'GET /api/spaces': { success: true, spaces },
  'GET /api/people': { success: true, people },
  'GET /api/decisions': req => {
    const types = typeof req.query.type === 'string' ? req.query.type.split(',') : null;
    const list = decisions.filter(d => !types || types.includes(d.type));
    return { decisions: list, pagination: { total: list.length, page: 1, pages: 1, limit: 50 } };
  },
  'GET /api/stats': { total: decisions.length, byType: { decision: 3, open_question: 1, risk: 2 }, byCategory: {}, lastWeek: 4 },
  'GET /api/action-items': req => {
    if (req.query.decision_id) return { success: true, items: actionItems.filter(i => String(i.decision_id) === req.query.decision_id), user_id: 'U1' };
    const status = req.query.status || 'open';
    const matches = i => status === 'all' || i.status === status || (status === 'resolved' && (i.status === 'done' || i.status === 'cancelled'));
    return { success: true, items: actionItems.filter(matches), user_id: 'U1' };
  },
  // Edit or mark done (Action items page): the item with the changes applied
  'PATCH /api/action-items/a1': req => {
    const item = actionItems[0];
    // eslint-disable-next-line no-unused-vars
    const { owner_ids: ownerIds, keep_owner_names: keepNames, ...changes } = req.body || {};
    const owners = ownerIds ? people.filter(p => ownerIds.includes(p.user_id)).map(p => ({ user_id: p.user_id, name: p.name })) : item.owners;
    // Closing the loop (close-loop.js): done offers its question and risk, cancelled warns the question is left alone
    const related = [{ id: 21, type: 'open_question', text: '¿Ofrecemos un plan anual con descuento este trimestre?' }, { id: 22, type: 'risk', text: 'El margen queda bajo el objetivo con un 20% de descuento' }];
    const opened = item.status === 'open';
    return {
      success: true, item: { ...item, ...changes, owners, owner_ids: owners.map(o => o.user_id) }, viewer_id: 'U1',
      may_resolve: opened && changes.status === 'done' ? related : [], orphaned: opened && changes.status === 'cancelled' ? related.slice(0, 1) : []
    };
  },
  'GET /api/action-items/from-colleagues': { success: true, count: 1, from: [{ name: 'Bruno Díaz', count: 1 }] },
  'PUT /api/sensitive': { success: true, decisions: 1, action_items: 1 },
  'GET /api/questions-risks': req => {
    const type = req.query.type || 'all';
    const items = questionsRisks.filter(i => type === 'all' || i.type === type);
    return { success: true, items, counts: { all: questionsRisks.length, open_question: 1, risk: 2 } };
  },
  // Decide and close: typing "Decidimos no ir por ISO 27001 por ahora" on Search or Home
  'POST /api/decide/preview': () => ({
    success: true, is_decision: true, decision: 'No vamos por la certificación ISO 27001 por ahora.',
    items: [
      { kind: 'decision', id: 701, type: 'open_question', text: '¿Vamos por ISO 27001 este año?', meeting: 'Weekly Product Led Growth', date: '2026-09-18T15:00:00Z', owners: ['Jess Romero'], due_date: null, relation: 'answers', confidence: 'high', reason: 'La respuesta es no, por ahora.', can_close: true },
      { kind: 'decision', id: 702, type: 'risk', text: 'Perder deals enterprise que exigen ISO 27001', meeting: 'Planificación comercial Q4', date: '2026-09-25T14:00:00Z', owners: [], due_date: null, relation: 'drops', confidence: 'high', reason: 'Se acepta el riesgo al no certificarse.', can_close: true },
      { kind: 'action_item', id: 'a9', type: 'action_item', text: 'Cotizar auditores para ISO 27001', meeting: 'Weekly Product Led Growth', date: '2026-09-18T15:00:00Z', owners: ['Ana López'], due_date: '2026-10-15', relation: 'drops', confidence: 'high', reason: 'Ya no hace falta cotizar.', can_close: true },
      { kind: 'action_item', id: 'a10', type: 'action_item', text: 'Preparar políticas de seguridad para la auditoría', meeting: 'Seguridad mensual', date: '2026-09-30T13:00:00Z', owners: ['Bruno Díaz'], due_date: null, relation: 'drops', confidence: 'low', reason: 'Podría seguir siendo útil sin la certificación.', can_close: false }
    ],
    related: [
      { kind: 'action_item', id: 'a11', type: 'action_item', text: 'Revisar la política de contraseñas', meeting: 'Seguridad mensual', date: '2026-09-30T13:00:00Z', owners: ['Bruno Díaz'], due_date: null, relation: 'none', confidence: 'low', reason: null, can_close: true }
    ]
  }),
  'POST /api/decide': req => ({
    success: true,
    decision: { id: 990, type: 'decision', text: (req.body && req.body.text) || 'No vamos por ISO 27001', timestamp: new Date().toISOString(), source_details: { type: 'dashboard', via: 'decide' } },
    closed: ((req.body && req.body.close) || []).map(c => ({ kind: c.kind, id: c.id }))
  }),
  'POST /api/decide/990/undo': { success: true, reopened: 3 },
  // Prepare your day (GET /api/home/today): times relative to now so "in 40 min" shows
  'GET /api/home/today': () => {
    const at = minutes => new Date(Date.now() + minutes * 60000).toISOString();
    const daysAgo = days => new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);
    return {
      success: true, status: 'ok',
      meetings: [
        {
          start: at(40), end: at(100), title: 'Weekly Product Led Growth', people: ['Bruno Díaz', 'Jess Romero', 'Nico Paz'], kind: 'series', last_met: at(-7 * 24 * 60),
          items: [
            { item_id: 'a1', text: 'Definir el precio de la API para clientes enterprise', due_date: daysAgo(3), mine: true, owner: null },
            { item_id: 'a2', text: 'Hablar con 3 clientes sobre el plan anual', due_date: null, mine: false, owner: 'Bruno Díaz' }
          ],
          suggested: false, more: 2, overdue: 1,
          questions: [
            { type: 'open_question', text: '¿Cobramos por la API o la incluimos en el plan Business?', owner: 'Jess Romero' },
            { type: 'risk', text: 'Clientes actuales se van con el cambio de precio', owner: null }
          ],
          closed: [{ type: 'action_item', text: 'Proponer el plan anual con 20% de descuento', owner: 'Bruno Díaz' }]
        },
        {
          start: at(180), end: at(210), title: '1:1 Cristopher / Ana', people: ['Cristopher Duarte'], kind: 'new', last_met: null,
          items: [{ item_id: 'a3', text: 'Revisar la propuesta de onboarding de Cristopher', due_date: null, mine: true, owner: null }],
          suggested: true, more: 0, overdue: 0, questions: [], closed: []
        },
        { start: at(300), end: at(345), title: 'Entrevista candidato Senior Backend', people: ['Laura Gómez'], kind: 'new', last_met: null, items: [], suggested: false, more: 0, overdue: 0, questions: [], closed: [] },
        {
          start: at(360), end: at(420), title: 'Planificación comercial Q4', people: ['Bruno Díaz', 'Marta Ruiz'], kind: 'series', last_met: at(-14 * 24 * 60),
          items: [], suggested: false, more: 0, overdue: 0, questions: [],
          closed: [{ type: 'open_question', text: '¿Lanzamos el plan anual este trimestre?', owner: 'Ana López' }]
        },
        { start: at(420), end: at(450), title: 'Demo con cliente Acme Retail', people: ['Pedro Soto', 'Bruno Díaz'], kind: 'new', last_met: null, items: [], suggested: false, more: 0, overdue: 0, questions: [], closed: [] }
      ]
    };
  },
  'GET /api/home': req => {
    const pending = decisions.filter(d => d.capture === 'ai' && !d.review_status);
    const open = actionItems.filter(i => i.status === 'open');
    const todayStr = date(0);
    return {
      success: true,
      since: iso(day),
      summary: {
        new_outcomes: 3, meetings: 1, overdue: open.filter(i => i.due_date && i.due_date < todayStr).length,
        due_today: 0, open_action_items: open.length, to_review: pending.length, open_questions: 1, open_risks: 2, new_questions: 1, new_risks: 1
      },
      // The morning partner's line (src/core/home/headline.js), Sarcastic, in the page's language
      headline: require('../../../../src/core/home/headline').buildHeadline({
        voiceName: 'sarcastic', lang: process.argv.includes('es') ? 'es' : 'en', // the preview's --lang
        owned: open.map(i => ({ ...i, new_from_colleague: !!i.unseen })), today: todayStr, seed: 'U1:preview'
      }),
      owe: open.map(i => ({ item_id: i.item_id, text: i.text, due_date: i.due_date, owners: i.owners, source: i.source, new_from_colleague: !!i.unseen })),
      open: questionsRisks,
      decided: decisions.filter(d => d.type === 'decision' && (d.capture !== 'ai' || d.review_status === 'confirmed')),
      // The first one closes earlier items on the same subject (cross-meeting links)
      review: pending.map((d, i) => ({ ...d, may_close: i === 0 ? mayClose : [] }))
    };
  },
  'GET /api/decisions/101/links': () => ({ success: true, may_close: mayClose, can_close: true }),
  'GET /api/integrations/google': google,
  'GET /api/integrations/google/meetings': { success: true, meetings: [], truncated: false },
  'GET /api/ai-context': {
    success: true, can_edit_company: true,
    company: { description: 'Acme vende software de facturación a pymes en Chile y Perú.', glossary: 'MRR: ingreso mensual recurrente', documents: [
      { doc_id: 'ctxdoc_1', name: 'Glosario comercial', chars: 4210, truncated: false, preview: 'MRR: ingreso mensual recurrente…', from_drive: true },
      { doc_id: 'ctxdoc_2', name: 'organigrama.pdf', chars: 1880, truncated: false, preview: 'Ana Rojas: operaciones…', from_drive: false }
    ] },
    // Add from Google Drive: the page loads Google's scripts (blocked here, so the button says it's still loading)
    drive: { client_id: 'preview.apps.googleusercontent.com', api_key: 'preview-key', app_id: '123', mime_types: ['application/vnd.google-apps.document'] },
    personal: { role: 'Head of Operations', focus: 'Lanzamiento del plan anual', glossary: '' },
    limits: { description: 4000, glossary: 8000, role: 300, focus: 1500, documentName: 120, documentText: 20000, documentsText: 40000, documents: 5 }
  },
  'GET /api/onboarding': { success: true, seen: true, is_admin: true },
  'GET /api/invites': { success: true, invites: [] },
  'GET /api/workspace-admins': { success: true, admins: [{ user_id: 'U1', user_name: 'Ana Rojas' }] },
  'GET /api/ai/pending-suggestions': { success: true, suggestions: [] },
  'GET /api/me/timezone': { success: true, timezone: user.timezone, automatic: true },
  'GET /api/me/language': { success: true, language: 'en', chosen: null },
  'GET /api/ai-assistants': { success: true, enabled: true, is_admin: true, mcp_url: 'https://app.corteza.app/mcp', assistants: [{ grant_id: 'grant_demo', client_name: 'Claude', connected_at: '2026-10-20T10:00:00Z', last_used_at: '2026-10-24T09:12:00Z' }] },
  'GET /api/me/digest-voice': {
    success: true, voice: 'sarcastic', chosen: null, default_voice: 'sarcastic', workspace_enabled: true, is_admin: true,
    voices: ['classic', 'sergeant', 'sarcastic'],
    samples: require('../../../../src/core/digest/voice').SAMPLES.en
  },
  'PUT /api/me/digest-voice': req => ({
    success: true, voice: req.body.voice, chosen: req.body.voice, default_voice: 'sarcastic', workspace_enabled: true,
    voices: ['classic', 'sergeant', 'sarcastic'], samples: require('../../../../src/core/digest/voice').SAMPLES.en
  }),
  'POST /api/semantic-search': {
    success: true,
    response: 'Se decidió lanzar el plan anual con 20% de descuento desde el 1 de noviembre. Bruno es responsable, y falta confirmar que el proveedor de pagos soporte cobro anual.',
    decisions: decisions.slice(0, 4),
    used_ids: [101, 103],
    action_items: actionItems.slice(0, 2)
  },
  'POST /api/me/timezone': { success: true },
  'POST /api/questions-risks/103/resolve': req => ({
    success: true, resolution_status: 'resolved', resolution_note: (req.body && req.body.note) || null,
    resolved_by: { user_id: user.user_id, name: user.user_name }, resolved_at: new Date().toISOString(), linked_risks: []
  }),
  'POST /api/questions-risks/103/reopen': { success: true, resolution_status: 'open', resolution_note: null, resolved_by: null, resolved_at: null },
  'POST /api/action-items/from-colleagues/seen': { success: true, seen: 1 },
  'GET /api/threads/top_9c1a2b7e': pricingThread,
  // Home → Meetings (GET /api/meetings, GET /api/meetings/outcomes)
  'GET /api/meetings': () => ({
    success: true, next_before: iso(20 * day),
    meetings: [
      { id: 'conferenceRecords/q4', kind: 'meeting', title: 'Planificación comercial Q4', occurred_at: iso(2 * 3600 * 1000), status: 'completed', skip_reason: null, can_capture: false, url: 'https://meet.google.com/abc-defg-hij', counts: { decision: 1, action_item: 2, open_question: 1, risk: 1 }, to_review: 2 },
      { id: 'conferenceRecords/1on1', kind: 'meeting', title: 'Ana / Bruno', occurred_at: iso(5 * 3600 * 1000), status: 'skipped', skip_reason: 'one_on_one', can_capture: true, url: null, counts: { decision: 0, action_item: 0, open_question: 0, risk: 0 }, to_review: 0 },
      { id: 'conferenceRecords/ops', kind: 'meeting', title: 'Weekly Ops', occurred_at: iso(26 * 3600 * 1000), status: 'completed', skip_reason: null, can_capture: false, url: null, counts: { decision: 1, action_item: 1, open_question: 0, risk: 0 }, to_review: 0 },
      { id: 'manual:' + date(-1), kind: 'manual', title: null, occurred_at: new Date(date(-1) + 'T00:00:00Z').toISOString(), status: 'completed', skip_reason: null, can_capture: false, url: null, counts: { decision: 1, action_item: 0, open_question: 0, risk: 0 }, to_review: 0 },
      { id: 'conferenceRecords/tech', kind: 'meeting', title: 'Revisión técnica', occurred_at: iso(5 * day), status: 'failed', skip_reason: null, can_capture: true, url: null, counts: { decision: 0, action_item: 0, open_question: 0, risk: 0 }, to_review: 0 }
    ]
  }),
  'GET /api/meetings/outcomes': () => ({
    success: true,
    outcomes: decisions.filter(d => [101, 102, 103].includes(d.id)).map(d => ({ ...d, resolution_status: d.type === 'decision' ? undefined : 'open', can_review: d.review_status !== 'confirmed' })),
    action_items: actionItems.slice(0, 2).map(a => ({ item_id: a.item_id, text: a.text, owners: a.owners.map(o => ({ name: o.name })), due_date: a.due_date, status: a.status }))
  })
};

module.exports = { user, spaces, routes };
