/**
 * Workspace members to pick owners from (GET /api/people), loaded once per page.
 * Used by inline-edit.js (decision owner), decision-actions.js and the Log modal (action item owners).
 */
(function() {
  'use strict';

  let request = null;

  function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
  }

  /** @returns {Promise<Array<{user_id: string, name: string, email: string|null}>>} */
  function load() {
    if (!request) {
      request = fetch('/api/people', { credentials: 'include' })
        .then(response => (response.ok ? response.json() : { people: [] }))
        .then(data => data.people || [])
        .catch(() => {
          request = null; // try again next time
          return [];
        });
    }
    return request;
  }

  /**
   * Owner picker: chosen people as removable chips, a "+ Add owner…" select of members, and
   * "Someone without Corteza": a name typed in, kept as an owner with no account
   * (docs/specs/2026-12-owners-without-corteza.md). Styled by the decision-action-* classes.
   * @param {HTMLElement} root - emptied and filled with the picker
   * @param {Array<{user_id: string, name: string}>} people
   * @param {string[]} [initial] - user_ids chosen from the start
   * @returns {{ selected: () => string[], names: () => string[] }} member ids, and names of people without Corteza
   */
  function ownerPicker(root, people, initial = []) {
    const t = window.t || (key => key); // public/scripts/i18n.js
    const chosen = initial.filter(id => people.some(person => person.user_id === id));
    const names = [];
    const norm = value => String(value).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();
    root.innerHTML = `
      <div class="decision-action-chips"></div>
      <select class="inline-edit-input" aria-label="${escapeHtml(t('actions.addOwner'))}">
        <option value="">+ ${escapeHtml(t('actions.addOwner'))}…</option>
        ${people.map(person => `<option value="${escapeHtml(person.user_id)}">${escapeHtml(person.name)}</option>`).join('')}
      </select>
      <div class="flex items-center gap-2 mt-1">
        <input type="text" class="inline-edit-input flex-1 min-w-0" maxlength="80" data-other-name
          placeholder="${escapeHtml(t('actions.otherOwner.placeholder'))}" aria-label="${escapeHtml(t('actions.otherOwner.label'))}">
        <button type="button" class="text-sm font-semibold text-primary hover:underline px-1" data-add-other>${escapeHtml(t('actions.otherOwner.add'))}</button>
      </div>`;
    const chips = root.querySelector('.decision-action-chips');
    const select = root.querySelector('select');
    const input = root.querySelector('[data-other-name]');
    const render = () => {
      chips.innerHTML = chosen.map(id => {
        const person = people.find(p => p.user_id === id);
        return `<span class="tag decision-action-chip">${escapeHtml(person ? person.name : id)} <button type="button" data-remove="${escapeHtml(id)}" aria-label="${escapeHtml(t('common.remove'))}">×</button></span>`;
      }).join('') + names.map((name, i) => `<span class="tag decision-action-chip" title="${escapeHtml(t('actions.otherOwner.title'))}">${escapeHtml(name)} <button type="button" data-remove-name="${i}" aria-label="${escapeHtml(t('common.remove'))}">×</button></span>`).join('');
      for (const option of select.options) option.hidden = option.disabled = !!option.value && chosen.includes(option.value);
    };
    const addName = () => {
      const name = input.value.replace(/\s+/g, ' ').trim().slice(0, 80);
      input.value = '';
      if (!name) return;
      // A member's name picks the member; anyone else is kept by name
      const member = people.find(person => norm(person.name) === norm(name));
      if (member) {
        if (!chosen.includes(member.user_id)) chosen.push(member.user_id);
      } else if (!names.some(existing => norm(existing) === norm(name))) {
        names.push(name);
      }
      render();
    };
    select.addEventListener('change', () => {
      if (select.value && !chosen.includes(select.value)) chosen.push(select.value);
      select.value = '';
      render();
    });
    input.addEventListener('keydown', event => {
      if (event.key !== 'Enter') return;
      event.preventDefault(); // don't submit the form
      event.stopPropagation();
      addName();
    });
    root.querySelector('[data-add-other]').addEventListener('click', addName);
    chips.addEventListener('click', event => {
      const data = event.target.dataset || {};
      if (data.remove) chosen.splice(chosen.indexOf(data.remove), 1);
      else if (data.removeName !== undefined) names.splice(Number(data.removeName), 1);
      else return;
      render();
    });
    render();
    // A name typed but not added yet still counts when the form is saved
    return { selected: () => chosen.slice(), names: () => { if (input.value.trim()) addName(); return names.slice(); } };
  }

  window.CortezaPeople = { load, ownerPicker };
})();
