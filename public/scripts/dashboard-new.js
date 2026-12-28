// Dashboard rendering for new Tailwind design
// This extends dashboard.js with new UI rendering

(function() {
  'use strict';

  console.log('📱 New dashboard UI loaded');

  // Store decisions for rendering
  let allDecisionsForRender = [];

  const t = window.t || (key => key); // public/scripts/i18n.js
  const locale = (window.CortezaI18n && window.CortezaI18n.locale) || 'en-US';
  const MAIN_TYPES = ['decision', 'action_item', 'open_question', 'risk'];
  const typeLabel = type => (MAIN_TYPES.includes(type) || ['context', 'explanation', 'learning', 'assumption'].includes(type) ? t(`types.${type}`) : type);

  // Override renderDecisions to use new card design
  // Wait a tick to ensure dashboard.js has exposed window.renderDecisions
  setTimeout(() => {
    console.log('🔄 Overriding renderDecisions with new card design');
    const originalRenderDecisions = window.renderDecisions;
    window.renderDecisions = function(decisions) {
      console.log('📋 Rendering decisions in new card format:', decisions ? decisions.length : 0);
      allDecisionsForRender = decisions || [];

      // Call original if it exists and table exists (for compatibility)
      if (originalRenderDecisions && document.getElementById('decisions-body')) {
        originalRenderDecisions(decisions);
      }

      // Render new card design
      renderNewDesignCards(allDecisionsForRender);
    };

    // Trigger initial render if decisions already loaded
    if (window.allDecisions && window.allDecisions.length > 0) {
      console.log('📋 Found existing decisions, rendering now');
      window.renderDecisions(window.allDecisions);
    }
  }, 100);

  function renderNewDesignCards(decisions) {
    const container = document.getElementById('decisions-cards');
    const countElement = document.getElementById('decisions-count');
    const emptyState = document.getElementById('empty-state');

    if (!container) return;

    // Title and count follow the type filter: "Recent decisions · 12 decisions", "Recent outcomes · 20 outcomes"
    const typeFilter = document.getElementById('type-filter');
    const filter = (typeFilter && typeFilter.value) || 'all';
    const titleElement = document.getElementById('outcomes-title');
    if (titleElement) titleElement.textContent = t(`outcomes.recent.${filter}`);
    const count = decisions.length;
    if (countElement) {
      const countType = filter === 'all' ? 'outcome' : (MAIN_TYPES.includes(filter) ? filter : 'other');
      countElement.textContent = t(`outcomeCounts.${countType}`, { count });
    }
    const emptyTitle = document.getElementById('empty-state-title');
    if (emptyTitle) emptyTitle.textContent = t('outcomes.empty.title');

    // Clear container
    container.innerHTML = '';

    // Show/hide empty state
    if (decisions.length === 0) {
      if (emptyState) emptyState.classList.remove('hidden');
      container.classList.add('hidden');
      return;
    }

    if (emptyState) emptyState.classList.add('hidden');
    container.classList.remove('hidden');

    // Render each decision as a card using DocumentFragment for better performance
    const fragment = document.createDocumentFragment();
    decisions.forEach((decision, index) => {
      const card = createDecisionCard(decision, index);
      fragment.appendChild(card);
    });
    container.appendChild(fragment);  // Single reflow instead of N reflows
  }

  function createDecisionCard(decision, index) {
    const card = document.createElement('div');
    card.className = 'bg-surface-container-lowest border border-outline-variant rounded-xl p-6 shadow-sm hover:shadow-md transition-all group cursor-pointer';
    card.dataset.decisionId = decision.id;
    card.dataset.index = index;

    // Format date
    const date = new Date(decision.timestamp);
    const dateStr = formatDate(date);

    // Check permissions
    const isOwnDecision = decision.user_id === (window.currentUser && window.currentUser.user_id);
    const canModify = window.isCurrentUserAdmin || isOwnDecision;

    // Get user name (try user_name first, then creator as fallback)
    const userName = decision.user_name || decision.creator || t('outcomes.card.unknownUser');

    // Build card HTML
    card.innerHTML = `
      <div class="flex items-start justify-between mb-4">
        <div class="flex gap-1 flex-wrap">
          ${decision.space_name ? `<span data-multi-space class="px-3 py-1 rounded-full bg-secondary-container/20 text-on-secondary-container text-xs font-semibold">${escapeHtml(decision.space_name)}</span>` : ''}
          <span class="px-3 py-1 rounded-full bg-primary-container/10 text-primary text-xs font-semibold">${escapeHtml(typeLabel(decision.type))}</span>
          ${decision.replaced_by ? `<span class="px-3 py-1 rounded-full bg-surface-container text-on-surface-variant text-xs font-semibold">${escapeHtml(t('outcomes.card.replaced'))}</span>` : ''}
          ${decision.capture === 'ai' ? `<span class="px-3 py-1 rounded-full bg-tertiary/10 text-tertiary text-xs font-semibold" title="${escapeAttr(t('outcomes.card.aiTitle'))}">✨ ${escapeHtml(t('outcomes.card.ai'))}</span>` : ''}
        </div>
        ${window.CortezaReview ? window.CortezaReview.statusPill(decision) : ''}
      </div>

      <h5 class="text-lg font-bold text-on-surface group-hover:text-primary transition-colors mb-2 line-clamp-2">${escapeHtml(decision.text.split('\n')[0])}</h5>

      <p class="text-sm text-on-surface-variant mb-6 line-clamp-2">${escapeHtml(getTruncatedText(decision.text))}</p>

      ${getMetaLines(decision)}

      <div class="flex items-center justify-between pt-4 border-t border-outline-variant/50">
        <div class="flex items-center gap-2">
          <div class="w-8 h-8 bg-surface-container text-primary rounded-full flex items-center justify-center font-bold text-xs">
            ${escapeHtml(getInitials(userName))}
          </div>
          <span class="text-xs font-medium">${escapeHtml(userName)}</span>
        </div>
        <span class="text-xs text-on-surface-variant">${dateStr}</span>
      </div>

      ${window.CortezaReview ? window.CortezaReview.cardControls(decision) : ''}

      ${canModify ? `
      <div class="mt-4 pt-4 border-t border-outline-variant/50 flex gap-2 opacity-0 group-hover:opacity-100 transition-opacity">
        <button data-action="view" data-index="${index}" class="flex-1 text-sm text-primary hover:bg-primary-container/10 py-2 px-3 rounded-lg transition-colors">
          ${escapeHtml(t('outcomes.card.view'))}
        </button>
        <button data-action="delete" data-id="${decision.id}" class="text-sm text-error hover:bg-error/10 py-2 px-3 rounded-lg transition-colors">
          ${escapeHtml(t('common.delete'))}
        </button>
      </div>
      ` : ''}
    `;

    // Add event listeners
    card.addEventListener('click', (e) => {
      // Don't trigger if clicking on action buttons
      if (e.target.closest('[data-action]')) return;

      if (typeof window.openDetailModal === 'function') {
        window.openDetailModal(index);
      }
    });

    // Action button listeners
    const actionButtons = card.querySelectorAll('[data-action]');
    actionButtons.forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const action = btn.dataset.action;

        if (action === 'view') {
          const idx = parseInt(btn.dataset.index);
          if (typeof window.openDetailModal === 'function') {
            window.openDetailModal(idx);
          }
        } else if (action === 'delete') {
          const id = parseInt(btn.dataset.id);
          if (typeof window.openDeleteModal === 'function') {
            window.openDeleteModal(id);
          }
        }
      });
    });

    return card;
  }

  // "From: <meeting>" for decisions captured from a meeting (link to the transcript/notes if we have one)
  function getSourceLine(decision) {
    const details = decision.source_details;
    if (!details || !details.title) return '';
    const label = details.type === 'google_meet' ? t('detail.googleMeet') : t('detail.source');
    const safeUrl = details.url && /^https:\/\//.test(details.url) ? details.url : null;
    const title = safeUrl
      ? `<a href="${escapeAttr(safeUrl)}" target="_blank" rel="noopener" data-action="source" class="text-primary hover:underline">${escapeHtml(details.title)}</a>`
      : escapeHtml(details.title);
    return `<p class="text-xs text-on-surface-variant">${label}: ${title}</p>`;
  }

  /** "Accountable: Ana" for outcomes that have someone accountable */
  function getOwnerLine(decision) {
    return decision.owner_name
      ? `<p class="text-xs text-on-surface-variant">${escapeHtml(t('outcomes.card.accountable', { name: decision.owner_name }))}</p>`
      : '';
  }

  /** Accountable and source lines, stacked under the title */
  function getMetaLines(decision) {
    const lines = getOwnerLine(decision) + getSourceLine(decision);
    return lines ? `<div class="-mt-4 mb-6 flex flex-col gap-1">${lines}</div>` : '';
  }

  function formatDate(date) {
    const now = new Date();
    const diffDays = Math.floor((now - date) / (1000 * 60 * 60 * 24));

    if (diffDays < 7) {
      return date.toLocaleDateString(locale, { month: 'short', day: 'numeric' });
    }
    return date.toLocaleDateString(locale, { month: 'short', day: 'numeric', year: 'numeric' });
  }

  function getTruncatedText(text) {
    // Remove first line (title) and get preview
    const lines = text.split('\n');
    const preview = lines.slice(1).join(' ').trim();
    return preview.substring(0, 150) + (preview.length > 150 ? '...' : '');
  }

  function getInitials(name) {
    if (!name) return 'U';

    const parts = name.split(' ').filter(p => p.length > 0);
    if (parts.length === 0) return 'U';

    if (parts.length === 1) {
      // Single word - take first 2 chars
      return parts[0].substring(0, 2).toUpperCase();
    }

    // Multiple words - take first char of first 2 words
    return parts
      .slice(0, 2)
      .map(n => n[0])
      .join('')
      .toUpperCase();
  }

  function escapeHtml(text) {
    if (text === null || text === undefined) return '';
    return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  // Attribute values (escapeHtml already escapes quotes; kept for existing callers)
  function escapeAttr(text) {
    return escapeHtml(text);
  }

  // Update header with user info
  window.updateHeader = function() {
    // Call original updateHeader logic if needed for classic dashboard elements
    const header = document.querySelector('header .container');
    if (header) {
      const h1 = header.querySelector('h1');
      if (h1 && window.currentUser) {
        h1.innerHTML += `
          <span style="font-size: 14px; font-weight: 400; margin-left: 20px; color: #718096;">
            ${escapeHtml(window.currentUser.workspace_name)} • ${escapeHtml(window.currentUser.user_name)}
          </span>
          <a href="/auth/logout" style="font-size: 14px; font-weight: 400; margin-left: 15px; color: #171717; text-decoration: none;">
            Logout →
          </a>
        `;
      }
    }

    // Update new dashboard header elements
    if (window.currentUser) {
      const headerUser = document.getElementById('header-user');
      const headerWorkspace = document.getElementById('header-workspace');

      if (headerUser) {
        headerUser.textContent = window.currentUser.email || window.currentUser.user_name || '';
      }
      if (headerWorkspace) {
        headerWorkspace.textContent = window.currentUser.workspace_name || window.WORKSPACE_ID;
      }
    }
  };

  // Add filter functions for new dashboard
  window.applyFilters = function() {
    // Trigger fetchDecisions if it exists
    if (typeof window.fetchDecisions === 'function') {
      window.fetchDecisions();
    }
  };

  // Note: handleSpaceChange is defined in dashboard.js - don't override it here

  console.log('✅ New dashboard UI initialized');
})();
