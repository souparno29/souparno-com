/* Admin writing dashboard — vanilla JS, no build step. */
(function () {
  'use strict';

  var sharedLogoutBtn = document.getElementById('logout-btn');
  if (sharedLogoutBtn) {
    sharedLogoutBtn.addEventListener('click', async function () {
      try {
        await fetch('/api/auth/logout', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
        });
      } catch (e) {}
      window.location.href = '/';
    });
  }

  var form = document.getElementById('post-form');
  if (!form) return;

  var els = {
    title: document.getElementById('post-title'),
    slug: document.getElementById('post-slug'),
    type: document.getElementById('post-type'),
    urlField: document.getElementById('url-field'),
    url: document.getElementById('post-url'),
    excerpt: document.getElementById('post-excerpt'),
    content: document.getElementById('post-content'),
    contentReq: document.getElementById('content-req'),
    tags: document.getElementById('post-tags'),
    published: document.getElementById('post-published'),
    submit: document.getElementById('post-submit'),
    cancel: document.getElementById('post-cancel'),
    viewLink: document.getElementById('view-post-link'),
    status: document.getElementById('post-status'),
    heading: document.getElementById('form-heading'),
    modeLabel: document.getElementById('form-mode-label'),
    list: document.getElementById('post-list'),
    newBtn: document.getElementById('new-post-btn'),
  };

  var state = {
    posts: [],
    editingSlug: null,
    loading: false,
  };

  function setStatus(message, type) {
    if (!els.status) return;
    els.status.textContent = message || '';
    els.status.className = 'admin-status' + (type ? ' is-' + type : '');
  }

  function setBusy(busy) {
    state.loading = busy;
    els.submit.disabled = busy;
    els.submit.textContent = busy ? 'Saving…' : state.editingSlug ? 'Update post' : 'Create post';
  }

  async function api(url, options) {
    var opts = Object.assign({}, options || {});
    opts.headers = Object.assign({ 'Content-Type': 'application/json' }, opts.headers || {});
    var response = await fetch(url, opts);
    var data = {};
    try {
      data = await response.json();
    } catch (e) {}
    if (!response.ok) {
      if (response.status === 401) {
        window.location.href = '/admin';
      }
      throw new Error(data.error || 'Something went wrong. Please try again.');
    }
    return data;
  }

  function updateTypeFields() {
    var isLink = els.type.value === 'link';
    els.urlField.hidden = !isLink;
    els.url.required = isLink;
    if (els.contentReq) els.contentReq.style.display = isLink ? 'none' : '';
    els.content.placeholder = isLink
      ? 'Optional commentary in Markdown — why this link is worth keeping.'
      : 'Write in Markdown — headings, lists, links, code fences and quotes all work.';
  }

  function updateViewLink(post) {
    if (post && post.published) {
      els.viewLink.href = '/blog/' + encodeURIComponent(post.slug) + '/';
      els.viewLink.hidden = false;
    } else {
      els.viewLink.hidden = true;
      els.viewLink.href = '#';
    }
  }

  function resetForm() {
    form.reset();
    state.editingSlug = null;
    els.slug.disabled = false;
    els.type.value = 'post';
    els.published.checked = false;
    updateTypeFields();
    updateViewLink(null);
    els.heading.textContent = 'Write something.';
    els.modeLabel.textContent = 'New post';
    els.submit.textContent = 'Create post';
    els.cancel.hidden = true;
    setStatus('', '');
  }

  function populateForm(post) {
    state.editingSlug = post.slug;
    els.title.value = post.title || '';
    els.slug.value = post.slug || '';
    els.slug.disabled = true;
    els.type.value = post.type === 'link' ? 'link' : 'post';
    els.url.value = post.url || '';
    els.excerpt.value = post.excerpt || '';
    els.content.value = post.content || '';
    els.tags.value = (post.tags || []).join(', ');
    els.published.checked = Boolean(post.published);
    updateTypeFields();
    updateViewLink(post);
    els.heading.textContent = post.title || 'Edit post';
    els.modeLabel.textContent = 'Editing';
    els.submit.textContent = 'Update post';
    els.cancel.hidden = false;
  }

  function formatDateTime(value) {
    var date = new Date(value);
    if (isNaN(date.getTime())) return '';
    return date.toLocaleString('en-CA', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  }

  function renderList() {
    els.list.textContent = '';
    if (!state.posts.length) {
      var empty = document.createElement('p');
      empty.className = 'admin-muted';
      empty.textContent = 'No posts yet. Write the first one on the left.';
      els.list.appendChild(empty);
      return;
    }

    state.posts.forEach(function (post) {
      var item = document.createElement('article');
      item.className = 'admin-item' + (post.slug === state.editingSlug ? ' is-editing' : '');
      item.setAttribute('data-slug', post.slug);

      var head = document.createElement('div');
      head.className = 'admin-item-head';

      var title = document.createElement('strong');
      title.className = 'admin-item-title';
      title.textContent = post.title;
      head.appendChild(title);

      var status = document.createElement('span');
      status.className = 'post-badge' + (post.published ? '' : ' post-badge-draft');
      status.textContent = post.published ? 'Published' : 'Draft';
      head.appendChild(status);
      item.appendChild(head);

      var meta = document.createElement('p');
      meta.className = 'admin-item-meta';
      meta.textContent =
        (post.type === 'link' ? 'Link' : 'Note') +
        ' · ' +
        post.slug +
        ' · updated ' +
        formatDateTime(post.updatedAt);
      item.appendChild(meta);

      var actions = document.createElement('div');
      actions.className = 'admin-item-actions';

      var editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'text-link admin-link-btn';
      editBtn.textContent = 'Edit';
      editBtn.setAttribute('data-action', 'edit');
      editBtn.setAttribute('data-slug', post.slug);
      actions.appendChild(editBtn);

      var deleteBtn = document.createElement('button');
      deleteBtn.type = 'button';
      deleteBtn.className = 'text-link admin-link-btn admin-danger';
      deleteBtn.textContent = 'Delete';
      deleteBtn.setAttribute('data-action', 'delete');
      deleteBtn.setAttribute('data-slug', post.slug);
      actions.appendChild(deleteBtn);

      if (post.published) {
        var view = document.createElement('a');
        view.className = 'text-link';
        view.textContent = 'View ↗';
        view.href = '/blog/' + encodeURIComponent(post.slug) + '/';
        view.target = '_blank';
        view.rel = 'noopener';
        actions.appendChild(view);
      }

      item.appendChild(actions);
      els.list.appendChild(item);
    });
  }

  async function loadPosts() {
    try {
      var data = await api('/api/posts');
      state.posts = data.posts || [];
      renderList();
    } catch (error) {
      els.list.textContent = '';
      var p = document.createElement('p');
      p.className = 'admin-muted admin-danger';
      p.textContent = error.message;
      els.list.appendChild(p);
    }
  }

  function findPost(slug) {
    return state.posts.filter(function (post) {
      return post.slug === slug;
    })[0];
  }

  els.type.addEventListener('change', updateTypeFields);
  els.published.addEventListener('change', function () {
    if (!state.editingSlug) return;
    var post = findPost(state.editingSlug);
    if (post) {
      els.viewLink.hidden = !(post.published || els.published.checked);
      if (!els.viewLink.hidden) {
        els.viewLink.href = '/blog/' + encodeURIComponent(post.slug) + '/';
      }
    }
  });

  els.newBtn.addEventListener('click', function () {
    resetForm();
    els.title.focus();
  });

  els.cancel.addEventListener('click', function () {
    resetForm();
  });

  form.addEventListener('submit', async function (event) {
    event.preventDefault();
    if (state.loading) return;
    setStatus('', '');

    var payload = {
      title: els.title.value.trim(),
      type: els.type.value,
      url: els.url.value.trim(),
      excerpt: els.excerpt.value.trim(),
      content: els.content.value,
      tags: els.tags.value,
      published: els.published.checked,
    };

    if (!payload.title) {
      setStatus('Title is required.', 'error');
      els.title.focus();
      return;
    }
    if (payload.type === 'link' && !payload.url) {
      setStatus('A link post needs a URL.', 'error');
      els.url.focus();
      return;
    }
    if (payload.type === 'post' && !payload.content.trim()) {
      setStatus('Content is required for a note.', 'error');
      els.content.focus();
      return;
    }

    var editing = state.editingSlug;
    if (!editing) {
      payload.slug = els.slug.value.trim();
    }

    setBusy(true);
    try {
      var data = editing
        ? await api('/api/posts/' + encodeURIComponent(editing), {
            method: 'PUT',
            body: JSON.stringify(payload),
          })
        : await api('/api/posts', {
            method: 'POST',
            body: JSON.stringify(payload),
          });

      await loadPosts();
      if (data.post) populateForm(data.post);
      setStatus(editing ? 'Post updated.' : 'Post created.', 'success');
    } catch (error) {
      setStatus(error.message, 'error');
    } finally {
      setBusy(false);
    }
  });

  els.list.addEventListener('click', async function (event) {
    var button = event.target.closest('button[data-action]');
    if (!button) return;
    var action = button.getAttribute('data-action');
    var slug = button.getAttribute('data-slug');
    if (!slug) return;

    if (action === 'edit') {
      var post = findPost(slug);
      if (!post) return;
      populateForm(post);
      setStatus('', '');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    if (action === 'delete') {
      var target = findPost(slug);
      var label = target ? target.title : slug;
      if (!window.confirm('Delete “' + label + '”? This cannot be undone.')) return;
      try {
        await api('/api/posts/' + encodeURIComponent(slug), { method: 'DELETE' });
        if (state.editingSlug === slug) resetForm();
        await loadPosts();
        setStatus('Post deleted.', 'success');
      } catch (error) {
        setStatus(error.message, 'error');
      }
    }
  });

  updateTypeFields();
  loadPosts();
})();
