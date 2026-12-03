'use strict';
/* Kemist AI Assistant — Modern chat UI with streaming, sidebar, and localStorage persistence. */
(() => {
  const { h, put, api, icon, ICON } = window.Kemist;

  // ---------- Constants ----------
  const STORAGE_KEY = 'kemist.chats';
  const MAX_CHATS = 50;
  const MAX_CHARS = 500;
  const SUGGESTIONS = [
    { text: 'Check a NAFDAC number', prompt: 'Is NAFDAC number A4-7559 registered?' },
    { text: 'What a medicine is used for', prompt: 'What is paracetamol used for?' },
    { text: 'Latest NAFDAC alerts', prompt: 'Show me the latest NAFDAC safety alerts' },
    { text: 'How to spot a fake pack', prompt: 'How can I tell if a medicine pack is fake?' },
  ];

  // ---------- Utilities ----------
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&", "<": "<", ">": ">", "\"": "\"", "'": "'" }[c]));
  const clip = (s, n) => String(s || '').slice(0, n);
  const now = () => Date.now();
  const uuid = () => crypto.randomUUID?.() || 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
    const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16);
  });

  // ---------- Chat Storage ----------
  function loadChats() {
    try { return JSON.parse(localStorage.getItem(STORAGE_KEY)) || []; } catch { return []; }
  }
  function saveChats(chats) {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(chats)); } catch { /* quota exceeded */ }
  }
  function createChat() {
    return { id: uuid(), title: 'New Chat', messages: [], createdAt: now(), updatedAt: now() };
  }
  function updateChatTitle(chat) {
    const firstUser = chat.messages.find(m => m.role === 'user');
    if (firstUser) chat.title = firstUser.content.slice(0, 50) + (firstUser.content.length > 50 ? '…' : '');
    chat.updatedAt = now();
  }
  function addMessage(chat, role, content, sources = []) {
    chat.messages.push({ role, content, sources, timestamp: now() });
    updateChatTitle(chat);
  }
  function pruneChats(chats) {
    if (chats.length > MAX_CHATS) chats.splice(MAX_CHATS);
  }

  // ---------- Safe Markdown Renderer ----------
  // Allowed tags and attributes
  const ALLOWED_TAGS = new Set(['p', 'br', 'strong', 'em', 'code', 'pre', 'ul', 'ol', 'li', 'h1', 'h2', 'h3', 'blockquote', 'a', 'span', 'hr', 'table', 'thead', 'tbody', 'tr', 'th', 'td']);
  const ALLOWED_ATTRS = {
    a: ['href', 'title', 'target', 'rel'],
    span: ['class', 'data-source', 'tabindex', 'role', 'aria-label'],
    code: ['class'],
    pre: ['class'],
    th: ['scope'],
  };

  function sanitizeHtml(html) {
    const template = document.createElement('template');
    template.innerHTML = html;
    function walk(node) {
      if (node.nodeType === Node.TEXT_NODE) return;
      if (node.nodeType === Node.ELEMENT_NODE) {
        const tag = node.tagName.toLowerCase();
        if (!ALLOWED_TAGS.has(tag)) {
          node.replaceWith(...node.childNodes);
          return;
        }
        const allowed = ALLOWED_ATTRS[tag] || [];
        [...node.attributes].forEach(attr => {
          if (!allowed.includes(attr.name)) node.removeAttribute(attr.name);
        });
        if (tag === 'a') {
          node.setAttribute('target', '_blank');
          node.setAttribute('rel', 'noopener noreferrer');
        }
      }
      [...node.childNodes].forEach(walk);
    }
    walk(template.content);
    return template.innerHTML;
  }

  function renderMarkdown(text, sources = []) {
    if (!text) return '';
    const sourceMap = new Map(sources.map(s => [s.id, s]));
    let html = escapeHtml(text)
      // Code blocks
      .replace(/```(\w+)?\n([\s\S]*?)```/g, '<pre><code class="language-$1">$2</code></pre>')
      // Inline code
      .replace(/`([^`\n]+)`/g, '<code>$1</code>')
      // Bold
      .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
      // Italic
      .replace(/\*([^*\n]+)\*/g, '<em>$1</em>')
      // Headings
      .replace(/^###\s+(.+)$/gm, '<h3>$1</h3>')
      .replace(/^##\s+(.+)$/gm, '<h2>$1</h2>')
      .replace(/^#\s+(.+)$/gm, '<h1>$1</h1>')
      // Blockquotes
      .replace(/^>\s+(.+)$/gm, '<blockquote>$1</blockquote>')
      // Horizontal rule
      .replace(/^---$/gm, '<hr>')
      // Unordered lists
      .replace(/^\s*-\s+(.+)$/gm, '<li>$1</li>')
      // Ordered lists
      .replace(/^\s*\d+\.\s+(.+)$/gm, '<li>$1</li>')
      // Wrap consecutive li in ul/ol
      .replace(/(<li>.*<\/li>)/s, (m) => {
        const lines = m.split('\n');
        let inList = false;
        let result = '';
        for (const line of lines) {
          if (line.startsWith('<li>') && !inList) {
            result += '<ul>' + line;
            inList = true;
          } else if (line.startsWith('<li>') && inList) {
            result += line;
          } else if (!line.startsWith('<li>') && inList) {
            result += '</ul>' + line;
            inList = false;
          } else {
            result += line;
          }
        }
        if (inList) result += '</ul>';
        return result;
      })
      // Paragraphs (double newline)
      .replace(/\n{2,}/g, '</p><p>')
      // Single newlines
      .replace(/\n/g, '<br>')
      // Wrap in paragraphs
      .replace(/^(.+)$/gm, '<p>$1</p>')
      // Clean empty paragraphs
      .replace(/<p><\/p>/g, '')
      // Fix block elements in paragraphs
      .replace(/<p>(<(h[1-3]|pre|ul|ol|blockquote|table|hr)[^>]*>)/g, '$1')
      .replace(/(<\/(h[1-3]|pre|ul|ol|blockquote|table|hr)>)<\/p>/g, '$1')
      // Citations [S1] -> badges
      .replace(/\[(S\d+)\]/g, (m, id) => {
        const src = sourceMap.get(id);
        if (!src) return m;
        return `<span class="cite-badge" data-source="${escapeHtml(id)}" tabindex="0" role="button" aria-label="Source: ${escapeHtml(src.title)}">${id.slice(1)}</span>`;
      });

    return sanitizeHtml(html);
  }

  // ---------- SSE Parser (extracted from streamChat) ----------
  function parseSSEStream(buffer) {
    const lines = buffer.split('\n');
    const remaining = lines.pop() || '';
    const events = [];

    for (const line of lines) {
      if (line.startsWith('data: ')) {
        const data = line.slice(6).trim();
        if (data === '[DONE]') {
          events.push({ type: 'done' });
          continue;
        }
        try {
          const parsed = JSON.parse(data);
          events.push(parsed);
        } catch (e) {
          // ignore parse errors
        }
      }
    }

    return { events, remaining };
  }

  // ---------- Chat View ----------
  class ChatView {
    constructor() {
      this.chats = loadChats();
      this.currentChatId = null;
      this.abortController = null;
      this.isStreaming = false;
      this.scrollLock = false;
      this.sidebarOpen = false;
      this.searchQuery = '';
      this.render();
      this.bindEvents();
      window.addEventListener('hashchange', () => this.handleHashChange());
      this.handleHashChange();
    }

    handleHashChange() {
      const hash = location.hash.slice(1);
      if (hash.startsWith('chat/')) {
        const id = hash.slice(5);
        this.selectChat(id);
      }
    }

    render() {
      const root = document.getElementById('app');
      if (!root) return;

      root.innerHTML = '';
      root.append(this.buildPage());
    }

    buildPage() {
      return h('div', { class: 'ai-page' }, [
        this.buildSidebarOverlay(),
        this.buildLayout(),
        this.buildToastContainer(),
      ]);
    }

    buildSidebarOverlay() {
      return h('div', {
        class: 'ai-sidebar-overlay',
        hidden: !this.sidebarOpen,
        onclick: () => this.toggleSidebar(false),
      });
    }

    buildLayout() {
      return h('div', { class: 'ai-layout' }, [
        this.buildSidebar(),
        this.buildMain(),
      ]);
    }

    buildSidebar() {
      const grouped = this.groupChatsByDate(this.chats);
      return h('aside', { class: 'ai-sidebar', hidden: this.chats.length === 0 }, [
        h('div', { class: 'ai-sidebar-header' }, [
          h('button', { class: 'ai-new-chat-btn', onclick: () => this.newChat() }, [
            icon('file'),
            'New Chat',
          ]),
          h('div', { class: 'ai-search-wrap' }, [
            h('input', {
              class: 'ai-search-input',
              type: 'search',
              placeholder: 'Search chats...',
              value: this.searchQuery,
              oninput: (e) => { this.searchQuery = e.target.value; this.renderSidebar(); },
              'aria-label': 'Search chats',
            }),
            icon('search'),
          ]),
          h('button', {
            class: 'ai-sidebar-close',
            onclick: () => this.toggleSidebar(false),
            'aria-label': 'Close sidebar',
          }, icon('cross')),
        ]),
        h('nav', { class: 'ai-chat-list', role: 'list', 'aria-label': 'Chat history' }, this.renderSidebarItems(grouped)),
        h('div', { class: 'ai-sidebar-footer' }, [
          h('button', { class: 'ai-clear-all-btn', onclick: () => this.clearAllChats() }, [
            icon('refresh-cw'),
            'Clear All',
          ]),
          h('div', { class: 'ai-storage-notice' }, [
            icon('info'),
            'Chats are saved locally in your browser (up to 50). They are not synced across devices.',
          ]),
        ]),
      ]);
    }

    groupChatsByDate(chats) {
      const groups = {};
      for (const chat of chats) {
        const date = new Date(chat.updatedAt);
        const today = new Date();
        const yesterday = new Date(today);
        yesterday.setDate(yesterday.getDate() - 1);

        let label;
        if (date.toDateString() === today.toDateString()) label = 'Today';
        else if (date.toDateString() === yesterday.toDateString()) label = 'Yesterday';
        else label = date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });

        if (!groups[label]) groups[label] = [];
        groups[label].push(chat);
      }
      return groups;
    }

    renderSidebarItems(grouped) {
      const nodes = [];
      const query = this.searchQuery.toLowerCase();
      for (const [label, chats] of Object.entries(grouped)) {
        const filtered = chats.filter(c => c.title.toLowerCase().includes(query));
        if (!filtered.length) continue;
        nodes.push(h('div', { class: 'ai-chat-group' }, [
          h('div', { class: 'ai-chat-group-label' }, label),
          h('div', { class: 'ai-chat-items', role: 'list' }, filtered.map(c => this.buildChatItem(c))),
        ]));
      }
      if (!nodes.length) {
        nodes.push(h('div', { class: 'ai-chat-group' }, [
          h('div', { class: 'ai-chat-group-label' }, 'No chats found'),
        ]));
      }
      return nodes;
    }

    buildChatItem(chat) {
      const isActive = chat.id === this.currentChatId;
      const time = new Date(chat.updatedAt).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
      return h('button', {
        class: `ai-chat-item${isActive ? ' active' : ''}`,
        onclick: () => this.selectChat(chat.id),
        role: 'listitem',
        'aria-current': isActive ? 'true' : 'false',
      }, [
        h('div', { class: 'ai-chat-item-main' }, [
          h('span', { class: 'ai-chat-item-title' }, chat.title),
          h('span', { class: 'ai-chat-item-time' }, time),
        ]),
        h('button', { class: 'ai-chat-item-menu', onclick: (e) => { e.stopPropagation(); this.showChatMenu(chat); }, 'aria-label': 'Chat options' }, icon('more-vertical')),
      ]);
    }

    showChatMenu(chat) {
      const menu = h('div', { class: 'ai-chat-menu', role: 'menu' }, [
        h('button', { role: 'menuitem', onclick: () => { this.renameChat(chat); document.body.removeChild(menu); } }, 'Rename'),
        h('button', { role: 'menuitem', onclick: () => { this.duplicateChat(chat); document.body.removeChild(menu); } }, 'Duplicate'),
        h('button', { role: 'menuitem', class: 'text-red', onclick: () => { this.deleteChat(chat.id); document.body.removeChild(menu); } }, 'Delete'),
      ]);
      document.body.appendChild(menu);
      const rect = event.target.getBoundingClientRect();
      menu.style.position = 'fixed';
      menu.style.top = `${rect.bottom}px`;
      menu.style.left = `${rect.left}px`;
      menu.style.zIndex = 100;
      const closeMenu = () => { document.body.removeChild(menu); document.removeEventListener('click', closeMenu); };
      setTimeout(() => document.addEventListener('click', closeMenu), 0);
    }

    buildMain() {
      return h('main', { class: 'ai-main' }, [
        this.buildHeader(),
        this.buildMessagesWrap(),
        this.buildComposer(),
      ]);
    }

    buildHeader() {
      return h('header', { class: 'ai-header' }, [
        h('button', { class: 'ai-menu-btn', onclick: () => this.toggleSidebar(true), 'aria-label': 'Open sidebar' }, icon('menu')),
        h('div', { class: 'ai-header-title' }, [
          h('h1', {}, this.currentChat ? this.currentChat.title : 'Kemist Assistant'),
        ]),
        h('span', { class: 'ai-badge' }, 'AI'),
        h('div', { class: 'ai-status' }, [
          h('span', { class: 'ai-status-dot' }),
          h('span', { class: 'ai-status-text' }, 'Ready'),
        ]),
      ]);
    }

    buildMessagesWrap() {
      return h('div', { class: 'ai-messages-wrap' }, [
        h('div', { class: 'ai-messages', role: 'log', 'aria-live': 'polite', 'aria-atomic': 'false' }, this.currentChat ? this.renderMessages(this.currentChat.messages) : this.buildEmptyState()),
        h('button', { class: 'ai-scroll-btn', hidden: true, onclick: () => this.scrollToBottom(), 'aria-label': 'Scroll to bottom' }, icon('chevron-down')),
      ]);
    }

    buildEmptyState() {
      return h('div', { class: 'ai-empty-state' }, [
        h('div', { class: 'ai-empty-icon' }, icon('ai')),
        h('h2', {}, 'Ask me anything about medicines'),
        h('p', {}, 'I can check NAFDAC registrations, explain what medicines are used for, show safety alerts, and help you find nearby pharmacies.'),
        h('div', { class: 'ai-suggestions' }, SUGGESTIONS.map(s => h('button', { class: 'ai-suggestion-card', onclick: () => this.sendMessage(s.prompt) }, [
          h('div', { class: 'ai-suggestion-icon' }, icon('clinical')),
          h('span', { class: 'ai-suggestion-text' }, s.text),
        ]))),
      ]);
    }

    renderMessages(messages) {
      return messages.map((msg, i) => this.buildMessage(msg, i));
    }

    buildMessage(msg, index) {
      const isUser = msg.role === 'user';
      const isError = msg.role === 'error';
      const showActions = !isUser && !isError;
      return h('div', { class: `ai-message${isUser ? ' user' : ''}${isError ? ' error' : ''}`, 'data-index': index }, [
        h('div', { class: 'ai-message-avatar' }, isUser ? icon('user') : icon('ai')),
        h('div', { class: 'ai-message-content' }, [
          h('div', { class: 'ai-message-text' }, { html: renderMarkdown(msg.content, msg.sources) }),
          msg.sources?.length && this.buildSources(msg.sources),
          isError && h('div', { class: 'ai-error-state' }, [
            h('button', { onclick: () => this.regenerateMessage(index) }, 'Try again'),
          ]),
          showActions && this.buildMessageActions(index),
        ]),
      ]);
    }

    buildSources(sources) {
      return h('div', { class: 'ai-sources' }, [
        h('button', {
          class: 'ai-sources-toggle',
          'aria-expanded': 'false',
          'aria-controls': 'ai-sources-list',
          onclick: (e) => this.toggleSources(e.currentTarget),
        }, [
          'Sources',
          h('span', { class: 'ai-sources-count' }, sources.length),
          icon('chevron-down'),
        ]),
        h('div', { class: 'ai-sources-list', id: 'ai-sources-list', hidden: true }, sources.map((src, i) =>
          h('a', { class: 'ai-source-card', href: src.link, target: '_blank', rel: 'noopener noreferrer', 'data-source-id': src.id }, [
            h('div', { class: 'ai-source-icon' }, icon(src.kind === 'drug' ? 'file' : src.kind === 'label' ? 'clinical' : src.kind === 'alert' ? 'alert' : 'news')),
            h('div', { class: 'ai-source-info' }, [
              h('span', { class: 'ai-source-title' }, src.title),
              h('span', { class: 'ai-source-kind' }, src.kind),
            ]),
            h('span', { class: 'ai-source-badge' }, i + 1),
          ])
        )),
      ]);
    }

    toggleSources(btn) {
      const expanded = btn.getAttribute('aria-expanded') === 'true';
      btn.setAttribute('aria-expanded', !expanded);
      const list = btn.parentElement.querySelector('.ai-sources-list');
      list.hidden = expanded;
    }

    buildMessageActions(index) {
      return h('div', { class: 'ai-message-actions' }, [
        h('button', { class: 'ai-action-btn', onclick: () => this.copyMessage(index), 'aria-label': 'Copy message' }, icon('copy')),
        h('button', { class: 'ai-action-btn', onclick: () => this.regenerateMessage(index), 'aria-label': 'Regenerate response' }, icon('refresh-cw')),
        h('button', { class: 'ai-action-btn', onclick: () => this.toggleFeedback(index), 'aria-label': 'Send feedback' }, icon('thumbs-up')),
      ]);
    }

    buildComposer() {
      return h('footer', { class: 'ai-composer' }, [
        h('form', { class: 'ai-form', onsubmit: (e) => { e.preventDefault(); this.sendMessage(); } }, [
          h('div', { class: 'ai-textarea-wrap' }, [
            h('textarea', {
              class: 'ai-textarea',
              placeholder: 'Ask about a medicine, NAFDAC number, or nearby pharmacies...',
              rows: 1,
              oninput: (e) => this.autoResize(e.target),
              onkeydown: (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); this.sendMessage(); } },
              disabled: this.isStreaming,
              'aria-label': 'Your message',
            }),
            h('span', { class: 'ai-char-count' }, '0/500'),
          ]),
          h('div', { class: 'ai-form-actions' }, [
            h('button', { class: 'ai-stop-btn', type: 'button', hidden: !this.isStreaming, onclick: () => this.stopStreaming(), 'aria-label': 'Stop generating' }, icon('cross')),
            h('button', { class: 'ai-send-btn', type: 'submit', disabled: this.isStreaming, 'aria-label': 'Send message' }, icon('send')),
          ]),
        ]),
        h('p', { class: 'ai-disclaimer' }, 'Kemist provides information only, not medical advice. Consult a pharmacist or doctor for health decisions. In emergencies, call 112.'),
      ]);
    }

    buildToastContainer() {
      return h('div', { id: 'ai-toast-container', 'aria-live': 'polite', 'aria-atomic': 'true' });
    }

    bindEvents() {
      // Event delegation for dynamic elements
      document.addEventListener('click', (e) => {
        if (e.target.closest('.cite-badge')) {
          this.showSourceHover(e.target);
        }
      });
    }

    autoResize(textarea) {
      textarea.style.height = 'auto';
      textarea.style.height = Math.min(textarea.scrollHeight, 180) + 'px';
      const count = textarea.value.length;
      textarea.parentElement.querySelector('.ai-char-count').textContent = `${count}/500`;
    }

    toggleSidebar(open) {
      this.sidebarOpen = open;
      this.renderSidebar();
    }

    renderSidebar() {
      const sidebar = document.query('.ai-sidebar');
      const overlay = document.query('.ai-sidebar-overlay');
      if (sidebar) {
        sidebar.hidden = this.chats.length === 0;
        const list = sidebar.querySelector('.ai-chat-list');
        if (list) {
          const grouped = this.groupChatsByDate(this.chats);
          list.replaceChildren(...this.renderSidebarItems(grouped));
        }
      }
      if (overlay) overlay.hidden = !this.sidebarOpen;
    }

    newChat() {
      this.currentChatId = null;
      this.currentChat = null;
      history.pushState(null, '', '#ai');
      this.renderMain();
      this.toggleSidebar(false);
    }

    selectChat(id) {
      const chat = this.chats.find(c => c.id === id);
      if (!chat) return;
      this.currentChatId = id;
      this.currentChat = chat;
      history.pushState(null, '', `#chat/${id}`);
      this.renderMain();
      this.toggleSidebar(false);
    }

    deleteChat(id) {
      this.chats = this.chats.filter(c => c.id !== id);
      saveChats(this.chats);
      if (this.currentChatId === id) this.newChat();
      this.renderSidebar();
    }

    renameChat(chat) {
      const newTitle = prompt('Rename chat:', chat.title);
      if (newTitle && newTitle.trim()) {
        chat.title = newTitle.trim();
        saveChats(this.chats);
        this.renderSidebar();
        if (this.currentChatId === chat.id) this.renderMain();
      }
    }

    duplicateChat(chat) {
      const newChat = { ...chat, id: uuid(), createdAt: now(), updatedAt: now() };
      this.chats.unshift(newChat);
      pruneChats(this.chats);
      saveChats(this.chats);
      this.renderSidebar();
      this.selectChat(newChat.id);
    }

    clearAllChats() {
      if (confirm('Delete all chats? This cannot be undone.')) {
        this.chats = [];
        saveChats(this.chats);
        this.newChat();
        this.renderSidebar();
      }
    }

    renderMain() {
      const main = document.query('.ai-main');
      if (!main) return;
      main.replaceChildren(this.buildHeader(), this.buildMessagesWrap(), this.buildComposer());
      this.scrollToBottom();
    }

    get messagesEl() {
      return document.query('.ai-messages');
    }

    get scrollBtn() {
      return document.query('.ai-scroll-btn');
    }

    scrollToBottom() {
      if (this.messagesEl) this.messagesEl.scrollTop = this.messagesEl.scrollHeight;
    }

    handleScroll() {
      if (!this.messagesEl || !this.scrollBtn) return;
      const { scrollTop, scrollHeight, clientHeight } = this.messagesEl;
      const nearBottom = scrollHeight - scrollTop - clientHeight < 100;
      this.scrollBtn.hidden = nearBottom || scrollTop < 200;
    }

    async sendMessage(text) {
      const textarea = document.query('.ai-textarea');
      const message = text || textarea?.value?.trim();
      if (!message || this.isStreaming) return;

      if (textarea) {
        textarea.value = '';
        textarea.style.height = 'auto';
        textarea.parentElement.querySelector('.ai-char-count').textContent = '0/500';
      }

      // Create new chat if needed
      if (!this.currentChatId) {
        this.currentChat = createChat();
        this.chats.unshift(this.currentChat);
        this.currentChatId = this.currentChat.id;
        history.pushState(null, '', `#chat/${this.currentChatId}`);
      }

      // Add user message
      addMessage(this.currentChat, 'user', message);
      saveChats(this.chats);
      this.renderMain();
      this.scrollToBottom();
      this.renderSidebar();

      // Show emergency banner if detected
      const { EMERGENCY, EMERGENCY_ANSWER, GREETING, GREETING_ANSWER } = await import('./assistant.js').catch(() => ({ EMERGENCY: null }));
      if (EMERGENCY && EMERGENCY.test(message)) {
        this.addAssistantMessage(EMERGENCY_ANSWER, [], 'emergency');
        return;
      }
      if (GREETING && GREETING.test(message)) {
        this.addAssistantMessage(GREETING_ANSWER, [], 'greeting');
        return;
      }

      // Stream from API
      this.isStreaming = true;
      this.updateComposerState();
      this.abortController = new AbortController();

      try {
        const res = await api('/api/chat/stream', {
          method: 'POST',
          body: JSON.stringify({ message, history: this.currentChat.messages.slice(-4) }),
          signal: this.abortController.signal,
        });

        // Parse SSE stream
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let assistantContent = '';
        let sources = [];
        let messageEl = null;

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() || '';

          for (const line of lines) {
            if (line.startsWith('data: ')) {
              const data = line.slice(6).trim();
              if (data === '[DONE]') continue;
              try {
                const parsed = JSON.parse(data);
                if (parsed.type === 'token') {
                  assistantContent += parsed.content;
                  if (!messageEl) {
                    messageEl = this.addAssistantMessage('', [], 'streaming');
                  }
                  this.updateStreamingMessage(messageEl, assistantContent);
                } else if (parsed.type === 'done') {
                  sources = parsed.sources || [];
                } else if (parsed.type === 'emergency') {
                  this.addAssistantMessage(parsed.content, [], 'emergency');
                  return;
                } else if (parsed.type === 'greeting') {
                  this.addAssistantMessage(parsed.content, [], 'greeting');
                  return;
                } else if (parsed.type === 'no-data') {
                  this.addAssistantMessage(parsed.content, [], 'no-data');
                  return;
                } else if (parsed.error) {
                  throw new Error(parsed.error);
                }
              } catch (e) {
                // ignore parse errors
              }
            }
          }
        }

        // Finalize
        if (messageEl) {
          this.finalizeMessage(messageEl, assistantContent, sources);
        } else if (assistantContent) {
          this.addAssistantMessage(assistantContent, sources);
        }

        // Update chat
        if (this.currentChat) {
          this.currentChat.messages[this.currentChat.messages.length - 1].content = assistantContent;
          this.currentChat.messages[this.currentChat.messages.length - 1].sources = sources;
          updateChatTitle(this.currentChat);
          saveChats(this.chats);
          this.renderSidebar();
        }

      } catch (e) {
        if (e.name !== 'AbortError') {
          console.error('Stream error:', e);
          this.addAssistantMessage('Something went wrong. Please try again.', [], 'error');
        }
      } finally {
        this.isStreaming = false;
        this.abortController = null;
        this.updateComposerState();
      }
    }

    addAssistantMessage(content, sources, mode = 'ai') {
      const msg = { role: mode === 'error' ? 'error' : 'assistant', content, sources };
      if (this.currentChat) {
        this.currentChat.messages.push(msg);
      }
      this.renderMain();
      this.scrollToBottom();
      return this.messagesEl?.lastElementChild;
    }

    updateStreamingMessage(messageEl, content) {
      const textEl = messageEl.querySelector('.ai-message-text');
      if (textEl) {
        textEl.innerHTML = renderMarkdown(content, []) + '<span class="ai-caret"></span>';
      }
      this.scrollToBottom();
    }

    finalizeMessage(messageEl, content, sources) {
      const textEl = messageEl.querySelector('.ai-message-text');
      if (textEl) {
        textEl.innerHTML = renderMarkdown(content, sources);
      }
      if (sources.length) {
        const contentEl = messageEl.querySelector('.ai-message-content');
        const sourcesEl = this.buildSources(sources);
        contentEl.appendChild(sourcesEl);
      }
      const actionsEl = this.buildMessageActions(this.currentChat.messages.length - 1);
      const contentEl = messageEl.querySelector('.ai-message-content');
      contentEl.appendChild(actionsEl);
      this.scrollToBottom();
    }

    updateComposerState() {
      const textarea = document.query('.ai-textarea');
      const sendBtn = document.query('.ai-send-btn');
      const stopBtn = document.query('.ai-stop-btn');
      if (textarea) textarea.disabled = this.isStreaming;
      if (sendBtn) sendBtn.disabled = this.isStreaming;
      if (stopBtn) stopBtn.hidden = !this.isStreaming;
    }

    stopStreaming() {
      if (this.abortController) {
        this.abortController.abort();
      }
      this.isStreaming = false;
      this.updateComposerState();
    }

    copyMessage(index) {
      const msg = this.currentChat?.messages[index];
      if (msg) {
        navigator.clipboard.writeText(msg.content);
        this.showToast('Copied to clipboard');
      }
    }

    regenerateMessage(index) {
      if (index < 0 || !this.currentChat) return;
      const userMsgIndex = this.currentChat.messages.findIndex((m, i) => i > index && m.role === 'user');
      const userMsg = this.currentChat.messages[index - 1];
      if (userMsg && userMsg.role === 'user') {
        // Remove messages from this point
        this.currentChat.messages.splice(index);
        saveChats(this.chats);
        this.sendMessage(userMsg.content);
      }
    }

    toggleFeedback(index) {
      // Placeholder for feedback
      this.showToast('Feedback recorded');
    }

    showSourceHover(badge) {
      const sourceId = badge.getAttribute('data-source');
      const source = this.currentChat?.messages.flatMap(m => m.sources || []).find(s => s.id === sourceId);
      if (!source) return;

      const existing = document.query('.ai-source-hover');
      if (existing) existing.remove();

      const hover = h('div', { class: 'ai-source-hover' }, [
        h('strong', {}, source.title),
        h('p', {}, source.kind),
        h('a', { href: source.link, target: '_blank', rel: 'noopener noreferrer' }, 'Open source'),
      ]);
      document.body.appendChild(hover);

      const rect = badge.getBoundingClientRect();
      hover.style.top = `${rect.top - hover.offsetHeight - 8}px`;
      hover.style.left = `${rect.left}px`;

      const removeHover = () => { hover.remove(); document.removeEventListener('click', removeHover); };
      setTimeout(() => document.addEventListener('click', removeHover), 0);
    }

    showToast(message) {
      const container = document.getElementById('ai-toast-container');
      if (!container) return;
      const toast = h('div', { class: 'ai-toast' }, message);
      container.appendChild(toast);
      setTimeout(() => toast.remove(), 3000);
    }
  }

  // Initialize when DOM is ready
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => new ChatView());
  } else {
    new ChatView();
  }

  // Expose for router
  window.Kemist = window.Kemist || {};
  window.Kemist.views = window.Kemist.views || {};
  window.Kemist.views.ai = () => new ChatView();
})();