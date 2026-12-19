/* Souparno Bandyopadhyay — personal site interactions.
   Vanilla JS, no dependencies. */
(function () {
  'use strict';

  var root = document.documentElement;

  /* ---------- Theme toggle ---------- */
  var themeBtn = document.getElementById('theme-toggle');
  if (themeBtn) {
    themeBtn.addEventListener('click', function () {
      var current = root.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
      var next = current === 'dark' ? 'light' : 'dark';
      root.setAttribute('data-theme', next);
      try { localStorage.setItem('sb-theme', next); } catch (e) {}
    });
  }

  /* ---------- Mobile nav ---------- */
  var navToggle = document.getElementById('nav-toggle');
  var nav = document.getElementById('site-nav');
  if (navToggle && nav) {
    var closeNav = function () {
      nav.classList.remove('open');
      navToggle.setAttribute('aria-expanded', 'false');
      navToggle.setAttribute('aria-label', 'Open menu');
    };
    navToggle.addEventListener('click', function (e) {
      e.stopPropagation();
      var isOpen = nav.classList.toggle('open');
      navToggle.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
      navToggle.setAttribute('aria-label', isOpen ? 'Close menu' : 'Open menu');
    });
    nav.addEventListener('click', function (e) {
      if (e.target.closest('a')) closeNav();
    });
    document.addEventListener('click', function (e) {
      if (nav.classList.contains('open') && !nav.contains(e.target) && e.target !== navToggle) closeNav();
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') closeNav();
    });
  }

  /* ---------- Footer year ---------- */
  var yearEl = document.getElementById('year');
  if (yearEl) yearEl.textContent = String(new Date().getFullYear());

  /* ---------- Reveal on scroll ---------- */
  var revealEls = Array.prototype.slice.call(document.querySelectorAll('.reveal'));
  if ('IntersectionObserver' in window && revealEls.length && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    var revealObserver = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible');
          revealObserver.unobserve(entry.target);
        }
      });
    }, { threshold: 0.08, rootMargin: '0px 0px -40px 0px' });
    revealEls.forEach(function (el) { revealObserver.observe(el); });
  } else {
    revealEls.forEach(function (el) { el.classList.add('is-visible'); });
  }

  /* ---------- Active nav link ---------- */
  var navLinks = Array.prototype.slice.call(document.querySelectorAll('.site-nav a'));
  var sections = navLinks.map(function (link) {
    var id = link.getAttribute('href');
    return id && id.charAt(0) === '#' ? document.querySelector(id) : null;
  });
  if ('IntersectionObserver' in window && sections.some(Boolean)) {
    var navObserver = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        var id = '#' + entry.target.id;
        navLinks.forEach(function (link) {
          link.classList.toggle('active', link.getAttribute('href') === id);
        });
      });
    }, { rootMargin: '-35% 0px -55% 0px', threshold: 0 });
    sections.forEach(function (section) {
      if (section) navObserver.observe(section);
    });
  }

  /* ---------- Contact form ---------- */
  var form = document.getElementById('contact-form');
  var statusEl = document.getElementById('form-status');
  var submitBtn = document.getElementById('cf-submit');
  var startedAt = document.getElementById('form-started-at');

  if (form && statusEl && submitBtn) {
    if (startedAt) startedAt.value = String(Date.now());

    var setStatus = function (message, type) {
      statusEl.textContent = message;
      statusEl.classList.remove('is-success', 'is-error');
      if (type) statusEl.classList.add(type);
    };

    var setLoading = function (loading) {
      submitBtn.disabled = loading;
      submitBtn.classList.toggle('is-loading', loading);
      var label = submitBtn.querySelector('.submit-label');
      if (label) label.textContent = loading ? 'Sending…' : 'Send message';
    };

    form.addEventListener('submit', function (event) {
      event.preventDefault();
      setStatus('', '');

      if (typeof form.reportValidity === 'function' && !form.reportValidity()) {
        setStatus('Please fill in the required fields.', 'is-error');
        return;
      }

      var formData = new FormData(form);
      var payload = {
        name: (formData.get('name') || '').toString().trim(),
        email: (formData.get('email') || '').toString().trim(),
        company: (formData.get('company') || '').toString().trim(),
        interest: (formData.get('interest') || '').toString().trim(),
        message: (formData.get('message') || '').toString().trim(),
        website: (formData.get('website') || '').toString().trim(),
        form_started_at: (formData.get('form_started_at') || '').toString()
      };

      if (!payload.name || !payload.email || !payload.message) {
        setStatus('Name, email and message are required.', 'is-error');
        return;
      }

      setLoading(true);

      fetch('/api/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      })
        .then(function (response) {
          return response.json().catch(function () { return {}; }).then(function (data) {
            return { ok: response.ok, status: response.status, data: data };
          });
        })
        .then(function (result) {
          if (result.ok) {
            form.reset();
            if (startedAt) startedAt.value = String(Date.now());
            setStatus('Thanks — your message has been sent. I’ll reply by email.', 'is-success');
          } else {
            var msg = (result.data && result.data.error) || 'Something went wrong. Please try again in a moment.';
            setStatus(msg, 'is-error');
          }
        })
        .catch(function () {
          setStatus('Network error. Please check your connection and try again.', 'is-error');
        })
        .finally(function () {
          setLoading(false);
        });
    });
  }
})();
