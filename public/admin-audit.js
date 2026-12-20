/* Admin recruiter audit log — vanilla JS, no build step. */
(function () {
  'use strict';

  var listEl = document.getElementById('audit-list');
  if (!listEl) return;

  var searchEl = document.getElementById('audit-search');
  var decisionEl = document.getElementById('audit-decision');
  var refreshBtn = document.getElementById('audit-refresh');

  var records = [];

  function formatDate(value) {
    if (!value) return '';
    var date = new Date(value);
    if (isNaN(date.getTime())) return String(value);
    try {
      return new Intl.DateTimeFormat(undefined, {
        year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
      }).format(date);
    } catch (e) {
      return date.toLocaleString();
    }
  }

  function decisionLabel(decision) {
    if (decision === 'yes') return 'Approved · Interested';
    if (decision === 'review') return 'Review · Temporary-FT';
    if (decision === 'no') return 'Declined';
    return 'In progress';
  }

  function appendField(container, label, value) {
    if (!value) return;
    var row = document.createElement('div');
    row.className = 'audit-field';
    var k = document.createElement('span');
    k.textContent = label;
    var v = document.createElement('strong');
    v.textContent = value;
    row.appendChild(k);
    row.appendChild(v);
    container.appendChild(row);
  }

  function matches(record) {
    var decision = decisionEl ? decisionEl.value : '';
    if (decision && record.decision !== decision) return false;
    var q = searchEl ? searchEl.value.trim().toLowerCase() : '';
    if (!q) return true;
    var haystack = [
      record.recruiterName, record.recruiterFirm, record.employer, record.roleTitle,
      record.roleType, record.workMode, record.domain, record.techStack, record.tools,
      record.certifications, record.matchedResumeTitle, record.matchedResumeSlug,
      record.downloadedResumeTitle, record.downloadedResumeSlug, record.recruiterEmail,
    ].join(' ').toLowerCase();
    return haystack.indexOf(q) !== -1;
  }

  function render() {
    listEl.textContent = '';
    var visible = records.filter(matches);
    if (!visible.length) {
      var empty = document.createElement('p');
      empty.className = 'admin-muted';
      empty.textContent = records.length
        ? 'No contacts match these filters.'
        : 'No recruiter contacts logged yet. Activity appears here after a fit check completes.';
      listEl.appendChild(empty);
      return;
    }

    visible.forEach(function (record) {
      var item = document.createElement('article');
      item.className = 'admin-item audit-item';

      var head = document.createElement('div');
      head.className = 'audit-item-head';
      var who = document.createElement('div');
      var title = document.createElement('strong');
      title.className = 'admin-item-title';
      title.textContent = (record.recruiterName || 'Unknown recruiter') + (record.recruiterFirm ? ' · ' + record.recruiterFirm : '');
      who.appendChild(title);
      var meta = document.createElement('p');
      meta.className = 'admin-item-meta';
      meta.textContent = formatDate(record.createdAt) + (record.source ? ' · ' + record.source : '');
      who.appendChild(meta);
      head.appendChild(who);

      var badge = document.createElement('span');
      badge.className = 'audit-badge audit-decision-' + (record.decision || 'pending');
      badge.textContent = decisionLabel(record.decision);
      head.appendChild(badge);
      item.appendChild(head);

      var grid = document.createElement('div');
      grid.className = 'audit-grid';
      appendField(grid, 'Recruiting firm', record.recruiterFirm);
      appendField(grid, 'Email', record.recruiterEmail);
      appendField(grid, 'Employer', record.employer);
      appendField(grid, 'Role', record.roleTitle);
      appendField(grid, 'Role type', record.roleType);
      appendField(grid, 'Work mode', record.workMode);
      appendField(grid, 'Location', record.location);
      appendField(grid, 'Relocation', record.relocation === 'yes' ? 'Provided' : record.relocation === 'no' ? 'Not provided' : '');
      appendField(grid, 'Résumé matched', record.matchedResumeTitle || record.matchedResumeSlug);
      appendField(grid, 'Résumé downloaded', record.downloadedResumeTitle
        ? record.downloadedResumeTitle + ' · ' + formatDate(record.resumeDownloadedAt)
        : 'Not downloaded');
      var bookingText = 'None';
      if (record.bookingStatus === 'booked') bookingText = 'Booked · ' + formatDate(record.bookingStartTime);
      else if (record.bookingStatus === 'failed') bookingText = 'Attempt failed';
      appendField(grid, 'Intro call', bookingText);
      appendField(grid, 'Domain', record.domain);
      item.appendChild(grid);

      if (record.techStack || record.tools || record.certifications) {
        var detail = document.createElement('p');
        detail.className = 'audit-detail';
        var parts = [];
        if (record.techStack) parts.push('Tech: ' + record.techStack);
        if (record.tools) parts.push('Tools: ' + record.tools);
        if (record.certifications) parts.push('Certifications: ' + record.certifications);
        detail.textContent = parts.join(' · ');
        item.appendChild(detail);
      }

      listEl.appendChild(item);
    });
  }

  async function loadAudit() {
    listEl.textContent = '';
    var loading = document.createElement('p');
    loading.className = 'admin-muted';
    loading.textContent = 'Loading…';
    listEl.appendChild(loading);
    try {
      var response = await fetch('/api/recruiter/audit');
      var data = {};
      try { data = await response.json(); } catch (e) {}
      if (response.status === 401) { window.location.href = '/admin/'; return; }
      if (!response.ok || !data.ok) throw new Error(data.error || 'Could not load the audit log.');
      records = data.records || [];
      render();
    } catch (error) {
      listEl.textContent = '';
      var p = document.createElement('p');
      p.className = 'admin-muted admin-danger';
      p.textContent = error.message;
      listEl.appendChild(p);
    }
  }

  if (searchEl) searchEl.addEventListener('input', render);
  if (decisionEl) decisionEl.addEventListener('change', render);
  if (refreshBtn) refreshBtn.addEventListener('click', loadAudit);

  loadAudit();
})();
