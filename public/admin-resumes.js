/* Admin resume library — vanilla JS, no build step. */
(function () {
  'use strict';

  var form = document.getElementById('resume-form');
  if (!form) return;

  var els = {
    title: document.getElementById('resume-title'),
    slug: document.getElementById('resume-slug'),
    tags: document.getElementById('resume-tags'),
    file: document.getElementById('resume-file'),
    submit: document.getElementById('resume-submit'),
    status: document.getElementById('resume-status'),
    list: document.getElementById('resume-list'),
  };

  var busy = false;

  function setStatus(message, type) {
    els.status.textContent = message || '';
    els.status.className = 'admin-status' + (type ? ' is-' + type : '');
  }

  function formatDate(value) {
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

  function renderList(resumes) {
    els.list.textContent = '';
    if (!resumes.length) {
      var empty = document.createElement('p');
      empty.className = 'admin-muted';
      empty.textContent = 'No resumes uploaded yet. The fit check falls back to the public general résumé until you add tagged PDFs.';
      els.list.appendChild(empty);
      return;
    }

    resumes.forEach(function (resume) {
      var item = document.createElement('article');
      item.className = 'admin-item';

      var head = document.createElement('div');
      head.className = 'admin-item-head';
      var title = document.createElement('strong');
      title.className = 'admin-item-title';
      title.textContent = resume.title;
      head.appendChild(title);
      var badge = document.createElement('span');
      badge.className = 'post-badge';
      badge.textContent = 'PDF';
      head.appendChild(badge);
      item.appendChild(head);

      var meta = document.createElement('p');
      meta.className = 'admin-item-meta';
      meta.textContent = resume.slug + ' · ' + Math.ceil((Number(resume.size) || 0) / 1024) + ' KB · uploaded ' + formatDate(resume.uploadedAt);
      item.appendChild(meta);

      if (Array.isArray(resume.tags) && resume.tags.length) {
        var tags = document.createElement('div');
        tags.className = 'resume-tags';
        resume.tags.forEach(function (tag) {
          var chip = document.createElement('span');
          chip.textContent = tag;
          tags.appendChild(chip);
        });
        item.appendChild(tags);
      }

      var actions = document.createElement('div');
      actions.className = 'admin-item-actions';

      var view = document.createElement('a');
      view.className = 'text-link';
      view.textContent = 'Open PDF ↗';
      view.href = '/api/resumes/' + encodeURIComponent(resume.slug);
      view.target = '_blank';
      view.rel = 'noopener';
      actions.appendChild(view);

      var del = document.createElement('button');
      del.type = 'button';
      del.className = 'text-link admin-link-btn admin-danger';
      del.textContent = 'Delete';
      del.setAttribute('data-slug', resume.slug);
      del.setAttribute('data-title', resume.title);
      del.setAttribute('data-action', 'delete-resume');
      actions.appendChild(del);

      item.appendChild(actions);
      els.list.appendChild(item);
    });
  }

  async function loadResumes() {
    try {
      var response = await fetch('/api/resumes');
      var data = {};
      try {
        data = await response.json();
      } catch (e) {}
      if (response.status === 401) {
        window.location.href = '/admin';
        return;
      }
      if (!response.ok || !data.ok) throw new Error(data.error || 'Could not load the resume library.');
      renderList(data.resumes || []);
    } catch (error) {
      els.list.textContent = '';
      var p = document.createElement('p');
      p.className = 'admin-muted admin-danger';
      p.textContent = error.message;
      els.list.appendChild(p);
    }
  }

  els.list.addEventListener('click', async function (event) {
    var button = event.target.closest('button[data-action="delete-resume"]');
    if (!button) return;
    var slug = button.getAttribute('data-slug');
    var title = button.getAttribute('data-title') || slug;
    if (!slug) return;
    if (!window.confirm('Delete “' + title + '” from the resume library? This cannot be undone.')) return;
    try {
      var response = await fetch('/api/resumes/' + encodeURIComponent(slug), { method: 'DELETE' });
      var data = {};
      try {
        data = await response.json();
      } catch (e) {}
      if (!response.ok || !data.ok) throw new Error(data.error || 'Could not delete that resume.');
      setStatus('Resume deleted.', 'success');
      await loadResumes();
    } catch (error) {
      setStatus(error.message, 'error');
    }
  });

  form.addEventListener('submit', async function (event) {
    event.preventDefault();
    if (busy) return;
    setStatus('', '');

    var file = els.file.files && els.file.files[0];
    if (!els.title.value.trim()) {
      setStatus('Title is required.', 'error');
      els.title.focus();
      return;
    }
    if (!els.tags.value.trim()) {
      setStatus('Add at least one tag.', 'error');
      els.tags.focus();
      return;
    }
    if (!file) {
      setStatus('Choose a PDF file to upload.', 'error');
      els.file.focus();
      return;
    }
    if (!/\.pdf$/i.test(file.name)) {
      setStatus('Only PDF resumes can be uploaded.', 'error');
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      setStatus('PDF is too large (max 4 MB).', 'error');
      return;
    }

    var payload = new FormData();
    payload.append('title', els.title.value.trim());
    payload.append('slug', els.slug.value.trim());
    payload.append('tags', els.tags.value.trim());
    payload.append('file', file);

    busy = true;
    els.submit.disabled = true;
    els.submit.textContent = 'Uploading…';
    try {
      var response = await fetch('/api/resumes', { method: 'POST', body: payload });
      var data = {};
      try {
        data = await response.json();
      } catch (e) {}
      if (!response.ok || !data.ok) throw new Error(data.error || 'Could not upload that resume.');
      form.reset();
      setStatus('Resume uploaded and tagged.', 'success');
      await loadResumes();
    } catch (error) {
      setStatus(error.message, 'error');
    } finally {
      busy = false;
      els.submit.disabled = false;
      els.submit.textContent = 'Upload resume';
    }
  });

  loadResumes();
})();
