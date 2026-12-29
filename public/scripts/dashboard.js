    // Authentication check - must be logged in to access dashboard
    let currentUser = null;
    // WORKSPACE_ID is defined in the HTML file before this script loads
    let isCurrentUserAdmin = false;

    // Spaces state
    let currentSpaceId = null;
    let allSpaces = [];
    let currentUserSpaces = [];

    // Data the server preloaded into the page (routes/dashboard.js): { user, spaces }.
    // Used once, for the first load; later refreshes fetch from the API.
    const bootstrap = window.__CORTEZA_BOOTSTRAP__ || null;
    window.__CORTEZA_BOOTSTRAP__ = null;

    // Check authentication status on page load
    async function checkAuth() {
      try {
        let data;
        if (bootstrap && bootstrap.user) {
          data = { authenticated: true, user: bootstrap.user };
        } else {
          console.log('🔐 Checking authentication...');
          const response = await fetch('/auth/me');
          console.log('🔐 Auth response status:', response.status);
          data = await response.json();
        }
        console.log('🔐 Auth response data:', { authenticated: data.authenticated, user: data.user });

        if (!data.authenticated) {
          // Not authenticated - redirect to login
          console.warn('❌ Not authenticated - redirecting to login');
          window.location.href = '/auth/login?return=' + encodeURIComponent(window.location.pathname);
          return false;
        }

        // Authenticated - store user info
        currentUser = data.user;
        WORKSPACE_ID = data.user.workspace_id;
        isCurrentUserAdmin = data.user.is_admin || false;
        // Other scripts (cards, review buttons) read these; set them once they're known
        window.currentUser = currentUser;
        window.isCurrentUserAdmin = isCurrentUserAdmin;

        console.log('✅ Authenticated:', {
          user_id: currentUser.user_id,
          user_name: currentUser.user_name,
          workspace_id: WORKSPACE_ID,
          is_admin: isCurrentUserAdmin
        });

        // Update header with user info
        updateHeader();

        return true;
      } catch (err) {
        console.error('❌ Auth check failed with error:', err);
        // Redirect to login on error
        window.location.href = '/auth/login';
        return false;
      }
    }


    // Update header with user info and logout button
    function updateHeader() {
      const header = document.querySelector('header .container');

      // Only update old header elements if they exist (not in minimal mode)
      if (header) {
        const h1 = header.querySelector('h1');

        // Add user info next to title (classic mode only)
        if (h1) {
          h1.innerHTML += `
            <span style="font-size: 14px; font-weight: 400; margin-left: 20px; color: #718096;">
              ${escapeHtml(currentUser.workspace_name)} • ${escapeHtml(currentUser.user_name)}
            </span>
            <a href="/auth/logout" style="font-size: 14px; font-weight: 400; margin-left: 15px; color: #171717; text-decoration: none;">
              Logout →
            </a>
          `;
        }
      }

      // Update context bar (works in both minimal and classic mode)
      const contextWorkspace = document.getElementById('context-workspace');
      if (contextWorkspace) {
        contextWorkspace.textContent = currentUser.workspace_name || WORKSPACE_ID;
      }

      const contextUser = document.getElementById('context-user');
      if (contextUser) {
        // Always prefer email over username
        contextUser.textContent = currentUser.email || currentUser.user_name || 'Unknown user';
        console.log('Context bar user:', { email: currentUser.email, user_name: currentUser.user_name });
      }

      // Update chat workspace info
      const chatWorkspaceInfo = document.getElementById('chat-workspace-info');
      if (chatWorkspaceInfo) {
        chatWorkspaceInfo.textContent = `Workspace: ${currentUser.workspace_name} (${WORKSPACE_ID})`;
      }

      // Update hero workspace name
      const heroWorkspaceName = document.getElementById('hero-workspace-name');
      if (heroWorkspaceName) {
        heroWorkspaceName.textContent = currentUser.workspace_name;
      }
    }

    let allDecisions = [];
    let deleteTargetId = null;
    let currentDecisionIndex = null;

    // View state management
    let currentView = 'classic'; // 'chat' or 'classic'
    const VIEW_STORAGE_KEY = 'corteza_dashboard_view_preference';
    let chatMessagesHistory = [];
    let isChatLoading = false;

    async function fetchStats() {
      try {
        console.log('📊 Fetching stats for workspace:', WORKSPACE_ID);
        const r = await fetch(`/api/stats?workspace_id=${WORKSPACE_ID}`);

        if (!r.ok) {
          console.error('❌ Stats fetch failed:', r.status, r.statusText);
          throw new Error(`Stats API returned ${r.status}`);
        }

        const d = await r.json();
        console.log('✅ Stats received:', d);

        // Update Classic View stats (8 cards) - only if elements exist
        const totalCount = document.getElementById('total-count');
        if (totalCount) totalCount.textContent = d.total;

        const decisionCount = document.getElementById('decision-count');
        if (decisionCount) decisionCount.textContent = d.byType.decision || 0;

        const explanationCount = document.getElementById('explanation-count');
        if (explanationCount) explanationCount.textContent = d.byType.explanation || 0;

        const contextCount = document.getElementById('context-count');
        if (contextCount) contextCount.textContent = d.byType.context || 0;

        const productCount = document.getElementById('product-count');
        if (productCount) productCount.textContent = d.byCategory?.product || 0;

        const uxCount = document.getElementById('ux-count');
        if (uxCount) uxCount.textContent = d.byCategory?.ux || 0;

        const technicalCount = document.getElementById('technical-count');
        if (technicalCount) technicalCount.textContent = d.byCategory?.technical || 0;

        const weekCount = document.getElementById('week-count');
        if (weekCount) weekCount.textContent = d.lastWeek;

        // Update Chat View condensed stats (3 chips) - only if elements exist
        const totalCountChat = document.getElementById('total-count-chat');
        if (totalCountChat) totalCountChat.textContent = d.total;

        const decisionCountChat = document.getElementById('decision-count-chat');
        if (decisionCountChat) decisionCountChat.textContent = d.byType.decision || 0;

        const weekCountChat = document.getElementById('week-count-chat');
        if (weekCountChat) weekCountChat.textContent = d.lastWeek;

        // Update hero section - only if element exists
        const heroTotal = document.getElementById('hero-total');
        if (heroTotal) heroTotal.textContent = d.total;
      } catch (e) {}
    }

    // ========================================
    // View Management Functions
    // ========================================

    function toggleView(targetView) {
      // If no target specified, toggle between views
      if (!targetView) {
        targetView = currentView === 'chat' ? 'classic' : 'chat';
      }

      // Update current view
      currentView = targetView;

      // Get containers
      const chatContainer = document.getElementById('chat-view-container');
      const classicContainer = document.getElementById('classic-view-container');
      const toggleBtn = document.getElementById('view-toggle-btn');
      const toggleText = document.getElementById('toggle-text');
      const toggleIconChat = document.getElementById('toggle-icon-chat');
      const toggleIconClassic = document.getElementById('toggle-icon-classic');

      // Get stats containers
      const statsClassic = document.getElementById('stats-classic');
      const statsChat = document.getElementById('stats-chat');

      // Get chat widget
      const chatWidget = document.getElementById('chat-widget');

      // Get hero banner
      const heroBanner = document.querySelector('.hero-banner');

      // If elements don't exist (new dashboard), skip view toggling
      if (!chatContainer || !classicContainer) {
        console.log('ℹ️  View toggle elements not found, skipping (likely new dashboard)');
        return;
      }

      if (currentView === 'chat') {
        // Show Chat View
        if (chatContainer) chatContainer.style.display = 'block';
        if (classicContainer) classicContainer.style.display = 'none';
        if (statsClassic) statsClassic.style.display = 'none';
        if (statsChat) statsChat.style.display = 'flex';

        // Hide hero banner in Chat View (makes chat input more prominent)
        if (heroBanner) heroBanner.style.display = 'none';

        // Hide chat widget in Chat View
        if (chatWidget) chatWidget.style.display = 'none';

        // Update toggle button
        if (toggleBtn) toggleBtn.classList.add('chat-active');
        if (toggleText) toggleText.textContent = 'Chat View';
        if (toggleIconChat) toggleIconChat.style.display = 'inline';
        if (toggleIconClassic) toggleIconClassic.style.display = 'none';

        // Focus chat input
        setTimeout(() => {
          const chatInput = document.getElementById('chat-input-main');
          if (chatInput) chatInput.focus();
        }, 100);

      } else {
        // Show Classic View
        if (chatContainer) chatContainer.style.display = 'none';
        if (classicContainer) classicContainer.style.display = 'block';
        if (statsClassic) statsClassic.style.display = 'grid';
        if (statsChat) statsChat.style.display = 'none';

        // Show hero banner in Classic View
        if (heroBanner) heroBanner.style.display = 'block';

        // Show chat widget in Classic View
        if (chatWidget) chatWidget.style.display = 'block';

        // Update toggle button
        if (toggleBtn) toggleBtn.classList.remove('chat-active');
        if (toggleText) toggleText.textContent = 'Classic View';
        if (toggleIconChat) toggleIconChat.style.display = 'none';
        if (toggleIconClassic) toggleIconClassic.style.display = 'inline';
      }

      // Save preference to localStorage
      localStorage.setItem(VIEW_STORAGE_KEY, currentView);

      console.log('Switched to:', currentView, 'view');
    }

    function loadViewPreference() {
      // Load saved view preference or default to 'chat'
      const savedView = localStorage.getItem(VIEW_STORAGE_KEY);
      const initialView = savedView || 'chat';

      console.log('Loading view preference:', initialView);

      // Apply view after a short delay to ensure DOM is ready
      setTimeout(() => {
        toggleView(initialView);

        // Check if messages exist and apply has-messages class
        if (initialView === 'chat') {
          const messagesArea = document.getElementById('chat-messages-main');
          const wrapper = document.getElementById('chat-view-wrapper');
          const hasMessages = messagesArea && messagesArea.children.length > 0;

          if (hasMessages && wrapper) {
            wrapper.classList.add('has-messages');
          }
        }
      }, 100);
    }

    // ========================================
    // Chat Interface Functions (Main Chat View)
    // ========================================

    async function sendChatMessage() {
      const chatInput = document.getElementById('chat-input-main');
      const query = chatInput.value.trim();

      if (!query || isChatLoading) return;

      // Set loading state
      isChatLoading = true;
      chatInput.value = '';

      // Switch to messages layout
      const wrapper = document.getElementById('chat-view-wrapper');
      if (wrapper) {
        wrapper.classList.add('has-messages');
      }

      // Add user message to UI
      addChatMessageMain(query, 'user');

      // Show typing indicator
      showChatTypingMain();

      try {
        console.log(`🔍 Sending search query: "${query}"`);
        console.log(`   Workspace ID: ${WORKSPACE_ID}`);

        // Call semantic search API
        const response = await fetch('/api/semantic-search', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            query,
            workspace_id: WORKSPACE_ID,
            conversational: true,
            conversationHistory: chatMessagesHistory,
            limit: 10
          })
        });

        removeChatTypingMain();

        if (!response.ok) {
          throw new Error(`Search failed: ${response.statusText}`);
        }

        const data = await response.json();

        if (data.success) {
          // Add bot response with decision cards
          addChatMessageMain(data.response, 'bot', data.decisions);

          // Store in conversation history
          chatMessagesHistory.push({
            role: 'user',
            content: query
          });
          chatMessagesHistory.push({
            role: 'assistant',
            content: data.response
          });

          // Limit history to last 10 messages (5 turns)
          if (chatMessagesHistory.length > 10) {
            chatMessagesHistory = chatMessagesHistory.slice(-10);
          }
        } else {
          addChatErrorMain(data.error || 'Search failed');
        }

      } catch (error) {
        removeChatTypingMain();
        console.error('Chat error:', error);
        addChatErrorMain(error.message || 'Failed to search. Please try again.');
      } finally {
        isChatLoading = false;
      }
    }

    function addChatMessageMain(text, type, decisions) {
      const messagesArea = document.getElementById('chat-messages-main');

      // Create message container
      const messageDiv = document.createElement('div');
      messageDiv.className = `chat-message-main ${type}`;

      // Create message bubble
      const bubbleDiv = document.createElement('div');
      bubbleDiv.className = 'chat-message-bubble';

      // Format markdown (simple: bold, italic, code)
      let formattedText = text
        .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
        .replace(/\*(.+?)\*/g, '<em>$1</em>')
        .replace(/`(.+?)`/g, '<code>$1</code>')
        .replace(/\n/g, '<br>');

      bubbleDiv.innerHTML = formattedText;
      messageDiv.appendChild(bubbleDiv);

      // Add decision cards if present (collapsed by default)
      if (decisions && decisions.length > 0) {
        // Create toggle button
        const toggleBtn = document.createElement('button');
        toggleBtn.className = 'chat-decisions-toggle';
        toggleBtn.innerHTML = `
          <span class="toggle-icon">📚</span>
          <span class="toggle-text">See all decisions (${decisions.length})</span>
          <span class="toggle-arrow">▼</span>
        `;

        // Create cards container (hidden by default)
        const cardsContainer = document.createElement('div');
        cardsContainer.className = 'chat-decision-cards-main collapsed';

        decisions.forEach(decision => {
          const card = document.createElement('div');
          card.className = 'chat-decision-card-main';
          card.onclick = () => openDetailModalFromChat(decision.id);

          card.innerHTML = `
            <div class="card-header">
              <span class="card-id">#${escapeHtml(decision.id)}</span>
              <span class="card-badge">${escapeHtml(decision.type || 'decision')}</span>
            </div>
            <div class="card-text">${escapeHtml(decision.text.substring(0, 150))}${decision.text.length > 150 ? '...' : ''}</div>
            <div class="card-meta">${escapeHtml(decision.user_name || 'Unknown')} • ${new Date(decision.timestamp).toLocaleDateString()}</div>
          `;

          cardsContainer.appendChild(card);
        });

        // Toggle collapse/expand
        toggleBtn.onclick = () => {
          const isCollapsed = cardsContainer.classList.contains('collapsed');
          if (isCollapsed) {
            cardsContainer.classList.remove('collapsed');
            toggleBtn.querySelector('.toggle-text').textContent = `Hide decisions (${decisions.length})`;
            toggleBtn.querySelector('.toggle-arrow').textContent = '▲';
          } else {
            cardsContainer.classList.add('collapsed');
            toggleBtn.querySelector('.toggle-text').textContent = `See all decisions (${decisions.length})`;
            toggleBtn.querySelector('.toggle-arrow').textContent = '▼';
          }
        };

        messageDiv.appendChild(toggleBtn);
        messageDiv.appendChild(cardsContainer);
      }

      messagesArea.appendChild(messageDiv);

      // Scroll to show the message bubble (text answer), not the decision cards
      // Use smooth scroll and align to start of viewport
      setTimeout(() => {
        bubbleDiv.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 100);
    }

    function showChatTypingMain() {
      const messagesArea = document.getElementById('chat-messages-main');

      const typingDiv = document.createElement('div');
      typingDiv.id = 'chat-typing-indicator-main';
      typingDiv.className = 'chat-message-main bot';

      const typingBubble = document.createElement('div');
      typingBubble.className = 'chat-typing-main';
      typingBubble.innerHTML = '<span></span><span></span><span></span>';

      typingDiv.appendChild(typingBubble);
      messagesArea.appendChild(typingDiv);

      scrollChatToBottom();
    }

    function removeChatTypingMain() {
      const typingIndicator = document.getElementById('chat-typing-indicator-main');
      if (typingIndicator) {
        typingIndicator.remove();
      }
    }

    function scrollChatToBottom() {
      const messagesArea = document.getElementById('chat-messages-main');
      messagesArea.scrollTop = messagesArea.scrollHeight;
    }

    function addChatErrorMain(errorMessage) {
      const messagesArea = document.getElementById('chat-messages-main');

      const errorDiv = document.createElement('div');
      errorDiv.className = 'chat-error-main';
      errorDiv.textContent = errorMessage;

      messagesArea.appendChild(errorDiv);
      scrollChatToBottom();
    }

    function openDetailModalFromChat(decisionId) {
      // Find decision in allDecisions array
      const index = allDecisions.findIndex(d => d.id === decisionId);

      if (index >= 0) {
        // Use existing modal function
        openDetailModal(index);
      } else {
        // Decision not in current table, fetch it
        fetchAndOpenDecision(decisionId);
      }
    }

    async function fetchAndOpenDecision(decisionId) {
      // Decision not found in current table view
      // User needs to search or adjust filters to see it
      alert(`Decision #${decisionId} is not currently loaded in your view. Please use the search or filters in Classic View to find this decision, or ask about it in the chat.`);
    }

    async function fetchDecisions() {
      try {
        // ENFORCE: Must have a space selected
        if (!currentSpaceId) {
          console.error('❌ No space selected, cannot fetch decisions');
          await showNoSpacesMessage();
          return;
        }

        console.log(`📥 Fetching decisions for space: ${currentSpaceId}`);

        const searchEl = document.getElementById('search');
        const typeEl = document.getElementById('type-filter');
        const categoryEl = document.getElementById('category-filter');
        const epicEl = document.getElementById('epic-filter');
        const dateFromEl = document.getElementById('date-from');
        const dateToEl = document.getElementById('date-to');

        const s = searchEl ? searchEl.value : '';
        const t = typeEl ? typeEl.value : '';
        const c = categoryEl ? categoryEl.value : '';
        const e = epicEl ? epicEl.value : '';
        const dateFrom = dateFromEl ? dateFromEl.value : '';
        const dateTo = dateToEl ? dateToEl.value : '';

        const p = new URLSearchParams();
        p.append('workspace_id', WORKSPACE_ID);
        p.append('space_id', currentSpaceId);  // ALWAYS REQUIRED
        if (s) p.append('search', s);
        if (t) p.append('type', t);
        if (c) p.append('category', c);
        if (e) p.append('epic', e);
        if (dateFrom) p.append('date_from', dateFrom);
        if (dateTo) p.append('date_to', dateTo);
        if (window.CortezaReview && window.CortezaReview.onlyPending) p.append('review', 'pending');
        p.append('limit', '100');

        console.log(`   📡 API call: /api/decisions?${p}`);
        const r = await fetch(`/api/decisions?${p}`);

        if (r.status === 403) {
          // No access to this space (removed from it, or an admin-only listing): drop it and
          // fall back to another space. Never pick the same one again, or this would loop.
          console.warn('⚠️  Access denied to space, falling back to another one');
          const deniedSpaceId = currentSpaceId;
          localStorage.removeItem('corteza_last_space_id');
          const url = new URL(window.location);
          url.searchParams.delete('space');
          history.replaceState({}, '', url);
          currentUserSpaces = currentUserSpaces.filter(space => space.space_id !== deniedSpaceId);
          await initializeSpaceContext();
          return;
        }

        if (!r.ok) {
          throw new Error(`Failed to fetch decisions: ${r.status}`);
        }

        const d = await r.json();
        console.log(`   ✅ Received ${d.decisions.length} decisions for space ${currentSpaceId}`);
        allDecisions = d.decisions;
        window.allDecisions = allDecisions; // Keep window reference updated
        if (window.CortezaReview) window.CortezaReview.onFetched(d.pending_review);
        renderDecisions(d.decisions);
        document.dispatchEvent(new CustomEvent('corteza:decisions-loaded', { detail: { spaceId: currentSpaceId, workspaceId: WORKSPACE_ID } }));
      } catch (err) {
        console.error('❌ Error fetching decisions:', err);
        const tbody = document.getElementById('decisions-body');
        if (tbody) {
          tbody.innerHTML = '<tr><td colspan="8">Error loading decisions</td></tr>';
        }
      }
    }

    function renderDecisions(decisions) {
      const tbody = document.getElementById('decisions-body');
      if (!tbody) {
        // Table doesn't exist, new dashboard is likely active
        return;
      }
      if (decisions.length === 0) {
        tbody.innerHTML = '<tr><td colspan="8">No memories found</td></tr>';
        return;
      }
      tbody.innerHTML = decisions.map((d, index) => {
        let epicCell = '-';
        if (d.epic_key) {
          if (d.jira_data && d.jira_data.url) {
            epicCell = `<a href="${safeUrl(d.jira_data.url)}" target="_blank" rel="noopener" class="jira-link">${escapeHtml(d.epic_key)}</a>`;
          } else {
            epicCell = escapeHtml(d.epic_key);
          }
        }
        // Truncate decision text if too long
        const maxLength = 80;
        const truncatedText = d.text.length > maxLength ? d.text.substring(0, maxLength) + '...' : d.text;

        // Add space badge
        const spaceBadge = d.space_name ?
          `<span data-multi-space class="space-badge-small" style="font-size: 11px; background: #f3f4f6; padding: 2px 6px; border-radius: 4px; color: #6b7280; margin-left: 8px;">📁 ${escapeHtml(d.space_name)}</span>` :
          '';

        // Backward compatibility: if type has old values, treat as category
        let actualType = d.type;
        let actualCategory = d.category;
        if (['product', 'ux', 'technical'].includes(d.type)) {
          actualCategory = d.type;
          actualType = null;
        }

        const typeBadge = actualType ? `<span class="badge badge-${escapeHtml(actualType)}">${escapeHtml(actualType)}</span>` : '-';
        const categoryBadge = actualCategory ? `<span class="badge badge-${escapeHtml(actualCategory)}">${escapeHtml(actualCategory)}</span>` : '-';

        // Check if user can edit/delete this decision
        const isOwnDecision = d.user_id === currentUser.user_id;
        const canModify = isCurrentUserAdmin || isOwnDecision;

        // Build action buttons based on permissions
        let actionsHtml;
        if (canModify) {
          actionsHtml = `
            <button class="view-btn" onclick="openDetailModal(${index})">👁️ View</button>
            <button class="delete-btn" onclick="openDeleteModal(${jsArg(d.id)})">🗑️</button>
          `;
        } else {
          actionsHtml = `
            <button class="view-btn" onclick="openDetailModal(${index})">👁️ View</button>
            <span style="color: #9ca3af; font-size: 12px; margin-left: 8px;">Read-only</span>
          `;
        }

        return `<tr>
          <td><strong>#${escapeHtml(d.id)}</strong></td>
          <td class="decision-text" title="${escapeHtml(d.text)}">${escapeHtml(truncatedText)}${spaceBadge}</td>
          <td>${typeBadge}</td>
          <td>${categoryBadge}</td>
          <td>${epicCell}</td>
          <td>${escapeHtml(d.creator)}</td>
          <td>${new Date(d.timestamp).toLocaleDateString()}</td>
          <td>${actionsHtml}</td>
        </tr>`;
      }).join('');
    }

    // Expose key functions to window for dashboard-new.js to override and for onclick handlers
    window.renderDecisions = renderDecisions;
    window.fetchDecisions = fetchDecisions;
    // Replace the loaded list (outcome-review.js after confirm/dismiss), keeping card indexes in sync
    window.setDecisions = function(list) {
      allDecisions = list;
      window.allDecisions = list;
      window.renderDecisions(list);
    };

    function openDeleteModal(id) {
      deleteTargetId = id;
      document.getElementById('delete-decision-id').textContent = '#' + id;
      document.getElementById('delete-modal').classList.add('active');
    }

    function closeDeleteModal() {
      deleteTargetId = null;
      const modal = document.getElementById('delete-modal');
      if (!modal) return; // not on every page (Search has none); Esc must still close the detail
      modal.classList.remove('active');

      // Reset delete button state in case modal was closed during deletion
      const deleteBtn = document.querySelector('.modal-btn-delete');
      if (deleteBtn) {
        deleteBtn.disabled = false;
        deleteBtn.textContent = 'Delete';
      }
    }

    const TYPE_KEYS = ['decision', 'action_item', 'open_question', 'risk', 'explanation', 'context', 'learning', 'assumption'];
    /** Display name of a decision type (src/core/decisions/types.js), in the person's language (public/i18n) */
    const typeTitle = type => t(`types.${TYPE_KEYS.includes(type) ? type : 'decision'}`);

    /** Shows a detail field with text, or hides it when there's no value (missing elements are ignored) */
    function showDetailField(containerId, valueId, value) {
      const container = document.getElementById(containerId);
      const valueElement = document.getElementById(valueId);
      if (!container || !valueElement) return;
      container.style.display = value ? '' : 'none';
      valueElement.textContent = value || '';
    }

    /** Action items that carry out a decision (see /actions); hidden when there are none */
    async function loadDecisionActionItems(decisionId) {
      const section = document.getElementById('detail-actions-section');
      const list = document.getElementById('detail-actions');
      if (!section || !list) return;
      section.style.display = 'none';
      try {
        const response = await fetch(`/api/action-items?owner=all&status=all&decision_id=${encodeURIComponent(decisionId)}`, { credentials: 'include' });
        const data = await response.json();
        if (!response.ok || !data.items.length) return;
        list.innerHTML = data.items.map(item => {
          const owners = item.owners.map(owner => owner.name).join(', ') || t('detail.noOwner');
          const due = item.due_date ? new Date(`${item.due_date}T00:00:00`).toLocaleDateString(CortezaI18n.locale) : t('detail.noDue');
          return `<div style="margin-bottom: 8px;">${item.status === 'done' ? '✅' : '⬜'} ${escapeHtml(item.text)}<br><small>${escapeHtml(owners)} · ${escapeHtml(due)}</small></div>`;
        }).join('') + `<a href="/actions" style="font-size: 13px;">${escapeHtml(t('detail.openActions'))}</a>`;
        section.style.display = 'block';
      } catch (error) {
        console.error('Could not load action items:', error);
      }
    }

    /**
     * Evidence for the outcome: the supporting quote and the meeting it came from, so whoever
     * confirms or dismisses an AI capture can judge it. Shared by Home and Search.
     */
    function renderDetailEvidence(decision) {
      const section = document.getElementById('detail-evidence-section');
      const box = document.getElementById('detail-evidence');
      if (!section || !box) return;
      const parts = [];
      if (decision.evidence_quote) {
        parts.push(`<p class="m-0 italic text-on-surface">“${escapeHtml(decision.evidence_quote)}”</p>`);
      }
      const source = decision.source_details;
      if (source && source.title) {
        const label = source.type === 'google_meet' ? t('detail.googleMeet') : t('detail.source');
        const url = source.url && /^https:\/\//.test(source.url) ? source.url : null;
        const title = url
          ? `<a href="${escapeHtml(url)}" target="_blank" rel="noopener" class="text-primary hover:underline">${escapeHtml(source.title)}</a>`
          : escapeHtml(source.title);
        const date = decision.timestamp ? ` · ${escapeHtml(new Date(decision.timestamp).toLocaleDateString(CortezaI18n.locale))}` : '';
        parts.push(`<p class="m-0 text-sm text-on-surface-variant">${label}: ${title}${date}</p>`);
      }
      box.innerHTML = parts.join('');
      section.style.display = parts.length ? 'block' : 'none';
    }

    /** Open questions and risks get their own card: an answer or a mitigation instead of a "why" and tags */
    const RESOLVABLE_TYPES = ['open_question', 'risk'];

    /** Who the card names under the outcome: who raised a risk, who added anything else */
    function renderDetailPeople(decision) {
      const container = document.getElementById('detail-creator-container');
      const label = document.getElementById('detail-creator-label');
      const value = document.getElementById('detail-creator');
      if (!container || !label || !value) return;
      let name = decision.creator || '';
      let text = t('detail.addedBy');
      if (decision.type === 'risk') { name = decision.raised_by || ''; text = t('detail.raisedBy'); }
      if (decision.type === 'open_question') name = ''; // a question shows who has to answer it (Accountable)
      label.textContent = text;
      value.textContent = name;
      container.style.display = name ? '' : 'none';

      // Accountable: who has to answer a question, or makes a decision happen; risks have none
      const help = document.getElementById('detail-owner-help');
      if (help) {
        help.textContent = decision.type === 'open_question' ? t('detail.questionOwnerHelp') : t('detail.accountableHelp');
      }
      if (decision.type === 'risk') {
        const owner = document.getElementById('detail-owner-container');
        if (owner) owner.style.display = 'none';
      }
    }

    /**
     * Answer (open question) or mitigation (risk): what closes it, with Reopen.
     * Saved through /api/questions-risks/:id/resolve and /reopen, the same as the Questions & risks page.
     */
    function renderDetailResolution(decision, canResolve, rerender) {
      const section = document.getElementById('detail-resolution-section');
      const label = document.getElementById('detail-resolution-label');
      const box = document.getElementById('detail-resolution');
      if (!section || !label || !box) return;
      if (!RESOLVABLE_TYPES.includes(decision.type)) {
        section.style.display = 'none';
        return;
      }
      const isRisk = decision.type === 'risk';
      // A risk closed as acknowledged happened or can't be avoided: never called mitigated
      const acknowledged = isRisk && decision.resolution_status === 'resolved' && decision.resolution_kind === 'acknowledged';
      label.textContent = acknowledged ? t('detail.whatWeDo') : isRisk ? t('detail.mitigation') : t('detail.answer');
      section.style.display = 'block';

      if (decision.resolution_status === 'resolved') {
        const name = decision.resolved_by && decision.resolved_by.name;
        const done = acknowledged
          ? (name ? t('detail.acknowledgedBy', { name }) : t('detail.acknowledged'))
          : name ? t(isRisk ? 'detail.mitigatedBy' : 'detail.answeredBy', { name }) : t(isRisk ? 'detail.mitigated' : 'detail.answered');
        const when = (decision.resolved_at ? ` · ${new Date(decision.resolved_at).toLocaleDateString(CortezaI18n.locale)}` : '')
          + (decision.changed_via && decision.changed_via.client_name ? ` · ${t('mcp.via', { client: decision.changed_via.client_name })}` : '');
        box.innerHTML = `
          ${decision.resolution_note ? `<p class="m-0 mb-2 whitespace-pre-wrap">${escapeHtml(decision.resolution_note)}</p>` : ''}
          <p class="m-0 text-sm text-on-surface-variant">${escapeHtml(done + when)}</p>
          ${canResolve ? `<button type="button" class="mt-2 text-sm text-primary hover:underline" data-resolution="reopen">${escapeHtml(t('detail.reopen'))}</button>` : ''}
          <p class="m-0 mt-1 text-sm text-error" data-resolution-error role="alert"></p>`;
      } else if (canResolve) {
        box.innerHTML = `
          <p class="m-0 mb-2 text-sm text-on-surface-variant">${escapeHtml(t(isRisk ? 'detail.riskOpenHelp' : 'detail.notAnswered'))}</p>
          <label class="sr-only" for="detail-resolution-note">${escapeHtml(t(isRisk ? 'detail.howMitigated' : 'detail.theAnswer'))}</label>
          <textarea id="detail-resolution-note" class="inline-edit-input" rows="2" maxlength="1000"
            placeholder="${escapeHtml(t(isRisk ? 'detail.mitigationPlaceholder' : 'detail.answerPlaceholder'))}"></textarea>
          <button type="button" class="mt-2 px-4 py-2 rounded-lg bg-primary text-on-primary text-sm font-semibold" data-resolution="resolve">${escapeHtml(t(isRisk ? 'detail.markMitigated' : 'detail.markAnswered'))}</button>
          ${isRisk ? `<button type="button" class="mt-2 px-4 py-2 rounded-lg border border-outline-variant text-sm font-semibold hover:bg-surface-container-low" data-resolution="resolve" data-kind="acknowledged" title="${escapeHtml(t('questions.acknowledgedHint'))}">${escapeHtml(t('detail.markAcknowledged'))}</button>` : ''}
          <p class="m-0 mt-1 text-sm text-error" data-resolution-error role="alert"></p>`;
      } else {
        box.innerHTML = `<p class="m-0 text-sm text-on-surface-variant">${escapeHtml(t(isRisk ? 'detail.stillOpen' : 'detail.notAnswered'))}</p>`;
      }

      for (const button of box.querySelectorAll('[data-resolution]')) {
        button.onclick = async () => {
          const action = button.dataset.resolution;
          const error = box.querySelector('[data-resolution-error]');
          const noteInput = document.getElementById('detail-resolution-note');
          button.disabled = true;
          if (error) error.textContent = '';
          try {
            const response = await fetch(`/api/questions-risks/${encodeURIComponent(decision.id)}/${action}`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              credentials: 'include',
              body: JSON.stringify(action === 'resolve' ? { note: noteInput ? noteInput.value : '', ...(button.dataset.kind ? { kind: button.dataset.kind } : {}) } : {})
            });
            const data = await response.json().catch(() => ({}));
            if (!response.ok || !data.success) throw new Error(data.error || t('common.couldNotSave'));
            Object.assign(decision, {
              resolution_status: data.resolution_status, resolution_kind: data.resolution_kind || null, resolution_note: data.resolution_note,
              resolved_by: data.resolved_by, resolved_at: data.resolved_at
            });
            detailChanged = true;
            document.dispatchEvent(new CustomEvent('corteza:home-refresh'));
            rerender();
          } catch (err) {
            button.disabled = false;
            if (error) error.textContent = t('common.tryAgain', { error: err.message });
          }
        };
      }
    }

    function openDetailModal(index) {
      currentDecisionIndex = index;
      const decision = allDecisions[index];
      if (!decision) return;

      // Title names the item's type: "Context #92", "Action item #93"
      const typeLabel = typeTitle(decision.type);
      document.getElementById('detail-title').textContent = `${typeLabel} #${decision.id}`;

      // The outcome itself, labeled with its type ("Risk", "Open question")
      const contentLabel = document.getElementById('detail-content-label');
      if (contentLabel) contentLabel.textContent = typeLabel;
      document.getElementById('detail-decision-text').textContent = decision.text;
      renderDetailThread(decision);

      // Why, owner and due date (AI extraction v2); hidden when missing
      showDetailField('detail-rationale-section', 'detail-rationale', decision.rationale);
      renderDetailEvidence(decision);
      showDetailField('detail-owner-container', 'detail-owner', decision.owner_name);
      showDetailField('detail-due-container', 'detail-due',
        decision.due_date ? new Date(`${decision.due_date}T00:00:00`).toLocaleDateString(CortezaI18n.locale) : null);

      // Action items of this decision, plus "+ Add action item" for people who can add to its space
      const decisionSpace = currentUserSpaces.find(s => s.space_id === decision.space_id);
      if (window.CortezaDecisionActions) {
        window.CortezaDecisionActions.load({ decision, canAdd: !!(decisionSpace && decisionSpace.can_create) });
      } else {
        loadDecisionActionItems(decision.id);
      }

      // Who raised or added it, and when
      renderDetailPeople(decision);
      document.getElementById('detail-date').textContent = new Date(decision.timestamp).toLocaleString(CortezaI18n.locale);

      // Check if user can edit this decision
      const isOwnDecision = decision.user_id === currentUser.user_id;
      const canModify = isCurrentUserAdmin || isOwnDecision;

      // Show/hide edit and delete buttons based on permissions
      const editBtn = document.querySelector('#detail-modal .edit-btn');
      if (editBtn) {
        editBtn.style.display = canModify ? 'inline-block' : 'none';
      }

      const deleteBtn = document.querySelector('#detail-modal .delete-btn');
      if (deleteBtn) {
        deleteBtn.style.display = canModify ? 'inline-block' : 'none';
      }

      // Handle meeting context / alternatives
      if (decision.alternatives) {
        document.getElementById('detail-meeting-section').style.display = 'block';
        // Security: Escape HTML before inserting, then convert newlines to <br>
        const escapedAlternatives = escapeHtml(decision.alternatives).replace(/\n/g, '<br>');
        document.getElementById('detail-meeting-info').innerHTML = escapedAlternatives;
      } else {
        document.getElementById('detail-meeting-section').style.display = 'none';
      }

      // Handle Jira epic
      if (decision.epic_key) {
        document.getElementById('detail-epic-section').style.display = 'block';
        let epicHtml = '';
        if (decision.jira_data && decision.jira_data.url) {
          // Security: Escape all user data before inserting
          epicHtml = `
            <strong><a href="${escapeHtml(decision.jira_data.url)}" target="_blank" class="jira-link">${escapeHtml(decision.epic_key)}</a></strong><br>
            <div style="margin-top: 8px;">${escapeHtml(decision.jira_data.summary || '')}</div>
            <div style="margin-top: 5px; font-size: 13px; color: #616061;">
              ${escapeHtml(decision.jira_data.type || '')} • ${escapeHtml(decision.jira_data.status || '')}
            </div>
          `;
        } else {
          epicHtml = escapeHtml(decision.epic_key);
        }
        document.getElementById('detail-epic-info').innerHTML = epicHtml;
      } else {
        document.getElementById('detail-epic-section').style.display = 'none';
      }

      // Confirm / dismiss for AI-captured outcomes nobody reviewed (public/scripts/outcome-review.js)
      if (window.CortezaReview) window.CortezaReview.renderDetail(decision);

      // Earlier items on the same subject it may close (public/scripts/may-close.js); while it waits
      // for review, the banner's Confirm closes the checked ones
      if (window.CortezaMayClose) {
        window.CortezaMayClose.loadDetail(decision, { pendingReview: decision.capture === 'ai' && !decision.review_status && canModify });
      }
      // Sensitive: visible only to them, with its thread (public/scripts/sensitive.js)
      if (window.CortezaSensitive) {
        window.CortezaSensitive.renderDetail(decision, () => { detailChanged = true; });
      }

      // Re-render this same outcome after a change. Looked up by id: the list may have been
      // reloaded while the modal was open (an item opened from Home isn't in it at all)
      const rerender = () => {
        let current = allDecisions.findIndex(d => d.id === decision.id);
        if (current < 0) {
          allDecisions.push(decision);
          current = allDecisions.length - 1;
        }
        openDetailModal(current);
      };

      // Answer or mitigation: anyone who can see an open question or risk can close it (questions-risks API)
      renderDetailResolution(decision, true, rerender);

      // Click a field to edit it in place (public/scripts/inline-edit.js)
      if (window.CortezaInlineEdit) {
        window.CortezaInlineEdit.attach({
          decision,
          canModify,
          workspaceId: WORKSPACE_ID,
          onSaved: () => {
            detailChanged = true;
            rerender();
            showNotification(`✅ ${t('common.saved')}`);
          }
        });
      }

      // Show modal
      document.getElementById('detail-modal').classList.add('active');
    }

    // Set when a field was edited in place; the list is refreshed when the modal closes
    // (not while it's open, so currentDecisionIndex keeps pointing at the same item)
    let detailChanged = false;

    async function closeDetailModal() {
      const modal = document.getElementById('detail-modal');
      if (!modal.classList.contains('active')) return;
      // An action item typed but not saved yet is saved on close; if that fails, stay open to show why
      if (window.CortezaDecisionActions && window.CortezaDecisionActions.flush) {
        const saved = await window.CortezaDecisionActions.flush();
        if (!saved) return;
      }
      modal.classList.remove('active');
      if (detailChanged) {
        detailChanged = false;
        fetchStats();
        fetchDecisions();
        document.dispatchEvent(new CustomEvent('corteza:home-refresh')); // Home's review card and lists show the edit
      }
    }

    // Log Memory Modal Functions
    // Spaces the current user can add decisions to (see can_create in GET /api/spaces)
    function getWritableSpaces() {
      return currentUserSpaces.filter(s => s.can_create === true);
    }

    function openLogMemoryModal() {
      const writableSpaces = getWritableSpaces();
      if (writableSpaces.length === 0) {
        alert("You don't have access to a space you can add decisions to. Ask a workspace admin to add you to one.");
        return;
      }

      // Clear form fields
      document.getElementById('log-memory-text').value = '';
      document.getElementById('log-memory-type').value = 'decision';
      document.getElementById('log-memory-category').value = '';
      document.getElementById('log-memory-tags').value = '';
      document.getElementById('log-memory-epic').value = '';
      document.getElementById('log-memory-alternatives').value = '';

      // Space picker: current space if writable, otherwise the default space, otherwise the first one
      const spaceSelect = document.getElementById('log-memory-space');
      spaceSelect.innerHTML = '';
      writableSpaces.forEach(space => {
        const option = document.createElement('option');
        option.value = space.space_id;
        option.textContent = `${space.settings?.icon || '📁'} ${space.name}`;
        spaceSelect.appendChild(option);
      });
      const preselected = writableSpaces.find(s => s.space_id === currentSpaceId)
        || writableSpaces.find(s => s.is_personal)
        || writableSpaces.find(s => s.is_default)
        || writableSpaces[0];
      spaceSelect.value = preselected.space_id;
      if (window.CortezaLogActionItem) window.CortezaLogActionItem.reset();

      // Show modal
      document.getElementById('log-memory-modal').classList.add('active');
    }

    function closeLogMemoryModal() {
      document.getElementById('log-memory-modal').classList.remove('active');
    }

    async function submitLogMemory() {
      const text = document.getElementById('log-memory-text').value.trim();
      const type = document.getElementById('log-memory-type').value;
      const category = document.getElementById('log-memory-category').value.trim();
      const tags = document.getElementById('log-memory-tags').value.trim();
      const epicKey = document.getElementById('log-memory-epic').value.trim();
      const alternatives = document.getElementById('log-memory-alternatives').value.trim();

      // Validation
      if (!text) {
        alert('Please enter a description');
        return;
      }

      const spaceId = document.getElementById('log-memory-space').value;
      if (!spaceId) {
        alert('Please choose a space');
        return;
      }

      // Action items go to Action items (with owners and a due date), not to the outcomes list
      if (type === 'action_item' && window.CortezaLogActionItem) {
        try {
          await window.CortezaLogActionItem.submit({ text, spaceId });
          closeLogMemoryModal();
          showNotification('✅ Saved to Action items');
        } catch (error) {
          alert(`❌ ${error.message}`);
        }
        return;
      }

      try {
        const response = await fetch('/api/memory/create', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text,
            type,
            space_id: spaceId,
            category: category || null,
            tags: tags || null,
            epic_key: epicKey || null,
            alternatives: alternatives || null,
            workspace_id: WORKSPACE_ID,
            source: 'dashboard'
          })
        });

        const data = await response.json();

        if (response.ok && data.success) {
          // Close modal
          closeLogMemoryModal();

          // Show success message
          const savedSpace = currentUserSpaces.find(s => s.space_id === spaceId);
          showNotification(spaceId === currentSpaceId
            ? '✅ Saved'
            : `✅ Saved to ${savedSpace ? savedSpace.name : 'another space'}`);

          // Show it: if the list is filtered to another type, show all outcomes
          const typeFilter = document.getElementById('type-filter');
          if (typeFilter && typeFilter.value && typeFilter.value !== type) typeFilter.value = '';

          // Refresh the dashboard
          fetchStats();
          fetchDecisions();
        } else {
          alert(`❌ Failed to save: ${data.message || data.error || 'Unknown error'}`);
        }
      } catch (error) {
        console.error('Error saving memory:', error);
        alert('❌ Failed to save memory. Please try again.');
      }
    }

    function openEditModal() {
      if (currentDecisionIndex === null) return;

      const decision = allDecisions[currentDecisionIndex];

      // Pre-fill the form with current values
      document.getElementById('edit-decision-id').value = decision.id;
      document.getElementById('edit-decision-text').value = decision.text;
      document.getElementById('edit-decision-type').value = decision.type;
      document.getElementById('edit-decision-space').value = decision.space_id || '';
      document.getElementById('edit-decision-category').value = decision.category || '';
      document.getElementById('edit-epic-key').value = decision.epic_key || '';
      document.getElementById('edit-tags').value = decision.tags ? decision.tags.join(', ') : '';
      document.getElementById('edit-alternatives').value = decision.alternatives || '';

      // Swap the detail modal for the edit modal (without refreshing the list: closeEditModal reopens it by index)
      document.getElementById('detail-modal').classList.remove('active');
      document.getElementById('edit-modal').classList.add('active');
    }

    function closeEditModal() {
      document.getElementById('edit-modal').classList.remove('active');
      // Optionally reopen the detail modal
      if (currentDecisionIndex !== null) {
        openDetailModal(currentDecisionIndex);
      }
    }

    async function saveEdit(event) {
      event.preventDefault();

      const decisionId = document.getElementById('edit-decision-id').value;
      const text = document.getElementById('edit-decision-text').value.trim();
      const type = document.getElementById('edit-decision-type').value;
      const spaceId = document.getElementById('edit-decision-space').value;
      const category = document.getElementById('edit-decision-category').value || null;
      const epicKey = document.getElementById('edit-epic-key').value.trim();
      const tagsString = document.getElementById('edit-tags').value.trim();
      const alternatives = document.getElementById('edit-alternatives').value.trim();

      // Parse tags
      const tags = tagsString ? tagsString.split(',').map(t => t.trim()).filter(t => t.length > 0) : [];

      // Build update payload
      const updates = {
        text,
        type,
        space_id: spaceId,
        category,
        epic_key: epicKey || null,
        tags,
        alternatives: alternatives || null
      };

      try {
        const response = await fetch(`/api/decisions/${decisionId}?workspace_id=${WORKSPACE_ID}`, {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json'
          },
          body: JSON.stringify(updates)
        });

        if (response.ok) {
          closeEditModal();
          currentDecisionIndex = null;
          await fetchStats();
          await fetchDecisions();
          alert('Decision updated successfully!');
        } else {
          const error = await response.json();
          alert('Failed to update decision: ' + (error.error || 'Unknown error'));
        }
      } catch (err) {
        console.error('Error updating decision:', err);
        alert('Error updating decision. Please try again.');
      }
    }

    async function confirmDelete() {
      if (!deleteTargetId) return;

      // Disable delete button to prevent double-clicks
      const deleteBtn = document.querySelector('.modal-btn-delete');
      const originalText = deleteBtn.textContent;
      deleteBtn.disabled = true;
      deleteBtn.textContent = 'Deleting...';

      try {
        const response = await fetch(`/api/decisions/${deleteTargetId}?workspace_id=${WORKSPACE_ID}`, {
          method: 'DELETE'
        });

        const data = await response.json();

        if (response.ok) {
          console.log(`✅ Deleted decision #${deleteTargetId}`);

          // Show success message
          const successMsg = document.createElement('div');
          successMsg.className = 'success-toast';
          successMsg.textContent = `✅ Memory #${deleteTargetId} deleted successfully`;
          document.body.appendChild(successMsg);

          // Remove success message after 3 seconds
          setTimeout(() => {
            successMsg.remove();
          }, 3000);

          // Close modal and refresh data
          closeDeleteModal();
          fetchStats();
          fetchDecisions();
        } else {
          // Show specific error from backend
          const errorMessage = data.message || data.error || 'Failed to delete memory';
          console.error('Delete failed:', errorMessage);
          alert(`❌ ${errorMessage}`);

          // Re-enable button
          deleteBtn.disabled = false;
          deleteBtn.textContent = originalText;
        }
      } catch (err) {
        console.error('Delete error:', err);
        alert('❌ Network error. Please check your connection and try again.');

        // Re-enable button
        deleteBtn.disabled = false;
        deleteBtn.textContent = originalText;
      }
    }

    // Expose modal functions to window for onclick handlers and dashboard-new.js
    window.openDetailModal = openDetailModal;

    // Opens an item loaded elsewhere on the page (e.g. Home's open questions panel), even if the list is filtered out
    window.openDecision = function(decision) {
      let index = allDecisions.findIndex(d => d.id === decision.id);
      if (index < 0) {
        allDecisions.push(decision);
        index = allDecisions.length - 1;
      }
      openDetailModal(index);
    };
    window.closeDetailModal = closeDetailModal;
    window.openDeleteModal = openDeleteModal;
    window.closeDeleteModal = closeDeleteModal;
    window.confirmDelete = confirmDelete;
    window.openLogMemoryModal = openLogMemoryModal;
    window.closeLogMemoryModal = closeLogMemoryModal;
    window.submitLogMemory = submitLogMemory;
    window.openEditModal = openEditModal;
    window.closeEditModal = closeEditModal;
    window.saveEdit = saveEdit;
    window.deleteCurrentDecision = function() {
      if (currentDecisionIndex === null) return;
      const decision = allDecisions[currentDecisionIndex];
      if (decision) {
        openDeleteModal(decision.id);
      }
    };
    window.allDecisions = allDecisions;
    window.currentUser = currentUser;
    window.isCurrentUserAdmin = isCurrentUserAdmin;

    function exportToCSV() {
      const csv = [
        ['ID', 'Decision', 'Type', 'Category', 'Epic', 'Summary', 'Tags', 'Creator', 'Date'],
        ...allDecisions.map(d => [
          d.id,
          d.text,
          d.type || '',
          d.category || '',
          d.epic_key || '',
          (d.jira_data && d.jira_data.summary) || '',
          d.tags.join(','),
          d.creator,
          new Date(d.timestamp).toLocaleDateString()
        ])
      ].map(row => row.map(cell => `"${cell}"`).join(',')).join('\n');
      const blob = new Blob([csv], { type: 'text/csv' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'decisions.csv';
      a.click();
    }

    function setDatePreset(preset) {
      const today = new Date();
      const dateFrom = document.getElementById('date-from');
      const dateTo = document.getElementById('date-to');

      // Clear active state from all preset buttons
      document.querySelectorAll('.preset-btn').forEach(btn => btn.classList.remove('active'));
      event.target.classList.add('active');

      switch(preset) {
        case 'today':
          dateFrom.value = formatDate(today);
          dateTo.value = formatDate(today);
          break;
        case 'last7':
          const last7 = new Date(today);
          last7.setDate(today.getDate() - 7);
          dateFrom.value = formatDate(last7);
          dateTo.value = formatDate(today);
          break;
        case 'last30':
          const last30 = new Date(today);
          last30.setDate(today.getDate() - 30);
          dateFrom.value = formatDate(last30);
          dateTo.value = formatDate(today);
          break;
        case 'thisMonth':
          const firstDay = new Date(today.getFullYear(), today.getMonth(), 1);
          dateFrom.value = formatDate(firstDay);
          dateTo.value = formatDate(today);
          break;
        case 'lastMonth':
          const lastMonthStart = new Date(today.getFullYear(), today.getMonth() - 1, 1);
          const lastMonthEnd = new Date(today.getFullYear(), today.getMonth(), 0);
          dateFrom.value = formatDate(lastMonthStart);
          dateTo.value = formatDate(lastMonthEnd);
          break;
      }
      fetchDecisions();
    }

    function clearDateFilter() {
      document.getElementById('date-from').value = '';
      document.getElementById('date-to').value = '';
      document.querySelectorAll('.preset-btn').forEach(btn => btn.classList.remove('active'));
      fetchDecisions();
    }

    function formatDate(date) {
      const year = date.getFullYear();
      const month = String(date.getMonth() + 1).padStart(2, '0');
      const day = String(date.getDate()).padStart(2, '0');
      return `${year}-${month}-${day}`;
    }

    // Add event listeners only if elements exist (conditional for new dashboard design)
    const searchEl = document.getElementById('search');
    if (searchEl) searchEl.addEventListener('input', debounce(fetchDecisions, 500));

    const typeFilterEl = document.getElementById('type-filter');
    if (typeFilterEl) typeFilterEl.addEventListener('change', fetchDecisions);

    const categoryFilterEl = document.getElementById('category-filter');
    if (categoryFilterEl) categoryFilterEl.addEventListener('change', fetchDecisions);

    const epicFilterEl = document.getElementById('epic-filter');
    if (epicFilterEl) epicFilterEl.addEventListener('input', debounce(fetchDecisions, 500));

    const dateFromEl = document.getElementById('date-from');
    if (dateFromEl) dateFromEl.addEventListener('change', fetchDecisions);

    const dateToEl = document.getElementById('date-to');
    if (dateToEl) dateToEl.addEventListener('change', fetchDecisions);

    function debounce(func, wait) {
      let timeout;
      return function(...args) {
        clearTimeout(timeout);
        timeout = setTimeout(() => func.apply(this, args), wait);
      };
    }

    // Security: escape text before putting it in HTML (content and attribute values).
    // Anything from users, meetings or the AI goes through this, never raw into innerHTML.
    /** "In this thread · <topic>": opens the thread view (docs/specs/2026-10-thread-as-unit.md) */
    function renderDetailThread(decision) {
      const section = document.getElementById('detail-thread');
      if (!section) return;
      const topicId = typeof decision.topic_id === 'string' && /^top_[0-9a-f]{1,32}$/.test(decision.topic_id) ? decision.topic_id : null;
      if (!topicId) { section.style.display = 'none'; section.innerHTML = ''; return; }
      section.innerHTML = `<a href="/questions?topic=${encodeURIComponent(topicId)}" class="inline-flex items-center gap-1 text-sm font-semibold text-on-surface hover:underline">
        <span class="material-symbols-outlined text-base" aria-hidden="true">forum</span>${escapeHtml(t('threads.inThread'))}${decision.topic ? ` · ${escapeHtml(decision.topic)}` : ''}</a>`;
      section.style.display = '';
    }

    function escapeHtml(unsafe) {
      if (unsafe === null || unsafe === undefined) return '';
      return String(unsafe)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
    }

    // A value passed to a function in an inline handler: onclick="fn(${jsArg(name)})"
    function jsArg(value) {
      return escapeHtml(JSON.stringify(value === undefined ? null : value));
    }

    // Only https links (no javascript: URLs)
    function safeUrl(url) {
      return typeof url === 'string' && /^https:\/\//i.test(url) ? escapeHtml(url) : '#';
    }

    // Only hex colors in inline styles
    function safeColor(color) {
      return typeof color === 'string' && /^#[0-9a-f]{3,8}$/i.test(color) ? color : '#667eea';
    }

    // Close modals on overlay click (only if modals exist)
    const deleteModal = document.getElementById('delete-modal');
    if (deleteModal) {
      deleteModal.addEventListener('click', function(e) {
        if (e.target === this) closeDeleteModal();
      });
    }

    const detailModal = document.getElementById('detail-modal');
    if (detailModal) {
      detailModal.addEventListener('click', function(e) {
        if (e.target === this) closeDetailModal();
      });
    }

    // Close modals on Escape key
    document.addEventListener('keydown', function(e) {
      if (e.key === 'Escape') {
        closeDeleteModal();
        closeDetailModal();
        closeFeedbackModal();
      }
    });

    // Feedback Widget Functions
    function openFeedbackModal() {
      document.getElementById('feedback-modal').classList.add('active');
    }

    function closeFeedbackModal() {
      const modal = document.getElementById('feedback-modal');
      if (!modal) return; // not on every page (Home has none)
      modal.classList.remove('active');
      const form = document.getElementById('feedback-form');
      if (form) form.reset();
    }

    async function submitFeedback(event) {
      event.preventDefault();

      const type = document.getElementById('feedback-type').value;
      const text = document.getElementById('feedback-text').value.trim();
      const email = document.getElementById('feedback-email').value.trim();
      const submitBtn = document.getElementById('feedback-submit-btn');

      // Disable submit button during submission
      submitBtn.disabled = true;
      submitBtn.textContent = '📤 Sending...';

      const feedbackData = {
        type,
        feedback: text,
        email: email || null,
        workspace_id: WORKSPACE_ID,
        workspace_name: currentUser?.workspace_name || 'Unknown',
        user_name: currentUser?.user_name || 'Unknown',
        user_id: currentUser?.user_id || 'Unknown',
        timestamp: new Date().toISOString(),
        source: 'dashboard'
      };

      try {
        // Send to backend API (stores feedback and notifies the team)
        const response = await fetch('/api/feedback', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json'
          },
          body: JSON.stringify(feedbackData)
        });

        const result = await response.json();

        if (response.ok && result.success) {
          // Success
          alert('✅ Thank you for your feedback! We\'ve received it and will review it soon.');
          closeFeedbackModal();
        } else {
          throw new Error(result.error || 'Failed to submit feedback');
        }
      } catch (error) {
        console.error('Feedback submission error:', error);
        alert('⚠️ There was an issue submitting your feedback. Please try again or email us directly at cristiantumani@gmail.com');
      } finally {
        // Re-enable submit button
        submitBtn.disabled = false;
        submitBtn.textContent = '📤 Send Feedback';
      }
    }

    // Initialize feedback widget after DOM is loaded
    function initFeedbackWidget() {
      const feedbackToggle = document.getElementById('feedback-toggle');
      const feedbackModal = document.getElementById('feedback-modal');

      if (feedbackToggle) {
        feedbackToggle.addEventListener('click', openFeedbackModal);
      }

      if (feedbackModal) {
        feedbackModal.addEventListener('click', function(e) {
          if (e.target === this) closeFeedbackModal();
        });
      }
    }

    // ========== SPACES FUNCTIONALITY ==========

    // Show message when user has no accessible spaces
    async function showNoSpacesMessage() {
      // Hide loading indicator
      const loadingIndicator = document.getElementById('loading-indicator');
      if (loadingIndicator) loadingIndicator.style.display = 'none';

      // New dashboard (dashboard-new.html): every workspace gets a default space from
      // GET /api/spaces, so an empty list means spaces failed to load
      const mainContent = document.getElementById('main-content');
      if (mainContent && !document.getElementById('chat-view-container')) {
        mainContent.innerHTML = `
          <div class="max-w-xl mx-auto mt-24 text-center">
            <div style="font-size: 56px; margin-bottom: 16px;">📁</div>
            <h2 class="text-2xl font-bold mb-2">We couldn't load your spaces</h2>
            <p class="text-on-surface-variant mb-6">Decisions are organized in spaces. Refresh the page to try again. If this keeps happening, contact support.</p>
            <button type="button" class="modal-btn modal-btn-primary" onclick="window.location.reload()">Refresh</button>
          </div>`;
        return;
      }

      // Hide all decision-related UI elements
      const statsChat = document.getElementById('stats-chat');
      const statsClassic = document.getElementById('stats-classic');
      const classicView = document.getElementById('classic-view-container');
      const chatView = document.getElementById('chat-view-container');
      const heroSection = document.querySelector('.hero-banner');

      // Hide decision-related sections (stats, classic view, hero)
      if (statsChat) statsChat.style.display = 'none';
      if (statsClassic) statsClassic.style.display = 'none';
      if (classicView) classicView.style.display = 'none';
      if (heroSection) heroSection.style.display = 'none';

      // Show the chat view with empty state message
      if (chatView) {
        chatView.style.display = 'block'; // Make sure chat view is visible
        const chatWrapper = chatView.querySelector('.chat-view-wrapper');
        if (chatWrapper) {
          // Get workspace admin info
          let adminEmailHtml = '<p style="color: #616061; font-size: 14px; margin-top: 20px;">Contact your workspace administrator to be added to a space.</p>';

          try {
            const response = await fetch(`/api/workspace-admins?workspace_id=${WORKSPACE_ID}`);
            const data = await response.json();

            if (response.ok && data.admins && data.admins.length > 0) {
              const adminEmails = data.admins
                .filter(a => a.email)
                .map(a => `<a href="mailto:${escapeHtml(encodeURIComponent(a.email))}" style="color: #171717; text-decoration: none; font-weight: 600;">${escapeHtml(a.email)}</a>`)
                .join(', ');

              if (adminEmails) {
                adminEmailHtml = `
                  <div style="background: #F8F9FA; border-radius: 8px; padding: 20px; margin-top: 24px;">
                    <p style="color: #616061; font-size: 14px; margin: 0 0 8px 0;">
                      <strong>👤 Workspace Administrator${data.admins.length > 1 ? 's' : ''}:</strong>
                    </p>
                    <p style="color: #171717; font-size: 14px; margin: 0;">
                      ${adminEmails}
                    </p>
                  </div>
                `;
              }
            }
          } catch (error) {
            console.error('Failed to fetch workspace admins:', error);
          }

          // Show appropriate message based on admin status
          if (isCurrentUserAdmin) {
            // Admin sees inline space creation form
            chatWrapper.innerHTML = `
              <div style="display: flex; align-items: center; justify-content: center; height: 100%; padding: 40px;">
                <div style="max-width: 600px; width: 100%;">
                  <div style="text-align: center; margin-bottom: 32px;">
                    <div style="font-size: 64px; margin-bottom: 20px;">📁</div>
                    <h2 style="color: #1d1c1d; margin-bottom: 12px; font-size: 28px;">Create Your First Space</h2>
                    <p style="color: #616061; font-size: 16px; line-height: 1.6;">
                      Spaces help organize team decisions by department, project, or privacy level.
                    </p>
                  </div>

                  <!-- Inline Space Creation Form -->
                  <div style="background: white; border: 1px solid #E1E4E8; border-radius: 12px; padding: 32px; box-shadow: 0 2px 8px rgba(0,0,0,0.04);">
                    <form id="quick-create-space-form" onsubmit="handleQuickCreateSpace(event)">
                      <div style="margin-bottom: 20px;">
                        <label style="display: block; font-weight: 600; margin-bottom: 8px; color: #1d1c1d; font-size: 14px;">
                          Space Name *
                        </label>
                        <input
                          type="text"
                          id="quick-space-name"
                          required
                          placeholder="e.g., Product Team, Engineering, Marketing"
                          style="width: 100%; padding: 12px; border: 1px solid #E1E4E8; border-radius: 8px; font-size: 15px;"
                        />
                      </div>

                      <div style="margin-bottom: 20px;">
                        <label style="display: block; font-weight: 600; margin-bottom: 8px; color: #1d1c1d; font-size: 14px;">
                          Description
                        </label>
                        <textarea
                          id="quick-space-description"
                          placeholder="What's this space for?"
                          rows="2"
                          style="width: 100%; padding: 12px; border: 1px solid #E1E4E8; border-radius: 8px; font-size: 15px; resize: vertical;"
                        ></textarea>
                      </div>

                      <div style="margin-bottom: 24px;">
                        <label style="display: block; font-weight: 600; margin-bottom: 8px; color: #1d1c1d; font-size: 14px;">
                          Visibility *
                        </label>
                        <select
                          id="quick-space-visibility"
                          required
                          style="width: 100%; padding: 12px; border: 1px solid #E1E4E8; border-radius: 8px; font-size: 15px;"
                        >
                          <option value="public">🌐 Public - All workspace members can access</option>
                          <option value="shared">👥 Shared - Only invited members (you must add yourself)</option>
                          <option value="private">🔒 Private - Only invited members (you must add yourself)</option>
                        </select>
                        <small style="color: #616061; font-size: 13px; margin-top: 6px; display: block;">
                          You can change this later in Settings
                        </small>
                      </div>

                      <button
                        type="submit"
                        id="quick-create-btn"
                        style="width: 100%; padding: 14px; background: #0D0D0D; color: white; border: none; border-radius: 8px; font-weight: 600; font-size: 16px; cursor: pointer;"
                      >
                        ➕ Create Space
                      </button>
                    </form>

                    <div style="margin-top: 24px; padding-top: 24px; border-top: 1px solid #E1E4E8; text-align: center;">
                      <a href="/settings" style="color: #171717; text-decoration: none; font-size: 14px; font-weight: 600;">
                        Advanced Settings →
                      </a>
                    </div>
                  </div>

                  <div style="background: #F8F9FA; border-radius: 8px; padding: 20px; margin-top: 24px; text-align: left;">
                    <p style="color: #616061; font-size: 14px; margin: 0 0 12px 0;">
                      <strong>💡 Next Steps:</strong>
                    </p>
                    <ul style="color: #616061; font-size: 14px; margin: 0; padding-left: 20px;">
                      <li style="margin-bottom: 8px;">Create your first space</li>
                      <li style="margin-bottom: 8px;">Invite team members to your workspace</li>
                      <li>Add members to specific spaces in Settings</li>
                    </ul>
                  </div>
                </div>
              </div>
            `;
          } else {
            // Regular member sees message to contact admin
            chatWrapper.innerHTML = `
              <div style="display: flex; align-items: center; justify-content: center; height: 100%; padding: 40px;">
                <div style="max-width: 600px; text-align: center;">
                  <div style="font-size: 64px; margin-bottom: 20px;">🔒</div>
                  <h2 style="color: #1d1c1d; margin-bottom: 12px; font-size: 28px;">No Spaces Available</h2>
                  <p style="color: #616061; font-size: 16px; line-height: 1.6; margin-bottom: 16px;">
                    You're in the <strong>${escapeHtml(currentUser.workspace_name || WORKSPACE_ID)}</strong> workspace, but you haven't been added to any spaces yet.
                  </p>
                  <p style="color: #616061; font-size: 16px; line-height: 1.6;">
                    Spaces are where teams organize and share decisions. Please contact your workspace administrator to be added to a space.
                  </p>
                  ${adminEmailHtml}
                </div>
              </div>
            `;
          }
        }
      }
    }

    // Load all accessible spaces for the current user
    // Handle quick space creation from empty state
    async function handleQuickCreateSpace(event) {
      event.preventDefault();

      const submitBtn = document.getElementById('quick-create-btn');
      const originalBtnText = submitBtn.textContent;
      submitBtn.disabled = true;
      submitBtn.textContent = '⏳ Creating...';

      try {
        const name = document.getElementById('quick-space-name').value.trim();
        const description = document.getElementById('quick-space-description').value.trim();
        const visibility = document.getElementById('quick-space-visibility').value;

        const response = await fetch('/api/spaces', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            workspace_id: WORKSPACE_ID,
            name: name,
            description: description || '',
            visibility: visibility
          })
        });

        const data = await response.json();

        if (response.ok) {
          console.log('✅ Space created successfully:', data);

          // Show "Add Members" step
          showAddMembersStep(data.space);
        } else {
          alert(`Failed to create space: ${data.error || 'Unknown error'}`);
          submitBtn.disabled = false;
          submitBtn.textContent = originalBtnText;
        }
      } catch (error) {
        console.error('❌ Failed to create space:', error);
        alert('Failed to create space. Please try again.');
        submitBtn.disabled = false;
        submitBtn.textContent = originalBtnText;
      }
    }

    // Show "Add Members" step after space creation
    function showAddMembersStep(space) {
      const chatView = document.getElementById('chat-view-container');
      const chatWrapper = chatView.querySelector('.chat-view-wrapper');

      if (chatWrapper) {
        chatWrapper.innerHTML = `
          <div style="display: flex; align-items: center; justify-content: center; height: 100%; padding: 40px;">
            <div style="max-width: 600px; width: 100%;">
              <div style="text-align: center; margin-bottom: 32px;">
                <div style="font-size: 64px; margin-bottom: 20px;">✅</div>
                <h2 style="color: #1d1c1d; margin-bottom: 12px; font-size: 28px;">Space Created!</h2>
                <p style="color: #616061; font-size: 16px; line-height: 1.6;">
                  <strong>${escapeHtml(space.settings.icon)} ${escapeHtml(space.name)}</strong> is ready.
                </p>
              </div>

              <!-- Add Members Form -->
              <div style="background: white; border: 1px solid #E1E4E8; border-radius: 12px; padding: 32px; box-shadow: 0 2px 8px rgba(0,0,0,0.04);">
                <h3 style="margin: 0 0 8px 0; font-size: 18px; color: #1d1c1d;">Invite Team Members (Optional)</h3>
                <p style="color: #616061; font-size: 14px; margin: 0 0 20px 0;">
                  Send email invitations to add people to this space. You can also do this later in Settings.
                </p>

                <form id="add-members-form" onsubmit="handleAddMembers(event, ${jsArg(space.space_id)}, ${jsArg(space.name)})">
                  <div style="margin-bottom: 20px;">
                    <label style="display: block; font-weight: 600; margin-bottom: 8px; color: #1d1c1d; font-size: 14px;">
                      Email Addresses
                    </label>
                    <textarea
                      id="member-emails"
                      placeholder="Enter email addresses (one per line)&#10;john@company.com&#10;jane@company.com"
                      rows="4"
                      style="width: 100%; padding: 12px; border: 1px solid #E1E4E8; border-radius: 8px; font-size: 15px; resize: vertical; font-family: inherit;"
                    ></textarea>
                    <small style="color: #616061; font-size: 13px; margin-top: 6px; display: block;">
                      Enter one email per line. They'll be invited to the workspace and added to this space.
                    </small>
                  </div>

                  <div style="margin-bottom: 24px;">
                    <label style="display: block; font-weight: 600; margin-bottom: 8px; color: #1d1c1d; font-size: 14px;">
                      Space Role
                    </label>
                    <select
                      id="member-space-role"
                      style="width: 100%; padding: 12px; border: 1px solid #E1E4E8; border-radius: 8px; font-size: 15px;"
                    >
                      <option value="member">Member - Can create and edit own decisions</option>
                      <option value="admin">Admin - Can manage space and all decisions</option>
                      <option value="viewer">Viewer - Read-only access</option>
                    </select>
                  </div>

                  <div style="display: flex; gap: 12px;">
                    <button
                      type="button"
                      onclick="window.location.reload()"
                      style="flex: 1; padding: 14px; background: #E1E4E8; color: #1d1c1d; border: none; border-radius: 8px; font-weight: 600; font-size: 16px; cursor: pointer;"
                    >
                      Skip for Now
                    </button>
                    <button
                      type="submit"
                      id="send-invites-btn"
                      style="flex: 1; padding: 14px; background: #0D0D0D; color: white; border: none; border-radius: 8px; font-weight: 600; font-size: 16px; cursor: pointer;"
                    >
                      📧 Send Invites
                    </button>
                  </div>
                </form>

                <div id="invite-results" style="margin-top: 20px; display: none;"></div>
              </div>
            </div>
          </div>
        `;
      }
    }

    // Handle adding members after space creation
    async function handleAddMembers(event, spaceId, spaceName) {
      event.preventDefault();

      const emailsText = document.getElementById('member-emails').value.trim();
      const spaceRole = document.getElementById('member-space-role').value;
      const submitBtn = document.getElementById('send-invites-btn');
      const resultsDiv = document.getElementById('invite-results');

      if (!emailsText) {
        alert('Please enter at least one email address');
        return;
      }

      // Parse emails (split by newline or comma)
      const emails = emailsText
        .split(/[\n,]/)
        .map(e => e.trim())
        .filter(e => e.length > 0 && e.includes('@'));

      if (emails.length === 0) {
        alert('Please enter valid email addresses');
        return;
      }

      submitBtn.disabled = true;
      submitBtn.textContent = '⏳ Sending invites...';

      try {
        const results = [];

        // Send invites sequentially
        for (const email of emails) {
          try {
            const response = await fetch('/api/invites', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                workspace_id: WORKSPACE_ID,
                email: email,
                role: 'member',  // Workspace role
                space_id: spaceId,
                space_role: spaceRole,
                expires_in_days: 30
              })
            });

            const data = await response.json();

            if (response.ok) {
              results.push({ email, success: true, message: 'Invite sent' });
            } else {
              results.push({ email, success: false, message: data.error || 'Failed' });
            }
          } catch (error) {
            results.push({ email, success: false, message: 'Network error' });
          }
        }

        // Show results
        const successCount = results.filter(r => r.success).length;
        const failCount = results.filter(r => !r.success).length;

        resultsDiv.style.display = 'block';
        resultsDiv.innerHTML = `
          <div style="background: ${successCount > 0 ? '#F0F7FF' : '#FFF5F5'}; border: 1px solid ${successCount > 0 ? '#171717' : '#E53E3E'}; border-radius: 8px; padding: 16px;">
            <p style="margin: 0 0 8px 0; font-weight: 600; color: #1d1c1d;">
              ${successCount > 0 ? '✅' : '❌'} ${successCount} invite(s) sent successfully
              ${failCount > 0 ? `, ${failCount} failed` : ''}
            </p>
            ${results.map(r => `
              <div style="font-size: 13px; color: #616061; margin-top: 4px;">
                ${r.success ? '✅' : '❌'} ${escapeHtml(r.email)} - ${escapeHtml(r.message)}
              </div>
            `).join('')}
          </div>

          <button
            onclick="window.location.reload()"
            style="width: 100%; margin-top: 16px; padding: 14px; background: #0D0D0D; color: white; border: none; border-radius: 8px; font-weight: 600; font-size: 16px; cursor: pointer;"
          >
            Go to Dashboard
          </button>
        `;

        submitBtn.style.display = 'none';

      } catch (error) {
        console.error('❌ Failed to send invites:', error);
        alert('Failed to send invites. Please try again.');
        submitBtn.disabled = false;
        submitBtn.textContent = '📧 Send Invites';
      }
    }

    let bootstrapSpacesUsed = false;

    /** Spaces the user can open (workspace admins also list spaces they only manage) */
    function readableSpaces(spaces) {
      return spaces.filter(space => space.can_read !== false);
    }

    async function loadSpaces() {
      if (bootstrap && bootstrap.spaces && !bootstrapSpacesUsed) {
        bootstrapSpacesUsed = true;
        allSpaces = bootstrap.spaces;
        currentUserSpaces = readableSpaces(bootstrap.spaces);
        return;
      }
      try {
        console.log('🔍 Loading spaces for workspace:', WORKSPACE_ID);
        const response = await fetch(`/api/spaces?workspace_id=${WORKSPACE_ID}`);
        const data = await response.json();

        console.log('🔍 Spaces API response:', { status: response.status, ok: response.ok, data });

        if (response.ok && data.spaces) {
          console.log('✅ Loaded', data.spaces.length, 'spaces');
          allSpaces = data.spaces;
          currentUserSpaces = readableSpaces(data.spaces);
          // Note: Space selection is now handled by initializeSpaceContext()
        } else {
          console.warn('⚠️  Failed to load spaces:', data);
        }
      } catch (error) {
        console.error('❌ Failed to load spaces:', error);
      }
    }

    // Initialize space context with priority-based selection
    async function initializeSpaceContext() {
      console.log('🎯 Initializing space context...');

      // With a single space (the usual case: your personal space) every space control is hidden
      document.body.classList.toggle('single-space', currentUserSpaces.length <= 1);

      // 1. Check if user has any accessible spaces
      if (currentUserSpaces.length === 0) {
        console.log('⚠️ No accessible spaces');
        await showNoSpacesMessage();
        return;
      }

      // 2. Determine which space to select (priority order)
      let selectedSpaceId = null;

      // Priority 1: URL parameter
      const urlParams = new URLSearchParams(window.location.search);
      const urlSpaceId = urlParams.get('space');
      if (urlSpaceId && currentUserSpaces.find(s => s.space_id === urlSpaceId)) {
        selectedSpaceId = urlSpaceId;
        console.log('📍 Space selected from URL:', selectedSpaceId);
      }

      // Priority 2: localStorage
      if (!selectedSpaceId) {
        const savedSpaceId = localStorage.getItem('corteza_last_space_id');
        if (savedSpaceId && currentUserSpaces.find(s => s.space_id === savedSpaceId)) {
          selectedSpaceId = savedSpaceId;
          console.log('💾 Space restored from localStorage:', selectedSpaceId);
        }
      }

      // Priority 3: your personal space, else the workspace default
      if (!selectedSpaceId) {
        const defaultSpace = currentUserSpaces.find(s => s.is_personal) || currentUserSpaces.find(s => s.is_default);
        if (defaultSpace) {
          selectedSpaceId = defaultSpace.space_id;
          console.log('⭐ Using default space:', selectedSpaceId);
        }
      }

      // Priority 4: First accessible space (single space user)
      if (!selectedSpaceId) {
        selectedSpaceId = currentUserSpaces[0].space_id;
        console.log('📂 Auto-selecting only accessible space:', selectedSpaceId);
      }

      // 3. Set current space
      currentSpaceId = selectedSpaceId;

      // 4. Populate space selectors FIRST (must happen before setting selected value)
      populateSpaceSelectors();

      // 5. Then set the selected value
      updateSpaceSelectors(currentSpaceId);
      updateContextBarSpace();
      updateURLWithSpace(currentSpaceId, false); // Don't create history entry

      // 6. Save to localStorage
      localStorage.setItem('corteza_last_space_id', currentSpaceId);

      console.log('✅ Space context initialized:', currentSpaceId);
    }

    // Update URL with space parameter
    function updateURLWithSpace(spaceId, addToHistory = true) {
      const url = new URL(window.location);
      url.searchParams.set('space', spaceId);

      if (addToHistory) {
        history.pushState({ space: spaceId }, '', url);
      } else {
        history.replaceState({ space: spaceId }, '', url);
      }
    }

    // Populate all space selector dropdowns
    function populateSpaceSelectors() {
      console.log('🔍 Populating space selectors with', currentUserSpaces.length, 'spaces');

      // Populate hero space filter
      const heroFilter = document.getElementById('space-filter-hero');
      if (heroFilter) {
        heroFilter.innerHTML = ''; // No default placeholder
        currentUserSpaces.forEach(space => {
          console.log('  Adding space:', space.name, space.space_id);
          const option = document.createElement('option');
          option.value = space.space_id;
          option.textContent = `${space.settings.icon} ${space.name}`;
          if (space.visibility === 'private') {
            option.textContent += ' 🔒';
          }
          heroFilter.appendChild(option);
        });

        // Attach event listener programmatically
        heroFilter.removeEventListener('change', window.handleSpaceChange); // Remove old listener if exists
        heroFilter.addEventListener('change', window.handleSpaceChange);
        console.log('✅ Event listener attached to space-filter-hero');
      } else {
        console.warn('⚠️  space-filter-hero element not found');
      }

      // Populate classic view space filter
      const classicFilter = document.getElementById('space-filter');
      if (classicFilter) {
        classicFilter.innerHTML = ''; // No default placeholder or "All Spaces" option
        currentUserSpaces.forEach(space => {
          const option = document.createElement('option');
          option.value = space.space_id;
          option.textContent = `${space.settings.icon} ${space.name}`;
          if (space.visibility === 'private') {
            option.textContent += ' 🔒';
          }
          classicFilter.appendChild(option);
        });

        // Attach event listener programmatically
        classicFilter.removeEventListener('change', window.handleSpaceChange); // Remove old listener if exists
        classicFilter.addEventListener('change', window.handleSpaceChange);
        console.log('✅ Event listener attached to space-filter');
      }

      // Populate chat view space filter
      const chatFilter = document.getElementById('space-filter-chat');
      if (chatFilter) {
        chatFilter.innerHTML = ''; // No default placeholder
        currentUserSpaces.forEach(space => {
          const option = document.createElement('option');
          option.value = space.space_id;
          option.textContent = `${space.settings.icon} ${space.name}`;
          if (space.visibility === 'private') {
            option.textContent += ' 🔒';
          }
          chatFilter.appendChild(option);
        });

        // Attach event listener programmatically
        chatFilter.removeEventListener('change', window.handleSpaceChange); // Remove old listener if exists
        chatFilter.addEventListener('change', window.handleSpaceChange);
        console.log('✅ Event listener attached to space-filter-chat');
      }

      // Note: Space selection is now handled by initializeSpaceContext()
      // Note: Log Memory modal no longer has space dropdown - uses current space

      // Populate Edit Decision modal space selector
      const editSpace = document.getElementById('edit-decision-space');
      if (editSpace) {
        editSpace.innerHTML = '';

        const creatableSpaces = currentUserSpaces.filter(s =>
          s.visibility === 'public' ||
          s.is_owner ||
          s.user_role === 'admin' ||
          s.user_role === 'member'
        );

        creatableSpaces.forEach(space => {
          const option = document.createElement('option');
          option.value = space.space_id;
          option.textContent = `${space.settings.icon} ${space.name}`;
          editSpace.appendChild(option);
        });
      }
    }

    // Update space selectors to show current selection
    function updateSpaceSelectors(spaceId) {
      console.log(`🔧 updateSpaceSelectors called with: ${spaceId}`);
      const heroFilter = document.getElementById('space-filter-hero');
      const classicFilter = document.getElementById('space-filter');
      const chatFilter = document.getElementById('space-filter-chat');

      if (heroFilter) {
        console.log(`   - Setting space-filter-hero from ${heroFilter.value} to ${spaceId}`);
        heroFilter.value = spaceId || '';
      }
      if (classicFilter) {
        console.log(`   - Setting space-filter from ${classicFilter.value} to ${spaceId}`);
        classicFilter.value = spaceId || '';
        console.log(`   - space-filter now has value: ${classicFilter.value}`);
      }
      if (chatFilter) {
        console.log(`   - Setting space-filter-chat from ${chatFilter.value} to ${spaceId}`);
        chatFilter.value = spaceId || '';
      }
    }

    // Show notification toast
    function showNotification(message) {
      console.log(`📢 ${message}`);

      // Create toast notification
      const toast = document.createElement('div');
      toast.style.cssText = `
        position: fixed;
        top: 24px;
        right: 24px;
        background: #333;
        color: white;
        padding: 16px 24px;
        border-radius: 8px;
        box-shadow: 0 4px 12px rgba(0,0,0,0.15);
        z-index: 10000;
        font-size: 14px;
        font-weight: 500;
        animation: slideIn 0.3s ease-out;
      `;
      toast.textContent = message;

      // Add animation
      const style = document.createElement('style');
      style.textContent = `
        @keyframes slideIn {
          from { transform: translateX(400px); opacity: 0; }
          to { transform: translateX(0); opacity: 1; }
        }
        @keyframes slideOut {
          from { transform: translateX(0); opacity: 1; }
          to { transform: translateX(400px); opacity: 0; }
        }
      `;
      if (!document.querySelector('style[data-toast-styles]')) {
        style.setAttribute('data-toast-styles', 'true');
        document.head.appendChild(style);
      }

      document.body.appendChild(toast);

      // Remove after 3 seconds
      setTimeout(() => {
        toast.style.animation = 'slideOut 0.3s ease-out';
        setTimeout(() => toast.remove(), 300);
      }, 3000);
    }

    // Handle space filter change (exposed globally for HTML onchange)
    window.handleSpaceChange = async function() {
      console.log('🔄 handleSpaceChange called');
      const heroFilter = document.getElementById('space-filter-hero');
      const classicFilter = document.getElementById('space-filter');
      const chatFilter = document.getElementById('space-filter-chat');

      // Get value from whichever filter triggered the change
      const newSpaceId = (heroFilter?.value || classicFilter?.value || chatFilter?.value);
      console.log(`   - Old space: ${currentSpaceId}`);
      console.log(`   - New space: ${newSpaceId}`);

      // ENFORCE: Space must be selected
      if (!newSpaceId) {
        alert('You must select a space to continue');
        updateSpaceSelectors(currentSpaceId); // Restore previous selection
        return;
      }

      // VALIDATE: User has access to this space
      const hasAccess = currentUserSpaces.find(s => s.space_id === newSpaceId);
      if (!hasAccess) {
        alert('You do not have access to this space');
        updateSpaceSelectors(currentSpaceId); // Restore previous selection
        return;
      }

      // Update current space
      currentSpaceId = newSpaceId;
      updateSpaceSelectors(currentSpaceId);
      updateContextBarSpace();
      updateURLWithSpace(currentSpaceId, true); // Add to history
      localStorage.setItem('corteza_last_space_id', currentSpaceId);

      console.log(`   ✅ Space updated to: ${currentSpaceId}`);
      console.log('   🔄 Fetching decisions for new space...');

      // Reload decisions with new space filter
      await fetchDecisions();
      fetchPendingSuggestions();

      // Show notification
      const currentSpace = currentUserSpaces.find(s => s.space_id === currentSpaceId);
      if (currentSpace) {
        showNotification(`Switched to ${currentSpace.settings?.icon || '📁'} ${currentSpace.name}`);
      }
    };

    // Update the context bar with current space name
    function updateContextBarSpace() {
      const contextSpace = document.getElementById('context-space');
      if (!contextSpace) return;

      if (!currentSpaceId) {
        contextSpace.textContent = 'No space selected';
        return;
      }

      // Find the current space in allSpaces
      const currentSpace = allSpaces.find(s => s.space_id === currentSpaceId);
      if (currentSpace) {
        const icon = currentSpace.settings?.icon || '📁';
        const name = currentSpace.name;
        const visibility = currentSpace.visibility === 'private' ? ' 🔒' : '';
        contextSpace.textContent = `${icon} ${name}${visibility}`;
      } else {
        contextSpace.textContent = 'Unknown space';
      }
    }

    // ========== SPACE MANAGEMENT MOVED TO SETTINGS ==========
    // Space management UI (create, edit, delete, members) is now in Settings page
    // Dashboard only handles space selection/filtering

    // Space management functions removed - now handled in Settings page
    // Users should go to Settings > Spaces to manage spaces

    // ========== END SPACES FUNCTIONALITY ==========

    // Load spaces list in manager
    async function loadSpacesList() {
      const container = document.getElementById('spaces-list');
      if (!container) return;

      container.innerHTML = '<div class="loading">Loading spaces...</div>';

      try {
        const response = await fetch(`/api/spaces?workspace_id=${WORKSPACE_ID}`);
        const data = await response.json();

        if (response.ok && data.spaces) {
          container.innerHTML = '';

          if (data.spaces.length === 0) {
            container.innerHTML = '<div class="empty-state">No spaces yet. Create your first space!</div>';
            return;
          }

          data.spaces.forEach(space => {
            const spaceCard = createSpaceCard(space);
            container.appendChild(spaceCard);
          });
        } else {
          container.innerHTML = '<div class="error">Failed to load spaces</div>';
        }
      } catch (error) {
        console.error('Failed to load spaces:', error);
        container.innerHTML = '<div class="error">Failed to load spaces</div>';
      }
    }

    // Create space card element
    function createSpaceCard(space) {
      const card = document.createElement('div');
      card.className = 'space-card';
      card.style.borderLeft = `4px solid ${safeColor(space.settings.color)}`;

      const visibilityIcon = space.visibility === 'private' ? '🔒' :
                           space.visibility === 'shared' ? '👥' : '🌐';

      card.innerHTML = `
        <div class="space-header">
          <span class="space-icon-large">${escapeHtml(space.settings.icon)}</span>
          <div class="space-info">
            <h4>${escapeHtml(space.name)}</h4>
            <p class="space-description">${escapeHtml(space.description || 'No description')}</p>
            <div class="space-meta">
              <span class="space-visibility">${visibilityIcon} ${escapeHtml(space.visibility)}</span>
              <span>${escapeHtml(space.decision_count || 0)} memories</span>
              ${space.is_default ? '<span class="badge-default">Default</span>' : ''}
            </div>
          </div>
        </div>
        <div class="space-actions">
          ${space.can_modify ? `
            <button onclick="editSpace(${jsArg(space.space_id)})" class="btn-icon" title="Edit">
              ⚙️
            </button>
          ` : ''}
          ${space.visibility === 'shared' && space.can_modify ? `
            <button onclick="manageMembers(${jsArg(space.space_id)}, ${jsArg(space.name)})" class="btn-icon" title="Members">
              👥
            </button>
          ` : ''}
          ${!space.is_default && space.is_owner ? `
            <button onclick="deleteSpace(${jsArg(space.space_id)}, ${jsArg(space.name)})" class="btn-icon danger" title="Delete">
              🗑️
            </button>
          ` : ''}
        </div>
      `;

      return card;
    }

    // Create new space
    async function createSpace(event) {
      event.preventDefault();

      const name = document.getElementById('space-name').value.trim();
      const description = document.getElementById('space-description').value.trim();
      const visibility = document.getElementById('space-visibility').value;
      const icon = document.getElementById('space-icon').value || '📁';
      const color = document.getElementById('space-color').value;

      try {
        const response = await fetch('/api/spaces', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            workspace_id: WORKSPACE_ID,
            name: name,
            description: description,
            visibility: visibility,
            settings: {
              icon: icon,
              color: color
            }
          })
        });

        const data = await response.json();

        if (response.ok) {
          alert('✅ Space created successfully!');
          resetCreateSpaceForm();
          await loadSpaces();
          await loadSpacesList();
          showSpaceTab('my-spaces');
        } else {
          alert('❌ Failed to create space: ' + (data.error || 'Unknown error'));
        }
      } catch (error) {
        console.error('Failed to create space:', error);
        alert('❌ Failed to create space');
      }
    }

    // Reset create space form
    function resetCreateSpaceForm() {
      document.getElementById('create-space-form').reset();
      document.getElementById('space-icon').value = '📁';
      document.getElementById('space-color').value = '#667eea';
      // Note: visibility defaults to 'private' in HTML
    }

    // Edit space
    function editSpace(spaceId) {
      const space = allSpaces.find(s => s.space_id === spaceId);
      if (!space) return;

      document.getElementById('edit-space-id').value = space.space_id;
      document.getElementById('edit-space-name').value = space.name;
      document.getElementById('edit-space-description').value = space.description || '';
      document.getElementById('edit-space-visibility').value = space.visibility;
      document.getElementById('edit-space-icon').value = space.settings.icon;
      document.getElementById('edit-space-color').value = space.settings.color;

      const modal = document.getElementById('edit-space-modal');
      if (modal) {
        modal.style.display = 'flex';
      }
    }

    // Close edit space modal
    function closeEditSpaceModal() {
      const modal = document.getElementById('edit-space-modal');
      if (modal) {
        modal.style.display = 'none';
      }
    }

    // Save space edits
    async function saveSpaceEdit(event) {
      event.preventDefault();

      const spaceId = document.getElementById('edit-space-id').value;
      const name = document.getElementById('edit-space-name').value.trim();
      const description = document.getElementById('edit-space-description').value.trim();
      const visibility = document.getElementById('edit-space-visibility').value;
      const icon = document.getElementById('edit-space-icon').value;
      const color = document.getElementById('edit-space-color').value;

      try {
        const response = await fetch(`/api/spaces/${spaceId}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            workspace_id: WORKSPACE_ID,
            name: name,
            description: description,
            visibility: visibility,
            settings: {
              icon: icon,
              color: color
            }
          })
        });

        if (response.ok) {
          alert('✅ Space updated successfully!');
          closeEditSpaceModal();
          await loadSpaces();
          await loadSpacesList();
        } else {
          const data = await response.json();
          alert('❌ Failed to update space: ' + (data.error || 'Unknown error'));
        }
      } catch (error) {
        console.error('Failed to update space:', error);
        alert('❌ Failed to update space');
      }
    }

    // Delete space
    async function deleteSpace(spaceId, spaceName) {
      if (!confirm(`Are you sure you want to delete the space "${spaceName}"? This action cannot be undone.`)) {
        return;
      }

      try {
        const response = await fetch(`/api/spaces/${spaceId}?workspace_id=${WORKSPACE_ID}`, {
          method: 'DELETE'
        });

        if (response.ok) {
          alert('✅ Space deleted successfully!');
          await loadSpaces();
          await loadSpacesList();

          // Clear space filter if deleted space was selected
          if (currentSpaceId === spaceId) {
            currentSpaceId = null;
            localStorage.removeItem('corteza_last_space_id');
            updateSpaceSelectors(null);
            await fetchDecisions();
          }
        } else {
          const data = await response.json();
          alert('❌ Failed to delete space: ' + (data.error || 'Unknown error'));
        }
      } catch (error) {
        console.error('Failed to delete space:', error);
        alert('❌ Failed to delete space');
      }
    }

    // Manage space members
    function manageMembers(spaceId, spaceName) {
      document.getElementById('members-space-name').textContent = spaceName;
      document.getElementById('add-member-form').dataset.spaceId = spaceId;

      const modal = document.getElementById('space-members-modal');
      if (modal) {
        modal.style.display = 'flex';
        loadSpaceMembers(spaceId);
      }
    }

    // Close space members modal
    function closeSpaceMembersModal() {
      const modal = document.getElementById('space-members-modal');
      if (modal) {
        modal.style.display = 'none';
      }
    }

    // Load space members
    async function loadSpaceMembers(spaceId) {
      const container = document.getElementById('current-members');
      if (!container) return;

      container.innerHTML = '<div class="loading">Loading members...</div>';

      try {
        const response = await fetch(`/api/spaces/${spaceId}/members?workspace_id=${WORKSPACE_ID}`);
        const data = await response.json();

        if (response.ok && data.members) {
          container.innerHTML = '';

          if (data.members.length === 0) {
            container.innerHTML = '<div class="empty-state">No members yet. Add members below!</div>';
            return;
          }

          data.members.forEach(member => {
            const memberCard = document.createElement('div');
            memberCard.className = 'member-card';
            memberCard.innerHTML = `
              <div class="member-info">
                <strong>${escapeHtml(member.user_name)}</strong>
                <span class="member-role">${escapeHtml(member.role)}</span>
              </div>
              <button onclick="removeSpaceMemberConfirm(${jsArg(spaceId)}, ${jsArg(member.user_id)}, ${jsArg(member.user_name)})" class="btn-icon danger" title="Remove">
                ✕
              </button>
            `;
            container.appendChild(memberCard);
          });
        }
      } catch (error) {
        console.error('Failed to load members:', error);
        container.innerHTML = '<div class="error">Failed to load members</div>';
      }
    }

    // Add space member
    async function addSpaceMember(event) {
      event.preventDefault();

      const form = event.target;
      const spaceId = form.dataset.spaceId;
      const userId = document.getElementById('member-user-id').value.trim();
      const userName = document.getElementById('member-user-name').value.trim() || userId;
      const role = document.getElementById('member-role').value;

      try {
        const response = await fetch(`/api/spaces/${spaceId}/members`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            workspace_id: WORKSPACE_ID,
            user_id: userId,
            user_name: userName,
            role: role
          })
        });

        if (response.ok) {
          alert('✅ Member added successfully!');
          form.reset();
          await loadSpaceMembers(spaceId);
        } else {
          const data = await response.json();
          alert('❌ Failed to add member: ' + (data.error || 'Unknown error'));
        }
      } catch (error) {
        console.error('Failed to add member:', error);
        alert('❌ Failed to add member');
      }
    }

    // Remove space member with confirmation
    async function removeSpaceMemberConfirm(spaceId, userId, userName) {
      if (!confirm(`Remove ${userName} from this space?`)) {
        return;
      }

      try {
        const response = await fetch(`/api/spaces/${spaceId}/members/${userId}?workspace_id=${WORKSPACE_ID}`, {
          method: 'DELETE'
        });

        if (response.ok) {
          alert('✅ Member removed successfully!');
          await loadSpaceMembers(spaceId);
        } else {
          const data = await response.json();
          alert('❌ Failed to remove member: ' + (data.error || 'Unknown error'));
        }
      } catch (error) {
        console.error('Failed to remove member:', error);
        alert('❌ Failed to remove member');
      }
    }

    // ========== END SPACES FUNCTIONALITY ==========

    // Initialize dashboard - check auth first, then load data
    (async function init() {
      try {
        console.log('🚀 Dashboard init starting...');

        // Stats only need the workspace: start them now, don't block the page on them
        fetchStats().catch(() => {});

        // With preloaded data nothing below waits on the network, so let the page's
        // other scripts (dashboard-new.js overrides rendering) load first
        if (document.readyState === 'loading') {
          await new Promise(resolve => document.addEventListener('DOMContentLoaded', resolve, { once: true }));
        }

        // Parallelize auth and spaces loading for better performance
        const [authenticated] = await Promise.all([
          checkAuth(),
          loadSpaces()  // Can run in parallel since WORKSPACE_ID is pre-set in HTML
        ]);

        if (!authenticated) {
          console.log('❌ Not authenticated, init aborted');
          return;
        }

        console.log('📊 Spaces loaded:', currentUserSpaces.length, 'accessible spaces');

        // Initialize space context (handles no spaces, URL params, localStorage, etc.)
        await initializeSpaceContext();

        // If no spaces available, initializeSpaceContext() shows the no-spaces message
        if (currentUserSpaces.length === 0) {
          return; // Don't load decisions/stats if no spaces
        }

        // User has spaces - load data first, then show UI
        console.log('📁 Current space:', currentSpaceId);

        console.log('📥 Loading initial decisions...');
        // Decisions are what the page shows first; stats fill in when they arrive
        await fetchDecisions();
        console.log('✅ Initial data loaded');
        fetchPendingSuggestions();

        // Now hide loading indicator and show UI
        const loadingIndicator = document.getElementById('loading-indicator');
        if (loadingIndicator) {
          loadingIndicator.style.display = 'none';
          console.log('✅ Loading indicator hidden');
        }

        // Ensure hero banner stays hidden (we're in chat view by default)
        const heroSection = document.querySelector('.hero-banner');
        if (heroSection) heroSection.style.display = 'none';

        const statsChat = document.getElementById('stats-chat');
        if (statsChat) statsChat.style.display = 'flex';

        const chatView = document.getElementById('chat-view-container');
        if (chatView) chatView.style.display = 'block';

        console.log('✅ UI shown, setting up auto-refresh');

        // Set up auto-refresh
        setInterval(() => { fetchStats(); fetchDecisions(); }, 30000);

        // Initialize view toggle button
        const viewToggleBtn = document.getElementById('view-toggle-btn');
        if (viewToggleBtn) {
          viewToggleBtn.addEventListener('click', () => toggleView());
        }

        // Initialize chat interface (main Chat View)
        const chatSendMain = document.getElementById('chat-send-main');
        const chatInputMain = document.getElementById('chat-input-main');

        if (chatSendMain) {
          chatSendMain.addEventListener('click', sendChatMessage);
        }

        if (chatInputMain) {
          chatInputMain.addEventListener('keypress', (e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              sendChatMessage();
            }
          });
        }

        // Load saved view preference (default to Chat View)
        loadViewPreference();

        // "Log manually" from other pages links here with ?log=1
        if (new URLSearchParams(window.location.search).get('log') === '1' && typeof openLogMemoryModal === 'function') {
          window.history.replaceState({}, '', window.location.pathname);
          openLogMemoryModal();
        }

        console.log('✅ Dashboard initialization complete');
      } catch (error) {
        console.error('❌ Dashboard initialization failed:', error);

        // Always hide loading indicator even on error
        const loadingIndicator = document.getElementById('loading-indicator');
        if (loadingIndicator) {
          loadingIndicator.style.display = 'none';
        }

        // Show error message
        const minimalView = document.getElementById('minimal-split-view');
        if (minimalView) {
          minimalView.innerHTML = `
            <div style="padding: 40px; text-align: center;">
              <h2>⚠️ Failed to load dashboard</h2>
              <p style="margin: 20px 0; color: #666;">${escapeHtml(error.message || 'Unknown error')}</p>
              <button onclick="window.location.reload()" style="padding: 10px 20px; background: #000; color: white; border: none; border-radius: 6px; cursor: pointer;">
                Reload Page
              </button>
            </div>
          `;
          minimalView.style.display = 'flex';
        }
      }

      // Initialize feedback widget (always, even if init fails)
      try {
        initFeedbackWidget();
      } catch (e) {
        console.error('Failed to init feedback widget:', e);
      }
    })();
    // Suggestion chip handler (global scope)
    function useSuggestion(text) {
      const chatInput = document.getElementById('chat-input');
      chatInput.value = text;
      chatInput.focus();
    }

    // Chat Widget Functionality
    (function() {
      const chatToggle = document.getElementById('chat-toggle');
      const chatContainer = document.getElementById('chat-container');
      const chatClose = document.getElementById('chat-close');
      const chatInput = document.getElementById('chat-input');
      const chatSend = document.getElementById('chat-send');
      const chatMessages = document.getElementById('chat-messages');

      // Skip chat widget initialization if elements don't exist (new dashboard doesn't have chat widget)
      if (!chatToggle || !chatContainer) {
        console.log('ℹ️  Chat widget not found, skipping initialization');
        return;
      }

      let isOpen = false;

      // Toggle chat
      chatToggle.addEventListener('click', () => {
        isOpen = !isOpen;
        chatContainer.style.display = isOpen ? 'flex' : 'none';
        if (isOpen) {
          chatInput.focus();
          // Show welcome message if empty
          if (chatMessages.children.length === 0) {
            addBotMessage('Hi! I can help you find decisions using natural language. Try asking me something like "show me all AEM decisions" or "what did we decide about performance?"');
          }
        }
      });

      chatClose.addEventListener('click', () => {
        isOpen = false;
        chatContainer.style.display = 'none';
      });

      // Send message
      async function sendMessage() {
        const query = chatInput.value.trim();
        if (!query) return;

        // Add user message
        addUserMessage(query);
        chatInput.value = '';

        // Show typing indicator
        const typingId = showTyping();

        try {
          // Call semantic search API
          const response = await fetch('/api/semantic-search', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              query,
              workspace_id: WORKSPACE_ID,
              conversational: true,
              limit: 10
            })
          });

          removeTyping(typingId);

          if (!response.ok) {
            throw new Error(`Search failed: ${response.statusText}`);
          }

          const data = await response.json();

          if (data.success) {
            // Add conversational response
            addBotMessage(data.response, data.decisions);
          } else {
            addErrorMessage(data.error || 'Search failed');
          }

        } catch (error) {
          removeTyping(typingId);
          console.error('Chat error:', error);
          addErrorMessage(error.message || 'Failed to search. Please try again.');
        }
      }

      chatSend.addEventListener('click', sendMessage);
      chatInput.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') {
          sendMessage();
        }
      });

      function addUserMessage(text) {
        const messageDiv = document.createElement('div');
        messageDiv.className = 'chat-message user';
        messageDiv.innerHTML = `<div class="chat-message-content">${escapeHtml(text)}</div>`;
        chatMessages.appendChild(messageDiv);
        scrollToBottom();
      }

      function addBotMessage(text, decisions = []) {
        const messageDiv = document.createElement('div');
        messageDiv.className = 'chat-message bot';

        // Convert markdown-like formatting to HTML
        let html = escapeHtml(text)
          .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
          .replace(/\*(.*?)\*/g, '<em>$1</em>')
          .replace(/`(.*?)`/g, '<code>$1</code>')
          .split('\n\n').map(p => `<p>${p.replace(/\n/g, '<br>')}</p>`).join('');

        messageDiv.innerHTML = `<div class="chat-message-content">${html}</div>`;
        chatMessages.appendChild(messageDiv);
        scrollToBottom();
      }

      function addErrorMessage(text) {
        const messageDiv = document.createElement('div');
        messageDiv.className = 'chat-message bot';
        messageDiv.innerHTML = `<div class="chat-message-content"><div class="chat-error">❌ ${escapeHtml(text)}</div></div>`;
        chatMessages.appendChild(messageDiv);
        scrollToBottom();
      }

      function showTyping() {
        const typingDiv = document.createElement('div');
        const id = 'typing-' + Date.now();
        typingDiv.id = id;
        typingDiv.className = 'chat-message bot';
        typingDiv.innerHTML = `
          <div class="chat-message-content">
            <div class="chat-typing">
              <span></span>
              <span></span>
              <span></span>
            </div>
          </div>
        `;
        chatMessages.appendChild(typingDiv);
        scrollToBottom();
        return id;
      }

      function removeTyping(id) {
        const typingDiv = document.getElementById(id);
        if (typingDiv) {
          typingDiv.remove();
        }
      }

      function scrollToBottom() {
        chatMessages.scrollTop = chatMessages.scrollHeight;
      }

    })();

    // ========== UPLOAD MEETING NOTES FUNCTIONALITY ==========

    let currentSuggestions = [];
    let approvedSuggestions = new Set();

    function openUploadNotesModal() {
      const modal = document.getElementById('upload-notes-modal');
      if (modal) {
        modal.style.display = 'flex';

        // Populate space selector
        const spaceSelect = document.getElementById('upload-notes-space');
        if (spaceSelect) {
          spaceSelect.innerHTML = '<option value="">Select a space...</option>';
          currentUserSpaces.forEach(space => {
            const option = document.createElement('option');
            option.value = space.space_id;
            option.textContent = `${space.settings.icon} ${space.name}`;
            spaceSelect.appendChild(option);
          });

          // Pre-select current space if available
          if (currentSpaceId) {
            spaceSelect.value = currentSpaceId;
          }
        }

        // Reset form
        document.getElementById('notes-text-input').value = '';
        clearFileSelection();
        showUploadSection();
      }
    }

    function closeUploadNotesModal() {
      const modal = document.getElementById('upload-notes-modal');
      if (modal) {
        modal.style.display = 'none';
        currentSuggestions = [];
        approvedSuggestions.clear();
      }
    }

    function switchUploadTab(tab) {
      const pasteTab = document.getElementById('paste-tab');
      const uploadTab = document.getElementById('upload-tab');
      const pasteOption = document.getElementById('paste-option');
      const uploadOption = document.getElementById('upload-option');

      if (tab === 'paste') {
        pasteTab.style.borderBottom = '3px solid #171717';
        pasteTab.style.color = '#171717';
        uploadTab.style.borderBottom = '3px solid transparent';
        uploadTab.style.color = '#616061';
        pasteOption.style.display = 'block';
        uploadOption.style.display = 'none';
      } else {
        pasteTab.style.borderBottom = '3px solid transparent';
        pasteTab.style.color = '#616061';
        uploadTab.style.borderBottom = '3px solid #171717';
        uploadTab.style.color = '#171717';
        pasteOption.style.display = 'none';
        uploadOption.style.display = 'block';
      }
    }

    function handleFileSelect(event) {
      const file = event.target.files[0];
      if (file) {
        document.getElementById('file-drop-zone').style.display = 'none';
        document.getElementById('file-selected').style.display = 'block';
        document.getElementById('file-name').textContent = file.name;
      }
    }

    function clearFileSelection() {
      document.getElementById('notes-file-input').value = '';
      document.getElementById('file-drop-zone').style.display = 'block';
      document.getElementById('file-selected').style.display = 'none';
    }

    async function analyzeNotes() {
      const spaceId = document.getElementById('upload-notes-space').value;
      if (!spaceId) {
        alert('Please select a space');
        return;
      }

      const textInput = document.getElementById('notes-text-input').value;
      const fileInput = document.getElementById('notes-file-input');
      const file = fileInput.files[0];

      if (!textInput && !file) {
        alert('Please enter text or upload a file');
        return;
      }

      const analyzeBtn = document.getElementById('analyze-btn');
      analyzeBtn.disabled = true;
      analyzeBtn.textContent = '⏳ Analyzing...';

      try {
        const formData = new FormData();
        formData.append('workspace_id', WORKSPACE_ID);
        formData.append('space_id', spaceId);

        if (file) {
          formData.append('file', file);
        } else {
          formData.append('text', textInput);
        }

        const response = await fetch('/api/ai/extract-from-text', {
          method: 'POST',
          body: formData
        });

        const data = await response.json();

        if (!response.ok) {
          throw new Error(data.message || data.error || 'Failed to analyze notes');
        }

        if (data.success) {
          currentSuggestions = data.suggestions || [];
          approvedSuggestions.clear();
          displaySuggestions(data);
          showSuggestionsSection();
        } else {
          throw new Error(data.error || 'Analysis failed');
        }

      } catch (error) {
        console.error('Analysis error:', error);
        alert(`Error: ${error.message}`);
      } finally {
        analyzeBtn.disabled = false;
        analyzeBtn.textContent = '🤖 Analyze with AI';
      }
    }

    function displaySuggestions(data) {
      const summaryEl = document.getElementById('suggestions-summary');
      const listEl = document.getElementById('suggestions-list');

      if (!summaryEl || !listEl) return;

      summaryEl.textContent = data.message || `Found ${data.suggestions.length} suggestions`;

      listEl.innerHTML = '';

      if (data.suggestions.length === 0) {
        listEl.innerHTML = `
          <div style="text-align: center; padding: 40px; color: #616061;">
            <div style="font-size: 48px; margin-bottom: 12px;">🤔</div>
            <p>No clear decisions found in this content.</p>
            <p style="font-size: 13px;">Try uploading a different document or adding more context.</p>
          </div>
        `;
        return;
      }

      data.suggestions.forEach((suggestion, index) => {
        const confidence = suggestion.confidence_score || 0;
        const confidencePercent = Math.round(confidence * 100);
        const confidenceColor = confidence >= 0.8 ? '#10B981' : confidence >= 0.6 ? '#F59E0B' : '#EF4444';
        const typeEmoji = { decision: '✅', action_item: '☑️', open_question: '❓', risk: '⚠️', explanation: '💡', context: '📌' };

        const card = document.createElement('div');
        card.id = `suggestion-${suggestion.suggestion_id}`;
        card.style.cssText = 'border: 2px solid #E1E4E8; border-radius: 8px; padding: 16px; margin-bottom: 16px; background: white;';

        card.innerHTML = `
          <div style="display: flex; justify-content: space-between; align-items: start; margin-bottom: 12px;">
            <div style="flex: 1;">
              <div style="display: flex; align-items: center; gap: 8px; margin-bottom: 8px;">
                <span style="font-size: 20px;">${typeEmoji[suggestion.decision_type] || ''}</span>
                <span style="font-weight: 600; font-size: 14px; color: #1d1c1d;">Suggestion ${index + 1}</span>
                <span style="background: ${confidenceColor}; color: white; padding: 2px 8px; border-radius: 12px; font-size: 11px; font-weight: 600;">
                  ${confidencePercent}% confidence
                </span>
                <span style="background: #F0F7FF; color: #171717; padding: 2px 8px; border-radius: 12px; font-size: 11px; font-weight: 600;">
                  ${escapeHtml(suggestion.decision_type)}
                </span>
              </div>
              <p style="margin: 0 0 8px 0; font-size: 14px; line-height: 1.5;">${escapeHtml(suggestion.decision_text)}</p>
              ${suggestion.context ? `<p style="margin: 0; font-size: 13px; color: #616061; font-style: italic;">"${escapeHtml(suggestion.context.substring(0, 150))}${suggestion.context.length > 150 ? '...' : ''}"</p>` : ''}
              ${suggestion.tags && Array.isArray(suggestion.tags) && suggestion.tags.length > 0 ? `<div style="margin-top: 8px; display: flex; gap: 6px; flex-wrap: wrap;">${suggestion.tags.map(tag => `<span style="background: #F8F9FA; padding: 4px 8px; border-radius: 6px; font-size: 12px; color: #616061;">${escapeHtml(tag)}</span>`).join('')}</div>` : ''}
            </div>
          </div>
          <div style="display: flex; gap: 8px; margin-top: 12px;">
            <button onclick="approveSuggestion(${jsArg(suggestion.suggestion_id)})" class="suggestion-approve-btn" style="flex: 1; padding: 8px 16px; background: #10B981; color: white; border: none; border-radius: 6px; cursor: pointer; font-weight: 600; font-size: 13px;">
              ✅ Approve
            </button>
            <button onclick="editSuggestion(${jsArg(suggestion.suggestion_id)})" style="flex: 1; padding: 8px 16px; background: #171717; color: white; border: none; border-radius: 6px; cursor: pointer; font-weight: 600; font-size: 13px;">
              ✏️ Edit
            </button>
            <button onclick="rejectSuggestion(${jsArg(suggestion.suggestion_id)})" style="padding: 8px 16px; background: #E1E4E8; color: #616061; border: none; border-radius: 6px; cursor: pointer; font-weight: 600; font-size: 13px;">
              ❌ Reject
            </button>
          </div>
        `;

        listEl.appendChild(card);
      });
    }

    function approveSuggestion(suggestionId) {
      approvedSuggestions.add(suggestionId);
      updateSuggestionCard(suggestionId, 'approved');
      updateApprovedCount();
    }

    function rejectSuggestion(suggestionId) {
      approvedSuggestions.delete(suggestionId);
      updateSuggestionCard(suggestionId, 'rejected');
      updateApprovedCount();
    }

    function editSuggestion(suggestionId) {
      // For now, just approve - full edit modal can be added later
      alert('Edit functionality coming soon! For now, approve and edit from the dashboard.');
      approveSuggestion(suggestionId);
    }

    function updateSuggestionCard(suggestionId, status) {
      const card = document.getElementById(`suggestion-${suggestionId}`);
      if (!card) return;

      if (status === 'approved') {
        card.style.borderColor = '#10B981';
        card.style.background = '#F0FDF4';
        const approveBtn = card.querySelector('.suggestion-approve-btn');
        if (approveBtn) {
          approveBtn.textContent = '✅ Approved';
          approveBtn.style.background = '#059669';
        }
      } else if (status === 'rejected') {
        card.style.borderColor = '#E1E4E8';
        card.style.background = '#F8F9FA';
        card.style.opacity = '0.6';
        const approveBtn = card.querySelector('.suggestion-approve-btn');
        if (approveBtn) {
          approveBtn.textContent = 'Approve';
          approveBtn.style.background = '#10B981';
        }
      }
    }

    function updateApprovedCount() {
      const countEl = document.getElementById('approved-count');
      if (countEl) {
        countEl.textContent = approvedSuggestions.size;
      }
    }

    async function saveApprovedSuggestions() {
      if (approvedSuggestions.size === 0) {
        alert('Please approve at least one suggestion');
        return;
      }

      const spaceId = document.getElementById('upload-notes-space').value;
      const currentSpace = allSpaces.find(s => s.space_id === spaceId);
      const spaceName = currentSpace ? currentSpace.name : null;

      const saveBtn = document.getElementById('save-suggestions-btn');
      saveBtn.disabled = true;
      saveBtn.innerHTML = '⏳ Saving...';

      try {
        let savedCount = 0;
        const errors = [];

        for (const suggestionId of approvedSuggestions) {
          try {
            const response = await fetch('/api/ai/approve-suggestion', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                suggestion_id: suggestionId,
                workspace_id: WORKSPACE_ID,
                space_id: spaceId,
                space_name: spaceName
              })
            });

            const data = await response.json();
            if (data.success) {
              savedCount++;
            } else {
              errors.push(data.error);
            }
          } catch (err) {
            errors.push(err.message);
          }
        }

        if (savedCount > 0) {
          alert(`✅ Successfully saved ${savedCount} decision${savedCount > 1 ? 's' : ''}!${errors.length > 0 ? `\n\n⚠️ ${errors.length} failed` : ''}`);
          closeUploadNotesModal();
          await fetchDecisions(); // Refresh dashboard
        } else {
          throw new Error('Failed to save any decisions');
        }

      } catch (error) {
        console.error('Save error:', error);
        alert(`Error: ${error.message}`);
      } finally {
        saveBtn.disabled = false;
        saveBtn.innerHTML = '💾 Save Approved (<span id="approved-count">' + approvedSuggestions.size + '</span>)';
      }
    }

    function showUploadSection() {
      document.getElementById('upload-section').style.display = 'block';
      document.getElementById('suggestions-section').style.display = 'none';
    }

    function showSuggestionsSection() {
      document.getElementById('upload-section').style.display = 'none';
      document.getElementById('suggestions-section').style.display = 'block';
    }

    function backToUpload() {
      showUploadSection();
      currentSuggestions = [];
      approvedSuggestions.clear();
    }

    // Handle browser back/forward buttons
    window.addEventListener('popstate', async (event) => {
      if (event.state && event.state.space) {
        const newSpaceId = event.state.space;
        const hasAccess = currentUserSpaces.find(s => s.space_id === newSpaceId);

        if (hasAccess) {
          currentSpaceId = newSpaceId;
          updateSpaceSelectors(currentSpaceId);
          updateContextBarSpace();
          localStorage.setItem('corteza_last_space_id', currentSpaceId);
          await fetchDecisions();
        } else {
          // User no longer has access, initialize with valid space
          await initializeSpaceContext();
        }
      }
    });

    // ========================================
    // FILE UPLOAD & AI EXTRACTION
    // ========================================

    let selectedFile = null;
    let currentTranscriptId = null;

    window.openFileUploadModal = function() {
      // ENFORCE: Must have a space selected
      if (!currentSpaceId) {
        alert('Please select a space first');
        return;
      }

      selectedFile = null;
      document.getElementById('file-upload-modal').classList.add('active');
      document.getElementById('file-selected-info').style.display = 'none';
      document.getElementById('upload-progress').style.display = 'none';
      document.getElementById('upload-submit-btn').disabled = true;
    };

    window.closeFileUploadModal = function() {
      document.getElementById('file-upload-modal').classList.remove('active');
      clearFileSelection();
    };

    window.clearFileSelection = function() {
      selectedFile = null;
      document.getElementById('file-input').value = '';
      document.getElementById('file-selected-info').style.display = 'none';
      document.getElementById('upload-submit-btn').disabled = true;
    };

    // File input change handler
    const fileInput = document.getElementById('file-input');
    if (fileInput) {
      fileInput.addEventListener('change', (e) => {
        console.log('📎 File input change event fired');
        const file = e.target.files[0];
        if (file) {
          console.log('📄 File selected:', file.name);
          handleFileSelected(file);
        }
      });
    }

    // Drag and drop handlers
    const dropZone = document.getElementById('file-drop-zone');
    if (dropZone) {
      dropZone.addEventListener('click', (e) => {
        // Don't trigger if clicking on a button (the "Choose File" button handles it)
        if (e.target.tagName === 'BUTTON' || e.target.closest('button')) {
          return;
        }
        document.getElementById('file-input').click();
      });

      dropZone.addEventListener('dragover', (e) => {
        e.preventDefault();
        dropZone.style.borderColor = '#171717';
        dropZone.style.background = '#E7F3FF';
      });

      dropZone.addEventListener('dragleave', (e) => {
        e.preventDefault();
        dropZone.style.borderColor = '#E1E4E8';
        dropZone.style.background = '#F6F8FA';
      });

      dropZone.addEventListener('drop', (e) => {
        e.preventDefault();
        dropZone.style.borderColor = '#E1E4E8';
        dropZone.style.background = '#F6F8FA';

        const file = e.dataTransfer.files[0];
        if (file) {
          handleFileSelected(file);
        }
      });
    }

    function handleFileSelected(file) {
      console.log('🔧 handleFileSelected called with:', file.name, file.type, file.size);

      // Validate file type
      // Browsers report inconsistent MIME types for .md/.vtt/.srt, so check the extension
      const allowedExtensions = ['txt', 'md', 'vtt', 'srt', 'pdf', 'docx'];
      const extension = file.name.toLowerCase().split('.').pop();
      if (!allowedExtensions.includes(extension)) {
        console.log('❌ Invalid file type:', file.name, file.type);
        alert('Unsupported file type. Please upload TXT, MD, VTT, SRT, PDF, or DOCX files.');
        return;
      }

      // Validate file size (5MB)
      if (file.size > 5 * 1024 * 1024) {
        console.log('❌ File too large:', file.size);
        alert('File is too large. Maximum size is 5MB.');
        return;
      }

      selectedFile = file;
      console.log('✅ File validated and selected');

      // Show file info
      document.getElementById('file-name').textContent = file.name;
      document.getElementById('file-size').textContent = formatFileSize(file.size);
      document.getElementById('file-selected-info').style.display = 'block';
      document.getElementById('upload-submit-btn').disabled = false;

      console.log('✅ File info displayed, upload button enabled');
    }

    function formatFileSize(bytes) {
      if (bytes < 1024) return bytes + ' B';
      if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
      return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
    }

    window.submitFileUpload = async function() {
      if (!selectedFile) {
        alert('Please select a file first');
        return;
      }

      if (!currentSpaceId) {
        alert('No space selected. Please select a space from the header.');
        return;
      }

      try {
        // Show progress
        document.getElementById('upload-progress').style.display = 'block';
        document.getElementById('upload-submit-btn').disabled = true;
        document.getElementById('upload-status').textContent = 'Uploading file...';
        document.getElementById('progress-bar').style.width = '30%';

        // Create form data
        const formData = new FormData();
        formData.append('file', selectedFile);
        formData.append('workspace_id', WORKSPACE_ID);
        formData.append('space_id', currentSpaceId);
        formData.append('file_name', selectedFile.name);

        // Upload file
        const response = await fetch('/api/ai/extract-from-text', {
          method: 'POST',
          body: formData
        });

        document.getElementById('upload-status').textContent = 'Processing with AI...';
        document.getElementById('progress-bar').style.width = '70%';

        const data = await response.json();

        document.getElementById('progress-bar').style.width = '100%';

        if (!response.ok) {
          throw new Error(data.message || data.error || 'Failed to process file');
        }

        console.log('✅ AI extraction complete:', data);

        // Close upload modal
        closeFileUploadModal();

        // Show AI suggestions modal
        if (data.suggestions && data.suggestions.length > 0) {
          currentTranscriptId = data.transcript_id;
          showAISuggestions(data.suggestions, data.cached);
        } else {
          showNotification('No decisions found in the file');
          document.getElementById('no-suggestions').style.display = 'block';
          document.getElementById('suggestions-list').style.display = 'none';
          document.getElementById('ai-suggestions-modal').classList.add('active');
        }

      } catch (error) {
        console.error('❌ Upload error:', error);
        alert('Failed to process file: ' + error.message);
        document.getElementById('upload-progress').style.display = 'none';
        document.getElementById('upload-submit-btn').disabled = false;
      }
    };

    function showAISuggestions(suggestions, cached, summaryText) {
      const modal = document.getElementById('ai-suggestions-modal');
      const summary = document.getElementById('suggestions-summary');
      const list = document.getElementById('suggestions-list');
      const noSuggestions = document.getElementById('no-suggestions');

      // Update summary
      const cachedText = cached ? ' (from cache - no AI credits used)' : '';
      summary.textContent = summaryText || `Found ${suggestions.length} potential decision${suggestions.length !== 1 ? 's' : ''} in your file${cachedText}. Review and approve the ones you want to save.`;

      // Clear list
      list.innerHTML = '';
      noSuggestions.style.display = 'none';
      list.style.display = 'flex';

      // Render suggestions
      suggestions.forEach((suggestion, index) => {
        const card = createSuggestionCard(suggestion, index);
        list.appendChild(card);
      });

      modal.classList.add('active');
    }

    function createSuggestionCard(suggestion, index) {
      const card = document.createElement('div');
      card.className = 'bg-white border border-gray-300 rounded-lg p-6 shadow-sm';
      card.id = `suggestion-${suggestion.suggestion_id}`;

      const typeColors = {
        'decision': 'bg-blue-100 text-blue-800',
        'action_item': 'bg-indigo-100 text-indigo-800',
        'open_question': 'bg-orange-100 text-orange-800',
        'explanation': 'bg-green-100 text-green-800',
        'context': 'bg-purple-100 text-purple-800',
        'learning': 'bg-yellow-100 text-yellow-800',
        'risk': 'bg-red-100 text-red-800',
        'assumption': 'bg-gray-100 text-gray-800'
      };

      const typeColor = typeColors[suggestion.decision_type] || typeColors['decision'];

      card.innerHTML = `
        <div class="flex items-start justify-between mb-3">
          <span class="px-3 py-1 rounded-full text-xs font-semibold ${typeColor}">${escapeHtml(suggestion.decision_type)}</span>
          <div class="flex items-center gap-2">
            <span class="text-xs text-gray-500">Confidence: ${Math.round(suggestion.confidence_score * 100)}%</span>
          </div>
        </div>

        <p class="text-base font-medium text-gray-900 mb-3" id="suggestion-text-${escapeHtml(suggestion.suggestion_id)}">${escapeHtml(suggestion.decision_text)}</p>

        ${suggestion.context ? `<p class="text-sm text-gray-600 mb-3 italic">Context: ${escapeHtml(suggestion.context)}</p>` : ''}

        ${suggestion.epic_key ? `<p class="text-sm text-gray-600 mb-3">📎 Epic: ${escapeHtml(suggestion.epic_key)}</p>` : ''}

        ${suggestion.tags && suggestion.tags.length > 0 ? `
          <div class="flex gap-2 mb-4 flex-wrap">
            ${suggestion.tags.map(tag => `<span class="px-2 py-1 bg-gray-100 text-gray-700 rounded text-xs">${escapeHtml(tag)}</span>`).join('')}
          </div>
        ` : ''}

        <div class="flex gap-2 pt-4 border-t border-gray-200">
          <button onclick="approveSuggestion(${jsArg(suggestion.suggestion_id)})" class="flex-1 bg-green-600 text-white py-2 px-4 rounded-lg hover:bg-green-700 transition-colors text-sm font-medium">
            ✓ Approve
          </button>
          <button onclick="editSuggestion(${jsArg(suggestion.suggestion_id)})" class="flex-1 bg-blue-600 text-white py-2 px-4 rounded-lg hover:bg-blue-700 transition-colors text-sm font-medium">
            ✏️ Edit
          </button>
          <button onclick="rejectSuggestion(${jsArg(suggestion.suggestion_id)})" class="flex-1 bg-red-600 text-white py-2 px-4 rounded-lg hover:bg-red-700 transition-colors text-sm font-medium">
            ✕ Reject
          </button>
        </div>
      `;

      return card;
    }

    window.closeAISuggestionsModal = function() {
      document.getElementById('ai-suggestions-modal').classList.remove('active');
      currentTranscriptId = null;
      fetchPendingSuggestions();
    };

    // AI suggestions still waiting for review in this space (e.g. an uploaded transcript's, left unreviewed)
    let pendingSuggestions = [];

    async function fetchPendingSuggestions() {
      const banner = document.getElementById('pending-suggestions-banner');
      if (!banner || !currentSpaceId) return;

      try {
        const params = new URLSearchParams({ workspace_id: WORKSPACE_ID, space_id: currentSpaceId });
        const response = await fetch(`/api/ai/pending-suggestions?${params}`);
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Failed to fetch pending suggestions');

        pendingSuggestions = data.suggestions || [];
      } catch (error) {
        console.error('❌ Pending suggestions error:', error);
        pendingSuggestions = [];
      }

      if (pendingSuggestions.length > 0) {
        const count = pendingSuggestions.length;
        document.getElementById('pending-suggestions-text').textContent =
          `${count} AI-extracted decision${count !== 1 ? 's are' : ' is'} waiting for review in this space.`;
        banner.classList.remove('hidden');
      } else {
        banner.classList.add('hidden');
      }
    }

    window.openPendingSuggestions = function() {
      if (pendingSuggestions.length === 0) return;
      const count = pendingSuggestions.length;
      showAISuggestions(
        pendingSuggestions,
        false,
        `${count} decision${count !== 1 ? 's were' : ' was'} extracted from imported transcripts. Review and approve the ones you want to save.`
      );
    };

    window.approveSuggestion = async function(suggestionId) {
      try {
        const response = await fetch('/api/ai/approve-suggestion', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            suggestion_id: suggestionId,
            workspace_id: WORKSPACE_ID,
            space_id: currentSpaceId
          })
        });

        const data = await response.json();

        if (!response.ok) {
          throw new Error(data.error || 'Failed to approve suggestion');
        }

        console.log('✅ Suggestion approved:', data);

        // Remove the card
        const card = document.getElementById(`suggestion-${suggestionId}`);
        if (card) {
          card.style.opacity = '0';
          card.style.transform = 'scale(0.9)';
          card.style.transition = 'all 0.3s';
          setTimeout(() => card.remove(), 300);
        }

        showNotification(`✅ Decision #${data.decision_id} saved successfully!`);

        // Check if all suggestions processed
        setTimeout(() => {
          const remainingSuggestions = document.querySelectorAll('#suggestions-list > div');
          if (remainingSuggestions.length === 0) {
            closeAISuggestionsModal();
            fetchDecisions();
            fetchStats();
          }
        }, 400);

      } catch (error) {
        console.error('❌ Approve error:', error);
        alert('Failed to approve suggestion: ' + error.message);
      }
    };

    window.rejectSuggestion = async function(suggestionId) {
      if (!confirm('Are you sure you want to reject this suggestion?')) {
        return;
      }

      try {
        const response = await fetch('/api/ai/reject-suggestion', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            suggestion_id: suggestionId,
            workspace_id: WORKSPACE_ID
          })
        });

        const data = await response.json();

        if (!response.ok) {
          throw new Error(data.error || 'Failed to reject suggestion');
        }

        console.log('✅ Suggestion rejected');

        // Remove the card
        const card = document.getElementById(`suggestion-${suggestionId}`);
        if (card) {
          card.style.opacity = '0';
          card.style.transform = 'scale(0.9)';
          card.style.transition = 'all 0.3s';
          setTimeout(() => card.remove(), 300);
        }

        showNotification('Suggestion rejected');

        // Check if all suggestions processed
        setTimeout(() => {
          const remainingSuggestions = document.querySelectorAll('#suggestions-list > div');
          if (remainingSuggestions.length === 0) {
            closeAISuggestionsModal();
          }
        }, 400);

      } catch (error) {
        console.error('❌ Reject error:', error);
        alert('Failed to reject suggestion: ' + error.message);
      }
    };

    window.editSuggestion = function(suggestionId) {
      // For now, just show a simple prompt to edit the text
      // TODO: Could create a full edit modal if needed
      const textElement = document.getElementById(`suggestion-text-${suggestionId}`);
      const currentText = textElement.textContent;

      const newText = prompt('Edit the decision text:', currentText);
      if (newText && newText !== currentText) {
        textElement.textContent = newText;

        // Store the edit in memory (we'll send it when approving)
        if (!window.suggestionEdits) {
          window.suggestionEdits = {};
        }
        window.suggestionEdits[suggestionId] = { decision_text: newText };

        showNotification('Edit saved. Click Approve to save the decision.');
      }
    };

