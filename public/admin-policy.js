/* Admin fit-check rules — vanilla JS, no build step. */
(function () {
  'use strict';

  var form = document.getElementById('policy-form');
  if (!form) return;

  var els = {
    base: document.getElementById('policy-base'),
    accept: document.getElementById('policy-accept'),
    temp: document.getElementById('policy-temp'),
    ftRemote: document.getElementById('policy-ft-remote'),
    ftHybrid: document.getElementById('policy-ft-hybrid'),
    ftOnsite: document.getElementById('policy-ft-onsite'),
    contractRemote: document.getElementById('policy-contract-remote'),
    contractHybrid: document.getElementById('policy-contract-hybrid'),
    contractOnsite: document.getElementById('policy-contract-onsite'),
    tempRemote: document.getElementById('policy-temp-remote'),
    tempHybrid: document.getElementById('policy-temp-hybrid'),
    tempOnsite: document.getElementById('policy-temp-onsite'),
    preview: document.getElementById('policy-preview'),
    save: document.getElementById('policy-save'),
    reset: document.getElementById('policy-reset'),
    status: document.getElementById('policy-status'),
  };

  var defaults = null;
  var busy = false;

  function setStatus(message, type) {
    els.status.textContent = message || '';
    els.status.className = 'admin-status' + (type ? ' is-' + type : '');
  }

  function fmt(value) {
    try {
      return new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD', maximumFractionDigits: 0 }).format(Number(value) || 0);
    } catch (e) {
      return '$' + Math.round(Number(value) || 0).toLocaleString();
    }
  }

  function fill(policy) {
    if (!policy) return;
    els.base.value = policy.baseAnnualPay;
    els.accept.checked = Boolean(policy.acceptAnyJob);
    els.temp.checked = Boolean(policy.temporaryFtAlwaysReview);
    var m = policy.multipliers || {};
    var ft = m['full-time'] || {};
    var ct = m.contract || {};
    var tp = m['temporary-ft'] || {};
    els.ftRemote.value = ft.remote;
    els.ftHybrid.value = ft.hybrid;
    els.ftOnsite.value = ft.onsite;
    els.contractRemote.value = ct.remote;
    els.contractHybrid.value = ct.hybrid;
    els.contractOnsite.value = ct.onsite;
    els.tempRemote.value = tp.remote;
    els.tempHybrid.value = tp.hybrid;
    els.tempOnsite.value = tp.onsite;
    updatePreview();
  }

  function collect() {
    return {
      baseAnnualPay: Number(els.base.value) || 0,
      acceptAnyJob: els.accept.checked,
      temporaryFtAlwaysReview: els.temp.checked,
      multipliers: {
        'full-time': {
          remote: Number(els.ftRemote.value) || 0,
          hybrid: Number(els.ftHybrid.value) || 0,
          onsite: Number(els.ftOnsite.value) || 0,
        },
        contract: {
          remote: Number(els.contractRemote.value) || 0,
          hybrid: Number(els.contractHybrid.value) || 0,
          onsite: Number(els.contractOnsite.value) || 0,
        },
        'temporary-ft': {
          remote: Number(els.tempRemote.value) || 0,
          hybrid: Number(els.tempHybrid.value) || 0,
          onsite: Number(els.tempOnsite.value) || 0,
        },
      },
    };
  }

  function updatePreview() {
    var p = collect();
    if (p.acceptAnyJob) {
      els.preview.textContent = 'Accept-any-job override is ON: every role returns “Interested” regardless of pay threshold.';
      return;
    }
    var base = p.baseAnnualPay;
    var ft = p.multipliers['full-time'];
    var ct = p.multipliers.contract;
    var tp = p.multipliers['temporary-ft'];
    var tempNote = p.temporaryFtAlwaysReview
      ? 'Temporary-FT: always review (thresholds above only displayed if override is turned off)'
      : 'Temporary-FT: Remote ' + fmt(base * tp.remote) + ' · Hybrid ' + fmt(base * tp.hybrid) + ' · On-site ' + fmt(base * tp.onsite);
    els.preview.textContent =
      'Full-time thresholds: Remote ' + fmt(base * ft.remote) + ' · Hybrid ' + fmt(base * ft.hybrid) + ' · On-site ' + fmt(base * ft.onsite) +
      '. Contract thresholds: Remote ' + fmt(base * ct.remote) + ' · Hybrid ' + fmt(base * ct.hybrid) + ' · On-site ' + fmt(base * ct.onsite) +
      '. ' + tempNote + '.';
  }

  async function loadPolicy() {
    try {
      var response = await fetch('/api/recruiter/policy');
      var data = {};
      try { data = await response.json(); } catch (e) {}
      if (response.status === 401) { window.location.href = '/admin'; return; }
      if (!response.ok || !data.ok) throw new Error(data.error || 'Could not load the fit-check rules.');
      defaults = data.defaults;
      fill(data.policy);
    } catch (error) {
      setStatus(error.message, 'error');
    }
  }

  form.addEventListener('input', updatePreview);
  form.addEventListener('change', updatePreview);

  els.reset.addEventListener('click', function () {
    if (!defaults) return;
    fill(defaults);
    setStatus('Defaults loaded — click Save fit rules to apply.', 'success');
  });

  form.addEventListener('submit', async function (event) {
    event.preventDefault();
    if (busy) return;
    busy = true;
    els.save.disabled = true;
    els.save.textContent = 'Saving…';
    setStatus('', '');
    try {
      var payload = collect();
      if (!Number.isFinite(payload.baseAnnualPay) || payload.baseAnnualPay < 0) throw new Error('Base annual pay must be a positive number.');
      var response = await fetch('/api/recruiter/policy', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      var data = {};
      try { data = await response.json(); } catch (e) {}
      if (!response.ok || !data.ok) throw new Error(data.error || 'Could not save the fit-check rules.');
      fill(data.policy);
      setStatus('Fit-check rules saved — the recruiter chat uses them immediately.', 'success');
    } catch (error) {
      setStatus(error.message, 'error');
    } finally {
      busy = false;
      els.save.disabled = false;
      els.save.textContent = 'Save fit rules';
    }
  });

  loadPolicy();
})();
